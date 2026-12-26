// The leaking laptop: it drips at a secret speed, and Drip has to find it.

import { Brain } from './brain.js';
import { FASTEST, Leaker, SLOWEST, Ticker, parseWav, secretSpeed } from './leaker.js';
import { qrSvg } from './qr.js';
import { Water } from './water.js';
import { Wheels } from './wheels.js';

const AHEAD_S = 3; // hidden tabs only wake once a second, so plan well ahead
const BLOCK = 2048;
const ENOUGH_S = 10; // before saying that Drip has an answer
const LIVE = 'https://drip-lilac-seven.vercel.app/';
const NAMES = { drip: 'Drip', running: 'Running water', flush: 'Flush', quiet: 'No leak' };

const $ = (id) => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- the sound ----------

let ctx = null;
let source = null; // the Leaker or Ticker that is playing
let origin = 0; // when it started, on the audio clock
let playing = [];
const recordings = {};

function recording(name) {
  recordings[name] ??= fetch(`samples/${name}.wav`)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))))
    .then(parseWav)
    .catch((err) => {
      delete recordings[name]; // so the next press tries again
      throw err;
    });
  return recordings[name];
}

const now = () => ctx.currentTime - origin;

function buffer(samples, sampleRate) {
  const b = ctx.createBuffer(1, samples.length, sampleRate);
  b.copyToChannel(samples, 0);
  return b;
}

function playPiece(b, at, loop = false) {
  const node = ctx.createBufferSource();
  node.buffer = b;
  node.loop = loop;
  node.connect(ctx.destination);
  node.start(Math.max(at, ctx.currentTime), loop ? 0 : Math.max(0, ctx.currentTime - at));
  node.onended = () => (playing = playing.filter((p) => p !== node));
  playing.push(node);
}

// Hand the next few seconds of drips to the audio thread, which keeps exact time.
function pump() {
  if (!(source instanceof Leaker)) return;
  source.plan(now() + AHEAD_S);
  for (const d of source.drips) {
    if (d.queued) continue;
    d.queued = true;
    if (d.at > now()) playPiece(buffer(d.samples, source.sampleRate), origin + d.from);
  }
}

function silence() {
  for (const node of playing) {
    node.onended = null;
    node.stop();
  }
  playing = [];
  source = null;
}

function play(next) {
  silence();
  source = next;
  origin = ctx.currentTime + 0.1;
  if (source instanceof Ticker) playPiece(buffer(source.loop, source.sampleRate), origin, true);
  pump();
}

// ---------- Drip on this page, without a phone ----------

let brain = null;
let ready = null;
let waking = false; // while the network loads
let ears = null; // { from, said: the last answer } while Drip is listening here

