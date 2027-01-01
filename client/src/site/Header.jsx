// The site header on every page outside a running game: "Folonomy by Faurus", the page links, and your account.
import { Link, NavLink, useNavigate } from 'react-router';
import { useAccount, signOut } from '../api.js';
import { UserAvatar } from './bits.jsx';
import { ModeButton } from '../bits.jsx';
import { FaurusMark } from '../logos/BrandLogo.jsx';

export function Brand({ small = false }) {
  return (
    <Link to="/" className={small ? 'brand brand-sm' : 'brand'} aria-label="Folonomy by Faurus, home">
      <span className="brand-mark"><FaurusMark size={18} /></span>
      <span className="brand-word">Folonomy</span>
      <span className="brand-by">by Faurus</span>
    </Link>
  );
}

export default function Header() {
  const { user, status, clientId } = useAccount();
  const nav = useNavigate();
  return (
    <header className="site-head">
      <div className="wrap site-head-row">
        <Brand />
        <nav className="site-nav" aria-label="Main">
          <NavLink to="/" end>Play</NavLink>
          <NavLink to="/leaderboard">Leaderboard</NavLink>
          <NavLink to="/rules">Rules</NavLink>
        </nav>
        <div className="site-acct">
          <ModeButton />
          {user ? (
            <>
              <Link to={`/u/${encodeURIComponent(user.id)}`} className="acct-chip" aria-label={`Your profile, ${user.name}`}>
                <UserAvatar user={user} size={28} />
                <span className="acct-name">{user.name}</span>
              </Link>
              <button type="button" className="btn btn-sm head-signout" onClick={async () => { await signOut(); nav('/'); }}>Sign out</button>
            </>
          ) : status === 'ready' && clientId ? (
            <Link to="/#signin" className="btn btn-sm" onClick={() => setTimeout(() => document.getElementById('signin')?.scrollIntoView({ block: 'center' }), 0)}>Sign in</Link>
          ) : null}
        </div>
      </div>
    </header>
  );
}
