// The players' characters: small drawn figures (SVG, no image files). The shirt is the player's colour; `mood` picks the
// face and any prop here, and the movement in faurus.css (.buddy[data-mood]). `bust` is the round head-and-shoulders
// version for lists; `still` keeps the face but not the movement.
import { memo } from 'react';
import { AVATARS } from '../../../shared/avatars.js';

const INK = '#1f1a17';
const Ear = ({ x, y, r, fill, inner }) => <><circle cx={x} cy={y} r={r} fill={fill} />{inner ? <circle cx={x} cy={y} r={r * 0.55} fill={inner} /> : null}</>;
const Head = ({ fill }) => <circle cx="32" cy="26" r="18" fill={fill} />;
const Shine = () => <ellipse cx="25" cy="15" rx="8" ry="4.5" fill="#fff" opacity="0.28" transform="rotate(-24 25 15)" />;

const HEADS = {
  fox: { draw: <><path d="M14 20 15 2l13 9zM50 20 49 2 36 11z" fill="#e2703a" /><path d="m17 14 1-7 6 5zM47 14l-1-7-6 5z" fill="#4a2620" /><Head fill="#e2703a" /><path d="M14.500 30c6-3 13 0 17.500 6 4.500-6 11.500-9 17.500-6A18 18 0 0 1 32 44a18 18 0 0 1-17.500-14z" fill="#fff4ec" /><ellipse cx="32" cy="33" rx="2.800" ry="2" fill={INK} /></> },
  cat: { draw: <><path d="M14 22 14 4l13 8zM50 22 50 4 37 12z" fill="#8b8fa8" /><path d="m17 15 0-6 5 4zM47 15l0-6-5 4z" fill="#f3b4c6" /><Head fill="#8b8fa8" /><path d="M29 8.500h6l-1 6h-4z" fill="#6c7089" /><ellipse cx="32" cy="36" rx="9" ry="6.500" fill="#e6e7f0" /><path d="M10 33h8M10 38l8-2M54 33h-8M54 38l-8-2" stroke="#e6e7f0" strokeWidth="1.300" /><path d="m30 32.500h4l-2 2.200z" fill="#d96c8a" /></> },
  panda: { draw: <><Ear x={17} y={10} r={7} fill={INK} /><Ear x={47} y={10} r={7} fill={INK} /><Head fill="#f7f7fb" /><ellipse cx="24.500" cy="26" rx="5.500" ry="7" fill={INK} transform="rotate(18 24.500 26)" /><ellipse cx="39.500" cy="26" rx="5.500" ry="7" fill={INK} transform="rotate(-18 39.500 26)" /><ellipse cx="32" cy="33.500" rx="2.800" ry="2" fill={INK} /></>, eye: '#fff' },
  robot: { draw: <><path d="M32 8V2" stroke="#9aa6c4" strokeWidth="2.500" /><circle cx="32" cy="2.800" r="2.800" fill="#ff7a9c" /><rect x="10" y="20" width="44" height="12" rx="4" fill="#7d89a8" /><rect x="14" y="8" width="36" height="36" rx="10" fill="#c5cee4" /><rect x="18" y="16" width="28" height="24" rx="7" fill="#1c2340" /></>, eye: '#7ff2ff', line: '#7ff2ff' },
  astronaut: { draw: <><circle cx="32" cy="26" r="21" fill="#f1f3fb" /><rect x="8" y="20" width="6" height="13" rx="3" fill="#a9b3cf" /><rect x="50" y="20" width="6" height="13" rx="3" fill="#a9b3cf" /><circle cx="32" cy="27" r="15.500" fill="#2c3672" /><circle cx="32" cy="28.500" r="13" fill="#e9b995" /></> },
  owl: { draw: <><path d="M14 18 13 4l12 6zM50 18 51 4 39 10z" fill="#7a5a48" /><Head fill="#7a5a48" /><circle cx="24.500" cy="26" r="8.200" fill="#f6e9d2" /><circle cx="39.500" cy="26" r="8.200" fill="#f6e9d2" /><path d="M29.500 30h5L32 36z" fill="#f0b429" /></> },
  frog: { draw: <><Ear x={21} y={11} r={8} fill="#4fae5a" /><Ear x={43} y={11} r={8} fill="#4fae5a" /><ellipse cx="32" cy="28" rx="20" ry="16" fill="#4fae5a" /><ellipse cx="32" cy="36" rx="13" ry="6.500" fill="#cdeeb9" /></> },
  penguin: { draw: <><Head fill="#27304f" /><path d="M32 18c4-5 14-3 14 7 0 11-7 17-14 17s-14-6-14-17c0-10 10-12 14-7z" fill="#fbfbff" /><path d="M27.500 31h9L32 36z" fill="#f5a524" /></> },
  founder: { draw: <><Ear x={14.500} y={28} r={3.500} fill="#b97a54" /><Ear x={49.500} y={28} r={3.500} fill="#b97a54" /><Head fill="#c98a62" /><path d="M13.500 25C11 11 21 4 33 5c12 0 19 8 17.500 20-3-7-7-9.500-13-9-8 .600-14-1-17-3-3 3-5.500 6-7 12z" fill="#2a2030" /></> },
  director: { draw: <><circle cx="32" cy="5.500" r="6.500" fill="#4a2338" /><path d="M12 28C9 12 20 6 32 6s23 6 20 22c-1 8-2 11-4 13H16c-2-2-3-5-4-13z" fill="#4a2338" /><circle cx="32" cy="28" r="15.500" fill="#e8b48f" /><path d="M16.500 27C18 16 26 14 35 14c7 0 11 5 12.500 13C40 24 36 21 33 18c-4 5-9 8-16.500 9z" fill="#4a2338" /></>, glasses: true },
  alien: { draw: <><path d="M23 11 18 2M41 11l5-9" stroke="#8adf9f" strokeWidth="2.500" strokeLinecap="round" /><circle cx="18" cy="2.800" r="2.600" fill="#ffd84d" /><circle cx="46" cy="2.800" r="2.600" fill="#ffd84d" /><path d="M32 7c14 0 20 9 18 19S39 45 32 45 16 36 14 26 18 7 32 7z" fill="#8adf9f" /></> },
  bear: { draw: <><Ear x={17} y={11} r={7} fill="#8a5a3c" inner="#d9a583" /><Ear x={47} y={11} r={7} fill="#8a5a3c" inner="#d9a583" /><Head fill="#8a5a3c" /><ellipse cx="32" cy="35.500" rx="9.500" ry="7" fill="#e7c6a8" /><ellipse cx="32" cy="32" rx="3" ry="2.200" fill={INK} /></> },
};

