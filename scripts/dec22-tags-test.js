// Dec 22, 2026 build, part 6 (NW Inbox): humor and improvement tags on wins, joys and challenges; fewer rows held for him (an event with no
// date or time, Google Calendar's own mail sent in his name, an automatic notice with nobody to follow up with).
// Run: NODE_PATH=$(npm root -g) node scripts/dec22-tags-test.js
// Every Google service is mocked. Invented entries only.
const assert = require('node:assert/strict');
const { cEnv, item } = require('./consolidate-test');
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', e.message.split('\n').slice(0, 7).join(' | ')); failed++; }
}
const NOW = '2026-12-10T18:00:00Z', JOY = 'practice_joy_2026_12';
const h = (text) => ({ text, heading: 'HEADING1' });
const start = (opts = {}) => cEnv({ now: NOW, ...opts }).setup();
const dump = (env, lines) => { env.newDoc('Brain Dump Dec 2026', [h('Thursday, Dec 10, 2026'), ...lines]); env.go(); env.go(); };
const joys = (env) => (env.fsVal(JOY) || { entries: [] }).entries;
const moment = (kind, quote, tags) => item({ kind, confidence: 0.95, quote, what: quote, moment_tags: tags });

test('a new win or joy carries its humor and improvement tags; anything else the model says is dropped', () => {
  const env = start();
  env.say(/juggled/, [moment('win', 'juggled four socks for a full minute', ['improvement', 'heroic']), moment('joy', 'the dog sneezed at my speech and we howled', ['HUMOR'])]);
  dump(env, ["TEST juggled four socks for a full minute. the dog sneezed at my speech and we howled (from Nikhil's World, 8:10 AM)"]);
  assert.deepEqual(joys(env).map(e => [e.win === true, e.facets]).sort(), [[false, ['joy', 'humor']], [true, ['win', 'improvement']]].sort());
});
test('a joy that is already there gets the humor tag once, and nothing else about it changes', () => {
  const env = start();
  const mine = { id: 'joy_mine', at: '2026-12-10T17:00:00.000Z', time: '08:00', what: 'the dog sneezed at my speech and we howled', who: ['Pat'], u: 4 };
  env.fsPut(JOY, { month: '2026_12', entries: [mine] });
  env.say(/sneezed/, [moment('joy', 'the dog sneezed at my speech and we howled', ['humor'])]);
  dump(env, ['TEST the dog sneezed at my speech and we howled']);
  const got = joys(env);
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].facets, ['joy', 'humor']);
  assert.deepEqual([got[0].what, got[0].who, got[0].time, got[0].at], [mine.what, mine.who, mine.time, mine.at]);
  assert.deepEqual(got[0].edits.map(x => [x.field, x.inboxFacet]), [['facets', 'humor']]);
});
test('labels he chose himself stay as he left them, and nothing is held for him', () => {
  const env = start();
  env.fsPut(JOY, { month: '2026_12', entries: [{ id: 'joy_mine', at: '2026-12-10T17:00:00.000Z', time: '08:00', what: 'the dog sneezed at my speech and we howled', who: [], facets: ['joy'], u: 4,
    edits: [{ at: '2026-12-10T17:30:00.000Z', from: { facets: ['joy', 'humor'], win: null } }] }] });
  env.say(/sneezed/, [moment('joy', 'the dog sneezed at my speech and we howled', ['humor'])]);
  dump(env, ['TEST the dog sneezed at my speech and we howled']);
  assert.deepEqual(joys(env)[0].facets, ['joy']);
  assert.deepEqual(env.rows().filter(r => r.Kind === 'joy').map(r => r.Status), ['ignored']);
});
test('an event with no date and no time is logged as ignored; one with a clock time is still held for a look', () => {
  const env = start({ props: { CONSOLIDATE_CALENDAR: 'true' } });
  env.say(/picnic/, [item({ kind: 'event', confidence: 0.6, quote: 'maybe we do the picnic after the reset', title: 'picnic' }), item({ kind: 'event', confidence: 0.6, quote: 'the choir thing is at 7:30 somewhere', title: 'choir thing' })]);
  dump(env, ['TEST maybe we do the picnic after the reset. the choir thing is at 7:30 somewhere']);
  const rows = env.rows().filter(r => r.Kind === 'event');
  assert.deepEqual(rows.map(r => [/picnic/.test(r.Quote), r.Status]).sort(), [[false, 'check'], [true, 'ignored']]);
  assert.match(rows.find(r => r.Status === 'ignored').Went_To, /no date or time in it/);
});
test('Google Calendar\'s mail in his name is not read as his words; his own mail with a similar subject is', () => {
  const env = cEnv().setup();
  const me = 'me@x.com';
  env.addMail({ id: 'cal1', from: me, subject: 'Updated video conference: Session @ Weekly from 19:00 to 20:00 on Monday, Thursday (GMT+5:30)', body: 'This event has been updated\nSession\nWeekly from 19:00 to 20:00\nView event:\nhttps://calendar.google.com/calendar/event?action=VIEW&eid=abc' });
  env.addMail({ id: 'own1', from: me, subject: 'Invitation: potluck @ my place', body: 'I will bring the big pot to the potluck, promise.' });
  const calls = env.gemCalls.length;
  env.go();
  const cal = env.rows().filter(r => /cal1/.test(r.Source_Link + r.Item_Id));
  assert.deepEqual(cal.map(r => r.Status), ['ignored']);
  assert.match(cal[0].Went_To, /Google Calendar mail/);
  assert(env.gemCalls.length > calls && !env.gemCalls.some(c => /has been updated/.test(JSON.stringify(c.body))), 'his own mail is read, the calendar notice is not');
});
test('an automatic notice with no date is not a follow-up; the same from a person is still held for a look', () => {
  for (const [from, want] of [['Clinic <no-reply@clinic.example>', 'ignored'], ['Sam <sam@friend.example>', 'check']]) {
    const env = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true' } }).setup();
    env.say(/notification for your/, [item({ kind: 'follow_up', confidence: 0.9, quote: 'This is a reminder notification for your visit' })]);
    env.addMail({ id: 'fu1', from, subject: 'Your visit', body: 'Dear Nikhil, This is a reminder notification for your visit. See you soon.' });
    env.go();
    assert.deepEqual(env.rows().filter(r => r.Kind === 'follow_up').map(r => r.Status), [want], from);
  }
});
test('a row he marked "my words" is filed even when the log kept only the start of its source; a private one never is', () => {
  const env = start();
  env.say(/kettle/, [item({ kind: 'win', confidence: 0.3, quote: 'I fixed the kettle on my own', what: 'I fixed the kettle on my own' })]);
  env.say(/lantern/, [item({ kind: 'win', confidence: 0.3, quote: 'I mended the lantern', what: 'I mended the lantern' })]);
  env.newDoc('Brain Dump Dec 2026', [h('Thursday, Dec 10, 2026'), 'TEST I fixed the kettle on my own', 'TEST I mended the lantern']);
  env.go(); env.go();
  const log = env.gs[env.logId()].tabs.Log, col = (n) => log[0].indexOf(n);
  const cut = (re, text) => { const r = log.find(x => re.test(String(x[col('Quote')]))), plan = JSON.parse(r[col('Plan')]); assert.equal(r[col('Status')], 'check'); plan.u.text = text; r[col('Plan')] = JSON.stringify(plan); r[col('Correct_To')] = 'my words'; return r; };
  const kettle = cut(/kettle/, 'TEST the start of a long note'), lantern = cut(/lantern/, 'private: the start of a long note');
  env.go(); env.go();
  assert.deepEqual(joys(env).map(e => e.what), ['I fixed the kettle on my own']);
  assert.equal(kettle[col('Status')], 'corrected');
  assert.notEqual(lantern[col('Status')], 'corrected');
});
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
