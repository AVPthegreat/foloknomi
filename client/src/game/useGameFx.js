// Plays the server's fx in order, one beat at a time: the dice, the walk, then what the square did. Each beat sets the
// token places, the centre message, the characters' moods and a sound. The server waits the same time (shared/beats.js).
// `view` is the game as shown so far: cash, owners and the turn follow the beats, so nothing is given away early.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { prefersReducedMotion, hopPath } from '../ui/boardGeometry.js';
import { beatMs } from '../../../shared/beats.js';
import { cardParts } from '../theme.js';
import { play } from '../sound.js';
import { beatText } from './beatText.js';
import { engineNarrates, logBeats, inPlayOrder } from './logFx.js';
import { mustAct } from './logic.js';

const lastSeq = (list) => (list || []).reduce((n, f) => Math.max(n, f.seq || 0), 0);
// v0.4.4: how far behind the live game the shown beats may run before other people's beats speed up / are skipped
export const BEHIND_MS = 3500;
export const FAR_BEHIND_MS = 9000;
export const YOUR_MOVE_BEHIND_MS = 2500;
export const BUILD_NOTE_MS = 4500;
// Beats that must still be shown when skipping: anything that happens to you, a card you drew, the end of the game.
export const mustShow = (f, you) => f.pid === you || f.to === you || f.kind === 'win' || f.kind === 'offer';

// A short buzz on phones, only after the player has touched the page (browsers block it before).
export function buzz(pattern) {
  try { if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(pattern); } catch { /* ignore */ }
}
const places = (g) => Object.fromEntries(g.players.map((p) => [p.id, p.pos]));
const patchPlayer = (v, id, fn) => ({ ...v, players: v.players.map((p) => (p.id === id ? { ...p, ...fn(p) } : p)) });

// The part of the state a beat makes visible.
function reveal(v, f) {
  const setOwner = (i, owner) => ({ ...v, props: { ...v.props, [i]: { ...v.props[i], owner } } });
  switch (f.kind) {
    case 'money': {
      let n = v;
      if (f.from) n = patchPlayer(n, f.from, (p) => ({ cash: p.cash - f.amount }));
      if (f.to) n = patchPlayer(n, f.to, (p) => ({ cash: p.cash + f.amount }));
      return n;
    }
    case 'buy': case 'won': return setOwner(f.square, f.pid);
    case 'jail': return patchPlayer(v, f.pid, () => ({ inJail: true }));
    case 'freed': return patchPlayer(v, f.pid, () => ({ inJail: false }));
    case 'rest': return f.skip ? patchPlayer(v, f.pid, () => ({ skipNext: true })) : v;
    case 'miss': return patchPlayer(v, f.pid, () => ({ skipNext: false }));
    case 'turn': return { ...v, turn: Math.max(0, v.players.findIndex((p) => p.id === f.pid)) };
    default: return v;
  }
}

