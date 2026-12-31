// Dec 22, 2026 build, part 4: what is new comes first. Brain Dump: with many older lines waiting, today's and yesterday's are read before
// them (they waited behind about 1,500 others). Gmail: new mail first; a cursor that is far behind (it stood at Nov 5) leaves a gap that
// is read later. Older things are read in the order they happened, so a prediction comes before its outcome and a request before the mail
// that settles it. A request in old mail whose date has passed, or that he answered later in the thread, is not a task. Part of the
// day's run time is kept, so every hourly run reads what is new.
// Run: NODE_PATH=$(npm root -g) node scripts/dec22-new-first-test.js
// Every Google service is mocked (scripts/consolidate-test.js and scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item, taskItem } = require('./consolidate-test');
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', e.message.split('\n').slice(0, 6).join(' | ')); failed++; }
}
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
const NOW = Date.parse('2026-11-29T22:30:00Z'), H = 3600000, D = 24 * H; // Sun Nov 29, 1:30 PM in Anchorage
const win = (quote) => [item({ kind: 'win', confidence: 0.9, quote, what: quote })];
const DAYS = { 29: 'Sunday, Nov 29, 2026', 28: 'Saturday, Nov 28, 2026', 25: 'Wednesday, Nov 25, 2026', 20: 'Friday, Nov 20, 2026' };
const LINES = { 29: 'TEST finished the birdhouse roof today', 28: 'TEST cleaned the attic window yesterday', 25: 'TEST fixed the squeaky door hinge', 20: 'TEST planted the winter garlic' };
const line = (d) => LINES[d] + " (from Nikhil's World, 9:00 AM)";
const book = (...days) => days.reduce((a, d) => a.concat([{ h: DAYS[d] }, line(d)]), []);
const sent = (env) => env.gemCalls.map(c => c.body.contents[0].parts.map(p => p.text || '').join('\n').split('<<<CONTENT')[1] || '');
const order = (env, words) => { const all = sent(env).join('\n@@\n'); return words.map(w => [w, all.indexOf(w)]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]).map(x => x[0]); };
const know = (env) => Object.values(LINES).forEach(l => env.say(new RegExp(l), win(l.replace(/^TEST /, ''))));
const state = (env, key) => { const r = env.tab('State').find(x => x.Key === 'prop:' + key); return r ? r : null; };
const prop = (env, name) => inCtx(env, `(function () { NWC = nwcFresh_(); return nwcGet_('${name}'); })()`);

const OLDER = Array.from({ length: 45 }, (_, i) => "TEST older garden entry number " + (i + 1) + " (from Nikhil's World, 8:00 AM)");
const backlog = () => book(29, 28).concat([{ h: DAYS[25] }, line(25)], OLDER, book(20));

test('a single small read puts today first and only files the older results in spare time', () => {
  const env = cEnv().setup(), turns = [], settle = env.ctx.nwcSettleOne_;
  env.say(/birdhouse/, [20, 25, 28, 29].flatMap(d => win(LINES[d].slice(5))));
  env.ctx.nwcSettleOne_ = (u, it, ...args) => {
    turns.push([it.quote, !!env.ctx.NWC.older]);
    return settle(u, it, ...args);
  };
  env.setBd(book(29, 28, 25, 20));
  env.go();
  assert.deepEqual(order(env, ['birdhouse', 'attic', 'squeaky', 'garlic']), ['birdhouse', 'garlic', 'squeaky', 'attic']);
  assert.deepEqual(turns, [29, 20, 25, 28].map(d => [LINES[d].slice(5), d !== 29]));
  assert.equal(env.gemCalls.length, 1);
  env.go();
  assert.equal(env.gemCalls.length, 1, 'nothing is read twice');
});

test('even one older line stays out when the hour has no spare time', () => {
  const env = cEnv().setup(); know(env);
  env.setBd(book(29, 28));
  env.props.CONSOLIDATE_USED = JSON.stringify({ day: '2026-11-29', seconds: 45 * 60 - 1000 });
  env.run('runConsolidator');
  assert.deepEqual(order(env, ['attic', 'birdhouse']), ['birdhouse']);
  env.go(); env.go();
  assert.deepEqual(order(env, ['attic', 'birdhouse']), ['birdhouse', 'attic']);
  assert.equal(sent(env).length, 2);
});

