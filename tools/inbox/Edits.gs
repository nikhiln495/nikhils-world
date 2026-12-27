// Edits.gs (Dec 25, 2026). His question: when he edits something in the app or in the Brain Dump that is from a time that was read already, is the edit
// picked up?
//
// An edit counts as said when he makes it, wherever he makes it.
//   New words: only the sentences he changed or added are new, with the time of the edit, so a line of weeks ago can still become a task when he adds
//     to it today. The rest of the entry is context (HIS WORDS, READ BEFORE), so nothing is made of it twice.
//   Changed words: what they became changes with them. A win, joy, challenge, Went wrong entry or prediction this script filed gets the new words; a
//     task it added gets the new name, step, first movement, minutes and date; a comment line it left on a task is written again. Only while it still
//     stands the way it was filed: what he changed there himself stays as he left it.
//   Words he took out: what they became stays, and the brief asks once whether it should go too ("take it off" or "keep it").
// Where: an entry in Nikhil's World (nwcAppEntries_ → nweBefore_); a note of the Dump box, whether or not its line in the Doc changed with it
// (nweNotes_); a line typed over, added or taken out in the Brain Dump itself, this month's and last month's (nwcBdDoc_ → nweDoc_). A Ledger row he
// edits himself needs none of this: the Ledger is read as it stands on every run.
// State row "bd-edit:<doc id>": [rules mark, the Doc's last change, then w<line> (not read yet), s<line>@<time> (changed or added since, not read
// yet), g<row> (its words are gone and nothing more is asked)]. Script Properties: NWE_ASKS, NWE_ASKED, NWE_MISS (private, like the log).
var NWE_KINDS = /^(?:task|task_update|done|joy|win|challenge|went_wrong|prediction|rep|outcome|worry|event|reminder|rule)$/;
var NWE_ACTS = /^(?:task|task_update|done|event|reminder|follow_up|calendar_correction)$/; // from a changed line these are of the day he changed it
var NWE_ALIKE = 0.5;          // two versions of one thing share at least half their words
var NWE_NEAR = 0.75;          // so much alike that nothing is asked
var NWE_MANY = 8;             // more lines gone at once than this is tidying up: nothing is asked
var NWE_DAY_LINES = 12;       // more new lines than this under one older day were put there together (a pasted text): not something he just said
var NWE_WAIT_MS = 50 * 60000; // a line that is gone is looked at once more after this, so cutting and pasting it elsewhere asks nothing

// ── What he changed on an entry ──
// The edits of an entry, oldest first: [{ i, at, set: { field: what it was }, his }]. The app writes { at, field, from } or { at, from: { field: … } },
// and on a comment in the brief the old fields themselves. Edits this script made have "by".
function nweEdits_(e) {
  return (e && Array.isArray(e.edits) ? e.edits : []).map(function (x, i) {
    if (!x || typeof x !== 'object') return null;
    var set = {};
    if (x.field) set[x.field] = x.from;
    else if (x.from && typeof x.from === 'object' && !Array.isArray(x.from)) set = x.from;
    else Object.keys(x).forEach(function (k) { if (!/^(?:at|by|dev|device|undone|append|to|u)$/.test(k)) set[k] = x[k]; });
    return { i: i, at: nwaMs_(x.at), set: set, his: !x.by && !x.inboxFacet && !x.undone, undone: !!x.undone };
  }).filter(function (x) { return x && x.at; });
}
function nweEditedAt_(e, from) { return nweEdits_(e).reduce(function (n, x) { return x.his && x.at > from ? Math.max(n, x.at) : n; }, 0); }
// The entry as it stood before its edit number i.
function nweWas_(e, i) {
  var o = JSON.parse(JSON.stringify(e));
  nweEdits_(e).reverse().forEach(function (x) {
    if (x.i < i || x.undone) return;
    Object.keys(x.set).forEach(function (k) { if (x.set[k] === null || x.set[k] === undefined) delete o[k]; else o[k] = x.set[k]; });
  });
  o.edits = o.edits.slice(0, i); delete o.u;
  return o;
}
// The time this reader began: what was changed before is for the look back.
function nweFrom_() {
  if (NWC.edFrom === undefined) { var st = nwcStateRead_('app:all-from'); NWC.edFrom = st.exists ? nwaMs_(st.list[0]) : Infinity; }
  return NWC.edFrom;
}

