// Two 3D dice. Change `rollId` (any new value) to play a roll that lands on `values`.
//
// Props
//   values      [a, b] each 1..6 (shown at rest and where a roll lands)
//   rollId      change it to animate a roll (e.g. a counter or the server's roll id)
//   onRollEnd() called once both dice have settled
//   size        px per die (default 56; scales down on small screens via CSS)
//   duration    ms for the slower die (default 640, kept within 300-700)
//   showTotal   default true: "7" plus "Doubles" when a === b
//   label       accessible name prefix (default "Dice")
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from './boardGeometry.js';

// cube rotation that brings each face to the front
const ORIENT = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
// pip cells in a 3x3 grid (1..9, row-major)
const PIPS = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const FACES = [
  { v: 1, t: 'rotateY(0deg)' }, { v: 6, t: 'rotateY(180deg)' },
  { v: 3, t: 'rotateY(90deg)' }, { v: 4, t: 'rotateY(-90deg)' },
  { v: 2, t: 'rotateX(90deg)' }, { v: 5, t: 'rotateX(-90deg)' },
];

const clampFace = (v) => Math.min(6, Math.max(1, Math.round(Number(v) || 1)));
const rot = ([x, y], z = 0) => `rotateX(${x}deg) rotateY(${y}deg) rotateZ(${z}deg)`;

function Die({ value, rollId, duration, spin, onDone }) {
  const cubeRef = useRef(null);
  const hopRef = useRef(null);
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
    cube.style.transform = rot(target);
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
    const [sx, sy] = spin;
    const end = [target[0] + 360 * sx, target[1] + 360 * sy];
    const midway = [from[0] + (end[0] - from[0]) * 0.55, from[1] + (end[1] - from[1]) * 0.55];
    const a = cube.animate(
      [
        { transform: rot(from, 0) },
        { transform: rot(midway, 24), offset: 0.45 },
        { transform: rot(end, 0) },
      ],
      { duration, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    );
    const hop = hopRef.current?.animate(
      [
        { transform: 'translateY(0) scale(1)' },
        { transform: 'translateY(-26%) scale(1.06)', offset: 0.3 },
        { transform: 'translateY(0) scale(1)', offset: 0.62 },
        { transform: 'translateY(-5%) scale(1.01)', offset: 0.78 },
        { transform: 'translateY(0) scale(1)' },
      ],
      { duration, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' },
    );
    anims.current = hop ? [a, hop] : [a];
    a.onfinish = () => onDone?.();
  }, [value, rollId, duration, spin, onDone]);

  useEffect(() => () => anims.current.forEach((a) => a.cancel()), []);

  return (
    <div className="fo-die" ref={hopRef}>
      <div className="fo-die-cube" ref={cubeRef}>
        {FACES.map((f) => (
          <div key={f.v} className="fo-die-face" style={{ transform: `${f.t} translateZ(calc(var(--die) / 2))` }}>
            {PIPS[f.v].map((p) => (
              <span key={p} className="fo-pip" style={{ gridArea: `${Math.ceil(p / 3)} / ${((p - 1) % 3) + 1}` }} />
            ))}
          </div>
        ))}
      </div>
      <div className="fo-die-shadow" aria-hidden="true" />
    </div>
  );
}

const SPIN_A = [2, 1];
const SPIN_B = [1, 2];

export default function Dice({ values = [1, 1], rollId, onRollEnd, size = 56, duration = 640, showTotal = true, label = 'Dice', className = '' }) {
  const a = clampFace(values[0]);
  const b = clampFace(values[1]);
  const settled = useRef(0);
  const endRef = useRef(onRollEnd);
  const rollRef = useRef(rollId);
  const [shownRoll, setShownRoll] = useState(rollId);
  useEffect(() => { endRef.current = onRollEnd; }, [onRollEnd]);
  useEffect(() => { rollRef.current = rollId; }, [rollId]);
  const dur = Math.min(700, Math.max(300, duration));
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
        <Die value={a} rollId={rollId} duration={dur} spin={SPIN_A} onDone={doneRef.current} />
        <Die value={b} rollId={rollId} duration={Math.round(dur * 0.86)} spin={SPIN_B} onDone={doneRef.current} />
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
