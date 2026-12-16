import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_NAMES, FEATURE_NAMES } from '../web/js/features.js';
import { LiveDetector, FLUX_INDEX, percentOff } from '../web/js/live.js';

const SR = 48000;

// A model that always gives the same answer: zero weights, the bias decides.
function constantModel(label) {
  const classes = ['drip', 'quiet'];
  const n = FEATURE_NAMES.length;
  return {
    version: 1,
    feature_names: FEATURE_NAMES,
    classes,
    scaler: { mean: new Array(n).fill(0), scale: new Array(n).fill(1) },
    activation: 'relu',
    out_activation: 'softmax',
    layers: [{ W: Array.from({ length: n }, () => [0, 0]), b: classes.map((c) => (c === label ? 5 : 0)) }],
  };
}

// Frames of quiet room with a flux spike every `everyFrames` frames.
function feed(det, frames, everyFrames) {
  for (let k = 0; k < frames; k++) {
    const v = new Array(BASE_NAMES.length).fill(0.1);
    v[FLUX_INDEX] = everyFrames && k % everyFrames === 0 && k > 0 ? 50 : 1 + (k % 3) * 0.1;
    det.push(v);
  }
}

test('flux sits where features.js puts it', () => {
  assert.equal(BASE_NAMES[FLUX_INDEX], 'flux');
});

test('count-only mode counts every spike', () => {
  const det = new LiveDetector({ sampleRate: SR });
  assert.equal(det.countOnly, true);
  feed(det, 47 * 10, 47); // ~10 s, a spike about every second
  assert.ok(det.count >= 8 && det.count <= 10, `count ${det.count}`);
});

test('with a model, drips count only in seconds labeled drip', () => {
  const drip = new LiveDetector({ model: constantModel('drip'), sampleRate: SR });
  const quiet = new LiveDetector({ model: constantModel('quiet'), sampleRate: SR });
  feed(drip, 47 * 10, 47);
  feed(quiet, 47 * 10, 47);
  assert.ok(drip.count >= 6, `drip count ${drip.count}`); // first 2 s are held back
  assert.equal(quiet.count, 0);
  assert.ok(drip.rate() > 50 && drip.rate() < 70, `rate ${drip.rate()}`); // ~1 drip/s
});

test('percent off between app and hand counts', () => {
  assert.equal(percentOff(55, 50), 10);
  assert.equal(percentOff(10, 0), null);
});
