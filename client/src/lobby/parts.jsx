// Small shared pieces for the lobby screens: logo, avatar, spinner, colour helpers, money.
import { FaurusMark } from '../logos/BrandLogo.jsx';
import Buddy from '../ui/Buddy.jsx';
import { Icon } from './icons.jsx';

// shared/theme.js playerColors (seat i gets colour i in the game). Pass `colors` to override.
export const PLAYER_COLORS = ['#0f8a9d', '#d6337f', '#7f8791', '#a3683a', '#788c14', '#5f7bd0', '#a5579c', '#b0605c'];

function lum(hex) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(h)) return 0.2;
  const ch = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
/** Dark or white ink, whichever has more contrast on `hex` (all theme colours land on dark ink, 4.6:1 or better). */
export function inkOn(hex) {
  const L = lum(hex);
  return (L + 0.05) / 0.0545 >= 1.05 / (L + 0.05) ? '#0a0c11' : '#ffffff';
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const a = Array.from(parts[0])[0] || '?';
  const b = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] : '';
  return (a + b).toUpperCase();
}

export function makeMoney(currency = '₹', locale = 'en-IN') {
  return (n) => `${currency}${Number(n).toLocaleString(locale)}`;
}

export function Logo({ size = 'md' }) {
  return (
    <span className={`fo-lb-logo fo-lb-logo-${size}`}>
      <span className="brand-mark" aria-hidden="true"><FaurusMark size={size === 'lg' ? 22 : 18} /></span>
      <span className="fo-lb-logo-word">Folonomy</span>
      <span className="brand-by">by Faurus</span>
    </span>
  );
}

export function Avatar({ name, color, avatar, computer = false, online = true, size = 46 }) {
  return (
    <span className="fo-lb-avatar" style={{ '--pc': color, '--ink': inkOn(color), '--sz': `${size}px` }} aria-hidden="true">
      {avatar ? <Buddy id={avatar} color={color} bust size={size} /> : initials(name)}
      {computer ? <span className="fo-lb-avatar-badge"><Icon name="cpu" size={12} strokeWidth={2} /></span> : null}
      {!computer && !online ? <span className="fo-lb-avatar-away" /> : null}
    </span>
  );
}

export function Spinner({ size = 18, label }) {
  return (
    <span className="fo-lb-spinner" style={{ '--sz': `${size}px` }} role={label ? 'status' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : 'true'} />
  );
}
