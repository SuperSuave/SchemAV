import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import relayModule from '../electron/team-sync-relay.cjs';
import { createTeamSyncServer } from './team-sync-server.mjs';

const { startTeamSyncRelay, createTeamInviteToken } = relayModule;

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ base: `http://127.0.0.1:${address.port}`, port: address.port });
    });
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('team sync relay stores editor state with library and rejects viewer pushes', async () => {
  const server = createTeamSyncServer();
  const { base } = await listen(server);
  try {
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.ok, true);

    const metadata = { id: 'proj-1', name: 'Test Project' };
    const sheets = [{ id: 'sheet-1', name: 'Sheet 1', devices: [], cables: [] }];
    const library = {
      templates: [
        {
          id: 'custom-1',
          model: 'MX-100',
          manufacturer: 'AVCorp',
          category: 'video-switch',
          width: 260,
          height: 120,
          inputs: [],
          outputs: [],
          templateVersion: 1,
          templateUpdatedAt: '2026-12-22T10:00:00.000Z',
        },
      ],
      installedPacks: [],
      updatedAt: '2026-12-22T10:00:00.000Z',
    };

    const viewerPush = await fetch(`${base}/rooms/demo/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: 'client-viewer',
        fromName: 'Viewer',
        role: 'viewer',
        projectId: 'proj-1',
        activeSheetId: 'sheet-1',
        metadata,
        sheets,
        hash: 'abc',
      }),
    });
    assert.equal(viewerPush.status, 403);

    const editorPush = await fetch(`${base}/rooms/demo/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: 'client-editor',
        fromName: 'Editor',
        role: 'editor',
        projectId: 'proj-1',
        activeSheetId: 'sheet-1',
        metadata,
        sheets,
        library,
        hash: 'abc',
      }),
    });
    assert.equal(editorPush.status, 200);

    const stateResponse = await fetch(`${base}/rooms/demo/state`);
    assert.equal(stateResponse.status, 200);
    const stateBody = await stateResponse.json();
    assert.equal(stateBody.rev, 1);
    assert.equal(stateBody.state.fromName, 'Editor');
    assert.equal(stateBody.state.sheets.length, 1);
    assert.equal(stateBody.state.library.templates[0].id, 'custom-1');

    const invalid = await fetch(`${base}/rooms/demo/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'editor' }),
    });
    assert.equal(invalid.status, 400);

    const presence = await fetch(`${base}/rooms/demo/presence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'client-editor', name: 'Editor', role: 'editor', color: '#38bdf8' }),
    });
    assert.equal(presence.status, 200);
    const presenceBody = await presence.json();
    assert.equal(presenceBody.ok, true);
    assert.equal(presenceBody.peers.length, 1);

    // SSE clients get presence, the latest state, then a ready event in that order.
    const controller = new AbortController();
    const sseResponse = await fetch(
      `${base}/rooms/demo/events?clientId=client-sse&name=SSE&role=viewer&projectId=proj-1`,
      { signal: controller.signal }
    );
    assert.equal(sseResponse.status, 200);
    const reader = sseResponse.body.getReader();
    const decoder = new TextDecoder();
    let sseText = '';
    for (let i = 0; i < 20 && !sseText.includes('event: ready'); i += 1) {
      const { value, done } = await reader.read();
      if (done) break;
      sseText += decoder.decode(value, { stream: true });
    }
    await reader.cancel().catch(() => {});
    controller.abort();
    assert.match(sseText, /event: presence/);
    assert.match(sseText, /event: state/);
    assert.match(sseText, /event: ready/);
    assert.ok(sseText.includes('custom-1'));
    assert.ok(sseText.indexOf('event: state') < sseText.indexOf('event: ready'));
  } finally {
    await close(server);
  }
});

