// Synthetic sources. The shared consolidator harness fakes the model and every Google request.
const assert = require('node:assert/strict');
const { cEnv, item } = require('./consolidate-test');
const TODAY = 'Sunday, Nov 29, 2026';
const EARLIER = 'Thursday, Nov 26, 2026';
const fear = 'I posted a song even though it scares me that the whole club could hear it';
const reply = 'What a lovely tune! 🎵 Thanks for sharing it.';
const pred = (quote, overrides) => item({ kind: 'prediction', quote, prediction: quote, tags: ['music'], ...overrides });
const update = (quote, id, overrides) => item({ kind: 'outcome', quote, outcome: quote, prediction_ids: [id], result: "didn't", ...overrides });
const entries = (env, day = 26) => (env.fsVal('practice_log_2026_11_' + day)?.entries || []).filter(e => e.practiceId === 'prediction-log');
const seed = (env, extra) => env.fsPut('practice_log_2026_11_26', { date: '2026-11-26', entries: [
  { id: 'existing', practiceId: 'prediction-log', time: '17:37', prediction: fear, before: 8, tags: ['music'], who: ['Sam'], ...extra },
] });
const prompts = env => env.gemCalls.map(c => c.body.contents[0].parts[0].text);
const sent = env => prompts(env).map(p => p.split('<<<CONTENT')[1]).join('\n');
let passed = 0;
function test(name, fn) {
  fn();
  console.log('  ✓', name);
  passed++;
}

test('typed wins and notes are both checked for embedded fears, with separate dates and original wording', () => {
  const env = cEnv().setup();
  const thought = "I'm afraid my train will run late";
  env.setBd([{ h: TODAY }, 'note: ' + thought + " (from Nikhil's World, 9:45 AM)",
    { h: EARLIER }, 'wins: ' + fear + " (handled) (from Nikhil's World, 5:37 PM)"]);
  env.say(/whole club/, [item({ kind: 'win', quote: fear }), pred(fear, {prediction: 'A paraphrase missing the original meaning'}), pred(thought)]);
  env.go();
  assert.equal(entries(env)[0].prediction, fear);
  assert.equal(entries(env)[0].time, '17:37');
  assert.equal(entries(env)[0].consolidator.quote, fear);
  assert.equal(entries(env, 29)[0].time, '09:45');
  assert.equal(entries(env, 29)[0].prediction, thought);
  assert.equal(env.fsVal('practice_joy_2026_11').entries.filter(e => e.win).length, 1);
  const req = env.gemCalls[0].body;
  assert.match(req.systemInstruction.parts[0].text, /even inside a win/);
  assert.equal(req.generationConfig.responseSchema.properties.items.items.properties.wentBetter.type, 'STRING');
});

test('a later quoted reply in his chat completes a hand-entered prediction, with no assistant wording', () => {
  const env = cEnv().setup();
  seed(env);
  env.setBd([{h: TODAY}, 'Nov 29 from Claude Duet (nightly, verbatim)',
    '9:04 AM Claude: Probably everyone at the club will love it.',
    '9:09 AM Nikhil: Sam replied about my song:', reply,
    '9:12 AM Claude: Great! Tell the club you did it.',
    'Summary: I am afraid it will rain today.']);
  env.say(/lovely tune/, [update(reply, 'existing', {wentBetter: 'Thanks for sharing it.'})]);
  env.go();
  const row = entries(env)[0];
  assert.equal(row.prediction, fear);
  assert.equal(row.before, 8);
  assert.equal(row.outcome, reply);
  assert.equal(row.result, "didn't");
  assert.equal(row.wentBetter, 'Thanks for sharing it.');
  assert.equal(row.outcomeAt, '2026-11-29T18:09:00.000Z');
  assert.ok(!row.outcomeBd, 'its words stand in the Brain Dump already: no second line (Dec 26, 2026)');
  assert.equal(row.outcomeConsolidator.quote, reply);
  assert.doesNotMatch(sent(env), /Probably everyone|Tell the club|Summary:/);
  assert.match(prompts(env)[0], /existing.*music.*Sam/);
  env.go();
  assert.equal(entries(env).length, 1);
  assert.equal(env.rows().filter(x => x.Kind === 'outcome' && x.Status === 'filed').length, 1);
});

