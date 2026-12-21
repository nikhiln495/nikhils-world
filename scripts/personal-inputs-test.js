// Fictional entries. cEnv runs the real consolidator with a fake model, Gmail, Docs, Sheets, Drive and Firestore.
const assert = require('node:assert/strict');
const { cEnv, item, taskItem } = require('./consolidate-test');
let passed = 0, failed = 0;
function test(name, run) {
  try { run(); passed++; console.log('  ✓', name); }
  catch (e) { failed++; console.error('  ✗', name, '\n' + e.stack); }
}

// Synthetic transcripts use the actual save path. No live Fireflies or Google calls.
const ffSpeaker = 'Nikhil Example';
const ffFear = 'I worry that the recital will sell out';
const ffWords = env => env.gemCalls.map(c => c.body.contents[0].parts[0].text.split('<<<CONTENT')[1]).join('\n');
const ffRows = env => env.rows().filter(r => r.Source === 'Fireflies');
function ffEnv({ dry = false, speaker = ffSpeaker } = {}) {
  const env = cEnv({ dry }).setup();
  env.ffFolder = env.ctx.DriveApp.createFolder('Fireflies Meetings');
  env.props.FIREFLIES_FOLDER_ID = env.ffFolder.getId();
  if (speaker) env.props.CONSOLIDATE_FIREFLIES_SPEAKER = speaker;
  env.go();
  env.advance(3600000);
  env.ffSaved = {};
  return env;
}
function ffLine(text, start = 0, speaker = ffSpeaker) {
  return { speaker_name: speaker, text, start_time: start, end_time: start + 1 };
}
function ffSave(env, extra = {}) {
  const t = { id: 'testmeeting' + Object.keys(env.ffSaved).length, title: 'Excluded recital heading', privacy: 'link',
    dateString: new Date(env.ctx.Date.now() - 1800000).toISOString(), speakers: [{ name: ffSpeaker }, { name: 'Taylor' }],
    summary: 'Excluded summary', sentences: [ffLine(ffFear)], ...extra };
  env.ctx.nwiFfSaveDoc_(env.ffFolder, t, env.ffSaved);
  return Object.values(env.drive.files).find(f => f.desc?.startsWith('Fireflies meeting ' + t.id + ' saved '));
}

test('Fireflies is off by default and has no backlog on activation, even for matching Docs', () => {
  const env = ffEnv({ speaker: '' });
  ffSave(env);
  env.go();
  assert.equal(env.gemCalls.length, 0);
  assert.ok(!env.tab('State').some(r => /^ff:/.test(r.Key)));
  env.props.CONSOLIDATE_FIREFLIES_SPEAKER = ffSpeaker;
  env.go();
  env.advance(3600000);
  ffSave(env, { dateString: '2026-11-20T04:00:00Z' });
  const built = env.ctx.nwiFfLines_({ id: 'manual', date: env.ctx.Date.now(), sentences: [ffLine(ffFear)] });
  env.newDoc('Fireflies Transcript manual', built.lines, { parent: env.ffFolder.getId(), desc: 'Fireflies meeting manual' });
  env.go();
  assert.equal(env.gemCalls.length, 0);
});

test('Fireflies files several categories from his exact speaker name without sending anyone else or the title', () => {
  const env = ffEnv();
  const win = 'I finished my first guitar lesson';
  const f = ffSave(env, { sentences: [ffLine('Nikhil Example: Excluded suggestion', 0, 'Taylor'),
    ffLine('Excluded namesake', 2, ffSpeaker + ' Jr'), ffLine(ffFear, 4), ffLine(win, 9)] });
  env.say(/recital will sell out/, [item({ kind: 'prediction', quote: ffFear, prediction: ffFear }), item({ kind: 'win', quote: win })]);
  env.go();
  env.go();
  assert.equal(env.gemCalls.length, 1);
  assert.match(ffWords(env), /recital will sell out/);
  assert.match(ffWords(env), /first guitar lesson/);
  assert.doesNotMatch(ffWords(env), /Excluded|Taylor|Nikhil Example|Meeting ID/);
  assert.deepEqual(ffRows(env).map(r => [r.Kind, r.Status]), [['prediction', 'filed'], ['win', 'filed']]);
  assert.ok(ffRows(env).every(r => JSON.parse(r.Plan).u.ffOrigin.id === f.id));
  assert.ok(!JSON.stringify(env.fs).includes('/document/d/' + f.id));
});

