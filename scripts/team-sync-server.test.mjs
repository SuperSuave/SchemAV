import test from 'node:test';
import assert from 'node:assert/strict';
import { createTeamSyncServer } from './team-sync-server.mjs';

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

test('team sync relay stores editor state and rejects viewer pushes', async () => {
  const server = createTeamSyncServer();
  const base = await listen(server);
  try {
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.ok, true);

    const metadata = { id: 'proj-1', name: 'Test Project' };
    const sheets = [{ id: 'sheet-1', name: 'Sheet 1', devices: [], cables: [] }];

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
    assert.ok(sseText.indexOf('event: state') < sseText.indexOf('event: ready'));
  } finally {
    await close(server);
  }
});
