// Lobby <-> server message names, in one place. Every lobby component sends through `send(msg)` with these shapes.
// Matched to folonomy/PROTOCOL.md v0.2 (2026-12-25): computers are `addBot {name?}` / `removeBot {id}` and members
// carry `bot: true` (a `standIn: true` member is a HUMAN whose seat a computer plays mid-game, not a computer).
import BUNDLED_THEME from '../../../shared/theme.js';

export const MSG = {
  CREATE: 'create', //          {t, name}
  JOIN: 'join', //              {t, name, code, spectator?: true}
  RESUME: 'resume', //          {t, code, token}
  SETTINGS: 'settings', //      {t, settings: {startingCash?, jackpot?, auctions?, turnTimer?}}  (host only, partial)
  START: 'start', //            {t}  (host only, 2+ players)
  KICK: 'kick', //              {t, id}  (host only, a human player or spectator)
  LEAVE: 'leave', //            {t}
  ADD_COMPUTER: 'addBot', //        {t, name?}  v0.2 (server picks Byte, Kernel, Cache… when name is blank or taken)
  REMOVE_COMPUTER: 'removeBot', //  {t, id}     v0.2
};

export const msg = {
  create: (name) => ({ t: MSG.CREATE, name }),
  join: (name, code) => ({ t: MSG.JOIN, name, code }),
  watch: (name, code) => ({ t: MSG.JOIN, name, code, spectator: true }),
  resume: (code, token) => ({ t: MSG.RESUME, code, token }),
  settings: (patch) => ({ t: MSG.SETTINGS, settings: patch }),
  start: () => ({ t: MSG.START }),
  kick: (id) => ({ t: MSG.KICK, id }),
  leave: () => ({ t: MSG.LEAVE }),
  addComputer: (name) => (name ? { t: MSG.ADD_COMPUTER, name } : { t: MSG.ADD_COMPUTER }),
  removeComputer: (id) => ({ t: MSG.REMOVE_COMPUTER, id }),
};

// Mirrors shared/engine.js (MAX_PLAYERS, DEFAULT_SETTINGS, cleanSettings bounds). Pass real values as props if they change.
export const MAX_PLAYERS = 8;
// Starting cash comes from the theme (v0.4: 22% of the board's value, with 3-4 choices); the room's own settings win.
const THEME_CASH = (Array.isArray(BUNDLED_THEME.startingCashOptions) ? BUNDLED_THEME.startingCashOptions : []).map((o) => Number(o?.value)).filter((n) => n > 0);
export const DEFAULT_SETTINGS = { startingCash: BUNDLED_THEME.startingCash || 1500, jackpot: !!BUNDLED_THEME.cafePot, auctions: true, autoEndTurn: true, turnTimer: 90 };
export const CASH_OPTIONS = THEME_CASH.length ? THEME_CASH : [1000, 1500, 2000, 2500, 3000];
export const TIMER_OPTIONS = [0, 30, 60, 90, 120];
export const CODE_LENGTH = 4;
// Room codes use this alphabet on the server (no I, L, O): typing one of those is a typo.
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';

/** A member is a computer player (PROTOCOL.md v0.2: `bot: true`; a `standIn` is a human seat, so it is not one). */
export function isComputer(m) {
  return !!(m && m.bot && !m.standIn);
}

/** Players in seat order (computers are role 'player' too). Seat order = colour order in the game. */
export function seatedPlayers(members = []) {
  return members.filter((m) => m.role === 'player');
}

/** Cleans what a person types into a room code field: upper case, letters only, 4 max. */
export function cleanCode(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH);
}

/**
 * Sorts a server error into a lobby problem kind. The server sends {t:'error', message} today; if it later adds a
 * machine-readable `code`, that wins. Kinds:
 *   not_found | full | started | name_taken | name_required | server_full | spectators_full | kicked | expired | generic
 */
export function lobbyErrorKind(e) {
  if (!e) return null;
  if (typeof e === 'object' && e.t === 'kicked') return 'kicked';
  if (typeof e === 'object' && e.t === 'resumeFailed') return 'expired';
  const code = typeof e === 'object' ? e.code : null;
  if (code) return String(code);
  const m = String(typeof e === 'object' ? e.message || '' : e);
  if (/no room with code/i.test(m)) return 'not_found';
  if (/already started/i.test(m)) return 'started';
  if (/room is full/i.test(m)) return 'full'; // also the host's addBot refusal: only use this outside a room
  if (/too many spectators/i.test(m)) return 'spectators_full';
  if (/already has that name/i.test(m)) return 'name_taken';
  if (/type your name/i.test(m)) return 'name_required';
  if (/server is full/i.test(m)) return 'server_full';
  return 'generic';
}

/** Problems that replace the form with a full card (RoomProblem). The rest show inline on the Landing form.
 *  Only classify errors that arrive while you are NOT in a room; inside one, pass them to <WaitingRoom error>. */
export const SCREEN_PROBLEMS = new Set(['not_found', 'full', 'started', 'kicked', 'expired', 'server_full', 'spectators_full']);
