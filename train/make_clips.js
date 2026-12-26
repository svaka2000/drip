// Turns the downloaded recordings into training and test clips.
//
// Every clip goes through the phone's own code (web/js/features.js and Meyda),
// so the model trains on the same numbers it will see live. Each recording is
// also replayed the way a phone might hear it: nearer or farther, in an echoey
// bathroom, over a fan, through a cheap microphone.
//
//   sounds-train.csv       dev recordings, several versions of each
//   sounds-test.csv        eval recordings, as recorded
//   sounds-test-phone.csv  the same eval recordings, replayed as a phone might hear them
//
// Usage: node train/make_clips.js [output folder]   (default train/out)

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { cpus } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { BUFFER_SIZE, FEATURE_NAMES, aggregate, framesNeeded } from '../web/js/features.js';
import { featureFrames, loadMeyda } from './offline.js';

const ROOT = new URL('..', import.meta.url).pathname;
const COPIES = 4; // versions of each training clip
const WINDOWS = { drip: 6, running: 3, flush: 3, quiet: 2 }; // most clips taken from one recording
const ROOM_TONE = 500; // made-up near-silence, because real silence is what a phone hears most

// ---------- small audio helpers ----------

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const db = (x) => 10 ** (x / 20);
const rmsOf = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length) || 1e-9;
const peakOf = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1e-9;
const scaled = (x, g) => x.map((v) => v * g);

function decode(path, sampleRate) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', '-'], {
    maxBuffer: 1 << 28,
  });
  if (r.status !== 0) throw new Error(`${path}: ${r.stderr}`);
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length - (r.stdout.length % 4)));
}

// Soft hiss with more low sound than high, like an empty room. `tilt` 0 = white, 1 = deep.
function roomTone(n, level, rand, tilt = rand()) {
  const out = new Float32Array(n);
  let low = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    low = 0.97 * low + 0.03 * w;
    out[i] = (1 - tilt) * w * 0.4 + tilt * low * 4;
  }
  return scaled(out, db(level) / rmsOf(out));
}

// Scattered, fading echoes, like tile.
function echo(x, sampleRate, rand) {
  const seconds = 0.15 + rand() * 0.75;
  const wet = 0.1 + rand() * 0.5;
  const out = Float32Array.from(x);
  const taps = Math.round(seconds * 500);
  for (let k = 0; k < taps; k++) {
    const t = 0.004 + rand() * seconds;
    const d = Math.round(t * sampleRate);
    const g = wet * (rand() < 0.5 ? -1 : 1) * 10 ** ((-3 * t) / seconds) * 0.5;
    for (let i = d; i < x.length; i++) out[i] += g * x[i - d];
  }
  return out;
}

// A phone mic: weak lows, weak highs, one bump somewhere in between.
function micColor(x, sampleRate, rand) {
  const out = new Float32Array(x.length);
  const hp = Math.exp((-2 * Math.PI * (40 + rand() * 220)) / sampleRate);
  const lp = 1 - Math.exp((-2 * Math.PI * (7000 + rand() * 13000)) / sampleRate);
  const f = 300 * 20 ** rand();
  const A = db((rand() * 12 - 6) / 2);
  const w = (2 * Math.PI * f) / sampleRate;
  const alpha = Math.sin(w) / 2;
  const [b0, b1, b2, a0, a1, a2] = [1 + alpha * A, -2 * Math.cos(w), 1 - alpha * A, 1 + alpha / A, -2 * Math.cos(w), 1 - alpha / A];
  let [px, py, ly, x1, x2, y1, y2] = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    py = hp * (py + x[i] - px);
    px = x[i];
    ly += lp * (py - ly);
    const y = (b0 * ly + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    [x2, x1, y2, y1] = [x1, ly, y1, y];
    out[i] = y;
  }
  return out;
}

// ---------- choosing 2-second pieces ----------

// Loudness and sharpness of each 1,024-sample block, to find where the sound is.
function blocks(x) {
  const out = [];
  let prev = 0;
  for (let i = 0; i + BUFFER_SIZE <= x.length; i += BUFFER_SIZE) {
    const r = rmsOf(x.subarray(i, i + BUFFER_SIZE));
    out.push({ rms: r, jump: Math.max(0, r - prev) });
    prev = r;
  }
  return out;
}

