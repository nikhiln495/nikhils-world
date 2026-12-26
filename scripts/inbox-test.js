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
  const log = { fetches: [], sleeps: [], triggers: [], logs: [], skew: 0 };  // skew: a test moves the scripts' clock forward with env.advance(ms)
  const props = Object.assign({}, opts.props || {});
  let n = 1;
  const drive = { files: {}, folders: { root: { id: 'root', name: 'My Drive', parent: null } } };
  const tz = () => props.TIME_ZONE || 'America/Anchorage';

  const mkIter = (arr) => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
  const access = rec => ({
    getOwner: () => ({ getEmail: () => rec.owner || 'me@x.com' }),
    getSharingAccess: () => rec.shared ? 'ANYONE_WITH_LINK' : 'PRIVATE',
    getEditors: () => rec.editors || [], getViewers: () => rec.viewers || [],
  });
  function folderObj(rec) {
    return {
      ...access(rec),
      getId: () => rec.id, getName: () => rec.name, isTrashed: () => false, getUrl: () => 'https://drive.example/folders/' + rec.id,
      getParents: () => mkIter(rec.parent && drive.folders[rec.parent] ? [folderObj(drive.folders[rec.parent])] : []),
      getFiles: () => mkIter(Object.values(drive.files).filter(f => f.parent === rec.id).map(fileObj)),
      getFilesByName: nm => mkIter(Object.values(drive.files).filter(f => f.parent === rec.id && f.name === nm).map(fileObj)),
      createFile: (name, text, mime) => fileObj(addFile({ parent: rec.id, name, text, mime, size: Buffer.byteLength(text) })),
      getFolders: () => { drive.walks = (drive.walks || 0) + 1; return mkIter(Object.values(drive.folders).filter(f => f.parent === rec.id).map(folderObj)); },
      searchFolders: (q) => mkIter(Object.values(drive.folders).filter(f => f.parent === rec.id && [...q.matchAll(/title contains '([^']+)'/g)].some(m => f.name.includes(m[1]))).map(folderObj)),
      // Only the picture search the screenshot step makes: kind and change date, in this folder.
      searchFiles: (q) => { const since = (/modifiedDate > '([^']+)'/.exec(q) || [])[1]; if (!/mimeType contains 'image\/'/.test(q)) throw new Error('Unsupported by the fake: ' + q);
        return mkIter(Object.values(drive.files).filter(f => f.parent === rec.id && /^image\//.test(f.mime) && (!since || new Date(f.updated) > new Date(since))).map(fileObj)); },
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
      ...access(rec),
      getParents: () => mkIter(rec.parent && drive.folders[rec.parent] ? [folderObj(drive.folders[rec.parent])] : []),
      getBlob: () => ({ getBytes: () => Array.from(Buffer.alloc(rec.size || 0)), getDataAsString: () => String(rec.text || '') }),
      getUrl: () => 'https://drive.google.com/file/d/' + rec.id + '/view',
      _rec: rec,
    };
  }
  const addFile = (rec) => { rec.id = rec.id || 'fi' + n++; rec.parent = rec.parent || 'root'; drive.files[rec.id] = rec; return rec; };
  const DriveApp = {
    getRootFolder: () => folderObj(drive.folders.root),
    Access: { PRIVATE: 'PRIVATE' },
    getFolderById: (id) => folderObj(drive.folders[id]),
    getFoldersByName: (nm) => mkIter(Object.values(drive.folders).filter(f => f.name === nm && f.id !== 'root').map(folderObj)),
    createFolder: (nm) => { const r = { id: 'fo' + n++, name: nm, parent: 'root' }; drive.folders[r.id] = r; return folderObj(r); },
    getFilesByName: (nm) => mkIter(Object.values(drive.files).filter(f => f.name === nm).map(fileObj)),
    searchFiles: q => {
      const title = /title contains '(Brain Dump Pastes [^']+)'/.exec(q);
      if (!title) throw new Error('Unsupported file query in the fake: ' + q);
      return mkIter(Object.values(drive.files).filter(f => !f.trashed && f.name.startsWith(title[1])).map(fileObj));
    },
    getFileById: (id) => fileObj(drive.files[id]),
  };

  // Docs
  const docs = {};
  function paraObj(r) {
    const p = {
      _r: r,
      getText: () => r.text, setText: (t) => { r.text = t; return opts.setTextVoid ? undefined : p; }, asParagraph: () => p,
      getHeading: () => r.heading, setHeading: (h) => { r.heading = h; return p; },
      getAttributes: () => Object.assign({}, r.attrs), setAttributes: (a) => { r.attrs = Object.assign({}, a); return p; },
      removeFromParent: () => { const d = r.doc; d.children = d.children.filter(c => c !== r); },
      // Text editing in place (appendText keeps what is there; used by Consolidate.gs to add " - DONE").
      editAsText: () => { const t = { getText: () => r.text, appendText: (x) => { r.text += x; return t; }, deleteText: (a, b) => { r.text = r.text.slice(0, a) + r.text.slice(b + 1); return t; }, setLinkUrl: () => t }; return t; },
      // List items (his rules Doc, Dec 24, 2026).
      getType: () => (r.table ? 'TABLE' : r.list ? 'LIST_ITEM' : 'PARAGRAPH'), asTable: () => p, getNumRows: () => r.table.length, getRow: (i) => ({ getNumCells: () => r.table[i].length, getCell: (j) => ({ getText: () => r.table[i][j] }) }), copy: () => paraObj(Object.assign({}, r)), asListItem: () => p, setListId: (o) => { r.list = o._r.list; return p; }, getNestingLevel: () => 0, setNestingLevel: () => p, getGlyphType: () => 'BULLET', setGlyphType: () => p,
    };
    return p;
  }
  function docObj(d) {
    const wrap = (r) => (r._w = r._w || paraObj(r));
    const mk = (text, hr) => ({ text, heading: 'NORMAL', attrs: {}, hr: !!hr, doc: d });
    const body = {
      getParagraphs: () => d.children.map(wrap),
      getNumChildren: () => d.children.length, getChild: (i) => wrap(d.children[i]),
      getChildIndex: (p) => d.children.indexOf(p._r),
      insertParagraph: (i, t) => { const r = t && t._r ? Object.assign({}, t._r, { doc: d, _w: null }) : mk(t); d.children.splice(i, 0, r); return wrap(r); },
      // Dec 25, 2026 (Provider.gs): a table is one child; a copied paragraph, list item or table keeps its kind.
      insertTable: (i, cells) => { const r = cells && cells._r ? Object.assign({}, cells._r, { doc: d, _w: null }) : Object.assign(mk(cells.map(x => x.join('\n')).join('\n')), { table: cells }); d.children.splice(i, 0, r); return wrap(r); },
      removeChild: (p) => { if (d.children.length < 2) throw new Error("Can't remove the last paragraph in a document section."); d.children.splice(d.children.indexOf(p._r), 1); return body; }, clear: () => { d.children = [mk('')]; return body; },
      appendParagraph: (t) => { const r = mk(t); d.children.push(r); return wrap(r); },
      insertListItem: (i, t) => { const r = t && t._r ? Object.assign({}, t._r, { doc: d, _w: null }) : mk(t); r.list = r.list || 'new'; d.children.splice(i, 0, r); return wrap(r); }, appendListItem: (t) => { const r = mk(t); r.list = 'new'; d.children.push(r); return wrap(r); },
      insertHorizontalRule: (i) => { const r = mk('', true); d.children.splice(i, 0, r); return wrap(r); },
      getText: () => d.children.map(c => c.text).join('\n'),
      findText: (pattern) => { const re = new RegExp(pattern); const r = d.children.find(c => re.test(c.text)); return r ? { getElement: () => ({ getParent: () => wrap(r) }) } : null; },
      setText: (t) => { d.children = t.split('\n').map(x => mk(x)); },
    };
    // Named ranges (Docs keeps them with the doc; one whose paragraph is deleted goes with it).
    d.named = d.named || [];
    const live = () => { d.named = d.named.filter(n => d.children.includes(n.r)); return d.named; };
    const named = (n) => ({ getName: () => n.name, getRange: () => ({ getRangeElements: () => [{ getElement: () => wrap(n.r) }] }), remove: () => { d.named = d.named.filter(x => x !== n); } });
    // A handle is closed by its own save, as in Apps Script (Dec 22, 2026).
    let closed = false;
    return { getId: () => d.id, getName: () => d.name, getBody: () => { if (closed) throw new Error('Document is closed, its contents cannot be updated.'); return body; }, saveAndClose: () => { closed = true; }, _d: d,
      newRange: () => { const els = []; const b = { addElement: (el) => { els.push(el._r); return b; }, build: () => ({ _els: els }) }; return b; },
      addNamedRange: (name, range) => { const n = { name, r: range._els[0] }; d.named.push(n); return named(n); },
      getNamedRanges: (name) => live().filter(n => name === undefined || n.name === name).map(named) };
  }
  const newDoc = (name, lines, extra = {}) => {
    const d = { id: 'doc' + n++, name, children: [] };
    d.children = (lines && lines.length ? lines : ['']).map(l => (typeof l === 'string' ? { text: l, heading: 'NORMAL', attrs: {}, doc: d } : Object.assign({ heading: 'NORMAL', attrs: {}, doc: d }, l)));
    docs[d.id] = d;
    addFile(Object.assign({ id: d.id, name, mime: DOC }, extra));
    return d;
  };
  const DocumentApp = {
    ParagraphHeading: { NORMAL: 'NORMAL', HEADING1: 'HEADING1', HEADING2: 'HEADING2', HEADING3: 'HEADING3' }, ElementType: { PARAGRAPH: 'PARAGRAPH', LIST_ITEM: 'LIST_ITEM', TABLE: 'TABLE' }, GlyphType: { BULLET: 'BULLET', NUMBER: 'NUMBER' },
    openById: (id) => { if (!docs[id]) throw new Error('no doc ' + id); return docObj(docs[id]); },
    create: (name) => docObj(newDoc(name, [''])),
  };

  // Sheets
  const sheets = {};
  // A sheet: appendRow, and (Dec 12, 2026) reading and moving rows: getDataRange, getRange(row, col, rows, cols), getLastRow, deleteRows.
  const sheetObj = (id) => {
    const sh = sheets[id], o = {
      appendRow: (r) => { sh.rows.push(r.slice()); return o; },
      getLastRow: () => sh.rows.length,
      getDataRange: () => ({ getValues: () => sh.rows.map(r => r.slice()) }),
      getRange: (row, col, nr, nc) => ({
        getValues: () => sh.rows.slice(row - 1, row - 1 + (nr || 1)).map(r => { const x = r.slice(col - 1, col - 1 + (nc || 1)); while (x.length < (nc || 1)) x.push(''); return x; }),
        setValues: (vals) => { vals.forEach((v, k) => { while (sh.rows.length < row + k) sh.rows.push([]); sh.rows[row - 1 + k] = v.slice(); }); },
      }),
      deleteRows: (start, count) => { if (env.sheetDeleteFail && env.sheetDeleteFail(id)) throw new Error('Service Spreadsheets failed'); sh.deletes = (sh.deletes || 0) + count; sh.rows.splice(start - 1, count); },
    };
    return o;
  };
  const SpreadsheetApp = {
    create: (name) => { const id = 'sh' + n++; sheets[id] = { rows: [] }; addFile({ id, name, mime: SHEET }); return { getId: () => id, getSheets: () => [sheetObj(id)] }; },
    openById: (id) => { if (!sheets[id]) throw new Error('no sheet'); return { getId: () => id, getSheets: () => [sheetObj(id)] }; },
  };

  // A Blob, as fetches and unzipped files give it (Dec 24, 2026: Drive.gs reads files as blobs).
  const blobOf = (buf, name) => { const b = { getBytes: () => Array.from(buf).map(x => (x > 127 ? x - 256 : x)), getName: () => name || '', setContentType: () => b, _buf: buf,
    getDataAsString: (cs) => (/^utf-16be$/i.test(cs || '') ? Buffer.from(buf).swap16().toString('utf16le') : buf.toString(/^utf-16/i.test(cs || '') ? 'utf16le' : /1252|8859/.test(cs || '') ? 'latin1' : 'utf8')) }; return b; };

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
        getBlob: () => blobOf(Buffer.from(r.bytes || (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)))),
      };
    },
  };

  // opts.now pins the scripts' clock (the rolling doc keeps only the last 7 days, so a test about Nov 3 needs Nov 3's clock).
  let SDate = Date;
  if (opts.now) {
    const fixed = Date.parse(opts.now), start = Date.now();
    SDate = class extends Date { constructor(...a) { if (a.length === 0) super(fixed + (Date.now() - start) + log.skew); else super(...a); } static now() { return fixed + (Date.now() - start) + log.skew; } };
  }
  const ctx = {
    console, Date: SDate, JSON, isFinite, Buffer, Math, Object, Array, String, Number, Error, RegExp, Promise,
    PropertiesService: { getScriptProperties: () => ({
      // Apps Script holds at most 9 KB in one Script Property value: a bigger one throws, as the real service does.
      getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { if (env.propFail && env.propFail(k, v)) throw new Error('Exceeded maximum execution time'); if (Buffer.byteLength(String(v)) > 9216) throw new Error('Argument too large: value'); props[k] = String(v); }, deleteProperty: (k) => { if (env.propDelFail && env.propDelFail(k)) throw new Error('Exceeded maximum execution time'); delete props[k]; },
      getProperties: () => Object.assign({}, props),
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => env.lockOk !== false, releaseLock: () => {} }) },
    // A script cache that forgets at once (Apps Script may drop anything at any time); a test about the cache puts a real one here.
    CacheService: { getScriptCache: () => ({ get: () => null, getAll: () => ({}), putAll: () => {}, put: () => {}, remove: () => {} }) },
    ScriptApp: {
      getOAuthToken: () => 'gas-token', getProjectTriggers: () => log.triggers.slice(), deleteTrigger: (t) => { log.triggers = log.triggers.filter(x => x !== t); },
      newTrigger: (fn) => ({ timeBased: () => { const spec = { fn }; const b = { everyMinutes: (m) => { spec.minutes = m; return b; }, everyHours: (h) => { spec.hours = h; return b; }, create: () => { const t = Object.assign({ getHandlerFunction: () => fn }, spec); log.triggers.push(t); return t; } }; return b; } }),
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'me@x.com' }) },
    Logger: { log: (s) => log.logs.push(s) },
    Utilities: {
      formatDate: (d, z, p) => fmt(d, z, p), parseDate: (s, z) => parseLocal(s, z), sleep: (ms) => log.sleeps.push(ms),
      base64Encode: (b) => Buffer.from(b).toString('base64'),
      newBlob: (t, type, name) => blobOf(Array.isArray(t) ? Buffer.from(t) : Buffer.from(String(t)), name),
      getUuid: () => require('crypto').randomUUID(),
      unzip: (b) => require('./drive-fake.js').unzip(b._buf).map(f => blobOf(f.data, f.name)),
      computeDigest: (alg, s) => Array.from(require('crypto').createHash('sha256').update(String(s)).digest()).map(b => (b > 127 ? b - 256 : b)),
      DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
    },
    DriveApp, DocumentApp, SpreadsheetApp, UrlFetchApp,
  };
  vm.createContext(ctx);
  SRC.forEach(({ f, s }) => vm.runInContext(s, ctx, { filename: f }));
  Object.assign(env, { ctx, props, drive, docs, sheets, addFile, newDoc, DriveApp, fmt: (d, p) => fmt(d, tz(), p) });
  env.run = (fn) => vm.runInContext(fn + '()', ctx);
  env.advance = (ms) => { log.skew += ms; };
  env.logRows = () => Object.values(sheets).flatMap(s => s.rows);
  env.paras = (d) => d.children.map(c => c.text);
  return env;
}

