#!/usr/bin/env node
/**
 * SchemAV team sync relay entrypoint.
 *
 * Runs the dependency-free HTTP + Server-Sent Events relay from
 * electron/team-sync-relay.cjs. Use it on a LAN, a private server, or as a
 * hosted relay that also serves the built web app.
 *
 * Run:        npm run team:sync
 * Hosted app: npm run build && node scripts/team-sync-server.mjs --static
 *             (or: npm run team:host)
 *
 * Environment:
 *   TEAM_SYNC_PORT             Listen port (falls back to PORT, then 8787).
 *   TEAM_SYNC_HOST             Bind address (default 0.0.0.0).
 *   TEAM_SYNC_KEY              Optional shared relay key.
 *   TEAM_SYNC_STATIC_DIR       Optional folder with the built app (dist).
 *   TEAM_SYNC_PUBLIC_URL       Optional public base URL for the runtime config.
 *   TEAM_SYNC_ALLOWED_ORIGIN   CORS origin or comma list (default *).
 *   TEAM_SYNC_ROOM_TTL_HOURS   Idle room lifetime in hours (default 24).
 *   TEAM_SYNC_MAX_ROOMS        Maximum in-memory rooms (default 1000).
 *   TEAM_SYNC_DATA_DIR         Optional folder for room snapshots (restart recovery).
 *   TEAM_SYNC_WEBHOOK_URL      Optional webhook URL for review comment alerts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import relayModule from '../electron/team-sync-relay.cjs';

const { DEFAULT_RELAY_PORT, createTeamSyncServer, startTeamSyncRelay } = relayModule;

export { createTeamSyncServer };

function printHelp() {
  console.log(`SchemAV team sync relay

Usage:
  node scripts/team-sync-server.mjs [--static] [--port <port>] [--host <host>]
         [--data-dir <dir>] [--webhook-url <url>]

Options:
  --static             Also serve the built web app from dist/ and set the relay
                       URL automatically for clients that open the hosted app.
  --port <port>        Listen port (default: TEAM_SYNC_PORT, PORT, or ${DEFAULT_RELAY_PORT}).
  --host <host>        Bind address (default: TEAM_SYNC_HOST or 0.0.0.0).
  --data-dir <dir>     Save room snapshots in this folder so rooms survive restarts.
  --webhook-url <url>  POST JSON alerts here when review comments or sign-offs change.
  -h, --help           Show this help.

Environment:
  TEAM_SYNC_KEY              Optional shared key required by clients.
  TEAM_SYNC_STATIC_DIR       Folder with the built app (default for --static: dist).
  TEAM_SYNC_PUBLIC_URL       Public URL of the relay, for reverse proxies.
  TEAM_SYNC_ALLOWED_ORIGIN   CORS origin or comma-separated list (default: *).
  TEAM_SYNC_ROOM_TTL_HOURS   Idle room lifetime in hours (default: 24).
  TEAM_SYNC_MAX_ROOMS        Maximum in-memory rooms (default: 1000).
  TEAM_SYNC_DATA_DIR         Optional folder for room snapshots (restart recovery).
  TEAM_SYNC_WEBHOOK_URL      Optional webhook URL (comma list, up to 3) for review alerts.

Status page: http://<host>:<port>/status (asks for the relay key when one is set).`);
}

function parseArgs(argv) {
  const parsed = { static: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--static') parsed.static = true;
    else if (arg === '--help' || arg === '-h') parsed.help = true;
    else if (arg === '--port') parsed.port = argv[++index];
    else if (arg.startsWith('--port=')) parsed.port = arg.slice('--port='.length);
    else if (arg === '--host') parsed.host = argv[++index];
    else if (arg.startsWith('--host=')) parsed.host = arg.slice('--host='.length);
    else if (arg === '--data-dir') parsed.dataDir = argv[++index];
    else if (arg.startsWith('--data-dir=')) parsed.dataDir = arg.slice('--data-dir='.length);
    else if (arg === '--webhook-url') parsed.webhookUrl = argv[++index];
    else if (arg.startsWith('--webhook-url=')) parsed.webhookUrl = arg.slice('--webhook-url='.length);
  }
  return parsed;
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    process.exit(0);
  }

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const projectRoot = path.resolve(scriptDir, '..');
  const port =
    args.port ?? process.env.TEAM_SYNC_PORT ?? process.env.PORT ?? DEFAULT_RELAY_PORT;
  const host = args.host || process.env.TEAM_SYNC_HOST || '0.0.0.0';
  const key = (process.env.TEAM_SYNC_KEY || '').trim();
  const allowedOrigin = process.env.TEAM_SYNC_ALLOWED_ORIGIN || '*';
  const publicUrl = (process.env.TEAM_SYNC_PUBLIC_URL || '').trim();
  const dataDirSetting = String(args.dataDir || process.env.TEAM_SYNC_DATA_DIR || '').trim();
  const dataDir = dataDirSetting ? path.resolve(dataDirSetting) : '';
  const webhookUrl = String(args.webhookUrl || process.env.TEAM_SYNC_WEBHOOK_URL || '').trim();

  const ttlHours = Number(process.env.TEAM_SYNC_ROOM_TTL_HOURS);
  const roomTtlMs =
    Number.isFinite(ttlHours) && ttlHours > 0 ? Math.round(ttlHours * 60 * 60 * 1000) : undefined;
  const maxRoomsValue = Number(process.env.TEAM_SYNC_MAX_ROOMS);
  const maxRooms =
    Number.isFinite(maxRoomsValue) && maxRoomsValue > 0 ? Math.floor(maxRoomsValue) : undefined;

  let staticDir = '';
  if (process.env.TEAM_SYNC_STATIC_DIR) {
    staticDir = path.resolve(process.env.TEAM_SYNC_STATIC_DIR);
  }
  if (args.static) {
    staticDir = staticDir || path.join(projectRoot, 'dist');
  }
  if (staticDir && !fs.existsSync(path.join(staticDir, 'index.html'))) {
    console.error(
      `SchemAV hosted relay: no index.html found in ${staticDir}. Run "npm run build" first or set TEAM_SYNC_STATIC_DIR.`
    );
    process.exit(1);
  }

  try {
    const relay = await startTeamSyncRelay({
      port,
      host,
      key,
      allowedOrigin,
      publicUrl,
      staticDir: staticDir || undefined,
      ...(roomTtlMs ? { roomTtlMs } : {}),
      ...(maxRooms ? { maxRooms } : {}),
      ...(dataDir ? { dataDir } : {}),
      ...(webhookUrl ? { webhookUrl } : {}),
    });

    const portNote = relay.usedFallbackPort
      ? ` (port ${relay.port} because ${relay.requestedPort} was already in use)`
      : '';
    console.log(`SchemAV team sync relay listening on http://${host}:${relay.port}${portNote}`);
    if (staticDir) {
      console.log(`Hosted SchemAV app: ${relay.localUrl}/`);
      if (relay.shareUrls.length > 0) {
        console.log(`Share this URL with your team: ${relay.primaryUrl}`);
      } else {
        console.log(
          'No LAN URL is advertised for this bind address. Use the local URL on this computer, or use your reverse proxy public URL.'
        );
      }
      console.log('Clients served by this relay connect automatically. No relay URL setup is needed.');
    } else {
      console.log('Open Project -> Team Workspace in SchemAV and enter this URL.');
    }
    for (const url of relay.shareUrls) {
      if (url !== relay.localUrl) console.log(`LAN URL: ${url}`);
    }
    console.log(`Status page: ${relay.statusUrl}`);
    if (relay.keyRequired) {
      console.log('Shared relay key: required (TEAM_SYNC_KEY is set).');
      console.log('Status page asks for the relay key.');
    }
    if (relay.persistence) {
      console.log(`Room snapshots: saved in ${dataDir}`);
    }
    if (relay.webhookEnabled) {
      console.log('Review alerts: webhook enabled.');
    }
    console.log('Press Ctrl+C to stop.');

    let stopping = false;
    const shutdown = async () => {
      if (stopping) return;
      stopping = true;
      await relay.stop();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    console.error(
      `Could not start the team sync relay: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  }
}
