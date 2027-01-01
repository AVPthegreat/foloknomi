// A company mark, drawn the same way on every square: the vector logo (or a monogram) in one ink (faurus.css).
// mono: the mark takes its parent's colour (a player's company tiles, where the tile is the group colour); knock-out
// lines ('cut' parts of a drawn mark) then take the tile colour from --logo-cut. On the board they take the square's.
import { BRANDS, fallbackBrand, readable } from './brands.js';

export function FaurusMark({ size = 24, className = '', color = 'var(--f-accent)', mono = false }) {
  return (
    <svg className={className} width={size} height={size} viewBox="146 122 226 268" aria-hidden="true" focusable="false">
      <rect x="146" y="122" width="226" height="72" rx="16" fill="currentColor" />
      <rect x="146" y="220" width="172" height="72" rx="16" fill="currentColor" />
      <rect x="146" y="318" width="80" height="72" rx="16" fill={mono ? 'currentColor' : color} opacity={mono ? 0.7 : undefined} />
    </svg>
  );
}

function Part({ p }) {
  const ink = p.role === 'cut' ? 'var(--logo-cut, var(--f-b2, #fff))' : 'currentColor';
  if (p.stroke) return <path d={p.d} fill="none" stroke={ink} strokeWidth={p.w || 2} strokeLinecap="round" strokeLinejoin="round" />;
  return <path d={p.d} fill={ink} />;
}

export default function BrandLogo({ brand, name, className = '', mono = false }) {
  const b = (brand && BRANDS[brand]) || fallbackBrand(name);
  const cls = `brand-logo ${className}`.trim();
  const ink = mono ? { color: 'inherit' } : readable(b.color);
  if (b.faurus) return <span className={cls} data-kind="faurus" style={mono ? ink : undefined} aria-hidden="true"><FaurusMark size="100%" color={b.color} mono={mono} /></span>;
  if (b.parts) {
    return (
      <span className={cls} data-kind="icon" style={ink} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="100%" height="100%" focusable="false">{b.parts.map((p, k) => <Part key={k} p={p} />)}</svg>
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
