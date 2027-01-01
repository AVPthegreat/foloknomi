// v0.4.4: a run of builds (or office sales) by one player, told as one small line in the centre (useGameFx collects the
// run; Centre shows it as a pill). No centre takeover and no sound for other players; one sound for your own run.
import { SQUARES } from '../theme.js';

export function buildPillText(note, g, you) {
  const p = g.players.find((x) => x.id === note.pid);
  const who = note.pid === you ? 'You' : p ? p.name : 'A player';
  const names = note.squares.map((i) => SQUARES[i]?.name).filter(Boolean);
  const where = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  const hq = note.kind === 'build' && note.squares.some((i) => g.props[i]?.houses === 5);
  const n = note.count;
  if (note.kind === 'sellb') return `${who} sold ${n === 1 ? 'a building' : `${n} buildings`} on ${where}`;
  if (n === 1) return `${who} built ${hq ? 'an HQ' : 'an office'} on ${where}`;
  return `${who} built ${hq ? `${n} levels (incl. an HQ)` : `${n} offices`} on ${where}`;
}
