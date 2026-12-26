// The page a tag's code opens. It shows the tag, and after the repair it checks
// by ear whether the dripping stopped: tap on, tap off, wait, then listen.

import './double-tap.js';
import { Brain } from './brain.js';
import { Mic } from './mic.js';
import { StayAwake } from './wakelock.js';
import { Wheels } from './wheels.js';
import { SPOUT } from './spout.js';
import { decodeLeak, linkFor } from './leak-link.js';
import { copy, gallonsOf, hangTag, newStrip, oldStrip, placeOr, resultPicture, sayRate, send, setPrint, stripPlan } from './tag.js';

const $ = (id) => document.getElementById(id);
const fast = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('fast');
const HEAR_TAP_S = fast ? 12 : 25; // how long to wait for running water
const LET_DRAIN_S = fast ? 4 : 18; // water left in the spout keeps dripping for a bit
const RUNNING = new Set(['running', 'flush']);
const LOST_S = 2; // a longer hole in the sound than this spoils the check

let leak = null;
let brain = null;
let ready = null; // the network, loading or loaded
let current = null; // the check going on now
const awake = new StayAwake({ navigator, document });

function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
}
const button = (text, onclick, className = 'btn') => el('button', { type: 'button', className, textContent: text, onclick });

// --- The tag

let hung = null;
function open() {
  current?.stop();
  leak = decodeLeak(location.hash);
  hung?.stop();
  document.querySelector('.tag-hang')?.remove();
  $('check').hidden = true;
  $('bad').hidden = !!leak;
  $('top').hidden = $('next').hidden = !leak;
  $('answer').replaceChildren();
  document.title = leak ? `${placeOr(leak)}: repair tag, Drip` : 'No tag here, Drip';
  setPrint(leak);
  if (leak) hung = hangTag($('stage'), leak);
}

// --- The check

const listenFor = () => (fast ? 14 : Math.round(Math.min(180, Math.max(60, 600 / leak.perMinute)))); // 10 of the old drips

function loadBrain() {
  if (!ready) {
    brain = new Brain();
    ready = brain.load(new URL('model/', location.href).href);
    ready.catch(() => {
      brain.stop();
      ready = null; // so the next tap tries again
    });
  }
  return ready;
}

const HEARS = { drip: 'dripping', running: 'running water', flush: 'running water', quiet: 'no water' };

// The parts of the screen that every step uses.
function screen() {
  const steps = el('ol', { className: 'check-steps', ariaHidden: 'true' }, el('li'), el('li'), el('li'));
  const title = el('h2');
  const note = el('p');
  const wheelBox = el('div', { hidden: true });
  const tap = el('div', { className: 'check-tap', ariaHidden: 'true', innerHTML: `<div>${SPOUT}<i></i></div>` });
  const hears = el('p', { className: 'plate check-hears', hidden: true });
  const said = el('div', { className: 'check-words', role: 'status' }, title, note);
  const foot = el('div', { className: 'check-foot' });
  const box = $('check');
  box.replaceChildren(steps, said, tap, el('div', { className: 'check-read' }, wheelBox, hears), foot);
  let wheels = null;
  $('top').hidden = $('next').hidden = true;
  box.hidden = false;
  scrollTo(0, 0);
  box.focus({ preventScroll: true });
  return {
    foot,
    // The drawn tap runs while the network hears the real one.
    tap(on) {
      tap.hidden = on === null;
      tap.classList.toggle('is-running', !!on);
    },
    step(n, words, more = '') {
      [...steps.children].forEach((li, i) => li.classList.toggle('is-on', i < n));
      if (title.textContent !== words) title.textContent = words;
      if (note.textContent !== more) note.textContent = more;
    },
    count(s) {
      wheelBox.hidden = s === null;
      if (s === null) return;
      wheels ??= new Wheels(wheelBox, { digits: s > 99 ? 3 : 2, red: 0 });
      wheels.set(Math.ceil(s));
    },
    recount() {
      wheels = null;
    },
    heard(label) {
      hears.hidden = !label;
      hears.dataset.heard = RUNNING.has(label) ? 'water' : label;
      hears.textContent = `I hear ${HEARS[label] ?? ''}`;
    },
  };
}

const leave = () => button('Back to the tag', backToTag, 'btn btn--line btn--small');
function backToTag() {
  current?.stop();
  $('check').hidden = true;
  $('top').hidden = $('next').hidden = false;
  scrollTo(0, 0);
  $('begin').focus();
}

