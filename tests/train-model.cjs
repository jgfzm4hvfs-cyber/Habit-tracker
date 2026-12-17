const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(process.env.AMULET_TEST_ROOT || path.join(__dirname, '..'));

// Pure checks of the Train workout builder. Nothing here touches saved data.
const context = vm.createContext({ window: {}, document: { getElementById: () => null }, Date, Intl, Map, Set, Number, String, Boolean, Object, Array, JSON, Math, Symbol, RegExp, console });
context.globalThis = context;
vm.runInContext(fs.readFileSync(path.join(root, 'amulet.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'train.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'sync-merge.js'), 'utf8'), context);
const Train = context.window.Train;
const T = Train.model;
const copy = value => JSON.parse(JSON.stringify(value));
const DAY = '2026-12-17';

let passed = 0;
function test(name, fn) { fn(); passed += 1; console.log(`PASS ${name}`); }

function exerciseWith(entries) {
  const workouts = {};
  entries.forEach(([date, groups, extra = {}], index) => {
    (workouts[date] ||= []).push({ id: `w${index}`, muscleGroups: groups, exerciseId: extra.exerciseId || 'ex_benkpress', weight: extra.weight || 0, reps: extra.reps || 0, createdAt: `${date}T10:00:00.000Z`, ...(extra.trainId ? { trainId: extra.trainId } : {}) });
  });
  return { exercises: [{ id: 'ex_benkpress', name: 'Benkpress' }, { id: 'ex_incline', name: 'Incline benk manualer' }, { id: 'ex_pulldown_rygg', name: 'Pull down rygg' }], workouts };
}
function build(options = {}) {
  const training = options.training || Train.buildTemplate();
  const exercise = options.exercise || exerciseWith([]);
  const date = options.date || DAY;
  const status = T.muscleStatus(training, exercise, date);
  const plan = T.generate({ minutes: options.minutes || 60, pace: options.pace || 1.1, sore: options.sore || [], status, lastUsed: T.lastUsedMap(training), date, avoid: options.avoid });
  return { plan, view: T.describe(plan, options.pace || 1.1), status };
}
const histories = [
  exerciseWith([]),
  exerciseWith([['2026-12-15', ['legs', 'shoulders', 'biceps', 'abs']], ['2026-12-16', ['pecs', 'triceps', 'shoulders']], ['2026-12-13', ['back', 'biceps']]]),
  exerciseWith([['2026-12-16', ['back', 'biceps']], ['2026-12-14', ['pecs', 'triceps']], ['2026-12-12', ['legs', 'marklift']]]),
  exerciseWith([['2026-12-17', ['legs']], ['2026-12-16', ['pecs', 'shoulders']]]),
];
const allPlans = [];
for (const exercise of histories) for (const minutes of T.TIME_CHOICES) allPlans.push({ minutes, ...build({ exercise, minutes }) });

test('every exercise has a drawing, valid muscles and swap targets', () => {
  for (const ex of T.EXERCISES) {
    assert.ok(T.FIGURES[ex.fig], `${ex.id} drawing`);
    assert.match(T.figure(ex.fig), /^<svg viewBox=/);
    assert.ok(Object.keys(ex.muscles).every(m => T.MUSCLES[m]), `${ex.id} muscles`);
    assert.ok(Object.values(ex.muscles).some(share => share === 1), `${ex.id} has a direct muscle`);
    assert.ok(ex.swaps.every(id => T.LIBRARY[id]), `${ex.id} swaps`);
    assert.ok(ex.reps[0] < ex.reps[1]);
  }
  assert.ok(!T.EXERCISES.some(ex => /calf/i.test(ex.name)), 'calves stay out of the plan');
});

test('plans fit the time chosen and are never empty', () => {
  for (const { minutes, view } of allPlans) {
    assert.ok(view.count >= 2, `${minutes} min has exercises`);
    assert.ok(view.seconds <= minutes * 60 + 150, `${minutes} min plan estimated ${Math.round(view.seconds / 60)} min`);
    assert.ok(view.seconds >= minutes * 60 * 0.7, `${minutes} min plan uses the time (${Math.round(view.seconds / 60)} min)`);
  }
});

