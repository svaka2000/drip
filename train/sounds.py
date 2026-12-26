"""Loads the downloaded recordings and plays them back the way a phone might hear them.

Used by finetune.py. Everything here is 32,000 samples a second, which is what
the pre-trained network expects.
"""

import csv
import subprocess
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
RATE = 32000
CLIP = 2 * RATE  # 2 seconds, like the live detector
BLOCK = 640  # 20 ms
SOUNDS = ("drip", "running", "flush", "quiet")

# Sharp sounds that happen again and again, like drips do.
REPEATS = {"Knock", "Tick", "Tick-tock", "Clock", "Finger_snapping", "Tap", "Walk_and_footsteps", "Coin_(dropping)", "Typing", "Cough"}
# How loud each sound can be on a phone, in dBFS. Drips and "quiet" go by their peak.
LOUDNESS = {"drip": ("peak", -42, -5), "running": ("rms", -50, -14), "flush": ("rms", -44, -10), "quiet": ("peak", -60, -3)}
BELOW = {"drip": 18, "running": 10, "flush": 10, "quiet": 12}  # the room is at least this much quieter


@dataclass
class Recording:
    id: str
    split: str
    sound: str
    kind: str
    creator: str
    audio: np.ndarray  # int16
    starts: np.ndarray  # places a 2-second clip really contains the sound


def decode(path, rate=RATE):
    r = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(rate), "-f", "s16le", "-"],
        capture_output=True, check=True,
    )
    return np.frombuffer(r.stdout, dtype=np.int16)


def find_starts(x, sound):
    """Start points whose 2 seconds hold the labeled sound. A slow drip leaves
    gaps, and a clip from a gap would teach the network that silence drips."""
    if len(x) <= CLIP:
        return np.array([0])
    n = len(x) // BLOCK
    rms = np.sqrt((x[: n * BLOCK].reshape(n, BLOCK).astype(np.float32) ** 2).mean(1)) + 1e-3
    jump = np.maximum(0, np.diff(rms, prepend=rms[0]))
    w = CLIP // BLOCK
    good = []
    for s in range(0, n - w + 1, 5):
        part = rms[s : s + w]
        if sound == "drip" and jump[s + 5 : s + w - 5].max() < jump.max() * 0.15:
            continue
        if sound in ("running", "flush") and np.sqrt((part**2).mean()) < rms.max() * 0.1:
            continue
        if sound == "quiet" and part.max() < rms.max() * 0.03:
            continue
        good.append(s * BLOCK)
    return np.array(good or [int(np.argmax(rms)) * BLOCK if np.argmax(rms) * BLOCK + CLIP <= len(x) else len(x) - CLIP])


def load_recordings(split=None):
    with open(ROOT / "data" / "sounds.csv", newline="") as f:
        rows = [r for r in csv.DictReader(f) if split in (None, r["split"])]

    def one(r):
        x = decode(ROOT / "sounds" / r["split"] / f"{r['freesound_id']}.wav")
        return Recording(r["freesound_id"], r["split"], r["sound"], r["kind"], r["creator"], x, find_starts(x, r["sound"]))

    with ThreadPoolExecutor(12) as pool:
        return list(pool.map(one, rows))


# ---------- the phone and the room ----------

def rms_of(x):
    return float(np.sqrt(np.mean(x**2))) + 1e-9


def db(v):
    return 10 ** (v / 20)


def room_tone(n, level, rng):
    """Soft hiss with a random color, like an empty room or a cheap mic."""
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.maximum(np.fft.rfftfreq(n, 1 / RATE), 20)
    spec *= (f / 1000) ** -rng.uniform(0, 1.1)
    if rng.random() < 0.3:  # mains hum
        hum = rng.choice([50, 60, 100, 120])
        for k in range(1, 5):
            spec[int(hum * k * n / RATE)] += rng.uniform(0, 1) * np.abs(spec).mean() * 25 / k
    x = np.fft.irfft(spec, n)
    return (x * db(level) / rms_of(x)).astype(np.float32)