export default function useGameFx(room, you) {
  const g = room.game;
  const [roll, setRoll] = useState({ id: 0, values: g.dice || [3, 4] });
  const [card, setCard] = useState(null);
  const [shownPos, setShownPos] = useState(() => places(g));
  const [beat, setBeat] = useState(null);
  const [moods, setMoods] = useState({});
  const [playing, setPlaying] = useState(false);
  const [view, setView] = useState(g);
  // v0.4.4: builds and office sales are a small pill, one combined line per player's run of builds (no centre, one sound)
  const [buildNote, setBuildNote] = useState(null);
  const noteTimer = useRef(null);
  const latest = useRef(g);
  const queue = useRef([]);
  const timer = useRef(null);
  const lastFx = useRef(Math.max(lastSeq(room.fx), lastSeq(g.log))); // joining or reloading does not replay
  const afterCard = useRef(false);

  const next = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = null;
    const now = latest.current;
    // fast-forward: fold other people's queued beats into the view at once, up to the next one that is yours
    const skipOthers = () => {
      while (queue.current.length && !mustShow(queue.current[0], you)) {
        const f = queue.current.shift();
        if (f.kind === 'dice') setRoll({ id: f.seq, values: f.dice });
        if (f.kind === 'move') setShownPos((p) => ({ ...p, [f.pid]: f.to }));
        if (f.kind === 'jail') setShownPos((p) => ({ ...p, [f.pid]: 10 }));
        setView((cur) => reveal(cur, f));
      }
      setBeat(null);
      setMoods({});
    };
    while (queue.current.length) {
      const f = queue.current.shift();
      const own = f.pid === you;
      setView((v) => reveal(v, f));
      if (f.kind === 'turn' && own) play('turn');
      if (f.kind === 'bid') play('bid');
      if (f.kind === 'offer' && f.to === you) play('offer');
      if (f.kind === 'win') play('win');
      if (f.kind === 'money' && afterCard.current) { play(f.to ? 'good' : 'pay'); afterCard.current = false; }
      if (f.kind === 'dice') { setRoll({ id: f.seq, values: f.dice }); setBeat(null); setMoods(f.pid ? { [f.pid]: 'roll' } : {}); play('dice', prefersReducedMotion()); }
      if (f.kind === 'move') {
        const hops = hopPath(f.from, f.to).length;
        setBeat(null);
        setMoods({ [f.pid]: 'walk' });
        setShownPos((p) => ({ ...p, [f.pid]: f.to }));
        if (hops > 1 || Math.abs(f.to - f.from) === 1) play('move', hops); else play('jump');
        if (own) buzz(12);
      }
      if (f.kind === 'jail') setShownPos((p) => ({ ...p, [f.pid]: 10 }));
      if (f.kind === 'build' || f.kind === 'sellb') {
        setBuildNote((cur) => {
          const same = cur && cur.pid === f.pid && cur.kind === f.kind;
          if (!same && own) play(f.kind === 'build' ? 'build' : 'sell'); // your own builds: one sound per run, others: none
          const squares = same ? (cur.squares.includes(f.square) ? cur.squares : [...cur.squares, f.square]) : [f.square];
          return { pid: f.pid, kind: f.kind, count: same ? cur.count + 1 : 1, squares, amount: (same ? cur.amount : 0) + (f.amount || 0), id: f.seq };
        });
        clearTimeout(noteTimer.current);
        noteTimer.current = setTimeout(() => setBuildNote(null), BUILD_NOTE_MS);
        continue;
      }
      const text = beatText(f, now, you);
      let ms = beatMs(f, own);
      if (text) {
        play(text.sound);
        setMoods({ [f.pid]: text.mood, ...(text.gain ? { [text.gain]: 'happy' } : {}) });
        if (f.kind === 'card') {
          afterCard.current = true;
          if (own) setCard({ key: f.seq, deck: f.deck, roll: f.roll || null, dice: f.dice || null, ...(f.title ? { title: f.title, text: f.text } : cardParts(f.deck, f.card, f.text)) });
        }
        if (ms && !(f.kind === 'card' && own)) setBeat({ ...text, id: f.seq, pid: f.pid });
      }
      if (f.kind === 'turn') afterCard.current = false;
      if (!ms) continue;
      // reading time is never cut for you; when other people's moves pile up (computers acting fast), theirs play
      // faster, and far behind they are skipped to the latest state so your own move is never held up (v0.4.4)
      const waiting = queue.current.reduce((n, x) => n + beatMs(x, x.pid === you), 0);
      // while the live game already waits on YOU, other people's beats play quickly (you are not kept waiting)
      const yourMove = mustAct(now, you);
      if (!own && waiting > (yourMove ? YOUR_MOVE_BEHIND_MS : FAR_BEHIND_MS)) { skipOthers(); continue; }
      if (!own && (yourMove || waiting > BEHIND_MS)) ms *= 0.4;
      if (prefersReducedMotion() && (f.kind === 'dice' || f.kind === 'move')) ms = 250;
      timer.current = setTimeout(() => { setCard(null); next(); }, ms);
      return;
    }
    setBeat(null);
    setMoods({});
    setShownPos(places(now));
    setView(now);
    setPlaying(false);
  }, [you]);

  useLayoutEffect(() => {
    latest.current = g;
    const since = lastFx.current;
    const newFx = (room.fx || []).filter((f) => f.seq > since);
    // our engine tells rent, tax, buys and whose turn in the log: play those lines as beats too (logFx.js)
    const told = engineNarrates(room.fx) ? [] : logBeats((g.log || []).filter((l) => l.seq > since), g);
    const fresh = inPlayOrder([...newFx, ...told]);
    lastFx.current = Math.max(since, lastSeq(newFx), lastSeq((g.log || []).filter((l) => l.seq > since)));
    if (fresh.length) queue.current.push(...fresh);
    if (document.hidden) queue.current = queue.current.filter((f) => f.kind === 'turn').slice(-1); // nobody is watching: jump to now
    if (timer.current) return;
    if (queue.current.some((f) => beatMs(f, f.pid === you))) setPlaying(true);
    next();
  }, [room, g, you, next]);
  useEffect(() => () => { clearTimeout(timer.current); timer.current = null; clearTimeout(noteTimer.current); }, []);

  const dismissCard = useCallback(() => { setCard(null); next(); }, [next]);
  // News that has not been queued yet counts as playing. Without this the first frame after a move already shows its outcome
  // (the ticket for sale), which takes the dice off the table just when they should roll.
  const pending = (room.fx || []).some((f) => f.seq > lastFx.current && beatMs(f, f.pid === you) > 0);
  return { roll, card, dismissCard, shownPos, beat, moods, playing: playing || pending, view, buildNote };
}
