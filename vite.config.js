import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const pkg = JSON.parse(readFileSync('./package.json', 'utf8'));
let sha = process.env.GITHUB_SHA?.slice(0, 7);
if (!sha) { try { sha = execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { sha = 'dev'; } }
const build = `${pkg.version} (${sha})`;
process.env.SS_BUILD_ID = `${pkg.version}-${sha}-${Date.now().toString(36)}`;

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(build) },
  build: { target: 'es2020', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  server: { port: 4391 },
});
