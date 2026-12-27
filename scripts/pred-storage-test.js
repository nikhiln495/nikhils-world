// Real storage and Apps Script helpers with the capture/Inbox test fakes. No live data or credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { env: storageEnv } = require('./capture-storage-test');
const { sortEnv, FS_RE } = require('./inbox-test');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('async backupPrediction(k, data) {');
const end = html.indexOf('removeItem(k) {', start);
assert(start >= 0 && end > start);
function env() {
  const e = storageEnv();
  const db = { close() {} };
  Object.assign(e.context, {
    backend: 'indexeddb', isQuota: () => false,
    idbOpen: async name => { assert.equal(name, 'nw-prediction-backups'); return db; },
    idbGet: async ([k], target) => { assert.equal(target, db); return new Map([[k, e.cache.get(k)]]); },
    idbTx: async ([[k, data]], target, insertOnly) => {
      assert.equal(target, db); assert(insertOnly); assert(!e.cache.has(k)); e.cache.set(k, data);
    },
  });
  e.context.dev.backupPrediction = vm.runInContext('({' + html.slice(start, end) + '}).backupPrediction', e.context);
  return e;
}
const key = 'practice:log:2026_12_08', id = 'practice_log_2026_12_08';
const at = Date.parse('2026-12-22T02:00:00Z');
const prediction = { id: 'p1', practiceId: 'prediction-log', prediction: 'What if they see it? 💛', before: 6, est: { before: true }, u: 10 };
const sibling = { id: 'rep', note: 'Untouched.' };
const review = { at: new Date(at).toISOString(), field: 'before', from: 6, to: 4, wasGuess: true, confirmed: false };
const entries = p => ({ date: '2026-12-08', entries: [sibling, p] });
const corrected = (edit = review) => ({ ...prediction, before: edit.to, est: {}, edits: [edit], u: at });
const raw = p => ({ key, value: JSON.stringify(entries(p)), metadata: 'Keep this' });
const snapshots = e => [...e.cache].filter(([k]) => k.startsWith('__nw_prediction_backup:')).map(([, v]) => JSON.parse(v));
const backups = e => Object.values(e.drive.files).filter(f => f.parent === e.props.PREDICTION_BACKUP_FOLDER_ID);
const save = (e, p = corrected()) => e.entriesWrite(key, id, raw(p).value, at);
const load = e => JSON.parse(e.docs.get(id).value).entries[1];
// Run the actual form/save-bar handlers, with a controllable gap between the form's read and its transaction.
function editor(e, initial) {
  const lines = [], writes = [];
  Object.assign(e.context, {
    P_KEYS: { log: () => key }, pFindEntry: (doc, ref) => doc.entries.find(x => x.id === ref.id),
    pIsPrediction: row => /prediction/i.test(row?.practiceId), pWhenDay: (_, day) => day,
    nwDumpLineEdit: (...line) => lines.push(line),
    pUpdate: async (_key, _, mutate) => {
      const next = mutate(entries(structuredClone(initial || load(e)))).entries[1];
      initial = null;
      writes.push(next);
      await save(e, next);
      return entries(load(e));
    },
  });
  const from = html.indexOf('async function pAppendEntryNote('), until = html.indexOf('// Logs written outside', from);
  const line = html.indexOf('const nwNoteBit ='), endLine = html.indexOf('const nwOutcomeLine =', line);
  assert(from >= 0 && until > from && line >= 0 && endLine > line);
  vm.runInContext(html.slice(from, until) + '\n' + html.slice(line, endLine), e.context);
  const args = ['2026_12_08', { id: prediction.id }];
  return {
    lines, writes,
    append: text => e.context.pAppendEntryNote(...args, text, 'bd-1'),
    edit: (original, patch) => e.context.pEditEntry(...args, patch, { original }),
    undo: (...docs) => e.context.pUndoEntry(...args, ...docs),
  };
}
const change = v => { v.entries[1].outcome = 'I got a nice reply.'; return 1; };
const tests = [];
function test(name, run) { tests.push({ name, run }); }