test('interrupted after a shared read, only the filed lines get a receipt', () => {
  const env = cEnv().setup();
  env.say(/birdhouse/, win(LINES[28].slice(5)).concat(win(LINES[29].slice(5))));
  env.say(/attic/, win(LINES[28].slice(5)));
  env.setBd(book(29, 28));
  const gmail = env.ctx.nwcRunGmail_;
  env.ctx.nwcRunGmail_ = () => env.advance(300000);
  env.go();
  assert.deepEqual(env.rows().filter(r => r.Status === 'filed').map(r => r.Quote), [LINES[29].slice(5)]);
  env.ctx.nwcRunGmail_ = gmail;
  env.go(); env.go();
  assert.deepEqual(env.rows().filter(r => r.Status === 'filed').map(r => r.Quote), [LINES[29].slice(5), LINES[28].slice(5)]);
  assert.doesNotMatch(sent(env)[1], /birdhouse/);
});

test('Brain Dump: with many older lines, yesterday and today come first, then the rest in the order it was written', () => {
  const env = cEnv().setup(); know(env);
  env.setBd(backlog());
  env.go();
  assert.deepEqual(order(env, ['birdhouse', 'attic', 'squeaky', 'garlic', 'entry number 45 ', 'entry number 1 ']), ['birdhouse', 'attic', 'garlic', 'entry number 45 ', 'entry number 1 ', 'squeaky']);
  assert.ok(!/attic|garden entry|garlic/.test(sent(env)[0]), 'the first call has only the new lines');
});

test('a run that runs out of time has read today; the older lines are read by later runs, each once', () => {
  const env = cEnv().setup(); know(env);
  env.setBd(backlog());
  env.gemMs = 300000; // the first call uses up the run
  env.go();
  assert.deepEqual(order(env, ['birdhouse', 'attic', 'squeaky', 'garlic']), ['birdhouse'], 'the new lines went first');
  env.gemMs = 0; env.go(); env.go();
  const all = sent(env).join('\n');
  ['birdhouse', 'attic', 'squeaky', 'garlic'].concat(OLDER.map((_, i) => 'entry number ' + (i + 1) + ' ')).forEach(w => assert.equal(all.split(w).length - 1, 1, w + ' was read once'));
});

test('two parts: the newest part is opened first, the older part only for the older lines, each doc once', () => {
  const env = cEnv().setup(); know(env);
  const opened = [];
  env.ctx.__opened = (x) => opened.push(x);
  inCtx(env, `var __parts = [{ file: { getId: function () { return 'P1'; } } }, { file: { getId: function () { return 'P2'; } } }];
    nwiBrainDumpParts_ = function (d) { return nwiFmt_(d, 'MMM yyyy') === 'Nov 2026' ? __parts : []; };
    nwcBdDoc_ = function (doc, scan, part) { __opened(doc.id + ':' + part); NWC.bdLater = NWC.bdLater || {}; if (part === 'new') NWC.bdLater[doc.id] = { doc: doc }; };
    DocumentApp.openById = function (id) { __opened('open ' + id); return { id: id, getId: function () { return id; } }; };`);
  env.go();
  assert.deepEqual(opened.slice(0, 5), ['open P2', 'P2:new', 'open P1', 'P1:old', 'P2:old']);
});

