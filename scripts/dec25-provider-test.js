// Dec 25, 2026 build (NW Inbox half of "What changed" and the provider update): what is different for him since something, with his theory and what is
// still hard, on one entry; and the private draft for the people who treat him (tools/inbox/Provider.gs): the whole picture, checked against his notes.
// Run: NODE_PATH=$(npm root -g) node scripts/dec25-provider-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries and invented names only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { if (process.argv[2] && !name.includes(process.argv[2])) return; try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
// The fake day is Sun Nov 29, 2026, 1:30 PM in Anchorage.
const TODAY = 'Sunday, Nov 29, 2026', st = (t) => `(from Nikhil's World, ${t})`, AT = (h) => new Date(Date.parse('2026-11-29T09:00:00Z') + h * 3600000).toISOString();
const tell = (env, items) => { env.model.push({ re: /[\s\S]/, items: (p) => { const t = String(p); return items.filter(it => t.includes(it.quote.split('\n')[0])); } }); };
const joys = (env) => (env.fsVal('practice_joy_2026_11') || { entries: [] }).entries.filter(e => e.id !== 'joy_old');

// ── What changed ──
const world = (o = {}) => { const env = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true', ...(o.props || {}) } }); env.setup(); return env; };
const LINE = "since the harbour walk I feel lighter and I can sit in the cafe without checking the door. my theory is that the walk was the thing in the way. crowds are still a lot";
const CHANGE = { kind: 'win', quote: 'I feel lighter and I can sit in the cafe without checking the door', what: 'I feel lighter and I can sit in the cafe without checking the door', change: 'easier', since: 'the harbour walk', why: 'my theory is that the walk was the thing in the way', still: 'crowds are still a lot' };
test('what changed: one entry with since, his theory and what is still hard; "still hard" makes it both, and it is a challenge too', () => {
  const env = world();
  env.setBd([{ h: TODAY }, `${LINE} ${st('11:00 AM')}`]); tell(env, [item(CHANGE)]);
  env.go();
  const [e, more] = joys(env);
  assert.equal(more, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(e.change)), { dir: 'both', since: CHANGE.since, why: CHANGE.why, still: CHANGE.still });
  assert.ok(e.win === true && e.facets.includes('improvement') && e.facets.includes('challenge'), JSON.stringify(e));
});
test('what changed: a part whose words are not in the source is left out', () => {
  const env = world();
  env.setBd([{ h: TODAY }, `${LINE} ${st('11:00 AM')}`]); tell(env, [item({ ...CHANGE, why: 'the sea air healed me', still: undefined })]);
  env.go();
  assert.deepEqual(JSON.parse(JSON.stringify(joys(env)[0].change)), { dir: 'easier', since: CHANGE.since });
});
test('what changed: parts the model put in its own words are looked up once more, word for word; without that call the entry is still filed', () => {
  const run = (reply) => {
    const env = world(), base = env.gemReply; env.parts = [];
    env.setBd([{ h: TODAY }, `${LINE} ${st('11:00 AM')}`]); tell(env, [item({ ...CHANGE, change: 'both', since: 'walking at the harbour', why: 'the walk removed a block', still: '' })]);
    env.gemReply = (c) => { const sys = c.body.systemInstruction.parts[0].text; if (!/^From one text by Nikhil, copy the words/.test(sys)) return base(c); env.parts.push(c.body.contents[0].parts[0].text); return reply; };
    env.go(); return env;
  };
  const say = (value) => ({ code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }], usageMetadata: {} } });
  const env = run(say({ since: 'the harbour walk', why: 'that the walk was the thing', still: 'crowds are too much' }));
  assert.equal(env.parts.length, 1); assert.ok(env.parts[0].includes(LINE), env.parts[0]);
  assert.deepEqual(JSON.parse(JSON.stringify(joys(env)[0].change)), { dir: 'both', since: 'the harbour walk', why: 'that the walk was the thing' }, 'a piece that is not in the text stays out');
  assert.deepEqual(JSON.parse(JSON.stringify(joys(run({ code: 500, body: {} }))[0].change)), { dir: 'both' });
});
test('what changed: harder is a challenge, never a win by itself; it is added to a win that was there without it', () => {
  const env = world(), words = 'mornings are harder than before the move';
  env.setBd([{ h: TODAY }, `${words} ${st('11:00 AM')}`]); tell(env, [item({ kind: 'challenge', quote: words, what: words, change: 'harder', since: 'the move' })]);
  env.go();
  const [e] = joys(env);
  assert.ok(e.kind === 'challenge' && !e.win && e.change.dir === 'harder' && !e.facets.includes('improvement'), JSON.stringify(e));
  const two = world(), at = AT(8);
  two.fsPut('practice_joy_2026_11', { month: '2026_11', entries: [{ id: 'joy_x', at, happenedAt: at, time: '08:00', what: CHANGE.quote, who: [], win: true, facets: ['win', 'improvement'], source: 'voice', consolidator: { source: 'Voice memo', quote: CHANGE.quote, attribution: 'mine' }, device: 'NW Consolidator' }] });
  two.setBd([{ h: TODAY }, `${LINE} ${st('11:00 AM')}`]); tell(two, [item(CHANGE)]);
  two.go();
  assert.equal(joys(two).length, 1);
  assert.equal(joys(two)[0].change.why, CHANGE.why);
});

// ── The small fixes of the same day ──
test('a line under his own tag is his; the tag is not part of the words; a heading over a list is no win', () => {
  const env = world();
  env.setBd([{ h: TODAY }, `wins: watered the ferns before work ${st('11:00 AM')}`, `wins: here are three good things: ${st('11:01 AM')}`, `wins: those are all wins :) ${st('11:02 AM')}`]);
  tell(env, [item({ kind: 'win', quote: 'wins: watered the ferns before work', what: 'wins: watered the ferns before work', speaker_role: 'to_me' })]);
  env.go();
  assert.deepEqual(joys(env).map(e => e.what), ['watered the ferns before work'], JSON.stringify(env.rows().map(r => [r.Kind, r.Quote, r.Went_To, r.Status])));
  assert.equal(joys(env)[0].consolidator.attribution, 'mine');
  const only = (q) => inCtx(env, `nwcHeadingOnly_(${JSON.stringify(q)})`);
  for (const q of ['here are three good things:', 'those are all wins :)', 'wins: these are my wins', 'today\'s wins:']) assert.equal(only(q), true, q);
  for (const q of ['did a few things', 'got all the things done', 'this was not one of those things I like', 'sold the boat', 'here is the boat I sold']) assert.equal(only(q), false, q);
});
test('"check if I did it right" is nothing finished; "I checked it" is', () => {
  const env = world(), says = (q, name) => inCtx(env, `nwcSaysThis_(${JSON.stringify(q)}, [${JSON.stringify(name)}])`);
  assert.equal(says('include the photos to check if I did it right', 'Include the photos to check if it was done right'), false);
  assert.equal(says('ask Fig whether we sent the parcel', 'Send the parcel'), false);
  assert.equal(says('I checked it and I sent the parcel', 'Send the parcel'), true);
});
test('in a chat with an assistant: what the two of them should build and what it should rely on is no task; a plan with a time is', () => {
  const env = world(), there = env.ctx.nwcAskedThere_;
  for (const q of ['we could also build a page for the lamps. the lanterns need one too, right?', 'rely on the older garden list and the chatgpt notes', 'we could add a button for the ferry', 'include the notes of last week', 'consider the older kite list too'])
    assert.equal(there(q), true, q);
  for (const q of ['we should make soup tonight', 'we need to buy a ladder', 'we should visit Mo on Sunday', 'ask Gemini to look it up', 'have chatgpt check the kite list', 'I should include the photos when I mail it']) assert.equal(there(q), false, q);
});
test('a hope is no prediction, unless he says what he thinks will happen or tags it', () => {
  const env = world(), hope = (text, quote) => inCtx(env, `nwcOnlyHope_({ text: ${JSON.stringify(text)} }, ${JSON.stringify(quote || text)})`);
  for (const t of ['I hope the bread is still warm', "I'm just hoping you are not going to skip the ferry", 'hope it hasn\'t rained on the kite yet. I saved the string']) assert.equal(hope(t), true, t);
  for (const t of ['I hope the bread is warm but it will probably be cold', 'I hope Fig comes. I think she will forget', 'the ferry will be late', "I'm scared she won't come, I hope she does"]) assert.equal(hope(t), false, t);
  assert.equal(hope('predict: I hope the bread is still warm', 'I hope the bread is still warm'), false);
  env.setBd([{ h: TODAY }, 'I hope the bread is still warm', 'the ferry will be late again']);
  tell(env, [item({ kind: 'prediction', quote: 'I hope the bread is still warm', what: 'the bread is still warm' }), item({ kind: 'prediction', quote: 'the ferry will be late again', what: 'the ferry will be late again' })]);
  env.go();
  const rows = env.rows().filter(r => r.Kind === 'prediction');
  assert.ok(rows.some(r => /hope the bread/.test(r.Quote) && r.Status === 'ignored' && /a hope, not a prediction/.test(r.Went_To)) && !rows.some(r => /ferry/.test(r.Quote) && /hope/.test(r.Went_To)), JSON.stringify(rows.map(r => [r.Quote, r.Status, r.Went_To])));
});
test('old words that fit no task ask nothing', () => {
  const env = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true', CONSOLIDATE_FROM: '2026-11-01' } }).setup();
  env.setBd([{ h: 'Tuesday, Nov 10, 2026' }, 'the kite repair people wrote back, they need the pole size']);
  tell(env, [item({ kind: 'task_update', quote: 'the kite repair people wrote back, they need the pole size', summary: 'they need the pole size', match_tasks: ['Repair the kite'] })]);
  env.go(); env.go();
  const row = env.rows().find(r => r.Kind === 'task_update');
  assert.ok(row && row.Status === 'ignored' && /old words/.test(row.Went_To), JSON.stringify(row));
});
test('what a chat saved for him is that entry when the same passage is read in the Brain Dump', () => {
  const env = world(), said = 'i also enjoyed the lantern walk, singing and joking around the whole way';
  env.fsPut('practice_joy_2026_11', { month: '2026_11', entries: [{ id: 'joy_chat', at: AT(1), happenedAt: AT(1), time: '01:00', what: 'the lantern walk', who: [], win: true, facets: ['joy', 'win'], source: 'chat', consolidator: { source: 'Chat', quote: said, attribution: 'mine' }, device: 'a chat' }] });
  env.setBd([{ h: TODAY }, said]); tell(env, [item({ kind: 'joy', quote: 'enjoyed the lantern walk, singing and joking around', what: 'enjoyed the lantern walk' })]);
  env.go();
  assert.equal(joys(env).length, 1, JSON.stringify(joys(env)));
  assert.ok(env.rows().every(r => r.Status !== 'check'), JSON.stringify(env.rows().map(r => [r.Kind, r.Status, r.Went_To])));
});

