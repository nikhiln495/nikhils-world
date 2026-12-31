// A pretend Google Drive for the tests of tools/inbox/Drive.gs: the Drive v3 calls it makes (files, changes, revisions, comments, shared drives,
// moves), the Docs v1 text of a Doc, the tabs of a Google Sheet, and zip files for Word, Excel and PowerPoint. Nothing here is real, and a call
// it does not know throws, so a new call in the script has to be added here first.
const zlib = require('zlib');
const DOC = 'application/vnd.google-apps.document', SHEET = 'application/vnd.google-apps.spreadsheet', SLIDES = 'application/vnd.google-apps.presentation', FOLDER = 'application/vnd.google-apps.folder';

// ── zip files ──
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const parts = [], dir = []; let at = 0;
  Object.keys(files).forEach(name => {
    const raw = Buffer.from(files[name]), data = zlib.deflateRawSync(raw), n = Buffer.from(name), h = Buffer.alloc(30), d = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc32(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 6); d.writeUInt16LE(8, 10); d.writeUInt32LE(crc32(raw), 16); d.writeUInt32LE(data.length, 20); d.writeUInt32LE(raw.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(at, 42);
    parts.push(h, n, data); dir.push(d, n); at += 30 + n.length + data.length;
  });
  const end = Buffer.alloc(22), dirBuf = Buffer.concat(dir);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dirBuf.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat(parts.concat([dirBuf, end]));
}
function unzip(buf) {
  const out = []; let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Invalid argument'); // what Utilities.unzip says about a file that is no zip
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    const how = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), n = buf.readUInt16LE(at + 28), x = buf.readUInt16LE(at + 30), c = buf.readUInt16LE(at + 32), pos = buf.readUInt32LE(at + 42);
    const name = buf.slice(at + 46, at + 46 + n).toString(), from = pos + 30 + buf.readUInt16LE(pos + 26) + buf.readUInt16LE(pos + 28), data = buf.slice(from, from + size);
    out.push({ name, data: how ? zlib.inflateRawSync(data) : data }); at += 46 + n + x + c;
  }
  return out;
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// A Word file: lines, or { table: [[…]] }, { del: 'taken out' }; comments: [{ by, text }].
const docx = (lines, comments = []) => zip({
  'word/document.xml': '<?xml version="1.0"?><w:document><w:body>' + lines.map(l => l.table ? '<w:tbl>' + l.table.map(r => '<w:tr>' + r.map(c => `<w:tc><w:p><w:r><w:t>${esc(c)}</w:t></w:r></w:p></w:tc>`).join('') + '</w:tr>').join('') + '</w:tbl>'
    : l.del ? `<w:p><w:r><w:t>${esc(l.keep || '')}</w:t></w:r><w:del w:author="x"><w:r><w:delText>${esc(l.del)}</w:delText></w:r></w:del></w:p>` : `<w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`).join('') + '</w:body></w:document>',
  ...(comments.length ? { 'word/comments.xml': '<w:comments>' + comments.map((c, i) => `<w:comment w:id="${i}" w:author="${esc(c.by)}" w:date="2026-11-29T10:00:00Z"><w:p><w:r><w:t>${esc(c.text)}</w:t></w:r></w:p></w:comment>`).join('') + '</w:comments>' } : {}),
});
// An Excel file: { 'Tab name': [[cells]] }. A number with { date: serial } gets a date style, { text } stands in the cell itself.
const xlsx = (tabs) => {
  const strings = [], names = Object.keys(tabs), at = (s) => { let i = strings.indexOf(s); if (i < 0) i = strings.push(s) - 1; return i; }, col = (i) => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));
  const sheets = names.map(n => '<worksheet><sheetData>' + tabs[n].map((r, y) => `<row r="${y + 1}">` + r.map((c, x) => {
    const ref = col(x) + (y + 1);
    if (c === '' || c === null) return '';
    if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`;
    if (typeof c === 'boolean') return `<c r="${ref}" t="b"><v>${c ? 1 : 0}</v></c>`;
    if (c.date !== undefined) return `<c r="${ref}" s="1"><v>${c.date}</v></c>`;
    if (c.text !== undefined) return `<c r="${ref}" t="inlineStr"><is><t>${esc(c.text)}</t></is></c>`;
    return `<c r="${ref}" t="s"><v>${at(c)}</v></c>`;
  }).join('') + '</row>').join('') + '</sheetData></worksheet>');
  const files = { 'xl/workbook.xml': '<workbook><workbookPr/><sheets>' + names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships>' + names.map((n, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + '</Relationships>',
    'xl/styles.xml': '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>' };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = s; });
  files['xl/sharedStrings.xml'] = '<sst>' + strings.map(s => `<si><t>${esc(s)}</t></si>`).join('') + '</sst>';
  return zip(files);
};
const pptx = (slides) => { // [{ lines, notes }]
  const files = {}, para = (l) => l.map(x => `<a:p><a:r><a:t>${esc(x)}</a:t></a:r></a:p>`).join('');
  slides.forEach((s, i) => {
    files[`ppt/slides/slide${i + 1}.xml`] = '<p:sld>' + para(s.lines) + '</p:sld>';
    if (s.notes) { files[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = `<Relationships><Relationship Id="r1" Target="../notesSlides/notesSlide${9 - i}.xml"/></Relationships>`; files[`ppt/notesSlides/notesSlide${9 - i}.xml`] = '<p:notes>' + para(s.notes.concat([String(i + 1)])) + '</p:notes>'; }
  });
  return zip(files);
};

// ── the pretend Drive ──
function installDrive(env, o = {}) {
  const G = env.gd = { files: {}, drives: o.drives || [], changes: [], calls: [], page: 200, busy: null, moves: [] };
  const now = () => env.ctx.Date.now(), iso = (t) => new Date(t).toISOString();
  G.files.ROOT = { id: 'ROOT', name: 'My Drive', mime: FOLDER, parents: [] };
  G.folder = (id, name, parent = 'ROOT', more = {}) => { G.files[id] = { id, name, mime: FOLDER, parents: parent ? [parent] : [], created: now(), modified: now(), ...more }; G.changes.push({ id, drive: more.driveId || '' }); return G.files[id]; };
  // A file lands (or a file with this id changes): { id, name, mime, parent, text | bytes | tabs (Doc) | sheet (Google Sheet), owner, driveId, created, modified }.
  G.put = (f) => {
    const was = G.files[f.id], x = G.files[f.id] = Object.assign({}, was, f);
    if (f.parent !== undefined || !was) x.parents = [f.parent === undefined ? 'ROOT' : f.parent].filter(Boolean);
    x.modified = f.modified !== undefined ? Date.parse(f.modified) || f.modified : now(); if (!was) x.created = f.created !== undefined ? Date.parse(f.created) || f.created : x.modified;
    if (was && (f.text !== undefined || f.tabs || f.bytes)) x.past = (was.past || []).concat([{ id: 'rev' + ((was.past || []).length + 1), at: was.modified, text: was.text, tabs: was.tabs, bytes: was.bytes, sheet: was.sheetWas }]);
    if (x.sheet) { env.gs[x.id] = { title: x.name, tabs: JSON.parse(JSON.stringify(x.sheet)), validations: [] }; }
    if (!env.drive.files[x.id]) env.addFile({ id: x.id, name: x.name, mime: x.mime, owner: x.owner || 'me@x.com', shared: x.shared }); // what DriveApp shows of it
    env.drive.files[x.id].updated = new Date(x.modified);
    G.changes.push({ id: x.id, drive: x.driveId || '' });
    return x;
  };
  G.remove = (id) => { G.files[id].trashed = true; G.changes.push({ id, drive: G.files[id].driveId || '' }); };
  G.rename = (id, more) => { Object.assign(G.files[id], more); G.changes.push({ id, drive: G.files[id].driveId || '' }); };
  const plain = (x) => (x.tabs ? (function walk(t) { return t.map(y => [(y.lines || []).map(l => (l.cut || l.table && l.table.map(r => r.join(' ')).join('\n') || (typeof l === 'string' ? l : (l.parts || []).map(p => p.text || p.date || p.person || p.link || '').join('')))).join('\n')].concat(walk(y.tabs || [])).join('\n')); })(x.tabs).join('\n') : String(x.text || ''));
  const bytes = (x) => (x.bytes ? x.bytes : Buffer.from(String(x.text || '')));
  const md5 = (x) => (/google-apps/.test(x.mime) ? undefined : require('crypto').createHash('md5').update(bytes(x)).digest('hex'));
  const shown = (x) => ({ id: x.id, name: x.name, mimeType: x.mime, createdTime: iso(x.created || 0), modifiedTime: iso(x.modified || 0), version: String((x.past || []).length + 1), description: x.desc, parents: x.driveId || x.parents && x.parents.length ? x.parents : undefined, driveId: x.driveId, trashed: !!x.trashed,
    size: /google-apps/.test(x.mime) ? undefined : String(x.size || bytes(x).length), md5Checksum: md5(x), ownedByMe: x.driveId ? undefined : (x.owner || 'me@x.com') === 'me@x.com', owners: x.driveId ? undefined : [{ emailAddress: x.owner || 'me@x.com' }], lastModifyingUser: { me: x.by === undefined }, webViewLink: 'https://drive.example/' + x.id });
  const seg = (l) => (typeof l === 'string' ? [{ textRun: { content: l + '\n' } }] : l.cut ? [{ textRun: { content: l.cut + '\n', textStyle: { strikethrough: true } } }] : l.parts.map(p => (p.date ? { dateElement: { dateElementProperties: { displayText: p.date } } } : p.person ? { person: { personProperties: { name: p.person } } } : p.link ? { richLink: { richLinkProperties: { title: p.link } } } : { textRun: { content: p.text } })).concat([{ textRun: { content: '\n' } }]));
  const docTab = (t) => ({ tabProperties: { title: t.title || '' }, documentTab: { body: { content: [{ sectionBreak: {} }].concat((t.lines || []).map(l => (l.table ? { table: { tableRows: l.table.map(r => ({ tableCells: r.map(c => ({ content: [{ paragraph: { elements: [{ textRun: { content: c + '\n' } }] } }] })) })) } } : { paragraph: { elements: seg(l) } }))) },
    ...(t.notes ? { footnotes: Object.fromEntries(t.notes.map((n, i) => ['fn' + i, { content: [{ paragraph: { elements: [{ textRun: { content: n } }] } }] }])) } : {}) }, ...(t.tabs ? { childTabs: t.tabs.map(docTab) } : {}) });
  G.route = (c) => {
    if (c.url.length > 2048) throw new Error('Limit Exceeded: URLFetch URL Length'); // Apps Script's own limit
    const D = /^https:\/\/www\.googleapis\.com\/drive\/v3\/([^?]+)(?:\?(.*))?$/.exec(c.url), docs = /^https:\/\/docs\.googleapis\.com\/v1\/documents\/([^?]+)\?/.exec(c.url), rev = /^https:\/\/docs\.example\/rev\/([^/]+)\/(\d+)\/(\w+)$/.exec(c.url);
    const meta = /^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/([^/:?]+)\?fields=sheets\.properties\(title,sheetType/.exec(c.url);
    if (meta && G.files[meta[1]]) return { code: 200, body: { sheets: Object.keys(env.gs[meta[1]].tabs).map(t => ({ properties: { title: t, sheetType: 'GRID', gridProperties: { rowCount: 1000 } } })) } };
    if (!D && !docs && !rev) return null;
    G.calls.push(c.method + ' ' + c.url.replace('https://www.googleapis.com/drive/v3/', ''));
    // What his own list shows: his Drive, what is shared with him, and single files out of a shared drive he isn't a member of. Of a drive he is in, only what he opened.
    const his = (d, id, all) => !d || (all && (!G.drives.some(x => x.id === d) || (G.files[id] || {}).opened));
    const wrong = G.busy && G.busy(c);
    if (wrong) return wrong;
    const none = { code: 404, body: { error: { message: 'File not found.' } } };
    if (rev) { const p = G.files[rev[1]].past[Number(rev[2])]; return rev[3] === 'txt' ? { code: 200, body: plain(p) } : { code: 200, bytes: xlsx(p.sheet) }; }
    if (docs) { const x = G.files[docs[1]]; return x && x.tabs ? { code: 200, body: { tabs: x.tabs.map(docTab) } } : none; }
    const q = new URLSearchParams(D[2] || ''), parts = D[1].split('/'), x = G.files[parts[1] === 'root' ? 'ROOT' : decodeURIComponent(parts[1] || '')];
    if (parts[0] === 'about') return { code: 200, body: { user: { displayName: 'Test' } } };
    if (parts[0] === 'drives') return { code: 200, body: { drives: G.drives } };
    if (D[1] === 'changes/startPageToken') return { code: 200, body: { startPageToken: String(G.changes.length) } };
    if (D[1] === 'changes') {
      const of = q.get('driveId') || '', from = Number(q.get('pageToken')), part = G.changes.slice(from, from + G.page), next = from + part.length;
      const body = { changes: part.filter(y => (of ? y.drive === of : his(y.drive, y.id, q.get('includeItemsFromAllDrives') === 'true'))).map(y => ({ changeType: 'file', fileId: y.id, removed: !G.files[y.id], file: G.files[y.id] && shown(G.files[y.id]) })) };
      if (next < G.changes.length) body.nextPageToken = String(next); else body.newStartPageToken = String(next);
      return { code: 200, body };
    }
    if (D[1] === 'files') {
      const s = q.get('q'), of = q.get('driveId') || '', all = Object.values(G.files).filter(y => !y.trashed && y.id !== 'ROOT' && (of ? y.driveId === of : his(y.driveId, y.id, q.get('includeItemsFromAllDrives') === 'true'))); let list;
      const at = /^'([^']+)' in parents and trashed = false and name (=|contains) '([^']+)'( and mimeType contains 'audio')?$/.exec(s); // one file beside another (Talks.gs)
      const rec = /^trashed = false and mimeType contains 'audio\/' and createdTime > '([^']+)'$/.exec(s); // every recording since then (Recorder.gs)
      const ai = /^'([\w-]+)' in parents and trashed = false and \(mimeType = 'application\/vnd\.google-apps\.document' or mimeType = 'application\/vnd\.google-apps\.folder' or mimeType = 'text\/plain' or mimeType = 'text\/markdown' or mimeType = 'application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document'\)$/.exec(s);
      if (rec) list = all.filter(y => /^audio\//.test(y.mime) && y.created > Date.parse(rec[1]));
      else if (ai) list = all.filter(y => (y.parents || [])[0] === ai[1] && ([FOLDER, DOC, 'text/plain', 'text/markdown', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(y.mime)));
      else if (at) list = all.filter(y => (y.parents || [])[0] === at[1] && (at[2] === '=' ? y.name === at[3] : y.name.includes(at[3])) && (!at[4] || /^audio/.test(y.mime)));
      else if (/'root' in parents/.test(s)) list = all.filter(y => (y.parents || [])[0] === 'ROOT' && y.mime === 'text/plain');
      // Drive's own search in the words of a file (inside: the words in a picture or a PDF), for one moment of change.
      else if (/fullText contains/.test(s)) { const a = Date.parse(/modifiedTime > '([^']+)'/.exec(s)[1]), b = Date.parse(/modifiedTime < '([^']+)'/.exec(s)[1]), words = [...s.matchAll(/fullText contains '([^']*)'/g)].map(m => m[1].replace(/"/g, '')); list = all.filter(y => y.modified > a && y.modified < b && words.some(w => new RegExp('(^|\\W)' + w + '(\\W|$)', 'i').test(y.name + '\n' + (y.inside || '')))); }
      else { const a = Date.parse(/modifiedTime > '([^']+)'/.exec(s)[1]), b = Date.parse(/modifiedTime < '([^']+)'/.exec(s)[1]); if (!/createdTime > '/.test(s) || !/trashed = false/.test(s)) throw new Error('unknown list: ' + s); list = all.filter(y => y.mime !== FOLDER && ((y.modified > a && y.modified < b) || y.created > a)).sort((m, n) => m.modified - n.modified);
        if (q.get('orderBy') === 'modifiedTime desc') list.reverse();
      }
      // Like Drive: a next page only for the very same question, else "Invalid Value"; G.forget makes every page asked for so far unknown.
      q.sort(); const asked = require('crypto').createHash('md5').update([...q].filter(([k]) => k !== 'pageToken' && k !== 'fields').join('&') + (G.forget || 0)).digest('hex').slice(0, 8), token = String(q.get('pageToken') || '0:' + asked).split(':');
      if (token[1] !== asked) return { code: 400, body: { error: { message: 'Invalid Value' } } };
      const from = Number(token[0]), body = { files: list.slice(from, from + G.page).map(shown) };
      if (from + G.page < list.length) body.nextPageToken = (from + G.page) + ':' + asked;
      return { code: 200, body };
    }
    if (parts[0] !== 'files' || !x || x.trashed) return none;
    if (c.method === 'patch') { G.moves.push({ id: x.id, add: q.get('addParents'), remove: q.get('removeParents'), body: c.payload }); x.parents = [q.get('addParents')]; G.changes.push({ id: x.id, drive: '' }); return { code: 200, body: { id: x.id } }; }
    if (c.method !== 'get') throw new Error('the fake Drive only knows reading and moving: ' + c.method + ' ' + c.url);
    if (parts.length === 2 && q.get('alt') === 'media') { const part = /bytes=(\d+)-(\d+)/.exec((c.headers || {}).Range || ''); return part ? { code: 206, bytes: bytes(x).subarray(Number(part[1]), Number(part[2]) + 1) } : { code: 200, bytes: bytes(x) }; }
    if (parts.length === 2) return { code: 200, body: shown(x) };
    if (parts[2] === 'export') return /spreadsheetml/.test(q.get('mimeType')) ? { code: 200, bytes: xlsx(env.gs[x.id].tabs) } : /presentationml/.test(q.get('mimeType')) ? { code: 200, bytes: x.bytes } : { code: 200, body: plain(x) };
    if (parts[2] === 'revisions' && parts[3]) { const p = (x.past || []).find(y => y.id === parts[3]); return p ? { code: 200, bytes: bytes(p) } : none; }
    if (parts[2] === 'revisions') return x.noPast ? { code: 403, body: { error: { message: 'The user does not have sufficient permissions for this file.' } } } : { code: 200, body: { revisions: (x.past || []).map((p, i) => ({ id: p.id, modifiedTime: iso(p.at), exportLinks: /google-apps/.test(x.mime) ? { 'text/plain': `https://docs.example/rev/${x.id}/${i}/txt`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': `https://docs.example/rev/${x.id}/${i}/xlsx` } : undefined })).concat([{ id: 'now', modifiedTime: iso(x.modified) }]) } };
    if (parts[2] === 'comments') { const from = Date.parse(q.get('startModifiedTime')); return { code: 200, body: { comments: (x.comments || []).filter(y => Math.max(Date.parse(y.at), ...(y.replies || []).map(r => Date.parse(r.at))) >= from).map(y => ({ id: y.id, createdTime: iso(Date.parse(y.at)), content: y.text, author: { me: !y.by, displayName: y.by || 'Test' }, quotedFileContent: y.on ? { value: esc(y.on) } : undefined, replies: (y.replies || []).map(r => ({ id: r.id, createdTime: iso(Date.parse(r.at)), content: r.text, author: { me: !r.by, displayName: r.by || 'Test' } })) })) } }; }
    throw new Error('unknown Drive call: ' + c.url);
  };
  const before = env.route;
  env.route = (c) => G.route(c) || before(c);
  // What the set-up writes into the private log sheet.
  G.setUp = (own = [], names = {}) => {
    const st = env.gs[env.logId()].tabs.State;
    st.push(['drive:own', '', '', own.length, own.join(',')], ['drive:names', '', '', 1, JSON.stringify(Object.assign({ union: ['rowers union'], work: ['lab bench'], recaps: 'foRecaps', moves: 'off' }, names))]);
  };
  return G;
}
module.exports = { installDrive, zip, unzip, docx, xlsx, pptx, DOC, SHEET, SLIDES, FOLDER };