test('Fireflies rejects whole restricted meetings, changed text, wrong owners and moved Docs', () => {
  const env = ffEnv();
  ffSave(env, { title: 'Work meeting' });
  ffSave(env, { privacy: 'private' });
  ffSave(env, { sentences: [ffLine(ffFear), ffLine('Confidential: the next topic', 18, 'Taylor')] });
  ffSave(env, { sentences: [ffLine(ffFear), ffLine('The union meeting', 51, 'Taylor')] });
  ffSave(env, { sentences: [ffLine(ffFear), ffLine('students', 11, 'Taylor')] });
  ffSave(env).owner = 'other@example.invalid';
  ffSave(env).parent = 'root';
  env.docs[ffSave(env).id].children.at(-1).text += ' edited';
  env.go();
  assert.equal(env.gemCalls.length, 0);
  assert.equal(ffRows(env).length, 0);
});

test('Fireflies stops at the daily cap and resumes after the last durable transcript group', () => {
  const env = ffEnv({ dry: true });
  env.props.CONSOLIDATE_DAILY_MAX = '1';
  ffSave(env, { sentences: [ffLine('first sentence'), ffLine('next sentence', 240)] });
  env.go();
  assert.equal(env.gemCalls.length, 1);
  assert.match(ffWords(env), /first sentence/);
  assert.doesNotMatch(ffWords(env), /next sentence/);
  env.props.CONSOLIDATE_DAILY_MAX = '10';
  env.go();
  env.go();
  assert.equal(env.gemCalls.length, 2);
  assert.match(ffWords(env), /next sentence/);
  assert.equal(env.firestoreWrites(), 0);
});

test('Fireflies bounds document reads and retries unavailable Docs without blocking later transcripts', () => {
  const env = ffEnv();
  const withheld = Array.from({ length: 8 }, () => ffSave(env).id);
  ffSave(env, { sentences: [ffLine('later transcript')] });
  const open = env.ctx.DocumentApp.openById;
  env.ctx.DocumentApp.openById = id => {
    if (withheld.includes(id)) throw new Error('temporarily unavailable');
    return open(id);
  };
  env.go();
  assert.equal(env.gemCalls.length, 0);
  env.go();
  assert.match(ffWords(env), /later transcript/);
  assert.doesNotMatch(ffWords(env), /recital will sell out/);
  env.ctx.DocumentApp.openById = open;
  env.go();
  assert.equal(env.gemCalls.length, 9);
});

test('Fireflies replay checks consent, owner and the full transcript before filing the original words', () => {
  for (const change of ['unchanged', 'edited', 'opt-out', 'owner']) {
    const env = ffEnv({ dry: true });
    const f = ffSave(env, { sentences: [ffLine(ffFear), ffLine('Others are listening', 8, 'Taylor')] });
    env.say(/recital will sell out/, [item({ kind: 'prediction', quote: ffFear, prediction: ffFear })]);
    env.go();
    const row = ffRows(env)[0];
    assert.equal(row.Status, 'dry-run');
    assert.equal(env.firestoreWrites(), 0);
    const u = env.ctx.nwcUnitFromPlan_(JSON.parse(row.Plan).u);
    assert.equal(env.ctx.nwcFirefliesCurrent_(u), true);
    assert.equal(u.currentAgendaText, ffFear);
    if (change === 'edited') env.docs[f.id].children.at(-1).text += ' confidential';
    if (change === 'owner') f.owner = 'other@example.invalid';
    if (change === 'opt-out') delete env.props.CONSOLIDATE_FIREFLIES_SPEAKER;
    env.props.CONSOLIDATE_DRY_RUN = 'false';
    env.go();
    assert.equal(ffRows(env)[0].Status, change === 'unchanged' ? 'filed' : 'check', change);
    if (change !== 'unchanged') assert.equal(env.firestoreWrites(), 0, change);
  }
});

test('a failed Fireflies receipt does not interrupt or duplicate the transcript save', () => {
  const env = ffEnv();
  env.sheetBreak = c => JSON.stringify(c.body || {}).includes('ff:doc:');
  const f = ffSave(env);
  assert.ok(f && env.ffSaved.testmeeting0);
  assert.ok(env.ctx.nwiGetList_('FF_SAVED').includes('testmeeting0'));
  env.sheetBreak = null;
  env.go();
  assert.equal(env.gemCalls.length, 0);
});

