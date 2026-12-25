// Plain-text summary of one side of a trade offer (the full trade, build and mortgage dialogs live in ./dialogs/).
import { THEME, money } from './theme.js';

export function describeSide(side) {
  const parts = [];
  if (side.cash) parts.push(money(side.cash));
  side.props.forEach((i) => parts.push(THEME.squares[i].name));
  if (side.cards) parts.push(`${side.cards} get-out card${side.cards > 1 ? 's' : ''}`);
  return parts.join(', ') || 'nothing';
}
