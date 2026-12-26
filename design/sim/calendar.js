// Focused replays. Every service is the same in-memory one used by the Inbox tests.
// The clock jumps here are separate from the continuous hourly run.
'use strict';
const { cEnv } = require('../../scripts/consolidate-test');

const hour = 3600000;
const east = 'Asia/Kolkata', west = 'America/Anchorage';
const primary = '/calendar/v3/calendars/primary/events';

function install(env) {
  const route = env.route, events = new Map(), calls = [];
  const ms = t => Date.parse(t.dateTime || t.date + 'T00:00:00Z');
  // Keep cancelled ids occupied. Reusing one fails with a conflict, as in dec26-calendar-test.
  env.route = call => {
    const { pathname, searchParams } = new URL(call.url);
    if (!pathname.startsWith('/calendar/v3/')) return route(call);
    calls.push(call);
    const id = pathname.slice(primary.length + 1), event = events.get(id);
    if (call.method === 'get' && pathname === primary) {
      const q = key => searchParams.get(key);
      const [field, value] = (q('privateExtendedProperty') || '').split('=');
      const items = [...events.values()].filter(e =>
        (e.status !== 'cancelled' || q('showDeleted') === 'true') &&
        (!field || e.extendedProperties?.private?.[field] === value) &&
        (!q('timeMin') || ms(e.end) > Date.parse(q('timeMin'))) &&
        (!q('timeMax') || ms(e.start) < Date.parse(q('timeMax'))));
      if (q('orderBy') === 'startTime') items.sort((a, b) => ms(a.start) - ms(b.start));
      return { code: 200, body: { kind: 'calendar#events', items } };
    }
    if (call.method === 'post' && pathname === primary) {
      if (events.has(call.body.id)) return { code: 409, body: {} };
      events.set(call.body.id, { status: 'confirmed', ...call.body });
      return { code: 200, body: call.body };
    }
    if (!event) return { code: 404, body: {} };
    if (call.method === 'patch') Object.assign(event, call.body);
    if (call.method === 'delete') event.status = 'cancelled';
    return { code: 200, body: event };
  };
  return { calls, events };
}

function world(now, zone = east) {
  const env = cEnv({ now, rows: [], props: { TIME_ZONE: zone, CONSOLIDATE_CALENDAR: 'true' } }).setup();
  const { calls, events } = install(env);
  // Enter after source extraction. Run candidate creation, the real second model call,
  // date checks, duplicate search and Calendar writer, including HTTP error handling.
  function submit(quote, answer, double = false) {
    const ctx = env.ctx;
    ctx.NWC = ctx.nwcFresh_();
    const plan = { it: { kind: 'event', quote }, u: { srcKey: 'app', when: ctx.Date.now(), text: quote } };
    const candidate = ctx.nwgCandidate_(plan);
    const result = { n: 1, what: 'plan', sure: 95, ...answer };
    env.model.length = 0;
    env.say(/./, double ? [result, result] : [result]);
    const report = ctx.nwgDo_([candidate], {})[0];
    env.model.length = 0;
    return report;
  }
  return { env, submit, calls, active: () => [...events.values()].filter(e => e.status !== 'cancelled') };
}

function rollover(check, fault) {
  const { env, submit, active } = world('2026-12-31T18:20:00Z');
  env.ctx.console = { ...console, log() {} };
  env.ctx.setupHandoff();
  const dates = [
    ['2026_12', 'Dec 2026', '2026-12-31', '11:50 PM', 'Folded the paper crane'],
    ['2027_01', 'Jan 2027', '2027-01-01', '12:30 AM', 'Painted the wooden kite'],
  ];
  const docs = label => Object.values(env.docs).filter(d => d.name === 'Brain Dump ' + label);
  const empty = dates.every(([, label]) => !docs(label).length);
  for (const [month, label, day, stamp, text] of dates) {
    const at = new Date(env.ctx.Date.now()).toISOString();
    const entry = { id: 'roll-' + month, text, at, day, status: 'device', tag: 'note:', u: Date.parse(at) };
    env.fsPut('dump_captures_' + month, { month, entries: [entry] });
    env.go();
    check('brief-' + day, env.fsVal('brief_today')?.day === day &&
      !!env.fsVal('brief_days_' + month), 'brief day ' + env.fsVal('brief_today')?.day);
    if (month === '2026_12') {
      check('create-months', empty && dates.every(([, m]) => docs(m).length === 1), 'monthly documents before midnight');
      const answer = { title: 'Painting class', day: fault ? '2027-01-05' : '2027-01-04', time: '16:00' };
      submit('Painting class on Jan 4 at 4 pm', answer);
      const start = active()[0]?.start.dateTime;
      check('jan-4', active().length === 1 && start === '2027-01-04T10:30:00.000Z', 'Jan 4 at 16:00 local became ' + start);
      env.advance(40 * 60000);
    }
  }
  env.go(); // retry at the same instant
  for (const [month, label, day, stamp, text] of dates) {
    const sent = env.fsVal('dump_captures_' + month).entries[0];
    const hits = dates.flatMap(([, m]) => docs(m)).flatMap(d => env.paras(d)).filter(t => t.includes(text));
    check('capture-' + day, docs(label).length === 1 && sent.status === 'sent' && sent.sentDoc?.id === docs(label)[0].id &&
      hits.length === 1 && hits[0].includes(stamp), label + ' copies ' + hits.length + ', status ' + sent.status);
  }
}

