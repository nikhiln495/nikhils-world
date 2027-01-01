// Run in either checkout to compare the same 24 hourly inputs. Only the clock,
// service costs and work queues are synthetic. Exercise the real scheduler,
// reservations, model counters, revision check and proposed Docs requests.
const assert = require('node:assert/strict');
const { cEnv } = require('./consolidate-test');
const H = 3600000, start = Date.parse('2030-02-11T00:23:00+05:30');
const props = { CONSOLIDATE_BUDGET_MINUTES: '80', CONSOLIDATE_DAILY_MAX: '300',
  CONSOLIDATE_SUGGESTIONS: 'true', CONSOLIDATE_CLOSE: 'true', CONSOLIDATE_CALENDAR: 'true',
  TZ_SCHEDULE: JSON.stringify([{ from: '2030-01-01', tz: 'Asia/Kolkata' }]) };
const setup = () => {
  const e = cEnv({ now: new Date(start).toISOString(), props }).setup();
  let now = start;
  e.ctx.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  e.jump = ms => { now = ms; };
  e.advance = ms => { now += ms; };
  return e;
};
function document(rows) {
  let endIndex = 1;
  return { revisionId: 'sample', body: { content: [{ endIndex, sectionBreak: {} }].concat(rows.map(([style, text, url]) => {
    endIndex += text.length + 1;
    return { endIndex, paragraph: { paragraphStyle: { namedStyleType: style === 'h' ? 'HEADING_1' : 'NORMAL_TEXT' },
      elements: [{ textRun: { content: text + '\n', textStyle: url ? { link: { url } } : {} } }] } };
  })) } };
}
const plain = rows => rows.map(r => r[1]).join('\n');
function apply(old, req) {
  let text = plain(old);
  for (const { deleteContentRange: del, insertText: add, updateTextStyle: style, updateParagraphStyle: heading } of req) {
    if (del) {
      const { startIndex: a, endIndex: b } = del.range;
      assert.ok(0 < a && a < b && b <= text.length + 1);
      text = text.slice(0, a - 1) + text.slice(b - 1);
    } else if (add) {
      const at = add.location.index - 1;
      assert.ok(at >= 0 && at <= text.length);
      text = text.slice(0, at) + add.text + text.slice(at);
    } else {
      const r = (style || heading).range;
      assert.ok(r.startIndex > 0 && r.endIndex <= text.length + 1 && r.startIndex < r.endIndex);
    }
  }
  return text;
}
const rows = hour => [['h', 'Brief for Monday'], ['t', 'Clock ' + hour],
  ...Array.from({ length: 148 }, (_, i) => [i % 6 ? 't' : 'h', 'Garden report number ' + i + ' 🌱']),
  ['t', 'Paper boat ' + hour, 'https://example.org/boat']];
