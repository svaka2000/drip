import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURE_NAMES } from '../web/js/features.js';
import { validateModel, predictProba, predict, selfCheck, loadModel } from '../web/js/model.js';

// A tiny model whose answer is easy to work out by hand:
// 2 inputs -> 2 hidden (relu) -> 3 classes (softmax), identity scaler.
const tiny = () => ({
  version: 1,
  feature_names: ['a', 'b'],
  classes: ['drip', 'quiet', 'running'],
  scaler: { mean: [0, 0], scale: [1, 1] },
  activation: 'relu',
  out_activation: 'softmax',
  layers: [
    { W: [[1, -1], [0, 1]], b: [0, 0] },
    { W: [[1, 0, 0], [0, 1, 0]], b: [0, 0, 0] },
  ],
});

const softmax = (z) => {
  const m = Math.max(...z);
  const e = z.map((v) => Math.exp(v - m));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / s);
};

test('forward pass: scale, relu hidden layer, softmax output', () => {
  // hidden = relu([2*1 + 3*0, 2*-1 + 3*1]) = [2, 1]; logits = [2, 1, 0]
  const p = predictProba(tiny(), [2, 3]);
  const want = softmax([2, 1, 0]);
  p.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-12));
});

test('scaler is applied before the first layer', () => {
  const m = tiny();
  m.scaler = { mean: [1, 1], scale: [0.5, 2] };
  // (2-1)/0.5 = 2, (7-1)/2 = 3 -> same as the input [2, 3] above
  const p = predictProba(m, [2, 7]);
  const want = softmax([2, 1, 0]);
  p.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-12));
});

test('two-class logistic output gives [1 - p, p] like sklearn', () => {
  const m = tiny();
  m.classes = ['drip', 'quiet'];
  m.out_activation = 'logistic';
  m.layers[1] = { W: [[1], [-1]], b: [0.5] };
  // hidden [2, 1] -> logit 2 - 1 + 0.5 = 1.5
  const p = predictProba(m, [2, 3]);
  const q = 1 / (1 + Math.exp(-1.5));
  assert.ok(Math.abs(p[0] - (1 - q)) < 1e-12);
  assert.ok(Math.abs(p[1] - q) < 1e-12);
});

test('predict returns the top label and its confidence', () => {
  const r = predict(tiny(), [2, 3]);
  assert.equal(r.label, 'drip');
  assert.ok(Math.abs(r.confidence - softmax([2, 1, 0])[0]) < 1e-12);
});

test('validateModel rejects a model trained on different features', () => {
  assert.throws(() => validateModel(tiny(), FEATURE_NAMES), /features/i);
  assert.doesNotThrow(() => validateModel(tiny(), ['a', 'b']));
});

test('validateModel rejects layers with the wrong shapes', () => {
  const m = tiny();
  m.layers[1].W = [[1, 0, 0]];
  assert.throws(() => validateModel(m, ['a', 'b']), /shape/i);
});

// The fixture is a real model exported by train/train.py from fake data.
// If this passes, JavaScript and scikit-learn give the same probabilities.
const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/model.fixture.json', import.meta.url), 'utf8'));

test('JS matches scikit-learn on the exported self-check inputs', () => {
  const m = fixture();
  validateModel(m, FEATURE_NAMES);
  const r = selfCheck(m);
  assert.ok(r.ok, `max difference ${r.maxDiff}`);
  assert.ok(r.maxDiff < 1e-9);
});

test('selfCheck catches a corrupted weight', () => {
  const m = fixture();
  m.layers[0].W[0][0] += 0.5;
  assert.equal(selfCheck(m).ok, false);
});

// ---------- loading ----------

async function loadWith(response) {
  const real = globalThis.fetch;
  globalThis.fetch = async () => response;
  try {
    return await loadModel('model.json', FEATURE_NAMES);
  } finally {
    globalThis.fetch = real;
  }
}

test('a missing model file is told apart from other failures', async () => {
  await assert.rejects(loadWith({ ok: false, status: 404 }), (e) => e.code === 'missing');
  await assert.rejects(loadWith({ ok: false, status: 503 }), (e) => e.code !== 'missing');
});

test('a good model file loads, and a corrupted one is refused', async () => {
  const good = await loadWith({ ok: true, json: async () => fixture() });
  assert.equal(good.version, 1);
  const bad = fixture();
  bad.layers[0].W[0][0] += 0.5;
  await assert.rejects(loadWith({ ok: true, json: async () => bad }), /self-check/);
});
