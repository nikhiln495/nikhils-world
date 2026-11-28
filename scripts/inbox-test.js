// Checks for tools/inbox/*.gs (the "NW Inbox" Apps Script project): voice memos to text through the Cloud Run worker
// (faked here: it answers from env.worker), Fireflies transcripts to Drive. The .gs files run in a Node sandbox with DriveApp, DocumentApp, SpreadsheetApp,
// UrlFetchApp, PropertiesService, LockService, ScriptApp, Session and Utilities mocked. No real network, no real Google.
// Run: NODE_PATH=$(npm root -g) node scripts/inbox-test.js [all]
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const eq = (a, b, label) => { const same = JSON.stringify(a) === JSON.stringify(b); ok(same, label); if (!same) console.log('    got     ', JSON.stringify(a), '\n    expected', JSON.stringify(b)); };

const DIR = path.join(__dirname, '..', 'tools', 'inbox');
const SRC = fs.readdirSync(DIR).filter(f => f.endsWith('.gs')).sort().map(f => ({ f, s: fs.readFileSync(path.join(DIR, f), 'utf8') }));
const DOC = 'application/vnd.google-apps.document', SHEET = 'application/vnd.google-apps.spreadsheet';
const DAY = 86400000;

// ── time zone helpers (same patterns Utilities.formatDate gets in the scripts) ──
function parts(date, tz) {
  const o = {};
  new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short' })
    .formatToParts(date).forEach(p => { o[p.type] = p.value; });
  return o;
}
function fmt(date, tz, pattern) {
  const p = parts(date, tz), n2 = (x) => ('0' + x).slice(-2);
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const mi = MON.indexOf(p.month), h = Number(p.hour);
  const map = { yyyy: p.year, MMMM: p.month, MMM: p.month.slice(0, 3), MM: n2(mi + 1), EEEE: p.weekday, EEE: p.weekday.slice(0, 3), dd: n2(p.day), d: String(Number(p.day)), HH: n2(h), h: String(h % 12 || 12), mm: p.minute, ss: p.second, a: h < 12 ? 'AM' : 'PM', z: p.timeZoneName };
  return pattern.replace(/yyyy|MMMM|MMM|MM|EEEE|EEE|dd|d|HH|h|mm|ss|a|z/g, t => map[t]);
}
function parseLocal(str, tz) { // 'yyyy-MM-dd HH:mm:ss' or 'yyyy-MM-dd' in tz
  const m = /(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?/.exec(str);
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  const off = (t) => { const p = parts(new Date(t), tz); return Date.UTC(+p.year, new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'numeric' }).format(new Date(t)) - 1, +p.day, Number(p.hour), +p.minute, +p.second) - Math.floor(t / 1000) * 1000; };
  let t = guess - off(guess); t = guess - off(t);
  return new Date(t);
}

// ── the sandbox ──
function makeEnv(opts = {}) {
  const log = { fetches: [], sleeps: [], triggers: [], logs: [] };
  const props = Object.assign({}, opts.props || {});
  let n = 1;
  const drive = { files: {}, folders: { root: { id: 'root', name: 'My Drive', parent: null } } };
  const tz = () => props.TIME_ZONE || 'America/Anchorage';

  const mkIter = (arr) => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
  function folderObj(rec) {
    return {
      getId: () => rec.id, getName: () => rec.name, isTrashed: () => false,
      getFiles: () => mkIter(Object.values(drive.files).filter(f => f.parent === rec.id).map(fileObj)),
      getFolders: () => mkIter(Object.values(drive.folders).filter(f => f.parent === rec.id).map(folderObj)),
      getFoldersByName: (nm) => mkIter(Object.values(drive.folders).filter(f => f.parent === rec.id && f.name === nm).map(folderObj)),
      createFolder: (nm) => { const r = { id: 'fo' + n++, name: nm, parent: rec.id }; drive.folders[r.id] = r; return folderObj(r); },
    };
  }
  function fileObj(rec) {
    return {
      getId: () => rec.id, getName: () => rec.name, getMimeType: () => rec.mime, getSize: () => rec.size || 0,
      getLastUpdated: () => rec.updated || new Date('2026-11-03T20:00:00Z'), getDescription: () => rec.desc || '',
      getDateCreated: () => rec.created || rec.updated || new Date('2026-11-03T20:00:00Z'), isTrashed: () => false,
      setDescription: (d) => { rec.desc = d; }, moveTo: (fo) => { rec.parent = fo.getId(); },
      getOwner: () => ({ getEmail: () => rec.owner || 'me@x.com' }),
      getBlob: () => ({ getBytes: () => Array.from(Buffer.alloc(rec.size || 0)) }),
      _rec: rec,
    };
  }
  const addFile = (rec) => { rec.id = rec.id || 'fi' + n++; rec.parent = rec.parent || 'root'; drive.files[rec.id] = rec; return rec; };
  const DriveApp = {
    getFolderById: (id) => folderObj(drive.folders[id]),
    getFoldersByName: (nm) => mkIter(Object.values(drive.folders).filter(f => f.name === nm && f.id !== 'root').map(folderObj)),
    createFolder: (nm) => { const r = { id: 'fo' + n++, name: nm, parent: 'root' }; drive.folders[r.id] = r; return folderObj(r); },
    getFilesByName: (nm) => mkIter(Object.values(drive.files).filter(f => f.name === nm).map(fileObj)),
    getFileById: (id) => fileObj(drive.files[id]),
  };

  // Docs
  const docs = {};
  function paraObj(r) {
    const p = {
      _r: r,
      getText: () => r.text, setText: (t) => { r.text = t; return p; }, asParagraph: () => p,
      getHeading: () => r.heading, setHeading: (h) => { r.heading = h; return p; },
      getAttributes: () => Object.assign({}, r.attrs), setAttributes: (a) => { r.attrs = Object.assign({}, a); return p; },
      removeFromParent: () => { const d = r.doc; d.children = d.children.filter(c => c !== r); },
    };
    return p;
  }
  function docObj(d) {
    const wrap = (r) => (r._w = r._w || paraObj(r));
    const mk = (text, hr) => ({ text, heading: 'NORMAL', attrs: {}, hr: !!hr, doc: d });
    const body = {
      getParagraphs: () => d.children.map(wrap),
      getNumChildren: () => d.children.length,
      getChildIndex: (p) => d.children.indexOf(p._r),
      insertParagraph: (i, t) => { const r = mk(t); d.children.splice(i, 0, r); return wrap(r); },
      appendParagraph: (t) => { const r = mk(t); d.children.push(r); return wrap(r); },
      insertHorizontalRule: (i) => { const r = mk('', true); d.children.splice(i, 0, r); return wrap(r); },
      getText: () => d.children.map(c => c.text).join('\n'),
      findText: (pattern) => { const re = new RegExp(pattern); const r = d.children.find(c => re.test(c.text)); return r ? { getElement: () => ({ getParent: () => wrap(r) }) } : null; },
      setText: (t) => { d.children = t.split('\n').map(x => mk(x)); },
    };
    return { getId: () => d.id, getName: () => d.name, getBody: () => body, saveAndClose: () => {}, _d: d };
  }
  const newDoc = (name, lines, extra = {}) => {
    const d = { id: 'doc' + n++, name, children: [] };
    d.children = (lines && lines.length ? lines : ['']).map(l => (typeof l === 'string' ? { text: l, heading: 'NORMAL', attrs: {}, doc: d } : Object.assign({ attrs: {}, doc: d }, l)));
    docs[d.id] = d;
    addFile(Object.assign({ id: d.id, name, mime: DOC }, extra));
    return d;
  };
  const DocumentApp = {
    ParagraphHeading: { NORMAL: 'NORMAL', HEADING1: 'HEADING1' },
    openById: (id) => { if (!docs[id]) throw new Error('no doc ' + id); return docObj(docs[id]); },
    create: (name) => docObj(newDoc(name, [''])),
  };

  // Sheets
  const sheets = {};
  const SpreadsheetApp = {
    create: (name) => { const id = 'sh' + n++; sheets[id] = { rows: [] }; addFile({ id, name, mime: SHEET }); return { getId: () => id, getSheets: () => [{ appendRow: (r) => sheets[id].rows.push(r) }] }; },
    openById: (id) => { if (!sheets[id]) throw new Error('no sheet'); return { getId: () => id, getSheets: () => [{ appendRow: (r) => sheets[id].rows.push(r) }] }; },
  };

  // Web calls: tests set env.route(call) -> { code, body, headers, bytes }
  const env = { route: null, vertexQueue: [], log };
  const UrlFetchApp = {
    fetch: (url, o = {}) => {
      const call = { url, method: (o.method || 'get').toLowerCase(), headers: o.headers || {}, payload: o.payload, body: null };
      if (typeof o.payload === 'string') { try { call.body = JSON.parse(o.payload); } catch (e) { /* not json */ } }
      log.fetches.push(call);
      const r = (env.route && env.route(call)) || { code: 404, body: 'no route' };
      return {
        getResponseCode: () => r.code, getContentText: () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)),
        getHeaders: () => r.headers || {}, getContent: () => Array.from(r.bytes || []),
      };
    },
  };

  // opts.now pins the scripts' clock (the rolling doc keeps only the last 7 days, so a test about Nov 3 needs Nov 3's clock).
  let SDate = Date;
  if (opts.now) {
    const fixed = Date.parse(opts.now), start = Date.now();
    SDate = class extends Date { constructor(...a) { if (a.length === 0) super(fixed + (Date.now() - start)); else super(...a); } static now() { return fixed + (Date.now() - start); } };
  }
  const ctx = {
    console, Date: SDate, JSON, isFinite, Buffer, Math, Object, Array, String, Number, Error, RegExp, Promise,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: (k) => { delete props[k]; },
      getProperties: () => Object.assign({}, props),
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => env.lockOk !== false, releaseLock: () => {} }) },
    ScriptApp: {
      getOAuthToken: () => 'gas-token', getProjectTriggers: () => log.triggers.slice(), deleteTrigger: (t) => { log.triggers = log.triggers.filter(x => x !== t); },
      newTrigger: (fn) => ({ timeBased: () => { const spec = { fn }; const b = { everyMinutes: (m) => { spec.minutes = m; return b; }, everyHours: (h) => { spec.hours = h; return b; }, create: () => { const t = Object.assign({ getHandlerFunction: () => fn }, spec); log.triggers.push(t); return t; } }; return b; } }),
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'me@x.com' }) },
    Logger: { log: (s) => log.logs.push(s) },
    Utilities: {
      formatDate: (d, z, p) => fmt(d, z, p), parseDate: (s, z) => parseLocal(s, z), sleep: (ms) => log.sleeps.push(ms),
      base64Encode: (b) => Buffer.from(b).toString('base64'),
      newBlob: (t) => ({ getBytes: () => Array.from(Buffer.from(String(t))) }),
      computeDigest: (alg, s) => Array.from(require('crypto').createHash('sha256').update(String(s)).digest()).map(b => (b > 127 ? b - 256 : b)),
      DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
    },
    DriveApp, DocumentApp, SpreadsheetApp, UrlFetchApp,
  };
  vm.createContext(ctx);
  SRC.forEach(({ f, s }) => vm.runInContext(s, ctx, { filename: f }));
  Object.assign(env, { ctx, props, drive, docs, sheets, addFile, newDoc, DriveApp, fmt: (d, p) => fmt(d, tz(), p) });
  env.run = (fn) => vm.runInContext(fn + '()', ctx);
  env.logRows = () => Object.values(sheets).flatMap(s => s.rows);
  env.paras = (d) => d.children.map(c => c.text);
  return env;
}