const late = [
  ['nwsRun_', 'Gemini proposals', 6, 5], ['nwcRunFollowups_', 'Due follow-ups', 7],
  ['nwcFillPredictions_', 'Prediction review', 8], ['nwgRun_', 'Calendar', 14, 40],
  ['nwlRun_', 'learning', 12], ['nwyRun_', 'true now', 38, 70, 10],
  ['nwzRun_', 'open things', 42, 75, 5], ['nwjRun_', 'history', 9]
];
function day(kind) {
  const e = setup(), x = e.ctx, slow = kind === 'slow' ? 1.4 : 1;
  let h = 0, doc = rows(-1), batch, queued = 500, took = {}, max = 0;
  const finished = {}, last = {}, errors = [], incoming = [], handoffs = [];
  const tick = (name, secs) => {
    const ms = Math.round(secs * slow * 1000);
    took[name] = (took[name] || 0) + ms;
    e.advance(ms);
  };
  e.props.PRIVATE_REVIEW_READY = e.props.HANDOFF_DOC_ID = 'example';
  for (const name of ['nwfRun_', 'nwcReplay_', 'nwcRunBrainDumpOld_', 'nwcRunGmailOld_', 'nwgOld_', 'nwpRun_',
    'nwcAgendaFeedback_', 'nwcIndexPredictionDates_', 'nwiBdSendRun_', 'nwcRulesRead_']) x[name] = () => {};
  x.nwcLoadLog_ = () => { x.NWC.logRows = []; tick('start', 4); };
  const book = e.newDoc('Brain Dump Feb 2030', [{ text: 'Monday, Feb 11, 2030', heading: 'HEADING1' }]);
  const scan = x.nwcBdScan_, ask = x.nwcAsk_;
  x.nwcBdScan_ = (...args) => {
    tick('Brain Dump', [34,36,38,39,40,41,43][h % 7]);
    return scan(...args);
  };
  x.nwcAsk_ = (...args) => {
    const answer = ask(...args);
    if (args[0][0].text.includes('Garden parcel ' + h + '.')) incoming.push(h);
    return answer;
  };
  x.nwcAppEntries_ = () => tick('App entries', 4);
  x.nwiConsolidateVoice_ = () => tick('Voice memos', 3);
  x.nwcRunScreens_ = () => tick('Screenshots', 1);
  x.nwcRunGmail_ = () => tick('Gmail', 5);
  x.nwdRun_ = () => { if (!x.NWC.sampleRead) tick('Drive', [11,12,13,14,15,17,19][h % 7]); x.NWC.sampleRead = true; };
  x.nwcRunFireflies_ = () => tick('Fireflies', 2);
  x.nwcRunSheetInputs_ = () => {
    tick('Personal sheets', 1.1);
    if (kind === 'full') {
      while (queued && !x.nwcOut_()) {
        x.nwcAsk_([{ text: 'Seed ' + queued-- }], 'Test', {}, 40, 0);
        tick('Personal sheets', 7);
      }
      x.NWC.pending = queued;
    }
  };
  const get = x.nwcFetch_, post = x.nwcPost_;
  x.nwcFetch_ = (url, ...args) => url.includes('documents/example?') ? document(doc) : get(url, ...args);
  x.nwcPost_ = (url, payload) => {
    if (!url.includes('documents/example:batchUpdate')) return post(url, payload);
    assert.equal(payload.writeControl.requiredRevisionId, 'sample');
    batch = payload.requests;
  };
  x.nwcHandoff_ = () => {
    const wanted = rows(h);
    batch = [];
    try {
      assert.ok(x.nwsvHandoff_('example', wanted));
      assert.equal(apply(doc, batch), plain(wanted));
    } catch (err) { errors.push(err); }
    // First 21 inputs total 1,108 s for a complete rewrite with 6 s
    // overhead. Model a fixed round trip and a cost per inserted character.
    const whole = h % 3 === 2 ? [23,24,25,24,25,24,25][Math.floor(h / 3) % 7] : [38,45,55,62,67,69,70][h % 7];
    const amount = batch.reduce((n, r) => n + (r.insertText?.text.length || 0), 0);
    const cost = 6 + 1 + (whole - 1) * amount / plain(wanted).length;
    max = Math.max(max, cost * slow);
    tick('handoff Doc', cost);
    doc = wanted;
    handoffs.push(h);
  };
  for (const [fn, name, secs, min = 0, gap = 0] of late) {
    finished[name] = 0;
    x[fn] = () => {
      if ((name === 'true now' && h < 5) || h - last[name] < gap || x.NWC_DEADLINE - x.Date.now() < min * 1000) return false;
      tick(name, secs);
      if (x.nwcOut_()) return false;
      last[name] = h;
      finished[name]++;
      return true;
    };
  }
  const totals = [];
  for (; h < 24; h++) {
    e.jump(start + H * h);
    book.children.splice(1, 0, { text: 'Garden parcel ' + h + '.', heading: 'NORMAL', attrs: {}, doc: book });
    e.drive.files[book.id].updated = new Date(x.Date.now() - 1000);
    x.nwiAddVoiceSeconds_(Math.min(x.nwiVoiceRoom_(new x.Date()).s, 45));
    e.run('runConsolidator');
    totals.push(JSON.parse(e.props.CONSOLIDATE_USED).seconds + JSON.parse(e.props.NWI_VOICE_SECONDS).seconds);
  }
  const calls = JSON.parse(e.props.CONSOLIDATE_CALLS).n;
  const seconds = Object.fromEntries(Object.entries(took).map(([name, ms]) => [name, +(ms / 1000).toFixed(1)]));
  process.stdout.write(JSON.stringify({ kind, seconds, finished, calls, max: +max.toFixed(2), incoming: incoming.length, handoffs: handoffs.length, used: totals.at(-1) }) + '\n');
  if (errors.length) throw errors[0];
  assert.deepEqual(incoming, Array.from({ length: 24 }, (_, i) => i));
  assert.deepEqual(handoffs, incoming);
  assert.ok(Math.max(...totals) <= 4800 && calls <= 300);
  if (kind === 'full') assert.ok(queued && queued < 500);
  if (kind === 'ordinary') assert.ok(max <= 10);
  const state = JSON.parse(e.props.NWC_TURNS);
  for (const name in finished) {
    assert.ok(finished[name] > 0, name);
    assert.ok(state[name].done >= start, name);
  }
}

