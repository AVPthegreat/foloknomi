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

// keys are slugs of the square name (see brandKey)
export const BRANDS = {
  dunzo: icon(siDunzo), swiggy: icon(siSwiggy), zomato: icon(siZomato), razorpay: icon(siRazorpay, '#3395FF'), phonepe: icon(siPhonepe),
  wipro: icon(siWipro), infosys: icon(siInfosys), tcs: icon(siTcs), google: icon(siGoogle), apple: icon(siApple),
  googlecloud: icon(siGooglecloud), cloudflare: icon(siCloudflare), paytm: icon(siPaytm, '#00BAF2'), zerodha: icon(siZerodha), jio: icon(siJio, '#3C6FE0'),
  netflix: icon(siNetflix), nvidia: icon(siNvidia), digitalocean: icon(siDigitalocean), akamai: icon(siAkamai), airtel: icon(siAirtel), meta: icon(siMeta),
  // not in simple-icons: monograms in the brand colour
  rapido: mono('R', '#1A1A1A'), meesho: mono('m', '#9F2089'), groww: mono('G', '#00A37A'), zepto: mono('z', '#5E1B9B'),
  urbancompany: mono('UC', '#1A1A1A'), cred: mono('CRED', '#1A1A1A'), nykaa: mono('N', '#FC2779'), ola: mono('ola', '#1A1A1A'),
  flipkart: mono('F', '#2264D1'), amazon: mono('a', '#A85B00'), microsoft: mono('MS', '#0067B8'), aws: mono('aws', '#A85B00'),
  azure: mono('Az', '#0067B8'), oracle: mono('O', '#F0483E'),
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
