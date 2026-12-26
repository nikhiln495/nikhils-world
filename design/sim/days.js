// Stateful, hourly trigger replay. Only the service boundary and the clock are fake.
'use strict';
const {world} = require('../../scripts/dec24-drive-test');
const {item} = require('../../scripts/consolidate-test');
const {install} = require('./calendar');

const HOUR = 3600000;
const START = Date.parse('2026-12-26T00:00:00+05:30');
const at = h => START + h * HOUR + 15 * 60000;
const iso = ms => new Date(ms).toISOString();
const win = quote => item({kind: 'win', quote, what: quote});
const response = value => ({code: 200, body: {candidates: [{content: {parts: [{text: JSON.stringify(value)}]}}]}});
const result = (id, ok, detail) => ({id, ok: !!ok, detail});
const wrong = 'I polished the bronze weather vane before lunch.';
const corrected = 'I polished the copper weather vane before lunch.';
const repeated = 'I managed to finish weaving the willow basket.';
const ghost = 'I planted thirty orange trees behind the shed.';
const faults = [
  ['wrong', 'I made a paper windmill without any help.'],
  ['empty', 'I finally finished sewing the canvas bag.'],
  ['late', 'I replaced the missing wheel on the cart.'],
  ['cut', 'I rescued the broken clay pot with glue.'],
  ['double', 'I finished making the tiny wooden bridge.'],
  ['blank', 'I restored the clock on the garden wall.'],
];

