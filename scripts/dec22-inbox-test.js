// Dec 22, 2026 build (NW Inbox side): the first live runs spent about 190 s of their 270 s reading the December Brain Dump (most of it
// re-reading one Script Property 2,700 times), so new lines, mail and Drive files were never reached. This checks the fixes: Script
// Properties read once a run, paragraph text read in one call, a share of the run for each source step (and for the replay), a second
// pass that gives the time left back, and CONSOLIDATE_BD_WAIT_BEFORE, which leaves older Brain Dump lines unseen until it is cleared.
// Run: NODE_PATH=$(npm root -g) node scripts/dec22-inbox-test.js
// Every Google service is mocked (scripts/consolidate-test.js and scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item } = require('./consolidate-test');
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', e.message.split('\n').slice(0, 6).join(' | ')); failed++; }
}
const DAY = 'Sunday, Nov 29, 2026', DAY_BEFORE = 'Saturday, Nov 28, 2026';
// Counts every single-property read and every bulk read the scripts make.
function countReads(env) {
  const real = env.ctx.PropertiesService.getScriptProperties, n = { one: 0, all: 0 };
  env.ctx.PropertiesService.getScriptProperties = () => {
    const s = real();
    return Object.assign({}, s, { getProperty: (k) => { n.one++; return s.getProperty(k); }, getProperties: () => { n.all++; return s.getProperties(); } });
  };
  return n;
}
const inCtx = (env, src) => vm.runInContext(src, env.ctx);

test('a run reads the Script Properties in one call, sees its own writes, and lets go of them at the end', () => {
  const env = cEnv().setup();
  env.setBd([{ h: DAY }, "TEST finished the shelf for the hallway today (from Nikhil's World, 9:00 AM)"]);
  env.say(/finished the shelf/, [item({ kind: 'win', confidence: 0.9, quote: 'finished the shelf for the hallway today', what: 'finished the shelf for the hallway today' })]);
  const n = countReads(env);
  env.go();
  assert.equal(n.one, 0, 'no property is read one at a time during the run (each read took about 50 ms in the live script)');
  assert.ok(n.all >= 1, 'the store is read at once');
  assert.ok(env.gemCalls.length >= 1, 'the line reached the model');
  assert.ok(Number(env.props.CONSOLIDATE_RAN_MS) > 0 && !env.props.CONSOLIDATE_USED, 'when it ran was written to the store (a run by hand takes nothing from the day\'s time)');
  assert.equal(inCtx(env, 'NWI_HELD_PROPS'), null, 'nothing is held after the run');
  env.props.CONSOLIDATE_REPLAY_BATCH = '7';
  assert.equal(inCtx(env, "nwcCfg_('CONSOLIDATE_REPLAY_BATCH')"), '7', 'outside a run, a change made in the store is read at once');
});

test('while held: writes, deletes and pieces read back at once; a change from outside waits for the next hold', () => {
  const env = cEnv().setup();
  inCtx(env, `nwiPropsHold_(true);
    nwiSet_('TEST_ONE', 'a'); nwiSetText_('TEST_LONG', new Array(3000).join('long text ')); nwiPropDrop_('CONSOLIDATE_ENABLED');`);
  assert.equal(inCtx(env, "nwiProp_('TEST_ONE')"), 'a');
  assert.equal(inCtx(env, "nwiGetText_('TEST_LONG').length"), 2999 * 10, 'a value in pieces reads back whole');
  assert.equal(inCtx(env, "nwiProp_('CONSOLIDATE_ENABLED')"), null, 'a delete is seen at once');
  assert.equal(env.props.TEST_ONE, 'a', 'every write reached the store');
  assert.ok(!('CONSOLIDATE_ENABLED' in env.props), 'the delete reached the store');
  env.props.TEST_OUTSIDE = 'later';
  assert.equal(inCtx(env, "nwiProp_('TEST_OUTSIDE')"), null, 'held: a value written by another run is not read yet');
  inCtx(env, "nwiSetText_('TEST_LONG', '')");
  assert.equal(inCtx(env, "nwiGetText_('TEST_LONG')"), '', 'pieces removed while held read as removed');
  assert.ok(!Object.keys(env.props).some(k => /^TEST_LONG_/.test(k)), 'and are gone from the store');
  inCtx(env, 'nwiPropsHold_(false)');
  assert.equal(inCtx(env, "nwiProp_('TEST_OUTSIDE')"), 'later', 'after the hold, the store is read again');
});

