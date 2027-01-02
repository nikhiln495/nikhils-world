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

// The outbound list needs an explicit work label. Keep the broader privacy
// check for excluding possible work from the personal list.
function nwulEligible_(r) {
  return [r.Domain,r.Bucket].some(function (v) {
    return /\bwork\b/i.test(String(v || '').replace(/\b(?:non[- ]?|not |personal )work\b|\bwork (?:out|in progress)\b/ig,''));
  }) || /^\s*work\s*:/i.test(r.Step_Action || '');
}
function nwulWork_(r) {
  return nwulEligible_(r) || nwcWorkRow_({Domain:r.Trello_Board}) || /^\s*work\s*:/i.test(r.Parent_Task || '');
}
function nwulSensitive_(r) {
  var text = [r.Parent_Task,r.Step_Action,r.First_Physical_Step].join('\n').normalize('NFKC').replace(/[_‐‑–—-]+/g,' ');
  var tags = [r.Domain,r.Bucket,r.Priority_Labels,r.Tags,r.Status_Flags].join('\n');
  var notes = [r.My_Notes,r.Comments].join('\n');
  return r.private || r.confidential || /\b(?:private|confidential)\b/i.test(text+'\n'+tags) ||
    /(?:#(?:private|confidential)\b|\b(?:private|confidential)\s*:)/i.test(notes) ||
    /\b(?:health\w*|medical|therapy|doctor|diagnos\w*|sick\w*|illness|medication|mental|hospital|pain|stress\w*|anxi\w*|worr(?:y|ied|ies)|nervous|angry|anger|sad|happy|upset|afraid|fear\w*|frustrat\w*|overwhelmed|feel(?:s|ing|ings)?|felt|emotion\w*)\b/i.test(text) ||
    /\b(?:pay(?:s|check|roll|ments?|ing)?|paid|salar\w*|wages?|raises?|compensation|benefits?|leave|vacation|pto|time\s*sheets?|hr|human resources|unions?|money|cash|costs?|reimburse\w*|expenses?|budget\w*|funding|invoices?|dollars?|rupees?)\b|[$£€₹]/i.test(text) ||
    /\b(?:travel\w*|flights?|trips?|visa|hotels?|india|indian|time\s*zones?|ist|utc|gmt|remote work\w*|work(?:ing)? remotely|telework\w*|wfh|home)\b/i.test(text) ||
    /\b(?:claude|chat\s?gpt|gpt|gemini|muse|tomo|copilot|codex|perplexity|grok|notebook\s?lm|openai|anthropic|deepseek|duet)\b/i.test(text);
}
function nwulSentence_(r) {
  var parent = String(r.Parent_Task || '').trim(), step = String(r.Step_Action || '').trim().split(/[\r\n]/)[0];
  // Keep the closing punctuation and common titles before a name.
  var stop = /[.!?。！？]+["'”’)]*(?=\s|$)/g, m;
  while ((m = stop.exec(step))) {
    if (m[0] === '.' && /\b(?:dr|mr|mrs|ms|prof|sr|jr|e\.g|i\.e)$/i.test(step.slice(0,m.index))) continue;
    step = step.slice(0,stop.lastIndex); break;
  }
  var line = [parent,step === parent ? '' : step].filter(Boolean).join(' — ')
    .replace(/[\x00-\x1f\u2028\u2029\ue000-\uf8ff]/g,' ').replace(/\|/g,'｜');
  return Array.from(line).slice(0,160).join('').trim();
}
function nwulTask_(r,day,today) {
  if (nwulSensitive_(r)) return null;
  var sentence = nwulSentence_(r);
  if (!sentence) return null;
  var text = String(r.Step_Action || '').trim();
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
  var until = nwopTime(text,due ? due.day : day);
  if (until && /\b(?:by|before|due)\b/i.test(text)) {
    urgent = true;
    if (!due || !due.time) due = {day:nwopDay(until),time:nwopWhen(until).slice(11,16)};
  }
  if (/\b(?:asap|as soon as possible|urgent)\b/i.test(text.replace(/\bnot urgent\b/ig,''))) urgent = true;
  if (due && (!Number.isFinite(Date.parse(due.day)) || due.time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(due.time))) due = null;
  return {sentence:sentence,urgent:urgent,due:due ? due.day+(due.time ? ' '+due.time+' IST' : '') : ''};
}
function nwulList_(L,now,status) {
  if (!L.rows.length || !['Done','Bucket','Domain','Parent_Task','Step_Action','Step_Num','Deadline','Comments'].every(function (h) {
    return L.head.filter(function (v) { return v === h; }).length === 1;
  })) throw Error('Ledger layout');
  var seen = Object.create(null), day = nwopDay(+now), today = nwiFmt_(now,'MMM d')+', ', jobs = [];
  L.rows.forEach(function (r) {
    if (nwcIsDone_(r) || /stale|dropped|done log/i.test(r.Bucket) || !nwulEligible_(r)) return;
    var deadline = nwcHandoffDue_(r.Deadline);
    if (deadline && nwcHandoffDays_(deadline.day,day) < -14) return;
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
  var raw = nwcFetch_(NWOP_API+id+'?includeTabsContent=true&fields=revisionId,tabs(tabProperties(tabId),childTabs(tabProperties(tabId)),documentTab(body(content)))');
  if (!raw.revisionId || !raw.tabs || raw.tabs.length !== 1 || (raw.tabs[0].childTabs || []).length) throw Error('Layout');
  var tab = raw.tabs[0], body = tab.documentTab.body.content, marker = -1;
  body.forEach(function (p,i) {
    if (nwulLine_(p) !== NWUL_MARK+'\n') return;
    if (marker >= 0) throw Error('Duplicate divider');
    marker = i;
  });
  if (marker < 0 || !tab.tabProperties || !tab.tabProperties.tabId || body[marker].paragraph.bullet || body[marker].paragraph.elements.some(function (e) { return e.textRun.textStyle && e.textRun.textStyle.link; })) throw Error('Missing divider');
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
    var m = /^(?:URGENT \| )?(W-[a-f0-9]{12}) \| ([^|\n]{1,160})(?: \| \d{4}-\d\d-\d\d(?: \d\d:\d\d IST)?)?\n$/u.exec(s);
    if (!m || ids.has(m[1]) || m[2].trim() !== m[2] || lines[0] === '') throw Error('Unrecognized list');
    ids.add(m[1]); lines.push(s.slice(0,-1));
  });
  return {rev:raw.revisionId,tab:tab.tabProperties.tabId,start:start,empty:!lines.length,text:lines.join('\n'),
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
