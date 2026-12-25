// Presentation timing for the game screen, fed by the server's fx hints and log: the dice roll, tokens waiting
// for the dice to land, your own card, and the centre headlines (one at a time, about 2 seconds each).
import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../ui/boardGeometry.js';
import { THEME, cardParts } from '../theme.js';
import { headlineFor, lastSeq } from './logic.js';

// A short buzz on phones, only after the player has touched the page (browsers block it before).
export function buzz(pattern) {
  try { if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(pattern); } catch { /* ignore */ }
}

export default function useGameFx(room, you) {
  const g = room.game;
  const [roll, setRoll] = useState({ id: 0, values: g.dice || [3, 4] });
  const [card, setCard] = useState(null);
  const [shownPos, setShownPos] = useState(() => Object.fromEntries(g.players.map((p) => [p.id, p.pos])));
  const [heads, setHeads] = useState([]);
  const [head, setHead] = useState(null);
  const holdUntil = useRef(0);
  const lastFx = useRef(0);
  const lastHead = useRef(lastSeq(g));
  const timers = useRef([]);

  // Timers outlive later snapshots (a computer often acts again before a card shows); cleared when the screen goes.
  useEffect(() => () => { timers.current.forEach(clearTimeout); timers.current = []; }, []);

  useEffect(() => {
    const fresh = (room.fx || []).filter((f) => f.seq > lastFx.current);
    if (!fresh.length) return;
    lastFx.current = fresh[fresh.length - 1].seq;
    const later = (fn, ms = 0) => {
      const id = setTimeout(() => { timers.current = timers.current.filter((x) => x !== id); fn(); }, ms);
      timers.current.push(id);
    };
    const dice = [...fresh].reverse().find((f) => f.kind === 'dice');
    if (dice) {
      later(() => setRoll({ id: dice.seq, values: dice.dice }));
      if (!prefersReducedMotion()) holdUntil.current = Date.now() + 700;
    }
    const settle = Math.max(0, holdUntil.current - Date.now()) + (dice ? 650 : 0);
    const news = [];
    const c = [...fresh].reverse().find((f) => f.kind === 'card');
    if (c) {
      const parts = cardParts(c.deck, c.card, c.text);
      const drawer = g.players.find((p) => p.id === c.pid);
      // your own card opens big over the board; somebody else's is a centre headline
      if (c.pid === you) later(() => setCard({ key: c.seq, deck: c.deck, mine: true, who: drawer?.name, ...parts }), settle);
      else news.push({ id: `c${c.seq}`, kind: 'card', eyebrow: `${THEME.decks[c.deck]?.name || 'Card'} · ${drawer?.name || 'someone'}`, main: parts.title, sub: parts.text, color: drawer?.color, ms: 3600 });
    }
    for (const l of g.log) {
      if (l.seq <= lastHead.current) continue;
      const h = headlineFor(l, g);
      if (h) news.push(h.kind === 'buy' ? { ...h, ms: 2600 } : h);
    }
    lastHead.current = Math.max(lastHead.current, lastSeq(g));
    if (news.length) {
      const at = Date.now() + settle;
      setHeads((q) => [...q, ...news.map((n) => ({ ...n, at }))].slice(-3));
    }
    if (fresh.some((f) => f.kind === 'move' && f.pid === you)) buzz(12);
  }, [room, g, you]);

  // tokens follow the state, after the dice land
  useEffect(() => {
    const t = setTimeout(() => setShownPos(Object.fromEntries(g.players.map((p) => [p.id, p.pos]))), Math.max(0, holdUntil.current - Date.now()));
    return () => clearTimeout(t);
  }, [g.seq, g.players]);

  // one headline at a time
  useEffect(() => {
    if (!heads.length) return undefined;
    const h = heads[0];
    const wait = Math.max(0, h.at - Date.now());
    const t1 = setTimeout(() => setHead(h), wait);
    const t2 = setTimeout(() => { setHead(null); setHeads((q) => q.slice(1)); }, wait + (h.ms || 2200));
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [heads]);

  // your card closes by itself after a while
  useEffect(() => {
    if (!card) return undefined;
    const t = setTimeout(() => setCard(null), 9000);
    return () => clearTimeout(t);
  }, [card]);

  return { roll, card, dismissCard: () => setCard(null), shownPos, head };
}
