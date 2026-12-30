// Dec 26, 2026 build (NW Inbox): only what is his own is filed as his. What somebody else tells about their own life stays in the log; a question to an assistant is no
// struggle and no expectation; how something is right now is no prediction; a long quote with its middle left out counts when every part stands in the text.
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-his-own-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented people and lines only.
const assert = require('node:assert/strict');
const { cEnv, item } = require('./consolidate-test'), { inCtx } = require('./dec24-drive-test');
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
test('a support menu pasted into a chat supplies no personal win or completed task', () => {
  const env = world(), menu = "No thanks, I'm all set", own = 'I fixed my garden gate';
  env.setBd([{h:TODAY}, 'Chat with Claude, the garden shop',
    '9:12 AM Nikhil: here is my chat with the shop',
    'Your question:', 'Can the replacement hinge be delivered?',
    'AI assistant:', 'How would you like to connect?', '', 'Chat with our shop', 'Request a call', menu,
    'Pip joined the chat', 'Pip', 'I delivered six hinges today',
    '9:15 AM Nikhil: ' + own, '9:16 AM Claude: Good.']);
  tell(env, [menu, 'I delivered six hinges today', own].map(quote => item({kind:'win', quote, what:quote})));
  env.go(); env.go();
  assert.deepEqual(joys(env).map(e => e.what), [own], JSON.stringify(env.rows().map(r => [r.Quote, r.Went_To])));
  const read = env.gemCalls.map(c => c.body.contents[0].parts[0].text.split('<<<CONTENT')[1] || '').join('\n');
  assert.ok(!read.includes(menu) && !read.includes('Request a call') && !read.includes('I delivered six hinges'));
});
test('a support label stops copied turns, never a real customer sentence that matches a menu option', () => {
  const env = world(), mine = "No thanks, I'm all set";
  for (const head of ['AI assistant:', '**AI Assistant:**', '**AI assistant**:', '10:45 AM AI assistant: Happy to help.', 'Nikhil: AI assistant:', 'Me: AI assistant: Happy to help.']) {
    const lines = ['Nikhil: I picked up the latch', head, 'Request a call', mine, 'You said: ' + mine, 'I fitted the latch.'];
    assert.equal(env.ctx.nwcChatWords_(lines, {}), ['I picked up the latch', mine, 'I fitted the latch.'].join('\n'), head);
  }
  for (const label of ['AI assistant:', 'Me: AI assistant: Hello', '**AI assistant**:']) {
    assert.equal(env.ctx.nwcWriterText_(label + '\nRequest a callback\n' + mine + '\nMe: It arrived', true), 'It arrived');
  }
  assert.equal(env.ctx.nwcChatWords_(['Nikhil: I used an AI assistant to track my parcel', mine], {}),
    'I used an AI assistant to track my parcel\n' + mine);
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

test('before an open task closes the model looks once more at the step and the words: something about it that is another thing leaves it open and asks him', () => {
  const steps = [['Insurance: the answer about the roof', 'Look in the mailbox for the answer about the roof', 'until March'], ['Paint the shed', 'Paint the shed', '']], run = (say, line, quote, task) => {
    const env = cEnv({ ledger: undefined, props: {} }).setup(), L = env.ledger(), h = L[0], put = (o) => L.push(h.map(c => (o[c] === undefined ? '' : o[c]))), looks = [], before = env.gemReply;
    steps.forEach(([Parent_Task, Step_Action, Waiting_Time]) => put({ Done: false, Bucket: '5. Personal', Parent_Task, Step_Num: 'Step 1', Step_Action, Waiting_Time }));
    env.gemReply = (c) => { if (/about to be marked as finished/.test(JSON.stringify(c.body.systemInstruction || {}))) { env.gemCalls.pop(); looks.push(c.body.contents[0].parts[0].text); return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ finished: say }) }] } }], usageMetadata: {} } }; } return before(c); };
    env.setBd([{ h: TODAY }, / - DONE$/.test(line) ? line.replace(/ - DONE$/, ' ' + st('9:10 AM') + ' - DONE') : line + ' ' + st('9:10 AM')]); tell(env, [item({ kind: 'done', quote, what: task, title: task, said: 'plain', match_tasks: [task], confidence: 0.95 })]); env.go();
    const r = env.ledgerObjs().find(x => x.Parent_Task === task); return { env, looks, done: r.Done === true || r.Done === 'TRUE', row: log(env, new RegExp(quote.slice(0, 20)), 'done') };
  };
  const a = run('no', 'the roofer sent the insurance papers in for me', 'the roofer sent the insurance papers in for me', steps[0][0]); assert.equal(a.done, false); assert.equal(a.looks.length, 1, JSON.stringify(a.row)); assert.match(a.looks[0], /^Task: Insurance: the answer about the roof\nStep: Look in the mailbox.+\(waiting: until March\)\nHis words, .+: "the roofer sent/); assert.match(a.row.Note + a.row.Went_To, /Probably done\? .+a second look/); assert.equal(a.row.Status, 'check');
  const b = run('yes', 'painted the shed, all green now', 'painted the shed', steps[1][0]); assert.equal(b.done, true, JSON.stringify(b.row)); assert.equal(b.looks.length, 1);
  const c = run('no', 'task: Paint the shed - DONE', 'Paint the shed', steps[1][0]); assert.equal(c.done, true, 'a line he marked himself needs no second look'); assert.equal(c.looks.length, 0);
});
test('what was not done, and what he asks somebody else to do, is nothing he finished', () => {
  const env = world(), of = (t) => inCtx(env, 'nwcSaysDone_(' + JSON.stringify(t) + ')');
  ['Two of the crates were not sealed. Would you tell Sam to close them with the tape I bought?', 'the lamps were not finished', "they weren't painted", 'can you check what was delivered', 'I did not post it'].forEach(t => assert.equal(of(t), false, t));
  ['I labelled the boxes', 'it was not hard, I painted it all', 'could not sleep, so I fixed the lamp', 'sent it'].forEach(t => assert.equal(of(t), true, t));
});
test('"- finished", "(completed)" and "- complete" at the end of a line say done too; "finished" in the line does not', () => {
  const env = world(), mark = (t) => !!inCtx(env, 'nwcDoneMark_(' + JSON.stringify(t) + ')');
  ['paint the shed - finished', 'paint the shed (completed)', 'paint the shed – Complete.', 'task: paint the shed [finished]'].forEach(t => assert.equal(mark(t), true, t));
  ['get the shed finished', 'the shed is finished', 'see that it is complete', 'finished', 'task: - finished'].forEach(t => assert.equal(mark(t), false, t));
});
test('a line the script puts into the Brain Dump for him keeps its done mark at the end, whatever it looks like, and is read as done there', () => {
  const env = world(), line = (text, tag) => inCtx(env, 'nwiBdsLine_(' + JSON.stringify({ id: 'd_x', text, tag: tag || 'task:', at: '2026-11-29T18:10:00Z' }) + ')'), stamp = /^task: paint the shed \(from Nikhil's World, \d{1,2}:\d\d [AP]M\)/;
  ['paint the shed - DONE', 'paint the shed done', 'paint the shed (done)', 'paint the shed ✅', 'paint the shed - finished', 'paint the shed, done'].forEach(t => { const p = line(t); assert.match(p, stamp, p); assert.ok(p.endsWith(t.slice('paint the shed'.length).trim()), p); assert.ok(inCtx(env, '!!nwcDoneMark_(' + JSON.stringify(p) + ')'), p); });
  ['get the shed done', 'paint the shed'].forEach(t => { const p = line(t); assert.match(p, /[AP]M\)$/, p); assert.ok(!inCtx(env, '!!nwcDoneMark_(' + JSON.stringify(p) + ')'), p); });
});
test('thanks to an assistant are no win of his, with or without a remark behind them; what he did himself stays one', () => {
  const env = world(), of = (t) => inCtx(env, 'nwcPraise_(' + JSON.stringify(t) + ')');
  ['tysm for the drawing. small steps are the way', 'thank you for waiting!', 'thanks so much for the list'].forEach(t => assert.equal(of(t), true, t));
  ['thanks for the list, I bought all of it', 'it was wonderful. it was great.', 'painted the shed today. it is green', 'thank you, my shed is painted'].forEach(t => assert.equal(of(t), false, t));
});
test('in a chat with an assistant a struggle needs a word that says it was one; a line he typed himself does not', () => {
  const env = world(), hardOnes = ['the glue kept coming off and I am so tired of it', 'ugh the lamp again', 'I have a dilemma with the two lamps'], none = ['this one goes in the green list too', 'not decided so far, as you see'];
  env.setBd([{ h: TODAY }, 'Sunday, Nov 29, 2026, Personal Support chat: the lamp (verbatim)'].concat(hardOnes.concat(none).map((l, i) => '9:' + (10 + i) + ' AM Nikhil: ' + l))); tell(env, hardOnes.concat(none).map(q => hard(q))); env.go(); env.go();
  assert.deepEqual(joys(env).map(e => e.what).sort(), hardOnes.slice().sort(), JSON.stringify(env.rows().map(r => [r.Quote, r.Went_To]))); none.forEach(q => assert.match(log(env, new RegExp(q.slice(0, 16)), 'challenge').Went_To, /^nothing in these words says that it was hard/));
  const e2 = world(); typed(e2, none.slice(0, 1)); tell(e2, [hard(none[0])]); e2.go(); e2.go(); assert.doesNotMatch(log(e2, /green list/).Went_To, /^nothing in these words/);
});
test('in a chat with an assistant a worry needs a word of fear or doubt; "you better never …" is no prediction', () => {
  const env = world(), fears = ['I am afraid the lamp falls on the cat', 'the paint is still wet and it might smear, yikes'], none = ['why does the list take so long today?', 'I will not use my voucher when the entry is free'], worry = (quote) => item({ kind: 'worry', quote, what: quote, confidence: 0.95 });
  env.setBd([{ h: TODAY }, 'Sunday, Nov 29, 2026, Personal Support chat: the lamp (verbatim)'].concat(fears.concat(none).map((l, i) => '9:' + (10 + i) + ' AM Nikhil: ' + l))); tell(env, fears.concat(none).map(worry)); env.go(); env.go();
  none.forEach(q => assert.match(log(env, new RegExp(q.slice(0, 16)), 'worry').Went_To, /^nothing in these words says that he is worried/)); fears.forEach(q => assert.doesNotMatch(log(env, new RegExp(q.slice(0, 16)), 'worry').Went_To, /^nothing in these words/));
  const e2 = world(); typed(e2, ['you better never drop that vase', 'you will never see that vase again, I think']); tell(e2, ['you better never drop that vase', 'you will never see that vase again, I think'].map(q => item({ kind: 'prediction', quote: q, prediction: q, confidence: 0.95 }))); e2.go(); e2.go();
  assert.match(log(e2, /better never drop/, 'prediction').Went_To, /^what one should do/); assert.doesNotMatch(log(e2, /never see that vase/, 'prediction').Went_To, /^what one should do/);
});
test('the files of the script share one space for names: no function and no list is named twice', () => {
  const fs = require('fs'), dir = require('path').join(__dirname, '../tools/inbox/'), seen = {}, twice = [];
  fs.readdirSync(dir).filter(f => /\.gs$/.test(f)).forEach(f => fs.readFileSync(dir + f, 'utf8').split('\n').forEach((l, i) => {
    const fn = /^function (\w+)\s*\(/.exec(l), names = fn ? [fn[1]] : /^(?:var|const|let) /.test(l) ? [...l.matchAll(/(?:^(?:var|const|let) |, )([A-Z][A-Z0-9_]{3,}) = /g)].map(m => m[1]) : [];
    names.forEach(n => { if (seen[n]) twice.push(n + ': ' + seen[n] + ', ' + f + ':' + (i + 1)); seen[n] = f + ':' + (i + 1); });
  }));
  assert.deepEqual(twice, []); assert.ok(Object.keys(seen).length > 1000, String(Object.keys(seen).length));
});
test('what he said to an assistant more than two days ago makes no new task; a line he typed himself does for a week', () => {
  const { taskItem } = require('./consolidate-test'), day = 'Wednesday, Nov 25, 2026', q = 'the lamp has to go to the repair shop', run = (lines) => { const env = world(); env.setBd([{ h: day }, ...lines]); tell(env, [taskItem({ quote: q, title: 'Lamp to the repair shop', domain: 'Home', steps: [{ action: 'Bring the lamp to the repair shop' }] })]); env.go(); return { env, row: log(env, /repair shop/, 'task') }; };
  const a = run(['Wednesday, Nov 25, 2026, Personal Support chat: the lamp (verbatim)', '9:10 AM Nikhil: ' + q, '9:11 AM Claude: Noted.']); assert.match(a.row.Went_To, /^old words, so nothing new/, JSON.stringify(a.row)); assert.ok(!a.env.ledgerObjs().some(r => /repair shop/.test(r.Parent_Task)));
  const b = run([q + ' ' + st('9:10 AM')]); assert.equal(b.row.Status, 'filed', JSON.stringify(b.row)); assert.ok(b.env.ledgerObjs().some(r => /repair shop/.test(r.Parent_Task)));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
