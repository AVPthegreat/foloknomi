// v0.4.2 on a real server process: a game saved by v0.4.0 / v0.4.1 (same board, theme version 4, no v0.4.2 fields)
// is restored, NOT closed, gets the new rules ON, and a player can roll and act.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGame, RULE_KEYS } from '../shared/engine.js';
import THEME from '../shared/theme.js';
import { procs, startServer, client, isJoined, roomWhere } from './server-helpers.js';

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `folonomy-${n}-`));
const open = [];
afterAll(async () => {
  for (const c of open) await c.close().catch(() => {});
  for (const p of procs) if (p.exitCode === null) p.kill('SIGKILL');
});
async function connect(port) { const c = client(port); open.push(c); await c.open(); return c; }

describe('v0.4.2 restore', () => {
  it('a v0.4.1 save resumes (not closed), new rules ON, and the player to move can roll and take a loan', async () => {
    const dir = tmp('v042');
    const members = [{ id: 'm1', name: 'Asha' }, { id: 'm2', name: 'Bilal' }];
    const game = createGame({ players: members, settings: {}, theme: THEME, rng: () => 0.3 });
    for (const k of RULE_KEYS) delete game.settings[k];
    for (const p of game.players) delete p.loan;
    for (const k of ['round', 'mood', 'ipo', 'takeover', 'takeoverTurn', 'tableRoll']) delete game[k];
    const settings = { ...game.settings };
    const room = {
      code: 'OLDV', hostId: 'm1', settings, game, chat: [], chatSeq: 0, touched: Date.now() - 60000, creatorIp: '198.51.100.9',
      gameId: 'gid-oldv', startedAt: Date.now() - 60000, recorded: false, paused: null,
      members: members.map((x) => ({ ...x, token: `t${x.id}`, role: 'player', bot: false, standIn: false, userId: null, picture: null })),
    };
    fs.writeFileSync(path.join(dir, 'folonomy-rooms.json'), JSON.stringify({ v: 1, savedAt: Date.now(), rooms: [room] }));
    const srv = await startServer({}, dir);
    try {
      const mover = game.players[game.turn];
      const other = game.players.find((p) => p.id !== mover.id);
      const c = await connect(srv.port);
      expect((await c.req({ t: 'resume', code: 'OLDV', token: `t${mover.id}` }, isJoined)).t).toBe('joined');
      const r = await c.wait(roomWhere((m) => m.game));
      expect(r.game.themeVersion).toBe(4);
      expect(r.chat.some((x) => /old board/.test(x.text))).toBe(false);
      for (const k of RULE_KEYS) { expect(r.game.settings[k]).toBe(true); expect(r.settings[k]).toBe(true); }
      expect(r.game.players.every((p) => p.loan === null)).toBe(true);
      const rolled = await c.req({ t: 'act', action: { type: 'roll' } }, roomWhere((m) => m.game && m.game.rollNo >= 1));
      expect(rolled.game.dice).toHaveLength(2);
      const d = await connect(srv.port);
      expect((await d.req({ t: 'resume', code: 'OLDV', token: `t${other.id}` }, isJoined)).t).toBe('joined');
      const loaned = await d.req({ t: 'act', action: { type: 'takeLoan' } }, roomWhere((m) => m.game && m.game.players.some((p) => p.loan)));
      expect(loaned.game.players.find((p) => p.id === other.id).loan).toMatchObject({ amount: 5000, repay: 6000 });
      expect(srv.out.text).not.toMatch(/could not restore|closed a game/);
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});
