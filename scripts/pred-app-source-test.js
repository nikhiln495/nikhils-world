// All services are fake, including Firestore, the model, Docs, the Ledger and the State sheet.
const assert = require('node:assert/strict');
const { cEnv: anyEnv, item, taskItem } = require('./consolidate-test');
// One entry a call in this file, so each call is one entry's. Several in one call: scripts/dec24-reads-app-test.js.
const cEnv = (o) => { const env = anyEnv(o); env.ctx.NWC_APP_BATCH = 1; return env; };
const at = '2026-11-29T20:00:00Z';
const note = (id, text, extra) => ({ id, text, at, ...extra });
const calls = env => env.gemCalls.map(c => c.body.contents[0].parts[0].text).filter(t => /^Source: his own entry in Nikhil's World/m.test(t));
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

test('his own fields outside the Brain Dump are his words, notes on linked joys and step notes too; everything else is labelled as not his', () => {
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
    { id: 'p3', at, practiceId: 'what-now', note: 'a step the plan had' },
    { id: 'p4', at, practiceId: 'prediction-log', prediction: 'already filed', stepNotes: [{ note: 'excluded' }] },
  ] });
  env.fsPut('notes_2026_11_29', { notes: [note('n', 'a standalone note', { ref: { what: 'excluded' } })] });
  env.go();
  const text = sentText(env);
  for (const words of ['my extra joy note', 'an unlinked joy', 'I missed the bus', 'called a friend', 'try the bike tomorrow',
    'what I am thinking', 'my own step note', 'my whole practice note', 'something I wrote', 'a standalone note']) {
    assert.ok(text.split('\n').some(l => l.startsWith('HIS WORDS (') && l.includes(words)), words);
  }
  assert.doesNotMatch(text, /already in the Doc|already filed/);
  // Dec 24, 2026: Claude's answers, the wording of a step and what a note is about are read with his words, and labelled.
  const others = text.split('\n').filter(l => l.includes('excluded'));
  assert.ok(others.length >= 3 && others.every(l => /^(?:CLAUDE, not his words|APP) \(/.test(l)), others.join('\n'));
  assert.ok(text.includes('HE DID THIS, ticked or picked in the app (a step of a What now? plan he finished): a step the plan had'));
  assert.equal(calls(env).length, 7);
  env.go();
  assert.equal(calls(env).length, 7, 'empty model results also advance the cursor');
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
  env.ctx.NWC_APP_MAX = 8; // the time of the run is the real limit since Dec 24, 2026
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
// The first run sets a boundary in private State, even on an empty account and in dry-run mode.
const later = '2026-11-29T22:45:00Z';
function afterActivation(opts) {
  const env = cEnv(opts).setup();
  env.go();
  env.advance(3600000);
  return env;
}

test('one new personal note can file a joy, a practice, a setback and a task once without a feedback loop', () => {
  const env = afterActivation();
  const joy = 'A walk in fresh snow made me smile', rep = 'I used Pause Contain Return on the way home';
  const wrong = 'I dropped my keys', task = 'Call the plumber about the sink';
  env.fsPut('notes_2026_11_29', { notes: [note('a', [joy, rep, wrong, task].join('. '), { at: later })] });
  env.say(/fresh snow/, [item({ kind: 'joy', quote: joy, what: joy }),
    item({ kind: 'rep', quote: rep, practice_id: 'pause-contain-return' }),
    item({ kind: 'went_wrong', quote: wrong, what: wrong }), taskItem({ quote: task })]);
  env.go();
  assert.equal(env.fsVal('practice_joy_2026_11').entries.filter(e => e.what === joy).length, 1);
  assert.equal(env.fsVal('practice_wrong_2026_11').entries.filter(e => e.what === wrong).length, 1);
  assert.equal(env.fsVal('practice_log_2026_11_29').entries.filter(e => e.practiceId === 'pause-contain-return').length, 1);
  assert.ok(env.ledgerObjs().some(r => r.Parent_Task === 'Call the plumber'));
  const writes = [env.firestoreWrites(), env.ledgerWrites().length];
  env.go();
  assert.equal(calls(env).length, 1);
  assert.deepEqual([env.firestoreWrites(), env.ledgerWrites().length], writes);
});

test('editing an older note never starts retroactive task filing, and protected or linked new records never reach the model', () => {
  const env = afterActivation();
  env.fsPut('notes_2026_11_29', { notes: [
    note('old', 'Call the plumber about the sink', { happenedAt: later, u: Date.parse(later) }),
    note('private', 'private: do not send', { at: later }), note('work', 'work: blocked', { at: later }),
    note('linked', 'already in the Doc', { at: later, bd: 'b' }), note('hidden', 'not public', { at: later, confidential: true }),
  ] });
  env.say(/plumber/, [taskItem({ quote: 'Call the plumber about the sink' })]);
  env.go();
  assert.equal(calls(env).length, 1);
  assert.match(sentText(env), /plumber/);
  assert.equal(env.ledgerWrites().length, 0);
});

test('existing categories and user-reviewed labels remain excluded while independent actions stay eligible', () => {
  const env = afterActivation();
  const units = {}, handle = env.ctx.nwcHandleUnit_;
  env.ctx.nwcHandleUnit_ = u => {
    if (u.srcKey === 'app') units[u.appOrigin.entryId] = u;
    return handle(u);
  };
  env.fsPut('practice_joy_2026_11', { entries: [
    { id: 'win', at: later, kind: 'progress', what: 'I finished my breakfast', facets: ['challenge'] },
    { id: 'joy', at: later, what: 'I watched the birds' },
    { id: 'removed', at: later, kind: 'entry', what: 'I took a walk outside' },
    { id: 'labels', at: later, what: 'I wrote this text', edits: [{ from: { facets: [] } }] },
    { id: 'kind', at: later, what: 'I chose this kind', edits: [{ from: { kind: null } }] },
  ] });
  env.fsPut('practice_wrong_2026_11', { entries: [{ id: 'wrong', at: later, what: 'I was late again' }] });
  env.fsPut('practice_log_2026_11_29', { entries: [{ id: 'rep', at: later, practiceId: 'sit-model', myNote: 'I tried another way' }] });
  env.go();
  const allowed = (id, k) => env.ctx.nwcAppAllows_(units[id], k);
  assert.ok(!allowed('win', 'win') && !allowed('win', 'challenge') && allowed('win', 'joy'));
  assert.ok(!allowed('joy', 'joy') && !allowed('joy', 'win') && allowed('joy', 'challenge')); // since Dec 25, 2026 a joy counts as a win
  assert.ok(!allowed('wrong', 'went_wrong') && !allowed('rep', 'rep'));
  for (const id of ['removed', 'labels', 'kind']) {
    for (const k of ['win', 'joy', 'challenge']) assert.equal(allowed(id, k), false);
    for (const k of ['worry', 'event', 'reminder', 'task', 'task_update', 'done', 'prediction', 'outcome']) assert.equal(allowed(id, k), true);
  }
});

test('a new task proposed in dry run is discarded for review if the source becomes confidential', () => {
  const env = afterActivation({ dry: true });
  const text = 'Call the plumber about the sink';
  const source = note('task', text, { at: later });
  env.fsPut('notes_2026_11_29', { notes: [source] });
  env.say(/plumber/, [taskItem({ quote: text })]);
  env.go();
  assert.equal(env.rows().find(r => r.Kind === 'task')?.Status, 'dry-run');
  assert.equal(env.ledgerWrites().length, 0);
  env.fsPut('notes_2026_11_29', { notes: [{ ...source, confidential: true }] });
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  assert.equal(env.rows().find(r => r.Kind === 'task')?.Status, 'check');
  assert.equal(env.ledgerWrites().length, 0);
  assert.equal(calls(env).length, 1);
});

test('complementary labels attach to the original win once, preserving the words and the kind he chose', () => {
  const env = afterActivation();
  const words = 'I had trouble starting the climb but I loved reaching the top';
  const original = { id: 'climb', kind: 'progress', at: later, what: words, source: 'app' };
  env.fsPut('practice_joy_2026_11', { entries: [original] });
  env.say(/starting the climb/, ['win', 'joy', 'challenge'].map(kind => item({ kind, quote: words })));
  env.go();
  env.go();
  const entries = env.fsVal('practice_joy_2026_11').entries;
  assert.equal(entries.length, 1);
  for (const key of Object.keys(original)) assert.equal(entries[0][key], original[key]);
  assert.deepEqual(entries[0].facets.slice().sort(), ['challenge', 'joy', 'win']);
  const kinds = env.rows().filter(r => r.Source === "Nikhil's World").map(r => r.Kind).sort();
  assert.deepEqual(kinds, ['challenge', 'joy']);
  assert.equal(calls(env).length, 1);
});

test('manual category edits during a dry run prevent stale labels from being added on replay', () => {
  const env = afterActivation({ dry: true });
  const source = { id: 'walk', at: later, what: 'I loved finishing a hard walk', kind: 'challenge', facets: ['challenge'] };
  env.fsPut('practice_joy_2026_11', { entries: [source] });
  env.say(/hard walk/, ['win', 'joy'].map(kind => item({ kind, quote: source.what })));
  env.go();
  const rows = () => env.rows().filter(r => r.Source === "Nikhil's World").map(r => r.Status);
  assert.deepEqual(rows(), ['dry-run', 'dry-run']);
  const edited = { ...source, edits: [{ from: { facets: ['challenge', 'win'] } }] };
  env.fsPut('practice_joy_2026_11', { entries: [edited] });
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  assert.deepEqual(rows(), ['check', 'check']);
  assert.deepEqual(env.fsVal('practice_joy_2026_11').entries, [edited]);
});

test('reminder replay restores and checks the full context for a quoted request', () => {
  const env = afterActivation({ dry: true, props: { CONSOLIDATE_CALENDAR: 'true', CONSOLIDATE_CALENDAR_ALL: 'false' } });
  const quote = 'Remind me to bring my book tomorrow at 3pm', text = 'I have a meeting. ' + quote + '.';
  env.fsPut('notes_2026_11_29', { notes: [note('book', text, { at: later })] });
  env.say(/bring my book/, [item({ kind: 'reminder', title: 'bring my book', when: 'tomorrow at 3pm', quote })]);
  const saves = [];
  env.ctx.nwcAgendaSave_ = (u, it, slot, live) => {
    saves.push([live, u.text, slot.start.toISOString()]);
    return env.ctx.nwcResult_(live, 'reminder', 'add a reminder', { agenda: { start: slot.start.toISOString() } });
  };
  env.go();
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  env.go();
  const when = '2026-12-01T00:00:00.000Z'; // Nov 30, 3pm in the test account's Alaska time zone.
  assert.deepEqual(saves, [[false, text, when], [true, text, when]]);
  assert.equal(calls(env).length, 1);
});

const forecast = extra => ({ id: 'route', at: later, practiceId: 'prediction-log', source: 'app-predict',
  prediction: 'I worry the road will close', bd: 'typed-prediction', ...extra });
function typedOutcome(text, date) {
  const steps = [{ step: 3, note: text, text: 'What happened' }];
  return { outcome: text, outcomeAt: date, outcomeBd: 'typed-outcome', stepNotes: steps, edits: [
    { at: date, field: 'outcome', from: null, to: text },
    { at: date, field: 'outcomeAt', from: null, to: date },
    { at: date, field: 'outcomeBd', from: null, to: 'typed-outcome' },
    { at: date, field: 'stepNotes', from: [], to: steps },
  ] };
}

test('typed predictions and later outcomes keep independent dates and never refile their forecast, result or step copies', () => {
  const env = afterActivation();
  const task = 'Call the plumber about the sink', joy = 'I loved the quiet drive home';
  const outcomeTime = '2026-11-30T19:00:00Z';
  const record = forecast({ prediction: 'The road may close. ' + task, ...typedOutcome(joy, outcomeTime),
    consequence: 'I missed the early train', wentBetter: 'A guessed detail', est: { wentBetter: true } });
  record.stepNotes.unshift({ step: 1, text: 'An instruction', note: record.prediction });
  record.stepNotes.push({ step: 4, text: 'A prompt', note: 'A generated result' });
  env.advance(86400000);
  env.fsPut('practice_log_2026_11_29', { entries: [record] });
  env.say(/road may close/, [taskItem({ quote: task }), pred('The road may close')]);
  env.say(/quiet drive/, [item({ kind: 'joy', quote: joy }), pred(joy),
    item({ kind: 'outcome', quote: joy, outcome: joy, prediction_ids: ['route'] })]);
  env.go();
  env.go();
  assert.equal(calls(env).length, 2);
  assert.equal(sentText(env).split(task).length, 2);
  assert.match(sentText(env), /I missed the early train/);
  assert.doesNotMatch(sentText(env), /A guessed detail|An instruction|A generated result/);
  assert.ok(env.ledgerObjs().some(r => r.Parent_Task === 'Call the plumber'));
  const joys = env.fsVal('practice_joy_2026_11').entries.filter(e => e.what === joy);
  assert.equal(joys.length, 1);
  assert.equal(joys[0].at, new Date(outcomeTime).toISOString());
  assert.deepEqual(env.rows().filter(r => r.Source === "Nikhil's World").map(r => r.Kind), ['task', 'joy']);
  assert.equal(predictions(env).length, 0);
  assert.equal(predictions(env, 'practice_log_2026_11_30').length, 0);
});

test('new comments on a much older prediction and its latest outcome use their own times, never the old text', () => {
  const env = afterActivation();
  const key = 'practice:log:2026_09_05', old = '2026-09-05T15:00:00Z';
  const text = 'I was happy to see the sun', comment = 'Call the plumber about the sink', prefix = 'Long ago in September';
  const added = '2026-11-29T23:00:00Z', record = forecast({ at: old, ...typedOutcome(text, later), myNote: prefix + '\n' + comment });
  record.edits.push({ field: 'myNote', at: added, from: prefix, to: record.myNote, append: comment });
  env.fsPut('practice_moved_2026_11', { entries: [
    { key, entryId: record.id, field: 'outcomeAt', day: '2026-11-29' },
    { key: 'practice:log:2026_09_08', entryId: 'removed', field: 'outcomeAt', day: '2026-11-29', deleted: true },
  ] });
  env.fsPut('practice_log_2026_09_05', { entries: [record] });
  env.say(/happy to see/, [item({ kind: 'joy', quote: text })]);
  env.say(/plumber/, [taskItem({ quote: comment })]);
  env.go();
  env.go();
  assert.equal(calls(env).length, 2);
  assert.doesNotMatch(sentText(env), /September|worry the road/);
  assert.ok(env.ledgerObjs().some(r => r.Parent_Task === 'Call the plumber'));
  assert.equal(env.fsVal('practice_joy_2026_11').entries.find(e => e.what === text)?.at, new Date(later).toISOString());
  assert.match(calls(env)[1], /2:00 PM/);
});

test('generated predictions, auto-completions, protected records, steps and guessed text are never treated as typed words', () => {
  const env = afterActivation();
  const extras = [
    { source: 'app', consolidator: { id: 'generated' }, predictionSourceId: 'generated' },
    { source: 'voice', voice: { file: 'audio' } },
    { est: { prediction: true }, outcome: 'Inferred date', outcomeAt: later, outcomeSourceId: 'from-another-source' },
    { prediction: '', stepNotes: [{ step: 1, note: 'Auto-filled from a step' }] },
    { prediction: '', outcomeAt: later, outcome: 'A guessed outcome', consequence: 'Invented', est: { outcome: true, consequence: true } },
    { prediction: '', outcomeAt: later, outcome: 'Uncertain time', est: { outcomeAt: true } },
    { prediction: '', outcomeAt: later, outcome: 'From speech', outcomeVoice: { file: 'audio' } },
    { prediction: '', outcomeAt: later, outcome: 'From an email', outcomeConsolidator: { id: 'email' } },
    { prediction: 'private: this stays hidden', myNote: 'Also hidden' },
    { prediction: 'I finished a drawing', outcome: 'work: no model access', outcomeAt: later },
    { myNote: 'confidential: do not send this entry' },
  ];
  env.fsPut('practice_log_2026_11_29', { entries: extras.map((extra, i) => forecast({ ...extra, id: 'f' + i })) });
  env.go();
  env.go();
  assert.equal(calls(env).length, 0);
});

test('a re-dated outcome cannot replay a stale joy after a dry run', () => {
  const env = afterActivation({ dry: true });
  const outcome = 'I loved the scenery on my walk', entry = forecast({ at, ...typedOutcome(outcome, later) });
  env.fsPut('practice_log_2026_11_29', { entries: [entry] });
  env.say(/scenery/, [item({ kind: 'joy', quote: outcome })]);
  env.go();
  assert.equal(env.rows().find(r => r.Kind === 'joy')?.Status, 'dry-run');
  env.fsPut('practice_log_2026_11_29', { entries: [{ ...entry, outcomeAt: '2026-11-29T23:20:00Z' }] });
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  assert.equal(env.rows().find(r => r.Kind === 'joy')?.Status, 'check');
  assert.equal(calls(env).length, 1);
  assert.ok(!env.fsVal('practice_joy_2026_11').entries.some(e => e.what === outcome));
});
console.log('\n' + passed + ' passed, 0 failed');
