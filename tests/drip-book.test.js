import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DripBook } from '../web/js/drip-book.js';

test('the newest seconds can still be corrected, older drips are kept', () => {
  const book = new DripBook();
  book.update({ times: [1, 1.2, 2, 3], beat: null, steady: 0, perMinute: null }, 4);
  assert.equal(book.total, 4);
  book.update({ times: [1, 2, 3, 4, 5], beat: 1, steady: 0.8, perMinute: 60 }, 6); // 1.2 was a splash
  assert.equal(book.total, 5);
  book.update({ times: [15, 16, 17], beat: 1, steady: 0.8, perMinute: 60 }, 18);
  assert.equal(book.total, 8); // 1 to 5 are settled
});

test('a drip on the line between settled and new is counted once', () => {
  const book = new DripBook();
  const times = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  for (let now = 3; now <= 60; now++) {
    const jitter = (now % 3) * 0.02;
    book.update({ times: times(Math.max(1, now - 19), now - 1).map((t) => t + jitter), beat: 1, steady: 0.8, perMinute: 60 }, now);
  }
  assert.equal(book.total, 59);
});

test('counts between two moments, for the 60-second check', () => {
  const book = new DripBook();
  book.update({ times: [1, 2, 3, 4], beat: 1, steady: 1, perMinute: 60 }, 5);
  assert.equal(book.countBetween(2, 4), 2);
});

test('starting over forgets everything', () => {
  const book = new DripBook();
  book.update({ times: [1, 2, 3], beat: 1, steady: 1, perMinute: 60 }, 4);
  book.reset(4);
  assert.equal(book.total, 0);
  assert.equal(book.lastPerMinute, null);
  book.update({ times: [2, 3, 5], beat: 1, steady: 1, perMinute: 60 }, 5.5);
  assert.equal(book.total, 1); // only what came after
});
