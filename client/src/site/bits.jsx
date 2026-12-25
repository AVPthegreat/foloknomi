// Small shared pieces for the site pages.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Header from './Header.jsx';
import { THEME } from '../theme.js';

const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

// A Google profile picture when it loads, else the initials (the picture may be blocked or missing).
export function UserAvatar({ user, size = 32 }) {
  const [broken, setBroken] = useState(false);
  const pic = user?.picture && !broken ? user.picture : null;
  return (
    <span className="uavatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} aria-hidden="true">
      {pic ? <img src={pic} alt="" width={size} height={size} referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : initials(user?.name)}
    </span>
  );
}

export function Footer() {
  return (
    <footer className="site-foot">
      <div className="wrap site-foot-row">
        <p className="muted small">Folonomy is a private game by Faurus for playing with friends.{THEME.disclaimer ? ` ${THEME.disclaimer}` : ''}</p>
        <nav className="site-foot-links" aria-label="Footer">
          <Link to="/rules">Rules</Link>
          <Link to="/leaderboard">Leaderboard</Link>
          <a href="https://faurus.app" rel="noopener">faurus.app</a>
        </nav>
      </div>
    </footer>
  );
}

export function Page({ title, children, wide = false }) {
  useEffect(() => { document.title = title ? `${title} · Folonomy` : 'Folonomy by Faurus'; }, [title]);
  return (
    <div className="site">
      <a className="skip" href="#main">Skip to content</a>
      <Header />
      <main id="main" className={wide ? 'wrap page page-wide' : 'wrap page'} tabIndex={-1}>{children}</main>
      <Footer />
    </div>
  );
}

export function Loading({ text = 'Loading…' }) {
  return <p className="muted" role="status">{text}</p>;
}

export const formatDate = (v) => {
  if (!v) return '';
  const d = new Date(typeof v === 'number' && v < 1e12 ? v * 1000 : v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const ordinal = (n) => {
  const v = Number(n);
  if (!v) return '';
  const s = ['th', 'st', 'nd', 'rd'];
  const m = v % 100;
  return `${v}${s[(m - 20) % 10] || s[m] || s[0]}`;
};
