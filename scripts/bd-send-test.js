// Checks for tools/inbox/BdSend.gs (Dec 2, 2026; his Dec 1 feedback "voice transcription inbox to brain dump pipeline waits for me
// to send queued items"): the NW Inbox writes its own Brain Dump lines (voice memo joys, predictions, outcomes and Went wrong, and the
// Consolidator's) into the Brain Dump itself, and marks them sent, so they show in the app for editing without waiting for a device.
// Also tools/inbox/Delete.gs (his Nov 30 feedback: delete by instruction from anything with access to Firebase).
// It uses the sandbox and fakes from scripts/inbox-test.js (Docs, Drive, Firestore). Every Google service is mocked.
// Fixtures are invented entries only. Run: NODE_PATH=$(npm root -g) node scripts/bd-send-test.js [all]
const { sortEnv } = require('./inbox-test.js');

let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };

const NOW = '2026-11-29T22:30:00Z'; // Sun Nov 29, 1:30 PM in Anchorage
const cap = (o) => Object.assign({ id: 'd_vtest1', at: '2026-11-27T00:45:00.000Z', u: 1, text: 'TEST garlic bread with Corky · with Corky', tag: 'joy:', status: 'device', day: '2026-11-26' }, o);
const env0 = (caps, opts = {}) => {
  const env = sortEnv({ now: NOW, props: opts.props });
  env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: caps });
  // The month's Brain Dump: today's heading at the top, then Nov 26's day with a line he typed.
  env.bd.children = [
    { text: 'Sunday, Nov 29, 2026', heading: 'HEADING1', attrs: {}, doc: env.bd },
    { text: 'TEST a line typed today', heading: 'NORMAL', attrs: {}, doc: env.bd },
    { text: 'Thursday, Nov 26, 2026', heading: 'HEADING1', attrs: {}, doc: env.bd },
    { text: 'TEST a line typed on Thursday', heading: 'NORMAL', attrs: {}, doc: env.bd },
  ];
  return env;
};
const caps = (env) => env.fsVal('dump_captures_2026_11').entries;
const send = (env) => env.run('(function () { return JSON.stringify(nwiBdSendRun_()); })');

