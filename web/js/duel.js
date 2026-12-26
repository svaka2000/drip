// "Count it yourself": ten seconds of a real leak, and a pad to tap for every
// drip. Afterwards the sound is drawn, with the visitor's taps, every sudden
// sound and the drips lined up under it, and it can be played at quarter speed.
//
// mountDuel(el) builds it inside el. A 'duel-start' event bubbles from el
// whenever it starts to make sound, so the page can stop any other sound.
// The numbers come from data/duel.json (see train/make_duel.js).

const READY_S = 2; // "Get ready" before the recording starts
const EARLY_S = 0.6; // the pad opens this long before it, because the first drip comes fast
const REACT_S = 0.2; // people tap about this long after they hear a drip
const SLOW = 0.25;
const ZOOM_S = 0.7; // to zoom in or out of the picture
const LOUDER = 2; // the recording peaks at under half of full volume

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

// What to say about the visitor's count.
export function verdict(taps, really, first) {
  const off = taps - really;
  if (taps === 0) return 'No taps came through. If you heard nothing, turn your sound up and try again.';
  if (off === 0) return 'You got every one. Your ears skip the splashes, and that is the part I had to teach Drip.';
  if (Math.abs(off) === 1) return `So close. You were off by one, and my first version was off by ${first - really}.`;
  if (off < 0) return `You missed ${-off}. They come at a steady beat, so it gets easier once you feel it.`;
  if (taps < first) return `You counted ${off} extra. Splashes sound a lot like drips, and they fooled my first version too.`;
  return `You counted ${off} extra. That is what my first version did: it heard ${first}, because it counted the splashes.`;
}

// The part of the recording on screen, in seconds. The line crosses to 30% of
// the way over, then the picture slides under it until the end.
export function viewAt(pos, span, seconds, paged = false) {
  const from = paged ? Math.floor(pos / span) * span : pos - span * 0.3;
  return { from: clamp(from, 0, seconds - span), span };
}

const SAUCER = `<svg class="duel-saucer" viewBox="0 0 400 250" aria-hidden="true" focusable="false">
  <path d="M200 0c26 44 44 66 44 92a44 44 0 0 1-88 0c0-26 18-48 44-92z" />
  <path d="M0 176h400c-18 40-62 58-110 58H110C62 234 18 216 0 176z" /><rect x="118" y="230" width="164" height="20" />
</svg>`;

const HTML = `
  <div class="duel-play">
    <div class="duel-pad duel-pad--rest">
      <p class="duel-ask">Tap for every drip you hear.</p>
      ${SAUCER}
      <div>
        <button class="btn duel-go" type="button">Play 10 seconds</button>
        <p class="duel-small">It’s a real leak dripping into a saucer. Turn your sound on.<span class="duel-keys"> You can use the space bar.</span></p>
      </div>
    </div>
    <button class="duel-pad duel-pad--live" type="button" aria-label="Tap for every drip you hear" hidden>
      <span class="duel-bar"><i></i></span>
      <span class="duel-big" aria-hidden="true"></span>
      <span class="duel-under" aria-hidden="true"></span>
    </button>
    <p class="duel-foot"><button class="btn btn--line btn--small duel-quit" type="button" hidden>Stop</button></p>
  </div>
  <div class="duel-result" hidden>
    <p class="duel-score" tabindex="-1"></p>
    <p class="duel-verdict"></p>
    <figure class="duel-figure">
      <canvas class="duel-wave" role="img"></canvas>
      <div class="duel-row"><p>You <b class="duel-you"></b></p><canvas aria-hidden="true"></canvas></div>
      <div class="duel-row"><p>Every sudden sound <b class="duel-all"></b> <span class="duel-red"></span></p><canvas aria-hidden="true"></canvas></div>
      <div class="duel-row"><p>Drip <b class="duel-drip"></b></p><canvas aria-hidden="true"></canvas></div>
      <i class="duel-line" hidden></i>
    </figure>
    <div class="duel-buttons">
      <button class="btn duel-slow" type="button">Play it at quarter speed</button>
      <button class="btn btn--line duel-again" type="button">Try again</button>
    </div>
    <p class="duel-note">At quarter speed you can see that one drip is a tick, a hit and a splash. The sound is lower because it’s slowed down, and I turned up the quiet parts so you can hear them.</p>
    <p class="duel-why"></p>
    <p class="duel-credit"></p>
  </div>
  <p class="duel-status" role="status"></p>`;

