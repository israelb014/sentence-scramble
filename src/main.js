import './styles.css';
import EASY from '../data/easy.json';
import MEDIUM from '../data/medium.json';
import HARD from '../data/hard.json';
import { RULES, HINT_COST, WRONG_PENALTY, SOLO_ROUNDS, MP_ROUNDS, tokens, orders, scramble, pickIndices, check, hint, points, rng, shuffle, roomCode, validCode } from './game.js';
import { t, setLang, getLang } from './i18n.js';
import { icon, avatar, ring, AVATARS } from './icons.js';
import { settings, saveSettings, sfx, vibe, initCrash, report, getBest, setBest } from './support.js';
import { registerSW, onInstallChange, promptInstall, canInstall } from './pwa.js';
import { createTransport } from './transport.js';

const BANK = { easy: EASY, medium: MEDIUM, hard: HARD };
const VERSION = __APP_VERSION__;
const MAX_PLAYERS = 5;
const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => `<span class="num">${v}</span>`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const siteUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');
const inviteUrl = (code) => `${siteUrl()}?room=${code}`;

let screen = 'home';
let cleanup = [];
const onLeave = (fn) => cleanup.push(fn);
function go(name, html, bind) {
  cleanup.forEach((fn) => { try { fn(); } catch (e) { report(e); } });
  cleanup = [];
  screen = name;
  app.innerHTML = `<main class="screen s-${name}" data-screen="${name}">${html}</main>`;
  app.firstElementChild.focus?.({ preventScroll: true });
  window.scrollTo(0, 0);
  bind?.(app.firstElementChild);
}
const $ = (root, sel) => root.querySelector(sel);
const on = (root, sel, ev, fn) => root.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));

function toast(text, ms = 2200) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = text; el.setAttribute('role', 'status');
  document.body.append(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}

function playerName() {
  if (!settings.name) { settings.name = `${t('namePh')} ${10 + Math.floor(Math.random() * 90)}`; saveSettings(); }
  return settings.name.slice(0, 16);
}

const topBar = (title, backTo = 'home') => `<header class="bar"><button class="icon-btn" data-back="${backTo}" aria-label="${t('back')}">${icon('back', 'flip-rtl')}</button><h2>${esc(title)}</h2><span class="bar-gap"></span></header>`;
function bindBack(root, handlers = {}) {
  on(root, '[data-back]', 'click', (e) => {
    const to = e.currentTarget.dataset.back;
    (handlers[to] || ROUTES[to] || home)();
  });
}

// ---------------- Home ----------------
function home() {
  go('home', `
  <header class="home-top">
    <button class="icon-btn" id="gear" aria-label="${t('settings')}">${icon('gear')}</button>
  </header>
  <section class="hero" aria-label="Sentence Scramble">
    <h1 class="logo" dir="ltr"><span class="lt l1">Sentence</span><span class="lt l2">Scramble</span></h1>
    <p class="tagline">${t('tagline')}</p>
  </section>
  <nav class="modes">
    <button class="mode mode-primary" id="m-solo">${icon('play')}<span><b>${t('solo')}</b><small>${t('soloSub')}</small></span></button>
    <button class="mode" id="m-friends">${icon('users')}<span><b>${t('friends')}</b><small>${t('friendsSub')}</small></span></button>
    <button class="mode" id="m-practice">${icon('target')}<span><b>${t('practice')}</b><small>${t('practiceSub')}</small></span></button>
  </nav>
  <button class="btn btn-ghost install-btn" id="install" hidden>${icon('download')}<span>${t('install')}</span></button>
  `, (root) => {
    on(root, '#gear', 'click', settingsScreen);
    on(root, '#m-solo', 'click', () => levels('solo'));
    on(root, '#m-practice', 'click', () => levels('practice'));
    on(root, '#m-friends', 'click', () => friends());
    on(root, '#install', 'click', promptInstall);
    const ib = $(root, '#install');
    onInstallChange((ok) => { ib.hidden = !ok; });
  });
}

