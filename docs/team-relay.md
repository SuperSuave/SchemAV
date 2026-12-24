# Team Relay: Built-in and Hosted

SchemAV syncs team edits through a small relay. The relay keeps room state in
memory and uses HTTP + Server-Sent Events. It has no extra npm dependencies.
When `TEAM_SYNC_DATA_DIR` is set, the relay also saves room snapshots on disk
so rooms survive a restart. The relay can also serve scoped invite links, a
status page, and review-comment chat alerts.

There are three ways to run it:

1. Built-in relay in the Windows desktop app.
2. Hosted relay that serves the SchemAV web app and the relay from one address.
3. Standalone relay on a LAN or private server.

All three use the same protocol and the same smart project merge.

## 1. Built-in relay (desktop app)

1. Open the same project on each computer.
2. On the host computer, open **Team Workspace** and find **Built-in Relay (This Computer)**.
3. Optional: enter a **Relay Key for Hosting**.
4. Click **Start Hosting**. SchemAV starts the relay and connects this app to it.
5. Share a LAN address shown in the panel, or click **Copy Invite**.
6. On each teammate computer, open **Team Workspace**, enter the shared relay URL,
   the same Room ID, and the relay key (if you set one). Then click **Connect Relay**.

Notes:

- The relay uses port `8787`. If that port is busy, it tries the next free port
  from `8788` to `8796` and shows the port it uses.
- Keep the desktop app open while teammates sync. Closing the app or clicking
  **Stop Hosting** stops the relay.
- Starting the built-in relay saves your previous relay URL and key. Stopping it,
  or reopening the app after it was closed while hosting, restores that previous
  relay config and stays disconnected until you connect again.
- Teammates must be on the same network (LAN or VPN). Windows may ask you to
  allow SchemAV through the firewall the first time.
- The relay uses plain HTTP on the local network. Use a relay key on shared
  networks, and share the address only with people you trust.
- The host computer must be reachable on port `8787` (or the fallback port shown
  in the panel). Use a VPN for remote teammates; do not forward this HTTP port
  directly to the internet.
- Roles are self-assigned. Viewers cannot push changes, but the relay has no
  user accounts. To fix a teammate's role, set a relay key and share a scoped
  invite code (see **Scoped invite links** below).
- The desktop app saves room snapshots in its user data folder on the host
  computer. Rooms come back when you host again, even after an app restart.

## 2. Hosted relay

The hosted relay can serve the built SchemAV web app and the relay API from the
same address. Clients that open the app from this relay receive the relay URL at
runtime and connect automatically. Users only need to enter a name and open the
same project.

Users can click **Disconnect** to stay local-only. That choice is saved across
reloads until they click **Connect Relay** again.

### Local test

```bash
npm install
npm run build
node scripts/team-sync-server.mjs --static
```

Or run `npm run team:host`, which builds and starts the hosted relay.

Open `http://localhost:8787`. Share `http://<server-ip>:8787` with teammates on
the network, or put the server behind an HTTPS reverse proxy for remote teams.

### Server files

Use Node.js 24 LTS. After `npm run build`, the relay needs only these files at
runtime:

- `dist/`
- `scripts/team-sync-server.mjs`
- `electron/team-sync-relay.cjs`
- `package.json`

The relay itself has no runtime npm dependencies.

Create one environment file for Docker and systemd. Keep it private:

```bash
sudo install -d -m 700 /etc/schemav
sudo nano /etc/schemav/relay.env
```

```dotenv
TEAM_SYNC_PUBLIC_URL=https://sync.example.com
TEAM_SYNC_KEY=replace-with-a-long-random-value
# Optional: send chat alerts for new review comments, replies, and sign-offs.
# TEAM_SYNC_WEBHOOK_URL=https://hooks.example.com/services/...
```

Generate a key with `openssl rand -hex 24`. Change the URL to your public
address, or remove that line to let the relay read forwarded headers.

### Docker

Run these commands with `sudo` if your user cannot use Docker or read
`/etc/schemav/relay.env`.

```bash
docker build -t schemav-relay .
docker run -d --name schemav-relay --restart unless-stopped \
  -p 127.0.0.1:8787:8787 \
  -v schemav-relay-data:/data \
  --env-file /etc/schemav/relay.env \
  schemav-relay
```

- The image builds the web app, then keeps only the runtime files. It uses
  Node.js 24 and runs as the non-root `node` user.
- The image saves room snapshots in `/data`. The `-v schemav-relay-data:/data`
  option keeps them when you remove or recreate the container. Without the
  volume, snapshots last only while the container exists.
- Inside the container the relay listens on `0.0.0.0:8787`. The command above
  publishes it on `127.0.0.1:8787` only, so a reverse proxy on the same host
  can reach it. Do not set `TEAM_SYNC_HOST=127.0.0.1` in the container.
- If the reverse proxy runs in another container, put both containers on one
  Docker network and forward to `http://schemav-relay:8787`. Then remove the
  `-p` option.
- Check health with `curl http://127.0.0.1:8787/health`. View logs with
  `docker logs -f schemav-relay`.
