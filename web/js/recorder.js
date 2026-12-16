// Mic -> Meyda -> per-frame values -> one feature vector per clip.
// Audio is analyzed in memory and thrown away. Nothing is uploaded or saved.

import { BUFFER_SIZE, N_MFCC, MEYDA_FEATURES, frameValues, aggregate, framesNeeded } from './features.js';

export class MicError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class Recorder {
  // onFrame(values) gets every frame's feature values (see features.js
  // BASE_NAMES). The live listener uses it; the recorder page doesn't.
  constructor({ onLevel, onFrame } = {}) {
    this.onLevel = onLevel;
    this.onFrameValues = onFrame;
    this.capture = null;
    this.prevAmp = null;
  }

  get sampleRate() {
    return this.ctx?.sampleRate;
  }

  // Call from a tap/click handler: phones only allow audio after a user gesture.
  async start({ test = false } = {}) {
    const Meyda = globalThis.Meyda;
    if (!Meyda) throw new MicError('meyda', 'The audio library did not load. Check your connection and reload.');
    if (!test && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)) {
      throw new MicError('insecure', 'The microphone only works on https:// or localhost pages.');
    }

    // Create and resume the context before any await, while we still have the tap.
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    const resumed = this.ctx.resume();

    if (test) {
      this.source = makeTestSource(this.ctx);
    } else {
      try {
        // Phone browsers clean up voice by default. That filtering would
        // erase quiet drips and the hiss of a refilling toilet, so turn it off.
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
        });
      } catch (err) {
        await this.ctx.close();
        this.ctx = null;
        const blocked = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
        throw new MicError(
          blocked ? 'blocked' : 'nomic',
          blocked
            ? 'Microphone access was blocked. Allow it in your browser settings, then reload.'
            : 'No microphone was found.',
        );
      }
      this.source = this.ctx.createMediaStreamSource(this.stream);
    }
    await resumed;

    this.analyzer = Meyda.createMeydaAnalyzer({
      audioContext: this.ctx,
      source: this.source,
      bufferSize: BUFFER_SIZE,
      numberOfMFCCCoefficients: N_MFCC,
      featureExtractors: MEYDA_FEATURES,
      callback: (f) => this.onFrame(f),
    });
    this.analyzer.start();
  }

  onFrame(f) {
    const values = frameValues(f, this.prevAmp);
    this.prevAmp = f.amplitudeSpectrum ? Float32Array.from(f.amplitudeSpectrum) : null;
    this.onLevel?.(f.rms);
    this.onFrameValues?.(values);

    const c = this.capture;
    if (!c) return;
    c.frames.push(values);
    c.onProgress?.(c.frames.length / c.target);
    if (c.frames.length >= c.target) {
      this.capture = null;
      c.resolve(aggregate(c.frames));
    }
  }

  // Resolves with { vector, frames } after `seconds` of audio, or null if cancelled.
  record(seconds, onProgress) {
    if (!this.ctx) return Promise.reject(new MicError('off', 'Turn on the microphone first.'));
    if (this.capture) return Promise.reject(new MicError('busy', 'Already recording.'));
    return new Promise((resolve) => {
      this.capture = { frames: [], target: framesNeeded(this.ctx.sampleRate, seconds, BUFFER_SIZE), resolve, onProgress };
    });
  }

  cancel() {
    const c = this.capture;
    this.capture = null;
    c?.resolve(null);
  }
}

// Fake input for testing without a mic (?source=test): faint noise plus
// a sharp click every half second, looped.
function makeTestSource(ctx) {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(1, sr * 2, sr);
  const d = buf.getChannelData(0);
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < d.length; i++) d[i] = (rand() * 2 - 1) * 0.02;
  for (let k = 0; k < 4; k++) {
    const start = Math.floor((k * sr) / 2);
    for (let i = 0; i < 600; i++) d[start + i] += Math.exp(-i / 80) * 0.8 * Math.sin(i * 0.55);
  }
  const node = ctx.createBufferSource();
  node.buffer = buf;
  node.loop = true;
  node.start();
  return node;
}
