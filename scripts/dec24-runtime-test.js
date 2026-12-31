// Dec 24, 2026 build: the NW Inbox does not run out of time. On Dec 23 the day's 80 minutes were used up at 12:20 PM: the first pass over
// Drive took most of every hourly run and never finished, the voice runs opened the same folders every 15 minutes (about 65 minutes a
// day), two older backlogs were read again every hour with no time left to get anywhere, and an hourly run that found a voice run going
// was lost. Here whole days are run on a clock that moves by what each Google call took in the live script on Dec 24.
// Run: NODE_PATH=$(npm root -g) node scripts/dec24-runtime-test.js
// Every Google service is mocked (scripts/consolidate-test.js and scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item, taskItem } = require('./consolidate-test');
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 7).join(' | ')); failed++; }
}
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } }; // the scripts' own console lines
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
const H = 3600000, MIN = 60000, D = 24 * H;
const MIDNIGHT = '2026-11-29T09:00:00Z'; // Sun Nov 29, 12:00 AM in Anchorage
const TODAY = 'Sunday, Nov 29, 2026';
const clock = (env) => inCtx(env, 'Date.now()');
const hm = (env, ms) => env.ctx.nwiFmt_(new env.ctx.Date(ms === undefined ? clock(env) : ms), 'HH:mm');
// Every run of the consolidator that went ahead writes or checks the handoff Doc (the run log leaves out a line that says the same twice).
const runs = (env) => env.went;
const skips = (env) => env.logRows().filter(r => r[1] === 'consolidator' && /^skipped/.test(r[5]));
const runLines = (env) => env.logRows().filter(r => r[1] === 'consolidator' && /^run: /.test(r[5]));
const usedMin = (env) => (JSON.parse(env.props.CONSOLIDATE_USED || '{}').seconds + JSON.parse(env.props.NWI_VOICE_SECONDS || '{}').seconds) / 60;
const voiceMin = (env) => JSON.parse(env.props.NWI_VOICE_SECONDS || '{}').seconds / 60;
const sent = (env) => env.gemCalls.map(c => c.body.contents[0].parts.map(p => p.text || '').join('\n').split('<<<CONTENT')[1] || '');
const handoffText = (env) => env.docs[env.props.HANDOFF_DOC_ID].children.map(c => c.text).join('\n');

