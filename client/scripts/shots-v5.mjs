// v5 screenshots, phone (390x844) and laptop (1440x900): home, lobby, mid-game, the buy moment, an auction,
// profile and leaderboard (the last two with a fake Accounts API, see mock-accounts.mjs). Into client/shots/v5-*.png.
// Run (time-limited):  timeout 280 node client/scripts/shots-v5.mjs http://127.0.0.1:8790
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const require = createRequire('/tmp/faurus-shots/node_modules/');
const puppeteer = require('puppeteer-core');
const here = path.dirname(fileURLToPath(import.meta.url));
const { mockAccounts } = await import(path.join(here, 'mock-accounts.mjs'));
const SHOTS = process.env.SHOTS_DIR || path.join(here, '..', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const BASE = process.argv[2] || 'http://127.0.0.1:8790';
const exe = path.join(os.homedir(), '.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const got = new Set();
const shot = async (page, name) => { await page.screenshot({ path: path.join(SHOTS, `v5-${name}.png`) }); got.add(name); console.log('shot', name); };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const LAPTOP = { width: 1440, height: 900, deviceScaleFactor: 1 };

const browser = await puppeteer.launch({ executablePath: exe, headless: 'shell', args: ['--no-sandbox'] });
const stop = setTimeout(() => { console.log('hard stop'); browser.close().finally(() => process.exit(2)); }, 270000);
try {
  const host = await (await browser.createBrowserContext()).newPage();
  const guest = await (await browser.createBrowserContext()).newPage();
  for (const [p, n] of [[host, 'phone'], [guest, 'laptop']]) {
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`${n}: ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`));
  }
  await host.setViewport(PHONE);
  await guest.setViewport(LAPTOP);

  // home
  for (const [p, tag] of [[host, 'phone'], [guest, 'laptop']]) {
    await p.goto(BASE + '/', { waitUntil: 'networkidle0' });
    await p.waitForSelector('input[autocomplete="nickname"]');
    await sleep(400);
    await shot(p, `${tag}-home`);
  }
  await host.type('input[autocomplete="nickname"]', 'Anant');
  await host.click('button[type="submit"][value="create"]');
  await host.waitForSelector('.fo-lb-code');
  const code = (await host.$eval('.fo-lb-code .fo-lb-sr', (e) => e.textContent)).replace(/\s/g, '');
  await guest.goto(`${BASE}/r/${code}`, { waitUntil: 'networkidle0' });
  await guest.waitForSelector('input[autocomplete="nickname"]');
  await guest.type('input[autocomplete="nickname"]', 'Riya');
  await guest.click('button[type="submit"][value="join"]');
  await guest.waitForSelector('.fo-lb-code');
  const [addBtn] = await host.$$('xpath/.//button[contains(., "Add computer")]');
  await addBtn.click();
  await sleep(1000);
  await shot(host, 'phone-lobby');
  await shot(guest, 'laptop-lobby');
  const [startBtn] = await host.$$('xpath/.//button[contains(., "Start game")]');
  await startBtn.click();
  await host.waitForSelector('.game');
  await guest.waitForSelector('.game');
  await sleep(900);

  // Play: the phone skips its first company so an auction starts; everyone else buys. Watch for the moments.
  let declined = false;
  let dropped = false;
  const step = (page, mayDecline) => page.evaluate((mayDecline) => {
    const dlg = document.querySelector('.fo-dlg-layer');
    if (dlg) {
      const btns = [...dlg.querySelectorAll('button')].filter((b) => !b.disabled && !b.getAttribute('aria-disabled'));
      const pay = btns.find((b) => /^\s*pay/i.test(b.textContent));
      if (/owe/i.test(dlg.textContent)) {
        const raise = btns.find((b) => /^\s*(sell|mortgage)/i.test(b.textContent));
        const bk = btns.find((b) => /bankrupt/i.test(b.textContent));
        (pay || raise || bk)?.click(); return 'debt';
      }
      return null; // auction dialogs are handled by the loop
    }
    const card = document.querySelector('.fo-card-btn');
    if (card) { card.click(); return 'card'; }
    const prim = document.querySelector('.act[data-primary]:not([aria-disabled])');
    if (prim && prim.dataset.key === 'buy' && mayDecline) { document.querySelector('.act[data-key="decline"]').click(); return 'decline'; }
    if (prim && !document.querySelector('.auction')) { prim.click(); return prim.dataset.key; }
    return null;
  }, mayDecline);
  const watch = async (ms) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      for (const [p, tag] of [[host, 'phone'], [guest, 'laptop']]) {
        if (!got.has(`${tag}-buy-moment`) && await p.$('.buy-moment')) { await sleep(450); await shot(p, `${tag}-buy-moment`); }
        if (!got.has(`${tag}-auction`) && await p.$('.fo-dlg-layer')) {
          if (await p.evaluate(() => /auction|bid/i.test(document.querySelector('.fo-dlg-layer').textContent))) { await sleep(500); await shot(p, `${tag}-auction`); }
        }
      }
      await sleep(120);
    }
  };
  let turns = 0;
  let idle = 0;
  while (idle < 80 && turns < 40) {
    let did = false;
    for (const [p, tag] of [[host, 'phone'], [guest, 'laptop']]) {
      const r = await step(p, tag === 'phone' && !declined);
      if (!r) continue;
      did = true;
      if (r === 'decline') declined = true;
      if (r === 'roll') turns += 1;
      await watch(r === 'roll' ? 1400 : 600);
    }
    // in an auction, both humans drop out once photographed (the computer may win)
    if (got.has('phone-auction') && got.has('laptop-auction') && !dropped) {
      dropped = true;
      for (const p of [host, guest]) {
        await p.evaluate(() => {
          const dlg = document.querySelector('.fo-dlg-layer');
          const drop = dlg && [...dlg.querySelectorAll('button')].find((b) => /drop out/i.test(b.textContent) && !b.disabled);
          if (drop) { drop.click(); return; }
          const pass = [...document.querySelectorAll('.act')].find((b) => b.textContent.includes('Drop out') && !b.getAttribute('aria-disabled'));
          if (pass) pass.click();
        });
      }
    }
    if (turns >= 9 && !got.has('phone-midgame')) {
      await watch(2600); // let headlines settle
      await shot(host, 'phone-midgame');
      await shot(guest, 'laptop-midgame');
    }
    const done = ['phone-buy-moment', 'laptop-buy-moment', 'phone-auction', 'laptop-auction', 'phone-midgame'].every((k) => got.has(k));
    if (done) break;
    if (!did) { idle += 1; await watch(500); } else idle = 0;
  }

  // profile and leaderboard with a fake Accounts API (signed in)
  const acct = await (await browser.createBrowserContext()).newPage();
  acct.on('pageerror', (e) => errors.push(`acct: ${e.message}`));
  await mockAccounts(acct);
  for (const [vp, tag] of [[PHONE, 'phone'], [LAPTOP, 'laptop']]) {
    await acct.setViewport(vp);
    for (const [url, name, sel] of [['/u/u_demo1', 'profile', '.table'], ['/leaderboard', 'leaderboard', '.table']]) {
      await acct.goto(BASE + url, { waitUntil: 'networkidle0' });
      await acct.waitForSelector(sel);
      await sleep(300);
      await shot(acct, `${tag}-${name}`);
    }
  }
  await acct.setViewport(LAPTOP);
  await acct.goto(BASE + '/rules', { waitUntil: 'networkidle0' });
  await sleep(300);
  await shot(acct, 'laptop-rules');
} catch (e) {
  console.log('FAILED', e.message);
  errors.push(e.message);
} finally {
  clearTimeout(stop);
  await browser.close();
}
const want = ['home', 'lobby', 'midgame', 'buy-moment', 'auction', 'profile'].flatMap((k) => [`phone-${k}`, `laptop-${k}`]);
const missing = want.filter((k) => !got.has(k));
console.log('missing', missing.length ? missing : 'none');
console.log('errors', errors.length ? errors.slice(0, 10) : 'none');
process.exit(errors.length || missing.length ? 1 : 0);
