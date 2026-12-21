// All services are fake, including Firestore, the model, Docs, the Ledger and the State sheet.
const assert = require('node:assert/strict');
const { cEnv, item, taskItem } = require('./consolidate-test');
const at = '2026-11-29T20:00:00Z';
const note = (id, text, extra) => ({ id, text, at, ...extra });
const calls = env => env.gemCalls.map(c => c.body.contents[0].parts[0].text).filter(t => t.startsWith("Source: his own entry in Nikhil's World"));
const sentText = env => calls(env).map(t => t.split('<<<CONTENT')[1]).join('\n');
const predictions = (env, key = 'practice_log_2026_11_29') =>
  (env.fsVal(key)?.entries || []).filter(e => e.practiceId === 'prediction-log' && e.source === 'app');
const pred = quote => item({ kind: 'prediction', quote, prediction: quote });
let passed = 0;
function test(name, run) {
  run();
  passed++;
  console.log('  ✓', name);
}

test('a prediction inside a win files once, without duplicating the win or creating a task or a Brain Dump echo', () => {
  const env = cEnv().setup();
  const words = 'I think the road will close before noon';
  const entry = { id: 'j', at, source: 'app', kind: 'progress', what: 'I got out early. ' + words + '. Call the plumber.' };
  env.fsPut('practice_joy_2026_11', { entries: [entry] });
  const dump = env.fsVal('dump_captures_2026_11');
  env.say(/road will close/, [item({ kind: 'win', quote: 'I got out early' }), taskItem({ quote: 'Call the plumber' }), pred(words)]);
  env.go();
  assert.equal(calls(env).length, 1);
  assert.deepEqual(predictions(env).map(e => e.prediction), [words]);
  assert.equal(predictions(env)[0].at, new Date(at).toISOString());
  assert.deepEqual(env.fsVal('practice_joy_2026_11').entries, [entry]);
  assert.equal(env.ledgerWrites().length, 0);
  assert.deepEqual(env.fsVal('dump_captures_2026_11'), dump);
  assert.deepEqual(env.rows().filter(r => r.Source === "Nikhil's World").map(r => r.Kind), ['prediction']);
  env.go();
  assert.equal(calls(env).length, 1);
  assert.equal(predictions(env).length, 1);
});

test('only first-person fields outside the Brain Dump are scanned, including notes on linked joys and step notes', () => {
  const env = cEnv().setup();
  env.fsPut('practice_joy_2026_11', { entries: [
    { id: 'j', at, what: 'already in the Doc', bd: 'b1', myNote: 'my extra joy note' },
    { id: 'j2', at, what: 'an unlinked joy' },
    { id: 'j3', at, what: 'already in the Doc', bd: 'b2', kind: 'done' },
  ] });
  env.fsPut('practice_wrong_2026_11', { entries: [
    { id: 'w', at, what: 'I missed the bus', did: 'called a friend', myTry: 'try the bike tomorrow', compare: { answer: 'excluded' } },
    { id: 'w2', at, what: 'already in the Doc', bd: 'b3', myNote: 'already in the Doc' },
  ] });
  env.fsPut('practice_log_2026_11_29', { date: '2026-11-29', entries: [
    { id: 'p', at, source: 'app-stuck', practiceId: 'countdown', situation: 'what I am thinking', note: 'Asked Claude: "hello" | Claude: excluded',
      stepNotes: [{ text: 'excluded', note: 'my own step note' }], myNote: 'my whole practice note' },
    { id: 'p2', at, practiceId: 'forgot-log', note: 'something I wrote' },
    { id: 'p3', at, practiceId: 'what-now', note: 'excluded' },
    { id: 'p4', at, practiceId: 'prediction-log', prediction: 'already filed', stepNotes: [{ note: 'excluded' }] },
  ] });
  env.fsPut('notes_2026_11_29', { notes: [note('n', 'a standalone note', { ref: { what: 'excluded' } })] });
  env.go();
  const text = sentText(env);
  for (const words of ['my extra joy note', 'an unlinked joy', 'I missed the bus', 'called a friend', 'try the bike tomorrow',
    'what I am thinking', 'my own step note', 'my whole practice note', 'something I wrote', 'a standalone note']) {
    assert.ok(text.includes(words), words);
  }
  assert.doesNotMatch(text, /excluded|already in the Doc|already filed/);
  assert.equal(calls(env).length, 6);
  env.go();
  assert.equal(calls(env).length, 6, 'empty model results also advance the cursor');
});

