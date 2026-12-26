"""Packs the sealed test for the web, so anyone can run it: web/exam/.

    python train/test_net.py --save-clips
    python train/pack_exam.py

The clips are the ones the 92.7% is measured on (changed to sound like a phone
microphone). They're shuffled, turned up to full level so the codec doesn't
throw quiet ones away (the real level is kept in index.json), joined 50 to a
file and stored as MP3, the one format every browser can open. The first 200
hold the same mix of sounds as all 1,529, each from a different recording.
"""

import csv
import json
import subprocess

import numpy as np

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "exam"
RATE, CLIP, PER_FILE, SHORT = 32000, 64000, 50, 200
LEAD, CLICK, GAP, LEVEL = 4800, 1600, 640, 0.8
RATE_KBPS = "48k"


def order(y, ids):
    rng = np.random.default_rng(2026)
    everyone = rng.permutation(len(y))
    want = np.floor(np.bincount(y) * SHORT / len(y)).astype(int)
    want[np.argmax(want)] += SHORT - want.sum()
    first, seen = [], set()
    for i in everyone:
        if want[y[i]] and ids[i] not in seen:
            want[y[i]] -= 1
            seen.add(ids[i])
            first.append(i)
    for i in everyone:  # drip has few recordings, so some may repeat
        if want[y[i]] and i not in first:
            want[y[i]] -= 1
            first.append(i)
    taken = set(first)
    return np.array([*first, *(i for i in everyone if i not in taken)])


def join(clips):
    """A click to line up on, then the clips. Each is followed by a moment of
    itself played backwards, fading, so one clip never smears into the next."""
    row = CLIP + GAP
    out = np.zeros(LEAD + row * len(clips), np.float32)
    out[CLICK - 4 : CLICK + 5] = 0.9 * np.hanning(11)[1:-1]
    for j, c in enumerate(clips):
        a = LEAD + j * row
        out[a : a + CLIP] = c
        out[a + CLIP : a + row] = c[::-1][:GAP] * np.linspace(1, 0, GAP) ** 2
    return out


def main():
    z = np.load(ROOT / "train" / "out" / "test-clips.npz")
    y, said, ids = z["y"], z["said"], z["id"]
    phone = z["phone"]
    rows = {r["freesound_id"]: r for r in csv.DictReader(open(ROOT / "data" / "sounds.csv"))}
    go = order(y, ids)
    peak = np.abs(phone).max(1)

    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("clips-*"):
        old.unlink()
    files = []
    for f in range(0, len(go), PER_FILE):
        name = f"clips-{f // PER_FILE:02d}.mp3"
        sound = join([phone[i] / peak[i] * LEVEL for i in go[f : f + PER_FILE]])
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-",
             "-c:a", "libmp3lame", "-b:a", RATE_KBPS, "-abr", "1", "-compression_level", "0", "-cutoff", "15500", str(OUT / name)],
            input=sound.tobytes(), check=True)
        files.append([name, (OUT / name).stat().st_size])

    used = list(dict.fromkeys(ids[go]))
    kinds = sorted({rows[i]["kind"] for i in used})
    index = {
        "perFile": PER_FILE, "short": SHORT, "lead": LEAD, "click": CLICK, "row": CLIP + GAP, "files": files,
        "real": "".join(map(str, y[go])),
        "said": "".join(map(str, said[go])),
        "gain": [float(f"{peak[i] / LEVEL:.4g}") for i in go],
        "recording": [used.index(ids[i]) for i in go],
        "kinds": kinds,
        "recordings": [[int(i), rows[i]["title"], rows[i]["creator"], int(rows[i]["license"] != "CC0"), kinds.index(rows[i]["kind"])] for i in used],
    }
    (OUT / "index.json").write_text(json.dumps(index, separators=(",", ":"), ensure_ascii=False))
    print(f"{len(files)} files, {sum(n for _, n in files) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
