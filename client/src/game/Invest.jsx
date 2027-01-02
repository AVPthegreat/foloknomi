// v0.4.6 invest in companies: the Invest dialog (Actions area) and your shares on the My money panel.
import { Modal } from '../bits.jsx';
import { act, toast } from '../net.js';
import { money } from '../theme.js';
import { investRows, myShares, shareLabel, investOn } from './investData.js';
import { words, W } from '../words.js';

export function InvestDialog({ g, you, onClose }) {
  const rows = investRows(g, you);
  return (
    <Modal open onClose={onClose} title="Invest in companies" footer={<button type="button" className="btn" onClick={onClose}>Close</button>}>
      <div className="loan-dlg invest-dlg">
        <p className="muted small">A share costs 10% of the company&apos;s value (its price + its {W.offices}/HQ), paid to the owner at once. Each share earns you 2% of every rent the company collects. At most 2 shares per company. Buy or sell any time, also on other players' turns. Sell one back to the bank for half what you paid.</p>
        {rows.length ? (
          <ol className="invest-list">
            {rows.map((r) => (
              <li key={r.i}>
                <div className="invest-main">
                  <b>{r.name}</b>
                  <span className="small muted">{r.owner}&apos;s · {r.houses === 5 ? 'HQ' : `${r.houses} ${r.houses === 1 ? 'office' : 'offices'}`} · rent now <span className="fo-num">{money(r.rent)}</span></span>
                  <span className="small">You get <b className="fo-num">{money(r.perShare)}</b> a share per rent · you hold {r.mine} of {r.max}</span>
                  {r.holders ? <span className="small muted">{r.holders}</span> : null}
                </div>
                <button type="button" className="btn btn-sm btn-primary" aria-disabled={r.why ? 'true' : undefined}
                  onClick={() => { if (r.why) toast(words(r.why)); else act({ type: 'invest', square: r.i }); }}>Invest {money(r.price)}</button>
              </li>
            ))}
          </ol>
        ) : <p className="note">No company takes investors yet: it needs an owner other than you and at least 1 office or an HQ (not mortgaged).</p>}
        <MySharesBlock g={g} you={you} />
      </div>
    </Modal>
  );
}

// Your shares (My money panel and the Invest dialog): company, count, worth, Sell one.
export function MySharesBlock({ g, you }) {
  const rows = myShares(g, you);
  if (!rows.length) return null;
  return (
    <section className="shares-block" aria-label="Your shares">
      <p className="loan-h">Your shares</p>
      <ol className="loan-list">
        {rows.map((r) => (
          <li key={r.i}>
            <span>{r.name} · {shareLabel(r.n)} · worth <span className="fo-num">{money(r.worth)}</span>{r.paying ? '' : ' · paused (no offices or mortgaged)'}</span>
            <button type="button" className="btn btn-sm" aria-disabled={r.why ? 'true' : undefined}
              onClick={() => { if (r.why) toast(words(r.why)); else act({ type: 'sellShare', square: r.i }); }}>Sell one +{money(r.sellFor)}</button>
          </li>
        ))}
      </ol>
    </section>
  );
}

export { investOn };
