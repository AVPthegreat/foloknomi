// Folonomy line icons (24x24, stroke = currentColor). Decorative: always aria-hidden.
import { createElement } from 'react';

const P = {
  dice: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z M8.5 8.5h.01 M15.5 15.5h.01 M12 12h.01 M15.5 8.5h.01 M8.5 15.5h.01',
  buy: 'M4 7h16l-1.4 9.2a2 2 0 0 1-2 1.8H7.4a2 2 0 0 1-2-1.8L4 7Z M9 7V5.5a3 3 0 0 1 6 0V7 M9.5 12h5',
  auction: 'M14.5 4.5l5 5 M12 7l5 5 M13.2 5.8l-6.4 6.4 3 3 6.4-6.4 M8.3 13.7 3.5 18.5 M5 21h9',
  build: 'M4 20h16 M6 20V9l5-3v14 M11 20V4l7 4v12 M14 10h1.5 M14 13h1.5 M14 16h1.5 M8 12h1 M8 15h1',
  mortgage: 'M3.5 9 12 4l8.5 5 M5 9v8 M9.5 9v8 M14.5 9v8 M19 9v8 M3.5 20h17',
  trade: 'M7 7h11l-3-3 M17 17H6l3 3 M18 7l-3 3 M6 17l3-3',
  end: 'M5 12h12 M13 7l5 5-5 5 M20 5v14',
  go: 'M12 3c3 2.2 4.6 5.4 4.6 9.2V16H7.4v-3.8C7.4 8.4 9 5.2 12 3Z M7.4 13.5 5 16.5V19h2.4 M16.6 13.5 19 16.5V19h-2.4 M10.5 19.5 12 21l1.5-1.5 M12 9.5h.01',
  jail: 'M6 4h12v16H6z M9.5 4v16 M14.5 4v16 M6 12h12',
  parking: 'M6 9h10v5a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4V9Z M16 10.5h1.5a2 2 0 0 1 0 4H16 M8.5 3.5c0 1.2 1 1.4 1 2.6 M12 3.5c0 1.2 1 1.4 1 2.6 M5 21h12',
  gotojail: 'M12 4v8 M8.5 8.5 12 12l3.5-3.5 M5 15h14v5H5z M9 15v5 M15 15v5',
  chance: 'M7 3.5h10a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z M9.8 9.2a2.2 2.2 0 1 1 3.1 2c-.6.3-.9.8-.9 1.5v.6 M12 16.5h.01',
  chest: 'M4 6h16v12H4z M4 7l8 6 8-6 M15.5 17.5l2-3 1.5 1.5 2-3',
  tax: 'M6 3h12v18l-2.5-1.6L13 21l-2.5-1.6L8 21l-2-1.3V3Z M9 8h6 M9 11.5h6 M9 15h3.5',
  station: 'M5 4h14v6H5z M5 14h14v6H5z M8 7h.01 M8 17h.01 M12 10v4 M11 7h5 M11 17h5',
  utility: 'M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z',
  close: 'M6 6l12 12 M18 6 6 18',
  chevron: 'M7 10l5 5 5-5',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M12 11v5.5 M12 7.6h.01',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M12 7.5V12l3 2',
  chat: 'M4 5h16v11H9l-5 4V5Z M8 9.5h8 M8 12.5h5',
  wallet: 'M4 7h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Z M4 7l11-3v3 M15.5 13h.01',
  crown: 'M4 17 3 8l5 4 4-6 4 6 5-4-1 9H4Z M4 20h16',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3 M5.5 11h13v9.5h-13z M12 15v2',
  wifiOff: 'M3 3l18 18 M8.5 16.5a5 5 0 0 1 7 0 M5 12.5a10 10 0 0 1 4.2-2.4 M19 12.5a10 10 0 0 0-3-1.9 M12 20h.01',
};

const ALIASES = {
  start: 'go', launch: 'go', go: 'go',
  jail: 'jail', audit: 'jail', just_visiting: 'jail',
  parking: 'parking', rest: 'parking', break: 'parking',
  gotojail: 'gotojail',
  chance: 'chance', card: 'chance', pitch: 'chance',
  chest: 'chest', pulse: 'chest',
  tax: 'tax', station: 'station', railroad: 'station', transport: 'station', network: 'station',
  utility: 'utility',
};

export function iconForType(type) {
  return ALIASES[String(type || '').toLowerCase()] || null;
}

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