test('relay key option protects API and SSE routes with header or query key', async () => {
  const server = createTeamSyncServer({ key: 'team-secret' });
  const { base } = await listen(server);
  try {
    const metadata = { id: 'proj-1', name: 'Test Project' };
    const sheets = [{ id: 'sheet-1', name: 'Sheet 1', devices: [], cables: [] }];
    const payload = {
      clientId: 'client-editor',
      fromName: 'Editor',
      role: 'editor',
      projectId: 'proj-1',
      activeSheetId: 'sheet-1',
      metadata,
      sheets,
      hash: 'abc',
    };

    assert.equal((await fetch(`${base}/rooms/demo/state`)).status, 401);
    assert.equal(
      (
        await fetch(`${base}/rooms/demo/state`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      ).status,
      401
    );
    assert.equal((await fetch(`${base}/rooms/demo/events?clientId=client-1`)).status, 401);

    const headerResponse = await fetch(`${base}/rooms/demo/state`, {
      headers: { 'X-Team-Key': 'team-secret' },
    });
    assert.equal(headerResponse.status, 200);

    const queryPush = await fetch(`${base}/rooms/demo/state?key=team-secret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(queryPush.status, 200);

    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).keyRequired, true);
  } finally {
    await close(server);
  }
});

test('hosted mode serves the built app, injects the runtime relay URL, and blocks unlisted origins', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schemav-hosted-'));
  fs.mkdirSync(path.join(tmpDir, 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(tmpDir, 'index.html'),
    '<!doctype html><html><head><title>SchemAV</title></head><body><div id="root"></div></body></html>'
  );
  fs.writeFileSync(path.join(tmpDir, 'assets', 'app.js'), 'console.log("schemav");');

  const server = createTeamSyncServer({
    staticDir: tmpDir,
    allowedOrigin: 'https://app.example.com',
  });
  const { base } = await listen(server);
  try {
    const indexResponse = await fetch(`${base}/`);
    assert.equal(indexResponse.status, 200);
    assert.match(indexResponse.headers.get('content-type') || '', /text\/html/);
    const html = await indexResponse.text();
    assert.ok(
      html.includes(`window.__SCHEMAV_RUNTIME_CONFIG__={"teamSyncUrl":"${base}"};`),
      'index.html should inject the same-origin relay URL'
    );

    // Proxied requests use the forwarded public origin for the runtime URL.
    const proxied = await fetch(`${base}/`, {
      headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'sync.example.com' },
    });
    const proxiedHtml = await proxied.text();
    assert.ok(proxiedHtml.includes('"teamSyncUrl":"https://sync.example.com"'));

    const assetResponse = await fetch(`${base}/assets/app.js`);
    assert.equal(assetResponse.status, 200);
    assert.match(assetResponse.headers.get('content-type') || '', /javascript/);
    assert.equal(await assetResponse.text(), 'console.log("schemav");');

    const healthBody = await (await fetch(`${base}/health`)).json();
    assert.equal(healthBody.hostedApp, true);

    const traversal = await fetch(`${base}/%2e%2e%2f%2e%2e%2fpackage.json`);
    assert.equal(traversal.status, 403);

    const missingRoute = await fetch(`${base}/projects/active`, {
      headers: { Accept: 'text/html' },
    });
    assert.equal(missingRoute.status, 404);

    const blocked = await fetch(`${base}/rooms/demo/state`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(blocked.status, 403);

    const allowed = await fetch(`${base}/rooms/demo/state`, {
      headers: { Origin: 'https://app.example.com' },
    });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://app.example.com');

    const sameOrigin = await fetch(`${base}/rooms/demo/state`, {
      headers: { Origin: base },
    });
    assert.equal(sameOrigin.status, 200);
  } finally {
    await close(server);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('idle rooms are pruned after the room TTL while active state stays usable', async () => {
  const server = createTeamSyncServer({ roomTtlMs: 30 });
  const { base } = await listen(server);
  try {
    const push = await fetch(`${base}/rooms/idle-room/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: 'client-editor',
        fromName: 'Editor',
        role: 'editor',
        projectId: 'proj-1',
        activeSheetId: 'sheet-1',
        metadata: { id: 'proj-1', name: 'Idle Project' },
        sheets: [{ id: 'sheet-1', name: 'Sheet 1', devices: [], cables: [] }],
        hash: 'abc',
      }),
    });
    assert.equal(push.status, 200);
    assert.equal((await (await fetch(`${base}/health`)).json()).rooms, 1);

    await wait(60);
    assert.equal(server.pruneRooms(), 1);
    assert.equal((await (await fetch(`${base}/health`)).json()).rooms, 0);
  } finally {
    await close(server);
  }
});

