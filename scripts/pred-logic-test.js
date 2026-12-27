// Shared prediction helpers. Only invented data and the existing in-memory Apps Script environment.
// node scripts/pred-logic-test.js
const assert = require('node:assert/strict');
const { sortEnv } = require('./inbox-test');
const env = sortEnv();
const { nwiPredEnrich_: enrich, nwiPredComplete_: complete, nwiPredDuplicate_: duplicate,
  nwiPredBackfill_: backfill, nwiPredRating_: rating } = env.ctx;
const at = '2026-11-04T09:00:00Z';
const later = '2026-11-06T09:00:00Z';
const pred = (fields = {}) => ({ practiceId: 'prediction-log', prediction: 'Rae might not reply to my note', at, ...fields });
const result = (fields = {}) => ({ quote: 'Rae replied. It was all good 💛', outcomeAt: later, outcomeBd: 'd_1', at: later, ...fields });
const proposed = (history, extra = {}) => enrich(pred(extra), { quote: pred().prediction, tags: ['friends'] }, history).before;
const clone = (obj) => JSON.parse(JSON.stringify(obj));
let count = 0;
function test(name, check) {
  check();
  console.log('  ✓', name);
  count++;
}

test('voice numbers, both ends of the scale and separate before and after ratings', () => {
  assert.equal(rating('like a seven', 'before'), 7);
  assert.equal(rating('after was a three', 'after'), 3);
  assert.equal(rating('before 0/10, after 10/10', 'before'), 0);
  assert.equal(rating('before 0/10, after 10/10', 'after'), 10);
  assert.equal(rating('fear was eight out of ten', 'before'), 8);
  assert.equal(rating('how bad 0/10', 'consequenceBad'), 0);
  assert.equal(rating('now 3/10', 'after'), 3);
});
test('dates, counts, ambiguous or out-of-range scores and other fields are not ratings', () => {
  for (const text of ['after 4 classmates responded', 'after two hours', '1/10/2026', 'on 5/10', 'missed 3/10 trains',
    'after 9:10', 'before: 3/10',
    'after: 5.5', 'how bad 8/10', 'after: 11/10', 'after 3/10, after 6/10']) assert.equal(rating(text, 'after'), null, text);
});
test('separate predictions never receive a combined score on backfill or completion', () => {
  for (const scores of [{ likelihood: 0 }, { likelihood: 10, severity: 0 }, { severity: null }]) {
    const e = pred(scores);
    backfill(e, [], at);
    if (e.severity === 0) assert.equal(env.ctx.nwiPredLine_(e), e.prediction + ' · how sure: 10/10 · how bad if it happens: 0/10');
    assert.ok(complete(e, result(), []));
    assert.equal(e.before, undefined);
    assert.ok(!e.est?.before);
    for (const key of Object.keys(scores)) assert.equal(e[key], scores[key]);
  }
});
test('a direct score wins over a proposed number; inferred tags are flagged', () => {
  const text = 'My fear was 0/10. Rae might not reply to my note.';
  const e = enrich(pred(), { quote: text, before: 8 }, []);
  assert.equal(e.before, 0);
  assert.ok(!e.est.before && e.tags.length && e.est.tags);
  assert.equal(e.stepNotes[0].note, e.prediction);
  assert.equal(e.outcome, undefined);
});
test('a quote is preserved instead of a paraphrase and an unsupported rating remains a guess', () => {
  const quote = 'I entered a bake sale.\nWhat if no one likes the cake?';
  const e = enrich(pred(), { quote, text: 'wins: ' + quote, before: 8 }, []);
  assert.equal(e.prediction, quote);
  assert.equal(e.stepNotes[0].note, quote);
  assert.equal(e.est.before, true);
  assert.ok(e.before >= 0 && e.before <= 10);
});
test('extracts keep the original punctuation, emphasis and line breaks', () => {
  const text = 'Rae’s  message\nmight be misunderstood';
  const e = enrich(pred(), { quote: "Rae's message might be misunderstood", text: 'wins: ' + text }, []);
  assert.equal(e.prediction, text);
  assert.ok(!e.est.prediction);
  const unmatched = enrich(pred(), { text: 'I wrote a note', quote: 'Guessed text with fear 7/10' }, []);
  assert.ok(unmatched.est.prediction && unmatched.est.before);
});
test('cold scores respond to intensity, with bounded integers', () => {
  const score = (quote) => enrich(pred({ prediction: quote }), { quote }, []).before;
  assert.ok(score('I am terrified.') > score('I am slightly worried.'));
  assert.ok(Number.isInteger(score('I expect rain.')));
});
test('an invented score in a near match cannot be counted as an explicit rating', () => {
  const text = pred().prediction;
  const e = enrich(pred(), { text, quote: text + ' fear 10/10' }, []);
  assert.ok(!e.est.prediction && e.est.before);
  assert.ok(complete(e, result({ text: 'A reply', outcome: 'A reply', quote: 'A reply, after 9/10' }), []));
  assert.ok(!e.est.outcome && e.est.after);
});
test('people in the wider source context inform similarity without becoming a new field', () => {
  const history = [pred({ prediction: 'The battery will die', tags: ['travel'], who: ['Jo'], before: 10 })];
  const e = enrich(pred(), { quote: pred().prediction, who: ['Jo'] }, history);
  assert.ok(e.before > proposed(history));
  assert.ok(!e.who);
});
test('shared tags and people count more than unrelated observations, with no learning from pending guesses', () => {
  const peer = pred({ tags: ['friends'], before: 10 });
  const unrelated = pred({ prediction: 'The battery will die', tags: ['travel'], before: 10 });
  assert.ok(proposed([peer]) > proposed([unrelated]));
  assert.ok(proposed([{ ...unrelated, who: ['Rae'] }], { who: ['Rae'] }) > proposed([unrelated]));
  assert.equal(proposed([{ ...peer, est: { before: true } }, { ...peer, deleted: true }, { ...peer, before: null }]), proposed([]));
  assert.ok(proposed([{ ...peer, before: 0 }]) < proposed([]));
});
test('unconfirmed entries cannot train scores, receive outcomes or collect guessed fields', () => {
  for (const evidence of [{ suggested: true }, { consolidator: { attribution: 'uncertain' } },
    { consolidator: { attribution: 'for me' } }]) {
    const e = pred({ ...evidence, before: 10, tags: ['friends'], edits: [{ field: 'before', from: 0, to: 10, wasGuess: true }] });
    const saved = clone(e);
    assert.equal(proposed([e]), proposed([]));
    assert.equal(complete(e, result(), []), false);
    assert.equal(backfill(e, [], later), false);
    assert.deepEqual(e, saved);
    e.confirmedMine = true;
    assert.ok(proposed([e]) > proposed([]));
    assert.ok(complete(e, result(), []));
  }
});
test('an unconfirmed tag cannot increase similarity to another entry', () => {
  const e = pred({ prediction: 'The battery will die', before: 10, tags: ['friends'] });
  assert.equal(proposed([{ ...e, est: { tags: true } }]), proposed([{ ...e, tags: [] }]));
  assert.ok(proposed([e]) > proposed([{ ...e, tags: [] }]));
});
test('signed corrections adjust later guesses, without double-counting undone, conflicted or cleared reviews', () => {
  const train = (fields) => proposed([pred({ before: 5, tags: ['friends'], edits: [
    { field: 'before', from: 0, to: 5, wasGuess: true, ...fields }] })]);
  assert.ok(train({}) > proposed([]));
  assert.ok(train({ from: 10 }) < proposed([]));
  for (const fields of [{ undone: true }, { conflict: true }, { from: null }, { to: null }, { confirmed: true, from: 5 }]) {
    assert.equal(train(fields), proposed([]));
  }
});
test('a reply completes one waiting entry once, keeping the evidence, link and guessed fields separate', () => {
  const e = pred({ before: 0, tags: ['Rae'], note: 'kept', stepNotes: [{ step: 1, note: 'Original', custom: 42 }] });
  const raw = result();
  assert.equal(complete(e, raw, []), true);
  assert.equal(e.outcome, raw.quote);
  assert.equal(e.wentBetter, raw.quote);
  assert.equal(e.result, "didn't");
  assert.equal(e.outcomeAt, later);
  assert.equal(e.outcomeBd, 'd_1');
  assert.equal(e.before, 0);
  assert.ok(e.est.after && e.est.result && e.est.wentBetter && e.est.outcomeAt);
  assert.ok(!e.est.before && !e.est.outcomeBd && !e.est.tags);
  assert.equal(e.stepNotes[0].custom, 42);
  assert.equal(e.note, 'kept');
  assert.deepEqual(e.stepNotes.map(s => s.step), [1, 3, 4]);
  const saved = JSON.stringify(e);
  assert.equal(complete(e, result({ quote: 'another reply' }), []), false);
  assert.equal(JSON.stringify(e), saved);
});
test('a result-only entry keeps that result, zero scores, prior notes, edits and consequence fields', () => {
  const keep = { before: 0, after: 0, result: 'partly', consequence: 'My own words', consequenceBad: 0,
    wentBetter: 'A note', outcomeAt: at, outcomeBd: 'd_keep' };
  const e = pred({ ...keep, edits: [{ field: 'before', from: 8, to: 0, wasGuess: true }] });
  assert.ok(complete(e, result({ after: 7, result: "didn't", consequenceBad: 9, consequence: 'Another', wentBetter: 'Other' }), []));
  for (const field in keep) assert.equal(e[field], keep[field]);
  assert.equal(e.edits[0].from, 8);
  assert.equal(e.stepNotes.find(s => s.step === 4).note, 'partly');
});
test('manual outcomes, legacy outcome steps, deletions and explicit clears prevent replacement', () => {
  for (const row of [pred({ outcome: 'Already supplied' }), pred({ stepNotes: [{ step: 3, note: 'Already supplied' }] }),
    pred({ deleted: true }), pred({ outcome: '', edits: [{ field: 'outcome', from: 'removed', to: '' }] })]) {
    const saved = clone(row);
    assert.equal(complete(row, result(), []), false);
    assert.deepEqual(row, saved);
  }
  const e = pred({ before: null, after: null, tags: [], edits: [{ field: 'before', from: 7, to: null, wasGuess: true },
    { field: 'after', from: 0 }, { field: 'tags', from: ['old'] }] });
  assert.ok(complete(e, result(), []));
  assert.equal(e.before, null);
  assert.equal(e.after, null);
  assert.deepEqual(e.tags, []);
});
test('a closed hand-entered entry is enriched in place only once, preserving all of its own fields', () => {
  const fields = { outcome: 'A kind reply', result: "didn't", outcomeAt: later, tags: ['friends'],
    stepNotes: [{ step: 1, note: 'Will anyone see this?' }, { step: 3, note: 'A kind reply' }, { step: 4, note: "didn't" }] };
  const e = pred(clone(fields));
  assert.ok(backfill(e, [], later));
  for (const field in fields) assert.deepEqual(e[field], fields[field]);
  assert.ok(e.est.before && e.est.after && e.est.wentBetter);
  assert.equal(e.wentBetter, fields.outcome);
  assert.equal(e.edits.length, 3);
  assert.ok(e.edits.every(edit => edit.at === later && edit.from === null && e[edit.field] === edit.to));
  const saved = JSON.stringify(e);
  assert.equal(backfill(e, [], later), false);
  assert.equal(JSON.stringify(e), saved);
});
test('historical open predictions stay open without subsequent evidence', () => {
  const e = pred();
  assert.ok(backfill(e, [], later));
  assert.ok(e.est.before && e.est.tags);
  assert.ok(!e.after && !e.outcome && !e.result && !e.wentBetter && !e.outcomeAt);
  assert.equal(backfill(pred({ deleted: true }), [], later), false);
  assert.equal(backfill(pred({ practiceId: 'countdown' }), [], later), false);
});
test('an inferred date needs specific evidence of the outcome and is flagged for review', () => {
  const e = pred({ outcome: 'A reply', u: Date.parse(later), edits: [
    { field: 'outcome', at: later, conflict: true }, { field: 'outcome', at: later, undone: true }
  ] });
  assert.ok(backfill(e, [], later));
  assert.equal(e.outcomeAt, undefined);
  e.outcomeVoice = { memoAt: '2026-10-01T12:00:00Z' };
  assert.equal(backfill(e, [], later), false);
  e.outcomeVoice.memoAt = later;
  assert.ok(backfill(e, [], later));
  assert.equal(e.outcomeAt, later);
  assert.ok(e.est.outcomeAt);
});
test('identity survives edits, but two fears from the same file or the same words in another memo stay distinct', () => {
  const a = pred({ predictionSourceId: 'voice:x:1', voice: { file: 'x', quote: 'Rae might not reply' } });
  assert.ok(duplicate(a, pred({ predictionSourceId: 'voice:x:1', prediction: 'words edited' })));
  assert.ok(!duplicate(a, pred({ predictionSourceId: 'voice:x:2', prediction: 'I will miss the bus', voice: { file: 'x', quote: 'I will miss the bus' } })));
  assert.ok(!duplicate(a, pred({ predictionSourceId: 'voice:y:1', voice: { file: 'y', quote: 'Rae might not reply' } })));
});
test('a manual entry about a song is matched across a win, without merging different friends', () => {
  const hand = pred({ prediction: 'Someone might hear my song at the festival' });
  const candidate = pred({ prediction: 'everybody could hear it', consolidator: { quote: 'I submitted a festival song and everybody could hear it' } });
  assert.ok(duplicate(hand, candidate));
  assert.ok(!duplicate(pred({ prediction: 'I am worried that Rae will hear my song' }),
    pred({ prediction: 'I am worried that Nick will hear my song' })));
  assert.ok(!duplicate(hand, { ...candidate, at: '2026-12-31T09:00:00Z' }));
});
assert.equal(env.fsWrites.length, 0);
assert.equal(env.gemCalls.length, 0);
console.log('\n' + count + ' passed, 0 failed');
