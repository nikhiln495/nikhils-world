'use strict';
const assert = require('node:assert/strict');
const calendar = require('./calendar');
const devices = require('./devices');
const recordings = require('./recordings');
const {makeDay, START} = require('./days');
const stops = require('./stops');

function replay(mode) {
  const sim = makeDay(mode), voice = recordings(mode);
  const days = [], failures = new Map();
  const hours = [];
  for (let h = 0; h < 336; h++) {
    const row = sim.tick(h);
    row.checks.push(...voice(h));
    assert.equal(row.hour, h);
    const date = new Date(START + (h + 5.5) * 3600000).toISOString().slice(0, 10);
    if (h % 24 === 0) days.push({date, checks: 0, peak: 0, calls: 0, seconds: 0, lines: 0, held: 0, failures: []});
    const day = days.at(-1);
    day.checks += row.checks.length;
    day.peak = Math.max(row.elapsed, day.peak);
    day.lines = Math.max(day.lines, row.lines || 0);
    day.calls += row.calls;
    day.seconds = Math.round(row.seconds);
    day.held = row.held;
    for (const x of row.checks) {
      if (x.ok) continue;
      if (!day.failures.includes(x.id)) day.failures.push(x.id);
      if (!failures.has(x.id)) failures.set(x.id, {id: x.id, first: h, detail: x.detail});
      const f = failures.get(x.id);
      f.last = h; f.latest = x.detail;
    }
    hours.push(row);
  }
  const focused = calendar(mode);
  assert.equal(days.length, 14);
  return {mode, days, failures: [...failures.values()], injected: sim.injected, focused, hours};
}

async function main(args) {
  const json = args.includes('--json'), strict = args.includes('--strict');
  const output = {passes: [], devices: [], stops: []};
  let count = 0;
  for (const mode of ['good', 'fault']) {
    const pass = replay(mode);
    output.passes.push(pass);
    const bad = pass.focused.filter(x => !x.ok);
    count += pass.failures.length + bad.length;
    if (json) continue;
    console.log('\n' + mode + ' | date | assertions | peak seconds | day seconds | model calls | brief lines | mail held | failed checks');
    for (const d of pass.days) console.log([mode, d.date, d.checks, d.peak, d.seconds, d.calls, d.lines, d.held, d.failures.join(', ') || '–'].join(' | '));
    for (const f of pass.failures) console.log('FAIL', f.id, 'hours', f.first, 'to', f.last, f.detail, '→', f.latest);
    console.log('Focused checks:', pass.focused.length - bad.length, 'of', pass.focused.length, 'passed');
    for (const f of bad) console.log('FAIL', f.id, f.detail);
  }
  output.devices = await devices();
  output.stops = stops();
  assert.ok(output.stops.length && output.devices.length);
  for (const [group, cases] of [['Devices', output.devices], ['Recovery', output.stops]]) {
    const bad = cases.filter(x => !x.ok);
    count += bad.length;
    if (!json) {
      console.log(group, cases.length - bad.length, 'of', cases.length, 'passed');
      for (const x of bad) console.log('FAIL', x.id, x.detail);
    }
  }
  const charged = output.stops.map(x => x.accounted);
  output.undercharged = charged.filter(n => n < 359).length;
  if (output.undercharged) count++;
  if (json) console.log(JSON.stringify(output));
  else {
    console.log('Hard stops with under 359 of 360 seconds charged:', output.undercharged, 'of', charged.length);
    console.log('672 hourly snapshots. Failing checks (repeated hours grouped per pass):', count);
  }
  if (strict && count) process.exitCode = 1;
}
module.exports = {replay};
if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e); process.exitCode = 2; });
