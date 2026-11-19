// Turns Meyda's per-frame features into one fixed-length vector per clip.
// The recorder (training data) and the live detector both use this file,
// so the numbers the model trains on match the numbers it sees live.

export const CLIP_SECONDS = 2;
export const BUFFER_SIZE = 1024;
export const N_MFCC = 13;

// What we ask Meyda for. We compute spectral flux ourselves from
// amplitudeSpectrum, because Meyda 5.6.3's spectralFlux extractor is broken
// (it writes an undeclared variable and reads negative array indexes).
export const MEYDA_FEATURES = ['mfcc', 'rms', 'zcr', 'spectralCentroid', 'spectralFlatness', 'amplitudeSpectrum'];

export const BASE_NAMES = [
  ...Array.from({ length: N_MFCC }, (_, i) => `mfcc${i}`),
  'rms',
  'zcr',
  'centroid',
  'flatness',
  'flux',
];

const RMS = N_MFCC;
const FLUX = N_MFCC + 4;

export const FEATURE_NAMES = [
  ...BASE_NAMES.map((n) => `${n}_mean`),
  ...BASE_NAMES.map((n) => `${n}_std`),
  'rms_max',
  'flux_max',
];

// How much the spectrum grew since the last frame. Sharp sounds like a drip
// hitting a sink make big jumps; steady sounds like running water don't.
export function spectralFlux(amp, prevAmp) {
  if (!amp || !prevAmp || amp.length !== prevAmp.length) return 0;
  let sum = 0;
  for (let i = 0; i < amp.length; i++) {
    const d = amp[i] - prevAmp[i];
    if (d > 0) sum += d;
  }
  return sum;
}

// One frame from Meyda -> one value per BASE_NAMES entry, always in that order.
export function frameValues(f, prevAmp) {
  const mfcc = Array.from({ length: N_MFCC }, (_, i) => (f.mfcc && i < f.mfcc.length ? f.mfcc[i] : NaN));
  return [
    ...mfcc,
    f.rms,
    f.zcr,
    f.spectralCentroid,
    f.spectralFlatness,
    spectralFlux(f.amplitudeSpectrum, prevAmp),
  ];
}

// Many frames -> mean and std of each base feature, plus the loudest rms
// and flux. Non-finite values (Meyda returns NaN for pure silence) are skipped.
export function aggregate(frames) {
  const n = BASE_NAMES.length;
  const means = new Array(n).fill(0);
  const stds = new Array(n).fill(0);
  const maxes = new Array(n).fill(0);

  for (let j = 0; j < n; j++) {
    const vals = [];
    for (const fr of frames) {
      const v = fr[j];
      if (Number.isFinite(v)) vals.push(v);
    }
    if (!vals.length) continue;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
    means[j] = mean;
    stds[j] = Math.sqrt(variance);
    maxes[j] = Math.max(...vals);
  }

  return { vector: [...means, ...stds, maxes[RMS], maxes[FLUX]], frames: frames.length };
}

export function framesNeeded(sampleRate, seconds = CLIP_SECONDS, bufferSize = BUFFER_SIZE) {
  return Math.ceil((seconds * sampleRate) / bufferSize);
}
