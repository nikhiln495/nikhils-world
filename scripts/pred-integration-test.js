// A prediction already entered by hand, the voice queue and replay. All data and services are fake.
const assert = require('node:assert/strict');
const { cEnv, item } = require('./consolidate-test');
const { sortEnv } = require('./inbox-test');
let passed = 0;
function test(name, fn) {
  fn();
  console.log('  ✓', name);
  passed++;
}
const key = 'practice_log_2026_11_26';
const quote = 'I sent my comic to the club even though I was scared the other artists might laugh at my drawings';
const reply = '“We loved the drawings!”\nCould you send another? 🎨';
function manual(extra = {}) {
  return {
    id: 'p-draw', practiceId: 'prediction-log', at: '2026-11-26T20:00:00Z', time: '11:00',
    source: 'manual', prediction: 'I was scared the other artists might laugh at my drawings', tags: ['art'],
    outcome: reply, result: "didn't", outcomeAt: '2026-11-29T21:00:00Z',
    stepNotes: [{ step: 1, note: 'My comic' }, { step: 3, note: reply }, { step: 4, note: "didn't" }],
    ...extra,
  };
}
const lines = env => env.fsVal('dump_captures_2026_11').entries.filter(c => c.tag === 'predict outcome:');
function existing(dry, extra) {
  const env = cEnv({ dry }).setup();
  const orig = manual(extra);
  env.fsPut(key, { date: '2026-11-26', entries: [orig, {id:'unrelated', note: 'old note'}], extra: 'keep' });
  env.setBd([{ h: 'Thursday, Nov 26, 2026' }, 'wins: ' + quote + " (from Nikhil's World, 11:00 AM)"]);
  env.say(/comic/, [item({ kind: 'prediction', quote, prediction: quote, tags: ['art'] })]);
  return { env, orig };
}

test('a hand-entered outcome and its win survive a preview, a live replay and a repeat without duplication', () => {
  const { env, orig } = existing(true);
  env.go();
  assert.equal(env.firestoreWrites(), 0);
  assert.deepEqual(env.fsVal(key).entries[0], orig);
  assert.ok(env.rows().some(r => /Would fill .*before.*after.*wentBetter.*outcomeBd/.test(r.Went_To)));
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  const doc = env.fsVal(key), e = doc.entries[0];
  assert.equal(doc.extra, 'keep');
  assert.deepEqual(doc.entries.slice(1), [{id:'unrelated', note: 'old note'}]);
  for (const field of Object.keys(orig)) assert.deepEqual(e[field], orig[field], field);
  for (const field of ['before', 'after', 'wentBetter']) assert.ok(e.est[field] && e[field] != null);
  assert.ok(!e.est.result && !e.est.outcome && !e.est.outcomeAt && !e.est.tags);
  assert.equal(lines(env).length, 1);
  assert.equal(lines(env)[0].id, e.outcomeBd);
  assert.equal(lines(env)[0].text, reply + " (didn't)");
  const writes = env.firestoreWrites();
  env.go();
  assert.equal(env.firestoreWrites(), writes);
  assert.deepEqual(env.fsVal(key), doc);
  assert.equal(lines(env).length, 1);
});

test('typed zero, a cleared value and edits made after preview win on replay', () => {
  const { env } = existing(true);
  env.go();
  const doc = env.fsVal(key), e = doc.entries[0];
  Object.assign(e, { before: 0, after: 9, wentBetter: '', edits: [{ at: '2026-11-29T21:30:00Z', field:'wentBetter', from:'old words', to:'' }] });
  env.fsPut(key, doc);
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  const latest = env.fsVal(key).entries[0];
  assert.equal(latest.before, 0);
  assert.equal(latest.after, 9);
  assert.equal(latest.wentBetter, '');
  assert.deepEqual(latest.edits[0], e.edits[0]);
  assert.ok(!latest.est?.before && !latest.est?.after && !latest.est?.wentBetter);
  assert.equal(lines(env)[0].text, reply + " (didn't) · after: 9/10");
});

test('a private entry and a deleted prediction are never repaired or relinked', () => {
  const env = cEnv().setup(), entries = [manual({ private: true }), manual({ id: 'removed', deleted: true })];
  env.fsPut(key, { entries });
  env.go();
  assert.deepEqual(env.fsVal(key).entries, entries);
  assert.equal(lines(env).length, 0);
});

test('a failed linked-line write is retried by ID, and changing the date later does not clone the line', () => {
  const { env } = existing(false);
  const save = env.ctx.nwcCapture_;
  env.ctx.nwcCapture_ = () => { throw new Error('connection interrupted'); };
  env.go();
  const id = env.fsVal(key).entries[0].outcomeBd;
  assert.ok(id);
  assert.equal(lines(env).length, 0);
  env.ctx.nwcCapture_ = save;
  env.go();
  assert.equal(lines(env).length, 1);
  assert.equal(lines(env)[0].id, id);
  const doc = env.fsVal(key), e = doc.entries[0];
  e.edits.push({ at:'2026-11-29T22:00:00Z', field:'outcomeAt', from:e.outcomeAt });
  e.outcomeAt = '2026-12-01T18:00:00Z';
  env.fsPut(key, doc);
  env.go();
  assert.equal(lines(env).length, 1);
  assert.equal(env.fsVal('dump_captures_2026_12')?.entries.length || 0, 0);
});

