// Fictional speakers and assignments. Every external service, including the extractor, runs in cEnv.
const assert = require('node:assert/strict');
const { cEnv, item, taskItem, LROWS } = require('./consolidate-test');
let passed = 0, failed = 0;
function test(name, run) {
  try { run(); passed++; console.log('  ✓', name); }
  catch (error) { failed++; console.error('  ✗', name, '\n' + error.stack); }
}

const turnIn = 'Mary has to turn in her part';
const reply = 'Mary has to get back to Josh';
const follow = 'two weeks later I have to follow up with Mary';
const title = 'Follow up with Mary';
const newRows = e => e.ledgerObjs().slice(LROWS.length);
const tasks = e => newRows(e).map(row => row.Parent_Task);
const actions = e => e.rows().filter(r => r.Kind === 'task');
const practice = 'practice_log_2026_11_29';
const predictions = e => (e.fsVal(practice)?.entries || []).filter(r => r.practiceId === 'prediction-log');
const task = (quote, title, extra = {}) => taskItem({ quote, title, steps: [], confidence: 0.99, about: 'me', ...extra });
const setup = (dry = false) => cEnv({ dry, props: { CONSOLIDATE_SUGGESTIONS: 'true' } }).setup();
function typed(text, items, dry = false) {
  const e = setup(dry);
  e.setBd([{ h: 'Sunday, Nov 29, 2026' }, "note: " + text + " (from Nikhil's World, 1:10 PM)"]);
  e.say(/Mary/, items);
  e.go();
  return e;
}

