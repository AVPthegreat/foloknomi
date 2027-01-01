// Last step of a passing build: check dist/ is complete, then write dist/.folonomy-ready.
// The server serves client/dist only when this marker exists, so a half-built client is never served.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g)].map((m) => m[1]);
if (!refs.length) throw new Error('index.html references no assets');
for (const r of refs) if (!fs.statSync(path.join(dist, r)).size) throw new Error(`empty asset ${r}`);
fs.writeFileSync(path.join(dist, '.folonomy-ready'), `${new Date().toISOString()}\n`);
console.log(`client/dist ready (${refs.length} assets)`);

// The page asks for the engine's rules at /shared/ (see src/rules): on Node the server sends them, on Pages they are files.
const { cpSync, mkdirSync } = await import('node:fs');
mkdirSync(new URL('../dist/shared/', import.meta.url), { recursive: true });
for (const f of ['engine.js', 'theme.js', 'bot.js']) cpSync(new URL(`../../shared/${f}`, import.meta.url), new URL(`../dist/shared/${f}`, import.meta.url));