const FACE = {
  idle: ['open', 'smile'], turn: ['open', 'smile'], walk: ['open', 'smile'], roll: ['wide', 'o'], think: ['up', 'flat'],
  happy: ['happy', 'grin'], trade: ['happy', 'grin'], win: ['happy', 'grin'], sad: ['worry', 'frown'], jail: ['worry', 'frown'],
  rest: ['shut', 'smile'], scared: ['wide', 'o'], out: ['x', 'flat'],
};

function Eyes({ kind, color }) {
  const line = { fill: 'none', stroke: color, strokeWidth: 2.4, strokeLinecap: 'round' };
  if (kind === 'happy') return <path d="M21.500 27q3-4.500 6 0M36.500 27q3-4.500 6 0" {...line} />;
  if (kind === 'shut') return <path d="M21.500 26q3 2.800 6 0M36.500 26q3 2.800 6 0" {...line} />;
  if (kind === 'x') return <path d="m22 23.500 5 5m0-5-5 5M37 23.500l5 5m0-5-5 5" {...line} />;
  const r = kind === 'wide' ? 3.7 : 2.8;
  const y = kind === 'up' ? 24.3 : 26;
  const glint = color === '#fff' ? INK : '#fff';
  return (
    <>
      <g className="b-eyes"><circle cx="24.500" cy={y} r={r} fill={color} /><circle cx="39.500" cy={y} r={r} fill={color} />
        <circle cx="25.500" cy={y - 1} r="0.900" fill={glint} /><circle cx="40.500" cy={y - 1} r="0.900" fill={glint} /></g>
      {kind === 'worry' ? <path d="m21 21.500 5-2.500M43 21.500l-5-2.500" {...line} strokeWidth="2" stroke={color === '#fff' ? INK : color} /> : null}
    </>
  );
}
function Mouth({ kind, color }) {
  const line = { fill: 'none', stroke: color, strokeWidth: 2.2, strokeLinecap: 'round' };
  if (kind === 'grin') return <path d="M27 37h10q-1 6-5 6t-5-6z" fill={color} />;
  if (kind === 'frown') return <path d="M28 41q4-4 8 0" {...line} />;
  if (kind === 'o') return <ellipse cx="32" cy="39.500" rx="2.500" ry="3" fill={color} />;
  if (kind === 'flat') return <path d="M28.500 39.500h7" {...line} />;
  return <path d="M28 37.500q4 4 8 0" {...line} />;
}

