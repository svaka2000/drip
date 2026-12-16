// Phase 3: live detection. Takes one frame of feature values at a time,
// labels the last 2 seconds once a second with the trained model, and counts
// drips only in seconds the model calls "drip". No DOM, so it runs in Node.
//
// Without a model it runs in count-only mode: every spike counts. That's
// enough to test the drip counter before you've trained anything, but it
// will also count taps and clicks, so don't film it as the real thing.

import { BASE_NAMES, BUFFER_SIZE, CLIP_SECONDS, aggregate, framesNeeded } from './features.js';
import { predict } from './model.js';
import { DripCounter, DripGate } from './counter.js';

export const FLUX_INDEX = BASE_NAMES.indexOf('flux');
export const LABEL_EVERY_SECONDS = 1;
export const MIN_CONFIDENCE = 0.6; // below this, show "not sure" and don't count

export class LiveDetector {
  constructor({ model = null, sampleRate, counterOpts = {} } = {}) {
    if (!(sampleRate > 0)) throw new Error('sampleRate is required');
    this.model = model;
    this.frameMs = (BUFFER_SIZE / sampleRate) * 1000;
    this.windowFrames = framesNeeded(sampleRate, CLIP_SECONDS, BUFFER_SIZE);
    this.stepFrames = framesNeeded(sampleRate, LABEL_EVERY_SECONDS, BUFFER_SIZE);
    this.counter = new DripCounter(counterOpts);
    this.gate = new DripGate();
    this.frames = [];
    this.frameIndex = 0;
    this.sinceLabel = 0;
    this.last = { label: null, confidence: 0, sure: false };
  }

  get countOnly() {
    return !this.model;
  }

  // Feed one frame (an array in BASE_NAMES order). Returns a label result
  // on the frames where a new label was made, otherwise null.
  push(values) {
    const tMs = this.frameIndex * this.frameMs;
    this.frameIndex += 1;
    if (this.counter.push(values[FLUX_INDEX], tMs)) this.gate.spike(tMs);

    this.frames.push(values);
    if (this.frames.length > this.windowFrames) this.frames.shift();
    this.sinceLabel += 1;
    if (this.sinceLabel < this.stepFrames) return null;

    const windowMs = this.sinceLabel * this.frameMs;
    this.sinceLabel = 0;
    if (this.countOnly) {
      this.gate.decide(true, windowMs);
      this.last = { label: 'count only', confidence: 1, sure: true };
      return this.last;
    }
    if (this.frames.length < this.windowFrames) {
      // Still filling the first 2 seconds: hold the spikes, don't count them.
      this.gate.decide(false, windowMs);
      return null;
    }
    const { label, confidence } = predict(this.model, aggregate(this.frames).vector);
    const sure = confidence >= MIN_CONFIDENCE;
    this.gate.decide(sure && label === 'drip', windowMs);
    this.last = { label, confidence, sure };
    return this.last;
  }

  get count() {
    return this.gate.count;
  }

  rate() {
    return this.gate.rate();
  }

  setSensitivity(s) {
    this.counter.setSensitivity(s);
  }

  resetCount() {
    this.gate.reset();
  }
}

// Percent difference between the app's count and a count by hand.
export function percentOff(appCount, handCount) {
  if (!(handCount > 0)) return null;
  return (Math.abs(appCount - handCount) / handCount) * 100;
}
