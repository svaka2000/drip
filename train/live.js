// Plays whole recordings through the phone's real code, second by second:
// the same detector.js, the same network file, the same answers on screen.
//
// Usage: node train/live.js dev        tune the label smoothing here
//        node train/live.js eval       the sealed half
//        node train/live.js file.wav   one recording, every answer printed

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ort from 'onnxruntime-node';
import { Detector } from '../web/js/detector.js';
import { loadMeyda } from './meyda.js';

const ROOT = new URL('..', import.meta.url).pathname;
const Meyda = loadMeyda();
const RATE = 48000;
const info = JSON.parse(readFileSync(`${ROOT}web/model/info.json`));
const session = await ort.InferenceSession.create(process.env.NET ?? `${ROOT}web/model/drip.onnx`);

export async function classify(samples) {
  const out = await session.run({ samples: new ort.Tensor('float32', samples, [1, samples.length]) });
  return Array.from(out.chances.data);
}

export function load(path, rate = RATE) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length));
}

export async function listen(samples, rate = RATE) {
  const ticks = [];
  const d = new Detector({ Meyda, sampleRate: rate, classes: info.classes, classify, onTick: (t) => ticks.push(t) });
  for (let i = 0; i + 2048 <= samples.length; i += 2048) await d.pushAudio(samples.slice(i, i + 2048), (i + 2048) / rate);
  await d.finish();
  return { ticks, drips: d.book.total, perMinute: d.book.lastPerMinute, book: d.book };
}

const mode = process.argv[2] ?? 'dev';
if (mode !== 'dev' && mode !== 'eval') {
  const { ticks, drips, perMinute } = await listen(load(mode));
  for (const t of ticks) console.log(t.t.toFixed(1).padStart(5), (t.label ?? '-').padEnd(8), t.probs.map((p) => p.toFixed(2)).join(' '), ' drips', t.drips);
  console.log(`${drips} drips, ${perMinute?.toFixed(1)} a minute`);
} else {
  const list = readFileSync(`${ROOT}data/sounds.csv`, 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split(','));
  const score = {};
  const wrong = [];
  for (const [id, split, sound, kind] of list) {
    if (split !== mode) continue;
    const x = load(`${ROOT}sounds/${split}/${id}.wav`);
    if (x.length < 6 * RATE) continue;
    const { ticks, drips } = await listen(x);
    const named = ticks.filter((t) => t.label);
    const share = named.filter((t) => t.label === sound).length / Math.max(1, named.length);
    const s = (score[sound] ??= { n: 0, share: 0, heard: 0, falseDrips: 0 });
    s.n += 1;
    s.share += share;
    s.heard += named.some((t) => t.label === sound);
    if (sound !== 'drip') s.falseDrips += drips > 2;
    if (share < 0.5) wrong.push(`${id} ${sound}/${kind}: ${ticks.map((t) => (t.label ?? '-')[0]).join('')}`);
  }
  for (const [k, s] of Object.entries(score)) {
    console.log(`${k.padEnd(8)} ${s.n} recordings: right ${((s.share / s.n) * 100).toFixed(0)}% of the time, ever named ${((s.heard / s.n) * 100).toFixed(0)}%${k === 'drip' ? '' : `, counted false drips in ${s.falseDrips}`}`);
  }
  if (process.argv.includes('-v')) console.log(wrong.join('\n'));
}
