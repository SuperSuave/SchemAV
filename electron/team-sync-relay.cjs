'use strict';

/**
 * Shared SchemAV team sync relay core.
 *
 * A dependency-free HTTP + Server-Sent Events relay for live presence and
 * project state exchange. It powers both:
 *   1. The built-in relay hosted from the Electron desktop app.
 *   2. The standalone / hosted relay (scripts/team-sync-server.mjs).
 *
 * Room state lives in memory. Optional features:
 *   - Disk snapshots (dataDir): save room state so rooms survive a restart.
 *   - Scoped invite links: signed, expiring invites with a fixed role.
 *   - Status page (/status): read-only rooms, clients, memory, recent errors.
 *   - Review webhook (webhookUrl): POST alerts for new review comments.
 *   - Static hosting: serve the built SchemAV web app and inject the relay URL.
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
const DEFAULT_INVITE_TTL_MINUTES = 8 * 60;
const MIN_INVITE_TTL_MINUTES = 5;
const MAX_INVITE_TTL_MINUTES = 30 * 24 * 60;
const SNAPSHOT_WRITE_DELAY_MS = 300;
const MAX_RECENT_ERRORS = 50;
const MAX_STATUS_ROOMS = 200;
const MAX_WEBHOOK_URLS = 3;
const WEBHOOK_TIMEOUT_MS = 5000;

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

/** Same room scoping rule as the client: <roomId>::<projectId>. */
function buildScopedRoomId(roomId, projectId) {
  const base = String(roomId || '').trim() || 'main';
  const pid = String(projectId || '').trim();
  return pid ? `${base}::${pid}` : base;
}

function signInvitePart(payloadPart, secret) {
  return crypto.createHmac('sha256', secret).update(payloadPart).digest('base64url');
}

