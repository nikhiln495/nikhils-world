// Dec 22, 2026 build, part 5 (NW Inbox): nothing is filed twice from one recording (Recly's own transcript files, the same file by hand
// and through Recly, a copy in another format, its transcript in another Doc); an answer from Gemini that is cut off leaves one check row
// instead of stopping the run; every waiting Brain Dump line goes in one run; the time zone follows the date of the thing read; the walk
// through every Recly folder runs once an hour; worries typed in the app are not held when they are about work; task rows get a first
// movement and mark guessed minutes.
// Run: NODE_PATH=$(npm root -g) node scripts/dec22-repeats-test.js
// Every Google service is mocked. Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item, taskItem } = require('./consolidate-test');
const { sortEnv, cloudEnv, makeEnv, AUTO_DOC } = require('./inbox-test');
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', e.message.split('\n').slice(0, 7).join(' | ')); failed++; }
}
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
const TRIP = JSON.stringify([{ from: '2026-12-18', tz: 'Asia/Kolkata' }, { from: '2027-03-05', tz: 'America/Anchorage' }]);
const MEMO = 'Speaker 1: Remember the blue tent for the lake trip, and ask the neighbor if the canoe is free on Saturday, because the weather looks good and I would like to go early in the morning before it gets windy.';

// ── Time zone by date ──
test('the zone is the one he was in on that day: Alaska before the trip, India during it, Alaska after it', () => {
  const env = makeEnv({ now: '2026-12-22T06:00:00Z', props: { TZ_SCHEDULE: TRIP } });
  const tz = (x) => inCtx(env, `nwiTz_(${x})`);
  assert.equal(tz(''), 'Asia/Kolkata');
  assert.deepEqual(["'2026-12-17'", "'2026-12-18'", "'2027-03-04'", "'2027-03-05'"].map(tz), ['America/Anchorage', 'Asia/Kolkata', 'Asia/Kolkata', 'America/Anchorage']);
  assert.deepEqual(["new Date('2026-12-17T18:00:00Z')", "new Date('2026-12-17T19:00:00Z')"].map(tz), ['America/Anchorage', 'Asia/Kolkata'], 'it changes at midnight in India');
  assert.equal(inCtx(env, "nwiFmt_(new Date('2026-12-22T03:53:00Z'), 'yyyy-MM-dd HH:mm')"), '2026-12-22 09:23');
  assert.equal(inCtx(env, "nwiFmt_(new Date('2026-12-10T18:00:00Z'), 'yyyy-MM-dd HH:mm')"), '2026-12-10 09:00');
});
test('an older line read after the flight keeps its Alaska time, and a line typed in India gets its India time', () => {
  const env = cEnv({ now: '2026-12-22T06:00:00Z', props: { TZ_SCHEDULE: TRIP } }).setup();
  const w = (quote) => item({ kind: 'win', confidence: 0.9, quote, what: quote });
  env.say(/TEST (?:waxed|found)/, [w('waxed the old sled'), w('found the good mangoes')]); // both lines are read in one call
  const h = (text) => ({ text, heading: 'HEADING1' });
  env.newDoc('Brain Dump Dec 2026', [h('Tuesday, Dec 22, 2026'), "TEST found the good mangoes (from Nikhil's World, 9:07 AM)", h('Thursday, Dec 10, 2026'), "TEST waxed the old sled (from Nikhil's World, 9:07 AM)"], { owner: 'me@x.com' });
  env.go(); env.go();
  const at = (re) => (env.fsVal('practice_joy_2026_12') || { entries: [] }).entries.filter(e => re.test(e.what)).map(e => e.at);
  assert.deepEqual(at(/mangoes/), ['2026-12-22T03:37:00.000Z']);
  assert.deepEqual(at(/sled/), ['2026-12-10T18:07:00.000Z']);
});

