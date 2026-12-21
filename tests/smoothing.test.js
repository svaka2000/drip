import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LabelSmoother } from '../web/js/smoothing.js';

const CLASSES = ['drip', 'flush', 'quiet', 'running'];
// "drip 0.9" -> probabilities with the rest shared out evenly
const probs = (label, p = 0.97) => CLASSES.map((c) => (c === label ? p : (1 - p) / 3));
const run = (s, labels) => labels.map((l) => s.push(Array.isArray(l) ? probs(...l) : probs(l)).label);

test('says nothing until two answers agree', () => {
  const s = new LabelSmoother(CLASSES);
  assert.deepEqual(run(s, ['quiet', 'quiet']), [null, 'quiet']);
});

test('one odd second does not change the label', () => {
  const s = new LabelSmoother(CLASSES);
  const out = run(s, ['quiet', 'quiet', 'quiet', 'running', 'quiet', 'quiet', 'flush', 'quiet']);
  assert.ok(out.slice(1).every((l) => l === 'quiet'), out.join(' '));
});

test('a real change shows within 3 seconds', () => {
  const s = new LabelSmoother(CLASSES);
  run(s, ['quiet', 'quiet', 'quiet', 'quiet', 'quiet']);
  const out = run(s, ['running', 'running', 'running']);
  assert.equal(out.at(-1), 'running');
});

test('an answer that keeps flipping holds still', () => {
  const s = new LabelSmoother(CLASSES);
  run(s, ['drip', 'drip', 'drip']);
  const flips = run(s, Array.from({ length: 20 }, (_, i) => (i % 2 ? 'drip' : 'running')));
  const changes = flips.filter((l, i) => i && l !== flips[i - 1]).length;
  assert.equal(changes, 0, flips.join(' '));
});

// Slow drips leave whole windows with no drip in them.
test('drip is held through the gaps between slow drips', () => {
  const s = new LabelSmoother(CLASSES);
  run(s, ['drip', 'drip', 'drip']);
  const out = run(s, ['quiet', 'quiet', 'drip', 'drip', 'quiet', 'quiet', 'drip', 'drip', 'quiet', 'quiet']);
  assert.ok(out.every((l) => l === 'drip'), out.join(' '));
});

test('drip lets go within 5 seconds once it really stops', () => {
  const s = new LabelSmoother(CLASSES);
  run(s, Array(20).fill('drip'));
  assert.equal(run(s, Array(5).fill('quiet')).at(-1), 'quiet');
});

test('confidence is the smoothed chance of the label shown', () => {
  const s = new LabelSmoother(CLASSES);
  let r;
  for (let i = 0; i < 12; i++) r = s.push(probs('drip', 0.9));
  assert.ok(Math.abs(r.confidence - 0.9) < 0.01);
  const shaken = s.push(probs('quiet', 0.9));
  assert.equal(shaken.label, 'drip');
  assert.ok(shaken.confidence < 0.9);
});

test('a model that never learned drip still works', () => {
  const s = new LabelSmoother(['quiet', 'running']);
  s.push([0.9, 0.1]);
  assert.equal(s.push([0.9, 0.1]).label, 'quiet');
});

test('reset forgets the past', () => {
  const s = new LabelSmoother(CLASSES);
  run(s, ['drip', 'drip', 'drip']);
  s.reset();
  assert.equal(s.push(probs('quiet')).label, null);
});
