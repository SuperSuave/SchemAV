'use strict';

/**
 * Shared SchemAV team sync relay core.
 *
 * A dependency-free HTTP + Server-Sent Events relay for live presence and
 * project state exchange. It powers both:
 *   1. The built-in relay hosted from the Electron desktop app.
 *   2. The standalone / hosted relay (scripts/team-sync-server.mjs).
 *
 * Room state lives in memory. Optionally, the relay can also serve the built
 * SchemAV web app and inject a runtime team sync URL into index.html.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_RELAY_PORT = 8787;
const DEFAULT_RELAY_HOST = '0.0.0.0';
const MAX_BODY_BYTES = 12 * 1024 * 1024;
const DEFAULT_ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_ROOMS = 1000;
const DEFAULT_MAX_TOTAL_STATE_BYTES = 256 * 1024 * 1024;
const PEER_TIMEOUT_MS = 15000;
const KEEPALIVE_MS = 5000;
const MAX_KEY_LENGTH = 128;

const STATIC_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
};

function normalizeOrigin(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function formatUrlHost(host) {
  const value = String(host || '');
  if (value.includes(':') && !value.startsWith('[')) return `[${value}]`;
  return value;
}

function parseAllowedOrigins(value) {
  const raw = String(value || '*').trim();
  if (!raw || raw === '*') return ['*'];
  const origins = raw
    .split(',')
    .map((entry) => normalizeOrigin(entry))
    .filter(Boolean);
  return origins.length > 0 ? origins : ['*'];
}

function firstHeaderValue(value) {
  if (Array.isArray(value)) return String(value[0] || '').split(',')[0].trim();
  return typeof value === 'string' ? value.split(',')[0].trim() : '';
}

function derivePublicOrigin(req) {
  const forwardedProto = firstHeaderValue(req.headers['x-forwarded-proto']).toLowerCase();
  const socketEncrypted = Boolean(req.socket && req.socket.encrypted);
  const proto =
    forwardedProto === 'https' || forwardedProto === 'http'
      ? forwardedProto
      : socketEncrypted
        ? 'https'
        : 'http';
  const host =
    firstHeaderValue(req.headers['x-forwarded-host']) || firstHeaderValue(req.headers.host);
  if (!host) return '';
  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return '';
  }
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isValidRole(role) {
  return role === 'owner' || role === 'editor' || role === 'viewer';
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function injectRuntimeConfig(html, runtimeConfig) {
  const serialized = JSON.stringify(runtimeConfig || {}).replace(/</g, '\\u003c');
  const tag = `<script>window.__SCHEMAV_RUNTIME_CONFIG__=${serialized};</script>`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}${tag}`);
  }
  return `${tag}${html}`;
}

async function serveStatic(req, res, url, staticDir, buildRuntimeConfig) {
  const root = path.resolve(staticDir);
  const indexFile = path.join(root, 'index.html');
  let decoded;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    sendText(req, res, 400, 'Bad request.');
    return;
  }
  if (decoded.includes('\0')) {
    sendText(req, res, 400, 'Bad request.');
    return;
  }
  const relative = decoded.replace(/^\/+/, '');
  const candidate = path.resolve(root, relative || 'index.html');
  if (candidate !== root && !candidate.startsWith(root + path.sep)) {
    sendText(req, res, 403, 'Forbidden.');
    return;
  }

  let filePath = candidate;
  let stat = null;
  try {
    stat = await fs.promises.stat(filePath);
  } catch {
    stat = null;
  }
  if (!stat || !stat.isFile()) {
    sendText(req, res, 404, 'Not found.');
    return;
  }

  const isIndex = filePath === indexFile;
  const extension = path.extname(filePath).toLowerCase();
  const headers = {
    'Content-Type': STATIC_MIME_TYPES[extension] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': isIndex
      ? 'no-store'
      : decoded.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600',
  };

  if (isIndex) {
    let html = await fs.promises.readFile(indexFile, 'utf8');
    html = injectRuntimeConfig(html, buildRuntimeConfig(req));
    const body = Buffer.from(html, 'utf8');
    headers['Content-Length'] = String(body.length);
    res.writeHead(200, headers);
    if (req.method === 'HEAD') res.end();
    else res.end(body);
    return;
  }

  headers['Content-Length'] = String(stat.size);
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  await new Promise((resolve) => {
    const stream = fs.createReadStream(filePath);
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    stream.on('error', () => {
      try {
        res.destroy();
      } catch {
        // Ignore socket errors on a broken response.
      }
      finish();
    });
    res.on('close', finish);
    stream.on('end', finish);
    stream.pipe(res);
  });
}

function sendText(req, res, status, text) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    ...corsHeadersFor(req),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function corsHeadersFor(req, origins = ['*']) {
  if (origins.includes('*')) return { 'Access-Control-Allow-Origin': '*' };
  const origin = normalizeOrigin(req.headers.origin);
  if (!origin) return {};
  if (origins.includes(origin)) {
    return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  const sameOrigin = derivePublicOrigin(req);
  if (sameOrigin && origin === sameOrigin) {
    return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return {};
}

/**
 * Returns http URLs for LAN IPv4 addresses, private ranges first.
 */
