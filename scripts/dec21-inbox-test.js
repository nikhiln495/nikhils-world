// Dec 21, 2026 build (NW Inbox side): predictions keep evolving after their first outcome, worries are spoken as a tag and typed
// worry: lines become actionable, and the dry-run backlog is previewed, batched and checked before it is filed.
// Run: NODE_PATH=$(npm root -g) node scripts/dec21-inbox-test.js
// Every Google service is mocked (scripts/consolidate-test.js and scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const { cEnv, item } = require('./consolidate-test');
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', e.message.split('\n').slice(0, 6).join(' | ')); failed++; }
}
const DAY = 'Sunday, Nov 29, 2026';
const KEY = 'practice_log_2026_11_26';
const pred = (extra = {}) => ({ id: 'p_train', practiceId: 'prediction-log', at: '2026-11-26T18:00:00Z', time: '09:00', source: 'manual',
  prediction: 'TEST I will miss the train to the city', before: 7, tags: ['train'],
  outcome: 'TEST I caught it with a minute to spare', result: "didn't", after: 4, outcomeAt: '2026-11-26T22:00:00Z',
  outcomeVoice: { file: 'TESTFILE', memoAt: '2026-11-26T22:00:00Z', quote: 'TEST I caught it with a minute to spare' }, ...extra });
// The fake model answers with every listed item whose quote is in the text it was given (one call can hold several paragraphs).
const sayAll = (env, items) => env.say(/[\s\S]/, (user) => items.filter(i => (user.split('<<<CONTENT')[1] || user).includes(i.quote)));
const live = (env) => (env.fsVal(KEY).entries.find(e => e.id === 'p_train').updates || []).filter(u => !u.deleted);

test('acceptance: fear later, a consequence, a correction and someone else\'s number, all on one prediction', () => {
  const env = cEnv().setup();
  env.fsPut(KEY, { date: '2026-11-26', entries: [pred()] });
  env.setBd([{ h: DAY },
    "TEST thinking about the train again, my fear about it is down to a 2 now (from Nikhil's World, 9:00 AM)",
    "TEST because of the rush I missed the train home later, honestly that was a 0, no big deal (from Nikhil's World, 10:00 AM)",
    "TEST correction: missing the train home was more like a 3, not a 0 (from Nikhil's World, 11:00 AM)"]);
  env.addMail({ from: 'Pat <pat@friend.example>', subject: 'trains', body: 'TEST For me missing a train is a 9 out of 10, awful.' });
  sayAll(env, [
    item({ kind: 'outcome', confidence: 0.9, quote: 'For me missing a train is a 9 out of 10, awful.', prediction_ids: ['p_train'], after: 9, consequences: [{ text: 'missing a train', severity: 9 }] }),
    item({ kind: 'outcome', confidence: 0.9, quote: 'my fear about it is down to a 2 now', prediction_ids: ['p_train'], after: 2 }),
    item({ kind: 'outcome', confidence: 0.9, quote: 'because of the rush I missed the train home later, honestly that was a 0', prediction_ids: ['p_train'],
      consequences: [{ text: 'I missed the train home later', severity: 0 }] }),
    item({ kind: 'outcome', confidence: 0.9, quote: 'missing the train home was more like a 3, not a 0', prediction_ids: ['p_train'],
      consequences: [{ text: 'missed the train home', severity: 3 }], correct_field: 'severity', correct_value: 3 })]);
  env.go();
  const e = env.fsVal(KEY).entries.find(x => x.id === 'p_train');
  const ups = live(env);
  assert.equal(env.fsVal(KEY).entries.filter(x => /prediction/.test(x.practiceId)).length, 1, 'still one prediction');
  assert.equal(e.outcome, 'TEST I caught it with a minute to spare'); assert.equal(e.result, "didn't"); assert.equal(e.after, 4); assert.equal(e.before, 7);
  assert.equal(e.outcomeAt, '2026-11-26T22:00:00Z');
  const fear = ups.find(u => u.fear !== undefined), cons = ups.find(u => u.consequences && !u.corrects), fix = ups.find(u => u.corrects);
  assert.equal(fear.fear, 2, 'fear now 2');
  assert.equal(cons.consequences[0].severity, 0, 'a typed 0 is kept');
  assert.deepEqual([fix.corrects.update, fix.corrects.field, fix.corrects.from, fix.corrects.to], [cons.id, 'severity', 0, 3], 'the correction keeps both values');
  assert.ok(!ups.some(u => u.fear === 9) && !ups.some(u => (u.consequences || []).some(c => c.severity === 9)), "someone else's 9/10 never becomes his");
  assert.ok(!ups.some(u => u.source.kind === 'email'), 'a message with only someone else\'s number and no news of what happened adds nothing');
  assert.ok(ups.every(u => u.quote && u.happenedAt && u.at && u.source.kind), 'each update keeps its words, times and source');
  assert.equal(e.consequence, 'I missed the train home later', 'a blank first consequence is filled from the first one');
  const n = ups.length;
  env.go();
  assert.equal(live(env).length, n, 'a second run adds nothing (stable ids)');
});

