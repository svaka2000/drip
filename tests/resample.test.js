import { test } from 'node:test';
import assert from 'node:assert/strict';
import { to32k } from '../web/js/resample.js';

const tone = (hz, rate, n) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate));
const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

for (const rate of [48000, 44100, 16000, 32000]) {
  test(`${rate} Hz sound becomes 32,000 Hz sound with the same waves in it`, () => {
    const out = to32k(tone(1000, rate, rate), rate);
    assert.equal(out.length, 32000);
    const want = tone(1000, 32000, 32000);
    for (let i = 500; i < 31500; i++) assert.ok(Math.abs(out[i] - want[i]) < 0.01, `sample ${i}: ${out[i]} vs ${want[i]}`);
  });
}

test('pitches too high for 32,000 Hz are removed, not folded back as false ones', () => {
  const out = to32k(tone(20000, 48000, 48000), 48000).slice(500, 31500);
  assert.ok(rms(out) < 0.01, `left over: ${rms(out)}`);
});
