// Read-only proof for the look back. Both the Sheet and the file it points to are
// untrusted. No model calls, acknowledgements, new settings or saved source text.
function nvsNo_(why) { return { ok: false, reason: why }; }
function nvsLink_(s) {
  var m = /^https:\/\/(?:docs\.google\.com\/document\/(?:u\/\d+\/)?d\/|drive\.google\.com\/(?:file\/d\/|open\?id=))([\w-]+)(?:[/?&#][^\s]*)?$/i.exec(s);
  return m && m[1];
}
function nvsId_(id) {
  try {
    var file = DriveApp.getFileById(id);
    return file && file.getId() === id ? file : null;
  }
  catch (e) {
    if (e.name === 'TypeError' && /(?:null|undefined).*(?:id|property)/i.test(e.message)) return null;
    throw e;
  }
}
function nvsFile_(f) {
  var s = String(f.source || '').trim(), link = String(f.link || '').trim(), id = nvsLink_(s), other = nvsLink_(link);
  if (link && !other || id && other && id !== other || !id && /:\/\//.test(s)) return nvsNo_('invalid source link');
  var named = s && !id, file;
  if (id || other) {
    file = nvsId_(id || other);
    if (!file) return nvsNo_('source not found');
    if (named && s !== file.getName() && s !== file.getId()) return nvsNo_('source does not match');
  } else if (s) {
    var files = DriveApp.getFilesByName(s);
    while (files.hasNext()) {
      var x = files.next();
      if (x.isTrashed()) continue;
      if (file) return nvsNo_('ambiguous source');
      file = x;
    }
    if (!file && /^[\w-]+$/.test(s)) file = nvsId_(s);
  }
  return file && !file.isTrashed() ? { file: file } : nvsNo_('source not found');
}
// Load private exclusions once in this execution. No call to Drive's scan or the
// routine that initializes the list of transcript Docs on its first use.
function nvsSettings_() {
  if (NWC.lookSource) return NWC.lookSource;
  var st = nwcStateReadMany_(['drive:own', 'drive:names']), set = JSON.parse(st['drive:names'].list.join(',') || '{}');
  var own = st['drive:own'].list, names = (set.work || []).concat(set.union || []);
  var transcripts = String(nwiProp_('TRANSCRIPTS_DOC_IDS') || '').split(',').map(function (s) { return s.trim(); });
  transcripts.push(nwiProp_('TRANSCRIPTS_DOC_ID'), nwiProp_('ROLLING_DOC_ID'), NWI_FIRST_TRANSCRIPTS_DOC_ID);
  return NWC.lookSource = { names: names, skip: own, system: nwcOwnIds_(), transcripts: transcripts, read: [], state: nwcStateIndex_() };
}
function nvsSafe_(s, cfg) {
  var t = String(s || '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]|\*\*|__/g, '').trim();
  return !!t && nwcEvidenceOk_(t) && !nwcWorkText_(t) && !nwkIntimate_(t) && !NWD_SECRET_LINE.test(t) &&
    !/\b(?:work|private|confidential|restricted)\s*:|^(?:work|private|confidential|restricted)\b|^[=+@]/i.test(t) &&
    !nwdNamed_(cfg.names, [t], [], []);
}
function nvsLocation_(file, cfg) {
  var name = file.getName(), id = file.getId(), folders = nwcFolders_(file), owner = file.getOwner(), mail = owner && owner.getEmail();
  if (typeof NWS_TITLES !== 'undefined' && NWS_TITLES.indexOf(name) >= 0) return null;
  var watch = NWK_NAME_RE.test(name), transcript = cfg.transcripts.indexOf(id) >= 0;
  if (!mail || mail !== Session.getEffectiveUser().getEmail() && !nwdMyMail_(mail) ||
      NWD_UPDATE_RE.test(name) || NWD_SECRET_NAME.test(name) ||
      !nvsSafe_(name, cfg) || /\b(?:work|private|confidential|restricted)\b/i.test(name) ||
      cfg.system[id] && !transcript || cfg.skip.indexOf(id) >= 0 && !transcript && !NWD_MONTHLY.test(name) ||
      NWC_SKIP_NAME.test(name) && !watch && !transcript && !/^Brain Dump(?: Pastes)?(?:\s|$)/i.test(name)) return null;
  var paths = folders.map(function (x) { return 'f/' + x.id; }), root = nwiProp_('RECLY_ROOT_FOLDER_ID');
  if (nwdNamed_(cfg.names, [name], [mail], paths) || folders.some(function (x) {
    return !nvsSafe_(x.name, cfg) || /\b(?:work|private|confidential|restricted)\b/i.test(x.name) ||
      NWC_SKIP_FOLDERS.indexOf(x.name.toLowerCase()) >= 0 || NWC_MIRROR_FOLDER_HASHES.indexOf(nwiSortHash_(x.id)) >= 0 ||
      (cfg.skip.indexOf('f/' + x.id) >= 0 || x.id === root) && !(watch && x.id === root) ||
      (NWC.rules || []).some(function (r) { return r.type === 'folder' && (r.value === x.name.toLowerCase() || r.value === x.id.toLowerCase()); });
  })) return null;
  var mime = file.getMimeType(), doc = mime === NWC_MIME_DOC, ai = nwdAiFolder_(folders) || nwdAiDoc_(name);
  if (!doc && !/^text\/(?:plain|markdown)$/.test(mime)) return null;
  // A former answer stays excluded if somebody moves it away from the AI folder.
  if (cfg.state['drive:answers']) {
    if (!cfg.answers) {
      var row = cfg.state['drive:answers'], text = (nwcValues_(nwcLogId_(), 'State!E' + row + ':E' + row)[0] || [])[0];
      cfg.answers = JSON.parse(nwcDriveStateRead_(row, text)).docs;
    }
    if (cfg.answers[id] && !nwdAiFolder_(folders)) return null;
  }
  var watchLog = watch && nwkLog_().filter(function (x) { return x.id === id; })[0];
  if (watchLog && (watchLog.how === 'played' || watchLog.mine || watchLog.b && watchLog.b !== NWK_NAME_RE.exec(name)[1])) return null;
  var shared = (file.getEditors() || []).some(function (e) { return !e.getEmail || e.getEmail() !== mail; });
  return { id: id, name: name, doc: doc, voice: watch || transcript, speaker: watchLog && watchLog.me,
    ai: ai, labelled: !!(ai || watch || transcript || shared || NWC_CHAT_TITLE.test(name)),
    link: doc ? 'https://docs.google.com/document/d/' + id + '/edit' : 'https://drive.google.com/file/d/' + id + '/view' };
}
function nvsHeading_(s) { return String(s || '').replace(/^#+\s*|\s*#+$/g, '').trim().replace(/\s+/g, ' ').toLowerCase(); }
// Keep paragraph positions, heading depth and tab boundaries. The same text in a
// different tab, under the next heading or crossed out is not proof for this one.
function nvsLines_(file, src) {
  var lines = [];
  function paragraph(s, level, denied, him) {
    String(s || '').split(/[\n\r\v\u2028\u2029]/).forEach(function (line, i) {
      var t = line.trim(), mark = /^(#{1,6})\s+/.exec(t);
      var date = nwiHeadingDateKey_(t) || /^\d{4}-\d\d-\d\d$|^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d\d?(?:,? \d{4})?$/i.test(t);
      lines.push({ t: t, level: i === 0 && level || (mark ? mark[1].length : date ? 1 : 0), denied: denied, him: him });
    });
  }
  if (!src.doc) { paragraph(nwdText_(file.getBlob()).replace(/^\ufeff/, '')); return lines; }
  var doc = DocumentApp.openById(src.id), voice = src.voice && nwiBigJson_('VOICE_HIM', {});
  function part(tab, title) {
    if (title) lines.push({ t: title, level: -1 });
    var ps = tab.getBody().getParagraphs(), raw = nwcParaTexts_(tab, ps), day = '', days = raw.map(function (t) {
      day = nwiHeadingDateKey_(t) || day; return day;
    });
    var marker = /^Brain Dump\b/i.test(src.name) && tab === doc ? nwcBdMarkers_(doc, raw, days) : null;
    ps.forEach(function (p, i) {
      var h = /HEADING_?([1-6])/.exec(String(p.getHeading())), t = raw[i], m = marker ? marker(p, t, i) : {};
      var stamp = NWC_BD_STAMP.exec(t), blocked = m.ours || m.blocked || m.work || stamp && stamp[1] && !/^words: Nikhil$/i.test(stamp[1]);
      var audio = voice && /Source audio: https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/view\s*$/.exec(t);
      var him = audio && !/\[Section \d+\/(?:[2-9]|\d{2,})/.test(t) && voice[audio[1]];
      if (p.editAsText) {
        var text = p.editAsText();
        if (text.isStrikethrough && text.isStrikethrough() !== false) blocked = true;
      }
      paragraph(t, h ? Number(h[1]) : 0, blocked, him);
    });
  }
  function tabs(list) {
    list.forEach(function (t) { part(t.asDocumentTab(), t.getTitle()); tabs(t.getChildTabs()); });
  }
  var all = doc.getTabs && doc.getTabs();
  if (all && (all.length > 1 || all[0] && all[0].getChildTabs().length)) tabs(all);
  else part(doc, all && all[0] && all[0].getTitle());
  return lines;
}
function nvsVoice_(s) {
  var t = s.replace(/^(?:\[[^\]]+\]\s*)+/, ''), m = nwdLabel_(s) || nwdLabel_(t), a = NWC_SPEAKER.exec(t);
  if (a) return { name: a[4], body: t.slice(a[0].length).trim() };
  if (m && (NWD_AI_LABEL.test(m.name) || NWD_HIS_LABEL.test(m.name) || nwcOtherName_(m.name.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); })) ||
      /^(?:S\d+|speaker\b|unknown|guest|participant|system|developer)/i.test(m.name))) return { name: m.name, body: m.rest };
  if (NWC_AI_LINE.test(t)) return { name: 'AI', body: t.replace(NWC_AI_LINE, '') };
  return null;
}
// One contiguous piece of his turn at a time. A missing line never glues
// together words on either side of another speaker or a private passage.
function nvsRead_(file, src, cfg) {
  var lines = nvsLines_(file, src), pieces = [], heads = [], levels = [], who = '', hidden = false, pasted = false, ask = false, turn = 0;
  if (nwdMostly_(lines)) return null;
  var mixed = src.ai || nwdAiDoc_('', lines), direct = {};
  if (mixed) {
    // Reuse the live reader's attribution. A report or an AI's quoted example
    // is never the exact user turn required to verify an imported find.
    var tagged = lines.map(function (l, i) { return Object.assign({}, l, { tab: l.level === -1, pos: i }); });
    nwdAiPersonal_(tagged).forEach(function (g) { if (g.by === 'me' && !g.quoted) direct[g.pos] = g.t; });
  }
  var chat = lines.some(function (l) { return !!nvsVoice_(l.t); });
  var known = cfg.state['drive:f:' + src.id] && nwdSeen_(nwcStateRead_('drive:f:' + src.id)).w;
  var labelled = mixed || src.labelled || known && known !== 'h' || !/^Brain Dump\b/.test(src.name) && nwdSigns_(src, lines.filter(function (l) { return !l.level; })) === 'a';
  if (!chat && labelled) return null;
  var named = src.voice && lines.some(function (l) { var m = nvsVoice_(l.t); return m && NWK_OWN_RE.test(m.name); });
  var current, speaking = [], by = function (label, him) {
    return him ? label.toLowerCase() === him.toLowerCase() : NWD_HIS_LABEL.test(label) || src.voice && NWK_OWN_RE.test(label);
  };
  lines.forEach(function (l, i) {
    var t = l.t, label = nvsVoice_(t), tag = NWC_BD_STAMP.exec(t);
    if (!t) { current = null; hidden = false; pasted = false; return; }
    if (l.level && !label) {
      while (levels.length && levels[levels.length - 1].level >= l.level) levels.pop();
      var head = { t: nvsHeading_(t), level: l.level, blocked: l.denied || !nvsSafe_(t, cfg) || NWD_AI_HEAD.test(nvsHeading_(t)) };
      levels.push(head); heads.push(head); who = ''; hidden = pasted = ask = false; current = null; return;
    }
    if (label || tag || !who) {
      who = label ? by(label.name, l.him || !named && src.speaker) ? 'me' : 'other' : labelled ? 'other' : 'note';
      current = null; turn++; speaking[turn] = [];
      if (label && who === 'me' && ask) who = 'other';
      ask = false; hidden = false;
    }
    if (label) t = label.body;
    if (who === 'other' && NWC_ASKED_SAFE_RE.test(t)) ask = true;
    if (NWC_PASTE_HEAD_RE.test(t)) pasted = true;
    if (NWC_PASTE_END_RE.test(l.t) || label && who === 'me') pasted = false;
    if (/^(?:private|confidential|work|restricted)\s*:?\s*$/i.test(t)) hidden = true;
    if (who !== 'other') speaking[turn].push(t);
    if (who === 'other' || mixed && direct[i] !== t || l.denied || hidden || pasted || levels.some(function (h) { return h.blocked; }) ||
        !nvsSafe_(t, cfg) || NWC_PASTE_RE.test(t) || /^(?:>|Source audio:|Acoustic observations|Automatic draft|\[Section\b)/i.test(t)) {
      current = null; return;
    }
    if (!current) {
      current = { text: t, heads: levels.slice(), turn: turn };
      pieces.push(current);
    } else current.text += '\n' + t;
  });
  var tasks = speaking.map(function (a) { return nwcAiJob_(a.join('\n'), chat); });
  return { heads: heads, pieces: pieces.filter(function (p) { return !tasks[p.turn]; }) };
}
// A paraphrase can use another clock format or write "$12" as "12 dollars".
// It cannot change the number, currency or time that his words actually give.
function nvsDetails_(s) {
  var out = { amounts: [], times: [] }, money = { '$': 'usd', dollar: 'usd', '£': 'gbp', pound: 'gbp', '€': 'eur', euro: 'eur', '₹': 'inr', rupee: 'inr' };
  String(s || '').toLowerCase().replace(/([$£€₹]|\b(?:usd|gbp|eur|inr|rs)\.?)\s*(\d[\d,]*(?:\.\d+)?)\b|\b(\d[\d,]*(?:\.\d+)?)\s*(dollar|pound|euro|rupee|usd|gbp|eur|inr)s?\b/g, function (m, before, a, b, after) {
    var c = String(before || after).replace(/^rs\.?$/, 'inr');
    out.amounts.push((money[c] || c) + Number((a || b).replace(/,/g, '')));
    return m;
  });
  String(s || '').replace(/\b(\d{1,2})(?::(\d\d))?\s*([ap])\.?m\.?(?![a-z])|\b([01]?\d|2[0-3]):([0-5]\d)\b/gi, function (m, h, min, ap, hh, mm) {
    out.times.push(60 * (ap ? Number(h) % 12 + (/p/i.test(ap) ? 12 : 0) : Number(hh)) + Number(min || mm || 0));
    return m;
  });
  return out;
}
function nvsConflict_(f) {
  var from = nvsDetails_(f.words), line = nvsDetails_(f.line);
  if (f.kind === 'done' && /\b(?:not yet|not done|not finished|did not|didn['’]t|haven['’]t|have not|failed to|unable to|still need to)\b/i.test(f.words)) return true;
  if (/^(?:event|reminder)$/.test(f.kind) && f.time && from.times.length === 1) line.times.push(Number(f.time.slice(0, 2)) * 60 + Number(f.time.slice(3)));
  return ['times', 'amounts'].some(function (kind) {
    return from[kind].length && line[kind].some(function (v) { return from[kind].indexOf(v) < 0; });
  });
}
function nvsEarlier_(s, day) {
  if (NWK_LONG_AGO_RE.test(s) || /\b(?:in my childhood|childhood|as a (?:kid|child|teenager)|when i was (?:a student|\d+|[a-z]+ years old)|at age \d+|growing up|in (?:elementary |high |primary |middle )?school|in college|used to|at my old job|last year|my early years|earlier in my life)\b/i.test(s)) return true;
  var year = Number(String(day).slice(0, 4));
  return (String(s).match(/\b(?:19|20)\d\d\b/g) || []).some(function (y) { return Number(y) < year && new RegExp('(?:^|\\b(?:in|from|since|during|of)\\s+)' + y + '\\b','i').test(s); });
}
function nvsVerify_(f, src, read) {
  if (!read) return nvsNo_('not his words');
  var heading = nvsHeading_(f.heading), which = heading && read.heads.filter(function (h) { return h.t === heading; });
  if (which && which.length !== 1) return nvsNo_(which.length ? 'ambiguous heading' : 'heading not found');
  if (which && which[0].blocked) return nvsNo_('excluded text');
  var hits = [], unproven = false, words = String(f.words || '').trim();
  read.pieces.forEach(function (p) {
    if (which && p.heads.indexOf(which[0]) < 0) return;
    var q = nwcSourceSpan_(p.text, words), at = q ? p.text.indexOf(q) : -1;
    if (at < 0) return; // matching ends around an ellipsis are not a continuous quotation
    var before = p.text.slice(0, at), after = p.text.slice(at + q.length);
    if (/[\p{L}\p{N}]$/u.test(before) && /^[\p{L}\p{N}]/u.test(q) || /[\p{L}\p{N}]$/u.test(q) && /^[\p{L}\p{N}]/u.test(after)) return;
    var lead = before.split(/[.!?;\n]/).pop();
    if (/["“‘]|\b(?:says?|said|wrote|posted|texted|replied|told me|suggested|example|sample|pretend|imagine|suppose)\b|\b(?:not|never|didn['’]t|wasn['’]t|haven['’]t)\s+(?:\w+\s+){0,2}$/i.test(lead) ||
        /^(?:["“‘>]|(?:she|he|they|[A-Z][a-z]+)\s+(?:said|wrote|posted|texted|replied)\b)/.test(q)) return;
    var context = nwcSentence_(p.text, q), previous = before.trim().split(/[.!?\n]+/).filter(Boolean).pop();
    // A separate note about today does not inherit the date of the last story.
    var intro = previous && /^(?:when i was (?:little|younger|\d+|a (?:kid|child))|as a (?:kid|child)|back then|years ago|in (?:school|college|(?:19|20)\d\d)|growing up)[:,]?$/i.test(previous.trim());
    var history = nvsEarlier_(context, f.day) || !/\b(?:now|today|yesterday|this (?:week|morning|afternoon|evening))\b/i.test(context) &&
      (p.heads.some(function (x) { return nvsEarlier_(x.t, f.day); }) || intro && nvsEarlier_(previous, f.day));
    // Check the full sentence too. A clipped "I sent it" inside "What if I sent it?"
    // proves nothing. Stories from earlier in life still go only to history.
    var done = f.kind === 'done';
    if ((!history && done) || (f.kind === 'task' && f.open === false)) {
      var tail = /[.!?]$/.test(q) ? '' : (/^[^.!?;\n]*[.!?]?/.exec(after) || [''])[0];
      if (!nvbFinishedTask_(q, done) || !nvbFinishedTask_(lead + q + tail, done)) unproven = true;
    }
    hits.push(!!history);
  });
  if (!hits.length) return nvsNo_('words not found');
  if (hits.indexOf(true) >= 0 && hits.indexOf(false) >= 0) return nvsNo_('ambiguous source');
  if (unproven) return nvsNo_('completion not confirmed');
  return { ok: true, link: src.link, history: hits[0] || f.kind === 'history' };
}
function nvsCheck_(f) {
  if (NWC.rulesReadFailed) throw new Error('Cannot check folder exclusions. Try again later.');
  if (!(typeof nwcEvidenceOk_ === 'function' && typeof nwdAiFolder_ === 'function' && typeof nwdAiDoc_ === 'function' && typeof nwdAiPersonal_ === 'function' &&
        typeof nwcDriveStateRead_ === 'function' && typeof nwcAiJob_ === 'function' && typeof nwcSentence_ === 'function')) {
    throw new Error('Install Drive.gs and Consolidate.gs before checking the look back.');
  }
  try {
    var cfg = nvsSettings_();
    if (!nvsSafe_(f.words, cfg) || f.line && !nvsSafe_(f.line, cfg) || f.heading && !nvsSafe_(f.heading, cfg)) return nvsNo_('excluded text');
    if (nvsConflict_(f)) return nvsNo_('details disagree');
    var ref = nvsFile_(f);
    if (!ref.file) return ref;
    var src = nvsLocation_(ref.file, cfg);
    if (!src) return nvsNo_('excluded source');
    // Only this execution's last few files. No preview proof is reused by the run
    // that writes, and an edit to a file invalidates even a same-run read.
    var key = JSON.stringify([src, +ref.file.getLastUpdated()]), found = cfg.read.filter(function (r) { return r.key === key; })[0];
    if (!found) {
      found = { key: key, read: nvsRead_(ref.file, src, cfg) };
      cfg.read.push(found);
      if (cfg.read.length > 4) cfg.read.shift();
    }
    return nvsVerify_(f, src, found.read);
  } catch (e) {
    if (!e.retry && (e.code === 404 || e.code === 410 || e.code === 403 && !/quota|limit|busy/i.test(e.message) ||
        /no item with the given id|file not found|document is missing|do not have permission|invalid argument: id/i.test(e.message))) return nvsNo_('source not found');
    var later = new Error('Could not check the source. Try again later.');
    later.retry = true;
    throw later;
  }
}