test('One Undo rolls back a result and added outcome note together, unless a newer edit intervened', async () => {
  for (const changed of [false, true]) {
    const e = env();
    const stepNotes = [{ step: 1, note: prediction.prediction }];
    e.put(id, raw({ ...prediction, stepNotes }));
    const ui = editor(e);
    const tap = await ui.edit(load(e), { result: 'partly', stepNotes: [...stepNotes, { step: 4, note: 'partly' }] });
    const note = await ui.edit(load(e), { outcome: 'TEST better', stepNotes: [...load(e).stepNotes, { step: 3, note: 'TEST better' }] });
    if (changed) {
      await ui.edit(load(e), { result: 'came true' });
      await assert.rejects(ui.undo(tap, note), /prediction changed/);
      assert.equal(load(e).outcome, 'TEST better');
      assert.equal(load(e).result, 'came true');
    } else {
      await ui.undo(tap, note);
      assert.deepEqual(load(e).stepNotes, stepNotes);
      assert.equal(load(e).result, null);
      assert.equal(load(e).outcome, null);
    }
  }
});

// Exercise the actual timeline helpers, save bar and storage merge without contacting a real account.
function timeline(e) {
  editor(e);
  const part = (start, end) => {
    const a = html.indexOf(start), b = html.indexOf(end, a);
    assert(a >= 0 && b > a);
    return html.slice(a, b);
  };
  Object.assign(e.context, { pWhere: { get: () => 'cloud' }, window: { storage: {}, nwShowBar: bar => e.bar = bar } });
  vm.runInContext([part('const pTwo = (n)', 'function EntryDateTime('), part('const pEditStart =', 'window.NwEntryDateTime ='),
    part('const pUpdLive =', 'function PredUpdateForm('), 'this.conflicts = pUpdConflicts;'].join('\n'), e.context);
  return { id: prediction.id, storageDay: '2026-12-08', entry: load(e), prediction: prediction.prediction };
}
const voice = { id: 'pu_memo', at: '2026-12-09T18:02:00.000Z', happenedAt: '2026-12-09T18:00:00.000Z', time: '09:00',
  source: { kind: 'voice', file: 'TEST' }, speaker: 'mine', quote: 'TEST first quote', outcome: 'TEST original', result: 'partly',
  conflict: true, fear: 0, consequences: [{ text: 'TEST first', severity: 0 }, { text: 'TEST second', severity: 6 }], u: 1 };
test('Editing an update keeps the source and prior corrections. One Undo restores only this edit and refreshes the timeline', async () => {
  const e = env();
  const prior = { id: 'pu_fix', at: '2026-12-10T18:00:00.000Z', corrects: { update: voice.id, field: 'severity', index: 1, from: 6, to: 5 }, u: 2 };
  e.put(id, raw({ ...prediction, result: "didn't", updates: [voice, prior] }));
  const p = timeline(e), { pUpdValues, pUpdChanges, pUpdCorrect, conflicts } = e.context;
  const v = pUpdValues(p.entry, voice);
  assert.equal(v.when, '2026-12-09T09:00');
  assert.equal(v.consequences[1].severity, 5);
  assert.equal(conflicts(p.entry).length, 1);
  const form = { ...v, quote: 'TEST corrected', outcome: 'TEST now', when: '2026-12-10T10:30', myNote: 'TEST my note',
    wentBetter: 'TEST fine', result: "didn't", consequences: [v.consequences[0], { text: 'TEST changed', severity: 0 }] };
  let refreshed = 0;
  await pUpdCorrect(p, voice, pUpdChanges(p.entry, voice, form), 'Edited', () => refreshed++);
  let updated = load(e);
  assert.deepEqual(updated.updates.find(u => u.id === voice.id), voice);
  assert.deepEqual(updated.updates.find(u => u.id === prior.id), prior);
  assert.equal(updated.result, "didn't");
  assert.equal(conflicts(updated).length, 0);
  assert.deepEqual(structuredClone(pUpdValues(updated, voice)), structuredClone(form));
  assert.equal(e.context.pUpdCurrent(updated, voice, 'happenedAt'), '2026-12-10T19:30:00.000Z');
  assert.equal(await e.bar.undo(), 'cloud');
  assert.equal(refreshed, 1);
  updated = load(e);
  assert.equal(conflicts(updated).length, 1);
  assert.deepEqual(updated.updates.filter(u => !u.deleted), [voice, prior]);
  assert.deepEqual(pUpdValues(updated, voice), v);
});
test('Another speaker’s ratings stay theirs. Stale and removed updates cannot be overwritten', async () => {
  const e = env(), other = { ...voice, speaker: 'to_me' };
  e.put(id, raw({ ...prediction, updates: [other] }));
  const p = timeline(e), { pUpdValues, pUpdChanges, pUpdCorrect } = e.context;
  const v = pUpdValues(p.entry, other);
  const changes = pUpdChanges(p.entry, other, { ...v, quote: 'TEST clearer', fear: 8, consequences: v.consequences.map(c => ({ ...c, severity: 9 })) });
  assert.deepEqual(Array.from(changes, c => c.field), ['quote']);
  await pUpdCorrect(p, other, changes, 'Edited');
  await assert.rejects(pUpdCorrect(p, other, changes, 'Edited'), /update changed/);
  assert.equal(load(e).updates.length, 2);
  assert.equal(pUpdValues(load(e), other).quote, 'TEST clearer');
  e.put(id, raw({ ...prediction, updates: [{ ...other, deleted: true }] }));
  await assert.rejects(pUpdCorrect(p, other, changes, 'Edited'), /update changed/);
  assert.equal(load(e).updates.length, 1);
});

