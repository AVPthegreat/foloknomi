// End-to-end check: a 3-player game (Host on a phone, Guest on a laptop, plus one computer player) in the
// windowless headless shell, with screenshots into client/shots/.
// Run (time-limited):  timeout 240 node client/scripts/play3.mjs http://127.0.0.1:8790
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
const TURNS = Number(process.argv[3] || 40);
const CASH = process.argv[4] || '';
const exe = path.join(os.homedir(), '.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const shot = async (page, name) => { await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); console.log('shot', name); };

const browser = await puppeteer.launch({ executablePath: exe, headless: 'shell', args: ['--no-sandbox'] });
const stop = setTimeout(() => { console.log('hard stop'); browser.close().finally(() => process.exit(2)); }, 230000);
try {
  const ctxA = await browser.createBrowserContext();
  const ctxB = await browser.createBrowserContext();
  const host = await ctxA.newPage();
  const guest = await ctxB.newPage();
  for (const [p, n] of [[host, 'host'], [guest, 'guest']]) {
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`${n}: ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`));
  }
  await host.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await guest.setViewport({ width: 1366, height: 900, deviceScaleFactor: 1 });

  await host.goto(BASE + '/', { waitUntil: 'networkidle0' });
  await host.waitForSelector('input[autocomplete="nickname"]');
  await sleep(500);
  await shot(host, 'phone-home');
  await host.type('input[autocomplete="nickname"]', 'Anant');
  await host.click('button[type="submit"][value="create"]');
  await host.waitForSelector('.fo-lb-code');
  const code = (await host.$eval('.fo-lb-code .fo-lb-sr', (e) => e.textContent)).replace(/\s/g, '');
  console.log('room', code);

  await guest.goto(`${BASE}/?room=${code}`, { waitUntil: 'networkidle0' });
  await guest.waitForSelector('input[autocomplete="nickname"]');
  await guest.type('input[autocomplete="nickname"]', 'Riya');
  await guest.click('button[type="submit"][value="join"]');
  await guest.waitForSelector('.fo-lb-code');

  // add one computer player
  const [addBtn] = await host.$$('xpath/.//button[contains(., "Add computer")]');
  if (addBtn) await addBtn.click();
  await sleep(900);
  if (CASH) { await host.evaluate((v) => document.querySelector(`input[type="radio"][value="${v}"]`)?.click(), CASH); await sleep(400); }
  await shot(host, 'phone-lobby');
  await shot(guest, 'laptop-lobby');
  const [startBtn] = await host.$$('xpath/.//button[contains(., "Start game")]');
  await startBtn.click();
  await host.waitForSelector('.game');
  await guest.waitForSelector('.game');
  await sleep(800);
  await shot(host, 'phone-game-start');
  await shot(guest, 'laptop-game-start');

  // Drive both humans: press the primary action when it is ours; drop out of auctions; pay or go bankrupt on debts.
  const took = new Set();
  async function step(page, tag) {
    return page.evaluate(() => {
      const prim = document.querySelector('.act[data-primary]:not([aria-disabled])');
      const pass = [...document.querySelectorAll('.act')].find((b) => b.textContent.includes('Drop out') && !b.getAttribute('aria-disabled'));
      const bid = [...document.querySelectorAll('.bid-grid .act')].find((b) => !b.getAttribute('aria-disabled'));
      const dlg = document.querySelector('.fo-dlg-layer');
      if (dlg) {
        const btns = [...dlg.querySelectorAll('button')].filter((b) => !b.disabled && !b.getAttribute('aria-disabled'));
        const drop = btns.find((b) => /drop out/i.test(b.textContent));
        const pay = btns.find((b) => /^\s*pay/i.test(b.textContent));
        const quick = btns.find((b) => /^\s*\+\s*10\b/.test(b.textContent));
        const owe = /owe/i.test(dlg.textContent);
        if (owe) {
          window.__debtSeen = (window.__debtSeen || 0) + 1;
          const raise = btns.find((b) => /^\s*(sell|mortgage)/i.test(b.textContent));
          if (pay) { pay.click(); return 'debt-pay'; }
          if (raise) { raise.click(); return 'debt-raise'; }
          const bk = btns.find((b) => /bankrupt/i.test(b.textContent));
          if (bk) { bk.click(); return 'debt-bankrupt'; }
        }
        if (quick && Math.random() < 0.4) { quick.click(); return 'dlg-bid'; }
        if (drop) { drop.click(); return 'dlg-drop'; }
        if (pay) { pay.click(); return 'dlg-pay'; }
        const close = btns.find((b) => /close/i.test(b.getAttribute('aria-label') || ''));
        if (close) { close.click(); return 'dlg-close'; }
      }
      const card = document.querySelector('.fo-card-btn');
      if (card) { card.click(); return 'card'; }
      if (bid && Math.random() < 0.35) { bid.click(); return 'bid'; }
      if (pass) { pass.click(); return 'pass'; }
      const bk = [...document.querySelectorAll('.act')].find((b) => b.textContent.includes('Declare bankruptcy'));
      if (bk && !prim) { bk.click(); return 'bankrupt-open'; }
      const decline = document.querySelector('.act[data-key="decline"]');
      if (decline && prim && prim.dataset.key === 'buy' && Math.random() < 0.35) { decline.click(); return 'decline'; }
      if (prim) { const k = prim.dataset.key; prim.click(); return k; }
      return null;
    }).then((r) => { if (r) console.log(tag, r); return r; });
  }
  let turns = 0;
  let idle = 0;
  while (turns < TURNS && idle < 60) {
    let did = false;
    for (const [p, tag, view] of [[host, 'host', 'phone'], [guest, 'guest', 'laptop']]) {
      const r = await step(p, tag);
      if (r) {
        did = true;
        if (r === 'endTurn' || r === 'roll') turns += 1;
        await sleep(r === 'roll' ? 1500 : 500);
        // a few screenshots of interesting moments
        const state = await p.evaluate(() => ({
          card: !!document.querySelector('.fo-card-wrap'),
          buy: !!document.querySelector('.act[data-key="buy"]'),
          auction: !!document.querySelector('.auction'),
          dialog: !!document.querySelector('.fo-dlg-layer'),
          debt: !!document.querySelector('.fo-dlg-layer') && /owe/i.test(document.querySelector('.fo-dlg-layer').textContent),
          autoend: !!document.querySelector('.autoend'),
          headline: !!document.querySelector('.headline'),
          bk: false,
        }));
        for (const k of Object.keys(state)) {
          const key = `${view}-${k}`;
          if (state[k] && !took.has(key)) { took.add(key); await shot(p, key); }
        }
        if (state.bk) {
          await p.evaluate(() => { const b = [...document.querySelectorAll('dialog[open] .fo-btn')].find((x) => x.textContent.includes('I am out')); b?.click(); });
        }
      }
    }
    const over = await host.evaluate(() => !!document.querySelector('.winner'));
    if (over) { console.log('game over'); break; }
    if (!did) { idle += 1; await sleep(500); } else idle = 0;
    if (turns === 6 && !took.has('mid')) {
      took.add('mid');
      await shot(host, 'phone-midgame');
      await shot(guest, 'laptop-midgame');
      // square detail on the phone
      await host.evaluate(() => document.querySelectorAll('.fo-sq')[1].click());
      await sleep(400);
      await shot(host, 'phone-detail');
      await host.keyboard.press('Escape');
      await host.evaluate(() => document.querySelector('.sheet-handle')?.click());
      await sleep(500);
      await shot(host, 'phone-sheet-expanded');
      await host.evaluate(() => document.querySelector('.sheet-handle')?.click());
      await sleep(300);
      // events tab on laptop
      await guest.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => /events/i.test(t.textContent))?.click());
      await sleep(300);
      await shot(guest, 'laptop-events');
      await guest.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('Players'))?.click());
      // trade + manage dialogs
      await guest.evaluate(() => document.querySelector('.act[data-key="trade"]:not([aria-disabled])')?.click());
      await sleep(400);
      await shot(guest, 'laptop-trade');
      await guest.keyboard.press('Escape');
      await host.evaluate(() => document.querySelector('.act[data-key="mortgage"]:not([aria-disabled])')?.click());
      await sleep(500);
      await shot(host, 'phone-mortgage');
      await host.keyboard.press('Escape');
      await sleep(300);
    }
  }
  console.log('turns', turns);
  await shot(host, 'phone-end');
  await shot(guest, 'laptop-end');

  // a spectator joins mid-game on a small phone
  const ctxC = await browser.createBrowserContext();
  const watcher = await ctxC.newPage();
  watcher.on('pageerror', (e) => errors.push(`watcher: ${e.message}`));
  await watcher.setViewport({ width: 360, height: 740, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await watcher.goto(`${BASE}/?room=${code}`, { waitUntil: 'networkidle0' });
  await watcher.waitForSelector('input[autocomplete="nickname"]');
  await watcher.type('input[autocomplete="nickname"]', 'Dev');
  await watcher.click('button[type="submit"][value="watch"]');
  await watcher.waitForSelector('.game', { timeout: 8000 });
  await sleep(800);
  await shot(watcher, 'phone360-spectator');

  // reconnect: reload the guest page and check the game comes back
  await guest.reload({ waitUntil: 'networkidle0' });
  await guest.waitForSelector('.game', { timeout: 8000 });
  console.log('reconnect ok');
  await shot(guest, 'laptop-after-reload');

  // host ends the game from the menu -> winner screen -> play again -> back in the lobby
  host.on('dialog', (d) => d.accept());
  await host.evaluate(() => document.querySelector('button[aria-label="Game menu"]')?.click());
  await sleep(400);
  await shot(host, 'phone-menu');
  await host.evaluate(() => [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.includes('End the game'))?.click());
  await sleep(1200);
  await shot(host, 'phone-winner');
  await shot(guest, 'laptop-winner');
  const [again] = await host.$$('xpath/.//button[contains(., "Play again")]');
  if (again) { await again.click(); await host.waitForSelector('.fo-lb-code', { timeout: 8000 }); console.log('rematch ok'); await sleep(500); await shot(host, 'phone-rematch-lobby'); }
  else errors.push('no Play again button');
} catch (e) {
  console.log('FAILED', e.message);
  errors.push(e.message);
} finally {
  clearTimeout(stop);
  await browser.close();
}
console.log('errors', errors.length ? errors.slice(0, 20) : 'none');
process.exit(errors.length ? 1 : 0);
