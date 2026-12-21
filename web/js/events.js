// Turns the once-a-second label into a list of events with times, spots
// phantom flushes, and adds up a night. Pure logic: the page does the saving.
// Times are milliseconds, like Date.now().

import { DEFAULT_DROP_ML, ML_PER_GALLON, gallonsPerYear } from './gallons.js';

export const PHANTOM_RUN_MS = 10_000; // running this long...
export const PHANTOM_LOOKBACK_MS = 120_000; // ...with no flush in the time before it

const TYPES = ['drip', 'running', 'flush'];
const MERGE_MS = 5_000; // the same sound again this soon is the same event
const MIN_RUNNING_MS = 3_000;
const MIN_DRIPS = 3;
const MAX_STEP_MS = 5_000; // no news for longer than this means the phone slept
const SHORT_NIGHT_MS = 10 * 60_000;

const isBlip = (e) =>
  (e.type === 'running' && e.end - e.start < MIN_RUNNING_MS) || (e.type === 'drip' && e.drips < MIN_DRIPS);

export class EventLog {
  // lastFlush, heardSince and dripsSoFar carry over what was heard before this log began.
  constructor({ startedAt, phantomAlert = true, lastFlush = -Infinity, heardSince = startedAt, dripsSoFar = 0 }) {
    this.startedAt = startedAt;
    this.phantomAlert = phantomAlert;
    this.lastFlush = lastFlush;
    this.heardSince = heardSince;
    this.lastSeen = startedAt;
    this.endedAt = null;
    this.listenedMs = 0;
    this.gaps = [];
    this.events = [];
    this.open = null; // the event still going on
    this.lastDrips = dripsSoFar;
    this.rate = { sum: 0, n: 0 };
  }

  // Call about once a second. `drips` is the running total.
  // Returns { changed, phantom }: phantom is the event that just set off the alert.
  step({ now, label, drips = 0, perMinute = null }) {
    let changed = false;
    if (now - this.lastSeen > MAX_STEP_MS) {
      this.gaps.push({ start: this.lastSeen, end: now });
      this.close(this.lastSeen);
      changed = true;
    } else {
      this.listenedMs += now - this.lastSeen;
    }
    this.lastSeen = now;

    const type = TYPES.includes(label) ? label : null;
    if (this.open && this.open.type !== type) {
      this.close(now);
      changed = true;
    }
    this.dropBlip(type, now);
    if (type && !this.open) {
      this.begin(type, now);
      changed = true;
    }

    const e = this.open;
    const newDrips = drips >= this.lastDrips ? drips - this.lastDrips : drips; // the user can reset the count
    this.lastDrips = drips;
    let phantom = null;
    if (e) {
      e.end = now;
      if (type === 'flush') this.lastFlush = now;
      if (type === 'drip') {
        e.drips += newDrips;
        if (Number.isFinite(perMinute)) {
          this.rate.sum += perMinute;
          this.rate.n += 1;
          e.perMinute = this.rate.sum / this.rate.n;
        }
      }
      if (
        type === 'running' &&
        this.phantomAlert &&
        !e.phantom &&
        now - e.start >= PHANTOM_RUN_MS &&
        this.lastFlush < e.start - PHANTOM_LOOKBACK_MS
      ) {
        e.phantom = true;
        e.heardFor = e.start - this.heardSince;
        phantom = e;
        changed = true;
      }
    }
    return { changed, phantom };
  }

  begin(type, now) {
    const last = this.events.at(-1);
    if (last?.type === type && now - last.end <= MERGE_MS) {
      this.open = last;
      return;
    }
    this.open = { type, start: now, end: now };
    if (type === 'drip') Object.assign(this.open, { drips: 0, perMinute: null });
    this.rate = { sum: 0, n: 0 };
    this.events.push(this.open);
  }

  close(at) {
    if (!this.open) return;
    this.open.end = at;
    if (this.open.type === 'flush') this.lastFlush = at;
    this.open = null;
  }