// Each entry in expected is independent of the log, model receipts and cursors.
// An output that disappears after its first delivery fails immediately.
function makeDay(mode) {
  const env = world({now: iso(START), rows: [], props: {
    TIME_ZONE: 'Asia/Kolkata', CONSOLIDATE_FROM: '2026-12-25',
    CONSOLIDATE_DRIVE_SINCE: iso(START - 24 * HOUR), RECLY_ROOT_FOLDER_ID: 'rec',
    CONSOLIDATE_CALENDAR: 'true', CONSOLIDATE_BUDGET_MINUTES: '80',
    CONSOLIDATE_CLOSE: 'true', CONSOLIDATE_KEEP_LISTS: 'false'
  }});
  const c = env.ctx, calendar = install(env), G = env.gd;
  let now = START, hour = 0, calls = 0, daily = 0, seconds = 0;
  c.console = {log() {}};
  c.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  require('./clock')(c);
  c.Utilities.sleep = ms => { now += ms; };
  // Partial prices in ms from scripts/dec24-runtime-test.js. Not wall time.
  const route = env.route;
  env.route = req => {
    now += /sheets\./.test(req.url) ? 400 : /gmail\./.test(req.url) ? 300 :
      /firestore\./.test(req.url) ? 430 : 200;
    if (req.method === 'get' && req.url.includes('/drafts?')) return {code: 200, body: {drafts: []}};
    return route(req);
  };
  env.bd.name = env.drive.files[env.bd.id].name = 'Brain Dump Dec 2026';
  env.setBd([{h: 'Saturday, Dec 26, 2026'}]);
  G.folder('rec', 'Recorder');
  G.folder('month', '2026-12', 'rec');
  // Drop the example month supplied by sortEnv. Keep its practice definitions.
  for (const id of Object.keys(env.fs)) if (id !== 'practice_playbook') delete env.fs[id];
  env.props.RULES_DOC_ID = env.newDoc('Rules', [{text: 'Rules', heading: 'HEADING1'}, 'Keep each entry once.']).id;
  c.setupHandoff();
  const expected = new Map(), injected = {}, heard = new Map(), inputs = [];
  const expect = (text, grace = 2) => {
    if (!expected.has(text)) expected.set(text, {id: inputs.length, due: hour + grace, seen: false});
    inputs.push(text);
  };
  const notes = {};
  function note(text, id = 'note' + hour) {
    const day = c.nwiFmt_(new c.Date(), 'yyyy_MM_dd'), key = 'notes_' + day;
    const list = notes[key] ||= [], n = list.find(n => n.id === id);
    if (!n) list.push({id, at: iso(now - 60000), text});
    else Object.assign(n, {text, u: now, edits: [{at: iso(now), from: {text: n.text}}]});
    env.fsPut(key, {date: day.replaceAll('_', '-'), notes: list});
    expect(text, 4);
  }
  function tap(id, what) {
    const key = 'practice_joy_2026_12';
    const v = env.fsVal(key) || {month: '2026-12', entries: []};
    v.entries.push({id, at: iso(now), time: c.nwiFmt_(new c.Date(), 'HH:mm'), what, who: [], win: true});
    env.fsPut(key, v);
    expect(what, 0);
  }
  function talk(text, extra = []) {
    const base = iso(now - 300000).slice(0, 19).replace(/[-:]/g, '') + 'Z_watch_00000001';
    G.folder(base, base, 'month');
    const put = (suffix, f) => G.put({id: base + suffix, name: base + suffix, parent: base, modified: iso(now - 10000), ...f});
    put('_p001_mono.m4a', {mime: 'audio/mp4', bytes: Buffer.from('test')});
    put('.transcript.txt', {mime: 'text/plain', text: [
      '[00:00:01] S1: I am holding the striped umbrella.',
      '[00:00:11] S2: How did it go?', ...extra,
      '[00:00:40] S1: ' + text, '[00:00:45] S2: Thanks for telling me.'
    ].join('\n')});
    expect(text, 3);
  }
  const mail = new Map();
  function addMail(i, text) {
    const id = 'letter' + i;
    env.addMail({id, subject: 'Workshop log ' + i, body: text, internalDate: now - 150000 + i * 1000,
      from: c.Session.getEffectiveUser().getEmail()});
    mail.set(id, {due: hour + 24});
  }

  const baseReply = env.gemReply;
  env.gemReply = req => {
    calls++;
    now += 6000;
    const body = req.body, prompt = body.contents[0].parts.map(p => p.text || '').join('\n');
    const props = body.generationConfig.responseSchema?.properties || {};
    if (mode === 'fault' && hour >= 110 && hour < 113) {
      injected.busy = (injected.busy || 0) + 1;
      return {code: 429, body: 'busy'};
    }
    if (props.me && props.me_proof) return response({me: 'S1', me_sure: .98,
      me_proof: 'I am holding the striped umbrella', people: [], how: 'call', how_sure: .96});
    if (props.items?.items?.properties?.kind && prompt.includes('<<<CONTENT')) {
      const content = prompt.split('<<<CONTENT')[1].split(/CONTENT \w+>>>/)[0];
      const matches = [...new Set(inputs)].filter(text => content.includes(text));
      for (const text of matches) {
        const source = prompt.match(/^Source: (.+)/m)?.[1] || c.NWC.step;
        if (!heard.has(text)) heard.set(text, new Set());
        heard.get(text).add(source);
      }
      const items = matches.map(win);
      if (mode === 'fault') for (const [kind, quote] of faults) {
        if (injected[kind] || !matches.includes(quote)) continue;
        injected[kind] = hour;
        if (kind === 'late') now += 155000;
        if (kind === 'empty') return {code: 200, body: {candidates: []}};
        if (kind === 'cut') return {code: 200, body: {candidates: [{finishReason: 'MAX_TOKENS', content: {parts: [{text: '{"items":['}]}}]}};
        if (kind === 'double') return response({items: [...items, ...items]});
        if (kind === 'wrong') return response({items: [win(ghost)]});
        if (kind === 'blank') return response({});
      }
      return response({items});
    }
    if (props.matches) return baseReply(req);
    return response(Object.fromEntries(Object.keys(props).map(k => [k, []])));
  };
  function feed() {
    if (hour === 7) note(wrong, 'fix');
    if (hour === 8) {
      const q = 'I repaired the split handle on the broom.';
      addMail(0, q); expect(q);
    }
    if (hour === 9) talk('I finished painting the wooden planter.');
    if (hour === 14) talk('I built a little shelf from spare boards.');
    if (hour >= 10 && hour < 14) tap('tap' + hour, [
      'I watered the fern.', 'I washed the mixing bowl.', 'I sorted the paper.', 'I oiled the latch.'
    ][hour - 10]);
    if (hour === 18) { expected.delete(wrong); note(corrected, 'fix'); }
    // Hours 24..95 have no user actions.
    if (hour === 110) note('I reset the loose paving stone by the gate.');
    if (hour === 125) {
      tap('basket', repeated); note(repeated); talk(repeated);
      env.setBd([{h: 'Thursday, Dec 31, 2026'}, {h: 'Chat transcript'}, 'User: ' + repeated, 'Assistant: Thank you.']);
      env.drive.files[env.bd.id].updated = new Date(now);
    }
    if (hour === 178) {
      for (let i = 1; i <= 100; i++) {
        const text = i % 25 ? 'The materials for tray ' + i + ' are on the table.' :
          'I finished making the display for stand number ' + i + '.';
        addMail(i, text);
        if (!(i % 25)) expect(text, 24);
      }
    }
    faults.forEach(([, quote], i) => { if (hour === 272 + i * 3) note(quote); });
  }
  const entries = () => Object.keys(env.fs).filter(k => k.startsWith('practice_joy_'))
    .flatMap(k => env.fsVal(k).entries.filter(e => !e.deleted));
  function tick(h, before, run = () => c.runConsolidator()) {
    now = at(h); hour = h;
    if (h % 24 === 0) daily = seconds = 0;
    const prior = calls;
    feed();
    if (before) before();
    run();
    const elapsed = (now - at(h)) / 1000;
    daily += calls - prior;
    seconds += elapsed;
    const all = entries(), brief = env.fsVal('brief_today'), day = c.nwiFmt_(new c.Date(), 'yyyy-MM-dd');
    const counts = new Map();
    for (const e of all) counts.set(e.what, 1 + (counts.get(e.what) || 0));
    const rows = env.rows(), logged = new Set(rows.filter(r => r.Source === 'email').map(r => r.Item_Id.split(':')[1]));
    const missing = [...mail].filter(([id, m]) => h >= m.due && !logged.has(id));
    const twice = rows.filter(r => r.Source === 'email').map(r => r.Item_Id);
    const checks = [
      result('mail-once', twice.length === new Set(twice).size, twice.length + ' mail log rows'),
      result('brief', brief?.day === day && brief.lines.length <= 12, String(brief?.lines?.length)),
      result('guests', !calendar.calls.some(r => r.body?.attendees?.length), calendar.calls.length + ' requests'),
      result('time', elapsed < 360 && seconds <= 60 * Number(env.props.CONSOLIDATE_BUDGET_MINUTES), elapsed + 's'),
      result('model', daily <= Number(env.props.CONSOLIDATE_DAILY_MAX), daily + ' calls today'),
      result('mail', !missing.length, mail.size + ' sent, ' + missing.length + ' overdue'),
      result('invented', !counts.has(ghost), String(counts.get(ghost) || 0)),
      result('unique', new Set(all.map(e => e.id)).size === all.length && ![...counts.values()].some(n => n > 1), all.length + ' live'),
    ];
    if (h >= 19) checks.push(result('correction', !counts.has(wrong) && counts.get(corrected) === 1, 'corrected text only'));
    if (h >= 129) checks.push(result('sources-read', heard.get(repeated)?.size >= 3,
      'direct tap plus ' + (heard.get(repeated)?.size || 0) + ' distinct extraction prompts'));
    const held = new Set(rows.filter(r => r.Status === 'check' && r.Source === 'email').map(r => r.Quote));
    for (const [text, state] of expected) {
      const n = counts.get(text) || 0;
      const label = faults.find(([, q]) => q === text)?.[0] || (text === repeated ? 'four-sources' : 'input-' + state.id);
      if (n) state.seen = true;
      // A similar message is deliberately held with its exact words for review (nwcFuzzyCheck_).
      const review = !state.seen && !n && held.has(text);
      checks.push(result(label, n === 1 || review || (!n && !state.seen && h < state.due),
        review ? 'preserved for review' : n + ' live, due ' + state.due));
    }
    if (h >= 113) checks.push(result('outage-recovery', counts.get('I reset the loose paving stone by the gate.') === 1, 'one filing after outage'));
    if (h === 335 && mode === 'fault') for (const k of ['busy', ...faults.map(f => f[0])])
      checks.push(result('injected-' + k, injected[k] > 0, String(injected[k])));
    return {hour, checks, elapsed, daily, seconds, held: held.size, lines: brief?.lines?.length, calls: calls - prior};
  }
  return {env, tick, advance(ms) { now += ms; }, talk, note, addMail, entries, heard, injected, calendar, inputs, expect};
}
module.exports = {makeDay, result, at, HOUR, START, repeated};