test('a batch with both dates gets a second outcome-only pass after the prediction has an ID', () => {
  const env = cEnv().setup();
  env.setBd([{h: TODAY}, "note: They replied about the song: " + reply + " (from Nikhil's World, 9:04 AM)",
    {h: EARLIER}, 'wins: ' + fear + " (from Nikhil's World, 5:37 PM)"]);
  env.say(/song/, prompt => {
    if (!prompt.includes('Return ONLY outcomes')) return [pred(fear)];
    const id = entries(env)[0].id;
    assert.ok(prompt.includes(id));
    assert.ok(!prompt.split('<<<CONTENT')[1].includes(fear));
    return [update(reply, id), item({kind: 'win', quote: reply})];
  });
  env.go();
  assert.equal(entries(env)[0].outcome, reply);
  assert.equal(prompts(env).filter(p => p.includes('Return ONLY outcomes')).length, 1);
  assert.equal(env.rows().filter(x => x.Kind === 'win').length, 0);
});

test('only his turns in a tagged long chat reach extraction, including multiline replies', () => {
  const env = cEnv().setup();
  seed(env);
  env.setBd([{h: TODAY}, "note: paste: 16 lines, 1,652 characters, starts 'Assistant: this is unsolicited' (from Nikhil's World, 11:01 AM, words: Nikhil, AI draft)"]);
  env.newDoc('Brain Dump Pastes Nov 2026', [{ text: TODAY, heading: 'HEADING1' }, "note: paste (from Nikhil's World, 11:01 AM, words: Nikhil, AI draft)",
    'Assistant: this is unsolicited', 'Nikhil: Sam sent this about my song:', reply, 'Codex: text to exclude']);
  env.say(/lovely tune/, [update(reply, 'existing')]);
  env.go();
  assert.equal(entries(env)[0].outcome, reply);
  assert.doesNotMatch(sent(env), /unsolicited|text to exclude/);
});

test('private tags, generated prediction lines and drafts stay out of all model input', () => {
  const env = cEnv().setup();
  env.setBd([{ h: TODAY }, 'task: confidential: hidden task', 'worry: life: private: hidden thought',
    "predict: a saved prediction (from Nikhil's World, 2:30 PM)", "edit: predict outcome: a saved answer (from Nikhil's World, 2:40 PM)",
    "note: draft here (from Nikhil's World, 2:41 PM, AI draft)", "note: guest here (from Nikhil's World, 2:44 PM, words: Taylor)",
    "wins: original words here (from Nikhil's World, 2:45 PM)"]);
  env.go();
  assert.match(sent(env), /original words/);
  assert.doesNotMatch(prompts(env).join(' '), /hidden task|hidden thought|a saved prediction|a saved answer|draft here|guest here/);
});

test('no invented wording, mixed-source quotes, guesses, earlier evidence or conflicting stored results', () => {
  for (const [text, quote, opts, extra, date] of [
    [reply, reply, { outcome: 'a reply that was never sent' }],
    ['Maybe Sam liked the song', 'Maybe Sam liked the song'],
    [reply, reply, {prediction_ids: ['existing','other']}],
    [reply, reply, {}, {result:'came true'}],
    [reply, reply, {}, {}, EARLIER],
    ['Sam heard the song\nThey told me it was nice', 'Sam heard the song They told me it was nice'],
  ]) {
    const env = cEnv().setup();
    seed(env, extra);
    env.setBd([{h: date || TODAY}, ...text.split('\n').reverse()]);
    env.say(/./, [update(quote, 'existing', opts)]);
    env.go();
    assert.ok(!entries(env)[0].outcome, text);
  }
});

test('incoming worries are not his, while a direct reply can supply actual outcome evidence', () => {
  const env = cEnv().setup();
  seed(env);
  const words = 'I think my car might break down';
  env.addMail({ body: words + '. Your song was beautiful.' });
  env.say(/break down/, [pred(words), update('Your song was beautiful.', 'existing')]);
  env.go();
  assert.equal(entries(env, 29).length, 0);
  assert.equal(entries(env)[0].outcome, 'Your song was beautiful.');
});

test('an old dry-run plan is checked against the original chat again before filing', () => {
  const env = cEnv({dry:true}).setup();
  env.setBd([{h:TODAY}, 'Nov 29 from Claude Duet (nightly, verbatim)', '11:41 AM Nikhil: ' + fear]);
  env.say(/whole club/, [pred(fear)]);
  env.go();
  assert.equal(env.rows().find(x => x.Kind === 'prediction').Status, 'dry-run');
  env.setBd([{h:TODAY}, 'Nov 29 from Claude Duet (nightly, verbatim)', '11:41 AM Claude: ' + fear]);
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  assert.equal(entries(env, 29).length, 0);
  assert.equal(env.rows().find(x => x.Kind === 'prediction').Status, 'check');
});

