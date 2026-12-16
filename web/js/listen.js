// The live listener page: mic -> LiveDetector -> big label, drip count,
// drips per minute and gallons per year. Plus the 60-second test from the
// plan, whose results are saved on this phone for the video.

import { FEATURE_NAMES } from './features.js';
import { loadModel } from './model.js';
import { Recorder, MicError } from './recorder.js';
import { LiveDetector, percentOff } from './live.js';
import { DRIP_ML_DEFAULT, COUNTER_DEFAULTS, gallonsPerYear, mlPerDripFromCup } from './counter.js';

const ML_KEY = 'drip.mlPerDrip.v1';
const SENS_KEY = 'drip.sensitivity.v1';
const TRIALS_KEY = 'drip.trials.v1';
const TRIAL_SECONDS = 60;
const TEST_SOURCE = new URLSearchParams(location.search).get('source') === 'test';

const $ = (id) => document.getElementById(id);
const els = {
  start: $('mic-start'),
  modelNote: $('model-note'),
  label: $('label'),
  confidence: $('confidence'),
  count: $('count'),
  rate: $('rate'),
  gallons: $('gallons'),
  reset: $('reset'),
  trial: $('trial'),
  trialStatus: $('trial-status'),
  trialEntry: $('trial-entry'),
  handCount: $('hand-count'),
  trialSave: $('trial-save'),
  trials: $('trials'),
  ml: $('ml'),
  cupMl: $('cup-ml'),
  cupDrips: $('cup-drips'),
  cupApply: $('cup-apply'),
  sensitivity: $('sensitivity'),
  sensitivityValue: $('sensitivity-value'),
};

function read(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode: settings just won't stick */
  }
}

const state = {
  detector: null,
  model: null,
  mlPerDrip: read(ML_KEY, DRIP_ML_DEFAULT),
  sensitivity: read(SENS_KEY, COUNTER_DEFAULTS.sensitivity),
  trials: read(TRIALS_KEY, []),
  trial: null, // { endsAt, appCount }
  wakeLock: null,
};

// ---------- model ----------

async function tryLoadModel() {
  try {
    state.model = await loadModel('model.json', FEATURE_NAMES);
    els.modelNote.textContent = `Model loaded: ${state.model.classes.join(', ')}.`;
  } catch (err) {
    state.model = null;
    els.modelNote.textContent = `${err.message} Until then it runs in count-only mode: every sharp sound counts as a drip, so test it with only the faucet making noise.`;
  }
}

// ---------- rendering ----------

const fmt = (n, digits = 0) => n.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });

function renderStats() {
  const d = state.detector;
  const count = d ? d.count : 0;
  const rate = d ? d.rate() : 0;
  els.count.textContent = fmt(count);
  els.rate.textContent = fmt(rate, rate < 10 ? 1 : 0);
  els.gallons.textContent = fmt(gallonsPerYear(rate, state.mlPerDrip));
}

function renderLabel(result) {
  if (!result) return;
  els.label.textContent = result.sure ? result.label : 'not sure';
  els.label.dataset.label = result.sure ? result.label : '';
  els.confidence.textContent = state.detector.countOnly ? 'No model: counting every spike.' : `${Math.round(result.confidence * 100)}% sure`;
}

function renderTrials() {
  const rows = state.trials.map((t) => {
    const tr = document.createElement('tr');
    const off = percentOff(t.app, t.hand);
    tr.innerHTML = `<td>${new Date(t.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td><td class="mono">${t.app}</td><td class="mono">${t.hand}</td><td class="mono${off != null && off <= 10 ? ' ok' : ''}">${off == null ? '-' : `${fmt(off, 1)}%`}</td>`;
    return tr;
  });
  if (!rows.length) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="4" class="muted">No tests yet.</td>';
    rows.push(tr);
  }
  els.trials.tBodies[0].replaceChildren(...rows);
}

function renderSettings() {
  els.ml.value = state.mlPerDrip;
  els.sensitivity.value = state.sensitivity;
  els.sensitivityValue.textContent = String(state.sensitivity);
}

