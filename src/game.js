// Pure game logic (no DOM) – shared by the app and the unit tests.

export const DIFFS = ['easy', 'medium', 'hard'];
export const RULES = {
  easy:   { base: 100, time: 30 },
  medium: { base: 200, time: 45 },
  hard:   { base: 300, time: 60 },
};
export const WRONG_PENALTY = 25;
export const HINT_COST = 40;
export const MIN_POINTS = 10; // a solved sentence always earns something
export const SOLO_ROUNDS = 10;
export const MP_ROUNDS = 5;

export const tokens = (s) => s.trim().split(/\s+/);

/** All accepted orders of a bank item, as token arrays. */
export const orders = (item) => [item.s, ...(item.alt || [])].map(tokens);

/** Seeded PRNG (mulberry32) so multiplayer clients can share a seed. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Shuffle tokens so the result is never already a correct order (when possible). */
export function scramble(item, rand = Math.random) {
  const t = tokens(item.s);
  const ok = orders(item).map((o) => o.join(' '));
  for (let i = 0; i < 30; i++) {
    const s = shuffle(t, rand);
    if (!ok.includes(s.join(' '))) return s;
  }
  return t.slice().reverse();
}

/** Pick n distinct indices from a bank of size len. */
export function pickIndices(len, n, rand = Math.random) {
  return shuffle([...Array(len).keys()], rand).slice(0, Math.min(n, len));
}

/**
 * Check a full answer. Returns { correct, wrong: [indices of wrong positions] }.
 * The answer is compared with the accepted order it matches best.
 */
export function check(item, answer) {
  let best = null;
  for (const o of orders(item)) {
    const wrong = [];
    for (let i = 0; i < o.length; i++) if (answer[i] !== o[i]) wrong.push(i);
    if (!best || wrong.length < best.length) best = wrong;
    if (!wrong.length) break;
  }
  return { correct: best.length === 0, wrong: best };
}

/**
 * Hint: given the words placed so far, returns { keep, next }:
 * keep = how many placed words form a correct prefix (the rest go back),
 * next = the word to place after them.
 */
export function hint(item, placed) {
  let best = { keep: -1, order: null };
  for (const o of orders(item)) {
    let k = 0;
    while (k < placed.length && k < o.length && placed[k] === o[k]) k++;
    if (k > best.keep) best = { keep: k, order: o };
  }
  const { keep, order } = best;
  return { keep, next: keep < order.length ? order[keep] : null };
}

/** Points for one solved sentence. */
export function points(diff, secondsLeft, wrongChecks, hints) {
  const r = RULES[diff];
  const speed = Math.round((r.base * Math.max(0, secondsLeft)) / r.time);
  const total = r.base + speed - wrongChecks * WRONG_PENALTY - hints * HINT_COST;
  return { base: r.base, speed, penalty: wrongChecks * WRONG_PENALTY + hints * HINT_COST, total: Math.max(MIN_POINTS, total) };
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export function roomCode(rand = Math.random) {
  let c = '';
  for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
  return c;
}
export const validCode = (c) => /^[A-HJ-NP-Z]{4}$/.test(String(c || '').toUpperCase());
