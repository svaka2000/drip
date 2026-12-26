// Loads the browser's copy of Meyda in Node, so tests run the phone's exact code.

import { readFileSync } from 'node:fs';

export function loadMeyda() {
  const code = readFileSync(new URL('../web/vendor/meyda-5.6.3.min.js', import.meta.url), 'utf8');
  const mod = { exports: {} };
  new Function('module', 'exports', code)(mod, mod.exports);
  return mod.exports.default ?? mod.exports;
}
