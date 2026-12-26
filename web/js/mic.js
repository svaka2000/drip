// Sound in: the microphone, or one of the sample recordings.
// Nothing is recorded, saved or sent anywhere.

const BLOCK = 2048;

// Drip hears a recording this many seconds before you do. The page can then
// let each drop land exactly on its sound. A microphone gets no such head start.
const AHEAD_S = 4;

export class MicError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class Mic {
  // onSamples(samples, clock), onLevel(rms, clock), onPause(paused),
  // onFed() once a recording has been heard to its end, onEnd() once it has played out
  constructor({ onSamples, onLevel, onPause, onFed, onEnd }) {
    Object.assign(this, { onSamples, onLevel, onPause, onFed, onEnd });
  }

  get sampleRate() {
    return this.ctx?.sampleRate;
  }

  // The moment on the audio clock that is coming out of the speaker right now.
  get now() {
    return this.ctx ? this.ctx.currentTime - (this.playing ? this.ctx.outputLatency || 0 : 0) : null;
  }

  // Call from a tap: phones only allow sound after one. `recording` is the
  // address of a sample to play instead of listening.
  async start({ recording = null } = {}) {
    if (!recording && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)) {
      throw new MicError('insecure', 'The microphone only works on https:// or localhost pages.');
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    // Lets an iPhone play a recording with its ring switch on silent. The microphone needs 'auto'.
    if (navigator.audioSession) navigator.audioSession.type = recording ? 'playback' : 'auto';
    const ctx = new AC();
    this.ctx = ctx;
    const awake = ctx.resume(); // before any await, while we still have the tap
    const watch = () => ctx.addEventListener('statechange', () => {
      if (this.ctx === ctx) this.onPause?.(ctx.state !== 'running');
    });
    try {
      if (recording) {
        const [sound] = await Promise.all([this.fromFile(recording), awake]);
        if (this.ctx === ctx) this.play(sound);
        watch();
        return;
      }
      if (!ctx.audioWorklet) throw new MicError('old', 'This browser is too old to listen. Update it and try again.');
      const [source] = await Promise.all([this.fromMic(), ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url)), awake]);
      this.source = source;
    } catch (err) {
      await this.stop();
      throw err;
    }

    this.tap = new AudioWorkletNode(ctx, 'drip-tap', { numberOfOutputs: 0 });
    this.tap.port.onmessage = ({ data: { samples, clock } }) => this.ctx === ctx && this.hand(samples, clock);
    this.source.connect(this.tap);
    watch();
  }

  hand(samples, clock) {
    let sum = 0;
    for (const v of samples) sum += v * v;
    this.onLevel?.(Math.sqrt(sum / samples.length), clock);
    this.onSamples?.(samples, clock);
  }

  // Play a recording out loud, handing it over a little ahead of the sound.
  play(sound) {
    const { ctx } = this;
    const from = ctx.currentTime + 0.1;
    this.playing = true;
    this.source = ctx.createBufferSource();
    this.source.buffer = sound;
    this.source.connect(ctx.destination);
    this.source.onended = () => this.ctx === ctx && this.onEnd?.();
    this.source.start(from);
    const x = sound.getChannelData(0);
    let at = 0;
    const feed = () => {
      if (this.ctx !== ctx) return clearInterval(timer);
      const upTo = Math.min(x.length, (ctx.currentTime - from + AHEAD_S) * ctx.sampleRate);
      for (; at + BLOCK <= upTo; at += BLOCK) this.hand(x.slice(at, at + BLOCK), from + (at + BLOCK) / ctx.sampleRate);
      if (at + BLOCK <= x.length) return undefined;
      clearInterval(timer);
      return this.onFed?.();
    };
    const timer = setInterval(feed, 50);
    feed();
  }

  async fromMic() {
    try {
      // Phones clean up voices by default, which erases quiet drips and the
      // hiss of a refilling toilet. So turn all of that off.
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
    } catch (err) {
      if (err?.name === 'NotReadableError') throw new MicError('busy', 'The microphone didn’t start. Close other apps that use it, then try again.');
      const blocked = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
      throw blocked
        ? new MicError('blocked', 'Microphone access was blocked. Allow it in your browser settings, then reload.')
        : new MicError('nomic', 'No microphone was found. You can still press “Hear a leak”.');
    }
    this.stream.getTracks().forEach((t) => t.addEventListener('ended', () => this.onPause?.(true)));
    return this.ctx.createMediaStreamSource(this.stream);
  }

  async fromFile(url) {
    const res = await fetch(url).catch(() => ({ ok: false }));
    if (!res.ok) throw new MicError('file', 'That recording didn’t load. Check your connection and try again.');
    return this.ctx.decodeAudioData(await res.arrayBuffer());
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