// ── The live voice pipeline (since Nov 11): audio is uploaded to the worker bucket, a Cloud Run job transcribes it, and
// the next run writes the result. The fake below is the bucket, the job and Drive's ranged reads in one route.
const AUTO_DOC = '18IPx6CCBQF9otXvNJt7fbMQ5bNfDSFwcuvey_II6Rxs';
const ROLLING = "Nikhil's World — Voice, last 7 days";
function cloudEnv(opts = {}) {
  const env = makeEnv({ now: opts.now || '2026-11-15T18:00:00Z', props: Object.assign({ TRANSCRIPTS_DOC_ID: AUTO_DOC, WORKER_BUCKET: 'test-worker-bucket', CLOUD_RUN_JOB: 'test-job', CLOUD_RUN_REGION: 'us-central1' }, opts.props || {}) });
  // The automatic-transcript doc has the pinned id; the rolling doc and the month's Brain Dump are test docs.
  env.docs[AUTO_DOC] = { id: AUTO_DOC, name: 'NW Inbox — Automatic Voice Memo Transcripts', children: [] };
  env.docs[AUTO_DOC].children = [{ text: '', heading: 'NORMAL', attrs: {}, doc: env.docs[AUTO_DOC] }];
  env.addFile({ id: AUTO_DOC, name: 'NW Inbox — Automatic Voice Memo Transcripts', mime: DOC });
  env.bd = env.newDoc('Brain Dump Nov 2026', [{ text: 'Saturday, Nov 14, 2026', heading: 'HEADING1' }, 'older line (from Nikhil\'s World, 9:00 PM)']);
  const inbox = env.DriveApp.createFolder("Nikhil's World Voice Inbox");
  env.inbox = inbox; env.done = inbox.createFolder('Done'); env.problem = inbox.createFolder('Problem');
  if (!env.props.VOICE_INBOX_FOLDER_ID) env.props.VOICE_INBOX_FOLDER_ID = inbox.getId();
  env.worker = {};      // source file id -> { text, seconds } (what the fake job "hears")
  env.objects = {};     // bucket object name -> { size, generation, json }
  env.jobs = [];
  env.route = (c) => {
    let m;
    if ((m = /^https:\/\/storage\.googleapis\.com\/upload\/storage\/v1\/b\/[^/]+\/o\?uploadType=resumable&name=(.+)$/.exec(c.url))) return { code: 200, body: '', headers: { Location: 'https://upload.test/' + m[1] } };
    if ((m = /^https:\/\/upload\.test\/(.+)$/.exec(c.url))) { const name = decodeURIComponent(m[1]); const total = Number(/\/(\d+)$/.exec(c.headers['Content-Range'])[1]); env.objects[name] = { size: total, generation: 'g1' }; return { code: 200, body: '{}' }; }
    if (/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\//.test(c.url)) return { code: 200, body: '', bytes: [1, 2, 3] };
    if ((m = /^https:\/\/storage\.googleapis\.com\/upload\/storage\/v1\/b\/[^/]+\/o\?uploadType=media&name=(.+)$/.exec(c.url))) { env.objects[decodeURIComponent(m[1])] = { json: c.body }; return { code: 200, body: '{}' }; }
    if ((m = /^https:\/\/storage\.googleapis\.com\/storage\/v1\/b\/[^/]+\/o\/([^?]+)(\?alt=media)?$/.exec(c.url))) {
      const o = env.objects[decodeURIComponent(m[1])];
      if (!o) return { code: 404, body: '' };
      return m[2] ? { code: 200, body: o.json } : { code: 200, body: { size: String(o.size), generation: o.generation } };
    }
    if (/^https:\/\/run\.googleapis\.com\/v2\/.+:run$/.test(c.url)) {
      const key = c.body.overrides.containerOverrides[0].env[0].value;
      const req = env.objects['jobs/' + key + '/request.json'].json;
      env.jobs.push(req);
      const w = env.worker[req.source_id];
      if (w) env.objects['jobs/' + key + '/result.json'] = { json: { status: 'complete', pipeline: 'nw-cloud-v1', source_id: req.source_id, source_generation: req.source_generation, intervals_verified: true, completed_sections: 1, expected_sections: 1, text: w.text, duration_seconds: w.seconds } };
      return { code: 200, body: { name: 'op-' + env.jobs.length } };
    }
    return { code: 404, body: 'no route ' + c.url };
  };
  env.addAudio = (name, text, seconds, extra = {}) => { const rec = env.addFile(Object.assign({ name, mime: 'audio/x-m4a', size: 4000, parent: inbox.getId(), updated: new Date('2026-11-15T10:00:00Z') }, extra)); env.worker[rec.id] = { text, seconds }; return rec; };
  // The bridge keeps at most two jobs in flight, so run until nothing is waiting (at most 8 runs).
  env.twoRuns = () => { for (let i = 0; i < 8; i++) { env.run('runVoiceInbox'); if (!Object.keys(env.props).some(k => k.startsWith('NWI_CLOUD_')) && i > 0) break; } };
  env.auto = () => env.docs[AUTO_DOC].children.map(c => c.text).filter(Boolean);
  env.bdTexts = () => env.bd.children.map(c => c.text);
  return env;
}
// Recly names: "<UTC stamp>Z_<title>_p001.m4a".
const RECLY_A = '20261115T113900Z_Walk_home_p001.m4a', RECLY_B = '20261115T113900Z_Walk_home_p002.m4a'; // 2:39 AM in Anchorage
const where = (env, rec) => env.drive.folders[rec.parent].name;
const texts = (d) => d.children.map(c => c.text);
const emptyCount = (d) => d.children.filter(c => !c.text && !c.hr).length;
const isSubsequence = (small, big) => { let i = 0; for (const x of big) if (i < small.length && x === small[i]) i++; return i === small.length; };

// ── Part 1 ──
function part1() {
  console.log('\n[V1. Voice: one header line per memo; parts of one recording are one entry]');
  {
    const env = cloudEnv();
    const a = env.addAudio(RECLY_A, 'First part of the walk.', 300);
    const b = env.addAudio(RECLY_B, 'Second part of the walk.', 137);
    env.run('runVoiceInbox');
    ok(env.jobs.length === 2 && env.jobs.every(j => j.prompt && /Speaker 1:/.test(j.prompt) && /Never guess a name/.test(j.prompt) && /that was Corky/.test(j.prompt)), 'each job carries the speaker rule (Speaker 1:, names only when the recording says them, never guessed)');
    env.run('runVoiceInbox');
    const auto = env.auto();
    ok(auto[0] === 'Sun, Nov 15, 2026', 'the day heading as before');
    const entries = auto.filter(x => x.startsWith('(voice memo, '));
    ok(entries.length === 1, 'a two-part recording makes one entry → ' + entries.length);
    const lines = auto[1].split('\n');
    eq(lines[0], '(voice memo, 2:39 AM, 5 min 0 s, automatic draft, speakers as heard)', 'one header line: time, length, automatic draft, speakers as heard');
    ok(!/Automatic draft —|auto-transcribed from/.test(auto.join('\n')), 'the old extra header lines are gone');
    ok(lines[1] === 'First part of the walk.' && /Source audio: .*\/d\/fi\d+\/view$/.test(lines[2]), 'its text, then its source line');
    ok(auto[2].startsWith('(continued, part 2, 2 min 17 s)\nSecond part of the walk.') && auto[2].endsWith('/d/' + b.id + '/view'), 'part 2 goes directly under it, as a continuation');
    ok(env.logRows().filter(r => /cloud draft saved/.test(r[5])).length === 2, 'both parts are logged as saved');
    // A part that arrives later still goes under the same entry.
    const c = env.addAudio('20261115T113900Z_Walk_home_p003.m4a', 'Third part, later.', 20);
    env.twoRuns();
    const auto2 = env.auto();
    ok(auto2.filter(x => x.startsWith('(voice memo, ')).length === 1 && auto2[3].startsWith('(continued, part 3, 20 s)') && auto2[3].endsWith('/d/' + c.id + '/view'), 'a part that arrives later goes under the same entry, after part 2');
    env.twoRuns();
    ok(env.auto().length === auto2.length, 'running again writes nothing twice');
  }

  console.log('\n[V2. Voice: empties are skipped and logged]');
  {
    const env = cloudEnv();
    const one = env.addAudio('20261115 022200-AB12.m4a', 'Hello.', 1);
    const mute = env.addAudio('20261115 022500-CD34.m4a', '[No intelligible speech]', 40);
    const mute2 = env.addAudio('20261115 022600-EF56.m4a', 'Speaker 1: [inaudible]\nSpeaker 2: [inaudible]', 12);
    env.twoRuns();
    ok(env.auto().filter(x => x.startsWith('(voice memo, ')).length === 0, 'a 1-second memo and memos with no intelligible speech make no entry');
    const rows = env.logRows().filter(r => /skipped: under 3 seconds or no intelligible speech/.test(r[5])).map(r => r[1]);
    ok(rows.includes(one.name) && rows.includes(mute.name) && rows.includes(mute2.name), 'each is logged in the log sheet → ' + JSON.stringify(rows));
    ok(where(env, one) === 'Done' && /Skipped: under 3 seconds/.test(one.desc), 'the file is marked and moved to Done, so it is not tried again');
  }

  console.log('\n[V3. Voice: every memo reaches the Brain Dump (tagged with its tag), except work]');
  {
    const env = cloudEnv();
    env.addAudio('20261115 023900-T1.m4a', 'Task, email Dr. Shobha about Thursday.', 9);
    env.addAudio('20261115 024500-T2.m4a', 'Speaker 1: Note, we decided to walk instead of drive.\nSpeaker 2: And we leave at four.', 30);
    env.addAudio('20261115 025000-T3.m4a', 'Just thinking out loud about dinner.', 15);
    env.addAudio('20261115 025500-T4.m4a', 'Work, send the survey reminder.', 6);
    env.twoRuns();
    const bd = env.bdTexts();
    ok(bd[0] === 'Sunday, Nov 15, 2026' && env.bd.children[0].heading === 'HEADING1' && bd.includes('Saturday, Nov 14, 2026'), "a new day heading in the app's format (Sunday, Nov 15, 2026) at the top; older text kept");
    const task = bd.filter(x => /^task: /.test(x));
    eq(task, ['task: email Dr. Shobha about Thursday. (voice, 2:39 AM)'], 'a memo starting "task" makes one Brain Dump paragraph, the tag in front, ending (voice, 2:39 AM)');
    const note = bd.filter(x => /^note:/.test(x));
    eq(note, ['note:\nNikhil: we decided to walk instead of drive.\nSpeaker 2: And we leave at four. (voice, 2:45 AM)'], 'a two-speaker tagged memo makes one paragraph with both speaker labels on their own lines; the one who says the tag word is Nikhil');
    ok(env.auto().some(x => /\nNikhil: Note, we decided to walk instead of drive\.\nSpeaker 2: And we leave at four\./.test(x)), 'the transcript doc says Nikhil too');
    eq(bd.filter(x => /dinner/.test(x)), ['Just thinking out loud about dinner. (voice, 2:50 AM)'], 'an untagged memo goes into the Brain Dump too, as said, with no tag (Nov 16)');
    ok(env.auto().some(x => /dinner/.test(x)), '...and stays in the transcript doc');
    ok(!bd.some(x => /survey reminder/.test(x)), 'a memo starting "work" does not go to the Brain Dump');
    // The worker may number him second: he is still Nikhil, and the others are Speaker 2, Speaker 3 in the order they speak.
    const e3 = cloudEnv();
    e3.addAudio('20261115 030000-T5.m4a', 'Speaker 2: Joy, Corky made soup.\nSpeaker 1: It was the lentil one.\nSpeaker 3: I helped.\nSpeaker 1: She did.', 20);
    e3.addAudio('20261115 030500-T6.m4a', 'Speaker 1: So what about dinner?\nSpeaker 2: Not sure yet.', 10);
    e3.twoRuns();
    eq(e3.bdTexts().filter(x => /^joy:/.test(x)), ['joy:\nNikhil: Corky made soup.\nSpeaker 2: It was the lentil one.\nSpeaker 3: I helped.\nSpeaker 2: She did. (voice, 3:00 AM)'], 'the tag speaker is Nikhil wherever the worker numbered him; the others are Speaker 2, Speaker 3');
    ok(e3.auto().some(x => /Speaker 1: So what about dinner\?/.test(x)) && !e3.auto().some(x => /Nikhil: So what/.test(x)), 'an untagged memo keeps the worker\'s labels');
    eq(e3.bdTexts().filter(x => /dinner/.test(x)), ['Speaker 1: So what about dinner?\nSpeaker 2: Not sure yet. (voice, 3:05 AM)'], 'an untagged two-speaker memo goes into the Brain Dump with its labels on their own lines');
    ok(/label the person who says that first word "Nikhil:"/.test(e3.jobs[0].prompt), 'the rule sent with each job says so');
    env.twoRuns();
    ok(env.bdTexts().filter(x => /^task: /.test(x)).length === 1, 'running again adds nothing to the Brain Dump');
    const env2 = cloudEnv();
    env2.bd.name = 'Brain Dump Oct 2026'; env2.drive.files[env2.bd.id].name = 'Brain Dump Oct 2026';
    env2.addAudio('20261115 023900-T1.m4a', 'Task, call the bank.', 5);
    env2.twoRuns();
    ok(env2.auto().some(x => /call the bank/.test(x)) && env2.logRows().some(r => /Brain Dump not updated: no doc named "Brain Dump Nov 2026"/.test(r[5])), "no Brain Dump doc for this month: the transcript is still written and the log says why");
  }

  console.log('\n[V4. Time zone by date (TZ_SCHEDULE)]');
  {
    const sched = JSON.stringify([{ from: '2026-12-16', tz: 'Asia/Kolkata' }, { from: '2027-03-06', tz: 'America/Anchorage' }]);
    const tzAt = (now) => { const e = makeEnv({ now, props: { TZ_SCHEDULE: sched } }); return e.run('nwiTz_'); };
    ok(tzAt('2026-11-15T18:00:00Z') === 'America/Anchorage', 'before Dec 16: TIME_ZONE (America/Anchorage)');
    ok(tzAt('2026-12-20T06:00:00Z') === 'Asia/Kolkata', 'from Dec 16: Asia/Kolkata');
    ok(tzAt('2027-03-10T06:00:00Z') === 'America/Anchorage', 'from Mar 6: America/Anchorage again');
    const bad = makeEnv({ props: { TZ_SCHEDULE: 'not json', TIME_ZONE: 'Asia/Kolkata' } });
    ok(bad.run('nwiTz_') === 'Asia/Kolkata', 'an unreadable schedule falls back to TIME_ZONE');
    const env = cloudEnv({ now: '2026-12-20T06:00:00Z', props: { TZ_SCHEDULE: sched } });
    env.addAudio('20261220 093000-IN1.m4a', 'Task, buy a SIM card.', 8, { updated: new Date('2026-12-20T05:00:00Z') });
    env.bd.name = 'Brain Dump Dec 2026'; env.drive.files[env.bd.id].name = 'Brain Dump Dec 2026';
    env.twoRuns();
    ok(env.auto()[1].startsWith('(voice memo, 9:30 AM,') && env.bdTexts()[0] === 'Sunday, Dec 20, 2026', 'in India the memo name and the headings use Asia/Kolkata time');
  }

  console.log('\n[V5. installCloudInbox leaves ENABLE_FIREFLIES and ENABLE_ACOUSTIC_NOTES alone]');
  {
    const env = cloudEnv({ props: { ENABLE_FIREFLIES: 'true', ENABLE_ACOUSTIC_NOTES: 'true', VOICE_INBOX_FOLDER_ID: '1eK3WUc2Xzms-BryXZOnI4JPbZkJVmSVl', RECLY_ROOT_FOLDER_ID: '1b1150ALWKLMQssqBl-biUAZS4O7sA_7z' } });
    env.drive.folders['1eK3WUc2Xzms-BryXZOnI4JPbZkJVmSVl'] = { id: '1eK3WUc2Xzms-BryXZOnI4JPbZkJVmSVl', name: "Nikhil's World Voice Inbox", parent: 'root' };
    env.drive.folders['1b1150ALWKLMQssqBl-biUAZS4O7sA_7z'] = { id: '1b1150ALWKLMQssqBl-biUAZS4O7sA_7z', name: 'Recly', parent: 'root' };
    const r = env.route;
    env.route = (c) => (/run\.googleapis\.com\/v2\/.+\/jobs\/[^:]+$/.test(c.url) || /storage\/v1\/b\/[^/]+$/.test(c.url) ? { code: 200, body: '{}' } : r(c));
    let err = null;
    try { env.run('installCloudInbox'); } catch (e) { err = e; }
    ok(!err, 'installCloudInbox runs → ' + (err && err.message));
    ok(env.props.ENABLE_FIREFLIES === 'true' && env.props.ENABLE_ACOUSTIC_NOTES === 'true', 'it leaves ENABLE_FIREFLIES and ENABLE_ACOUSTIC_NOTES as they were');
    ok(env.log.triggers.some(t => t.getHandlerFunction() === 'runFireflies'), 'so the Fireflies timer stays installed');
    const fresh = cloudEnv({ props: { VOICE_INBOX_FOLDER_ID: '1eK3WUc2Xzms-BryXZOnI4JPbZkJVmSVl' } });
    fresh.drive.folders['1eK3WUc2Xzms-BryXZOnI4JPbZkJVmSVl'] = { id: '1eK3WUc2Xzms-BryXZOnI4JPbZkJVmSVl', name: "Nikhil's World Voice Inbox", parent: 'root' };
    fresh.drive.folders['1b1150ALWKLMQssqBl-biUAZS4O7sA_7z'] = { id: '1b1150ALWKLMQssqBl-biUAZS4O7sA_7z', name: 'Recly', parent: 'root' };
    const r2 = fresh.route;
    fresh.route = (c) => (/run\.googleapis\.com\/v2\/.+\/jobs\/[^:]+$/.test(c.url) || /storage\/v1\/b\/[^/]+$/.test(c.url) ? { code: 200, body: '{}' } : r2(c));
    fresh.run('installCloudInbox');
    ok(fresh.props.ENABLE_FIREFLIES === 'false' && fresh.props.ENABLE_ACOUSTIC_NOTES === 'false', 'when they were never set, it sets both to false as before');
  }

  console.log('\n[V6. No keys in the project files]');
  {
    const all = SRC.map(x => x.s).join('\n');
    ok(!/AIza[0-9A-Za-z_-]{20,}|-----BEGIN|"private_key"|FIREFLIES_API_KEY\s*[:=]\s*['"][^'"]{8,}/.test(all), 'no API key, private key or service-account file in tools/inbox');
  }
}

// ── Sorting what a memo says into Nikhil's World (Sort.gs, Nov 27) ──
// A fake Firestore (appdata docs with updateTime preconditions) and a fake Gemini that answers with env.sortAnswer.
const FS_RE = /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/nikhils-world\/databases\/\(default\)\/documents\/appdata\/([^?]+)(\?(.*))?$/;
const GEM_RE = /^https:\/\/aiplatform\.googleapis\.com\/v1\/projects\/nikhils-world\/locations\/global\/publishers\/google\/models\/([^:]+):generateContent$/;
function sortEnv(opts = {}) {
  const env = cloudEnv({ now: opts.now || '2026-11-27T02:00:00Z', props: opts.props });
  env.fs = {}; env.fsWrites = []; env.gemCalls = []; env.fsTick = 0;
  env.fsPut = (id, value, extra = {}) => { env.fs[id] = { fields: Object.assign({ key: { stringValue: id }, value: { stringValue: JSON.stringify(value) }, updatedAt: { timestampValue: '2026-11-20T00:00:00Z' } }, extra), updateTime: 't' + (++env.fsTick) }; };
  env.fsVal = (id) => env.fs[id] && JSON.parse(env.fs[id].fields.value.stringValue);
  const cloud = env.route;
  env.route = (c) => {
    let m;
    if ((m = FS_RE.exec(c.url))) {
      const id = decodeURIComponent(m[1]), q = new URLSearchParams(m[3] || ''), doc = env.fs[id];
      if (c.method === 'get') return doc ? { code: 200, body: { name: id, fields: doc.fields, updateTime: doc.updateTime } } : { code: 404, body: { error: { status: 'NOT_FOUND' } } };
      if (c.method === 'patch') {
        if (env.fsFail && env.fsFail(id, c)) return { code: 400, body: { error: { status: 'FAILED_PRECONDITION', message: 'changed' } } };
        if (q.get('currentDocument.exists') === 'false' && doc) return { code: 409, body: { error: { status: 'ALREADY_EXISTS' } } };
        if (q.get('currentDocument.updateTime') && (!doc || doc.updateTime !== q.get('currentDocument.updateTime'))) return { code: 400, body: { error: { status: 'FAILED_PRECONDITION' } } };
        env.fs[id] = { fields: Object.assign({}, doc ? doc.fields : {}, c.body.fields), updateTime: 't' + (++env.fsTick) };
        env.fsWrites.push({ id, mask: q.getAll('updateMask.fieldPaths'), auth: c.headers.Authorization });
        return { code: 200, body: { name: id, updateTime: env.fs[id].updateTime } };
      }
    }
    if ((m = GEM_RE.exec(c.url))) {
      env.gemCalls.push(Object.assign({ model: m[1] }, c));
      if (env.gemReply) { const r = env.gemReply(c); if (r) return r; }
      return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(env.sortAnswer || {}) }] } }], usageMetadata: { promptTokenCount: 1234, candidatesTokenCount: 210 } } };
    }
    return cloud(c);
  };
  env.fsPut('practice_playbook', { version: 'x', practices: [
    { id: 'pause-contain-return', name: 'Pause, Contain, Return (for a cascade)', status: 'homework' },
    { id: 'sit-model', name: 'SIT model', status: 'reference' },
  ] });
  env.fsPut('practice_log_2026_11_24', { date: '2026-11-24', entries: [
    { id: 'e_wait1', time: '13:19', practiceId: 'prediction-log', before: 3, prediction: 'might miss the sun window for skiing', tags: ['skiing'], stepNotes: [{ step: 1, text: 'Prediction', note: 'might miss the sun window for skiing' }] },
    { id: 'e_done1', time: '14:00', practiceId: 'prediction-log', prediction: 'old one', outcome: 'it was fine', result: "didn't" },
  ] });
  env.fsPut('practice_joy_2026_11', { month: '2026_11', entries: [{ id: 'joy_old', at: '2026-11-04T09:36:00.000Z', time: '00:36', what: 'cuddles', who: ['Corky', 'Rae'] }] });
  env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: [{ id: 'd_old', at: '2026-11-20T00:00:00Z', text: 'x', tag: '', status: 'sent', dev: 'Mac Safari lxws' }] });
  return env;
}
const SKI_A = '20261127T004500Z_Ski_p001.m4a', SKI_B = '20261127T004500Z_Ski_p002.m4a'; // Thu Nov 26, 3:45 PM in Anchorage
const SKI_TEXT_A = 'So I did the cascade thing a few times in the shower, two or three times maybe.\nThe car never actually charged. I will probably avoid it. I won\'t even do it, it\'s so cold.';
const SKI_TEXT_B = 'And the joys I have to add are making the garlic bread and just laughing together, Porky, Sophie and I in the kitchen.\nAlso I left the bathroom window open and Corky yelled at me about it.\nOh and I did make the sun window for skiing yesterday, I skied and enjoyed it.';
const SKI_ANSWER = {
  joys: [
    { what: 'making the garlic bread and just laughing together, Corky, Sophie and I in the kitchen', who: ['Corky', 'Sophie'], quote: 'making the garlic bread and just laughing together, Porky, Sophie and I in the kitchen' },
    { what: 'we flew to the moon', who: [], quote: 'we flew to the moon together on a rocket ship' },
  ],
  predictions: [{ prediction: "The car never actually charged. I will probably avoid it. I won't even do it, it's so cold.", before: null, tags: ['car'], quote: "I will probably avoid it. I won't even do it" }],
  outcomes: [
    { prediction_id: 'e_wait1', outcome: 'I skied and enjoyed it', result: "didn't", after: null, quote: 'I did make the sun window for skiing yesterday, I skied and enjoyed it' },
    { prediction_id: 'e_unknown', outcome: 'x', result: '', after: null, quote: 'I skied and enjoyed it' },
  ],
  wrong: [{ what: 'I left the bathroom window open and Corky yelled at me about it', did: '', who: ['Corky'], quote: 'I left the bathroom window open and Corky yelled at me about it' }],
  reps: [
    { practice_id: 'pause-contain-return', count: 2, note: 'a few times in the shower', quote: 'I did the cascade thing a few times in the shower' },
    { practice_id: 'made-up-practice', count: 1, note: '', quote: 'I did the cascade thing a few times in the shower' },
  ],
};
const sortedLines = (env) => env.auto().filter(x => /^\((not )?sorted into Nikhil's World/.test(x));
function partSort() {
  console.log('\n[V7. Sorting a memo into Nikhil\'s World (joys, predictions, outcomes, Went wrong, reps)]');
  {
    const env = sortEnv();
    env.sortAnswer = SKI_ANSWER;
    env.addAudio(SKI_A, SKI_TEXT_A, 300);
    env.addAudio(SKI_B, SKI_TEXT_B, 120);
    env.twoRuns();
    const q = JSON.parse(env.props.SORT_QUEUE);
    eq(Object.keys(q), ['20261127T004500Z_Ski'], 'both parts wait as one recording');
    ok(q['20261127T004500Z_Ski'].ids.length === 2 && env.gemCalls.length === 0, '...and nothing is sorted while it settles (20 minutes after its last part)');
    // 21 minutes pass.
    q['20261127T004500Z_Ski'].last -= 21 * 60000; env.props.SORT_QUEUE = JSON.stringify(q);
    env.run('runVoiceInbox');
    ok(env.gemCalls.length === 1, 'once settled, the next voice run sorts it, with one Gemini call');
    const g = env.gemCalls[0], user = g.body.contents[0].parts[0].text;
    ok(g.model === 'gemini-3.5-flash-lite' && g.headers.Authorization === 'Bearer gas-token' && g.body.generationConfig.responseMimeType === 'application/json' && g.body.generationConfig.temperature === 0, 'Gemini on Vertex (global, VERTEX_MODEL), as his account, JSON answer, temperature 0');
    ok(user.includes(SKI_TEXT_A.split('\n')[0]) && user.includes('the bathroom window') && !/Source audio|\(voice memo,|\(continued, part/.test(user), 'it gets the spoken words of both parts, without header and source lines');
    ok(/e_wait1/.test(user) && !/e_done1/.test(user) && /pause-contain-return/.test(user) && !/sit-model/.test(user) && /"Rae"/.test(user) && /"skiing"/.test(user), 'with the waiting predictions (not answered ones), the practices in use, his names and his prediction tags');
    ok(/Never file another person's story/.test(g.body.systemInstruction.parts[0].text), 'the rules say whose words count');

    const joys = env.fsVal('practice_joy_2026_11').entries;
    const joy = joys.find(e => e.source === 'voice');
    ok(joys.length === 2 && joys[0].id === 'joy_old', 'Joys: the old joy is kept and one is added (the one whose words are not in the memo is left out)');
    ok(joy && /^joy_v[0-9a-f]{10}$/.test(joy.id) && joy.what === SKI_ANSWER.joys[0].what && JSON.stringify(joy.who) === '["Corky","Sophie"]' && joy.time === '15:45' && joy.at === '2026-11-27T00:45:00.000Z' && joy.approx === true && joy.device === 'NW Inbox (voice memo)' && joy.u > 0, 'the joy looks like one entered in the app: what, who, time (15:45), at, approx, device, u');
    ok(joy.voice.file && joy.voice.quote.includes('Porky, Sophie'), '...and says which memo and words it came from');
    const log = env.fsVal('practice_log_2026_11_26').entries;
    const pred = log.find(e => e.practiceId === 'prediction-log');
    ok(pred && pred.prediction === SKI_ANSWER.predictions[0].prediction && pred.before === undefined && JSON.stringify(pred.tags) === '["car"]' && pred.stepNotes[0].note === pred.prediction && pred.time === '15:45', 'Predictions: a prediction-log entry for Thursday with its step 1 note, tags, and no 0-10 he did not say');
    const reps = log.filter(e => e.practiceId === 'pause-contain-return');
    ok(reps.length === 2 && reps[0].id !== reps[1].id && reps[0].note === 'a few times in the shower', 'reps: two Pause, Contain, Return entries; a practice not in the playbook is not logged');
    const wrong = env.fsVal('practice_wrong_2026_11').entries[0];
    ok(wrong && wrong.what === SKI_ANSWER.wrong[0].what && JSON.stringify(wrong.who) === '["Corky"]' && wrong.did === '' && wrong.part === '' && env.fsVal('practice_wrong_2026_11').month === '2026_11', 'Went wrong: a new month doc with the entry');
    const old = env.fsVal('practice_log_2026_11_24').entries.find(e => e.id === 'e_wait1');
    ok(old.outcome === 'I skied and enjoyed it' && old.result === "didn't" && old.edits.length === 2 && old.stepNotes.map(s => s.step).join() === '1,3,4' && old.before === 3, 'outcome: the waiting prediction gets what happened and the result, with edits, like "Add what happened"');
    const caps = env.fsVal('dump_captures_2026_11').entries.filter(c => c.id !== 'd_old');
    eq(caps.map(c => c.tag), ['joy:', 'wrong:', 'predict:', 'predict outcome:'], 'Brain Dump lines: one capture each for the joy, Went wrong, prediction and outcome');
    ok(caps.every(c => c.status === 'device' && !('dev' in c) && c.day === '2026-11-26' && c.at === '2026-11-27T00:45:00.000Z'), '...waiting to be written by whichever device opens the app next, under Thursday');
    eq(caps.map(c => c.text), ['making the garlic bread and just laughing together, Corky, Sophie and I in the kitchen · with Corky, Sophie', 'I left the bathroom window open and Corky yelled at me about it · with: Corky', SKI_ANSWER.predictions[0].prediction, "I skied and enjoyed it (didn't)"], "...in the app's own line shapes");
    ok(joy.bd === caps[0].id && pred.bd === caps[2].id && wrong.bd === caps[1].id, 'each entry points to its line (bd), as in the app');
    eq(sortedLines(env), ["(sorted into Nikhil's World: Joys 1 · Predictions 1 · Prediction outcomes 1 · Went wrong 1 · Pause, Contain, Return (for a cascade) ×2; left out 1 (its words were not in the memo))"], 'one line under the memo says what was filed and what was left out (a joy whose words are not in the memo)');
    const auto = env.auto(), at = auto.findIndex(x => /^\(sorted into/.test(x));
    ok(auto[at - 1].startsWith('(continued, part 2'), '...right under its last part');
    ok(!env.props.SORT_QUEUE || JSON.parse(env.props.SORT_QUEUE)['20261127T004500Z_Ski'] === undefined, 'it leaves the queue');
    ok(env.logRows().some(r => /^sort: \(sorted into/.test(r[5]) && r[3] === 1234 && r[4] === 210), 'the log sheet has the line and the tokens');
    ok(env.fsWrites.every(w => w.auth === 'Bearer gas-token' && w.mask.join() === 'key,value,updatedAt'), 'Firestore writes go as his account and change only key, value and updatedAt');

    // Running again adds nothing.
    const before = JSON.stringify(env.fs);
    env.run('sortVoiceNow'); env.twoRuns();
    ok(JSON.stringify(env.fs) === before && env.gemCalls.length === 1 && sortedLines(env).length === 1, 'running again files nothing twice');
    // The same recording asked again (a retry) adds nothing either: the ids come from the recording.
    env.run(`(function () { nwiSortFile_(${JSON.stringify(SKI_ANSWER)}, ${JSON.stringify(SKI_TEXT_A + '\n' + SKI_TEXT_B)}, new Date('2026-11-27T00:45:00Z'), nwiSortContext_(new Date('2026-11-27T00:45:00Z')), '20261127T004500Z_Ski', 'x'); })`);
    ok(env.fsVal('practice_joy_2026_11').entries.length === 2 && env.fsVal('practice_log_2026_11_26').entries.length === 3 && env.fsVal('dump_captures_2026_11').entries.length === 5, 'filing the same answer again adds no entry and no line');
  }
  {
    const env = sortEnv();
    env.addAudio('20261126 101500-W1.m4a', 'Work, send the survey reminder to the mentors.', 6);
    env.addAudio('20261126 101600-P1.m4a', 'Private, something only for me.', 6);
    env.twoRuns();
    ok(!env.props.SORT_QUEUE || Object.keys(JSON.parse(env.props.SORT_QUEUE)).length === 0, 'a work memo and a private memo are not sorted');
    ok(env.logRows().filter(r => /^sort: not sorted \((work|private) memo\)$/.test(r[5])).length === 2, '...and the log says so');
  }
  {
    const env = sortEnv();
    env.sortAnswer = SKI_ANSWER;
    env.addAudio(SKI_A, SKI_TEXT_A + '\n' + SKI_TEXT_B, 300);
    env.twoRuns();
    let n = 0; env.fsFail = (id) => id === 'practice_joy_2026_11' && n++ === 0; // another device saved a joy in between
    env.fsPut('practice_wrong_2026_11', { month: '2026_11', entries: [] }, { parts: { arrayValue: { values: [] } } });
    env.run('sortVoiceNow');
    ok(env.fsVal('practice_joy_2026_11').entries.length === 2, 'a joy doc that changed while writing is read again and written');
    ok(env.fsVal('practice_wrong_2026_11').entries.length === 0 && env.fsVal('practice_log_2026_11_26').entries.length === 3, 'a doc with parts is never written; the rest is still filed');
    ok(/not filed: Went wrong: practice:wrong:2026_11 is not a plain doc \(parts\); add these in the app\)$/.test(sortedLines(env)[0] || ''), '...and the line under the memo says which one to add in the app → ' + sortedLines(env)[0]);
    ok(!env.fsVal('dump_captures_2026_11').entries.some(c => c.tag === 'wrong:'), 'no Brain Dump line for what was not filed');
  }
  {
    const env = sortEnv();
    env.addAudio(SKI_A, SKI_TEXT_A, 300);
    env.twoRuns();
    env.gemReply = () => ({ code: 429, body: 'quota' });
    env.run('sortVoiceNow');
    ok(JSON.parse(env.props.SORT_QUEUE)['20261127T004500Z_Ski'].tries === 1 && env.logRows().some(r => /sort: try 1 failed: Gemini busy \(429\)/.test(r[5])), 'Gemini busy: it waits and tries again next run');
    env.run('sortVoiceNow'); env.run('sortVoiceNow');
    ok(!JSON.parse(env.props.SORT_QUEUE)['20261127T004500Z_Ski'] && /^\(not sorted into Nikhil's World: Gemini busy/.test(sortedLines(env)[0] || ''), 'after three tries it stops, and the line under the memo says it was not sorted');
    env.gemReply = null; env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    const e2 = sortEnv(); e2.sortAnswer = env.sortAnswer;
    e2.addAudio('20261126 101500-N1.m4a', 'Just thinking about what to cook tonight, maybe soup.', 6);
    e2.twoRuns(); e2.run('sortVoiceNow');
    eq(sortedLines(e2), ["(sorted into Nikhil's World: nothing to file)"], 'nothing to file: it says so');
  }
  {
    const env = sortEnv();
    const live = '(voice memo, 3:45 PM, auto-transcribed from Recording 274.m4a)\nAutomatic draft — audio coverage and speaker labels not verified.\nAutomatic draft — every decoded audio interval processed.\nSection times refer to this source file.\n[Section 1/4 · 00:00:00–00:01:51]\nSpeaker 1: So, I think I like realized a few things.\nSource audio: https://drive.google.com/file/d/abc/view';
    eq(env.run(`(function () { return nwiSortText_([${JSON.stringify(live)}]); })`), 'Speaker 1: So, I think I like realized a few things.', 'the older transcript format: only the spoken lines are sent');
    ok(env.run(`(function () { return nwiSortQuoted_("I'll probably avoid it, I won't even do it", "so cold. I’ll probably avoid it. I won’t even do it. And even if"); })`), "quotes match across punctuation and curly apostrophes");
    ok(!env.run(`(function () { return nwiSortQuoted_("we went to the moon", "I went to the store"); })`), 'words that are not in the memo do not match');
  }
  {
    const env = sortEnv(); env.sortAnswer = { joys: [{ what: 'x', who: [], quote: 'x' }], predictions: [], outcomes: [], wrong: [], reps: [] };
    const rep = env.run('checkVoiceSorting');
    ok(/1 practices, 1 predictions waiting/.test(rep[0]) && /Gemini \(gemini-3\.5-flash-lite, global\) answered/.test(rep[1]) && env.fsWrites.length === 0, 'checkVoiceSorting reads the app, asks Gemini once and writes nothing');
  }
  {
    const env = sortEnv({ props: { SORT_ENABLED: 'false' } });
    env.addAudio(SKI_A, SKI_TEXT_A, 300);
    env.twoRuns(); env.run('sortVoiceNow');
    ok(!env.props.SORT_QUEUE && env.gemCalls.length === 0, 'SORT_ENABLED false turns it off');
  }
}

// ── Part 2 ──
const ID1 = '01M645GYVS32HBSTPRKCN34EWA', ID2 = '01AAAAAAAAAAAAAAAAAAAAAAA2', ID3 = '01AAAAAAAAAAAAAAAAAAAAAAA3', ID4 = '01AAAAAAAAAAAAAAAAAAAAAAA4', ID5 = '01AAAAAAAAAAAAAAAAAAAAAAA5';
function sentencesB() {
  return [
    { speaker_name: 'Nikhil Nandagopal', text: 'Give me a sec.', start_time: 1.2, end_time: 1.9 },
    { speaker_name: 'Nikhil Nandagopal', text: "I'm just gonna come in.", start_time: 1.9, end_time: 2.4 },
    { speaker_name: 'Nikhil Nandagopal', text: "I was cleaning my room, which, as you know, is the task I've been avoiding.", start_time: 2.4, end_time: 9.7 },
    { speaker_name: 'Nikhil Nandagopal', text: 'Okay.', start_time: 14.1, end_time: 14.8 },
    { speaker_name: 'Shobha Managoli', text: 'Okay.', start_time: 20.2, end_time: 20.9 },
    { speaker_name: 'Shobha Managoli', text: 'So today we are starting on the cognitive retraining part of it.', start_time: 20.9, end_time: 24.3 },
  ];
}
const trB = (o = {}) => Object.assign({ id: ID1, title: 'Zoom meeting', dateString: '2026-11-02T03:30:00.000Z', date: Date.parse('2026-11-02T03:30:00.000Z'), privacy: 'link', meeting_link: 'https://meet.google.com/sqs-iyvc-zvp', speakers: [{ name: 'Nikhil Nandagopal' }, { name: 'Shobha Managoli' }], sentences: sentencesB() }, o);
function ffRoute(env, transcripts) { // transcripts: array of full transcripts
  env.ffCalls = [];
  env.route = (c) => {
    if (c.url !== 'https://api.fireflies.ai/graphql') return null;
    env.ffCalls.push(c.body);
    if (env.ffReply) { const r = env.ffReply(c); if (r) return r; }
    if (/transcripts\(/.test(c.body.query)) return { code: 200, body: { data: { transcripts: transcripts.map(t => ({ id: t.id, title: t.title, dateString: t.dateString, date: t.date, privacy: t.privacy, meeting_link: t.meeting_link })) } } };
    const t = transcripts.find(x => x.id === c.body.variables.id);
    return { code: 200, body: { data: { transcript: t || null } } };
  };
}
const ffEnv = (props = {}) => { const e = makeEnv({ props: Object.assign({ FIREFLIES_API_KEY: 'test-key', FIREFLIES_START_DATE: '2026-10-01' }, props) }); e.folder = e.DriveApp.createFolder('Fireflies Meetings'); return e; };
const ffDocs = (env) => Object.values(env.docs).filter(d => env.drive.files[d.id].parent === env.folder.getId());

function part3() {
  console.log('\n[4. Fireflies: what counts as already saved]');
  {
    const env = ffEnv();
    env.newDoc('ChatGPT-style odd name 1', ['Fireflies Transcript — Friday, October 30, 2026 (x)', 'Meeting ID: ' + ID3 + ' Pulled: 2026-10-31', 'more'], { parent: env.folder.getId() });
    env.addFile({ name: 'saved by hand.txt', mime: 'text/plain', parent: env.folder.getId(), desc: 'see meeting ' + ID2 });
    env.props.FF_SAVED_0 = ID1;
    const farDoc = env.newDoc('long doc', ['x'.repeat(400) + ' Meeting ID: ' + ID4], { parent: env.folder.getId() }); // past 300 characters: does NOT count
    const all = [trB({ id: ID1 }), trB({ id: ID2 }), trB({ id: ID3 }), trB({ id: ID4 }), trB({ id: ID5 })];
    ffRoute(env, all);
    env.run('runFireflies');
    const detail = env.ffCalls.filter(b => /transcript\(id/.test(b.query)).map(b => b.variables.id);
    eq(detail.sort(), [ID4, ID5].sort(), 'saved by id list, by description and by Meeting ID in the first 300 characters are skipped; the id past 300 characters is not');
    ok(env.ffCalls.filter(b => /transcripts\(/.test(b.query)).length === 1 && env.ffCalls[0].variables.from === '2026-10-01T08:00:00.000Z', 'first run looks back only to FIREFLIES_START_DATE (midnight in the script time zone)');
    ok(env.props.FF_LAST_CHECK, 'the last check time is remembered');
    const before = env.ffCalls.length; env.run('runFireflies');
    const detail2 = env.ffCalls.slice(before).filter(b => /transcript\(id/.test(b.query));
    ok(detail2.length === 0, 'second run: everything is saved now, no transcript is fetched again');
    const lf = env.ffCalls[before].variables.from;
    ok(Math.abs(Date.parse(lf) - (Date.parse(env.props.FF_LAST_CHECK) - DAY)) < 1000, 'later runs list since the last check, with a 1-day overlap');
  }

  console.log('\n[5. Fireflies: the doc, line for line (sample B)]');
  {
    const env = ffEnv({ FIREFLIES_START_DATE: '2026-10-30' });
    ffRoute(env, [trB()]);
    env.run('runFireflies');
    const d = ffDocs(env)[0];
    const today = env.fmt(new Date(), 'yyyy-MM-dd');
    eq(texts(d), [
      'Fireflies Transcript — Sunday, November 1, 2026 (Session with Dr. Shobha)',
      'Meeting ID: ' + ID1 + ' Pulled: ' + today,
      '',
      'Id: ' + ID1 + ' DateString: 2026-11-02T03:30:00.000Z Privacy: link Speakers: Nikhil Nandagopal, Shobha Managoli Sentences:',
      '[00:01 - 00:01] Nikhil Nandagopal: Give me a sec.',
      "[00:01 - 00:02] Nikhil Nandagopal: I'm just gonna come in.",
      "[00:02 - 00:09] Nikhil Nandagopal: I was cleaning my room, which, as you know, is the task I've been avoiding.",
      '[00:14 - 00:14] Nikhil Nandagopal: Okay.',
      '[00:20 - 00:20] Shobha Managoli: Okay.',
      '[00:20 - 00:24] Shobha Managoli: So today we are starting on the cognitive retraining part of it.',
    ], 'matches sample B: title (UTC Nov 2 03:30 is Nov 1 in Anchorage), Meeting ID line, rule, Id line, one line per sentence');
    ok(d.children[0].heading === 'HEADING1' && d.children.slice(1).every(c => c.heading === 'NORMAL'), 'title is Heading 1, the rest Normal');
    ok(d.children[2].hr === true, 'the third paragraph is a horizontal rule');
    ok(d.children.filter(c => !c.text && !c.hr).length === 0, 'no empty paragraphs (single spacing)');
    ok(d.name === 'Fireflies Transcript 2026-11-01 Session with Dr. Shobha', 'default doc name from the template');
    ok(env.drive.files[d.id].desc.includes(ID1), 'the doc description holds the meeting id');
    ok(env.drive.files[d.id].parent === env.folder.getId(), 'saved in the Fireflies Meetings folder');
    ok(env.log.fetches.every(c => c.url === 'https://api.fireflies.ai/graphql' && c.headers.Authorization === 'Bearer test-key'), 'only Fireflies is called, with the Bearer key from FIREFLIES_API_KEY');
  }
  {
    const env = ffEnv();
    const long = trB({ id: ID2, title: 'Weekly sync', meeting_link: 'https://zoom.us/j/1', speakers: [], sentences: [
      { speaker_name: 'A', text: 'line one\nline two', start_time: 3725.4, end_time: 3730 }, { speaker_name: 'B', text: 'Hi', start_time: 59.9, end_time: 60.1 }] });
    ffRoute(env, [long]);
    env.props.FIREFLIES_DOC_NAME = 'FF {date} - {context}';
    env.run('runFireflies');
    const d = ffDocs(env)[0];
    ok(d.name === 'FF 2026-11-01 - Weekly sync', 'FIREFLIES_DOC_NAME template with {date} and {context}; other links use the Fireflies title');
    eq(texts(d).slice(0, 1), ['Fireflies Transcript — Sunday, November 1, 2026 (Weekly sync)'], 'title uses the Fireflies title for other meetings');
    eq(texts(d).slice(3), ['Id: ' + ID2 + ' DateString: 2026-11-02T03:30:00.000Z Privacy: link Speakers: A, B Sentences:', '[1:02:05 - 1:02:10] A: line one line two', '[00:59 - 01:00] B: Hi'], 'h:mm:ss past an hour, one paragraph per sentence, speakers taken from the sentences when no speaker list');
    env.props.FIREFLIES_DOC_NAME = 'Renamed {date}';
    ffRoute(env, [long]); env.run('runFireflies');
    ok(ffDocs(env).length === 1 && ffDocs(env)[0].name === 'FF 2026-11-01 - Weekly sync', 'changing the template never renames or re-saves an existing doc (saved-or-not is by Meeting ID)');
    const e2 = ffEnv(); ffRoute(e2, [trB({ id: ID3 })]); e2.run('runFireflies');
    ok(ffDocs(e2)[0].name.startsWith('Fireflies Transcript 2026-11-01 '), 'default template when FIREFLIES_DOC_NAME is not set');
  }
  {
    const env = ffEnv({ FIREFLIES_FOLDER_ID: 'foX' });
    env.drive.folders.foX = { id: 'foX', name: 'Somewhere else', parent: 'root' };
    ffRoute(env, [trB({ id: ID4 })]); env.run('runFireflies');
    ok(Object.values(env.docs).some(d => env.drive.files[d.id].parent === 'foX') && ![...Object.values(env.drive.folders)].some(f => f.name === 'Fireflies Meetings' && f.parent === 'root' && f !== env.drive.folders[env.folder.getId()]), 'FIREFLIES_FOLDER_ID overrides the search by name');
    const e2 = makeEnv({ props: { FIREFLIES_API_KEY: 'k', FIREFLIES_START_DATE: '2026-10-01' } });
    ffRoute(e2, [trB({ id: ID4 })]); e2.run('runFireflies');
    ok(Object.values(e2.drive.folders).some(f => f.name === 'Fireflies Meetings') && Object.values(e2.docs).length === 1, 'the Fireflies Meetings folder is created if missing');
  }

  console.log('\n[6. Fireflies: call budget, 429, not ready]');
  {
    const utc = new Date().toISOString().slice(0, 10);
    const env = ffEnv({ FF_CALLS: JSON.stringify({ day: utc, n: 399 }) });
    ffRoute(env, [trB({ id: ID2 }), trB({ id: ID3 })]);
    env.run('runFireflies');
    ok(env.ffCalls.length === 1 && JSON.parse(env.props.FF_CALLS).n === 400 && ffDocs(env).length === 0, 'stops at 400 calls per UTC day (500 free limit x 80%), even mid-run');
    env.run('runFireflies');
    ok(env.ffCalls.length === 1, 'further runs that day make no calls');
    ok(!env.props.FF_LAST_CHECK, 'a stopped run does not move the last-check time');
    env.props.FF_CALLS = JSON.stringify({ day: '2000-01-01', n: 400 });
    env.run('runFireflies');
    ok(env.ffCalls.length > 1 && JSON.parse(env.props.FF_CALLS).day === utc, 'a new UTC day starts the count again');
  }
  {
    const env = ffEnv();
    ffRoute(env, [trB({ id: ID2 })]);
    env.ffReply = (c) => (/transcript\(id/.test(c.body.query) ? { code: 429, body: { errors: [{ code: 'too_many_requests' }] }, headers: { 'Retry-After': '12' } } : null);
    env.run('runFireflies');
    ok(env.log.sleeps.includes(12000) && env.ffCalls.length === 2 && ffDocs(env).length === 0, '429: waits Retry-After seconds, then stops for the run');
    const n = env.ffCalls.length; env.run('runFireflies');
    ok(env.ffCalls.length === n, '...and does not call again while the block lasts');
    const e2 = ffEnv(); ffRoute(e2, [trB({ id: ID2 })]);
    e2.ffReply = (c) => ({ code: 429, body: {}, headers: { 'Retry-After': '3600' } });
    e2.run('runFireflies');
    ok(e2.log.sleeps.includes(30000) && Number(e2.props.FF_BLOCKED_UNTIL) > Date.now() + 3000 * 1000, 'a long Retry-After sleeps at most 30 s but later runs wait out the whole block');
    e2.props.FF_BLOCKED_UNTIL = String(Date.now() - 1000); e2.ffReply = null; ffRoute(e2, [trB({ id: ID2 })]); e2.run('runFireflies');
    ok(ffDocs(e2).length === 1, 'after the block ends it saves normally');
  }
  {
    const env = ffEnv();
    const notReady = trB({ id: ID2, sentences: [] });
    ffRoute(env, [notReady]); env.run('runFireflies');
    ok(ffDocs(env).length === 0, 'transcript not ready (no sentences): no doc made');
    ok(Date.parse(env.props.FF_LAST_CHECK) === Date.parse('2026-11-02T03:30:00.000Z'), '...and the last-check time stays at that meeting, so it is tried again');
    ffRoute(env, [trB({ id: ID2 })]); env.run('runFireflies');
    ok(ffDocs(env).length === 1, 'next run: it is ready and gets saved');
  }
  {
    const env = makeEnv(); ffRoute(env, []); env.run('runFireflies');
    ok(env.log.fetches.length === 0 && env.logRows().some(r => /FIREFLIES_API_KEY/.test(r[5])), 'no API key: no call, the log says why');
  }
}

part1();
partSort();
part3();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