function getLanRelayUrls(port, networkInterfaces = os.networkInterfaces()) {
  const seen = new Set();
  const addresses = [];
  for (const entries of Object.values(networkInterfaces || {})) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      const family =
        typeof entry.family === 'string'
          ? entry.family
          : entry.family === 4
            ? 'IPv4'
            : '';
      if (family !== 'IPv4') continue;
      const address = String(entry.address || '').trim();
      if (!address || address.startsWith('169.254.') || address === '0.0.0.0') continue;
      if (seen.has(address)) continue;
      seen.add(address);
      addresses.push(address);
    }
  }
  const score = (ip) => {
    if (ip.startsWith('192.168.')) return 0;
    if (ip.startsWith('10.')) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
    return 3;
  };
  addresses.sort((a, b) => score(a) - score(b));
  return addresses.map((address) => `http://${address}:${port}`);
}

/**
 * Creates the HTTP relay server.
 *
 * @param {object} [options]
 * @param {string} [options.key] Optional shared relay key.
 * @param {string} [options.allowedOrigin] CORS origin or comma-separated list. Default "*".
 * @param {string} [options.staticDir] Optional directory with the built SchemAV app.
 * @param {string} [options.publicUrl] Optional public base URL used in the runtime config.
 * @param {number} [options.roomTtlMs] Idle room lifetime before cleanup. Default 24 hours.
 * @param {number} [options.maxRooms] Maximum room count before new rooms are rejected.
 * @param {number} [options.maxTotalStateBytes] Total in-memory state budget. Default 256 MB.
 */
