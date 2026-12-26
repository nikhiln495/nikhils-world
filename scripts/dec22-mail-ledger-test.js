// Dec 22, 2026 build, part 3 (NW Inbox side): what the first live runs filed wrongly. New Ledger rows go after the last row of the sheet
// (an empty row in the middle took them before), and get a bucket when the Ledger has no Inbox bucket. Mail he sent from his other
// address (bcc'd here) is his; digests and Google Calendar's own mail never reach the model; a stranger's words about themselves are
// never his prediction. A question he asked an AI in a pasted chat is not a task. A note line taken back leaves the Brain Dump.
// Run: NODE_PATH=$(npm root -g) node scripts/dec22-mail-ledger-test.js
// Every Google service is mocked (scripts/consolidate-test.js and scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item, taskItem } = require('./consolidate-test');
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', e.message.split('\n').slice(0, 6).join(' | ')); failed++; }
}
const DAY = 'Sunday, Nov 29, 2026';
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
const HIS = "['1. 🎯 TODAY SPARK (Max 3)', '1. 💼 WORK', '2. 🔥 THIS WEEK', '3. 🔬 VINE / ASMP PIPELINE', '4. 📚 UAF COURSEWORK', '5. 🌱 PERSONAL / LIFE', '6. ⏳ WAITING ON SOMEONE', '7. 🎉 DONE LOG', '8. 📦 STALE']";
const note = (env, id, body, items) => { env.addMail({ id, from: 'Nikhil <me@x.com>', body }); env.say(new RegExp(body.slice(0, 20)), items); };

test('a new task goes after the last row, not into the empty row in the middle, and the log names its rows', () => {
  const env = cEnv().setup();
  env.ledger().splice(4, 0, env.ledger()[0].map(() => ''));       // an empty row 5, as in his Ledger (row 507)
  const before = env.ledger().map(r => r.slice());
  note(env, 'gu1', 'Note to self: clean the gutters before snow.', [taskItem({ title: 'Clean the gutters', domain: 'Home', quote: 'clean the gutters before snow', steps: [{ action: 'Set up the ladder', minutes: 5 }, { action: 'Clear the leaves', minutes: 20 }] })]);
  env.go();
  const t = env.ledger(), n = before.length;
  assert.deepEqual(t.slice(0, n), before, 'no row above moved, and the empty row is still empty');
  assert.equal(t.length, n + 2, 'two rows were added at the end');
  assert.equal(env.ledgerObjs().slice(-2).map(r => r.Parent_Task + '/' + r.Step_Num).join(), 'Clean the gutters/Step 1,Clean the gutters/Step 2');
  const r = env.rows().find(x => x.Kind === 'task');
  assert.ok(new RegExp('rows ' + (n + 1) + '–' + (n + 2)).test(r.Went_To), 'the log names the rows it wrote: ' + r.Went_To);
});

test('rows that hold only formulas below the data: the new rows go after them and the log still names the right ones', () => {
  const env = cEnv().setup(), t = env.ledger(), auto = t[0].indexOf('Auto_Status');
  const formula = { f: '=IF(A99="","","Open")', v: '' };
  for (let i = 0; i < 3; i++) { const r = t[0].map(() => ''); r[auto] = formula; t.push(r); }
  const n = t.length;
  note(env, 'wi1', 'Note to self: wash the winter jacket.', [taskItem({ title: 'Wash the winter jacket', domain: 'Home', quote: 'wash the winter jacket', steps: [{ action: 'Put the jacket in the machine' }] })]);
  env.go();
  assert.equal(env.ledgerObjs()[env.ledgerObjs().length - 1].Parent_Task, 'Wash the winter jacket');
  assert.ok(new RegExp('rows ' + (n + 1) + '\\b').test(env.rows().find(x => x.Kind === 'task').Went_To), env.rows().find(x => x.Kind === 'task').Went_To);
  // rows that cannot be found again: the log says so instead of naming wrong rows
  const L = inCtx(env, 'nwcReadLedger_()');
  assert.equal(inCtx(env, `nwcAddedRows_(nwcLedger_(), [{ task: 'No such task', step: 'Step 1', action: 'x' }], 2)`), null);
  assert.ok(L.rows.length > 5);
});