test('Fireflies isolates direct remarks to him, keeps the speaker and rechecks the exact source', () => {
  const env = ffEnv({ dry: true });
  env.props.CONSOLIDATE_SUGGESTIONS = 'true';
  const appointment = 'Nikhil, your appointment is confirmed for tomorrow at 3 PM.';
  const win = 'Nikhil I’m so glad you won the recital!';
  const units = [], handle = env.ctx.nwcHandleUnit_;
  env.ctx.nwcHandleUnit_ = u => { if (u.srcKey === 'fireflies') units.push(u); return handle(u); };
  const f = ffSave(env, { sentences: [
    ffLine('Excluded preamble. ' + appointment + ' Excluded detail.', 2, 'Taylor'),
    ffLine(win, 15, 'Taylor'), ffLine('Excluded ending.', 17, 'Taylor'),
  ] });
  env.say(/your appointment/, [item({ kind: 'event', quote: appointment, title: 'appointment', when: 'tomorrow at 3 PM' })]);
  env.say(/glad you won/, ['win', 'joy'].map(kind => item({ kind, quote: win, what: win })));
  env.go(); env.go();
  assert.deepEqual(units.map(u => u.text), [appointment, win]);
  assert.equal(new Set(units.map(u => u.idBase)).size, 2);
  assert.ok(units.every(u => u.reviewOnly && !u.own && u.speaker === 'Taylor'));
  assert.doesNotMatch(ffWords(env), /Excluded|Meeting ID|Speakers:/);
  assert.deepEqual(ffRows(env).map(r => r.Kind).sort(), ['event', 'joy', 'win']);
  assert.ok(ffRows(env).every(r => ['check', 'dry-run'].includes(r.Status)));
  for (const row of ffRows(env)) {
    const plan = JSON.parse(row.Plan);
    assert.ok(plan.u.reviewOnly && !plan.u.own && plan.u.speaker === 'Taylor');
    assert.ok(plan.it.suggested && plan.it.attribution === 'to_me');
    assert.ok(env.ctx.nwcFirefliesCurrent_(env.ctx.nwcUnitFromPlan_(plan.u)));
  }
  assert.equal(env.firestoreWrites() + env.ledgerWrites().length, 0);
  assert.ok(!env.log.fetches.some(c => c.url.includes('/calendar/') && c.method !== 'get'));
  const [u] = units;
  assert.ok(env.ctx.nwcFirefliesCurrent_(u));
  assert.equal(u.currentAgendaText, appointment);
  for (const change of [{ speaker: 'Alex' }, { reviewOnly: false }, { own: true }])
    assert.equal(env.ctx.nwcFirefliesCurrent_({ ...u, ...change }), false);
  delete env.props.CONSOLIDATE_SUGGESTIONS;
  assert.equal(env.ctx.nwcFirefliesCurrent_(u), false);
  env.props.CONSOLIDATE_SUGGESTIONS = 'true';
  env.docs[f.id].children.at(-1).text += ' changed';
  assert.equal(env.ctx.nwcFirefliesCurrent_(u), false);
});

test('Fireflies keeps own-speech IDs stable and never sends bots, chatter, indirect or ambiguous addresses', () => {
  const env = ffEnv();
  const direct = 'Nikhil, your appointment is tomorrow at 3 PM.';
  ffSave(env, { sentences: [ffLine(direct, 1, 'Taylor')] }); // opt-in cannot expand an older transcript
  env.props.CONSOLIDATE_SUGGESTIONS = 'true';
  const names = [ffSpeaker, 'Taylor', 'Unknown', 'Meeting Assistant', 'Fireflies', 'Claude', 'Guest'];
  ffSave(env, { speakers: names.map(name => ({ name })), sentences: [
    ...names.slice(2).map(name => ffLine(direct, 1, name)),
    ffLine('Nikhil, can you hear me?', 4, 'Taylor'),
    ffLine('Nikhil said your appointment is confirmed.', 5, 'Taylor'),
    ffLine('I told Nikhil your appointment is tomorrow.', 6, 'Taylor'),
    ffLine(ffFear, 7),
  ] });
  for (const roster of [['Taylor'], [ffSpeaker, 'Taylor', 'Taylor'], [ffSpeaker, 'Nikhil Other', 'Taylor']])
    ffSave(env, { speakers: roster.map(name => ({ name })), sentences: [ffLine(direct, 1, 'Taylor')] });
  env.say(/recital will sell out/, [item({ kind: 'prediction', quote: ffFear, prediction: ffFear })]);
  env.go();
  assert.equal(env.gemCalls.length, 1);
  assert.doesNotMatch(ffWords(env), /appointment|hear me/);
  const row = ffRows(env)[0], plan = JSON.parse(row.Plan).u;
  assert.equal(row.Status, 'filed');
  assert.equal(plan.idBase, 'ff:' + env.ctx.nwcHash_('testmeeting1', 24) + ':' + env.ctx.nwcHash_('0|' + ffFear, 16));
  assert.equal(plan.ffOrigin.index, 0);
});

