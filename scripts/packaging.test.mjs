import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function readJson(relPath) {
  return JSON.parse(readText(relPath));
}

test('package.json has valid Electron and Capacitor packaging metadata and scripts', () => {
  const pkg = readJson('package.json');
  assert.equal(pkg.name, 'schemav');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.main, 'electron/main.cjs');

  // electron-builder strictly requires electron & electron-builder in devDependencies, not dependencies
  assert.ok(pkg.devDependencies?.electron, 'electron must be in devDependencies');
  assert.ok(pkg.devDependencies?.['electron-builder'], 'electron-builder must be in devDependencies');
  assert.equal(pkg.dependencies?.electron, undefined, 'electron must not be in dependencies');
  assert.equal(pkg.dependencies?.['electron-builder'], undefined, 'electron-builder must not be in dependencies');

  // Capacitor runtime packages in dependencies, CLI in devDependencies
  assert.ok(pkg.dependencies?.['@capacitor/core'], '@capacitor/core must be in dependencies');
  assert.ok(pkg.dependencies?.['@capacitor/android'], '@capacitor/android must be in dependencies');
  assert.ok(pkg.devDependencies?.['@capacitor/cli'], '@capacitor/cli must be in devDependencies');

  // Required scripts
  assert.ok(pkg.scripts?.build, 'build script missing');
  assert.ok(pkg.scripts?.['electron:build'], 'electron:build script missing');
  assert.ok(pkg.scripts?.['cap:sync'], 'cap:sync script missing');
  assert.ok(pkg.scripts?.['cap:prepare:android'], 'cap:prepare:android script missing');
  assert.equal(pkg.scripts?.['team:sync'], 'node scripts/team-sync-server.mjs');
  assert.ok(pkg.scripts?.['team:host'], 'hosted relay script missing');
});