test('a new task gets a bucket when the Ledger has no Inbox bucket: by its domain, else work, coursework or personal', () => {
  const env = cEnv().setup();
  const pick = (dom, work, title) => inCtx(env, `(function () { NWC = nwcFresh_(); nwcReadLedger_(); NWC.bucket = { list: ${HIS}, inbox: '', dropped: '8. 📦 STALE', done: '7. 🎉 DONE LOG' };
    var L = NWC.ledger; L.rows = [{ Domain: 'Personal · Pets', Bucket: '5. 🌱 PERSONAL / LIFE', Done: 'FALSE' }, { Domain: 'Garden', Bucket: '2. 🔥 THIS WEEK', Done: 'FALSE' }, { Domain: 'Garden', Bucket: '4. 📚 UAF COURSEWORK', Done: 'FALSE' }];
    return nwcHomeBucket_(L, ${JSON.stringify(dom)}, ${work}, ${JSON.stringify(title)}); })()`);
  assert.equal(pick('Personal · Pets', false, 'Call the vet'), '5. 🌱 PERSONAL / LIFE', 'same domain, its bucket');
  assert.equal(pick('Garden', false, 'Water the beds'), '4. 📚 UAF COURSEWORK', 'never a planning bucket (this week), so the other one');
  assert.equal(pick('', true, 'Renew the survey plan'), '1. 💼 WORK');
  assert.equal(pick('', true, 'Send the VINE teacher list'), '3. 🔬 VINE / ASMP PIPELINE');
  assert.equal(pick('', false, 'Read chapter 4 for GEOG 111'), '4. 📚 UAF COURSEWORK');
  assert.equal(pick('', false, 'Find a dye for the cats'), '5. 🌱 PERSONAL / LIFE');
  // end to end: the row has the bucket, and the log no longer says it was left blank
  const e2 = cEnv().setup(), b = e2.ledger()[0].indexOf('Bucket');
  e2.ledger().slice(1).forEach(r => { if (/inbox/i.test(String(r[b]))) r[b] = '5. 🌱 PERSONAL / LIFE'; });
  note(e2, 'ha1', 'Note to self: hang the hallway mirror.', [taskItem({ title: 'Hang the hallway mirror', domain: '', quote: 'hang the hallway mirror', steps: [{ action: 'Find the drill' }] })]);
  e2.go();
  assert.equal(e2.ledgerObjs().slice(-1)[0].Bucket, '5. 🌱 PERSONAL / LIFE');
  assert.ok(!/left blank/.test(e2.rows().find(x => x.Kind === 'task').Went_To));
});

const OTHER = 'nikhil@work.example';
const passed_ = 'mx.google.com; dkim=pass header.i=@work.example; spf=pass smtp.mailfrom=' + OTHER + '; dmarc=pass (p=QUARANTINE sp=NONE dis=NONE) header.from=work.example';
const renewed = (env, headers) => { env.addMail({ id: 'pp1', from: 'Nikhil <' + OTHER + '>', subject: 'Re: passport', body: 'Renewed. The new passport came in the mail today.', headers }); env.say(/Renewed/, [item({ kind: 'done', confidence: 0.95, quote: 'The new passport came in the mail today', match_tasks: ['Renew passport'] })]); };
test('mail he sent from another address of his finishes his task; without Gmail\'s sender check, or without the setting, it is someone else\'s', () => {
  const env = cEnv({ props: { CONSOLIDATE_OWN_ADDRESSES: 'old@home.example, ' + OTHER } }).setup();
  renewed(env, { 'Authentication-Results': passed_ });
  env.go();
  assert.equal(String(env.ledgerObjs().find(r => r.Parent_Task === 'Renew passport').Done), 'true', 'his own "Renewed" finishes his task');
  assert.ok(env.gemCalls.some(c => /he sent from another address of his/.test(JSON.stringify(c.body))), 'the model is told he sent it');
  for (const [props, headers] of [[{ CONSOLIDATE_OWN_ADDRESSES: OTHER }, { 'Authentication-Results': 'mx.google.com; spf=softfail; dmarc=fail header.from=work.example' }],
    [{ CONSOLIDATE_OWN_ADDRESSES: OTHER }, { 'Authentication-Results': passed_.replace('mx.google.com', 'mx.elsewhere.example') }], [{}, { 'Authentication-Results': passed_ }]]) {
    const e = cEnv({ props }).setup();
    renewed(e, headers); e.go();
    assert.notEqual(String(e.ledgerObjs().find(r => r.Parent_Task === 'Renew passport').Done), 'true', JSON.stringify(props) + ' ' + JSON.stringify(headers));
    assert.equal(e.rows().find(r => r.Kind === 'done').Status, 'check');
  }
});

