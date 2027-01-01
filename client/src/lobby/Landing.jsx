// Landing: name, Create room, Join with code, Watch. Sends protocol messages through `send`; owns no socket.
import { useId, useRef, useState } from 'react';
import { Icon } from './icons.jsx';
import { Logo, Spinner, PLAYER_COLORS, makeMoney, inkOn } from './parts.jsx';
import { msg, cleanCode, lobbyErrorKind, CODE_LENGTH, MAX_PLAYERS } from './protocol.js';

const NAME_MAX = 18; // server cleanName() keeps 18 characters

// the board's four colour groups (theme v0.4): red, blue, green, yellow
const SET_STRIP = ['#FF5A36', '#3D5AFE', '#1FAF6E', '#FFE600'];
// Decorative deed cards (laptop only). Made-up companies, not board squares.
const DEEDS = [
  { set: 'Red', name: 'Ramen Labs', price: 60, rent: 4, color: '#FF5A36' },
  { set: 'Yellow', name: 'Orbit Pay', price: 220, rent: 18, color: '#FFE600' },
  { set: 'Blue', name: 'Quanta Cloud', price: 400, rent: 50, color: '#3D5AFE' },
];

function DeedFan({ money }) {
  return (
    <div className="fo-lb-deck" aria-hidden="true">
      {DEEDS.map((d, i) => (
        <div key={d.name} className="fo-lb-deed" style={{ '--c': d.color, '--i': i, '--ink': inkOn(d.color) }}>
          <div className="fo-lb-deed-band"><span>{d.set}</span></div>
          <p className="fo-lb-deed-name">{d.name}</p>
          <dl className="fo-lb-deed-rows">
            <dt>Price</dt><dd>{money(d.price)}</dd>
            <dt>Rent</dt><dd>{money(d.rent)}</dd>
            <dt>With HQ</dt><dd>{money(d.rent * 50)}</dd>
          </dl>
        </div>
      ))}
    </div>
  );
}

/**
 * @param {object} p
 * @param {(m:object)=>void} p.send             sends one protocol message (see protocol.js)
 * @param {string} [p.initialName]              e.g. localStorage 'folonomy:name'
 * @param {string} [p.initialCode]              e.g. the ?room= code from a shared link: Join becomes the main button
 * @param {(name:string)=>void} [p.onNameChange] to remember the name
 * @param {null|'create'|'join'|'watch'} [p.pending] the request in flight (shows a spinner, blocks double sends)
 * @param {string|{message:string,code?:string}} [p.error] the last server error, shown inline
 * @param {boolean} [p.connected=true]          false while the socket is (re)connecting
 * @param {string} [p.pitch]
 * @param {string} [p.currency] [p.locale]  money format for the decorative cards (theme.currency, 'en-IN')
 */