const mails = (env) => {
  env.addMail({ id: 'new1', body: 'TEST please water the ferns on Tuesday', internalDate: NOW - 3 * H });
  env.addMail({ id: 'new2', body: 'TEST the ferry leaves from pier nine now', internalDate: NOW - 1 * H });
  env.addMail({ id: 'old1', body: 'TEST the kiln is free again', internalDate: NOW - 20 * D });
  env.addMail({ id: 'old2', body: 'TEST the loom arrived at the shop', internalDate: NOW - 10 * D });
  env.addMail({ id: 'old3', from: 'Deals <deals@shop.example>', subject: 'TEST sale', body: 'Buy now', internalDate: NOW - 9 * D, headers: { 'List-Unsubscribe': '<mailto:u@shop.example>' } });
  env.addMail({ id: 'old4', body: 'TEST promo about canoes', internalDate: NOW - 8 * D, category: 'promotions' });
};
test('Gmail: a cursor far behind: new mail first, then the older mail in the order it came; old newsletters leave no log rows', () => {
  const env = cEnv({ props: { CONSOLIDATE_FROM: '2026-11-01' } }).setup();
  mails(env);
  env.go();
  assert.deepEqual(order(env, ['ferns', 'ferry', 'kiln', 'loom']), ['ferns', 'ferry', 'kiln', 'loom'], 'new mail, then the older mail, each in the order it came');
  assert.ok(!/canoes/.test(sent(env).join()), 'old promotions are not read');
  assert.ok(!env.rows().some(r => /old3|old4/.test(r.Item_Id)), 'and an old newsletter leaves no row');
  assert.equal(JSON.parse(prop(env, 'CONSOLIDATE_GMAIL_GAPS') || '[]').length, 0, 'the gap is closed');
  assert.ok(Number(prop(env, 'CONSOLIDATE_CUR_GMAIL')) >= NOW - 1 * H, 'the cursor is at the newest mail');
  const n = env.gemCalls.length;
  env.addMail({ id: 'new3', body: 'TEST bring the blue kettle', internalDate: NOW + 60000 });
  env.go();
  assert.equal(env.gemCalls.length, n + 1, 'the next run reads only the mail that came since');
  assert.ok(env.logRows().some(r => r[1] === 'consolidator' && /new mail first from now on; mail from 2026-11-01 to 2026-11-27 is read later/.test(r[5])), 'the run log says so once');
});

test('Gmail: a stop in the middle of the older mail goes on from there, and no mail is read twice', () => {
  const env = cEnv({ props: { CONSOLIDATE_FROM: '2026-11-01' } }).setup();
  const words = ['anvil', 'basket', 'candle', 'drum', 'easel', 'fiddle'];
  words.forEach((w, i) => env.addMail({ id: 'g' + i, body: 'TEST the ' + w + ' is ready', internalDate: NOW - (20 - i) * D }));
  env.addMail({ id: 'fresh', body: 'TEST the violin is ready', internalDate: NOW - 2 * H });
  env.gemMs = 100000; // two or three mails a run
  const runs = []; let from = 0;
  for (let i = 0; i < 6; i++) { env.go(); runs.push(order({ gemCalls: env.gemCalls.slice(from) }, words.concat('violin'))); from = env.gemCalls.length; }
  assert.equal(runs[0][0], 'violin', 'new mail first');
  assert.deepEqual([].concat(...runs).slice(1), words, 'the older mail in the order it came, each once: ' + JSON.stringify(runs));
  assert.ok(runs.filter(r => r.length).length > 1, 'it took more than one run');
});

test('two mails of the same second at the edge of what was read: neither is skipped nor read twice', () => {
  const env = cEnv({ props: { CONSOLIDATE_FROM: '2026-11-01' } }).setup();
  const at = NOW - 12 * D;
  ['amber', 'birch', 'cedar'].forEach((w, i) => env.addMail({ id: 's' + i, body: 'TEST a plank of ' + w, internalDate: at }));
  env.gemMs = 200000;
  for (let i = 0; i < 6; i++) env.go();
  const all = sent(env).join('\n');
  ['amber', 'birch', 'cedar'].forEach(w => assert.equal(all.split(w).length - 1, 1, w));
});

test('a request in old mail whose date has passed is not a task, Correct_To "task" still files it; the same request in new mail is filed', () => {
  const env = cEnv({ props: { CONSOLIDATE_FROM: '2026-11-01' } }).setup();
  const ask = (id, thing, days) => {
    env.addMail({ id, body: 'TEST please return the ' + thing + ' by Nov 12', internalDate: NOW - days * D });
    env.say(new RegExp('return the ' + thing), [taskItem({ title: 'Return the ' + thing, quote: 'return the ' + thing + ' by Nov 12', deadline: '2026-11-12', deadline_quote: 'by Nov 12', steps: [{ action: 'Pack the ' + thing }] })]);
  };
  ask('late', 'ladder', 20); ask('fresh', 'saw', 0.1);
  env.go();
  const names = () => env.ledgerObjs().map(r => r.Parent_Task);
  assert.ok(names().includes('Return the saw'), 'new mail: he may still need to act on it');
  assert.ok(!names().includes('Return the ladder'));
  const row = env.rows().find(r => /gmail:late/.test(r.Item_Id));
  assert.equal(row.Status, 'ignored');
  assert.match(row.Went_To, /its date \(2026-11-12\) had passed when this mail was read/);
  const log = env.gs[env.logId()].tabs.Log, col = log[0].indexOf('Correct_To');
  log[row._row - 1][col] = 'task';
  env.go();
  assert.ok(names().includes('Return the ladder'), 'he can still file it');
});

