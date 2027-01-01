// What a square is and how it works, in plain words: the content of the square sheet. Pure (no React).
import { THEME, money, JAIL_NAME, START_NAME, mortgageValue, unmortgageCost, ownsSet, ownedInGroup, setNeed } from '../theme.js';
import { W, levelWords } from '../words.js';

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
      return { ...base, typeLabel: 'Corner · rest stop', lead: settings.restSkip ? 'The rest house: land here and miss your next turn.' : 'A free rest stop: nothing happens here.',
        points: on
          ? ['Jackpot is on in this game: taxes and card fines go into the pot in the middle.', `The next player to land here takes the whole pot.`]
          : ['The host can switch on the jackpot rule in the lobby: then taxes and fines pile up here for whoever lands next.'],
        facts: on ? [['Pot now', money(g.jackpot || 0)]] : [] };
    }
    case 'card': {
      const deck = THEME.decks[sq.deck]?.name || 'Card';
      const holders = g.players.filter((p) => !p.bankrupt && p.cards.includes(sq.deck));
      const rows = THEME.rollTables?.[sq.deck];
      if (Array.isArray(rows) && rows.length) {
        const last = g.tableRoll && g.tableRoll.deck === sq.deck ? g.tableRoll.total : null;
        return { ...base, typeLabel: `${deck} · roll table`, lead: `The dice total that brought you here picks the row. Moved here by a card? Roll two dice for it.`,
          points: [`7 is the most likely row (6 in 36), 2 and 12 the rarest (1 in 36 each).`, `A move forward past ${START_NAME} pays ${salary}.`, 'A Hotfix card is kept until you use it or trade it.'],
          rollTable: { caption: `${deck}: what each roll does`, rows: rows.map((r) => ({ roll: r.roll, title: r.title, text: r.text, on: r.roll === last })) },
          status: holders.length ? `Holding a ${deck} Hotfix card: ${holders.map((p) => (p.id === you ? 'you' : p.name)).join(', ')}.` : null };
      }
      return { ...base, typeLabel: `${deck} card`, lead: `Take the top ${deck} card and do what it says.`,
        points: [
          sq.deck === 'pivot' ? 'Pivot cards mostly move you: to a company, a cloud, back a few squares, or to the lock-up.' : 'Funding Round cards are mostly money: a payout, a bill, or a fee to every player.',
          `A card that moves you past ${START_NAME} pays ${salary}. A "nearest cloud" card charges double rent there; a "nearest utility" card charges ${THEME.nearestUtilityTimes} times a fresh roll.`,
          `A get-out card is kept until you use it or trade it.`,
        ],
        status: holders.length ? `Holding a ${deck} get-out card: ${holders.map((p) => (p.id === you ? 'you' : p.name)).join(', ')}.` : null };
    }
    case 'tax':
      return { ...base, typeLabel: 'Bill to pay', lead: `Pay ${money(sq.amount)} to the bank.`, points: [sq.note || '', settings.jackpot ? 'Jackpot is on: this goes into the Coworking Café pot.' : ''].filter(Boolean) };
    case 'station': {
      const n = owner ? ownedOfType(g, owner.id, 'station').length : 0;
      return { ...base, typeLabel: 'Cloud · no colour', band: THEME.groups.station.color, lead: owner ? `${Name(g, owner.id, you)} ${owner.id === you ? 'own' : 'owns'} it.${pr.mortgaged ? ' Mortgaged: no rent.' : ''}` : `For sale at ${money(sq.price)}.`,
        points: ['Rent grows with how many clouds the owner holds. Nothing can be built here.', 'A "nearest cloud" card makes you pay double here.'],
        table: { caption: 'Rent by clouds owned', head: ['Owner holds', 'Rent'], rows: THEME.stationRent.map((r, k) => ({ label: `${k + 1} cloud${k ? 's' : ''}`, value: money(r), on: !pr.mortgaged && n === k + 1 })) },
        facts: [['Price', money(sq.price)], ['Mortgage value', money(mortgageValue(sq))], ['Lift the mortgage', money(unmortgageCost(sq))]], status: pr.mortgaged ? 'Mortgaged: earns no rent.' : null };
    }
    case 'utility': {
      const n = owner ? ownedOfType(g, owner.id, 'utility').length : 0;
      return { ...base, typeLabel: 'Infra · no colour', band: THEME.groups.utility.color, lead: owner ? `${Name(g, owner.id, you)} ${owner.id === you ? 'own' : 'owns'} it.${pr.mortgaged ? ' Mortgaged: no rent.' : ''}` : `For sale at ${money(sq.price)}.`,
        points: [`Rent is the dice you rolled times ${THEME.utilityTimes[0]}, or times ${THEME.utilityTimes[1]} when one player owns both. Nothing can be built here.`],
        table: { caption: 'Rent by infra squares owned', head: ['Owner holds', 'Rent'], rows: THEME.utilityTimes.map((x, k) => ({ label: `${k + 1} infra square${k ? 's' : ''}`, value: `dice × ${x}`, on: !pr.mortgaged && n === k + 1 })) },
        facts: [['Price', money(sq.price)], ['Mortgage value', money(mortgageValue(sq))], ['Lift the mortgage', money(unmortgageCost(sq))]], status: pr.mortgaged ? 'Mortgaged: earns no rent.' : null };
    }
    case 'property': {
      const group = THEME.groups[sq.group];
      const need = setNeed(THEME, sq.group);
      const held = owner ? ownedInGroup(g, THEME, owner.id, sq.group).length : 0;
      const full = owner && ownsSet(g, THEME, owner.id, sq.group);
      const level = pr.houses || 0;
      const rows = [
        { label: 'Base rent', value: money(sq.rent[0]), on: !pr.mortgaged && owner && !full && level === 0 },
        { label: `With ${need} ${group.name}, no offices`, value: money(sq.rent[0] * 2), on: !pr.mortgaged && full && level === 0 },
        ...[1, 2, 3, 4].map((k) => ({ label: `With ${levelWords(k)}`, value: money(sq.rent[k]), on: level === k })),
        { label: `With ${W.anHq}`, value: money(sq.rent[5]), on: level === 5 },
      ];
      return { ...base, typeLabel: `Company · ${group.name}`, band: group.color,
        lead: owner ? `${Name(g, owner.id, you)} ${owner.id === you ? 'own' : 'owns'} it${held > 1 ? ` (and ${held - 1} more ${group.name})` : ''}.${pr.mortgaged ? ' Mortgaged: no rent.' : ''}` : `For sale at ${money(sq.price)}.`,
        points: [`Own any ${need} ${group.name} companies to double the base rent and start building ${W.offices}.`, `Build evenly across your ${group.name} companies; four ${W.offices} on each, then an ${W.hq}.`],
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
    { icon: 'buy', title: 'Companies', text: `Buy them, collect rent. Four colours. Own ${THEME.setThreshold || 3} of one colour to double their base rent and build ${W.offices}, then an ${W.hq}.` },
    { icon: 'station', title: 'Clouds', text: `No colour, no building. Rent ${THEME.stationRent.join(', ')} by how many the owner holds.` },
    { icon: 'utility', title: 'Infra', text: `No colour, no building. Rent is the dice times ${THEME.utilityTimes[0]}, or times ${THEME.utilityTimes[1]} with both.` },
    { icon: 'chance', title: `${THEME.decks.pivot.name} and ${THEME.decks.funding.name}`, text: 'Draw a card and do what it says: moves, payouts, bills, get-out cards.' },
    { icon: 'tax', title: 'Bills', text: `${THEME.squares.filter((s) => s.type === 'tax').map((s) => `${s.name} ${money(s.amount)}`).join(', ')}: paid to ${g?.settings?.jackpot ? `the ${sqName('rest')} pot` : 'the bank'}.` },
    { icon: 'jail', title: sqName('jail'), text: `Just visiting, or locked in. Out by paying ${money(THEME.jailFine)}, a get-out card, or a double.` },
    { icon: 'parking', title: sqName('rest'), text: `${g?.settings?.restSkip ? 'Rest house: miss your next turn.' : 'A free rest stop.'}${g?.settings?.jackpot ? ' Taxes and fines pile up for whoever lands here.' : ''}` },
    { icon: 'gotojail', title: sqName('gotojail') || 'Outage', text: `Go straight to the ${JAIL_NAME}. No salary.` },
  ];
}

