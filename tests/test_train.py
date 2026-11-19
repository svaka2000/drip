"""Tests for the Drip training pipeline. Run: npm run test:py"""

import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "train"))

from drip_train import (  # noqa: E402
    LABELS,
    export_model,
    forward,
    gate,
    leave_one_room_out,
    load_clips,
    make_model,
    room_splits,
)
from fake_data import FEATURE_NAMES, fake_rows, write_csv  # noqa: E402


def write_tmp_csv(rows, name="clips.csv", feature_names=FEATURE_NAMES):
    d = Path(tempfile.mkdtemp())
    p = d / name
    write_csv(p, rows, feature_names)
    return p


class LoadClips(unittest.TestCase):
    def test_reads_recorder_csv(self):
        rows = fake_rows(n_per=5, rooms=("kitchen", "bath"), seed=1)
        ds = load_clips([write_tmp_csv(rows)])
        self.assertEqual(ds.X.shape, (len(rows), len(FEATURE_NAMES)))
        self.assertEqual(set(ds.y), set(LABELS))
        self.assertEqual(set(ds.rooms), {"kitchen", "bath"})
        self.assertEqual(ds.feature_names, FEATURE_NAMES)

    def test_dedupes_the_same_clip_across_downloads(self):
        rows = fake_rows(n_per=3, rooms=("kitchen", "bath"), seed=2)
        a = write_tmp_csv(rows, "a.csv")
        b = write_tmp_csv(rows[:5], "b.csv")
        ds = load_clips([a, b])
        self.assertEqual(len(ds.y), len(rows))

    def test_rejects_csv_with_different_feature_columns(self):
        rows = fake_rows(n_per=2, rooms=("kitchen",), seed=3)
        good = write_tmp_csv(rows, "good.csv")
        bad = write_tmp_csv([r[:-1] for r in rows], "bad.csv", FEATURE_NAMES[:-1])
        with self.assertRaises(ValueError):
            load_clips([good, bad])


class RoomSplits(unittest.TestCase):
    def test_test_room_is_never_in_training(self):
        rooms = ["a", "a", "b", "c", "b", "a"]
        seen = []
        for train_idx, test_idx, room in room_splits(rooms):
            self.assertTrue(all(rooms[i] == room for i in test_idx))
            self.assertTrue(all(rooms[i] != room for i in train_idx))
            seen.append(room)
        self.assertEqual(sorted(seen), ["a", "b", "c"])

    def test_needs_two_rooms(self):
        rows = fake_rows(n_per=4, rooms=("only",), seed=4)
        ds = load_clips([write_tmp_csv(rows)])
        with self.assertRaises(ValueError):
            leave_one_room_out(ds)


class Evaluate(unittest.TestCase):
    def test_every_clip_is_predicted_once_by_a_model_that_never_heard_its_room(self):
        rows = fake_rows(n_per=12, rooms=("kitchen", "bath", "garage"), seed=5)
        ds = load_clips([write_tmp_csv(rows)])
        ev = leave_one_room_out(ds)
        self.assertEqual(len(ev.y_pred), len(ds.y))
        self.assertEqual(set(ev.per_room), {"kitchen", "bath", "garage"})

    def test_gate_passes_on_easy_data_and_reports_f1(self):
        rows = fake_rows(n_per=30, rooms=("kitchen", "bath", "garage"), seed=6, separation=6.0)
        ds = load_clips([write_tmp_csv(rows)])
        g = gate(leave_one_room_out(ds))
        self.assertTrue(g["drip"]["ok"], g)
        self.assertTrue(g["running"]["ok"], g)
        self.assertGreaterEqual(g["drip"]["f1"], 0.85)

    def test_gate_fails_on_noise(self):
        rows = fake_rows(n_per=20, rooms=("kitchen", "bath"), seed=7, separation=0.0)
        ds = load_clips([write_tmp_csv(rows)])
        g = gate(leave_one_room_out(ds))
        self.assertFalse(g["drip"]["ok"] and g["running"]["ok"], g)


class Export(unittest.TestCase):
    def _trained(self, rooms=("kitchen", "bath"), labels=None, seed=8):
        rows = fake_rows(n_per=15, rooms=rooms, seed=seed, labels=labels)
        ds = load_clips([write_tmp_csv(rows)])
        model = make_model(seed=0).fit(ds.X, ds.y)
        return ds, model

    def test_export_matches_sklearn_predict_proba(self):
        ds, model = self._trained()
        exported = export_model(model, ds.feature_names, meta={}, check_inputs=ds.X[:3])
        rng = np.random.default_rng(0)
        xs = ds.X[rng.choice(len(ds.y), 10, replace=False)] + rng.normal(0, 0.1, (10, ds.X.shape[1]))
        np.testing.assert_allclose(forward(exported, xs), model.predict_proba(xs), atol=1e-9)
        self.assertEqual(exported["classes"], list(model.classes_))

    def test_export_includes_a_self_check_and_is_plain_json(self):
        ds, model = self._trained()
        exported = export_model(model, ds.feature_names, meta={"n_clips": 1}, check_inputs=ds.X[:3])
        round_trip = json.loads(json.dumps(exported))
        self.assertEqual(len(round_trip["check"]["inputs"]), 3)
        np.testing.assert_allclose(round_trip["check"]["probs"], model.predict_proba(ds.X[:3]), atol=1e-12)
        self.assertEqual(round_trip["feature_names"], FEATURE_NAMES)

    def test_two_class_models_use_a_logistic_output(self):
        ds, model = self._trained(labels=("drip", "quiet"))
        exported = export_model(model, ds.feature_names, meta={}, check_inputs=ds.X[:2])
        self.assertEqual(exported["out_activation"], "logistic")
        np.testing.assert_allclose(forward(exported, ds.X[:5]), model.predict_proba(ds.X[:5]), atol=1e-9)


class Cli(unittest.TestCase):
    def test_missing_csv_gives_a_plain_message(self):
        from train import main

        with self.assertRaises(SystemExit) as cm:
            main(["data/does-not-exist.csv"])
        self.assertIn("Put the CSV from the recorder", str(cm.exception.code))


if __name__ == "__main__":
    unittest.main()
