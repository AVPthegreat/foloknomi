// v0.4 check + screenshots: lobby starting cash (theme options, Recommended), the opening turn order banner and log pill,
// logo-only squares, logo tiles under each player, round pills in events and chat, the rules panel (desk + phone).
// Run (time-limited):  timeout 200 node client/scripts/shots-v04.mjs http://127.0.0.1:8811   (SHOTS_DIR=... to choose where)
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
const BASE = process.argv[2] || 'http://127.0.0.1:8811';
const exe = path.join(os.homedir(), '.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const checks = {};
const AXE_PATH = '/tmp/faurus-shots/node_modules/axe-core/axe.min.js';
const AXE = fs.existsSync(AXE_PATH) ? fs.readFileSync(AXE_PATH, 'utf8') : null;
async function axe(page, label) {
  if (!AXE) return;
  await page.evaluate(AXE);
  const res = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'], resultTypes: ['violations'] });
    return r.violations.map((v) => `${v.id} x${v.nodes.length} ${v.nodes.slice(0, 2).map((x) => x.target.join(' ')).join(' | ')}`);
  });
  checks[`axe-${label}`] = res.length ? res : 'clean';
}
const shot = async (page, name, full = false) => { await page.screenshot({ path: path.join(SHOTS, `v04-${name}.png`), fullPage: full }); console.log('shot', name); };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const LAPTOP = { width: 1440, height: 900, deviceScaleFactor: 1 };
const clickText = (page, sel, re) => page.evaluate((sel, src) => {
  const re = new RegExp(src, 'i');
  const b = [...document.querySelectorAll(sel)].find((x) => re.test(x.textContent) && !x.disabled && !x.getAttribute('aria-disabled'));
  if (b) b.click();
  return !!b;
}, sel, re.source);

const browser = await puppeteer.launch({ executablePath: exe, headless: 'shell', args: ['--no-sandbox'] });
const stop = setTimeout(() => { console.log('hard stop'); browser.close().finally(() => process.exit(2)); }, 190000);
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
  await guest.goto(BASE + '/', { waitUntil: 'networkidle0' });
  checks.homeStarts = await guest.evaluate(() => (document.body.innerText.match(/Everyone starts with [^.]+/) || [''])[0]);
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
  await sleep(900);
  checks.cashOptions = await host.$$eval('.fo-lb-set:first-of-type .fo-lb-seg-opt', (els) => els.map((e) => e.textContent.trim()));
  // pick the recommended start
  await host.evaluate(() => { const o = [...document.querySelectorAll('.fo-lb-seg-opt')].find((x) => /Recommended/.test(x.textContent)); o?.querySelector('input')?.click(); });
  await sleep(500);
  await host.evaluate(() => document.querySelector('.fo-lb-rules')?.scrollIntoView({ block: 'center' }));
  await shot(host, 'phone-lobby-cash');
  await axe(host, 'lobby-phone');
  await clickText(host, 'button', /Start game/);
  await host.waitForSelector('.game');
  await guest.waitForSelector('.game');
  await sleep(1200);
  checks.orderBanner = await guest.evaluate(() => document.querySelector('.order-banner')?.innerText.replace(/\s+/g, ' ') || null);
  checks.orderLog = await guest.evaluate(() => document.querySelector('.log li[data-kind="order"]')?.innerText.replace(/\s+/g, ' ') || null);
  checks.squareNames = await guest.$$eval('.fo-sq[data-brand] .fo-sq-name', (e) => e.length);
  checks.brandSquares = await guest.$$eval('.fo-sq[data-brand]', (e) => e.length);
  checks.monograms = await guest.$$eval('.fo-sq[data-brand] .brand-logo[data-kind="mono"]', (e) => e.map((x) => x.closest('.fo-sq').title));
  checks.rulesRows = await guest.$$eval('.desk-rules .rules-panel-list li', (e) => e.length);
  checks.groupColours = await guest.$$eval('.fo-sq[data-kind="property"]', (els) => [...new Set(els.map((e) => e.style.getPropertyValue('--band')))]);
  await shot(guest, 'laptop-start');
  await shot(host, 'phone-start');

  // play some turns: everyone buys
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
  for (let k = 0; k < 160 && turns < 14; k++) {
    let did = false;
    for (const p of [host, guest]) { const r = await step(p); if (r) { did = true; if (r === 'roll') turns += 1; await sleep(r === 'roll' ? 1100 : 400); } }
    if (!did) await sleep(350);
  }
  // a chat line from each side
  for (const [p, t] of [[guest, 'Nice buy!'], [host, 'Thanks, your turn']]) {
    await p.evaluate(() => { const b = [...document.querySelectorAll('[role="tab"]')].find((x) => /^Chat/.test(x.textContent) || /All events/.test(x.textContent)); b?.click(); });
    await sleep(200);
    await p.evaluate(() => { const b = [...document.querySelectorAll('[role="tab"]')].find((x) => /^Chat/.test(x.textContent)); b?.click(); });
    await sleep(200);
    const input = await p.$('.chat-form input');
    if (input) { await input.type(t); await p.keyboard.press('Enter'); }
    await sleep(400);
  }
  await sleep(1500);
  checks.tiles = await guest.$$eval('.fo-tile', (e) => e.length);
  checks.oldChips = await guest.$$eval('.fo-chip', (e) => e.length);
  await shot(guest, 'laptop-midgame');
  await axe(guest, 'game-laptop');
  // phone: board + players tab, events tab, rules folded then opened
  await host.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((x) => /^Players/.test(x.textContent))?.click());
  await sleep(400);
  await shot(host, 'phone-players');
  await host.evaluate(() => document.querySelector('.side-scroll')?.scrollIntoView());
  await shot(host, 'phone-players-full', true);
  await host.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((x) => /^All events/.test(x.textContent))?.click());
  await sleep(300);
  await host.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((x) => /^Events/.test(x.textContent))?.click());
  await sleep(300);
  await shot(host, 'phone-events-full', true);
  await host.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((x) => /^Chat/.test(x.textContent))?.click());
  await sleep(300);
  await shot(host, 'phone-chat-full', true);
  await host.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((x) => /^Actions/.test(x.textContent))?.click());
  await sleep(300);
  await host.evaluate(() => { const d = document.querySelector('.rules-panel-phone'); if (d) { d.open = true; d.scrollIntoView(); } });
  await sleep(300);
  checks.phoneRulesRows = await host.$$eval('.rules-panel-phone .rules-panel-list li', (e) => e.length);
  await shot(host, 'phone-rules-full', true);
  await axe(host, 'game-phone');
  // laptop chat tab
  await guest.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((x) => /^Chat/.test(x.textContent))?.click());
  await sleep(300);
  await shot(guest, 'laptop-chat');
} catch (e) {
  errors.push(`script: ${e.message}`);
} finally {
  clearTimeout(stop);
  console.log(JSON.stringify({ checks, errors }, null, 1));
  await browser.close();
}
