// A company mark, drawn the same way on every square: the vector logo (or a monogram) in the brand colour.
import { BRANDS, fallbackBrand, readable } from './brands.js';

export function FaurusMark({ size = 24, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox="146 122 226 268" aria-hidden="true" focusable="false">
      <rect x="146" y="122" width="226" height="72" rx="16" fill="#FBF6F2" />
      <rect x="146" y="220" width="172" height="72" rx="16" fill="#FBF6F2" />
      <rect x="146" y="318" width="80" height="72" rx="16" fill="#FF6A2B" />
    </svg>
  );
}

export default function BrandLogo({ brand, name, className = '' }) {
  const b = (brand && BRANDS[brand]) || fallbackBrand(name);
  const cls = `brand-logo ${className}`.trim();
  if (b.faurus) return <span className={cls} data-kind="faurus" aria-hidden="true"><FaurusMark size="100%" /></span>;
  if (b.path) {
    const box = b.box ? [b.box[0] - 0.3, b.box[1] - 0.3, b.box[2] + 0.6, b.box[3] + 0.6] : [0, 0, 24, 24];
    return (
      <span className={cls} data-kind="icon" data-wide={b.box ? 'true' : undefined} style={b.box ? { aspectRatio: `${box[2]} / ${box[3]}` } : undefined} aria-hidden="true">
        <svg viewBox={box.join(' ')} width="100%" height="100%" focusable="false"><path d={b.path} fill={readable(b.color)} /></svg>
      </span>
    );
  }
  return (
    <span className={cls} data-kind="mono" data-len={Math.min(4, b.text.length)} style={{ color: readable(b.color) }} aria-hidden="true">{b.text}</span>
  );
}
