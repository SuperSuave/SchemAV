import fs from 'node:fs';
import path from 'node:path';
import { renderLogoPng } from './generate-icons.mjs';

const ANDROID_DIR = path.resolve(process.cwd(), 'android');
const RES_DIR = path.join(ANDROID_DIR, 'app', 'src', 'main', 'res');
const GRADLE_FILE = path.join(ANDROID_DIR, 'app', 'build.gradle');
const PKG_FILE = path.resolve(process.cwd(), 'package.json');

const LEGACY_SIZES = {
  'mipmap-mdpi': 48,
  'mipmap-hdpi': 72,
  'mipmap-xhdpi': 96,
  'mipmap-xxhdpi': 144,
  'mipmap-xxxhdpi': 192,
};

const FOREGROUND_SIZES = {
  'mipmap-mdpi': 108,
  'mipmap-hdpi': 162,
  'mipmap-xhdpi': 216,
  'mipmap-xxhdpi': 324,
  'mipmap-xxxhdpi': 432,
};

function applyLauncherIcons() {
  if (!fs.existsSync(RES_DIR)) {
    throw new Error(`Android resource directory not found at ${RES_DIR}. Run "npx cap add android" first.`);
  }

  for (const [folder, size] of Object.entries(LEGACY_SIZES)) {
    const dir = path.join(RES_DIR, folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'ic_launcher.png'), renderLogoPng(size));
    fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), renderLogoPng(size, { roundMask: true }));
  }

  for (const [folder, size] of Object.entries(FOREGROUND_SIZES)) {
    const dir = path.join(RES_DIR, folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'ic_launcher_foreground.png'),
      renderLogoPng(size, { paddingRatio: 0.22, fullBleed: true })
    );
  }

  // Ensure adaptive icon XML points to our rasterized foreground and dark slate background
  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
  const anydpiDir = path.join(RES_DIR, 'mipmap-anydpi-v26');
  fs.mkdirSync(anydpiDir, { recursive: true });
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveXml);
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveXml);

  const valuesDir = path.join(RES_DIR, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  const bgColorXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#0F172A</color>
</resources>
`;
  fs.writeFileSync(path.join(valuesDir, 'ic_launcher_background.xml'), bgColorXml);

  // Remove Capacitor's default vector foreground XML if present so @mipmap/ic_launcher_foreground is used cleanly
  const defaultVectorFg = path.join(RES_DIR, 'drawable-v24', 'ic_launcher_foreground.xml');
  if (fs.existsSync(defaultVectorFg)) {
    fs.unlinkSync(defaultVectorFg);
  }
}

function syncAppVersion() {
  if (!fs.existsSync(GRADLE_FILE) || !fs.existsSync(PKG_FILE)) return;
  const pkg = JSON.parse(fs.readFileSync(PKG_FILE, 'utf8'));
  const version = pkg.version || '1.0.0';
  const [major = 1, minor = 0, patch = 0] = version.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const versionCode = Math.max(1, major * 10000 + minor * 100 + patch);

  let gradle = fs.readFileSync(GRADLE_FILE, 'utf8');
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${version}"`);
  fs.writeFileSync(GRADLE_FILE, gradle);
}

applyLauncherIcons();
syncAppVersion();
console.log('Applied SchemAV Android launcher icons and synced versionName/versionCode.');
