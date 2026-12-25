// "Sign in with Google": Google's own rendered button (Google Identity Services), so the branding is official.
// The script loads once, on the first page that shows the button. The credential goes to our server (api.js).
import { useEffect, useRef, useState } from 'react';
import { useAccount, signInWithGoogle } from './api.js';

const GSI = 'https://accounts.google.com/gsi/client';
let loading = null;
let initFor = null;
function loadGsi() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = GSI; s.async = true; s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => { loading = null; reject(new Error('blocked')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

export default function GoogleButton({ size = 'large', text = 'signin_with', width, onSignedIn }) {
  const { clientId, error } = useAccount();
  const ref = useRef(null);
  const [state, setState] = useState('loading'); // loading | ready | failed
  const [busy, setBusy] = useState(false);
  const cb = useRef(onSignedIn);
  useEffect(() => { cb.current = onSignedIn; }, [onSignedIn]);

  useEffect(() => {
    if (!clientId) return undefined;
    let alive = true;
    loadGsi().then(() => {
      if (!alive || !ref.current) return;
      const id = window.google.accounts.id;
      if (initFor !== clientId) {
        id.initialize({
          client_id: clientId, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true, itp_support: true,
          callback: async (res) => {
            if (!res?.credential) return;
            setBusy(true);
            const user = await signInWithGoogle(res.credential);
            setBusy(false);
            if (user) cb.current?.(user);
          },
        });
        initFor = clientId;
      }
      ref.current.replaceChildren();
      id.renderButton(ref.current, {
        type: 'standard', theme: 'filled_black', size, text, shape: 'pill', logo_alignment: 'left',
        ...(width ? { width: String(width) } : {}),
      });
      setState('ready');
    }).catch(() => { if (alive) setState('failed'); });
    return () => { alive = false; };
  }, [clientId, size, text, width]);

  if (!clientId) return null; // sign-in is off on this server: guests only
  return (
    <div className="gbtn">
      <div ref={ref} className="gbtn-slot" aria-busy={busy || state === 'loading' || undefined} />
      {state === 'loading' ? <p className="muted small" role="status">Loading Google sign-in…</p> : null}
      {state === 'failed' ? <p className="small warn" role="alert">Google sign-in could not load (blocked by the browser or the network). You can still play as a guest.</p> : null}
      {busy ? <p className="muted small" role="status">Signing you in…</p> : null}
      {error ? <p className="small warn" role="alert">{error}</p> : null}
    </div>
  );
}
