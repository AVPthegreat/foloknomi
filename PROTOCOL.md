# Folonomy wire protocol (v0.4.4)

The server owns the game. A client only renders snapshots and sends intents; every intent is checked again on the
server. One WebSocket per tab: `ws(s)://<host>/ws` (same host and port as the page). Messages are JSON objects with
a `t` (type) field. Max message size 16 KB; about 10 messages per second per socket (burst 20), more gets an `error`.

Versions: v0.1 was the first live build. v0.2.x adds the items marked **v0.2**; v0.3.0 (branch `next`) adds accounts, see "Accounts (v0.3.0)" at the end.
Nothing from v0.1 was renamed or removed.

## HTTP

| Path | What |
| --- | --- |
| `/` | The frontend, picked once at server start: `STATIC_DIR` env if set; else `client/dist/` **only if** both `client/dist/index.html` and the marker file `client/dist/.folonomy-ready` exist (write the marker as the LAST step of a passing build, so a half-built client is never served); else `lite/`. Unknown paths without an extension fall back to `index.html` (SPA). |
| `/lite/` | **v0.2** The plain fallback client, always available. |
| client routes | **v0.3.1** Any other path that is not `/api/*`, `/ws`, `/assets/*`, `/shared/*` or `/lite/*` and is not an existing file gets the client's `index.html` (200), e.g. `/r/:code`, `/u/:id`, `/leaderboard`, `/rules`, and unknown paths (the app shows its own 404). A missing `/assets/*` file or a missing path ending in a file extension (`.js`, `.css`, `.png`, `.map`, ...) is a real 404. Build the client with absolute asset URLs (Vite `base: '/'`). A plain HTTP request to `/ws` gets 426. |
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
| `settings` | `settings: { startingCash?, auctions?, jackpot?, turnTimer?, autoEndTurn? }` | host, lobby only | Values are clamped: startingCash 500..100000, turnTimer 0 (off) or 15..300 seconds. **v0.2.2:** turnTimer defaults to 90. **v0.4.0:** a new room starts with `theme.startingCash` (₹12,500; **v0.4.1:** ₹15,000 "Recommended · Business classic", options 10,000 / 12,500 / 15,000 / 17,500) and `jackpot: true` (the theme's café pot default); show `theme.startingCashOptions` as the choices. **v0.4.4:** also `autoRaise?`, `testMode?` (see "v0.4.4 settings" at the end). |
| `start` | | host, lobby only | Needs 2..8 players (computers count). |
| `kick` | `id` | host, lobby only | Remove a member (not yourself). |
| `addBot` | `name?` | host, lobby only | **v0.2** Add a computer player (up to 8 players total). Default names: Byte, Kernel, Cache, Pixel, Router, Socket, Lambda. |
| `removeBot` | `id` | host, lobby only | **v0.2** Remove a computer player. |
| `takeOver` | `id` | host, game running | **v0.2** A computer plays for an OFFLINE human (`members[].standIn: true`, `bot: true`). That human gets the seat back automatically on `resume`. |
| `removePlayer` | `id` | host, game running | **v0.2.2** Remove an ABSENT player (offline, or a computer standing in): their assets go back to the bank (auctioned if auctions are on). |
| `reseat` | `player`, `spectator` | host, game running | **v0.2.2** A friend on a new device joins as a spectator; this gives them the absent player's seat. Their sockets get a new `joined` (`you` = the seat's id, `role: 'player'`, a token to save). |
| `endGame` | | host, game running | **v0.2** End now; highest net worth wins (`game.endedEarly = true`). |
| `rematch` | | host, game over | **v0.2** Back to the lobby with the same members and settings. |
| `pickDice` | `dice: [a, b]` (1..6 each) | host, game running, `settings.testMode` on | **v0.4.4** Test mode: sets `game.testPick`; the next `roll` (by anyone) uses these dice once. Every pick is logged to everyone (kind `warn`: "Test mode: host picked 4+3 for the next roll.") and the roll line ends "(test mode: host picked)". Anyone else gets `error` "Only the host can pick the dice." |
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
| `sell` | `square` | sell one building back for half its cost; sell evenly. A hotel needs 4 houses in the bank. **v0.4.4:** allowed during an auction for a player still in `auction.active` (raise money for a bid); the auction clock is not reset (only a bid resets it). |
| `mortgage` | `square` | no buildings anywhere in its set. Pays half the price. **v0.4.4:** allowed during an auction for a player still in `auction.active`; others get "Wait for the auction to finish." Building, unmortgaging, trades and loan repayments still wait. |
| `unmortgage` | `square` | pays mortgage value + 10% (rounded up). |
| `payDebt` | | you are `debts[0].from` and cash >= `debts[0].amount`. |
| `bankrupt` | | you have an open debt. Assets go to the creditor (player) or back to the bank (auctioned if auctions on). |
| `proposeTrade` | `to`, `give: {cash, props: [squareIdx], cards: n}`, `get: {same}` | not during an auction; one open offer per sender; no buildings in a traded set. |
| `acceptTrade` / `declineTrade` | `id` | the receiver (`trade.to`). Accept re-checks everything; receiving a mortgaged property costs 10% interest. |
| `cancelTrade` | `id` | the sender. |
| `takeover` | | v0.4.2 hostile takeover: your turn, `game.takeover.pid` is you and `game.takeover.turnNo === game.turnNo`, no debts, `phase` 'end' or 'roll'; cash >= `takeoverPrice` (1.5x price, to 10). The owner gets the money. |
| `takeLoan` | `amount?` | VC loan (v0.4.3 shape): `amount` 5,000 / 10,000 / 15,000 (default 5,000), `settings.vcLoan` on, any time. Pay back 120%. Allowed while a loan is open as long as the open principal (`loanPrincipal`, what is left / 1.2) plus `amount` stays at or under 15,000; it joins the open loan. |
| `repayLoan` | `amount?` | v0.4.3: pay back any part (`amount`, capped at what is left) or all (no amount) of the VC loan, any time except during an auction, no penalty; needs the cash and no debt of yours. To the bank, never the café pot. |
| `boycott` | `square` | v0.4.3 Fair play (`settings.boycott`, default OFF): once per game (`player.boycott` = the square), join a boycott of a company owned by another player. 2 players on one company = no rent there through `game.boycotts[sq].until` (turnNo; one full round). Checks: `boycottProblem`. |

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
  debtDeadline: ms epoch | null,     // v0.2.2: the debt clock. v0.4.4: when it ends for a HUMAN debtor and settings.autoRaise is off (the default,
                                     // also for restored games) the server only posts a system chat reminder ("Reminder: X must raise ₹Y to pay ₹Z to W...")
                                     // and re-arms the clock; with autoRaise on it sells/mortgages for them, then pays or declares bankruptcy (as before).
                                     // Computers (and a computer standing in) always settle their own debts. Env DEBT_SECONDS (default 90) is the clock length.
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
    log: [{ seq, text, kind: 'info'|'turn'|'roll'|'good'|'bad'|'warn'|'card'|'bid'|'trade'|'order' }] (last 80),
    // v0.4.0: players[] is in TURN order, decided by an opening roll (highest first, ties roll again); each player
    // keeps `seat` (join order, used for colours/tokens and to break net-worth ties). order: [playerId] (same order).
    // The first log line is kind 'order': "Turn order by roll: Asha 11, Bilal 7 then 12, Byte 7 then 4."
    // themeVersion: the theme's version when the game was made; on restart the server closes a saved game whose
    // stamp differs (room back to the lobby, system chat line "This game was on the old board ...").
    decks: { pivot: [cardIdx], funding: [cardIdx] }, seq, fx (the last single event)
    // v0.4.4: testPick: { dice: [a, b] } | null (the host's pick for the next roll, test mode only);
    // pickedRoll: { rollNo, dice } | null (set when the roll numbered rollNo used a pick; show "Host picked 4+3")
  }
}
```

Who must act: if `debts.length` then `debts[0].from`; else if `phase === 'auction'` any `auction.active`
player; else `players[turn]`. `shared/engine.js` exports `whoMustAct(game)` plus `buildProblem`, `sellProblem`,
`mortgageProblem`, `unmortgageProblem` (return a reason string or null: use them to disable buttons and show why),
`rentFor(game, theme, idx, diceTotal)`, `netWorth(game, theme, pid)`, `mortgageValue(sq)`, `unmortgageCost(sq)`.
**v0.4.0 (3-of-a-colour):** `ownsSet(game, theme, pid, group)` is true once the player owns `setNeed(theme, group)`
companies of that colour (`theme.setThreshold`, 3). `ownedInGroup(game, theme, pid, group)` = that player's squares of the
colour (build and sell evenly across these). `buildableGroups(game, theme, pid)` = `[{group, need, squares, mortgaged}]`
for every colour where the player holds a set (building is open when `mortgaged` is false). `defaultSettings(theme)`.
Engine functions take `(state, theme, ...)`; pass the theme from `/api/theme` or `shared/theme.js`.

### `fx` events (animation hints, each has a `seq` and `kind`)

| kind | fields | Show |
| --- | --- | --- |
| `dice` | `dice: [a,b]`, `pid?` | dice roll (also the extra roll for a "nearest utility" card) |
| `move` | `pid, from, to, steps` | token hop; `steps` < 0 = backwards (card), `steps` 40 = full lap to the same square |
| `money` | `from: pid|null, to: pid|null, amount` | cash change (null = bank) |
| `card` | `deck: 'pivot'|'funding', card: idx|null, pid, text, title?, roll?, dice?` | card flip. v0.4.2 roll tables: `card` is null, `title`/`text` are the row, `roll` (2..12) the total that picked it, `dice` the two fresh dice when the player arrived without a roll (null otherwise) |
| `mood` | `mood: 'bull'|'bear'|'winter', title, text` | v0.4.2 market mood starts (also `game.mood`) |
| `bonus` | `bonus: 'bounty'|'unicorn', pid, amount` | v0.4.2 snake eyes (every other player pays) / double 6 (bank pays) |
| `ipo` | `pid, group` | v0.4.2 first to own 3 of a colour |
| `takeover` | `pid, from, square, amount` | v0.4.2 hostile takeover done |
| `jail` | `pid` | sent to lock-up (token jumps to square 10) |
| `build` | `square, pid` | building appears |
| `bankrupt` | `pid` | |
| `trade` | `a, b` | |
| `win` | `pid` | |

`fx` holds only what happened since the last snapshot; a reconnecting client gets `[]` and should just render the state.

## Theme (`/api/theme`)

`{ id, title, tagline, disclaimer, currency, salary, jailFine, startingCash, decks: {pivot:{name}, funding:{name}},
groups: {[id]: {name, color}}, squares: [40], cards: {pivot: [16], funding: [16]}, tokens: [8], playerColors: [8], rulesText }`

**v0.4.0 adds:** `version` (4), `jailFeeName` ("hotfix fee"), `startingCashOptions: [{value, label, recommended?}]`,
`boardValue`, `setThreshold` (3), `stationRent` ([250, 500, 1000, 2000]), `utilityMult` ([40, 100]), `cafePot` (true),
`rulesPanel: [{id, title, text}]` in order launch, cafe, server_room, outage, pivot, funding, tax, colours.
Groups are now `red`, `blue`, `green`, `yellow` (+ `station`, `utility`). Company squares may carry `logo` when the
logo key differs from the name (none do today). New card kind `payPercent` (`percent`: pay that % of your cash,
to the nearest 10).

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

## Accounts (v0.3.0)

Sign in with Google, game history, profiles and a leaderboard. Everything here is **additive**: with no
`GOOGLE_CLIENT_ID` the server behaves exactly as v0.2.x (guest play), and the REST endpoints still answer (accounts
off, history of finished games still recorded with guest seats).

### Server switches (env)

| Env | Effect |
| --- | --- |
| `GOOGLE_CLIENT_ID` | The OAuth **web** client id (public, not a secret). Set = accounts on. There is **no client secret**: the server verifies Google's ID token itself. The page's origin must be listed under "Authorized JavaScript origins" for this client id in Google Cloud. |
| `ALLOW_GUESTS=1` | With accounts on, people who are not signed in may still take seats (today's guest play, for tunnel links that are not registered with Google). Without it, a seat needs a signed-in account; watching never does. |
| `STATE_DIR` | The database is `$STATE_DIR/folonomy.db` (SQLite via Node's built-in `node:sqlite`, WAL files next to it). Without `STATE_DIR` the database lives in memory and is lost on restart. `DB_PATH` overrides the file. |
| `COOKIE_SECURE=0` | Leave `Secure` off the session cookie. Only for plain-http LAN play; the default (Secure) is right behind https. |
| `FOLONOMY_TEST_JWKS_URL` | Tests only: a fake Google key set. Honoured only for `http://127.0.0.1` or `http://localhost` URLs. |

