// Accounts and game history in SQLite (Node's built-in node:sqlite, no native modules).
// The file lives in STATE_DIR (outside the app folder); without it the database is in memory.
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { cleanDisplayName, hashToken, newSessionToken, NAME_MAX, SESSION_DAYS } from './auth.js';

// Each entry runs once, in order; PRAGMA user_version remembers how far a file has got.
const MIGRATIONS = [
  `CREATE TABLE users (
     id TEXT PRIMARY KEY,
     google_sub TEXT NOT NULL UNIQUE,
     email TEXT,
     name TEXT,
     picture TEXT,
     display_name TEXT NOT NULL COLLATE NOCASE UNIQUE,
     created_at INTEGER NOT NULL,
     last_seen INTEGER NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL
   );
   CREATE INDEX sessions_user ON sessions(user_id);
   CREATE INDEX sessions_expiry ON sessions(expires_at);
   CREATE TABLE games (
     id TEXT PRIMARY KEY,
     room_code TEXT NOT NULL,
     started_at INTEGER NOT NULL,
     ended_at INTEGER NOT NULL,
     ended_early INTEGER NOT NULL DEFAULT 0,
     winner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
     settings_json TEXT NOT NULL DEFAULT '{}'
   );
   CREATE INDEX games_ended ON games(ended_at);
   CREATE TABLE game_players (
     game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
     user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
     seat_name TEXT NOT NULL,
     is_computer INTEGER NOT NULL DEFAULT 0,
     place INTEGER NOT NULL,
     final_net_worth INTEGER NOT NULL DEFAULT 0,
     bankrupt INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (game_id, seat_name)
   );
   CREATE INDEX game_players_user ON game_players(user_id);`,
];

const DAY = 86400000;
const newUserId = () => crypto.randomBytes(8).toString('hex');

