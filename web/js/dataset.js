// The training set: one row per recorded clip. Pure functions only, so they
// can be tested in Node and reused in the browser.

import { FEATURE_NAMES } from './features.js';

export const LABELS = ['drip', 'running', 'flush', 'quiet'];
export const GOAL_PER_CLASS = 40;
export const MIN_ROOMS = 2;
export const STORAGE_KEY = 'drip.dataset.v1';

export function cleanRoom(room) {
  const r = String(room ?? '').trim().replace(/\s+/g, ' ');
  return r || 'room 1';
}

function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function makeRow({ label, room, sampleRate, bufferSize, frames, vector, now = new Date(), id = newId() }) {
  if (!LABELS.includes(label)) throw new Error(`Unknown label: ${label}`);
  if (!Array.isArray(vector) || vector.length !== FEATURE_NAMES.length) {
    throw new Error(`Expected ${FEATURE_NAMES.length} features, got ${vector?.length}`);
  }
  return { id, recordedAt: now.toISOString(), label, room: cleanRoom(room), sampleRate, bufferSize, frames, vector };
}

const emptyCounts = () => Object.fromEntries(LABELS.map((l) => [l, 0]));

export function countsByRoom(rows) {
  const byRoom = new Map();
  for (const r of rows) {
    if (!byRoom.has(r.room)) byRoom.set(r.room, emptyCounts());
    byRoom.get(r.room)[r.label] += 1;
  }
  return byRoom;
}

export function totals(rows) {
  const t = emptyCounts();
  for (const r of rows) t[r.label] += 1;
  return t;
}

// Phase 1 is done when every class has GOAL_PER_CLASS clips and shows up in
// at least MIN_ROOMS rooms, so Phase 2 can test on a room it never trained on.
export function progress(rows) {
  const t = totals(rows);
  const byRoom = countsByRoom(rows);
  const perClass = {};
  for (const l of LABELS) {
    let rooms = 0;
    for (const counts of byRoom.values()) if (counts[l] > 0) rooms += 1;
    perClass[l] = { count: t[l], rooms, ok: t[l] >= GOAL_PER_CLASS && rooms >= MIN_ROOMS };
  }
  return { perClass, done: LABELS.every((l) => perClass[l].ok) };
}

function csvCell(v) {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function num(v) {
  return Number.isFinite(v) ? String(Number(v.toPrecision(7))) : '0';
}

export function toCSV(rows) {
  const header = ['id', 'recorded_at', 'label', 'room', 'sample_rate', 'buffer_size', 'frames', ...FEATURE_NAMES];
  const lines = rows.map((r) =>
    [r.id, r.recordedAt, r.label, r.room, r.sampleRate, r.bufferSize, r.frames]
      .map(csvCell)
      .concat(r.vector.map(num))
      .join(','),
  );
  return [header.join(','), ...lines].join('\n') + '\n';
}

export function parseStored(json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return data.filter(
    (r) =>
      r &&
      typeof r === 'object' &&
      typeof r.id === 'string' &&
      LABELS.includes(r.label) &&
      Array.isArray(r.vector) &&
      r.vector.length === FEATURE_NAMES.length,
  );
}
