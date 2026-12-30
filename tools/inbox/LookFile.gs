// One verified find in the look back. Use only his own words here. Source
// links, titles, the sheet's paraphrase and the log stay out of the app.
// Include the signature of what was written in the write itself. A stop
// before the receipt was saved mustn't make a later edit look like ours.
function nvfResult_(status, reason, where) {
  return { status: status, reason: reason, where: where || {} };
}
function nvfLedger_(f) { return f.kind === 'task' || f.kind === 'done'; }
function nvfTag_(f) { return '[' + f.id + '] '; }
function nvfRowSig_(row) {
  var values = [];
  Object.keys(row).sort().forEach(function (k) {
    var v = nwcShown_(row[k]);
    if (k === 'row' || NWC.formulaCols[k] || v === '') return;
    if (k === 'Comments') v = v.replace(/^\[look:[^\]]+\] [a-f0-9]{20} /, '');
    values.push([k, v]);
  });
  return nwcHash_(JSON.stringify(values), 20);
}
function nvfRows_(L, f) {
  return L.rows.filter(function (r) { return String(r.Comments || '').indexOf(nvfTag_(f)) === 0; });
}
function nvfReceipt_(f, r) {
  var sig = String(r.Comments).slice(nvfTag_(f).length, nvfTag_(f).length + 20);
  return nvfResult_('filed', nwcIsDone_(r) ? 'Done Log' : 'Ledger', {
    ledger: { id: f.id, rows: [r.row], sig: sig, name: nwcHash_(r.Parent_Task, 20) }
  });
}
function nvfAppend_(f) {
  var L = nwcLedgerNow_(), done = f.kind === 'done' || !f.open;
  var title = nwcClip_(String(f.words).replace(/\s+/g, ' ').trim(), 180);
  if (L.rows.some(function (r) {
    return [r.Parent_Task, r.Step_Action].some(function (v) { return v && nwcNorm_(v) === nwcNorm_(title); });
  })) return nvfResult_('there', 'already in the Ledger');
  var row = {
    Parent_Task: title, Step_Num: nwcStepValue_(nwcLedgerStyle_(L), 1), Step_Action: title,
    Bucket: done ? nwcBucketList_(L).done || 'Done Log' : nwcHomeBucket_(L, '', false, title) || 'Inbox',
    Comments: f.day + (f.time ? ' ' + f.time : '') + ' “' + f.words + '” (look back, ' + f.score + '% sure)'
  };
  if (done) { row.Done = true; row.Completed_At = f.day + (f.time ? ' ' + f.time : ''); }
  if (Object.keys(row).some(function (k) { return !nwcWritable_(L, k); })) return nvfResult_('out', 'missing or formula Ledger column');
  row.Comments = nvfTag_(f) + nvfRowSig_(row) + ' ' + row.Comments;
  // Append only. In particular don't mark a current task done, advance its
  // deadline, add today's mark to the brief or copy anything to today's Doc.
  nwcBeforeWrite_();
  try { nwcAppendRows_(L, [row]); }
  catch (e) { NWC.ledger = null; throw e; }
  var at = nwcAddedRows_(L, [{ task: title, step: row.Step_Num, action: title }], Math.max(2, L.lastRow - 4));
  if (!at) {
    NWC.ledger = null;
    var found = nvfRecover_(f);
    if (!found) throw new Error('Cannot confirm the new look back row.');
    return found;
  }
  var saved = { row: at[0] };
  L.head.forEach(function (k) { if (k) saved[k] = nwcShown_(row[k]); });
  L.lastRow = Math.max(L.lastRow, at[0]); L.rows.push(saved);
  return nvfReceipt_(f, saved);
}
function nvfUndoRow_(f, w) {
  if (!w || w.id !== f.id) return false;
  var L = nwcReadLedger_(), hits = nvfRows_(L, f);
  if (!hits.length) {
    // A cleared comment alone is an edit. Never use the old row number
    // or a similar task as authority to remove a row.
    return !L.rows.some(function (r) { return nwcHash_(r.Parent_Task, 20) === w.name; });
  }
  var row = hits[0];
  if (hits.length !== 1 || row.Comments.indexOf(nvfTag_(f) + w.sig + ' ') !== 0 || nvfRowSig_(row) !== w.sig) return false;
  var cols = ['Parent_Task', 'Step_Num', 'Step_Action', 'Bucket', 'Comments'];
  if (nwcIsDone_(row)) cols.push('Done', 'Completed_At');
  if (cols.some(function (k) { return !nwcWritable_(L, k); })) return false;
  var cells = cols.map(function (k) { return { col: k, row: row.row, value: k === 'Done' ? false : '' }; });
  try { return nwcSetCells_(L, cells) === cells.length; }
  finally { NWC.ledger = null; }
}

