"""Download the real recordings Drip learns from, and write down who made each one.

The recordings come from FSD50K (Fonseca et al., 2022): Freesound clips that
people listened to and labeled. Only clips marked CC0 or CC BY are used. The
audio goes in sounds/ (ignored by git). The list, with every creator and
license, goes in data/sounds.csv.

FSD50K keeps its "dev" and "eval" halves apart: nobody has recordings in both.
Drip trains on dev and is tested on eval, so the test is always on strangers'
sinks and toilets.

Usage: python3 train/get_sounds.py
"""

import csv
import io
import json
import random
import re
import sys
import urllib.request
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOUNDS = ROOT / "sounds"
LIST = ROOT / "data" / "sounds.csv"
ZENODO = "https://zenodo.org/records/4060432/files/FSD50K.{}.zip?download=1"
AUDIO = "https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/main/clips/{}/{}.wav"

TAPS = {"Water_tap_and_faucet", "Sink_(filling_or_washing)", "Bathtub_(filling_or_washing)"}
WATER = TAPS | {
    "Water", "Liquid", "Drip", "Toilet_flush", "Trickle_and_dribble", "Pour", "Gurgling", "Stream",
    "Splash_and_splatter", "Fill_(with_liquid)", "Rain", "Raindrop", "Ocean", "Waves_and_surf", "Boiling",
    "Thunderstorm", "Boat_and_Water_vehicle",
}
OTHER = {"Music", "Musical_instrument", "Speech", "Human_voice", "Animal", "Vehicle", "Engine", "Wind", "Rattle", "Alarm"}

# The labels are broad ("Bathtub" includes someone dunking their head), so
# titles that clearly describe something else are dropped. These lists were
# written from the titles alone, before any training.
NOT_A_DRIP = re.compile(
    r"rain|stream|paper|blood|splash|slap|vocal|synth|forest|spray|tank|ambien|fountain|lake|dunk|river|blub|"
    r"bubble|movement|train|pour|spout|tone|music|melod|cave|reverse|piano|toilet|flush|thunder|clap|taking a|fill|"
    r"metalbox|rmx|creak|swirl|mop|sequece|fish|shower(?!.*dri)|running",
    re.I,
)
NOT_RUNNING = re.compile(
    r"dunk|splash|swish|gel\b|drain|gurgl|blop|submerge|bucket|wave|bottle|cup|dump|struggl|shake|brush|sing|voice|"
    r"cat\.|horse|drip|drop|plug|squeak|dish|knife|cutlery|scrub|stir|empty|abwasser",
    re.I,
)
NOT_A_FLUSH = re.compile(r"chain|seat|lid|paper|button|handle|brush|drip|music|song|remix", re.I)

# Everything a phone might hear at home that is not water: {label: how many}.
# Ticking clocks, snaps and knocks matter most, because they're sharp like drips.
QUIET = {
    "Speech": 170, "Conversation": 40, "Chatter": 25, "Laughter": 25, "Cough": 30, "Breathing": 25,
    "Tick-tock": 90, "Tick": 60, "Clock": 40, "Typing": 60, "Computer_keyboard": 40, "Writing": 25,
    "Mechanical_fan": 110, "Microwave_oven": 60, "Printer": 25, "Mechanisms": 30, "Hiss": 15,
    "Walk_and_footsteps": 80, "Door": 40, "Knock": 40, "Cupboard_open_or_close": 25, "Drawer_open_or_close": 25,
    "Dishes_and_pots_and_pans": 50, "Cutlery_and_silverware": 30, "Coin_(dropping)": 20, "Keys_jangling": 30,
    "Finger_snapping": 30, "Tap": 40, "Zipper_(clothing)": 15, "Crumpling_and_crinkling": 20, "Scissors": 15,
    "Frying_(food)": 40, "Music": 90, "Traffic_noise_and_roadway_noise": 40, "Bark": 20, "Bird": 20, "Wind": 25,
}
PER_PERSON = {"drip": 12, "running": 6, "flush": 4, "quiet": 3}  # so no one person dominates


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "drip-hackathon-project"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def load_labels():
    truth = zipfile.ZipFile(io.BytesIO(fetch(ZENODO.format("ground_truth"))))
    meta = zipfile.ZipFile(io.BytesIO(fetch(ZENODO.format("metadata"))))
    clips = {}
    for split in ("dev", "eval"):
        info = json.loads(meta.read(f"FSD50K.metadata/{split}_clips_info_FSD50K.json"))
        rows = csv.DictReader(io.TextIOWrapper(truth.open(f"FSD50K.ground_truth/{split}.csv"), "utf-8"))
        for r in rows:
            i = info[r["fname"]]
            clips[r["fname"]] = {
                "id": r["fname"], "split": split, "labels": set(r["labels"].split(",")),
                "title": i["title"], "creator": i["uploader"], "license": i["license"],
            }
    return clips