test('more time means more work', () => {
  for (const exercise of histories) {
    const sets = T.TIME_CHOICES.map(minutes => build({ exercise, minutes }).view.sets);
    for (let i = 1; i < sets.length; i += 1) assert.ok(sets[i] >= sets[i - 1], `sets grow with time: ${sets.join(', ')}`);
  }
});

test('paired exercises never train the same muscle and two heavy lifts are never paired', () => {
  for (const { view } of allPlans) {
    for (const block of view.blocks) {
      assert.ok(block.items.length <= 2);
      if (block.items.length < 2) continue;
      const [a, b] = block.items;
      const overlap = Object.entries(a.ex.muscles).some(([m, share]) => share >= 0.5 && (b.ex.muscles[m] || 0) >= 0.5);
      assert.equal(overlap, false, `${a.ex.id} + ${b.ex.id}`);
      assert.ok(!(a.ex.kind === 'heavy' && b.ex.kind === 'heavy'), `${a.ex.id} + ${b.ex.id}`);
      assert.ok(!block.items.some(i => i.ex.flag === 'elbow') || !block.items.some(i => i.ex.kind === 'heavy'), 'overhead triceps never pairs with a heavy lift');
    }
  }
});

test('no muscle gets more than 8 direct sets in one session and no movement repeats', () => {
  for (const { view } of allPlans) {
    const direct = {};
    const patterns = {};
    for (const block of view.blocks) for (const item of block.items) {
      Object.entries(item.ex.muscles).forEach(([m, share]) => { if (share >= 1) direct[m] = (direct[m] || 0) + item.sets; });
      patterns[item.ex.pattern] = (patterns[item.ex.pattern] || 0) + 1;
    }
    Object.values(direct).forEach(sets => assert.ok(sets <= 8));
    Object.entries(patterns).forEach(([pattern, count]) => assert.ok(count <= (['curl', 'lateral'].includes(pattern) ? 2 : 1), pattern));
  }
});

test('sore muscles are left out, directly and as helpers, and a sore lower back drops RDLs', () => {
  const sorePlans = [['chest'], ['lats'], ['triceps'], ['quads', 'hamstrings'], ['lowerBack'], ['shoulders', 'biceps']];
  for (const sore of sorePlans) {
    for (const exercise of histories) {
      const { view } = build({ exercise, minutes: 75, sore });
      const muscles = new Set(sore.flatMap(id => T.SORE_CHOICES.find(c => c.id === id).muscles));
      for (const block of view.blocks) for (const item of block.items) {
        Object.entries(item.ex.muscles).forEach(([m, share]) => assert.ok(!(share >= 0.5 && muscles.has(m)), `${sore} excludes ${item.ex.id}`));
        if (sore.includes('lowerBack')) assert.notEqual(item.ex.flag, 'back');
      }
    }
  }
});

test('overhead triceps work comes after pressing or pushdowns, or gets light pushdowns first', () => {
  let seen = 0;
  for (const { view } of allPlans) {
    let warm = false;
    for (const block of view.blocks) {
      for (const item of block.items) {
        if (item.ex.flag === 'elbow') {
          seen += 1;
          if (!warm) assert.equal(item.ramp[0][0], 'pushdown', 'cold elbow starts with light pushdowns');
        }
      }
      if (block.items.some(item => ['flatPress', 'inclinePress', 'overheadPress', 'tricepsPushdown'].includes(item.ex.pattern))) warm = true;
    }
  }
  assert.ok(seen > 0, 'overhead extensions are used');
});

