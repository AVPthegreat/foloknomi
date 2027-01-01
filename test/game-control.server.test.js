// v0.3.2 end to end on a real server process: pause and save, pause requests, end-game vote, resign,
// saved games kept 14 days, clocks that wait while nobody is connected.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGame } from '../shared/engine.js';
import THEME from '../shared/theme.js';
import { procs, startServer, client, isJoined, roomWhere } from './server-helpers.js';

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `folonomy-${n}-`));
const isErr = (m) => m.t === 'error';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const open = [];
afterAll(async () => {
  for (const c of open) await c.close().catch(() => {});
  for (const p of procs) if (p.exitCode === null) p.kill('SIGKILL');
});
async function connect(port) { const c = client(port); open.push(c); await c.open(); return c; }
async function twoPlayers(port, { bot = false } = {}) {
  const a = await connect(port);
  const ja = await a.req({ t: 'create', name: 'Asha' }, isJoined);
  const b = await connect(port);
  const jb = await b.req({ t: 'join', code: ja.code, name: 'Bilal' }, isJoined);
  if (bot) await a.req({ t: 'addBot' }, roomWhere((m) => m.members.some((x) => x.bot)));
  await a.req({ t: 'start' }, roomWhere((m) => m.game));
  return { a, b, ja, jb, code: ja.code };
}

describe('pause and save', () => {
  it('pause requests, pause freezes every clock and refuses moves, resume gives full time; resign ends a 2-player game', async () => {
    const srv = await startServer({}, tmp('pause'));
    try {
      const { a, b, ja, jb } = await twoPlayers(srv.port);
      expect(a.lastRoom().turnDeadline).toBeGreaterThan(0);
      expect((await b.req({ t: 'pauseGame' }, isErr)).message).toMatch(/Only the host can pause/);
      let r = await b.req({ t: 'pauseRequest' }, roomWhere((m) => m.pauseRequest));
      expect(r.pauseRequest.by).toBe(jb.you);
      expect(r.chat.some((c) => c.text === 'Bilal asks to pause the game.')).toBe(true);
      expect((await b.req({ t: 'pauseRequest' }, isErr)).message).toMatch(/already been asked/);
      r = await a.req({ t: 'pauseDismiss' }, roomWhere((m) => !m.pauseRequest));
      expect(r.chat.some((c) => c.text === 'The host kept the game going.')).toBe(true);
      await b.req({ t: 'pauseRequest' }, roomWhere((m) => m.pauseRequest));
      r = await a.req({ t: 'pauseGame' }, roomWhere((m) => m.paused));
      expect(r.paused.by).toBe(ja.you);
      expect(r.pauseRequest).toBe(null);
      expect([r.turnDeadline, r.auctionDeadline, r.debtDeadline, r.autoEndAt]).toEqual([null, null, null, null]);
      expect(r.chat.some((c) => /paused the game\. It is saved for 14 days/.test(c.text))).toBe(true);
      expect((await a.req({ t: 'act', action: { type: 'roll' } }, isErr)).message).toBe('The game is paused. The host can resume it.');
      expect((await b.req({ t: 'endVote', vote: 'propose' }, isErr)).message).toBe('The game is paused. The host can resume it.');
      expect((await a.req({ t: 'holdTurn' }, isErr)).message).toBe('The game is paused. The host can resume it.');
      expect((await a.req({ t: 'pauseGame' }, isErr)).message).toMatch(/already paused/);
      await b.req({ t: 'chat', text: 'brb' }, roomWhere((m) => m.chat.some((c) => c.text === 'brb'))); // chat still works
      expect((await b.req({ t: 'resumeGame' }, isErr)).message).toMatch(/Only the host/);
      r = await a.req({ t: 'resumeGame' }, roomWhere((m) => !m.paused));
      expect(r.turnDeadline - r.serverNow).toBeGreaterThan(89000);
      const first = r.game.players[r.game.turn].id === ja.you ? a : b; // the opening roll decides who moves first
      r = await first.req({ t: 'act', action: { type: 'roll' } }, roomWhere((m) => m.game.rollNo === 1));
      // resign by the other player: the game is over, Asha wins
      r = await b.req({ t: 'act', action: { type: 'resign' } }, roomWhere((m) => m.game.phase === 'over'));
      expect(r.game.winner).toBe(ja.you);
      expect(r.game.log.some((l) => l.text === 'Bilal resigned.')).toBe(true);
      expect((await a.req({ t: 'pauseGame' }, isErr)).message).toBe('No game is running.');
    } finally {
      await srv.stop();
    }
  }, 30000);
});