def license_name(url):
    if "/zero/" in url:
        return "CC0"
    if "/by/" in url:
        return "CC BY 3.0"
    return None


def sound_of(c):
    """drip, running, flush, or None if the clip isn't clearly one of them."""
    labels, title = c["labels"], c["title"]
    if labels & OTHER:
        return None
    if "Toilet_flush" in labels:
        return None if "Drip" in labels or NOT_A_FLUSH.search(title) else "flush"
    if "Drip" in labels:
        return None if labels & {"Stream", "Pour", "Splash_and_splatter", "Gurgling"} or NOT_A_DRIP.search(title) else "drip"
    if labels & TAPS:
        if "Splash_and_splatter" in labels and "Water_tap_and_faucet" not in labels:
            return None
        return None if NOT_RUNNING.search(title) else "running"
    return None


def choose(clips, seed=7):
    rng = random.Random(seed)
    picked, per_person = [], Counter()
    order = sorted(clips.values(), key=lambda c: int(c["id"]))
    rng.shuffle(order)

    def take(c, sound, kind):
        who = (c["creator"], sound)
        if per_person[who] >= PER_PERSON[sound]:
            return False
        per_person[who] += 1
        picked.append({**c, "sound": sound, "kind": kind})
        return True

    usable = [c for c in order if license_name(c["license"])]
    for c in usable:
        s = sound_of(c)
        if s:
            take(c, s, s)
    used = {c["id"] for c in picked}
    for label, want in QUIET.items():
        # keep each half's natural share, about 2/3 dev and 1/3 eval
        left = {"dev": round(want * 0.67), "eval": want - round(want * 0.67)}
        for c in usable:
            if c["id"] in used or label not in c["labels"] or c["labels"] & WATER or not left[c["split"]]:
                continue
            if take(c, "quiet", label):
                used.add(c["id"])
                left[c["split"]] -= 1
    return picked


def download(c):
    path = SOUNDS / c["split"] / f"{c['id']}.wav"
    if path.exists() and path.stat().st_size > 1000:
        return None
    for attempt in range(4):
        try:
            data = fetch(AUDIO.format(c["split"], c["id"]))
            if data[:4] != b"RIFF":
                raise ValueError("not a WAV file")
            path.write_bytes(data)
            return None
        except Exception as e:  # try again, then report it
            err = e
    return f"{c['id']}: {err}"


def main():
    print("Reading FSD50K's labels...")
    picked = choose(load_labels())
    for split in ("dev", "eval"):
        (SOUNDS / split).mkdir(parents=True, exist_ok=True)
        n = Counter(c["sound"] for c in picked if c["split"] == split)
        people = defaultdict(set)
        for c in picked:
            if c["split"] == split:
                people[c["sound"]].add(c["creator"])
        print(f"  {split}: " + ", ".join(f"{k} {n[k]} clips from {len(people[k])} people" for k in ("drip", "running", "flush", "quiet")))

    print(f"Downloading {len(picked)} recordings...")
    with ThreadPoolExecutor(24) as pool:
        failed = [e for e in pool.map(download, picked) if e]
    if failed:
        print("\n".join(failed[:10]))
        sys.exit(f"{len(failed)} downloads failed. Run this again to retry them.")

    picked.sort(key=lambda c: (c["split"], c["sound"], int(c["id"])))
    with open(LIST, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["freesound_id", "split", "sound", "kind", "creator", "license", "title", "url"])
        for c in picked:
            w.writerow([c["id"], c["split"], c["sound"], c["kind"], c["creator"], license_name(c["license"]),
                        c["title"], f"https://freesound.org/s/{c['id']}/"])
    print(f"Wrote {LIST.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
