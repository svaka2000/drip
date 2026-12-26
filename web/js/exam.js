// The whole exam, run here. A wall of tiles, one per clip.

import { CLASSES, QUIET, best, cut, findStart, layWall, mark, percent, tileCells, unpack } from '../exam/paper.js';
import { fetchNetwork, fetchRunner } from './network-files.js';

const $ = (id) => document.getElementById(id);
const NAMES = ['drip', 'running water', 'flush', 'no leak'];
const KINDS = {
  drip: 'dripping water', running: 'running water', flush: 'a toilet flushing',
  Bark: 'a dog barking', Bird: 'a bird', Breathing: 'breathing', Chatter: 'people chattering', Clock: 'a clock',
  'Coin_(dropping)': 'a coin dropping', Computer_keyboard: 'a computer keyboard', Conversation: 'a conversation', Cough: 'a cough',
  Crumpling_and_crinkling: 'something crinkling', Cupboard_open_or_close: 'a cupboard', Cutlery_and_silverware: 'cutlery',
  Dishes_and_pots_and_pans: 'dishes and pans', Door: 'a door', Drawer_open_or_close: 'a drawer', Finger_snapping: 'fingers snapping',
  'Frying_(food)': 'food frying', Hiss: 'hissing', Keys_jangling: 'keys jangling', Knock: 'knocking', Laughter: 'laughter',
  Mechanical_fan: 'a fan', Mechanisms: 'a machine', Microwave_oven: 'a microwave', Music: 'music', Printer: 'a printer',
  Scissors: 'scissors', Speech: 'someone talking', Tap: 'tapping', Tick: 'ticking', 'Tick-tock': 'a ticking clock',
  Traffic_noise_and_roadway_noise: 'traffic', Typing: 'typing', Walk_and_footsteps: 'footsteps', Wind: 'wind', Writing: 'writing',
  'Zipper_(clothing)': 'a zipper',
};
const RATE = 32000;
const TURN = 260; // ms for a tile to turn over
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const number = (n) => n.toLocaleString('en-US');

let index = null;
let clips = [];
const answers = []; // answers[i] = { real, said, chances }
let shown = []; // the clips on the wall, in order
let stage = 'intro';
let picked = -1; // place on the wall, not clip number
let onlyShow = null; // null, 'mistakes', or [real, said]
let asked = 0; // how many clips this exam has
let elapsed = 0;

// ---- The wall ----

const canvas = $('tiles');
const pen = canvas.getContext('2d');
const sign = $('sign');
const probe = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'probe' }));
let wall = null;
let cells = [];
let turning = new Map(); // place -> when it started to turn
let frame = 0;

function lay() {
  const wide = document.documentElement.clientWidth;
  const high = probe.offsetHeight || innerHeight;
  const phone = wide < 720;
  const min = phone ? 12 : 15;
  const signWide = phone ? wide - 2 * min - 2 : Math.min(wide * 0.62, stage === 'intro' ? 640 : 600);
  sign.classList.add('measuring');
  sign.style.cssText = `width:${signWide}px`;
  const signHigh = sign.offsetHeight;
  sign.classList.remove('measuring');
  wall = layWall({ count: shown.length, wide, high, sign: [signWide, signHigh], min, max: phone ? 56 : 88, edge: phone ? 1 : 2 });
  // A short list still gets a full wall: the cells left over are bare tiles.
  wall.rows = Math.max(wall.rows, Math.floor(high / wall.size));
  cells = tileCells(wall, wall.cols * wall.rows - wall.signCols * wall.signRows);
  const { size } = wall;
  sign.style.cssText = `left:${wall.left * size}px;top:${wall.top * size}px;width:${wall.signCols * size}px;height:${wall.signRows * size}px`;
  const scale = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(wide * scale);
  canvas.height = Math.round(wall.rows * size * scale);
  canvas.style.height = `${wall.rows * size}px`;
  draw();
  placeCursor();
}

function box(place) {
  const n = cells[place];
  return { x: (n % wall.cols) * wall.size, y: Math.floor(n / wall.cols) * wall.size };
}

