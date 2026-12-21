import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StayAwake } from '../web/js/wakelock.js';

// Stand-ins for the browser's wake lock and page visibility.
function browser({ refuse = false } = {}) {
  const locks = [];
  const doc = new EventTarget();
  doc.visibilityState = 'visible';
  const nav = {
    wakeLock: {
      async request(type) {
        assert.equal(type, 'screen');
        if (refuse || doc.visibilityState !== 'visible') throw new Error('NotAllowedError');
        const lock = new EventTarget();
        lock.released = false;
        lock.release = async () => {
          if (lock.released) return;
          lock.released = true;
          lock.dispatchEvent(new Event('release'));
        };
        locks.push(lock);
        return lock;
      },
    },
  };
  const show = async (state) => {
    doc.visibilityState = state;
    if (state === 'hidden') await locks.at(-1)?.release(); // browsers release it themselves
    doc.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r));
  };
  return { nav, doc, locks, show };
}

test('asks for the lock and reports it', async () => {
  const { nav, doc, locks } = browser();
  const seen = [];
  const awake = new StayAwake({ navigator: nav, document: doc, onChange: (s) => seen.push(s) });
  await awake.on();
  assert.equal(locks.length, 1);
  assert.equal(seen.at(-1), 'on');
});

test('asks again when the page comes back', async () => {
  const { nav, doc, locks, show } = browser();
  const awake = new StayAwake({ navigator: nav, document: doc });
  await awake.on();
  await show('hidden');
  assert.equal(awake.status, 'lost');
  await show('visible');
  assert.equal(locks.length, 2);
  assert.equal(awake.status, 'on');
});

test('does not ask again after being switched off', async () => {
  const { nav, doc, locks, show } = browser();
  const awake = new StayAwake({ navigator: nav, document: doc });
  await awake.on();
  await awake.off();
  assert.equal(locks[0].released, true);
  assert.equal(awake.status, 'off');
  await show('hidden');
  await show('visible');
  assert.equal(locks.length, 1);
});

test('switching on twice keeps one lock', async () => {
  const { nav, doc, locks } = browser();
  const awake = new StayAwake({ navigator: nav, document: doc });
  await Promise.all([awake.on(), awake.on()]);
  await awake.on();
  assert.equal(locks.filter((l) => !l.released).length, 1);
});

test('says so when the phone has no wake lock or refuses it', async () => {
  const none = new StayAwake({ navigator: {}, document: new EventTarget() });
  await none.on();
  assert.equal(none.status, 'unsupported');
  const { nav, doc } = browser({ refuse: true });
  const refused = new StayAwake({ navigator: nav, document: doc });
  await refused.on();
  assert.equal(refused.status, 'lost');
});
