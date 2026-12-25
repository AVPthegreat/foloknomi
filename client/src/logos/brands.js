// Company marks for the board: simple-icons (CC0 vector paths) where it has the brand, otherwise a typographic
// monogram in the brand's colour. One style everywhere: the mark in its brand colour, no tile behind it; colours too
// dark for the board are lightened until they read (3:1 against the square, WCAG non-text contrast).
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
  dunzo: icon(siDunzo), swiggy: icon(siSwiggy), zomato: icon(siZomato), razorpay: icon(siRazorpay, '#3395FF'), phonepe: icon(siPhonepe, '#9B5CE6'),
  wipro: icon(siWipro, '#A98AE0'), infosys: icon(siInfosys), tcs: icon(siTcs), google: icon(siGoogle), apple: icon(siApple),
  googlecloud: icon(siGooglecloud), cloudflare: icon(siCloudflare), paytm: icon(siPaytm, '#00BAF2'), zerodha: icon(siZerodha), jio: icon(siJio, '#3C6FE0'),
  netflix: icon(siNetflix), nvidia: icon(siNvidia), digitalocean: icon(siDigitalocean), akamai: icon(siAkamai), airtel: icon(siAirtel), meta: icon(siMeta),
  // not in simple-icons: monograms in the brand colour
  rapido: mono('R', '#F9C935'), meesho: mono('m', '#E25CC8'), groww: mono('G', '#00D09C'), zepto: mono('z', '#B57BFF'),
  urbancompany: mono('UC', '#F2F2F2'), cred: mono('CRED', '#F2F2F2'), nykaa: mono('N', '#FC2779'), ola: mono('ola', '#D4E157'),
  flipkart: mono('F', '#FFE11B'), amazon: mono('a', '#FF9900'), microsoft: mono('MS', '#4FB3F6'), aws: mono('aws', '#FF9900'),
  azure: mono('Az', '#2D9CF0'), oracle: mono('O', '#F0483E'),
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

// Monogram for a company with no entry at all (a new theme): its initials in a neutral warm white.
export function fallbackBrand(name) {
  const words = String(name || '').replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  const text = !words.length ? '?' : words[0].length <= 4 && words[0] === words[0].toUpperCase() ? words[0] : (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
  return mono(text, '#E9E1D8');
}

// Lighten a colour until it reaches 3:1 against the board square (oklch 17.5% ~ #1b1612).
const lum = (hex) => {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((k) => parseInt(n.slice(k, k + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const BG = lum('#1b1612');
const mix = (hex, t) => {
  const n = hex.replace('#', '');
  return `#${[0, 2, 4].map((k) => Math.round(parseInt(n.slice(k, k + 2), 16) + (255 - parseInt(n.slice(k, k + 2), 16)) * t).toString(16).padStart(2, '0')).join('')}`;
};
const cache = new Map();
export function readable(hex) {
  if (cache.has(hex)) return cache.get(hex);
  let c = hex;
  for (let t = 0; t <= 1.0001 && (lum(c) + 0.05) / (BG + 0.05) < 3; t += 0.1) c = mix(hex, t);
  cache.set(hex, c);
  return c;
}