// ── The live voice pipeline (since Nov 11): audio is uploaded to the worker bucket, a Cloud Run job transcribes it, and
// the next run writes the result. The fake below is the bucket, the job and Drive's ranged reads in one route.
const AUTO_DOC = '18IPx6CCBQF9otXvNJt7fbMQ5bNfDSFwcuvey_II6Rxs';
const ROLLING = "Nikhil's World — Voice, last 7 days";
function cloudEnv(opts = {}) {
  const env = makeEnv({ setTextVoid: opts.setTextVoid, now: opts.now || '2026-11-15T18:00:00Z', props: Object.assign({ TRANSCRIPTS_DOC_ID: AUTO_DOC, WORKER_BUCKET: 'test-worker-bucket', CLOUD_RUN_JOB: 'test-job', CLOUD_RUN_REGION: 'us-central1' }, opts.props || {}) });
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
    eq(lines[0], '(voice memo, 2:39 AM, 5 min 0 s, part 1 of 2, automatic draft, speakers as heard)', 'one header line: time, length, "part 1 of 2", automatic draft, speakers as heard (Nov 29: a recording in parts says which part)');
    ok(!/Automatic draft —|auto-transcribed from/.test(auto.join('\n')), 'the old extra header lines are gone');
    ok(lines[1] === 'First part of the walk.' && /Source audio: .*\/d\/fi\d+\/view$/.test(lines[2]), 'its text, then its source line');
    ok(auto[2].startsWith('(continued, part 2 of 2, 2:44 AM, 2 min 17 s)\nSecond part of the walk.') && auto[2].endsWith('/d/' + b.id + '/view'), 'part 2 goes directly under it, as a continuation');
    ok(env.logRows().filter(r => /cloud draft saved/.test(r[5])).length === 2, 'both parts are logged as saved');
    // A part that arrives later still goes under the same entry.
    const c = env.addAudio('20261115T113900Z_Walk_home_p003.m4a', 'Third part, later.', 20);
    env.twoRuns();
    const auto2 = env.auto();
    ok(auto2.filter(x => x.startsWith('(voice memo, ')).length === 1 && auto2[3].startsWith('(continued, part 3 of 3, 2:46 AM, 20 s)') && auto2[3].endsWith('/d/' + c.id + '/view'), 'a part that arrives later goes under the same entry, after part 2');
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
    env2.props.BD_NEW_DOCS = 'false'; // since Dec 18 the NW Inbox makes the month's doc itself (scripts/bd-send-test.js 40); here it is switched off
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
const FS_LIST_RE = /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/nikhils-world\/databases\/\(default\)\/documents\/appdata\?(.*)$/;
const FS_EPOCH = Date.UTC(2027, 0, 1); // the fake's documents changed in the order they were written, all of them after the day the tests are on
const FS_COMMIT_RE = /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/nikhils-world\/databases\/\(default\)\/documents:commit$/;
const GEM_RE = /^https:\/\/aiplatform\.googleapis\.com\/v1\/projects\/nikhils-world\/locations\/global\/publishers\/google\/models\/([^:]+):generateContent$/;
function sortEnv(opts = {}) {
  const env = cloudEnv({ setTextVoid: opts.setTextVoid, now: opts.now || '2026-11-27T02:00:00Z', props: opts.props });
  env.fs = {}; env.fsWrites = []; env.fsDeletes = []; env.gemCalls = []; env.fsTick = 0;
  env.fsPut = (id, value, extra = {}) => { env.fs[id] = { fields: Object.assign({ key: { stringValue: id }, value: { stringValue: JSON.stringify(value) }, updatedAt: { timestampValue: '2026-11-20T00:00:00Z' } }, extra), updateTime: 't' + (++env.fsTick) }; };
  env.fsVal = (id) => env.fs[id] && JSON.parse(env.fs[id].fields.value.stringValue);
  const cloud = env.route;
  env.route = (c) => {
    let m;
    // Every document with the time it changed (Dec 24, 2026: the consolidator reads only what changed). Pages of pageSize, as Firestore gives them.
    if ((m = FS_LIST_RE.exec(c.url)) && c.method === 'get') {
      const q = new URLSearchParams(m[1] || ''), ids = Object.keys(env.fs).sort(), size = Number(q.get('pageSize')) || 20, at = Number(q.get('pageToken')) || 0, mask = q.getAll('mask.fieldPaths');
      env.fsLists = (env.fsLists || 0) + 1;
      if (env.fsListFail) return { code: 503, body: { error: { message: 'busy' } } };
      const when = (t) => (/^t\d+$/.test(String(t)) ? new Date(FS_EPOCH + Number(String(t).slice(1)) * 1000).toISOString() : t);
      const documents = ids.slice(at, at + size).map(id => ({ name: 'projects/nikhils-world/databases/(default)/documents/appdata/' + id, updateTime: (env.fsAt && env.fsAt[id]) || when(env.fs[id].updateTime), fields: Object.fromEntries(Object.entries(env.fs[id].fields).filter(([k]) => !mask.length || mask.includes(k))) }));
      return { code: 200, body: { documents, ...(at + size < ids.length ? { nextPageToken: String(at + size) } : {}) } };
    }
    if ((m = FS_RE.exec(c.url))) {
      const id = decodeURIComponent(m[1]), q = new URLSearchParams(m[3] || ''), doc = env.fs[id];
      if (c.method === 'get') return doc ? { code: 200, body: { name: id, fields: doc.fields, updateTime: doc.updateTime } } : { code: 404, body: { error: { status: 'NOT_FOUND' } } };
      if (c.method === 'patch') {
        if (env.fsFail && env.fsFail(id, c)) return { code: 400, body: { error: { status: 'FAILED_PRECONDITION', message: 'changed' } } };
        if (q.get('currentDocument.exists') === 'false' && doc) return { code: 409, body: { error: { status: 'ALREADY_EXISTS' } } };
        if (q.get('currentDocument.updateTime') && (!doc || doc.updateTime !== q.get('currentDocument.updateTime'))) return { code: 400, body: { error: { status: 'FAILED_PRECONDITION' } } };
        env.fs[id] = { fields: Object.assign({}, doc ? doc.fields : {}, c.body.fields), updateTime: 't' + (++env.fsTick) };
        q.getAll('updateMask.fieldPaths').forEach(k => { if (!(k in c.body.fields)) delete env.fs[id].fields[k]; }); // a field in the mask without a value is removed
        env.fsWrites.push({ id, mask: q.getAll('updateMask.fieldPaths'), auth: c.headers.Authorization });
        return { code: 200, body: { name: id, updateTime: env.fs[id].updateTime } };
      }
      if (c.method === 'delete') { delete env.fs[id]; env.fsDeletes.push(id); return { code: 200, body: {} }; }
    }
    // Several docs in one commit: every precondition is checked first, then all of it lands or none of it.
    if (FS_COMMIT_RE.test(c.url) && c.method === 'post') {
      const writes = c.body.writes.map(w => ({ ...w, id: w.update.name.replace(/^projects\/nikhils-world\/databases\/\(default\)\/documents\/appdata\//, '') }));
      const refused = env.fsCommitFail && env.fsCommitFail(writes, c);
      if (refused) return refused;
      for (const w of writes) {
        const doc = env.fs[w.id], need = w.currentDocument || {};
        if (need.exists === false && doc) return { code: 409, body: { error: { status: 'ALREADY_EXISTS' } } };
        if (need.updateTime && (!doc || doc.updateTime !== need.updateTime)) return { code: 400, body: { error: { status: 'FAILED_PRECONDITION' } } };
      }
      writes.forEach(w => {
        const fields = w.updateMask ? Object.assign({}, env.fs[w.id] ? env.fs[w.id].fields : {}, w.update.fields) : w.update.fields;
        env.fs[w.id] = { fields, updateTime: 't' + (++env.fsTick) };
        env.fsWrites.push({ id: w.id, mask: w.updateMask ? w.updateMask.fieldPaths : null, auth: c.headers.Authorization, commit: true });
      });
      return { code: 200, body: { writeResults: writes.map(() => ({})) } };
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
    // Dec 12, 2026: a recording in parts waits until it has been quiet 60 minutes (it was sorted at once when part 2 was shorter than part 1).
    ok(env.gemCalls.length === 0, 'both parts written: it waits for the recording to be quiet (Dec 12)');
    env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(env.gemCalls.length === 1 && !('20261127T004500Z_Ski' in JSON.parse(env.props.SORT_QUEUE || '{}')) && env.run('(function () { return nwiGetList_("SORT_DONE").indexOf("20261127T004500Z_Ski") >= 0; })'), 'both parts are sorted as one recording, once it has been quiet 60 minutes, with one Gemini call');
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
    ok(pred && pred.prediction === SKI_ANSWER.predictions[0].prediction && pred.before >= 0 && pred.before <= 10 && pred.est.before && JSON.stringify(pred.tags) === '["car"]' && pred.stepNotes[0].note === pred.prediction && pred.time === '15:45', 'Predictions: a prediction-log entry for Thursday with its step 1 note, tags, and an explicitly flagged before estimate');
    const reps = log.filter(e => e.practiceId === 'pause-contain-return');
    ok(reps.length === 2 && reps[0].id !== reps[1].id && reps[0].note === 'a few times in the shower', 'reps: two Pause, Contain, Return entries; a practice not in the playbook is not logged');
    const wrong = env.fsVal('practice_wrong_2026_11').entries[0];
    ok(wrong && wrong.what === SKI_ANSWER.wrong[0].what && JSON.stringify(wrong.who) === '["Corky"]' && wrong.did === '' && wrong.part === '' && env.fsVal('practice_wrong_2026_11').month === '2026_11', 'Went wrong: a new month doc with the entry');
    const old = env.fsVal('practice_log_2026_11_24').entries.find(e => e.id === 'e_wait1');
    ok(old.outcome === 'I skied and enjoyed it' && old.result === "didn't" && old.edits.some(x => x.field === 'outcome') && old.edits.some(x => x.field === 'result') && old.est.after && old.outcomeBd && old.outcomeAt && old.stepNotes.map(s => s.step).join() === '1,3,4' && old.before === 3, 'outcome: the waiting prediction gets what happened and the result, with edits, like "Add what happened"');
    const caps = env.fsVal('dump_captures_2026_11').entries.filter(c => c.id !== 'd_old');
    eq(caps.map(c => c.tag), ['joy:', 'wrong:', 'predict:', 'predict outcome:'], 'Brain Dump lines: one capture each for the joy, Went wrong, prediction and outcome');
    // Dec 2 (his Dec 1 feedback): the NW Inbox writes these lines into the Brain Dump itself (BdSend.gs); until then they waited for a device.
    ok(caps.every(c => c.status === 'sent' && c.dev === 'NW Inbox' && Array.isArray(c.sentParas) && c.day === '2026-11-26' && c.at === '2026-11-27T00:45:00.000Z'), '...written into the Brain Dump by the NW Inbox itself, for Thursday (no device needed)');
    eq(caps.map(c => c.text), ['making the garlic bread and just laughing together, Corky, Sophie and I in the kitchen · with Corky, Sophie', 'I left the bathroom window open and Corky yelled at me about it · with: Corky', SKI_ANSWER.predictions[0].prediction, "I skied and enjoyed it (didn't) · result guessed"], "...in the app's own line shapes");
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
    // Changed on purpose (Dec 13, Codex review of PR 47): after three tries the memo is no longer marked done with nothing filed; it
    // stays waiting and is tried again once a day (VR1). The line under the memo still says it was not sorted.
    ok(JSON.parse(env.props.SORT_QUEUE)['20261127T004500Z_Ski'].next > env.run('(function () { return Date.now(); })') && /^\(not sorted into Nikhil's World: Gemini busy.*; it is tried again each day\)$/.test(sortedLines(env)[0] || ''), 'after three tries it waits a day (still in line), and the line under the memo says it was not sorted yet');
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

// ── Rollover, lookups across transcript docs, pointer lines (Nov 29, 2026) ──
const SRCL = (id) => 'Source audio: https://drive.google.com/file/d/' + id + '/view';
const H1 = (t) => ({ text: t, heading: 'HEADING1' });
function mkDoc(env, id, name, items) { // a doc with a fixed id (an older transcript doc, or the current one)
  const d = { id, name, children: [] };
  d.children = (items && items.length ? items : ['']).map(i => Object.assign({ attrs: {}, doc: d }, typeof i === 'string' ? { text: i, heading: 'NORMAL' } : i));
  env.docs[id] = d; env.addFile({ id, name, mime: DOC });
  return d;
}
const fill = (env, id, n) => { const d = env.docs[id]; d.children.push({ text: 'z'.repeat(n), heading: 'NORMAL', attrs: {}, doc: d }); }; // makes the doc n characters longer
const docLen = (d) => d.children.map(c => c.text).join('\n').length;
const callIn = (env, code) => env.run('(function () { return ' + code + '; })');
const ptext = (env, name) => env.run('(function () { return nwiGetText_(' + JSON.stringify(name) + '); })'); // a stored text, whatever pieces hold it
function partRoll() {
  console.log('\n[V8. The transcript doc rolls over past 900,000 characters]');
  {
    const env = cloudEnv();
    const folder = env.DriveApp.createFolder('Transcripts folder');
    env.drive.files[AUTO_DOC].parent = folder.getId();
    env.docs[AUTO_DOC].children[0].text = 'x'.repeat(900000);
    env.addAudio('20261115 023900-R1.m4a', 'First memo, written when the doc is exactly at the limit.', 9);
    env.twoRuns();
    ok(env.props.TRANSCRIPTS_DOC_ID === AUTO_DOC && env.auto().some(x => /First memo/.test(x)), 'at exactly 900,000 characters it still writes to the current doc');
    ok(env.props.TRANSCRIPTS_DOC_IDS === AUTO_DOC && Object.keys(env.docs).every(id => !/ \(2\)$/.test(env.docs[id].name)), 'TRANSCRIPTS_DOC_IDS was made with the first doc only, and no new doc yet');
    env.addAudio('20261115 024500-R2.m4a', 'Second memo, past the limit.', 9);
    env.twoRuns();
    const cur = env.props.TRANSCRIPTS_DOC_ID, fresh = env.docs[cur];
    ok(cur !== AUTO_DOC && fresh && fresh.name === 'NW Inbox — Automatic Voice Memo Transcripts (2)', 'past 900,000 characters a new doc "NW Inbox — Automatic Voice Memo Transcripts (2)" is made and saved as TRANSCRIPTS_DOC_ID');
    ok(env.props.TRANSCRIPTS_DOC_IDS === AUTO_DOC + ',' + cur, 'TRANSCRIPTS_DOC_IDS lists the docs, oldest first');
    ok(env.drive.files[cur].parent === folder.getId(), 'the new doc is in the same folder as the doc it follows');
    ok(texts(fresh).some(x => /Second memo/.test(x)) && !texts(env.docs[AUTO_DOC]).some(x => /Second memo/.test(x)) && texts(env.docs[AUTO_DOC]).some(x => /First memo/.test(x)), 'the second memo is written in the new doc; the first stays in the old one');
    ok(env.logRows().some(r => /transcript doc passed 900000 characters/.test(r[5]) && r[5].includes(cur)), 'the log sheet says so');
    env.addAudio('20261115 025000-R3.m4a', 'Third memo.', 9);
    env.twoRuns();
    ok(env.props.TRANSCRIPTS_DOC_ID === cur && texts(env.docs[cur]).some(x => /Third memo/.test(x)) && env.props.TRANSCRIPTS_DOC_IDS === AUTO_DOC + ',' + cur, 'the next memo goes to the same new doc; no third doc');
  }
  {
    // A run of several memos can pass the limit part way through: the next file goes to the new doc.
    const env = cloudEnv();
    env.addAudio('20261115 023900-M1.m4a', 'Big memo. ' + 'a'.repeat(901000), 300);
    env.addAudio('20261115 024500-M2.m4a', 'Small memo after the big one.', 9);
    env.twoRuns();
    const cur = env.props.TRANSCRIPTS_DOC_ID;
    ok(cur !== AUTO_DOC && texts(env.docs[AUTO_DOC]).some(x => /Big memo/.test(x)) && texts(env.docs[cur]).some(x => /Small memo after/.test(x)) && !texts(env.docs[AUTO_DOC]).some(x => /Small memo after/.test(x)), 'the limit is checked before every file: the memo after a very long one goes to the new doc');
  }
  {
    // The doc made by hand on Nov 28 is the current one and TRANSCRIPTS_DOC_IDS is not set: it is seeded with the first doc, then the current.
    const CUR = '1R3Ga1ifgPAv8fXTJXP4YC88X2Wj66aP78h_A09cgKmY';
    const env = cloudEnv({ props: { TRANSCRIPTS_DOC_ID: CUR } });
    mkDoc(env, CUR, 'NW Inbox — Automatic Voice Memo Transcripts (from Nov 28)');
    ok(!env.props.TRANSCRIPTS_DOC_IDS, 'TRANSCRIPTS_DOC_IDS is not set to begin with');
    env.addAudio('20261115 023900-S1.m4a', 'Memo for the doc from Nov 28.', 9);
    env.twoRuns();
    ok(env.props.TRANSCRIPTS_DOC_IDS === AUTO_DOC + ',' + CUR, 'it is seeded: 18IPx6CCBQF9otXvNJt7fbMQ5bNfDSFwcuvey_II6Rxs, then the current TRANSCRIPTS_DOC_ID');
    ok(texts(env.docs[CUR]).some(x => /Memo for the doc from Nov 28/.test(x)) && !texts(env.docs[AUTO_DOC]).some(x => /Memo for the doc/.test(x)), 'the memo is written to the current doc');
    fill(env, CUR, 900000);
    env.addAudio('20261115 024500-S2.m4a', 'Memo after the doc from Nov 28 filled.', 9);
    env.twoRuns();
    ok(env.docs[env.props.TRANSCRIPTS_DOC_ID].name === 'NW Inbox — Automatic Voice Memo Transcripts (3)' && env.props.TRANSCRIPTS_DOC_IDS.split(',').length === 3, 'with two docs known the next one is "(3)"');
    // Seeding when the current doc IS the first doc lists it once.
    const e2 = cloudEnv(); e2.run('nwiTranscriptIds_');
    ok(e2.props.TRANSCRIPTS_DOC_IDS === AUTO_DOC, 'the first doc is listed once when it is also the current doc');
  }
  {
    const env = cloudEnv();
    env.props.TRANSCRIPTS_DOC_IDS = 'someOtherDoc'; // a list that does not hold the current doc
    let err = null; try { env.run('runVoiceInbox'); } catch (e) { err = e; }
    ok(err && /TRANSCRIPTS_DOC_ID .* is not in TRANSCRIPTS_DOC_IDS/.test(err.message) && /Legacy Docs are blocked/.test(err.message), 'a TRANSCRIPTS_DOC_ID that is not in the list is refused, as the single pinned id was');
    const e2 = cloudEnv(); delete e2.props.TRANSCRIPTS_DOC_ID; err = null;
    try { e2.run('runVoiceInbox'); } catch (e) { err = e; }
    ok(err && /Set TRANSCRIPTS_DOC_ID/.test(err.message), 'no TRANSCRIPTS_DOC_ID: asks for it');
    const e3 = cloudEnv(); e3.props.ROLLING_DOC_ID = AUTO_DOC; err = null;
    try { e3.run('runVoiceInbox'); } catch (e) { err = e; }
    ok(err && /ROLLING_DOC_ID must differ/.test(err.message), 'the rolling doc must still differ from the transcript doc');
  }
  {
    // Lists longer than one 8,000-character piece: ids at a piece boundary stay whole (they used to be cut in two).
    const env = makeEnv();
    const ids = Array.from({ length: 500 }, (_, i) => '1' + String(i).padStart(5, '0') + 'abcdefghijklmnopqrstuvwxyzABCDEF'.slice(0, 27));
    env.run(`(function () { nwiSetList_('L', ${JSON.stringify(ids)}); })`);
    eq(env.run(`(function () { return nwiGetList_('L'); })`), ids, 'a list of 500 ids (more than one stored piece) reads back whole and in order');
    ok(Object.keys(env.props).filter(k => /^L_/.test(k) && k !== 'L_GEN').length === 3 && Object.keys(env.props).filter(k => /^L_/.test(k) && k !== 'L_GEN').every(k => env.props[k].length <= 8000), '...stored in pieces of 8,000 characters');
    env.run(`(function () { nwiSetList_('L', ['a']); })`);
    ok(Object.keys(env.props).filter(k => /^L_/.test(k) && k !== 'L_GEN').length === 1 && ptext(env, 'L') === 'a', 'a shorter list removes the extra pieces');
  }

  console.log('\n[V9. A retry, a later part and the sorter find memos in an earlier transcript doc]');
  {
    // The retry comes after a rollover: the memo is saved in the old doc, so it is not written again and not sent to the worker again.
    const env = cloudEnv();
    mkDoc(env, 'docNew', 'NW Inbox — Automatic Voice Memo Transcripts (2)');
    env.props.TRANSCRIPTS_DOC_IDS = AUTO_DOC + ',docNew'; env.props.TRANSCRIPTS_DOC_ID = 'docNew';
    const rec = env.addAudio('20261115 023900-L1.m4a', 'Task, call the bank.', 9);
    const block = '(voice memo, 2:39 AM, 9 s, automatic draft, speakers as heard)\nTask, call the bank.\n' + SRCL(rec.id);
    env.docs[AUTO_DOC].children = [H1('Sun, Nov 15, 2026'), { text: block, heading: 'NORMAL' }].map(c => Object.assign({ attrs: {}, doc: env.docs[AUTO_DOC] }, c));
    env.twoRuns();
    ok(env.jobs.length === 0 && where(env, rec) === 'Done', 'the memo saved in the earlier doc is found: nothing is sent to the worker again and the file is finished');
    ok(texts(env.docs.docNew).filter(x => x.includes(rec.id)).length === 0 && texts(env.docs[AUTO_DOC]).filter(x => x.includes(rec.id)).length === 1, 'it is not written a second time, in the new doc or the old one');
    ok(env.run('nwiRollingDoc_') && Object.values(env.docs).some(d => d.name === ROLLING && texts(d).some(x => x === block)), 'the rolling doc still gets its copy of the saved memo');
  }
  const twoParts = (fullSize) => { // part 1 is written; then the old doc grows to fullSize characters; then part 2 arrives
    const env = cloudEnv({ props: { SORT_ENABLED: 'false' } }); // (this check is about where the parts go; with both parts written the sorter would run now, with no Gemini here)
    const a = env.addAudio(RECLY_A, 'First part of the walk.', 300);
    env.twoRuns();
    ok(env.auto().some(x => x.startsWith('(voice memo, ')), '(part 1 is written)');
    fill(env, AUTO_DOC, fullSize);
    const b = env.addAudio(RECLY_B, 'Second part of the walk.', 137);
    env.twoRuns();
    return { env, a, b };
  };
  {
    const { env, b } = twoParts(905000 - 100);
    const cur = env.props.TRANSCRIPTS_DOC_ID, old = texts(env.docs[AUTO_DOC]);
    const at = old.findIndex(x => x.startsWith('(voice memo, '));
    ok(cur !== AUTO_DOC && old[at + 1] && /^\(continued, part 2 of 2, \d{1,2}:\d{2} [AP]M, 2 min 17 s\)/.test(old[at + 1]) && old[at + 1].endsWith('/d/' + b.id + '/view'), 'part 2 goes right under part 1 in the earlier doc when that doc has room');
    ok(texts(env.docs[cur]).filter(Boolean).length === 0, '...and nothing is written to the new doc');
  }
  {
    const { env, b } = twoParts(1000000);
    const cur = env.props.TRANSCRIPTS_DOC_ID, fresh = texts(env.docs[cur]);
    ok(cur !== AUTO_DOC && fresh[0] === 'Sun, Nov 15, 2026' && /^\(continued, part 2 of 2, \d{1,2}:\d{2} [AP]M, 2 min 17 s\)/.test(fresh[1]) && fresh[1].endsWith('/d/' + b.id + '/view'), 'when the earlier doc has no room part 2 goes into the new doc, under its day');
    ok(!texts(env.docs[AUTO_DOC]).some(x => x.startsWith('(continued')), '...and the full doc is not written to');
    const n = fresh.length; env.twoRuns();
    ok(texts(env.docs[cur]).length === n, 'running again writes nothing twice');
  }
  {
    // The sorter reads a memo that is in the earlier doc, and puts its line under the memo there.
    const mk = (full) => {
      const env = sortEnv({ props: { SORT_ENABLED: 'false' } }); // the memo is only written now; it is queued by hand below, once its doc is an earlier one
      env.sortAnswer = { joys: [{ what: 'laughed with Corky while making garlic bread', who: ['Corky'], quote: 'I laughed with Corky while making garlic bread today and it felt really good' }], predictions: [], outcomes: [], wrong: [], reps: [] };
      const rec = env.addAudio('20261126 101500-J1.m4a', 'I laughed with Corky while making garlic bread today and it felt really good.', 20);
      env.twoRuns();
      mkDoc(env, 'docNew', 'NW Inbox — Automatic Voice Memo Transcripts (2)');
      env.props.TRANSCRIPTS_DOC_IDS = AUTO_DOC + ',docNew'; env.props.TRANSCRIPTS_DOC_ID = 'docNew';
      if (full) fill(env, AUTO_DOC, 1000000);
      env.props.SORT_ENABLED = 'true';
      env.run(`(function () { nwiSortQueue_({ id: ${JSON.stringify(rec.id)}, recorded: new Date('2026-11-26T19:15:00Z') }, null, ''); })`);
      env.run('sortVoiceNow');
      return env;
    };
    const env = mk(false);
    ok(env.gemCalls.length === 1 && env.gemCalls[0].body.contents[0].parts[0].text.includes('I laughed with Corky'), 'the sorter finds a memo in the earlier doc and sorts it');
    ok(env.fsVal('practice_joy_2026_11').entries.some(e => e.source === 'voice' && e.who.join() === 'Corky'), '...the joy is filed');
    const old = texts(env.docs[AUTO_DOC]), at = old.findIndex(x => x.startsWith('(voice memo, '));
    ok(/^\(sorted into Nikhil's World: Joys 1\)$/.test(old[at + 1] || '') && texts(env.docs.docNew).filter(Boolean).length === 0, 'the line says what was filed, under the memo in the earlier doc');
    const full = mk(true);
    ok(full.fsVal('practice_joy_2026_11').entries.some(e => e.source === 'voice') && !texts(full.docs[AUTO_DOC]).some(x => /^\(sorted into/.test(x)) && full.logRows().some(r => /line not written under the memo, its transcript doc is full/.test(r[5])) && full.logRows().some(r => /^sort: \(sorted into Nikhil's World: Joys 1\)/.test(r[5])), 'a doc with no room is left as it is: the joy is still filed, and the log sheet has the line');
  }

  console.log('\n[V10. A long memo is one pointer line in the Brain Dump (the app\'s rule for long text)]');
  {
    const env = makeEnv({ now: '2026-11-15T18:00:00Z' });
    const when = "new Date('2026-11-15T11:39:00Z')"; // 2:39 AM in Anchorage
    const text = (tag, lines, later) => env.run(`(function () { return nwiBrainDumpText_(${when}, ${JSON.stringify(tag)}, ${JSON.stringify(lines)}, ${!!later}, 'DOCID'); })`);
    const ten = 'abcdefghij';
    eq(text('task', ['Task, ' + ten].concat(Array(11).fill(ten))), 'task: ' + [ten].concat(Array(11).fill(ten)).join('\n') + ' (voice, 2:39 AM)', '12 lines: copied in full, as before');
    eq(text('task', ['Task, ' + ten].concat(Array(12).fill(ten))), "task: voice memo, 13 lines, 142 characters, starts 'abcdefghij', full text: https://docs.google.com/document/d/DOCID/edit (voice, 2:39 AM)", '13 lines: one pointer line, in the app\'s shape (tag, lines, characters, start, link, stamp)');
    eq(text('', ['x'.repeat(1500)]), 'x'.repeat(1500) + ' (voice, 2:39 AM)', '1,500 characters: copied in full');
    eq(text('', ['y'.repeat(1501)]), "voice memo, 1 lines, 1,501 characters, starts '" + 'y'.repeat(60) + "…', full text: https://docs.google.com/document/d/DOCID/edit (voice, 2:39 AM)", '1,501 characters: pointer line; the start is the first 60 characters and "…"; the count has a thousands comma');
    eq(text('', ['Nikhil: ' + 'q'.repeat(1600), 'Speaker 2: hello']), "voice memo, 2 lines, 1,625 characters, starts 'Nikhil: " + 'q'.repeat(52) + "…', full text: https://docs.google.com/document/d/DOCID/edit (voice, 2:39 AM)", 'speaker labels are part of the start, and the pointer line has no labels on lines of its own');
    eq(text('note', ['more words'].concat(Array(13).fill(ten)), true), "note: (continued) voice memo, 14 lines, 143 characters, starts 'more words', full text: https://docs.google.com/document/d/DOCID/edit (voice, 2:39 AM)".replace('143', String(['more words'].concat(Array(13).fill(ten)).join('\n').length)), 'a later part is marked (continued)');
  }
  {
    const env = cloudEnv();
    const lines = Array.from({ length: 14 }, (_, i) => 'Line ' + (i + 1) + ' of a long memo about the week, with a few more words so that it is long.');
    env.addAudio('20261115 023900-P1.m4a', 'Task, ' + lines.join('\n'), 120);
    env.addAudio('20261115 025000-P2.m4a', 'Short memo that stays in full.', 9);
    env.twoRuns();
    const bd = env.bdTexts();
    const ptr = bd.filter(x => /^task: voice memo, /.test(x));
    ok(ptr.length === 1 && ptr[0] === "task: voice memo, 14 lines, " + String(lines.join('\n').length).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + " characters, starts '" + lines[0].slice(0, 60) + "…', full text: https://docs.google.com/document/d/" + AUTO_DOC + '/edit (voice, 2:39 AM)', 'a 14-line memo makes one pointer line in the Brain Dump, linked to the transcript doc → ' + ptr[0]);
    ok(!bd.some(x => /Line 7 of a long memo/.test(x)) && env.auto().some(x => /Line 7 of a long memo/.test(x)), '...its full text stays in the transcript doc only');
    ok(bd.includes('Short memo that stays in full. (voice, 2:50 AM)'), 'a short memo is copied in full, as before');
    ok(env.logRows().some(r => /Brain Dump: task line added \(pointer line: long memo\)/.test(r[5])), 'the log says it was a pointer line');
    // After a rollover the link is to the doc that holds the memo.
    fill(env, AUTO_DOC, 900000);
    env.addAudio('20261115 031000-P3.m4a', 'Note, ' + lines.join('\n'), 120);
    env.twoRuns();
    ok(bd.length < env.bdTexts().length && env.bdTexts().some(x => x.includes('/document/d/' + env.props.TRANSCRIPTS_DOC_ID + '/edit (voice, 3:10 AM)')) && env.props.TRANSCRIPTS_DOC_ID !== AUTO_DOC, 'after a rollover the pointer line links to the new doc');
  }
}

// ── The backfill of old voice memos (Backfill.gs, Nov 29, 2026) ──
const ID_SKI = '1aHGONsGrOGFR8DZ4egWr8YMQHDCgqyYj';
const BF_LONG = Array.from({ length: 14 }, (_, i) => 'Line ' + (i + 1) + ' of a long rambling memo about the week and how it went, with enough words to be long.');
const BF_NOW = Date.parse('2026-11-29T20:00:00Z'); // the scripts' clock in these tests
function bfEnv(opts = {}) {
  const env = sortEnv({ now: '2026-11-29T20:00:00Z', props: opts.props });
  env.sortAnswer = opts.answer || { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
  const CUR = '1R3Ga1ifgPAv8fXTJXP4YC88X2Wj66aP78h_A09cgKmY';
  env.CUR = CUR;
  const e = (head, body, id) => ({ text: head + '\n' + body + '\n' + SRCL(id), heading: 'NORMAL' });
  const hdr = (time) => '(voice memo, ' + time + ', 1 min 0 s, automatic draft, speakers as heard)';
  const long = BF_LONG.join('\n');
  const bulk = Array.from({ length: 14 }, (_, i) => e(hdr('8:' + String(i * 2).padStart(2, '0') + ' AM'), 'Note, bulk memo number ' + (i + 1) + '.', 'bulk' + String(i + 1).padStart(2, '0')));
  // The old doc, newest day first; inside a day the memos are in the order they arrived (not always time order).
  mkDoc(env, AUTO_DOC + '_x', 'unused'); delete env.docs[AUTO_DOC + '_x']; delete env.drive.files[AUTO_DOC + '_x'];
  env.docs[AUTO_DOC].children = [
    H1('Thu, Nov 26, 2026'),
    e('(voice memo, 3:45 PM, auto-transcribed from Recording 274.m4a)\nAutomatic draft — audio coverage and speaker labels not verified.', 'Speaker 1: So I did the cascade thing a few times in the shower.', ID_SKI),
    H1('Wed, Nov 18, 2026'), ...bulk,
    H1('Tue, Nov 17, 2026'),
    e('(voice memo, 1:00 PM, auto-transcribed from 20261117T220000Z_Dinner_p001.m4a)', 'First half of the dinner talk.', 'idD1'),
    e('(voice memo, 1:00 PM, auto-transcribed from 20261117T220000Z_Dinner_p002.m4a)', 'Second half of the dinner talk.', 'idD2'),
    H1('Mon, Nov 16, 2026'),
    e(hdr('2:39 PM'), 'I went for a walk and it was lovely.', 'idW1'),
    { text: '(continued, part 2, 1 min 5 s)\nThe second part is about the dog.\n' + SRCL('idW2'), heading: 'NORMAL' },
    e(hdr('9:05 AM'), 'Task, call the bank about the card.', 'idT1'),
    e(hdr('4:00 PM'), 'Work, send the survey reminder.', 'idWork'),
    e(hdr('4:10 PM'), 'Private, a thing only for me.', 'idPriv'),
    e(hdr('5:00 PM'), long, 'idLong'),
    H1('Sat, Nov 14, 2026'),
    e(hdr('9:00 PM'), 'Before the backfill starts.', 'idOld'),
  ].map(c => Object.assign({ attrs: {}, doc: env.docs[AUTO_DOC] }, c));
  mkDoc(env, CUR, 'NW Inbox — Automatic Voice Memo Transcripts (from Nov 28)', [
    H1('Sat, Nov 28, 2026'),
    e(hdr('12:30 PM'), 'Joy, garlic bread with Corky.', 'idLive'),
    e(hdr('12:40 PM'), 'Note, an idea the live script already put in the Brain Dump.', 'idHalf'),
    e(hdr('12:50 PM'), 'Note, one the live script already queued.', 'idQ'),
  ]);
  env.props.TRANSCRIPTS_DOC_ID = CUR;
  // Drive files (names are how the key of a recording is found; a file Drive does not have gets its id as key).
  const f = (id, name) => env.addFile({ id, name, mime: 'audio/x-m4a', size: 4000, parent: env.done.getId() });
  f(ID_SKI, 'Recording 274.m4a'); f('idW1', '20261116T233900Z_Walk_p001.m4a'); f('idW2', '20261116T233900Z_Walk_p002.m4a');
  f('idT1', '20261116 090500-T1.m4a'); f('idD1', '20261117T220000Z_Dinner_p001.m4a'); f('idD2', '20261117T220000Z_Dinner_p002.m4a');
  f('idLive', '20261128T213000Z_Live_p001.m4a'); f('idHalf', '20261128T214000Z_Half_p001.m4a'); f('idQ', '20261128T215000Z_Q_p001.m4a');
  // Brain Dump: the live script wrote the Nov 28 lines; the app wrote one under Nov 17; Nov 16, 18 and 26 have no heading yet.
  env.bd.children = [H1('Saturday, Nov 28, 2026'), 'garlic bread with Corky. (voice, 12:30 PM)', 'Note an idea the live script already put in the Brain Dump. (voice, 12:40 PM)',
    H1('Tuesday, Nov 17, 2026'), "app line (from Nikhil's World, 9:00 AM)", H1('Saturday, Nov 14, 2026'), 'older line'].map(t => Object.assign({ attrs: {}, doc: env.bd }, typeof t === 'string' ? { text: t, heading: 'NORMAL' } : t));
  // What the live script has already done: idLive fully, idHalf its Brain Dump line, idQ its place in the sort queue.
  env.props.VOICE_BD_WRITTEN_0 = 'idLive,idHalf';
  env.props.SORT_DONE_0 = '20261128T213000Z_Live'; // the live script's key for a Recly recording is its base name
  env.props.SORT_QUEUE = JSON.stringify({ '20261128T215000Z_Q': { ids: ['idQ'], at: '2026-11-28T21:50:00.000Z', first: BF_NOW - 4200000, last: BF_NOW - 3900000 } }); // queued over an hour ago (quiet time since Dec 12)
  return env;
}
const bdHeads = (env) => env.bd.children.filter(c => c.heading === 'HEADING1').map(c => c.text);
const bfLog = (env) => env.logRows().filter(r => r[1] === 'backfill').map(r => r[5]);
function partBackfill() {
  console.log('\n[V11. Backfill: the old memos reach the Brain Dump and the sort queue]');
  const env = bfEnv();
  const sizes = [];
  const orig = env.ctx.nwiSortSave_;
  env.ctx.nwiSortSave_ = (q) => { sizes.push([Object.keys(q).length, JSON.stringify(q).length]); return orig(q); };
  env.run('backfillVoiceMemos');
  const idx = JSON.parse(ptext(env, 'BACKFILL_INDEX'));
  eq(idx.map(r => r.k), ['idT1', '20261116T233900Z_Walk', 'idLong', '20261117T220000Z_Dinner'].concat(Array.from({ length: 14 }, (_, i) => 'bulk' + String(i + 1).padStart(2, '0'))).concat([ID_SKI, '20261128T213000Z_Live', '20261128T214000Z_Half', '20261128T215000Z_Q']), 'the list: recordings from Nov 16 on, oldest first; work, private and the memo before Nov 16 are left out');
  eq(idx[1].ids, ['idW1', 'idW2'], 'a recording\'s parts are one recording (a "(continued, part 2" line under its entry)');
  eq(idx[3].ids, ['idD1', 'idD2'], '...and so are older entries that name their _p001 and _p002 files');
  eq(idx[1].at, '2026-11-16T23:39:00.000Z', 'its time is the entry\'s own (2:39 PM on Nov 16, Alaska time)');
  ok(ptext(env, 'SORT_DONE').split(',').includes(ID_SKI), 'the Nov 26, 3:45 PM file is in SORT_DONE before the backfill starts');
  ok(bfLog(env)[0].startsWith('backfill: reading the transcript docs from 2026-11-16') && bfLog(env).some(r => /22 recordings found in 2 transcript doc\(s\) from 2026-11-16 \(left out: 1 work, 1 private, 0 with no words, 0 parts held: file name unknown\)/.test(r)), 'the log sheet says what it found → ' + bfLog(env).join(' | '));
  const cur1 = JSON.parse(env.props.BACKFILL_CURSOR);
  ok(cur1.n === 7 && !cur1.done && cur1.total === 22, 'the first step takes 7 recordings (the queue already holds 1 of the 8) → ' + JSON.stringify(cur1));
  const q1 = JSON.parse(env.props.SORT_QUEUE);
  ok(Object.keys(q1).length === 8 && JSON.stringify(q1).length < 8000 && q1['20261128T215000Z_Q'], 'the queue holds 8 recordings, under 8,000 characters');
  const one = q1['20261116T233900Z_Walk'];
  ok(one && one.ids.join() === 'idW1,idW2' && one.at === '2026-11-16T23:39:00.000Z' && BF_NOW - one.last > 20 * 60000, 'a queued recording has all its parts, its own time, and is ready to be sorted at once');

  // Brain Dump
  const bd = env.bdTexts();
  eq(bdHeads(env), ['Saturday, Nov 28, 2026', 'Wednesday, Nov 18, 2026', 'Tuesday, Nov 17, 2026', 'Monday, Nov 16, 2026', 'Saturday, Nov 14, 2026'], 'the days that had no heading get one, in date order (newest first), after the first 7 recordings');
  const at16 = bd.indexOf('Monday, Nov 16, 2026');
  eq(bd.slice(at16 + 1, at16 + 4), [
    'task: call the bank about the card. (voice, 9:05 AM)',
    'I went for a walk and it was lovely.\nThe second part is about the dog. (voice, 2:39 PM)',
    'voice memo, 14 lines, ' + BF_LONG.join('\n').length.toLocaleString('en-US') + " characters, starts '" + BF_LONG[0].slice(0, 60) + "…', full text: https://docs.google.com/document/d/" + AUTO_DOC + '/edit (voice, 5:00 PM)',
  ], 'Nov 16 in time order although the doc has them out of order: the tagged memo; the two parts as one untagged line; the long memo as one pointer line with its link');
  ok(!bd.some(x => /survey reminder|thing only for me|Before the backfill/.test(x)), 'work, private and older memos are not copied');
  eq(bd.slice(bd.indexOf('Tuesday, Nov 17, 2026') + 1, bd.indexOf('Tuesday, Nov 17, 2026') + 3), ['First half of the dinner talk.\nSecond half of the dinner talk. (voice, 1:00 PM)', "app line (from Nikhil's World, 9:00 AM)"], 'a day that has a heading: the voice line goes right under it; what the app wrote stays');
  ok(bd.includes('Saturday, Nov 28, 2026') && bd[bd.indexOf('Saturday, Nov 28, 2026') + 1] === 'garlic bread with Corky. (voice, 12:30 PM)', 'lines the live script wrote are not touched');
  const written = ptext(env, 'VOICE_BD_WRITTEN').split(',');
  ok(['idT1', 'idW1', 'idW2', 'idLong', 'idD1', 'idD2', 'bulk01', 'bulk02', 'bulk03'].every(id => written.includes(id)), 'the files of each recording are marked in VOICE_BD_WRITTEN');

  // The rest, with the voice timer: each run tops the queue up to 8, then sorts.
  let runs = 0;
  while (!JSON.parse(env.props.BACKFILL_CURSOR).done && runs++ < 12) env.run('runVoiceInbox');
  const cur = JSON.parse(env.props.BACKFILL_CURSOR);
  ok(cur.done && cur.n === 22 && runs <= 6, 'the voice runs finish the list (' + runs + ' runs)');
  ok(sizes.length > 3 && sizes.every(s => s[0] <= 8 && s[1] <= 8000), 'the queue never held more than 8 recordings or 8,000 characters → ' + JSON.stringify(sizes.slice(0, 8)));
  eq(bfLog(env).slice(-1), ['backfill done'], 'the log sheet ends with "backfill done"');
  ok(bfLog(env).some(r => /^backfill: 22 of 22 recordings handled/.test(r)), 'it logs its progress');
  const all = env.bdTexts();
  eq(bdHeads(env), ['Saturday, Nov 28, 2026', 'Thursday, Nov 26, 2026', 'Wednesday, Nov 18, 2026', 'Tuesday, Nov 17, 2026', 'Monday, Nov 16, 2026', 'Saturday, Nov 14, 2026'], 'every day has its heading in date order');
  const at18 = all.indexOf('Wednesday, Nov 18, 2026');
  eq(all.slice(at18 + 1, at18 + 15).map(x => x.replace(/^note: bulk memo number (\d+)\. \(voice, (.*)\)$/, '$1@$2')), Array.from({ length: 14 }, (_, i) => (i + 1) + '@8:' + String(i * 2).padStart(2, '0') + ' AM'), 'Nov 18: fourteen memos, in time order, although they were added in different steps');
  eq(all.slice(all.indexOf('Thursday, Nov 26, 2026') + 1, all.indexOf('Thursday, Nov 26, 2026') + 2), ['Nikhil: So I did the cascade thing a few times in the shower. (voice, 3:45 PM)'.replace('Nikhil: ', 'Speaker 1: ')], 'the Nov 26, 3:45 PM memo got its Brain Dump line although it is in SORT_DONE');
  ok(all.filter(x => /\(voice, /.test(x)).length === 2 + 20, 'one line per recording: the 2 the live script wrote, and 20 new ones (not idLive, not idHalf)');
  ok(all.filter(x => /live script already queued/.test(x)).length === 1 && all.filter(x => /already put in the Brain Dump/.test(x)).length === 1, 'idQ got its line; idHalf and idLive were not given a second one');

  // Sorting
  const sentTo = env.gemCalls.map(c => c.body.contents[0].parts[0].text);
  ok(env.gemCalls.length === 20 && !sentTo.some(t => /cascade thing/.test(t)) && !sentTo.some(t => /garlic bread with Corky/.test(t)), 'sorted: 20 recordings; not the Nov 26, 3:45 PM one (SORT_DONE) and not idLive');
  ok(sentTo.some(t => /I went for a walk and it was lovely\.\nThe second part is about the dog\./.test(t)) && !sentTo.some(t => /survey reminder|thing only for me/.test(t)), 'a recording is sorted with all its parts; work and private memos are not sorted');
  ok(!env.props.SORT_QUEUE || Object.keys(JSON.parse(env.props.SORT_QUEUE)).length === 0, 'the queue is empty at the end');
  const done = ptext(env, 'SORT_DONE').split(',');
  ok(['idT1', '20261116T233900Z_Walk', 'bulk14', '20261128T214000Z_Half', '20261128T215000Z_Q', '20261128T213000Z_Live', ID_SKI].every(k => done.includes(k)), 'SORT_DONE holds every recording');
  const oldDoc = texts(env.docs[AUTO_DOC]);
  const w = oldDoc.findIndex(x => x.startsWith('(continued, part 2, 1 min 5 s)'));
  ok(oldDoc[w + 1] === "(sorted into Nikhil's World: nothing to file)", 'the sorter\'s line goes under the last part, in the old doc');
  ok(!texts(env.docs[AUTO_DOC]).some((x, i, a) => x === "(sorted into Nikhil's World: nothing to file)" && /Recording 274/.test(a[i - 1] || '')), 'nothing was sorted for the memo in SORT_DONE, so it has no line');

  // Running twice
  const before = { bd: JSON.stringify(env.bdTexts()), gem: env.gemCalls.length, fs: JSON.stringify(env.fs), old: JSON.stringify(texts(env.docs[AUTO_DOC])), props: ptext(env, 'VOICE_BD_WRITTEN') + '|' + ptext(env, 'SORT_DONE') };
  env.run('backfillVoiceMemos'); env.run('runVoiceInbox');
  ok(JSON.stringify(env.bdTexts()) === before.bd && env.gemCalls.length === before.gem && JSON.stringify(texts(env.docs[AUTO_DOC])) === before.old, 'run again when done: nothing is added, nothing is sorted again');
  eq(bfLog(env).slice(-1), ['backfill done'], '...and it ends with "backfill done" again');
  // The whole backfill started again (its cursor deleted): the lists keep it from adding anything.
  Object.keys(env.props).filter(k => /^BACKFILL_/.test(k)).forEach(k => delete env.props[k]);
  env.run('backfillVoiceMemos'); env.run('runVoiceInbox');
  ok(JSON.stringify(env.bdTexts()) === before.bd && env.gemCalls.length === before.gem && JSON.stringify(env.fs) === before.fs && JSON.stringify(texts(env.docs[AUTO_DOC])) === before.old && before.props === ptext(env, 'VOICE_BD_WRITTEN') + '|' + ptext(env, 'SORT_DONE'), 'started again from nothing: no Brain Dump line, no sorting, no entry in Nikhil\'s World twice');
  // Dec 12, 2026: the same log row is written once a day, so the second "backfill done" of the day is not written again.
  ok(/22 already done\)$/.test(bfLog(env).slice(-1)[0]) && bfLog(env).filter(x => x === 'backfill done').length === 1, '...it says all 22 were already done ("backfill done" is in the log once today)');

  console.log('\n[V12. Backfill: what it files carries the memo\'s own day, and a step that was cut short carries on]');
  {
    const e2 = bfEnv({ answer: { joys: [{ what: 'went for a walk and it was lovely', who: [], quote: 'I went for a walk and it was lovely' }], predictions: [], outcomes: [], wrong: [], reps: [] } });
    e2.run('backfillVoiceMemos');
    for (let i = 0; i < 6 && !JSON.parse(e2.props.BACKFILL_CURSOR).done; i++) e2.run('runVoiceInbox');
    const joy = e2.fsVal('practice_joy_2026_11').entries.filter(j => j.source === 'voice');
    ok(joy.length === 1 && joy[0].at === '2026-11-16T23:39:00.000Z' && joy[0].time === '14:39' && joy[0].voice.file === 'idW1', 'a joy from a backfilled memo is filed with that memo\'s own time and day (Nov 16, 2:39 PM), not today\'s');
    const cap = e2.fsVal('dump_captures_2026_11').entries.find(c => c.tag === 'joy:' && c.id === joy[0].bd);
    ok(cap && cap.day === '2026-11-16' && cap.status === 'sent', 'and its Brain Dump capture is for Nov 16 (written by the NW Inbox itself since Dec 2)');
  }
  {
    // No Brain Dump doc for the month: the line is not added, the log says why, the memo is still sorted, the backfill finishes.
    const e3 = bfEnv();
    e3.bd.name = 'Brain Dump Oct 2026'; e3.drive.files[e3.bd.id].name = 'Brain Dump Oct 2026';
    e3.run('backfillVoiceMemos');
    for (let i = 0; i < 6 && !JSON.parse(e3.props.BACKFILL_CURSOR).done; i++) e3.run('runVoiceInbox');
    ok(e3.logRows().some(r => /Brain Dump not updated: no doc named "Brain Dump Nov 2026"/.test(r[5])) && e3.gemCalls.length > 0 && JSON.parse(e3.props.BACKFILL_CURSOR).done, 'no Brain Dump doc: logged, still sorted, still finishes');
  }
  {
    // A Brain Dump that is nearly full gets pointer lines; one that would pass 1,000,000 characters gets none.
    const e4 = bfEnv({ props: { SORT_ENABLED: 'false' } });
    e4.bd.children.push({ text: 'z'.repeat(955000), heading: 'NORMAL', attrs: {}, doc: e4.bd });
    e4.run('backfillVoiceMemos');
    for (let i = 0; i < 6 && !JSON.parse(e4.props.BACKFILL_CURSOR).done; i++) e4.run('runVoiceInbox');
    const short = e4.bdTexts().find(x => /bulk memo number 3\b/.test(x) || /voice memo, 1 lines, .*bulk memo number 3/.test(x));
    ok(short && /^note: voice memo, 1 lines, \d+ characters, starts 'bulk memo number 3\.', full text: https:\/\/docs\.google\.com\/document\/d\//.test(short), 'near 950,000 characters even a short memo becomes a pointer line → ' + short);
    ok(e4.gemCalls.length === 0 && Object.keys(JSON.parse(e4.props.SORT_QUEUE)).join() === '20261128T215000Z_Q', 'SORT_ENABLED false: Brain Dump lines only, nothing queued for sorting (the live script\'s own queue item is left as it was)');
    const e5 = bfEnv({ props: { SORT_ENABLED: 'false' } });
    e5.bd.children.push({ text: 'z'.repeat(999400), heading: 'NORMAL', attrs: {}, doc: e5.bd });
    const lenBefore = docLen(e5.bd);
    e5.run('backfillVoiceMemos');
    ok(docLen(e5.bd) > lenBefore && docLen(e5.bd) <= 1000000 && e5.logRows().some(r => /is full \(\d+ characters\)/.test(r[5])), 'a Brain Dump close to full takes lines until 1,000,000 characters and no more, and the log says so (before ' + lenBefore + ', after ' + docLen(e5.bd) + ')');
  }
  {
    // BACKFILL_FROM, and a recording larger than the main queue.
    const e6 = bfEnv({ props: { BACKFILL_FROM: '2026-11-18' } });
    e6.run('backfillVoiceMemos');
    ok(JSON.parse(ptext(e6, 'BACKFILL_INDEX')).every(r => r.at >= '2026-11-18') && JSON.parse(ptext(e6, 'BACKFILL_INDEX')).length === 18, 'BACKFILL_FROM moves the start (Nov 18: 14 + the Nov 26 one + 3 from Nov 28)');
    const e7 = bfEnv({ props: { BACKFILL_FROM: 'last week' } });
    let err = null; try { e7.run('backfillVoiceMemos'); } catch (e) { err = e; }
    ok(err && /BACKFILL_FROM must look like 2026-11-16/.test(err.message), 'a BACKFILL_FROM that is not a date is refused');
    const e8 = bfEnv();
    const many = Array.from({ length: 220 }, (_, i) => 'part' + String(i).padStart(3, '0') + 'xxxxxxxxxxxxxxxxxxxxxxxxxxxx');
    e8.docs[AUTO_DOC].children.splice(1, 0, ...[{ text: '(voice memo, 6:00 AM, 1 min 0 s, automatic draft, speakers as heard)\nNote, a very long recording.\n' + SRCL(many[0]), heading: 'NORMAL' }].concat(many.slice(1).map((id, i) => ({ text: '(continued, part ' + (i + 2) + ', 1 s)\nmore.\n' + SRCL(id), heading: 'NORMAL' }))).map(c => Object.assign({ attrs: {}, doc: e8.docs[AUTO_DOC] }, c)));
    many.forEach((id, i) => e8.addFile({ id, name: '20261116T150000Z_Long_p' + String(i + 1).padStart(3, '0') + '.m4a', mime: 'audio/x-m4a', size: 4000, parent: e8.done.getId() })); // since Nov 30 a continuation is matched by its file name
    e8.run('backfillVoiceMemos');
    for (let i = 0; i < 8 && !JSON.parse(e8.props.BACKFILL_CURSOR).done; i++) e8.run('runVoiceInbox');
    e8.run('sortVoiceNow');
    ok(JSON.parse(e8.props.BACKFILL_CURSOR).done && listHas(e8, 'SORT_DONE', '20261116T150000Z_Long') &&
      many.every(id => listHas(e8, 'SORT_DONE', id)) && e8.bdTexts().filter(x => /a very long recording/.test(x)).length === 1,
      'all 220 parts sort through overflow and get one Brain Dump line');
  }
}

// ── Voice fixes from comparing one 15-minute memo with an ElevenLabs transcript of the same audio (Nov 29, 2026) ──
// 1 split recordings (..._p001_mono.m4a), 2 one speaker numbering, 4 the stray day line, 5 sort timing. (3: see the PR; no code writes a closing speaker guess.)
const MONO = (n) => '20261129T203609Z_watch_01M8MGBD_p00' + n + '_mono.m4a';   // Sun Nov 29, 11:36:09 AM in Anchorage
const SEC = (n, N, a, b) => '[Section ' + n + '/' + N + ' · ' + a + '–' + b + ']';
function partVoiceFixes() {
  console.log('\n[V13. A recording split into parts is one entry: "part n of N", each part\'s own clock time, section times from the start of the whole recording]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    ok(env.run('(function () { var a = nwiPartOf_("' + MONO(2) + '"), b = nwiPartOf_("20261115T113900Z_Walk_home_p001.m4a"), c = nwiPartOf_("20261115T113900Z_Walk_home_p001"); return JSON.stringify([a, b, c]); })') ===
      JSON.stringify([{ base: '20261129T203609Z_watch_01M8MGBD', n: 2 }, { base: '20261115T113900Z_Walk_home', n: 1 }, { base: '20261115T113900Z_Walk_home', n: 1 }]), 'a part name may end _p002_mono.m4a: the suffix after the part number is not part of the recording\'s name');
    env.addAudio(MONO(1), SEC(1, 2, '00:00:00', '00:02:30') + '\nSpeaker 1: First words.\n' + SEC(2, 2, '00:02:30', '00:05:00') + '\nSpeaker 1: More words.', 300);
    env.addAudio(MONO(2), 'Section times refer to this source file.\n' + SEC(1, 2, '00:00:00', '00:02:30') + '\nSpeaker 1: Part two start.\n' + SEC(2, 2, '00:02:30', '00:05:00') + '\nSpeaker 1: Part two end.', 300);
    env.addAudio(MONO(3), SEC(1, 1, '00:00:00', '00:02:00') + '\nSpeaker 1: Last bit.', 120);
    env.gemReply = () => ({ code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ mapping: [{ local: 'Speaker 1', global: 'Speaker 1', confidence: 0.99 }] }) }] } }] } });
    env.twoRuns();
    const auto = env.auto();
    ok(auto.filter(x => /^\(voice memo, /.test(x)).length === 1 && auto.filter(x => /^\(continued, part /.test(x)).length === 2, 'one entry with two continuations, not three entries');
    const [h, p1, p2, p3] = auto;
    eq(p1.split('\n')[0], '(voice memo, 11:36 AM, 5 min 0 s, part 1 of 3, automatic draft, speakers as heard)', 'part 1: its start time and "part 1 of 3"');
    eq(p2.split('\n')[0], '(continued, part 2 of 3, 11:41 AM, 5 min 0 s)', 'part 2 of 3 with its own clock time (11:41 AM)');
    eq(p3.split('\n')[0], '(continued, part 3 of 3, 11:46 AM, 2 min 0 s)', 'part 3 of 3 with its own clock time (11:46 AM)');
    ok(p1.includes(SEC(1, 2, '00:00:00', '00:02:30')) && p2.includes(SEC(1, 2, '00:05:00', '00:07:30')) && p2.includes(SEC(2, 2, '00:07:30', '00:10:00')), 'part 2\'s section times start at 05:00 of the whole recording');
    ok(p3.includes(SEC(1, 1, '00:10:00', '00:12:00')), 'part 3\'s start at 10:00');
    ok(!/Section times refer to this source file/.test(p2) && /Section times refer to the whole recording/.test(p2), 'the note under a part says the times are for the whole recording');
    ok(/Source audio: .*\/d\/fi\d+\/view$/.test(p2), 'each part still ends with its own source line (a retry finds it)');
    env.twoRuns();
    ok(env.auto().length === auto.length, 'running again writes nothing twice');
    ok(env.run('(function () { return nwiSortText_(' + JSON.stringify(auto.slice(1)) + '); })').split('\n').every(l => !/^\(|^\[Section|^Source audio/.test(l)), 'the sorter still reads only the spoken words');
  }
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    env.addAudio('20261115T113900Z_Walk_home_p001.m4a', 'Just one part.', 30);
    env.twoRuns();
    eq(env.auto()[1].split('\n')[0], '(voice memo, 2:39 AM, 30 s, automatic draft, speakers as heard)', 'a recording with only one part has no "part" wording');
    const env2 = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    env2.addAudio(MONO(1), SEC(1, 1, '00:00:00', '00:05:00') + '\nOne person talking.', 300);
    env2.twoRuns();
    env2.addAudio(MONO(2), SEC(1, 1, '00:00:00', '00:01:00') + '\nStill talking.', 60);
    env2.twoRuns();
    const a2 = env2.auto();
    ok(a2.length === 3 && /^\(continued, part 2 of 2, 11:41 AM, 1 min 0 s\)/.test(a2[2]) && a2[2].includes(SEC(1, 1, '00:05:00', '00:06:00')), 'a part that lands later goes under the same entry, its times counted from the earlier parts\' length');
  }

  console.log('\n[V14. One speaker numbering across sections and parts; "unsure" when a label cannot be carried over with confidence]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    const part1 = [SEC(1, 3, '00:00:00', '00:02:00'), 'Speaker 1: Did you pick up the keys?', 'Speaker 2: Yes, they are on the table.', SEC(2, 3, '00:02:00', '00:04:00'), 'Speaker 1: Great, and the tickets?', 'Speaker 2: Printed, in my bag.', SEC(3, 3, '00:04:00', '00:05:00'), 'Speaker 1: So we leave at nine.', 'Speaker 2: Right.'].join('\n');
    const part2 = [SEC(1, 2, '00:00:00', '00:02:00'), 'Speaker 1: I will drive then.', 'Speaker 2: Thanks for waiting.', SEC(2, 2, '00:02:00', '00:05:00'), 'Speaker 1: See you at nine.'].join('\n');
    env.addAudio(MONO(1), part1, 300); env.addAudio(MONO(2), part2, 300);
    env.spk = [
      { mapping: [{ local: 'Speaker 1', global: 'Speaker 2', confidence: 0.95 }, { local: 'Speaker 2', global: 'Speaker 1', confidence: 0.95 }] },   // section 2: the numbers flipped
      { mapping: [{ local: 'Speaker 1', global: 'Speaker 1', confidence: 0.9 }, { local: 'Speaker 2', global: 'Speaker 2', confidence: 0.9 }] },     // section 3
      { mapping: [{ local: 'Speaker 1', global: 'Speaker 2', confidence: 0.9 }, { local: 'Speaker 2', global: 'Speaker 1', confidence: 0.91 }] },   // part 2, section 1
      { mapping: [{ local: 'Speaker 1', global: 'Speaker 2', confidence: 0.4 }] },                                                                       // part 2, section 2: not sure
    ];
    env.spkPrompts = [];
    env.gemReply = (c) => { env.spkPrompts.push(c.body.contents[0].parts[0].text); return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(env.spk.shift() || { mapping: [] }) }] } }] } }; };
    env.twoRuns();
    const out = env.auto().join('\n');
    const lines = (re) => out.split('\n').filter(l => re.test(l));
    ok(env.spkPrompts.length === 4, 'one model call per section after the first (' + env.spkPrompts.length + ')');
    ok((env.spkPrompts[0] || '').includes('Speaker 2: Yes, they are on the table.') && (env.spkPrompts[0] || '').includes('Great, and the tickets?'), 'the call has the last turns before the boundary (labelled as numbered so far) and the new section\'s turns');
    ok(out.includes('Speaker 2: Great, and the tickets?') && out.includes('Speaker 1: Printed, in my bag.'), 'section 2: the flipped numbers are put right (Speaker 1 was Speaker 2)');
    ok(out.includes('Speaker 1: So we leave at nine.') || out.includes('Speaker 2: So we leave at nine.'), 'section 3 keeps the numbering');
    ok(out.includes('Speaker 2: I will drive then.') && out.includes('Speaker 1: Thanks for waiting.'), 'part 2 carries the numbering from the end of part 1');
    ok(out.includes('Speaker unsure: See you at nine.'), 'a label it cannot carry over with confidence (0.4) is written "Speaker unsure", not guessed');
    ok(!/Speaker (1|2): See you at nine/.test(out), '...and not as a number');
  }
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    env.addAudio(MONO(1), [SEC(1, 2, '00:00:00', '00:02:00'), 'Speaker 1: A.', 'Speaker 2: B.', SEC(2, 2, '00:02:00', '00:04:00'), 'Speaker 1: C.', 'Speaker 2: D.'].join('\n'), 240);
    env.gemReply = () => ({ code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ mapping: [{ local: 'Speaker 1', global: 'Speaker 1', confidence: 0.95 }, { local: 'Speaker 2', global: 'Speaker 1', confidence: 0.95 }] }) }] } }] } });
    env.twoRuns();
    const out = env.auto().join('\n');
    ok(out.includes('Speaker unsure: C.') && out.includes('Speaker unsure: D.'), 'two labels given the same speaker are both unsure (one speaker cannot be two)');
    const e2 = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    e2.addAudio(MONO(1), [SEC(1, 2, '00:00:00', '00:02:00'), 'Speaker 1: A.', 'Speaker 2: B.', SEC(2, 2, '00:02:00', '00:04:00'), 'Speaker 1: C.'].join('\n'), 240);
    e2.gemReply = () => ({ code: 503, body: {} });
    e2.twoRuns();
    ok(e2.auto().join('\n').includes('Speaker unsure: C.') && e2.auto().some(x => x.includes('Speaker 1: A.')), 'the model busy: the memo is still written, the uncertain section says unsure');
    const e4 = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    e4.addAudio(MONO(1), [SEC(1, 3, '00:00:00', '00:02:00'), 'Speaker 1: A.', SEC(2, 3, '00:02:00', '00:04:00'), 'Speaker 1: B.', 'Speaker 2: C.', SEC(3, 3, '00:04:00', '00:06:00'), 'Speaker 1: D.', 'Speaker 2: E.'].join('\n'), 360);
    const answers = [{ mapping: [{ local: 'Speaker 1', global: 'Speaker 1', confidence: 0.95 }, { local: 'Speaker 2', global: 'new', confidence: 0.9 }] }, { mapping: [{ local: 'Speaker 1', global: 'Speaker 1', confidence: 0.9 }, { local: 'Speaker 2', global: 'new', confidence: 0.5 }] }];
    e4.gemReply = () => ({ code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(answers.shift()) }] } }] } });
    e4.twoRuns();
    const o4 = e4.auto().join('\n');
    ok(o4.includes('Speaker 2: C.') && o4.includes('Speaker unsure: E.') && o4.includes('Speaker 1: D.'), 'a new person is given the next number when the model is sure (0.9), and is unsure when it is not (0.5)');
    const e3 = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    e3.addAudio(MONO(1), [SEC(1, 2, '00:00:00', '00:02:00'), 'A person talking alone.', SEC(2, 2, '00:02:00', '00:04:00'), 'Still alone.'].join('\n'), 240);
    e3.gemReply = () => { throw new Error('should not be called'); };
    e3.twoRuns();
    ok(e3.gemCalls.length === 0 && e3.auto().some(x => x.includes('Still alone.')), 'no speaker labels: no model call and nothing changed');
  }

  console.log('\n[V15. No closing speaker guess is written by this project]');
  {
    const src = SRC.map(x => x.s).join('\n');
    ok(!/closing|who (was|is) (the )?speaker|speaker guess/i.test(src.replace(/Closing a loop|closing the loop|closing loops/gi, '')), 'no code in tools/inbox writes a closing speaker guess; the one closing block it can write, "Acoustic observations", is only written when a caller passes notes, and nothing does');
    const env = sortEnv();
    env.addAudio('20261115 023900-T1.m4a', 'Speaker 1: Hello.\nSpeaker 2: Hi.', 20); env.twoRuns();
    ok(!env.auto().some(x => /Acoustic|guess/i.test(x)), 'a memo is written with no closing block');
  }

  console.log('\n[V16. No plain day line above the day heading in the transcript doc]');
  {
    // Google\'s Paragraph.setText returns nothing (as I read its reference); the old code chained .setHeading onto it, threw after the
    // text was written, and left "Sat, Nov 28, 2026" as a plain line. The fake can now return nothing too.
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', setTextVoid: true });
    env.addAudio('20261128T200000Z_Walk_p001.m4a', 'Hello Saturday.', 60);
    env.twoRuns();
    env.addAudio(MONO(1), 'Hello Sunday.', 60);
    env.twoRuns();
    const ch = env.docs[AUTO_DOC].children;
    const plain = ch.filter(c => /^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(c.text) && c.heading !== 'HEADING1');
    ok(plain.length === 0, 'no day line that is not a heading');
    eq(ch.filter(c => c.heading === 'HEADING1').map(c => c.text), ['Sun, Nov 29, 2026', 'Sat, Nov 28, 2026'], 'one heading per day, newest first');
    ok(ch[0].heading === 'HEADING1' && ch.some(c => /Hello Saturday/.test(c.text)) && ch.some(c => /Hello Sunday/.test(c.text)), 'both memos are in');
    ok(!env.logRows().some(r => /interrupted|is not a function|undefined/.test(r[5])), 'no "processing interrupted" in the log');
  }

  console.log('\n[V17. Sorting does not wait for no reason: one-file memos at once, a recording once all its parts are in, its own time, and it still runs when the voice step fails]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z' });
    env.sortAnswer = { joys: [{ what: 'a good walk', who: [], quote: 'we had a good walk together' }], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio('20261129 112000-AB12.m4a', 'Joy, we had a good walk together today.', 24);
    env.twoRuns();
    ok(sortedLines(env).length === 1, 'a memo that is one file is sorted in the run that wrote it (no 20-minute wait: no part can come later) → ' + sortedLines(env).length);
  }
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z' });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'Part two words here.', 300); env.addAudio(MONO(3), 'Part three words here.', 120);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(sortedLines(env).length === 1 && /nothing to file/.test(sortedLines(env)[0]), 'a recording whose parts are all written is sorted as one recording once it has been quiet 60 minutes (Dec 12: no longer at once)');
    const e2 = sortEnv({ now: '2026-11-29T21:00:00Z' });
    e2.sortAnswer = env.sortAnswer;
    e2.addAudio(MONO(1), 'Part one words here.', 300); e2.addAudio(MONO(2), 'Part two words here.', 300);
    e2.props.VOICE_PARTS = JSON.stringify({ '20261129T203609Z_watch_01M8MGBD': { id: 'x', tag: '', labels: null, at: Date.now(), total: 3, durs: {} } });
    e2.twoRuns();
    ok(sortedLines(e2).length === 0, 'two of three parts written: it waits the settle time for the third');
    e2.advance(21 * 60000); e2.run('runVoiceInbox');
    ok(sortedLines(e2).length === 0, 'Dec 12: 21 minutes is not enough (a part seen but not written keeps it waiting)');
    e2.advance(6 * 3600000); e2.run('runVoiceInbox');
    ok(sortedLines(e2).length === 1, 'and sorts after at most 6 hours if the third never comes');
  }
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_SETTLE_MINUTES: '0' } });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio('20261129 112000-AB12.m4a', 'A short note about nothing much at all.', 24);
    const base = env.route;
    env.route = (c) => { const r = base(c); if (/result\.json/.test(c.url) && r.code === 200) env.advance(280000); return r; }; // the voice step uses up its whole 4.5 minutes
    env.run('runVoiceInbox'); env.run('runVoiceInbox'); env.run('runVoiceInbox');
    ok(sortedLines(env).length === 1, 'a voice step that uses its whole time budget does not starve the sorter (the next run sorts first)');
  }
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z' });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.props.VOICE_PARTS = JSON.stringify({ '20261129T203609Z_watch_01M8MGBD': { id: 'x', tag: '', labels: null, at: Date.now(), total: 3, durs: {} } });
    env.twoRuns();
    ok(sortedLines(env).length === 0, 'two of three parts are written: waiting');
    env.advance(6 * 3600000 + 60000); delete env.props.WORKER_BUCKET;  // the voice step now stops (worker not set); Dec 12: 6 hours, a part seen in Drive is missing
    let stopped = null; try { env.run('runVoiceInbox'); } catch (e) { stopped = e; }
    ok(stopped && /Cloud worker not configured/.test(stopped.message), 'the stop is still thrown, so the run shows as failed');
    ok(sortedLines(env).length === 1 && env.logRows().some(r => /voice step stopped: Cloud worker not configured/.test(r[5])), 'when the voice step stops, the queue is still sorted and the log says why');
    env.lockOk = false; const n = env.logRows().length; env.run('runVoiceInbox');
    ok(env.logRows().length === n + 1 && /skipped: another run is going/.test(env.logRows().slice(-1)[0][5]), 'a run that finds the lock taken says so in the log → ' + JSON.stringify(env.logRows().slice(n - 2)));
  }
}

