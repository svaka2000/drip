// The tap at the top of the page, drawn like the pictogram on a public water sign.

export const SPOUT = `<svg class="spout" viewBox="0 0 440 262" aria-hidden="true" focusable="false">
  <g class="spout-handle"><rect x="282" y="12" width="26" height="60" /><rect x="222" y="0" width="146" height="30" rx="15" /></g>
  <path d="M440 104H184a76 76 0 0 0-76 76v34" fill="none" stroke-width="70" class="spout-pipe" />
  <rect x="262" y="58" width="66" height="22" /><rect x="60" y="212" width="96" height="32" rx="3" />
</svg>`;

// Where the water leaves, as a fraction of the drawing.
const TIP = { x: 108 / 440, y: 250 / 262 };

export function tipOf(svg) {
  const b = svg.getBoundingClientRect();
  return { x: b.left + b.width * TIP.x, y: b.top + b.height * TIP.y };
}
