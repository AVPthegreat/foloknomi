// Folonomy first playable client (plain JS). The server decides everything; this only renders and sends intents.
import THEME from '/shared/theme.js';
import { buildProblem, sellProblem, mortgageProblem, unmortgageProblem, rentFor, mortgageValue, unmortgageCost, netWorth } from '/shared/engine.js';

const $app = document.getElementById('app');
const money = (n) => `${THEME.currency}${Number(n).toLocaleString('en-IN')}`;
// Starting cash choices come from the theme (v0.4.1: Rs 15,000 recommended); a saved odd value still shows.
const cashOptions = (current) => {
  const opts = (THEME.startingCashOptions || [1000, 1500, 2000, 2500, 3000].map((value) => ({ value }))).slice();
  if (Number.isFinite(current) && !opts.some((o) => o.value === current)) opts.push({ value: current });
  return opts.sort((a, b) => a.value - b.value);
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let ws = null;
let room = null;
let you = null;
let toast = '';
let toastTimer = null;
let selected = null; // selected square index
let ui = { tab: 'log', trade: null, bid: '' };
// Accounts (v0.3.0): filled from /api/me. Sign-in uses Google's ID-token button; the cookie is httpOnly.
let acct = { accounts: false, guests: true, user: null, rooms: [], googleClientId: null };
let gisReady = false;
const $acct = document.getElementById('acct');

async function loadAccount() {
  try {
    const r = await fetch('/api/me', { credentials: 'same-origin' });
    if (r.ok) acct = await r.json();
  } catch { /* offline: keep the last state */ }
  if (acct.accounts && !acct.user) loadGis();
  renderAccount();
  render();
}
function loadGis() {
  if (gisReady || document.getElementById('gis')) { if (gisReady) renderAccount(); return; }
  const sc = document.createElement('script');
  sc.id = 'gis';
  sc.src = 'https://accounts.google.com/gsi/client';
  sc.async = true;
  sc.onload = () => {
    if (!window.google?.accounts?.id) { showToast('Google sign-in could not load. Try again later.'); return; }
    window.google.accounts.id.initialize({ client_id: acct.googleClientId, callback: onCredential, auto_select: false, cancel_on_tap_outside: true });
    gisReady = true;
    renderAccount();
  };
  sc.onerror = () => showToast('Google sign-in could not load. Check your connection.');
  document.head.appendChild(sc);
}
async function onCredential(resp) {
  const r = await fetch('/api/auth/google', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: resp.credential }) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) { showToast(body.error || 'Sign-in failed. Try again.'); return; }
  await loadAccount();
  reconnect(); // the new socket carries the session cookie
  showToast(`Signed in as ${body.user.displayName}.`);
}
async function signOut() {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
  try { window.google?.accounts.id.disableAutoSelect(); } catch { /* not loaded */ }
  await loadAccount();
  reconnect();
}
function reconnect() { if (ws) { ws.onclose = null; ws.close(); } connect(); }
function renderAccount() {
  if (!acct.accounts || room) { $acct.hidden = true; return; }
  $acct.hidden = false;
  if (acct.user) {
    const u = acct.user;
    const open = (acct.rooms || []).filter((x) => !x.over).sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));
    const rejoin = open.map((x) => `<button type="button" data-rejoin="${esc(x.code)}">${x.started ? (x.paused ? 'Saved game' : 'Game') : 'Lobby'} ${esc(x.code)}${x.players && x.players.length ? `: ${esc(x.players.join(', '))}` : ''}</button>`).join('');
    $acct.innerHTML = `<div class="card acctcard">
      ${u.picture ? `<img src="${esc(u.picture)}" alt="" width="32" height="32" referrerpolicy="no-referrer">` : ''}
      <span>Signed in as <b>${esc(u.displayName)}</b></span>
      <button type="button" class="ghost" data-signout>Sign out</button>
      ${rejoin ? `<p class="small muted">Your games</p><div class="row">${rejoin}</div>` : ''}</div>`;
  } else {
    $acct.innerHTML = `<div class="card acctcard"><div id="gisBtn"></div>
      <p class="muted small">${acct.guests ? 'Sign in to keep your wins and rejoin from any phone, or play as a guest.' : 'Sign in with Google to take a seat. You can watch without signing in.'}</p></div>`;
    if (gisReady) window.google.accounts.id.renderButton(document.getElementById('gisBtn'), { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill' });
  }
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    const saved = JSON.parse(localStorage.getItem('folonomy:session') || 'null');
    if (saved) ws.send(JSON.stringify({ t: 'resume', code: saved.code, token: saved.token }));
    else render();
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.t === 'joined') {
      localStorage.setItem('folonomy:session', JSON.stringify({ code: msg.code, token: msg.token }));
      you = msg.you;
    } else if (msg.t === 'room') {
      room = msg; you = msg.you;
      const c = [...(msg.fx || [])].reverse().find((f) => f.kind === 'card');
      if (c) { ui.card = { ...c, at: Date.now() }; clearTimeout(ui.cardTimer); ui.cardTimer = setTimeout(() => { ui.card = null; render(); }, 9000); }
      render();
    } else if (msg.t === 'error') {
      showToast(msg.message);
    } else if (msg.t === 'resumeFailed' || msg.t === 'kicked') {
      localStorage.removeItem('folonomy:session'); room = null; render();
      if (msg.t === 'kicked') showToast('The host removed you from the room.');
    }
  };
  ws.onclose = () => { setTimeout(connect, 1200); };
}
const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); else showToast('Reconnecting…'); };
const doAct = (action) => send({ t: 'act', action });
function showToast(t) { toast = t; render(); clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast = ''; render(); }, 3500); }

