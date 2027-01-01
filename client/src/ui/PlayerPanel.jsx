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
import Buddy from './Buddy.jsx';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
    const color = sq.color || sq.band;
    const key = color || sq.type || 'other';
    if (!groups.has(key)) groups.set(key, { key, color, label: sq.groupName || (iconForType(sq.type) === 'station' ? 'Cloud' : 'Infra'), items: [] });
    groups.get(key).items.push(i);
  });
  return [...groups.values()];
}

// One player's row. Memoised: a state push re-renders only the rows whose player, tiles or turn changed (v0.4.4).
function rowSig(p, mortSet, buildings) {
  const props = p.properties || [];
  return [p.id, p.name, p.color, p.avatar, p.mood, p.cash, p.bankrupt, p.inJail, p.resting, p.isYou, p.offline, p.meta,
    props.map((i) => `${i}:${mortSet.has(i) ? 'm' : ''}${Number(buildings?.[i] || 0)}`).join(',')].join('|');
}
const PlayerRow = memo(function PlayerRow({ p, turn, open, onToggle, squares, mortSet, buildings, onPropertyClick, formatMoney }) {
  const groups = groupProperties(p.properties || [], squares);
  const isOpen = open && groups.length > 0;
  const status = p.bankrupt ? 'Out of the game'
    : p.offline ? <><Icon name="wifiOff" size={13} /> Reconnecting…</>
      : p.inJail ? <><Icon name="jail" size={13} /> Locked up</>
        : p.resting ? <><Icon name="parking" size={13} /> Misses next turn</> : null;
  return (
    <li
      className="fo-player"
      data-turn={turn ? 'true' : undefined}
      data-out={p.bankrupt ? 'true' : undefined}
      aria-current={turn ? 'true' : undefined}
      style={{ '--pc': p.color }}
    >
      <button type="button" className="fo-player-head" aria-expanded={isOpen} disabled={!groups.length} onClick={() => onToggle(p.id)}>
        <Buddy id={p.avatar} color={p.color} mood={p.mood} bust size={32} />
        <span className="fo-player-id">
          <span className="fo-player-name">
            <span className="fo-truncate">{p.name}</span>
            {p.isYou && <span className="fo-tag">You</span>}
          </span>
          {status ? <span className="fo-player-meta">{status}</span> : null}
        </span>
        <Cash value={Number(p.cash) || 0} formatMoney={formatMoney} />
        {groups.length ? <Icon name="chevron" size={16} className="fold-chev" /> : null}
      </button>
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
                    : iconForType(sq.type) ? <Icon name={iconForType(sq.type)} size={14} strokeWidth={2} /> : null}
                  {level > 0 && <span className="fo-tile-level" aria-hidden="true">{level >= 5 ? 'H' : level}</span>}
                </button>
              </li>
            );
          }))}
        </ul>
      )}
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
}, (a, b) => a.sig === b.sig && a.turn === b.turn && a.open === b.open && a.squares === b.squares && a.onPropertyClick === b.onPropertyClick && a.formatMoney === b.formatMoney && a.onToggle === b.onToggle);

export default function PlayerPanel({
  players = [], squares = [], currentPlayerId, mortgaged, buildings = {}, onPropertyClick,
  formatMoney = defaultMoney, title = 'Players', className = '',
}) {
  const mortSet = useMemo(() => toSet(mortgaged), [mortgaged]);
  const [open, setOpen] = useState(() => new Set());
  const toggle = useCallback((id) => setOpen((cur) => { const next = new Set(cur); if (!next.delete(id)) next.add(id); return next; }), []);
  return (
    <section className={`fo-players ${className}`.trim()} aria-label={title}>
      <h2 className="fo-sr">{title}</h2>
      {players.length === 0 ? (
        <p className="fo-empty">No players have joined yet.</p>
      ) : (
        <ul className="fo-player-list">
          {players.map((p) => (
            <PlayerRow key={p.id} p={p} sig={rowSig(p, mortSet, buildings)} turn={p.id === currentPlayerId} open={open.has(p.id)} onToggle={toggle}
              squares={squares} mortSet={mortSet} buildings={buildings} onPropertyClick={onPropertyClick} formatMoney={formatMoney} />
          ))}
        </ul>
      )}
    </section>
  );
}
