# Folonomy wire protocol (v0.2)

The server owns the game. A client only renders snapshots and sends intents; every intent is checked again on the
server. One WebSocket per tab: `ws(s)://<host>/ws` (same host and port as the page). Messages are JSON objects with
a `t` (type) field. Max message size 16 KB; about 10 messages per second per socket (burst 20), more gets an `error`.

Versions: v0.1 is what is live on :8787. v0.2 (branch `next`, test server on :8788) adds the items marked **v0.2**.
Nothing from v0.1 was renamed or removed.

## HTTP

| Path | What |
| --- | --- |
| `/` | The frontend, picked once at server start: `STATIC_DIR` env if set; else `client/dist/` **only if** both `client/dist/index.html` and the marker file `client/dist/.folonomy-ready` exist (write the marker as the LAST step of a passing build, so a half-built client is never served); else `lite/`. Unknown paths without an extension fall back to `index.html` (SPA). |
| `/lite/` | **v0.2** The plain fallback client, always available. |
| `/api/theme` | **v0.2** The theme as JSON (same object as `shared/theme.js` default export). |
| `/shared/theme.js`, `/shared/engine.js` | ES modules (theme data and pure rule helpers), importable by the browser. A Vite client can also import them from `../shared/` at build time. |
| `/healthz` | `{ ok: true, rooms: n }` |

## Client -> server

| `t` | Fields | Who | Notes |
| --- | --- | --- | --- |
| `create` | `name` | anyone | Makes a room, you become host and a player. Reply: `joined`, then `room`. |
| `join` | `code`, `name`, `spectator?: bool` | anyone | Join a lobby as a player (refused once the game started, when 8 players, or a duplicate name), or watch (`spectator: true`, allowed any time). |
| `resume` | `code`, `token` | anyone | Reconnect after a refresh. Reply: `joined` + `room`, or `resumeFailed` (forget the saved session). |
| `leave` | | member | In the lobby: removes you (host passes to the next player). During a game: just disconnects this socket. |
| `chat` | `text` (<= 240 chars) | member | Rate limited to 8 per 10 s. |
| `settings` | `settings: { startingCash?, auctions?, jackpot?, turnTimer?, autoEndTurn? }` | host, lobby only | Values are clamped: startingCash 500..10000, turnTimer 0 (off) or 15..300 seconds. **v0.2.2:** turnTimer defaults to 90. |
| `start` | | host, lobby only | Needs 2..8 players (computers count). |
| `kick` | `id` | host, lobby only | Remove a member (not yourself). |
| `addBot` | `name?` | host, lobby only | **v0.2** Add a computer player (up to 8 players total). Default names: Byte, Kernel, Cache, Pixel, Router, Socket, Lambda. |
| `removeBot` | `id` | host, lobby only | **v0.2** Remove a computer player. |
| `takeOver` | `id` | host, game running | **v0.2** A computer plays for an OFFLINE human (`members[].standIn: true`, `bot: true`). That human gets the seat back automatically on `resume`. |
| `removePlayer` | `id` | host, game running | **v0.2.2** Remove an ABSENT player (offline, or a computer standing in): their assets go back to the bank (auctioned if auctions are on). |
| `reseat` | `player`, `spectator` | host, game running | **v0.2.2** A friend on a new device joins as a spectator; this gives them the absent player's seat. Their sockets get a new `joined` (`you` = the seat's id, `role: 'player'`, a token to save). |
| `endGame` | | host, game running | **v0.2** End now; highest net worth wins (`game.endedEarly = true`). |
| `rematch` | | host, game over | **v0.2** Back to the lobby with the same members and settings. |
| `holdTurn` | | current player, while `autoEndAt` is set | **v0.2.2** "Wait": pushes `autoEndAt` back by 10 s, at most twice per turn. |
| `act` | `action: {...}` | player in the game | A game action, see below. |

### Game actions (`{ t: 'act', action: { type, ... } }`)