test('Inbox verifies the exact private snapshot of every version before a conditional write and rereads the result', () => {
  const e = sortEnv();
  e.fsPut(id, entries(prediction));
  let attempts = 0;
  e.fsFail = () => {
    const files = backups(e);
    assert.equal(files.length, ++attempts);
    const f = files.at(-1);
    assert.match(f.name, /\.json$/);
    assert.equal(f.mime, 'application/json');
    assert.deepEqual(JSON.parse(f.text), { name: id, ...e.fs[id] });
    if (attempts !== 1) return false;
    e.fsPut(id, entries(corrected()));
    return true;
  };
  assert.equal(e.ctx.nwiFsUpdate_(key, null, change), 1);
  assert.equal(attempts, 2);
  assert.deepEqual(e.fsVal(id).entries, [sibling, { ...corrected(), outcome: 'I got a nice reply.' }]);
  const calls = e.log.fetches.filter(x => FS_RE.test(x.url)).map(x => x.method);
  assert.deepEqual(calls.slice(-5), ['get', 'patch', 'get', 'patch', 'get']);
});

test('Inbox refuses shared, unverified, or unavailable backups without a patch', () => {
  const e = sortEnv();
  e.fsPut(id, entries(prediction));
  const doc = { name: id, ...e.fs[id] };
  e.ctx.nwiFsBackup_(id, doc);
  e.ctx.nwiFsBackup_(id, { ...e.fs[id], name: id });
  assert.equal(backups(e).length, 1);
  const folder = e.drive.folders[e.props.PREDICTION_BACKUP_FOLDER_ID];
  folder.editors = ['someone'];
  assert.throws(() => e.ctx.nwiFsUpdate_(key, null, change), /private/);
  folder.editors = [];
  backups(e)[0].text = 'incomplete';
  assert.throws(() => e.ctx.nwiFsUpdate_(key, null, change), /verified/);
  e.DriveApp.getFolderById = () => { throw new Error('permission denied'); };
  assert.throws(() => e.ctx.nwiFsUpdate_(key, null, change), /permission denied/);
  assert.deepEqual(e.fsWrites, []);
});

test('Inbox verifies a new prediction document and flags a mismatched read-back', () => {
  const e = sortEnv();
  const route = e.route;
  e.route = c => c.method === 'get' && FS_RE.test(c.url) && e.fsWrites.length
    ? { code: 200, body: { fields: { key: { stringValue: key }, value: { stringValue: '{}' } } } } : route(c);
  assert.throws(() => e.ctx.nwiFsUpdate_(key, { entries: [] }, v => v.entries.push(prediction)), /verified/);
  assert.equal(e.fsWrites.length, 1);
  assert.deepEqual(backups(e), []);
});