test('Mary owns both assignments. The follow-up with Mary belongs to the writer', () => {
  const e = typed([turnIn, reply, follow].join('. '), [
    task(turnIn, 'Turn in her part'), task(reply, 'Get back to Josh'), task(follow, title)
  ]);
  e.go();
  assert.deepEqual(tasks(e), [title]);
  assert.deepEqual(actions(e).map(r => r.Status), ['ignored', 'ignored', 'filed']);
  assert.equal(actions(e)[2].Quote, follow);
  assert.equal(JSON.parse(actions(e)[2].Plan).it.attribution, 'mine');
});
test('a quote that omits the assignee cannot convert her action into his task', () => {
  const e = typed(reply, [task('get back to Josh', 'Get back to Josh')]);
  assert.equal(actions(e).length, 1);
  assert.equal(actions(e)[0].Status, 'ignored');
  assert.equal(e.ledgerWrites().length, 0);
});
test('one extraction spanning three sentences keeps only the writer’s action on preview and replay', () => {
  const text = [turnIn, reply, follow].join('. ');
  const e = typed(text, [task(text, 'Get back to Josh', { steps: [{ action: 'Turn in her part' }] })], true);
  assert.equal(e.ledgerWrites().length, 0);
  const row = actions(e)[0];
  assert.equal(row.Status, 'dry-run');
  assert.equal(row.Quote, follow);
  assert.equal(JSON.parse(row.Plan).where.ledger.task, title);
  e.props.CONSOLIDATE_DRY_RUN = 'false';
  e.go(); e.go();
  assert.deepEqual(tasks(e), [title]);
  assert.doesNotMatch(JSON.stringify(newRows(e)), /Josh|turn in her part/i);
});
test('one sentence with two owners and an unreliable model title never assigns Mary’s step to him', () => {
  const text = reply + ', but ' + follow;
  const e = typed(text, [task(text, 'Get back to Josh', { confidence: 0.33, about: 'uncertain' })]);
  assert.deepEqual(tasks(e), [title]);
  assert.doesNotMatch(JSON.stringify(newRows(e)), /Josh/);
});
test('the first person in an explicit commitment overrides a mistaken high-confidence other label', () => {
  const e = typed(follow, [task(follow, title, { about: 'other' })]);
  assert.deepEqual(tasks(e), [title]);
});
test('asking another person to do something is itself a legitimate personal action', () => {
  const text = 'I need to ask Mary to get back to Josh';
  const e = typed(text, [task(text, 'Ask Mary to get back to Josh', { confidence: 0.51, about: 'uncertain' })]);
  assert.deepEqual(tasks(e), ['Ask Mary to get back to Josh']);
  assert.ok(JSON.parse(actions(e)[0].Plan).it.suggested);
});
test('direct email separates the sender’s own commitment from the request to Nikhil', () => {
  const e = setup(), own = 'I need to turn in my part', ask = 'Nikhil, can you follow up with Mary?';
  e.addMail({ from: 'Rae <rae@example.invalid>', subject: 'Checking in', body: own + '. ' + ask });
  e.say(/Checking in/, [task(own, 'Turn in my part'), task(ask, title)]);
  e.go(); e.go();
  assert.deepEqual(tasks(e), [title]);
  assert.deepEqual(actions(e).map(r => r.Status), ['ignored', 'filed']);
  const it = JSON.parse(actions(e)[1].Plan).it;
  assert.ok(it.suggested);
  assert.equal(it.attribution, 'to_me');
  assert.doesNotMatch(JSON.stringify(newRows(e)), /Rae|example.invalid|turn in my part/i);
});
test('a request explicitly addressed to Mary in a received email does not create a personal task', () => {
  const text = 'Mary, can you get back to Josh?';
  for (const quote of [text, 'can you get back to Josh?', 'get back to Josh']) {
    const e = setup();
    e.addMail({ from: 'Rae <rae@example.invalid>', body: text });
    e.say(/Mary/, [task(quote, 'Get back to Josh')]);
    e.go();
    assert.equal(actions(e).length, 1);
    assert.equal(e.ledgerWrites().length, 0, quote);
    assert.deepEqual(tasks(e), []);
  }
});
test('an uncertain voice saying I need to retains a suggested task without claiming the words are his', () => {
  const e = setup(), text = 'I need to call Mary about the poster.';
  e.go(); e.advance(3 * 60000);
  e.addAudio('20261129 133100-New.m4a', 'Speaker unsure: ' + text, 60);
  e.twoRuns();
  e.say(/about the poster/, [task(text, 'Call Mary about the poster', { confidence: 0.48, about: 'uncertain' })]);
  e.go(); e.go();
  assert.deepEqual(tasks(e), ['Call Mary about the poster']);
  const { u, it } = JSON.parse(actions(e)[0].Plan);
  assert.equal(u.speaker, 'Speaker unsure');
  assert.ok(u.speakerUncertain && u.reviewOnly && !u.own);
  assert.ok(it.suggested && it.attribution === 'uncertain');
});
test('low-confidence app notes preserve exact words and provisional attribution for both wins and predictions', () => {
  const e = setup(), win = 'I submitted the story despite the nerves', fear = 'I think the editor will laugh at it';
  e.go(); e.advance(3 * 60000);
  e.fsPut('notes_2026_11_29', { notes: [{ id: 'story', at: '2026-11-29T22:31:00.000Z', text: win + '. ' + fear }] });
  e.say(/editor will laugh/, [item({ kind: 'win', quote: win, what: 'Made up summary', confidence: 0.45 }),
    item({ kind: 'prediction', quote: fear, prediction: fear, confidence: 0.46 })]);
  e.go(); e.go();
  const entries = e.fsVal('practice_joy_2026_11').entries.filter(x => x.what === win);
  assert.equal(entries.length, 1);
  assert.equal(predictions(e).length, 1);
  assert.equal(predictions(e)[0].prediction, fear);
  for (const x of [entries[0], predictions(e)[0]]) {
    assert.ok(x.suggested);
    assert.equal(x.consolidator.attribution, 'mine');
    assert.ok(!x.bd && !x.confirmedMine);
  }
});
test('other people’s observations can suggest a win and prediction without importing their fear score', () => {
  const e = setup(true), win = 'You won the local poetry award', fear = 'You feared everyone would laugh at the reading and my fear score was 10/10';
  e.addMail({ from: 'Rae <rae@example.invalid>', body: win + '. ' + fear });
  e.say(/poetry award/, [item({ kind: 'win', quote: win, confidence: 0.43, who: ['Someone else'] }),
    item({ kind: 'prediction', quote: fear, prediction: fear, before: 10, confidence: 0.46 })]);
  e.go();
  assert.equal(e.firestoreWrites(), 0);
  e.props.CONSOLIDATE_DRY_RUN = 'false';
  e.go(); e.go();
  const joy = e.fsVal('practice_joy_2026_11').entries.find(x => x.what === win);
  const [prediction] = predictions(e);
  assert.ok(joy && joy.win && prediction);
  for (const x of [joy, prediction]) {
    assert.ok(x.suggested && !x.confirmedMine);
    assert.equal(x.consolidator.attribution, 'to_me');
    assert.equal(x.consolidator.link, '');
    assert.ok(!x.bd);
  }
  assert.deepEqual(joy.who, []);
  assert.equal(prediction.prediction, fear);
  assert.ok(prediction.est.before);
  assert.notEqual(prediction.before, 10);
});
test('a repeated report in a new message cannot bring a deleted prediction back', () => {
  const e = setup(), text = 'You feared the neighbors would complain about the drums';
  e.say(/neighbors would complain/, [item({ kind: 'prediction', quote: text, prediction: text, confidence: 0.42 })]);
  e.addMail({ body: text, internalDate: Date.parse('2026-11-29T22:00Z') });
  e.go();
  assert.equal(predictions(e).length, 1);
  const saved = e.fsVal(practice);
  saved.entries.find(x => x.practiceId === 'prediction-log').deleted = true;
  e.fsPut(practice, saved);
  e.addMail({ body: text, internalDate: Date.parse('2026-11-29T22:10Z') });
  e.go(); e.go();
  assert.deepEqual(e.fsVal(practice), saved);
  assert.deepEqual(e.rows().filter(r => r.Kind === 'prediction').map(r => r.Status), ['filed', 'ignored']);
});
test('the writer’s action can precede Mary’s or follow it after a conjunction', () => {
  for (const [text, expected] of [['I have to follow up with Mary and ' + turnIn, title],
      [reply + ' and I’ll call Mary', 'Call Mary']]) {
    const e = typed(text, [task(text, 'Get back to Josh', { confidence: 0.49, about: 'uncertain' })]);
    assert.deepEqual(tasks(e), [expected]);
    assert.doesNotMatch(JSON.stringify(newRows(e)), /Josh|turn in her part/i);
  }
});
test('the action in a relative clause belongs to Mary', () => {
  const text = 'I have to follow up with Mary, who has to get back to Josh';
  const e = typed(text, [task(text, 'Get back to Josh', { confidence: 0.49, about: 'uncertain' })]);
  assert.deepEqual(tasks(e), [title]);
  assert.doesNotMatch(JSON.stringify(newRows(e)), /Josh/);
});
test('even an empty extraction can recover the personal follow-up without assigning Mary’s work', () => {
  const e = typed([turnIn, reply, follow].join('. '), []);
  e.go();
  assert.deepEqual(tasks(e), [title]);
  assert.equal(actions(e)[0].Quote, follow);
  assert.ok(JSON.parse(actions(e)[0].Plan).it.suggested);
  assert.doesNotMatch(JSON.stringify(newRows(e)), /Josh|turn in her part/i);
});
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
