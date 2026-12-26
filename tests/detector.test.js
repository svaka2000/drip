import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Detector } from '../web/js/detector.js';
import { renderScene, quiet } from './helpers/test-sounds.js';
import { loadMeyda } from '../train/meyda.js';
import { readWav } from './helpers/wav.js';

const Meyda = loadMeyda();
const CLASSES = ['drip', 'running', 'flush', 'quiet'];

// A stand-in for the network: tells sounds apart by how spiky and loud they are.
async function classify(x) {
  assert.equal(x.length, 64000, 'the network always gets 2 seconds at 32,000 Hz');
  const level = [];
  for (let i = 0; i + 640 <= x.length; i += 640) level.push(Math.sqrt(x.subarray(i, i + 640).reduce((s, v) => s + v * v, 0) / 640));
  const mean = level.reduce((a, b) => a + b, 0) / level.length;
  const label = Math.max(...level) > 3.5 * mean ? 'drip' : mean > 0.02 ? 'running' : 'quiet';
  return CLASSES.map((c) => (c === label ? 0.94 : 0.02));
}

async function listen(samples, sampleRate = 48000, opts = {}) {
  const ticks = [];
  const d = new Detector({ Meyda, sampleRate, classes: CLASSES, classify, onTick: (x) => ticks.push(x), ...opts });
  for (let i = 0; i + 2048 <= samples.length; i += 2048) await d.pushAudio(samples.slice(i, i + 2048), (i + 2048) / sampleRate);
  await d.finish();
  return { d, ticks };
}

test('answers about once a second, after the first 2 seconds', async () => {
  const { ticks } = await listen(quiet({ seconds: 12 }));
  assert.ok(ticks[0].t >= 2 && ticks[0].t < 2.2, `first answer at ${ticks[0].t}`);
  assert.equal(ticks.length, 11); // the last one is from finish()
});

test('quiet, then a drip, then running water: right labels, right count, right speed', async () => {
  const { d, ticks } = await listen(renderScene('quiet:8,drip60:40,running:10'));
  const labels = ticks.map((t) => t.label).filter((l, i, a) => l && l !== a[i - 1]);
  assert.deepEqual(labels, ['quiet', 'drip', 'running']);
  assert.ok(Math.abs(d.book.total - 40) <= 2, `counted ${d.book.total}, expected about 40`);
  const during = ticks.filter((t) => t.t > 20 && t.t < 45);
  assert.ok(during.every((t) => Math.abs(t.perMinute - 60) < 3), during.map((t) => t.perMinute).join(' '));
});

test('running water never adds drips', async () => {
  assert.equal((await listen(renderScene('running:20'))).d.book.total, 0);
});

test('a real faucet that slows down: 11 drips, and the speed follows it', async () => {
  const { samples, sampleRate } = readWav('web/samples/slow-drip.wav');
  const drip = async () => [0.94, 0.02, 0.02, 0.02]; // the real network hears a drip all the way through
  const { d, ticks } = await listen(samples, sampleRate, { classify: drip });
  assert.equal(d.book.total, 11);
  for (const t of ticks.filter((x) => x.t > 9)) {
    assert.ok(t.perMinute === null || (t.perMinute > 20 && t.perMinute < 26), `at ${t.t.toFixed(0)} s it said ${t.perMinute}`);
  }
});

test('a break in the sound is reported and the old sound is thrown away', async () => {
  const gaps = [];
  const ticks = [];
  const d = new Detector({ Meyda, sampleRate: 48000, classes: CLASSES, classify, onTick: (x) => ticks.push(x), onGap: (g) => gaps.push(g) });
  const x = quiet({ seconds: 3 });
  const feed = async (from) => {
    for (let i = 0; i + 2048 <= x.length; i += 2048) await d.pushAudio(x.slice(i, i + 2048), from + (i + 2048) / 48000);
  };
  await feed(0);
  await feed(10);
  assert.equal(gaps.length, 1);
  assert.ok(Math.abs(gaps[0].seconds - 7) < 0.1);
  assert.ok(!ticks.some((t) => t.t > 3.1 && t.t < 12), 'no answers until there are 2 fresh seconds');
});
