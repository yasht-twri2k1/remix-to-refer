// Fails if anything secret-looking ended up in the browser bundle, or if .env isn't gitignored.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

const dist = 'apps/web/dist';
if (!existsSync(dist)) {
  console.error('Build the web app first (npm run build).');
  process.exit(1);
}
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(path.join(d, f)).isDirectory() ? walk(path.join(d, f)) : [path.join(d, f)]));
const bad = [];
for (const f of walk(dist)) {
  const s = readFileSync(f, 'utf8');
  // Case-sensitive on purpose: the UI text says "OpenRouter"; env names and keys are what must never ship.
  if (/OPENROUTER/.test(s) || /sk-or-/.test(s)) bad.push(f);
}
const gi = readFileSync('.gitignore', 'utf8');
if (!/^\.env$/m.test(gi) || !/^apps\/api\/\.env$/m.test(gi)) bad.push('.gitignore does not list .env files');
if (bad.length) {
  console.error('Key-leak check FAILED:\n' + bad.join('\n'));
  process.exit(1);
}
console.log('Key-leak check passed: no OPENROUTER / sk-or- strings in apps/web/dist, .env files gitignored.');