describe('end-game vote', () => {
  it('needs every connected human; a no or the clock cancels; computers count as yes; leaving unblocks', async () => {
    const srv = await startServer({ END_VOTE_MS: '700', END_VOTE_COOLDOWN_MS: '400' }, tmp('vote'));
    try {
      const { a, b, ja, jb, code } = await twoPlayers(srv.port, { bot: true });
      const w = await connect(srv.port);
      await w.req({ t: 'join', code, name: 'Watcher', spectator: true }, isJoined);
      expect((await w.req({ t: 'endVote', vote: 'propose' }, isErr)).message).toMatch(/Only players/);
      expect((await a.req({ t: 'endVote', vote: 'yes' }, isErr)).message).toMatch(/no vote open/);

      // a no cancels it, and the proposer waits before asking again
      let r = await a.req({ t: 'endVote', vote: 'propose' }, roomWhere((m) => m.endVote));
      expect(r.endVote).toMatchObject({ by: ja.you, yes: [ja.you] });
      expect([...r.endVote.need].sort()).toEqual([ja.you, jb.you].sort()); // the computer is not asked (listed in turn order)
      expect(r.endVote.deadline - r.serverNow).toBeGreaterThan(500);
      expect((await b.req({ t: 'endVote', vote: 'propose' }, isErr)).message).toMatch(/already open/);
      r = await b.req({ t: 'endVote', vote: 'no' }, roomWhere((m) => !m.endVote));
      expect(r.chat.some((c) => c.text === 'Bilal said no, so the game goes on.')).toBe(true);
      expect((await a.req({ t: 'endVote', vote: 'propose' }, isErr)).message).toMatch(/Wait a little/);

      // nobody answers in time: cancelled
      await b.req({ t: 'endVote', vote: 'propose' }, roomWhere((m) => m.endVote));
      await b.wait(roomWhere((m) => !m.endVote && m.chat.some((c) => c.text === 'Not everyone answered in time, so the game goes on.')), b.msgs.length - 1, 3000);

      // everyone says yes: ended now, richest wins, recorded like the host's endGame
      await sleep(450); // past the cooldown
      await a.req({ t: 'endVote', vote: 'propose' }, roomWhere((m) => m.endVote));
      r = await b.req({ t: 'endVote', vote: 'yes' }, roomWhere((m) => m.game.phase === 'over'));
      expect(r.game.endedEarly).toBe(true);
      expect(r.endVote).toBe(null);
      expect(r.chat.some((c) => c.text.startsWith('Everyone agreed, so the game ends now.'))).toBe(true);
      expect(r.game.endedBy).toBe('vote');
      expect(r.game.log.at(-1).text).toMatch(/^Everyone agreed to end the game\. .+ wins with a net worth of/);

      // a voter who leaves no longer blocks the vote
      await a.req({ t: 'rematch' }, roomWhere((m) => !m.game));
      await a.req({ t: 'start' }, roomWhere((m) => m.game && m.game.phase !== 'over'));
      await a.req({ t: 'endVote', vote: 'propose' }, roomWhere((m) => m.endVote && m.endVote.need.length === 2));
      const from = a.msgs.length;
      await b.close();
      r = await a.wait(roomWhere((m) => m.game && m.game.phase === 'over'), from, 3000);
      expect(r.game.endedEarly).toBe(true);
    } finally {
      await srv.stop();
    }
  }, 30000);

  it('a lone human with computers ends at once', async () => {
    const srv = await startServer({}, tmp('vote1'));
    try {
      const a = await connect(srv.port);
      await a.req({ t: 'create', name: 'Solo' }, isJoined);
      await a.req({ t: 'addBot' }, roomWhere((m) => m.members.some((x) => x.bot)));
      await a.req({ t: 'start' }, roomWhere((m) => m.game));
      const r = await a.req({ t: 'endVote', vote: 'propose' }, roomWhere((m) => m.game.phase === 'over'));
      expect(r.game.endedEarly).toBe(true);
    } finally {
      await srv.stop();
    }
  }, 20000);
});