const when = new Date('2026-11-26T20:00:00Z');
function memo(env, answer, text, context) {
  const c = env.ctx;
  return c.nwiSortFile_(answer, text, when, context || c.nwiSortContext_(when, text), 'recording', 'file-1');
}
test('voice dry run keeps the plan, and a changed transcript excerpt cannot duplicate a corrected entry', () => {
  const env = sortEnv({ props: { CONSOLIDATE_DRY_RUN: 'true' } });
  const answer = { predictions: [{ quote, prediction: 'a stray paraphrase', tags: ['art'] }] };
  const preview = memo(env, answer, quote);
  assert.match(preview.preview, /Would add 1/);
  assert.equal(env.fsWrites.length, 0);
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  memo(env, answer, quote);
  const doc = env.fsVal(key), e = doc.entries[0];
  assert.equal(e.prediction, quote);
  assert.ok(e.est.before && e.est.tags && !e.est.prediction);
  assert.match(e.predictionSourceId, /^voice:file-1:/);
  e.prediction = 'Corrected words';
  e.before = 0;
  delete e.est.before;
  env.fsPut(key, doc);
  memo(env, answer, quote);
  memo(env, { predictions: [{ quote: 'the other artists might laugh at my drawings', prediction: 'another wording' }] }, quote);
  assert.deepEqual(env.fsVal(key).entries, [e]);
  assert.equal(env.fsVal('dump_captures_2026_11').entries.filter(c => c.tag === 'predict:').length, 1);
});

test('voice rejects a changed waiting prediction, uncertain evidence, ambiguous IDs and invented words', () => {
  const env = sortEnv(), k = 'practice_log_2026_11_24';
  const said = 'I got my ski pass in time for the sunshine';
  const o = { prediction_id:'e_wait1', outcome: said, quote: said, result: "didn't" };
  const ctx = env.ctx.nwiSortContext_(when);
  const doc = env.fsVal(k);
  doc.entries[0].prediction = 'Another prediction';
  env.fsPut(k, doc);
  memo(env, { outcomes: [o] }, said, ctx);
  const wish = 'Maybe I will get my ski pass tomorrow';
  memo(env, { outcomes: [{...o, outcome: wish, quote: wish}] }, wish);
  memo(env, { outcomes: [o, {...o, prediction_id: 'another'}] }, said);
  const invented = said.replace('ski pass', 'dog leash');
  memo(env, { outcomes: [{...o, outcome: invented, quote: invented}] }, said);
  assert.deepEqual(env.fsVal(k), doc);
  assert.equal(lines(env).length, 0);
});

test('voice outcomes are verbatim, keep typed values, and never repeat guessed scores as spoken ratings', () => {
  const env = sortEnv(), k = 'practice_log_2026_11_24';
  const said = 'I made it in time for skiing in the sun';
  const answer = { outcomes: [{ prediction_id:'e_wait1', outcome:'not his words', quote:said, result:"didn't", after:8 }] };
  memo(env, answer, said);
  memo(env, answer, said);
  const e = env.fsVal(k).entries[0];
  assert.equal(e.outcome, said);
  assert.equal(e.before, 3);
  assert.ok(e.est.after && e.est.result && e.est.outcomeAt && !e.est.before);
  assert.match(e.outcomeSourceId, /^voice:file-1:/);
  assert.equal(lines(env).length, 1);
  assert.equal(lines(env)[0].text, said + " (didn't) · result guessed");
});
test('preview predicts and links the later reply in the same batch, then replays both exactly once', () => {
  const env = cEnv({dry:true}).setup();
  const said = 'Your comic made our day!';
  env.setBd([{h: 'Sunday, Nov 29, 2026'}, 'note: The club replied: ' + said + " (from Nikhil's World, 9:04 AM)",
    {h:'Thursday, Nov 26, 2026'}, 'wins: ' + quote + " (from Nikhil's World, 11:00 AM)"]);
  env.say(/comic/, prompt => {
    if (!prompt.includes('Return ONLY outcomes')) return [item({kind:'prediction', quote, prediction:quote})];
    const id = /"(e_c[0-9a-f]+)","2026_11_26"/.exec(prompt)[1];
    return [item({kind:'outcome', quote: said, outcome:said, prediction_ids:[id], result:"didn't"})];
  });
  env.go();
  assert.equal(env.firestoreWrites(), 0);
  assert.deepEqual(env.rows().filter(r => r.Status === 'dry-run').map(r => r.Kind), ['prediction','outcome']);
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  env.go();
  const doc = env.fsVal(key);
  assert.equal(doc.entries.length, 1);
  assert.equal(doc.entries[0].outcome, said);
  assert.equal(lines(env).length, 0, 'read from the Brain Dump, so no line goes back into it (Dec 26, 2026)');
  env.go();
  assert.equal(lines(env).length, 0, 'nor by the review of his predictions');
  assert.ok(!env.fsVal(key).entries[0].outcomeBd);
});

