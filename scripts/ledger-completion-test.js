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
    window: { nwGoogle: { token: () => 'test' } },
    pRead: async () => ({ data: { entries: [{ id: 'r1', text: state.edit || 'TEST entry' }] } }),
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
    part('const pSameValue =', 'function pEditEntry('),
    part('const nwSheetId =', '// ── Ledger strip'),
    part('async function nwLedgerSend(', '// ── Part 2 (v4-A)'),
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
  return { mark, state, fake, values, dev, pending: () => dev.get('pending') || [] };
}

async function test() {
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
  console.log('Linked Ledger completion, retry, Undo, stale cells and offline queue passed.');
}
if (require.main === module) test().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = test;
