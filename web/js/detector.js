// The live detector, without the mic or the page: sound in, labels and drips out.
//
// Two paths share the same audio. The model path turns Meyda's frames into the
// 38 numbers the recorder saves (same code, same 2-second length). The counting
// path looks for drips in overlapping frames.

import { BUFFER_SIZE, aggregate, framesNeeded } from './features.js';
import { FluxTracker, OnsetDetector, DripCounter } from './drips.js';
import { LabelSmoother } from './smoothing.js';

const RESYNC_S = 0.25; // later than this and sound was lost, not just delayed
const STALE_S = 1; // lose this much and the old window no longer describes now

export class Detector {
  // classify(vector) -> one chance per class, in the order of `classes`
  constructor({ Meyda, sampleRate, classes, classify, onTick, onDrip, onGap }) {
    this.sampleRate = sampleRate;
    this.classify = classify;
    this.onTick = onTick;
    this.onDrip = onDrip;
    this.onGap = onGap;
    this.window = framesNeeded(sampleRate);
    this.framesPerTick = Math.round(sampleRate / BUFFER_SIZE);
    this.tracker = new FluxTracker(Meyda, sampleRate);
    this.onsets = new OnsetDetector();
    this.counter = new DripCounter();
    this.smoother = new LabelSmoother(classes);
    this.now = null; // audio time in seconds
    this.startWindow();
  }

  startWindow() {
    this.rows = [];
    this.untilTick = this.window;
  }

  // samples: the next block of sound. clock: the audio clock at the end of it.
  pushAudio(samples, clock) {
    const seconds = samples.length / this.sampleRate;
    if (this.now === null) {
      this.now = clock - seconds;
      this.tracker.restart(this.now);
    }
    const lost = clock - (this.now + seconds);
    if (lost > RESYNC_S) {
      this.now += lost;
      this.tracker.restart(this.now);
      if (lost > STALE_S) {
        this.startWindow();
        this.smoother.reset();
        this.counter.setDripping(false, this.now);
      }
      this.onGap?.({ t: this.now, seconds: lost });
    }
    this.now += seconds;
    for (const frame of this.tracker.push(samples)) {
      const hit = this.onsets.push(frame);
      if (hit !== null && this.counter.onset(hit)) this.onDrip?.(hit);
    }
  }

  // values: one frame from features.js frameValues()
  pushFeatures(values) {
    this.rows.push(values);
    if (this.rows.length > this.window) this.rows.shift();
    this.untilTick -= 1;
    if (this.untilTick > 0) return;
    this.untilTick = this.framesPerTick;
    this.tick();
  }

  tick() {
    const probs = this.classify(aggregate(this.rows).vector);
    const { label, confidence } = this.smoother.push(probs);
    for (const t of this.counter.setDripping(label === 'drip', this.now)) this.onDrip?.(t);
    this.onTick?.({
      t: this.now,
      label,
      confidence,
      drips: this.counter.total,
      perMinute: label === 'drip' ? this.counter.perMinute(this.now) : null,
    });
  }
}