export function mountDuel(el) {
  el.classList.add('duel');
  el.insertAdjacentHTML('beforeend', HTML);
  const $ = (name) => el.querySelector(`.duel-${name}`);
  const [play, rest, pad, bar, big, under, go, quit, result, figure, line, slow, again, status] = [
    'play', 'pad--rest', 'pad--live', 'bar i', 'big', 'under', 'go', 'quit', 'result', 'figure', 'line', 'slow', 'again', 'status',
  ].map($);
  const canvases = [...figure.querySelectorAll('canvas')];
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  let ctx;
  let duel; // the numbers in duel.json
  let loading;
  let sound; // the decoded recording
  let node; // what is playing now
  let mode = 'rest'; // rest, loading, ready, live, result, slow
  let run = 0; // goes up with every start and stop, so late answers can be ignored
  let startAt = 0; // on the audio clock
  let clock = null; // { offset, last }: a smooth copy of the audio clock
  let taps = [];
  let zoom = 0; // 0 shows all ten seconds, 1 is zoomed in
  let pos = null; // where the line is, in seconds of the recording
  let shown = 0; // when the result came up
  let painted = 0;

  // Fetched once the section is near, so the sound starts soon after the tap.
  function fetchAll() {
    loading ??= Promise.all([
      fetch(new URL('../data/duel.json', import.meta.url)).then((r) => (r.ok ? r.json() : Promise.reject(new Error('duel.json')))),
      fetch(new URL('../samples/saucer-drip.wav', import.meta.url)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('recording')))),
    ]).catch((error) => {
      loading = null;
      throw error;
    });
    return loading;
  }
  new IntersectionObserver((seen, watcher) => {
    if (!seen.some((s) => s.isIntersecting)) return;
    watcher.disconnect();
    fetchAll().catch(() => {}); // the tap tries again, and says so if it fails
  }, { rootMargin: '600px' }).observe(el);

  // The moment being heard right now. The audio clock moves in small jumps and
  // runs ahead of the speaker, so take off the delay and smooth it.
  function heard() {
    const raw = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
    const now = performance.now() / 1000;
    if (!clock || Math.abs(raw - now - clock.offset) > 0.1) clock = { offset: raw - now, last: -Infinity };
    clock.offset += (raw - now - clock.offset) * 0.06;
    clock.last = Math.max(clock.last, now + clock.offset);
    return clock.last;
  }

  function startSound(rate, wait) {
    node = ctx.createBufferSource();
    node.buffer = sound;
    node.playbackRate.value = rate;
    const volume = ctx.createGain();
    startAt = ctx.currentTime + wait;
    const end = startAt + duel.seconds / rate;
    volume.gain.value = LOUDER;
    volume.gain.setValueAtTime(LOUDER, end - 0.05);
    volume.gain.linearRampToValueAtTime(0, end);
    node.connect(volume);
    if (rate === 1) volume.connect(ctx.destination);
    else {
      // At quarter speed, bring the quiet parts up so the splashes can be heard.
      const lift = ctx.createDynamicsCompressor();
      lift.threshold.value = -45;
      lift.ratio.value = 5;
      lift.attack.value = 0.002;
      lift.release.value = 0.12;
      volume.connect(lift).connect(ctx.destination);
    }
    node.start(startAt, 0, duel.seconds);
    clock = null;
    el.dispatchEvent(new CustomEvent('duel-start', { bubbles: true }));
  }

  function stopSound() {
    run += 1;
    try {
      node?.stop();
    } catch {} // it had not started
    node = null;
    if (navigator.audioSession) navigator.audioSession.type = 'auto';
  }

  // Must be called straight from a tap, or phones refuse to make sound.
  async function getReady() {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    // Lets an iPhone play this with its ring switch on silent.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    const awake = ctx.resume();
    const [numbers, file] = await fetchAll();
    duel = numbers;
    sound ??= await ctx.decodeAudioData(file.slice(0));
    await awake;
  }

  function show(next) {
    mode = next;
    const live = mode === 'ready' || mode === 'live';
    const done = mode === 'result' || mode === 'slow';
    play.hidden = done;
    result.hidden = !done;
    rest.hidden = live;
    pad.hidden = !live;
    quit.hidden = !live;
    go.disabled = mode === 'loading';
    go.textContent = mode === 'loading' ? 'Loading the recording' : 'Play 10 seconds';
    slow.textContent = mode === 'slow' ? 'Stop' : 'Play it at quarter speed';
    line.hidden = mode !== 'slow';
  }

  async function start() {
    if (mode === 'loading' || mode === 'ready' || mode === 'live') return;
    stopSound();
    const mine = run;
    status.textContent = '';
    show('loading');
    try {
      await getReady();
    } catch {
      if (mine === run) {
        show('rest');
        status.textContent = 'The recording didn’t load. Check your connection, then press the button again.';
      }
      return;
    }
    if (mine !== run) return;
    taps = [];
    zoom = 0;
    pos = null;
    big.textContent = 'Get ready';
    under.textContent = 'Tap this pad when you hear a drip';
    bar.style.transform = '';
    pad.classList.add('is-ready');
    show('ready');
    el.dispatchEvent(new CustomEvent('duel-start', { bubbles: true })); // first, because stopping the page's sound moves the focus
    pad.focus({ preventScroll: true });
    const box = pad.getBoundingClientRect();
    if (box.top < 0 || box.bottom > innerHeight) pad.scrollIntoView({ block: box.height > innerHeight ? 'start' : 'center' });
    startSound(1, READY_S);
    requestAnimationFrame(frame);
  }

  function tap(x, y) {
    if (mode !== 'live') return;
    taps.push(heard() - startAt);
    big.textContent = taps.length;
    under.textContent = taps.length === 1 ? 'tap' : 'taps';
    if (still.matches || !pad.animate) return;
    pad.animate([{ backgroundColor: '#083a7b' }, { backgroundColor: '#083a7b', offset: 0.4 }, { backgroundColor: '#0b4da2' }], 220);
    // A ring goes out from the finger, like the one a drip makes.
    const box = pad.getBoundingClientRect();
    const ring = document.createElement('i');
    ring.className = 'duel-ring';
    ring.style.left = `${x === undefined ? box.width / 2 : x - box.left}px`;
    ring.style.top = `${y === undefined ? box.height / 2 : y - box.top}px`;
    pad.append(ring);
    ring.animate([{ transform: 'scale(0.15)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], { duration: 450, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }).onfinish = () => ring.remove();
  }

  function finish() {
    stopSound();
    const first = duel.sounds.length;
    const splashes = duel.sounds.filter((s) => s.splash).length;
    $('score').innerHTML = `<span>You: ${taps.length}.</span> <span>Drip: ${duel.drips.length}.</span> <span>Really there: ${duel.really}.</span>`;
    $('verdict').textContent = verdict(taps.length, duel.really, first);
    $('you').textContent = taps.length;
    $('all').textContent = first;
    $('red').textContent = `${splashes} are splashes`;
    $('drip').textContent = duel.drips.length;
    $('why').innerHTML = `<b>Drips bounce. My first version counted the splashes too: ${duel.total.first} drips where there were ${duel.total.really}.</b> That is the total for the first ten seconds of ${duel.total.recordings} recordings I kept for testing. In this one it counted ${first}, and there are ${duel.really}. Drip now listens for the steady beat, and the splashes fall between the beats.`;
    $('credit').innerHTML = `Recorded by ${duel.recording.by} on <a href="https://freesound.org/s/${duel.recording.freesound}/">Freesound</a>. The ${duel.really} drips were counted by eye, from a picture of the sound, before Drip’s counter ran on it. Taller bars are louder, and the low hum is left out.`;
    canvases[0].setAttribute('aria-label', `The ten seconds of sound, drawn as bars. ${duel.drips.length} tall spikes, one for each drip, and ${splashes} small splashes between them.`);
    shown = performance.now();
    show('result');
    draw();
    const score = $('score');
    score.focus({ preventScroll: true });
    if (result.getBoundingClientRect().top < 0 || score.getBoundingClientRect().bottom > innerHeight) result.scrollIntoView({ block: 'start' });
  }

  async function playSlow() {
    if (mode === 'slow') return stopSlow();
    stopSound();
    const mine = run;
    try {
      await getReady();
    } catch {
      return;
    }
    if (mine !== run || mode !== 'result') return;
    pos = 0;
    show('slow');
    const box = figure.getBoundingClientRect();
    if (box.top < 0 || box.top > innerHeight / 2) figure.scrollIntoView({ block: 'start', behavior: 'smooth' });
    startSound(SLOW, 0.35);
    requestAnimationFrame(frame);
  }

  function stopSlow() {
    stopSound();
    show('result');
    requestAnimationFrame(frame);
  }

  // Back to the start, for example when the page is hidden halfway.
  function stop() {
    if (mode === 'slow') stopSlow();
    else if (mode !== 'result' && mode !== 'rest') {
      stopSound();
      show('rest');
    }
  }

  let last = 0;
  function frame(now) {
    if (now === last) return; // two loops can overlap for one frame
    const passed = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (mode === 'ready' || mode === 'live') {
      const t = heard() - startAt;
      if (mode === 'ready' && t >= -EARLY_S) {
        mode = 'live';
        pad.classList.remove('is-ready');
        big.textContent = '0';
        under.textContent = 'taps';
      }
      if (t >= duel.seconds) return finish();
      const left = clamp(1 - t / duel.seconds, 0, 1);
      bar.style.transform = `scaleX(${still.matches ? Math.ceil(left * 10) / 10 : left})`;
    } else if (mode === 'slow') {
      const t = (heard() - startAt) * SLOW;
      if (t >= duel.seconds) stopSlow();
      else {
        pos = clamp(t, 0, duel.seconds);
        zoom = still.matches ? 1 : Math.min(1, zoom + passed / ZOOM_S);
        draw();
      }
    } else if (zoom > 0) {
      zoom = still.matches ? 0 : Math.max(0, zoom - passed / ZOOM_S);
      draw();
      if (zoom === 0) {
        pos = null;
        draw();
        return;
      }
    } else return;
    requestAnimationFrame(frame);
  }

  function draw() {
    const width = canvases[0].clientWidth;
    if (!width) return;
    painted = width;
    const close = clamp(width / 260, 1.4, 4); // seconds on screen when zoomed in
    const ease = zoom * zoom * (3 - 2 * zoom);
    const at = pos === null ? 0 : still.matches ? Math.floor(pos * 10) / 10 : pos;
    const view = viewAt(at, duel.seconds + (close - duel.seconds) * ease, duel.seconds, still.matches);
    const x = (t) => ((t - view.from) / view.span) * width;
    const heardTo = mode === 'slow' ? at : Infinity;
    const css = getComputedStyle(el);
    const colour = (name) => css.getPropertyValue(`--${name}`).trim();
    const [water, red, grout, ink, soft] = ['water', 'red', 'grout', 'ink', 'soft'].map(colour);

    const sheets = canvases.map((c) => {
      const scale = window.devicePixelRatio || 1;
      const [w, h] = [Math.round(width * scale), Math.round(c.clientHeight * scale)];
      if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
      const g = c.getContext('2d');
      g.setTransform(scale, 0, 0, scale, 0, 0);
      g.clearRect(0, 0, width, c.clientHeight);
      return g;
    });
    const [wave, ...rows] = sheets;

    // The sound. Neighbouring slices share a bar when there isn't room for each.
    const axis = 22;
    const base = canvases[0].clientHeight - axis;
    const tall = base - 26;
    const slice = duel.seconds / duel.peaks.length;
    const group = Math.max(1, Math.ceil(4 / ((slice / view.span) * width)));
    const step = ((slice * group) / view.span) * width;
    const thick = Math.max(1.5, step * 0.72);
    const splashes = duel.sounds.filter((s) => s.splash);
    for (let i = 0; i < duel.peaks.length; i += group) {
      const t = i * slice;
      const left = x(t);
      if (left < -step || left > width) continue;
      let peak = i;
      for (let k = i + 1; k < i + group && k < duel.peaks.length; k++) if (duel.peaks[k] > duel.peaks[peak]) peak = k;
      const when = (peak + 0.5) * slice;
      const wet = duel.peaks[peak] > 12 && splashes.some((s) => when > s.t - 0.07 && when < s.t + 0.09);
      wave.fillStyle = t > heardTo ? grout : wet ? red : water;
      const h = Math.max(2, (duel.peaks[peak] / 100) * tall);
      wave.fillRect(left, base - h, thick, h);
    }
    wave.fillStyle = soft;
    wave.font = '600 13px "Overpass Mono", monospace';
    wave.textBaseline = 'alphabetic';
    const every = view.span > 6 ? (width < 600 ? 2 : 1) : view.span > 2.5 ? 0.5 : 0.25;
    for (let t = 0; t <= duel.seconds; t += every) {
      const label = t === duel.seconds ? `${t} s` : `${t}`;
      const at = x(t);
      if (at < -40 || at > width + 40) continue;
      wave.textAlign = t === 0 ? 'left' : t === duel.seconds ? 'right' : 'center';
      wave.fillText(label, at, base + 17);
    }

    // Zoomed in there is room to name each sound as the line reaches it.
    if (mode === 'slow') {
      wave.font = '800 17px Overpass, sans-serif';
      const name = (text, t, colour, align) => {
        if (t > heardTo || x(t) < 0) return;
        const from = Math.floor((t - 0.04) / slice);
        const top = Math.max(...duel.peaks.slice(Math.max(0, from), from + 9).filter((_, i) => align !== 'right' || i < 7));
        wave.fillStyle = colour;
        wave.textAlign = align;
        wave.fillText(text, x(t) + { left: 7, right: -5, center: 0 }[align], base - (top / 100) * tall - (align === 'left' ? -10 : 8));
      };
      for (const p of duel.parts) {
        name('tick', p.tick, ink, 'right');
        name('hit', p.hit, ink, 'left');
      }
      for (const s of splashes) name('splash', s.t, red, 'center');
    }

    const mark = (g, t, colour, share = 1) => {
      const h = g.canvas.clientHeight;
      g.fillStyle = t > heardTo ? grout : colour;
      g.fillRect(x(t) - 2.5, h * (1 - share), 5, h * share);
    };
    // People tap a moment after the drip, so their marks move back by that much.
    for (const t of taps) mark(rows[0], clamp(t - REACT_S, 0.02, duel.seconds - 0.02), ink);
    for (const s of duel.sounds) mark(rows[1], s.t, s.splash ? red : water, s.splash ? 0.6 : 1);
    for (const t of duel.drips) mark(rows[2], t, water);
    line.style.transform = `translateX(${x(at)}px)`;
  }

  go.addEventListener('click', start);
  // A tap meant for the pad can land here just after the ten seconds are up.
  const late = () => performance.now() - shown < 500;
  again.addEventListener('click', () => late() || start());
  slow.addEventListener('click', () => late() || playSlow());
  quit.addEventListener('click', () => {
    stop();
    go.focus({ preventScroll: true });
  });
  pad.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    tap(e.clientX, e.clientY);
  });
  // Screen readers press buttons with a click and no pointer.
  pad.addEventListener('click', (e) => e.detail === 0 && !e.pointerType && tap());
  const isKey = (e) => e.code === 'Space' || (e.key === 'Enter' && e.target === pad);
  const busy = () => mode === 'ready' || mode === 'live' || (mode === 'result' && late());
  addEventListener('keydown', (e) => {
    if (!busy() || !isKey(e) || e.target === quit || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    if (!e.repeat) tap();
  });
  addEventListener('keyup', (e) => {
    if (busy() && isKey(e) && e.target !== quit) e.preventDefault();
  });
  document.addEventListener('visibilitychange', () => document.hidden && stop());
  new ResizeObserver(() => {
    if (!result.hidden && canvases[0].clientWidth !== painted) draw();
  }).observe(figure);
  // Nothing on the page may have used this font yet, and a canvas won't ask for it.
  document.fonts?.load('600 13px "Overpass Mono"').then(() => !result.hidden && draw(), () => {});

  return { stop };
}
