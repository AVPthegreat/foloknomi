import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, publicUser, meUser } from '../server/db.js';
import { hashToken } from '../server/auth.js';

const DAY = 86400000;
let clock = 1_800_000_000_000;
const now = () => clock;
const fresh = () => openDb(':memory:', { now });
const google = (sub, name, extra = {}) => ({ sub, email: `${sub}@example.test`, name, picture: `https://lh3.googleusercontent.com/a/${sub}`, ...extra });

describe('accounts', () => {
  it('creates an account on first sign-in and refreshes it later, keeping id and display name', () => {
    const db = fresh();
    const a = db.upsertGoogleUser(google('s1', 'Asha Rao'));
    expect(a.display_name).toBe('Asha Rao');
    const again = db.upsertGoogleUser(google('s1', 'Asha R.', { picture: 'https://lh3.googleusercontent.com/a/new' }));
    expect(again.id).toBe(a.id);
    expect(again.display_name).toBe('Asha Rao');
    expect(again.picture).toBe('https://lh3.googleusercontent.com/a/new');
    expect(again.name).toBe('Asha R.');
  });
  it('gives a unique display name when the Google name is taken, and "Player" when there is none', () => {
    const db = fresh();
    db.upsertGoogleUser(google('s1', 'Asha'));
    expect(db.upsertGoogleUser(google('s2', 'asha')).display_name).toBe('asha 2');
    expect(db.upsertGoogleUser(google('s3', 'ASHA')).display_name).toBe('ASHA 3');
    expect(db.upsertGoogleUser(google('s4', '')).display_name).toBe('Player');
    expect(db.upsertGoogleUser(google('s5', 'x'.repeat(40))).display_name).toBe('x'.repeat(24));
    expect(db.upsertGoogleUser(google('s6', 'x'.repeat(40))).display_name).toBe(`${'x'.repeat(22)} 2`);
    expect(db.upsertGoogleUser(google('s7', 'Ravi 🚀 <K>')).display_name).toBe('Ravi K');
  });
  it('keeps only Google avatar URLs', () => {
    const db = fresh();
    expect(db.upsertGoogleUser(google('s1', 'A', { picture: 'https://evil.example/x.png' })).picture).toBe(null);
  });
  it('public views never include the email', () => {
    const db = fresh();
    const u = db.upsertGoogleUser(google('s1', 'Asha'));
    expect(JSON.stringify(publicUser(u))).not.toContain('@');
    expect(meUser(u).email).toBe('s1@example.test');
  });
  it('PATCH display name: cleaned, 1-24 chars, unique ignoring case', () => {
    const db = fresh();
    const a = db.upsertGoogleUser(google('s1', 'Asha'));
    const b = db.upsertGoogleUser(google('s2', 'Bilal'));
    expect(db.setDisplayName(b.id, '  Big   B ').user.display_name).toBe('Big B');
    expect(db.setDisplayName(b.id, 'ASHA')).toMatchObject({ status: 409 });
    expect(db.setDisplayName(b.id, 'x'.repeat(25))).toMatchObject({ status: 400 });
    expect(db.setDisplayName(b.id, '')).toMatchObject({ status: 400 });
    expect(db.setDisplayName(a.id, 'asha').user.display_name).toBe('asha'); // own name in another case is fine
  });
});

describe('sessions', () => {
  it('stores only the sha256 of the token; finds the user; expires after 30 days; sign-out deletes it', () => {
    const db = fresh();
    const u = db.upsertGoogleUser(google('s1', 'Asha'));
    const token = db.createSession(u.id);
    const rows = db.raw.prepare('SELECT * FROM sessions').all();
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toBe(hashToken(token));
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(rows[0].expires_at - rows[0].created_at).toBe(30 * DAY);
    expect(db.userForToken(token).id).toBe(u.id);
    expect(db.userForToken('wrong')).toBe(null);
    const t0 = clock;
    clock += 30 * DAY;
    expect(db.userForToken(token)).toBe(null);
    clock = t0;
    const t2 = db.createSession(u.id);
    db.deleteSession(t2);
    expect(db.userForToken(t2)).toBe(null);
  });
  it('purges expired sessions', () => {
    const db = fresh();
    const u = db.upsertGoogleUser(google('s1', 'Asha'));
    db.createSession(u.id);
    const t0 = clock;
    clock += 31 * DAY;
    expect(db.purgeExpiredSessions()).toBe(1);
    clock = t0;
  });
});

