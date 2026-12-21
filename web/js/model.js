// Runs the model exported by train/train.py: scale -> relu layers -> softmax
// (or logistic for two classes). Same math as scikit-learn's predict_proba.
// Pure functions, so they're tested in Node and reused in the browser.

export function validateModel(m, expectedFeatures) {
  if (!m || m.version !== 1) throw new Error('Unknown model format.');
  const names = m.feature_names ?? [];
  if (names.length !== expectedFeatures.length || names.some((n, i) => n !== expectedFeatures[i])) {
    throw new Error('This model was trained on different features than this app computes. Retrain it.');
  }
  if (m.activation !== 'relu') throw new Error(`Unsupported hidden activation: ${m.activation}`);
  if (m.out_activation !== 'softmax' && m.out_activation !== 'logistic') {
    throw new Error(`Unsupported output activation: ${m.out_activation}`);
  }
  if (m.scaler?.mean?.length !== names.length || m.scaler?.scale?.length !== names.length) {
    throw new Error('Scaler shape does not match the features.');
  }
  let width = names.length;
  for (const [i, layer] of (m.layers ?? []).entries()) {
    const rows = layer.W?.length;
    const cols = layer.b?.length;
    if (rows !== width || !layer.W.every((r) => r.length === cols)) {
      throw new Error(`Layer ${i} has the wrong shape.`);
    }
    width = cols;
  }
  const wantOut = m.out_activation === 'logistic' ? 1 : m.classes.length;
  if (!m.layers?.length || width !== wantOut) throw new Error('Output layer shape does not match the classes.');
  if (m.out_activation === 'logistic' && m.classes.length !== 2) throw new Error('Logistic output needs 2 classes.');
  return m;
}

export function predictProba(m, vector) {
  let h = vector.map((v, i) => (v - m.scaler.mean[i]) / m.scaler.scale[i]);
  m.layers.forEach((layer, li) => {
    const out = layer.b.slice();
    for (let i = 0; i < h.length; i++) {
      const hi = h[i];
      if (hi === 0) continue;
      const row = layer.W[i];
      for (let j = 0; j < out.length; j++) out[j] += hi * row[j];
    }
    h = li < m.layers.length - 1 ? out.map((v) => (v > 0 ? v : 0)) : out;
  });
  if (m.out_activation === 'logistic') {
    const p = 1 / (1 + Math.exp(-h[0]));
    return [1 - p, p];
  }
  const max = Math.max(...h);
  const e = h.map((v) => Math.exp(v - max));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
}

export function predict(m, vector) {
  const probs = predictProba(m, vector);
  let best = 0;
  for (let i = 1; i < probs.length; i++) if (probs[i] > probs[best]) best = i;
  return { label: m.classes[best], confidence: probs[best], probs };
}

// Re-run the inputs scikit-learn scored at export time and compare.
export function selfCheck(m, tol = 1e-9) {
  let maxDiff = 0;
  const { inputs = [], probs = [] } = m.check ?? {};
  inputs.forEach((x, i) => {
    predictProba(m, x).forEach((p, j) => {
      maxDiff = Math.max(maxDiff, Math.abs(p - probs[i][j]));
    });
  });
  return { ok: inputs.length > 0 && maxDiff <= tol, maxDiff };
}

export async function loadModel(url, expectedFeatures) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (res.status === 404) {
    throw Object.assign(new Error('No trained model yet. Run train/train.py first.'), { code: 'missing' });
  }
  if (!res.ok) throw new Error(`The model file would not load (${res.status}).`);
  const m = validateModel(await res.json(), expectedFeatures);
  const check = selfCheck(m);
  if (!check.ok) throw new Error(`Model self-check failed (difference ${check.maxDiff}).`);
  return m;
}