test('Inbox skips replays but backs up other reps on the same day and linked prediction lines', () => {
  const e = sortEnv();
  e.fsPut(id, entries(prediction));
  assert.equal(e.ctx.nwiFsUpdate_(key, null, () => 0), 0);
  assert.deepEqual(backups(e), []);
  assert.equal(e.fsWrites.length, 0);
  assert.equal(e.ctx.nwiFsUpdate_(key, null, v => { v.entries[0].note += ' more'; return 1; }), 1);
  assert.deepEqual(e.fsVal(id).entries[1], prediction);
  e.fsPut('dump_captures_2026_12', { entries: [sibling] });
  e.ctx.nwiFsUpdate_('dump:captures:2026_12', null, v => v.entries.push({ id: 'b1', tag: 'predict outcome:', text: 'All fine.' }));
  assert.deepEqual(backups(e).map(f => JSON.parse(f.text).name), [id, 'dump_captures_2026_12']);
});

// Check the bytes available at the moment of each PATCH, including non-prediction callers.
function requireBackup(e) {
  e.fsFail = (docId, call) => {
    const previous = e.fs[docId];
    assert.equal(new URL(call.url).searchParams.get('currentDocument.updateTime'), previous.updateTime);
    const snapshot = backups(e).map(f => JSON.parse(f.text)).find(d => d.name === docId && d.updateTime === previous.updateTime);
    assert.deepEqual(snapshot, { name: docId, ...previous });
    return false;
  };
}
function assertReadbacks(e, ids) {
  assert.deepEqual(e.fsWrites.map(w => w.id), ids);
  const calls = e.log.fetches.filter(c => FS_RE.test(c.url));
  calls.forEach((c, i) => {
    if (c.method !== 'patch') return;
    assert.equal(calls[i + 1]?.method, 'get');
    assert.equal(calls[i + 1].url, c.url.split('?')[0]);
  });
}

test('A consolidator preview writes nothing, then a win and its capture are independently protected', () => {
  const e = sortEnv();
  e.ctx.NWC = { fs: {} };
  const source = { idBase: 'test-note', srcKey: 'drive', own: true, text: 'I finished a drawing today!', from_label: 'Note', when: new Date('2026-11-26T20:00:00Z') };
  const item = { kind: 'win', quote: 'I finished a drawing today!', who: [] };
  requireBackup(e);
  e.ctx.nwcApp_(source, item, false);
  assert.equal(e.fsWrites.length, 0);
  assert.equal(e.props.PREDICTION_BACKUP_FOLDER_ID, undefined);
  e.ctx.nwcApp_(source, item, true);
  e.ctx.nwcApp_(source, item, true);
  assertReadbacks(e, ['practice_joy_2026_11', 'dump_captures_2026_11']);
  assert.equal(backups(e).length, 2);
  assert.equal(e.fsVal('practice_joy_2026_11').entries.at(-1).win, true);
});

test('Voice backs up joys, Went wrong, practice reps and captures without a prediction or duplicate backups on replay', () => {
  const e = sortEnv({ props: { CONSOLIDATE_DRY_RUN: 'false' } });
  e.fsPut('practice_log_2026_11_26', { entries: [sibling] });
  e.fsPut('practice_wrong_2026_11', { entries: [{ id: 'old', what: 'Earlier' }] });
  requireBackup(e);
  const joy = 'I drew a tiny bird', wrong = 'I forgot to charge my phone', rep = 'I did the cascade exercise twice';
  const answer = { joys: [{ what: joy, quote: joy }], wrong: [{ what: wrong, quote: wrong }],
    reps: [{ practice_id: 'pause-contain-return', quote: rep, count: 2 }] };
  const context = { practices: [{ id: 'pause-contain-return', name: 'Pause' }], waiting: [] };
  const file = () => e.ctx.nwiSortFile_(answer, [joy, wrong, rep].join('. '), new Date('2026-11-26T20:00:00Z'), context, 'memo', 'voice-1');
  file();
  file();
  assertReadbacks(e, ['practice_joy_2026_11', 'practice_wrong_2026_11', 'practice_log_2026_11_26', 'dump_captures_2026_11']);
  assert.equal(backups(e).length, 4);
  assert.deepEqual(e.fsVal('practice_log_2026_11_26').entries[0], sibling);
});

