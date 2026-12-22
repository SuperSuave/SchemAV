#!/usr/bin/env node
/**
 * Standalone SchemAV server for builds that are not served through Vite.
 * Serves the built dist/ folder and exposes POST /api/draft-device-template.
 *
 * Run:  npm run build && npm run spec:server
 * Env:  PORT (default 4173), GEMINI_API_KEY (optional, enables Gemini AI), GEMINI_MODEL (optional)
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftDeviceFromSpec } from './device-draft-service.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

export function createSpecDraftServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '12mb' }));

  app.post('/api/draft-device-template', async (req, res) => {
    try {
      const result = await draftDeviceFromSpec(req.body);
      res.status(result.ok === false ? result.status || 400 : 200).json(result);
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : 'Spec drafting failed.',
      });
    }
  });

  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
  } else {
    app.get('/', (_req, res) => {
      res
        .status(503)
        .type('text/plain')
        .send('SchemAV build not found. Run "npm run build" first, then start this server again.');
    });
  }

  return app;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const port = Number.parseInt(process.env.PORT || '4173', 10);
  const host = process.env.HOST || '0.0.0.0';
  const app = createSpecDraftServer();
  app.listen(port, host, () => {
    console.log(`SchemAV server listening on http://localhost:${port}`);
    console.log(
      process.env.GEMINI_API_KEY
        ? 'Local spec parsing is ready. Optional Gemini AI is enabled.'
        : 'Local spec parsing is ready. GEMINI_API_KEY is not set; optional Gemini AI is disabled.'
    );
  });
}
