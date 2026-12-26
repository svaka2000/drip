// The repair tag a leak writes for itself. Every drip punches a hole along the
// edge, spaced by the real time between drips, so the holes are the tap's rhythm.
//
// The tag is one list of shapes and words, drawn twice: as SVG for the page and
// the printer, and on a canvas for the picture people send.

import { qrSvg } from './qr.js';
import { formatGallons, gallonsPerYear } from './gallons.js';
import { cleanPlace, linkFor } from './leak-link.js';
import { dialogClosed, dialogOpening } from './edges.js';

const W = 400; // 100 units to an inch: a real tag is 4 by 8 inches
const H = 800;
const LEFT = 78;
const WIDE = 298;
const HOLE_X = 36;
const HOLE_TOP = 200;
const HOLE_END = 768;
const RING = { x: 200, y: 60, r: 18 };
const YELLOW = '#ffc91f';
const INK = '#0f1a1f';
const SANS = "Overpass, 'Highway Gothic', 'Helvetica Neue', Arial, sans-serif";
const MONO = "'Overpass Mono', ui-monospace, Menlo, monospace";
const PUNCH_ALL_S = 3.2; // the whole rhythm, sped up to at most this
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const sayRate = (perMinute) => (perMinute < 3 ? Number(perMinute.toFixed(1)) : Math.round(perMinute)).toString();
export const placeOr = (leak, otherwise = 'A dripping faucet') => leak.place || otherwise;
export const gallonsOf = (leak) => formatGallons(gallonsPerYear(leak.perMinute, leak.dropMl));
const day = (at) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const hour = (at) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');

// Seconds since the first drip, for each drip.
export function dripTimes({ gaps }) {
  let t = 0;
  return [0, ...gaps.map((g) => (t += g))];
}

const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

function holesOf(leak) {
  const times = dripTimes(leak);
  const span = times.at(-1) || 1;
  const down = (HOLE_END - HOLE_TOP) / span;
  const r = Math.min(10.5, Math.max(5, (Math.min(...leak.gaps, span) * down) / 2.4));
  return times.map((t) => ({ t, x: HOLE_X, y: HOLE_TOP + t * down, r }));
}

// The holes are part of the outline, so the background really shows through.
function paper(leak, punched) {
  const holes = holesOf(leak).slice(0, punched);
  return `M64 0H336L400 72V800H0V72z${circle(RING.x, RING.y, RING.r)}${holes.map((h) => circle(h.x, h.y, h.r)).join('')}`;
}

const pen = document.createElement('canvas').getContext('2d');
const font = (w) => `${w.weight} ${w.size}px ${w.mono ? MONO : SANS}`;
function widthOf(text, look) {
  pen.font = font(look);
  return pen.measureText(text).width;
}

// The biggest size that fits, on one line if it can be read there, else two.
function fitPlace(text) {
  const size = Math.min(50, (50 * WIDE) / widthOf(text, { weight: 900, size: 50 }));
  if (size >= 34) return [{ text, size, y: 236 }];
  const look = { weight: 900, size: 31 };
  const lines = ['', ''];
  let k = 0;
  for (const letter of text) {
    if (widthOf(lines[k] + letter, look) > WIDE - (k ? 26 : 0)) {
      if (k) return [{ ...look, text: lines[0], y: 216 }, { ...look, text: `${lines[1].trim()}…`, y: 249 }];
      const cut = lines[0].lastIndexOf(' ');
      if (cut > 5 && letter !== ' ') [lines[0], lines[1]] = [lines[0].slice(0, cut), lines[0].slice(cut + 1)];
      k = 1;
    }
    lines[k] += letter;
  }
  return lines.map((line, i) => ({ ...look, text: line.trim(), y: 216 + i * 33 }));
}

function wordsOf(leak) {
  const rate = sayRate(leak.perMinute);
  const big = Math.min(208, (208 * WIDE) / widthOf(rate, { weight: 900, size: 208 }));
  const gallons = gallonsOf(leak);
  const gal = Math.min(72, (72 * WIDE) / widthOf(gallons, { weight: 900, size: 72 }));
  const span = dripTimes(leak).at(-1);
  const data = [day(leak.at), hour(leak.at), '', 'Listened for', `${leak.seconds} seconds`, '', ...(leak.gaps.length ? ['Each hole is', `a drip. ${leak.gaps.length + 1} in`, `${span.toFixed(1)} seconds.`] : [])];
  return [
    { text: 'Needs repair', x: LEFT, y: 157, size: 44, weight: 900, light: true },
    ...fitPlace(placeOr(leak)).map((l) => ({ ...l, x: LEFT, weight: 900 })),
    { text: rate, x: LEFT - big * 0.035, y: 420, size: big, weight: 900 },
    { text: 'drips a minute', x: LEFT, y: 456, size: 33, weight: 900 },
    { text: gallons, x: LEFT - 1, y: 528, size: gal, weight: 900 },
    { text: 'gallons a year, about', x: LEFT, y: 567, size: 25, weight: 800 },
    ...data.map((text, i) => ({ text, x: 246, y: 601 + i * 17.6, size: 15.5, weight: 600, mono: true })).filter((w) => w.text),
    { text: 'Fixed it? Scan this. Drip listens again.', x: LEFT, y: 777, size: 16.5, weight: 800 },
  ];
}