// What each call took (ms), timed in the live script on Dec 24 at 7:20 AM.
function priced(env) {
  const A = env.ctx.DriveApp, tick = (ms) => env.advance(ms * (env.slow || 1)), wrap = (o, name, ms) => { const f = o[name]; if (f) o[name] = function () { tick(typeof ms === 'function' ? 0 : ms); return f.apply(o, arguments); }; };
  const iter = (it, dress, each) => ({ hasNext: () => it.hasNext(), next: () => { tick(each || 0); return dress(it.next()); } });
  const file = (f) => { const p = f.getParents; f.getParents = () => { tick(90); return iter(p(), folder); }; return f; };
  const folder = (f) => {
    [['getFiles', 150, file], ['getFilesByName', 230, file], ['getFolders', 150, folder], ['searchFolders', 330, folder], ['getFoldersByName', 230, folder], ['getParents', 90, folder]].forEach(([n, ms, dress]) => { const g = f[n]; if (g) f[n] = function () { tick(ms); return iter(g.apply(f, arguments), dress); }; });
    return f;
  };
  const over = (name, ms, dress, each) => { const f = A[name]; A[name] = function () { tick(ms); const r = f.apply(A, arguments); return r && r.hasNext ? iter(r, dress, each) : dress(r); }; };
  over('getFolderById', 140, folder); over('getFileById', 140, file); over('getFilesByName', 470, file); over('getFoldersByName', 230, folder); over('searchFiles', 350, file, 12);
  const open = env.ctx.DocumentApp.openById;
  env.opened = {};
  env.ctx.DocumentApp.openById = function (id) {
    tick(500); env.opened[id] = (env.opened[id] || 0) + 1;
    const d = open.apply(this, arguments), body = d.getBody();
    return Object.assign(d, { getBody: () => new Proxy(body, { get: (t, k) => (k === 'getParagraphs' ? () => { const p = t.getParagraphs(); tick(p.length * 1.8); return p; } : t[k]) }) });
  };
  const base = env.route;
  env.route = (c) => { tick(/sheets\.googleapis/.test(c.url) ? 400 : /gmail/.test(c.url) ? 300 : /firestore/.test(c.url) ? 430 : /googleapis/.test(c.url) ? 200 : 100); return base(c); };
  const ps = env.ctx.PropertiesService.getScriptProperties();
  env.ctx.PropertiesService = { getScriptProperties: () => Object.assign({}, ps, { getProperty: (k) => { tick(40); return ps.getProperty(k); }, getProperties: () => { tick(40); return ps.getProperties(); }, setProperty: (k, v) => { tick(60); return ps.setProperty(k, v); } }) };
  // Apps Script's cache: 100 KB a value, kept for at most 6 hours.
  const store = {};
  env.cache = store;
  env.ctx.CacheService = { getScriptCache: () => ({
    get: (k) => { tick(20); const v = store[k]; return v && v.until > clock(env) ? v.v : null; },
    getAll: (ks) => { tick(60); const o = {}; ks.forEach(k => { const v = store[k]; if (v && v.until > clock(env)) o[k] = v.v; }); return o; },
    putAll: (o, s) => { tick(80); Object.keys(o).forEach(k => { assert.ok(Buffer.byteLength(o[k]) <= 100000 && s <= 21600, 'fits the cache'); store[k] = { v: o[k], until: clock(env) + s * 1000 }; }); },
  }) };
  return env;
}
// A day: the voice timer at :04, :19, :34 and :49 and the hourly run at :20:48, as in the live script. A run that is due while another
// one holds the lock finds it taken after 10 s; a timer never fires twice for the same moment.
function day(env, opts = {}) {
  const start = clock(env), last = opts.hours || 24, marks = [];
  for (let h = 0; h < last; h++) { [4, 19, 34, 49].forEach(m => marks.push([h * H + m * MIN + 11000, 'voice'])); marks.push([h * H + 20 * MIN + 48000, 'cons']); }
  marks.sort((a, b) => a[0] - b[0]);
  const done = new Set(), out = { cons: [], turns: 0, voice: 0 };
  let voiceFrom = 0;
  env.ctx.LockService = { getScriptLock: () => ({ tryLock: () => env.lockOk !== false, releaseLock: () => {
    if (!voiceFrom) return; // while this voice run was going, was an hourly run due and turned away?
    const now = clock(env) - start; voiceFrom = 0;
    marks.forEach(([at, kind]) => { if (kind === 'cons' && !done.has(at) && at + 10000 <= now) { done.add(at); env.props.CONSOLIDATE_WAITS = String(start + at); out.turns++; } });
  } }) };
  const before = () => runs(env).length;
  for (const [at, kind] of marks) {
    if (opts.at) opts.at(at, start);
    if (done.has(at)) continue;
    const now = clock(env) - start;
    if (now > at + 10000 && kind === 'voice') continue; // it found the lock taken; the next one comes in 15 minutes
    if (now < at) env.advance(at - now);
    done.add(at);
    const n = before();
    if (kind === 'voice') { voiceFrom = 1; out.voice++; inCtx(env, "runVoiceInbox({ triggerUid: 't1' })"); voiceFrom = 0; } else env.run('runConsolidator');
    if (before() > n) out.cons.push(hm(env, start + at));
  }
  return out;
}
const PROPS = { CONSOLIDATE_FROM: '2026-11-01', CONSOLIDATE_BUDGET_MINUTES: '80', RECLY_ROOT_FOLDER_ID: 'foRecly', VOICE_IMPORT_AFTER: '2026-11-01T00:00:00Z' };
// 60 recordings of November, each in its own folder, every file done; a full Brain Dump part with older unread lines, and the part in use.
function world(opts = {}) {
  const env = cEnv({ now: MIDNIGHT, props: Object.assign({}, PROPS, opts.props || {}) });
  Object.assign(env.drive.folders, { foRecly: { id: 'foRecly', name: 'memo', parent: 'root' }, foNov: { id: 'foNov', name: '2026-11', parent: 'foRecly' } });
  env.rec = (iso, o = {}) => {
    const t = new Date(iso), stamp = t.toISOString().replace(/[-:]/g, '').slice(0, 15), id = 'fo' + stamp, name = stamp + 'Z_watch_01TESTAA';
    env.drive.folders[id] = { id, name, parent: 'foNov' };
    return env.addFile(Object.assign({ name: name + '_p001_mono.m4a', mime: 'audio/mp4', size: 4000, parent: id, updated: t, created: t }, o));
  };
  for (let i = 1; i <= 60; i++) env.rec(Date.parse(MIDNIGHT) - i * 3 * H, { desc: 'NW Inbox processed: done' });
  quiet(() => env.setup());
  env.bd.name = 'Brain Dump Nov 2026'; // part 1, full
  env.setBd([{ h: 'Tuesday, Nov 10, 2026' }].concat(Array.from({ length: opts.old === undefined ? 300 : opts.old }, (_, i) => 'TEST older greenhouse entry number ' + (i + 1) + " (from Nikhil's World, 8:00 AM)")));
  env.drive.files[env.bd.id].updated = new Date('2026-11-20T10:00:00Z');
  env.part2 = env.newDoc('Brain Dump Nov 2026 part 2', [{ text: TODAY, heading: 'HEADING1' }], { updated: new Date(Date.parse(MIDNIGHT) - H) });
  env.write = (text) => { env.part2.children.splice(1, 0, { text, heading: 'NORMAL', attrs: {}, doc: env.part2 }); env.drive.files[env.part2.id].updated = new Date(clock(env)); };
  quiet(() => env.ctx.setupHandoff());
  env.props.CONSOLIDATE_USED = ''; env.gemMs = opts.gemMs === undefined ? 6000 : opts.gemMs;
  // Drive's search for audio files by kind and change date.
  const search = env.ctx.DriveApp.searchFiles;
  env.ctx.DriveApp.searchFiles = (q) => {
    if (!/mimeType contains 'audio\/'/.test(q)) return search(q);
    const since = Date.parse(/modifiedDate > '([^']+)'/.exec(q)[1]), list = Object.values(env.drive.files).filter(f => /^audio\//.test(f.mime) && +f.updated > since);
    let i = 0; return { hasNext: () => i < list.length, next: () => env.DriveApp.getFileById(list[i++].id) };
  };
  env.went = []; let run = 0;
  env.ctx.__went = (id) => { if (id !== run) { run = id; env.went.push(hm(env)); } };
  inCtx(env, 'nwcHandoff_ = (function (was) { return function () { __went(NWC.timing); return was(); }; })(nwcHandoff_);');
  return priced(env);
}
const lrow = (env, o) => { const t = env.ledger(), h = t[0]; t.push(h.map(k => (k in o ? o[k] : k === 'Done' ? false : ''))); };

test('a changed Brain Dump and a backlog of files every hour through midnight', () => quiet(require('./hourly-filing-test')));

