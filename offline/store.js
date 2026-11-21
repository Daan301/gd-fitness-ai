/* Data layer: state shape, persistence (localStorage), PR/volume maths, backup validation. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FitStore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var KEY = 'gdfit.v1';
  var VERSION = 1;
  var MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Glutes', 'Core', 'Cardio', 'Other'];
  var DEFAULT_EX = [
    ['Barbell Bench Press', 'Chest'], ['Incline Dumbbell Press', 'Chest'], ['Chest Fly', 'Chest'], ['Push-up', 'Chest'],
    ['Deadlift', 'Back'], ['Barbell Row', 'Back'], ['Pull-up', 'Back'], ['Lat Pulldown', 'Back'], ['Seated Cable Row', 'Back'],
    ['Overhead Press', 'Shoulders'], ['Dumbbell Lateral Raise', 'Shoulders'], ['Face Pull', 'Shoulders'],
    ['Barbell Curl', 'Biceps'], ['Dumbbell Curl', 'Biceps'], ['Hammer Curl', 'Biceps'],
    ['Triceps Pushdown', 'Triceps'], ['Skull Crusher', 'Triceps'], ['Dip', 'Triceps'],
    ['Back Squat', 'Legs'], ['Front Squat', 'Legs'], ['Leg Press', 'Legs'], ['Romanian Deadlift', 'Legs'],
    ['Leg Extension', 'Legs'], ['Leg Curl', 'Legs'], ['Calf Raise', 'Legs'], ['Walking Lunge', 'Legs'],
    ['Hip Thrust', 'Glutes'], ['Plank', 'Core'], ['Hanging Leg Raise', 'Core'], ['Cable Crunch', 'Core'],
    ['Running', 'Cardio'], ['Cycling', 'Cardio']
  ];

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function num(v, def) {
    if (v === null || v === undefined || v === '') return def;
    var n = parseFloat(String(v).replace(',', '.'));
    return isFinite(n) ? n : def;
  }
  function defaults() {
    return {
      version: VERSION,
      profile: { name: '', sex: 'male', age: 25, heightCm: 175, weightKg: 75, goal: 'maintain' },
      targets: { kcal: 2400, p: 150, c: 270, f: 70 },
      settings: { restSec: 90 },
      exercises: DEFAULT_EX.map(function (e, i) { return { id: 'ex' + (i + 1), name: e[0], muscle: e[1], custom: false }; }),
      templates: [], workouts: [], active: null, foods: [], savedFoods: [], bodyweight: []
    };
  }

  /* ---- maths ---- */
  function e1rm(w, r) { if (!(w > 0) || !(r > 0)) return 0; return r === 1 ? w : w * (1 + r / 30); }
  function setVolume(s) { return (s.w || 0) * (s.r || 0); }
  function workoutVolume(wk) {
    var t = 0;
    (wk.exercises || []).forEach(function (e) { (e.sets || []).forEach(function (s) { t += setVolume(s); }); });
    return t;
  }
  function workoutSetCount(wk) {
    var t = 0; (wk.exercises || []).forEach(function (e) { t += (e.sets || []).length; }); return t;
  }
  function sortedWorkouts(workouts) { return workouts.slice().sort(function (a, b) { return a.start - b.start; }); }

  function bestRecords(workouts, exId, excludeId) {
    var best = { weight: 0, e1rm: 0, setVolume: 0 };
    workouts.forEach(function (wk) {
      if (wk.id === excludeId) return;
      wk.exercises.forEach(function (e) {
        if (e.exId !== exId) return;
        e.sets.forEach(function (s) {
          best.weight = Math.max(best.weight, s.w || 0);
          best.e1rm = Math.max(best.e1rm, e1rm(s.w, s.r));
          best.setVolume = Math.max(best.setVolume, setVolume(s));
        });
      });
    });
    return best;
  }
  function exerciseHistory(workouts, exId) {
    var out = [];
    sortedWorkouts(workouts).forEach(function (wk) {
      var top = 0, best = 0, vol = 0, found = false;
      wk.exercises.forEach(function (e) {
        if (e.exId !== exId) return;
        e.sets.forEach(function (s) {
          found = true; top = Math.max(top, s.w || 0); best = Math.max(best, e1rm(s.w, s.r)); vol += setVolume(s);
        });
      });
      if (found) out.push({ date: dateKey(new Date(wk.start)), top: top, e1rm: best, volume: vol });
    });
    return out;
  }
  /* Personal records per exercise across finished workouts. */
  function allPRs(workouts, exercises) {
    var map = {};
    workouts.forEach(function (wk) {
      wk.exercises.forEach(function (e) {
        var m = map[e.exId] || (map[e.exId] = { exId: e.exId, name: e.name, weight: 0, weightReps: 0, weightDate: '', e1rm: 0, e1rmDate: '' });
        var d = dateKey(new Date(wk.start));
        e.sets.forEach(function (s) {
          if ((s.w || 0) > m.weight || ((s.w || 0) === m.weight && (s.r || 0) > m.weightReps)) { m.weight = s.w || 0; m.weightReps = s.r || 0; m.weightDate = d; }
          var est = e1rm(s.w, s.r);
          if (est > m.e1rm) { m.e1rm = est; m.e1rmDate = d; }
        });
      });
    });
    return Object.keys(map).map(function (k) {
      var x = map[k]; var ex = exercises.filter(function (e) { return e.id === k; })[0]; if (ex) x.name = ex.name; return x;
    }).filter(function (x) { return x.weight > 0 || x.e1rm > 0; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  /* Count how many sets in workout `wk` beat the best of all OTHER workouts (and earlier sets). */
  function countNewPRs(workouts, wk) {
    var n = 0;
    wk.exercises.forEach(function (e) {
      var prior = bestRecords(workouts, e.exId, wk.id);
      if (!(prior.e1rm > 0 || prior.weight > 0)) return;
      var run = { weight: prior.weight, e1rm: prior.e1rm };
      e.sets.forEach(function (s) {
        var est = e1rm(s.w, s.r);
        if ((s.w || 0) > run.weight || est > run.e1rm) n++;
        run.weight = Math.max(run.weight, s.w || 0); run.e1rm = Math.max(run.e1rm, est);
      });
    });
    return n;
  }
  function mondayKey(ts) {
    var d = new Date(ts); var day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return dateKey(d);
  }
  function weeklyVolume(workouts, nWeeks, now) {
    var weeks = [], d = new Date(now || Date.now());
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    for (var i = nWeeks - 1; i >= 0; i--) {
      var w = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7 * i);
      weeks.push({ key: dateKey(w), volume: 0, workouts: 0 });
    }
    workouts.forEach(function (wk) {
      var k = mondayKey(wk.start);
      weeks.forEach(function (w) { if (w.key === k) { w.volume += workoutVolume(wk); w.workouts++; } });
    });
    return weeks;
  }
  function dayTotals(foods, date) {
    var t = { kcal: 0, p: 0, c: 0, f: 0 };
    foods.forEach(function (f) { if (f.date === date) { t.kcal += f.kcal; t.p += f.p; t.c += f.c; t.f += f.f; } });
    return t;
  }
  function suggestTargets(p) {
    var w = num(p.weightKg, 75), h = num(p.heightCm, 175), a = num(p.age, 25);
    var bmr = 10 * w + 6.25 * h - 5 * a + (p.sex === 'female' ? -161 : 5);
    var adj = p.goal === 'cut' ? -400 : p.goal === 'bulk' ? 300 : 0;
    var kcal = Math.round((bmr * 1.55 + adj) / 10) * 10;
    var prot = Math.round(w * 2), fat = Math.round(w * 0.9);
    var carb = Math.max(0, Math.round((kcal - prot * 4 - fat * 9) / 4));
    return { kcal: kcal, p: prot, c: carb, f: fat };
  }

  /* ---- validation / migration (also used for backup import) ---- */
  function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }
  function str(x, d) { return typeof x === 'string' ? x : (d || ''); }
  function normSets(arr) {
    return (Array.isArray(arr) ? arr : []).map(function (s) {
      s = isObj(s) ? s : {};
      var rir = (s.rir === null || s.rir === undefined || s.rir === '') ? null : num(s.rir, null);
      return { id: str(s.id) || uid(), w: Math.max(0, num(s.w, 0)), r: Math.max(0, Math.round(num(s.r, 0))), rir: rir };
    });
  }
  function normWorkout(w) {
    w = isObj(w) ? w : {};
    return {
      id: str(w.id) || uid(), name: str(w.name, 'Workout') || 'Workout',
      start: num(w.start, Date.now()), end: num(w.end, num(w.start, Date.now())),
      exercises: (Array.isArray(w.exercises) ? w.exercises : []).map(function (e) {
        e = isObj(e) ? e : {};
        return { exId: str(e.exId), name: str(e.name, 'Exercise'), target: Math.max(0, Math.round(num(e.target, 0))), sets: normSets(e.sets) };
      })
    };
  }
  function normalize(d) {
    if (!isObj(d)) throw new Error('Not a valid backup file');
    var base = defaults();
    var out = defaults();
    out.profile = Object.assign(base.profile, isObj(d.profile) ? d.profile : {});
    out.targets = Object.assign(base.targets, isObj(d.targets) ? d.targets : {});
    out.settings = Object.assign(base.settings, isObj(d.settings) ? d.settings : {});
    if (Array.isArray(d.exercises) && d.exercises.length) {
      out.exercises = d.exercises.filter(isObj).map(function (e) {
        return { id: str(e.id) || uid(), name: str(e.name, 'Exercise'), muscle: MUSCLES.indexOf(e.muscle) >= 0 ? e.muscle : 'Other', custom: !!e.custom };
      });
    }
    out.templates = (Array.isArray(d.templates) ? d.templates : []).filter(isObj).map(function (t) {
      return { id: str(t.id) || uid(), name: str(t.name, 'Template'),
        exercises: (Array.isArray(t.exercises) ? t.exercises : []).filter(isObj).map(function (e) {
          return { exId: str(e.exId), name: str(e.name, 'Exercise'), sets: Math.max(1, Math.round(num(e.sets, 3))) };
        }) };
    });
    out.workouts = (Array.isArray(d.workouts) ? d.workouts : []).map(normWorkout);
    out.active = isObj(d.active) ? normWorkout(d.active) : null;
    var food = function (f) {
      return { id: str(f.id) || uid(), date: str(f.date, dateKey()), name: str(f.name, 'Food'),
        kcal: Math.max(0, num(f.kcal, 0)), p: Math.max(0, num(f.p, 0)), c: Math.max(0, num(f.c, 0)), f: Math.max(0, num(f.f, 0)) };
    };
    out.foods = (Array.isArray(d.foods) ? d.foods : []).filter(isObj).map(food);
    out.savedFoods = (Array.isArray(d.savedFoods) ? d.savedFoods : []).filter(isObj).map(food);
    out.bodyweight = (Array.isArray(d.bodyweight) ? d.bodyweight : []).filter(isObj).map(function (b) {
      return { id: str(b.id) || uid(), date: str(b.date, dateKey()), kg: num(b.kg, 0) };
    }).filter(function (b) { return b.kg > 0; });
    out.version = VERSION;
    return out;
  }

  /* ---- legacy offline app (storage key gdf-offline-v1) -> current format ---- */
  var LEGACY_KEY = 'gdf-offline-v1';
  function isLegacy(j) {
    return isObj(j) && !j.app && isObj(j.profile) && Array.isArray(j.workouts) && Array.isArray(j.food) && Array.isArray(j.weights);
  }
  function fromLegacy(j) {
    var out = defaults();
    var p = isObj(j.profile) ? j.profile : {};
    out.profile.name = str(p.name);
    out.profile.weightKg = num(p.weight, 0) > 0 ? num(p.weight, 75) : out.profile.weightKg;
    out.targets = { kcal: num(p.kcal, 2400), p: num(p.protein, 150), c: num(p.carbs, 270), f: num(p.fat, 70) };
    function exFor(name) {
      name = str(name, 'Exercise').trim() || 'Exercise';
      var low = name.toLowerCase();
      var hit = out.exercises.filter(function (e) { return e.name.toLowerCase() === low; })[0];
      if (!hit) { hit = { id: uid(), name: name, muscle: 'Other', custom: true }; out.exercises.push(hit); }
      return hit;
    }
    out.workouts = j.workouts.filter(isObj).map(function (w) {
      var sets = Array.isArray(w.sets) ? w.sets.filter(isObj) : [];
      if (!sets.length) return null;
      var start = Date.parse(w.started) || Date.parse(str(w.day)) || Date.now();
      var end = w.ended ? (Date.parse(w.ended) || start) : start;
      var order = [], byEx = {};
      sets.forEach(function (s) {
        var ex = exFor(s.exercise);
        if (!byEx[ex.id]) { byEx[ex.id] = { exId: ex.id, name: ex.name, target: 0, sets: [] }; order.push(ex.id); }
        byEx[ex.id].sets.push({ id: uid(), w: Math.max(0, num(s.kg, 0)), r: Math.max(0, Math.round(num(s.reps, 0))), rir: s.rir === undefined || s.rir === null || s.rir === '' ? null : num(s.rir, null) });
      });
      return { id: str(w.id) || uid(), name: str(w.title, 'Workout') || 'Workout', start: start, end: end, exercises: order.map(function (k) { return byEx[k]; }) };
    }).filter(Boolean);
    out.foods = j.food.filter(isObj).map(function (f) {
      return { id: str(f.id) || uid(), date: str(f.day, dateKey()), name: str(f.name, 'Food') + (f.meal ? ' (' + str(f.meal) + ')' : ''),
        kcal: num(f.kcal, 0), p: num(f.protein, 0), c: num(f.carbs, 0), f: num(f.fat, 0) };
    });
    out.bodyweight = j.weights.filter(isObj).map(function (b) { return { id: str(b.id) || uid(), date: str(b.day, dateKey()), kg: num(b.kg, 0) }; });
    return normalize(out);
  }
  function makeBackup(state) {
    return { app: 'gd-fitness-ai', version: VERSION, exportedAt: new Date().toISOString(), data: state };
  }
  function parseBackup(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { throw new Error('File is not valid JSON'); }
    if (isLegacy(j)) return fromLegacy(j);
    if (isObj(j) && j.app === 'gd-fitness-ai' && isObj(j.data)) return normalize(j.data);
    if (isObj(j) && (Array.isArray(j.workouts) || Array.isArray(j.exercises) || Array.isArray(j.foods))) return normalize(j);
    throw new Error('This does not look like a GD Fitness backup');
  }

  /* ---- persistence ---- */
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) {
        var old = localStorage.getItem(LEGACY_KEY);
        if (old) {
          var j = JSON.parse(old);
          if (isLegacy(j)) { var migrated = fromLegacy(j); save(migrated); return migrated; }
        }
        return defaults();
      }
      return normalize(JSON.parse(raw));
    } catch (e) { return defaults(); }
  }
  function save(state) {
    try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
  }

  return {
    KEY: KEY, MUSCLES: MUSCLES, uid: uid, dateKey: dateKey, num: num, defaults: defaults, e1rm: e1rm,
    setVolume: setVolume, workoutVolume: workoutVolume, workoutSetCount: workoutSetCount,
    bestRecords: bestRecords, exerciseHistory: exerciseHistory, allPRs: allPRs, countNewPRs: countNewPRs,
    weeklyVolume: weeklyVolume, dayTotals: dayTotals, suggestTargets: suggestTargets,
    normalize: normalize, isLegacy: isLegacy, fromLegacy: fromLegacy, makeBackup: makeBackup, parseBackup: parseBackup, load: load, save: save
  };
});