test('an outcome replayed after its prediction got an outcome by hand becomes an update, and the dry run writes nothing', () => {
  const env = cEnv({ dry: true }).setup();
  env.fsPut(KEY, { date: '2026-11-26', entries: [pred({ outcome: undefined, result: undefined, after: undefined, outcomeAt: undefined, outcomeVoice: undefined })] });
  env.setBd([{ h: DAY }, "TEST I made the train but missed my stop because of it (from Nikhil's World, 9:00 AM)"]);
  env.say(/missed my stop/, [item({ kind: 'outcome', confidence: 0.9, quote: 'I made the train but missed my stop because of it', prediction_ids: ['p_train'],
    outcome: 'I made the train but missed my stop because of it', result: "didn't", consequences: [{ text: 'missed my stop', severity: null }] })]);
  env.go();
  assert.equal(env.firestoreWrites(), 0, 'the dry run writes nothing');
  const doc = env.fsVal(KEY); doc.entries[0] = Object.assign(doc.entries[0], { outcome: 'TEST typed by hand: made it', result: "didn't", outcomeAt: '2026-11-29T20:00:00Z' });
  env.fsPut(KEY, doc);
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  const e = env.fsVal(KEY).entries[0];
  assert.equal(e.outcome, 'TEST typed by hand: made it', 'his own outcome stays');
  assert.equal(live(env).length, 1, 'the replayed evidence is one later update');
  assert.equal(live(env)[0].consequences[0].text, 'missed my stop');
});

