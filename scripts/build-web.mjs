// Copies only the game files into www/ for the Android app (Capacitor webDir).
// Keeps repo-only files (package.json, scripts, android/, README) out of the app.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');
const include = ['index.html', 'style.css', 'privacy.html', 'js'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const item of include) cpSync(join(root, item), join(out, item), { recursive: true });
console.log('Copied game files to www/:', include.join(', '));