function createTeamSyncServer(options = {}) {
  const key = String(options.key || '').trim().slice(0, MAX_KEY_LENGTH);
  const allowedOrigins = parseAllowedOrigins(options.allowedOrigin);
  const staticDir = options.staticDir ? path.resolve(String(options.staticDir)) : '';
  const publicUrl = normalizeOrigin(options.publicUrl);
  const roomTtlMs =
    Number.isFinite(Number(options.roomTtlMs)) && Number(options.roomTtlMs) > 0
      ? Number(options.roomTtlMs)
      : DEFAULT_ROOM_TTL_MS;
  const maxRooms =
    Number.isFinite(Number(options.maxRooms)) && Number(options.maxRooms) > 0
      ? Math.floor(Number(options.maxRooms))
      : DEFAULT_MAX_ROOMS;
  const maxTotalStateBytes =
    Number.isFinite(Number(options.maxTotalStateBytes)) && Number(options.maxTotalStateBytes) > 0
      ? Math.floor(Number(options.maxTotalStateBytes))
      : DEFAULT_MAX_TOTAL_STATE_BYTES;

  /** @type {Map<string, { peers: Map<string, any>, clients: Map<string, Set<import('node:http').ServerResponse>>, state: any, stateBytes: number, rev: number, lastActivity: number }>} */
  const rooms = new Map();
  const activeStreams = new Set();
  let totalStateBytes = 0;

  function sendJson(req, res, status, body) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeadersFor(req, allowedOrigins),
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
  }

  function checkKey(req, url) {
    if (!key) return true;
    const headerKey = Array.isArray(req.headers['x-team-key'])
      ? req.headers['x-team-key'][0]
      : req.headers['x-team-key'];
    const queryKey = url.searchParams.get('key') || '';
    return safeEqual(headerKey, key) || safeEqual(queryKey, key);
  }

  function isOriginAllowed(req) {
    if (allowedOrigins.includes('*')) return true;
    const origin = normalizeOrigin(req.headers.origin);
    if (!origin) return true;
    if (allowedOrigins.includes(origin)) return true;
    return origin === derivePublicOrigin(req);
  }

  function pruneRooms(now = Date.now()) {
    let removed = 0;
    for (const [roomId, room] of rooms.entries()) {
      if (room.clients.size === 0 && now - room.lastActivity >= roomTtlMs) {
        rooms.delete(roomId);
        totalStateBytes = Math.max(0, totalStateBytes - (room.stateBytes || 0));
        removed += 1;
      }
    }
    return removed;
  }

  function getRoom(roomId) {
    let room = rooms.get(roomId);
    if (room) {
      room.lastActivity = Date.now();
      return room;
    }
    if (rooms.size >= maxRooms) {
      pruneRooms();
      if (rooms.size >= maxRooms) return null;
    }
    room = {
      peers: new Map(),
      clients: new Map(),
      state: null,
      stateBytes: 0,
      rev: 0,
      lastActivity: Date.now(),
    };
    rooms.set(roomId, room);
    return room;
  }

  function publicPeers(room) {
    const now = Date.now();
    const peers = [];
    for (const [clientId, peer] of room.peers.entries()) {
      if (now - peer.lastSeen > PEER_TIMEOUT_MS) {
        room.peers.delete(clientId);
        continue;
      }
      peers.push(peer);
    }
    return peers;
  }

  function broadcast(roomId, event, data) {
    const room = getRoom(roomId);
    if (!room) return;
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const [clientId, streams] of room.clients.entries()) {
      for (const res of Array.from(streams)) {
        try {
          res.write(payload);
        } catch {
          streams.delete(res);
          if (streams.size === 0) room.clients.delete(clientId);
        }
      }
    }
  }

  function broadcastPresence(roomId) {
    const room = rooms.get(roomId);
    if (!room) return;
    broadcast(roomId, 'presence', { peers: publicPeers(room), roomId });
  }

  function handleSse(roomId, req, res, url) {
    if (!checkKey(req, url)) {
      sendJson(req, res, 401, { error: 'Invalid team sync key.' });
      return;
    }
    const clientId = (url.searchParams.get('clientId') || '').trim();
    const name = (url.searchParams.get('name') || 'Team Member').trim().slice(0, 40);
    const role = isValidRole(url.searchParams.get('role')) ? url.searchParams.get('role') : 'editor';
    const color = (url.searchParams.get('color') || '#38bdf8').slice(0, 9);
    const projectId = (url.searchParams.get('projectId') || '').trim();
    const projectName = (url.searchParams.get('projectName') || '').trim().slice(0, 80);
    const sheetLabel = (url.searchParams.get('sheet') || '').trim().slice(0, 80);
    if (!clientId) {
      sendJson(req, res, 400, { error: 'clientId is required.' });
      return;
    }

    const room = getRoom(roomId);
    if (!room) {
      sendJson(req, res, 503, { error: 'Relay room limit reached. Try again later.' });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      ...corsHeadersFor(req, allowedOrigins),
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2500\n\n');

    let set = room.clients.get(clientId);
    if (!set) {
      set = new Set();
      room.clients.set(clientId, set);
    }
    set.add(res);
    activeStreams.add(res);

    const peer = {
      clientId,
      name,
      role,
      color,
      projectId,
      projectName,
      sheetLabel,
      lastSeen: Date.now(),
      source: 'cloud',
    };
    room.peers.set(clientId, peer);

    // Send initial presence and latest room state.
    res.write(`event: presence\ndata: ${JSON.stringify({ peers: publicPeers(room), roomId })}\n\n`);
    if (room.state) {
      res.write(`event: state\ndata: ${JSON.stringify(room.state)}\n\n`);
    }
    // Tell the client the initial state event has been delivered so it can
    // safely push its merged local state on (re)connect.
    res.write(`event: ready\ndata: ${JSON.stringify({ roomId })}\n\n`);
    broadcastPresence(roomId);

    const heartbeat = setInterval(() => {
      try {
        res.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        // handled on close
      }
      const current = room.peers.get(clientId);
      if (current) current.lastSeen = Date.now();
      broadcastPresence(roomId);
    }, KEEPALIVE_MS);
    heartbeat.unref?.();

    const cleanup = () => {
      clearInterval(heartbeat);
      activeStreams.delete(res);
      const streams = room.clients.get(clientId);
      if (streams) {
        streams.delete(res);
        if (streams.size === 0) {
          room.clients.delete(clientId);
          room.peers.delete(clientId);
          broadcastPresence(roomId);
        }
      }
    };
    req.on('close', cleanup);
    req.on('error', cleanup);
  }

  async function handlePresence(roomId, req, res, url) {
    if (!checkKey(req, url)) {
      sendJson(req, res, 401, { error: 'Invalid team sync key.' });
      return;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(req, res, 400, { error: err.message });
      return;
    }
    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
    if (!clientId) {
      sendJson(req, res, 400, { error: 'clientId is required.' });
      return;
    }
    const room = getRoom(roomId);
    if (!room) {
      sendJson(req, res, 503, { error: 'Relay room limit reached. Try again later.' });
      return;
    }
    room.peers.set(clientId, {
      clientId,
      name: typeof body.name === 'string' ? body.name.trim().slice(0, 40) : 'Team Member',
      role: isValidRole(body.role) ? body.role : 'editor',
      color: typeof body.color === 'string' ? body.color.slice(0, 9) : '#38bdf8',
      projectId: typeof body.projectId === 'string' ? body.projectId : '',
      projectName: typeof body.projectName === 'string' ? body.projectName.slice(0, 80) : '',
      sheetLabel: typeof body.sheetLabel === 'string' ? body.sheetLabel.slice(0, 80) : '',
      lastSeen: Date.now(),
      source: 'cloud',
    });
    broadcastPresence(roomId);
    sendJson(req, res, 200, { ok: true, peers: publicPeers(room) });
  }

  async function handleGetState(roomId, req, res, url) {
    if (!checkKey(req, url)) {
      sendJson(req, res, 401, { error: 'Invalid team sync key.' });
      return;
    }
    // Reads must not create rooms; otherwise random GETs can fill the room cap.
    const room = rooms.get(roomId);
    if (!room) {
      sendJson(req, res, 200, { rev: 0, state: null });
      return;
    }
    room.lastActivity = Date.now();
    sendJson(req, res, 200, { rev: room.rev, state: room.state });
  }

  async function handlePostState(roomId, req, res, url) {
    if (!checkKey(req, url)) {
      sendJson(req, res, 401, { error: 'Invalid team sync key.' });
      return;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(req, res, 400, { error: err.message });
      return;
    }
    if (!body || typeof body !== 'object' || !body.metadata || !Array.isArray(body.sheets)) {
      sendJson(req, res, 400, { error: 'A project state with metadata and sheets is required.' });
      return;
    }
    if (
      body.library !== undefined &&
      (!body.library || typeof body.library !== 'object' || Array.isArray(body.library))
    ) {
      sendJson(req, res, 400, { error: 'The optional library snapshot is invalid.' });
      return;
    }
    const role = isValidRole(body.role) ? body.role : 'viewer';
    if (role === 'viewer') {
      sendJson(req, res, 403, { error: 'Viewers cannot push project changes.' });
      return;
    }
    const room = getRoom(roomId);
    if (!room) {
      sendJson(req, res, 503, { error: 'Relay room limit reached. Try again later.' });
      return;
    }
    const clientId = typeof body.clientId === 'string' ? body.clientId : '';
    const state = {
      clientId,
      fromName: typeof body.fromName === 'string' ? body.fromName.slice(0, 40) : 'Teammate',
      role,
      projectId: typeof body.projectId === 'string' ? body.projectId : body.metadata.id || '',
      activeSheetId: typeof body.activeSheetId === 'string' ? body.activeSheetId : '',
      metadata: body.metadata,
      sheets: body.sheets,
      ...(body.library !== undefined ? { library: body.library } : {}),
      hash: typeof body.hash === 'string' ? body.hash : '',
      sentAt: new Date().toISOString(),
    };
    const stateBytes = Buffer.byteLength(JSON.stringify(state), 'utf8');
    const previousStateBytes = room.stateBytes || 0;
    if (totalStateBytes - previousStateBytes + stateBytes > maxTotalStateBytes) {
      sendJson(req, res, 413, {
        error: 'Relay state storage limit reached. Try again later.',
      });
      return;
    }
    room.rev += 1;
    room.state = state;
    room.stateBytes = stateBytes;
    totalStateBytes += stateBytes - previousStateBytes;
    // Send to every connected client except the sender.
    const payload = `event: state\ndata: ${JSON.stringify({ ...state, rev: room.rev })}\n\n`;
    for (const [id, streams] of room.clients.entries()) {
      if (id === clientId) continue;
      for (const stream of Array.from(streams)) {
        try {
          stream.write(payload);
        } catch {
          streams.delete(stream);
          if (streams.size === 0) room.clients.delete(id);
        }
      }
    }
    sendJson(req, res, 200, { ok: true, rev: room.rev });
  }

  let pruneTimer = null;
  const pruneInterval = Math.max(1000, Math.min(10 * 60 * 1000, Math.floor(roomTtlMs / 2)));
  pruneTimer = setInterval(() => pruneRooms(), pruneInterval);
  pruneTimer.unref?.();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const method = (req.method || 'GET').toUpperCase();

      if (method === 'OPTIONS') {
        if (!isOriginAllowed(req)) {
          sendJson(req, res, 403, { error: 'Origin not allowed.' });
          return;
        }
        res.writeHead(204, {
          ...corsHeadersFor(req, allowedOrigins),
          'Access-Control-Allow-Headers': 'Content-Type, X-Team-Key',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Max-Age': '600',
        });
        res.end();
        return;
      }

      const healthPayload = () => ({
        ok: true,
        service: 'SchemAV Team Sync Relay',
        rooms: rooms.size,
        hostedApp: Boolean(staticDir),
        keyRequired: Boolean(key),
        time: new Date().toISOString(),
      });

      if (url.pathname === '/health') {
        sendJson(req, res, 200, healthPayload());
        return;
      }

      if (url.pathname === '/' && !staticDir) {
        sendJson(req, res, 200, healthPayload());
        return;
      }

      const match = url.pathname.match(/^\/rooms\/([^/]+)\/(events|presence|state)$/);
      if (match) {
        if (!isOriginAllowed(req)) {
          sendJson(req, res, 403, { error: 'Origin not allowed.' });
          return;
        }
        let roomId;
        try {
          roomId = decodeURIComponent(match[1]).slice(0, 80);
        } catch {
          sendJson(req, res, 400, { error: 'Invalid room ID.' });
          return;
        }
        const action = match[2];

        if (action === 'events' && method === 'GET') {
          handleSse(roomId, req, res, url);
          return;
        }
        if (action === 'presence' && method === 'POST') {
          await handlePresence(roomId, req, res, url);
          return;
        }
        if (action === 'state' && method === 'GET') {
          await handleGetState(roomId, req, res, url);
          return;
        }
        if (action === 'state' && method === 'POST') {
          await handlePostState(roomId, req, res, url);
          return;
        }
        sendJson(req, res, 405, { error: 'Method not allowed.' });
        return;
      }

      if (staticDir && (method === 'GET' || method === 'HEAD')) {
        await serveStatic(req, res, url, staticDir, (request) => ({
          teamSyncUrl: publicUrl || derivePublicOrigin(request),
        }));
        return;
      }

      sendJson(req, res, 404, { error: 'Not found.' });
    } catch (error) {
      if (!res.headersSent) {
        sendJson(req, res, 500, {
          error: error instanceof Error ? error.message : 'Internal relay error.',
        });
      } else {
        try {
          res.end();
        } catch {
          // Ignore errors on an already broken response.
        }
      }
    }
  });

  const originalClose = server.close.bind(server);
  let closeStarted = false;
  server.close = (callback) => {
    if (!closeStarted) {
      closeStarted = true;
      if (pruneTimer) {
        clearInterval(pruneTimer);
        pruneTimer = null;
      }
      for (const stream of Array.from(activeStreams)) {
        try {
          stream.end();
        } catch {
          // Ignore already-closed streams.
        }
      }
      activeStreams.clear();
    }
    return originalClose(callback);
  };
  server.pruneRooms = pruneRooms;

  return server;
}

