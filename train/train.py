"""Train Drip on recorded clips and write the model the phone runs.

Usage:
    .venv/bin/python train/train.py data/*.csv
    .venv/bin/python train/train.py data/*.csv --out web/model.json --hidden 32

Writes web/model.json (the model) and train/out/report.md (the real
accuracy numbers, tested on rooms the model never heard).
"""

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import sklearn

from drip_train import (
    GATED,
    LABELS,
    MIN_F1,
    check_inputs_for,
    export_model,
    forward,
    gate,
    leave_one_room_out,
    load_clips,
    make_model,
    report_markdown,
)

ROOT = Path(__file__).resolve().parents[1]


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv", nargs="+", help="CSV files downloaded from the recorder")
    ap.add_argument("--out", default=str(ROOT / "web" / "model.json"))
    ap.add_argument("--report", default=str(ROOT / "train" / "out" / "report.md"))
    ap.add_argument("--hidden", type=int, default=32, help="neurons in the hidden layer")
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args(argv)

    missing_files = [p for p in args.csv if not Path(p).is_file()]
    if missing_files:
        sys.exit(
            f"Can't find {', '.join(missing_files)}. "
            "Put the CSV from the recorder (Download CSV) in the data/ folder, then run this again."
        )

    ds = load_clips(args.csv)
    rooms = sorted(set(ds.rooms))
    print(f"Loaded {len(ds.y)} clips from {len(rooms)} rooms: {', '.join(rooms)}")
    missing = [l for l in LABELS if l not in ds.y]
    if missing:
        print(f"  Warning: no clips of {', '.join(missing)}. The model can't learn sounds it never heard.")
    if len(ds.sample_rates) > 1:
        rates = ", ".join(f"{r} Hz ({n})" for r, n in sorted(ds.sample_rates.items()))
        print(f"  Warning: clips were recorded at different sample rates: {rates}.")
        print("  The sound numbers shift between rates. Record everything on your demo phone.")

    ev = leave_one_room_out(ds, hidden=args.hidden, seed=args.seed)
    g = gate(ev)
    report = report_markdown(ds, ev, g, args.hidden)
    Path(args.report).parent.mkdir(parents=True, exist_ok=True)
    Path(args.report).write_text(report)

    print("\nTested on rooms it never heard:")
    for r in rooms:
        pr = ev.per_room[r]
        print(f"  {r:<24} {pr['accuracy']:>5.0%}  ({pr['n']} clips)")
    print()
    for l in LABELS:
        m = g[l]
        flag = "" if m["ok"] is None else ("  PASS" if m["ok"] else f"  FAIL (needs F1 {MIN_F1:.2f})")
        print(f"  {l:<8} precision {m['precision']:.2f}  recall {m['recall']:.2f}  F1 {m['f1']:.2f}{flag}")
    passed = all(g[l]["ok"] for l in GATED)

    # The final model learns from every room.
    model = make_model(args.hidden, args.seed).fit(ds.X, ds.y)
    meta = {
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sklearn": sklearn.__version__,
        "n_clips": len(ds.y),
        "rooms": rooms,
        "sample_rates": sorted(ds.sample_rates),
        "hidden": args.hidden,
        "held_out": {
            "per_room": ev.per_room,
            "per_class": {l: {k: g[l][k] for k in ("precision", "recall", "f1", "support")} for l in LABELS},
            "gate_passed": passed,
        },
    }
    exported = export_model(model, ds.feature_names, meta, check_inputs_for(ds))
    # Prove the exported numbers reproduce scikit-learn before writing them.
    diff = abs(forward(exported, ds.X) - model.predict_proba(ds.X)).max()
    if diff > 1e-9:
        sys.exit(f"Export check failed: max difference {diff}")
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(exported, separators=(",", ":")))

    print(f"\nWrote {args.out} and {args.report}")
    if passed:
        print("Gate PASSED: drip and running both reach F1 0.85 on unheard rooms. On to Phase 3.")
    else:
        print("Gate FAILED. Record more clips, especially 'quiet' noise and the sounds marked FAIL, then retrain.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