test('quads and chest start with a squat or press before isolation work', () => {
  for (const { view, minutes } of allPlans) {
    for (const muscle of ['quads', 'chest']) {
      const items = view.blocks.flatMap(block => block.items).filter(item => item.ex.muscles[muscle] === 1);
      if (!items.length || items.some(item => item.ex.kind !== 'isolation')) continue;
      const heavy = view.blocks.flatMap(block => block.items).filter(item => item.ex.kind === 'heavy').length;
      assert.ok(heavy >= (minutes <= 30 ? 1 : minutes <= 75 ? 2 : 3), `${muscle} isolation only when heavy slots are full (${minutes} min)`);
    }
  }
});

test('heavy lifts come first and get the full warm-up; later exercises for a warm muscle need less', () => {
  for (const { view } of allPlans) {
    const heavyBlocks = view.blocks.map(block => block.items.some(item => item.ex.kind === 'heavy'));
    const firstLight = heavyBlocks.indexOf(false);
    assert.ok(firstLight < 0 || heavyBlocks.slice(firstLight).every(isHeavy => !isHeavy), 'blocks with heavy lifts come first');
    const warm = new Set();
    for (const block of view.blocks) {
      for (const item of block.items) {
        const primary = Object.entries(item.ex.muscles).find(([, s]) => s === 1)[0];
        if (item.ex.kind === 'heavy' && !warm.has(primary)) assert.equal(item.ramp.length, 3, `${item.ex.id} full ramp`);
        if (item.ex.kind === 'isolation' && warm.has(primary) && item.ex.flag !== 'elbow') assert.equal(item.ramp.length, 0, `${item.ex.id} already warm`);
      }
      block.items.forEach(item => Object.entries(item.ex.muscles).forEach(([m, s]) => { if (s >= 0.5) warm.add(m); }));
    }
  }
});

test('muscles trained hard today or yesterday are rested; small muscles come back sooner', () => {
  const { view } = build({ exercise: exerciseWith([['2026-12-17', ['legs']], ['2026-12-16', ['pecs']]]), minutes: 60 });
  const direct = new Set(view.blocks.flatMap(block => block.items.flatMap(item => Object.entries(item.ex.muscles).filter(([, s]) => s === 1).map(([m]) => m))));
  assert.ok(!direct.has('quads'), 'quads trained today are not trained again');
  assert.ok(!direct.has('chest'), 'chest trained yesterday waits');
  const status = T.muscleStatus(Train.buildTemplate(), exerciseWith([['2026-12-16', ['shoulders']]]), DAY);
  assert.equal(status.sideDelts.days, 1);
});

test('a week of sessions lands every muscle near its weekly target', () => {
  const training = Train.buildTemplate();
  const exercise = exerciseWith([]);
  const schedule = [['2026-12-21', 70], ['2026-12-22', 60], ['2026-12-24', 75], ['2026-12-25', 60], ['2026-12-26', 45], ['2026-12-28', 70], ['2026-12-29', 60], ['2026-12-31', 75], ['2027-01-01', 60], ['2027-01-02', 45]];
  for (const [date, minutes] of schedule) {
    const status = T.muscleStatus(training, exercise, date);
    const plan = T.generate({ minutes, pace: 1.1, status, lastUsed: T.lastUsedMap(training), date });
    T.finishSession(training, plan, { now: `${date}T18:00:00.000Z` });
  }
  const week = T.muscleStatus(training, exercise, '2027-01-02');
  for (const [muscle, info] of Object.entries(T.MUSCLES)) {
    if (info.passive) continue;
    assert.ok(week[muscle].week >= info.target * 0.85, `${muscle}: ${week[muscle].week}/${info.target}`);
    assert.ok(week[muscle].week <= info.target * 1.6, `${muscle} not overloaded: ${week[muscle].week}`);
  }
  const legDays = training.sessions.filter(s => s.items.some(i => T.LIBRARY[i.ex].muscles.quads === 1 || T.LIBRARY[i.ex].muscles.hamstrings === 1)).length;
  assert.ok(legDays >= 6, `legs trained in ${legDays} of 10 sessions`);
});

