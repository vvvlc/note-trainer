// Version display and "new version deployed" detection.
// The running version comes from js/version.js loaded by index.html; the deployed version is read by
// fetching the same file from the server, bypassing every cache.

export const RUNNING_VERSION = self.APP_VERSION || '0.0.0';
export const CHANGELOG = self.APP_CHANGELOG || [];
const CHECK_EVERY_MS = 10 * 60 * 1000;
const K_LAST_SEEN = 'nt.lastSeenVersion';

export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

/** Fetch the deployed version.js and evaluate it in isolation: { version, changelog } or null when offline. */
export async function fetchDeployed() {
  try {
    const res = await fetch(`js/version.js?check=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const box = {};
    // Same-origin file we publish ourselves; evaluated with a private `self` so it can't touch the page.
    new Function('self', await res.text())(box);
    return box.APP_VERSION ? { version: box.APP_VERSION, changelog: box.APP_CHANGELOG || [] } : null;
  } catch {
    return null;
  }
}

/**
 * Calls onNewer({ version, changelog }) when the server has a newer version than the one running.
 * Checks at start, when the app returns to the foreground, and every 10 minutes.
 */
export function watchForUpdates(onNewer, onChecked) {
  let last = 0;
  const check = async (force = false) => {
    if (!force && Date.now() - last < 30 * 1000) return;
    last = Date.now();
    navigator.serviceWorker?.getRegistration?.().then((r) => r?.update()).catch(() => {});
    const d = await fetchDeployed();
    onChecked?.(d);
    if (d && compareVersions(d.version, RUNNING_VERSION) > 0) onNewer(d);
  };
  check(true);
  setInterval(() => check(true), CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  window.addEventListener('online', () => check(true));
  return () => check(true);
}

/** Returns the previously seen version if the app was just updated (and remembers the current one). */
export function justUpdatedFrom() {
  let prev = null;
  try {
    prev = localStorage.getItem(K_LAST_SEEN);
    localStorage.setItem(K_LAST_SEEN, RUNNING_VERSION);
  } catch { /* storage unavailable */ }
  return prev && compareVersions(RUNNING_VERSION, prev) > 0 ? prev : null;
}

export function changelogHtml(entries, running = RUNNING_VERSION) {
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  return entries.map((e) => `<div class="cl-entry${e.version === running ? ' cl-running' : ''}">
    <div class="cl-head"><b>v${esc(e.version)}</b> <span class="muted">${esc(e.date || '')}</span>${e.version === running ? ' <span class="cl-tag">running</span>' : ''}</div>
    <ul>${(e.items || []).map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('');
}
