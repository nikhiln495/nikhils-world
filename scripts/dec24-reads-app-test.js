// Dec 24, 2026 build, part 2 (NW Inbox): the consolidator reads everything he saves in Nikhil's World. Exchanges with Claude are read with
// both sides and only his side gives items; a morning is one wake-up; an entry he edits is read again, however old; nothing waits past a run
// for good; private things stay where they are. Which fields are read: scripts/dec24-coverage-test.js.
// Run: NODE_PATH=$(npm root -g) node scripts/dec24-reads-app-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item, taskItem } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
// The fake day is Sun Nov 29, 2026, 1:30 PM in Anchorage (22:30Z). The reader's first run is then; an hour later he saves the entries.
function world(o = {}) {
  const env = cEnv({ ...o, props: { CONSOLIDATE_SUGGESTIONS: 'true', ...(o.props || {}) } }).setup();
  env.go(); env.advance(3600000);
  env.fsPut('practice_playbook', { version: 'x', practices: [{ id: 'paper-boats', name: 'Paper boats', status: 'active', when: 'when your hands shake', steps: ['Fold a boat'] }, { id: 'waking-ladder', name: 'Waking up' }, { id: 'pause-contain-return', name: 'Pause, Contain, Return' }] });
  return env;
}
const T = (hm, day = '29') => `2026-11-${day}T${hm}:00.000Z`; // 23:00Z is 2:00 PM there
const calls = (env) => env.gemCalls.map(c => c.body.contents[0].parts[0].text).filter(t => /^Source: his own entr(?:y|ies) in Nikhil's World/m.test(t));
const content = (env, n) => { const c = calls(env); return c[n === undefined ? c.length - 1 : n].split('<<<CONTENT')[1]; };
const all = (env) => calls(env).map(t => t.split('<<<CONTENT')[1]).join('\n=====\n');
const rows = (env, kind) => env.rows().filter(r => r.Source === "Nikhil's World" && (!kind || r.Kind === kind));
const joys = (env, month = '2026_11') => (env.fsVal('practice_joy_' + month) || { entries: [] }).entries.filter(e => e.consolidator);
const log = (day, entries) => ['practice_log_2026_11_' + day, { date: '2026-11-' + day, entries }];
const put = (env, id, v) => env.fsPut(id, v);
const lines = (env, by) => all(env).split('\n').filter(l => l.startsWith(by));

test('a missing items list or an invented quote gets one more look before the note is marked read', () => {
  const real = 'I rebuilt the shelf under the stairs this morning.', ghost = 'I planted a row of apple trees.';
  const win = quote => item({ kind: 'win', quote, what: quote });
  for (const first of [{}, { items: null }, { items: [win(ghost)] }, { items: [win(real.replace('shelf', 'shelf and bench'))] }]) {
    const env = world(), reply = env.gemReply;
    put(env, 'notes_2026_11_29', { notes: [{ id: 'shelf', at: T('23:00'), text: real }] });
    env.say(/shelf under/, [win(real)]);
    let attempts = 0;
    env.gemReply = req => {
      const res = reply(req);
      if (req.body.contents[0].parts[0].text.includes(real) && ++attempts === 1)
        res.body.candidates[0].content.parts[0].text = JSON.stringify(first);
      return res;
    };
    env.go(); env.go();
    assert.equal(attempts, 2);
    assert.deepEqual(joys(env).map(e => e.what), [real]);
    assert.ok(!env.rows().some(r => r.Quote === ghost || r.Status === 'check'));
  }
});

test('a mixed answer keeps the supported wins from both attempts, even if one is repeated', () => {
  const env = world(), a = 'I mended the torn blue jacket.', b = 'I cleaned the glass on the clock.';
  put(env, 'notes_2026_11_29', { notes: [a, b].map((text, i) => ({ id: 'm' + i, at: T('23:0' + i), text })) });
  let n = 0;
  env.say(/torn blue jacket/, () => (++n === 1 ? [a, 'I moved a very big boulder.'] : [b, b]).map(quote => item({ kind: 'win', quote, what: quote })));
  env.go(); env.go();
  assert.equal(n, 2);
  assert.deepEqual(joys(env).map(e => e.what).sort(), [a, b].sort());
});

test('after a mixed answer and a broken retry, the next run reads just the missed note', () => {
  for (const empty of [false, true]) {
    const env = world(), a = 'I fixed the torn coat.', b = 'I sanded the wooden stool.';
    put(env, 'notes_2026_11_29', { notes: [a, b].map((text, i) => ({ id: 'n' + i, at: T('23:0' + i), text })) });
    const win = quote => item({ kind: 'win', quote, what: quote });
    let n = 0;
    env.say(/torn coat/, () => ++n === 1 ? [win(a), win('I sent the parcel.')] : empty ? [] : undefined);
    env.say(/wooden stool/, [win(b)]);
    env.go();
    assert.deepEqual(joys(env).map(e => e.what), [a]);
    assert.equal(calls(env).length, 2);
    env.advance(3600000); env.go(); env.go();
    assert.equal(calls(env).length, empty ? 2 : 3);
    if (!empty) { assert.match(content(env, 2), /wooden stool/); assert.doesNotMatch(content(env, 2), /torn coat/); }
    assert.deepEqual(joys(env).map(e => e.what).sort(), empty ? [a] : [a, b].sort());
  }
});
test('a real empty list is final. A broken list twice leaves the source in one check row and the next run moves on', () => {
  for (const empty of [true, false]) {
    const env = world(), text = 'The porch is quiet this morning.';
    put(env, 'notes_2026_11_29', { notes: [{ id: 'quiet', at: T('23:00'), text }] });
    env.say(/porch is quiet/, () => empty ? [] : undefined);
    env.go(); env.go();
    assert.equal(calls(env).length, empty ? 1 : 2);
    assert.equal(rows(env).filter(r => r.Status === 'check' && r.Quote.includes(text)).length, empty ? 0 : 1);
    assert.equal(joys(env).length, 0);
  }
});

const stuck = (o) => ({ id: 'a1', at: T('23:10'), time: '14:10', kind: 'stuck', words: 'the garden gate has been waiting for me all week and I feel silly', prompt: 'x', text: '', tools: [{ name: 'choose_practices', input: { picks: [{ id: 'paper-boats', why: 'Fold one boat, then oil the hinge of the gate with the small can.' }] } }], ...o });

test('the reader keeps prediction likelihood and expected severity separate as form context, including zero', () => {
  const env = world();
  const e = { id: 'split', practiceId: 'prediction-log', source: 'app-predict', at: T('23:00'), happenedAt: T('22:55'),
    prediction: 'The blue team will finish before us.', likelihood: 0, severity: 8, tags: ['Comparison'] };
  put(env, ...log('29', [e]));
  env.advance(3600000); env.go();
  assert.ok(lines(env, 'APP').some(l => l.includes('how sure: 0/10 · how bad if it happens: 8/10') && l.includes('Comparison')), all(env));
  const words = lines(env, 'HIS WORDS').join('\n');
  assert.ok(words.includes(e.prediction));
  assert.doesNotMatch(words, /how sure|how bad|Comparison/);
  assert.doesNotMatch(all(env), /how sure or bad/);
  assert.equal(env.fsVal('practice_log_2026_11_29').entries[0].before, undefined);
});

// ── Exchanges ──
test('an exchange is read once it has settled, whole and in order: his words, the answer, his own try, the next answer, what he did next', () => {
  const env = world();
  put(env, 'practice_asks_2026_11_29', { date: '2026-11-29', entries: [stuck(), stuck({ id: 'a2', at: T('23:15'), kind: 'compare', of: 'stuck', mode: 'ways', tools: [], myTry: 'walk past it again', text: '{"mine":{"matches":"walking past is easy","problem":"the hinge stays dry"},"options":[{"approach":"Oil first","first_step":"take the can"}]}' })] });
  put(env, ...log('29', [{ id: 'e1', at: T('23:20'), practiceId: 'paper-boats', source: 'app-stuck', before: 7, after: 3, note: 'Asked Claude: "' + stuck().words + '" | Claude: Fold one boat, then oil the hinge of the gate with the small can.' }]));
  env.go();
  assert.equal(calls(env).length, 0, 'the talk may still be going on');
  env.advance(1800000); env.go();
  assert.equal(calls(env).length, 1);
  const t = content(env), order = ['HIS WORDS (what he wrote): the garden gate', 'CLAUDE, not his words', 'Practices it chose: Paper boats: Fold one boat', 'HIS WORDS (left to himself, what he would do): walk past it again', 'The problem: the hinge stays dry', 'APP (what he did next): started "Paper boats" at 2:20 PM (7/10 before, 3/10 after)'].map(x => t.indexOf(x));
  assert.ok(order.every((x, i) => x >= 0 && (!i || x > order[i - 1])), order.join() + '\n' + t);
  assert.equal(t.split('the garden gate has been waiting').length, 2, 'what he asked is there once');
  env.go(); assert.equal(calls(env).length, 1);
});
test("what Claude suggests is never filed: it is one line in the log. What he agrees to in his own words is his", () => {
  const env = world();
  put(env, 'practice_asks_2026_11_29', { date: '2026-11-29', entries: [stuck({ feedback: 'ok I will oil the hinge tomorrow, but no folding' })] });
  env.say(/garden gate/, [taskItem({ quote: 'oil the hinge of the gate with the small can', title: 'Oil the hinge' }), item({ kind: 'joy', quote: 'Fold one boat, then oil the hinge', what: 'folding' }), taskItem({ quote: 'I will oil the hinge tomorrow', title: 'Oil the gate hinge', steps: [{ action: 'Take the oil can from the shed' }] })]);
  env.advance(3600000); env.go();
  assert.ok(env.ledgerObjs().some(r => r.Parent_Task === 'Oil the gate hinge'));
  assert.ok(!env.ledgerObjs().some(r => r.Parent_Task === 'Oil the hinge') && !joys(env).length);
  const said = rows(env, 'note');
  assert.equal(said.length, 1);
  assert.equal(said[0].Status, 'ignored');
  assert.match(said[0].Went_To, /^Claude's suggestion in the app/);
  assert.match(said[0].Quote, /Fold one boat/);
  env.go(); assert.equal(rows(env, 'note').length, 1);
});
test('a question about a step: the wording of the step is the app\'s, his own line is his, and a line that is on the practice too is read there', () => {
  const env = world();
  const ask = (id, now) => ({ id, at: T('22:40'), time: '13:40', kind: 'ask-step', words: 'Fold the corner', prompt: 'Practice: Paper boats\nStep: Fold the corner\nWhat\'s going on right now: ' + now, text: 'Fold it slowly.' });
  put(env, 'practice_asks_2026_11_29', { date: '2026-11-29', entries: [ask('s1', 'the cat sits on my paper'), ask('s2', 'the radio is too loud'), ask('s3', '(not said)')] });
  put(env, ...log('29', [{ id: 'e1', at: T('22:45'), practiceId: 'paper-boats', source: 'app', situation: 'the radio is too loud' }]));
  env.advance(3600000); env.go();
  const his = lines(env, 'HIS WORDS');
  assert.equal(his.filter(l => l.includes('the cat sits')).length, 1);
  assert.equal(his.filter(l => l.includes('the radio')).length, 1);
  assert.ok(!his.some(l => l.includes('Fold the corner')) && lines(env, 'APP').some(l => l.includes('Fold the corner')));
});
test('What now?: his words, the plan, why it did not fit and the next plan are one entry; a step he finished counts as done', () => {
  const env = world();
  const plan = (t) => ({ patterns: ['You start with the heavy thing.'], options: [{ title: t, steps: [{ text: 'Carry the crates to the shed', minutes: 5, start: '14:00', kind: 'other' }] }], parked: [], newTasks: ['label the crates'], question: null });
  put(env, 'practice_ramp_2026_11_29', { date: '2026-11-29', entries: [{ id: 'r1', at: T('22:40'), kind: 'what-now', words: 'crates everywhere, the postman at three', result: plan('Crates first') }, { id: 'r2', at: T('22:44'), kind: 'what-now-again', of: 'r1', words: 'crates everywhere, the postman at three', feedback: 'the shed is locked', result: plan('Letters first') }] });
  put(env, ...log('29', [{ id: 'e1', at: T('23:00'), practiceId: 'what-now', source: 'app', rampId: 'r1', stepIndex: 1, actualMins: 6, plannedMins: 5, note: 'crates to the shed' }]));
  env.say(/crates to the shed/, [item({ kind: 'done', quote: 'crates to the shed', what: 'Carry the crates to the shed', title: 'Tidy the yard', match_tasks: [], confidence: 0.6 }), taskItem({ quote: 'label the crates', title: 'Label the crates' })]);
  env.advance(3600000); env.go();
  const t = all(env);
  assert.equal(t.split('crates everywhere, the postman at three').length, 2);
  assert.ok(t.includes('HIS WORDS (why the plan before did not fit): the shed is locked') && t.includes('New tasks it saw in what he wrote: label the crates') && t.includes('finished step 1 of it at 2:00 PM'));
  const done = env.ledgerObjs().filter(r => r.Step_Action === 'Carry the crates to the shed');
  assert.equal(done.length, 1, JSON.stringify(rows(env)));
  assert.equal(done[0].Done, true); assert.equal(done[0].Completed_At, '2026-11-29 14:00');
  assert.ok(!env.ledgerObjs().some(r => r.Parent_Task === 'Label the crates'), "Claude's list of new tasks is not his");
});
test('Went wrong: each new turn is read when he writes it, with the turns before as context only', () => {
  const env = world();
  const w = { id: 'w1', at: T('22:50'), what: 'I dropped the tray of cups', did: 'swept the floor', who: ['Bo'], device: 'Mac Safari x' };
  const turn = (id, hm, kind, text, result) => ({ id, at: T(hm), kind, mode: kind === 'reply' ? 'reply' : 'ask', text, result });
  put(env, 'practice_wrong_2026_11', { month: '2026_11', entries: [w] });
  env.advance(1800000); env.go();
  assert.equal(calls(env).length, 1);
  put(env, 'practice_wrong_2026_11', { month: '2026_11', entries: [{ ...w, myTry: 'carry one tray', compare: { works: 'lighter' }, thread: [turn('t1', '23:55', 'try', 'carry one tray', { works: 'one tray is lighter', question: 'where does the second go?' })] }] });
  env.go(); assert.equal(calls(env).length, 1, 'his talk with Claude may still be going on');
  env.advance(3600000); env.go();
  assert.equal(calls(env).length, 2);
  let t = content(env);
  assert.ok(t.includes('HIS WORDS, READ BEFORE (what went wrong): I dropped the tray') && t.includes('HIS WORDS (left to himself, what he would do): carry one tray') && t.includes('Its question: where does the second go?'));
  put(env, 'practice_wrong_2026_11', { month: '2026_11', entries: [{ ...w, myTry: 'carry one tray', thread: [turn('t1', '23:55', 'try', 'carry one tray', { works: 'one tray is lighter' }), turn('t2', '05:10', 'reply', 'on the low shelf, and call the potter on Friday', { answer: 'Good.', first_step: 'clear the shelf' })].map((x, i) => (i ? { ...x, at: '2026-11-30T01:10:00.000Z' } : x)) }] });
  env.say(/low shelf/, [taskItem({ quote: 'call the potter on Friday', title: 'Call the potter' }), item({ kind: 'win', quote: 'swept the floor', what: 'swept the floor' })]);
  env.advance(3600000); env.go();
  assert.equal(calls(env).length, 3);
  t = content(env);
  assert.ok(t.includes('HIS WORDS, READ BEFORE (left to himself') && t.includes('HIS WORDS (his reply): on the low shelf'));
  assert.ok(env.ledgerObjs().some(r => r.Parent_Task === 'Call the potter'));
  assert.ok(!joys(env).length, 'words read before give nothing new');
});

// ── Wake-ups ──
const wake = (o) => ({ id: 'k1', at: T('23:00'), practiceId: 'waking-ladder', source: 'app-waking', level: 4, bd: 'b1', note: 'Where: Eyes open, lying down. In the way: Cold, something else: my brother texts me at six every day.', inTheWay: ['Cold', 'something else: my brother texts me at six every day'],
  wakeDone: [{ text: 'Happy light on, very first', how: 'none', from: 'wake-sequence' }, { text: 'Breathe out slowly 3 times', how: 'did', from: 'wake-sequence' }, { text: 'watered the basil', how: 'did', from: 'typed' }], wake: { startedAt: T('22:40'), upAt: T('23:00'), minutesBetween: 20, backs: 1, steps: [] }, counts: [{ n: 1, seconds: 57 }], ...o });
test('a morning is one entry: one call, no second practice, and a step he did not do is no task and nothing that went wrong', () => {
  const env = world();
  put(env, ...log('29', [{ id: 'k0', at: T('22:20'), practiceId: 'waking-ladder', source: 'app-waking-sleep', note: 'Going back to sleep', sleepAt: T('22:20') }, wake(), { id: 'k2', at: T('23:02'), practiceId: 'waking-ladder', source: 'app', note: 'up at 14:00', myNote: 'the kitchen smelled of toast' }]));
  put(env, 'practice_asks_2026_11_29', { date: '2026-11-29', entries: [{ id: 'c1', at: T('22:45'), kind: 'coach-me', words: wake().note, text: 'Put one foot out.', tools: [] }] });
  env.setBd([{ h: 'Sunday, Nov 29, 2026' }, "waking: up: 2:00 PM · in the way: Cold, something else: my brother texts me at six every day · Did: Breathe out slowly 3 times (from Nikhil's World, 2:00 PM)"]);
  env.say(/texts me at six/, [taskItem({ quote: 'Happy light on', title: 'Happy light' }), item({ kind: 'went_wrong', quote: 'Not done (steps', what: 'no light' }), item({ kind: 'rep', quote: 'Breathe out slowly 3 times', practice_id: 'waking-ladder' }), item({ kind: 'done', quote: 'watered the basil', what: 'Water the basil', title: 'Water the basil', match_tasks: [] }), item({ kind: 'joy', quote: 'the kitchen smelled of toast', what: 'the kitchen smelled of toast' })]);
  env.advance(3600000); env.go();
  assert.equal(calls(env).length, 1);
  const t = content(env);
  for (const x of ['APP (went back to sleep): 1:20 PM', 'started 1:40 PM', 'went back a step 1 time(s)', 'HIS WORDS (what was in the way, in his own words): my brother texts me at six every day', 'APP (Not done (steps in the app\'s words)): Happy light on', "Claude's answer (Coach me while waking up", 'APP (count to 60): round 1: 57 s', 'HIS WORDS (his note): the kitchen smelled of toast'])
    assert.ok(t.includes(x), x + '\n' + t);
  assert.equal(env.gemCalls.filter(c => /texts me at six/.test(JSON.stringify(c.body.contents))).length, 1, 'the "waking:" line in the Brain Dump is the same morning');
  assert.ok(!env.ledgerObjs().some(r => r.Parent_Task === 'Happy light'));
  assert.ok(env.ledgerObjs().some(r => r.Step_Action === 'Water the basil' && r.Done === true), 'a step he typed himself and ticked is something he did');
  assert.equal((env.fsVal('practice_wrong_2026_11') || { entries: [] }).entries.length, 0);
  assert.equal(env.fsVal('practice_log_2026_11_29').entries.length, 3);
  assert.deepEqual(joys(env).map(j => j.what), ['the kitchen smelled of toast']);
});
test('a wake-up filled in from his watch has no words of his, and one that is only "back to sleep" waits', () => {
  const env = world();
  put(env, ...log('28', [wake({ id: 'k5', note: 'Where: Standing. In the way: nothing picked.', inTheWay: [], wakeDone: [], myNote: "Eyes open from my watch's sleep data. Up time not known.", counts: [] })]));
  put(env, ...log('29', [{ id: 'k6', at: T('23:20'), practiceId: 'waking-ladder', source: 'app-waking-sleep', note: 'Going back to sleep', sleepAt: T('23:20'), myNote: 'my toes were warm' }]));
  env.advance(3600000); env.go();
  assert.equal(calls(env).length, 0);
  env.advance(4 * 3600000); env.go();
  assert.equal(calls(env).length, 1);
  assert.ok(content(env).includes('HIS WORDS (his note): my toes were warm') && !/watch/.test(all(env)));
});

// ── The note field ──
test('what stands in "note" is told apart: his words, the app\'s record, and Claude\'s pick', () => {
  const env = world();
  put(env, ...log('29', [
    { id: 'n1', at: T('23:00'), practiceId: 'pause-contain-return', source: 'app-cascade', note: 'Cascade parked in the Brain Dump. Return: ring the ferry office' },
    { id: 'n2', at: T('23:01'), practiceId: 'pause-contain-return', source: 'app-cascade', note: 'Return: (not written)' },
    { id: 'n3', at: T('23:02'), practiceId: 'rejuvenate', source: 'app-rejuvenate', note: 'off the bed; mindful orientation; learn: Why geese fly in a V', stepNotes: [{ step: 2, text: 'Notice where you are', note: 'the rug is new' }] },
    { id: 'n4', at: T('23:03'), practiceId: 'rejuvenate', source: 'app-rejuvenate', note: 'sat on the step and watched the geese' },
    { id: 'n5', at: T('23:04'), practiceId: 'paper-boats', source: 'app-stuck', note: 'Asked Claude: "a line I had typed" | Claude: Fold slowly.', myNote: 'that helped' },
    { id: 'n6', at: T('23:05'), practiceId: 'idea-dump', source: 'app-waking', note: '4 lines' },
  ]));
  env.go();
  const his = lines(env, 'HIS WORDS').map(l => l.replace(/^[^)]*\): /, ''));
  assert.deepEqual(his.sort(), ['ring the ferry office', 'sat on the step and watched the geese', 'that helped', 'the rug is new']);
  assert.ok(lines(env, 'CLAUDE').some(l => l.includes('Fold slowly.')) && lines(env, 'APP').some(l => l.includes('learn: Why geese fly in a V')));
});

