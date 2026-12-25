import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/folonomy.css';
import './lobby/lobby.css';
import './dialogs/dialogs.css';
import './app.css';
import { loadTheme } from './theme.js';
import { start } from './net.js';
import App from './App.jsx';

start();
loadTheme().finally(() => {
  createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
});
