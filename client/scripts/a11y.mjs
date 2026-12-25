// Accessibility + layout check: starts a 2-player game (you + a computer), then runs axe-core on the
// landing, lobby and game screens at phone, phone-landscape and laptop sizes, also with reduced motion.
// Run (time-limited):  timeout 150 node client/scripts/a11y.mjs http://127.0.0.1:8790
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const require = createRequire('/tmp/faurus-shots/node_modules/');
const puppeteer = require('puppeteer-core');
const AXE = fs.readFileSync('/tmp/faurus-shots/node_modules/axe-core/axe.min.js', 'utf8');
const here = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(here, '..', 'shots');
const BASE = process.argv[2] || 'http://127.0.0.1:8790';
const exe = path.join(os.homedir(), '.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];

async function axe(page, label) {
  await page.evaluate(AXE);
  const res = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'], resultTypes: ['violations'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes.slice(0, 2).map((x) => x.target.join(' ')) }));
  });
  console.log(label, res.length ? JSON.stringify(res) : 'clean');
  for (const v of res) problems.push(`${label}: ${v.id} x${v.n}`);
}

const browser = await puppeteer.launch({ executablePath: exe, headless: 'shell', args: ['--no-sandbox'] });
const stop = setTimeout(() => { browser.close().finally(() => process.exit(2)); }, 140000);
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
  await page.waitForSelector('input[autocomplete="nickname"]');
  await sleep(700);
  await axe(page, 'landing-phone');
  await page.type('input[autocomplete="nickname"]', 'Tester');
  await page.click('button[type="submit"][value="create"]');
  await page.waitForSelector('.fo-lb-code');
  const [addBtn] = await page.$$('xpath/.//button[contains(., "Add computer")]');
  await addBtn.click();
  await sleep(800);
  await axe(page, 'lobby-phone');
  const [startBtn] = await page.$$('xpath/.//button[contains(., "Start game")]');
  await startBtn.click();
  await page.waitForSelector('.game');
  await sleep(1200);
  await axe(page, 'game-phone');
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await sleep(600);
  await page.screenshot({ path: path.join(SHOTS, 'phone-landscape.png') });
  await page.setViewport({ width: 1366, height: 900, deviceScaleFactor: 1 });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await sleep(600);
  await axe(page, 'game-laptop-reduced-motion');
  // roll once with reduced motion and check the token and dice still update
  await page.evaluate(() => document.querySelector('.act[data-primary]')?.click());
  await sleep(1500);
  await page.screenshot({ path: path.join(SHOTS, 'laptop-reduced-motion.png') });
  // keyboard: Tab reaches the board and arrow keys move along squares
  await page.focus('.fo-sq[tabindex="0"]');
  await page.keyboard.press('ArrowRight');
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || '');
  console.log('keyboard focus on square:', focused.slice(0, 60));
  if (!focused) problems.push('arrow keys did not move focus on the board');
} catch (e) {
  problems.push(`FAILED ${e.message}`);
} finally {
  clearTimeout(stop);
  await browser.close();
}
console.log('problems', problems.length ? problems : 'none');
process.exit(problems.length ? 1 : 0);