test('an app check after the hourly run can finish a changed Doc or leave the request open without scanning', () => quiet(() => {
  const env = cEnv({ props: { CONSOLIDATE_BUDGET_MINUTES: '80' } }).setup(), x = env.ctx;
  env.advance(30 * MIN); // 14:00, ten hours through midnight
  assert.equal(hm(env), '14:00');
  env.setBd([{ h: TODAY }]);
  x.setupHandoff();
  const cost = (name, ms) => {
    const fn = x[name];
    x[name] = (...args) => { env.advance(ms); return fn(...args); };
  };
  cost('nwcLoadLog_', 4000); cost('nwcBdScan_', 69000); cost('nwcBrief_', 47000);
  env.gemMs = 6100;
  env.props.CONSOLIDATE_USED = JSON.stringify({ day: '2026-11-29', seconds: 2800 });
  x.nwiAddVoiceSeconds_(45);
  const start = clock(env);
  env.run('runConsolidator');
  env.advance(start + 12 * MIN - clock(env));
  const lines = [], requests = () => env.fsVal('brief_answers').entries;
  const ask = text => {
    lines.unshift(text);
    env.setBd([{ h: TODAY }, ...lines]);
    env.drive.files[env.bd.id].updated = new Date(clock(env));
    env.say(new RegExp(text), [item({ kind: 'win', quote: text, what: text })]);
    env.fsPut('brief_answers', { entries: [{ id: 'check' + lines.length, item: 'run', answer: 'now', at: new Date(clock(env)).toISOString(), u: 1 }] });
    env.fs.brief_answers.fields.key = { stringValue: 'brief:answers' };
    assert.equal(x.nwiAskedRun_(), true);
    x.nwiConsolidatorTurn_(clock(env));
  };
  const filed = () => env.rows().filter(r => r.Source === 'Brain Dump' && r.Status === 'filed').map(r => r.Quote);
  const plan = ms => x.nwiHourRoom_(new x.Date(clock(env) + ms), 4800 - usedMin(env) * 60,
    JSON.parse(env.props.CONSOLIDATE_USED), JSON.parse(env.props.NWI_VOICE_SECONDS));
  const charged = env.log.skew; // the mock services' charges, independent of test runner speed
  let older = 0;
  x.nwcRunGmailOld_ = () => { older++; };
  ask('I made a blue paper lantern');
  assert.deepEqual(filed(), [lines[0]], 'the scan left a turn for filing');
  assert.equal(env.log.skew - charged, 126100, 'one scan, one filing call and one brief');
  assert.equal(requests()[0].result, 'checked');
  assert.equal(x.nwiAskedRun_(), false);
  env.advance(10 * MIN);
  assert.equal(plan(0).filing, 0);
  ask('I folded a paper crane');
  assert.deepEqual(filed(), lines.slice().reverse(), 'even with the entire hour spent');
  assert.equal(requests()[0].result, 'checked');
  assert.equal(older, 0, 'older mail cannot use borrowed time');
  assert.equal(plan(H).filing, (4800 - usedMin(env) * 60) / 9 - 45, 'the nine remaining hours split the balance');
  const ran = env.props.CONSOLIDATE_RAN_MS, calls = env.gemCalls.length, scan = x.nwcBdScan_;
  let scans = 0;
  x.nwcBdScan_ = (...args) => { scans++; return scan(...args); };
  // Only 60 seconds above the nine later hours' minimum. A scan alone would cost more.
  env.props.CONSOLIDATE_USED = JSON.stringify({ day: '2026-11-29', hour: '14', inHour: 350, seconds: 4800 - 45 - 9 * 105 - 60 });
  env.advance(10 * MIN);
  ask('I finished the paper windmill');
  assert.equal(scans, 0);
  assert.equal(env.gemCalls.length, calls);
  assert.equal(requests()[0].applied, undefined);
  assert.equal(env.props.CONSOLIDATE_RAN_MS, ran);
  assert.equal(x.nwiAskedRun_(), true);
  assert.ok(4800 - usedMin(env) * 60 >= 9 * 105);
}));

test('today’s recording goes first without changing retry order or dropping a waiting job', () => {
  const e = world({ old: 0 }), x = e.ctx, calls = [];
  const job = offset => ({ at: new Date(Date.parse(MIDNIGHT) + offset).toISOString(), last: offset, ids: [] });
  const q = { earlier: job(-H), recent: job(0), oldest: job(-2 * H) };
  x.nwiSortQueueRead_ = () => q;
  x.nwiRecMode_ = () => false;
  x.nwiSortPartial_ = key => { calls.push(key); return 'retrying'; };
  quiet(() => x.nwiSortRun_(undefined, true));
  assert.deepEqual(calls, ['recent']);
  calls.length = 0;
  quiet(() => x.nwiSortRun_());
  assert.deepEqual(calls, ['recent', 'oldest', 'earlier']);
  assert.equal(Object.keys(q).length, 3);
});

test('a quiet day with an older backlog: all 24 hourly runs go ahead, the day stays within its 80 minutes, and the backlog moves on', () => {
  const env = world({ props: { CONSOLIDATE_CLOSE: 'true' } }), out = quiet(() => day(env));
  assert.equal(runs(env).length, 24, 'hours with a run: ' + out.cons.join(' '));
  assert.equal(skips(env).length, 0, 'none is skipped');
  assert.ok(usedMin(env) <= 80, 'used ' + usedMin(env).toFixed(1) + ' of 80 minutes');
  assert.ok(voiceMin(env) < 25, 'the voice runs took ' + voiceMin(env).toFixed(1) + ' minutes (about 65 before)');
  const read = new Set(sent(env).join('\n').match(/greenhouse entry number \d+/g) || []);
  assert.equal(read.size, 300, 'every older line was read: ' + read.size);
  assert.ok(env.opened[env.bd.id] <= 6, 'the full part was opened ' + env.opened[env.bd.id] + ' times in the day, not every hour');
});