// ── Review fixes for PR 40 (Claude's and Codex's reviews, Nov 30, 2026). One block per finding; each was written to fail first. ──
const spkReply = (env, answers) => { env.spkPrompts = []; env.gemReply = (c) => { if (!/sections, each on its own/.test(c.body.systemInstruction.parts[0].text)) return null; env.spkPrompts.push(c.body.contents[0].parts[0].text); return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(answers.shift() || { mapping: [] }) }] } }] } }; }; };
function partReviewFixes40() {
  console.log('\n[R40-C1. A name the worker writes ("Nikhil:") is a known speaker, and is offered to the carry step]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    env.addAudio('20261129 112000-TG.m4a', [SEC(1, 2, '00:00:00', '00:02:00'), 'Nikhil: joy, I laughed with Corky', 'Speaker 2: that was funny', SEC(2, 2, '00:02:00', '00:04:00'), 'Speaker 1: and then I went home'].join('\n'), 240);
    spkReply(env, [{ mapping: [{ local: 'Speaker 1', global: 'Nikhil', confidence: 0.9 }] }]);
    env.twoRuns();
    const out = env.auto().join('\n');
    ok(/Known speakers: \[[^\]]*"Nikhil"/.test(env.spkPrompts[0] || '') && /Nikhil: joy, I laughed with Corky/.test(env.spkPrompts[0] || ''), 'the known list sent to the model has "Nikhil", and his line is in the last turns → ' + (env.spkPrompts[0] || '').split('\n')[0]);
    ok(out.includes('Nikhil: and then I went home'), 'section 2\'s "Speaker 1" mapped to Nikhil at 0.9 is written "Nikhil"');
    ok(!/Speaker 3: and then/.test(out) && !/Speaker unsure: and then/.test(out), '...not "Speaker 3" or "Speaker unsure"');
    ok(env.bdTexts().some(x => /Nikhil: and then I went home/.test(x)), 'the Brain Dump line has him as Nikhil too');
    const e2 = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    e2.addAudio('20261129 112000-TG.m4a', [SEC(1, 2, '00:00:00', '00:02:00'), 'Nikhil: joy, I laughed with Corky', 'Speaker 2: that was funny', SEC(2, 2, '00:02:00', '00:04:00'), 'Speaker 1: and then I went home'].join('\n'), 240);
    spkReply(e2, [{ mapping: [{ local: 'Speaker 1', global: 'Nikhil', confidence: 0.6 }] }]);
    e2.twoRuns();
    ok(e2.auto().join('\n').includes('Speaker unsure: and then I went home'), 'below 0.8 it is still "Speaker unsure"');
  }

  console.log('\n[R40-X9. Retrying a part gives the same speaker numbers (the state of the part before is not changed)]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    const carry = (n, lines) => env.run('(function () { return nwiCarrySpeakers_("R", ' + n + ', ' + JSON.stringify(lines) + '); })');
    carry(1, [SEC(1, 1, '00:00:00', '00:02:00'), 'Speaker 1: Hello there.', 'Speaker 2: Hi.']);
    const p2 = [SEC(1, 1, '00:00:00', '00:02:00'), 'Speaker 1: I just walked in.', 'Speaker 2: Welcome.'];
    const answer = { mapping: [{ local: 'Speaker 1', global: 'new', confidence: 0.9 }, { local: 'Speaker 2', global: 'Speaker 2', confidence: 0.9 }] };
    spkReply(env, [JSON.parse(JSON.stringify(answer)), JSON.parse(JSON.stringify(answer))]);
    const first = carry(2, p2), again = carry(2, p2);
    eq(first, [p2[0], 'Speaker 3: I just walked in.', 'Speaker 2: Welcome.'], 'part 2: a new person is Speaker 3');
    eq(again, first, 'the same part again, with the same answer, gives the same numbers');
    ok(env.spkPrompts.length === 2 && env.spkPrompts[0] === env.spkPrompts[1], '...because it is asked with the same known speakers and last turns as the first time');
  }

  console.log('\n[R40-C3. A later part with no saved speaker state does not keep the worker\'s numbers unchecked; state is kept for 20 recordings]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    const carry = (key, n, lines) => env.run('(function () { return nwiCarrySpeakers_(' + JSON.stringify(key) + ', ' + n + ', ' + JSON.stringify(lines) + '); })');
    spkReply(env, []);
    eq(carry('R2', 2, ['Speaker 1: Where were we?', 'Speaker 2: At the shop.']), ['Speaker unsure: Where were we?', 'Speaker unsure: At the shop.'], 'part 2 with nothing saved for part 1: its numbers are written "Speaker unsure"');
    carry('R3', 1, ['One person talking, no labels.']);
    eq(carry('R3', 2, ['Speaker 1: Now two of us.', 'Speaker 2: Yes.']), ['Speaker 1: Now two of us.', 'Speaker 2: Yes.'], 'part 1 had no labels (one person): part 2\'s first labelled section is the recording\'s own numbering');
    for (let i = 0; i < 12; i++) carry('K' + i, 1, ['Speaker 1: a' + i, 'Speaker 2: b' + i]);
    spkReply(env, [{ mapping: [{ local: 'Speaker 1', global: 'Speaker 1', confidence: 0.9 }] }]);
    eq(carry('K0', 2, ['Speaker 1: back again']), ['Speaker 1: back again'], 'with 12 recordings in progress the first one still has its state (it was kept for 4)');
    ok(env.spkPrompts.length === 1 && /Speaker 2: b0/.test(env.spkPrompts[0]), '...and is carried over from its own part 1');
  }

  console.log('\n[R40-X1. A work tag keeps a memo out of Firestore wherever its first words are, also under a section heading]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z' });
    env.sortAnswer = { joys: [{ what: 'the meeting with the mentors went well', who: [], quote: 'the meeting with the mentors went really well today' }], predictions: [], outcomes: [], wrong: [], reps: [] };
    const fs0 = JSON.stringify(env.fs);
    env.addAudio('20261129 112000-WK.m4a', ['Section times refer to this source file.', SEC(1, 1, '00:00:00', '00:01:00'), 'Speaker 1: Work, the meeting with the mentors went really well today.'].join('\n'), 60);
    env.addAudio('20261129 112500-PV.m4a', [SEC(1, 1, '00:00:00', '00:01:00'), 'Private, the meeting with the mentors went really well today.'].join('\n'), 60);
    env.twoRuns(); env.run('sortVoiceNow');
    ok(JSON.stringify(env.fs) === fs0 && env.gemCalls.filter(c => /sort one voice memo/.test(c.body.systemInstruction.parts[0].text)).length === 0, 'nothing reaches Firestore and the sorter is never asked');
    ok(!env.bdTexts().some(x => /mentors/.test(x)) || env.bdTexts().filter(x => /mentors/.test(x)).every(x => /^private:/.test(x)), 'the work memo is not copied to the Brain Dump');
    ok(env.logRows().filter(r => /^sort: not sorted \((work|private) memo\)$/.test(r[5])).length === 2, 'the log says "not sorted (work memo)" and "(private memo)"');
    const e2 = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    e2.addAudio('20261129 113000-JY.m4a', [SEC(1, 1, '00:00:00', '00:01:00'), 'Speaker 2: Joy, Corky made soup.', 'Speaker 1: The lentil one.'].join('\n'), 60);
    e2.twoRuns();
    const e3 = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    const w3 = e3.addAudio('20261129 114000-W3.m4a', [SEC(1, 1, '00:00:00', '00:01:00'), 'Work, the meeting with the mentors went really well today.'].join('\n'), 60);
    e3.twoRuns(); e3.props.SORT_ENABLED = 'true'; e3.sortAnswer = env.sortAnswer; const f3 = JSON.stringify(e3.fs);
    e3.run(`(function () { nwiSortQueue_({ id: ${JSON.stringify(w3.id)}, recorded: new Date('2026-11-29T20:40:00Z') }, null, ''); })`); e3.run('sortVoiceNow');
    ok(JSON.stringify(e3.fs) === f3 && e3.gemCalls.length === 0 && /^\(not sorted into Nikhil's World: work memo\)$/.test(sortedLines(e3)[0] || ''), 'a work memo that reaches the sort queue some other way (the backfill, by hand) is checked again and not sorted');
    ok(e2.bdTexts().some(x => /^joy:\n/.test(x) && /Nikhil: Corky made soup\./.test(x) && /Speaker 2: The lentil one\./.test(x)), 'a tag under a section heading is still the tag: "joy:" in front, the one who said it is Nikhil → ' + JSON.stringify(e2.bdTexts().filter(x => /soup/.test(x))));
  }

  console.log('\n[R40-X3. Part 1 is always the start of the entry: a part that finishes first waits for part 1; parts are written and sorted in number order]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z' });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    const b = env.addAudio(MONO(2), 'Speaker 1: second part words.', 200);
    env.twoRuns();
    ok(!env.auto().some(x => /second part words/.test(x)) && Object.keys(env.props).some(k => k === 'NWI_CLOUD_' + b.id), 'part 2 finished first: it is not written yet, and its file is not finished');
    ok(env.logRows().some(r => r[1] === b.name && /waiting for part 1/.test(r[5])), 'the log says it waits for part 1');
    const a = env.addAudio(MONO(1), 'Speaker 1: Joy, first part words.\nSpeaker 2: Yes.', 300);
    env.gemReply = (c) => /sections, each on its own/.test(c.body.systemInstruction.parts[0].text) ? { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ mapping: [{ local: 'Speaker 1', global: 'Speaker 1', confidence: 0.95 }] }) }] } }] } } : null;
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    const auto = env.auto(), i = auto.findIndex(x => /first part words/.test(x));
    ok(auto[i] && /^\(voice memo, 11:36 AM, 5 min 0 s, part 1 of 2,/.test(auto[i]) && /^\(continued, part 2 of 2, 11:41 AM, 3 min 20 s\)/.test(auto[i + 1] || ''), 'part 1 has the header; part 2 is written under it as part 2 → ' + JSON.stringify(auto.slice(1, 3).map(x => x.split('\n')[0])));
    ok(/Nikhil: second part words/.test(auto[i + 1] || ''), 'part 2 uses part 1\'s labels (the tag speaker is Nikhil)');
    const user = (env.gemCalls.find(c => /sort one voice memo/.test(c.body.systemInstruction.parts[0].text)) || { body: { contents: [{ parts: [{ text: '' }] }] } }).body.contents[0].parts[0].text;
    ok(user.indexOf('first part words') >= 0 && user.indexOf('first part words') < user.indexOf('second part words'), 'the sorter reads part 1 before part 2');
  }
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z' });
    env.sortAnswer = { joys: [{ what: 'x y z', who: [], quote: 'work went fine and I am happy' }], predictions: [], outcomes: [], wrong: [], reps: [] };
    const b = env.addAudio(MONO(2), 'And work went fine and I am happy about it.', 200);
    env.twoRuns(); const fs0 = JSON.stringify(env.fs);
    env.advance(7 * 3600000); env.twoRuns(); env.run('sortVoiceNow');
    ok(env.auto().some(x => /work went fine/.test(x)) && env.drive.files[b.id].desc && /NW Inbox processed|Automatic draft saved/.test(env.drive.files[b.id].desc), 'part 1 never came (6 hours): part 2 is written to the transcript doc and its file is finished');
    ok(!env.bdTexts().some(x => /work went fine/.test(x)) && JSON.stringify(env.fs) === fs0, '...but it is not copied to the Brain Dump or sorted: without part 1 it cannot be known whether the memo is work');
    ok(env.logRows().some(r => /part 1 never arrived/.test(r[5])), 'the log says why');
  }

  console.log('\n[R40-C2. Sort timing (changed Dec 12): once the recording has been quiet 60 minutes; a late part is sorted with its recording; never twice]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z' });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    const sorts = () => env.gemCalls.filter(c => /sort one voice memo/.test(c.body.systemInstruction.parts[0].text));
    const a = env.addAudio(MONO(1), 'Part one words here.', 300), b = env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns();
    ok(sorts().length === 0, 'parts 1 and 2 are written, both full length (5 min): it is not known that part 2 is the last, so it waits');
    env.advance(10 * 60000);
    const c = env.addAudio(MONO(3), 'Part three words here.', 120);
    env.twoRuns();
    ok(sorts().length === 0, 'part 3 arrives 10 minutes later, shorter than part 1: Dec 12, still waiting for the recording to be quiet');
    env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(sorts().length === 1 && sortedLines(env).length === 1, '...then one sort');
    const user = (sorts()[0] || { body: { contents: [{ parts: [{ text: '' }] }] } }).body.contents[0].parts[0].text;
    ok(['one', 'two', 'three'].every(w => user.includes('Part ' + w + ' words here.')), '...with all three parts');
    const done = env.run('(function () { return nwiGetList_("SORT_DONE"); })');
    ok(done.includes('20261129T203609Z_watch_01M8MGBD') && !done.some(k => /#/.test(k)), 'one key for the recording, no second key for a part');
    env.advance(30 * 60000); env.twoRuns(); env.run('sortVoiceNow');
    ok(sorts().length === 1 && sortedLines(env).length === 1, 'nothing is sorted twice');
    env.run(`(function () { nwiSortQueue_({ id: ${JSON.stringify(c.id)}, name: ${JSON.stringify(c.name)}, recorded: new Date() }, nwiPartOf_(${JSON.stringify(c.name)}), ''); })`);
    ok(!env.logRows().some(r => /came after its recording was sorted/.test(r[5])), 'queuing a part again that was sorted with its recording (a retry) is not taken for a late part');
  }
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z' });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns(); env.advance(59 * 60000); env.run('runVoiceInbox');
    ok(sortedLines(env).length === 0, 'still waiting 59 minutes after the newest part');
    env.advance(2 * 60000); env.run('runVoiceInbox');
    ok(sortedLines(env).length === 1, '...and sorted once it has been quiet 60 minutes');
    const late = env.addAudio(MONO(3), 'A very late part three.', 60);
    env.twoRuns(); env.advance(61 * 60000); env.twoRuns(); env.run('sortVoiceNow');
    ok(env.gemCalls.filter(c => /sort one voice memo/.test(c.body.systemInstruction.parts[0].text)).length === 2, 'Dec 12: a part that comes after its recording was sorted is sorted with it, once');
    ok(env.logRows().some(r => r[1] === late.name && /part 3 came after its recording was sorted; it is sorted with its recording/.test(r[5])), 'the log says so');
    ok(env.auto().some(x => /^\(sorted into Nikhil's World: part 3 came after the rest was sorted; from it: nothing new to file\)$/.test(x)), '...and so does a line under it');
  }

  console.log('\n[R40-C4/X7. A sort stopped after its line was written does not write it twice; a retry files from the first plan; ids come from the words]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_SETTLE_MINUTES: '0' } });
    const A = { what: 'garlic bread with Corky', who: ['Corky'], quote: 'making the garlic bread and just laughing together' }, B = { what: 'a walk in the snow', who: [], quote: 'we took a walk in the snow after dinner' }, C = { what: 'tea', who: [], quote: 'the tea at the end was really nice' };
    const answers = [{ joys: [A, B], predictions: [], outcomes: [], wrong: [], reps: [] }, { joys: [B, C, A], predictions: [], outcomes: [], wrong: [], reps: [] }];
    env.gemReply = (c) => /sort one voice memo/.test(c.body.systemInstruction.parts[0].text) ? { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(answers.shift() || {}) }] } }] } } : null;
    env.addAudio('20261129 112000-RT.m4a', 'Joy, making the garlic bread and just laughing together. Then we took a walk in the snow after dinner, and the tea at the end was really nice.', 30);
    // Apps Script stops the run after the line under the memo is written, while SORT_DONE is being saved (the queue and the plan stay).
    const orig = env.ctx.nwiSetList_; let cut = true;
    env.ctx.nwiSetList_ = function (name) { if (name === 'SORT_DONE' && cut) { cut = false; throw new Error('Exceeded maximum execution time'); } return orig.apply(this, arguments); };
    env.twoRuns();
    ok(sortedLines(env).length === 1 && env.fsVal('practice_joy_2026_11').entries.filter(e => e.source === 'voice').length === 2, 'the first sort files two joys and writes its line, then is stopped');
    env.ctx.nwiSetList_ = orig;
    env.run('sortVoiceNow');
    ok(sortedLines(env).length === 1, 'the retry does not write a second "(sorted into …)" line → ' + sortedLines(env).length);
    ok(env.gemCalls.filter(c => /sort one voice memo/.test(c.body.systemInstruction.parts[0].text)).length === 1, 'the retry files from the plan saved the first time (Gemini is not asked again)');
    ok(env.fsVal('practice_joy_2026_11').entries.filter(e => e.source === 'voice').length === 2, '...so nothing is filed twice and nothing new appears');
    ok(!Object.keys(env.props).some(k => /^SORT_PLAN_/.test(k)), 'the saved plan is removed once the recording is done');
    // Ids tie to the quoted words: the same items in another order are the same entries.
    const ids = (ans) => env.run(`(function () { var f = nwiSortFile_(${JSON.stringify(ans)}, ${JSON.stringify('making the garlic bread and just laughing together. we took a walk in the snow after dinner. the tea at the end was really nice')}, new Date('2026-11-29T20:20:00Z'), { practices: [], waiting: [], names: [], tags: [] }, 'K', 'x'); return nwiFsValue_('practice:joy:2026_11').entries.filter(function (e) { return e.voice && e.voice.file === 'x'; }).map(function (e) { return e.what; }).sort(); })`);
    ids({ joys: [A, B] }); ids({ joys: [B, A] });
    eq(ids({ joys: [B, C, A] }), [A.what, B.what, C.what].sort(), 'filing [A, B], then [B, A], then [B, C, A] gives A, B and C once each (ids come from the quoted words, not the place in the answer)');
  }
  {
    // A sort is started only with at least 90 s left before 5:30 into the run; the next run sorts it first.
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_SETTLE_MINUTES: '0' } });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio('20261129 112000-AB12.m4a', 'A short note about nothing much at all.', 24);
    const base = env.route;
    env.route = (c) => { const r = base(c); if (/result\.json/.test(c.url) && r.code === 200) env.advance(250000); return r; }; // the voice step ends 4:10 into the run
    env.run('runVoiceInbox'); env.run('runVoiceInbox');
    ok(sortedLines(env).length === 0, 'the voice step ended 4:10 into the run: no sort is started (less than 90 s before 5:30)');
    env.route = base; env.run('runVoiceInbox');
    ok(sortedLines(env).length === 1, 'the next run sorts it before the voice step');
  }

  console.log('\n[R40-X6. A memo whose transcript was saved before the run stopped still gets its Brain Dump line and its place in the sort queue]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_SETTLE_MINUTES: '0' } });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    const orig = env.ctx.nwiStoreMemoBlock_; let cut = true;
    env.ctx.nwiStoreMemoBlock_ = function () { const r = orig.apply(this, arguments); if (cut) { cut = false; throw new Error('Exceeded maximum execution time'); } return r; };
    const f = env.addAudio('20261129 112000-PF.m4a', 'Task, buy more lentils for the soup.', 20);
    env.run('runVoiceInbox'); env.run('runVoiceInbox');
    ok(env.auto().some(x => /buy more lentils/.test(x)) && !env.bdTexts().some(x => /lentils/.test(x)) && !/NW Inbox processed|Automatic draft saved/.test(f.desc || ''), 'the run stopped after the transcript was saved: no Brain Dump line yet, file not finished');
    env.ctx.nwiStoreMemoBlock_ = orig;
    env.twoRuns();
    ok(env.bdTexts().filter(x => /lentils/.test(x)).length === 1, 'the retry finds the saved transcript and adds the missing Brain Dump line');
    ok(sortedLines(env).length === 1, '...and puts it in the sort queue (it is sorted)');
    ok(/Automatic draft saved/.test(f.desc || '') && where(env, f) === 'Done', '...and only then finishes the file');
  }
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    const orig = env.ctx.nwiBrainDumpDoc_; let fails = 1;
    env.ctx.nwiBrainDumpDoc_ = function () { if (fails-- > 0) throw new Error('Service Documents failed'); return orig.apply(this, arguments); };
    const f = env.addAudio('20261129 112000-PG.m4a', 'Note, the shop closes at six on Sundays.', 20);
    env.run('runVoiceInbox'); env.run('runVoiceInbox');
    ok(!/Automatic draft saved/.test(f.desc || '') && env.logRows().some(r => r[1] === f.name && /not finished: Brain Dump/.test(r[5])), 'a Brain Dump write that fails is not swallowed: the file is not finished and the log says why');
    env.twoRuns();
    ok(env.bdTexts().filter(x => /closes at six/.test(x)).length === 1 && /Automatic draft saved/.test(f.desc || ''), 'the next run adds the line, then finishes the file');
  }

  console.log('\n[R40-X5. A Brain Dump line carries a marker for its audio files; neither writer adds a line whose marker is there]');
  {
    const env = bfEnv();
    const orig = env.ctx.nwiSetList_; let cut = true;
    env.ctx.nwiSetList_ = function (name) { if (name === 'VOICE_BD_WRITTEN' && cut) { cut = false; throw new Error('Exceeded maximum execution time'); } return orig.apply(this, arguments); };
    try { env.run('backfillVoiceMemos'); } catch (e) { /* stopped */ }
    env.ctx.nwiSetList_ = orig;
    const n1 = env.bdTexts().filter(x => /call the bank about the card/.test(x)).length;
    ok(n1 === 1, 'the backfill wrote the line, then stopped before VOICE_BD_WRITTEN was saved');
    delete env.props.BACKFILL_CURSOR; Object.keys(env.props).filter(k => /^BACKFILL_INDEX/.test(k)).forEach(k => delete env.props[k]);
    for (let i = 0; i < 6; i++) env.run('backfillVoiceMemos');
    ok(env.bdTexts().filter(x => /call the bank about the card/.test(x)).length === 1, 'run again: the line is not added a second time (its marker is in the doc)');
    ok(env.bd.named.some(n => n.name === 'nw-voice:idT1'), 'the marker is a named range on the line, named after the audio file id');
  }
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    const orig = env.ctx.nwiSetList_; let cut = true;
    env.ctx.nwiSetList_ = function (name) { if (name === 'VOICE_BD_WRITTEN' && cut) { cut = false; throw new Error('Exceeded maximum execution time'); } return orig.apply(this, arguments); };
    env.addAudio('20261129 112000-BM.m4a', 'Note, the library opens at ten tomorrow.', 20);
    env.twoRuns(); env.ctx.nwiSetList_ = orig; env.twoRuns();
    ok(env.bdTexts().filter(x => /library opens at ten/.test(x)).length === 1, 'the live writer: stopped before VOICE_BD_WRITTEN was saved, the retry finds the marker and adds no second line');
  }

  console.log('\n[R40-X8. The lines of a recording in parts are in part order in the Brain Dump]');
  {
    const env = sortEnv({ now: '2026-11-29T21:00:00Z', props: { SORT_ENABLED: 'false' } });
    env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'Part two words here.', 300); env.addAudio(MONO(3), 'Part three words here.', 120);
    env.twoRuns();
    const bd = env.bdTexts(), at = (w) => bd.findIndex(x => x.includes('Part ' + w + ' words here.'));
    ok(at('one') >= 0 && at('two') === at('one') + 1 && at('three') === at('two') + 1, 'parts 1, 2, 3 are three lines in that order, one after the other → ' + [at('one'), at('two'), at('three')].join(','));
    ok(bd[at('two')].startsWith('(continued)') && bd[at('three')].startsWith('(continued)'), 'parts 2 and 3 say (continued)');
  }

  console.log('\n[R40-X4/C5. Backfill: a continuation goes with its own recording (from its file name); a part whose name cannot be read is not sorted]');
  {
    const env = sortEnv({ now: '2026-11-29T20:00:00Z' });
    const CUR = 'docCur';
    const hdr = (t, extra) => '(voice memo, ' + t + ', 5 min 0 s' + (extra || '') + ', automatic draft, speakers as heard)';
    env.docs[AUTO_DOC].children = [H1('Fri, Nov 20, 2026'), { text: hdr('10:00 AM', ', part 1 of 2') + '\nRun part one words.\n' + SRCL('rP1'), heading: 'NORMAL' },
      { text: hdr('11:00 AM', ', part 1 of 2') + '\nLost name part one.\n' + SRCL('lost1'), heading: 'NORMAL' }].map(c => Object.assign({ attrs: {}, doc: env.docs[AUTO_DOC] }, c));
    mkDoc(env, CUR, 'NW Inbox — Automatic Voice Memo Transcripts (2)', [H1('Fri, Nov 20, 2026'),
      { text: hdr('10:15 AM') + '\nA different memo about the shop.\n' + SRCL('m1'), heading: 'NORMAL' },
      { text: '(continued, part 2 of 2, 10:05 AM, 2 min 0 s)\nRun part two words.\n' + SRCL('rP2'), heading: 'NORMAL' },
      { text: '(continued, part 2 of 2, 11:05 AM, 1 min 0 s)\nLost name part two.\n' + SRCL('lost2'), heading: 'NORMAL' }]);
    env.props.TRANSCRIPTS_DOC_IDS = AUTO_DOC + ',' + CUR; env.props.TRANSCRIPTS_DOC_ID = CUR;
    const f = (id, name) => env.addFile({ id, name, mime: 'audio/x-m4a', size: 4000, parent: env.done.getId() });
    f('rP1', '20261120T190000Z_Run_p001.m4a'); f('rP2', '20261120T190000Z_Run_p002.m4a'); f('m1', '20261120 101500-M1.m4a');
    const scan = env.run('(function () { return JSON.stringify(nwiBackfillScan_("2026-11-16")); })');
    const list = JSON.parse(scan).list, by = (k) => list.find(r => r.k === k) || {};
    eq(by('20261120T190000Z_Run').ids, ['rP1', 'rP2'], 'part 2, written in the next doc under another memo, goes with its own recording (read from its file name)');
    eq(by('m1').ids, ['m1'], 'the memo it sits under keeps only its own file');
    ok(!list.some(r => (r.ids || []).includes('lost2') && r.ids.includes('m1')), 'a part whose file name cannot be read is never added to another recording');
    const lost = list.filter(r => (r.ids || []).some(id => /^lost/.test(id)));
    ok(lost.length > 0 && lost.every(r => r.nosort), 'a recording in parts whose file name cannot be read is marked not to be sorted');
    env.run('backfillVoiceMemos'); for (let i = 0; i < 4; i++) env.run('backfillVoiceMemos');
    const q = JSON.parse(env.props.SORT_QUEUE || '{}'), done = env.run('(function () { return nwiGetList_("SORT_DONE"); })');
    ok(!Object.keys(q).some(k => q[k].ids.some(id => /^lost/.test(id))) && !done.some(k => /^lost/.test(k)), 'it is not queued for sorting');
    ok(env.logRows().some(r => /not sorted: file name unknown/.test(r[5])), 'the log says "not sorted: file name unknown"');
  }

  console.log('\n[R40-C6. The id lists keep 1,000 ids, and a save stopped part way leaves the list as it was]');
  {
    const env = makeEnv();
    ok(env.run('(function () { return NWI_LIST_KEEP; })') <= 1000, 'VOICE_BD_WRITTEN and SORT_DONE keep at most 1,000 ids (they kept 3,000: about 250 KB of the 500 KB all Script Properties share)');
    const ids = Array.from({ length: 600 }, (_, i) => '20261120T190000Z_A_long_recording_name_' + String(i).padStart(4, '0'));
    env.run(`(function () { nwiSetList_('SORT_DONE', ${JSON.stringify(ids)}); })`);
    const more = ids.slice(5).concat(['20261130T010000Z_new_one']); // the oldest go first, so every piece changes
    let n = 0; env.propFail = (k) => /^SORT_DONE/.test(k) && ++n === 2; // the run is stopped after the first piece of the new list is written
    try { env.run(`(function () { nwiSetList_('SORT_DONE', ${JSON.stringify(more)}); })`); } catch (e) { /* stopped */ }
    env.propFail = null;
    eq(env.run(`(function () { return nwiGetList_('SORT_DONE'); })`), ids, 'the list reads back whole, as it was before the save (no pieces from two versions)');
    env.run(`(function () { nwiSetList_('SORT_DONE', ${JSON.stringify(more)}); })`);
    eq(env.run(`(function () { return nwiGetList_('SORT_DONE'); })`), more, 'the next save works');
    ok(Object.keys(env.props).filter(k => /^SORT_DONE/.test(k)).length === Math.ceil(more.join(',').length / 8000) + 1, '...and leaves no pieces of the old version behind');
    const legacy = makeEnv({ props: { VOICE_BD_WRITTEN_0: 'a,b', VOICE_BD_WRITTEN_1: ',c' } });
    eq(legacy.run(`(function () { return nwiGetList_('VOICE_BD_WRITTEN'); })`), ['a', 'b', 'c'], 'a list saved the old way (VOICE_BD_WRITTEN_0, _1, …) is still read');
    const w = makeEnv({ props: { VOICE_WRITTEN_0: 'x1,x2' } });
    w.run(`(function () { nwiSetList_('VOICE_WRITTEN', ['x1', 'x2', 'x3']); })`);
    eq(w.run('(function () { return nwiVoiceWritten_(); })'), ['x1', 'x2', 'x3'], 'VOICE_WRITTEN is read the same way');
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


// ── Dec 12, 2026: the fixes from the Dec 7 read of the logs. Each block was written to fail on the code before it. ──
const sortCalls = (env) => env.gemCalls.filter(c => /sort one voice memo/.test(c.body.systemInstruction.parts[0].text));
const sortUser = (c) => c.body.contents[0].parts[0].text;
function partDec12Late() {
  console.log('\n[D1. Why a recording counted as finished: a part 2 a few seconds short of part 1 ended it, and 20 minutes after the newest part was too short]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'Part two words here.', 290);
    env.twoRuns();
    ok(sortCalls(env).length === 0, 'parts 1 and 2 are written, part 2 is 10 s shorter than part 1: it is NOT taken as the last part (it was, on Dec 6)');
    env.advance(25 * 60000);
    ok((env.run('runVoiceInbox'), sortCalls(env).length === 0), '25 minutes after part 2 (more than the old 20): still waiting');
    env.addAudio(MONO(3), 'Part three words here.', 300);
    env.twoRuns(); env.advance(30 * 60000); env.run('runVoiceInbox');
    ok(sortCalls(env).length === 0, 'part 3 came 25 minutes after part 2; 30 minutes after part 3 it is still waiting (quiet time 60 minutes)');
    env.addAudio(MONO(4), 'Part four words here.', 120);
    env.twoRuns(); env.advance(59 * 60000); env.run('runVoiceInbox');
    ok(sortCalls(env).length === 0, '59 minutes after part 4: still waiting');
    env.advance(2 * 60000); env.run('runVoiceInbox');
    ok(sortCalls(env).length === 1 && ['one', 'two', 'three', 'four'].every(w => sortUser(sortCalls(env)[0]).includes('Part ' + w + ' words here.')), 'once the recording has been quiet 60 minutes it is sorted once, with all four parts');
    ok(!env.logRows().some(r => /came after its recording was sorted/.test(r[5])), 'no part is late');
  }
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z', props: { SORT_QUIET_MINUTES: '30' } });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns();
    const vp = JSON.parse(env.props.VOICE_PARTS); vp['20261129T203609Z_watch_01M8MGBD'].total = 4; env.props.VOICE_PARTS = JSON.stringify(vp);
    env.advance(31 * 60000); env.run('runVoiceInbox');
    ok(sortCalls(env).length === 0, 'SORT_QUIET_MINUTES can be set (30 here); a part seen in Drive but not written yet (4 parts seen, 2 written) keeps it waiting after the quiet time');
    env.advance(6 * 3600000); env.run('runVoiceInbox');
    ok(sortCalls(env).length === 1, '...for at most 6 hours after its first part');
  }
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = { joys: [{ what: 'a good walk', who: [], quote: 'we had a good walk together' }], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio('20261206 112000-AB12.m4a', 'Joy, we had a good walk together today.', 24);
    env.twoRuns();
    ok(sortedLines(env).length === 1, 'a memo that is one file is still sorted in the run that writes it');
  }

  console.log('\n[D2. A part that comes after its recording was sorted is sorted with it: only its new items are filed, and the line under it says so]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const A = { what: 'making the garlic bread', who: [], quote: 'we were making the garlic bread and laughing' };
    const B = { what: 'baking cookies with Sophie', who: ['Sophie'], quote: 'then we baked cookies with Sophie in the evening' };
    env.sortAnswer = { joys: [A], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio(MONO(1), 'Joy, we were making the garlic bread and laughing.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    const voiceJoys = () => env.fsVal('practice_joy_2026_11').entries.concat((env.fsVal('practice_joy_2026_12') || { entries: [] }).entries).filter(e => e.source === 'voice');
    ok(sortCalls(env).length === 1 && voiceJoys().length === 1, 'the recording is sorted (parts 1 and 2): one joy');
    env.sortAnswer = { joys: [A, B], predictions: [], outcomes: [], wrong: [], reps: [] };
    const c = env.addAudio(MONO(3), 'And then we baked cookies with Sophie in the evening.', 100);
    env.twoRuns();
    ok(!env.logRows().some(r => /not sorted: part 3 came after/.test(r[5])) && env.logRows().some(r => r[1] === c.name && /came after its recording was sorted; it is sorted with its recording/.test(r[5])), 'the late part is not dropped: the log says it is sorted with its recording');
    env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(sortCalls(env).length === 2 && ['garlic bread', 'Part two words', 'cookies with Sophie'].every(w => sortUser(sortCalls(env)[1]).includes(w)), 'the whole recording is read again (parts 1, 2 and 3)');
    eq(voiceJoys().map(e => e.what).sort(), [A.what, B.what].sort(), 'only the new joy is filed: the garlic bread joy is not filed twice');
    const auto = env.auto(), i = auto.findIndex(x => x.endsWith('/d/' + c.id + '/view'));
    eq(auto[i + 1], "(sorted into Nikhil's World: part 3 came after the rest was sorted; from it: Joys 1)", 'the line under part 3 says what was filed from it');
    ok(!auto.some(x => /^\(not sorted into Nikhil's World: this part came after/.test(x)), 'no "not sorted" line');
    env.advance(61 * 60000); env.twoRuns(); env.run('sortVoiceNow');
    ok(sortCalls(env).length === 2 && voiceJoys().length === 2, 'nothing is sorted or filed again');
  }

  console.log('\n[D3. catchUpVoiceParts: the earlier late parts ("not sorted: part 3 came after …") are put back in line and filed]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const B = { what: 'baking cookies with Sophie', who: ['Sophie'], quote: 'then we baked cookies with Sophie in the evening' };
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio(MONO(1), 'Joy, we were making the garlic bread and laughing.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    const c = env.addAudio(MONO(3), 'And then we baked cookies with Sophie in the evening.', 100);
    env.twoRuns();
    // What the code before Dec 12 left: part 3 in SORT_DONE, the "not sorted" log row, no queue item; VOICE_PARTS gone after 3 days.
    const q = JSON.parse(env.props.SORT_QUEUE || '{}'); delete q['20261129T203609Z_watch_01M8MGBD']; env.props.SORT_QUEUE = JSON.stringify(q);
    env.run(`(function () { var d = nwiGetList_('SORT_DONE'); d.push(${JSON.stringify(c.id)}); nwiSetList_('SORT_DONE', d); })`);
    env.props.VOICE_PARTS = '{}';
    env.run(`(function () { nwiLog_(${JSON.stringify(c.name)}, '', '', '', 'sort: not sorted: part 3 came after its recording was sorted'); })`);
    env.sortAnswer = { joys: [B], predictions: [], outcomes: [], wrong: [], reps: [] };
    const r1 = env.run('(function () { return nwiSortCatchUpLate_(nwiLogRows_()); })');
    ok(r1.queued === 1 && r1.names[0] === c.name, 'the part is found from the log row and put back in line');
    env.run('sortVoiceNow');
    const joys = env.fsVal('practice_joy_2026_11').entries.filter(e => e.source === 'voice');
    ok(joys.length === 1 && joys[0].what === B.what, 'its joy is filed');
    ok(['garlic bread', 'cookies with Sophie'].every(w => sortUser(sortCalls(env).slice(-1)[0]).includes(w)), 'part 1 was found by its file name, so work and private are checked on the whole recording');
    const r2 = env.run('(function () { return nwiSortCatchUpLate_(nwiLogRows_()); })');
    ok(r2.queued === 0 && r2.already === 1, 'running it again puts nothing back in line');
  }
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = { joys: [{ what: 'x', who: [], quote: 'and then we baked cookies with Sophie' }], predictions: [], outcomes: [], wrong: [], reps: [] };
    const a = env.addAudio(MONO(1), 'Work, the survey reminders.', 300), c = env.addAudio(MONO(3), 'And then we baked cookies with Sophie in the evening.', 100);
    env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns();
    // Part 1's file was renamed and its record is gone: nothing tells the sorter whether the memo is work.
    env.drive.files[a.id].name = 'renamed.m4a'; env.props.VOICE_PARTS = '{}'; env.props.SORT_QUEUE = '{}';
    env.run(`(function () { nwiSortQueueLate_({ id: ${JSON.stringify(c.id)}, name: ${JSON.stringify(c.name)}, recorded: new Date() }, nwiPartOf_(${JSON.stringify(c.name)})); })`);
    env.run('sortVoiceNow');
    ok(sortCalls(env).length === 0 && env.auto().some(x => /part 1 was not found, so it is not known whether the memo is work/.test(x)), 'a late part whose part 1 cannot be found is not sorted (it might be work), and the line says why');
  }
}

const NO_ITEM = 'No item with the given ID could be found. Possibly because you have not edited this item or you do not have permission to access it.';
// Drive cannot find these file ids (Recly replaced or removed the file, or Drive did not answer): getFileById throws, as on Dec 6.
function unreadable(env, ids) {
  const gone = new Set(ids), orig = env.DriveApp.getFileById, out = { looks: 0, gone };
  env.DriveApp.getFileById = (id) => { if (gone.has(id)) { out.looks++; throw new Error(NO_ITEM); } return orig(id); };
  ids.forEach(id => { out[id] = env.drive.files[id].parent; env.drive.files[id].parent = 'elsewhere'; });
  out.back = (id) => { gone.delete(id); env.drive.files[id].parent = out[id]; };
  return out;
}
const cloudState = (env, id) => env.props['NWI_CLOUD_' + id] && JSON.parse(env.props['NWI_CLOUD_' + id]);
function partDec12Unreadable() {
  console.log('\n[E1. "pending source unavailable": the part is kept waiting (never dropped), logged once, and checked after 1 hour, 6 hours, then once a day]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const A = { what: 'making the garlic bread', who: [], quote: 'we were making the garlic bread and laughing' };
    const B = { what: 'baking cookies with Sophie', who: ['Sophie'], quote: 'then we baked cookies with Sophie in the evening' };
    env.sortAnswer = { joys: [A, B], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio(MONO(1), 'Joy, we were making the garlic bread and laughing.', 300);
    const b = env.addAudio(MONO(2), 'And then we baked cookies with Sophie in the evening.', 300);
    env.run('runVoiceInbox'); // both parts are at the worker
    const key = cloudState(env, b.id).key, objects = Object.keys(env.objects).filter(k => k.includes(key)).sort();
    ok(objects.includes('jobs/' + key + '/result.json'), 'part 2 has a result at the worker');
    const u = unreadable(env, [b.id]);
    env.run('runVoiceInbox'); env.run('runVoiceInbox'); env.run('runVoiceInbox');
    const st = cloudState(env, b.id), rows = () => env.logRows().filter(r => r[1] === b.name && /source unavailable|cannot be read|can be read again/.test(r[5]));
    ok(st && st.phase === 'source-waiting' && st.key === key && st.was === 'waiting', 'part 2 is marked waiting; its state and job are kept → ' + JSON.stringify(st && { phase: st.phase, was: st.was }));
    eq(Object.keys(env.objects).filter(k => k.includes(key)).sort(), objects, 'nothing is deleted at the worker (the held result stays)');
    eq(rows().map(r => r[5]), ['pending source unavailable: ' + NO_ITEM + ' (kept waiting; checked again after 1 hour, 6 hours, then once a day for 14 days)'], 'the error is logged once, not on every run');
    ok(u.looks === 1, 'Drive is not asked again before the hour is up (' + u.looks + ' look)');
    env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(u.looks === 2 && rows().length === 1, 'after 1 hour: checked once more, still unreadable, no new log row');
    env.advance(3 * 3600000); env.run('runVoiceInbox');
    ok(u.looks === 2, '...not checked again 3 hours later');
    env.advance(3 * 3600000); env.run('runVoiceInbox');
    ok(u.looks === 3, '6 hours after that: checked');
    env.advance(12 * 3600000); env.run('runVoiceInbox');
    ok(u.looks === 3, '12 hours later: not yet');
    // Meanwhile the recording waited (part 2 is still owed) for 6 hours after its first part, then was sorted from part 1.
    ok(sortCalls(env).length === 1 && !sortUser(sortCalls(env)[0]).includes('cookies'), 'the recording was sorted without the missing part after 6 hours');
    env.advance(12 * 3600000 + 60000); env.run('runVoiceInbox');
    ok(u.looks === 4, 'a day after the 6-hour check: checked');
    u.back(b.id);
    env.advance(24 * 3600000); env.twoRuns();
    ok(!cloudState(env, b.id) && env.auto().some(x => x.includes('And then we baked cookies with Sophie')), 'once the file can be read it is processed as normal: part 2 is written from the result that was kept');
    ok(rows().some(r => /can be read again/.test(r[5])), 'the log says it can be read again');
    env.advance(61 * 60000); env.run('runVoiceInbox');
    const joys = env.fsVal('practice_joy_2026_11').entries.concat((env.fsVal('practice_joy_2026_12') || { entries: [] }).entries).filter(e => e.source === 'voice');
    eq(joys.map(e => e.what).sort(), [A.what, B.what].sort(), 'the late-part rule: only the new joy is filed from it, nothing twice');
  }
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const a = env.addAudio('20261206 112000-AB12.m4a', 'Joy, one memo.', 24);
    const b = env.addAudio('20261206 112500-CD34.m4a', 'Joy, a second memo.', 24);
    const c = env.addAudio('20261206 113000-EF56.m4a', 'Joy, a third memo.', 24);
    env.run('runVoiceInbox');
    unreadable(env, [a.id, b.id]); env.run('runVoiceInbox');
    ok(cloudState(env, a.id).phase === 'source-waiting' && cloudState(env, b.id).phase === 'source-waiting', 'two parts waiting for their files');
    env.twoRuns();
    ok(env.auto().some(x => x.includes('Joy, a third memo.')), 'waiting parts do not take the two places at the worker: the next memo is transcribed');
  }

  console.log('\n[E2. Still unreadable after 14 days: one check row naming the recording, the part and the date; it stays waiting until he clears it]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.addAudio(MONO(1), 'Part one words here.', 300);
    const b = env.addAudio(MONO(2), 'Part two words here.', 300);
    env.run('runVoiceInbox');
    const u = unreadable(env, [b.id]);
    env.run('runVoiceInbox');
    for (let d = 0; d < 16; d++) { env.advance(24 * 3600000); env.run('runVoiceInbox'); env.run('runVoiceInbox'); }
    const checks = env.logRows().filter(r => /^check: /.test(r[5]));
    eq(checks.map(r => [r[1], r[5]]), [[b.name, 'check: recording 20261129T203609Z_watch_01M8MGBD, part 2 (' + b.name + ') could not be read since Dec 6, 2026; it stays waiting until you clear it (run clearUnreadableParts)']], 'one check row, not one a day');
    ok(u.looks <= 17, 'checked at most once a day (' + u.looks + ' looks in 16 days)');
    ok(cloudState(env, b.id).phase === 'source-waiting', 'it is still waiting');
    env.run('clearUnreadableParts');
    const st = cloudState(env, b.id);
    ok(st && st.phase === 'cleared' && st.key, 'clearUnreadableParts marks it cleared; its state is kept (nothing deleted)');
    ok(env.log.logs.some(l => /1 part cleared/.test(l)), 'and says how many it cleared → ' + env.log.logs.slice(-1));
    const looks = u.looks; env.advance(3 * 24 * 3600000); env.run('runVoiceInbox');
    ok(u.looks === looks, 'a cleared part is not checked again');
  }

  console.log('\n[E3. catchUpVoiceParts: parts that hit this error before Dec 12 (held for review) join the same waiting list]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.addAudio(MONO(1), 'Joy, we were making the garlic bread and laughing.', 300);
    const b = env.addAudio(MONO(2), 'And then we baked cookies with Sophie in the evening.', 300);
    env.run('runVoiceInbox');
    // What the code before Dec 12 did with the error: held for good, logged.
    const old = cloudState(env, b.id); old.phase = 'held'; old.reason = 'Source unavailable; retained worker result requires review.';
    env.props['NWI_CLOUD_' + b.id] = JSON.stringify(old);
    env.run(`(function () { nwiLog_(${JSON.stringify(b.name)}, '', '', '', 'pending source unavailable: ${NO_ITEM}'); nwiLog_('20261201T100000Z_gone_p003.m4a', '', '', '', 'pending source unavailable: ${NO_ITEM}'); })`);
    const u = unreadable(env, [b.id]);
    env.run('catchUpVoiceParts');
    const st = cloudState(env, b.id);
    ok(st.phase === 'source-waiting' && st.was === 'waiting' && st.key === old.key, 'the held part is now waiting, with its job kept');
    ok(env.log.logs.some(l => /2 parts that could not be read are waiting again/.test(l)) && env.log.logs.some(l => /20261201T100000Z_gone_p003\.m4a/.test(l)), 'the output names what it found, and the logged part it has no record of → ' + env.log.logs.join(' | '));
    const w = JSON.parse(env.props.VOICE_UNREADABLE_NAMES || '[]');
    ok(w.some(x => x.name === '20261201T100000Z_gone_p003.m4a'), 'a logged part with no record is kept on the waiting list by its name');
    env.advance(61 * 60000); u.back(b.id); env.twoRuns();
    ok(env.auto().some(x => x.includes('And then we baked cookies with Sophie')), 'at its next check it is read and written');
    env.run('catchUpVoiceParts');
    ok(/\n0 parts that could not be read/.test(env.log.logs.slice(-1)[0]), 'running it again adds nothing → ' + env.log.logs.slice(-1)[0]);
  }
}

// The worker fails a section of this source: n times (Infinity: always). how 'status': the job ends "failed" with the worker's error;
// how 'text': the job ends "complete" but the text has the failed section's placeholder line.
function failSections(env, id, n, how) {
  const base = env.route, st = { left: n, runs: 0 };
  env.route = (c) => {
    const r = base(c);
    if (/^https:\/\/run\.googleapis\.com\/v2\/.+:run$/.test(c.url)) {
      const key = c.body.overrides.containerOverrides[0].env[0].value, req = env.objects['jobs/' + key + '/request.json'].json;
      if (req.source_id === id) {
        st.runs++;
        if (st.left-- > 0) {
          const head = { pipeline: 'nw-cloud-v1', source_id: req.source_id, source_generation: req.source_generation, duration_seconds: 300 };
          env.objects['jobs/' + key + '/result.json'] = { json: how === 'text'
            ? Object.assign(head, { status: 'complete', intervals_verified: true, completed_sections: 3, expected_sections: 3, text: '[Section 1/3 · 00:00:00–00:02:00]\nI think the car will not charge tonight.\n[Section 2/3 · 00:02:00–00:04:00]\n[no complete draft published]\n[Section 3/3 · 00:04:00–00:05:00]\nAnyway that is it.' })
            : Object.assign(head, { status: 'failed', error: 'Section 3 failed after 3 attempts; no complete draft published' }) };
        }
      }
    }
    return r;
  };
  return st;
}
function partDec12Partial() {
  console.log('\n[F1. A part with a failed section ("no complete draft published") holds its recording back: it is transcribed again, and the recording is sorted only once it is complete]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = { joys: [], predictions: [{ prediction: 'the car will not charge', before: null, tags: [], quote: 'I think the car will not charge tonight' }], outcomes: [], wrong: [], reps: [] };
    env.addAudio(MONO(1), 'I think the car will not charge tonight.', 300);
    const b = env.addAudio(MONO(2), 'And the rest of what I said.', 300);
    const st = failSections(env, b.id, 1, 'status');
    env.twoRuns();
    ok(cloudState(env, b.id) && cloudState(env, b.id).phase !== 'held' && cloudState(env, b.id).partial, 'part 2 is marked partial, not held → ' + JSON.stringify(cloudState(env, b.id) && cloudState(env, b.id).partial));
    ok(env.logRows().some(r => r[1] === b.name && /section 3 could not be transcribed \(Section 3 failed after 3 attempts; no complete draft published\); not written or sorted yet; transcribed again in 1 hour \(try 1 of 3\)/.test(r[5])), 'the log says why and when it is tried again');
    env.advance(61 * 60000 - 10 * 60000); env.run('runVoiceInbox');
    ok(sortCalls(env).length === 0, 'part 1 has been quiet 50 minutes … and the recording is not sorted from part 1 alone');
    env.advance(11 * 60000); env.twoRuns();
    ok(st.runs === 2 && env.auto().some(x => x.includes('And the rest of what I said.')), 'after 1 hour part 2 is transcribed again (a new job; the first one is kept) and written');
    env.advance(30 * 60000); env.run('runVoiceInbox');
    ok(sortCalls(env).length === 0, '...the recording waits its quiet time after that');
    env.advance(31 * 60000); env.run('runVoiceInbox');
    ok(sortCalls(env).length === 1 && sortUser(sortCalls(env)[0]).includes('And the rest of what I said.'), 'then it is sorted once, complete');
  }
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.addAudio(MONO(1), 'I think the car will not charge tonight.', 300);
    const b = env.addAudio(MONO(2), 'And the rest.', 300);
    failSections(env, b.id, 1, 'status');
    env.twoRuns(); env.advance(7 * 3600000); env.run('sortVoiceNow');
    ok(sortCalls(env).length === 0 || sortUser(sortCalls(env)[0]).includes('And the rest.'), 'sortVoiceNow does not sort it from part 1 alone either');
  }

  console.log('\n[F2. A memo whose section never completes is not sorted; its words are kept and the line under it says why]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = { joys: [], predictions: [{ prediction: 'the car will not charge', before: null, tags: [], quote: 'I think the car will not charge tonight' }], outcomes: [], wrong: [], reps: [] };
    const a = env.addAudio('20261206 112000-AB12.m4a', 'unused', 300);
    const st = failSections(env, a.id, Infinity, 'text');
    env.twoRuns();
    ok(!env.auto().some(x => x.includes('car will not charge')) && cloudState(env, a.id).partial, 'a "complete" result with a "[no complete draft published]" section is not written or sorted yet');
    env.advance(61 * 60000); env.twoRuns();
    env.advance(6 * 3600000 + 60000); env.twoRuns();
    env.advance(24 * 3600000 + 60000); env.twoRuns();
    ok(st.runs === 4, 'tried 3 more times (after 1 hour, 6 hours, a day) → ' + st.runs + ' jobs');
    const auto = env.auto(), i = auto.findIndex(x => x.includes('I think the car will not charge tonight.'));
    ok(i > 0, 'after the last try the words it has are written, so nothing is lost');
    eq(auto[i + 1], "(not sorted into Nikhil's World: section 2 of 3 could not be transcribed after 3 more tries, so the words are incomplete; nothing from this memo was filed)", 'the line under the memo says why it was not sorted');
    ok(sortCalls(env).length === 0 && !(env.fsVal('practice_log_2026_12') || { entries: [] }).entries.length, 'nothing was sorted or filed');
    env.advance(2 * 3600000); env.twoRuns(); env.run('sortVoiceNow');
    ok(sortCalls(env).length === 0 && env.auto().filter(x => /^\(not sorted into/.test(x)).length === 1, 'never later either, and the line is written once');
  }
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = { joys: [], predictions: [{ prediction: 'x', before: null, tags: [], quote: 'I think the car will not charge tonight' }], outcomes: [], wrong: [], reps: [] };
    const a = env.addAudio(MONO(1), 'I think the car will not charge tonight.', 300);
    const b = env.addAudio(MONO(2), 'And the rest.', 300);
    failSections(env, b.id, Infinity, 'status');
    env.twoRuns();
    [61 * 60000, 6 * 3600000 + 60000, 24 * 3600000 + 60000, 2 * 3600000].forEach(ms => { env.advance(ms); env.twoRuns(); });
    ok(cloudState(env, b.id).phase === 'held', 'a part whose job keeps failing is held after 3 more tries, as before');
    const auto = env.auto(), i = auto.findIndex(x => x.includes('I think the car will not charge tonight.'));
    eq(auto[i + 1], "(not sorted into Nikhil's World: part 2, section 3 could not be transcribed after 3 more tries, so the words are incomplete; nothing from this memo was filed)", 'its recording is not sorted; the line under part 1 says why');
    ok(sortCalls(env).length === 0, 'nothing sorted');
  }
}

function partDec12Log() {
  console.log('\n[G1. The NW Inbox log keeps only rows that mean something: no "nothing to file" row, and the same row for the same file once a day]');
  const logSheet = (env) => env.sheets[env.props.NW_LOG_SHEET_ID].rows;
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
    const a = env.addAudio('20261206 112000-AB12.m4a', 'Hello there, this is a test.', 24);
    env.twoRuns();
    ok(env.auto().includes("(sorted into Nikhil's World: nothing to file)"), 'the memo still gets its line "(sorted into Nikhil\'s World: nothing to file)"');
    ok(!env.logRows().some(r => /nothing to file/.test(r[5])), '...but the log sheet gets no row for it');
    env.sortAnswer = { joys: [{ what: 'a walk', who: [], quote: 'we had a good walk' }], predictions: [], outcomes: [], wrong: [], reps: [] };
    env.addAudio('20261206 113000-CD34.m4a', 'Joy, we had a good walk.', 24);
    env.twoRuns();
    ok(env.logRows().some(r => /^sort: \(sorted into Nikhil's World: Joys 1\)$/.test(r[5])), 'a sort that filed something is logged');
  }
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.lockOk = false;
    for (let i = 0; i < 4; i++) { env.run('runVoiceInbox'); env.advance(15 * 60000); }
    ok(env.logRows().filter(r => /another run is going/.test(r[5])).length === 1, 'a run skipped four times in a day: one row');
    for (let i = 0; i < 3; i++) env.run(`(function () { nwiLog_('x.m4a', 2.5, '', '', 'waiting: daily submission allowance'); })`);
    env.run(`(function () { nwiLog_('y.m4a', 2.5, '', '', 'waiting: daily submission allowance'); nwiLog_('x.m4a', '', '', '', 'cloud worker queued; original retained until complete'); })`);
    eq(env.logRows().filter(r => /^(waiting|cloud worker)/.test(r[5])).map(r => r[1] + ' ' + r[5]), ['x.m4a waiting: daily submission allowance', 'y.m4a waiting: daily submission allowance', 'x.m4a cloud worker queued; original retained until complete'], 'the same row for the same file is written once a day; another file or another status is written');
    env.advance(24 * 3600000); env.run(`(function () { nwiLog_('x.m4a', 2.5, '', '', 'waiting: daily submission allowance'); })`);
    ok(env.logRows().filter(r => r[1] === 'x.m4a' && /waiting/.test(r[5])).length === 2, 'the next day it is written again (once)');
  }

  console.log('\n[G2. Rows older than 30 days move to "NW Inbox log archive": copied, read back, and only then taken out of the log; nothing is lost]');
  {
    const env = sortEnv({ now: '2026-12-12T21:00:00Z' });
    env.run(`(function () { nwiLog_('start', '', '', '', 'first row'); })`); // makes the log sheet
    const rows = logSheet(env), at = (days) => env.fmt(new Date(Date.parse('2026-12-12T21:00:00Z') - days * 86400000 + 3600000), 'yyyy-MM-dd HH:mm:ss'); // an hour younger than d days
    rows.splice(1); // header only
    const old = [];
    for (let d = 45; d >= 1; d--) { const r = [at(d), 'f' + d + '.m4a', '', '', '', 'row ' + d + ' days ago']; rows.push(r); if (d > 30) old.push(r.slice()); }
    // Sheets gives a time it recognised back as a date: one of the old rows is a Date.
    rows[3][0] = new Date(Date.parse('2026-12-12T21:00:00Z') - 43 * 86400000);
    const before = rows.map(r => r.slice());
    env.run('runVoiceInbox');
    const archId = Object.keys(env.sheets).find(id => env.drive.files[id] && env.drive.files[id].name === 'NW Inbox log archive');
    ok(archId, 'an archive spreadsheet "NW Inbox log archive" is made');
    const arch = env.sheets[archId].rows;
    eq(arch[0], ['time', 'file', 'minutes', 'input tokens', 'output tokens', 'status'], 'it has the same heading');
    eq(arch.slice(1).map(r => r[5]), old.map(r => r[5]), 'the 15 rows older than 30 days are in it, in order → ' + JSON.stringify(arch.slice(0,4)));
    ok(String(arch[3][0]) === String(before[3][0]), 'cells are copied as they were');
    eq(logSheet(env)[0], before[0], 'the log keeps its heading');
    ok(logSheet(env).slice(1).every(r => !/^row (3[1-9]|4\d) days ago$/.test(r[5])) && logSheet(env).some(r => r[5] === 'row 30 days ago') && logSheet(env).some(r => r[5] === 'row 1 days ago'), 'the log keeps the last 30 days');
    const all = arch.slice(1).concat(logSheet(env).slice(1)).map(r => r[5]);
    ok(before.slice(1).every(r => all.includes(r[5])), 'every row is in the log or the archive: nothing lost');
    env.run('runVoiceInbox');
    ok(env.sheets[archId].rows.length === 16, 'run again the same day: nothing more is moved');
  }
  {
    const env = sortEnv({ now: '2026-12-12T21:00:00Z' });
    env.run(`(function () { nwiLog_('start', '', '', '', 'first row'); })`);
    const rows = logSheet(env), at = (days) => env.fmt(new Date(Date.parse('2026-12-12T21:00:00Z') - days * 86400000 + 3600000), 'yyyy-MM-dd HH:mm:ss'); // an hour younger than d days
    rows.splice(1);
    for (let d = 40; d >= 25; d--) rows.push([at(d), 'f' + d, '', '', '', 'row ' + d]);
    let fail = 1; env.sheetDeleteFail = () => fail-- > 0;   // the copy is made, then taking the rows out fails
    env.run('runVoiceInbox');
    const archId = Object.keys(env.sheets).find(id => env.drive.files[id] && env.drive.files[id].name === 'NW Inbox log archive');
    ok(env.sheets[archId].rows.length === 11 && logSheet(env).filter(r => /^row/.test(r[5])).length === 16, 'taking the rows out failed: they are in both, none lost');
    env.advance(24 * 3600000); env.run('runVoiceInbox');
    const archRows = env.sheets[archId].rows.slice(1).map(r => r[5]);
    ok(archRows.length === new Set(archRows).size, 'next day: no row is copied twice → ' + archRows.length);
    eq(archRows, ['row 40', 'row 39', 'row 38', 'row 37', 'row 36', 'row 35', 'row 34', 'row 33', 'row 32', 'row 31', 'row 30'], 'the archive is in order');
    ok(!logSheet(env).some(r => ['row 40', 'row 31', 'row 30'].includes(r[5])), 'the copied rows are taken out of the log, and the row that is now 31 days old is moved too');
  }
}

function partDec12Lines() {
  console.log('\n[H1. Voice Brain Dump lines carry the same numbers as the app\'s lines, when the memo gave them]');
  const caps = (env) => ((env.fsVal('dump_captures_2026_11') || { entries: [] }).entries).filter(c => /^d_v/.test(c.id)).map(c => c.tag + ' ' + c.text);
  {
    const env = sortEnv();
    env.sortAnswer = {
      joys: [],
      predictions: [{ prediction: 'the car will not start tomorrow', before: 7, tags: [], quote: 'I think the car will not start tomorrow, like a seven' }],
      outcomes: [{ prediction_id: 'e_wait1', outcome: 'I did make the sun window for skiing', result: "didn't", after: 3, consequence: 'I had to rush lunch', consequence_bad: 4, quote: 'I did make the sun window for skiing, after was a three, I had to rush lunch, how bad four' }],
      wrong: [{ what: 'I left the bathroom window open', did: 'closed it', who: ['Corky'], part: 'not checking before I left', quote: 'I left the bathroom window open and Corky yelled, the part was not checking' }],
      reps: [],
    };
    env.addAudio('20261126 154500-AB12.m4a', 'I think the car will not start tomorrow, like a seven. I did make the sun window for skiing, after was a three, I had to rush lunch, how bad four. I left the bathroom window open and Corky yelled, the part was not checking before I left. Then I closed it.', 60);
    env.twoRuns();
    eq(caps(env).sort(), [
      "predict outcome: I did make the sun window for skiing (didn't) · result guessed · after: 3/10 · because of it: I had to rush lunch (how bad 4/10)",
      'predict: the car will not start tomorrow · how sure or bad: 7/10',
      'wrong: I left the bathroom window open · did: closed it · with: Corky · which part: not checking before I left',
    ], 'predict "how sure or bad", outcome "after" and "because of it … (how bad)", wrong "which part"');
    const w = env.fsVal('practice_wrong_2026_11').entries.find(e => e.source === 'voice');
    ok(w && w.part === 'not checking before I left', 'the Went wrong entry has its part');
    const o = env.fsVal('practice_log_2026_11_24').entries.find(e => e.id === 'e_wait1');
    ok(o && o.consequence === 'I had to rush lunch' && o.consequenceBad === 4 && o.after === 3, 'the outcome sets consequence and consequenceBad on the prediction, as the app does');
    const sys = env.gemCalls[0].body.generationConfig.responseSchema.properties;
    ok(sys.wrong.items.properties.part && sys.outcomes.items.properties.consequence && sys.outcomes.items.properties.consequence_bad, 'the model is asked for them');
  }
  {
    const env = sortEnv();
    env.sortAnswer = {
      joys: [],
      predictions: [{ prediction: 'the car will not start tomorrow', before: null, tags: [], quote: 'I think the car will not start tomorrow' }],
      outcomes: [{ prediction_id: 'e_wait1', outcome: 'I did make the sun window for skiing', result: '', after: null, consequence: '', consequence_bad: 5, quote: 'I did make the sun window for skiing, how bad five' }],
      wrong: [{ what: 'I left the bathroom window open', did: '', who: [], part: '', quote: 'I left the bathroom window open and Corky yelled' }],
      reps: [],
    };
    env.addAudio('20261126 154500-AB12.m4a', 'I think the car will not start tomorrow. I did make the sun window for skiing, how bad five. I left the bathroom window open and Corky yelled.', 60);
    env.twoRuns();
    eq(caps(env).sort(), [
      'predict outcome: I did make the sun window for skiing (partly) · result guessed · because of it: (how bad 5/10)',
      'predict: the car will not start tomorrow',
      'wrong: I left the bathroom window open',
    ], 'a part not given is left out, with its separator (how bad alone when only it was given)');
  }
}

// A playbook like his (Dec 11, 2026: 159 practices). filler: how many other practices, each with a long "when" and "now".
function bigPlaybook(filler = 150) {
  const pad = ' And a few more words here so that this line runs well past one hundred and twenty characters, as some of his do.';
  const list = [
    { id: 'exhale-first', name: 'Exhale first (cyclic sigh)', status: 'new', when: 'When you notice bracing or breath-holding, or before getting up.', now: 'Two inhales through the nose, then one long exhale through the mouth. 1 to 3 times.' + pad },
    { id: 'cold-face', name: 'Cold face (dive reflex)', status: 'active', when: 'When the alarm is loud in the body and it needs to drop fast.', now: 'Breath in, hold, cool water on your face for a few seconds.' },
    { id: 'waking-ladder', name: 'Waking ladder', status: 'active', when: 'In the morning, from eyes open to up.', steps: ['Eyes open: name the time', 'Feet on the floor', 'Stand up'] },
    { id: 'daily-ten', name: 'Daily 10: hips, hamstrings, glutes', status: 'active', when: 'Once a day, any time.', now: 'Ten minutes of stretches: hips, hamstrings, glutes.' },
    { id: 'move-while-you-do', name: 'Move while you do it', status: 'new', when: 'While brushing teeth, waiting for the kettle or on the phone.', now: 'Add a small movement: calf raises, squats or a stretch.' },
    { id: 'pause-contain-return', name: 'Pause, Contain, Return (for a cascade)', status: 'homework', when: 'When a cascade starts.', now: 'Pause. Contain it in the Brain Dump. Return to one small action.' },
    { id: 'sit-model', name: 'SIT model', status: 'reference', when: 'Reading.', now: 'Read it.' },
    { id: 'therapist-only', name: 'Session-only practice', status: 'in-session', when: 'Only with the therapist.', now: 'Do it in the session.' },
    { id: 'old-thing', name: 'Old retired thing', status: 'retired', when: 'Never.', now: 'Nothing.' },
    { id: 'nope', name: 'Not working thing', status: 'not-working', when: 'Never.', now: 'Nothing.' },
  ];
  for (let i = 1; i <= filler; i++) list.push({ id: 'filler-' + i, name: 'Filler practice ' + i, status: i % 3 ? 'new' : 'active', when: 'When topic number ' + i + ' comes up during the day.' + pad, now: 'Do the filler thing number ' + i + ' slowly.' + pad });
  return list;
}
const repsOf = (env, day, pid) => ((env.fsVal('practice_log_' + day) || { entries: [] }).entries).filter(e => e.practiceId === pid);
const repAnswer = (reps) => ({ joys: [], predictions: [], outcomes: [], wrong: [], reps });
function partDec12Practice() {
  console.log('\n[P1. Practices are sent with "when" and "now" (each cut to about 120 characters); a big playbook is shortlisted by shared words]');
  {
    const env = sortEnv();
    env.fsPut('practice_playbook', { version: 'x', practices: bigPlaybook(0) });
    env.sortAnswer = repAnswer([]);
    env.addAudio('20261126 090000-AB12.m4a', 'This morning I did three cyclic sighs before getting up.', 30);
    env.twoRuns();
    const user = sortUser(sortCalls(env)[0]), line = user.split('\n').find(l => /^Practices \(id, name, when to use it, what to do\): /.test(l));
    ok(line, 'a small playbook: one line with every practice in full');
    const list = JSON.parse(line.slice(line.indexOf(': ') + 2));
    const ex = list.find(x => x[0] === 'exhale-first'), cf = list.find(x => x[0] === 'cold-face'), wl = list.find(x => x[0] === 'waking-ladder');
    ok(ex && ex[2].startsWith('When you notice bracing') && ex[3].startsWith('Two inhales') && ex[3].length <= 120, '"when" and "now" are sent, each cut to about 120 characters → ' + (ex && ex[3].length));
    ok(cf && /cool water on your face/.test(cf[3]) && wl && wl[3] === 'Eyes open: name the time', 'cold face has its "now"; a practice with no "now" sends its first step');
    ok(!list.some(x => ['sit-model', 'old-thing', 'nope', 'therapist-only'].includes(x[0])), 'reference, retired, not-working and in-session practices are not sent in full');
    ok(/Other practices \(id, name\): .*therapist-only/.test(user) && !/sit-model|old-thing|"nope"/.test(user), 'an in-session practice is still named (id and name), as before; reference, retired and not-working are not sent');
  }
  {
    const env = sortEnv();
    env.fsPut('practice_playbook', { version: 'x', practices: bigPlaybook(150) });
    env.sortAnswer = repAnswer([]);
    env.addAudio('20261126 090000-AB12.m4a', 'This morning I did three cyclic sighs before getting up, then I put cold water on my face.', 30);
    env.twoRuns();
    const user = sortUser(sortCalls(env)[0]), lines = user.split('\n');
    const full = lines.find(l => /^Practices that may fit \(id, name, when to use it, what to do\): /.test(l)), rest = lines.find(l => /^Other practices \(id, name\): /.test(l));
    ok(full && rest, 'a playbook too large to send in full: a shortlist in full, the rest by id and name');
    const fl = JSON.parse(full.slice(full.indexOf(': ') + 2)), rl = JSON.parse(rest.slice(rest.indexOf(': ') + 2));
    ok(fl.length <= 25 && fl.some(x => x[0] === 'exhale-first') && fl.some(x => x[0] === 'cold-face'), 'at most 25 in full, chosen by words shared with the memo (cyclic sigh → Exhale first, cold … face → Cold face) → ' + fl.map(x => x[0]).slice(0, 6).join(', '));
    ok(rl.length + fl.length === 157 && rl.every(x => x.length === 2), 'every other practice is still there by id and name → ' + (rl.length + fl.length));
    ok(user.length < 30000, 'the request stays small (' + user.length + ' characters)');
  }

  console.log('\n[P2. A described practice is a rep even when he does not name it; plans, wishes, advice and other people\'s actions are not]');
  {
    const env = sortEnv();
    env.fsPut('practice_playbook', { version: 'x', practices: bigPlaybook(0) });
    env.sortAnswer = repAnswer([
      { practice_id: 'exhale-first', count: 3, count_given: true, confidence: 0.92, step: '', note: '', quote: 'I did three cyclic sighs before getting up' },
      { practice_id: 'cold-face', count: 1, count_given: false, confidence: 0.9, step: '', note: '', quote: 'then I put cold water on my face' },
    ]);
    env.addAudio('20261126 090000-AB12.m4a', 'This morning I did three cyclic sighs before getting up, then I put cold water on my face.', 30);
    env.twoRuns();
    const ex = repsOf(env, '2026_11_26', 'exhale-first'), cf = repsOf(env, '2026_11_26', 'cold-face');
    ok(ex.length === 3 && cf.length === 1, '"three cyclic sighs" is 3 reps of Exhale first; "cold water on my face" is a rep of Cold face');
    ok(cf[0].voice && cf[0].voice.quote === 'then I put cold water on my face' && cf[0].source === 'voice' && cf[0].device === 'NW Inbox (voice memo)', 'today\'s shape, with the quote and where it was found');
  }
  {
    const env = sortEnv();
    env.fsPut('practice_playbook', { version: 'x', practices: bigPlaybook(0) });
    env.sortAnswer = repAnswer([{ practice_id: 'daily-ten', count: 1, count_given: false, confidence: 0.85, step: '', note: '', quote: 'I should do my stretches' }]);
    env.addAudio('20261126 090000-AB12.m4a', 'I should do my stretches later today.', 10);
    env.twoRuns();
    ok(repsOf(env, '2026_11_26', 'daily-ten').length === 0, '"I should do my stretches": no rep');
    ok(/reps: only what he says he did/i.test(sortCalls(env)[0].body.systemInstruction.parts[0].text) || /plans or wishes/.test(sortCalls(env)[0].body.systemInstruction.parts[0].text), 'the model is told the rule');
  }
  {
    const env = sortEnv();
    env.fsPut('practice_playbook', { version: 'x', practices: bigPlaybook(0) });
    env.sortAnswer = repAnswer([
      { practice_id: 'exhale-first', count: 1, count_given: false, confidence: 0.9, step: '', note: '', quote: 'Sophie did the cyclic sighs with her class' },
      { practice_id: 'cold-face', count: 1, count_given: false, confidence: 0.9, step: '', note: '', quote: 'my therapist told me to put cold water on my face' },
      { practice_id: 'daily-ten', count: 1, count_given: false, confidence: 0.9, step: '', note: '', quote: 'I want to get back to the stretches' },
    ]);
    env.addAudio('20261126 090000-AB12.m4a', 'Sophie did the cyclic sighs with her class. And my therapist told me to put cold water on my face. I want to get back to the stretches.', 30);
    env.twoRuns();
    ok(['exhale-first', 'cold-face', 'daily-ten'].every(p => repsOf(env, '2026_11_26', p).length === 0), 'someone else\'s action, advice he was given, and a wish: no rep');
  }

  console.log('\n[P3. One step of a bigger practice is a rep with "step: …"; a match below 0.8 is a check row, not a rep]');
  {
    const env = sortEnv();
    env.fsPut('practice_playbook', { version: 'x', practices: bigPlaybook(0) });
    env.sortAnswer = repAnswer([
      { practice_id: 'waking-ladder', count: 1, count_given: false, confidence: 0.85, step: 'Feet on the floor', note: '', quote: 'I got my feet on the floor right away' },
      { practice_id: 'move-while-you-do', count: 1, count_given: false, confidence: 0.55, step: '', note: '', quote: 'I brushed my teeth and then made tea' },
    ]);
    env.addAudio('20261126 090000-AB12.m4a', 'I got my feet on the floor right away. I brushed my teeth and then made tea.', 30);
    env.twoRuns();
    const wl = repsOf(env, '2026_11_26', 'waking-ladder');
    ok(wl.length === 1 && wl[0].note === 'step: Feet on the floor', 'a step: a rep with the note "step: Feet on the floor"');
    ok(repsOf(env, '2026_11_26', 'move-while-you-do').length === 0, 'a match of 0.55: no rep');
    ok(env.logRows().some(r => /^check: possible rep of Move while you do it \("I brushed my teeth and then made tea", match 0\.55\); not logged$/.test(r[5])), 'one check row in the log names the practice, the words and the match');
    ok(env.auto().some(x => /^\(sorted into Nikhil's World: Waking ladder ×1; 1 possible rep to check \(NW Inbox log\)\)$/.test(x)), 'the line under the memo says there is one to check → ' + env.auto().filter(x => /sorted into/.test(x)));
  }

  console.log('\n[P4. One rep per practice within 60 minutes across all sources, unless he gives a count; never a second waking-ladder rep for a morning]');
  {
    const env = sortEnv();
    env.fsPut('practice_playbook', { version: 'x', practices: bigPlaybook(0) });
    // The app logged Exhale first at 8:40 and the waking ladder that morning (Nov 26, Alaska time).
    env.fsPut('practice_log_2026_11_26', { date: '2026-11-26', entries: [
      { id: 'app1', time: '08:40', at: '2026-11-26T17:40:00.000Z', practiceId: 'exhale-first', source: 'app' },
      { id: 'app2', time: '07:10', at: '2026-11-26T16:10:00.000Z', practiceId: 'waking-ladder', level: 4, source: 'app-waking' },
    ] });
    env.sortAnswer = repAnswer([
      { practice_id: 'exhale-first', count: 1, count_given: false, confidence: 0.9, step: '', note: '', quote: 'I did a cyclic sigh in the kitchen' },
      { practice_id: 'waking-ladder', count: 1, count_given: false, confidence: 0.9, step: '', note: '', quote: 'I got up with the waking ladder this morning' },
    ]);
    env.addAudio('20261126 090000-AB12.m4a', 'I did a cyclic sigh in the kitchen. I got up with the waking ladder this morning.', 30); // 9:00 AM
    env.twoRuns();
    ok(repsOf(env, '2026_11_26', 'exhale-first').length === 1, 'Exhale first at 9:00 AM, 20 minutes after the app\'s: not logged again');
    ok(repsOf(env, '2026_11_26', 'waking-ladder').length === 1, 'the waking ladder the app already logged this morning: not logged again');
    ok(env.logRows().some(r => /rep not logged: Exhale first \(cyclic sigh\) was logged within 60 minutes/.test(r[5])) && env.logRows().some(r => /rep not logged: Waking ladder is already logged for this morning/.test(r[5])), 'the log says why');
  }
  {
    const env = sortEnv();
    env.fsPut('practice_playbook', { version: 'x', practices: bigPlaybook(0) });
    env.fsPut('practice_log_2026_11_26', { date: '2026-11-26', entries: [{ id: 'app1', time: '08:40', at: '2026-11-26T17:40:00.000Z', practiceId: 'exhale-first', source: 'app' }] });
    env.sortAnswer = repAnswer([{ practice_id: 'exhale-first', count: 2, count_given: true, confidence: 0.9, step: '', note: '', quote: 'I did two more cyclic sighs in the kitchen' }]);
    env.addAudio('20261126 090000-AB12.m4a', 'I did two more cyclic sighs in the kitchen.', 30);
    env.twoRuns();
    ok(repsOf(env, '2026_11_26', 'exhale-first').length === 3, 'he gave a count ("two more"): both are logged');
  }
  {
    const env = sortEnv();
    env.fsPut('practice_playbook', { version: 'x', practices: bigPlaybook(0) });
    env.fsPut('practice_log_2026_11_26', { date: '2026-11-26', entries: [{ id: 'app1', time: '07:30', at: '2026-11-26T16:30:00.000Z', practiceId: 'exhale-first', source: 'app' }] });
    env.sortAnswer = repAnswer([{ practice_id: 'exhale-first', count: 1, count_given: false, confidence: 0.9, step: '', note: '', quote: 'I did a cyclic sigh in the kitchen' }]);
    env.addAudio('20261126 090000-AB12.m4a', 'I did a cyclic sigh in the kitchen.', 30);
    env.twoRuns();
    ok(repsOf(env, '2026_11_26', 'exhale-first').length === 2, '90 minutes after the app\'s: logged');
  }
}

// ── Codex review of PR 47 (Dec 13, 2026): voice catch-up, the sort queue and the install. Each block was written to fail first. ──
const voiceJoysOf = (env) => ['practice_joy_2026_11', 'practice_joy_2026_12'].flatMap(k => (env.fsVal(k) || { entries: [] }).entries).filter(e => e.source === 'voice');
const listHas = (env, name, id) => env.run(`(function () { return nwiGetList_(${JSON.stringify(name)}).indexOf(${JSON.stringify(id)}) >= 0; })`);
const queueKeys = (env) => env.run('(function () { return Object.keys(typeof nwiSortQueueRead_ === "function" ? nwiSortQueueRead_() : nwiJson_("SORT_QUEUE", {})); })');
// What the code before Dec 12 left after a late part: no queue item, the part in SORT_DONE, VOICE_PARTS gone, the "not sorted" log row.
const oldLateLeft = (env, c) => {
  const q = JSON.parse(env.props.SORT_QUEUE || '{}'); delete q['20261129T203609Z_watch_01M8MGBD']; env.props.SORT_QUEUE = JSON.stringify(q);
  env.run(`(function () { var d = nwiGetList_('SORT_DONE'); d.push(${JSON.stringify(c.id)}); nwiSetList_('SORT_DONE', d); })`);
  env.props.VOICE_PARTS = '{}';
};
const logLate = (env, name) => env.run(`(function () { nwiLog_(${JSON.stringify(name)}, '', '', '', 'sort: not sorted: part 3 came after its recording was sorted'); })`);
const COOKIES = { what: 'baking cookies with Sophie', who: ['Sophie'], quote: 'then we baked cookies with Sophie in the evening' };
const NONE = { joys: [], predictions: [], outcomes: [], wrong: [], reps: [] };
function partCodex47() {
  console.log('\n[VR1. catchUpVoiceParts never marks a part handled until its transcript is stored and its items are saved; a part with no transcript is sent to be transcribed]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    env.addAudio(MONO(1), 'Joy, we were making the garlic bread and laughing.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    // Part 3 was never transcribed (its file sits where no scan looks, with no saved state); the log only names it.
    const c = env.addAudio(MONO(3), 'And then we baked cookies with Sophie in the evening.', 100, { parent: env.done.getId() });
    logLate(env, c.name);
    env.sortAnswer = Object.assign({}, NONE, { joys: [COOKIES] });
    env.run('catchUpVoiceParts');
    ok(!listHas(env, 'SORT_LATE_REDONE', c.id) && !listHas(env, 'SORT_DONE', c.id), 'right after the catch-up: part 3 is not marked handled (it has no transcript yet)');
    env.twoRuns(); env.advance(7 * 3600000); env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(env.auto().some(x => x.includes('And then we baked cookies with Sophie')), 'part 3 is sent to be transcribed and its words are written');
    ok(voiceJoysOf(env).some(e => e.what === COOKIES.what), 'its joy is filed');
    ok(listHas(env, 'SORT_LATE_REDONE', c.id) || listHas(env, 'SORT_DONE', c.id), 'only now is it marked handled');
    env.run('catchUpVoiceParts');
    ok(voiceJoysOf(env).length === 1, 'a second catch-up files nothing twice');
  }
  {
    // A sort that keeps failing is never marked done: it waits and is tried again, and its items are filed once it works.
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = Object.assign({}, NONE, { joys: [{ what: 'a good walk', who: [], quote: 'we had a good walk together' }] });
    let down = true; env.gemReply = () => (down ? { code: 500, body: { error: { message: 'internal' } } } : null);
    const a = env.addAudio('20261206 112000-AB12.m4a', 'Joy, we had a good walk together today.', 24);
    env.twoRuns(); env.run('runVoiceInbox'); env.run('runVoiceInbox'); env.run('runVoiceInbox');
    ok(!listHas(env, 'SORT_DONE', a.id) && queueKeys(env).includes(a.id), 'after 3 failed tries it is still waiting (not marked done) → queue ' + JSON.stringify(queueKeys(env)));
    down = false; env.advance(25 * 3600000); env.run('runVoiceInbox');
    ok(voiceJoysOf(env).length === 1 && listHas(env, 'SORT_DONE', a.id), 'once the model answers again, the joy is filed and only then is it done');
  }

  console.log('\n[VR2. The sort queue never drops a recording, however many wait]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = Object.assign({}, NONE, { joys: [{ what: 'garlic bread', who: [], quote: 'we were making the garlic bread and laughing' }] });
    env.addAudio(MONO(1), 'Joy, we were making the garlic bread and laughing.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns();
    env.advance(60000);
    env.run(`(function () { for (var i = 10; i < 70; i++) { var name = '202612011000' + i + 'Z_other_recording_number_' + i + '_p001.m4a'; nwiSortQueue_({ id: 'fileid-' + i + '-abcdefghijklmnopqrstuvwxyz', name: name, recorded: new Date() }, nwiPartOf_(name)); } })`);
    ok(!env.logRows().some(r => /queue full/.test(r[5])), 'no "queue full; not sorted" row');
    ok(queueKeys(env).length === 61 && queueKeys(env).includes('20261129T203609Z_watch_01M8MGBD'), 'all 61 recordings are still waiting (' + queueKeys(env).length + ')');
    env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(voiceJoysOf(env).length === 1, 'the oldest one, which the 8,000-character limit used to drop, is sorted');
  }

  console.log('\n[VR3. Catch-up finds a part by its Drive id: a file with the same name is never taken for it]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    // An old copy with the same name as part 3 (a re-upload that never went through), in a folder no scan reads.
    const stale = env.addFile({ name: MONO(3), mime: 'audio/x-m4a', size: 4000, parent: env.problem.getId(), updated: new Date('2026-11-15T10:00:00Z') });
    env.addAudio(MONO(1), 'Joy, we were making the garlic bread and laughing.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    const c = env.addAudio(MONO(3), 'And then we baked cookies with Sophie in the evening.', 100);
    env.twoRuns();
    oldLateLeft(env, c); logLate(env, c.name);
    env.sortAnswer = Object.assign({}, NONE, { joys: [COOKIES] });
    env.run('catchUpVoiceParts');
    ok(queueKeys(env).length === 1 && !JSON.stringify(env.run('(function () { return typeof nwiSortQueueRead_ === "function" ? nwiSortQueueRead_() : nwiJson_("SORT_QUEUE", {}); })')).includes(stale.id), 'the same-named old copy is not queued');
    env.run('sortVoiceNow');
    ok(voiceJoysOf(env).some(e => e.what === COOKIES.what), 'part 3 (the file that was transcribed) is sorted and its joy filed');
  }

  console.log('\n[VR4. A late part: a quote that starts in the part before it and ends in it is kept]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'Then in the evening we baked cookies with Sophie', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    const SPAN = { what: 'baking cookies with Sophie and laughing', who: ['Sophie'], quote: 'we baked cookies with Sophie and she laughed so hard at the burnt ones' };
    env.sortAnswer = Object.assign({}, NONE, { joys: [SPAN] });
    env.addAudio(MONO(3), 'and she laughed so hard at the burnt ones.', 100);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(voiceJoysOf(env).some(e => e.what === SPAN.what), 'the joy whose words run across parts 2 and 3 is filed');
  }

  console.log('\n[VR5. The same story told with a slightly shorter quote is a duplicate]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const LONG = { what: 'baking cookies with Sophie', who: ['Sophie'], quote: 'then in the evening we baked cookies with Sophie' };
    const WR = { what: 'I left the oven on and the cookies burnt', did: '', who: [], part: '', quote: 'I left the oven on and the whole tray of cookies burnt' };
    env.sortAnswer = Object.assign({}, NONE, { joys: [LONG], wrong: [WR] });
    env.addAudio(MONO(1), 'Then in the evening we baked cookies with Sophie.', 300); env.addAudio(MONO(2), 'I left the oven on and the whole tray of cookies burnt.', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(voiceJoysOf(env).length === 1, 'sorted once: one joy');
    // Later the recording is sorted again from a new answer (SORT_DONE keeps 1,000 ids; a retried part brings it back), and the
    // model quotes the same story a little shorter.
    env.run(`(function () { nwiSetList_('SORT_DONE', nwiGetList_('SORT_DONE').filter(function (x) { return x.indexOf('20261129T203609Z_watch') < 0 && x.indexOf('fi') !== 0; })); })`);
    env.sortAnswer = Object.assign({}, NONE, { joys: [Object.assign({}, LONG, { quote: 'in the evening we baked cookies with Sophie' })], wrong: [Object.assign({}, WR, { quote: 'left the oven on and the whole tray of cookies burnt' })] });
    Object.values(env.drive.files).filter(f => /watch_01M8MGBD/.test(f.name)).forEach(f => env.run(`(function () { nwiSortQueue_({ id: ${JSON.stringify(f.id)}, name: ${JSON.stringify(f.name)}, recorded: new Date('2026-11-29T20:36:09Z') }, nwiPartOf_(${JSON.stringify(f.name)})); })`));
    env.run('sortVoiceNow');
    ok(voiceJoysOf(env).length === 1, 'no second joy for the shorter quote → ' + JSON.stringify(voiceJoysOf(env).map(e => e.voice.quote)));
    ok((env.fsVal('practice_wrong_2026_11') || { entries: [] }).entries.filter(e => e.source === 'voice').length === 1, 'no second Went wrong entry');
  }

  console.log('\n[VR6. A part found again by its name, with no saved state, is sent to be transcribed]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const f = env.addAudio('20261206 101500-ZZ99.m4a', 'Joy, a recovered memo about the frozen lake.', 30, { parent: env.done.getId() });
    env.run(`(function () { nwiLog_(${JSON.stringify(f.name)}, '', '', '', 'pending source unavailable: ${NO_ITEM}'); })`);
    env.run('catchUpVoiceParts');
    env.advance(61 * 60000); env.twoRuns();
    ok(env.auto().some(x => x.includes('a recovered memo about the frozen lake')), 'it is transcribed and written (no scan reaches its folder)');
  }

  console.log('\n[VR7. catchUpVoiceParts reads "NW Inbox log archive" too]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    env.addAudio(MONO(1), 'Joy, we were making the garlic bread and laughing.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    const c = env.addAudio(MONO(3), 'And then we baked cookies with Sophie in the evening.', 100);
    env.twoRuns();
    oldLateLeft(env, c);
    // Its "not sorted" row is older than 30 days: it was moved to the archive.
    const arch = env.ctx.SpreadsheetApp.create('NW Inbox log archive'); env.props.NW_LOG_ARCHIVE_ID = arch.getId();
    env.sheets[arch.getId()].rows.push(['time', 'file', 'minutes', 'input tokens', 'output tokens', 'status'], ['2026-11-01 10:00:00', c.name, '', '', '', 'sort: not sorted: part 3 came after its recording was sorted']);
    env.sortAnswer = Object.assign({}, NONE, { joys: [COOKIES] });
    env.run('catchUpVoiceParts');
    env.run('sortVoiceNow');
    ok(voiceJoysOf(env).some(e => e.what === COOKIES.what), 'the part named only in the archive is found and its joy filed');
    ok(env.log.logs.some(l => /log archive/.test(l)), 'the output says the archive was read → ' + env.log.logs.slice(-1));
  }

  console.log('\n[PR1. Installing by hand: pauseVoiceInbox stops every timed run while the files are pasted; resumeVoiceInbox starts them again]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z', props: { CONSOLIDATE_ENABLED: 'true', ENABLE_FIREFLIES: 'true' } });
    env.run(`(function () { ScriptApp.newTrigger('runVoiceInbox').timeBased().everyMinutes(15).create(); ScriptApp.newTrigger('runFireflies').timeBased().everyHours(2).create(); ScriptApp.newTrigger('runConsolidator').timeBased().everyHours(1).create(); })`);
    env.run('pauseVoiceInbox');
    const fns = () => env.log.triggers.map(t => t.getHandlerFunction()).sort();
    ok(!fns().includes('runVoiceInbox') && !fns().includes('runFireflies'), 'the voice and Fireflies timers are paused → ' + JSON.stringify(fns()));
    ok(env.props.CONSOLIDATE_ENABLED === 'false', 'the consolidator\'s hourly run is switched off too (CONSOLIDATE_ENABLED false)');
    const a = env.addAudio('20261206 112000-AB12.m4a', 'Joy, one memo.', 24);
    env.run('runVoiceInbox');
    ok(!env.props['NWI_CLOUD_' + a.id] && !env.auto().length, 'a timed voice run that still fires while paused does nothing');
    env.run('resumeVoiceInbox');
    ok(fns().includes('runVoiceInbox') && fns().includes('runFireflies') && env.props.CONSOLIDATE_ENABLED === 'true', 'resumeVoiceInbox puts every timer back as it was → ' + JSON.stringify(fns()));
    env.twoRuns();
    ok(env.auto().some(x => x.includes('Joy, one memo.')), 'and the next voice run works');
  }
  {
    // The pause in the project today (before these files) removes only the voice timer; he sets CONSOLIDATE_ENABLED to false by hand.
    // Changed on purpose Dec 13, 2026 (Codex's second review): with no value saved by a pause, resume leaves CONSOLIDATE_ENABLED as it
    // is and says so (until then it turned the consolidator on).
    const env = sortEnv({ now: '2026-12-06T21:00:00Z', props: { CONSOLIDATE_ENABLED: 'false' } });
    env.run('resumeVoiceInbox');
    ok(env.log.triggers.some(t => t.getHandlerFunction() === 'runVoiceInbox') && env.props.CONSOLIDATE_ENABLED === 'false', 'after the old pause, resumeVoiceInbox turns the voice timer back on and leaves CONSOLIDATE_ENABLED as it is');
    ok(env.log.logs.some(l => /left as it is \(false\); set it by hand/.test(l)), 'and says so → ' + env.log.logs.slice(-1));
  }
}

// ── Codex's exact scenarios (Dec 13, 2026), run first on the code Codex read (1dd08de): node scripts/inbox-test.js codexcv ──
function partCodexExact() {
  console.log('\n[CV1 (Codex, voice 1). catch-up with 50 late recordings: all 50 wait, none is marked handled, a second run queues nothing twice]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    const names = [];
    for (let i = 10; i < 60; i++) {
      const name = '202612010900' + i + 'Z_late_recording_number_' + i + '_p002.m4a';
      env.addFile({ name, mime: 'audio/x-m4a', size: 4000, parent: env.done.getId(), updated: new Date('2026-12-01T10:00:00Z') });
      env.run(`(function () { nwiLog_(${JSON.stringify(name)}, '', '', '', 'sort: not sorted: part 2 came after its recording was sorted'); })`);
      names.push(name);
    }
    env.run('catchUpVoiceParts');
    const keys = queueKeys(env), redone = env.run(`(function () { return nwiGetList_('SORT_LATE_REDONE').length; })`);
    ok(keys.length === 50, 'all 50 recordings are waiting (' + keys.length + ')');
    ok(redone === 0, 'none is marked handled yet (SORT_LATE_REDONE has ' + redone + ')');
    const second = env.run('catchUpVoiceParts');
    ok(queueKeys(env).length === 50 && /Already waiting: 50/.test(String(second)), 'a second catch-up queues nothing twice and drops nothing → ' + String(second).split('\n')[1]);
  }

  console.log('\n[CV2 (Codex, voice 2). a part in Drive with no transcript is never marked sorted; when it is transcribed later it is sorted]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    env.addAudio(MONO(1), 'Part one words here.', 300);
    const p2 = env.addAudio(MONO(2), 'Joy, we skated on the frozen lake at dawn.', 300, { parent: env.problem.getId() }); // in Drive, not transcribed
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    env.addAudio(MONO(3), 'Part three words here.', 100);
    env.twoRuns(); env.advance(7 * 3600000); env.run('runVoiceInbox'); env.run('sortVoiceNow');
    ok(!listHas(env, 'SORT_DONE', p2.id), 'six hours on, part 2 (no transcript) is not in SORT_DONE');
    env.drive.files[p2.id].parent = env.inbox.getId(); // it reaches the inbox and is transcribed
    env.sortAnswer = Object.assign({}, NONE, { joys: [{ what: 'skating on the frozen lake', who: [], quote: 'we skated on the frozen lake at dawn' }] });
    env.twoRuns(); env.advance(61 * 60000); env.twoRuns(); env.run('sortVoiceNow');
    ok(voiceJoysOf(env).some(e => e.what === 'skating on the frozen lake'), 'part 2 arrives later and its joy is filed');
  }

  console.log('\n[CV3 (Codex, voice 3). two Drive copies with the same Recly name: neither is guessed]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const a = env.addFile({ name: MONO(3), mime: 'audio/x-m4a', size: 4000, parent: env.done.getId(), updated: new Date('2026-11-29T21:00:00Z') });
    const b = env.addFile({ name: MONO(3), mime: 'audio/x-m4a', size: 4000, parent: env.problem.getId(), updated: new Date('2026-11-29T21:00:00Z') });
    logLate(env, MONO(3));
    env.run('catchUpVoiceParts');
    const q = JSON.stringify(env.run('(function () { return typeof nwiSortQueueRead_ === "function" ? nwiSortQueueRead_() : nwiJson_("SORT_QUEUE", {}); })'));
    ok(!q.includes(a.id) && !q.includes(b.id), 'neither copy is queued');
    ok(!listHas(env, 'SORT_LATE_REDONE', a.id) && !listHas(env, 'SORT_LATE_REDONE', b.id), 'neither is remembered as handled');
    ok(env.logRows().some(r => /^check: two files are named/.test(r[5])), 'a check row says two files have that name');
  }

  console.log('\n[CV4 (Codex, voice 4). a quote that starts in part 2 ("We baked cookies") and ends in late part 3 ("with Sophie in the evening") is filed]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'We baked cookies', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    env.sortAnswer = Object.assign({}, NONE, { joys: [{ what: 'baking cookies with Sophie', who: ['Sophie'], quote: 'We baked cookies with Sophie in the evening' }] });
    env.addAudio(MONO(3), 'with Sophie in the evening.', 100);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(voiceJoysOf(env).some(e => e.what === 'baking cookies with Sophie'), 'the joy is filed');
  }

  console.log('\n[CV5 (Codex, voice 5). the same story repeated in a late part with a slightly shorter quote is not filed twice]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = Object.assign({}, NONE, { joys: [{ what: 'baking cookies with Sophie', who: ['Sophie'], quote: 'then in the evening we baked cookies with Sophie' }] });
    env.addAudio(MONO(1), 'Then in the evening we baked cookies with Sophie.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(voiceJoysOf(env).length === 1, 'one joy');
    env.sortAnswer = Object.assign({}, NONE, { joys: [{ what: 'baking cookies with Sophie', who: ['Sophie'], quote: 'in the evening we baked cookies with Sophie' }] });
    env.addAudio(MONO(3), 'Like I said, in the evening we baked cookies with Sophie.', 100);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(voiceJoysOf(env).length === 1, 'still one joy → ' + JSON.stringify(voiceJoysOf(env).map(e => e.voice.quote)));
  }
}

// ── Codex's second review (of 2da7a3a), its exact voice scenarios. Each was run first on 2da7a3a and failed: node scripts/inbox-test.js codexr2 ──
// A Drive id as Drive makes them: 33 characters.
const driveId = (i) => ('1' + require('crypto').createHash('sha256').update('drive-file-' + i).digest('base64').replace(/[^A-Za-z0-9]/g, 'x')).slice(0, 33);
const bigProps = (env) => Object.keys(env.props).filter(k => Buffer.byteLength(String(env.props[k])) > 9000);
const paraOf = (env, id) => env.docs[AUTO_DOC].children.findIndex(c => typeof c.text === 'string' && c.text.endsWith('Source audio: https://drive.google.com/file/d/' + id + '/view'));
function partCodexR2() {
  console.log('\n[R2V1 (Codex 2, voice 1). catch-up with 110 recordings that have no transcript and 110 unreadable names: no Script Property overflows, nothing is lost]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    const names = [];
    for (let i = 0; i < 110; i++) {
      const name = '20261201T09' + String(1000 + i).slice(1) + '00Z_watch_0' + (1000 + i) + 'ABCDEFG_p002_mono.m4a';
      env.addFile({ id: driveId(i), name, mime: 'audio/x-m4a', size: 4000, parent: env.done.getId(), updated: new Date('2026-12-01T10:00:00Z') });
      env.run(`(function () { nwiLog_(${JSON.stringify(name)}, '', '', '', 'sort: not sorted: part 2 came after its recording was sorted'); })`);
      const gone = '20261202T08' + String(1000 + i).slice(1) + '00Z_walk_0' + (1000 + i) + 'HIJKLMN_p003_mono.m4a';
      env.run(`(function () { nwiLog_(${JSON.stringify(gone)}, '', '', '', 'pending source unavailable: ${NO_ITEM}'); })`);
      names.push(name);
    }
    let threw = '';
    try { env.run('catchUpVoiceParts'); } catch (e) { threw = e.message; }
    ok(!threw, 'catch-up does not stop → ' + (threw || 'no error'));
    ok(queueKeys(env).length === 110, 'all 110 recordings wait to be sorted (' + queueKeys(env).length + ')');
    const rec = env.run('(function () { return (typeof nwiBigJson_ === "function" ? nwiBigJson_("VOICE_RECOVER", []) : nwiJson_("VOICE_RECOVER", [])).length; })');
    const unr = env.run('(function () { return (typeof nwiBigJson_ === "function" ? nwiBigJson_("VOICE_UNREADABLE_NAMES", []) : nwiJson_("VOICE_UNREADABLE_NAMES", [])).length; })');
    ok(rec === 110, 'all 110 are on the list to be transcribed (' + rec + ')');
    ok(unr === 110, 'all 110 unreadable names are on the waiting list (' + unr + ')');
    ok(bigProps(env).length === 0, 'no Script Property is over 9 KB → ' + JSON.stringify(bigProps(env)));
  }
  {
    // VOICE_PARTS with 39 recordings of 6 parts each (realistic ids), then one more recording: it is remembered, and no value overflows.
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    const parts = {};
    for (let r = 0; r < 39; r++) {
      const ids = {}, durs = {}; for (let n = 1; n <= 6; n++) { ids[n] = driveId(r * 10 + n); durs[n] = 300; }
      parts['20261206T1' + String(100 + r).slice(1) + '000Z_watch_0' + (100 + r) + 'QRSTUVW'] = { id: ids[1], n1: true, orphan: false, tag: '', labels: null, at: Date.now(), total: 6, durs, ids };
    }
    env.props.VOICE_PARTS = JSON.stringify(parts); // already over 9 KB, as a long day of recordings could leave it
    env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    let threw = '';
    try { env.twoRuns(); } catch (e) { threw = e.message; }
    const vp = env.run('(function () { return Object.keys(typeof nwiBigJson_ === "function" ? nwiBigJson_("VOICE_PARTS", {}) : nwiJson_("VOICE_PARTS", {})); })');
    ok(!threw && vp.includes('20261129T203609Z_watch_01M8MGBD') && vp.length === 40, 'the new recording is remembered with the 39 others (' + vp.length + ') ' + threw);
    ok(env.auto().some(x => x.includes('Part two words here.')), 'its part 2 is written');
    ok(bigProps(env).length === 0, 'no Script Property is over 9 KB → ' + JSON.stringify(bigProps(env)));
  }

  console.log('\n[R2V2 (Codex 2, voice 2). a queue save stopped at any point never loses a recording (an overflow recording moving into the main queue)]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.run(`(function () { for (var i = 10; i < 80; i++) { var name = '202612011000' + i + 'Z_other_recording_number_' + i + '_p001.m4a'; nwiSortQueue_({ id: 'fileid-' + i + '-abcdefghijklmnopqrstuvwxyz', name: name, recorded: new Date() }, nwiPartOf_(name)); } })`);
    const all = queueKeys(env);
    const more = env.run('(function () { return Object.keys(JSON.parse(nwiGetText_("SORT_QUEUE_MORE") || "{}")).length; })');
    ok(all.length === 70 && more > 0, 'set up: 70 recordings, ' + more + ' of them in the overflow');
    const snap = Object.assign({}, env.props), restore = () => { Object.keys(env.props).forEach(k => delete env.props[k]); Object.assign(env.props, snap); };
    // Sorting takes out the 12 newest (all in the main queue): overflow recordings move into the main queue.
    const newest = env.run('(function () { var q = nwiSortQueueRead_(); return Object.keys(q).sort(function (a, b) { return q[b].last - q[a].last; }).slice(0, 12); })');
    const keep = all.filter(k => !newest.includes(k));
    const lost = [];
    for (let k = 1; k <= 30; k++) {
      restore();
      let n = 0; env.propFail = () => ++n === k; env.propDelFail = () => ++n === k;
      try { env.run(`(function () { var q = nwiSortQueueRead_(); ${JSON.stringify(newest)}.forEach(function (x) { delete q[x]; }); nwiSortSave_(q); })`); } catch (e) { /* stopped here */ }
      env.propFail = null; env.propDelFail = null;
      const now = queueKeys(env), miss = keep.filter(x => !now.includes(x));
      if (miss.length) lost.push('stop at write ' + k + ': ' + miss.length + ' lost');
    }
    ok(lost.length === 0, 'stopped at each of the first 30 writes: no recording lost → ' + JSON.stringify(lost.slice(0, 4)));
    restore();
  }

  console.log('\n[R2V3 (Codex 2, voice 3). a late part withheld because part 1 cannot be found stays waiting; once part 1 is back it is sorted]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    const a = env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    const i1 = paraOf(env, a.id), saved = env.docs[AUTO_DOC].children.splice(i1, 1); // part 1's transcript is missing (moved by hand)
    env.sortAnswer = Object.assign({}, NONE, { joys: [{ what: 'skating on the frozen lake', who: [], quote: 'we skated on the frozen lake at dawn' }] });
    const c = env.addAudio(MONO(3), 'Joy, we skated on the frozen lake at dawn.', 100);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox'); env.advance(7 * 3600000); env.run('runVoiceInbox'); env.run('sortVoiceNow'); // past the 6 hours a missing part is waited for
    ok(!listHas(env, 'SORT_LATE_REDONE', c.id) && !listHas(env, 'SORT_DONE', c.id), 'part 3 is not marked handled while part 1 is missing');
    ok(JSON.stringify(env.run('(function () { return nwiSortQueueRead_(); })')).includes(c.id), '...it still waits in the queue');
    env.docs[AUTO_DOC].children.splice(i1, 0, ...saved); // part 1 is back
    logLate(env, c.name); env.run('catchUpVoiceParts'); env.run('sortVoiceNow');
    ok(voiceJoysOf(env).some(e => e.what === 'skating on the frozen lake'), 'once part 1 is back, part 3 is sorted and its joy filed');
  }

  console.log('\n[R2V4 (Codex 2, voice 4). a part marked written whose transcript is missing is sent to be transcribed again]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = NONE;
    env.addAudio(MONO(1), 'Part one words here.', 300); env.addAudio(MONO(2), 'Part two words here.', 300);
    env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    const c = env.addAudio(MONO(3), 'Joy, we skated on the frozen lake at dawn.', 100);
    env.twoRuns();
    ok(env.run(`(function () { return nwiVoiceWritten_().indexOf(${JSON.stringify(c.id)}) >= 0; })`), 'set up: part 3 is marked written');
    env.docs[AUTO_DOC].children.splice(paraOf(env, c.id), 1); // ...but its transcript is gone
    oldLateLeft(env, c); logLate(env, c.name);
    env.sortAnswer = Object.assign({}, NONE, { joys: [{ what: 'skating on the frozen lake', who: [], quote: 'we skated on the frozen lake at dawn' }] });
    env.run('catchUpVoiceParts');
    env.twoRuns(); env.advance(7 * 3600000); env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
    ok(env.auto().some(x => x.includes('we skated on the frozen lake at dawn')), 'part 3 is transcribed again and its words written');
    ok(voiceJoysOf(env).some(e => e.what === 'skating on the frozen lake'), '...and its joy is filed');
  }

  console.log('\n[R2V5 (Codex 2, voice 5). two different joys that share most words are both kept; the same joy quoted shorter is not filed twice]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.sortAnswer = Object.assign({}, NONE, { joys: [{ what: 'lunch at the park with Sophie', who: ['Sophie'], quote: 'I enjoyed lunch at the park with Sophie' }, { what: 'lunch at the park with Rob', who: ['Rob'], quote: 'I enjoyed lunch at the park with Rob' }] });
    env.addAudio('20261206 112000-AB12.m4a', 'I enjoyed lunch at the park with Sophie. I enjoyed lunch at the park with Rob.', 24);
    env.twoRuns();
    ok(voiceJoysOf(env).length === 2, 'Sophie and Rob: two joys → ' + JSON.stringify(voiceJoysOf(env).map(e => e.voice.quote)));
  }
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const J = { what: 'lunch at the park with Sophie', who: ['Sophie'], quote: 'I enjoyed lunch at the park with Sophie' };
    env.sortAnswer = Object.assign({}, NONE, { joys: [J] });
    const f = env.addAudio('20261206 112000-AB12.m4a', 'I enjoyed lunch at the park with Sophie.', 24);
    env.twoRuns();
    ok(voiceJoysOf(env).length === 1, 'one joy');
    // Sorted again (a retry), and this time the model quotes only "lunch at the park".
    env.run(`(function () { nwiSetList_('SORT_DONE', []); })`);
    env.sortAnswer = Object.assign({}, NONE, { joys: [Object.assign({}, J, { quote: 'lunch at the park' })] });
    env.run(`(function () { nwiSortQueue_({ id: ${JSON.stringify(f.id)}, name: ${JSON.stringify(f.name)}, recorded: new Date('2026-12-06T11:20:00Z') }, null); })`);
    env.run('sortVoiceNow');
    ok(voiceJoysOf(env).length === 1, 'the shorter quote "lunch at the park" is the same joy → ' + JSON.stringify(voiceJoysOf(env).map(e => e.voice.quote)));
  }

  console.log('\n[R2V6 (Codex 2, install). resumeVoiceInbox puts back the consolidator setting saved by the pause]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z', props: { CONSOLIDATE_ENABLED: 'false' } });
    env.run('pauseVoiceInbox'); env.run('resumeVoiceInbox');
    ok(env.props.CONSOLIDATE_ENABLED === 'false', 'it was off before the pause: still off after resume → ' + env.props.CONSOLIDATE_ENABLED);
    ok(env.log.triggers.some(t => t.getHandlerFunction() === 'runVoiceInbox'), 'the voice timer is back');
  }
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    env.run('pauseVoiceInbox'); env.run('resumeVoiceInbox');
    ok(env.props.CONSOLIDATE_ENABLED === undefined, 'never set before the pause: not set after resume either → ' + env.props.CONSOLIDATE_ENABLED);
  }
}

// ── Codex's third review (of 7f6bbf2), PR A (voice): property sizes in UTF-8 bytes, and a late part whose earlier parts become findable.
// Each test was run first on 7f6bbf2 and failed there: node scripts/inbox-test.js codexr3 ──
const PROP_MAX = 9216;
const overProps = (env) => Object.keys(env.props).filter(k => Buffer.byteLength(String(env.props[k])) > PROP_MAX);
const HINDI = 'आज सुबह हमने साथ में नाश्ता बनाया और बहुत हँसे। '; // 3 bytes a letter in UTF-8
const EMOJI = '🙂🎉🍞'; // 4 bytes a character, 2 UTF-16 units each
function partCodexR3A() {
  console.log('\n[R3A1. every Script Property is sized in UTF-8 bytes (never characters): text in pieces, a saved plan, the sort queue]');
  {
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const texts = {
      hindi: HINDI.repeat(400),                               // about 12,000 letters, 36,000 bytes
      emoji: EMOJI.repeat(2500),                              // 7,500 emoji, 30,000 bytes
      mixed: ('a' + HINDI + EMOJI + 'é').repeat(500),
      edge:  'x'.repeat(7999) + '🙂' + 'y'.repeat(7998) + '🙂' + 'z'  // an emoji sits across the 8,000-byte line
    };
    Object.keys(texts).forEach((k) => {
      let threw = '';
      try { env.run(`(function () { nwiSetText_('R3_${k}', ${JSON.stringify(texts[k])}); })`); } catch (e) { threw = e.message; }
      const back = env.run(`(function () { return nwiGetText_('R3_${k}'); })`);
      ok(!threw && back === texts[k], k + ': saved and read back exactly: ' + texts[k].length + ' characters (' + Buffer.byteLength(texts[k]) + ' bytes) ' + threw);
    });
    ok(overProps(env).length === 0, 'no Script Property is over 9,216 bytes → ' + JSON.stringify(overProps(env).map(k => k + ':' + Buffer.byteLength(env.props[k]))));
    // A save stopped at any write leaves the old text or the new text, whole.
    try { env.run(`(function () { nwiSetText_('R3_stop', ${JSON.stringify(texts.hindi)}); })`); } catch (e) { /* the old code cannot save it; the loop below says so */ }
    const snap = Object.assign({}, env.props), restore = () => { Object.keys(env.props).forEach(k => delete env.props[k]); Object.assign(env.props, snap); };
    const bad = [];
    for (let k = 1; k <= 20; k++) {
      restore(); let n = 0; env.propFail = () => ++n === k; env.propDelFail = () => ++n === k;
      try { env.run(`(function () { nwiSetText_('R3_stop', ${JSON.stringify(texts.emoji)}); })`); } catch (e) { /* stopped here */ }
      env.propFail = null; env.propDelFail = null;
      const got = env.run(`(function () { return nwiGetText_('R3_stop'); })`);
      if (got !== texts.hindi && got !== texts.emoji) bad.push('stop at write ' + k);
    }
    ok(bad.length === 0, 'a text save stopped at each of the first 20 writes reads back whole (old or new) → ' + JSON.stringify(bad.slice(0, 3)));
    restore();
  }
  {
    // A saved plan with Hindi quotes, and JSON that is bigger than one property in bytes but not in characters.
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const plan = { joys: Array.from({ length: 60 }, (_, i) => ({ what: 'नाश्ता ' + i, who: [], quote: HINDI.repeat(3) + i })), predictions: [], outcomes: [], wrong: [], reps: [] };
    let t1 = ''; try { env.run(`(function () { nwiSortPlan_('rec-hindi', ${JSON.stringify(plan)}); })`); } catch (e) { t1 = e.message; }
    ok(!t1 && JSON.stringify(env.run(`(function () { return nwiSortPlan_('rec-hindi'); })`)) === JSON.stringify(plan), 'a saved plan of 60 Hindi quotes is saved and reads back exactly ' + t1);
    const big = {}; for (let i = 0; i < 70; i++) big['रिकॉर्डिंग_' + i + '_' + 'क'.repeat(30)] = { id: driveId(i), n1: true, at: 1, ids: { 1: driveId(i), 2: driveId(i + 500) } };
    let t2 = ''; try { env.run(`(function () { nwiSetBigJson_('R3_BIG', ${JSON.stringify(big)}); })`); } catch (e) { t2 = e.message; }
    ok(!t2 && JSON.stringify(env.run(`(function () { return nwiBigJson_('R3_BIG', null); })`)) === JSON.stringify(big), 'a JSON value with Hindi keys, bigger than one property in bytes, is saved and reads back exactly ' + t2);
    // A JSON save stopped at any write reads back whole, the old value or the new one (big to big, small to big, big to small).
    const mk = (tag, n) => { const o = {}; for (let i = 0; i < n; i++) o['रिकॉर्डिंग_' + tag + i] = { id: driveId(i), t: HINDI }; return o; };
    const states = { bigA: mk('a', 70), bigB: mk('b', 75), smallC: mk('c', 3) };
    const snapB = {};
    const pairs = [['bigA', 'bigB'], ['smallC', 'bigB'], ['bigA', 'smallC']], badJ = [];
    pairs.forEach(([from, to]) => {
      try { env.run(`(function () { nwiSetBigJson_('R3_STOP', ${JSON.stringify(states[from])}); })`); } catch (e) { badJ.push(from + ' not saved: ' + e.message); return; }
      const snap0 = Object.assign({}, env.props);
      for (let k = 1; k <= 12; k++) {
        Object.keys(env.props).forEach(x => delete env.props[x]); Object.assign(env.props, snap0);
        let n = 0; env.propFail = () => ++n === k; env.propDelFail = () => ++n === k;
        try { env.run(`(function () { nwiSetBigJson_('R3_STOP', ${JSON.stringify(states[to])}); })`); } catch (e) { /* stopped here */ }
        env.propFail = null; env.propDelFail = null;
        const got = JSON.stringify(env.run(`(function () { return nwiBigJson_('R3_STOP', null); })`));
        if (got !== JSON.stringify(states[from]) && got !== JSON.stringify(states[to])) badJ.push(from + ' to ' + to + ', stop at write ' + k);
      }
    });
    ok(badJ.length === 0, 'a JSON save stopped at each of the first 12 writes (big to big, small to big, big to small) reads back whole → ' + JSON.stringify(badJ.slice(0, 3)));
    const small = { n: 'ह'.repeat(2700) }; // 2,700 letters is 8,100 bytes: under 8,000 characters, over 8,000 bytes
    let t3 = ''; try { env.run(`(function () { nwiSetBigJson_('R3_SMALL', ${JSON.stringify(small)}); })`); } catch (e) { t3 = e.message; }
    ok(!t3 && JSON.stringify(env.run(`(function () { return nwiBigJson_('R3_SMALL', null); })`)) === JSON.stringify(small), 'a JSON value of 8,100 bytes (2,700 characters) is stored and read back ' + t3);
    ok(overProps(env).length === 0, 'no Script Property is over 9,216 bytes → ' + JSON.stringify(overProps(env).map(k => k + ':' + Buffer.byteLength(env.props[k]))));
  }
  {
    // The sort queue: 130 recordings named in Hindi, realistic Drive ids, and emoji; every recording reads back exactly, however it is split.
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    const items = {};
    for (let i = 0; i < 130; i++) {
      const base = '20261201T09' + String(1000 + i).slice(1) + '00Z_' + 'सुबह_की_बातचीत_'.repeat(6) + (i % 2 ? EMOJI : 'ab') + '_' + i; // about 100 Hindi letters (300 bytes) a name
      const ids = [driveId(i * 3), driveId(i * 3 + 1), driveId(i * 3 + 2)], nums = {}; ids.forEach((id, n) => { nums[id] = n + 1; });
      items[base] = { ids, nums, at: '2026-12-01T10:00:00.000Z', first: 1000 + i, last: 5000 + i, single: false };
    }
    let threw = '';
    try { env.run(`(function () { nwiSortSave_(${JSON.stringify(items)}); })`); } catch (e) { threw = e.message; }
    ok(!threw, 'the queue of 130 Hindi-named recordings is saved → ' + (threw || 'no error'));
    const back = env.run('(function () { return nwiSortQueueRead_(); })');
    ok(Object.keys(back).length === 130 && Object.keys(items).every(k => JSON.stringify(back[k]) === JSON.stringify(items[k])), 'all 130 recordings read back exactly (' + Object.keys(back).length + ')');
    ok(overProps(env).length === 0, 'no Script Property is over 9,216 bytes → ' + JSON.stringify(overProps(env).map(k => k + ':' + Buffer.byteLength(env.props[k]))));
    // One recording on its own bigger than the main queue's room (a long name and 200 parts) is kept whole in the overflow.
    const one = {}; const ids = Array.from({ length: 200 }, (_, i) => driveId(9000 + i)), nums = {}; ids.forEach((id, n) => { nums[id] = n + 1; });
    one['सुबह_' + 'ब'.repeat(120)] = { ids, nums, at: '2026-12-01T10:00:00.000Z', first: 1, last: 9999999, single: false };
    try { env.run(`(function () { var q = nwiSortQueueRead_(); var o = ${JSON.stringify(one)}; Object.keys(o).forEach(function (k) { q[k] = o[k]; }); nwiSortSave_(q); })`); } catch (e) { /* the check below says so */ }
    const back2 = env.run('(function () { return nwiSortQueueRead_(); })');
    ok(Object.keys(back2).length === 131 && Object.keys(one).every(k => JSON.stringify(back2[k]) === JSON.stringify(one[k])), 'a recording with 200 parts and a long Hindi name is kept whole (131 recordings)');
    ok(overProps(env).length === 0, '...and no property is over 9,216 bytes');
    // A save stopped at any of the first 40 writes loses no recording.
    const all = Object.keys(back2), snap = Object.assign({}, env.props), restore = () => { Object.keys(env.props).forEach(k => delete env.props[k]); Object.assign(env.props, snap); };
    const gone = all.slice(0, 15), keep = all.filter(k => !gone.includes(k)), lost = [];
    for (let k = 1; k <= 40; k++) {
      restore(); let n = 0; env.propFail = () => ++n === k; env.propDelFail = () => ++n === k;
      try { env.run(`(function () { var q = nwiSortQueueRead_(); ${JSON.stringify(gone)}.forEach(function (x) { delete q[x]; }); nwiSortSave_(q); })`); } catch (e) { /* stopped here */ }
      env.propFail = null; env.propDelFail = null;
      const nowQ = env.run('(function () { return nwiSortQueueRead_(); })'), miss = keep.filter(x => !nowQ[x] || JSON.stringify(nowQ[x]) !== JSON.stringify(back2[x]));
      if (miss.length) lost.push('stop at write ' + k + ': ' + miss.length + ' lost or changed');
    }
    ok(lost.length === 0, 'a queue save stopped at each of the first 40 writes: every recording still there, exactly → ' + JSON.stringify(lost.slice(0, 3)));
    restore();
  }
  {
    // 120 recordings in the real flow (names in Hindi and emoji), one part each: queued by nwiSortQueue_, nothing dropped.
    const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
    let threw = '';
    try { env.run(`(function () { for (var i = 0; i < 120; i++) { var name = '20261201T10' + String(1000 + i).slice(1) + '00Z_' + 'सुबह_की_बातचीत_'.repeat(6) + '🙂_' + i + '_p001.m4a'; nwiSortQueue_({ id: 'fileid-' + i + '-abcdefghijklmnopqrstuvwxyz', name: name, recorded: new Date() }, nwiPartOf_(name)); } })`); } catch (e) { threw = e.message; }
    ok(!threw, 'queueing 120 recordings with Hindi and emoji in their names does not stop → ' + (threw || 'no error'));
    ok(queueKeys(env).length === 120, 'all 120 recordings wait to be sorted (' + queueKeys(env).length + ')');
    ok(overProps(env).length === 0, 'no Script Property is over 9,216 bytes → ' + JSON.stringify(overProps(env).map(k => k + ':' + Buffer.byteLength(env.props[k]))));
  }

  console.log('\n[R3A2. a late part waits for a part 1 whose Drive id was unknown when it was queued; once part 1 can be found (its file name restored) the waiting item is repaired and sorted]');
  {
    const lakeJoy = { what: 'skating on the frozen lake', who: [], quote: 'we skated on the frozen lake at dawn' };
    const setup = () => {
      const env = sortEnv({ now: '2026-12-06T21:00:00Z' });
      env.sortAnswer = NONE;
      const a = env.addAudio(MONO(1), 'Joy, we made garlic bread together.', 300), b = env.addAudio(MONO(2), 'Part two words here.', 300);
      env.twoRuns(); env.advance(61 * 60000); env.run('runVoiceInbox');
      const c = env.addAudio(MONO(3), 'Joy, we skated on the frozen lake at dawn.', 100);
      env.twoRuns();
      oldLateLeft(env, c); logLate(env, c.name);                 // what the log and the queue looked like when the late part was found
      env.props.VOICE_PARTS = '{}';                              // the recording's record is long gone (it is kept 3 days)
      const names = [a.name, b.name];
      a.name = 'IMG_renamed_by_hand_1.m4a'; b.name = 'IMG_renamed_by_hand_2.m4a'; // parts 1 and 2 cannot be found by their names
      env.sortAnswer = Object.assign({}, NONE, { joys: [lakeJoy] });
      env.run('catchUpVoiceParts');
      env.advance(61 * 60000); env.run('runVoiceInbox'); env.run('sortVoiceNow');
      return { env, a, b, c, restore: () => { a.name = names[0]; b.name = names[1]; } };
    };
    const only = (env) => { const q = env.run('(function () { return nwiSortQueueRead_(); })'); return q[Object.keys(q)[0]]; };
    {
      const { env, c, restore } = setup(), it1 = only(env);
      ok(it1 && it1.ids.length === 1 && it1.ids[0] === c.id, 'set up: part 3 is queued alone (parts 1 and 2 cannot be found by name)');
      ok(!voiceJoysOf(env).some(e => e.what === lakeJoy.what) && !listHas(env, 'SORT_LATE_REDONE', c.id), 'set up: it waits; its joy is not filed and it is not marked handled');
      restore();
      env.run('catchUpVoiceParts');
      const it = only(env);
      ok(it && it.ids.length === 3 && it.nums[c.id] === 3, 'catch-up again: the waiting item now holds parts 1, 2 and 3 → ' + JSON.stringify(it && it.ids.length));
      ok(it && it.late && it.late.length === 1 && it.late[0] === c.id, '...and only part 3 is named late');
      env.advance(61 * 60000); env.run('runVoiceInbox'); env.run('sortVoiceNow');
      ok(voiceJoysOf(env).filter(e => e.what === lakeJoy.what).length === 1, 'part 3 is sorted and its joy filed, once');
      ok(!voiceJoysOf(env).some(e => /garlic/.test(e.what || '')), 'nothing is filed from parts 1 and 2 again');
      ok(listHas(env, 'SORT_LATE_REDONE', c.id), 'part 3 is marked handled only now');
      const written = JSON.stringify([env.logRows(), env.auto(), Object.keys(env.props).filter(k => !/^NWI_CLOUD_/.test(k)).map(k => env.props[k])]);
      ok(!/claude|codex/i.test(written), 'nothing the script wrote (log rows, transcript doc, Script Properties) mentions Claude or Codex');
    }
    {
      const { env, restore } = setup(); restore();
      // No second catch-up: the voice run itself looks again for the missing parts while the late part waits.
      env.advance(2 * 3600000); env.run('runVoiceInbox'); env.advance(61 * 60000); env.run('runVoiceInbox'); env.run('sortVoiceNow');
      ok(voiceJoysOf(env).some(e => e.what === lakeJoy.what), 'with no second catch-up, a later voice run finds part 1 and files the joy');
    }
    {
      // Safeguard kept: two files that carry the restored name and nothing tells apart are never guessed; nothing is filed.
      const { env, a, c, restore } = setup(); restore();
      const twin = env.addFile({ name: MONO(1), mime: 'audio/x-m4a', size: 4000, parent: env.done.getId(), updated: new Date('2026-11-15T10:00:00Z') });
      env.run(`(function () { var w = nwiGetList_('VOICE_WRITTEN'); w.push(${JSON.stringify(twin.id)}); nwiSetList_('VOICE_WRITTEN', w); })`);
      env.docs[AUTO_DOC].children.push({ text: 'Source audio: https://drive.google.com/file/d/' + twin.id + '/view', heading: 'NORMAL', attrs: {}, doc: env.docs[AUTO_DOC] });
      env.run('catchUpVoiceParts'); env.advance(2 * 3600000); env.run('runVoiceInbox'); env.advance(61 * 60000); env.run('runVoiceInbox'); env.run('sortVoiceNow');
      ok(only(env).ids.indexOf(a.id) < 0 && only(env).ids.indexOf(twin.id) < 0 && only(env).ids.indexOf(c.id) >= 0, 'two files with the part 1 name: neither is taken for part 1 (part 2, which is unique, is) → ' + JSON.stringify(only(env).nums));
      ok(!voiceJoysOf(env).some(e => e.what === lakeJoy.what), '...and nothing is filed from the late part');
    }
  }
}

const lake = { what: 'skating on the frozen lake', who: [], quote: 'we skated on the frozen lake at dawn' };
function safetyEnv() {
  const e = sortEnv({ now: '2026-12-06T21:00:00Z', props: { CONSOLIDATE_DRY_RUN: 'true' } });
  e.sortAnswer = { ...NONE, joys: [lake] };
  return e;
}
function partVoiceSafety1() {
  {
    const e = safetyEnv(), a = e.addAudio(MONO(1), 'Private, opening words.', 300);
    e.twoRuns();
    const c = e.addAudio(MONO(3), lake.quote, 60);
    e.twoRuns(); e.props.VOICE_PARTS = '{}';
    const key = e.ctx.nwiPartOf_(c.name).base;
    e.ctx.nwiSortSave_({ [key]: { ids: [c.id, a.id], nums: { [c.id]: 3, [a.id]: 1 }, late: [c.id], at: '2026-11-29T20:36:09Z' } });
    e.run('sortVoiceNow');
    ok(!sortCalls(e).length && !voiceJoysOf(e).length, '1. A previously queued orphan cannot hide a private first part by arriving first');
  }
  for (const tag of ['Work', 'Private', 'Joy']) {
    const e = safetyEnv(), c = e.addAudio(MONO(3), lake.quote, 60);
    e.twoRuns(); e.advance(7 * 3600000); e.twoRuns();
    ok(paraOf(e, c.id) >= 0 && !e.ctx.nwiBackfillScan_('2026-11-16').list.length, '1. Orphan alone stays out of backfill');
    if (tag !== 'Work') {
      mkDoc(e, 'nextDoc', 'Automatic Voice Memo Transcripts (2)', []);
      e.props.TRANSCRIPTS_DOC_IDS = AUTO_DOC + ',nextDoc'; e.props.TRANSCRIPTS_DOC_ID = 'nextDoc';
    }
    const a = e.addAudio(MONO(1), tag + ', opening words.', 300);
    e.twoRuns();
    const list = e.ctx.nwiBackfillScan_('2026-11-16').list;
    ok(tag === 'Joy' ? list.length === 1 && list[0].ids.join() === [a.id, c.id].join() : !list.length,
      '1. Backfill uses actual part 1 even across docs (' + tag + ')');
    e.props.SORT_QUEUE = '{}';
    e.run('backfillVoiceMemos'); e.run('sortVoiceNow');
    ok(e.bdTexts().some(x => x.includes(lake.quote)) === (tag === 'Joy') && voiceJoysOf(e).length === (tag === 'Joy' ? 1 : 0),
      '1. Only ordinary backfill copies and files part 3 (' + tag + ')');
  }
  {
    const e = safetyEnv(), a = e.addAudio(MONO(1), 'Private, first words.', 300);
    e.twoRuns();
    const c = e.addAudio(MONO(3), lake.quote, 60); e.twoRuns();
    oldLateLeft(e, c); logLate(e, c.name);
    const twin = e.addFile({ name: a.name, mime: 'audio/x-m4a', size: 4000, parent: e.done.getId() });
    e.docs[AUTO_DOC].children.push({ text: '(voice memo, 1:00 PM, automatic draft, speakers as heard)\nDifferent recording.\n' + SRCL(twin.id), heading: 'NORMAL', attrs: {}, doc: e.docs[AUTO_DOC] });
    e.props['NWI_CLOUD_' + twin.id] = JSON.stringify({ phase: 'held', name: twin.name });
    e.run('catchUpVoiceParts'); e.advance(7 * 3600000); e.run('sortVoiceNow');
    ok(e.ctx.nwiVoiceIdByName_(a.name).two && !voiceJoysOf(e).length && !listHas(e, 'SORT_LATE_REDONE', c.id),
      '2. A held worker cannot choose between two transcribed first parts');
  }
}

function partVoiceSafety2() {
  {
    const e = safetyEnv(), a = e.addAudio(MONO(1), lake.quote, 300);
    e.ctx.nwiStoreMemoBlock_ = () => {}; // service returned but the source block did not persist
    e.twoRuns();
    ok(!listHas(e, 'VOICE_WRITTEN', a.id) && a.parent !== e.done.getId() && !queueKeys(e).length &&
      !e.bdTexts().some(x => x.includes(lake.quote)), '3. A silent save failure cannot file anything or mark the audio written');
  }
  for (const downstream of [false, true]) {
    const e = safetyEnv(), a = e.addAudio(MONO(1), lake.quote, 300);
    const fn = downstream ? 'nwiToBrainDump_' : 'nwiStoreMemoBlock_', orig = e.ctx[fn];
    let tries = 0;
    e.ctx[fn] = () => { tries++; throw new Error('Document service unavailable'); };
    e.twoRuns();
    ok(tries >= 3 && a.parent !== e.done.getId() && !listHas(e, 'VOICE_WRITTEN', a.id) &&
      (paraOf(e, a.id) >= 0) === downstream && e.logRows().some(r => /check:/i.test(r[5]) && (downstream ? /saved/i : /not verified/i).test(r[5])) &&
      !e.logRows().some(r => /cloud draft saved/.test(r[5])), '3. Three failed ' + (downstream ? 'downstream writes keep the saved draft pending' : 'transcript saves leave audio pending'));
    e.ctx[fn] = orig; e.advance(2 * 3600000); e.twoRuns();
    ok(a.parent === e.done.getId() && listHas(e, 'VOICE_WRITTEN', a.id) && e.auto().filter(x => x.includes(SRCL(a.id))).length === 1 &&
      e.bdTexts().filter(x => x.includes(lake.quote)).length === 1, '3. Finishes exactly once when service returns');
  }
  for (const tag of ['Joy', 'Private', 'Work']) {
    const e = safetyEnv(); e.sortAnswer = NONE;
    e.addAudio(MONO(1), tag + ', opening words.', 300); e.twoRuns(); e.run('sortVoiceNow');
    e.advance(4 * 86400000);
    e.addAudio(MONO(1).replace('watch', 'train'), 'Other words.', 60); e.twoRuns();
    ok(!JSON.stringify(e.ctx.nwiBigJson_('VOICE_PARTS', {})).includes('watch'), '4. First recording expired');
    e.sortAnswer = { ...NONE, joys: [lake] };
    const c = e.addAudio(MONO(3), lake.quote, 60); e.twoRuns(); e.advance(7 * 3600000); e.twoRuns();
    e.run('catchUpVoiceParts'); e.run('sortVoiceNow');
    ok(paraOf(e,c.id) >= 0 && voiceJoysOf(e).length === (tag === 'Joy' ? 1 : 0) &&
      (tag !== 'Work' || !e.bdTexts().some(x => x.includes(lake.quote))), '4. After expiry, part 1 still governs ' + tag);
    if (tag === 'Joy') {
      // Model a pre-upgrade orphan whose event survives only in the log.
      const d = e.addAudio(MONO(4), 'we went to the small museum together', 60, { parent: e.done.getId() });
      e.docs[AUTO_DOC].children.push({ text: '(voice memo, 1:00 PM, part 4 of 4, automatic draft, speakers as heard)\nwe went to the small museum together\n' + SRCL(d.id), heading: 'NORMAL', attrs: {}, doc: e.docs[AUTO_DOC] });
      e.ctx.nwiLog_(d.name, '', '', '', 'sort: not sorted (part 1 missing)');
      e.sortAnswer = { ...NONE, joys: [{ ...lake, what: 'museum', quote: 'we went to the small museum together' }] };
      e.run('catchUpVoiceParts'); e.run('sortVoiceNow');
      ok(voiceJoysOf(e).some(j => j.what === 'museum'), '4. Catch-up includes historical missing-first-part rows');
    }
  }
  for (const n of [1, 3]) {
    const e = safetyEnv(); e.sortAnswer = NONE;
    const a = e.addAudio(MONO(1), 'Part one words here.', 300); e.twoRuns(); e.run('sortVoiceNow');
    e.sortAnswer = { ...NONE, joys: [lake] };
    const c = e.addAudio(MONO(3), lake.quote, 60); e.twoRuns();
    logLate(e, c.name);
    const id = n === 1 ? a.id : c.id;
    e.docs[AUTO_DOC].children.splice(paraOf(e, id), 1);
    e.run('catchUpVoiceParts'); e.run('sortVoiceNow');
    e.twoRuns(); e.advance(7 * 3600000); e.twoRuns(); e.run('sortVoiceNow');
    e.run('catchUpVoiceParts'); e.twoRuns(); e.run('sortVoiceNow');
    ok(e.auto().filter(x => x.includes(SRCL(id))).length === 1 && voiceJoysOf(e).length === 1 &&
      listHas(e, 'SORT_LATE_REDONE', c.id) && !queueKeys(e).length, '5. Missing queued transcript for part ' + n + ' is restored once');
  }
  {
    const e = safetyEnv(); e.sortAnswer = NONE;
    e.addAudio(MONO(1), 'First words.', 300); e.twoRuns(); e.run('sortVoiceNow');
    const c = e.addAudio(MONO(3), lake.quote, 60, { parent: e.done.getId() });
    logLate(e, c.name); e.sortAnswer = { ...NONE, joys: [lake] };
    e.run('catchUpVoiceParts'); e.twoRuns(); e.run('sortVoiceNow');
    ok(listHas(e, 'SORT_LATE_REDONE', c.id) && !queueKeys(e).length && voiceJoysOf(e).length === 1, '6. Recovery initially completed');
    e.ctx.nwiSetList_('VOICE_WRITTEN', Array.from({ length: 300 }, (_, i) => 'zz' + i));
    const before = e.logRows().length;
    e.run('runVoiceInbox');
    ok(!queueKeys(e).length && !e.logRows().slice(before).some(r => r[1] === c.name) &&
      e.ctx.nwiBigJson_('VOICE_RECOVER', []).some(w => w.id === c.id), '6. Old completed recovery stays in history without running again');
  }
}

function partVoiceSafety3() {
  {
    // Simulate an already filed mixed-language answer using the original ASCII hash.
    const e = safetyEnv(), v = e.ctx, quote = 'I went to दिल्ली today', when = new Date('2026-11-29T20:36:09Z');
    const old = kind => 'q:' + v.nwiSortHash_(kind + '|i went to today').slice(0, 16) + '#1';
    const pid = 'pause-contain-return', voice = { file: 'oldAudio', quote };
    const j = { id: v.nwiSortId_('joy_', 'K', 'joy', old('joy')), source: 'voice', voice, what: quote };
    e.fsPut('practice_joy_2026_11', { entries: [j] });
    const reps = [0, 1].map(i => ({ id: v.nwiSortId_('e_', 'K', 'rep:' + pid + ':' + old('rep:' + pid), i), practiceId: pid, voice, source: 'voice' }));
    e.fsPut('practice_log_2026_11_29', { entries: reps });
    v.nwiSortFile_({ ...NONE, joys: [{ what: quote, quote }], reps: [{ quote, practice_id: pid, count: 2, count_given: true }] },
      quote, when, { practices: [{ id: pid, name: 'Pause' }], waiting: [] }, 'K', voice.file);
    ok(voiceJoysOf(e).length === 1 && voiceJoysOf(e)[0].id === j.id && e.fsVal('practice_log_2026_11_29').entries.length === 2,
      '9. Legacy mixed-language joy and counted practice IDs never file twice');
    ok(v.nwiSortSeeds_()('joy', 'I went to today') === old('joy'), '9. English item hash stays unchanged');
    ok(!v.nwiSortQuoted_('हम सब घर गई', 'हम सब घर गईं'), '9. Combining marks at a word boundary matter');
  }
  const fits = e => Object.values(e.props).every(s => Buffer.byteLength(String(s)) <= 9216);
  const ids = Array.from({ length: 140 }, (_, i) => '1' + 'x'.repeat(118) + i);
  {
    const e = safetyEnv(), pending = ids.slice(0, 40).map(id => ({ id, root: ids[0] }));
    e.props.RECLY_QUEUE_V2_COUNT = '1'; e.props.RECLY_QUEUE_V2_0 = JSON.stringify(pending.slice(0, 2));
    eq(e.ctx.nwiReadReclyQueue_(), pending.slice(0, 2), '7. Old Recly queue is still readable');
    let err;
    try { e.ctx.nwiSaveReclyQueue_(pending); } catch (ex) { err = ex.message; }
    ok(!err && fits(e) && JSON.stringify(e.ctx.nwiReadReclyQueue_()) === JSON.stringify(pending), '7. Long Recly folder IDs round trip ' + (err || ''));
    const old = JSON.stringify(e.ctx.nwiReadReclyQueue_());
    let n = 0; e.propFail = () => ++n === 2;
    try { e.ctx.nwiSaveReclyQueue_(pending.concat(pending)); } catch (ex) { /* interrupted */ }
    e.propFail = null;
    ok(n === 2 && JSON.stringify(e.ctx.nwiReadReclyQueue_()) === old, '7. Interrupted Recly save leaves the previous queue');
  }
  {
    const e = safetyEnv(), old = Array.from({ length: 203 }, (_, i) => String(i).padStart(44, 'x')).concat(AUTO_DOC);
    old.unshift('z'.repeat(35)); e.props.TRANSCRIPTS_DOC_IDS = old.join(',');
    e.docs[AUTO_DOC].children[0].text = 'x'.repeat(900001);
    let err;
    try { e.ctx.nwiRolloverTranscripts_(); } catch (ex) { err = ex.message; }
    const expect = old.concat(e.props.TRANSCRIPTS_DOC_ID).join(',');
    ok(!err && fits(e) && e.ctx.nwiTranscriptIds_().join(',') === expect && e.ctx.nwiProp_('TRANSCRIPTS_DOC_IDS') === expect,
      '7. Rollover beyond one property preserves all transcript IDs for all readers ' + (err || ''));
  }
  for (const interrupted of [false, true]) {
    const e = safetyEnv(), prefix = '20261201T123000Z_हिंदी_सुबह_की_लंबी_सैर_गर्मियों_में🌞🥳_', marks = {};
    for (let i = 0; i < 41; i++) marks[prefix + i] = { why: 'part 2, section 3 of 7 could not be transcribed after 3 more tries', at: 1796594460095 };
    e.props.VOICE_PARTIAL = JSON.stringify(marks);
    const key = prefix + '42_लंबा_नाम_है', a = e.addAudio(key + '_p001.m4a', 'unused', 300);
    failSections(e, a.id, Infinity, 'text');
    e.propFail = k => interrupted && k.startsWith('VOICE_PARTIAL');
    e.twoRuns();
    for (const h of [1, 6, 24]) { e.advance(h * 3600000 + 60000); e.twoRuns(); }
    e.run('sortVoiceNow');
    ok(!sortCalls(e).length && !e.fsWrites.length && (!interrupted || !listHas(e, 'VOICE_WRITTEN', a.id)),
      '7. An incomplete recording stays blocked ' + (interrupted ? 'during a failed warning save' : 'with 42 Hindi/emoji warnings'));
    e.propFail = null; e.twoRuns(); e.run('sortVoiceNow');
    const saved = e.ctx.nwiBigJson_('VOICE_PARTIAL', {});
    ok(fits(e) && saved[key] && Object.keys(saved).length === 42 && !sortCalls(e).length && paraOf(e, a.id) >= 0,
      '7. All 42 warnings and partial text preserved, never sorted ' + (interrupted ? 'after retry' : 'on first save'));
  }
  {
    const e = safetyEnv(), key = '20261129T203609Z_Long';
    const blocks = ids.map((id, i) => {
      e.addFile({ id, name: key + '_p' + String(i + 1).padStart(3, '0') + '.m4a', mime: 'audio/x-m4a', size: 4000, parent: e.done.getId() });
      const h = i ? '(continued, part ' + (i + 1) + ' of 140)' : '(voice memo, 6:00 AM, part 1 of 140, automatic draft)';
      return { text: h + '\nPart number ' + (i + 1) + ' words here.\n' + SRCL(id), heading: 'NORMAL' };
    });
    e.docs[AUTO_DOC].children = [H1('Sun, Nov 29, 2026'), ...blocks].map(c => ({ ...c, attrs: {}, doc: e.docs[AUTO_DOC] }));
    e.propFail = k => k.startsWith('SORT_QUEUE_MORE');
    try { e.run('backfillVoiceMemos'); } catch (ex) { /* interrupted */ }
    ok(JSON.parse(e.props.BACKFILL_CURSOR).n === 0, '8. Backfill never passes an unsaved large queue item');
    e.propFail = null; e.run('backfillVoiceMemos');
    const it = e.ctx.nwiSortQueueRead_()[key];
    ok(fits(e) && it && it.ids.join() === ids.join() && JSON.parse(e.props.BACKFILL_CURSOR).done, '8. Backfill queues all 140 long Drive IDs in order');
  }
  {
    const e = safetyEnv(); e.sortAnswer = NONE;
    e.addAudio(MONO(1), 'Opening words for this recording.', 300); e.twoRuns(); e.run('sortVoiceNow');
    const quotes = ['हम सब बर्फ पर घूमने गए थे', 'कल हम दोस्तों के घर गए थे', 'I went to दिल्ली today', 'I went to पटना today'];
    quotes.forEach((quote, i) => {
      e.sortAnswer = { ...NONE, joys: [{ quote, what: quote, who: [] }] };
      const c = e.addAudio(MONO(3 + i), quote, 60); e.twoRuns(); e.run('sortVoiceNow');
      ok(voiceJoysOf(e).some(j => j.what === quote) && listHas(e, 'SORT_LATE_REDONE', c.id), '9. Late quote filed before marking handled — ' + quote);
    });
    e.run('catchUpVoiceParts'); e.run('sortVoiceNow');
    ok(voiceJoysOf(e).length === 4 && !e.ctx.nwiSortQuoted_(quotes[2], quotes[3]) &&
      !e.ctx.nwiSortQuoted_('हम कल घर गए', 'हम कल घर गईं'), '9. Distinct quotes keep their letters and combining marks, no repeat filing');
  }
}

// scripts/consolidate-test.js loads this file for the sandbox and the fakes below; the checks run only when it is started directly.
if (require.main === module) {
  if (process.argv[2] === 'voice3') { partVoiceSafety3(); console.log(passes + ' passed, ' + failures + ' failed'); process.exit(failures ? 1 : 0); }
  if (process.argv[2] === 'voice2') { partVoiceSafety2(); console.log(passes + ' passed, ' + failures + ' failed'); process.exit(failures ? 1 : 0); }
  if (process.argv[2] === 'voice1') { partVoiceSafety1(); console.log(passes + ' passed, ' + failures + ' failed'); process.exit(failures ? 1 : 0); }
  if (process.argv[2] === 'codex47') { partCodex47(); partCodexExact(); console.log(`\n${passes} passed, ${failures} failed`); process.exit(failures ? 1 : 0); }
  if (process.argv[2] === 'codexr3') { partCodexR3A(); console.log(`\n${passes} passed, ${failures} failed`); process.exit(failures ? 1 : 0); }
  if (process.argv[2] === 'codexr2') { partCodexR2(); console.log(`\n${passes} passed, ${failures} failed`); process.exit(failures ? 1 : 0); }
  if (process.argv[2] === 'codexcv') { partCodexExact(); console.log(`\n${passes} passed, ${failures} failed`); process.exit(failures ? 1 : 0); }
  partVoiceSafety1();
  partVoiceSafety2();
  partVoiceSafety3();
  partCodex47();
  partCodexExact();
  partCodexR2();
  partCodexR3A();
  partDec12Late();
  partDec12Unreadable();
  partDec12Partial();
  partDec12Log();
  partDec12Lines();
  partDec12Practice();
  partVoiceFixes();
  partReviewFixes40();
  part1();
  partSort();
  partRoll();
  partBackfill();
  part3();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
} else {
  module.exports = { bigPlaybook, makeEnv, cloudEnv, sortEnv, fmt, parseLocal, DOC, SHEET, DAY, FS_RE, GEM_RE, AUTO_DOC };
}