test('A task capture fails closed on a shared folder, and an incorrect read-back cannot report success', () => {
  const e = sortEnv();
  const target = 'dump:captures:2026_11';
  const append = () => e.ctx.nwiFsUpdate_(target, null, doc => doc.entries.push({ id: 'task-1', tag: 'task:', text: 'Return library books' }));
  const folder = e.DriveApp.createFolder('Private backups').getId();
  e.props.PREDICTION_BACKUP_FOLDER_ID = folder;
  e.drive.folders[folder].shared = true;
  assert.throws(append, /private/);
  assert.equal(e.fsWrites.length, 0);
  assert.equal(backups(e).length, 0);
  e.drive.folders[folder].shared = false;
  const route = e.route;
  e.route = c => c.method === 'get' && FS_RE.test(c.url) && e.fsWrites.length
    ? { code: 200, body: { fields: { key: { stringValue: target }, value: { stringValue: '{}' } } } } : route(c);
  assert.throws(append, /verified/);
  assert.equal(backups(e).length, 1);
});

test('Unsupported documents and malformed lists stay untouched, while notes use the same write protection', () => {
  const e = sortEnv();
  e.fsPut('practice_wrong_2026_11', { entries: 'legacy data' });
  const reset = v => { v.entries = []; return 1; };
  assert.throws(() => e.ctx.nwiFsUpdate_('practice:wrong:2026_11', null, reset), /no readable entries/);
  assert.throws(() => e.ctx.nwiFsUpdate_('practice:wrong:2026_11__part_1', { entries: [] }, reset), /not a plain doc/);
  assert.equal(e.fsWrites.length, 0);
  e.fsPut('notes_2026_11_26', { notes: [{ id: 'n', text: 'Keep this' }] });
  requireBackup(e);
  e.ctx.deleteNwEntry('notes:2026_11_26', 'n');
  e.ctx.restoreNwEntry('notes:2026_11_26', 'n');
  assertReadbacks(e, ['notes_2026_11_26', 'notes_2026_11_26']);
  assert.equal(backups(e).length, 2);
  assert.equal(e.fsVal('notes_2026_11_26').notes[0].text, 'Keep this');
});

test('An app review survives a transaction retry alongside a new outcome and every snapshot is verified first', async () => {
  const e = env();
  e.put(id, raw(prediction));
  const outcome = { ...prediction, outcome: 'All fine.', outcomeBd: 'line', after: 1, est: { before: true, after: true }, u: at + 50 };
  e.state.afterAttempt = ({ attempt }) => {
    assert.equal(snapshots(e).length, attempt + 1);
    assert.deepEqual(snapshots(e).at(-1).fields, e.docs.get(id));
    if (!attempt) e.put(id, raw(outcome));
  };
  await save(e);
  assert.equal(e.state.attempts, 2);
  assert.equal(e.calls.at(-1).kind, 'verify');
  assert.deepEqual(load(e), { ...outcome, before: 4, est: { after: true }, edits: [review] });
  assert.equal(e.docs.get(id).metadata, 'Keep this');
  assert.equal(e.docs.size, 1);
  e.state.afterAttempt = null;
  await save(e);
  assert.equal(snapshots(e).length, 2);
  assert.deepEqual(load(e).edits, [review]);
});

test('Stale copies cannot reinstate a guess or erase a manual value, even zero, and both typed values survive a conflict', async () => {
  const e = env();
  const other = { ...corrected({ ...review, to: 0 }), u: at - 10 };
  e.put(id, raw(other));
  await save(e, { ...prediction, u: at });
  assert.equal(load(e).before, 0);
  assert.deepEqual(load(e).est, {});
  await save(e);
  assert.deepEqual(load(e).edits, [...other.edits, { ...review, conflict: true }]);
  assert.equal(load(e).before, 0);
});

test('Split ratings merge and undo independently, retaining a legacy review and a conflicting value', async () => {
  const e = env();
  const start = { ...prediction, likelihood: 9, severity: 4 };
  e.put(id, raw(start));
  const form = editor(e);
  await form.edit(start, { likelihood: 0 });
  const next = await form.edit(start, { likelihood: 9, severity: 8 });
  assert.equal(load(e).likelihood, 0);
  assert.equal(load(e).severity, 8);
  assert.ok(load(e).est.before);
  await form.undo(next);
  assert.equal(load(e).severity, 4);
  assert.equal(load(e).likelihood, 0);
  await save(e, { ...start, likelihood: 1, edits: [{ field: 'likelihood', from: 9, to: 1, at: new Date(at).toISOString() }] });
  assert.equal(load(e).likelihood, 0);
  assert.ok(load(e).edits.some(x => x.conflict && x.field === 'likelihood' && x.to === 1));
});

