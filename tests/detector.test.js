import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Detector } from '../web/js/detector.js';
import { FEATURE_NAMES, aggregate, framesNeeded } from '../web/js/features.js';
import { renderScene, quiet } from '../web/js/test-sounds.js';
import { featureFrames, loadMeyda } from '../train/offline.js';

const Meyda = loadMeyda();
const SR = 48000;
const CLASSES = ['drip', 'flush', 'quiet', 'running'];

// A stand-in for the trained model: tells the made-up sounds apart by loudness and spikiness.
const at = (v, name) => v[FEATURE_NAMES.indexOf(name)];
function classify(v) {
  const label = at(v, 'flux_max') > 5 * at(v, 'flux_mean') ? 'drip' : at(v, 'rms_mean') > 0.01 ? 'running' : 'quiet';
  return CLASSES.map((c) => (c === label ? 0.97 : 0.01));
}

function listen(samples, opts = {}) {
  const ticks = [];
  const drips = [];
  const vectors = [];
  const d = new Detector({
    Meyda,
    sampleRate: SR,
    classes: CLASSES,
    classify: (v) => (vectors.push(v), classify(v)),
    onTick: (x) => ticks.push(x),
    onDrip: (t) => drips.push(t),
    ...opts,
  });
  const rows = featureFrames(samples, SR, Meyda);
  rows.forEach((row, i) => {
    d.pushAudio(samples.subarray(i * 1024, (i + 1) * 1024), ((i + 1) * 1024) / SR);
    d.pushFeatures(row);
  });
  return { d, ticks, drips, vectors, rows };
}

test('the model sees exactly what the recorder would have saved for the last 2 seconds', () => {
  const samples = renderScene('drip60:5', SR);
  const { vectors, rows } = listen(samples);
  const n = framesNeeded(SR);
  assert.deepEqual(vectors[0], aggregate(rows.slice(0, n)).vector);
  const step = Math.round(SR / 1024);
  assert.deepEqual(vectors[1], aggregate(rows.slice(step, n + step)).vector);
});

test('answers about once a second, after the first 2 seconds', () => {
  const { ticks } = listen(quiet({ seconds: 12, sampleRate: SR }));
  assert.ok(ticks[0].t > 1.9 && ticks[0].t < 2.2, `first answer at ${ticks[0].t}`);
  assert.equal(ticks.length, 10);
  assert.ok(Math.abs(ticks[5].t - ticks[4].t - 1) < 0.05);
});

test('quiet, then a drip, then running water: right labels, right count', () => {
  const { d, ticks, drips } = listen(renderScene('quiet:8,drip60:40,running:10', SR));
  const labels = ticks.map((t) => t.label).filter((l, i, a) => l && l !== a[i - 1]);
  assert.deepEqual(labels, ['quiet', 'drip', 'running']);
  assert.ok(Math.abs(d.counter.total - 40) <= 4, `counted ${d.counter.total}, expected about 40`);
  assert.equal(drips.length, d.counter.total);
  const during = ticks.filter((t) => t.t > 30 && t.t < 45);
  assert.ok(during.every((t) => Math.abs(t.perMinute - 60) < 6), during.map((t) => t.perMinute).join(' '));
});

test('running water never adds drips', () => {
  assert.equal(listen(renderScene('running:20', SR)).d.counter.total, 0);
});

test('a break in the sound is reported and the old window is thrown away', () => {
  const gaps = [];
  const samples = quiet({ seconds: 6, sampleRate: SR });
  const rows = featureFrames(samples, SR, Meyda);
  const ticks = [];
  const d = new Detector({ Meyda, sampleRate: SR, classes: CLASSES, classify, onTick: (x) => ticks.push(x), onGap: (g) => gaps.push(g) });
  const feed = (offset) =>
    rows.slice(0, 140).forEach((row, i) => {
      d.pushAudio(samples.subarray(i * 1024, (i + 1) * 1024), offset + ((i + 1) * 1024) / SR);
      d.pushFeatures(row);
    });
  feed(0);
  const before = ticks.length;
  feed(100);
  assert.equal(gaps.length, 1);
  assert.ok(Math.abs(gaps[0].seconds - (100 - (140 * 1024) / SR)) < 0.1);
  // the next answer waits for 2 fresh seconds
  assert.ok(ticks[before].t > 101.9, `answered at ${ticks[before].t}`);
});

test('a late callback is not a break', () => {
  const gaps = [];
  const samples = quiet({ seconds: 4, sampleRate: SR });
  const d = new Detector({ Meyda, sampleRate: SR, classes: CLASSES, classify, onGap: (g) => gaps.push(g) });
  for (let i = 0; i < 180; i++) {
    const late = i % 9 === 0 ? 0.15 : 0.02;
    d.pushAudio(samples.subarray(i * 1024, (i + 1) * 1024), ((i + 1) * 1024) / SR + late);
  }
  assert.equal(gaps.length, 0);
});

test('reset starts the count again', () => {
  const { d } = listen(renderScene('drip60:15', SR));
  assert.ok(d.counter.total > 5);
  d.counter.reset();
  assert.equal(d.counter.total, 0);
});