test('the same quote offered to two targets or framed as a hypothetical leaves both open', () => {
  const env = cEnv().setup();
  const entry = manual({outcome:null, result:null, outcomeAt:null, stepNotes:[]});
  env.fsPut(key, { entries: [entry, {...entry,id:'p-comic'}] });
  const msg = 'We would love a copy of the drawing';
  const result = id => item({kind:'outcome', quote:msg, outcome:msg, prediction_ids:[id], result:"didn't"});
  env.setBd([{h: 'Sunday, Nov 29, 2026'}, 'note: ' + msg]);
  env.say(/drawing/, [result('p-draw'), result('p-comic')]);
  env.go();
  assert.ok(env.fsVal(key).entries.every(e => !e.outcome));
  assert.ok(env.rows().some(r => r.Kind === 'outcome' && r.Status === 'check'));
  env.model.length = 0;
  env.setBd([{h: 'Sunday, Nov 29, 2026'}, 'What if the club says “' + msg + '” instead?']);
  env.say(/drawing/, [result('p-draw')]);
  env.go();
  assert.ok(env.fsVal(key).entries.every(e => !e.outcome));
});

test('a correspondent’s rating in incoming mail cannot become a personal rating', () => {
  const env = cEnv().setup();
  env.fsPut(key, {entries:[manual({ outcome:null, result:null, outcomeAt:null, stepNotes:[] })]});
  const said = 'We loved the comic. My anxiety was a ten.';
  env.addMail({ body:said });
  env.say(/loved the comic/, [item({kind:'outcome', quote:said, outcome:said, prediction_ids:['p-draw'], result:"didn't", after:10})]);
  env.go();
  const e = env.fsVal(key).entries[0];
  assert.equal(e.outcome, said);
  assert.ok(e.est.after && e.after !== 10);
});

test('older open items and corrections stay available to app and voice extraction without sending scores', () => {
  const env = cEnv({ props:{ CONSOLIDATE_FROM: '2026-11-01' } }).setup();
  const oldKey = 'practice_log_2026_11_14';
  const prior = { id:'prior', practiceId:'prediction-log', prediction:quote, tags:['art'], before:10,
    edits:[{ field:'before', from:2, to:10, wasGuess:true }], at:'2026-11-14T17:00:00Z' };
  env.fsPut(oldKey, {entries:[prior]});
  const said = 'The artists liked the comic and invited me back!';
  env.setBd([{h: 'Sunday, Nov 29, 2026'}, 'note: ' + said]);
  env.say(/artists liked/, [item({kind:'outcome', quote:said, outcome:said, prediction_ids:['prior'], result:"didn't"})]);
  env.go();
  assert.equal(env.fsVal(oldKey).entries[0].outcome, said);
  const dates = JSON.parse(env.props.CONSOLIDATE_PREDICTION_DATES);
  assert.ok(dates.days.includes('2026_11_14'));
  assert.ok(!JSON.stringify(dates).includes('comic'));
  const c = env.ctx, now = new Date('2026-11-29T22:30:00Z');
  const target = {prediction:'My comic might be rejected', tags:['art']};
  const fresh = c.nwiSortContext_(now, 'My comic');
  const score = history => c.nwiPredEstimate_(target, 'before', null, history);
  assert.ok(score(fresh.history) > score([]));
  env.fsPut(oldKey, {entries:[{...prior, deleted:true}]});
  assert.ok(!c.nwiSortContext_(now, 'My comic').history.some(e => e.id === prior.id));
});

test('a later preview run finds an earlier pending prediction and keeps third-party ratings separate', () => {
  const env = cEnv({ dry:true }).setup();
  const first = [{ h:'Thursday, Nov 26, 2026' }, 'wins: ' + quote + " (from Nikhil's World, 11:00 AM)"];
  env.setBd(first);
  env.say(/comic/, [item({kind:'prediction', quote, prediction:quote})]);
  env.go();
  const said = 'I loved those drawings. My anxiety was a ten.';
  env.setBd([{h:'Sunday, Nov 29, 2026'}, 'They replied: “' + said + '”', ...first]);
  env.say(/anxiety/, prompt => {
    const id = /"(e_c[0-9a-f]+)","2026_11_26"/.exec(prompt)[1];
    return [item({kind:'outcome', quote: said, outcome:said, prediction_ids:[id], result:"didn't", after:10})];
  });
  env.go();
  assert.equal(env.firestoreWrites(), 0);
  assert.ok(env.rows().some(r => r.Kind === 'outcome' && r.Status === 'dry-run' && /after=\d+ \(guessed\)/.test(r.Went_To)));
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  const e = env.fsVal(key).entries[0];
  assert.equal(e.outcome, said);
  assert.ok(e.est.after && e.after !== 10);
});

console.log('\n' + passed + ' passed, 0 failed');