function drawTile(place, now) {
  const scale = canvas.width / (wall.cols * wall.size);
  const { x, y } = box(place);
  const left = Math.round(x * scale), top = Math.round(y * scale);
  const right = Math.round((x + wall.size) * scale), bottom = Math.round((y + wall.size) * scale);
  const gap = Math.max(1, Math.round(wall.size * scale * 0.07));
  pen.fillStyle = '#c6d2d1';
  pen.fillRect(left, top, right - left, bottom - top);
  const w = right - left - gap, h = bottom - top - gap;
  const spare = place >= shown.length;
  let answer = spare ? null : answers[shown[place]];
  let squash = 1;
  const since = turning.has(place) ? (now - turning.get(place)) / TURN : 1;
  if (since < 1) {
    squash = Math.abs(1 - 2 * Math.max(0, since));
    if (since < 0.5) answer = null;
  } else turning.delete(place);
  const glazed = !spare && (answer || stage === 'intro');
  pen.fillStyle = spare ? '#f1f5f4' : !glazed ? '#dce4e3' : answer && answer.said !== answer.real ? '#cf2318' : '#fff';
  const tall = Math.max(1, Math.round(h * squash));
  pen.fillRect(left, top + Math.round((h - tall) / 2), w, tall);
  // A glazed tile has thickness: a flat darker edge at the bottom and right.
  if (glazed && squash === 1) {
    pen.fillStyle = answer && answer.said !== answer.real ? '#a3180f' : '#e2eae9';
    const t = Math.max(1, Math.round(w * 0.07));
    pen.fillRect(left, top + h - t, w, t);
    pen.fillRect(left + w - t, top, t, h);
  }
}

function draw() {
  pen.fillStyle = '#f1f5f4';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  const now = performance.now();
  for (let p = 0; p < cells.length; p++) drawTile(p, now);
}

function turn(place) {
  if (calm.matches) return drawTile(place, performance.now());
  turning.set(place, performance.now());
  frame ||= requestAnimationFrame(function step(now) {
    for (const p of [...turning.keys()]) drawTile(p, now);
    frame = turning.size ? requestAnimationFrame(step) : 0;
  });
}

function show(list) {
  shown = list;
  turning.clear();
  picked = -1;
  lay();
}

function setStage(name) {
  stage = name;
  for (const s of sign.querySelectorAll('[data-stage]')) s.hidden = s.dataset.stage !== name;
  $('wall').classList.toggle('ready', name !== 'intro');
}

// ---- Running it ----

const files = new Map(); // number -> compressed bytes, kept so tiles can play later

async function fetchFile(f) {
  if (files.has(f)) return files.get(f);
  const url = new URL(`../exam/${index.files[f][0]}`, import.meta.url);
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const bytes = await res.arrayBuffer();
      files.set(f, bytes);
      return bytes;
    } catch {
      if (tries === 2) throw new Error('The clips stopped downloading. Check your connection, then press the button again. It picks up where it stopped.');
      await new Promise((r) => setTimeout(r, 800 * (tries + 1)));
    }
  }
}

let lastOpened = null;
async function openFile(f) {
  if (lastOpened?.f === f) return lastOpened;
  const bytes = await fetchFile(f);
  let sound;
  try {
    const ctx = new OfflineAudioContext(1, 1, RATE);
    sound = (await ctx.decodeAudioData(bytes.slice(0))).getChannelData(0);
  } catch {
    throw new Error('This browser could not open the sound files. Try Chrome, or a newer version of Safari.');
  }
  lastOpened = { f, sound, start: findStart(sound, index) };
  return lastOpened;
}

let network = null; // the network's files, once they're asked for