function partSend() {
  console.log('\n[39. The NW Inbox writes its own Brain Dump lines, under the memo\'s day, and marks them sent]');
  {
    const env = env0([cap(), cap({ id: 'd_vtest2', text: 'TEST the bus will be late', tag: 'predict:', at: '2026-11-29T18:05:00.000Z', day: '2026-11-29' }),
      cap({ id: 'd_app1', text: 'TEST typed in the app', tag: 'note:', dev: 'iPhone Safari k3f9' }),
      cap({ id: 'd_sent1', text: 'TEST already sent', status: 'sent', dev: 'Mac Safari lxws' })]);
    const r = JSON.parse(send(env));
    const bd = env.bdTexts();
    ok(r.sent === 2, 'two waiting NW Inbox lines sent → ' + JSON.stringify(r));
    ok(bd[4] === "joy: TEST garlic bread with Corky · with Corky (from Nikhil's World, 3:45 PM)" && bd[3] === 'Thursday, Nov 26, 2026', "the joy goes right under its own day's heading, in the app's exact shape and stamp (the memo's time) → " + JSON.stringify(bd));
    ok(bd[1] === "predict: TEST the bus will be late (from Nikhil's World, 9:05 AM)" && bd[0] === 'Sunday, Nov 29, 2026', "the prediction goes under today's heading");
    ok(!bd.some(x => /TEST typed in the app|TEST already sent/.test(x)), 'a capture made in the app (it has a device) and one already sent are left alone');
    const c = caps(env).find(x => x.id === 'd_vtest1');
    ok(c.status === 'sent' && c.dev === 'NW Inbox' && typeof c.sentAt === 'string' && JSON.stringify(c.sentParas) === JSON.stringify(["joy: TEST garlic bread with Corky · with Corky (from Nikhil's World, 3:45 PM)"]) && c.sentDoc && c.sentDoc.id === env.bd.id && c.u > 1,
      'the capture is marked sent, with what was written and where (so an edit in the app can find it), and a newer u → ' + JSON.stringify(c));
    ok(caps(env).find(x => x.id === 'd_app1').status === 'device', "the app's own capture still waits for its device");
    ok(env.bd.named.some(n => n.name === 'nw-cap:d_vtest1'), 'the line carries a hidden marker, so it is never written twice');
    // Again: nothing twice.
    const before = JSON.stringify(env.bdTexts());
    const r2 = JSON.parse(send(env));
    ok(r2.sent === 0 && JSON.stringify(env.bdTexts()) === before, 'running again adds nothing');
  }
  {
    console.log('\n[39b. A run that stopped after the Doc was saved, before Firestore: the marker keeps it from being written twice]');
    const env = env0([cap()]);
    send(env);
    // Put the capture back to waiting, as if the "sent" write had been lost.
    const v = env.fsVal('dump_captures_2026_11'); v.entries[0].status = 'device'; delete v.entries[0].dev; env.fsPut('dump_captures_2026_11', v);
    const n = env.bdTexts().filter(x => /garlic bread/.test(x)).length;
    send(env);
    ok(env.bdTexts().filter(x => /garlic bread/.test(x)).length === n && caps(env)[0].status === 'sent', 'the line is not added again, and the capture is marked sent');
  }
  {
    console.log('\n[39c. The same line already in the Brain Dump (a device sent it at the same moment): not written again]');
    const env = env0([cap()]);
    env.bd.children.splice(3, 0, { text: "joy: TEST garlic bread with Corky · with Corky (from Nikhil's World, 3:45 PM)", heading: 'NORMAL', attrs: {}, doc: env.bd });
    send(env);
    ok(env.bdTexts().filter(x => /garlic bread/.test(x)).length === 1 && caps(env)[0].status === 'sent', 'exactly one line, marked sent');
  }
  {
    console.log('\n[39d. What it leaves for the app]');
    const long = Array.from({ length: 13 }, (_, i) => 'TEST line ' + (i + 1)).join('\n');
    const env = env0([cap({ id: 'd_vlong', text: long, tag: '' }), cap({ id: 'd_vtwo', text: 'TEST one\nTEST two', tag: 'note:' }), cap({ id: 'd_vdel', deleted: true })]);
    const r = JSON.parse(send(env));
    ok(r.sent === 0 && r.left === 2 && caps(env).filter(c => c.status === 'device' && !c.dev).length === 3, 'a paste and a capture of more than one line are left for the app (it writes the Pastes doc and soft line breaks); a deleted capture is skipped → ' + JSON.stringify(r));
  }
  {
    console.log('\n[39e. No Brain Dump doc for this month: nothing is claimed, the app (which falls back to the newest doc) still sends it]');
    const env = env0([cap()]);
    env.bd.name = 'Brain Dump November 2026'; env.drive.files[env.bd.id].name = 'Brain Dump November 2026';
    const r = JSON.parse(send(env));
    ok(r.sent === 0 && caps(env)[0].status === 'device' && !caps(env)[0].dev, 'left waiting and unclaimed');
    ok(env.logRows().some(row => /no doc named "Brain Dump Nov 2026"/.test(row[5])), 'the log says why, with the exact name it looks for');
  }
  {
    console.log('\n[39f. The Doc write fails: the claim is given back, so the app or the next run can send it]');
    const env = env0([cap()]);
    const orig = env.ctx.DocumentApp.openById;
    env.ctx.DocumentApp.openById = (id) => { const d = orig(id), b = d.getBody(); return Object.assign({}, d, { getBody: () => Object.assign({}, b, { insertParagraph: () => { throw new Error('Docs is busy'); } }) }); };
    const r = JSON.parse(send(env));
    env.ctx.DocumentApp.openById = orig;
    ok(r.sent === 0 && caps(env)[0].status === 'device' && !caps(env)[0].dev, 'still waiting, no device named → ' + JSON.stringify(caps(env)[0]));
  }
  {
    console.log('\n[39f2. The "sent" write was lost after the line was written: the NW Inbox finishes its own claim next run]');
    const env = env0([cap({ dev: 'NW Inbox', claimedAt: '2026-11-29T22:00:00.000Z' })]);
    send(env);
    ok(caps(env)[0].status === 'sent' && env.bdTexts().filter(x => /garlic bread/.test(x)).length === 1, 'a capture it claimed before is sent once');
  }
  {
    console.log('\n[39g. It runs on its own: in every voice run, and with BD_SEND_ENABLED=false it does nothing]');
    const env = env0([cap()]);
    env.twoRuns();
    ok(caps(env)[0].status === 'sent', 'a voice run sends it (every 15 minutes, no device needed)');
    const off = env0([cap()], { props: { BD_SEND_ENABLED: 'false' } });
    off.twoRuns();
    ok(caps(off)[0].status === 'device', 'switched off: left for the app, as before');
  }
}