// ---------------- Level picker ----------------
function levels(mode) {
  go('levels', `${topBar(mode === 'solo' ? t('solo') : t('practice'))}
  <h1 class="title">${t('chooseLevel')}</h1>
  <div class="levels">
    ${['easy', 'medium', 'hard'].map((d, i) => `<button class="level lv-${d}" data-diff="${d}">
      <span class="pips" aria-hidden="true">${[0, 1, 2].map((k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</span>
      <span class="lv-text"><b>${t(d)}</b><small>${t(mode === 'solo' ? d + 'Sub' : d + 'P')}</small></span>
      ${mode === 'solo' && getBest(d) ? `<span class="lv-best">${t('best')} ${getBest(d)}</span>` : ''}
    </button>`).join('')}
  </div>`, (root) => {
    bindBack(root);
    on(root, '[data-diff]', 'click', (e) => {
      const d = e.currentTarget.dataset.diff;
      sfx('tap');
      mode === 'solo' ? solo(d) : practice(d);
    });
  });
}

// ---------------- Round (shared by Solo / Practice / Friends) ----------------
function flip(container, fn) {
  const before = new Map();
  container.querySelectorAll('[data-id]').forEach((el) => before.set(el.dataset.id, el.getBoundingClientRect()));
  fn();
  if (reduced()) return;
  container.querySelectorAll('[data-id]').forEach((el) => {
    const b = before.get(el.dataset.id); if (!b) return;
    const a = el.getBoundingClientRect();
    const dx = b.left - a.left, dy = b.top - a.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.9,.25,1.1)' });
  });
}

/**
 * Mounts a round into root (expects .timer-slot, .board, .tools, .feedback).
 * opts: { item, diff, mode: 'solo'|'practice'|'mp', rand, onEnd(result), onProgress(n,total), nextLabel, onNext }
 */
function mountRound(root, opts) {
  const { item, diff, mode } = opts;
  const timed = mode !== 'practice';
  const scored = mode !== 'practice';
  const total = tokens(item.s).length;
  const limit = RULES[diff].time;
  let tiles = scramble(item, opts.rand).map((w, i) => ({ id: 't' + i, w }));
  let placed = []; // tile ids
  let wrongPos = [];
  let hints = 0, wrongChecks = 0, over = false;
  const t0 = performance.now();
  const board = $(root, '.board');
  const answer = $(root, '.answer');
  const pool = $(root, '.pool');
  const fb = $(root, '.feedback');
  const byId = (id) => tiles.find((x) => x.id === id);
  const placedWords = () => placed.map((id) => byId(id).w);

  function render() {
    const slots = placed.map((id, i) => `<button class="tile placed ${wrongPos.includes(i) ? 'wrong' : ''}" data-id="${id}" ${over ? 'disabled' : ''}>${esc(byId(id).w)}</button>`).join('')
      + Array.from({ length: total - placed.length }, (_, i) => `<span class="slot ${i === 0 && !over ? 'next' : ''}"></span>`).join('');
    answer.innerHTML = slots;
    const free = tiles.filter((x) => !placed.includes(x.id));
    pool.innerHTML = free.map((x) => `<button class="tile" data-id="${x.id}" ${over ? 'disabled' : ''}>${esc(x.w)}</button>`).join('');
    $(root, '.answer-hint').hidden = placed.length > 0;
    opts.onProgress?.(placed.length, total);
  }
  const update = (fn) => flip(board, () => { fn(); render(); });

  function place(id) {
    if (over) return;
    update(() => { placed.push(id); wrongPos = []; });
    sfx('tap'); vibe('tap');
    if (placed.length === total) setTimeout(doCheck, 160);
  }
  function unplace(id) {
    if (over) return;
    update(() => { placed = placed.filter((x) => x !== id); wrongPos = []; });
    sfx('back');
  }
  function doCheck() {
    if (over || placed.length !== total) return;
    const r = check(item, placedWords());
    if (r.correct) return finish(true);
    wrongChecks++;
    wrongPos = r.wrong;
    render();
    answer.classList.remove('shake'); void answer.offsetWidth; answer.classList.add('shake');
    sfx('wrong'); vibe('wrong');
    status(t('wrong'), 'bad');
    if (scored) penaltyPop(`−${WRONG_PENALTY}`);
  }
  function status(text, kind = '') {
    const s = $(root, '.status'); s.textContent = text; s.className = `status ${kind}`;
  }
  function penaltyPop(text) {
    const el = document.createElement('div'); el.className = 'pop pop-bad num'; el.textContent = text;
    $(root, '.answer-card').append(el); setTimeout(() => el.remove(), 900);
  }
  function doHint() {
    if (over) return;
    const h = hint(item, placedWords());
    if (!h.next) return;
    update(() => {
      placed = placed.slice(0, h.keep); wrongPos = [];
      const tile = tiles.find((x) => !placed.includes(x.id) && x.w === h.next);
      if (tile) placed.push(tile.id);
    });
    hints++;
    sfx('hint'); vibe('hint');
    if (scored) penaltyPop(`−${HINT_COST}`);
    if (placed.length === total) setTimeout(doCheck, 160);
  }
  function doUndo() { if (!over && placed.length) unplace(placed[placed.length - 1]); }
  function doShuffle() {
    if (over) return;
    update(() => {
      const free = shuffle(tiles.filter((x) => !placed.includes(x.id)));
      tiles = [...tiles.filter((x) => placed.includes(x.id)), ...free];
    });
    sfx('tap');
  }

  // timer
  let raf = 0, lastSec = -1;
  const ringFg = $(root, '.timer-slot .ring-fg');
  const secEl = $(root, '.timer-slot .ring-in');
  const circ = ringFg ? parseFloat(ringFg.getAttribute('stroke-dasharray')) : 0;
  const left = () => Math.max(0, limit - (performance.now() - t0) / 1000);
  function tick() {
    if (over || !timed) return;
    const l = left();
    ringFg.style.strokeDashoffset = (circ * (1 - l / limit)).toFixed(2);
    const s = Math.ceil(l);
    if (s !== lastSec) {
      lastSec = s; secEl.textContent = s;
      $(root, '.timer-slot').classList.toggle('low', s <= 5);
      if (s <= 5 && s > 0) sfx('tick');
    }
    if (l <= 0) return finish(false);
    raf = requestAnimationFrame(tick);
  }

  function finish(solved) {
    over = true; cancelAnimationFrame(raf);
    const secs = timed ? left() : 0;
    const pts = solved && scored ? points(diff, secs, wrongChecks, hints) : null;
    if (!solved) {
      // reveal the answer
      const o = orders(item)[0];
      answer.innerHTML = o.map((w) => `<span class="tile placed reveal">${esc(w)}</span>`).join('');
      pool.innerHTML = '';
      sfx('wrong'); vibe('wrong');
    } else {
      render();
      $(root, '.answer-card').classList.add('win');
      sfx('correct'); vibe('correct');
      if (pts) {
        const el = document.createElement('div'); el.className = 'pop pop-good num'; el.textContent = `+${pts.total}`;
        $(root, '.answer-card').append(el);
      }
    }
    root.querySelectorAll('.tools button').forEach((b) => { b.disabled = true; });
    status('', '');
    const he = getLang() === 'he' ? `<p class="he-tr" dir="rtl" lang="he">${esc(item.he)}</p>` : '';
    fb.innerHTML = `<div class="fb-card ${solved ? 'ok' : 'bad'}">
      <div class="fb-head">${icon(solved ? 'check' : 'clock')}<b>${solved ? t('correct') : t('timeUp')}</b>${pts ? `<span class="fb-pts">${num('+' + pts.total)}</span>` : ''}</div>
      ${pts ? `<p class="fb-break"><span>${t(diff)} ${pts.base}</span><span>${t('speedBonus')} ${num('+' + pts.speed)}</span>${pts.penalty ? `<span class="neg">${t('penalties')} ${num('−' + pts.penalty)}</span>` : ''}</p>` : ''}
      ${!solved ? `<p class="fb-ans"><span>${t('answerWas')}</span> <span dir="ltr" lang="en">${esc(item.s)}</span></p>` : ''}
      ${he}
      ${opts.nextLabel ? `<button class="btn btn-primary" id="next">${esc(opts.nextLabel)}</button>` : `<p class="wait">${t('waitingOthers')}</p>`}
    </div>`;
    fb.hidden = false;
    const nb = $(fb, '#next');
    if (nb) { nb.addEventListener('click', () => opts.onNext?.()); setTimeout(() => nb.focus({ preventScroll: true }), 50); }
    opts.onEnd?.({ solved, pts: pts ? pts.total : 0, firstTry: solved && wrongChecks === 0 && hints === 0, secs });
  }

  pool.addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) place(b.dataset.id); });
  answer.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) unplace(b.dataset.id); });
  on(root, '[data-tool=hint]', 'click', doHint);
  on(root, '[data-tool=undo]', 'click', doUndo);
  on(root, '[data-tool=shuffle]', 'click', doShuffle);
  render();
  if (timed) raf = requestAnimationFrame(tick);
  return { stop() { over = true; cancelAnimationFrame(raf); }, isOver: () => over };
}

