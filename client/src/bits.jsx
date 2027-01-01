// Small shared pieces: avatar, chat, event log, a clock hook and a modal dialog.
import { useEffect, useId, useRef, useState } from 'react';
import { send } from './net.js';
import { readableOn } from './ui/Board.jsx';
import { Icon } from './ui/icons.jsx';

export function Avatar({ name, color, size = 32 }) {
  return (
    <span className="avatar" aria-hidden="true" style={{ '--pc': color, color: readableOn(color), width: size, height: size, fontSize: size * 0.44 }}>
      {(String(name || '?').trim()[0] || '?').toUpperCase()}
    </span>
  );
}

export function useNow(active, ms = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}

export function ChatBox({ room, compact = false, you = null }) {
  const [text, setText] = useState('');
  const listRef = useRef(null);
  const inputId = useId();
  const items = room.chat.slice(-60);
  const last = items.length ? items[items.length - 1].seq : 0;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last]);
  const nameOf = (id) => room.members.find((m) => m.id === id)?.name || 'someone';
  return (
    <div className="chat" data-compact={compact ? 'true' : undefined}>
      <ol className="chat-list" ref={listRef} aria-label="Chat messages" aria-live="polite">
        {items.length === 0 && <li className="muted small">No messages yet. Say hi.</li>}
        {items.map((c) => (
          <li key={c.seq} data-kind={c.kind} data-mine={you && c.from === you ? 'true' : undefined}>
            {c.from ? <b>{c.from === you ? 'You' : nameOf(c.from)}</b> : null} <span>{c.text}</span>
          </li>
        ))}
      </ol>
      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (t && send({ t: 'chat', text: t })) setText(''); }}>
        <label htmlFor={inputId} className="fo-sr">Chat message</label>
        <input id={inputId} name="chat" maxLength={240} autoComplete="off" placeholder="Say something…" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="fo-btn ghost small" disabled={!text.trim()}>Send</button>
      </form>
    </div>
  );
}

const KIND_LABEL = { good: 'Gain', bad: 'Cost', warn: 'Warning', card: 'Card', trade: 'Trade', bid: 'Bid', roll: 'Roll', turn: 'Turn', info: '' };

// The opening line "Turn order by roll: Asha 11, Ravi 9, ..." (kind 'order'): [{ name, roll }] in play order, or null.
export const isOrderLine = (l) => !!l && (l.kind === 'order' || /^turn order by roll:/i.test(String(l.text || '')));
export function parseTurnOrder(text) {
  const m = /:\s*(.+?)\.?$/.exec(String(text || ''));
  if (!m) return null;
  // "Asha 11" or, after a tie, "Asha 7 then 9"
  const rows = m[1].split(/,\s*/).map((part) => {
    const r = /^(.*?\S)\s+\(?(\d+(?:\s+then\s+\d+)*)\)?$/.exec(part.trim());
    return r ? { name: r[1], rolls: r[2].split(/\s+then\s+/).map(Number) } : { name: part.trim(), rolls: [] };
  }).filter((r) => r.name);
  return rows.length ? rows : null;
}

// The turn order as numbered pills: 1 Asha 11 · 2 Ravi 9 ...
export function TurnOrder({ text, players = [], current = null, className = '' }) {
  const rows = parseTurnOrder(text);
  if (!rows) return <span className={className}>{text}</span>;
  const colorOf = (name) => players.find((p) => p.name === name)?.color;
  return (
    <ol className={`turn-order ${className}`.trim()} aria-label="Turn order, decided by a roll">
      {rows.map((r, k) => (
        <li key={`${r.name}-${k}`} style={colorOf(r.name) ? { '--pc': colorOf(r.name) } : undefined} aria-current={current && r.name === current ? 'true' : undefined}>
          <span className="turn-order-n fo-num" aria-hidden="true">{k + 1}</span>
          <span className="fo-sr">{k + 1}. </span>
          <span className="turn-order-name">{r.name}</span>
          {r.rolls.length ? (
            <span className="turn-order-roll fo-num">
              <span className="fo-sr">rolled {r.rolls.join(' then ')}</span>
              <span aria-hidden="true">{r.rolls.join(' → ')}</span>
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export function EventLog({ game, limit = 60 }) {
  const items = game.log.slice(-limit).reverse();
  return (
    <ol className="log" aria-label="Game events, newest first">
      {items.length === 0 && <li className="muted small">Nothing has happened yet.</li>}
      {items.map((l, k) => (isOrderLine(l) ? (
        <li key={l.seq} data-kind="order" data-new={k === 0 ? 'true' : undefined}>
          <span className="log-order-title">Turn order by roll</span>
          <TurnOrder text={l.text} players={game.players} />
        </li>
      ) : (
        <li key={l.seq} data-kind={l.kind} data-new={k === 0 ? 'true' : undefined}>
          {KIND_LABEL[l.kind] ? <span className="fo-sr">{KIND_LABEL[l.kind]}: </span> : null}
          {l.text}
        </li>
      )))}
    </ol>
  );
}

// A modal built on <dialog>: focus trap, Escape and the backdrop all close it.
export function Modal({ open, onClose, title, children, wide = false, footer }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="modal" data-wide={wide ? 'true' : undefined} aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open ? (
        <div className="modal-inner">
          <header className="modal-head">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="fo-iconbtn" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
          </header>
          <div className="modal-body">{children}</div>
          {footer ? <footer className="modal-foot">{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}