test('a day with a 60-minute recording at 9 AM: what he writes in the evening is read, and the handoff Doc is up to date at 9 PM', () => {
  const env = world(), work = { left: 0 };
  env.ctx.__work = (ms) => { const n = Math.min(work.left, ms); work.left -= n; env.advance(n); return n; };
  // Its parts, the transcripts and the sorting: 45 minutes of run time in all, as much at once as a run may give.
  inCtx(env, "nwiVoiceRun_ = (function (was) { return function (a, b) { was(a, b); var left = nwiRunEnd_(a, NWI_RUN_BUDGET_MS) - Date.now(); if (left > 0) __work(left); }; })(nwiVoiceRun_);");
  env.say(/florist/, [taskItem({ title: 'Call the florist', steps: [{ action: 'Find the number' }], quote: 'TEST call the florist about the wreath' })]);
  const out = quiet(() => day(env, { at: (at) => {
    if (at === 9 * H + 4 * MIN + 11000) work.left = 45 * MIN;
    if (at === 20 * H + 49 * MIN + 11000) { env.write("task: TEST call the florist about the wreath (from Nikhil's World, 8:45 PM)"); lrow(env, { Bucket: '2. 🔥 THIS WEEK', Domain: 'Home', Parent_Task: 'TEST return the ladder', Step_Num: 'Step 1', Step_Action: 'Carry the ladder to the car', Deadline: '2026-11-29' }); }
  }, hours: 22 }));
  assert.equal(work.left, 0, 'the recording was worked through');
  assert.equal(runs(env).length, 22, 'every hour had its run: ' + out.cons.join(' '));
  assert.ok(runs(env).some(t => /^21:2/.test(t)), 'one at 9:20 PM');
  assert.ok(env.ledgerObjs().some(r => r.Parent_Task === 'Call the florist'), 'the evening line was filed');
  assert.match(handoffText(env), /TEST return the ladder/, 'the handoff Doc has what he added in the evening');
  assert.ok(usedMin(env) <= 80, 'used ' + usedMin(env).toFixed(1) + ' of 80 minutes');
});

test('voice runs that would never stop: they keep to their part, one short run an hour goes on, and the consolidator still runs every hour', () => {
  const env = world({ old: 0 });
  let light = 0;
  env.ctx.__burn = () => { light++; };
  inCtx(env, "nwiVoiceRun_ = function (a) { __burn(); while (Date.now() < nwiRunEnd_(a, NWI_RUN_BUDGET_MS)) { nwiProp_('X'); PropertiesService.getScriptProperties().getProperty('X'); } };");
  const out = quiet(() => day(env));
  assert.equal(runs(env).length, 24, 'every hour had its run: ' + out.cons.join(' '));
  assert.equal(skips(env).length, 0);
  assert.ok(usedMin(env) <= 83, 'used ' + usedMin(env).toFixed(1) + ' minutes');
  assert.ok(light >= 24, 'and the voice runs never stopped altogether: ' + light);
  assert.ok(env.logRows().some(r => /voice runs are short, once an hour, for now/.test(r[5] || '')), 'the log says why');
});

test('most of the day\'s time already gone in the morning: every hour that is left still has its run, and its short voice run', () => {
  const env = world({ old: 200 });
  env.advance(8 * H); // 8 AM, 68 of the 80 minutes used
  env.props.CONSOLIDATE_USED = JSON.stringify({ day: '2026-11-29', seconds: 45 * 60 }); env.props.NWI_VOICE_SECONDS = JSON.stringify({ day: '2026-11-29', seconds: 23 * 60 });
  const out = quiet(() => day(env, { hours: 16 }));
  assert.equal(runs(env).length, 16, 'hours with a run: ' + runs(env).join(' '));
  assert.equal(skips(env).length, 0);
  assert.ok(usedMin(env) <= 81, 'used ' + usedMin(env).toFixed(1) + ' of 80 minutes');
  assert.ok(env.logRows().filter(r => r[1] === 'voice runs').length >= 14, 'the voice runs went on too: ' + out.voice);
});

test('an hourly run that finds a long voice run going gets its turn when that one is through', () => {
  const env = world({ old: 0 });
  env.ctx.__adv = (ms) => env.advance(ms);
  inCtx(env, "nwiVoiceRun_ = function (a) { if (nwiFmt_(new Date(a), 'mm') === '19') __adv(130000); };");
  const out = quiet(() => day(env, { hours: 6 }));
  assert.equal(out.turns, 6, 'each hour it was turned away');
  assert.equal(runs(env).length, 6, 'and still ran each hour');
  assert.ok(runs(env).every(t => /:2[1-3]$/.test(t)), runs(env).join(' '));
  assert.ok(!env.props.CONSOLIDATE_WAITS, 'the note is cleared');
  // Under a minute and a half of Google's 6 minutes left: it waits for the next voice run.
  env.props.CONSOLIDATE_WAITS = '1';
  const n = runs(env).length;
  quiet(() => inCtx(env, 'nwiConsolidatorTurn_(Date.now() - 260000)'));
  assert.equal(runs(env).length, n); assert.equal(env.props.CONSOLIDATE_WAITS, '1');
  quiet(() => inCtx(env, 'nwiConsolidatorTurn_(Date.now() - 20000)'));
  assert.equal(runs(env).length, n + 1);
});

