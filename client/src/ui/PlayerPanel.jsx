// Players, cash (animated count up/down with a +/- tag), one small tile per owned company (the group colour with
// the company's logo inside, grouped by colour), whose turn.
//
// Props
//   players          [{ id, name, color, cash, properties: number[], inJail?, bankrupt?, offline?, isYou? }]
//   squares          the board squares (names, colours, brands, types for the tiles)
//   currentPlayerId  whose turn it is
//   mortgaged        Set<number> | number[] (tiles show hatched)
//   buildings        { [index]: 0..5 } (tiles show a pip count)
//   onPropertyClick(index)  tile tap (e.g. open the Board square detail)
//   formatMoney(n)   default "$1,500"
//   title            heading text (default "Players")
import { useEffect, useRef, useState } from 'react';
import { Icon, iconForType } from './icons.jsx';
import BrandLogo from '../logos/BrandLogo.jsx';
import { defaultMoney, readableOn, toSet } from './Board.jsx';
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
    const icon = iconForType(sq.type);
    const key = sq.color ? `c:${sq.color}` : `t:${icon || sq.type || 'other'}`;
    if (!groups.has(key)) groups.set(key, { key, color: sq.color, icon, items: [] });
    groups.get(key).items.push(i);
  });
  return [...groups.values()];
}

export default function PlayerPanel({
  players = [], squares = [], currentPlayerId, mortgaged, buildings = {}, onPropertyClick,
  formatMoney = defaultMoney, title = 'Players', className = '',
}) {
  const mortSet = toSet(mortgaged);
  return (
    <section className={`fo-players ${className}`.trim()} aria-label={title}>
      <h2 className="fo-panel-title">{title}</h2>
      {players.length === 0 ? (
        <p className="fo-empty">No players have joined yet.</p>
      ) : (
        <ul className="fo-player-list">
          {players.map((p) => {
            const turn = p.id === currentPlayerId;
            const groups = groupProperties(p.properties || [], squares);
            return (
              <li
                key={p.id}
                className="fo-player"
                data-turn={turn ? 'true' : undefined}
                data-out={p.bankrupt ? 'true' : undefined}
                aria-current={turn ? 'true' : undefined}
                style={{ '--pc': p.color }}
              >
                <div className="fo-player-head">
                  <span className="fo-avatar" style={{ color: readableOn(p.color) }} aria-hidden="true">
                    {(String(p.name || '?').trim()[0] || '?').toUpperCase()}
                  </span>
                  <div className="fo-player-id">
                    <p className="fo-player-name">
                      <span className="fo-truncate">{p.name}</span>
                      {p.isYou && <span className="fo-tag">You</span>}
                    </p>
                    <p className="fo-player-meta">
                      {p.bankrupt ? 'Out of the game'
                        : p.inJail ? <><Icon name="jail" size={13} /> On notice</>
                          : p.offline ? <><Icon name="wifiOff" size={13} /> Reconnecting…</>
                            : (p.meta || `${(p.properties || []).length} ${(p.properties || []).length === 1 ? 'property' : 'properties'}`)}
                    </p>
                  </div>
                  <div className="fo-player-right">
                    {turn && <span className="fo-turn-badge">Turn</span>}
                    <Cash value={Number(p.cash) || 0} formatMoney={formatMoney} />
                  </div>
                </div>
                {groups.length > 0 && (
                  <ul className="fo-tiles" aria-label={`${p.name}'s companies`}>
                    {groups.flatMap((g) => g.items.map((i) => {
                      const sq = squares[i] || {};
                      const level = Number(buildings?.[i] || 0);
                      const m = mortSet.has(i);
                      const name = `${sq.name || `Square ${i + 1}`}${sq.groupName ? `, ${sq.groupName}` : ''}${level ? `, ${level >= 5 ? 'HQ' : `${level} ${level === 1 ? 'office' : 'offices'}`}` : ''}${m ? ', mortgaged' : ''}`;
                      const brand = sq.brand ? (sq.brand.startsWith('name:') ? null : sq.brand) : undefined;
                      return (
                        <li key={i}>
                          <button
                            type="button"
                            className="fo-tile"
                            data-neutral={g.color ? undefined : 'true'}
                            data-mortgaged={m ? 'true' : undefined}
                            style={g.color ? { '--tile': g.color, '--logo-cut': g.color, color: readableOn(g.color) } : undefined}
                            aria-label={name}
                            title={name}
                            onClick={() => onPropertyClick?.(i)}
                          >
                            {brand !== undefined ? <BrandLogo brand={brand} name={sq.name} mono={!!g.color} className="fo-tile-logo" />
                              : g.icon ? <Icon name={g.icon} size={14} strokeWidth={2} /> : null}
                            {level > 0 && <span className="fo-tile-level" aria-hidden="true">{level >= 5 ? 'H' : level}</span>}
                          </button>
                        </li>
                      );
                    }))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