function workerCount() {
  const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700;
  return phone ? 2 : Math.max(2, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
}

// Asks every clip in `list`, calling onAnswer as each one comes back.
function sit(list, onAnswer) {
  const base = new URL('../model/', import.meta.url).href;
  const crew = [];
  const waiting = [];
  let left = list.length;
  let wake = null;
  let over = false;

  return new Promise((resolve, reject) => {
    const end = (err) => {
      if (over) return;
      over = true;
      crew.forEach((w) => w.terminate());
      wake?.();
      if (err) reject(err);
      else resolve();
    };
    const feed = (w) => {
      // Two at a time each, so nobody sits idle between clips.
      while (w.ready && w.busy < 2 && waiting.length) {
        const { clip, opened } = waiting.shift();
        const samples = cut(opened.sound, opened.start, index, clip);
        w.busy += 1;
        w.postMessage({ type: 'ask', i: clip.i, samples }, [samples.buffer]);
      }
      if (waiting.length < 60) wake?.();
    };
    const hire = () => {
      const w = new Worker(new URL('./exam-worker.js', import.meta.url), { type: 'module' });
      Object.assign(w, { ready: false, busy: 0 });
      crew.push(w);
      w.onmessage = ({ data }) => {
        if (over) return;
        if (data.type === 'error') return end(new Error(`The network stopped: ${data.message} Reload the page and try again.`));
        if (data.type === 'ready') w.ready = true;
        if (data.type === 'answer') {
          w.busy -= 1;
          onAnswer(data.i, data.chances);
          if (--left === 0) return end();
        }
        feed(w);
      };
      w.onerror = () => end(new Error('The network would not start in this browser. Reload the page, or try Chrome or Safari.'));
      return w;
    };

    if (!left) return end();
    for (let k = 0; k < workerCount(); k++) hire();
    // Everyone gets a copy of the same download.
    network ??= Promise.all([fetchNetwork(base), fetchRunner()]).then(([files, runner]) => ({ ...files, runner }));
    network.then(
      (files) => over || crew.forEach((w) => w.postMessage({ type: 'load', base, files })),
      () => {
        network = null;
        end(new Error('The network stopped downloading. Check your connection, then press the button again.'));
      },
    );
    (async () => {
      const wanted = [...new Set(list.map((i) => clips[i].file))];
      for (const [n, f] of wanted.entries()) {
        const next = wanted[n + 1];
        const opened = openFile(f);
        if (next !== undefined) fetchFile(next).catch(() => {}); // a head start; errors show up on its turn
        const file = await opened;
        if (over) return;
        for (const i of list) if (clips[i].file === f) waiting.push({ clip: clips[i], opened: file });
        crew.forEach(feed);
        while (waiting.length >= 60 && !over) await new Promise((r) => (wake = r));
        wake = null;
        if (over) return;
      }
    })().catch(end);
  });
}

async function run(count) {
  closePanel();
  asked = count;
  onlyShow = null;
  $('trouble').hidden = true;
  $('results').hidden = true;
  setStage('run');
  show(clips.slice(0, count).map((c) => c.i));
  scrollTo({ top: 0 });
  $('tally').focus({ preventScroll: true });
  let right = answers.filter((a) => a && a.said === a.real).length;
  let done = answers.filter(Boolean).length;
  const from = performance.now() - elapsed;
  const tick = () => {
    elapsed = performance.now() - from;
    $('clock').textContent = seconds(elapsed);
  };
  const score = () => {
    $('score').textContent = done ? `${Math.round((right / done) * 100)}%` : '0%';
    if (done) $('tally').textContent = `${number(right)} of ${number(done)} right so far`;
  };
  $('tally').textContent = 'Fetching the network';
  score();
  const timer = setInterval(tick, 200);
  $('say').textContent = `The exam has started: ${number(count)} clips.`;
  try {
    await sit(shown.filter((i) => !answers[i]), (i, chances) => {
      const said = best(chances);
      answers[i] = { real: clips[i].real, said, chances };
      done += 1;
      if (said === clips[i].real) right += 1;
      turn(i);
      score();
    });
    tick();
    finish();
  } catch (err) {
    $('trouble').textContent = err.message;
    $('trouble').hidden = false;
    setStage('intro');
    lay();
    $('run').focus();
  } finally {
    clearInterval(timer);
  }
}

const seconds = (ms) => {
  const s = Math.round(ms / 1000);
  if (s < 60) return s === 1 ? '1 second' : `${s} seconds`;
  return `${Math.floor(s / 60)} min ${s % 60} s`;
};

function finish() {
  const mine = answers.slice(0, asked);
  const result = mark(mine);
  const trained = mark(clips.slice(0, asked).map((c) => ({ real: c.real, said: c.trained })));
  const all = asked === clips.length;
  const wrong = result.asked - result.right;
  $('final').textContent = percent(result.share);
  $('final-tally').textContent = `${number(result.right)} of ${number(result.asked)} right, in ${seconds(elapsed)}`;
  $('compare').textContent = all
    ? `The training computer got ${percent(trained.share)}. The scores can differ a little because these copies are compressed to download faster, which changes some close calls.`
    : `The training computer got ${percent(trained.share)} on these same 200, and ${percent(mark(clips.map((c) => ({ real: c.real, said: c.trained }))).share)} on all ${number(clips.length)}. These copies are compressed, which changes some close calls.`;
  $('run-rest').hidden = all;
  $('hint').textContent = 'Tap a tile to hear its clip. Red ones are wrong.';
  $('baseline').textContent = `Always answering “no leak” would score ${Math.round(result.alwaysQuiet * 100)}%.`;
  fillTable(result.table);
  labelFilter(wrong);
  setStage('done');
  $('results').hidden = false;
  lay();
  if ($('panel').hidden) {
    readyCursor();
    $('final-tally').focus({ preventScroll: true });
  }
  $('say').textContent = `Finished. ${percent(result.share)}, with ${wrong} mistakes.`;
  window.examResult = { ...result, trained: trained.share, seconds: elapsed / 1000, said: mine.map((a) => a.said).join('') };
}

function fillTable(table) {
  $('table').replaceChildren(...table.map((row, real) => {
    const tr = document.createElement('tr');
    const th = Object.assign(document.createElement('th'), { scope: 'row', textContent: NAMES[real] });
    tr.append(th, ...row.map((n, said) => {
      const td = document.createElement('td');
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: number(n), disabled: !n });
      b.className = !n ? 'none' : real === said ? 'right' : '';
      b.setAttribute('aria-label', `${n} clips of ${NAMES[real]} called ${NAMES[said]}`);
      b.setAttribute('aria-pressed', 'false');
      b.dataset.pair = `${real}${said}`;
      b.onclick = () => {
        const same = Array.isArray(onlyShow) && onlyShow[0] === real && onlyShow[1] === said;
        setFilter(same ? null : [real, said]);
        if (!same) $('wall').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' });
      };
      td.append(b);
      return td;
    }));
    return tr;
  }));
}

