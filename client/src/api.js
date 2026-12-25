// Accounts: Sign in with Google, the session (/api/me), profiles and the leaderboard. Every HTTP call of the client
// lives here, so a change in the server's Accounts API is a change in this one file.
import { create } from 'zustand';
import { reconnect } from './net.js';

// status: loading | ready. clientId null = Google sign-in is off on this server (guests only).
export const useAccountStore = create(() => ({ status: 'loading', user: null, clientId: null, guests: true, rooms: [], error: null }));
const set = (patch) => useAccountStore.setState(patch);
export const useAccount = (selector) => useAccountStore(selector || ((s) => s));

async function call(path, { method = 'GET', body, timeout = 8000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(path, {
      method, credentials: 'same-origin', signal: ctl.signal,
      headers: body ? { 'content-type': 'application/json', accept: 'application/json' } : { accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json().catch(() => null) : null;
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: null, offline: e && e.name !== 'AbortError' };
  } finally { clearTimeout(t); }
}

const userOf = (d) => {
  const u = d && (d.user !== undefined ? d.user : d.id ? d : null);
  if (!u || !u.id) return null;
  return { id: String(u.id), name: u.displayName || u.name || 'Player', picture: u.picture || null };
};

// One call tells us both the session and whether sign-in is on (PROTOCOL.md "Accounts (v0.3.0)").
export async function loadAccount() {
  let me = await call('/api/me');
  if (!me.ok || !me.data || me.data.googleClientId === undefined) {
    const cfg = await call('/api/auth/config');
    me = { ok: me.ok, data: { ...(me.data || {}), ...(cfg.ok && cfg.data ? cfg.data : {}) } };
  }
  const d = me.data || {};
  set({
    status: 'ready',
    clientId: d.accounts === false ? null : d.googleClientId || null,
    guests: d.guests !== false,
    user: userOf(d),
    rooms: Array.isArray(d.rooms) ? d.rooms : [],
  });
}

export async function signInWithGoogle(credential) {
  set({ error: null });
  const r = await call('/api/auth/google', { method: 'POST', body: { credential } });
  const user = r.ok ? userOf(r.data) : null;
  if (!user) {
    set({ error: (r.data && r.data.error) || (r.status ? 'Google sign-in did not work. Try again.' : 'No connection. Try again.') });
    return null;
  }
  set({ user });
  reconnect(); // the game socket picks up the new session cookie
  loadAccount();
  return user;
}

export async function signOut() {
  await call('/api/auth/logout', { method: 'POST', body: {} });
  try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* ignore */ }
  set({ user: null, rooms: [] });
  reconnect();
}

// Profile: { ok, user, stats, games } or { ok: false, status }.
export async function getProfile(id) {
  const r = await call(`/api/profile/${encodeURIComponent(id)}`);
  if (!r.ok) return { ok: false, status: r.status };
  const d = r.data || {};
  const s = d.stats || {};
  return {
    ok: true,
    user: { ...(userOf(d) || { id: String(id), name: 'Player', picture: null }), memberSince: d.user?.memberSince || null },
    stats: { games: Number(s.games) || 0, wins: Number(s.wins) || 0, winRate: Number(s.winRate) || 0, bestNetWorth: Number(s.bestNetWorth) || 0, streak: Number(s.currentStreak) || 0 },
    games: (d.recent || []).slice(0, 20).map((g) => ({
      id: g.gameId, code: g.roomCode, endedAt: g.endedAt, endedEarly: !!g.endedEarly, players: Number(g.seats) || 0,
      place: Number(g.place) || 0, netWorth: g.netWorth, bankrupt: !!g.bankrupt, won: !!g.won,
    })),
  };
}

// Leaderboard: three lists (most wins, best win rate with 3+ games, best net worth), top 20 each.
export async function getLeaderboard() {
  const r = await call('/api/leaderboard');
  if (!r.ok) return { ok: false, status: r.status };
  const d = r.data || {};
  const rows = (list) => (Array.isArray(list) ? list : []).map((x) => ({
    user: { id: String(x.id), name: x.displayName || x.name || 'Player', picture: x.picture || null },
    games: Number(x.games) || 0, wins: Number(x.wins) || 0, winRate: Number(x.winRate) || 0, bestNetWorth: Number(x.bestNetWorth) || 0,
  }));
  return { ok: true, wins: rows(d.wins), winRate: rows(d.winRate), bestNetWorth: rows(d.bestNetWorth) };
}

// A rate as a percentage: accepts 0..1 or 0..100.
export const pct = (v) => `${Math.round((v > 1 ? v : v * 100) || 0)}%`;
