// End-to-end QA against the production build in dist/ (run `npm run build` first).
// Usage: node tests/e2e.mjs [--live-mp] [--url https://...]
//   default: serves dist/ locally; multiplayer uses the same-browser transport (?transport=local)
//   --live-mp: also plays a real 2-player room through Supabase Realtime (two separate browser contexts)
//   --url: run the non-server checks against a deployed site instead
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const args = process.argv.slice(2);
const LIVE_MP = args.includes('--live-mp');
const urlArg = args.includes('--url') ? args[args.indexOf('--url') + 1] : null;
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const DIST = 'dist';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

let base = urlArg;
let server;
if (!base) {
  server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = join(DIST, p);
    if (!existsSync(f) || statSync(f).isDirectory()) f = join(DIST, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
}

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: !process.env.HEADED });
const results = [];
const errors = [];
async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  return { ctx, page };
}
async function step(name, fn, tries = 1) {
  if (ONLY && !ONLY.some((o) => name.toLowerCase().includes(o))) return;
  const t0 = Date.now();
  for (let k = 1; k < tries; k++) { try { await fn(); results.push(['PASS', name]); console.log(`PASS ${name} (${Date.now() - t0} ms)`); return; } catch (e) { console.log(`retry ${name}: ${e.message.split('\n')[0]}`); } }
  try { await fn(); results.push(['PASS', name, Date.now() - t0]); console.log(`PASS ${name} (${Date.now() - t0} ms)`); }
  catch (e) {
    results.push(['FAIL', name, e.message]); console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`);
    for (const c of browser.contexts()) for (const [i, p] of c.pages().entries()) { try { await p.screenshot({ path: `.tmp/fail-${results.length}-${i}.png`, timeout: 5000 }); console.log('  page', i, p.url(), (await p.evaluate(() => document.querySelector('main')?.dataset.screen))); } catch {} }
  }
}
const expect = (c, msg) => { if (!c) throw new Error(msg); };

/** Solves the current round with hints (each hint places the next correct word). */
async function solveWithHints(page) {
  await page.bringToFront();
  for (let i = 0; i < 20; i++) {
    if (await page.$('.fb-card, .s-board')) return;
    await page.evaluate(() => { const b = document.querySelector('[data-tool=hint]'); if (b && !b.disabled) b.click(); });
    await page.waitForTimeout(220);
  }
  await page.waitForSelector('.fb-card, .s-board', { timeout: 3000 });
}
/** Solves by reading the correct order from the hint logic, tile by tile, without hints (for score). */
async function solveClean(page) {
  await page.evaluate(() => window.__ssSolve?.());
}

await step('Home renders in English by default, no RTL', async () => {
  const { page, ctx } = await newPage({ locale: 'he-IL' });
  await page.goto(base);
  await page.waitForSelector('#m-solo');
  expect(await page.getAttribute('html', 'dir') === 'ltr', 'dir is not ltr');
  expect((await page.textContent('#m-solo')).includes('Solo'), 'no English Solo label (must not auto-switch by device language)');
  await ctx.close();
});

await step('Solo: 10 sentences, timer ring, wrong check, correct, summary', async () => {
  const { page, ctx } = await newPage();
  await page.goto(base);
  await page.click('#m-solo'); await page.click('[data-diff=easy]');
  await page.waitForSelector('.timer-slot .ring-fg');
  const off1 = await page.$eval('.timer-slot .ring-fg', (e) => parseFloat(e.style.strokeDashoffset || 0));
  await page.waitForTimeout(1200);
  const off2 = await page.$eval('.timer-slot .ring-fg', (e) => parseFloat(e.style.strokeDashoffset || 0));
  expect(off2 > off1, 'timer ring does not move');
  // wrong check: place all tiles in the shown (scrambled) order – scramble is never correct
  while (await page.$('.pool .tile')) await page.click('.pool .tile');
  await page.waitForSelector('.tile.wrong', { timeout: 2000 });
  expect(await page.$('.answer.shake'), 'no shake on wrong');
  // undo + tap placed tile
  const n0 = await page.$$eval('.answer .tile', (l) => l.length);
  await page.click('[data-tool=undo]');
  expect(await page.$$eval('.answer .tile', (l) => l.length) === n0 - 1, 'undo did not return a word');
  await page.click('.answer .tile');
  expect(await page.$$eval('.answer .tile', (l) => l.length) === n0 - 2, 'tapping a placed word did not return it');
  await page.click('[data-tool=shuffle]');
  for (let r = 0; r < 10; r++) {
    await solveWithHints(page);
    expect(await page.$('.answer-card.win'), `round ${r + 1} not green`);
    await page.click('#next');
  }
  await page.waitForSelector('.s-summary');
  const score = +(await page.textContent('.sum-score'));
  expect(score > 0, 'score is 0');
  expect(await page.$$('.s-summary .ring'), 'no rings');
  await ctx.close();
});

await step('Solo: time runs out → answer shown', async () => {
  const { page, ctx } = await newPage();
  await page.clock.install();
  await page.goto(base);
  await page.click('#m-solo'); await page.click('[data-diff=easy]');
  await page.clock.runFor(31_000);
  await page.waitForSelector('.fb-card.bad', { timeout: 4000 });
  expect((await page.textContent('.fb-card')).includes("Time's up"), 'no time up text');
  await ctx.close();
});

await step('Practice: no timer, free hints, no score, endless', async () => {
  const { page, ctx } = await newPage();
  await page.goto(base);
  await page.click('#m-practice'); await page.click('[data-diff=hard]');
  expect(!(await page.$('.timer-slot')), 'practice has a timer');
  expect(!(await page.textContent('[data-tool=hint]')).includes('−'), 'practice hint shows a cost');
  for (let r = 0; r < 3; r++) { await solveWithHints(page); expect(!(await page.$('.fb-pts')), 'practice shows points'); await page.click('#next'); }
  expect((await page.textContent('.score-val')).trim() === '3', 'solved counter wrong');
  await ctx.close();
});

await step('Settings: Hebrew = full RTL, sentences stay English + LTR, translation after solving, saved', async () => {
  const { page, ctx } = await newPage();
  await page.goto(base);
  await page.click('#gear');
  for (const id of ['#snd', '#vib', '#name', '.avatars', '#ver']) expect(await page.$(id), 'missing ' + id);
  expect(/1\.0\.0/.test(await page.textContent('#ver')), 'no version');
  await page.click('[data-lang=he]');
  expect(await page.getAttribute('html', 'dir') === 'rtl', 'not rtl');
  await page.reload();
  await page.waitForSelector('#m-solo');
  expect(await page.getAttribute('html', 'dir') === 'rtl', 'language not saved');
  expect((await page.textContent('#m-solo')).includes('משחק יחיד'), 'home not Hebrew');
  await page.click('#m-solo'); await page.click('[data-diff=easy]');
  expect(await page.getAttribute('.answer', 'dir') === 'ltr', 'answer area not LTR');
  expect(await page.getAttribute('.pool', 'dir') === 'ltr', 'tiles not LTR');
  const words = await page.$$eval('.pool .tile', (l) => l.map((e) => e.textContent).join(' '));
  expect(!/[֐-׿]/.test(words), 'sentence not English');
  await solveWithHints(page);
  const tr = await page.textContent('.he-tr');
  expect(/[֐-׿]/.test(tr), 'no Hebrew translation');
  await page.screenshot({ path: '.tmp/qa-he-correct.png' });
  // English mode: no translation
  await page.goto(base); await page.click('#gear'); await page.click('[data-lang=en]');
  await page.click('[data-back]'); await page.click('#m-solo'); await page.click('[data-diff=easy]');
  await solveWithHints(page);
  expect(!(await page.$('.he-tr')), 'translation shown in English mode');
  await ctx.close();
});

await step('PWA: manifest, service worker, Chrome installability (no errors)', async () => {
  // a real (non-incognito) profile, as Chrome only reports installability there
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ss-prof-')), { executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: !process.env.HEADED, viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 20000 }); // clients.claim() takes control
  const cdp = await ctx.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors.length === 0, 'installability errors: ' + JSON.stringify(installabilityErrors));
  const m = await (await page.request.get(base + 'manifest.webmanifest')).json();
  expect(m.display === 'standalone' && m.orientation === 'portrait' && m.icons.some((i) => i.purpose === 'maskable') && m.icons.some((i) => i.sizes === '512x512'), 'manifest incomplete');
  for (const i of m.icons) expect((await page.request.get(base + i.src)).ok(), 'icon missing ' + i.src);
  // Chrome itself fires beforeinstallprompt once the app is installable → the Install button appears
  await page.waitForSelector('#install:not([hidden])', { timeout: 15000 });
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  expect(await page.$('#install[hidden]'), 'install button not hidden after install');
  await ctx.close();
}, 3);

await step('Offline: Solo and Practice work with no network', async () => {
  const { page, ctx } = await newPage();
  await page.goto(base);
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15000 }).catch(() => page.reload());
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15000 });
  await page.waitForTimeout(500);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('#m-solo');
  await page.click('#m-solo'); await page.click('[data-diff=medium]');
  await solveWithHints(page); await page.click('#next');
  await page.click('#quit'); await page.click('#m-practice'); await page.click('[data-diff=easy]');
  await solveWithHints(page);
  await page.click('#quit'); await page.click('#m-friends'); await page.click('#create');
  await page.waitForSelector('.err');
  expect((await page.textContent('.err')).includes('offline'), 'no offline message for friends');
  await ctx.close();
});

if (server) await step('Update: new deploy → banner → Update reloads into the new version', async () => {
  const { page, ctx } = await newPage();
  await page.goto(base);
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15000 }).catch(() => {});
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15000 });
  const before = await page.evaluate(async () => (await caches.keys()).join());
  const swPath = join(DIST, 'sw.js');
  const orig = readFileSync(swPath, 'utf8');
  writeFileSync(swPath, orig.replace(/const VERSION = '([^']+)'/, "const VERSION = '$1-next'"));
  try {
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
    await page.waitForSelector('.update-banner', { timeout: 15000 });
    expect((await page.textContent('.update-banner')).includes('New version available'), 'banner text');
    await page.screenshot({ path: '.tmp/qa-update.png' });
    await Promise.all([page.waitForEvent('load', { timeout: 15000 }), page.click('#do-update')]);
    await page.waitForSelector('#m-solo');
    const after = await page.evaluate(async () => (await caches.keys()).join());
    expect(after.includes('-next') && after !== before, `cache not switched: ${before} → ${after}`);
    expect(!(await page.$('.update-banner')), 'banner still shown after update');
  } finally { writeFileSync(swPath, orig); }
  await ctx.close();
});

async function mpGame(pages, label) {
  const [h, g] = pages;
  if (process.env.DBG) for (const p of pages) { await p.addInitScript(() => { window.__ssDebug = 1; }); p.on('console', (m) => m.text().startsWith('MSG') && console.log(m.text())); }
  await h.goto(base + (label === 'local' ? '?transport=local' : ''));
  await h.click('#m-friends');
  await h.fill('#name', 'Host Ann');
  await h.click('#create');
  await h.waitForSelector('#room-code', { timeout: 20000 });
  const code = (await h.textContent('#room-code')).replace(/\s/g, '');
  expect(/^[A-Z]{4}$/.test(code), 'bad code ' + code);
  expect((await h.textContent('#invite-msg')).includes(`?room=${code}`), 'invite message has no link');
  expect(await h.$('#sh-wa[href*="wa.me"]') && await h.$('#sh-tg[href*="t.me"]'), 'no WhatsApp/Telegram buttons');
  expect(await h.$('#start[disabled]'), 'start enabled with one player');
  // guest opens the invite link directly
  await g.goto(base + `?room=${code}` + (label === 'local' ? '&transport=local' : ''));
  await g.waitForSelector('#plist li:nth-child(2)', { timeout: 20000 });
  await h.waitForSelector('#plist li:nth-child(2)', { timeout: 20000 });
  await h.click('[data-diff=easy]');
  await h.waitForSelector('#start:not([disabled])');
  await h.click('#start');
  for (let r = 0; r < 5; r++) {
    await Promise.all([h, g].map((p) => p.waitForFunction((n) => document.querySelector('.s-mpplay .hstat b')?.textContent.startsWith(n + '/'), r + 1, { timeout: 20000 })));
    const [wh, wg] = await Promise.all([h, g].map((p) => p.$$eval('.pool .tile', (l) => l.map((e) => e.textContent).sort().join(' '))));
    expect(wh === wg, `round ${r + 1}: players got different sentences`);
    // host places 2 words → guest sees host progress ring move
    await h.click('.pool .tile'); await h.click('.pool .tile');
    if (process.env.DBG) console.log('round', r + 1, 'host placed', await h.$$eval('.answer .tile', (l) => l.length), 'screen', await h.evaluate(() => document.querySelector('main').dataset.screen));
    await g.waitForFunction(() => [...document.querySelectorAll('.mp-p:not(.me) .ring-fg')].some((c) => parseFloat(c.getAttribute('stroke-dashoffset')) < parseFloat(c.getAttribute('stroke-dasharray')) - 1), null, { timeout: 8000 });
    if (r === 0) await g.screenshot({ path: `.tmp/qa-mp-${label}-live.png` });
    await solveWithHints(h);
    if (process.env.DBG) console.log(' host solved');
    await solveWithHints(g);
    if (process.env.DBG) console.log(' guest solved', await h.evaluate(() => document.querySelector('main').dataset.screen), await g.evaluate(() => document.querySelector('main').dataset.screen));
    await Promise.all([h, g].map((p) => p.waitForSelector('.s-board', { timeout: 20000 })));
    const rows = await g.$$eval('.board-list li', (l) => l.length);
    expect(rows === 2, 'leaderboard rows ' + rows);
    if (r === 0) await g.screenshot({ path: `.tmp/qa-mp-${label}-board.png` });
  }
  await Promise.all([h, g].map((p) => p.waitForSelector('.winner', { timeout: 20000 })));
  await h.screenshot({ path: `.tmp/qa-mp-${label}-final.png` });
  // play again → back to lobby for both
  await h.click('#again');
  await g.waitForSelector('.s-lobby', { timeout: 10000 });
  await h.click('#leave');
  await g.waitForSelector('.s-home', { timeout: 15000 }); // host left → guest sent home
}

await step('Friends (same-browser transport): 2 players, 5 rounds, live progress, leaderboards', async () => {
  const { ctx } = await newPage();
  const h = ctx.pages()[0]; const g = await ctx.newPage();
  g.on('pageerror', (e) => errors.push(e.message));
  // separate player names: guest sets a name in its own session
  await g.goto(base); await g.evaluate(() => localStorage.setItem('ss-settings', JSON.stringify({ lang: 'he', name: 'Guest Ben', avatar: 3, sound: false, vibe: false })));
  await h.goto(base); // (shared storage in one context; host overrides name in the friends screen)
  await mpGame([h, g], 'local');
  await ctx.close();
});

if (LIVE_MP) await step('Friends LIVE through Supabase Realtime: 2 separate devices, EN + HE', async () => {
  const a = await newPage(); const b = await newPage();
  await b.page.goto(base); await b.page.evaluate(() => localStorage.setItem('ss-settings', JSON.stringify({ lang: 'he', name: 'Guest Ben', avatar: 3, sound: false, vibe: false })));
  await mpGame([a.page, b.page], 'live');
  expect(await b.page.getAttribute('html', 'dir') === 'rtl' && await a.page.getAttribute('html', 'dir') === 'ltr', 'each player should keep own language');
  await a.ctx.close(); await b.ctx.close();
});

await step('Join with a code that has no room → clear message', async () => {
  if (!LIVE_MP) return;
  const { page, ctx } = await newPage();
  await page.goto(base); await page.click('#m-friends');
  await page.fill('#code', 'QZQZ'); await page.click('#join button');
  await page.waitForSelector('.err', { timeout: 25000 });
  expect((await page.textContent('.err')).includes('No room'), 'wrong error');
  await ctx.close();
});

await step('Desktop layout renders', async () => {
  const { page, ctx } = await newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(base); await page.waitForSelector('#m-solo');
  const w = await page.$eval('.screen', (e) => e.getBoundingClientRect().width);
  expect(w > 400 && w <= 560, 'desktop column width ' + w);
  await page.screenshot({ path: '.tmp/qa-desktop.png', timeout: 8000 }).catch(() => console.log('  (desktop screenshot skipped)'));
  await ctx.close();
});

await browser.close();
server?.close();
const fails = results.filter((r) => r[0] === 'FAIL');
if (errors.length) console.log('Page errors:\n' + [...new Set(errors)].join('\n'));
console.log(`\n${results.length - fails.length}/${results.length} passed`);
process.exit(fails.length || errors.length ? 1 : 0);
