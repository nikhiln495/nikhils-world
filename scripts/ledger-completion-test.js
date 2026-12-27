// Run the real Ledger helpers over the in-memory Google fake. No browser or credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const G = require('./google-fake');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function part(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert(a >= 0 && b > a);
  return html.slice(a, b);
}
function setup() {
  const values = G.ledgerValues();
  // Last open step, with distinct prior values on every affected row.
  values[1][12] = 40888.25;
  values[1][17] = 4;
  values[2][0] = true;
  values[2][2] = G.LATER;
  const fake = G.makeGoogle({ sheet: { Ledger: values, Rules: G.RULES_ROWS } });
  const dev = new Map([['link', G.SHEET_ID]]);
  const state = { online: true, full: false, error: '', app: 0 };
  const ctx = vm.createContext({
    NW_DEV: { link: 'link', cache: 'cache', pending: 'pending' },
    nwDev: {
      get: (k, other) => dev.has(k) ? structuredClone(dev.get(k)) : other,
      set: (k, v) => { if (state.full && k === '__nw_ledger_undo') return false; dev.set(k, structuredClone(v)); return true; },
    },
    window: { nwGoogle: { token: () => 'test' }, nwShowBar: bar => { state.bar = bar; }, nwLog: action => action.run() },
    pRead: async () => ({ data: state.appDoc || { entries: [{ id: 'r1', text: state.edit || 'TEST entry' }] } }),
    pUpdate: async (key, empty, mutate) => (state.appDoc = mutate(structuredClone(state.appDoc))),
    pIsPrediction: () => false, nwIsWakeUp: () => false, pWhere: new WeakMap(),
    pMonthKey: () => '2026_12', pLocalISO: () => '2026-12-27', pTimeHM: () => '12:00', nw3Set: () => {},
    P_KEYS: { log: day => day, three: month => month },
    nwGoogleOnline: () => state.online, nwGErr: e => e.message,
    nwGFetch: async (url, options = {}) => {
      let result;
      await fake.handler({
        request: () => ({ method: () => options.method || 'GET', postDataJSON: () => JSON.parse(options.body || 'null'), headers: () => ({ authorization: 'Bearer TEST' }) }),
        fulfill: async ({ status, body }) => { assert.equal(status, 200); result = JSON.parse(body); },
      }, url);
      return result;
    },
  });
  vm.runInContext([
    part('const pFindEntry =', '// Keep the exact changes for Undo'),
    part('const pSameValue =', 'function pEditEntry('),
    part('const nwSheetId =', '// ── Ledger strip'),
    part('async function nwLedgerSend(', '// ── Part 2 (v4-A)'),
    part('// Ledger additions.', '// BUILD v4-A · PART 4'),
    part('function nwThreeAppend(', 'function nwThreeOffer('),
  ].join('\n'), ctx);
  const rows = ctx.nwParseLedger(values).rows;
  const op = ctx.nwMakeDoneOp(rows, rows[0], { actualMins: '9 mins' });
  async function mark(undo = false, changeId) {
    const linked = {};
    const ok = await ctx.nwLedgerToggleDone({ ...op, changeId }, undo, msg => state.error = msg, linked);
    if (!ok) return null;
    const saved = ctx.nwCompletionActions({ where: 'cloud', undo: async () => {
      if (state.failApp) throw Error('TEST log unavailable');
      state.app++;
      return 'cloud';
    } }, linked, 'TEST', [{ id: 'r1', text: 'TEST entry' }]);
    return { ...saved, changeId: linked.changeId };
  }
  const add = async change => {
    const result = await ctx.nwLedgerSend(change);
    assert.equal(result.ok, true, result.error);
    vm.runInContext('nwLedgerDoneBar',ctx)(change, result);
    return state.bar;
  };
  return { mark, state, fake, values, dev, ctx, op, add, pending: () => dev.get('pending') || [] };
}

