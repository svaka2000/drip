// Keeps the screen on while Drip listens. Browsers drop the lock whenever the
// page is hidden, so it is requested again when the page comes back.
// Status: 'off', 'on', 'lost' (refused or dropped), 'unsupported'.

export class StayAwake {
  constructor({ navigator, document, onChange } = {}) {
    this.navigator = navigator;
    this.document = document;
    this.onChange = onChange;
    this.wanted = false;
    this.lock = null;
    this.asking = null;
    this.status = 'off';
    document.addEventListener('visibilitychange', () => {
      if (this.wanted && document.visibilityState === 'visible') this.ask();
    });
  }

  set(status) {
    if (status === this.status) return;
    this.status = status;
    this.onChange?.(status);
  }

  async on() {
    this.wanted = true;
    await this.ask();
  }

  async off() {
    this.wanted = false;
    await this.asking;
    const lock = this.lock;
    this.lock = null;
    await lock?.release().catch(() => {});
    this.set('off');
  }

  ask() {
    if (!this.navigator.wakeLock) {
      this.set('unsupported');
      return Promise.resolve();
    }
    if (this.lock) return Promise.resolve();
    this.asking ??= this.request().finally(() => (this.asking = null));
    return this.asking;
  }

  async request() {
    try {
      const lock = await this.navigator.wakeLock.request('screen');
      this.lock = lock;
      lock.addEventListener('release', () => {
        if (this.lock === lock) this.lock = null;
        if (this.wanted) this.set('lost');
      });
      this.set('on');
    } catch {
      this.set('lost'); // low battery, or the page was hidden
    }
  }
}
