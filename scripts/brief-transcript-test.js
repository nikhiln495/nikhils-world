'use strict';
const assert = require('node:assert/strict');
const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
const block = html.match(/\/\/ NW-TRANSCRIPT BEGIN([\s\S]*?)\/\/ NW-TRANSCRIPT END/);
assert.ok(block, 'Missing brief transcript renderer');
const [thread, archive] = require('node:vm').runInNewContext(block[1] + '\n;[nwbThreadText, nwbArchiveText]', {
  nwiCare_: () => '', nwbPrivate: t => /private:/i.test(String(t)), nwbWhen: m => m.happenedAt || m.at
});
const day = '2026-12-03', item = 'row:demo', month = '2026_12';
const me = { id: 'q', who: 'me', item, row: 17, t: 'Paper planes', day, at: day + 'T06:11:00.000Z',
  text: 'Can we fold it?\n  Twice?', edits: [{ text: 'OLD VERSION' }] };
const reply = { id: 'a', who: 'claude', item, to: 'q', day, at: day + 'T06:12:00.000Z',
  text: 'First fold.\n\nSecond fold.', msg: { text: 'UNSENT DRAFT' }, changes: [
    { do: 'task', value: 'Sketch' }, { do: 'step', value: 'Fold', go: me.at },
    { do: 'task', value: 'Fly', go: me.at, done: 'Made a task' }
  ] };
const other = { ...me, id: 'b', item: 'row:other', row: 29, text: 'Other exchange' };
const entries = [reply, other, me], row = { Step_Num: 'Step 3', row: 17 };
const text = thread(entries, item, row), all = archive(month, entries);
assert.equal(all, archive(month, [...entries].reverse()));
assert.match(text, /Step 3/);
assert.ok(!text.includes(other.text) && all.includes(other.text));
for (const out of [text, all]) {
  for (const word of [me.t, '17', 'Nikhil', 'Claude', me.text, reply.text, 'Suggested', 'Requested', 'Result', 'Made a task'])
    assert.ok(out.includes(word), 'Missing ' + word);
  assert.ok(out.indexOf(me.text) < out.indexOf(reply.text));
  assert.match(out, /\d{1,2}:\d{2}/);
  assert.doesNotMatch(out, /UNSENT DRAFT|OLD VERSION/);
}
for (const hidden of [{ work: true }, { quiet: true }, { moved: true }, { deleted: true }, { text: 'private: hush' }]) {
  const pair = [{ ...me, ...hidden }, reply];
  assert.equal(thread(pair, item), '', JSON.stringify(hidden));
  assert.doesNotMatch(archive(month, pair), /First fold|Can we fold|hush/);
}
for (const hidden of [{ to: 'missing' }, { to: other.id }, { deleted: true }, { text: 'private: hush' }]) {
  const pair = [me, other, { ...reply, ...hidden }];
  for (const out of [thread(pair, item), archive(month, pair)])
    assert.doesNotMatch(out, /First fold|hush|Made a task/);
}
console.log('Brief transcript tests passed');

const drive = html.match(/\/\/ NW-ARCHIVE BEGIN([\s\S]*?)\/\/ NW-ARCHIVE END/);
async function testSync() {
  const crypto = require('node:crypto').webcrypto;
  const folder = 'invented', hash = require('node:crypto').createHash('sha256').update(folder).digest('hex');
  const owned = { ownedByMe: true, shared: false, trashed: false, permissions: [{ type: 'user', role: 'owner' }] };
  const dir = { ...owned, id: folder, mimeType: 'application/vnd.google-apps.folder' };
  const doc = { ...owned, id: 'paper', mimeType: 'application/vnd.google-apps.document', parents: [folder], appProperties: { nwBriefArchive: month } };
  let stored = '', writes = 0, revision = 1, duplicate = false, conflict = false, source = entries;
  const nwGFetch = async (url, opts) => {
    if (url.includes('drive/v3')) return { files: decodeURIComponent(url).includes('NW Live Mirror') ? [dir] : duplicate ? [doc, doc] : [doc] };
    if (!opts) return { title: 'NW Brief conversations 2026-12', revisionId: String(revision), tabs: [{ tabId: 'one', documentTab: { body: { content: [
      { sectionBreak: {} }, { endIndex: stored.length + 2, paragraph: { elements: [{ textRun: { content: stored + '\n' } }] } }
    ] } } }] };
    const { writeControl, requests } = JSON.parse(opts.body);
    assert.equal(writeControl.requiredRevisionId, String(revision));
    if (conflict) throw Error('concurrent edit');
    if (stored) assert.deepEqual(requests[0].deleteContentRange.range, { tabId: 'one', startIndex: 1, endIndex: stored.length + 1 });
    stored = requests.at(-1).insertText.text;
    revision++; writes++;
  };
  const sync = require('node:vm').runInNewContext(block[1] + drive[1].replace(/'[0-9a-f]{64}'/, "'" + hash + "'") + '\n;nwbArchiveSync', {
    nwbWhen: m => m.at, nwbPrivate: () => false, nwiCare_: () => '', nwGFetch, crypto, TextEncoder: require('node:util').TextEncoder,
    NWL: { state: { rows: [] } }, window: { storage: { briefForArchive: async () => source } }
  });
  await sync(month); await sync(month);
  assert.equal(writes, 1);
  assert.ok(stored.includes(reply.text));
  source = [other];
  conflict = true; await assert.rejects(sync(month), /concurrent edit/); conflict = false;
  await sync(month);
  assert.equal(writes, 2);
  assert.ok(!stored.includes(reply.text));
  doc.shared = true; await assert.rejects(sync(month)); doc.shared = false;
  dir.shared = true; await assert.rejects(sync(month)); dir.shared = false;
  duplicate = true; await assert.rejects(sync(month)); duplicate = false;
  stored += ' a manual edit'; await assert.rejects(sync(month));
  assert.equal(writes, 2);
  console.log('Brief archive sync tests passed');
}
testSync().catch(error => { console.error(error); process.exitCode = 1; });
