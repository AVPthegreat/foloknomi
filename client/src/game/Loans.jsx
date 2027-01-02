// v0.4.5: loans between players (ask the table, offers side by side, counters, repay), the Bank chip (limited bank:
// reserve, low / broke, IOUs, bonds) with the café pot next to it, and the Bank sheet. The server checks every action.
// v0.4.7: a request pledges one or more companies (tick chips); asks, offers and loans list every pledged name.
import { useState } from 'react';
import { Modal, useNow } from '../bits.jsx';
import { act } from '../net.js';
import { THEME, money } from '../theme.js';
import { Icon } from '../dialogs/icons.jsx';
import { bandOf, readableOn } from '../dialogs/rules.js';
import {
  ploanTerms, askOffers, askProblem, offerProblem, pledgeProblem, pledgesOf, pledgeNames, pledgedTo, loansOwed, loansOut, creditOf, bankView, bondProblem,
  PLOAN_MIN, PLOAN_MAX, PLOAN_STEP, PLOAN_RATE_MAX, PLOAN_ROUNDS_MAX, PLOAN_COUNTERS, BOND_STEP, BOND_RATE, BOND_ROUNDS,
} from '../../../shared/engine.js';

const nameOf = (g, id) => g.players.find((p) => p.id === id)?.name || 'someone';
const on = (g, k) => g?.settings?.[k] === true;
// " · Zomato, Google pledged" for an ask, offer or loan ('' when nothing is pledged)
const pledgedLine = (x) => { const list = pledgesOf(x); return list.length ? ` · ${pledgeNames(THEME, list)} pledged` : ''; };
const worthOf = (list) => list.reduce((n, i) => n + ((THEME.squares[i] && THEME.squares[i].price) || 0), 0);
// why a company cannot be pledged now, in two or three words (the full reason is its title)
const notNow = (g, i) => (g.props[i].mortgaged ? 'mortgaged' : pledgedTo(g, i) ? 'pledged' : 'offices on its colour');
const secsLeft = (room, id, now, skew = 0) => {
  const d = room?.loanDeadlines?.[id];
  return d ? Math.max(0, Math.ceil((d - skew - now) / 1000)) : null;
};

// How many loan things wait on you (offers on your request, counters to answer, requests to answer, an overdue).
export function loansBadge(g, you) {
  if (!g || g.phase === 'over') return 0;
  let n = 0;
  const mine = (g.loanAsks || []).find((a) => a.from === you);
  if (mine) n += (g.loanOffers || []).filter((o) => o.ask === mine.id).length;
  n += (g.loanOffers || []).filter((o) => o.lender === you && o.counter).length;
  n += (g.loanAsks || []).filter((a) => a.from !== you && !a.answered.includes(you)).length;
  n += loansOwed(g, you).filter((l) => l.overdue > 0).length;
  return n;
}