test("a run by hand of the voice inbox has no limit of the day's", () => {
  const env = world({ old: 0 });
  env.props.NWI_VOICE_SECONDS = JSON.stringify({ day: '2026-11-29', seconds: 80 * 60 });
  let cap = null; env.ctx.__cap = (x) => { cap = x; };
  inCtx(env, 'nwiVoiceRun_ = function () { __cap(NWI_RUN_CAP_MS); };');
  quiet(() => env.run('runVoiceInbox'));
  assert.equal(cap, Infinity);
  cap = null; quiet(() => inCtx(env, "runVoiceInbox({ triggerUid: 't1' })"));
  assert.ok(cap <= 45000, 'a timed one is short: ' + cap);
  cap = null; quiet(() => inCtx(env, "runVoiceInbox({ triggerUid: 't1' })"));
  assert.equal(cap, null, 'and the next one within the hour waits');
  // "Check everything now" in the app still gets its run in the hours with short voice runs (an entry { item: 'run' } in brief:answers).
  env.props.NWI_VOICE_SECONDS = JSON.stringify({ day: '2026-11-29', seconds: 60 * 60 }); // the voice runs' part is used, the day's is not
  const timed = () => { cap = null; quiet(() => inCtx(env, "runVoiceInbox({ triggerUid: 't1' })")); return cap; };
  assert.ok(timed() <= 45000 && cap > 0, 'one short run'); assert.equal(timed(), null, 'then they wait');
  const n = runs(env).length;
  env.fsPut('brief_answers', { entries: [{ id: 'r1', at: new Date(Date.parse(inCtx(env, 'new Date().toISOString()')) - 60000).toISOString(), item: 'run', answer: 'now', u: 1 }] });
  env.fs.brief_answers.fields.key = { stringValue: 'brief:answers' };
  assert.equal(timed(), null, 'the voice run itself still waits'); assert.equal(runs(env).length, n + 1, 'the consolidator ran');
  timed(); assert.equal(runs(env).length, n + 1, 'once');
});

test("Drive costs an hour with nothing new two short calls: no run lists every file again", () => {
  const env = world({ old: 0, props: { CONSOLIDATE_DRIVE_SINCE: '2026-11-28T00:00:00Z' } });
  require('./drive-fake.js').installDrive(env); env.gd.setUp(); env.driveQueries.length = 0;
  quiet(() => env.go()); env.gd.calls.length = 0; quiet(() => env.go());
  assert.equal(env.driveQueries.filter(q => /google-apps.document/.test(q)).length, 0);
  // Since Dec 26, 2026 one of the two is the list of the recordings of the last three days (Recorder.gs), never an older one once everything is read.
  const recent = (c) => { const m = /^get files\?q=trashed = false and mimeType contains 'audio\/' and createdTime > '([^']+)'/.exec(decodeURIComponent(c)); return !!m && env.ctx.Date.now() - Date.parse(m[1]) < 3.2 * 86400000; };
  assert.ok(env.gd.calls.length <= 2 && env.gd.calls.every(c => /^get (?:changes|files\/root)/.test(c) || recent(c)), env.gd.calls.join(' | '));
});

test('when Google is much slower than usual, a run stops early enough to write the handoff and its line in the log (Dec 26, 3:20 PM: Google stopped it at 6 minutes)', () => {
  for (const slow of [1, 4, 10]) {
    const env = world({ old: 0, gemMs: 20000, props: { CONSOLIDATE_CLOSE: 'true' } }), went = env.ctx.__went; quiet(() => env.go()); env.advance(H); env.slow = slow; const n = runs(env).length;
    env.ctx.__went = (id) => { went(id); env.advance(8000 * slow); }; // writing the Doc itself, which this clock does not count otherwise
    for (let i = 0; i < 160; i++) env.write(`TEST line ${i} about the ${['garden', 'kitchen', 'roof', 'cellar'][i % 4]}: ` + 'what I did there today and what is left of it. '.repeat(20) + ` (from Nikhil's World, 8:${10 + i % 50} AM)`);
    const at = clock(env); quiet(() => env.run('runConsolidator')); const took = (clock(env) - at) / 1000;
    if (process.env.SHOW) process.stdout.write(slow + ' times: ' + Math.round(took) + ' s ' + runLines(env).pop()[5].slice(0, 300) + '\n');
    assert.ok(took < 345, `${slow} times: ${Math.round(took)} s`); assert.ok(runs(env).length > n, slow + ' times: the handoff was written'); assert.match(runLines(env).pop()[5], /^run: /);
  }
});