test('Exercise-tab logs are estimated, finished Train sessions are exact and never double counted', () => {
  const training = Train.normalize({ sessions: [{ id: 'ts_1', date: '2026-12-16', items: [{ ex: 'bench', sets: 3 }, { ex: 'cableFly', sets: 3 }] }] });
  const exercise = exerciseWith([
    ['2026-12-16', ['pecs'], { trainId: 'ts_1' }],
    ['2026-12-16', ['pecs', 'triceps', 'shoulders'], { weight: 80, reps: 6 }],
    ['2026-12-16', ['abs']],
    ['2026-12-14', ['legs']],
  ]);
  const status = T.muscleStatus(training, exercise, DAY);
  assert.equal(status.chest.week, 6, 'bench + fly are exact, the PR log of the same workout is not added');
  assert.equal(status.triceps.week, 1.5, 'only the pressing assist: the bench PR belongs to the same workout');
  assert.equal(status.sideDelts.week, 0, 'the PR log does not add a shoulder session');
  assert.equal(status.abs.week, 4, 'abs logged separately count as an estimate');
  assert.equal(status.abs.estimated, true);
  assert.equal(status.quads.week, 6);
  assert.equal(status.quads.days, 3);
});

test('finishing logs exactly what was done and maps to the Exercise tab groups', () => {
  const training = Train.buildTemplate();
  const plan = build({ exercise: histories[0], minutes: 60 }).plan;
  const items = plan.blocks.flatMap(block => block.items);
  items[0].done = true;
  training.current = plan;
  const session = T.finishSession(training, plan, { mode: 'done', now: `${DAY}T19:00:00.000Z` });
  assert.equal(session.items.length, 1);
  assert.equal(training.current, null);
  assert.deepEqual(copy(T.appGroupsFor([{ ex: 'rdl', sets: 3 }, { ex: 'facePull', sets: 3 }, { ex: 'bench', sets: 3 }])), ['legs', 'marklift', 'shoulders', 'pecs']);
  assert.deepEqual(copy(T.appGroupsFor([{ ex: 'inclineCurl', sets: 3 }, { ex: 'pushdown', sets: 2 }])), ['triceps', 'biceps']);
});

test('real session length gently tunes future time estimates', () => {
  const training = Train.buildTemplate();
  const plan = build({ exercise: histories[1], minutes: 60, pace: training.pace }).plan;
  const estimate = T.describe(plan, 1).seconds;
  plan.startedAt = `${DAY}T17:00:00.000Z`;
  const finished = new Date(Date.parse(plan.startedAt) + estimate * 1.4 * 1000).toISOString();
  T.finishSession(training, plan, { now: finished });
  assert.ok(training.pace > 1.1 && training.pace <= 1.5, `pace ${training.pace}`);
  const odd = Train.buildTemplate();
  const plan2 = build({ exercise: histories[1], minutes: 60 }).plan;
  plan2.startedAt = `${DAY}T10:00:00.000Z`;
  T.finishSession(odd, plan2, { now: `${DAY}T18:00:00.000Z` });
  assert.equal(odd.pace, 1.1, 'a forgotten timer does not change the estimate');
});

test('rebuilding steers away from the previous exercises', () => {
  const first = build({ exercise: histories[1], minutes: 60 }).view;
  const firstIds = first.blocks.flatMap(b => b.items.map(i => i.ex.id));
  const second = build({ exercise: histories[1], minutes: 60, avoid: firstIds }).view;
  const secondIds = second.blocks.flatMap(b => b.items.map(i => i.ex.id));
  assert.ok(secondIds.some(id => !firstIds.includes(id)), 'at least one exercise changes');
});

