// Hear a year: hold a tap handle, and the drips just heard speed up until a
// year has gone by. Text sits under the water (z-index below 40) so the water
// can turn it white; wheels, buttons and the handle sit above it.

import { buildTrack, timeAt, K, LEAD_IN_S, RUN_S, SILENCE_S, YEAR_S } from './grains.js';
import { gallonsPerYear, formatGallons } from './gallons.js';
import { to32k } from './resample.js';
import { Wheels } from './wheels.js';

const TAP_MS = 400; // a press shorter than this lets time run by itself
const FAUCET_GPM = 2.2; // EPA: a standard bathroom faucet, gallons a minute
const NET_RATE = 32000;
const FULL = 1.06; // a little over the top of the screen, so waves leave no gaps
const SEEN_GAP_S = 0.17; // drips closer together than this aren't drawn one by one
const TURNS = 4;

const NAMES = { drip: 'DRIP', running: 'RUNNING WATER', flush: 'FLUSH', quiet: 'NO LEAK', unsure: 'NOT SURE' };
const DAY = 86400;
const MONTH = YEAR_S / 12;

const many = (n, unit) => `${n.toLocaleString('en-US')} ${unit}${n === 1 ? '' : 's'}`;

export function timeWords(seconds) {
  if (seconds < 60) return many(Math.floor(seconds), 'second');
  if (seconds < 3600) return many(Math.floor(seconds / 60), 'minute');
  if (seconds < DAY) return many(Math.floor(seconds / 3600), 'hour');
  if (seconds < MONTH) return many(Math.floor(seconds / DAY), 'day');
  if (seconds < YEAR_S * 0.9999) return many(Math.floor(seconds / MONTH), 'month');
  return '1 year';
}

// How long an open tap takes to run this many gallons.
export function tapWords(gallons) {
  const minutes = gallons / FAUCET_GPM;
  if (minutes < 90) return many(Math.max(1, Math.round(minutes)), 'minute');
  if (minutes < 48 * 60) return many(Math.round(minutes / 60), 'hour');
  return many(Math.round(minutes / 1440), 'day');
}

export function topOf(chances) {
  const [name, chance] = Object.entries(chances).reduce((a, b) => (b[1] > a[1] ? b : a));
  return { name: chance < 0.5 ? 'unsure' : name, chance };
}

// What the network said, in a sentence, but only if it really changed its mind.
export function verdictWords(heard) {
  const list = heard.filter((h) => h && h.name !== 'unsure');
  const turn = list.findIndex((h) => h.name === 'running');
  if (turn < 1 || list[turn - 1].name !== 'drip' || heard.at(-1).name !== 'running') return '';
  return `Sped up, the drips turn into a stream, and Drip’s network hears it too. It said drip at first, then running water after ${many(list[turn].at, 'second')}. By the end it was ${percent(list.at(-1).chance)} sure.`;
}

// Three figures is all a count this fast can honestly show.
const rounded = (n) => (n < 1000 ? Math.floor(n) : Number(n.toPrecision(3)));

const percent = (chance) => `${Math.round(chance * 100)}%`;

const HANDLE = `<svg viewBox="-120 -120 240 240" aria-hidden="true" focusable="false">
  <g class="year-turn">
    <g class="year-halo"><circle r="92" /><path d="M0-92V92M-92 0H92" /><circle r="34" class="year-hub" /></g>
    <g class="year-metal"><circle r="92" /><path d="M0-92V92M-92 0H92" /><circle r="34" class="year-hub" /></g>
    <path class="year-nut" d="M18 0 9 15.6H-9L-18 0-9-15.6H9Z" />
  </g>
</svg>`;

const PAGE = `
  <div class="year-back"></div>
  <button class="btn btn--small year-x" type="button" data-do="close">Close</button>
  <div class="year-hears"><p>Drip’s network hears</p><p class="plate">…</p></div>
  <div class="year-clock"><h2>Right now</h2><p class="year-count"></p></div>
  <div class="year-meter"><div class="year-wheels"></div><p>gallons</p></div>
  <div class="year-tap">
    <button class="year-handle" type="button" aria-describedby="year-hint">${HANDLE}<span class="sr">Speed up time</span></button>
    <p class="year-hold">Hold to speed up time</p>
    <p class="year-hint" id="year-hint">Or tap once and it runs by itself.</p>
  </div>
  <div class="year-end" hidden>
    <h2 tabindex="-1"></h2>
    <p class="year-open"></p>
    <p class="year-verdict"></p>
    <div class="year-do">
      <button class="btn" type="button" data-do="tag">Write the repair tag</button>
      <button class="btn" type="button" data-do="again">Hear it again</button>
      <button class="btn" type="button" data-do="close">Close</button>
    </div>
    <p class="year-small">Made from the drips you just heard. Past 2,000 drips a second the sound stays the same and only the meter speeds up.</p>
    <p class="year-small"><a href="https://www.epa.gov/watersense/bathroom-faucets" target="_blank" rel="noopener">2.2 gallons a minute is EPA’s figure for a standard bathroom faucet.</a></p>
  </div>`;