describe('game history', () => {
  function game(db, id, seats, extra = {}) {
    clock += 60000;
    return db.recordGame({
      id, roomCode: 'ABCD', startedAt: clock - 50000, endedAt: clock, endedEarly: false, settings: { startingCash: 1500 },
      winnerUserId: seats.find((x) => x.place === 1)?.userId || null, players: seats, ...extra,
    });
  }
  const seat = (userId, seatName, place, finalNetWorth, more = {}) => ({ userId, seatName, place, finalNetWorth, bankrupt: place > 1 && !finalNetWorth, isComputer: false, ...more });

  it('records a finished game exactly once', () => {
    const db = fresh();
    const a = db.upsertGoogleUser(google('s1', 'Asha'));
    const seats = [seat(a.id, 'Asha', 1, 3000), seat(null, 'Byte', 2, 0, { isComputer: true })];
    expect(game(db, 'g1', seats)).toBe(true);
    expect(game(db, 'g1', seats)).toBe(false);
    expect(db.raw.prepare('SELECT COUNT(*) n FROM games').get().n).toBe(1);
    expect(db.raw.prepare('SELECT COUNT(*) n FROM game_players').get().n).toBe(2);
    expect(db.raw.prepare("SELECT is_computer, user_id FROM game_players WHERE seat_name = 'Byte'").get()).toEqual({ is_computer: 1, user_id: null });
  });

  it('profile numbers: games, wins, win rate, best net worth, streak, last 20 newest first', () => {
    const db = fresh();
    const a = db.upsertGoogleUser(google('s1', 'Asha'));
    const b = db.upsertGoogleUser(google('s2', 'Bilal'));
    game(db, 'g1', [seat(a.id, 'Asha', 2, 0), seat(b.id, 'Bilal', 1, 4000)]);
    game(db, 'g2', [seat(a.id, 'Asha', 1, 5200), seat(b.id, 'Bilal', 2, 1000)], { endedEarly: true });
    game(db, 'g3', [seat(a.id, 'Asha', 1, 2500), seat(b.id, 'Bilal', 2, 0), seat(null, 'Byte', 3, 0, { isComputer: true })]);
    const p = db.profile(a.id);
    expect(p.user).toEqual({ id: a.id, displayName: 'Asha', picture: 'https://lh3.googleusercontent.com/a/s1', memberSince: a.created_at });
    expect(p.stats).toEqual({ games: 3, wins: 2, winRate: 0.667, bestNetWorth: 5200, currentStreak: 2 });
    expect(p.recent.map((r) => [r.gameId, r.place, r.netWorth, r.won, r.seats])).toEqual([['g3', 1, 2500, true, 3], ['g2', 1, 5200, true, 2], ['g1', 2, 0, false, 2]]);
    expect(p.recent[1].endedEarly).toBe(true);
    expect(p.recent[2].bankrupt).toBe(true);
    expect(db.profile(b.id).stats).toEqual({ games: 3, wins: 1, winRate: 0.333, bestNetWorth: 4000, currentStreak: 0 });
    expect(JSON.stringify(p)).not.toContain('@');
    expect(db.profile('0000000000000000')).toBe(null);
  });

  it('a new player has empty stats; recent is capped at 20', () => {
    const db = fresh();
    const a = db.upsertGoogleUser(google('s1', 'Asha'));
    expect(db.profile(a.id).stats).toEqual({ games: 0, wins: 0, winRate: 0, bestNetWorth: 0, currentStreak: 0 });
    for (let i = 0; i < 25; i++) game(db, `g${i}`, [seat(a.id, 'Asha', 1, 1000 + i)]);
    const p = db.profile(a.id);
    expect(p.recent).toHaveLength(20);
    expect(p.recent[0].gameId).toBe('g24');
    expect(p.stats).toMatchObject({ games: 25, wins: 25, currentStreak: 25, bestNetWorth: 1024 });
  });

  it('leaderboard: wins, win rate (min 3 games), best net worth', () => {
    const db = fresh();
    const a = db.upsertGoogleUser(google('s1', 'Asha'));
    const b = db.upsertGoogleUser(google('s2', 'Bilal'));
    const c = db.upsertGoogleUser(google('s3', 'Chitra'));
    game(db, 'g1', [seat(a.id, 'Asha', 1, 3000), seat(b.id, 'Bilal', 2, 0)]);
    game(db, 'g2', [seat(a.id, 'Asha', 1, 3500), seat(b.id, 'Bilal', 2, 900)]);
    game(db, 'g3', [seat(b.id, 'Bilal', 1, 9000), seat(a.id, 'Asha', 2, 0)]);
    game(db, 'g4', [seat(c.id, 'Chitra', 1, 4000), seat(b.id, 'Bilal', 2, 0)]);
    const lb = db.leaderboard();
    expect(lb.wins.map((r) => [r.displayName, r.wins])).toEqual([['Asha', 2], ['Chitra', 1], ['Bilal', 1]]);
    expect(lb.winRate.map((r) => [r.displayName, r.winRate, r.games])).toEqual([['Asha', 0.667, 3], ['Bilal', 0.25, 4]]);
    expect(lb.bestNetWorth.map((r) => [r.displayName, r.bestNetWorth])).toEqual([['Bilal', 9000], ['Chitra', 4000], ['Asha', 3500]]);
    expect(Object.keys(lb.wins[0]).sort()).toEqual(['bestNetWorth', 'displayName', 'games', 'id', 'picture', 'winRate', 'wins']);
  });
});

describe('database file', () => {
  it('migrates once and keeps data across reopen', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folonomy-db-'));
    const file = path.join(dir, 'folonomy.db');
    const db1 = openDb(file, { now });
    const u = db1.upsertGoogleUser(google('s1', 'Asha'));
    db1.close();
    const db2 = openDb(file, { now });
    expect(db2.raw.prepare('PRAGMA user_version').get().user_version).toBe(1);
    expect(db2.userById(u.id).display_name).toBe('Asha');
    expect(db2.raw.prepare('PRAGMA journal_mode').get().journal_mode).toBe('wal');
    db2.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
