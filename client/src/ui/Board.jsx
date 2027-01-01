// Folonomy board: 40 squares around an 11x11 grid, a centre stage for the logo,
// dice and cards, tokens that hop square by square, and a tap-to-open square detail.
//
// Props
//   squares          [{ name, type, color?, price?, rent?: number[] }] x 40, index 0 = start corner (bottom right)
//   owners           { [index]: { color, name? } }
//   buildings        { [index]: 0..5 }   1-4 = offices, 5 = HQ tower
//   mortgaged        Set<number> | number[]
//   tokens           [{ id, color, position, name, avatar, mood }]
//   currentPlayerId  id of the player whose turn it is (token gets a ring)
//   onSquareClick(i) called on every square tap / Enter
//   onTokenMoveEnd(id, position)  called when a token finishes its hop
//   children         centre content under the logo (Dice, status text...)
//   overlay          node shown over the centre (CardReveal, auction panel...)
//   detailSquare / onDetailClose   optional: control the square detail yourself
//   showDetail       default true: tapping a square opens its detail in the centre
//   hopMs            ms per square while a token hops (default 120)
//   formatMoney(n)   default "$1,500"
//   typeLabels       override labels per square type, e.g. { chance: 'Pitch Deck' }
import BrandLogo, { FaurusMark } from '../logos/BrandLogo.jsx';
import Buddy from './Buddy.jsx';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon, iconForType } from './icons.jsx';
import {
  SQUARE_COUNT, gridCell, sideOf, tokenPoint, clusterOffset, hopPath, prefersReducedMotion,
} from './boardGeometry.js';

const money = new Intl.NumberFormat('en-US');
export const defaultMoney = (n) => `$${money.format(n)}`;

const DEFAULT_TYPE_LABELS = {
  property: 'Company', station: 'Network', utility: 'Utility', tax: 'Tax',
  chance: 'Pitch Deck', chest: 'Market Pulse', go: 'Start', jail: 'Audit',
  parking: 'Free square', gotojail: 'Go to Audit',
};

export function toSet(v) {
  if (!v) return new Set();
  if (v instanceof Set) return v;
  return new Set(Array.isArray(v) ? v.map(Number) : Object.keys(v).filter((k) => v[k]).map(Number));
}

