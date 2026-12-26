// Fake Google (Sheets, Docs, Drive) for the harness. The real Google, the real Ledger and the real Brain Dump are
// never called: openPage({ google: fake.handler }) answers these requests from memory and records every call.
//
//   const fake = makeGoogle({ sheet: { Ledger: [[...header], [...row]], Rules: [[...]] }, doc: { title, paras: [{ text, style }] } });
//   fake.calls            every request: { method, url, body }
//   fake.sheets[tab]      the cells (rows of values); a test may change them to simulate a moved row
//   fake.doc              { id, title, revision, paras: [{ text, style }] }
//   fake.apiDisabled      'sheets' | 'docs' → 403 "API has not been used" for that API
//   fake.docByTitle(t)    any doc by its title, including one the app created through Drive (files.create)
//   Docs batchUpdate: insertText, updateParagraphStyle, deleteContentRange inside one paragraph ('deleteText'), or whole paragraphs
//   ('deleteParagraph'; any other range that reaches a newline is recorded as 'FORBIDDEN' and not applied), updateTextStyle with a link ('link'). Headings get a
//   headingId (h.fake1, …) as the real API gives one.
//   A paras entry with `image: true` has an inline photo as the last character of its text (a placeholder: one index, not text); a delete that reaches it is 'FORBIDDEN' (reason 'image').
//   A paras entry with `table: true` is a table (a structural element, not a paragraph): it takes up `text.length + 1` indices, comes back
//   from a read as `{ table }` with no `paragraph`, and any deleteContentRange that overlaps it is recorded as 'FORBIDDEN' (reason 'table') and not applied.
const SHEET_ID = 'FAKE_SHEET_ID_0123456789abcdef';
const DOC_ID = 'FAKE_DOC_ID_0123456789';

const colIndex = (letters) => letters.split('').reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
const blankRow = (r) => !(r || []).some(v => v !== '' && v !== null && v !== undefined);
const asText = (v) => (v === true ? 'TRUE' : v === false ? 'FALSE' : v == null ? '' : String(v));

