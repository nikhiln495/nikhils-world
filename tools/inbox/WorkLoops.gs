// Restricted outbound list. The only input to its writer is the current Ledger.
// No source quotes, model, answer reader, permissions changes or document creation.
var NWUL_MARK = 'LOOPS START BELOW THIS LINE';
function nwulFile_(f) {
  if (f.name === NWOP_WORK || f.id && f.id === nwiProp_('WORK_LOOPS_DOC_ID')) return true;
  var account = nwopNorm(nwiProp_('WORK_ACCOUNT'));
  return !!account && (f.owners || []).some(function (o) { return nwopNorm(o.emailAddress) === account; });
}
function nwulAccess_(id,account) {
  if (!/^[\w-]+$/.test(id) || !/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(account)) return false;
  // files.get returns the full permissions list for a My Drive file the
  // caller can share. Missing details must never imply private access.
  var f = nwdGet_('files/'+id+'?fields=id,name,mimeType,ownedByMe,owners(me,permissionId),driveId,trashed,shared,'+
    'permissions(id,type,role,emailAddress,deleted,pendingOwner,expirationTime)');
  if (f.id !== id || f.name !== NWOP_WORK || f.mimeType !== 'application/vnd.google-apps.document' ||
      f.ownedByMe !== true || f.shared !== true || f.trashed !== false || f.driveId ||
      !f.owners || f.owners.length !== 1 || f.owners[0].me !== true || !f.owners[0].permissionId ||
      !f.permissions || f.permissions.length !== 2) return false;
  var me = f.owners[0].permissionId;
  return f.permissions.every(function (p) { return p.type === 'user' && p.id && !p.deleted && !p.pendingOwner && !p.expirationTime; }) &&
    f.permissions.some(function (p) { return p.id === me && p.role === 'owner' && nwopNorm(p.emailAddress) !== account; }) &&
    f.permissions.some(function (p) { return p.id !== me && /^(reader|commenter|writer)$/.test(p.role) && nwopNorm(p.emailAddress) === account; });
}

