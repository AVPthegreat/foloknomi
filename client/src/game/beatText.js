// What each game event says in the centre of the board: which square or event it is, what happened, and what comes next.
// Input: one engine fx. Output: { eyebrow, main, sub, color?, icon?, mood, sound } or null when there is nothing to say.
import { THEME, JAIL_NAME, START_NAME, money, cardParts } from '../theme.js';
import { W } from '../words.js';

export function beatText(f, g, you) {
  const P = (id) => g.players.find((p) => p.id === id);
  const own = f.pid === you;
  const name = P(f.pid)?.name || 'Someone';
  const s = (me, they) => (own ? `You ${me}` : `${name} ${they}`); // "You pay" / "Asha pays"
  const other = (id) => (id === you ? 'you' : P(id)?.name || 'the bank');
  const sq = f.square != null ? THEME.squares[f.square] : null;
  const band = sq?.group ? THEME.groups[sq.group].color : sq && THEME.groups[sq.type]?.color;
  const rest = THEME.squares[20].name;
  const taxPot = g.settings.jackpot ? `the ${rest} pot` : 'the bank';
  const fine = money(THEME.jailFine);
  switch (f.kind) {
    case 'pass': return f.landed
      ? { icon: 'go', eyebrow: START_NAME, main: `${s('collect', 'collects')} ${money(f.amount)}`, sub: 'This is the start square. You get this every time you land here or go past.', mood: 'happy', sound: 'salary' }
      : { icon: 'go', eyebrow: `Past ${START_NAME}`, main: `${s('collect', 'collects')} ${money(f.amount)}`, sub: 'Paid once every lap.', mood: 'happy', sound: 'salary' };
    case 'card': {
      const c = f.title ? { title: f.title, text: f.text } : cardParts(f.deck, f.card, f.text);
      const roll = f.roll ? ` · ${f.dice ? `fresh roll ${f.dice[0]}+${f.dice[1]} = ${f.roll}` : `roll ${f.roll}`}` : ' card';
      return { icon: f.deck === 'pivot' ? 'chance' : 'chest', eyebrow: `${THEME.decks[f.deck].name}${roll} · ${name}`, main: c.title, sub: c.text, mood: 'think', sound: 'card' };
    }
    case 'tax': return { icon: 'tax', eyebrow: sq.name, main: `${s('pay', 'pays')} ${money(f.amount)}`, sub: `A bill square: whoever lands here pays ${money(f.amount)} to ${taxPot}.`, mood: 'sad', sound: 'tax' };
    case 'rest': return { icon: 'parking', eyebrow: rest, main: f.skip ? s('take a break', 'takes a break') : s('stop for coffee', 'stops for coffee'),
      sub: `${f.pot ? `${own ? 'You collect' : 'They collect'} the ${money(f.pot)} pot. ` : ''}${f.skip ? `Nothing to pay, but ${own ? 'you miss your' : 'they miss their'} next turn.` : 'Nothing to pay, nothing to do.'}`, mood: 'rest', sound: 'rest' };
    case 'outage': return { icon: 'gotojail', eyebrow: 'Outage!', main: s('broke production', 'broke production'), sub: `Anyone who lands here goes straight to the ${JAIL_NAME}.`, mood: 'scared', sound: 'outage' };
    case 'triples': return { icon: 'dice', eyebrow: 'Three doubles in a row', main: s('went too fast', 'went too fast'), sub: `The third double in one turn sends you to the ${JAIL_NAME}.`, mood: 'scared', sound: 'outage' };
    case 'jail': return { icon: 'jail', eyebrow: JAIL_NAME, main: own ? 'You are locked in' : `${name} is locked in`,
      sub: own ? `No ${START_NAME} money, and this turn is over. Next turn: roll a double, pay ${fine}, or use a get-out card.` : 'Out with a double, a fine, or a get-out card.', mood: 'jail', sound: 'jail' };
    case 'visit': return { icon: 'jail', eyebrow: JAIL_NAME, main: own ? 'You are just visiting' : `${name} is just visiting`, sub: 'Not locked in. Nothing to pay, and play goes on as normal.', mood: 'idle', sound: 'soft' };
    case 'stuck': return { icon: 'jail', eyebrow: `${JAIL_NAME} · try ${f.tries} of 3`, main: own ? 'No double. You stay locked in' : `No double. ${name} stays locked in`,
      sub: own ? `Try again next turn, or pay ${fine}. After the third miss you must pay.` : 'Turn over.', mood: 'jail', sound: 'stuck' };
    case 'freed': return { icon: 'go', eyebrow: JAIL_NAME, main: own ? 'You are out' : `${name} is out`,
      sub: { double: 'A double opens the door. Moving by the dice.', third: `Third miss: the ${money(f.amount || 0)} fine is due, then on by the dice.`, fine: `Paid the ${money(f.amount || 0)} fine. Now roll as normal.`, card: 'Used a get-out card. Now roll as normal.' }[f.how], mood: 'happy', sound: 'freed' };
    case 'miss': return { icon: 'parking', eyebrow: rest, main: s('miss this turn', 'misses this turn'), sub: 'Still resting. Back in play next round.', mood: 'rest', sound: 'rest' };
    case 'rent': return { band, square: f.square, eyebrow: `Rent · ${sq.name}`, main: `${s('pay', 'pays')} ${other(f.to)} ${money(f.amount)}`, sub: f.to === you ? 'They landed on your ticket.' : `${P(f.to)?.name || 'Someone'} owns this ticket.`, mood: 'sad', gain: f.to, sound: f.to === you ? 'cash' : 'pay' };
    case 'own': return { band, square: f.square, eyebrow: sq.name, main: own ? 'This one is yours' : `${name} owns this one`, sub: 'No rent to pay on your own ticket.', mood: 'happy', sound: 'soft' };
    case 'norent': return { band, square: f.square, eyebrow: sq.name, main: 'No rent today', sub: `${f.to === you ? 'You have' : `${P(f.to)?.name || 'The owner'} has`} mortgaged this ticket, so it earns nothing.`, mood: 'happy', sound: 'soft' };
    case 'locked': return { band, square: f.square, eyebrow: sq.name, main: s('cannot buy this yet', 'cannot buy this yet'), sub: `First-lap rule: go past ${START_NAME} once, then you can buy.`, mood: 'idle', sound: 'soft' };
    case 'nobuildings': return { icon: 'build', eyebrow: 'Card', main: 'Nothing to pay', sub: `${own ? 'You have' : `${name} has`} no ${W.offices} yet, so this bill is zero.`, mood: 'happy', sound: 'good' };
    case 'owes': return { icon: 'tax', eyebrow: 'Short of cash', main: `${s('owe', 'owes')} ${other(f.to)} ${money(f.amount)}`, sub: own ? `Sell ${W.offices}, mortgage a ticket or trade to raise it.` : 'Raising the money now.', mood: 'sad', sound: 'stuck' };
    case 'auction': return { band, square: f.square, eyebrow: 'Auction', main: sq.name, sub: 'Highest bid takes it.', mood: 'think', sound: 'auction' };
    case 'nobids': return { band, square: f.square, eyebrow: 'Auction over', main: 'No bids', sub: `${sq.name} stays with the bank.`, mood: 'idle', sound: 'nobids' };
    case 'buy': case 'won': return { buy: true, square: f.square, amount: f.amount, verb: f.kind === 'won' ? 'won' : 'bought', mood: 'happy', sound: f.kind };
    case 'trade': return { icon: 'trade', eyebrow: 'Trade done', main: `${P(f.a)?.id === you ? 'You' : P(f.a)?.name} and ${other(f.b)}`, sub: 'Tickets and cash have changed hands.', mood: 'trade', gain: f.a, sound: 'trade' };
    case 'tradeNo': return { icon: 'trade', eyebrow: 'Trade', main: 'Offer turned down', sub: `${f.to === you ? 'You' : P(f.to)?.name} said no to ${own ? 'your' : `${name}'s`} offer.`, mood: 'sad', sound: 'tradeNo' };
    case 'build': return { band: THEME.groups[THEME.squares[f.square].group].color, square: f.square, eyebrow: 'Building', main: `${s('build', 'builds')} at ${sq.name}`, sub: 'The rent here goes up.', mood: 'happy', sound: 'build' };
    case 'sellb': return { band, square: f.square, eyebrow: 'Sale', main: `${s('sell', 'sells')} ${W.offices} at ${sq.name}`, sub: `For ${money(f.amount)}.`, mood: 'idle', sound: 'sell' };
    case 'mortgage': return { band, square: f.square, eyebrow: 'Mortgage', main: `${s('mortgage', 'mortgages')} ${sq.name}`, sub: `For ${money(f.amount)}. It earns no rent for now.`, mood: 'think', sound: 'mortgage' };
    case 'unmortgage': return { band, square: f.square, eyebrow: 'Mortgage paid off', main: sq.name, sub: 'It earns rent again.', mood: 'happy', sound: 'unmortgage' };
    case 'out': return { icon: 'close', eyebrow: 'Out of the game', main: own ? 'You are out of the game' : `${name} is out of the game`, sub: 'Everything they had goes to whoever they owed, or back to the bank.', mood: 'out', sound: 'out' };
    default: return null;
  }
}
