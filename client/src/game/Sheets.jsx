// Sheets over the game: a square explained, the board guide, the end-game vote, and the paused banner.
// Presentational: content comes from squareInfo.js and protocol.js.
import { useEffect, useRef } from 'react';
import { Icon, iconForType } from '../ui/icons.jsx';
import BrandLogo from '../logos/BrandLogo.jsx';
import { Modal, useNow } from '../bits.jsx';
import { SQUARES } from '../theme.js';
import { squareInfo, boardGuide } from './squareInfo.js';
import { voteEnd, unpauseGame } from './protocol.js';

// ---------- a square, explained ----------
export function SquareSheet({ g, i, you, onClose, onGuide, children }) {
  const open = i != null;
  const info = open ? squareInfo(g, i, you) : null;
  const sq = open ? SQUARES[i] : null;
  const mark = sq?.brand ? <BrandLogo brand={sq.brand.startsWith('name:') ? null : sq.brand} name={sq.name} className="sq-sheet-logo" />
    : sq ? <Icon name={iconForType(sq.type) || 'go'} size={22} className="sq-sheet-icon" /> : null;
  return (
    <Modal open={open} onClose={onClose} title={info ? info.title : ''}>
      {info ? (
        <div className="sq-sheet" style={info.band ? { '--band': info.band } : undefined} data-band={info.band ? 'true' : undefined}>
          <div className="sq-sheet-head">
            <span className="sq-sheet-mark" aria-hidden="true">{mark}</span>
            <div>
              <p className="sq-sheet-type">{info.typeLabel}</p>
              <p className="sq-sheet-lead">
                {info.owner ? <span className="fo-dot" style={{ background: info.owner.color }} aria-hidden="true" /> : null}
                {info.lead}
              </p>
            </div>
          </div>
          {info.status ? <p className="sq-sheet-status">{info.status}</p> : null}
          {info.table ? (
            <table className="sq-table">
              <caption>{info.table.caption}</caption>
              <tbody>
                {info.table.rows.map((r) => (
                  <tr key={r.label} aria-current={r.on ? 'true' : undefined}>
                    <th scope="row">{r.label}{r.on ? <span className="sq-now"> · now</span> : null}</th>
                    <td className="fo-num">{r.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <details className="more" open={info.table ? undefined : true}>
          <summary>How it works</summary>
          {info.points.length ? <ul className="sq-points">{info.points.map((p) => <li key={p}>{p}</li>)}</ul> : null}
          {info.facts.length ? (
            <dl className="sq-facts">
              {info.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="fo-num">{v}</dd></div>)}
            </dl>
          ) : null}
          </details>
          {info.here.length ? <p className="muted small">Here now: {info.here.join(', ')}</p> : null}
          {children}
          <p className="small sq-guide-link"><button type="button" className="link-btn" onClick={onGuide}>Board guide: every kind of square</button></p>
        </div>
      ) : null}
    </Modal>
  );
}

// ---------- the board guide (first game) ----------
export function BoardGuide({ open, g, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title="Board guide">
      <p className="muted small">Tap any square on the board to see its rent, costs and owner.</p>
      <ul className="guide-list">
        {boardGuide(g).map((r) => (
          <li key={r.title}>
            <span className="guide-icon" aria-hidden="true"><Icon name={r.icon} size={20} /></span>
            <span><b>{r.title}</b><span className="guide-text">{r.text}</span></span>
          </li>
        ))}
      </ul>
      <p className="small"><a className="link" href="/rules" target="_blank" rel="noopener">The full rules</a></p>
    </Modal>
  );
}

// ---------- end-game vote ----------
const RING = 2 * Math.PI * 22;
export function VoteRing({ deadline, startedAt, skew, total = 60000 }) {
  const now = useNow(!!deadline, 250);
  if (!deadline) return null;
  const left = Math.max(0, deadline - skew - now);
  const span = startedAt ? Math.max(1000, deadline - startedAt) : total;
  const frac = Math.min(1, left / span);
  const secs = Math.ceil(left / 1000);
  return (
    <span className="vote-ring" role="timer" aria-label={`${secs} seconds left to vote`}>
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="28" cy="28" r="22" className="vote-ring-track" />
        <circle cx="28" cy="28" r="22" className="vote-ring-bar" strokeDasharray={RING} strokeDashoffset={RING * (1 - frac)} />
      </svg>
      <span className="vote-ring-num fo-num">{secs}</span>
    </span>
  );
}

export function EndVoteSheet({ vote, you, room, skew, onHide }) {
  const g = room.game;
  const mine = vote.by === you;
  const name = (id) => (id === you ? 'You' : g.players.find((p) => p.id === id)?.name || room.members.find((m) => m.id === id)?.name || 'Someone');
  const waiting = vote.voters.filter((id) => !vote.yes.includes(id) && id !== vote.by);
  const firstBtn = useRef(null);
  useEffect(() => { firstBtn.current?.focus({ preventScroll: true }); }, []);
  return (
    <Modal open onClose={onHide} title={mine ? 'You asked to end the game' : `${vote.byName} wants to end the game`}
      footer={vote.youCan ? (
        <>
          <button type="button" className="btn" onClick={() => voteEnd(false)}>Keep playing</button>
          <button ref={firstBtn} type="button" className="btn btn-primary" onClick={() => voteEnd(true)}>End the game</button>
        </>
      ) : <button type="button" className="btn" onClick={onHide}>Close</button>}>
      <div className="vote-head">
        <VoteRing deadline={vote.deadline} startedAt={vote.startedAt} skew={skew} />
        <p>If everyone says yes, the game ends now and the highest net worth wins. One "keep playing", or no answer from everyone within a minute, and the game goes on.</p>
      </div>
      <ul className="vote-list" aria-label="Votes">
        {vote.voters.map((id) => {
          const yes = vote.yes.includes(id) || id === vote.by;
          return (
            <li key={id} data-vote={yes ? 'yes' : 'wait'}>
              <span className="fo-dot" style={{ background: g.players.find((p) => p.id === id)?.color }} aria-hidden="true" />
              <span className="fo-truncate">{name(id)}</span>
              <span className="vote-state">{yes ? 'End it' : 'Deciding…'}</span>
            </li>
          );
        })}
      </ul>
      <p className="muted small">Computers count as yes.{vote.youVoted && waiting.length ? ` Waiting for ${waiting.map(name).join(', ')}.` : ''}</p>
      {!vote.youCan && !vote.youVoted ? <p className="muted small">Only players who were here when the vote started answer it.</p> : null}
    </Modal>
  );
}

// ---------- paused ----------
export function PausedBanner({ paused, who, isHost }) {
  return (
    <div className="paused" role="status">
      <Icon name="clock" size={20} />
      <div className="paused-text">
        <p className="paused-title">Game paused{paused.byName ? ` by ${paused.byName}` : ''} and saved</p>
        <p className="paused-sub">
          {who.back.length ? <>Back: <b>{who.back.join(', ')}</b>. </> : null}
          {who.away.length ? <>Waiting for {who.away.join(', ')}. </> : 'Everyone is here. '}
          Anyone can come back with the room link.
        </p>
      </div>
      {isHost ? <button type="button" className="btn btn-primary btn-sm" onClick={unpauseGame}>Resume game</button> : null}
    </div>
  );
}
