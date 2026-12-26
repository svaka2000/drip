// Makes web/data/duel.json, the numbers behind "Count it yourself" on the
// front page: the picture of one real recording, every sudden sound in it, and
// the drips. Nothing in the file is typed in by hand.
//
// Usage: node train/make_duel.js   (needs ffmpeg, the git tag first-version,
//                                   and sounds/, from train/get_sounds.py)

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Rhythm } from '../web/js/rhythm.js';
import { loadMeyda } from './meyda.js';

const ROOT = new URL('..', import.meta.url).pathname;
const RATE = 48000; // what most phones record at
const SECONDS = 10;
const BARS = 1200;
const QUIETEST_DB = -48; // drawn as nothing; the loudest moment is 0 dB
const SAME_DRIP_S = 0.15; // a tick and a hit this close are one drip
const ID = '34267';

const Meyda = loadMeyda();
const counts = JSON.parse(readFileSync(`${ROOT}data/drip-counts.json`, 'utf8')).sealed;

function load(path, filter = []) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path, ...filter, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${path}: ${r.stderr}`);
  const all = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length));
  return all.slice(0, SECONDS * RATE);
}

// The first version's own code, as it was, straight from git.
async function firstVersion() {
  const dir = mkdtempSync(join(tmpdir(), 'drip-first-'));
  try {
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    for (const file of ['drips.js', 'features.js']) {
      writeFileSync(join(dir, file), execFileSync('git', ['show', `first-version:web/js/${file}`], { cwd: ROOT }));
    }
    return await import(pathToFileURL(join(dir, 'drips.js')).href);
  } finally {
    rmSync(dir, { recursive: true });
  }
}
const { FluxTracker, OnsetDetector } = await firstVersion();

// It called every sudden sound that faded away a drip.
function suddenSounds(samples) {
  const tracker = new FluxTracker(Meyda, RATE);
  const finder = new OnsetDetector();
  const times = [];
  for (let i = 0; i + 1024 <= samples.length; i += 1024) {
    for (const frame of tracker.push(samples.subarray(i, i + 1024))) {
      const at = finder.push(frame);
      if (at !== null) times.push(at);
    }
  }
  return times;
}

function findDrips(samples) {
  const r = new Rhythm(Meyda, RATE);
  r.push(samples, 0);
  return r.find(0).times;
}

// How loud each slice is, on the scale ears use (decibels), 0 to 100. The hum
// below 500 Hz is left out, because it hides the splashes.
function draw(samples) {
  const size = samples.length / BARS;
  const peaks = Array.from({ length: BARS }, (_, i) => {
    let most = 1e-6;
    for (let k = Math.round(i * size); k < Math.round((i + 1) * size); k++) most = Math.max(most, Math.abs(samples[k]));
    return most;
  });
  const loudest = Math.max(...peaks);
  return peaks.map((p) => Math.round(100 * Math.max(0, 1 - (20 * Math.log10(p / loudest)) / QUIETEST_DB)));
}

const total = { recordings: 0, really: 0, first: 0, drip: 0 };
for (const [id, really] of Object.entries(counts)) {
  const x = load(`${ROOT}sounds/eval/${id}.wav`);
  total.recordings += 1;
  total.really += really;
  total.first += suddenSounds(x).length;
  total.drip += findDrips(x).length;
}

const file = `${ROOT}web/samples/saucer-drip.wav`;
const samples = load(file);
const peaks = draw(load(file, ['-af', 'highpass=f=500,highpass=f=500']));
const drips = findDrips(samples);
const sounds = suddenSounds(samples);

// Each drip starts with a tick, then the main hit: its loudest moment.
const usual = [...peaks].sort((a, b) => a - b)[BARS >> 1];
const time = (bar) => ((bar + 0.5) * SECONDS) / BARS;
const parts = drips.map((t) => {
  const near = peaks.map((_, i) => i).filter((i) => Math.abs(time(i) - t) < 0.1);
  const hit = near.reduce((a, b) => (peaks[b] > peaks[a] ? b : a));
  const tick = near.find((i) => peaks[i] > usual + 20);
  return { tick: time(tick), hit: time(hit) };
});

const round = (t) => Math.round(t * 1000) / 1000;
const duel = {
  about: 'Made by train/make_duel.js from the first 10 seconds of web/samples/saucer-drip.wav. Times are in seconds.',
  recording: { file: 'samples/saucer-drip.wav', freesound: Number(ID), by: 'Dalibor' },
  seconds: SECONDS,
  really: counts[ID],
  drips: drips.map(round),
  parts: parts.map((p) => ({ tick: round(p.tick), hit: round(p.hit) })),
  sounds: sounds.map((t) => ({ t: round(t), splash: !drips.some((d) => Math.abs(d - t) < SAME_DRIP_S) })),
  total,
  peaks,
};
mkdirSync(`${ROOT}web/data`, { recursive: true });
writeFileSync(`${ROOT}web/data/duel.json`, `${JSON.stringify(duel)}\n`);
console.log({ ...duel, peaks: `${peaks.length} bars` });