test('no requests for protected text, assistant answers, imports, deleted or old entries', () => {
  const env = cEnv().setup();
  env.fsPut('notes_2026_11_29', { notes: [
    note('a', 'private: not for the log'), note('b', 'mine\ntask: confidential: never send this'),
    note('c', 'wins: work: never send this'), note('d', 'the students are away'),
    note('e', 'a deleted item', { deleted: true }), note('f', 'ChatGPT: I expect it to rain'),
    note('g', 'I will win', { words: 'ai' }), note('h', 'a restricted note', { confidential: true }),
  ] });
  env.fsPut('practice_joy_2026_11', { entries: [
    { id: 'a', at, source: 'voice', what: 'from voice' }, { id: 'b', at, consolidator: {}, what: 'imported line' },
    { id: 'c', at: '2026-11-21T20:00:00Z', what: 'too long ago' },
    { id: 'd', at, bd: 'linked', what: 'private: hidden context', myNote: 'do not send even this part' },
  ] });
  env.go();
  assert.equal(calls(env).length, 0);
  assert.equal(env.firestoreWrites(), 0);
});

test('dry runs save a plan only, and live replay and subsequent edits do not duplicate the prediction', () => {
  const env = cEnv({ dry: true }).setup();
  const words = 'I think the trail will freeze soon';
  const write = text => env.fsPut('notes_2026_11_29', { notes: [note('n', text)] });
  write(words);
  env.say(/trail will freeze/, [pred(words)]);
  const initial = JSON.stringify([env.fs, env.props, env.bdText()]);
  env.go();
  assert.equal(JSON.stringify([env.fs, env.props, env.bdText()]), initial);
  assert.equal(env.rows().find(r => r.Kind === 'prediction')?.Status, 'dry-run');
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  assert.equal(predictions(env).length, 1);
  assert.equal(calls(env).length, 1);
  write(words + '. I took the bus.');
  env.go();
  assert.equal(calls(env).length, 2);
  assert.equal(predictions(env).length, 1);
});

test('a deleted, edited, re-dated or newly private source cannot file from a stale dry run', () => {
  const env = cEnv({ dry: true }).setup();
  const notes = ['fog', 'snow', 'rain', 'wind'].map(word => note(word, 'I think there will be ' + word));
  env.fsPut('notes_2026_11_29', { notes });
  notes.forEach(n => env.say(new RegExp(n.text), [pred(n.text)]));
  env.go();
  assert.equal(env.rows().filter(r => r.Status === 'dry-run' && r.Kind === 'prediction').length, notes.length);
  notes[0].deleted = true;
  notes[1].text = 'That was a typo.';
  notes[2].happenedAt = '2026-11-29T17:00:00Z';
  notes[3].private = true;
  env.fsPut('notes_2026_11_29', { notes });
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  assert.equal(predictions(env).length, 0);
  assert.equal(env.rows().filter(r => r.Status === 'check' && /app entry changed/.test(r.Went_To)).length, notes.length);
});

test('an outcome from a later note closes only the earlier prediction and keeps the source time', () => {
  const env = cEnv().setup();
  const words = 'The trail was clear the whole way';
  env.fsPut('practice_log_2026_11_28', { date: '2026-11-28', entries: [
    { id: 'trail', practiceId: 'prediction-log', time: '12:00', prediction: 'I fear the trail will freeze over' },
  ] });
  env.fsPut('notes_2026_11_29', { notes: [note('n', words)] });
  env.say(/trail was clear/, [item({ kind: 'outcome', quote: words, outcome: words, prediction_ids: ['trail'], result: "didn't" })]);
  env.go();
  const entry = env.fsVal('practice_log_2026_11_28').entries[0];
  assert.equal(entry.outcome, words);
  assert.equal(Date.parse(entry.outcomeAt), Date.parse(at));
  assert.ok(entry.outcomeBd);
  assert.equal(env.fsVal('dump_captures_2026_11').entries.filter(c => c.id === entry.outcomeBd && c.tag === 'predict outcome:').length, 1);
  env.go();
  assert.equal(calls(env).length, 1);
});

test('bounded scans resume across the month boundary without skipping long text or re-reading unchanged entries', () => {
  const env = cEnv({ now: '2026-12-01T21:00:00Z' }).setup();
  env.fsPut('notes_2026_11_29', { notes: Array.from({ length: 9 }, (_, i) => note('note' + i, 'my line number ' + i)) });
  env.fsPut('practice_joy_2026_11', { entries: [{ id: 'j', at, what: 'old month, recent date' }] });
  env.fsPut('notes_2026_12_01', { notes: [note('n', 'some text '.repeat(520) + 'the final words', { at: '2026-12-01T18:00:00Z' })] });
  env.go();
  assert.equal(calls(env).length, 8);
  env.go();
  assert.equal(calls(env).length, 12);
  assert.match(sentText(env), /old month, recent date/);
  assert.match(sentText(env), /the final words/);
  env.go();
  assert.equal(calls(env).length, 12);
});

test('the daily model cap leaves unprocessed entries for the next run', () => {
  const env = cEnv({ props: { CONSOLIDATE_DAILY_MAX: '1' } }).setup();
  env.fsPut('notes_2026_11_29', { notes: [note('a', 'First note for today'), note('b', 'Second note for today')] });
  env.go();
  assert.equal(calls(env).length, 1);
  env.advance(86400000);
  env.go();
  assert.equal(calls(env).length, 2);
  assert.match(sentText(env), /Second note/);
});
console.log('\n' + passed + ' passed, 0 failed');
