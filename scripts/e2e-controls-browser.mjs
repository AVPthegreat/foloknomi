// Headless browser check of the v0.3.2 controls in the lite client: pause and resume, the end-game vote (banner with
// Yes / No), and resign with its confirm dialog. It starts its own server on PORT (default 8788) and stops it.
// Usage: timeout 120 node scripts/e2e-controls-browser.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire('/tmp/faurus-shots/node_modules/');
const puppeteer = require('puppeteer-core');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = Number(process.env.PORT || 8788);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, 'shots/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = {};
const errors = [];
const dialogs = [];

const state = fs.mkdtempSync(path.join(os.tmpdir(), 'folonomy-e2e-ctl-'));
const server = spawn(process.execPath, ['server/index.js'], {
  cwd: ROOT, env: { PATH: process.env.PATH, PORT: String(PORT), HOST: '127.0.0.1', STATE_DIR: state }, stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
server.stdout.on('data', (d) => { log += d; });
server.stderr.on('data', (d) => { log += d; });
for (let i = 0; i < 50 && !log.includes('listening'); i++) await sleep(100);

const browser = await puppeteer.launch({
  executablePath: `${os.homedir()}/.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell`,
  args: ['--no-sandbox'],
});
async function phone(name) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`); });
  p.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  await p.goto(`${BASE}/lite/`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#joinForm');
  return p;
}
const has = (p, text) => p.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 8000 }, text);
const scrollTo = (p, sel) => p.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }));

try {
  const asha = await phone('asha');
  await asha.type('input[name=name]', 'Asha');
  await asha.click('button[value=create]');
  await asha.waitForSelector('main.lobby');
  const code = await asha.evaluate(() => JSON.parse(localStorage.getItem('folonomy:session')).code);
  const bilal = await phone('bilal');
  await bilal.type('input[name=name]', 'Bilal');
  await bilal.type('input[name=code]', code);
  await bilal.click('button[value=join]');
  await asha.waitForSelector('[data-start]:not([disabled])');
  await asha.click('[data-start]');
  await asha.waitForSelector('[data-pause]');

  // Bilal asks for a pause; Asha (host) pauses; both see the banner; moves are frozen; Asha resumes
  await bilal.click('[data-pauserequest]');
  await has(asha, 'Bilal asks to pause the game.');
  await asha.click('.banner [data-pause]');
  await has(bilal, 'saved for 14 days');
  results.pausedBanner = true;
  results.noTimerWhilePaused = await bilal.evaluate(() => !document.querySelector('.center .timer'));
  await scrollTo(bilal, '.banner');
  await bilal.screenshot({ path: `${SHOTS}phone-paused.png` });
  await asha.click('[data-resume]');
  await asha.waitForFunction(() => !document.querySelector('.banner') && document.querySelector('.center .timer'));
  results.resumed = true;

  // Bilal proposes ending; Asha sees Yes / No; she says yes; the game ends (richest wins)
  await bilal.click('[data-vote="propose"]');
  await asha.waitForSelector('[data-vote="yes"]');
  await scrollTo(asha, '.banner');
  await asha.screenshot({ path: `${SHOTS}phone-end-vote.png` });
  await asha.click('[data-vote="yes"]');
  await asha.waitForSelector('[data-rematch]'); // game over (the host gets "New game")
  await has(asha, 'everyone agreed to end the game');
  results.voteEnded = true;

  // New game; Bilal resigns after confirming; Asha wins
  await asha.click('[data-rematch]');
  await asha.waitForSelector('[data-start]:not([disabled])');
  await asha.click('[data-start]');
  await bilal.waitForSelector('[data-resign]');
  await bilal.click('[data-resign]');
  await has(asha, 'Bilal resigned.');
  await has(asha, 'Asha wins');
  results.resignConfirmed = dialogs.some((d) => d.startsWith('Resign? You will be out of the game.'));
  results.resigned = true;
} catch (e) {
  results.failed = e.message;
} finally {
  await browser.close();
  await new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); });
  fs.rmSync(state, { recursive: true, force: true });
}
results.pageErrors = errors;
results.ok = !results.failed && results.pausedBanner && results.noTimerWhilePaused && results.resumed && results.voteEnded && results.resignConfirmed && !errors.length;
console.log(JSON.stringify(results, null, 1));
process.exit(results.ok ? 0 : 1);