test('same-minute pastes with different speakers cannot be joined as a single source', () => {
  const env = cEnv().setup();
  env.setBd([{h:TODAY}, "paste: 16 lines, 1,652 characters, starts 'Some copied chat' (from Nikhil's World, 11:01 AM)"]);
  const heading = "paste (from Nikhil's World, 11:01 AM)";
  env.newDoc('Brain Dump Pastes Nov 2026', [{ text:TODAY, heading:'HEADING1' }, heading,
    'Nikhil: I just wrote this.', heading, 'Assistant: unrelated wording']);
  env.go();
  assert.equal(prompts(env).length, 0);
  assert.ok(env.rows().some(x => x.Status === 'check'));
});

test('an optional day rechecks previously read chat for predictions only, once, within the model budget', () => {
  const env = cEnv().setup();
  env.setBd([{h: TODAY}, 'task: confidential: excluded private text',
    'work: excluded work text', 'Nov 29 from Claude Duet (nightly, verbatim)', '8:30 AM Nikhil: ' + reply,
    '8:31 AM Claude: excluded assistant words', {h: EARLIER}, "note: excluded other day (from Nikhil's World, 2:00 PM)"]);
  env.go(); // The answer had no match on the ordinary scan.
  seed(env);
  env.say(/lovely tune/, [item({kind:'win', quote:reply}), update(reply, 'existing')]);
  const before = prompts(env).length;
  env.props.CONSOLIDATE_PREDICTION_DAY = '2026_11_29';
  env.props.CONSOLIDATE_DAILY_MAX = String(before);
  env.go();
  assert.equal(prompts(env).length, before);
  assert.ok(!entries(env)[0].outcome);
  env.props.CONSOLIDATE_DAILY_MAX = '100';
  env.go();
  assert.equal(entries(env)[0].outcome, reply);
  const extra = prompts(env).slice(before);
  assert.equal(extra.length, 1);
  assert.match(extra[0], /Return ONLY predictions and outcomes/);
  assert.doesNotMatch(extra[0], /excluded|Open Ledger tasks/);
  assert.equal(env.rows().filter(x => x.Kind === 'win').length, 0);
  env.go();
  assert.equal(prompts(env).length, before + 1);
});

test('a selected older month checks only its requested date in dry-run and checkpoints without writing to the app', () => {
  const env = cEnv({dry: true, props: {CONSOLIDATE_PREDICTION_DAY:'2026_10_02'}}).setup();
  env.newDoc('Brain Dump Oct 2026', [{ text: 'Friday, Oct 2, 2026', heading: 'HEADING1' },
    'wins: ' + fear + " (from Nikhil's World, 5:37 PM)", {text:'Thursday, Oct 1, 2026',heading:'HEADING1'}, 'excluded date']);
  const before = env.firestoreWrites();
  env.say(/whole club/, [pred(fear)]);
  env.go();
  assert.equal(env.firestoreWrites(), before);
  assert.equal(env.rows().filter(x => x.Kind === 'prediction' && x.Status === 'dry-run').length, 1);
  assert.doesNotMatch(sent(env), /excluded date/);
  env.go();
  assert.equal(prompts(env).length, 1);
});

test('the selected date does not repeat a regular scan from the same run', () => {
  const env = cEnv({props: {CONSOLIDATE_PREDICTION_DAY:'2026_11_29'}}).setup();
  env.setBd([{h:TODAY}, 'note: This was added this morning.']);
  env.go();
  env.go();
  assert.equal(prompts(env).length, 1);
});

test('historical scanning stops at eight batches and resumes without sending the completed batches again', () => {
  const env = cEnv({props: {CONSOLIDATE_PREDICTION_DAY:'2026_10_02'}}).setup();
  env.newDoc('Brain Dump Oct 2026', [{ text:'Friday, Oct 2, 2026', heading:'HEADING1' },
    ...Array.from({length:65}, (_,i) => 'note: Checking older paragraph ' + i)]);
  env.go();
  assert.equal(prompts(env).length, 8);
  env.go();
  env.go();
  assert.equal(prompts(env).length, 9);
  assert.equal((sent(env).match(/Checking older paragraph/g) || []).length, 65);
});