test('a run that fails part way still lets go of the held properties', () => {
  const env = cEnv().setup();
  env.ctx.nwcLoadRules_ = () => { throw new Error('TEST broken on purpose'); };
  env.go();
  assert.equal(inCtx(env, 'NWI_HELD_PROPS'), null);
  assert.equal(inCtx(env, 'NWC_STEP_DEADLINE'), 0, 'no share is left behind either');
});

test('paragraph text comes from one read of the body; a body that does not line up is read one paragraph at a time, with the same result', () => {
  const env = cEnv().setup();
  const lines = [{ h: DAY }];
  for (let i = 0; i < 300; i++) lines.push('TEST line number ' + i + ' about the garden');
  env.setBd(lines);
  let perPara = 0;
  const open = env.ctx.DocumentApp.openById;
  env.ctx.DocumentApp.openById = (id) => {
    const d = open(id), body = d.getBody();
    const wrap = (p) => Object.assign({}, p, { getText: () => { perPara++; return p.getText(); } });
    return Object.assign({}, d, { getBody: () => Object.assign({}, body, { getParagraphs: () => body.getParagraphs().map(wrap) }) });
  };
  inCtx(env, `NWC = nwcFresh_(); var __a = nwcParaTexts_(DocumentApp.openById('${env.bd.id}'), DocumentApp.openById('${env.bd.id}').getBody().getParagraphs());`);
  assert.equal(inCtx(env, '__a.length'), 301);
  assert.equal(inCtx(env, '__a[300]'), 'TEST line number 299 about the garden');
  assert.ok(perPara <= 18, 'at most a sample is read one by one (' + perPara + ')');
  env.bd.children[5].text = 'TEST a paragraph\nwith a newline inside (a table would do the same)';
  perPara = 0;
  inCtx(env, `var __b = nwcParaTexts_(DocumentApp.openById('${env.bd.id}'), DocumentApp.openById('${env.bd.id}').getBody().getParagraphs());`);
  assert.equal(perPara > 300, true, 'every paragraph is read on its own');
  assert.equal(inCtx(env, '__b[5]'), 'TEST a paragraph\nwith a newline inside (a table would do the same)');
  assert.equal(inCtx(env, '__b.length'), 301);
});

test('an unfinished Brain Dump yields to the other incoming sources and gets their unused time before any backlog', () => {
  const env = cEnv().setup();
  const calls = [];
  env.ctx.__advance = (ms) => env.advance(ms);
  env.ctx.__note = (x) => calls.push(x);
  inCtx(env, `nwcRunBrainDump_ = function () { __note({ step: 'bd', start: Date.now(), deadline: NWC_DEADLINE });
      while (!nwcOut_()) __advance(5000); __note({ step: 'bd-end', at: Date.now() }); };
    nwcRunGmail_ = function () { __note({ step: 'gmail', at: Date.now() }); __advance(10000); };
    nwdRun_ = function () { __note({ step: 'drive', at: Date.now() }); };
    nwcRunGmailOld_ = function () { __note({ step: 'old mail', at: Date.now() }); __advance(5000); };
    nwcFillPredictions_ = function () { __note({ step: 'review', at: Date.now() }); };`);
  env.go();
  const bd = calls.filter(c => c.step === 'bd'), ends = calls.filter(c => c.step === 'bd-end');
  assert.equal(bd.length, 2, 'first its share, then all remaining source time');
  const deadline = bd[0].deadline;
  assert.ok(ends[0].at < deadline - 60000, 'its first share ended well before the run\'s limit');
  const gm = calls.find(c => c.step === 'gmail'), dr = calls.find(c => c.step === 'drive');
  assert.ok(gm && dr && calls.indexOf(dr) < calls.indexOf(bd[1]), 'Gmail and Drive ran');
  assert.ok(gm.at > ends[0].at && gm.at < bd[1].start, 'Gmail ran between the two passes');
  const om = calls.find(c => c.step === 'old mail');
  assert.equal(om, undefined, 'no time is taken for older mail while new lines wait');
  assert.ok(ends[1].at >= deadline, 'the last pass used the rest of the run');
  inCtx(env, 'nwcRunBrainDump_ = function () {};');
  env.go();
  assert.ok(calls.some(c => c.step === 'review') && calls.some(c => c.step === 'old mail'), 'both review and old mail resume');
  assert.ok(env.logRows().some(r => r[1] === 'consolidator' && /stopped at the time limit/.test(r[5])), 'the run says it stopped at the time limit');
  assert.equal(inCtx(env, 'NWC_STEP_DEADLINE'), 0);
});