test('A typed value displaces a new unattended estimate once, retains the guess and supports Undo', async () => {
  const empty = { ...prediction, est: {} };
  delete empty.before;
  const e = env();
  e.put(id, raw({ ...prediction, before: 7 }));
  const form = editor(e, empty);
  const doc = await form.edit(empty, { before: 4 });
  const saved = load(e);
  assert.equal(saved.before, 4);
  assert.deepEqual(saved.est, {});
  assert.deepEqual(saved.edits, [{ ...review, from: 7, baseFrom: null, at: form.writes[0].edits[0].at }]);
  await save(e, form.writes[0]);
  assert.deepEqual(load(e), saved);
  await form.undo(doc);
  assert.equal(load(e).before, 7);
  assert(load(e).est.before && load(e).edits[0].undone);
});

test('A blank form may fill over a guess that appeared before save, never a new typed value', async () => {
  const empty = { ...prediction, est: {}, before: null };
  for (const value of [0, 7]) {
    const e = env();
    e.put(id, raw({ ...prediction, before: 7 }));
    const form = editor(e);
    await form.edit(empty, { before: value });
    assert.equal(load(e).before, value);
    assert(load(e).edits[0].wasGuess && !load(e).est.before);
    await assert.rejects(form.edit(empty, { before: 4 }), /changed/);
    assert.equal(load(e).before, value);
  }
});

test('Concurrent Add note saves keep both additions once and use the merged entry on the linked line', async () => {
  const e = env();
  const original = { ...prediction, myNote: 'Base' };
  const other = { ...original, prediction: 'Edited prediction', myNote: 'Base\nA', edits: [
    { field: 'myNote', at: '2026-12-09T00:00:00Z', from: 'Base', to: 'Base\nA', append: 'A' },
  ] };
  e.put(id, raw(original));
  const form = editor(e, original);
  e.state.afterAttempt = ({ attempt }) => { if (!attempt) e.put(id, raw(other)); };
  await form.append('B\n💛');
  e.state.afterAttempt = null;
  const saved = load(e);
  assert.equal(saved.myNote, 'Base\nA\nB\n💛');
  assert.equal(saved.edits.length, 2);
  assert.deepEqual(saved.edits[1], { field: 'myNote', at: form.writes[0].edits[0].at,
    from: 'Base\nA', baseFrom: 'Base', to: saved.myNote, append: 'B\n💛' });
  assert.equal(form.lines[0][2], 'Edited prediction · note: Base / A / B / 💛');
  await save(e, form.writes[0]);
  assert.deepEqual(load(e), saved);
});

test('An append racing a note clear adds only the new words, including after a replay', async () => {
  const e = env();
  const original = { ...prediction, myNote: 'Old text' };
  e.put(id, raw({ ...prediction, myNote: '', edits: [
    { field: 'myNote', at: '2026-12-09T00:00:00Z', from: original.myNote, to: '' },
  ] }));
  const form = editor(e, original);
  await form.append('New words');
  await save(e, form.writes[0]);
  assert.equal(load(e).myNote, 'New words');
  assert.equal(load(e).edits.length, 2);
  assert.equal(form.lines[0][2], prediction.prediction + ' · note: New words');
});

test('A legacy pending note with no edit records survives a different cloud note once', async () => {
  const e = env();
  e.put(id, raw({ ...prediction, myNote: 'A' }));
  const pending = { ...prediction, myNote: 'B', u: at };
  await save(e, pending);
  await save(e, pending);
  assert.equal(load(e).myNote, 'A\nB');
});

