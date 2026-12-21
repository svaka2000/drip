// The detector page. The thinking happens in detector.js, drips.js, events.js
// and friends; this file connects them to the screen and to storage.

import { FEATURE_NAMES } from './features.js';
import { loadModel, predict } from './model.js';
import { Listener } from './listener.js';
import { Detector } from './detector.js';
import { Strip } from './strip.js';
import { StayAwake } from './wakelock.js';
import { CountTest } from './counttest.js';
import { DEFAULT_DROP_ML, gallonsPerYear, dropSizeFrom100, formatGallons, formatPercent } from './gallons.js';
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

const params = new URLSearchParams(location.search);
const TEST_SOURCE = params.get('source') === 'test';
const FAKE_MODEL = params.get('model') === 'fake';
const PRACTICE = TEST_SOURCE || FAKE_MODEL;
const MODEL_URL = FAKE_MODEL ? 'FAKE-model.json' : 'model.json';

// Practice runs save under their own names, so they never mix with real results.
const key = (name) => `drip.${PRACTICE ? 'practice.' : ''}${name}.v1`;
const SETTINGS_KEY = key('settings');
const CHECKS_KEY = key('checks');
const NIGHTS_KEY = key('nights');

const SAVE_EVERY_MS = 30_000;
const EVENTS_SHOWN = 20;
const DRAW_MS = matchMedia('(prefers-reduced-motion: reduce)').matches ? 500 : 33;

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

let model = null;
let listener = null;
let detector = null;
let log = null; // events for this listening session, or for the night
let night = null; // { savedAt } while night mode is on
let check = null; // the 60-second check, while it runs
let lastRate = null; // kept on screen after the drip stops
let rateIsLive = false; // false once it's the last drip's speed, not the current one
let level = 0;
let drawing = false;

const strip = new Strip($('strip'));
const awake = new StayAwake({ navigator, document, onChange: renderAwake });

// ---------- start and stop ----------

async function init() {
  if (PRACTICE) {
    const parts = [TEST_SOURCE && 'a made-up test sound', FAKE_MODEL && 'a fake model'].filter(Boolean);
    const note = `Practice run with ${parts.join(' and ')}. These numbers are not real.`;
    for (const id of ['practice', 'night-practice']) {
      text(id, note);
      show(id, true);
    }
  }
  renderSize();
  renderChecks();
  renderNights();
  $('phantom-toggle').checked = settings.phantomAlert;

  try {
    model = await loadModel(MODEL_URL, FEATURE_NAMES);
  } catch (err) {
    if (err.code !== 'missing') {
      text('no-model-heading', 'The model didn’t load.');
      text('no-model-text', `${err.message} Check your connection and reload the page.`);
    } else if (FAKE_MODEL) {
      text('no-model-heading', 'There’s no fake model here.');
      text('no-model-text', 'Run npm run fake-model on your computer to make one for testing.');
    }
    show('no-model', true);
    return;
  }
  show('opening', true);
  if (model.training?.held_out?.gate_passed === false) {
    text('model-note', 'This model hasn’t passed its accuracy check yet, so labels may be wrong often.');
    show('model-note', true);
  }
}

async function start() {
  $('start').disabled = true;
  text('start-status', 'Asking for the microphone…');
  let next;
  try {
    next = new Listener({
      onLevel: (rms) => (level = rms),
      onSamples: (samples, clock) => {
        detector?.pushAudio(samples, clock);
        if (check) checkTick();
      },
      onValues: (values) => {
        if (!detector) return;
        detector.pushFeatures(values);
        if (detector.now !== null) strip.level(detector.now, level);
      },
      onPause: (paused) => show('paused', paused),
    });
    await next.start({ test: TEST_SOURCE, scene: params.get('scene') });
  } catch (err) {
    await next?.stop();
    text('start-status', err?.message ?? String(err));
    $('start').disabled = false;
    return;
  }
  listener = next;
  detector = new Detector({
    Meyda: globalThis.Meyda,
    sampleRate: listener.sampleRate,
    classes: model.classes,
    classify: (vector) => predict(model, vector).probs,
    onTick,
    onDrip,
    onGap: ({ t, seconds }) => check?.gap(t, seconds),
  });
  log = newLog();
  lastRate = null;
  rateIsLive = false;
  strip.clear();
  text('start-status', '');
  show('opening', false);
  show('live', true);
  renderTools();
  renderLabel(null, null);
  renderNumbers();
  renderRateWarning();
  awake.on();
  drawing = true;
  requestAnimationFrame(draw);
}

async function stop() {
  const old = listener;
  listener = null;
  detector = null;
  log = null;
  drawing = false;
  endCheck();
  show('live', false);
  show('paused', false);
  show('phantom', false);
  show('opening', true);
  $('start').disabled = false;
  $('start').focus();
  renderTools();
  await Promise.all([old?.stop(), awake.off()]);
}

