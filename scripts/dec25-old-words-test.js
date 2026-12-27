// Dec 25, 2026 build (NW Inbox): older Brain Dump days and older mail are read long after they were written. What he did, felt, won and feared in them is
// filed; a new task is not (35 lines that were over had become open tasks in one night), and a finished thing closes only a task that was there then. Also:
// an alert's words are no worry of his, an instruction to an AI is no prediction, a rule keeps the day he gave it, reference numbers stay out of the brief.
// Run: NODE_PATH=$(npm root -g) node scripts/dec25-old-words-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item, taskItem } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
const LIFE = '5. 🌱 PERSONAL / LIFE', WEEK = '2. 🔥 THIS WEEK', LOG = '7. 🎉 DONE LOG', STALE = '8. 📦 STALE';
// The fake day is Sun Nov 29, 2026, 1:30 PM in Anchorage.
const TODAY = 'Sunday, Nov 29, 2026', OLD = 'Tuesday, Nov 10, 2026', NOW = Date.parse('2026-11-29T22:30:00Z'), D = 86400000;
const st = (t) => `(from Nikhil's World, ${t})`;
const row = (o) => ({ Done: false, Bucket: LIFE, Domain: 'Personal · Home', Step_Num: 'Step 1', Hands_On_Mins: '5 mins', Comments: '', ...o });
const HEAD = ['Done', 'Auto_Status', 'Bucket', 'Domain', 'Parent_Task', 'Step_Num', 'Step_Action', 'First_Physical_Step', 'Hands_On_Mins', 'Waiting_Time', 'Deadline', 'Priority_Labels', 'Completed_At', 'Trello_Card_ID', 'Status_Flags', 'Recurrence_Or_Dependency', 'Comments', 'My_Notes'];
const ROWS = [
  row({ Parent_Task: 'Oil the garden gate', Step_Action: 'Oil the garden gate', Comments: '[Nov 5 09:10] it squeaks' }),
  row({ Parent_Task: 'Mend the kite', Step_Action: 'Mend the kite', Comments: 'From Gmail, Nov 20, 9:10 AM: "the kite is torn" (consolidator)' }),
  row({ Parent_Task: 'Wash the blue rug', Step_Action: 'Wash the blue rug' }),
  row({ Parent_Task: 'Fix the bird feeder', Step_Action: 'Fix the bird feeder', Trello_Card_ID: Math.floor(Date.parse('2026-10-20T12:00:00Z') / 1000).toString(16) + 'a1b2c3d4e5f60718' }),
  row({ Parent_Task: 'Paint the fence (Nov 21)', Step_Action: 'Paint the fence' }),
  ...['Find the yellow folder', 'Sign the forms', 'See the notary', 'Drop the envelope off', 'Ask which form is right'].map((s, i) => row({ Parent_Task: 'Papers for the boat licence: the next step', Step_Num: 'Step ' + (i + 1), Step_Action: s, Domain: 'Personal · Legal', Bucket: WEEK, Comments: i ? '' : '[Nov 2 17:31] where do I start' })),
  row({ Parent_Task: 'Mail the parcel', Step_Action: 'Mail the parcel', Done: true, Bucket: LOG, Completed_At: '2026-11-20 09:00', Comments: '[Nov 3 10:00] for Fig' }),
];
function world(o = {}) {
  const env = cEnv({ rows: o.rows || ROWS, head: HEAD, props: { CONSOLIDATE_SUGGESTIONS: 'true', CONSOLIDATE_FROM: '2026-10-01', ...(o.props || {}) } });
  env.bucketList = ['1. 🎯 TODAY SPARK (Max 3)', WEEK, LIFE, LOG, STALE];
  env.setup();
  return env;
}
// The pretend model gives one answer for a call, and lines of one day go in one call: every item whose quote is in the text it got.
const tell = (env, items) => { env.model.push({ re: /[\s\S]/, items: (p) => { const t = String(p); return items.filter(it => t.includes(it.quote)); } }); };
const L = (env) => env.ledgerObjs(), names = (env) => L(env).map(r => r.Parent_Task);
const of = (env, n) => L(env).find(r => r.Parent_Task === n);
const log = (env, re) => env.rows().find(r => re.test(r.Quote));
const done = (o) => item({ kind: 'done', confidence: 0.95, said: 'plain', done_by: 'me', match_tasks: [], ...o });
const joys = (env, id = 'practice_joy_2026_11') => (env.fsVal(id) || { entries: [] }).entries;
const caps = (env, id = 'dump_captures_2026_11') => (env.fsVal(id) || { entries: [] }).entries;
const correct = (env, re, to) => { const r = log(env, re), t = env.gs[env.logId()].tabs.Log; t[r._row - 1][t[0].indexOf('Correct_To')] = to; };