async function test() {
  for (const text of ['DONE, sent', 'ALL DONE', 'All complete!', 'completed.']) {
    const { ctx, fake, state } = setup(), ledger = fake.sheets.Ledger;
    ledger[2][0] = false;
    const rows = ctx.nwParseLedger(ledger).rows, before = structuredClone(ledger);
    const op = ctx.nwReviewComment(rows, rows[0], text);
    const whole = text !== 'DONE, sent';
    assert.equal(op.kind, 'done');
    assert.equal(op.group?.length, whole ? 2 : undefined);
    assert.ok(ctx.nwOpPreview(op).lines.some(s => s.includes(text)));
    assert.equal(await ctx.nwLedgerToggleDone(op, false, e => state.error = e), true, state.error);
    assert.equal(ledger[1][0], true);
    assert.equal(ledger[2][0], whole);
    assert.equal(ledger[3][12], before[3][12]);
    assert.equal(ledger[4][0], false);
    assert.ok(ledger[1][15].startsWith(before[1][15]) && ledger[1][15].includes(text));
    assert.equal(fake.calls.filter(c => c.url.endsWith('values:batchUpdate')).length, 1);
    await state.bar.undo();
    assert.deepEqual(ledger, before);
  }
  {
    const { ctx, state, fake, pending } = setup(), ledger = fake.sheets.Ledger;
    ledger[2][0] = false;
    const rows = ctx.nwParseLedger(ledger).rows;
    for (const text of ['not all done', 'ALL DONE?', 'almost done', 'DONE, sent?', 'done, sent by Sam', 'complete the form', 'if all done', 'all done except one'])
      assert.equal(ctx.nwReviewComment(rows, rows[0], text).kind, 'comment', text);
    const op = ctx.nwReviewComment(rows, rows[0], 'ALL DONE');
    state.online = false;
    assert.ok(await ctx.nwLedgerToggleDone(op, false, e => state.error = e));
    assert.equal(pending().length, 1);
    assert.equal(state.bar.where, 'device-only');
    assert.equal(await ctx.nwLedgerToggleDone(ctx.nwMakeDoneOp(rows, rows[1]), false, e => state.error = e), false);
    assert.match(state.error, /pending task group/);
    assert.equal(pending().length, 1);
    state.online = true;
    ledger[2][6] = 'A different job';
    await assert.rejects(ctx.nwLedgerApply(pending()[0].op), /changed/);
    assert.equal(fake.writes.length, 0);
    await state.bar.undo();
    assert.equal(pending().length, 0);
  }
  {
    const { mark, fake, values, state } = setup();
    const done = await mark();
    assert.equal(fake.sheets.Ledger[1][0], true);
    assert.equal(fake.sheets.Ledger[1][17], '9 mins');
    assert.match(fake.sheets.Ledger[2][2], /DONE LOG/);
    const after = structuredClone(fake.sheets.Ledger);
    const undone = await mark(true, done.changeId);
    assert.deepEqual(fake.sheets.Ledger, values);
    await undone.undo();
    assert.deepEqual(fake.sheets.Ledger, after);
    assert.equal(state.app, 1);
  }
  {
    const { mark, fake, state } = setup();
    const done = await mark();
    fake.sheets.Ledger[2][2] = 'TEST moved independently';
    const newer = structuredClone(fake.sheets.Ledger);
    await assert.rejects(done.undo(), /cell changed/);
    assert.deepEqual(fake.sheets.Ledger, newer);
    assert.equal(state.app, 0);
  }
  {
    const { mark, fake, state } = setup();
    state.full = true;
    assert.equal(await mark(), null);
    assert.match(state.error, /previous Ledger cells/);
    assert.equal(fake.writes.length, 0);
  }
  {
    const { mark, fake, state } = setup();
    const done = await mark();
    state.edit = 'TEST another edit';
    await assert.rejects(done.undo(), /entry changed/);
    assert.equal(fake.sheets.Ledger[1][0], true);
    assert.equal(state.app, 0);
  }
  {
    const { mark, fake, state } = setup();
    const done = await mark();
    fake.formulas = { Ledger: structuredClone(fake.sheets.Ledger) };
    fake.formulas.Ledger[1][17] = '="9 mins"';
    await assert.rejects(done.undo(), /holds formulas/);
    assert.equal(fake.sheets.Ledger[1][0], true);
    assert.equal(state.app, 0);
  }
  {
    const { mark, fake, dev, state } = setup();
    const done = await mark();
    dev.set('link', 'TEST_OTHER_SHEET_123456789');
    await assert.rejects(done.undo(), /different Ledger/);
    assert.equal(fake.sheets.Ledger[1][0], true);
    assert.equal(state.app, 0);
  }
  {
    const { mark, fake, state, pending } = setup();
    state.online = false;
    const done = await mark();
    assert.equal(done.where, 'device-only');
    assert.equal(pending().length, 1);
    await done.undo();
    assert.equal(pending().length, 0);
    assert.equal(fake.writes.length, 0);
    assert.equal(state.app, 1);
  }
  {
    const { mark, fake, state, values } = setup();
    const done = await mark();
    state.failApp = true;
    await assert.rejects(done.undo(), /log unavailable/);
    assert.deepEqual(fake.sheets.Ledger, values);
    const writes = fake.writes.length;
    state.failApp = false;
    await Promise.all([done.undo(), done.undo()]);
    assert.equal(fake.writes.length, writes);
    assert.equal(state.app, 1);
  }
  {
    const { mark, fake, state } = setup();
    const first = await mark();
    const second = await mark(); // Already completed before this app action.
    const n = fake.writes.length;
    await second.undo();
    assert.equal(fake.writes.length, n);
    assert.equal(state.app, 1);
    await mark(true, first.changeId);
    await mark();
    await assert.rejects(first.undo(), /completion has changed/);
    assert.equal(fake.sheets.Ledger[1][0], true);
    assert.equal(state.app, 1);
  }
  {
    const { mark, state, pending, fake } = setup();
    const done = await mark();
    state.online = false;
    const undo = await mark(true, done.changeId);
    assert.equal(pending().length, 1);
    await undo.undo();
    assert.equal(pending().length, 0);
    assert.equal(fake.sheets.Ledger[1][0], true);
  }
  const parent = 'TEST renew pass';
  const task = { kind: 'task', parent, rows: ['Find the pass', 'Check the date'].map((s,i) => ({
    Parent_Task: parent, Step_Num: i + 1, Step_Action: s, Domain: 'Personal', Bucket: G.LATER,
  })) };
  {
    const { add, fake, values } = setup();
    const saved = await add(task);
    const sheet = fake.sheets.Ledger;
    assert.equal(sheet.length, values.length + 2);
    sheet.splice(2, 0, sheet.pop()); // row numbers change after the save
    await saved.undo();
    assert.deepEqual(sheet.filter(line => line.some(Boolean)), values);
  }
  {
    const { add, fake, state } = setup();
    const saved = await add(task);
    fake.sheets.Ledger.at(-1)[G.LEDGER_HEAD.indexOf('Comments')] = 'TEST later addition';
    const changed = structuredClone(fake.sheets.Ledger);
    await assert.rejects(saved.undo(), /changed/);
    assert.deepEqual(fake.sheets.Ledger, changed);
    await assert.rejects(add(task), /matching step/);
    assert.equal(state.bar, saved);
  }
  {
    const { add, op, fake } = setup(), comments = G.LEDGER_HEAD.indexOf('Comments');
    const previous = 'TEST earlier note';
    fake.sheets.Ledger[1][comments] = previous;
    const saved = await add({ ...op, kind: 'comment', line: 'TEST first line\nTEST second line' });
    fake.sheets.Ledger[1][comments] += '\nTEST later note';
    await saved.undo();
    assert.equal(fake.sheets.Ledger[1][comments], previous + '\nTEST later note');
    const newer = await add({ ...op, kind:'comment', line:'TEST current note' });
    fake.sheets.Ledger[1][comments] += ' with my edits';
    await assert.rejects(newer.undo(), /changed/);
    assert.match(fake.sheets.Ledger[1][comments], /my edits$/);
  }
  {
    const { state, add, pending, fake, ctx, dev } = setup();
    state.online = false;
    let cleared = false;
    const first = await add({ ...task, afterSave: () => { cleared = true; } });
    assert.ok(cleared); assert.equal(pending().length, 1);
    assert.equal(await first.undo(), 'device-only'); assert.equal(pending().length, 0);
    const second = await add(task);
    const queued = pending()[0];
    state.online = true;
    ctx.nwLedgerAddSent(queued.id, await ctx.nwLedgerApply(queued.op));
    dev.set('pending', []);
    assert.equal(fake.sheets.Ledger.at(-1)[G.LEDGER_HEAD.indexOf('Parent_Task')],parent);
    assert.equal(await second.undo(), 'cloud');
    assert.equal(fake.sheets.Ledger.at(-1).some(Boolean), false);
  }
  {
    const { ctx, op, fake } = setup();
    const step = { kind:'step', parent:op.parent, row:{ Step_Action:'TEST new step', Step_Num:2 } };
    const added = await ctx.nwLedgerAddStep(step);
    const domain = G.LEDGER_HEAD.indexOf('Domain');
    const saved = fake.sheets.Ledger.at(-1), original = saved[domain];
    saved[domain] = 'TEST newly edited';
    await assert.rejects(added.undo(), /changed/);
    assert.equal(saved[domain], 'TEST newly edited');
    saved[domain] = original;
    await added.undo(); assert.equal(saved.some(Boolean), false);
  }
  {
    const { ctx, state, fake, op, values } = setup();
    const linked = {}, entry = { id:'r1', u:1000, note:'TEST task' }, guard = [entry];
    state.appDoc = { entries:[entry] };
    assert.ok(await ctx.nwLedgerToggleDone(op, false, () => {}, linked));
    const actions = ctx.nwCompletionActions({ where:'cloud', undo: async () => {
      await ctx.pRemoveEntry('TEST', entry, guard[0]); return 'cloud';
    } }, linked, 'TEST', guard);
    await ctx.pAppendEntryNote('TEST', entry, 'TEST added via Saved', null, guard);
    assert.equal(state.appDoc.entries[0].myNote, 'TEST added via Saved');
    await actions.undo();
    assert.deepEqual(fake.sheets.Ledger, values);
    assert.equal(state.appDoc.entries.length, 0);
    state.appDoc = { entries:[{ ...entry, note:'TEST edited elsewhere' }] };
    await assert.rejects(ctx.pRemoveEntry('TEST', entry, entry), /changed/);
    assert.equal(state.appDoc.entries.length, 1);
  }
  {
    const { ctx, state } = setup();
    state.appDoc = { entries:[] };
    const saved = await ctx.nwThreeLog([{kind:'done',slot:'other'},{kind:'appreciate',slot:'other',text:'TEST appreciated'}], 'Done');
    state.appDoc = structuredClone(state.appDoc);
    state.appDoc.entries[1].text = 'TEST revised later';
    await assert.rejects(saved.undo(), /changed/);
    assert.equal(state.appDoc.entries.length, 2);
    state.appDoc.entries[1].text = 'TEST appreciated';
    await saved.undo(); assert.equal(state.appDoc.entries.length, 0);
  }
  console.log('Linked Ledger completion, retry, Undo, stale cells, notes, task and step additions and offline queue passed.');
}
if (require.main === module) test().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = test;
