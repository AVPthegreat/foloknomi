// v6 check + screenshots against a v0.3.2 server: square sheets, board guide, bank stock, pause and save (with
// Your saved games and resume), the end-game vote (declined, then passed), and resign. Into client/shots/v6-*.png.
// Run (time-limited):  timeout 280 node client/scripts/shots-v6.mjs http://127.0.0.1:8790
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const require = createRequire('/tmp/faurus-shots/node_modules/');
const puppeteer = require('puppeteer-core');
const here = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.SHOTS_DIR || path.join(here, '..', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const BASE = process.argv[2] || 'http://127.0.0.1:8790';
const exe = path.join(os.homedir(), '.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const AXE = fs.readFileSync('/tmp/faurus-shots/node_modules/axe-core/axe.min.js', 'utf8');
const axeRuns = {};
async function axe(page, label) {
  await page.evaluate(AXE);
  const res = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'], resultTypes: ['violations'] });
    return r.violations.map((v) => `${v.id} x${v.nodes.length} ${v.nodes.slice(0, 2).map((x) => x.target.join(' ')).join(' | ')}`);
  });
  axeRuns[label] = res.length ? res : 'clean';
  for (const v of res) errors.push(`axe ${label}: ${v}`);
}
const checks = {};
const shot = async (page, name) => { await page.screenshot({ path: path.join(SHOTS, `v6-${name}.png`) }); console.log('shot', name); };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const LAPTOP = { width: 1440, height: 900, deviceScaleFactor: 1 };
const clickText = (page, sel, re) => page.evaluate((sel, src) => {
  const re = new RegExp(src, 'i');
  const b = [...document.querySelectorAll(sel)].find((x) => re.test(x.textContent) && !x.disabled && !x.getAttribute('aria-disabled'));
  if (b) b.click();
  return !!b;
}, sel, re.source);
const waitFor = async (page, fn, ms = 8000, arg) => { try { await page.waitForFunction(fn, { timeout: ms, polling: 150 }, arg); return true; } catch { return false; } };

