// Safari on an iPhone paints the strips behind the clock and the address bar in
// the colour of whatever is fixed to that edge of the page. So this keeps a thin
// strip of the right colour on each edge, and the water seems to fill the phone.
//
// Safari reads the colour of each element once, so a new colour needs a new
// element. It also can't see the strips once a dialog covers the page, so a
// dialog says it's coming before it opens.

const DIALOGS = {
  tag: { top: 'var(--iron)', bottom: 'var(--porcelain)' },
  night: { top: '#050708', bottom: '#050708' },
};
const PAGE = 'var(--porcelain)';
const WATER = 'var(--water)';

const strips = { top: { color: PAGE }, bottom: { color: PAGE } };
let water = { top: false, bottom: false };
let dialog = null;

function paint(side) {
  const color = DIALOGS[dialog]?.[side] ?? (water[side] ? WATER : PAGE);
  if (strips[side].color === color) return;
  strips[side].el?.remove();
  strips[side] = { color };
  if (!matchMedia('(pointer: coarse)').matches) return;
  const el = document.createElement('div');
  el.className = `water water-edge is-${side}`;
  el.setAttribute('aria-hidden', 'true');
  el.style.background = color;
  document.body.append(el);
  strips[side].el = el;
  // The page's own colour only has to be seen once. After that it would hide what scrolls behind it.
  if (color === PAGE && !dialog) setTimeout(() => el.remove(), 150);
}

function repaint() {
  paint('top');
  paint('bottom');
}

// Which edges the water is touching.
export function waterAt(top, bottom) {
  if (water.top === top && water.bottom === bottom) return;
  water = { top, bottom };
  repaint();
}

// Await this right before showModal().
export function dialogOpening(name) {
  dialog = name;
  repaint();
  return new Promise((resolve) => setTimeout(resolve, 60));
}

export function dialogClosed() {
  dialog = null;
  repaint();
}