function makeGoogle({ sheet = {}, formulas = null, doc = null, driveFiles = null, extraDocs = [], sheetId = SHEET_ID, docId = DOC_ID } = {}) {
  const calls = [];
  const F = {
    calls, SHEET_ID: sheetId, DOC_ID: docId,
    sheets: JSON.parse(JSON.stringify(sheet)),
    formulas,                      // optional { Ledger: [[...]] } served for valueRenderOption=FORMULA
    apiDisabled: null,
    doc: doc ? { id: docId, title: doc.title, revision: 1, paras: JSON.parse(JSON.stringify(doc.paras || [])), namedRanges: JSON.parse(JSON.stringify(doc.namedRanges || {})) } : null,
    extra: new Map(extraDocs.map(e => [e.id, { id: e.id, title: e.title, revision: 1, paras: JSON.parse(JSON.stringify(e.paras)), namedRanges: JSON.parse(JSON.stringify(e.namedRanges || {})) }])),
    driveFiles: (driveFiles || (doc ? [{ id: docId, name: doc.title, modifiedTime: '2026-11-02T10:00:00Z', parents: ['FAKE_BRAIN_DUMP_FOLDER'] }] : [])).concat(extraDocs.map(e => ({ id: e.id, name: e.title, modifiedTime: e.modifiedTime || '2026-10-31T10:00:00Z' }))),
    staleOnce: 0,                  // the next N Docs reads are followed by another writer's change (revision moves)
    reads: { docs: 0 },
    writes: [],                    // { api, ... } every accepted write
  };

  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
  const err = (route, status, message, extra = {}) => json(route, status, { error: { code: status, message, ...extra } });

  // ── Sheets ──
  const rangeOf = (a1) => {
    const [tab, rest] = decodeURIComponent(a1).split('!');
    if (!rest) return { tab, whole: true };
    let m = rest.match(/^(\d+):(\d+)$/);
    if (m) return { tab, row1: +m[1], row2: +m[2], whole: false, rowsOnly: true };
    m = rest.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
    if (m) return { tab, col1: colIndex(m[1]), row1: +m[2], col2: m[3] ? colIndex(m[3]) : colIndex(m[1]), row2: m[4] ? +m[4] : +m[2], whole: false };
    m = rest.match(/^([A-Z]+)\d*:?$/);
    return { tab, whole: true, appendAt: true };
  };
  const view = (tab, render) => {
    const src = (render === 'FORMULA' && F.formulas && F.formulas[tab]) ? F.formulas[tab] : F.sheets[tab];
    if (!src) return null;
    return src.map(r => r.map(c => (render === 'FORMATTED_VALUE' || !render ? asText(c) : c)));
  };
  const trimmed = (rows) => rows.map(r => { const o = r.slice(); while (o.length && (o[o.length - 1] === '' || o[o.length - 1] == null)) o.pop(); return o; });

  async function sheets(route, url, req) {
    if (F.apiDisabled === 'sheets') return err(route, 403, 'Google Sheets API has not been used in project 55888993304 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/sheets.googleapis.com', { status: 'PERMISSION_DENIED', errors: [{ reason: 'accessNotConfigured' }] });
    const u = new URL(url);
    const m = u.pathname.match(/^\/v4\/spreadsheets\/([^/:]+)([:/].*)?$/);
    if (!m) return err(route, 404, 'Not found');
    if (m[1] !== F.SHEET_ID) return err(route, 404, 'Requested entity was not found.');
    const rest = m[2] || '';
    const render = u.searchParams.get('valueRenderOption') || 'FORMATTED_VALUE';
    if (req.method() === 'GET' && rest === '' && /sheets\.properties\(sheetId,title\)/.test(u.searchParams.get('fields') || ''))
      return json(route, 200, { sheets: Object.keys(F.sheets).map((title, i) => ({ properties: { sheetId: i + 1, title } })) });
    if (req.method() === 'GET' && rest === '/values:batchGet') {
      const ranges = u.searchParams.getAll('ranges');
      const valueRanges = ranges.map(r => { const t = rangeOf(r).tab; const v = view(t, render); return { range: r, values: v ? trimmed(v) : undefined }; });
      return json(route, 200, { spreadsheetId: m[1], valueRanges });
    }
    if (req.method() === 'GET' && rest.startsWith('/values/')) {
      const r = rangeOf(rest.slice('/values/'.length));
      const v = view(r.tab, render);
      if (!v) return err(route, 400, `Unable to parse range: ${r.tab}`);
      if (r.whole) return json(route, 200, { range: r.tab, values: trimmed(v) });
      if (r.rowsOnly) return json(route, 200, { range: `${r.tab}!${r.row1}:${r.row2}`, values: trimmed(v.slice(r.row1 - 1, r.row2)) });
      return json(route, 200, { range: r.tab, values: trimmed(v.slice(r.row1 - 1, r.row2).map(row => row.slice(r.col1, r.col2 + 1))) });
    }
    if (req.method() === 'POST' && rest === '/values:batchUpdate') {
      const body = req.postDataJSON();
      body.data.forEach(d => {
        const r = rangeOf(d.range);
        const t = F.sheets[r.tab];
        d.values.forEach((line, k) => line.forEach((val, j) => {
          const row = r.row1 - 1 + k, col = r.col1 + j;
          while (t.length <= row) t.push([]);
          while (t[row].length <= col) t[row].push('');
          if (val !== null) t[row][col] = val;
        }));
        F.writes.push({ api: 'sheets', kind: 'update', range: d.range, values: d.values, valueInputOption: body.valueInputOption });
      });
      return json(route, 200, { totalUpdatedCells: body.data.length });
    }
    if (req.method() === 'POST' && /^\/values\/[^:]+:append$/.test(rest)) {
      // Like Sheets: after the table that starts at the range, which ends at the first empty row; new rows are inserted there.
      const body = req.postDataJSON();
      const t = F.sheets[decodeURIComponent(rest.slice('/values/'.length)).split('!')[0]];
      let end = 0; while (end < t.length && !blankRow(t[end])) end++;
      body.values.forEach((line, k) => { t.splice(end + k, 0, line.map(v => (v === null ? '' : v))); F.writes.push({ api: 'sheets', kind: 'append', values: line }); });
      return json(route, 200, { updates: { updatedRows: body.values.length } });
    }
    if (req.method() === 'POST' && rest === ':batchUpdate') {
      const body = req.postDataJSON();
      for (const r of body.requests || []) {
        if (!r.appendCells) return err(route, 400, 'Unsupported by the fake: ' + Object.keys(r).join());
        const t = F.sheets[Object.keys(F.sheets)[r.appendCells.sheetId - 1]]; // after the last row that holds anything
        let last = t.length; while (last > 0 && blankRow(t[last - 1])) last--;
        (r.appendCells.rows || []).forEach((line, k) => {
          const values = (line.values || []).map(x => { const e = x.userEnteredValue; return !e ? null : 'boolValue' in e ? e.boolValue : 'numberValue' in e ? e.numberValue : e.stringValue; });
          while (t.length <= last + k) t.push([]);
          t[last + k] = values.map(v => (v === null ? '' : v));
          F.writes.push({ api: 'sheets', kind: 'append', row: last + k + 1, values });
        });
      }
      return json(route, 200, { replies: (body.requests || []).map(() => ({})) });
    }
    return err(route, 400, 'Unsupported by the fake: ' + rest);
  }

  // ── Docs ── (the main doc, extra docs, and docs made through Drive files.create all answer the same way)
  const content = (d = F.doc) => {
    let at = 1;
    const out = [{ startIndex: 0, endIndex: 1, sectionBreak: {} }];
    d.paras.forEach(p => {
      const end = at + p.text.length + 1;
      if (p.table) { out.push({ startIndex: at, endIndex: end, table: { rows: 1, columns: 1 } }); at = end; return; }
      // `image: true`: the paragraph's last character of `text` stands for an inline photo (one index, no text in any textRun).
      if (p.image) {
        const body = p.text.slice(0, -1);
        out.push({ startIndex: at, endIndex: end, paragraph: { elements: [{ startIndex: at, endIndex: at + body.length, textRun: { content: body } }, { startIndex: at + body.length, endIndex: at + body.length + 1, inlineObjectElement: { inlineObjectId: 'kix.fakeimg' } }, { startIndex: end - 1, endIndex: end, textRun: { content: '\n' } }], paragraphStyle: { namedStyleType: p.style || 'NORMAL_TEXT' } } });
        at = end; return;
      }
      // A heading gets a stable headingId, as the real Docs API gives one (for #heading= links).
      const style = p.style || 'NORMAL_TEXT';
      if (/^HEADING_/.test(style) && !p.headingId) p.headingId = 'h.fake' + (F.nextHeading = (F.nextHeading || 0) + 1);
      const ps = { namedStyleType: style, ...(/^HEADING_/.test(style) ? { headingId: p.headingId } : {}) };
      out.push({ startIndex: at, endIndex: end, paragraph: { elements: [{ startIndex: at, endIndex: end, textRun: { content: p.text + '\n', ...(p.link ? { textStyle: { link: p.link } } : {}) } }], paragraphStyle: ps } });
      at = end;
    });
    return out;
  };
  const styleAt = (paras, pos) => { let a = 0; for (const p of paras) { const e = a + p.text.length + 1; if (pos >= a && pos < e) return p.style || 'NORMAL_TEXT'; a = e; } return 'NORMAL_TEXT'; };
  // Named ranges follow existing text when another capture is inserted before it. Edits in the app explicitly renew their own
  // range in the same batch, but other captures' ranges still need the shifts Google Docs applies.
  function moveRanges(d, start, end, added) {
    const position = n => n <= start ? n : n >= end ? n - (end - start) : start;
    Object.values(d.namedRanges || {}).forEach(group => (group.namedRanges || []).forEach(n => (n.ranges || []).forEach(r => {
      if (end > start) { r.startIndex = position(r.startIndex); r.endIndex = position(r.endIndex); }
      if (added) { if (start <= r.startIndex) { r.startIndex += added; r.endIndex += added; } else if (start < r.endIndex) r.endIndex += added; }
    })));
  }
  function applyInsert(d, index, text) {
    moveRanges(d, index, index, text.length);
    const old = d.paras, oldFull = old.map(p => p.text + '\n').join(''), pos = index - 1;
    const inherit = styleAt(old, Math.min(pos, oldFull.length - 1));
    const next = oldFull.slice(0, pos) + text + oldFull.slice(pos);
    const styleOfOld = (p) => styleAt(old, p);
    const out = []; let a = 0;
    next.split('\n').slice(0, -1).forEach(line => {
      const endChar = a + line.length; // index of this paragraph's newline in `next`
      const inserted = endChar >= pos && endChar < pos + text.length;
      const mapped = endChar < pos ? endChar : endChar - text.length;
      out.push({ text: line, style: inserted ? inherit : styleOfOld(mapped) });
      a = endChar + 1;
    });
    d.paras = out;
  }
  function applyStyle(d, start, end, style) {
    let a = 1;
    d.paras.forEach(p => { const e = a + p.text.length + 1; if (a < end && e > start) p.style = style; a = e; });
  }
  // Text removed inside one paragraph (its newline kept). A range that reaches a paragraph's newline would remove or join
  // paragraphs: the app must never send one, so it is recorded as FORBIDDEN and not applied.
  function applyDelete(d, start, end) {
    let a = 1;
    for (const p of d.paras) {
      const e = a + p.text.length + 1;
      if (start >= a && end <= e - 1 && start < end) { p.text = p.text.slice(0, start - a) + p.text.slice(end - a); return true; }
      a = e;
    }
    return false;
  }
  // Whole paragraphs removed (Dec 12, 2026): a range that starts at a paragraph's first character and ends at the first character of
  // a later paragraph (so it takes their newlines with it), or, for the paragraphs at the very end of the doc, one that starts at the
  // newline before them and stops before the doc's final newline (the real API never lets the final newline go). Anything else that
  // reaches a newline is still FORBIDDEN.
  function applyDeleteParas(d, start, end) {
    let a = 1; const starts = [];
    d.paras.forEach(p => { starts.push(a); a += p.text.length + 1; });
    const docEnd = a;                       // index just past the final newline
    const i = starts.indexOf(start);
    if (i >= 0 && end > start) {
      const j = starts.indexOf(end);
      if (j > i) { d.paras.splice(i, j - i); return true; }
    }
    const k = starts.indexOf(start + 1);    // starts at the newline of the paragraph before
    if (k > 0 && end === docEnd - 1) { d.paras.splice(k, d.paras.length - k); return true; }
    return false;
  }
  // A link on text inside one paragraph (updateTextStyle with textStyle.link), kept on the paragraph for the tests.
  function applyLink(d, start, end, link) {
    let a = 1;
    for (const p of d.paras) { const e = a + p.text.length + 1; if (start >= a && end <= e) { if (link) p.link = link; else delete p.link; return true; } a = e; }
    return false;
  }
  async function docs(route, url, req) {
    if (F.apiDisabled === 'docs') return err(route, 403, 'Google Docs API has not been used in project 55888993304 before or it is disabled.', { status: 'PERMISSION_DENIED' });
    const u = new URL(url);
    const m = u.pathname.match(/^\/v1\/documents\/([^/:]+)(:batchUpdate)?$/);
    const main = m && F.doc && m[1] === F.DOC_ID;
    const d = !m ? null : main ? F.doc : F.extra.get(m[1]);
    if (!d) return err(route, 404, 'Requested entity was not found.');
    if (req.method() === 'GET') {
      F.reads.docs++;
      if (!main) F.reads.extra = (F.reads.extra || 0) + 1;
      const body = { documentId: d.id, title: d.title, revisionId: 'rev' + d.revision, namedRanges: d.namedRanges || {}, body: { content: content(d) } };
      if (main && F.staleOnce > 0) { F.staleOnce--; d.revision++; d.paras.push({ text: 'Added by another device meanwhile', style: 'NORMAL_TEXT' }); }
      return json(route, 200, body);
    }
    if (req.method() === 'POST' && m[2]) {
      const body = req.postDataJSON();
      const want = body.writeControl && body.writeControl.requiredRevisionId;
      if (want && want !== 'rev' + d.revision) return err(route, 400, 'Precondition check failed: the requiredRevisionId does not match the latest revision.', { status: 'FAILED_PRECONDITION' });
      body.requests.forEach(r => {
        if (r.insertText) { applyInsert(d, r.insertText.location.index, r.insertText.text); F.writes.push({ api: 'docs', doc: d.id, kind: 'insertText', index: r.insertText.location.index, text: r.insertText.text }); }
        if (r.updateParagraphStyle) { applyStyle(d, r.updateParagraphStyle.range.startIndex, r.updateParagraphStyle.range.endIndex, r.updateParagraphStyle.paragraphStyle.namedStyleType); F.writes.push({ api: 'docs', doc: d.id, kind: 'style', range: r.updateParagraphStyle.range, style: r.updateParagraphStyle.paragraphStyle.namedStyleType }); }
        if (r.deleteContentRange) {
          const rg = r.deleteContentRange.range;
          let a = 1; let why = '';
          d.paras.forEach(p => { const s0 = a, e0 = a + p.text.length + 1; a = e0; if (p.table && s0 < rg.endIndex && e0 > rg.startIndex) why = 'table'; if (p.image && e0 - 2 >= rg.startIndex && e0 - 2 < rg.endIndex) why = why || 'image'; });
          if (why) F.writes.push({ api: 'docs', doc: d.id, kind: 'FORBIDDEN', reason: why, r });
          else if (applyDelete(d, rg.startIndex, rg.endIndex)) { moveRanges(d, rg.startIndex, rg.endIndex, 0); F.writes.push({ api: 'docs', doc: d.id, kind: 'deleteText', range: rg }); }
          else if (applyDeleteParas(d, rg.startIndex, rg.endIndex)) { moveRanges(d, rg.startIndex, rg.endIndex, 0); F.writes.push({ api: 'docs', doc: d.id, kind: 'deleteParagraph', range: rg }); }
          else F.writes.push({ api: 'docs', doc: d.id, kind: 'FORBIDDEN', r });
        }
        if (r.updateTextStyle && r.updateTextStyle.textStyle && (r.updateTextStyle.textStyle.link || r.updateTextStyle.fields === 'link')) {
          const rg = r.updateTextStyle.range;
          const link = r.updateTextStyle.textStyle.link || null;
          applyLink(d, rg.startIndex, rg.endIndex, link);
          F.writes.push({ api: 'docs', doc: d.id, kind: 'link', range: rg, link });
        }
        if (r.replaceAllText) F.writes.push({ api: 'docs', doc: d.id, kind: 'FORBIDDEN', r });
        if (r.deleteNamedRange) {
          const names = r.deleteNamedRange.name ? [r.deleteNamedRange.name] : Object.keys(d.namedRanges || {});
          names.forEach(name => { const g = (d.namedRanges || {})[name]; if (!g) return; g.namedRanges = r.deleteNamedRange.name ? [] : g.namedRanges.filter(n => n.namedRangeId !== r.deleteNamedRange.namedRangeId); if (!g.namedRanges.length) delete d.namedRanges[name]; });
          F.writes.push({ api: 'docs', doc: d.id, kind: 'deleteNamedRange', ...r.deleteNamedRange });
        }
        if (r.createNamedRange) {
          const name = r.createNamedRange.name;
          d.namedRanges = d.namedRanges || {};
          const group = d.namedRanges[name] || (d.namedRanges[name] = { name, namedRanges: [] });
          group.namedRanges.push({ name, namedRangeId: 'nr.fake' + (F.nextRange = (F.nextRange || 0) + 1), ranges: [{ ...r.createNamedRange.range }] });
          F.writes.push({ api: 'docs', doc: d.id, kind: 'createNamedRange', name, range: r.createNamedRange.range });
        }
      });
      d.revision++;
      return json(route, 200, { documentId: d.id, writeControl: { requiredRevisionId: 'rev' + d.revision } });
    }
    return err(route, 400, 'Unsupported by the fake');
  }
  // A doc by its title (the main doc or any other), for tests.
  F.docByTitle = (title) => (F.doc && F.doc.title === title ? F.doc : [...F.extra.values()].find(x => x.title === title) || null);

  // ── Drive: files.list by name; files.create of a Google Doc (an empty doc, kept like the others) ──
  async function drive(route, url, req) {
    const u = new URL(url);
    if (u.pathname !== '/drive/v3/files') return err(route, 404, 'Not found');
    if (req && req.method() === 'POST') {
      const body = req.postDataJSON() || {};
      if (body.mimeType !== 'application/vnd.google-apps.document') return err(route, 400, 'Unsupported by the fake: only Google Docs are created');
      const id = 'FAKE_DOC_NEW_' + (F.extra.size + 1);
      F.extra.set(id, { id, title: body.name, revision: 1, paras: [], namedRanges: {} });
      F.driveFiles.push({ id, name: body.name, modifiedTime: '2026-11-15T10:00:00Z', parents: body.parents || [] });
      F.writes.push({ api: 'drive', kind: 'create', id, name: body.name, parents: body.parents || [] });
      return json(route, 200, { id, name: body.name, parents: body.parents || [] });
    }
    const q = u.searchParams.get('q') || '';
    const nm = q.match(/name='((?:[^'\\]|\\.)*)'/);
    const name = nm ? nm[1].replace(/\\'/g, "'") : null;
    const nc = q.match(/name contains '((?:[^'\\]|\\.)*)'/);
    const mine = /'me' in owners/.test(q);
    const files = F.driveFiles.filter(f => (!mine || f.ownedByMe !== false) && (nc ? f.name.includes(nc[1]) : (!name || f.name === name))).sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)));
    return json(route, 200, { files });
  }

  F.handler = async (route, url) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' } }); return true; }
    let body = null; try { body = req.postDataJSON(); } catch (_) {}
    calls.push({ method: req.method(), url, body, auth: req.headers()['authorization'] || '' });
    if (!/^Bearer \S+/.test(req.headers()['authorization'] || '')) { await err(route, 401, 'Request had invalid authentication credentials.'); return true; }
    if (url.startsWith('https://sheets.googleapis.com/')) await sheets(route, url, req);
    else if (url.startsWith('https://docs.googleapis.com/')) await docs(route, url, req);
    else if (url.startsWith('https://www.googleapis.com/drive/')) await drive(route, url, req);
    else return false;
    return true;
  };
  return F;
}

