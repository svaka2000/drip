// Made-up sounds for testing without a mic. Never used for real detection,
// and nothing measured on these says how Drip does on real water.
//
// Used by the unit tests, by train/fake_clips.js, and by the detector page
// when the URL has ?source=test&scene=drip60:20,quiet:8,running:15

export function rng(seed = 1) {
  let s = Math.max(1, Math.floor(seed) % 2147483647);
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function noise(n, amp, rand, smooth = 0) {
  // smooth 0 = white hiss, closer to 1 = duller rumble
  const out = new Float32Array(n);
  let y = 0;
  const gain = Math.sqrt((1 + smooth) / (1 - smooth)); // keep loudness the same
  for (let i = 0; i < n; i++) {
    y = smooth * y + (1 - smooth) * (rand() * 2 - 1);
    out[i] = y * gain * amp;
  }
  return out;
}

function mix(into, from, at = 0) {
  for (let i = 0; i < from.length && at + i < into.length; i++) if (at + i >= 0) into[at + i] += from[i];
  return into;
}

// One drip: a tiny splash, then the short ring of an air bubble.
function plink(sampleRate, amp, rand, pitch) {
  const out = new Float32Array(Math.round(sampleRate * 0.12));
  const freq = pitch ?? 900 + rand() * 1800;
  const ring = sampleRate * (0.006 + rand() * 0.014);
  const splash = sampleRate * 0.0015;
  for (let i = 0; i < out.length; i++) {
    const chirp = 1 + (0.15 * i) / out.length;
    out[i] =
      amp * Math.exp(-i / ring) * Math.sin((2 * Math.PI * freq * chirp * i) / sampleRate) +
      amp * 0.6 * Math.exp(-i / splash) * (rand() * 2 - 1);
  }
  return out;
}

// The echo a hard, tiled room adds. `rt60` is the seconds it takes to fade by 60 dB.
function tail(sampleRate, amp, rt60, rand) {
  const out = noise(Math.round(sampleRate * rt60), amp, rand, 0.5);
  for (let i = 0; i < out.length; i++) out[i] *= Math.exp((-6.91 * i) / (sampleRate * rt60));
  return out;
}

// Returns the samples and the exact time of every drip, so a count can be checked.
// pitch: give every drip the same note, in Hz.
// echo: seconds of tiled-room echo after each drip.
// jitter: how uneven the gaps are. splash: a second, quieter plink after some drips.
export function drips({ perMinute, seconds, sampleRate = 48000, amp = 0.12, jitter = 0.08, splash = 0.4, pitch, echo = 0, background, seed = 1 }) {
  const rand = rng(seed * 7919);
  const n = Math.round(seconds * sampleRate);
  const samples = background ? background.slice(0, n) : noise(n, 0.004, rand);
  const gap = 60 / perMinute;
  const times = [];
  for (let k = 0; ; k++) {
    const t = (k + 0.5 + (rand() * 2 - 1) * jitter) * gap;
    if (t >= seconds - 0.1) break;
    times.push(t);
    const loud = amp * (0.7 + rand() * 0.6);
    const at = Math.round(t * sampleRate);
    mix(samples, plink(sampleRate, loud, rand, pitch), at);
    if (echo) mix(samples, tail(sampleRate, loud * 0.3, echo, rand), at + Math.round(sampleRate * 0.005));
    if (rand() < splash) mix(samples, plink(sampleRate, loud * 0.4, rand, pitch), at + Math.round(sampleRate * (0.03 + rand() * 0.06)));
  }
  return { samples, times };
}

export function quiet({ seconds, sampleRate = 48000, amp = 0.004, seed = 1 }) {
  return noise(Math.round(seconds * sampleRate), amp, rng(seed * 104729));
}

// A fan: dull rumble plus mains hum.
export function fan({ seconds, sampleRate = 48000, amp = 0.012, seed = 1 }) {
  const out = noise(Math.round(seconds * sampleRate), amp, rng(seed * 15485863), 0.9);
  for (let i = 0; i < out.length; i++) out[i] += amp * 0.5 * Math.sin((2 * Math.PI * 120 * i) / sampleRate);
  return out;
}

// Talking, roughly: buzzy syllables about four times a second, with pauses.
export function talking({ seconds, sampleRate = 48000, amp = 0.05, seed = 1 }) {
  const rand = rng(seed * 32452843);
  const out = quiet({ seconds, sampleRate, seed });
  let t = 0.1;
  while (t < seconds) {
    const len = 0.12 + rand() * 0.15;
    const pitch = 110 + rand() * 120;
    const formant = 500 + rand() * 1500;
    const n = Math.round(len * sampleRate);
    const loud = amp * (0.5 + rand());
    const word = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const env = Math.sin((Math.PI * i) / n) ** 2;
      let v = 0;
      for (let h = 1; h <= 14; h++) {
        const f = pitch * h;
        v += (Math.sin((2 * Math.PI * f * i) / sampleRate) / h) * Math.exp(-(((f - formant) / 700) ** 2));
      }
      word[i] = loud * env * v;
    }
    mix(out, word, Math.round(t * sampleRate));
    t += len + 0.02 + (rand() < 0.2 ? 0.5 + rand() * 0.6 : rand() * 0.1);
  }
  return out;
}

export function running({ seconds, sampleRate = 48000, amp = 0.06, seed = 1 }) {
  const rand = rng(seed * 49979687);
  const out = noise(Math.round(seconds * sampleRate), amp, rand, 0.35);
  const wobble = 3 + rand() * 4;
  for (let i = 0; i < out.length; i++) out[i] *= 1 + 0.12 * Math.sin((2 * Math.PI * wobble * i) / sampleRate);
  return out;
}

export function flush({ seconds, sampleRate = 48000, amp = 0.35, seed = 1 }) {
  const n = Math.round(seconds * sampleRate);
  const rand = rng(seed * 67867967);
  const out = noise(n, amp, rand, 0.82);
  const gurgle = 5 + rand() * 3;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.4) * (0.65 + 0.35 * Math.sin(2 * Math.PI * gurgle * t));
    out[i] *= env;
  }
  return out;
}

// "drip60:20,quiet:8,running:15" -> [{ name, seconds }]
export function parseScene(text) {
  return String(text)
    .split(',')
    .map((part) => {
      const [name, secs] = part.trim().split(':');
      const seconds = Number(secs ?? 10);
      if (!/^(drip\d{1,3}|quiet|fan|talking|running|flush)$/.test(name) || !(seconds > 0 && seconds <= 600)) {
        throw new Error(`Unknown test scene: ${part}`);
      }
      return { name, seconds };
    });
}

export function renderScene(text, sampleRate = 48000) {
  const parts = parseScene(text).map(({ name, seconds }, i) => {
    const o = { seconds, sampleRate, seed: i + 3 };
    if (name.startsWith('drip')) return drips({ ...o, perMinute: Number(name.slice(4)) }).samples;
    return { quiet, fan, talking, running, flush }[name](o);
  });
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
