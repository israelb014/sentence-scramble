// Service worker registration, update banner, install button.
let deferred = null;
const installListeners = new Set();
export const onInstallChange = (cb) => { installListeners.add(cb); cb(canInstall()); };
const notify = () => installListeners.forEach((cb) => cb(canInstall()));
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const canInstall = () => !!deferred && !isStandalone();

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; notify(); });
window.addEventListener('appinstalled', () => { deferred = null; notify(); });

export async function promptInstall() {
  if (!deferred) return;
  const d = deferred;
  d.prompt();
  try { await d.userChoice; } catch {}
  deferred = null; notify();
}

export function registerSW(showUpdate) {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  let wanted = false, reloading = false;
  // reload only when the user tapped Update (not when the first service worker takes control)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!wanted || reloading) return; reloading = true; location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const offer = (w) => showUpdate(() => { wanted = true; w.postMessage({ type: 'SKIP_WAITING' }); });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
      });
    });
    const check = () => reg.update().catch(() => {});
    setInterval(check, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }).catch(() => {});
}
