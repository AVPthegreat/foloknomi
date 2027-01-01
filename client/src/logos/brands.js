// Company marks for the board: simple-icons (CC0 vector paths) where it has the brand, otherwise a typographic
// monogram in the brand's colour. One style everywhere: the mark in its brand colour, no tile behind it; colours too
// light for the board are darkened until they read (3.5:1 against the square, WCAG non-text contrast).
import {
  siDunzo, siSwiggy, siZomato, siRazorpay, siPhonepe, siWipro, siInfosys, siTcs, siGoogle, siApple, siGooglecloud, siCloudflare,
  siPaytm, siZerodha, siJio, siNetflix, siNvidia, siDigitalocean, siAkamai, siAirtel, siMeta,
} from 'simple-icons';

// Wordmark-shaped icons (wider than tall) get their own crop so they are drawn as large as the square allows,
// instead of a thin strip inside a 24x24 box. Boxes measured with getBBox on the simple-icons paths.
const WIDE = { zomato: [0, 9.45, 24, 5.1], infosys: [0, 7.57, 24, 8.86], paytm: [0, 8.17, 24, 7.67], cloudflare: [0, 6.57, 24, 10.85] };
const icon = (si, color) => ({ path: si.path, color: color || `#${si.hex}`, title: si.title, box: WIDE[si.slug] || null });
const mono = (text, color) => ({ text, color });
// A drawn mark: parts on a 24x24 grid. A part is { d, fill } or { d, stroke, w } (round caps and joins).
// role 'cut' = a knock-out line: drawn in its own colour on the board, in the tile colour on a player's tiles.
const MARKS = {
  microsoft: [
    { d: 'M2 2h9.5v9.5H2z', fill: '#F25022' }, { d: 'M12.5 2H22v9.5h-9.5z', fill: '#7FBA00' },
    { d: 'M2 12.5h9.5V22H2z', fill: '#00A4EF' }, { d: 'M12.5 12.5H22V22h-9.5z', fill: '#FFB900' },
  ],
  amazon: [
    { d: 'M10.2 5.2a4.3 4.3 0 1 0 0 8.6a4.3 4.3 0 1 0 0-8.6z', stroke: '#F2F2F2', w: 2.5 },
    { d: 'M15.6 4.6v9.6', stroke: '#F2F2F2', w: 2.5 },
    { d: 'M3 17.4c5.2 3.4 12.4 3.6 17.8.2', stroke: '#FF9900', w: 2.2 },
    { d: 'M18 15.6l3 1.9-1.3 3', stroke: '#FF9900', w: 2 },
  ],
  aws: [
    { d: 'M4.3 6.6a2.4 2.4 0 1 0 0 4.8a2.4 2.4 0 1 0 0-4.8z M6.7 6.3v5.1', stroke: '#F2F2F2', w: 1.5 },
    { d: 'M8.6 6.4l1.6 5 1.7-4.5 1.7 4.5 1.6-5', stroke: '#F2F2F2', w: 1.5 },
    { d: 'M21 7c-.6-.6-1.4-.8-2.2-.7-1 .1-1.6.7-1.5 1.4.1.8 1 1 1.9 1.2.9.2 1.9.5 2 1.3.1.9-.8 1.5-1.8 1.5-.9 0-1.7-.3-2.3-.9', stroke: '#F2F2F2', w: 1.5 },
    { d: 'M3 15.6c5.5 3.2 12.5 3.2 17.6 0', stroke: '#FF9900', w: 1.9 },
    { d: 'M18.2 14.2l2.7 1.3-.9 2.7', stroke: '#FF9900', w: 1.7 },
  ],
  azure: [
    { d: 'M10 3h4.6L7.3 21H2.2z', fill: '#1E88E5' },
    { d: 'M14.6 7.9L21.8 21H8.9l7-2.4-3.5-4.6z', fill: '#50C8F4' },
  ],
  flipkart: [
    { d: 'M8.6 8.4V6.8a3.4 3.4 0 0 1 6.8 0v1.6', stroke: '#FFE11B', w: 1.7 },
    { d: 'M4.2 8.4h15.6l-1.1 12.1a1.6 1.6 0 0 1-1.6 1.5H6.9a1.6 1.6 0 0 1-1.6-1.5z', fill: '#FFE11B' },
    { d: 'M14.2 11.6h-1.1a1.7 1.7 0 0 0-1.7 1.7v6 M9.9 14.8h3.9', stroke: '#2874F0', w: 1.9, role: 'cut' },
  ],
  rapido: [
    { d: 'M8 19.5v-14h5.4a4 4 0 0 1 0 8H8 M12.6 13.5l4.8 6', stroke: '#F9C935', w: 2.6 },
    { d: 'M1.8 9.2h3.4 M1 12.6h4.2 M2.2 16h3', stroke: '#F9C935', w: 1.6 },
  ],
  meesho: [{ d: 'M5 19v-8a3.5 3.5 0 0 1 7 0v8 M12 11a3.5 3.5 0 0 1 7 0v8', stroke: '#F43397', w: 2.6 }],
  groww: [
    { d: 'M12 2.5a9.5 9.5 0 1 0 0 19a9.5 9.5 0 1 0 0-19z', fill: '#00D09C' },
    { d: 'M6.2 15.6l3.9-3.9 2.9 2.9 4.8-5.2 M14.6 9.3h3.3v3.2', stroke: '#FFFFFF', w: 1.9, role: 'cut' },
  ],
  zepto: [{ d: 'M6 6.5h12l-12 11h12', stroke: '#B57BFF', w: 3 }],
  urbancompany: [
    { d: 'M5 4h14a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z', fill: '#F2F2F2' },
    { d: 'M5.6 8.4v4.4a2.8 2.8 0 0 0 5.6 0V8.4 M18.8 9.4a3.2 3.2 0 1 0 0 5.2', stroke: '#111111', w: 1.9, role: 'cut' },
  ],
  cred: [
    { d: 'M12 2.5l7.6 3v6.1c0 4.6-3.2 8.3-7.6 10-4.4-1.7-7.6-5.4-7.6-10V5.5z', stroke: '#F2F2F2', w: 1.7 },
    { d: 'M12 7l3.9 1.5v3.2c0 2.4-1.6 4.4-3.9 5.4-2.3-1-3.9-3-3.9-5.4V8.5z', stroke: '#F2F2F2', w: 1.5 },
  ],
  nykaa: [{ d: 'M6.5 18.5v-13l11 13v-13', stroke: '#FC2779', w: 2.8 }],
  ola: [
    { d: 'M12 3.8a8.2 8.2 0 1 0 0 16.4a8.2 8.2 0 1 0 0-16.4z', stroke: '#D4E157', w: 3.2 },
    { d: 'M12 9.8a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 1 0 0-4.4z', fill: '#D4E157' },
  ],
  oracle: [{ d: 'M8 7h8a5 5 0 0 1 0 10H8a5 5 0 0 1 0-10z', stroke: '#F0483E', w: 2.6 }],
};
const markOf = (key, color, title) => ({ color, title, parts: MARKS[key] });