// ── Two versions of a text ──
function nweSentences_(t) { return String(t || '').replace(/([.!?…]["”’')\]]*)([ \t]+)/g, '$1$2\u0001').replace(/([\n\r\v]+)/g, '$1\u0001').split('\u0001').filter(Boolean); }
// The words of a line without its time stamp and its done or addressed mark. Its tags count: "task: buy milk" is not "buy milk".
function nweBare_(t) {
  t = String(t || '').trim();
  var d = nwcDoneMark_(t);
  return nwiSortWords_((d ? d.head : t.replace(/\s*[-–—]?\s*ADDRESSED\s*$/, '')).trim().replace(NWC_END_STAMP, ''));
}
// A text in runs: { text, old }. Old is a sentence that stood there before, word for word. A done mark put on it is news (he finished it); one he took
// off is not (nweUnmarked_). marks: its lines with a done mark are read in the Doc (nwcBdDoc_), so they are not new here.
function nweSplit_(now, was, marks) {
  var have = {}, runs = [], put = function (text, old) { var last = runs[runs.length - 1]; if (last && last.old === old) last.text += text; else runs.push({ text: text, old: old }); };
  nweSentences_(was).forEach(function (s) { var k = nweBare_(s); if (k) (have[k] = have[k] || []).push(!!nwcDoneMark_(s.trim())); });
  nweSentences_(now).forEach(function (s) {
    var k = nweBare_(s), done = !!nwcDoneMark_(s.trim());
    if (!k) put(s, runs.length ? runs[runs.length - 1].old : true);
    else if (have[k] && have[k].length) { var i = Math.max(0, have[k].indexOf(done)), before = have[k].splice(i, 1)[0]; put(s, !done || before || !!marks); }
    else if (marks && done) put(s, true);
    else nweInside_(s, was).forEach(function (x) { put(x.text, x.old); });
  });
  return runs;
}
// He often types without full stops. In a run of more than 40 words only the part he changed is new, with ten words on either side.
function nweInside_(s, was) {
  var w = s.match(/\S+\s*/g) || [s], n = w.length;
  if (n <= 40) return [{ text: s, old: false }];
  var key = function (x) { return nwiSortWords_(x); }, now = w.map(key), best = { p: 0, q: 0 };
  nweSentences_(was).forEach(function (o) {
    var b = (o.match(/\S+/g) || []).map(key), max = Math.min(n, b.length), p = 0, q = 0;
    while (p < max && now[p] === b[p]) p++;
    while (q < max - p && now[n - 1 - q] === b[b.length - 1 - q]) q++;
    if (p + q > best.p + best.q) best = { p: p, q: q };
  });
  if (best.p + best.q < 12) return [{ text: s, old: false }];
  var a = Math.max(0, best.p - 10), z = Math.min(n, n - best.q + 10);
  return [{ text: w.slice(0, a).join(''), old: true }, { text: w.slice(a, z).join(''), old: false }, { text: w.slice(z).join(''), old: true }].filter(function (x) { return x.text; });
}
// How alike two versions of one saying are: like nwcSameWords_, and a word that differs in a letter or its ending ("string", "strings") counts as the same.
function nweAlike_(a, b) {
  var x = nwiSortWords_(a).split(' ').filter(Boolean), y = nwiSortWords_(b).split(' ').filter(Boolean), n = Math.max(x.length, y.length), left = y.slice(), hit = 0;
  x.forEach(function (w) { var i = left.indexOf(w); if (i < 0) left.some(function (o, j) { if (nweSpelled_(w, o)) i = j; return i >= 0; }); if (i >= 0) { left.splice(i, 1); hit++; } });
  return n ? hit / n : 1;
}
function nweSpelled_(a, b) { // two spellings of one word: a letter added, left out, changed or swapped, or another ending of up to two letters
  if (/\d/.test(a + b) || Math.min(a.length, b.length) < 3) return false;
  var s = a.length <= b.length ? a : b, l = s === a ? b : a, p = 0, q = 0;
  if (l.length - s.length > 2) return false;
  if (l.indexOf(s) === 0) return true;
  while (p < s.length && s[p] === l[p]) p++;
  while (q < s.length - p && s[s.length - 1 - q] === l[l.length - 1 - q]) q++;
  if (l.length - p - q <= 1) return l.length > 3;
  return l.length === s.length && l.length - p - q === 2 && s[p] === l[p + 1] && s[p + 1] === l[p];
}
function nweHas_(text, words) { var q = nwiSortWords_(words); return !!q && (' ' + nwiSortWords_(text) + ' ').indexOf(' ' + q + ' ') >= 0; }
// "I juggled." was a whole sentence, and now the sentence goes on after it.
function nweGoesOn_(text, q) {
  if (!/[.!?…]["”’')\]]*\s*$/.test(q)) return false;
  var A = nweWords_(text), Q = nweWords_(q);
  return A.some(function (_, i) { return Q.every(function (w, j) { return A[i + j] && A[i + j].w === w.w; }) && !!A[i + Q.length] && !A[i + Q.length].b; });
}
function nweWords_(t) { // [{ w, a, z, b (a sentence begins here) }]
  var re = /[\p{L}\p{M}\p{N}'’]+/gu, out = [], end = 0, m;
  while ((m = re.exec(t))) { out.push({ w: nwiSortWords_(m[0]) || m[0], a: m.index, z: m.index + m[0].length, b: !out.length || /[.!?…\n\r\v]/.test(t.slice(end, m.index)) }); end = m.index + m[0].length; }
  return out;
}
// Where words he said stand in a text that has changed: { text, score }. The best run of the text, word by word; words that differ at its edges belong
// to it as far as its sentence goes. score: the share of the words that are the same.
function nweFind_(words, text) {
  text = String(text || '');
  var Q = nweWords_(String(words || '')).slice(0, 400), A = nweWords_(text).slice(0, 4000), n = Q.length, m = A.length;
  if (!n || !m) return null;
  var row = function (k) { return { s: new Float64Array(m + 1), a: new Int32Array(m + 1), q: new Int32Array(m + 1), c: new Int32Array(m + 1), k: k }; }, up = row(0), best = { s: 0 };
  for (var j = 0; j <= m; j++) up.a[j] = j;
  for (var i = 1; i <= n; i++) {
    var r = row(i); r.q[0] = i;
    for (j = 1; j <= m; j++) {
      var hit = Q[i - 1].w === A[j - 1].w, d = up.s[j - 1] + (hit ? 2 : -1), u = up.s[j] - 0.6, l = r.s[j - 1] - 0.6, s = Math.max(0, d, u, l), src = s === 0 ? null : s === d ? [up, j - 1] : s === u ? [up, j] : [r, j - 1];
      r.s[j] = s;
      if (!src) { r.a[j] = j; r.q[j] = i; continue; }
      r.a[j] = src[0].a[src[1]]; r.q[j] = src[0].q[src[1]]; r.c[j] = src[0].c[src[1]] + (hit && s === d ? 1 : 0);
      if (s > best.s) best = { s: s, a: r.a[j], z: j, q: r.q[j], e: i, c: r.c[j] };
    }
    up = r;
  }
  if (!best.s) return null;
  var from = best.a, to = best.z - 1, lead = best.q, tail = n - best.e;
  while (lead-- > 0 && from > 0 && !A[from].b) from--;
  while (tail-- > 0 && to < m - 1 && !A[to + 1].b) to++;
  return { text: text.slice(A[from].a, A[to].z), score: best.c / Math.max(n, to - from + 1) };
}

// ── The log rows of an entry or a line ──
// The rows by what they were read from: "app:<entry>" or "bd:<line>".
function nweRows_(base) {
  if (!NWC.edRows) {
    NWC.edRows = {};
    NWC.logRows.forEach(function (r) { var m = /^((?:app|bd):[0-9a-f]+)(?=[:#])/.exec(String(r.Item_Id || '')); if (m) (NWC.edRows[m[1]] = NWC.edRows[m[1]] || []).push(r); });
  }
  return NWC.edRows[base] || [];
}
function nweQuote_(r) { return String(r.Quote || '').replace(/\s*\S*…$/, ''); } // the log keeps 300 characters of a quote
function nweKey_(r) { return nwcHash_(r.Item_Id + '|' + nwiSortWords_(nweQuote_(r)), 8); }
function nweRowMs_(r) { var t = String(r.Time || ''); try { return Utilities.parseDate(t, nwiTz_(t.slice(0, 10)), 'yyyy-MM-dd HH:mm:ss').getTime() || 0; } catch (e) { return 0; } }
function nweFiled_(r) { return /^(?:filed|corrected)$/.test(r.Status) && NWE_KINDS.test(r.Kind); }

// ── Entries in Nikhil's World ──
// The same block, read from the entry as it was.
function nweBlock_(b, e) {
  if (b.note) return nweNoteBlock_(b.key, e);
  var s = b.src, was = b.e, swap = function (l) { return l.map(function (x) { return x === was ? e : x; }); }, v = {};
  if (!s) return null;
  if (Array.isArray(s.v)) v = swap(s.v); else Object.keys(s.v).forEach(function (k) { v[k] = Array.isArray(s.v[k]) ? swap(s.v[k]) : s.v[k]; });
  return NWA_READ[s.at.name](s.at.key, s.at.period, v, s.ms).filter(function (x) { return x && x.id === b.id; })[0] || null;
}
function nweMine_(b) { return b.parts.filter(function (p) { return p.by === 'me' || p.by === 'did'; }); }
// Was a version of a block read? Words from before this reader began count as read.
function nweRead_(id, o, seen, from) {
  var his = nweMine_(nwaReady_(o));
  return his.length > 0 && his.every(function (p) { return p.changed <= from || nwcPieces_(p.text, 4000).every(function (t) { return seen[nwcHash_(id + '|' + t, 12)]; }); });
}
// Called before a changed block is read. b.edit: what it became ({ rows, text, was, news (the texts that are new), used, at, known, … }); each part of his
// gets .was, the words it had when it was last read, so nwaTexts_ gives only the rest as new. Returns 'done' (this edit was handled), 'doc' (a
// note whose change is read in the Doc) or 'go'.
function nweBefore_(b, seen, from) {
  var mark = nwcHash_(b.id + '|e|' + b.editAt, 12), old = null, st = null;
  if (seen[mark]) return 'done';
  b.edit = { mark: mark, rows: nweRows_(b.id).slice(), text: nwaHisText_(b), was: '', news: [], used: {}, at: b.editAt, known: false, when: b.when, what: b.note || /^notes:/.test(b.key) ? 'note' : 'entry', entryId: b.entryId };
  if (b.note) {
    st = nweNoteState_(b.key, b.e);
    if (!st.app) { b.edit.skip = !st.read; return 'doc'; }
    st.hashes.forEach(function (h) { b.edit.rows = b.edit.rows.concat(nweRows_('bd:' + h)); });
    old = st.base && nweNoteBlock_(b.key, st.base); b.inDoc = st.reaches;
  } else nweEdits_(b.e).filter(function (x) { return x.his; }).reverse().some(function (x) {
    var o = nweBlock_(b, nweWas_(b.e, x.i));
    if (o && nwaHisText_(o)) b.edit.was = nwaHisText_(o);
    return !!(o && nweRead_(b.id, o, seen, from) && (old = o));
  });
  if (!old) return 'go'; // never read: all of it is new
  b.edit.known = true; if (b.note) { b.edit.was = nwaHisText_(old); nwaReady_(old); }
  var by = {}, n = {};
  nweMine_(old).forEach(function (p) { var k = p.label; n[k] = (n[k] || 0) + 1; by[k + '#' + n[k]] = p.text; });
  n = {};
  nweMine_(b).forEach(function (p) { var k = p.label; n[k] = (n[k] || 0) + 1; if (p.was === undefined) p.was = by[k + '#' + n[k]] || ''; });
  if (b.note && nwaStr_(st.base.tag) !== nwaStr_(b.e.tag)) nweMine_(b).forEach(function (p) { p.was = ''; }); // another tag says something else about all of it
  return 'go';
}
// An entry this script or a voice memo made, whose words he changed in the app: what he changed is his, the rest is read where it came from.
function nweChanged_(e, field, label, at) {
  var first = nweEdits_(e).filter(function (x) { return x.his && field in x.set && x.at > nweFrom_(); })[0];
  if (!first || !nwaStr_(e[field])) return null;
  var p = nwaPart_('me', 'how he changed the words of it (' + label + ')', e[field], at);
  p.was = nwaStr_(first.set[field]);
  return p;
}
// What he deleted since, that had become something: one of these for each entry, with nothing left of its words.
var NWE_PARTS = ['', 'prediction', 'outcome', 'situation'];
function nweDeleted_(at, v, from) {
  var out = [], notes = at.name === 'dump:captures:<month>';
  (Array.isArray(v) ? [v] : Object.keys(v || {}).map(function (k) { return v[k]; }).filter(Array.isArray)).forEach(function (l) {
    l.forEach(function (e) {
      if (!e || typeof e !== 'object' || !e.deleted || !e.id) return;
      var gone = Math.max(nwaMs_(e.deletedAt), nweEdits_(e).reduce(function (n, x) { return 'deleted' in x.set ? Math.max(n, x.at) : n; }, 0)) || nwaMs_(e.u), rows = [];
      if (!(gone > from)) return;
      NWE_PARTS.forEach(function (p) { rows = rows.concat(nweRows_(nwcAppEntryId_(at.key, e, p))); });
      if (notes && e.status === 'sent') nweNoteHashes_(e).forEach(function (h) { rows = rows.concat(nweRows_('bd:' + h)); });
      if (rows.length) out.push({ mark: nwcHash_(at.key + '|' + e.id + '|d|' + gone, 12), rows: rows, text: '', was: '', news: [], used: {}, at: gone, known: true, when: new Date(nwaMs_(e.happenedAt) || nwaMs_(e.at) || gone), what: notes || /^notes:/.test(at.key) ? 'note' : 'entry', deleted: true, entryId: String(e.id) });
    });
  });
  return out;
}

// ── Notes of the Dump box ──
// A note's words are read in the Brain Dump, where it goes. One he changes later in the app is read from the app: its line in the Doc may be of a day that was
// read long ago, may still say the old words (the device has not sent the edit yet), or never changes (the note is inside a longer text there).
var NWE_ITEM = /^\s*(?:task|worry):\s*/i;
// The paragraphs the app writes for a note (nwDumpShape in index.html).
function nweShape_(c) {
  var lines = String(c.text || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean), tag = nwaStr_(c.tag), t = tag ? tag + ' ' : '', tags = tag.split(/\s+/), w = c.words;
  if (!lines.length) return [];
  var who = !w || w === 'mine' ? '' : w === 'ai' ? ', AI draft' : ', words: ' + String(w).replace(/[()\n]/g, ' ').trim(), sfx = "(from Nikhil's World, " + nwiFmt_(new Date(c.happenedAt || c.at), 'h:mm a') + who + ')';
  var stamped = function (b) {
    var d = nwcDoneMark_(b), at = d && !d.top ? d.head.length : /(?:^|\s)worry:/.test(b) ? b.search(/\s+-\s*ADDRESSED$/) : -1;
    return at > 0 ? b.slice(0, at) + ' ' + sfx + b.slice(at) : b + ' ' + sfx;
  };
  var split = tags.some(function (x) { return /^(?:task|worry|done|wins):$/.test(x); }), last = lines.length - 1, chars = lines.join('\n').length;
  if (split && c.taskSplit !== 'one') return lines.map(function (x, i) { return i === last ? stamped(t + x) : t + x; });
  if (!split && c.cascade && lines.some(function (x) { return NWE_ITEM.test(x); })) return lines.map(function (x, i) { var y = i === 0 && !NWE_ITEM.test(x) ? t + x : x; return i === last ? stamped(y) : y; });
  if (split || tags.indexOf('waking:') >= 0 || (lines.length <= NWI_BDS_PASTE_LINES && chars <= NWI_BDS_PASTE_CHARS)) return [stamped(t + lines.join('\u000b'))];
  return [t + 'paste: ' + lines.length + ' lines, ' + String(chars).replace(/\B(?=(\d{3})+$)/g, ',') + " characters, starts '" + (lines[0].length > 60 ? lines[0].slice(0, 60) + '…' : lines[0]) + "' " + sfx];
}
function nweNoteDays_(c, x) { return [x.day, c.sentAt, x.happenedAt || x.at, c.at].map(function (d) { return /^\d{4}-\d\d-\d\d$/.test(String(d || '')) ? d : nwaMs_(d) ? nwcDay_(new Date(nwaMs_(d))) : ''; }).filter(function (d, i, l) { return d && l.indexOf(d) === i; }); }
// The ids its paragraphs have in the Doc (nwcBdScan_: the day and the text; a line break inside a paragraph is "\r" there).
function nweIds_(days, raw) { return days.reduce(function (out, d) { return out.concat([nwcHash_(d + '|' + raw)], raw.indexOf('\u000b') >= 0 ? [nwcHash_(d + '|' + raw.replace(/\u000b/g, '\r'))] : []); }, []); }
function nweNoteLists_(c) { var e = c.docEdit || {}, d = c.delivery || {}; return [e.to, e.from, c.sentParas, d.paras, d.previousParas].filter(function (l) { return Array.isArray(l) && l.length; }); }
function nweNoteHashes_(c) {
  var out = [], days = nweNoteDays_(c, c);
  nweNoteLists_(c).concat([nweShape_(c)]).forEach(function (l) { l.forEach(function (raw) { nweIds_(days, String(raw)).forEach(function (h) { if (out.indexOf(h) < 0) out.push(h); }); }); });
  return out;
}
function nweNoteBlock_(key, c) {
  var eds = nweEdits_(c).filter(function (x) { return x.his; }), ms = eds.length ? eds[eds.length - 1].at : nwaMs_(c.at), at = { saved: ms, changed: ms }, his = !c.words || /^(mine|nikhil)$/i.test(String(c.words).trim());
  var b = nwaBlock_(key, c, '', nwaDayOf_(key.split(':').pop()) + '-01', { name: 'a line he wrote in the Dump box and changed later', parts: [nwaPart_('app', 'whose words', his ? '' : c.words),
    nwaPart_(his ? 'me' : 'ai', his ? 'the line' : 'the line, in the words of ' + c.words, [nwaStr_(c.tag), nwaStr_(c.text)].filter(Boolean).join(' '), at)] });
  b.note = true;
  return b;
}
// Every note he changed since this reader began, as a block (nwaCaptures_).
function nweNotes_(key, v) {
  var from = nweFrom_();
  return nwaLive_(v.entries).filter(function (c) { return c.id && nwaStr_(c.text) && c.status === 'sent' && nwaMs_(c.at) && !/(?:^|\s)confidential:/i.test(String(c.tag || '')) && nweEditedAt_(c, from); }).map(function (c) { return nweNoteBlock_(key, c); });
}
function nweDocSeen_(id) {
  NWC.edDocs = NWC.edDocs || {};
  if (!id) return {};
  if (NWC.bdSeen && NWC.bdSeen[id]) return NWC.bdSeen[id].map;
  if (!NWC.edDocs[id]) NWC.edDocs[id] = nwcSeen_(nwcBdHistory_(id)).map;
  return NWC.edDocs[id];
}
function nweAppSeen_(key) {
  NWC.edApps = NWC.edApps || {};
  if (!NWC.edApps[key]) NWC.edApps[key] = nwcStateRead_('app:doc:' + nwiFsId_(key)).hashes;
  return NWC.edApps[key];
}
// Which version of a changed note was read last, and where the change is read. { app: in the app (nweBefore_), both: its line in the Doc is read too, as
// the old words it mostly is, read: the changed line was read in the Doc already, reaches: the Doc has the new words, base: the version read last,
// paras: its paragraphs [{ bare, read }], now: those of the note as it stands, when that was read, hashes: every id its versions had, said: when he
// changed it }.
function nweNoteState_(key, c) {
  var all = NWC.edNotes = NWC.edNotes || {}, id = key + '|' + c.id;
  if (all[id]) return all[id];
  var o = all[id] = { app: false, both: false, read: false, reaches: false, base: null, paras: [], now: [], hashes: [], said: 0 }, from = nweFrom_();
  var eds = nweEdits_(c).filter(function (x) { return x.his && x.at > from; });
  if (!eds.length || c.deleted || c.status !== 'sent' || !nwaStr_(c.text)) return o;
  o.said = eds[eds.length - 1].at;
  var block = nwcAppEntryId_(key, c), inDoc = nweDocSeen_((c.sentDoc || {}).id), inApp = nweAppSeen_(key), lists = nweNoteLists_(c);
  var version = function (x) {
    var days = nweNoteDays_(c, x), shape = nweShape_(x), mark = function (l) { return !!nwcDoneMark_(String(l).trim()); };
    // Its paragraphs in every form they had in the Doc: another time stamp or place changes no words, a done mark does.
    var forms = [shape].concat(lists.filter(function (l) { return l.length === shape.length && l.every(function (p, i) { return nweBare_(p) === nweBare_(shape[i]); }); }));
    var paras = shape.map(function (raw, i) {
      var p = { bare: nweBare_(raw), read: false };
      forms.forEach(function (l) { nweIds_(days, String(l[i])).forEach(function (h) { if (o.hashes.indexOf(h) < 0) o.hashes.push(h); if (inDoc[h] && mark(l[i]) === mark(raw)) p.read = true; }); });
      return p;
    });
    var text = nwaHisText_(nwaReady_(nweNoteBlock_(key, x))), some = paras.some(function (p) { return p.read; }), all = paras.length > 0 && paras.every(function (p) { return p.read; }), app = !!text && nwcPieces_(text, 4000).every(function (t) { return inApp[nwcHash_(block + '|' + t, 12)]; });
    if (app) paras.forEach(function (p) { p.read = true; });
    return { e: x, paras: paras, some: some, all: all, app: app };
  };
  var now = version(c), olds = eds.slice().reverse().map(function (x) { return version(nweWas_(c, x.i)); }), last = olds.filter(function (x) { return x.app || x.some; })[0] || null;
  o.reaches = !c.docKeep && !/^(?:waiting|not-changed)$/.test((c.docEdit || {}).status || '');
  var use = function (x) { o.app = true; o.base = x.e; o.paras = x.paras; };
  if ((/(?:^|\s)work:/i.test(c.tag || '') || nwcWorkText_(c.text)) && o.reaches) { o.paras = last ? last.paras : []; return o; } // work is read in the Doc, never from the app's entries
  if (now.app) { use(last || olds[0]); o.now = now.paras; }
  else if (last && o.reaches && now.all && !nweUnmarked_(last.e.text, c.text).length) { o.read = true; o.now = now.paras; }
  else if (last) use(last);
  else if (!o.reaches || Date.now() - (nwaMs_(c.happenedAt) || nwaMs_(c.at)) > NWC_OLD_DAYS * 86400000) { use(olds[olds.length - 1]); o.both = o.reaches; }
  return o;
}
// The lines that lost their done mark.
function nweUnmarked_(was, now) {
  var open = {};
  String(now || '').split(/[\n\r\v]+/).forEach(function (l) { if (l.trim() && !nwcDoneMark_(l)) open[nweBare_(l)] = 1; });
  return String(was || '').split(/[\n\r\v]+/).filter(function (l) { return l.trim() && nwcDoneMark_(l) && open[nweBare_(l)]; });
}
function nweCapture_(id) {
  if (!NWC.edCaps) {
    NWC.edCaps = {};
    var first = nwcBdWhen_(nwiFmt_(new Date(), 'yyyy-MM') + '-01', '');
    [new Date(), new Date(first.getTime() - 2 * 86400000)].forEach(function (d) {
      var key = 'dump:captures:' + nwiFmt_(d, 'yyyy_MM'), v = nwcFsGet_(key);
      nwaArr_(v && v.entries).forEach(function (c) { if (c && c.id) NWC.edCaps[c.id] = { key: key, c: c }; });
    });
  }
  return NWC.edCaps[id] || null;
}
// True when an unread line of the Doc is a note whose change is read in the app. A line with a done mark is still read here (nwcBdDoc_ closes its task from it).
function nweTaken_(captureId, raw, h, seen) {
  var hit, o, t = String(raw).trim();
  try { hit = nweCapture_(captureId); o = hit && nweNoteState_(hit.key, hit.c); } catch (e) { NWC.notes.push('a note he changed was not compared with its line: ' + e.message); return false; }
  if (!o || nwcDoneMark_(t) || /\bADDRESSED\s*$/.test(t)) return false;
  var bare = nweBare_(t), of = function (l) { return l.filter(function (p) { return p.bare === bare; })[0]; }, same = of(o.now);
  if (same && same.read) { seen.add(h); return true; } // read already: the same words with another time, or in another place
  if (!o.app || o.both) return false;
  same = of(o.paras);
  if (same && same.read) seen.add(h);
  return !same || same.read;
}

// ── An item made from changed words: is it something that was there before? ──
function nweFamily_(kind) { return /^(?:joy|win|challenge)$/.test(kind) ? 'moment' : /^task(?:_update)?$/.test(kind) ? 'task' : /^(?:event|reminder)$/.test(kind) ? 'agenda' : ''; }
// Where the words of a row stand now: { text, score, fresh }. score 1: as they were (fresh: in a sentence he changed). Else the words they were changed into. null: gone.
function nweNow_(r, ed) {
  var c = ed.at_ = ed.at_ || {}, id = r.Item_Id, q = nweQuote_(r), hit = null;
  if (id in c) return c[id];
  if (!nwiSortWords_(q)) return c[id] = null;
  ed.news.forEach(function (t) { if (!hit && nweHas_(t, q)) hit = { text: nwcSourceSpan_(t, q) || q, score: 1, fresh: true }; });
  if (!hit && nweHas_(ed.text, q)) hit = { text: q, score: 1 };
  if (!hit) (nwiSortWords_(q).split(' ').length >= 12 && ed.text ? [ed.text] : ed.news).forEach(function (t) { var f = nweFind_(q, t); if (f && f.score >= NWE_ALIKE && (!hit || f.score > hit.score)) hit = f; });
  return c[id] = hit;
}
// Called with what the model made of a text. An item that is what a thing of his became is dealt with here (the thing gets the new words, or stays as he
// left it) and goes no further.
function nweClaims_(u, items) {
  return items.filter(function (it) {
    if (it.quotedOnly || !NWE_KINDS.test(it.kind) || !nwiSortWords_(it.quote)) return true;
    var v = u.view ? u.view(it) : u;
    if (!v.edit || v.notHis || !v.edit.rows.length || !nweHas_(v.edit.text, it.quote)) return true;
    try { if (nweItem_(v, it)) return false; } catch (e) { if (e.retry || e.cap) throw e; NWC.notes.push('a changed item goes on as a new one: ' + e.message); return true; }
    // An earlier row with this very id may have other words by now: then this is a new thing, with an id of its own.
    var there = NWC.ids[nwcItemId_(v, it)];
    if (there && there.row && nwiSortWords_(there.Quote) !== nwiSortWords_(nwcClip_(it.quote, 300))) it.again = nwcHash_(String(v.edit.at), 4);
    return true;
  });
}
function nweItem_(v, it) {
  var ed = v.edit, q = ' ' + nwiSortWords_(it.quote) + ' ', best = null;
  ed.rows.forEach(function (r) {
    var fam = r.Kind === it.kind ? 1 : nweFamily_(r.Kind) && nweFamily_(r.Kind) === nweFamily_(it.kind) ? 0.9 : 0;
    if (!fam || ed.used[r.Item_Id] || r.Status === 'stale') return;
    var at = nweNow_(r, ed);
    if (!at || (at.score === 1 && !at.fresh)) return; // gone, or still there in a sentence he did not touch: another thing
    var w = ' ' + nwiSortWords_(at.text) + ' ', s = w === q ? 3 : w.indexOf(q) >= 0 || q.indexOf(w) >= 0 ? 2 : nwcSameWords_(w.trim(), q.trim());
    if (s < (at.score === 1 ? 2 : NWE_ALIKE)) return;
    if (!best || s * fam > best.s) best = { r: r, at: at, w: w, s: s * fam };
  });
  if (!best) return false;
  var r = best.r, wider = q.length > best.w.length && q.indexOf(best.w) >= 0, own = r.Kind === it.kind, more = wider && nweGoesOn_(ed.text, nweQuote_(r));
  // The same words, or (in a line of the Doc, where every sentence of the line is read again) a longer piece of them: it is there already.
  if (best.at.score === 1 && !more && (!wider || !ed.known && !(it.kind === 'task' && it.deadline))) { if (own) ed.used[r.Item_Id] = 1; return own; }
  var words = best.w === q || wider ? it.quote : best.w.indexOf(q) >= 0 ? best.at.text : it.quote, res = nweChange_(r, v, it, words);
  if (!res) return false;
  ed.used[r.Item_Id] = 1; nweMissDrop_(r.Item_Id);
  if (res.skip) {
    var id = nwcItemId_(v, it);
    if (!NWC.ids[id]) nwcLogRow_(v, it, { status: 'ignored', went: res.skip, id: id, plan: { it: it, u: nwcUnitPlan_(v), where: null } });
    return true;
  }
  return own; // a win that became a joy: the words are changed, and the joy goes on as a label of its own
}
// What a row became gets the new words. null: nothing stands there that can change, so the item goes on as a new one. { skip }: it stays as he left it.
function nweChange_(r, v, it, words) {
  if (!nwcIsLive_()) return null;
  var alike = nweAlike_(nweQuote_(r), words), away = function (why) { return alike >= 0.8 ? { skip: why } : null; };
  if (/^(?:ignore|not mine|someone else|cancelled|wrong task)$/.test(r.Correct_To)) return away('you took this away before');
  if (!nweFiled_(r)) return null;
  var plan = nwcParsePlan_(r), w = plan && plan.where, out;
  if (!w || (r.Status === 'corrected' && !(plan.corr && plan.corr.filed))) return null;
  if (w.fs) {
    if (w.fs.added === false) { // a label on an entry of his own, which gets the words when it still had the old ones; an outcome gets a later note of its own
      if (!w.fs.facet) return null;
      out = nweSay_({ key: w.fs.key, id: w.fs.id, kind: 'joy' }, nweSaid_('win', it, words), words, (plan.it && plan.it.quote) || nweQuote_(r)); // his words, never a shorter version of them
      return nweLog_(r, plan, it, words, out === 'changed' ? "Nikhil's World has the new words" : '');
    }
    if (!/^(?:joy|win|challenge|went_wrong|prediction)$/.test(w.fs.kind)) return nweLog_(r, plan, it, words, '');
    out = nweSay_(w.fs, nweSaid_(w.fs.kind, it, words), words);
    if (out === 'gone') return away('you deleted this before');
    if (out === 'his') return { skip: 'you changed this in the app yourself, so it stays as you left it' };
    if (out === 'over') return { skip: 'that prediction has its outcome already' };
    return nweLog_(r, plan, it, words, out === 'same' ? '' : "Nikhil's World has the new words");
  }
  if (w.worry) { // the old words go, the new ones are filed as a worry of their own
    var gone = nwcDropWorry_(w.worry);
    if (/worry kept/.test(gone)) return { skip: 'you changed that worry yourself, so it stays as you left it' };
    nweLog_(r, plan, null, words, 'the old words were taken out and the new ones filed'); return null;
  }
  if (!w.ledger) return null; // a calendar entry or a rule: the new one is filed, and the brief asks about the old one
  if (w.ledger.done) return nweLog_(r, plan, it, words, '');
  out = w.ledger.added === true ? nweTask_(r, plan, v, it, words) : nweComment_(plan, v, it);
  if (out === 'done') return away('that task is done already');
  if (out === 'dropped') return away('you dropped that task before');
  return out === null ? null : nweLog_(r, plan, it, words, out);
}
// The row of the log follows: its quote is what stands there now, so the next edit is compared with that.
function nweLog_(r, plan, it, words, went) {
  if (it && plan.where && !plan.where.agenda) { plan.it = Object.assign({}, it, { kind: (plan.it && plan.it.kind) || it.kind, quote: words }); if (plan.u) plan.u.text = words; }
  var to = String(r.Went_To || '').replace(/; changed [A-Z][a-z]{2} \d[\s\S]*$/, '') + '; changed ' + nwiFmt_(new Date(), 'MMM d, h:mm a') + ' with his edit' + (went ? ': ' + went : ''), cell = nwcPlanCell_(r.Item_Id, plan), quote = nwcClip_(words, 300);
  nwcSetLogCells_(r, { Quote: quote, Went_To: to, Plan: cell });
  r.Quote = quote; r.Went_To = to; r.Plan = cell; NWC.made++;
  return { done: true };
}
// The words an entry gets (nwcApp_ chooses them the same way).
function nweSaid_(kind, it, words) {
  var whole = nwiSortWords_(words) === nwiSortWords_(it.quote);
  if (kind === 'prediction') return whole ? it.prediction || it.what || words : words;
  return nwcOffTag_((whole && !it.sharedMoment && !/^(?:win|challenge)$/.test(kind) && it.what || words).replace(/[^\S\n]*[\r\v][^\S\n]*/g, '\n'));
}
// → 'changed', 'same', 'his' (he changed those words himself), 'over' (a prediction with its outcome) or 'gone'. only: change it only while it has these words.
function nweSay_(fs, say, quote, only) {
  var field = fs.kind === 'prediction' ? 'prediction' : 'what', out = 'gone';
  nwcFsWrite_(fs.key, null, function (v) {
    var e = nwaArr_(v && v.entries).filter(function (x) { return x && x.id === fs.id; })[0];
    if (!e || e.deleted) { out = 'gone'; return 0; }
    if (nweEdits_(e).some(function (x) { return x.his && field in x.set; })) { out = 'his'; return 0; }
    if (field === 'prediction' && (nwaStr_(e.outcome) || e.result)) { out = 'over'; return 0; }
    var tail = (/ — re: "[\s\S]*"$/.exec(nwaStr_(e[field])) || [''])[0], next = say + tail;
    if (only && nwiSortWords_(nwcOffTag_(only)) !== nwiSortWords_(nwaStr_(e[field]).slice(0, nwaStr_(e[field]).length - tail.length))) { out = 'same'; return 0; }
    if (e[field] === next) { out = 'same'; return 0; }
    e.edits = (Array.isArray(e.edits) ? e.edits : []).concat([{ at: new Date().toISOString(), field: field, from: e[field], by: NWC_DEVICE }]);
    e[field] = next; e.u = Date.now(); if (e.consolidator) e.consolidator.quote = nwcClip_(quote, 400);
    out = 'changed';
    return 1;
  });
  return out;
}
// A line the app wrote for an entry he made there, changed by him in the Doc itself: the entry gets the words too, unless he changed them in the app.
var NWE_OWN_DONE = { status: 'filed', went: "Nikhil's World: your entry has the words you changed in the Brain Dump" };
function nweOwn_(key, e, u) {
  var from = u.para && (u.paraOrigin || u.appOrigin), hit = from && from.captureId && nwcIsLive_() ? nweCapture_(from.captureId) : null, was = nwaStr_(e.what), sent = hit ? nweNoteLists_(hit.c) : [];
  if (!was || !sent.length || sent.some(function (l) { return l.some(function (p) { return nweBare_(p) === nweBare_(u.para); }); })) return false; // it is as the app wrote it
  var f = nweFind_(was, nwcOffTag_(u.para));
  return !!f && f.score >= NWE_ALIKE && nwiSortWords_(f.text) !== nwiSortWords_(was) && nweSay_({ key: key, id: e.id, kind: 'joy' }, f.text, f.text) === 'changed';
}
// A task it added. What he changed in a cell himself stays. → what was changed, '' when only the wording of the note changed, 'done', 'dropped', or null when
// its rows are not there under the names it gave them (he renamed it): then the item goes on, and is matched with his task by its meaning.
function nweTask_(r, plan, v, it, words) {
  var L = nwcLedgerNow_(), w = plan.where.ledger, was = plan.it || {}, keys = w.keys || [], rows = keys.map(function (k) { return nwcFindByKey_(L, k); });
  if (!rows.length || rows.some(function (x) { return !x; })) return null;
  var open = rows.filter(function (x) { return !nwcIsDone_(x) && !/STALE|DROPPED|DONE LOG/i.test(String(x.Bucket || '')); });
  if (!open.length) return rows.every(nwcIsDone_) ? 'done' : 'dropped';
  var cells = [], say = [], set = function (x, col, val) { if (nwcWritable_(L, col) && String(x[col] || '') !== String(val)) { cells.push({ col: col, row: x.row, value: val }); return true; } return false; };
  // An update that names the task has no name of its own: his words are the name when they were before.
  var bare = function (t) { return nwcLineTitle_(nwcOffTag_(String(t || '').replace(NWC_END_STAMP, ''))); }, old = keys[0].task;
  var title = it.kind === 'task' ? it.title || it.summary : nwcSameWords_(nwiSortWords_(old), nwiSortWords_(nweQuote_(r))) >= NWE_NEAR ? bare(words) : '';
  if (!title && it.kind !== 'task') return null;
  if (title && nwcNorm_(title) !== nwcNorm_(old) && !nwcAnyTaskNamed_(L, [title]).length) {
    nwcTaskOf_(L, rows[0]).all.forEach(function (x) { set(x, 'Parent_Task', title); });
    say.push('"' + nwcClip_(old, 80) + '" is now "' + nwcClip_(title, 80) + '"');
  }
  var plain = function (o, name) { return o.steps && o.steps.length ? o.steps : [{ action: name, minutes: null, waiting: '', first: '' }]; }, now = plain(it, title), then = plain(was, was.title || was.summary || old);
  var move = function (s, i) { return s.first && nwcNorm_(s.first) !== nwcNorm_(s.action) ? s.first : i === 0 ? s.action : ''; }, digits = function (x) { return String(x == null ? '' : x).replace(/\D+/g, ''); };
  if (now.length === rows.length) rows.forEach(function (x, i) {
    if (nwcIsDone_(x)) return;
    var a = now[i], b = then.length === rows.length ? then[i] : { action: keys[i].action, first: '' };
    if (a.action && nwcNorm_(a.action) !== nwcNorm_(keys[i].action) && set(x, 'Step_Action', a.action)) say.push('step ' + (i + 1) + ': "' + nwcClip_(a.action, 80) + '"');
    if (move(a, i) && nwcNorm_(x.First_Physical_Step) === nwcNorm_(move(b, i))) set(x, 'First_Physical_Step', move(a, i));
    if (a.minutes && digits(a.minutes) !== digits(b.minutes) && digits(x.Hands_On_Mins) === digits(b.minutes)) set(x, 'Hands_On_Mins', (new RegExp('(^|[^\\d.])' + a.minutes + '\\s*(?:-\\s*)?m(?:in|\\b)', 'i').test(words) ? '' : '~') + a.minutes + ' mins');
  });
  else if (now.length > 1) say.push('its ' + rows.length + ' step' + (rows.length > 1 ? 's' : '') + ' stay as they are');
  var day = function (o, text) { return /^\d{4}-\d{2}-\d{2}$/.test(o.deadline || '') && o.deadline_quote && nweHas_(text, o.deadline_quote) ? o.deadline : ''; }, next = day(it, v.edit.text), before = /^\d{4}-\d{2}-\d{2}$/.test(was.deadline || '') ? was.deadline : '';
  open.forEach(function (x) {
    var cur = String(x.Deadline || '').trim();
    if (next && next !== cur && (!cur || cur === before)) { if (set(x, 'Deadline', next)) say.push('due ' + next); }
    else if (!next && before && cur === before && was.deadline_quote && !nweHas_(v.edit.text, was.deadline_quote) && set(x, 'Deadline', '')) say.push('no date any more');
  });
  if (!cells.length) return '';
  if (nwcWritable_(L, 'Comments')) cells.push(nwcCommentCell_(open[0], nwcCommentLine_(v, it.quote, it) + ', changed with the note. It said "' + nwcQuoteWords_(nweQuote_(r), 20) + '"'));
  if (nwcSetCells_(L, cells) < 0) nweAgain_();
  w.keys = rows.map(function (x) { return nwcRowKey_(L, x); }); w.task = String(rows[0].Parent_Task || ''); w.rows = rows.map(function (x) { return x.row; });
  plan.ident = { task: w.task, keys: w.keys, added: true };
  return 'Ledger row' + (rows.length > 1 ? 's ' : ' ') + w.rows.join(', ') + ': ' + (say.filter(function (x, i, l) { return l.indexOf(x) === i; }).join('; ') || 'the first step or its minutes changed');
}
// The comment line it left on a task of his is written again with the new words.
function nweComment_(plan, v, it) {
  var L = nwcLedgerNow_(), w = plan.where.ledger, row = nwcFindByKey_(L, (w.keys || [])[0]), c = row ? String(row.Comments || '') : '', at = w.comment ? c.lastIndexOf(w.comment) : -1;
  if (at < 0) return '';
  var line = nwcCommentLine_(v, it.quote, it);
  if (nwcSetCells_(L, [{ col: 'Comments', row: row.row, value: c.slice(0, at) + line + c.slice(at + w.comment.length) }]) < 0) nweAgain_();
  w.comment = line;
  return 'the comment on Ledger row ' + row.row + ' has the new words';
}
function nweAgain_() { NWC.ledger = null; var e = new Error('the Ledger changed while an edit was carried out; tried again next run'); e.retry = true; throw e; }

// ── What he took out ──
// After a changed entry was read: things whose words are not there any more. ed: see nweBefore_.
function nweLeft_(ed) {
  if (!nwcIsLive_()) return;
  var ask = ed.rows.filter(function (r) {
    if (ed.used[r.Item_Id] || !nweFiled_(r) || nweRowMs_(r) >= ed.at) return false;
    var at = ed.text ? nweNow_(r, ed) : null;
    if (at && at.score === 1) return r.Kind === 'done' && nweUnmarked_(ed.was, ed.text).some(function (l) { return nweHas_(l, nweQuote_(r)); }) && (ed.unmarked = true);
    return !at || !nweFollow_(r, at, ed);
  });
  nwcPlansLoad_(ask);
  ask.forEach(function (r) { nweAsk_(r, ed); });
}
// The words changed and the model made nothing of the new ones. A win and the like get them all the same. true: nothing to ask.
function nweFollow_(r, at, ed) {
  if (/^(?:event|reminder)$/.test(r.Kind)) return !Object.keys(NWC.ids).some(function (id) { return !NWC.ids[id].row && NWC.ids[id].Status === 'filed' && id.indexOf(String(r.Item_Id).split(':').slice(0, 2).join(':') + ':') === 0 && /:(?:event|reminder):/.test(id); });
  if (r.Kind === 'task') return at.score >= NWE_NEAR;
  if (!/^(?:joy|win|challenge|went_wrong)$/.test(r.Kind)) return true;
  var plan = nwcParsePlan_(r), w = plan && plan.where, full = plan && plan.it && plan.it.quote;
  if (!w || !w.fs || w.fs.added === false || !full) return true;
  var now = full.length > 290 ? nweFind_(full, ed.text) : at;
  if (now && nweSay_(w.fs, nwcOffTag_(now.text.replace(/[^\S\n]*[\r\v][^\S\n]*/g, '\n')), now.text, full) === 'changed') nweLog_(r, plan, plan.it, now.text, "Nikhil's World has the new words");
  return true;
}
// What still stands of it: { k, row, L } or null.
function nweStands_(r, plan, ed) {
  var w = (plan && plan.where) || {}, c = plan && plan.corr;
  if (r.Status === 'corrected' && !(c && c.filed)) return null;
  if (w.ledger) {
    var L = nwcLedgerNow_(), rows = (w.ledger.keys || []).map(function (k) { return nwcFindByKey_(L, k); }).filter(Boolean);
    if (w.ledger.done) return rows.length && rows.every(function (x) { return nwcIsDone_(x) && String(x.Completed_At || '') === String(w.ledger.done.stamp || ''); }) ? { k: 'done', row: rows[0], L: L } : null;
    rows = rows.filter(function (x) { return !nwcIsDone_(x) && !/STALE|DROPPED|DONE LOG/i.test(String(x.Bucket || '')); });
    return w.ledger.added === true && rows.length ? { k: 'task', row: rows[0], L: L } : null; // a comment it left on a task of his stays
  }
  if (w.fs) {
    var e = nwaArr_((nwcFsGet_(w.fs.key) || {}).entries).filter(function (x) { return x && x.id === w.fs.id; })[0];
    if (!e || e.deleted || ed.entryId === w.fs.id) return null;
    if (w.fs.updateId) return nwaArr_(e.updates).some(function (x) { return x && x.id === w.fs.updateId && !x.deleted; }) ? { k: 'outcome' } : null;
    if (w.fs.kind === 'outcome') return Object.keys(w.fs.values || {}).some(function (f) { return JSON.stringify(e[f]) === JSON.stringify(w.fs.values[f]); }) ? { k: 'outcome' } : null;
    return w.fs.added === false || nweEdits_(e).some(function (x) { return x.his && ('what' in x.set || 'prediction' in x.set); }) ? null : { k: w.fs.facet || w.fs.kind };
  }
  if (w.worry) { var c1 = nwaArr_((nwcFsGet_(w.worry.key) || {}).entries).filter(function (x) { return x && x.id === w.worry.id; })[0]; return c1 && !c1.deleted && !nweEdits_(c1).length ? { k: 'worry' } : null; }
  if (w.agenda) return Date.parse(w.agenda.start) > Date.now() ? { k: r.Kind === 'reminder' ? 'reminder' : 'event' } : null;
  return w.rule ? { k: 'rule' } : null;
}
// NWE_ASKS: [{ i: "gone:<row>", r: [Item_Id …], p: what it is on, k: kind, t: the question, m: when, w: 1 for work, g: its row's tag }]. NWE_ASKED: the rows asked about, once each.
function nweAsked_(r) { return nwiBigJson_('NWE_ASKED', []).indexOf(nweKey_(r)) >= 0; }
function nweAskedAdd_(r) { nwiSetBigJson_('NWE_ASKED', nwiBigJson_('NWE_ASKED', []).filter(function (k) { return k !== nweKey_(r); }).concat([nweKey_(r)]).slice(-800)); }
var NWE_NAME = { task: 'the task off your list', done: 'the done mark off your list', win: 'that win off', joy: 'that joy off', challenge: 'that challenge off', went_wrong: 'it out of Went wrong', prediction: 'that prediction off', rep: 'that practice off',
  outcome: 'what came of it off the prediction', worry: 'that worry off', event: 'it off your calendar', reminder: 'that reminder off your calendar', rule: 'it out of your rules' };
function nweAsk_(r, ed) {
  var plan = nweAsked_(r) ? null : nwcParsePlan_(r), it = (plan && plan.it) || {}, on = plan && nweStands_(r, plan, ed);
  if (!on) return;
  var words = nwcOffTag_(String(it.quote || nweQuote_(r)).replace(NWC_END_STAMP, '')), work = nwcIsWork_(plan.u || {}, Object.assign({}, it, { quote: words })) || !!(on.row && nwcWorkRow_(on.row));
  if (nwcPrivateLine_(words) || nwiCantSay_(words) || nwiCare_(words) || (work && !on.row)) return;
  var said = '“' + nwcClip_(nwcHandoffClean_(words), 90) + '”', when = plan.u && plan.u.when ? nwcHandoffLabel_(nwcDay_(ed.what === 'doc' ? new Date(plan.u.when) : ed.when || new Date(plan.u.when))) : '', where = (ed.what === 'doc' ? 'your Brain Dump' : 'your ' + ed.what) + (when ? ' of ' + when : '');
  var p = plan.where.fs ? plan.where.fs.id : on.row ? nwcKeyTag_(nwcRowKey_(on.L, on.row)) : r.Item_Id, list = nwiBigJson_('NWE_ASKS', []), had = list.filter(function (a) { return a.p === p && a.k !== 'done' === (on.k !== 'done'); })[0];
  nweAskedAdd_(r);
  if (had) { if (had.r.indexOf(r.Item_Id) < 0) had.r.push(r.Item_Id); } // one entry can be a win and a challenge: one question for both
  else {
    var a = { i: 'gone:' + nweKey_(r), r: [r.Item_Id], p: p, k: on.k, m: Date.now() };
    a.t = (ed.deleted ? 'You deleted ' + where + ' with ' + said + ' in it.' : ed.unmarked && on.k === 'done' ? 'You took the done mark off ' + said + ' in ' + where + '.' : said + ' isn\'t in ' + where + ' any more.') + ' Take ' + NWE_NAME[on.k] + ' too?';
    if (work) { a.w = 1; a.g = p; a.t = 'a work task'; }
    list.push(a);
  }
  nwiSetBigJson_('NWE_ASKS', list);
}
// What he took out of a note is only a question while the thing it produced is still there.
function nweBrief_(now) {
  if (!(typeof nwcBriefQuestion_ === 'function' && typeof nwcNeedsAnswer_ === 'function')) return []; // while Consolidate.gs is still being installed
  var list = nwiBigJson_('NWE_ASKS', []), out = [], keep = [], rows = [];
  list.forEach(function (a) { a.r.forEach(function (id) { if (NWC.ids[id]) rows.push(NWC.ids[id]); }); });
  for (var i = 0; i < rows.length; i += NWC_PLANS_AT_ONCE) nwcPlansLoad_(rows.slice(i, i + NWC_PLANS_AT_ONCE));
  list.forEach(function (a) {
    if (now.getTime() - a.m >= NWC_ASK_MS) return;
    var need = false, unknown = false, stands = false;
    a.r.forEach(function (id) {
      var r = NWC.ids[id], plan = r && nwcParsePlan_(r);
      if (!plan) { unknown = true; return; }
      if (r.Correct_To && !/^(?:my words|said to me)$/.test(r.Correct_To) && !(r.Status === 'corrected' && NWC_CORRECT_TO.indexOf(r.Correct_To) > 0 && !/^(?:cancelled|not mine|someone else|wrong task)$/.test(r.Correct_To))) return;
      var on = nweStands_(r, plan, {}); if (!on) return;
      stands = true;
      var due = on.row && nwcHandoffDue_(on.row.Deadline);
      if (on.row || /^(?:event|reminder)$/.test(a.k)) need = need || nwcNeedsAnswer_(r.Quote, nwaMs_((plan.u || {}).when), now, due && due.day);
    });
    if (stands || unknown) keep.push(a);
    if (!stands) return;
    var x = { k: a.w ? 'Taken out of a note. Off your list too?' : 'You took this out', id: a.i, t: a.t, taps: ['take it off', 'keep it'] };
    if (a.w) { x.work = 1; x.tag = a.g; }
    out.push({ rank: 3.2, key: String(out.length), line: nwcBriefQuestion_(x, a.m, need) });
  });
  if (keep.length !== list.length) nwiSetBigJson_('NWE_ASKS', keep);
  return out;
}
// The source was already edited by him. Undo of the answer must restore
// only what the script did *after* that edit, not rewrite his source.
function nweUndoAnswer_(saved, list) {
  var refused = 'a later change was kept';
  if (!saved || !saved.gone) return 'no matching change';
  if (saved.undone) return 'undone';
  var a = saved.gone;
  if (saved.answer === 'take it off') {
    if (!saved.canRestore) return 'restore this in the original service';
    var r = NWC.ids[a.r[0]], p = r && nwcParsePlan_(r), m = p && p.removal;
    if (!r || !p || r.Quote !== saved.quote) return refused;
    if (!m && r.Went_To === saved.before.Went_To && !r.Correct_To) return nwcBriefConsumed_(saved);
    if (!m || m.id !== saved.id || nwcFreshCorrect_(r) !== 'cancelled' ||
        r.Status !== 'corrected' || !nwcCorrectionSame_(r)) return refused;
    if (p.where.ledger) {
      if (nwcBriefRestore_('removed:' + saved.item, saved.id) !== 'undone') return refused;
      if (p.where.ledger.done) {
        nwcMarks_().forEach(function (x) { if (x.i === r.Item_Id && x.x) { delete x.x; NWC.marksDirty = true; } });
        nwiSetBigJson_('NWC_UNDONE', nwiBigJson_('NWC_UNDONE', []).filter(function (x) { return x.i !== r.Item_Id; }));
      }
    } else if (m.restore && m.restore.length) {
      var ok = false, at = new Date().toISOString();
      nwcFsWrite_(p.where.fs.key, null, function (v) {
        ok = false;
        var count = 0;
        for (var i = 0; i < m.restore.length; i++) {
          var o = m.restore[i], hits = v.entries.filter(function (x) { return x && x.id === o.was.id; });
          if (hits.length !== 1) return 0;
          if (hits[0].restoredFrom === saved.id) continue;
          if (nwcHash_(JSON.stringify(hits[0]), 32) !== o.after) return 0;
          v.entries[v.entries.indexOf(hits[0])] = Object.assign({}, o.was, { restoredFrom:saved.id, restoredAt:at, u:Math.max(Date.now(), hits[0].u + 1) });
          count++;
        }
        ok = true;
        return count;
      });
      if (!ok) return refused;
    } else return refused;
    delete p.removal;
    if (saved.corr) p.corr = saved.corr; else delete p.corr;
    var change = Object.assign({ Plan:nwcPlanCell_(r.Item_Id, p) }, saved.before);
    nwcSetLogCells_(r, change); Object.assign(r, change);
  }
  if (Date.now() - a.m < NWC_ASK_MS && !list.some(function (q) { return q.i === a.i || q.p === a.p; }))
    nwiSetBigJson_('NWE_ASKS', list.concat([a]));
  return nwcBriefConsumed_(saved);
}
function nweAnswer_(item, answer, e, value) {
  if (!(typeof nwcBriefReceipt_ === 'function' && typeof nwcBriefConsumed_ === 'function' && typeof nwcBriefRestore_ === 'function'))
    throw new Error('waiting for Consolidate.gs');
  var list = nwiBigJson_('NWE_ASKS', []), a = list.filter(function (x) { return x.i === item; })[0];
  if (answer === 'undo') return nweUndoAnswer_(nwcBriefReceipt_(item, value), list);
  if (!e || !e.id || !/^(?:take it off|keep it)$/.test(answer)) return '';
  var saved = nwcBriefReceipt_(item, e.id);
  if (saved && saved.undone) return 'undone';
  if (!a && !saved) return '';
  if (!saved) {
    var r = a.r.length === 1 && NWC.ids[a.r[0]], p = r && nwcParsePlan_(r), w = p && p.where;
    var can = !!(answer === 'keep it' || w && !w.bd && !r.Correct_To && (w.ledger && w.ledger.keys || w.fs));
    saved = nwcBriefReceipt_(item, e.id, { gone:a, answer:answer, canRestore:can, quote:r && r.Quote,
      before:r && { Status:r.Status, Went_To:r.Went_To, Correct_To:r.Correct_To }, corr:p && p.corr });
  }
  e.canRestore = saved.canRestore;
  if (answer === 'take it off' && a) a.r.forEach(function (id) {
    var r = NWC.ids[id];
    if (!r || !r.row) return;
    var cells = { Correct_To:'cancelled' };
    if (saved.canRestore) {
      var p = nwcParsePlan_(r);
      if (!p) throw new Error('The original record could not be read');
      if (p.removal && p.removal.id === e.id) return;
      if (nwcFreshCorrect_(r)) throw new Error('A later correction was kept');
      p.removal = { item:item, id:e.id };
      cells.Plan = nwcPlanCell_(id, p);
    }
    nwcSetLogCells_(r, cells); Object.assign(r, cells);
  });
  nwiSetBigJson_('NWE_ASKS', list.filter(function (x) { return x !== a; }));
  return answer === 'keep it' ? 'kept' : 'taken off';
}
// What he takes off because he took the words out was right when it was filed: nothing is learned from it (nwcAddCorrection_).
function nweNotLearned_(r, value) { return value === 'cancelled' && nweAsked_(r); }

// ── Lines changed in the Brain Dump itself ──
// One reading of a whole Doc. What was unread at the reading before is known (State), so a line of an older day that is unread and was not there then is one he
// typed or changed since; and a row of the log whose line is gone had its line changed or taken out.
function nweDoc_(id, stamp) {
  var st = nwcStateRead_('bd-edit:' + id), rules = nwcScanRules_(), o = { id: id, at: Number(stamp) || Date.now(), first: !st.exists || st.list[0] !== rules, was: st.list.join(','), wait: {}, said: {}, gone: {}, now: {}, lines: [] };
  st.list.slice(2).forEach(function (x) {
    var v = x.slice(1).split('@');
    if (x.charAt(0) === 'w') o.wait[v[0]] = 1; else if (x.charAt(0) === 'g') o.gone[v[0]] = 1; else if (x.charAt(0) === 's') o.said[v[0]] = parseInt(v[1], 36) * 1000;
  });
  return o;
}
function nweDocLine_(o, h, raw) { o.now[h] = 1; o.lines.push(raw); }
function nweTie_(p, r) { p.old = p.old || []; if (p.old.indexOf(r.Item_Id) < 0) p.old.push(r.Item_Id); }
// fresh: the unread lines. Each may get said (when he typed it, when that was later than its day) and old (the rows it may be another version of).
function nweDocEnd_(o, fresh, name) {
  var since = nwcDay_(new Date(Date.now() - 86400000)), by = {}, late = [];
  fresh.forEach(function (p) {
    if (o.said[p.h]) { p.said = o.said[p.h]; return; }
    if (p.duetAt || !p.day) return;
    var hit = p.origin && nweCapture_(p.origin.captureId), c = hit && hit.c;
    if (c && nwaArr_(String(c.text || '').split('\n').concat([c.text])).some(function (l) { return nweBare_([c.tag, l].join(' ')) === nweBare_(p.text) || nweBare_(l) === nweBare_(p.text); })) {
      // It came from the app as it stands: said when he wrote it there or changed it last ("edit:" lines go under the day of the entry).
      var st = nweNoteState_(hit.key, c), ms = st.said && !st.both && !st.paras.some(function (x) { return x.bare === nweBare_(p.text); }) ? st.said : nwaMs_(c.at);
      if (ms && nwcDay_(new Date(ms)) > p.day) p.said = ms;
      return;
    }
    if (!o.first && !o.wait[p.h] && p.day < since) (by[p.day] = by[p.day] || []).push(p);
  });
  Object.keys(by).forEach(function (d) { if (by[d].length <= NWE_DAY_LINES) by[d].forEach(function (p) { p.said = o.at; }); });
  // The rows of this Doc whose line is not there any more.
  if (!NWC.edByDoc) { NWC.edByDoc = {}; NWC.logRows.forEach(function (r) { var d = /\/document\/d\/([^/]+)/.exec(r.Source_Link || ''), h = /^bd:([0-9a-f]+)(?=[:#])/.exec(r.Item_Id || ''); if (d && h && nweFiled_(r)) (NWC.edByDoc[d[1]] = NWC.edByDoc[d[1]] || []).push({ r: r, h: h[1] }); }); }
  var rows = (NWC.edByDoc[o.id] || []).filter(function (x) { return !o.now[x.h]; }).map(function (x) { return x.r; }), notes = {}, words = {}, all = '';
  Object.keys(NWC.edNotes || {}).forEach(function (k) { var st = NWC.edNotes[k]; if (st.app) st.hashes.forEach(function (h) { notes[h] = 1; }); }); // read in the app (nweNotes_)
  rows = rows.filter(function (r) { return !notes[String(r.Item_Id).split(/[:#]/)[1]]; });
  if (rows.length) all = ' ' + nwiSortWords_(o.lines.join('\n')) + ' ';
  var said = function (p) { return words[p.h] || (words[p.h] = ' ' + nwiSortWords_(p.text) + ' '); };
  rows.forEach(function (r) {
    var q = nwiSortWords_(nweQuote_(r)), key = nweKey_(r);
    if (!q) return;
    if (all.indexOf(' ' + q + ' ') >= 0) { nweMissDrop_(r.Item_Id); fresh.forEach(function (p) { if (said(p).indexOf(' ' + q + ' ') >= 0) nweTie_(p, r); }); } // its words are in a line he changed elsewhere
    else if (o.first) o.gone[key] = 1;
    else if (!o.gone[key] && !nweAsked_(r)) late.push(r);
  });
  if (late.length > NWE_MANY) { NWC.notes.push(name + ': ' + late.length + ' lines that had become something are gone at once; nothing is asked about them'); late.forEach(function (r) { o.gone[nweKey_(r)] = 1; }); late = []; }
  if (late.length) nwcPlansLoad_(late);
  late.forEach(function (r) {
    var plan = nwcParsePlan_(r), day = plan && plan.u && plan.u.when ? nwcDay_(new Date(plan.u.when)) : '', full = (plan && plan.it && plan.it.quote) || nweQuote_(r), best = null;
    fresh.forEach(function (p) { var f = p.day === day ? nweFind_(full, p.text) : null; if (f && f.score >= NWE_ALIKE && (!best || f.score > best.f.score)) best = { p: p, f: f }; });
    if (best) nweTie_(best.p, r);
    nweMissAdd_(r, o.id, best);
  });
  // "edit: <the whole entry>" is a second version of an entry whose first line stays in the Doc.
  fresh.forEach(function (p) {
    if (/^\s*edit:/i.test(p.text)) (NWC.edByDoc[o.id] || []).forEach(function (x) { if (o.now[x.h] && nwiSortWords_(nweQuote_(x.r)).split(' ').length >= 3) { var f = nweHas_(p.text, nweQuote_(x.r)) ? { score: 1 } : nweFind_(nweQuote_(x.r), p.text); if (f && f.score >= NWE_NEAR) nweTie_(p, x.r); } });
  });
  var list = [nwcScanRules_(), String(o.at)].concat(fresh.slice(-4000).map(function (p) { return p.said ? 's' + p.h + '@' + Math.floor(p.said / 1000).toString(36) : 'w' + p.h; }), Object.keys(o.gone).slice(-900).map(function (k) { return 'g' + k; }));
  if (list.join(',') !== o.was) nwcStateWrite_('bd-edit:' + o.id, name + ': what changes in it is found with this', list);
}
// The earlier rows of a changed line, for the items the model makes of it (nwcBdUnit_).
function nweLine_(p) {
  if (!p.ed) p.ed = { rows: (p.old || []).map(function (id) { return NWC.ids[id]; }).filter(function (r) { return r && r.row; }), text: p.text, was: '', news: [p.text], used: {}, at: p.said || Date.now(), known: false, what: 'doc' };
  return p.ed;
}
// NWE_MISS: [{ i: Item_Id, d: doc, at, n: the words most like them now, s: how alike }]: words that were gone at a reading of the Doc.
function nweMissAdd_(r, doc, best) {
  var list = nwiBigJson_('NWE_MISS', []), had = list.filter(function (x) { return x.i === r.Item_Id; })[0], was = JSON.stringify(list);
  if (!had) { had = { i: r.Item_Id, d: doc, at: Date.now() }; list.push(had); }
  had.n = best ? nwcClip_(best.f.text, 1500) : ''; had.s = best ? Math.round(best.f.score * 100) / 100 : 0;
  if (JSON.stringify(list) !== was) nwiSetBigJson_('NWE_MISS', list.slice(-60));
}
function nweMissDrop_(id) { var list = nwiBigJson_('NWE_MISS', []), keep = list.filter(function (x) { return x.i !== id; }); if (keep.length !== list.length) nwiSetBigJson_('NWE_MISS', keep); }
// A step of every run. Words still gone about an hour later: something changed into other words follows them, the rest is asked about.
function nweMissing_() {
  var list = nwiBigJson_('NWE_MISS', []), due = nwcIsLive_() ? list.filter(function (x) { return Date.now() - x.at >= NWE_WAIT_MS; }) : [];
  due.forEach(function (x) {
    if (nwcOut_()) return;
    var r = NWC.ids[x.i], ed = { what: 'doc', text: x.n, at: x.at, entryId: '' };
    if (r && r.row && nweFiled_(r) && !nweMoved_(r) && !(x.n && nweFollow_(r, { text: x.n, score: x.s }, ed))) nweAsk_(r, ed);
    if (r && r.row) nweAskedAdd_(r);
    nweMissDrop_(x.i);
  });
}
// The same words were read again in another line since: the line was moved, not taken out.
function nweMoved_(r) { var q = nwiSortWords_(r.Quote); return NWC.logRows.some(function (x) { return x.row > r.row && x.Item_Id !== r.Item_Id && /^bd:/.test(x.Item_Id) && nwiSortWords_(x.Quote) === q; }); }
// After the first five days of a month the runs read only that month's Docs. Last month's are looked at when they changed, for what he changed there.
function nweLastMonth_() {
  var have = {}, first = nwcBdWhen_(nwiFmt_(new Date(), 'yyyy-MM') + '-01', '');
  nwcBdMonths_().forEach(function (parts) { parts.forEach(function (p) { have[p.file.getId()] = 1; }); });
  nwiBrainDumpParts_(new Date(first.getTime() - 2 * 86400000)).forEach(function (p) {
    var id = p.file.getId(), st, stamp;
    if (have[id] || NWC.stop || nwcOut_()) return;
    stamp = nwcEvidenceStamp_(id); st = nwcStateRead_('bd-edit:' + id).list;
    if (!stamp || (st[0] === nwcScanRules_() && st[1] === stamp && !st.some(function (x, i) { return i > 1 && x.charAt(0) === 's'; }))) return;
    nwcBdOpen_(id, p.name || '', 'edits');
  });
}
