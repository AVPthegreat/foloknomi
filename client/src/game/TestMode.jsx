// v0.4.4 test mode (open to everyone: the lobby switch, the TEST badge, a log line and a centre note for every pick).
// The host picks the next roll; the server checks that the sender is the host and that test mode is on.
import { useState } from 'react';
import { send } from '../net.js';

const FACES = [1, 2, 3, 4, 5, 6];

export function testNote(g) {
  if (!g || !g.settings || !g.settings.testMode) return null;
  if (g.testPick) return `Host picked ${g.testPick.dice[0]}+${g.testPick.dice[1]} for the next roll.`;
  if (g.pickedRoll && g.pickedRoll.rollNo === g.rollNo) return `Host picked ${g.pickedRoll.dice[0]}+${g.pickedRoll.dice[1]}.`;
  return null;
}

export function TestBadge({ g }) {
  if (!g || !g.settings || !g.settings.testMode) return null;
  return <span className="test-badge" role="note" aria-label="Test mode: the host can pick the dice. This game is not recorded.">TEST</span>;
}

export function TestDicePicker({ g }) {
  const [a, setA] = useState(3);
  const [b, setB] = useState(4);
  if (!g || !g.settings || !g.settings.testMode || g.phase === 'over') return null;
  const die = (label, v, set) => (
    <label className="test-die">
      <span>{label}</span>
      <select value={v} onChange={(e) => set(Number(e.target.value))}>{FACES.map((n) => <option key={n} value={n}>{n}</option>)}</select>
    </label>
  );
  return (
    <form className="test-picker" onSubmit={(e) => { e.preventDefault(); send({ t: 'pickDice', dice: [a, b] }); }}>
      <p className="test-picker-title"><b>Test mode</b> · pick the next roll (everyone sees it)</p>
      <div className="test-picker-row">
        {die('Die 1', a, setA)}
        {die('Die 2', b, setB)}
        <button type="submit" className="btn btn-sm">Pick {a}+{b}</button>
      </div>
      {g.testPick ? <p className="muted small">Next roll: {g.testPick.dice[0]}+{g.testPick.dice[1]}</p> : null}
    </form>
  );
}