export default function Landing({
  send, initialName = '', initialCode = '', onNameChange, pending = null, error = null, connected = true,
  pitch = 'Buy startups, build offices, outlast your friends. One phone each.', currency = '₹', locale = 'en-IN',
}) {
  const uid = useId();
  const [name, setName] = useState(initialName);
  const [code, setCode] = useState(cleanCode(initialCode));
  const [fieldErr, setFieldErr] = useState({ name: '', code: '' });
  const nameRef = useRef(null);
  const codeRef = useRef(null);
  const invited = cleanCode(initialCode).length === CODE_LENGTH;
  const busy = !!pending || !connected;

  // A server error stays on screen until the person edits a field (the parent may keep passing the same object).
  const [dismissed, setDismissed] = useState(null);
  const live = error && error !== dismissed ? error : null;
  const kind = lobbyErrorKind(live);
  const serverMsg = live ? (typeof live === 'string' ? live : live.message) : '';
  // Name problems from the server point at the name field.
  const nameServerErr = kind === 'name_taken' || kind === 'name_required' ? serverMsg : '';
  const bannerErr = serverMsg && !nameServerErr ? serverMsg : '';

  function submit(mode) {
    if (busy) return;
    const n = name.replace(/\s+/g, ' ').trim();
    const next = { name: '', code: '' };
    if (!n) next.name = 'Type your name first.';
    if (mode !== 'create' && code.length !== CODE_LENGTH) {
      next.code = code ? `Room codes have ${CODE_LENGTH} letters.` : 'Type the room code your host shared.';
    }
    setFieldErr(next);
    if (next.name) { nameRef.current?.focus(); return; }
    if (next.code) { codeRef.current?.focus(); return; }
    onNameChange?.(n);
    if (mode === 'create') send(msg.create(n));
    else if (mode === 'join') send(msg.join(n, code));
    else send(msg.watch(n, code));
  }

  const nameError = fieldErr.name || nameServerErr;
  const createBtn = (
    <button type="submit" value="create" className={`fo-lb-btn ${invited ? 'fo-lb-btn-quiet' : 'fo-lb-btn-primary'} fo-lb-btn-block`} disabled={busy} aria-busy={pending === 'create' || undefined}>
      {pending === 'create' ? <Spinner /> : <Icon name="plus" size={18} />} Create a room
    </button>
  );

  return (
    <main className="fo-lb fo-lb-landing">
      <section className="fo-lb-hero fo-lb-enter" aria-labelledby={`${uid}-title`}>
        <h1 id={`${uid}-title`} className="fo-lb-title"><Logo size="lg" /></h1>
        <p className="fo-lb-pitch">{pitch}</p>
        <ul className="fo-lb-strip" aria-hidden="true">
          {SET_STRIP.map((c, i) => <li key={c} style={{ '--c': c, '--i': i }} />)}
        </ul>
        <ul className="fo-lb-facts">
          <li><Icon name="lock" size={16} /> Private rooms, no sign-up</li>
          <li><Icon name="users" size={16} /> 2 to {MAX_PLAYERS} players, computers welcome</li>
        </ul>
        <DeedFan money={makeMoney(currency, locale)} />
      </section>

      <form
        className="fo-lb-card fo-lb-form fo-lb-enter"
        style={{ '--d': 1 }}
        noValidate
        onSubmit={(e) => { e.preventDefault(); submit(e.nativeEvent.submitter?.value || (invited ? 'join' : 'create')); }}
        aria-describedby={bannerErr ? `${uid}-err` : undefined}
      >
        {invited ? (
          <p className="fo-lb-invite"><Icon name="enter" size={18} /> You are invited to room <b className="fo-lb-mono">{code}</b></p>
        ) : null}

        {bannerErr ? (
          <p id={`${uid}-err`} className="fo-lb-banner" role="alert"><Icon name="alert" size={18} /> {bannerErr}</p>
        ) : null}
        {!connected ? (
          <p className="fo-lb-banner fo-lb-banner-info" role="status"><Spinner size={16} /> Connecting to the game server…</p>
        ) : null}

        <div className="fo-lb-field">
          <label htmlFor={`${uid}-name`} className="fo-lb-label">Your name</label>
          <input
            ref={nameRef}
            id={`${uid}-name`}
            className="fo-lb-input"
            value={name}
            maxLength={NAME_MAX}
            autoComplete="nickname"
            autoCapitalize="words"
            spellCheck={false}
            enterKeyHint={invited ? 'go' : 'done'}
            placeholder="What should friends call you?"
            aria-invalid={nameError ? 'true' : undefined}
            aria-describedby={nameError ? `${uid}-name-err` : undefined}
            onChange={(e) => { setName(e.target.value); setDismissed(error); if (fieldErr.name) setFieldErr((f) => ({ ...f, name: '' })); }}
          />
          {nameError ? <p id={`${uid}-name-err`} className="fo-lb-field-err"><Icon name="alert" size={15} /> {nameError}</p> : null}
        </div>

        {invited ? null : createBtn}

        <div className="fo-lb-or" role="separator"><span>{invited ? 'Join this room' : 'or join a friend'}</span></div>

        <div className="fo-lb-field">
          <label htmlFor={`${uid}-code`} className="fo-lb-label">Room code</label>
          <input
            ref={codeRef}
            id={`${uid}-code`}
            className="fo-lb-input fo-lb-code-input"
            value={code}
            maxLength={CODE_LENGTH}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            enterKeyHint="go"
            placeholder="ABCD"
            aria-invalid={fieldErr.code ? 'true' : undefined}
            aria-describedby={`${uid}-code-help${fieldErr.code ? ` ${uid}-code-err` : ''}`}
            onChange={(e) => { setCode(cleanCode(e.target.value)); if (!nameServerErr) setDismissed(error); if (fieldErr.code) setFieldErr((f) => ({ ...f, code: '' })); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit('join'); } }}
          />
          <p id={`${uid}-code-help`} className="fo-lb-help">{CODE_LENGTH} letters, from your host’s screen or link.</p>
          {fieldErr.code ? <p id={`${uid}-code-err`} className="fo-lb-field-err"><Icon name="alert" size={15} /> {fieldErr.code}</p> : null}
        </div>

        <div className="fo-lb-row">
          <button type="submit" value="join" className={`fo-lb-btn ${invited ? 'fo-lb-btn-primary' : 'fo-lb-btn-secondary'}`} disabled={busy} aria-busy={pending === 'join' || undefined}>
            {pending === 'join' ? <Spinner /> : <Icon name="enter" size={18} />} Join
          </button>
          <button type="submit" value="watch" className="fo-lb-btn fo-lb-btn-ghost" disabled={busy} aria-busy={pending === 'watch' || undefined}>
            {pending === 'watch' ? <Spinner /> : <Icon name="eye" size={18} />} Watch
          </button>
        </div>

        {invited ? (
          <>
            <div className="fo-lb-or" role="separator"><span>or start your own</span></div>
            {createBtn}
          </>
        ) : null}
      </form>
      <span className="fo-lb-sr" aria-live="polite">{pending ? 'Working on it…' : ''}</span>
      <div className="fo-lb-glow" aria-hidden="true" style={{ '--g1': PLAYER_COLORS[0], '--g2': PLAYER_COLORS[1] }} />
    </main>
  );
}
