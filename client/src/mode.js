// Light, dark, or whatever the device uses. The choice is saved on this device; the colours are in faurus.css.
import { useSyncExternalStore } from 'react';

const KEY = 'folonomy:mode';
const device = window.matchMedia('(prefers-color-scheme: dark)');
const subs = new Set();
let choice = 'device';
try { const v = localStorage.getItem(KEY); if (v === 'light' || v === 'dark') choice = v; } catch { /* ignore */ }

export const isDark = () => (choice === 'device' ? device.matches : choice === 'dark');
function apply() {
  document.documentElement.dataset.mode = isDark() ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark() ? '#111211' : '#f7f7f5');
  subs.forEach((f) => f());
}
export function setMode(v) {
  choice = v;
  try { localStorage.setItem(KEY, v); } catch { /* ignore */ }
  apply();
}
device.addEventListener('change', apply);
apply();

const sub = (f) => { subs.add(f); return () => subs.delete(f); };
export const useMode = () => useSyncExternalStore(sub, () => choice);
export const useDark = () => useSyncExternalStore(sub, isDark);
