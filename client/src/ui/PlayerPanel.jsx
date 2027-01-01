// Players: cash (animated, with a +/- tag), how many tickets of each colour, whose turn. Tap a player to unfold the
// names of their tickets.
//
// Props
//   players          [{ id, name, color, cash, properties: number[], inJail?, bankrupt?, offline?, isYou? }]
//   squares          the board squares (names, colours, types for the chips)
//   currentPlayerId  whose turn it is
//   mortgaged        Set<number> | number[] (struck through)
//   buildings        { [index]: 0..5 } (the unfolded names show the level)
//   onPropertyClick(index)  chip tap (e.g. open the Board square detail)
//   formatMoney(n)   default "$1,500"
//   title            heading text (default "Players")
import Buddy from './Buddy.jsx';
import { useEffect, useRef, useState } from 'react';
import { Icon, iconForType } from './icons.jsx';
import { defaultMoney, toSet } from './Board.jsx';
import { prefersReducedMotion } from './boardGeometry.js';

function useCountUp(value, duration = 650) {
  const [shown, setShown] = useState(value);
  const fromRef = useRef(value);
  const rafRef = useRef(0);
  useEffect(() => {
    const from = fromRef.current;
    if (from === value) return undefined;
    if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
      fromRef.current = value;
      const id = setTimeout(() => setShown(value), 0);
      return () => clearTimeout(id);
    }
    const start = performance.now();
    const ease = (t) => 1 - (1 - t) ** 3;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const v = Math.round(from + (value - from) * ease(t));
      fromRef.current = v;
      setShown(v);
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [value, duration]);
  return shown;
}

export function Cash({ value, formatMoney }) {
  const shown = useCountUp(value);
  // derived during render (safe under StrictMode's double effects)
  const [prev, setPrev] = useState(value);
  const [delta, setDelta] = useState(null);
  if (value !== prev) {
    setPrev(value);
    setDelta((cur) => ({ d: value - prev, key: (cur?.key || 0) + 1 }));
  }
  const deltaKey = delta?.key;
  useEffect(() => {
    if (!deltaKey) return undefined;
    const hide = setTimeout(() => setDelta((cur) => (cur?.key === deltaKey ? null : cur)), 1400);
    return () => clearTimeout(hide);
  }, [deltaKey]);
  return (
    <span className="fo-cash">
      <span className="fo-num fo-cash-value" aria-hidden="true">{formatMoney(shown)}</span>
      <span className="fo-sr">{formatMoney(value)}</span>
      {delta && (
        <span key={delta.key} className="fo-cash-delta" data-dir={delta.d > 0 ? 'up' : 'down'} aria-hidden="true">
          {delta.d > 0 ? '+' : '−'}{formatMoney(Math.abs(delta.d))}
        </span>
      )}
    </span>
  );
}

function groupProperties(indices, squares) {
  const groups = new Map();
  [...indices].sort((a, b) => a - b).forEach((i) => {
    const sq = squares[i] || {};
    const color = sq.color || sq.band;
    const key = color || sq.type || 'other';
    if (!groups.has(key)) groups.set(key, { key, color, label: sq.groupName || (iconForType(sq.type) === 'station' ? 'Cloud' : 'Infra'), items: [] });
    groups.get(key).items.push(i);
  });
  return [...groups.values()];
}

export default function PlayerPanel({
  players = [], squares = [], currentPlayerId, mortgaged, buildings = {}, onPropertyClick,
  formatMoney = defaultMoney, title = 'Players', className = '',
}) {
  const mortSet = toSet(mortgaged);
  const [open, setOpen] = useState(() => new Set());
  const toggle = (id) => setOpen((cur) => { const next = new Set(cur); if (!next.delete(id)) next.add(id); return next; });
  return (
    <section className={`fo-players ${className}`.trim()} aria-label={title}>
      <h2 className="fo-sr">{title}</h2>
      {players.length === 0 ? (
        <p className="fo-empty">No players have joined yet.</p>
      ) : (
        <ul className="fo-player-list">
          {players.map((p) => {
            const turn = p.id === currentPlayerId;
            const groups = groupProperties(p.properties || [], squares);
            const isOpen = open.has(p.id) && groups.length > 0;
            const status = p.bankrupt ? 'Out of the game'
              : p.offline ? <><Icon name="wifiOff" size={13} /> Reconnecting…</>
                : p.inJail ? <><Icon name="jail" size={13} /> Locked up</>
                  : p.resting ? <><Icon name="parking" size={13} /> Misses next turn</> : null;
            return (
              <li
                key={p.id}
                className="fo-player"
                data-turn={turn ? 'true' : undefined}
                data-out={p.bankrupt ? 'true' : undefined}
                aria-current={turn ? 'true' : undefined}
                style={{ '--pc': p.color }}
              >
                <button type="button" className="fo-player-head" aria-expanded={isOpen} disabled={!groups.length} onClick={() => toggle(p.id)}>
                  <Buddy id={p.avatar} color={p.color} mood={p.mood} bust size={32} />
                  <span className="fo-player-id">
                    <span className="fo-player-name">
                      <span className="fo-truncate">{p.name}</span>
                      {p.isYou && <span className="fo-tag">You</span>}
                    </span>
                    {status ? <span className="fo-player-meta">{status}</span> : null}
                    {!status && groups.length ? (
                      <span className="fo-counts">
                        {groups.map((g) => (
                          <span key={g.key} className="fo-count" style={{ '--chip': g.color }}>
                            <span className="fo-sr">{g.label}: </span>{g.items.length}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </span>
                  <Cash value={Number(p.cash) || 0} formatMoney={formatMoney} />
                  {groups.length ? <Icon name="chevron" size={16} className="fold-chev" /> : null}
                </button>
                {isOpen && (
                  <div className="fo-player-more">
                    <ul className="fo-names" aria-label={`${p.name}'s tickets`}>
                      {groups.flatMap((g) => g.items.map((i) => {
                        const level = Number(buildings?.[i] || 0);
                        const m = mortSet.has(i);
                        return (
                          <li key={i}>
                            <button type="button" className="fo-name" style={{ '--chip': g.color }} data-mortgaged={m ? 'true' : undefined} onClick={() => onPropertyClick?.(i)}>
                              {squares[i]?.name || `Square ${i + 1}`}
                              {level ? <b>{level >= 5 ? 'HQ' : level}<span className="fo-sr"> {level >= 5 ? '' : 'offices'}</span></b> : null}
                              {m ? <span className="fo-sr">, mortgaged</span> : null}
                            </button>
                          </li>
                        );
                      }))}
                    </ul>
                    {p.meta ? <p className="fo-player-meta">{p.meta}</p> : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
