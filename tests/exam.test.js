import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { CLIP, best, cut, findStart, layWall, mark, percent, tileCells, unpack } from '../web/exam/paper.js';

const folder = new URL('../web/exam/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', folder)));
const clips = unpack(index);

test('the paper holds the whole sealed test', () => {
  assert.equal(clips.length, 1529);
  assert.equal(new Set(clips.map((c) => c.creator)).size, 465);
  const sizes = [0, 1, 2, 3].map((k) => clips.filter((c) => c.real === k).length);
  assert.deepEqual(sizes, [106, 349, 150, 924]);
  assert.ok(clips.every((c) => c.title && c.creator && /freesound.org\/s\/\d+\/$/.test(c.link) && c.gain > 0));
});

test('the training computer’s answers mark to 92.7%', () => {
  const { right, share, alwaysQuiet } = mark(clips.map((c) => ({ real: c.real, said: c.trained })));
  assert.equal(right, 1417);
  assert.equal(percent(share), '92.7%');
  assert.equal(percent(alwaysQuiet), '60.4%');
});

test('every file is there and listed at its real size', () => {
  assert.equal(index.files.length, Math.ceil(1529 / index.perFile));
  for (const [name, bytes] of index.files) {
    assert.ok(existsSync(new URL(name, folder)), name);
    assert.equal(statSync(new URL(name, folder)).size, bytes);
  }
});

test('the short exam has the same mix of sounds', () => {
  const mix = (list) => [0, 1, 2, 3].map((k) => list.filter((c) => c.real === k).length / list.length);
  const all = mix(clips);
  mix(clips.slice(0, index.short)).forEach((v, k) => assert.ok(Math.abs(v - all[k]) < 0.015, `class ${k}: ${v} against ${all[k]}`));
});

test('clips are cut in the right place, however much silence the decoder adds', () => {
  for (const delay of [0, 576, 1105]) {
    const sound = new Float32Array(delay + index.lead + index.row * 3);
    sound[delay + index.click] = 0.7;
    const clip = { slot: 2, gain: 0.5 };
    const at = delay + index.lead + 2 * index.row;
    sound[at] = 0.8;
    sound[at + CLIP - 1] = -0.4;
    const start = findStart(sound, index);
    assert.equal(start, delay);
    const got = cut(sound, start, index, clip);
    assert.equal(got.length, CLIP);
    assert.ok(Math.abs(got[0] - 0.4) < 1e-6 && Math.abs(got.at(-1) + 0.2) < 1e-6);
    assert.ok(Math.abs(cut(sound, start, index, clip, true)[0] - 0.8) < 1e-6);
  }
  assert.throws(() => findStart(new Float32Array(9000), index));
});

test('marking counts by real sound and answer', () => {
  const r = mark([{ real: 0, said: 0 }, { real: 0, said: 3 }, { real: 3, said: 3 }, { real: 3, said: 3 }]);
  assert.equal(r.right, 3);
  assert.equal(r.share, 0.75);
  assert.equal(r.alwaysQuiet, 0.5);
  assert.equal(r.table[0][3], 1);
  assert.equal(best([0.1, 0.6, 0.2, 0.1]), 1);
  assert.equal(mark([]).share, 0);
});

test('every tile gets its own cell and none sit under the sign', () => {
  for (const [wide, high, sign, count] of [[1440, 900, [640, 560], 1529], [390, 844, [364, 470], 1529], [320, 568, [294, 520], 112], [768, 1024, [476, 500], 200], [390, 844, [364, 470], 1]]) {
    const wall = layWall({ count, wide, high, sign, min: 12, max: 88, edge: 2 });
    const cells = tileCells(wall, count);
    assert.equal(new Set(cells).size, count);
    assert.ok(cells.at(-1) < wall.cols * wall.rows);
    assert.ok(wall.signCols * wall.size >= Math.min(sign[0], wide) - 1 && wall.signRows * wall.size >= sign[1]);
    assert.ok(wall.left + wall.signCols <= wall.cols && wall.top + wall.signRows <= wall.rows);
  }
});