function partDelete() {
  console.log('\n[38. deleteNwEntry: delete by instruction, the way the app does (kept, marked deleted, restorable)]');
  const env = sortEnv({ now: NOW });
  env.fsPut('practice_log_2026_11_28', { date: '2026-11-28', entries: [{ id: 'e_t1', practiceId: 'prediction-log', prediction: 'TEST the shop will be shut', u: 5 }, { id: 'e_t2', practiceId: 'countdown', u: 5 }] });
  env.fsPut('notes_2026_11_28', { date: '2026-11-28', notes: [{ id: 'note_t1', at: '2026-11-28T18:00:00.000Z', u: 5, text: 'TEST a note' }] });
  const out = env.run('(function () { return deleteNwEntry("practice:log:2026_11_28", "e_t1"); })');
  let e = env.fsVal('practice_log_2026_11_28').entries.find(x => x.id === 'e_t1');
  ok(e.deleted === true && e.prediction === 'TEST the shop will be shut' && typeof e.deletedAt === 'string' && e.deletedBy === 'NW Inbox' && e.u > 5, 'marked deleted with its words kept, a time, who, and a newer u → ' + JSON.stringify(e));
  ok(env.fsVal('practice_log_2026_11_28').entries.find(x => x.id === 'e_t2').u === 5, 'the other entry is untouched');
  ok(/deleted/.test(out), 'it says what it did → ' + out);
  env.run('(function () { return restoreNwEntry("practice:log:2026_11_28", "e_t1"); })');
  e = env.fsVal('practice_log_2026_11_28').entries.find(x => x.id === 'e_t1');
  ok(!e.deleted && typeof e.restoredAt === 'string' && e.prediction === 'TEST the shop will be shut', 'restoreNwEntry brings it back');
  env.run('(function () { return deleteNwEntry("notes:2026_11_28", "note_t1"); })');
  ok(env.fsVal('notes_2026_11_28').notes[0].deleted === true && env.fsVal('notes_2026_11_28').notes[0].text === 'TEST a note', 'a note too');
  const bad = env.run('(function () { return deleteNwEntry("kaizen4:logs", "x"); })');
  const miss = env.run('(function () { return deleteNwEntry("practice:log:2026_11_28", "nope"); })');
  ok(/not a key/.test(bad) && /no entry/.test(miss), 'a key it does not handle, or an id that is not there: nothing written, and it says so → ' + bad + ' | ' + miss);
  const fb = env.run('(function () { return deleteNwEntry("feedback:app", "f_1"); })');
  ok(/never deleted/.test(fb), 'feedback is never deleted (append-only) → ' + fb);
}

const only = process.argv[2];
try { if (!only || only === 'all' || only === 'send') partSend(); } catch (e) { failures++; console.log('  ✗ send threw:', e.message); }
try { if (!only || only === 'all' || only === 'delete') partDelete(); } catch (e) { failures++; console.log('  ✗ delete threw:', e.message); }
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
