// Writes dist/sw.js: precaches every built file; the version changes on every build/deploy.
import { readdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = 'dist';
const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(relative(dist, p).split('\\').join('/'));
  }
})(dist);
const list = files.filter((f) => f !== 'sw.js' && !f.endsWith('.map') && f !== '404.html').map((f) => './' + f);
list.unshift('./');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const sha = (process.env.GITHUB_SHA || '').slice(0, 7) || 'local';
const version = `${pkg.version}-${sha}-${Date.now().toString(36)}`;
const tpl = readFileSync('scripts/sw-template.js', 'utf8');
writeFileSync(join(dist, 'sw.js'), tpl.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(list, null, 0)));
console.log(`sw.js ${version}: ${list.length} files precached`);
