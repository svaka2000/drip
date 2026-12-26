// A whole leak packed into the part of a link after the #. Browsers never send
// that part to a server, so the tag's QR code carries everything by itself.
//
// 11 bytes of numbers, one byte per gap, the place name, one check byte, all as base64url.

const VERSION = 1;
const MAX_GAPS = 13; // between 14 drips
const PLACE_CHARS = 60;
const PLACE_BYTES = 78; // keeps the QR code easy to scan when the name isn't in plain letters
const EPOCH = Date.UTC(2024, 0, 1);
const MINUTE = 60000;
const HEAD = 11;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const number = (v, otherwise) => (Number.isFinite(v) ? v : otherwise);

// One byte per gap: 0.1 to 54 seconds in steps of 2.5%, finer than the eye can see on the tag.
const packGap = (s) => clamp(Math.round(Math.log(s / 0.1) / Math.log(1.025)), 0, 255);
const unpackGap = (b) => Math.round(0.1 * 1.025 ** b * 1000) / 1000;

// Anyone can write a link, so the name is only ever plain, short, one-line text.
export function cleanPlace(place) {
  const text = String(place ?? '').replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  return [...text].slice(0, PLACE_CHARS).join('').trim();
}

const check = (bytes) => bytes.reduce((sum, b) => (sum * 31 + b + 7) & 255, 0);

export function encodeLeak({ place, perMinute, dropMl, seconds, at, gaps } = {}) {
  const utf8 = new TextEncoder();
  let name = [...cleanPlace(place)];
  while (utf8.encode(name.join('')).length > PLACE_BYTES) name = name.slice(0, -1);
  const kept = (Array.isArray(gaps) ? gaps : []).filter((g) => g > 0 && Number.isFinite(g)).slice(-MAX_GAPS);
  const head = new Uint8Array(HEAD);
  const view = new DataView(head.buffer);
  view.setUint8(0, VERSION);
  view.setUint16(1, clamp(Math.round(number(perMinute, 0) * 10), 0, 9999));
  view.setUint16(3, clamp(Math.round(number(dropMl, 0.25) * 10000), 0, 65535));
  view.setUint16(5, clamp(Math.round(number(seconds, 0)), 0, 65535));
  const minutes = clamp(Math.floor((number(at, EPOCH) - EPOCH) / MINUTE), 0, 2 ** 24 - 1);
  view.setUint8(7, minutes >> 16);
  view.setUint16(8, minutes & 65535);
  view.setUint8(10, kept.length);
  const bytes = [...head, ...kept.map(packGap), ...utf8.encode(name.join(''))];
  bytes.push(check(bytes));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// null for anything that isn't a tag, instead of an error.
export function decodeLeak(hash) {
  try {
    const text = String(hash ?? '').replace(/^#/, '');
    if (!/^[\w-]{16,200}$/.test(text)) return null;
    const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const body = bytes.subarray(0, -1);
    if (body.length < HEAD || body[0] !== VERSION || check(body) !== bytes.at(-1)) return null;
    const view = new DataView(body.buffer, body.byteOffset, body.length);
    const n = view.getUint8(10);
    const perMinute = view.getUint16(1) / 10;
    if (n > MAX_GAPS || body.length < HEAD + n || !perMinute) return null;
    return {
      place: cleanPlace(new TextDecoder().decode(body.subarray(HEAD + n))),
      perMinute: clamp(perMinute, 0.1, 400),
      dropMl: clamp(view.getUint16(3) / 10000, 0.01, 1),
      seconds: clamp(view.getUint16(5), 1, 86400),
      at: Math.min(EPOCH + ((view.getUint8(7) << 16) + view.getUint16(8)) * MINUTE, Date.now()),
      gaps: [...body.subarray(HEAD, HEAD + n)].map(unpackGap),
    };
  } catch {
    return null;
  }
}

export function linkFor(leak) {
  const local = /^(localhost|[\d.]+|\[.*\])$/.test(location.hostname);
  const url = new URL(local ? 'fix.html' : 'fix', location.href);
  url.search = '';
  url.hash = encodeLeak(leak);
  return url.href;
}