const isWrong = (i) => answers[i] && answers[i].said !== answers[i].real;

function labelFilter(wrong) {
  $('filter').textContent = onlyShow ? `Show all ${number(asked)} clips` : `Show only the ${wrong} mistakes`;
}

function setFilter(want) {
  onlyShow = want;
  closePanel();
  const everyone = clips.slice(0, asked).map((c) => c.i);
  const list = everyone.filter((i) => (!want ? true : want === 'mistakes' ? isWrong(i) : answers[i].real === want[0] && answers[i].said === want[1]));
  const wrong = everyone.filter(isWrong).length;
  labelFilter(wrong);
  for (const b of $('table').querySelectorAll('button')) b.setAttribute('aria-pressed', String(Array.isArray(want) && b.dataset.pair === want.join('')));
  if (want) $('say').textContent = `Showing ${list.length} clips.`;
  if (Array.isArray(want)) $('hint').textContent = `Showing ${list.length} clips of ${NAMES[want[0]]} that Drip called ${NAMES[want[1]]}. Tap one to hear it.`;
  else $('hint').textContent = want ? 'Tap a tile to hear what fooled it.' : 'Tap a tile to hear its clip. Red ones are wrong.';
  show(list);
  readyCursor();
}

// ---- Looking at one clip ----

// The wall is one stop for the Tab key, and arrows move around it. Two real
// buttons take turns being the tile you're on, so screen readers read each one.
const cursors = [$('cursor-a'), $('cursor-b')];
let cursor = 0;

function tileName(place) {
  const i = shown[place];
  const a = answers[i];
  if (!a) return `Clip ${i + 1}, not answered yet`;
  return `Clip ${i + 1}, ${a.said === a.real ? 'right' : 'wrong'}. It is ${KINDS[clips[i].kind]}. Drip said ${NAMES[a.said]}.`;
}

