// Line icons for the dialogs (24x24, stroke = currentColor), drawn to match ui/icons.jsx. Always decorative.
import { createElement } from 'react';

const P = {
  close: 'M6 6l12 12 M18 6 6 18',
  buy: 'M4 7h16l-1.4 9.2a2 2 0 0 1-2 1.8H7.4a2 2 0 0 1-2-1.8L4 7Z M9 7V5.5a3 3 0 0 1 6 0V7 M9.5 12h5',
  auction: 'M14.5 4.5l5 5 M12 7l5 5 M13.2 5.8l-6.4 6.4 3 3 6.4-6.4 M8.3 13.7 3.5 18.5 M5 21h9',
  build: 'M4 20h16 M6 20V9l5-3v14 M11 20V4l7 4v12 M14 10h1.5 M14 13h1.5 M14 16h1.5 M8 12h1 M8 15h1',
  mortgage: 'M3.5 9 12 4l8.5 5 M5 9v8 M9.5 9v8 M14.5 9v8 M19 9v8 M3.5 20h17',
  trade: 'M7 7h11l-3-3 M17 17H6l3 3 M18 7l-3 3 M6 17l3-3',
  dice: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z M8.5 8.5h.01 M15.5 15.5h.01 M12 12h.01 M15.5 8.5h.01 M8.5 15.5h.01',
  jail: 'M6 4h12v16H6z M9.5 4v16 M14.5 4v16 M6 12h12',
  key: 'M14.5 4.5a5 5 0 1 1-4.3 7.6L4 18.3V21h2.7v-1.8h1.8v-1.8h1.8l1.4-1.4 M15.5 8.5h.01',
  coins: 'M12 7c4 0 7-1.1 7-2.5S16 2 12 2 5 3.1 5 4.5 8 7 12 7Z M5 4.5v5C5 10.9 8 12 12 12s7-1.1 7-2.5v-5 M5 9.5v5C5 15.9 8 17 12 17s7-1.1 7-2.5v-5 M5 14.5v5C5 20.9 8 22 12 22s7-1.1 7-2.5v-5',
  alert: 'M12 3 2.5 20h19L12 3Z M12 10v4.5 M12 17.5h.01',
  crown: 'M4 17 3 8l5 4 4-6 4 6 5-4-1 9H4Z M4 20h16',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.5 10 17l9-10',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2',
  flag: 'M5 21V4 M5 4h11l-2 4 2 4H5',
  station: 'M5 4h14v6H5z M5 14h14v6H5z M8 7h.01 M8 17h.01 M12 10v4 M11 7h5 M11 17h5',
  utility: 'M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z',
  card: 'M7 3.5h10a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z M9.8 9.2a2.2 2.2 0 1 1 3.1 2c-.6.3-.9.8-.9 1.5v.6 M12 16.5h.01',
  arrowRight: 'M5 12h14 M13 6l6 6-6 6',
  replay: 'M4 12a8 8 0 1 0 2.4-5.7L4 8.5 M4 4v4.5h4.5',
  exit: 'M14 4h5v16h-5 M10 8l-4 4 4 4 M6 12h10',
};

export function Icon({ name, size = 20, strokeWidth = 1.75, className = '', ...rest }) {
  const d = P[name];
  if (!d) return null;
  return createElement(
    'svg',
    {
      width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round',
      'aria-hidden': 'true', focusable: 'false', className: `fo-icon ${className}`.trim(), ...rest,
    },
    createElement('path', { d }),
  );
}
