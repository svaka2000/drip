import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPlace, decodeLeak, encodeLeak } from '../web/js/leak-link.js';

const leak = {
  place: 'Kitchen sink',
  perMinute: 42.3,
  dropMl: 0.25,
  seconds: 45,
  at: Date.UTC(2026, 11, 26, 18, 5),
  gaps: [1.42, 1.4, 1.45, 1.41, 1.39, 1.43, 2.8, 1.42, 1.4, 1.44, 1.42, 1.41, 1.4],
};

test('a leak survives the trip through a link', () => {
  const back = decodeLeak(encodeLeak(leak));
  for (const key of ['place', 'perMinute', 'dropMl', 'seconds', 'at']) assert.equal(back[key], leak[key], key);
  assert.equal(back.gaps.length, 13);
  back.gaps.forEach((g, i) => assert.ok(Math.abs(g / leak.gaps[i] - 1) < 0.013, `${g} is not ${leak.gaps[i]}`));
});

test('the link stays short enough for an easy QR code', () => {
  for (const place of ['', 'Kitchen sink', 'W'.repeat(300), '漏水'.repeat(50), '🚰'.repeat(80)]) {
    const text = encodeLeak({ ...leak, place });
    assert.match(text, /^[\w-]+$/);
    assert.ok(text.length <= 140, `${text.length} characters`);
    assert.ok([...decodeLeak(text).place].length <= 60);
  }
});

test('only the last 13 gaps are kept, and bad ones are dropped', () => {
  const back = decodeLeak(encodeLeak({ ...leak, gaps: [NaN, -1, 0, ...Array(30).fill(2), 5] }));
  assert.equal(back.gaps.length, 13);
  assert.ok(Math.abs(back.gaps.at(-1) - 5) < 0.07);
});

test('numbers out of range are pulled back in', () => {
  const back = decodeLeak(encodeLeak({ place: 'x', perMinute: 1e9, dropMl: 99, seconds: -5, at: 9e15, gaps: [1e9, 0.0001] }));
  assert.deepEqual([back.perMinute, back.dropMl, back.seconds], [400, 1, 1]);
  assert.ok(back.at <= Date.now());
  assert.ok(back.gaps[0] < 60 && back.gaps[1] >= 0.1);
});

test('place names lose line breaks, control and direction characters', () => {
  assert.equal(cleanPlace('  Sink\n\t\u202e2\u0000 '), 'Sink 2');
  assert.equal(decodeLeak(encodeLeak({ ...leak, place: '<img src=x>' })).place, '<img src=x>'); // shown as text only
});

test('junk is never a leak and never throws', () => {
  const good = encodeLeak(leak);
  const junk = [undefined, null, '', '#', 'hello', '#%%%', 42, {}, 'A'.repeat(20), 'A'.repeat(5000), good.slice(1), good.slice(0, -3), `${good}AAAA`, '🚰'.repeat(20)];
  for (const j of junk) assert.equal(decodeLeak(j), null, String(j).slice(0, 30));
  let passed = 0;
  for (let i = 0; i < 3000; i++) {
    const text = Array.from({ length: 16 + (i % 100) }, () => 'ABCxyz019-_'[Math.floor(Math.random() * 11)]).join('');
    if (decodeLeak(text)) passed += 1;
  }
  assert.ok(passed < 5);
});

test('it reads the hash with or without the #', () => {
  assert.deepEqual(decodeLeak(`#${encodeLeak(leak)}`), decodeLeak(encodeLeak(leak)));
});
