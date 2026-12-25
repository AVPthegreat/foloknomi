// WinnerScreen: the game is over. The winner, the final ranking with net worth (cash + mortgage value of
// unmortgaged property + half the cost of offices, the engine's netWorth), and Play again / Leave.
//
// Show it when: game.phase === 'over' (game.winner is the winner's id).
//
// Ranking: the winner first, then players by when they went bankrupt (last out ranks higher), read from the
// game log ("<name> is bankrupt"). The snapshot keeps the last 80 log lines, so in a very long game the
// earliest exits may be missing; pass `order` (ids, best first) if the app tracks exits itself.
//
// Props
//   game, theme, you   room.game, shared/theme.js, your member id
//   order              optional ranking override: player ids, best first
//   isHost             show Play again as the host's button
//   onPlayAgain()      the server has NO rematch message yet ('start' refuses once room.game exists). Until
//                      it does, wire this to: send {t:'leave'}, forget the saved session, send
//                      {t:'create', name} and share the new code. Hidden when not given.
//   onLeave()          send {t:'leave'} and go home
//   onClose()          optional: hide this to look at the final board
import Dialog, { Avatar } from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { money, netWorth, playerOf } from './rules.js';

function rankPlayers(game, order) {
  if (Array.isArray(order) && order.length) {
    const byId = order.map((id) => playerOf(game, id)).filter(Boolean);
    return [...byId, ...game.players.filter((p) => !order.includes(p.id))];
  }
  const outAt = new Map();
  (game.log || []).forEach((l, k) => {
    game.players.forEach((p) => { if (l.text && l.text.startsWith(`${p.name} is bankrupt`)) outAt.set(p.id, l.seq != null ? l.seq : k); });
  });
  return [...game.players].sort((a, b) => {
    if (a.id === game.winner) return -1;
    if (b.id === game.winner) return 1;
    if (!a.bankrupt && b.bankrupt) return -1;
    if (a.bankrupt && !b.bankrupt) return 1;
    return (outAt.get(b.id) ?? -1) - (outAt.get(a.id) ?? -1);
  });
}

export default function WinnerScreen({ game, theme, you, order, isHost = false, onPlayAgain, onLeave, onClose }) {
  if (!game || game.phase !== 'over') return null;
  const m = (n) => money(theme, n);
  const winner = playerOf(game, game.winner);
  const ranked = rankPlayers(game, order);
  const youWon = winner && winner.id === you;
  const owned = (pid) => Object.values(game.props).filter((pr) => pr.owner === pid).length;

  const footer = (
    <div className="fo-dlg-actions">
      {onLeave && <button type="button" className="fo-btn fo-btn-ghost" onClick={onLeave}><Icon name="exit" size={18} />Leave</button>}
      {onPlayAgain && (
        <button type="button" className="fo-btn fo-btn-primary fo-btn-grow" onClick={onPlayAgain} data-autofocus="">
          <Icon name="replay" size={18} />{isHost ? 'Play again' : 'New game'}
        </button>
      )}
    </div>
  );

  return (
    <Dialog
      title={youWon ? 'You win Folonomy' : `${winner ? winner.name : 'Nobody'} wins`}
      eyebrow="Game over"
      icon="crown"
      onClose={onClose}
      footer={footer}
      size="md"
      className="fo-dlg-win"
    >
      {winner && (
        <div className="fo-win-hero">
          <div className="fo-win-medal" style={{ '--pc': winner.color }}>
            <Avatar player={winner} size={68} />
            <span className="fo-win-crown" aria-hidden="true"><Icon name="crown" size={22} strokeWidth={2} /></span>
          </div>
          <p className="fo-win-name">{winner.name}</p>
          <p className="fo-win-worth"><span className="fo-dlg-k">Net worth</span><span className="fo-num">{m(netWorth(game, theme, winner.id))}</span></p>
          <p className="fo-dlg-hint">{game.endedEarly ? 'The host ended the game early: the highest net worth wins' : 'Last founder standing'}{owned(winner.id) ? ` with ${owned(winner.id)} properties` : ''}.</p>
        </div>
      )}
      <h3 className="fo-dlg-subhead">Final ranking</h3>
      <ol className="fo-win-list">
        {ranked.map((p, k) => (
          <li key={p.id} className="fo-win-row" data-winner={p.id === game.winner ? '' : undefined}>
            <span className="fo-win-rank fo-num" aria-label={`Place ${k + 1}`}>{k + 1}</span>
            <Avatar player={p} size={30} />
            <span className="fo-win-who">
              <span className="fo-truncate fo-win-pname">{p.name}{p.id === you && <span className="fo-tag-mini">You</span>}</span>
              <span className="fo-win-meta">{p.bankrupt ? 'Bankrupt' : `${owned(p.id)} properties · ${m(p.cash)} cash`}</span>
            </span>
            <span className="fo-win-net fo-num">{p.bankrupt ? m(0) : m(netWorth(game, theme, p.id))}</span>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
