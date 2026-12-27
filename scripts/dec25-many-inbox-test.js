// Dec 25, 2026 build (NW Inbox half of "several at once"): a joy counts as a win too (his "joys can/should also count as wins"), "All one win" in the
// Dump box is one win, and a step whose share of the time is over ends by itself: the steps after it still run.
// Run: NODE_PATH=$(npm root -g) node scripts/dec25-many-inbox-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
// The fake day is Sun Nov 29, 2026, 1:30 PM in Anchorage.
const TODAY = 'Sunday, Nov 29, 2026';
const st = (t) => `(from Nikhil's World, ${t})`;
const world = (o = {}) => { const env = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true', ...(o.props || {}) } }); env.setup(); return env; };
const joys = (env) => (env.fsVal('practice_joy_2026_11') || { entries: [] }).entries.filter(e => e.id !== 'joy_old');
const putJoys = (env, list) => env.fsPut('practice_joy_2026_11', { month: '2026_11', entries: list });
const log = (env, re) => env.rows().find(r => re.test(r.Quote));
const correct = (env, re, to) => { const r = log(env, re), t = env.gs[env.logId()].tabs.Log; t[r._row - 1][t[0].indexOf('Correct_To')] = to; };
const tell = (env, items) => { env.model.push({ re: /[\s\S]/, items: (p) => { const t = String(p); return items.filter(it => t.includes(it.quote.split('\n')[0])); } }); };
const AT = '2026-11-29T20:00:00.000Z';

test('Comparison labels preserve task, worry and confidentiality controls and are not part of a quote', () => {
  const env = world(), c = env.ctx;
  assert.equal(c.nwcPrivateLine_('comparison: confidential: a boat'), true);
  assert.equal(c.nwcPrivateLine_('comparison: task: paint the boat'), false);
  assert.equal(c.nwcDoneMark_('task: comparison: paint the boat - DONE, sent').head, 'task: comparison: paint the boat');
  assert.equal(inCtx(env, "'Comparison: worry: the ferry'.replace(NWC_TAGS_RE, '')"), 'the ferry');
  assert.equal(c.nwzWorries_({ tag: 'worry: comparison:', text: 'the ferry' })[0].t, 'the ferry');
  assert.equal(c.nwzWorries_({ tag: 'comparison:', text: 'the ferry' }).length, 0);
  assert.equal(c.nwiSpokenTag_(['Speaker 1: Comparison, two boats']), 'comparison');
});

test('a joy with Win turned off gets no win from the same words; one where it is on can', () => {
  for (const off of [true, false]) {
    const env = world(), words = 'fed the ducks at the pond with Fig';
    env.setBd([{ h: TODAY }, `joy: ${words} ${st('11:00 AM')}`]);
    putJoys(env, [{ id: 'joy_x1', at: AT, happenedAt: AT, time: '11:00', what: words, who: [], ...(off ? { win: false } : {}) }]);
    tell(env, [item({ kind: 'joy', quote: words, what: words }), item({ kind: 'win', quote: words, what: words })]);
    env.go(); env.go();
    const [j, more] = joys(env);
    assert.equal(more, undefined, 'no second entry');
    if (off) { assert.equal(j.win, false); assert.ok(!(j.facets || []).includes('win'), JSON.stringify(j)); }
    else assert.ok(j.win === true && j.facets.includes('joy') && j.facets.includes('win'), JSON.stringify(j));
    if (off) assert.ok(env.rows().filter(r => r.Kind === 'win').every(r => r.Status === 'ignored' && /turned off for this joy/.test(r.Went_To + r.Quote + JSON.stringify(r))), JSON.stringify(env.rows().filter(r => r.Kind === 'win')));
  }
});
test('an entry he saved as a joy is not asked for a win again, and one that is no joy still is', () => {
  const env = world(), kinds = (e) => Array.from(inCtx(env, `nwcAppFacets_('joy', ${JSON.stringify(e)})`));
  assert.deepEqual(kinds({ what: 'a' }), ['joy', 'win']);
  assert.deepEqual(kinds({ what: 'a', win: false }), ['joy', 'win']);
  assert.deepEqual(kinds({ what: 'a', kind: 'challenge', facets: ['challenge'] }), ['challenge']);
  assert.deepEqual(kinds({ what: 'a', win: true }), ['win']);
  assert.deepEqual(kinds({ what: 'a', facets: ['joy', 'humor'] }), ['joy', 'win']);
});
test('"not a win" on a moment that stays a joy is kept as win: false', () => {
  const env = world(), words = 'sang with the neighbours on the stairs';
  env.setBd([{ h: TODAY }, `${words} ${st('11:00 AM')}`]);
  tell(env, [item({ kind: 'joy', quote: words, what: words }), item({ kind: 'win', quote: words, what: words })]);
  env.go();
  assert.equal(joys(env).length, 1);
  const row = env.rows().find(r => r.Kind === 'win'), t = env.gs[env.logId()].tabs.Log;
  t[row._row - 1][t[0].indexOf('Correct_To')] = 'ignore';
  env.go();
  const [j] = joys(env);
  assert.ok(!j.deleted && j.win === false && j.facets.includes('joy') && !j.facets.includes('win'), JSON.stringify(j));
});
test('"All one win" is one win with all its words; a wins: line each stays one each; a list typed under "wins:" is no single win', () => {
  const env = world();
  const a = 'cooked soup from scratch', b = 'even though the stove was slow', c = 'and it tasted good', d = 'called the ferry office', e = 'fixed the gate latch';
  env.setBd([{ h: TODAY }, `wins: ${a}\r${b}\r${c} ${st('11:00 AM')}`, `wins: ${d}`, `wins: ${e} ${st('11:05 AM')}`]);
  tell(env, [item({ kind: 'win', quote: a, what: a }), item({ kind: 'win', quote: c, what: c }), item({ kind: 'joy', quote: c, what: c }), item({ kind: 'win', quote: d, what: d }), item({ kind: 'win', quote: e, what: e })]);
  env.go(); env.go();
  const got = joys(env);
  assert.deepEqual(got.map(x => x.what).sort(), [d, `${a}\n${b}\n${c}`, e].sort(), JSON.stringify(got.map(x => x.what)));
  const one = got.find(x => x.what.startsWith(a));
  assert.ok(one.win === true && one.facets.includes('win') && one.facets.includes('joy'), JSON.stringify(one));
  const env2 = world();
  env2.setBd([{ h: TODAY }, `wins:\r${a}\r${d}`]);
  tell(env2, [item({ kind: 'win', quote: a, what: a }), item({ kind: 'win', quote: d, what: d })]);
  env2.go();
  assert.equal(joys(env2).length, 2, JSON.stringify(joys(env2).map(x => x.what)));
});
test('the send signature counts a grouped win the way the app does', () => {
  const env = world(), sig = (c) => JSON.parse(inCtx(env, `nwiBdsSig_(${JSON.stringify(c)})`)).pop();
  assert.equal(sig({ text: 'a\nb', tag: 'wins:', taskSplit: 'one' }), true);
  assert.equal(sig({ text: 'a\nb', tag: 'task: wins:', taskSplit: 'one' }), true);
  assert.equal(sig({ text: 'a\nb', tag: 'wins:' }), false);
  assert.equal(sig({ text: 'a\nb', tag: 'note:', taskSplit: 'one' }), false);
});
test('when only a step\'s share of the time is over, the step ends and the run goes on; when the run\'s own time is over, the run ends', () => {
  const env = world();
  const run = (stepOver, runOver) => inCtx(env, `(function () {
    NWC = nwcFresh_(); var now = Date.now(), asked = 0;
    NWC_STEP_DEADLINE = ${stepOver} ? now - 1 : 0; NWC_DEADLINE = ${runOver} ? now - 1 : now + 100000;
    var u = nwcBdUnit_([{ h: 'h1', text: ${JSON.stringify('the kettle is on ' + st('11:00 AM'))}, day: '2026-11-29' }], [], 'https://docs.google.com/document/d/x/edit');
    var r = nwcHandleUnit_(u), out = { done: r, stop: NWC.stop, notes: NWC.notes.slice() };
    NWC_STEP_DEADLINE = 0; NWC_DEADLINE = 0; return JSON.stringify(out);
  })()`);
  const share = JSON.parse(run(true, false)), all = JSON.parse(run(false, true));
  assert.ok(share.done === false && share.stop === false && !share.notes.length, JSON.stringify(share));
  assert.ok(all.done === false && all.stop === true && /time limit reached/.test(all.notes.join()), JSON.stringify(all));
});
test('the older lines leave model calls for the hours still to come: what is new is read, the pile waits and says so; a run by hand counts on its own', () => {
  const OLD = 'Tuesday, Nov 10, 2026', pile = Array.from({ length: 60 }, (_, i) => `old line ${i + 1} about the canoe ${st('9:10 AM')}`);
  const day = (n) => { // 1:30 PM: ten hours to come keep 80 of the day's 100 calls
    const env = world({ props: { CONSOLIDATE_FROM: '2026-10-01', CONSOLIDATE_DAILY_MAX: '100', CONSOLIDATE_BUDGET_MINUTES: '80' } });
    env.props.CONSOLIDATE_CALLS = JSON.stringify({ day: inCtx(env, 'nwcDay_(new Date())'), n });
    env.setBd([{ h: TODAY }, `new line about the lamp ${st('11:00 AM')}`, { h: OLD }, ...pile]);
    return env;
  };
  const late = day(40); late.run('runConsolidator');
  const calls = JSON.parse(late.props.CONSOLIDATE_CALLS);
  assert.ok(calls.n >= 41 && calls.n <= 44 && !calls.hand, JSON.stringify(calls));
  const said = late.logRows().map(r => String(r[5])).filter(t => /^run: /.test(t)).pop();
  assert.ok(/rest of today's model calls is kept for what is new/.test(said) && !/daily model cap/.test(said), 'the run says why the older ones wait: ' + said);
  const early = day(5); early.run('runConsolidator');
  assert.ok(JSON.parse(early.props.CONSOLIDATE_CALLS).n >= 5 + 1 + 5, 'with calls to spare the pile is read: ' + early.props.CONSOLIDATE_CALLS);
  const hand = day(100); hand.go();
  const h = JSON.parse(hand.props.CONSOLIDATE_CALLS);
  assert.ok(h.n === 100 && h.hand >= 6, JSON.stringify(h));
  const full = day(100); full.run('runConsolidator');
  assert.equal(JSON.parse(full.props.CONSOLIDATE_CALLS).n, 100, 'the day\'s limit itself holds');
});
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
