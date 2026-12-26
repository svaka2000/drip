"""Fine-tune the pre-trained network on real water recordings.

    python train/finetune.py cv      compare settings, using the training half only
    python train/finetune.py final   train on the whole training half, then save
                                     train/out/drip.pt

Creators are never split: the clips used to judge the network always come from
people whose recordings it didn't train on. The eval half isn't touched here.
See test_net.py for that.
"""

import argparse
import json
import os
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import torch
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support
from sklearn.model_selection import StratifiedGroupKFold
from torch.nn import functional as F

import sounds as S
from net import DripNet

OUT = S.ROOT / "train" / "out"
MIX = {"drip": 0.27, "running": 0.23, "flush": 0.18, "quiet": 0.32}  # what each training step hears
STEPS = 60  # batches per pass
BATCH = 128
_recs, _fans = None, None  # shared with the worker processes


def _start_worker(recs, fans):
    global _recs, _fans
    _recs, _fans = recs, fans


def _make_batch(args):
    seed, picks = args
    rng = np.random.default_rng(seed)
    x = np.zeros((len(picks), S.CLIP), np.float32)
    for i, p in enumerate(picks):
        if p >= 0:
            x[i] = S.training_clip(_recs[p], rng, _fans)
        else:  # near-silence: what a phone hears most of the night
            x[i] = S.room_tone(S.CLIP, rng.uniform(-90, -44), rng)
    return x


def batches(recs, epoch, pool, steps=STEPS):
    """Each sound gets its share, and each creator within a sound gets an even turn."""
    rng = np.random.default_rng(1000 + epoch)
    by = {s: {} for s in S.SOUNDS}
    for i, r in enumerate(recs):
        by[r.sound].setdefault(r.creator, []).append(i)
    people = {s: list(v.values()) for s, v in by.items()}
    jobs, labels = [], []
    for b in range(steps):
        y = rng.choice(4, BATCH, p=[MIX[s] for s in S.SOUNDS])
        picks = []
        for k in y:
            if k == 3 and rng.random() < 0.12:
                picks.append(-1)
                continue
            person = people[S.SOUNDS[k]][rng.integers(len(people[S.SOUNDS[k]]))]
            picks.append(int(person[rng.integers(len(person))]))
        jobs.append((epoch * 100000 + b, picks))
        labels.append(y)
    for x, y in zip(pool.map(_make_batch, jobs), labels):
        yield torch.from_numpy(x), torch.from_numpy(y)


def hide_strips(m, rng):
    """Blank a random band of pitches and a slice of time, so no single cue is everything."""
    for i in range(len(m)):
        f, t = rng.integers(0, 24), rng.integers(0, 30)
        f0, t0 = rng.integers(0, m.shape[2] - f), rng.integers(0, m.shape[3] - t)
        m[i, :, f0 : f0 + f] = m[i].mean()
        m[i, :, :, t0 : t0 + t] = m[i].mean()
    return m


def train(recs, a, device, log=print):
    torch.manual_seed(a.seed)
    model = DripNet(a.name, a.width).to(device)
    head = [p for n, p in model.named_parameters() if n.startswith("body.classifier.5")]
    body = [p for n, p in model.named_parameters() if not n.startswith("body.classifier.5")]
    opt = torch.optim.AdamW([{"params": body, "lr": a.lr}, {"params": head, "lr": a.lr * 10}], weight_decay=1e-3)
    total = a.epochs * STEPS
    plan = torch.optim.lr_scheduler.LambdaLR(
        opt, lambda i: min(1, (i + 1) / STEPS) * (0.5 * (1 + np.cos(np.pi * i / total)) * 0.98 + 0.02)
    )
    average = torch.optim.swa_utils.AveragedModel(model, multi_avg_fn=torch.optim.swa_utils.get_ema_multi_avg_fn(0.995), use_buffers=True)
    fans = [r.audio for r in recs if r.kind == "Mechanical_fan"]
    rng = np.random.default_rng(a.seed)
    with ProcessPoolExecutor(max(2, (os.cpu_count() or 4) - 4), initializer=_start_worker, initargs=(recs, fans)) as pool:
        for e in range(a.epochs):
            model.train()
            t0, seen, right = time.time(), 0.0, 0.0
            for x, y in batches(recs, e + 1000 * a.seed, pool):
                x, y = x.to(device), y.to(device)
                with torch.no_grad():
                    m = hide_strips(model.spectrogram(x), rng)
                target = F.one_hot(y, 4).float() * 0.95 + 0.0125
                if rng.random() < 0.5:  # mixup
                    k = float(rng.beta(0.3, 0.3))
                    order = torch.randperm(len(x), device=device)
                    m, target = k * m + (1 - k) * m[order], k * target + (1 - k) * target[order]
                out = model.from_spectrogram(m)
                loss = -(target * out.log_softmax(1)).sum(1).mean()
                opt.zero_grad()
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 5)
                opt.step()
                plan.step()
                average.update_parameters(model)
                seen += loss.item()
            log(f"    pass {e + 1}/{a.epochs}  loss {seen / STEPS:.3f}  {time.time() - t0:.0f}s")
    return average.module.eval()