test('digests and Google Calendar\'s own mail are logged and never reach the model', () => {
  const env = cEnv().setup();
  env.addMail({ id: 'dg1', from: 'Forum <notifications@email.forum.example>', subject: '"anybody there? " and 10 more from the forum', body: 'Daily digest for learner. im getting scared to pick up daughter from school.', headers: { 'Feedback-ID': '1:1:md' } });
  env.addMail({ id: 'dg2', from: 'Post Office <mail@email.post.example>', subject: 'Your Daily Digest for Thu, 11/5 is ready to view', body: 'See what is coming.', headers: { 'X-Feedback-Id': 'x:digest' } });
  env.addMail({ id: 'cl1', from: 'Google Calendar <calendar-notification@google.com>', subject: 'Agenda', body: 'here is your schedule for Thu Nov 5, 2026 06:30 – 07:00 Session with the coach' });
  env.addMail({ id: 'cl2', from: 'Coach <coach@friend.example>', subject: 'Invitation: Session @ Daily from 06:30', body: 'Session with the coach Daily from 06:30 to 07:00', headers: { Sender: 'Google Calendar <calendar-notification@google.com>' } });
  env.addMail({ id: 'gh1', from: 'A Person <notifications@github.com>', subject: '[some/repo] Run failed: Test harness - a branch (abc1234)', body: 'Test harness workflow run. Finished: 2026-11-05 05:43:45 UTC' }); // Dec 26, 2026: a program's own report
  env.addMail({ id: 'gs1', from: 'Apps Script <apps-scripts-notifications@google.com>', subject: 'Summary of failures for Google Apps Script: Some Script', body: 'Your script has recently failed to finish successfully.' });
  env.addMail({ id: 'fr1', from: 'Pat <pat@friend.example>', subject: 'weekly digest', body: 'I wrote up a digest of our walks.' }); // a person: read as usual
  env.go();
  const rows = env.rows();
  assert.deepEqual(rows.filter(r => r.Status === 'ignored' && /^ignored: /.test(r.Went_To)).map(r => r.Went_To.slice(0, 15)).sort(), ['ignored: Google', 'ignored: Google', 'ignored: digest', 'ignored: digest', 'ignored: digest', 'ignored: digest']);
  assert.equal(env.gemCalls.length, 1, 'only the friend\'s mail went to the model');
  assert.equal(env.fsWrites.length, 0);
});

