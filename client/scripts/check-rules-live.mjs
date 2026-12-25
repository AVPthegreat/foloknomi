// v6.1 browser check: the page loads the server's /shared/engine.js (html[data-rules="server"]) and the Faurus
// square sheet shows the lift cost the server charges (mortgage value + 10% in integer maths: 200 -> 220).
// Run (time-limited):  timeout 90 node client/scripts/check-rules-live.mjs http://127.0.0.1:8790
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';

const require = createRequire('/tmp/faurus-shots/node_modules/');
const puppeteer = require('puppeteer-core');
const BASE = process.argv[2] || 'http://127.0.0.1:8790';
const exe = path.join(os.homedir(), '.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const out = {};
const browser = await puppeteer.launch({ executablePath: exe, headless: 'shell', args: ['--no-sandbox'] });
const stop = setTimeout(() => { console.log('hard stop'); browser.close().finally(() => process.exit(2)); }, 80000);
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
  out.rules = await page.evaluate(() => document.documentElement.dataset.rules);
  await page.type('input[autocomplete="nickname"]', 'Anant');
  await page.click('button[type="submit"][value="create"]');
  await page.waitForSelector('.fo-lb-code');
  for (let k = 0; k < 2; k++) { await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Add computer/i.test(b.textContent))?.click()); await sleep(600); }
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Start game/i.test(b.textContent))?.click());
  await page.waitForSelector('.game');
  await sleep(800);
  const labels = await page.evaluate(() => [...document.querySelectorAll('.fo-sq')].map((e) => e.getAttribute('aria-label') || ''));
  const i = labels.findIndex((t) => /^Faurus/.test(t));
  await page.evaluate((i) => document.querySelectorAll('.fo-sq')[i]?.click(), i);
  await page.waitForFunction(() => !!document.querySelector('dialog[open] .sq-sheet'), { timeout: 8000 });
  out.facts = await page.evaluate(() => [...document.querySelectorAll('dialog[open] .sq-sheet dt, dialog[open] .sq-sheet th, dialog[open] .sq-sheet td, dialog[open] .sq-sheet dd')]
    .map((e) => e.textContent.trim()).join(' | ').match(/Mortgage value[^|]*\|[^|]*\|[^|]*Lift the mortgage[^|]*\|[^|]*/)?.[0] || null);
  out.sheetText = out.facts ? undefined : await page.$eval('dialog[open] .sq-sheet', (e) => e.innerText.slice(0, 600));
} catch (e) {
  errors.push(`script: ${e.message}`);
} finally {
  clearTimeout(stop);
  await browser.close();
}
out.ok = out.rules === 'server' && /Lift the mortgage\s*\|\s*₹220/.test(out.facts || '');
console.log(JSON.stringify(out, null, 1));
console.log('errors', errors.length ? errors : 'none');
process.exitCode = out.ok && !errors.length ? 0 : 1;
