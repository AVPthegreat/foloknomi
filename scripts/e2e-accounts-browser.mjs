// Headless browser check of accounts through the lite client, with a fake Google key set (no real Google):
// a phone that is not signed in cannot take a seat; two friends sign in; a third device signed in as one of
// them rejoins the SAME seat after the game started; the finished game shows up in the profile.
// It starts its own server on PORT (default 8788) and stops it at the end.
// Usage: timeout 200 node scripts/e2e-accounts-browser.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { signJwt, makeKey, claimsFor, CLIENT_ID } from '../test/jwt-helpers.js';

const require = createRequire('/tmp/faurus-shots/node_modules/');
const puppeteer = require('puppeteer-core');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = Number(process.env.PORT || 8788);
const BASE = `http://localhost:${PORT}`; // localhost: the browser accepts the Secure cookie over plain http here
const SHOTS = path.join(ROOT, 'shots/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = {};
const errors = [];

const key = makeKey('e2e-k1');
const jwks = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'max-age=600' });
  res.end(JSON.stringify({ keys: [key.jwk] }));
});
await new Promise((r) => jwks.listen(0, '127.0.0.1', r)); // any free port
const JWKS_PORT = jwks.address().port;
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'folonomy-e2e-acc-'));
const server = spawn(process.execPath, ['server/index.js'], {
  cwd: ROOT,
  env: { PATH: process.env.PATH, PORT: String(PORT), HOST: '127.0.0.1', STATE_DIR: state, GOOGLE_CLIENT_ID: CLIENT_ID, FOLONOMY_TEST_JWKS_URL: `http://127.0.0.1:${JWKS_PORT}/certs` },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
server.stdout.on('data', (d) => { log += d; });
server.stderr.on('data', (d) => { log += d; });
for (let i = 0; i < 50 && !log.includes('listening'); i++) await sleep(100);

const browser = await puppeteer.launch({
  executablePath: `${os.homedir()}/.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell`,
  args: ['--no-sandbox'],
});
async function phone(name, w = 360, h = 780, mobile = true) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
  // Google's script cannot work for a test client id offline; keep it out so the run is deterministic.
  await p.setRequestInterception(true);
  // A stand-in for Google's script: the same API surface, a plain button (the real one needs Google and a registered origin).
  const gis = "window.google={accounts:{id:{initialize(){},disableAutoSelect(){},renderButton(el){el.innerHTML='<button type=button>Sign in with Google</button>';}}}};";
  p.on('request', (r) => (r.url().startsWith('https://accounts.google.com/') ? r.respond({ status: 200, contentType: 'text/javascript', body: gis }) : r.continue()));
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`); });
  await p.goto(`${BASE}/lite/`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#joinForm');
  return p;
}
// What the GIS callback does in the page, with a test-signed ID token.
async function signIn(p, sub, name) {
  const credential = signJwt(claimsFor(Date.now(), {}, sub, name), key);
  const status = await p.evaluate(async (c) => (await fetch('/api/auth/google', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: c }) })).status, credential);
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.querySelector('#acct')?.textContent.includes('Signed in as'));
  return status;
}
const text = (p) => p.evaluate(() => document.body.innerText);
const session = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('folonomy:session') || 'null'));

try {
  // 1. Not signed in: the seat is refused with a clear message; watching is allowed.
  const anon = await phone('anon');
  await anon.waitForFunction(() => document.querySelector('#acct') && !document.querySelector('#acct').hidden);
  await anon.waitForFunction(() => document.querySelector('#gisBtn button'));
  results.signInButton = true;
  await anon.type('input[name=name]', 'Mallory');
  await anon.click('button[value=create]');
  await anon.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Sign in with Google'));
  results.anonRefused = true;
  await anon.screenshot({ path: `${SHOTS}phone-signin.png` });

  // 2. Asha signs in on her phone and creates a room: her seat uses her display name.
  const asha = await phone('asha');
  results.ashaSignIn = await signIn(asha, 'g-asha', 'Asha Rao');
  results.playingAs = (await text(asha)).includes('Playing as Asha Rao');
  await asha.screenshot({ path: `${SHOTS}phone-signed-in.png` });
  await asha.click('button[value=create]');
  await asha.waitForSelector('main.lobby');
  const code = (await session(asha)).code;

  // 3. Bilal signs in and joins; the anonymous phone watches.
  const bilal = await phone('bilal');
  results.bilalSignIn = await signIn(bilal, 'g-bilal', 'Bilal Khan');
  await bilal.type('input[name=code]', code);
  await bilal.click('button[value=join]');
  await bilal.waitForSelector('main.lobby');
  await anon.reload({ waitUntil: 'domcontentloaded' });
  await anon.waitForSelector('#joinForm');
  await anon.$eval('input[name=name]', (e) => { e.value = ''; });
  await anon.type('input[name=name]', 'Watcher');
  await anon.type('input[name=code]', code);
  await anon.click('button[value=watch]');
  await asha.waitForFunction(() => document.body.innerText.includes('Bilal Khan') && document.body.innerText.includes('Watcher'));
  results.lobbyNames = true;
  const laptop = await phone('asha-laptop', 1440, 900, false);
  // the laptop is another device of Asha's: sign in there too and rejoin from the list
  await signIn(laptop, 'g-asha', 'Asha Rao');
  await laptop.waitForSelector('[data-rejoin]');
  await laptop.click('[data-rejoin]');
  await laptop.waitForSelector('main.lobby');
  results.laptopSameSeat = (await session(laptop)).token === (await session(asha)).token;
  await laptop.screenshot({ path: `${SHOTS}laptop-account-lobby.png` });

  // 4. Start; Bilal's "new phone" signs in and joins with the code: the same seat, not a spectator.
  await asha.click('[data-start]');
  await asha.waitForSelector('.board, .game, main.game', { timeout: 8000 }).catch(() => {});
  await sleep(500);
  const bilal2 = await phone('bilal-new-phone');
  await signIn(bilal2, 'g-bilal', 'Bilal Khan');
  await bilal2.type('input[name=code]', code);
  await bilal2.click('button[value=join]');
  await bilal2.waitForFunction(() => !document.querySelector('#joinForm'));
  results.newPhoneSameSeat = (await session(bilal2)).token === (await session(bilal)).token;

  // 5. The host ends the game; it is in both profiles once.
  asha.on('dialog', (d) => d.accept());
  await asha.waitForSelector('[data-endgame]');
  await asha.click('[data-endgame]');
  await asha.waitForFunction(() => /wins/i.test(document.body.innerText));
  await sleep(300);
  const me = await asha.evaluate(async () => (await fetch('/api/me')).json());
  const prof = await asha.evaluate(async (id) => (await fetch(`/api/profile/${id}`)).json(), me.user.id);
  results.profile = prof.stats;
  results.leaderboard = (await asha.evaluate(async () => (await fetch('/api/leaderboard')).json())).wins.map((r) => `${r.displayName}:${r.wins}`);
  await asha.screenshot({ path: `${SHOTS}phone-account-game-over.png` });
} catch (e) {
  results.failed = e.message;
} finally {
  await browser.close();
  await new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); });
  jwks.close();
  fs.rmSync(state, { recursive: true, force: true });
}
results.pageErrors = errors.filter((e) => !/Failed to load resource/.test(e));
results.logClean = !/@example\.test/.test(log);
results.ok = !results.failed && results.anonRefused && results.ashaSignIn === 200 && results.playingAs && results.lobbyNames
  && results.laptopSameSeat && results.newPhoneSameSeat && results.profile?.games === 1 && !results.pageErrors.length && results.logClean;
console.log(JSON.stringify(results, null, 1));
process.exit(results.ok ? 0 : 1);
