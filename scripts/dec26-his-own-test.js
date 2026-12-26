// Dec 26, 2026 build (NW Inbox): only what is his own is filed as his. What somebody else tells about their own life stays in the log; a question to an assistant is no
// struggle and no expectation; how something is right now is no prediction; a long quote with its middle left out counts when every part stands in the text.
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-his-own-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented people and lines only.
const assert = require('node:assert/strict');
const { cEnv, item } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { if (process.argv[2] && !name.includes(process.argv[2])) return; try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }

const TODAY = 'Sunday, Nov 29, 2026', st = (t) => "(from Nikhil's World, " + t + ')';
const world = () => cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true' } }).setup();
// The pretend model gives one answer for a call: every item whose quote (or first words) is in the text it got.
const tell = (env, items) => { env.model.push({ re: /[\s\S]/, items: (p) => { const t = String(p).split('<<<CONTENT')[1] || String(p); return items.filter(it => t.includes(it.seen || it.quote)); } }); };
const typed = (env, lines) => env.setBd([{ h: TODAY }, ...lines.map((l, i) => l + ' ' + st('9:' + (10 + i) + ' AM'))]);
const joys = (env) => ((env.fsVal('practice_joy_2026_11') || {}).entries || []).filter(e => !e.deleted && e.consolidator);
const preds = (env) => ((env.fsVal('practice_log_2026_11_29') || {}).entries || []).filter(e => e.practiceId === 'prediction-log' && !e.deleted);
const log = (env, re, kind) => env.rows().find(r => re.test(r.Quote) && (!kind || r.Kind === kind));
const correct = (env, re, to) => { const r = log(env, re), t = env.gs[env.logId()].tabs.Log; t[r._row - 1][t[0].indexOf('Correct_To')] = to; };
const hard = (quote, more) => item({ kind: 'challenge', quote, what: quote, ...more }), pred = (quote, more) => item({ kind: 'prediction', quote, what: quote, prediction: quote, ...more });

test('a question to an assistant, or "no idea where" as an answer, is no struggle; a struggle that is a question is one', () => {
  const env = world(), asks = ['how do i add a second line to the drawing?', 'which question number?', 'no idea where'], real = ["why can't i just start the drawing?", 'ugh what is wrong with this glue?', 'the glue would not hold the roof'];
  typed(env, asks.concat(real)); tell(env, asks.concat(real).map(q => hard(q))); env.go(); env.go();
  assert.deepEqual(joys(env).map(e => e.what).sort(), real.slice().sort(), JSON.stringify(env.rows().map(r => [r.Quote, r.Went_To])));
  assert.match(log(env, /second line/).Went_To, /^a question, not something that was hard/); assert.match(log(env, /no idea where/).Went_To, /^an answer, not something that was hard/);
  correct(env, /second line/, 'challenge'); env.go(); assert.ok(joys(env).some(e => /second line/.test(e.what)), 'he can still file it');
});
test('a prediction says what he thinks will happen: not how it is now, not an open question', () => {
  const env = world();
  const none = ['the path by the mill feels smoother than the one by the pond', 'not sure if the shop closed already', "i'm wondering if i should take the mill or the pond, which one?", "i feel like there's a rhythm in it now, it might be the drums", "i'm nervous, you know how these evenings are"];
  const real = ['i think the glue will not hold the roof', 'they are all looking at my shoes', 'what if it rains on the parade?', "there's no way i find that key again", "i'm afraid i missed the last ferry"];
  typed(env, none.concat(real)); tell(env, none.concat(real).map(q => pred(q))); env.go(); env.go();
  assert.deepEqual(preds(env).map(e => e.prediction).sort(), real.slice().sort(), JSON.stringify(env.rows().map(r => [r.Quote, r.Went_To])));
  assert.match(log(env, /by the mill feels/).Went_To, /^how it is, not what he thinks will happen/); assert.match(log(env, /which one/).Went_To, /^a question, not what he thinks will happen/);
  assert.match(log(env, /these evenings/).Went_To, /^a worry, with no word of what will happen/);
  const e2 = world(); typed(e2, ['predict: the path by the mill feels smoother']); tell(e2, [pred('the path by the mill feels smoother')]); e2.go(); e2.go();
  assert.ok(!/how it is/.test((log(e2, /by the mill/) || {}).Went_To || ''), 'what stands under his own tag is his word');
});
test("what another person tells about their own life is not his; what they say about him still is", () => {
  const env = world(), theirs = 'You know how long I waited at the ferry with my wet shoes, Nikhil.', his = 'You carried the whole boat up the hill by yourself!';
  env.addMail({ id: 'm7', from: 'Pat <pat@friend.example>', subject: 'Sunday', body: theirs + '\n' + his });
  tell(env, [hard(theirs), item({ kind: 'win', quote: his, what: his })]); env.go(); env.go();
  assert.deepEqual(joys(env).map(e => e.what), [his], JSON.stringify(env.rows().map(r => [r.Quote, r.Went_To])));
  assert.equal(log(env, /wet shoes/).Status, 'ignored'); assert.match(log(env, /wet shoes/).Went_To, /^Someone else only/);
});
test('an answer he pasted that tells what "you" did is not his own account', () => {
  const env = world(), said = 'You found the mistake in a plan I drew. You explained why the beam would bend.', own = 'you helped me see it, and I drew the beam again myself';
  typed(env, [said, own]); tell(env, [item({ kind: 'win', quote: said, what: said }), item({ kind: 'win', quote: own, what: own })]); env.go(); env.go();
  assert.deepEqual(joys(env).map(e => e.what), [own]); assert.match(log(env, /found the mistake/).Went_To, /read as someone talking to you/);
});
test('a long quote with its middle left out is filed in his words, and not when a part of it is nowhere', () => {
  const env = world(), line = 'the hall was so loud that I could not think, then the band packed up and somebody swept the floor, and then I lay down for an hour with my shoes on';
  typed(env, [line]);
  tell(env, [hard('the hall was so loud that I could not think... and then I lay down for an hour with my shoes on', { seen: 'the hall was so loud' }), hard('the hall was so loud that I could not think... and then I shouted at the drummer', { seen: 'the hall was so loud' })]);
  env.go(); env.go();
  assert.deepEqual(joys(env).map(e => e.what), ['the hall was so loud that I could not think … and then I lay down for an hour with my shoes on'], JSON.stringify(env.rows().map(r => [r.Quote, r.Status, r.Went_To])));
  const span = (t, q) => env.run('(function () { return nwcSourceSpan_(' + JSON.stringify(t) + ', ' + JSON.stringify(q) + '); })');
  assert.equal(span('one two three four five six seven eight nine ten', 'one two three … nine ten'), '', 'parts of a few words prove nothing');
  assert.equal(span('seven eight nine ten and one two three four', 'one two three four … seven eight nine ten'), '', 'in the order they were said');
});
test('"all of it is done" names nothing that was finished, also when the reader calls it an action', () => {
  const env = world(); typed(env, ['all of it is done now']);
  tell(env, [item({ kind: 'done', quote: 'all of it is done now', what: 'Complete action', title: 'Complete action', said: 'plain', done_by: 'me', confidence: 0.95, match_tasks: [] })]); env.go(); env.go();
  assert.ok(!env.ledgerObjs().some(r => /Complete action/.test(r.Parent_Task))); assert.match(log(env, /all of it/).Went_To, /kept in this log only.*do not say what was finished/);
});

