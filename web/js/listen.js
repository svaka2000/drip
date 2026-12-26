// The page. The thinking happens in a background worker (brain-worker.js);
// this file connects it to the microphone, the screen and storage.

import { Brain } from './brain.js';
import { Mic } from './mic.js';
import { SAMPLES } from './samples.js';
import { Strip } from './strip.js';
import { StayAwake } from './wakelock.js';
import { CountTest } from './counttest.js';
import { DEFAULT_DROP_ML, gallonsPerYear, dropSizeFrom100, formatGallons, formatPercent } from './gallons.js';
import { Water } from './water.js';
import { dialogClosed, dialogOpening } from './edges.js';
import './double-tap.js';
import { SPOUT, tipOf } from './spout.js';
import { Grains } from './grains.js';
import { openYear } from './year.js';
import { openTag } from './tag.js';
import { mountDuel } from './duel.js';
import {
  EventLog,
  PHANTOM_LOOKBACK_MS,
  parseNights,
  saveNight,
  forgetNight,
  summarize,
  headline,
  formatDuration,
} from './events.js';

const SETTINGS_KEY = 'drip.settings.v1';
const CHECKS_KEY = 'drip.checks.v1';
const NIGHTS_KEY = 'drip.nights.v1';

const SAVE_EVERY_MS = 30_000;
const EVENTS_SHOWN = 20;
const MIC_DELAY_S = 1.8; // live drips are drawn this late, because Drip answers once a second
const IDLE_BEAT_MS = 1418; // the empty page drips as fast as the saucer recording
const RECENT_S = 14; // how far back the worker's list of recent drips goes
const ENOUGH_DRIPS = 5; // before offering the replay and the tag
const LEVEL = { opening: 0.13, live: 0.15, below: 0.07 };

const $ = (id) => document.getElementById(id);
const show = (id, visible) => ($(id).hidden = !visible);
const text = (id, value) => {
  const el = $(id);
  if (el.textContent !== String(value)) el.textContent = value;
};

// ---------- storage ----------

function read(k) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

function write(k, value) {
  try {
    localStorage.setItem(k, value);
    return true;
  } catch {
    return false;
  }
}

function readJSON(k, fallback) {
  try {
    return JSON.parse(read(k)) ?? fallback;
  } catch {
    return fallback;
  }
}

const saved = readJSON(SETTINGS_KEY, {});
const settings = {
  dropMl: saved.dropMl > 0 && saved.dropMl <= 1 ? saved.dropMl : DEFAULT_DROP_ML,
  phantomAlert: saved.phantomAlert !== false,
};
const saveSettings = () => write(SETTINGS_KEY, JSON.stringify(settings));

// ---------- state ----------

const brain = new Brain();
let loaded = false; // the network has been downloaded
let mic = null;
let sample = null; // the recording being played, or null for the microphone
let latest = null; // the newest answer from the worker; for a recording it runs ahead of the sound
let heard = null; // the answer on screen
let waiting = []; // answers for moments that haven't been played yet
let falling = -Infinity; // the last drip given a falling drop
let grains = null; // the last seconds of sound, for the replay
let drips = []; // when each drip fell, for the replay and the tag
let heardFrom = null; // when this session started listening
let said = {}; // how many seconds each name has been on screen
let finished = null; // a promise for the last answer about a recording
let log = null; // events for this listening session, or for the night
let night = null; // { savedAt } while night mode is on
let check = null; // the 60-second check, while it runs
let clockNow = null; // seconds on the audio clock
let drawing = false;
let covered = false; // the replay or the tag is open
let duel = null;

const strip = new Strip($('strip'));
const awake = new StayAwake({ navigator, document, onChange: renderAwake });
$('spout').innerHTML = SPOUT;
const water = new Water();

// ---------- the water ----------

const tip = () => tipOf($('spout').firstElementChild);

let sceneInView = true;
function setLevel() {
  if (covered) return;
  water.rough = 1;
  water.target = !sceneInView ? LEVEL.below : $('live').hidden ? LEVEL.opening : LEVEL.live;
}
new IntersectionObserver(([e]) => {
  sceneInView = e.isIntersecting;
  setLevel();
}, { rootMargin: '-40% 0px 0px 0px' }).observe($('scene'));