function Buddy({ id, color = '#93a1b5', mood = 'idle', bust = false, still = false, size, className = '' }) {
  const h = HEADS[id] || HEADS[AVATARS[0].id];
  const [eyes, mouth] = FACE[mood] || FACE.idle;
  const ink = h.line || INK;
  const box = bust ? { width: size, height: size } : { width: size && size * 0.8, height: size };
  return (
    <span className={`buddy ${className}`.trim()} data-mood={mood} data-bust={bust ? '' : undefined} data-still={still || bust ? '' : undefined}
      style={{ ...(size ? box : null), '--bc': color }} aria-hidden="true">
      <svg viewBox={bust ? '4 0 56 56' : '0 -6 64 86'} width="100%" height="100%" focusable="false">
        {bust ? null : <ellipse className="b-shadow" cx="32" cy="76" rx="17" ry="3.500" fill="#000" opacity="0.4" />}
        <g className="b-all">
          {bust ? null : (
            <>
              <g className="b-leg b-leg-l"><path d="M27 62v11" stroke="#56616f" strokeWidth="6.500" strokeLinecap="round" /><path d="M23 75h6" stroke="#8a5a34" strokeWidth="4.500" strokeLinecap="round" /></g>
              <g className="b-leg b-leg-r"><path d="M37 62v11" stroke="#56616f" strokeWidth="6.500" strokeLinecap="round" /><path d="M35 75h6" stroke="#8a5a34" strokeWidth="4.500" strokeLinecap="round" /></g>
            </>
          )}
          <g className="b-arm b-arm-l"><path d="M21 48 14 59" stroke={color} strokeWidth="7" strokeLinecap="round" /><circle cx="13.500" cy="60" r="3.600" fill="#f7dcc6" /></g>
          <g className="b-arm b-arm-r"><path d="m43 48 7 11" stroke={color} strokeWidth="7" strokeLinecap="round" /><circle cx="50.500" cy="60" r="3.600" fill="#f7dcc6" /></g>
          <rect x="18" y="40" width="28" height="26" rx="11" fill={color} />
          <path d="M18 55v1a10 10 0 0 0 10 10h8a10 10 0 0 0 10-10v-1c-6 4-22 4-28 0z" fill="#000" opacity="0.18" />
          <path d="m28 42 4 5 4-5" fill="none" stroke="#fff" strokeWidth="2.500" strokeLinejoin="round" opacity="0.85" />
          <g className="b-head">
            {h.draw}<Shine />
            <Eyes kind={eyes} color={h.eye || ink} /><Mouth kind={mouth} color={ink} />
            {h.glasses ? <path d="M19 26a5.500 5.500 0 1 0 11 0 5.500 5.500 0 1 0-11 0M34 26a5.500 5.500 0 1 0 11 0 5.500 5.500 0 1 0-11 0M30 25q2-1.500 4 0" fill="none" stroke="#2a2030" strokeWidth="1.500" /> : null}
            {mood === 'sad' ? <path className="b-tear" d="M43 30q3 4 0 6-3-2 0-6z" fill="#7cc8ff" /> : null}
            {mood === 'win' ? <path d="M20 9 18-4l8 6 6-8 6 8 8-6-2 13z" fill="#ffd84d" stroke="#8a6a00" strokeWidth="1" /> : null}
          </g>
          {mood === 'rest' ? <g className="b-zzz" fill="#3f8fd6" fontFamily="system-ui" fontWeight="800"><text x="47" y="12" fontSize="13">z</text><text x="55" y="3" fontSize="10">z</text></g> : null}
          {mood === 'think' ? <g className="b-think" fill="#7b8896"><circle cx="51" cy="8" r="2.200" /><circle cx="56.500" cy="3" r="3" /></g> : null}
          {mood === 'jail' ? <g className="b-bars" stroke="#7b8896" strokeWidth="3" strokeLinecap="round"><path d="M10 6v62M21 6v62M32 6v62M43 6v62M54 6v62M7 6h50M7 68h50" /></g> : null}
        </g>
      </svg>
    </span>
  );
}

// Pick your character: a radio list; the ones other players hold are switched off.
export function BuddyPicker({ value, taken = [], color, onPick, disabled = false, label = 'Your character' }) {
  return (
    <div className="buddy-pick" role="radiogroup" aria-label={label}>
      {AVATARS.map((a) => {
        const used = taken.includes(a.id) && a.id !== value;
        return (
          <button key={a.id} type="button" role="radio" aria-checked={a.id === value} disabled={disabled || used} className="buddy-opt" style={{ '--pc': color }}
            aria-label={used ? `${a.name}, taken` : a.name} title={used ? `${a.name}: taken` : a.name} onClick={() => onPick(a.id)}>
            <Buddy id={a.id} color={color} size={58} mood={a.id === value ? 'happy' : 'idle'} still={a.id !== value} />
            <span className="buddy-name">{a.name}</span>
          </button>
        );
      })}
    </div>
  );
}

// v0.4.4: memoised (plain props), so a re-render of its parent does not redraw an unchanged mark
const MemoBuddy = memo(Buddy);
export default MemoBuddy;