test('Electron main and preload scripts pass syntax check and enforce security defaults', () => {
  execSync('node --check electron/main.cjs', { cwd: ROOT });
  execSync('node --check electron/preload.cjs', { cwd: ROOT });
  execSync('node --check electron/team-sync-relay.cjs', { cwd: ROOT });

  const mainSrc = readText('electron/main.cjs');
  assert.match(mainSrc, /contextIsolation:\s*true/);
  assert.match(mainSrc, /nodeIntegration:\s*false/);
  assert.match(mainSrc, /sandbox:\s*true/);
  assert.match(mainSrc, /loadFile\(path\.join\(__dirname,\s*'\.\.',\s*'dist',\s*'index\.html'\)\)/);
  assert.match(mainSrc, /ipcMain\.handle\('spec:draft-from-source'/);
  assert.match(mainSrc, /spec-runtime.*device-draft-service\.mjs/);
  assert.match(mainSrc, /app\.setAsDefaultProtocolClient\('schemav'\)/);
  assert.match(mainSrc, /spec:capture-received/);
  assert.match(mainSrc, /spec:consume-pending-capture/);
  assert.match(mainSrc, /require\('\.\/spec-capture-protocol\.cjs'\)/);
  assert.match(mainSrc, /pendingSpecCapture\.take\(\)/);
  assert.match(mainSrc, /require\('\.\/team-sync-relay\.cjs'\)/);
  assert.match(mainSrc, /ipcMain\.handle\('team-relay:status'/);
  assert.match(mainSrc, /ipcMain\.handle\('team-relay:start'/);
  assert.match(mainSrc, /ipcMain\.handle\('team-relay:stop'/);
  assert.match(mainSrc, /startTeamSyncRelay\(/);
  const preloadSrc = readText('electron/preload.cjs');
  assert.match(preloadSrc, /draftFromSpec:\s*\(payload\)\s*=>\s*ipcRenderer\.invoke\('spec:draft-from-source'/);
  assert.match(preloadSrc, /onSpecCapture:/);
  assert.match(preloadSrc, /consumePendingSpecCapture:/);
  assert.match(preloadSrc, /getTeamRelayStatus:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('team-relay:status'/);
  assert.match(preloadSrc, /startTeamRelay:/);
  assert.match(preloadSrc, /stopTeamRelay:/);
  assert.ok(fs.existsSync(path.join(ROOT, 'electron', 'team-sync-relay.cjs')));
  assert.ok(fs.existsSync(path.join(ROOT, 'public', 'tessdata', 'eng.traineddata.gz')));
});

test('Electron capture protocol parses scheme URLs and queues pending captures', () => {
  const { findSpecCaptureUrl, createPendingSpecCapture } = require('../electron/spec-capture-protocol.cjs');
  assert.equal(findSpecCaptureUrl(['electron', '.']), '');
  assert.equal(findSpecCaptureUrl(null), '');
  const captureUrl = 'schemav://capture#spec-capture=z.abc_-123';
  assert.equal(findSpecCaptureUrl(['electron', '.', captureUrl]), captureUrl);
  assert.equal(findSpecCaptureUrl(['SCHEMAV://capture#spec-capture=z.upper']), 'SCHEMAV://capture#spec-capture=z.upper');

  const pending = createPendingSpecCapture();
  pending.set('https://not-schemav.example/#spec-capture=z.bad');
  assert.equal(pending.peek(), '');
  pending.set(captureUrl);
  assert.equal(pending.peek(), captureUrl);
  pending.set('schemav://capture#spec-capture=z.newer');
  assert.equal(pending.take(), 'schemav://capture#spec-capture=z.newer');
  assert.equal(pending.take(), '');
});

test('electron-builder.yml configures Windows NSIS installer and portable build with tracked icon path', () => {
  const cfg = readText('electron-builder.yml');
  assert.match(cfg, /appId:\s*com\.schemav\.desktop/);
  assert.match(cfg, /productName:\s*SchemAV/);
  assert.match(cfg, /buildResources:\s*electron\/assets/);
  assert.match(cfg, /output:\s*release/);
  assert.match(cfg, /icon:\s*electron\/assets\/icon\.ico/);
  assert.match(cfg, /target:\s*nsis/);
  assert.match(cfg, /target:\s*portable/);
  assert.match(cfg, /protocols:/);
  assert.match(cfg, /schemes:\s*\n\s*- schemav/);
  assert.match(cfg, /extraResources:/);
  assert.match(cfg, /spec-runtime\/scripts/);
  assert.match(cfg, /pdfjs-dist\/\*\*/);
  assert.match(cfg, /tesseract\.js\/\*\*/);
  assert.match(cfg, /@tesseract\.js-data\/eng\/4\.0\.0_best_int/);
  assert.match(cfg, /@napi-rs\/canvas-win32-x64-msvc/);
});

test('generated Electron PNG and ICO icons have valid binary headers and dimensions', () => {
  const pngPath = path.join(ROOT, 'electron', 'assets', 'icon.png');
  const icoPath = path.join(ROOT, 'electron', 'assets', 'icon.ico');
  assert.ok(fs.existsSync(pngPath), 'electron/assets/icon.png missing');
  assert.ok(fs.existsSync(icoPath), 'electron/assets/icon.ico missing');

  const png = fs.readFileSync(pngPath);
  assert.deepEqual(Array.from(png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  assert.equal(width, 512);
  assert.equal(height, 512);

  const ico = fs.readFileSync(icoPath);
  assert.equal(ico.readUInt16LE(0), 0, 'ICO reserved header must be 0');
  assert.equal(ico.readUInt16LE(2), 1, 'ICO type must be 1');
  const imageCount = ico.readUInt16LE(4);
  assert.ok(imageCount >= 6, `Expected at least 6 icon frames, got ${imageCount}`);
});

test('GitHub Actions workflows are manual-only (workflow_dispatch) and cover Windows and Android', () => {
  const workflowsDir = path.join(ROOT, '.github', 'workflows');
  const files = fs.readdirSync(workflowsDir).sort();
  assert.deepEqual(files, ['build-android.yml', 'build-windows.yml']);

  for (const file of files) {
    const content = readText(path.join('.github', 'workflows', file));
    assert.match(content, /^on:\s*\n\s+workflow_dispatch:/m, `${file} must trigger on workflow_dispatch`);
    assert.doesNotMatch(content, /^\s+push:/m, `${file} must NOT build on push`);
    assert.doesNotMatch(content, /^\s+pull_request:/m, `${file} must NOT build on pull_request`);
    assert.doesNotMatch(content, /cache:\s*['"]?npm['"]?/, `${file} should not hard-fail when package-lock.json is absent`);
    assert.match(content, /node-version:\s*24/, `${file} must use Node 24 for Capacitor 9 / Electron 45`);
  }

  const winYml = readText('.github/workflows/build-windows.yml');
  assert.match(winYml, /runs-on:\s*windows-latest/);
  assert.match(winYml, /npm run electron:build/);
  assert.match(winYml, /CSC_IDENTITY_AUTO_DISCOVERY:\s*'false'/);
  assert.match(winYml, /release\/\*\.exe/);

  const androidYml = readText('.github/workflows/build-android.yml');
  assert.match(androidYml, /runs-on:\s*ubuntu-latest/);
  assert.match(androidYml, /npm run cap:prepare:android/);
  assert.match(androidYml, /java-version:\s*'21'/);
  assert.match(androidYml, /platforms;android-37/);
  assert.match(androidYml, /\.\/gradlew assembleDebug/);
});

test('Vite build uses relative asset paths so Electron file:// and Capacitor Android load cleanly', () => {
  const distHtmlPath = path.join(ROOT, 'dist', 'index.html');
  assert.ok(fs.existsSync(distHtmlPath), 'dist/index.html should exist after build');
  const html = fs.readFileSync(distHtmlPath, 'utf8');
  assert.match(html, /src="\.\/assets\//, 'Built JS bundle should use relative ./assets/ path');
  assert.match(html, /href="\.\/assets\//, 'Built CSS bundle should use relative ./assets/ path');
  assert.match(html, /href="\.\/logo\.svg"/, 'Favicon should use relative ./logo.svg path');
});