// Start blocks of up to `most` pieces that really contain the labeled sound. A
// "drip" piece must have a drip in it: recordings of slow drips have gaps.
function pieces(x, sound, n, most, rand) {
  const b = blocks(x);
  if (b.length <= n) return [0];
  const top = Math.max(...b.map((v) => v.rms));
  const topJump = Math.max(...b.map((v) => v.jump));
  const good = [];
  for (let s = 0; s + n <= b.length; s += Math.round(n / 4)) {
    const w = b.slice(s, s + n);
    const mean = Math.sqrt(w.reduce((t, v) => t + v.rms ** 2, 0) / n);
    if (sound === 'drip' && Math.max(...w.map((v) => v.jump)) < topJump * 0.15) continue;
    if ((sound === 'running' || sound === 'flush') && mean < top * 0.1) continue;
    if (sound === 'quiet' && Math.max(...w.map((v) => v.rms)) < top * 0.03 && rand() < 0.8) continue;
    good.push(s);
  }
  if (!good.length) return [0];
  const chosen = [];
  while (good.length && chosen.length < most) {
    const s = good.splice(Math.floor(rand() * good.length), 1)[0];
    if (chosen.every((c) => Math.abs(c - s) >= n / 2)) chosen.push(s);
  }
  return chosen;
}

// Recordings shorter than a clip sit somewhere in a quiet room. Single drips and
// knocks are also repeated, since that's how they happen.
function fill(x, length, rand, repeat) {
  if (x.length >= length) return x.slice(0, length);
  const out = new Float32Array(length);
  const room = length - x.length;
  let at = Math.floor(rand() * Math.min(room, length * 0.45));
  const gap = Math.floor(length * (0.12 + rand() * 0.45));
  do {
    const g = 0.75 + rand() * 0.5;
    for (let i = 0; i < x.length && at + i < length; i++) out[at + i] += x[i] * g;
    at += Math.max(gap, x.length * 0.5) * (0.92 + rand() * 0.16);
    at = Math.floor(at);
  } while (repeat && at < length - x.length * 0.3);
  return out;
}

// ---------- one recording -> many clips ----------

const LOUDNESS = {
  drip: { by: 'peak', from: -42, to: -5 },
  running: { by: 'rms', from: -50, to: -14 },
  flush: { by: 'rms', from: -44, to: -10 },
  quiet: { by: 'peak', from: -60, to: -3 },
};

function asAPhoneHears(x, sound, sampleRate, rand, fans) {
  let y = x;
  if (rand() < 0.45) y = echo(y, sampleRate, rand);
  if (rand() < 0.85) y = micColor(y, sampleRate, rand);
  const { by, from, to } = LOUDNESS[sound];
  const target = from + rand() * (to - from);
  y = scaled(y, db(target) / (by === 'peak' ? peakOf(y) : rmsOf(y)));
  // the room underneath it, always quieter than the sound itself
  const below = sound === 'drip' ? 18 : sound === 'quiet' ? 12 : 10;
  const floor = Math.min(-82 + rand() * 34, target - below);
  const room = roomTone(y.length, floor, rand);
  y = y.map((v, i) => v + room[i]);
  if (fans.length && sound !== 'quiet' && rand() < 0.2) {
    const fan = fans[Math.floor(rand() * fans.length)];
    const start = Math.floor(rand() * Math.max(1, fan.length - y.length));
    const part = fan.slice(start, start + y.length);
    if (part.length === y.length) {
      const g = db(target - (sound === 'drip' ? 26 : 14) - rand() * 14) / rmsOf(part);
      y = y.map((v, i) => v + part[i] * g);
    }
  }
  return y.map((v) => Math.max(-1, Math.min(1, v)));
}

const SHARP = new Set(['Knock', 'Tick', 'Tick-tock', 'Clock', 'Finger_snapping', 'Tap', 'Walk_and_footsteps', 'Coin_(dropping)', 'Typing', 'Cough']);

function work({ jobs, fanPaths, dump }) {
  const Meyda = loadMeyda();
  const fans = fanPaths.map((p) => decode(p, 48000));
  for (const job of jobs) {
    const rand = rng(Number(job.freesound_id) * 7 + 1);
    const out = { train: [], test: [], phone: [] };
    const path = `${ROOT}sounds/${job.split}/${job.freesound_id}.wav`;
    const sounds = {};
    const load = (sr) => (sounds[sr] ??= decode(path, sr));
    const n = framesNeeded(48000);
    const starts = pieces(load(48000), job.sound, n, WINDOWS[job.sound], rand);
    const repeat = job.sound === 'drip' || SHARP.has(job.kind);

    const save = (set, tag, samples, sr) => {
      const frames = featureFrames(samples, sr, Meyda).slice(0, framesNeeded(sr));
      out[set].push({ id: `${job.freesound_id}-${tag}`, sampleRate: sr, frames: dump ? frames : frames.length, vector: aggregate(frames).vector });
    };
    const cut = (sr, start, r) => {
      const x = load(sr);
      const at = Math.round((start * BUFFER_SIZE * sr) / 48000);
      const length = framesNeeded(sr) * BUFFER_SIZE;
      const y = x.slice(at, at + length);
      return y.length === length ? y : fill(y, length, r, repeat && r() < 0.7);
    };

    starts.forEach((s, k) => {
      if (job.split === 'dev') {
        for (let c = 0; c < COPIES; c++) {
          const sr = rand() < 0.75 ? 48000 : 44100;
          save('train', `${k}-${c}`, asAPhoneHears(cut(sr, s, rand), job.sound, sr, rand, fans), sr);
        }
      } else {
        const plain = cut(48000, s, rng(Number(job.freesound_id) + k));
        const hush = roomTone(plain.length, -80, rng(Number(job.freesound_id) + k + 99), 0.5);
        save('test', `${k}`, plain.map((v, i) => v + hush[i]), 48000);
        save('phone', `${k}-p`, asAPhoneHears(plain, job.sound, 48000, rand, []), 48000);
      }
    });
    parentPort.postMessage({ job, out });
  }
}