test('the replay of older dry-run rows uses at most half of the run', () => {
  const env = cEnv().setup();
  const seen = [];
  env.ctx.__advance = (ms) => env.advance(ms);
  env.ctx.__note = (x) => seen.push(x);
  inCtx(env, `nwcReplay_ = function () { var start = Date.now(); while (!nwcOut_()) __advance(5000); __note({ used: Date.now() - start, deadline: NWC_DEADLINE, start: start }); };
    nwcRunGmail_ = function () { __note({ gmail: Date.now() }); };`);
  env.go();
  const r = seen.find(x => x.used !== undefined), g = seen.find(x => x.gmail);
  assert.ok(r.used <= (r.deadline - r.start) / 2 + 5000, 'the replay stopped at half of the time left (' + r.used + ' ms)');
  assert.ok(g, 'the steps after it ran');
});

test('CONSOLIDATE_BD_WAIT_BEFORE: older lines wait unseen and are read once it is cleared', () => {
  const env = cEnv().setup();
  env.setBd([{ h: DAY }, "TEST watered the new basil plants this morning (from Nikhil's World, 9:00 AM)",
    { h: DAY_BEFORE }, "TEST fixed the squeaky door hinge in the hall (from Nikhil's World, 8:00 AM)"]);
  env.say(/basil plants/, [item({ kind: 'win', confidence: 0.9, quote: 'watered the new basil plants this morning', what: 'watered the new basil plants this morning' })]);
  env.say(/squeaky door/, [item({ kind: 'win', confidence: 0.9, quote: 'fixed the squeaky door hinge in the hall', what: 'fixed the squeaky door hinge in the hall' })]);
  env.props.CONSOLIDATE_BD_WAIT_BEFORE = '2026-11-29';
  env.go();
  const sent = () => env.gemCalls.map(c => JSON.stringify(c)).join('\n');
  assert.ok(/basil plants/.test(sent()), 'the line of the day it names is read');
  assert.ok(!/squeaky door/.test(sent()), 'the older line waits');
  assert.ok(env.logRows().some(r => r[1] === 'consolidator' && /1 line\(s\) from before 2026-11-29 wait/.test(r[5])), 'the run log says a line waits');
  const n = env.gemCalls.length;
  env.go();
  assert.ok(!/squeaky door/.test(sent()), 'it still waits on the next run');
  delete env.props.CONSOLIDATE_BD_WAIT_BEFORE;
  env.go();
  assert.ok(/squeaky door/.test(sent()), 'cleared: the older line is read');
  assert.ok(env.gemCalls.length > n, 'with a model call of its own');
  env.go();
  assert.equal(env.gemCalls.filter(c => /squeaky door/.test(JSON.stringify(c))).length, 1, 'and only once');
});


// ── Replies to a quoted line, and requests to an AI ──
const { LROWS, LEDGER_ID } = require('./consolidate-test');
const GIFT = [
  { Done: false, Bucket: '2. 🔥 THIS WEEK', Domain: 'Home', Parent_Task: 'TEST Get the birthday gift', Step_Num: 'Step 1', Step_Action: 'In the shop app, add the memory card and a gift bag', Priority_Labels: 'High', AI_Queue: '' },
  { Done: false, Bucket: '2. 🔥 THIS WEEK', Domain: 'Home', Parent_Task: 'TEST Get the birthday gift', Step_Num: 'Step 2', Step_Action: 'Pick up the order in town', Priority_Labels: 'High', AI_Queue: '' },
  { Done: false, Bucket: '2. 🔥 THIS WEEK', Domain: 'Travel', Parent_Task: 'TEST Plan the coast trip', Step_Num: 'Step 1', Step_Action: 'Pick the dates', Priority_Labels: 'Medium', AI_Queue: '✨Gemini' },
];
const withGift = () => cEnv({ rows: LROWS.concat(GIFT) }).setup();
const promptOf = (env, re) => { const c = env.gemCalls.find(x => re.test(JSON.stringify(x.body))); return c ? c.body.contents[0].parts.map(p => p.text || '').join('\n') : ''; };
const logRow = (env, re) => env.rows().find(r => re.test(r.Quote) || re.test(r.Went_To));