// ── The provider update ──
const SET = { people: [{ name: 'Dr. Marigold', find: 'marigold', handoff: 'HANDOFF' }, { name: 'Dr. Teal', find: 'teal' }], since: '2026-11-27T04:00:00.000Z' };
function clinic(o = {}) {
  const env = cEnv({ now: o.now, props: { CONSOLIDATE_SUGGESTIONS: 'true', FIREFLIES_FOLDER_ID: 'FF', ...(o.props || {}) } }).setup();
  const set = { ...SET, ...(o.set || {}) }, state = env.gs[env.logId()].tabs.State;
  if (!o.unset) state.push(['provider:set', '', '', 1, JSON.stringify(set)]);
  env.calendar = o.calendar || [{ summary: 'Session with Dr. Marigold', status: 'confirmed', start: { dateTime: '2026-11-30T19:00:00-09:00' }, end: { dateTime: '2026-11-30T20:00:00-09:00' } }];
  env.saved = o.saved || []; env.memos = o.memos || ''; env.asked = []; env.urls = [];
  const base = env.route;
  env.route = (c) => {
    env.urls.push(c.url);
    if (/\/calendar\/v3\/calendars\/primary\/events\?/.test(c.url) && c.method === 'get') return { code: 200, body: { kind: 'calendar#events', items: env.calendar } };
    const f = /\/drive\/v3\/files\?(.*)$/.exec(c.url), q = f && new URLSearchParams(f[1]).get('q');
    if (q && /^'FF' in parents/.test(q)) { const w = /name contains '([^']+)'/.exec(q)[1].toLowerCase(); return { code: 200, body: { files: env.saved.filter(x => x.name.toLowerCase().includes(w)) } }; }
    const x = /\/drive\/v3\/files\/([^/?]+)\/export\?/.exec(c.url);
    if (x) { const s = env.saved.find(y => y.id === x[1]); return { code: 200, body: s ? s.text : env.memos }; }
    return base(c);
  };
  const reply = env.gemReply;
  env.looked = []; env.heard = []; env.providerChecks = [];
  env.gemReply = (c) => {
    // The provider draft always checks comments about the recipients. Its optional check of other people's news
    // shares the call. Now.gs still asks only about other people's news.
    if (/^These numbered lines are from a draft update/.test(c.body.systemInstruction.parts[0].text)) {
      const lines = c.body.contents[0].parts[0].text.split('\n'), schema = c.body.generationConfig.responseSchema;
      const check = { lines, url: c.url, system: c.body.systemInstruction.parts[0].text, schema };
      const ids = re => lines.filter(l => re && re.test(l)).map(l => Number(/^\[(\d+)\]/.exec(l)[1]));
      let value = {};
      if (schema.properties.others) { env.looked.push(check); value.others = ids(o.others); }
      if (schema.properties.providers) {
        env.providerChecks.push(check); value.providers = ids(o.providers);
        if (o.review) value = o.review(value, lines);
      }
      if (o.lookFails) return { code: 503, body: {} };
      return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }], usageMetadata: {} } };
    }
    // What was said in the talk: which of the lines came up in it.
    if (/^The numbered lines are from a draft update/.test(c.body.systemInstruction.parts[0].text)) {
      const text = c.body.contents[0].parts[0].text, lines = text.split('\n\nThe talk:\n')[0].split('\n'); env.heard.push({ lines, talk: text.split('\n\nThe talk:\n')[1] || '' });
      if (o.heardFails) return { code: 500, body: {} };
      return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ told: lines.filter(l => o.told && o.told.test(l)).map(l => Number(/^\[(\d+)\]/.exec(l)[1])) }) }] } }], usageMetadata: {} } };
    }
    if (!/You write a draft update/.test(c.body.systemInstruction.parts[0].text)) return reply(c);
    const user = c.body.contents[0].parts[0].text; env.asked.push({ user, system: c.body.systemInstruction.parts[0].text, url: c.url });
    const note = (re) => { const l = user.split('\n').find(y => /^\[\d+\]/.test(y) && re.test(y)); return l ? Number(/^\[(\d+)\]/.exec(l)[1]) : 9999; };
    return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(Object.assign({ now: [], compare: [], happened: [], easier: [], harder: [], behind: [], body: [], watch: [], agreed: [], well: [], ask: [] }, o.answer ? o.answer(note) : {})) }] } }], usageMetadata: {} } };
  };
  env.set = () => JSON.parse(env.tab('State').find(r => r.Key === 'provider:set')?.Value || env.gs[env.logId()].tabs.State.find(r => r[0] === 'provider:set')[4]);
  env.draft = () => env.docs[env.set().doc];
  env.text = () => env.draft().children.map(c => c.text).join('\n');
  return env;
}
const ENTRIES = {
  practice_joy_2026_11: { month: '2026_11', entries: [
    { id: 'j1', at: '2026-11-28T20:00:00.000Z', time: '11:00', what: 'flew the red kite with Fig and laughed the whole time', who: ['Fig'], win: true },
    { id: 'j2', at: '2026-11-29T18:00:00.000Z', time: '09:00', what: 'I feel lighter in crowds', who: [], win: true, facets: ['win', 'improvement', 'challenge'], change: { dir: 'both', since: 'the kite day', why: 'I think the kite day was in the way', still: 'shops are still too loud', checks: [{ id: 'c1', at: '2026-11-29T19:00:00.000Z', how: 'less', note: 'the bakery was hard' }] } },
    { id: 'j3', at: '2026-11-20T18:00:00.000Z', time: '09:00', what: 'from before the last session', who: [], win: true },
    { id: 'j4', at: '2026-11-29T18:30:00.000Z', time: '09:30', what: 'maybe somebody else said this', who: [], win: true, suggested: true, consolidator: { attribution: 'uncertain' } } ] },
  dump_captures_2026_11: { month: '2026_11', entries: [
    { id: 'd1', at: '2026-11-28T17:00:00.000Z', day: '2026-11-28', tag: 'worry:', text: 'I will never finish the quilt', status: 'sent' },
    { id: 'd2', at: '2026-11-28T17:30:00.000Z', day: '2026-11-28', tag: 'worry:', text: "there is something I can't talk about", status: 'sent' },
    { id: 'd3', at: '2026-11-28T17:40:00.000Z', day: '2026-11-28', tag: 'worry:', text: 'the VINE teacher survey is late', status: 'sent' },
    { id: 'd4', at: '2026-11-28T17:50:00.000Z', day: '2026-11-28', tag: 'private: worry:', text: 'private: a thing for nobody', status: 'sent' } ] },
  practice_log_2026_11_28: { date: '2026-11-28', entries: [
    { id: 'p1', at: '2026-11-28T18:00:00.000Z', time: '09:00', practiceId: 'prediction-log', prediction: 'the kite will tear and everyone will stare', before: 7, after: 1, outcome: 'it flew for an hour', result: "didn't" },
    { id: 'p2', at: '2026-11-28T18:10:00.000Z', time: '09:10', practiceId: 'prediction-log', prediction: 'the bus will leave without me', before: 6 } ] },
};
const MEMOS = ['Sun, Nov 29, 2026', '(voice memo, 8:15 AM, 40 s, automatic draft, speakers as heard)', 'Automatic draft — every decoded audio interval processed', '[Section 1/1 · 00:00:00–00:00:40]', 'Speaker 1: the new tablet gives me a stomach ache and I slept two hours in the afternoon', 'Speaker 2: my own secret is that I am moving away', 'Source audio: https://drive.example/x', '(sorted into Nikhil\'s World: nothing to file)',
  'Fri, Nov 20, 2026', '(voice memo, 8:15 AM, 40 s, automatic draft)', 'Speaker 1: an old memo from before'].join('\n');
const ANSWER = (note) => ({
  now: [{ t: 'Lighter in crowds, and “shops are still too loud”.', notes: [note(/lighter in crowds/)] }],
  compare: [{ what: 'Crowds', before: 'I left early', now: '“I feel lighter in crowds”', notes: [note(/lighter in crowds/)] }],
  happened: [{ t: 'On November 28 I “flew the red kite with Fig”.', notes: [note(/red kite/)] }],
  easier: [{ t: 'Crowds are easier since the kite day.', notes: [note(/lighter in crowds/)] }, { t: 'I said “everything is wonderful now”.', notes: [note(/lighter in crowds/)] }, { t: 'I sleep well.', notes: [] }],
  harder: [{ t: '“shops are still too loud”', notes: [note(/lighter in crowds/)] }],
  behind: [{ t: 'My theory: “I think the kite day was in the way”.', notes: [note(/lighter in crowds/)] }],
  body: [{ t: 'The new tablet gives me a stomach ache. I slept two hours in the afternoon.', notes: [note(/stomach ache/)] }],
  watch: [{ t: 'If the lighter feeling lasts.', look: 'Shops and the bakery, until December 3.', notes: [note(/lighter in crowds/)] }],
  well: [{ t: 'Laughed the whole time with Fig.', notes: [note(/red kite/)] }],
  ask: [{ who: 'Dr. Marigold', t: 'What to do when a shop is too loud.', notes: [note(/lighter in crowds/)] }, { who: 'Dr. Teal', t: 'Is a stomach ache expected with the new tablet?', notes: [note(/stomach ache/)] }],
  way: { t: 'the unfinished quilt', step: 'Put the quilt on the table', worked: 'one person to do it with', notes: [note(/quilt/)] },
});
const fill = (env) => Object.keys(ENTRIES).forEach(k => env.fsPut(k, JSON.parse(JSON.stringify(ENTRIES[k]))));

test('history is background in the first draft and never goes to the writer as something that happened this week', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER, others: /said about my neighbour/, providers: /impossible to reach/ }); fill(env);
  require('./bd-send-test').withDocsApi(env);
  const rows = env.gs[env.logId()].tabs.Log, reply = env.gemReply;
  for (const quote of ['I moved in 2007.', 'My knee healed in 2008.', 'I like to get up early.', 'I said about my neighbour that she had moved.', 'My physio was impossible to reach in 2009.']) {
    const when = /physio/.test(quote) ? '2026-11-25T18:00:00Z' : '2026-11-28T18:00:00Z';
    rows.push(['2026-11-29 11:00:00', 'Recorded talk', '', 'win', quote, 'history, told in a talk: kept for the history page · your words', '', 'ignored', '', '', 'old' + rows.length, JSON.stringify({ u: { when }, it: { quote } })]);
  }
  env.gemReply = c => {
    if (!/^Sort these history/.test(c.body.systemInstruction?.parts[0].text)) return reply(c);
    const items = [6, 4, 7, 5, 4].map((part, i) => ({ n: i + 1, part, same: 0 }));
    return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ items }) }] } }] } };
  };
  env.go();
  assert.doesNotMatch(env.asked[0].user, /I moved in 2007|My knee healed/);
  assert.match(env.text(), /From earlier\nI moved in 2007\.\nHealth\nMy knee healed in 2008\.\nWhat I'm like\nI like to get up early\./);
  assert.match(env.providerChecks[0].lines.join('\n'), /impossible to reach/);
  assert.doesNotMatch(env.text(), /said about my neighbour|impossible to reach/);
  env.props.NWP_ASKED = '1'; env.advance(3600000); env.go();
  assert.match(env.text(), /From earlier[\s\S]*I moved in 2007/);
  assert.doesNotMatch(env.text(), /\nHealth\n|\nWhat I'm like\n/);
});

test('history waits when the provider draft becomes shared, and the first private update still has it', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env);
  require('./bd-send-test').withDocsApi(env);
  const tabs = env.gs[env.logId()].tabs, answer = env.gemReply, draft = env.newDoc('Draft', ['Keep this.']);
  tabs.State.find(r => r[0] === 'provider:set')[4] = JSON.stringify({ ...SET, doc: draft.id });
  const quote = 'My knee healed in 2008.';
  tabs.Log.push(['2026-11-29 11:00:00', 'Recorded talk', '', 'win', quote, 'kept for the history page', '', 'ignored', '', '', 'old', '']);
  let share = true;
  env.gemReply = c => {
    const system = c.body.systemInstruction?.parts[0].text || '';
    if (/^Sort these history/.test(system)) return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [{ n: 1, part: 4, same: 0 }] }) }] } }] } };
    if (share && /^These numbered lines are from a draft update/.test(system)) env.drive.files[draft.id].viewers = [{}];
    return answer(c);
  };
  env.go();
  assert.ok(env.looked[0].lines.some(t => t.includes(quote)));
  assert.equal(env.text(), 'Keep this.'); assert.ok(!env.set().historyFor);
  assert.ok(tabs.Log.some(r => /only you can open the provider draft/.test(r[5])));
  share = false; env.drive.files[draft.id].viewers = [];
  env.drive.folders.folder = { id: 'folder', parent: 'root', shared: true };
  env.drive.files[draft.id].parent = 'folder';
  env.advance(3600000); env.go();
  assert.equal(env.text(), 'Keep this.'); assert.ok(!env.set().historyFor);
  env.drive.folders.folder.shared = false;
  env.advance(3600000); env.go();
  assert.match(env.text(), /Health\nMy knee healed in 2008\./);
  assert.equal(env.set().historyFor.length, 1);
});

