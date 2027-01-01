// CardDialog: a drawn card flips from its back (deck name) to its face (headline + text).
// The engine has already applied the card when this shows; the dialog only reveals it. Escape, the
// button and the backdrop close it.
//
// Show it when: a {kind:'card'} entry arrives in snapshot.fx: { kind:'card', deck:'pivot'|'funding', card, pid, text }.
// cardFromFx(fx, theme, game, you) below turns that entry into these props.
//
// Props
//   deckName     e.g. "Pivot" / "Funding Round" (theme.decks[deck].name)
//   deckId       'pivot' | 'funding' (picks the accent colour)
//   text         the card text (the first sentence becomes the headline)
//   drawnBy      optional player name when someone else drew it ("Ravi drew")
//   keep         true for a get-out card the player keeps
//   accent       optional CSS colour for the deck
//   cardKey      change it to replay the flip for a new card while open
//   onClose()    close (sends nothing: cards need no answer)
import { useLayoutEffect, useRef } from 'react';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { splitCardText } from './rules.js';

const ACCENTS = { pivot: 'var(--f-pivot)', funding: 'var(--f-funding)' };

export function cardFromFx(fx, theme, game, you) {
  if (!fx || fx.kind !== 'card') return null;
  const card = theme.cards[fx.deck] && theme.cards[fx.deck][fx.card];
  const who = game && game.players.find((p) => p.id === fx.pid);
  return {
    deckId: fx.deck,
    deckName: (theme.decks[fx.deck] && theme.decks[fx.deck].name) || 'Card',
    text: fx.text || (card && card.text) || '',
    keep: !!card && card.kind === 'jailFree',
    drawnBy: who && who.id !== you ? who.name : null,
    cardKey: fx.seq,
  };
}

function reduced() {
  return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export default function CardDialog({ deckName = 'Card', deckId, text, drawnBy, keep = false, accent, cardKey, onClose }) {
  const flipRef = useRef(null);
  const btnRef = useRef(null);
  const { title, body } = splitCardText(text);
  const color = accent || ACCENTS[deckId] || '#f4c35a';

  useLayoutEffect(() => {
    const el = flipRef.current;
    if (!el || typeof el.animate !== 'function' || reduced()) return undefined;
    const anim = el.animate(
      [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(0deg)', offset: 0.3 }, { transform: 'rotateY(180deg)' }],
      { duration: 820, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'backwards' },
    );
    return () => anim.cancel();
  }, [cardKey]);

  return (
    <Dialog
      title={drawnBy ? `${drawnBy} drew a ${deckName} card` : `${deckName} card`}
      eyebrow={drawnBy ? 'Card drawn' : 'You drew'}
      icon="card"
      onClose={onClose}
      size="sm"
      initialFocus={btnRef}
      className="fo-dlg-card"
      describedBy="fo-card-text"
    >
      <div className="fo-cardx" style={{ '--deck': color }}>
        <div className="fo-cardx-flip" ref={flipRef} key={cardKey}>
          <div className="fo-cardx-face fo-cardx-back" aria-hidden="true">
            <span className="fo-cardx-grid" />
            <span className="fo-cardx-deck">{deckName}</span>
          </div>
          <div className="fo-cardx-face fo-cardx-front">
            <p className="fo-cardx-kicker">{deckName}</p>
            <p className="fo-cardx-title">{title}</p>
            {body && <p id="fo-card-text" className="fo-cardx-text">{body}</p>}
            {!body && <span id="fo-card-text" className="fo-sr">{title}</span>}
            {keep && <p className="fo-cardx-keep"><Icon name="key" size={16} />{drawnBy ? `${drawnBy} keeps this card until it is used` : 'You keep this card until you use it'}</p>}
          </div>
        </div>
      </div>
      <button ref={btnRef} type="button" className="fo-btn fo-btn-primary fo-btn-block" onClick={onClose}>Got it</button>
    </Dialog>
  );
}
