// A company mark, drawn the same way on every square: the vector logo (or a monogram) in its brand colour, shifted by readable()
// until it stands out on the light and the dark board (faurus.css picks --ink-l or --ink-d). A drawn mark keeps each part's colour.
// mono: the mark takes its parent's colour (a player's company tiles, where the tile is the group colour); knock-out
// lines ('cut' parts of a drawn mark) then take the tile colour from --logo-cut. On the board they take the square's.
// Official files first (official/index.js): the company's own logo file as an <img>, in the same box as the drawn mark.
// A file on a transparent background sits on a small white rounded backplate so dark marks (Apple, TCS, Ola) read on the
// dark board; an app-icon file (its own tile: Swiggy, Zomato, Faurus) needs none on the board. On a player's coloured
// tile (mono) every official file gets the backplate. Brands with no official file keep the drawn marks below.
import { memo } from 'react';
import { BRANDS, fallbackBrand, readable } from './brands.js';
import { officialLogo } from './official/index.js';
import './official.css';

export function FaurusMark({ size = 24, className = '', color = 'var(--f-accent)', mono = false }) {
  return (
    <svg className={className} width={size} height={size} viewBox="146 122 226 268" aria-hidden="true" focusable="false">
      <rect x="146" y="122" width="226" height="72" rx="16" fill="currentColor" />
      <rect x="146" y="220" width="172" height="72" rx="16" fill="currentColor" />
      <rect x="146" y="318" width="80" height="72" rx="16" fill={mono ? 'currentColor' : color} opacity={mono ? 0.7 : undefined} />
    </svg>
  );
}

function Part({ p, mono }) {
  // a knock-out line sits on the mark's own fill: its brand colour as drawn; on a player's tile (mono) the tile colour
  const cut = p.role === 'cut' ? (mono ? 'var(--logo-cut, var(--f-b2, #fff))' : p.stroke || p.fill || 'var(--logo-cut, var(--f-b2, #fff))') : null;
  const ink = cut || 'currentColor';
  const own = !mono && p.role !== 'cut' ? p.fill || p.stroke : null; // the part's own brand colour, made readable
  const paint = own ? { className: 'bl-ink', style: readable(own) } : null;
  if (p.stroke) return <path d={p.d} fill="none" stroke={ink} strokeWidth={p.w || 2} strokeLinecap="round" strokeLinejoin="round" {...paint} />;
  return <path d={p.d} fill={ink} {...paint} />;
}

const PAD = 0.09; // the backplate's padding, as a share of the box height

function OfficialLogo({ logo, cls, mono }) {
  const plate = mono || !logo.own;
  const wide = logo.ar >= 1.4;
  // a wide box keeps the artwork's shape plus the padding; insets and corner radii are given as shares of the width
  const box = wide ? (plate ? logo.ar * (1 - 2 * PAD) + 2 * PAD : logo.ar) : 1;
  const pad = plate ? (logo.own ? PAD * 0.6 : PAD) : 0;
  const style = { '--ol-px': `${(pad / box) * 100}%`, '--ol-py': `${pad * 100}%`, '--ol-rx': `${(0.18 / box) * 100}%`, ...(wide ? { aspectRatio: `${box}` } : null) };
  return (
    <span className={cls} data-kind="official" data-plate={plate ? 'true' : undefined} data-wide={wide ? 'true' : undefined} style={style} aria-hidden="true">
      <img src={logo.url} alt="" draggable="false" decoding="async" />
    </span>
  );
}

function BrandLogo({ brand, name, className = '', mono = false }) {
  const cls = `brand-logo ${className}`.trim();
  const logo = officialLogo(brand, name);
  if (logo) return <OfficialLogo logo={logo} cls={cls} mono={mono} />;
  const b = (brand && BRANDS[brand]) || fallbackBrand(name);
  const ink = mono ? { color: 'inherit' } : readable(b.color);
  if (b.faurus) return <span className={cls} data-kind="faurus" style={mono ? ink : undefined} aria-hidden="true"><FaurusMark size="100%" color={b.color} mono={mono} /></span>;
  if (b.parts) {
    return (
      <span className={cls} data-kind="icon" style={ink} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="100%" height="100%" focusable="false">{b.parts.map((p, k) => <Part key={k} p={p} mono={mono} />)}</svg>
      </span>
    );
  }
  if (b.path) {
    const box = b.box ? [b.box[0] - 0.3, b.box[1] - 0.3, b.box[2] + 0.6, b.box[3] + 0.6] : [0, 0, 24, 24];
    return (
      <span className={cls} data-kind="icon" data-wide={b.box ? 'true' : undefined} style={{ ...ink, ...(b.box ? { aspectRatio: `${box[2]} / ${box[3]}` } : null) }} aria-hidden="true">
        <svg viewBox={box.join(' ')} width="100%" height="100%" focusable="false"><path d={b.path} fill="currentColor" /></svg>
      </span>
    );
  }
  return (
    <span className={cls} data-kind="mono" data-len={Math.min(4, b.text.length)} style={ink} aria-hidden="true">{b.text}</span>
  );
}

// v0.4.4: memoised (plain props), so a re-render of its parent does not redraw an unchanged mark
const MemoBrandLogo = memo(BrandLogo);
export default MemoBrandLogo;
