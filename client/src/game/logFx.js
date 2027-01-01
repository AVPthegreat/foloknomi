// The board centre plays the server's fx one "beat" at a time (useGameFx). Our engine sends fx for the dice, the walk,
// cards, jail, building and trades, and tells the rest (rent, tax, buying, auctions, passing Start, the café pot, whose
// turn) in its log only. This turns those log lines into the same beats, so the centre still tells the whole story.
// An engine that narrates in fx itself (it sends 'turn' or 'rent' fx) switches this off.
// Input: log lines newer than the last beat ({seq, text, kind}) and the game. Output: fx-shaped beats, in seq order.
import { THEME } from '../theme.js';

const NARRATES = new Set(['turn', 'rent', 'tax', 'buy', 'pass']);
export const engineNarrates = (fx) => (fx || []).some((f) => NARRATES.has(f.kind));

const cash = (t) => Number(String(t).replace(/[^\d]/g, '')) || 0;

export function logBeats(lines, g) {
  const pid = (name) => g.players.find((p) => p.name === name)?.id;
  const at = (name, type) => THEME.squares.findIndex((s) => s.name === name && (!type || s.type === type));
  const out = [];
  for (const l of lines) {
    const t = String(l.text || '');
    const seq = l.seq;
    let m;
    if ((m = /^(.+) buys (.+) for (\S+)\.$/.exec(t)) && pid(m[1]) && at(m[2]) >= 0) out.push({ seq, kind: 'buy', pid: pid(m[1]), square: at(m[2]), amount: cash(m[3]) });
    else if ((m = /^(.+) wins (.+) at auction for (\S+)\.$/.exec(t)) && pid(m[1]) && at(m[2]) >= 0) out.push({ seq, kind: 'won', pid: pid(m[1]), square: at(m[2]), amount: cash(m[3]) });
    else if ((m = /^(.+) pays (\S+) rent to (.+) for (.+)\.$/.exec(t)) && pid(m[1]) && at(m[4]) >= 0) out.push({ seq, kind: 'rent', pid: pid(m[1]), to: pid(m[3]), square: at(m[4]), amount: cash(m[2]) });
    else if ((m = /^(.+) pays (\S+) for (.+)\.$/.exec(t)) && pid(m[1]) && at(m[3], 'tax') >= 0) out.push({ seq, kind: 'tax', pid: pid(m[1]), square: at(m[3], 'tax'), amount: cash(m[2]) });
    else if ((m = /^(.+) passes (.+) and collects (\S+)\.$/.exec(t)) && pid(m[1])) out.push({ seq, kind: 'pass', pid: pid(m[1]), amount: cash(m[3]), landed: false });
    else if ((m = /^(.+) takes the (\S+) pot at (.+)\.$/.exec(t)) && pid(m[1])) out.push({ seq, kind: 'rest', pid: pid(m[1]), pot: cash(m[2]), skip: false });
    else if ((m = /^(.+) lands on their own (.+)\.$/.exec(t)) && pid(m[1]) && at(m[2]) >= 0) out.push({ seq, kind: 'own', pid: pid(m[1]), square: at(m[2]) });
    else if ((m = /^(.+) goes to auction\.$/.exec(t)) && at(m[1]) >= 0) out.push({ seq, kind: 'auction', square: at(m[1]) });
    else if ((m = /^No bids\. (.+) stays with the bank\.$/.exec(t)) && at(m[1]) >= 0) out.push({ seq, kind: 'nobids', square: at(m[1]) });
    else if ((m = /^(.+)'s turn\.$/.exec(t)) && pid(m[1])) out.push({ seq, kind: 'turn', pid: pid(m[1]) });
  }
  return out;
}

// One list in play order. The engine logs "passes Start" just before the walk it belongs to: play it after that walk.
export function inPlayOrder(list) {
  const out = [...list].sort((a, b) => a.seq - b.seq);
  for (let k = 0; k < out.length; k += 1) {
    const f = out[k];
    if (f.kind !== 'pass' || f.moved) continue;
    const w = out.findIndex((x, j) => j > k && x.kind === 'move' && x.pid === f.pid);
    if (w < 0) continue;
    out.splice(k, 1);
    out.splice(w, 0, { ...f, moved: true, landed: out[w - 1].to === 0 });
    k -= 1;
  }
  return out;
}
