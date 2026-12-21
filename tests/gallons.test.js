import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DROP_ML, gallonsPerYear, dropSizeFrom100, percentDifference, formatGallons, formatPercent } from '../web/js/gallons.js';

test('60 drips a minute at the USGS drop size is about 2,083 gallons a year', () => {
  assert.equal(DEFAULT_DROP_ML, 0.25);
  // 60 * 525,600 * 0.25 / 3,785.41
  assert.ok(Math.abs(gallonsPerYear(60) - 2082.734) < 0.01);
});

test('gallons scale with speed and drop size', () => {
  assert.ok(Math.abs(gallonsPerYear(120) - 2 * gallonsPerYear(60)) < 1e-9);
  assert.ok(Math.abs(gallonsPerYear(60, 0.5) - 2 * gallonsPerYear(60, 0.25)) < 1e-9);
  assert.equal(gallonsPerYear(0), 0);
});

test('no rate yet means no gallons, not zero gallons', () => {
  assert.equal(gallonsPerYear(null), null);
  assert.equal(gallonsPerYear(NaN), null);
});

test('drop size is the mL collected from 100 drips, divided by 100', () => {
  assert.deepEqual(dropSizeFrom100('18'), { ok: true, ml: 0.18 });
  assert.deepEqual(dropSizeFrom100(' 25.5 '), { ok: true, ml: 0.255 });
  assert.deepEqual(dropSizeFrom100('18,5'), { ok: true, ml: 0.185 }); // decimal comma
});

test('drop sizes that cannot be right are refused with a reason', () => {
  for (const bad of ['', 'abc', '0', '-5', '0.5', '250', 'Infinity', null]) {
    const r = dropSizeFrom100(bad);
    assert.equal(r.ok, false, `accepted ${bad}`);
    assert.ok(r.message.length > 10);
  }
});

test('percent difference is measured against the hand count', () => {
  assert.equal(percentDifference(57, 60), -5);
  assert.equal(percentDifference(66, 60), 10);
  assert.equal(percentDifference(60, 60), 0);
  assert.equal(percentDifference(5, 0), null);
});

test('gallons are rounded, because the estimate is not exact to the gallon', () => {
  assert.equal(formatGallons(2082.7), '2,080');
  assert.equal(formatGallons(347.1), '347');
  assert.equal(formatGallons(12345.6), '12,300');
  assert.equal(formatGallons(null), '–');
});

test('percent difference reads as more, fewer or exact', () => {
  assert.equal(formatPercent(-5), '5% under');
  assert.equal(formatPercent(3.33), '3.3% over');
  assert.equal(formatPercent(0), 'exact match');
  assert.equal(formatPercent(null), '–');
});