async function begin() {
  current?.stop();
  hung?.stop();
  const ui = screen();
  let phase = 'loading';
  let since = null; // when this phase began, on the audio clock
  let lastWet = null;
  let end = null;
  let strip = null;
  let plan = null;
  let drips = [];
  let wetTicks = 0;
  let ticks = 0;
  let maybe = 0;
  const run = {
    stop() {
      if (phase === 'over') return;
      phase = 'over';
      brain?.stop();
      mic.stop();
      awake.off();
      if (current === run) current = null;
    },
  };
  current = run;

  function fail(words, more = '') {
    if (phase === 'over') return;
    run.stop();
    ui.step(0, words, more);
    ui.count(null);
    ui.heard(null);
    ui.tap(null);
    ui.foot.replaceChildren(el('div', { className: 'check-actions' }, button('Try again', begin), button('Back to the tag', backToTag, 'btn btn--line')));
  }

  const mic = new Mic({
    onSamples: (samples, clock) => phase !== 'loading' && phase !== 'over' && brain.sound(samples, clock),
    onLevel(_, clock) {
      // The sound's own clock moves the strip, so a hole lands where its drip was.
      if (phase !== 'listen') return;
      const now = Math.min(end - since, Math.max(0, clock - since));
      strip.feed(now, drips.map((t) => t - since));
      ui.count(end - since - now - 1e-6);
    },
    onPause: (paused) => paused && fail('Listening stopped.', 'The phone switched to something else. Keep this page open while Drip listens.'),
  });

  function listen(t) {
    phase = 'listen';
    since = t;
    const seconds = listenFor();
    end = t + seconds;
    brain.reset();
    plan = stripPlan(leak, seconds);
    strip = newStrip(plan);
    ui.tap(null);
    ui.recount();
    ui.foot.replaceChildren(strips(plan, strip, `Now, ${seconds} seconds`), leave());
    ui.step(3, 'Listening for drips.', 'Leave the faucet off and keep quiet. Each drip I hear punches a hole.');
  }

  function onTick(tick) {
    const wet = RUNNING.has(tick.label);
    ui.heard(tick.label);
    if (phase !== 'listen') ui.tap(wet);
    if (phase === 'tap') {
      since ??= tick.t;
      if (wet) {
        phase = 'off';
        since = lastWet = tick.t;
        ui.step(2, 'Now turn it off.', 'I can hear the faucet. Leave the phone where it is.');
      } else if (tick.t - since > HEAR_TAP_S) fail('I can’t hear the faucet. Hold the phone closer and try again.');
    } else if (phase === 'off') {
      if (wet) {
        lastWet = tick.t;
        ui.count(null);
        const long = tick.t - since > 30;
        ui.step(2, 'Now turn it off.', long ? 'I still hear running water. Turn the faucet all the way off, or wait for the toilet to fill.' : 'I can hear the faucet. Leave the phone where it is.');
      } else {
        const left = LET_DRAIN_S - (tick.t - lastWet);
        if (left <= 0) return listen(tick.t);
        ui.step(2, 'Let the last drops fall.', 'Water left in the spout can drip for a while. I start listening when this gets to zero.');
        ui.count(left);
      }
    } else if (phase === 'listen') {
      // The counter can change its mind about the newest drips, never the old ones.
      drips = [...drips.filter((d) => d < tick.t - 14), ...tick.recent].filter((d) => d >= since && d < end);
      ticks += 1;
      if (wet) wetTicks += 1;
      if (chanceOfDrip(tick) > 0.6) maybe += 1;
      if (tick.t >= end) {
        const seconds = Math.round(end - since);
        run.stop();
        show({ seconds, times: drips.map((d) => d - since), perMinute: tick.lastPerMinute, wet: wetTicks / ticks > 0.25, maybe }, plan);
      }
    }
    return undefined;
  }

  let classes = [];
  const chanceOfDrip = (tick) => tick.probs[classes.indexOf('drip')];
  awake.on();
  ui.step(0, 'Getting ready.', 'Hold the phone near the faucet. Say yes if it asks to use the microphone.');
  ui.foot.replaceChildren(leave());
  try {
    // The microphone first: phones only allow it straight after a tap.
    const [, info] = await Promise.all([mic.start(), loadBrain()]);
    if (phase === 'over') return mic.stop();
    classes = info.classes;
    brain.onTick = (tick) => phase !== 'over' && onTick(tick);
    brain.onGap = (gap) => gap.seconds > LOST_S && fail('Some of the sound got lost.', 'The phone was too busy to listen. Close other apps and try again.');
    brain.onError = () => fail('Drip stopped working.', 'Reload the page and try again.');
    brain.start(mic.sampleRate);
    phase = 'tap';
    ui.step(1, 'Turn the faucet on for 5 seconds.', 'This shows that the phone is close enough and the microphone works.');
  } catch (err) {
    fail('Drip can’t listen yet.', err?.code === 'nomic' ? 'No microphone was found. Open this tag on a phone, or plug a microphone in.' : err?.code ? err.message : 'The listening part didn’t load. Check your connection and try again.');
  }
  return undefined;
}

// --- The result

