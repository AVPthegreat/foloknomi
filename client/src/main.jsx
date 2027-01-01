import './mode.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/mona-sans/wght.css';
import './ui/folonomy.css';
import './lobby/lobby.css';
import './dialogs/dialogs.css';
import './app.css';
import './faurus.css';
import { loadTheme } from './theme.js';
import { loadRules } from './rules/live.js';
import { loadAccount } from './api.js';
import { start } from './net.js';
import App from './App.jsx';

start();
loadAccount();
Promise.allSettled([loadTheme(), loadRules().then((ok) => { document.documentElement.dataset.rules = ok ? 'server' : 'bundled'; })]).finally(() => {
  createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
});
