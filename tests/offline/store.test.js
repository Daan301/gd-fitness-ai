const assert = require('assert');
const S = require('../../offline/store.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('  ok -', name); };
const mk = (start, exId, sets) => ({ id: 'w' + start, name: 'W', start, end: start + 3600000, exercises: [{ exId, name: 'Bench', target: 0, sets: sets.map(([w, r, rir], i) => ({ id: 's' + i, w, r, rir })) }] });

t('e1rm / volume maths', () => {
  assert.strictEqual(S.e1rm(100, 1), 100);
  assert.ok(Math.abs(S.e1rm(100, 10) - 133.333) < 0.01);
  assert.strictEqual(S.e1rm(0, 5), 0);
  assert.strictEqual(S.workoutVolume(mk(1, 'a', [[100, 5], [80, 10]])), 1300);
});
t('comma decimal input parsing', () => { assert.strictEqual(S.num('82,5', 0), 82.5); assert.strictEqual(S.num('abc', 7), 7); assert.strictEqual(S.num('', null), null); });
t('PR detection ignores first-ever lift and counts improvements', () => {
  const a = mk(1000, 'bp', [[100, 5]]);
  assert.strictEqual(S.countNewPRs([a], a), 0);
  const b = mk(2000, 'bp', [[100, 5], [105, 5], [105, 4]]);
  assert.strictEqual(S.countNewPRs([a, b], b), 1);
});
t('allPRs picks heaviest and best e1RM', () => {
  const a = mk(Date.UTC(2026, 0, 5), 'bp', [[100, 5], [90, 12]]);
  const p = S.allPRs([a], [{ id: 'bp', name: 'Bench' }])[0];
  assert.strictEqual(p.weight, 100); assert.ok(p.e1rm >= 116);
});
t('exerciseHistory is chronological', () => {
  const h = S.exerciseHistory([mk(3e9, 'bp', [[80, 5]]), mk(1e9, 'bp', [[60, 5]])], 'bp');
  assert.deepStrictEqual(h.map(x => x.top), [60, 80]);
});
t('weeklyVolume buckets by Monday', () => {
  const now = new Date(2026, 10, 18, 12).getTime(); // Wed 18 Nov 2026
  const w = mk(new Date(2026, 10, 16, 9).getTime(), 'bp', [[100, 10]]); // Monday same week
  const old = mk(new Date(2026, 10, 15, 9).getTime(), 'bp', [[100, 10]]); // Sunday previous week
  const r = S.weeklyVolume([w, old], 4, now);
  assert.strictEqual(r[3].volume, 1000); assert.strictEqual(r[2].volume, 1000); assert.strictEqual(r[3].key, '2026-11-16');
});
t('dayTotals', () => {
  const t2 = S.dayTotals([{ date: 'd', kcal: 100, p: 1, c: 2, f: 3 }, { date: 'd', kcal: 50, p: 1, c: 1, f: 1 }, { date: 'x', kcal: 999, p: 9, c: 9, f: 9 }], 'd');
  assert.deepStrictEqual(t2, { kcal: 150, p: 2, c: 3, f: 4 });
});
t('suggestTargets is sane', () => {
  const x = S.suggestTargets({ sex: 'male', age: 25, heightCm: 180, weightKg: 80, goal: 'maintain' });
  assert.ok(x.kcal > 2400 && x.kcal < 3200 && x.p === 160);
});
t('backup round-trip preserves data', () => {
  const s = S.defaults(); s.workouts.push(mk(5, 'bp', [[100, 5, 2]])); s.foods.push({ id: 'f', date: '2026-01-01', name: 'Egg', kcal: 70, p: 6, c: 0, f: 5 });
  s.bodyweight.push({ id: 'b', date: '2026-01-01', kg: 80 }); s.templates.push({ id: 't', name: 'Push', exercises: [{ exId: 'bp', name: 'Bench', sets: 4 }] });
  const back = S.parseBackup(JSON.stringify(S.makeBackup(s)));
  assert.deepStrictEqual(back.workouts, s.workouts); assert.deepStrictEqual(back.foods, s.foods);
  assert.deepStrictEqual(back.bodyweight, s.bodyweight); assert.deepStrictEqual(back.templates, s.templates);
});
t('import rejects garbage and sanitises bad fields', () => {
  assert.throws(() => S.parseBackup('not json')); assert.throws(() => S.parseBackup('{"hello":1}')); assert.throws(() => S.parseBackup('[1,2]'));
  const b = S.parseBackup('{"workouts":[{"exercises":[{"sets":[{"w":"x","r":-4}]}]}],"bodyweight":[{"kg":0}],"foods":[{"kcal":"abc"}]}');
  assert.strictEqual(b.workouts[0].exercises[0].sets[0].w, 0); assert.strictEqual(b.workouts[0].exercises[0].sets[0].r, 0);
  assert.strictEqual(b.bodyweight.length, 0); assert.strictEqual(b.foods[0].kcal, 0); assert.ok(b.exercises.length > 10);
});
t('legacy offline-app data converts (and legacy backups import)', () => {
  const old = { profile: { name: 'Dan', weight: 105, kcal: 2700, protein: 200, fat: 80, carbs: 295 },
    workouts: [{ id: 'a', title: 'Push', day: '2026-11-01', started: '2026-11-01T10:00:00.000Z', ended: '2026-11-01T11:00:00.000Z', sets: [{ exercise: 'barbell bench press', kg: 80, reps: 8, rir: 2 }, { exercise: 'Zercher Squat', kg: 60, reps: 5, rir: 1 }] }, { id: 'b', title: 'Empty', day: '2026-11-02', started: '2026-11-02T10:00:00.000Z', ended: null, sets: [] }],
    food: [{ id: 'f', day: '2026-11-01', name: 'Rice', meal: 'Lunch', kcal: 200, protein: 4, carbs: 44, fat: 1 }], weights: [{ id: 'w', kg: 104.5, day: '2026-11-01' }] };
  assert.ok(S.isLegacy(old));
  const m = S.parseBackup(JSON.stringify(old));
  assert.strictEqual(m.workouts.length, 1); assert.strictEqual(m.workouts[0].exercises.length, 2);
  assert.strictEqual(m.workouts[0].exercises[0].exId, 'ex1'); assert.strictEqual(m.workouts[0].exercises[0].sets[0].w, 80);
  assert.ok(m.exercises.some(e => e.custom && e.name === 'Zercher Squat'));
  assert.deepStrictEqual(m.targets, { kcal: 2700, p: 200, c: 295, f: 80 });
  assert.strictEqual(m.foods[0].p, 4); assert.strictEqual(m.bodyweight[0].kg, 104.5); assert.strictEqual(m.profile.weightKg, 105);
});
t('load() migrates legacy localStorage once', () => {
  const mem = {}; global.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
  mem['gdf-offline-v1'] = JSON.stringify({ profile: { name: 'Dan', weight: 100, kcal: 2500, protein: 200, fat: 85, carbs: 234 }, workouts: [], food: [{ id: 'x', day: '2026-11-01', name: 'Egg', kcal: 70, protein: 6, carbs: 0, fat: 5 }], weights: [] });
  const st = S.load(); assert.strictEqual(st.foods.length, 1); assert.ok(mem['gdfit.v1']); assert.ok(mem['gdf-offline-v1']);
  delete global.localStorage;
});
console.log(n + ' store tests passed');
