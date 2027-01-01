// v0.4.4: small raster copies of the heavy official logo files (an SVG with 895 paths or an embedded PNG, big PNGs),
// made in the windowless browser: each file is drawn at its own aspect ratio into a canvas whose longer side is SIZE
// device pixels (sharp on a 2x screen up to SIZE/2 CSS px, larger than any logo box in the game) and saved as WebP.
// The originals stay next to them (sources in manifest.json); official/index.js imports the small copies.
// Usage (from client/): timeout 120 node scripts/optimise-logos.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire('/tmp/faurus-shots/node_modules/');
const puppeteer = require('puppeteer-core');
const DIR = new URL('../src/logos/official/', import.meta.url).pathname;
const OUT = path.join(DIR, 'opt');
const SIZE = 256;
const QUALITY = 0.9;
const FILES = ['flipkart.svg', 'google-cloud.svg', 'groww.svg', 'urban-company.svg', 'infosys.svg', 'zomato.png', 'rapido.png', 'meesho.png'];
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: `${os.homedir()}/.cache/faurus-chrome/chrome-headless-shell-linux-arm64/headless_shell`, args: ['--no-sandbox'] });
const page = await browser.newPage();
const rows = [];
for (const f of FILES) {
  const buf = fs.readFileSync(path.join(DIR, f));
  const mime = f.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
  const url = `data:${mime};base64,${buf.toString('base64')}`;
  const out = await page.evaluate(async (src, size, q) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    let w = img.naturalWidth; let h = img.naturalHeight;
    const k = size / Math.max(w, h);
    w = Math.round(w * k); h = Math.round(h * k);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, w, h);
    return { w, h, data: c.toDataURL('image/webp', q) };
  }, url, SIZE, QUALITY);
  const webp = Buffer.from(out.data.split(',')[1], 'base64');
  const name = f.replace(/\.(svg|png)$/, '.webp');
  fs.writeFileSync(path.join(OUT, name), webp);
  rows.push({ file: f, before: buf.length, after: webp.length, px: `${out.w}x${out.h}` });
}
await browser.close();
console.table(rows);
console.log('total before', rows.reduce((n, r) => n + r.before, 0), 'after', rows.reduce((n, r) => n + r.after, 0));