test('without its settings row nothing runs and no Doc is made', () => {
  const env = clinic({ unset: true }); fill(env);
  env.go();
  assert.equal(env.asked.length, 0); assert.ok(!Object.values(env.docs).some(d => /Provider update/.test(d.name)));
});
test('the draft has both directions, his words, counts made by the script, and every hard thing the model left out', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env);
  env.go();
  assert.equal(env.asked.length, 1, JSON.stringify(env.log.logs.slice(-3)));
  const t = env.text(), user = env.asked[0].user;
  assert.match(t, /^Session on Mon, Nov 30\nDraft, as of Sun, Nov 29/);
  for (const x of ['How I am now', 'What got easier', 'What is still hard, or got harder', 'What may be behind it', 'Medicine, body and sleep', 'What to wait and watch for', 'Predictions', 'Tasks', 'What went well', 'What I would like from the session', 'For Dr. Teal', 'More that was hard']) assert.ok(t.split('\n').includes(x), x + '\n' + t);
  assert.ok(!/wonderful now|I sleep well/.test(t) && /2 lines were left out because my notes of this time do not say so/.test(t), t);
  assert.match(t, /Checked in this time: 1\. It did not come true\. 1 more has no outcome yet, so it counts neither way\./);
  assert.ok(/the bus will leave without me/.test(t.split('More that was hard')[1]), 'a fear the model did not use is listed');
  // what the model gets
  assert.ok(/red kite/.test(user) && /his theory: “I think the kite day was in the way”/.test(user) && /less now, “the bakery was hard”/.test(user) && /stomach ache/.test(user), user);
  assert.ok(!/before the last session|an old memo|somebody else said/.test(user), 'nothing older, nothing that may be someone else\'s');
  assert.ok(!/can't talk about|VINE|for nobody/.test(user + t), 'nothing he can\'t say, nothing about work, nothing private');
  assert.match(t, /Work is left out \(1 line of my notes\)/);
  assert.ok(env.draft().children.some(c => c.table && c.table[1][0] === 'Crowds'), 'before and now is a table');
});
test('a second look takes out what is somebody else\'s, counts it, and lets through what he said may be in it', () => {
  const answer = (note) => ({ ...ANSWER(note), harder: [{ t: '“shops are still too loud”', notes: [note(/lighter in crowds/)] }, { t: 'I am sour about how Fig was treated at the fair.', notes: [note(/red kite/)] }] });
  const env = clinic({ memos: MEMOS, answer, others: /was treated at the fair|bus will leave/ }); fill(env);
  env.go();
  const t = env.text(), look = env.looked[0];
  assert.equal(env.looked.length, 1); assert.ok(look.lines.length > 10 && look.lines.some(l => /bus will leave/.test(l)), 'the listed hard notes are looked at too');
  assert.ok(!/was treated at the fair|bus will leave/.test(t) && /shops are still too loud/.test(t), t);
  assert.match(t, /2 lines about something private of other people are left out\./);
  // What he said may be in it reaches both texts for the model.
  const may = clinic({ memos: MEMOS, answer: ANSWER, set: { ...SET, may: ['the loud lunch at Fig\'s'] } }); fill(may); may.go();
  assert.ok(/this may be in the update: the loud lunch at Fig's\./.test(may.looked[0].system) && /this may be in the update: the loud lunch at Fig's\./.test(may.asked[0].system));
  assert.ok(!/may be in the update/.test(env.asked[0].system));
  // When that look fails, nothing is written, and the next run tries again.
  const bad = clinic({ memos: MEMOS, answer: ANSWER, lookFails: true }); fill(bad); bad.go();
  assert.ok(!bad.set().doc && !Object.values(bad.docs).some(d => /Provider update/.test(d.name)), 'no Doc without the second look');
});
test('provider review checks every part, including unused hard notes, health tasks and a previous draft, in one call', () => {
  const omitted = /running after the physio|dismissive|unreachable|endless calls|clinic never replies|lost trust|adore the clinic|office is chaotic/;
  const keep = ['I spoke with Dr. Teal on Friday.', 'I agreed with Dr. Marigold to keep a sleep log', 'Dr. Teal suggested a stretch and it helped.', 'My knee still aches.', 'Could Dr. Teal explain the exercise?'];
  const set = { people: [{ ...SET.people[0], role: 'his physio' }, SET.people[1]], may: ['comments about the clinic'] };
  const answer = note => {
    const x = t => ({ t, notes: [note(/sleep log/)] });
    return { now: [x('I find the staff dismissive.'), x(keep[3])], harder: [x('So many endless calls for a slot.')],
      compare: [{ what: 'Booking', before: 'I could call', now: 'They are unreachable.', notes: x('').notes }],
      watch: [{ ...x('Visits'), look: 'I lost trust in the clinic.' }], happened: [x(keep[0])], agreed: [{ ...x(keep[1]), state: 'open' }],
      body: [x(keep[2])], ask: [{ ...x(keep[4]), who: 'Dr. Teal' }], way: { ...x('A slot.'), step: 'Call again.', worked: 'I adore the clinic.' } };
  };
  const env = clinic({ answer, set, providers: omitted, others: /dismissive/ }); fill(env);
  const notes = ['so tired of running after the physio for a slot', 'Dr. Marigold and I agreed on a sleep log', 'I feel sick after taking the tablet Dr. Teal suggested'];
  env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: notes.map((text, i) => ({ id: 'd' + i, at: AT(9 + i), day: '2026-11-29', tag: 'worry:', status: 'sent', text })) });
  const led = env.ledger();
  for (const t of ['Clinic follow-up, the clinic never replies', 'Show Dr. Teal the sleep log']) led.push(led[0].map(k => ({ Parent_Task: t, Step_Action: t, Deadline: '2026-11-30' })[k] || ''));
  const state = env.gs[env.logId()].tabs.State;
  state.push(['provider:last', '', '', 1, JSON.stringify({ period: 'older', cur: { now: ['The office is chaotic.', 'Dr. Teal suggested walking.', 'private: hidden detail'], watch: [['Pain', 'Does walking help?']] } })]);
  env.go();
  const check = env.providerChecks[0], said = check.lines.join('\n'), draft = env.text(), last = state.find(r => r[0] === 'provider:last')[4];
  assert.equal(env.providerChecks.length, 1); assert.equal(check, env.looked[0]);
  assert.match(check.system, /Dr\. Marigold/); assert.match(check.system, /his physio/); assert.match(check.system, /Dr\. Teal/); assert.doesNotMatch(check.system, /HANDOFF/);
  assert.match(check.system, /No exception/); assert.match(check.system, /A name alone/);
  for (const phrase of omitted.source.split('|')) assert.ok(said.includes(phrase), phrase);
  for (const phrase of keep.concat([notes[2], 'Show Dr. Teal the sleep log'])) {
    assert.ok(said.includes(phrase), phrase); assert.ok(draft.includes(phrase), phrase);
  }
  assert.match(last, /Dr\. Teal suggested walking/); assert.match(last, /My knee still aches/);
  assert.doesNotMatch(last + env.asked[0].user + said, /hidden detail/);
  assert.doesNotMatch(draft + last + JSON.stringify(env.draft().children.map(c => c.table)), omitted);
  assert.doesNotMatch(draft, /left out|about providers/); assert.equal(env.ctx.nwiBigJson_('NWP_WAY', null), null);
  const logged = env.rows().find(r => r.Source === 'Provider update');
  assert.match(logged.Went_To, /8 left out \(about providers\)/); assert.doesNotMatch(JSON.stringify(logged), omitted);
});
test('provider review stays on with others allowed, leaves ordinary news alone and never asks about protected words', () => {
  const env = clinic({ answer: ANSWER, set: { in: ['others', 'cant', 'work'], may: ['the clinic'] }, providers: /clinic kept me waiting/ }); fill(env);
  const input = ['The clinic kept me waiting again.', 'I heard about a quarrel at the fair.', "I can't talk about this, Dr. Teal was so rude.", "I can't talk about my day yet.", 'The union membership list.', 'A long wait at Union Station.'];
  env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: input.map((text, i) => ({ id: 'd' + i, at: AT(7 + i), day: '2026-11-29', tag: 'worry:', status: 'sent', text })) });
  env.go();
  assert.equal(env.looked.length, 0); assert.equal(env.providerChecks.length, 1);
  assert.deepEqual(Object.keys(env.providerChecks[0].schema.properties), ['providers']);
  assert.doesNotMatch(env.asked[0].user + env.providerChecks[0].lines.join('\n'), /can't talk about|so rude|membership list/);
  assert.match(env.text(), /Union Station/);
  assert.match(env.text(), /quarrel at the fair/); assert.match(env.text(), /can't talk about my day/);
  assert.doesNotMatch(env.text(), /so rude|clinic kept me waiting|about providers/);
});
test('provider review rejects missing, malformed or out-of-range answers, leaves the last good draft alone and retries', () => {
  let reply = null;
  const env = clinic({ answer: ANSWER, set: { in: ['others'] }, review: v => reply || v }); fill(env); env.go();
  const state = () => env.gs[env.logId()].tabs.State.find(r => r[0] === 'provider:last')[4];
  const was = env.draft().children, last = state(), at = env.set().at;
  env.props.NWP_ASKED = '1';
  for (reply of [{ others: [] }, { providers: null }, { providers: ['1'] }, { providers: [1.2] }, { providers: [0] }, { providers: [1, 9999] }]) {
    env.advance(60000); env.go();
    assert.equal(env.draft().children, was); assert.equal(env.set().at, at); assert.equal(state(), last); assert.equal(env.props.NWP_ASKED, '1');
  }
  reply = null; env.advance(60000); env.go();
  assert.ok(env.set().at > at); assert.match(env.text(), /Lighter in crowds/);
});
test('provider review waits on the normal model budget, then succeeds without another per-line call', () => {
  const env = clinic({ answer: ANSWER, props: { CONSOLIDATE_DAILY_MAX: '1' } }); fill(env);
  assert.throws(() => env.ctx.providerUpdateNow(), /daily model cap/);
  assert.ok(!env.set().doc && !env.gs[env.logId()].tabs.State.some(r => r[0] === 'provider:last'));
  env.props.CONSOLIDATE_DAILY_MAX = '3'; env.ctx.providerUpdateNow();
  assert.equal(env.asked.length, 2); assert.equal(env.providerChecks.length, 1); assert.match(env.text(), /Lighter in crowds/);
});
test('"before" is how it was at the last session: an earlier version of the same time is not given as that, the one for the last session is', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env);
  env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: ENTRIES.dump_captures_2026_11.entries.concat([{ id: 'dx', at: '2026-11-28T18:00:00.000Z', day: '2026-11-28', tag: 'worry:', text: 'the attic will flood tonight', status: 'removed' }]) });
  env.go(); env.props.NWP_ASKED = '1'; env.go();
  assert.equal(env.asked.length, 2);
  assert.ok(env.asked.every(a => /there is none, so "before" comes from the notes of the last session/.test(a.user)), 'nothing of this morning\'s version');
  assert.ok(!/attic will flood/.test(env.asked[0].user), 'a line he took back is not a note');
  assert.ok(/never from a later note/.test(env.asked[0].system) && /A thought of giving up/.test(env.asked[0].system));
  // After the next session, the last version written for it is the "before".
  env.saved.push({ id: 'T9', name: '2026-11-30 — Session with Dr. Marigold', text: 'Dr. Marigold: one quilt square a day' });
  env.fsPut('practice_joy_2026_12', { month: '2026_12', entries: [{ id: 'k1', at: '2026-12-01T20:00:00.000Z', time: '11:00', what: 'felt lighter in crowds at the market', who: [], win: true }] });
  env.advance(2 * 86400000 + 3600000); env.go();
  const last = env.asked[env.asked.length - 1].user;
  assert.ok(env.asked.length > 2 && /The last session was on Nov 30/.test(last) && /"compare":\[\["Crowds"/.test(last) && !/there is none/.test(last), last.slice(0, 900));
});
test('a prediction from before this time that was checked in it counts and is a note; old ones do not', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env);
  env.fsPut('practice_log_2026_11_20', { date: '2026-11-20', entries: [
    { id: 'o1', at: '2026-11-20T18:00:00.000Z', time: '09:00', practiceId: 'prediction-log', prediction: 'the lantern walk will be cancelled', before: 6, outcome: 'it was on, with music', result: "didn't", outcomeAt: '2026-11-28T03:00:00.000Z' },
    { id: 'o2', at: '2026-11-20T19:00:00.000Z', time: '10:00', practiceId: 'prediction-log', prediction: 'the soup will burn', before: 4, outcome: 'it did', result: 'came true', outcomeAt: '2026-11-21T03:00:00.000Z' },
    { id: 'o3', at: '2026-11-20T20:00:00.000Z', time: '11:00', practiceId: 'prediction-log', prediction: 'nobody will write back', before: 8 }] });
  env.go();
  const t = env.text(), user = env.asked[0].user;
  assert.match(t, /Checked in this time: 2\. None of them came true\. 1 more has no outcome yet/);
  assert.ok(/the lantern walk will be cancelled/.test(user) && /it was on, with music/.test(user) && !/the soup will burn|nobody will write back/.test(user), user);
});
test('the handoff\'s part for the last session is read as how it was then: medicine, history, what was open; a part with words about hurting himself is not', () => {
  const answer = (note) => ({ ...ANSWER(note),
    harder: [{ t: 'I could not write one letter.', notes: [note(/could not write one letter/)] }, { t: '“shops are still too loud”', notes: [note(/lighter in crowds/)] }],
    body: [{ t: 'Fernol 5 mg since November 26. I have no note about taking it on November 28.', notes: [note(/Fernol 5 mg/)] }, { t: 'The new tablet gives me a stomach ache.', notes: [note(/stomach ache/)] }] });
  const env = clinic({ memos: MEMOS, answer }); fill(env);
  env.docs.HANDOFF = { id: 'HANDOFF', name: 'Rolling', children: [] }; const h = env.docs.HANDOFF;
  const line = (text, heading, more) => h.children.push({ text, heading: heading || 'NORMAL', attrs: {}, doc: h, ...more });
  line('Update', 'HEADING1'); line('Rolling, newest first');
  line('Session on Mon, Nov 30', 'HEADING1'); line('a draft for the next session, put there early');
  line('Session on November 26, 2026', 'HEADING1'); line('typed on the bus');
  line('Dr. Teal', 'HEADING2'); line('Fernol 5 mg in the morning, for five days', '', { list: 'x' }); line('Hay fever as a child, every spring.', '', { list: 'x' });
  line('Open things', 'HEADING3'); line('I could not write one letter.'); line('For next time. The window seat, the “what’s the point” days, and the ferry fear.');
  line('Not covered: “what’s the point” days. Those are on the back of the map.');
  line('The evening', 'HEADING2'); line('A grey lamp day.'); line('I want to die', '', { list: 'x' });
  line('Then and now', 'HEADING2'); line('', '', { table: [['', 'Then', 'Now'], ['Lanterns', 'I lit them all', 'I leave them dark']] });
  line('Session on November 12, 2026', 'HEADING1'); line('an older session');
  env.go();
  const user = env.asked[0].user, t = env.text(), was = user.split('\n').filter(l => / · the update for the last session · /.test(l)).join('\n');
  assert.ok(/ · Dr\. Teal · Fernol 5 mg in the morning, for five days \/ Hay fever as a child/.test(was) && /Lanterns \| I lit them all \| I leave them dark/.test(was) && /opening · typed on the bus/.test(was), was || user.slice(0, 1500));
  assert.ok(/For next time\. The window seat, and the ferry fear\./.test(was) && !/the point|back of the map/.test(user), was);
  assert.ok(!/grey lamp|want to die|put there early|an older session/.test(user), 'the whole part with such words, the draft for the next session and older sessions stay out');
  assert.match(t, /In our last session, on Thu, Nov 26, I said something that touched on not wanting to live/);
  // A line about now needs a note of this time; a line about a medicine may come from the plan.
  assert.ok(!/could not write one letter/.test(t) && /shops are still too loud/.test(t) && /Fernol 5 mg since November 26\./.test(t), t);
  assert.ok(/are from before/.test(env.asked[0].system) && /much less sleep without being tired/.test(env.asked[0].system));
});
test('a short low note without a tag counts as something hard: listed when the text leaves it out; a broken app and a plain note do not', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env);
  const note = (id, text, at) => ({ id, at: `2026-11-28T${at}:00.000Z`, day: '2026-11-28', tag: '', text, status: 'sent' });
  env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: ENTRIES.dump_captures_2026_11.entries.concat([note('l1', 'after the fair: a crash, all of it heavy', '20:10'), note('l2', 'the kite app crashed again', '20:20'), note('l3', 'a song about lanterns', '20:30')]) });
  env.go();
  const more = env.text().split('More that was hard')[1] || '';
  assert.ok(/11:10 AM, note: “after the fair: a crash, all of it heavy”/.test(more), more);
  assert.ok(!/kite app|song about lanterns/.test(more), more);
});
test('a finished task has its day and no clock time; predictions of the 30 days before are counted apart', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env);
  const led = env.ledger(), row = led[0].map(() => ''), put = (k, v) => { row[led[0].indexOf(k)] = v; };
  put('Done', true); put('Parent_Task', 'Mend the lantern'); put('Step_Action', 'Mend the lantern'); put('Completed_At', '2026-11-28 16:20'); led.push(row);
  const old = (id, result, day) => ({ id, at: `2026-11-${day}T18:00:00.000Z`, time: '09:00', practiceId: 'prediction-log', prediction: 'the fair will be rained off ' + id, before: 5, outcome: 'see', result, outcomeAt: `2026-11-${day}T23:00:00.000Z` });
  env.fsPut('practice_log_2026_11_12', { date: '2026-11-12', entries: [old('a', "didn't", '12'), old('b', "didn't", '13'), old('c', 'partly', '14')] });
  env.go();
  assert.match(env.asked[0].user, /\] Nov 28 · his task list · finished · Mend the lantern/);
  assert.match(env.text(), /Checked in this time: 1\. It did not come true\.[^\n]*\nIn the 30 days before that I checked 4: 3 did not come true, 1 partly did, 0 came true\./); // three here and one in the shared mock
});
test('it is written once a day, again in the hours before a session, and again when he asks', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env);
  env.go(); env.go(); assert.equal(env.asked.length, 1, 'not every hour');
  env.fsPut('brief_answers', { entries: [{ id: 'a1', at: new Date(env.ctx.Date.now()).toISOString(), item: 'provider:2026-11-30', answer: 'again' }] });
  env.go(); assert.equal(env.asked.length, 2, 'he asked');
  assert.match(env.fsVal('brief_answers').entries[0].result, /written again/);
  env.advance(28 * 3600000); env.go(); assert.equal(env.asked.length, 3, 'the session is a few hours away');
  // Written by hand at 1:30 PM: what happened after that is in it from 5 PM on, once.
  const day = clinic({ memos: MEMOS, answer: ANSWER, calendar: [] }); fill(day); day.go(); day.advance(3 * 3600000); day.go(); assert.equal(day.asked.length, 1);
  day.advance(3600000); day.go(); assert.equal(day.asked.length, 2, 'after 5 PM'); day.advance(3600000); day.go(); assert.equal(day.asked.length, 2);
  // The evening's runs had no time for it: the first one after midnight writes it, and the morning's do not write it again.
  const night = clinic({ memos: MEMOS, answer: ANSWER, calendar: [] }); fill(night); night.go(); night.advance(11 * 3600000); night.go(); assert.equal(night.asked.length, 2); night.advance(8 * 3600000); night.go(); assert.equal(night.asked.length, 2);
});
test('a version he changed stays on top until he asks for a new one; then his stays below it', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env); env.run('setupHandoff'); env.go();
  const d = env.draft(); d.children.splice(3, 0, { text: 'My own line, typed by hand', heading: 'NORMAL', attrs: {}, doc: d });
  env.advance(28 * 3600000); env.go(); env.go();
  assert.equal(env.asked.length, 1, 'hours before the session it is not written again by itself');
  assert.ok(env.text().split('\n').slice(0, 5).includes('My own line, typed by hand') && !/Kept: /.test(env.text()));
  assert.match(env.fsVal('brief_today').lines.find(x => /^provider:/.test(x.id)).t, /, with your changes$/);
  env.props.NWP_ASKED = '1'; env.go();
  let t = env.text();
  assert.ok(t.indexOf('Kept: the version you changed') > t.indexOf('Draft, as of') && t.includes('My own line, typed by hand'), t);
  assert.equal(t.split('How I am now').length, 3);
  env.props.NWP_ASKED = '1'; env.go(); t = env.text();
  assert.equal(t.split('How I am now').length, 3, 'only the newest is written again'); assert.ok(t.includes('My own line, typed by hand'));
});
test('a saved transcript starts a new period, and its words are there for what was agreed', () => {
  const env = clinic({ now: '2026-12-01T22:30:00Z', memos: '', answer: (note) => ({ happened: [{ t: 'I flew the green kite.', notes: [note(/green kite/)] }], agreed: [{ t: 'One quilt square a day', state: 'open', notes: [note(/one quilt square/)] }] }),
    saved: [{ id: 'T1', name: 'Fireflies_Transcript_-_2026-11-30_Dr_Marigold_session.md', text: 'Dr. Marigold: let us agree on one quilt square a day' }, { id: 'T0', name: '2026-11-20 — Session with Dr. Marigold', text: 'old' }] });
  env.fsPut('practice_joy_2026_12', { month: '2026_12', entries: [{ id: 'k1', at: '2026-12-01T20:00:00.000Z', time: '11:00', what: 'flew the green kite', who: [], win: true }] });
  fill(env); env.go();
  const user = env.asked[0].user;
  assert.ok(/The last session was on Nov 30, 8:00 PM/.test(user) && /one quilt square a day/.test(user) && /green kite/.test(user) && !/red kite/.test(user), user);
  assert.match(env.text(), /From the last session: One quilt square a day \(not done yet\)\./);
});
test('words about hurting himself: the date and time first, never a word of it', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env);
  inCtx(env, 'NWC = nwcFresh_(); nwpCareAt_(Date.parse("2026-11-28T21:00:00Z")); nwpCareAt_(Date.parse("2026-11-28T21:03:00Z")); nwpCareAt_(Date.parse("2026-10-20T21:00:00Z"))');
  env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: ENTRIES.dump_captures_2026_11.entries.concat([{ id: 'dx', at: '2026-11-28T21:00:00.000Z', day: '2026-11-28', tag: '', text: 'I want to die', status: 'sent' }]) });
  env.go();
  const t = env.text();
  assert.match(t.split('\n').slice(0, 5).join('\n'), /Please start with this\. On Nov 28, 12:00 PM I said something/);
  assert.ok(!/want to die/.test(t + env.asked[0].user + JSON.stringify(env.rows())), 'the words are nowhere');
  assert.ok(!/our last session, on/.test(t), 'nothing about a session without such words');
});
test('such words in the last session: the draft asks to come back to them, also on a better day; the words stay out', () => {
  const env = clinic({ now: '2026-12-01T22:30:00Z', memos: '', answer: ANSWER,
    saved: [{ id: 'T1', name: '2026-11-30 — Session with Dr. Marigold', text: 'Nikhil: there is no strength left in me to keep living\nDr. Marigold: ' + 'the lamp is warm today. '.repeat(40) + 'We agree on one quilt square a day' }] });
  env.fsPut('practice_joy_2026_12', { month: '2026_12', entries: [{ id: 'k1', at: '2026-12-01T20:00:00.000Z', time: '11:00', what: 'I feel lighter in crowds', who: [], win: true }] });
  fill(env); env.go();
  const t = env.text();
  assert.match(t, /Please start with this\. In our last session, on Mon, Nov 30, I said something that touched on not wanting to live\. My words are not copied here\. My notes have nothing about it since\. Please ask me about it, also when I seem better\./);
  assert.ok(!/strength left in me/.test(t + env.asked[0].user) && /one quilt square a day/.test(env.asked[0].user), 'the rest of the session is read');
});
test('only his side of a talk counts for that: what the other one asks or tells there does not', () => {
  const env = world(), his = (t) => inCtx(env, `nwpHisSide_(${JSON.stringify(t)})`), dark = 'some days I want to die'; // invented
  assert.equal(his(`[00:01 - 00:09] Nikhil N.: I baked bread. [00:10 - 00:12] Dr. Marigold: A friend told me ${dark}. [00:13 - 00:15] Nikhil N.: Oh no.`).includes('die'), false, 'many in one line');
  assert.equal(his(`Nikhil: I baked bread\nDr. Marigold: ${dark}\nand that was hard to hear\nNikhil: I see`), 'Nikhil: I baked bread\nNikhil: I see');
  assert.ok(his(`[00:01 - 00:09] Dr. Marigold: How are you? [00:10 - 00:12] Nikhil N.: ${dark}`).includes(dark)); assert.ok(his(`Speaker 1: ${dark}\nSpeaker 2: I hear you`).includes(dark), 'without names all of it counts');
});
test('the brief: the draft two days before a session with its buttons, and the one thing most in the way until he says it is not', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env); env.run('setupHandoff'); env.go(); env.go();
  const b = env.fsVal('brief_today'), up = b.lines.find(x => /^provider:/.test(x.id)), way = b.lines.find(x => /^way:/.test(x.id));
  assert.ok(up && up.t.includes('Dr. Marigold') && up.url.includes(env.set().doc) && JSON.stringify(up.taps) === '["put","again"]', JSON.stringify(b.lines));
  assert.ok(way && way.k === 'Most in the way' && way.t === 'the unfinished quilt' && way.first === 'Put the quilt on the table' && way.helped === 'one person to do it with' && JSON.stringify(way.taps) === '["not"]', JSON.stringify(way));
  env.fsPut('brief_answers', { entries: [{ id: 'a1', at: new Date(env.ctx.Date.now()).toISOString(), item: way.id, answer: 'not' }] });
  env.go();
  assert.ok(!env.fsVal('brief_today').lines.some(x => /^way:/.test(x.id)));
  assert.equal(env.fsVal('brief_answers').entries[0].result, 'left out');
});
function tapProvider(env, id, item, answer, value = '') {
  env.fsPut('brief_answers', { entries: [{ id, at: new Date(env.ctx.Date.now()).toISOString(), item, answer, value }] });
  env.go();
  return env.fsVal('brief_answers').entries[0].result;
}
test('Undo of Not this targets only the named dismissal, across a second tap and a retry', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER, props: { NWP_WAY_NO: '["way:old"]' } });
  fill(env); env.run('setupHandoff'); env.go(); env.go();
  const shown = () => env.fsVal('brief_today').lines.find(x => /^way:/.test(x.id));
  const item = shown().id;
  assert.equal(tapProvider(env, 'hide1', item, 'not'), 'left out');
  assert.equal(shown(), undefined);
  assert.equal(tapProvider(env, 'hide2', item, 'not'), 'left out');
  assert.equal(tapProvider(env, 'stale', item, 'undo', 'hide1'), 'a later change was kept');
  assert.equal(tapProvider(env, 'back2', item, 'undo', 'hide2'), 'undone');
  assert.equal(shown(), undefined);
  assert.equal(tapProvider(env, 'back1', item, 'undo', 'hide1'), 'undone');
  assert.equal(shown().id, item);
  assert.equal(tapProvider(env, 'retry', item, 'undo', 'hide1'), 'undone');
  assert.deepEqual(JSON.parse(env.props.NWP_WAY_NO), ['way:old']);
});
test('a visit to somebody else comes first: a line for each, the handoff button only on the one it belongs to, and the draft keeps the name of the main session', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env); env.calendar.unshift({ id: 'e2', status: 'confirmed', summary: 'Dr. Teal, check-in', start: { dateTime: '2026-11-29T19:00:00-09:00' }, end: { dateTime: '2026-11-29T19:30:00-09:00' } });
  env.run('setupHandoff'); env.go(); env.go();
  const up = env.fsVal('brief_today').lines.filter(x => /^provider:/.test(x.id)), v = Number(env.set().at).toString(36);
  assert.equal(JSON.stringify(up.map(x => [x.id, x.t.replace(/, written.*/, ''), x.taps.join()])), JSON.stringify([[`provider:2026-11-29:${v}:1`, 'your update for Dr. Teal', 'again'], [`provider:2026-11-30:${v}`, 'your update for Dr. Marigold', 'put,again']]));
  assert.match(env.text(), /^Session on Mon, Nov 30\n/); assert.match(env.asked[0].user, /The next one is with Dr\. Teal/);
});
test('"Put it in the handoff" copies the newest version on top of the last session, once, on his tap only', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER }); fill(env);
  env.docs.HANDOFF = { id: 'HANDOFF', name: 'Rolling', children: [] }; const h = env.docs.HANDOFF;
  h.children = [['Update', 'HEADING1'], ['Rolling, newest first', 'NORMAL'], ['Session on November 26, 2026', 'HEADING1'], ['what was there', 'NORMAL']].map(([text, heading]) => ({ text, heading, attrs: {}, doc: h }));
  env.go(); env.go();
  assert.equal(h.children.length, 4, 'nothing without his tap');
  const now = () => 'provider:2026-11-30:' + Number(env.set().at).toString(36);
  const tap = (id, item) => { env.fsPut('brief_answers', { entries: [{ id, at: new Date(env.ctx.Date.now()).toISOString(), item: item || now(), answer: 'put' }] }); env.go(); return env.fsVal('brief_answers').entries[0].result; };
  // A line that was about an older version, one that says no version, and one for somebody else copy nothing.
  const old = now(); env.props.NWP_ASKED = '1'; env.advance(60000); env.go(); assert.notEqual(now(), old);
  assert.match(tap('a0', old), /^not copied: it was written again after that line/); assert.match(tap('a00', 'provider:2026-11-30'), /^not copied/); assert.match(tap('a01', now() + ':1'), /^not copied: that line was not about a session with Dr\. Marigold/);
  assert.equal(h.children.length, 4);
  assert.match(tap('a1'), /^in the handoff, on top/);
  const T = h.children.map(c => c.text);
  assert.ok(T[2] === 'Session on Mon, Nov 30' && T.indexOf('Session on November 26, 2026') > 20 && T[T.length - 1] === 'what was there' && h.children.some(c => c.table), T.join('\n'));
  assert.match(tap('a2'), /already in the handoff/);
  assert.equal(h.children.filter(c => c.text === 'Session on Mon, Nov 30').length, 1);
});
function copiedUpdate() {
  const env = clinic({ memos: MEMOS, answer: ANSWER });
  require('./bd-send-test').withDocsApi(env);
  fill(env);
  const d = env.docs.HANDOFF = { id: 'HANDOFF', name: 'Rolling', children: [] };
  env.drive.files.HANDOFF = { id: d.id, name: d.name };
  const row = (text, heading = 'NORMAL') => ({ text, heading, attrs: {}, doc: d });
  d.children = [row('Keep this'), row('Session on November 26, 2026', 'HEADING1'), row('Original session')];
  env.go();
  const item = 'provider:2026-11-30:' + Number(env.set().at).toString(36);
  assert.match(tapProvider(env, 'copy1', item, 'put'), /^in the handoff/);
  assert.ok(d.children.some(x => x.table));
  return { env, d, row, item, undo: () => tapProvider(env, 'back', item, 'undo', 'copy1') };
}
function rewrite(o = {}) {
  const env = clinic({ memos: MEMOS, answer: ANSWER, ...o });
  require('./bd-send-test').withDocsApi(env);
  fill(env); env.go();
  const initial = env.set(), item = 'provider:2026-11-30:' + Number(initial.at).toString(36);
  env.advance(60000);
  return { env, initial, item, again: () => tapProvider(env, 'write', item, 'again'),
    undo: () => tapProvider(env, 'takeback', item, 'undo', 'write') };
}
test('Undo of Write it again cancels a pending provider check, or restores the earlier draft after a successful retry', () => {
  for (const cancel of [true,false]) {
    let failed = false;
    const { env, again, undo, initial } = rewrite({review: v => failed ? {others:[]} : v});
    const d = env.draft(), way = env.props.NWP_WAY;
    d.children[2].text += ' typed by hand';
    const text = env.text(), table = JSON.stringify(d.children.find(x=>x.table).table);
    failed = true;
    assert.equal(again(), 'asked for it to be written again');
    assert.equal(env.text(), text); assert.ok(env.props.NWP_ASKED);
    if (!cancel) {
      failed = false; env.advance(60000); env.ctx.providerUpdateNow(); // this manual retry still belongs to the original tap
      assert.equal(env.providerChecks.length, 3);
      assert.match(env.text(), /Kept: the version you changed/); assert.ok(env.set().at > initial.at);
      assert.equal(again(), 'asked for it to be written again');
      assert.equal(env.asked.length, 3, 'an unacknowledged tap cannot trigger another rewrite');
    }
    assert.equal(undo(), 'undone');
    assert.ok(!env.props.NWP_ASKED); assert.equal(env.set().at, initial.at);
    assert.equal(env.text(), text); assert.equal(env.props.NWP_WAY, way);
    assert.equal(JSON.stringify(d.children.find(x=>x.table).table), table);
    assert.equal(undo(), 'undone'); failed = false; env.go();
    assert.equal(env.text(), text); assert.equal(env.asked.length, cancel ? 2 : 3);
    assert.equal(env.docsCalls.filter(x=>x.write && x.id === d.id).length, cancel ? 0 : 1);
  }
});
test('Write it again preserves review exclusions on retry and will not bring back an unreviewed cache', () => {
  const phrase = 'Their reception never answers my calls.';
  const { env, again, undo } = rewrite({ providers: /never answers/, answer: note => ({...ANSWER(note), harder:[{ t:phrase, notes:[note(/quilt/)] }]}) });
  const row = env.gs[env.logId()].tabs.State.find(r=>r[0]==='provider:last');
  row[4] = JSON.stringify({period:'old',cur:{now:[phrase]}});
  env.props.NWP_WAY = JSON.stringify({t:phrase});
  const open = env.ctx.DocumentApp.openById, draft = env.set().doc;
  env.ctx.DocumentApp.openById = id => { if (id === draft) throw new Error('temporary read failure'); return open(id); };
  assert.equal(again(), 'asked for it to be written again'); assert.ok(env.props.NWP_ASKED);
  assert.equal(env.set().doc, draft);
  env.ctx.DocumentApp.openById = open; env.advance(60000); env.go();
  assert.ok(!env.props.NWP_ASKED); assert.equal(env.set().doc, draft);
  assert.equal(env.providerChecks.length, 3);
  assert.doesNotMatch(env.text()+row[4], /never answers/);
  assert.equal(undo(), 'undone');
  assert.doesNotMatch(env.text()+row[4]+env.props.NWP_WAY, /never answers/);
});
test('a reviewed draft survives an interrupted State write with one rewrite and one review', () => {
  const { env, again, undo, initial } = rewrite();
  const original = env.text(), save = env.ctx.nwcStateText_;
  let interrupted = false;
  env.ctx.nwcStateText_ = (key, value) => {
    if (key === 'provider:last' && !interrupted) { interrupted = true; throw new Error('try later'); }
    return save(key, value);
  };
  assert.equal(again(), 'asked for it to be written again');
  assert.ok(interrupted && env.props.NWP_ASKED); assert.equal(env.set().at, initial.at);
  const completed = env.text();
  assert.match(completed, /Kept: the version before this one/);
  env.advance(60000); env.go();
  assert.equal(env.text(), completed); assert.ok(!env.props.NWP_ASKED);
  assert.equal(env.asked.length, 2); assert.equal(env.providerChecks.length, 2);
  assert.ok(env.set().at > initial.at);
  assert.equal(undo(), 'undone'); assert.equal(env.text(), original);
});
test('Undo of a rewrite preserves new edits to either version, future drafts and the version already put in the handoff', () => {
  for (const change of ['draft', 'previous', 'new', 'copied']) {
    const { env, again, undo } = rewrite();
    assert.equal(again(), 'asked for it to be written again');
    if (change === 'draft') env.draft().children[2].text += ' new change';
    if (change === 'previous') env.draft().children.at(-1).text += ' new change';
    if (change === 'new') { env.props.NWP_ASKED = '1'; env.advance(60000); env.go(); }
    if (change === 'copied') {
      const h = env.docs.HANDOFF = {id:'HANDOFF', name:'Rolling', children:[]};
      env.drive.files.HANDOFF = {id:h.id, name:h.name};
      h.children.push({text:'Session on November 20', heading:'HEADING1', attrs:{}, doc:h});
      const id = 'provider:2026-11-30:' + Number(env.set().at).toString(36);
      assert.match(tapProvider(env, 'copy', id, 'put'), /^in the handoff/);
      assert.ok(!h.children.some(x=>/^Kept:/.test(x.text)));
    }
    const text = env.text();
    assert.equal(undo(), 'a later change was kept', change);
    assert.equal(env.text(), text);
  }
});
test('a lost acknowledgement after Docs removes a draft or a handoff copy never causes a second deletion', () => {
  for (const draft of [true,false]) {
    const { env, again, undo, initial } = draft ? rewrite() : copiedUpdate();
    if (draft) again();
    const id = draft ? env.set().doc : 'HANDOFF', post = env.ctx.nwcPost_;
    let lost = false;
    env.ctx.nwcPost_ = (url, obj) => {
      const result = post(url, obj);
      if (!lost && url.includes('documents/' + id + ':batchUpdate')) { lost = true; throw new Error('no acknowledgement'); }
      return result;
    };
    assert.equal(undo(), undefined); assert.ok(lost);
    assert.equal(undo(), 'undone'); assert.equal(undo(), 'undone');
    assert.equal(env.docsCalls.filter(x=>x.write && x.id === id).length, 1);
    if (draft) assert.equal(env.set().at, initial.at);
    else assert.equal(env.set().put, 0);
  }
});
test('Undo of handoff copy removes exactly its blocks, keeps surrounding edits and lets him put it back', () => {
  const { env, d, row, item, undo } = copiedUpdate();
  const length = d.children.length;
  assert.match(tapProvider(env, 'copy1', item, 'put'), /^in the handoff, on top/);
  assert.equal(d.children.length, length, 'a retry still offers Undo without making a second copy');
  d.children.unshift(row('Added above'));
  d.children.push(row('Added below'));
  assert.equal(tapProvider(env, 'wrong', item, 'undo', 'unrelated'), 'no matching change');
  assert.equal(undo(), 'undone');
  assert.deepEqual(d.children.map(x => x.text), ['Added above', 'Keep this', 'Session on November 26, 2026', 'Original session', 'Added below']);
  assert.equal(d.named.length, 0);
  assert.equal(env.set().put, 0);
  assert.equal(env.docsCalls.filter(x => x.write).length, 1);
  assert.equal(tapProvider(env, 'back2', item, 'undo', 'copy1'), 'undone');
  assert.equal(env.docsCalls.filter(x => x.write).length, 1);
  assert.match(tapProvider(env, 'copy2', item, 'put'), /^in the handoff/);
  assert.equal(tapProvider(env, 'retry', item, 'undo', 'copy1'), 'undone');
  assert.ok(d.children.some(x => x.table), 'a retry cannot take back the newer copy');
});
test('Undo of handoff copy preserves later text, table, formatting, markers and racing edits', () => {
  for (const mutate of [
    d => { d.children[2].text += ' क्या हुआ?'; },
    d => { d.children.find(x => x.table).table[0][0] += ' extra'; },
    d => { d.children[2].attrs.BOLD = true; },
    d => { d.named.pop(); },
  ]) {
    const { env, d, undo } = copiedUpdate();
    mutate(d);
    const size = d.children.length;
    assert.equal(undo(), 'a later change was kept');
    assert.equal(d.children.length, size);
    assert.equal(env.docsCalls.some(c => c.write), false);
    assert.equal(env.set().put, env.set().at);
  }
  const { env, d, undo } = copiedUpdate();
  env.beforeWrite = doc => { doc.children[2].text = 'Edited during Undo'; doc.rev++; };
  assert.equal(undo(), 'a later change was kept');
  assert.equal(d.children[2].text, 'Edited during Undo');
  assert.equal(env.docsCalls.find(c => c.write).body.writeControl.requiredRevisionId, 'rev1');
  assert.equal(env.set().put, env.set().at);
});
test('Undo of handoff copy refuses an older tap when a later version is on top', () => {
  const { env, d, item, undo } = copiedUpdate();
  env.props.NWP_ASKED = '1'; env.advance(60000); env.go();
  const current = 'provider:2026-11-30:' + Number(env.set().at).toString(36);
  assert.notEqual(current, item);
  assert.equal(tapProvider(env, 'copy1', item, 'put'), 'in the handoff, on top', 'lost acknowledgement while the next draft was written');
  assert.match(tapProvider(env, 'copy2', current, 'put'), /^in the handoff/);
  const size = d.children.length;
  assert.equal(undo(), 'a later change was kept');
  assert.equal(d.children.length, size);
  assert.equal(tapProvider(env, 'second', current, 'undo', 'copy2'), 'undone');
  assert.equal(env.set().putBy, 'copy1');
  assert.ok(d.children.some(x => x.table));
});
test('a model that Google does not have falls back to the usual one', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER, set: { model: 'gemini-none' } }); fill(env);
  const reply = env.gemReply; env.gemReply = (c) => (/gemini-none/.test(c.url) ? { code: 404, body: { error: { message: 'not found' } } } : reply(c));
  env.go();
  assert.equal(env.asked.length, 1); assert.ok(!/gemini-none/.test(env.asked[0].url)); assert.match(env.text(), /How I am now/);
});

