// BuildDialog: build and sell offices and HQs on the colours you own three or more of, evenly, with the
// cost of each step, the rent it brings, and how many houses and hotels the bank has left.
// The rules match the engine: build evenly across your own companies of a colour, none of them mortgaged, 4 houses become a hotel (the 4 go
// back to the bank), selling returns half the cost, a hotel can be broken up only if the bank has 4 houses.
//
// Show it when: the player opens Build (allowed on any turn, not during an auction).
//
// Props
//   game, theme, you   room.game, shared/theme.js, your member id
//   onAct(action)      sends {t:'act', action}. This dialog sends exactly:
//                        { type: 'build', square }   one house (or the hotel) on that square
//                        { type: 'sell', square }    sell one level back for half its cost
//                      "On all" buttons send one build/sell per square, emptiest (or fullest) first, which
//                      the server accepts in order because each one keeps the set even.
//   error              latest server error text
//   onClose()          close
import Dialog, { ErrorNote, Levels } from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { words } from '../words.js';
import {
  HOTEL, buildProblem, dryRun, groupSquares, money, ownedInGroup, ownsSet, setNeed, playerOf, sellGain, sellProblem,
} from './rules.js';

// Whole-set step. Up: bring every square to the next even level (to the top level if the set is uneven,
// else one higher). Down: the same towards the bottom. Each step is run through the server's engine on a copy
// (dryRun), so the button is only enabled when every message in the batch will be accepted and the total is
// exactly what the server will charge or pay. Returns { order, target, total } or { why }.
export function planSet(game, theme, pid, group, dir) {
  let g = game;
  const squares = ownedInGroup(game, theme, pid, group);
  const levels = squares.map((i) => g.props[i].houses);
  const even = levels.every((h) => h === levels[0]);
  const target = dir > 0 ? (even ? levels[0] + 1 : Math.max(...levels)) : (even ? levels[0] - 1 : Math.min(...levels));
  if (target > HOTEL) return { why: 'All of these already have an HQ.' };
  if (target < 0) return { why: 'Nothing is built here.' };
  const order = [];
  let total = 0;
  const steps = squares.reduce((n, i) => n + Math.abs(target - g.props[i].houses), 0);
  for (let k = 0; k < steps; k += 1) {
    const left = squares.filter((i) => (dir > 0 ? g.props[i].houses < target : g.props[i].houses > target));
    if (!left.length) break; // an HQ the bank bought back as several levels can finish the step early
    const i = left.sort((a, b) => (dir > 0 ? g.props[a].houses - g.props[b].houses : g.props[b].houses - g.props[a].houses))[0];
    const why = dir > 0 ? buildProblem(g, theme, pid, i) : sellProblem(g, theme, pid, i);
    if (why) return { why: why === 'Not enough cash.' ? 'Not enough cash to build on all of them.' : why };
    const r = dryRun(g, theme, pid, { type: dir > 0 ? 'build' : 'sell', square: i });
    if (r.error) return { why: words(r.error) };
    total += Math.abs(r.cash);
    g = r.state;
    order.push(i);
  }
  return { order, target, total };
}
const levelName = (n) => (n === HOTEL ? 'an HQ' : `${n} office${n === 1 ? '' : 's'}`);