function idleDrip() {
  if (mic || covered || !sceneInView || document.hidden || !$('live').hidden) return;
  water.drop({ ...tip(), at: performance.now() + 1000 });
}

// ---------- start and stop ----------

async function init() {
  renderSamples();
  renderSize();
  renderChecks();
  renderNights();
  duel = mountDuel($('duel'));
  $('phantom-toggle').checked = settings.phantomAlert;
  water.start();
  setLevel();
  setInterval(idleDrip, IDLE_BEAT_MS);
  try {
    const info = await brain.load(new URL('model/', location.href).href);
    loaded = true;
    if (mic) render(); // a recording was started before this was ready
    renderResults(info.results);
    fetch(SAMPLES[0].file).catch(() => {}); // so the first button answers at once
  } catch (err) {
    if (mic) stop();
    setReady(false);
    text('start-status', `Drip can’t start. ${err.message} Check your connection, then reload the page.`);
  }
}

function setReady(ready) {
  for (const b of [$('hear'), $('start'), ...$('samples').querySelectorAll('button')]) b.disabled = !ready;
}

async function start(recording = null) {
  duel?.stop();
  setReady(false);
  text('start-status', recording ? '' : 'Asking for the microphone…');
  const next = new Mic({
    onLevel: (rms, clock) => {
      strip.level(clock, rms);
      if (recording) return;
      clockNow = clock;
      if (check) checkTick();
    },
    onSamples: (samples, clock) => {
      // After 30 seconds with no drip, keep the old ones for the replay.
      if (!drips.length || clock - drips.at(-1) < 30) grains?.push(samples, clock);
      brain.sound(samples, clock);
    },
    onPause: (paused) => show('paused', paused && Boolean(mic)),
    onFed: () => (finished = brain.finish()),
    onEnd: finishRecording,
  });
  latest = null;
  heard = null;
  waiting = [];
  drips = [];
  heardFrom = null;
  said = {};
  falling = -Infinity;
  clockNow = null;
  finished = null;
  strip.clear();
  mic = next;
  sample = recording;
  try {
    const starting = next.start({ recording: recording?.file });
    grains = new Grains(next.sampleRate);
    brain.start(next.sampleRate); // before any sound arrives
    await starting;
  } catch (err) {
    if (mic !== next) return; // something else has started since
    brain.stop();
    mic = null;
    sample = null;
    text('start-status', err?.message ?? String(err));
    if (recording) $('start-status').scrollIntoView({ block: 'center' }); // it may have been picked far down the page
    setReady(true);
    return;
  }
  if (mic !== next) return;
  setReady(true); // so another recording can be picked while this one plays
  log = newLog();
  text('start-status', '');
  show('opening', false);
  show('live', true);
  show('next', false);
  show('again', false);
  show('restart', !sample);
  text('stop', sample ? 'Back' : 'Stop');
  show('playing', Boolean(sample));
  if (sample) renderCredit($('playing'), 'Playing', sample);
  renderTools();
  render();
  setLevel();
  awake.on();
  drawing = true;
  requestAnimationFrame(draw);
  scrollTo({ top: 0 });
  $('live-heading').tabIndex = -1; // the button that was pressed is gone, so the focus needs a new home
  $('live-heading').focus({ preventScroll: true });
}

// A recording ran out: keep the answer on screen.
async function finishRecording() {
  const playing = mic;
  await finished;
  if (mic !== playing) return; // they've already gone back
  for (const tick of waiting.splice(0)) take(tick);
  hold();
  text('sure', `The recording ended. ${verdict()}`);
}

const REALLY = { drip: 'a drip', running: 'running water', flush: 'a flush', quiet: 'not a leak' };

// Right means the true name was on screen longest. A toilet is a flush and then
// a tank filling up, so there the flush only has to be named.
function verdict() {
  if (sample.sound === 'flush' && said.flush) return `Drip got it right${said.running ? ': a flush, then the tank filling up' : ''}.`;
  const [longest] = Object.entries(said).sort((a, b) => b[1] - a[1])[0] ?? [];
  return longest === sample.sound ? 'Drip got it right.' : `Drip got it wrong: it was ${REALLY[sample.sound]}.`;
}