test('a reply to a quoted step marks that step done, and the log keeps the words it answered', () => {
  const env = withGift();
  const line = 'Re the quote "10 min: in the shop app, add the memory card and a gift bag, then check out.": done';
  env.setBd([{ h: DAY }, line + " (from Nikhil's World, 9:00 AM)"]);
  env.say(/memory card/, [item({ kind: 'done', confidence: 0.92, quote: 'in the shop app, add the memory card and a gift bag', match_tasks: ['TEST Get the birthday gift'], step_hint: '' })]);
  env.go();
  const rows = env.ledgerObjs().filter(r => r.Parent_Task === 'TEST Get the birthday gift');
  assert.equal(String(rows[0].Done).toUpperCase(), 'TRUE', 'the step it quoted is done');
  assert.notEqual(String(rows[1].Done).toUpperCase(), 'TRUE', 'the other step is not');
  assert.ok(/Re the quote/.test(rows[0].Comments), 'the comment holds the whole reply line: ' + rows[0].Comments);
  const r = logRow(env, /memory card/);
  assert.ok(r && r.Status === 'filed' && /re: "10 min: in the shop app/.test(r.Went_To), 'the log names what it answered: ' + (r && r.Went_To));
  const p = promptOf(env, /memory card/);
  assert.ok(/Replies to quoted lines in the content/.test(p) && /In the shop app, add the memory card and a gift bag/.test(p.split('Replies to quoted lines')[1]), 'the prompt lists the Ledger row its quoted words name');
});

test('words of the quoted line alone are never filed as his', () => {
  const env = withGift();
  env.setBd([{ h: DAY }, 'Re the quote "Lab 6, Q1 beach drawing (about 10 min): side view like Figure 1.": i need exactly the reference' + " (from Nikhil's World, 9:00 AM)"]);
  env.say(/beach drawing/, [item({ kind: 'task', confidence: 0.9, quote: 'Lab 6, Q1 beach drawing (about 10 min): side view like Figure 1', title: 'Lab 6 beach drawing', steps: [{ action: 'Draw the beach' }] }),
    item({ kind: 'win', confidence: 0.9, quote: 'side view like Figure 1', what: 'side view like Figure 1' })]);
  env.go();
  assert.ok(!env.ledgerObjs().some(r => /beach drawing/i.test(r.Parent_Task)), 'no task from Claude\'s words');
  assert.equal(env.firestoreWrites(), 0, 'no win from them either');
  assert.ok(env.rows().filter(r => /not his words/.test(r.Went_To)).length === 2, 'both are in the log as not his words');
});

test('a win from his reply carries the words it answered into the app entry', () => {
  const env = withGift();
  env.setBd([{ h: DAY }, 'Re the quote "Before 3 PM step outside for ten minutes.": already done, walked to the mailbox and back' + " (from Nikhil's World, 9:00 AM)"]);
  env.say(/mailbox/, [item({ kind: 'win', confidence: 0.9, quote: 'already done, walked to the mailbox and back', what: 'walked to the mailbox and back' })]);
  env.go();
  const e = env.fsVal('practice_joy_2026_11').entries.find(x => /mailbox/.test(x.what));
  assert.ok(e, 'the win is in the app');
  assert.equal(e.what, 'already done, walked to the mailbox and back — re: "Before 3 PM step outside for ten minutes."');
  assert.equal(e.consolidator.replyTo, 'Before 3 PM step outside for ten minutes.');
});

test('a reply of a word or two is read with its line, and two replies in one paragraph each keep their own quoted words', () => {
  const env = withGift();
  const para = 'Re the quote "Pick up the order in town after lunch.": done. Re the quote "Is the memory card going in the gift bag?": yes, it goes in the bag';
  env.setBd([{ h: DAY }, para + " (from Nikhil's World, 9:00 AM)"]);
  env.say(/Pick up the order/, [item({ kind: 'done', confidence: 0.9, quote: 'Re the quote "Pick up the order in town after lunch.": done', match_tasks: ['TEST Get the birthday gift'], step_hint: 'Pick up the order in town' }),
    item({ kind: 'task_update', confidence: 0.9, quote: 'yes, it goes in the bag', match_tasks: ['TEST Get the birthday gift'], summary: 'the card goes in the bag', step_hint: 'In the shop app, add the memory card and a gift bag' })]);
  env.go();
  const rows = env.ledgerObjs().filter(r => r.Parent_Task === 'TEST Get the birthday gift');
  assert.equal(String(rows[1].Done).toUpperCase(), 'TRUE', 'the short reply marked its step done');
  assert.ok(/yes, it goes in the bag/.test(rows[0].Comments) && /re: "Is the memory card going in the gift bag\?"/.test(rows[0].Comments), 'the update keeps its own quoted words: ' + rows[0].Comments);
});

test('a request to an AI becomes a step for that AI under the task it serves, with his spelling of the AI', () => {
  const env = withGift();
  env.setBd([{ h: DAY }, "task: Gemini, find three hostels near the coast station for the trip (from Nikhil's World, 9:00 AM)"]);
  env.say(/hostels/, [item({ kind: 'task', confidence: 0.9, quote: 'Gemini, find three hostels near the coast station', match_tasks: ['TEST Plan the coast trip'], title: 'Find hostels', steps: [{ action: 'Find three hostels near the coast station' }], ai: 'Gemini', domain: 'Travel', priority: 'Medium' })]);
  env.go();
  const rows = env.ledgerObjs().filter(r => r.Parent_Task === 'TEST Plan the coast trip');
  assert.equal(rows.length, 2, 'one step added to the task that is there, no new task');
  assert.deepEqual([rows[1].Step_Num, rows[1].Step_Action, rows[1].AI_Queue, rows[1].Domain, rows[1].Bucket], ['Step 2', 'Find three hostels near the coast station', '✨Gemini', 'Travel', '2. 🔥 THIS WEEK']);
  assert.ok(/Gemini, find three hostels/.test(rows[1].Comments), 'the step carries where it came from');
  assert.ok(!env.ledgerObjs().some(r => r.Parent_Task === 'Find hostels'));
  const writes = env.ledgerWrites().filter(w => w.col === 'AI_Queue');
  assert.equal(writes.length, 1, 'AI_Queue written once, on the new row');
  env.go();
  assert.equal(env.ledgerObjs().filter(r => r.Parent_Task === 'TEST Plan the coast trip').length, 2, 'a second run adds nothing');
});

test('a request to an AI with no open task is a new task for that AI; without "ai" nothing goes in AI_Queue', () => {
  const env = withGift();
  env.setBd([{ h: DAY }, "Claude, write the packing list for the ski weekend (from Nikhil's World, 9:00 AM)", "buy new ski wax before the weekend (from Nikhil's World, 9:05 AM)"]);
  env.say(/packing list/, [item({ kind: 'task', confidence: 0.9, quote: 'Claude, write the packing list for the ski weekend', title: 'Ski weekend packing list', steps: [{ action: 'Write the packing list for the ski weekend' }], ai: 'Claude' }),
    item({ kind: 'task', confidence: 0.9, quote: 'buy new ski wax before the weekend', title: 'Buy ski wax', steps: [{ action: 'Buy new ski wax' }] })]);
  env.go();
  const ai = env.ledgerObjs().find(r => r.Parent_Task === 'Ski weekend packing list'), wax = env.ledgerObjs().find(r => r.Parent_Task === 'Buy ski wax');
  assert.ok(ai && ai.AI_Queue === '🤖Claude' && ai.Step_Num === 'Step 1', 'new task for Claude: ' + JSON.stringify(ai));
  assert.ok(wax && !wax.AI_Queue, 'his own task has no AI_Queue');
});


function requestRows({ quote, ai, steps = ['Compare the river maps'], values = [], formula = false, target = GIFT[2].Parent_Task, incoming = false, dry = false }) {
  const seed = values.map((v, i) => ({ ...GIFT[2], Parent_Task: 'Existing request ' + i, AI_Queue: v }));
  const env = cEnv({ rows: GIFT.concat(seed), dry, props: { CONSOLIDATE_SUGGESTIONS: 'true' } }).setup();
  if (formula) env.ledger()[1][env.ledger()[0].indexOf('AI_Queue')] = { f:'=INDEX(X:X,1)', v:'Tomo' };
  if (incoming) env.addMail({ body: quote });
  else env.setBd([{ h:DAY }, 'task: ' + quote + " (from Nikhil's World, 9:00 AM)"]);
  env.say(/river maps/i, [item({ kind:'task', quote, title:'Compare the river maps', ai, match_tasks:target ? [target] : [], steps:steps.map(action => ({ action })) })]);
  env.go(); env.go();
  return env;
}
test('the request keeps the queue’s most used spelling, including Human, on only the new step', () => {
  for (const [ai, quote, spelling] of [
    ['ChatGPT', 'ChatGPT, compare the river maps', '🧠 Chat GPT'],
    ['Tomo', 'Tomo, can you compare the river maps?', '🛒 TOMO'],
    ['Me', 'Human, compare the river maps', '👤 Human'],
    ['Human', 'Me, compare the river maps', 'Human'],
    ['Both', 'Claude and Gemini, compare the river maps', '🤖 Both']
  ]) {
    const env = requestRows({ quote, ai, values:[spelling, ai.toLowerCase(), spelling] });
    const rows = env.ledgerObjs().filter(r => r.Parent_Task === GIFT[2].Parent_Task);
    assert.deepEqual(rows.map(r => r.AI_Queue), ['✨Gemini', spelling], quote + ' ' + JSON.stringify(env.rows().map(r => r.Went_To)));
    assert.equal(env.ledgerWrites().filter(w => w.col === 'AI_Queue').length, 1);
    assert.ok(rows[1].Comments.includes(quote), 'the new row keeps the source');
    assert.match(logRow(env, /river maps/).Went_To, /step added/);
  }
});
test('new request rows get defaults, while named work and personal acts are restricted per step', () => {
  const env = requestRows({ quote:'Ask ChatGPT to compare the river maps and pay the permit fee', ai:'ChatGPT', target:'', steps:['Compare the river maps', 'Pay the permit fee'] });
  const rows = env.ledgerObjs().filter(r => r.Parent_Task === 'Compare the river maps');
  assert.deepEqual(rows.map(r => r.AI_Queue), ['ChatGPT', 'Me']);
  const schema = inCtx(env, 'NWC_ITEM_PROPS.ai.enum');
  for (const name of ['ChatGPT','Tomo','Me','Claude','Gemini','Both']) assert.ok(schema.includes(name));
  const work = requestRows({ quote:'Tomo, compare the river maps for teacher Pat and call Pat', ai:'Tomo', steps:['Compare the river maps', 'Call Pat'] });
  assert.deepEqual(work.ledgerObjs().slice(GIFT.length).map(r => r.AI_Queue), ['🤖Claude', 'Me']);
  const shop = requestRows({ quote:'Tomo, compare the river maps', ai:'Tomo' });
  assert.equal(shop.ledgerObjs().at(-1).AI_Queue, 'Tomo');
});
test('replay adds a requested step once to the same open task, never to a replacement row', () => {
  for (const change of ['unchanged','replaced','done','added','during']) {
    const env = requestRows({ quote:'Tomo, compare the river maps', ai:'Tomo', dry:true });
    assert.equal(logRow(env, /river maps/).Status, 'dry-run');
    assert.equal(env.ledgerObjs().length, GIFT.length);
    const sheet = env.ledger(), col = name => sheet[0].indexOf(name);
    if (change === 'replaced') sheet[3][col('Step_Action')] = 'Now plan a different trip';
    if (change === 'done') sheet[3][col('Done')] = true;
    if (change === 'during') {
      let reads = 0;
      env.sheetBreak = c => {
        if (/values:batchGet\?ranges=Ledger&ranges=Rules/.test(c.url) && ++reads === 2) sheet[3][col('Domain')] = 'Work';
      };
    }
    if (change === 'added') {
      const added = sheet[3].slice();
      added[col('Step_Num')] = 'Step 2';
      added[col('Step_Action')] = 'Compare the river maps';
      sheet.push(added);
    }
    env.props.CONSOLIDATE_DRY_RUN = 'false';
    env.go(); env.go();
    const rows = env.ledgerObjs();
    assert.equal(rows.length, GIFT.length + Number(['added','unchanged'].includes(change)), change);
    assert.equal(rows[2].AI_Queue, '✨Gemini');
    assert.equal(env.ledgerWrites().filter(w => w.col === 'AI_Queue').length, Number(change === 'unchanged'));
    if (change === 'unchanged') assert.equal(rows[3].AI_Queue, 'Tomo');
  }
});
test('a mention, invented or incoming assignment, ambiguous owner or formula cannot write AI_Queue', () => {
  for (const o of [
    { quote:'Compare the river maps I found using Tomo', ai:'Tomo' },
    { quote:'Compare the river maps for me', ai:'Me' },
    { quote:'Do not ask Tomo to compare the river maps', ai:'Tomo' },
    { quote:'Ask Tomo to compare the river maps', ai:'ChatGPT' },
    { quote:'Ask Tomo to compare the river maps', ai:'Tomo', incoming:true },
    { quote:'Tomo, compare the river maps', ai:'Tomo and Claude' },
    { quote:'Tomo, compare the river maps', ai:'Tomo', formula:true }
  ]) {
    const env = requestRows(o);
    assert.ok(!env.ledgerWrites().some(w => w.col === 'AI_Queue'), JSON.stringify(o));
  }
  const env = withGift();
  for (const name of ['', 'Tomorrow', 'Home', 'Humanity', 'Me or Both', 'ChatGPT & Claude', 'constructor', '=Tomo'])
    assert.equal(inCtx(env, 'nwcAiName_(' + JSON.stringify(name) + ')'), '');
  env.run("(function () { NWC = nwcFresh_(); var L = nwcReadLedger_(); nwcSetCells_(L,[{ col:'AI_Queue', row:2, value:'Tomo', __ai:true }]); nwcAppendRows_(L,[{ Parent_Task:'No request', AI_Queue:'ChatGPT' },{ Parent_Task:'Unknown name', AI_Queue:'Claude and Tomo', __ai:true }]); })");
  assert.ok(!env.ledgerWrites().some(w => w.col === 'AI_Queue'));
});

test('a typed line that reads as an answer pasted from an assistant waits as a check row; his own chat turn with "you" is his', () => {
  const env = withGift();
  env.setBd([{ h: DAY }, "TEST Your sleep is the problem, but your body is fine: your heart rate is right at your average (from Nikhil's World, 9:00 AM)",
    "10:00 AM Nikhil: thank you, you were right, I slept better and felt great after the walk"]);
  const both = [item({ kind: 'win', confidence: 0.9, quote: 'your body is fine: your heart rate is right at your average', what: 'body is fine' }),
    item({ kind: 'win', confidence: 0.9, quote: 'I slept better and felt great after the walk', what: 'slept better and felt great after the walk' })];
  env.say(/[\s\S]/, (user) => both.filter(i => (user.split('<<<CONTENT')[1] || user).includes(i.quote)));
  env.go();
  const joys = (env.fsVal('practice_joy_2026_11') || { entries: [] }).entries;
  assert.ok(!joys.some(e => /heart rate/.test(e.what)), 'the pasted answer is not filed as his');
  const r = env.rows().find(x => /heart rate/.test(x.Quote));
  assert.ok(r && r.Status === 'check' && /someone talking to you/.test(r.Went_To), 'it waits in the check list: ' + (r && r.Went_To));
  assert.ok(joys.some(e => /slept better/.test(e.what)), 'his own turn is filed');
});


test('a pasted chat headed "<date>, Claude chat (…), …: … Both sides verbatim" is read as a chat: Claude\'s lines after "Claude:" are not his', () => {
  const env = withGift();
  env.setBd([{ h: DAY }, 'Sunday, Nov 29, 2026, Claude chat (Personal Support), 8:47 AM to 9:14 AM: slept through alarms. Both sides verbatim (tool calls omitted).',
    'Nikhil, 8:47 AM: TEST why did I sleep through every single alarm this morning',
    'Claude: Your watch shows you asleep the whole time.',
    'TEST The alarm problem is a separate item. We should fix it before tonight.',
    "TEST It's already your first waking step; use it at the same time daily.",
    'Nikhil, 8:48 AM: TEST ok I fixed the alarm volume and tested it twice',
    'Sunday, Nov 29, 2026, 12:54 PM — follow-ups (verbatim)',
    '12:54 PM Nikhil: TEST walked the dogs before lunch',
    '12:54 PM Claude: TEST Good, keep the walk at noon.']);
  env.say(/[\s\S]/, () => []);
  env.go();
  const sent = env.gemCalls.map(c => (c.body.contents[0].parts.map(p => p.text || '').join('\n').split('<<<CONTENT')[1] || '')).join('\n');
  assert.ok(/sleep through every single alarm/.test(sent) && /fixed the alarm volume/.test(sent) && /walked the dogs/.test(sent), 'his turns are read');
  assert.ok(!/separate item/.test(sent) && !/first waking step/.test(sent) && !/watch shows you asleep/.test(sent) && !/keep the walk at noon/.test(sent), 'none of Claude\'s lines are');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
