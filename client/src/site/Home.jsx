// "/": start a room, join one by code, sign in, and your record at a glance.
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useNet, send, savedName, saveName, clearProblem } from '../net.js';
import { useAccount, getProfile, pct } from '../api.js';
import { THEME, money } from '../theme.js';
import GoogleButton from '../GoogleButton.jsx';
import { Page, UserAvatar } from './bits.jsx';

const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

export default function Home() {
  const net = useNet();
  const { user, status, clientId, rooms } = useAccount();
  const nav = useNavigate();
  const uid = useId();
  const [name, setName] = useState(() => savedName());
  const [code, setCode] = useState(() => cleanCode(new URLSearchParams(location.search).get('room')));
  const [want, setWant] = useState(null); // 'create' | 'join' | 'watch' sent from this page
  const [nameErr, setNameErr] = useState(null);
  const [codeErr, setCodeErr] = useState(null);
  const shownName = user ? user.name : name;
  const connected = net.status === 'open';

  // Old share links (/?room=ABCD) open the room page.
  useEffect(() => {
    const c = cleanCode(new URLSearchParams(location.search).get('room'));
    if (c.length === 4) nav(`/r/${c}`, { replace: true });
  }, [nav]);

  // Once the server puts you in the room you asked for, go to its page.
  useEffect(() => {
    if (want && net.room) nav(`/r/${net.room.code}`);
  }, [want, net.room, nav]);

  const serverError = want && net.problem && net.problem.t === 'error' ? net.problem.message : null;
  const needsSignIn = want && net.problem && net.problem.code === 'signin';

  const go = (mode) => {
    const n = shownName.trim();
    setNameErr(null); setCodeErr(null); clearProblem();
    if (!n) { setNameErr('Type the name your friends will see.'); document.getElementById(`${uid}-name`)?.focus(); return; }
    if (!user && n.length > 16) { setNameErr('Use 16 characters or fewer.'); return; }
    if (mode !== 'create' && code.length !== 4) { setCodeErr('Room codes are 4 letters.'); document.getElementById(`${uid}-code`)?.focus(); return; }
    if (!user) saveName(n);
    setWant(mode);
    if (mode === 'create') send({ t: 'create', name: n });
    else send({ t: 'join', name: n, code, ...(mode === 'watch' ? { spectator: true } : {}) });
  };

  const pending = !!net.pending;
  return (
    <Page>
      {net.room ? (
        <p className="notice" role="status">
          You are in room <b translate="no">{net.room.code}</b>{net.room.game ? ' and the game is on' : ''}. <Link className="link" to={`/r/${net.room.code}`}>Back to the {net.room.game ? 'game' : 'room'}</Link>
        </p>
      ) : null}

      {!net.room && user && rooms?.length ? (
        <section className="notice" aria-label="Your open rooms">
          <p className="small"><b>Your open rooms</b></p>
          <ul className="room-list">
            {rooms.map((r) => (
              <li key={r.code}>
                <span className="mono">{r.code}</span>
                <span className="muted small">{r.role === 'spectator' ? 'watching' : r.started ? 'game on' : 'in the lobby'}</span>
                <Link className="btn btn-sm" to={`/r/${r.code}`}>{r.started && r.role !== 'spectator' ? 'Take your seat' : 'Open'}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="hero">
        <p className="eyebrow">A board game for friends, one phone each</p>
        <h1 className="h1">Buy the companies. <span className="grad">Collect the rent.</span></h1>
        <p className="lede">{THEME.tagline || 'Roll, buy, trade and build until one founder is left standing.'}</p>
      </section>

      <div className="home-grid">
        <section className="box" aria-labelledby={`${uid}-play`}>
          <h2 id={`${uid}-play`} className="h3">Play</h2>
          <form className="form" onSubmit={(e) => {
            e.preventDefault();
            // Enter in the code box joins; Enter in the name box (or the Create button) creates.
            const inCode = document.activeElement?.id === `${uid}-code`;
            go(inCode ? 'join' : e.nativeEvent.submitter?.value || 'create');
          }} noValidate>
            {user ? (
              <p className="playing-as"><UserAvatar user={user} size={28} /> <span>You play as <b>{user.name}</b></span></p>
            ) : (
              <div className="field">
                <label htmlFor={`${uid}-name`}>Your name</label>
                <input id={`${uid}-name`} className="input" value={shownName} maxLength={16} autoComplete="nickname" spellCheck={false}
                  onChange={(e) => setName(e.target.value)} aria-invalid={nameErr ? 'true' : undefined} aria-describedby={nameErr ? `${uid}-name-err` : undefined} />
                {nameErr ? <p id={`${uid}-name-err`} className="err small">{nameErr}</p> : null}
              </div>
            )}
            <button type="submit" value="create" className="btn btn-primary btn-block" disabled={pending || !connected} aria-busy={net.pending === 'create' || undefined}>
              {net.pending === 'create' ? 'Creating…' : 'Create a room'}
            </button>
            <div className="or" role="separator"><span>or join a friend</span></div>
            <div className="field">
              <label htmlFor={`${uid}-code`}>Room code</label>
              <input id={`${uid}-code`} className="input input-code" value={code} inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false}
                placeholder="ABCD" maxLength={4} onChange={(e) => setCode(cleanCode(e.target.value))}
                aria-invalid={codeErr ? 'true' : undefined} aria-describedby={codeErr ? `${uid}-code-err` : `${uid}-code-help`} />
              {codeErr ? <p id={`${uid}-code-err`} className="err small">{codeErr}</p> : <p id={`${uid}-code-help`} className="muted small">The host sees it at the top of their room.</p>}
            </div>
            <div className="btn-row">
              <button type="submit" value="join" className="btn" disabled={pending || !connected} aria-busy={net.pending === 'join' || undefined}>{net.pending === 'join' ? 'Joining…' : 'Join'}</button>
              <button type="submit" value="watch" className="btn btn-quiet" disabled={pending || !connected}>Watch</button>
            </div>
            {serverError ? <p className="err" role="alert">{serverError}</p> : null}
            {needsSignIn && clientId ? <GoogleButton /> : null}
            {!connected ? <p className="muted small" role="status">Connecting to the game server…</p> : null}
          </form>
        </section>

        <section className="box" aria-labelledby={`${uid}-acct`} id="signin">
          {user ? <YourRecord user={user} titleId={`${uid}-acct`} /> : status !== 'ready' ? (
            <p id={`${uid}-acct`} className="muted small" role="status">Checking your sign-in…</p>
          ) : clientId ? (
            <>
              <h2 id={`${uid}-acct`} className="h3">Keep your record</h2>
              <p className="muted">Sign in to save your games, wins and best net worth, and to appear on the leaderboard. Guests can play without signing in.</p>
              <GoogleButton />
            </>
          ) : (
            <>
              <h2 id={`${uid}-acct`} className="h3">How a game goes</h2>
              <ol className="steps">
                <li>One of you creates a room and shares the 4-letter code or the link.</li>
                <li>Everyone joins on their own phone. The host can add computer players.</li>
                <li>Roll, buy companies, collect rent, trade and build. The last founder with money wins.</li>
              </ol>
            </>
          )}
          <hr className="rule" />
          <h3 className="h4">New to the game?</h3>
          <p className="muted small">Two to eight players. Everyone starts with {money(THEME.startingCash || 1500)}. Read the <Link className="link" to="/rules">full rules</Link>.</p>
        </section>
      </div>
    </Page>
  );
}

function YourRecord({ user, titleId }) {
  const [p, setP] = useState(null);
  useEffect(() => {
    let alive = true;
    getProfile(user.id).then((r) => { if (alive) setP(r); });
    return () => { alive = false; };
  }, [user.id]);
  return (
    <>
      <div className="me-row">
        <UserAvatar user={user} size={40} />
        <div>
          <h2 id={titleId} className="h3">{user.name}</h2>
          <Link className="link small" to={`/u/${encodeURIComponent(user.id)}`}>Your profile</Link>
        </div>
      </div>
      {!p ? <p className="muted small" role="status">Loading your record…</p> : !p.ok ? (
        <p className="muted small">Your record is not available right now.</p>
      ) : (
        <dl className="stats">
          <div><dt>Games</dt><dd className="num">{p.stats.games}</dd></div>
          <div><dt>Wins</dt><dd className="num">{p.stats.wins}</dd></div>
          <div><dt>Win rate</dt><dd className="num">{pct(p.stats.winRate)}</dd></div>
          <div><dt>Best net worth</dt><dd className="num">{money(p.stats.bestNetWorth)}</dd></div>
        </dl>
      )}
    </>
  );
}
