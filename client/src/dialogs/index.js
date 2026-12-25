// Folonomy game dialogs (React 19). Import the stylesheet once: import './ui-dialogs/dialogs.css';
//
// Every dialog takes the protocol's own data (room.game, theme, your id) plus onAct(action), where action is
// exactly what goes in {t:'act', action}. Wire it once:
//   const onAct = (action) => ws.send(JSON.stringify({ t: 'act', action }));
// Pass the latest {t:'error'} message as `error` so the dialog shows it in place.
//
// Which dialog is due (dueDialog below picks one; the app may also open Build / Mortgage / Trade on demand):
//   game.phase === 'over'                                  WinnerScreen
//   game.debts.length                                      DebtDialog
//   game.phase === 'auction'                               AuctionDialog
//   game.phase === 'buy'                                   BuyOrAuction
//   phase 'roll', your turn, you inJail                    JailDialog
//   a new fx entry with kind 'card'                        CardDialog (cardFromFx)
export { default as Dialog, ErrorNote, usePending } from './Dialog.jsx';
export { default as PropertyCard } from './PropertyCard.jsx';
export { default as BuyOrAuction } from './BuyOrAuction.jsx';
export { default as AuctionDialog } from './AuctionDialog.jsx';
export { default as TradeDialog } from './TradeDialog.jsx';
export { default as BuildDialog } from './BuildDialog.jsx';
export { default as MortgageDialog } from './MortgageDialog.jsx';
export { default as DebtDialog } from './DebtDialog.jsx';
export { default as CardDialog, cardFromFx } from './CardDialog.jsx';
export { default as JailDialog } from './JailDialog.jsx';
export { default as WinnerScreen } from './WinnerScreen.jsx';
export { Icon } from './icons.jsx';
export * as rules from './rules.js';

// The dialog the game state calls for right now, or null. Returns one of:
// 'winner' | 'debt' | 'auction' | 'buy' | 'jail'. (Cards come from snapshot.fx, see cardFromFx.)
export function dueDialog(game, you) {
  if (!game) return null;
  if (game.phase === 'over') return 'winner';
  if (game.debts && game.debts.length) return 'debt';
  if (game.phase === 'auction' && game.auction) return 'auction';
  if (game.phase === 'buy' && game.pendingBuy != null) return 'buy';
  const cur = game.players[game.turn];
  if (game.phase === 'roll' && cur && cur.id === you && cur.inJail) return 'jail';
  return null;
}
