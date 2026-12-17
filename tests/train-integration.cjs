const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');
const BASE = process.env.AMULET_TEST_ROOT || path.resolve(__dirname, '..');

// Runs the real app.js state code with Train loaded, without a browser.
function harness() {
  const storage = new Map();
  const localStorage = { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) };
  const document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null };
  const window = { localStorage, setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {}, scrollTo: () => {}, matchMedia: () => ({ matches: true }) };
  const context = vm.createContext({ window, document, navigator: {}, Date, Intl, Map, Set, Math, Number, String, Boolean, Array, Object, JSON, RegExp, Symbol, Uint8Array,
    atob: value => Buffer.from(value, 'base64').toString('binary'), setTimeout: () => 1, clearTimeout: () => {}, clearInterval: () => {}, console });
  context.globalThis = context;
  vm.runInContext(fs.readFileSync(path.join(BASE, 'amulet.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(BASE, 'train.js'), 'utf8'), context);
  let source = fs.readFileSync(path.join(BASE, 'app.js'), 'utf8');
  source = source.replace(/  window\.Amulet\.mount\(\{[\s\S]*?\n  \}\);/, '');
  source = source.replace('  initialize();', '  // Initialization is not needed for these checks.');
  const cut = source.lastIndexOf('})();');
  source = source.slice(0, cut) + `
    window.__train = { normalizeState, logTrainWorkout, removeTrainWorkouts, getState: () => state, setState: next => { state = next; } };
  ` + source.slice(cut);
  vm.runInContext(source, context);
  return context.window.__train;
}

let passed = 0;
function test(name, fn) { fn(); passed += 1; console.log(`PASS ${name}`); }
const copy = value => JSON.parse(JSON.stringify(value));

test('the Train folder appears once for saved data that predates it', () => {
  const api = harness();
  const legacy = api.normalizeState({ visibleTopTabs: ['habits', 'exercise', 'amulet'], activeTopTab: 'amulet' });
  assert.deepEqual(copy(legacy.visibleTopTabs), ['habits', 'exercise', 'train', 'amulet'], 'hidden Caffeine stays hidden, Train is added');
  assert.deepEqual(copy(legacy.introducedTopTabs), ['train']);
  const hidden = api.normalizeState({ ...copy(legacy), visibleTopTabs: ['habits', 'exercise', 'amulet'] });
  assert.deepEqual(copy(hidden.visibleTopTabs), ['habits', 'exercise', 'amulet'], 'hiding Train afterwards sticks');
  const fresh = api.normalizeState({});
  assert.deepEqual(copy(fresh.visibleTopTabs), ['habits', 'exercise', 'train', 'caffeine', 'amulet']);
  assert.deepEqual(copy(fresh.training), copy({ minutes: 60, pace: 1.1, current: null, sessions: [] }));
});

test('finished workouts show in the Exercise tab and can be undone', () => {
  const api = harness();
  api.setState(api.normalizeState({}));
  const entry = api.logTrainWorkout('2026-12-16', ['legs', 'shoulders', 'nonsense'], 'ts_abc');
  assert.deepEqual(copy(entry.muscleGroups), ['legs', 'shoulders']);
  assert.equal(entry.trainId, 'ts_abc');
  assert.equal(entry.weight, 0);
  const saved = api.normalizeState(copy(api.getState()));
  assert.equal(saved.exercise.workouts['2026-12-16'][0].trainId, 'ts_abc', 'the Train link survives saving and syncing');
  api.removeTrainWorkouts('ts_abc');
  assert.equal(api.getState().exercise.workouts['2026-12-16'], undefined);
  assert.equal(api.logTrainWorkout('2099-01-01', ['legs'], 'ts_future'), null, 'future dates are refused like any log');
});

test('a hand-written workout keeps working without a Train link', () => {
  const api = harness();
  const state = api.normalizeState({ exercise: { workouts: { '2026-12-10': [{ id: 'w1', muscleGroups: ['pecs'], exerciseId: 'ex_benkpress', weight: 80, reps: 6, trainId: 'bad id!' }] } } });
  const workout = state.exercise.workouts['2026-12-10'][0];
  assert.equal(workout.trainId, undefined, 'invalid links are dropped');
  assert.equal(workout.e1rm, 96);
});

console.log(`${passed} Train integration tests passed`);
