// Dec 24, 2026 build (NW Inbox), his feedback on the brief: a line says its step and what is new about it; what he writes on a line goes into the
// Ledger once and follows his edits; what he asks for is changed there; every day's brief is kept; his comments are read like his other words.
// The app side: scripts/dec24-brief-talk-test.js. Run: NODE_PATH=$(npm root -g) node scripts/dec24-brief-script-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item, taskItem } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
const LIFE = '5. 🌱 PERSONAL / LIFE', WEEK = '2. 🔥 THIS WEEK', WORK = '1. 💼 WORK', LOG = '7. 🎉 DONE LOG', STALE = '8. 📦 STALE';
// The fake day is Sun Nov 29, 2026, 1:30 PM in Anchorage.
const row = (o) => ({ Done: false, Bucket: LIFE, Domain: 'Personal · Home', Step_Num: 'Step 1', Hands_On_Mins: '5 mins', Comments: '', ...o });
const HEAD = ['Done', 'Auto_Status', 'Bucket', 'Domain', 'Parent_Task', 'Step_Num', 'Step_Action', 'First_Physical_Step', 'Hands_On_Mins', 'Waiting_Time', 'Deadline', 'Priority_Labels', 'Completed_At', 'Status_Flags', 'Recurrence_Or_Dependency', 'Comments', 'My_Notes'];
const ROWS = [
  row({ Parent_Task: '🚲 After the bike class', Step_Action: 'Send Pat the list of parts. I said I would', First_Physical_Step: 'Open the list and tap share', Deadline: '2026-11-29 10:00', Bucket: WEEK }),
  row({ Parent_Task: '🚲 After the bike class', Step_Num: 'Step 2', Step_Action: 'Order the parts Pat picks', Bucket: WEEK }),
  row({ Parent_Task: 'Fix the lamp', Step_Action: 'Buy a bulb for the hall lamp', First_Physical_Step: 'Read the size on the old bulb', Deadline: '2026-11-29', Comments: 'the shop closes at 6\nFrom Gmail, Nov 29, 9:10 AM: "the bulbs are back, https://example.com/bulb" (consolidator)\nFrom Gmail, Nov 20, 9:10 AM: "the bulbs are gone" (consolidator)' }),
  row({ Parent_Task: 'Send the counts', Step_Action: 'Send the counts for teacher Jo Example', Bucket: WORK, Domain: 'Work · Reports', Deadline: '2026-11-29 15:00', Comments: 'From Gmail, Nov 29, 9:20 AM: "Jo Example is waiting" (consolidator)' }),
];
function world(o = {}) {
  const env = cEnv({ rows: o.rows || ROWS, head: HEAD, props: { CONSOLIDATE_SUGGESTIONS: 'true', ...(o.props || {}) } });
  env.bucketList = ['1. 🎯 TODAY SPARK (Max 3)', WORK, WEEK, LIFE, LOG, STALE];
  env.setup(); env.setBd([{ h: 'Sunday, Nov 29, 2026' }]);
  env.ctx.setupHandoff();
  env.go();
  return env;
}
const L = (env) => env.ledgerObjs(), appOf = (env, id) => env.fsVal(id) || null;
const lines = (env) => appOf(env, 'brief_today').lines, lineOf = (env, t) => lines(env).find(l => l.t.includes(t));
const KEY = 'brief_talk_2026_11';
const talk = (env) => (appOf(env, KEY) || { entries: [] }).entries;
const put = (env, id, v) => env.fsPut(id, v);
let n = 0;
const me = (env, t, text, o = {}) => { const l = typeof t === 'string' ? lineOf(env, t) : t; return { id: 'bt_' + (++n), at: '2026-11-29T22:40:00.000Z', happenedAt: '2026-11-29T22:40:00.000Z', day: '2026-11-29', item: l.id, who: 'me', text, t: l.t, row: l.row, u: 1000 + n, device: 'Test', ...o }; };
const claude = (to, text, changes, o = {}) => ({ id: 'bt_' + (++n), at: '2026-11-29T22:41:00.000Z', day: to.day, item: to.item, who: 'claude', to: to.id, text, changes, u: 1000 + n, device: 'Test', ...o });
const say = (env, entries) => put(env, KEY, { month: '2026_11', entries: talk(env).filter(e => !entries.some(x => x.id === e.id)).concat(entries) });
const later = (env, ms = 600000) => { env.advance(ms); env.go(); };
const GO = '2026-11-29T22:41:30.000Z';