test('a request in old mail that he answered later in the thread is not a task; without his answer it is', () => {
  const env = cEnv({ props: { CONSOLIDATE_FROM: '2026-11-01' } }).setup();
  const ask = (thing) => {
    env.addMail({ id: thing, threadId: 't-' + thing, body: 'TEST could you lend me the ' + thing, internalDate: NOW - 15 * D });
    env.say(new RegExp('lend me the ' + thing), [taskItem({ title: 'Lend the ' + thing, quote: 'lend me the ' + thing, steps: [{ action: 'Find the ' + thing }] })]);
  };
  ask('trowel'); ask('tent');
  env.addMail({ id: 'his', threadId: 't-trowel', from: 'Nikhil <me@x.com>', body: 'TEST sure, it is on the porch', internalDate: NOW - 14 * D });
  env.addMail({ id: 'theirs', threadId: 't-tent', body: 'TEST any luck?', internalDate: NOW - 14 * D });
  env.go();
  const names = env.ledgerObjs().map(r => r.Parent_Task);
  assert.ok(!names.includes('Lend the trowel') && names.includes('Lend the tent'), names.join());
  assert.match(env.rows().find(r => /gmail:trowel/.test(r.Item_Id)).Went_To, /he wrote in this thread later \(2026-11-15\)/);
});

test('the day\'s time: every hourly run reads what is new, and the older things wait when only the kept time is left', () => {
  const env = cEnv({ props: { CONSOLIDATE_FROM: '2026-11-01' } }).setup(); know(env);
  const calls = [];
  env.ctx.__note = (x) => calls.push(x);
  inCtx(env, `nwcRunBrainDump_ = function () { __note('new lines'); }; nwcRunGmail_ = function () { __note('new mail'); };
    nwcRunBrainDumpOld_ = function () { __note('old lines'); }; nwcRunGmailOld_ = function () { __note('old mail'); }; nwcReplay_ = function () { __note('dry-run rows'); };`);
  const used = (s) => inCtx(env, `(function () { NWC = nwcFresh_(); nwcPut_('CONSOLIDATE_USED', JSON.stringify({ day: nwcDay_(new Date()), seconds: ${s} })); nwcPutsFlush_(); })()`);
  assert.equal(inCtx(env, 'nwcKeptForNew_()'), 1050, '1:30 PM: ten later hours today, a minute each for the consolidator and 45 s for a short voice run (Dec 24)');
  used(45 * 60 - 900); // 900 s left: less than what the later hours keep
  env.run('runConsolidator');
  assert.deepEqual(calls, ['new lines', 'new mail'], 'only what is new');
  assert.ok(env.logRows().some(r => r[1] === 'consolidator' && /kept for what is new/.test(r[5])), 'the run log says the older things wait');
  calls.length = 0; used(45 * 60 - 1300); // 250 s more than what is kept, shared by the 11 hours left: 23 s for this one
  env.run('runConsolidator');
  assert.deepEqual(calls, ['new lines', 'new mail', 'old mail', 'dry-run rows', 'old lines'], 'time to spare: the older things run after the new ones, another of the three first each hour (Dec 24)');
  calls.length = 0; env.advance(H); used(45 * 60 - 1300);
  env.run('runConsolidator');
  assert.deepEqual(calls, ['new lines', 'new mail', 'old lines', 'old mail', 'dry-run rows'], 'the next hour another goes first');
  calls.length = 0; used(45 * 60);
  env.run('runConsolidator');
  assert.deepEqual(calls, [], 'nothing left: the run is skipped, as before');
  calls.length = 0;
  env.go();
  assert.deepEqual(calls, ['new lines', 'new mail', 'dry-run rows', 'old lines', 'old mail'], 'a run by hand reads everything');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