export function openDb(file = ':memory:', { now = Date.now } = {}) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };

  const q = {
    userBySub: db.prepare('SELECT * FROM users WHERE google_sub = ?'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    nameTaken: db.prepare('SELECT id FROM users WHERE display_name = ? COLLATE NOCASE AND id <> ?'),
    insertUser: db.prepare('INSERT INTO users (id, google_sub, email, name, picture, display_name, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    updateGoogle: db.prepare('UPDATE users SET email = ?, name = ?, picture = ?, last_seen = ? WHERE id = ?'),
    setName: db.prepare('UPDATE users SET display_name = ? WHERE id = ?'),
    touch: db.prepare('UPDATE users SET last_seen = ? WHERE id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
    sessionUser: db.prepare('SELECT u.*, s.expires_at AS session_expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    insertGame: db.prepare('INSERT OR IGNORE INTO games (id, room_code, started_at, ended_at, ended_early, winner_user_id, settings_json) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    insertSeat: db.prepare('INSERT INTO game_players (game_id, user_id, seat_name, is_computer, place, final_net_worth, bankrupt) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    gameExists: db.prepare('SELECT 1 FROM games WHERE id = ?'),
    stats: db.prepare(`SELECT COUNT(*) AS games, COALESCE(SUM(place = 1), 0) AS wins, COALESCE(MAX(final_net_worth), 0) AS best
                       FROM game_players WHERE user_id = ?`),
    recent: db.prepare(`SELECT g.id AS gameId, g.room_code AS roomCode, g.ended_at AS endedAt, g.ended_early AS endedEarly,
                               gp.place, gp.final_net_worth AS netWorth, gp.bankrupt,
                               (SELECT COUNT(*) FROM game_players x WHERE x.game_id = g.id) AS seats
                        FROM game_players gp JOIN games g ON g.id = gp.game_id
                        WHERE gp.user_id = ? ORDER BY g.ended_at DESC, g.id DESC LIMIT ?`),
    board: db.prepare(`SELECT u.id, u.display_name AS displayName, u.picture, COUNT(*) AS games,
                              COALESCE(SUM(gp.place = 1), 0) AS wins, MAX(gp.final_net_worth) AS bestNetWorth
                       FROM game_players gp JOIN users u ON u.id = gp.user_id GROUP BY u.id`),
  };

  // A display name nobody else has (ignoring case): the base, else "base 2", "base 3", ...
  function uniqueName(base, selfId = '') {
    // Google names may be long or carry characters we do not allow (emoji, symbols): drop those, then cut to fit.
    const allowed = String(base || '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ._'-]/gu, '').replace(/\s+/g, ' ').trim();
    const clean = cleanDisplayName([...allowed].slice(0, NAME_MAX).join('').trim());
    const root = clean.name || 'Player';
    if (!q.nameTaken.get(root, selfId)) return root;
    for (let n = 2; n < 10000; n++) {
      const tail = ` ${n}`;
      const name = [...root].slice(0, NAME_MAX - tail.length).join('').trimEnd() + tail;
      if (!q.nameTaken.get(name, selfId)) return name;
    }
    return `Player ${newUserId().slice(0, 6)}`;
  }

  const api = {
    raw: db,

    // Insert or refresh the account for a verified Google identity. Returns the user row.
    upsertGoogleUser({ sub, email, name, picture }) {
      const t = now();
      const pic = typeof picture === 'string' && /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//i.test(picture) ? picture.slice(0, 1024) : null;
      const em = typeof email === 'string' ? email.slice(0, 320) : null;
      const nm = typeof name === 'string' ? name.slice(0, 200) : null;
      return tx(() => {
        const found = q.userBySub.get(sub);
        if (found) {
          q.updateGoogle.run(em, nm, pic, t, found.id);
          return q.userById.get(found.id);
        }
        const id = newUserId();
        q.insertUser.run(id, sub, em, nm, pic, uniqueName(nm || ''), t, t);
        return q.userById.get(id);
      });
    },

    userById(id) { return typeof id === 'string' ? q.userById.get(id) || null : null; },

    createSession(userId) {
      const token = newSessionToken();
      const t = now();
      q.insertSession.run(hashToken(token), userId, t, t + SESSION_DAYS * DAY);
      return token;
    },

    // The user a session token belongs to, or null (unknown or expired). Refreshes last_seen at most hourly.
    userForToken(token) {
      if (typeof token !== 'string' || !token || token.length > 200) return null;
      const h = hashToken(token);
      const row = q.sessionUser.get(h);
      if (!row) return null;
      const t = now();
      if (row.session_expires <= t) { q.deleteSession.run(h); return null; }
      if (t - row.last_seen > 3600000) q.touch.run(t, row.id);
      const { session_expires: _x, ...user } = row;
      return user;
    },

    deleteSession(token) { if (typeof token === 'string' && token) q.deleteSession.run(hashToken(token)); },
    purgeExpiredSessions() { return Number(q.purgeSessions.run(now()).changes); },

    setDisplayName(userId, raw) {
      const clean = cleanDisplayName(raw);
      if (clean.error) return { error: clean.error, status: 400 };
      if (q.nameTaken.get(clean.name, userId)) return { error: 'Someone already has that name. Pick another.', status: 409 };
      try {
        q.setName.run(clean.name, userId);
      } catch (e) {
        if (/UNIQUE/i.test(String(e.message))) return { error: 'Someone already has that name. Pick another.', status: 409 };
        throw e;
      }
      return { user: q.userById.get(userId) };
    },

    // Store a finished game exactly once (the game id is the key). Returns true if it was new.
    recordGame({ id, roomCode, startedAt, endedAt, endedEarly, winnerUserId, settings, players }) {
      return tx(() => {
        const r = q.insertGame.run(id, roomCode, startedAt, endedAt, endedEarly ? 1 : 0, winnerUserId || null, JSON.stringify(settings || {}));
        if (!Number(r.changes)) return false;
        for (const p of players) {
          q.insertSeat.run(id, p.userId || null, p.seatName, p.isComputer ? 1 : 0, p.place, Math.round(p.finalNetWorth || 0), p.bankrupt ? 1 : 0);
        }
        return true;
      });
    },
    hasGame(id) { return !!q.gameExists.get(id); },

    profile(userId) {
      const u = api.userById(userId);
      if (!u) return null;
      const s = q.stats.get(u.id);
      const recent = q.recent.all(u.id, 20).map((r) => ({
        gameId: r.gameId, roomCode: r.roomCode, endedAt: r.endedAt, endedEarly: !!r.endedEarly, seats: r.seats,
        place: r.place, netWorth: r.netWorth, bankrupt: !!r.bankrupt, won: r.place === 1,
      }));
      // Wins in a row counting back from the latest game.
      let streak = 0;
      for (const g of q.recent.all(u.id, 1000)) { if (g.place !== 1) break; streak += 1; }
      return {
        user: { id: u.id, displayName: u.display_name, picture: u.picture || null, memberSince: u.created_at },
        stats: { games: s.games, wins: s.wins, winRate: s.games ? round3(s.wins / s.games) : 0, bestNetWorth: s.games ? s.best : 0, currentStreak: streak },
        recent,
      };
    },

    leaderboard(limit = 20) {
      const rows = q.board.all().map((r) => ({
        id: r.id, displayName: r.displayName, picture: r.picture || null, games: r.games, wins: r.wins,
        winRate: r.games ? round3(r.wins / r.games) : 0, bestNetWorth: r.bestNetWorth || 0,
      }));
      const byName = (a, b) => a.displayName.localeCompare(b.displayName);
      return {
        wins: rows.filter((r) => r.wins > 0).sort((a, b) => b.wins - a.wins || b.winRate - a.winRate || byName(a, b)).slice(0, limit),
        winRate: rows.filter((r) => r.games >= 3).sort((a, b) => b.winRate - a.winRate || b.games - a.games || byName(a, b)).slice(0, limit),
        bestNetWorth: rows.slice().sort((a, b) => b.bestNetWorth - a.bestNetWorth || byName(a, b)).slice(0, limit),
      };
    },

    close() { db.close(); },
  };
  return api;
}

const round3 = (x) => Math.round(x * 1000) / 1000;

// Public view of an account (what other players may see) and the owner's own view.
export const publicUser = (u) => ({ id: u.id, displayName: u.display_name, picture: u.picture || null });
export const meUser = (u) => ({ id: u.id, displayName: u.display_name, name: u.name || null, picture: u.picture || null, email: u.email || null, createdAt: u.created_at });