// Strong evidence is needed to cross accounts. A generic word like "student"
// or a mention of a job in a conversation does not qualify.
function nwulWork_(r) {
  var tags = [r.Domain,r.Bucket,r.Trello_Board].map(function (v) {
    return String(v || '').replace(/\b(?:non[- ]?|not |personal )work\b|\bwork (?:out|in progress)\b/ig,'');
  }).join(' ');
  return nwcWorkRow_({Domain:tags}) || [r.Parent_Task,r.Step_Action].some(function (s) { return /^\s*work\s*:/i.test(s); });
}
// Build one sentence from a closed vocabulary. Never shorten free text by
// blacklisting sensitive words and copying whatever is left.
var NWUL_VERB = /^(?:draft|write|read|review|revise|edit|update|check|proofread|prepare|make|create|finish|complete|submit|send|share|file|print|publish|grade|mark|design|plan|organize|organise|schedule|confirm|compare|find|compile|summarize|summarise|format|finalize|finalise|upload|outline|collect|assemble|post|process|return|fill out|follow up on)$/;
var NWUL_OBJECT = /^(?:(?:the|a|an) )?(?:(?:draft|final|weekly|monthly|annual|new|next|midterm|project|course|class|lesson|meeting|committee|team|training|workshop|lecture|research|conference|seminar|program|application|exam|quiz|assessment|lab|reading|review|progress|status|activity|event|presentation|student|teaching) ){0,2}(?:agendas?|slides?|reports?|forms?|documents?|assignments?|presentations?|minutes|notes?|outlines?|materials?|worksheets?|syllabus|syllabi|rubrics?|papers?|plans?|lessons?|templates?|schedules?|spreadsheets?|files?|drafts?|abstracts?|proposals?|applications?|meetings?|exams?|quiz|quizzes|exercises?|questionnaires?|questions?|answers?|resources?|lists?|checklists?|summar(?:y|ies)|guides?|instructions?|announcements?|posters?|surveys?|feedback|data|tables?|records?|counts?|charts?|examples?|copies|handouts?|handbooks?|bibliograph(?:y|ies)|references?|curriculum|calendar|deadlines?|submissions?|discussions?|revisions?|tasks?|projects?)$/;
function nwulSentence_(text) {
  var parts = /^(fill out|follow up on|[a-z]+) (.+)$/.exec(text);
  if (!parts || !NWUL_VERB.test(parts[1]) || !NWUL_OBJECT.test(parts[2])) return '';
  return parts[1][0].toUpperCase()+parts[1].slice(1)+' '+parts[2]+'.';
}
function nwulTask_(r,day,today) {
  var meta = Object.keys(r).map(function (k) { return r[k]; }).join('\n');
  if (r.private || r.confidential || /(?:^|[^a-z])(?:private|confidential|union)(?![a-z])/i.test(meta) || !nwcEvidenceOk_(meta)) return null;
  // A general step such as "Submit the form" must not become a disguised
  // request about a restricted subject in the parent or first step.
  var context = [r.Parent_Task,r.First_Physical_Step].join('\n');
  if (/\b(?:health|medical|therapy|doctor|diagnosis|sick|leave|vacation|salary|pay|payroll|money|payment|cost|reimburse\w*|expenses?|budget|funding|travel|flight|trip|visa|hotel|location|address|whereabouts|ai|chat\s?gpt|gemini|claude|muse|copilot|tomo)\b|[$£€₹]/i.test(context)) return null;
  var action = String(r.Step_Action || '').trim() || String(r.Parent_Task || '').trim();
  if (/[\r\n]/.test(action)) return null;
  var text = nwopNorm(action).replace(/^(?:work|task)\s*:\s*/,'').replace(/^(?:please |can you |could you |i need to )/,'').replace(/[.?]$/,'');
  var due = nwcHandoffDue_(r.Deadline), urgent = /\burgent\b/i.test(String(r.Priority_Labels || '').replace(/\bnot urgent\b/ig,''));
  var at = Date.parse(day+'T00:00:00+05:30');
  // Only the owner's dated brief comments can supply a same-day override.
  // Never copy even part of a comment into the outgoing sentence.
  if (today && Number.isFinite(at)) {
    String(r.Comments || '').split('\n').forEach(function (s) {
      if (s.indexOf(today) !== 0) return;
      var line = /^\d\d?:\d\d [AP]M: (.+)$/.exec(s.slice(today.length));
      var flag = line && nwopUrgent(line[1],at);
      if (!flag) return;
      urgent = true;
      if (flag.time) due = {day:nwopDay(flag.until),time:flag.time.slice(11,16)};
    });
  }
  var time = /\s*[,.-]?\s+(?:i need (?:it|this) )?(?:by|before|due(?: at)?) (?:my )?(?:[01]?\d|2[0-3])(?::[0-5]\d)?\s*(?:[ap]m)?$/.exec(text);
  if (time) {
    var until = nwopTime(time[0],due ? due.day : day);
    if (!until || due && due.time && due.time !== nwopWhen(until).slice(11,16)) return null;
    due = {day:nwopDay(until),time:nwopWhen(until).slice(11,16)};
    text = text.slice(0,time.index); urgent = true;
  }
  text = text.replace(/^(?:urgent|asap)[: ,]+|[, -]+(?:urgent|asap|as soon as possible)$/g,function () { urgent = true; return ''; });
  var sentence = nwulSentence_(text);
  if (!sentence || r.Deadline && !due) return null;
  if (due && (!Number.isFinite(Date.parse(due.day)) || due.time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(due.time))) return null;
  return {sentence:sentence,urgent:urgent,due:due ? due.day+(due.time ? ' '+due.time+' IST' : '') : ''};
}
function nwulList_(L,now,status) {
  if (!L.rows.length || !['Done','Bucket','Domain','Parent_Task','Step_Action','Step_Num','Deadline','Comments'].every(function (h) {
    return L.head.filter(function (v) { return v === h; }).length === 1;
  })) throw Error('Ledger layout');
  var seen = Object.create(null), day = nwopDay(+now), today = nwiFmt_(now,'MMM d')+', ', jobs = [];
  L.rows.forEach(function (r) {
    if (nwcIsDone_(r) || /stale|dropped|done log/i.test(r.Bucket) || !nwulWork_(r)) return;
    var task = nwulTask_(r,day,today);
    if (!task) { status.held.push(r.row); return; }
    var key = nwcRowKey_(L,r), id = 'W-'+nwcHash_(key.trello || nwcKeyTag_(key),12);
    task.id = id; task.row = r.row;
    seen[id] = (seen[id] || 0)+1; jobs.push(task);
  });
  return jobs.filter(function (x) {
    if (seen[x.id] === 1) return true;
    status.held.push(x.row); return false;
  }).sort(function (a,b) {
    return Number(b.urgent)-Number(a.urgent) || (a.due || '9999').localeCompare(b.due || '9999') || a.id.localeCompare(b.id);
  }).map(function (x) {
    return (x.urgent ? 'URGENT | ' : '')+x.id+' | '+x.sentence+(x.due ? ' | '+x.due : '');
  });
}

