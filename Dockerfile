# SchemAV hosted team sync relay (web app + relay API on one port).
# Build: docker build -t schemav-relay .
# Run:   docker run -d --name schemav-relay -p 127.0.0.1:8787:8787 \
#          -v schemav-relay-data:/data --env-file /etc/schemav/relay.env schemav-relay

FROM node:24-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS runtime

WORKDIR /app

# The relay has no runtime npm dependencies. Keep only what it needs.
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/scripts/team-sync-server.mjs ./scripts/team-sync-server.mjs
COPY --from=build --chown=node:node /app/electron/team-sync-relay.cjs ./electron/team-sync-relay.cjs
COPY --from=build --chown=node:node /app/package.json ./package.json

# Room snapshots live in /data. Mount a volume there to keep them across container recreation.
RUN mkdir -p /data && chown node:node /data
ENV TEAM_SYNC_DATA_DIR=/data

USER node

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.TEAM_SYNC_PORT || process.env.PORT || 8787) + '/health').then((res) => process.exit(res.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "scripts/team-sync-server.mjs", "--static"]