function placeCursor() {
  for (const [k, c] of cursors.entries()) {
    const on = k === cursor && picked >= 0 && picked < shown.length;
    c.hidden = !on;
    if (!on) continue;
    const { x, y } = box(picked);
    // Big tiles wear the ring inside, so the screen's edge can't cut it off.
    c.style.cssText = `left:${x}px;top:${y}px;width:${wall.size}px;height:${wall.size}px;outline-offset:${wall.size > 36 ? -4 : 0}px`;
    c.setAttribute('aria-label', tileName(picked));
    c.tabIndex = 0;
    c.classList.toggle('on', !$('panel').hidden);
  }
}

function readyCursor() {
  if (stage === 'intro' || !shown.length) return;
  if (picked < 0) picked = 0;
  placeCursor();
}

function pick(place, { focus = true } = {}) {
  picked = place;
  if (focus) cursor = 1 - cursor;
  if (!$('panel').hidden) fillPanel();
  placeCursor();
  if (focus) cursors[cursor].focus({ preventScroll: true });
  const { y } = box(place);
  const top = $('wall').getBoundingClientRect().top + y;
  const floor = innerWidth < 720 && !$('panel').hidden ? $('panel').getBoundingClientRect().top : innerHeight;
  if (top < 8 || top + wall.size > floor - 8) scrollBy({ top: top - floor / 2, behavior: calm.matches ? 'auto' : 'smooth' });
}

