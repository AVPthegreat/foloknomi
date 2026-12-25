// Headless end-to-end run in the windowless browser: 3 players on phones/laptop through the lite client,
// a refresh mid-game (reconnect), a trade, an auction, then 1 human vs 3 computers. Screenshots in shots/.
// Usage: BASE=http://127.0.0.1:8788 timeout 300 node scripts/e2e-browser.mjs
import { createRequire } from 'node:module';
import os from 'node:os';

const require = createRequire('/tmp/faurus-shots/node_modules/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8788';
const PATH = process.env.LITE_PATH || '/lite/';
const SHOTS = new URL('../shots/', import.meta.url).pathname;
const browser = await puppeteer.launch({
  executablePath: `${os.homedir()}/.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell`,
  args: ['--no-sandbox'],
});
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = {};

async function page(name, w, h, mobile) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: !!mobile, hasTouch: !!mobile });
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`); });
  p.on('dialog', (d) => d.accept());
  p.label = name;
  await p.goto(BASE + PATH, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#joinForm');
  return p;
}
async function enter(p, name, code, mode) {
  await p.$eval('input[name=name]', (e) => { e.value = ''; });
  await p.type('input[name=name]', name);
  if (code) await p.type('input[name=code]', code);
  await p.click(`button[value=${mode}]`);
}
const shot = (p, file, full = false) => p.screenshot({ path: SHOTS + file, fullPage: full });

// One step for whoever can act on this page. Returns true if it clicked something.
async function step(p, prefer = {}) {
  return p.evaluate((pref) => {
    const q = (sel) => [...document.querySelectorAll(sel)].find((b) => !b.disabled);
    const order = pref.buyFirst ? ['payDebt', 'buy', 'roll', 'payFine', 'endTurn'] : ['payDebt', 'roll', 'buy', 'endTurn'];
    for (const a of order) { const b = q(`[data-act=${a}]`); if (b) { b.click(); return a; } }
    if (pref.auction !== false) { const ap = q('[data-act=auctionPass]'); if (ap) { ap.click(); return 'auctionPass'; } }
    const d = q('[data-act=decline]'); if (d) { d.click(); return 'decline'; }
    const bk = q('[data-act=bankrupt]'); if (bk) { bk.click(); return 'bankrupt'; }
    return null;
  }, prefer);
}

// ---------- part 1: three friends ----------
const asha = await page('Asha', 390, 844, true);
await enter(asha, 'Asha', '', 'create');
await asha.waitForSelector('.code');
const code = await asha.$eval('.code', (e) => e.textContent.trim());
const bilal = await page('Bilal', 1440, 900, false);
await enter(bilal, 'Bilal', code, 'join');
const chitra = await page('Chitra', 360, 740, true);
await enter(chitra, 'Chitra', code, 'join');
await chitra.waitForSelector('.code');
await sleep(300);
const lobbyPlayers = await asha.$$eval('.plist li', (els) => els.length);
results.lobbyPlayers = lobbyPlayers;
await shot(asha, 'phone-lobby.png', true);
await asha.click('[data-start]');
await Promise.all([asha, bilal, chitra].map((p) => p.waitForSelector('.board')));

const pages = [asha, bilal, chitra];
let clicks = 0; const seen = {};
let auctionShot = false; let declined = false;
const t0 = Date.now();
while (clicks < 45 && Date.now() - t0 < 70000) {
  let acted = false;
  for (const p of pages) {
    // make one decline happen so an auction is exercised
    if (!declined && await p.$('[data-act=decline]:not([disabled])')) {
      await p.click('[data-act=decline]'); declined = true; acted = true; clicks++; seen.decline = (seen.decline || 0) + 1;
      await sleep(250);
      await shot(p, p.label === 'Bilal' ? 'laptop-auction.png' : 'phone-auction.png');
      auctionShot = true;
      // everyone else bids once, then passes
      for (const o of pages) {
        const bid = await o.$('[data-bid]');
        if (bid) { await bid.click(); await sleep(150); break; }
      }
      continue;
    }
    const a = await step(p, { buyFirst: true });
    if (a) { seen[a] = (seen[a] || 0) + 1; clicks++; acted = true; await sleep(180); }
  }
  if (clicks >= 12 && !results.reconnectOk) {
    // refresh mid-game: the token in localStorage must bring Bilal straight back
    await bilal.reload({ waitUntil: 'domcontentloaded' });
    await bilal.waitForSelector('.board', { timeout: 8000 });
    results.reconnectOk = true;
    clicks++;
  }
  if (!acted) await sleep(200);
}
results.actions = seen;
results.auctionShot = auctionShot;

// Trade: Asha offers Bilal 10 cash for nothing; Bilal accepts.
const cashBefore = await bilal.evaluate(() => document.querySelector('.actions .cash b')?.textContent);
await asha.evaluate(() => document.querySelector('[data-tradeopen]')?.click());
await asha.waitForSelector('#tradeForm');
await asha.evaluate(() => { const sel = document.querySelector('[data-tto]'); const opt = [...sel.options].find((o) => o.textContent === 'Bilal'); sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); });
await sleep(100);
await asha.evaluate(() => { const i = document.querySelector('[data-tc=giveCash]'); i.value = '10'; i.dispatchEvent(new Event('change', { bubbles: true })); });
await shot(asha, 'phone-trade.png', true);
await asha.evaluate(() => document.querySelector('#tradeForm button[type=submit]').click());
await bilal.waitForSelector('[data-trade=acceptTrade]', { timeout: 8000 });
await shot(bilal, 'laptop-trade-offer.png');
await bilal.click('[data-trade=acceptTrade]');
await sleep(400);
const cashAfter = await bilal.evaluate(() => document.querySelector('.actions .cash b')?.textContent);
results.trade = { before: cashBefore, after: cashAfter };

// Square sheet
await bilal.evaluate(() => document.querySelector('.sq[data-sq="39"]').click());
await sleep(150);
await shot(bilal, 'laptop-game.png');
await shot(asha, 'phone-game.png', true);
await shot(chitra, 'phone-360-game.png');

// Chat
await chitra.evaluate(() => document.querySelector('[data-tab=chat]')?.click());
await chitra.waitForSelector('#chatForm input');
await chitra.type('#chatForm input', 'gg, nice move');
await chitra.evaluate(() => document.querySelector('#chatForm button').click());
await sleep(300);
results.chatSeen = await asha.evaluate(() => { document.querySelector('[data-tab=chat]')?.click(); return true; }) && await asha.evaluate(() => document.body.textContent.includes('gg, nice move'));

// ---------- part 2: me vs three computers ----------
const solo = await page('Solo', 1280, 800, false);
await solo.evaluate(() => localStorage.clear());
await solo.reload({ waitUntil: 'domcontentloaded' });
await solo.waitForSelector('#joinForm');
await enter(solo, 'Anant', '', 'create');
await solo.waitForSelector('.code');
for (let k = 0; k < 3; k++) { await solo.click('[data-addbot]'); await sleep(250); }
results.computers = await solo.$$eval('.plist li', (els) => els.filter((e) => e.textContent.includes('computer')).length);
await shot(solo, 'laptop-lobby-computers.png', true);
await solo.click('[data-start]');
await solo.waitForSelector('.board');
let soloClicks = 0;
const t1 = Date.now();
while (soloClicks < 25 && Date.now() - t1 < 60000) {
  const a = await step(solo, { buyFirst: true });
  if (a) { soloClicks++; await sleep(150); } else await sleep(250);
}
results.soloHumanActions = soloClicks;
results.soloComputerLog = await solo.evaluate(() => [...document.querySelectorAll('.log li')].filter((l) => /Byte|Kernel|Cache/.test(l.textContent)).length);
// Typing while computers keep acting must not lose the text.
await solo.evaluate(() => document.querySelector('[data-tab=chat]')?.click());
await solo.waitForSelector('#chatForm input');
await solo.focus('#chatForm input');
await solo.keyboard.type('typing while the computers play', { delay: 90 });
results.chatTextKept = await solo.$eval('#chatForm input', (e) => e.value) === 'typing while the computers play';
await solo.keyboard.press('Enter');
await sleep(300);
results.chatSent = await solo.evaluate(() => document.body.textContent.includes('typing while the computers play'));
await shot(solo, 'laptop-vs-computers.png');

console.log(JSON.stringify({ code, ...results, pageErrors: errors }, null, 1));
await browser.close();
process.exit(errors.length ? 1 : 0);
