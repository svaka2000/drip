// FAKE clips made from made-up sounds, for testing the detector page only.
// They go through the same code as real recordings, so a model trained on them
// can tell the made-up sounds in web/js/test-sounds.js apart. It says nothing
// about real water. Real clips come from the recorder.
//
// Usage: npm run fake-model   (writes web/FAKE-model.json, which git ignores)

import { writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { BUFFER_SIZE, aggregate, framesNeeded } from '../web/js/features.js';
import { makeRow, toCSV } from '../web/js/dataset.js';
import { rng, drips, quiet, fan, talking, running, flush } from '../web/js/test-sounds.js';
import { featureFrames, loadMeyda } from './offline.js';

const out = process.argv[2] ?? 'train/out/FAKE-sound-clips.csv';
if (!basename(out).startsWith('FAKE-')) {
  console.error('Fake clips must go in a file whose name starts with FAKE-, so they never mix with real ones.');
  process.exit(1);
}

const CLIPS = 24; // per sound, per room
const Meyda = loadMeyda();
const rand = rng(77);
const between = (a, b) => a + rand() * (b - a);
const pick = (list) => list[Math.floor(rand() * list.length)];

const make = {
  // rows are cut from a longer sound, so a clip can start anywhere in a drip
  drip: (o) => drips({ ...o, perMinute: pick([30, 45, 60, 90, 120, 160]), amp: between(0.06, 0.3), background: quiet({ ...o, amp: between(0.002, 0.012) }) }).samples,
  running: (o) => running({ ...o, amp: between(0.03, 0.12) }),
  flush: (o) => flush({ ...o, amp: between(0.25, 0.45) }),
  quiet: (o) => pick([quiet, quiet, fan, talking])({ ...o, ...(rand() < 0.5 ? {} : { amp: between(0.002, 0.012) }) }),
};

const rows = [];
let seed = 100;
for (const [room, sampleRate] of [['FAKE kitchen', 48000], ['FAKE bath', 48000], ['FAKE hall', 44100]]) {
  const n = framesNeeded(sampleRate);
  const seconds = (n * BUFFER_SIZE * 4) / sampleRate;
  for (const [label, sound] of Object.entries(make)) {
    for (let i = 0; i < CLIPS; i += 4) {
      const frames = featureFrames(sound({ seconds: seconds + 0.1, sampleRate, seed: (seed += 1) }), sampleRate, Meyda);
      for (let k = 0; k < 4; k++) {
        const { vector, frames: count } = aggregate(frames.slice(k * n, (k + 1) * n));
        rows.push(makeRow({ label, room, sampleRate, bufferSize: BUFFER_SIZE, frames: count, vector }));
      }
    }
  }
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, toCSV(rows));
console.log(`Wrote ${rows.length} FAKE clips to ${out}`);