def echo(x, rng):
    """Tile: a burst of fading echoes."""
    seconds = rng.uniform(0.12, 0.9)
    m = int(seconds * RATE)
    tail = rng.standard_normal(m) * 10 ** (-3 * np.arange(m) / m)
    tail[: int(rng.uniform(0.001, 0.012) * RATE)] = 0
    tail *= rng.uniform(0.1, 0.9) / (np.sqrt((tail**2).sum()) + 1e-9)
    size = 1 << int(np.ceil(np.log2(len(x) + m)))
    wet = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(tail, size), size)[: len(x)]
    return x + wet.astype(np.float32)


def mic_color(x, rng):
    """Phone mics fade the lows and highs and add bumps in between."""
    spec = np.fft.rfft(x)
    f = np.maximum(np.fft.rfftfreq(len(x), 1 / RATE), 1)
    gain = 1 / np.sqrt(1 + (rng.uniform(30, 280) / f) ** 4)
    gain /= np.sqrt(1 + (f / rng.uniform(6000, 22000)) ** 4)
    for _ in range(2):
        bump = rng.uniform(-6, 6)
        gain *= db(bump * np.exp(-((np.log2(f / (300 * 30 ** rng.random()))) ** 2) / 0.8))
    return np.fft.irfft(spec * gain, len(x)).astype(np.float32)


def repeat_to_fill(x, rng, again):
    """Put a short sound in a 2-second clip, once or over and over."""
    out = np.zeros(CLIP, np.float32)
    at = int(rng.random() * min(CLIP - len(x), CLIP * 0.45))
    gap = CLIP * rng.uniform(0.12, 0.6)
    while at < CLIP - min(len(x), BLOCK * 5):
        part = x[: CLIP - at] * rng.uniform(0.75, 1.25)
        out[at : at + len(part)] += part
        if not again:
            break
        at = int(at + max(gap, len(x) * 0.5) * rng.uniform(0.92, 1.08))
    return out


def cut(rec, start, rng, repeat_chance=0.7):
    x = rec.audio[start : start + CLIP].astype(np.float32) / 32768
    if len(x) == CLIP:
        return x
    again = (rec.sound == "drip" or rec.kind in REPEATS) and rng.random() < repeat_chance
    return repeat_to_fill(x, rng, again)


def through_a_phone(x, sound, rng, backgrounds=()):
    if rng.random() < 0.45:
        x = echo(x, rng)
    if rng.random() < 0.85:
        x = mic_color(x, rng)
    how, low, high = LOUDNESS[sound]
    target = rng.uniform(low, high)
    x = x * (db(target) / (rms_of(x) if how == "rms" else np.abs(x).max() + 1e-9))
    x = x + room_tone(CLIP, min(rng.uniform(-84, -46), target - BELOW[sound]), rng)
    if len(backgrounds) and sound != "quiet" and rng.random() < 0.25:
        b = backgrounds[rng.integers(len(backgrounds))]
        if len(b) > CLIP:
            s = rng.integers(len(b) - CLIP)
            b = b[s : s + CLIP].astype(np.float32) / 32768
            x = x + b * db(target - (24 if sound == "drip" else 12) - rng.uniform(0, 15)) / rms_of(b)
    return np.clip(x, -1, 1).astype(np.float32)


def training_clip(rec, rng, backgrounds=()):
    x = cut(rec, int(rng.choice(rec.starts)), rng)
    if rng.random() < 0.15:
        x = x[::-1].copy() if rec.sound in ("running",) else x
    return through_a_phone(x, rec.sound, rng, backgrounds)


def test_clips(rec, most):
    """Up to `most` clips, spread over the recording. No randomness that depends on training."""
    rng = np.random.default_rng(int(rec.id))
    picks = []
    for s in rng.permutation(rec.starts):
        if all(abs(int(s) - p) >= CLIP // 2 for p in picks):
            picks.append(int(s))
        if len(picks) == most:
            break
    plain = [cut(rec, s, rng) + room_tone(CLIP, -80, rng) for s in sorted(picks)]
    phone = [through_a_phone(x, rec.sound, rng) for x in plain]
    return plain, phone
