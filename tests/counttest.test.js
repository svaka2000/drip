import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CountTest, LEAD_S, TEST_S } from '../web/js/counttest.js';
import { DripCounter } from '../web/js/drips.js';

function dripping(from, to, every = 1) {
  const c = new DripCounter();
  c.setDripping(true, 0);
  for (let t = from; t < to; t += every) c.onset(t);
  return c;
}

function finish(start, handText) {
  const ct = new CountTest(start);
  ct.lockIn(dripping(0.5, 100));
  return ct.finish(handText);
}

test('get ready, count for 60 seconds, then ask for the hand count', () => {
  const ct = new CountTest(100);
  assert.equal(TEST_S, 60);
  assert.deepEqual(ct.at(100), { phase: 'ready', left: LEAD_S });
  assert.deepEqual(ct.at(100 + LEAD_S), { phase: 'counting', left: 60 });
  assert.deepEqual(ct.at(100 + LEAD_S + 59.2), { phase: 'counting', left: 1 });
  assert.equal(ct.at(100 + LEAD_S + 60).phase, 'settling'); // the last drip is confirmed a moment late
  assert.equal(ct.at(100 + LEAD_S + 61).phase, 'answer');
});

test('only drips inside the 60 seconds count', () => {
  assert.equal(finish(10, '60').result.app, 60);
});

test('the app count is locked in when the time is up, however late you answer', () => {
  const counter = dripping(0.5, 75);
  const ct = new CountTest(10);
  ct.lockIn(counter);
  for (let t = 75.5; t < 900; t++) counter.onset(t); // the drip goes on for 15 minutes
  counter.reset();
  ct.lockIn(counter);
  assert.equal(ct.finish('60').result.app, 60);
});

test('the result compares the app with the hand count', () => {
  const r = finish(10, ' 58 ');
  assert.equal(r.ok, true);
  assert.equal(r.result.hand, 58);
  assert.ok(Math.abs(r.result.diff - (2 / 58) * 100) < 1e-9);
  assert.equal(r.result.within10, true);
});

test('more than 10% off is not a pass', () => {
  assert.equal(finish(10, '50').result.within10, false);
});

test('a hand count must be a whole number of drips', () => {
  for (const bad of ['', 'lots', '0', '-3', '12.5', '5000']) {
    const r = finish(10, bad);
    assert.equal(r.ok, false, `accepted ${bad}`);
    assert.ok(r.message);
  }
});

test('losing more than a second of sound during the count spoils the test', () => {
  const ct = new CountTest(10);
  ct.gap(5, 30); // before the count began
  ct.gap(30, 0.3); // a hiccup
  assert.equal(ct.spoiled, false);
  ct.gap(40, 0.9);
  assert.equal(ct.spoiled, true);
});
