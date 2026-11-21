(function () {
  'use strict';
  var S = window.FitStore, C = window.FitCharts;
  var state = S.load();
  var ui = { tab: 'train', foodDate: S.dateKey(), libTab: 'exercises', libQ: '', libMuscle: 'All', open: null,
    progEx: '', restEnd: 0, restTotal: 0, editor: null, pickCb: null, confirmFn: null };
  var $ = function (s) { return document.querySelector(s); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function n1(n) { return (Math.round(n * 10) / 10).toString(); }
  function fmtVol(v) { return v >= 10000 ? (v / 1000).toFixed(1) + 't' : Math.round(v) + 'kg'; }
  function persist() { if (!S.save(state)) toast('Could not save data – storage full?'); }
  function val(id) { var e = document.getElementById(id); return e ? e.value : ''; }
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.add('hidden'); }, 2600);
  }
  function openModal(html) { var m = $('#modal'); m.innerHTML = '<div class="sheet">' + html + '</div>'; m.classList.remove('hidden'); }
  function closeModal() { var m = $('#modal'); m.classList.add('hidden'); m.innerHTML = ''; ui.pickCb = null; ui.confirmFn = null; }
  function confirmBox(msg, label, fn) {
    ui.confirmFn = fn;
    openModal('<h3>Are you sure?</h3><p class="muted">' + esc(msg) + '</p><div class="btns"><button class="btn danger" data-a="confirmYes">' + esc(label) + '</button><button class="btn ghost" data-a="closeModal">Cancel</button></div>');
  }
  function getWk(w) { return w === 'a' ? state.active : state.workouts.filter(function (x) { return x.id === w; })[0]; }
  function exById(id) { return state.exercises.filter(function (e) { return e.id === id; })[0]; }

  /* ---------- views ---------- */
  function render() {
    var views = { train: viewTrain, food: viewFood, progress: viewProgress, lib: viewLib, settings: viewSettings };
    var tabs = [['train', 'Train', '🏋️'], ['food', 'Food', '🍽️'], ['progress', 'Progress', '📈'], ['lib', 'Library', '📚'], ['settings', 'Settings', '⚙️']];
    $('#app').innerHTML = views[ui.tab]() + '<nav class="nav">' + tabs.map(function (t) {
      return '<button class="' + (ui.tab === t[0] ? 'on' : '') + '" data-a="tab" data-t="' + t[0] + '"><span>' + t[2] + '</span>' + t[1] + '</button>';
    }).join('') + '</nav>';
    tick();
  }

  function lastTime(exId, excludeId) {
    var ws = state.workouts.filter(function (w) { return w.id !== excludeId; }).sort(function (a, b) { return b.start - a.start; });
    for (var i = 0; i < ws.length; i++) for (var j = 0; j < ws[i].exercises.length; j++) {
      var e = ws[i].exercises[j];
      if (e.exId === exId && e.sets.length) return e.sets;
    }
    return null;
  }
  function setLine(s) { return n1(s.w) + ' kg × ' + s.r + (s.rir != null ? ' · RIR ' + s.rir : ''); }

  function exerciseCard(wk, key, ei, editable) {
    var e = wk.exercises[ei];
    var prior = editable ? S.bestRecords(state.workouts, e.exId, wk.id) : null;
    var hasPrior = prior && (prior.e1rm > 0 || prior.weight > 0);
    var run = prior ? { weight: prior.weight, e1rm: prior.e1rm } : null;
    var rows = e.sets.map(function (s, si) {
      var pr = false;
      if (hasPrior) {
        var est = S.e1rm(s.w, s.r);
        pr = s.w > run.weight || est > run.e1rm;
        run.weight = Math.max(run.weight, s.w); run.e1rm = Math.max(run.e1rm, est);
      }
      return '<div class="setrow"><span class="n">' + (si + 1) + '</span><span class="v">' + esc(setLine(s)) + (pr ? ' <span class="pill pr">PR</span>' : '') + '</span>' +
        '<button class="btn sm icon" data-a="editSet" data-w="' + key + '" data-e="' + ei + '" data-s="' + si + '">Edit</button>' +
        '<button class="btn sm icon danger" data-a="delSet" data-w="' + key + '" data-e="' + ei + '" data-s="' + si + '">✕</button></div>';
    }).join('');
    var last = e.sets[e.sets.length - 1] || (lastTime(e.exId, wk.id) || []).slice(-1)[0] || { w: '', r: '', rir: '' };
    var prev = lastTime(e.exId, wk.id);
    var form = editable ? '<div class="addset"><div><label>Weight (kg)</label><input id="w' + ei + '" inputmode="decimal" value="' + esc(last.w === '' ? '' : n1(last.w)) + '"></div>' +
      '<div><label>Reps</label><input id="r' + ei + '" inputmode="numeric" value="' + esc(last.r) + '"></div>' +
      '<div><label>RIR</label><input id="i' + ei + '" inputmode="numeric" placeholder="–" value="' + esc(last.rir == null ? '' : last.rir) + '"></div>' +
      '<button class="btn primary" data-a="addSet" data-e="' + ei + '">Add</button></div>' : '';
    return '<div class="card"><div class="row" style="padding-top:0"><div class="grow"><h3>' + esc(e.name) + '</h3>' +
      '<div class="sub">' + (e.target ? 'Target ' + e.target + ' sets · ' : '') + (prev ? 'Last: ' + esc(prev.slice(0, 3).map(function (s) { return n1(s.w) + '×' + s.r; }).join(', ')) : 'No history yet') + '</div></div>' +
      (editable ? '<button class="btn sm icon danger" data-a="rmEx" data-e="' + ei + '">Remove</button>' : '') + '</div>' +
      (rows || '<div class="empty" style="padding:10px">No sets yet</div>') + form + '</div>';
  }

  function viewTrain() {
    if (state.active) return viewActive();
    var tpls = state.templates.map(function (t) {
      return '<div class="row"><div class="grow"><b>' + esc(t.name) + '</b><div class="sub">' + t.exercises.length + ' exercises</div></div><button class="btn sm primary" data-a="startTpl" data-id="' + t.id + '">Start</button></div>';
    }).join('') || '<div class="empty">No templates yet – create one in Library → Templates.</div>';
    var hist = state.workouts.slice().sort(function (a, b) { return b.start - a.start; }).slice(0, 40).map(function (w) {
      var open = ui.open === w.id;
      var dur = Math.max(1, Math.round((w.end - w.start) / 60000));
      var detail = open ? w.exercises.map(function (e, ei) {
        return '<div style="margin-top:8px"><b>' + esc(e.name) + '</b>' + e.sets.map(function (s, si) {
          return '<div class="setrow"><span class="n">' + (si + 1) + '</span><span class="v">' + esc(setLine(s)) + '</span>' +
            '<button class="btn sm icon" data-a="editSet" data-w="' + w.id + '" data-e="' + ei + '" data-s="' + si + '">Edit</button>' +
            '<button class="btn sm icon danger" data-a="delSet" data-w="' + w.id + '" data-e="' + ei + '" data-s="' + si + '">✕</button></div>';
        }).join('') + '</div>';
      }).join('') + '<div class="btns" style="margin-top:12px"><button class="btn sm" data-a="wkToTpl" data-id="' + w.id + '">Save as template</button><button class="btn sm danger" data-a="delWk" data-id="' + w.id + '">Delete workout</button></div>' : '';
      return '<div class="card"><div class="row" style="padding:0;border:0;cursor:pointer" data-a="toggleHist" data-id="' + w.id + '"><div class="grow"><b>' + esc(w.name) + '</b><div class="sub">' +
        new Date(w.start).toLocaleDateString() + ' · ' + dur + ' min · ' + S.workoutSetCount(w) + ' sets · ' + fmtVol(S.workoutVolume(w)) + '</div></div><span class="muted">' + (open ? '▾' : '▸') + '</span></div>' + detail + '</div>';
    }).join('') || '<div class="empty">Finished workouts will show up here.</div>';
    return '<h1>Train</h1><button class="btn primary block" data-a="startEmpty" style="margin-bottom:14px">+ Start empty workout</button>' +
      '<h2>Templates</h2><div class="card">' + tpls + '</div><h2>History</h2>' + hist;
  }

  function viewActive() {
    var wk = state.active;
    var rest = ui.restEnd > Date.now() ? restBar() : '';
    return rest + '<h1 style="display:flex;justify-content:space-between;align-items:center"><span id="wkname" data-a="renameWk">' + esc(wk.name) + ' ✎</span><span class="pill" id="elapsed"></span></h1>' +
      wk.exercises.map(function (e, i) { return exerciseCard(wk, 'a', i, true); }).join('') +
      '<button class="btn block" data-a="addEx" style="margin-bottom:10px">+ Add exercise</button>' +
      '<div class="grid2"><button class="btn primary" data-a="finish">Finish workout</button><button class="btn danger" data-a="discard">Discard</button></div>' +
      '<h2>Rest timer</h2><div class="btns"><button class="btn sm" data-a="rest" data-s="60">60s</button><button class="btn sm" data-a="rest" data-s="90">90s</button><button class="btn sm" data-a="rest" data-s="120">2 min</button><button class="btn sm" data-a="rest" data-s="180">3 min</button></div>';
  }
  function restBar() {
    return '<div class="rest" id="restbar"><span>⏱</span><span class="t" id="resttext">0:00</span><button data-a="restAdd" data-s="-15">−15</button><button data-a="restAdd" data-s="15">+15</button><button data-a="restSkip">Skip</button></div>';
  }

  function viewFood() {
    var d = ui.foodDate, t = S.dayTotals(state.foods, d), g = state.targets;
    function bar(label, v, goal, unit) {
      var pct = goal > 0 ? Math.min(100, v / goal * 100) : 0;
      return '<div class="macro"><div class="top"><span>' + label + '</span><span><b>' + Math.round(v) + '</b> / ' + Math.round(goal) + unit + '</span></div><div class="bar-wrap"><div class="bar-fill ' + (goal > 0 && v > goal ? 'over' : '') + '" style="width:' + pct + '%"></div></div></div>';
    }
    var left = g.kcal - t.kcal;
    var entries = state.foods.filter(function (f) { return f.date === d; }).map(function (f) {
      return '<div class="row"><div class="grow"><b>' + esc(f.name) + '</b><div class="sub">' + Math.round(f.kcal) + ' kcal · P ' + n1(f.p) + ' · C ' + n1(f.c) + ' · F ' + n1(f.f) + '</div></div>' +
        '<button class="btn sm icon" data-a="editFood" data-id="' + f.id + '">Edit</button><button class="btn sm icon danger" data-a="delFood" data-id="' + f.id + '">✕</button></div>';
    }).join('') || '<div class="empty">Nothing logged for this day.</div>';
    var quick = state.savedFoods.map(function (f) {
      return '<span class="chip" data-a="quickAdd" data-id="' + f.id + '">' + esc(f.name) + ' <i>' + Math.round(f.kcal) + '</i><b data-a="delQuick" data-id="' + f.id + '" style="color:var(--bad);padding-left:4px">×</b></span>';
    }).join('');
    return '<h1>Nutrition</h1><div class="card" style="display:flex;align-items:center;gap:8px"><button class="btn icon" data-a="foodDay" data-d="-1">‹</button><div class="grow right" style="text-align:center"><b>' + (d === S.dateKey() ? 'Today' : esc(d)) + '</b></div><button class="btn icon" data-a="foodDay" data-d="1">›</button></div>' +
      '<div class="card"><div class="big">' + Math.round(t.kcal) + ' <span class="muted" style="font-size:14px;font-weight:500">kcal · ' + (left >= 0 ? Math.round(left) + ' left' : Math.round(-left) + ' over') + '</span></div>' +
      bar('Calories', t.kcal, g.kcal, '') + bar('Protein', t.p, g.p, 'g') + bar('Carbs', t.c, g.c, 'g') + bar('Fat', t.f, g.f, 'g') + '</div>' +
      '<button class="btn primary block" data-a="addFood">+ Log food</button>' +
      (quick ? '<h2>Quick add</h2><div class="chips">' + quick + '</div>' : '') +
      '<h2>Food log</h2><div class="card">' + entries + '</div>';
  }

  function viewProgress() {
    var bw = state.bodyweight.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var bwTxt = bw.length ? n1(bw[bw.length - 1].kg) + ' kg' : '–';
    var delta = bw.length > 1 ? bw[bw.length - 1].kg - bw[0].kg : 0;
    var weeks = S.weeklyVolume(state.workouts, 8);
    var withHist = state.exercises.filter(function (e) { return S.exerciseHistory(state.workouts, e.id).length; });
    var ex = ui.progEx && withHist.some(function (e) { return e.id === ui.progEx; }) ? ui.progEx : (withHist[0] && withHist[0].id);
    var hist = ex ? S.exerciseHistory(state.workouts, ex) : [];
    var prs = S.allPRs(state.workouts, state.exercises);
    var thisWeek = weeks[weeks.length - 1];
    return '<h1>Progress</h1><div class="grid3" style="margin-bottom:12px"><div class="stat"><b>' + state.workouts.length + '</b><span>Workouts</span></div><div class="stat"><b>' + thisWeek.workouts + '</b><span>This week</span></div><div class="stat"><b>' + bwTxt + '</b><span>Body weight</span></div></div>' +
      '<h2>Body weight</h2><div class="card">' + C.line(bw.map(function (b) { return { x: b.date, y: b.kg }; }), ' kg') +
      (bw.length > 1 ? '<div class="sub" style="margin-top:6px">Change since first entry: ' + (delta > 0 ? '+' : '') + n1(delta) + ' kg</div>' : '') +
      '<button class="btn block" data-a="addBw" style="margin-top:10px">+ Log body weight</button>' +
      bw.slice(-5).reverse().map(function (b) { return '<div class="row"><div class="grow">' + esc(b.date) + '</div><b>' + n1(b.kg) + ' kg</b><button class="btn sm icon danger" data-a="delBw" data-id="' + b.id + '">✕</button></div>'; }).join('') + '</div>' +
      '<h2>Weekly volume (last 8 weeks)</h2><div class="card">' + C.bars(weeks.map(function (w) { return { x: w.key, y: w.volume }; }), ' kg') + '<div class="sub">Sets × reps × weight, week starting Monday</div></div>' +
      '<h2>Strength progression</h2><div class="card">' + (withHist.length ? '<select data-in="progEx">' + withHist.map(function (e) { return '<option value="' + e.id + '"' + (e.id === ex ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('') + '</select><div style="margin-top:10px">' +
        C.line(hist.map(function (h) { return { x: h.date, y: Math.round(h.e1rm * 10) / 10 }; }), ' kg') + '</div><div class="sub">Best estimated 1RM per workout (Epley)</div>' : '<div class="empty">Finish a workout to see strength charts.</div>') + '</div>' +
      '<h2>Personal records</h2><div class="card">' + (prs.map(function (p) {
        return '<div class="row"><div class="grow"><b>' + esc(p.name) + '</b><div class="sub">Heaviest ' + n1(p.weight) + ' kg × ' + p.weightReps + ' · ' + esc(p.weightDate) + '</div></div><div class="right"><b>' + Math.round(p.e1rm) + ' kg</b><div class="sub">est. 1RM</div></div></div>';
      }).join('') || '<div class="empty">No records yet.</div>') + '</div>';
  }

  function viewLib() {
    var seg = '<div class="seg"><button class="' + (ui.libTab === 'exercises' ? 'on' : '') + '" data-a="libTab" data-t="exercises">Exercises</button><button class="' + (ui.libTab === 'templates' ? 'on' : '') + '" data-a="libTab" data-t="templates">Templates</button></div>';
    if (ui.libTab === 'templates') return '<h1>Library</h1>' + seg + (ui.editor ? viewEditor() : viewTemplates());
    var q = ui.libQ.toLowerCase();
    var list = state.exercises.filter(function (e) { return (ui.libMuscle === 'All' || e.muscle === ui.libMuscle) && e.name.toLowerCase().indexOf(q) >= 0; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
    return '<h1>Library</h1>' + seg + '<input data-in="libQ" placeholder="Search exercises" value="' + esc(ui.libQ) + '">' +
      '<div class="chips" style="margin-top:10px;overflow:auto;flex-wrap:nowrap">' + ['All'].concat(S.MUSCLES).map(function (m) { return '<span class="chip" style="' + (ui.libMuscle === m ? 'border-color:var(--acc);color:var(--acc)' : '') + '" data-a="muscle" data-m="' + m + '">' + m + '</span>'; }).join('') + '</div>' +
      '<button class="btn primary block" data-a="newEx" style="margin:6px 0 12px">+ Custom exercise</button><div class="card">' +
      (list.map(function (e) { return '<div class="row"><div class="grow"><b>' + esc(e.name) + '</b><div class="sub">' + e.muscle + (e.custom ? ' · custom' : '') + '</div></div>' + (e.custom ? '<button class="btn sm icon" data-a="editEx" data-id="' + e.id + '">Edit</button><button class="btn sm icon danger" data-a="delEx" data-id="' + e.id + '">✕</button>' : '') + '</div>'; }).join('') || '<div class="empty">No exercises match.</div>') + '</div>';
  }
  function viewTemplates() {
    return '<button class="btn primary block" data-a="newTpl" style="margin-bottom:12px">+ New template</button><div class="card">' +
      (state.templates.map(function (t) {
        return '<div class="row"><div class="grow"><b>' + esc(t.name) + '</b><div class="sub">' + esc(t.exercises.map(function (e) { return e.name; }).join(', ') || 'Empty') + '</div></div><button class="btn sm icon" data-a="editTpl" data-id="' + t.id + '">Edit</button><button class="btn sm icon danger" data-a="delTpl" data-id="' + t.id + '">✕</button></div>';
      }).join('') || '<div class="empty">No templates yet.</div>') + '</div>';
  }
  function viewEditor() {
    var t = ui.editor;
    return '<div class="card"><label>Template name</label><input id="tplName" value="' + esc(t.name) + '">' +
      t.exercises.map(function (e, i) {
        return '<div class="row"><div class="grow"><b>' + esc(e.name) + '</b></div><input style="width:64px" inputmode="numeric" data-in="tplSets" data-i="' + i + '" value="' + e.sets + '"><span class="sub">sets</span><button class="btn sm icon danger" data-a="tplRm" data-i="' + i + '">✕</button></div>';
      }).join('') + '<button class="btn block" data-a="tplAddEx" style="margin-top:10px">+ Add exercise</button></div>' +
      '<div class="grid2"><button class="btn primary" data-a="tplSave">Save template</button><button class="btn ghost" data-a="tplCancel">Cancel</button></div>';
  }

  function viewSettings() {
    var p = state.profile, g = state.targets;
    function opt(v, l, cur) { return '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + l + '</option>'; }
    return '<h1>Settings</h1><div class="card"><h3>Profile</h3><label>Name</label><input id="pName" value="' + esc(p.name) + '">' +
      '<div class="grid2"><div><label>Sex</label><select id="pSex">' + opt('male', 'Male', p.sex) + opt('female', 'Female', p.sex) + '</select></div><div><label>Age</label><input id="pAge" inputmode="numeric" value="' + p.age + '"></div>' +
      '<div><label>Height (cm)</label><input id="pH" inputmode="decimal" value="' + p.heightCm + '"></div><div><label>Weight (kg)</label><input id="pW" inputmode="decimal" value="' + p.weightKg + '"></div></div>' +
      '<label>Goal</label><select id="pGoal">' + opt('cut', 'Lose fat', p.goal) + opt('maintain', 'Maintain', p.goal) + opt('bulk', 'Build muscle', p.goal) + '</select>' +
      '<button class="btn primary block" data-a="saveProfile" style="margin-top:12px">Save profile</button></div>' +
      '<div class="card"><h3>Daily nutrition targets</h3><div class="grid2"><div><label>Calories</label><input id="tK" inputmode="numeric" value="' + g.kcal + '"></div><div><label>Protein (g)</label><input id="tP" inputmode="numeric" value="' + g.p + '"></div>' +
      '<div><label>Carbs (g)</label><input id="tC" inputmode="numeric" value="' + g.c + '"></div><div><label>Fat (g)</label><input id="tF" inputmode="numeric" value="' + g.f + '"></div></div>' +
      '<div class="btns" style="margin-top:12px"><button class="btn primary" data-a="saveTargets">Save targets</button><button class="btn" data-a="suggest">Suggest from profile</button></div></div>' +
      '<div class="card"><h3>Workout</h3><label>Default rest timer (seconds)</label><input id="sRest" inputmode="numeric" value="' + state.settings.restSec + '"><button class="btn block" data-a="saveRest" style="margin-top:10px">Save</button></div>' +
      '<div class="card"><h3>Backup &amp; restore</h3><p class="sub">All data lives only on this phone. Export a JSON backup regularly – uninstalling the app erases its data.</p>' +
      '<div class="btns"><button class="btn primary" data-a="export">Export backup</button><button class="btn" data-a="import">Import backup</button><button class="btn" data-a="copyJson">Copy JSON</button></div>' +
      '<input type="file" id="importFile" accept="application/json,.json" style="display:none"></div>' +
      '<div class="card"><h3>Danger zone</h3><button class="btn danger block" data-a="reset" style="margin-top:8px">Erase all data</button></div>' +
      '<p class="muted" style="text-align:center">GD Fitness AI · offline · ' + state.workouts.length + ' workouts stored</p>';
  }

  /* ---------- timers ---------- */
  function fmtT(ms) { var s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function beep() {
    try { var A = window.AudioContext || window.webkitAudioContext; var c = new A(), o = c.createOscillator(), g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.value = 0.2; o.start(); setTimeout(function () { o.stop(); c.close(); }, 350); } catch (e) { /* ignore */ }
  }
  function tick() {
    var el = $('#elapsed');
    if (el && state.active) { var m = Math.floor((Date.now() - state.active.start) / 60000); el.textContent = m + ' min'; }
    var rt = $('#resttext');
    if (ui.restEnd && ui.restEnd <= Date.now()) {
      ui.restEnd = 0; try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) { /* ignore */ }
      beep(); toast('Rest over – next set!'); if (ui.tab === 'train') render(); return;
    }
    if (rt) rt.textContent = fmtT(ui.restEnd - Date.now());
  }
  setInterval(tick, 500);
  function startRest(sec) { ui.restEnd = Date.now() + sec * 1000; ui.restTotal = sec; }

  /* ---------- exercise picker ---------- */
  function pickExercise(cb) {
    ui.pickCb = cb;
    openModal('<h3>Choose exercise</h3><input data-in="pickQ" placeholder="Search…" id="pickQ"><div class="pick" id="pickList">' + pickList('') + '</div><button class="btn ghost block" data-a="closeModal" style="margin-top:10px">Cancel</button>');
  }
  function pickList(q) {
    q = q.toLowerCase();
    return state.exercises.filter(function (e) { return e.name.toLowerCase().indexOf(q) >= 0; }).sort(function (a, b) { return a.name.localeCompare(b.name); })
      .map(function (e) { return '<div class="row" data-a="pickEx" data-id="' + e.id + '"><div class="grow"><b>' + esc(e.name) + '</b></div><span class="pill">' + e.muscle + '</span></div>'; }).join('') || '<div class="empty">No match – create a custom exercise in Library.</div>';
  }

  /* ---------- forms ---------- */
  function setForm(title, s, saveAction, extra) {
    openModal('<h3>' + title + '</h3><div class="grid3"><div><label>Weight (kg)</label><input id="fW" inputmode="decimal" value="' + n1(s.w) + '"></div><div><label>Reps</label><input id="fR" inputmode="numeric" value="' + s.r + '"></div><div><label>RIR</label><input id="fI" inputmode="numeric" value="' + (s.rir == null ? '' : s.rir) + '"></div></div>' +
      '<div class="btns" style="margin-top:14px"><button class="btn primary" data-a="' + saveAction + '" ' + extra + '>Save</button><button class="btn ghost" data-a="closeModal">Cancel</button></div>');
  }
  function foodForm(f) {
    f = f || { name: '', kcal: '', p: '', c: '', f: '' };
    openModal('<h3>' + (f.id ? 'Edit food' : 'Log food') + '</h3><label>Name</label><input id="fdName" value="' + esc(f.name) + '"><div class="grid2"><div><label>Calories (blank = auto)</label><input id="fdK" inputmode="decimal" value="' + esc(f.kcal) + '"></div><div><label>Protein (g)</label><input id="fdP" inputmode="decimal" value="' + esc(f.p) + '"></div><div><label>Carbs (g)</label><input id="fdC" inputmode="decimal" value="' + esc(f.c) + '"></div><div><label>Fat (g)</label><input id="fdF" inputmode="decimal" value="' + esc(f.f) + '"></div></div>' +
      (f.id ? '' : '<label style="display:flex;gap:8px;align-items:center;color:var(--txt)"><input type="checkbox" id="fdSave" style="width:auto;min-height:0"> Save to quick foods</label>') +
      '<div class="btns" style="margin-top:14px"><button class="btn primary" data-a="saveFood" data-id="' + (f.id || '') + '">Save</button><button class="btn ghost" data-a="closeModal">Cancel</button></div>');
  }
  function readFood() {
    var p = Math.max(0, S.num(val('fdP'), 0)), c = Math.max(0, S.num(val('fdC'), 0)), f = Math.max(0, S.num(val('fdF'), 0));
    var k = S.num(val('fdK'), null); if (k === null) k = p * 4 + c * 4 + f * 9;
    return { name: val('fdName').trim() || 'Food', kcal: Math.max(0, k), p: p, c: c, f: f };
  }
  function exForm(e) {
    e = e || { name: '', muscle: 'Chest' };
    openModal('<h3>' + (e.id ? 'Edit exercise' : 'New exercise') + '</h3><label>Name</label><input id="exName" value="' + esc(e.name) + '"><label>Muscle group</label><select id="exMuscle">' +
      S.MUSCLES.map(function (m) { return '<option' + (m === e.muscle ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select><div class="btns" style="margin-top:14px"><button class="btn primary" data-a="saveEx" data-id="' + (e.id || '') + '">Save</button><button class="btn ghost" data-a="closeModal">Cancel</button></div>');
  }

  /* ---------- backup ---------- */
  function plugin(n) { var c = window.Capacitor; return c && c.Plugins && c.Plugins[n]; }
  function exportData() {
    var json = JSON.stringify(S.makeBackup(state), null, 2);
    var fname = 'gd-fitness-backup-' + S.dateKey() + '.json';
    var FS = plugin('Filesystem'), SH = plugin('Share');
    if (FS && SH) {
      FS.writeFile({ path: fname, data: json, directory: 'CACHE', encoding: 'utf8' })
        .then(function (r) { return SH.share({ title: 'GD Fitness backup', url: r.uri, dialogTitle: 'Save or send backup' }); })
        .then(function () { toast('Backup ready'); })
        .catch(function (err) { if (!/cancel/i.test(String(err && err.message || err))) { toast('Share failed – downloading instead'); webDownload(json, fname); } });
      return;
    }
    webDownload(json, fname);
  }
  function webDownload(json, fname) {
    try {
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = fname;
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000); toast('Backup downloaded');
    } catch (e) { copyJson(); }
  }
  function copyJson() {
    var json = JSON.stringify(S.makeBackup(state), null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(json).then(function () { toast('Backup JSON copied'); }, showJson); } else showJson();
    function showJson() { openModal('<h3>Backup JSON</h3><p class="muted">Select all and copy.</p><textarea readonly id="jsonOut">' + esc(json) + '</textarea><button class="btn block" data-a="closeModal" style="margin-top:10px">Close</button>'); }
  }
  function importText(text) {
    var data;
    try { data = S.parseBackup(text); } catch (e) { toast(e.message); return; }
    ui.confirmFn = function () { state = data; persist(); ui.restEnd = 0; ui.editor = null; closeModal(); render(); toast('Backup restored'); };
    openModal('<h3>Restore backup?</h3><p class="muted">This replaces ALL current data with: ' + data.workouts.length + ' workouts, ' + data.foods.length + ' food entries, ' + data.bodyweight.length + ' weight entries, ' + data.exercises.length + ' exercises.</p><div class="btns"><button class="btn primary" data-a="confirmYes">Replace data</button><button class="btn ghost" data-a="closeModal">Cancel</button></div>');
  }

  /* ---------- actions ---------- */
  var A = {
    tab: function (d) { ui.tab = d.t; ui.editor = null; render(); window.scrollTo(0, 0); },
    closeModal: closeModal,
    confirmYes: function () { var f = ui.confirmFn; closeModal(); if (f) f(); },
    startEmpty: function () { state.active = { id: S.uid(), name: 'Workout', start: Date.now(), end: Date.now(), exercises: [] }; persist(); render(); },
    startTpl: function (d) {
      var t = state.templates.filter(function (x) { return x.id === d.id; })[0]; if (!t) return;
      state.active = { id: S.uid(), name: t.name, start: Date.now(), end: Date.now(), exercises: t.exercises.map(function (e) { return { exId: e.exId, name: (exById(e.exId) || e).name, target: e.sets, sets: [] }; }) };
      persist(); render();
    },
    renameWk: function () { openModal('<h3>Workout name</h3><input id="wkN" value="' + esc(state.active.name) + '"><div class="btns" style="margin-top:14px"><button class="btn primary" data-a="saveWkName">Save</button><button class="btn ghost" data-a="closeModal">Cancel</button></div>'); },
    saveWkName: function () { state.active.name = val('wkN').trim() || 'Workout'; persist(); closeModal(); render(); },
    addEx: function () { pickExercise(function (id) { var e = exById(id); state.active.exercises.push({ exId: id, name: e.name, target: 0, sets: [] }); persist(); render(); }); },
    pickEx: function (d) { var cb = ui.pickCb; closeModal(); if (cb) cb(d.id); },
    rmEx: function (d) { var e = state.active.exercises[+d.e]; confirmBox('Remove ' + e.name + ' and its sets from this workout?', 'Remove', function () { state.active.exercises.splice(+d.e, 1); persist(); render(); }); },
    addSet: function (d) {
      var i = +d.e, w = S.num(val('w' + i), null), r = S.num(val('r' + i), null), rir = S.num(val('i' + i), null);
      if (w === null || w < 0) return toast('Enter a weight (0 for bodyweight)');
      if (r === null || r < 1) return toast('Enter the number of reps');
      state.active.exercises[i].sets.push({ id: S.uid(), w: w, r: Math.round(r), rir: rir === null ? null : rir });
      startRest(state.settings.restSec); persist(); render();
    },
    editSet: function (d) { var s = getWk(d.w).exercises[+d.e].sets[+d.s]; setForm('Edit set', s, 'saveSet', 'data-w="' + d.w + '" data-e="' + d.e + '" data-s="' + d.s + '"'); },
    saveSet: function (d) {
      var w = S.num(val('fW'), null), r = S.num(val('fR'), null), rir = S.num(val('fI'), null);
      if (w === null || w < 0 || r === null || r < 1) return toast('Enter valid weight and reps');
      var s = getWk(d.w).exercises[+d.e].sets[+d.s]; s.w = w; s.r = Math.round(r); s.rir = rir; persist(); closeModal(); render();
    },
    delSet: function (d) { getWk(d.w).exercises[+d.e].sets.splice(+d.s, 1); persist(); render(); },
    rest: function (d) { startRest(+d.s); render(); },
    restAdd: function (d) { ui.restEnd = Math.max(Date.now() + 1000, ui.restEnd + (+d.s) * 1000); tick(); },
    restSkip: function () { ui.restEnd = 0; render(); },
    finish: function () {
      var wk = state.active; wk.exercises = wk.exercises.filter(function (e) { return e.sets.length; });
      if (!wk.exercises.length) return confirmBox('No sets were logged, so this workout will be discarded.', 'Discard', function () { state.active = null; ui.restEnd = 0; persist(); render(); });
      wk.end = Date.now();
      var prs = S.countNewPRs(state.workouts, wk);
      state.workouts.push(wk); state.active = null; ui.restEnd = 0; persist(); render();
      toast('Workout saved' + (prs ? ' · ' + prs + ' new PR' + (prs > 1 ? 's' : '') + ' 🎉' : ''));
    },
    discard: function () { confirmBox('Discard this workout and all its sets?', 'Discard', function () { state.active = null; ui.restEnd = 0; persist(); render(); }); },
    toggleHist: function (d) { ui.open = ui.open === d.id ? null : d.id; render(); },
    delWk: function (d) { confirmBox('Delete this workout permanently?', 'Delete', function () { state.workouts = state.workouts.filter(function (w) { return w.id !== d.id; }); ui.open = null; persist(); render(); }); },
    wkToTpl: function (d) {
      var w = getWk(d.id);
      state.templates.push({ id: S.uid(), name: w.name, exercises: w.exercises.map(function (e) { return { exId: e.exId, name: e.name, sets: Math.max(1, e.sets.length) }; }) });
      persist(); render(); toast('Template saved');
    },
    /* food */
    foodDay: function (d) { var dt = new Date(ui.foodDate + 'T12:00:00'); dt.setDate(dt.getDate() + (+d.d)); ui.foodDate = S.dateKey(dt); render(); },
    addFood: function () { foodForm(); },
    editFood: function (d) { foodForm(state.foods.filter(function (f) { return f.id === d.id; })[0]); },
    saveFood: function (d) {
      var f = readFood();
      if (d.id) { var x = state.foods.filter(function (q) { return q.id === d.id; })[0]; Object.assign(x, f); }
      else {
        state.foods.push(Object.assign({ id: S.uid(), date: ui.foodDate }, f));
        var cb = document.getElementById('fdSave'); if (cb && cb.checked) state.savedFoods.push(Object.assign({ id: S.uid(), date: '' }, f));
      }
      persist(); closeModal(); render();
    },
    delFood: function (d) { state.foods = state.foods.filter(function (f) { return f.id !== d.id; }); persist(); render(); },
    quickAdd: function (d) { var q = state.savedFoods.filter(function (f) { return f.id === d.id; })[0]; if (!q) return; state.foods.push({ id: S.uid(), date: ui.foodDate, name: q.name, kcal: q.kcal, p: q.p, c: q.c, f: q.f }); persist(); render(); toast('Added ' + q.name); },
    delQuick: function (d) { state.savedFoods = state.savedFoods.filter(function (f) { return f.id !== d.id; }); persist(); render(); },
    /* progress */
    addBw: function () { openModal('<h3>Log body weight</h3><label>Weight (kg)</label><input id="bwKg" inputmode="decimal" value="' + (state.bodyweight.length ? n1(state.bodyweight[state.bodyweight.length - 1].kg) : '') + '"><label>Date</label><input id="bwDate" type="date" value="' + S.dateKey() + '"><div class="btns" style="margin-top:14px"><button class="btn primary" data-a="saveBw">Save</button><button class="btn ghost" data-a="closeModal">Cancel</button></div>'); },
    saveBw: function () {
      var kg = S.num(val('bwKg'), null), date = val('bwDate') || S.dateKey();
      if (kg === null || kg < 20 || kg > 400) return toast('Enter a realistic weight in kg');
      state.bodyweight = state.bodyweight.filter(function (b) { return b.date !== date; });
      state.bodyweight.push({ id: S.uid(), date: date, kg: kg }); persist(); closeModal(); render();
    },
    delBw: function (d) { state.bodyweight = state.bodyweight.filter(function (b) { return b.id !== d.id; }); persist(); render(); },
    /* library */
    libTab: function (d) { ui.libTab = d.t; ui.editor = null; render(); },
    muscle: function (d) { ui.libMuscle = d.m; render(); },
    newEx: function () { exForm(); },
    editEx: function (d) { exForm(exById(d.id)); },
    saveEx: function (d) {
      var name = val('exName').trim(); if (!name) return toast('Give the exercise a name');
      if (d.id) { var e = exById(d.id); e.name = name; e.muscle = val('exMuscle'); }
      else state.exercises.push({ id: S.uid(), name: name, muscle: val('exMuscle'), custom: true });
      persist(); closeModal(); render();
    },
    delEx: function (d) { confirmBox('Delete this custom exercise? Past workouts keep their data.', 'Delete', function () { state.exercises = state.exercises.filter(function (e) { return e.id !== d.id; }); persist(); render(); }); },
    newTpl: function () { ui.editor = { id: '', name: '', exercises: [] }; render(); },
    editTpl: function (d) { var t = state.templates.filter(function (x) { return x.id === d.id; })[0]; ui.editor = JSON.parse(JSON.stringify(t)); render(); },
    delTpl: function (d) { confirmBox('Delete this template?', 'Delete', function () { state.templates = state.templates.filter(function (t) { return t.id !== d.id; }); persist(); render(); }); },
    tplAddEx: function () { ui.editor.name = val('tplName'); pickExercise(function (id) { var e = exById(id); ui.editor.exercises.push({ exId: id, name: e.name, sets: 3 }); render(); }); },
    tplRm: function (d) { ui.editor.name = val('tplName'); ui.editor.exercises.splice(+d.i, 1); render(); },
    tplCancel: function () { ui.editor = null; render(); },
    tplSave: function () {
      var t = ui.editor; t.name = val('tplName').trim();
      if (!t.name) return toast('Give the template a name');
      if (!t.exercises.length) return toast('Add at least one exercise');
      if (t.id) { var i = state.templates.findIndex(function (x) { return x.id === t.id; }); state.templates[i] = t; } else { t.id = S.uid(); state.templates.push(t); }
      ui.editor = null; persist(); render(); toast('Template saved');
    },
    /* settings */
    saveProfile: function () {
      state.profile = { name: val('pName').trim(), sex: val('pSex'), age: S.num(val('pAge'), 25), heightCm: S.num(val('pH'), 175), weightKg: S.num(val('pW'), 75), goal: val('pGoal') };
      persist(); toast('Profile saved');
    },
    saveTargets: function () {
      state.targets = { kcal: Math.max(0, S.num(val('tK'), 0)), p: Math.max(0, S.num(val('tP'), 0)), c: Math.max(0, S.num(val('tC'), 0)), f: Math.max(0, S.num(val('tF'), 0)) };
      persist(); toast('Targets saved');
    },
    suggest: function () {
      A.saveProfile(); var t = S.suggestTargets(state.profile); state.targets = t; persist(); render(); toast('Targets set: ' + t.kcal + ' kcal');
    },
    saveRest: function () { var s = S.num(val('sRest'), 90); state.settings.restSec = Math.min(900, Math.max(10, Math.round(s))); persist(); toast('Saved'); },
    export: exportData, copyJson: copyJson,
    import: function () { $('#importFile').click(); },
    reset: function () { confirmBox('This permanently erases every workout, food entry and setting on this device. Export a backup first if unsure.', 'Erase everything', function () { state = S.defaults(); persist(); render(); toast('All data erased'); }); }
  };

  document.addEventListener('click', function (e) {
    var m = $('#modal'); if (e.target === m) return closeModal();
    var el = e.target.closest('[data-a]'); if (!el) return;
    var fn = A[el.dataset.a]; if (!fn) return;
    e.stopPropagation(); fn(el.dataset, e);
  });
  document.addEventListener('input', function (e) {
    var k = e.target.dataset && e.target.dataset.in; if (!k) return;
    if (k === 'pickQ') $('#pickList').innerHTML = pickList(e.target.value);
    else if (k === 'libQ') { ui.libQ = e.target.value; var pos = e.target.selectionStart; render(); var i = document.querySelector('[data-in="libQ"]'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }
    else if (k === 'tplSets') ui.editor.exercises[+e.target.dataset.i].sets = Math.max(1, Math.round(S.num(e.target.value, 3)));
  });
  document.addEventListener('change', function (e) {
    if (e.target.dataset && e.target.dataset.in === 'progEx') { ui.progEx = e.target.value; render(); }
    if (e.target.id === 'importFile' && e.target.files && e.target.files[0]) {
      var rd = new FileReader(); rd.onload = function () { importText(String(rd.result)); }; rd.onerror = function () { toast('Could not read file'); };
      rd.readAsText(e.target.files[0]); e.target.value = '';
    }
  });
  window.__fit = { get state() { return state; }, render: render, importText: importText };
  render();
})();
