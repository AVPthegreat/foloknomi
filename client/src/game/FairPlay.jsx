// v0.4.3: the Fair play pieces of the game screen: the bankruptcy hand-over card (with Lift now), the short centre notes
// (hand-over summary, CCI cut), boycott badges on the board, and the one RULES sheet (every rule, ON/OFF for this room).
import { useMemo, useState } from 'react';
import { Modal } from '../bits.jsx';
import { Icon } from '../ui/icons.jsx';
import { act } from '../net.js';
import { THEME, money } from '../theme.js';
import { HOUSE_RULES, FAIR_RULES, MONEY_RULES, INVEST_RULES, LOAN_OPTIONS, LOAN_MAX, loanRepayOf, loanMinOf, loanLeft, loanPrincipal, loanProblem, vcCapOf, vcInterestOf, VC_IO_MAX } from '../../../shared/engine.js';
import { allRules } from './squareInfo.js';
import { RuleCard, RuleText } from './Sheets.jsx';
import { handoverCard, rulesTextSections } from './fairData.js';

export { handoverCard, handoverSummary, cciSummary, boycottBadges } from './fairData.js';

export function HandoverDialog({ g, you, onClose }) {
  const c = handoverCard(g, you);
  const [kept, setKept] = useState({});
  if (!c) return null;
  return (
    <Modal open onClose={onClose} title={c.title} footer={<button type="button" className="btn btn-primary" onClick={onClose}>Got it</button>}>
      <div className="handover">
        <p>{c.lead}</p>
        {c.interestLine ? <p><RuleText text={c.interestLine} /></p> : null}
        {c.liftLine ? <p className="muted">{c.liftLine}</p> : null}
        {c.rows.length ? (
          <ul className="handover-list">
            {c.rows.map((r) => (
              <li key={r.square}>
                <span className="handover-name fo-truncate">{r.name}</span>
                <span className="fo-num muted small">lift {money(r.lift)}</span>
                {r.lifted ? <span className="handover-done">Lifted</span>
                  : r.gone ? <span className="muted small">No longer yours</span>
                    : kept[r.square] ? <span className="muted small">Kept mortgaged · lift any time</span>
                      : (
                        <span className="handover-btns">
                          {r.canLift ? <button type="button" className="btn btn-sm btn-primary" onClick={() => act({ type: 'unmortgage', square: r.square })}>Lift now for {money(r.lift)}</button>
                            : <span className="muted small">{r.why === 'Not enough cash.' || !r.why ? 'Not enough cash now' : r.why}</span>}
                          <button type="button" className="btn btn-sm" onClick={() => setKept((k) => ({ ...k, [r.square]: true }))}>Keep mortgaged</button>
                        </span>
                      )}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Modal>
  );
}

const SQUARE_IDS = new Set(['launch', 'cafe', 'server_room', 'outage', 'pivot', 'funding', 'tax', 'colours', 'clouds', 'infra']);
const isOn = (g, r) => { const v = g?.settings?.[r.key]; return v === undefined ? r.on !== false : v !== false; };

export function RulesBody({ g }) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const hit = (...parts) => !needle || parts.join(' ').toLowerCase().includes(needle);
  const sections = useMemo(() => rulesTextSections(), []);
  const squares = allRules(g).filter((r) => SQUARE_IDS.has(r.id));
  const startup = HOUSE_RULES.map((r) => ({ ...r, on: true })).map((r) => ({ ...r, isOn: isOn(g, r) }));
  const fair = FAIR_RULES.map((r) => ({ ...r, isOn: isOn(g, r) }));
  const moneyRules = MONEY_RULES.map((r) => ({ ...r, isOn: g?.settings?.[r.key] === undefined ? r.on : g.settings[r.key] !== false }));
  // v0.4.6: a game shows invest ON only when its settings say so (a restored game without the key is OFF)
  const investRules = INVEST_RULES.map((r) => ({ ...r, isOn: g?.settings ? g.settings[r.key] === true : r.on }));
  const tables = ['pivot', 'funding'].filter((d) => THEME.rollTables?.[d]).map((d) => ({ id: d, name: THEME.decks[d].name, rows: THEME.rollTables[d] }));
  const st = g?.settings || {};
  const room = [
    ['Starting cash', money(st.startingCash ?? THEME.startingCash)],
    ['Café pot', st.jackpot ? 'ON' : 'OFF'],
    ['Auctions', st.auctions === false ? 'OFF' : 'ON'],
    ['Turn timer', st.turnTimer ? `${st.turnTimer} s` : 'OFF'],
    ['Auto-raise money when the debt clock ends', st.autoRaise ? 'ON' : 'OFF (the clock only reminds)'],
    ['Test mode', st.testMode ? 'ON (the host can pick the dice; not recorded)' : 'OFF'],
  ];
  const open = needle ? true : undefined;
  const k = needle ? 'q' : 'all';

  const basics = sections.filter((s) => hit(s.title, ...s.body));
  const sq = squares.filter((r) => hit(r.title, r.text));
  const tb = tables.map((t) => ({ ...t, rows: t.rows.filter((r) => hit(t.name, String(r.roll), r.title, r.text)) })).filter((t) => t.rows.length);
  const su = startup.filter((r) => hit(r.title, r.text, r.isOn ? 'on' : 'off'));
  const fp = fair.filter((r) => hit(r.title, r.text, r.isOn ? 'on' : 'off', 'fair play catch-up'));
  const mr = moneyRules.filter((r) => hit(r.title, r.text, r.isOn ? 'on' : 'off', 'loans bank'));
  const ir = investRules.filter((r) => hit(r.title, r.text, r.isOn ? 'on' : 'off', 'invest shares dividend ipo'));
  const none = !basics.length && !sq.length && !tb.length && !su.length && !fp.length && !mr.length && !ir.length;

  return (
    <div className="rules-all">
      <label className="rules-search">
        <Icon name="info" size={16} />
        <span className="fo-sr">Search the rules</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the rules (rent, mortgage, café…)" />
      </label>
      {!needle ? (
        <dl className="rules-room" aria-label="This room">
          {room.map(([a, b]) => <div key={a}><dt>{a}</dt><dd className="fo-num">{b}</dd></div>)}
        </dl>
      ) : null}
      {none ? <p className="muted">No rule matches “{q}”.</p> : null}
      {fp.length ? (
        <details className="more rules-sec" open={open ?? true} key={`fp-${k}`}>
          <summary>Fair play ({fair.filter((r) => r.isOn).length} of {fair.length} on)</summary>
          <ul className="rules-list">{fp.map((r) => <RuleRow key={r.key} r={r} />)}</ul>
        </details>
      ) : null}
      {mr.length ? (
        <details className="more rules-sec" open={open ?? true} key={`mr-${k}`}>
          <summary>Loans and bank ({moneyRules.filter((r) => r.isOn).length} of {moneyRules.length} on)</summary>
          <ul className="rules-list">{mr.map((r) => <RuleRow key={r.key} r={r} />)}</ul>
        </details>
      ) : null}
      {ir.length ? (
        <details className="more rules-sec" open={open ?? true} key={`ir-${k}`}>
          <summary>Investing ({investRules.filter((r) => r.isOn).length} of {investRules.length} on)</summary>
          <ul className="rules-list">{ir.map((r) => <RuleRow key={r.key} r={r} />)}</ul>
        </details>
      ) : null}
      {su.length ? (
        <details className="more rules-sec" open={open} key={`su-${k}`}>
          <summary>Startup rules ({startup.filter((r) => r.isOn).length} of {startup.length} on)</summary>
          <ul className="rules-list">{su.map((r) => <RuleRow key={r.key} r={r} />)}</ul>
        </details>
      ) : null}
      {basics.length ? (
        <details className="more rules-sec" open={open} key={`b-${k}`}>
          <summary>Game rules</summary>
          {basics.map((s) => (
            <section key={s.key} className="rules-basic">
              <h3>{s.title}</h3>
              {s.body.map((p) => <p key={p}><RuleText text={p} /></p>)}
            </section>
          ))}
        </details>
      ) : null}
      {sq.length ? (
        <details className="more rules-sec" open={open} key={`s-${k}`}>
          <summary>Squares</summary>
          <ul className="how-list">{sq.map((r) => <li key={r.id}><RuleCard rule={r} compact /></li>)}</ul>
        </details>
      ) : null}
      {tb.map((t) => (
        <details className="more rules-sec" open={open} key={`${t.id}-${k}`}>
          <summary>{t.name} roll table</summary>
          <table className="sq-table sq-roll-table">
            <caption className="fo-sr">{t.name}: the dice total picks the row</caption>
            <thead><tr><th scope="col">Roll</th><th scope="col">What happens</th></tr></thead>
            <tbody>
              {t.rows.map((r) => (
                <tr key={r.roll}><th scope="row" className="fo-num">{r.roll}</th><td><b>{r.title}</b><br /><span className="sq-roll-text">{r.text}</span></td></tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
      <p className="small"><a className="link" href="/rules" target="_blank" rel="noopener">The full rules page</a></p>
    </div>
  );
}

function RuleRow({ r }) {
  return (
    <li className="rules-row">
      <span className="rules-pill" data-on={r.isOn ? 'true' : 'false'}>{r.isOn ? 'ON' : 'OFF'}</span>
      <span><b>{r.title}</b> <RuleText text={r.text} /></span>
    </li>
  );
}

// The round RULES button on the side of the game screen (laptop and phone).
export function RulesFab({ onOpen }) {
  return (
    <button type="button" className="rules-fab" onClick={onOpen} aria-label="Rules: every rule of this game">
      <span aria-hidden="true">RULES</span>
    </button>
  );
}

// "How to play" and the RULES button open this one sheet.
export function RulesSheet({ open, g, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title="Rules" wide>
      <p className="muted small how-lead">Roll, move, and buy the companies you land on. Others pay you rent there. Tap any square on the board for its rent and owner.</p>
      <RulesBody g={g} />
    </Modal>
  );
}

// ---------- the VC loan: borrow 5,000 / 10,000 / 15,000 (120% back), repay any part any time ----------
export function LoanDialog({ g, you, onClose }) {
  const me = g.players.find((p) => p.id === you);
  const left = loanLeft(me);
  const owes = (g.debts || []).some((d) => d.from === you);
  const auction = g.phase === 'auction';
  const maxPay = Math.min(left, Math.floor((me?.cash || 0) / 10) * 10);
  const [amt, setAmt] = useState(String(maxPay || ''));
  if (!me) return null;
  const n = Math.floor(Number(amt));
  const cap = vcCapOf(g, THEME, you);
  const payWhy = auction ? 'Wait for the auction.' : owes ? 'Pay what you owe first.' : !(n > 0) ? 'Type an amount.' : n > me.cash ? 'Not enough cash.' : null;
  return (
    <Modal open onClose={onClose} title="VC loan" footer={<button type="button" className="btn" onClick={onClose}>Close</button>}>
      <div className="loan-dlg">
        {left > 0 ? (
          <p className="loan-line"><span><b>Open:</b> <b className="fo-num">{money(left)}</b> to repay, at least <b className="fo-num">{money(me.loan.instalment)}</b> at each {THEME.squares[0].name}. Borrowed now: <span className="fo-num">{money(loanPrincipal(me))}</span> of {money(cap)}.</span></p>
        ) : <p className="muted">Borrow from the bank and pay back 120%. At each {THEME.squares[0].name} at least 25% of the total is due; repay more any time, no penalty.</p>}
        {g.settings?.vcCap !== false ? <p className="small">Your limit now: <b className="fo-num">{money(cap)}</b> (30% of your net worth{cap === 5000 ? ', the 5,000 floor' : ''}; at most {money(LOAN_MAX)}).</p> : null}
        {left > 0 && g.settings?.interestOnly !== false ? (
          <div className="loan-io">
            <label className="small">
              <input type="checkbox" checked={!!me.loan.io} disabled={!me.loan.io && (me.loan.ioRun || 0) >= VC_IO_MAX}
                onChange={(e) => act({ type: 'loanInterestOnly', on: e.target.checked })} />
              {' '}At my next {THEME.squares[0].name}, pay only the interest: <b className="fo-num">{money(vcInterestOf(me))}</b> instead of <b className="fo-num">{money(Math.min(left, me.loan.instalment))}</b> (what I owe stays {money(left)})
            </label>
            {(me.loan.ioRun || 0) >= VC_IO_MAX ? <p className="small muted">You paid only the interest {VC_IO_MAX} rounds in a row: the minimum is due this round.</p>
              : me.loan.ioRun ? <p className="small muted">{me.loan.ioRun} interest-only round so far ({VC_IO_MAX} in a row at most).</p> : null}
          </div>
        ) : null}
        {g.settings?.vcLoan !== false ? (
          <div className="loan-opts">
            {LOAN_OPTIONS.map((x) => {
              const why = auction ? 'Wait for the auction.' : loanProblem(g, you, x, THEME);
              return (
                <button key={x} type="button" className="btn" aria-disabled={why ? 'true' : undefined} title={why || undefined}
                  onClick={() => { if (!why) act({ type: 'takeLoan', amount: x }); }}>
                  <b>Borrow {money(x)}</b>{why ? <span className="loan-opt-why">{why.length > 40 ? 'Locked' : why}</span> : null}<span className="small muted loan-opt-detail">Pay back {money(loanRepayOf(x))} · at least {money(loanMinOf(loanRepayOf(x)))} each round{why && why.length > 40 ? ` · ${why}` : ''}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        {left > 0 ? (
          <div className="loan-repay">
            <label className="small">Repay now (no penalty)
              <input type="number" inputMode="numeric" min="10" step="10" max={left} value={amt} onChange={(e) => setAmt(e.target.value)} />
            </label>
            <button type="button" className="btn btn-primary" aria-disabled={payWhy ? 'true' : undefined} onClick={() => { if (!payWhy) act({ type: 'repayLoan', amount: Math.min(n, left) }); }}>Repay {n > 0 ? money(Math.min(n, left)) : ''}</button>
            {me.cash >= left && !owes && !auction ? <button type="button" className="btn" onClick={() => act({ type: 'repayLoan' })}>Repay all {money(left)}</button> : null}
            {payWhy && n > 0 ? <span className="small muted">{payWhy}</span> : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
