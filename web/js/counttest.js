// The 60-second check: the app counts, you count by hand, and it compares.
// Times are seconds on the audio clock, the same clock the drips are timed on.

import { percentDifference } from './gallons.js';

export const LEAD_S = 3; // time to look up from the phone
export const TEST_S = 60;
export const GOAL_PERCENT = 10;

const SETTLE_S = 0.5; // a drip is confirmed a moment after it lands
const MAX_LOST_S = 1;
const MAX_HAND_COUNT = 1000;

export class CountTest {
  constructor(now) {
    this.start = now + LEAD_S;
    this.end = this.start + TEST_S;
    this.lost = 0;
    this.app = null;
  }

  at(now) {
    if (now < this.start) return { phase: 'ready', left: Math.ceil(this.start - now) };
    if (now < this.end) return { phase: 'counting', left: Math.ceil(this.end - now) };
    return { phase: now < this.end + SETTLE_S ? 'settling' : 'answer', left: 0 };
  }

  // Drip missed `seconds` of sound, ending at `t`.
  gap(t, seconds) {
    if (t > this.start && t - seconds < this.end) this.lost += seconds;
  }

  get spoiled() {
    return this.lost > MAX_LOST_S;
  }

  // Call once the phase reaches 'answer'. Later drips can't change the number.
  lockIn(counter) {
    this.app ??= counter.countBetween(this.start, this.end);
  }

  finish(handText) {
    const hand = Number(String(handText ?? '').trim() || NaN);
    if (!Number.isInteger(hand) || hand < 1 || hand > MAX_HAND_COUNT) {
      return { ok: false, message: 'Type how many drips you counted, as a whole number.' };
    }
    const diff = percentDifference(this.app, hand);
    return { ok: true, result: { app: this.app, hand, diff, within10: Math.abs(diff) <= GOAL_PERCENT } };
  }
}
