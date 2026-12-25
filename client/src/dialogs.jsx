// Build & mortgage, and the trade builder.
import { useMemo, useState } from 'react';
import { act, toast } from './net.js';
import {
  THEME, money, rentFor, buildProblem, sellProblem, mortgageProblem, unmortgageProblem, mortgageValue, unmortgageCost,
} from './theme.js';
import { Modal } from './bits.jsx';

export function describeSide(side) {
  const parts = [];
  if (side.cash) parts.push(money(side.cash));
  side.props.forEach((i) => parts.push(THEME.squares[i].name));
  if (side.cards) parts.push(`${side.cards} get-out card${side.cards > 1 ? 's' : ''}`);
  return parts.join(', ') || 'nothing';
}

const levelText = (pr) => (pr.mortgaged ? 'Mortgaged' : pr.houses === 5 ? 'Hotel' : pr.houses ? `${pr.houses} house${pr.houses > 1 ? 's' : ''}` : 'No buildings');

function groupOwned(g, pid) {
  const groups = new Map();
  THEME.squares.forEach((sq, i) => {
    const pr = g.props[i];
    if (!pr || pr.owner !== pid) return;
    const key = sq.group || sq.type;
    if (!groups.has(key)) groups.set(key, { key, name: sq.group ? THEME.groups[sq.group].name : sq.type === 'station' ? 'Clouds' : 'Infra', color: sq.group ? THEME.groups[sq.group].color : null, items: [] });
    groups.get(key).items.push(i);
  });
  return [...groups.values()];
}

