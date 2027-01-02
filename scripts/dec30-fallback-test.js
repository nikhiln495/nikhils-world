// Dec 30, 2026 build (NW Inbox, Fallback.gs): the brief does not stand still when a full run was stopped or the day's 80 minutes are used up. The Ledger and the calendar
// are read again every hour, the rest stays as it was and says so, his corrections stay, and the next full run takes over by itself.
// Run: NODE_PATH=$(npm root -g) node scripts/dec30-fallback-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
const LIFE = '5. 🌱 PERSONAL / LIFE', WEEK = '2. 🔥 THIS WEEK', WORK = '1. 💼 WORK', LOG = '7. 🎉 DONE LOG', STALE = '8. 📦 STALE', H = 3600000;
// The fake day is Sun Nov 29, 2026, 1:30 PM in Anchorage.
const HEAD = ['Done', 'Auto_Status', 'Bucket', 'Domain', 'Parent_Task', 'Step_Num', 'Step_Action', 'First_Physical_Step', 'Hands_On_Mins', 'Waiting_Time', 'Deadline', 'Priority_Labels', 'Completed_At', 'Status_Flags', 'Recurrence_Or_Dependency', 'Comments', 'My_Notes'];
const row = (o) => ({ Done: false, Bucket: LIFE, Domain: 'Personal · Home', Step_Num: 'Step 1', Hands_On_Mins: '5 mins', Comments: '', ...o });
const ROWS = () => [
  row({ Parent_Task: 'Fix the lamp', Step_Action: 'Buy a bulb for the hall lamp', First_Physical_Step: 'Read the size on the old bulb', Deadline: '2026-11-29' }),
  row({ Parent_Task: 'Water the ferns', Step_Action: 'Fill the green can', Deadline: '2026-11-29 16:00', Bucket: WEEK }),
  row({ Parent_Task: 'Return the drill', Step_Action: 'Put the drill in the car', Deadline: '2026-11-28', Bucket: WEEK }),
  row({ Parent_Task: 'Send the counts', Step_Action: 'Send the counts for teacher Jo Example', Bucket: WORK, Domain: 'Work · Reports', Deadline: '2026-11-29 17:00' }),
];
function calendar(env) {
  const base = env.route; env.cal = []; env.calCalls = 0;
  env.route = (c) => {
    if (!/\/calendar\/v3\//.test(c.url)) return base(c);
    env.calCalls++;
    if (env.calDown) return { code: 503, body: { error: { message: 'Backend Error' } } };
    assert.equal(c.method, 'get', 'the calendar is only read');
    const q = new URL(c.url).searchParams, from = Date.parse(q.get('timeMin')), to = Date.parse(q.get('timeMax'));
    return { code: 200, body: { kind: 'calendar#events', items: env.cal.filter(e => Date.parse(e.end.dateTime) > from && Date.parse(e.start.dateTime) < to) } };
  };
}
const event = (id, summary, at, min = 60) => ({ id, status: 'confirmed', summary, start: { dateTime: at }, end: { dateTime: new Date(Date.parse(at) + min * 60000).toISOString() } });
function world(o = {}) {
  const env = cEnv({ rows: o.rows || ROWS(), head: HEAD, props: { CONSOLIDATE_SUGGESTIONS: 'true', CONSOLIDATE_BUDGET_MINUTES: '80', ...(o.props || {}) } });
  env.bucketList = ['1. 🎯 TODAY SPARK (Max 3)', WORK, WEEK, LIFE, LOG, STALE];
  calendar(env); env.setup(); env.setBd([{ h: 'Sunday, Nov 29, 2026' }]);
  env.ctx.setupHandoff();
  if (!o.empty) env.run('runConsolidator');
  return env;
}
const clock = (env) => inCtx(env, 'Date.now()'), brief = (env) => env.fsVal('brief_today'), line = (env, t) => brief(env).lines.find(l => l.t.includes(t));
const spend = (env, min) => { env.props.CONSOLIDATE_USED = JSON.stringify({ day: env.ctx.nwiFmt_(new env.ctx.Date(clock(env)), 'yyyy-MM-dd'), seconds: min * 60 }); };
const hour = (env, ms = H) => { env.advance(ms); env.run('runConsolidator'); };
const cell = (env, task, col, v) => { const at = env.ledger().findIndex(r => r.includes(task)); env.ledger()[at][HEAD.indexOf(col)] = v; };
const status = (env) => env.logRows().filter(r => r[1] === 'consolidator').map(r => r[5]);
const briefWrites = (env) => env.fsWrites.filter(w => /brief_today/.test(JSON.stringify(w))).length;
const REST = ({ at, u, partial, ...x }) => x;

test('Dec 30 again: the budget is gone, and the next hours still bring the Ledger and the calendar up to date', () => {
  const env = world(), full = brief(env);
  assert.ok(!full.partial, 'a full brief has no such note');
  spend(env, 80); cell(env, 'Fix the lamp', 'Done', true);
  env.ledger().push(HEAD.map(h => row({ Parent_Task: 'Call the dentist', Step_Action: 'Ask for a time', Deadline: '2026-11-29 15:30' })[h] ?? ''));
  env.cal = [event('e1', 'Dinner with Sam Example', '2026-11-30T03:00:00Z'), event('e2', 'Film night', '2026-11-30T06:00:00Z')]; // 6 PM and 9 PM there
  const calls = env.gemCalls.length, ledger = env.ledgerWrites().length;
  hour(env);
  const b = brief(env);
  assert.equal(b.at, new Date(b.u).toISOString()); assert.ok(b.at > full.at);
  assert.equal(b.partial.full, full.at); assert.equal(b.partial.why, 'budget'); assert.ok(b.partial.read.ledger >= b.at && b.partial.read.calendar >= b.at);
  assert.ok(!line(env, 'Fix the lamp'), 'what is done is gone'); assert.ok(line(env, 'Call the dentist'), 'what is new is there');
  const cal = b.lines.find(l => l.id === 'cal:today:2026-11-29');
  assert.equal(cal.when, '6:00 PM'); assert.match(cal.t, /1 more today/);
  assert.ok(!/Sam Example|Film|Jo Example/.test(JSON.stringify(b)), 'no title from the calendar and no work name in the open database');
  assert.equal(env.gemCalls.length, calls, 'no model call'); assert.equal(env.ledgerWrites().length, ledger, 'the Ledger is only read');
  hour(env); assert.ok(brief(env).at > b.at); assert.equal(brief(env).partial.full, full.at, 'it still says when the last full one was');
  assert.ok(status(env).some(s => /^skipped: daily time budget/.test(s)), 'the log says it as before'); assert.ok(status(env).some(s => /short brief written: Ledger and calendar/.test(s)));
});
test('the next full run takes over by itself, also when it says the same as the last full one', () => {
  const env = world(), full = brief(env);
  spend(env, 80); hour(env, 50 * 60000); assert.ok(brief(env).partial);
  delete env.props.CONSOLIDATE_USED; env.advance(3 * 60000); env.run('runConsolidator');
  assert.ok(!brief(env).partial, 'no note any more'); assert.deepEqual(REST(brief(env)).lines, REST(full).lines);
});
test('a run that Google stopped before its brief: the next one writes the short brief first, then the full one', () => {
  const env = world(); env.advance(2 * H); cell(env, 'Water the ferns', 'Done', true);
  const seen = [], put = env.ctx.nwcAnswers_; env.ctx.nwcAnswers_ = function () { seen.push(brief(env)); return put.apply(this, arguments); };
  env.run('runConsolidator');
  assert.equal(seen[0].partial.why, 'late'); assert.ok(!seen[0].lines.some(l => /ferns/.test(l.t)));
  assert.ok(!brief(env).partial, 'the full one came after it');
});
test('a brief that is on time is left alone: no read and no write', () => {
  const env = world(), at = brief(env).at; spend(env, 80); const reads = env.sheetCalls.length, w = briefWrites(env);
  hour(env, 30 * 60000);
  assert.equal(brief(env).at, at); assert.equal(env.sheetCalls.length, reads); assert.equal(briefWrites(env), w);
});
test('replay: the same hour twice writes once, and a brief somebody wrote meanwhile stays', () => {
  const env = world(); spend(env, 80); hour(env); const at = brief(env).at, w = briefWrites(env);
  env.run('runConsolidator'); hour(env, 5 * 60000);
  assert.equal(brief(env).at, at); assert.equal(briefWrites(env), w);
  env.advance(H); const newer = { ...REST(brief(env)), at: new Date(clock(env) + 1000).toISOString(), u: 1, lines: [{ k: 'Do', id: 'row:x', t: 'written by a full run' }] }, body = env.ctx.nwfBody_;
  env.ctx.nwfBody_ = function () { const r = body.apply(this, arguments); env.fsPut('brief_today', newer); return r; };
  env.run('runConsolidator');
  assert.deepEqual(brief(env).lines, newer.lines, 'the newer one stays');
});
test('short briefs carry only unexpired unacknowledged private pointers and never their words', () => {
  const env = world(), old = brief(env), at = clock(env);
  const rows = [1,2,3].map(i => ({id:'check:'+String(i).repeat(12),row:i+1,until:i===2 ? at-1 : at+7*86400000,quote:'TEST log words'}));
  env.fsPut('brief_today',{...old,logRows:rows});
  const soon = new Date(at+100).toISOString();
  env.fsPut('brief_answers',{entries:[{id:'testSeen',at:soon,item:rows[0].id,answer:'seen',applied:soon,result:'seen'}]});
  spend(env,80); hour(env);
  assert.deepEqual(brief(env).logRows,[{id:rows[2].id,row:4,until:rows[2].until}]);
  assert.doesNotMatch(JSON.stringify(brief(env)),/TEST log words/);
});
test('two at once: a run that finds the lock taken writes nothing', () => {
  const env = world(); spend(env, 80); env.advance(H); const at = brief(env).at; env.lockOk = false; env.run('runConsolidator'); env.lockOk = true;
  assert.equal(brief(env).at, at);
});
test('his answers and corrections stay: an answered question does not come back, an open answer is not touched', () => {
  const env = world(), b = brief(env), later = clock(env) + 9 * 86400000;
  env.fsPut('brief_today', { ...b, how: ['short messages'], lines: [{ k: 'Ready to send', id: 'drafts:ab', t: '1 draft in Gmail: "hello"' }, { k: 'New rule', id: 'rule:1', t: 'added' }].concat(b.lines),
    marked: [{ id: 'm1', t: 'The gutters', at: '2026-11-29 09:00', n: 1 }, { id: 'm2', t: 'The gate', at: '2026-11-29 09:30', n: 1 }, { id: 'm3', t: 'Finished last week, marked today', at: '2026-11-21 09:30', n: 1 }],
    asks: [{ k: 'Check', id: 'check:1', t: 'one', until: later }, { k: 'Check', id: 'check:2', t: 'two', until: later }, { k: 'Check', id: 'check:3', t: 'over', until: clock(env) + 60000 }] });
  const soon = new Date(clock(env) + 60000).toISOString(), entries = [{ id: 'a1', at: soon, item: 'check:1', answer: 'seen', applied: soon, result: 'seen' }, { id: 'a2', at: soon, item: 'm2', answer: 'undo', applied: soon, result: 'undone' },
    { id: 'a3', at: soon, item: 'rule:1', answer: 'undo', applied: soon, result: 'undone' }, { id: 'a4', at: soon, item: line(env, 'Water the ferns').id, answer: 'yes' }];
  env.fsPut('brief_answers', { entries }); env.fsPut('brief_edits_2026_11', { month: '2026_11', entries: [{ id: 'ed1', item: line(env, 'Return the drill').id, day: '2026-11-29', t: 'Take the drill back to Pat' }] });
  const edits = JSON.stringify(env.fsVal('brief_edits_2026_11')), ids = b.lines.filter(l => /^row:/.test(l.id)).map(l => l.id).sort();
  spend(env, 80); hour(env); const s = brief(env);
  assert.deepEqual(s.asks.map(x => x.id), ['check:2']); assert.deepEqual(s.marked.map(x => x.id), ['m1', 'm3'], 'also what was finished earlier and marked today'); assert.equal(s.lines.find(l => l.id === 'marked').n, 2);
  assert.ok(s.lines.some(l => l.id === 'drafts:ab')); assert.ok(!s.lines.some(l => l.id === 'rule:1')); assert.deepEqual(s.how, ['short messages']);
  assert.deepEqual(s.lines.filter(l => /^row:/.test(l.id)).map(l => l.id).sort(), ids, 'the same ids, so his edits and answers still find their lines');
  assert.deepEqual(env.fsVal('brief_answers').entries, entries); assert.equal(JSON.stringify(env.fsVal('brief_edits_2026_11')), edits);
  // And his tap on a line that only the short brief had is carried out by the next full run.
  delete env.props.CONSOLIDATE_USED; hour(env); assert.equal(env.ledgerObjs().find(r => r.Parent_Task === 'Water the ferns').Done, true);
});
test('missing data: a Ledger without its columns, empty, cut short or not reachable changes nothing', () => {
  const env = world(), rows = env.ledger().slice(); spend(env, 80); hour(env); let at = brief(env).at;
  const tryIt = (make, said) => { env.ledger().splice(0, env.ledger().length, ...make(rows.map(r => r.slice()))); hour(env); assert.equal(brief(env).at, at, said); assert.ok(status(env).some(s => new RegExp(said).test(s)), said); };
  tryIt(r => r.map((x, i) => (i ? x : x.map(h => (h === 'Deadline' ? 'When' : h)))), 'no column Deadline');
  tryIt(r => r.slice(0, 1), 'came back empty');
  tryIt(r => r.slice(0, 2), 'came back with 1 rows, last time 4');
  env.ledger().splice(0, env.ledger().length, ...rows); const base = env.route;
  env.route = (c) => (/sheets\.googleapis/.test(c.url) && c.url.includes(env.props.CONSOLIDATE_LEDGER_ID) ? { code: 500, body: { error: { message: 'Internal error' } } } : base(c));
  hour(env); assert.equal(brief(env).at, at); env.route = base; hour(env); assert.ok(brief(env).at > at, 'it comes back by itself');
});
test('missing data: no calendar means the Ledger only, and the brief says so; no brief at all is written new', () => {
  const env = world(); spend(env, 80); env.calDown = true; hour(env);
  assert.ok(brief(env).partial.read.ledger && !brief(env).partial.read.calendar); assert.ok(!brief(env).lines.some(l => /^cal:/.test(l.id)));
  const fresh = world({ empty: true }); delete fresh.fs.brief_today; delete fresh.props.BRIEF_SIG; spend(fresh, 80); fresh.run('runConsolidator');
  assert.equal(brief(fresh).partial.full, ''); assert.ok(line(fresh, 'Fix the lamp'));
});
test('a new day: yesterday\'s times go, open questions and the card with people to call stay', () => {
  const env = world(), b = brief(env), until = clock(env) + 9 * 86400000;
  env.fsPut('brief_today', { ...b, lines: b.lines.concat([{ k: 'Leave by', id: 'cal:leave:a', when: '4:00 PM', t: 'x' }, { k: 'In your calendar', id: 'cal:new:2026-11-29', t: 'x' }, { k: 'Ready to send', id: 'drafts:ab', t: 'x' }]), asks: [{ k: 'Check', id: 'check:2', t: 'two', until }] });
  env.props.NWC_FIRST = JSON.stringify([{ at: new Date(clock(env)).toISOString(), id: 'f1' }]);
  env.advance(12 * H); spend(env, 80); env.run('runConsolidator'); const s = brief(env);
  assert.equal(s.day, '2026-11-30'); assert.ok(!s.lines.some(l => /^cal:(?:leave|new)/.test(l.id))); assert.ok(s.lines.some(l => l.id === 'drafts:ab')); assert.equal(s.asks.length, 1); assert.equal(s.first[0].id, 'f1');
});
test('it is bounded: a day has a limit of its own, a stopped one has paid for itself, and the switch turns it off', () => {
  const env = world(); spend(env, 80); let n = 0; const real = env.ctx.nwfWrite_;
  env.ctx.nwfWrite_ = function () { n++; env.advance(70000); throw new Error('slow'); };
  for (let i = 0; i < 9; i++) hour(env); // 1:30 PM to 11 PM
  assert.ok(n >= 3 && n <= 5, 'tries on a slow day: ' + n); env.ctx.nwfWrite_ = real;
  const off = world({ props: { BRIEF_FALLBACK: 'false' } }), at = brief(off).at; spend(off, 80); hour(off, 2 * H); assert.equal(brief(off).at, at);
  const dry = world(); spend(dry, 80); dry.props.CONSOLIDATE_DRY_RUN = 'true'; const was = brief(dry).at; hour(dry, 2 * H); assert.equal(brief(dry).at, was, 'a dry run writes nothing');
});
test('the check by hand writes nothing and gives counts only', () => {
  const env = world(); env.cal = [event('e1', 'Dinner with Sam Example', '2026-11-30T03:00:00Z')]; const w = env.fsWrites.length, s = env.sheetWrites.length, said = env.run('checkFallback') || env.ctx.checkFallback();
  assert.equal(env.fsWrites.length, w); assert.equal(env.sheetWrites.length, s); assert.match(said.join('\n'), /a full one/); assert.ok(!/Sam|lamp/.test(said.join('\n')));
});
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