function moves(check, fault) {
  const { env, submit, active, calls } = world('2027-01-01T04:30:00Z');
  const title = 'Pottery lesson', day = '2027-01-04';
  let firstId;
  for (const [i, time] of ['09:00', '09:30', '14:00', '18:00'].entries()) {
    const place = i === 3 ? 'Upper studio' : 'Lower studio';
    const answer = { title, day, time, place, ...(i ? { same: 1, change: 'moved' } : {}) };
    const r = submit(title + (i ? ' moved to' : ' on') + ' Jan 4 at ' + time + ' in ' + place, answer, fault);
    const e = active()[0];
    if (!i) firstId = e?.id;
    const at = e?.start.dateTime;
    check('appointment-' + i, active().length === 1 && e.id === firstId && Date.parse(at) === Date.parse(day + 'T' + time + ':00+05:30'),
      time + ' local became ' + at + ' (' + r.status + ')');
    if (i === 3) check('moved-room', e?.location === place, 'requested ' + place + ', got ' + e?.location);
    env.advance(hour);
  }
  const last = active()[0];
  if (last) last.status = 'cancelled'; // owner deletes it, then another source repeats the latest booking
  const r = submit('Reminder of pottery lesson on Jan 4 at 18:00', { title, day, time: '18:00' }, fault);
  check('deleted-appointment', !!last && !active().length, 'active after reminder ' + active().length + ' (' + r.status + ')');
  const writes = calls.filter(c => c.method !== 'get');
  check('calendar-writes', !!writes.length && writes.every(c => {
    const u = new URL(c.url);
    return u.pathname.startsWith(primary) && u.searchParams.get('sendUpdates') === 'none' &&
      !c.body?.attendees && !c.body?.conferenceData && (c.method !== 'post' || c.body?.visibility === 'private');
  }), writes.length + ' fake write requests');
}

function clocks(check, fault) {
  const { env, submit, active } = world('2027-03-04T12:00:00Z');
  env.props.TZ_SCHEDULE = JSON.stringify([{ from: '2027-03-05', tz: west }]);
  // Independent reference instants, not computed by the fake local-date parser.
  const stops = [
    [east, '02:10', '2027-03-04T20:40Z'], ['Europe/Berlin', '08:30', '2027-03-05T07:30Z'],
    ['America/Los_Angeles', '13:15', '2027-03-05T21:15Z'], [west, '19:30', '2027-03-06T04:30Z'],
  ];
  // A day-level schedule has only the two endpoints. Supply the intermediate
  // windows as an optional extension so a fix can be checked without a new test.
  env.props.TZ_WINDOWS = JSON.stringify(stops.slice(1, 3).map(([tz, , utc]) => ({
    tz, from: new Date(Date.parse(utc) - hour).toISOString(), until: new Date(Date.parse(utc) + hour).toISOString(),
  })));
  const seen = [];
  for (const [zone, time, utc] of stops) {
    const title = 'Stop ' + (seen.length + 1);
    submit(title + ' on Mar 5 at ' + time + ' ' + zone, { title, day: '2027-03-05', time, zone }, fault);
    seen.push(env.ctx.nwiFmt_(new Date(utc), 'yyyy-MM-dd HH:mm'));
  }
  check('explicit-zones', active().length === stops.length && stops.every(([zone, , utc]) =>
    active().some(e => e.start.timeZone === zone && Date.parse(e.start.dateTime) === Date.parse(utc))), active().length + ' stops');
  check('date-only-schedule', stops.every(([, time], i) => seen[i] === '2027-03-05 ' + time), 'auto-stamps ' + seen.join(', '));

  for (const [time, utc] of [['01:30', '10:30'], ['03:30', '11:30'], ['02:30', null]]) {
    // Separate calendars prevent near-duplicate matching from hiding an invalid wall clock.
    const spring = world('2027-03-13T20:00:00Z', west);
    const r = spring.submit('Clock test tomorrow at ' + time, { title: 'Clock ' + time, day: '2027-03-14', time }, fault);
    const actual = r.all[0].e?.at;
    check('spring-' + time, utc ? actual === Date.parse('2027-03-14T' + utc + 'Z') : !actual && r.status !== 'filed',
      time + ' became ' + (actual ? new Date(actual).toISOString() : r.status));
  }
}

module.exports = function calendar(mode) {
  const checks = [];
  const check = (id, ok, detail) => checks.push({ id, ok: !!ok, detail });
  for (const run of [rollover, moves, clocks]) run(check, mode === 'fault');
  return checks;
};
module.exports.install = install;
