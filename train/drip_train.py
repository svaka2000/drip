"""Train Drip's sound model and export it for the browser.

The model: StandardScaler -> MLPClassifier (one small relu layer).
The test: leave one room out. For each room, train on every OTHER room and
predict this one. That's the honest number, because a real home is a room
the model has never heard.
"""

import csv
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone

import numpy as np
import sklearn
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

LABELS = ("drip", "running", "flush", "quiet")
META_COLS = ["id", "recorded_at", "label", "room", "sample_rate", "buffer_size", "frames"]
GATED = ("drip", "running")
MIN_F1 = 0.85


@dataclass
class Dataset:
    X: np.ndarray
    y: list
    rooms: list
    ids: list
    feature_names: list
    sample_rates: Counter = field(default_factory=Counter)


def load_clips(paths):
    """Read one or more CSVs from the recorder. The same clip can appear in
    several downloads, so rows are de-duplicated by id."""
    feature_names = None
    seen = set()
    X, y, rooms, ids = [], [], [], []
    rates = Counter()
    for p in paths:
        with open(p, newline="") as f:
            reader = csv.reader(f)
            header = next(reader, None)
            if not header or header[: len(META_COLS)] != META_COLS:
                raise ValueError(f"{p} is not a Drip recorder CSV (unexpected header).")
            names = header[len(META_COLS):]
            if feature_names is None:
                feature_names = names
            elif names != feature_names:
                raise ValueError(
                    f"{p} has different feature columns than the other files. "
                    "Re-record with the same version of the recorder."
                )
            for row in reader:
                if not row or row[0] in seen:
                    continue
                label = row[2]
                if label not in LABELS:
                    raise ValueError(f"{p}: unknown label {label!r}")
                seen.add(row[0])
                ids.append(row[0])
                y.append(label)
                rooms.append(row[3])
                rates[int(float(row[4]))] += 1
                X.append([float(v) for v in row[len(META_COLS):]])
    if not X:
        raise ValueError("No clips found.")
    return Dataset(np.asarray(X, dtype=float), y, rooms, ids, list(feature_names), rates)


def make_model(hidden=32, seed=0):
    # lbfgs is scikit-learn's recommended solver for small datasets.
    return Pipeline(
        [
            ("scale", StandardScaler()),
            (
                "mlp",
                MLPClassifier(
                    hidden_layer_sizes=(hidden,),
                    activation="relu",
                    solver="lbfgs",
                    alpha=1e-3,
                    max_iter=2000,
                    random_state=seed,
                ),
            ),
        ]
    )


def room_splits(rooms):
    """Yield (train_idx, test_idx, room): test is one room, train is all others."""
    rooms = list(rooms)
    for room in sorted(set(rooms)):
        test = np.array([i for i, r in enumerate(rooms) if r == room])
        train = np.array([i for i, r in enumerate(rooms) if r != room])
        yield train, test, room


@dataclass
class Evaluation:
    y_true: list
    y_pred: list
    rooms: list
    per_room: dict


def leave_one_room_out(ds, hidden=32, seed=0):
    if len(set(ds.rooms)) < 2:
        raise ValueError("Need clips from at least 2 rooms to test on a room the model never heard.")
    y = np.array(ds.y, dtype=object)
    y_pred = np.empty(len(y), dtype=object)
    per_room = {}
    for train, test, room in room_splits(ds.rooms):
        if len(set(y[train])) < 2:
            raise ValueError(f"Without {room!r}, the other rooms have fewer than 2 kinds of sound.")
        model = make_model(hidden, seed).fit(ds.X[train], y[train])
        pred = model.predict(ds.X[test])
        y_pred[test] = pred
        per_room[room] = {"n": int(len(test)), "accuracy": float(np.mean(pred == y[test]))}
    return Evaluation(list(y), list(y_pred), list(ds.rooms), per_room)


def gate(ev, gated=GATED, min_f1=MIN_F1):
    """Precision, recall and F1 per sound. Drip and running must reach min_f1."""
    labels = list(LABELS)
    p, r, f, s = precision_recall_fscore_support(ev.y_true, ev.y_pred, labels=labels, zero_division=0)
    out = {}
    for i, l in enumerate(labels):
        out[l] = {
            "precision": float(p[i]),
            "recall": float(r[i]),
            "f1": float(f[i]),
            "support": int(s[i]),
            "ok": bool(f[i] >= min_f1) if l in gated else None,
        }
    return out