export function ManageDialog({ open, onClose, g, you }) {
  const me = g.players.find((p) => p.id === you);
  const groups = useMemo(() => (me ? groupOwned(g, you) : []), [g, you, me]);
  const debt = g.debts.find((d) => d.from === you);
  const doIt = (type, i, why) => { if (why) { toast(why); return; } act({ type, square: i }); };
  return (
    <Modal open={open} onClose={onClose} title="Build & mortgage" wide
      footer={<button type="button" className="fo-btn fo-btn-primary" onClick={onClose}>Done</button>}>
      {me ? (
        <p className="manage-cash">
          Cash <b className="fo-num">{money(me.cash)}</b>
          {debt ? <> · you owe <b className="fo-num">{money(debt.amount)}</b>{debt.amount > me.cash ? <> (raise {money(debt.amount - me.cash)} more)</> : ' (you can pay now)'}</> : null}
          <span className="muted"> · Bank: {g.bank.houses} houses, {g.bank.hotels} hotels</span>
        </p>
      ) : null}
      {groups.length === 0 ? <p className="muted">You do not own anything yet. Buy squares you land on to build here.</p> : (
        <div className="manage">
          {groups.map((grp) => (
            <section key={grp.key} className="manage-group" style={{ '--band': grp.color || 'var(--fo-line-strong)' }} aria-label={`${grp.name} set`}>
              <h3 className="manage-gname"><span className="band-dot" aria-hidden="true" />{grp.name}</h3>
              <ul className="manage-list">
                {grp.items.map((i) => {
                  const sq = THEME.squares[i];
                  const pr = g.props[i];
                  const isProp = sq.type === 'property';
                  const b = isProp ? buildProblem(g, THEME, you, i) : 'n/a';
                  const s = isProp ? sellProblem(g, THEME, you, i) : 'n/a';
                  const m = pr.mortgaged ? unmortgageProblem(g, THEME, you, i) : mortgageProblem(g, THEME, you, i);
                  const reason = isProp && b && !pr.mortgaged && pr.houses < 5 ? b : null;
                  return (
                    <li key={i} className="manage-row">
                      <div className="manage-info">
                        <p className="manage-name">{sq.name}</p>
                        <p className="muted small">{levelText(pr)}{!pr.mortgaged && sq.type !== 'utility' ? ` · rent ${money(rentFor(g, THEME, i, 7))}` : ''}</p>
                        {reason ? <p className="manage-why">{reason}</p> : null}
                      </div>
                      <div className="manage-btns">
                        {isProp && (
                          <>
                            <button type="button" className="mbtn" aria-disabled={b ? 'true' : undefined} onClick={() => doIt('build', i, b)} aria-label={`Build on ${sq.name} for ${money(sq.house)}${b ? `. ${b}` : ''}`}>
                              <span className="mbtn-l">Build</span><span className="mbtn-v">{money(sq.house)}</span>
                            </button>
                            <button type="button" className="mbtn" aria-disabled={s ? 'true' : undefined} onClick={() => doIt('sell', i, s)} aria-label={`Sell one building on ${sq.name} for ${money(Math.floor(sq.house / 2))}${s ? `. ${s}` : ''}`}>
                              <span className="mbtn-l">Sell</span><span className="mbtn-v">+{money(Math.floor(sq.house / 2))}</span>
                            </button>
                          </>
                        )}
                        {pr.mortgaged ? (
                          <button type="button" className="mbtn" aria-disabled={m ? 'true' : undefined} onClick={() => doIt('unmortgage', i, m)} aria-label={`Lift the mortgage on ${sq.name} for ${money(unmortgageCost(sq))}${m ? `. ${m}` : ''}`}>
                            <span className="mbtn-l">Lift</span><span className="mbtn-v">{money(unmortgageCost(sq))}</span>
                          </button>
                        ) : (
                          <button type="button" className="mbtn" aria-disabled={m ? 'true' : undefined} onClick={() => doIt('mortgage', i, m)} aria-label={`Mortgage ${sq.name} for ${money(mortgageValue(sq))}${m ? `. ${m}` : ''}`}>
                            <span className="mbtn-l">Mortgage</span><span className="mbtn-v">+{money(mortgageValue(sq))}</span>
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      <p className="fine">Houses go up evenly across a set, and a set needs no mortgages to build. Selling gives back half the building cost. Mortgaging pays half the price; lifting it costs that plus 10%.</p>
    </Modal>
  );
}

function tradable(g, pid) {
  return THEME.squares.map((sq, i) => i).filter((i) => {
    const pr = g.props[i];
    if (!pr || pr.owner !== pid) return false;
    const sq = THEME.squares[i];
    if (sq.type === 'property') return !THEME.squares.some((s2, j) => s2.group === sq.group && g.props[j].houses > 0);
    return true;
  });
}

export function TradeDialog({ open, onClose, g, you }) {
  const me = g.players.find((p) => p.id === you);
  const others = g.players.filter((p) => !p.bankrupt && p.id !== you);
  const [to, setTo] = useState(null);
  const [give, setGive] = useState({ cash: '', props: [], cards: 0 });
  const [get, setGet] = useState({ cash: '', props: [], cards: 0 });
  const partner = others.find((p) => p.id === to) || others[0];
  const reset = () => { setGive({ cash: '', props: [], cards: 0 }); setGet({ cash: '', props: [], cards: 0 }); };
  if (!me) return null;

  const toggle = (side, setSide, i) => setSide({ ...side, props: side.props.includes(i) ? side.props.filter((x) => x !== i) : [...side.props, i] });
  const giveCash = Math.max(0, Math.floor(Number(give.cash) || 0));
  const getCash = Math.max(0, Math.floor(Number(get.cash) || 0));
  const empty = !giveCash && !getCash && !give.props.length && !get.props.length && !give.cards && !get.cards;
  const problem = !partner ? 'Nobody to trade with.' : giveCash > me.cash ? `You only have ${money(me.cash)}.` : getCash > partner.cash ? `${partner.name} only has ${money(partner.cash)}.` : empty ? 'Pick something to give or get.' : null;

  const submit = (e) => {
    e.preventDefault();
    if (problem) { toast(problem); return; }
    if (act({ type: 'proposeTrade', to: partner.id, give: { cash: giveCash, props: give.props, cards: give.cards }, get: { cash: getCash, props: get.props, cards: get.cards } })) {
      toast(`Offer sent to ${partner.name}.`, 'good');
      reset();
      onClose();
    }
  };

  const Side = ({ who, side, setSide, mine }) => {
    const props = tradable(g, who.id);
    return (
      <fieldset className="trade-side">
        <legend>{mine ? 'You give' : `You get from ${who.name}`}</legend>
        <label className="field">
          <span>Cash (has {money(who.cash)})</span>
          <input type="number" inputMode="numeric" min={0} max={who.cash} step={10} placeholder="0" value={side.cash}
            onChange={(e) => setSide({ ...side, cash: e.target.value })} />
        </label>
        <p className="trade-sub">Property</p>
        {props.length === 0 ? <p className="muted small">{mine ? 'You have' : `${who.name} has`} nothing tradable.</p> : (
          <div className="trade-chips">
            {props.map((i) => {
              const sq = THEME.squares[i];
              const on = side.props.includes(i);
              return (
                <button key={i} type="button" className="tchip" aria-pressed={on} onClick={() => toggle(side, setSide, i)}
                  style={{ '--band': sq.group ? THEME.groups[sq.group].color : 'var(--fo-line-strong)' }}>
                  <span className="band-dot" aria-hidden="true" />{sq.name}{g.props[i].mortgaged ? ' (mortgaged)' : ''}
                </button>
              );
            })}
          </div>
        )}
        {who.cards.length > 0 && (
          <label className="field inline">
            <span>Get-out cards</span>
            <select value={side.cards} onChange={(e) => setSide({ ...side, cards: Number(e.target.value) })}>
              {Array.from({ length: who.cards.length + 1 }, (_, k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
        )}
      </fieldset>
    );
  };

  return (
    <Modal open={open} onClose={onClose} title="Propose a trade" wide
      footer={(
        <>
          <button type="button" className="fo-btn ghost" onClick={onClose}>Cancel</button>
          <button type="submit" form="trade-form" className="fo-btn fo-btn-primary" aria-disabled={problem ? 'true' : undefined}>Send offer</button>
        </>
      )}>
      {others.length === 0 ? <p className="muted">Nobody else is left to trade with.</p> : (
        <form id="trade-form" onSubmit={submit} className="trade">
          <div className="trade-who" role="radiogroup" aria-label="Trade with">
            {others.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={partner?.id === p.id} className="who-btn" style={{ '--pc': p.color }}
                onClick={() => { setTo(p.id); setGet({ cash: '', props: [], cards: 0 }); }}>
                <span className="fo-dot" style={{ background: p.color }} aria-hidden="true" />{p.name}
              </button>
            ))}
          </div>
          <div className="trade-cols">
            {Side({ who: me, side: give, setSide: setGive, mine: true })}
            {partner ? Side({ who: partner, side: get, setSide: setGet, mine: false }) : null}
          </div>
          <p className="trade-summary" aria-live="polite">
            {problem || <>You give <b>{describeSide({ cash: giveCash, props: give.props, cards: give.cards })}</b> and get <b>{describeSide({ cash: getCash, props: get.props, cards: get.cards })}</b>.</>}
          </p>
          <p className="fine">Receiving a mortgaged property costs 10% of its mortgage at once. Sets with houses cannot be traded.</p>
        </form>
      )}
    </Modal>
  );
}