test('one marked app win may contain several fears, and a rephrasing of that capture waits for review', () => {
  const env = cEnv().setup();
  const second = 'I am also nervous about the train being late';
  const revised = 'The whole club might hear my demo and that worries me';
  const line = q => "wins: " + q + " (from Nikhil's World, 10:30 AM)";
  env.setBd([{ h:TODAY }, line(fear + '. ' + second)]);
  env.bd.named = [{name:'nw-app:d_song', r:env.bd.children[1]}];
  env.say(/posted a song/, [pred(fear), pred(second, {tags:['travel']})]);
  env.say(/hear my demo/, [pred(revised)]);
  env.go();
  const first = entries(env, 29);
  assert.deepEqual(first.map(e => e.prediction), [fear, second]);
  assert.ok(first.every(e => e.predictionSourceId.includes('d_song') && !e.bd));
  assert.notEqual(first[0].predictionSourceId, first[1].predictionSourceId);
  env.bd.children[1].text = line(revised);
  env.go();
  env.go();
  assert.deepEqual(entries(env, 29), first);
  assert.equal(env.rows().filter(r => r.Quote === revised && r.Status === 'check').length, 1);
  env.bd.children[0].text = EARLIER; // Moved beyond the neighboring dates as well.
  env.go();
  assert.equal(entries(env, 26).length, 0);
  assert.equal(env.rows().filter(r => r.Quote === revised && r.Status === 'check').length, 2);
});

test('a marked app preview cannot be replayed under an unrelated marker with the same text', () => {
  const env = cEnv({dry:true}).setup();
  env.setBd([{h:TODAY}, "wins: " + fear + " (from Nikhil's World, 10:30 AM)"]);
  env.bd.named = [{name:'nw-app:d_old', r:env.bd.children[1]}];
  env.say(/posted a song/, [pred(fear)]);
  env.go();
  env.bd.named[0].name = 'nw-app:d_other';
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  assert.equal(entries(env, 29).length, 0);
  assert.equal(env.rows().find(r => r.Quote === fear).Status, 'check');
});

function markAppBlock(env) {
  const open = env.ctx.DocumentApp.openById;
  env.ctx.DocumentApp.openById = id => {
    const doc = open(id);
    if (id === env.bd.id) doc.getNamedRanges = () => [{
      getName: () => 'nw-app:d_lines',
      getRange: () => ({ getRangeElements: () => doc.getBody().getParagraphs().slice(1).map(p =>
        ({ getElement: () => ({ getParent: () => p }) })) }),
    }];
    return doc;
  };
}

test('a named range covering several text runs uses its final stamp for time and speaker on all lines', () => {
  for (const guest of [false, true]) {
    const env = cEnv().setup();
    env.setBd([{h:TODAY}, "wins: " + fear, "wins: I went home (from Nikhil's World, 10:30 AM" + (guest ? ", words: Taylor" : "") + ")"]);
    markAppBlock(env);
    env.say(/posted a song/, [pred(fear)]);
    env.go();
    if (guest) assert.doesNotMatch(sent(env), /posted a song/);
    else assert.equal(entries(env, 29)[0].time, '10:30');
  }
});

// Older app deliveries can have a receipt in the monthly capture list but no named range in the Doc.
function olderWin({ dry = false, guest = false, otherDoc = false } = {}) {
  const env = cEnv({ dry }).setup();
  const sentParas = ['wins: ' + fear, 'wins: I brought my guitar',
    "wins: I stayed for dinner (from Nikhil's World, 10:42 AM" + (guest ? ', words: Taylor' : '') + ')'];
  env.setBd([{ h: TODAY }, ...sentParas]);
  env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: [{
    id: 'd_old_song', day: '2026-11-29', tag: 'wins:', status: 'sent', sentParas,
    sentDoc: { id: otherDoc ? 'other-doc' : env.bd.id, title: env.bd.name },
  }] });
  env.say(/posted a song/, [pred(fear)]);
  return env;
}

test('a complete unmarked win keeps its capture ID and final stamp through preview, replay and a retry', () => {
  const env = olderWin({ dry: true });
  env.go();
  assert.equal(env.firestoreWrites(), 0);
  assert.equal(env.rows().find(r => r.Quote === fear).Status, 'dry-run');
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  env.go();
  const rows = entries(env, 29);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].consolidator.captureId, 'd_old_song');
  assert.match(rows[0].predictionSourceId, /:d_old_song:/);
  assert.equal(rows[0].time, '10:42');
  assert.equal(rows[0].prediction, fear);
  assert.equal(env.rows().find(r => r.Quote === fear).Status, 'filed');
});

