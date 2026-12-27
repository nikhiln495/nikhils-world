// Dec 25, 2026 build (NW Inbox, tools/inbox/Edits.gs): an edit counts as said when he makes it, wherever he makes it. Only the words he changed are new;
// what they became changes with them, as long as he has not changed it himself; what he takes out stays, and the brief asks once.
// Run: NODE_PATH=$(npm root -g) node scripts/dec25-edits-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item, taskItem } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { if (process.argv[2] && !name.includes(process.argv[2])) return; try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
const LIFE = '5. 🌱 PERSONAL / LIFE', WEEK = '2. 🔥 THIS WEEK', LOG = '7. 🎉 DONE LOG', STALE = '8. 📦 STALE', HOUR = 3600000;
const HEAD = ['Done', 'Auto_Status', 'Bucket', 'Domain', 'Parent_Task', 'Step_Num', 'Step_Action', 'First_Physical_Step', 'Hands_On_Mins', 'Waiting_Time', 'Deadline', 'Priority_Labels', 'Completed_At', 'Trello_Card_ID', 'Status_Flags', 'Recurrence_Or_Dependency', 'Comments', 'AI_Queue', 'Actual_Mins'];
const row = (o) => ({ Done: false, Bucket: LIFE, Domain: 'Personal · Home', Step_Num: 'Step 1', Hands_On_Mins: '5 mins', Comments: '', ...o });
const TODAY = 'Sunday, Nov 29, 2026', OLD = 'Thursday, Nov 5, 2026';
const st = (t) => `(from Nikhil's World, ${t})`, T = (hm, day = '29') => `2026-11-${day}T${hm}:00.000Z`; // 23:00Z is 2:00 PM in Anchorage
// The fake day is Sun Nov 29, 2026, 1:30 PM in Anchorage (22:30Z). The app's reader begins at the first run; the tests go on an hour later.
function world(o = {}) {
  const env = cEnv({ rows: o.rows || [row({ Parent_Task: 'Oil the garden gate', Step_Action: 'Oil the garden gate' })], head: HEAD, props: { CONSOLIDATE_SUGGESTIONS: 'true', CONSOLIDATE_FROM: '2026-10-01', ...(o.props || {}) } });
  env.bucketList = ['1. 🎯 TODAY SPARK (Max 3)', WEEK, LIFE, LOG, STALE];
  env.setup(); if (o.bd) env.setBd(o.bd); env.ctx.setupHandoff(); env.go(); env.advance(HOUR);
  env.at = () => new Date(env.ctx.Date.now()).toISOString();
  const setBd = env.setBd; env.setBd = (lines) => { setBd(lines); env.drive.files[env.bd.id].updated = new Date(env.ctx.Date.now()); }; // he typed in the Doc now
  return env;
}
// The pretend model gives the items whose quote is in the new words it got (the lines that start with HIS WORDS or HE DID THIS, or a line of the Doc).
const tell = (env, ...items) => { env.model.length = 0; env.model.push({ re: /[\s\S]/, items: (p) => { const c = String(p).split('<<<CONTENT')[1] || '', t = /^\[|\n\[|HIS WORDS/.test(c) ? c.split('\n').filter(l => /^(?:HIS WORDS \(|HE DID THIS)/.test(l) || !/^(?:HIS WORDS, READ BEFORE|APP|CLAUDE)/.test(l)).join('\n') : c; return items.filter(it => t.includes(it.quote)); } }); };
const calls = (env) => env.gemCalls.map(c => c.body.contents[0].parts[0].text.split('<<<CONTENT')[1]).filter(Boolean);
const L = (env) => env.ledgerObjs(), of = (env, n) => L(env).find(r => r.Parent_Task === n), names = (env) => L(env).map(r => r.Parent_Task);
const joys = (env, id = 'practice_joy_2026_11') => (env.fsVal(id) || { entries: [] }).entries.filter(e => !e.deleted && e.consolidator); // the ones it filed
const log = (env, re) => env.rows().filter(r => re.test(r.Quote));
const run = (env, n = 1) => { for (let i = 0; i < n; i++) { env.advance(HOUR); env.go(); } };
const task = (quote, o = {}) => taskItem({ title: quote[0].toUpperCase() + quote.slice(1), quote, steps: [{ action: quote[0].toUpperCase() + quote.slice(1), first: '' }], ...o });
const win = (quote) => item({ kind: 'win', quote, what: quote });
const note = (env, id, n) => env.fsPut(id, { notes: [].concat(n) });
const edit = (env, n, text) => ({ ...n, text, u: env.ctx.Date.now(), edits: [...(n.edits || []), { at: env.at(), from: { text: n.text } }] });
const brief = (env) => ((env.fsVal('brief_today') || {}).asks || []).filter(l => /^gone:/.test(l.id));
const tap = (env, id, answer) => { const v = env.fsVal('brief_answers') || { entries: [] }; v.entries.push({ id: 'ans' + v.entries.length, at: env.at(), item: id, answer }); env.fsPut('brief_answers', v); };

// ── In the app ──
test('something added to a note of weeks ago becomes a task of today; the rest of the note is context and gives nothing twice', () => {
  const env = world(), n = { id: 'n1', at: T('18:00', '05'), text: 'the lamp shop has a cat. call the lamp shop' };
  note(env, 'notes_2026_11_05', n); tell(env, task('call the lamp shop')); run(env);
  assert.ok(!names(env).includes('Call the lamp shop'), 'its words are from before the reader began');
  note(env, 'notes_2026_11_05', edit(env, n, n.text + '. Buy red string tomorrow')); tell(env, task('Buy red string tomorrow', { title: 'Buy red string' }), task('call the lamp shop')); run(env);
  assert.deepEqual(names(env), ['Oil the garden gate', 'Buy red string']);
  const c = calls(env).pop();
  assert.match(c, /HIS WORDS, READ BEFORE \(his note\): the lamp shop has a cat\. call the lamp shop\./);
  assert.match(c, /HIS WORDS \(his note\): Buy red string tomorrow/);
  assert.match(c, /a note he typed in the app, Thu, Nov 5, 2026.*He changed it on Sun, Nov 29, 2026/);
  assert.match(of(env, 'Buy red string').Comments, /From Nikhil's World, Nov 29, 3:30 PM: "Buy red string tomorrow"/);
  const before = env.gemCalls.length; run(env, 2); assert.equal(env.gemCalls.length, before, 'read once');
});
test('a task whose words he changes gets the new name, step and date, on the same row, and changes back when he does', () => {
  const env = world(), n = { id: 'n1', at: T('23:20'), text: 'buy red string by Dec 3' };
  note(env, 'notes_2026_11_29', n); tell(env, task('buy red string by Dec 3', { title: 'Buy red string', deadline: '2026-12-03', deadline_quote: 'by Dec 3', steps: [{ action: 'Walk to the shop', first: 'Put on shoes', minutes: 10 }] })); run(env);
  assert.equal(of(env, 'Buy red string').Deadline, '2026-12-03');
  const n2 = edit(env, n, 'buy blue string by Dec 5'); note(env, 'notes_2026_11_29', n2);
  tell(env, task('buy blue string by Dec 5', { title: 'Buy blue string', deadline: '2026-12-05', deadline_quote: 'by Dec 5', steps: [{ action: 'Cycle to the shop', first: 'Get the bike', minutes: 20 }] })); run(env);
  const r = of(env, 'Buy blue string');
  assert.deepEqual(names(env), ['Oil the garden gate', 'Buy blue string']);
  assert.deepEqual([r.row, r.Step_Action, r.First_Physical_Step, r.Hands_On_Mins, r.Deadline], [3, 'Cycle to the shop', 'Get the bike', '~20 mins', '2026-12-05']);
  assert.match(r.Comments, /"buy blue string by Dec 5" \(consolidator\), changed with the note\. It said "buy red string by Dec 3"$/);
  assert.equal(log(env, /string/).length, 1); assert.equal(log(env, /blue/)[0].Status, 'filed');
  note(env, 'notes_2026_11_29', edit(env, n2, 'buy red string by Dec 5')); tell(env, task('buy red string by Dec 5', { title: 'Buy red string', deadline: '2026-12-05', deadline_quote: 'by Dec 5', steps: [{ action: 'Cycle to the shop', first: 'Get the bike', minutes: 20 }] })); run(env, 2);
  assert.deepEqual(names(env), ['Oil the garden gate', 'Buy red string']);
  assert.equal(brief(env).length, 0);
});
test('a task he renamed, finished or dropped himself stays as he left it', () => {
  for (const how of ['renamed', 'done', 'dropped']) {
    const env = world(), n = { id: 'n1', at: T('23:20'), text: 'buy the red string' };
    note(env, 'notes_2026_11_29', n); tell(env, task('buy the red string')); run(env);
    const t = env.ledger(), h = t[0], i = t.findIndex(x => x[h.indexOf('Parent_Task')] === 'Buy the red string');
    if (how === 'renamed') { t[i][h.indexOf('Parent_Task')] = 'String for the kite'; env.same = () => [{ item: 1, ids: [2], sure: 0.95 }]; }
    if (how === 'done') { t[i][h.indexOf('Done')] = true; t[i][h.indexOf('Completed_At')] = '2026-11-29 15:00'; }
    if (how === 'dropped') t[i][h.indexOf('Bucket')] = STALE;
    note(env, 'notes_2026_11_29', edit(env, n, 'buy the red strings')); tell(env, task('buy the red strings')); run(env, 2);
    const left = names(env).slice(1);
    if (how === 'renamed') assert.ok(left.includes('String for the kite') && L(env)[1].Step_Action === 'Buy the red string', how + ': ' + left.join());
    else assert.deepEqual(left, ['Buy the red string'], how);
    assert.equal(brief(env).length, 0, how);
  }
});
test('a win in a note follows a typo he fixes, also when the model makes nothing of it; one he changed himself stays', () => {
  const env = world(), n = { id: 'n2', at: T('23:20'), text: 'I mended the kte tail all by myself today' };
  note(env, 'notes_2026_11_29', n); tell(env, win(n.text)); run(env);
  assert.equal(joys(env)[0].what, n.text);
  const n2 = edit(env, n, 'I mended the kite tail all by myself today'); note(env, 'notes_2026_11_29', n2); tell(env, win(n2.text)); run(env);
  assert.deepEqual(joys(env).map(e => e.what), [n2.text]);
  const e = joys(env)[0]; assert.deepEqual([e.edits.length, e.edits[0].from, e.edits[0].by, e.consolidator.quote], [1, n.text, 'NW Consolidator', n2.text]);
  assert.equal(env.rows().filter(r => r.Status === 'check').length, 0);
  const n3 = edit(env, n2, 'I mended the kite tail and the sail all by myself today'); note(env, 'notes_2026_11_29', n3); tell(env); run(env, 2);
  assert.deepEqual(joys(env).map(x => x.what), [n3.text], 'no item came back, and the win has the new words');
  const v = env.fsVal('practice_joy_2026_11'), k = v.entries.find(x => x.consolidator); k.edits.push({ at: env.at(), from: { what: k.what } }); k.what = 'My kite flies'; env.fsPut('practice_joy_2026_11', v);
  note(env, 'notes_2026_11_29', edit(env, n3, 'I mended the kite tail and the sail all by myself this morning')); tell(env, win('I mended the kite tail and the sail all by myself this morning')); run(env, 2);
  assert.deepEqual(joys(env).map(x => x.what), ['My kite flies']);
});
test('what he takes out stays, and the brief asks once; "take it off" takes it back and teaches nothing, "keep it" leaves it', () => {
  const env = world(), n = { id: 'n1', at: T('23:20'), text: 'buy red string. I juggled at the fair. call the lamp shop' };
  note(env, 'notes_2026_11_29', n); tell(env, task('buy red string'), win('I juggled at the fair'), task('call the lamp shop')); run(env);
  note(env, 'notes_2026_11_29', edit(env, n, 'call the lamp shop')); tell(env); const before = env.gemCalls.length; run(env);
  assert.equal(env.gemCalls.length, before, 'nothing new to read');
  const b = brief(env); assert.equal(b.length, 2);
  assert.deepEqual(b.map(x => x.t).sort(), ['“I juggled at the fair” isn\'t in your note of Sun, Nov 29 any more. Take that win off too?', '“buy red string” isn\'t in your note of Sun, Nov 29 any more. Take the task off your list too?']);
  assert.deepEqual([b[0].k, b[0].taps], ['You took this out', ['take it off', 'keep it']]);
  assert.ok(of(env, 'Buy red string').Bucket !== STALE && joys(env).length === 1, 'nothing goes by itself');
  tap(env, b.find(x => /string/.test(x.t)).id, 'take it off'); tap(env, b.find(x => /fair/.test(x.t)).id, 'keep it'); run(env, 2);
  assert.equal(of(env, 'Buy red string').Bucket, STALE); assert.equal(joys(env).length, 1); assert.equal(brief(env).length, 0);
  assert.deepEqual(env.fsVal('brief_answers').entries.map(e => e.result), ['taken off', 'kept']);
  assert.equal(JSON.stringify(inCtx(env, 'NWC = nwcFresh_(); JSON.stringify(nwcCorrections_())')).includes('red string'), false, 'it was right when it was filed');
  note(env, 'notes_2026_11_29', edit(env, env.fsVal('notes_2026_11_29').notes[0], 'call the big lamp shop')); tell(env, task('call the big lamp shop')); run(env, 2);
  assert.equal(brief(env).length, 0, 'asked once');
  assert.ok(names(env).includes('Call the big lamp shop') && !names(env).includes('Call the lamp shop'));
});
test('an entry he deletes asks about what else came from it, not about a label that was on the entry itself', () => {
  const env = world(), j = { id: 'j1', at: T('23:20'), happenedAt: T('23:20'), time: '14:20', what: 'the band played on the lawn. buy red string for the drum', source: 'app', device: 'Mac Safari x' };
  env.fsPut('practice_joy_2026_11', { month: '2026_11', entries: [j] }); tell(env, task('buy red string for the drum'), item({ kind: 'challenge', quote: 'the band played on the lawn', what: 'x' })); run(env);
  assert.ok(names(env).includes('Buy red string for the drum'));
  const v = env.fsVal('practice_joy_2026_11'); v.entries[0].deleted = true; v.entries[0].deletedAt = env.at(); env.fsPut('practice_joy_2026_11', v); run(env, 2);
  assert.deepEqual(brief(env).map(x => x.t), ['You deleted your entry of Sun, Nov 29 with “buy red string for the drum” in it. Take the task off your list too?']);
});
test('a work task he takes out is asked about without its name; private words ask nothing', () => {
  const env = world(), n = { id: 'n1', at: T('23:20'), text: 'buy red string. call the shop about the lamp' };
  note(env, 'notes_2026_11_29', n); tell(env, task('buy red string', { domain: 'Work' }), task('call the shop about the lamp')); run(env);
  const t = env.ledger(), h = t[0]; t[t.findIndex(x => x[h.indexOf('Parent_Task')] === 'Buy red string')][h.indexOf('Domain')] = 'Work';
  note(env, 'notes_2026_11_29', edit(env, n, 'nothing left')); tell(env); run(env);
  const b = brief(env), w = b.find(x => x.work);
  assert.deepEqual([w.t, w.k], ['a work task', 'Taken out of a note. Off your list too?']); assert.ok(w.tag && !JSON.stringify(b).includes('string'));
  tap(env, w.id, 'take it off'); run(env); assert.equal(of(env, 'Buy red string').Bucket, STALE);
});

test('the first run that reads edits looks once more at what was changed since the app reader began', () => {
  const env = world(), n = { id: 'n1', at: T('23:20'), text: 'the lamp shop has a cat' }, state = () => env.gs[env.logId()].tabs.State;
  note(env, 'notes_2026_11_29', n); tell(env); run(env);
  note(env, 'notes_2026_11_29', edit(env, n, 'the lamp shop has a cat. buy lamp oil there')); tell(env, task('buy lamp oil there', { title: 'Buy lamp oil' }));
  state().find(r => r[0] === 'app:docs')[4] = '2027-06-01T00:00:00.000Z'; // the version before this one had passed it by
  run(env, 2); assert.ok(!names(env).includes('Buy lamp oil'));
  const all = state().find(r => r[0] === 'app:all-from'); assert.match(all[4], /,edits$/); all[4] = all[4].replace(/,edits$/, '');
  run(env, 2); assert.ok(names(env).includes('Buy lamp oil')); assert.match(state().find(r => r[0] === 'app:all-from')[4], /,edits$/);
});

// ── Notes of the Dump box ──
const cap = (o) => ({ id: 'd_1', at: T('18:10', '05'), happenedAt: T('18:10', '05'), day: '2026-11-05', tag: '', status: 'sent', dev: 'Phone', sentAt: T('18:11', '05'), sentDoc: { id: 'BD' }, ...o });
const caps = (env, c) => env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: [].concat(c) });
const capEdit = (env, c, text, o = {}) => ({ ...c, text, u: env.ctx.Date.now(), edits: [...(c.edits || []), { at: env.at(), from: { text: c.text, tag: c.tag, words: '', happenedAt: c.happenedAt, day: c.day } }], ...o });
const dump = (env, lines) => { env.setBd([{ h: TODAY }, { h: OLD }, ...lines]); };
const bdId = (env) => env.bd.id;
test('a note of the Dump box he changes in the app is read from the app, whether its line in the Doc changed with it, waits, or never will', () => {
  for (const how of ['sent', 'waiting', 'not-changed', 'keep']) {
    const env = world(), line = 'the lamp shop has a cat ' + st('9:10 AM'), c = cap({ text: 'the lamp shop has a cat', sentDoc: { id: bdId(env) }, sentParas: [line], ...(how === 'keep' ? { docKeep: true } : {}) });
    dump(env, [line]); caps(env, c); tell(env); run(env, 2);
    const next = 'the lamp shop has a cat, buy lamp oil there', to = next + ' ' + st('9:10 AM');
    caps(env, capEdit(env, c, next, how === 'keep' ? {} : { docEdit: { at: env.at(), from: [line], to: [to], status: how }, ...(how === 'sent' ? { sentParas: [to] } : {}) }));
    if (how === 'sent') dump(env, [to]);
    tell(env, task('buy lamp oil there', { title: 'Buy lamp oil' })); const n = env.gemCalls.length; run(env, 2);
    assert.ok(names(env).includes('Buy lamp oil'), how + ': ' + JSON.stringify(env.rows().slice(-3)));
    assert.equal(names(env).filter(x => x === 'Buy lamp oil').length, 1, how);
    assert.equal(env.gemCalls.length - n, 1, how + ': one call, in the app or in the Doc, not both');
    if (how === 'waiting') { // the device sends it hours later
      const v = env.fsVal('dump_captures_2026_11'); v.entries[0].docEdit.status = 'sent'; v.entries[0].sentParas = [to]; env.fsPut('dump_captures_2026_11', v); dump(env, [to]); run(env, 2);
      assert.equal(env.gemCalls.length - n, 1, 'its line in the Doc is not read again');
    }
  }
});
test('what a note had become changes with it, over three versions; a new line in it is a new task; a line marked done is still read in the Doc', () => {
  const env = world(), lines = (t, i) => t.map((x, k) => 'task: ' + x + (k === t.length - 1 ? ' ' + st('9:10 AM') : '')), a = ['buy red string', 'call the lamp shop'], c = cap({ id: 'd_2', at: T('18:10'), happenedAt: T('18:10'), day: '2026-11-29', sentAt: T('18:11'), tag: 'task:', text: a.join('\n'), sentDoc: { id: bdId(env) }, sentParas: lines(a) });
  const put = (l) => env.setBd([{ h: TODAY }, ...lines(l)]);
  put(a); caps(env, c); tell(env, ...a.map(x => task(x))); run(env);
  assert.deepEqual(names(env).slice(1), ['Buy red string', 'Call the lamp shop']);
  const b = ['buy blue string', 'call the lamp shop', 'post the letter'], c2 = capEdit(env, c, b.join('\n'), { docEdit: { at: env.at(), from: lines(a), to: lines(b), status: 'sent' }, sentParas: lines(b) });
  put(b); caps(env, c2); tell(env, ...b.map(x => task(x))); run(env, 2);
  assert.deepEqual(names(env).slice(1), ['Buy blue string', 'Call the lamp shop', 'Post the letter']);
  const d = ['buy green string', 'call the lamp shop - DONE', 'post the letter'], c3 = capEdit(env, c2, d.join('\n'), { docEdit: { at: env.at(), from: lines(b), to: lines(d), status: 'sent' }, sentParas: lines(d) });
  put(d); caps(env, c3); tell(env, ...d.map(x => task(x.replace(' - DONE', '')))); run(env, 2);
  assert.deepEqual(names(env).slice(1), ['Buy green string', 'Call the lamp shop', 'Post the letter']);
  assert.equal(String(of(env, 'Call the lamp shop').Done).toUpperCase(), 'TRUE');
  const e = ['buy green string', 'call the lamp shop', 'post the letter'], c4 = capEdit(env, c3, e.join('\n'), { docEdit: { at: env.at(), from: lines(d), to: lines(e), status: 'sent' }, sentParas: lines(e) });
  put(e); caps(env, c4); tell(env); run(env, 2);
  assert.deepEqual(brief(env).map(x => x.t), ['You took the done mark off “call the lamp shop” in your note of Sun, Nov 29. Take the done mark off your list too?']);
  tap(env, brief(env)[0].id, 'take it off'); run(env); assert.notEqual(String(of(env, 'Call the lamp shop').Done).toUpperCase(), 'TRUE');
});
test('"- DONE" on the line of a task it made itself closes that task: in the Doc, in a note of the app, and in a note the Doc does not follow; one he opens again stays open', () => {
  for (const how of ['doc', 'app', 'keep']) {
    const env = world(), line = 'task: call the lamp shop ' + st('9:10 AM'), c = cap({ id: 'd_3', at: T('18:10'), happenedAt: T('18:10'), day: '2026-11-29', sentAt: T('18:11'), tag: 'task:', text: 'call the lamp shop', sentDoc: { id: bdId(env) }, sentParas: [line] });
    env.setBd([{ h: TODAY }, line]); if (how !== 'doc') caps(env, c); tell(env, task('call the lamp shop')); run(env);
    assert.ok(of(env, 'Call the lamp shop'), how);
    tell(env, item({ kind: 'done', confidence: 0.95, quote: 'call the lamp shop - DONE', summary: 'called', what: 'Call the lamp shop', title: 'Call the lamp shop', match_tasks: ['Call the lamp shop'], said: 'plain', done_by: 'me' }));
    if (how !== 'keep') env.setBd([{ h: TODAY }, line + ' - DONE']);
    if (how !== 'doc') caps(env, capEdit(env, c, 'call the lamp shop - DONE', how === 'keep' ? { docKeep: true } : { docEdit: { at: env.at(), from: [line], to: [line + ' - DONE'], status: 'sent' }, sentParas: [line + ' - DONE'] }));
    run(env, 2);
    assert.equal(String(of(env, 'Call the lamp shop').Done).toUpperCase(), 'TRUE', how + ': ' + JSON.stringify(env.rows().slice(-2)));
    const t = env.ledger(), h = t[0], i = t.findIndex(x => x[h.indexOf('Parent_Task')] === 'Call the lamp shop'); t[i][h.indexOf('Done')] = false; t[i][h.indexOf('Completed_At')] = ''; t[i][h.indexOf('Bucket')] = LIFE; run(env, 3);
    assert.notEqual(String(of(env, 'Call the lamp shop').Done).toUpperCase(), 'TRUE', how + ': he opened it again');
  }
});
test('a note with only another time or day reads nothing again; one with another tag is read as what it is now', () => {
  const env = world(), line = 'the kite shop on the hill ' + st('9:10 AM'), c = cap({ text: 'the kite shop on the hill', sentDoc: { id: bdId(env) }, sentParas: [line] });
  dump(env, [line]); caps(env, c); tell(env); run(env, 2);
  const to = 'the kite shop on the hill ' + st('11:40 AM'), n = env.gemCalls.length, c2 = capEdit(env, c, c.text, { happenedAt: T('20:40', '05'), docEdit: { at: env.at(), from: [line], to: [to], status: 'sent' }, sentParas: [to] });
  dump(env, [to]); caps(env, c2); run(env, 2); assert.equal(env.gemCalls.length, n);
  const t3 = 'task: ' + to; dump(env, [t3]); caps(env, capEdit(env, c2, c.text, { tag: 'task:', happenedAt: c2.happenedAt, docEdit: { at: env.at(), from: [to], to: [t3], status: 'sent' }, sentParas: [t3] }));
  tell(env, task('the kite shop on the hill', { title: 'Go to the kite shop' })); run(env, 2);
  assert.ok(names(env).includes('Go to the kite shop'));
});
test('a work note is still read in the Doc, with the time of the change', () => {
  const env = world(), line = 'work: the shelf plan ' + st('9:10 AM'), c = cap({ tag: 'work:', text: 'the shelf plan', sentDoc: { id: bdId(env) }, sentParas: [line] });
  dump(env, [line]); caps(env, c); tell(env); run(env, 2);
  const to = 'work: the shelf plan, order two shelves ' + st('9:10 AM'); dump(env, [to]); caps(env, capEdit(env, c, 'the shelf plan, order two shelves', { docEdit: { at: env.at(), from: [line], to: [to], status: 'sent' }, sentParas: [to] }));
  tell(env, task('order two shelves')); run(env, 2);
  assert.ok(names(env).includes('Order two shelves'), JSON.stringify(env.rows().slice(-3)));
  assert.ok(!JSON.stringify(env.fsVal('brief_today') || {}).includes('shelves'));
});

// ── In the Brain Dump itself ──
test('a line of weeks ago he types on in the Doc is said now; an old line that only waited to be read is not', () => {
  const env = world({ bd: [{ h: TODAY }, { h: OLD }, 'the lamp shop has a cat ' + st('9:10 AM')] });
  run(env);
  env.setBd([{ h: TODAY }, { h: OLD }, 'the lamp shop has a cat, buy lamp oil there ' + st('9:10 AM')]);
  tell(env, task('buy lamp oil there', { title: 'Buy lamp oil' })); run(env, 2);
  assert.ok(names(env).includes('Buy lamp oil'));
  assert.match(of(env, 'Buy lamp oil').Comments, /From Brain Dump, Nov 29/);
  // The first reading of a Doc knows no "before": its old lines are old.
  const e2 = world({ bd: [{ h: TODAY }, { h: OLD }] }); e2.stateDrop = 1;
  const t = e2.gs[e2.logId()].tabs.State; for (let i = t.length - 1; i > 0; i--) if (/^bd-edit:/.test(t[i][0])) t.splice(i, 1);
  e2.setBd([{ h: TODAY }, { h: OLD }, 'pack the fishing rods ' + st('9:10 AM')]); tell(e2, task('pack the fishing rods')); run(e2, 2);
  assert.ok(!names(e2).includes('Pack the fishing rods'));
});
test('a whole pasted text under an old day is not something he just said', () => {
  const env = world({ bd: [{ h: TODAY }, { h: OLD }] }); run(env);
  env.setBd([{ h: TODAY }, { h: OLD }, ...Array.from({ length: 14 }, (_, i) => 'wash window number ' + (i + 1) + ' ' + st('9:' + (10 + i) + ' AM'))]);
  tell(env, task('wash window number 3')); run(env, 3);
  assert.ok(!names(env).includes('Wash window number 3'));
});
test('a line changed in the Doc: its task and its win change with it; read again, nothing is made twice', () => {
  const A = ['buy red string for the kite ' + st('9:10 AM'), 'I rowed across the lake alone ' + st('9:20 AM')], env = world({ bd: [{ h: TODAY }, ...A] });
  tell(env, task('buy red string for the kite'), win('I rowed across the lake alone')); run(env);
  env.setBd([{ h: TODAY }, ...A]); run(env);
  if (!names(env).includes('Buy red string for the kite')) { // read at the first run, before the model had an answer
    env.setBd([{ h: TODAY }, A[0] + ' ', A[1] + ' ']); run(env, 2);
  }
  assert.deepEqual(names(env).slice(1), ['Buy red string for the kite'], JSON.stringify(env.rows())); assert.equal(joys(env).length, 1);
  env.setBd([{ h: TODAY }, 'buy blue string for the kite ' + st('9:10 AM'), 'I rowed across the big lake alone ' + st('9:20 AM')]);
  tell(env, task('buy blue string for the kite'), win('I rowed across the big lake alone')); run(env, 3);
  assert.deepEqual(names(env).slice(1), ['Buy blue string for the kite']);
  assert.deepEqual(joys(env).map(e => e.what), ['I rowed across the big lake alone']);
  assert.equal(brief(env).length, 0);
});
test('a sentence that goes on after what was read is a change of it, also in the Doc; a longer piece of words that were there is not', () => {
  const A = 'the wind was cold. I rowed across the lake alone. ' + st('9:20 AM'), env = world({ bd: [{ h: TODAY }] });
  tell(env, win('I rowed across the lake alone.')); env.setBd([{ h: TODAY }, A]); run(env); assert.equal(joys(env).length, 1);
  env.setBd([{ h: TODAY }, A.replace('cold', 'very cold')]); tell(env, win('the wind was very cold. I rowed across the lake alone.')); run(env, 2);
  assert.deepEqual(joys(env).map(e => e.what), ['I rowed across the lake alone.'], 'only a longer piece of it');
  env.setBd([{ h: TODAY }, A.replace('alone.', 'alone, and Fig waved.')]); tell(env, win('I rowed across the lake alone, and Fig waved.')); run(env, 2);
  assert.deepEqual(joys(env).map(e => e.what), ['I rowed across the lake alone, and Fig waved.']);
});
test('a joy he made in the app follows its line when he changes that in the Doc, and nothing is made twice; not over a change he made in the app', () => {
  for (const his of [false, true]) {
    const env = world(), line = 'joy: the band played on the lawn · with Fig ' + st('2:20 PM'), at = T('23:20');
    const j = { id: 'joy_1', at, happenedAt: at, time: '14:20', what: 'the band played on the lawn', who: ['Fig'], source: 'app', device: 'Mac Safari x', bd: 'd_7' };
    const c = { id: 'd_7', at, happenedAt: at, day: '2026-11-29', tag: 'joy:', text: 'the band played on the lawn · with Fig', status: 'sent', dev: 'Mac', sentAt: at, sentDoc: { id: bdId(env) }, sentParas: [line] };
    const put = (t) => { env.setBd([{ h: TODAY }, t]); env.bd.named = [{ name: 'nw-app:d_7', r: env.bd.children[1] }]; };
    env.fsPut('practice_joy_2026_11', { month: '2026_11', entries: [j] }); caps(env, c); put(line); tell(env, item({ kind: 'joy', quote: 'the band played on the lawn', what: 'the band played on the lawn' })); run(env, 2);
    const all = () => env.fsVal('practice_joy_2026_11').entries.filter(e => !e.deleted);
    assert.equal(all().length, 1);
    if (his) { const v = env.fsVal('practice_joy_2026_11'); v.entries[0].edits = (v.entries[0].edits || []).concat([{ at: env.at(), from: { what: j.what } }]); v.entries[0].what = 'the brass band played'; env.fsPut('practice_joy_2026_11', v); }
    put(line.replace('the lawn', 'the big lawn')); tell(env, item({ kind: 'joy', quote: 'the band played on the big lawn', what: 'the band played on the big lawn' })); run(env, 2);
    assert.deepEqual(all().map(e => e.what), [his ? 'the brass band played' : 'the band played on the big lawn'], JSON.stringify(env.rows().slice(-3)));
  }
});
test('a label it put on a joy of his: the joy gets the words he changed in the Doc, once, whichever kind comes first', () => {
  for (const first of ['win', 'joy']) {
    const env = world(), was = 'I juggled the long set at the fair', now = 'I juggled the whole long set at the fair', at = T('23:20'), L1 = (t) => 'joy: ' + t + ' ' + st('2:20 PM');
    env.fsPut('practice_joy_2026_11', { month: '2026_11', entries: [{ id: 'joy_2', at, happenedAt: at, time: '14:20', what: was, source: 'app', device: 'Mac Safari x' }] });
    env.setBd([{ h: TODAY }, L1(was)]); tell(env, win(was)); run(env, 2);
    const all = () => env.fsVal('practice_joy_2026_11').entries.filter(e => !e.deleted);
    assert.equal(all().length, 1); assert.ok(all()[0].facets.includes('win') || all()[0].win, 'the label is on his entry');
    const two = [win(now), item({ kind: 'joy', quote: 'joy: ' + now, what: now })]; env.setBd([{ h: TODAY }, L1(now)]); tell(env, ...(first === 'win' ? two : two.reverse())); run(env, 2);
    assert.deepEqual(all().map(e => e.what), [now], first + ' ' + JSON.stringify(env.rows().slice(-3).map(r => [r.Kind, r.Quote, r.Went_To])));
  }
});
test('a line taken out of the Doc is asked about an hour later, not when it was only moved to another place', () => {
  const A = 'buy red string for the kite ' + st('9:10 AM'), B = 'post the long letter to Fig ' + st('9:15 AM'), env = world({ bd: [{ h: TODAY }] });
  tell(env, task('buy red string for the kite'), task('post the long letter to Fig')); env.setBd([{ h: TODAY }, A, B]); run(env);
  assert.deepEqual(names(env).slice(1).sort(), ['Buy red string for the kite', 'Post the long letter to Fig']);
  env.setBd([{ h: TODAY }]); run(env); assert.equal(brief(env).length, 0, 'he may be moving them');
  env.setBd([{ h: TODAY }, { h: OLD }, B]); run(env, 2);
  assert.deepEqual(brief(env).map(x => x.t), ['“buy red string for the kite” isn\'t in your Brain Dump of Sun, Nov 29 any more. Take the task off your list too?']);
  run(env, 2); assert.equal(brief(env).length, 1); assert.deepEqual(names(env).slice(1).sort(), ['Buy red string for the kite', 'Post the long letter to Fig']);
});
test('many lines gone at once is tidying up: nothing is asked', () => {
  const A = Array.from({ length: 10 }, (_, i) => 'polish spoon number ' + (i + 1) + ' ' + st('9:' + (10 + i) + ' AM')), env = world({ bd: [{ h: TODAY }] });
  tell(env, ...A.map(x => win(x.replace(/ \(from.*/, '')))); env.setBd([{ h: TODAY }, ...A]); run(env, 2);
  assert.equal(joys(env).length, 10); env.setBd([{ h: TODAY }]); run(env, 4);
  assert.equal(brief(env).length, 0); assert.equal(joys(env).length, 10);
});

// ── Three small things of the same day ──
test('a line that only leads up to a list, a reply that only says thanks, and the time stamp of a line are no words of a win', () => {
  const env = world(), S = JSON.stringify, is = (f, t) => inCtx(env, `${f}(${S(t)})`);
  for (const t of ['wins: so that I find them again, I:', 'these are the good ones:', 'wins: today, in no order:']) assert.equal(is('nwcHeadingOnly_', t), true, t);
  for (const t of ['I finished the kite:', 'I juggled', 'the best thing about today was the juggling', 'I made these:']) assert.equal(is('nwcHeadingOnly_', t), false, t);
  for (const t of ['thank you.', 'Thanks so much!', 'ty', 'aww thank you 🙏', 'I really appreciate it']) assert.equal(is('nwcOnlyThanks_', t), true, t);
  for (const t of ['thank you, I juggled for it', 'I did it', 'thanks to the fair I juggled', 'yes', '']) assert.equal(is('nwcOnlyThanks_', t), false, t);
  assert.equal(inCtx(env, `nwcOffTag_(${S('wins: I juggled at the fair ' + st('2:52 PM'))})`), 'I juggled at the fair');
  const lines = ['wins: so that I find them again, I: ' + st('9:10 AM'), 'wins: I juggled at the fair today ' + st('9:11 AM'), 'Re the quote "Mending that fence took patience": thank you. ' + st('9:12 AM')];
  env.setBd([{ h: TODAY }, ...lines]); tell(env, win('wins: so that I find them again, I:'), win(lines[1]), win(lines[2])); run(env, 2);
  assert.deepEqual(joys(env).map(e => e.what), ['I juggled at the fair today'], JSON.stringify(env.rows().map(r => [r.Quote, r.Went_To])));
});

// ── The words themselves ──
const N = (env, expr) => JSON.parse(inCtx(env, `JSON.stringify(${expr})`));
test('two versions of a text: sentences, a long run of words without full stops, done marks, and where a quote stands now', () => {
  const env = cEnv().setup(), S = JSON.stringify;
  const fresh = (now, was, marks) => N(env, `nweSplit_(${S(now)}, ${S(was)}, ${!!marks})`).filter(x => !x.old).map(x => x.text.trim());
  assert.deepEqual(fresh('A cat. Two dogs! And a bird', 'A cat. Two dogs!'), ['And a bird']);
  assert.deepEqual(fresh('a cat\nTWO DOGS', 'A cat.\ntwo dogs'), []);
  assert.deepEqual(fresh('buy milk - DONE\ncall Bo', 'buy milk\ncall Bo'), ['buy milk - DONE']); assert.deepEqual(fresh('buy milk\ncall Bo', 'buy milk - DONE\ncall Bo'), []);
  assert.deepEqual(fresh('buy milk - DONE\ncall Bo', 'buy milk\ncall Bo', true), []);
  assert.deepEqual(fresh('buy milk\nread it - DONE', 'buy milk', true), []);
  const words = Array.from({ length: 80 }, (_, i) => 'w' + i), was = words.join(' '), now = words.slice(0, 40).concat(['NEW', 'WORDS'], words.slice(40)).join(' ');
  assert.deepEqual(fresh(now, was), [words.slice(30, 40).concat(['NEW', 'WORDS'], words.slice(40, 50)).join(' ')]);
  const find = (q, t) => N(env, `nweFind_(${S(q)}, ${S(t)})`);
  assert.equal(find('buy red paint', 'please buy blue paint now').text, 'buy blue paint');
  assert.equal(find('ran 2 km', 'I walked 2 km. Then home').text, 'walked 2 km');
  assert.equal(find('ನೀರು ಕುಡಿ', 'ಈಗ ನೀರು ಕುಡಿ').score, 1);
  assert.ok(find('buy red paint', 'the moon is far away') === null);
  assert.equal(N(env, `nweBare_(${S("task: buy milk (from Nikhil's World, 9:10 AM) - DONE")})`), 'task buy milk');
});
test('the paragraphs of a note are worked out as the app writes them', () => {
  const env = cEnv().setup(), shape = (c) => N(env, `nweShape_(${JSON.stringify({ at: T('18:10', '05'), ...c })})`), s = st('9:10 AM');
  assert.deepEqual(shape({ tag: 'task:', text: 'a\n\n b - DONE' }), ['task: a', `task: b ${s} - DONE`]);
  assert.deepEqual(shape({ tag: 'wins:', text: 'a\nb', taskSplit: 'one' }), [`wins: a\u000bb ${s}`]);
  assert.deepEqual(shape({ tag: '', text: 'a\nb', words: 'Fig' }), [`a\u000bb (from Nikhil's World, 9:10 AM, words: Fig)`]);
  assert.deepEqual(shape({ tag: 'worry:', text: 'a - ADDRESSED' }), [`worry: a ${s} - ADDRESSED`]);
  assert.deepEqual(shape({ tag: 'note:', text: 'x'.repeat(1600) }), [`note: paste: 1 lines, 1,600 characters, starts '${'x'.repeat(60)}…' ${s}`]);
});
test('Undo after keep or take off restores the removed task, untouched app entry and original question. Later edits win', () => {
  for (const which of ['task','win','keep','edited']) {
    const env = world(), n = { id:'n1', at:T('23:20'), text:'buy red string. I juggled at the fair. call the lamp shop' };
    note(env,'notes_2026_11_29',n); tell(env,task('buy red string'),win('I juggled at the fair'),task('call the lamp shop')); run(env);
    note(env,'notes_2026_11_29',edit(env,n,'call the lamp shop')); tell(env); run(env);
    const id = brief(env).find(x=>(which==='win'?/fair/:/string/).test(x.t)).id;
    const old = of(env,'Buy red string').Bucket;
    tap(env,id,which==='keep'?'keep it':'take it off'); run(env);
    const doc = env.fsVal('brief_answers'), e = doc.entries[0];
    assert.equal(e.canRestore,true,JSON.stringify(e));
    if (which==='win') assert.equal(joys(env).length,0);
    if (which==='task') assert.equal(of(env,'Buy red string').Bucket,STALE);
    if (which==='edited') env.ledger()[of(env,'Buy red string').row-1][2] = 'changed by hand';
    doc.entries.push({id:'back',at:env.at(),item:id,answer:'undo',value:e.id}); env.fsPut('brief_answers',doc);
    run(env,2);
    assert.equal(env.fsVal('brief_answers').entries[1].result,which==='edited'?'a later change was kept':'undone',JSON.stringify(env.ctx.NWC.notes));
    assert.equal(of(env,'Buy red string').Bucket,which==='edited'?'changed by hand':old);
    assert.equal(joys(env).length,1);
    if (which!=='edited') assert.ok(brief(env).some(x=>x.id===id),which);
    assert.equal(env.fsVal('notes_2026_11_29').notes[0].text,'call the lamp shop');
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