def export_model(model, feature_names, meta, check_inputs):
    """Plain-JSON copy of the model for web/js/model.js. `check` holds a few
    inputs and scikit-learn's probabilities for them, so the browser can prove
    its math matches before trusting the model."""
    scaler = model.named_steps["scale"]
    mlp = model.named_steps["mlp"]
    check_inputs = np.asarray(check_inputs, dtype=float)
    return {
        "version": 1,
        "feature_names": list(feature_names),
        "classes": [str(c) for c in mlp.classes_],
        "scaler": {"mean": scaler.mean_.tolist(), "scale": scaler.scale_.tolist()},
        "activation": mlp.activation,
        "out_activation": mlp.out_activation_,
        "layers": [{"W": W.tolist(), "b": b.tolist()} for W, b in zip(mlp.coefs_, mlp.intercepts_)],
        "check": {"inputs": check_inputs.tolist(), "probs": model.predict_proba(check_inputs).tolist()},
        "training": meta,
    }


def forward(exported, X):
    """The exported model's math in numpy. web/js/model.js does the same."""
    if exported["activation"] != "relu":
        raise ValueError("Only relu hidden layers are supported.")
    h = (np.atleast_2d(np.asarray(X, dtype=float)) - exported["scaler"]["mean"]) / exported["scaler"]["scale"]
    layers = exported["layers"]
    for i, layer in enumerate(layers):
        h = h @ np.asarray(layer["W"]) + np.asarray(layer["b"])
        if i < len(layers) - 1:
            h = np.maximum(h, 0)
    if exported["out_activation"] == "logistic":
        p = 1 / (1 + np.exp(-h[:, 0]))
        return np.column_stack([1 - p, p])
    h = h - h.max(axis=1, keepdims=True)
    e = np.exp(h)
    return e / e.sum(axis=1, keepdims=True)


def check_inputs_for(ds, k=4):
    """A few real clips, one per sound where possible."""
    picks, seen = [], set()
    for i, label in enumerate(ds.y):
        if label not in seen:
            picks.append(i)
            seen.add(label)
        if len(picks) == k:
            break
    return ds.X[picks]


def summary_counts(ds):
    table = defaultdict(Counter)
    for label, room in zip(ds.y, ds.rooms):
        table[room][label] += 1
    return table


def report_markdown(ds, ev, g, hidden):
    rooms = sorted(set(ds.rooms))
    counts = summary_counts(ds)
    lines = ["# Drip model report", ""]
    lines.append(f"Trained {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC on {len(ds.y)} clips from {len(rooms)} rooms.")
    lines.append(f"Model: StandardScaler + MLP (1 hidden layer, {hidden} neurons), scikit-learn {sklearn.__version__}.")
    lines.append("")
    lines.append("## Clips")
    lines.append("")
    lines.append("| Room | " + " | ".join(LABELS) + " |")
    lines.append("|---|" + "---:|" * len(LABELS))
    for r in rooms:
        lines.append(f"| {r} | " + " | ".join(str(counts[r][l]) for l in LABELS) + " |")
    lines.append("")
    lines.append("## Tested on rooms it never heard")
    lines.append("")
    lines.append("For each room, the model was trained on the other rooms and then asked to label this one.")
    lines.append("")
    lines.append("| Held-out room | Clips | Accuracy |")
    lines.append("|---|---:|---:|")
    for r in rooms:
        pr = ev.per_room[r]
        lines.append(f"| {r} | {pr['n']} | {pr['accuracy']:.0%} |")
    overall = float(np.mean(np.array(ev.y_true, dtype=object) == np.array(ev.y_pred, dtype=object)))
    lines.append(f"| **All** | {len(ev.y_true)} | **{overall:.0%}** |")
    lines.append("")
    lines.append("| Sound | Precision | Recall | F1 | Clips | Gate |")
    lines.append("|---|---:|---:|---:|---:|---|")
    for l in LABELS:
        m = g[l]
        status = "" if m["ok"] is None else ("pass" if m["ok"] else f"FAIL (needs {MIN_F1:.2f})")
        lines.append(f"| {l} | {m['precision']:.2f} | {m['recall']:.2f} | {m['f1']:.2f} | {m['support']} | {status} |")
    lines.append("")
    lines.append("Precision: when it says this sound, how often it's right. Recall: of the real clips of this sound, how many it caught.")
    lines.append("")
    lines.append("## Confusion matrix (rows = real sound, columns = what it guessed)")
    lines.append("")
    cm = confusion_matrix(ev.y_true, ev.y_pred, labels=list(LABELS))
    lines.append("| | " + " | ".join(LABELS) + " |")
    lines.append("|---|" + "---:|" * len(LABELS))
    for l, row in zip(LABELS, cm):
        lines.append(f"| **{l}** | " + " | ".join(str(v) for v in row) + " |")
    lines.append("")
    return "\n".join(lines)
