/* End-to-end UI test in jsdom: drives real click/input events against www/index.html. */
const assert = require('assert'); const fs = require('fs'); const path = require('path');
const { JSDOM } = require('jsdom');
const www = path.join(__dirname, '..', '..', 'offline');
const html = fs.readFileSync(path.join(www, 'index.html'), 'utf8').replace(/<script src="([^"]+)"><\/script>/g, '');
function boot(storage) {
  const dom = new JSDOM(html, { url: 'https://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; if (storage) w.localStorage.setItem('gdfit.v1', storage);
  const errs = []; w.addEventListener('error', e => errs.push(e.message));
  ['store', 'charts', 'app'].forEach(f => w.eval(fs.readFileSync(path.join(www, f + '.js'), 'utf8')));
  return { w, d: w.document, errs };
}
const click = (w, sel) => { const el = w.document.querySelector(sel); assert.ok(el, 'missing ' + sel); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); };
const setv = (w, id, v) => { const el = w.document.getElementById(id); assert.ok(el, 'missing #' + id); el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
const text = d => d.body.textContent;
let steps = 0; const ok = m => { steps++; console.log('  ok -', m); };

let { w, d, errs } = boot();
click(w, '[data-a=startEmpty]'); assert.ok(w.__fit.state.active); ok('start workout');
click(w, '[data-a=addEx]'); setv(w, 'pickQ', 'bench'); click(w, '#pickList [data-a=pickEx]');
assert.strictEqual(w.__fit.state.active.exercises[0].name, 'Barbell Bench Press'); ok('add exercise via picker');
setv(w, 'w0', '80'); setv(w, 'r0', '8'); setv(w, 'i0', '2'); click(w, '[data-a=addSet]');
let sets = w.__fit.state.active.exercises[0].sets; assert.deepStrictEqual([sets[0].w, sets[0].r, sets[0].rir], [80, 8, 2]); ok('log set (weight/reps/RIR)');
assert.ok(d.getElementById('restbar'), 'rest timer visible'); ok('rest timer starts after a set');
click(w, '[data-a=addSet]'); assert.strictEqual(w.__fit.state.active.exercises[0].sets.length, 2); ok('second set prefilled from previous');
click(w, '[data-a=editSet]'); setv(w, 'fW', '82,5'); click(w, '[data-a=saveSet]');
assert.strictEqual(w.__fit.state.active.exercises[0].sets[0].w, 82.5); ok('edit set (comma decimal)');
click(w, '[data-a=delSet][data-s="1"]'); assert.strictEqual(w.__fit.state.active.exercises[0].sets.length, 1); ok('delete set');
click(w, '[data-a=finish]'); assert.strictEqual(w.__fit.state.workouts.length, 1); assert.strictEqual(w.__fit.state.active, null); ok('finish workout -> history');
assert.ok(text(d).includes('Workout')); ok('history rendered');

/* history expand + save as template */
click(w, '[data-a=toggleHist]'); click(w, '[data-a=wkToTpl]'); assert.strictEqual(w.__fit.state.templates.length, 1); ok('save workout as template');
click(w, '[data-a=startTpl]'); assert.strictEqual(w.__fit.state.active.exercises.length, 1); ok('start from template');
click(w, '[data-a=discard]'); click(w, '[data-a=confirmYes]'); assert.strictEqual(w.__fit.state.active, null); ok('discard workout');

/* nutrition */
click(w, '[data-t=food]'); click(w, '[data-a=addFood]');
setv(w, 'fdName', 'Chicken'); setv(w, 'fdP', '40'); setv(w, 'fdC', '0'); setv(w, 'fdF', '5'); d.getElementById('fdSave').checked = true; click(w, '[data-a=saveFood]');
let f = w.__fit.state.foods[0]; assert.strictEqual(f.kcal, 205); assert.strictEqual(w.__fit.state.savedFoods.length, 1); ok('log food with auto calories + quick food');
click(w, '[data-a=quickAdd]'); assert.strictEqual(w.__fit.state.foods.length, 2); assert.ok(text(d).includes('410')); ok('quick add + daily total');

/* progress */
click(w, '[data-t=progress]'); click(w, '[data-a=addBw]'); setv(w, 'bwKg', '81.4'); click(w, '[data-a=saveBw]');
assert.strictEqual(w.__fit.state.bodyweight[0].kg, 81.4); assert.ok(d.querySelector('svg.chart')); ok('body weight + chart');

/* library: custom exercise + template editor */
click(w, '[data-t=lib]'); click(w, '[data-a=newEx]'); setv(w, 'exName', 'Zercher Squat'); click(w, '[data-a=saveEx]');
assert.ok(w.__fit.state.exercises.some(e => e.custom && e.name === 'Zercher Squat')); ok('create custom exercise');
click(w, '[data-a=libTab][data-t=templates]'); click(w, '[data-a=newTpl]'); setv(w, 'tplName', 'Leg day'); click(w, '[data-a=tplAddEx]'); setv(w, 'pickQ', 'zercher'); click(w, '#pickList [data-a=pickEx]');
click(w, '[data-a=tplSave]'); assert.ok(w.__fit.state.templates.some(t => t.name === 'Leg day' && t.exercises[0].name === 'Zercher Squat')); ok('create template');

/* settings */
click(w, '[data-t=settings]'); setv(w, 'pName', 'Dan'); setv(w, 'tK', '2800'); click(w, '[data-a=saveProfile]'); click(w, '[data-a=saveTargets]');
assert.strictEqual(w.__fit.state.profile.name, 'Dan'); assert.strictEqual(w.__fit.state.targets.kcal, 2800); ok('profile + targets save');

/* persistence: boot a NEW window from the stored JSON */
const raw = w.localStorage.getItem('gdfit.v1'); assert.ok(raw);
const b2 = boot(raw);
assert.strictEqual(b2.w.__fit.state.workouts.length, 1); assert.strictEqual(b2.w.__fit.state.foods.length, 2);
assert.strictEqual(b2.w.__fit.state.targets.kcal, 2800); assert.strictEqual(b2.w.__fit.state.bodyweight.length, 1); ok('data persists after "restart"');

/* active workout survives restart */
click(b2.w, '[data-t=train]'); click(b2.w, '[data-a=startEmpty]');
const b3 = boot(b2.w.localStorage.getItem('gdfit.v1')); assert.ok(b3.w.__fit.state.active); ok('in-progress workout survives restart');

/* backup/restore through the real import path */
const backup = JSON.stringify(w.FitStore.makeBackup(w.__fit.state));
const b4 = boot(); b4.w.__fit.importText(backup); click(b4.w, '[data-a=confirmYes]');
assert.strictEqual(b4.w.__fit.state.workouts.length, 1); assert.strictEqual(b4.w.__fit.state.profile.name, 'Dan'); assert.ok(b4.w.localStorage.getItem('gdfit.v1').includes('Dan')); ok('import backup restores + persists');
b4.w.__fit.importText('garbage'); assert.ok(b4.d.getElementById('toast').textContent.length); ok('import rejects invalid file');

assert.deepStrictEqual(errs.concat(b2.errs, b3.errs, b4.errs), []); ok('no runtime errors');
console.log(steps + ' UI checks passed');
process.exit(0);
