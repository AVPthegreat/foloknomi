// What a square is and how it works, in plain words: the content of the square sheet. Pure (no React).
import { THEME, money, JAIL_NAME, START_NAME, mortgageValue, unmortgageCost } from '../theme.js';
import { W, levelWords } from '../words.js';

const STATION_RENT = [25, 50, 100, 200];
const UTILITY_TIMES = [4, 10];
const ownedOfType = (g, owner, type) => THEME.squares.map((s, k) => [s, k]).filter(([s, k]) => s.type === type && g.props[k]?.owner === owner);
const nameOf = (g, id, you) => (id === you ? 'you' : g.players.find((p) => p.id === id)?.name || 'someone');
const Name = (g, id, you) => { const n = nameOf(g, id, you); return n === 'you' ? 'You' : n; };

// { kind, typeLabel, title, band, lead, points: [string], table?: { caption, head: [a, b], rows: [{ label, value, on }] },
//   facts: [[dt, dd]], owner?: { name, color }, here: [names], status? }
export function squareInfo(g, i, you) {
  const sq = THEME.squares[i];
  const pr = g.props[i];
  const settings = g.settings || {};
  const here = g.players.filter((p) => !p.bankrupt && p.pos === i).map((p) => (p.id === you ? 'You' : p.name));
  const owner = pr?.owner ? g.players.find((p) => p.id === pr.owner) : null;
  const base = { kind: sq.type, title: sq.name, here, owner: owner ? { name: owner.id === you ? 'You' : owner.name, color: owner.color } : null, facts: [], points: [] };
  const jailFine = money(THEME.jailFine);
  const salary = money(THEME.salary);

  switch (sq.type) {
    case 'start':
      return { ...base, typeLabel: 'Corner · start', lead: `Collect ${salary} salary every time you pass or land here.`,
        points: [`A card that moves you forward past ${sq.name} pays the salary too.`, `Being sent to the ${JAIL_NAME} never pays it, even if you pass ${sq.name} on the way.`] };
    case 'jail': {
      const locked = g.players.filter((p) => !p.bankrupt && p.inJail);
      return { ...base, typeLabel: 'Corner · lock-up', lead: `Landing here by an ordinary roll is just visiting: nothing happens.`,
        points: [
          `You are locked in by the Outage square, a "go to the ${JAIL_NAME}" card, or three doubles in one turn.`,
          `To get out on your turn: pay ${jailFine} before rolling, use a get-out card, or roll a double (you move by that roll, with no extra roll).`,
          `Miss the double three times and you pay ${jailFine}, then move by the third roll.`,
          'While locked in you still collect rent, build, trade and mortgage.',
        ],
        status: locked.length ? `Locked in now: ${locked.map((p) => `${p.id === you ? 'you' : p.name} (try ${Math.min(3, p.jailTries + 1)} of 3)`).join(', ')}.` : null,
        here: here.map((n) => (locked.some((p) => (p.id === you ? 'You' : p.name) === n) ? `${n} (locked in)` : `${n} (visiting)`)) };
    }
    case 'gotojail':
      return { ...base, typeLabel: 'Corner · outage', lead: `Go straight to the ${JAIL_NAME}. Do not pass ${START_NAME}, no salary.`,
        points: [`Your turn ends there, even if you rolled a double.`, `Getting out costs ${jailFine}, a get-out card, or a double on one of your next three turns.`] };
    case 'rest': {
      const on = !!settings.jackpot;
      return { ...base, typeLabel: 'Corner · rest stop', lead: on ? 'A free rest stop, with a jackpot.' : 'A free rest stop: nothing happens here.',
        points: on
          ? ['Jackpot is on in this game: taxes and card fines go into the pot in the middle.', `The next player to land here takes the whole pot.`]
          : ['The host can switch on the jackpot rule in the lobby: then taxes and fines pile up here for whoever lands next.'],
        facts: on ? [['Pot now', money(g.jackpot || 0)]] : [] };
    }
    case 'card': {
      const deck = THEME.decks[sq.deck]?.name || 'Card';
      const holders = g.players.filter((p) => !p.bankrupt && p.cards.includes(sq.deck));
      return { ...base, typeLabel: `${deck} card`, lead: `Take the top ${deck} card and do what it says.`,
        points: [
          sq.deck === 'pivot' ? 'Pivot cards mostly move you: to a company, a cloud, back a few squares, or to the lock-up.' : 'Funding Round cards are mostly money: a payout, a bill, or a fee to every player.',
          `A card that moves you past ${START_NAME} pays ${salary}. A "nearest cloud" card charges double rent there; a "nearest utility" card charges 10 times a fresh roll.`,
          `A get-out card is kept until you use it or trade it.`,
        ],
        status: holders.length ? `Holding a ${deck} get-out card: ${holders.map((p) => (p.id === you ? 'you' : p.name)).join(', ')}.` : null };
    }
    case 'tax':
      return { ...base, typeLabel: 'Bill to pay', lead: `Pay ${money(sq.amount)} to the bank.`, points: [sq.note || '', settings.jackpot ? 'Jackpot is on: this goes into the Coworking Café pot.' : ''].filter(Boolean) };
    case 'station': {
      const n = owner ? ownedOfType(g, owner.id, 'station').length : 0;
      return { ...base, typeLabel: 'Cloud', lead: owner ? `${Name(g, owner.id, you)} ${owner.id === you ? 'own' : 'owns'} it.${pr.mortgaged ? ' Mortgaged: no rent.' : ''}` : `For sale at ${money(sq.price)}.`,
        points: ['Rent grows with how many clouds the owner holds.', 'A "nearest cloud" card makes you pay double here.'],
        table: { caption: 'Rent by clouds owned', head: ['Owner holds', 'Rent'], rows: STATION_RENT.map((r, k) => ({ label: `${k + 1} cloud${k ? 's' : ''}`, value: money(r), on: !pr.mortgaged && n === k + 1 })) },
        facts: [['Price', money(sq.price)], ['Mortgage value', money(mortgageValue(sq))], ['Lift the mortgage', money(unmortgageCost(sq))]], status: pr.mortgaged ? 'Mortgaged: earns no rent.' : null };
    }
    case 'utility': {
      const n = owner ? ownedOfType(g, owner.id, 'utility').length : 0;
      return { ...base, typeLabel: 'Infra', lead: owner ? `${Name(g, owner.id, you)} ${owner.id === you ? 'own' : 'owns'} it.${pr.mortgaged ? ' Mortgaged: no rent.' : ''}` : `For sale at ${money(sq.price)}.`,
        points: ['Rent is the dice you rolled times 4, or times 10 when one player owns both infra squares.'],
        table: { caption: 'Rent by infra squares owned', head: ['Owner holds', 'Rent'], rows: UTILITY_TIMES.map((x, k) => ({ label: `${k + 1} infra square${k ? 's' : ''}`, value: `dice × ${x}`, on: !pr.mortgaged && n === k + 1 })) },
        facts: [['Price', money(sq.price)], ['Mortgage value', money(mortgageValue(sq))], ['Lift the mortgage', money(unmortgageCost(sq))]], status: pr.mortgaged ? 'Mortgaged: earns no rent.' : null };
    }
    case 'property': {
      const group = THEME.groups[sq.group];
      const set = THEME.squares.map((s, k) => [s, k]).filter(([s]) => s.group === sq.group).map(([, k]) => k);
      const held = owner ? set.filter((k) => g.props[k].owner === owner.id).length : 0;
      const full = owner && held === set.length;
      const level = pr.houses || 0;
      const rows = [
        { label: 'Base rent', value: money(sq.rent[0]), on: !pr.mortgaged && owner && !full && level === 0 },
        { label: 'Full set, no offices', value: money(sq.rent[0] * 2), on: !pr.mortgaged && full && level === 0 },
        ...[1, 2, 3, 4].map((k) => ({ label: `With ${levelWords(k)}`, value: money(sq.rent[k]), on: level === k })),
        { label: `With ${W.anHq}`, value: money(sq.rent[5]), on: level === 5 },
      ];
      return { ...base, typeLabel: `Company · ${group.name}`, band: group.color,
        lead: owner ? `${Name(g, owner.id, you)} ${owner.id === you ? 'own' : 'owns'} it${held > 1 ? ` (${held} of ${set.length} in the set)` : ''}.${pr.mortgaged ? ' Mortgaged: no rent.' : ''}` : `For sale at ${money(sq.price)}.`,
        points: [`Own all ${set.length} ${group.name} companies to double the base rent and start building ${W.offices}.`, `Build evenly across the set; four ${W.offices} on each, then an ${W.hq}.`],
        table: { caption: `Rent for ${sq.name}`, head: ['', 'Rent'], rows },
        facts: [
          ['Price', money(sq.price)],
          ['Office cost', `${money(sq.house)} each`],
          [`${W.hq} cost`, `${money(sq.house)} + 4 ${W.offices}`],
          ['Mortgage value', money(mortgageValue(sq))],
          ['Lift the mortgage', money(unmortgageCost(sq))],
          ...(owner ? [['Built', level ? levelWords(level) : 'Nothing yet']] : []),
        ],
        status: pr.mortgaged ? 'Mortgaged: earns no rent.' : null };
    }
    default:
      return { ...base, typeLabel: 'Square', lead: sq.note || '' };
  }
}

