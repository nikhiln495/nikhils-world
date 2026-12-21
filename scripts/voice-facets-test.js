// Full recording -> sorter -> hourly consolidator, with fake Docs, Drive, Sheets and Firestore.
const assert = require('node:assert/strict');
const { cEnv, taskItem, item } = require('./consolidate-test');
const { AUTO_DOC } = require('./inbox-test');
const quote = 'I need to call the plumber to fix the sink.';
const memo = '20261129 133100-New.m4a';
const group = '20261129T223100Z_PrivateTitle';
const part = n => group + '_p00' + n + '.m4a';
const jobs = e => e.ctx.nwiBigJson_('VOICE_FACETS', []);
const rows = e => e.rows().filter(r => r.Source === 'Voice memo');
const prompts = e => e.gemCalls.map(c => c.body.contents[0].parts[0].text)
  .filter(t => t.includes('<<<CONTENT')).map(t => t.split('<<<CONTENT')[1]);
const draft = e => e.docs[AUTO_DOC].children.find(p => p.text.includes('Source audio:'));
function setup(dry = false) {
  const e = cEnv({ dry }).setup();
  e.go(); // the first run establishes the same activation date as app categories
  e.advance(3 * 60000);
  return e;
}
function record(e, words, name = memo) {
  const f = e.addAudio(name, words, 60);
  e.twoRuns();
  if (name.includes('_p00')) e.run('sortVoiceNow');
  return f;
}
let passed = 0;
function test(title, fn) {
  fn();
  console.log('  ✓', title);
  passed++;
}
test('the verified full recording supplies new categories once, without re-filing original voice categories', () => {
  const e = setup(), f = record(e, 'A long walk in the park. '.repeat(280) + '\n' + quote);
  assert.ok(e.bdTexts().some(t => t.includes('voice memo,') && !t.includes(quote)));
  assert.equal(jobs(e).length, 1);
  assert.equal(jobs(e)[0].ids[0], f.id);
  assert.doesNotMatch(e.props.VOICE_FACETS, /plumber|walk|New\.m4a/);
  e.say(/plumber/, [taskItem({ quote }), ...['joy', 'outcome', 'prediction', 'went_wrong', 'rep'].map(kind => item({ kind, quote }))]);
  const before = e.props.VOICE_FACETS;
  e.go();
  assert.deepEqual(rows(e).map(r => [r.Kind, r.Status]), [['task', 'filed']]);
  assert.match(rows(e)[0].Item_Id, /^voice:[a-f0-9]+:task:/);
  assert.equal(JSON.parse(rows(e)[0].Plan).u.voiceOrigin.ids[0], f.id);
  assert.equal(prompts(e).filter(t => t.includes(quote)).length, 1);
  assert.ok(!prompts(e).some(t => /voice memo,|full text: https:/.test(t)));
  assert.equal(jobs(e).length, 0);
  const calls = e.gemCalls.length, writes = e.ledgerWrites().length;
  e.props.VOICE_FACETS = before; // a crash after the State receipt, before queue cleanup
  e.go();
  assert.equal(e.gemCalls.length, calls);
  assert.equal(e.ledgerWrites().length, writes);
  assert.equal(jobs(e).length, 0);
});
test('only the explicit Nikhil turns reach the extra pass, excluding other people and acoustic metadata', () => {
  const e = setup();
  const other = 'I must cancel the appointment.';
  record(e, ['Nikhil: ' + quote, 'Speaker 2: ' + other, 'Speaker unsure: Never share these details.',
    'Acoustic observations — separate from words', 'Unspoken note.'].join('\n'));
  e.say(/plumber/, [taskItem({ quote }), taskItem({ quote: other, title: 'Cancel appointment' })]);
  e.go();
  assert.ok(prompts(e).some(t => t.includes(quote)));
  assert.ok(!prompts(e).some(t => /cancel the appointment|these details|Unspoken/.test(t)));
  assert.deepEqual(rows(e).filter(r => r.Status === 'filed').map(r => r.Quote), [quote]);
});
test('disabled or incomplete installs, work, private, unknown speakers and partial transcripts stay out', () => {
  for (const [text, configure] of [
    [quote, e => { e.ctx.NWC_VOICE_FACETS = undefined; }],
    [quote, e => { e.props.CONSOLIDATE_ENABLED = 'false'; }],
    [quote, e => { delete e.props.CONSOLIDATE_LOG_SHEET_ID; }],
    ['Work: ' + quote], ['Private: ' + quote], ['Speaker 2: ' + quote],
    [quote + '\nNikhil: Confidential: keep this out.'], ['nikhil: task: work: ' + quote],
    [quote + '\nPrivate:\nA secret'], [quote + '\nStudy data for participants.'],
    ['[Section 1/2]\n' + quote], ['[Section 1/2]\n' + quote + '\n[Section 2/2 failed]']
  ]) {
    const e = setup();
    if (configure) configure(e);
    record(e, text);
    assert.equal(jobs(e).length, 0, text);
  }
});
test('delayed older recordings and explicit backfills never generate new tasks', () => {
  const e = setup();
  record(e, quote, '20261129 122000-Old.m4a');
  e.say(/plumber/, [taskItem({ quote })]);
  e.go();
  assert.equal(rows(e).length, 0);
  assert.equal(jobs(e).length, 0);
  const recordId = Object.keys(e.worker)[0];
  e.ctx.nwiSortOne_(recordId, { ids: [recordId], at: '2026-11-29T22:32:00Z', single: true, ready: true }, true);
  assert.equal(jobs(e).length, 0);
});
test('a dry run logs the action once, keeps queue properties untouched and rechecks the original words on replay', () => {
  for (const changed of [false, true]) {
    const e = setup(true);
    record(e, quote);
    e.say(/plumber/, [taskItem({ quote })]);
    const stored = e.props.VOICE_FACETS;
    e.go();
    assert.equal(rows(e)[0].Status, 'dry-run');
    assert.equal(e.ledgerWrites().length, 0);
    assert.equal(e.props.VOICE_FACETS, stored);
    const calls = e.gemCalls.length;
    e.go();
    assert.equal(e.gemCalls.length, calls);
    if (changed) draft(e).text = draft(e).text.replace(quote, 'Private: ' + quote);
    e.props.CONSOLIDATE_DRY_RUN = 'false';
    e.go();
    assert.equal(rows(e)[0].Status, changed ? 'check' : 'filed');
    assert.equal(e.ledgerWrites().length > 0, !changed);
    assert.equal(jobs(e).length, 0);
  }
});
test('a missing draft or unavailable model keeps the pointer and later resumes', () => {
  const e = setup();
  record(e, quote);
  const block = draft(e), saved = block.text;
  block.text = '';
  e.go();
  assert.equal(jobs(e).length, 1);
  assert.equal(prompts(e).length, 0);
  block.text = saved;
  const reply = e.gemReply;
  e.gemReply = () => ({ code: 429, body: {} });
  e.go();
  assert.equal(jobs(e).length, 1);
  e.gemReply = reply;
  e.say(/plumber/, [taskItem({ quote })]);
  e.go();
  assert.equal(rows(e)[0].Status, 'filed');
  assert.equal(jobs(e).length, 0);
});
test('a failed queue write leaves the original sort pending and a retry stages exactly one job', () => {
  const e = setup();
  e.propFail = key => key === 'VOICE_FACETS';
  const file = record(e, quote);
  assert.equal(jobs(e).length, 0);
  assert.ok(JSON.parse(e.props.SORT_QUEUE)[file.id]);
  e.propFail = null;
  e.run('sortVoiceNow');
  assert.equal(jobs(e).length, 1);
  assert.ok(!JSON.parse(e.props.SORT_QUEUE)[file.id]);
  e.say(/plumber/, [taskItem({ quote })]);
  e.go();
  assert.equal(rows(e)[0].Status, 'filed');
  assert.equal(jobs(e).length, 0);
});
test('late parts recheck the whole recording but require new words for a new action', () => {
  const e = setup(), old = 'I should repot this orchid.';
  const a = record(e, old, part(1));
  e.go();
  const b = record(e, quote, part(2));
  assert.deepEqual([...jobs(e)[0].ids], [a.id, b.id]);
  assert.deepEqual([...jobs(e)[0].late], [b.id]);
  assert.ok(!e.props.VOICE_FACETS.includes('PrivateTitle'));
  e.say(/plumber/, [taskItem({ quote }), taskItem({ quote: old, title: 'Repot orchid' })]);
  e.go();
  assert.deepEqual(rows(e).filter(r => r.Status === 'filed').map(r => r.Quote), [quote]);
  assert.ok(prompts(e).some(t => t.includes(old) && t.includes(quote)));
});
test('a late continuation before the hourly run preserves the original yet-unread action', () => {
  const e = setup();
  record(e, quote, part(1));
  record(e, 'Also a nice day out.', part(2));
  assert.equal(jobs(e).length, 1);
  e.say(/plumber/, [taskItem({ quote })]);
  e.go();
  assert.equal(rows(e)[0].Status, 'filed');
  assert.equal(jobs(e).length, 0);
});
test('a win overlapping the original sorter’s joy adds one label without another entry or capture', () => {
  const e = setup(), joy = 'I loved finishing the mountain hike', words = joy + ' despite worrying all morning.';
  const reply = e.gemReply;
  e.gemReply = c => c.body.contents[0].parts[0].text.includes('Transcript:') ? null : reply(c);
  e.sortAnswer = { joys: [{ quote: joy, what: 'Finished a hike', who: [] }] };
  const file = record(e, words);
  const original = e.fsVal('practice_joy_2026_11').entries.find(x => x.voice && x.voice.file === file.id);
  assert.ok(original && original.bd);
  e.say(/mountain hike/, [item({ kind: 'win', quote: words, what: words })]);
  e.go();
  e.go();
  const entries = e.fsVal('practice_joy_2026_11').entries.filter(x => x.id !== 'joy_old');
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0].facets.sort(), ['joy', 'win']);
  for (const field of ['what', 'id', 'bd', 'voice', 'at']) assert.deepEqual(entries[0][field], original[field]);
  assert.equal(e.fsVal('dump_captures_2026_11').entries.filter(x => x.id !== 'd_old').length, 1);
});
test('resuming the hourly preview before the original mixed voice sort never splits a joy and win', () => {
  const e = setup(true), joy = 'I loved finishing the mountain hike', fear = 'I was scared I would slip on the steep descent';
  const words = joy + ' even though ' + fear;
  const reply = e.gemReply;
  e.gemReply = c => c.body.contents[0].parts[0].text.includes('Transcript:') ? null : reply(c);
  e.sortAnswer = { joys:[{quote:joy, what:joy, who:[]}], predictions:[{quote:fear, prediction:fear}] };
  record(e, words);
  e.say(/mountain hike/, [item({kind:'win',quote:words,what:words})]);
  e.go();
  assert.equal(rows(e)[0].Status,'dry-run');
  e.props.CONSOLIDATE_DRY_RUN='false';
  e.go();
  assert.equal(rows(e)[0].Status,'dry-run');
  e.run('sortVoiceNow');
  e.go(); e.go();
  const entries = e.fsVal('practice_joy_2026_11').entries.filter(x => x.id !== 'joy_old');
  assert.equal(entries.length,1);
  assert.deepEqual(entries[0].facets.sort(),['joy','win']);
  assert.equal(rows(e)[0].Status,'filed');
});
test('a finalized Recly group is revalidated against its manifest, including after an earlier hold', () => {
  const e = setup();
  e.props.NWI_REQUIRE_MANIFEST = 'true';
  const key = '20261129T223100Z_watch_ABCDEFGH', folder = e.inbox.createFolder(key), parts = [];
  const q = { ids: [], nums: {}, first: e.ctx.Date.now(), last: e.ctx.Date.now(), at: '2026-11-29T22:31:00.000Z' };
  for (let n = 1; n <= 2; n++) {
    const f = e.addFile({ parent: folder.getId(), name: key + '_p00' + n + '_mono.m4a', mime: 'audio/x-m4a', size: 400 });
    q.ids.push(f.id); q.nums[f.id] = n;
    parts.push({ part: n, file: f.name, track: 'mono', bytes: 400 });
    const words = n === 1 ? 'My plans for the afternoon.' : quote;
    const text = '(voice memo, 1:31 PM, part ' + n + ' of 2)\n[Section 1/1]\n' + words +
      '\nSource audio: https://drive.google.com/file/d/' + f.id + '/view';
    e.docs[AUTO_DOC].children.push({ text, attrs: {}, doc: e.docs[AUTO_DOC], heading: 'NORMAL' });
  }
  e.props.SORT_QUEUE = JSON.stringify({ [key]: q });
  e.run('sortVoiceNow');
  assert.equal(jobs(e).length, 0);
  const metadata = { schema: 1, status: 'finalized', tracks: ['mono'], source: 'watch', recordingId: 'ABCDEFGH012345678901234567',
    startedAt: q.at, drive: { folderId: folder.getId() }, parts };
  const file = folder.createFile(key + '.meta.json', JSON.stringify(metadata), 'application/json');
  e.run('sortVoiceNow');
  assert.equal(jobs(e)[0].recly, true);
  const meta = e.drive.files[file.getId()];
  meta.text = JSON.stringify({ ...metadata, status: 'partial' });
  e.say(/plumber/, [taskItem({ quote })]);
  e.go();
  assert.equal(rows(e).length, 0);
  assert.equal(jobs(e).length, 1);
  meta.text = JSON.stringify(metadata);
  e.go();
  assert.equal(rows(e)[0].Status, 'filed');
  assert.equal(jobs(e).length, 0);
});
console.log(passed + ' passed, 0 failed');
