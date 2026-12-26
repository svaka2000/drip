// A QR code as one SVG path. The encoder is qrcode-generator (MIT).
import { qrcode } from '../vendor/qrcode-generator-2.0.4.mjs';

export function qrSvg(text, { label = 'QR code' } = {}) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
  // Two quiet squares all round, so cameras can find it.
  return `<svg class="qr" viewBox="0 0 ${n + 4} ${n + 4}" role="img" aria-label="${label}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 4}v${n + 4}H0z"/><path fill="#0f1a1f" d="${d}"/></svg>`;
}
