// Private review. Generated views have no authority to close, send or reschedule anything.
// A single owner-only tab in the existing private log. No extra app keys or model calls.
var NWSV_TAB = 'Review', NWSV_MARK = 'NW private review v1';
function setupPrivateReview() { return nwsvRun_(true); }
function refreshPrivateReview() { return nwsvRun_(false); }
function nwsvRun_(install) {
  if (!nwcIsLive_() || nwcCfg_('CONSOLIDATE_ENABLED') === 'false') return 'Off or preview';
  var lock = LockService.getScriptLock(), start = Date.now();
  if (!lock.tryLock(install ? 25000 : 1000)) return 'Another run has the lock';
  var previous = NWC, charge = false;
  try {
    NWC = nwcFresh_();
    if (!install && nwcBudgetLeft_() - nwcKeptForNew_() < 150) return 'Reserved for new inputs';
    if (!install) {
      nwcAddUsed_(NWI_HARD_STOP_MS / 1000);
      charge = true;
    }
    var id = nwcLogId_(), now = new Date(), today = nwcDay_(now);
    nwsvPrivate_(id);
    var L = nwcReadLedger_(), log = nwcValues_(id, 'Log!A:K');
    if (!L.rows.length || ['Done','Parent_Task','Step_Action','Deadline'].some(function (h) { return !(h in L.idx); }) ||
        log.length < 2 || log[0][10] !== 'Item_Id' || log[0][7] !== 'Status') throw new Error('Check source headings and availability');
    var docs = nwaDocs_();
    if (!docs || !docs.length) throw new Error('No app inventory');
    var practice = nwsvPractice_(docs, start), feedback = nwcFsGet_('feedback:app'), brief = nwcFsGet_('brief:today');
    if (!feedback || !Array.isArray(feedback.entries) || !brief || !Array.isArray(brief.lines)) throw new Error('Incomplete app read');
    var key = 'dump:captures:' + today.slice(0, 7).replace('-', '_');
    var captures = docs.some(function (d) { return d.id === nwiFsId_(key); }) ? nwcFsGet_(key) : { entries: [] };
    if (!captures || !Array.isArray(captures.entries)) throw new Error('Incomplete capture list');
    var view = nwsvBuild_(today, L, log, practice, feedback, brief, captures);
    if (Date.now() - start > 90000) throw new Error('Review ran long. The last complete view was kept.');
    var gid = nwsvPublish_(id, view, nwiFmt_(now, 'yyyy-MM-dd HH:mm'));
    if (install) {
      var dest = nwiProp_('HANDOFF_DOC_ID');
      if (dest) nwiSet_('PRIVATE_REVIEW_READY', dest);
      var timers = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'refreshPrivateReview'; });
      if (!timers.length) ScriptApp.newTrigger('refreshPrivateReview').timeBased().everyHours(2).create();
      timers.slice(1).forEach(function (t) { ScriptApp.deleteTrigger(t); });
    }
    var result = view.summary + ' • https://docs.google.com/spreadsheets/d/' + id + '/edit#gid=' + gid;
    console.log(result);
    return result;
  } finally {
    try { if (charge) nwcAddUsed_((Date.now() - start) / 1000, NWI_HARD_STOP_MS / 1000); }
    finally { NWC = previous; lock.releaseLock(); }
  }
}
function nwsvPrivate_(id) {
  if (!id || !nwcIsLive_()) throw new Error('No private destination');
  var m = nwcFetch_('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?fields=ownedByMe,shared,trashed,mimeType');
  if (m.ownedByMe !== true || m.shared !== false || m.trashed !== false || m.mimeType !== 'application/vnd.google-apps.spreadsheet') {
    throw new Error('Review needs a private log owned by the runner');
  }
}
// Read every dated practice document, including edits on old days. Skip conflicts and deleted entries.
// Bound concurrency. Failed reads do not publish a shorter list.
function nwsvPractice_(docs, start) {
  var all = docs.filter(function (d) { return !d.of && /^practice_log_\d{4}_\d\d_\d\d$/.test(d.id); });
  var out = [], token = nwiToken_();
  for (var i = 0; i < all.length; i += 15) {
    if (start && Date.now() - start > 65000) throw new Error('Practice read ran long');
    var group = all.slice(i, i + 15);
    var replies = UrlFetchApp.fetchAll(group.map(function (d) {
      return { url: nwiFsUrl_(d.id), headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true, followRedirects: false };
    }));
    if (replies.length !== group.length) throw new Error('Practice list incomplete');
    replies.forEach(function (r, j) {
      if (r.getResponseCode() !== 200) throw new Error('Practice read failed');
      var d = JSON.parse(r.getContentText()), key = 'practice:log:' + group[j].id.slice(-10);
      var v = JSON.parse(d.fields.split ? nwiFsJoined_(key, group[j].id, d.fields) : d.fields.value.stringValue);
      if (!Array.isArray(v.entries)) throw new Error('Unknown practice format');
      out.push({ day: group[j].id.slice(-10).replace(/_/g, '-'), entries: v.entries });
    });
  }
  return out;
}
// Count explicit, signed entries only. A forecast, a range or a copied conversation is never a balance.
function nwsvEnergy_(s) {
  s = String(s || '').trim().replace(/\u2212/g, '-');
  if (!/[+-]\s*\d+(?:\.\d+)?\s*oz\b/i.test(s)) return null;
  var reject = /\b(?:would|will|might|could|plan|maybe|predict\w*|if|tomorrow|expected?|drink\w*|fluid|milk|water|cup|coffee|food|tea|bottle|weight|juice|honey|whatsapp|claude|chatgpt)\b|[“”"]|[?=]|\b(?:net|subtotal|total|balance|remaining|overall change|versus)\b|oz[ \t]*(?:to|or|through|[-–—])[ \t]*[+-]?\d+\s*oz\b|\d\s*[-–—]\s*\d+\s*oz\b|\[\d+\/\d+\/\d+/i;
  var amounts = [], lines = s.split(/\n/).filter(function (t) { return /oz\b/i.test(t); });
  var ambiguous = reject.test(s) || (!/\benergy\b/i.test(s) && lines.length < 2);
  lines.forEach(function (line) {
    var rest = line.replace(/([+-])\s*(\d+(?:\.\d+)?)\s*oz\b/ig, function (_, sign, n) { amounts.push(Number(sign + n)); return ''; });
    if (/oz\b/i.test(rest)) ambiguous = true;
  });
  if (ambiguous || !amounts.length || !amounts.every(isFinite)) return 'Check wording. Excluded from arithmetic.';
  return amounts.map(function (n) { return (n > 0 ? '+' : '') + n; }).join(' ') + ' = ' +
    Number(amounts.reduce(function (sum, n) { return sum + n; }, 0).toFixed(3)) + ' oz change in this note only';
}
function nwsvReason_(r) {
  var s = String(r[5] || '');
  if (/could not be read|unreadable|not read|could not read/i.test(s)) return 'Read source';
  if (/other person|someone else|somebody|said to you|speaker|not his words/i.test(s)) return 'Check speaker';
  if (/nearly the same|duplicat|already|more than one|two match/i.test(s)) return 'Compare records';
  if (/calendar/i.test(s)) return 'Check event';
  if (/done|task_update/.test(r[3])) return 'Check completion';
  if (/rule/.test(r[3])) return 'Check rule';
  return 'Review ' + (r[3] || 'source');
}
function nwsvBuild_(today, L, log, practice, feedback, brief, captures) {
  var rows = [], tasks = {}, counts = { open: 0, stale: 0, checks: 0, notes: 0, feedback: 0, drift: 0 };
  function add(rank, kind, date, subject, detail, hint, source, key, url) {
    // Keep excluded material in its source. Test full text before clipping or building rich links.
    var words = [subject, detail, hint].join('\n');
    if (!nwqSafe_(words)) return;
    if (nwqWork_(words)) { subject = 'Work item'; detail = ''; hint = 'See original'; }
    rows.push({ rank: rank, data: [kind, date, subject, detail, hint, source, key].map(function (v) {
      return String(v == null ? '' : v).replace(/\b(?:ChatGPT|Claude|Gemini|Tomo|Codex|Duet)\b/gi, 'assistant').trim().slice(0, 2200);
    }), url: url || '' });
  }
  L.rows.forEach(function (r) {
    var key = 'row:' + nwcKeyTag_(nwcRowKey_(L, r));
    (tasks[key] = tasks[key] || []).push(r);
  });
  Object.keys(tasks).forEach(function (key) {
    tasks[key].forEach(function (r) {
      if (nwcIsDone_(r)) return;
      counts.open++;
      var due = nwcHandoffDue_(r.Deadline), date = due ? due.day : '', state = String(r.Bucket || '');
      var kind = /stale/i.test(state) ? 'Stale' : /waiting/i.test(state) ? 'Waiting' : /done/i.test(state) ? 'Verify status' :
        !date ? (r.Deadline ? 'Check date' : 'Undated') : date < today ? 'Overdue' : date === today ? 'Today' : 'Later';
      if (kind === 'Stale') counts.stale++;
      var rank = { Today: 4, Overdue: 5, Later: 6, Waiting: 7, Undated: 8, Stale: 14 }[kind] || 3;
      var hint = [tasks[key].length > 1 ? 'Multiple matches. Check before acting.' : '', r.First_Physical_Step,
        r.Hands_On_Mins ? r.Hands_On_Mins + ' min' : '', r.Recurrence_Or_Dependency].filter(Boolean).join(' · ');
      if (!nwqSafe_([r.Parent_Task,r.Step_Action,r.First_Physical_Step,r.Comments,hint].join('\n'))) return;
      var work = nwcWorkNamed_(r) || nwqWork_(hint);
      var showDue = date ? date + (due.time ? ' ' + due.time : '') : r.Deadline;
      add(rank, kind, showDue, work ? 'Work item' : r.Parent_Task, work ? '' : r.Step_Action, work ? 'See original' : hint, 'Ledger ' + r.row, key,
        'https://docs.google.com/spreadsheets/d/' + L.id + '/edit#range=A' + r.row + ':W' + r.row);
    });
  });
  brief.lines.forEach(function (b) {
    if (!b || !/^row:/.test(b.id)) return;
    var matches = tasks[b.id] || [], r = matches[0];
    var state = matches.length !== 1 ? (matches.length ? 'Ambiguous' : 'Missing or edited') : nwcIsDone_(r) ? 'Now done' :
      b.row && Number(b.row) !== r.row ? 'Moved to ' + r.row : '';
    if (!state) return;
    counts.drift++;
    add(1, 'Brief changed', today, b.t, state, 'Check the current step before acting.', 'Was ' + (b.row || 'unlisted'), b.id);
  });
  var asked = {};
  nwaArr_(brief.asks).forEach(function (q) {
    if (!q || !q.id) return;
    if (/^check:/.test(q.id)) { asked[q.id] = q; return; }
    add(9, 'Brief question', '', q.k, q.t, q.tip || '', 'Brief', q.id);
  });
  log.slice(1).forEach(function (r, i) {
    if (r[7] !== 'check' || r[8]) return;
    var id = 'check:' + nwcHash_(r[10] || '', 12), q = asked[id];
    counts.checks++;
    add(q ? 10 : 13, nwsvReason_(r), r[0], r[1] + ' · ' + r[3], r[4], r[5], (q ? 'Brief · ' : '') + 'Log ' + (i + 2), id);
    delete asked[id];
  });
  Object.keys(asked).forEach(function (id) { add(3, 'Verify pointer', '', 'No current check', asked[id].t, 'Review the source again.', 'Brief', id); });
  nwaLive_(feedback.entries).forEach(function (e) {
    var f = { status: e.status, text: e.text, withdrawn: e.withdrawn, answer: e.answer };
    nwaArr_(e.revisions).forEach(function (r) {
      ['status','text','withdrawn','answer'].forEach(function (k) { if (r[k] !== undefined) f[k] = r[k]; });
      if (r.resolution && r.answer === undefined) f.answer = r.resolution;
    });
    if (e.private || e.confidential || f.withdrawn || f.status === 'done' || f.status === 'wontdo') return;
    counts.feedback++;
    add(2, 'Feedback', e.date, e.screen, f.text, f.answer || f.status, 'App', e.id);
  });
  practice.forEach(function (doc) {
    nwaLive_(doc.entries).forEach(function (e) {
      if (e.private || e.confidential || e.work || e.is_work) return;
      var seen = {};
      function note(field, value) {
        if (typeof value !== 'string' || !value.trim() || seen['_' + value.trim()]) return;
        seen['_' + value.trim()] = true;
        counts.notes++;
        var ui = /\b(?:app|button|screen|feature|brief|homework|feedback|bug|tap|consolidator|widget|click|interface)\b/i.test(value);
        add(ui ? 3 : 12, ui ? 'Possible feedback' : 'Context', doc.day, e.practiceId, value,
          (e.bd ? 'Brain Dump linked · ' : '') + 'Context only. Check speaker and intent.', field, e.id);
      }
      note('Situation', e.situation);
      note('Added note', e.myNote);
      nwaArr_(e.stepNotes).forEach(function (s) { if (s && !s.deleted) note('Step note', s.note); });
    });
  });
  var used = {};
  nwaLive_(captures.entries).forEach(function (e) {
    if (!e.id || e.private || e.confidential || e.work || e.is_work || used[e.id] || e.status === 'deleted' || e.status === 'removed' || e.pasted || !nwaInApp_(e)) return;
    used[e.id] = true;
    var energy = nwsvEnergy_(e.text), at = nwaMs_(e.happenedAt) || nwaMs_(e.at);
    if (energy) add(energy.indexOf('Check') === 0 ? 12 : 0, 'Energy', e.day || (at ? nwcDay_(new Date(at)) : ''), 'Reported change', e.text, energy, 'Capture', e.id);
  });
  rows.sort(function (a,b) {
    var direction = a.rank === 4 || a.rank === 6 ? 1 : -1;
    return a.rank - b.rank || direction * a.data[1].localeCompare(b.data[1]) || a.data[6].localeCompare(b.data[6]);
  });
  return { rows: rows, counts: counts, summary: counts.open + ' unchecked (' + counts.stale + ' stale) · ' + counts.drift +
    ' changed in brief · ' + counts.feedback + ' feedback · ' + counts.notes + ' notes · ' + counts.checks + ' log checks scanned' };
}

// One atomic Sheets batch. String cells never interpret a pasted formula. Protect manual edits
// by comparing the last published values before replacing only the generated rectangle.
function nwsvDigest_(values) {
  return nwcHash_(JSON.stringify(values.map(function (r) {
    var a = r.map(function (x) { return String(x == null ? '' : x); });
    while (a.length && !a[a.length - 1]) a.pop();
    return a;
  })), 32);
}
function nwsvPublish_(id, view, stamp) {
  var meta = nwcFetch_(nwcSheetUrl_(id, '?fields=sheets(properties(sheetId,title,gridProperties(rowCount)))'));
  var tabs = meta.sheets.map(function (s) { return s.properties; });
  var log = tabs.filter(function (s) { return s.title === 'Log'; })[0];
  var old = tabs.filter(function (s) { return s.title === NWSV_TAB; })[0], height = 0;
  var gid = old ? old.sheetId : Math.floor(100000000 + Math.random() * 900000000);
  if (!log || !view.rows.length) throw new Error('No source or empty review');
  if (old) {
    var prev = nwcValues_(id, NWSV_TAB + '!A:G', 'FORMULA'), head = prev[0] || [];
    if (head[0] !== NWSV_MARK || head[6] !== nwsvDigest_(prev.slice(1))) throw new Error('Review has other content or edits. Rename the tab to keep it.');
    height = prev.length;
  }
  var data = [['Group','Date or due','Subject','Entry or step','Next step or reason','Source at refresh','Identity']].concat(view.rows.map(function (r) { return r.data; }));
  data.unshift([NWSV_MARK, stamp, view.summary, 'Automatic. Edit the original, not this view.', 'Check the words before acting. A row can move.', 'Open source', nwsvDigest_(data)]);
  var count = data.length, span = Math.max(count, height);
  function range(a,b,c,d) { return { sheetId: gid, startRowIndex: a, endRowIndex: b, startColumnIndex: c, endColumnIndex: d }; }
  var requests = [], dims = { frozenRowCount: 2, rowCount: Math.max(100, count + 10), columnCount: 7 };
  if (!old) requests.push({ addSheet: { properties: { title: NWSV_TAB, sheetId: gid, gridProperties: dims } } });
  else if (old.gridProperties.rowCount < count) requests.push({ appendDimension: { sheetId: gid, dimension: 'ROWS', length: count - old.gridProperties.rowCount + 10 } });
  var cells = data.map(function (r, i) {
    var item = view.rows[i - 2], m = item && /Log (\d+)$/.exec(item.data[5]);
    var url = m ? 'https://docs.google.com/spreadsheets/d/' + id + '/edit#gid=' + log.sheetId + '&range=A' + m[1] + ':K' + m[1] : item && item.url;
    return { values: r.map(function (text, j) {
      var cell = { userEnteredValue: { stringValue: text } };
      if (j === 5 && url) cell.userEnteredFormat = { textFormat: { link: { uri: url } } };
      return cell;
    }) };
  });
  requests.push({ updateCells: { range: range(0,span,0,7), rows: cells, fields: 'userEnteredValue,userEnteredFormat.textFormat.link' } });
  if (!old) {
    [159,149,265,390,365,146,172].forEach(function (px, i) {
      requests.push({ updateDimensionProperties: { range: { sheetId: gid, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 }, properties: { pixelSize: px }, fields: 'pixelSize' } });
    });
    requests.push({ repeatCell: { range: range(0,2,0,7), cell: { userEnteredFormat: {
      backgroundColor: { red: 0.06, green: 0.23, blue: 0.29 }, wrapStrategy: 'WRAP',
      textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } }
    } }, fields: 'userEnteredFormat' } });
    requests.push({ setBasicFilter: { filter: { range: { sheetId: gid, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: 7 } } } });
  }
  requests.push({ repeatCell: { range: range(2,count,0,7), cell: { userEnteredFormat: { verticalAlignment: 'TOP', wrapStrategy: 'WRAP' } }, fields: 'userEnteredFormat.wrapStrategy,userEnteredFormat.verticalAlignment' } });
  nwsvPrivate_(id);
  nwcPost_(nwcSheetUrl_(id, ':batchUpdate'), { requests: requests });
  var verify = nwcValues_(id, NWSV_TAB + '!A:G', 'FORMULA');
  if (nwsvDigest_(verify) !== nwsvDigest_(data)) throw new Error('Review readback differs');
  return gid;
}