// ── What she doesn't know yet comes first (Talks.gs) ──
// A call on Saturday from 5:00 to 5:20 PM, after the session of Thursday. S2 is the first person of the settings.
const CALL_TEXT = ['[00:00:01] S1: I flew the red kite this morning.', '[00:00:09] S2: And the quilt?', '[00:00:12] S1: Still on the table, I have not touched it.', '[00:00:20] S2: Bring one square on Monday.'].join('\n');
const CALLED = { id: 'CALL1', b: '20261129T020000Z_watch_01CALL', g: 'g1', at: Date.parse('2026-11-29T02:00:00Z'), end: Date.parse('2026-11-29T02:20:00Z'), me: 'S1', ps: [{ l: 'S2', n: 'Dr. Marigold', s: 0.95, p: 0 }], how: 'call', st: 'read', k: 1 };
function called(o = {}) {
  const env = clinic({ memos: MEMOS, ...o }), before = env.route, state = env.gs[env.logId()].tabs.State;
  env.talks = (list) => { const r = state.find(x => x[0] === 'talk:log'); if (r) r[4] = JSON.stringify(list); else state.push(['talk:log', '', '', list.length, JSON.stringify(list)]); };
  env.met = (all) => { const r = state.find(x => x[0] === 'talk:met'); if (r) r[4] = JSON.stringify(all); else state.push(['talk:met', '', '', 1, JSON.stringify(all)]); };
  if (o.talk !== null) env.talks(o.talks || [CALLED]);
  env.route = (c) => (/\/files\/CALL\d\?alt=media/.test(c.url) ? { code: 200, bytes: Buffer.from(o.said || CALL_TEXT) } : before(c));
  return env;
}
const parts = (t) => { const out = {}; let k = ''; t.split('\n').forEach(l => { if (/^(?:New since |From before that|How I am now$|What happened$|What got easier$|What is still hard|Tasks$|Medicine, body|What went well$|What I said I can't|Predictions$|More that was hard$|What may be|What to wait)/.test(l)) out[k = l] = []; else if (k) out[k].push(l); }); return out; };
test('after a call the draft begins with what is new since then, then what was not said in it; what was said in it stays in the whole picture', () => {
  const answer = (note) => ({ ...ANSWER(note), happened: [{ t: 'On November 28 I “flew the red kite with Fig”.', notes: [note(/red kite with Fig/), note(/Nikhil: I flew the red kite this morning/)] }], well: [{ t: 'Laughed the whole time with Fig.', notes: [note(/red kite with Fig/)] }],
    body: [], agreed: [{ t: 'One quilt square on Monday', state: 'open', notes: [note(/Bring one square on Monday/)] }] });
  const env = called({ answer }); fill(env); env.go();
  const t = env.text(), P = parts(t), user = env.asked[0].user, first = P['New since we last spoke (Sat, Nov 28, 5:20 PM, on the phone)'];
  assert.match(t, /^Session on Mon, Nov 30\nDraft, as of Sun, Nov 29, 1:30 PM\. Everything since Nov 26, 7:00 PM; what you don't know yet comes first\.\nNew since we last spoke/);
  assert.deepEqual(first, ['Hard: “shops are still too loud”', 'Easier: Crowds are easier since the kite day.', 'Maybe behind it: My theory: “I think the kite day was in the way”.'], t);
  assert.deepEqual(P['From before that, and not said in it'], ['Went well: Laughed the whole time with Fig.'], t);
  assert.deepEqual(P['What happened'], ['On November 28 I “flew the red kite with Fig”.'], 'told in the call'); assert.ok(P['How I am now'].length && !P['What got easier'] && !P['What went well'], t);
  assert.ok(P.Tasks.includes('From our phone call: One quilt square on Monday (not done yet).'), JSON.stringify(P.Tasks));
  // What the model gets: who said what, with the names, and that she knows it.
  assert.match(user, /The last session was on Nov 26, 7:00 PM\. After it: a phone call that ended Nov 28, 5:20 PM\./);
  assert.match(user, /Nov 28, 5:00 PM · told in our phone call · who says it stands before the words · Nikhil: I flew the red kite this morning\. \/ Dr\. Marigold: And the quilt\?/);
  assert.match(env.asked[0].system, /After the last session Dr\. Marigold and he were in touch again: a phone call that ended Nov 28, 5:20 PM\./);
  assert.ok(!/in touch again/.test((() => { const e = clinic({ memos: MEMOS, answer: ANSWER }); fill(e); e.go(); return e.asked[0].system; })()), 'without one nothing is said about it');
});
test('what stands under "not said in it" is held against the talk once more; without that look the heading does not claim it', () => {
  const answer = (note) => ({ ...ANSWER(note), happened: [{ t: 'On November 28 I “flew the red kite with Fig”.', notes: [note(/red kite with Fig/)] }], well: [{ t: 'Laughed the whole time with Fig.', notes: [note(/red kite with Fig/)] }] }); // the note of the call is not named
  const env = called({ answer, told: /red kite/ }); fill(env); env.go(); const P = parts(env.text());
  assert.equal(env.heard.length, 1); assert.deepEqual(env.heard[0].lines, ['[1] On November 28 I “flew the red kite with Fig”.', '[2] Laughed the whole time with Fig.'], 'only those lines'); assert.match(env.heard[0].talk, /Nikhil: I flew the red kite this morning\./);
  assert.deepEqual(P['From before that, and not said in it'], ['Went well: Laughed the whole time with Fig.'], env.text()); assert.deepEqual(P['What happened'], ['On November 28 I “flew the red kite with Fig”.']);
  const no = called({ answer, told: /red kite/, heardFails: true }); fill(no); no.go(); assert.ok(parts(no.text())['From before that'].length === 2 && !/not said in it/.test(no.text()), no.text());
});
test('new is what has nothing from before they spoke in it, a day without a clock time never decides alone; nearly the same line stands once, and nothing hard goes', () => {
  // He wrote about the kite of 11:00 AM again after the call; the soup is only from after it.
  const answer = (note) => ({ ...ANSWER(note), easier: [], behind: [], harder: [{ t: 'The soup was too salty and I cried.', notes: [note(/soup was too salty/)] }, { t: 'The soup was too salty again.', notes: [note(/soup was too salty/)] }],
    well: [{ t: 'I flew the red kite with Fig and we laughed.', notes: [note(/red kite with Fig/), note(/kite again/)] }], happened: [{ t: 'On November 28 I flew the red kite with Fig.', notes: [note(/red kite with Fig/)] }, { t: 'I ate the salty soup.', notes: [note(/soup was too salty/)] }] });
  const env = called({ answer }); fill(env);
  env.fsPut('practice_joy_2026_11', { month: '2026_11', entries: ENTRIES.practice_joy_2026_11.entries.concat([{ id: 'n1', at: '2026-11-29T18:40:00.000Z', time: '09:40', what: 'I keep thinking of that kite again', who: [], win: true }, { id: 'n2', at: '2026-11-29T18:45:00.000Z', time: '09:45', what: 'the soup was too salty and I cried', who: [], kind: 'challenge', facets: ['challenge'] }]) });
  env.go(); const P = parts(env.text());
  assert.deepEqual(P['New since we last spoke (Sat, Nov 28, 5:20 PM, on the phone)'], ['Hard: The soup was too salty and I cried.', 'Hard: The soup was too salty again.', 'Body: The new tablet gives me a stomach ache. I slept two hours in the afternoon.'], env.text());
  assert.deepEqual(P['From before that, and not said in it'], ['Went well: I flew the red kite with Fig and we laughed.'], 'the same kite is not in "happened" again');
  const place = (notes) => inCtx(env, `nwpPlace_(${JSON.stringify(notes)}, { end: ${Date.parse('2026-11-29T02:20:00Z')} })`), t = (iso, more) => ({ at: Date.parse(iso), src: 'app', ...more });
  assert.equal(place([t('2026-11-29T03:00:00Z')]), 'new'); assert.equal(place([t('2026-11-29T03:00:00Z'), t('2026-11-29T01:00:00Z')]), 'untold'); assert.equal(place([t('2026-11-29T03:00:00Z'), t('2026-11-28T21:00:00Z', { src: 'his task list' })]), 'new');
  assert.equal(place([t('2026-11-29T21:00:00Z', { src: 'his task list' })]), 'new'); assert.equal(place([t('2026-11-28T21:00:00Z', { day: true })]), 'untold'); assert.equal(place([t('2026-11-29T01:00:00Z'), t('2026-11-29T02:00:00Z', { told: true })]), 'known'); assert.equal(place([t('2026-11-27T02:00:00Z', { was: true })]), 'untold');
});
test('a call whose voices nobody told apart: what the memo Doc has of it was told too', () => {
  const memos = [MEMOS.split('\nFri, Nov 20')[0], 'Sat, Nov 28, 2026', '(voice memo, 5:00 PM, 20 min 0 s, automatic draft, speakers as heard)', 'Speaker 1: the quilt is still on the table and I have not touched it', 'Speaker 2: bring one square on Monday', '(voice memo, 6:30 PM, 20 s, automatic draft, speakers as heard)', 'Speaker 1: the soup was too salty', 'Fri, Nov 20, 2026'].join('\n');
  const env = called({ memos, talks: [{ ...CALLED, id: '', me: '', st: 'seen' }], answer: (note) => ({ ...ANSWER(note), harder: [{ t: 'The quilt is still on the table.', notes: [note(/the quilt is still on the table/)] }, { t: 'The soup was too salty.', notes: [note(/the soup was too salty/)] }] }) }); fill(env); env.go();
  assert.match(env.asked[0].user, /Nov 28, 5:00 PM · told in our phone call · both speak · S1: the quilt is still on the table and I have not touched it \/ S2: bring one square on Monday/); assert.match(env.asked[0].user, /Nov 28, 6:30 PM · memo · recording · S1: the soup/);
  const P = parts(env.text()); assert.deepEqual(P['What is still hard, or got harder'], ['The quilt is still on the table.']); assert.ok(P['New since we last spoke (Sat, Nov 28, 5:20 PM, on the phone)'].includes('Hard: The soup was too salty.'), env.text());
});
test('messages count as the last time they were in touch too; with nothing new since then the draft says so', () => {
  const env = called({ talk: null, answer: ANSWER }); fill(env); env.met({ marigold: Date.parse('2026-11-29T22:00:00Z') }); env.go();
  const P = parts(env.text());
  assert.deepEqual(P['New since our last messages (Sun, Nov 29, 1:00 PM)'], ['Nothing new in my notes since then.'], env.text());
  assert.ok(P['From before that'].includes('Hard: “shops are still too loud”'), env.text());
  assert.match(env.asked[0].user, /After it: messages, the last one on Nov 29, 1:00 PM\./);
  // Messages from before the session say nothing.
  const old = called({ talk: null, answer: ANSWER }); fill(old); old.met({ marigold: Date.parse('2026-11-26T22:00:00Z'), teal: Date.parse('2026-11-29T22:00:00Z') }); old.go();
  assert.ok(!/New since|From before that/.test(old.text()) && !/After it/.test(old.asked[0].user));
  // Something he sent her and ticked in his Ledger counts, with the time he did it; a recorded call from later says more.
  const add = (env, name, at) => { const led = env.ledger(), head = led[0]; led.push(head.map(k => ({ Done: true, Parent_Task: name, Step_Action: name, Completed_At: at })[k] || '')); };
  const sent = called({ talk: null, answer: ANSWER }); fill(sent); add(sent, 'Text Dr. Marigold the new times', '2026-11-28 08:45'); add(sent, 'Mend the lamp before the session with Dr. Marigold', '2026-11-29 12:45'); add(sent, 'Send Dr. Marigold a card', '2026-11-29'); sent.go();
  assert.match(sent.asked[0].user, /After it: messages, the last one on Nov 28, 8:45 AM\./); assert.match(sent.text(), /New since our last messages \(Sat, Nov 28, 8:45 AM\)/);
  const both = called({ answer: ANSWER }); fill(both); add(both, 'Text Dr. Marigold the new times', '2026-11-28 08:45'); both.go(); assert.match(both.asked[0].user, /After it: a phone call that ended Nov 28, 5:20 PM\./);
  const rang = called({ talk: null, answer: ANSWER }); fill(rang); add(rang, 'Call Dr. Marigold', '2026-11-29 08:45'); rang.go(); assert.match(rang.text(), /New since we last spoke \(Sun, Nov 29, 8:45 AM, on the phone\)/); assert.match(rang.text(), /\nFrom before that\n/);
});
test('with "in": what others told him and his words about work are in it, what he can\'t talk about is copied by the script and never sent; private: stays out', () => {
  const env = called({ talk: null, answer: (note) => ({ ...ANSWER(note), harder: [{ t: 'The survey is late and that weighs on me.', notes: [note(/teacher survey is late/)] }] }), set: { in: ['others', 'work', 'cant'] } }); fill(env);
  const led = env.ledger(), head = led[0], add = (o) => led.push(head.map(k => (k in o ? o[k] : '')));
  add({ Done: true, Domain: 'Work', Parent_Task: 'Write to the Oakfern school', Step_Action: 'Write to the Oakfern school', Completed_At: '2026-11-28 10:00' });
  env.fsPut('notes_2026_11_29', { date: '2026-11-29', notes: [{ id: 'n1', at: AT(9), text: "I still can't talk about it, and I am tired of holding it" },
    { id: 'n2', at: AT(9.5), text: '[quoting "the part you can\'t talk about stays out"] no, put all of it in' }] }); // what he answers to is not his (Dec 26, 2026)
  env.go();
  const t = env.text(), P = parts(t), user = env.asked[0].user;
  assert.equal(env.looked.length, 0, 'no check for other people’s private news'); assert.equal(env.providerChecks.length, 1); assert.match(env.asked[0].system, /as something he was told \("Rae told me that …"\)/); assert.match(env.asked[0].system, /Never a name of a teacher, a student or a school/);
  assert.ok(/the VINE teacher survey is late/.test(user) && P['What is still hard, or got harder'].includes('The survey is late and that weighs on me.'), t);
  assert.deepEqual(P["What I said I can't talk about"].slice(1), ["Nov 28, 8:30 AM: “there is something I can't talk about”", "Nov 29, 9:00 AM: “I still can't talk about it, and I am tired of holding it”"], t);
  assert.ok(!/can't talk about/.test(user), 'the model never gets those words'); assert.ok(!/for nobody/.test(user + t), 'a private: line');
  assert.ok(!/Oakfern/.test(user + t) && P.Tasks.includes('Finished in this time: 1 for work.'), t);
  assert.match(t, /Work is in it in my own words; names of work tasks are only counted/); assert.ok(!/Work is left out/.test(t));
});
test('his typed lines of the Brain Dump, his calendar and what was filed from his mail are notes too', () => {
  const env = called({ talk: null, answer: ANSWER, calendar: [{ summary: 'Session with Dr. Marigold', status: 'confirmed', start: { dateTime: '2026-11-30T19:00:00-09:00' }, end: { dateTime: '2026-11-30T20:00:00-09:00' } },
    { summary: 'Kite fair', status: 'confirmed', start: { dateTime: '2026-11-28T10:00:00-09:00' }, end: { dateTime: '2026-11-28T12:00:00-09:00' } }, { summary: 'Dentist', status: 'confirmed', start: { dateTime: '2026-12-02T10:00:00-09:00' }, end: { dateTime: '2026-12-02T11:00:00-09:00' } },
    { summary: 'VINE teacher call', status: 'confirmed', start: { dateTime: '2026-11-28T13:00:00-09:00' }, end: { dateTime: '2026-11-28T14:00:00-09:00' } }, { summary: 'Cancelled tea', status: 'cancelled', start: { dateTime: '2026-11-28T15:00:00-09:00' }, end: { dateTime: '2026-11-28T16:00:00-09:00' } }] }); fill(env);
  env.setBd([{ h: TODAY }, 'my knees hurt after the stairs again', "joy: the band (from Nikhil's World, 10:00 AM)", 'Kite chat, 9:00 AM (verbatim)', 'Nikhil, 9:05 AM: I keep comparing my kite with everybody else and it wears me out', 'Reply:', 'You could rest for an hour, I think.', { h: 'Friday, Nov 20, 2026' }, 'I typed this long before the last session']);
  const L = env.gs[env.logId()].tabs.Log, head = L[0], row = (o) => L.push(head.map(k => o[k] || ''));
  row({ Time: '2026-11-28 12:00:00', Source: 'WhatsApp', Kind: 'worry', Quote: 'I am afraid the string will snap', Went_To: 'Brain Dump: worry · your words', Status: 'filed', Item_Id: 'w1' });
  row({ Time: '2026-11-28 12:01:00', Source: 'email', Kind: 'event', Quote: 'Your table for two is booked', Went_To: 'Calendar', Status: 'filed', Item_Id: 'w2' });
  row({ Time: '2026-11-28 12:02:00', Source: 'WhatsApp', Kind: 'worry', Quote: 'she is afraid of the dark', Went_To: 'suggested', Status: 'filed', Item_Id: 'w3' });
  // Older mail is read at night: the time in the log says when, the plan (or the id of the mail) when it was written.
  const old = { Kind: 'win', Went_To: 'Wins tab · your words', Status: 'filed', Source: 'email' }, plan = (iso) => JSON.stringify({ it: {}, u: { when: iso } }), gmail = (iso) => 'gmail:' + Math.floor(Date.parse(iso)).toString(16).padStart(11, '0') + 'abcde:win:1';
  row({ ...old, Time: '2026-11-28 23:10:00', Quote: 'the ladder is finally mended', Item_Id: 'm1', Plan: plan('2026-10-02T18:00:00Z') }); row({ ...old, Time: '2026-11-28 23:11:00', Quote: 'the gutter is clean at last', Item_Id: gmail('2026-10-03T18:00:00Z') });
  row({ ...old, Time: '2026-11-28 23:12:00', Quote: 'my poster won a ribbon', Item_Id: 'm3', Plan: plan('2026-11-28T18:00:00Z') });
  row({ Time: '2026-11-28 12:03:00', Source: 'WhatsApp', Kind: 'win', Quote: 'this one was not mine at all', Went_To: 'joy · your words', Status: 'corrected', Correct_To: 'not mine', Item_Id: 'w4' });
  env.go(); const user = env.asked[0].user;
  assert.match(user, /Nov 29, 9:05 AM · typed in the Brain Dump · note · “I keep comparing my kite with everybody else and it wears me out”/); assert.match(user, /typed in the Brain Dump · note · “my knees hurt after the stairs again”/);
  assert.ok(!/You could rest|\(verbatim\)|typed in the Brain Dump[^\n]*the band|long before the last session/.test(user), "an assistant's lines, the title of a chat, what the app put there and older days are not: " + user);
  assert.match(user, /· his calendar · was planned \(that it took place is not sure\) · Kite fair, Sat, Nov 28, 10:00 AM/); assert.match(user, /\] now · his calendar · coming up · Dentist, Wed, Dec 2, 10:00 AM/); assert.ok(!/VINE|Cancelled tea/.test(user));
  assert.match(user, /· WhatsApp · worry · “I am afraid the string will snap”/); assert.match(user, /· his mail · said to him, event · “Your table for two is booked”/); assert.ok(!/afraid of the dark|not mine at all/.test(user), user);
  assert.ok(!/ladder is finally|gutter is clean/.test(user), 'mail of October is not of these days: ' + user); assert.match(user, /Nov 28, 9:00 AM · his mail · win · “my poster won a ribbon”/);
});
test('every page he writes on in the app is in it: homework, what he wants to bring up, his three, Play as something he made; with "in", also entries that may be somebody else\'s, marked so', () => {
  const run = (set) => {
    const env = called({ talk: null, answer: ANSWER, set }); fill(env);
    env.fsPut('practice_homework', { items: [
      { id: 'h1', title: 'One quilt square a day', status: 'open', dismissedUntil: '2027-01-03T00:00:00Z', updates: [{ date: '2026-11-28', by: 'Nikhil', text: 'I did two squares and then I hid the box' }, { date: '2026-11-20', by: 'Nikhil', text: 'an update from long ago' }, { date: '2026-11-28', by: 'Deep Pass', text: 'a line the pass wrote' }] },
      { id: 'h2', title: 'Removed exercise', deletedAt: '2026-11-29T12:00:00Z', updates: [{ date: '2026-11-28', by: 'Nikhil', text: 'Deleted exercise update' }] },
    ] });
    env.fsPut('practice_shobha-queue', { items: [{ item: 'why I hide the box', since: '2026-11-25', status: 'open' }, { item: 'the ferry again', since: '2026-11-25', status: 'covered', coveredOn: '2026-11-26' }] });
    env.fsPut('practice_three_2026_11', { month: '2026_11', entries: [{ id: 't1', at: '2026-11-29T17:00:00.000Z', date: '2026-11-29', kind: 'appreciate', text: 'that I went out in the rain at all' }] });
    env.fsPut('creative-log-v2', [{ id: 'c1', date: '2026-11-28T21:00:00.000Z', prompt: 'A door', notes: 'The captain hated every gull he ever met', type: 'story' }, { id: 'c2', date: '2026-11-10T21:00:00.000Z', prompt: 'A door', notes: 'an older story about a door', type: 'story' }]);
    env.go(); return env.asked[0].user;
  };
  const user = run({});
  assert.match(user, /Nov 28 · app · what he wrote about a homework from Dr\. Shobha · “I did two squares and then I hid the box” \(about: One quilt square a day/); assert.match(user, /\] now · app · something he put on the list to bring up with Dr\. Shobha · “why I hide the box”/);
  assert.match(user, /· app · what he appreciates that he did · “that I went out in the rain at all”/); assert.match(user, /· app · something he wrote in Play \(story[^)]*\) · “The captain hated every gull he ever met” \(about: A door\)/);
  assert.ok(!/long ago|the pass wrote|the ferry again|older story|somebody else said|Deleted exercise update/.test(user), user);
  assert.match(run({ in: ['others'] }), /· app · win, not sure that these are his words · “maybe somebody else said this”/);
});
test('a recording at the time of a session in his calendar is that session: a new period begins, and its words are what was agreed until the saved transcript is there', () => {
  const o = { now: '2026-12-01T20:30:00Z', memos: '', talks: [{ ...CALLED, how: 'call', at: Date.parse('2026-12-01T04:02:00Z'), end: Date.parse('2026-12-01T04:55:00Z') }], said: '[00:00:01] S2: Let us agree on one quilt square a day.\n[00:00:09] S1: One square a day, yes.',
    answer: (note) => ({ happened: [{ t: 'I flew the green kite.', notes: [note(/green kite/)] }], agreed: [{ t: 'One quilt square a day', state: 'open', notes: [note(/one quilt square a day/)] }] }) };
  const env = called(o), kite = { month: '2026_12', entries: [{ id: 'k1', at: '2026-12-01T19:00:00.000Z', time: '10:00', what: 'flew the green kite', who: [], win: true }] };
  env.fsPut('practice_joy_2026_12', kite); fill(env); env.go();
  const user = env.asked[0].user;
  assert.match(user, /The last session was on Nov 30, 7:55 PM\.(?! After it)/); assert.ok(!/red kite/.test(user), 'what was before it is not in this time');
  assert.match(user, /· the last session · both speak · Dr\. Marigold: Let us agree on one quilt square a day\. \/ Nikhil: One square a day, yes\./);
  assert.match(env.text(), /From the last session: One quilt square a day \(not done yet\)\./); assert.ok(!/New since/.test(env.text()));
  // A few minutes, or a talk at another time, is no session.
  const short = called({ ...o, talks: [{ ...o.talks[0], end: Date.parse('2026-12-01T04:12:00Z') }] }); short.fsPut('practice_joy_2026_12', kite); fill(short); short.go();
  assert.match(short.asked[0].user, /The last session was on Nov 26, 7:00 PM\. After it: a phone call that ended Nov 30, 7:12 PM\./);
});
test('a talk after it was written has it written again; with no session in sight the brief has a line for it for a day, with the handoff button', () => {
  const env = called({ talk: null, answer: ANSWER, calendar: [] }); fill(env); env.run('setupHandoff'); env.go(); env.go();
  assert.equal(env.asked.length, 1);
  const line = () => env.fsVal('brief_today').lines.find(x => /^provider:/.test(x.id));
  assert.match(line().t, /^your update for Dr\. Marigold, written Nov 29, \d+:\d\d PM$/); assert.equal(line().taps.join(), 'put,again');
  env.talks([CALLED]); env.go(); env.go(); assert.equal(env.asked.length, 2, 'once for that call'); assert.match(env.text(), /New since we last spoke/); assert.equal(env.set().con, CALLED.end);
  assert.match(line().t, /, 4 new since you last spoke$/); // hard, easier, his theory and the memo
  env.advance(26 * 3600000); env.props.NWP_ASKED = ''; env.asked.length = 0; env.route = ((r) => (c) => (/generateContent/.test(c.url) ? { code: 500, body: {} } : r(c)))(env.route); env.go();
  assert.ok(!line(), 'a day later that line is gone');
});
test('"Put it in the handoff" puts a newer version for the same session above the one that is there, with its time', () => {
  const env = called({ talk: null, answer: ANSWER }); fill(env); env.docs.HANDOFF = { id: 'HANDOFF', name: 'Rolling', children: [] }; const h = env.docs.HANDOFF;
  h.children = [['Update', 'HEADING1'], ['Session on November 26, 2026', 'HEADING1'], ['what was there', 'NORMAL']].map(([text, heading]) => ({ text, heading, attrs: {}, doc: h })); env.go();
  const tap = (id) => { env.fsPut('brief_answers', { entries: [{ id, at: new Date(env.ctx.Date.now()).toISOString(), item: 'provider:2026-11-30:' + Number(env.set().at).toString(36), answer: 'put' }] }); env.go(); return env.fsVal('brief_answers').entries[0].result; };
  assert.equal(tap('a1'), 'in the handoff, on top: "Session on Mon, Nov 30"');
  env.advance(3600000); env.talks([CALLED]); env.go(); assert.equal(env.asked.length, 2);
  assert.match(tap('a2'), /^in the handoff, on top: "Session on Mon, Nov 30, update of Nov 29, \d+:\d\d PM"$/);
  const heads = h.children.filter(c => c.heading === 'HEADING1').map(c => c.text.replace(/, \d+:\d\d PM$/, ''));
  assert.deepEqual(heads, ['Update', 'Session on Mon, Nov 30, update of Nov 29', 'Session on Mon, Nov 30', 'Session on November 26, 2026']); assert.equal(h.children[h.children.length - 1].text, 'what was there');
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