@torch.no_grad()
def chances(model, clips, device):
    out = []
    for i in range(0, len(clips), 256):
        out.append(model(torch.from_numpy(np.stack(clips[i : i + 256])).to(device)).softmax(1).cpu())
    return torch.cat(out).numpy()


MOST = {"drip": 6, "running": 3, "flush": 3, "quiet": 2}


def judge_clips(recs):
    plain, phone, y, who = [], [], [], []
    for i, r in enumerate(recs):
        a, b = S.test_clips(r, MOST[r.sound])
        plain += a
        phone += b
        y += [S.SOUNDS.index(r.sound)] * len(a)
        who += [i] * len(a)
    return plain, phone, np.array(y), np.array(who)


def scores(y, p):
    P, R, F1, n = precision_recall_fscore_support(y, p, labels=range(4), zero_division=0)
    return {s: {"precision": float(P[i]), "recall": float(R[i]), "f1": float(F1[i]), "clips": int(n[i])} for i, s in enumerate(S.SOUNDS)}


def line(y, p):
    s = scores(y, p)
    return f"acc {np.mean(y == p):.3f}  " + "  ".join(f"{k} P{v['precision']:.2f} R{v['recall']:.2f} F{v['f1']:.2f}" for k, v in s.items())


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("mode", choices=["cv", "final"])
    ap.add_argument("--name", default="mn04_as")
    ap.add_argument("--width", type=float, default=0.4)
    ap.add_argument("--epochs", type=int, default=15)
    ap.add_argument("--lr", type=float, default=3e-4)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--folds", type=int, default=3)
    ap.add_argument("--only", type=int, help="run just this many folds")
    ap.add_argument("--save", default=str(OUT / "drip.pt"))
    a = ap.parse_args()
    os.chdir(S.ROOT / ".efficientat")  # it keeps its weights in ./resources
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    recs = S.load_recordings("dev")
    print(f"{len(recs)} training recordings, {a.name}, {device}", flush=True)

    if a.mode == "final":
        model = train(recs, a, device, lambda s: print(s, flush=True))
        Path(a.save).parent.mkdir(parents=True, exist_ok=True)
        torch.save({"state": {k: v.cpu() for k, v in model.state_dict().items()}, "args": vars(a)}, a.save)
        print("Saved", a.save)
        return

    y = np.array([r.sound for r in recs])
    people = np.array([r.creator for r in recs])
    all_y, all_plain, all_phone, all_id = [], [], [], []
    for k, (tr, te) in enumerate(StratifiedGroupKFold(a.folds, shuffle=True, random_state=0).split(y, y, people)):
        if a.only and k >= a.only:
            break
        model = train([recs[i] for i in tr], a, device, lambda s: print(s, flush=True))
        plain, phone, yy, who = judge_clips([recs[i] for i in te])
        pp, ph = chances(model, plain, device), chances(model, phone, device)
        print(f"  fold {k + 1} as recorded  {line(yy, pp.argmax(1))}\n  fold {k + 1} by phone     {line(yy, ph.argmax(1))}", flush=True)
        all_y.append(yy); all_plain.append(pp); all_phone.append(ph); all_id.append([recs[te[i]].id for i in who])
    y, pp, ph = np.concatenate(all_y), np.concatenate(all_plain), np.concatenate(all_phone)
    print(f"ALL as recorded {line(y, pp.argmax(1))}\nALL by phone    {line(y, ph.argmax(1))}")
    print(confusion_matrix(y, ph.argmax(1), labels=range(4)))
    np.savez(OUT / f"cv-{a.name}-{a.epochs}-{a.seed}.npz", y=y, plain=pp, phone=ph, id=np.concatenate(all_id))


if __name__ == "__main__":
    main()
