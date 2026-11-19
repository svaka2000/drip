import {
  LABELS,
  GOAL_PER_CLASS,
  MIN_ROOMS,
  STORAGE_KEY,
  cleanRoom,
  makeRow,
  countsByRoom,
  totals,
  progress,
  toCSV,
  parseStored,
} from './dataset.js';
import { CLIP_SECONDS, BUFFER_SIZE, FEATURE_NAMES } from './features.js';
import { Recorder, MicError } from './recorder.js';

const DESCRIPTIONS = {
  drip: 'A faucet barely open',
  running: 'A faucet on, or a toilet refilling',
  flush: 'A toilet flushing',
  quiet: 'Anything else: talking, TV, a fan, silence',
};
const ROOM_KEY = 'drip.room.v1';
const START_DELAY_MS = 700; // so the sound of your tap isn't in the clip
const BATCH_SIZE = 10;
const TEST_SOURCE = new URLSearchParams(location.search).get('source') === 'test';

const $ = (id) => document.getElementById(id);
const els = {
  micStart: $('mic-start'),
  micNote: $('mic-note'),
  meter: $('meter'),
  meterFill: $('meter-fill'),
  sampleRate: $('sample-rate'),
  room: $('room'),
  chips: $('room-chips'),
  labels: $('labels'),
  status: $('status'),
  stop: $('stop'),
  progressFill: $('progress-fill'),
  counts: $('counts'),
  goal: $('goal'),
  undo: $('undo'),
  download: $('download'),
  clear: $('clear'),
  modes: document.querySelectorAll('.segmented [data-mode]'),
};

const state = {
  rows: loadRows(),
  room: readStorage(ROOM_KEY) ?? '',
  mode: 'one',
  micOn: false,
  busy: false,
  activeLabel: null,
  stopRequested: false,
};

let level = 0;
const recorder = new Recorder({ onLevel: (rms) => (level = rms) });

// ---------- storage ----------

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function loadRows() {
  return parseStored(readStorage(STORAGE_KEY));
}

function saveRows() {
  if (!writeStorage(STORAGE_KEY, JSON.stringify(state.rows))) {
    setStatus("Could not save on this phone. Download the CSV now so you don't lose clips.");
  }
}

// ---------- rendering ----------

function setStatus(text) {
  els.status.textContent = text;
}

function setProgress(fraction) {
  els.progressFill.style.transform = `scaleX(${Math.max(0, Math.min(1, fraction))})`;
}

function currentRoom() {
  return cleanRoom(els.room.value);
}

function buildLabelButtons() {
  for (const label of LABELS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'label-button';
    b.dataset.label = label;
    b.innerHTML = `<span class="name">${label}</span><span class="desc">${DESCRIPTIONS[label]}</span><span class="count mono"></span>`;
    b.addEventListener('click', () => recordLabel(label));
    els.labels.append(b);
  }
}

function render() {
  const room = currentRoom();
  const byRoom = countsByRoom(state.rows);
  const t = totals(state.rows);
  const here = byRoom.get(room);

  for (const b of els.labels.querySelectorAll('.label-button')) {
    const l = b.dataset.label;
    b.querySelector('.count').textContent = `${here?.[l] ?? 0} here · ${t[l]} total`;
    b.disabled = !state.micOn || state.busy;
    b.dataset.active = String(state.activeLabel === l);
  }

  // Room chips: every room you've recorded in, newest first.
  const rooms = [...new Set(state.rows.map((r) => r.room).reverse())];
  els.chips.replaceChildren(
    ...rooms.map((r) => {
      const c = document.createElement('button');
      c.type = 'button';
      c.textContent = r;
      c.setAttribute('aria-pressed', String(r === room));
      c.disabled = state.busy;
      c.addEventListener('click', () => {
        els.room.value = r;
        onRoomChange();
      });
      return c;
    }),
  );

  // Counts table
  const p = progress(state.rows);
  const head = document.createElement('tr');
  head.innerHTML = `<th scope="col">Room</th>${LABELS.map((l) => `<th scope="col">${l}</th>`).join('')}`;
  els.counts.tHead.replaceChildren(head);

  const body = [...byRoom.entries()].map(([r, counts]) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = r;
    tr.append(th);
    for (const l of LABELS) {
      const td = document.createElement('td');
      td.className = 'mono';
      td.textContent = counts[l];
      tr.append(td);
    }
    return tr;
  });
  if (!body.length) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="${LABELS.length + 1}" class="muted">No clips yet.</td>`;
    body.push(tr);
  }
  els.counts.tBodies[0].replaceChildren(...body);

  const foot = document.createElement('tr');
  foot.innerHTML =
    `<td>Total</td>` +
    LABELS.map((l) => `<td class="mono${p.perClass[l].ok ? ' ok' : ''}">${t[l]}/${GOAL_PER_CLASS}</td>`).join('');
  els.counts.tFoot.replaceChildren(foot);

  const plural = (n, word) => `${n} more ${word}${n === 1 ? '' : 's'}`;
  const missing = LABELS.filter((l) => !p.perClass[l].ok).map((l) => {
    const c = p.perClass[l];
    const needs = [];
    if (c.count < GOAL_PER_CLASS) needs.push(plural(GOAL_PER_CLASS - c.count, 'clip'));
    if (c.rooms < MIN_ROOMS) needs.push(plural(MIN_ROOMS - c.rooms, 'room'));
    return `${l}: ${needs.join(', ')}`;
  });
  const goal = `Goal: ${GOAL_PER_CLASS} clips of each sound, from at least ${MIN_ROOMS} rooms.`;
  els.goal.textContent = p.done
    ? 'Ready for Phase 2. Download the CSV and move it to your laptop.'
    : state.rows.length
      ? `${goal} Still needed. ${missing.join('. ')}.`
      : goal;

  els.undo.disabled = state.busy || !state.rows.length;
  els.download.disabled = state.busy || !state.rows.length;
  els.clear.disabled = state.busy || !state.rows.length;
  els.room.disabled = state.busy;
  for (const m of els.modes) {
    m.setAttribute('aria-checked', String(m.dataset.mode === state.mode));
    m.disabled = state.busy;
  }
  els.stop.hidden = !(state.busy && state.mode === 'batch');
}

function drawMeter() {
  // rms -> rough loudness, scaled so a quiet room sits low and a tap fills it
  const db = 20 * Math.log10(level + 1e-8);
  const fill = Math.max(0, Math.min(1, (db + 70) / 60));
  els.meterFill.style.width = `${(fill * 100).toFixed(1)}%`;
  requestAnimationFrame(drawMeter);
}

// ---------- actions ----------

async function startMic() {
  els.micStart.disabled = true;
  setStatus('Asking for the microphone…');
  try {
    await recorder.start({ test: TEST_SOURCE });
  } catch (err) {
    els.micStart.disabled = false;
    setStatus(err instanceof MicError ? err.message : `Couldn't start the microphone: ${err?.message ?? err}`);
    return;
  }
  state.micOn = true;
  els.micStart.hidden = true;
  els.micNote.hidden = true;
  els.meter.hidden = false;
  els.sampleRate.textContent = `${recorder.sampleRate.toLocaleString()} Hz${TEST_SOURCE ? ' · test sound' : ''}`;
  requestAnimationFrame(drawMeter);
  setStatus('Pick a room, then tap a sound to record it.');
  render();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function keepAwake() {
  try {
    if ('wakeLock' in navigator) return await navigator.wakeLock.request('screen');
  } catch {
    /* battery saver, or not supported: recording still works */
  }
  return null;
}

