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
  assert.ok(/"day":"2026-11-29"/.test(env.props.CONSOLIDATE_USED || ''), 'the time used was written to the store');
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

test('a Brain Dump backlog stops at its share, the later steps still run, and the time they leave goes back to it', () => {
  const env = cEnv().setup();
  const calls = [];
  env.ctx.__advance = (ms) => env.advance(ms);
  env.ctx.__note = (x) => calls.push(x);
  inCtx(env, `nwcRunBrainDump_ = function () { __note({ step: 'bd', start: Date.now(), deadline: NWC_DEADLINE });
      while (!nwcOut_()) __advance(5000); __note({ step: 'bd-end', at: Date.now() }); };
    nwcRunGmail_ = function () { __note({ step: 'gmail', at: Date.now() }); __advance(10000); };
    nwcRunDrive_ = function () { __note({ step: 'drive', at: Date.now() }); };
    nwcFillPredictions_ = function () { __note({ step: 'review', at: Date.now() }); };`);
  env.go();
  const bd = calls.filter(c => c.step === 'bd'), ends = calls.filter(c => c.step === 'bd-end');
  assert.equal(bd.length, 2, 'the Brain Dump step ran twice: its share, then the time left');
  const deadline = bd[0].deadline;
  assert.ok(ends[0].at < deadline - 60000, 'its first share ended well before the run\'s limit');
  const gm = calls.find(c => c.step === 'gmail'), dr = calls.find(c => c.step === 'drive'), rv = calls.find(c => c.step === 'review');
  assert.ok(gm && dr && rv, 'Gmail, Drive and the prediction review ran');
  assert.ok(gm.at > ends[0].at && gm.at < bd[1].start, 'Gmail ran between the two passes');
  assert.ok(ends[1].at >= deadline, 'the second pass used the rest of the run');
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

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
