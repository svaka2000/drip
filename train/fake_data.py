"""FAKE clips in the recorder's CSV format, for testing the pipeline only.

Numbers trained on this data mean nothing. Real results come from clips
recorded on the phone (data/*.csv).

Usage: python train/fake_data.py data/FAKE-clips.csv
"""

import csv
import sys
import uuid
from datetime import datetime, timezone

import numpy as np

LABELS = ("drip", "running", "flush", "quiet")
META_COLS = ["id", "recorded_at", "label", "room", "sample_rate", "buffer_size", "frames"]

# Same names, same order as FEATURE_NAMES in web/js/features.js.
# tests/model.test.js checks a model trained on these against the JS list.
_BASE = [f"mfcc{i}" for i in range(13)] + ["rms", "zcr", "centroid", "flatness", "flux"]
FEATURE_NAMES = [f"{b}_mean" for b in _BASE] + [f"{b}_std" for b in _BASE] + ["rms_max", "flux_max"]


def fake_rows(n_per=40, rooms=("kitchen", "bath"), seed=0, separation=3.0, labels=LABELS):
    """n_per clips of each label in each room.

    Each label gets its own average sound; each room shifts every sound a
    little, like real room acoustics do. separation=0 makes labels identical.
    """
    labels = labels or LABELS
    rng = np.random.default_rng(seed)
    d = len(FEATURE_NAMES)
    label_means = {l: rng.normal(0, 1, d) * separation for l in labels}
    room_shift = {r: rng.normal(0, 1, d) for r in rooms}
    rows = []
    t = datetime(2026, 11, 21, tzinfo=timezone.utc).timestamp()
    for room in rooms:
        for label in labels:
            for _ in range(n_per):
                x = label_means[label] + room_shift[room] + rng.normal(0, 1, d)
                t += 2.5
                stamp = datetime.fromtimestamp(t, timezone.utc).isoformat().replace("+00:00", "Z")
                rid = str(uuid.UUID(int=int(rng.integers(0, 2**63)) << 64 | int(rng.integers(0, 2**63))))
                rows.append([rid, stamp, label, room, 48000, 1024, 94, *[f"{v:.6g}" for v in x]])
    return rows


def write_csv(path, rows, feature_names=FEATURE_NAMES):
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(META_COLS + list(feature_names))
        w.writerows(rows)


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "data/FAKE-clips.csv"
    rows = fake_rows(n_per=45, rooms=("kitchen", "upstairs bath", "garage"), seed=42)
    write_csv(out, rows)
    print(f"Wrote {len(rows)} FAKE clips to {out}")