// ---------- main ----------

function readList() {
  const [head, ...lines] = readFileSync(`${ROOT}data/sounds.csv`, 'utf8').trim().split(/\r?\n/);
  const names = head.split(',');
  return lines.map((line) => {
    const cells = [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"'));
    return Object.fromEntries(names.map((k, i) => [k, cells[i]]));
  });
}

async function main() {
  const outDir = process.argv[2] ?? `${ROOT}train/out`;
  const dump = process.argv.includes('--frames'); // also save every frame, for trying new features
  mkdirSync(outDir, { recursive: true });
  const list = readList();
  const fanPaths = list
    .filter((s) => s.split === 'dev' && s.kind === 'Mechanical_fan')
    .slice(0, 24)
    .map((s) => `${ROOT}sounds/dev/${s.freesound_id}.wav`);
  const threads = Math.max(2, cpus().length - 3);
  const results = [];
  await Promise.all(
    Array.from({ length: threads }, (_, t) => {
      const jobs = list.filter((_, i) => i % threads === t);
      return new Promise((resolve, reject) => {
        const w = new Worker(new URL(import.meta.url), { workerData: { jobs, fanPaths, dump } });
        w.on('message', (m) => results.push(m));
        w.on('error', reject);
        w.on('exit', (code) => (code ? reject(new Error(`worker stopped with ${code}`)) : resolve()));
      });
    }),
  );
  results.sort((a, b) => Number(a.job.freesound_id) - Number(b.job.freesound_id));

  // near-silence at many levels, shared by both halves with different seeds
  const Meyda = loadMeyda();
  for (const [split, count, seed] of [['dev', ROOM_TONE, 1], ['eval', 60, 2]]) {
    const rand = rng(seed);
    const row = () => {
      const x = roomTone(framesNeeded(48000) * BUFFER_SIZE, -90 + rand() * 45, rand);
      const frames = featureFrames(x, 48000, Meyda);
      return { sampleRate: 48000, frames: dump ? frames : frames.length, vector: aggregate(frames).vector };
    };
    for (let i = 0; i < count; i++) {
      const job = { sound: 'quiet', kind: 'room tone', creator: `made up ${split} ${i % 25}` };
      const clip = { id: `tone-${split}-${i}`, ...row() };
      results.push({ job, out: split === 'dev' ? { train: [clip], test: [], phone: [] } : { train: [], test: [clip], phone: [] } });
    }
  }

  const cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  for (const [set, file] of [['train', 'sounds-train'], ['test', 'sounds-test'], ['phone', 'sounds-test-phone']]) {
    const lines = [['id', 'recorded_at', 'label', 'room', 'sample_rate', 'buffer_size', 'frames', ...FEATURE_NAMES].join(',')];
    const frames = [];
    for (const { job, out } of results) {
      for (const c of out[set]) {
        const count = dump ? c.frames.length : c.frames;
        lines.push([c.id, job.kind, job.sound, cell(job.creator), c.sampleRate, BUFFER_SIZE, count, ...c.vector.map((v) => +v.toPrecision(7))].join(','));
        if (dump) frames.push(Float32Array.from({ length: 94 * 18 }, (_, i) => c.frames[Math.floor(i / 18)]?.[i % 18] ?? NaN));
      }
    }
    writeFileSync(`${outDir}/${file}.csv`, lines.join('\n') + '\n');
    if (dump) writeFileSync(`${outDir}/${file}.f32`, Buffer.concat(frames.map((f) => Buffer.from(f.buffer))));
    console.log(`${file}.csv: ${lines.length - 1} clips`);
  }
}

if (isMainThread) await main();
else work(workerData);
