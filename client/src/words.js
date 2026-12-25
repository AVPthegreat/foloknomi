// Game words. Buildings are "offices" and the top level is an "HQ" (the classic game's houses and hotels).
// The rules engine still says houses/hotels in its log lines, card texts and error messages, so text that comes
// from the server goes through words() before it is shown; client copy uses W directly.
export const W = { office: 'office', offices: 'offices', anOffice: 'an office', hq: 'HQ', hqs: 'HQs', anHq: 'an HQ' };

const SWAPS = [
  [/\ba house\b/g, 'an office'], [/\bA house\b/g, 'An office'],
  [/\bhouses\b/g, 'offices'], [/\bHouses\b/g, 'Offices'],
  [/\bhouse\b/g, 'office'], [/\bHouse\b/g, 'Office'],
  [/\ba hotel\b/g, 'an HQ'], [/\bA hotel\b/g, 'An HQ'],
  [/\bhotels\b/g, 'HQs'], [/\bHotels\b/g, 'HQs'],
  [/\bhotel\b/g, 'HQ'], [/\bHotel\b/g, 'HQ'],
];

// The engine's stock messages, said plainly
const EXACT = {
  'The bank has no houses left.': 'The bank has no offices left (all 32 are on the board). Wait until someone sells or upgrades to an HQ.',
  'The bank has no hotels left.': 'The bank has no HQs left (all 12 are on the board). Wait until someone sells one.',
};

export function words(text) {
  if (typeof text !== 'string' || !/house|hotel/i.test(text)) return text;
  if (EXACT[text]) return EXACT[text];
  let s = text;
  for (const [re, to] of SWAPS) s = s.replace(re, to);
  return s;
}

// "3 offices", "1 office", "an HQ"
export const levelWords = (n) => (n >= 5 ? W.anHq : `${n} ${n === 1 ? W.office : W.offices}`);
export const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
