// A company mark, drawn the same way on every square: the vector logo (or a monogram) in the brand colour.
// mono: every part in currentColor (a player's company tiles, where the tile is the group colour); knock-out
// lines ('cut' parts) then take the tile colour from --logo-cut.
import { BRANDS, fallbackBrand, readable } from './brands.js';

export function FaurusMark({ size = 24, className = '', mono = false }) {
  return (
    <svg className={className} width={size} height={size} viewBox="146 122 226 268" aria-hidden="true" focusable="false">
      <rect x="146" y="122" width="226" height="72" rx="16" fill={mono ? 'currentColor' : '#FBF6F2'} />
      <rect x="146" y="220" width="172" height="72" rx="16" fill={mono ? 'currentColor' : '#FBF6F2'} />
      <rect x="146" y="318" width="80" height="72" rx="16" fill={mono ? 'currentColor' : '#FF6A2B'} opacity={mono ? 0.7 : undefined} />
    </svg>
  );
}

function Part({ p, mono }) {
  const cut = p.role === 'cut';
  const ink = mono ? (cut ? 'var(--logo-cut, transparent)' : 'currentColor') : (cut ? p.fill || p.stroke : readable(p.fill || p.stroke));
  if (p.stroke) return <path d={p.d} fill="none" stroke={ink} strokeWidth={p.w || 2} strokeLinecap="round" strokeLinejoin="round" />;
  return <path d={p.d} fill={ink} />;
}

export default function BrandLogo({ brand, name, className = '', mono = false }) {
  const b = (brand && BRANDS[brand]) || fallbackBrand(name);
  const cls = `brand-logo ${className}`.trim();
  if (b.faurus) return <span className={cls} data-kind="faurus" aria-hidden="true"><FaurusMark size="100%" mono={mono} /></span>;
  if (b.parts) {
    return (
      <span className={cls} data-kind="icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="100%" height="100%" focusable="false">{b.parts.map((p, k) => <Part key={k} p={p} mono={mono} />)}</svg>
      </span>
    );
  }
  if (b.path) {
    const box = b.box ? [b.box[0] - 0.3, b.box[1] - 0.3, b.box[2] + 0.6, b.box[3] + 0.6] : [0, 0, 24, 24];
    return (
      <span className={cls} data-kind="icon" data-wide={b.box ? 'true' : undefined} style={b.box ? { aspectRatio: `${box[2]} / ${box[3]}` } : undefined} aria-hidden="true">
        <svg viewBox={box.join(' ')} width="100%" height="100%" focusable="false"><path d={b.path} fill={mono ? 'currentColor' : readable(b.color)} /></svg>
      </span>
    );
  }
  return (
    <span className={cls} data-kind="mono" data-len={Math.min(4, b.text.length)} style={{ color: mono ? 'currentColor' : readable(b.color) }} aria-hidden="true">{b.text}</span>
  );
}