// ---------- screens ----------
function home() {
  const params = new URLSearchParams(location.search);
  const code = params.get('room') || '';
  return `
  <main class="home">
    <h1>Folonomy</h1>
    <p class="lede">Buy startups, build offices, out-last your friends. One phone each.</p>
    <form id="joinForm" class="card">
      ${acct.user ? `<p>Playing as <b>${esc(acct.user.displayName)}</b></p>` : `<label>Your name<input name="name" data-keep="name" maxlength="18" autocomplete="nickname" required value="${esc(localStorage.getItem('folonomy:name') || '')}"></label>`}
      <button type="submit" name="mode" value="create" class="primary">Create a room</button>
      <div class="or">or join one</div>
      <label>Room code<input name="code" data-keep="code" maxlength="4" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"></label>
      <div class="row">
        <button type="submit" name="mode" value="join">Join</button>
        <button type="submit" name="mode" value="watch" class="ghost">Watch</button>
      </div>
    </form>
    <details class="card rules"><summary>How to play</summary><div class="rulestext">${esc(THEME.rulesText || '').replace(/\n/g, '<br>')}</div></details>
    ${THEME.disclaimer ? `<p class="muted small disclaimer">${esc(THEME.disclaimer)}</p>` : ''}
  </main>`;
}

function lobby() {
  const isHost = room.hostId === you;
  const s = room.settings;
  const players = room.members.filter((m) => m.role === 'player');
  const watchers = room.members.filter((m) => m.role === 'spectator');
  const link = `${location.origin}/?room=${room.code}`;
  return `
  <main class="lobby">
    <div class="card">
      <p>Room code</p>
      <div class="code">${room.code}</div>
      <p class="muted">Friends open <b>${esc(location.host)}</b> and type this code. <button class="ghost small" data-copy="${esc(link)}">Copy link</button></p>
    </div>
    <div class="card">
      <h2>Players (${players.length}/8)</h2>
      <ul class="plist">${players.map((m) => `<li><span class="dot ${m.online ? 'on' : ''}"></span>${esc(m.name)}${m.bot ? ' <em>computer</em>' : ''}${m.id === room.hostId ? ' <em>host</em>' : ''}${m.id === you ? ' <em>you</em>' : ''}
        ${isHost && m.id !== you ? `<button class="ghost small" ${m.bot ? `data-removebot="${m.id}"` : `data-kick="${m.id}"`}>Remove</button>` : ''}</li>`).join('')}</ul>
      ${isHost && players.length < 8 ? '<button class="small" data-addbot>Add a computer player</button>' : ''}
      ${watchers.length ? `<p class="muted">Watching: ${watchers.map((w) => esc(w.name)).join(', ')}</p>` : ''}
    </div>
    <div class="card">
      <h2>House rules</h2>
      <label>Starting cash
        <select data-set="startingCash" ${isHost ? '' : 'disabled'}>${cashOptions(s.startingCash).map((o) => `<option value="${o.value}" ${s.startingCash === o.value ? 'selected' : ''}>${money(o.value)}${o.label ? ` (${esc(o.label)})` : ''}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" data-set="auctions" ${s.auctions ? 'checked' : ''} ${isHost ? '' : 'disabled'}> Auctions when a buyer passes</label>
      <label class="check"><input type="checkbox" data-set="jackpot" ${s.jackpot ? 'checked' : ''} ${isHost ? '' : 'disabled'}> ${esc(THEME.squares[20].name)} jackpot (taxes and fees go to the pot)</label>
      <label class="check"><input type="checkbox" data-set="autoEndTurn" ${s.autoEndTurn !== false ? 'checked' : ''} ${isHost ? '' : 'disabled'}> End turns automatically (3 seconds after the move is done)</label>
      <label>Turn timer
        <select data-set="turnTimer" ${isHost ? '' : 'disabled'}>${[0, 30, 60, 90, 120].map((v) => `<option value="${v}" ${s.turnTimer === v ? 'selected' : ''}>${v ? `${v} seconds` : 'Off'}</option>`).join('')}</select></label>
    </div>
    ${isHost ? `<button class="primary big" data-start ${players.length < 2 ? 'disabled' : ''}>${players.length < 2 ? 'Waiting for a second player' : `Start with ${players.length} players`}</button>`
      : '<p class="muted center">Waiting for the host to start.</p>'}
    <button class="ghost" data-leave>Leave room</button>
    ${chatBox()}
  </main>`;
}

function squareCell(i) {
  const sq = THEME.squares[i];
  const g = room.game;
  const pr = g.props[i];
  const owner = pr && pr.owner ? g.players.find((p) => p.id === pr.owner) : null;
  const tokens = g.players.filter((p) => !p.bankrupt && p.pos === i);
  const col = sq.group ? THEME.groups[sq.group].color : null;
  // grid placement: bottom row right->left 0..10, left col bottom->top 10..20, top row 20..30, right col 30..40
  let r; let c;
  if (i <= 10) { r = 11; c = 11 - i; } else if (i <= 20) { r = 11 - (i - 10); c = 1; } else if (i <= 30) { r = 1; c = 1 + (i - 20); } else { r = 1 + (i - 30); c = 11; }
  const side = i < 10 ? 'b' : i < 20 ? 'l' : i < 30 ? 't' : 'r';
  const corner = i % 10 === 0;
  const houses = pr && pr.houses ? (pr.houses === 5 ? '<span class="hotel" title="hotel"></span>' : '<span class="house"></span>'.repeat(pr.houses)) : '';
  return `<button class="sq ${corner ? 'corner' : side} ${sq.type} ${selected === i ? 'sel' : ''} ${pr && pr.mortgaged ? 'mort' : ''}" style="grid-row:${r};grid-column:${c};${owner ? `--own:${owner.color};` : ''}" data-sq="${i}" aria-label="${esc(sq.name)}${owner ? `, owned by ${esc(owner.name)}` : ''}">
    ${col ? `<span class="band" style="background:${col}">${houses}</span>` : ''}
    <span class="nm">${esc(sq.name)}</span>
    ${sq.price ? `<span class="pr">${owner ? '' : money(sq.price)}</span>` : ''}
    ${owner ? '<span class="own"></span>' : ''}
    <span class="toks">${tokens.map((p) => `<i class="tok" style="background:${p.color}" title="${esc(p.name)}">${esc(p.name[0])}</i>`).join('')}</span>
  </button>`;
}

function game() {
  const g = room.game;
  const me = g.players.find((p) => p.id === you);
  const cur = g.players[g.turn];
  const myTurn = me && cur.id === me.id;
  const debtor = g.debts.length ? g.debts[0].from : null;
  let center = '';
  const dice = g.dice ? `<div class="dice">${g.dice.map((d) => `<span class="die d${d}">${d}</span>`).join('')}</div>` : '';
  const lastCard = ui.card;
  if (g.phase === 'over') {
    const w = g.players.find((p) => p.id === g.winner);
    center = `<h2 class="win">${esc(w.name)} wins</h2><p>${g.endedEarly ? `Highest net worth when ${g.endedBy === 'vote' ? 'everyone agreed to end the game' : 'the host ended the game'}.` : 'Last founder standing.'}</p>`;
  } else {
    center = `<p class="turnline"><i class="tok" style="background:${cur.color}">${esc(cur.name[0])}</i> ${myTurn ? '<b>Your turn</b>' : `${esc(cur.name)}'s turn`}</p>${dice}`;
  }
  const lastLog = g.log.slice(-1)[0];
  return `
  <main class="game">
    <section class="boardwrap">
      <div class="board">
        ${THEME.squares.map((_, i) => squareCell(i)).join('')}
        <div class="center">
          <div class="brand">Folonomy</div>
          ${center}
          ${lastCard ? `<div class="cardnote" role="status"><b>${esc(THEME.decks[lastCard.deck].name)}${lastCard.roll ? ` (roll ${lastCard.roll})` : ''}${(lastCard.title || THEME.cards[lastCard.deck][lastCard.card]?.title) ? `: ${esc(lastCard.title || THEME.cards[lastCard.deck][lastCard.card].title)}` : ''}</b><br>${esc(lastCard.text)}</div>` : ''}
          ${lastLog ? `<p class="lastlog">${esc(lastLog.text)}</p>` : ''}
          ${room.turnDeadline ? `<p class="timer" data-deadline="${room.turnDeadline - room.serverNow + Date.now()}"></p>` : ''}
        </div>
      </div>
    </section>
    <section class="side">
      ${actionBar(g, me, myTurn, debtor)}
      ${selected !== null ? squareSheet(selected) : ''}
      ${playersPanel(g)}
      ${gameControls(g, me)}
      ${tradePanel(g, me)}
      <div class="tabs"><button class="${ui.tab === 'log' ? 'on' : ''}" data-tab="log">Log</button><button class="${ui.tab === 'chat' ? 'on' : ''}" data-tab="chat">Chat</button></div>
      ${ui.tab === 'log' ? `<ol class="log">${g.log.slice(-40).reverse().map((l) => `<li class="${l.kind}">${esc(l.text)}</li>`).join('')}</ol>` : chatBox()}
    </section>
  </main>`;
}

// Pause, end-game vote and resign (v0.3.2).
function gameControls(g, me) {
  if (g.phase === 'over') return '';
  const isHost = room.hostId === you;
  const name = (id) => esc(room.members.find((x) => x.id === id)?.name || 'Someone');
  const inGame = me && !me.bankrupt;
  const parts = [];
  if (room.paused) {
    parts.push(`<div class="card banner" role="status"><b>Paused</b> by ${name(room.paused.by)}. The game is saved for 14 days.${isHost ? ' <button class="primary small" data-resume>Resume</button>' : ' The host resumes it when everyone is back.'}</div>`);
  } else if (room.pauseRequest) {
    parts.push(`<div class="card banner" role="status">${name(room.pauseRequest.by)} asks to pause the game.${isHost ? ' <button class="small" data-pause>Pause now</button> <button class="ghost small" data-pausedismiss>Keep playing</button>' : ' Waiting for the host.'}</div>`);
  }
  const v = room.endVote;
  if (v) {
    const answered = v.yes.includes(you);
    const waiting = v.need.filter((id) => !v.yes.includes(id)).map((id) => (id === you ? 'you' : name(id))).join(', ');
    parts.push(`<div class="card banner" role="status"><b>${name(v.by)}</b> wants to end the game now (the richest founder wins). <span class="timer" data-deadline="${v.deadline - room.serverNow + Date.now()}"></span>
      ${inGame && v.need.includes(you) && !answered ? '<div class="btns"><button class="primary small" data-vote="yes">Yes, end it</button><button class="small" data-vote="no">No, keep playing</button></div>' : ''}
      ${waiting ? `<p class="muted small">Waiting for: ${waiting}</p>` : ''}</div>`);
  }
  const btns = [];
  if (!room.paused) {
    if (isHost) btns.push('<button class="ghost small" data-pause>Pause and save</button>');
    else if (inGame) btns.push(`<button class="ghost small" data-pauserequest ${room.pauseRequest ? 'disabled' : ''}>Ask to pause</button>`);
    if (inGame && !v) btns.push('<button class="ghost small" data-vote="propose">Vote to end now</button>');
  }
  if (isHost) btns.push('<button class="ghost small endgame" data-endgame>End the game now (richest wins)</button>');
  if (inGame && !room.paused) btns.push('<button class="ghost small danger-text" data-resign>Resign</button>');
  return parts.join('') + (btns.length ? `<div class="btns gamectl">${btns.join('')}</div>` : '');
}

function actionBar(g, me, myTurn, debtor) {
  if (!me) return '<div class="actions card"><p class="muted">You are watching.</p></div>';
  if (me.bankrupt) return '<div class="actions card"><p class="muted">You are out. Stay and watch the finish.</p></div>';
  const btns = [];
  let note = '';
  if (g.phase === 'over') return `<div class="actions card"><p>Game over.</p><div class="btns">${room.hostId === you ? '<button class="primary" data-rematch>New game, same room</button>' : ''}<button data-leave>Leave room</button></div></div>`;
  if (debtor === me.id) {
    const d = g.debts[0];
    note = `You owe <b>${money(d.amount)}</b>${d.to ? ` to ${esc(g.players.find((p) => p.id === d.to).name)}` : ' to the bank'}. You have ${money(me.cash)}. Sell buildings or mortgage (tap your squares), then pay.${room.debtDeadline ? ` If you do nothing, it is settled for you in <span class="timer" data-deadline="${room.debtDeadline - room.serverNow + Date.now()}"></span>.` : ''}`;
    btns.push(`<button class="primary" data-act="payDebt" ${me.cash < d.amount ? 'disabled' : ''}>Pay ${money(d.amount)}</button>`);
    btns.push('<button class="danger" data-act="bankrupt">Declare bankruptcy</button>');
  } else if (debtor) {
    note = `Waiting for ${esc(g.players.find((p) => p.id === debtor).name)} to raise money.`;
  } else if (g.phase === 'auction' && g.auction) {
    const a = g.auction;
    const sq = THEME.squares[a.square];
    const leader = a.bidder ? g.players.find((p) => p.id === a.bidder).name : 'nobody yet';
    const inIt = a.active.includes(me.id);
    note = `Auction: <b>${esc(sq.name)}</b> (list ${money(sq.price)}). Top bid ${money(a.high)} by ${esc(leader)}.`;
    if (inIt) {
      const steps = [1, 10, 50].map((k) => a.high + k).filter((v) => v <= me.cash);
      steps.forEach((v) => btns.push(`<button data-bid="${v}">${money(v)}</button>`));
      if (me.cash > a.high) btns.push(`<form id="bidForm" class="bidform"><label class="sr">Your bid<input type="number" data-keep="bid" name="amount" min="${a.high + 1}" max="${me.cash}" placeholder="Other amount"></label><button type="submit">Bid</button></form>`);
      if (a.bidder !== me.id) btns.push('<button class="ghost" data-act="auctionPass">Drop out</button>');
    } else note += ' You have dropped out.';
  } else if (myTurn) {
    if (g.phase === 'roll') {
      if (me.inJail) {
        note = `You are in the ${esc(THEME.squares[10].name)} (try ${me.jailTries + 1} of 3). Roll a double, pay the fine, or use a card.`;
        btns.push(`<button class="primary big" data-act="roll">Roll for a double</button>`);
        btns.push(`<button data-act="payFine" ${me.cash < THEME.jailFine ? 'disabled' : ''}>Pay ${money(THEME.jailFine)}</button>`);
        if (me.cards.length) btns.push('<button data-act="useCard">Use get-out card</button>');
      } else {
        btns.push(`<button class="primary big" data-act="roll">${g.rollAgain ? 'Double, roll again' : 'Roll dice'}</button>`);
      }
    } else if (g.phase === 'buy') {
      const sq = THEME.squares[g.pendingBuy];
      note = `<b>${esc(sq.name)}</b> is for sale.`;
      btns.push(`<button class="primary big" data-act="buy" ${me.cash < sq.price ? 'disabled' : ''}>Buy for ${money(sq.price)}</button>`);
      btns.push(`<button data-act="decline">${g.settings.auctions ? 'Auction it' : 'Pass'}</button>`);
    } else if (g.phase === 'end') {
      btns.push('<button class="primary big" data-act="endTurn">End turn</button>');
      if (room.autoEndAt) {
        note = `Your turn ends by itself in <span class="timer" data-deadline="${room.autoEndAt - room.serverNow + Date.now()}"></span>. Build, mortgage or trade now, or wait.`;
        btns.push('<button data-hold>Wait</button>');
      }
    }
  } else {
    note = `Waiting for ${esc(g.players[g.turn].name)}.`;
  }
  return `<div class="actions card"><div class="cash">You: <b>${money(me.cash)}</b>${me.cards.length ? ` · ${me.cards.length} get-out card` : ''}</div>${note ? `<p>${note}</p>` : ''}<div class="btns">${btns.join('')}</div></div>`;
}

function squareSheet(i) {
  const g = room.game;
  const sq = THEME.squares[i];
  const pr = g.props[i];
  let body = '';
  if (sq.type === 'property') {
    const labels = ['Rent', 'With 1 house', 'With 2 houses', 'With 3 houses', 'With 4 houses', 'With a hotel'];
    body = `<table>${sq.rent.map((r, k) => `<tr class="${pr.houses === k && pr.owner ? 'cur' : ''}"><td>${labels[k]}</td><td>${money(r)}</td></tr>`).join('')}
      <tr><td>Full set, no buildings</td><td>${money(sq.rent[0] * 2)}</td></tr></table>
      <p class="muted">Price ${money(sq.price)} · Building ${money(sq.house)} · Mortgage ${money(mortgageValue(sq))}</p>`;
  } else if (sq.type === 'station') body = `<p>Rent ₹25 / 50 / 100 / 200 for 1 / 2 / 3 / 4 clouds owned.</p><p class="muted">Price ${money(sq.price)}</p>`;
  else if (sq.type === 'utility') body = `<p>Rent is 4 times the dice, or 10 times if you own both infra squares.</p><p class="muted">Price ${money(sq.price)}</p>`;
  else if (sq.type === 'tax') body = `<p>Pay ${money(sq.amount)}.</p>`;
  else if (sq.type === 'card') body = `<p>Draw a ${esc(THEME.decks[sq.deck].name)} card.</p>`;
  else if (sq.type === 'jail') body = `<p>Just passing through, unless you are serving notice. Leave by rolling a double, paying ${money(THEME.jailFine)}, or using a get-out card.</p>`;
  else if (sq.type === 'gotojail') body = `<p>Go straight to the ${esc(THEME.squares[10].name)}.</p>`;
  else if (sq.type === 'rest') body = `<p>Take a break.${g.settings.jackpot ? ` The pot holds ${money(g.jackpot)}.` : ''}</p>`;
  else if (sq.type === 'start') body = `<p>Collect ${money(THEME.salary)} each time you pass.</p>`;
  const owner = pr && pr.owner ? g.players.find((p) => p.id === pr.owner) : null;
  const mine = owner && owner.id === you;
  const btns = [];
  if (mine) {
    if (sq.type === 'property') {
      btns.push(`<button data-own="build" data-i="${i}" ${buildProblem(g, THEME, you, i) ? `disabled title="${esc(buildProblem(g, THEME, you, i))}"` : ''}>Build (${money(sq.house)})</button>`);
      btns.push(`<button data-own="sell" data-i="${i}" ${sellProblem(g, THEME, you, i) ? 'disabled' : ''}>Sell building (+${money(Math.floor(sq.house / 2))})</button>`);
    }
    if (!pr.mortgaged) btns.push(`<button data-own="mortgage" data-i="${i}" ${mortgageProblem(g, THEME, you, i) ? 'disabled' : ''}>Mortgage (+${money(mortgageValue(sq))})</button>`);
    else btns.push(`<button data-own="unmortgage" data-i="${i}" ${unmortgageProblem(g, THEME, you, i) ? 'disabled' : ''}>Lift mortgage (${money(unmortgageCost(sq))})</button>`);
  }
  const why = mine && sq.type === 'property' ? buildProblem(g, THEME, you, i) : null;
  return `<div class="card sheet" style="${sq.group ? `--band:${THEME.groups[sq.group].color}` : ''}">
    <div class="sheethead"><h3>${esc(sq.name)}</h3><button class="ghost small" data-close aria-label="Close">Close</button></div>
    ${sq.group ? `<p class="muted">${esc(THEME.groups[sq.group].name)} set</p>` : ''}
    ${owner ? `<p>Owner: <b style="color:${owner.color}">${esc(owner.name)}</b>${pr.mortgaged ? ' (mortgaged)' : ''}${pr.houses ? ` · ${pr.houses === 5 ? 'hotel' : `${pr.houses} house${pr.houses > 1 ? 's' : ''}`}` : ''}. Rent now ${money(rentFor(g, THEME, i, 7))}${sq.type === 'utility' ? ' on a roll of 7' : ''}.</p>` : ''}
    ${body}
    ${btns.length ? `<div class="btns">${btns.join('')}</div>${why ? `<p class="muted small">${esc(why)}</p>` : ''}` : ''}
  </div>`;
}

function memberTag(id) {
  const m = room.members.find((x) => x.id === id);
  if (!m) return '';
  const gp = room.game.players.find((p) => p.id === id);
  const hostTools = room.hostId === you && room.game.phase !== 'over' && gp && !gp.bankrupt;
  const watchers = room.members.filter((x) => x.role === 'spectator' && x.online);
  const absentTools = hostTools
    ? ` <button class="ghost small" data-removeplayer="${m.id}">Remove from game</button>${watchers.map((w) => ` <button class="ghost small" data-reseat="${m.id}" data-watcher="${w.id}">Give seat to ${esc(w.name)}</button>`).join('')}`
    : '';
  if (m.standIn) return ` <em>computer standing in</em>${absentTools}`;
  if (m.bot) return ' <em>computer</em>';
  if (!m.online) return ` <em>offline</em>${hostTools ? ` <button class="ghost small" data-takeover="${m.id}">Let a computer play</button>` : ''}${absentTools}`;
  return '';
}

function playersPanel(g) {
  return `<div class="card players">${g.players.map((p, idx) => {
    const owned = Object.entries(g.props).filter(([, pr]) => pr.owner === p.id).map(([i]) => Number(i));
    return `<div class="pl ${idx === g.turn && g.phase !== 'over' ? 'turn' : ''} ${p.bankrupt ? 'out' : ''}">
      <div class="plhead"><i class="tok" style="background:${p.color}">${esc(p.name[0])}</i><b>${esc(p.name)}</b>${p.id === you ? ' <em>you</em>' : ''}${memberTag(p.id)}
        <span class="plcash">${p.bankrupt ? 'out' : money(p.cash)}</span></div>
      <div class="chips">${owned.map((i) => { const sq = THEME.squares[i]; const c = sq.group ? THEME.groups[sq.group].color : '#999'; return `<button class="chip ${g.props[i].mortgaged ? 'mort' : ''}" style="--c:${c}" data-sq="${i}">${esc(sq.name)}${g.props[i].houses ? ` ${g.props[i].houses === 5 ? 'H' : g.props[i].houses}` : ''}</button>`; }).join('')}</div>
      ${!p.bankrupt ? `<div class="muted small">Net worth ${money(netWorth(g, THEME, p.id))}${p.inJail ? ' · on notice' : ''}</div>` : ''}
    </div>`;
  }).join('')}</div>`;
}

function tradePanel(g, me) {
  if (!me || me.bankrupt || g.phase === 'over') return '';
  const incoming = g.trades.filter((t) => t.to === me.id);
  const outgoing = g.trades.filter((t) => t.from === me.id);
  const desc = (side, pid) => {
    const parts = [];
    if (side.cash) parts.push(money(side.cash));
    side.props.forEach((i) => parts.push(THEME.squares[i].name));
    if (side.cards) parts.push(`${side.cards} get-out card`);
    return parts.join(', ') || 'nothing';
  };
  const name = (id) => esc(g.players.find((p) => p.id === id).name);
  let html = '';
  incoming.forEach((t) => { html += `<div class="offer"><p><b>${name(t.from)}</b> offers ${esc(desc(t.give))} for your ${esc(desc(t.get))}.</p><div class="btns"><button class="primary" data-trade="acceptTrade" data-id="${t.id}">Accept</button><button data-trade="declineTrade" data-id="${t.id}">Decline</button></div></div>`; });
  outgoing.forEach((t) => { html += `<div class="offer"><p>You offered ${name(t.to)} ${esc(desc(t.give))} for ${esc(desc(t.get))}.</p><button class="ghost small" data-trade="cancelTrade" data-id="${t.id}">Cancel offer</button></div>`; });
  if (ui.trade) {
    const others = g.players.filter((p) => !p.bankrupt && p.id !== me.id);
    const to = ui.trade.to || others[0]?.id;
    const other = g.players.find((p) => p.id === to);
    const propList = (pid, key) => Object.entries(g.props).filter(([, pr]) => pr.owner === pid).map(([i]) => `<label class="check"><input type="checkbox" data-tp="${key}" value="${i}" ${ui.trade[key].includes(Number(i)) ? 'checked' : ''}> ${esc(THEME.squares[i].name)}</label>`).join('') || '<p class="muted small">No properties.</p>';
    html += `<form class="tradeform" id="tradeForm">
      <label>Trade with <select data-tto>${others.map((p) => `<option value="${p.id}" ${p.id === to ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <div class="cols"><div><h4>You give</h4><label>Cash <input type="number" min="0" max="${me.cash}" data-tc="giveCash" data-keep="giveCash" value="${ui.trade.giveCash}"></label>${propList(me.id, 'giveProps')}</div>
      <div><h4>You get</h4><label>Cash <input type="number" min="0" max="${other ? other.cash : 0}" data-tc="getCash" data-keep="getCash" value="${ui.trade.getCash}"></label>${other ? propList(other.id, 'getProps') : ''}</div></div>
      <div class="btns"><button class="primary" type="submit">Send offer</button><button type="button" class="ghost" data-tradeclose>Cancel</button></div></form>`;
  } else {
    html += '<button data-tradeopen>Propose a trade</button>';
  }
  return `<div class="card trades"><h3>Trades</h3>${html}</div>`;
}

function chatBox() {
  const name = (id) => { const m = room.members.find((x) => x.id === id); return m ? m.name : 'someone'; };
  return `<div class="chat"><ol>${room.chat.slice(-30).map((c) => `<li class="${c.kind}">${c.from ? `<b>${esc(name(c.from))}</b> ` : ''}${esc(c.text)}</li>`).join('')}</ol>
    <form id="chatForm"><input name="text" data-keep="chat" maxlength="240" placeholder="Say something" aria-label="Chat message" autocomplete="off"><button type="submit">Send</button></form></div>`;
}

function render() {
  // Keep what the player is typing: server updates (computers act every second) redraw the page.
  const kept = {};
  document.querySelectorAll('[data-keep]').forEach((el) => { kept[el.dataset.keep] = el.value; });
  const act = document.activeElement;
  const focusKey = act && act.dataset ? act.dataset.keep : null;
  const sel = focusKey && typeof act.selectionStart === 'number' ? [act.selectionStart, act.selectionEnd] : null;
  let html;
  if (!room) html = home();
  else if (!room.game) html = lobby();
  else html = game();
  $app.innerHTML = html + (toast ? `<div class="toast" role="status">${esc(toast)}</div>` : '');
  if ($acct.hidden !== !(acct.accounts && !room)) renderAccount();
  document.querySelectorAll('[data-keep]').forEach((el) => { if (kept[el.dataset.keep] !== undefined) el.value = kept[el.dataset.keep]; });
  if (focusKey) {
    const el = document.querySelector(`[data-keep="${focusKey}"]`);
    if (el) { el.focus({ preventScroll: true }); if (sel) { try { el.setSelectionRange(sel[0], sel[1]); } catch { /* number inputs */ } } }
  }
}

// ---------- events ----------
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'joinForm') {
    const mode = e.submitter ? e.submitter.value : 'create';
    const name = f.elements.name ? f.elements.name.value.trim() : '';
    if (f.elements.name) localStorage.setItem('folonomy:name', name);
    if (mode === 'create') send({ t: 'create', name });
    else send({ t: 'join', name, code: f.elements.code.value.trim().toUpperCase(), spectator: mode === 'watch' });
  } else if (f.id === 'chatForm') {
    const text = f.elements.text.value.trim();
    if (text) send({ t: 'chat', text });
    f.elements.text.value = '';
  } else if (f.id === 'bidForm') {
    const amount = Number(f.elements.amount.value);
    if (amount) doAct({ type: 'bid', amount });
    f.elements.amount.value = '';
  } else if (f.id === 'tradeForm') {
    const g = room.game;
    const others = g.players.filter((p) => !p.bankrupt && p.id !== you);
    const to = ui.trade.to || others[0]?.id;
    doAct({ type: 'proposeTrade', to, give: { cash: Number(ui.trade.giveCash) || 0, props: ui.trade.giveProps }, get: { cash: Number(ui.trade.getCash) || 0, props: ui.trade.getProps } });
    ui.trade = null;
    render();
  }
});

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.signout !== undefined) { signOut(); return; }
  if (b.dataset.resign !== undefined) { if (confirm('Resign? You will be out of the game. If you owe a player, they take everything you own; otherwise it goes back to the bank.')) doAct({ type: 'resign' }); return; }
  if (b.dataset.pause !== undefined) { send({ t: 'pauseGame' }); return; }
  if (b.dataset.resume !== undefined) { send({ t: 'resumeGame' }); return; }
  if (b.dataset.pauserequest !== undefined) { send({ t: 'pauseRequest' }); return; }
  if (b.dataset.pausedismiss !== undefined) { send({ t: 'pauseDismiss' }); return; }
  if (b.dataset.vote) { send({ t: 'endVote', vote: b.dataset.vote }); return; }
  if (b.dataset.rejoin) { send({ t: 'join', code: b.dataset.rejoin }); return; }
  if (b.dataset.act) { if (b.dataset.act === 'bankrupt' && !confirm('Declare bankruptcy? You will be out of the game.')) return; doAct({ type: b.dataset.act }); }
  else if (b.dataset.bid) doAct({ type: 'bid', amount: Number(b.dataset.bid) });
  else if (b.dataset.sq !== undefined) { selected = Number(b.dataset.sq); render(); }
  else if (b.dataset.close !== undefined) { selected = null; render(); }
  else if (b.dataset.own) doAct({ type: b.dataset.own, square: Number(b.dataset.i) });
  else if (b.dataset.start !== undefined) send({ t: 'start' });
  else if (b.dataset.leave !== undefined) { send({ t: 'leave' }); localStorage.removeItem('folonomy:session'); room = null; render(); }
  else if (b.dataset.kick) send({ t: 'kick', id: b.dataset.kick });
  else if (b.dataset.addbot !== undefined) send({ t: 'addBot' });
  else if (b.dataset.takeover) send({ t: 'takeOver', id: b.dataset.takeover });
  else if (b.dataset.hold !== undefined) send({ t: 'holdTurn' });
  else if (b.dataset.removeplayer) { if (confirm('Remove this player from the game? Their properties go back to the bank.')) send({ t: 'removePlayer', id: b.dataset.removeplayer }); }
  else if (b.dataset.reseat) send({ t: 'reseat', player: b.dataset.reseat, spectator: b.dataset.watcher });
  else if (b.dataset.removebot) send({ t: 'removeBot', id: b.dataset.removebot });
  else if (b.dataset.rematch !== undefined) send({ t: 'rematch' });
  else if (b.dataset.endgame !== undefined) { if (confirm('End the game now? The player with the highest net worth wins.')) send({ t: 'endGame' }); }
  else if (b.dataset.tab) { ui.tab = b.dataset.tab; render(); }
  else if (b.dataset.copy) { navigator.clipboard?.writeText(b.dataset.copy).then(() => showToast('Link copied.'), () => showToast(b.dataset.copy)); }
  else if (b.dataset.tradeopen !== undefined) { ui.trade = { to: null, giveCash: 0, getCash: 0, giveProps: [], getProps: [] }; render(); }
  else if (b.dataset.tradeclose !== undefined) { ui.trade = null; render(); }
  else if (b.dataset.trade) doAct({ type: b.dataset.trade, id: Number(b.dataset.id) });
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.set) {
    const v = el.type === 'checkbox' ? el.checked : Number(el.value);
    send({ t: 'settings', settings: { [el.dataset.set]: v } });
  } else if (el.dataset.tto !== undefined) { ui.trade.to = el.value; ui.trade.getProps = []; render(); }
  else if (el.dataset.tp) {
    const k = el.dataset.tp; const v = Number(el.value);
    ui.trade[k] = el.checked ? [...ui.trade[k], v] : ui.trade[k].filter((x) => x !== v);
  } else if (el.dataset.tc) ui.trade[el.dataset.tc] = el.value;
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.tc && ui.trade) ui.trade[el.dataset.tc] = el.value;
});

setInterval(() => {
  document.querySelectorAll('.timer').forEach((t) => { const left = Math.max(0, Math.round((Number(t.dataset.deadline) - Date.now()) / 1000)); t.textContent = `${left}s left`; });
}, 500);

connect();
loadAccount();
