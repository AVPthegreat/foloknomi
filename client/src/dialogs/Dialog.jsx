// The shell every Folonomy dialog uses: a bottom sheet on phones (< 640px wide), a centred modal on laptops.
// Focus moves into the dialog on open, Tab and Shift+Tab stay inside it, and focus returns to where it was
// on close. Escape, the close button and a tap on the backdrop close it only when `onClose` is given and
// `dismissible` is not false (a debt or a buy decision must be answered, so those pass dismissible={false}).
// With several dialogs open, only the top one reacts to keys.
//
// Props
//   title          heading (required; it names the dialog for screen readers)
//   eyebrow        small line above the title, e.g. "For sale"
//   icon           icon name from ./icons.jsx shown beside the title
//   band           CSS colour for a stripe on top (a colour set)
//   onClose()      called by Escape / close button / backdrop when dismissible
//   dismissible    default true when onClose is given
//   size           'sm' | 'md' (default) | 'lg'
//   footer         node for the sticky action row at the bottom
//   role           'dialog' (default) or 'alertdialog'
//   describedBy    id of the element that describes the dialog
//   initialFocus   ref of the element to focus first (default: the first [data-autofocus], else the dialog
//                  itself, so Enter never fires a first control such as Sell by accident; Tab enters the controls)
//   inline         render in place with no backdrop or portal (for galleries and tests)
//   container      DOM node to portal into (default document.body)
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.jsx';

const FOCUSABLE = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
const stack = [];
let scrollLocks = 0;
let savedOverflow = '';

function focusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

