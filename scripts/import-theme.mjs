// Turns a theme source JSON (themes/*.source.json) into shared/theme.js, the ONE data file the
// engine, server and client read. Usage: node scripts/import-theme.mjs themes/tech.source.json
// v4 sources: companies are a pool; a fixed seed (layout.seed) gives each one a colour, a street square and a
// base rent, so the board is mixed (prices do not rise around it) but the same in every game and every run.
import fs from 'node:fs';

const src = JSON.parse(fs.readFileSync(process.argv[2] || 'themes/tech.source.json', 'utf8'));
const eco = src.economy;
const lay = src.layout;

// mulberry32: small, fast, reproducible
function seeded(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = seeded(lay.seed);
const shuffle = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const round = (n, to) => Math.round(n / to) * to;

const groups = {};
for (const s of src.sets) groups[s.id] = { name: s.name, color: s.colour };
groups.station = { name: 'Cloud', color: '#5d6675' };
groups.utility = { name: 'Utility', color: '#8a93a3' };

// 1. Colours: balanced counts (layout.group_sizes) and average prices per colour within 15% of each other.
const companies = src.companies.map((c) => ({ ...c }));
const sizes = lay.group_sizes;
if (Object.values(sizes).reduce((a, b) => a + b, 0) !== companies.length) throw new Error('group sizes must add up to the number of companies');
let colourOf = null;
for (let tries = 0; tries < 20000 && !colourOf; tries++) {
  const order = shuffle(companies.map((_, i) => i));
  const pick = {};
  let k = 0;
  for (const [g, n] of Object.entries(sizes)) for (let j = 0; j < n; j++) pick[order[k++]] = g;
  const avg = Object.keys(sizes).map((g) => {
    const mine = companies.filter((_, i) => pick[i] === g);
    return mine.reduce((n, c) => n + c.price, 0) / mine.length;
  });
  if (Math.max(...avg) / Math.min(...avg) <= 1.15) colourOf = pick;
}
if (!colourOf) throw new Error('could not balance the colours');
companies.forEach((c, i) => { c.group = colourOf[i]; });

// 2. Places: spread the companies over the street squares. No 3 rising prices in a row and no 3 of one colour
// in a row, reading the company squares in board order (wrapping round Launch Day).
const slots = src.squares.filter((s) => s.type === 'street').map((s) => s.index);
if (slots.length !== companies.length) throw new Error('one company per street square');
const rising3 = (seq) => seq.some((_, i) => {
  const a = seq[i]; const b = seq[(i + 1) % seq.length]; const c = seq[(i + 2) % seq.length];
  return a.price < b.price && b.price < c.price;
});
const colour3 = (seq) => seq.some((_, i) => seq[i].group === seq[(i + 1) % seq.length].group && seq[i].group === seq[(i + 2) % seq.length].group);
let placed = null;
for (let tries = 0; tries < 200000 && !placed; tries++) {
  const seq = shuffle(companies);
  if (!rising3(seq) && !colour3(seq)) placed = seq;
}
if (!placed) throw new Error('could not place the companies');

// 3. Rent: base = price x r, r in [rent_pct], rounded to 10; offices by the ladder; office cost ~half the price.
const [lo, hi] = lay.rent_pct;
const streetAt = {};
placed.forEach((c, k) => {
  const r = (lo + rng() * (hi - lo)) / 100;
  const base = Math.max(10, round(c.price * r, 10));
  streetAt[slots[k]] = {
    name: c.name, group: c.group, price: c.price,
    rent: [base, ...lay.office_ladder.map((m) => base * m)],
    house: Math.max(lay.office_cost_round, round((c.price * lay.office_cost_pct) / 100, lay.office_cost_round)),
    ...(c.logo ? { logo: c.logo } : {}),
    ...(c.description ? { note: c.description } : {}),
  };
});

// Board value and starting cash: a fixed starting_cash (v0.4.1: 15,000, Business classic), or else
// starting_cash_pct_of_board of every buyable square's price, rounded.
const boardValue = src.squares.reduce((n, s) => n + (s.type === 'street' ? streetAt[s.index].price : s.price || 0), 0);
const startingCash = Number.isFinite(eco.starting_cash) ? eco.starting_cash : round((boardValue * eco.starting_cash_pct_of_board) / 100, eco.starting_cash_round);
const seen = new Set();
const startingCashOptions = eco.starting_cash_options
  .map((o) => ({ value: o.value ?? startingCash + o.offset, label: o.label, ...(o.recommended ? { recommended: true } : {}) }))
  .filter((o) => (seen.has(o.value) ? false : seen.add(o.value)))
  .sort((a, b) => a.value - b.value);

// {key} fill-ins for every text, so the words always match the numbers
const money = (n) => `${src.currency}${Number(n).toLocaleString('en-IN')}`;
const maxOf = (cards, type) => Math.max(...cards.filter((c) => c.action.type === type).map((c) => c.action.value));
// v0.4.2 roll tables: 11 rows (2..12) per deck, each naming a card of that deck
const tableCards = (deck) => {
  const rows = src.roll_tables?.[deck];
  if (!rows) return null;
  const rolls = rows.map((r) => r.roll).join(',');
  if (rolls !== '2,3,4,5,6,7,8,9,10,11,12') throw new Error(`roll table ${deck} needs rows 2..12 in order, got ${rolls}`);
  return rows.map((r) => {
    const c = src.decks[deck].cards.find((x) => x.id === r.card);
    if (!c) throw new Error(`roll table ${deck} row ${r.roll}: no card ${r.card}`);
    return { roll: r.roll, card: c };
  });
};
const tables = { A: tableCards('A'), B: tableCards('B') };
const deckOrTable = (deck) => (tables[deck] ? tables[deck].map((r) => r.card) : src.decks[deck].cards);
const rulesNum = { bounty: 500, unicorn: 1500, ipo: 1000, loan: 5000, loanRepay: 6000 }; // the engine's constants (shared/engine.js)
const vars = {
  salary: money(eco.salary), start: money(startingCash), fine: money(eco.lockup_fine), threshold: String(eco.set_threshold),
  st1: money(eco.station_rent[0]), st2: money(eco.station_rent[1]), st3: money(eco.station_rent[2]), st4: money(eco.station_rent[3]),
  u1: String(eco.utility_multiplier[0]), u2: String(eco.utility_multiplier[1]), houses: String(eco.houses), hotels: String(eco.hotels),
  tax4: money(src.squares[4].amount), tax38: money(src.squares[38].amount),
  pivotTop: money(maxOf(deckOrTable('A'), 'collect')), pivotFire: money(maxOf(deckOrTable('A'), 'pay')), fundTop: money(maxOf(deckOrTable('B'), 'collect')),
  salary2: money(eco.salary * 2), bounty: money(rulesNum.bounty), unicorn: money(rulesNum.unicorn), ipo: money(rulesNum.ipo),
  loan: money(rulesNum.loan), loanRepay: money(rulesNum.loanRepay),
};
const fill = (text, extra = {}) => String(text).replace(/\{(\w+)\}/g, (m, k) => {
  const v = extra[k] ?? vars[k];
  if (v === undefined) throw new Error(`unknown {${k}} in: ${text}`);
  return v;
});

const deckId = { A: 'pivot', B: 'funding' };
const squares = src.squares.map((s) => {
  if (s.type === 'street') return { type: 'property', ...streetAt[s.index] };
  const base = { name: s.name };
  if (s.description) base.note = fill(s.description, { amount: s.amount !== undefined ? money(s.amount) : undefined });
  switch (s.type) {
    case 'start': return { type: 'start', ...base };
    case 'station': return { type: 'station', ...base, price: s.price };
    case 'utility': return { type: 'utility', ...base, price: s.price };
    case 'tax': return { type: 'tax', ...base, amount: s.amount };
    case 'card': return { type: 'card', ...base, deck: deckId[s.deck] };
    case 'lockup': return { type: 'jail', ...base };
    case 'go_to_lockup': return { type: 'gotojail', ...base };
    case 'rest': return { type: 'rest', ...base };
    default: throw new Error(`unknown square type ${s.type}`);
  }
});
const indexOf = (name) => {
  const i = squares.findIndex((q) => q.name === name);
  if (i < 0) throw new Error(`card points at a square that is not on the board: ${name}`);
  return i;
};
const mapCard = (c) => {
  const a = c.action;
  const text = fill(c.text, {
    amount: a.value !== undefined ? money(a.value) : undefined, percent: a.value !== undefined ? String(a.value) : undefined,
    house: a.per_house !== undefined ? money(a.per_house) : undefined, hotel: a.per_hotel !== undefined ? money(a.per_hotel) : undefined,
    mult: String(eco.utility_multiplier[1]),
  });
  const out = { title: c.title, text };
  switch (a.type) {
    case 'move_to': return { ...out, kind: 'move', to: a.square !== undefined ? indexOf(a.square) : a.value };
    case 'move_back': return { ...out, kind: 'moveBy', by: -a.value };
    case 'move_nearest_station': return { ...out, kind: 'nearest', target: 'station' };
    case 'move_nearest_utility': return { ...out, kind: 'nearest', target: 'utility' };
    case 'collect': return { ...out, kind: 'collect', amount: a.value };
    case 'pay': return { ...out, kind: 'pay', amount: a.value };
    case 'pay_percent_of_cash': return { ...out, kind: 'payPercent', percent: a.value };
    case 'collect_from_each': return { ...out, kind: 'collectEach', amount: a.value };
    case 'pay_each': return { ...out, kind: 'payEach', amount: a.value };
    case 'repairs': return { ...out, kind: 'repairs', house: a.per_house, hotel: a.per_hotel };
    case 'go_to_lockup': return { ...out, kind: 'gotojail' };
    case 'get_out_card': return { ...out, kind: 'jailFree' };
    default: throw new Error(`unknown card action ${a.type}`);
  }
};
const theme = {
  id: src.theme,
  version: src.version,
  title: src.name,
  tagline: src.tagline,
  disclaimer: src.disclaimer,
  currency: src.currency,
  salary: eco.salary,
  jailFine: eco.lockup_fine,
  jailFeeName: eco.lockup_fee_name,
  startingCash,
  startingCashOptions,
  boardValue,
  setThreshold: eco.set_threshold,
  stationRent: eco.station_rent,
  utilityMult: eco.utility_multiplier,
  cafePot: !!eco.cafe_pot_default,
  decks: { pivot: { name: src.decks.A.name }, funding: { name: src.decks.B.name } },
  groups,
  squares,
  cards: { pivot: src.decks.A.cards.map(mapCard), funding: src.decks.B.cards.map(mapCard) },
  ...(tables.A && tables.B ? { rollTables: { pivot: tables.A.map((r) => ({ roll: r.roll, ...mapCard(r.card) })), funding: tables.B.map((r) => ({ roll: r.roll, ...mapCard(r.card) })) } } : {}),
  tokens: ['Laptop', 'Rocket', 'Mug', 'Phone', 'Robot', 'Cube', 'Key', 'Bolt'],
  playerColors: ['#ff7a59', '#4cc9f0', '#ffd166', '#7bd88f', '#c792ea', '#ff9ec7', '#5eead4', '#e8e6df'],
  rulesPanel: src.rules_panel.map((r) => ({ id: r.id, title: r.title, text: fill(r.text) })),
  rulesText: fill(src.rules_text),
};
if (squares.length !== 40) throw new Error('a board needs 40 squares');
for (const d of ['pivot', 'funding']) if (theme.cards[d].length !== 16) throw new Error(`${d} needs 16 cards`);
const out = `// GENERATED by scripts/import-theme.mjs from themes/${src.theme}.source.json. Edit the source JSON, then re-run.
// Folonomy theme data: every name, price, rent, colour and card text lives here, so another theme can be
// swapped in without touching the rules engine. Company names are square labels only: no affiliation.
const THEME = ${JSON.stringify(theme, null, 2)};

export { THEME };
export default THEME;
`;
fs.writeFileSync('shared/theme.js', out);
console.log('wrote shared/theme.js:', squares.length, 'squares,', theme.cards.pivot.length + theme.cards.funding.length, 'cards;',
  'board value', boardValue, '; starting cash', startingCash, '; options', startingCashOptions.map((o) => o.value).join('/'));