// What we may say. Three or more drips in a row is a drip that keeps coming
// back, so it's still dripping. One or two could be water left in the spout, a slow drip, or
// a knock that sounded like one, so we say the number and ask for another
// listen instead of a yes or no. The same if nothing was counted but the
// network kept thinking "drip", or if running water covered the sound.
export function verdict({ seconds, times, perMinute, wet, maybe }, was) {
  const n = times.length;
  if (n >= 3) {
    // The same measure as the old number, so the two can be compared.
    const now = perMinute > 0 ? perMinute : (60 * n) / seconds;
    return { tone: 'leak', words: `Still dripping: ${sayRate(now)} a minute, was ${sayRate(was)}.` };
  }
  if (wet) return { tone: 'unsure', words: 'I heard running water.', more: 'It would cover the sound of a drip. Turn everything off and listen again.' };
  if (n) return { tone: 'unsure', words: `${n === 1 ? 'One drip' : 'Two drips'} heard in ${seconds} seconds. It was ${sayRate(was)} a minute.`, more: 'That can be water left in the spout, or a slow drip. Wait a few minutes and listen again.' };
  if (maybe >= 3) return { tone: 'unsure', words: 'I’m not sure.', more: 'A few times I heard something like a drip, but not clearly enough to count it. Hold the phone closer and listen again.' };
  return { tone: 'clear', words: `No drip heard in ${seconds} seconds. It was ${sayRate(was)} a minute.`, more: 'If it was a slow drip, listen again tomorrow.' };
}

function strips(plan, fresh, caption) {
  const when = new Date(leak.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return el('div', { className: 'strips' }, el('p', { textContent: `${when}, before the repair` }), oldStrip(leak, plan), el('p', { textContent: caption }), fresh);
}

function show(result, plan) {
  const { tone, words, more = '' } = verdict(result, leak.perMinute);
  const { seconds, times } = result;
  const fresh = newStrip(plan);
  fresh.feed(seconds, times);
  const heading = el('h2', {}, ...words.split(/(?<=\.) /).map((line) => el('span', { textContent: `${line} ` })));
  const said = el('p', { role: 'status' });
  const picture = resultPicture(leak, { headline: words, dripping: tone === 'leak', seconds, times }).catch(() => null);
  const back = async () => {
    said.textContent = await send({ text: `${placeOr(leak)}: ${words} The tag:`, link: linkFor(leak), file: await picture });
  };
  const box = $('check');
  const top = el('div', { className: 'verdict', role: 'status' }, heading, el('p', { textContent: more, hidden: !more }));
  top.dataset.tone = tone;
  const actions = el('div', { className: 'check-actions' }, button('Send this back', back), button('Listen again', begin, 'btn btn--line'), leave());
  box.replaceChildren(
    top,
    el('div', { className: 'check-foot' }, strips(plan, fresh, `Now, ${seconds} seconds, ${times.length || (tone === 'clear' ? 'no' : 'no counted')} ${times.length === 1 ? 'drip' : 'drips'}`)),
    el('div', { className: 'check-foot' }, actions, said),
  );
  $('next').hidden = tone === 'clear';
  box.focus({ preventScroll: true });
}

// --- What to do next

let timer = 0;
function toiletTimer() {
  const minutes = el('div');
  const seconds = el('div');
  const face = el('div', { className: 'next-timer', hidden: true }, minutes, ':', seconds);
  const [m, s] = [minutes, seconds].map((box) => new Wheels(box, { digits: 2, red: 0 }));
  const said = el('p', { role: 'status' });
  const start = button('Start a 10-minute timer', () => {
    start.hidden = true;
    face.hidden = false;
    said.textContent = 'Keep this page open.';
    awake.on();
    const end = Date.now() + (fast ? 3 : 600) * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      m.set(Math.floor(left / 60));
      s.set(left % 60);
      if (left) return;
      clearInterval(timer);
      awake.off();
      said.textContent = 'Time is up. Look in the bowl. Is there color in it?';
    };
    tick();
    timer = setInterval(tick, 250);
  });
  return [start, face, said];
}

const p = (text) => el('p', { textContent: text });
const ANSWERS = {
  spout: () => [p('Turn off the water under the sink first. The usual cause is a worn washer or cartridge inside the handle.')],
  handle: () => [p('Turn off the water under the sink first. It is usually an O-ring or the packing nut under the handle.')],
  toilet: () => [p('Put a few drops of food coloring in the tank and wait 10 minutes without flushing. Color in the bowl means it leaks. A worn flapper is the usual cause.'), ...toiletTimer()],
  rent() {
    const text = `Hi, there is a dripping faucet${leak.place ? `: ${leak.place}` : ''}. A phone counted about ${sayRate(leak.perMinute)} drips a minute, which is roughly ${gallonsOf(leak)} gallons of water a year. Could you please repair it?`;
    const said = el('p', { role: 'status' });
    return [
      p('Send this to whoever looks after the building. Put it in writing so you have a record.'),
      el('blockquote', { textContent: text }),
      button('Send it with the tag', async () => (said.textContent = await send({ text, link: linkFor(leak) }))),
      button('Copy the words', async () => (said.textContent = await copy(`${text} ${linkFor(leak)}`, 'Copied.')), 'btn btn--line btn--small'),
      said,
    ];
  },
};

$('choices').addEventListener('click', (e) => {
  const name = e.target.closest('[data-next]')?.dataset.next;
  if (!name) return;
  clearInterval(timer);
  if (!current) awake.off();
  for (const b of $('choices').children) b.setAttribute('aria-expanded', String(b.dataset.next === name));
  $('answer').replaceChildren(...ANSWERS[name]());
});
$('begin').addEventListener('click', begin);
addEventListener('hashchange', open);
document.fonts.ready.then(open);