function playHtml({ head, timed, hintCost }) {
  return `<header class="play-top">${head}</header>
  ${timed ? `<div class="timer-slot">${ring(1, { size: 76, stroke: 7, inner: '' })}</div>` : ''}
  <div class="mp-strip" hidden></div>
  <section class="board">
    <div class="answer-card card">
      <p class="answer-hint">${t('tapHere')}</p>
      <div class="answer" dir="ltr" lang="en"></div>
    </div>
    <p class="status" aria-live="polite"></p>
    <div class="pool" dir="ltr" lang="en"></div>
  </section>
  <div class="tools">
    <button class="tool" data-tool="hint">${icon('bulb')}<span>${t('hint')}${hintCost ? ` <em class="num">−${HINT_COST}</em>` : ''}</span></button>
    <button class="tool" data-tool="undo">${icon('undo')}<span>${t('undo')}</span></button>
    <button class="tool" data-tool="shuffle">${icon('shuffle')}<span>${t('shuffle')}</span></button>
  </div>
  <div class="feedback" hidden></div>`;
}

// ---------------- Solo ----------------
function solo(diff) {
  const idx = pickIndices(BANK[diff].length, SOLO_ROUNDS);
  const game = { diff, idx, round: 0, score: 0, firstTry: 0, solved: 0 };
  const next = () => {
    if (game.round >= SOLO_ROUNDS) return soloSummary(game);
    const item = BANK[diff][idx[game.round]];
    go('play', playHtml({
      timed: true, hintCost: true,
      head: `<button class="icon-btn" id="quit" aria-label="${t('quit')}">${icon('x')}</button>
        <div class="hstat"><small>${t('round')}</small><b>${game.round + 1}<i>/${SOLO_ROUNDS}</i></b></div>
        <div class="hstat hstat-end"><small>${t('score')}</small><b class="score-val">${game.score}</b></div>`,
    }), (root) => {
      on(root, '#quit', 'click', () => home());
      const r = mountRound(root, {
        item, diff, mode: 'solo', nextLabel: game.round + 1 >= SOLO_ROUNDS ? t('finished') : t('next'),
        onEnd: (res) => {
          game.score += res.pts; game.solved += res.solved ? 1 : 0; game.firstTry += res.firstTry ? 1 : 0;
          countUp($(root, '.score-val'), game.score - res.pts, game.score);
        },
        onNext: () => { game.round++; next(); },
      });
      onLeave(() => r.stop());
    });
  };
  next();
}