export default function Dialog({
  title, eyebrow, icon, band, onClose, dismissible, size = 'md', footer, role = 'dialog', describedBy,
  initialFocus, inline = false, container, className = '', children,
}) {
  const panelRef = useRef(null);
  const titleId = useId();
  const token = useRef({}).current;
  const canClose = !!onClose && dismissible !== false;
  const closeRef = useRef(onClose);
  useLayoutEffect(() => { closeRef.current = onClose; });

  // open: join the stack, lock page scroll, move focus in; close: give focus back
  useLayoutEffect(() => {
    if (inline) return undefined;
    const panel = panelRef.current;
    const before = document.activeElement;
    stack.push(token);
    if (scrollLocks === 0) { savedOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    scrollLocks += 1;
    const target = (initialFocus && initialFocus.current) || panel.querySelector('[data-autofocus]:not(:disabled)') || panel;
    target.focus({ preventScroll: true });
    return () => {
      const i = stack.indexOf(token);
      if (i >= 0) stack.splice(i, 1);
      scrollLocks -= 1;
      if (scrollLocks === 0) document.body.style.overflow = savedOverflow;
      if (before && typeof before.focus === 'function' && document.contains(before)) before.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inline]);

  useEffect(() => {
    if (inline) return undefined;
    const onKey = (e) => {
      if (stack[stack.length - 1] !== token) return;
      const panel = panelRef.current;
      if (!panel) return;
      if (e.key === 'Escape') {
        if (canClose) { e.preventDefault(); e.stopPropagation(); closeRef.current?.(); }
        return;
      }
      if (e.key !== 'Tab') return;
      const list = focusables(panel);
      if (!list.length) { e.preventDefault(); panel.focus(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;
      if (!panel.contains(active)) { e.preventDefault(); first.focus(); return; }
      if (e.shiftKey && (active === first || active === panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    // focus that escapes (a click on the page behind on desktop) is pulled back in
    const onFocusIn = (e) => {
      if (stack[stack.length - 1] !== token) return;
      const panel = panelRef.current;
      if (panel && !panel.contains(e.target)) (focusables(panel)[0] || panel).focus({ preventScroll: true });
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocusIn);
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('focusin', onFocusIn); };
  }, [inline, canClose, token]);

  // a backdrop tap closes only if the press both started and ended on the backdrop
  const downOnBackdrop = useRef(false);
  const backdropProps = canClose ? {
    onPointerDown: (e) => { downOnBackdrop.current = e.target === e.currentTarget; },
    onClick: (e) => { if (downOnBackdrop.current && e.target === e.currentTarget) closeRef.current?.(); downOnBackdrop.current = false; },
  } : {};

  const panel = (
    <div
      ref={panelRef}
      className={`fo-dlg ${className}`.trim()}
      data-size={size}
      role={role}
      aria-modal={inline ? undefined : 'true'}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      tabIndex={-1}
    >
      {!inline && <div className="fo-dlg-grab" aria-hidden="true" />}
      {band && <div className="fo-dlg-band" style={{ '--band': band }} aria-hidden="true" />}
      <div className="fo-dlg-head">
        {icon && <span className="fo-dlg-icon"><Icon name={icon} size={20} /></span>}
        <div className="fo-dlg-titles">
          {eyebrow && <p className="fo-dlg-eyebrow">{eyebrow}</p>}
          <h2 id={titleId} className="fo-dlg-title">{title}</h2>
        </div>
        {canClose && (
          <button type="button" className="fo-iconbtn fo-dlg-x" aria-label="Close" onClick={() => closeRef.current?.()}>
            <Icon name="close" size={18} />
          </button>
        )}
      </div>
      <div className="fo-dlg-body">{children}</div>
      {footer && <div className="fo-dlg-foot">{footer}</div>}
    </div>
  );

  if (inline) return <div className="fo-dlg-inline">{panel}</div>;
  const layer = (
    <div className="fo-dlg-layer">
      <div className="fo-dlg-backdrop" aria-hidden="true" />
      <div className="fo-dlg-place" {...backdropProps}>{panel}</div>
    </div>
  );
  if (typeof document === 'undefined') return null;
  return createPortal(layer, container || document.body);
}

// A message from the server ({t:'error', message}) shown inside the dialog. Announced at once.
export function ErrorNote({ message }) {
  if (!message) return null;
  return (
    <p className="fo-dlg-error" role="alert">
      <Icon name="alert" size={16} />
      <span>{message}</span>
    </p>
  );
}

// Stops double sends: after a tap, buttons wait until the game state moves on (seq changes),
// an error arrives, or 4 seconds pass. Usage: const [busy, run] = usePending(game.seq, error);
export function usePending(seq, error) {
  const [busyAt, setBusyAt] = useState(null);
  const [lastSeq, setLastSeq] = useState(seq);
  const [lastErr, setLastErr] = useState(error);
  if (seq !== lastSeq || error !== lastErr) {
    setLastSeq(seq);
    setLastErr(error);
    if (busyAt !== null) setBusyAt(null);
  }
  useEffect(() => {
    if (busyAt === null) return undefined;
    const id = setTimeout(() => setBusyAt(null), 4000);
    return () => clearTimeout(id);
  }, [busyAt]);
  const run = (fn) => () => { if (busyAt !== null) return; setBusyAt(Date.now()); fn(); };
  return [busyAt !== null, run];
}

// Small shared bits
export function Avatar({ player, size = 28 }) {
  if (!player) return null;
  const color = player.color || '#5b657d';
  return (
    <span className="fo-dlg-avatar" style={{ '--pc': color, width: size, height: size, fontSize: Math.round(size * 0.46) }} aria-hidden="true">
      <span style={{ color: readable(color) }}>{(String(player.name || '?').trim()[0] || '?').toUpperCase()}</span>
    </span>
  );
}
function readable(color) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(color || ''));
  if (!m) return '#0b0d12';
  const [r, g, b] = [0, 2, 4].map((k) => { const c = parseInt(m[1].slice(k, k + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#0b0d12' : '#ffffff';
}

export function Levels({ houses, label }) {
  // 0-4 houses as small blocks, 5 = one wide block (hotel)
  return (
    <span className="fo-dlg-levels" role="img" aria-label={label || (houses === 5 ? 'hotel' : `${houses} house${houses === 1 ? '' : 's'}`)}>
      {houses === 5 ? <span className="fo-dlg-hq" /> : [0, 1, 2, 3].map((k) => <span key={k} className="fo-dlg-house" data-on={k < houses ? '' : undefined} />)}
    </span>
  );
}