test('automated mail: a note stays in the log, a win that names him is a suggestion, a stranger\'s feeling is not his', () => {
  const env = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true' } }).setup();
  env.setBd([{ h: DAY }, 'a line']);
  env.addMail({ id: 'au1', from: 'Books <no-reply@books.example>', subject: 'Policy', body: 'We are writing to let you know that we have updated our Conditions of Use.' });
  env.addMail({ id: 'au2', from: 'Air <no-reply@air.example>', subject: 'Travel certificate', body: 'We have issued a $150.00 electronic travel certificate to Nikhil N.' });
  env.addMail({ id: 'au3', from: 'Board <alerts@board.example>', subject: 'New reply', body: 'Hi, I am starting a new job next week and am really nervous about it.' });
  env.say(/Conditions of Use/, [item({ kind: 'note', confidence: 0.9, quote: 'we have updated our Conditions of Use', summary: 'Conditions of Use updated' })]);
  env.say(/travel certificate/, [item({ kind: 'win', confidence: 0.95, quote: 'We have issued a $150.00 electronic travel certificate to Nikhil N', what: 'a $150 travel certificate', about: 'me' })]);
  env.say(/new job/, [item({ kind: 'prediction', confidence: 0.9, quote: 'I am starting a new job next week and am really nervous about it', prediction: 'starting a new job next week and am really nervous about it', about: 'uncertain' })]);
  env.go();
  const r = (id) => env.rows().find(x => String(x.Item_Id).startsWith('gmail:' + id + ':'));
  assert.equal(r('au1').Status, 'ignored'); assert.match(r('au1').Went_To, /kept in this log only/);
  assert.ok(!env.bdText().some(x => /Conditions of Use/.test(x)), 'nothing written in the Brain Dump');
  assert.equal(r('au3').Status, 'ignored'); assert.match(r('au3').Went_To, /kept in this log only|Someone else only/);
  assert.match(r('au2').Went_To, /Nikhil's World/, r('au2').Went_To);
});

test('a friend\'s mail about their own fear is not his prediction; one about him is still a suggestion', () => {
  const env = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true' } }).setup();
  env.addMail({ id: 'fr2', body: 'im getting scared my landlord will raise the rent. Perhaps its because im so tired today' });
  env.addMail({ id: 'fr3', body: 'Your talk on Friday will go great, you always pull it off.' });
  env.say(/landlord will raise/, [item({ kind: 'prediction', confidence: 0.85, about: 'other', speaker_role: 'other', quote: 'im getting scared my landlord will raise the rent', prediction: 'my landlord will raise the rent' })]);
  env.say(/Your talk on Friday/, [item({ kind: 'win', confidence: 0.85, about: 'other', quote: 'Your talk on Friday will go great, you always pull it off', what: 'you always pull it off' })]);
  env.go();
  const r = (id) => env.rows().find(x => String(x.Item_Id).startsWith('gmail:' + id + ':'));
  assert.match(r('fr2').Went_To, /Someone else only/, r('fr2').Went_To);
  assert.doesNotMatch(r('fr3').Went_To, /Someone else only/, r('fr3').Went_To);
  assert.ok(!JSON.stringify(env.fsWrites).includes('landlord'), 'nothing about the landlord reached the app');
});

const chat = (lines) => [{ h: DAY }, 'Sunday, Nov 29, 2026, Personal Support chat: the app and the cats (verbatim)'].concat(lines);
test('a question or an order to the AI in a pasted chat is not a task; his own item and a request for another AI still are', () => {
  const env = cEnv().setup();
  env.setBd(chat(['9:00 AM Nikhil: why is the app blocked and how do we unblock it?', '9:01 AM Claude: Only one file is blocked.',
    '9:02 AM Nikhil: find out if we can find a non-pill form of the dye we need to ID which cat is peeing', '9:03 AM Claude: Yes, as drops.',
    '9:04 AM Nikhil: I need to call the vet about the drops. Put it in the Ledger', '9:05 AM Claude: Added.',
    '9:06 AM Nikhil: ask Gemini to compare the two dyes']));
  const q = [['why is the app blocked and how do we unblock it', 'Check why the app is blocked'], ['find out if we can find a non-pill form of the dye we need to ID which cat is peeing', 'Find a non-pill dye'],
    ['I need to call the vet about the drops', 'Call the vet'], ['ask Gemini to compare the two dyes', 'Compare the two dyes']];
  env.say(/[\s\S]/, (user) => q.filter(([quote]) => (user.split('<<<CONTENT')[1] || '').includes(quote)).map(([quote, title]) => taskItem({ quote, title, domain: 'Home', steps: [{ action: title }], ai: title.startsWith('Compare') ? 'Gemini' : null })));
  env.go();
  const rows = env.rows(), by = (re) => rows.find(r => r.Kind === 'task' && re.test(r.Quote));
  assert.match(by(/why is the app/).Went_To, /asked in that chat/); assert.equal(by(/why is the app/).Status, 'ignored');
  assert.match(by(/non-pill/).Went_To, /asked in that chat/);
  assert.equal(by(/call the vet/).Status, 'filed', by(/call the vet/).Went_To);
  assert.equal(by(/ask Gemini/).Status, 'filed', by(/ask Gemini/).Went_To);
  const tasks = env.ledgerObjs().map(r => r.Parent_Task);
  assert.ok(tasks.includes('Call the vet') && tasks.includes('Compare the two dyes') && !tasks.includes('Find a non-pill dye') && !tasks.includes('Check why the app is blocked'));
  // he can still file one of them
  const log = env.gs[env.logId()].tabs.Log, head = log[0], c = head.indexOf('Correct_To');
  log[by(/non-pill/)._row - 1][c] = 'task'; env.go();
  assert.ok(env.ledgerObjs().some(r => r.Parent_Task === 'Find a non-pill dye'), 'Correct_To "task" files it');
});

test('the words that mark a question or an order to an AI', () => {
  const env = cEnv().setup(), asked = (q) => inCtx(env, `nwcAskedThere_(${JSON.stringify(q)})`);
  for (const q of ['why is it blocked and how do we unblock it?', 'so should i just grab it now or wait and see?', 'ok so can you draft the note for me', 'find out if we can find a non-pill form of the dye we need to ID',
    'Claude, look at my calendar and tell me what fits', "you have access to the doc so please read it and lmk", 'what do I need to do for geography?', 'please fix the button. Then check the other tab'])
    assert.equal(asked(q), true, q);
  for (const q of ['I need to call the vet', 'remind me to water the plants', 'put it in the ledger please', 'ask Gemini to look it up', 'what should I say? I still have not sent it', 'call mom tomorrow', 'I am going to fix the shelf'])
    assert.equal(asked(q), false, q);
});

test('his turns in a chat make no guessed calendar rows; a typed line still does', () => {
  const env = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true' } }).setup();
  env.setBd(chat(['9:00 AM Nikhil: yes noon are you sure tho I should leave for my flight on Dec 3 at 6:30 PM?', '9:01 AM Claude: Yes.', '9:02 AM Nikhil: remind me to call the vet tomorrow at 4 PM']).concat(["TEST maybe coffee with Pat tomorrow? (from Nikhil's World, 9:30 AM)"]));
  env.go();
  const rows = env.rows().filter(r => /^(event|reminder)$/.test(r.Kind));
  assert.ok(!rows.some(r => /flight on Dec 3/.test(r.Quote)), 'the question to the AI is not an event');
  assert.ok(rows.some(r => /remind me to call the vet/.test(r.Quote)), 'an explicit "remind me" is still noticed');
  assert.ok(rows.some(r => /coffee with Pat/.test(r.Quote)), 'a typed plan still waits as a suggestion');
});

test('a note taken back leaves the Brain Dump; a line he changed stays', () => {
  for (const edited of [false, true]) {
    const env = cEnv().setup();
    env.setBd([{ h: DAY }, 'an older line of his']);
    env.addMail({ id: 'nt1', subject: 'Trail map', body: 'The new trail map PDF is at the club site.' });
    env.say(/trail map/i, [item({ kind: 'note', quote: 'The new trail map PDF is at the club site', summary: 'Trail map is at the club site' })]);
    env.go();
    const line = env.bdText().find(x => /Trail map is at the club site/.test(x));
    assert.ok(line, 'the note line was written');
    if (edited) env.bd.children.find(c => c.text === line).text = line + ' (looked at it)';
    const log = env.gs[env.logId()].tabs.Log, c = log[0].indexOf('Correct_To');
    log[env.rows().find(r => r.Kind === 'note')._row - 1][c] = 'ignore';
    env.go();
    const r = env.rows().find(x => x.Kind === 'note');
    assert.equal(r.Status, 'corrected');
    if (edited) { assert.match(r.Went_To, /was changed since, so it stays/); assert.ok(env.bdText().some(x => /looked at it/.test(x))); }
    else { assert.match(r.Went_To, /its Brain Dump line was removed/); assert.ok(!env.bdText().some(x => /Trail map is at the club site/.test(x))); }
    assert.ok(env.bdText().includes('an older line of his'), 'his own lines are untouched');
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
