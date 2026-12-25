// Test helper: answers the Accounts API (PROTOCOL.md "Accounts (v0.3.0)") with made-up data, so the signed-in
// header, profile and leaderboard pages can be checked and photographed on a server with accounts switched off.
// Everything here is fake practice data; nothing is sent anywhere.
const ME = { id: 'u_demo1', displayName: 'Anant', name: 'Anant', picture: null, email: 'demo@example.invalid', createdAt: Date.now() - 40 * 864e5 };
const pub = (id, displayName) => ({ id, displayName, picture: null });
const DAY = 864e5;
const recent = Array.from({ length: 12 }, (_, k) => {
  const place = [1, 2, 1, 3, 1, 2, 4, 1, 2, 3, 1, 2][k];
  const seats = [3, 4, 3, 4, 2, 3, 4, 3, 4, 4, 3, 2][k];
  return { gameId: `g${100 - k}`, roomCode: ['QWER', 'TYUP', 'ASDF', 'GHJK', 'ZXCV', 'BNMQ', 'WERT', 'YUIP', 'SDFG', 'HJKL', 'XCVB', 'NMQW'][k],
    endedAt: Date.now() - (k * 1.7 + 0.2) * DAY, endedEarly: k === 3, seats, place, netWorth: place === seats && k === 6 ? 0 : 3400 - place * 520 + (k % 3) * 210,
    bankrupt: place === seats && k === 6, won: place === 1 };
});
const row = (id, name, games, wins, best) => ({ ...pub(id, name), games, wins, winRate: games ? wins / games : 0, bestNetWorth: best });
const ROWS = [row('u_demo1', 'Anant', 12, 5, 4120), row('u_demo2', 'Riya', 10, 4, 3980), row('u_demo3', 'Kabir', 9, 3, 4410), row('u_demo4', 'Meera', 7, 2, 3150), row('u_demo5', 'Dev', 4, 1, 2870), row('u_demo6', 'Ishaan', 3, 1, 2440)];

export async function mockAccounts(page, { signedIn = true } = {}) {
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url());
    const json = (body, status = 200) => req.respond({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (u.pathname === '/api/me') return json({ user: signedIn ? ME : null, rooms: [], accounts: true, guests: true, googleClientId: null });
    if (u.pathname === '/api/auth/config') return json({ accounts: true, guests: true, googleClientId: null });
    if (u.pathname.startsWith('/api/profile/')) {
      const id = decodeURIComponent(u.pathname.split('/').pop());
      const r = ROWS.find((x) => x.id === id);
      if (!r) return json({ error: 'No such player.' }, 404);
      return json({ user: { ...pub(r.id, r.displayName), memberSince: Date.now() - 40 * DAY },
        stats: { games: r.games, wins: r.wins, winRate: r.winRate, bestNetWorth: r.bestNetWorth, currentStreak: 1 }, recent: id === 'u_demo1' ? recent : recent.slice(0, 4) });
    }
    if (u.pathname === '/api/leaderboard') {
      const by = (f) => [...ROWS].sort(f);
      return json({ wins: by((a, b) => b.wins - a.wins || b.winRate - a.winRate), winRate: by((a, b) => b.winRate - a.winRate).filter((x) => x.games >= 3), bestNetWorth: by((a, b) => b.bestNetWorth - a.bestNetWorth) });
    }
    return req.continue();
  });
}
