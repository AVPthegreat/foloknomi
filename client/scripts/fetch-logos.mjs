// Build-time only: fetch each company's small site icon ONCE into client/public/logos/ and write
// client/src/logos.json (name slug -> file). The game never hotlinks: the icons ship with the build.
// A square without a logo shows a monogram tile instead. Re-run by hand when the theme changes:
//   timeout 120 node client/scripts/fetch-logos.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '..', 'public', 'logos');
const MANIFEST = path.join(here, '..', 'src', 'logos.json');
fs.mkdirSync(OUT, { recursive: true });

// Square name -> the company's own site. Generic squares (Power Grid, Fiber Net, taxes, cards) have none.
const SITES = {
  Dunzo: 'dunzo.com', Rapido: 'rapido.bike', 'AWS Cloud Region': 'aws.amazon.com', Meesho: 'meesho.com', Groww: 'groww.in',
  Zepto: 'zeptonow.com', 'Urban Company': 'urbancompany.com', CRED: 'cred.club', Nykaa: 'nykaa.com', 'Azure Data Centre': 'azure.microsoft.com',
  Swiggy: 'swiggy.com', Zomato: 'zomato.com', Ola: 'olacabs.com', Razorpay: 'razorpay.com', PhonePe: 'phonepe.com', Flipkart: 'flipkart.com',
  'Google Cloud Zone': 'cloud.google.com', Wipro: 'wipro.com', Infosys: 'infosys.com', TCS: 'tcs.com', Meta: 'meta.com', Amazon: 'amazon.com',
  Microsoft: 'microsoft.com', 'Cloudflare Edge': 'cloudflare.com', Google: 'google.com', Apple: 'apple.com',
  Zerodha: 'zerodha.com', Paytm: 'paytm.com', Jio: 'jio.com', Netflix: 'netflix.com', Nvidia: 'nvidia.com', Cloudflare: 'cloudflare.com',
  Akamai: 'akamai.com', DigitalOcean: 'digitalocean.com', 'Oracle Cloud': 'oracle.com',
};
export const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const UA = 'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
async function get(url, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': UA, accept: '*/*' } });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return { buf, type: res.headers.get('content-type') || '', url: res.url };
  } catch { return null; } finally { clearTimeout(t); }
}

function kind(buf, type) {
  if (buf.length < 100 || buf.length > 300_000) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'ico';
  const head = buf.subarray(0, 300).toString('utf8').trim().toLowerCase();
  if ((type.includes('svg') || head.startsWith('<svg') || head.startsWith('<?xml')) && head.includes('<svg')) {
    const text = buf.toString('utf8');
    if (/<script|on\w+\s*=|javascript:|<foreignobject/i.test(text)) return null; // keep only plain drawings
    return 'svg';
  }
  return null; // jpg/webp/gif are skipped: the game server does not serve those types
}

function iconLinks(html, base) {
  const out = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (/rel\s*=\s*["']([^"']+)["']/i.exec(tag) || [])[1] || '';
    if (!/icon/i.test(rel)) continue;
    const href = (/href\s*=\s*["']([^"']+)["']/i.exec(tag) || [])[1];
    if (!href || href.startsWith('data:')) continue;
    const sizes = (/sizes\s*=\s*["']([^"']+)["']/i.exec(tag) || [])[1] || '';
    const px = Number((/(\d+)x\d+/.exec(sizes) || [])[1] || (/apple-touch/i.test(rel) ? 180 : /\.svg/i.test(href) ? 512 : 32));
    try { out.push({ url: new URL(href, base).href, px }); } catch { /* bad href */ }
  }
  // prefer something around 64-192 px, then larger, then smaller
  const score = (px) => (px >= 64 && px <= 256 ? 1000 - Math.abs(128 - px) : px > 256 ? 500 - px / 100 : px);
  return out.sort((a, b) => score(b.px) - score(a.px));
}

async function fetchIcon(domain) {
  return (await fetchFrom(domain)) || (domain.startsWith('www.') ? null : fetchFrom(`www.${domain}`));
}
async function fetchFrom(domain) {
  const home = await get(`https://${domain}/`);
  const candidates = [];
  if (home && /html/i.test(home.type)) candidates.push(...iconLinks(home.buf.toString('utf8'), home.url).map((c) => c.url));
  candidates.push(`https://${domain}/apple-touch-icon.png`, `https://${domain}/favicon.svg`, `https://${domain}/favicon.png`, `https://${domain}/favicon.ico`);
  for (const url of [...new Set(candidates)].slice(0, 8)) {
    const r = await get(url);
    if (!r) continue;
    const k = kind(r.buf, r.type);
    if (k) return { buf: r.buf, ext: k, from: url };
  }
  return null;
}

const manifest = {};
const names = Object.keys(SITES);
let i = 0;
async function worker() {
  while (i < names.length) {
    const name = names[i++];
    const s = slug(name);
    const r = await fetchIcon(SITES[name]);
    if (!r) { console.log('none ', name); continue; }
    const file = `${s}.${r.ext}`;
    fs.writeFileSync(path.join(OUT, file), r.buf);
    manifest[s] = `logos/${file}`;
    console.log('saved', name, '<-', r.from, `${r.buf.length} B`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
// Local icons that are not fetched (the founder's own company, copied from the faurus.app site).
const LOCAL = { faurus: 'logos/faurus.png' };
for (const [k, v] of Object.entries(LOCAL)) if (fs.existsSync(path.join(OUT, '..', v))) manifest[k] = v;
const sorted = Object.fromEntries(Object.entries(manifest).sort());
fs.writeFileSync(MANIFEST, `${JSON.stringify(sorted, null, 2)}\n`);
console.log(`${Object.keys(sorted).length}/${names.length} logos`);
