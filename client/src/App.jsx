// Routes: / (home), /r/:code (room: lobby then game, shareable), /u/:id (profile), /leaderboard, /rules, and a 404.
// The connection banner and the toast sit above every page.
import { BrowserRouter, Routes, Route } from 'react-router';
import { useNet, clearToast } from './net.js';
import { Icon } from './ui/icons.jsx';
import Home from './site/Home.jsx';
import RoomPage from './site/RoomPage.jsx';
import { Profile, Leaderboard, Rules, NotFound } from './site/Pages.jsx';

export default function App() {
  const net = useNet();
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/r/:code" element={<RoomPage />} />
        <Route path="/u/:id" element={<Profile />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/rules" element={<Rules />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      {net.room ? <ConnectionBanner status={net.status} /> : null}
      <Toast toast={net.toast} />
    </BrowserRouter>
  );
}

function ConnectionBanner({ status }) {
  if (status === 'open') return null;
  return (
    <div className="conn" role="status" data-tone={status === 'closed' ? 'bad' : 'wait'}>
      <Icon name="wifiOff" size={16} />
      <span>{status === 'closed' ? 'Connection lost. Reconnecting…' : 'Reconnecting…'}</span>
    </div>
  );
}

function Toast({ toast }) {
  return (
    <div className="toast-zone" aria-live="assertive" aria-atomic="true">
      {toast ? (
        <div key={toast.id} className="toast" data-tone={toast.tone}>
          <span>{toast.text}</span>
          <button type="button" className="fo-iconbtn toast-x" onClick={clearToast} aria-label="Dismiss message"><Icon name="close" size={16} /></button>
        </div>
      ) : null}
    </div>
  );
}