// ── An answer that is cut off ──
const cut = (env, re, times) => {
  const real = env.gemReply; let n = 0;
  env.gemReply = (c) => {
    const text = c.body.contents[0].parts.map(p => p.text || '').join('\n').split('<<<CONTENT')[1] || '';
    if (!re.test(text) || n >= times) return real(c);
    n++; real(c);
    return { code: 200, body: { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"items": [{"kind": "win", "quo' }] } }] } };
  };
};
test('an answer that is cut off is asked for once more, with room for a longer one, and then filed as usual', () => {
  const env = cEnv().setup();
  env.addMail({ id: 'm1', from: 'Nikhil <me@x.com>', body: 'I finally repaired the porch swing.' });
  env.say(/porch swing/, [item({ kind: 'win', confidence: 0.9, quote: 'I finally repaired the porch swing', what: 'repaired the porch swing' })]);
  cut(env, /porch swing/, 1);
  env.go();
  assert.deepEqual(env.gemCalls.map(c => c.body.generationConfig.maxOutputTokens), [8192, 32768]);
  assert.ok(env.rows().some(r => /porch swing/.test(r.Quote) && r.Status === 'filed'));
});
test('an answer that cannot be read twice leaves one check row, and everything after it is still read, once', () => {
  const env = cEnv().setup(), now = Date.parse('2026-11-29T22:00:00Z');
  env.addMail({ id: 'm1', from: 'Nikhil <me@x.com>', body: 'A very long story about the porch swing.', internalDate: now - 60000 });
  env.addMail({ id: 'm2', from: 'Nikhil <me@x.com>', body: 'I finally planted the winter garlic.', internalDate: now });
  env.say(/winter garlic/, [item({ kind: 'win', confidence: 0.9, quote: 'I finally planted the winter garlic', what: 'planted the winter garlic' })]);
  cut(env, /porch swing/, 99);
  env.go();
  const held = env.rows().filter(r => /porch swing/.test(r.Quote));
  assert.equal(held.length, 1); assert.equal(held[0].Status, 'check'); assert.match(held[0].Went_To, /could not be read/);
  assert.ok(env.rows().some(r => /winter garlic/.test(r.Quote) && r.Status === 'filed'), 'the next mail is read in the same run');
  const n = env.gemCalls.length; env.go();
  assert.equal(env.gemCalls.length, n, 'nothing is asked for again');
});

test('wins on separately numbered objects are filed, repeated mail is skipped, an uncertain edit waits', () => {
  const env = cEnv().setup(), now = Date.parse('2026-11-29T22:00:00Z');
  const words = ['I finished the border of panel number 4.', 'I finished the border of panel number 40.'];
  [...words, words[0], 'I finished the border of panel number 4 yesterday.'].forEach((quote, i) => {
    env.addMail({ id: 'border' + i, from: 'me@x.com', body: quote, internalDate: now + i * 1000 });
    env.say(new RegExp(quote.replace('.', '\\.')), [item({ kind: 'win', quote, what: quote })]);
  });
  env.go(); env.go();
  const filed = env.fsVal('practice_joy_2026_11').entries.filter(e => e.win && !e.deleted);
  assert.deepEqual(filed.map(e => e.what).sort(), words.sort());
  const rows = env.rows().filter(r => r.Source === 'email' && r.Kind === 'win');
  assert.equal(rows.filter(r => r.Status === 'check').length, 1);
  assert.equal(rows.filter(r => r.Status === 'ignored').length, 1);
});

// ── The same recording, twice ──
const voice = (opts) => { const env = sortEnv(opts || {}); env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] }; return env; };
const md5s = (env, map) => {
  const real = env.route; env.md5Calls = 0;
  env.route = (c) => {
    const m = /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)\?fields=md5Checksum/.exec(c.url);
    if (!m) return real(c);
    env.md5Calls++;
    const name = Object.values(env.drive.files).find(f => f.id === decodeURIComponent(m[1])).name;
    return map[name] ? { code: 200, body: { md5Checksum: map[name] } } : { code: 404, body: '' };
  };
};
const A = 'a'.repeat(32), B = 'b'.repeat(32);
test('the same file saved by hand and through Recly is transcribed once; the second is marked, moved and left alone', () => {
  const env = voice(); md5s(env, { 'Memo one.m4a': A, 'Copy of memo.m4a': A });
  env.addAudio('Memo one.m4a', MEMO, 60);
  env.twoRuns();
  const second = env.addAudio('Copy of memo.m4a', MEMO, 60);
  env.twoRuns();
  assert.equal(env.jobs.length, 1, 'one transcription');
  const rec = Object.values(env.drive.files).find(f => f.name === 'Copy of memo.m4a');
  assert.match(rec.desc, /already transcribed/); assert.equal(env.drive.folders[rec.parent].name, 'Done');
  assert.equal(env.auto().join('\n').split('blue tent').length - 1, 1, 'its words are in the transcripts once');
  assert.ok(second);
});
test('two different recordings are both transcribed, and a file whose checksum cannot be read is transcribed as before', () => {
  const env = voice(); md5s(env, { 'Memo one.m4a': A, 'Memo two.m4a': B });
  env.addAudio('Memo one.m4a', MEMO, 60);
  env.addAudio('Memo two.m4a', 'Speaker 1: Buy oats and call the vet about the vaccine for the cat before Friday, please, and also water the plants.', 30);
  env.addAudio('Memo three.m4a', 'Speaker 1: The library closes at six today, so I should walk there right after lunch and bring the three books back.', 30);
  env.twoRuns(); env.twoRuns();
  assert.equal(env.jobs.length, 3);
});
test('when the first copy failed, the second copy is transcribed instead', () => {
  const env = voice(); md5s(env, { 'Copy of memo.m4a': A });
  env.props.VOICE_PRINTS_V2 = env.props.VOICE_PRINTS_V2 || '';
  inCtx(env, `nwiSetBigJson_('VOICE_PRINTS', [['${A.slice(0, 16)}', 'goneFile']])`);
  env.addAudio('Copy of memo.m4a', MEMO, 60);
  env.twoRuns();
  assert.equal(env.jobs.length, 1);
});
test('the words are compared in short: the same recording heard slightly differently matches, another memo does not', () => {
  const env = voice(), f = (s) => JSON.parse(inCtx(env, `JSON.stringify(${s})`));
  inCtx(env, `nwiSortPrintSave_('one', ${JSON.stringify(MEMO)}, '2026-11-26T20:00:00Z')`);
  const again = MEMO.replace('Remember', 'Um remember').replace('looks good', 'looks okay');
  assert.match(f(`nwiSortTwin_('two', ${JSON.stringify(again)})`), /^Nov 26, 11:00 AM$/);
  assert.equal(f(`nwiSortTwin_('one', ${JSON.stringify(MEMO)})`), '', 'a retry of the same recording is not its own copy');
  assert.equal(f(`nwiSortTwin_('three', 'Remember the blue tent')`), '', 'a short memo is never called a copy');
  assert.equal(f(`nwiSortTwin_('four', ${JSON.stringify('Speaker 1: Remember to ask the neighbor about the ladder on Sunday, because the roof needs a look and I would like to finish that before the snow comes back again next week.')})`), '');
  assert.ok(!/tent|canoe/.test(JSON.stringify(env.props)), 'no words are kept, only numbers');
});
test('a copy of a memo in another format is transcribed but not filed again', () => {
  const env = voice(); md5s(env, { 'Memo one.m4a': A, 'Export.mp3': B });
  env.sortAnswer.joys = [{ what: 'the blue tent for the lake trip', quote: 'Remember the blue tent for the lake trip', confidence: 0.95 }];
  env.addAudio('Memo one.m4a', MEMO, 60); env.twoRuns();
  const joys = () => ((env.fsVal('practice_joy_2026_11') || { entries: [] }).entries || []).length, before = joys(), asks = env.gemCalls.length;
  env.addAudio('Export.mp3', MEMO.replace('looks good', 'looks okay'), 60); env.twoRuns();
  assert.equal(joys(), before); assert.equal(env.gemCalls.length, asks, 'Gemini is not asked to sort it');
  assert.ok(env.auto().some(x => /not sorted again: the same words as the memo of/.test(x)), 'a line in the transcripts says why');
});

// ── Drive: transcripts of memos that are filed already ──
const driveWorld = (props) => { const env = cEnv({ props: Object.assign({ CONSOLIDATE_DRIVE_SINCE: '2026-11-28T00:00:00Z' }, props || {}) }).setup(); require('./drive-fake.js').installDrive(env); env.gd.setUp(); return env; };
test('Drive: Recly\'s own transcript files are never read, in its folder or moved out of it', () => {
  const env = driveWorld({ RECLY_ROOT_FOLDER_ID: 'foRecly' }), G = env.gd;
  G.folder('foRecly', 'memo'); G.folder('foRec1', '20261129T200000Z_watch_01TESTAA', 'foRecly');
  G.put({ id: 't1', name: 'notes.transcript.txt', mime: 'text/plain', parent: 'foRec1', text: 'I TEST remember my blue tent for my lake trip' });
  G.put({ id: 't2', name: '20261129T200000Z_watch_01TESTAA.transcript.txt', mime: 'text/plain', text: 'I TEST remember my blue tent for my lake trip' });
  G.put({ id: 't3', name: 'plain list.txt', mime: 'text/plain', text: 'I TEST repaint my garden gate and I like it' });
  env.go(); env.go();
  const read = env.gemCalls.map(c => c.body.contents[0].parts.map(p => p.text || '').join('\n')).join('\n');
  assert.ok(!/blue tent/.test(read)); assert.ok(/garden gate/.test(read), 'his other files are read');
});
test('Drive: a paragraph with the words of a filed memo is left out; the rest of that Doc is read', () => {
  const env = driveWorld();
  inCtx(env, `nwiSortPrintSave_('one', ${JSON.stringify(MEMO)}, '2026-11-26T20:00:00Z')`);
  env.gd.put({ id: 'd1', name: 'My notes', mime: 'application/vnd.google-apps.document', modified: '2026-11-29T20:00:00Z', tabs: [{ lines: ['Memo from Thursday. ' + MEMO, 'I TEST repaint my garden gate and I like it'] }] });
  env.go(); env.go();
  const read = env.gemCalls.map(c => c.body.contents[0].parts.map(p => p.text || '').join('\n')).join('\n');
  assert.ok(!/blue tent/.test(read)); assert.ok(/garden gate/.test(read));
});

// ── The walk through every Recly folder ──
test('new recordings are found in every run; the walk through every folder runs every 6 hours (Dec 24; it was once an hour)', () => {
  const env = cloudEnv({ now: '2026-12-22T06:00:00Z', props: { RECLY_ROOT_FOLDER_ID: 'foRecly', VOICE_IMPORT_AFTER: '2026-11-01T00:00:00Z' } });
  Object.assign(env.drive.folders, { foRecly: { id: 'foRecly', name: 'memo', parent: 'root' }, foNov: { id: 'foNov', name: '2026-11', parent: 'foRecly' }, foDec: { id: 'foDec', name: '2026-12', parent: 'foRecly' } });
  const rec = (stamp, month) => { const id = 'fo' + stamp; env.drive.folders[id] = { id, name: stamp + 'Z_watch_01TESTAA', parent: month }; env.addFile({ name: stamp + 'Z_watch_01TESTAA_p001_mono.m4a', mime: 'audio/mp4', size: 4000, parent: id, updated: new Date('2026-12-22T05:00:00Z'), created: new Date('2026-12-22T05:00:00Z') }); };
  rec('20261105T100000', 'foNov'); rec('20261222T040000', 'foDec');
  const list = () => JSON.parse(inCtx(env, 'JSON.stringify(nwiListReclyAudio_().map(function (f) { return f.name.slice(0, 15); }).sort())'));
  assert.deepEqual(list(), ['20261105T100000', '20261222T040000'], 'the first run walks');
  const walks = env.drive.walks; rec('20261222T045000', 'foDec'); env.advance(15 * 60000);
  assert.ok(list().includes('20261222T045000'), 'a new recording is found 15 minutes later');
  assert.equal(env.drive.walks, walks, 'without walking every folder');
  env.advance(50 * 60000); list();
  assert.equal(env.drive.walks, walks, 'an hour later it does not');
  env.advance(5 * 3600000); list();
  assert.ok(env.drive.walks > walks, 'six hours later it walks again');
});

// ── Worries, near repeats and task rows ──
test('a worry typed in the app about work is already filed, not held for him to check', () => {
  const env = cEnv().setup();
  env.setBd([{ h: 'Sunday, Nov 29, 2026' }, "worry: TEST the research meeting will be at 2:30 am (from Nikhil's World, 8:34 PM)"]);
  env.say(/research meeting/, [item({ kind: 'worry', confidence: 0.9, quote: 'the research meeting will be at 2:30 am', is_work: true })]);
  env.go();
  const w = env.rows().filter(r => r.Kind === 'worry');
  assert.equal(w.length, 1); assert.equal(w[0].Status, 'ignored'); assert.match(w[0].Went_To, /already filed/);
});
test('a new task has the first movement of every step, and minutes he did not say are marked as a guess', () => {
  const env = cEnv().setup();
  env.addMail({ id: 'm1', from: 'Nikhil <me@x.com>', body: 'Clean my room: wash the teacups, and wipe the shelf for 5 minutes.' });
  env.say(/teacups/, [taskItem({ title: 'Clean my room', quote: 'Clean my room: wash the teacups, and wipe the shelf for 5 minutes', deadline: null, deadline_quote: null, steps: [
    { action: 'Wash the teacups', first: 'Pick up the teacups', minutes: 10 }, { action: 'Wipe the shelf', first: 'Wipe the shelf', minutes: 5 }] })]);
  env.go();
  const rows = env.ledgerObjs().filter(r => r.Parent_Task === 'Clean my room');
  assert.deepEqual(rows.map(r => r.First_Physical_Step), ['Pick up the teacups', '']);
  assert.deepEqual(rows.map(r => r.Hands_On_Mins), ['~10 mins', '5 mins']);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (require.main === module) process.exit(failed ? 1 : 0);