test('a line says what the step is, and what is new about it since yesterday; the Doc says the step too', () => {
  const env = world(), bike = lineOf(env, 'After the bike class'), lamp = lineOf(env, 'Fix the lamp');
  assert.equal(bike.s, 'Send Pat the list of parts. I said I would'); assert.equal(bike.first, 'Open the list and tap share');
  assert.equal(lamp.up, 'Gmail, Nov 29, 9:10 AM: the bulbs are back, (link in the Ledger)', 'the newest news, with no link');
  assert.ok(!bike.up && !lines(env).find(l => l.work).up, 'none when there is none, and none for work');
  const doc = env.docs[env.props.HANDOFF_DOC_ID].children.map(c => c.text).join('\n');
  assert.match(doc, /- Do, was for 10:00 AM: 🚲 After the bike class: Send Pat the list of parts\. I said I would\. First: Open the list and tap share/);
});
test('comments go into the row once, follow his edits, and what he takes out of the sheet stays out', () => {
  const env = world(), c = me(env, 'After the bike class', 'Pat wants it\nbefore six');
  say(env, [c]); later(env);
  const LINE = 'Nov 29, 1:40 PM: Pat wants it / before six';
  assert.equal(L(env)[0].Comments, LINE); assert.ok(talk(env)[0].led);
  later(env); assert.equal(L(env)[0].Comments, LINE, 'once');
  const now = talk(env)[0];
  say(env, [{ ...now, text: 'Pat wants it before seven', edits: [{ at: 'x', text: c.text, happenedAt: c.happenedAt }], u: 5000 }]); later(env);
  assert.equal(L(env)[0].Comments, 'Nov 29, 1:40 PM: Pat wants it before seven', 'an edit changes the line that is there');
  say(env, [{ ...talk(env)[0], deleted: true, u: 6000 }]); later(env);
  assert.equal(L(env)[0].Comments, '', 'a deleted one is taken out');
});
test('a comment the app put into the row itself is not added again; an edit and a delete there are followed', () => {
  const env = world(), c = me(env, 'After the bike class', 'Pat wants it\nbefore six', { led: 'app' }), LINE = 'Nov 29, 1:40 PM: Pat wants it / before six';
  const cell = (v) => { const at = env.ledger().findIndex(r => r.includes('🚲 After the bike class')); if (v !== undefined) env.ledger()[at][HEAD.indexOf('Comments')] = v; return L(env)[0].Comments; };
  cell(LINE); say(env, [c]); later(env);
  assert.equal(cell(), LINE); assert.notEqual(talk(env)[0].led, 'app', 'noted with its own mark');
  // The app wrote the line, and the note that it did is lost: the line itself is enough.
  const c2 = me(env, 'Fix the lamp', 'it hums'), at2 = env.ledger().findIndex(r => r.includes('Fix the lamp')); env.ledger()[at2][HEAD.indexOf('Comments')] += '\nNov 29, 1:40 PM: it hums';
  say(env, [c2]); later(env); assert.equal(L(env)[2].Comments.split('it hums').length, 2);
  // Edited and deleted in the app, with the row changed there already.
  cell('Nov 29, 1:40 PM: Pat wants it before seven'); say(env, [{ ...talk(env)[0], text: 'Pat wants it before seven', led: 'app', edits: [{ text: c.text, happenedAt: c.happenedAt }], u: 5000 }]); later(env);
  assert.equal(cell(), 'Nov 29, 1:40 PM: Pat wants it before seven');
  cell(''); say(env, [{ ...talk(env)[0], deleted: true, led: 'app', u: 6000 }]); later(env); later(env);
  assert.equal(cell(), '', 'a deleted one is not put back');
});
test('what stands around a comment stays as it is; one he removed in the sheet is not put back', () => {
  const env = world(), c = me(env, 'Fix the lamp', 'the old one hums');
  say(env, [c]); later(env);
  const cell = L(env)[2].Comments;
  assert.ok(cell.startsWith('the shop closes at 6\nFrom Gmail') && cell.endsWith('\nNov 29, 1:40 PM: the old one hums'), cell);
  const at = env.ledger().findIndex(r => r.includes('Fix the lamp')); env.ledger()[at][HEAD.indexOf('Comments')] = 'only this';
  later(env); later(env);
  assert.equal(L(env)[2].Comments, 'only this');
  say(env, [{ ...talk(env)[0], text: 'the old one hums a lot', edits: [{ text: c.text, happenedAt: c.happenedAt }], u: 7000 }]); later(env);
  assert.equal(L(env)[2].Comments, 'only this', 'also not when he edits it later');
});
test("what he can't say, and private words, go nowhere", () => {
  const env = world();
  say(env, [me(env, 'Fix the lamp', "there's something about this i can't talk about"), me(env, 'Fix the lamp', 'private: the lamp was a gift'), me(env, 'After the bike class', 'x', { text: 'my own words', quiet: true })]);
  const cell = L(env)[2].Comments; later(env); later(env, 3600000);
  assert.equal(L(env)[2].Comments, cell); assert.equal(L(env)[0].Comments, '');
  const seen = JSON.stringify(env.gemCalls.map(x => x.body)) + JSON.stringify(env.rows());
  assert.ok(!/can't talk about|was a gift/.test(seen), 'not to a model and not to the log');
});
test('other words for a step, another first step: changed, and the old words are kept', () => {
  const env = world(), c = me(env, 'After the bike class', 'which list?'), a = claude(c, 'The parts list.', [{ do: 'reword', value: 'Send Pat the parts list from the bike class', asked: false, go: GO }, { do: 'first', value: 'Open the notes', asked: false }, { do: 'step', value: 'Never asked for', asked: false }]);
  say(env, [c, a]); later(env);
  let r = L(env)[0];
  assert.equal(r.Step_Action, 'Send Pat the parts list from the bike class'); assert.equal(r.First_Physical_Step, 'Open the list and tap share', 'only what he said yes to');
  assert.match(r.Comments, /Nov 29, 1:41 PM: the step was "Send Pat the list of parts\. I said I would"/);
  assert.equal(talk(env)[1].changes[0].done, 'changed'); assert.ok(!talk(env)[1].changes[1].done && L(env).length === 4);
  // The line has a new tag now: the same thread still finds its row, by the row and the task's name.
  assert.notEqual(lineOf(env, 'After the bike class').id, c.item);
  say(env, [{ ...talk(env)[1], changes: talk(env)[1].changes.map((x, i) => (i === 1 ? { ...x, go: GO } : x)), row: c.row, t: c.t, u: 8000 }, me(env, { id: c.item, t: c.t, row: c.row }, 'sent him a hint')]); later(env);
  r = L(env)[0];
  assert.equal(r.First_Physical_Step, 'Open the notes'); assert.match(r.Comments, /the first step was "Open the list and tap share"/); assert.match(r.Comments, /Nov 29, 1:40 PM: sent him a hint/);
  // The row went away: said, not guessed.
  const gone = claude(c, 'x', [{ do: 'reword', value: 'Something else', asked: true, go: GO }], { item: 'row:zzzz', row: 3, t: 'Another task' });
  say(env, [gone]); later(env);
  assert.equal(talk(env).find(e => e.id === gone.id).changes[0].done, 'that step is not in the Ledger any more'); assert.ok(!L(env).some(x => x.Step_Action === 'Something else'));
});
test('one more step, and a new task', () => {
  const env = world(), c = me(env, 'After the bike class', 'also ask about the bell, and I need new gloves'), a = claude(c, 'Noted.', [{ do: 'step', value: 'Ask Pat about the bell', asked: true, go: GO }, { do: 'task', value: 'Buy new bike gloves', asked: true, go: GO }]);
  say(env, [c, a]); later(env);
  const step = L(env).find(r => r.Step_Action === 'Ask Pat about the bell'), task = L(env).find(r => r.Parent_Task === 'Buy new bike gloves');
  assert.deepEqual([step.Parent_Task, step.Step_Num, step.Bucket, step.Domain], ['🚲 After the bike class', 'Step 3', WEEK, 'Personal · Home']);
  assert.ok(task && !task.Done); assert.match(task.Comments, /^From the brief, Nov 29, 1:41 PM/);
  const done = talk(env)[1].changes.map(x => x.done); assert.match(done[0], /^added, row \d+$/); assert.equal(done[1], 'added');
  const count = L(env).length; say(env, [{ ...talk(env)[1], changes: talk(env)[1].changes.map(({ done, ...x }) => x), u: 9000 }]); later(env);
  assert.equal(L(env).length, count, 'a run that stopped halfway adds nothing twice');
  assert.ok(env.rows().some(r => r.Item_Id === 'talk:' + a.id + ':1' && r.Status === 'filed'), 'the new task is in the log, so it can be corrected');
});
test('a replacement task cannot inherit an earlier approval or its Undo when a reply races the save', () => {
  const env = world(), c = me(env, 'After the bike class', 'Could you do this?'), value = 'Check the tire pressure', go = '2026-11-29T22:41:30.100Z';
  const a = claude(c, 'One idea.', [{ do: 'task', value, go: GO }]), read = () => talk(env).find(r => r.id === a.id).changes[0];
  say(env, [c, a]);
  const write = env.ctx.nwcFsWrite_;
  env.ctx.nwcFsWrite_ = (key, skel, fn) => {
    if (key === 'brief:talk:2026_11') {
      env.ctx.nwcFsWrite_ = write;
      say(env, [{ ...a, changes: [{ do: 'task', value: 'Write a note to the neighbors', go }] }]);
    }
    return write(key, skel, fn);
  };
  later(env); assert.equal(read().done, undefined); later(env); later(env);
  assert.deepEqual(L(env).slice(ROWS.length).map(x => x.Parent_Task), [value]);
  assert.match(read().done, /check .*Ledger/i);
  const entry = { id: 'undo-tap', at: '2026-11-29T23:20:00Z', item: 'talkedit:' + a.id + ':0', answer: 'undo', value: go };
  put(env, 'brief_answers', { entries: [entry] }); later(env); later(env);
  assert.equal(appOf(env, 'brief_answers').entries[0].result, 'no matching change');
  assert.equal(env.rows().find(r => r.Item_Id === 'talk:' + a.id + ':0').Status, 'filed');
});
test('retry after a lost acknowledgement reports only the task that was filed', () => {
  const env = world(), c = me(env, 'After the bike class', 'Could you file these?'), value = 'Check the tire pressure';
  const a = claude(c, 'Two ideas.', [{ do: 'task', value, go: GO }, { do: 'task', value, go: '2026-11-29T22:41:30.100Z' }]);
  say(env, [c, a]);
  const write = env.ctx.nwcFsWrite_;
  env.ctx.nwcFsWrite_ = (key, skel, fn) => {
    if (key === 'brief:talk:2026_11') { env.ctx.nwcFsWrite_ = write; throw Error('lost acknowledgement'); }
    return write(key, skel, fn);
  };
  later(env); later(env); later(env);
  const both = talk(env).find(e => e.id === a.id).changes;
  assert.equal(both[0].done, 'added'); assert.match(both[1].done, /no new|already|check/i);
  assert.equal(L(env).length, ROWS.length + 1);
});
test('Undo takes back a changed step, a new step or a new task, keeping any more recent edits', () => {
  for (const action of ['step', 'task', 'reword', 'first']) for (const newer of [false, true]) {
    const env = world(), c = me(env, 'After the bike class', 'Can you make that easier?'), value = 'Buy new bike gloves';
    const a = claude(c, 'Like this?', [{ do: action, value, asked: true, go: GO }]);
    say(env, [c, a]); later(env);
    const col = { step: 'Step_Action', task: 'Parent_Task', reword: 'Step_Action', first: 'First_Physical_Step' }[action];
    const i = L(env).findIndex(r => r[col] === value); assert.ok(i >= 0, action);
    const sheet = env.gs[env.props.CONSOLIDATE_LEDGER_ID].tabs.Ledger;
    const field = action === 'step' ? 'My_Notes' : action === 'task' ? 'Comments' : col;
    if (newer) sheet[i+1][HEAD.indexOf(field)] = 'kept by hand';
    const entry = { id: 'reverse', at: '2026-11-29T23:31:00Z', item: 'talkedit:' + a.id + ':0', answer: 'undo', value: GO };
    put(env, 'brief_answers', { entries: [entry] }); later(env);
    const response = appOf(env, 'brief_answers').entries[0].result;
    assert.equal(response, newer ? 'a later change was kept' : 'undone', action + ' ' + newer + ' ' + response);
    if (newer) assert.equal(L(env)[i][field], 'kept by hand');
    else if (action === 'task') assert.match(L(env)[i].Bucket, /STALE|DROPPED/);
    else if (action === 'step') assert.ok(!L(env).some(r => r.Step_Action === value));
    else assert.equal(L(env)[i][col], ROWS[0][col]);
  }
});
test('a comment on something that was marked done goes to its row', () => {
  const env = world(), id = lineOf(env, 'Fix the lamp').id;
  env.advance(600000); put(env, 'brief_answers', { entries: [{ id: 'ba1', at: '2026-11-29T22:39:00.000Z', item: id, answer: 'yes', u: 1 }] }); env.go();
  const mark = appOf(env, 'brief_today').marked.find(m => /lamp/.test(m.t));
  say(env, [me(env, { id: mark.id, t: mark.t }, 'took two tries'), me(env, { id, t: 'Fix the lamp', row: 4 }, 'and a ladder')]); later(env);
  const r = L(env).find(x => x.Parent_Task === 'Fix the lamp');
  assert.equal(r.Done, true); assert.match(r.Comments, /took two tries/); assert.match(r.Comments, /and a ladder/);
});
test('every day is kept with everything that was on it, with no work names, and written only when something changed', () => {
  const env = world(), id = lineOf(env, 'Fix the lamp').id, days = () => (appOf(env, 'brief_days_2026_11') || { entries: [] }).entries;
  assert.equal(days().length, 1); assert.equal(days()[0].day, '2026-11-29'); assert.equal(days()[0].lines.length, lines(env).filter(l => !/^(maybe|marked)$/.test(l.id)).length);
  const u = days()[0].u; later(env, 3600000); assert.equal(days()[0].u, u, 'nothing new, nothing written');
  put(env, 'brief_answers', { entries: [{ id: 'ba1', at: '2026-11-29T23:39:00.000Z', item: id, answer: 'yes', u: 1 }] }); later(env);
  assert.ok(!lines(env).some(l => l.id === id), 'done, so it left the brief');
  assert.ok(days()[0].lines.some(l => l.id === id) && days()[0].marked.some(m => /lamp/.test(m.t)), 'and it is still on that day, with what was marked done');
  assert.ok(!/Jo Example|counts/.test(JSON.stringify(days())), 'work has no names there');
  env.advance(86400000); env.go();
  assert.deepEqual(days().map(d => d.day), ['2026-11-29', '2026-11-30']);
  assert.ok(!days()[1].marked.some(m => /lamp/.test(m.t)), 'the next day has only its own marks');
  assert.ok(!env.driveFiles || !JSON.stringify(Object.values(env.driveFiles).map(f => f.name)).includes('brief_days'), 'no backup file for it');
});
test('a line of weeks ago can still be answered', () => {
  const env = world({ rows: [row({ Parent_Task: 'Return the drill', Step_Action: 'Walk it over', Deadline: '2026-11-29 17:00' })] }), id = lineOf(env, 'Return the drill').id;
  for (let i = 0; i < 5; i++) { env.advance(8 * 86400000); env.go(); }
  put(env, 'brief_answers', { entries: [{ id: 'ba9', at: '2027-01-08T22:00:00.000Z', item: id, answer: 'time', value: '2027-02-01 10:00', u: 1 }] }); later(env);
  assert.equal(L(env)[0].Deadline, '2027-02-01 10:00');
});
test('his comments are read like his other words: once they are quiet for half an hour, with the answers next to them, and no second update of the same task', () => {
  const env = world(), c = me(env, 'After the bike class', 'he has it now. we need milk too', { at: '2026-11-29T22:45:00.000Z', happenedAt: '2026-11-29T22:45:00.000Z' }), a = claude(c, 'Then this step is done, and you should buy cheese.', [{ do: 'done', value: '', asked: true, ans: 'ba7' }], { at: '2026-11-29T22:46:00.000Z' });
  env.say(/he has it now/, [taskItem({ quote: 'we need milk too', title: 'Buy milk', steps: [{ action: 'Buy milk' }] }), taskItem({ quote: 'you should buy cheese', title: 'Buy cheese' }), item({ kind: 'task_update', quote: 'he has it now', summary: 'Pat has the list', match_tasks: ['🚲 After the bike class'] }), item({ kind: 'done', quote: 'he has it now', what: 'Send Pat the list', match_tasks: ['🚲 After the bike class'], confidence: 0.95 })]);
  env.advance(3600000); // the reader's first run was before this
  say(env, [{ ...c, at: '2026-11-29T23:30:00.000Z', happenedAt: '2026-11-29T23:30:00.000Z' }, { ...a, at: '2026-11-29T23:31:00.000Z' }]); env.go();
  const calls = () => env.gemCalls.map(x => x.body.contents[0].parts[0].text).filter(t => /he has it now/.test(t));
  assert.equal(calls().length, 0, 'the talk may still be going on');
  later(env, 3600000);
  assert.equal(calls().length, 1);
  assert.match(calls()[0], /APP \(the line of his brief he wrote on\): 🚲 After the bike class · brief of 2026-11-29/); assert.match(calls()[0], /APP \(already carried out\): done/);
  assert.match(calls()[0], /HIS WORDS \(his comment, 2:30 PM\): he has it now/); assert.match(calls()[0], /CLAUDE, not his words \(the answer\): Then this step is done/);
  const tasks = L(env).map(r => r.Parent_Task);
  assert.ok(tasks.includes('Buy milk') && !tasks.includes('Buy cheese'), tasks.join());
  assert.equal((L(env)[0].Comments.match(/he has it now/g) || []).length, 1, 'his words are on the task once'); assert.notEqual(L(env)[0].Done, true, 'the tap does the marking, not the reading');
  later(env, 3600000); assert.equal(calls().length, 1, 'read once');
});
test('a brief reply completes its exact step once, with evidence, and an undo sticks', () => {
  const env = world({ rows: [row({ Parent_Task: 'Choose a slot', Step_Action: 'Ask Pat for a time', Deadline: '2026-11-29' }),
    row({ Parent_Task: 'Send Pat the photos', Step_Action: 'Send Pat the photos', Deadline: '2026-11-29' })] });
  const c = me(env, 'Choose a slot', 'Thank you, sent it right away!');
  env.say(/sent it right away/, [item({ kind: 'done', quote: c.text, match_tasks: ['Send Pat the photos'], confidence: 1 })]);
  say(env, [c]); later(env, 3600000); later(env, 3600000);
  assert.deepEqual(L(env).map(x => x.Done), [true, false]);
  assert.equal((L(env)[0].Comments.match(/sent it right away/g) || []).length, 1);
  const proof = () => env.rows().filter(x => x.Kind === 'done' && x.Quote === c.text);
  assert.equal(proof().length, 1); assert.equal(proof()[0].Status, 'filed');
  put(env, 'brief_answers', { entries: [{ id: 'undo', at: new Date(env.ctx.Date.now()).toISOString(), item: proof()[0].Item_Id, answer: 'undo' }] });
  later(env); const saved = talk(env)[0].u; later(env); assert.equal(talk(env)[0].u,saved);
  assert.deepEqual(L(env).map(x => x.Done), [false, false]);
  say(env, [{ ...c, id: 'again' }]); later(env);
  assert.equal(L(env)[0].Done, false);
});
test('DONE, sent closes the linked step and ALL DONE closes its parent with one reversible proof', () => {
  for (const text of ['DONE, sent', 'ALL DONE', 'All complete!', 'completed.']) {
    const env = world(), c = me(env, 'After the bike class', text);
    say(env, [c]); later(env); later(env);
    const whole = text !== 'DONE, sent';
    assert.deepEqual(L(env).map(x => x.Done), [true, whole, false, false], text);
    assert.equal(L(env)[0].Comments.split(text).length, 2);
    const proof = env.rows().filter(x => x.Kind === 'done' && x.Quote === text);
    assert.equal(proof.length, 1); assert.equal(proof[0].Status, 'filed');
    assert.equal(JSON.parse(proof[0].Plan).where.ledger.keys.length, whole ? 2 : 1);
    say(env, [{ ...talk(env)[0], deleted: true }]); later(env); later(env);
    assert.ok(L(env).every(r => !r.Done), text);
    assert.ok(L(env).slice(0, 2).every(r => !r.Completed_At && r.Bucket === WEEK));
  }
});
const bikeGroup = env => ROWS.slice(0, 2).map(r => env.ctx.nwcKeyTag_({ task: r.Parent_Task, step: r.Step_Num, action: r.Step_Action })).sort().join(',');
test('changing the scope of a filed reply replaces its exact mark once, including Undo, re-edit and deletion', () => {
  const env = world(), group = bikeGroup(env), c = me(env, 'After the bike class', 'ALL DONE', { group });
  const done = () => L(env).map(r => r.Done);
  const edit = (text, extra = {}) => {
    const old = talk(env)[0];
    say(env, [{ ...old, text, group: text === 'ALL DONE' ? group : null, edits: [...(old.edits || []), { text: old.text, at: old.at }], ...extra }]);
    later(env); later(env);
  };
  say(env, [c]); later(env);
  assert.deepEqual(done(), [true, true, false, false]);
  edit('DONE, sent'); assert.deepEqual(done(), [true, false, false, false]);
  edit('ALL DONE'); assert.deepEqual(done(), [true, true, false, false]);
  edit('DONE, sent'); assert.deepEqual(done(), [true, false, false, false]);
  edit('ALL DONE', { group: 'stale' }); assert.deepEqual(done(), [true, false, false, false]);
  edit('Not yet'); assert.ok(done().every(d => !d));
  edit('DONE, sent'); assert.deepEqual(done(), [true, false, false, false]);
  const receipts = () => env.rows().filter(r => r.Item_Id.startsWith('reply:' + c.id));
  assert.equal(receipts().length, 5);
  assert.equal(receipts().filter(r => r.Status === 'filed').length, 1);
  say(env, [{ ...talk(env)[0], deleted: true }]); later(env); later(env);
  assert.ok(done().every(d => !d));
  assert.ok(receipts().every(r => r.Status === 'corrected'));
});
test('a changed scope cannot undo a later Ledger edit or write in a dry run', () => {
  const env = world(), c = me(env, 'After the bike class', 'ALL DONE');
  say(env, [c]); later(env);
  say(env, [{ ...talk(env)[0], text: 'DONE, sent', edits: [{ at: c.at, text: c.text }] }]);
  env.props.CONSOLIDATE_DRY_RUN = 'true';
  const ledger = JSON.stringify(L(env)), before = JSON.stringify(talk(env));
  later(env);
  assert.equal(JSON.stringify(L(env)), ledger); assert.equal(JSON.stringify(talk(env)), before);
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.ledger()[2][HEAD.indexOf('Completed_At')] = '2026-11-29 14:15';
  later(env); later(env);
  assert.deepEqual(L(env).map(r => r.Done), [true, true, false, false]);
  assert.equal(L(env)[1].Completed_At, '2026-11-29 14:15');
});
test('a lost Undo acknowledgement does not swallow the next Done on a step or a group', () => {
  for (const group of [false, true]) {
    const env = world(), item = lineOf(env, 'After the bike class').id, all = 'all:' + bikeGroup(env);
    const at = () => new Date(env.ctx.Date.now()).toISOString();
    const answers = () => appOf(env, 'brief_answers').entries;
    put(env, 'brief_answers', { entries: [{ id: 'one', at: at(), item, answer: 'yes' }] }); later(env);
    const undo = { id: 'back', at: at(), item: 'tap:one', answer: 'undo' };
    put(env, 'brief_answers', { entries: [answers()[0], undo] }); later(env);
    assert.ok(L(env).every(r => !r.Done));
    // The correction reached the Ledger. A failed sync left the Undo pending in the app.
    put(env, 'brief_answers', { entries: [answers()[0], undo, { id: 'again', item, at: at(), answer: 'yes', value: group ? all : '' }] });
    later(env); later(env);
    assert.deepEqual(L(env).map(r => r.Done), [true, group, false, false]);
    assert.deepEqual(answers().map(e => e.result), ['marked done', 'undone', 'marked done']);
  }
});
test('an anonymous replacement waits for the old receipt, even when both arrive in one sync', () => {
  const env = world(), item = lineOf(env, 'After the bike class').id, all = 'all:' + bikeGroup(env);
  const tap = (id, old, value) => ({ id, item: old ? 'tap:' + old : item, at: new Date(env.ctx.Date.now()).toISOString(), answer: old ? 'undo' : 'yes', value });
  const list = () => (appOf(env, 'brief_answers') || { entries: [] }).entries;
  const post = (...entries) => put(env, 'brief_answers', { entries: list().concat(entries) });
  post(tap('one')); later(env);
  assert.deepEqual(L(env).map(r => r.Done), [true, false, false, false]);
  post(tap('cancel', 'one'), tap('two', null, all));
  env.props.CONSOLIDATE_DRY_RUN = 'true'; later(env);
  assert.ok(list().slice(1).every(e => !e.applied));
  assert.deepEqual(L(env).map(r => r.Done), [true, false, false, false]);
  env.props.CONSOLIDATE_DRY_RUN = 'false'; later(env); later(env);
  assert.deepEqual(L(env).map(r => r.Done), [true, true, false, false]);
  post(tap('back', 'two'), tap('three')); later(env); later(env);
  assert.deepEqual(L(env).map(r => r.Done), [true, false, false, false]);
  assert.deepEqual(list().map(e => e.result), ['marked done', 'undone', 'marked done', 'undone', 'marked done']);
  post(tap('withdraw', 'three')); later(env); later(env);
  assert.ok(L(env).every(r => !r.Done));
  post({ ...tap('lost'), applied: GO, result: 'marked done' }, tap('old', 'lost'), tap('independent')); later(env);
  assert.equal(list().find(e => e.id === 'independent').result, 'marked done');
  assert.deepEqual(L(env).map(r => r.Done), [true, false, false, false]);
});
test('an old group, a question and a negative comment cannot close any steps', () => {
  const env = world(), bike = lineOf(env, 'After the bike class');
  say(env, ['not all done', 'ALL DONE?', 'all done except one', 'done, sent?', 'complete this later'].map(t => me(env, bike, t))
    .concat([me(env, bike, 'ALL DONE', { group: 'changed' }), me(env, bike, 'ALL DONE', { row: bike.row + 1 })]));
  later(env);
  assert.ok(L(env).every(r => !r.Done));
});
test('a connected app already wrote the comment, and two identical replies can complete two distinct steps', () => {
  const env = world({rows:['Pat','Sol'].map((p,i)=>row({Parent_Task:'Pick a time',Step_Num:'Step '+(i+1), Step_Action:'Ask '+p+' for a time', Deadline:'2026-11-29'}))});
  for(const i of [0,1]) {
    const c = me(env,'Pick a time','Thank you, sent it right away!',{led:'app'});
    env.ledger()[i+1][HEAD.indexOf('Comments')] = 'Nov 29, 1:40 PM: '+c.text;
    say(env,[c]); later(env);
    assert.equal(L(env)[i].Done, true);
    assert.equal((L(env)[i].Comments.match(/sent it right away/g)||[]).length,1);
    const u = talk(env)[i].u; later(env); assert.equal(talk(env)[i].u,u);
  }
});
test('reading a message, waiting for an answer and a negative instruction are not acts of sending', () => {
  for (const step of ["Wait for Pat's reply","Read Pat's email","Do not send Pat the photos","Send a mail and wait for the code"]) {
    const env = world({rows:[row({Parent_Task:'Sort the trip',Step_Action:step,Deadline:'2026-11-29'})]});
    say(env,[me(env,'Sort the trip','Thank you, sent it right away!')]); later(env);
    assert.equal(L(env)[0].Done,false,step);
  }
});
test('the second look on a longer comment sees only the linked step and must agree', () => {
  for(const choice of ['yes','no','unsure']) {
    const env = world(), c = me(env, 'After the bike class', 'I sent Pat the list of parts this morning.');
    const before = env.gemReply, checks = [];
    env.gemReply = x => {
      if(!/^A step on a man/.test(x.body.systemInstruction?.parts[0]?.text)) return before(x);
      checks.push(x.body.contents[0].parts[0].text);
      return {code:200, body:{candidates:[{content:{parts:[{text:JSON.stringify({finished:choice})}]}}]}};
    };
    env.say(/sent Pat the list/, [item({kind:'done',quote:c.text,match_tasks:['Fix the lamp'],said:'plain',what:'Buy a bulb',done_by:'me',confidence:0.99})]);
    say(env,[c]); later(env,3600000);
    assert.equal(checks.length,1,JSON.stringify([env.ctx.NWC.notes,env.rows().slice(-2)]));
    assert.match(checks[0],/Send Pat the list/); assert.doesNotMatch(checks[0],/lamp/);
    assert.deepEqual(L(env).map(x=>x.Done),[choice==='yes',false,false,false], JSON.stringify(env.rows().map(r=>[r.Kind,r.Went_To,r.Status,r.Note])));
  }
});
test('a plan, wrong row, stale tag or wrong action cannot serve as a short reply', () => {
  const env = world(), bike = lineOf(env, 'After the bike class');
  say(env, [me(env, bike, 'I will send it right away'), me(env, bike, 'Sent it?', { row: bike.row }),
    me(env, bike, 'sent it', { row: bike.row + 1 }), me(env, bike, 'sent it', { item: 'row:older' }), me(env, 'Fix the lamp', 'sent it')]);
  later(env, 3600000); assert.ok(!L(env).some(r => r.Done === true));
});
test('a closed decision and a question already answered there add nothing, an independent new request remains', () => {
  const env = world(), l = lineOf(env, 'Fix the lamp'), d = me(env, l, 'Decided, one class at a time');
  const q = me(env, l, 'Claude, what bulb should I buy?'), ask = me(env, 'After the bike class', 'I need to book the repair class tomorrow.');
  const a = claude(q, 'Choose the small one.', []);
  const make = (e,t) => taskItem({ title:t, quote:e.text, steps:[{action:t}] });
  env.say(/repair class|what bulb|Decided/, [make(q,'Choose bulb'), make(d,'Decide classes'), make(ask,'Book repair class')]);
  env.ledger()[l.row-1][0] = true;
  say(env,[q,a,d,ask]); later(env,3600000);
  assert.deepEqual(L(env).slice(4).map(x=>x.Parent_Task), ['Book repair class']);
  const called = JSON.stringify(env.gemCalls.map(c=>c.body.contents));
  assert.doesNotMatch(called,/Claude, what bulb should I buy|Decided, one class/);
  const unlinked = claude(ask, 'Sure.', []);
  assert.equal(env.ctx.nwcAnsweredHere_(q, [q,unlinked], 0), false);
  assert.equal(env.ctx.nwcAnsweredHere_(q, [q,{...a,deleted:true}], 0), false);
});
// ── From a review of the whole code (Codex, Dec 26, 2026): each of these had gone wrong with made-up entries ──
test("review 32.1: a comment made on December 31 that arrives on January 8 is read", () => {
  const e=world()
  say(e,[me(e,'After the bike class','Call Pat')])
  later(e,10*86400000)
  assert.match(L(e)[0].Comments,/Call Pat/)
});
test('withdrawing the completion reply reverses that step only, while an unchanged confirmation stays done', () => {
  for (const what of ['deleted','corrected','kept']) {
    const env = world({ rows: [row({Parent_Task:'Choose a slot',Step_Action:'Ask Pat for a time',Deadline:'2026-11-29'}),
      row({Parent_Task:'Send Pat the photos',Step_Action:'Send Pat the photos',Deadline:'2026-11-29'})]});
    const c = me(env,'Choose a slot','Thank you, sent it right away!');
    say(env,[c]); later(env);
    assert.deepEqual(L(env).map(x=>x.Done),[true,false]);
    const entries = talk(env);
    if (what==='deleted') entries[0].deleted = true;
    if (what==='corrected') entries[0].text = 'I will do it later.';
    put(env,KEY,{entries}); later(env); later(env);
    assert.deepEqual(L(env).map(x=>x.Done),[what==='kept',false],what);
  }
});


test('approved changes in one answer survive a reword, including a lost acknowledgement', () => {
  const env = world(), c = me(env, 'After the bike class', 'Can you clarify these steps?');
  // A real Claude reply has item and to, but no copy of the title or row.
  const a = claude(c, 'Here are the changes.', [
    { do: 'reword', value: 'Send Pat the parts list', go: GO },
    { do: 'first', value: 'Find the blue notebook', go: GO },
    { do: 'step', value: 'Pick up a spare key', go: GO }
  ]);
  say(env, [c, a]); later(env);
  const check = () => {
    const rows = L(env), changes = talk(env).find(x => x.id === a.id).changes;
    assert.equal(rows[0].Step_Action, a.changes[0].value);
    assert.equal(rows[0].First_Physical_Step, a.changes[1].value);
    assert.equal(rows.filter(x => x.Step_Action === a.changes[2].value).length, 1);
    assert.deepEqual(changes.slice(0, 2).map(x => x.done), ['changed', 'changed']);
    assert.match(changes[2].done, /^added, row /);
  };
  check(); say(env, [a]); later(env); later(env); check();
});
test('a withdrawn or unrelated answer never acts on a different step, even if a title or row matches', () => {
  const env = world(), c = me(env, 'After the bike class', 'Which part?');
  const pending = (name, overrides) => claude(c, 'A suggestion.', [{ do: 'task', value: name, go: GO }], overrides);
  const gone = me(env, 'Fix the lamp', 'Where?', { deleted: true });
  say(env, [c, gone, pending('Make a dish', { quiet: true }), pending('Polish the wheel', { who: 'other' }),
    pending('Pack a bag', { item: gone.item }), pending('Order paint', { item: gone.item, to: gone.id }),
    pending('Buy a desk', { to: '' }), pending('Label the jar', { to:'not-synced' })]);
  later(env); later(env);
  assert.equal(L(env).length, ROWS.length);
  say(env, [{ ...c, id:'not-synced', text:'Please do it' }]); later(env); later(env);
  assert.deepEqual(L(env).slice(ROWS.length).map(x => x.Parent_Task), ['Label the jar']);
});
test('a live approval can cross the month boundary', () => {
  const env = world(), c = me(env, 'After the bike class', 'Could you add a step?');
  const a = claude(c, 'Here it is.', [{do:'step', value:'Collect the spare tools', go: GO}]);
  put(env,'brief_talk_2026_10',{entries:[c]}); say(env,[a]); later(env); later(env);
  assert.equal(L(env).filter(x => x.Step_Action === a.changes[0].value).length,1);
});
test('a reply linked to a deleted comment cannot leak into the next comment or swallow its independent task', () => {
  const env = world(), c = me(env, 'After the bike class', 'Can you file this?', { deleted: true });
  const a = claude(c, 'Old answer with a hidden detail.', [{do:'step', value:'Do the old step', go: GO}]);
  const other = me(env,'After the bike class','I need to book the repair class tomorrow.');
  env.say(/repair class/, [taskItem({quote:other.text,title:'Book repair class',steps:[{action:'Book repair class'}]})]);
  say(env,[c,a,other]); later(env,3600000); later(env);
  const calls = env.gemCalls.map(x => x.body.contents[0].parts[0].text).filter(t => /repair class/.test(t));
  assert.equal(calls.length,1);
  assert.doesNotMatch(calls[0], /hidden detail|Do the old step/);
  assert.deepEqual(L(env).slice(ROWS.length).map(x=>x.Parent_Task), ['Book repair class']);
});
test('a receipt cannot be attached to a different approval that arrived mid-run', () => {
  const env = world(), c = me(env, 'After the bike class', 'Can you simplify this?');
  const a = claude(c, 'Try this.', [{ do: 'first', value:'Open the drawer', go:GO }]);
  say(env,[c,a]);
  const write = env.ctx.nwcFsWrite_, newer = { ...a, changes:[{ do:'first', value:'Look in the garage', go:'2026-11-29T22:43:00.000Z' }] };
  env.ctx.nwcFsWrite_ = (key, skeleton, apply) => {
    if (key === 'brief:talk:2026_11') { say(env,[newer]); env.ctx.nwcFsWrite_ = write; }
    return write(key, skeleton, apply);
  };
  later(env);
  const change = () => talk(env).find(x => x.id === a.id).changes[0];
  assert.equal(change().done, undefined);
  later(env); later(env);
  assert.equal(L(env)[0].First_Physical_Step, newer.changes[0].value);
  assert.equal(change().done, 'changed');
});

test('an approved task reserves its own comment, not a separate request later on that same line', () => {
  const env = world(), c = me(env, 'After the bike class', 'I need to purchase a new bike helmet.');
  const a = claude(c, 'Adding it.', [{ do:'task', value:'Buy a helmet', go:GO }]);
  const other = me(env, 'After the bike class', 'I need to book a repair class tomorrow.', {
    at:'2026-11-29T22:44:00.000Z', happenedAt:'2026-11-29T22:44:00.000Z'
  });
  const task = (m, title) => taskItem({ quote:m.text, title, steps:[{action:title}] });
  env.say(/repair class/, [task(c, 'Visit the sporting goods shop'), task(other, 'Book repair class')]);
  say(env,[c,a,other]); later(env,3600000); later(env,3600000);
  assert.deepEqual(L(env).slice(ROWS.length).map(x=>x.Parent_Task), ['Buy a helmet', 'Book repair class']);
});

test('editing Done to sent it keeps only a verified sending step complete', () => {
  const env = world(), buy = me(env,'Fix the lamp','done'), send = me(env,'After the bike class','done');
  say(env,[buy,send]); later(env);
  assert.deepEqual(L(env).map(x=>x.Done),[true,false,true,false]);
  say(env,talk(env).map(e => ({ ...e, text:'Sent it', edits:[{ at:GO, text:e.text }] }))); later(env); later(env);
  assert.deepEqual(L(env).map(x=>x.Done),[true,false,false,false]);
  assert.equal(env.rows().find(r=>r.Item_Id==='reply:'+buy.id).Status,'corrected');
});
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