/** Dark or light text for a background colour (hex only; falls back to dark). */
export function readableOn(color) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return '#0b0d12';
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((k) => {
    const c = parseInt(h.slice(k, k + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.22 ? '#0b0d12' : '#ffffff';
}

const initialOf = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();
const shortName = (name) => { const w = String(name || '').trim().split(/\s+/)[0] || '?'; return w.length > 7 ? `${w.slice(0, 6)}…` : w; };

const OWNABLE = new Set(['property', 'station', 'utility']);
const BLANK = Array.from({ length: 40 }, (_, i) => ({ name: `Square ${i + 1}`, type: 'blank' }));

function typeKey(sq) {
  return iconForType(sq?.type) || (sq?.type === 'property' || sq?.color ? 'property' : String(sq?.type || 'square'));
}

function buildingText(level) {
  if (!level) return 'No buildings';
  if (level >= 5) return 'An HQ';
  return `${level} ${level === 1 ? 'office' : 'offices'}`;
}

function Buildings({ level }) {
  if (!level) return null;
  if (level >= 5) return <span className="fo-bld fo-bld-hq" aria-hidden="true" />;
  return (
    <span className="fo-bld-row" aria-hidden="true">
      {Array.from({ length: level }, (_, k) => <span key={k} className="fo-bld" />)}
    </span>
  );
}

export function Logo({ compact = false }) {
  return (
    <div className={`fo-logo${compact ? ' fo-logo-compact' : ''}`} translate="no">
      <span className="fo-logo-mark fo-logo-faurus" aria-hidden="true"><FaurusMark size={22} /></span>
      <span className="fo-logo-word">Folonomy</span>
    </div>
  );
}

function squareLabel(i, sq, ctx) {
  // starts with the visible text (name, then price) so the spoken name matches what is on screen
  const shownPrice = sq?.price != null && ctx.side !== 'corner' ? ` ${ctx.formatMoney(sq.price)}` : '';
  const parts = [`${sq?.name || `Square ${i + 1}`}${shownPrice}`, ctx.typeLabel];
  if (sq?.groupName) parts.push(sq.groupName);
  if (sq?.price != null && ctx.kind === 'tax') parts.push('you pay this amount');
  if (!ctx.owner && OWNABLE.has(ctx.kind) && sq?.price != null) parts.push('for sale');
  if (ctx.owner) parts.push(`owned by ${ctx.owner.name || 'a player'}`);
  if (ctx.level) parts.push(buildingText(ctx.level));
  if (ctx.isMortgaged) parts.push('mortgaged');
  if (ctx.here.length) parts.push(`here: ${ctx.here.map((t) => t.name).join(', ')}`);
  return parts.join(', ');
}

function SquareDetail({ i, sq, owner, level, isMortgaged, here, formatMoney, typeLabel, onClose, extra }) {
  const titleId = useId();
  const closeRef = useRef(null);
  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, [i]);
  const kind = typeKey(sq);
  return (
    <div
      className="fo-detail"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
      style={sq?.color ? { '--band': sq.color } : undefined}
    >
      {sq?.color ? <div className="fo-detail-band" aria-hidden="true" /> : null}
      <div className="fo-detail-head">
        <div className="fo-detail-titles">
          <p className="fo-detail-type">
            {kind !== 'property' && iconForType(sq?.type) ? <Icon name={iconForType(sq.type)} size={14} /> : null}
            {typeLabel}
          </p>
          <h2 id={titleId} className="fo-detail-name">
            {sq?.brand ? <BrandLogo brand={sq.brand.startsWith('name:') ? null : sq.brand} name={sq.name} className="fo-detail-logo" /> : null}
            {sq?.name || `Square ${i + 1}`}
          </h2>
        </div>
        <button ref={closeRef} type="button" className="fo-iconbtn" onClick={onClose} aria-label="Close square details">
          <Icon name="close" size={18} />
        </button>
      </div>
      <dl className="fo-detail-list">
        {sq?.price != null && (<><dt>{kind === 'tax' ? 'You pay' : 'Price'}</dt><dd className="fo-num">{formatMoney(sq.price)}</dd></>)}
        {(OWNABLE.has(kind) || owner) && (
          <>
            <dt>Owner</dt>
            <dd>
              {owner ? (
                <span className="fo-owner-tag"><span className="fo-dot" style={{ background: owner.color }} aria-hidden="true" />{owner.name || 'Owned'}</span>
              ) : 'For sale'}
            </dd>
          </>
        )}
        {kind === 'property' && (<><dt>Buildings</dt><dd>{buildingText(level)}</dd></>)}
        {isMortgaged && (<><dt>Status</dt><dd className="fo-warn">Mortgaged: earns no rent</dd></>)}
        {here.length > 0 && (<><dt>Here now</dt><dd>{here.map((t) => t.name).join(', ')}</dd></>)}
      </dl>
      {Array.isArray(sq?.rent) && sq.rent.length > 0 && (
        <table className="fo-rent">
          <caption className="fo-sr">Rent by buildings</caption>
          <tbody>
            {sq.rent.map((r, k) => (
              <tr key={k} aria-current={k === level ? 'true' : undefined}>
                <th scope="row">{k === 0 ? 'Base rent' : k >= 5 ? 'With an HQ' : `With ${k} ${k === 1 ? 'office' : 'offices'}`}</th>
                <td className="fo-num">{formatMoney(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {extra}
    </div>
  );
}

// One square. Memoised on plain values (v0.4.4): a state push re-renders only the squares whose owner, buildings,
// mortgage, tokens, badge or focus changed, not all 40 with their logos.
const Square = memo(function Square({
  i, sq, ownerColor, ownerName, level, isMortgaged, isCurrent, isOpen, tabbable, badgeText, badgeLabel, hereNames,
  formatMoney, typeLabel, showDetail, onSq, setRef,
}) {
  const side = sideOf(i);
  const { row, col } = gridCell(i);
  const kind = typeKey(sq);
  const icon = iconForType(sq.type);
  const owner = ownerColor ? { color: ownerColor, name: ownerName } : null;
  const here = hereNames ? hereNames.split('\u0001').map((name) => ({ name })) : [];
  const ctx = { kind, side, owner, level, isMortgaged, here, formatMoney, typeLabel };
  const label = squareLabel(i, sq, ctx);
  return (
    <button
      ref={(el) => setRef(i, el)}
      type="button"
      className="fo-sq"
      data-side={side}
      data-kind={kind}
      data-home={sq.home ? "" : undefined}
      data-brand={sq.brand ? 'true' : undefined}
      data-owned={owner ? 'true' : undefined}
      data-mortgaged={isMortgaged ? 'true' : undefined}
      data-current={isCurrent ? 'true' : undefined}
      data-open={isOpen ? 'true' : undefined}
      tabIndex={tabbable ? 0 : -1}
      style={{ gridRow: row, gridColumn: col, '--band': sq.color || sq.band || 'transparent', '--own': ownerColor || 'transparent' }}
      aria-label={badgeText ? `${label}, ${badgeLabel || badgeText}` : label}
      title={sq.brand ? sq.name : undefined}
      aria-haspopup={showDetail ? 'dialog' : undefined}
      onClick={() => onSq('click', i)}
      onKeyDown={(e) => onSq('key', i, e)}
      onFocus={() => onSq('focus', i)}
    >
      <span className="fo-sq-inner" aria-hidden="true">
        {OWNABLE.has(kind) && (
          <span className="fo-sq-band"><Buildings level={level} /></span>
        )}
        <span className="fo-sq-body">
          {sq.brand ? (
            <BrandLogo brand={sq.brand.startsWith('name:') ? null : sq.brand} name={sq.name} className="fo-sq-logo" />
          ) : icon && <Icon name={icon} className="fo-sq-icon" />}
          {/* companies show their mark only; the name is in the label and the tooltip */}
          {sq.brand ? null : <span className="fo-sq-name">{sq.name}</span>}
          {sq.price != null && side !== 'corner' && !owner && <span className="fo-sq-price">{formatMoney(sq.price)}</span>}
          {owner && side !== 'corner' && (
            <span className="fo-sq-ownertag" style={{ '--own': ownerColor, color: readableOn(ownerColor) }}>
              <span className="fo-sq-ownerfull">{shortName(ownerName)}</span>
              <span className="fo-sq-ownerinit">{initialOf(ownerName)}</span>
            </span>
          )}
        </span>
        {owner && <span className="fo-sq-owner" />}
        {isMortgaged && <span className="fo-sq-mort" />}
        {badgeText ? <span className="fo-sq-badge">{badgeText}</span> : null}
      </span>
    </button>
  );
});

function TokenLayer({ tokens, currentPlayerId, hopMs, onMoveEnd }) {
  // own ref: a parent's ref is not attached yet when this child's first layout effect runs
  const layerRef = useRef(null);
  const prevPos = useRef(new Map());
  const els = useRef(new Map());
  const anims = useRef(new Map());
  const endRef = useRef(onMoveEnd);
  useEffect(() => { endRef.current = onMoveEnd; }, [onMoveEnd]);

  const placed = useMemo(() => {
    const counts = new Map();
    tokens.forEach((t) => counts.set(t.position, (counts.get(t.position) || 0) + 1));
    const seen = new Map();
    return tokens.map((t) => {
      const k = seen.get(t.position) || 0;
      seen.set(t.position, k + 1);
      const { x, y } = tokenPoint(t.position);
      const { ox, oy } = clusterOffset(k, counts.get(t.position), t.position % 10 === 0, sideOf(t.position));
      return { ...t, x, y, ox, oy };
    });
  }, [tokens]);

  useLayoutEffect(() => {
    const W = layerRef.current?.clientWidth || 0;
    const reduce = prefersReducedMotion();
    for (const t of placed) {
      const prev = prevPos.current.get(t.id);
      prevPos.current.set(t.id, t.position);
      if (prev === undefined || prev === t.position) continue;
      const el = els.current.get(t.id);
      if (!el || !W || typeof el.animate !== 'function') { endRef.current?.(t.id, t.position); continue; }
      // interrupted mid-hop: start the new move from where the token is now
      const running = anims.current.get(t.id);
      const from = running ? getComputedStyle(el).transform : null;
      running?.cancel();

      const at = (i, lift = 0, s = 1) => {
        const c = tokenPoint(i);
        return `translate(${(c.x + t.ox) * W}px, ${(c.y + t.oy) * W - lift}px) scale(${s})`;
      };
      const mid = (a, b, lift, s) => {
        const ca = tokenPoint(a); const cb = tokenPoint(b);
        return `translate(${((ca.x + cb.x) / 2 + t.ox) * W}px, ${((ca.y + cb.y) / 2 + t.oy) * W - lift}px) scale(${s})`;
      };

      let anim;
      if (reduce) {
        anim = el.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
      } else {
        const path = hopPath(prev, t.position);
        const n = path.length;
        const adjacent = n > 1 || (prev + 1) % SQUARE_COUNT === t.position || (prev - 1 + SQUARE_COUNT) % SQUARE_COUNT === t.position;
        const up = 'cubic-bezier(.2,.7,.4,1)';
        const down = 'cubic-bezier(.6,0,.8,.35)';
        const frames = [{ transform: from && from !== 'none' ? from : at(prev), offset: 0, easing: up }];
        if (!adjacent) {
          frames.push({ transform: mid(prev, t.position, Math.min(64, W * 0.14), 1.25), offset: 0.5, easing: down });
          frames.push({ transform: at(t.position), offset: 1 });
        } else {
          const lift = Math.max(6, Math.min(16, W * 0.022));
          path.forEach((to, k) => {
            const from = k === 0 ? prev : path[k - 1];
            frames.push({ transform: mid(from, to, lift, 1.12), offset: (k + 0.5) / n, easing: down });
            frames.push({ transform: at(to), offset: (k + 1) / n, easing: up });
          });
        }
        anim = el.animate(frames, { duration: adjacent ? Math.max(1, n) * hopMs : 460 });
      }
      el.dataset.moving = 'true';
      anims.current.set(t.id, anim);
      const done = () => { delete el.dataset.moving; anims.current.delete(t.id); };
      anim.onfinish = () => { done(); endRef.current?.(t.id, t.position); };
      anim.oncancel = done;
    }
    // forget tokens that left the game
    const ids = new Set(placed.map((t) => t.id));
    for (const id of [...prevPos.current.keys()]) if (!ids.has(id)) prevPos.current.delete(id);
  }, [placed, hopMs]);

  useEffect(() => {
    const running = anims.current;
    return () => { running.forEach((a) => a.cancel()); running.clear(); };
  }, []);

  return (
    <div className="fo-token-layer" aria-hidden="true" ref={layerRef}>
      {placed.map((t) => (
        <div
          key={t.id}
          className="fo-token-slot"
          data-current={t.id === currentPlayerId ? 'true' : undefined}
          ref={(el) => { if (el) els.current.set(t.id, el); else els.current.delete(t.id); }}
          style={{ '--x': t.x + t.ox, '--y': t.y + t.oy }}
        >
          <div className="fo-token" style={{ '--tok': t.color }}><Buddy id={t.avatar} color={t.color} mood={t.mood} still={!t.mood || t.mood === 'idle'} /></div>
        </div>
      ))}
    </div>
  );
}

export default function Board({
  squares = [],
  owners = {},
  buildings = {},
  mortgaged,
  tokens = [],
  currentPlayerId,
  onSquareClick,
  onTokenMoveEnd,
  children,
  overlay,
  detailSquare,
  onDetailClose,
  showDetail = true,
  hopMs = 120,
  formatMoney = defaultMoney,
  typeLabels,
  label = 'Folonomy board',
  className = '',
  renderDetailExtra,
  badges = {}, // { [square index]: { text, label } }: a short live badge, e.g. the café pot
}) {
  const sqRefs = useRef([]);
  const lastOpener = useRef(null);
  const hintId = useId();
  const [focusIdx, setFocusIdx] = useState(0);
  const [openIdx, setOpenIdx] = useState(null);
  const controlled = detailSquare !== undefined;
  const shownIdx = controlled ? detailSquare : openIdx;
  const mortSet = useMemo(() => toSet(mortgaged), [mortgaged]);
  const labels = useMemo(() => ({ ...DEFAULT_TYPE_LABELS, ...(typeLabels || {}) }), [typeLabels]);

  const tokensAt = useMemo(() => {
    const m = new Map();
    tokens.forEach((t) => { if (!m.has(t.position)) m.set(t.position, []); m.get(t.position).push(t); });
    return m;
  }, [tokens]);
  const currentPos = tokens.find((t) => t.id === currentPlayerId)?.position;

  const typeLabelOf = useCallback((sq) => {
    const k = typeKey(sq);
    return labels[k] || labels[sq?.type] || (sq?.type ? String(sq.type).replace(/[_-]/g, ' ') : 'Square');
  }, [labels]);

  const open = (i) => {
    setFocusIdx(i);
    lastOpener.current = i;
    onSquareClick?.(i);
    if (showDetail && !controlled) setOpenIdx((cur) => (cur === i ? null : i));
  };

  const close = () => {
    if (controlled) onDetailClose?.(); else setOpenIdx(null);
    const i = lastOpener.current;
    if (i != null) requestAnimationFrame(() => sqRefs.current[i]?.focus({ preventScroll: true }));
  };

  const move = (i) => {
    const n = ((i % SQUARE_COUNT) + SQUARE_COUNT) % SQUARE_COUNT;
    setFocusIdx(n);
    sqRefs.current[n]?.focus();
  };

  const onKey = (e, i) => {
    const k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowDown') { e.preventDefault(); move(i + 1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp') { e.preventDefault(); move(i - 1); }
    else if (k === 'Home') { e.preventDefault(); move(0); }
    else if (k === 'End') { e.preventDefault(); move(SQUARE_COUNT - 1); }
    else if (k === 'Escape' && shownIdx != null) { e.preventDefault(); close(); }
  };

  const shown = shownIdx != null && showDetail ? squares[shownIdx] : null;
  // stable handlers for the memoised squares: they call the latest open/onKey through a ref
  const handlers = useRef(null);
  handlers.current = { open, onKey };
  const onSq = useCallback((what, i, e) => {
    if (what === 'click') handlers.current.open(i);
    else if (what === 'key') handlers.current.onKey(e, i);
    else setFocusIdx(i);
  }, []);
  const setRef = useCallback((i, el) => { sqRefs.current[i] = el; }, []);

  return (
    <div className={`fo-board ${className}`.trim()} data-covered={overlay || shown ? 'true' : undefined}>
      <div className="fo-board-grid" role="group" aria-label={label} aria-describedby={hintId}>
        <p id={hintId} className="fo-sr">Use the arrow keys to move along the board. Press Enter to open a square.</p>
        {Array.from({ length: SQUARE_COUNT }, (_, i) => {
          const sq = squares[i] || BLANK[i];
          const owner = owners?.[i];
          const here = tokensAt.get(i);
          return (
            <Square
              key={i} i={i} sq={sq} ownerColor={owner?.color || null} ownerName={owner?.name || null}
              level={Number(buildings?.[i] || 0)} isMortgaged={mortSet.has(i)} isCurrent={i === currentPos} isOpen={i === shownIdx}
              tabbable={i === focusIdx} badgeText={badges[i]?.text || null} badgeLabel={badges[i]?.label || null}
              hereNames={here ? here.map((t) => t.name).join('\u0001') : ''} formatMoney={formatMoney} typeLabel={typeLabelOf(sq)}
              showDetail={showDetail} onSq={onSq} setRef={setRef}
            />
          );
        })}

        <div className="fo-board-center" data-covered={overlay || shown ? 'true' : undefined}>
          <div className="fo-center-content" inert={overlay || shown ? true : undefined}>
            <Logo />
            {children}
          </div>
          {overlay ? <div className="fo-center-overlay">{overlay}</div> : null}
          {shown ? (
            <div className="fo-center-overlay fo-center-detail" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
              <SquareDetail
                i={shownIdx}
                sq={shown}
                owner={owners?.[shownIdx]}
                level={Number(buildings?.[shownIdx] || 0)}
                isMortgaged={mortSet.has(shownIdx)}
                here={tokensAt.get(shownIdx) || []}
                formatMoney={formatMoney}
                typeLabel={typeLabelOf(shown)}
                onClose={close}
                extra={renderDetailExtra ? renderDetailExtra(shownIdx) : null}
              />
            </div>
          ) : null}
        </div>
      </div>
      <TokenLayer tokens={tokens} currentPlayerId={currentPlayerId} hopMs={hopMs} onMoveEnd={onTokenMoveEnd} />
    </div>
  );
}