test('changed, incomplete and wrong-Doc groups cannot lend a capture ID or timestamp to an unstamped paragraph', () => {
  for (const variant of ['changed', 'incomplete', 'other-doc']) {
    const env = olderWin({ otherDoc: variant === 'other-doc' });
    if (variant === 'changed') env.bd.children[2].text = 'wins: I brought my ukulele';
    if (variant === 'incomplete') env.bd.children.splice(2, 1);
    env.go();
    const [row] = entries(env, 29);
    assert.ok(row, variant);
    assert.equal(row.consolidator.captureId, undefined, variant);
    assert.doesNotMatch(row.predictionSourceId, /d_old_song/, variant);
    assert.equal(row.time, '12:00', variant);
  }
});

test('an unmarked win whose middle paragraph changed cannot replay its prior prediction plan', () => {
  const env = olderWin({ dry: true });
  env.go();
  env.bd.children[2].text = 'wins: I left early';
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.go();
  assert.equal(entries(env, 29).length, 0);
  assert.equal(env.rows().find(r => r.Quote === fear).Status, 'check');
});

test('the final non-owner stamp covers every paragraph of an exactly matched unmarked capture', () => {
  const env = olderWin({ guest: true });
  env.go();
  assert.doesNotMatch(sent(env), /posted a song|brought my guitar|stayed for dinner/);
  assert.equal(entries(env, 29).length, 0);
});

test('a chat inside a single app capture keeps assistant continuation lines out of his predictions', () => {
  for (const marker of ['named range', 'receipt']) {
    const env = cEnv().setup();
    const sentParas = ['wins: Nikhil: I picked a new tune', 'wins: Claude: Here is a draft',
      'wins: ' + fear, "wins: I sent it last night (from Nikhil's World, 10:42 AM)"];
    if (marker === 'receipt') sentParas.unshift('wins: Nov 29 from Claude Duet (nightly, verbatim)');
    env.setBd([{ h: TODAY }, ...sentParas]);
    if (marker === 'named range') markAppBlock(env);
    else env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: [{
      id: 'd_chat', day: '2026-11-29', tag: 'wins:', status: 'sent', sentParas, sentDoc: { id: env.bd.id },
    }] });
    env.say(/posted a song/, [pred(fear)]);
    env.go();
    assert.match(sent(env), /I picked a new tune/, marker);
    assert.doesNotMatch(sent(env), /Here is a draft|posted a song|sent it last night/, marker);
    assert.equal(entries(env, 29).length, 0, marker);
  }
});

test('a matching receipt from another day cannot remove the guest restriction or lend its ID', () => {
  for (const guest of [true, false]) {
    const env = olderWin({ guest });
    const month = env.fsVal('dump_captures_2026_11');
    month.entries.push({ ...month.entries[0], id: 'd_earlier', day: '2026-11-26' });
    env.fsPut('dump_captures_2026_11', month);
    env.go();
    if (guest) {
      assert.doesNotMatch(sent(env), /posted a song|brought my guitar|stayed for dinner/);
      assert.equal(entries(env, 29).length, 0);
    } else assert.equal(entries(env, 29)[0].consolidator.captureId, 'd_old_song');
  }
});

test('duplicate blocks on one day keep guest and private restrictions on all paragraphs', () => {
  for (const guest of [true, false]) {
    const env = olderWin({ guest });
    const month = env.fsVal('dump_captures_2026_11');
    const paras = month.entries[0].sentParas;
    if (!guest) paras[1] = 'wins: private: I brought my guitar';
    env.fsPut('dump_captures_2026_11', month);
    env.setBd([{ h: TODAY }, ...paras, ...paras]);
    env.go();
    assert.doesNotMatch(sent(env), /posted a song|brought my guitar|stayed for dinner/);
    assert.equal(entries(env, 29).length, 0);
  }
});

test('a short excerpt from an older win is checked against a manual prediction at the same time, including on replay', () => {
  for (const dry of [false, true]) {
    const env = olderWin({ dry });
    const short = 'the whole club could hear it';
    env.model.length = 0;
    env.say(/posted a song/, [pred(short)]);
    if (dry) env.go();
    const saved = { id: 'manual-song', practiceId:'prediction-log', time:'10:42', at:'2026-11-29T19:42:00Z',
      prediction:'I posted a song that scares me', before:0, tags:['music'] };
    env.fsPut('practice_log_2026_11_29', { entries:[saved] });
    env.props.CONSOLIDATE_DRY_RUN = 'false';
    env.go();
    assert.deepEqual(entries(env, 29), [saved]);
    assert.equal(env.rows().find(r => r.Quote === short).Status, 'check');
  }
});

console.log('\n' + passed + ' passed, 0 failed');
