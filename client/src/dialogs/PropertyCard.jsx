// A property's deed: colour band, set, price, the rent table, building cost and mortgage value.
// Used inside BuyOrAuction and AuctionDialog; also usable on its own.
//
// Props
//   theme      shared/theme.js
//   index      square index on the board
//   game       optional room.game, to mark the current rent level and how much of the set an owner holds
//   viewer     optional player id: "You own 1 of 3 in this set"
//   compact    smaller version (no rent table) for the auction
import { Icon } from './icons.jsx';
import BrandLogo from '../logos/BrandLogo.jsx';
import { brandOf } from '../theme.js';
import { bandOf, groupSquares, money, mortgageTerms, mortgageValue, readableOn, setNameOf, setNeed, unmortgageCost } from './rules.js';

const LEVELS = ['Rent', 'With 1 office', 'With 2 offices', 'With 3 offices', 'With 4 offices', 'With an HQ'];

export default function PropertyCard({ theme, index, game, viewer, compact = false }) {
  const sq = theme.squares[index];
  if (!sq) return null;
  const band = bandOf(theme, sq);
  const pr = game && game.props ? game.props[index] : null;
  const m = (n) => money(theme, n);
  let setLine = null;
  if (game && viewer) {
    const same = sq.group ? groupSquares(theme, sq.group) : theme.squares.map((s, i) => (s.type === sq.type ? i : -1)).filter((i) => i >= 0);
    const mine = same.filter((i) => game.props[i] && game.props[i].owner === viewer).length;
    if (mine > 0) setLine = sq.group ? `You own ${mine} ${setNameOf(theme, sq)}${mine < setNeed(theme, sq.group) ? `, ${setNeed(theme, sq.group)} lets you build` : ''}` : `You own ${mine} of ${same.length}`;
  }
  const typeLabel = sq.type === 'station' ? 'Cloud · no colour' : sq.type === 'utility' ? 'Infra · no colour' : setNameOf(theme, sq);

  return (
    <article className="fo-deed" data-compact={compact ? '' : undefined} aria-label={`${sq.name} deed`}>
      <div className="fo-deed-band" style={{ '--band': band, color: readableOn(band) }}>
        {sq.type === 'station' && <Icon name="station" size={18} />}
        {sq.type === 'utility' && <Icon name="utility" size={18} />}
        <span className="fo-deed-type">{typeLabel}</span>
      </div>
      <div className="fo-deed-head">
        <h3 className="fo-deed-name">
          {brandOf(sq) ? <BrandLogo brand={brandOf(sq).startsWith('name:') ? null : brandOf(sq)} name={sq.name} className="fo-deed-logo" /> : null}
          {sq.name}
        </h3>
        <p className="fo-deed-price"><span className="fo-sr">Price </span>{m(sq.price)}</p>
      </div>
      {setLine && <p className="fo-deed-set"><span className="fo-dlg-dot" style={{ background: band }} aria-hidden="true" />{setLine}</p>}
      {!compact && sq.type === 'property' && (
        <table className="fo-deed-rent">
          <caption className="fo-sr">Rent for {sq.name}</caption>
          <tbody>
            <tr>
              <th scope="row">Rent</th>
              <td className="fo-num">{m(sq.rent[0])}</td>
            </tr>
            <tr>
              <th scope="row">With {setNeed(theme, sq.group)} {setNameOf(theme, sq)}</th>
              <td className="fo-num">{m(sq.rent[0] * 2)}</td>
            </tr>
            {sq.rent.map((r, k) => k > 0 && (
              <tr key={k} aria-current={pr && pr.owner && pr.houses === k && k > 0 ? 'true' : undefined}>
                <th scope="row">{LEVELS[k]}</th>
                <td className="fo-num">{m(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!compact && sq.type === 'station' && (
        <table className="fo-deed-rent">
          <caption className="fo-sr">Rent for {sq.name}</caption>
          <tbody>
            {[1, 2, 3, 4].map((n) => (
              <tr key={n}><th scope="row">{n === 1 ? 'Owner has 1 cloud' : `Owner has ${n} clouds`}</th><td className="fo-num">{m(theme.stationRent[n - 1])}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {!compact && sq.type === 'utility' && (
        <table className="fo-deed-rent">
          <caption className="fo-sr">Rent for {sq.name}</caption>
          <tbody>
            <tr><th scope="row">Owner has 1 infra square</th><td>{theme.utilityTimes[0]} × dice</td></tr>
            <tr><th scope="row">Owner has both</th><td>{theme.utilityTimes[1]} × dice</td></tr>
          </tbody>
        </table>
      )}
      {!compact && (
        <dl className="fo-deed-facts">
          {sq.type === 'property' && <><dt>Office cost</dt><dd className="fo-num">{m(sq.house)} each</dd></>}
          {sq.type === 'property' && <><dt>HQ cost</dt><dd className="fo-num">{m(sq.house)} + 4 offices</dd></>}
          <dt>Mortgage value</dt><dd className="fo-num">{m(mortgageValue(sq))}</dd>
          <dt>Lift the mortgage</dt><dd className="fo-num">{m(unmortgageCost(sq))}</dd>
        </dl>
      )}
      {!compact && sq.price ? <p className="fo-deed-note">{mortgageTerms(theme, sq)}.</p> : null}
    </article>
  );
}
