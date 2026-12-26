"""The sealed test: how good is the network on people it has never heard?

    python train/test_net.py

Uses the eval half of the recordings, which no training or tuning step reads.
Each recording gives up to a few 2-second clips. They're scored twice: as
recorded, and as a phone might hear them (quieter, echoey, through a cheap mic).
Writes train/out/test-report.md and test-results.json.
"""

import json
import sys

import numpy as np
import torch
from sklearn.metrics import confusion_matrix

import sounds as S
from export_net import load
from finetune import chances, judge_clips, scores

OUT = S.ROOT / "train" / "out"


def spread(y, p, who, rounds=2000):
    """95% range for accuracy, resampling people rather than clips."""
    rng = np.random.default_rng(0)
    people = [np.where(who == w)[0] for w in np.unique(who)]
    got = []
    for _ in range(rounds):
        idx = np.concatenate([people[i] for i in rng.integers(len(people), size=len(people))])
        got.append(np.mean(y[idx] == p[idx]))
    return [float(v) for v in np.percentile(got, [2.5, 97.5])]


def table(y, p):
    lines = ["| Sound | Precision | Recall | F1 | Clips |", "|---|---:|---:|---:|---:|"]
    for k, v in scores(y, p).items():
        lines.append(f"| {k} | {v['precision']:.2f} | {v['recall']:.2f} | {v['f1']:.2f} | {v['clips']} |")
    lines += ["", "Rows are the real sound, columns are what Drip said.", "", "| | " + " | ".join(S.SOUNDS) + " |", "|---|" + "---:|" * 4]
    for s, row in zip(S.SOUNDS, confusion_matrix(y, p, labels=range(4))):
        lines.append(f"| **{s}** | " + " | ".join(map(str, row)) + " |")
    return "\n".join(lines)


def main():
    net, how = load(OUT / "drip.pt")
    train, test = S.load_recordings("dev"), S.load_recordings("eval")
    assert not {r.creator for r in train} & {r.creator for r in test}, "someone is in both halves"
    plain, phone, y, who = judge_clips(test)
    creators = np.array([test[i].creator for i in who])
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    net.to(device)
    a, b = (chances(net, clips, device).argmax(1) for clips in (plain, phone))
    people = lambda recs: len({r.creator for r in recs})
    summary = {
        "accuracy": float(np.mean(b == y)),
        "accuracy_range": spread(y, b, creators),
        "accuracy_as_recorded": float(np.mean(a == y)),
        "recall": {k: v["recall"] for k, v in scores(y, b).items()},
        "precision": {k: v["precision"] for k, v in scores(y, b).items()},
        "f1": {k: v["f1"] for k, v in scores(y, b).items()},
        "clips": len(y),
        "trained_on": {"recordings": len(train), "people": people(train)},
        "tested_on": {"recordings": len(test), "people": people(test)},
    }
    counts = OUT / "count-results.json"
    if counts.exists():
        summary["counts"] = json.loads(counts.read_text())["sealed"]
    (OUT / "test-results.json").write_text(json.dumps({"summary": summary, "as_recorded": scores(y, a), "by_phone": scores(y, b)}, indent=1))
    lo, hi = summary["accuracy_range"]
    report = f"""# How good is Drip's network?

Trained on {len(train):,} recordings from {people(train):,} people. Tested on {len(test):,} recordings from
{people(test):,} other people, which it had never heard. {len(y):,} two-second clips.

## As a phone might hear it: {summary['accuracy']:.1%} right (95% range {lo:.1%} to {hi:.1%})

{table(y, b)}

## As recorded: {summary['accuracy_as_recorded']:.1%} right

{table(y, a)}

Precision: when Drip says this sound, how often it's right. Recall: how many of the real ones it found.
These are recordings from the internet, not a test in a home.
"""
    (OUT / "test-report.md").write_text(report)
    print(report)
    if "--save-clips" in sys.argv:
        np.savez(OUT / "test-clips.npz", plain=np.stack(plain), phone=np.stack(phone), y=y, said=b, id=[test[i].id for i in who])


if __name__ == "__main__":
    main()