// ---------- the Bank chip (always beside the turn header) ----------
export function BankChip({ g, onOpen }) {
  const v = bankView(g);
  const pot = g.settings?.jackpot ? money(g.jackpot || 0) : null;
  const label = !v.limited ? 'Bank: unlimited' : v.state === 'broke' ? `Bank broke${v.owes ? ` · owes ${money(v.owes)}` : ''}` : `Bank ${money(v.reserve)}${v.state === 'low' ? ' · Low' : ''}`;
  const pct = v.limited && v.start ? Math.max(0, Math.min(100, Math.round((v.reserve / v.start) * 100))) : 100;
  return (
    <div className="bank-row">
      <button type="button" className="bank-chip" data-state={v.limited ? v.state : 'unlimited'} onClick={onOpen}
        aria-label={`${label}. Open the bank sheet.`}>
        <span className="bank-chip-text fo-num">{label}</span>
        {v.limited ? <span className="bank-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span> : null}
      </button>
      {pot ? <span className="pot-chip fo-num" aria-label={`Café pot ${pot}`}>Café pot {pot}</span> : null}
    </div>
  );
}

export function BankSheet({ g, you, onClose }) {
  const v = bankView(g);
  const me = g.players.find((p) => p.id === you);
  const [amt, setAmt] = useState(String(BOND_STEP));
  const n = Math.floor(Number(amt));
  const why = v.sale ? bondProblem(g, you, n) : null;
  return (
    <Modal open onClose={onClose} title="The bank" footer={<button type="button" className="btn" onClick={onClose}>Close</button>}>
      <div className="bank-sheet">
        {!v.limited ? (
          <p>The bank is unlimited in this game: it always pays salaries and winnings. (The host can switch on <b>Limited bank</b> for a new game.)</p>
        ) : (
          <>
            <p className="bank-big" data-state={v.state}>
              <b className="fo-num">{money(v.reserve)}</b> in reserve
              {v.state === 'low' ? <span className="bank-tag">Low</span> : v.state === 'broke' ? <span className="bank-tag">Broke</span> : null}
            </p>
            <p className="muted small">Started with {money(v.start)} after paying everyone. Safety level {money(v.safety)}. It pays salaries and winnings from this; when it runs out it pays IOUs, paid first when money comes back. Mortgages and office sales are always paid.</p>
            {g.settings?.jackpot && v.state === 'broke' ? <p className="note">The café pot is paused while the bank is broke: taxes and fees go to the bank.</p> : null}
            <h3 className="loan-h">IOUs the bank owes</h3>
            {v.ious.length ? (
              <ol className="loan-list">{v.ious.map((x) => <li key={x.id}><span>{nameOf(g, x.to)}{x.to === you ? ' (you)' : ''}</span><b className="fo-num">{money(x.amount)}</b></li>)}</ol>
            ) : <p className="muted small">None.</p>}
            <h3 className="loan-h">Bank bonds</h3>
            {v.bonds.length ? (
              <ol className="loan-list">{v.bonds.map((x) => <li key={x.id}><span>{nameOf(g, x.holder)}{x.holder === you ? ' (you)' : ''} · {x.rate}% a round</span><b className="fo-num">{money(x.principal)}{x.accrued ? ` + ${money(x.accrued)}` : ''}</b></li>)}</ol>
            ) : <p className="muted small">None.</p>}
            {v.sale ? (
              <section className="bond-card" aria-label="Bank bond sale">
                <p><b>Bond sale:</b> the bank borrows up to <b className="fo-num">{money(v.sale.left)}</b> at <b>{v.sale.rate || BOND_RATE}% a round</b> (simple interest, up to {v.sale.rounds || BOND_ROUNDS} rounds), repaid with the interest when it recovers.</p>
                {me && !me.bankrupt ? (
                  <div className="loan-form-row">
                    <label className="small">Lend the bank
                      <input type="number" inputMode="numeric" min={BOND_STEP} step={BOND_STEP} max={v.sale.left} value={amt} onChange={(e) => setAmt(e.target.value)} />
                    </label>
                    <button type="button" className="btn btn-primary" aria-disabled={why ? 'true' : undefined} onClick={() => { if (!why) act({ type: 'buyBond', amount: n }); }}>Buy a {money(n > 0 ? n : 0)} bond</button>
                  </div>
                ) : null}
                {why ? <p className="small muted">{why}</p> : null}
              </section>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------- loans between players ----------
function AskForm({ g, you }) {
  const [amount, setAmount] = useState('5000');
  const [rounds, setRounds] = useState('2');
  const [picked, setPicked] = useState([]);
  const a = Math.floor(Number(amount));
  const r = Math.floor(Number(rounds));
  const mine = THEME.squares.map((sq, i) => ({ sq, i })).filter(({ i }) => g.props[i] && g.props[i].owner === you);
  // board order; a company you no longer own drops out of the pick by itself
  const pledges = mine.map(({ i }) => i).filter((i) => picked.includes(i));
  const why = askProblem(g, THEME, you, a, r, pledges);
  // a picked company that stops qualifying stays in the list (marked) so it can be unticked; the reason shows below
  const can = mine.filter(({ i }) => !pledgeProblem(g, THEME, you, i) || pledges.includes(i));
  const cannot = mine.filter(({ i }) => pledgeProblem(g, THEME, you, i) && !pledges.includes(i));
  const toggle = (i) => setPicked((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]));
  return (
    <form className="loan-form" onSubmit={(e) => { e.preventDefault(); if (!why) act({ type: 'loanAsk', amount: a, rounds: r, collaterals: pledges }); }}>
      <p className="loan-h">Ask the table</p>
      <div className="loan-form-row">
        <label className="small">Amount
          <input type="number" inputMode="numeric" min={PLOAN_MIN} max={PLOAN_MAX} step={PLOAN_STEP} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="small">Rounds
          <select value={rounds} onChange={(e) => setRounds(e.target.value)}>
            {Array.from({ length: PLOAN_ROUNDS_MAX }, (_, k) => k + 1).map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
      </div>
      <fieldset className="pledge-pick">
        <legend className="small">Pledge <span className="muted">{pledges.length ? `· ${pledges.length} picked, worth ${money(worthOf(pledges))}` : '(optional, one or more)'}</span></legend>
        {can.length ? (
          <div className="pledge-chips">
            {can.map(({ sq, i }) => {
              const on = pledges.includes(i);
              const w = pledgeProblem(g, THEME, you, i);
              const band = bandOf(THEME, sq);
              return (
                <label key={i} className="pledge-chip" data-on={on ? '' : undefined} data-blocked={w ? '' : undefined} title={w || undefined}>
                  <input type="checkbox" checked={on} onChange={() => toggle(i)} aria-describedby={w ? `pledge-why-${i}` : undefined} />
                  <span className="pledge-band" style={{ background: band, color: readableOn(band) }} aria-hidden="true">{on ? <Icon name="check" size={13} strokeWidth={2.6} /> : null}</span>
                  <span className="pledge-name">{sq.name}</span>
                  {w ? <span id={`pledge-why-${i}`} className="pledge-why">{notNow(g, i)}</span> : null}
                </label>
              );
            })}
          </div>
        ) : <p className="small muted">{mine.length ? 'None of your companies can be pledged right now.' : 'You own no companies to pledge.'}</p>}
        {cannot.length ? <p className="small muted">Not now: {cannot.map(({ sq, i }) => `${sq.name} (${notNow(g, i)})`).join(', ')}</p> : null}
      </fieldset>
      <button type="submit" className="btn btn-primary btn-sm" aria-disabled={why ? 'true' : undefined}>Ask for {money(a > 0 ? a : 0)}</button>
      {why && a > 0 ? <p className="small muted">{why}</p> : null}
      <p className="small muted">Players answer with their own interest. You see the offers side by side and pick one. About 90 seconds; the game goes on meanwhile.</p>
    </form>
  );
}

// The borrower's view of the offers on their request: cheapest first, side by side on a laptop, stacked on a phone.
function OfferCompare({ g, you, ask }) {
  const offers = askOffers(g, ask.id);
  const [counter, setCounter] = useState({});
  if (!offers.length) return <p className="muted small">No offers yet. {ask.answered.length} of {g.players.filter((p) => !p.bankrupt && p.id !== you).length} players answered.</p>;
  return (
    <ol className="loan-compare" aria-label="Offers, cheapest first">
      {offers.map((o, k) => {
        const t = o.terms;
        const c = counter[o.id] ?? String(Math.max(0, o.rate - 2));
        const cn = Math.floor(Number(c));
        return (
          <li key={o.id} className="loan-offer" data-best={k === 0 ? 'true' : undefined}>
            <p className="loan-offer-head"><b>{nameOf(g, o.lender)}</b>{k === 0 ? <span className="loan-best">Cheapest</span> : null}</p>
            <dl className="loan-terms">
              <dt>Interest</dt><dd className="fo-num"><b>{o.rate}%</b></dd>
              <dt>You get</dt><dd className="fo-num">{money(t.amount)}</dd>
              <dt>You pay back</dt><dd className="fo-num">{money(t.total)} ({money(t.instalment)} × {t.rounds})</dd>
              <dt>If you miss twice</dt><dd>{pledgesOf(o).length ? `${pledgeNames(THEME, pledgesOf(o))} ${pledgesOf(o).length === 1 ? 'goes' : 'go'} to ${nameOf(g, o.lender)}` : `a debt to ${nameOf(g, o.lender)}`}</dd>
              <dt>Rent offset</dt><dd>on</dd>
            </dl>
            {o.counter ? <p className="small note">You asked for {o.counter.rate}%. Waiting for {nameOf(g, o.lender)}.</p> : null}
            <div className="btn-row">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => act({ type: 'loanAccept', offer: o.id, rev: o.rev })}>Accept {o.rate}%</button>
              {!o.counter && (o.counters || 0) < PLOAN_COUNTERS && o.rate > 0 ? (
                <span className="loan-counter">
                  <label className="fo-sr" htmlFor={`ctr-${o.id}`}>Counter rate</label>
                  <input id={`ctr-${o.id}`} type="number" min="0" max={o.rate - 1} value={c} onChange={(e) => setCounter((x) => ({ ...x, [o.id]: e.target.value }))} />
                  <button type="button" className="btn btn-sm" onClick={() => act({ type: 'loanCounter', offer: o.id, rate: cn })}>Counter {Number.isFinite(cn) ? `${cn}%` : ''}</button>
                </span>
              ) : null}
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => act({ type: 'loanDecline', offer: o.id })}>Decline</button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function OtherAsk({ g, you, ask, left }) {
  const mine = (g.loanOffers || []).find((o) => o.ask === ask.id && o.lender === you);
  const [rate, setRate] = useState(String(mine ? mine.rate : 10));
  const [amount, setAmount] = useState(String(ask.amount));
  const r = Math.floor(Number(rate));
  const a = Math.floor(Number(amount));
  const why = offerProblem(g, THEME, you, ask, a, r);
  const t = ploanTerms(a > 0 ? a : 0, r >= 0 ? r : 0, ask.rounds);
  const c = creditOf(g.players.find((p) => p.id === ask.from));
  const best = askOffers(g, ask.id)[0];
  return (
    <li className="loan-ask">
      <p><b>{nameOf(g, ask.from)}</b> wants <b className="fo-num">{money(ask.amount)}</b> for {ask.rounds} {ask.rounds === 1 ? 'round' : 'rounds'}{pledgesOf(ask).length ? `${pledgedLine(ask)} (worth ${money(worthOf(pledgesOf(ask)))})` : ' · no pledge'}
        {left != null ? <span className="loan-clock fo-num" role="timer" aria-label={`${left} seconds left`}> · {left}s</span> : null}</p>
      <p className="small muted">Record: {c.onTime} on time · {c.late} late · {c.defaults} defaults{best ? ` · best offer so far ${best.rate}%` : ''}</p>
      {mine && mine.counter ? (
        <div className="btn-row">
          <span className="small"><b>{nameOf(g, ask.from)}</b> asks {mine.counter.rate}% instead of {mine.rate}%.</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => act({ type: 'loanCounterAnswer', offer: mine.id, accept: true })}>Accept {mine.counter.rate}%</button>
          <button type="button" className="btn btn-sm" onClick={() => act({ type: 'loanCounterAnswer', offer: mine.id, accept: false })}>Keep {mine.rate}%</button>
        </div>
      ) : (
        <>
          <div className="loan-form-row">
            <label className="small">Interest %
              <input type="number" inputMode="numeric" min="0" max={PLOAN_RATE_MAX} value={rate} onChange={(e) => setRate(e.target.value)} />
            </label>
            <label className="small">Amount
              <input type="number" inputMode="numeric" min={PLOAN_MIN} max={ask.amount} step={PLOAN_STEP} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
          </div>
          <p className="small">You lend {money(t.amount)} · you get back {money(t.total)} ({money(t.instalment)} at each of {ask.rounds} {THEME.squares[0].name}s) · you earn {money(t.interest)} · rent offset on</p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary btn-sm" aria-disabled={why ? 'true' : undefined} onClick={() => { if (!why) act({ type: 'loanOffer', ask: ask.id, amount: a, rate: r }); }}>{mine ? `Change my offer (${mine.rate}% now)` : 'Make an offer'}</button>
            {mine ? <button type="button" className="btn btn-sm" onClick={() => act({ type: 'loanWithdraw', offer: mine.id })}>Withdraw</button>
              : !ask.answered.includes(you) ? <button type="button" className="btn btn-quiet btn-sm" onClick={() => act({ type: 'loanPass', ask: ask.id })}>Not lending</button> : <span className="small muted">You passed.</span>}
          </div>
          {why ? <p className="small muted">{why}</p> : null}
        </>
      )}
    </li>
  );
}

function OwedLoan({ g, you, l }) {
  const me = g.players.find((p) => p.id === you);
  const amount = Math.min(l.balance, Math.floor((me?.cash || 0) / 10) * 10);
  const blocked = g.phase === 'auction' ? 'Wait for the auction' : (g.debts || []).some((d) => d.from === you) ? 'Pay what you owe first' : amount <= 0 ? 'No cash to repay with' : null;
  return (
    <li className="loan-owed" data-overdue={l.overdue > 0 ? 'true' : undefined}>
      <p>You owe <b>{nameOf(g, l.lender)}</b> <b className="fo-num">{money(l.balance)}</b> · {money(Math.min(l.balance, l.instalment))} at your next {THEME.squares[0].name} · {l.rate}%{pledgedLine(l)}</p>
      {l.overdue > 0 ? <p className="loan-warn" role="alert">Overdue {money(l.overdue)}. Pay before your next {THEME.squares[0].name} or the loan defaults.</p> : null}
      <button type="button" className="btn btn-sm" aria-disabled={blocked ? 'true' : undefined} title={blocked || undefined}
        onClick={() => { if (!blocked) act({ type: 'loanRepay', loan: l.id, amount }); }}>{amount >= l.balance ? `Pay now ${money(l.balance)}` : `Pay ${money(amount)} now`}</button>
    </li>
  );
}

export function LoansPanel({ g, room, you, skew = 0, onOpen }) {
  const now = useNow(!!(g.loanAsks || []).length, 1000);
  const me = g.players.find((p) => p.id === you);
  if (!me) return <p className="note">Watchers cannot borrow. Everyone's loans are public below.</p>;
  const market = on(g, 'playerLoans');
  const mine = (g.loanAsks || []).find((a) => a.from === you);
  const others = (g.loanAsks || []).filter((a) => a.from !== you);
  const owed = loansOwed(g, you);
  const out = loansOut(g, you);
  const all = (g.loans || []).filter((l) => l.borrower !== you && l.lender !== you);
  const c = creditOf(me);
  return (
    <div className="loans-pane">
      <p className="small muted">Your record: {c.onTime} on time · {c.late} late · {c.defaults} defaults.{' '}
        {g.settings?.vcLoan !== false ? <button type="button" className="link-btn" onClick={() => onOpen && onOpen('loan')}>VC loan (bank)</button> : null}</p>
      {!market ? <p className="note">Loans between players are off in this game (a lobby switch).</p> : null}
      {market && mine ? (
        <section className="loan-sec" aria-label="Your request">
          <p className="loan-h">Your request: {money(mine.amount)} for {mine.rounds} {mine.rounds === 1 ? 'round' : 'rounds'}{pledgedLine(mine)}
            {secsLeft(room, mine.id, now, skew) != null ? <span className="loan-clock fo-num" role="timer" aria-label={`${secsLeft(room, mine.id, now, skew)} seconds left`}> · {secsLeft(room, mine.id, now, skew)}s{mine.lastCall ? ' · last call' : ''}</span> : null}</p>
          <OfferCompare g={g} you={you} ask={mine} />
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => act({ type: 'loanCancel', ask: mine.id })}>Withdraw request</button>
        </section>
      ) : null}
      {market && !mine && !me.bankrupt ? <AskForm g={g} you={you} /> : null}
      {market && others.length && !me.bankrupt ? (
        <section className="loan-sec" aria-label="Requests from other players">
          <p className="loan-h">Requests on the table</p>
          <ul className="loan-asks">{others.map((a) => <OtherAsk key={a.id} g={g} you={you} ask={a} left={secsLeft(room, a.id, now, skew)} />)}</ul>
        </section>
      ) : null}
      {owed.length ? (
        <section className="loan-sec" aria-label="Loans you owe">
          <p className="loan-h">Loans you owe</p>
          <ul className="loan-asks">{owed.map((l) => <OwedLoan key={l.id} g={g} you={you} l={l} />)}</ul>
        </section>
      ) : null}
      {out.length ? (
        <section className="loan-sec" aria-label="Loans you gave">
          <p className="loan-h">Loans you gave</p>
          <ul className="loan-list">{out.map((l) => <li key={l.id}><span>{nameOf(g, l.borrower)} owes you{l.overdue ? ` (${money(l.overdue)} overdue)` : ''}{pledgedLine(l)}</span><b className="fo-num">{money(l.balance)}</b></li>)}</ul>
        </section>
      ) : null}
      {all.length ? (
        <section className="loan-sec" aria-label="Everyone's loans">
          <p className="loan-h">Everyone's loans</p>
          <ul className="loan-list">{all.map((l) => <li key={l.id}><span>{nameOf(g, l.borrower)} owes {nameOf(g, l.lender)} · {l.rate}%{pledgedLine(l)}</span><b className="fo-num">{money(l.balance)}</b></li>)}</ul>
        </section>
      ) : null}
    </div>
  );
}