// ── Again, late, and never lost ──
test('an old entry he adds to is read again for the new words only, and what it gives has the day of the entry', () => {
  const env = world();
  const joy = { id: 'old', at: '2026-10-03T18:00:00.000Z', time: '10:00', what: 'the lake was like glass', device: 'Mac Safari x' };
  put(env, 'practice_joy_2026_10', { month: '2026_10', entries: [joy, { id: 'old2', at: '2026-10-04T18:00:00.000Z', what: 'another old one' }] });
  env.go(); assert.equal(calls(env).length, 0, 'what was saved before is for the backfill');
  put(env, 'practice_joy_2026_10', { month: '2026_10', entries: [{ ...joy, myNote: 'send Fig the photo of the lake', u: Date.parse(T('23:20')), edits: [{ at: T('23:20'), field: 'myNote', from: null }] }, { id: 'old2', at: '2026-10-04T18:00:00.000Z', what: 'another old one' }] });
  env.say(/photo of the lake/, [taskItem({ quote: 'send Fig the photo of the lake', title: 'Send Fig the photo' }), item({ kind: 'win', quote: 'the lake was like glass', what: 'the lake was like glass' })]);
  env.go();
  assert.equal(calls(env).length, 1);
  assert.ok(content(env).includes('HIS WORDS, READ BEFORE (a joy): the lake was like glass') && content(env).includes('Sat, Oct 3, 2026') && !content(env).includes('another old one'));
  assert.ok(env.ledgerObjs().some(r => r.Parent_Task === 'Send Fig the photo') && !joys(env, '2026_10').length);
  env.go(); assert.equal(calls(env).length, 1);
});
test('over the older reader it starts now: nothing saved before the first run is read, and what he saves after is', () => {
  const env = cEnv().setup();
  env.go();
  env.tab('State').forEach(r => { if (/^app:(?:all-from|docs)$/.test(r.Key)) env.gs[env.logId()].tabs.State[r._row - 1] = ['gone' + r._row, '', '', 0, '']; });
  env.gs[env.logId()].tabs.State.push(['app:predictions', '', '', 1, 'abc']);
  put(env, 'notes_2026_11_29', { notes: [{ id: 'a', at: T('22:00'), text: 'an older note' }] });
  env.advance(3600000); env.go();
  assert.equal(calls(env).length, 0);
  put(env, 'notes_2026_11_29', { notes: [{ id: 'a', at: T('22:00'), text: 'an older note' }, { id: 'b', at: T('23:40'), text: 'a newer note' }] });
  env.advance(3600000); env.go();
  assert.equal(calls(env).length, 1);
  assert.ok(content(env).includes('a newer note') && !content(env).includes('an older note'));
});
test('only documents that changed are opened, and a run that is out of time goes on where it stopped', () => {
  const env = world();
  put(env, 'notes_2026_11_29', { notes: [1, 2, 3, 4, 5].map(i => ({ id: 'n' + i, at: T('23:0' + i), text: 'note number ' + i + ' about the harbour wall' })) });
  env.ctx.NWC_APP_BATCH = 2; env.ctx.NWC_APP_MAX = 1;
  env.go(); env.go();
  assert.equal(calls(env).length, 2);
  env.ctx.NWC_APP_MAX = 40; env.go();
  assert.equal(calls(env).length, 3);
  const t = all(env);
  for (let i = 1; i <= 5; i++) assert.equal(t.split('note number ' + i).length, 2, 'note ' + i + ' once');
  const got = (id) => env.log.fetches.filter(c => /documents\/appdata\/notes_2026_11_29/.test(c.url)).length;
  const before = got(); env.go();
  assert.equal(calls(env).length, 3); assert.equal(got(), before, 'nothing changed: the document is not opened');
});
test('several entries go in one call, and each item gets the time and the place of its own entry', () => {
  const env = world();
  put(env, 'notes_2026_11_29', { notes: [{ id: 'n1', at: T('22:40'), text: 'I loved the smell of the pine boards' }, { id: 'n2', at: T('23:10'), text: 'I loved how the lamp hums at night' }] });
  put(env, 'practice_joy_2026_11', { month: '2026_11', entries: [{ id: 'j1', at: T('23:20'), what: 'a robin in the gutter', device: 'Mac Safari x' }] });
  env.say(/pine boards/, [item({ kind: 'joy', quote: 'I loved the smell of the pine boards', what: 'the smell of the pine boards' }), item({ kind: 'joy', quote: 'I loved how the lamp hums at night', what: 'how the lamp hums' }), item({ kind: 'joy', quote: 'a robin in the gutter', what: 'a robin in the gutter' })]);
  env.go();
  assert.equal(calls(env).length, 1);
  assert.ok(/^Source: his own entries in/m.test(calls(env)[0]) && content(env).includes('Entry 3 of 3: a joy he saved') && content(env).includes('Already saved as: joy, win.'));
  assert.deepEqual(joys(env).map(j => [j.what, j.at]).sort(), [['how the lamp hums', T('23:10')], ['the smell of the pine boards', T('22:40')]], 'the joy he saved himself is no second joy');
  assert.equal(new Set(rows(env, 'joy').map(r => r.Item_Id.split(':').slice(0, 2).join(':'))).size, 2);
});

