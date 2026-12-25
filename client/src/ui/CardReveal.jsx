// A deck card that flips from its back to its face. Render it (e.g. in Board's `overlay`) when a card is drawn.
//
// Props
//   open          show the card (false renders nothing)
//   deck          deck name on the back and above the title, e.g. "Pitch Deck" / "Market Pulse"
//   title, text   card face
//   accent        CSS colour for the deck (default gold)
//   onDismiss()   the button (and Escape) call this
//   dismissLabel  default "Got it"
//   cardKey       change it to replay the flip for a new card while open
import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion } from './boardGeometry.js';

export default function CardReveal({ open = true, deck = 'Pitch Deck', title, text, accent, onDismiss, dismissLabel = 'Got it', cardKey, autoFocus = true, byline }) {
  const flipRef = useRef(null);
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const titleId = useId();
  const textId = useId();

  useLayoutEffect(() => {
    if (!open) return undefined;
    const flip = flipRef.current;
    const wrap = wrapRef.current;
    if (!flip || typeof flip.animate !== 'function') { if (autoFocus) btnRef.current?.focus({ preventScroll: true }); return undefined; }
    const reduce = prefersReducedMotion();
    const anims = [];
    if (reduce) {
      anims.push(wrap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' }));
    } else {
      anims.push(wrap.animate(
        [{ opacity: 0, transform: 'translateY(10px) scale(0.94)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }],
        { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
      ));
      anims.push(flip.animate(
        [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(0deg)', offset: 0.25 }, { transform: 'rotateY(180deg)' }],
        { duration: 760, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'backwards' },
      ));
    }
    const last = anims[anims.length - 1];
    const focus = () => { if (autoFocus) btnRef.current?.focus({ preventScroll: true }); };
    last.onfinish = focus;
    return () => anims.forEach((a) => a.cancel());
  }, [open, cardKey, autoFocus]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onDismiss?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onDismiss]);

  if (!open) return null;
  return (
    <div
      ref={wrapRef}
      className="fo-card-wrap"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={textId}
      style={accent ? { '--deck': accent } : undefined}
    >
      <div className="fo-card-flip" ref={flipRef}>
        <div className="fo-card-face fo-card-back" aria-hidden="true">
          <span className="fo-card-back-grid" />
          <span className="fo-card-back-name">{deck}</span>
        </div>
        <div className="fo-card-face fo-card-front">
          <p className="fo-card-deck">{deck}{byline ? <span className="fo-card-by"> · {byline}</span> : null}</p>
          <h2 id={titleId} className="fo-card-title">{title}</h2>
          <p id={textId} className="fo-card-text">{text}</p>
          <button ref={btnRef} type="button" className="fo-btn fo-btn-primary fo-card-btn" onClick={() => onDismiss?.()}>
            {dismissLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