// A bounded Sheets grid fake. Formula results and spill values are deliberately present without any typed text.
function personalColumn(dry = true) {
  const e = cEnv({ dry }).setup();
  const s = { id: 'input-personal', tab: 'HiddenTab', column: 'B' };
  const rows = e.addSheet(s.id, 'HiddenBook', { [s.tab]: [['other', 'I wrote this before setup']] }).tabs[s.tab];
  e.props.CONSOLIDATE_SHEET_INPUTS = JSON.stringify([s]);
  const open = e.ctx.SpreadsheetApp.openById, route = e.route, reads = [];
  let gid = 17;
  e.ctx.SpreadsheetApp.openById = id => id === s.id ? {
    getSheetByName: name => name === s.tab && { getName: () => s.tab, getLastRow: () => rows.length, getSheetId: () => gid },
  } : open(id);
  e.route = call => {
    if (!call.url.includes('/spreadsheets/' + s.id + '?')) return route(call);
    const params = new URL(call.url).searchParams;
    const range = /^'HiddenTab'!B(\d+):B(\d+)$/.exec(params.get('ranges'));
    assert.equal(call.method, 'get');
    assert.match(params.get('fields'), /userEnteredValue\(stringValue\)/);
    assert(range && +range[2] - +range[1] < 250);
    const startRow = +range[1] - 1;
    reads.push([+range[1], +range[2]]);
    const rowData = Array.from(rows.slice(startRow, +range[2]), row => row || []).map(([, value]) => ({
      values: [typeof value === 'string' ? { userEnteredValue: { stringValue: value } } : value || {}],
    }));
    return { code: 200, body: { sheets: [{ properties: { sheetId: gid }, data: [{ startRow, startColumn: 1, rowData }] }] } };
  };
  const units = [], handle = e.ctx.nwcHandleUnit_;
  e.ctx.nwcHandleUnit_ = u => { units.push(u); return handle(u); };
  function scan() {
    e.ctx.NWC = e.ctx.nwcFresh_();
    e.ctx.nwcLoadLog_();
    e.ctx.nwcRunSheetInputs_();
    e.ctx.nwcFlush_();
  }
  return { e, s, rows, scan, units, reads, replace: () => gid++ };
}

test('Sheet cells are opt-in and the first private column read is a silent baseline', () => {
  const { e, s, scan, reads, rows, units } = personalColumn();
  delete e.props.CONSOLIDATE_SHEET_INPUTS;
  scan();
  assert.equal(reads.length, 0);
  e.props.CONSOLIDATE_SHEET_INPUTS = JSON.stringify([s]);
  scan();
  assert.equal(units.length, 0);
  const text = 'I finished my first comic today';
  e.say(/first comic/, [item({ kind: 'win', quote: text })]);
  rows.push(['never send adjacent', text], ['', '  '], ['', { userEnteredValue: { formulaValue: '=A1' }, effectiveValue: { stringValue: 'formula result' } }],
    ['', { effectiveValue: { stringValue: 'spill result' } }], ['', 'work: a deadline'], ['', 'private: a diary entry'],
    ['', 'confidential: another note'], ['', 'a union meeting'], ['', 'the teachers met'], ['', 'an unrelated note']);
  scan(); scan();
  assert.deepEqual(units.map(u => u.text), [text, 'an unrelated note']);
  assert(units.every(u => u.srcKey === 'sheet' && u.own && u.undated));
  assert.equal(e.gemCalls.length, 2);
  assert.equal(e.firestoreWrites(), 0);
  assert.equal(e.rows().find(r => r.Kind === 'win').Status, 'dry-run');
  assert.doesNotMatch(JSON.stringify([e.gemCalls, e.rows(), e.tab('State')]), /HiddenTab|HiddenBook|input-personal|never send adjacent|formula result|spill result/);
  assert(!e.sheetWrites.some(w => w.id === s.id));
});

