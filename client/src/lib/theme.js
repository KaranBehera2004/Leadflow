import { useSyncExternalStore } from 'react';

// Light or dark, chosen with the sun/moon button and remembered in this browser.
// index.html applies the saved choice before the first paint, so the page never flashes.
const KEY = 'leadflow_theme';
const BAR_COLOURS = { light: '#f3f5f8', dark: '#0a101d' };
const listeners = new Set();

function readSaved() {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

let current = readSaved();

function apply(theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOURS[theme]);
}

function publish(theme) {
  current = theme;
  apply(theme);
  listeners.forEach((listener) => listener());
}

export function setTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light';
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Private windows may refuse storage; the theme still applies for this visit.
  }
  publish(next);
}

export const toggleTheme = () => setTheme(current === 'dark' ? 'light' : 'dark');

// Another tab changed the theme: follow it.
window.addEventListener('storage', (event) => {
  if (event.key === KEY) publish(readSaved());
});

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useTheme() {
  return useSyncExternalStore(subscribe, () => current);
}
