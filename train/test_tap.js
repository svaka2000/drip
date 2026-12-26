// How well does Drip read the leaking laptop (web/tap.html)?
//
// Plays the leaker at 8 speeds, 3 times each, to the phone's real detector and
// network: straight in, and through a made-up laptop speaker, room and phone.
// Writes docs/tap-test.md. This is a simulation. No real phone is involved.
//
// Usage: node train/test_tap.js

import { readFileSync, writeFileSync } from 'node:fs';
import ort from 'onnxruntime-node';
import { Detector } from '../web/js/detector.js';
import { FASTEST, Leaker, SLOWEST, Ticker } from '../web/js/leaker.js';
import { rng } from '../tests/helpers/test-sounds.js';
import { readWav } from '../tests/helpers/wav.js';
import { loadMeyda } from './meyda.js';

const ROOT = new URL('..', import.meta.url).pathname;
const SPEEDS = [24, 33, 46, 60, 78, 97, 122, 150];
const SEEDS = [1, 2, 3];
const SECONDS = 30;
const EARLY_S = 15; // what the page tells people to wait
const CLOSE = 1; // drips a minute
const ROOM_S = 0.35; // time for the echo to fade by 60 dB
const LOW_CUT_HZ = 250;

const Meyda = loadMeyda();
const { classes } = JSON.parse(readFileSync(`${ROOT}web/model/info.json`));
const net = await ort.InferenceSession.create(`${ROOT}web/model/drip.onnx`);
const classify = async (s) => Array.from((await net.run({ samples: new ort.Tensor('float32', s, [1, s.length]) })).chances.data);
const saucer = readWav('web/samples/saucer-drip.wav');
const clock = readWav('web/samples/clock.wav');

// Small speakers can't play low notes: a second-order high-pass filter.
function smallSpeaker(x, rate) {
  const w = (2 * Math.PI * LOW_CUT_HZ) / rate;
  const a = Math.sin(w) / Math.SQRT2;
  const c = Math.cos(w);
  const b0 = (1 + c) / 2 / (1 + a);
  const a1 = (-2 * c) / (1 + a);
  const a2 = (1 - a) / (1 + a);
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = b0 * (x[i] - 2 * (x[i - 1] ?? 0) + (x[i - 2] ?? 0)) - a1 * (y[i - 1] ?? 0) - a2 * (y[i - 2] ?? 0);
  return y;
}

// The straight sound, plus an echo with as much energy that fades away.
function room(x, rate, rand) {
  const echo = Float32Array.from({ length: Math.round(ROOM_S * rate) }, (_, i) => (i < 0.004 * rate ? 0 : (rand() * 2 - 1) * Math.exp((-6.91 * i) / (ROOM_S * rate))));
  const size = Math.sqrt(echo.reduce((s, v) => s + v * v, 0));
  const y = Float32Array.from(x);
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]) < 1e-5) continue;
    const v = x[i] / size;
    for (let k = 0; k < echo.length && i + k < y.length; k++) y[i + k] += v * echo[k];
  }
  return y;
}

// Room noise is mostly low (pink). `db`: how far it is below the drips, where
// a drip's level is taken over the tenth of a second around it.
function addNoise(x, rate, at, db, rand) {
  const levels = at.map((t) => {
    const part = x.subarray(Math.round((t - 0.02) * rate), Math.round((t + 0.08) * rate));
    return Math.sqrt(part.reduce((s, v) => s + v * v, 0) / part.length);
  });
  const level = levels.sort((a, b) => a - b)[levels.length >> 1];
  let [a, b, c] = [0, 0, 0];
  const pink = x.map(() => {
    const white = rand() * 2 - 1;
    a = 0.99765 * a + white * 0.099046;
    b = 0.963 * b + white * 0.2965164;
    c = 0.57 * c + white * 1.0526913;
    return a + b + c + white * 0.1848;
  });
  const gain = (level * 10 ** (-db / 20)) / Math.sqrt(pink.reduce((s, v) => s + v * v, 0) / pink.length);
  return x.map((v, i) => 0.25 * (v + gain * pink[i])); // the phone hears it quieter than it was played
}

async function listen(samples, rate) {
  const ticks = [];
  const d = new Detector({ Meyda, sampleRate: rate, classes, classify, onTick: (t) => ticks.push(t) });
  for (let i = 0; i < samples.length; i += 2048) {
    const s = samples.slice(i, i + 2048);
    await d.pushAudio(s, (i + s.length) / rate);
  }
  await d.finish();
  const last = ticks.at(-1);
  return { early: ticks.findLast((t) => t.t <= EARLY_S + 0.1).perMinute, said: last.lastPerMinute, drips: last.drips, dripShare: ticks.filter((t) => t.label === 'drip').length / ticks.length };
}