/** Creates a signed invite token. `exp` is a ms epoch timestamp. */
function createTeamInviteToken(claims, secret, now = Date.now()) {
  const ttlMinutes = Number.isFinite(Number(claims.ttlMinutes))
    ? Math.min(MAX_INVITE_TTL_MINUTES, Math.max(MIN_INVITE_TTL_MINUTES, Math.round(Number(claims.ttlMinutes))))
    : DEFAULT_INVITE_TTL_MINUTES;
  const payload = {
    v: 1,
    room: String(claims.room || ''),
    roomId: String(claims.roomId || 'main'),
    projectId: String(claims.projectId || ''),
    role: claims.role,
    iat: Number.isFinite(Number(claims.iat)) ? Number(claims.iat) : now,
    exp: Number.isFinite(Number(claims.exp)) ? Number(claims.exp) : now + ttlMinutes * 60 * 1000,
  };
  const payloadPart = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${payloadPart}.${signInvitePart(payloadPart, secret)}`;
}

/** Verifies signature, shape, and expiry. Returns the claims or null. */
function verifyTeamInviteToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || !token || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadPart, signature] = parts;
  if (!payloadPart || !signature) return null;
  const expected = signInvitePart(payloadPart, secret);
  if (!safeEqual(signature, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
    if (!claims || claims.v !== 1) return null;
    if (!isValidRole(claims.role)) return null;
    if (typeof claims.room !== 'string' || !claims.room) return null;
    if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.exp <= now) return null;
    return {
      room: claims.room,
      roomId: typeof claims.roomId === 'string' ? claims.roomId : 'main',
      projectId: typeof claims.projectId === 'string' ? claims.projectId : '',
      role: claims.role,
      iat: Number.isFinite(Number(claims.iat)) ? Number(claims.iat) : 0,
      exp: claims.exp,
    };
  } catch {
    return null;
  }
}

function normalizeWebhookUrls(value) {
  const entries = Array.isArray(value) ? value : String(value || '').split(',');
  const urls = [];
  for (const entry of entries) {
    const text = String(entry || '').trim();
    if (!text) continue;
    try {
      const parsed = new URL(text);
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !urls.includes(parsed.href)) {
        urls.push(parsed.href);
      }
    } catch {
      // Ignore invalid webhook URLs.
    }
    if (urls.length >= MAX_WEBHOOK_URLS) break;
  }
  return urls;
}

function loadOrCreateInviteSecret(dataDir) {
  const secretFile = path.join(dataDir, 'invite-secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(existing)) return Buffer.from(existing, 'hex');
    }
    const fresh = crypto.randomBytes(32);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(secretFile, fresh.toString('hex'), { mode: 0o600 });
    return fresh;
  } catch {
    return crypto.randomBytes(32);
  }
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
 * @param {string} [options.dataDir] Optional folder for room snapshots. Enables restart recovery.
 * @param {string} [options.webhookUrl] Optional webhook URL (or comma list) for review alerts.
 * @param {string} [options.inviteSecret] Optional invite signing secret. Defaults to a key-derived or saved random secret.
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

  const dataDir = options.dataDir ? path.resolve(String(options.dataDir)) : '';
  const webhookUrls = normalizeWebhookUrls(options.webhookUrl);
  const serverStartedAt = Date.now();

  /** @type {Map<string, { peers: Map<string, any>, clients: Map<string, Set<import('node:http').ServerResponse>>, state: any, stateBytes: number, rev: number, lastActivity: number }>} */
  const rooms = new Map();
  const activeStreams = new Set();
  let totalStateBytes = 0;
  /** @type {Array<{ time: string, status: number, method: string, path: string, message: string }>} */
  const recentErrors = [];
  const snapshotTimers = new Map();
  const dirtySnapshotRooms = new Set();
  let inviteSecret = null;

  function getInviteSecret() {
    if (inviteSecret) return inviteSecret;
    if (options.inviteSecret) {
      inviteSecret = Buffer.from(String(options.inviteSecret));
    } else if (key) {
      // Derive the invite secret from the relay key so invites survive restarts
      // and stop working when the key changes.
      inviteSecret = crypto.createHash('sha256').update(`schemav-invite:${key}`).digest();
    } else if (dataDir) {
      inviteSecret = loadOrCreateInviteSecret(dataDir);
    } else {
      inviteSecret = crypto.randomBytes(32);
    }
    return inviteSecret;
  }

  function requestPathname(req) {
    try {
      return new URL(req.url || '/', 'http://localhost').pathname.slice(0, 200);
    } catch {
      return '';
    }
  }

  function recordError(status, method, pathname, message) {
    recentErrors.push({
      time: new Date().toISOString(),
      status: Number(status) || 0,
      method: String(method || 'GET').toUpperCase(),
      path: pathname,
      message: String(message || '').slice(0, 240),
    });
    if (recentErrors.length > MAX_RECENT_ERRORS) {
      recentErrors.splice(0, recentErrors.length - MAX_RECENT_ERRORS);
    }
  }

  function sendJson(req, res, status, body) {
    if (status >= 400) {
      const pathname = requestPathname(req);
      if (pathname !== '/status.json' && pathname !== '/status') {
        recordError(
          status,
          req.method || 'GET',
          pathname,
          body && typeof body === 'object' && typeof body.error === 'string' ? body.error : ''
        );
      }
    }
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

  function getRequestHeader(req, name) {
    const value = req.headers[name];
    if (Array.isArray(value)) return String(value[0] || '').trim();
    return typeof value === 'string' ? value.trim() : '';
  }

  /**
   * Room access check. A valid invite is scoped to one room, fixes the role,
   * and replaces the relay key for that user. Without an invite, the key gate
   * applies when a key is configured.
   */
  function authorizeRoom(req, url, roomId) {
    const rawInvite = getRequestHeader(req, 'x-team-invite') || (url.searchParams.get('invite') || '').trim();
    if (rawInvite) {
      const invite = verifyTeamInviteToken(rawInvite, getInviteSecret());
      if (!invite) return { ok: false, status: 401, error: 'Invite is invalid or expired.' };
      if (invite.room !== roomId) return { ok: false, status: 403, error: 'Invite is for a different room.' };
      return { ok: true, invite };
    }
    if (key && !checkKey(req, url)) return { ok: false, status: 401, error: 'Invalid team sync key.' };
    return { ok: true, invite: null };
  }

  /** An invite is scoped to one project; reject requests that claim another project. */
  function inviteAllowsProject(invite, projectId) {
    if (!invite || !invite.projectId) return true;
    const pid = typeof projectId === 'string' ? projectId.trim() : '';
    return !pid || pid === invite.projectId;
  }

  function snapshotFilePath(roomId) {
    const digest = crypto.createHash('sha256').update(roomId).digest('hex');
    return path.join(dataDir, `${digest}.json`);
  }

  function writeRoomSnapshot(roomId) {
    if (!dataDir) return;
    const room = rooms.get(roomId);
    const file = snapshotFilePath(roomId);
    if (!room || !room.state) {
      try {
        fs.rmSync(file, { force: true });
      } catch {
        // Ignore missing or locked snapshot files.
      }
      return;
    }
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const payload = JSON.stringify({
        version: 1,
        roomId,
        rev: room.rev,
        savedAt: new Date().toISOString(),
        state: room.state,
      });
      const tmpFile = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmpFile, payload, { mode: 0o600 });
      fs.renameSync(tmpFile, file);
    } catch (error) {
      recordError(
        0,
        'SAVE',
        '/rooms',
        `Could not save room snapshot: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  function scheduleRoomSnapshot(roomId) {
    if (!dataDir) return;
    dirtySnapshotRooms.add(roomId);
    if (snapshotTimers.has(roomId)) return;
    const timer = setTimeout(() => {
      snapshotTimers.delete(roomId);
      if (!dirtySnapshotRooms.delete(roomId)) return;
      writeRoomSnapshot(roomId);
    }, SNAPSHOT_WRITE_DELAY_MS);
    timer.unref?.();
    snapshotTimers.set(roomId, timer);
  }

  function removeRoomSnapshot(roomId) {
    if (!dataDir) return;
    const timer = snapshotTimers.get(roomId);
    if (timer) {
      clearTimeout(timer);
      snapshotTimers.delete(roomId);
    }
    dirtySnapshotRooms.delete(roomId);
    try {
      fs.rmSync(snapshotFilePath(roomId), { force: true });
    } catch {
      // Ignore snapshot removal errors.
    }
  }

  function flushRoomSnapshots() {
    if (!dataDir) return;
    for (const timer of snapshotTimers.values()) clearTimeout(timer);
    snapshotTimers.clear();
    const pending = Array.from(dirtySnapshotRooms);
    dirtySnapshotRooms.clear();
    for (const roomId of pending) writeRoomSnapshot(roomId);
  }

  function loadPersistedRooms() {
    if (!dataDir) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dataDir);
    } catch {
      return;
    }
    for (const name of entries.sort()) {
      if (!name.endsWith('.json')) continue;
      if (rooms.size >= maxRooms) break;
      try {
        const raw = fs.readFileSync(path.join(dataDir, name), 'utf8');
        const parsed = JSON.parse(raw);
        const state = parsed && parsed.version === 1 ? parsed.state : null;
        if (
          !parsed ||
          typeof parsed.roomId !== 'string' ||
          !parsed.roomId ||
          !state ||
          typeof state !== 'object' ||
          !state.metadata ||
          typeof state.metadata !== 'object' ||
          !Array.isArray(state.sheets)
        ) {
          recordError(0, 'LOAD', '/rooms', 'Skipped an invalid room snapshot.');
          continue;
        }
        if (rooms.has(parsed.roomId)) continue;
        // Snapshot files are named by the hash of their room ID. Ignore any
        // file whose name does not belong to the room it claims to hold.
        if (snapshotFilePath(parsed.roomId) !== path.join(dataDir, name)) {
          recordError(0, 'LOAD', '/rooms', 'Skipped a room snapshot whose file name does not match its room.');
          continue;
        }
        const stateBytes = Buffer.byteLength(JSON.stringify(state), 'utf8');
        if (totalStateBytes + stateBytes > maxTotalStateBytes) {
          recordError(0, 'LOAD', '/rooms', 'Skipped a room snapshot because the state budget is full.');
          continue;
        }
        const storedRev = Number(parsed.rev);
        const restored = {
          peers: new Map(),
          clients: new Map(),
          state,
          stateBytes,
          rev: Number.isFinite(storedRev) && storedRev > 0 ? Math.floor(storedRev) : 1,
          lastActivity: Date.now(),
        };
        if (webhookUrls.length > 0) {
          // Existing reviews in a restored room must not alert again.
          restored.reviewSeen = emptyReviewSeen();
          updateReviewSeen(restored.reviewSeen, collectReviewAnnotations(state));
        }
        rooms.set(parsed.roomId, restored);
        totalStateBytes += stateBytes;
      } catch {
        recordError(0, 'LOAD', '/rooms', 'Skipped an unreadable room snapshot.');
      }
    }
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
        removeRoomSnapshot(roomId);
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
      // Never expose internal fields such as inviteExpiresAt.
      peers.push({
        clientId: peer.clientId,
        name: peer.name,
        role: peer.role,
        color: peer.color,
        projectId: peer.projectId,
        projectName: peer.projectName,
        sheetLabel: peer.sheetLabel,
        lastSeen: peer.lastSeen,
        source: peer.source,
      });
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
    const access = authorizeRoom(req, url, roomId);
    if (!access.ok) {
      sendJson(req, res, access.status, { error: access.error });
      return;
    }
    const clientId = (url.searchParams.get('clientId') || '').trim();
    const name = (url.searchParams.get('name') || 'Team Member').trim().slice(0, 40);
    const requestedRole = isValidRole(url.searchParams.get('role')) ? url.searchParams.get('role') : 'editor';
    // A valid invite fixes the role; the client cannot claim another role.
    const role = access.invite ? access.invite.role : requestedRole;
    const color = (url.searchParams.get('color') || '#38bdf8').slice(0, 9);
    const projectId = (url.searchParams.get('projectId') || '').trim();
    const projectName = (url.searchParams.get('projectName') || '').trim().slice(0, 80);
    const sheetLabel = (url.searchParams.get('sheet') || '').trim().slice(0, 80);
    if (!clientId) {
      sendJson(req, res, 400, { error: 'clientId is required.' });
      return;
    }
    if (!inviteAllowsProject(access.invite, projectId)) {
      sendJson(req, res, 403, { error: 'Invite is for a different project.' });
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
      ...(access.invite ? { inviteExpiresAt: access.invite.exp } : {}),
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
      const current = room.peers.get(clientId);
      if (current && current.inviteExpiresAt && Date.now() >= current.inviteExpiresAt) {
        // Invite expired while connected: close the stream; cleanup runs on close.
        try {
          res.end();
        } catch {
          // Ignore already-closed streams.
        }
        return;
      }
      try {
        res.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        // handled on close
      }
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
    const access = authorizeRoom(req, url, roomId);
    if (!access.ok) {
      sendJson(req, res, access.status, { error: access.error });
      return;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(req, res, 400, { error: err.message });
      return;
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      sendJson(req, res, 400, { error: 'A JSON object body is required.' });
      return;
    }
    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
    if (!clientId) {
      sendJson(req, res, 400, { error: 'clientId is required.' });
      return;
    }
    if (!inviteAllowsProject(access.invite, typeof body.projectId === 'string' ? body.projectId : '')) {
      sendJson(req, res, 403, { error: 'Invite is for a different project.' });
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
      role: access.invite
        ? access.invite.role
        : isValidRole(body.role)
          ? body.role
          : 'editor',
      color: typeof body.color === 'string' ? body.color.slice(0, 9) : '#38bdf8',
      projectId: typeof body.projectId === 'string' ? body.projectId : '',
      projectName: typeof body.projectName === 'string' ? body.projectName.slice(0, 80) : '',
      sheetLabel: typeof body.sheetLabel === 'string' ? body.sheetLabel.slice(0, 80) : '',
      lastSeen: Date.now(),
      source: 'cloud',
      ...(access.invite ? { inviteExpiresAt: access.invite.exp } : {}),
    });
    broadcastPresence(roomId);
    sendJson(req, res, 200, { ok: true, peers: publicPeers(room) });
  }

  async function handleGetState(roomId, req, res, url) {
    const access = authorizeRoom(req, url, roomId);
    if (!access.ok) {
      sendJson(req, res, access.status, { error: access.error });
      return;
    }
    const scopedProject = roomId.includes('::') ? roomId.slice(roomId.indexOf('::') + 2) : '';
    if (!inviteAllowsProject(access.invite, scopedProject)) {
      sendJson(req, res, 403, { error: 'Invite is for a different project.' });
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
    const access = authorizeRoom(req, url, roomId);
    if (!access.ok) {
      sendJson(req, res, access.status, { error: access.error });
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
    const bodyProjectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
    const metadataProjectId =
      body.metadata && typeof body.metadata.id === 'string' ? body.metadata.id.trim() : '';
    if (
      !inviteAllowsProject(access.invite, bodyProjectId) ||
      !inviteAllowsProject(access.invite, metadataProjectId)
    ) {
      sendJson(req, res, 403, { error: 'Invite is for a different project.' });
      return;
    }
    const requestedRole = isValidRole(body.role) ? body.role : 'viewer';
    // A valid invite fixes the role; the body cannot escalate it.
    const role = access.invite ? access.invite.role : requestedRole;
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
    if (webhookUrls.length > 0) {
      const afterReview = collectReviewAnnotations(state);
      if (!room.reviewSeen) {
        // The first push for a room sets the alert baseline.
        room.reviewSeen = emptyReviewSeen();
        updateReviewSeen(room.reviewSeen, afterReview);
      } else {
        const reviewEvents = buildReviewEvents(room.reviewSeen, afterReview, {
          roomId,
          projectId: state.projectId,
          projectName:
            state.metadata && typeof state.metadata.name === 'string' ? state.metadata.name : '',
        });
        updateReviewSeen(room.reviewSeen, afterReview);
        dispatchWebhookEvents(reviewEvents);
      }
    }
    room.rev += 1;
    room.state = state;
    room.stateBytes = stateBytes;
    totalStateBytes += stateBytes - previousStateBytes;
    scheduleRoomSnapshot(roomId);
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

  async function handleCreateInvite(roomId, req, res, url) {
    // Creating invites is an admin action: it needs the relay key when one is set.
    if (key && !checkKey(req, url)) {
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
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      sendJson(req, res, 400, { error: 'A JSON object body is required.' });
      return;
    }
    const role = isValidRole(body.role) ? body.role : '';
    if (!role) {
      sendJson(req, res, 400, { error: 'Role must be owner, editor, or viewer.' });
      return;
    }
    const baseRoomId =
      typeof body.roomId === 'string' && body.roomId.trim()
        ? body.roomId.trim().slice(0, 60)
        : 'main';
    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
    if (buildScopedRoomId(baseRoomId, projectId) !== roomId) {
      sendJson(req, res, 400, { error: 'Invite room does not match roomId and projectId.' });
      return;
    }
    const ttlRaw = Number(body.ttlMinutes);
    const ttlMinutes = Number.isFinite(ttlRaw)
      ? Math.min(MAX_INVITE_TTL_MINUTES, Math.max(MIN_INVITE_TTL_MINUTES, Math.round(ttlRaw)))
      : DEFAULT_INVITE_TTL_MINUTES;
    const now = Date.now();
    const exp = now + ttlMinutes * 60 * 1000;
    const token = createTeamInviteToken(
      { room: roomId, roomId: baseRoomId, projectId, role, iat: now, exp },
      getInviteSecret()
    );
    sendJson(req, res, 200, {
      ok: true,
      token,
      room: roomId,
      roomId: baseRoomId,
      projectId,
      role,
      expiresAt: new Date(exp).toISOString(),
    });
  }

  function collectReviewAnnotations(state) {
    const annotations = new Map();
    const sheets = state && Array.isArray(state.sheets) ? state.sheets : [];
    for (const sheet of sheets) {
      if (!sheet || typeof sheet !== 'object') continue;
      const sheetLabel =
        typeof sheet.sheetNumber === 'string' && sheet.sheetNumber.trim()
          ? sheet.sheetNumber.trim().slice(0, 40)
          : typeof sheet.name === 'string'
            ? sheet.name.trim().slice(0, 40)
            : '';
      const pins = Array.isArray(sheet.annotations) ? sheet.annotations : [];
      for (const pin of pins) {
        if (!pin || typeof pin !== 'object' || typeof pin.id !== 'string' || !pin.id) continue;
        const replies = Array.isArray(pin.replies) ? pin.replies : [];
        const lastReply =
          replies.length > 0 && replies[replies.length - 1] && typeof replies[replies.length - 1] === 'object'
            ? replies[replies.length - 1]
            : null;
        annotations.set(pin.id, {
          id: pin.id,
          status: typeof pin.status === 'string' ? pin.status : 'open',
          author:
            typeof pin.author === 'string' && pin.author.trim()
              ? pin.author.trim().slice(0, 80)
              : 'Teammate',
          comment: typeof pin.comment === 'string' ? pin.comment.trim().slice(0, 400) : '',
          kind: pin.kind === 'redline' ? 'redline' : 'pin',
          sheet: sheetLabel,
          target: typeof pin.targetLabel === 'string' ? pin.targetLabel.trim().slice(0, 80) : '',
          replyCount: replies.length,
          lastReplyAuthor:
            lastReply && typeof lastReply.author === 'string' ? lastReply.author.trim().slice(0, 80) : '',
          lastReplyComment:
            lastReply && typeof lastReply.comment === 'string'
              ? lastReply.comment.trim().slice(0, 400)
              : '',
          approvedBy: typeof pin.approvedBy === 'string' ? pin.approvedBy.trim().slice(0, 80) : '',
        });
      }
    }
    const signOff =
      state && state.metadata && state.metadata.signOff && typeof state.metadata.signOff === 'object'
        ? state.metadata.signOff
        : null;
    return {
      annotations,
      signOffSigned: Boolean(signOff && signOff.signed),
      signee: signOff && typeof signOff.signee === 'string' ? signOff.signee.trim().slice(0, 80) : '',
    };
  }

  function emptyReviewSeen() {
    return { annotations: new Map(), signOffSigned: false };
  }

  /** Review alert tracking is monotonic so stale or reordered pushes do not repeat alerts. */
  function updateReviewSeen(seen, snapshot) {
    for (const [id, item] of snapshot.annotations.entries()) {
      const known = seen.annotations.get(id);
      if (!known) {
        seen.annotations.set(id, {
          author: item.author,
          status: item.status,
          replyCount: item.replyCount,
        });
        continue;
      }
      if (item.replyCount > known.replyCount) known.replyCount = item.replyCount;
      if (item.status === 'approved') known.status = 'approved';
    }
    if (snapshot.signOffSigned) seen.signOffSigned = true;
  }

  /** Detects review notes, replies, approvals, and sign-offs not reported for this room yet. */
  function buildReviewEvents(seen, after, context) {
    if (webhookUrls.length === 0) return [];
    const events = [];
    const trimText = (value, max = 1400) => (value.length > max ? `${value.slice(0, max - 1)}\u2026` : value);
    const projectLabel = context.projectName || 'SchemAV project';
    const where = (item) =>
      item.sheet ? ` (${item.sheet}${item.target ? ` \u00b7 ${item.target}` : ''})` : '';
    const base = {
      service: 'SchemAV Team Sync Relay',
      room: context.roomId,
      projectId: context.projectId || '',
      projectName: projectLabel,
      time: new Date().toISOString(),
    };
    for (const [id, item] of after.annotations.entries()) {
      const prev = seen.annotations.get(id);
      if (!prev) {
        const bodyText = item.comment || (item.kind === 'redline' ? 'Redline markup added.' : '');
        const summary = `${item.author} added a ${item.kind === 'redline' ? 'redline' : 'review note'}${where(item)}${bodyText ? `: ${bodyText}` : ''}`;
        events.push({
          ...base,
          event: 'review.comment',
          author: item.author,
          comment: item.comment,
          sheet: item.sheet,
          target: item.target,
          status: item.status,
          text: trimText(`SchemAV: ${summary} \u2014 ${projectLabel}`),
        });
        continue;
      }
      if (item.replyCount > prev.replyCount) {
        const replyAuthor = item.lastReplyAuthor || 'Teammate';
        const replyText = item.lastReplyComment || '';
        const summary = `${replyAuthor} replied to ${prev.author}'s review note${where(item)}${replyText ? `: ${replyText}` : ''}`;
        events.push({
          ...base,
          event: 'review.reply',
          author: replyAuthor,
          comment: replyText,
          sheet: item.sheet,
          target: item.target,
          status: item.status,
          text: trimText(`SchemAV: ${summary} \u2014 ${projectLabel}`),
        });
      }
      if (item.status === 'approved' && prev.status !== 'approved') {
        const actor = item.approvedBy || item.author;
        events.push({
          ...base,
          event: 'review.approved',
          author: actor,
          comment: item.comment,
          sheet: item.sheet,
          target: item.target,
          status: item.status,
          text: trimText(`SchemAV: ${actor} approved a review note${where(item)} \u2014 ${projectLabel}`),
        });
      }
    }
    if (after.signOffSigned && !seen.signOffSigned) {
      const actor = after.signee || 'The team';
      events.push({
        ...base,
        event: 'project.signoff',
        author: after.signee || '',
        text: trimText(`SchemAV: ${actor} signed off "${projectLabel}".`),
      });
    }
    return events;
  }

  function dispatchWebhookEvents(events) {
    if (events.length === 0 || webhookUrls.length === 0) return;
    for (const payload of events) {
      for (const targetUrl of webhookUrls) {
        void fetch(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'SchemAV-Relay/1.0' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
        })
          .then((response) => {
            if (!response.ok) {
              recordError(0, 'POST', '/webhook', `Review webhook returned ${response.status}.`);
            }
          })
          .catch(() => {
            // Never log the webhook URL: chat webhook URLs often contain secrets.
            recordError(0, 'POST', '/webhook', 'Review webhook request failed.');
          });
      }
    }
  }

  function buildStatusPayload() {
    const now = Date.now();
    const roomRows = [];
    let totalClients = 0;
    for (const [roomId, room] of rooms.entries()) {
      const peers = publicPeers(room);
      totalClients += room.clients.size;
      const state = room.state;
      roomRows.push({
        roomId,
        projectId: state && typeof state.projectId === 'string' ? state.projectId : '',
        projectName:
          state && state.metadata && typeof state.metadata.name === 'string'
            ? state.metadata.name.slice(0, 80)
            : '',
        clients: room.clients.size,
        peers: peers.length,
        rev: room.rev,
        stateBytes: room.stateBytes || 0,
        lastActivityMs: room.lastActivity,
        lastActivity: new Date(room.lastActivity).toISOString(),
        idleSeconds: Math.max(0, Math.round((now - room.lastActivity) / 1000)),
        updatedAt: state && typeof state.sentAt === 'string' ? state.sentAt : null,
      });
    }
    roomRows.sort((a, b) => b.lastActivityMs - a.lastActivityMs);
    const memory = process.memoryUsage();
    return {
      service: 'SchemAV Team Sync Relay',
      time: new Date(now).toISOString(),
      startedAt: new Date(serverStartedAt).toISOString(),
      uptimeSeconds: Math.max(0, Math.round((now - serverStartedAt) / 1000)),
      hostedApp: Boolean(staticDir),
      keyRequired: Boolean(key),
      persistence: Boolean(dataDir),
      webhookEnabled: webhookUrls.length > 0,
      limits: {
        maxRooms,
        roomTtlMs,
        maxTotalStateBytes,
        maxBodyBytes: MAX_BODY_BYTES,
      },
      totals: {
        rooms: rooms.size,
        clients: totalClients,
        stateBytes: totalStateBytes,
        memoryRssBytes: memory.rss,
        memoryHeapUsedBytes: memory.heapUsed,
        memoryHeapTotalBytes: memory.heapTotal,
      },
      rooms: roomRows.slice(0, MAX_STATUS_ROOMS).map(({ lastActivityMs, ...room }) => room),
      errors: recentErrors.slice().reverse(),
    };
  }

  loadPersistedRooms();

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
          'Access-Control-Allow-Headers': 'Content-Type, X-Team-Key, X-Team-Invite',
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
        persistence: Boolean(dataDir),
        time: new Date().toISOString(),
      });

      if (url.pathname === '/health') {
        sendJson(req, res, 200, healthPayload());
        return;
      }

      if (url.pathname === '/status' && (method === 'GET' || method === 'HEAD')) {
        const body = Buffer.from(buildRelayStatusHtml(), 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': String(body.length),
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy':
            "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
        });
        if (method === 'HEAD') res.end();
        else res.end(body);
        return;
      }

      if (url.pathname === '/status.json' && method === 'GET') {
        if (key && !checkKey(req, url)) {
          sendJson(req, res, 401, { error: 'Invalid team sync key.' });
          return;
        }
        sendJson(req, res, 200, buildStatusPayload());
        return;
      }

      if (url.pathname === '/' && !staticDir) {
        sendJson(req, res, 200, healthPayload());
        return;
      }

      const match = url.pathname.match(/^\/rooms\/([^/]+)\/(events|presence|state|invites)$/);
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
        if (action === 'invites' && method === 'POST') {
          await handleCreateInvite(roomId, req, res, url);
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
      // Save pending room snapshots synchronously before the server stops.
      flushRoomSnapshots();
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
  server.flushSnapshots = flushRoomSnapshots;
  server.dataDir = dataDir;

  return server;
}

