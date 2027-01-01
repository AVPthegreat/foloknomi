// v0.4.3 on a real server process: a game saved by v0.4.2 (no Fair play fields) is restored, NOT closed, gets CCI,
// underdog salary, wealth tax and keep mortgages ON and rent cap / boycott OFF, and the player to move can roll.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGame, FAIR_KEYS } from '../shared/engine.js';
import THEME from '../shared/theme.js';
import { procs, startServer, client, isJoined, roomWhere } from './server-helpers.js';

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `folonomy-${n}-`));
const open = [];
afterAll(async () => {
  for (const c of open) await c.close().catch(() => {});
  for (const p of procs) if (p.exitCode === null) p.kill('SIGKILL');
});
async function connect(port) { const c = client(port); open.push(c); await c.open(); return c; }

describe('v0.4.3 restore', () => {
  it('a v0.4.2 save resumes (not closed) with the Fair play defaults, and the player to move can roll', async () => {
    const dir = tmp('v043');
    const members = [{ id: 'm1', name: 'Asha' }, { id: 'm2', name: 'Bilal' }];
    const game = createGame({ players: members, settings: {}, theme: THEME, rng: () => 0.3 });
    for (const k of FAIR_KEYS) delete game.settings[k];
    for (const p of game.players) delete p.boycott;
    for (const k of ['boycotts', 'cci', 'handover']) delete game[k];
    const settings = { ...game.settings };
    const room = {
      code: 'V042', hostId: 'm1', settings, game, chat: [], chatSeq: 0, touched: Date.now() - 60000, creatorIp: '198.51.100.9',
      gameId: 'gid-v042', startedAt: Date.now() - 60000, recorded: false, paused: null,
      members: members.map((x) => ({ ...x, token: `t${x.id}`, role: 'player', bot: false, standIn: false, userId: null, picture: null })),
    };
    fs.writeFileSync(path.join(dir, 'folonomy-rooms.json'), JSON.stringify({ v: 1, savedAt: Date.now(), rooms: [room] }));
    const srv = await startServer({}, dir);
    try {
      const mover = game.players[game.turn];
      const c = await connect(srv.port);
      expect((await c.req({ t: 'resume', code: 'V042', token: `t${mover.id}` }, isJoined)).t).toBe('joined');
      const r = await c.wait(roomWhere((m) => m.game));
      expect(r.game.themeVersion).toBe(4);
      const want = { cci: true, underdog: true, wealthTax: true, keepMortgages: true, rentCap: false, boycott: false };
      expect(r.game.settings).toMatchObject(want);
      expect(r.settings).toMatchObject(want);
      expect(r.game.boycotts).toEqual({});
      const rolled = await c.req({ t: 'act', action: { type: 'roll' } }, roomWhere((m) => m.game && m.game.rollNo >= 1));
      expect(rolled.game.dice).toHaveLength(2);
      expect(srv.out.text).not.toMatch(/could not restore|closed a game/);
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});