// keys are slugs of the square name (see brandKey)
export const BRANDS = {
  dunzo: icon(siDunzo), swiggy: icon(siSwiggy), zomato: icon(siZomato), razorpay: icon(siRazorpay, '#3395FF'), phonepe: icon(siPhonepe),
  wipro: icon(siWipro), infosys: icon(siInfosys), tcs: icon(siTcs), google: icon(siGoogle), apple: icon(siApple),
  googlecloud: icon(siGooglecloud), cloudflare: icon(siCloudflare), paytm: icon(siPaytm, '#00BAF2'), zerodha: icon(siZerodha), jio: icon(siJio, '#3C6FE0'),
  netflix: icon(siNetflix), nvidia: icon(siNvidia), digitalocean: icon(siDigitalocean), akamai: icon(siAkamai), airtel: icon(siAirtel), meta: icon(siMeta),
  // not in simple-icons: simple drawn marks (our own geometric drawings in MARKS above; nothing is fetched)
  rapido: markOf('rapido', '#F9C935', 'Rapido'), meesho: markOf('meesho', '#F43397', 'Meesho'), groww: markOf('groww', '#00D09C', 'Groww'), zepto: markOf('zepto', '#B57BFF', 'Zepto'),
  urbancompany: markOf('urbancompany', '#F2F2F2', 'Urban Company'), cred: markOf('cred', '#F2F2F2', 'CRED'), nykaa: markOf('nykaa', '#FC2779', 'Nykaa'), ola: markOf('ola', '#D4E157', 'Ola'),
  flipkart: markOf('flipkart', '#FFE11B', 'Flipkart'), amazon: markOf('amazon', '#FF9900', 'Amazon'), microsoft: markOf('microsoft', '#4FB3F6', 'Microsoft'), aws: markOf('aws', '#FF9900', 'AWS'),
  azure: markOf('azure', '#2D9CF0', 'Azure'), oracle: markOf('oracle', '#F0483E', 'Oracle'),
  faurus: { faurus: true, color: '#FF6A2B', title: 'Faurus' },
};

// "AWS Cloud Region" -> aws, "Google Cloud Zone" -> googlecloud, "Urban Company" -> urbancompany, "Faurus HQ" -> faurus
const ALIASES = { awscloudregion: 'aws', azuredatacentre: 'azure', azuredatacenter: 'azure', googlecloudzone: 'googlecloud', cloudflareedge: 'cloudflare', tataconsultancyservices: 'tcs' };
export function brandKey(name) {
  const full = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (ALIASES[full]) return ALIASES[full];
  if (BRANDS[full]) return full;
  const first = String(name || '').toLowerCase().split(/\s+/)[0].replace(/[^a-z0-9]/g, '');
  if (BRANDS[first]) return first;
  return null;
}

// Monogram for a company with no entry at all (a new theme): its initials in dark ink.
export function fallbackBrand(name) {
  const words = String(name || '').replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  const text = !words.length ? '?' : words[0].length <= 4 && words[0] === words[0].toUpperCase() ? words[0] : (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
  return mono(text, '#343833');
}

// Shift a colour until it stands out from the square it sits on: 3.5:1 on white paper, 5:1 on the dark-mode board.
const lum = (hex) => {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((k) => parseInt(n.slice(k, k + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const PAPER = lum('#ffffff');
const DARK = lum('#292b28');
const mix = (hex, t, to) => {
  const n = hex.replace('#', '');
  return `#${[0, 2, 4].map((k) => { const c = parseInt(n.slice(k, k + 2), 16); return Math.round(c + (to - c) * t).toString(16).padStart(2, '0'); }).join('')}`;
};
const cache = new Map();
/** { '--ink-l', '--ink-d' }: the brand colour for light and for dark; .brand-logo picks one. */
export function readable(hex) {
  if (cache.has(hex)) return cache.get(hex);
  let l = hex;
  let d = hex;
  for (let t = 0; t <= 1.0001 && (PAPER + 0.05) / (lum(l) + 0.05) < 3.5; t += 0.1) l = mix(hex, t, 0);
  for (let t = 0; t <= 1.0001 && (lum(d) + 0.05) / (DARK + 0.05) < 5; t += 0.1) d = mix(hex, t, 255);
  const out = { '--ink-l': l, '--ink-d': d };
  cache.set(hex, out);
  return out;
}