const QR = { x: LEFT, y: 590, size: 158 };
function qrOf(leak) {
  const svg = qrSvg(linkFor(leak));
  return { cells: Number(/viewBox="0 0 (\d+)/.exec(svg)[1]), paths: [...svg.matchAll(/fill="([^"]+)" d="([^"]+)"/g)].map(([, fill, d]) => ({ fill, d })) };
}

const NS = 'http://www.w3.org/2000/svg';
function make(name, attrs, text) {
  const el = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text; // never innerHTML: the place comes from a link
  return el;
}

// options.holes: how many holes are punched so far (all of them if left out).
export function tagElement(leak, { holes = Infinity } = {}) {
  const svg = make('svg', { class: 'tag', viewBox: `0 0 ${W} ${H}`, role: 'img' });
  svg.setAttribute('aria-label', `Repair tag. ${placeOr(leak)}: ${sayRate(leak.perMinute)} drips a minute, about ${gallonsOf(leak)} gallons a year. Heard ${day(leak.at)}, ${hour(leak.at)}.`);
  svg.append(
    make('path', { class: 'tag-paper', d: paper(leak, holes), 'fill-rule': 'evenodd', fill: YELLOW }),
    make('path', { class: 'tag-ring', d: circle(RING.x, RING.y, RING.r + 7), fill: 'none', stroke: INK, 'stroke-width': 14 }),
    make('path', { class: 'tag-band', d: 'M20 112H380V172H20z', fill: INK }),
  );
  for (const w of wordsOf(leak)) {
    svg.append(make('text', { x: w.x, y: w.y, class: w.light ? 'tag-light' : 'tag-dark', style: `font:${font(w)};white-space:pre`, fill: w.light ? YELLOW : INK }, w.text));
  }
  const { cells, paths } = qrOf(leak);
  const qr = make('g', { transform: `translate(${QR.x} ${QR.y}) scale(${QR.size / cells})`, 'shape-rendering': 'crispEdges' });
  for (const p of paths) qr.append(make('path', p));
  svg.append(qr);
  return svg;
}

// Hangs the tag from a wire in `stage`, punches the holes one by one, and lets
// each punch push it a little. Returns { update(leak), stop() }.
export function hangTag(stage, leak) {
  const hang = document.createElement('div');
  hang.className = 'tag-hang';
  let svg;
  let holes = holesOf(leak);
  let punched = still ? holes.length : 0;
  const draw = () => {
    const wire = (d) => make('path', { class: 'tag-wire', d, fill: 'none', 'stroke-width': 5 });
    svg = tagElement(leak, { holes: punched });
    svg.prepend(wire(`M203 -900V-26C203 0 214 22 206 ${RING.y + 4}`)); // behind the tag
    svg.append(wire(`M197 -900V-26C197 6 184 40 196 ${RING.y + 6}Q203 ${RING.y + 14} 206 ${RING.y + 2}`)); // and round the front
    hang.replaceChildren(svg);
  };
  draw();
  stage.append(hang);

  let angle = still ? 0 : 5;
  let speed = 0;
  let last = null;
  let began = null;
  let on = !still;
  const rush = Math.max(1, holes.at(-1).t / PUNCH_ALL_S);
  function frame(ms) {
    if (!on || !hang.isConnected) return;
    began ??= ms + 500;
    const dt = Math.min(0.04, (ms - (last ?? ms)) / 1000);
    last = ms;
    speed += (-angle * 14 - speed * 0.9) * dt;
    angle += speed * dt;
    hang.style.transform = `rotate(${angle.toFixed(3)}deg)`;
    const before = punched;
    while (punched < holes.length && (ms - began) / 1000 >= holes[punched].t / rush) punched += 1;
    if (punched > before) {
      svg.querySelector('.tag-paper').setAttribute('d', paper(leak, punched));
      speed += 2.4; // the punch is on the left edge
      dropBit(holes[punched - 1]);
    }
    if (punched === holes.length && Math.abs(angle) + Math.abs(speed) < 0.03) {
      hang.style.transform = '';
      return;
    }
    requestAnimationFrame(frame);
  }
  // The bit of paper that was in the hole.
  function dropBit(h) {
    const bit = make('circle', { cx: h.x, cy: h.y, r: h.r, fill: YELLOW });
    svg.append(bit);
    bit.animate?.([{ transform: 'none' }, { transform: `translate(-26px, ${H + 500 - h.y}px)` }], { duration: 620, easing: 'cubic-bezier(.45,0,.9,.55)' }).finished.then(() => bit.remove(), () => {});
  }
  requestAnimationFrame(frame);

  return {
    update(next) {
      leak = next;
      holes = holesOf(leak);
      draw();
    },
    stop() {
      on = false;
    },
  };
}

// --- Pictures, printing and sending

async function fontsReady() {
  await Promise.all(['900 40px Overpass', '800 20px Overpass', "600 16px 'Overpass Mono'"].map((f) => document.fonts?.load(f))).catch(() => {});
}

function drawTag(g, leak) {
  g.fillStyle = YELLOW;
  g.fill(new Path2D(paper(leak, Infinity)), 'evenodd');
  g.lineWidth = 14;
  g.strokeStyle = INK;
  g.stroke(new Path2D(circle(RING.x, RING.y, RING.r + 7)));
  g.fillStyle = INK;
  g.fillRect(20, 112, W - 40, 60);
  for (const w of wordsOf(leak)) {
    g.font = font(w);
    g.fillStyle = w.light ? YELLOW : INK;
    g.fillText(w.text, w.x, w.y);
  }
  const { cells, paths } = qrOf(leak);
  g.save();
  g.translate(QR.x, QR.y);
  g.scale(QR.size / cells, QR.size / cells);
  for (const p of paths) {
    g.fillStyle = p.fill;
    g.fill(new Path2D(p.d));
  }
  g.restore();
}

function canvasOf(w, h, scale) {
  const c = document.createElement('canvas');
  c.width = w * scale;
  c.height = h * scale;
  const g = c.getContext('2d');
  g.scale(scale, scale);
  g.fillStyle = '#24292b';
  g.fillRect(0, 0, w, h);
  return [c, g];
}

const toFile = (canvas, name) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(new File([b], name, { type: 'image/png' })) : reject(new Error('No picture'))), 'image/png'));

