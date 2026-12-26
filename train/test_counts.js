// Checks the drip counter against real recordings with known counts.
// Usage: npm run test:counts   (needs sounds/, from train/get_sounds.py)

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Rhythm } from '../web/js/rhythm.js';
import { loadMeyda } from './meyda.js';

const ROOT = new URL('..', import.meta.url).pathname;
const Meyda = loadMeyda();
const counts = JSON.parse(readFileSync(`${ROOT}data/drip-counts.json`, 'utf8'));

function load(path, sampleRate) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length));
}

const results = {};
for (const [set, split] of [['tuning', 'dev'], ['sealed', 'eval']]) {
  for (const sampleRate of [48000, 44100]) {
    let [off, truth, got, close] = [0, 0, 0, 0];
    const all = Object.entries(counts[set]);
    for (const [id, want] of all) {
      const r = new Rhythm(Meyda, sampleRate);
      r.push(load(`${ROOT}sounds/${split}/${id}.wav`, sampleRate).slice(0, 10 * sampleRate), 0);
      const { times, beat, steady } = r.find(0);
      if (process.argv.includes('-v') || times.length !== want) {
        console.log(`  ${id.padEnd(7)} true ${want}, counted ${times.length}  (beat ${beat?.toFixed(2)} s, match ${steady.toFixed(2)})`);
      }
      off += Math.abs(times.length - want) / want;
      truth += want;
      got += times.length;
      close += Math.abs(times.length - want) <= Math.max(1, want * 0.1);
    }
    if (sampleRate === 48000) results[set] = { recordings: all.length, true: truth, counted: got, average_error: off / all.length };
    console.log(`${set} at ${sampleRate} Hz: ${got} of ${truth} drips, average error ${((off / all.length) * 100).toFixed(1)}%, ${close} of ${all.length} within 1 drip or 10%`);
  }
}

mkdirSync(`${ROOT}train/out`, { recursive: true });
writeFileSync(`${ROOT}train/out/count-results.json`, JSON.stringify(results, null, 1));
