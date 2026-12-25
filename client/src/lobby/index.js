// Folonomy lobby screens. Import the stylesheet once: import './ui-lobby/lobby.css';
// Every screen is controlled: it renders the server snapshot you pass and sends protocol messages through `send(msg)`.
// Wiring sketch (App):
//   no room, no saved session      -> <Landing send initialCode={?room} pending error connected />
//   socket down + saved session    -> <Reconnecting code attempt offline onRetry onLeave />
//   error kind in SCREEN_PROBLEMS  -> <RoomProblem kind code name message send onBack onRetry />
//   room && !room.game             -> <WaitingRoom room you send onLeave colors={THEME.playerColors} currency={THEME.currency} />
export { default as Landing } from './Landing.jsx';
export { default as WaitingRoom } from './WaitingRoom.jsx';
export { Reconnecting, RoomProblem } from './LobbyStates.jsx';
export { Avatar, Logo, Spinner, PLAYER_COLORS, inkOn, initials, makeMoney } from './parts.jsx';
export { Icon } from './icons.jsx';
export {
  MSG, msg, isComputer, seatedPlayers, cleanCode, lobbyErrorKind, SCREEN_PROBLEMS,
  MAX_PLAYERS, DEFAULT_SETTINGS, CASH_OPTIONS, TIMER_OPTIONS, CODE_LENGTH, CODE_ALPHABET,
} from './protocol.js';