test('a line of weeks ago makes no new task; the same words of this week do; Correct_To still files the old one', () => {
  const env = world();
  env.setBd([{ h: TODAY }, 'buy lamp oil ' + st('9:10 AM'), { h: OLD }, 'pack the fishing rods ' + st('9:10 AM')]);
  tell(env, [taskItem({ title: 'Buy lamp oil', quote: 'buy lamp oil', steps: [{ action: 'Buy lamp oil' }] }), taskItem({ title: 'Pack the fishing rods', quote: 'pack the fishing rods', steps: [{ action: 'Pack the rods' }] })]);
  env.go(); env.go();
  assert.ok(names(env).includes('Buy lamp oil') && !names(env).includes('Pack the fishing rods'), names(env).join());
  const r = log(env, /fishing rods/);
  assert.equal(r.Status, 'ignored'); assert.match(r.Went_To, /^old words, so nothing new on his list.*from Nov 10, 2026.*Correct_To "task" files it/);
  correct(env, /fishing rods/, 'task'); env.go();
  assert.ok(names(env).includes('Pack the fishing rods'), 'he can still file it');
});
test('a date that is still ahead keeps it a task, and what he felt and won in an old line is filed', () => {
  const env = world();
  env.setBd([{ h: TODAY }, { h: OLD }, 'return the ladder by Dec 5 ' + st('9:10 AM'), 'ran up the hill without stopping, loved the view ' + st('9:20 AM')]);
  tell(env, [taskItem({ title: 'Return the ladder', quote: 'return the ladder by Dec 5', deadline: '2026-12-05', deadline_quote: 'by Dec 5', steps: [{ action: 'Carry it over' }] }),
    item({ kind: 'win', quote: 'ran up the hill without stopping', what: 'ran up the hill without stopping' }), item({ kind: 'joy', quote: 'loved the view', what: 'loved the view' })]);
  env.go(); env.go();
  assert.equal(of(env, 'Return the ladder').Deadline, '2026-12-05');
  assert.ok(joys(env).some(e => /ran up the hill/.test(e.what)) && joys(env).some(e => /loved the view/.test(e.what)));
});
test('an old "done" closes a task that was there when he said it, and leaves one that may be newer', () => {
  const env = world();
  const lines = { 'oiled the garden gate': 'Oil the garden gate', 'mended the kite': 'Mend the kite', 'washed the blue rug': 'Wash the blue rug', 'fixed the bird feeder': 'Fix the bird feeder', 'painted the fence': 'Paint the fence (Nov 21)' };
  env.setBd([{ h: TODAY }, { h: OLD }, ...Object.keys(lines).map((l, i) => l + ' ' + st('9:1' + i + ' AM'))]);
  tell(env, Object.entries(lines).map(([l, t]) => done({ quote: l, what: l, match_tasks: [t] })));
  env.go(); env.go();
  const d = (n) => String(of(env, n).Done).toUpperCase() === 'TRUE';
  assert.ok(d('Oil the garden gate'), 'its comment is from Nov 5'); assert.ok(d('Fix the bird feeder'), 'its Trello card is from Oct 20');
  assert.ok(!d('Mend the kite'), 'first heard of on Nov 20'); assert.ok(!d('Paint the fence (Nov 21)'), 'its name has Nov 21'); assert.ok(!d('Wash the blue rug'), 'nothing tells how old it is');
  assert.match(log(env, /mended the kite/).Went_To, /old words.*may be newer than these words, so it stays open/);
  assert.equal(of(env, 'Oil the garden gate').Completed_At.slice(0, 10), '2026-11-10');
});
test('something from long before he wrote it marks nothing; an important task with many steps needs its name', () => {
  const env = world();
  env.setBd([{ h: TODAY }, 'in March 2025 I sent the boat papers and paid for them ' + st('9:10 AM'), 'signed the forms at the desk ' + st('9:30 AM')]);
  tell(env, [done({ quote: 'in March 2025 I sent the boat papers and paid for them', what: 'Send the boat papers', match_tasks: ['Papers for the boat licence: the next step'] }),
    done({ quote: 'signed the forms at the desk', what: 'Sign the forms', match_tasks: ['Papers for the boat licence: the next step'] })]);
  env.go();
  const steps = () => L(env).filter(r => /^Papers for the boat/.test(r.Parent_Task)).map(r => String(r.Done).toUpperCase() === 'TRUE');
  assert.match(log(env, /March 2025/).Went_To, /done long before he said it/);
  assert.deepEqual(steps(), [false, true, false, false, false], 'only the step he named');
  const e2 = world();
  e2.setBd([{ h: TODAY }, 'handed the fee over at last ' + st('9:10 AM')]);
  tell(e2, [done({ quote: 'handed the fee over at last', what: 'Pay the fee', match_tasks: ['Papers for the boat licence: the next step'] })]);
  e2.go();
  assert.ok(L(e2).filter(r => /^Papers for the boat/.test(r.Parent_Task)).every(r => String(r.Done).toUpperCase() !== 'TRUE'), 'one sentence does not close five steps');
  const e3 = world();
  e3.setBd([{ h: TODAY }, 'finished all the papers for the boat licence ' + st('9:10 AM')]);
  tell(e3, [done({ quote: 'finished all the papers for the boat licence', what: 'Finish the boat licence papers', match_tasks: ['Papers for the boat licence: the next step'] })]);
  e3.go();
  assert.ok(L(e3).filter(r => /^Papers for the boat/.test(r.Parent_Task)).every(r => String(r.Done).toUpperCase() === 'TRUE'), 'his plain words for all of it do');
  assert.equal(inCtx(e3, `nwcLongAgo_('finally sent what I began in May 2025', new Date())`), false);
  assert.equal(inCtx(e3, `nwcLongAgo_('paid it two years ago', new Date())`), true);
  assert.equal(inCtx(e3, `nwcLongAgo_('paid it on Nov 20, 2026', new Date())`), false);
});
test('"I never sent it" of Nov 10 does not reopen what he finished on Nov 20; said today it does', () => {
  const env = world();
  env.setBd([{ h: TODAY }, { h: OLD }, 'I never mailed the parcel ' + st('9:10 AM')]);
  const no = (q) => item({ kind: 'task_update', confidence: 0.95, quote: q, reopen: true, match_tasks: ['Mail the parcel'] });
  tell(env, [no('I never mailed the parcel')]);
  env.go(); env.go();
  assert.equal(String(of(env, 'Mail the parcel').Done).toUpperCase(), 'TRUE'); assert.match(log(env, /never mailed/).Went_To, /finished after he said this/);
  const e2 = world();
  e2.setBd([{ h: TODAY }, 'I never mailed the parcel ' + st('9:10 AM')]);
  tell(e2, [no('I never mailed the parcel')]);
  e2.go();
  assert.notEqual(String(of(e2, 'Mail the parcel').Done).toUpperCase(), 'TRUE');
});
test('mail: a person\'s request he never answered counts for three weeks, an automatic one for a week, and a note of old mail stays in the log', () => {
  const env = world(); env.setBd([{ h: TODAY }]);
  const ask = (id, thing, days, from) => { env.addMail({ id, threadId: 't' + id, from, body: 'TEST could you lend me the ' + thing, internalDate: NOW - days * D }); env.say(new RegExp('lend me the ' + thing), [taskItem({ title: 'Lend me the ' + thing, quote: 'lend me the ' + thing, steps: [{ action: 'Find the ' + thing }] })]); };
  ask('a', 'tent', 15, 'Fig <fig@example.com>'); ask('b', 'canoe', 25, 'Fig <fig@example.com>'); ask('c', 'stove', 10, 'Lists <no-reply@lists.example.com>');
  env.addMail({ id: 'n', from: 'Fig <fig@example.com>', body: 'TEST the exam rule is on the board', internalDate: NOW - 22 * D }); env.say(/exam rule/, [item({ kind: 'note', quote: 'the exam rule is on the board', summary: 'The exam rule' })]);
  for (let i = 0; i < 4; i++) env.go();
  assert.ok(names(env).includes('Lend me the tent') && !names(env).includes('Lend me the canoe') && !names(env).includes('Lend me the stove'), names(env).join());
  assert.equal(log(env, /exam rule/).Status, 'ignored'); assert.ok(!env.bdText().some(t => /exam rule/i.test(t)), 'no line under today for a mail of weeks ago');
});
test('an alert that says "your account" is no worry of his; an instruction to an AI is no prediction; a real one still is', () => {
  const env = world();
  env.addMail({ id: 'al', from: 'Security <no-reply@accounts.example.com>', body: 'TEST someone might be using your account', internalDate: NOW - 3600000 });
  tell(env, [item({ kind: 'worry', quote: 'someone might be using your account', confidence: 0.95 }), item({ kind: 'prediction', quote: 'someone might be using your account', prediction: 'someone might be using your account', confidence: 0.95 })]);
  env.setBd([{ h: TODAY }, 'make sure the boxes aren\'t stacked too high ' + st('9:10 AM'), 'I think the lake will be closed ' + st('9:20 AM')]);
  env.model[0].items = ((f, more) => (p) => f(p).concat(more.filter(it => String(p).includes(it.quote))))(env.model[0].items, [item({ kind: 'prediction', quote: "make sure the boxes aren't stacked too high", prediction: "make sure the boxes aren't stacked too high", confidence: 0.95 }), item({ kind: 'prediction', quote: 'I think the lake will be closed', prediction: 'I think the lake will be closed', confidence: 0.95 })]);
  env.go();
  assert.equal(caps(env).filter(c => /worry:/.test(c.tag)).length, 0);
  env.rows().filter(r => /using your account/.test(r.Quote)).forEach(r => assert.match(r.Went_To, /automated mail: kept in this log only/));
  assert.match(log(env, /stacked too high/).Went_To, /an instruction, not a fear or an expectation/);
  assert.match(log(env, /lake will be closed/).Status, /filed/);
});
test('a worry inside a line of an earlier day: in the app, and no second line in the Doc; one of today keeps its own line', () => {
  const env = world();
  const old = 'Long day at the pier. I am scared the boat will leak. ' + st('9:10 AM');
  env.setBd([{ h: TODAY }, 'Busy. I am afraid the bus is late. ' + st('9:00 AM'), { h: OLD }, old]);
  tell(env, [item({ kind: 'worry', quote: 'I am scared the boat will leak', confidence: 0.95 }), item({ kind: 'worry', quote: 'I am afraid the bus is late', confidence: 0.95 })]);
  env.go(); env.go();
  const c = caps(env).find(x => /boat will leak/.test(x.text));
  assert.deepEqual([c.status, c.docPara, c.docBody, c.day, c.docKeep], ['sent', old, 'I am scared the boat will leak', '2026-11-10', undefined]);
  assert.equal(env.bdText().filter(t => /boat will leak/.test(t)).length, 1, env.bdText().join(' | '));
  assert.equal(env.bdText().filter(t => /bus is late/.test(t)).length, 2, 'a line of today gets its worry: line, as before');
});
test('a worry that was none of his is taken back: out of the app, and its line out of the Doc', () => {
  const env = world();
  env.setBd([{ h: TODAY }, 'Busy. I am afraid the bus is late. ' + st('9:00 AM')]);
  tell(env, [item({ kind: 'worry', quote: 'I am afraid the bus is late', confidence: 0.95 })]);
  env.go(); env.go();
  assert.ok(env.bdText().some(t => /^worry: I am afraid the bus is late/.test(t)));
  correct(env, /bus is late/, 'ignore'); env.go();
  assert.ok(caps(env).find(c => /bus is late/.test(c.text)).deleted && !env.bdText().some(t => /^worry: /.test(t)), env.bdText().join(' | '));
  assert.ok(env.bdText().some(t => /^Busy\. I am afraid/.test(t)), 'his own line stays');
  assert.match(log(env, /bus is late/).Went_To, /the worry was taken out of the app; its Brain Dump line was removed/);
});
test('mail he sent: a formal line is no fear, a real one is; the codes in mail text read as the signs they are', () => {
  const env = world(); env.setBd([{ h: TODAY }]);
  const send = (id, body) => env.addMail({ id, from: 'me@x.com', to: 'Fig <fig@example.com>', body, internalDate: NOW - 3600000, labels: ['SENT'] });
  send('f1', 'TEST Otherwise I&#39;ll have to take the canoe question to the harbour office.'); send('f2', 'TEST I&#39;m worried the canoe won&rsquo;t float &amp; the paddles will crack');
  tell(env, [item({ kind: 'prediction', quote: "Otherwise I'll have to take the canoe question to the harbour office", prediction: "I'll have to take the canoe question to the harbour office", confidence: 0.9 }),
    item({ kind: 'prediction', quote: "I'm worried the canoe won’t float & the paddles will crack", prediction: "the canoe won’t float & the paddles will crack", confidence: 0.9 })]);
  env.go();
  assert.match(log(env, /harbour office/).Went_To, /what he wrote to someone, not a fear or an expectation/);
  assert.equal(log(env, /won’t float & the paddles/).Status, 'filed', log(env, /won’t float/).Went_To);
  assert.equal(inCtx(env, "nwdEntities_('a &lt;b&gt; &#x27;c&#39; &nope; &quot;d&quot; 5 &euro;')"), 'a <b> \'c\' &nope; "d" 5 €');
});
test('Job 12: a numbered request spans chat paragraphs. A later personal list still counts', () => {
  const env = world();
  const bad = "The test filed Pat's words as my win";
  const instructions = Array.from({ length: 12 }, (_, i) => (i + 1) + '. Test the broken gate ' + i);
  env.setBd([{ h: TODAY }, 'Chat with Claude, garden', 'Nikhil: Test both sides.', '', ...instructions,
    bad, 'I need to design a test on ten recordings', 'Claude: I checked the gate.',
    'Nikhil: My plans are 1. I need to buy my lamp oil 2. I need to wash my coat', 'Claude: OK']);
  tell(env, [...instructions.map(quote => item({ kind: 'rule', quote, what: quote, confidence: 0.82 })),
    item({ kind: 'win', quote: bad, what: bad }), taskItem({ quote: 'I need to design a test on ten recordings', title: 'Design a test' }),
    taskItem({ quote: 'I need to buy my lamp oil', title: 'Buy lamp oil', steps: [{ action: 'Buy lamp oil' }] })]);
  env.go(); env.go();
  assert(names(env).includes('Buy lamp oil')); assert(!names(env).includes('Design a test'));
  assert(!log(env, /broken gate|Pat's words|ten recordings/i));
  assert(!env.gemCalls.some(c => /broken gate|Pat's words|ten recordings/i.test(JSON.stringify(c.body.contents))));
});
test('Job 12: the full paste gives only one lasting instruction in his own words, even across pieces', () => {
  const env = world();
  const pointer = "paste: 30 lines, 12,000 characters, starts 'Test both sides' " + st('1:18 PM');
  const first = 'From now on, give me the short answer first.', second = 'Always ask me before sharing a document.';
  env.setBd([{ h: TODAY }, pointer]);
  env.newDoc('Brain Dump Pastes Nov 2026', [{ text: TODAY, heading: 'HEADING1' }, 'paste ' + st('1:18 PM'),
    'Test both sides', '1. Fix the scanner.', '2. Never use this file again.', 'Example only. '.repeat(1700), first, second, '3. I need to design a test on ten recordings']);
  tell(env, [item({ kind: 'rule', confidence: 0.82, quote: first, what: 'invented rule' }),
    item({ kind: 'rule', confidence: 0.82, quote: second, what: 'different invented rule' }),
    item({ kind: 'rule', confidence: 0.82, quote: 'Never use this file again.', what: 'another invented rule' }),
    taskItem({ quote: 'I need to design a test on ten recordings', title: 'Design a test' }), item({ kind: 'win', quote: first, what: first })]);
  env.go(); env.go();
  const got = env.rows().filter(r => r.Kind === 'rule');
  assert.equal(got.length, 1, JSON.stringify(env.rows().map(r => [r.Kind, r.Quote, r.Went_To])));
  assert.equal(got[0].Quote, first + ' ' + second);
  assert.match(got[0].Went_To, /New rule\?/); assert.doesNotMatch(got[0].Went_To, /invented/);
  assert(!names(env).includes('Design a test')); assert(!env.rows().some(r => r.Kind === 'win'));
});
test('Job 12: an app chat keeps the next message, not examples or temporary instructions', () => {
  const env = world(), c = env.ctx;
  const b = c.nwaReady_({ chat: true, parts: [
    { by: 'me', text: 'Please review this list.\n1. Test the fixture.\n2. Check the scanner.\nI never finish anything.' },
    { by: 'ai', text: 'I checked.' }, { by: 'me', text: 'I finished my long walk today.' }] });
  assert.equal(c.nwaHisText_(b), 'I finished my long walk today.');
  for (const s of ['I paid for ChatGPT', '1. Buy soap 2. Pick up milk', 'I tested both sides of the door today.']) assert(!c.nwcAiJob_(s, true), s);
});
test('in a chat with an assistant: more ways to ask it something, a question about a line he quoted, and what he only asks about', () => {
  const env = world(), there = env.ctx.nwcAskedThere_, only = env.ctx.nwcOnlyAsks_, about = env.ctx.nwcAskedAbout_;
  for (const q of ['just gimme the whole list in one go', 'need you to look into the garden project and its notes', 'do you want to go on with it or is it best that the other chat does? decide what\'s best, overall', 'can you search the other chats and log what is missing? pretty important']) assert.equal(there(q), true, q);
  for (const q of ['I need to look into the garden project', 'pretty important', 'the lamp is important. call the shop']) assert.equal(there(q), false, q);
  for (const q of ['what is the note about?', 'so why did it stop, and who checks it?', 'thanks. what does the sheet say about it?']) assert.equal(only(q), true, q);
  for (const q of ['drop it', 'actually it works on the tablet, I checked. does that help?', 'move it to Friday', '']) assert.equal(only(q), false, q);
  const line = 'yes, and lmk if I need to book the hall or call them first. I need to find out when the shop opens';
  assert.equal(about(line, 'book the hall or call them first'), true); assert.equal(about(line, 'find out when the shop opens'), false); assert.equal(about('I need to figure out when the shop opens', 'the shop opens'), false);
});
test('in a chat with an assistant: what it is told to do with what is in front of it is no task; his own things stay', () => {
  const env = world(), there = env.ctx.nwcAskedThere_;
  for (const q of ['open each file in turn: the garden one, the kite one', 'cut it in two if you like', 'save this conversation about lamps to my folder', 'split them up', 'skip this please', 'keep that in', 'print this chat for me'])
    assert.equal(there(q), true, q);
  for (const q of ['crack the ice off the pond', 'open the gate for Mo at six', 'buy this lamp', 'send that form to the school', 'I need to open each file and sort it', 'save money for the boat', "I'll cut it in two tonight"])
    assert.equal(there(q), false, q);
});
test('what somebody else promises him is no task of his with their words as its name; what he promises is', () => {
  const env = world(), task = env.ctx.nwcSuggestedTask_;
  const u = (o) => ({ text: 'And I will be sending three sheets to you, fill them in tonight. I will bring the ladder back on Friday.', head: '', when: new Date(NOW), srcKey: 'drive', reviewOnly: true, speakerUncertain: true, saved: true, idBase: 'x', ...o });
  const it = (quote) => ({ kind: 'task', suggested: true, quote, title: '', attribution: 'uncertain', about: 'uncertain', speakerRole: '', confidence: 0.9, steps: [], match_tasks: [] });
  assert.equal(task(u(), it('And I will be sending three sheets to you, fill them in tonight.')), null);
  assert.match((task(u(), it('I will bring the ladder back on Friday.')) || {}).title || '', /^Bring the ladder back on Friday$/);
});
test('a line of weeks ago that may be a rule: he is not asked about it, and he can still add it; a plain rule from then counts, one of this week is asked about', () => {
  const env = world();
  env.setBd([{ h: TODAY }, 'show the short list first please ' + st('9:10 AM'), { h: OLD }, 'put the long list first please ' + st('9:10 AM')]);
  tell(env, [item({ kind: 'rule', confidence: 0.8, quote: 'show the short list first please', what: 'show the short list first' }), item({ kind: 'rule', confidence: 0.8, quote: 'put the long list first please', what: 'put the long list first' })]);
  env.go(); env.go();
  const now = log(env, /short list/), old = log(env, /long list/);
  assert.match(now.Went_To, /New rule\?/); assert.equal(now.Status, 'check');
  assert.equal(old.Status, 'ignored'); assert.match(old.Went_To, /^old words, so nothing new on his list.*perhaps a rule, from Nov 10, 2026; Correct_To "rule" adds it/);
});
test('an update from words older than the task goes nowhere; one from the time it was there is added; Correct_To still adds it', () => {
  const env = world();
  env.setBd([{ h: TODAY }, 'the kite needs a longer string ' + st('9:10 AM'), { h: OLD }, 'the gate needs the long oil can ' + st('9:10 AM'), 'to paint the fence I need a second coat ' + st('9:20 AM'), 'the blue rug needs cold water ' + st('9:30 AM')]);
  const up = (task, quote) => item({ kind: 'task_update', confidence: 0.9, quote, summary: quote, match_tasks: [task] });
  tell(env, [up('Mend the kite', 'the kite needs a longer string'), up('Oil the garden gate', 'the gate needs the long oil can'), up('Paint the fence (Nov 21)', 'to paint the fence I need a second coat'), up('Wash the blue rug', 'the blue rug needs cold water')]);
  env.go(); env.go();
  assert.match(of(env, 'Mend the kite').Comments, /longer string/, 'words of this week'); assert.match(of(env, 'Oil the garden gate').Comments, /long oil can/, 'the task was there since Nov 5');
  assert.doesNotMatch(of(env, 'Paint the fence (Nov 21)').Comments, /second coat/); assert.doesNotMatch(of(env, 'Wash the blue rug').Comments, /cold water/, 'nothing tells how old it is');
  assert.match(log(env, /second coat/).Went_To, /that task may be newer than these words.*there since 2026-11-21; words from Nov 10, 2026/); assert.match(log(env, /cold water/).Went_To, /may be newer/);
  correct(env, /cold water/, 'task_update'); env.go();
  assert.match(of(env, 'Wash the blue rug').Comments, /cold water/, 'he can still add it');
});
test('"finished with all the stuff for today" names nothing, so no row is added; "scared about Monday" is a worry and no prediction', () => {
  const env = world();
  env.setBd([{ h: TODAY }, 'finished with all the stuff for today ' + st('9:10 AM'), 'finished the bird house ' + st('9:20 AM'), 'the boat test is the big one, scared about Monday ' + st('9:30 AM'), "scared that i'll miss the ferry " + st('9:40 AM')]);
  tell(env, [done({ quote: 'finished with all the stuff for today', what: 'finish all the stuff for today', title: 'Finish all the stuff for today' }), done({ quote: 'finished the bird house', what: 'finish the bird house', title: 'Finish the bird house' }),
    ...['the boat test is the big one, scared about Monday', "scared that i'll miss the ferry"].flatMap(q => [item({ kind: 'worry', confidence: 0.9, quote: q, what: q }), item({ kind: 'prediction', confidence: 0.9, quote: q, prediction: q, what: q })])]);
  env.go(); env.go();
  assert.ok(names(env).includes('Finish the bird house') && !names(env).some(n => /all the stuff/i.test(n)), names(env).join());
  const rows = env.rows().filter(r => /scared/.test(r.Quote)).map(r => [r.Kind, /ferry/.test(r.Quote) ? 'ferry' : 'boat', r.Status].join());
  assert.ok(rows.includes('worry,boat,filed') && rows.includes('prediction,boat,ignored') && rows.includes('worry,ferry,filed') && rows.includes('prediction,ferry,filed'), rows.join(' '));
});
test('a recorded talk where nobody is told apart: feelings and what someone does right then stay in the log; a plan for later stays a suggestion', () => {
  const env = world(), why = env.ctx.nwcVoiceTalk_, line = 'I need to call Mo about the kite.', long = Array(8).fill('I will hold the lamp.').join('\n');
  const u = (o) => ({ srcKey: 'voice', own: false, reviewOnly: true, speakerUncertain: true, speaker: 'Speaker unsure', text: line, head: line, ...o }), t = (kind, quote, o) => why(u(o), { kind, quote });
  for (const k of ['joy', 'win', 'worry', 'prediction', 'challenge', 'went_wrong', 'note']) assert.match(t(k, 'I loved the soup'), /who said it is not known/, k);
  assert.equal(t('joy', 'I loved the soup', { speakerUncertain: false, speaker: 'Mo' }), '', 'a voice with a name is handled as before');
  assert.equal(t('joy', 'I loved the soup', { own: true }), '', 'his own words too');
  for (const q of ['I need to go pee.', "I'm going to drink water.", 'While you do that, I\'m going to change.', 'No, I have to lie down for a while.', 'I will search.', 'Hang on, I have to see how this looks.']) assert.match(t('task', q), /for that moment, not a task/, q);
  for (const q of ['I need to change the bulb', line, 'I have to eat better', 'I will look for the keys tomorrow']) assert.equal(t('task', q), '', q);
  assert.match(t('task', 'Should I call?'), /a question in a talk/); assert.match(t('event', 'Why should we not learn to sail?'), /a question in a talk/);
  assert.match(t('task', 'We should send a photo to my aunt', { head: long }), /a long talk where nobody is told apart/);
  assert.equal(t('task', 'We should send a photo to my aunt tomorrow', { head: long }), ''); assert.equal(t('task', 'remind me to send the photo', { head: long }), '');
  assert.equal(why({ srcKey: 'braindump', own: true }, { kind: 'task', quote: 'I need to go pee.' }), '', 'only recordings');
});
test('an event of a day that is over is no question for him; one with another day in its words goes on to the calendar rules', () => {
  const env = world(), over = (quote, days, more = {}) => env.ctx.nwcDayOver_({ srcKey: 'braindump', when: new Date(NOW - days * D), ...(more.u || {}) }, { quote, when: more.when || '' });
  for (const [q, days] of [['the check is today at 11', 2], ['choir at seven', 1], ['dinner tomorrow at 7 PM', 2]]) assert.equal(over(q, days), true, q);
  for (const [q, days] of [['the check is today at 11', 0], ['dinner tomorrow at 7 PM', 1], ['dinner on Friday at 7 PM', 3], ['the fair on Dec 5', 3], ['yoga every morning at 7', 3], ['see you in two weeks', 3]]) assert.equal(over(q, days), false, q);
  assert.equal(over('choir at seven', 2, { u: { srcKey: 'drive', undated: true } }), false, 'a file has no day of its own'); assert.equal(over('choir at seven', 2, { u: { srcKey: 'drive', undated: true, recap: true } }), true);
});
test('no two functions of the NW Inbox share a name (Apps Script runs every file as one, so the second would replace the first)', () => {
  const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '..', 'tools', 'inbox'), seen = {}, twice = [];
  fs.readdirSync(dir).filter(f => f.endsWith('.gs')).forEach(f => { for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^(?:function|var) (\w+)/gm)) { if (seen[m[1]]) twice.push(m[1] + ' in ' + seen[m[1]] + ' and ' + f); seen[m[1]] = f; } });
  assert.deepEqual(twice, []);
});
test('reference numbers stay out of the brief; years, courses and clock times stay', () => {
  const env = world(), clean = (t) => inCtx(env, `nwcHandoffClean_(${JSON.stringify(t)})`);
  assert.equal(clean('the application (ARN ABCD99X99Y99) from May'), 'the application (ARN (number in the Ledger)) from May');
  assert.equal(clean('Claim 2026-4471-B is open'), 'Claim (number in the Ledger) is open');
  assert.equal(clean('order number 55012345 came'), 'order number (number in the Ledger) came');
  assert.equal(clean('GEOG 111 exam, FY2026, 12:45 PM, in 2026, row 1081, order 2 pizzas'), 'GEOG 111 exam, FY2026, 12:45 PM, in 2026, row 1081, order 2 pizzas');
});
test('Mixed AI: the words of a person, the assistant’s restatement and an exact quote have different authorship', () => {
  const c = world().ctx;
  const first = "I can't get a wink of sleep since Monday.", second = "So you've had trouble sleeping since the start of the week.";
  const lines = c.nwdLines_(['For ChatGPT', 'I must design a new test.', 'User: ' + first, 'ChatGPT: ' + second,
    'Assistant: So you should call the clinic.', 'You said: you had a hard week.',
    'Claude: You said “I called the clinic after breakfast.”', 'You told me you liked the word “green”.',
    'Gemini: What I heard from you is that the line was busy.', 'In other words, you tried twice.',
    'AI: Did you send the form?', 'You: Yes.', 'Pat: I booked the visit.'].join('\n'));
  lines.forEach((l,i) => { l.h = ['h' + i]; });
  const original = JSON.stringify(lines), segs = c.nwdAiPersonal_(lines);
  assert.equal(JSON.stringify(lines), original);
  assert.deepEqual(Array.from(segs, g => [g.t, g.by, !!g.reported, !!g.quoted, g.h[0]]), [
    [first,'me',false,false,'h2'], [second,'ai',true,false,'h3'],
    ['You said: you had a hard week.','ai',true,false,'h5'],
    ['I called the clinic after breakfast.','me',false,true,'h6'],
    ['You told me you liked the word “green”.','ai',true,false,'h7'],
    ['What I heard from you is that the line was busy.','ai',true,false,'h8'],
    ['In other words, you tried twice.','ai',true,false,'h9'],
    ['Did you send the form?','ai',false,false,'h10'], ['Yes.','me',false,false,'h11']
  ]);
});
test('Mixed AI: a reply can restate his last turn without introducing it. Advice, guesses and unrelated replies stay out', () => {
  const c = world().ctx;
  const me = 'User: My wrist was sore after swimming.';
  const reports = reply => Array.from(c.nwdAiPersonal_(c.nwdLines_(me + '\nChatGPT: ' + reply)).filter(s => s.reported), s => s.t);
  const reflection = 'Swimming left your wrist aching.';
  assert.deepEqual(reports(reflection), [reflection]);
  for (const text of ['You should rest your wrist after swimming.', 'Maybe swimming hurt your wrist.',
    'Was your wrist sore after swimming?', 'Your shoulder is still aching.', 'I like swimming with a wrist band.'])
    assert.deepEqual(reports(text), []);
});
test('Mixed AI: separate tabs, private turns, examples, instructions and suggestions cannot give personal evidence', () => {
  const c = world().ctx, tab = (...lines) => [{tab:'page'}, ...c.nwdLines_(lines.join('\n'))];
  const found = c.nwdAiPersonal_([
    ...tab('User: The boat sailed at noon.'),
    ...tab('I have to call the marina.', 'AI: So you should visit.', 'You could have said “I booked the crossing.”'),
    ...tab('private:', 'User: I missed the bus.', 'AI: You mentioned the delay.'),
    ...tab('User: confidential: I lost my key.', 'AI: You told me you could not get in.'),
    ...tab('User: Test both sides.', '1. Read the file.', '2. Fix the scanner.', 'Assistant: Done.'),
    ...tab('User: Please create a test.', 'Claude: Are you safe?', 'User: No.'),
    ...tab('Examples below are made up.', 'Nikhil: I won the race.', 'AI: You said you won.'),
    ...tab('You said:', 'I took the train.', 'ChatGPT said:', 'So you went by rail.')
  ]);
  assert.deepEqual(Array.from(found, g => g.t), ['The boat sailed at noon.', 'I took the train.', 'So you went by rail.']);
  const summary = c.nwdAiPersonal_(c.nwdLines_('Written by Gemini\nYou mentioned the rain. You should get a coat.\nWhat I heard from you:\n- Your shoes got wet.\n- You should buy boots.'));
  assert.deepEqual(Array.from(summary, g => [g.t, g.by, g.reported]), [
    ['You mentioned the rain.', 'ai', true], ['- Your shoes got wet.', 'ai', true]
  ]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
