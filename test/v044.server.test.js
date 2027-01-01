// v0.4.4 on a real server process: the debt clock only reminds a human unless autoRaise is on; test mode (host picks the
// dice, announced; the finished game is not recorded); a v0.4.3 save with IPO on restores with IPO and autoRaise OFF.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createGame } from '../shared/engine.js';
import THEME from '../shared/theme.js';
import { procs, startServer, client, isJoined, roomWhere } from './server-helpers.js';

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `folonomy-${n}-`));
const open = [];
afterAll(async () => {
  for (const c of open) await c.close().catch(() => {});
  for (const p of procs) if (p.exitCode === null) p.kill('SIGKILL');
});
async function connect(port) { const c = client(port); open.push(c); await c.open(); return c; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const members = [{ id: 'm1', name: 'Asha' }, { id: 'm2', name: 'Bilal' }];
const company = Object.keys(THEME.squares).map(Number).find((i) => THEME.squares[i].type === 'property');

// m1 (a human) owes m2 more than m1's cash, and owns a company that a forced sale would mortgage
function debtSave(dir, gameSettings = {}) {
  const game = createGame({ players: members, settings: gameSettings, theme: THEME, rng: () => 0.3 });
  game.turn = game.players.findIndex((p) => p.id === 'm1');
  game.phase = 'end';
  game.players.find((p) => p.id === 'm1').cash = 100;
  game.props[company].owner = 'm1';
  game.debts = [{ from: 'm1', to: 'm2', amount: 300, reason: 'rent' }];
  if (gameSettings.dropAutoRaise) delete game.settings.autoRaise; // a v0.4.3 save has no such key
  const room = {
    code: 'DEBT', hostId: 'm1', settings: { ...game.settings }, game, chat: [], chatSeq: 0, touched: Date.now() - 1000, creatorIp: '198.51.100.9',
    gameId: 'gid-debt', startedAt: Date.now() - 60000, recorded: false, paused: null,
    members: members.map((x) => ({ ...x, token: `t${x.id}`, role: 'player', bot: false, standIn: false, userId: null, picture: null })),
  };
  fs.writeFileSync(path.join(dir, 'folonomy-rooms.json'), JSON.stringify({ v: 1, savedAt: Date.now(), rooms: [room] }));
  return game;
}

describe('v0.4.4 debt clock', () => {
  it('OFF (a restored v0.4.3 game): the clock only reminds; nothing is mortgaged, the debt stays', async () => {
    const dir = tmp('v044-debt-off');
    debtSave(dir, { dropAutoRaise: true });
    const srv = await startServer({ DEBT_SECONDS: '1' }, dir);
    try {
      const c = await connect(srv.port);
      expect((await c.req({ t: 'resume', code: 'DEBT', token: 'tm1' }, isJoined)).t).toBe('joined');
      const r = await c.wait(roomWhere((m) => m.chat.some((x) => /^Reminder: Asha must raise ₹200 to pay ₹300 to Bilal/.test(x.text))), 0, 8000);
      expect(r.game.settings.autoRaise).toBe(false);
      expect(r.game.props[company].mortgaged).toBe(false);
      expect(r.game.debts).toHaveLength(1);
      expect(r.debtDeadline).toBeGreaterThan(r.serverNow - 50); // re-armed: it reminds again later
      expect(r.chat.some((x) => /settled automatically/.test(x.text))).toBe(false);
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
  it('ON (the lobby switch): the clock raises the money for the human as before', async () => {
    const dir = tmp('v044-debt-on');
    debtSave(dir, { autoRaise: true });
    const srv = await startServer({ DEBT_SECONDS: '1' }, dir);
    try {
      const c = await connect(srv.port);
      expect((await c.req({ t: 'resume', code: 'DEBT', token: 'tm1' }, isJoined)).t).toBe('joined');
      const r = await c.wait(roomWhere((m) => m.chat.some((x) => /settled automatically/.test(x.text))), 0, 8000);
      expect(r.game.debts).toHaveLength(0);
      expect(r.game.props[company].mortgaged).toBe(true);
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});

describe('v0.4.4 test mode on the server', () => {
  it('host-only pickDice, announced in the log; the roll uses it; an ended test game is not recorded', async () => {
    const dir = tmp('v044-test');
    const srv = await startServer({}, dir);
    try {
      const h = await connect(srv.port);
      await h.req({ t: 'create', name: 'Asha' }, isJoined);
      const lobby = await h.wait(roomWhere((m) => !m.game));
      const g = await connect(srv.port);
      await g.req({ t: 'join', code: lobby.code, name: 'Bilal' }, isJoined);
      await h.req({ t: 'settings', settings: { testMode: true } }, roomWhere((m) => m.settings.testMode === true));
      const started = await h.req({ t: 'start' }, roomWhere((m) => m.game));
      expect(started.game.settings.testMode).toBe(true);
      const refused = await g.req({ t: 'pickDice', dice: [4, 3] }, (m) => m.t === 'error');
      expect(refused.message).toMatch(/Only the host/);
      const picked = await h.req({ t: 'pickDice', dice: [4, 3] }, roomWhere((m) => m.game && m.game.testPick));
      expect(picked.game.log.at(-1).text).toBe('Test mode: host picked 4+3 for the next roll.');
      const mover = picked.game.players[picked.game.turn].id;
      const moverWs = mover === picked.you ? h : g;
      const rolled = await moverWs.req({ t: 'act', action: { type: 'roll' } }, roomWhere((m) => m.game && m.game.rollNo >= 1));
      expect(rolled.game.dice).toEqual([4, 3]);
      expect(rolled.game.pickedRoll.dice).toEqual([4, 3]);
      await h.req({ t: 'endGame' }, roomWhere((m) => m.game && m.game.phase === 'over'));
      await sleep(300);
      expect(srv.out.text).toMatch(/test-mode game not recorded/);
    } finally {
      await srv.stop();
    }
    const db = new DatabaseSync(path.join(dir, 'folonomy.db'));
    expect(db.prepare('SELECT COUNT(*) AS n FROM games').get().n).toBe(0);
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }, 20000);
});

describe('v0.4.4 restore', () => {
  it('a v0.4.3 save with IPO on resumes (not closed) with IPO OFF, autoRaise OFF and test mode OFF; the mover can roll', async () => {
    const dir = tmp('v044-restore');
    const game = createGame({ players: members, settings: { ipo: true }, theme: THEME, rng: () => 0.3 });
    delete game.settings.autoRaise; delete game.settings.testMode; delete game.testPick; delete game.pickedRoll;
    const room = {
      code: 'V043', hostId: 'm1', settings: { ...game.settings }, game, chat: [], chatSeq: 0, touched: Date.now() - 60000, creatorIp: '198.51.100.9',
      gameId: 'gid-v043', startedAt: Date.now() - 60000, recorded: false, paused: null,
      members: members.map((x) => ({ ...x, token: `t${x.id}`, role: 'player', bot: false, standIn: false, userId: null, picture: null })),
    };
    fs.writeFileSync(path.join(dir, 'folonomy-rooms.json'), JSON.stringify({ v: 1, savedAt: Date.now(), rooms: [room] }));
    const srv = await startServer({}, dir);
    try {
      const mover = game.players[game.turn];
      const c = await connect(srv.port);
      expect((await c.req({ t: 'resume', code: 'V043', token: `t${mover.id}` }, isJoined)).t).toBe('joined');
      const r = await c.wait(roomWhere((m) => m.game));
      expect(r.game.themeVersion).toBe(4);
      expect(r.game.settings).toMatchObject({ ipo: false, autoRaise: false, testMode: false });
      expect(r.settings).toMatchObject({ ipo: false, autoRaise: false, testMode: false });
      const rolled = await c.req({ t: 'act', action: { type: 'roll' } }, roomWhere((m) => m.game && m.game.rollNo >= 1));
      expect(rolled.game.dice).toHaveLength(2);
      expect(rolled.game.pickedRoll).toBe(null);
      expect(srv.out.text).not.toMatch(/could not restore|closed a game/);
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});