// ── What stays where it is ──
test('an entry marked private or confidential reaches no model, and the log says only that it was left', () => {
  const env = world();
  put(env, 'notes_2026_11_29', { notes: [{ id: 'p1', at: T('23:00'), text: 'private: the third drawer' }, { id: 'p2', at: T('23:01'), text: 'fine\nconfidential: the blue key' }] });
  put(env, 'practice_asks_2026_11_29', { date: '2026-11-29', entries: [stuck({ words: 'confidential: the gate code', feedback: 'too long' })] });
  env.advance(3600000); env.go(); env.go();
  assert.equal(calls(env).length, 0);
  assert.ok(!/drawer|blue key|gate code/.test(JSON.stringify(env.gs[env.logId()].tabs)));
  assert.equal(rows(env).filter(r => r.Went_To === 'left where it is').length, 3);
});
test("what he can't say is not read, and Claude's answer to it is not either", () => {
  const env = world();
  put(env, 'practice_asks_2026_11_29', { date: '2026-11-29', entries: [stuck({ words: "there is something I can't talk about", feedback: 'the lamp is broken too', text: 'That sounds heavy.', tools: [] })] });
  env.advance(3600000); env.go();
  assert.equal(calls(env).length, 1);
  assert.ok(content(env).includes('the lamp is broken too') && !/talk about|heavy/.test(content(env)));
  assert.ok(!/can't talk|heavy/.test(JSON.stringify(env.gs[env.logId()].tabs)));
});
test('a line about his work or the union is taken out by itself; the rest of the entry is read, and the log says so', () => {
  const env = world();
  put(env, 'notes_2026_11_29', { notes: [{ id: 'w1', at: T('23:00'), text: 'The soup was good. Ask the teachers about Tuesday. The union hall is cold. I want to plant beans.' }, { id: 'w2', at: T('23:01'), text: 'the students are away' }] });
  env.go();
  assert.equal(calls(env).length, 1);
  const t = content(env);
  assert.ok(/The soup was good\./.test(t) && /I want to plant beans\./.test(t) && !/teachers|union|students/.test(t), t);
  const said = rows(env).filter(r => /^(about work|ignored: union rule)/.test(r.Went_To));
  assert.equal(said.length, 2);
  assert.match(said[0].Went_To, /that part only; the rest was read/);
  env.ctx.__t = 'word '.repeat(60) + 'the union meets on Monday ' + 'again '.repeat(60);
  const cut = JSON.parse(inCtx(env, 'JSON.stringify(nwaWithout_(__t, nwcUnionHit_))'));
  assert.ok(!/union/.test(cut.text) && cut.text.split(' ').length > 80 && cut.out.join(' ').includes('union'), 'a long run of words without a full stop loses only the words around it');
});

// ── The rest of the app ──
test('unsaved text in a box is listed once in the log and nothing is filed from it', () => {
  const env = world();
  put(env, 'practice_drafts', { drafts: { ask: { v: 'half a thought about the anchor', at: Date.parse(T('22:10')) }, waking: { v: { stage: 'q2', where: 'closed', other: 'the drums again', did: {} }, at: Date.parse(T('22:11')) }, 'bar-note': { v: '', at: Date.parse(T('22:12')) }, secret: { v: 'private: a name', at: Date.parse(T('22:13')) } } });
  put(env, 'drafts_wins', { drafts: { 'win-what': { v: 'I am still typing', at: Date.parse(T('23:25')) } } });
  env.go(); env.go();
  const seen = rows(env).filter(r => /^unsaved text/.test(r.Went_To));
  assert.equal(calls(env).length, 0);
  assert.deepEqual(seen.map(r => r.Quote).sort(), ['', 'half a thought about the anchor', 'the drums again']);
  assert.ok(seen.every(r => r.Status === 'ignored' && /nothing is filed until he saves it/.test(r.Went_To)));
  env.advance(7200000); env.go();
  assert.ok(rows(env).some(r => r.Quote === 'I am still typing'), 'a box he was still typing in is looked at again');
});
test("Today's three: what he ticked is done, a tick he took back says nothing, and a row of the Ledger is not added again", () => {
  const env = world();
  const e = (id, hm, kind, text, o) => ({ id, at: T(hm), date: '2026-11-29', kind, slot: 'other', text, ...o });
  put(env, 'practice_three_2026_11', { month: '2026_11', entries: [e('a', '23:00', 'done', 'soup on the back step'), e('b', '23:01', 'done', 'phone the pier'), e('c', '23:02', 'undone', 'phone the pier'), e('d', '23:03', 'pick', 'Put the tax folder on the desk', { ledger: { row: 2, task: 'File the tax form', stepNum: 'Step 1', stepAction: 'Put the tax folder on the desk' } }), e('f', '23:04', 'appreciate', 'I appreciate that I opened the atlas')] });
  env.say(/soup on the back step/, [item({ kind: 'done', quote: 'soup on the back step', what: 'Eat soup on the back step', title: 'Eat soup on the back step', match_tasks: [] }), item({ kind: 'win', quote: 'I appreciate that I opened the atlas', what: 'I opened the atlas' })]);
  env.go();
  const t = all(env);
  assert.ok(t.includes('HE DID THIS, ticked or picked in the app (one of his three for the day, ticked done): soup on the back step') && !/phone the pier|tax folder/.test(t), t);
  assert.ok(env.ledgerObjs().some(r => r.Step_Action === 'Eat soup on the back step' && r.Done === true), JSON.stringify(rows(env)));
  assert.deepEqual(joys(env).map(j => j.what), ['I appreciate that I opened the atlas']);
});
test('feedback about the app gives no task, and Play gives nothing that only a character says', () => {
  const env = world();
  put(env, 'feedback_app', { entries: [{ id: 'f1', at: T('23:00'), date: '2026-11-29', screen: 'System', text: 'the button is too small, make it bigger', status: 'new' }] });
  put(env, 'creative-log-v2', [{ date: T('23:01'), type: 'roulette', category: 'Voice', prompt: 'Speak as a door.', notes: 'I am afraid the wind will win tonight' }]);
  put(env, 'creative-log', [{ date: T('23:01'), type: 'roulette', category: 'Voice', prompt: 'Speak as a door.', notes: 'I am afraid the wind will win tonight' }]);
  env.say(/button is too small/, [taskItem({ quote: 'make it bigger', title: 'Make the button bigger' }), item({ kind: 'prediction', quote: 'I am afraid the wind will win tonight', prediction: 'the wind will win' }), item({ kind: 'worry', quote: 'I am afraid the wind will win tonight', what: 'the wind' })]);
  const before = env.ledgerObjs().length; env.go();
  assert.equal(all(env).split('the wind will win tonight').length, 2, 'the same line in the older list is not read twice');
  assert.equal(env.ledgerObjs().length, before);
  assert.ok(!rows(env).some(r => /filed|check/.test(r.Status)), JSON.stringify(rows(env)));
});
test('a Brain Dump line that has not reached the Doc after a day is read here; one that has, or that he removed, is not', () => {
  const env = world();
  const c = (id, o) => ({ id, at: T('23:00'), tag: 'note:', text: 'the tide table is on the fridge ' + id, status: 'device', dev: 'Mac Safari x', ...o });
  put(env, 'dump_captures_2026_11', { month: '2026_11', entries: [c('d1'), c('d2', { status: 'sent' }), c('d3', { status: 'removed' }), c('d4', { deleted: true }), c('d5', { dev: 'NW Consolidator' })] });
  env.go(); assert.equal(calls(env).length, 0);
  env.advance(26 * 3600000); env.go();
  assert.equal(calls(env).length, 1);
  assert.ok(content(env).includes('fridge d1') && !/fridge d[2-5]/.test(all(env)));
});
test('a second copy the app kept after a conflict is read for what the main one does not have', () => {
  const env = world();
  const a = { id: 'c1', date: T('23:00'), kind: 'text', text: 'moss on the north side' }, b = { id: 'c2', date: T('23:01'), kind: 'text', text: 'a gull with one foot' };
  put(env, 'creative-catch', [a]);
  env.fsPut('creative-catch__conflict_9', [a, b], { conflictOf: { stringValue: 'creative-catch' } });
  env.go();
  assert.equal(all(env).split('moss on the north side').length, 2);
  assert.equal(all(env).split('a gull with one foot').length, 2);
});
test('a field or a key the list does not know is said once in the log', () => {
  const env = world();
  put(env, 'notes_2026_11_29', { notes: [{ id: 'a', at: T('23:00'), text: 'a plain note', mood: 'green' }] });
  put(env, 'practice_weather_2026_11', { entries: [{ id: 'x', text: 'rain' }] });
  env.go(); env.fsPut('notes_2026_11_29', { notes: [{ id: 'a', at: T('23:00'), text: 'a plain note', mood: 'blue' }] }); env.go();
  const said = rows(env).filter(r => /not read yet/.test(r.Went_To));
  assert.deepEqual(said.map(r => r.Quote).sort(), ['notes[].mood', 'practice_weather_2026_11']);
});
test('the list of documents fails: the run goes on, and the entries are read in the next one', () => {
  const env = world();
  put(env, 'notes_2026_11_29', { notes: [{ id: 'a', at: T('23:00'), text: 'the bell rang twice' }] });
  env.addMail({ id: 'later', body: 'Can you bring the blue rope?' });
  env.fsListFail = true; env.go();
  assert.equal(calls(env).length, 0);
  assert.ok(env.gemCalls.some(c => /blue rope/.test(JSON.stringify(c.body.contents))), 'the mail after it is read');
  env.fsListFail = false; env.go();
  assert.equal(calls(env).length, 1);
});
console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
