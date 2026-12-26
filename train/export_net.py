"""Turn the trained network into the file the phone runs.

    python train/export_net.py            writes web/model/drip.onnx and info.json

Input: 2 seconds of sound at 32,000 samples a second. Output: four chances that
add up to 1. The sound-to-picture step is inside the file, so the phone can't
get it wrong. info.json also keeps the answer to a made-up chirp, which every
phone recomputes before it trusts itself.
"""

import argparse
import json
import os
from datetime import datetime, timezone

import numpy as np
import onnx
import onnx.numpy_helper
import onnxruntime
import torch
from torch import nn

import sounds as S
from net import DripNet

OUT = S.ROOT / "web" / "model"


class ForPhone(nn.Module):
    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, samples):
        return self.net(samples).softmax(1)


def chirp(n=S.CLIP):  # the same as chirp() in web/js/network.js
    i = np.arange(n)
    t = i / S.RATE
    return (0.2 * np.sin(2 * np.pi * (200 + 1500 * t) * t) * np.where(i % 16000 < 3200, 1, 0.02)).astype(np.float32)[None]


def halve(path):
    """Store the big tables as 16-bit numbers and widen them when the file is
    opened. The phone downloads half as much and does the same math."""
    m = onnx.load(path)
    small, casts = [], []
    for t in m.graph.initializer:
        a = onnx.numpy_helper.to_array(t)
        if a.dtype != np.float32 or a.size < 512:
            small.append(t)
            continue
        small.append(onnx.numpy_helper.from_array(a.astype(np.float16), t.name + "_16"))
        casts.append(onnx.helper.make_node("Cast", [t.name + "_16"], [t.name], to=onnx.TensorProto.FLOAT))
    nodes = list(m.graph.node)
    del m.graph.initializer[:], m.graph.node[:]
    m.graph.initializer.extend(small)
    m.graph.node.extend(casts + nodes)
    onnx.save(m, path)


def load(path):
    saved = torch.load(path, map_location="cpu", weights_only=True)
    os.chdir(S.ROOT / ".efficientat")
    net = DripNet(saved["args"]["name"], saved["args"]["width"])
    net.load_state_dict(saved["state"])
    return net.eval(), saved["args"]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--net", default=str(S.ROOT / "train" / "out" / "drip.pt"))
    a = ap.parse_args()
    net, how = load(a.net)
    model = ForPhone(net).eval()
    OUT.mkdir(parents=True, exist_ok=True)
    path = str(OUT / "drip.onnx")
    x = torch.from_numpy(chirp())
    torch.onnx.export(model, (x,), path, input_names=["samples"], output_names=["chances"], opset_version=17, dynamo=False)
    halve(path)
    onnx.checker.check_model(path)

    run = onnxruntime.InferenceSession(path, providers=["CPUExecutionProvider"])
    rng = np.random.default_rng(0)
    tests = [chirp()] + [(rng.standard_normal((1, S.CLIP)) * 10 ** rng.uniform(-4, -0.7)).astype(np.float32) for _ in range(20)]
    with torch.no_grad():
        off = max(np.abs(run.run(None, {"samples": t})[0] - model(torch.from_numpy(t)).numpy()).max() for t in tests)
    if off > 5e-3:
        raise SystemExit(f"The exported network disagrees with the trained one by {off}")

    info = {
        "classes": list(S.SOUNDS),
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "start": f"EfficientAT {how['name']}",
        "check": [round(float(v), 6) for v in run.run(None, {"samples": chirp()})[0][0]],
    }
    results = S.ROOT / "train" / "out" / "test-results.json"
    if results.exists():
        info["results"] = json.loads(results.read_text())["summary"]
    (OUT / "info.json").write_text(json.dumps(info, indent=1))
    print(f"Wrote {path} ({os.path.getsize(path) / 1e6:.1f} MB), matches the trained network to {off:.1e}")


if __name__ == "__main__":
    main()
