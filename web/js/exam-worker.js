// One pupil. It loads the same network the app uses and answers one clip at a time.

import { loadNetwork } from './network.js';

let network = null;
let queue = Promise.resolve();

const jobs = {
  async load({ base, files }) {
    network = await loadNetwork(base, files);
    self.postMessage({ type: 'ready', classes: network.info.classes });
  },
  async ask({ i, samples }) {
    self.postMessage({ type: 'answer', i, chances: await network.classify(samples) });
  },
};

self.onmessage = ({ data }) => {
  queue = queue.then(() => jobs[data.type](data)).catch((err) => self.postMessage({ type: 'error', message: err?.message ?? String(err) }));
};
