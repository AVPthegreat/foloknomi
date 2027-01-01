// Profile (/u/:id), leaderboard, rules and the 404 page.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { getProfile, getLeaderboard, pct, useAccount, signOut } from '../api.js';
import { THEME, money } from '../theme.js';
import { Page, UserAvatar, Loading, formatDate, ordinal } from './bits.jsx';

export function Profile() {
  const { id } = useParams();
  const { user: me } = useAccount();
  const nav = useNavigate();
  const [p, setP] = useState(null);
  useEffect(() => {
    let alive = true;
    getProfile(id).then((r) => { if (alive) setP(r); });
    return () => { alive = false; };
  }, [id]);
  if (!p) return <Page title="Profile"><Loading text="Loading the profile…" /></Page>;
  if (!p.ok) {
    return (
      <Page title="Profile">
        <section className="box narrow">
          <h1 className="h3">{p.status === 404 ? 'No such player' : 'Profile not available'}</h1>
          <p className="muted">{p.status === 404 ? 'This player has not signed in to Folonomy, or the link is wrong.' : 'The server did not answer. Try again in a moment.'}</p>
          <Link className="btn" to="/leaderboard">See the leaderboard</Link>
        </section>
      </Page>
    );
  }
  const mine = me && me.id === p.user.id;
  return (
    <Page title={p.user.name}>
      <section className="profile-head">
        <UserAvatar user={p.user} size={64} />
        <div>
          <p className="eyebrow">{mine ? 'Your profile' : 'Player'}</p>
          <h1 className="h2 h2-sm">{p.user.name}</h1>
          {p.user.memberSince || p.stats.streak ? (
            <p className="muted small">{p.user.memberSince ? `Playing since ${formatDate(p.user.memberSince)}` : ''}{p.user.memberSince && p.stats.streak ? ' · ' : ''}{p.stats.streak ? `${p.stats.streak} win${p.stats.streak > 1 ? 's' : ''} in a row` : ''}</p>
          ) : null}
        </div>
        {mine ? <button type="button" className="btn btn-sm profile-signout" onClick={async () => { await signOut(); nav('/'); }}>Sign out</button> : null}
      </section>
      <dl className="stats stats-wide" aria-label="Record">
        <div><dt>Games</dt><dd className="num">{p.stats.games}</dd></div>
        <div><dt>Wins</dt><dd className="num">{p.stats.wins}</dd></div>
        <div><dt>Win rate</dt><dd className="num">{pct(p.stats.winRate)}</dd></div>
        <div><dt>Best net worth</dt><dd className="num">{money(p.stats.bestNetWorth)}</dd></div>
      </dl>
      <h2 className="h3 section-title">{p.games.length ? `Last ${p.games.length} game${p.games.length > 1 ? 's' : ''}` : 'Games'}</h2>
      {p.games.length ? (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">The last {p.games.length} games of {p.user.name}</caption>
            <thead><tr><th scope="col">Date</th><th scope="col">Result</th><th scope="col">Players</th><th scope="col" className="r">Net worth</th></tr></thead>
            <tbody>
              {p.games.map((g, i) => {
                const count = Array.isArray(g.players) ? g.players.length : Number(g.players) || 0;
                const names = Array.isArray(g.players) ? g.players.map((x) => (typeof x === 'string' ? x : x.name)).join(', ') : count ? `${count} players` : '';
                return (
                  <tr key={g.id || `${g.code}-${g.endedAt || i}`}>
                    <td>{formatDate(g.endedAt || g.ended || g.date)}</td>
                    <td>{g.won || g.place === 1 ? <span className="tag tag-win">Won</span> : g.place ? `${ordinal(g.place)}${count ? ` of ${count}` : ''}${g.bankrupt ? ', bankrupt' : ''}` : 'Played'}{g.endedEarly ? <span className="muted small"> · ended early</span> : null}</td>
                    <td>{names}</td>
                    <td className="r num">{g.netWorth != null ? money(g.netWorth) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">{mine ? 'No finished games yet. Start a room and play one.' : 'No finished games yet.'}</p>}
    </Page>
  );
}

const BOARDS = [
  ['wins', 'Most wins', 'Ranked by wins, then win rate.'],
  ['winRate', 'Win rate', 'Best win rate among players with at least 3 finished games.'],
  ['bestNetWorth', 'Net worth', 'The highest final net worth in any one game.'],
];

export function Leaderboard() {
  const [r, setR] = useState(null);
  const [which, setWhich] = useState('wins');
  useEffect(() => {
    let alive = true;
    getLeaderboard().then((x) => { if (alive) setR(x); });
    return () => { alive = false; };
  }, []);
  const rows = r && r.ok ? r[which] : [];
  const info = BOARDS.find((b) => b[0] === which);
  return (
    <Page title="Leaderboard">
      <p className="eyebrow">Signed-in players, top 20</p>
      <h1 className="h2 h2-sm">Leaderboard</h1>
      <div className="seg" role="group" aria-label="Rank by">
        {BOARDS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={which === k} className="seg-btn" onClick={() => setWhich(k)}>{label}</button>
        ))}
      </div>
      <p className="muted small">{info[2]} Play while signed in to appear here.</p>
      {!r ? <Loading text="Loading the leaderboard…" /> : !r.ok ? (
        <p className="err" role="alert">The leaderboard is not available right now. Try again in a moment.</p>
      ) : !rows.length ? <p className="muted">Nobody here yet. Finish a game while signed in to take the first spot.</p> : (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Leaderboard: {info[1]}</caption>
            <thead><tr><th scope="col" className="r">#</th><th scope="col">Player</th><th scope="col" className="r">Games</th><th scope="col" className="r">Wins</th><th scope="col" className="r">Win rate</th><th scope="col" className="r hide-sm">Best net worth</th></tr></thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={row.user.id}>
                  <td className="r num">{i + 1}</td>
                  <td><Link className="player-link" to={`/u/${encodeURIComponent(row.user.id)}`}><UserAvatar user={row.user} size={24} /><span>{row.user.name}</span></Link></td>
                  <td className="r num">{row.games}</td>
                  <td className="r num">{row.wins}</td>
                  <td className="r num">{pct(row.winRate)}</td>
                  <td className="r num hide-sm">{money(row.bestNetWorth)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}

// The theme's full rules text: lines in capitals are headings, blank lines split paragraphs.
export function Rules() {
  const text = THEME.rulesText || '';
  const lines = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  // a heading sits on its own first line, directly above its text: split it off
  const blocks = lines.flatMap((b) => { const k = b.indexOf('\n'); const h = b.slice(0, k); return k > 0 && h.length < 70 && h === h.toUpperCase() && /[A-Z]/.test(h) ? [h, b.slice(k + 1)] : [b]; });
  const isHead = (b) => !b.includes('\n') && b.length < 70 && b === b.toUpperCase() && /[A-Z]/.test(b);
  if (blocks.length && isHead(blocks[0])) blocks.shift(); // the title line; the page has its own
  const isList = (b) => b.split('\n').length > 1 && b.split('\n').every((l) => /^\s*([-*•]|\d+[.)])\s/.test(l));
  const sections = [];
  for (const b of blocks) {
    if (isHead(b) || !sections.length) sections.push({ head: isHead(b) ? b : 'THE GAME', body: isHead(b) ? [] : [b] });
    else sections[sections.length - 1].body.push(b);
  }
  return (
    <Page title="Rules">
      <p className="eyebrow">How to play</p>
      <h1 className="h2 h2-sm">The rules</h1>
      {!blocks.length ? <p className="muted">The rules are not available from this server.</p> : (
        <article className="rules">
          {sections.map((sec, i) => (
            <details key={sec.head} className="more" open={i < 3}>
              <summary><h2 className="h3">{sentence(sec.head)}</h2></summary>
              {sec.body.map((b, k) => (isList(b)
                ? <ul key={k}>{b.split('\n').map((l) => <li key={l}>{l.replace(/^\s*([-*•]|\d+[.)])\s/, '')}</li>)}</ul>
                : <p key={k}>{b}</p>))}
            </details>
          ))}
        </article>
      )}
    </Page>
  );
}
const sentence = (s) => s.charAt(0) + s.slice(1).toLowerCase().replace(/\bfolonomy\b/g, 'Folonomy');

export function NotFound() {
  return (
    <Page title="Page not found">
      <section className="box narrow">
        <p className="eyebrow">404</p>
        <h1 className="h2 h2-sm">Page not found</h1>
        <p className="muted">There is nothing at this address. Room links look like <span className="mono">/r/ABCD</span>.</p>
        <div className="btn-row"><Link className="btn btn-primary" to="/">Go home</Link><Link className="btn" to="/rules">Read the rules</Link></div>
      </section>
    </Page>
  );
}