test('Disallowed, generated, shared and non-owned sheet inputs are never opened for content', () => {
  const { e, s, scan, reads } = personalColumn();
  const file = e.drive.files[s.id];
  for (const field of [{ shared: true }, { editors: ['other'] }, { viewers: ['other'] }, { owner: 'other@example.org' },
    { name: 'NW Inbox log archive' }, { name: 'Study data' }, { name: 'Union notes' }]) {
    const original = { ...file };
    Object.assign(file, field);
    scan();
    for (const key of Object.keys(field)) file[key] = original[key];
  }
  const originalLedger = e.props.CONSOLIDATE_LEDGER_ID;
  e.props.CONSOLIDATE_LEDGER_ID = s.id;
  scan();
  e.props.CONSOLIDATE_LEDGER_ID = originalLedger;
  e.props.NW_LOG_SHEET_ID = s.id;
  scan();
  assert.equal(reads.length, 0);
  e.props.CONSOLIDATE_SHEET_INPUTS = JSON.stringify([{ ...s, column: 'B:Z' }]);
  assert.throws(scan, /CONSOLIDATE_SHEET_INPUTS/);
});

test('Sheet replay rechecks the exact cell, ownership, tab identity and continued authorization', () => {
  const { e, s, rows, scan, units, reads, replace } = personalColumn();
  scan();
  const text = 'I booked a studio for December 8 at 2 pm';
  rows.push(['', text]); scan();
  const u = { ...units[0], text: 'I booked a studio' };
  assert(e.ctx.nwcSheetCurrent_(u));
  assert.equal(u.currentAgendaText, text);
  assert.deepEqual(reads.at(-1), [2, 2]);
  rows[1][1] = text + ' but it was canceled';
  assert(!e.ctx.nwcSheetCurrent_(u));
  rows[1][1] = text;
  e.drive.files[s.id].shared = true;
  assert(!e.ctx.nwcSheetCurrent_(u));
  e.drive.files[s.id].shared = false;
  replace();
  assert(!e.ctx.nwcSheetCurrent_(u));
  delete e.props.CONSOLIDATE_SHEET_INPUTS;
  assert(!e.ctx.nwcSheetCurrent_(u));
});

test('A large sheet starts at its tail, then pages appended rows and retries the first unprocessed cell', () => {
  const { e, rows, scan, reads } = personalColumn(false);
  rows.length = 600;
  rows[599] = ['', 'old text in the tail'];
  scan();
  assert.deepEqual(reads[0], [351, 600]);
  rows[600] = ['', 'a new note about cats'];
  rows[849] = ['', 'a new note about dogs'];
  rows[850] = ['', 'a new note about birds'];
  e.props.CONSOLIDATE_DAILY_MAX = '1';
  scan();
  assert.equal(e.gemCalls.length, 1);
  e.props.CONSOLIDATE_DAILY_MAX = '12';
  scan(); scan(); scan();
  assert.equal(e.gemCalls.length, 3);
  assert.deepEqual(reads.slice(1, 3), [[601, 850], [601, 850]]);
  e.ctx.NWC_DEADLINE = 1;
  rows.push(['', 'I wrote this later']);
  scan();
  assert.equal(e.gemCalls.length, 3);
  e.ctx.NWC_DEADLINE = 0;
  scan();
  assert.equal(e.gemCalls.length, 4);
});

test('the scheduled run handles several labels and a linked action on a private sheet, with no source writes', () => {
  const {e, rows, s} = personalColumn(true);
  e.go();
  const quote = 'I loved finishing the steep climb after struggling and I need to return the boots';
  rows.push(['other',quote]);
  e.say(/steep climb/, [
    ...['challenge','win','joy'].map(kind => item({kind,quote,what:quote})),
    taskItem({quote,title:'Return the boots',steps:[{action:'Pack the boots'}]}),
  ]);
  e.go();
  const plans = () => e.rows().filter(r => r.Source === 'Personal sheet');
  assert.equal(plans().filter(r => r.Status === 'dry-run').length,4);
  assert.equal(e.firestoreWrites() + e.ledgerWrites().length,0);
  e.props.CONSOLIDATE_DRY_RUN = 'false';
  e.go(); e.go();
  const result = e.fsVal('practice_joy_2026_11').entries.filter(x => x.source === 'sheet');
  assert.equal(result.length,1);
  assert.deepEqual(result[0].facets.sort(),['challenge','joy','task','win']);
  assert.equal(e.ledgerObjs().filter(r => r.Parent_Task === 'Return the boots').length,1);
  assert.equal(plans().length,4);
  assert(!e.sheetWrites.some(w => w.id === s.id));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
