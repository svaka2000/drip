// The thinking, off the main thread: network, rhythm and drip count.

import '../vendor/meyda-5.6.3.min.js';
import { Detector } from './detector.js';
import { loadNetwork } from './network.js';

let network = null;
let detector = null;
let queue = Promise.resolve();

const say = (type, data) => self.postMessage({ type, ...data });

const jobs = {
  async load({ base }) {
    network = await loadNetwork(base);
    say('ready', { info: network.info });
  },
  start({ session, sampleRate }) {
    detector = new Detector({
      Meyda: globalThis.Meyda,
      sampleRate,
      classes: network.info.classes,
      classify: network.classify,
      onTick: (tick) => say('tick', { session, tick }),
      onGap: (gap) => say('gap', { session, gap }),
    });
    detector.session = session;
  },
  async sound({ session, samples, clock }) {
    if (detector?.session === session) await detector.pushAudio(samples, clock);
  },
  async finish({ id }) {
    await detector?.finish();
    say('finished', { id });
  },
  reset() {
    detector?.book.reset(detector.now ?? 0);
  },
  // One answer for one piece of sound: 2 seconds at 32,000 samples a second.
  async judge({ id, samples }) {
    const chances = await network.classify(samples);
    say('judged', { id, chances: Object.fromEntries(network.info.classes.map((c, i) => [c, chances[i]])) });
  },
  count({ id, from, to }) {
    say('counted', { id, drips: detector?.book.countBetween(from, to) ?? 0 });
  },
  stop() {
    detector = null;
  },
};

// One at a time and in order, so slow phones fall behind instead of mixing sounds up.
self.onmessage = ({ data }) => {
  queue = queue.then(() => jobs[data.type](data)).catch((err) => say('error', { message: err?.message ?? String(err) }));
};