- To change settings in `relay.env`, remove and run the container again.
  `docker restart` keeps the old environment: use `docker rm -f schemav-relay`,
  then repeat the `docker run` command above.
- To update SchemAV, rebuild the image and recreate the container. Rooms
  restore from the volume, and clients reconnect and push their merged state.
  To clear all rooms, remove the container and the volume:
  `docker rm -f schemav-relay && docker volume rm schemav-relay-data`.

### systemd

Copy the runtime files to `/opt/schemav` and install the unit:

```bash
sudo mkdir -p /opt/schemav/scripts /opt/schemav/electron
sudo cp -r dist /opt/schemav/
sudo cp scripts/team-sync-server.mjs /opt/schemav/scripts/
sudo cp electron/team-sync-relay.cjs /opt/schemav/electron/
sudo cp package.json /opt/schemav/
sudo chmod -R a+rX /opt/schemav
sudo cp deploy/schemav-relay.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now schemav-relay
```

- The unit is in `deploy/schemav-relay.service`. Systemd creates a temporary
  user at start. The service reads `/etc/schemav/relay.env`, binds to
  `127.0.0.1:8787`, saves room snapshots in `/var/lib/schemav-relay`, and
  restarts on failure.
- Check health with `curl http://127.0.0.1:8787/health`. View logs with
  `journalctl -u schemav-relay -f`.
- Snapshot rooms come back after a service or server restart. To clear all
  rooms: `sudo systemctl stop schemav-relay && sudo rm -rf /var/lib/schemav-relay && sudo systemctl start schemav-relay`.
- `ExecStart` uses `/usr/bin/node`. If `command -v node` shows another path,
  change that line before you start the unit.
- To expose the relay on the LAN without a reverse proxy, add
  `TEAM_SYNC_HOST=0.0.0.0` to `/etc/schemav/relay.env` and restart the unit.

### Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `TEAM_SYNC_PORT` | `PORT` or `8787` | Listen port. If `TEAM_SYNC_PORT` is empty, the relay uses `PORT`, then `8787`. |
| `TEAM_SYNC_HOST` | `0.0.0.0` | Bind address. |
| `TEAM_SYNC_KEY` | empty | Optional shared key. Clients enter it as **Relay Key**. The relay answers `401` without it. |
| `TEAM_SYNC_STATIC_DIR` | `dist` with `--static` | Folder with the built web app (`index.html` and `assets/`). |
| `TEAM_SYNC_PUBLIC_URL` | derived from request | Public relay URL injected into `index.html`. Set this behind a reverse proxy if forwarded headers are missing. Example: `https://sync.example.com`. |
| `TEAM_SYNC_ALLOWED_ORIGIN` | `*` | CORS origin or comma-separated list. Leave `*` when the relay serves the app. Set it to your app origin when the app and relay use different origins. |
| `TEAM_SYNC_ROOM_TTL_HOURS` | `24` | Idle rooms with no connected clients are removed after this time. Their snapshot files are removed too. |
| `TEAM_SYNC_MAX_ROOMS` | `1000` | Maximum rooms. New rooms get `503` when the limit is reached. |
| `TEAM_SYNC_DATA_DIR` | empty (Docker: `/data`; systemd: `/var/lib/schemav-relay`) | Folder for room snapshots. When set, rooms survive a relay restart. Leave empty to keep state in memory only. |
| `TEAM_SYNC_WEBHOOK_URL` | empty | Optional webhook URL, or comma-separated list of up to 3 URLs. The relay posts JSON alerts for new review comments, replies, approvals, and project sign-offs. |

`--data-dir` and `--webhook-url` on the command line override the last two
variables.

### Put it behind HTTPS

1. Point a DNS name at the server, for example `sync.example.com`.
2. Open ports `80` and `443` on the firewall. Keep port `8787` closed to the
   internet.
3. Set `TEAM_SYNC_PUBLIC_URL=https://sync.example.com` in
   `/etc/schemav/relay.env`. If the relay is already running, restart the unit
   or recreate the container (see **Docker** above).
4. Install Caddy on the same server. Caddy gets and renews the TLS certificate
   for you. Put this in your `Caddyfile`:

   ```caddyfile
   sync.example.com {
       reverse_proxy 127.0.0.1:8787
   }
   ```

   Reload Caddy with `sudo systemctl reload caddy`.
5. Open `https://sync.example.com/health`. It should return `"ok":true`. Then
   open `https://sync.example.com` in a browser. The app connects to the relay
   automatically.

With Nginx, get a certificate first (for example with
`sudo certbot --nginx -d sync.example.com`). Then add a server block that keeps
live sync streams unbuffered and raises the read timeout:

```nginx
server {
    listen 443 ssl;
    server_name sync.example.com;

    ssl_certificate     /etc/letsencrypt/live/sync.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/sync.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}
```

The relay reads `X-Forwarded-Proto` and `X-Forwarded-Host` to build the relay
URL for clients. If your proxy does not send them, set
`TEAM_SYNC_PUBLIC_URL` to the public HTTPS URL.

### Scoped invite links

Invite links let a host give one teammate access to one project room with a
fixed role for a limited time. Teammates do not need the relay key.