// The board guide: every kind of square in one list, for a first game.
export function boardGuide(g) {
  const sqName = (type) => THEME.squares.find((s) => s.type === type)?.name;
  return [
    { icon: 'go', title: sqName('start'), text: `Start. Collect ${money(THEME.salary)} each time you pass or land here.` },
    { icon: 'buy', title: 'Companies', text: THEME.setThreshold ? `Buy them, collect rent. Own ${THEME.setThreshold} of one colour to double their base rent and build ${W.offices}, then an ${W.hq}.` : `Buy them, collect rent. A full colour set doubles the rent and lets you build ${W.offices}, then an ${W.hq}.` },
    { icon: 'station', title: 'Clouds', text: 'Four of them. Rent 25, 50, 100 or 200 by how many the owner holds.' },
    { icon: 'utility', title: 'Infra', text: 'Two of them. Rent is the dice times 4, or times 10 with both.' },
    { icon: 'chance', title: `${THEME.decks.pivot.name} and ${THEME.decks.funding.name}`, text: 'Draw a card and do what it says: moves, payouts, bills, get-out cards.' },
    { icon: 'tax', title: 'Bills', text: `${THEME.squares.filter((s) => s.type === 'tax').map((s) => `${s.name} ${money(s.amount)}`).join(', ')}: paid to the bank.` },
    { icon: 'jail', title: sqName('jail'), text: `Just visiting, or locked in. Out by paying ${money(THEME.jailFine)}, a get-out card, or a double.` },
    { icon: 'parking', title: sqName('rest'), text: g?.settings?.jackpot ? 'Rest stop with a jackpot: taxes and fines pile up for whoever lands here.' : 'A free rest stop. Nothing happens.' },
    { icon: 'gotojail', title: sqName('gotojail') || 'Outage', text: `Go straight to the ${JAIL_NAME}. No salary.` },
  ];
}