function countUp(el, from, to) {
  if (!el) return;
  if (reduced() || from === to) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 600);
    el.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
}

function soloSummary(game) {
  const prev = getBest(game.diff);
  const isBest = game.score > prev;
  if (isBest) setBest(game.diff, game.score);
  const acc = game.firstTry / SOLO_ROUNDS;
  sfx('end'); vibe('end');
  go('summary', `
  <h1 class="title center">${t('gameOver')}</h1>
  <section class="card summary">
    <p class="sum-label">${t('totalScore')} · ${t(game.diff)}</p>
    <p class="sum-score">${game.score}</p>
    ${isBest ? `<p class="sum-best">${icon('crown')}${t('newBest')}</p>` : `<p class="sum-prev">${t('best')}: ${Math.max(prev, game.score)}</p>`}
    <div class="sum-rings">
      <figure>${ring(acc, { size: 96, stroke: 9, cls: 'acc', inner: `<b>${Math.round(acc * 100)}%</b>` })}<figcaption>${t('accuracy')}</figcaption></figure>
      <figure>${ring(game.solved / SOLO_ROUNDS, { size: 96, stroke: 9, cls: 'good', inner: `<b>${game.solved}/${SOLO_ROUNDS}</b>` })}<figcaption>${t('sentencesSolved')}</figcaption></figure>
    </div>
  </section>
  <div class="row-btns">
    <button class="btn btn-primary" id="again">${icon('refresh')}<span>${t('playAgain')}</span></button>
    <button class="btn btn-ghost" id="home">${icon('home')}<span>${t('home')}</span></button>
  </div>`, (root) => {
    on(root, '#again', 'click', () => solo(game.diff));
    on(root, '#home', 'click', home);
  });
}

// ---------------- Practice ----------------
function practice(diff) {
  let solved = 0;
  let recent = [];
  const next = () => {
    let i;
    do { i = Math.floor(Math.random() * BANK[diff].length); } while (recent.includes(i));
    recent = [...recent.slice(-30), i];
    const item = BANK[diff][i];
    go('play', playHtml({
      timed: false, hintCost: false,
      head: `<button class="icon-btn" id="quit" aria-label="${t('quit')}">${icon('x')}</button>
        <div class="hstat"><small>${t('practice')}</small><b>${t(diff)}</b></div>
        <div class="hstat hstat-end"><small>${t('solved')}</small><b class="score-val">${solved}</b></div>`,
    }), (root) => {
      on(root, '#quit', 'click', () => home());
      mountRound(root, {
        item, diff, mode: 'practice', nextLabel: t('next'),
        onEnd: (res) => { if (res.solved) { solved++; countUp($(root, '.score-val'), solved - 1, solved); } },
        onNext: next,
      });
    });
  };
  next();
}

// ---------------- Settings ----------------
function settingsScreen() {
  const toggle = (id, val) => `<button class="switch" role="switch" id="${id}" aria-checked="${val}"><span></span></button>`;
  go('settings', `${topBar(t('settings'))}
  <section class="card set-list">
    <div class="set-row"><span class="set-l">${icon('globe')}${t('language')}</span>
      <div class="seg" role="radiogroup" aria-label="${t('language')}">
        <button role="radio" data-lang="en" aria-checked="${getLang() === 'en'}" lang="en">English</button>
        <button role="radio" data-lang="he" aria-checked="${getLang() === 'he'}" lang="he">עברית</button>
      </div></div>
    <div class="set-row"><span class="set-l">${icon('sound')}${t('sound')}</span>${toggle('snd', settings.sound)}</div>
    <div class="set-row"><span class="set-l">${icon('vibrate')}${t('vibration')}</span>${toggle('vib', settings.vibe)}</div>
  </section>
  <section class="card set-list">
    <label class="set-col"><span class="set-l">${icon('user')}${t('playerName')}</span>
      <input id="name" maxlength="16" autocomplete="nickname" placeholder="${t('namePh')}" value="${esc(settings.name)}"></label>
    <div class="set-col"><span class="set-l">${t('avatar')}</span>
      <div class="avatars" role="radiogroup" aria-label="${t('avatar')}">${AVATARS.map((_, i) => `<button role="radio" aria-label="${t('avatar')} ${i + 1}" aria-checked="${settings.avatar === i}" data-av="${i}">${avatar(i, 44)}</button>`).join('')}</div></div>
  </section>
  <button class="btn btn-ghost install-btn" id="install" hidden>${icon('download')}<span>${t('install')}</span></button>
  <p class="version">${t('version')} <span dir="ltr" id="ver">${esc(VERSION)}</span></p>`, (root) => {
    bindBack(root);
    on(root, '[data-lang]', 'click', (e) => {
      settings.lang = e.currentTarget.dataset.lang; saveSettings(); setLang(settings.lang);
      document.title = 'Sentence Scramble';
      settingsScreen();
    });
    on(root, '#snd', 'click', (e) => { settings.sound = !settings.sound; saveSettings(); e.currentTarget.setAttribute('aria-checked', settings.sound); sfx('tap'); });
    on(root, '#vib', 'click', (e) => { settings.vibe = !settings.vibe; saveSettings(); e.currentTarget.setAttribute('aria-checked', settings.vibe); vibe('tap'); });
    on(root, '#name', 'input', (e) => { settings.name = e.target.value.trim().slice(0, 16); saveSettings(); });
    on(root, '[data-av]', 'click', (e) => {
      settings.avatar = +e.currentTarget.dataset.av; saveSettings();
      root.querySelectorAll('[data-av]').forEach((b) => b.setAttribute('aria-checked', b === e.currentTarget));
      sfx('tap');
    });
    on(root, '#install', 'click', promptInstall);
    const ib = $(root, '#install');
    onInstallChange((ok) => { ib.hidden = !ok; });
  });
}