// A small Ledger for the tests. Columns are in a different order from any real sheet, on purpose: the app must
// find them by header name. Work rows (VINE, ASMP, STARR, RTI, Work) must never reach the app.
const LEDGER_HEAD = ['Done', 'Auto_Status', 'Bucket', 'Domain', 'Parent_Task', 'Step_Num', 'Step_Action', 'First_Physical_Step', 'Hands_On_Mins', 'Waiting_Time', 'Deadline', 'Priority_Labels', 'Completed_At', 'Trello_Board', 'Status_Flags', 'Comments', 'AI_Queue', 'Actual_Mins', 'Flow_Order'];
const SPARK = '1. 🎯 TODAY SPARK (Max 3)', WEEK = '2. 🔥 THIS WEEK (Hard Deadlines)', LATER = '5. LATER';
function ledgerRow(o) { return LEDGER_HEAD.map(h => (h in o ? o[h] : '')); }
const LEDGER_ROWS = [
  { Done: false, Auto_Status: 'Open', Bucket: SPARK, Domain: 'Home', Parent_Task: 'File the tax form', Step_Num: 1, Step_Action: 'Put the tax folder on the desk', Hands_On_Mins: 2, Flow_Order: 2, Comments: '[Nov 1 09:00] started (from Nikhil\'s World)' },
  { Done: false, Auto_Status: 'Open', Bucket: SPARK, Domain: 'Home', Parent_Task: 'File the tax form', Step_Num: 2, Step_Action: 'Fill in page one', Hands_On_Mins: 20, Flow_Order: 3 },
  { Done: true, Auto_Status: 'Done', Bucket: SPARK, Domain: 'Home', Parent_Task: 'File the tax form', Step_Num: 0, Step_Action: 'Find the login', Completed_At: '2026-11-01T10:00:00.000Z' },
  { Done: false, Auto_Status: 'Open', Bucket: WEEK, Domain: 'Body', Parent_Task: 'Book the dentist', Step_Num: 1, Step_Action: 'Open the dentist page on the phone', Hands_On_Mins: 3, Deadline: '2026-11-06', Flow_Order: 1 },
  { Done: false, Auto_Status: 'Open', Bucket: LATER, Domain: 'Home', Parent_Task: 'Renew passport', Step_Num: 1, Step_Action: 'Take the old passport out of the drawer', Deadline: '2026-11-12' },
  { Done: false, Auto_Status: 'Open', Bucket: LATER, Domain: 'Home', Parent_Task: 'Paint the shelf', Step_Num: 1, Step_Action: 'Buy paint', Deadline: '2027-02-01' },
  { Done: false, Auto_Status: 'Open', Bucket: SPARK, Domain: 'VINE study', Parent_Task: 'Call participant 14', Step_Num: 1, Step_Action: 'Phone Maria Lopez about the consent form' },
  { Done: false, Auto_Status: 'Open', Bucket: WEEK, Domain: 'Admin', Parent_Task: 'Send ASMP report', Step_Num: 1, Step_Action: 'Email the ASMP report', Trello_Board: 'ASMP' },
  { Done: false, Auto_Status: 'Open', Bucket: 'Work admin', Domain: 'Admin', Parent_Task: 'Prep STARR slides', Step_Num: 1, Step_Action: 'Open the STARR deck' },
  { Done: false, Auto_Status: 'Open', Bucket: WEEK, Domain: 'Home', Parent_Task: 'Homework help', Step_Num: 1, Step_Action: 'Do the Homework sheet', Flow_Order: 5 },
  { Done: false, Auto_Status: 'Open', Bucket: '4. 📚 UAF COURSEWORK', Domain: 'GEOS', Parent_Task: 'Real format task', Step_Num: 'Step 9 (80%->90%)', Step_Action: 'Nine', Deadline: '2026-11-05' },
  { Done: false, Auto_Status: 'Open', Bucket: '4. 📚 UAF COURSEWORK', Domain: 'GEOS', Parent_Task: 'Real format task', Step_Num: 'Step 10 (90%->100%)', Step_Action: 'Ten', Deadline: '2026-11-05' },
  { Done: true, Auto_Status: 'Done', Bucket: '7. 🎉 DONE LOG', Domain: 'Home', Parent_Task: 'Old finished task', Step_Num: 1, Step_Action: 'Did it', Completed_At: '2026-10-31T10:00:00.000Z' },
];
const ledgerValues = () => [LEDGER_HEAD, ...LEDGER_ROWS.map(ledgerRow)];
const RULES_ROWS = [['Rule', 'Text'], ['Step 1', 'The first physical step is Step 1.'], ['Spark', 'Today Spark holds at most 3 tasks.'], ['Waiting', 'Park a worry in Waiting_Time, not in the task list.']];

module.exports = { makeGoogle, SHEET_ID, DOC_ID, LEDGER_HEAD, ledgerRow, ledgerValues, RULES_ROWS, SPARK, WEEK, LATER, LEDGER_ROWS };