/** Self-contained read-only status page served at /status. */
function buildRelayStatusHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SchemAV Relay Status</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0b1120; color: #e2e8f0; font: 14px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 1100px; margin: 0 auto; padding: 24px 18px 48px; }
  header { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; justify-content: space-between; margin-bottom: 18px; }
  h1 { font-size: 20px; margin: 0; letter-spacing: -0.01em; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; color: #94a3b8; margin: 26px 0 8px; }
  .muted { color: #94a3b8; font-size: 12px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
  .card { border: 1px solid #1e293b; background: #0f172a; border-radius: 10px; padding: 12px 14px; }
  .card .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; }
  .card .value { font-size: 20px; font-weight: 600; margin-top: 2px; font-variant-numeric: tabular-nums; }
  .card .note { font-size: 11px; color: #64748b; margin-top: 2px; }
  .table-wrap { border: 1px solid #1e293b; border-radius: 10px; overflow: auto; background: #0f172a; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #1e293b; vertical-align: top; }
  th { font-size: 11px; color: #94a3b8; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; background: #111c33; white-space: nowrap; }
  tr:last-child td { border-bottom: 0; }
  td.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; word-break: break-word; }
  .empty { padding: 14px; color: #94a3b8; font-size: 12px; }
  .error { color: #fda4af; margin-top: 14px; }
  .panel { border: 1px solid #334155; background: #0f172a; border-radius: 10px; padding: 16px; max-width: 420px; }
  .row { display: flex; gap: 8px; margin-top: 10px; }
  input { flex: 1; min-width: 0; border-radius: 8px; border: 1px solid #334155; background: #0b1120; color: #e2e8f0; padding: 8px 10px; font: inherit; }
  button { border: 0; border-radius: 8px; padding: 8px 14px; background: #38bdf8; color: #082f49; font-weight: 600; cursor: pointer; }
  button:hover { background: #7dd3fc; }
  footer { margin-top: 28px; color: #64748b; font-size: 11px; }
</style>
</head>
<body>
<main>
  <header>
    <div>
      <h1>SchemAV Relay Status</h1>
      <div class="muted">Read-only view of this relay.</div>
    </div>
    <div class="muted" id="updated">Loading...</div>
  </header>
  <section id="key-panel" class="panel" hidden>
    <strong>Relay key required</strong>
    <p class="muted" style="margin:6px 0 0">Enter the shared relay key to view status. It stays in this browser tab only.</p>
    <div class="row">
      <input id="key-input" type="password" autocomplete="off" placeholder="Relay key" aria-label="Relay key">
      <button id="key-button" type="button">View Status</button>
    </div>
    <p id="key-error" class="error" hidden></p>
  </section>
  <p id="page-error" class="error" role="alert" hidden></p>
  <div id="content" hidden>
    <div class="cards" id="cards"></div>
    <h2>Active rooms</h2>
    <div class="table-wrap"><div id="rooms"></div></div>
    <h2>Recent errors</h2>
    <div class="table-wrap"><div id="errors"></div></div>
  </div>
  <footer>Refreshes every 5 seconds. Room names include project IDs; keep this page on a trusted network.</footer>
</main>
<script>
(function () {
  'use strict';
  var KEY_STORAGE = 'schemav_relay_status_key';
  var key = '';
  try { key = window.sessionStorage.getItem(KEY_STORAGE) || ''; } catch (err) { key = ''; }
  var keyPanel = document.getElementById('key-panel');
  var keyInput = document.getElementById('key-input');
  var keyError = document.getElementById('key-error');
  var pageError = document.getElementById('page-error');
  var content = document.getElementById('content');
  var updated = document.getElementById('updated');

  function bytes(value) {
    var n = Number(value) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }
  function duration(seconds) {
    var s = Math.max(0, Math.floor(Number(seconds) || 0));
    var d = Math.floor(s / 86400); s %= 86400;
    var h = Math.floor(s / 3600); s %= 3600;
    var m = Math.floor(s / 60); s %= 60;
    if (d > 0) return d + 'd ' + h + 'h';
    if (h > 0) return h + 'h ' + m + 'm';
    if (m > 0) return m + 'm ' + s + 's';
    return s + 's';
  }
  function idle(seconds) {
    if (seconds < 60) return seconds + 's';
    if (seconds < 3600) return Math.floor(seconds / 60) + 'm';
    if (seconds < 86400) return Math.floor(seconds / 3600) + 'h';
    return Math.floor(seconds / 86400) + 'd';
  }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function addCard(label, value, note) {
    var card = el('div', 'card');
    card.appendChild(el('div', 'label', label));
    card.appendChild(el('div', 'value', value));
    if (note) card.appendChild(el('div', 'note', note));
    document.getElementById('cards').appendChild(card);
  }
  function buildTable(target, headers, rows) {
    target.textContent = '';
    if (!rows.length) {
      target.appendChild(el('div', 'empty', 'Nothing to show.'));
      return;
    }
    var table = el('table');
    var thead = el('thead');
    var headRow = el('tr');
    headers.forEach(function (label) { headRow.appendChild(el('th', '', label)); });
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = el('tbody');
    rows.forEach(function (cells) {
      var tr = el('tr');
      cells.forEach(function (cell) {
        var isObject = cell && typeof cell === 'object';
        var td = el('td', isObject && cell.mono ? 'mono' : '', isObject ? cell.text : cell);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    target.appendChild(table);
  }
  function render(data) {
    document.getElementById('cards').textContent = '';
    addCard('Rooms', data.totals.rooms, 'Limit ' + data.limits.maxRooms);
    addCard('Connected clients', data.totals.clients);
    addCard('State memory', bytes(data.totals.stateBytes), 'Limit ' + bytes(data.limits.maxTotalStateBytes));
    addCard('Process memory', bytes(data.totals.memoryRssBytes), 'Heap ' + bytes(data.totals.memoryHeapUsedBytes));
    addCard('Uptime', duration(data.uptimeSeconds), 'Started ' + new Date(data.startedAt).toLocaleString());
    addCard('Saved rooms', data.persistence ? 'On' : 'Off', data.persistence ? 'Snapshots survive restart' : 'Set TEAM_SYNC_DATA_DIR to enable');
    addCard('Review alerts', data.webhookEnabled ? 'On' : 'Off', data.webhookEnabled ? 'Webhook configured' : 'Set TEAM_SYNC_WEBHOOK_URL to enable');
    var roomRows = (data.rooms || []).map(function (room) {
      return [
        { text: room.roomId, mono: true },
        room.projectName || '(no state yet)',
        String(room.clients),
        bytes(room.stateBytes),
        String(room.rev),
        idle(room.idleSeconds)
      ];
    });
    buildTable(document.getElementById('rooms'), ['Room', 'Project', 'Clients', 'State size', 'Rev', 'Idle'], roomRows);
    var errorRows = (data.errors || []).map(function (item) {
      return [
        new Date(item.time).toLocaleString(),
        String(item.status),
        item.method,
        { text: item.path, mono: true },
        item.message || ''
      ];
    });
    buildTable(document.getElementById('errors'), ['Time', 'Status', 'Method', 'Path', 'Message'], errorRows);
    updated.textContent = 'Updated ' + new Date(data.time).toLocaleTimeString() + ' \u00b7 key ' + (data.keyRequired ? 'required' : 'not set');
    content.hidden = false;
    keyPanel.hidden = true;
    pageError.hidden = true;
  }
  function load(fromKeySubmit) {
    var headers = {};
    if (key) headers['X-Team-Key'] = key;
    fetch('/status.json', { headers: headers, cache: 'no-store' })
      .then(function (response) {
        if (response.status === 401) return { unauthorized: true };
        if (!response.ok) throw new Error('Relay returned ' + response.status + '.');
        return response.json();
      })
      .then(function (data) {
        if (data && data.unauthorized) {
          content.hidden = true;
          keyPanel.hidden = false;
          updated.textContent = 'Relay key required';
          if (fromKeySubmit) {
            keyError.textContent = 'That key was not accepted.';
            keyError.hidden = false;
          }
          if (document.activeElement !== keyInput) keyInput.focus();
          return;
        }
        keyError.hidden = true;
        render(data);
      })
      .catch(function (error) {
        pageError.textContent = 'Could not load relay status: ' + (error && error.message ? error.message : 'network error');
        pageError.hidden = false;
        updated.textContent = 'Disconnected';
      });
  }
  function submitKey() {
    var next = keyInput.value.trim();
    if (!next) { keyError.textContent = 'Enter the relay key.'; keyError.hidden = false; return; }
    key = next;
    keyError.hidden = true;
    try { window.sessionStorage.setItem(KEY_STORAGE, key); } catch (err) {}
    load(true);
  }
  document.getElementById('key-button').addEventListener('click', submitKey);
  keyInput.addEventListener('keydown', function (event) { if (event.key === 'Enter') submitKey(); });
  load();
  window.setInterval(function () { if (!keyPanel.hidden && !key) return; load(); }, 5000);
})();
</script>
</body>
</html>`;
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
      maxTotalStateBytes: options.maxTotalStateBytes,
      dataDir: options.dataDir,
      webhookUrl: options.webhookUrl,
      inviteSecret: options.inviteSecret,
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
      persistence: Boolean(options.dataDir),
      webhookEnabled: Boolean(options.webhookUrl),
      localUrl,
      shareUrls,
      primaryUrl,
      statusUrl: `${localUrl}/status`,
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
  buildScopedRoomId,
  createTeamInviteToken,
  verifyTeamInviteToken,
};