// ---------- listening ----------

async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      state.wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch {
    /* battery saver or unsupported: listening still works while the screen is on */
  }
}

function onFrame(values) {
  const d = state.detector;
  if (!d) return;
  const result = d.push(values);
  if (result) {
    renderLabel(result);
    renderStats();
    tickTrial();
  }
}

async function start() {
  els.start.disabled = true;
  els.start.textContent = 'Starting…';
  await tryLoadModel();
  const recorder = new Recorder({ onFrame });
  try {
    await recorder.start({ test: TEST_SOURCE });
  } catch (err) {
    els.start.disabled = false;
    els.start.textContent = 'Start listening';
    els.modelNote.textContent = err instanceof MicError ? err.message : `Couldn't start the microphone: ${err?.message ?? err}`;
    return;
  }
  state.detector = new LiveDetector({
    model: state.model,
    sampleRate: recorder.sampleRate,
    counterOpts: { sensitivity: state.sensitivity },
  });
  els.start.hidden = true;
  els.label.textContent = 'listening…';
  await keepAwake();
  renderStats();
}

// ---------- 60-second test ----------

function startTrial() {
  if (!state.detector) {
    els.trialStatus.textContent = 'Start listening first.';
    return;
  }
  state.detector.resetCount();
  state.trial = { endsAt: Date.now() + TRIAL_SECONDS * 1000, appCount: null };
  els.trial.disabled = true;
  els.trialEntry.hidden = true;
  els.trialStatus.textContent = `Counting for ${TRIAL_SECONDS} seconds. Count the drips by hand at the same time.`;
  renderStats();
}

function tickTrial() {
  const t = state.trial;
  if (!t || t.appCount != null) return;
  const left = Math.ceil((t.endsAt - Date.now()) / 1000);
  if (left > 0) {
    els.trialStatus.textContent = `${left} s left. Keep counting by hand.`;
    return;
  }
  t.appCount = state.detector.count;
  els.trial.disabled = false;
  els.trialStatus.textContent = `Done. The app counted ${t.appCount}. Type your count:`;
  els.trialEntry.hidden = false;
  els.handCount.value = '';
  els.handCount.focus();
}

function saveTrial() {
  const t = state.trial;
  const hand = Number(els.handCount.value);
  if (!t || t.appCount == null || !(hand > 0)) return;
  state.trials.unshift({ at: new Date().toISOString(), app: t.appCount, hand, mlPerDrip: state.mlPerDrip, sensitivity: state.sensitivity });
  write(TRIALS_KEY, state.trials);
  const off = percentOff(t.appCount, hand);
  els.trialStatus.textContent = `Saved: off by ${fmt(off, 1)}%.`;
  els.trialEntry.hidden = true;
  state.trial = null;
  renderTrials();
}

// ---------- wire up ----------

els.start.addEventListener('click', start);
els.reset.addEventListener('click', () => {
  state.detector?.resetCount();
  renderStats();
});
els.trial.addEventListener('click', startTrial);
els.trialSave.addEventListener('click', saveTrial);
els.ml.addEventListener('change', () => {
  const v = Number(els.ml.value);
  if (v > 0) {
    state.mlPerDrip = v;
    write(ML_KEY, v);
  }
  renderSettings();
  renderStats();
});
els.cupApply.addEventListener('click', () => {
  const v = mlPerDripFromCup(Number(els.cupMl.value), Number(els.cupDrips.value));
  if (v == null) return;
  state.mlPerDrip = Number(v.toFixed(3));
  write(ML_KEY, state.mlPerDrip);
  renderSettings();
  renderStats();
});
els.sensitivity.addEventListener('input', () => {
  state.sensitivity = Number(els.sensitivity.value);
  write(SENS_KEY, state.sensitivity);
  state.detector?.setSensitivity(state.sensitivity);
  renderSettings();
});
document.addEventListener('visibilitychange', () => {
  if (state.detector && document.visibilityState === 'visible') keepAwake();
});

renderSettings();
renderTrials();
renderStats();