function wake() {
  if (!ready) {
    brain = new Brain();
    brain.onTick = hear;
    brain.onError = () => trouble('Drip stopped working. Reload the page to try again.');
    ready = brain.load(new URL('model/', location.href).href).catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

// Start listening from this moment.
function listen() {
  ears = { from: now(), said: null };
  source.seek(Math.max(0, now()));
  brain.start(source.sampleRate);
  show('Listening', null, 0);
  status(round.kind === 'clock' ? 'Give it a few seconds.' : 'It needs a few drips before it knows the speed.');
}

// The same samples the speaker gets, in time with the speaker.
function feed() {
  if (!ears || round.open || !source || now() < 0) return;
  while (source.head + BLOCK <= now() * source.sampleRate) {
    const samples = source.read(BLOCK);
    brain.sound(samples, source.head / source.sampleRate);
  }
}

function hear(tick) {
  if (!ears || round.open) return;
  ears.said = tick;
  show(NAMES[tick.label] ?? 'Listening', tick.lastPerMinute, tick.drips);
  if (tick.t - ears.from < ENOUGH_S || !tick.label) return;
  if (round.kind === 'clock') status(tick.label === 'quiet' ? 'Drip says this isn’t a leak. Open the cover.' : 'Open the cover to check it.');
  else if (tick.lastPerMinute) status('Drip has a speed. Open the cover to check it.');
}

function show(label, perMinute, drips) {
  if ($('label').textContent !== label) $('label').textContent = label;
  $('rate').textContent = perMinute ? perMinute.toFixed(1) : '–';
  count.to = drips;
}

const status = (words) => {
  if ($('status').textContent !== words) $('status').textContent = words;
};
const bring = (el, block) => el.scrollIntoView({ block, behavior: still ? 'auto' : 'smooth' });
const trouble = (words) => ($('trouble').textContent = words);

// ---------- rounds ----------

const round = { on: false, kind: 'secret', speed: null, open: false, began: 0 };
const count = { wheels: new Wheels($('count'), { digits: 3, red: 0 }), at: 0, to: 0 };

// Call from a tap: browsers only allow sound after one.
async function begin({ kind = round.kind, speed } = {}) {
  trouble('');
  if (!ctx) {
    if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhones: play even when set to silent
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  }
  ctx.resume();
  let sound;
  try {
    sound = await recording(kind === 'clock' ? 'clock' : 'saucer-drip');
  } catch {
    trouble('The recording didn’t load. Check your connection and try again.');
    return false;
  }
  round.kind = kind;
  round.speed = kind === 'clock' ? null : (speed ?? secretSpeed(round.speed));
  play(kind === 'clock' ? new Ticker(sound) : new Leaker({ ...sound, perMinute: round.speed }));
  round.on = true;
  round.began = performance.now();
  round.open = false;
  $('verdict').textContent = '';
  swing(0);
  if (ears) listen();
  render();
  bring(kind === 'own' ? $('valve') : $('meter'), kind === 'own' ? 'center' : 'nearest');
  return true;
}

function stop() {
  waking = false;
  silence();
  round.on = false;
  round.open = false;
  swing(0);
  $('verdict').textContent = '';
  if (ears) quit();
  render();
}

function quit() {
  ears = null;
  brain?.stop();
}

function open() {
  round.open = true;
  // Only now does the speed go on the page.
  const [top, number, unit] = $('truth').children;
  const isClock = round.kind === 'clock';
  $('truth').classList.toggle('words', isClock);
  top.textContent = isClock ? 'It was only' : 'It was really';
  number.textContent = isClock ? 'a clock' : round.speed;
  unit.textContent = isClock ? 'ticking' : 'drips a minute';
  $('truth').hidden = false;
  swing(OPEN);
  $('verdict').textContent = verdict();
  status('');
  render();
  $('again').focus({ preventScroll: true }); // the cover has nothing more to do
}

function verdict() {
  const { kind, speed } = round;
  if (!ears) return kind === 'clock' ? 'It was a ticking clock. Your phone should say it isn’t a leak.' : `It was really ${speed} drips a minute. What does your phone say?`;
  const said = ears.said;
  if (kind === 'clock') {
    if (!said?.label) return 'It was a ticking clock. Drip hadn’t answered yet.';
    if (said.drips) return `Drip counted ${said.drips} ${said.drips === 1 ? 'drip' : 'drips'}. It was wrong: that was a clock.`;
    return said.label === 'quiet' ? 'Drip said it isn’t a leak. It was a ticking clock.' : `Drip said “${NAMES[said.label].toLowerCase()}”. It was wrong: that was a clock.`;
  }
  if (!said?.lastPerMinute) return `It was really ${speed}. Drip didn’t have a speed yet. Next time, wait about 15 seconds.`;
  const heard = said.lastPerMinute.toFixed(1);
  const off = Math.abs(heard - speed).toFixed(1);
  return `Drip said ${heard}. It was really ${speed}.${off === '0.0' ? '' : ` That’s off by ${off}.`}`;
}

function render() {
  const { on, kind, open: opened } = round;
  const words = on ? 'Open the cover' : 'Start leaking';
  $('cover-do').textContent = words;
  $('cover').classList.toggle('open', opened);
  $('cover').setAttribute('aria-disabled', opened);
  $('cover').setAttribute('aria-label', opened ? 'The cover is open' : words);
  $('controls').hidden = !on;
  $('again').classList.toggle('now', opened);
  $('valve').hidden = !on || kind !== 'own';
  $('own').setAttribute('aria-expanded', kind === 'own');
  $('clock').textContent = kind === 'clock' ? 'Switch back to drips' : 'Switch to a ticking clock';
  $('reading').hidden = !ears && !waking;
  $('scan').hidden = !$('reading').hidden;
  $('code').hidden = opened;
  document.querySelector('.floor').classList.toggle('open', opened);
}

async function direct() {
  if (waking) return;
  waking = true;
  trouble('');
  render();
  show('Getting ready', null, 0);
  status('Loading Drip, about 15 MB. This takes a moment.');
  try {
    if (!round.on || round.open) {
      if (!(await begin())) throw new Error('no sound');
    }
    bring($('reading'), 'nearest');
    await wake();
    if (!waking || !round.on) return;
    listen();
  } catch {
    if (!$('trouble').textContent) trouble('Drip didn’t load. Check your connection and press the button again.');
  } finally {
    waking = false;
    render();
  }
}

// ---------- the cover ----------

const OPEN = 171; // degrees round its pin
const lid = { at: 0, v: 0, to: 0, last: 0 };

function swing(to) {
  if (to === lid.to) return;
  lid.to = to;
  lid.v = 0;
  if (still) turnTo(to);
}

function turnTo(at) {
  lid.at = at;
  $('cover').style.transform = at ? `rotate(${at.toFixed(2)}deg)` : '';
  if (at === 0) {
    $('truth').hidden = true;
    for (const part of $('truth').children) part.textContent = '';
  }
}

// Heavy iron: a hard pull gets it going, then it grinds to its stop and knocks.
function moveLid(dt) {
  if (lid.at === lid.to && lid.v === 0) return;
  const way = lid.to > 0 ? 1 : -1;
  const gone = way > 0 ? lid.at / OPEN : 1 - lid.at / OPEN;
  const knocked = lid.v * way < 0;
  lid.v += way * (gone < 0.42 || knocked ? 950 : -430) * dt;
  let at = lid.at + lid.v * dt;
  if ((at - lid.to) * way >= 0) {
    at = lid.to;
    lid.v = Math.abs(lid.v) > 60 ? -lid.v * 0.22 : 0;
  }
  turnTo(at);
}

// ---------- drawing ----------

const COVER_BARS = (() => {
  const bars = [];
  for (let row = -7; row <= 7; row++) {
    for (let col = -7; col <= 7; col++) {
      const x = 300 + col * 33;
      const y = 300 + row * 33;
      const out = Math.hypot(x - 300, y - 300);
      const inBand = Math.abs(y - 300) < 80;
      const byHole = Math.abs(x - 300) < 50 && Math.abs(row) > 4;
      if (out > 240 || inBand || byHole) continue;
      bars.push(`<rect x="${x - 17}" y="${y - 5.5}" width="34" height="11" rx="5.5" transform="rotate(${(row + col) % 2 ? 45 : -45} ${x} ${y})"/>`);
    }
  }
  return bars.join('');
})();

const COVER = `<svg viewBox="0 0 600 600" aria-hidden="true">
  <circle cx="300" cy="300" r="300" fill="#24292b"/>
  <circle cx="300" cy="300" r="271" fill="none" stroke="#566267" stroke-width="18"/>
  <g fill="#566267">${COVER_BARS}</g>
  <rect x="268" y="96" width="64" height="24" rx="12" fill="#070a0b"/><rect x="268" y="480" width="64" height="24" rx="12" fill="#070a0b"/>
  <text x="300" y="304" text-anchor="middle" textLength="430" lengthAdjust="spacingAndGlyphs" font-family="Overpass, sans-serif" font-weight="900" font-size="132" fill="#c6d2d1">WATER</text>
  <circle cx="16" cy="300" r="11" fill="#c6d2d1"/>
</svg>`;

const water = new Water();
let drawn = 0; // the last drip that got a drop on the page

function drawDrops() {
  if (!(source instanceof Leaker)) return;
  const lag = (ctx.outputLatency || 0) + origin - ctx.currentTime; // when the speaker plays it
  const box = $('meter').getBoundingClientRect();
  for (const d of source.drips) {
    const wait = d.at + lag;
    if (d.drawn || wait > 0.75) continue;
    d.drawn = true;
    if (wait < 0) continue;
    const y = Math.min(Math.max(20, box.bottom + 16), water.surface - 60);
    water.drop({ x: box.left + box.width / 2, y, at: performance.now() + wait * 1000, r: 12 });
  }
}

function frame(ms) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (ms - lid.last) / 1000 || 0);
  lid.last = ms;
  moveLid(dt);
  if (source) drawDrops();
  if (count.at !== count.to) {
    count.at = still || Math.abs(count.to - count.at) < 0.02 ? count.to : count.at + (count.to - count.at) * Math.min(1, dt * 9);
    count.wheels.set(count.at);
  }
}

