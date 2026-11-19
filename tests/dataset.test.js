import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_NAMES } from '../web/js/features.js';
import {
  LABELS,
  GOAL_PER_CLASS,
  cleanRoom,
  makeRow,
  countsByRoom,
  totals,
  progress,
  toCSV,
  parseStored,
} from '../web/js/dataset.js';

const vec = () => FEATURE_NAMES.map((_, i) => i / 3);
const row = (label, room, i = 0) =>
  makeRow({ label, room, sampleRate: 48000, bufferSize: 1024, frames: 94, vector: vec(), now: new Date(Date.UTC(2026, 10, 19, 0, 0, i)) });

test('cleanRoom trims, collapses spaces and has a default', () => {
  assert.equal(cleanRoom('  upstairs   bath '), 'upstairs bath');
  assert.equal(cleanRoom('   '), 'room 1');
  assert.equal(cleanRoom(undefined), 'room 1');
});

test('makeRow rejects unknown labels and wrong-length vectors', () => {
  assert.throws(() => makeRow({ label: 'splash', room: 'a', vector: vec() }));
  assert.throws(() => makeRow({ label: 'drip', room: 'a', vector: [1, 2] }));
});

test('makeRow keeps metadata and gives each row an id', () => {
  const r = row('drip', ' kitchen ');
  assert.equal(r.room, 'kitchen');
  assert.equal(r.sampleRate, 48000);
  assert.ok(r.id);
  assert.equal(r.recordedAt, '2026-11-19T00:00:00.000Z');
});

test('counts by room and totals', () => {
  const rows = [row('drip', 'a'), row('drip', 'a'), row('quiet', 'b')];
  const byRoom = countsByRoom(rows);
  assert.equal(byRoom.get('a').drip, 2);
  assert.equal(byRoom.get('b').quiet, 1);
  assert.equal(byRoom.get('b').drip, 0);
  assert.deepEqual(totals(rows), { drip: 2, running: 0, flush: 0, quiet: 1 });
});

test('progress is done only with the goal per class AND each class in 2+ rooms', () => {
  const many = (label, room, n) => Array.from({ length: n }, (_, i) => row(label, room, i));
  const oneRoom = LABELS.flatMap((l) => many(l, 'a', GOAL_PER_CLASS));
  assert.equal(progress(oneRoom).done, false);
  const twoRooms = LABELS.flatMap((l) => [...many(l, 'a', GOAL_PER_CLASS - 5), ...many(l, 'b', 5)]);
  const p = progress(twoRooms);
  assert.equal(p.done, true);
  assert.equal(p.perClass.drip.rooms, 2);
});

test('CSV has a header, one line per row, and quotes awkward room names', () => {
  const csv = toCSV([row('drip', 'mom\'s "big" bath, upstairs')]);
  const [header, line] = csv.trim().split('\n');
  const cols = header.split(',');
  assert.deepEqual(cols.slice(0, 7), ['id', 'recorded_at', 'label', 'room', 'sample_rate', 'buffer_size', 'frames']);
  assert.deepEqual(cols.slice(7), FEATURE_NAMES);
  assert.ok(line.includes('"mom\'s ""big"" bath, upstairs"'));
});

test('parseStored survives junk and drops malformed rows', () => {
  assert.deepEqual(parseStored(null), []);
  assert.deepEqual(parseStored('not json'), []);
  const good = row('flush', 'a');
  const out = parseStored(JSON.stringify([good, { label: 'drip' }, 5]));
  assert.equal(out.length, 1);
  assert.equal(out[0].id, good.id);
});
