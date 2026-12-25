// Visual check of the v4 board: the theme served by /api/theme is swapped in the browser for one where the top
// square is Faurus (as the server's next theme will have it), then a short game is played to get owned squares,
// and phone + laptop screenshots are saved. Run (time-limited): timeout 150 node client/scripts/shots-v4.mjs http://127.0.0.1:8790
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire('/tmp/faurus-shots/node_modules/');
const puppeteer = require('puppeteer-core');
const here = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(here, '..', 'shots');
const BASE = process.argv[2] || 'http://127.0.0.1:8790';
const exe = path.join(os.homedir(), '.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

const theme = await (await fetch(`${BASE}/api/theme`)).json();
const top = theme.squares.length - 1;
theme.squares[top] = { ...theme.squares[top], name: 'Faurus' };
const body = JSON.stringify(theme);

const browser = await puppeteer.launch({ executablePath: exe, headless: 'shell', args: ['--no-sandbox'] });
const stop = setTimeout(() => { console.log('hard stop'); browser.close().finally(() => process.exit(2)); }, 140000);
try {
  const ctx = await browser.createBrowserContext();
  const lap = await ctx.newPage();
  lap.on('pageerror', (e) => errors.push(e.message));
  lap.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await lap.setRequestInterception(true);
  lap.on('request', (r) => (r.url().endsWith('/api/theme') ? r.respond({ status: 200, contentType: 'application/json', body }) : r.continue()));
  await lap.setViewport({ width: 1440, height: 900 });
  await lap.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
  await lap.waitForSelector('input[autocomplete="nickname"]');
  await lap.type('input[autocomplete="nickname"]', 'Anant');
  await lap.click('button[type="submit"][value="create"]');
  await lap.waitForSelector('.fo-lb-code');
  for (let i = 0; i < 2; i++) {
    const [add] = await lap.$$('xpath/.//button[contains(., "Add computer")]');
    if (add) { await add.click(); await sleep(700); }
  }
  const [start] = await lap.$$('xpath/.//button[contains(., "Start game")]');
  await start.click();
  await lap.waitForSelector('.game');
  // play until a few squares are owned
  for (let i = 0; i < 120; i++) {
    const owned = await lap.evaluate(() => document.querySelectorAll('.fo-sq-ownertag').length);
    if (owned >= 7) break;
    await lap.evaluate(() => {
      const prim = document.querySelector('.act[data-primary]:not([aria-disabled])');
      const drop = [...document.querySelectorAll('.fo-dlg-layer button')].find((b) => /drop out|close/i.test(b.textContent + (b.getAttribute('aria-label') || '')));
      const got = [...document.querySelectorAll('.fo-card-wrap button, .fo-card button')].find((b) => /got it/i.test(b.textContent));
      if (got) got.click(); else if (drop) drop.click(); else if (prim) prim.click();
    });
    await sleep(700);
  }
  await sleep(400);
  await lap.screenshot({ path: path.join(SHOTS, 'laptop-v4-board.png') });
  await lap.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await sleep(900);
  await lap.screenshot({ path: path.join(SHOTS, 'phone-v4-board.png') });
  for (const k of ['money', 'players']) {
    await lap.evaluate((key) => document.getElementById(`m-tab-${key}`)?.click(), k);
    await sleep(400);
    await lap.screenshot({ path: path.join(SHOTS, `phone-v4-${k}.png`) });
  }
  console.log('faurus square:', await lap.evaluate(() => {
    const sq = document.querySelector('.fo-sq[data-home]');
    return sq ? `${sq.textContent.trim()} | logo ${!!sq.querySelector('img[src$="faurus.png"]')}` : 'missing';
  }));
  console.log('tabs fit:', await lap.evaluate(() => { const t = document.querySelector('.tabs'); return t ? t.scrollWidth <= t.clientWidth + 1 : 'no tabs'; }));
} catch (e) {
  errors.push(String(e && e.message));
} finally {
  clearTimeout(stop);
  await browser.close();
}
console.log('errors', errors.length ? errors : 'none');
