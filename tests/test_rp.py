import os, secrets, sqlite3, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from app.db import db, initialize
from app.main import app
from app.security import set_password

DAY = "2026-11-19"
MESO = {
    "title": "Test meso", "weeks": 5,
    "muscles": [{"muscle": "Piept", "priority": "grow"}, {"muscle": "Biceps", "priority": "maintain"}],
    "days": [{"day_index": 0, "title": "Push", "exercises": [
        {"name": "Împins", "muscle": "Piept", "sets": 3, "low": 8, "high": 12, "start_kg": 60, "increment_kg": 2.5},
        {"name": "Flexii", "muscle": "Biceps", "sets": 3, "low": 10, "high": 15, "start_kg": 15}]}],
}


class RP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.env = patch.dict(os.environ, {"GD_DATA_DIR": cls.tmp.name, "GD_HTTPS": "0", "GD_ORIGIN": "", "GD_LOCAL_ENDPOINT": "http://127.0.0.1:11434"})
        cls.env.start(); initialize()
        cls.pw = secrets.token_urlsafe(24)
        with db(True) as c: set_password(c, cls.pw)
        with sqlite3.connect(Path(cls.tmp.name) / "fitness.sqlite3") as c:
            seed = sqlite3.connect(Path(cls.tmp.name) / "seed"); c.backup(seed); seed.close()

    @classmethod
    def tearDownClass(cls): cls.env.stop(); cls.tmp.cleanup()

    def setUp(self):
        with sqlite3.connect(Path(self.tmp.name) / "seed") as original, sqlite3.connect(Path(self.tmp.name) / "fitness.sqlite3") as fresh: original.backup(fresh)
        self.client = TestClient(app)
        res = self.client.post("/api/login", json={"password": self.pw}); self.assertEqual(res.status_code, 200, res.text)
        self.client.headers["X-GD-CSRF"] = res.json()["csrf"]

    def tearDown(self): self.client.close()

    def api(self, method, path, payload=None):
        r = self.client.request(method, "/api" + path, json=payload); self.assertEqual(r.status_code, 200, r.text[:300]); return r.json()

    def meso(self): return self.api("POST", "/rp/mesocycles", MESO)["id"]

    def week(self, n): return self.api("GET", f"/rp/mesocycles/active/week?week={n}")

    def test_migration_applied(self):
        with db() as c:
            self.assertEqual(c.execute("PRAGMA user_version").fetchone()[0], 4)
            names = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        self.assertTrue({"mesocycles", "muscle_feedback"} <= names)

    def test_no_active_meso(self): self.assertEqual(self.api("GET", "/rp/mesocycles/active/week"), {"active": None})

    def test_landmarks(self):
        lm = self.api("GET", "/rp/landmarks")
        self.assertIn("Piept", lm); self.assertTrue(lm["Piept"]["mev"] < lm["Piept"]["mav"] < lm["Piept"]["mrv"])

    def test_rir_progression_and_deload(self):
        self.meso()
        self.assertEqual([self.week(n)["target_rir"] for n in range(1, 6)], [3, 2, 1, 0, 4])
        self.assertEqual([self.week(n)["is_deload"] for n in range(1, 6)], [False] * 4 + [True])
        w1, w5 = self.week(1)["weekly_target_sets"], self.week(5)["weekly_target_sets"]
        self.assertEqual(w1, {"Piept": 3, "Biceps": 1})   # maintain -> 60% of 3 sets
        self.assertEqual(w5, {"Piept": 2, "Biceps": 1})   # deload roughly halves volume

    def test_feedback_adds_and_removes_sets(self):
        mid = self.meso()
        wid = self.api("POST", f"/rp/mesocycles/{mid}/start-session", {"day": DAY, "mesocycle_id": mid, "day_index": 0})["id"]
        up = self.api("POST", "/rp/feedback", {"workout_id": wid, "mesocycle_id": mid, "week": 1, "muscle": "Piept", "soreness": 0, "pump": 1, "workload": 1})
        self.assertEqual(up["recommended_set_delta"], 1)
        self.assertEqual(self.week(2)["weekly_target_sets"]["Piept"], 4)
        down = self.api("POST", "/rp/feedback", {"workout_id": wid, "mesocycle_id": mid, "week": 2, "muscle": "Piept", "soreness": 3, "pump": 2, "workload": 2})
        self.assertEqual(down["recommended_set_delta"], -1)
        self.assertEqual(self.week(3)["weekly_target_sets"]["Piept"], 3)

    def test_session_plan_and_logging_targets(self):
        mid = self.meso()
        s = self.api("POST", f"/rp/mesocycles/{mid}/start-session", {"day": DAY, "mesocycle_id": mid, "day_index": 0})
        self.assertEqual({e["target_rir"] for e in s["exercises"]}, {3})
        self.assertEqual(s["exercises"][0]["target_kg"], 60)
        r = self.client.post(f"/api/rp/mesocycles/{mid}/start-session", json={"day": DAY, "mesocycle_id": mid, "day_index": 0})
        self.assertEqual(r.status_code, 409)
        self.api("PUT", f"/workouts/{s['id']}/sets/one", {"exercise": "Împins", "muscle": "Piept", "reps": 9, "kg": 60, "rir": 2, "target_rir": 3, "target_reps": 8, "target_kg": 60, "set_type": "myorep"})

    def test_weight_progression_after_hitting_top_of_range(self):
        mid = self.meso()
        s = self.api("POST", f"/rp/mesocycles/{mid}/start-session", {"day": DAY, "mesocycle_id": mid, "day_index": 0})
        self.api("PUT", f"/workouts/{s['id']}/sets/one", {"exercise": "Împins", "muscle": "Piept", "reps": 12, "kg": 60, "rir": 3})
        nxt = self.week(1)["days"][0]["exercises"][0]
        self.assertEqual(nxt["target_kg"], 62.5); self.assertEqual(nxt["target_reps"], 8)

    def test_advance_week_then_finish(self):
        mid = self.meso()
        for expected in (2, 3, 4, 5): self.assertEqual(self.api("POST", f"/rp/mesocycles/{mid}/advance-week")["current_week"], expected)
        end = self.api("POST", f"/rp/mesocycles/{mid}/advance-week")
        self.assertFalse(end["active"]); self.assertEqual(self.api("GET", "/rp/mesocycles/active/week"), {"active": None})

    def test_only_one_active_meso(self):
        self.meso(); b = self.meso()
        self.assertEqual(self.api("GET", "/rp/mesocycles/active/week")["mesocycle_id"], b)
        self.assertEqual(sum(1 for m in self.api("GET", "/rp/mesocycles") if m.get("active")), 1)

    def test_csv_roundtrip_keeps_target_fields(self):
        w = self.api("POST", "/workouts", {"day": DAY})["id"]
        self.api("PUT", f"/workouts/{w}/sets/one", {"exercise": "Row", "muscle": "Spate", "reps": 8, "kg": 25, "target_rir": 2, "target_reps": 8, "target_kg": 25, "set_type": "mfd"})
        self.api("PUT", f"/workouts/{w}/sets/two", {"exercise": "Row", "muscle": "Spate", "reps": 8, "kg": 25})
        raw = self.client.get("/api/data/csv/workouts").content
        self.api("DELETE", "/records/workouts/" + w)
        r = self.client.post("/api/data/csv/workouts", files={"file": ("w.csv", raw)})
        self.assertEqual(r.status_code, 200, r.text); self.assertEqual(r.json()["imported"], 2)


if __name__ == "__main__": unittest.main()