### Signing in (browser)

1. `GET /api/auth/config` (or `GET /api/me`) -> `googleClientId`. If `accounts` is false, hide sign-in entirely.
2. Load `https://accounts.google.com/gsi/client` and use the **ID-token** flow: `google.accounts.id.initialize({ client_id, callback })`
   then `google.accounts.id.renderButton(el, {...})` (and optionally `prompt()` for One Tap). No OAuth popup with scopes, no access token.
3. In the callback: `POST /api/auth/google` with JSON `{ "credential": response.credential }`.
4. On 200 the server has set the session cookie (httpOnly, the page cannot read it). **Close and reopen the WebSocket** so the
   new socket carries the cookie, then `resume` (same device) or `join` (any device) as usual.
5. Sign out: `POST /api/auth/logout`, then reopen the WebSocket. Also call `google.accounts.id.disableAutoSelect()`.

The lite client (`/lite/`) does all of this (`lite/app.js`, `loadAccount` / `onCredential` / `signOut`): a working reference.

The CSP on HTML pages allows `https://accounts.google.com/gsi/client` (script), `https://accounts.google.com/gsi/`
(frame, style, connect) and `https://*.googleusercontent.com` (avatar images). `Referrer-Policy` is
`strict-origin-when-cross-origin` (Google's button needs the origin; paths never leave the site).

### REST endpoints

All JSON, `cache-control: no-store`. Errors: `{ "error": "<plain sentence to show>" }` with the status below.
State-changing calls (POST, PATCH) must send `content-type: application/json`; a request whose `Origin` names a
different host is refused (403). Bodies over 8 KB get 413. Times are ms since the epoch.

| Method + path | Body | 200 reply | Other replies |
| --- | --- | --- | --- |
| `GET /api/auth/config` | | `{ accounts: bool, guests: bool, googleClientId: string\|null }` | |
| `POST /api/auth/google` | `{ credential }` (the ID token, <= 4096 chars) | `{ user: Me }` and `Set-Cookie: folonomy_session=...; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000` (30 days) | 400 missing/oversized credential; 401 token refused (wrong audience or issuer, expired, bad signature, email not verified...); 404 accounts are off; 415 not JSON; 429 too many tries (20 per 10 min per address); 503 Google's keys could not be fetched |
| `POST /api/auth/logout` | `{}` | `{ ok: true }`, deletes the session and clears the cookie | 415, 403 |
| `GET /api/me` | | `{ user: Me\|null, rooms: [{ code, role: 'player'\|'spectator', started: bool, over: bool }], accounts, guests, googleClientId }` (`rooms`: open rooms where this account has a seat, so a new phone can rejoin without typing the code) | |
| `PATCH /api/me` | `{ display_name }` (`displayName` also accepted) | `{ user: Me }` | 400 empty, too long or bad characters; 401 not signed in; 409 the name is taken; 429 (20 per 10 min) |
| `GET /api/profile/:id` | | `Profile` | 401 not signed in (**v0.3.1**, accounts on only); 404 no such player |
| `GET /api/leaderboard` | | `{ wins: [Row], winRate: [Row], bestNetWorth: [Row] }`, top 20 each | 401 not signed in (**v0.3.1**, accounts on only) |
| any other `/api/...` | | | 404 `{ error: 'Not found.' }` (**v0.3.1**; `/api/theme` is unchanged) |

```
Me      = { id, displayName, name /* Google name */, picture: url|null, email, createdAt }   // only ever sent to its owner
Public  = { id, displayName, picture: url|null }
Profile = { user: Public & { memberSince },
            stats: { games, wins, winRate /* 0..1, 0 with no games */, bestNetWorth, currentStreak },
            recent: [{ gameId, roomCode, endedAt, endedEarly: bool, seats /* players in that game */, place /* 1 = won */,
                       netWorth /* final, 0 if bankrupt */, bankrupt: bool, won: bool }] }   // newest first, at most 20
Row     = Public & { games, wins, winRate, bestNetWorth }
```

- `currentStreak`: wins in a row counting back from the player's latest finished game (0 if that one was not a win).
- `wins` list: players with at least one win, ties broken by win rate. `winRate` list: only players with at least 3 finished
  games. `bestNetWorth`: the best final net worth in any game. Only signed-in seats count (guests and computers have no account).
- Display names: 1 to 24 characters after cleaning (control characters and `< >` removed, spaces collapsed, trimmed);
  letters (any script), digits, spaces and `. _ - '` only; unique ignoring case. First sign-in uses the Google name
  (a number is added if taken; "Player" if there is none). **v0.3.1:** changing it also renames the account's seat in
  every LOBBY it is in (a system chat line says so; skipped in a room where someone else already uses that name). A game
  that is running or finished keeps the names it started with.
- **v0.3.1:** with accounts on, profiles and the leaderboard are members only (a private friends game): send them only
  to a signed-in page, show a sign-in prompt on 401.
- Email addresses never appear in other people's views, in game data, or in logs.

### WebSocket and accounts

- The server reads the session cookie when the WebSocket opens (only when the socket's `Origin` is this site) and
  re-checks the session at every `create`/`join`. After signing in or out, reconnect the socket.
- `create` and `join` (as a player): when accounts are on and `ALLOW_GUESTS` is not set, a socket without a signed-in
  account gets `{ t: 'error', code: 'signin', message }`. For a signed-in account the seat name is its `displayName`
  (the `name` field is ignored).
- **Rejoin by account, from any device:** a signed-in `join` to a room where this account already has a member
  (player or spectator) attaches this socket to that member (`joined` with the same `you` and the member's `token`),
  even after the game started. A computer standing in for that seat steps aside. If the account is a spectator in a
  lobby and asks to play (`spectator` not set), it becomes a player when there is room. This replaces the host's
  `reseat` for signed-in friends.
- Watching (`join` with `spectator: true`) needs no account: anonymous watchers send `name`; signed-in watchers use their `displayName`.
- `resume` with a token still works (same device). It is refused (`resumeFailed`) if the seat belongs to an account and a
  different account is signed in on this socket. A seat taken as a guest becomes the account's when that device resumes it
  signed in (unless the account already has a member in that room).
- `reseat` (host) refuses to give a seat that belongs to one account to a spectator signed in as another.
- Computers are unchanged.
- Additions to messages: `joined.userId` (string|null); `room.members[].userId` (string|null) and `room.members[].picture`
  (url, signed-in members only); `room.gameId` (string|null, id of the game in progress or just finished, matches
  `Profile.recent[].gameId`); `error.code` (optional: `'signin'`, `'nameTaken'`); `game.players[].outNo` (order of
  going bankrupt: 1 = first out; absent while still in).

### Game history

When `game.phase` becomes `'over'` (a last player standing, the host's `endGame`, or everyone out) the server records
the game once (`games` + `game_players`; a restart or a repeated snapshot never records it twice). Places: 1 = the
winner, then the players still in by net worth, then the bankrupt players, last out first. A computer seat has no
user; a guest seat has no user; a seat a computer was standing in for counts for its human.

## Resign, pause and save, end-game vote (v0.3.2)

### Resign
- `{ t: 'act', action: { type: 'resign' } }`: any player still in the game, at any time (your turn or not, during an
  auction or a debt). Ask "Resign? You will be out of the game." first. The log says "X resigned.".
- If you owe a PLAYER right now (`debts` has `from: you, to: <player>`), that player takes everything (cash, properties,
  get-out cards, the 10% rule on mortgaged property), exactly like a bankruptcy to a player. Otherwise everything goes
  to the bank: buildings back to the bank, properties auctioned one by one if auctions are on (else unowned).
- If it was your turn, the turn moves on (after a running auction). If one player is left, they win (`phase: 'over'`).

### Pause and save
| `t` | Fields | Who | Notes |
| --- | --- | --- | --- |
| `pauseGame` | | host, game running | Freezes every clock (turn timer, auto end turn, debt clock, auction clock) and computer moves. Confirms an open pause request. |
| `pauseRequest` | | a human player in the game | Asks the host to pause (system chat line; `room.pauseRequest`). One open request at a time; it lapses after 2 minutes. |
| `pauseDismiss` | | host | Turns down the open pause request. |
| `resumeGame` | | host, game paused | Clocks restart with their FULL time (a fresh turn clock, debt clock or auction clock). |

- Snapshot: `room.paused: null | { at, by }` (by = member id) and `room.pauseRequest: null | { by, at }`. While paused all
  deadlines (`turnDeadline`, `auctionDeadline`, `debtDeadline`, `autoEndAt`) are null.
- While paused, `act`, `holdTurn` and `endVote` are refused ("The game is paused. The host can resume it.").
  Chat, `resumeGame`, the host's `endGame`, `reseat` and rejoining still work.
- **Saved games:** a room whose game has started (running or paused) is kept for **14 days** after its last activity
  (any message in the room), also across server restarts. Finished games are kept 6 hours; lobbies with nobody online
  still go after 10 minutes.
- **Nobody here, nothing moves:** when no human is connected to a running game, its clocks stop (no automatic rolls or
  debt settling while everyone is away) and start again, with full time, when someone reconnects. Computers still
  finish their own moves.
- `GET /api/me` `rooms[]` entries now also carry `paused: bool`, `players: [names in seat order]`, `lastActivity: ms`,
  so Home can list "Your saved games" (`started && !over`, newest `lastActivity` first). Rejoin with `join { code }`.

### End-game vote
| `t` | Fields | Who | Notes |
| --- | --- | --- | --- |
| `endVote` | `vote: 'propose'` | a human player still in the game | Starts a vote (the proposer counts as yes). One vote at a time; a player who just had a vote fail waits 30 s before proposing again. |
| `endVote` | `vote: 'yes' \| 'no'` | a human player still in the game | Answer the open vote. |

- Snapshot: `room.endVote: null | { by, deadline, yes: [memberId], need: [memberId] }`. `need` = the human players
  still in the game who are connected when it starts; computers (and stand-ins) count as yes. Someone in `need` who
  disconnects no longer blocks it.
- All of `need` say yes -> the game ends now, richest net worth wins (`game.endedEarly = true`, `game.endedBy = 'vote'`;
  the host's `endGame` sets `endedBy: 'host'`; recorded in the history either way). Any no, or 60 s without everyone answering -> cancelled (a system chat line says why). Pausing cancels it.
- The host's direct `endGame` stays.

### Building shortage
The 32 houses / 12 hotels limit stays. `buildProblem` (and the refusal) now say: "The bank has no offices left (all 32
are on the board). Wait until someone sells or upgrades to an HQ." and, for hotels, "The bank has no HQs left (all 12
are on the board). Wait until someone sells one." The stock is in every snapshot as `game.bank: { houses, hotels }`.

## Characters (v0.4 design, 1 Jan 2027)

Members carry `avatar`, an id from `shared/avatars.js` (12 characters). `create` and `join` may send `avatar?`; `{ t: 'avatar', id }`
changes it (players only, lobby or game). Each seat has a different one: a taken or unknown id is refused with an `error`.
Computers get one too. Saved with the room; rooms saved before characters get one on load. Display only: no rule reads it.

## v0.4.2 house rules, roll tables, restore (1 Jan 2027)

Settings (room `settings` and `game.settings`, booleans, all default ON; the host sends them with `settings` like any other; `HOUSE_RULES` in shared/engine.js has title + one line for each):
`dividendDay` (passing or landing on Launch Day: each unmortgaged company pays its owner 2% of its price, to 10), `doubleSalary` (landing exactly on Launch Day by a dice roll: double salary; card moves pay normal salary),
`bugBounty` (turn roll 1+1: every other player pays 500, debts allowed), `unicorn` (6+6: 1,500 from the bank), `takeover` (see the action), `marketMood` (every 5 full rounds the next round gets Bull run x2 rents, Bear market x0.5 rents (to 10), or Funding winter: no salary; dividends still pay),
`vcLoan` (see the action; loan repayments never go into the café pot; an open loan's 6,000 counts against net worth), `ipo` (first to own 3 companies of a colour: 1,000 from every other player, once per colour per game).
A missing key (older snapshot) means ON.

New game fields: `round` (full rounds, starts 1), `mood` (`{kind, title, text, round}` or null: show the banner while set), `ipo` (`{colour: pid}`), `takeover` (`{pid, square, price, turnNo}` or null: the open offer; cleared on roll and at the next turn),
`takeoverTurn`, `tableRoll` (`{deck, pid, total, dice, title, text, seq}`: the last Pivot / Funding Round row; the client shows it in the centre while `seq` is after the last 'turn' log line). Players: `loan` (`{amount, repay, turnNo}` or null). New log kind: `mood`.

Roll tables: `theme.rollTables.pivot` / `.funding` = 11 rows `{roll: 2..12, title, text, kind, ...}` (same kinds as cards). Landing by a roll, that total picks the row; arriving without a roll (moved by a card/row) the engine rolls two dice for it and logs "with a fresh roll of a and b (n)".
The old `theme.cards` and `game.decks` stay (unused with tables) so older snapshots keep their shape. A Hotfix row gives a keep card as before.

Restore: `theme.version` stays 4 and the board is unchanged, so v0.4.0/v0.4.1 saves are NOT closed; `migrateGame(game, theme)` (shared/engine.js) runs on every restored game: settings default ON, `loan: null`, `round` from `turnNo`, `ipo` marks colours someone already holds 3 of (no payment), the other fields null.
Server: a human offered a takeover gets `TAKEOVER_GRACE_MS` (default 12 s) before auto end turn; `takeover` and `takeLoan` count as manage actions for the auto-end reset.
Computers: take over when they keep 1.5x their reserve; take a VC loan only when in debt with nothing loose to mortgage and a set to keep; after 1,500 turns (a stalemate) the poorest computer resigns at the end of its turn.
Client: lobby "Startup rules" switches; Pivot / Funding squares open the full 2..12 table in the rules popup; market mood banner and the applied row in the board centre; VC loan and Take over buttons in the actions panel; the café pot as a live badge on the café square and in its popup;
mortgage rows, the Raise-money dialog and the company card say "You get X now · to lift the mortgage later you pay Y" (Y = the engine's `unmortgageCost`); official logo files (client/src/logos/official, drawn marks as fallback).

## v0.4.3 Fair play, bankruptcy hand-over, VC loan, RULES sheet (1 Jan 2027)

Settings (room `settings` and `game.settings`, booleans; `FAIR_RULES` in shared/engine.js has key, default, title, one line; lobby group "Fair play"):
`cci` (ON: one rent above 5,000 pays 20% of it, to 10, into the café pot, or the bank if the pot is off; the owner gets the rest; two charges, so a short payer owes two debts: `rent` to the owner, `cci` to the bank/pot),
`underdog` (ON: the poorest player still in, by `netWorth`, gets half a salary extra at Launch Day = 1.5x; ties: all tied; nobody while everyone is level; no salary in a Funding winter means no bonus),
`wealthTax` (ON: the richest player pays 5% of their net worth, to 10, when passing or landing on Launch Day, into the pot if on, else the bank; ranks are taken as they arrive, before any money moves),
`rentCap` (OFF: no single rent above 8,000; applied in `rentFor` after the market mood), `boycott` (OFF: see the action), `keepMortgages` (ON: a bankruptcy to a player charges the receiver nothing for mortgaged companies; OFF = the classic 10% of each at once).
A missing key (older snapshot) means the rule's default (`ruleOn`). The 8 startup rules (`RULE_KEYS`) are unchanged; `ALL_RULE_KEYS` = both lists.

New game fields: `boycotts` (`{square: {by: [pid], until: turnNo|null}}`), `cci` (`{seq, turnNo, pid, owner, square, rent, cut, toPot}`: the last CCI cut; the centre shows it during that turn), `handover` (the last bankruptcy to a player:
`{seq, turnNo, from, fromName, to, toName, cash, squares: [idx], mortgaged: [{square, interest, lift}], keep, interest, interestPaid}`). Players: `boycott` (square or null), `loan` (`{amount, repay, left, instalment, turnNo}` or null).
New log kind `cci`; new fx kinds `cci` (`pid, owner, square, rent, cut, toPot`) and `boycott` (`square, by, owner`).

VC loan: 120% back; at each Launch Day the minimum instalment `loan.instalment` = 25% of the total to repay (`loan.repay`, to 10) or what is left is charged (debts allowed); `repayLoan` pays more any time. Net worth counts `loan.left`.
Computers: take a 5,000 loan only in debt with a set to keep (as before), repay early once 3x their reserve is left, join a boycott already called on the leader (or call one on the leader's dearest rent) when the rule is on.

Client: the receiver of a bankruptcy gets a card "You got N companies from X (M mortgaged)" with per company "Lift now for Rs B" (only when affordable) and "Keep mortgaged" (the classic text when `keep` is false);
everyone else a one-line summary in the board centre; the CCI note in the centre; boycotted companies carry a "Boycott" badge and a Boycott / Join button in their popup; a round RULES button (bottom right, laptop and phone)
and "How to play" open one searchable sheet: this room's settings, Fair play and Startup rules with ON/OFF, the game rules (theme `rulesText` by heading), the squares, both roll tables; the money panel shows
"VC loan: Rs X left, at least Rs Y per round" with Repay now; the VC loan button opens a dialog (borrow 5,000 / 10,000 / 15,000, repay any amount). Phone: the market-mood banner no longer runs under the tokens of the top row.

Restore: `theme.version` stays 4, board unchanged; `migrateGame` adds the Fair play defaults (cci/underdog/wealthTax/keepMortgages ON, rentCap/boycott OFF), `boycotts: {}`, `cci`/`handover` null, `player.boycott` null, and turns an open v0.4.2 loan
`{amount, repay, turnNo}` into `{..., left: repay, instalment: 25% of repay}` (nothing of it had been paid: it was due at once).

## v0.4.4 settings

| Key | Default | What |
| --- | --- | --- |
| `autoRaise` | `false` (also for games restored from v0.4.3) | "Auto-raise money when the debt clock ends". Off: the debt clock only reminds a human debtor. On: the v0.2.2 behaviour (the server sells and mortgages for them). Lobby: "More rules". |
| `testMode` | `false` | "Test mode" (open to all players): the host may send `pickDice`; the board shows a TEST badge; a finished test-mode game is never written to the history or the leaderboard (the server logs "test-mode game not recorded"). Lobby: "More rules", plus a visible note while on. |
| `ipo` | `false`, forced `false` on restore | The IPO rule is out of play (the founder, 1 Jan): not in `HOUSE_RULES` (so not in the lobby or the rules sheet; it lives in `HIDDEN_RULES`), off for new rooms and forced off for restored games and lobbies. The engine code path is kept. |

`ROOM_SWITCHES` (shared/engine.js) lists the two lobby switches with their text. `cleanSettings` takes both as booleans.

## v0.4.5 loans and the bank (1 Jan 2027)
Settings (host, lobby, group "Loans and bank"; ON for new rooms): `vcCap`, `interestOnly`, `playerLoans`, `limitedBank`. A restored game without
these keys gets `vcCap` / `interestOnly` ON and `playerLoans` / `limitedBank` OFF (migrateGame), so it plays on as before. Engine exports `MONEY_RULES`.

All through `{ t: 'act', action }` (errors never change state):

| `type` | Fields | When |
|---|---|---|
| `takeLoan` | `amount` | as v0.4.3, plus: with `vcCap` the open principal + `amount` must stay at or under `vcCapOf()` = 30% of net worth to the thousand (at least 5,000 while net worth is 5,000+, at most 15,000); with a limited bank the reserve must stay at or above its safety level. |
| `loanInterestOnly` | `on` | `interestOnly` on and a VC loan open: at the next Launch Day pay only `vcInterestOf()` (the instalment x 20/120, to 10); `loan.left` stays. One-shot (`loan.io`), at most 2 in a row (`loan.ioRun`); a normal instalment resets the run. |
| `loanAsk` | `amount`, `rounds`, `collaterals?` (v0.4.7; the v0.4.5 `collateral?` still accepted) | `playerLoans` on; 500..20,000 in steps of 100, 1..4 rounds; one open request per player, 3 per table; at most 2 player loans owed; after a request closed without a deal wait a full round (unless in debt); net worth above 0; each pledge: own company, not mortgaged, not pledged, no offices on its colour, none twice. |
| `loanCancel` | `ask` | the borrower |
| `loanOffer` | `ask`, `rate`, `amount?` | another player: rate 0..30 (flat %), amount 500..ask (default the ask), cash covers it now, no debt, no loan owed to the borrower (no loops), at most 3 loans out. A second call is a revision (`rev` +1, at most 3). |
| `loanPass` | `ask` | another player: Not lending |
| `loanWithdraw` / `loanDecline` | `offer` | the lender / the borrower |
| `loanCounter` | `offer`, `rate` | the borrower, rate below the offer's, at most 2 counters per offer, one waiting at a time |
| `loanCounterAnswer` | `offer`, `accept` | the lender; `accept: true` signs at the counter rate |
| `loanAccept` | `offer`, `rev?` | the borrower; `rev` must match (else "The offer changed. Check the new terms."). Signing re-checks everything (`signProblem`), incl. all balances after signing <= net worth before. |
| `loanRepay` | `loan`, `amount?` | the borrower, any time except during an auction, no debt; pays the overdue first |
| `buyBond` | `amount` | limited bank with a bond sale open: steps of 1,000, up to `bank.sale.left`, cash, no debt, not in an auction |
| `proposeTrade` | sides may add `settle: [{ loan, amount }]` | only on the lender's side, for a loan between the two, amount <= balance; accepting lowers the balance (0 closes the loan, frees the pledge). A pledged company can only be traded to its lender. |
| `loanLastCall` / `loanExpire` | `ask` | `__system__` only (the server's loan clock) |

Terms (`ploanTerms`): interest = amount x rate / 100 to 10; total = amount + interest; instalment = total / rounds rounded up to 10.
At the borrower's Launch Day (after salary, the VC instalment): the overdue first (unpaid again = default), then the instalment, each only if cash covers it
in full (no debt). A miss: 10% late fee added, `overdue` set, record `late` +1. Default: a pledged company goes to the lender (the borrower's offices on that colour
back to the bank at half price first), else the balance becomes a debt `{from, to: lender, reason: 'loan'}`. Rent offset: rent the lender owes the borrower first
pays that borrower's loans from this lender (overdue first); the rest is charged in cash. Going out: pledges go to their lenders, unsecured loans owed are lost,
loans given pass to the player who takes the estate (cancelled if that is the borrower or the bank). Net worth: + balances owed to you (borrower still in)
- balances you owe + IOUs and bonds held.

Limited bank: `game.bank` gains `reserve, start, safety, ious: [{id, to, amount, reason}], bonds: [{id, holder, principal, rate, rounds, accrued, accruals}],
brokeSince, sale: {left, rate, rounds, opened} | null`. Start = max(7.5 x salary, 2.5 x salary x players) (15,000 / 20,000 / 30,000 for 2 / 4 / 6 on the 2,000
board); safety 25% of it. The bank pays salaries, dividends, card and unicorn winnings and VC loans from the reserve; short = cash it has + an IOU (log kind 'bank',
fx `{kind:'bank', what:'iou'}`), and a bond sale opens (IOUs + safety, steps of 1,000, 8% a round, up to 4 rounds of interest accrued at the holder's Launch Days).
Mortgages, office sales and bankruptcy buy-backs are always paid (the reserve may go below zero). Money in: reserve back to zero, then IOUs oldest first, then
(above safety) bonds, interest first. While broke or owing IOUs, taxes and fees go to the bank, not the café pot. Absent `reserve` = unlimited (as before).
Invariant (tested over computer games): sum of cash + café pot + reserve never changes.

Server: loan clock per request, `LOAN_SECONDS` (90) with a last call `LOAN_LASTCALL_SECONDS` (15) before the end; paused or frozen = held, then at least
`LOAN_RESUME_SECONDS` (30). Snapshot adds `loanDeadlines: { [askId]: ms }` (compare with `serverNow`). New state: `game.loans`, `game.loanAsks`
(`{id, from, amount, rounds, collaterals, openedTurn, answered, lastCall}`), `game.loanOffers` (`{id, ask, lender, borrower, amount, rounds, rate, rev, revs,
counters, counter, collaterals}`), `players[].credit {onTime, late, defaults}`, `askTurn`, `lastAskTurn`. The engine also closes a request after a full round without the server.
Loan actions count as manage actions (one auto-end reset). Log kind 'loan'; fx `{kind:'loan', what:'request'|'offer'|'counter'|'signed'|'offset'|'missed'|'default'|'seized'|'repaid'|'settled'}`.

## v0.4.6 invest in companies (2 Jan 2027)
Setting (host, lobby, group "Investing"; ON for new rooms): `invest`. A restored game without the key gets `invest: false` (migrateGame); switching it on
in a saved game is a release step (set `game.settings.invest = true` in the state file). Engine exports `INVEST_RULES`, `INVEST_KEYS`. The old `ipo` stays off.

| `type` | Fields | When |
|---|---|---|
| `invest` | `square` | your own turn, not in an auction, no open debts; a company (`type: 'property'`) owned by ANOTHER player with at least 1 office or an HQ, not mortgaged; you hold fewer than 2 shares in it; cash covers `sharePrice()` = 10% of `companyValue()` (price + houses x office cost) to the nearest 10. The price goes to the owner at once (log kind 'invest', fx `{kind:'invest', pid, owner, square, amount, n}`). |
| `sellShare` | `square`, `share?` | your own turn (or while you owe a debt), not in an auction: one share back to the bank for `floor(price paid / 2)` (the last one bought, or `share` id). Limited bank: paid from the reserve; refused while the bank is broke or its reserve is short. |

State: `game.shares: [{ id, holder, square, price, turnNo }]` (one entry per share), `game.shareSeq`.
Dividends: on every rent for a company with shares, after boycott, market mood, the rent cap and CCI, each holder (not the current owner, still in) gets
`dividendPerShare(rent the owner gets)` x shares: 2% rounded down to 10, at least 10 from a rent of 500 (0 below 500). The payer pays it to the holder
directly and the owner the rest (same money as "out of the owner's rent"; a short payer owes it as a debt `{to: holder, reason: 'dividend'}`; a holder who
lands simply pays less). Log "Dividend: X gets Rs N from the rent on <company> (1 share)." (kind 'dividend'), fx `{kind:'dividend', pid, square, amount, n}`.
Shares pay only while the company has an owner, at least 1 office or an HQ and no mortgage (kept while paused). Owner changes (trade, takeover, bankruptcy)
leave shares in place; they pay from the new owner. A bankrupt holder's shares pass to the player who takes the estate, or vanish (bank). Net worth:
+ `sharesWorth()` = half of what each share cost. Money invariant unchanged (a buy moves cash between players; a sale comes out of the reserve).
Both actions count as manage actions (one auto-end reset). Computers: at most one share a turn, only from spare cash (cash above 3x their reserve and dues,
the price at most a third of it), best dividend per rupee at the current rent, never into a player worth more than 1.6x them + 5,000; in debt they sell
shares after mortgaging loose companies and before selling offices.

## v0.4.7 several pledges on one loan request (2 Jan 2027)
Requests, offers and loans carry `collaterals: number[]` (square indexes, board order from the client; `[]` = no pledge) instead of the v0.4.5/v0.4.6
`collateral: number | null`. `loanAsk` takes `collaterals` (the old `collateral` still works and becomes a one-item list). Each pledge must pass
`pledgeProblem` (own it, not mortgaged, not pledged to an open loan, no offices on its colour) and none may repeat ("Pledge each company once.");
with more than one, a refusal names the company ("Zomato: It is already pledged."). No cap on how many. An offer copies the request's list; signing
re-checks each pledge ("The pledge of Wipro no longer works: A mortgaged company cannot be pledged."). `pledgedTo(s, idx)` looks in every loan's list.
Default: every pledged company the borrower still owns goes to the lender (offices on each one's colour back to the bank at half price first), the loan
closes, one log line names them all ("... defaulted: the pledged Wipro, Zomato go to Bilal and the loan is closed."); with none still owned the balance
becomes a debt as before. fx `seized` adds `squares: [..]` (`square` = the first). Going out: each lender takes every pledged company still owned, one
line per loan ("Bilal takes the pledged Wipro, Zomato from Asha."). Restore: `migrateGame` turns each `collateral` into `collaterals` and drops the old
field; every reader goes through `pledgesOf(x)`, which also reads the old field. Engine exports `pledgesOf`, `pledgeNames`, `pledgesProblem`, `pledgeInput`.
Rollback to v0.4.6: the old server reads only `collateral`, so pledges on requests and loans made under v0.4.7 would stop counting (loans become unsecured).
