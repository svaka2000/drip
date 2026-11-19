import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  N_MFCC,
  BASE_NAMES,
  FEATURE_NAMES,
  spectralFlux,
  frameValues,
  aggregate,
  framesNeeded,
} from '../web/js/features.js';

test('feature names: mean and std of every base feature, plus two maxes', () => {
  assert.equal(BASE_NAMES.length, N_MFCC + 5);
  assert.equal(FEATURE_NAMES.length, BASE_NAMES.length * 2 + 2);
  assert.equal(FEATURE_NAMES[0], 'mfcc0_mean');
  assert.equal(FEATURE_NAMES.at(-1), 'flux_max');
  assert.equal(new Set(FEATURE_NAMES).size, FEATURE_NAMES.length);
});

test('spectralFlux sums only increases between frames', () => {
  assert.equal(spectralFlux([1, 5, 2], [3, 1, 2]), 4);
  assert.equal(spectralFlux([1, 2], null), 0);
  assert.equal(spectralFlux([1, 2], [1, 2, 3]), 0);
});

test('frameValues returns one value per base feature in a fixed order', () => {
  const mfcc = Array.from({ length: N_MFCC }, (_, i) => i);
  const vals = frameValues(
    { mfcc, rms: 0.5, zcr: 10, spectralCentroid: 40, spectralFlatness: 0.2, amplitudeSpectrum: [2, 2] },
    [1, 3],
  );
  assert.equal(vals.length, BASE_NAMES.length);
  assert.deepEqual(vals.slice(0, N_MFCC), mfcc);
  assert.deepEqual(vals.slice(N_MFCC), [0.5, 10, 40, 0.2, 1]);
});

test('frameValues pads missing MFCCs with NaN instead of shifting columns', () => {
  const vals = frameValues({ mfcc: [1, 2], rms: 0, zcr: 0, spectralCentroid: 0, spectralFlatness: 0 }, null);
  assert.equal(vals.length, BASE_NAMES.length);
  assert.ok(Number.isNaN(vals[2]));
  assert.equal(vals[N_MFCC], 0);
});

test('aggregate computes mean, population std and maxes', () => {
  const a = Array(BASE_NAMES.length).fill(1);
  const b = Array(BASE_NAMES.length).fill(3);
  const { vector, frames } = aggregate([a, b]);
  assert.equal(frames, 2);
  assert.equal(vector.length, FEATURE_NAMES.length);
  assert.equal(vector[0], 2); // mean
  assert.equal(vector[BASE_NAMES.length], 1); // std
  assert.equal(vector.at(-2), 3); // rms_max
  assert.equal(vector.at(-1), 3); // flux_max
});

test('aggregate skips NaN and Infinity, which Meyda returns for silent frames', () => {
  const a = Array(BASE_NAMES.length).fill(2);
  const b = Array(BASE_NAMES.length).fill(NaN);
  const c = Array(BASE_NAMES.length).fill(-Infinity);
  const { vector } = aggregate([a, b, c]);
  assert.ok(vector.every(Number.isFinite));
  assert.equal(vector[0], 2);
  assert.equal(vector[BASE_NAMES.length], 0);
});

test('aggregate of nothing usable is all zeros, never NaN', () => {
  const { vector, frames } = aggregate([]);
  assert.equal(frames, 0);
  assert.equal(vector.length, FEATURE_NAMES.length);
  assert.ok(vector.every((v) => v === 0));
});

test('framesNeeded rounds up so a clip is never short', () => {
  assert.equal(framesNeeded(48000, 2, 1024), 94);
  assert.equal(framesNeeded(44100, 2, 1024), 87);
});
