// Settings storage, sound effects, vibration, crash reporting.
import CRASH from '../config/crash.json';

const KEY = 'ss-settings';
const DEFAULTS = { lang: 'en', sound: true, vibe: true, name: '', avatar: 0 };
export const settings = (() => {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
})();
if (!localStorage.getItem(KEY)) settings.avatar = Math.floor(Math.random() * 8);
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {} }

export function getBest(diff) { return +(localStorage.getItem('ss-best-' + diff) || 0); }
export function setBest(diff, v) { try { localStorage.setItem('ss-best-' + diff, String(v)); } catch {} }

// ---- sound (synthesized with WebAudio, works offline) ----
let ac = null;
function ctx() {
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}
function tone(freq, dur, { type = 'sine', vol = 0.18, delay = 0, slide = 0 } = {}) {
  const a = ctx(); if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
const SFX = {
  tap: () => tone(520, 0.07, { type: 'triangle', vol: 0.12, slide: 1.3 }),
  back: () => tone(420, 0.07, { type: 'triangle', vol: 0.1, slide: 0.75 }),
  correct: () => { tone(523, 0.14, { type: 'triangle' }); tone(659, 0.14, { type: 'triangle', delay: 0.09 }); tone(784, 0.26, { type: 'triangle', delay: 0.18 }); },
  wrong: () => { tone(220, 0.18, { type: 'sawtooth', vol: 0.08, slide: 0.8 }); tone(180, 0.22, { type: 'sawtooth', vol: 0.08, delay: 0.1, slide: 0.8 }); },
  hint: () => tone(880, 0.16, { type: 'sine', vol: 0.12, slide: 1.5 }),
  tick: () => tone(1000, 0.04, { type: 'square', vol: 0.05 }),
  end: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: 'triangle', delay: i * 0.11 })),
};
export function sfx(name) { if (settings.sound) try { SFX[name]?.(); } catch {} }
const VIBES = { tap: 8, correct: [20, 40, 30], wrong: [60, 40, 60], hint: 15, end: [30, 50, 30, 50, 60] };
export function vibe(name) { if (settings.vibe && navigator.vibrate) try { navigator.vibrate(VIBES[name] || 10); } catch {} }

// ---- crash reporting → ntfy ----
const SENT = 'ss-crash-sent';
let screenName = () => '';
export function initCrash(getScreen) {
  screenName = getScreen;
  window.addEventListener('error', (e) => report(e.error || e.message, 'error'));
  window.addEventListener('unhandledrejection', (e) => report(e.reason, 'promise'));
}
const seen = new Set();
export function report(err, source = 'caught') {
  try {
    if (navigator.webdriver && !window.__SS_CRASH_FORCE) return;
    if (import.meta.env.DEV) return;
    const msg = String(err?.message || err || 'unknown').replace(/\b[A-Z]{4}\b/g, '####').slice(0, 300);
    const stack = String(err?.stack || '').split('\n').slice(0, 6).join('\n').replace(/https?:\/\/[^/\s]+/g, '').slice(0, 900);
    const sig = msg + stack.slice(0, 120);
    if (seen.has(sig)) return; seen.add(sig);
    const now = Date.now();
    let sent = []; try { sent = JSON.parse(localStorage.getItem(SENT) || '[]').filter((t) => now - t < 3600e3); } catch {}
    if (sent.length >= CRASH.maxPerHour) return;
    sent.push(now); localStorage.setItem(SENT, JSON.stringify(sent));
    // ntfy.sh rejects requests with browser Sec-Fetch headers, so reports go through a tiny relay on ib-fix.com
    // (ibfix/scramble/crash.php), which forwards them to the ntfy topic in config/crash.json.
    fetch(CRASH.relay, {
      method: 'POST', keepalive: true, // text/plain body = simple CORS request, no preflight
      body: JSON.stringify({
        title: `Sentence Scramble ${__APP_VERSION__} crash`,
        message: `${msg}\nscreen: ${screenName()} · ${source} · ${navigator.userAgent.slice(0, 120)}\n${stack}`.slice(0, 1800),
      }),
    }).catch(() => {});
  } catch {}
}
