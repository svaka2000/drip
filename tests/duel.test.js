import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readWav } from './helpers/wav.js';
import { countDrips } from './helpers/rhythm.js';
import { verdict, viewAt } from '../web/js/duel.js';

const duel = JSON.parse(readFileSync(new URL('../web/data/duel.json', import.meta.url)));
const truth = JSON.parse(readFileSync(new URL('../data/drip-counts.json', import.meta.url)));
const { samples, sampleRate } = readWav('web/samples/saucer-drip.wav');
const clip = samples.slice(0, duel.seconds * sampleRate);

test('the picture shows the drips Drip counts, and the count made by eye', () => {
  const now = countDrips(clip, sampleRate).times;
  assert.equal(duel.really, truth.sealed[duel.recording.freesound]);
  assert.equal(duel.drips.length, duel.really);
  assert.equal(now.length, duel.drips.length);
  now.forEach((t, i) => assert.ok(Math.abs(t - duel.drips[i]) < 0.03, `${t} is not ${duel.drips[i]}`));
});

test('every mark for a drip sits on the loudest moment around it in the WAV', () => {
  duel.parts.forEach(({ tick, hit }, i) => {
    const from = Math.round((hit - 0.5) * sampleRate);
    let loudest = Math.max(0, from);
    for (let k = loudest; k < from + sampleRate && k < clip.length; k++) if (Math.abs(clip[k]) > Math.abs(clip[loudest])) loudest = k;
    assert.ok(Math.abs(loudest / sampleRate - hit) < 0.01, `the WAV peaks at ${loudest / sampleRate}, the picture at ${hit}`);
    assert.ok(Math.abs(duel.drips[i] - hit) < 0.02);
    assert.ok(tick < hit && hit - tick < 0.1);
  });
});

test('the splashes stand out from the quiet around them', () => {
  const usual = [...duel.peaks].sort((a, b) => a - b)[duel.peaks.length >> 1];
  for (const { t } of duel.sounds) {
    const at = Math.round((t / duel.seconds) * duel.peaks.length);
    assert.ok(Math.max(...duel.peaks.slice(at - 5, at + 7)) > usual + 12, `nothing to see at ${t} s`);
  }
  assert.equal(duel.sounds.filter((s) => !s.splash).length, duel.really);
});

test('the totals are the ones on the page', () => {
  assert.deepEqual(duel.total, { recordings: 9, really: 66, first: 121, drip: 66 });
});

test('the verdict fits the count', () => {
  assert.match(verdict(0, 7, 14), /No taps/);
  assert.match(verdict(7, 7, 14), /every one/);
  assert.match(verdict(6, 7, 14), /off by one/);
  assert.match(verdict(3, 7, 14), /missed 4/);
  assert.match(verdict(10, 7, 14), /3 extra/);
  assert.match(verdict(20, 7, 14), /13 extra/);
});

test('the zoomed picture keeps the line in view and never leaves the recording', () => {
  for (const paged of [false, true]) {
    for (let pos = 0; pos <= 10; pos += 0.05) {
      const { from, span } = viewAt(pos, 1.4, 10, paged);
      assert.ok(from >= 0 && from + span <= 10 + 1e-9);
      assert.ok(pos >= from - 1e-9 && pos <= from + span + 1e-9);
    }
  }
});