// Call straight from a click: phones only allow sound after one.
export function openYear({ grains, sampleRate, perMinute, dropMl, water, judge, said = null, onTag, onClose }) {
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhones: play even when set to silent
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  ctx.resume();

  const before = { target: water.target, rough: water.rough, focus: document.activeElement, scroll: scrollY };
  const low = Math.min(before.target, 0.1); // clear of the words at first
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const yearly = gallonsPerYear(perMinute, dropMl) ?? 0;
  const shown = formatGallons(yearly);

  const el = document.createElement('section');
  el.className = 'year';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Hear a year of this drip');
  el.innerHTML = PAGE;
  const $ = (q) => el.querySelector(q);
  const put = (q, words) => {
    const node = $(q);
    if (node.textContent !== words) node.textContent = words;
  };
  const wheels = new Wheels($('.year-wheels'), { digits: 5, red: 0 });
  const handle = $('.year-handle');
  if (!onTag) $('[data-do=tag]').remove();
  $('.year-hears').hidden = !judge;

  // Put the rest of the page away. The water's canvases stay.
  const away = [...document.body.children].filter((c) => !c.classList.contains('water') && !c.inert && !/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(c.tagName));
  for (const c of away) (c.inert = true), c.classList.add('year-away');
  document.documentElement.classList.add('year-on');
  document.body.append(el);
  scrollTo(0, 0);
  water.start();
  handle.focus({ preventScroll: true });

  let track = null; // { samples, times }
  let buffer = null;
  let sound = null; // what is playing: { node, gain, from, since }
  let at = 0; // seconds into the track
  let auto = false;
  let over = false;
  let closed = false;
  let nextDrop = 0;
  let heard = []; // heard[s]: what the network makes of the 2 seconds up to s

  function build() {
    if (track) return;
    track = buildTrack(grains, { sampleRate, perMinute });
    buffer = ctx.createBuffer(1, track.samples.length, sampleRate);
    buffer.getChannelData(0).set(track.samples);
    listen();
  }

  // The network hears the same track the person does, ahead of time. As on the
  // live page, each answer is averaged with the ones before it, starting from
  // what it said about the real leak a moment ago (`said`).
  async function listen() {
    if (!judge) return;
    let steady = said ? { drip: 0, running: 0, flush: 0, quiet: 0, [said.label]: said.confidence } : null;
    if (steady) heard[0] = { at: 0, ...topOf(steady) };
    const all = new Float32Array(track.lead.length + track.samples.length);
    all.set(track.lead);
    all.set(track.samples, track.lead.length);
    const samples = new Float32Array(LEAD_IN_S * NET_RATE);
    for (let s = steady ? 1 : 0; s <= RUN_S && !closed; s++) {
      samples.set(to32k(all.subarray(s * sampleRate, (s + LEAD_IN_S) * sampleRate), sampleRate).subarray(0, samples.length));
      try {
        const answer = await judge(samples.slice());
        steady = Object.fromEntries(Object.entries(answer).map(([k, v]) => [k, steady ? (steady[k] + v) / 2 : v]));
        heard[s] = { at: s, ...topOf(steady) };
        if (at === 0) draw(); // the calm screen has a label too
      } catch {
        return; // no answer, so no label
      }
    }
  }

  const position = () => {
    if (!sound) return at;
    const late = ctx.outputLatency || ctx.baseLatency || 0; // wireless headphones run behind
    return Math.max(sound.from, sound.from + ctx.currentTime - sound.since - late);
  };

  function play() {
    if (sound || over || closed) return;
    build();
    ctx.resume();
    const node = ctx.createBufferSource();
    const gain = ctx.createGain();
    node.buffer = buffer;
    node.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(at > 0 ? 0 : 1, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.02);
    node.start(0, at);
    sound = { node, gain, from: at, since: ctx.currentTime };
    label();
  }

  function pause() {
    auto = false;
    if (sound) {
      at = position();
      const { node, gain } = sound;
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(1, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.03);
      node.stop(ctx.currentTime + 0.04);
      sound = null;
    }
    label();
  }

  function label() {
    el.classList.toggle('is-running', Boolean(sound));
    put('.year-hold', !sound ? (at > 0 ? 'Hold to keep going' : 'Hold to speed up time') : auto ? 'Tap to pause' : 'Let go to pause');
    if (!sound) put('.year-hint', 'Or tap once and it runs by itself.');
  }

  function draw() {
    const s = Math.min(at, RUN_S);
    const time = timeAt(s);
    const share = time / YEAR_S;
    const roar = at < RUN_S;
    put('.year-clock h2', time < 1 ? 'Right now' : timeWords(at >= RUN_S ? YEAR_S : time));
    put('.year-count', many(rounded((perMinute * time) / 60), 'drip'));
    if (sound) put('.year-hint', `${rounded(Math.exp(K * s)).toLocaleString('en-US')} times faster`);
    const gallons = yearly * share;
    wheels.set(!roar ? Number(yearly.toPrecision(3)) : still ? Math.floor(gallons) : gallons);

    const said = heard[Math.floor(s)];
    if (said) put('.plate', said.name === 'unsure' ? NAMES.unsure : `${NAMES[said.name]} ${percent(said.chance)}`);
    $('.year-hears').style.visibility = said && roar ? '' : 'hidden';

    const done = s / RUN_S;
    const rise = still ? Math.floor(done * 4) / 4 : done ** 1.6;
    water.target = low + (FULL - low) * (roar ? rise : 1);
    water.rough = !roar ? 0.3 : sound ? Math.max(before.rough, 3 * done ** 0.7) : Math.min(1, before.rough);
    el.classList.toggle('is-silent', !roar);
    if (!still) $('.year-turn').style.transform = `rotate(${(360 * TURNS * done ** 1.7 + 40 * Math.min(1, s)).toFixed(1)}deg)`;
  }

  // While drips are slow enough to see, each one falls from the meter and lands on its sound.
  function drip() {
    const { times } = track;
    while (nextDrop < times.length && times[nextDrop] - at < 0.85) {
      const t = times[nextDrop];
      const lands = performance.now() + (t - at) * 1000;
      const box = $('.year-wheels').lastElementChild.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const clear = Math.min(t - (times[nextDrop - 1] ?? -1), (times[nextDrop + 1] ?? Infinity) - t) > SEEN_GAP_S;
      const fall = Math.sqrt(Math.max(1, water.surface - box.bottom) / 1600);
      if (clear && t - at > fall) water.drop({ x, y: box.bottom + 4, at: lands, r: 9 });
      else if (clear) setTimeout(() => sound && water.splash(x, 0.8), Math.max(0, lands - performance.now()));
      nextDrop += 1;
    }
    // After that they land all over.
    if (at > 1.5 && at < RUN_S) for (let i = 0; i < 2; i++) water.splash(Math.random() * innerWidth, (Math.random() - 0.5) * (0.15 + at / 30));
  }

  function frame() {
    if (closed) return;
    requestAnimationFrame(frame);
    if (over || !sound) return;
    at = position();
    draw();
    drip();
    if (at >= RUN_S + SILENCE_S) finish();
  }

  function finish() {
    over = true;
    auto = false;
    const h2 = $('.year-end h2');
    h2.textContent = `${shown} gallon${shown === '1' ? '' : 's'} a year.`;
    put('.year-open', `That is a standard bathroom tap wide open for ${tapWords(yearly)}.`);
    put('.year-verdict', verdictWords(heard));
    $('.year-end').hidden = false;
    el.classList.add('is-over');
    h2.focus({ preventScroll: true });
  }

  function again() {
    sound?.node.stop();
    sound = null;
    at = nextDrop = 0;
    over = auto = false;
    el.classList.remove('is-over', 'is-silent');
    $('.year-end').hidden = true;
    el.scrollTop = 0;
    label();
    draw();
    handle.focus({ preventScroll: true });
  }

  function close() {
    if (closed) return;
    closed = true;
    ctx.close();
    removeEventListener('keydown', onKey, true);
    document.removeEventListener('visibilitychange', onHide);
    el.remove();
    for (const c of away) (c.inert = false), c.classList.remove('year-away');
    document.documentElement.classList.remove('year-on');
    water.target = before.target;
    water.rough = before.rough;
    scrollTo(0, before.scroll);
    before.focus?.focus?.({ preventScroll: true });
    onClose?.();
  }

  // ---------- hands ----------

  let pressed = null; // { when, wasAuto }
  handle.addEventListener('pointerdown', (e) => {
    if (e.button || pressed) return;
    pressed = { when: performance.now(), wasAuto: auto };
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {} // a pointer made by a script can't be captured
    auto = false;
    play();
    label();
  });
  const letGo = () => {
    if (!pressed) return;
    const tapped = performance.now() - pressed.when < TAP_MS;
    const { wasAuto } = pressed;
    pressed = null;
    if (at >= RUN_S || over) return; // the ending plays by itself
    if (!tapped || wasAuto) return pause();
    auto = true;
    label();
  };
  handle.addEventListener('pointerup', letGo);
  handle.addEventListener('pointercancel', letGo);
  handle.addEventListener('contextmenu', (e) => e.preventDefault());
  handle.addEventListener('mousedown', (e) => e.preventDefault()); // Safari would take the focus away, and Enter with it
  handle.addEventListener('keydown', (e) => e.repeat && e.preventDefault());
  // Enter, Space and screen readers arrive as a click with no pointer behind it.
  handle.addEventListener('click', (e) => {
    if (e.detail || at >= RUN_S) return;
    if (sound) return pause();
    auto = true;
    play();
  });

  el.addEventListener('click', (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'close') close();
    if (what === 'again') again();
    if (what === 'tag') close(), onTag();
  });
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  const onHide = () => document.hidden && at < RUN_S && pause();
  addEventListener('keydown', onKey, true);
  document.addEventListener('visibilitychange', onHide);

  draw();
  label();
  requestAnimationFrame(() => setTimeout(() => closed || build(), 30)); // show the screen first
  requestAnimationFrame(frame);
  return { close };
}