test('relay GET does not create rooms, invalid room IDs return 400, and total state is capped', async () => {
  const server = createTeamSyncServer({ maxTotalStateBytes: 1000000 });
  const { base } = await listen(server);
  try {
    const missing = await fetch(`${base}/rooms/never-created/state`);
    assert.equal(missing.status, 200);
    assert.deepEqual(await missing.json(), { rev: 0, state: null });
    assert.equal((await (await fetch(`${base}/health`)).json()).rooms, 0);
    assert.equal((await fetch(`${base}/rooms/%E0%A4%A/state`)).status, 400);

    const makePayload = (clientId, padding) => ({
      clientId,
      fromName: 'Editor',
      role: 'editor',
      projectId: 'proj-1',
      activeSheetId: 'sheet-1',
      metadata: { id: 'proj-1', name: 'Budget Project', notes: 'x'.repeat(padding) },
      sheets: [{ id: 'sheet-1', name: 'Sheet 1', devices: [], cables: [] }],
      hash: 'abc',
    });
    const push = (room, payload) =>
      fetch(`${base}/rooms/${room}/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

    assert.equal((await push('room-a', makePayload('client-a', 600000))).status, 200);
    assert.equal((await push('room-b', makePayload('client-b', 600000))).status, 413);
    // Replacing an existing room state frees its previous bytes from the budget.
    assert.equal((await push('room-a', makePayload('client-a', 50000))).status, 200);
    assert.equal((await push('room-b', makePayload('client-b', 600000))).status, 200);
  } finally {
    await close(server);
  }
});

test('built-in relay starter reports LAN URLs, falls back when the port is busy, and stops cleanly', async () => {
  const fakeInterfaces = {
    lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
    wifi: [
      { family: 'IPv4', internal: false, address: '192.168.1.50' },
      { family: 'IPv6', internal: false, address: 'fe80::1' },
    ],
    vpn: [{ family: 'IPv4', internal: false, address: '10.0.0.8' }],
    apipa: [{ family: 'IPv4', internal: false, address: '169.254.1.2' }],
  };
  const first = await startTeamSyncRelay({
    port: 0,
    host: '0.0.0.0',
    key: ' host-secret ',
    networkInterfaces: fakeInterfaces,
  });
  try {
    assert.equal(first.ok, true);
    assert.equal(first.keyRequired, true);
    assert.equal(first.localUrl, `http://localhost:${first.port}`);
    assert.deepEqual(first.shareUrls, [
      `http://192.168.1.50:${first.port}`,
      `http://10.0.0.8:${first.port}`,
    ]);
    assert.equal(first.primaryUrl, first.shareUrls[0]);

    const firstBase = `http://127.0.0.1:${first.port}`;
    const health = await fetch(`${firstBase}/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).keyRequired, true);

    // The second relay asks for the busy port and moves to the next free port.
    const second = await startTeamSyncRelay({
      port: first.port,
      host: '0.0.0.0',
      networkInterfaces: fakeInterfaces,
    });
    try {
      assert.equal(second.ok, true);
      assert.notEqual(second.port, first.port);
      assert.equal(second.usedFallbackPort, true);
      assert.equal(second.requestedPort, first.port);
      const secondHealth = await fetch(`http://127.0.0.1:${second.port}/health`);
      assert.equal(secondHealth.status, 200);
    } finally {
      await second.stop();
    }

    // A loopback bind advertises only the local URL, never unreachable LAN URLs.
    const loopback = await startTeamSyncRelay({
      port: 0,
      host: '127.0.0.1',
      networkInterfaces: fakeInterfaces,
    });
    try {
      assert.equal(loopback.localUrl, `http://localhost:${loopback.port}`);
      assert.deepEqual(loopback.shareUrls, []);
      assert.equal(loopback.primaryUrl, loopback.localUrl);
      assert.equal((await fetch(`http://127.0.0.1:${loopback.port}/health`)).status, 200);
    } finally {
      await loopback.stop();
    }

    await first.stop();
    await first.stop();
    await assert.rejects(fetch(`${firstBase}/health`));
  } finally {
    await first.stop();
  }
});

test('room snapshots survive relay restarts and are removed with room expiry', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schemav-relay-data-'));
  const metadata = { id: 'proj-persist', name: 'Persisted Project' };
  const sheets = [{ id: 'sheet-1', name: 'Sheet 1', devices: [], cables: [] }];
  const payload = {
    clientId: 'client-1',
    fromName: 'Editor',
    role: 'editor',
    projectId: 'proj-persist',
    activeSheetId: 'sheet-1',
    metadata,
    sheets,
    hash: 'hash-1',
  };
  try {
    const first = await startTeamSyncRelay({ port: 0, host: '127.0.0.1', dataDir: tmpDir });
    assert.equal(first.persistence, true);
    try {
      const push = await fetch(`http://127.0.0.1:${first.port}/rooms/persist-room/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(push.status, 200);
    } finally {
      // A clean stop flushes the debounced snapshot synchronously.
      await first.stop();
    }
    assert.equal(fs.readdirSync(tmpDir).filter((name) => name.endsWith('.json')).length, 1);

    // A snapshot file whose name is not the hash of its room ID must be ignored.
    const mismatchedFile = path.join(tmpDir, 'not-the-hash.json');
    fs.writeFileSync(
      mismatchedFile,
      JSON.stringify({
        version: 1,
        roomId: 'injected-room',
        rev: 1,
        savedAt: new Date().toISOString(),
        state: {
          clientId: 'x',
          metadata: { id: 'injected', name: 'Injected Project' },
          sheets: [],
        },
      })
    );

    const second = await startTeamSyncRelay({ port: 0, host: '127.0.0.1', dataDir: tmpDir });
    try {
      const base2 = `http://127.0.0.1:${second.port}`;
      const restored = await (await fetch(`${base2}/rooms/persist-room/state`)).json();
      assert.equal(restored.rev, 1);
      assert.equal(restored.state.metadata.name, 'Persisted Project');
      assert.equal((await (await fetch(`${base2}/health`)).json()).persistence, true);
      const status = await (await fetch(`${base2}/status.json`)).json();
      assert.equal(status.persistence, true);
      assert.equal(status.rooms.length, 1);
      assert.equal(status.rooms[0].roomId, 'persist-room');
      assert.equal(status.rooms[0].projectName, 'Persisted Project');
      assert.ok(status.errors.some((entry) => /file name/i.test(entry.message)));

      const push2 = await fetch(`${base2}/rooms/persist-room/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, metadata: { ...metadata, name: 'Persisted Project v2' }, hash: 'hash-2' }),
      });
      assert.equal(push2.status, 200);
    } finally {
      await second.stop();
    }
    fs.rmSync(mismatchedFile, { force: true });

    const third = createTeamSyncServer({ dataDir: tmpDir, roomTtlMs: 25 });
    const { base: base3 } = await listen(third);
    try {
      const restored = await (await fetch(`${base3}/rooms/persist-room/state`)).json();
      assert.equal(restored.rev, 2);
      assert.equal(restored.state.metadata.name, 'Persisted Project v2');
      await wait(50);
      assert.equal(third.pruneRooms(), 1);
      assert.equal(fs.readdirSync(tmpDir).filter((name) => name.endsWith('.json')).length, 0);
    } finally {
      await close(third);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('status page reports rooms, memory, and recent errors and gates status JSON behind the relay key', async () => {
  const server = createTeamSyncServer({ key: 'status-secret' });
  const { base } = await listen(server);
  try {
    const page = await fetch(`${base}/status`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type') || '', /text\/html/);
    assert.match(page.headers.get('content-security-policy') || '', /default-src 'none'/);
    const html = await page.text();
    assert.ok(html.includes('SchemAV Relay Status'));
    assert.ok(html.includes('/status.json'));

    assert.equal((await fetch(`${base}/status.json`)).status, 401);
    const initial = await (await fetch(`${base}/status.json`, { headers: { 'X-Team-Key': 'status-secret' } })).json();
    assert.equal(initial.keyRequired, true);
    assert.equal(initial.totals.rooms, 0);
    assert.equal(initial.persistence, false);
    // Probing /status.json must not fill the recent errors list.
    assert.deepEqual(initial.errors, []);

    const rejected = await fetch(`${base}/rooms/demo/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Team-Key': 'status-secret' },
      body: JSON.stringify({
        clientId: 'viewer-1',
        fromName: 'Viewer',
        role: 'viewer',
        projectId: 'proj-status',
        metadata: { id: 'proj-status', name: 'Status Project' },
        sheets: [{ id: 'sheet-1', name: 'Sheet 1', devices: [], cables: [] }],
        hash: 'abc',
      }),
    });
    assert.equal(rejected.status, 403);

    const pushed = await fetch(`${base}/rooms/demo/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Team-Key': 'status-secret' },
      body: JSON.stringify({
        clientId: 'editor-1',
        fromName: 'Editor',
        role: 'editor',
        projectId: 'proj-status',
        metadata: { id: 'proj-status', name: 'Status Project' },
        sheets: [{ id: 'sheet-1', name: 'Sheet 1', devices: [], cables: [] }],
        hash: 'abc',
      }),
    });
    assert.equal(pushed.status, 200);

    const status = await (await fetch(`${base}/status.json?key=status-secret`)).json();
    assert.equal(status.totals.rooms, 1);
    assert.equal(status.rooms[0].roomId, 'demo');
    assert.equal(status.rooms[0].projectName, 'Status Project');
    assert.ok(status.rooms[0].stateBytes > 0);
    assert.ok(status.totals.memoryRssBytes > 0);
    assert.equal(status.errors.length, 1);
    assert.equal(status.errors[0].status, 403);
    assert.equal(status.errors[0].path, '/rooms/demo/state');
    assert.ok(!JSON.stringify(status.errors).includes('status-secret'));
  } finally {
    await close(server);
  }
});

test('scoped invite links fix the role, bypass the relay key, and reject invalid or expired tokens', async () => {
  const server = createTeamSyncServer({ key: 'invite-secret-key', inviteSecret: 'unit-secret' });
  const { base } = await listen(server);
  const room = encodeURIComponent('team::proj-1');
  const metadata = { id: 'proj-1', name: 'Invite Project' };
  const sheets = [{ id: 'sheet-1', name: 'Sheet 1', devices: [], cables: [] }];
  const createBody = { roomId: 'team', projectId: 'proj-1', role: 'viewer', ttlMinutes: 60 };
  const inviteHeaders = { 'Content-Type': 'application/json', 'X-Team-Key': 'invite-secret-key' };
  try {
    // Creating invites needs the relay key when a key is set.
    assert.equal(
      (
        await fetch(`${base}/rooms/${room}/invites`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(createBody),
        })
      ).status,
      401
    );
    // The invite room must match roomId + projectId.
    assert.equal(
      (
        await fetch(`${base}/rooms/${room}/invites`, {
          method: 'POST',
          headers: inviteHeaders,
          body: JSON.stringify({ ...createBody, roomId: 'other' }),
        })
      ).status,
      400
    );

    const created = await fetch(`${base}/rooms/${room}/invites`, {
      method: 'POST',
      headers: inviteHeaders,
      body: JSON.stringify(createBody),
    });
    assert.equal(created.status, 200);
    const invite = await created.json();
    assert.equal(invite.ok, true);
    assert.equal(invite.role, 'viewer');
    assert.equal(invite.roomId, 'team');
    assert.equal(invite.projectId, 'proj-1');
    assert.ok(invite.token.includes('.'));
    assert.ok(Date.parse(invite.expiresAt) > Date.now());

    // Non-object JSON bodies get a clear 400 instead of a server error.
    assert.equal(
      (
        await fetch(`${base}/rooms/${room}/presence`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Team-Invite': invite.token },
          body: 'null',
        })
      ).status,
      400
    );
    assert.equal(
      (
        await fetch(`${base}/rooms/${room}/invites`, {
          method: 'POST',
          headers: inviteHeaders,
          body: 'null',
        })
      ).status,
      400
    );

    // A viewer invite needs no relay key and its role overrides the claimed role.
    const presence = await fetch(`${base}/rooms/${room}/presence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Team-Invite': invite.token },
      body: JSON.stringify({ clientId: 'v1', name: 'Viewer', role: 'editor' }),
    });
    assert.equal(presence.status, 200);
    assert.equal((await presence.json()).peers[0].role, 'viewer');
    const viewerPush = await fetch(`${base}/rooms/${room}/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Team-Invite': invite.token },
      body: JSON.stringify({
        clientId: 'v1',
        fromName: 'Viewer',
        role: 'editor',
        projectId: 'proj-1',
        metadata,
        sheets,
        hash: 'abc',
      }),
    });
    assert.equal(viewerPush.status, 403);
    assert.equal((await fetch(`${base}/rooms/${room}/state`, { headers: { 'X-Team-Invite': invite.token } })).status, 200);

    // SSE with a viewer invite ignores role=editor and never exposes internal invite fields.
    const controller = new AbortController();
    const sse = await fetch(
      `${base}/rooms/${room}/events?clientId=v2&role=editor&invite=${encodeURIComponent(invite.token)}`,
      { signal: controller.signal }
    );
    assert.equal(sse.status, 200);
    const reader = sse.body.getReader();
    const decoder = new TextDecoder();
    let sseText = '';
    for (let i = 0; i < 20 && !sseText.includes('event: ready'); i += 1) {
      const { value, done } = await reader.read();
      if (done) break;
      sseText += decoder.decode(value, { stream: true });
    }
    await reader.cancel().catch(() => {});
    controller.abort();
    assert.match(sseText, /"role":"viewer"/);
    assert.ok(!sseText.includes('inviteExpiresAt'));

    // An editor invite can push, and cannot be downgraded to viewer by the body.
    const editorInvite = await (
      await fetch(`${base}/rooms/${room}/invites`, {
        method: 'POST',
        headers: inviteHeaders,
        body: JSON.stringify({ ...createBody, role: 'editor' }),
      })
    ).json();
    const editorPush = await fetch(`${base}/rooms/${room}/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Team-Invite': editorInvite.token },
      body: JSON.stringify({
        clientId: 'e1',
        fromName: 'Editor',
        role: 'viewer',
        projectId: 'proj-1',
        metadata,
        sheets,
        hash: 'abc',
      }),
    });
    assert.equal(editorPush.status, 200);
    const stored = await (await fetch(`${base}/rooms/${room}/state`, { headers: { 'X-Team-Invite': editorInvite.token } })).json();
    assert.equal(stored.state.role, 'editor');

    // Wrong room, tampered, and expired tokens are rejected.
    assert.equal(
      (await fetch(`${base}/rooms/other%3A%3Aproj-1/state`, { headers: { 'X-Team-Invite': editorInvite.token } })).status,
      403
    );
    assert.equal(
      (await fetch(`${base}/rooms/${room}/state`, { headers: { 'X-Team-Invite': `${editorInvite.token}x` } })).status,
      401
    );
    const expired = createTeamInviteToken(
      { room: 'team::proj-1', roomId: 'team', projectId: 'proj-1', role: 'owner', exp: Date.now() - 1000 },
      'unit-secret'
    );
    assert.equal((await fetch(`${base}/rooms/${room}/state`, { headers: { 'X-Team-Invite': expired } })).status, 401);

    // Invites are scoped to their project as well as their room.
    assert.equal(
      (
        await fetch(`${base}/rooms/${room}/state`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Team-Invite': editorInvite.token },
          body: JSON.stringify({
            clientId: 'e1',
            fromName: 'Editor',
            role: 'editor',
            projectId: 'proj-2',
            metadata: { id: 'proj-2', name: 'Other Project' },
            sheets,
            hash: 'abc',
          }),
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${base}/rooms/${room}/state`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Team-Invite': editorInvite.token },
          body: JSON.stringify({
            clientId: 'e1',
            fromName: 'Editor',
            role: 'editor',
            projectId: 'proj-1',
            metadata: { id: 'proj-2', name: 'Other Project' },
            sheets,
            hash: 'abc',
          }),
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${base}/rooms/${room}/presence`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Team-Invite': editorInvite.token },
          body: JSON.stringify({ clientId: 'e2', name: 'Editor', role: 'editor', projectId: 'proj-2' }),
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(
          `${base}/rooms/${room}/events?clientId=e3&projectId=proj-2&invite=${encodeURIComponent(editorInvite.token)}`
        )
      ).status,
      403
    );
    const wrongProjectInvite = createTeamInviteToken(
      { room: 'team::proj-1', roomId: 'team', projectId: 'proj-2', role: 'editor', exp: Date.now() + 60_000 },
      'unit-secret'
    );
    assert.equal(
      (await fetch(`${base}/rooms/${room}/state`, { headers: { 'X-Team-Invite': wrongProjectInvite } })).status,
      403
    );
  } finally {
    await close(server);
  }
});

