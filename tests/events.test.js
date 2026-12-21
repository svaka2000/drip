import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventLog, parseSession, parseNights, saveNight, summarize, headline, formatDuration } from '../web/js/events.js';

const T0 = Date.UTC(2026, 11, 22, 7, 0, 0);
const S = 1000;

// play(log, [['quiet', 5], ['running', 12]]) steps once a second, like the detector.
// While dripping it adds one drip a second.
function play(log, script, from = T0) {
  let now = from;
  let drips = play.drips ?? 0;
  const alerts = [];
  for (const [label, seconds] of script) {
    for (let i = 0; i < seconds; i++) {
      now += S;
      if (label === 'drip') drips += 1;
      const { phantom } = log.step({ now, label, drips, perMinute: label === 'drip' ? 60 : null });
      if (phantom) alerts.push(phantom);
    }
  }
  play.drips = drips;
  return { now, alerts };
}
const fresh = (opts) => {
  play.drips = 0;
  return new EventLog({ startedAt: T0, ...opts });
};

test('each sound becomes one event with a start and an end', () => {
  const log = fresh();
  play(log, [['quiet', 5], ['running', 20], ['quiet', 10], ['drip', 30], ['quiet', 10]]);
  assert.deepEqual(log.events.map((e) => e.type), ['running', 'drip']);
  const [run, drip] = log.events;
  assert.equal(run.start, T0 + 6 * S);
  assert.equal(run.end - run.start, 20 * S);
  assert.equal(drip.drips, 30);
  assert.equal(drip.perMinute, 60);
});

test('quiet and "not sure yet" are not events', () => {
  const log = fresh();
  play(log, [[null, 5], ['quiet', 60]]);
  assert.equal(log.events.length, 0);
});

test('a short break does not split one sound into two events', () => {
  const log = fresh();
  play(log, [['running', 20], ['quiet', 3], ['running', 20], ['quiet', 30], ['running', 20], ['quiet', 9]]);
  assert.equal(log.events.length, 2);
});

test('blips are dropped: running under 3 seconds, or fewer than 3 drips', () => {
  const log = fresh();
  play(log, [['quiet', 5], ['running', 2], ['quiet', 20], ['drip', 2], ['quiet', 20]]);
  assert.equal(log.events.length, 0);
});

test('a flush is kept however short it is', () => {
  const log = fresh();
  play(log, [['quiet', 5], ['flush', 1], ['quiet', 20]]);
  assert.deepEqual(log.events.map((e) => e.type), ['flush']);
});

// ---------- phantom flush ----------

test('running for 10 seconds with no flush raises one phantom alert', () => {
  const log = fresh();
  assert.equal(play(log, [['quiet', 130], ['running', 9]]).alerts.length, 0);
  const { alerts } = play(log, [['running', 60]], T0 + 139 * S);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].start, T0 + 131 * S);
  assert.equal(log.events[0].phantom, true);
});

test('a refill after a flush is normal', () => {
  const log = fresh();
  const { alerts } = play(log, [['quiet', 10], ['flush', 6], ['running', 60], ['quiet', 40], ['running', 15]]);
  assert.equal(alerts.length, 0);
});

test('a flush more than 2 minutes earlier does not explain running water', () => {
  const log = fresh();
  const { alerts } = play(log, [['flush', 6], ['quiet', 121], ['running', 15]]);
  assert.equal(alerts.length, 1);
});

test('running that stops and starts within a few seconds still adds up to 10', () => {
  const log = fresh();
  const { alerts } = play(log, [['quiet', 5], ['running', 6], ['quiet', 2], ['running', 6]]);
  assert.equal(alerts.length, 1);
});

test('the alert says how long Drip had been listening', () => {
  const log = fresh();
  const { alerts } = play(log, [['quiet', 30], ['running', 15]]);
  assert.equal(alerts[0].heardFor, 31 * S); // the running started on second 31
});

test('switching the alert off stops it', () => {
  const log = fresh({ phantomAlert: false });
  assert.equal(play(log, [['quiet', 130], ['running', 60]]).alerts.length, 0);
  assert.equal(log.events[0].phantom, undefined);
});

test('a flush just before night mode started still counts', () => {
  const log = fresh({ lastFlush: T0 - 20 * S });
  assert.equal(play(log, [['running', 30]]).alerts.length, 0);
});

test('drips counted before the log began are not added to it', () => {
  const log = new EventLog({ startedAt: T0, dripsSoFar: 42 });
  for (let i = 1; i <= 10; i++) log.step({ now: T0 + i * S, label: 'drip', drips: 42 + i, perMinute: 60 });
  assert.equal(log.events[0].drips, 10);
});

// ---------- time not listening ----------