describe('saved games and away clocks', () => {
  it('v0.4: a saved game from the old board is closed on restore (room back in the lobby, says why); a new-board game resumes', async () => {
    const dir = tmp('oldboard');
    const mk = (code, stamp) => {
      const members = [{ id: `a${code}`, name: 'Asha' }, { id: `b${code}`, name: 'Bilal' }];
      const game = createGame({ players: members, settings: {}, theme: THEME, rng: () => 0.3 });
      if (stamp === 'old') delete game.themeVersion; // games saved before v0.4 carry no stamp
      return {
        code, hostId: members[0].id, settings: { startingCash: 1500, jackpot: false }, game, chat: [], chatSeq: 0, touched: Date.now() - 60000, creatorIp: '198.51.100.3',
        gameId: `gid-${code}`, startedAt: Date.now() - 60000, recorded: false, paused: null,
        members: members.map((x) => ({ ...x, token: `t${x.id}`, role: 'player', bot: false, standIn: false, userId: null, picture: null })),
      };
    };
    fs.writeFileSync(path.join(dir, 'folonomy-rooms.json'), JSON.stringify({ v: 1, savedAt: Date.now(), rooms: [mk('OLDB', 'old'), mk('NEWB', 'new')] }));
    const srv = await startServer({}, dir);
    try {
      const c = await connect(srv.port);
      expect((await c.req({ t: 'resume', code: 'OLDB', token: 'taOLDB' }, isJoined)).t).toBe('joined');
      const r = await c.wait(roomWhere(() => true));
      expect(r.game).toBeFalsy();
      expect(r.chat.some((x) => /old board/.test(x.text))).toBe(true);
      expect(r.settings.startingCash).toBe(THEME.startingCash);
      expect(r.members.filter((x) => x.role === 'player')).toHaveLength(2);
      const started = await c.req({ t: 'start' }, roomWhere((m) => m.game));
      expect(started.game.themeVersion).toBe(THEME.version);
      const d = await connect(srv.port);
      expect((await d.req({ t: 'resume', code: 'NEWB', token: 'taNEWB' }, isJoined)).t).toBe('joined');
      const n = await d.wait(roomWhere(() => true));
      expect(n.game.themeVersion).toBe(THEME.version);
      expect(srv.out.text).not.toMatch(/could not restore/);
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);

  it('after a restart, absent players get a fresh grace before a computer stands in for them', async () => {
    const dir = tmp('grace');
    const members = [{ id: 'g1', name: 'Asha' }, { id: 'g2', name: 'Bilal' }];
    const game = createGame({ players: members, settings: {}, theme: THEME, rng: () => 0.3 });
    const room = {
      code: 'GRCE', hostId: 'g1', settings: game.settings, game, chat: [], chatSeq: 0, touched: Date.now() - 2 * 24 * 3600 * 1000, creatorIp: '198.51.100.2',
      gameId: 'gid-grace', startedAt: Date.now(), recorded: false, paused: null,
      members: members.map((x) => ({ ...x, token: `t${x.id}`, role: 'player', bot: false, standIn: false, userId: null, picture: null })),
    };
    fs.writeFileSync(path.join(dir, 'folonomy-rooms.json'), JSON.stringify({ v: 1, savedAt: Date.now(), rooms: [room] }));
    const srv = await startServer({ STANDIN_AFTER_MS: '700', SWEEP_MS: '100' }, dir);
    try {
      await sleep(1000); // longer than the stand-in delay, but nobody was here
      const c = await connect(srv.port);
      expect((await c.req({ t: 'resume', code: 'GRCE', token: 'tg1' }, isJoined)).t).toBe('joined');
      await sleep(350);
      expect(c.lastRoom().members.find((x) => x.id === 'g2').standIn).toBeUndefined();
      const r = await c.wait(roomWhere((m) => m.members.find((x) => x.id === 'g2').standIn), 0, 3000);
      expect(r.chat.some((x) => /away for a while/.test(x.text))).toBe(true);
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);

  it('keeps started games 14 days, drops old lobbies and finished games, keeps a pause across restarts, freezes clocks while nobody is here', async () => {
    const dir = tmp('keep');
    const now = Date.now();
    const H = 3600 * 1000;
    const D = 24 * H;
    const mk = (code, touched, { phase, paused, lobby } = {}) => {
      const members = [{ id: `a${code}`, name: 'Asha' }, { id: `b${code}`, name: 'Bilal' }];
      let game = null;
      if (!lobby) {
        game = createGame({ players: members, settings: {}, theme: THEME, rng: () => 0.3 });
        if (phase) game.phase = phase;
        if (phase === 'over') game.winner = members[0].id;
      }
      return {
        code, hostId: members[0].id, settings: game ? game.settings : { startingCash: 1500 }, game, chat: [], chatSeq: 0, touched,
        creatorIp: '198.51.100.1', gameId: game ? `gid-${code}` : null, startedAt: touched, recorded: phase === 'over', paused: paused || null,
        members: members.map((x) => ({ ...x, token: `t${x.id}`, role: 'player', bot: false, standIn: false, userId: null, picture: null })),
      };
    };
    const rooms = [
      mk('KEEP', now - 2 * D),
      mk('PAUS', now - 3 * D, { paused: { at: now - 3 * D, by: 'aPAUS' } }),
      mk('OLDG', now - 15 * D),
      mk('OVER', now - 7 * H, { phase: 'over' }),
      mk('LOBB', now - 2 * D, { lobby: true }),
      mk('ENDP', now - 60000, { phase: 'end' }),
    ];
    fs.writeFileSync(path.join(dir, 'folonomy-rooms.json'), JSON.stringify({ v: 1, savedAt: now, rooms }));
    const srv = await startServer({ AUTO_END_MS: '300' }, dir);
    try {
      await sleep(900); // nobody connected for longer than the 300 ms auto end
      const resume = async (code) => {
        const c = await connect(srv.port);
        const j = await c.req({ t: 'resume', code, token: `ta${code}` }, isJoined);
        return { c, j };
      };
      // ENDP first: the turn did not end while everyone was away; it ends 300 ms after someone is back
      const e = await resume('ENDP');
      expect(e.j.t).toBe('joined');
      const first = await e.c.wait(roomWhere(() => true));
      expect(first.game.turn).toBe(0);
      expect(first.autoEndAt).toBeGreaterThan(0);
      await e.c.wait(roomWhere((m) => m.game.turn === 1), 0, 3000);

      expect((await resume('KEEP')).j.t).toBe('joined');
      const p = await resume('PAUS');
      expect(p.j.t).toBe('joined');
      const ps = await p.c.wait(roomWhere(() => true));
      expect(ps.paused).toMatchObject({ by: 'aPAUS' });
      expect([ps.turnDeadline, ps.autoEndAt]).toEqual([null, null]);
      for (const code of ['OLDG', 'OVER', 'LOBB']) expect([code, (await resume(code)).j.t]).toEqual([code, 'resumeFailed']);
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);
});
