// Renders public/icons/icon.svg into the PNG sizes the manifest needs (+ maskable with safe-zone padding).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const svg = readFileSync('public/icons/icon.svg', 'utf8');
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const page = await browser.newPage();
async function shot(size, file, maskable = false) {
  await page.setViewportSize({ width: size, height: size });
  const inner = maskable
    ? `<div style="width:${size}px;height:${size}px;background:#0A1430;display:grid;place-items:center"><div style="width:${size * 0.8}px;height:${size * 0.8}px">${svg.replace('rx="112"', 'rx="0"')}</div></div>`
    : `<div style="width:${size}px;height:${size}px">${svg}</div>`;
  await page.setContent(`<html><body style="margin:0;background:transparent">${inner}<style>svg{width:100%;height:100%;display:block}</style></body></html>`);
  await page.screenshot({ path: `public/icons/${file}`, omitBackground: !maskable && !file.startsWith('apple') });
}
for (const s of [48, 72, 96, 128, 144, 152, 192, 384, 512]) await shot(s, `icon-${s}.png`);
await shot(192, 'maskable-192.png', true);
await shot(512, 'maskable-512.png', true);
await shot(180, 'apple-touch-icon.png', true);
await shot(32, 'favicon-32.png');
await browser.close();
console.log('icons done');