test('if the phone slept, the gap is recorded and not counted as listening', () => {
  const log = fresh();
  play(log, [['quiet', 60], ['running', 30]]);
  play(log, [['running', 30]], T0 + 3690 * S);
  assert.equal(log.gaps.length, 1);
  assert.ok(Math.abs(log.gaps[0].end - log.gaps[0].start - 3600 * S) <= 2 * S);
  assert.ok(Math.abs(log.listenedMs - 120 * S) <= 2 * S);
  // the sound before the gap ended at the gap
  assert.equal(log.events[0].end, T0 + 90 * S);
  assert.equal(log.events.length, 2);
});

// ---------- saving ----------

test('a session survives being saved and loaded', () => {
  const log = fresh();
  const { now } = play(log, [['quiet', 20], ['drip', 20], ['quiet', 10]]);
  log.end(now);
  const back = parseSession(JSON.stringify(log));
  assert.deepEqual(back.events, log.events);
  assert.equal(back.endedAt, now);
  assert.equal(back.interrupted, false);
});

test('a session cut off by a crash ends when Drip was last heard from', () => {
  const log = fresh();
  const { now } = play(log, [['quiet', 20], ['drip', 20]]);
  const back = parseSession(JSON.stringify(log));
  assert.equal(back.interrupted, true);
  assert.equal(back.endedAt, now);
});

test('missing or broken saved data is ignored', () => {
  for (const bad of [null, '', '{', '[]', '{"version":9}', '{"version":1,"startedAt":"x"}']) {
    assert.equal(parseSession(bad), null, String(bad));
  }
  const odd = parseSession(JSON.stringify({ version: 1, startedAt: 1, lastSeen: 5, listenedMs: 4, gaps: null, events: [null, { type: 'ghost' }, { type: 'flush', start: 2, end: 3 }] }));
  assert.equal(odd.events.length, 1);
  assert.deepEqual(odd.gaps, []);
});

test('starting a new night keeps the earlier ones, up to seven', () => {
  let saved = null;
  for (let day = 0; day < 9; day++) {
    const log = new EventLog({ startedAt: T0 + day * 86400 * S });
    log.step({ now: log.startedAt + S, label: 'quiet' });
    saved = saveNight(saved, log);
    saved = saveNight(saved, log); // saving the same night again updates it
  }
  const nights = parseNights(saved);
  assert.equal(nights.length, 7);
  assert.equal(nights.at(-1).startedAt, T0 + 8 * 86400 * S);
  assert.deepEqual(parseNights('not json'), []);
  assert.deepEqual(parseNights('[null, 3]'), []);
});

// ---------- morning summary ----------

test('the summary adds up the night', () => {
  const log = fresh();
  const { now } = play(log, [
    ['quiet', 130], ['running', 40], ['quiet', 300], ['drip', 120], ['quiet', 60],
    ['flush', 6], ['running', 50], ['quiet', 100],
  ]);
  log.end(now);
  const s = summarize(parseSession(JSON.stringify(log)), 0.25);
  assert.equal(s.listenedMs, 806 * S);
  assert.equal(s.drips.total, 120);
  assert.equal(s.drips.perMinute, 60);
  assert.ok(Math.abs(s.drips.gallonsPerYear - 2082.7) < 0.1);
  assert.ok(Math.abs(s.drips.gallonsHeard - (120 * 0.25) / 3785.41) < 1e-9);
  assert.equal(s.running.count, 2);
  assert.equal(s.running.ms, 90 * S);
  assert.equal(s.running.longestMs, 50 * S);
  assert.equal(s.flushes, 1);
  assert.equal(s.phantoms.length, 1);
});

test('the average speed gives longer drips more weight', () => {
  const s = summarize({
    startedAt: 0, endedAt: 400 * S, listenedMs: 400 * S, gaps: [],
    events: [
      { type: 'drip', start: 0, end: 300 * S, drips: 150, perMinute: 30 },
      { type: 'drip', start: 300 * S, end: 400 * S, drips: 150, perMinute: 90 },
    ],
  });
  assert.equal(s.drips.perMinute, 45);
});

test('the headline names the most important thing heard', () => {
  const base = { listenedMs: 8 * 3600 * S, phantoms: [], drips: { total: 0 }, flushes: 0 };
  assert.match(headline(base), /no leaks/i);
  assert.match(headline({ ...base, drips: { total: 400 } }), /dripping/i);
  assert.match(headline({ ...base, phantoms: [1, 2], drips: { total: 400 } }), /ran 2 times with no flush/i);
  assert.match(headline({ ...base, phantoms: [1] }), /ran once with no flush/i);
  assert.match(headline({ ...base, listenedMs: 60 * S }), /only listened/i);
});

test('durations read like a person would say them', () => {
  assert.equal(formatDuration(35 * S), '35 s');
  assert.equal(formatDuration(95 * S), '1 min 35 s');
  assert.equal(formatDuration(720 * S), '12 min');
  assert.equal(formatDuration((7 * 3600 + 42 * 60 + 10) * S), '7 h 42 min');
});
