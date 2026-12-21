// The recorder's microphone, kept running. It uses the recorder's own start()
// and frame code, so the detector hears exactly what the training clips heard.

import { BUFFER_SIZE } from './features.js';
import { Recorder } from './recorder.js';

export class Listener extends Recorder {
  // onSamples(samples, clock): raw sound, for counting drips
  // onValues(values): one frame of features, for the model
  // onPause(paused): the phone paused the mic, for example for a call
  constructor({ onSamples, onValues, onPause, onLevel }) {
    super({ onLevel });
    this.onSamples = onSamples;
    this.onValues = onValues;
    this.onPause = onPause;
  }

  async start({ test = false, scene = null } = {}) {
    await super.start({ test });
    const { ctx } = this;
    this.capture = { frames: [], target: Infinity }; // a recording that never ends
    if (test && scene) await this.playScene(scene);

    this.tap = ctx.createScriptProcessor(BUFFER_SIZE, 1, 1);
    this.tap.onaudioprocess = (e) => {
      this.onSamples?.(e.inputBuffer.getChannelData(0), e.playbackTime || ctx.currentTime);
    };
    this.source.connect(this.tap);
    this.tap.connect(ctx.destination); // stays silent, but browsers only run connected nodes

    ctx.addEventListener('statechange', () => {
      if (this.ctx === ctx) this.onPause?.(ctx.state !== 'running');
    });
    this.stream?.getTracks().forEach((t) => t.addEventListener('ended', () => this.onPause?.(true)));
  }

  onFrame(f) {
    super.onFrame(f);
    const values = this.capture?.frames.pop();
    if (values) this.onValues?.(values);
  }

  // Swap the recorder's test sound for a made-up scene (?source=test&scene=drip60:20,quiet:8).
  async playScene(scene) {
    const { renderScene } = await import('./test-sounds.js');
    const samples = renderScene(scene, this.ctx.sampleRate);
    const buffer = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
    buffer.copyToChannel(samples, 0);
    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    this.source.stop();
    this.source = node;
    this.analyzer.setSource(node);
    node.start();
  }

  resume() {
    return this.ctx?.resume();
  }

  async stop() {
    const { ctx } = this;
    if (!ctx) return;
    this.ctx = null;
    this.capture = null;
    this.analyzer.stop();
    this.tap.onaudioprocess = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    await ctx.close();
  }
}
