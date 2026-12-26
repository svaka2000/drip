// The exam paper: unpacks web/exam/index.json and marks the answers.
// Nothing here touches the page, so the tests run it in Node.

export const CLIP = 64000; // 2 seconds at 32,000 samples a second
export const CLASSES = ['drip', 'running', 'flush', 'quiet'];
export const QUIET = 3;

// One entry per clip, in the shuffled order they're asked.
export function unpack(index) {
  return Array.from(index.real, (real, i) => {
    const [freesound, title, creator, by, kind] = index.recordings[index.recording[i]];
    return {
      i,
      file: Math.floor(i / index.perFile),
      slot: i % index.perFile,
      real: Number(real),
      trained: Number(index.said[i]), // what the training computer answered
      gain: index.gain[i],
      title,
      creator,
      licence: by ? 'CC BY 3.0' : 'CC0',
      link: `https://freesound.org/s/${freesound}/`,
      freesound,
      kind: index.kinds[kind],
    };
  });
}

// Each file opens with a click at a known place. Audio formats add a little
// silence at the front and browsers disagree about removing it, so find the
// click and measure everything from there.
export function findStart(sound, index) {
  let at = 0;
  let peak = 0;
  for (let i = 0; i < index.lead + 3000 && i < sound.length; i++) {
    const v = Math.abs(sound[i]);
    if (v > peak) [peak, at] = [v, i];
    // The first clip starts after the lead, so stop once the click has passed.
    if (peak > 0.25 && i > at + 400) break;
  }
  if (peak < 0.25) throw new Error('The clips did not unpack properly in this browser.');
  return at - index.click;
}

// Cuts one clip out of its file. With loud, it keeps the turned-up level it
// was stored at, which is what you hear; without, it gets its real level back,
// which is what the network hears.
export function cut(sound, start, index, clip, loud = false) {
  const from = start + index.lead + clip.slot * index.row;
  const out = new Float32Array(CLIP);
  out.set(sound.subarray(Math.max(0, from), from + CLIP));
  if (!loud) for (let i = 0; i < CLIP; i++) out[i] *= clip.gain;
  return out;
}

export function best(chances) {
  let at = 0;
  for (let i = 1; i < chances.length; i++) if (chances[i] > chances[at]) at = i;
  return at;
}

// Adds up a list of { real, said } answers. table[real][said] is a count.
export function mark(answers) {
  const table = CLASSES.map(() => CLASSES.map(() => 0));
  let right = 0;
  for (const { real, said } of answers) {
    table[real][said] += 1;
    if (real === said) right += 1;
  }
  const quiet = table[QUIET].reduce((a, b) => a + b, 0);
  return { asked: answers.length, right, table, share: answers.length ? right / answers.length : 0, alwaysQuiet: answers.length ? quiet / answers.length : 0 };
}

export const percent = (share) => `${(share * 100).toFixed(1)}%`;

// Fits `count` square tiles around a sign that needs `sign` = [w, h] pixels,
// filling `wide` by `high` pixels. Tiles shrink until everything fits, but not
// below `min`; then the wall runs on below the screen.
export function layWall({ count, wide, high, sign, min, max, edge }) {
  for (let cols = Math.max(1, Math.ceil(wide / max)); ; cols++) {
    const size = wide / cols;
    const signCols = Math.min(cols, Math.ceil(sign[0] / size));
    const signRows = Math.ceil(sign[1] / size);
    const left = signCols >= cols - 1 ? 0 : Math.min(edge, Math.floor((cols - signCols) / 2));
    const top = edge;
    const rows = Math.max(top + signRows + (left ? edge : 0), Math.ceil((count + signCols * signRows) / cols));
    if (rows * size <= high || wide / (cols + 1) < min) return { cols, rows, size, left, top, signCols, signRows };
  }
}

// Where each tile sits: every free cell in reading order.
export function tileCells(wall, count) {
  const cells = [];
  for (let n = 0; cells.length < count; n++) {
    const c = n % wall.cols;
    const r = Math.floor(n / wall.cols);
    const inSign = c >= wall.left && c < wall.left + wall.signCols && r >= wall.top && r < wall.top + wall.signRows;
    if (!inSign) cells.push(n);
  }
  return cells;
}
