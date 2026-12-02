CREATE TABLE IF NOT EXISTS mesocycles (
    id TEXT PRIMARY KEY,
    body TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS muscle_feedback (
    id TEXT PRIMARY KEY,
    workout_id TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    mesocycle_id TEXT REFERENCES mesocycles(id) ON DELETE SET NULL,
    week INTEGER NOT NULL,
    muscle TEXT NOT NULL,
    body TEXT NOT NULL,
    created TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS feedback_by_meso ON muscle_feedback(mesocycle_id, week, muscle);
PRAGMA user_version=4;
