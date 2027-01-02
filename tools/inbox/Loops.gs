// BEGIN shared loop protocol (also in index.html)
var NWOP_QUEUE = 'AI: open loops to work on', NWOP_THREAD = 'AI: open loops (rolling thread)';
var NWOP_WORK = 'Work: loops to work on';
function nwopWorkItem(x) {
  if (x.work || x.is_work || x.owner === 'UAF Gemini' || x.tool === 'UAF Gemini' || /^W-[a-f0-9]{12}$/.test(x.id)) return true;
  if ([x.tag].concat(x.tags || []).some(function (s) { return /(?:^|\s)#?work(?:$|\s|:)/i.test(s || ''); })) return true;
  return [x.words,x.text,x.tag,x.t].concat(x.tags || []).some(function (v) {
    return /(?:^|\s)work\s*:|^\s*work(?: task, Ledger row| (?:question|worry|task) \(private log)|\b(?:at work|from work|work meeting|my (?:boss|manager)|co-?workers?|colleagues?)\b/i.test(v || '');
  });
}
function nwopPersonal(x) { return !nwopWorkItem(x); }
var NWOP_MARK = 'UPDATES START BELOW THIS LINE';
function nwopNorm(s) { return String(s || '').trim().replace(/\s+/g,' ').toLowerCase(); }
function nwopKey(s) {
  var a = 2166136261, b = 5381;
  for (var c of nwopNorm(s)) { a = Math.imul(a ^ c.codePointAt(0),16777619); b = Math.imul(b,33) ^ c.codePointAt(0); }
  return 'l' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}
function nwopOther(s) {
  return /^(?:[>"“‘]|(?:support|agent|assistant|customer|operator|bot|system|from|subject|sent|them|they|seller|user|you)\s*:|how (?:may|can) (?:we|i) (?:help|assist) you\b)|\b(?:says?|told me|wrote|asked me|quoted?|mentioned|example|phrase|wording|forwarded message|pasted chat)\b/i.test(s.replace(/https?:\/\/\S+/g,"").trim());
}
function nwopTime(s,day) {
  var m = /\b(?:by|before|due(?: at)?|deadline:?|at)\s+(?:(today|tomorrow|\d{4}-\d\d-\d\d)\s+(?:at )?)?(?:my\s+)?([01]?\d|2[0-3])(?::([0-5]\d))?\s*([ap]\.?m\.?)?\b/i.exec(s);
  if (!m) return 0;
  var h = +m[2], date = m[1] || (/\btomorrow\b/i.test(s) ? 'tomorrow' : '');
  if (m[4]) h = h % 12 + (/p/i.test(m[4]) ? 12 : 0);
  else if (h < 8 && h > 0 && m[2][0] !== '0') h += 12;
  return Date.parse((/^\d/.test(date) ? date : day) + 'T' + ('0'+h).slice(-2) + ':' + (m[3] || '00') + ':00+05:30') + (/tomorrow/i.test(date) ? 86400000 : 0) || 0;
}
function nwopDay(at) { return new Date(at + 19800000).toISOString().slice(0,10); }
function nwopWhen(at) { return at ? new Date(at+19800000).toISOString().slice(0,16).replace('T',' ') + ' IST' : ''; }
function nwopUrgent(words,at) {
  var day = nwopDay(at), text = words.trim().replace(/^(?:(?:task|note|worry|life|question):\s*)+/i,'');
  if (nwopOther(text) || /["“”]|\b(?:not|never|no longer|don['’]?t|doesn['’]?t|didn['’]?t|if i|they need|she needs|he needs|ignore|cancelled|was due)\b/i.test(text)) return null;
  var until = nwopTime(text,day);
  if (!(/\basap\b|\bas soon as possible\b/i.test(text) ||
      until && /\b(?:need\b.*\bby|before my|please\b.*\bby|can you\b.*\bby)/i.test(text))) return null;
  return {urgent:true, until:until || Date.parse(day+'T23:59:59+05:30'), time:nwopWhen(until)};
}
function nwopCandidate(s) {
  return !nwopOther(s) && /[?？]\s*$|\b(?:can you|could you|what do you think|any ideas|see why|check (?:if|whether)|look into|look up|fill out|apply for|send (?:an? |the )?(?:message|email|reply)|price of|phone number|maybe|not sure|should i|compare|research|find|draft|explain|gemini|muse|claude|chat ?gpt|tomo|asap|tell me when|let me know when|need\b.*\bby|before my)\b/i.test(s);
}
function nwopDoc(raw) {
  var body = raw.body.content, text = '', end = 1;
  if (!raw.revisionId) throw Error('Missing revision');
  body.forEach(function (p) {
    if (p.sectionBreak && !text) return;
    if (!p.paragraph || p.startIndex !== text.length+1) throw Error('Unexpected layout');
    p.paragraph.elements.forEach(function (e) {
      if (!e.textRun) throw Error('Unexpected object');
      text += e.textRun.content;
    });
    end = p.endIndex;
  });
  if (end !== text.length+1 || !text.endsWith('\n')) throw Error('Incomplete document');
  return {text:text.slice(0,-1), rev:raw.revisionId};
}
function nwopWrite(doc,start,remove,insert) {
  var requests = [];
  if (remove) requests.push({deleteContentRange:{range:{startIndex:start+1,endIndex:start+1+remove}}});
  if (insert) requests.push({insertText:{location:{index:start+1},text:insert}});
  return {writeControl:{requiredRevisionId:doc.rev},requests:requests};
}
function nwopFile(f,title) {
  return f && /^[\w-]+$/.test(f.id) && f.name === title && f.ownedByMe && f.shared === false && !f.trashed &&
    f.mimeType === 'application/vnd.google-apps.document';
}
function nwopRead(text,author) {
  var lines = text.split('\n'), start = lines.findIndex(function (l) { return l.trim() === NWOP_MARK; });
  if (start < 0) throw Error('Thread marker missing');
  var out = [], header, blocks, block, field, offset = 0, previous;
  lines.forEach(function (raw,i) {
    var pos = offset, s = raw.trim(), m;
    offset += raw.length + 1;
    if (i <= start) return;
    if ((m = /^UPDATE (\d{4}-\d\d-\d\d) (\d\d:\d\d) IST\s*·\s*(Gemini|Muse|ChatGPT|Claude|Tomo)$/i.exec(s))) {
      header = {at:Date.parse(m[1]+'T'+m[2]+':00+05:30'),tool:m[3]};
      blocks = []; block = null; return;
    }
    if (/^UPDATE /.test(s)) { header = block = previous = null; return; }
    if (!header || !header.at) {
      if (previous && author && s.startsWith(author+':')) previous.actions.push({text:s.slice(author.length+1).trim(),pos:pos,raw:raw});
      return;
    }
    if (s === 'END OF UPDATE') {
      if (block) block.end = pos;
      blocks.forEach(function (x) {
        if (nwopWorkItem(x) || !x.words || !x.result.trim() || !/^(DONE|READY FOR ME|STUCK)$/.test(x.status)) return;
        x.result = x.result.trim(); x.key = nwopKey([x.at,x.tool,x.id,x.words,x.status,x.result].join('|'));
        var minutes = /(\d+)\s*(?:min|m\b)/i.exec(x.left);
        x.minutes = minutes ? +minutes[1] : 1e6;
        var t = /(\d{4}-\d\d-\d\d) (\d\d:\d\d) IST/.exec(x.time);
        x.due = t ? Date.parse(t[1]+'T'+t[2]+':00+05:30') : nwopTime(x.time+' '+x.words+' '+x.left,nwopDay(x.at));
        out.push(x);
      });
      previous = block; header = block = null; return;
    }
    if (/^LOOP:\s*/.test(s)) {
      if (block) block.end = pos;
      var label = s.slice(5).trim(), id = /^(?:\[([\w:.-]+)\]|ID[:=]\s*([\w:.-]+)|([\w:.-]+)(?=\s*(?:\||["“])))\s*\|?\s*/i.exec(label);
      if (id) label = label.slice(id[0].length);
      var parts = label.split(/\s+\|\s+/), words = parts.shift().replace(/^["“]|["”]$/g,'');
      var source = parts.join(' | '), link = /https:\/\/[^\s<>"]+/.exec(source), given = /\bID[:=]\s*([\w:.-]+)/i.exec(source);
      block = Object.assign({id:id ? id[1] || id[2] || id[3] : given ? given[1] : '', words:words, source:source,
        link:link ? link[0] : '', result:'',left:'',next:'',time:'',actions:[]},header);
      blocks.push(block); field = ''; return;
    }
    if (!block) return;
    if (author && s.startsWith(author+':')) {
      block.actions.push({text:s.slice(author.length+1).trim(),pos:pos,raw:raw}); field = ''; return;
    }
    if ((m = /^(STATUS|RESULT|LEFT FOR ME|NEXT AI|TIME|ID):\s*(.*)$/.exec(s))) {
      field = ({STATUS:'status',RESULT:'result','LEFT FOR ME':'left','NEXT AI':'next',TIME:'time',ID:'id'})[m[1]];
      block[field] = m[2]; return;
    }
    if (field === 'result' || field === 'left' || field === 'next') block[field] += '\n'+raw;
  });
  return out.sort(function (a,b) { return b.at-a.at; });
}
function nwopStatus(x) {
  var a = x.actions[x.actions.length-1];
  if (!a) return x.status;
  if (/^(?:That's it|Drop it)(?: \[op-[\w-]+\])?$/i.test(a.text)) return 'CLOSED';
  return 'CONTINUE';
}
function nwopMatch(history,x) {
  return history.find(function (h) { return (h.id && x.id && h.id === x.id) ||
    ((!h.id || !x.id || x.urgent) && nwopNorm(h.words) === nwopNorm(x.words)); });
}
function nwopTop(history) {
  var list = [];
  history.filter(nwopPersonal).forEach(function (x) { if (!nwopMatch(list,x)) list.push(x); });
  return list;
}
function nwopHome(history) {
  return nwopTop(history).filter(function (x) { return nwopStatus(x) === 'READY FOR ME'; })
    .sort(function (a,b) { return (a.due || Infinity)-(b.due || Infinity) || a.minutes-b.minutes || b.at-a.at; })[0];
}
function nwopQueue(items) {
  var first = items[0], title = first && first.urgent ?
    ['URGENT',first.id,first.time,first.words.replace(/\s*\n\s*/g,' ').replace(/\|/g,'｜'),first.link].join(' | ') : 'Nothing urgent';
  return [title].concat(items.map(function (x) {
    return ['ID: '+x.id,'OWNER: '+x.owner,'TIME: '+x.time,'WORDS: '+JSON.stringify(x.words),'SOURCE: '+x.link,
      'AI: '+x.ai,'ME: '+x.me,'ADDED: '+x.at,'URGENT UNTIL: '+(x.urgent ? x.until : 0)].join('\n');
  })).join('\n\n');
}
function nwopItems(text) {
  if (!text) return [];
  var parts = text.split('\n\n'); parts.shift();
  var list = parts.map(function (p) {
    var l = p.split('\n'), until = Number(l[8].slice(14));
    return {id:l[0].slice(4),owner:l[1].slice(7),time:l[2].slice(6),words:JSON.parse(l[3].slice(7)),
      link:l[4].slice(8),ai:l[5].slice(4),me:l[6].slice(4),at:Number(l[7].slice(7)),urgent:!!until,until:until};
  });
  if (nwopQueue(list) !== text) throw Error('Unrecognised queue, left intact');
  return list;
}
function nwopSort(a,b) {
  return Number(!!b.urgent)-Number(!!a.urgent) || (a.until || Infinity)-(b.until || Infinity) ||
    Number(!!b.direct)-Number(!!a.direct) || (a.due || Infinity)-(b.due || Infinity) || b.at-a.at || a.id.localeCompare(b.id);
}
// END shared loop protocol

var NWOP_API = 'https://docs.googleapis.com/v1/documents/';
function nwopPrivate_(id,title) {
  if (!/^[\w-]+$/.test(id || '') || !nwopFile(nwdGet_('files/'+id+'?fields=id,name,mimeType,ownedByMe,shared,trashed'),title))
    throw Error('Check private loop document');
}
function nwopGetQueue_() {
  var id = nwiProp_('OPEN_LOOPS_QUEUE_ID');
  if (!id) {
    var q = nwdGet_('files?fields=nextPageToken,files(id)&q='+encodeURIComponent("trashed=false and name='"+NWOP_QUEUE+"'"));
    if (q.nextPageToken || q.files.length > 1) throw Error('Ambiguous queue');
    if (!q.files.length) {
      var doc = DocumentApp.create(NWOP_QUEUE);
      id = doc.getId(); doc.saveAndClose();
    } else id = q.files[0].id;
    nwopPrivate_(id,NWOP_QUEUE);
    if (nwopDoc(nwcFetch_(NWOP_API+id)).text) throw Error('Set the queue property to adopt an existing queue');
    nwiSet_('OPEN_LOOPS_QUEUE_ID',id);
  } else nwopPrivate_(id,NWOP_QUEUE);
  return id;
}
function nwopSave_(ctx,items) {
  var seen = new Set(), rows = [];
  items.filter(nwopPersonal).forEach(function (x) {
    var k = nwopNorm(x.words);
    if (!seen.has(k) && rows.length < 12) { seen.add(k); rows.push(x); }
  });
  var text = nwopQueue(rows), doc = ctx.doc;
  if (text !== doc.text) {
    if (!doc.rev) throw Error('Queue revision missing');
    var res = nwcPost_(NWOP_API+ctx.queue+':batchUpdate',nwopWrite(doc,0,doc.text.length,text));
    ctx.doc = {text:text,rev:res.writeControl && res.writeControl.requiredRevisionId};
  }
  ctx.rows = rows;
}
function nwopUrl_(id) { return 'https://docs.google.com/document/d/'+id+'/edit'; }
function nwopMine_(text) {
  return nwopPersonal({text:text}) && nwopCandidate(text) && !nwcDoneMark_(text) && nwqSafe_(text) && !nwqWork_(text) &&
    !/^(?:work|paste|private|confidential|done|wins|feedback|speaker \d+):|\(consolidator,|voice memo, .+ characters,/i.test(text) &&
    !NWC_CHAT_PASTE_RE.test(text) && !nwcOtherLine_(text);
}
// One bulk body read per changed part. Never open Pastes or permit a
// conversation partner, quoted request or app delivery to speak for the owner.
function nwopParagraphs_(lines,id,now) {
  var out = [], day = '', other = false, paste = false, today = nwcDay_(now);
  lines.forEach(function (raw,i) {
    var text = raw.trim(), date = nwiHeadingDateKey_(text);
    if (date) { day = date; other = paste = false; return; }
    if (!day || day > today) return;
    if (!text) { other = false; return; }
    if (NWC_PASTE_HEAD_RE.test(text)) paste = true;
    if (paste) { if (NWC_PASTE_END_RE.test(text)) paste = false; return; }
    if (/\(voice, \d\d?:\d\d [AP]M\)$/i.test(text)) { other = false; return; }
    var speaker = NWC_SPEAKER.exec(text);
    if (speaker || NWI_LABEL_RE.test(text) && !/^(?:task|note|worry|life|question|gemini|claude|muse|tomo|chatgpt):/i.test(text)) {
      other = !speaker || !NWC_OWN_SPEAKER.test(speaker[4]);
      if (!other) text = text.slice(speaker[0].length).trim();
    }
    if (other || NWC_BD_STAMP.test(text) || !nwopMine_(text)) return;
    var t = text.replace(/^(?:(?:task|note|worry|life|question):\s*)+/i,'');
    var x = nwqItem_('bd:'+nwopKey(id+day+t),'question',t,false,false);
    if (!x) return;
    if (nwopNorm(x.text) === nwopNorm(t)) x.words = t;
    x.link = nwopUrl_(id); x.at = nwcBdWhen_(day,text).getTime()+i;
    out.push(x);
  });
  return out;
}
// The usual voice reader has already separated speakers, checked tags and
// rejected partial recordings. Revalidate the complete recording on consumption.
function nwopVoiceFlag_(o,body) {
  if (!nwiProp_('OPEN_LOOPS_THREAD_ID') || !body.text || body.care || !nwcIsLive_()) return;
  if (body.text.split('\n').some(function (t) { return nwopMine_(t); })) o.loop = true;
}
function nwopVoice_(now) {
  var rows = [];
  nwiBigJson_('VOICE_FACETS',[]).forEach(function (o) {
    if (!o.loop || Date.parse(o.at) < +now-86400000) return;
    var body = nwiVoiceRead_(o);
    if (!body || !body.text || body.care) return;
    body.text.split('\n').forEach(function (line,i) {
      if (!nwopMine_(line)) return;
      var x = nwqItem_('memo:'+nwopKey(o.hash+':'+i),'question',line,false,false);
      if (!x) return;
      x.at = Date.parse(o.at);
      x.link = nwopUrl_(nwiProp_('TRANSCRIPTS_DOC_ID'));
      rows.push(x);
    });
  });
  return rows;
}
// Resolve the app and voice markers in memory. Calling getRange on
// hundreds of separate markers would make the first step unbounded.
function nwopUnmarked_(doc) {
  var spans = [], at = 0;
  Object.keys(doc.namedRanges || {}).forEach(function (name) {
    if (!/^nw-(?:app|cap|voice):/.test(name)) return;
    doc.namedRanges[name].namedRanges.forEach(function (n) {
      n.ranges.forEach(function (r) { if (!r.segmentId) spans.push(r); });
    });
  });
  spans.sort(function (a,b) { return a.startIndex-b.startIndex; });
  return doc.body.content.map(function (p) {
    if (!p.paragraph) return '';
    while (at < spans.length && spans[at].endIndex <= p.startIndex) at++;
    if (at < spans.length && spans[at].startIndex < p.endIndex) return '';
    var bits = p.paragraph.elements;
    if (bits.some(function (e) { return !e.textRun; })) return '';
    return bits.map(function (e) { return e.textRun.content; }).join('').replace(/\n$/,'');
  });
}
function nwopDump_(now) {
  var cache = CacheService.getScriptCache(), rows = [];
  nwiBrainDumpParts_(now,nwiTz_(now),false).reverse().forEach(function (part) {
    var id = part.file.getId(), stamp = part.file.getLastUpdated().getTime();
    var slot = 'loop5:'+id+':'+stamp+':'+nwcDay_(now), saved;
    try { saved = JSON.parse(cache.get(slot)); } catch (_) {}
    if (!Array.isArray(saved)) {
      var fields = 'namedRanges,body(content(startIndex,endIndex,paragraph(elements(textRun(content)))))';
      var lines = nwopUnmarked_(nwcFetch_(NWOP_API+id+'?fields='+encodeURIComponent(fields)));
      saved = nwopParagraphs_(lines,id,now);
      try { cache.put(slot,JSON.stringify(saved),21600); } catch (_) {}
    }
    rows = rows.concat(saved);
  });
  return rows;
}
function nwopStart_() {
  if (!nwcIsLive_()) return;
  var thread = nwiProp_('OPEN_LOOPS_THREAD_ID'), now = new Date();
  if (!thread) return;
  nwopPrivate_(thread,NWOP_THREAD);
  var history = nwopRead(nwopDoc(nwcFetch_(NWOP_API+thread)).text,NWI_VOICE_FOLDER.split("'")[0]);
  var queue = nwopGetQueue_(), doc = nwopDoc(nwcFetch_(NWOP_API+queue));
  var ctx = {thread:thread,queue:queue,history:history,doc:doc,rows:nwopItems(doc.text).filter(nwopPersonal),dump:[],missed:{}};
  NWC.loops = ctx;
  try { ctx.dump = nwopDump_(now); } catch (_) { NWC.notes.push('Early loop scan waits for the next check'); }
  try { ctx.dump = ctx.dump.concat(nwopVoice_(now)); } catch (_) { NWC.notes.push('Voice requests wait for verification'); }
  var urgent = [], rest = [];
  var missed = nwiJson_('OPEN_LOOPS_MISSED',{});
  Object.keys(missed).forEach(function (key) {
    if (/^l[\da-z]+-[\da-z]+$/.test(key) && Number.isFinite(missed[key]) && missed[key] > Date.now()-86400000 &&
        !history.some(function (h) { return nwopKey(h.words) === key; })) ctx.missed[key] = missed[key];
  });
  ctx.rows.forEach(function (x) {
    var h = nwopMatch(history,x);
    if (h && nwopStatus(h) !== 'CONTINUE') return;
    if (!x.urgent) rest.push(x);
    else if (x.until <= Date.now()) ctx.missed[nwopKey(x.words)] = x.until;
    else urgent.push(x);
  });
  ctx.dump.filter(nwopPersonal).forEach(function (x) {
    var u = nwopUrgent(x.text,x.at);
    if (!u || nwopMatch(history,{words:x.text,urgent:true})) return;
    if (u.until <= Date.now()) { if (u.until > Date.now()-86400000) ctx.missed[nwopKey(x.text)] = u.until; return; }
    urgent.push(Object.assign({words:x.text,id:nwopKey(x.id),owner:'Muse',link:x.link,ai:'Prepare an answer now',me:'Review it',at:x.at},u));
  });
  if (JSON.stringify(missed) !== JSON.stringify(ctx.missed)) nwiSet_('OPEN_LOOPS_MISSED',JSON.stringify(ctx.missed));
  nwopSave_(ctx,urgent.sort(nwopSort).concat(rest));
}
function nwopBrief_(body) {
  var ctx = NWC.loops;
  if (!ctx) return;
  var top = nwopTop(ctx.history);
  body.loops = top.slice(0,100).map(function (x) { return {id:x.key,status:nwopStatus(x),at:x.at}; });
  if (!top.length || top[0].at < Date.now()-26*3600000)
    body.loops.push({id:'thread',status:'STALE',at:top.length ? top[0].at : 0});
  Object.keys(ctx.missed).forEach(function (id) { body.loops.push({id:id,status:'MISSED',at:ctx.missed[id]}); });
  if (body.asks) body.asks = body.asks.filter(function (q) {
    var h = nwopMatch(ctx.history,{id:nwopKey(q.id),words:q.t});
    return !h || !/^(CLOSED|DONE)$/.test(nwopStatus(h));
  });
}
function nwopPlan_(x,given,until) {
  var s = x.text, who = given || x.owner, named = /^(?:ask |for )?(gemini|muse|chat ?gpt|claude|tomo)\b/i.exec(s);
  var direct = /[?？]\s*(?:https?:\/\/\S+)?$|\b(?:can you|could you|any ideas|what do you think|muse|gemini|chat ?gpt|claude|tomo)\b/i.test(s);
  var human = x.personal || /\b(?:file|filing|booking|book|send|submit|pay|decide|sign|buy|choose|apply|order|call|approve)\b/i.test(s);
  var ai = '', me = human ? 'Decide and carry out the action' : '';
  if (nwopWorkItem(x)) { who = 'UAF Gemini'; ai = 'Prepare the plain task in the restricted list'; }
  else if (x.quiet) who = 'Me';
  else if (x.kind === 'worry' && !given && /^(?:what if|i (?:am worried|worry|fear))\b/i.test(s) && !/\b(?:look|find|check|research|compare|can you|should i|explain)\b/i.test(s)) who = '';
  else if (nwopOther(s) || /^check row \d+ of the private log/i.test(s)) who = '';
  else if (/\b(?:tell me|let me know|notify me|alert me) when\b/i.test(s)) {
    who = 'Me'; me = 'Set a public watch in Search'; ai = '';
    x.watch = 'Watch for public news about '+s.replace(/^.*?\bwhen\s+/i,'').replace(/[.?!]+$/,'')+' and notify me when it happens.';
  } else {
    if (/\b(?:write|draft|message|reply|email|send|text)\b/i.test(s)) ai = 'Draft the message for review';
    else if (/\b(?:forms?|file|filing|apply|application|submit)\b/i.test(s)) ai = 'Find the form and list what it asks for';
    else if (/\b(?:compare|options?|choose|decide|book|booking|should i|buy)\b/i.test(s)) ai = 'Compare the options';
    else if (/\b(?:shop|shopping|seller|scam|legit|genuine|purchase|price[s]?|phone number|date|cost|remind me|nudge)\b/i.test(s)) ai = 'Check details and sources';
    else if (direct || nwopCandidate(s) || /\b(?:prepare|plan|investigate|check|organise|organize|summarize)\b/i.test(s)) ai = 'Research the question';
    if (x.kind === 'worry' && !ai && !human && !given) who = '';
    var shopping = /\b(?:shop|shopping|seller|scam|legit|genuine|purchase|buy|prices?|remind me|nudge)\b/i.test(s);
    if (!given && (!who || who === 'Both' || who === 'Me' && ai)) who = named ? nwcAiName_(named[1]) : shopping ? 'Tomo' : ai ? 'Gemini' : '';
    if (who === 'ChatGPT' && !until) who = 'Gemini';
    if (given === 'Me' || x.personal && !ai || who === 'Me') { who = 'Me'; ai = ''; }
    if (who && who !== 'Me' && !ai) ai = 'Prepare options for review';
    if (!who && x.kind !== 'worry') who = 'Me';
  }
  if (who && who !== 'Me' && human && ai && !x.work) me = 'Review, decide and carry out the action';
  if (who === 'Me' && !me) me = 'Review and decide';
  var why = given ? 'His correction' : x.work ? 'Work item' : ai || me || 'No action';
  return {owner:who,why:why,ai:ai,me:me,direct:direct};
}
function nwopRoute_(x,pick) {
  var ctx = NWC.loops;
  var due = x.row && nwcHandoffDue_(x.row.Deadline);
  if (due) x.due = Date.parse(due.day+'T'+(due.time || '23:59')+':00+05:30');
  if (!ctx || !pick.owner || x.ambiguous || nwopWorkItem(x) || pick.owner === 'UAF Gemini') return;
  var id = nwopKey(x.id), words = x.words || x.text, u = nwopUrgent(words,x.at), h = nwopMatch(ctx.history,{id:id,words:words,urgent:!!u});
  x.update = h;
  if (h) {
    var status = nwopStatus(h);
    if (status !== 'STUCK' && status !== 'CONTINUE') { x.answered = true; return; }
    if (status === 'STUCK') {
      pick.owner = /^gemini$/i.test(h.tool) ? 'Muse' : 'Gemini';
      pick.ai = 'Try the remaining research in the thread';
    }
    if (status === 'CONTINUE' && !pick.ai) { pick.ai = 'Follow up on the reply'; pick.owner = 'Gemini'; }
    if (h.status === 'DONE' || h.status === 'READY FOR ME' || status === 'STUCK') u = null;
  }
  if (!pick.ai && !x.watch) return;
  if (u && u.until <= Date.now()) {
    if (!h && u.until > Date.now()-86400000) ctx.missed[nwopKey(words)] = u.until;
    return;
  }
  var link = x.link || (x.row ? 'https://docs.google.com/spreadsheets/d/'+nwcLedgerId_()+'/edit#range=A'+x.row.row : NWC_APP_URL+'#'+encodeURIComponent(x.id));
  x.job = Object.assign({id:id,owner:u ? 'Muse' : pick.owner,words:words,time:nwopWhen(x.due),link:link,at:x.at,
    direct:pick.direct,due:x.due,ai:x.watch ? 'WATCH: '+x.watch : pick.ai,me:pick.me},u || {});
}
function nwopWriteJobs_(L,items) {
  var ctx = NWC.loops, jobs = [];
  items.forEach(function (x) { if (x.job && nwopPersonal(x)) jobs.push(x.job); });
  var restricted = new Set();
  (L.rows || []).forEach(function (r) {
    if (nwcWorkNamed_(r) || nwcWorkText_(r.First_Physical_Step) || typeof nwulWork_ === 'function' && nwulWork_(r))
      restricted.add(nwopKey('row:'+nwcKeyTag_(nwcRowKey_(L,r))));
  });
  // Keep a just-sent request that has not reached the hourly input yet.
  ctx.rows.forEach(function (j) {
    if (j.urgent && !restricted.has(j.id) && !jobs.some(function (k) { return nwopNorm(k.words) === nwopNorm(j.words); })) jobs.push(j);
  });
  if (!ctx.doc.rev) {
    var fresh = nwopDoc(nwcFetch_(NWOP_API+ctx.queue));
    if (fresh.text !== ctx.doc.text) throw Error('Queue changed during the run');
    ctx.doc = fresh;
  }
  nwopSave_(ctx,jobs.sort(nwopSort));
}
// Only the step and a private link go to an open row. The answer stays in the Doc.
function nwopPublish_(L,state,items) {
  var ctx = NWC.loops;
  if (!ctx) return;
  nwopWriteJobs_(L,items);
  var receipts = state.loopLinks || (state.loopLinks = {}), edits = [], prior = [];
  items.forEach(function (x) {
    if (nwopWorkItem(x)) return;
    var h = x.update, r = x.row;
    if (!h || !r || !h.id && items.filter(function (y) { return y.update === h; }).length !== 1 || nwopStatus(h) !== 'READY FOR ME' || x.ambiguous || nwcIsDone_(r) ||
        !nwcWritable_(L,'Comments') || receipts[h.key] || !nwqSafe_(h.left) || h.left.length > 400 || /https?:|^\s*(?:none|nothing)\s*$/i.test(h.left)) return;
    var line = 'Ready for me · '+h.left.replace(/\s+/g,' ').trim()+' · '+nwopUrl_(ctx.thread);
    var old = String(r.Comments || '');
    if (!old.split('\n').includes(line)) edits.push({row:r.row,col:'Comments',value:[old,line].filter(Boolean).join('\n')});
    prior.push(h.key);
  });
  if (edits.length && nwcSetCells_(L,edits) !== edits.length) throw Error('Loop step waits for a fresh row');
  prior.forEach(function (k) { receipts[k] = true; });
}
