import { Rhythm } from '../../web/js/rhythm.js';
import { loadMeyda } from '../../train/offline.js';

const Meyda = loadMeyda();

// All the drips in one short recording.
export function countDrips(samples, sampleRate) {
  const r = new Rhythm(Meyda, sampleRate);
  r.push(samples, 0);
  return r.find(0);
}
