"""Write tests/fixtures/model.fixture.json: a model trained on FAKE data,
used only so tests/model.test.js can check that JavaScript reproduces
scikit-learn's probabilities. Re-run after changing the export format.

Usage: .venv/bin/python train/make_fixture.py
"""

import json
from pathlib import Path

import numpy as np

from drip_train import export_model, load_clips, make_model
from fake_data import fake_rows, write_csv

ROOT = Path(__file__).resolve().parents[1]
out = ROOT / "tests" / "fixtures" / "model.fixture.json"
tmp = ROOT / "train" / "out" / "FAKE-fixture-clips.csv"
tmp.parent.mkdir(parents=True, exist_ok=True)
out.parent.mkdir(parents=True, exist_ok=True)

write_csv(tmp, fake_rows(n_per=20, rooms=("kitchen", "bath"), seed=11))
ds = load_clips([tmp])
model = make_model(hidden=16, seed=0).fit(ds.X, ds.y)
rng = np.random.default_rng(1)
check = ds.X[rng.choice(len(ds.y), 6, replace=False)]
exported = export_model(model, ds.feature_names, {"note": "FAKE data, test fixture only"}, check)
out.write_text(json.dumps(exported))
print(f"Wrote {out}")