| `type` | Fields | When |
| --- | --- | --- |
| `roll` | | your turn, `phase === 'roll'`, no open debts. In lock-up this is the try for a double. |
| `payFine` | | your turn, `phase === 'roll'`, you are in lock-up (`inJail`), cash >= `theme.jailFine`. Then roll normally. |
| `useCard` | | same as `payFine`, needs `cards.length > 0`. |
| `buy` | | your turn, `phase === 'buy'` (square = `game.pendingBuy`), enough cash. |
| `decline` | | your turn, `phase === 'buy'`. Starts an auction (if `settings.auctions`) or just passes. |
| `bid` | `amount` | `phase === 'auction'`, you are in `auction.active`, `amount > auction.high`, `amount <= your cash`. |
| `auctionPass` | | `phase === 'auction'`, you are active and not the top bidder. |
| `endTurn` | | your turn, `phase === 'end'`, no open debts. |
| `build` | `square` | any time except during an auction. Full set, none mortgaged, build evenly, bank stock, cash. |
| `sell` | `square` | sell one building back for half its cost; sell evenly. A hotel needs 4 houses in the bank. |
| `mortgage` | `square` | no buildings anywhere in its set. Pays half the price. |
| `unmortgage` | `square` | pays mortgage value + 10% (rounded up). |
| `payDebt` | | you are `debts[0].from` and cash >= `debts[0].amount`. |
| `bankrupt` | | you have an open debt. Assets go to the creditor (player) or back to the bank (auctioned if auctions on). |
| `proposeTrade` | `to`, `give: {cash, props: [squareIdx], cards: n}`, `get: {same}` | not during an auction; one open offer per sender; no buildings in a traded set. |
| `acceptTrade` / `declineTrade` | `id` | the receiver (`trade.to`). Accept re-checks everything; receiving a mortgaged property costs 10% interest. |
| `cancelTrade` | `id` | the sender. |

Errors never change state: you get `{ t: 'error', message }` with a plain sentence to show the player.

## Server -> client

| `t` | Fields |
| --- | --- |
| `joined` | `code`, `token`, `you` (your member id), `role` ('player' or 'spectator'). Save `{code, token}` in localStorage (lite uses key `folonomy:session`) for `resume`. |
| `room` | Full snapshot, sent to everyone in the room after every change (see below). |
| `error` | `message` |
| `resumeFailed` | Saved session is unknown (server restarted without a snapshot, or room expired). Go back home. |
| `kicked` | The host removed you. |

### `room` snapshot

```
{
  t: 'room', you, code, hostId, serverNow,
  members: [{ id, name, role: 'player'|'spectator', online: bool, bot?: true, standIn?: true /* v0.2 */ }],
  settings: { startingCash, auctions, jackpot, turnTimer },
  chat: [{ seq, from: memberId|null (null = system line), text, kind: 'chat'|'system', at }],
  turnDeadline: ms epoch | null,     // turn timer; compare with serverNow for clock skew
  auctionDeadline: ms epoch | null,  // an auction closes to the top bid at this time (12 s after the last bid)
  autoEndAt: ms epoch | null,        // v0.2.2: the current human's turn ends by itself at this time (show "Turn ends in 3…" + Wait)
  debtDeadline: ms epoch | null,     // v0.2.2: if debts[0].from does nothing until then, the server sells/mortgages for them, then pays or declares bankruptcy
  fx: [ ...events since the previous snapshot, oldest first ],   // for animation only, see below
  game: null | {
    phase: 'roll' | 'buy' | 'auction' | 'end' | 'over',
    turn: index into players, players: [{ id, name, color, token, cash, pos (0..39), inJail, jailTries,
                                           cards: ['pivot'|'funding'] (held get-out cards), bankrupt }],
    props: { [squareIdx]: { owner: playerId|null, houses: 0..5 (5 = hotel), mortgaged } },  // only ownable squares
    bank: { houses, hotels },            // stock left (32 / 12 at the start)
    dice: [a, b] | null, doubles: n, rollAgain: bool,
    pendingBuy: squareIdx | null,        // phase 'buy'
    auction: null | { square, high, bidder: playerId|null, active: [playerId], bidSeq },
    auctionQueue: [squareIdx],           // more auctions after this one (bankruptcy to the bank)
    debts: [{ from, to: playerId|null (bank), amount, reason }],   // debts[0].from must act first
    trades: [{ id, from, to, give: {cash, props, cards}, get: {cash, props, cards} }],
    jackpot: n, settings, winner: playerId|null, endedEarly?: true,
    log: [{ seq, text, kind: 'info'|'turn'|'roll'|'good'|'bad'|'warn'|'card'|'bid'|'trade' }] (last 80),
    decks: { pivot: [cardIdx], funding: [cardIdx] }, seq, fx (the last single event)
  }
}
```

