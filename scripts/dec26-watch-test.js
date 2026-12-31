// Dec 26, 2026 build (NW Inbox, Watch.gs): the brief says it when something stopped coming in, and only then.
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-watch-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) {
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 10).join(' | ')); failed++; }
}
const HOUR = 3600000, NOW = Date.parse('2026-11-29T22:30:00Z'); // Sun Nov 29, 1:30 PM in Anchorage
const world = (props) => { const env = cEnv({ props }); quiet(() => { env.setup(); env.run('setupHandoff'); }); env.setBd([{ h: 'Sunday, Nov 29, 2026' }]); return env; };
const go = (env) => quiet(() => env.go());
const lines = (env) => (env.fsVal('brief_today') || { lines: [] }).lines.filter(l => l.k === 'Not coming in');

test('a successful scan that keeps leaving new lines untouched is visible after three hours and clears on progress', () => {
  const env = world();
  env.ctx.nwcRunBrainDump_ = () => {
    env.ctx.NWC.bdWaiting = { current: 2 };
    env.ctx.NWC.bdTimedOut = true;
  };
  go(env); env.advance(2 * HOUR); go(env);
  assert.equal(lines(env).length, 0);
  env.advance(HOUR); go(env);
  assert.match(lines(env)[0].t, /filing new Brain Dump lines.*no filing time left/);
  env.ctx.nwcRunBrainDump_ = () => { env.ctx.NWC.bdWaiting = { current: 0 }; };
  env.advance(HOUR); go(env);
  assert.equal(lines(env).length, 0);
});
test('a source that fails in every run for three hours is named, with why in plain words, and the line goes when it works again', () => {
  const env = world(); env.gmailDown = true; go(env);
  assert.equal(lines(env).length, 0, 'the first time is no news');
  env.advance(2 * HOUR); go(env); assert.equal(lines(env).length, 0);
  env.advance(1.5 * HOUR); go(env);
  const [l] = lines(env);
  assert.equal(l.t, 'your mail, since Sun, Nov 29, 1:30 PM (Google refuses it: the script needs your permission again). Nothing is lost: it is read as soon as it works');
  assert.ok(!/has not been used|project/i.test(JSON.stringify(l)), 'never the text of the error');
  env.gmailDown = false; env.advance(HOUR); go(env); assert.equal(lines(env).length, 0);
});
test('a source that brings something every day and then nothing for 30 hours is named, also when a rule left everything out', () => {
  const env = world(), log = env.gs[env.logId()].tabs.Log, stamp = (h) => new Date(NOW - h * HOUR - 9 * HOUR).toISOString().replace('T', ' ').slice(0, 19); // Alaska time
  const row = (h, source, went) => log.push([stamp(h), source, '', 'note', 'x', went, '', 'ignored', '', '', 'old:' + log.length, '']);
  for (let d = 7; d >= 2; d--) { row(d * 24, 'Drive', 'kept in this log only'); row(d * 24, 'email', 'no action'); }
  row(5, 'email', 'no action'); for (let i = 0; i < 14; i++) row(20 - i, 'Drive', 'ignored: newsletter'); // a learned rule left out every file
  go(env);
  assert.deepEqual(lines(env).map(l => l.t), ['your Drive files: nothing new was read since Fri, Nov 27, 1:30 PM, and usually something comes every day']);
  // A source that only brings something now and then is not named.
  const e2 = world(), l2 = e2.gs[e2.logId()].tabs.Log; [7, 5].forEach(d => l2.push([stamp(d * 24), 'Voice memo', '', 'note', 'x', 'no action', '', 'ignored', '', '', 'old:' + d, ''])); go(e2);
  assert.equal(lines(e2).length, 0);
});
test('a recording whose transcript is stuck is counted, never named; an old one is left alone', () => {
  const env = world(); env.props.NWI_CLOUD_a = JSON.stringify({ phase: 'held', reason: 'worker failed', name: 'Talk with Jo.m4a', recorded: new Date(NOW - 20 * HOUR).toISOString() });
  env.props.NWI_CLOUD_b = JSON.stringify({ phase: 'held', name: 'old.m4a', recorded: new Date(NOW - 200 * HOUR).toISOString() }); env.props.NWI_CLOUD_c = JSON.stringify({ phase: 'waiting', name: 'new.m4a', recorded: new Date(NOW - 2 * HOUR).toISOString() });
  go(env);
  assert.deepEqual(lines(env).map(l => l.t), ['the transcript of one recording is stuck, the first from Sat, Nov 28, 5:30 PM. The recordings are safe in Drive']);
  assert.ok(!/Jo|worker/.test(JSON.stringify(env.fsVal('brief_today'))));
});
test('the day\'s model calls used up: said after three hours, and it is no error of one source', () => {
  const env = world({ CONSOLIDATE_DAILY_MAX: '0' }); env.addMail({ id: 'a1', body: 'Can you water the ferns?' }); go(env); env.advance(4 * HOUR); go(env);
  assert.match(lines(env)[0].t, /today's model calls are used up; it goes on after midnight/);
});
test('a permission that is missing is said at once, by what it is for, and only for what is switched on', () => {
  const said = (props, have) => { const env = world(props); env.ctx.ScriptApp.AuthMode = { FULL: 'FULL' }; env.ctx.ScriptApp.getAuthorizationInfo = () => ({ getAuthorizedScopes: () => have }); go(env); return (env.fsVal('brief_today') || { lines: [] }).lines.filter(l => l.k === 'Needs your yes').map(l => l.t); };
  const S = (l) => l.map(s => 'https://www.googleapis.com/auth/' + s), most = S(['cloud-platform', 'devstorage.read_write', 'documents', 'gmail.readonly', 'drive', 'script.external_request', 'script.scriptapp', 'spreadsheets', 'userinfo.email']);
  assert.deepEqual(said({ CONSOLIDATE_CALENDAR: 'true', CONSOLIDATE_DRAFTS: 'true' }, most), ['writing mail drafts and putting entries into your calendar: Google has no permission from you for it. At the Mac open the NW Inbox script, run accessNow and tick every box']);
  assert.deepEqual(said({}, most), [], 'both are switched off'); assert.deepEqual(said({ CONSOLIDATE_CALENDAR: 'true' }, null), [], 'Google does not say'); assert.deepEqual(said({ CONSOLIDATE_CALENDAR: 'true' }, most.concat(S(['calendar.events.owned']))), []);
});
test('the end of a step\'s share of the time is no failure', () => {
  const env = world(), run = (src) => vm.runInContext(src, env.ctx);
  run("NWC = nwcFresh_(); var e = new Error('this step\\'s share of the time is over; carried on later'); e.step = true; nwhStep_('Gmail', e);");
  assert.equal(run('JSON.stringify(NWC.health)'), '{}');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
