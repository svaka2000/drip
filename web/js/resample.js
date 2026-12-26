// The network was trained on sound at 32,000 samples a second. Phone mics run
// at 48,000 or 44,100, so this converts without adding false pitches.

const TO = 32000;
const SIDE = 16; // how many neighboring samples on each side shape a new one

const kernels = new Map();

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// One small filter for each position a new sample can fall between old ones.
function kernelFor(rate) {
  if (kernels.has(rate)) return kernels.get(rate);
  const d = gcd(TO, rate);
  const up = TO / d;
  const down = rate / d;
  const cutoff = Math.min(1, TO / rate) * 0.95;
  const half = Math.ceil(SIDE / cutoff);
  const phases = Array.from({ length: up }, (_, p) => {
    const w = new Float32Array(2 * half);
    let sum = 0;
    for (let k = 0; k < w.length; k++) {
      const x = k - half + 1 - p / up;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x * cutoff) / (Math.PI * x * cutoff);
      w[k] = sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / (half + 1)));
      sum += w[k];
    }
    return w.map((v) => v / sum);
  });
  const made = { up, down, half, phases };
  kernels.set(rate, made);
  return made;
}

export function to32k(samples, rate) {
  if (rate === TO) return Float32Array.from(samples);
  const { up, down, half, phases } = kernelFor(rate);
  const out = new Float32Array(Math.floor((samples.length * TO) / rate));
  for (let i = 0; i < out.length; i++) {
    const at = i * down;
    const base = Math.floor(at / up) - half + 1;
    const w = phases[at % up];
    let v = 0;
    for (let k = 0; k < w.length; k++) {
      const s = samples[base + k];
      if (s !== undefined) v += s * w[k];
    }
    out[i] = v;
  }
  return out;
}
