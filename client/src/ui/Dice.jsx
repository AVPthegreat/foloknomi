// Two 3D dice. Change `rollId` (any new value) to play a roll that lands on `values`.
//
// Props
//   values      [a, b] each 1..6 (shown at rest and where a roll lands)
//   rollId      change it to animate a roll (e.g. a counter or the server's roll id)
//   onRollEnd() called once both dice have settled
//   size        px per die (default 56; scales down on small screens via CSS)
//   showTotal   default true: "7" plus "Doubles" when a === b
//   label       accessible name prefix (default "Dice")
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from './boardGeometry.js';
import { DICE } from '../../../shared/beats.js';
import { ORIENT, FACES, PIPS } from './diceFaces.js';

const clampFace = (v) => Math.min(6, Math.max(1, Math.round(Number(v) || 1)));
const rot = ([x, y], z = 0) => `rotateZ(${z}deg) rotateX(${x}deg) rotateY(${y}deg)`;
const RISE = 'cubic-bezier(0.333, 0.667, 0.667, 1)'; // a thrown thing slows on the way up...
const FALL = 'cubic-bezier(0.333, 0, 0.667, 0.333)'; // ...and speeds up on the way down
// share of the turning and of the travel done at each strike: every bounce takes some speed away
const DONE = [0.4, 0.74, 0.9, 0.975, 1];

// Keyframes of one throw: `hits` are the ms at which the die strikes the table.
function throwFrames({ hits, from, to, tilt, travel }) {
  const total = hits[hits.length - 1];
  const at = (ms) => ms / total;
  const mix = (k) => [from[0] + (to[0] - from[0]) * DONE[k], from[1] + (to[1] - from[1]) * DONE[k]];
  const cube = [{ transform: rot(from, tilt - 70), offset: 0 }, ...hits.map((t, k) => ({ transform: rot(mix(k), tilt - 70 * (1 - DONE[k])), offset: at(t) }))];
  const slide = [{ transform: `translate(${travel[0]}%, ${travel[1]}%)`, offset: 0 }, ...hits.map((t, k) => ({ transform: `translate(${travel[0] * (1 - DONE[k])}%, ${travel[1] * (1 - DONE[k])}%)`, offset: at(t) }))];
  const up = (h) => ({ transform: `translateY(${-h * 100}%) scale(${1 + h * 0.22})` });
  const dark = (h) => ({ transform: `scale(${1 - h * 0.35})`, opacity: 1 - h * 0.6 });
  const path = (pose) => {
    const f = [{ ...pose(0.95), offset: 0, easing: FALL }];
    hits.forEach((t, k) => {
      f.push({ ...pose(0), offset: at(t), easing: RISE });
      // height goes with the square of the time in the air
      if (hits[k + 1]) f.push({ ...pose(0.8 * ((hits[k + 1] - t) / 330) ** 2), offset: at((t + hits[k + 1]) / 2), easing: FALL });
    });
    return f;
  };
  return { cube, slide, hop: path(up), shadow: path(dark), total };
}

function Die({ value, rollId, hits, spin, tilt, travel, onDone }) {
  const dieRef = useRef(null);
  const cubeRef = useRef(null);
  const hopRef = useRef(null);
  const shadowRef = useRef(null);
  const last = useRef(ORIENT[value]);
  const lastRoll = useRef(rollId);
  const anims = useRef([]);

  useLayoutEffect(() => {
    const cube = cubeRef.current;
    const target = ORIENT[value];
    if (!cube) return;
    const isRoll = rollId !== lastRoll.current;
    lastRoll.current = rollId;
    const from = last.current;
    last.current = target;
    cube.style.transform = rot(target, tilt); // where it rests, whatever happens to the animation
    if (!isRoll) return;
    anims.current.forEach((a) => a.cancel());
    anims.current = [];
    if (typeof cube.animate !== 'function') { onDone?.(); return; }
    if (prefersReducedMotion()) {
      const a = cube.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
      anims.current = [a];
      a.onfinish = () => onDone?.();
      return;
    }
    // whole extra turns, so it always comes to rest on the number that was rolled
    const f = throwFrames({ hits, from, to: [target[0] + 360 * spin[0], target[1] + 360 * spin[1]], tilt, travel });
    const o = { duration: f.total };
    const a = cube.animate(f.cube, o);
    anims.current = [a, dieRef.current.animate(f.slide, o), hopRef.current.animate(f.hop, o), shadowRef.current.animate(f.shadow, o)];
    a.onfinish = () => onDone?.();
  }, [value, rollId, hits, spin, tilt, travel, onDone]);

  useEffect(() => () => anims.current.forEach((a) => a.cancel()), []);

  return (
    <div className="fo-die" ref={dieRef}>
      <div className="fo-die-shadow" ref={shadowRef} aria-hidden="true" />
      <div className="fo-die-hop" ref={hopRef}>
        <div className="fo-die-cube" ref={cubeRef}>
          {FACES.map((f) => (
            <div key={f.v} className="fo-die-face" data-face={f.v} style={{ transform: `rotateX(${f.x}deg) rotateY(${f.y}deg) translateZ(calc(var(--die) / 2))` }}>
              {PIPS[f.v].map((p) => (
                <span key={p} className="fo-pip" style={{ gridArea: `${Math.ceil(p / 3)} / ${((p - 1) % 3) + 1}` }} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const THROW = [
  { ...DICE[0], spin: [3, 1], tilt: -7, travel: [-240, 60] },
  { ...DICE[1], spin: [2, -2], tilt: 9, travel: [-165, 110] },
];

export default function Dice({ values = [1, 1], rollId, onRollEnd, size = 56, showTotal = true, label = 'Dice', className = '' }) {
  const a = clampFace(values[0]);
  const b = clampFace(values[1]);
  const settled = useRef(0);
  const endRef = useRef(onRollEnd);
  const rollRef = useRef(rollId);
  const [shownRoll, setShownRoll] = useState(rollId);
  useEffect(() => { endRef.current = onRollEnd; }, [onRollEnd]);
  useEffect(() => { rollRef.current = rollId; }, [rollId]);
  const doneRef = useRef(null);
  if (!doneRef.current) {
    doneRef.current = () => {
      settled.current += 1;
      if (settled.current >= 2) { settled.current = 0; setShownRoll(rollRef.current); endRef.current?.(); }
    };
  }
  useEffect(() => { settled.current = 0; }, [rollId]);
  const doubles = a === b;
  const rolling = shownRoll !== rollId;

  return (
    <div className={`fo-dice ${className}`.trim()} style={{ '--die-size': `${size}px` }} role="group" aria-label={label} data-rolling={rolling ? 'true' : undefined}>
      <div className="fo-dice-pair" aria-hidden="true">
        <Die value={a} rollId={rollId} {...THROW[0]} onDone={doneRef.current} />
        <Die value={b} rollId={rollId} {...THROW[1]} onDone={doneRef.current} />
      </div>
      <p className="fo-dice-result" aria-live="polite" aria-atomic="true">
        <span className="fo-sr">{rolling ? 'Rolling…' : `Rolled ${a} and ${b}, total ${a + b}${doubles ? ', doubles' : ''}.`}</span>
        {showTotal && !rolling && (
          <span aria-hidden="true" className="fo-dice-total">
            <span className="fo-num">{a + b}</span>
            {doubles && <span className="fo-chip-doubles">Doubles</span>}
          </span>
        )}
      </p>
    </div>
  );
}