test('swaps stay within the same movement and respect soreness and the plan', () => {
  const plan = { blocks: [{ id: 'b1', items: [{ id: 'i1', ex: 'pendulum', sets: 3 }, { id: 'i2', ex: 'cableLateral', sets: 3 }] }] };
  assert.deepEqual(copy(T.swapOptions(plan, 'i1').map(ex => ex.id)), ['hackSquat', 'legPress']);
  assert.deepEqual(copy(T.swapOptions(plan, 'i2').map(ex => ex.id)), ['machineLateral', 'dbLateral']);
  const rows = { blocks: [{ id: 'b', items: [{ id: 'r', ex: 'chestRow', sets: 3 }] }] };
  assert.deepEqual(copy(T.swapOptions(rows, 'r', ['biceps']).map(ex => ex.id)), [], 'sore biceps rule out rows');
});

test('warm-up weights come from the Exercise tab and never from an incline log for bench', () => {
  const exercise = exerciseWith([['2026-12-10', ['pecs'], { weight: 80, reps: 6 }], ['2026-12-12', ['pecs'], { weight: 30, reps: 8, exerciseId: 'ex_incline' }]]);
  assert.deepEqual(copy(T.loggedWeight(exercise, 'bench')), { date: '2026-12-10', weight: 80, reps: 6 });
  assert.deepEqual(copy(T.loggedWeight(exercise, 'inclineDb')), { date: '2026-12-12', weight: 30, reps: 8 });
  assert.equal(T.rampText(T.LIBRARY.bench, [[50, 8], [70, 4], [85, 2]], 80), '40 kg × 8 · 55 kg × 4 · 67.5 kg × 2');
  assert.equal(T.rampText(T.LIBRARY.inclineDb, [[50, 8]], 30), '16 kg × 8');
  assert.equal(T.rampText(T.LIBRARY.bench, [[50, 8]], null), '50% × 8');
  assert.equal(T.loggedWeight(exercise, 'cableFly'), null);
});

test('saved Train data is cleaned without losing valid sessions', () => {
  const dirty = Train.normalize({ minutes: 999, pace: 9, current: { date: 'bad', blocks: [] }, sessions: [
    { id: 'a', date: DAY, items: [{ ex: 'bench', sets: 3 }, { ex: 'nope', sets: 2 }] },
    { id: 'a', date: DAY, items: [{ ex: 'bench', sets: 3 }] },
    { id: 'b', date: 'yesterday', items: [{ ex: 'bench', sets: 3 }] },
    { id: 'c', date: '2020-01-01', items: [{ ex: 'bench', sets: 3 }] },
    null,
  ] });
  assert.equal(dirty.minutes, 60);
  assert.equal(dirty.pace, 1.5);
  assert.equal(dirty.current, null);
  assert.deepEqual(copy(dirty.sessions.map(s => s.id)), ['a']);
  assert.deepEqual(copy(dirty.sessions[0].items), [{ ex: 'bench', sets: 3 }]);
  assert.equal(Train.hasData(Train.buildTemplate()), false);
  assert.equal(Train.hasData(dirty), true);
  const plan = build({ minutes: 45 }).plan;
  assert.deepEqual(copy(Train.normalize({ current: plan }).current.blocks), copy(plan.blocks), 'a valid plan survives normalizing');
});

test('two devices finishing different workouts keep both after sync', () => {
  const base = { version: 3, training: Train.normalize({}), amulet: copy(context.window.Amulet.buildTemplate()), exercise: { workouts: {} }, cloud: {}, auth: {} };
  const local = copy(base);
  const remote = copy(base);
  local.training.sessions.push({ id: 'ts_phone', date: DAY, minutes: 60, startedAt: '', finishedAt: `${DAY}T10:00:00.000Z`, items: [{ ex: 'bench', sets: 3 }] });
  remote.training.sessions.push({ id: 'ts_mac', date: DAY, minutes: 45, startedAt: '', finishedAt: `${DAY}T18:00:00.000Z`, items: [{ ex: 'rdl', sets: 3 }] });
  const result = copy(context.window.HabitSyncMerge.merge(base, local, remote));
  assert.equal(result.ok, true);
  assert.deepEqual(result.state.training.sessions.map(s => s.id).sort(), ['ts_mac', 'ts_phone']);
});

console.log(`${passed} Train model tests passed`);
