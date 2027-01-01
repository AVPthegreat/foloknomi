// The board centre: whose turn it is, the dice, and below them one of: a buy moment (the company's mark, big),
// a headline (rent, tax, someone's card), the live auction, or where the mover landed.
import Dice from '../ui/Dice.jsx';
import { Icon, iconForType } from '../ui/icons.jsx';
import BrandLogo from '../logos/BrandLogo.jsx';
import { THEME, SQUARES, money } from '../theme.js';
import { useNow, isOrderLine, TurnOrder } from '../bits.jsx';
import { squareSummary, playerById } from './logic.js';
import { W } from '../words.js';

const bandOf = (i) => { const sq = THEME.squares[i]; return sq && sq.group ? THEME.groups[sq.group].color : null; };

export default function Centre({ g, room, you, roll, dieSize, shownPos, skew, head }) {
  const over = g.phase === 'over';
  const cur = g.players[g.turn];
  const pos = shownPos[cur.id] ?? cur.pos;
  const debtor = g.debts[0] ? playerById(g, g.debts[0].from) : null;
  const mine = cur.id === you;
  let line;
  if (over) line = 'Game over';
  else if (debtor) line = debtor.id === you ? 'You must raise money' : `${debtor.name} is raising money`;
  else if (g.phase === 'auction') line = 'Auction';
  else line = mine ? 'Your turn' : `${cur.name}'s turn`;
  const a = g.auction;
  const now = useNow(!!room.auctionDeadline && g.phase === 'auction', 250);
  const left = room.auctionDeadline ? Math.max(0, Math.ceil((room.auctionDeadline - skew - now) / 1000)) : null;

  // First round: before each player's roll, the order decided by the opening roll ("Turn order by roll: ...").
  const orderLine = !over && !head && g.phase === 'roll' && (g.turnNo || 0) < g.players.filter((p) => !p.bankrupt).length ? g.log.find(isOrderLine) : null;

  let body = null;
  if (head && head.kind === 'buy' && head.square >= 0) body = <BuyMoment head={head} you={you} g={g} />;
  else if (orderLine) {
    body = (
      <div className="landed order-banner" key={`order-${orderLine.seq}`}>
        <p className="landed-eyebrow">Turn order by roll</p>
        <TurnOrder text={orderLine.text} players={g.players} current={cur.name} />
      </div>
    );
  }
  else if (head) {
    body = (
      <div className="landed headline" data-kind={head.kind} data-band="true" style={{ '--band': head.color || 'var(--fo-line-strong)' }} key={head.id}>
        <p className="landed-eyebrow">{head.eyebrow}</p>
        <p className="landed-name">{head.main}</p>
        {head.sub ? <p className="landed-sub">{head.sub}</p> : null}
      </div>
    );
  } else if (g.phase === 'auction' && a) {
    const leader = a.bidder ? playerById(g, a.bidder) : null;
    body = (
      <div className="landed" data-band={bandOf(a.square) ? 'true' : undefined} style={{ '--band': bandOf(a.square) || 'transparent' }} key={`auc-${a.square}`}>
        <p className="landed-eyebrow">Up for auction{left != null ? ` · ${left}s` : ''}</p>
        <p className="landed-name landed-with-mark">
          {SQUARES[a.square]?.brand ? <BrandLogo brand={SQUARES[a.square].brand.startsWith('name:') ? null : SQUARES[a.square].brand} name={THEME.squares[a.square].name} className="landed-mark" /> : null}
          {THEME.squares[a.square].name}
        </p>
        <p className="landed-sub">{leader ? <>Top bid <b className="fo-num">{money(a.high)}</b> · {leader.id === you ? 'you' : leader.name}</> : <>No bids yet · list {money(THEME.squares[a.square].price)}</>}</p>
      </div>
    );
  } else if (!over) {
    const sq = THEME.squares[pos];
    body = (
      <div className="landed" data-band={bandOf(pos) ? 'true' : undefined} style={{ '--band': bandOf(pos) || 'transparent' }} key={`${cur.id}-${pos}`} aria-live="polite">
        <p className="landed-eyebrow">{mine ? 'You are on' : `${cur.name} is on`}</p>
        <p className="landed-name landed-with-mark">
          {SQUARES[pos]?.brand ? <BrandLogo brand={SQUARES[pos].brand.startsWith('name:') ? null : SQUARES[pos].brand} name={sq.name} className="landed-mark" /> : null}
          {sq.name}
        </p>
        <p className="landed-sub">{cur.inJail && pos === 10 ? `Serving notice · try ${Math.min(3, cur.jailTries + 1)} of 3` : squareSummary(g, pos)}</p>
      </div>
    );
  }
  return (
    <div className="centre">
      <p className="centre-turn" style={{ '--pc': (debtor || cur).color }}>
        <span className="centre-dot" aria-hidden="true" />
        <span>{line}</span>
      </p>
      <Dice values={roll.values} rollId={roll.id} size={dieSize} label="Last roll" showTotal={roll.id > 0 || !!g.dice} />
      {body}
      <p className="bank-stock" data-low={g.bank.houses <= 4 || g.bank.hotels <= 1 ? 'true' : undefined}>
        <span className="fo-sr">The bank has </span>
        <span aria-hidden="true">Bank: </span><b className="fo-num">{g.bank.houses}</b> {g.bank.houses === 1 ? W.office : W.offices} · <b className="fo-num">{g.bank.hotels}</b> {g.bank.hotels === 1 ? W.hq : W.hqs}
      </p>
    </div>
  );
}

// Someone bought (or won) a company: its mark big in an owner-colour ring, and one line.
function BuyMoment({ head, you, g }) {
  const sq = SQUARES[head.square];
  const owner = g.players.find((p) => p.name === head.who);
  const who = owner && owner.id === you ? 'You' : head.who;
  return (
    <div className="buy-moment" key={head.id} style={{ '--own': head.color || 'var(--f-ember)' }}>
      <span className="buy-moment-mark">
        {sq?.brand ? <BrandLogo brand={sq.brand.startsWith('name:') ? null : sq.brand} name={head.name} />
          : <Icon name={iconForType(sq?.type) || 'buy'} size={44} className="buy-moment-icon" />}
      </span>
      <p className="buy-moment-line"><span className="who">{who}</span> {head.verb} {head.name}</p>
      <p className="buy-moment-sub">{head.verb === 'won' ? 'at auction for ' : 'for '}<b className="fo-num">{head.amount}</b></p>
    </div>
  );
}
