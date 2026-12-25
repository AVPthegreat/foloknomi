// Lobby line icons (24x24, stroke = currentColor), same drawing style as ui/icons.jsx. Decorative: always aria-hidden.
import { createElement } from 'react';

const P = {
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1Z M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  share: 'M12 3v12 M7.5 7.5 12 3l4.5 4.5 M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  check: 'M5 12.5 10 17 19 7',
  plus: 'M12 5v14 M5 12h14',
  close: 'M6 6l12 12 M18 6 6 18',
  crown: 'M4 17 3 8l5 4 4-6 4 6 5-4-1 9H4Z M4 20h16',
  cpu: 'M7 7h10v10H7z M10 10h4v4h-4z M9.5 3v4 M14.5 3v4 M9.5 17v4 M14.5 17v4 M3 9.5h4 M3 14.5h4 M17 9.5h4 M17 14.5h4',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z M2.5 20a6.5 6.5 0 0 1 13 0 M16 4.3a3.5 3.5 0 0 1 0 6.4 M18.5 14.2A6.5 6.5 0 0 1 21.5 20',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  enter: 'M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4 M3 12h11 M10 8l4 4-4 4',
  leave: 'M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4 M21 12H10 M17 8l4 4-4 4',
  play: 'M7 4.5v15a.8.8 0 0 0 1.2.7l12.3-7.5a.8.8 0 0 0 0-1.4L8.2 3.8A.8.8 0 0 0 7 4.5Z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2',
  coins: 'M9 10c3.3 0 6-1.1 6-2.5S12.3 5 9 5 3 6.1 3 7.5 5.7 10 9 10Z M3 7.5v4C3 12.9 5.7 14 9 14s6-1.1 6-2.5v-4 M3 11.5v4C3 16.9 5.7 18 9 18c1.2 0 2.3-.1 3.2-.4 M15 13.5c3.3 0 6-1.1 6-2.5 M21 11v4.5c0 1.4-2.7 2.5-6 2.5s-6-1.1-6-2.5',
  auction: 'M14.5 4.5l5 5 M12 7l5 5 M13.2 5.8l-6.4 6.4 3 3 6.4-6.4 M8.3 13.7 3.5 18.5 M5 21h9',
  cup: 'M6 9h10v5a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4V9Z M16 10.5h1.5a2 2 0 0 1 0 4H16 M8.5 3.5c0 1.2 1 1.4 1 2.6 M12 3.5c0 1.2 1 1.4 1 2.6 M5 21h12',
  wifiOff: 'M3 3l18 18 M8.5 16.5a5 5 0 0 1 7 0 M5 12.5a10 10 0 0 1 4.2-2.4 M19 12.5a10 10 0 0 0-3-1.9 M2 8.8a15 15 0 0 1 4-2.6 M22 8.8A15 15 0 0 0 12 5c-.8 0-1.6.1-2.4.2 M12 20h.01',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M20 20l-4-4 M9 9l4 4 M13 9l-4 4',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3 M5.5 11h13v9.5h-13z M12 15v2',
  door: 'M5 21V4.5a1 1 0 0 1 .8-1l9-1.5a1 1 0 0 1 1.2 1V21 M3 21h18 M16 5h3v16 M12.5 12h.01',
  alert: 'M12 3.5 2.5 20h19L12 3.5Z M12 10v4.5 M12 17.5h.01',
  refresh: 'M20 11a8 8 0 0 0-14.6-4.5L4 8 M4 4v4h4 M4 13a8 8 0 0 0 14.6 4.5L20 16 M20 20v-4h-4',
  arrowLeft: 'M19 12H5 M11 6l-6 6 6 6',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M4.5 20.5a7.5 7.5 0 0 1 15 0',
};

export function Icon({ name, size = 20, strokeWidth = 1.75, className = '', ...rest }) {
  const d = P[name];
  if (!d) return null;
  return createElement(
    'svg',
    {
      width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round',
      'aria-hidden': 'true', focusable: 'false', className: `fo-lb-icon ${className}`.trim(), ...rest,
    },
    createElement('path', { d }),
  );
}