function nvfTarget_(f) {
  var d = f.day.replace(/-/g, '_'), m = d.slice(0, 7), key, prefix;
  switch (f.kind) {
    case 'joy': case 'win': case 'challenge': key = 'practice:joy:' + m; prefix = 'joy_'; break;
    case 'went_wrong': key = 'practice:wrong:' + m; prefix = 'w_'; break;
    case 'prediction': case 'rep': key = 'practice:log:' + d; prefix = 'e_'; break;
    case 'worry': case 'question': key = 'dump:captures:' + m; prefix = 'd_'; break;
    case 'note': case 'outcome': key = 'notes:' + d; prefix = 'note_'; break;
    default: return null;
  }
  var notes = prefix === 'note_';
  return { key: key, prefix: prefix + 'look_' + nwcHash_(f.id, 20) + '_', field: notes ? 'notes' : 'entries',
    empty: notes ? { date: f.day, notes: [] } : prefix === 'e_' ? { date: f.day, entries: [] } : { month: m, entries: [] } };
}
function nvfPractice_(words) {
  if (nwiRepGuard_(words) || /\b(?:did(?:n['’]t| not)|could(?:n['’]t| not)|never|skipped|forgot to)\b/i.test(words)) return '';
  var text = ' ' + nwcNorm_(words) + ' ', book = nwcFsGet_('practice:playbook');
  var hits = nwaLive_(book && book.practices).filter(function (p) {
    return p.id && p.name && !/^(?:reference|retired|not-working)$/.test(p.status) &&
      [p.name, p.id].some(function (v) { var k = nwcNorm_(v); return k.length >= 3 && text.indexOf(' ' + k + ' ') >= 0; });
  });
  return hits.length === 1 ? hits[0].id : '';
}
function nvfEntrySig_(entry) {
  var value = {};
  Object.keys(entry).sort().forEach(function (k) { if (k !== 'id') value[k] = entry[k]; });
  return nwcHash_(JSON.stringify(value), 20);
}
function nvfEntry_(f, target) {
  var e = { at: f.when.toISOString(), u: Date.now(), device: NWC_DEVICE };
  var label = 'Look back, row ' + f.n;
  if (target.field === 'notes') {
    // No prediction identifier is supplied. A dated outcome is still his
    // account of that day, never proof for an arbitrarily chosen prediction.
    e.text = f.words; e.tab = 'practice'; e.screen = f.kind === 'outcome' ? 'Outcome · ' + label : label;
  } else if (f.kind === 'worry' || f.kind === 'question') {
    // Already in its source. Don't queue the capture for another delivery
    // to the Brain Dump, or let an edit change a paragraph in a source Doc.
    e.text = f.words; e.day = f.day; e.tag = f.kind === 'worry' ? 'worry:' : 'note:';
    e.status = 'sent'; e.docKeep = true; e.source = 'look-back';
    if (f.kind === 'worry') e.taskSplit = 'one';
  } else {
    e.time = f.time || ''; e.source = 'look-back';
    e.consolidator = { id: f.id, source: label, quote: f.words };
    if (f.kind === 'prediction') {
      e.practiceId = 'prediction-log'; e.prediction = f.words; e.predictionSourceId = f.id;
    } else if (f.kind === 'rep') {
      e.practiceId = nvfPractice_(f.words);
      if (!e.practiceId) return null;
      e.note = f.words;
    } else {
      e.what = f.words; e.who = [];
      if (f.kind === 'went_wrong') { e.did = ''; e.part = ''; }
      else {
        e.facets = [f.kind]; e.approx = !f.time;
        if (f.kind === 'win') e.win = true;
        if (f.kind === 'challenge') e.kind = 'challenge';
      }
    }
  }
  e.id = target.prefix + nvfEntrySig_(e);
  return e;
}
function nvfAppReceipt_(target, e) {
  var labels = { 'practice:joy': 'Joys, wins and challenges', 'practice:wrong': 'Went wrong',
    'practice:log': 'Practice log', 'dump:captures': 'Brain Dump', notes: 'Notes' };
  return nvfResult_('filed', labels[target.key.slice(0, target.key.lastIndexOf(':'))], { fs: { key: target.key, id: e.id } });
}
function nvfMatch_(list, target) {
  return nwaArr_(list).filter(function (e) { return e && String(e.id || '').indexOf(target.prefix) === 0; });
}
function nvfRecover_(f) {
  if (nvfLedger_(f)) {
    var hits = nvfRows_(nwcLedgerNow_(), f);
    return hits.length === 1 ? nvfReceipt_(f, hits[0]) : null;
  }
  var target = nvfTarget_(f);
  if (!target) return null;
  var list = (nwcFsGet_(target.key) || {})[target.field] || [], saved = nvfMatch_(list, target);
  return saved.length === 1 && !saved[0].deleted ? nvfAppReceipt_(target, saved[0]) : null;
}
function nvfSame_(list, f, exactOnly, related) {
  var same = '', quote = nwcNorm_(f.words), line = nwcNorm_(f.line);
  var details = /\b(?:\d+|no|never|not|don['’]t|didn['’]t|cancelled)\b/g;
  var numbers = String(quote.match(details));
  nwaArr_(list).some(function (e) {
    if (!e) return false;
    // Only the intact original imported by this batch is known to be a distinct linked label.
    // A later edit, tombstone or unrelated entry still gets the usual duplicate checks.
    var prefix = String(e.id || '').slice(0, -20);
    if (related && related[prefix] && !e.deleted && prefix + nvfEntrySig_(e) === e.id) return false;
    var words = nwcEntryTexts_(e).concat([e.note, e.text, e.myNote, e.outcome, nwiSortStepNote_(e, 3)]).filter(Boolean);
    var exact = words.some(function (s) {
      var k = nwcNorm_(s);
      return s === f.words || k && (k === quote || k === line && String(k.match(details)) === numbers);
    });
    if (!exact && (exactOnly || !quote || !nwcDupKind_(words.filter(function (s) {
      return String(nwcNorm_(s).match(details)) === numbers;
    }).map(function (s) { return { what: s }; }), f.words))) return false;
    // Monthly lists can contain a separate occurrence on a different day.
    var at = nwaMs_(e.happenedAt || e.at), day = at ? nwcDay_(new Date(at)) : e.day;
    if (day && day !== f.day) return false;
    same = exact ? 'exact' : 'fuzzy';
    return exact;
  });
  return same;
}
// A find may already be in the app under another label, with no log row
// (for example a note he saved by hand). These documents are cached per run.
function nvfInApp_(f, related) {
  var d = f.day.replace(/-/g, '_'), m = d.slice(0, 7);
  return ['practice:joy:' + m, 'practice:wrong:' + m, 'dump:captures:' + m, 'practice:log:' + d, 'notes:' + d].some(function (key) {
    var doc = nwcFsGet_(key);
    return doc && nvfSame_(doc.entries || doc.notes || [], f, true, related) === 'exact';
  });
}
// A permanent refusal by the shared writer (unknown document layout, size
// limit) must not stall the rest of the batch. Leave network failures pending.
function nvfWrite_(key, empty, apply) {
  try { nwcFsWrite_(key, empty, apply); return true; }
  catch (e) { if (e.permanentWrite) return false; throw e; }
}
function nvfFile_(f, related) {
  if (!nwcIsLive_()) return nvfResult_('out', 'dry run');
  var found = nvfRecover_(f);
  if (found) return found;
  if ((f.kind === 'done' || f.kind === 'task' && f.open !== true) &&
      (f.open !== false || !nvbFinishedTask_(f.words, f.kind === 'done'))) return nvfResult_('out', 'completion not confirmed');
  if (nvfInApp_(f, related)) return nvfResult_('there', 'already in the app');
  if (nvfLedger_(f)) return nvfAppend_(f);
  var target = nvfTarget_(f);
  if (!target) return nvfResult_('out', 'unknown destination');
  var entry = nvfEntry_(f, target), result;
  if (!entry) return nvfResult_('out', 'no single practice in his words');
  // Check the live destination inside the conditional write. It may have
  // changed since the preview or between the two attempts at a save.
  var ok = nvfWrite_(target.key, target.empty, function (v) {
    var list = v[target.field], hits = nvfMatch_(list, target);
    if (hits.length) {
      result = hits.length === 1 && !hits[0].deleted ? nvfAppReceipt_(target, hits[0]) : nvfResult_('there', 'already filed or removed');
      return 0;
    }
    var same = nvfSame_(list, f, false, related);
    if (same) {
      result = same === 'exact' ? nvfResult_('there', 'already in the app') : nvfResult_('out', 'too similar to an app entry');
      return 0;
    }
    list.push(entry);
    result = nvfAppReceipt_(target, entry);
    return 1;
  });
  return ok ? result : nvfResult_('out', 'cannot safely update the app document');
}
function nvfUndo_(f, where) {
  if (!where || !nwcIsLive_()) return false;
  if (nvfLedger_(f)) return nvfUndoRow_(f, where.ledger);
  var w = where.fs, target = nvfTarget_(f), removed = true;
  if (!target || !w || w.key !== target.key || String(w.id).indexOf(target.prefix) !== 0) return false;
  var ok = nvfWrite_(target.key, null, function (v) {
    var list = v[target.field], hits = nvfMatch_(list, target), e = hits[0];
    removed = true;
    if (!e || hits.length === 1 && e.deleted) return 0;
    if (hits.length !== 1 || e.id !== w.id || target.prefix + nvfEntrySig_(e) !== e.id) { removed = false; return 0; }
    // The tombstone wins against an offline copy. Drop the imported words.
    list[list.indexOf(e)] = { id: e.id, deleted: true, deletedAt: new Date().toISOString(), u: Math.max(Date.now(), e.u + 1) };
    return 1;
  });
  return ok && removed;
}
