// Dec 25, 2026 build (NW Inbox half of "What changed" and the provider update): what is different for him since something, with his theory and what is
// still hard, on one entry; and the private draft for the people who treat him (tools/inbox/Provider.gs): the whole picture, checked against his notes.
// Run: NODE_PATH=$(npm root -g) node scripts/dec25-provider-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries and invented names only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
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
  env.looked = [];
  env.gemReply = (c) => {
    // The second look: which lines pass on something private about someone else.
    if (/^These numbered lines are from a draft update/.test(c.body.systemInstruction.parts[0].text)) {
      const lines = c.body.contents[0].parts[0].text.split('\n'); env.looked.push({ lines, url: c.url, system: c.body.systemInstruction.parts[0].text });
      if (o.lookFails) return { code: 503, body: {} };
      return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ others: lines.filter(l => o.others && o.others.test(l)).map(l => Number(/^\[(\d+)\]/.exec(l)[1])) }) }] } }], usageMetadata: {} } };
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
test('a model that Google does not have falls back to the usual one', () => {
  const env = clinic({ memos: MEMOS, answer: ANSWER, set: { model: 'gemini-none' } }); fill(env);
  const reply = env.gemReply; env.gemReply = (c) => (/gemini-none/.test(c.url) ? { code: 404, body: { error: { message: 'not found' } } } : reply(c));
  env.go();
  assert.equal(env.asked.length, 1); assert.ok(!/gemini-none/.test(env.asked[0].url)); assert.match(env.text(), /How I am now/);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
