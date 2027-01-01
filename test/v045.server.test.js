// v0.4.5 on a real server process: a v0.4.4 save (open VC loan, no loan fields) restores not closed, with player loans and
// the limited bank OFF and the loan intact; the loan request clock gives a last call and closes a request without a deal.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGame, MONEY_KEYS } from '../shared/engine.js';
import THEME from '../shared/theme.js';
import { procs, startServer, client, isJoined, roomWhere } from './server-helpers.js';

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `folonomy-${n}-`));
const open = [];
afterAll(async () => {
  for (const c of open) await c.close().catch(() => {});
  for (const p of procs) if (p.exitCode === null) p.kill('SIGKILL');
});
async function connect(port) { const c = client(port); open.push(c); await c.open(); return c; }
const members = [{ id: 'm1', name: 'Asha' }, { id: 'm2', name: 'Bilal' }];

describe('v0.4.5 restore of a v0.4.4 save', () => {
  it('not closed; player loans and limited bank OFF; the open VC loan survives and can be repaid; the mover rolls', async () => {
    const dir = tmp('v045-restore');
    const game = createGame({ players: members, settings: {}, theme: THEME, rng: () => 0.3 });
    for (const k of MONEY_KEYS) delete game.settings[k];
    delete game.loans; delete game.loanAsks; delete game.loanOffers;
    game.bank = { houses: 32, hotels: 12 };
    const m1 = game.players.find((p) => p.id === 'm1');
    m1.loan = { amount: 15000, repay: 18000, left: 13500, instalment: 4500, turnNo: 0 };
    m1.cash = 20000;
    const room = {
      code: 'V044', hostId: 'm1', settings: { ...game.settings }, game, chat: [], chatSeq: 0, touched: Date.now() - 60000, creatorIp: '198.51.100.9',
      gameId: 'gid-v044', startedAt: Date.now() - 60000, recorded: false, paused: null,
      members: members.map((x) => ({ ...x, token: `t${x.id}`, role: 'player', bot: false, standIn: false, userId: null, picture: null })),
    };
    fs.writeFileSync(path.join(dir, 'folonomy-rooms.json'), JSON.stringify({ v: 1, savedAt: Date.now(), rooms: [room] }));
    const srv = await startServer({}, dir);
    try {
      const c = await connect(srv.port);
      expect((await c.req({ t: 'resume', code: 'V044', token: 'tm1' }, isJoined)).t).toBe('joined');
      const r = await c.wait(roomWhere((m) => m.game));
      expect(r.game.phase).not.toBe('over');
      expect(r.game.settings.playerLoans).toBe(false);
      expect(r.game.settings.limitedBank).toBe(false);
      expect(r.game.bank.reserve).toBeUndefined();
      expect(r.game.players.find((p) => p.id === 'm1').loan).toMatchObject({ left: 13500, instalment: 4500 });
      const paid = await c.req({ t: 'act', action: { type: 'repayLoan', amount: 500 } }, roomWhere((m) => m.game && m.game.players.find((p) => p.id === 'm1').loan?.left === 13000));
      expect(paid.game.log.at(-1).text).toMatch(/repays .*500 of the VC loan/);
      const ask = await c.req({ t: 'act', action: { type: 'loanAsk', amount: 1000, rounds: 1 } }, (m) => m.t === 'error');
      expect(ask.message).toMatch(/Loans between players are off/);
      const mover = r.game.players[r.game.turn].id;
      if (mover === 'm1') {
        const rolled = await c.req({ t: 'act', action: { type: 'roll' } }, roomWhere((m) => m.game && (m.game.rollNo || 0) >= 1));
        expect(rolled.game.dice).toHaveLength(2);
      }
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});

describe('v0.4.5 loan request clock', () => {
  it('a new room has loans and the limited bank on; a request gets a last call, then closes without a deal', async () => {
    const dir = tmp('v045-clock');
    const srv = await startServer({ LOAN_SECONDS: '6', LOAN_LASTCALL_SECONDS: '3' }, dir);
    try {
      const h = await connect(srv.port);
      await h.req({ t: 'create', name: 'Asha' }, isJoined);
      const lobby = await h.wait(roomWhere((m) => !m.game));
      expect(lobby.settings.playerLoans).toBe(true);
      expect(lobby.settings.limitedBank).toBe(true);
      const g = await connect(srv.port);
      await g.req({ t: 'join', code: lobby.code, name: 'Bilal' }, isJoined);
      const started = await h.req({ t: 'start' }, roomWhere((m) => m.game));
      expect(started.game.bank.reserve).toBe(15000);
      const asked = await h.req({ t: 'act', action: { type: 'loanAsk', amount: 2000, rounds: 2 } }, roomWhere((m) => m.game && m.game.loanAsks.length === 1));
      const id = asked.game.loanAsks[0].id;
      expect(asked.loanDeadlines[id]).toBeGreaterThan(asked.serverNow + 4000);
      const from = h.msgs.length;
      const lc = await h.wait(roomWhere((m) => m.game && m.game.loanAsks[0]?.lastCall), from, 8000);
      expect(lc.game.loanAsks[0].lastCall).toBe(true);
      const closed = await h.wait(roomWhere((m) => m.game && m.game.loanAsks.length === 0), from, 8000);
      expect(closed.game.log.some((l) => /loan request closed without a deal/.test(l.text))).toBe(true);
    } finally {
      await srv.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 25000);
});