// Stop listening but leave the numbers up, for the replay and the tag.
function hold() {
  if (!mic) return;
  const old = mic;
  mic = null;
  drawing = false;
  brain.stop();
  endCheck();
  latest = heard ? { ...heard, recent: latest.recent, drips: latest.drips } : null;
  render();
  text('count', (heard?.drips ?? 0).toLocaleString('en-US'));
  text('again', sample ? 'Play it again' : 'Listen again');
  if (sample) renderCredit($('playing'), 'That was', sample);
  show('again', true);
  show('restart', false);
  for (const id of ['paused', 'phantom']) show(id, false);
  text('stop', 'Back');
  renderTools();
  old.stop();
  awake.off();
}

async function stop() {
  const old = mic;
  mic = null;
  sample = null;
  heard = null;
  latest = null;
  log = null;
  drawing = false;
  brain.stop();
  endCheck();
  for (const id of ['live', 'paused', 'phantom']) show(id, false);
  show('opening', true);
  text('start-status', '');
  setReady(true);
  setLevel();
  $('hear').focus({ preventScroll: true });
  renderTools();
  await Promise.all([old?.stop(), awake.off()]);
}

// Back to where they came from: the top, or the list further down.
function goBack() {
  const place = SAMPLES.indexOf(sample);
  stop();
  if (place < 1) return;
  $('fool-heading').scrollIntoView();
  $('samples').querySelectorAll('button')[place - 1].focus({ preventScroll: true });
}

async function playAgain() {
  const s = sample;
  stop(); // not awaited: iPhones only allow sound started straight from the tap
  await start(s);
}

// ---------- the replay and the tag ----------

function openYearOf() {
  const { perMinute, lastPerMinute, label, confidence } = heard;
  const pieces = grains.cut(drips);
  duel?.stop();
  hold();
  covered = true;
  openYear({
    grains: pieces,
    sampleRate: grains.sampleRate,
    perMinute: perMinute ?? lastPerMinute,
    dropMl: settings.dropMl,
    water,
    judge: (samples) => brain.judge(samples),
    said: label && { label, confidence },
    onTag: openTagOf,
    onClose: uncover,
  });
}

function openTagOf() {
  hold();
  covered = true;
  openTag({
    place: sample ? 'Practice recording' : '',
    times: drips.slice(),
    perMinute: heard.perMinute ?? heard.lastPerMinute,
    dropMl: settings.dropMl,
    seconds: Math.max(1, Math.round(heard.t - heardFrom)),
    onClose: uncover,
  });
}

function uncover() {
  covered = false;
  setLevel();
}

// Events carry over so a flush just before night mode still explains a refill.
function newLog() {
  return new EventLog({
    startedAt: Date.now(),
    phantomAlert: settings.phantomAlert && !sample,
    lastFlush: log?.lastFlush,
    heardSince: log?.heardSince,
    dripsSoFar: heard?.drips ?? 0,
  });
}

// ---------- while listening ----------


brain.onTick = (tick) => {
  if (!mic) return;
  latest = tick;
  letFall(tick);
  if (sample) waiting.push(tick);
  else take(tick);
};
brain.onGap = ({ t, seconds }) => check?.gap(t, seconds);
brain.onError = (message) => text('sure', `Something went wrong: ${message}`);

const delay = () => (sample ? 0 : MIC_DELAY_S);

// One falling drop for each drip counted, landing at the drip's own time.
function letFall({ recent, beat }) {
  const now = mic.now;
  const from = tip();
  for (const t of recent) {
    if (t - falling < (beat ? beat * 0.55 : 0.2)) continue;
    const inMs = (t + delay() - now) * 1000;
    falling = t;
    if (inMs > 60 && !night && !document.hidden) water.drop({ ...from, at: performance.now() + inMs, r: 11, onLand: bump });
  }
}