// ---------- hooking it up ----------

$('cover').insertAdjacentHTML('afterbegin', COVER);

const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const home = local ? LIVE : new URL('./', location.href).href; // a phone can't reach this laptop's localhost
const bare = home.replace(/^https?:\/\//, '').replace(/\/$/, '');
$('qr').innerHTML = qrSvg(home, { label: `QR code for ${bare}` });
for (const el of document.querySelectorAll('.address')) el.textContent = bare;
for (const el of document.querySelectorAll('.tap-address')) el.textContent = `${bare}/tap`;

$('cover').onclick = () => {
  if (round.open) return;
  if (!round.on) begin({ kind: 'secret' });
  else if (waking) status('Drip is still loading. It needs to hear the leak first.');
  else if (performance.now() - round.began > 700) open(); // not by a double click on start
};
$('again').onclick = () => begin({ kind: 'secret' });
$('stop').onclick = stop;
$('clock').onclick = () => begin({ kind: round.kind === 'clock' ? 'secret' : 'clock' });
$('direct').onclick = direct;
$('phone').onclick = () => {
  waking = false;
  quit();
  $('verdict').textContent = round.open ? verdict() : '';
  render();
};

const speed = $('speed');
speed.min = SLOWEST;
speed.max = FASTEST;
speed.value = 60;
let settle = 0;
function turnValve() {
  $('pipe').style.setProperty('--at', (speed.value - SLOWEST) / (FASTEST - SLOWEST));
  $('speed-out').textContent = `${speed.value} drips a minute`;
}
turnValve();
speed.oninput = () => {
  turnValve();
  clearTimeout(settle);
  settle = setTimeout(() => round.on && round.kind === 'own' && begin({ kind: 'own', speed: Number(speed.value) }), 200);
};
$('own').onclick = () => (round.kind === 'own' ? begin({ kind: 'secret' }) : begin({ kind: 'own', speed: Number(speed.value) }));

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && round.on) ctx.resume();
});

setInterval(() => {
  if (!source) return;
  pump();
  feed();
}, 100);
recording('saucer-drip').catch(() => {}); // so it starts right on the press
water.jump(0.02);
water.target = 0.09;
water.start();
requestAnimationFrame(frame);