// Compare the actual structured prefix, including nested table cells, links,
// paragraph styles and run styles. JSON object field order is insignificant.
function nwulStable_(o) {
  if (Array.isArray(o)) return o.map(nwulStable_);
  if (!o || typeof o !== 'object') return o;
  var out = {};
  Object.keys(o).sort().forEach(function (k) { out[k] = nwulStable_(o[k]); });
  return out;
}
function nwulLine_(p) {
  if (!p.paragraph) return null;
  var s = '';
  for (var e of p.paragraph.elements) {
    if (!e.textRun || (e.suggestedInsertionIds || []).length || (e.suggestedDeletionIds || []).length) return null;
    s += e.textRun.content;
  }
  return s;
}
function nwulRead_(id) {
  var raw = nwcFetch_(NWOP_API+id+'?includeTabsContent=true&fields=revisionId,tabs(tabId,childTabs(tabId),documentTab(body(content)))');
  if (!raw.revisionId || !raw.tabs || raw.tabs.length !== 1 || (raw.tabs[0].childTabs || []).length) throw Error('Layout');
  var tab = raw.tabs[0], body = tab.documentTab.body.content, marker = -1;
  body.forEach(function (p,i) {
    if (nwulLine_(p) !== NWUL_MARK+'\n') return;
    if (marker >= 0) throw Error('Duplicate divider');
    marker = i;
  });
  if (marker < 0 || !tab.tabId || body[marker].paragraph.bullet || body[marker].paragraph.elements.some(function (e) { return e.textRun.textStyle && e.textRun.textStyle.link; })) throw Error('Missing divider');
  var end = body[marker].endIndex, start = end, lines = [], ids = new Set();
  if (!Number.isInteger(end) || end !== body[marker].startIndex+NWUL_MARK.length+1) throw Error('Divider range');
  body.slice(marker+1).forEach(function (p) {
    var s = nwulLine_(p);
    if (!s || !/^[^\n]*\n$/.test(s) || p.startIndex !== end || p.endIndex !== end+s.length ||
        p.paragraph.bullet || (p.paragraph.positionedObjectIds || []).length || p.paragraph.elements.some(function (e) {
          return e.textRun.textStyle && (e.textRun.textStyle.link || e.textRun.textStyle.strikethrough);
        })) throw Error('Unexpected layout');
    end = p.endIndex;
    if (s === '\n' && !lines.length) { lines.push(''); return; }
    var m = /^(?:URGENT \| )?(W-[a-f0-9]{12}) \| ([A-Za-z ]+)\.(?: \| \d{4}-\d\d-\d\d(?: \d\d:\d\d IST)?)?\n$/.exec(s);
    if (!m || ids.has(m[1]) || nwulSentence_(m[2].toLowerCase()) !== m[2]+'.' || lines[0] === '') throw Error('Unrecognized list');
    ids.add(m[1]); lines.push(s.slice(0,-1));
  });
  return {rev:raw.revisionId,tab:tab.tabId,start:start,empty:!lines.length,text:lines.join('\n'),
    fixed:JSON.stringify(nwulStable_(body.slice(0,marker+1)))};
}
function nwulRun_(L,now) {
  if (!nwcIsLive_() || NWC.workLoops) return;
  var id = nwiProp_('WORK_LOOPS_DOC_ID') || '', account = nwopNorm(nwiProp_('WORK_ACCOUNT'));
  if (!id && !account) return;
  var status = NWC.workLoops = {doc:'',count:0,held:[],issue:'ledger'};
  try {
    var lines = nwulList_(L,now,status), text = lines.join('\n');
    status.issue = 'sharing';
    if (!nwulAccess_(id,account)) return;
    status.doc = id; status.issue = 'layout';
    var doc = nwulRead_(id);
    if (doc.text !== text) {
      // With no tail yet, insert a paragraph break just before the mandatory
      // final newline. Once present, never remove the divider's own newline.
      var batch = nwopWrite(doc,doc.start-(doc.empty ? 2 : 1),doc.text.length,(doc.empty ? '\n' : '')+text);
      batch.requests.forEach(function (r) {
        (r.insertText ? r.insertText.location : r.deleteContentRange.range).tabId = doc.tab;
      });
      status.issue = 'sharing';
      if (!nwulAccess_(id,account)) { status.doc = ''; return; }
      status.issue = 'write';
      nwcPost_(NWOP_API+id+':batchUpdate',batch);
      status.issue = 'verify';
      var check = nwulRead_(id);
      if (check.tab !== doc.tab || check.fixed !== doc.fixed || check.text !== text) return;
    }
    status.issue = ''; status.count = lines.length;
  } catch (_) { /* Report only a fixed category. Never log a document, address or API response. */ }
}

// Keep the link, warnings and held rows exclusively in the private log.
// Cache only its fingerprint so an unchanged hour needs no extra Sheet call.
function nwulSync_(L,now) {
  if (NWC.workLoops) return;
  try {
    nwulRun_(L || nwcLedger_(),now);
    var status = NWC.workLoops;
    if (!status) return;
    var text = JSON.stringify(status), cache = CacheService.getScriptCache();
    var key = 'work:status', slot = key+':'+nwcLogId_(), sig = nwcHash_(text,32);
    if (cache.get(slot) === sig && nwcStateIndex_()[key]) return;
    nwcStateText_(key,text);
    cache.put(slot,sig,21600);
  } catch (_) { NWC.notes.push('Check the restricted list and private log'); }
}
function nwulCount_(body,old) {
  var n = NWC.workLoops && !NWC.workLoops.issue ? NWC.workLoops.count : old && old.workCount;
  if (Number.isSafeInteger(n) && n >= 0) body.workCount = n;
  else if (NWC.workLoops) body.workCount = 0;
}
