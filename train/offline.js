// Runs the browser's sound code in Node, on arrays of samples instead of a mic.
// It loads the same vendored Meyda file and the same features.js as the phone,
// so these numbers match what the recorder and the detector compute.

import { readFileSync } from 'node:fs';
import { BUFFER_SIZE, N_MFCC, MEYDA_FEATURES, frameValues } from '../web/js/features.js';

export function loadMeyda() {
  const code = readFileSync(new URL('../web/vendor/meyda-5.6.3.min.js', import.meta.url), 'utf8');
  const mod = { exports: {} };
  new Function('module', 'exports', code)(mod, mod.exports);
  const Meyda = mod.exports.default ?? mod.exports;
  Meyda.numberOfMFCCCoefficients = N_MFCC;
  return Meyda;
}

// Samples -> one row of frameValues per 1,024 samples, like Recorder.onFrame.
export function featureFrames(samples, sampleRate, Meyda = loadMeyda()) {
  Meyda.bufferSize = BUFFER_SIZE;
  Meyda.sampleRate = sampleRate;
  const rows = [];
  let prev = null;
  for (let i = 0; i + BUFFER_SIZE <= samples.length; i += BUFFER_SIZE) {
    const f = Meyda.extract(MEYDA_FEATURES, samples.slice(i, i + BUFFER_SIZE));
    rows.push(frameValues(f, prev));
    prev = Float32Array.from(f.amplitudeSpectrum);
  }
  return rows;
}
