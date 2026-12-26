// One world per interruption. A VM timeout stops execution without running the
// catch/finally blocks which an ordinary thrown exception would still execute.
'use strict';
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {makeDay, at, result} = require('./days');

const note = 'I fitted the final tile in the hallway.';
const letter = 'I learned to play the wooden flute.';
const memo = 'I cycled all the way around the lake.';
const marker = 'I folded a small green bird.';

function scenario(voice, target) {
  const sim = makeDay('good'), {env} = sim, c = env.ctx;
  sim.tick(0);
  const stepMap = new Map(), stack = [];
  let hit = false, stage = '', used = 0;
  const service = (type) => {
    if (!stage) return;
    const actions = stepMap.get(stage);
    actions.push(type);
    if (target && stage === target.stage && target.action === actions.length) {
      assert.equal(type, target.type, 'step changed between baseline and replay');
      hit = true;
      sim.advance(at(1) + 360000 - c.Date.now());
      // The VM watchdog interrupts wait. No CPU spin and no sleep on the fake clock.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
      throw new Error('Watchdog did not interrupt the run');
    }
  };
  // Instrument the timed callback in memory. No step is replaced or skipped.
  const entry = voice ? 'runVoiceInbox' : 'nwcRun_';
  const source = c[entry].toString(), needle = 'try { return fn(); } finally';
  assert.equal(source.split(needle).length, 2, 'timing hook changed');
  c.__observe = (name, fn) => {
    stack.push(stage); stage = name;
    if (!stepMap.has(stage)) stepMap.set(stage, []);
    const size = stepMap.get(stage).length;
    try { return fn(); }
    finally {
      if (stepMap.get(stage).length === size) service('return');
      stage = stack.pop();
    }
  };
  vm.runInContext(source.replace(needle, 'try { return __observe(name, fn); } finally'), c);
  function wrap(obj, key, label) {
    const fn = obj[key];
    obj[key] = function (...args) {
      const out = fn.apply(this, args);
      service(typeof label === 'function' ? label(...args) : label);
      return out;
    };
  }
  wrap(c.UrlFetchApp, 'fetch', (url, opts) =>
    /firestore/.test(url) && /patch|post/i.test(opts?.method) ? 'app write' :
    /sheets\./.test(url) && /post/i.test(opts?.method) ? 'sheet write' : 'request');
  wrap(c.DocumentApp, 'openById', 'document');
  wrap(c, 'nwiSet_', 'property');
  wrap(c, 'nwiProp_', 'setting');
  wrap(c, 'nwcOut_', 'budget');
  wrap(c, 'nwcStateRead_', 'state');
  wrap(c, 'nwiCollectVoiceFiles_', 'scan');
  const script = new vm.Script(voice ? 'runVoiceInbox({triggerUid:"timer"})' : 'runConsolidator()');
  const seed = () => {
    env.fsPut('dump_captures_2026_12', {month: '2026_12', entries: [
      {id: 'fold', at: new Date(c.Date.now()).toISOString(), day: '2026-12-26',
        text: marker, tag: 'note:', status: 'device', u: c.Date.now()}
    ]});
    if (voice) {
      env.props.RECLY_ROOT_FOLDER_ID = ''; // manual inbox, rather than the folder scan
      const file = env.addAudio('20261225T193000Z_test.m4a', 'Speaker 1: ' + memo, 20,
        {updated: new Date(c.Date.now() - 60000)});
      env.gd.put({...file, modified: +file.updated});
    } else {
      sim.note(note); sim.addMail(1, letter); sim.expect(letter);
    }
  };
  const counter = voice ? 'NWI_VOICE_SECONDS' : 'CONSOLIDATE_USED';
  const seconds = () => JSON.parse(env.props[counter] || '{}').seconds || 0;
  const before = seconds();
  try {
    sim.tick(1, seed, () => script.runInContext(c, target ? {timeout: 900} : {}));
  } catch (e) {
    if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT' || !hit) throw e;
  }
  if (!target) return stepMap;
  assert.ok(hit, 'missed ' + target.stage);
  used = seconds() - before;
  // Restore only transient instrumentation and the per-invocation property cache.
  // Keep all service state, including every write before the cut.
  stage = '';
  vm.runInContext(source, c);
  c.nwiPropsHold_(false);
  const observed = [];
  for (let i = 2; i <= 5; i++) {
    const r = sim.tick(i, null, voice ? () => c.runVoiceInbox({triggerUid:'timer'}) : undefined);
    const lines = Object.values(env.docs).filter(d => /^Brain Dump Dec/.test(d.name))
      .flatMap(d => env.paras(d)).filter(t => t.includes(marker)).length;
    const copies = voice ? [env.paras(env.docs[env.props.TRANSCRIPTS_DOC_ID]).filter(t => t.includes(memo)).length] :
      [note, letter].map(q => sim.entries().filter(e => e.what === q).length);
    observed.push([lines, ...copies]);
    assert.ok(r.elapsed < 360, 'recovery run hit six minutes');
    if (!voice) assert.ok(r.checks.filter(x => ['guests', 'brief', 'model', 'time'].includes(x.id)).every(x => x.ok));
  }
  const ok = observed.every(a => a.every(n => n <= 1)) && observed.at(-1).every(n => n === 1);
  return {...result((voice ? 'voice/' : 'hourly/') + target.stage, ok,
    target.type + ' → ' + observed.map(a => a.join('/')).join(', ')), accounted: Math.round(used)};
}

module.exports = function stops() {
  const results = [];
  for (const voice of [false, true]) {
    const steps = scenario(voice);
    for (const [stage, actions] of steps) {
      // Prefer the interval immediately after a durable effect, before a receipt.
      const effect = ['app write', 'sheet write', 'request', 'document', 'scan', 'property'].find(t => actions.includes(t));
      const positions = actions.flatMap((t, i) => !effect || t === effect ? [i] : []);
      const i = positions[Math.floor(positions.length / 2)];
      results.push(scenario(voice, {stage, action: i + 1, type: actions[i]}));
    }
  }
  return results;
};
