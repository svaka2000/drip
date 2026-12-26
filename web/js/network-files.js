// Downloads the network and the program that runs it. On its own, so a page
// with several workers can download once and hand every worker a copy.

async function get(url) {
  for (let left = 2; ; left--) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url.pathname.split('/').at(-1)} would not load (${res.status}).`);
      return await (url.pathname.endsWith('.json') ? res.json() : res.arrayBuffer());
    } catch (err) {
      if (!left) throw err instanceof TypeError ? new Error('Part of it didn’t download.') : err;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

export async function fetchNetwork(base) {
  const [info, bytes] = await Promise.all([get(new URL('info.json', base)), get(new URL('drip.onnx', base))]);
  return { info, bytes };
}

export const fetchRunner = () => get(new URL('../vendor/ort/ort-wasm-simd-threaded.wasm', import.meta.url));
