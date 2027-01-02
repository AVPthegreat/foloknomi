// WaitingRoom: shareable code, players (humans + computers), house rules, Start. Sends protocol messages via `send`.
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icons.jsx';
import { BuddyPicker } from '../ui/Buddy.jsx';
import { pickAvatar } from '../net.js';
import { play } from '../sound.js';
import { ModeButton } from '../bits.jsx';
import { HOUSE_RULES, FAIR_RULES, ROOM_SWITCHES, MONEY_RULES, INVEST_RULES } from '../../../shared/engine.js';
import { Avatar, Logo, Spinner, PLAYER_COLORS, makeMoney } from './parts.jsx';
import {
  msg, isComputer, seatedPlayers, MAX_PLAYERS, DEFAULT_SETTINGS, CASH_OPTIONS, TIMER_OPTIONS,
} from './protocol.js';

const timerText = (v) => (v ? (v % 60 === 0 && v >= 120 ? `${v / 60} min` : `${v}s`) : 'Off');
const timerSpoken = (v) => (v ? (v % 60 === 0 && v >= 120 ? `${v / 60} minutes` : `${v} seconds`) : 'Off');
const withValue = (opts, v) => (opts.includes(v) ? opts : [...opts, v].sort((a, b) => a - b));

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

function Segmented({ legend, icon, name, options, value, onChange, disabled, render, spoken, note }) {
  return (
    <fieldset className="fo-lb-set" disabled={disabled}>
      <legend className="fo-lb-set-legend"><Icon name={icon} size={17} /> {legend}</legend>
      <div className="fo-lb-seg" style={{ '--n': options.length }}>
        {options.map((o) => (
          <label key={o} className="fo-lb-seg-opt" data-note={note && note(o) ? 'true' : undefined}>
            <input type="radio" name={name} value={o} checked={value === o} onChange={() => onChange(o)} />
            <span aria-hidden={spoken ? 'true' : undefined}>
              {render(o)}
              {note && note(o) ? <small className="fo-lb-seg-note">{note(o)}</small> : null}
            </span>
            {spoken ? <span className="fo-lb-sr">{spoken(o)}</span> : null}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Switch({ id, icon, label, desc, checked, onChange, disabled }) {
  return (
    <div className="fo-lb-switch-row">
      <Icon name={icon} size={17} className="fo-lb-switch-icon" />
      <div className="fo-lb-switch-text">
        <label htmlFor={id} className="fo-lb-switch-label">{label}</label>
        <p id={`${id}-d`} className="fo-lb-help">{desc}</p>
      </div>
      <input
        id={id} type="checkbox" role="switch" className="fo-lb-switch" checked={checked} disabled={disabled}
        aria-describedby={`${id}-d`} onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );
}

function PlayerRow({ m, color, isHost, isYou, canManage, onRemove }) {
  const comp = isComputer(m);
  const [confirming, setConfirming] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const remove = () => {
    if (comp || confirming) { setConfirming(false); onRemove(m); return; }
    setConfirming(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setConfirming(false), 4000);
  };
  const status = comp ? 'Plays its own turns' : m.online === false ? 'Offline, can rejoin' : 'Ready';
  return (
    <li className="fo-lb-player" data-you={isYou || undefined} style={{ '--pc': color }}>
      <Avatar name={m.name} color={color} avatar={m.avatar} computer={comp} online={m.online !== false} />
      <div className="fo-lb-player-id">
        <p className="fo-lb-player-name">
          <span className="fo-lb-truncate">{m.name}</span>
          {isYou ? <span className="fo-lb-tag">You</span> : null}
          {isHost ? <span className="fo-lb-tag fo-lb-tag-host"><Icon name="crown" size={12} strokeWidth={2} /> Host</span> : null}
          {comp ? <span className="fo-lb-tag fo-lb-tag-cpu">Computer</span> : null}
        </p>
        <p className="fo-lb-player-meta" data-away={!comp && m.online === false ? '' : undefined}>
          {comp ? null : <span className="fo-lb-online-dot" aria-hidden="true" />}{status}
        </p>
      </div>
      {canManage ? (
        <button
          type="button"
          className={`fo-lb-iconbtn ${confirming ? 'fo-lb-iconbtn-confirm' : ''}`}
          onClick={remove}
          aria-label={confirming ? `Confirm: remove ${m.name}` : `Remove ${m.name}`}
        >
          {confirming ? <span className="fo-lb-confirm-text">Remove?</span> : <Icon name="close" size={18} />}
        </button>
      ) : null}
    </li>
  );
}

/**
 * @param {object} p
 * @param {{code:string, hostId:string, members:Array<{id,name,role,online,computer?}>, settings:object}} p.room  the server snapshot
 * @param {string} p.you                     your member id
 * @param {(m:object)=>void} p.send          sends one protocol message (protocol.js)
 * @param {()=>void} [p.onLeave]             local clean-up after {t:'leave'} is sent (clear the saved session)
 * @param {string[]} [p.colors]              theme.playerColors (seat i = colour i, as in the game)
 * @param {string} [p.currency] [p.locale]   money format (theme.currency, 'en-IN')
 * @param {string} [p.restName]              the rest square's name (theme: 'Chai Break')
 * @param {string} [p.shareUrl]              default: origin + '/?room=' + code
 * @param {number} [p.maxPlayers]
 * @param {boolean} [p.connected=true]
 * @param {boolean} [p.canAddComputers=true] false hides 'Add computer' (a v0.1 server has no addBot)
 * @param {string|{message:string}} [p.error] the last server error while in this room (e.g. "The room is full (8 players).")
 * @param {()=>void} [p.onDismissError]
 * @param {number[]} [p.cashOptions]        starting cash choices (theme.startingCashOptions values)
 * @param {{value:number,label?:string,recommended?:boolean}[]} [p.cashMeta] the theme's options: label and the recommended mark
 */
export default function WaitingRoom({
  room, you, send, onLeave, colors = PLAYER_COLORS, currency = '₹', locale = 'en-IN', restName = 'Chai Break',
  shareUrl, maxPlayers = MAX_PLAYERS, connected = true, canAddComputers = true, error = null, onDismissError,
  cashOptions = CASH_OPTIONS, timerOptions = TIMER_OPTIONS, cashMeta = null,
}) {
  const uid = useId();
  const money = makeMoney(currency, locale);
  // the theme's label under the amount ("Quick game"), or "Recommended" on the recommended start
  const cashNote = (v) => {
    const o = (cashMeta || []).find((x) => Number(x.value) === v);
    if (!o) return null;
    const label = String(o.label || '').trim();
    if (o.recommended) return /recommended/i.test(label) ? label : 'Recommended'; // "Recommended · Business classic"
    return label && label !== money(v) && !/^[^A-Za-z]*$/.test(label) ? label : null;
  };
  const code = String(room.code || '');
  const members = room.members || [];
  const players = seatedPlayers(members);
  const watchers = members.filter((m) => m.role === 'spectator' && !isComputer(m));
  const me = members.find((m) => m.id === you);
  const isHost = room.hostId === you;
  const host = members.find((m) => m.id === room.hostId);
  const full = players.length >= maxPlayers;
  const computers = players.filter(isComputer).length;
  const canStart = isHost && players.length >= 2 && connected;

  // Optimistic settings: show the host's pick at once; the next server snapshot replaces it.
  const base = { ...DEFAULT_SETTINGS, ...(room.settings || {}) };
  const baseKey = JSON.stringify(base);
  const [draft, setDraft] = useState(null);
  const s = draft && draft.baseKey === baseKey ? { ...base, ...draft.patch } : base;
  const setSetting = (k, v) => {
    if (!isHost) return;
    setDraft((d) => ({ baseKey, patch: { ...(d && d.baseKey === baseKey ? d.patch : {}), [k]: v } }));
    send(msg.settings({ [k]: v }));
  };

  const [note, setNote] = useState('');
  const noteTimer = useRef(null);
  const [starting, setStarting] = useState(false);
  const startTimer = useRef(null);
  useEffect(() => () => { clearTimeout(noteTimer.current); clearTimeout(startTimer.current); }, []);
  const flash = (t) => { setNote(t); clearTimeout(noteTimer.current); noteTimer.current = setTimeout(() => setNote(''), 2600); };

  const link = shareUrl || (typeof location !== 'undefined' ? `${location.origin}/?room=${code}` : `/?room=${code}`);
  const linkHost = (() => { try { return new URL(link).host; } catch { return ''; } })();
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copyCode = async () => flash((await copyText(code)) ? `Code ${code} copied` : `Copy did not work. The code is ${code}.`);
  const shareLink = async () => {
    if (canNativeShare) {
      try { await navigator.share({ title: 'Folonomy', text: `Join my Folonomy room. Code ${code}.`, url: link }); return; } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    flash((await copyText(link)) ? 'Invite link copied' : `Copy did not work. Share this: ${link}`);
  };
  const start = () => {
    if (!canStart || starting) return;
    setStarting(true);
    send(msg.start());
    clearTimeout(startTimer.current);
    startTimer.current = setTimeout(() => setStarting(false), 5000);
  };
  const leave = () => { send(msg.leave()); onLeave?.(); };
  const removeMember = (m) => send(isComputer(m) ? msg.removeComputer(m.id) : msg.kick(m.id));

  const need = Math.max(0, 2 - players.length);

  return (
    <main className="fo-lb fo-lb-room">
      <header className="fo-lb-topbar fo-lb-enter">
        <Logo size="sm" />
        <div className="fo-lb-top-tools">
          <ModeButton />
          <button type="button" className="fo-lb-btn fo-lb-btn-ghost fo-lb-btn-sm" onClick={leave}>
            <Icon name="leave" size={17} /> Leave
          </button>
        </div>
      </header>

      {error ? (
        <div className="fo-lb-banner fo-lb-room-banner" role="alert">
          <Icon name="alert" size={18} />
          <span className="fo-lb-banner-text">{typeof error === 'string' ? error : error.message}</span>
          {onDismissError ? (
            <button type="button" className="fo-lb-iconbtn fo-lb-banner-close" onClick={onDismissError} aria-label="Dismiss message">
              <Icon name="close" size={16} />
            </button>
          ) : null}
        </div>
      ) : null}
      {!connected ? (
        <p className="fo-lb-banner fo-lb-banner-info fo-lb-room-banner" role="status"><Spinner size={16} /> Reconnecting… your seat is kept.</p>
      ) : null}

      <div className="fo-lb-room-grid">
        <div className="fo-lb-col fo-lb-col-a">
          <section className="fo-lb-card fo-lb-codecard fo-lb-enter" style={{ '--d': 1 }} aria-labelledby={`${uid}-code`}>
            <h2 id={`${uid}-code`} className="fo-lb-kicker">Room code</h2>
            <p className="fo-lb-code">
              <span className="fo-lb-sr">{code.split('').join(' ')}</span>
              {code.split('').map((ch, i) => <span key={i} className="fo-lb-code-ch" aria-hidden="true" style={{ '--i': i }}>{ch}</span>)}
            </p>
            <p className="fo-lb-help fo-lb-center fo-lb-codehelp" data-note={note ? '' : undefined}>
              {note
                ? <><Icon name="check" size={16} strokeWidth={2.2} /> {note}</>
                : <span>Friends open {linkHost ? <b className="fo-lb-strong">{linkHost}</b> : 'Folonomy'} and type this code, or use your link.</span>}
            </p>
            <div className="fo-lb-row">
              <button type="button" className="fo-lb-btn fo-lb-btn-secondary" onClick={copyCode}>
                <Icon name="copy" size={18} /> Copy code
              </button>
              <button type="button" className="fo-lb-btn fo-lb-btn-secondary" onClick={shareLink}>
                <Icon name={canNativeShare ? 'share' : 'link'} size={18} /> {canNativeShare ? 'Share link' : 'Copy link'}
              </button>
            </div>
            <p className="fo-lb-sr" role="status" aria-live="polite">{note}</p>
          </section>

          <section className="fo-lb-card fo-lb-enter" style={{ '--d': 2 }} aria-labelledby={`${uid}-players`}>
            <div className="fo-lb-card-head">
              <h2 id={`${uid}-players`} className="fo-lb-kicker">Players</h2>
              <span className="fo-lb-count fo-lb-num" aria-label={`${players.length} of ${maxPlayers} seats taken`}>{players.length}/{maxPlayers}</span>
            </div>
            <ul className="fo-lb-players">
              {players.map((m, i) => (
                <PlayerRow
                  key={m.id}
                  m={m}
                  color={colors[i % colors.length]}
                  isHost={m.id === room.hostId}
                  isYou={m.id === you}
                  canManage={isHost && m.id !== you && connected}
                  onRemove={removeMember}
                />
              ))}
              {need > 0 ? (
                <li className="fo-lb-player fo-lb-player-empty">
                  <span className="fo-lb-avatar fo-lb-avatar-empty" aria-hidden="true"><Icon name="user" size={18} /></span>
                  <p className="fo-lb-player-meta">
                    {isHost
                      ? (canAddComputers ? 'Waiting for a friend. Share the code, or add a computer.' : 'Waiting for a friend. Share the code.')
                      : 'Waiting for more players…'}
                  </p>
                </li>
              ) : null}
            </ul>
            {me?.role === 'player' ? (
              <div className="fo-lb-char">
                <p className="fo-lb-kicker">Pick your character</p>
                <BuddyPicker value={me.avatar} color={colors[players.indexOf(me) % colors.length]} disabled={!connected}
                  taken={players.filter((p) => p.id !== you).map((p) => p.avatar)} onPick={(id) => { pickAvatar(id); play('click'); }} />
              </div>
            ) : null}
            {isHost && canAddComputers ? (
              <div className="fo-lb-addrow">
                <button
                  type="button"
                  className="fo-lb-btn fo-lb-btn-dashed fo-lb-btn-block"
                  onClick={() => send(msg.addComputer())}
                  disabled={full || !connected}
                  aria-describedby={`${uid}-cpu-help`}
                >
                  <Icon name="cpu" size={18} /> Add computer
                </button>
                <p id={`${uid}-cpu-help`} className="fo-lb-help">
                  {full ? `The room is full (${maxPlayers} seats).` : `Computers take their own turns.${computers ? ` ${computers} in the room.` : ''}`}
                </p>
              </div>
            ) : null}
            {watchers.length ? (
              <p className="fo-lb-watchers"><Icon name="eye" size={16} /> Watching: {watchers.map((w) => w.name).join(', ')}</p>
            ) : null}
          </section>
        </div>

        <div className="fo-lb-col fo-lb-col-b">
          <section className="fo-lb-card fo-lb-enter" style={{ '--d': 3 }} aria-labelledby={`${uid}-rules`}>
            <div className="fo-lb-card-head">
              <h2 id={`${uid}-rules`} className="fo-lb-kicker">House rules</h2>
              {!isHost ? <span className="fo-lb-lock"><Icon name="lock" size={14} /> Host sets these</span> : null}
            </div>
            <div className="fo-lb-rules">
              <Segmented
                legend="Starting cash" icon="coins" name={`${uid}-cash`}
                options={withValue(cashOptions, s.startingCash)} value={s.startingCash}
                onChange={(v) => setSetting('startingCash', v)} disabled={!isHost || !connected}
                render={(v) => money(v)} note={cashNote} spoken={cashMeta ? (v) => `${money(v)}${cashNote(v) ? `, ${cashNote(v)}` : ''}` : undefined}
              />
              <Segmented
                legend="Turn timer" icon="clock" name={`${uid}-timer`}
                options={withValue(timerOptions, s.turnTimer)} value={s.turnTimer}
                onChange={(v) => setSetting('turnTimer', v)} disabled={!isHost || !connected}
                render={timerText} spoken={timerSpoken}
              />
              <details className="more">
                <summary>More rules</summary>
                <Switch
                  id={`${uid}-auctions`} icon="auction" label="Auctions"
                  desc="If a player passes on a ticket, everyone bids for it."
                  checked={!!s.auctions} onChange={(v) => setSetting('auctions', v)} disabled={!isHost || !connected}
                />
                <Switch
                  id={`${uid}-jackpot`} icon="coins" label={`${restName} jackpot`}
                  desc={`Taxes and fees build a pot. Land on ${restName} to collect it.`}
                  checked={!!s.jackpot} onChange={(v) => setSetting('jackpot', v)} disabled={!isHost || !connected}
                />
                <Switch
                  id={`${uid}-autoend`} icon="clock" label="Auto end turn"
                  desc="Your turn ends by itself 3 seconds after your move is settled. Tap Wait for more time."
                  checked={s.autoEndTurn !== false} onChange={(v) => setSetting('autoEndTurn', v)} disabled={!isHost || !connected}
                />
                {ROOM_SWITCHES.map((r) => (
                  <Switch
                    key={r.key} id={`${uid}-${r.key}`} icon={r.key === 'testMode' ? 'dice' : 'coins'} label={r.title} desc={r.text}
                    checked={!!s[r.key]} onChange={(v) => setSetting(r.key, v)} disabled={!isHost || !connected}
                  />
                ))}
              </details>
              {s.testMode ? (
                <p className="fo-lb-testmode" role="note"><strong>TEST MODE ON.</strong> The host can pick the dice; every pick is shown to everyone. This game will not count in history or the leaderboard.</p>
              ) : null}
              <details className="more">
                <summary>Startup rules ({HOUSE_RULES.filter((r) => s[r.key] !== false).length} of {HOUSE_RULES.length} on)</summary>
                {HOUSE_RULES.map((r) => (
                  <Switch
                    key={r.key} id={`${uid}-${r.key}`} icon="coins" label={r.title} desc={r.text}
                    checked={s[r.key] !== false} onChange={(v) => setSetting(r.key, v)} disabled={!isHost || !connected}
                  />
                ))}
              </details>
              <details className="more">
                <summary>Loans and bank ({MONEY_RULES.filter((r) => (s[r.key] === undefined ? r.on : s[r.key] !== false)).length} of {MONEY_RULES.length} on)</summary>
                <p className="fo-lb-help">The VC loan's limit and interest-only rounds, loans between players, and a bank with limited money.</p>
                {MONEY_RULES.map((r) => (
                  <Switch
                    key={r.key} id={`${uid}-${r.key}`} icon="coins" label={r.title} desc={r.text}
                    checked={s[r.key] === undefined ? r.on : s[r.key] !== false} onChange={(v) => setSetting(r.key, v)} disabled={!isHost || !connected}
                  />
                ))}
              </details>
              <details className="more">
                <summary>Investing ({INVEST_RULES.filter((r) => (s[r.key] === undefined ? r.on : s[r.key] !== false)).length} of {INVEST_RULES.length} on)</summary>
                <p className="fo-lb-help">Buy shares in other players&apos; built companies, like an IPO in real life.</p>
                {INVEST_RULES.map((r) => (
                  <Switch
                    key={r.key} id={`${uid}-${r.key}`} icon="coins" label={r.title} desc={r.text}
                    checked={s[r.key] === undefined ? r.on : s[r.key] !== false} onChange={(v) => setSetting(r.key, v)} disabled={!isHost || !connected}
                  />
                ))}
              </details>
              <details className="more">
                <summary>Fair play ({FAIR_RULES.filter((r) => (s[r.key] === undefined ? r.on : s[r.key] !== false)).length} of {FAIR_RULES.length} on)</summary>
                <p className="fo-lb-help">Catch-up rules, so one player cannot run away with the game.</p>
                {FAIR_RULES.map((r) => (
                  <Switch
                    key={r.key} id={`${uid}-${r.key}`} icon="coins" label={r.title} desc={r.text}
                    checked={s[r.key] === undefined ? r.on : s[r.key] !== false} onChange={(v) => setSetting(r.key, v)} disabled={!isHost || !connected}
                  />
                ))}
              </details>
            </div>
          </section>

          <div className="fo-lb-startbar fo-lb-enter" style={{ '--d': 4 }}>
            {isHost ? (
              <>
                <button type="button" className="fo-lb-btn fo-lb-btn-primary fo-lb-btn-block fo-lb-btn-lg" onClick={start} disabled={!canStart || starting} aria-busy={starting || undefined} aria-describedby={`${uid}-start-help`}>
                  {starting ? <Spinner /> : <Icon name="play" size={18} />}
                  {starting ? 'Starting…' : players.length >= 2 ? `Start game with ${players.length}` : 'Start game'}
                </button>
                <p id={`${uid}-start-help`} className="fo-lb-help fo-lb-center">
                  {need > 0 ? `Needs ${need} more player${need > 1 ? 's' : ''} to start.` : 'Everyone ready? Rules lock when the game starts.'}
                </p>
              </>
            ) : (
              <p className="fo-lb-waiting" role="status">
                <span className="fo-lb-pulse" aria-hidden="true" />
                {me && me.role === 'spectator'
                  ? `You are watching. ${host ? host.name : 'The host'} starts the game.`
                  : `Waiting for ${host ? host.name : 'the host'} to start the game.`}
              </p>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