export async function tagPicture(leak) {
  await fontsReady();
  const [c, g] = canvasOf(W + 100, H + 130, 2.4);
  g.strokeStyle = '#c6d2d1';
  g.lineWidth = 5;
  g.translate(50, 80);
  g.stroke(new Path2D(`M203 -90V-26C203 0 214 22 206 ${RING.y + 4}`));
  drawTag(g, leak);
  g.strokeStyle = '#c6d2d1';
  g.lineWidth = 5;
  g.stroke(new Path2D(`M197 -90V-26C197 6 184 40 196 ${RING.y + 6}Q203 ${RING.y + 14} 206 ${RING.y + 2}`));
  return toFile(c, 'drip-repair-tag.png');
}

export async function resultPicture(leak, { headline, dripping, seconds, times }) {
  await fontsReady();
  const plan = stripPlan(leak, seconds);
  const high = 214 + (plan.rows + 1) * 72;
  const [c, g] = canvasOf(600, high, 2);
  const lines = headline.split(/(?<=\.) /);
  g.fillStyle = dripping ? '#cf2318' : '#0b4da2';
  g.fillRect(0, 0, 600, 126);
  g.fillStyle = '#fff';
  lines.slice(0, 2).forEach((line, i) => {
    const look = { weight: 900, size: 38 };
    look.size = Math.min(38, (38 * 540) / widthOf(line, look));
    g.font = font(look);
    g.fillText(line, 30, (lines.length > 1 ? 58 : 78) + i * 44);
  });
  const caption = (text, y) => {
    g.fillStyle = '#fff';
    g.font = font({ weight: 600, size: 17, mono: true });
    g.fillText(text, 30, y);
  };
  g.save();
  caption(cleanPlace(placeOr(leak)).slice(0, 34) + `, ${day(leak.at)}`, 160);
  caption(`Now, ${seconds} seconds, ${times.length || 'no'} ${times.length === 1 ? 'drip' : 'drips'}`, 262);
  g.fillStyle = YELLOW;
  g.translate(30, 172);
  g.scale(1.5, 1.5);
  g.fill(new Path2D(rowPath(plan, plan.old, dripTimes(leak).map((t) => t + plan.lead))), 'evenodd');
  g.translate(0, STRIP.h + 22);
  for (let i = 0; i < plan.rows; i++) {
    const from = i * plan.row;
    g.fill(new Path2D(rowPath(plan, Math.min(plan.row, seconds - from), times.map((t) => t - from))), 'evenodd');
    g.translate(0, STRIP.h + 4);
  }
  g.restore();
  return toFile(c, 'drip-check.png');
}