// ---------- the rules card of a square (theme.rulesPanel), for the square popup and "How to play" ----------
// Which rulesPanel entry explains a square: by its type (and deck), else by a matching title.
const RULE_OF_TYPE = { start: 'launch', rest: 'cafe', jail: 'server_room', gotojail: 'outage', tax: 'tax', property: 'colours', station: 'clouds', utility: 'infra' };
const RULE_ICON = { launch: 'go', cafe: 'parking', server_room: 'jail', outage: 'gotojail', pivot: 'chance', funding: 'chest', tax: 'tax', colours: 'buy', clouds: 'station', infra: 'utility' };
const RULE_TONE = { launch: 'ok', cafe: 'warm', server_room: 'bad', outage: 'bad', pivot: 'pivot', funding: 'funding', tax: 'bad', colours: 'ink', clouds: 'ink', infra: 'ink' };

// Every rule, in board order: the theme's rules panel, plus clouds and infra (the theme has no entry for them).
export function allRules(g) {
  const list = Array.isArray(THEME.rulesPanel) ? THEME.rulesPanel.filter((r) => r && r.title && r.text) : [];
  const rows = list.map((r) => ({ id: String(r.id || r.title), title: r.title, text: r.text }));
  const has = (id) => rows.some((r) => r.id === id);
  const guide = boardGuide(g);
  if (!rows.length) return guide.filter((r) => r.title).map((r) => ({ id: r.title, title: r.title, text: r.text, icon: r.icon, tone: 'ink' }));
  if (!has('clouds') && THEME.squares.some((s) => s.type === 'station')) rows.push({ id: 'clouds', title: 'Clouds', text: `Rent is ${THEME.stationRent.map((r) => money(r)).join(', ')} by how many clouds the owner holds. No colour, and nothing can be built on them. A "next cloud" card charges double rent.` });
  if (!has('infra') && THEME.squares.some((s) => s.type === 'utility')) rows.push({ id: 'infra', title: 'Utilities', text: `Rent is the dice roll times ${THEME.utilityTimes[0]}, or times ${THEME.utilityTimes[1]} when one player owns both. No colour, and nothing can be built on them.` });
  return rows.map((r) => ({ ...r, icon: RULE_ICON[r.id] || 'info', tone: RULE_TONE[r.id] || 'ink' }));
}

export function ruleForSquare(g, i) {
  const sq = THEME.squares[i];
  if (!sq) return null;
  const rows = allRules(g);
  const id = sq.type === 'card' ? sq.deck : RULE_OF_TYPE[sq.type];
  return rows.find((r) => r.id === id) || rows.find((r) => r.title === sq.name) || null;
}

// Split a rule into plain text and amounts (money and counts), so the amounts can be set in bold.
export function ruleParts(text) {
  return String(text || '').split(/(₹\s?[\d,]+|\b\d+(?:,\d{3})*%?)/).filter((s) => s !== '').map((s) => ({ s, bold: /^(₹|\d)/.test(s) }));
}
