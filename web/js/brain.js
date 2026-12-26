// The page's side of brain-worker.js.

export class Brain {
  constructor() {
    this.worker = new Worker(new URL('./brain-worker.js', import.meta.url), { type: 'module' });
    this.session = 0;
    this.waiting = new Map();
    this.worker.onmessage = ({ data }) => this.hear(data);
    this.worker.onerror = (e) => this.failed?.(new Error(e.message || 'The listening code didn’t start.'));
  }

  load(base) {
    return new Promise((resolve, reject) => {
      this.loaded = resolve;
      this.failed = reject;
      this.worker.postMessage({ type: 'load', base });
    });
  }

  hear({ type, session, ...data }) {
    if (type === 'ready') {
      this.failed = null; // from here on, errors are about listening
      return this.loaded(data.info);
    }
    if (type === 'error') return this.failed ? this.failed(new Error(data.message)) : this.onError?.(data.message);
    if (type === 'counted' || type === 'finished' || type === 'judged') {
      this.waiting.get(data.id)?.(type === 'judged' ? data.chances : data.drips);
      this.waiting.delete(data.id);
      return undefined;
    }
    if (session !== this.session) return undefined; // left over from before
    if (type === 'tick') this.onTick?.(data.tick);
    if (type === 'gap') this.onGap?.(data.gap);
    return undefined;
  }

  start(sampleRate) {
    this.session += 1;
    this.worker.postMessage({ type: 'start', session: this.session, sampleRate });
  }

  sound(samples, clock) {
    this.worker.postMessage({ type: 'sound', session: this.session, samples, clock }, [samples.buffer]);
  }

  reset() {
    this.worker.postMessage({ type: 'reset' });
  }

  // Everything has been heard: resolves after the last answer.
  finish() {
    const id = Math.random();
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.worker.postMessage({ type: 'finish', id });
    });
  }

  // How many drips fell between two moments, once everything sent so far has been heard.
  count(from, to) {
    const id = Math.random();
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.worker.postMessage({ type: 'count', id, from, to });
    });
  }

  // What does this sound like? 2 seconds at 32,000 samples a second in,
  // { drip, running, flush, quiet } out. The numbers add up to 1.
  judge(samples) {
    const id = Math.random();
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.worker.postMessage({ type: 'judge', id, samples });
    });
  }

  stop() {
    this.session += 1;
    this.worker.postMessage({ type: 'stop' });
  }
}
