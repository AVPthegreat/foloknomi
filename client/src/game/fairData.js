// v0.4.3 Fair play: the pure data behind the game screen's pieces (hand-over card, centre notes, boycott badges,
// the rules sheet sections). No React here, so the tests run it in node.
import { THEME, money } from '../theme.js';
import { unmortgageProblem } from '../rules/live.js';

const playerById = (g, id) => g.players.find((p) => p.id === id) || null;
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const nameOf = (i) => THEME.squares[i]?.name || 'a company';

// ---------- the hand-over card data (pure, tested) ----------
// What the receiver of a bankruptcy sees: counts, interest, and per mortgaged company whether "Lift now" can be offered.
export function handoverCard(g, you) {
  const h = g && g.handover;
  if (!h || h.to !== you) return null;
  const me = playerById(g, you);
  const owes = (g.debts || []).some((d) => d.from === you);
  const rows = (h.mortgaged || []).map((m) => {
    const pr = g.props[m.square];
    const still = !!pr && pr.owner === you && pr.mortgaged;
    const why = still ? (owes ? 'Pay what you owe first.' : unmortgageProblem(g, THEME, you, m.square)) : null;
    return { square: m.square, name: nameOf(m.square), interest: m.interest, lift: m.lift, lifted: !!pr && pr.owner === you && !pr.mortgaged, gone: !pr || pr.owner !== you, canLift: still && !why && !!me && me.cash >= m.lift, why };
  });
  const same = rows.length > 0 && rows.every((r) => r.lift === rows[0].lift);
  const n = (h.squares || []).length;
  const keep = h.keep !== false && !(h.interest > 0); // v0.4.3 "Keep inherited mortgages" (default): nothing charged at hand-over
  return {
    seq: h.seq, from: h.fromName, count: n, mortgagedCount: rows.length, keep, interest: h.interest || 0, interestPaid: !!h.interestPaid, cash: h.cash || 0,
    title: `You got ${plural(n, 'company', 'companies')} from ${h.fromName}`,
    lead: `You got ${plural(n, 'company', 'companies')} from ${h.fromName} (${rows.length} mortgaged)${h.cash > 0 ? ` and ${money(h.cash)} in cash` : ''}.`,
    interestLine: !rows.length ? null : keep
      ? 'Nothing to pay now: the mortgaged ones stay mortgaged until you lift them (mortgage value + 10%).'
      : `Interest due now: ${money(h.interest)} (10% of each mortgage)${h.interestPaid ? ', paid from your cash.' : ', owed: raise it like any debt.'}`,
    liftLine: !rows.length ? null : keep
      ? (same ? `Lift any of them now for ${money(rows[0].lift)} each, or keep them mortgaged and lift later at any time.` : 'Lift any of them now (the price is on each row), or keep them mortgaged and lift later at any time.')
      : (same ? `Lift any mortgage now for ${money(rows[0].lift)} each, or later at any time.` : 'Lift any mortgage now (the price is on each row), or later at any time.'),
    rows,
  };
}

// One short plain line for everyone else (and a pointer for the receiver), in the board centre, for the turn it happened.
export function handoverSummary(g, you) {
  const h = g && g.handover;
  if (!h || g.phase === 'over' || (g.turnNo || 0) - (h.turnNo || 0) > 1) return null;
  const n = (h.squares || []).length;
  const m = (h.mortgaged || []).length;
  const mNote = !m ? '' : h.interest > 0 ? ` (${m} mortgaged, ${money(h.interest)} interest due)` : ` (${m} mortgaged, nothing to pay now)`;
  if (h.to === you) return `You got ${plural(n, 'company', 'companies')} from ${h.fromName}${mNote}.`;
  return `${h.fromName} went bankrupt to ${h.toName}: ${h.toName} gets ${plural(n, 'company', 'companies')}${mNote}${h.cash > 0 ? ` and ${money(h.cash)}` : ''}.`;
}

// The CCI cut of this turn, in plain words.
export function cciSummary(g, you) {
  const c = g && g.cci;
  if (!c || g.phase === 'over' || c.turnNo !== (g.turnNo || 0)) return null;
  const who = (id) => (id === you ? 'you' : playerById(g, id)?.name || 'someone');
  return {
    title: 'CCI fair-rent rule',
    text: `${money(c.cut)} (20%) of the ${money(c.rent)} rent ${who(c.pid)} paid for ${nameOf(c.square)} went ${c.toPot ? 'into the café pot' : 'to the bank'}. ${who(c.owner) === 'you' ? 'You get' : `${who(c.owner)} gets`} ${money(c.rent - c.cut)}.`,
  };
}

// Boycotted companies, as board badges (merged with the café pot badge).
export function boycottBadges(g) {
  const out = {};
  if (!g || g.settings?.boycott !== true || !g.boycotts) return out;
  for (const [k, b] of Object.entries(g.boycotts)) {
    if (b.until == null || (g.turnNo || 0) > b.until) continue;
    out[k] = { text: 'Boycott', label: `boycotted: no rent this round (${(b.by || []).map((id) => playerById(g, id)?.name || '?').join(' and ')})` };
  }
  return out;
}

// ---------- every rule in one sheet ----------
// The game rules come from the theme's rulesText (split at its capital headings), the squares from the rules panel,
// the roll tables from the theme, and the Startup / Fair play rules from the engine with this room's ON/OFF.
const SKIP = /^(HOUSE RULES|FAIR PLAY)/;
export function rulesTextSections(text = THEME.rulesText || '') {
  const out = [];
  let cur = null;
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (/^[A-Z0-9 :.,'()+;\-ÉÈ{}]+$/.test(line) && /[A-Z]{3}/.test(line) && line.length < 90) {
      cur = { title: line.charAt(0) + line.slice(1).toLowerCase(), key: line, body: [] };
      out.push(cur);
    } else if (cur) cur.body.push(line);
  }
  return out.filter((s) => s.body.length && !SKIP.test(s.key) && !/THE RULES$/.test(s.key));
}
