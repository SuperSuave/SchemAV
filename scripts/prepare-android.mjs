import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const androidDir = path.resolve(process.cwd(), 'android');

if (!fs.existsSync(androidDir)) {
  console.log('Android project directory not found; initializing with Capacitor...');
  execSync('npx cap add android', { stdio: 'inherit' });
}

console.log('Syncing web assets into Android Capacitor project...');
execSync('npx cap sync android', { stdio: 'inherit' });

console.log('Applying SchemAV launcher icons and syncing Gradle version...');
execSync('node scripts/apply-android-icons.mjs', { stdio: 'inherit' });