test('Confirm, Undo, unrelated updates, and append-only notes preserve estimates and review history', async () => {
  const e = env();
  e.put(id, raw(prediction));
  const confirm = { ...review, to: 6, confirmed: true };
  await save(e, corrected(confirm));
  assert.deepEqual(load(e).est, {});
  const undo = { at: '2026-12-22T02:01:00Z', field: 'before', from: 6, to: 6, undoGuess: true };
  const edits = [{ ...confirm, undone: true }, undo];
  await save(e, { ...prediction, edits, myNote: 'Another thought.', u: at + 10 });
  assert.deepEqual(load(e), { ...prediction, edits, myNote: 'Another thought.', u: at + 10 });
  await save(e, corrected(confirm));
  assert.deepEqual(load(e).est, { before: true });
  assert.deepEqual(load(e).edits, edits);
});

test('Queued correction and Undo arriving together retain the guess and a complete history', async () => {
  const e = env();
  e.put(id, raw(prediction));
  const edits = [{ ...review, undone: true }, { at: '2026-12-22T02:01:00Z', field: 'before', from: 4, to: 6, undoGuess: true }];
  await save(e, { ...prediction, edits, u: at });
  assert.deepEqual(load(e), { ...prediction, edits, u: at });
});

test('A stale copy cannot undo a deliberately cleared note or a deletion, including legacy prediction entries', async () => {
  const e = env();
  const existing = { ...prediction, practiceId: 'prediction', myNote: '', deleted: true, deletedAt: '2026-12-09T00:00:00Z',
    edits: [{ at: '2026-12-08T16:30:00Z', field: 'myNote', from: 'Earlier note', to: '' }] };
  e.put(id, raw(existing));
  await save(e, { ...prediction, practiceId: 'prediction', myNote: 'Earlier note', u: at });
  assert.equal(load(e).myNote, '');
  assert.equal(load(e).deleted, true);
  const restored = { ...load(e), restoredAt: '2026-12-23T10:00:00Z', u: at + 1 };
  delete restored.deleted; delete restored.deletedAt;
  await save(e, restored);
  assert.deepEqual(load(e), restored);
  assert.equal(snapshots(e).at(-1).id, id);
});

test('Failure to persist or reread the on-device backup stops the transaction before staging any change', async () => {
  for (const success of [false, true]) {
    const e = env();
    e.put(id, raw(prediction));
    e.context.idbTx = async () => { if (!success) throw new Error('Not backed up'); };
    await assert.rejects(save(e), /backed up/);
    assert.deepEqual(e.docs.get(id), raw(prediction));
    assert.equal(e.calls.filter(c => c.kind === 'set').length, 0);
  }
});
test('A device using localStorage also verifies the backup and leaves unrelated keys alone', async () => {
  const e = env();
  e.put(id, raw(prediction));
  const store = new Map();
  e.context.backend = 'localstorage';
  e.context.ls = fn => fn({ getItem: k => store.get(k) });
  e.context.lsSet = (k, data) => { store.set(k, data); return true; };
  await save(e);
  assert.equal(store.size, 1);
  assert.deepEqual(JSON.parse([...store.values()][0]).fields, raw(prediction));
});

test('A bad cloud read-back never reports success to the device cache', async () => {
  const e = env();
  const ref = e.context.ref;
  e.context.ref = k => ({ ...ref(k), get: async () => ({ exists: false }) });
  await assert.rejects(save(e), /verified/);
  assert.equal(e.cache.has(key), false);
  assert.equal(e.commits.length, 1);
});

test('A linked capture claim retains an independently readable split backup and verifies the new generation', async () => {
  const e = env();
  const before = e.value('z'.repeat(1000000));
  before.entries[0].tag = 'predict:';
  const old = e.split(before);
  await e.updateCapture('dump:captures:2026_12', 'cap-test', e.claim);
  const [back] = snapshots(e);
  assert.deepEqual(JSON.parse(back.assembled), before);
  assert.deepEqual(back.fields.split.pieces, old);
  const current = e.docs.get('dump_captures_2026_12');
  assert.deepEqual(e.calls.filter(c => c.kind === 'verify').map(c => c.id), ['dump_captures_2026_12', ...current.split.pieces]);
  assert.deepEqual(e.deleted, old);
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try { await t.run(); console.log('  ✓ ' + t.name); }
    catch (e) { failed++; console.error('  ✗ ' + t.name + '\n    ' + e.stack); }
  }
  console.log(tests.length - failed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})();
