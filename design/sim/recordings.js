// Isolated timer replay. DriveApp, Drive v3 and the fake worker share each source.
// The payload stands in for the sound. File sizes and durations drive the real quota.
'use strict';
const {world} = require('../../scripts/dec24-drive-test');
const {item} = require('../../scripts/consolidate-test');

const HOUR = 3600000;
const START = Date.parse('2026-12-26T00:00:00+05:30');
const OUT = 4 * 24 + 8, BACK = OUT + 6 * 24;
const BYTES = 300 * 32 * 125;  // five minutes at 32 kb/s
const stamp = ms => new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
const reply = value => ({code: 200, body: {candidates: [{content: {parts: [{text: JSON.stringify(value)}]}}]}});
const short = [
  'I managed to tune the small string instrument.',
  'I rebuilt the entire cardboard village.',
  'I finished carving the wooden spoon.',
  'I cleaned out the bottom kitchen drawer.',
  'I repaired the puncture in the back tyre.'
];

module.exports = function recordings(mode) {
  const env = world({now: new Date(START).toISOString(), rows: [], props: {
    TIME_ZONE: 'Asia/Kolkata', NWI_REQUIRE_MANIFEST: 'true', RECLY_ROOT_FOLDER_ID: 'rec',
    RECORDINGS_FROM: '2026-12-25', VOICE_IMPORT_AFTER: '2026-12-25T00:00:00Z',
    CONSOLIDATE_DRIVE_SINCE: '2026-12-25T00:00:00Z', CONSOLIDATE_BUDGET_MINUTES: '80'
  }});
  const c = env.ctx, recs = [];
  let now = START, calls = 0, daily = 0, spent = 0, cut = false, doubled = false;
  c.console = {log() {}};
  c.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  c.Utilities.sleep = ms => { now += ms; };
  require('./clock')(c);
  for (const key of Object.keys(env.fs)) if (key !== 'practice_playbook') delete env.fs[key];
  c.setupHandoff();
  // Same partial service costs as the day replay, plus one second per model reply.
  const route = env.route;
  env.route = req => {
    now += /sheets\./.test(req.url) ? 400 : /gmail\./.test(req.url) ? 300 :
      /firestore\./.test(req.url) ? 430 : 200;
    return route(req);
  };

  function folder(id, name, parent) {
    env.drive.folders[id] = {id, name, parent: parent || 'root'};
    env.gd.folder(id, name, parent);
  }
  folder('rec', 'Recordings');
  function put(parent, name, mime, text, size) {
    const created = new Date(now);
    const file = env.addFile({parent, name, mime, text, size: size || Buffer.byteLength(text), created, updated: created});
    env.gd.put({...file, modified: now});
    return file;
  }
  function record(hour, n, quote) {
    const at = now - 300000 * n, id = String(hour).padStart(8, '0');
    const base = stamp(at) + '_watch_' + id, month = base.slice(0, 4) + '-' + base.slice(4, 6);
    if (!env.drive.folders[month]) folder(month, month, 'rec');
    folder(id, base, month);
    const parts = [], lines = [], bodies = [], files = [];
    for (let j = 1; j <= n; j++) {
      const name = base + '_p' + String(j).padStart(3, '0') + '_mono.m4a';
      const body = 'Roll ' + hour + ', scene ' + j + '. ' +
        'The river bends around a stretch of flat ground and then turns past the line of trees. '.repeat(25) +
        (j === n ? quote : 'The sky is clear.');
      const f = put(id, name, 'audio/x-m4a', name, BYTES);
      env.worker[f.id] = {text: 'Speaker 1: ' + body, seconds: 300};
      parts.push({part: j, file: name, track: 'mono', bytes: BYTES, durationSec: 300});
      lines.push('[' + new Date((j - 1) * 300000).toISOString().slice(11, 19) + '] S1: ' + body);
      bodies.push(body);
      files.push(f);
    }
    put(id, base + '.meta.json', 'application/json', JSON.stringify({
      schema: 1, status: 'finalized', tracks: ['mono'], source: 'watch',
      recordingId: id.padEnd(26, '0'), startedAt: new Date(at).toISOString(), drive: {folderId: id}, parts
    }));
    recs.push({hour, quote, bodies, files, seen: new Set(), sent: false,
      mark: c.nwtMark_(files[0].id), alert: 'rec:' + c.nwcHash_(base, 10),
      restore: () => put(id, base + '.transcript.txt', 'text/plain', lines.join('\n'))});
  }

  const model = env.gemReply;
  env.gemReply = req => {
    calls++;
    now += 1000;
    const text = req.body.contents[0].parts[0].text;
    if (/^Known speakers:/.test(text)) return reply({mapping: [{local: 'Speaker 1', global: 'Speaker 1', confidence: 0.99}]});
    if (/^Memo recorded/.test(text)) {
      if (mode === 'fault' && !cut) {
        cut = true;
        return {code: 200, body: {candidates: [{finishReason: 'MAX_TOKENS', content: {parts: [{text: '{"joys":['}]}}]}};
      }
      // Wins belong to the hourly pass, outside the sorter's five categories.
      return reply({joys: [], predictions: [], outcomes: [], wrong: [], reps: []});
    }
    return model(req);
  };
  env.say(/[\s\S]/, prompt => {
    const body = prompt.split('<<<CONTENT')[1] || '';
    const hits = recs.filter(r => body.includes(r.quote)).map(({quote}) => item({kind: 'win', quote, what: quote}));
    if (mode === 'fault' && hits.length && !doubled) {
      doubled = true;
      return [...hits, ...hits];
    }
    return hits;
  });

  return function tick(hour) {
    if (hour < OUT - 4) return []; // prime the app-category cursor before the first file
    now = START + hour * HOUR;
    if (hour === OUT) record(hour, 36, 'I finally bound the last volume of the atlas.');
    if (hour === OUT + 1) record(hour, 12, 'I finished restoring the brass lantern this morning.');
    if (hour > OUT && hour < BACK && hour % 24 === 8) record(hour, 1, short[(hour - OUT) / 24 - 1]);
    if (hour === BACK) {
      record(hour, 1, 'I got the little steam engine running again.');
      recs.forEach(r => r.restore());
    }

    const prior = calls;
    if (hour % 24 === 0) daily = spent = 0;
    let peak = 0;
    for (const minute of [0, 15, 30, 45, 54]) {
      // Timers start separate executions. Keep persistent state, clear per-run globals.
      const start = now = START + hour * HOUR + minute * 60000;
      Object.assign(c, {NWC: null, NWC_DEADLINE: 0, NWC_STEP_DEADLINE: 0, NWI_DEADLINE: 0, NWI_PART_TOTALS: {}});
      if (minute === 54) c.runConsolidator();
      else c.runVoiceInbox({triggerUid: 'sim'});
      spent += now - start;
      peak = Math.max(peak, now - start);
    }
    daily += calls - prior;

    const doc = env.docs[env.props.TRANSCRIPTS_DOC_ID].children.map(p => p.text).join('\n');
    const filed = Object.keys(env.fs).filter(k => /^practice_joy_/.test(k))
      .flatMap(k => env.fsVal(k).entries.filter(e => !e.deleted && e.win).map(e => e.what));
    const brief = env.fsVal('brief_today').lines;
    const state = env.gs[env.logId()].tabs.State;
    const out = [{id: 'voice-brief', ok: brief.length <= 12, detail: brief.length + ' lines'}];
    for (const r of recs) {
      // Allow the daily worker quota to reset, but reject a false completion at once.
      const due = hour - r.hour >= 36;
      const count = filed.filter(w => w === r.quote).length;
      const done = state.some(row => row[0] === r.mark && /,done,/.test(row[4]));
      const intact = r.bodies.every((body, i) => {
        const at = doc.indexOf(body);
        if (at === -1) return !r.seen.has(i);
        r.seen.add(i);
        return doc.indexOf(body, at + 1) === -1;
      });
      const full = r.seen.size === r.bodies.length;
      const ok = intact && count <= 1 && (!(done || due || r.sent) || (full && count === 1));
      r.sent ||= count === 1;
      out.push({id: 'voice-' + r.hour, ok, detail: r.seen.size + '/' + r.bodies.length + ' parts, ' +
        count + (count === 1 ? ' win' : ' wins') + (done ? ', marked read' : '')});
      if (r.sent) {
        const stale = brief.some(x => x.id === r.alert);
        out.push({id: 'voice-alert-' + r.hour, ok: !stale,
          detail: stale ? 'Win filed but brief still says unread' : 'No unread warning'});
      }
    }
    const used = JSON.parse(env.props.VOICE_USED || '{}');
    const submitted = new Set(env.jobs.map(j => j.source_id));
    const expected = recs.filter(r => r.hour < BACK).flatMap(r => r.files);
    out.push({id: 'voice-worker', ok: submitted.size === env.jobs.length &&
      (hour < BACK || (submitted.size === expected.length && expected.every(f => submitted.has(f.id)))),
      detail: env.jobs.length + ' worker jobs for ' + expected.length + ' fallback parts'});
    out.push({id: 'voice-budget', ok: peak < 360000 && spent <= 80 * 60000 && daily <= 300 && (used.minutes || 0) <= 120,
      detail: (calls - prior) + ' calls, ' + daily + ' today, peak ' + peak + ' ms, day ' + spent + ' ms'});
    if (mode === 'fault' && hour === 335) out.push({id: 'voice-faults', ok: cut && doubled, detail: 'cut response and duplicate win'});
    return out;
  };
};
