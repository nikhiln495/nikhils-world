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
  const otherDoc = { ...doc, id: 'side' }, title = 'NW Brief conversations 2026-12';
  let stored = '', second = '', writes = 0, revision = 1, files = [], conflict = false, source = entries;
  const nwGFetch = async (url, opts) => {
    assert.ok(!opts?.signal?.aborted);
    if (url.includes('drive/v3')) {
      if (opts?.method) {
        assert.equal(opts.method, 'POST');
        assert.equal(JSON.parse(opts.body).parents[0], folder);
        files = [otherDoc, doc]; // a second device created its own Doc at the same time
        return { id: otherDoc.id };
      }
      return { files: decodeURIComponent(url).includes('NW Live Mirror') ? [dir] : files };
    }
    if (!opts?.method) {
      const body = url.includes('/paper?') ? stored : second;
      return { title, revisionId: String(revision), tabs: [{ tabId: 'one', documentTab: { body: { content: [
        { sectionBreak: {} }, { endIndex: body.length + 2, paragraph: { elements: [{ textRun: { content: body + '\n' } }] } }
      ] } } }] };
    }
    assert.match(url, /\/paper:batchUpdate$/); // never write to the duplicate
    const { writeControl, requests } = JSON.parse(opts.body);
    assert.equal(writeControl.requiredRevisionId, String(revision));
    if (conflict) throw Error('concurrent edit');
    if (stored) assert.deepEqual(requests[0].deleteContentRange.range, { tabId: 'one', startIndex: 1, endIndex: stored.length + 1 });
    stored = requests.at(-1).insertText.text;
    revision++; writes++;
  };
  let expire, readSource = async () => source, privateSource = [];
  const NWB = { brief:{} };
  const [sync, timed] = require('node:vm').runInNewContext(block[1] + drive[1].replace(/'[0-9a-f]{64}'/, "'" + hash + "'") + '\n;[nwbArchiveSync,nwbTimedArchive]', {
    nwbWhen: m => m.at, nwbPrivate: () => false, nwiCare_: () => '', nwGFetch, crypto, TextEncoder: require('node:util').TextEncoder,
    NWB, nwrRead: async () => ({ review: { events:privateSource } }), nwrMessages: events => events.map(e => e.message),
    NWL: { state: { rows: [] } }, window: { storage: { briefForArchive: () => readSource() } },
    AbortController, setTimeout(fn) { expire = fn; }, clearTimeout() {}
  });
  assert.equal(await sync(month), 'paper');
  files.reverse();
  assert.equal(await sync(month), 'paper');
  assert.equal(writes, 1);
  assert.ok(stored.includes(reply.text));
  source = [other];
  conflict = true; await assert.rejects(sync(month), /concurrent edit/); conflict = false;
  await sync(month);
  assert.equal(writes, 2);
  assert.ok(!stored.includes(reply.text));
  doc.shared = true; await assert.rejects(sync(month)); doc.shared = false;
  dir.shared = true; await assert.rejects(sync(month)); dir.shared = false;
  files = [doc, doc]; await assert.rejects(sync(month));
  files = [doc, { ...otherDoc, shared: true }]; await assert.rejects(sync(month));
  files = [doc, { ...otherDoc, appProperties: {} }]; await assert.rejects(sync(month));
  files = [doc, { ...otherDoc, id: 'aaa' }];
  assert.equal(await sync(month), 'paper'); // existing text wins over a lower blank ID
  second = stored;
  assert.equal(await sync(month), 'aaa'); // identical verified full copies can be read
  source = entries; await assert.rejects(sync(month)); // never make full copies diverge
  files = [doc]; await sync(month); files.push(otherDoc);
  await assert.rejects(sync(month)); // different verified copies
  files = [doc];
  readSource = async () => { dir.shared = true; return [other]; };
  await assert.rejects(sync(month)); dir.shared = false;
  let release;
  readSource = () => new Promise(resolve => { release = resolve; expire(); });
  await assert.rejects(timed(month), /timed out/);
  release([other]); await new Promise(resolve => setImmediate(resolve));
  readSource = async () => source;
  assert.equal(await timed(month), 'paper');
  assert.equal(writes, 3);
  NWB.brief.review = {row:2};
  const question = { ...me, id:'private-question',item:'gemini:test',reviewMonth:month,text:'  A second fold?  ' };
  const answer = { ...reply,id:'private-reply',item:question.item,reviewMonth:month,to:question.id,text:'Yes, along the crease.' };
  privateSource = [question,answer].map(message => ({ message }));
  await sync(month);
  assert.ok(stored.includes(question.text) && stored.includes(answer.text) && stored.includes(reply.text));
  source = [other];
  await sync(month);
  assert.ok(stored.includes(question.text) && stored.includes(answer.text) && !stored.includes(reply.text));
  privateSource = [];
  await assert.rejects(sync(month));
  assert.equal(writes,5,'a missing private thread cannot erase the archive');
  privateSource = [{ message:question }];
  stored += ' a manual edit'; await assert.rejects(sync(month));
  assert.equal(writes,5);
  console.log('Brief archive sync tests passed');
}
async function testRetry() {
  const jobs = [], events = [], cache = new Map(), NWB = { talk: { [month]: entries }, archive: {} };
  const window = { dispatchEvent(e) { events.push(e.type); } };
  const cacheToken = require('node:vm').runInNewContext(html.match(/const TOKEN_KEY = 'gdrive_token_v1'[\s\S]*?(?=\/\/ ══ NW-TOKEN-CACHE END)/)[0] + '\n;cacheToken', {
    window, Event, localStorage: { getItem: k => cache.get(k), setItem: (k, v) => cache.set(k, v) },
    nwGsiToken: async () => ({ access_token: 'fake' }), DRIVE_SCOPE: '', DRIVE_CLIENT_ID: ''
  });
  cacheToken('backup', 3600); await window.nwGoogle.connect();
  assert.deepEqual(events, ['nw-google-connected', 'nw-google-connected']);
  const schedule = require('node:vm').runInNewContext(html.match(/const nwbTimers =[\s\S]*?(?=function nwbRefreshArchive)/)[0] + '\n;nwbSchedule', {
    NWB, window, nwbEmit() {}, pOnline: () => true, clearTimeout() {},
    setTimeout(fn, delay) { jobs.push({ fn, delay }); return jobs.length; },
    nwbTimedArchive: async () => { throw Object.assign(new Error('slow'), { code: 'timeout' }); }
  });
  schedule(month);
  await jobs[0].fn();
  assert.equal(jobs[1].delay, 20000);
  await jobs[1].fn();
  assert.equal(jobs.length, 2);
  assert.equal(NWB.archive[month].state, 'blocked');
  console.log('Brief sign-in and bounded retry tests passed');
}
testSync().then(testRetry).catch(error => { console.error(error); process.exitCode = 1; });