test('in a chat with an assistant: a prompt he wants, a look he wants taken and "finish the form for me" are no tasks and nothing he finished; praise for an answer is no win of his', () => {
  const env = world(), chat = (lines) => [{ h: TODAY }, 'Sunday, Nov 29, 2026, Personal Support chat: the lamp and the shed (verbatim)'].concat(lines.map((l, i) => '9:' + (10 + i) + ' AM Nikhil: ' + l));
  const none = [['draft a prompt for gemini that compares the lamp drawings', 'task'], ['how can we get this going, and make me a prompt for codex about the shed plan?', 'task'], ["codex changed some lines in the shed plan. take another look at them and tell me what you think.", 'task'], ['right. please finish the shed form for me', 'done'], ['your letter to the lamp shop is perfect, thank you. add it to the shed folder', 'win']];
  const his = [['ask Gemini to compare the two lamps', 'task'], ['done, I sent the shed form for you to see', 'done'], ["I finished the shed door, it's perfect", 'win'], ['this lamp works because I soldered the wire myself', 'win']];
  env.setBd(chat(none.concat(his).map(x => x[0]))); tell(env, none.concat(his).map(([quote, kind]) => kind === 'win' ? item({ kind, quote, what: quote }) : kind === 'done' ? item({ kind, quote, title: 'Send the shed form', summary: 'Send the shed form' }) : require('./consolidate-test').taskItem({ quote, title: quote.slice(0, 40), domain: 'Home', steps: [{ action: quote.slice(0, 60) }], ai: /Gemini/.test(quote) ? 'Gemini' : null }))); env.go(); env.go();
  none.forEach(([q, kind]) => assert.match(log(env, new RegExp(q.slice(0, 24).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), kind).Went_To, kind === 'win' ? /^about an answer he got/ : /^asked in that chat/, q));
  his.forEach(([q, kind]) => assert.doesNotMatch(log(env, new RegExp(q.slice(0, 24).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), kind).Went_To, /^about an answer he got|^asked in that chat/, q));
  assert.deepEqual(joys(env).map(e => e.what).sort(), ["I finished the shed door, it's perfect", 'this lamp works because I soldered the wire myself'].sort());
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
