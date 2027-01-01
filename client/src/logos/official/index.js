// The official logo files (copied from folonomy-logos; sources and licences in manifest.json), one per brand key of
// logos/brands.js. Picked from the manifest: the square_ok file, the symbol before the wordmark; a wordmark only where
// no square file exists (Nykaa). Only the files listed here are imported, so the unused wordmarks never reach the bundle.
// v0.4.4: the 8 heavy files (an 895-path SVG, SVGs wrapping a PNG, 27-54 KB PNGs) are imported as 256 px WebP copies
// from opt/ (scripts/optimise-logos.mjs): 381 KB down to 55 KB, same aspect ratio, sharp on 2x screens.
//   ar   width / height of the artwork (1 = square); wide files (ar >= 1.4) get the wide logo box, like the drawn marks
//   own  the file carries its own opaque tile (an app icon), so it needs no white backplate on the board
import dunzo from './dunzo.svg?url';
import rapido from './opt/rapido.webp?url';
import meesho from './opt/meesho.webp?url';
import groww from './opt/groww.webp?url';
import zepto from './zepto.svg?url';
import urbancompany from './opt/urban-company.webp?url';
import cred from './cred.png?url';
import nykaa from './nykaa.svg?url';
import swiggy from './swiggy.svg?url';
import zomato from './opt/zomato.webp?url';
import ola from './ola.svg?url';
import razorpay from './razorpay.svg?url';
import phonepe from './phonepe.svg?url';
import flipkart from './opt/flipkart.webp?url';
import wipro from './wipro.svg?url';
import infosys from './opt/infosys.webp?url';
import tcs from './tcs.svg?url';
import google from './google.svg?url';
import amazon from './amazon.svg?url';
import microsoft from './microsoft.svg?url';
import apple from './apple.svg?url';
import faurus from './faurus.svg?url';
import aws from './aws.svg?url';
import azure from './azure.svg?url';
import googlecloud from './opt/google-cloud.webp?url';
import cloudflare from './cloudflare.svg?url';

const o = (url, ar = 1, own = false) => ({ url, ar, own });

export const OFFICIAL = {
  dunzo: o(dunzo, 1, true),
  rapido: o(rapido, 1, true),
  meesho: o(meesho, 1, true),
  groww: o(groww),
  zepto: o(zepto, 3),
  urbancompany: o(urbancompany), // the UC letters are cut out of the tile: they need the white plate behind them
  cred: o(cred, 404 / 247, true),
  nykaa: o(nykaa, 465.7 / 155.7),
  swiggy: o(swiggy, 1, true),
  zomato: o(zomato, 1, true),
  ola: o(ola),
  razorpay: o(razorpay),
  phonepe: o(phonepe),
  flipkart: o(flipkart),
  wipro: o(wipro, 393.35 / 157.54),
  infosys: o(infosys, 2.5),
  tcs: o(tcs),
  google: o(google, 268.15 / 273.88),
  amazon: o(amazon, 251.04 / 259.97),
  microsoft: o(microsoft),
  apple: o(apple, 0.814),
  faurus: o(faurus, 1, true),
  aws: o(aws, 188.73 / 125.89),
  azure: o(azure),
  googlecloud: o(googlecloud, 180.01 / 145),
  cloudflare: o(cloudflare, 49.4 / 23),
};

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** The official file for a square: by its brand key, else by its name ('Urban Company' -> urbancompany); null if none. */
export function officialLogo(brand, name) {
  return (brand && OFFICIAL[brand]) || OFFICIAL[slug(name)] || null;
}
