// Sound in: the microphone, or one of the sample recordings.
// Nothing is recorded, saved or sent anywhere.

export class MicError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class Mic {
  // onSamples(samples, clock), onLevel(rms), onPause(paused), onEnd()
  constructor({ onSamples, onLevel, onPause, onEnd }) {
    Object.assign(this, { onSamples, onLevel, onPause, onEnd });
  }

  get sampleRate() {
    return this.ctx?.sampleRate;
  }

  // Call from a tap: phones only allow sound after one. `recording` is the
  // address of a sample to play instead of listening.
  async start({ recording = null } = {}) {
    if (!recording && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)) {
      throw new MicError('insecure', 'The microphone only works on https:// or localhost pages.');
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;
    const awake = ctx.resume(); // before any await, while we still have the tap
    try {
      if (!ctx.audioWorklet) throw new MicError('old', 'This browser is too old to listen. Update it and try again.');
      const [source] = await Promise.all([
        recording ? this.fromFile(recording) : this.fromMic(),
        ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url)),
        awake,
      ]);
      this.source = source;
    } catch (err) {
      await this.stop();
      throw err;
    }

    this.tap = new AudioWorkletNode(ctx, 'drip-tap', { numberOfOutputs: 0 });
    this.tap.port.onmessage = ({ data: { samples, clock } }) => {
      if (this.ctx !== ctx) return;
      let sum = 0;
      for (const v of samples) sum += v * v;
      this.onLevel?.(Math.sqrt(sum / samples.length), clock);
      this.onSamples?.(samples, clock);
    };
    this.source.connect(this.tap);
    ctx.addEventListener('statechange', () => {
      if (this.ctx === ctx) this.onPause?.(ctx.state !== 'running');
    });
    if (recording) {
      this.source.connect(ctx.destination); // let people hear it too
      this.source.onended = () => this.ctx === ctx && this.onEnd?.();
      this.source.start();
    }
  }

  async fromMic() {
    try {
      // Phones clean up voices by default, which erases quiet drips and the
      // hiss of a refilling toilet. So turn all of that off.
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
    } catch (err) {
      const blocked = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
      throw blocked
        ? new MicError('blocked', 'Microphone access was blocked. Allow it in your browser settings, then reload.')
        : new MicError('nomic', 'No microphone was found. You can still try a recording below.');
    }
    this.stream.getTracks().forEach((t) => t.addEventListener('ended', () => this.onPause?.(true)));
    return this.ctx.createMediaStreamSource(this.stream);
  }

  async fromFile(url) {
    const res = await fetch(url);
    if (!res.ok) throw new MicError('file', 'That recording didn’t load. Check your connection and try again.');
    const node = this.ctx.createBufferSource();
    node.buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
    return node;
  }

  resume() {
    return this.ctx?.resume();
  }

  async stop() {
    const { ctx } = this;
    this.ctx = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (ctx && ctx.state !== 'closed') await ctx.close();
  }
}