function edits() {
  const e = setup(), x = e.ctx;
  e.props.PRIVATE_REVIEW_READY = e.props.HANDOFF_DOC_ID = 'example';
  const old = [['h', 'Brief for Monday'], ['t', '🌈'], ['t', 'repeat'], ['t', 'repeat'],
    ['h', 'Seeds'], ['t', 'Plant', 'https://example.org/old']];
  let requests;
  x.nwcFetch_ = () => document(old);
  x.nwcPost_ = (_, body) => { requests = body.requests; };
  const check = wanted => {
    requests = [];
    x.nwsvHandoff_('example', wanted);
    assert.equal(apply(old, requests), plain(wanted));
  };
  check(old);
  assert.equal(requests.length, 0);
  check([['h', 'Brief for Tuesday'], old[1], old[2], ['t', '🌼'], old[4], old[5], ['h', 'Finish']]);
  check([old[0], old[1], old[2]]);
  check([old[0], ['t', 'New'], ...old.slice(1)]);
  check([old[0], ...old.slice(2, 4), ['h', 'New heading'], old[5]]);
  check([...old.slice(0, -1), ['t', 'Plant', 'https://example.org/new']]);
  assert.equal(requests.at(-1).updateTextStyle.textStyle.link.url, 'https://example.org/new');
  check([...old.slice(0, 4), ['t', 'Seeds'], old[5]]);
  assert.equal(requests.find(r => r.updateParagraphStyle).updateParagraphStyle.paragraphStyle.namedStyleType, 'NORMAL_TEXT');
  const unsafe = document(old);
  unsafe.body.content.splice(2, 0, { table: {} });
  x.nwcFetch_ = () => unsafe;
  assert.throws(() => check(old), /structure/);
  const sorted = x.nwcLateOrder_([['a'], ['b'], ['c']], { a: { done: 8 }, b: { done: 2 }, c: { done: 5 } }, start);
  assert.equal(sorted.map(s => s[0]).join(''), 'bca');
}

function safeguards() {
  const e = setup(), x = e.ctx;
  const base = e.route;
  let attempts = 0;
  e.route = c => /Log!A2:K/.test(decodeURIComponent(c.url)) && !attempts++ ? { code: 503, body: {} } : base(c);
  e.run('runConsolidator');
  assert.ok(attempts >= 2 && e.log.sleeps.includes(750));
  assert.ok(JSON.parse(e.props.NWC_TURNS)['Prediction review'].done);
  e.route = () => { attempts++; return { code: 503, body: {} }; };
  attempts = 0;
  assert.throws(() => x.nwcFetch_('https://sheets.googleapis.com/example'), /503/);
  assert.equal(attempts, 2);
  assert.throws(() => x.nwcPost_('https://sheets.googleapis.com/example', {}), /503/);
  assert.equal(attempts, 3);

  const w = setup(), y = w.ctx;
  y.setupHandoff();
  y.nwsRun_ = () => false;
  y.nwlRun_ = () => { throw Error('excluded words'); };
  w.run('runConsolidator');
  assert.equal(y.nwhLate_(new y.Date(start + 24 * H - 1)), null);
  w.jump(start + 24 * H);
  const warning = y.nwhLate_(new y.Date()).line;
  assert.match(warning.t, /24 hours.*Gemini.*learning/);
  assert.doesNotMatch(warning.t, /excluded/);
  w.run('runConsolidator');
  assert.ok(w.fsVal('brief_today').lines.some(l => l.id.startsWith('watch:late:')));
  const order = [];
  y.nwsRun_ = () => { order.push('first'); };
  y.nwlRun_ = () => { order.push('second'); };
  w.jump(start + 26 * H);
  w.run('runConsolidator');
  assert.deepEqual(order, ['first', 'second']);
  assert.ok(!w.fsVal('brief_today').lines.some(l => l.t.includes('Gemini suggestions')));
}
const log = console.log;
console.log = () => {};
try {
  for (const kind of ['ordinary', 'slow', 'full']) day(kind);
  edits();
  safeguards();
} finally { console.log = log; }