1. Set `TEAM_SYNC_KEY`, or start the built-in relay with a key.
2. Open the project you want to share. Open **Team Workspace**, find
   **Invite Links** in the relay section, pick **Viewer**, **Editor**, or
   **Owner**, pick an expiry, and click **Create Invite**.
3. Share the link (for a hosted app) or the invite code (for the built-in or
   standalone relay). Treat an invite like a password for that room.
4. The teammate opens the same project in SchemAV, then opens the link or
   pastes the code in **Team Workspace** and clicks **Apply Invite**. SchemAV
   locks their role and connects. If they open the link before the project,
   SchemAV keeps the link and applies it when the project opens.

- The relay signs each invite. It rejects edited, expired, or wrong-room
  invites. An invite is scoped to its room and project: the relay rejects
  requests that claim another project. While an invite is active, the role
  cannot be changed in the app, and the relay rejects pushes from viewer
  invites.
- Invites last until their expiry, even after a relay restart with the same
  key (or the same data folder when no key is set). Changing the key cancels
  existing invites.
- Invites enforce roles while the relay requires a key. With no key set, the
  relay accepts self-assigned roles from anyone who can reach it.
- A link opens the app origin. When the app and relay use different origins,
  the link also carries the relay URL. For the built-in relay in the desktop
  app, send the invite code instead.
- The app trusts a relay URL from an invite only when it matches the hosted
  relay or the relay already saved in the app. A link that names another relay
  is refused; enter that relay URL first, then apply the invite again.

### Relay status page

Open `/status` on the relay, for example `https://sync.example.com/status`.
The page is read-only. It shows active rooms, connected clients, state memory,
process memory, uptime, and the last 50 error responses. It refreshes every 5
seconds.

- When the relay has a key, the page asks for it. The key stays in that browser
  tab only.
- `/status.json` returns the same data as JSON. It needs the `X-Team-Key`
  header or `?key=` query parameter when a key is set.
- Room IDs include project IDs, and the room list includes project names. Keep
  the page on a trusted network.

### Chat alerts for review comments

Set `TEAM_SYNC_WEBHOOK_URL` to get a message in a chat channel when a teammate
adds a review note or redline, replies to a note, approves a note, or signs off
the project. Use an incoming webhook URL from your chat tool, or your own
automation URL. Use a comma-separated list to notify more than one place.

- The relay sends a JSON `POST` for each event. The body has a ready-to-post
  `text` field plus `service`, `event` (`review.comment`, `review.reply`,
  `review.approved`, `project.signoff`), `projectName`, `projectId`, `room`,
  `time`, and `author`. Review events also include `comment`, `sheet`,
  `target`, and `status`; `project.signoff` puts the signee in `author`.
- The relay remembers what it already reported for each room, so a late or
  stale push does not send the same alert again.
- Slack-compatible incoming webhooks accept this JSON as-is. Other chat tools
  may need a small forwarding script that posts `text` in their own format.
- The first state push for a room sets the baseline and sends no alerts.
- Sends are best-effort: the relay tries once and does not retry. Failed sends
  show in **Recent errors** on the status page. The relay never writes the
  webhook URL to logs or errors.
- Email is not included. Use a webhook-to-email service if you need email.

### App and relay on different origins

If you host the app separately (for example on a static site) and run the relay
on another domain:

1. Build the app with `VITE_SCHEMAV_SYNC_URL=https://relay.example.com`.
2. Start the relay without `--static`.
3. Set `TEAM_SYNC_ALLOWED_ORIGIN=https://app.example.com`.
4. Optional: set `TEAM_SYNC_KEY`. Users can enter the key, or the host can
   create invite links in **Team Workspace**. Invite links open the app and
   connect to the relay URL in the link.

`VITE_SCHEMAV_SYNC_URL` is public build config. Never put the relay key in a
`VITE_` variable.

## 3. Standalone LAN relay

```bash
npm run team:sync
```

This prints the relay URL. In **Team Workspace**, enter that URL and connect.
When `--static` is not used, `/` and `/health` return relay status JSON.

## Data and limits

- Room state is in memory. When `TEAM_SYNC_DATA_DIR` is set (the Docker image
  and systemd unit turn it on), the relay saves a snapshot of each room about
  0.3 s after a change and on a clean stop. A restart restores these rooms;
  connected clients reconnect and push their merged state again. Snapshot
  files are removed when an idle room expires.
- A `GET` for room state never creates a room. Rooms are created when a client
  opens the event stream, sends presence, or pushes state.
- Total in-memory state is capped at 256 MB. A push that would exceed the budget
  gets `413`.
- Rooms are scoped as `<roomId>::<projectId>`. Different projects do not share
  state, even with the same Room ID.
- Project state, the optional shared device library, presence, and hashes pass
  through the relay. Each client checks the hash and normalizes library data
  before merging.
- Request bodies are limited to 12 MB.
- The optional shared key is a simple gate, not a user account system. Share
  scoped invite links instead of the key when teammates need fixed roles. Use
  HTTPS and a trusted network for sensitive projects.
