// Loads the trained network and runs it. The file web/model/drip.onnx holds
// the whole thing, including how sound becomes the picture the network reads.

import * as ort from '../vendor/ort/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';

export async function loadNetwork(base) {
  const [info, bytes] = await Promise.all([
    get(new URL('info.json', base)).then((r) => r.json()),
    get(new URL('drip.onnx', base)).then((r) => r.arrayBuffer()),
  ]);
  const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
  const classify = async (samples) => {
    const out = await session.run({ samples: new ort.Tensor('float32', samples, [1, samples.length]) });
    return Array.from(out.chances.data);
  };
  await selfCheck(info.check, classify);
  return { info, classify };
}

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.pathname.split('/').at(-1)} would not load (${res.status}).`);
  return res;
}

// The training computer saved its answers for a made-up chirp. If this phone
// gets different ones, something is broken, and it's better to say so.
export function chirp(n = 64000) {
  return Float32Array.from({ length: n }, (_, i) => {
    const t = i / 32000;
    return 0.2 * Math.sin(2 * Math.PI * (200 + 1500 * t) * t) * (i % 16000 < 3200 ? 1 : 0.02);
  });
}

async function selfCheck(want, classify) {
  if (!want) return;
  const got = await classify(chirp());
  const off = Math.max(...got.map((v, i) => Math.abs(v - want[i])));
  if (!(off < 0.02)) throw new Error('The network’s self-check gave the wrong answer on this device.');
}