  // A blip is only dropped once it can no longer grow into a real event.
  dropBlip(nextType, now) {
    const last = this.events.at(-1);
    if (this.open || !last || !isBlip(last)) return;
    const canGrow = now - last.end <= MERGE_MS && (nextType === null || nextType === last.type);
    if (!canGrow) this.events.pop();
  }

  end(now) {
    this.close(Math.min(now, this.lastSeen + MAX_STEP_MS));
    this.dropBlip(null, Infinity);
    this.endedAt = now;
  }

  toJSON() {
    const { startedAt, lastSeen, endedAt, listenedMs, gaps, events } = this;
    return { version: 1, startedAt, lastSeen, endedAt, listenedMs, gaps, events };
  }
}

const isSpan = (e) => e && typeof e === 'object' && Number.isFinite(e.start) && Number.isFinite(e.end);

const MAX_NIGHTS = 7;

function parse(json) {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export const parseSession = (json) => readSession(parse(json));

// Saved text -> nights, oldest first.
export function parseNights(json) {
  const list = parse(json);
  return Array.isArray(list) ? list.map(readSession).filter(Boolean) : [];
}

// Adds a night to the saved text, or updates it if it's already there.
export function saveNight(json, log) {
  const list = parse(json);
  const others = (Array.isArray(list) ? list : []).filter((n) => readSession(n) && n.startedAt !== log.startedAt);
  return JSON.stringify([...others, log].slice(-MAX_NIGHTS));
}

export function forgetNight(json, startedAt) {
  const list = parse(json);
  return JSON.stringify((Array.isArray(list) ? list : []).filter((n) => n?.startedAt !== startedAt));
}

// Checks a saved session. One with no end was cut off: the battery died, or
// the page was closed.
function readSession(s) {
  if (s?.version !== 1 || !Number.isFinite(s.startedAt) || !Number.isFinite(s.lastSeen)) return null;
  const interrupted = !Number.isFinite(s.endedAt);
  return {
    startedAt: s.startedAt,
    endedAt: interrupted ? s.lastSeen : s.endedAt,
    interrupted,
    listenedMs: Number.isFinite(s.listenedMs) ? s.listenedMs : 0,
    gaps: Array.isArray(s.gaps) ? s.gaps.filter(isSpan) : [],
    events: Array.isArray(s.events) ? s.events.filter((e) => isSpan(e) && TYPES.includes(e.type)) : [],
  };
}

const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const length = (e) => e.end - e.start;

export function summarize(session, dropMl = DEFAULT_DROP_ML) {
  const of = (type) => session.events.filter((e) => e.type === type);
  const drip = of('drip');
  const running = of('running');
  const timed = drip.filter((e) => Number.isFinite(e.perMinute));
  const timedMs = sum(timed, length);
  const perMinute = timedMs > 0 ? sum(timed, (e) => e.perMinute * length(e)) / timedMs : null;
  const total = sum(drip, (e) => e.drips ?? 0);
  return {
    listenedMs: session.listenedMs,
    missedMs: sum(session.gaps, length),
    drips: {
      total,
      ms: sum(drip, length),
      perMinute,
      gallonsHeard: (total * dropMl) / ML_PER_GALLON,
      gallonsPerYear: gallonsPerYear(perMinute, dropMl),
    },
    running: { count: running.length, ms: sum(running, length), longestMs: Math.max(0, ...running.map(length)) },
    flushes: of('flush').length,
    phantoms: running.filter((e) => e.phantom),
  };
}

export function headline({ listenedMs, phantoms, drips }) {
  if (phantoms.length) {
    const times = phantoms.length === 1 ? 'once' : `${phantoms.length} times`;
    return `Water ran ${times} with no flush.`;
  }
  if (drips.total) return 'Something was dripping.';
  if (listenedMs < SHORT_NIGHT_MS) return `Drip only listened for ${formatDuration(listenedMs)}.`;
  return 'No leaks heard.';
}

export function formatDuration(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  if (min < 10 && s % 60) return `${min} min ${s % 60} s`;
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}
