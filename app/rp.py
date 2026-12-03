import math
from fastapi import APIRouter, Depends, HTTPException
from .db import db, load, dumps, bodies, require
from .models import *
from .security import owner

router = APIRouter(prefix="/api/rp", dependencies=[Depends(owner)])

DEFAULT_LANDMARKS = {
    "Piept": {"mev": 6, "mav": 14, "mrv": 20},
    "Spate": {"mev": 8, "mav": 16, "mrv": 22},
    "Umeri": {"mev": 8, "mav": 16, "mrv": 24},
    "Biceps": {"mev": 6, "mav": 14, "mrv": 20},
    "Triceps": {"mev": 4, "mav": 10, "mrv": 16},
    "Cvadricepși": {"mev": 6, "mav": 14, "mrv": 20},
    "Femurali": {"mev": 4, "mav": 10, "mrv": 16},
    "Fesieri": {"mev": 4, "mav": 12, "mrv": 18},
    "Gambe": {"mev": 6, "mav": 14, "mrv": 20},
    "Antebrațe": {"mev": 4, "mav": 10, "mrv": 16},
    "Abdomen": {"mev": 4, "mav": 12, "mrv": 18},
}

def week_target_rir(week: int, total_weeks: int) -> int:
    if week >= total_weeks:
        return 4
    accum_weeks = max(1, total_weeks - 1)
    if accum_weeks == 1:
        return 0
    progress = (week - 1) / (accum_weeks - 1)
    return max(0, round(3 * (1 - progress)))

def autoregulate_delta(soreness: int, pump: int, workload: int) -> int:
    if soreness >= 3 or workload >= 3:
        return -1
    if soreness == 2 and workload == 2:
        return 0
    if soreness <= 1 and workload <= 2:
        return 1 if (workload <= 1 or pump <= 1) else 0
    return 0

def generate_week_targets(c, meso: dict, week: int) -> dict:
    total_weeks = meso["weeks"]
    is_deload = week >= total_weeks
    target_rir = week_target_rir(week, total_weeks)

    cumulative_delta = {}
    if week > 1 and not is_deload:
        for w in range(1, week):
            rows = c.execute(
                "SELECT muscle, body FROM muscle_feedback WHERE mesocycle_id=? AND week=?",
                (meso["id"], w),
            ).fetchall()
            week_buckets = {}
            for r in rows:
                fb = load(r["body"])
                week_buckets.setdefault(r["muscle"], []).append(
                    autoregulate_delta(fb["soreness"], fb["pump"], fb["workload"])
                )
            for m_name, deltas in week_buckets.items():
                cumulative_delta[m_name] = cumulative_delta.get(m_name, 0) + round(sum(deltas) / len(deltas))

    muscle_map = {m["muscle"]: m for m in meso["muscles"]}
    plan_days = []
    weekly_target_sets = {}

    for day in meso["days"]:
        day_exercises = []
        muscle_ex_seen = {}

        for ex in day["exercises"]:
            m_name = ex["muscle"]
            m_cfg = muscle_map.get(m_name)
            base_sets = ex["sets"]
            if m_cfg:
                if m_cfg["priority"] == "maintain":
                    base_sets = max(1, math.floor(base_sets * 0.6))
                elif m_cfg["priority"] == "emphasize":
                    base_sets = base_sets + 1

            idx = muscle_ex_seen.get(m_name, 0)
            muscle_ex_seen[m_name] = idx + 1
            m_delta = cumulative_delta.get(m_name, 0)
            ex_delta = m_delta if idx == 0 else 0

            target_sets = max(1, base_sets + ex_delta)
            if is_deload:
                target_sets = max(1, math.ceil(target_sets * 0.5))

            weekly_target_sets[m_name] = weekly_target_sets.get(m_name, 0) + target_sets

            last_row = c.execute(
                "SELECT body FROM sets WHERE json_extract(body, '$.exercise')=? ORDER BY created DESC LIMIT 1",
                (ex["name"],),
            ).fetchone()

            rec_kg = ex.get("start_kg", 0)
            rec_reps = ex["low"]
            if last_row:
                last = load(last_row[0])
                rec_kg = last.get("kg", rec_kg)
                last_reps = last.get("reps", ex["low"])
                last_rir = last.get("rir", target_rir)
                if is_deload:
                    rec_kg = round(rec_kg * 0.9 / 0.5) * 0.5
                    rec_reps = ex["low"]
                elif last_reps >= ex["high"] and last_rir <= target_rir + 1:
                    rec_kg = round((rec_kg + ex.get("increment_kg", 2.5)) * 2) / 2
                    rec_reps = ex["low"]
                else:
                    rec_reps = min(ex["high"], last_reps + 1)

            day_exercises.append({
                **ex,
                "target_sets": target_sets,
                "target_rir": target_rir,
                "target_kg": rec_kg,
                "target_reps": rec_reps,
                "is_deload": is_deload,
            })
        plan_days.append({**day, "exercises": day_exercises})

    feedback_rows = c.execute(
        "SELECT id, workout_id, week, muscle, body, created FROM muscle_feedback WHERE mesocycle_id=? AND week=? ORDER BY created DESC",
        (meso["id"], week),
    ).fetchall()
    feedback = [{"id": r["id"], "workout_id": r["workout_id"], "week": r["week"], "muscle": r["muscle"], **load(r["body"])} for r in feedback_rows]

    return {
        "mesocycle_id": meso["id"],
        "title": meso["title"],
        "week": week,
        "total_weeks": total_weeks,
        "is_deload": is_deload,
        "target_rir": target_rir,
        "muscles": meso["muscles"],
        "weekly_target_sets": weekly_target_sets,
        "days": plan_days,
        "feedback": feedback,
    }