export default function BuildDialog({ game, theme, you, onAct, error, onClose }) {
  const me = playerOf(game, you);
  const m = (n) => money(theme, n);
  const groups = Object.keys(theme.groups).filter((g) => theme.squares.some((sq) => sq.type === 'property' && sq.group === g));
  const full = groups.filter((g) => ownsSet(game, theme, you, g));
  const partial = groups.filter((g) => !full.includes(g) && groupSquares(theme, g).some((i) => game.props[i].owner === you));
  const auction = game.phase === 'auction';

  return (
    <Dialog title="Build offices" eyebrow="Your colours" icon="build" onClose={onClose} size="md">
      <div className="fo-build-bank" aria-label="Bank supply">
        <div><span className="fo-dlg-k">Your cash</span><span className="fo-dlg-v fo-num">{m(me ? me.cash : 0)}</span></div>
        <div><span className="fo-dlg-k">Offices in the bank</span><span className="fo-dlg-v fo-num" data-low={game.bank.houses <= 4 ? '' : undefined}>{game.bank.houses}</span></div>
        <div><span className="fo-dlg-k">HQs in the bank</span><span className="fo-dlg-v fo-num" data-low={game.bank.hotels <= 2 ? '' : undefined}>{game.bank.hotels}</span></div>
      </div>
      {auction && <p className="fo-dlg-note" role="status">Building is paused until the auction finishes.</p>}

      {full.length === 0 && (
        <div className="fo-dlg-empty">
          <Icon name="build" size={28} />
          <p><b>{theme.setThreshold ? 'No colour set to build on yet.' : 'No full colour set yet.'}</b></p>
          <p>{theme.setThreshold ? `Own ${theme.setThreshold} companies of one colour to build on them. Trading is the fastest way to get there.` : 'Own every company in a colour set to build on it. Trading is the fastest way to finish a set.'}</p>
        </div>
      )}

      {full.map((group) => {
        const g = theme.groups[group];
        const squares = ownedInGroup(game, theme, you, group);
        const costs = squares.map((i) => theme.squares[i].house);
        const [lo, hi] = [Math.min(...costs), Math.max(...costs)];
        const up = planSet(game, theme, you, group, 1);
        const down = planSet(game, theme, you, group, -1);
        return (
          <section key={group} className="fo-build-set" aria-labelledby={`fo-bs-${group}`} style={{ '--band': g.color }}>
            <div className="fo-build-sethead">
              <span className="fo-build-swatch" style={{ background: g.color }} aria-hidden="true" />
              <h3 id={`fo-bs-${group}`} className="fo-build-setname">{g.name}</h3>
              <span className="fo-build-cost">{lo === hi ? m(lo) : `${m(lo)} to ${m(hi)}`} per office · sells for half</span>
            </div>
            <ul className="fo-build-rows">
              {squares.map((i) => {
                const sq = theme.squares[i];
                const pr = game.props[i];
                const b = buildProblem(game, theme, you, i);
                const s = sellProblem(game, theme, you, i);
                const nextRent = pr.houses < HOTEL ? sq.rent[pr.houses + 1] : null;
                const rentNow = pr.houses > 0 ? sq.rent[pr.houses] : sq.rent[0] * 2;
                const levelText = pr.houses === HOTEL ? 'HQ' : `${pr.houses} office${pr.houses === 1 ? '' : 's'}`;
                // v0.4.4: the real cost of the next level, from the engine (a dry run), shown before building
                const run = pr.houses < HOTEL ? dryRun(game, theme, you, { type: 'build', square: i }) : null;
                const cost = run && !run.error ? -run.cash : sq.house;
                const what = pr.houses === 4 ? 'HQ' : 'office';
                const costLine = `Build ${what} on ${sq.name}: ${m(cost)}`;
                return (
                  <li key={i} className="fo-build-row">
                    <div className="fo-build-prop">
                      <span className="fo-build-name">{sq.name}{pr.mortgaged && <span className="fo-tag-mini">Mortgaged</span>}</span>
                      <span className="fo-build-meta">
                        <Levels houses={pr.houses} />
                        <span className="fo-num">Rent {m(rentNow)}</span>
                        {nextRent != null && <span className="fo-build-next fo-num">next {m(nextRent)}</span>}
                      </span>
                    </div>
                    <div className="fo-build-btns">
                      <button
                        type="button"
                        className="fo-iconbtn fo-build-step"
                        disabled={!!s}
                        title={s || `Sell one for ${m(sellGain(game, theme, you, i))}`}
                        aria-label={`Sell ${pr.houses === HOTEL ? 'the HQ' : 'an office'} on ${sq.name} for ${m(sellGain(game, theme, you, i))}${s ? `. Not now: ${s}` : ''}`}
                        onClick={() => onAct({ type: 'sell', square: i })}
                      >
                        <Icon name="minus" size={18} />
                      </button>
                      <span className="fo-build-level fo-num" aria-label={`${sq.name}: ${levelText}`}>{pr.houses === HOTEL ? 'H' : pr.houses}</span>
                      <button
                        type="button"
                        className="fo-iconbtn fo-build-step fo-build-plus"
                        data-cost={pr.houses < HOTEL ? '' : undefined}
                        disabled={!!b}
                        title={b ? `${costLine}. ${b}` : costLine}
                        aria-label={`${costLine}${b ? `. Not now: ${b}` : ''}`}
                        onClick={() => onAct({ type: 'build', square: i })}
                      >
                        <Icon name="plus" size={16} />
                        {pr.houses < HOTEL ? <span className="fo-build-price fo-num" aria-hidden="true">{what === 'HQ' ? 'HQ ' : ''}{m(cost)}</span> : null}
                      </button>
                    </div>
                    {b && !s && pr.houses < HOTEL && <p className="fo-build-why">{b}</p>}
                  </li>
                );
              })}
            </ul>
            <div className="fo-build-setbtns">
              {!down.why && (
                <button type="button" className="fo-btn fo-btn-ghost fo-btn-sm" onClick={() => down.order.forEach((i) => onAct({ type: 'sell', square: i }))}>
                  <Icon name="minus" size={16} />Sell to {levelName(down.target)} (+{m(down.total)})
                </button>
              )}
              <button type="button" className="fo-btn fo-btn-soft fo-btn-sm" disabled={!!up.why} aria-describedby={up.why ? `fo-bs-${group}-why` : undefined} onClick={() => up.order.forEach((i) => onAct({ type: 'build', square: i }))}>
                <Icon name="plus" size={16} />{up.why ? 'Build on all' : `Build to ${levelName(up.target)} each, total ${m(up.total)}`}
              </button>
              {up.why && <p id={`fo-bs-${group}-why`} className="fo-build-setwhy">{up.why}</p>}
            </div>
          </section>
        );
      })}

      {partial.length > 0 && (
        <section className="fo-build-partial" aria-labelledby="fo-bs-partial">
          <h3 id="fo-bs-partial" className="fo-dlg-subhead">On the way to 3</h3>
          <ul className="fo-build-partial-list">
            {partial.map((group) => {
              const need = setNeed(theme, group);
              const mine = ownedInGroup(game, theme, you, group).length;
              const color = theme.groups[group].color;
              return (
                <li key={group}>
                  <span className="fo-build-pips" aria-hidden="true">
                    {Array.from({ length: need }, (_, k) => <span key={k} style={k < mine ? { background: color, borderColor: color } : { borderColor: color }} />)}
                  </span>
                  <span className="fo-truncate">{theme.groups[group].name}</span>
                  <span className="fo-build-partial-n fo-num">{mine} of {need}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <ErrorNote message={error} />
    </Dialog>
  );
}
