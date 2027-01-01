// v0.4.1 check + screenshots: the left side as cards (My money open, History and Chat folded, a chat badge), no rules list,
// square rules in a popup (Pivot, Server Room, Café, a utility, a company), "How to play", brand-coloured marks, emerald
// green, starting cash 15,000. Laptop and phone, light and dark, a short game against computers, page errors counted.
// Run (time-limited):  timeout 200 node client/scripts/shots-v041.mjs http://127.0.0.1:8816   (SHOTS_DIR=... to choose where)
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
const BASE = process.argv[2] || 'http://127.0.0.1:8816';
const exe = path.join(os.homedir(), '.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const checks = {};
const shot = async (page, name) => { await page.screenshot({ path: path.join(SHOTS, `v041-${name}.png`) }); console.log('shot', name); };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const LAPTOP = { width: 1440, height: 900, deviceScaleFactor: 1 };
const clickText = (page, sel, re) => page.evaluate((s, src) => {
  const rx = new RegExp(src, 'i');
  const b = [...document.querySelectorAll(s)].find((x) => rx.test(x.textContent) && !x.disabled && !x.getAttribute('aria-disabled'));
  if (b) b.click();
  return !!b;
}, sel, re.source);
const mode = (page, m) => page.evaluate((v) => { document.documentElement.dataset.mode = v; }, m);
const openSquare = async (page, i) => { await page.evaluate((k) => document.querySelectorAll('.fo-sq')[k]?.click(), i); await sleep(450); };
const closeModal = async (page) => { await page.keyboard.press('Escape'); await sleep(300); };
const folds = (page, scope) => page.evaluate((sc) => [...document.querySelectorAll(`${sc} .fold`)].map((f) => `${f.querySelector('.fold-title').textContent}:${f.querySelector('.fold-btn').getAttribute('aria-expanded')}`), scope);

const browser = await puppeteer.launch({ executablePath: exe, headless: 'shell', args: ['--no-sandbox'] });
const stop = setTimeout(() => { console.log('hard stop'); browser.close().finally(() => process.exit(2)); }, 190000);
try {
  const lap = await (await browser.createBrowserContext()).newPage();
  const phone = await (await browser.createBrowserContext()).newPage();
  for (const [p, n] of [[lap, 'laptop'], [phone, 'phone']]) {
    p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${n}: ${m.text()}`); });
    p.on('dialog', (d) => d.accept());
  }
  await lap.setViewport(LAPTOP);
  await phone.setViewport(PHONE);
  await lap.goto(BASE + '/', { waitUntil: 'networkidle0' });
  checks.homeStarts = await lap.evaluate(() => (document.body.innerText.match(/starts? with [^.\n]+/i) || [''])[0]);
  await lap.waitForSelector('input[autocomplete="nickname"]');
  await lap.type('input[autocomplete="nickname"]', 'Anant');
  await lap.click('button[type="submit"][value="create"]');
  await lap.waitForSelector('.fo-lb-code');
  const code = (await lap.$eval('.fo-lb-code .fo-lb-sr', (e) => e.textContent)).replace(/\s/g, '');
  await phone.goto(`${BASE}/r/${code}`, { waitUntil: 'networkidle0' });
  await phone.waitForSelector('input[autocomplete="nickname"]');
  await phone.type('input[autocomplete="nickname"]', 'Riya');
  await phone.click('button[type="submit"][value="join"]');
  await phone.waitForSelector('.fo-lb-code');
  await clickText(lap, 'button', /Add computer/);
  await sleep(500);
  await clickText(lap, 'button', /Add computer/);
  await sleep(900);
  checks.cashOptions = await lap.$$eval('.fo-lb-seg-opt', (els) => els.slice(0, 4).map((e) => `${e.textContent.replace(/\s+/g, ' ').trim()}${e.querySelector('input')?.checked ? ' [picked]' : ''}`));
  await lap.evaluate(() => document.querySelector('.fo-lb-seg-opt')?.scrollIntoView({ block: 'center' }));
  await shot(lap, 'laptop-lobby-light');
  await shot(phone, 'phone-lobby-light');
  await clickText(lap, 'button', /Start game/);
  await lap.waitForSelector('.game');
  await phone.waitForSelector('.game');
  await sleep(1500);
  checks.startCash = await lap.evaluate(() => document.querySelector('.turn-money')?.textContent);
  checks.groupColours = await lap.evaluate(() => [...new Set([...document.querySelectorAll('.fo-sq[data-kind="property"]')].map((e) => e.style.getPropertyValue('--band')))]);
  checks.leftFolds = await folds(lap, '.desk-left');
  checks.rulesListGone = await lap.evaluate(() => !document.querySelector('.desk-left .rules-panel-list') && !/Square rules/.test(document.querySelector('.desk-left').innerText));
  checks.howToPlayLink = await lap.evaluate(() => !!document.querySelector('.desk-left .howto-btn'));
  checks.logoInkCount = await lap.evaluate(() => new Set([...document.querySelectorAll('.fo-sq .brand-logo')].map((e) => getComputedStyle(e).color)).size);

  // a short game: roll, buy, end turn, cards, dialogs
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
    const buy = document.querySelector('.sale-buy:not([aria-disabled])');
    if (buy) { buy.click(); return 'buy'; }
    const dice = document.querySelector('.dice-btn');
    if (dice) { dice.click(); return 'roll'; }
    const prim = document.querySelector('.act[data-primary]:not([aria-disabled])');
    if (prim) { prim.click(); return prim.dataset.key || 'act'; }
    return null;
  });
  let rolls = 0;
  for (let k = 0; k < 200 && rolls < 12; k++) {
    let did = false;
    for (const p of [lap, phone]) { const r = await step(p); if (r) { did = true; if (r === 'roll') rolls += 1; await sleep(r === 'roll' ? 1300 : 450); } }
    if (!did) await sleep(400);
  }
  checks.rolls = rolls;
  // phone History tab: the same cards; then a chat line from the phone gives the laptop's folded Chat a badge
  await phone.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((x) => /^History/.test(x.textContent))?.click());
  await sleep(300);
  checks.phoneFolds = await folds(phone, '.pane');
  await mode(phone, 'light');
  await shot(phone, 'phone-light-history');
  await mode(phone, 'dark');
  await shot(phone, 'phone-dark-history');
  await phone.evaluate(() => [...document.querySelectorAll('.pane .fold-btn')].find((b) => /Chat/.test(b.textContent))?.click());
  await sleep(300);
  const input = await phone.$('.chat-form input');
  if (input) { await input.type('Nice buy!'); await phone.keyboard.press('Enter'); }
  await sleep(1500);
  checks.chatBadge = await lap.evaluate(() => document.querySelector('.desk-left .fold-chat .badge')?.textContent || null);
  await mode(lap, 'light');
  await shot(lap, 'laptop-light-midgame');
  await mode(lap, 'dark');
  await shot(lap, 'laptop-dark-midgame');
  // the rules popups
  for (const [i, name] of [[2, 'pivot'], [10, 'server-room'], [20, 'cafe'], [12, 'utility']]) {
    await openSquare(lap, i);
    if (i === 2) checks.popupPivot = await lap.evaluate(() => document.querySelector('.rule-card')?.innerText.replace(/\s+/g, ' ').slice(0, 170) || null);
    if (i === 2 || i === 20) { await mode(lap, 'light'); await shot(lap, `laptop-light-popup-${name}`); await mode(lap, 'dark'); }
    if (i !== 2) await shot(lap, `laptop-dark-popup-${name}`);
    await closeModal(lap);
  }
  await openSquare(lap, 1);
  checks.popupCompany = await lap.evaluate(() => !!document.querySelector('.sq-table') && /Own 3 companies/.test(document.querySelector('.rule-card')?.innerText || ''));
  await shot(lap, 'laptop-dark-popup-company');
  await mode(lap, 'light');
  await shot(lap, 'laptop-light-popup-company');
  await closeModal(lap);
  await lap.evaluate(() => document.querySelector('.desk-left .howto-btn')?.click());
  await sleep(450);
  checks.howToRows = await lap.$$eval('.how-list .rule-card', (e) => e.length);
  await shot(lap, 'laptop-light-howtoplay');
  await closeModal(lap);
  // phone: board and popups, light and dark
  await phone.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((x) => /^Actions/.test(x.textContent))?.click());
  await sleep(300);
  await mode(phone, 'light');
  await shot(phone, 'phone-light-board');
  await mode(phone, 'dark');
  await shot(phone, 'phone-dark-board');
  await openSquare(phone, 30);
  await shot(phone, 'phone-dark-popup-outage');
  await closeModal(phone);
  await openSquare(phone, 7);
  await mode(phone, 'light');
  await shot(phone, 'phone-light-popup-funding');
  await closeModal(phone);
} catch (e) {
  errors.push(`script: ${e.message}`);
} finally {
  clearTimeout(stop);
  console.log(JSON.stringify({ checks, errors }, null, 1));
  await browser.close();
}
