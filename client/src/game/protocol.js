// The v0.3.2 room features (PROTOCOL.md "Resign, pause and save, end-game vote"): what the client sends and how
// it reads the snapshot. One file, so a change of names in the protocol is a change here only.
import { send, act } from '../net.js';

// ---------- sending ----------
export const resign = () => act({ type: 'resign' });
export const pauseGame = () => send({ t: 'pauseGame' }); // host (also confirms an open pause request)
export const unpauseGame = () => send({ t: 'resumeGame' }); // host; clocks restart with full time
export const requestPause = () => send({ t: 'pauseRequest' }); // a player asks the host
export const dismissPause = () => send({ t: 'pauseDismiss' }); // host turns the request down
export const proposeEnd = () => send({ t: 'endVote', vote: 'propose' });
export const voteEnd = (yes) => send({ t: 'endVote', vote: yes ? 'yes' : 'no' });

const VOTE_MS = 60000;
const nameIn = (room, id) => room.members.find((m) => m.id === id)?.name || null;

// { by, byName, at } or null
export function pausedOf(room) {
  const p = room.paused;
  if (!p) return null;
  return { by: p.by ?? null, byName: nameIn(room, p.by), at: p.at ?? null };
}

// { by, byName, at } or null: a player asked the host to pause
export function pauseRequestOf(room) {
  const r = room.pauseRequest;
  if (!r || room.paused) return null;
  return { by: r.by, byName: nameIn(room, r.by) || 'A player', at: r.at ?? null };
}

// Seats and whether their people are here, for "who is back" while paused.
export function whoIsBack(room) {
  const players = room.game ? room.game.players.filter((p) => !p.bankrupt) : [];
  const byId = Object.fromEntries(room.members.map((m) => [m.id, m]));
  const back = [];
  const away = [];
  for (const p of players) {
    const m = byId[p.id];
    if (!m || (m.bot && !m.standIn)) continue; // computers are always ready
    (m.online && !m.standIn ? back : away).push(p.name);
  }
  return { back, away };
}

// The open vote: { by, byName, deadline, startedAt, yes: [ids], need: [ids], voters: [ids], youVoted, youCan } or null.
// Any "no" cancels it at once, so the snapshot only lists the yeses and who still has to answer.
export function endVoteOf(room, you) {
  const v = room.endVote;
  if (!v) return null;
  const yes = v.yes || [];
  const need = v.need || [];
  const voters = [...new Set([v.by, ...need])].filter(Boolean);
  return {
    by: v.by, byName: nameIn(room, v.by) || 'Someone',
    deadline: v.deadline ?? null, startedAt: v.deadline ? v.deadline - VOTE_MS : null,
    yes, need, voters,
    youVoted: yes.includes(you) || v.by === you,
    youCan: need.includes(you) && !yes.includes(you) && v.by !== you,
  };
}