// ---------------- Play with friends ----------------
function friends(prefill = '', err = '') {
  go('friends', `${topBar(t('friends'))}
  <div class="me-card card"><button class="me-av" id="me-av" aria-label="${t('avatar')}">${avatar(settings.avatar, 56)}</button>
    <label><small>${t('playerName')}</small><input id="name" maxlength="16" value="${esc(settings.name)}" placeholder="${t('namePh')}"></label></div>
  ${err ? `<p class="err" role="alert">${esc(err)}</p>` : ''}
  <button class="btn btn-primary btn-big" id="create">${icon('crown')}<span>${t('createRoom')}</span></button>
  <section class="card join-card">
    <h3>${t('joinRoom')}</h3>
    <form id="join" class="join-row">
      <input id="code" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="${t('roomCodePh')}" value="${esc(prefill)}" dir="ltr" aria-label="${t('roomCode')}">
      <button class="btn btn-accent" type="submit">${t('join')}</button>
    </form>
  </section>`, (root) => {
    bindBack(root);
    const saveName = () => { const v = $(root, '#name').value.trim(); if (v) { settings.name = v.slice(0, 16); saveSettings(); } };
    on(root, '#me-av', 'click', (e) => {
      settings.avatar = (settings.avatar + 1) % AVATARS.length; saveSettings();
      e.currentTarget.innerHTML = avatar(settings.avatar, 56); sfx('tap');
    });
    on(root, '#create', 'click', () => { saveName(); openRoom(null); });
    const code = $(root, '#code');
    code.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''); });
    $(root, '#join').addEventListener('submit', (e) => {
      e.preventDefault(); saveName();
      const c = code.value.toUpperCase();
      if (!validCode(c)) { code.classList.remove('shake'); void code.offsetWidth; code.classList.add('shake'); return; }
      openRoom(c);
    });
  });
}

/** Room session. code=null → create as host. */
async function openRoom(code) {
  if (!navigator.onLine) return friends(code || '', t('offlineMp'));
  const isHost = !code;
  const me = { id: Math.random().toString(36).slice(2, 10), name: playerName(), avatar: settings.avatar, host: isHost, t: Date.now(), st: 'lobby' };
  go('connecting', `<div class="center-fill"><div class="spinner"></div><p>${t('connecting')}</p></div>`);
  let tr;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const c = code || roomCode();
      tr = createTransport(c, me);
      await tr.connect();
      if (!isHost) break;
      await new Promise((r) => setTimeout(r, 700));
      if (!tr.presence().some((p) => p.host && p.id !== me.id)) { code = c; break; }
      await tr.close(); tr = null; // code in use → try another
    }
    if (!tr) throw new Error('no-code');
  } catch (e) {
    try { await tr?.close(); } catch {}
    return friends(code || '', t('connectFail'));
  }
  if (!isHost) {
    // wait for the host to appear
    const ok = await new Promise((res) => {
      const done = (v) => { clearTimeout(to); res(v); };
      const to = setTimeout(() => done(tr.presence().some((p) => p.host)), 4000);
      tr.onPresence((l) => { if (l.some((p) => p.host)) done(true); });
      if (tr.presence().some((p) => p.host)) done(true);
    });
    const list = sortPlayers(tr.presence());
    const host = list.find((p) => p.host);
    const err = !ok || !host ? t('roomMissing') : host.st !== 'lobby' || list.findIndex((p) => p.id === me.id) >= MAX_PLAYERS ? t('roomFull') : '';
    if (err) { await tr.close(); return friends(code, err); }
  }
  room(tr, me, code);
}

