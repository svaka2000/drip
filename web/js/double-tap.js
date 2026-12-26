// The second tap of a double tap can land on a button that has only just
// appeared under the finger. Nobody means to press that one, so it's ignored.

const SOON_MS = 400;
const NEAR_PX = 20;

let last = { on: null, at: 0, x: 0, y: 0 };

addEventListener('click', (e) => {
  const on = e.target.closest?.('button, a, input:not([type=checkbox])');
  const soon = e.timeStamp - last.at < SOON_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < NEAR_PX;
  // e.detail is 0 when a key was pressed instead.
  if (e.detail && on && last.on && on !== last.on && soon) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (on.matches('input')) on.blur(); // or a phone opens its keyboard
    return;
  }
  last = { on, at: e.timeStamp, x: e.clientX, y: e.clientY };
}, true);