// Events carry over so a flush just before night mode still explains a refill.
function newLog() {
  return new EventLog({
    startedAt: Date.now(),
    phantomAlert: settings.phantomAlert,
    lastFlush: log?.lastFlush,
    heardSince: log?.heardSince,
    dripsSoFar: detector.counter.total,
  });
}

// ---------- while listening ----------

function onTick({ label, confidence, drips, perMinute }) {
  lastRate = perMinute ?? detector.counter.lastPerMinute() ?? lastRate;
  rateIsLive = perMinute !== null;
  const { changed, phantom } = log.step({ now: Date.now(), label, drips, perMinute });
  if (phantom) showPhantom(phantom);
  if (night) nightTick(changed);
  renderLabel(label, confidence);
  renderNumbers();
}

function onDrip(t) {
  strip.drip(t);
  text('count', detector.counter.total.toLocaleString('en-US'));
  const { accent, ink } = colors();
  $('count').animate?.([{ color: accent }, { color: ink }], { duration: 450, easing: 'ease-out' });
}

function colors() {
  const css = getComputedStyle(document.documentElement);
  return { accent: css.getPropertyValue('--accent').trim(), ink: css.getPropertyValue('--ink').trim() };
}

let drawnAt = 0;
function draw(ms) {
  if (!drawing) return;
  requestAnimationFrame(draw);
  if (ms - drawnAt < DRAW_MS || detector?.now == null) return;
  drawnAt = ms;
  if (!night) strip.draw(detector.now);
}

function renderLabel(label, confidence) {
  const el = $('label');
  el.dataset.label = label ?? '';
  text('label', label ?? 'listening');
  text('sure', label ? `${Math.min(99, Math.round(confidence * 100))}% sure` : 'Getting used to the room');
}

function renderNumbers() {
  const total = detector?.counter.total ?? 0;
  text('count', total.toLocaleString('en-US'));
  $('numbers').dataset.live = String(rateIsLive || lastRate === null);
  text('rate', lastRate === null ? '–' : Math.round(lastRate));
  text('gallons', formatGallons(gallonsPerYear(lastRate, settings.dropMl)));
  const when = lastRate === null ? '' : rateIsLive ? ' at this speed' : ' at the last drip’s speed';
  text('gallons-note', `gallons a year${when}`);
}

function renderRateWarning() {
  const trained = model.training?.sample_rates ?? [];
  const now = listener.sampleRate;
  const mismatch = trained.length > 0 && !trained.includes(now);
  show('rate-warning', mismatch);
  if (mismatch) {
    const list = trained.map((r) => r.toLocaleString('en-US')).join(' and ');
    text('rate-warning', `The model learned from ${list} Hz recordings, but this phone records at ${now.toLocaleString('en-US')} Hz. Labels may be off.`);
  }
}

function showPhantom(event) {
  const since =
    event.heardFor < PHANTOM_LOOKBACK_MS
      ? 'since it started listening'
      : `in the ${formatDuration(PHANTOM_LOOKBACK_MS)} before it`;
  text(
    'phantom-text',
    `It has run for 10 seconds, and Drip heard no flush ${since}. If no tap is on, a toilet may be refilling on its own.`,
  );
  show('phantom', true);
}

function setPhantomAlert(on) {
  settings.phantomAlert = on;
  saveSettings();
  if (log) log.phantomAlert = on;
  $('phantom-toggle').checked = on;
  if (!on) show('phantom', false);
}

// ---------- 60-second check ----------

function startCheck() {
  check = new CountTest(detector.now);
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
  if (check.app !== null) return; // waiting for the hand count
  if (check.spoiled) {
    endCheck();
    text('check-message', 'Drip missed some sound during the count, so it stopped. Start again.');
    return;
  }
  const { phase, left } = check.at(detector.now);
  text('check-phase', phase === 'ready' ? 'Watch the faucet. Start counting in' : 'Count every drip.');
  text('check-left', left);
  if (phase === 'counting' && $('check-run').dataset.phase !== 'counting') navigator.vibrate?.(80);
  $('check-run').dataset.phase = phase;
  if (phase !== 'answer') return;
  check.lockIn(detector.counter);
  navigator.vibrate?.([80, 60, 80]);
  renderCheck('answer');
  $('hand').value = '';
  $('hand').focus();
}

function submitCheck(e) {
  e.preventDefault();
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
  if (detector) renderNumbers();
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

function startNight() {
  log = newLog();
  night = { savedAt: 0 };
  show('phantom', false);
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
  const live = Boolean(detector);
  show('tools', live || !$('summary').hidden);
  $('check-start').disabled = !live;
  $('night-start').disabled = !live;
}

// ---------- wire up ----------

$('start').addEventListener('click', start);
$('stop').addEventListener('click', stop);
$('resume').addEventListener('click', () => listener?.resume());
$('restart').addEventListener('click', () => {
  detector.counter.reset();
  lastRate = null;
  rateIsLive = false;
  renderNumbers();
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
$('night-select').addEventListener('change', (e) => renderNights(Number(e.target.value)));
$('summary-delete').addEventListener('click', deleteNight);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') listener?.resume();
});

init();