@router.get("/landmarks")
def get_landmarks():
    return DEFAULT_LANDMARKS

@router.get("/mesocycles")
def list_mesocycles():
    with db() as c:
        return bodies(c, "mesocycles")

@router.post("/mesocycles")
def create_mesocycle(m: Mesocycle):
    with db(True) as c:
        if m.active:
            for r in c.execute("SELECT id, body FROM mesocycles"):
                obj = load(r["body"])
                if obj.get("active"):
                    obj["active"] = False
                    c.execute("UPDATE mesocycles SET body=? WHERE id=?", (dumps(obj), r["id"]))
        mid = uid()
        c.execute("INSERT INTO mesocycles VALUES(?,?)", (mid, dumps(asjson(m))))
    return {"id": mid}

@router.post("/mesocycles/{id}/activate")
def activate_mesocycle(id: ID):
    with db(True) as c:
        require(c.execute("SELECT 1 FROM mesocycles WHERE id=?", (id,)).fetchone())
        for r in c.execute("SELECT id, body FROM mesocycles"):
            obj = load(r["body"])
            obj["active"] = (r["id"] == id)
            c.execute("UPDATE mesocycles SET body=? WHERE id=?", (dumps(obj), r["id"]))
    return {"ok": True}

@router.delete("/mesocycles/{id}")
def delete_mesocycle(id: ID):
    with db(True) as c:
        if not c.execute("DELETE FROM mesocycles WHERE id=?", (id,)).rowcount:
            raise HTTPException(404, "Mezociclul lipsește.")
    return {"ok": True}

@router.get("/mesocycles/active/week")
def active_week_plan(week: int | None = None):
    with db() as c:
        active = next((m for m in bodies(c, "mesocycles") if m.get("active")), None)
        if not active:
            return {"active": None}
        target_week = week or active["current_week"]
        return {"active": True, **generate_week_targets(c, active, target_week)}

@router.post("/mesocycles/{id}/start-session")
def start_meso_session(id: ID, p: StartMesoSession):
    with db(True) as c:
        if c.execute("SELECT 1 FROM workouts WHERE ended IS NULL").fetchone():
            raise HTTPException(409, "Există deja o sesiune activă.")
        row = require(c.execute("SELECT body FROM mesocycles WHERE id=?", (id,)).fetchone())
        meso = {"id": id, **load(row[0])}
        target_week = p.week or meso["current_week"]
        week_plan = generate_week_targets(c, meso, target_week)
        day_obj = next((d for d in week_plan["days"] if d["day_index"] == p.day_index), None)
        if not day_obj:
            raise HTTPException(404, "Ziua selectată nu există în mezociclu.")
        plan_exercises = [
            {
                "name": ex["name"],
                "muscle": ex["muscle"],
                "indirect": ex.get("indirect", ""),
                "sets": ex["target_sets"],
                "low": ex["low"],
                "high": ex["high"],
                "target_rir": ex["target_rir"],
                "target_kg": ex["target_kg"],
                "target_reps": ex["target_reps"],
                "set_type": ex.get("set_type", "straight"),
                "mesocycle_id": id,
                "week": target_week,
            }
            for ex in day_obj["exercises"]
        ]
        wid = uid()
        title = f"{meso['title']} · S{target_week} · {day_obj['title']}"
        c.execute("INSERT INTO workouts VALUES(?,?,?,?,?,NULL)", (wid, p.day, title, dumps(plan_exercises), now()))
    return {"id": wid, "title": title, "exercises": plan_exercises}

@router.post("/mesocycles/{id}/advance-week")
def advance_week(id: ID):
    with db(True) as c:
        row = require(c.execute("SELECT body FROM mesocycles WHERE id=?", (id,)).fetchone())
        meso = load(row[0])
        if meso["current_week"] < meso["weeks"]:
            meso["current_week"] += 1
        else:
            meso["active"] = False
        c.execute("UPDATE mesocycles SET body=? WHERE id=?", (dumps(meso), id))
    return {"current_week": meso["current_week"], "active": meso["active"]}

@router.post("/feedback")
def submit_feedback(fb: MuscleFeedback):
    with db(True) as c:
        require(c.execute("SELECT 1 FROM workouts WHERE id=?", (fb.workout_id,)).fetchone())
        fid = uid()
        c.execute(
            "INSERT INTO muscle_feedback VALUES(?,?,?,?,?,?,?)",
            (fid, fb.workout_id, fb.mesocycle_id, fb.week, fb.muscle, dumps(asjson(fb)), now()),
        )
    return {"id": fid, "recommended_set_delta": autoregulate_delta(fb.soreness, fb.pump, fb.workload)}