function listenServer(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

/**
 * Starts a relay and resolves with connection details for the UI or logs.
 * Tries a small range of ports when the requested port is already in use.
 */
async function startTeamSyncRelay(options = {}) {
  const rawPort =
    options.port === undefined || options.port === null || options.port === ''
      ? DEFAULT_RELAY_PORT
      : Number(options.port);
  if (!Number.isInteger(rawPort) || rawPort < 0 || rawPort > 65535) {
    throw new Error('Relay port must be a whole number from 0 to 65535.');
  }
  const host = String(options.host || DEFAULT_RELAY_HOST).trim() || DEFAULT_RELAY_HOST;
  const portAttempts =
    rawPort === 0 ? 1 : Math.max(1, Math.min(50, Math.floor(Number(options.portAttempts) || 10)));
  const key = String(options.key || '').trim().slice(0, MAX_KEY_LENGTH);

  let lastError = null;
  for (let attempt = 0; attempt < portAttempts; attempt += 1) {
    const candidatePort = rawPort === 0 ? 0 : rawPort + attempt;
    if (candidatePort > 65535) break;
    const server = createTeamSyncServer({
      key,
      allowedOrigin: options.allowedOrigin,
      staticDir: options.staticDir,
      publicUrl: options.publicUrl,
      roomTtlMs: options.roomTtlMs,
      maxRooms: options.maxRooms,
    });
    try {
      await listenServer(server, candidatePort, host);
    } catch (error) {
      lastError = error;
      try {
        server.close(() => {});
      } catch {
        // Ignore cleanup errors after a failed listen.
      }
      if (error && error.code === 'EADDRINUSE' && attempt < portAttempts - 1) {
        continue;
      }
      throw error;
    }

    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : candidatePort;
    const normalizedHost = host.toLowerCase();
    const isWildcardHost =
      normalizedHost === '0.0.0.0' || normalizedHost === '::' || normalizedHost === '[::]';
    const isLoopbackHost =
      normalizedHost === 'localhost' ||
      normalizedHost === '127.0.0.1' ||
      normalizedHost === '::1' ||
      normalizedHost === '[::1]';
    let localUrl;
    let shareUrls;
    if (isWildcardHost) {
      localUrl = `http://localhost:${port}`;
      shareUrls = getLanRelayUrls(port, options.networkInterfaces);
    } else if (isLoopbackHost) {
      localUrl = `http://localhost:${port}`;
      shareUrls = [];
    } else {
      localUrl = `http://${formatUrlHost(host)}:${port}`;
      shareUrls = [localUrl];
    }
    const primaryUrl = shareUrls[0] || localUrl;

    let stopPromise = null;
    const stop = () => {
      if (stopPromise) return stopPromise;
      stopPromise = new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        try {
          server.close(finish);
        } catch {
          finish();
          return;
        }
        try {
          server.closeAllConnections?.();
        } catch {
          // Ignore platforms without closeAllConnections.
        }
        const timer = setTimeout(finish, 1500);
        timer.unref?.();
      });
      return stopPromise;
    };

    return {
      ok: true,
      server,
      port,
      host,
      requestedPort: rawPort,
      usedFallbackPort: rawPort !== 0 && port !== rawPort,
      keyRequired: Boolean(key),
      localUrl,
      shareUrls,
      primaryUrl,
      stop,
    };
  }

  if (lastError && lastError.code === 'EADDRINUSE') {
    const lastPort = Math.min(65535, rawPort + portAttempts - 1);
    throw new Error(`Ports ${rawPort}-${lastPort} are already in use.`);
  }
  throw lastError || new Error('Could not start the relay.');
}

module.exports = {
  DEFAULT_RELAY_PORT,
  DEFAULT_RELAY_HOST,
  createTeamSyncServer,
  startTeamSyncRelay,
  getLanRelayUrls,
};