test('the run log has the seconds of every step, for the consolidator and once an hour for the voice runs', () => {
  const env = world({ old: 40 });
  quiet(() => day(env, { hours: 2 }));
  const r = runLines(env)[0][5];
  assert.match(r, /^run: [\d.]+ s; \d+ log rows; time: .*Older Brain Dump days \d+/); assert.match(r, /start \d/); assert.match(r, /\d+ sheet reads/);
  const v = env.logRows().filter(x => x[1] === 'voice runs');
  assert.equal(v.length, 1, 'one line for the first hour, written in the second');
  assert.match(v[0][5], /^time: Nov 29, 12 AM, 4 runs, \d+ s \(.*looking for recordings \d+/);
});

test('unseen Brain Dump lines are kept between runs: the doc is opened again only when it changed, and a private line is never kept', () => {
  const env = world({ old: 60, gemMs: 40000 });
  env.bd.children.push({ text: "private: TEST the attic key is under the blue pot (from Nikhil's World, 8:01 AM)", heading: 'NORMAL', attrs: {}, doc: env.bd });
  const all = [], go = () => { env.gemCalls.length = 0; quiet(() => env.go()); all.push(sent(env).join('\n')); return env.gemCalls.length; };
  assert.ok(go() > 0); assert.equal(env.opened[env.bd.id], 1);
  assert.ok(Object.values(env.cache).some(x => /greenhouse/.test(x.v)), 'the lines are kept');
  assert.ok(!Object.values(env.cache).some(x => /attic key/.test(x.v)), 'the private one is not');
  assert.ok(go() > 0); assert.equal(env.opened[env.bd.id], 1, 'the second run did not open it');
  env.bd.children.splice(1, 0, { text: "TEST a late greenhouse entry about tomatoes (from Nikhil's World, 9:00 AM)", heading: 'NORMAL', attrs: {}, doc: env.bd });
  env.drive.files[env.bd.id].updated = new Date(clock(env));
  go(); assert.equal(env.opened[env.bd.id], 2, 'it changed: read again');
  for (let i = 0; i < 4; i++) go();
  assert.ok(all.join('\n').includes('tomatoes'), 'the line added to it was read');
  for (let i = 1; i <= 60; i++) assert.equal(all.join('\n').split('entry number ' + i + ' ').length - 1, 1, 'line ' + i + ' was read once');
  assert.ok(env.rows().some(r => r.Went_To === 'ignored: private line'), 'and the private line was passed over when the doc was read');
});

test('lines kept under other rules of whose words they are count no more: after an install the doc is read again', () => {
  const env = world({ old: 200, gemMs: 40000 }), run = () => { env.gemCalls.length = 0; quiet(() => env.go()); return sent(env).join('\n'); };
  run(); run(); assert.equal(env.opened[env.bd.id], 1, 'the same rules: what was kept is used');
  const head = 'nwc-bd:' + env.bd.id, kept = JSON.parse(env.cache[head].v); assert.ok(kept.rules, 'what is kept says by which rules');
  env.cache[head].v = JSON.stringify({ ...kept, rules: 'the code before' });
  Object.keys(env.cache).filter(k => k.startsWith(head + ':')).forEach(k => { env.cache[k].v = env.cache[k].v.replace(/greenhouse/g, 'lighthouse'); });
  const read = run();
  assert.equal(env.opened[env.bd.id], 2, 'read again'); assert.match(read, /greenhouse/); assert.ok(!/lighthouse/.test(read), 'not from what the code before had kept');
  assert.equal(JSON.parse(env.cache[head].v).rules, kept.rules, 'and kept again under the rules of now');
  // The mark is made from the code itself: another rule, another mark.
  assert.equal(inCtx(env, 'NWC.scanRules = null; nwcScanRules_()'), kept.rules);
  assert.notEqual(inCtx(env, 'NWC.scanRules = null; NWC_AI_LINE = /^Answer:/; nwcScanRules_()'), kept.rules);
});

test('when a new part is made, lines from today and yesterday left in the part before it are read before the older backlog', () => {
  const env = world({ old: 0, gemMs: 0 });
  env.setBd([{ h: 'Saturday, Nov 28, 2026' }, "TEST yesterday I mended the red kite (from Nikhil's World, 9:00 PM)", { h: 'Tuesday, Nov 10, 2026' }]
    .concat(Array.from({ length: 60 }, (_, i) => 'TEST older greenhouse entry number ' + (i + 1) + " (from Nikhil's World, 8:00 AM)")));
  env.drive.files[env.bd.id].updated = new Date(Date.parse(MIDNIGHT) - 2 * H);
  env.write("TEST today I oiled the gate (from Nikhil's World, 12:05 AM)");
  quiet(() => env.go());
  const order = sent(env).map(t => (/oiled the gate/.test(t) ? 'today' : /red kite/.test(t) ? 'yesterday' : /greenhouse/.test(t) ? 'older' : 'x')).filter((x, i, a) => x !== a[i - 1]);
  assert.deepEqual(order, ['today', 'yesterday', 'older']);
});

test('dry-run rows: their plans come in one read, and rows whose doc cannot be read in time cost no other read', () => {
  const env = cEnv({ dry: true, now: '2026-11-29T22:30:00Z' }); quiet(() => env.setup());
  const wins = Array.from({ length: 30 }, (_, i) => 'I repaired garden chair number ' + (i + 1));
  env.say(/garden chair/, (user) => wins.filter(w => user.includes(w + ' ')).map(w => item({ kind: 'win', confidence: 0.9, quote: w, what: w })));
  env.setBd([{ h: TODAY }].concat(wins.map(w => 'TEST ' + w + " (from Nikhil's World, 9:00 AM)")));
  quiet(() => env.go());
  const waiting = () => env.rows().filter(r => r.Status === 'dry-run').length, n = waiting();
  assert.ok(n >= 25, 'planned: ' + n);
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  const reads = (from) => env.sheetCalls.slice(from).filter(c => c.method === 'get').map(c => decodeURIComponent(c.url));
  // As if there were no time left to read the doc.
  const room = env.ctx.NWC_SCAN_ROOM_MS; env.ctx.NWC_SCAN_ROOM_MS = 10 * MIN;
  let at = env.sheetCalls.length; quiet(() => env.go());
  let r = reads(at);
  assert.equal(waiting(), n, 'they wait');
  assert.equal(r.filter(u => /ranges=Log!L\d+/.test(u)).length, Math.ceil(n / 50), 'one read for the plans');
  assert.equal(r.filter(u => /Log!(?:I|L)\d+:[KL]\d+/.test(u) && !/batchGet/.test(u)).length, 0, 'and none for a single row');
  env.ctx.NWC_SCAN_ROOM_MS = room;
  at = env.sheetCalls.length; quiet(() => env.go());
  assert.equal(waiting(), 0, 'with time they are filed');
  r = reads(at);
  assert.ok(r.length <= n + 25, 'about one read a row (the check right before each write): ' + r.length + ' for ' + n + ' rows');
});

test('the Ledger is read in full once for a run of updates, and what the run wrote is in its copy', () => {
  const env = cEnv({ now: '2026-11-29T22:30:00Z' }); quiet(() => env.setup());
  env.setBd([{ h: TODAY }, "TEST the dentist moved my visit to Friday (from Nikhil's World, 9:00 AM)", "TEST the dentist wants the old x-rays too (from Nikhil's World, 9:10 AM)", "TEST renewed the passport today, it is done (from Nikhil's World, 9:20 AM)"]);
  env.say(/dentist moved/, [item({ kind: 'task_update', confidence: 0.95, quote: 'the dentist moved my visit to Friday', summary: 'Friday', match_tasks: ['Book the dentist'] }),
    item({ kind: 'task_update', confidence: 0.95, quote: 'the dentist wants the old x-rays too', summary: 'x-rays', match_tasks: ['Book the dentist'] }),
    item({ kind: 'done', confidence: 0.95, quote: 'renewed the passport today, it is done', summary: 'passport', match_tasks: ['Renew passport'] })]);
  const at = env.sheetCalls.length; quiet(() => env.go());
  const full = env.sheetCalls.slice(at).filter(c => /ranges=Ledger&ranges=Rules/.test(c.url)).length;
  assert.equal(full, 1, 'full reads: ' + full);
  const d = env.ledgerObjs().find(r => r.Parent_Task === 'Book the dentist'), p = env.ledgerObjs().find(r => r.Parent_Task === 'Renew passport');
  assert.match(d.Comments, /^old note\n.*moved my visit to Friday.*\n.*old x-rays too/s, 'both comments are there, the second under the first');
  assert.equal(p.Done, true); assert.match(p.Completed_At, /^2026-11-29 \d\d:\d\d$/);
});

test('both timers reserve the full six minutes before the first step, then keep only elapsed time', () => {
  for (const voice of [false, true]) {
    const env = world({ old: 0 }), key = voice ? 'NWI_VOICE_SECONDS' : 'CONSOLIDATE_USED';
    const first = voice ? 'nwiSortRun_' : 'nwcLoadLog_', old = env.ctx[first], snapshots = [];
    const read = () => JSON.parse(env.props[key]);
    env.props[key] = JSON.stringify({ day: '2026-11-29', seconds: 81, hour: '00', inHour: 3 });
    env.ctx[first] = function (...args) {
      snapshots.push(read());
      return old(...args);
    };
    const start = clock(env);
    quiet(() => inCtx(env, voice ? "runVoiceInbox({ triggerUid: 'clock' })" : 'runConsolidator()'));
    assert.ok(snapshots.length && snapshots.every(v => v.seconds === 441));
    if (voice) assert.equal(snapshots[0].inHour, 363);
    const elapsed = (clock(env) - start) / 1000;
    assert.ok(Math.abs(read().seconds - 81 - elapsed) < 0.25, key + ' charged ' + read().seconds);
    if (voice) assert.ok(Math.abs(read().inHour - 3 - elapsed) < 0.25);
  }
});

test('a turn after two minutes of voice work reserves only four more minutes. No negative refunds after midnight', () => {
  const env = world({ old: 0 }), old = env.ctx.nwcLoadLog_;
  env.props.CONSOLIDATE_WAITS = '1';
  let during;
  env.ctx.nwcLoadLog_ = function () { during = JSON.parse(env.props.CONSOLIDATE_USED).seconds; return old(); };
  quiet(() => inCtx(env, 'nwiConsolidatorTurn_(Date.now() - 120000)'));
  assert.ok(Math.abs(during - 240) < 0.2);
  assert.ok(JSON.parse(env.props.CONSOLIDATE_USED).seconds < 240);
  env.advance(D);
  inCtx(env, 'nwiAddVoiceSeconds_(15, 360); nwcAddUsed_(9, 360)');
  assert.equal(JSON.parse(env.props.NWI_VOICE_SECONDS).seconds, 15);
  assert.equal(JSON.parse(env.props.NWI_VOICE_SECONDS).inHour, 15);
  assert.equal(JSON.parse(env.props.CONSOLIDATE_USED).seconds, 9);
});

test('a run Google stops at 6 minutes in the older backlog has written the handoff Doc and counted its time', () => {
  const env = world({ old: 0 });
  lrow(env, { Bucket: '2. 🔥 THIS WEEK', Domain: 'Home', Parent_Task: 'TEST water the ferns', Step_Num: 'Step 1', Step_Action: 'Fill the can', Deadline: '2026-11-29' });
  const stop = new Error('Exceeded maximum execution time');
  // Google's stop runs nothing after it, not even the end of the script: the write at the end is not reached.
  inCtx(env, 'nwcRunBrainDumpOld_ = function () { __stop(); };');
  env.ctx.__stop = () => { env.advance(300000); env.ctx.nwcAddUsed_ = () => { throw stop; }; env.ctx.nwcInboxLog_ = () => { throw stop; }; throw stop; };
  quiet(() => { try { env.run('runConsolidator'); } catch (e) { /* stopped */ } });
  assert.match(handoffText(env), /TEST water the ferns/);
  assert.ok(JSON.parse(env.props.CONSOLIDATE_USED).seconds > 3, 'counted so far: ' + env.props.CONSOLIDATE_USED);
});

test('a short turn after voice does not restart the six-minute clock for the handoff', () => {
  const env = world({ old: 0 });
  let started = false;
  env.ctx.nwcHandoff_ = () => { started = true; env.advance(50000); };
  env.ctx.__voiceStart = clock(env) - 345000;
  quiet(() => inCtx(env, 'nwcRun_(true, 2000, __voiceStart)'));
  assert.equal(started, false);
  assert.match(runLines(env).pop()[5], /handoff.*wait/);
});

test('a slow question pass leaves the previous brief intact with time to log and release the lock', () => {
  const env = world({ old: 0 });
  quiet(() => env.run('runConsolidator'));
  const before = handoffText(env), was = env.ctx.nwcCheckQuestions_, writes = env.ctx.nwcBriefSend_;
  assert.ok(before);
  let sent = 0, expensive = 0, late = 0;
  env.ctx.nwcBriefSend_ = () => { sent++; };
  env.ctx.nwcCheckQuestions_ = () => { env.advance(209000); return []; };
  env.ctx.nwzAsks_ = () => {
    for (let i = 0; i < 30; i++) {
      env.ctx.nwcFsGet_('practice:log:fake' + i);
      env.advance(10000); expensive++;
    }
    return [];
  };
  env.ctx.nwpRun_ = () => { late++; };
  env.advance(H);
  const start = clock(env);
  quiet(() => env.run('runConsolidator'));
  assert.ok(clock(env) - start < 340000);
  assert.ok(expensive < 30);
  assert.equal(sent, 0); assert.equal(late, 0);
  assert.equal(handoffText(env), before);
  assert.match(runLines(env).pop()[5], /handoff.*wait/i);
  assert.ok(!env.props.CONSOLIDATE_IN_FLIGHT);
  env.ctx.nwcBriefSend_ = writes; env.ctx.nwcCheckQuestions_ = was;
  env.ctx.nwzAsks_ = () => [];
  env.advance(H); quiet(() => env.run('runConsolidator'));
  assert.equal(late, 1, 'the next hour had a fresh clock and acquired the lock');
});

test('a failed final log leaves the warning and releases the lock for the next run', () => {
  const env = world({ old: 0 }), log = env.ctx.nwcInboxLog_;
  env.ctx.nwcInboxLog_ = () => { throw Error('log unavailable'); };
  assert.throws(() => quiet(() => env.run('runConsolidator')), /log unavailable/);
  assert.ok(env.props.CONSOLIDATE_IN_FLIGHT);
  env.ctx.nwcInboxLog_ = log;
  env.advance(H); quiet(() => env.run('runConsolidator'));
  assert.match(runLines(env).pop()[5], /previous run has no confirmed finish/);
  assert.ok(!env.props.CONSOLIDATE_IN_FLIGHT);
});

test('a previous hard stop is reported once by phase without replaying or advancing a cursor', () => {
  const env = world({ old: 0 });
  env.props.CONSOLIDATE_IN_FLIGHT = JSON.stringify({ start: clock(env) - H, phase: 'handoff Doc' });
  quiet(() => env.run('runConsolidator'));
  assert.match(runLines(env).pop()[5], /previous run.*handoff Doc/);
  assert.ok(!env.props.CONSOLIDATE_IN_FLIGHT);
  env.advance(H); quiet(() => env.run('runConsolidator'));
  assert.doesNotMatch(runLines(env).pop()[5], /previous run.*handoff Doc/);
});

test('a run by hand takes nothing from the day\'s time: Google\'s daily limit is for runs a timer starts', () => {
  const env = world({ old: 40 }), before = env.props.CONSOLIDATE_USED || '';
  quiet(() => env.run('consolidateNow'));
  assert.equal(env.props.CONSOLIDATE_USED || '', before, 'not counted');
  quiet(() => env.run('runConsolidator'));
  assert.ok(JSON.parse(env.props.CONSOLIDATE_USED).seconds > 3, 'the timed run is counted');
});

test('voice: folders where everything is done are left alone; a new recording, a late part of today\'s and one that comes days late are found', () => {
  const env = world({ old: 0 });
  const looks = [];
  const get = env.ctx.DriveApp.getFolderById; env.ctx.DriveApp.getFolderById = function (id) { looks.push(id); return get.apply(this, arguments); };
  const list = () => { looks.length = 0; return JSON.parse(inCtx(env, 'JSON.stringify(nwiListReclyAudio_().map(function (f) { return f.name.slice(0, 13); }).sort())')); };
  list(); env.advance(15 * MIN); list();
  const resting = looks.filter(id => /^fo2026/.test(id)).length;
  assert.ok(resting <= 1, 'folders opened in a quiet run: ' + resting + ' (it was 20)');
  env.rec(clock(env) - 5 * MIN); env.advance(10 * MIN);
  assert.equal(list().length, 1, 'a new recording is found in the next run');
  const old = Object.values(env.drive.files).find(f => /^20261125T/.test(f.name)); // four days old, done long ago
  env.addFile({ name: old.name.replace('_p001', '_p002'), mime: 'audio/mp4', size: 4000, parent: old.parent, updated: new Date(clock(env)), created: new Date(clock(env)) });
  env.advance(61 * MIN);
  assert.ok(list().includes('20261125T' + old.name.slice(9, 13)), 'a part that reaches Drive days late is found within the hour');
});

test('the Brain Dump parts are looked up by name once an hour, and a full part still gets its next one at once', () => {
  const env = world({ old: 0 }), A = env.ctx.DriveApp, byName = A.getFilesByName; let n = 0;
  A.getFilesByName = function () { n++; return byName.apply(this, arguments); };
  const run = () => { n = 0; return JSON.parse(quiet(() => inCtx(env, 'JSON.stringify(nwiBdEnsureDocs_())'))); };
  run(); assert.ok(n >= 3); run(); assert.equal(n, 0, 'known: no name is looked up');
  env.props.BD_PART_CHARS = '200'; env.write('TEST ' + 'long line '.repeat(40)); env.advance(60000);
  assert.deepEqual(run(), ['Brain Dump Nov 2026 part 3']);
});

// ── From a review of the whole code (Codex, Dec 26, 2026): each of these had gone wrong with made-up entries ──
test("review 45.1: the recovery step takes no more time than the run has left", () => {
  const e=world({props:{NW_RECOVERY_FOLDER_ID:'folder'}})
  const room=inCtx(e,`
    var took=0
    nwiVoiceRoom_=()=>({s:10,light:true})
    nwrOne_=()=>{ took=NWI_DEADLINE-Date.now() }
    nwiSortRun_=nwiVoiceRun_=nwiArchiveLog_=
      nwiAskedRun_=nwiBdSendRun_=nwiBackfillStep_=()=>{}
    runVoiceInbox({triggerUid:'t'})
    took
  `)
  assert.ok(room<=10000)
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