// Returns what happened, in words fit to show, or '' if nothing needs saying.
export async function send({ text, link, file }) {
  const message = `${text} ${link}`;
  try {
    if (navigator.share) {
      // Some apps drop the link when a picture comes along, so it is in the words too.
      if (file && navigator.canShare?.({ files: [file], text: message })) await navigator.share({ files: [file], text: message });
      else await navigator.share({ text, url: link });
      return '';
    }
  } catch (err) {
    if (err?.name === 'AbortError') return ''; // they closed the share sheet
  }
  return copy(message, 'Copied. Paste it into a message to whoever fixes it.');
}

export async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    return done;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    box.style.cssText = 'position:fixed;top:0;opacity:0';
    (document.querySelector('dialog[open]') ?? document.body).append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok ? done : `Your browser didn’t let Drip copy. Here is the link: ${text.split(' ').at(-1)}`;
  }
}

export const tagSentence = (leak) => `${placeOr(leak)}: dripping ${sayRate(leak.perMinute)} times a minute, about ${gallonsOf(leak)} gallons a year. Repair tag:`;

export function save(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// Puts a copy of the tag where only the printer sees it.
export function setPrint(leak) {
  document.querySelector('.tag-print')?.remove();
  document.body.classList.toggle('prints-tag', !!leak);
  if (!leak) return;
  const page = document.createElement('div');
  page.className = 'tag-print';
  const svg = tagElement(leak);
  svg.setAttribute('viewBox', `-8 -8 ${W + 16} ${H + 16}`);
  const line = { fill: 'none', stroke: INK, 'stroke-width': 1.5 };
  svg.append(
    make('path', { ...line, d: 'M64 0H336L400 72V800H0V72z', 'stroke-dasharray': '7 5' }), // cut here
    make('path', { ...line, d: holesOf(leak).map((h) => circle(h.x, h.y, h.r)).join('') }),
  );
  page.append(svg);
  document.body.append(page);
}

// --- Strips: time runs left to right, and a drip is a hole.

const STRIP = { w: 360, h: 44 };

// Both strips use one scale. A long listen wraps onto more rows.
export function stripPlan(leak, seconds) {
  const span = dripTimes(leak).at(-1);
  const pad = Math.max(0.4, span / 40);
  const old = span + 2 * pad;
  const rows = Math.min(4, Math.ceil(seconds / old));
  const row = Math.max(old, seconds / rows);
  const closest = (Math.min(span || row, ...leak.gaps) / row) * STRIP.w;
  return { old, lead: pad, rows, row, r: Math.min(8, Math.max(3, closest / 2.5)) };
}

function rowPath(plan, length, times) {
  const x = (t) => (t / plan.row) * STRIP.w;
  const w = Math.max(0, x(length));
  const holes = times.filter((t) => t >= 0 && t < length).map((t) => circle(Math.min(w - plan.r - 1, Math.max(plan.r + 1, x(t))), STRIP.h / 2, plan.r));
  return `M0 0H${w.toFixed(2)}V${STRIP.h}H0z${holes.join('')}`;
}

export function oldStrip(leak, plan) {
  const svg = make('svg', { class: 'strip', viewBox: `0 0 ${STRIP.w} ${STRIP.h}`, role: 'img', 'aria-label': `The old strip: ${leak.gaps.length + 1} drips` });
  svg.append(make('path', { d: rowPath(plan, plan.old, dripTimes(leak).map((t) => t + plan.lead)), 'fill-rule': 'evenodd', fill: YELLOW }));
  return svg;
}

// The new strip feeds out as time passes: call .feed(seconds so far, drip times).
export function newStrip(plan) {
  const gap = 5;
  const svg = make('svg', { class: 'strip', viewBox: `0 0 ${STRIP.w} ${plan.rows * (STRIP.h + gap) - gap}`, role: 'img', 'aria-label': 'The new strip' });
  const rows = Array.from({ length: plan.rows }, (_, i) => make('path', { transform: `translate(0 ${i * (STRIP.h + gap)})`, 'fill-rule': 'evenodd', fill: YELLOW }));
  svg.append(...rows);
  svg.feed = (now, times) => {
    rows.forEach((row, i) => row.setAttribute('d', rowPath(plan, Math.min(plan.row, Math.max(0, now - i * plan.row)), times.map((t) => t - i * plan.row))));
    svg.setAttribute('aria-label', `The new strip: ${times.length} drips in ${Math.round(now)} seconds`);
  };
  return svg;
}

// --- The sheet on the main page

function needCss() {
  if ([...document.styleSheets].some((s) => s.href?.includes('tag.css'))) return Promise.resolve();
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../css/tag.css', import.meta.url).href;
  return new Promise((resolve) => {
    link.onload = link.onerror = resolve;
    document.head.append(link);
  });
}

// times: when each drip fell, in seconds on any clock.
export function leakFrom({ times = [], perMinute, dropMl, seconds, place = '' }) {
  const last = [...times].sort((a, b) => a - b).slice(-14);
  const gaps = last.slice(1).map((t, i) => t - last[i]).filter((g) => g > 0);
  const span = last.at(-1) - last[0];
  return {
    place,
    perMinute: perMinute > 0 ? perMinute : gaps.length ? (60 * gaps.length) / span : 1,
    dropMl: dropMl > 0 ? dropMl : 0.25,
    seconds: Math.max(1, Math.round(seconds || span || 1)),
    at: Date.now(),
    gaps,
  };
}

export async function openTag({ onClose, ...heard }) {
  if (document.querySelector('.tag-sheet')) return;
  let leak = leakFrom(heard);
  const sheet = document.createElement('dialog');
  sheet.className = 'tag-sheet';
  sheet.setAttribute('aria-label', 'Repair tag');
  sheet.innerHTML = `
    <div class="tag-stage"></div>
    <form class="tag-panel" method="dialog">
      <h2>Here’s your repair tag.</h2>
      <p class="tag-lede">Print it and tie it to the faucet, or send it to whoever fixes it. Scan the code on it with a phone to see this tag and check the faucet again.</p>
      <label for="tag-place">Where is this faucet?</label>
      <input id="tag-place" type="text" maxlength="60" placeholder="Kitchen sink" autocomplete="off" enterkeyhint="done" />
      <div class="tag-actions">
        <button class="btn" type="button" data-do="print">Print the tag</button>
        <button class="btn" type="button" data-do="send">Send it</button>
        <button class="btn btn--line btn--small" type="button" data-do="save">Save as picture</button>
        <button class="btn btn--line btn--small" type="button" data-do="close">Close</button>
      </div>
      <p class="tag-said" role="status"></p>
    </form>`;
  document.body.append(sheet);
  await Promise.all([needCss(), fontsReady(), dialogOpening('tag')]);
  const said = sheet.querySelector('.tag-said');
  const input = sheet.querySelector('input');
  input.value = leak.place;
  sheet.showModal();
  sheet.focus();
  const hung = hangTag(sheet.querySelector('.tag-stage'), leak);

  // Phones only open the share sheet right after a tap, so the picture is made ahead of time.
  let picture = null;
  let wait;
  const prepare = () => (picture = tagPicture(leak).catch(() => null));
  prepare();
  setPrint(leak);
  function rename() {
    clearTimeout(wait);
    const place = cleanPlace(input.value);
    if (place === leak.place) return;
    leak = { ...leak, place };
    hung.update(leak);
    setPrint(leak);
    prepare();
  }
  input.addEventListener('input', () => {
    clearTimeout(wait);
    wait = setTimeout(rename, 180);
  });
  const actions = {
    print: () => window.print(),
    async send() {
      said.textContent = await send({ text: tagSentence(leak), link: linkFor(leak), file: await picture });
    },
    async save() {
      const file = await picture;
      if (file) save(file);
      said.textContent = file ? 'Saved as drip-repair-tag.png.' : 'The picture didn’t work here. Take a screenshot of the tag instead.';
    },
    close: () => sheet.close(),
  };
  sheet.addEventListener('click', (e) => {
    const name = e.target.closest?.('[data-do]')?.dataset.do;
    if (!name) return;
    rename();
    said.textContent = '';
    actions[name]();
  });
  sheet.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault(); // Enter in the text field
    rename();
    input.blur();
  });
  sheet.addEventListener('close', () => {
    clearTimeout(wait);
    hung.stop();
    setPrint(null);
    sheet.remove();
    dialogClosed();
    onClose?.();
  });
}
