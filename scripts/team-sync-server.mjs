#!/usr/bin/env node
/**
 * SchemAV optional team sync relay.
 *
 * A tiny dependency-free HTTP + Server-Sent Events relay for live presence and
 * project state exchange on a LAN or private server. The app still works fully
 * offline without it; this server keeps room state in memory and replaces it
 * with each push (clients merge shared state with the existing smart JSON merge).
 *
 * Run:  npm run team:sync
 * Auth: optional shared key via TEAM_SYNC_KEY (clients append ?key=... or X-Team-Key).
 */
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const DEFAULT_PORT = Number(process.env.TEAM_SYNC_PORT || 8787);
const TEAM_KEY = (process.env.TEAM_SYNC_KEY || '').trim();
const MAX_BODY_BYTES = 12 * 1024 * 1024;

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Team-Key',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function checkKey(req, url) {
  if (!TEAM_KEY) return true;
  const headerKey = req.headers['x-team-key'];
  const queryKey = url.searchParams.get('key');
  return headerKey === TEAM_KEY || queryKey === TEAM_KEY;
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

function isValidRole(role) {
  return role === 'owner' || role === 'editor' || role === 'viewer';
}

export function createTeamSyncServer() {
  /** @type {Map<string, { peers: Map<string, any>, clients: Map<string, Set<import('node:http').ServerResponse>>, state: any, rev: number }>} */
  const rooms = new Map();

  function getRoom(roomId) {
    if (!rooms.has(roomId)) {
      rooms.set(roomId, {
        peers: new Map(),
        clients: new Map(),
        state: null,
        rev: 0,
      });
    }
    return rooms.get(roomId);
  }

  function publicPeers(room) {
    const now = Date.now();
    const peers = [];
    for (const [clientId, peer] of room.peers.entries()) {
      if (now - peer.lastSeen > 15000) {
        room.peers.delete(clientId);
        continue;
      }
      peers.push(peer);
    }
    return peers;
  }

  function broadcast(roomId, event, data) {
    const room = getRoom(roomId);
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const [clientId, streams] of room.clients.entries()) {
      for (const res of streams) {
        try {
          res.write(payload);
        } catch {
          room.clients.delete(clientId);
        }
      }
    }
  }

  function broadcastPresence(roomId) {
    const room = getRoom(roomId);
    broadcast(roomId, 'presence', { peers: publicPeers(room), roomId });
  }

  function handleSse(roomId, req, res, url) {
    if (!checkKey(req, url)) {
      sendJson(res, 401, { error: 'Invalid team sync key.' });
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
      sendJson(res, 400, { error: 'clientId is required.' });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 2500\n\n`);

    const room = getRoom(roomId);
    let set = room.clients.get(clientId);
    if (!set) {
      set = new Set();
      room.clients.set(clientId, set);
    }
    set.add(res);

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
    }, 5000);

    const cleanup = () => {
      clearInterval(heartbeat);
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
      sendJson(res, 401, { error: 'Invalid team sync key.' });
      return;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
    if (!clientId) {
      sendJson(res, 400, { error: 'clientId is required.' });
      return;
    }
    const room = getRoom(roomId);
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
    sendJson(res, 200, { ok: true, peers: publicPeers(room) });
  }

  async function handleGetState(roomId, req, res, url) {
    if (!checkKey(req, url)) {
      sendJson(res, 401, { error: 'Invalid team sync key.' });
      return;
    }
    const room = getRoom(roomId);
    sendJson(res, 200, { rev: room.rev, state: room.state });
  }

  async function handlePostState(roomId, req, res, url) {
    if (!checkKey(req, url)) {
      sendJson(res, 401, { error: 'Invalid team sync key.' });
      return;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    if (!body || typeof body !== 'object' || !body.metadata || !Array.isArray(body.sheets)) {
      sendJson(res, 400, { error: 'A project state with metadata and sheets is required.' });
      return;
    }
    const role = isValidRole(body.role) ? body.role : 'viewer';
    if (role === 'viewer') {
      sendJson(res, 403, { error: 'Viewers cannot push project changes.' });
      return;
    }
    const clientId = typeof body.clientId === 'string' ? body.clientId : '';
    const room = getRoom(roomId);
    room.rev += 1;
    const state = {
      clientId,
      fromName: typeof body.fromName === 'string' ? body.fromName.slice(0, 40) : 'Teammate',
      role,
      projectId: typeof body.projectId === 'string' ? body.projectId : body.metadata.id || '',
      activeSheetId: typeof body.activeSheetId === 'string' ? body.activeSheetId : '',
      metadata: body.metadata,
      sheets: body.sheets,
      hash: typeof body.hash === 'string' ? body.hash : '',
      sentAt: new Date().toISOString(),
    };
    room.state = state;
    // Send to every connected client except the sender.
    const payload = `event: state\ndata: ${JSON.stringify({ ...state, rev: room.rev })}\n\n`;
    for (const [id, streams] of room.clients.entries()) {
      if (id === clientId) continue;
      for (const stream of streams) {
        try {
          stream.write(payload);
        } catch {
          room.clients.delete(id);
        }
      }
    }
    sendJson(res, 200, { ok: true, rev: room.rev });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, X-Team-Key',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      });
      res.end();
      return;
    }

    if (url.pathname === '/' || url.pathname === '/health') {
      sendJson(res, 200, {
        ok: true,
        service: 'SchemAV Team Sync Relay',
        rooms: rooms.size,
        time: new Date().toISOString(),
      });
      return;
    }

    const match = url.pathname.match(/^\/rooms\/([^/]+)\/(events|presence|state)$/);
    if (!match) {
      sendJson(res, 404, { error: 'Not found.' });
      return;
    }
    const roomId = decodeURIComponent(match[1]).slice(0, 80);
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
    sendJson(res, 405, { error: 'Method not allowed.' });
  });

  return server;
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const server = createTeamSyncServer();
  server.listen(DEFAULT_PORT, '0.0.0.0', () => {
    console.log(`SchemAV team sync relay listening on http://0.0.0.0:${DEFAULT_PORT}`);
    console.log('Open Project -> Team Workspace in SchemAV and enter this URL.');
  });
}
