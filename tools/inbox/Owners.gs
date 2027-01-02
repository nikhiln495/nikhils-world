// One owner for each open step, question and worry. This is a reading list in the
// private handoff. It grants no tool permission to act or contact anyone.
var NWO_NAMES = ['Claude', 'Gemini', 'Muse', 'ChatGPT', 'Tomo', 'Me'];
function nwoReady_() {
  return typeof nwcDriveStateRead_ === 'function' && typeof nwcDriveStateSave_ === 'function' &&
    typeof nwcEvidenceOk_ === 'function' && typeof nwcAiName_ === 'function';
}
var NWO_STATE = 'owners:open';

function nwoMustDo_(text) {
  var s = nwcNorm_(String(text || '').replace(NWC_LEAD_DATE, '')).replace(/^(?:chat ?gpt|tomo|gemini|claude|codex|duet|human|me)\s+/, '');
  if (/\b(?:only i can|in person|myself|my own decision|i (?:have|need) to decide)\b/.test(s)) return true;
  if (/^(?:find|research|prepare|plan|draft|help|write|explain|look up|compare|check if|how|is it|what|when)\b/.test(s)) return false;
  return /^(?:(?:please|personally|i have to|i need to|i must|i will|remember to) )?(?:pay|buy|order|sign|approve|decide|choose|pick|vote|confirm|consent|accept|reject|submit|transfer|book|cancel|attend|visit|drive|go|take|bring|deliver|collect|call|phone|ask|answer|send|reply|email|mail|text|message|tell|talk|see|meet|walk|run|exercise|eat|drink|cook|sleep|rest|wash|water|sweep|clean|wear|rehearse|practice|practise|fill|pack|drop off|show up|hand in)\b/.test(s);
}
function nwoRead_() {
  var row = nwcStateIndex_()[NWO_STATE];
  if (!row) return { items: {}, links: {}, overrides: {} };
  // Never discard an unreadable set of overrides or pending writes.
  var text = (nwcValues_(nwcLogId_(), 'State!E' + row + ':E' + row)[0] || [])[0];
  var v = JSON.parse(nwcDriveStateRead_(row, text));
  if (!v.items || !v.links || !v.overrides) throw new Error('Cannot read the previous owner list');
  return v;
}
function nwoSave_(state) { nwcDriveStateSave_(NWO_STATE, JSON.stringify(state)); }
function nwoTaskItems_(L) {
  var items = [], skip = String(nwiProp_('HANDOFF_SKIP') || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  L.rows.forEach(function (r) {
    var area = [r.Domain, r.Bucket].join(' ').toLowerCase();
    var name = String(r.Parent_Task || '').trim(), step = String(r.Step_Action || '').trim();
    if (!name || nwcIsDone_(r) || /stale|dropped|done log/i.test(r.Bucket) ||
        skip.some(function (s) { return area.indexOf(s) >= 0; }) ||
        !nwcEvidenceOk_([name, step, r.First_Physical_Step, r.Comments].join('\n'))) return;
    var work = nwcWorkNamed_(r) || nwcWorkText_(r.First_Physical_Step) || typeof nwulWork_ === 'function' && nwulWork_(r);
    var text = name + (step && nwcNorm_(name) !== nwcNorm_(step) ? ' — ' + step : '');
    if (!work && typeof nwqSafe_ === 'function' && !nwqSafe_(text)) return;
    var source = text + '\n' + (r.Comments || '');
    var question = !work && typeof nwqShopping_ === 'function' && typeof nwqQuestion_ === 'function' &&
      nwqShopping_(source) && nwqQuestion_(source);
    var key = nwcKeyTag_(nwcRowKey_(L, r));
    items.push({ id: 'row:' + key, kind: 'task', text: work ? 'Work task, Ledger row ' + r.row : question || nwcHandoffClean_(text),
      row: r, work: work, personal: nwoMustDo_(step || name), owner: nwcAiName_(r.AI_Queue), change: [r.Deadline, r.Bucket, r.First_Physical_Step, r.AI_Queue] });
  });
  return items;
}
function nwoItems_(L, now, brief) {
  var all = nwoTaskItems_(L);
  if (typeof nwqOpen_ === 'function') all = all.concat(nwqOpen_(now, brief));
  if (NWC.loops) all = all.concat(NWC.loops.dump.map(function (x) { return Object.assign({},x); }));
  var ids = Object.create(null), words = Object.create(null);
  all.forEach(function (x) {
    if (!x || !x.id || !nwcEvidenceOk_(x.text)) return;
    var k = x.text.toLowerCase().trim().replace(/\s+/g, ' ');
    if (ids[x.id]) { ids[x.id].ambiguous = true; return; }
    if (words[k] && !x.row) {
      if (x.link && !words[k].link) words[k].link = x.link;
      return;
    }
    words[k] = x;
    x.work = !!(nwopWorkItem(x) || nwcWorkText_(x.text));
    if (x.work && !x.row) x.text = 'Work ' + x.kind + ' (private log ' + nwcHash_(x.id) + ')';
    x.personal = !!(x.personal || !x.row && nwoMustDo_(x.text));
    x.sig = nwcHash_(JSON.stringify([x.id, x.text, x.kind, x.owner, x.work, x.personal, x.change]), 24);
    ids[x.id] = x;
  });
  return Object.keys(ids).map(function (k) { return ids[k]; });
}
// No model, waiting batch or deadline gate. Respect corrections and leave
// all real-world actions with the owner of the account.
function nwoAssign_(state, items) {
  var next = {}, now = Date.now(), end = nwiProp_('CHATGPT_UNTIL') || '';
  var valid = /^\d{4}-\d\d-\d\d$/.test(end) && end >= nwopDay(now) && Number.isFinite(Date.parse(end));
  items.forEach(function (x) {
    var old = state.items[x.id], pick = nwopPlan_(x,state.overrides[x.id],valid);
    x.at = x.at || old && old.at || NWC.timing || now;
    x.pick = pick;
    nwopRoute_(x,pick);
    var same = old && x.sig === old.sig && old.owner === pick.owner;
    x.changed = same ? old.changed || 0 : now;
    next[x.id] = {sig:x.sig, row:x.row ? x.row.row : undefined, owner:pick.owner, why:pick.why,
      ai:pick.ai, me:pick.me, kind:x.kind, retry:false, changed:x.changed, at:x.at};
    if (old) next[x.id].before = same ? old.before : old.owner;
  });
  state.items = next;
}

// Only an exact name or an unambiguous job number is an address. A sentence in
// the body that happens to mention another task is never used for matching.
function nwoJob_(t) {
  var m = /\bjob\s*#?\s*(\d+[a-z]?)\b/i.exec(t);
  return m ? 'Job ' + m[1].toUpperCase() : '';
}
function nwoMatch_(items, doc) {
  var names = [doc.target].concat(doc.targets || []).filter(nwcEvidenceOk_);
  var norm = function (s) { return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); };
  var labels = names.map(norm).filter(Boolean), jobs = names.map(nwoJob_).filter(Boolean);
  var exact = [], related = [];
  items.forEach(function (x) {
    if (x.work || x.ambiguous) return;
    var options = x.row ? [x.row.Parent_Task, x.row.Step_Action, x.text] : [x.text];
    if (options.some(function (t) { return labels.indexOf(norm(t)) >= 0; })) exact.push(x);
    else if (options.some(function (t) { return jobs.indexOf(nwoJob_(t)) >= 0; })) related.push(x);
  });
  var hits = exact.length ? exact : related;
  if (hits.length === 1) return hits[0];
  if (!hits.length && jobs.length && jobs.every(function (j) { return j === jobs[0]; })) return { id:'job:' + jobs[0], text: jobs[0] };
  return null;
}
function nwoReceipt_(doc) {
  if (!/^[\w-]+$/.test(doc.id) || doc.link !== 'https://docs.google.com/document/d/' + doc.id + '/edit' ||
      !/^\d{4}-\d\d-\d\d$/.test(doc.date) || ['Claude','Claude Code','Gemini','ChatGPT','Tomo','Codex','Copilot','NotebookLM','Perplexity','Grok','Duet','Dot','Thing 1','AI'].indexOf(doc.tool) < 0) return '';
  var d = new Date(doc.date + 'T12:00:00Z');
  if (!isFinite(d.getTime()) || d.toISOString().slice(0,10) !== doc.date) return '';
  return 'answered by ' + doc.tool + ', ' + Utilities.formatDate(d,'UTC','MMM d') + ' · ' + doc.link;
}
// Store an intent before touching Comments. Retry by presence of our exact line.
// A deletion or edit after a successful write is his refusal and lasts across scans.
function nwoSync_(L, state, items) {
  var docs = typeof nwdAiAnswers_ === 'function' ? nwdAiAnswers_() : [], open = {}, notes = [], rows = {};
  L.rows.forEach(function (r) {
    var id = 'row:' + nwcKeyTag_(nwcRowKey_(L, r));
    rows[id] = id in rows ? null : r;
  });
  docs.forEach(function (doc) {
    var line = nwoReceipt_(doc), x = line && nwoMatch_(items, doc);
    if (!x) return;
    var k = 'doc:' + doc.id, old = state.links[k];
    if (old && old.off) return;
    if (old && old.item !== x.id) return; // remove the earlier link first
    if (!old) old = state.links[k] = { item:x.id, note:'', source:doc.id };
    open[k] = { x:x, line:line, doc:doc };
  });
  Object.keys(state.links).forEach(function (k) {
    var stored = state.links[k], entry = open[k], r = rows[stored.item];
    var writable = r && nwcWritable_(L,'Comments') && !nwcIsDone_(r);
    var desired = entry && !stored.off ? entry.line : '';
    if (!entry && !stored.off && r && nwcIsDone_(r)) return;
    if (writable) {
      var comments = String(r.Comments || ''), lines = comments ? comments.split('\n') : [];
      var was = lines.indexOf(stored.note);
      if (stored.note && was < 0 && !(stored.pending && lines.indexOf(stored.pending) >= 0) && !stored.removing) {
        stored.off = true; stored.note = ''; return;
      }
      if (stored.note !== desired || stored.pending || stored.removing) {
        var next = lines.slice();
        if (was >= 0 && stored.note) next.splice(was,1);
        if (desired && next.indexOf(desired) < 0) next.push(desired);
        if (comments !== next.join('\n')) {
          stored.pending = desired; stored.removing = !desired;
          nwoSave_(state);
          if (nwcSetCells_(L,[{ col:'Comments', row:r.row, value:next.join('\n') }]) !== 1) throw new Error('Answer link waits for a fresh Ledger row');
        }
      }
    }
    if (!desired && !stored.off) { delete state.links[k]; return; }
    delete stored.pending; delete stored.removing;
    stored.note = writable ? desired : '';
    if (desired) {
      stored.receipt = desired;
      notes.push({ item: entry.x, doc: entry.doc, line:desired });
    }
  });
  return notes;
}
function nwoPage_(items, answers) {
  var groups = {}, parts = [], answered = {};
  NWO_NAMES.forEach(function (n) { groups[n] = []; });
  answers.forEach(function (a) {
    answered[a.item.id] = true;
    var line = String(a.doc.line || '').replace(/\s+/g,' ').trim();
    if (line && nwcEvidenceOk_(line) && !nwcWorkText_(line)) groups.Claude.push(nwcHandoffClean_(line) + ' · ' + a.doc.link);
  });
  var more = false;
  items.slice().sort(function (a,b) { return (a.due || Infinity)-(b.due || Infinity) || Number(b.owner === b.pick.owner)-Number(a.owner === a.pick.owner) || Number(b.pick.direct)-Number(a.pick.direct) || b.changed-a.changed; }).forEach(function (x) {
    var name = x.pick.owner;
    if (nwopWorkItem(x) || name === 'UAF Gemini' || answered[x.id] || x.answered || !name || x.quiet && name === 'Me') return;
    if (name === 'Me' && !(x.due <= Date.now()+86400000 || x.changed > Date.now()-86400000) ||
        groups[name].length >= (name === 'Me' ? 12 : NWC.loops ? 3 : 12)) { more = true; return; }
    groups[name].push(x.text.replace(/\s+/g,' ').trim());
  });
  NWO_NAMES.forEach(function (name) {
    if (!groups[name].length) return;
    parts.push(['h',name === 'Me' ? 'For me' : 'For ' + name]);
    groups[name].forEach(function (line) { parts.push(['p',line]); });
  });
  if (more) parts.push(['p','More · https://docs.google.com/spreadsheets/d/'+nwcLedgerId_()+'/edit · '+NWC_APP_URL]);
  if (NWC.loops) parts.push(['p','Open loops · '+nwopUrl_(NWC.loops.queue)]);
  if (answers.length) parts.push(['h','Answers']);
  answers.forEach(function (a) { parts.push(['p',a.item.text + ' — ' + a.line]); });
  return parts;
}
// Publish before late work can use the handoff allowance. Reuse the prior
// owner choices and last brief with the newly scanned inputs. Only the
// normal handoff saves owners, updates Ledger links and renders the page.
function nwoQueueEarly_() {
  if (!NWC.loops || !nwcIsLive_() || !nwoReady_()) return;
  var L = nwcLedger_(), saved = NWC.loops.owners = nwoRead_();
  var items = nwoItems_(L,new Date(),null);
  nwoAssign_({items:saved.items,overrides:saved.overrides},items);
  nwopWriteJobs_(L,items);
}
function nwoRun_(L, now, brief) {
  if (!nwcIsLive_() || !nwcLogId_() || !NWC.timing || !nwoReady_()) return [];
  if (NWC.ownerPage) return NWC.ownerPage;
  NWC.ownerPage = [];
  var state = NWC.loops && NWC.loops.owners || nwoRead_(), before = JSON.stringify(state), items = nwoItems_(L, now, brief);
  nwoAssign_(state, items);
  // Preserve corrections before the optional answer writes.
  var choices = JSON.stringify(state);
  if (choices !== before) nwoSave_(state);
  var notes = nwoSync_(L, state, items);
  nwopPublish_(L,state,items);
  if (JSON.stringify(state) !== choices) nwoSave_(state);
  NWC.ownerPage = nwoPage_(items, notes);
  return NWC.ownerPage;
}
// By hand. Owners are private and editable without changing protected Ledger
// cells. A refused automatic assignment stays with him until he chooses again.
function ownersShow() {
  return nwgByHand_(function () {
    var s = nwoRead_();
    return Object.keys(s.items).map(function (id) {
      var x = s.items[id];
      return id + ' · ' + (x.row ? 'Ledger row ' + x.row : x.kind) + ' · ' + x.owner + ' · ' + x.why;
    }).join('\n');
  });
}
function ownerSet(id, tool) {
  return nwgByHand_(function () {
    if (!nwcIsLive_()) return 'Dry run';
    var s = nwoRead_(), x = s.items[id];
    if (!x || NWO_NAMES.indexOf(tool) < 0) return 'Choose a current item and one owner';
    if (x.owner === 'UAF Gemini') return 'Work items stay on the restricted list';
    if (s.overrides[id] === tool) return 'Already chosen';
    x.before = s.overrides[id] || x.owner;
    s.overrides[id] = tool;
    nwoSave_(s);
    return 'Choice saved for the next run. Work and personal actions keep their restrictions.';
  });
}
function ownerUndo(id) {
  return nwgByHand_(function () {
    if (!nwcIsLive_()) return 'Dry run';
    var s = nwoRead_(), x = s.items[id];
    if (!x) return 'No current item';
    if (x.owner === 'UAF Gemini') return 'Work items stay on the restricted list';
    s.overrides[id] = x.before && x.before !== 'UAF Gemini' ? x.before : 'Me';
    nwoSave_(s);
    return 'Previous owner restored for the next run';
  });
}
function answerUndo(id) {
  return nwgByHand_(function () {
    if (!nwcIsLive_()) return 'Dry run';
    var s = nwoRead_(), x = s.links['doc:' + id];
    if (!x) return 'No matching answer';
    x.off = true; nwoSave_(s);
    return 'Answer withdrawn for the next run. The source Doc stays intact.';
  });
}
