import { readFileSync } from 'node:fs';

// Reads a mono 16-bit WAV file.
export function readWav(path) {
  const b = readFileSync(new URL(`../../${path}`, import.meta.url));
  let at = 12;
  let sampleRate = 0;
  while (at < b.length) {
    const id = b.toString('ascii', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (id === 'fmt ') sampleRate = b.readUInt32LE(at + 12);
    if (id === 'data') {
      const n = Math.min(size, b.length - at - 8) >> 1;
      return { sampleRate, samples: Float32Array.from({ length: n }, (_, i) => b.readInt16LE(at + 8 + i * 2) / 32768) };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error(`${path} has no sound in it`);
}