// Compare the actual Docs paragraphs, including the links read by other tools. A
// repeated line can match only once. Never move a range across a table or an image.
function nwsvParagraphs_(body) {
  var rows = [], offset = 1;
  body.forEach(function (block) {
    if (block.sectionBreak && !rows.length) return;
    if (!block.paragraph) throw new Error('Unexpected handoff structure');
    var p = block.paragraph, style = (p.paragraphStyle || {}).namedStyleType, text = '', links = {};
    p.elements.forEach(function (e) {
      if (!e.textRun) throw new Error('Unexpected handoff element');
      var t = e.textRun, link = (t.textStyle || {}).link;
      text += t.content;
      if (t.content.replace(/\n$/, '')) links[link ? link.url || '?' : ''] = true;
    });
    rows.push({ start: offset, key: JSON.stringify([style, text.replace(/\n$/, ''), Object.keys(links).join('|')]) });
    offset += text.length;
  });
  return { rows: rows, end: offset };
}

// Unchanged paragraphs split the document into small edits. Build them from
// the bottom so every offset still addresses the revision we read (UTF-16).
function nwsvChanges_(old, next, end) {
  var positions = Object.create(null), anchors = [], after = -1;
  old.forEach(function (r, i) { (positions[r.key] || (positions[r.key] = [])).push(i); });
  next.forEach(function (r, i) {
    var matches = positions[JSON.stringify(r)] || [];
    for (var j = 0; j < matches.length; j++) {
      if (matches[j] <= after) continue;
      after = matches[j]; anchors.push([after, i]); break;
    }
  });
  var requests = [], a = old.length, b = next.length;
  anchors.unshift([-1, -1]);
  anchors.reverse().forEach(function (pair) {
    var i = pair[0] + 1, j = pair[1] + 1;
    if (i < a || j < b) {
      // Include the preceding newline except at the top. The final newline
      // belongs to Docs and must never be deleted.
      var top = !i, start = top ? 1 : (old[i] ? old[i].start : end) - 1;
      var stop = a < old.length ? old[a].start - (top ? 0 : 1) : end - 1;
      if (stop > start) requests.push({ deleteContentRange: { range: { startIndex: start, endIndex: stop } } });
      if (j < b) {
        var rows = next.slice(j, b), text = rows.map(function (r) { return r[1]; }).join('\n');
        var insert = (top ? '' : '\n') + text + (top && a < old.length ? '\n' : '');
        if (insert) requests.push({ insertText: { location: { index: start }, text: insert } });
        var at = start + (top ? 0 : 1), all = { startIndex: at, endIndex: at + text.length };
        if (text.length) {
          requests.push({ updateParagraphStyle: { range: all, paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: 'namedStyleType' } },
            { updateTextStyle: { range: all, textStyle: {}, fields: 'link' } });
        }
        rows.forEach(function (r) {
          var range = { startIndex: at, endIndex: at + r[1].length };
          at = range.endIndex + 1;
          if (!r[1]) return;
          if (r[0] === 'HEADING_1') requests.push({ updateParagraphStyle: { range: range, paragraphStyle: { namedStyleType: r[0] }, fields: 'namedStyleType' } });
          if (r[2]) requests.push({ updateTextStyle: { range: range, textStyle: { link: { url: r[2] } }, fields: 'link' } });
        });
      }
    }
    a = pair[0]; b = pair[1];
  });
  return requests;
}

