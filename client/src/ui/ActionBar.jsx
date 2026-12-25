// Big turn buttons. Disabled buttons stay focusable (aria-disabled) so their reason can be read.
//
// Props
//   enabled    { roll, buy, auction, build, mortgage, trade, endTurn }: true to allow
//   onAction(key)  key is one of the ACTIONS keys below
//   primary    key to highlight as the suggested next step (e.g. 'roll' or 'buy')
//   busy       key currently waiting on the server (shows "Rolling…" and blocks repeat taps)
//   reasons    { buy: 'Not enough cash' } why a button is off (shown under the bar for the focused/hovered one)
//   labels     override button text, e.g. { buy: 'Buy $220' }
//   actions    which buttons to show, in order (default all seven)
import { useId, useState } from 'react';
import { Icon } from './icons.jsx';

export const ACTIONS = [
  { key: 'roll', label: 'Roll', busy: 'Rolling…', icon: 'dice' },
  { key: 'buy', label: 'Buy', busy: 'Buying…', icon: 'buy' },
  { key: 'auction', label: 'Auction', busy: 'Starting…', icon: 'auction' },
  { key: 'build', label: 'Build', busy: 'Building…', icon: 'build' },
  { key: 'mortgage', label: 'Mortgage', busy: 'Saving…', icon: 'mortgage' },
  { key: 'trade', label: 'Trade', busy: 'Opening…', icon: 'trade' },
  { key: 'endTurn', label: 'End Turn', busy: 'Ending…', icon: 'end' },
];

export default function ActionBar({ enabled = {}, onAction, primary, busy, reasons = {}, labels = {}, actions, className = '', label = 'Turn actions' }) {
  const hintId = useId();
  const [hint, setHint] = useState(null);
  const list = actions ? actions.map((k) => ACTIONS.find((a) => a.key === k)).filter(Boolean) : ACTIONS;
  const hintText = hint && !enabled[hint] && reasons[hint] ? reasons[hint] : '';

  return (
    <div className={`fo-actions ${className}`.trim()} role="toolbar" aria-label={label}>
      <div className="fo-actions-row">
        {list.map((a) => {
          const on = !!enabled[a.key] && !busy;
          const isBusy = busy === a.key;
          const reason = !enabled[a.key] ? reasons[a.key] : '';
          return (
            <button
              key={a.key}
              type="button"
              className="fo-action"
              data-key={a.key}
              data-primary={primary === a.key && on ? 'true' : undefined}
              data-busy={isBusy ? 'true' : undefined}
              aria-disabled={on ? undefined : 'true'}
              aria-describedby={reason ? `${hintId}-${a.key}` : undefined}
              onClick={() => { if (on) onAction?.(a.key); }}
              onFocus={() => setHint(a.key)}
              onBlur={() => setHint(null)}
              onPointerEnter={() => setHint(a.key)}
              onPointerLeave={() => setHint(null)}
            >
              <Icon name={a.icon} size={22} className="fo-action-icon" />
              <span className="fo-action-label">{isBusy ? a.busy : (labels[a.key] || a.label)}</span>
              {reason ? <span id={`${hintId}-${a.key}`} className="fo-sr">{reason}</span> : null}
            </button>
          );
        })}
      </div>
      <p className="fo-actions-hint" aria-hidden="true">{hintText}</p>
    </div>
  );
}