const sortPlayers = (l) => l.slice().sort((a, b) => (b.host - a.host) || a.t - b.t || (a.id < b.id ? -1 : 1));

function room(tr, me, code) {
  const R = {
    players: [], diff: 'easy', game: null, prog: {}, ended: false,
  };
  let view = null; // current mounted round
  let timers = [];
  const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };
  let leaving = false;
  async function leave(to = home, msg = '') {
    if (leaving) return; leaving = true;
    clearTimers(); view?.stop?.();
    window.removeEventListener('pagehide', onHide);
    try { await tr.close(); } catch {}
    history.replaceState(null, '', location.pathname);
    if (msg) toast(msg, 3500);
    to();
  }
  const onHide = () => { try { tr.close(); } catch {} };
  window.addEventListener('pagehide', onHide);

  const active = () => sortPlayers(tr.presence()).slice(0, MAX_PLAYERS);
  const nameOf = (id) => R.players.find((p) => p.id === id) || R.game?.roster?.find((p) => p.id === id);

  tr.onPresence(() => {
    if (leaving) return;
    R.players = active();
    if (!me.host && !R.players.some((p) => p.host)) return leave(home, t('hostLeft'));
    if (screen === 'lobby') renderLobbyPlayers();
    if (screen === 'mpplay') renderStrip();
    if (me.host && R.game && R.game.phase === 'play') maybeEndRound();
  });

  tr.onMessage((m) => {
    if (window.__ssDebug) console.log("MSG", me.host ? "host" : "guest", JSON.stringify(m).slice(0, 160), "phase", R.game?.phase, "r", R.game?.r);
    if (leaving) return;
    if (m.type === 'lobby' && !me.host) { R.diff = m.diff; if (screen === 'lobby') renderLobby(); else if (m.reset) { R.game = null; renderLobby(); } }
    if (m.type === 'hello' && me.host) { tr.send('lobby', { diff: R.diff }); }
    if (m.type === 'start' && !me.host) startGame(m);
    if (m.type === 'round' && !me.host) startRound(m.r);
    if (m.type === 'prog' && R.game) { R.prog[m.from] = m; if (screen === 'mpplay') renderStrip(); }
    if (m.type === 'done' && R.game) {
      R.prog[m.from] = { ...(R.prog[m.from] || {}), r: m.r, n: m.total, total: m.total, done: true, pts: m.pts };
      if (me.host) { R.game.doneIds[m.r] ||= {}; R.game.doneIds[m.r][m.from] = m.pts; maybeEndRound(); }
      if (screen === 'mpplay') renderStrip();
    }
    if (m.type === 'results' && !me.host) later(() => showResults(m), 1200);
  });

  // -------- lobby --------
  function renderLobby() {
    R.players = active();
    go('lobby', `<header class="bar"><button class="icon-btn" id="leave" aria-label="${t('leave')}">${icon('door', 'flip-rtl')}</button><h2>${t('friends')}</h2><span class="bar-gap"></span></header>
    <section class="card code-card">
      <small>${t('roomCode')}</small>
      <p class="code" dir="ltr" id="room-code">${code.split('').map((c) => `<span class="tile">${c}</span>`).join('')}</p>
    </section>
    <section class="card">
      <h3>${t('players')} <span class="count" id="pcount"></span></h3>
      <ul class="plist" id="plist"></ul>
    </section>
    <section class="card">
      <h3>${t('level')}</h3>
      <div class="seg seg-3" role="radiogroup" aria-label="${t('level')}">${['easy', 'medium', 'hard'].map((d) => `<button role="radio" data-diff="${d}" aria-checked="${R.diff === d}" ${me.host ? '' : 'disabled'}>${t(d)}</button>`).join('')}</div>
    </section>
    <section class="card invite">
      <h3>${t('invite')}</h3>
      <p class="invite-msg" id="invite-msg">${esc(t('inviteMsg', code, inviteUrl(code)))}</p>
      <div class="share-row">
        <button class="share-btn" id="sh-share">${icon('share')}<span>${t('share')}</span></button>
        <button class="share-btn" id="sh-copy">${icon('copy')}<span>${t('copyLink')}</span></button>
        <a class="share-btn wa" id="sh-wa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(t('inviteMsg', code, inviteUrl(code)))}">${icon('whatsapp')}<span>WhatsApp</span></a>
        <a class="share-btn tg" id="sh-tg" target="_blank" rel="noopener" href="https://t.me/share/url?url=${encodeURIComponent(inviteUrl(code))}&text=${encodeURIComponent(t('inviteMsg', code, '').replace(/:\s*$/, ''))}">${icon('telegram')}<span>Telegram</span></a>
      </div>
    </section>
    <div class="lobby-foot">${me.host ? `<button class="btn btn-primary btn-big" id="start">${icon('play')}<span>${t('start')}</span></button><p class="muted" id="need"></p>` : `<p class="muted waiting"><span class="dots"></span>${t('waitingHost')}</p>`}</div>`, (root) => {
      on(root, '#leave', 'click', () => leave());
      on(root, '[data-diff]', 'click', (e) => {
        if (!me.host) return;
        R.diff = e.currentTarget.dataset.diff; tr.send('lobby', { diff: R.diff });
        root.querySelectorAll('[data-diff]').forEach((b) => b.setAttribute('aria-checked', b.dataset.diff === R.diff));
      });
      const msg = t('inviteMsg', code, inviteUrl(code));
      const shareBtn = $(root, '#sh-share');
      if (!navigator.share) shareBtn.hidden = true;
      shareBtn.addEventListener('click', () => navigator.share({ title: 'Sentence Scramble', text: msg }).catch(() => {}));
      on(root, '#sh-copy', 'click', async () => {
        try { await navigator.clipboard.writeText(inviteUrl(code)); } catch {
          const ta = document.createElement('textarea'); ta.value = inviteUrl(code); document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
        }
        toast(t('copied'));
      });
      on(root, '#start', 'click', hostStart);
      renderLobbyPlayers();
    });
  }
  function renderLobbyPlayers() {
    const ul = document.getElementById('plist'); if (!ul) return;
    ul.innerHTML = R.players.map((p) => `<li class="${p.id === me.id ? 'me' : ''}">${avatar(p.avatar, 40)}<span class="pname">${esc(p.name)}</span>${p.host ? `<span class="badge">${icon('crown')}${t('host')}</span>` : ''}${p.id === me.id ? `<span class="badge badge-you">${t('you')}</span>` : ''}</li>`).join('');
    document.getElementById('pcount').textContent = `${R.players.length}/${MAX_PLAYERS}`;
    const st = document.getElementById('start');
    if (st) { st.disabled = R.players.length < 2; document.getElementById('need').textContent = R.players.length < 2 ? t('needTwo') : ''; }
  }

  // -------- game --------
  function hostStart() {
    if (R.players.length < 2) return;
    const seed = Math.floor(Math.random() * 2 ** 31);
    const idx = pickIndices(BANK[R.diff].length, MP_ROUNDS, rng(seed));
    const roster = R.players.map(({ id, name, avatar: a }) => ({ id, name, avatar: a }));
    const m = { diff: R.diff, idx, seed, roster };
    me.st = 'game'; tr.track({ ...me });
    tr.send('start', m);
    startGame(m);
    later(() => hostRound(0), 300);
  }
  function startGame(m) {
    R.game = { diff: m.diff, idx: m.idx, seed: m.seed, roster: m.roster, totals: Object.fromEntries(m.roster.map((p) => [p.id, 0])), r: -1, phase: 'wait', doneIds: {} };
    R.diff = m.diff;
  }
  function hostRound(r) {
    tr.send('round', { r });
    startRound(r);
    const limit = RULES[R.game.diff].time;
    later(() => maybeEndRound(true), (limit + 3) * 1000);
  }
  function startRound(r) {
    if (!R.game || r <= R.game.r) return;
    clearTimers();
    R.game.r = r; R.game.phase = 'play'; R.prog = {};
    const item = BANK[R.game.diff][R.game.idx[r]];
    view?.stop?.();
    go('mpplay', playHtml({
      timed: true, hintCost: true,
      head: `<button class="icon-btn" id="quit" aria-label="${t('leave')}">${icon('door', 'flip-rtl')}</button>
        <div class="hstat"><small>${t('round')}</small><b>${r + 1}<i>/${MP_ROUNDS}</i></b></div>
        <div class="hstat hstat-end"><small>${t('score')}</small><b class="score-val">${R.game.totals[me.id] || 0}</b></div>`,
    }), (root) => {
      on(root, '#quit', 'click', () => leave());
      $(root, '.mp-strip').hidden = false;
      renderStrip();
      let lastSent = 0, pend = null;
      view = mountRound(root, {
        item, diff: R.game.diff, mode: 'mp', rand: rng(R.game.seed + r * 7919),
        onProgress: (n, total) => {
          R.prog[me.id] = { r, n, total };
          renderStrip();
          const send = () => { lastSent = Date.now(); tr.send('prog', { r, n, total }); };
          clearTimeout(pend);
          if (Date.now() - lastSent > 250) send(); else pend = setTimeout(send, 250);
        },
        onEnd: (res) => {
          clearTimeout(pend);
          const total = tokens(item.s).length;
          R.prog[me.id] = { r, n: total, total, done: true, pts: res.pts };
          renderStrip();
          tr.send('done', { r, pts: res.pts, total });
          if (me.host) { R.game.doneIds[r] ||= {}; R.game.doneIds[r][me.id] = res.pts; maybeEndRound(); }
        },
      });
    });
  }
  function renderStrip() {
    const el = document.querySelector('.mp-strip'); if (!el || !R.game) return;
    const ids = R.game.roster.filter((p) => R.players.some((q) => q.id === p.id));
    el.innerHTML = ids.map((p) => {
      const pr = R.prog[p.id];
      const frac = pr && pr.r === R.game.r ? pr.n / pr.total : 0;
      const done = pr?.done && pr.r === R.game.r;
      return `<div class="mp-p ${done ? 'done' : ''} ${p.id === me.id ? 'me' : ''}">${ring(done ? 1 : frac, { size: 52, stroke: 4, cls: done ? 'good' : 'prog', inner: avatar(p.avatar, 36) })}<span>${esc(p.id === me.id ? t('you') : p.name)}</span></div>`;
    }).join('');
  }
  function maybeEndRound(force = false) {
    const g = R.game; if (!g || g.phase !== 'play') return;
    const done = g.doneIds[g.r] || {};
    const present = g.roster.filter((p) => R.players.some((q) => q.id === p.id));
    if (!force && !present.every((p) => p.id in done)) return;
    g.phase = 'results';
    const table = g.roster.map((p) => ({ id: p.id, pts: done[p.id] || 0, total: (g.totals[p.id] || 0) + (done[p.id] || 0), gone: !R.players.some((q) => q.id === p.id) }));
    const m = { r: g.r, table, last: g.r >= MP_ROUNDS - 1 };
    tr.send('results', m);
    later(() => showResults(m), 1200);
  }
  function showResults(m) {
    const g = R.game; if (!g) return;
    clearTimers();
    view?.stop?.();
    g.phase = 'results';
    m.table.forEach((row) => { g.totals[row.id] = row.total; });
    const rows = m.table.filter((r) => !r.gone || r.total > 0).slice().sort((a, b) => b.total - a.total);
    const final = m.last;
    if (final) { sfx('end'); vibe('end'); }
    let sec = 5;
    go('board', `
    <h1 class="title center">${final ? t('finalResults') : t('leaderboard')}</h1>
    <p class="muted center">${final ? '' : t('afterRound', m.r + 1, MP_ROUNDS)}</p>
    ${final && rows[0] ? `<section class="winner">${ring(1, { size: 112, stroke: 8, cls: 'accent', inner: avatar(nameOf(rows[0].id)?.avatar ?? 0, 88) })}<p><small>${t('winner')}</small><b>${esc(nameOf(rows[0].id)?.name || '')}</b></p></section>` : ''}
    <ol class="board-list card">${rows.map((r, i) => {
      const p = nameOf(r.id) || {};
      return `<li class="${r.id === me.id ? 'me' : ''}" style="--i:${i}"><span class="rank">${i + 1}</span>${avatar(p.avatar, 40)}<span class="pname">${esc(p.name || '')}${r.id === me.id ? ` <em>(${t('you')})</em>` : ''}</span>${final ? '' : `<span class="rpts num ${r.pts ? '' : 'zero'}">+${r.pts}</span>`}<b class="tot">${r.total}</b></li>`;
    }).join('')}</ol>
    ${final
      ? `<div class="row-btns">${me.host ? `<button class="btn btn-primary" id="again">${icon('refresh')}<span>${t('playAgain')}</span></button>` : ''}<button class="btn btn-ghost" id="leave">${icon('door', 'flip-rtl')}<span>${t('leave')}</span></button></div>`
      : `<p class="next-in center" id="next-in">${t('nextRoundIn', sec)}</p>`}`, (root) => {
      on(root, '#leave', 'click', () => leave());
      on(root, '#again', 'click', () => { R.game = null; me.st = 'lobby'; tr.track({ ...me }); tr.send('lobby', { diff: R.diff, reset: true }); renderLobby(); });
      if (!final) {
        const tickDown = () => {
          sec--; const el = document.getElementById('next-in'); if (el) el.textContent = t('nextRoundIn', Math.max(0, sec));
          if (sec > 0) later(tickDown, 1000);
          else if (me.host) hostRound(m.r + 1);
        };
        later(tickDown, 1000);
      }
    });
  }

  if (me.host) history.replaceState(null, '', `?room=${code}`);
  else tr.send('hello', {});
  renderLobby();
}

const ROUTES = { home };

// ---------------- Update banner ----------------
function showUpdate(apply) {
  if (document.querySelector('.update-banner')) return;
  const el = document.createElement('div');
  el.className = 'update-banner'; el.setAttribute('role', 'status');
  el.innerHTML = `${icon('refresh')}<span>${t('newVersion')}</span><button class="btn btn-accent btn-sm" id="do-update">${t('update')}</button>`;
  document.body.append(el);
  el.querySelector('#do-update').addEventListener('click', () => { el.querySelector('#do-update').disabled = true; apply(); });
}

// ---------------- Boot ----------------
setLang(settings.lang);
initCrash(() => screen);
registerSW(showUpdate);
window.__ss = { version: VERSION, canInstall, banks: { easy: EASY.length, medium: MEDIUM.length, hard: HARD.length } };
const q = new URLSearchParams(location.search);
const roomQ = (q.get('room') || '').toUpperCase();
if (validCode(roomQ)) {
  if (settings.name) openRoom(roomQ); else friends(roomQ);
} else home();