// The companion can be added or removed independently. A conflict must never fall back to an unguarded write.
function nwsvHandoff_(id, parts) {
  var ready = nwiProp_('PRIVATE_REVIEW_READY');
  if (!ready) return false;
  if (ready !== id) throw new Error('Review handoff destination changed');
  if (!nwcIsLive_() || !id || id !== nwiProp_('HANDOFF_DOC_ID') || !parts.length) throw new Error('Check handoff destination');
  var url = 'https://docs.googleapis.com/v1/documents/' + encodeURIComponent(id);
  var doc = nwcFetch_(url + '?fields=revisionId,body/content(endIndex,sectionBreak,paragraph(paragraphStyle/namedStyleType,elements/textRun(content,textStyle/link)))');
  var body = doc.body && doc.body.content, end = body && body.length && body[body.length - 1].endIndex;
  if (!doc.revisionId || !end) throw new Error('Cannot verify handoff revision');
  var first = body.filter(function (x) { return x.paragraph; })[0], title = first && first.paragraph.elements.map(function (x) { return (x.textRun || {}).content || ''; }).join('');
  if (end > 2 && !/^Brief for /.test(title || '')) throw new Error('This is not the generated handoff');
  var old = nwsvParagraphs_(body), next = [];
  parts.forEach(function (p) {
    String(p[1] || '').replace(/[\u0000-\u0009\u000b-\u001f\ue000-\uf8ff]/g, ' ').split('\n').forEach(function (line) {
      next.push([p[0] === 'h' ? 'HEADING_1' : 'NORMAL_TEXT', line, /^https:\/\//i.test(p[2]) ? p[2] : '']);
    });
  });
  if (!next.some(function (r) { return r[1].trim(); })) throw new Error('Empty handoff');
  var requests = nwsvChanges_(old.end === end ? old.rows : [], next, end);
  if (requests.length) nwcPost_(url + ':batchUpdate', { writeControl: { requiredRevisionId: doc.revisionId }, requests: requests });
  return true;
}