async function recordLabel(label) {
  if (!state.micOn || state.busy) return;
  const room = currentRoom();
  const total = state.mode === 'batch' ? BATCH_SIZE : 1;
  state.busy = true;
  state.activeLabel = label;
  state.stopRequested = false;
  render();
  const lock = total > 1 ? await keepAwake() : null;

  let saved = 0;
  try {
    setStatus(`Get ready: ${label}…`);
    await sleep(START_DELAY_MS);
    for (let i = 0; i < total && !state.stopRequested; i++) {
      setStatus(total > 1 ? `Recording ${label}, clip ${i + 1} of ${total}` : `Recording ${label}…`);
      const result = await recorder.record(CLIP_SECONDS, setProgress);
      if (!result) break;
      state.rows.push(
        makeRow({
          label,
          room,
          sampleRate: recorder.sampleRate,
          bufferSize: BUFFER_SIZE,
          frames: result.frames,
          vector: result.vector,
        }),
      );
      saved += 1;
      saveRows();
      render();
    }
  } catch (err) {
    setStatus(err?.message ?? String(err));
  } finally {
    await lock?.release().catch(() => {});
    state.busy = false;
    state.activeLabel = null;
    setProgress(0);
    render();
  }
  if (saved) setStatus(`Saved ${saved} ${label} clip${saved === 1 ? '' : 's'} in ${room}.`);
}

function undo() {
  const last = state.rows.pop();
  if (!last) return;
  saveRows();
  render();
  setStatus(`Removed the last ${last.label} clip from ${last.room}.`);
}

function download() {
  const blob = new Blob([toCSV(state.rows)], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  a.href = url;
  a.download = `drip-clips-${stamp}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus(`Downloaded ${state.rows.length} clips.`);
}

function clearAll() {
  const n = state.rows.length;
  if (!n) return;
  if (!confirm(`Delete all ${n} clips from this phone? This can't be undone. Download the CSV first if you need it.`)) return;
  state.rows = [];
  saveRows();
  render();
  setStatus('Deleted all clips.');
}

function onRoomChange() {
  writeStorage(ROOM_KEY, els.room.value);
  render();
}

// ---------- wire up ----------

buildLabelButtons();
els.room.value = state.room;
els.micStart.addEventListener('click', startMic);
els.room.addEventListener('input', onRoomChange);
els.undo.addEventListener('click', undo);
els.download.addEventListener('click', download);
els.clear.addEventListener('click', clearAll);
els.stop.addEventListener('click', () => {
  state.stopRequested = true;
  recorder.cancel();
  setStatus('Stopping…');
});
for (const m of els.modes) {
  m.addEventListener('click', () => {
    state.mode = m.dataset.mode;
    render();
  });
}
document.querySelector('.footer p').textContent =
  `Audio never leaves this phone. Each clip is turned into ${FEATURE_NAMES.length} numbers, and only those are saved, on this phone.`;
render();