Who must act: if `debts.length` then `debts[0].from`; else if `phase === 'auction'` any `auction.active`
player; else `players[turn]`. `shared/engine.js` exports `whoMustAct(game)` plus `buildProblem`, `sellProblem`,
`mortgageProblem`, `unmortgageProblem` (return a reason string or null: use them to disable buttons and show why),
`rentFor(game, theme, idx, diceTotal)`, `netWorth(game, theme, pid)`, `mortgageValue(sq)`, `unmortgageCost(sq)`.
Engine functions take `(state, theme, ...)`; pass the theme from `/api/theme` or `shared/theme.js`.

### `fx` events (animation hints, each has a `seq` and `kind`)

| kind | fields | Show |
| --- | --- | --- |
| `dice` | `dice: [a,b]`, `pid?` | dice roll (also the extra roll for a "nearest utility" card) |
| `move` | `pid, from, to, steps` | token hop; `steps` < 0 = backwards (card), `steps` 40 = full lap to the same square |
| `money` | `from: pid|null, to: pid|null, amount` | cash change (null = bank) |
| `card` | `deck: 'pivot'|'funding', card: idx, pid, text` | card flip; title is `theme.cards[deck][card].title` |
| `jail` | `pid` | sent to lock-up (token jumps to square 10) |
| `build` | `square, pid` | building appears |
| `bankrupt` | `pid` | |
| `trade` | `a, b` | |
| `win` | `pid` | |

`fx` holds only what happened since the last snapshot; a reconnecting client gets `[]` and should just render the state.

## Theme (`/api/theme`)

`{ id, title, tagline, disclaimer, currency, salary, jailFine, startingCash, decks: {pivot:{name}, funding:{name}},
groups: {[id]: {name, color}}, squares: [40], cards: {pivot: [16], funding: [16]}, tokens: [8], playerColors: [8], rulesText }`

Square types: `start`, `property` (`group, price, rent[6], house`), `station` (`price`), `utility` (`price`),
`tax` (`amount`), `card` (`deck`), `jail` (index 10; visiting or locked up), `gotojail` (index 30), `rest` (index 20).
Cards: `{ title, text, kind, ... }`. Board order: index 0 = start corner, then clockwise (bottom row right to left
in the usual layout). v0.1 on :8787 still has the older placeholder theme with the same schema (no `title` on cards,
no `rulesText`); v0.2 switches to the tech theme.

## Auto end turn (v0.2.2)

Room setting `autoEndTurn` (default on). When a human player's move is fully resolved (`phase === 'end'`: bought or
auctioned, rent/tax paid, card done, no double to roll again, no open debt), the server sets `autoEndAt` = now + 3 s
and then ends the turn itself. During the grace the player may still build, sell, mortgage, unmortgage or trade; the
first such action restarts the 3 s once. `{t:'holdTurn'}` adds 10 s, at most twice. "End turn" still works at any
time. Computers (and stand-ins) end their own turns and never get `autoEndAt`.

## Absent players (v0.2.2)

- The turn clock is on by default (90 s); when it runs out the server rolls, declines (auction) or ends the turn. It restarts after every roll, so a double's second roll gets a full clock.
- Debt clock: 90 s, then the debt is settled automatically (a system chat line says so).
- A human player who has been offline for 45 s while others are online gets a computer stand-in (`standIn: true`, chat line). They take the seat back just by reopening the page (`resume`).
- The host can also `takeOver` (stand-in at once), `removePlayer`, or `reseat` a friend who comes back on a new device.

## Limits (v0.2.2)

- At most 3 open rooms per address (the tunnel's `Cf-Connecting-Ip`). Creating a room from a socket that is alone in its own lobby replaces that lobby. Lobbies with nobody online are deleted after 10 minutes.
- At most 40 sockets per address. Bad frames (invalid UTF-8, over 16 KB) close only that socket.
- Static files: only `/shared/engine.js`, `/shared/theme.js`, `/shared/bot.js` from `shared/`; any path with a segment starting with `.` (after decoding) is refused.

## Host hand-over (v0.2)

If the host has no open tab for 20 seconds, `hostId` moves to another online human player (a chat system line says so).
A refresh within that time keeps the host. Show host-only controls by comparing `room.hostId` with `you` on every snapshot.

## Computer players (v0.2)

Members with `bot: true` are played by the server with a 0.8 to 1.5 s pause per action (faster when no human is
left). They roll, buy, bid, build, raise money, answer trades and never stall a turn. They show `online: true`.