const browser = await puppeteer.launch({ executablePath: exe, headless: 'shell', args: ['--no-sandbox'] });
const stop = setTimeout(() => { console.log('hard stop'); browser.close().finally(() => process.exit(2)); }, 270000);
try {
  const host = await (await browser.createBrowserContext()).newPage();
  const guest = await (await browser.createBrowserContext()).newPage();
  for (const [p, n] of [[host, 'phone'], [guest, 'laptop']]) {
    p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${n}: ${m.text()}`); });
    p.on('dialog', (d) => d.accept());
  }
  await host.setViewport(PHONE);
  await guest.setViewport(LAPTOP);
  await host.goto(BASE + '/', { waitUntil: 'networkidle0' });
  await host.waitForSelector('input[autocomplete="nickname"]');
  await host.type('input[autocomplete="nickname"]', 'Anant');
  await host.click('button[type="submit"][value="create"]');
  await host.waitForSelector('.fo-lb-code');
  const code = (await host.$eval('.fo-lb-code .fo-lb-sr', (e) => e.textContent)).replace(/\s/g, '');
  await guest.goto(`${BASE}/r/${code}`, { waitUntil: 'networkidle0' });
  await guest.waitForSelector('input[autocomplete="nickname"]');
  await guest.type('input[autocomplete="nickname"]', 'Riya');
  await guest.click('button[type="submit"][value="join"]');
  await guest.waitForSelector('.fo-lb-code');
  await clickText(host, 'button', /Add computer/);
  await sleep(800);
  await clickText(host, 'button', /Start game/);
  await host.waitForSelector('.game');
  await guest.waitForSelector('.game');
  await sleep(800);

  // play a few turns: everyone buys
  const step = (page) => page.evaluate(() => {
    const dlg = document.querySelector('.fo-dlg-layer');
    if (dlg) {
      const btns = [...dlg.querySelectorAll('button')].filter((b) => !b.disabled && !b.getAttribute('aria-disabled'));
      const pick = btns.find((b) => /^\s*pay/i.test(b.textContent)) || btns.find((b) => /^\s*(sell|mortgage)/i.test(b.textContent)) || btns.find((b) => /drop out/i.test(b.textContent)) || btns.find((b) => /bankrupt/i.test(b.textContent));
      if (pick) { pick.click(); return 'dlg'; }
      return null;
    }
    const card = document.querySelector('.fo-card-btn');
    if (card) { card.click(); return 'card'; }
    const prim = document.querySelector('.act[data-primary]:not([aria-disabled])');
    if (prim) { prim.click(); return prim.dataset.key; }
    return null;
  });
  let turns = 0;
  for (let k = 0; k < 120 && turns < 8; k++) {
    let did = false;
    for (const p of [host, guest]) { const r = await step(p); if (r) { did = true; if (r === 'roll') turns += 1; await sleep(r === 'roll' ? 1300 : 450); } }
    if (!did) await sleep(400);
  }
  await sleep(2500);
  checks.bankStock = await guest.$eval('.bank-stock', (e) => e.textContent).catch(() => null);
  await shot(guest, 'laptop-midgame');
  await shot(host, 'phone-midgame');

  // square sheets: a company on the laptop, the lock-up and a cloud on the phone
  const openSquare = async (page, i) => { await page.evaluate((i) => document.querySelectorAll('.fo-sq')[i]?.click(), i); return waitFor(page, () => !!document.querySelector('dialog[open] .sq-sheet')); };
  const closeSheet = async (page) => { await page.keyboard.press('Escape'); await sleep(300); };
  // .fo-sq order follows the board's index order
  const idx = await guest.evaluate(() => [...document.querySelectorAll('.fo-sq')].map((e) => e.getAttribute('aria-label') || ''));
  const find = (re) => idx.findIndex((t) => re.test(t));
  const faurus = find(/^Faurus/);
  checks.squareCompany = await openSquare(guest, faurus >= 0 ? faurus : 39);
  await sleep(300);
  await shot(guest, 'laptop-square-company');
  await axe(guest, 'square-company-laptop');
  checks.companyHasRentTable = await guest.$$eval('dialog[open] .sq-table tr', (r) => r.length);
  await closeSheet(guest);
  checks.squareJail = await openSquare(host, find(/^Server Room/));
  await sleep(300);
  await shot(host, 'phone-square-jail');
  await axe(host, 'square-jail-phone');
  await closeSheet(host);
  checks.squareCloud = await openSquare(host, find(/^AWS Cloud/));
  await sleep(300);
  await shot(host, 'phone-square-cloud');
  // board guide from the sheet's link
  await clickText(host, 'dialog[open] button', /Board guide/);
  checks.guide = await waitFor(host, () => !!document.querySelector('dialog[open] .guide-list'));
  await sleep(300);
  await shot(host, 'phone-board-guide');
  await axe(host, 'guide-phone');
  await closeSheet(host);
  await closeSheet(host);

  // pause and save (host), then the guest leaves and finds it under Your saved games
  await host.evaluate(() => document.querySelector('button[aria-label="Game menu"]')?.click());
  await sleep(400);
  await shot(host, 'phone-menu');
  await clickText(host, 'dialog[open] button', /^Pause and save$/);
  await sleep(300);
  await shot(host, 'phone-pause-confirm');
  await clickText(host, 'dialog[open] button', /^Pause and save$/);
  checks.paused = await waitFor(guest, () => !!document.querySelector('.paused'));
  await sleep(500);
  await shot(guest, 'laptop-paused');
  await axe(guest, 'paused-laptop');
  await shot(host, 'phone-paused');
  await guest.evaluate(() => document.querySelector('button[aria-label="Game menu"]')?.click());
  await sleep(300);
  await clickText(guest, 'dialog[open] button', /Leave the game/);
  await guest.waitForSelector('.saved', { timeout: 8000 }).catch(() => {});
  await sleep(600);
  checks.savedGames = await guest.$$eval('.saved-list li', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  await shot(guest, 'laptop-saved-games');
  await axe(guest, 'saved-games-laptop');
  await shot(host, 'phone-paused-waiting');
  await clickText(guest, '.saved-list a', /Resume|Open/);
  checks.resumedSeat = await waitFor(guest, () => !!document.querySelector('.game'), 10000);
  await sleep(800);
  checks.backList = await host.$eval('.paused-sub', (e) => e.textContent).catch(() => null);
  await shot(host, 'phone-paused-all-back');
  await clickText(host, '.paused button', /Resume game/);
  checks.unpaused = await waitFor(host, () => !document.querySelector('.paused'));
  await sleep(500);

  // end-game vote: the guest asks, the host says keep playing
  await guest.evaluate(() => document.querySelector('button[aria-label="Game menu"]')?.click());
  await sleep(300);
  await clickText(guest, 'dialog[open] button', /Ask everyone to end/);
  checks.voteSheet = await waitFor(host, () => !!document.querySelector('dialog[open] .vote-ring'));
  await sleep(900);
  await shot(host, 'phone-vote');
  await axe(host, 'vote-phone');
  await shot(guest, 'laptop-vote-waiting');
  await clickText(host, 'dialog[open] button', /Keep playing/);
  checks.voteClosed = await waitFor(guest, () => !document.querySelector('dialog[open] .vote-ring'));
  await sleep(700);
  await shot(guest, 'laptop-vote-failed');

  // resign: the guest reads what happens, then resigns
  await sleep(500);
  await guest.evaluate(() => document.querySelector('button[aria-label="Game menu"]')?.click());
  await sleep(300);
  await clickText(guest, 'dialog[open] button', /^Resign$/);
  await sleep(300);
  await shot(guest, 'laptop-resign-confirm');
  await axe(guest, 'resign-laptop');
  await clickText(guest, 'dialog[open] footer button', /^Resign$/);
  checks.resigned = await waitFor(host, () => [...document.querySelectorAll('.log li, .turn-latest')].some((l) => /resigned/.test(l.textContent)), 8000)
    || await waitFor(guest, () => /resigned/.test(document.body.textContent), 4000);
  await sleep(600);
  await shot(guest, 'laptop-after-resign');

  // the host alone with the computer: a vote passes at once (computers count as yes) and the game ends
  await host.evaluate(() => document.querySelector('button[aria-label="Game menu"]')?.click());
  await sleep(300);
  await clickText(host, 'dialog[open] button', /Ask everyone to end/);
  checks.voteEnded = await waitFor(host, () => !!document.querySelector('.fo-dlg-layer, .winner') && /win/i.test(document.body.textContent), 10000);
  await sleep(1000);
  await shot(host, 'phone-vote-passed');
} catch (e) {
  console.log('FAILED', e.message);
  errors.push(e.message);
} finally {
  clearTimeout(stop);
  await browser.close();
}
console.log('checks', JSON.stringify(checks, null, 1));
console.log('axe', JSON.stringify(axeRuns, null, 1));
console.log('errors', errors.length ? errors.slice(0, 10) : 'none');
const bad = Object.entries(checks).filter(([, v]) => v === false || v == null || (Array.isArray(v) && !v.length)).map(([k]) => k);
console.log('failed checks', bad.length ? bad : 'none');
process.exit(errors.length || bad.length ? 1 : 0);