test('a spoken "Worry," is a tag; the Brain Dump line starts with worry:', () => {
  const env = cEnv().setup();
  assert.equal(env.ctx.nwiSpokenTag_(['Worry, what if I miss the train?']), 'worry');
  const t = env.ctx.nwiBrainDumpText_(new Date('2026-11-29T18:00:00Z'), 'worry', ['Worry, what if I miss the train?'], false, 'doc1');
  assert.ok(/^worry: what if I miss the train\? \(voice, /.test(t), t);
});

test('a worry: line typed in the Doc becomes one worry the app can mark addressed; an app worry and an addressed line are left alone', () => {
  const env = cEnv().setup();
  env.setBd([{ h: DAY }, 'worry: TEST the ferry will be full', 'worry: TEST the bridge is icy - ADDRESSED']);
  env.say(/ferry will be full/, [item({ kind: 'worry', confidence: 0.9, quote: 'the ferry will be full' }), item({ kind: 'prediction', confidence: 0.9, quote: 'the ferry will be full', prediction: 'the ferry will be full' })]);
  env.say(/bridge is icy/, [item({ kind: 'worry', confidence: 0.9, quote: 'the bridge is icy' })]);
  env.go();
  const caps = (env.fsVal('dump_captures_2026_11') || { entries: [] }).entries.filter(c => /worry:/.test(c.tag));
  assert.equal(caps.length, 1, JSON.stringify(caps));
  const c = caps[0];
  assert.deepEqual([c.status, c.text, c.docPara, c.docBody, c.sentParas[0]], ['sent', 'TEST the ferry will be full', 'worry: TEST the ferry will be full', 'TEST the ferry will be full', 'worry: TEST the ferry will be full']);
  assert.ok(env.rows().some(r => r.Kind === 'prediction' && /prediction/.test(r.Went_To)), 'its prediction is filed too');
  assert.ok(!env.rows().some(r => /bridge is icy/.test(r.Quote)), 'the addressed line is not read again');
  env.go();
  assert.equal((env.fsVal('dump_captures_2026_11').entries || []).filter(x => /worry:/.test(x.tag)).length, 1, 'once only');
});

test('previewReplay writes only its tab; duplicates and an assistant offer are flagged; live replay goes in batches', () => {
  const env = cEnv({ dry: true }).setup();
  env.ctx.NWC_RUN_ADDRESSED_CHECK = false; // dry-run rows as runs before Dec 22, 2026 made them (a run now checks the offer at once)
  const win = item({ kind: 'win', confidence: 0.9, quote: 'I finally fixed the bike chain myself', what: 'I finally fixed the bike chain myself' });
  const offer = item({ kind: 'task', confidence: 0.9, quote: "share the receipt and I'll figure out the refund and draft whatever you need", title: 'Share the receipt', steps: [{ action: 'Share the receipt' }] });
  sayAll(env, [win, offer]);
  const A = "TEST I finally fixed the bike chain myself (from Nikhil's World, 9:00 AM)";
  env.setBd([{ h: DAY }, A]);
  env.go();
  env.setBd([{ h: DAY }, A, "TEST again: I finally fixed the bike chain myself (from Nikhil's World, 9:30 AM)",
    "TEST share the receipt and I'll figure out the refund and draft whatever you need (from Nikhil's World, 10:00 AM)"]);
  env.go();
  const dry = env.rows().filter(r => r.Status === 'dry-run');
  assert.equal(dry.length, 3, 'three dry-run plans → ' + dry.map(r => r.Kind + ':' + r.Quote).join(' | '));
  const fsBefore = env.firestoreWrites(), ledgerBefore = env.ledgerWrites().length, statuses = env.rows().map(r => r.Status).join();
  env.run('previewReplay');
  const tab = env.tab('Replay_Preview');
  assert.equal(env.firestoreWrites(), fsBefore); assert.equal(env.ledgerWrites().length, ledgerBefore);
  assert.equal(env.rows().map(r => r.Status).join(), statuses, 'no log row changed');
  assert.equal(tab.length, 3, 'one preview row per dry-run row');
  assert.ok(tab.some(r => r['Would be'] === 'would file' && r.Kind === 'win'), 'the first win would be filed → ' + JSON.stringify(tab));
  assert.ok(tab.some(r => r['Would be'] === 'ignored' && /same words/.test(r['What and why'])), 'the copy is named as already planned');
  assert.ok(tab.some(r => r['Would be'] === 'check' && /someone talking to you/.test(r['What and why'])), 'the assistant offer waits for a check');
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.props.CONSOLIDATE_REPLAY_BATCH = '1';
  env.go();
  assert.equal(env.rows().filter(r => r.Status === 'dry-run').length, 2, 'one row a run with a batch of 1');
  env.props.CONSOLIDATE_REPLAY_BATCH = '40';
  env.go();
  assert.equal(env.rows().filter(r => r.Status === 'dry-run').length, 0, 'the rest on the next run');
  const wins = (env.fsVal('practice_joy_2026_11') || { entries: [] }).entries.filter(j => /bike chain/.test(j.what) && !j.deleted);
  assert.equal(wins.length, 1, 'the win is filed once → ' + wins.length);
  assert.ok(!env.ledgerWrites().some(w => /refund|receipt/i.test(String(w.value))), 'the offer did not become a Ledger task');
});

test('previewReplay of a long backlog goes in parts: the next run continues, adds to the tab and still names a copy', () => {
  const env = cEnv({ dry: true }).setup();
  env.ctx.NWC_RUN_ADDRESSED_CHECK = false; // dry-run rows as runs before Dec 22, 2026 made them
  const win = item({ kind: 'win', confidence: 0.9, quote: 'I finally fixed the bike chain myself', what: 'I finally fixed the bike chain myself' });
  const offer = item({ kind: 'task', confidence: 0.9, quote: "share the receipt and I'll figure out the refund and draft whatever you need", title: 'Share the receipt', steps: [{ action: 'Share the receipt' }] });
  sayAll(env, [win, offer]);
  const A = "TEST I finally fixed the bike chain myself (from Nikhil's World, 9:00 AM)";
  env.setBd([{ h: DAY }, A]);
  env.go();
  env.setBd([{ h: DAY }, A, "TEST again: I finally fixed the bike chain myself (from Nikhil's World, 9:30 AM)",
    "TEST share the receipt and I'll figure out the refund and draft whatever you need (from Nikhil's World, 10:00 AM)"]);
  env.go();
  assert.equal(env.rows().filter(r => r.Status === 'dry-run').length, 3);
  const fsBefore = env.firestoreWrites(), ledgerBefore = env.ledgerWrites().length, statuses = env.rows().map(r => r.Status).join();
  const decide = env.ctx.nwcDecide_;
  env.ctx.nwcDecide_ = function () { env.advance(300000); return decide.apply(this, arguments); }; // one row takes 5 minutes
  const first = env.run('previewReplay');
  assert.ok(/part done/.test(String(first)) && /Run previewReplay again/.test(String(first)), 'it says to run it again → ' + first);
  assert.equal(env.tab('Replay_Preview').length, 1, 'the first part is in the tab');
  env.ctx.nwcDecide_ = decide;
  const second = env.run('previewReplay');
  const tab = env.tab('Replay_Preview');
  assert.ok(/all parts/.test(String(second)), 'the second part finishes → ' + second);
  assert.equal(tab.length, 3, 'one row per dry-run row across both parts → ' + JSON.stringify(tab));
  assert.equal(new Set(tab.map(r => r['Log row'])).size, 3, 'no row twice');
  assert.ok(tab.some(r => r['Would be'] === 'ignored' && /same words/.test(r['What and why'])), 'the copy in the second part is still named');
  assert.ok(tab.some(r => r['Would be'] === 'check' && /someone talking to you/.test(r['What and why'])), 'the offer waits for a check');
  assert.equal(env.firestoreWrites(), fsBefore); assert.equal(env.ledgerWrites().length, ledgerBefore);
  assert.equal(env.rows().map(r => r.Status).join(), statuses, 'no log row changed');
  assert.ok(!env.props.REPLAY_PREVIEW_STATE_GEN, 'nothing left to continue once every row is in');
  env.run('previewReplay');
  assert.equal(env.tab('Replay_Preview').length, 3, 'a new preview replaces the tab');
});

test('a row whose Brain Dump doc is not read yet waits for the next part when the run is short of time (the read took 97 s live)', () => {
  const env = cEnv({ dry: true }).setup();
  const a = item({ kind: 'win', confidence: 0.9, quote: 'I finally fixed the bike chain myself', what: 'I finally fixed the bike chain myself' });
  const b = item({ kind: 'win', confidence: 0.9, quote: 'I cooked dinner for the whole family tonight', what: 'I cooked dinner for the whole family tonight' });
  sayAll(env, [a, b]);
  env.setBd([{ h: DAY }, "TEST I finally fixed the bike chain myself (from Nikhil's World, 9:00 AM)",
    "TEST I cooked dinner for the whole family tonight (from Nikhil's World, 9:30 AM)"]);
  env.go();
  assert.equal(env.rows().filter(r => r.Status === 'dry-run').length, 2);
  const decide = env.ctx.nwcDecide_;
  let calls = 0;
  // After the first row, 3 minutes have gone and the doc's reading is gone (as in a new run): the second row must not start a read.
  env.ctx.nwcDecide_ = function () { calls++; const res = decide.apply(this, arguments); env.advance(180000); env.ctx.NWC.bdEvidence = null; return res; };
  const first = env.run('previewReplay');
  assert.equal(calls, 1, 'the second row is not decided this part');
  assert.ok(/part done/.test(String(first)) && /1 left/.test(String(first)), 'it says one row is left → ' + first);
  assert.equal(env.tab('Replay_Preview').length, 1);
  assert.ok(!env.tab('Replay_Preview').some(r => r['Would be'] === 'waits'), 'the row is left for the next part, not marked waits');
  env.ctx.nwcDecide_ = decide;
  const second = env.run('previewReplay');
  assert.ok(/all parts/.test(String(second)), second);
  assert.equal(env.tab('Replay_Preview').length, 2, 'the second row is in the next part');
  assert.equal(new Set(env.tab('Replay_Preview').map(r => r['Log row'])).size, 2);
});

test('what the replay rows need from a Brain Dump doc is kept between runs, and read again once the doc changes (the Nov doc took 4 min)', () => {
  const env = cEnv({ dry: true }).setup();
  const a = item({ kind: 'win', confidence: 0.9, quote: 'I finally fixed the bike chain myself', what: 'I finally fixed the bike chain myself' });
  const b = item({ kind: 'win', confidence: 0.9, quote: 'I cooked dinner for the whole family tonight', what: 'I cooked dinner for the whole family tonight' });
  sayAll(env, [a, b]);
  env.setBd([{ h: DAY }, "TEST I finally fixed the bike chain myself (from Nikhil's World, 9:00 AM)",
    "TEST I cooked dinner for the whole family tonight (from Nikhil's World, 9:30 AM)"]);
  env.go();
  const store = {}, puts = [];
  env.ctx.CacheService = { getScriptCache: () => ({
    get: (k) => (k in store ? store[k] : null),
    getAll: (ks) => { const o = {}; ks.forEach(k => { if (k in store) o[k] = store[k]; }); return o; },
    putAll: (o, s) => { puts.push(s); Object.assign(store, o); } }) };
  let updated = 1000, opened = 0;
  const getFile = env.ctx.DriveApp.getFileById, open = env.ctx.DocumentApp.openById;
  env.ctx.DriveApp.getFileById = (id) => { try { const f = getFile(id); if (f) return Object.assign({}, f, { getLastUpdated: () => new Date(updated) }); } catch (e) {} return { getLastUpdated: () => new Date(updated) }; };
  env.ctx.DocumentApp.openById = function (id) { opened++; return open.apply(this, arguments); };
  const first = env.run('previewReplay');
  assert.ok(/all parts|2 dry-run/.test(String(first)), first);
  const firstOpens = opened;
  assert.ok(firstOpens >= 1, 'the first run reads the doc');
  assert.ok(puts.length >= 1 && puts.every(s => s > 0 && s <= 21600), 'the kept copy expires within the cache limit');
  assert.ok(Object.values(store).every(v => String(v).length <= 24000), 'each cached piece is under the size limit');
  const kept = Object.keys(store).filter(k => /^nwc-ev:[^:]+:\d+$/.test(k)).map(k => store[k]).join('');
  assert.ok(kept.includes('bike chain'), 'the kept copy holds the lines the rows rest on');
  opened = 0;
  const second = env.run('previewReplay');
  assert.equal(opened, 0, 'a later run decides from the kept copy without reading the doc → ' + second);
  assert.equal(env.tab('Replay_Preview').filter(r => r['Would be'] === 'would file').length, 2, 'both rows still decided the same way');
  updated = 2000; opened = 0;
  env.run('previewReplay');
  assert.ok(opened >= 1, 'an edit to the doc means it is read again');
  for (const k of Object.keys(store)) if (/^nwc-ev:[^:]+$/.test(k)) store[k] = JSON.stringify({ stamp: '2000', n: 9 });
  opened = 0;
  env.run('previewReplay');
  assert.ok(opened >= 1, 'a kept copy with a missing piece is not used');
});

test('a row that waits for its Brain Dump doc does not stop the rows after it whose doc is read (the backlog switches docs)', () => {
  const env = cEnv({ dry: true }).setup();
  const a = item({ kind: 'win', confidence: 0.9, quote: 'I finally fixed the bike chain myself', what: 'I finally fixed the bike chain myself' });
  const b = item({ kind: 'win', confidence: 0.9, quote: 'I cooked dinner for the whole family tonight', what: 'I cooked dinner for the whole family tonight' });
  const c = item({ kind: 'win', confidence: 0.9, quote: 'I swept the whole garage before lunch', what: 'I swept the whole garage before lunch' });
  sayAll(env, [a, b, c]);
  env.setBd([{ h: DAY }, "TEST I finally fixed the bike chain myself (from Nikhil's World, 9:00 AM)",
    "TEST I cooked dinner for the whole family tonight (from Nikhil's World, 9:30 AM)",
    "TEST I swept the whole garage before lunch (from Nikhil's World, 9:45 AM)"]);
  env.go();
  assert.equal(env.rows().filter(r => r.Status === 'dry-run').length, 3);
  const decide = env.ctx.nwcDecide_, addressed = env.ctx.nwcAddressedToHim_;
  let kept = null, seenRows = 0;
  // After the first row, 3 minutes go and its doc's reading is put aside: the second row has no time to read it. Before the third row
  // the reading is back (as if the third row's doc were one already read this run): the third row is decided in this part.
  env.ctx.nwcDecide_ = function () { const res = decide.apply(this, arguments); if (!kept) { env.advance(180000); kept = env.ctx.NWC.bdEvidence; env.ctx.NWC.bdEvidence = null; } return res; };
  env.ctx.nwcAddressedToHim_ = function () { if (++seenRows === 3) env.ctx.NWC.bdEvidence = kept; return addressed.apply(this, arguments); };
  const first = env.run('previewReplay');
  assert.ok(/part done/.test(String(first)) && /1 left/.test(String(first)), 'one row is left → ' + first);
  const firstRows = env.tab('Replay_Preview').map(r => String(r['Log row']));
  assert.equal(firstRows.length, 2, 'the first and third rows are in the first part → ' + firstRows.join(','));
  env.ctx.nwcDecide_ = decide; env.ctx.nwcAddressedToHim_ = addressed;
  const second = env.run('previewReplay');
  assert.ok(/all parts/.test(String(second)), second);
  const all = env.tab('Replay_Preview').map(r => String(r['Log row']));
  assert.equal(all.length, 3, 'the row that waited is in the next part → ' + all.join(','));
  assert.equal(new Set(all).size, 3);
});

test('previewReplay reads no Correct_To cell per row, and a Sheets 429 is sent again after 20 s (Sheets allows 60 reads a minute)', () => {
  const env = cEnv({ dry: true }).setup();
  const a = item({ kind: 'win', confidence: 0.9, quote: 'I finally fixed the bike chain myself', what: 'I finally fixed the bike chain myself' });
  const b = item({ kind: 'win', confidence: 0.9, quote: 'I cooked dinner for the whole family tonight', what: 'I cooked dinner for the whole family tonight' });
  sayAll(env, [a, b]);
  env.setBd([{ h: DAY }, "TEST I finally fixed the bike chain myself (from Nikhil's World, 9:00 AM)",
    "TEST I cooked dinner for the whole family tonight (from Nikhil's World, 9:30 AM)"]);
  env.go();
  const base = env.route; let busy = 1;
  env.route = (c) => (busy && /sheets\.googleapis\.com/.test(c.url) && /properties\.title/.test(c.url) ? (busy--, { code: 429, body: { error: { message: 'Quota exceeded' } } }) : base(c));
  const f0 = env.log.fetches.length, s0 = env.log.sleeps.length;
  const out = env.run('previewReplay');
  const calls = env.log.fetches.slice(f0).map(c => decodeURIComponent(c.url));
  assert.ok(!calls.some(u => /Log!I\d+:K\d+/.test(u)), 'no per-row read of Correct_To → ' + calls.filter(u => /Log!I/.test(u)).join(' '));
  assert.deepEqual(env.log.sleeps.slice(s0), [20000], 'one wait of 20 s after the 429');
  assert.ok(/Replay preview of 2 dry-run rows/.test(String(out)), out);
  assert.equal(env.tab('Replay_Preview').length, 2);
  env.route = base;
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
