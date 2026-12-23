import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import relayModule from '../electron/team-sync-relay.cjs';
import { createTeamSyncServer } from './team-sync-server.mjs';

const { startTeamSyncRelay } = relayModule;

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