const WAYS = [
  { name: 'Straight in', hear: (x) => x },
  { name: 'Room, noise 20 dB below the drips', db: 20 },
  { name: 'Room, noise 10 dB below the drips', db: 10 },
];
const say = (v) => (v === null ? 'nothing' : v.toFixed(1));
const off = (v, truth) => (v === null ? Infinity : Math.abs(v - truth));
const rows = [];
for (const speed of SPEEDS) {
  for (const seed of SEEDS) {
    const leak = new Leaker({ ...saucer, perMinute: speed, random: rng(seed * 1000 + speed), hiss: rng(seed * 31 + speed) });
    const rate = leak.sampleRate;
    const played = leak.read(SECONDS * rate);
    const at = leak.drips.map((d) => d.at).filter((t) => t < SECONDS - 0.1);
    const rand = rng(seed * 77 + speed);
    const inRoom = room(smallSpeaker(played, rate), rate, rand);
    const heard = [];
    for (const w of WAYS) heard.push(await listen(w.db ? addNoise(inRoom, rate, at, w.db, rand) : played, rate));
    rows.push({ speed, seed, fell: at.length, heard });
    console.log(speed, seed, `${at.length} fell |`, heard.map((h) => `${say(h.early)} at 15 s, ${say(h.said)} at 30 s, ${h.drips} drips`).join(' | '));
  }
}

const ticking = [];
for (const db of [null, 20, 10]) {
  const t = new Ticker(clock);
  let x = t.read(SECONDS * t.sampleRate);
  const rand = rng(9);
  if (db) x = addNoise(room(smallSpeaker(x, t.sampleRate), t.sampleRate, rand), t.sampleRate, Array.from({ length: 28 }, (_, i) => 0.061 + i * 1.0008), db, rand);
  ticking.push(await listen(x, t.sampleRate));
}
console.log('clock', ticking.map((h) => `${h.drips} drips, called a drip ${Math.round(100 * h.dripShare)}% of the time`).join(' | '));

const summary = WAYS.map((w, k) => {
  const at30 = rows.map((r) => off(r.heard[k].said, r.speed));
  const at15 = rows.map((r) => off(r.heard[k].early, r.speed));
  return `| ${w.name} | ${at15.filter((v) => v <= CLOSE).length} of ${rows.length} | ${at30.filter((v) => v <= CLOSE).length} of ${rows.length} | ${Math.max(...at30) === Infinity ? 'no answer' : Math.max(...at30).toFixed(1)} | ${ticking[k].drips} |`;
});
const cell = (h, r) => {
  const mark = (v) => (off(v, r.speed) > CLOSE ? `**${say(v)}**` : say(v));
  return `${mark(h.early)} / ${mark(h.said)} | ${h.drips}`;
};
const answers = rows.flatMap((r) => r.heard.flatMap((h) => [off(h.early, r.speed), off(h.said, r.speed)])).filter(Number.isFinite);
const wrong = answers.filter((v) => v > CLOSE).length;
const misses = rows.flatMap((r) => r.heard.flatMap((h, k) => (off(h.said, r.speed) > CLOSE || off(h.early, r.speed) > CLOSE ? [`- ${r.speed} a minute, round ${r.seed}, ${WAYS[k].name.replace('R', 'r').replace('S', 's')}: Drip said ${say(h.early)} after 15 seconds and ${say(h.said)} after 30.`] : [])));

writeFileSync(
  `${ROOT}docs/tap-test.md`,
  `# The leaking laptop, tested

This is a simulation, not a real phone. \`node train/test_tap.js\` makes the same drips the page plays (\`web/js/leaker.js\`) at ${SPEEDS.length} speeds, ${SEEDS.length} times each, and gives ${SECONDS} seconds of each to the same detector and network the phone runs. First the sound goes straight in, which is what the "No phone here?" button does. Then it goes through a made-up laptop speaker (nothing much below ${LOW_CUT_HZ} Hz), a made-up small room (an echo as strong as the drip itself that takes ${ROOM_S} seconds to fade by 60 dB) and room noise that is 20 dB, then 10 dB, quieter than the drips. Real speakers, rooms and phones will be different. Played through the air on a real phone: not measured yet.

The page picks its secret between ${SLOWEST} and ${FASTEST} drips a minute. "Right" means within ${CLOSE} drip a minute of the truth. The last column is how many drips Drip counted in ${SECONDS} seconds of the ticking clock. The right number there is 0.

| How it was heard | Right after ${EARLY_S} s | Right after ${SECONDS} s | Furthest off after ${SECONDS} s | Drips counted in the clock |
| --- | --- | --- | --- | --- |
${summary.join('\n')}

## Every miss

${wrong ? `Drip said a wrong speed ${wrong} times.` : 'Drip never said a wrong speed here. Every miss is a time it had no speed to show yet.'}

${misses.length ? misses.join('\n') : 'None.'}

## Every run

Each cell is what Drip said after ${EARLY_S} seconds / after ${SECONDS} seconds, in drips a minute, then how many drips it counted in ${SECONDS} seconds. Misses are in bold.

| True speed | Round | Drips played | Straight in | Counted | Noise 20 dB below | Counted | Noise 10 dB below | Counted |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.map((r) => `| ${r.speed} | ${r.seed} | ${r.fell} | ${r.heard.map((h) => cell(h, r)).join(' | ')} |`).join('\n')}
`,
);
