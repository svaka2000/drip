// Runs on the phone's audio thread, so no sound is lost while the page is busy.
// Hands over blocks of samples with the time each one ended.

const BLOCK = 2048;

class Tap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(BLOCK);
    this.at = 0;
  }

  process([input]) {
    const x = input[0];
    if (!x) return true;
    for (let i = 0; i < x.length; i++) {
      this.block[this.at++] = x[i];
      if (this.at === BLOCK) {
        const samples = this.block;
        this.port.postMessage({ samples, clock: currentTime + (i + 1) / sampleRate }, [samples.buffer]);
        this.block = new Float32Array(BLOCK);
        this.at = 0;
      }
    }
    return true;
  }
}

registerProcessor('drip-tap', Tap);
