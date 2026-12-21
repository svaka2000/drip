// Shared by the drip-counting tests. The speeds are split across files so
// `node --test` runs them at the same time.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FluxTracker, OnsetDetector } from '../../web/js/drips.js';
import { drips, quiet, fan } from '../../web/js/test-sounds.js';
import { loadMeyda } from '../../train/offline.js';

const Meyda = loadMeyda();

// Samples -> onset times, fed in 1,024-sample blocks like the phone does.
export function findOnsets(samples, sampleRate = 48000) {
  const tracker = new FluxTracker(Meyda, sampleRate);
  const detector = new OnsetDetector();
  const onsets = [];
  for (let i = 0; i + 1024 <= samples.length; i += 1024) {
    for (const frame of tracker.push(samples.subarray(i, i + 1024))) {
      const hit = detector.push(frame);
      if (hit !== null) onsets.push(hit);
    }
  }
  return onsets;
}

export function within(got, want, pct) {
  assert.ok(Math.abs(got - want) <= want * (pct / 100), `counted ${got}, expected ${want} (within ${pct}%)`);
}

const BACKGROUNDS = {
  'a quiet room': (o) => quiet({ ...o, amp: 0.004 }),
  'loud hiss': (o) => quiet({ ...o, amp: 0.04 }),
  'a bathroom fan': (o) => fan({ ...o, amp: 0.05 }),
};

export function countingTests(perMinute) {
  for (const [name, make] of Object.entries(BACKGROUNDS)) {
    test(`counts ${perMinute} drips a minute within 10% over ${name}`, () => {
      for (const seed of [1, 2, 3]) {
        const background = make({ seconds: 60, seed });
        const { samples, times } = drips({ perMinute, seconds: 60, background, seed });
        within(findOnsets(samples).length, times.length, 10);
      }
    });
  }

  // One faucet makes nearly the same note every time, so that note must not
  // get treated as background.
  test(`counts ${perMinute} drips a minute within 10% when every drip has the same pitch`, () => {
    const background = quiet({ seconds: 60, amp: 0.02, seed: 8 });
    const { samples, times } = drips({ perMinute, seconds: 60, background, pitch: 1500, seed: 8 });
    within(findOnsets(samples).length, times.length, 10);
  });

  test(`counts ${perMinute} drips a minute within 10% in an echoey tiled room`, () => {
    const background = quiet({ seconds: 60, amp: 0.004, seed: 11 });
    const { samples, times } = drips({ perMinute, seconds: 60, background, echo: 1, seed: 11 });
    within(findOnsets(samples).length, times.length, 10);
  });
}
