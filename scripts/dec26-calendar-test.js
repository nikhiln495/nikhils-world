// Dec 26, 2026 build (NW Inbox, Calendar.gs): what has a day goes into his calendar by itself, from every source: private, no guests, nothing twice, and with
// how sure it is in the title. What he changes or deletes there stays as he leaves it.
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-calendar-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) {
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 12).join(' | ')); failed++; }
}
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
// The fake day is Sun Nov 29, 2026, 1:30 PM in Anchorage.
const TODAY = 'Sunday, Nov 29, 2026', AT = "(from Nikhil's World, 12:05 PM)", BASE = '/calendar/v3/calendars/primary/events';

// ── a fake primary calendar: list, read, insert, change, delete ──
function installCalendar(env) {
  const base = env.route, events = env.cal = new Map(); env.calls = []; env.calBreak = null;
  const ms = (x) => (x.dateTime ? Date.parse(x.dateTime) : Date.parse(x.date + 'T09:00:00Z'));
  env.route = (call) => {
    const url = new URL(call.url);
    if (!url.pathname.startsWith('/calendar/v3/')) return base(call);
    env.calls.push(call);
    if (env.calBreak) { const r = env.calBreak(call); if (r) return r; }
    const q = url.searchParams, id = url.pathname === BASE ? '' : url.pathname.slice(BASE.length + 1), at = new Date(env.ctx.Date.now()).toISOString();
    if (!id && call.method === 'post') {
      if (events.has(call.body.id)) return { code: 409, body: { error: { message: 'The requested identifier already exists.' } } };
      events.set(call.body.id, { status: 'confirmed', ...call.body, updated: at }); return { code: 200, body: call.body };
    }
    if (!id && call.method === 'get') {
      let list = [...events.values()];
      if (q.get('showDeleted') !== 'true') list = list.filter(e => e.status !== 'cancelled');
      const f = q.get('privateExtendedProperty');
      if (f) list = list.filter(e => ((e.extendedProperties || {}).private || {})[f.split('=')[0]] === f.split('=')[1]);
      if (q.get('timeMin')) list = list.filter(e => ms(e.end) > Date.parse(q.get('timeMin')) && ms(e.start) < Date.parse(q.get('timeMax')));
      return { code: 200, body: { kind: 'calendar#events', items: list.sort((a, b) => ms(a.start) - ms(b.start)).map(e => JSON.parse(JSON.stringify(e))) } };
    }
    const ev = events.get(id);
    if (!ev) return { code: 404, body: { error: { message: 'Not Found' } } };
    if (call.method === 'get') return { code: 200, body: ev };
    if (call.method === 'patch') { Object.assign(ev, call.body, { updated: at }); return { code: 200, body: ev }; }
    if (call.method === 'delete') { ev.status = 'cancelled'; ev.updated = at; return { code: 204, body: '' }; }
    return { code: 405, body: {} };
  };
}
function world(o = {}) {
  const env = cEnv({ dry: o.dry, props: { CONSOLIDATE_SUGGESTIONS: 'true', CONSOLIDATE_CALENDAR: 'true', ...(o.props || {}) } });
  installCalendar(env);
  quiet(() => { env.setup(); if (o.brief) env.run('setupHandoff'); });
  // The second look is a call of its own: env.look(text) answers it, its prompts are in env.looks.
  const reply = env.gemReply; env.looks = []; env.look = () => [];
  env.gemReply = (c) => {
    const sys = ((c.body.systemInstruction || {}).parts || [{}])[0].text || '';
    if (!/^You look at short pieces of text/.test(sys)) return reply(c);
    const user = c.body.contents[0].parts[0].text, model = env.gemCalls.pop().model; env.looks.push({ user, model, think: (c.body.generationConfig.thinkingConfig || {}).thinkingLevel || '' });
    if (env.lookBreak) { const r = env.lookBreak(model); if (r) return r; }
    const items = env.look(user);
    return { code: 200, body: { candidates: [{ content: { parts: [{ text: typeof items === 'string' ? items : JSON.stringify({ items }) }] } }], usageMetadata: { promptTokenCount: 700, candidatesTokenCount: 90 } } };
  };
  env.setBd([{ h: TODAY }]);
  return env;
}
const go = (env) => quiet(() => env.go());
const type = (env, line, items) => { env.bd.children.splice(1, 0, { text: line + ' ' + AT, heading: 'NORMAL', attrs: {}, doc: env.bd }); if (items) env.say(new RegExp(line.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), items); };
const event = (o) => item({ kind: 'event', confidence: 0.8, ...o });
const list = (env) => [...env.cal.values()].filter(e => e.status !== 'cancelled');
const rowOf = (env, re) => env.rows().find(r => /event|reminder|follow_up|calendar_correction/.test(r.Kind) && re.test(r.Quote));
const his = (env, id, o) => env.cal.set(id, { id, status: 'confirmed', ...o });
const nr = (user, re) => { let n = 0, hit = 0; user.split('\n').forEach(l => { const m = /^#(\d+) \|/.exec(l); if (m) n = Number(m[1]); if (!hit && /^words: /.test(l) && re.test(l)) hit = n; }); return hit; }; // the number of the text with these words
const mail = (env, o, items) => { const m = env.addMail({ from: 'Harbour Clinic <desk@harbour.example>', ...o }); env.say(new RegExp(o.body.slice(0, 30).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), items); return m; };
const CLINIC = 'Your visit with Dr. Rook is confirmed for Wednesday, Dec 2 at 4:00 PM, 12 Quay Road.';
const clinic = (o) => ({ n: 1, what: 'plan', title: 'Visit with Dr. Rook', day: '2026-12-02', time: '16:00', place: '12 Quay Road', sure: 95, change: 'new', ...o });

// The look back has already checked his quote, its date and its source. Exercise
// the real Calendar writer with the same fake primary calendar and server ETags.
const pastFind = (o = {}) => ({ id:'look:abc123:7', n:7, day:'2026-10-02', time:'14:30', kind:'event',
  words:'I went to the kite workshop at 2:30 PM.', line:'Kite workshop', score:94, open:false,
  source:'Test notebook', heading:'October visits', link:'https://example.org/notebook', ...o });
function pastWorld(opts) {
  const env = world(opts), route = env.route;
  env.ctx.NWC = env.ctx.nwcFresh_();
  env.route = call => {
    const res = route(call);
    if (call.method === 'post' && call.body?.id?.startsWith('nve') && res.code === 200) {
      const ev = env.cal.get(call.body.id);
      ev.etag = '"original"';
      res.body = JSON.parse(JSON.stringify(ev));
    }
    if (env.lost === call.method && call.url.includes(BASE) && res.code < 300) {
      env.lost = '';
      return { code:503, body:{ error:{ message:'response lost' } } };
    }
    return res;
  };
  return env;
}
test('look back: a private October entry uses that day’s zone, his exact quote and score, with no alert or invite', () => {
  const env = pastWorld({ props:{ TZ_SCHEDULE:JSON.stringify([{ from:'2026-11-01', tz:'Asia/Kolkata' }]) } });
  const c = env.ctx, f = pastFind();
  assert.equal(c.nveRecover_(f), null);
  const result = c.nveFile_(f), [ev] = list(env);
  assert.equal(result.status, 'filed');
  assert.equal(result.where.id, ev.id);
  assert.match(ev.id, /^[0-9a-v]+$/);
  assert.equal(ev.summary, 'Kite workshop (from consolidator, 94% sure it happened)');
  assert.deepEqual(ev.start, { dateTime:'2026-10-02T22:30:00.000Z', timeZone:'America/Anchorage' });
  assert.equal(ev.end.dateTime, '2026-10-02T23:30:00.000Z');
  assert.deepEqual(ev.reminders, { useDefault:false, overrides:[] });
  assert.equal(ev.visibility, 'private');
  for (const s of [f.words, f.source, f.heading, f.link]) assert.ok(ev.description.includes(s));
  assert.ok(!ev.attendees && !ev.conferenceData);
  assert.equal(c.nveRecover_(f).where.id, ev.id);
  assert.equal(c.nveFile_(f).status, 'filed');
  assert.equal(c.nveFile_(pastFind({ id:'look:abc123:8' })).status, 'there');
  assert.equal(env.calls.filter(x => x.method === 'post').length, 1);
  assert.equal(c.nveUndo_(f, result.where), true);
  assert.equal(c.nveUndo_(f, result.where), true);
  assert.equal(c.nveRecover_(f), null);
  assert.equal(c.nveFile_(f).status, 'out');
  assert.equal(list(env).length, 0);
  const writes = env.calls.filter(x => x.method !== 'get');
  assert.deepEqual(writes.map(w => w.method), ['post','delete']);
  assert.ok(writes.every(w => w.url.endsWith('?sendUpdates=none')));
  assert.equal(writes[1].headers['If-Match'], '"original"');
});
test('look back: a day without a time, past and future reminders, a stop during travel and a missing spring hour', () => {
  const env = pastWorld({ props:{ TZ_WINDOWS:JSON.stringify([{ from:'2026-10-02T08:00:00Z', until:'2026-10-02T11:00:00Z', tz:'Asia/Kolkata' }]) } });
  const add = o => { const r = env.ctx.nveFile_(pastFind(o)); assert.equal(r.status,'filed'); return env.cal.get(r.where.id); };
  const all = add({ time:'', words:'Pinecone exhibition', line:'Imagined concert', score:100 });
  assert.equal(all.summary, 'Pinecone exhibition (from consolidator, 100% sure it happened)');
  assert.doesNotMatch(all.description, /\d:\d\d/);
  assert.ok(env.ctx.nwgEntry_(all).mine, 'the ordinary Calendar reader still recognizes its own unchanged entry');
  assert.deepEqual([all.start,all.end],[{ date:'2026-10-02' },{ date:'2026-10-03' }]);
  assert.deepEqual(all.reminders, { useDefault:false, overrides:[] });
  const past = add({ id:'look:abc123:9',kind:'reminder' });
  assert.equal(past.start.timeZone,'Asia/Kolkata');
  assert.equal(past.start.dateTime,'2026-10-02T09:00:00.000Z');
  assert.equal(past.end.dateTime,'2026-10-02T09:10:00.000Z');
  assert.deepEqual(past.reminders,{ useDefault:false, overrides:[] });
  assert.match(past.summary,/94% sure it happened\)$/);
  const future = add({ id:'look:abc123:10',day:'2026-12-03',kind:'reminder' });
  assert.equal(future.summary,'Kite workshop (from consolidator, 94% sure)');
  assert.deepEqual(future.reminders,{ useDefault:false, overrides:[{ method:'popup', minutes:0 }] });
  assert.equal(future.transparency,'transparent');
  assert.equal(env.ctx.nveFile_(pastFind({ id:'look:abc123:11',day:'2027-03-14',time:'02:30' })).status,'out');
  assert.equal(list(env).length,3);
  for (const opts of [{ dry:true }, { props:{ CONSOLIDATE_CALENDAR:'false' } }]) {
    const off = pastWorld(opts);
    assert.equal(off.ctx.nveFile_(pastFind()).status,'out');
    assert.equal(off.calls.length,0);
  }
});
test('look back: a matching entry even on page two stays his, while another event at the same hour is allowed', () => {
  for (const match of [true,false]) {
    const env = pastWorld(), f = pastFind();
    his(env,'existing',{ summary:match ? 'Kite workshop' : 'Gardening class',start:{ dateTime:'2026-10-02T14:30:00-08:00' },end:{ dateTime:'2026-10-02T15:30:00-08:00' } });
    let pages = 0;
    env.calBreak = c => {
      const q = new URL(c.url).searchParams;
      if (q.has('timeMin') && ++pages === 1) return { code:200, body:{ kind:'calendar#events', nextPageToken:'next' } };
      if (q.has('timeMin')) assert.equal(q.get('pageToken'),'next');
    };
    const result = env.ctx.nveFile_(f);
    assert.equal(pages,2);
    assert.equal(result.status,match ? 'there' : 'filed');
    if (match) assert.equal(result.where,undefined);
    else assert.equal(env.ctx.nveUndo_(f,result.where),true);
    assert.deepEqual(list(env).map(x => x.id),['existing']);
  }
});
test('look back: lost responses and a 409 retry recover only this row’s own marker', () => {
  const env = pastWorld(), c = env.ctx, f = pastFind();
  env.lost = 'post';
  const first = c.nveFile_(f);
  assert.equal(first.status,'filed');
  const id = first.where.id;
  assert.equal(c.nveRecover_(f).where.id,id);
  let stale = true;
  env.calBreak = call => {
    if (stale && call.method === 'get' && call.url.includes(id)) { stale = false; return { code:404, body:{} }; }
    if (call.method === 'get' && call.url.includes('timeMin')) return { code:200, body:{ kind:'calendar#events',items:[] } };
  };
  assert.equal(c.nveFile_(f).status,'filed');
  assert.equal(env.calls.filter(x => x.method === 'post').length,2);
  assert.equal(list(env).length,1);
  env.lost = 'delete';
  assert.throws(() => c.nveUndo_(f,first.where), /503/);
  assert.equal(c.nveUndo_(f,first.where),true);
  assert.equal(list(env).length,0);
  const other = pastWorld();
  his(other,id,{ summary:'His own appointment' });
  assert.equal(other.ctx.nveRecover_(f),null);
  assert.equal(other.ctx.nveFile_(f).status,'there');
  assert.equal(other.ctx.nveUndo_(f,first.where),false);
  assert.equal(list(other).length,1);
});
test('look back: a cancelled match is not restored and an incomplete duplicate search waits', () => {
  const env = pastWorld(), c = env.ctx, f = pastFind();
  his(env,'gone',{ summary:'Kite workshop', status:'cancelled', start:{ date:f.day }, end:{ date:'2026-10-03' } });
  assert.equal(c.nveFile_(f).status,'out');
  env.calBreak = call => call.url.includes('timeMin') && { code:200,body:{items:[],nextPageToken:'repeated'} };
  assert.throws(() => c.nveFile_(f),/search was incomplete/);
  assert.ok(!env.calls.some(x => x.method === 'post'));
  env.calBreak = null;
  assert.equal(c.nveFile_(pastFind({ day:'2026-10-03' })).status,'filed');
});
test('look back: edits, guests and a changed ETag keep the entry. A temporary failure waits for retry', () => {
  for (const edit of [ev => ev.attendees = [{ email:'test@example.org' }], ev => ev.description = ev.description.replace('kite','boat'),
    ev => ev.reminders = { useDefault:true }, ev => ev.summary += '!', ev => ev.etag = '"new"', ev => ev.extendedProperties.private.nve = 'other']) {
    const env = pastWorld(), f = pastFind(), r = env.ctx.nveFile_(f);
    edit(list(env)[0]);
    assert.equal(env.ctx.nveUndo_(f,r.where),false);
    assert.ok(!env.calls.some(c => c.method === 'delete'));
  }
  const env = pastWorld(), c = env.ctx, f = pastFind();
  env.calBreak = call => call.method === 'post' && { code:503,body:{} };
  assert.throws(() => c.nveFile_(f),/503/);
  assert.equal(list(env).length,0);
  env.calBreak = null;
  const r = c.nveFile_(f);
  env.calBreak = call => {
    if (call.method === 'delete') {
      assert.equal(call.headers['If-Match'],'"original"');
      return { code:412,body:{} };
    }
  };
  assert.equal(c.nveUndo_(f,r.where),false);
  assert.equal(list(env).length,1);
  env.calBreak = null;
  assert.equal(c.nveUndo_(f),true,'no saved receipt yet, but the original signature is intact');
});

// ── In it goes ──
test('a confirmed visit in a mail goes in: private, nobody invited, no mail to anyone, his own alerts, and how sure it is', () => {
  const env = world({ brief: true });
  mail(env, { body: CLINIC, subject: 'See you soon' }, [event({ quote: CLINIC, title: 'visit with Dr. Rook', when: 'Wednesday, Dec 2 at 4:00 PM' })]);
  env.look = () => [clinic()];
  go(env);
  const [e] = list(env), post = env.calls.find(c => c.method === 'post');
  assert.equal(list(env).length, 1);
  assert.equal(e.summary, 'Visit with Dr. Rook (from consolidator, 95% sure)');
  assert.equal(e.start.dateTime, '2026-12-03T01:00:00.000Z', '4 PM where he is');
  assert.equal(e.start.timeZone, 'America/Anchorage'); assert.equal(e.end.dateTime, '2026-12-03T02:00:00.000Z');
  assert.equal(e.visibility, 'private'); assert.equal(e.location, '12 Quay Road'); assert.deepEqual(e.reminders, { useDefault: true }); assert.equal(e.transparency, 'opaque');
  assert.match(post.url, /[?&]sendUpdates=none/); assert.ok(!('attendees' in post.body) && !('conferenceData' in post.body));
  assert.match(e.description, /“Your visit with Dr\. Rook is confirmed/); assert.match(e.description, /stays as you leave it\.$/);
  const r = rowOf(env, /Dr\. Rook/);
  assert.equal(r.Status, 'filed'); assert.equal(r.Went_To, 'Calendar: Wed, Dec 2, 4:00 PM, 95% sure'); assert.deepEqual(JSON.parse(r.Plan).where.cal.ids, [e.id]);
  // The second look got the words, whose they are, when they were written, and the subject; the better model was asked, in one call.
  assert.equal(env.looks.length, 1); assert.equal(env.looks[0].model, 'gemini-3.8-flash');
  assert.match(env.looks[0].user, /#1 \| a mail from desk@harbour\.example \| about: See you soon \| written Sunday, Nov 29, 2026/);
  // The brief says how many, never what: it is saved in the app.
  const brief = env.fsVal('brief_today'), line = brief.lines.find(l => l.k === 'In your calendar');
  assert.match(line.t, /^1 new entry since yesterday/); assert.ok(!/Rook/.test(JSON.stringify(brief.lines.filter(l => l.k === 'In your calendar'))));
  const n = env.looks.length; go(env); assert.equal(env.looks.length, n, 'nothing new: no second call'); assert.equal(list(env).length, 1);
});
test('the first look is told to bring everything with a day, only while this step is on', () => {
  const on = world(), off = world({ props: { CONSOLIDATE_CALENDAR_ALL: 'false' } });
  [on, off].forEach(env => { type(env, 'the plum tree is in bloom'); go(env); });
  const sys = (env) => env.gemCalls[0].body.systemInstruction.parts[0].text;
  assert.match(sys(on), /- event: anything with a day that belongs in his calendar/); assert.match(sys(on), /- reminder: he asks to be reminded of something, at a time or on a day\. Also return a task/);
  assert.ok(!/anything with a day that belongs/.test(sys(off))); assert.equal((sys(on).match(/\n- event: /g) || []).length, 1);
});
test('nothing twice: his own entry under another name, the same thing from two sources in one run, and the same thing the next day', () => {
  const env = world();
  his(env, 'own1', { summary: 'dr rook', start: { dateTime: '2026-12-03T01:00:00Z' }, end: { dateTime: '2026-12-03T01:30:00Z' } });
  mail(env, { body: CLINIC }, [event({ quote: CLINIC, title: 'visit' })]);
  env.look = () => [clinic()]; // Gemini does not see it
  go(env);
  assert.equal(list(env).length, 1); assert.equal(rowOf(env, /Dr\. Rook/).Went_To, 'already in his calendar: Wed, Dec 2, 4:00 PM'); assert.equal(rowOf(env, /Dr\. Rook/).Status, 'ignored');
  const e2 = world();
  type(e2, 'quartet with Pat on Tuesday at 7 pm', [event({ quote: 'quartet with Pat on Tuesday at 7 pm', title: 'quartet' })]);
  type(e2, 'Pat says playing starts at seven on Tuesday', [event({ quote: 'playing starts at seven on Tuesday', title: 'playing' })]);
  e2.say(/./, []); e2.model.length = 0;
  e2.say(/./, [event({ quote: 'quartet with Pat on Tuesday at 7 pm', title: 'quartet' }), event({ quote: 'playing starts at seven on Tuesday', title: 'playing' })]);
  e2.look = (u) => { const a = nr(u, /quartet with Pat/), b = nr(u, /playing starts/); const x = [{ n: a, what: 'plan', title: 'Quartet with Pat', day: '2026-12-01', time: '19:00', sure: 85 }, { n: b, what: 'plan', title: 'Playing', day: '2026-12-01', time: '19:00', sure: 80 }].sort((p, q) => p.n - q.n); x[1].like = 1; return x; };
  go(e2);
  assert.equal(list(e2).length, 1, JSON.stringify(list(e2).map(x => x.summary)));
  e2.advance(3600000); type(e2, 'reminder to self: quartet, Tuesday 7 PM, bring water', null); e2.model.length = 0; e2.say(/bring water/, [event({ quote: 'quartet, Tuesday 7 PM, bring water', title: 'quartet' })]);
  e2.look = (u) => { assert.match(u, /"Quartet with Pat"|"Playing"/); return [{ n: 1, what: 'plan', title: 'Quartet', day: '2026-12-01', time: '19:00', sure: 85, same: 1, change: 'same' }]; };
  go(e2);
  assert.equal(list(e2).length, 1);
});
test('"tomorrow" and "on Friday" are counted again from the day the words were written; an hour that is not in the words is at most 60%', () => {
  const env = world();
  type(env, 'pottery with Sam tomorrow at 5 pm', [event({ quote: 'pottery with Sam tomorrow at 5 pm', title: 'pottery' })]); go(env); // first run: no answer
  const run = (line, x) => { const e = world(); type(e, line, [event({ quote: line, title: 'x' })]); e.look = () => [{ n: 1, what: 'plan', title: 'Pottery with Sam', sure: 90, ...x }]; go(e); return list(e)[0]; };
  assert.match(run('pottery with Sam tomorrow at 5 pm', { day: '2026-11-30', time: '17:00' }).summary, /90% sure/);
  const off = run('pottery with Sam tomorrow at 5 pm', { day: '2026-12-01', time: '17:00' });
  assert.equal(off.start.dateTime, '2026-12-01T02:00:00.000Z', 'Monday, Nov 30, 5 PM there'); assert.match(off.summary, /60% sure/);
  const fri = run('pottery with Sam on Friday at 5 pm', { day: '2026-12-03', time: '17:00' }); // a Thursday
  assert.equal(fri.start.dateTime, '2026-12-05T02:00:00.000Z', 'Friday, Dec 4');
  assert.match(run('pottery with Sam on Friday evening', { day: '2026-12-04', time: '18:00' }).summary, /60% sure/);
  assert.match(run('I sat down and booked pottery for the 9th at 5 pm', { day: '2026-12-09', time: '17:00' }).summary, /90% sure/); // "sat" is no Saturday
  const day = run('pottery with Sam on Friday', { day: '2026-12-04' });
  assert.deepEqual([day.start, day.end], [{ date: '2026-12-04' }, { date: '2026-12-05' }]); assert.equal(day.transparency, 'transparent');
});
const session = (lines, format, remove = false) => {
  const env = world({ props: { CONSOLIDATE_DRIVE_SINCE: '2026-11-29T18:00:00Z' } });
  go(env); // an existing installation already knows which received messages it read
  if (format === 'paste') {
    env.newDoc('Brain Dump Pastes Nov 2026', [{ text: TODAY, heading: 'HEADING1' }, "paste (from Nikhil's World, 12:05 PM)", ...lines]);
    type(env, "note: paste: 3 lines, 96 characters, starts 'When can you do the next one?'");
  } else if (format === 'export') {
    require('./drive-fake').installDrive(env, {});
    env.gd.setUp(['ownDoc1']); env.gd.folder('foChats', 'Chats');
    env.gd.put({ id: 'wa', name: 'WhatsApp Chat - Pat.txt', mime: 'text/plain', parent: 'foChats', text: lines.join('\n') });
  } else env.setBd([{ h: TODAY }, ...(format === 'paragraphs' ? lines : [lines.join('\n')])]);
  // Even an optimistic reader cannot build the quote from unrelated turns.
  env.say(/Tomorrow|2pm/, format === 'paste' ? [event({ quote: 'Tomorrow' }), event({ quote: '2pm' })] : [event({ quote: 'Tomorrow, 2pm' })]);
  env.look = () => {
    if (remove) env.bd.children.pop();
    return [{ n: 1, what: 'plan', title: 'Session with Pat', day: '2026-11-30', time: '14:00', sure: 90 }];
  };
  go(env); env.advance(3600000); go(env);
  return env;
};
const chatLines = ['[9:10 AM] Nikhil: When can you do the next one?', '[9:11 AM] Pat: Tomorrow', '[9:12 AM] Pat: 2pm'];
test('one appointment from two neighboring replies with the preceding question as context, including WhatsApp exports', () => {
  for (const format of ['inline', 'paragraphs', 'paste', 'export']) {
    const dated = format === 'export' || format === 'paste';
    const env = session(dated ? chatLines.map(t => t.replace('[', '[11/29/26, ')) : chatLines, format);
    assert.equal(list(env).length, 1, format + ' ' + JSON.stringify(env.rows().map(r => r.Went_To)));
    const [e] = list(env);
    assert.match(e.summary, /^Session with Pat/); assert.equal(e.start.dateTime, '2026-11-30T23:00:00.000Z');
    assert.equal(env.looks.length, 1); assert.match(env.looks[0].user, /When can you do the next one\?/);
    const source = env.gemCalls.map(c => c.body.contents[0].parts[0].text).find(t => /Tomorrow\s+2pm/.test(t));
    assert.match(source, /When can you do the next one\?/);
    const row = rowOf(env, /Tomorrow/);
    assert.equal(row.Status, 'filed'); assert.equal(JSON.parse(row.Plan).u.speaker, 'Pat');
    assert.match(row.Quote, /^Tomorrow\s+2pm$/);
    correct(env, /Tomorrow/, 'ignore'); go(env); go(env); assert.equal(list(env).length, 0);
  }
});
test('an appointment quote cannot cross people, an interruption, a long gap or a day, or survive a deleted message', () => {
  for (const lines of [
    [...chatLines.slice(0, 2), '[9:12 AM] Jo: 2pm'],
    [...chatLines.slice(0, 2), '[9:11 AM] Jo: wait', chatLines[2]],
    [...chatLines.slice(0, 2), '[9:37 AM] Pat: 2pm'],
    ['[11/28/26, 9:11 AM] Pat: Tomorrow', '[11/29/26, 9:12 AM] Pat: 2pm']
  ]) {
    const env = session(lines, 'inline');
    assert.equal(list(env).length, 0); assert.equal(env.looks.length, 0);
  }
  const removed = session(chatLines, 'paragraphs', true);
  assert.equal(removed.looks.length, 1); assert.equal(list(removed).length, 0);
  assert.match(rowOf(removed, /Tomorrow/).Went_To, /no longer there/);
});
// A second calendar reading can disagree with the original sentence. Use a clock
// independent of the mail fixtures and the Google date parser's idea of a day.
function planAt(now, quote, answer, props = {}) {
  const env = cEnv({ now, rows: [], props: { CONSOLIDATE_CALENDAR: 'true', ...props } });
  installCalendar(env); quiet(() => env.setup());
  const c = env.ctx;
  c.NWC = c.nwcFresh_();
  const candidate = c.nwgCandidate_({ it: { kind: 'event', quote }, u: { srcKey: 'app', when: c.Date.now(), text: quote } });
  env.say(/./, [{ n: 1, what: 'plan', sure: 95, title: 'Drawing class', ...answer }]);
  c.nwgDo_([candidate], {});
  return list(env)[0];
}
test('a single written date wins over a wrong answer, also across New Year, but two dates stay distinct', () => {
  const day = (quote, day, now = '2026-12-31T19:00:00Z') => planAt(now, quote, { day }).start.date;
  assert.equal(day('Drawing class on Jan 4', '2027-01-05'), '2027-01-04');
  assert.equal(day('Drawing class on Jan 4, 2027', null), '2027-01-04');
  assert.equal(day('Drawing class on 4th of January', '2026-01-04'), '2027-01-04');
  assert.equal(day('Drawing class on 2027-01-04', '2027-01-05'), '2027-01-04');
  assert.equal(day('Drawing class on Dec 31', '2027-12-31', '2027-01-02T19:00:00Z'), '2026-12-31');
  assert.equal(day('Drawing class on Jan 4 and Jan 7', '2027-01-07'), '2027-01-07');
  assert.equal(day('Drawing class on Jan 4 and 7', '2027-01-07'), '2027-01-07');
  assert.equal(day('Drawing class on 4–7 January', '2027-01-04'), '2027-01-04');
  assert.equal(day('Drawing class 4 to 7 January', '2027-01-04'), '2027-01-04');
  assert.equal(day('Drawing class moved from Jan 4 to Friday', '2027-01-08'), '2027-01-08');
  assert.equal(day('Drawing class on Jan 4 moved to Friday', '2027-01-08'), '2027-01-08');
  assert.equal(day('Drawing class is on Friday instead of Jan 4', '2027-01-08'), '2027-01-08');
});
test('a clock in the missing hour is never moved to another time, for either end of an appointment', () => {
  const at = (time, end) => planAt('2027-03-13T20:00:00Z', 'Drawing class tomorrow at ' + time + (end ? ' to ' + end : ''), { day: '2027-03-14', time, end });
  assert.equal(at('01:30').start.dateTime, '2027-03-14T10:30:00.000Z');
  assert.equal(at('02:30'), undefined);
  assert.equal(at('01:30', '02:30'), undefined);
  assert.equal(at('03:30').start.dateTime, '2027-03-14T11:30:00.000Z');
});
test('two stops in a day get their own clocks, leaving date-only and explicitly zoned times alone', () => {
  const props = { TIME_ZONE: 'Asia/Kolkata', TZ_SCHEDULE: JSON.stringify([{ from: '2027-03-05', tz: 'America/Anchorage' }]),
    TZ_WINDOWS: JSON.stringify([{ from: '2027-03-05T06:30Z', until: '2027-03-05T08:30Z', tz: 'Europe/Berlin' },
      { from: '2027-03-05T12:00-08:00', until: '2027-03-05T14:00-08:00', tz: 'America/Los_Angeles' },
      { from: '2027-03-05', until: '2027-03-06', tz: 'Asia/Tokyo' }, null]) };
  const c = world({ props }).ctx;
  const stamp = utc => c.nwiFmt_(new Date(utc), 'yyyy-MM-dd HH:mm');
  assert.equal(stamp('2027-03-04T20:40Z'), '2027-03-05 02:10');
  assert.equal(stamp('2027-03-05T06:30Z'), '2027-03-05 07:30');
  assert.equal(stamp('2027-03-05T08:30Z'), '2027-03-05 14:00');
  assert.equal(stamp('2027-03-05T21:15Z'), '2027-03-05 13:15');
  assert.equal(stamp('2027-03-06T04:30Z'), '2027-03-05 19:30');
  assert.equal(c.nwiTz_('2027-03-05'), 'America/Anchorage');
  const at = zone => planAt('2027-03-04T12:00Z', 'Drawing class on Mar 5 at 08:30 ' + (zone || ''), { day: '2027-03-05', time: '08:30', zone }, props).start;
  assert.equal(at().dateTime, '2027-03-05T07:30:00.000Z');
  assert.equal(at('Asia/Kolkata').dateTime, '2027-03-05T03:00:00.000Z');
});
test('what is over goes in as something that happened, with no alert; a last day gets two, and a parcel none', () => {
  const env = world(), had = 'yesterday at 10 am I had the first pottery class', trial = 'Your free trial of Lantern ends on December 6 and then costs $7 a month.', box = 'Your parcel with the lamp arrives on Tuesday, Dec 1.';
  type(env, had, [event({ quote: had, title: 'pottery class' })]);
  mail(env, { body: trial, from: 'Lantern <no-reply@lantern.example>' }, [event({ quote: trial, title: 'trial' })]); mail(env, { body: box, from: 'Post <no-reply@post.example>' }, [event({ quote: box, title: 'parcel' })]);
  env.look = (u) => [{ n: nr(u, /pottery/), what: 'happened', title: 'First pottery class', day: '2026-11-28', time: '10:00', sure: 85 }, { n: nr(u, /Lantern/), what: 'last_day', title: 'Lantern trial turns into $7 a month', day: '2026-12-06', time: '09:00', sure: 95 },
    { n: nr(u, /lamp/), what: 'arrives', title: 'Parcel with the lamp', day: '2026-12-01', sure: 90 }];
  go(env);
  const [a, c, b] = list(env).sort((x, y) => String(x.start.dateTime || x.start.date) < String(y.start.dateTime || y.start.date) ? -1 : 1);
  assert.equal(a.summary, 'First pottery class (from consolidator, 85% sure it happened)'); assert.deepEqual(a.reminders, { useDefault: false, overrides: [] }); assert.equal(a.colorId, '8');
  assert.deepEqual(b.start, { date: '2026-12-06' }); assert.deepEqual(b.reminders.overrides.map(x => x.minutes), [2280, 840]); assert.equal(b.transparency, 'transparent');
  assert.deepEqual(c.start, { date: '2026-12-01' }); assert.deepEqual(c.reminders.overrides, []);
});
test('sign-ins, codes, adverts, work, private lines and what has no day never reach the second look', () => {
  const env = world();
  mail(env, { body: 'New sign-in to your account on Friday at 9:12 AM.', from: 'Accounts <no-reply@accounts.example>' }, [event({ quote: 'New sign-in to your account on Friday at 9:12 AM.' })]);
  mail(env, { body: 'Flash sale: 30% off, offer ends Friday.', from: 'Shop <no-reply@shop.example>' }, [event({ quote: 'Flash sale: 30% off, offer ends Friday.' })]);
  type(env, 'meeting about the mentor caseloads on Tuesday at 9', [event({ quote: 'meeting about the mentor caseloads on Tuesday at 9' })]);
  type(env, 'private: the thing on Friday at 9', [event({ quote: 'the thing on Friday at 9' })]);
  type(env, 'we should really paint the boat', [event({ quote: 'we should really paint the boat' })]);
  env.look = () => { throw new Error('asked'); };
  go(env);
  assert.equal(env.looks.length, 0); assert.equal(env.calls.filter(c => c.method !== 'get').length, 0);
  assert.ok(env.rows().filter(r => r.Kind === 'event').every(r => r.Status === 'ignored'), JSON.stringify(env.rows().map(r => [r.Kind, r.Status, r.Went_To])));
});
test('his work entries are shown to Gemini as "Work event, busy" only', () => {
  const env = world(); his(env, 'w', { summary: 'VINE mentor call with Jo Example', start: { dateTime: '2026-12-02T19:00:00Z' }, end: { dateTime: '2026-12-02T20:00:00Z' } });
  type(env, 'pottery with Sam on Friday', [event({ quote: 'pottery with Sam on Friday' })]); go(env);
  assert.match(env.looks[0].user, /Work event, busy/); assert.ok(!/Jo Example|VINE/.test(env.looks[0].user));
});
test('a series of his is shown a few times only, and still counts in the check for doubles', () => {
  const env = world();
  for (let i = 0; i < 12; i++) his(env, 's' + i, { recurringEventId: 'series', summary: 'Mending circle', start: { dateTime: new Date(Date.parse('2026-12-01T17:00:00Z') + i * 7 * 86400000).toISOString() }, end: { dateTime: new Date(Date.parse('2026-12-01T18:00:00Z') + i * 7 * 86400000).toISOString() } });
  type(env, 'mending circle on January 26 at 8 am', [event({ quote: 'mending circle on January 26 at 8 am' })]);
  env.look = () => [{ n: 1, what: 'plan', title: 'Mending circle', day: '2027-01-26', time: '08:00', sure: 85 }]; go(env);
  assert.equal((env.looks[0].user.match(/Mending circle/g) || []).length, 4); assert.equal(list(env).length, 12);
});

// ── Moved, off, changed, deleted ──
const booked = () => { const env = world(); mail(env, { body: CLINIC }, [event({ quote: CLINIC, title: 'visit' })]); env.look = () => [clinic()]; go(env); env.advance(3600000); env.model.length = 0; return env; };
test('moved: its own entry goes to the new time; one he changed stays, and the new time is put next to it with a question mark', () => {
  const env = booked(), MOVE = 'Your visit with Dr. Rook has moved to Thursday, Dec 3 at 11:00 AM.';
  mail(env, { body: MOVE }, [event({ quote: MOVE, title: 'visit' })]);
  env.look = (u) => { assert.match(u, /\[1,"2026-12-02 16:00","17:00","Visit with Dr\. Rook"\]/); return [clinic({ day: '2026-12-03', time: '11:00', same: 1, change: 'moved', sure: 93 })]; };
  go(env);
  assert.equal(list(env).length, 1); assert.equal(list(env)[0].start.dateTime, '2026-12-03T20:00:00.000Z'); assert.equal(list(env)[0].summary, 'Visit with Dr. Rook (from consolidator, 93% sure)'); assert.equal(list(env)[0].location, '12 Quay Road');
  assert.match(rowOf(env, /has moved/).Went_To, /^Calendar: moved to Thu, Dec 3, 11:00 AM/);
  // Its mark goes along, so it can still be moved again or taken out.
  env.advance(3600000); env.model.length = 0; const OFF = 'Your visit with Dr. Rook on Thursday, Dec 3 is cancelled.';
  mail(env, { body: OFF }, [event({ quote: OFF, title: 'visit' })]); env.look = () => [clinic({ day: '2026-12-03', time: null, same: 1, change: 'cancelled' })]; go(env);
  assert.equal(list(env).length, 0); assert.match(rowOf(env, /is cancelled/).Went_To, /^Calendar: taken out, it is off \(Thu, Dec 3, 11:00 AM\)/);
  const mine = booked(); list(mine)[0].summary = 'Dr. Rook!! (bring the letter)';
  mail(mine, { body: MOVE }, [event({ quote: MOVE, title: 'visit' })]); mine.look = () => [clinic({ day: '2026-12-03', time: '11:00', same: 1, change: 'moved', sure: 93 })]; go(mine);
  assert.deepEqual(list(mine).map(e => e.summary).sort(), ['Dr. Rook!! (bring the letter)', 'Visit with Dr. Rook (moved? from consolidator, 93% sure)']);
});
test('a room change keeps the booked time in its own zone even across midnight at home', () => {
  for (const [zone, time, day, at] of [
    ['Europe/Berlin', '10:00', null, '2026-12-02T09:00:00.000Z'],
    ['America/Los_Angeles', '20:00', '2026-12-02', '2026-12-03T04:00:00.000Z']
  ]) {
    const env = world({ props: { TIME_ZONE: 'Asia/Kolkata' } });
    update(env, 'Your visit is booked on Dec 2 at ' + time + ' in Lower studio, ' + zone, { time, zone, minutes: 45, place: 'Lower studio' });
    env.advance(3600000); env.model.length = 0;
    update(env, 'Your visit on Dec 2 moved to Upper studio.', { day, time: null, same: 1, change: 'moved', place: 'Upper studio' });
    assert.equal(list(env).length, 1);
    const [visit] = list(env);
    assert.deepEqual(visit.start, { dateTime: at, timeZone: zone });
    assert.equal(Date.parse(visit.end.dateTime) - Date.parse(at), 45 * 60000);
    assert.equal(visit.location, 'Upper studio');
  }
});
test('a room notice that repeats the clock keeps the booked zone unless it explicitly changes', () => {
  for (const zone of ['', 'Asia/Tokyo']) {
    const env = world({ props: { TIME_ZONE: 'Asia/Kolkata' } });
    update(env, 'Your visit is booked Dec 2 at 20:00 Los Angeles time in Lower studio.',
      { time: '20:00', zone: 'America/Los_Angeles', minutes: 45, place: 'Lower studio' });
    env.advance(3600000); env.model.length = 0;
    update(env, 'Your Dec 2 visit at 20:00' + (zone ? ' Tokyo time' : '') + ' moved to Upper studio.',
      { time: '20:00', zone, same: 1, change: 'moved', place: 'Upper studio' });
    const [visit] = list(env);
    assert.equal(list(env).length, 1);
    assert.equal(visit.location, 'Upper studio');
    assert.equal(visit.start.timeZone, zone || 'America/Los_Angeles');
    assert.equal(visit.start.dateTime, zone ? '2026-12-02T11:00:00.000Z' : '2026-12-03T04:00:00.000Z');
  }
});
test('the new room follows a move, a time change alone keeps it and a room he edits is left alone', () => {
  const env = booked(), first = list(env)[0];
  const move = (time, place, guess = place) => {
    env.advance(3600000); env.model.length = 0;
    update(env, 'Your visit with Dr. Rook moved to Dec 2' + (time ? ' at ' + time : '') + (place ? ' in ' + place : ''), { time, same: 1, change: 'moved', place: guess });
    assert.equal(list(env).length, 1);
    assert.equal(list(env)[0].id, first.id);
  };
  move('16:30', 'North room');
  assert.equal(first.location, 'North room');
  move(null, 'South room');
  assert.equal(first.location, 'South room');
  assert.equal(first.start.dateTime, '2026-12-03T01:30:00.000Z');
  move('16:45', null, 'Invented room');
  assert.equal(first.location, 'South room');
  move('17:00', null);
  assert.equal(first.location, 'South room');
  assert.equal(first.start.dateTime, '2026-12-03T02:00:00.000Z');
  first.location = 'A different room';
  move('17:00', 'West room');
  assert.equal(first.location, 'A different room');
});

// Run the departure step against the same fake calendar. Keep the route deterministic.
function departure() {
  const env = world(), c = env.ctx, at = c.Date.now() + 120 * 60000;
  c.NWC = c.nwcFresh_();
  c.nwgHome_ = () => '5 Test Lane';
  c.nwgWay_ = (_, place) => place === 'Gate 1' ? 15 : 20;
  his(env, 'visit', { summary: 'Drawing class', location: 'Gate 1',
    start: { dateTime: new Date(at).toISOString() }, end: { dateTime: new Date(at + 3600000).toISOString() } });
  const run = () => c.nwgLeave_();
  const saved = () => c.nwiBigJson_('NWG_LEAVE', {}).visit;
  const drives = () => list(env).filter(x => x.id !== 'visit');
  run();
  const [drive] = drives();
  assert.match(drive.description, /Gate 1/);
  drive.etag = '"v1"';
  return { env, run, saved, drives, drive, visit: env.cal.get('visit') };
}
test('a switch to video retires a drive even with the same address or just 40 minutes left', () => {
  for (const patch of [{ summary: 'Zoom visit' }, { location: 'https://video.example/test' }, { location: '' }, {}]) {
    const { env, visit, run, drives, saved } = departure();
    Object.assign(visit, patch);
    if (!patch.summary) env.advance(80 * 60000);
    run(); run();
    const active = !Object.keys(patch).length;
    assert.equal(drives().length, active ? 1 : 0);
    assert.equal(!!saved()?.by, active);
    assert.equal(env.calls.filter(x => x.method === 'delete').length, active ? 0 : 1);
  }
});
test('a retry after POST reconciles the actual route before saving the brief, without rewriting a matching reminder', () => {
  for (const moved of [true, false]) {
    const { env, visit, drive, drives, run, saved } = departure();
    env.ctx.nwiSetBigJson_('NWG_LEAVE', {}); // the prior POST succeeded, then the run stopped
    if (moved) visit.location = 'Gate 3';
    run(); run();
    assert.equal(drives().length, 1);
    assert.equal(env.calls.filter(x => x.method === 'post').length, 2);
    const patches = env.calls.filter(x => x.method === 'patch');
    assert.equal(patches.length, moved ? 1 : 0);
    if (moved) assert.equal(patches[0].headers['If-Match'], '"v1"');
    assert.ok(drive.description.includes(visit.location));
    assert.equal(saved().by, Date.parse(drive.start.dateTime));
    assert.equal(saved().min, moved ? 20 : 15);
  }
});
test('a same-length edit or a changed alert makes a departure his, also on retry and when the visit goes online', () => {
  for (const retry of [false, true]) {
    const { env, drive, visit, run, drives, saved } = departure();
    if (retry) env.ctx.nwiSetBigJson_('NWG_LEAVE', {});
    drive.description = drive.description.replace('Gate 1', 'Gate 2');
    visit.location = 'Gate 3'; run();
    assert.match(drive.description, /Gate 2/);
    assert.equal(saved()?.by, undefined);
    assert.equal(env.calls.filter(x => x.method === 'patch').length, 0);
    visit.summary = 'Zoom visit'; run();
    assert.equal(drives().length, 1);
  }
  const { drive, visit, run, drives } = departure();
  drive.reminders.overrides[0].minutes = 15;
  visit.location = ''; run();
  assert.equal(drives().length, 1);
});
test('old departure text must still match before upgrading it to the exact description check', () => {
  for (const edited of [false, true]) {
    const { env, drive, visit, run } = departure();
    delete drive.extendedProperties.private.nwText;
    if (edited) drive.description = drive.description.replace('Gate 1', 'Gate 2');
    env.ctx.nwiSetBigJson_('NWG_LEAVE', { visit: { id: drive.id, at: Date.parse(visit.start.dateTime) } });
    run();
    assert.equal(!!drive.extendedProperties.private.nwText, !edited);
    visit.location = 'Gate 3'; run();
    assert.match(drive.description, edited ? /Gate 2/ : /Gate 3/);
  }
});
test('a move between the ownership read and the patch cannot overwrite a new owner edit', () => {
  const { env, visit, drive, run, saved } = departure();
  visit.location = 'Gate 3';
  env.calBreak = c => {
    if (c.method !== 'patch') return;
    drive.etag = '"v2"'; drive.description = 'TEST owner edit';
    if (c.headers['If-Match'] === '"v1"') return { code: 412, body: {} };
  };
  assert.throws(run, /412/);
  assert.equal(saved().min, 15);
  env.calBreak = null; run();
  assert.equal(drive.description, 'TEST owner edit');
  assert.equal(saved()?.by, undefined);
});
test('off: an entry of his own stays, and the brief asks him to look, with the day and the time and no name', () => {
  const env = world({ brief: true }); his(env, 'own1', { summary: 'Rook, teeth', start: { dateTime: '2026-12-03T01:00:00Z' }, end: { dateTime: '2026-12-03T01:30:00Z' } });
  const OFF = 'Your visit with Dr. Rook on Wednesday, Dec 2 is cancelled.'; mail(env, { body: OFF }, [event({ quote: OFF, title: 'visit' })]);
  env.look = () => [clinic({ same: 1, change: 'cancelled' })]; go(env);
  assert.equal(list(env).length, 1); assert.equal(env.calls.filter(c => c.method !== 'get').length, 0);
  const line = env.fsVal('brief_today').asks.find(l => l.k === 'Is it off?');
  assert.equal(line.need, 1, 'three local days away');
  assert.match(line.t, /is off: Wed, Dec 2, 4:00 PM\. Your entry is still there/); assert.ok(!/Rook/.test(JSON.stringify(line)));
  // Something that is off and was never in there puts nothing in.
  const e2 = world(); mail(e2, { body: OFF }, [event({ quote: OFF, title: 'visit' })]); e2.look = () => [clinic({ change: 'cancelled' })]; go(e2);
  assert.equal(list(e2).length, 0); assert.match(rowOf(e2, /is cancelled/).Went_To, /it is off, and it was not in there/);
});
test('filing a second visit in the same message does not settle the cancellation of his own visit', () => {
  const env = world({ brief: true });
  his(env, 'own1', { summary: 'Rook, teeth', start: { dateTime: '2026-12-03T01:00:00Z' }, end: { dateTime: '2026-12-03T01:30:00Z' } });
  const body = 'Your visit with Dr. Rook on Wednesday, Dec 2 is cancelled. Your visit with Dr. Wren is confirmed for Dec 4 at 3:00 PM.';
  mail(env, { body }, [event({ quote: body, title: 'visit' })]);
  env.look = () => [clinic({ same: 1, change: 'cancelled' }), clinic({ title: 'Visit with Dr. Wren', day: '2026-12-04', time: '15:00' })];
  const questions = () => (env.fsVal('brief_today').asks || []).filter(x => x.k === 'Is it off?');
  go(env);
  const added = list(env).find(e => /Wren/.test(e.summary)), row = rowOf(env, /is cancelled/);
  assert.equal(row.Status, 'filed'); assert.deepEqual(JSON.parse(row.Plan).where.cal.ids, [added.id]);
  assert.equal(questions().length, 1); assert.equal(questions()[0].need, 1);
  const id = questions()[0].id;
  env.advance(3600000); go(env);
  assert.deepEqual(questions().map(q => q.id), [id]); assert.equal(questions()[0].need, 1);
  env.cal.delete('own1'); env.advance(3600000); go(env);
  assert.equal(questions().length, 0); assert.deepEqual(list(env), [added]);
  assert.deepEqual(env.calls.filter(c => c.method !== 'get').map(c => c.method), ['post']);
});
test('a distant cancellation waits, comes into the brief three local days out, and disappears if he moved or removed the entry', () => {
  for (const changed of ['move', 'remove']) {
    const env = world({ brief: true }); his(env, 'own2', { summary: 'Boat show with Pat', start: { dateTime: '2026-12-05T01:00:00Z' }, end: { dateTime: '2026-12-05T02:00:00Z' } });
    const OFF = 'Your boat show on Friday, Dec 4 is cancelled.'; mail(env, { body: OFF }, [event({ quote: OFF, title: 'Boat show' })]);
    env.look = () => [clinic({ title: 'Boat show', day: '2026-12-04', same: 1, change: 'cancelled' })];
    const alert = () => (env.fsVal('brief_today').asks || []).find(x => /^cal:off:/.test(x.id));
    go(env); assert.equal(!!alert().need, false); assert.doesNotMatch(JSON.stringify(alert()), /Pat|Boat|own2/);
    env.advance(48 * 3600000); go(env); assert.equal(alert().need, 1);
    if (changed === 'move') env.cal.get('own2').start.dateTime = '2026-12-05T01:30:00Z'; else env.cal.delete('own2');
    env.advance(3600000); go(env); assert.equal(alert(), undefined); assert.equal(env.calls.filter(c => c.method !== 'get').length, 0);
  }
});
test('fresh confirmation of that same event retires the cancellation, a question cannot', () => {
  const env = world({ brief: true }); his(env, 'own3', { summary: 'Visit with Dr. Rook', start: { dateTime: '2026-12-03T01:00:00Z' }, end: { dateTime: '2026-12-03T02:00:00Z' } });
  const send = (body, change) => {
    env.advance(3600000); env.model.length = 0; mail(env, { body, internalDate: env.ctx.Date.now() - 60000 }, [event({ quote: body, title: 'visit' })]);
    env.look = () => [clinic({ same: 1, change })]; go(env);
    return (env.fsVal('brief_today').asks || []).filter(x => /^cal:off:/.test(x.id)).length;
  };
  assert.equal(send('Your visit with Dr. Rook on Wednesday, Dec 2 is cancelled.', 'cancelled'), 1);
  assert.equal(send('Is your visit with Dr. Rook on Wednesday, Dec 2 still on?', 'same'), 1);
  assert.equal(send('If your visit with Dr. Rook on Wednesday, Dec 2 is confirmed, arrive early.', 'same'), 1);
  assert.equal(send('Your visit with Dr. Rook on Wednesday, Dec 2 is confirmed for 4:00 PM.', 'same'), 0);
  assert.equal(list(env).length, 1); assert.equal(env.calls.filter(c => c.method !== 'get').length, 0);
});
test('what he deletes is not written again, and Gemini is shown its name as something he does not want there', () => {
  const env = booked(); list(env)[0].status = 'cancelled';
  const AGAIN = 'Reminder: your visit with Dr. Rook is on Wednesday, Dec 2 at 4:00 PM.'; mail(env, { body: AGAIN }, [event({ quote: AGAIN, title: 'visit' })]); env.look = () => [clinic()]; go(env);
  assert.equal(list(env).length, 0); assert.equal(rowOf(env, /^Reminder: your visit/).Went_To, 'he took this out of the calendar before');
  env.advance(26 * 3600000); env.model.length = 0; type(env, 'pottery with Sam on Friday', [event({ quote: 'pottery with Sam on Friday' })]); go(env);
  assert.match(env.looks[env.looks.length - 1].user, /took entries like these out again, so things like them are "none": \["Visit with Dr\. Rook"\]/);
});
function correct(env, re, value) { const t = env.gs[env.logId()].tabs.Log, i = t.findIndex((r, n) => n && re.test(String(r[4]))); t[i][8] = value; }
test('Correct_To "ignore" takes its entry out, "event" puts one in that was left out', () => {
  const env = booked(); correct(env, /Dr\. Rook/, 'ignore'); go(env);
  assert.equal(list(env).length, 0); assert.match(rowOf(env, /Dr\. Rook/).Went_To, /^corrected: ignore \(taken out of the calendar\)/);
  const kept = booked(); list(kept)[0].start.dateTime = '2026-12-03T02:00:00.000Z'; correct(kept, /Dr\. Rook/, 'ignore'); go(kept);
  assert.equal(list(kept).length, 1); assert.match(rowOf(kept, /Dr\. Rook/).Went_To, /he changed the calendar entry, so it stays/);
  const e2 = world(); type(e2, 'the lantern walk is on Friday at 6 pm', [event({ quote: 'the lantern walk is on Friday at 6 pm' })]); e2.look = () => [{ n: 1, what: 'none', sure: 10, why: 'not clear that he goes' }]; go(e2);
  assert.equal(list(e2).length, 0); assert.match(rowOf(e2, /lantern walk/).Went_To, /^not for the calendar: not clear that he goes/);
  correct(e2, /lantern walk/, 'event'); e2.look = () => [{ n: 1, what: 'plan', title: 'Lantern walk', day: '2026-12-04', time: '18:00', sure: 40 }]; go(e2);
  assert.equal(list(e2)[0].summary, 'Lantern walk (from consolidator, 90% sure)'); assert.match(rowOf(e2, /lantern walk/).Went_To, /^corrected to event/);
});

// ── From before, by hand, and when something fails ──
test('what was held back before this step was there is looked at too, the oldest first; what he corrected is left alone', () => {
  const env = world({ props: { CONSOLIDATE_CALENDAR_ALL: 'false' } });
  type(env, 'maybe the kite festival with Jo on Saturday afternoon', [event({ quote: 'maybe the kite festival with Jo on Saturday afternoon', title: 'kite festival' })]); go(env); env.model.length = 0;
  type(env, 'maybe the boat tour on Friday morning', [event({ quote: 'maybe the boat tour on Friday morning', title: 'boat tour' })]); go(env); env.model.length = 0; correct(env, /boat tour/, 'ignore'); go(env);
  assert.equal(rowOf(env, /kite/).Status, 'check'); assert.equal(env.looks.length, 0);
  env.props.CONSOLIDATE_CALENDAR_ALL = 'true'; env.advance(3600000);
  env.look = (u) => { assert.ok(!/boat tour/.test(u)); return [{ n: 1, what: 'plan', title: 'Kite festival with Jo', day: '2026-12-05', sure: 55 }]; };
  go(env);
  assert.equal(list(env).length, 1); assert.equal(rowOf(env, /kite/).Status, 'filed'); assert.match(rowOf(env, /boat tour/).Went_To, /^corrected: ignore/);
  assert.equal(env.looks[0].think, 'LOW', 'the older rows are read quickly');
  const n = env.looks.length; go(env); assert.equal(env.looks.length, n, 'they are looked at once');
  // Rows of its first hour that got no answer, with no reason, are gone through once more; the others are left as they are.
  const r = env.gs[env.logId()].tabs.Log.find(x => /boat tour/.test(x[4])), H = ['Time', 'Source', 'Source_Link', 'Kind', 'Quote', 'Went_To', 'Confidence', 'Status', 'Correct_To'];
  r[H.indexOf('Correct_To')] = ''; r[H.indexOf('Status')] = 'ignored'; r[H.indexOf('Went_To')] = 'nothing for the calendar'; delete env.props.CALENDAR_BACK_V; env.advance(3600000);
  env.look = (u) => { assert.ok(!/kite/.test(u.split('<<<CONTENT')[1])); return [{ n: 1, what: 'plan', title: 'Boat tour', day: '2026-12-04', sure: 55 }]; }; go(env); assert.equal(list(env).length, 2); const m = env.looks.length; go(env); assert.equal(env.looks.length, m);
});
test('a few old words without the ones around them are at most half sure', () => {
  const env = world({ props: { CONSOLIDATE_CALENDAR_ALL: 'false' } }); mail(env, { from: 'Nikhil <me@example.org>', own: true, body: 'tomorrow\'s beginner juggling' }, [event({ quote: 'tomorrow\'s beginner juggling', title: 'juggling' })]); go(env);
  const L = env.gs[env.logId()].tabs.Log, r = L.find(x => /juggling/.test(x[4])); if (!r) return; const p = JSON.parse(r[11]); delete p.u.around; p.u.when = '2026-11-20T20:00:00.000Z'; r[11] = JSON.stringify(p); r[7] = 'check'; r[5] = 'check: held back';
  env.props.CONSOLIDATE_CALENDAR_ALL = 'true'; env.advance(3600000); env.look = () => [{ n: 1, what: 'happened', title: 'Beginner juggling', day: '2026-11-21', sure: 80 }]; go(env);
  assert.deepEqual(list(env).map(e => e.summary), ['Beginner juggling (from consolidator, 50% sure it happened)']);
});
test('a run that has no time or no calls left leaves them for the next one, and an answer that cannot be read is said once', () => {
  const env = world(); type(env, 'the kite festival is on Saturday at 2 pm', [event({ quote: 'the kite festival is on Saturday at 2 pm' })]);
  env.lookBreak = () => ({ code: 503, body: {} }); go(env);
  assert.equal(list(env).length, 0); assert.match(rowOf(env, /kite/).Went_To, /goes to this run's calendar step/);
  env.lookBreak = null; env.look = () => [{ n: 1, what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }]; env.advance(3600000); go(env);
  assert.equal(list(env).length, 1); assert.equal(rowOf(env, /kite/).Status, 'filed');
  const e2 = world(); type(e2, 'the kite festival is on Saturday at 2 pm', [event({ quote: 'the kite festival is on Saturday at 2 pm' })]); e2.look = () => 'not json {'; go(e2);
  assert.match(rowOf(e2, /kite/).Went_To, /could not read the answer/); const n = e2.looks.length; e2.advance(3600000); go(e2); assert.equal(e2.looks.length, n);
  // The better model is not there: the usual one is asked.
  const e3 = world(); type(e3, 'the kite festival is on Saturday at 2 pm', [event({ quote: 'the kite festival is on Saturday at 2 pm' })]);
  e3.lookBreak = (model) => (model === 'gemini-3.8-flash' ? { code: 404, body: { error: { message: 'no such model' } } } : null); e3.look = env.look; go(e3);
  assert.deepEqual(e3.looks.map(x => x.model), ['gemini-3.8-flash', 'gemini-3.5-flash-lite']); assert.equal(list(e3).length, 1);
});
test('a Calendar that answers with an error once: the row waits, and the next run does not put it in twice', () => {
  const env = world(); type(env, 'the kite festival is on Saturday at 2 pm', [event({ quote: 'the kite festival is on Saturday at 2 pm' })]);
  env.look = () => [{ n: 1, what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }];
  env.calBreak = (c) => (c.method === 'post' ? { code: 503, body: {} } : null); go(env); assert.equal(list(env).length, 0); assert.equal(rowOf(env, /kite/).Status, 'check');
  env.calBreak = null; env.advance(3600000); go(env); assert.equal(list(env).length, 1); go(env); assert.equal(list(env).length, 1);
});
test('Google does not let the script write there: the row waits, nothing is passed over, and it goes in once he has said yes', () => {
  const env = world({ brief: true }); type(env, 'the kite festival is on Saturday at 2 pm', [event({ quote: 'the kite festival is on Saturday at 2 pm' })]);
  env.look = () => [{ n: 1, what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }];
  env.calBreak = (c) => (c.method === 'post' ? { code: 403, body: { error: { message: 'Request had insufficient authentication scopes.' } } } : null); go(env);
  assert.equal(list(env).length, 0); assert.equal(rowOf(env, /kite/).Status, 'check'); assert.match(rowOf(env, /kite/).Went_To, /goes to this run's calendar step/);
  env.calBreak = null; env.advance(3600000); go(env); assert.equal(list(env).length, 1); assert.equal(rowOf(env, /kite/).Status, 'filed');
});
test('a text that got no answer is asked about once more, by itself, and sees what was just put in', () => {
  const env = world(); type(env, 'the kite festival is on Saturday at 2 pm', null); type(env, 'pottery with Sam on Monday at 5 pm', null); type(env, 'the ferns like the shade on Sunday', null);
  env.say(/./, [event({ quote: 'the kite festival is on Saturday at 2 pm' }), event({ quote: 'pottery with Sam on Monday at 5 pm' }), event({ quote: 'the ferns like the shade on Sunday' })]);
  env.look = (u) => (env.looks.length === 1 ? [{ n: nr(u, /kite/), what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }] : [{ n: nr(u, /pottery/), what: 'plan', title: 'Pottery with Sam', day: '2026-11-30', time: '17:00', sure: 85 }]); go(env);
  assert.equal(env.looks.length, 2, 'once more, and no third time'); assert.ok(!/words: the kite festival/.test(env.looks[1].user)); assert.match(env.looks[1].user, /"2026-12-05 14:00[^"]*","15:00","Kite festival"\]/);
  assert.deepEqual(list(env).map(e => e.summary).sort(), ['Kite festival (from consolidator, 85% sure)', 'Pottery with Sam (from consolidator, 85% sure)']); assert.equal(rowOf(env, /ferns/).Went_To, 'nothing for the calendar');
});
test('without the time to ask once more, a text with no answer waits for the next run and is not passed over', () => {
  const env = world(); type(env, 'the kite festival is on Saturday at 2 pm', null); type(env, 'pottery with Sam on Monday at 5 pm', null);
  env.say(/./, [event({ quote: 'the kite festival is on Saturday at 2 pm' }), event({ quote: 'pottery with Sam on Monday at 5 pm' })]);
  const kite = (u) => ({ n: nr(u, /kite/), what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }), pot = (u) => ({ n: nr(u, /pottery/), what: 'plan', title: 'Pottery with Sam', day: '2026-11-30', time: '17:00', sure: 85 });
  env.look = (u) => { env.advance(255000); return [kite(u)]; }; go(env); // the answer took so long that the run is nearly over
  assert.equal(env.looks.length, 1); assert.equal(env.looks[0].think, '', 'what is new is thought about as usual'); assert.equal(list(env).length, 1); assert.match(rowOf(env, /pottery/).Went_To, /goes to this run's calendar step/);
  env.look = (u) => { assert.ok(!/words: the kite/.test(u)); return [pot(u)]; }; env.advance(3600000); go(env); assert.equal(list(env).length, 2); const n = env.looks.length; go(env); assert.equal(env.looks.length, n);
});
test('an answer that only names the entry it is about takes the day from there', () => {
  const env = world(); his(env, 'own1', { summary: 'dr rook', start: { dateTime: '2026-12-03T01:00:00Z' }, end: { dateTime: '2026-12-03T01:30:00Z' } });
  mail(env, { body: CLINIC }, [event({ quote: CLINIC, title: 'visit' })]); env.look = () => [{ n: 1, what: 'plan', title: 'Visit with Dr. Rook', sure: 95, same: 1, change: 'same' }]; go(env);
  assert.equal(list(env).length, 1); assert.equal(rowOf(env, /Dr\. Rook/).Went_To, 'already in his calendar: Wed, Dec 2, 4:00 PM');
});
test('a visit that moved to a time he has put in himself: the entry of the old time goes', () => {
  const env = world(); mail(env, { body: CLINIC }, [event({ quote: CLINIC, title: 'visit' })]); env.look = () => [clinic()]; go(env); assert.equal(list(env).length, 1);
  his(env, 'own1', { summary: 'Dr. Rook visit', start: { dateTime: '2026-12-05T00:00:00Z' }, end: { dateTime: '2026-12-05T01:00:00Z' } });
  const NEW = 'Your visit with Dr. Rook is now on Friday, Dec 4 at 3:00 PM.'; env.advance(3600000); mail(env, { body: NEW }, [event({ quote: NEW, title: 'visit' })]);
  env.look = () => [clinic({ day: '2026-12-04', time: '15:00', same: 1, change: 'moved' })]; go(env);
  assert.deepEqual(list(env).map(e => e.id), ['own1']); assert.match(rowOf(env, /now on Friday/).Went_To, /^Calendar: taken out, it moved and the new time is in there already \(Fri, Dec 4, 3:00 PM\)/);
});
test('the preview writes to its own tab and nowhere else', () => {
  const env = world({ props: { CONSOLIDATE_CALENDAR_ALL: 'false' } });
  type(env, 'maybe the kite festival at 2 on Saturday', [event({ quote: 'maybe the kite festival at 2 on Saturday' })]); go(env); env.props.CONSOLIDATE_CALENDAR_ALL = 'true';
  assert.equal(list(env).length, 0, 'the older rules hold it back');
  env.look = () => [{ n: 1, what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }];
  const before = JSON.stringify(env.gs[env.logId()].tabs.Log); quiet(() => env.run('calendarPreview'));
  assert.equal(list(env).length, 0); assert.equal(JSON.stringify(env.gs[env.logId()].tabs.Log), before);
  const tab = env.gs[env.logId()].tabs.Calendar_Preview; assert.equal(tab[1][4], 'Kite festival'); assert.equal(tab[1][5], 'Sat, Dec 5, 2:00 PM');
  quiet(() => env.run('calendarNow')); assert.equal(list(env).length, 1);
});
test('switched off, or in the dry run, the calendar is not touched', () => {
  const off = world({ props: { CONSOLIDATE_CALENDAR: 'false' } }); type(off, 'the kite festival is on Saturday at 2 pm', [event({ quote: 'the kite festival is on Saturday at 2 pm' })]); go(off);
  assert.equal(off.looks.length, 0); assert.ok(!off.calls.some(c => c.method !== 'get'));
  const dry = world({ dry: true }); type(dry, 'the kite festival is on Saturday at 2 pm', [event({ quote: 'the kite festival is on Saturday at 2 pm' })]); go(dry);
  assert.equal(rowOf(dry, /kite/).Status, 'dry-run'); assert.ok(!dry.calls.some(c => c.method !== 'get'));
  dry.props.CONSOLIDATE_DRY_RUN = 'false'; dry.look = () => [{ n: 1, what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }]; go(dry);
  assert.equal(list(dry).length, 1); assert.equal(rowOf(dry, /kite/).Status, 'filed');
});
test('a reminder he asks an assistant for goes in at its time; "check in 10 minutes" with no day and no hour does not', () => {
  const env = world(); type(env, 'remind me to water the ferns tomorrow at 9 am', [item({ kind: 'reminder', confidence: 0.9, quote: 'remind me to water the ferns tomorrow at 9 am', title: 'water the ferns' })]);
  env.look = () => [{ n: 1, what: 'reminder', title: 'Water the ferns', day: '2026-11-30', time: '09:00', sure: 95 }]; go(env);
  const [e] = list(env); assert.equal(e.summary, 'Water the ferns (from consolidator, 95% sure)'); assert.deepEqual(e.reminders.overrides, [{ method: 'popup', minutes: 0 }]); assert.equal(e.transparency, 'transparent');
});
test('the clock check knows how he writes a time', () => {
  const env = world(), there = (t, hm) => inCtx(env, 'nwgClockThere_(' + JSON.stringify(t) + ', ' + JSON.stringify(hm) + ')');
  [['at 7:30', '19:30'], ['6.30pm', '18:30'], ['seven thirty', '19:30'], ['half past seven', '19:30'], ['4-5 pm', '16:00'], ['around 11', '11:00'], ['the tour, set for today at [11:00]', '11:00'], ['noon', '12:00'], ['11 o\'clock', '11:00'], ['The puppets start at seven', '19:00'], ['8:00 PM(UTC+2)', '20:00'], ['19.30', '19:30']].forEach(([t, hm]) => assert.ok(there(t, hm), t));
  [['at 7:30', '18:30'], ['on the 7th', '19:00'], ['Dec 11', '11:00'], ['in the evening', '18:00'], ['at 7:30', '19:00']].forEach(([t, hm]) => assert.ok(!there(t, hm), t + ' is not ' + hm));
});
test('at most so many entries in one run; the rest waits for him', () => {
  const env = world(), lines = Array.from({ length: 3 }, (_, i) => 'market stall ' + 'abcdefgh'[i] + 'x is on Dec ' + (i + 5)); inCtx(env, 'NWG_RUN_MAX = 2');
  lines.forEach(l => type(env, l)); env.say(/./, lines.map(l => event({ quote: l, title: l })));
  env.look = (u) => lines.map((l, i) => ({ n: nr(u, new RegExp(l)), what: 'plan', title: l.split(' is on')[0], day: '2026-12-0' + (i + 5), sure: 85 })); go(env);
  assert.equal(list(env).length, 2); assert.equal(env.rows().filter(r => /more than 2 calendar entries/.test(r.Went_To)).length, 1);
});

// ── From a review of the whole code (Codex, Dec 26, 2026): each of these had gone wrong with made-up entries ──
function update(e, q, change) { mail(e, {body:q}, [event({quote:q})]); e.look = () => [clinic(change)]; go(e); }
test("review 13.3: the log says why a line was left out, never the line", () => {
  const e=world()
  type(e,"I can't talk about the union settlement")
  go(e)
  assert.doesNotMatch(JSON.stringify(e.rows()),/settlement/)
});

test("review 13.4: a mail subject he can't talk about stays out of the log", () => {
  const e=world()
  mail(e,{
    from:'me@x.com',
    subject:"I can't talk about the settlement",
    body:CLINIC
  },[event({quote:CLINIC,title:'visit'})])
  e.look=()=>[clinic()]
  go(e)
  assert.doesNotMatch(JSON.stringify([e.rows(),e.looks]),/settlement/)
});

test("review 15.3: a mail that says it did not work finishes no task", () => {
  const e=world(), q='I did not book the dentist'
  type(e,q,[item({
    kind:'done',quote:q,confidence:.95,said:'plain',
    match_tasks:['Book the dentist'],what:'Book the dentist'
  })])
  go(e)
  assert.equal(e.ledgerObjs()[2].Done,false)
});

test("review 18.1: an entry he added a guest to is his: never moved", () => {
  const e=booked(), a=list(e)[0]
  a.attendees=[{email:'guest@example.org'}]
  const before=a.start.dateTime
  update(e,'Your visit with Dr. Rook has moved to Thursday, Dec 3 at 11:00 AM.',
    {day:'2026-12-03',time:'11:00',same:1,change:'moved'})
  assert.equal(a.start.dateTime,before)
});

test("review 18.2: an entry he changed the place of is his: never taken out", () => {
  const e=booked()
  list(e)[0].location='New clinic'
  correct(e,/Rook/,'ignore')
  go(e)
  assert.equal(list(e).length,1)
});

test("review 19.1: an old mail of work makes no entry when the calendar is switched on later", () => {
  const e=world({props:{CONSOLIDATE_CALENDAR_ALL:'false'}})
  mail(e,{body:CLINIC,from:'Dr Rook <desk@alaska.edu>'},
    [event({quote:CLINIC,title:'visit'})])
  go(e)
  assert.equal(JSON.parse(rowOf(e,/Rook/).Plan).u.work,true)
  e.props.CONSOLIDATE_CALENDAR_ALL='true'
  e.advance(3600000)
  e.look=()=>[clinic()]
  go(e)
  assert.equal(list(e).length,0)
});

test('review 19.2: a dry-run, waiting or older plan cannot schedule an app note he deleted', () => {
  const key = 'notes_2026_11_29', text = 'The kite festival is on Saturday at 2 pm';
  const note = { id: 'note1', text, at: '2026-11-29T23:10:00.000Z' };
  for (const mode of ['dry', 'waiting', 'older', 'during']) for (const remove of [true, false]) {
    const env = world({ dry: mode === 'dry', props: { CONSOLIDATE_CALENDAR_ALL: mode === 'older' ? 'false' : 'true' } });
    const save = deleted => env.fsPut(key, { notes: [{ ...note, deleted }] });
    go(env); env.advance(3600000);
    save(false); env.say(/kite festival/, [event({ quote: text, title: 'Kite festival' })]);
    env.look = () => {
      if (mode === 'during' && remove) save(true);
      return [{ n: 1, what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }];
    };
    if (mode === 'waiting') env.calBreak = c => c.method === 'post' ? { code: 503, body: {} } : null;
    go(env);
    const r = rowOf(env, /kite/);
    assert.ok(r, mode);
    if (mode !== 'during') {
      assert.equal(list(env).length, 0, mode);
      env.calBreak = null; env.props.CONSOLIDATE_DRY_RUN = 'false'; env.props.CONSOLIDATE_CALENDAR_ALL = 'true';
      if (remove) save(true);
    }
    env.advance(3600000); go(env); go(env);
    assert.equal(list(env).length, remove ? 0 : 1, mode + ' ' + rowOf(env, /kite/).Went_To);
    if (remove) assert.match(rowOf(env, /kite/).Went_To, /no longer there/);
  }
});
test('direct calendar text can be used, a stored note with a missing origin cannot', () => {
  const env = world(), quote = 'The kite festival is on Saturday at 2 pm';
  const plan = { it: { kind: 'event', quote }, u: { srcKey: 'app', when: env.ctx.Date.now(), text: quote } };
  const check = row => env.ctx.nwgCurrent_(env.ctx.nwgCandidate_(plan, null, row), {}, false, true);
  assert.equal(check(null), true);
  assert.equal(check({ row: 12 }), false);
  plan.u.idBase = 'notes:abc'; assert.equal(check(null), false);
  plan.u.appOrigin = {}; assert.equal(check(null), false);
});
test('review 19.2: when he removes a typed paragraph during planning, only the other one goes in', () => {
  for (const waiting of [false, true]) {
    const env = world(), kite = 'The kite festival is on Saturday at 2 pm', dance = 'The dance class is on Friday at 6 pm';
    env.setBd([{ h: TODAY }, kite, dance]);
    env.say(/kite festival/, [event({ quote: kite }), event({ quote: dance })]);
    if (waiting) {
      env.lookBreak = () => ({ code: 503, body: {} }); go(env);
      assert.match(rowOf(env, /kite/).Went_To, /goes to this run's calendar step/);
      env.lookBreak = null; env.advance(3600000);
    }
    env.look = user => {
      env.bd.children.splice(1, 1);
      return [{ n: nr(user, /kite/), what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 },
        { n: nr(user, /dance/), what: 'plan', title: 'Dance class', day: '2026-12-04', time: '18:00', sure: 85 }];
    };
    go(env); go(env);
    assert.match(rowOf(env, /kite/).Went_To, /no longer there/);
    assert.equal(rowOf(env, /dance/).Status, 'filed');
    assert.deepEqual(list(env).map(e => e.summary), ['Dance class (from consolidator, 85% sure)']);
  }
});
test('review 19.2: a deleted or missing capture leaves a marked Doc line but no calendar entry', () => {
  for (const change of ['deleted', 'removed', 'missing', 'lost', 'unchanged']) {
    const env = world(), quote = 'The kite festival is on Saturday at 2 pm';
    type(env, quote, [event({ quote })]);
    env.bd.named = [{ name: 'nw-app:cap1', r: env.bd.children[1] }];
    const save = state => env.fsPut('dump_captures_2026_11', { entries: state === 'lost' ? [] :
      [{ id: 'cap1', text: quote, status: state === 'removed' ? 'removed' : 'sent', at: '2026-11-29T21:05:00.000Z', deleted: state === 'deleted' }] });
    if (change !== 'missing') save();
    env.look = () => {
      if (change !== 'missing') save(change);
      return [{ n: 1, what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }];
    };
    go(env);
    assert.equal(list(env).length, change === 'unchanged' ? 1 : 0, change);
    if (change === 'missing') assert.equal(env.looks.length, 0);
    if (change !== 'unchanged') assert.match(rowOf(env, /kite/).Went_To, /no longer there/);
    assert.match(env.bd.children[1].text, /kite festival/);
  }
});
test('review 19.2: a paragraph removed from the Brain Dump between the dry run and replay stays out too', () => {
  const env = world({ dry: true }), quote = 'The kite festival is on Saturday at 2 pm';
  type(env, quote, [event({ quote })]); go(env);
  assert.equal(rowOf(env, /kite/).Status, 'dry-run');
  env.bd.children.splice(1, 1);
  env.props.CONSOLIDATE_DRY_RUN = 'false';
  env.look = () => [{ n: 1, what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }];
  go(env); go(env);
  assert.equal(env.looks.length, 0);
  assert.equal(list(env).length, 0);
});
test('review 19.2: a missing Doc retires only its note, a failed read waits without blocking later batches', () => {
  for (const older of [false, true]) for (const failure of ['missing', 'trashed', 'temporary']) {
    const env = world({ props: { CONSOLIDATE_CALENDAR_ALL: older ? 'false' : 'true' } });
    const quote = 'maybe the kite festival with Jo on Saturday afternoon';
    type(env, quote, [event({ quote })]);
    mail(env, { body: CLINIC }, [event({ quote: CLINIC, title: 'visit' })]);
    env.lookBreak = () => ({ code: 503, body: {} }); go(env);
    assert.equal(list(env).length, 0);
    assert.ok(rowOf(env, /kite/)._row < rowOf(env, /Rook/)._row);
    env.lookBreak = null; env.props.CONSOLIDATE_CALENDAR_ALL = 'true'; env.looks.length = 0;
    env.look = user => [clinic({ n: nr(user, /Rook/) }),
      { n: nr(user, /kite/), what: 'plan', title: 'Kite festival', day: '2026-12-05', sure: 55 }].filter(x => x.n);
    if (failure === 'temporary') inCtx(env, 'NWG_MAX = 1');
    const docs = env.ctx.DocumentApp, files = env.ctx.DriveApp, open = docs.openById, file = files.getFileById;
    files.getFileById = id => id === env.bd.id && failure === 'trashed' ? { ...file(id), isTrashed: () => true } : file(id);
    docs.openById = id => {
      if (id !== env.bd.id || failure === 'trashed') return open(id);
      throw new Error(failure === 'missing' ? 'Document is missing (perhaps it was deleted)' : 'Service unavailable');
    };
    const run = () => { env.advance(3600000); quiet(() => env.run('calendarNow')); };
    run();
    assert.equal(rowOf(env, /Rook/).Status, 'filed');
    assert.equal(list(env).length, 1); assert.equal(env.looks.length, 1);
    assert.doesNotMatch(env.looks[0].user, /kite/);
    const held = rowOf(env, /kite/);
    if (failure === 'temporary') {
      assert.equal(held.Status, 'check');
      assert.equal(Number(env.props[older ? 'CALENDAR_BACK' : 'CALENDAR_POS']), held._row - (older ? 0 : 1));
    } else assert.match(held.Went_To, /no longer there/);
    files.getFileById = file; docs.openById = open; run(); run();
    const count = failure === 'temporary' ? 2 : 1;
    assert.equal(list(env).length, count); assert.equal(env.calls.filter(c => c.method === 'post').length, count);
  }
});
test('review 19.2: a temporary Pastes read failure after planning retries only while the source is still there', () => {
  for (const received of [false, true]) for (const remove of [true, false]) {
    const env = world(), quote = 'The kite festival is on Saturday at 2 pm';
    if (received) go(env); // establish the baseline for pasted messages from other people
    const paste = env.newDoc('Brain Dump Pastes Nov 2026', [{ text: TODAY, heading: 'HEADING1' },
      "paste (from Nikhil's World, 12:05 PM)", quote]);
    const pointer = "note: paste: 1 line, 39 characters, starts 'The kite festival'";
    if (received) env.setBd([{ h: TODAY }, pointer + " (from Nikhil's World, 12:05 PM, words: Sam)"]);
    else type(env, pointer);
    env.say(/kite festival/, [event({ quote })]);
    const docs = env.ctx.DocumentApp, open = docs.openById;
    env.look = () => {
      if (env.looks.length === 1) docs.openById = id => {
        if (id === paste.id) throw new Error('Service unavailable');
        return open(id);
      };
      return [{ n: 1, what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }];
    };
    go(env);
    assert.equal(list(env).length, 0); assert.match(rowOf(env, /kite/).Went_To, /goes to this run's calendar step/);
    assert.equal(!!JSON.parse(rowOf(env, /kite/).Plan).u.otherChat, received);
    docs.openById = open;
    if (remove) paste.children.splice(2, 1);
    env.advance(3600000); go(env); go(env);
    assert.equal(list(env).length, remove ? 0 : 1);
    assert.equal(env.looks.length, remove ? 1 : 2);
    assert.match(rowOf(env, /kite/).Went_To, remove ? /no longer there/ : /^Calendar:/);
  }
});
test('review 19.2: a paste pointer alone is not proof after the full text is removed', () => {
  for (const deleted of [true, false]) {
    const env = world(), quote = 'The kite festival is on Saturday at 2 pm';
    const paste = env.newDoc('Brain Dump Pastes Nov 2026', [{ text: TODAY, heading: 'HEADING1' },
      "paste (from Nikhil's World, 12:05 PM)", quote]);
    type(env, "note: paste: 1 line, 39 characters, starts 'The kite festival'");
    env.say(/kite festival/, [event({ quote })]);
    env.look = () => {
      if (deleted) paste.children.splice(2, 1);
      return [{ n: 1, what: 'plan', title: 'Kite festival', day: '2026-12-05', time: '14:00', sure: 85 }];
    };
    go(env);
    assert.equal(list(env).length, deleted ? 0 : 1);
    assert.match(rowOf(env, /kite/).Went_To, deleted ? /no longer there/ : /^Calendar:/);
  }
});
test('review 19.2: a captured message from somebody else needs its capture even outside the editor index', () => {
  for (const deleted of [true, false]) {
    const env = world(), quote = 'Your dance class is on Friday at 6 pm';
    go(env);
    env.setBd([{ h: TODAY }, "note: " + quote + " (from Nikhil's World, 10:45 AM, words: Sam)"]);
    env.bd.named = [{ name: 'nw-app:cap2', r: env.bd.children[1] }];
    const save = off => env.fsPut('dump_captures_2026_11', { entries: [{ id: 'cap2', text: quote, status: 'sent', at: '2026-11-29T19:45:00.000Z', deleted: off }] });
    env.ctx.nweCapture_ = () => null;
    save(false); env.say(/dance class/, [event({ quote })]);
    env.lookBreak = () => ({ code: 503, body: {} }); go(env);
    env.lookBreak = null; env.advance(3600000);
    const row = env.gs[env.logId()].tabs.Log.find(r => r[3] === 'event' && /dance/.test(r[4]));
    const plan = JSON.parse(row[11]);
    assert.equal(plan.u.otherChat.captureId, 'cap2');
    delete plan.u.otherChat.captureId; row[11] = JSON.stringify(plan); // the plan the old reader saved
    env.look = () => {
      save(deleted);
      return [{ n: 1, what: 'plan', title: 'Dance class', day: '2026-12-04', time: '18:00', sure: 85 }];
    };
    go(env);
    assert.equal(list(env).length, deleted ? 0 : 1);
    assert.match(rowOf(env, /dance/).Went_To, deleted ? /no longer there/ : /^Calendar:/);
  }
});

test("review 20.1: a visit he deleted does not come back under a slightly other name", () => {
  const e=booked()
  list(e)[0].status='cancelled'
  update(e,
    'Reminder: your visit with Dr. Rook is on Wednesday, Dec 2 at 4:00 PM.',
    {title:'Appointment with Dr. Rook'})
  assert.equal(list(e).length,0)
});

test("review 21.1: half an hour later is a move", () => {
  const e=booked()
  update(e,
    'Your visit with Dr. Rook has moved to Wednesday, Dec 2 at 4:30 PM.',
    {time:'16:30',same:1,change:'moved'})
  assert.equal(list(e)[0].start.dateTime,
               '2026-12-03T01:30:00.000Z')
});

test("review 22.1: an entry Google saved although its answer was lost can still be taken back", () => {
  const e=world()
  mail(e,{body:CLINIC},[event({quote:CLINIC,title:'visit'})])
  e.look=()=>[clinic()]
  const route=e.route
  e.route=c=>{
    const r=route(c)
    return c.method==='post' && c.url.includes(BASE)
      ? {code:503,body:{}} : r
  }
  go(e)
  e.route=route
  e.advance(3600000)
  go(e)
  correct(e,/Rook/,'ignore')
  go(e)
  assert.equal(list(e).length,0)
});

test("review 23.1: private and work titles of his calendar go to no model", () => {
  const e=world({brief:true})
  const slot={
    start:{dateTime:'2026-11-30T01:00:00Z'},
    end:{dateTime:'2026-11-30T02:00:00Z'}
  }
  his(e,'w',{...slot,summary:'VINE mentor call with Jo Example'})
  his(e,'p',{...slot,summary:'private: secret phrase'})
  const q='pottery with Sam on Friday'
  type(e,q,[event({quote:q})])
  go(e)
  assert.doesNotMatch(e.looks[0].user,/secret phrase/)
  assert.doesNotMatch(
    inCtx(e,"nwcHandoffCalendar_(new Date(),'2026-11-29').join()"),
    /Jo Example/)
});

test("review 31.1: a December line nothing had read by January 6 is still read", () => {
  const e=cEnv({
    now:'2027-01-06T12:00:00Z',
    props:{TIME_ZONE:'Asia/Kolkata'}
  })
  quiet(()=>e.setup())
  e.newDoc('Brain Dump Dec 2026',[
    {text:'Thursday, Dec 31, 2026',heading:'HEADING1'},
    'task: put the kayak outside'
  ])
  go(e)
  go(e)
  assert.match(JSON.stringify(e.gemCalls),/kayak/)
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
