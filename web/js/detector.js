// The live detector, without the mic or the page: sound in, answers out.
//
// Once a second it asks the network what the last 2 seconds sound like. While
// the answer is "drip", it also asks Rhythm how many drips there were.

import { to32k } from './resample.js';
import { Rhythm } from './rhythm.js';
import { DripBook } from './drip-book.js';
import { LabelSmoother } from './smoothing.js';

const WINDOW_S = 2;
const EVERY_S = 1;
const LOOKBACK_S = 5; // a drip is named a few seconds after it starts
const COUNT_WINDOW_S = 22;
const RESYNC_S = 0.25; // later than this and sound was lost, not just delayed

export class Detector {
  // classify(2 seconds of 32,000 Hz sound) -> promise of one chance per class
  constructor({ Meyda, sampleRate, classes, classify, onTick, onGap }) {
    this.sampleRate = sampleRate;
    this.classify = classify;
    this.onTick = onTick;
    this.onGap = onGap;
    this.rhythm = new Rhythm(Meyda, sampleRate);
    this.book = new DripBook();
    this.smoother = new LabelSmoother(classes);
    this.now = null; // seconds on the audio clock
    this.fresh();
  }

  fresh() {
    this.recent = new Float32Array(Math.round(WINDOW_S * this.sampleRate));
    this.filled = 0;
    this.nextTick = null;
    this.dripFrom = null;
  }

  // samples: the next piece of sound. clock: the audio clock at the end of it.
  async pushAudio(samples, clock) {
    const seconds = samples.length / this.sampleRate;
    this.now ??= clock - seconds;
    const lost = clock - (this.now + seconds);
    if (Math.abs(lost) > RESYNC_S) {
      this.now += lost;
      this.fresh();
      this.rhythm.clear();
      this.smoother.reset();
      this.onGap?.({ t: this.now, seconds: Math.max(0, lost) });
    }
    this.rhythm.push(samples, this.now);
    this.now += seconds;
    const n = this.recent.length;
    this.recent.copyWithin(0, samples.length);
    this.recent.set(samples.length > n ? samples.subarray(-n) : samples, Math.max(0, n - samples.length));
    this.filled += samples.length;
    if (this.filled < n) return;
    this.nextTick ??= this.now;
    if (this.now < this.nextTick) return;
    this.nextTick = Math.max(this.nextTick + EVERY_S, this.now);
    await this.tick();
  }

  // The sound is over: one last answer, so the final drip gets counted.
  async finish() {
    if (this.nextTick !== null) await this.tick();
  }

  async tick() {
    const t = this.now;
    const probs = await this.classify(to32k(this.recent, this.sampleRate));
    const { label, confidence } = this.smoother.push(probs);
    if (label === 'drip') {
      this.dripFrom ??= t - LOOKBACK_S;
      this.book.update(this.rhythm.find(Math.max(this.dripFrom, t - COUNT_WINDOW_S)), t);
    } else {
      this.dripFrom = null;
    }
    this.onTick?.({
      t,
      label,
      confidence,
      probs,
      drips: this.book.total,
      recent: this.book.since(t - 14),
      perMinute: label === 'drip' ? this.book.lastPerMinute : null,
      lastPerMinute: this.book.lastPerMinute,
      beat: label === 'drip' ? this.book.beat : null,
    });
  }
}