test('review webhook posts chat alerts for new comments, replies, approvals, and sign-offs', async () => {
  const received = [];
  const hookServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        received.push({ headers: req.headers, body: JSON.parse(raw) });
      } catch {
        received.push({ headers: req.headers, body: null });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((resolve) => hookServer.listen(0, '127.0.0.1', resolve));
  const hookPort = hookServer.address().port;
  const server = createTeamSyncServer({ webhookUrl: `http://127.0.0.1:${hookPort}/hook` });
  const { base } = await listen(server);

  const makeState = ({ annotations = [], signOff, name = 'Hook Project' }) => ({
    clientId: 'client-1',
    fromName: 'Editor',
    role: 'editor',
    projectId: 'proj-hook',
    activeSheetId: 'sheet-1',
    metadata: { id: 'proj-hook', name, ...(signOff ? { signOff } : {}) },
    sheets: [
      {
        id: 'sheet-1',
        sheetNumber: 'AV-101',
        name: 'Sheet 1',
        devices: [],
        cables: [],
        annotations,
      },
    ],
    hash: `hash-${Math.random()}`,
  });
  const push = (state) =>
    fetch(`${base}/rooms/hook-room/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
  const waitFor = async (count) => {
    for (let i = 0; i < 100 && received.length < count; i += 1) await wait(20);
  };

  try {
    const baseNote = { id: 'pin-1', author: 'Alex', comment: 'Check label', status: 'open', replies: [] };
    // The first snapshot for a room is a baseline and sends no alerts.
    assert.equal((await push(makeState({ annotations: [baseNote] }))).status, 200);
    await wait(100);
    assert.equal(received.length, 0);

    const newNote = {
      id: 'pin-2',
      author: 'Sam',
      comment: 'Wrong connector type',
      status: 'open',
      targetLabel: 'DSP-01',
      replies: [],
    };
    assert.equal((await push(makeState({ annotations: [baseNote, newNote] }))).status, 200);
    await waitFor(1);
    assert.equal(received.length, 1);
    assert.equal(received[0].body.event, 'review.comment');
    assert.equal(received[0].body.room, 'hook-room');
    assert.equal(received[0].body.projectName, 'Hook Project');
    assert.equal(received[0].body.sheet, 'AV-101');
    assert.equal(received[0].body.target, 'DSP-01');
    assert.match(received[0].body.text, /Sam added a review note/);
    assert.match(received[0].body.text, /Wrong connector type/);
    assert.match(received[0].headers['content-type'] || '', /application\/json/);

    const repliedNote = {
      ...baseNote,
      replies: [{ id: 'reply-1', author: 'Alex', comment: 'Renamed', createdAt: '2026-12-23T10:00:00.000Z' }],
    };
    assert.equal((await push(makeState({ annotations: [repliedNote, newNote] }))).status, 200);
    await waitFor(2);
    assert.equal(received.length, 2);
    assert.equal(received[1].body.event, 'review.reply');
    assert.match(received[1].body.text, /Alex replied/);
    assert.match(received[1].body.text, /Renamed/);

    const approvedNote = { ...repliedNote, status: 'approved', approvedBy: 'Morgan' };
    assert.equal((await push(makeState({ annotations: [approvedNote, newNote] }))).status, 200);
    await waitFor(3);
    assert.equal(received.length, 3);
    assert.equal(received[2].body.event, 'review.approved');
    assert.match(received[2].body.text, /Morgan approved a review note/);

    // Repeating the same review state sends no new alerts.
    assert.equal((await push(makeState({ annotations: [approvedNote, newNote] }))).status, 200);
    await wait(100);
    assert.equal(received.length, 3);

    // A stale push that drops a note does not make the next push alert again.
    assert.equal((await push(makeState({ annotations: [repliedNote] }))).status, 200);
    assert.equal((await push(makeState({ annotations: [approvedNote, newNote] }))).status, 200);
    await wait(100);
    assert.equal(received.length, 3);

    assert.equal(
      (
        await push(
          makeState({
            annotations: [approvedNote, newNote],
            signOff: { signed: true, signee: 'Jordan', signedAt: '2026-12-23T11:00:00.000Z' },
          })
        )
      ).status,
      200
    );
    await waitFor(4);
    assert.equal(received.length, 4);
    assert.equal(received[3].body.event, 'project.signoff');
    assert.match(received[3].body.text, /Jordan signed off "Hook Project"/);
  } finally {
    await close(server);
    await new Promise((resolve) => hookServer.close(resolve));
  }
});