function bump() {
  if (!water.still) $('count').animate?.([{ transform: 'scale(1.05)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
}

// Put an answer on screen.
function take(tick) {
  heard = tick;
  if (tick.label) said[tick.label] = (said[tick.label] ?? 0) + 1;
  heardFrom ??= tick.t - 2;
  drips = [...drips.filter((t) => t < tick.t - RECENT_S), ...tick.recent].slice(-60);
  strip.setDrips(latest.recent);
  const { changed, phantom } = log.step({ now: Date.now(), label: tick.label, drips: tick.drips, perMinute: tick.perMinute });
  if (phantom) showPhantom(phantom);
  if (night) nightTick(changed);
  render();
}

function draw() {
  if (!drawing || !mic) return;
  requestAnimationFrame(draw);
  const now = mic.now;
  if (now === null || night) return;
  while (waiting.length && waiting[0].t - 1 <= now) take(waiting.shift());
  strip.draw(now);
  // Drops still in the air don't count yet.
  const inAir = latest ? latest.recent.filter((t) => t + delay() > now).length : 0;
  text('count', ((latest?.drips ?? 0) - inAir).toLocaleString('en-US'));
}

const NAMES = { drip: 'Drip', running: 'Running water', flush: 'Flush', quiet: 'No leak' };

function waitingFor() {
  if (!loaded) return 'Still loading. The count will catch up.';
  return sample ? 'Give it a second' : 'Getting used to the room';
}

function render() {
  const label = heard?.label ?? null;
  $('label').dataset.label = label ?? '';
  text('label', NAMES[label] ?? 'Listening');
  text('sure', label ? `${Math.min(99, Math.round(heard.confidence * 100))}% sure` : waitingFor());

  const live = heard?.perMinute != null;
  const rate = heard?.perMinute ?? heard?.lastPerMinute ?? null;
  $('numbers').dataset.live = String(live || rate === null);
  text('count-note', heard?.drips === 1 ? 'drip counted' : 'drips counted');
  text('rate', rate === null ? '–' : Math.round(rate));
  text('rate-note', live && heard.beat ? `a minute, ${heard.beat.toFixed(1)} s apart` : 'a minute');
  text('gallons', formatGallons(gallonsPerYear(rate, settings.dropMl)));
  text('gallons-note', `gallons a year${rate === null || live ? '' : ', at the last drip’s speed'}`);
  show('next', rate !== null && heard.drips >= ENOUGH_DRIPS);
}

function showPhantom(event) {
  const since =
    event.heardFor < PHANTOM_LOOKBACK_MS
      ? 'since it started listening'
      : `in the ${formatDuration(PHANTOM_LOOKBACK_MS)} before it`;
  text(
    'phantom-text',
    `It has run for 10 seconds, and Drip heard no flush ${since}. If no faucet is on, a toilet may be refilling on its own.`,
  );
  show('phantom', true);
  if (!night) $('phantom').scrollIntoView({ block: 'nearest' });
}

function setPhantomAlert(on) {
  settings.phantomAlert = on;
  saveSettings();
  if (log) log.phantomAlert = on;
  $('phantom-toggle').checked = on;
  if (!on) show('phantom', false);
}

// ---------- recordings and results ----------

function link(href, words) {
  const a = document.createElement('a');
  a.href = href;
  a.textContent = words;
  return a;
}

function renderCredit(el, verb, s) {
  el.replaceChildren(`${verb} a real recording: “${s.name}” by `, link(s.url, s.by), '. Your microphone is off.');
}

function renderSamples() {
  $('samples').replaceChildren(
    ...SAMPLES.slice(1).map((s) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sample';
      b.textContent = s.name;
      b.addEventListener('click', async () => {
        if (!$('live').hidden) stop();
        start(s);
      });
      li.append(b);
      return li;
    }),
  );
  $('credits').replaceChildren(
    'Recordings from Freesound, all free to use (CC0): ',
    ...SAMPLES.flatMap((s, i) => [i ? ', ' : '', link(s.url, `${s.name.toLowerCase()} by ${s.by}`)]),
    '.',
  );
}

function renderResults(results) {
  if (!results) return;
  const pct = (v) => `${Math.round(v * 100)}%`;
  const rows = [
    ['Names the sound', pct(results.accuracy)],
    ['Finds the drip in a dripping recording', pct(results.recall.drip)],
    ['Finds the running water', pct(results.recall.running)],
    ['Finds the flush', pct(results.recall.flush)],
    ['Says no leak when there isn’t one', pct(results.recall.quiet)],
    results.counts && [`Drips counted in the first 10 seconds of ${results.counts.recordings} recordings`, `${results.counts.counted} of ${results.counts.true}`],
  ].filter(Boolean);
  $('results').replaceChildren(
    ...rows.map(([name, value]) => {
      const row = document.createElement('div');
      const [dt, dd] = [document.createElement('dt'), document.createElement('dd')];
      dt.textContent = name;
      dd.textContent = value;
      row.append(dt, dd);
      return row;
    }),
  );
  show('how-results', true);
}

// ---------- 60-second check ----------

function startCheck() {
  check = new CountTest(clockNow);
  text('check-message', '');
  renderCheck('ready');
  checkTick();
}

function endCheck() {
  check = null;
  renderCheck('idle');
}

function renderCheck(phase) {
  show('check-idle', phase === 'idle');
  show('check-run', phase === 'ready' || phase === 'counting' || phase === 'settling');
  show('check-answer', phase === 'answer');
  $('restart').disabled = phase !== 'idle'; // restarting would wipe the drips being checked
}

function checkTick() {
  if (check.asked) return; // waiting for the hand count
  if (check.spoiled) {
    endCheck();
    text('check-message', 'Drip missed some sound during the count, so it stopped. Start again.');
    return;
  }
  const { phase, left } = check.at(clockNow);
  text('check-phase', phase === 'ready' ? 'Watch the faucet. Start counting in' : phase === 'counting' ? 'Count every drip.' : 'Stop counting.');
  text('check-left', left);
  if (phase === 'counting' && $('check-run').dataset.phase !== 'counting') navigator.vibrate?.(80);
  $('check-run').dataset.phase = phase;
  if (phase !== 'answer') return;
  const done = check;
  if (done.asked) return;
  done.asked = true;
  brain.count(done.start, done.end).then((drips) => check === done && done.lockIn(drips));
  navigator.vibrate?.([80, 60, 80]);
  renderCheck('answer');
  $('hand').value = '';
  $('hand').focus();
}

function submitCheck(e) {
  e.preventDefault();
  if (check.app === null) return text('check-message', 'Still adding up. Try again in a second.');
  const { ok, message, result } = check.finish($('hand').value);
  if (!ok) return text('check-message', message);
  const checks = [...readChecks(), { at: Date.now(), ...result }];
  endCheck();
  const verdict = result.app === result.hand ? '' : result.within10 ? ' That’s within 10%.' : ' That’s more than 10% off.';
  const stored = write(CHECKS_KEY, JSON.stringify(checks)) ? '' : ' This phone couldn’t save it, so write it down.';
  text('check-message', `You counted ${result.hand}. Drip counted ${result.app}: ${formatPercent(result.diff)}.${verdict}${stored}`);
  renderChecks();
}

function readChecks() {
  const list = readJSON(CHECKS_KEY, []);
  return Array.isArray(list) ? list.filter((c) => c && Number.isFinite(c.app) && Number.isFinite(c.hand)) : [];
}

function renderChecks() {
  const checks = readChecks();
  show('check-results', checks.length > 0);
  $('check-rows').replaceChildren(
    ...checks.map((c) => {
      const tr = document.createElement('tr');
      for (const [i, v] of [clock(c.at), c.hand, c.app, formatPercent(c.diff)].entries()) {
        const cell = document.createElement(i ? 'td' : 'th');
        if (!i) cell.scope = 'row';
        cell.textContent = v;
        tr.append(cell);
      }
      return tr;
    }),
  );
}

// ---------- drip size ----------

function renderSize() {
  const usual = settings.dropMl === DEFAULT_DROP_ML;
  text('size-now', usual ? 'Using 0.25 mL a drip, the USGS estimate.' : `Using ${Number(settings.dropMl.toFixed(3))} mL a drip, which you measured.`);
  show('size-reset', !usual);
}

function setDropSize(ml, message) {
  settings.dropMl = ml;
  const stored = saveSettings();
  text('size-message', stored ? message : `${message} This phone couldn’t save it for next time.`);
  renderSize();
  if (heard) render();
  renderNights();
}

function submitSize(e) {
  e.preventDefault();
  const r = dropSizeFrom100($('ml').value);
  if (!r.ok) return text('size-message', r.message);
  $('ml').value = '';
  setDropSize(r.ml, 'Saved. The gallons now use your drip.');
}

// ---------- night mode ----------

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

async function startNight() {
  if (night) return;
  log = newLog();
  night = { savedAt: 0 };
  show('phantom', false);
  await dialogOpening('night');
  if (!night) return;
  $('night').showModal();
  nightTick(true);
  renderAwake(awake.status);
  awake.on();
}

function nightTick(changed) {
  const now = Date.now();
  if (changed || now - night.savedAt > SAVE_EVERY_MS) {
    night.savedAt = now;
    night.full = !write(NIGHTS_KEY, saveNight(read(NIGHTS_KEY), log));
  }
  const n = log.events.length;
  text('night-clock', clock(now));
  text('night-status', `Listening. ${n === 0 ? 'Nothing heard yet' : n === 1 ? '1 event so far' : `${n} events so far`}.`);
  const last = log.events.at(-1);
  text('night-last', night.full ? 'This phone is out of storage, so new events aren’t being saved.' : last ? `${clock(last.start)}: ${describe(last)}` : '');
}

function stopNight() {
  if (!night) return;
  log.end(Date.now());
  const ended = log;
  const stored = write(NIGHTS_KEY, saveNight(read(NIGHTS_KEY), ended));
  night = null;
  log = newLog();
  $('night').close();
  dialogClosed();
  renderNights(ended.startedAt);
  if (!stored) showNight(parseNights(JSON.stringify([ended]))[0]);
  $('summary').scrollIntoView({ block: 'start' });
}

function renderAwake(status) {
  text(
    'night-awake',
    status === 'unsupported' || status === 'lost'
      ? 'This phone isn’t letting Drip keep the screen on. Set Auto-Lock to Never in Settings, and keep it plugged in.'
      : '',
  );
}

function describe(e) {
  if (e.phantom) return 'Water ran with no flush';
  if (e.type === 'drip') return e.drips === 1 ? '1 drip' : `${e.drips.toLocaleString('en-US')} drips`;
  return { running: 'Water running', flush: 'Toilet flush' }[e.type];
}

function renderNights(pick) {
  const nights = parseNights(read(NIGHTS_KEY)).reverse();
  show('summary', nights.length > 0);
  renderTools();
  if (!nights.length) return;
  show('night-pick', nights.length > 1);
  $('night-select').replaceChildren(
    ...nights.map((n) => {
      const day = new Date(n.startedAt).toLocaleDateString([], { month: 'short', day: 'numeric' });
      return new Option(`${day}, ${clock(n.startedAt)}`, n.startedAt);
    }),
  );
  const chosen = nights.find((n) => n.startedAt === pick) ?? nights[0];
  $('night-select').value = chosen.startedAt;
  showNight(chosen);
}

function showNight(session) {
  const s = summarize(session, settings.dropMl);
  show('summary', true);
  text('summary-headline', headline(s));
  text('summary-when', `Listened from ${clock(session.startedAt)} to ${clock(session.endedAt)}, ${formatDuration(s.listenedMs)} in all.`);
  const gaps = [
    session.interrupted && 'Drip was cut off before you stopped it. The phone may have run out of battery, or the page was closed.',
    s.missedMs > 0 && `It missed ${formatDuration(s.missedMs)} because the phone paused it.`,
  ].filter(Boolean);
  text('summary-gap', gaps.join(' '));
  show('summary-gap', gaps.length > 0);

  const facts = [
    ['Drips counted', s.drips.total.toLocaleString('en-US')],
    s.drips.perMinute !== null && ['Average speed', `${Math.round(s.drips.perMinute)} a minute`],
    s.drips.gallonsPerYear !== null && ['At that speed all year', `${formatGallons(s.drips.gallonsPerYear)} gallons`],
    ['Water running', s.running.count ? `${formatDuration(s.running.ms)}, ${s.running.count === 1 ? 'once' : `${s.running.count} times`}` : 'Never'],
    ['Flushes', s.flushes],
    ['Ran with no flush', s.phantoms.length || 'Never'],
  ].filter(Boolean);
  $('summary-facts').replaceChildren(
    ...facts.map(([name, value]) => {
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = name;
      dd.textContent = value;
      row.append(dt, dd);
      return row;
    }),
  );
  showEvents(session.events, EVENTS_SHOWN);
}

function showEvents(events, limit) {
  $('summary-events').replaceChildren(
    ...events.slice(0, limit).map((e) => {
      const li = document.createElement('li');
      for (const [cls, value] of [['at', clock(e.start)], [e.phantom ? 'phantom' : 'what', describe(e)], ['long', formatDuration(e.end - e.start)]]) {
        const span = document.createElement('span');
        span.className = cls;
        span.textContent = value;
        li.append(span);
      }
      return li;
    }),
  );
  show('summary-all', events.length > limit);
  text('summary-all', `Show all ${events.length} events`);
  $('summary-all').onclick = () => showEvents(events, Infinity);
}

function deleteNight() {
  const startedAt = Number($('night-select').value);
  if (!confirm('Delete this night’s summary from this phone? This can’t be undone.')) return;
  write(NIGHTS_KEY, forgetNight(read(NIGHTS_KEY), startedAt));
  renderNights();
}

// The tools need the mic, but a saved night should be readable without it.
function renderTools() {
  const live = Boolean(mic) && !sample;
  show('tools', live || (!mic && !$('summary').hidden));
  for (const id of ['check', 'size']) show(id, live);
  $('check-start').disabled = !live;
  $('night-start').disabled = !live;
}

// ---------- wire up ----------

$('hear').addEventListener('click', () => start(SAMPLES[0]));
$('start').addEventListener('click', () => start());
$('again').addEventListener('click', playAgain);
$('stop').addEventListener('click', goBack);
$('year-open').addEventListener('click', openYearOf);
$('tag-open').addEventListener('click', openTagOf);
$('duel').addEventListener('duel-start', () => mic && stop());
$('resume').addEventListener('click', () => mic?.resume());
$('restart').addEventListener('click', () => {
  brain.reset();
  if (heard) heard = { ...heard, drips: 0, recent: [], perMinute: null, lastPerMinute: null, beat: null };
  latest = heard;
  drips = [];
  heardFrom = heard?.t ?? null;
  strip.setDrips([]);
  render();
});
$('phantom-ok').addEventListener('click', () => show('phantom', false));
$('phantom-off').addEventListener('click', () => setPhantomAlert(false));
$('phantom-toggle').addEventListener('change', (e) => setPhantomAlert(e.target.checked));
$('check-start').addEventListener('click', startCheck);
$('check-cancel').addEventListener('click', endCheck);
$('check-answer').addEventListener('submit', submitCheck);
$('check-clear').addEventListener('click', () => {
  if (!confirm('Delete these results from this phone? Write them down first if you need them.')) return;
  write(CHECKS_KEY, '[]');
  renderChecks();
});
$('size-form').addEventListener('submit', submitSize);
$('size-reset').addEventListener('click', () => setDropSize(DEFAULT_DROP_ML, 'Back to the USGS estimate.'));
$('night-start').addEventListener('click', startNight);
$('night-stop').addEventListener('click', stopNight);
$('night').addEventListener('cancel', (e) => e.preventDefault()); // a stray Escape shouldn't end the night
$('night').addEventListener('close', () => night && $('night').showModal()); // browsers let a second Escape through
$('night-select').addEventListener('change', (e) => renderNights(Number(e.target.value)));
$('summary-delete').addEventListener('click', deleteNight);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') mic?.resume();
});

init();