function step(key) {
  const now = cells[picked];
  if (key === 'ArrowRight') return Math.min(shown.length - 1, picked + 1);
  if (key === 'ArrowLeft') return Math.max(0, picked - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return shown.length - 1;
  // Up and down stay in the column and hop over the sign.
  const by = key === 'ArrowDown' ? wall.cols : -wall.cols;
  for (let n = now + by; n >= 0 && n < wall.cols * wall.rows; n += by) {
    const place = cells.indexOf(n);
    if (place >= 0 && place < shown.length) return place;
  }
  return picked;
}

function nextMistake(by) {
  for (let k = 1; k <= shown.length; k++) {
    const place = (picked + by * k + shown.length * k) % shown.length;
    if (isWrong(shown[place])) return place;
  }
  return picked;
}

function el(tag, text, props = {}) {
  return Object.assign(document.createElement(tag), { textContent: text, ...props });
}

function fillPanel() {
  const clip = clips[shown[picked]];
  const a = answers[clip.i];
  if (!a) return;
  const wrong = a.said !== a.real;
  $('verdict').replaceChildren(
    el('span', wrong ? 'Wrong' : 'Right', { className: `mark${wrong ? ' wrong' : ''}` }),
    `Drip said ${NAMES[a.said]}, ${Math.round(a.chances[a.said] * 100)}% sure.`,
  );
  const what = `It is ${KINDS[clip.kind]}`;
  $('truth').textContent = `${what}${wrong && a.real === QUIET ? ', so the right answer was no leak' : ''}.${clip.gain < 0.03 ? ' It is very quiet, so it is turned up here for you to hear.' : ''}`;
  $('bars').replaceChildren(...CLASSES.flatMap((_, c) => {
    const bar = el('dd', '', { className: 'bar' });
    bar.append(el('i', ''));
    bar.firstChild.style.width = `${a.chances[c] * 100}%`;
    const row = [el('dt', NAMES[c]), bar, el('dd', `${Math.round(a.chances[c] * 100)}%`, { className: 'num' })];
    if (wrong && c === a.said) bar.classList.add('bad');
    return row;
  }));
  const link = el('a', clip.title, { href: clip.link, target: '_blank', rel: 'noopener' });
  $('credit').replaceChildren(link, ` recorded by ${clip.creator}. ${clip.licence}, on Freesound. Cut to 2 seconds and changed to sound like a phone.`);
  $('play').textContent = 'Play the clip';
  const some = shown.some(isWrong);
  $('prev').hidden = $('next').hidden = !some;
}

function openPanel(place) {
  if (!answers[shown[place]]) return;
  $('panel').hidden = false;
  pick(place);
  play();
}

function closePanel() {
  stopSound();
  if ($('panel').hidden) return;
  $('panel').hidden = true;
  if (wall) placeCursor();
}

let speaker = null;
let playing = null;

function stopSound() {
  if (!playing) return;
  playing.onended = null;
  playing.stop();
  playing = null;
  $('play').textContent = 'Play the clip';
}

async function play() {
  stopSound();
  const clip = clips[shown[picked]];
  // Safari only lets sound start inside the tap, so wake the speaker before anything slow.
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhones: play even when set to silent
  speaker ??= new AudioContext();
  speaker.resume();
  try {
    const { sound, start } = await openFile(clip.file);
    if (clips[shown[picked]] !== clip || $('panel').hidden) return;
    stopSound();
    const buffer = speaker.createBuffer(1, 64000, RATE);
    buffer.copyToChannel(cut(sound, start, index, clip, true), 0);
    playing = speaker.createBufferSource();
    playing.buffer = buffer;
    playing.connect(speaker.destination);
    playing.onended = () => {
      playing = null;
      $('play').textContent = 'Play it again';
    };
    playing.start();
    $('play').textContent = 'Playing';
  } catch (err) {
    $('truth').textContent = err.message;
  }
}

// A fingertip covers many tiles, so a touch near a red one means the red one.
function placeAt(event) {
  const edge = canvas.getBoundingClientRect();
  const x = event.clientX - edge.left, y = event.clientY - edge.top;
  const reach = event.pointerType === 'touch' ? 20 : 0;
  let hit = -1;
  let near = Infinity;
  for (let p = 0; p < shown.length; p++) {
    const b = box(p);
    const dx = b.x + wall.size / 2 - x, dy = b.y + wall.size / 2 - y;
    if (Math.abs(dx) <= wall.size / 2 && Math.abs(dy) <= wall.size / 2 && hit < 0) hit = p;
    const far = Math.hypot(dx, dy);
    if (reach && wall.size < 40 && far < reach && far < near && isWrong(shown[p])) [near, hit] = [far, p];
  }
  return hit;
}

// ---- Wiring ----

canvas.addEventListener('click', (e) => {
  if (stage === 'intro') return;
  const place = placeAt(e);
  if (place >= 0) openPanel(place);
});
for (const c of cursors) {
  c.addEventListener('click', () => openPanel(picked));
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('panel').hidden) {
    closePanel();
    cursors[cursor].focus({ preventScroll: true });
  }
  if (!cursors.includes(document.activeElement) || !/^(Arrow|Home|End)/.test(e.key)) return;
  e.preventDefault();
  stopSound();
  pick(step(e.key));
});
$('close').onclick = () => {
  closePanel();
  cursors[cursor].focus({ preventScroll: true });
};
$('play').onclick = play;
$('prev').onclick = () => { pick(nextMistake(-1), { focus: false }); play(); };
$('next').onclick = () => { pick(nextMistake(1), { focus: false }); play(); };
$('run').onclick = () => run(clips.length);
$('run-short').onclick = () => run(index.short);
$('run-rest').onclick = () => run(clips.length);
$('filter').onclick = () => setFilter(onlyShow ? null : 'mistakes');

// Phone toolbars slide in and out and change the height; only a new width counts there.
let lastWide = 0, lastHigh = 0;
addEventListener('resize', () => {
  const wide = document.documentElement.clientWidth;
  if (wide === lastWide && probe.offsetHeight === lastHigh) return;
  [lastWide, lastHigh] = [wide, probe.offsetHeight];
  lay();
});

// The wall is drawn at once with nameless tiles; the list of clips fills in behind it.
shown = Array.from({ length: 1529 }, (_, i) => i);
lay();
document.fonts?.ready.then(lay);
$('run').disabled = $('run-short').disabled = true;
fetch(new URL('../exam/index.json', import.meta.url))
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .then((json) => {
    index = json;
    clips = unpack(index);
    $('run').disabled = $('run-short').disabled = false;
  })
  .catch(() => {
    $('trouble').textContent = 'The list of clips would not load. Check your connection and reload the page.';
    $('trouble').hidden = false;
    lay();
  });
