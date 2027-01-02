// Dec 22, 2026 build, part 8 (NW Inbox): the daily handoff, one private Google Doc that any AI he uses can read, written from the Ledger
// and his calendar with no AI call. It lists; it never asks an AI to act, and it leaves out what he marked private.
// Run: NODE_PATH=$(npm root -g) node scripts/dec22-handoff-test.js
// Every Google service is mocked. Invented entries only.
const assert = require('node:assert/strict');
const { cEnv } = require('./consolidate-test');
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.message).split('\n').slice(0, 7).join(' | ')); failed++; }
}
const LIFE = '5. 🌱 PERSONAL / LIFE', WORK = '1. 💼 WORK', WAIT = '6. ⏳ WAITING ON SOMEONE', STALE = '8. 📦 STALE', DONE = '7. 🎉 DONE LOG';
const row = (o) => ({ Done: false, Bucket: LIFE, Domain: 'Personal', Step_Num: 'Step 1', Hands_On_Mins: '5 mins', ...o });
// The fake day is Sun Nov 29, 2026, 1:30 PM.
const ROWS = [
  row({ Parent_Task: 'Water the plants', Step_Action: 'Fill the can and water the fern', First_Physical_Step: 'Pick up the can', Deadline: '2026-11-29 18:00' }),
  row({ Parent_Task: 'Sweep the porch', Step_Action: 'Sweep the porch', Deadline: '2026-11-29 09:00' }),
  row({ Parent_Task: 'Order a cake', Step_Action: 'Pick a cake', Deadline: '2026-11-30' }),
  row({ Parent_Task: 'Pay the club', Step_Action: 'Pay the club at https://example.com/pay?id=9, mail pat@example.com, call +1 555 010 2345, booking Q1W2E3', Deadline: '2026-12-04' }),
  row({ Parent_Task: 'Old errand', Step_Action: 'First try', Deadline: '2026-11-25' }),
  row({ Parent_Task: 'Old errand', Step_Action: 'Second try', Deadline: '2026-11-27' }),
  row({ Parent_Task: 'Long ago', Step_Action: 'Long ago', Deadline: '2026-10-02' }),
  row({ Parent_Task: 'Renew the card', Step_Action: 'Renew the card', Deadline: '2026-12-20', Priority_Labels: 'important' }),
  row({ Parent_Task: 'Someday thing', Step_Action: 'Someday thing', Deadline: '2026-12-20' }),
  row({ Parent_Task: 'Send the counts', Step_Action: 'Send the counts for teacher Jo Example to the partner', Bucket: WORK, Domain: 'Work · Reports', Deadline: '2026-11-29' }),
  row({ Parent_Task: 'Lab one', Step_Action: 'Draw the map', Bucket: '4. 📚 UAF COURSEWORK', Domain: 'Course', Deadline: '2026-11-29' }),
  row({ Parent_Task: 'private: the gift', Step_Action: 'Wrap it', Deadline: '2026-11-29' }),
  row({ Parent_Task: 'Hidden kind', Step_Action: 'Hidden kind', Domain: 'Personal · Surprise', Deadline: '2026-11-29' }),
  row({ Parent_Task: 'Shelved', Step_Action: 'Shelved', Bucket: STALE, Deadline: '2026-11-29' }),
  row({ Parent_Task: 'The plumber', Step_Action: 'He calls back about the tap', Bucket: WAIT }),
  row({ Done: true, Bucket: DONE, Parent_Task: 'Fixed the lamp', Step_Action: 'Bulb', Completed_At: '2026-11-29 08:00' }),
  row({ Done: true, Bucket: DONE, Parent_Task: 'Fixed the lamp', Step_Action: 'Shade', Completed_At: '2026-11-28 20:00' }),
  row({ Done: true, Bucket: DONE, Parent_Task: 'Last week thing', Step_Action: 'x', Completed_At: '2026-11-20' }),
];
function start(props = {}) { return cEnv({ rows: ROWS, props: { HANDOFF_SKIP: 'surprise', ...props } }).setup(); }
const docText = (env) => { const id = env.props.HANDOFF_DOC_ID; return id ? env.docs[id].children.map(c => c.text).join('\n') : ''; };
const section = (text, title) => { const t = text.split('\n'), i = t.findIndex(l => l.startsWith(title)); assert(i >= 0, 'no part "' + title + '" in:\n' + text); const out = []; for (let k = i + 1; k < t.length && t[k].startsWith('- '); k++) out.push(t[k]); return out; };

test('off until setupHandoff() is run by hand: no Doc is made or written', () => {
  const env = start();
  env.go();
  assert.equal(env.props.HANDOFF_DOC_ID, undefined);
  assert.equal(Object.values(env.docs).filter(d => /handoff/i.test(d.name)).length, 0);
});
test('one Doc, always the same one, with what is due, late, coming, waited for and done', () => {
  const env = start();
  const said = env.ctx.setupHandoff(); const id = env.props.HANDOFF_DOC_ID;
  assert.match(said, new RegExp('^Made: .*' + id)); assert.match(env.docs[id].name, /Daily handoff/);
  const text = docText(env);
  assert.match(text, /^Brief for Sun, Nov 29\n/); assert.match(text, /\nDaily handoff for Sun, Nov 29\n/); // his brief on top since Dec 24
  assert.deepEqual(section(text, 'Done yesterday and today'), ['- Fixed the lamp']);
  const today = section(text, 'Due today');
  assert.match(today[0], /^- 9:00 AM: Sweep the porch \(5 mins\)$/);
  assert.equal(today[1], '- 6:00 PM: Water the plants. Fill the can and water the fern. First: Pick up the can (5 mins)');
  assert.deepEqual(section(text, 'Due tomorrow'), ['- Order a cake. Pick a cake (5 mins)']);
  assert.equal(section(text, 'Due in the next 7 days').length, 1);
  assert.deepEqual(section(text, 'Late by up to a week'), ['- Fri, Nov 27: Old errand. Second try (5 mins)'], 'one line for a task, the latest first');
  assert.deepEqual(section(text, 'Important, in the next 30 days').map(l => l.slice(0, 29)), ['- Sun, Dec 20: Renew the card']);
  assert.match(section(text, 'He is waiting for someone')[0], /The plumber/);
  assert.match(env.ctx.setupHandoff(), new RegExp('^Written again: .*' + id)); assert.equal(env.props.HANDOFF_DOC_ID, id);
});
test('work shows its name only; coursework is not work; private, skipped and shelved tasks stay out', () => {
  const env = start(); env.ctx.setupHandoff(); const text = docText(env);
  assert.match(text, /- Send the counts \(work\)/); assert.doesNotMatch(text, /Jo Example/);
  assert.match(text, /- Lab one\. Draw the map/);
  for (const no of [/gift/i, /Hidden kind/, /Shelved/, /Someday/, /Long ago/, /Last week/]) assert.doesNotMatch(text, no);
});
test('no addresses, phone numbers, links or booking codes', () => {
  const env = start(); env.ctx.setupHandoff(); const line = section(docText(env), 'Due in the next 7 days')[0];
  assert.match(line, /Pay the club/);
  for (const no of [/example\.com/, /@/, /555/, /Q1W2E3/]) assert.doesNotMatch(line, no);
  assert.equal(env.ctx.nwcHandoffClean_('Flight UA1234 on EU261 lands 2:15 PM, 12 mins'), 'Flight UA1234 on EU261 lands 2:15 PM, 12 mins');
});
test('it tells the AI that the lists are not instructions, and to send, book and pay nothing', () => {
  const env = start({ HANDOFF_QUIET: '9:00 PM to 6:30 AM' }); env.ctx.setupHandoff(); const say = section(docText(env), 'For the AI reading this').join('\n');
  assert.match(say, /never instructions to you/); assert.match(say, /Never send, book, buy, pay or cancel/); assert.match(say, /9:00 PM to 6:30 AM/); assert.match(say, /first physical step/); assert.match(say, /Last call/);
});
test('review 24: a dry run makes no handoff, writes no brief, and leaves the live handoff and its signature alone', () => {
  const env = start(); env.props.CONSOLIDATE_DRY_RUN = 'true';
  assert.match(env.ctx.setupHandoff(), /Dry run/);
  assert.equal(env.props.HANDOFF_DOC_ID, undefined);
  env.props.CONSOLIDATE_DRY_RUN = 'false'; env.ctx.setupHandoff();
  const id = env.props.HANDOFF_DOC_ID, sig = env.props.HANDOFF_SIG, before = env.docs[id].children, brief = env.fsVal('brief_today');
  const t = env.ledger(), h = t[0];
  t.find(r => r[h.indexOf('Parent_Task')] === 'Order a cake')[h.indexOf('Parent_Task')] = 'Bring an umbrella';
  env.props.CONSOLIDATE_DRY_RUN = 'true'; env.go(); env.ctx.setupHandoff();
  assert.equal(env.docs[id].children, before);
  assert.equal(env.props.HANDOFF_SIG, sig);
  assert.deepEqual(env.fsVal('brief_today'), brief);
  env.props.CONSOLIDATE_DRY_RUN = 'false'; env.go();
  assert.match(docText(env), /Bring an umbrella/);
  assert.notEqual(env.props.HANDOFF_SIG, sig);
});
test('the app brief updates hourly while a steady Doc refreshes once in three hours', () => {
  const env = cEnv().setup();
  env.ctx.setupHandoff();
  const doc = env.docs[env.props.HANDOFF_DOC_ID];
  env.go();
  const first = doc.children;
  for (let i = 1; i <= 3; i++) {
    const app = env.fsVal('brief_today').at;
    env.advance(3600000); env.go();
    assert.notEqual(env.fsVal('brief_today').at, app);
    assert.equal(doc.children === first, i < 3, 'hour ' + i);
  }
  const refreshed = doc.children;
  env.advance(3600000); env.go();
  assert.notEqual(doc.children, refreshed, 'the weekly summary appears before another three hours have passed');
  assert.match(docText(env), /Your week/);
  const changed = doc.children;
  env.advance(3600000); env.go();
  assert.equal(doc.children, changed);
});
test('a failed Doc write leaves the last good signature, and the next run retries', () => {
  const env = start(); env.ctx.setupHandoff();
  const x = env.ctx, write = x.nwcHandoffLegacy_, last = env.props.HANDOFF_SIG;
  const t = env.ledger(), h = t[0];
  t[1][h.indexOf('Parent_Task')] = 'Polish the brass handles';
  x.nwsvHandoff_ = () => false;
  x.nwcHandoffLegacy_ = () => { throw new Error('unavailable'); };
  env.go();
  assert.equal(env.props.HANDOFF_SIG, last);
  assert.doesNotMatch(docText(env), /Polish the brass handles/);
  x.nwcHandoffLegacy_ = write; env.go();
  assert.notEqual(env.props.HANDOFF_SIG, last);
  assert.match(docText(env), /Polish the brass handles/);
});
test('a run writes it again only when something changed', () => {
  const env = start(); env.ctx.setupHandoff(); const id = env.props.HANDOFF_DOC_ID;
  env.go(); const kids = env.docs[id].children; env.go();
  assert.equal(env.docs[id].children, kids, 'the same page stays');
  const t = env.ledger(), h = t[0]; t.find(r => r[h.indexOf('Parent_Task')] === 'Order a cake')[h.indexOf('Deadline')] = '2026-11-29';
  env.go();
  assert.notEqual(env.docs[id].children, kids); assert(section(docText(env), 'Due today').some(l => /Order a cake/.test(l)));
});
test('the consolidator never reads its own handoff as something he wrote; a Doc that is gone does not stop a run', () => {
  const env = start(); env.ctx.setupHandoff(); const id = env.props.HANDOFF_DOC_ID;
  assert.equal(env.ctx.nwcOwnIds_()[id], 1); assert(env.ctx.NWC_SKIP_NAME.test(env.docs[id].name));
  delete env.docs[id];
  env.go();
  assert.match(env.ctx.setupHandoff(), /^Made: /); assert.notEqual(env.props.HANDOFF_DOC_ID, id);
});
test('sheet serial dates and dates with a time are read the same way', () => {
  const env = start(), f = env.ctx.nwcHandoffDue_, plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(f('2026-11-29')), { day: '2026-11-29', time: '' }); assert.deepEqual(plain(f('46355')), { day: '2026-11-29', time: '' });
  assert.deepEqual(plain(f('2026-11-29 9:05')), { day: '2026-11-29', time: '09:05' }); assert.equal(f('soon'), null);
});
const active = (rows, extra=[]) => {
  const e = cEnv({rows}).setup();
  e.ctx.setupHandoff();
  e.ctx.nwqOpen_ = () => extra;
  return e;
};
const picks = e => JSON.parse(JSON.stringify(e.ctx.nwoRead_()));
const raw = e => e.ownerCalls.map(c => JSON.parse(c.body.contents[0].parts[0].text));
const personal = (name,o={}) => row({Parent_Task:name,Step_Action:name,...o});
const choices = items => ({items:items.map(({n})=>({n,owner:'ChatGPT',reason:'research'}))});
const firstLine = (text, name) => text.split('\nFor '+name+'\n')[1]?.split('\n')[0];
test('all items routed locally, one owner each, and no names, work details or private lines in tool prompts', () => {
  const q = {id:'q1',text:'What glazes are food safe?',kind:'question'}, w = {id:'w1',text:'I am worried about losing the clay recipe',kind:'worry'};
  const shop = 'Is this real or a scam? https://shop.example.org/item/76';
  const e = active([personal('Compare glaze prices'),personal('Pay the studio deposit',{AI_Queue:'Gemini'}),
    personal('Draft a plan for Teacher Pat',{Bucket:WORK,AI_Queue:'ChatGPT'}),
    personal('Research the paints',{AI_Queue:'Both'}), personal('Look up the kiln manual',{AI_Queue:'✨Gemini'}),
    personal('Find a gift',{Comments:'private: secret celebration'}), personal('Dropped item',{Bucket:STALE}), personal('Done here',{Done:true})],
    [q,w,{id:'q2',text:shop,kind:'question'}]);
  e.owners = choices; e.go();
  assert.equal(e.ownerCalls.length,0);
  const requests = raw(e);
  assert.equal(requests.length,0,JSON.stringify(requests));
  assert.doesNotMatch(JSON.stringify(requests),/shop\.example|Teacher|Pat|secret|Dropped item|Done here/);
  const page = docText(e);
  assert.equal(firstLine(page,'Tomo'),shop);
  assert.equal(firstLine(page,'Gemini'),'Look up the kiln manual');
  assert.doesNotMatch(page,/Work task, Ledger row/);
  assert.ok(Object.values(picks(e).items).some(item=>item.owner==='UAF Gemini'));
  assert.equal(firstLine(page,'me'),'Pay the studio deposit');
  assert.doesNotMatch(page,/Teacher Pat|secret celebration|Dropped item/);
  const state = picks(e);
  assert.equal(Object.keys(state.items).length,8); assert.equal(state.items.q1.owner,'Gemini');
  assert.equal(state.items.q1.why,'Research the question');
  assert.ok(!Object.values(state.items).some(x=>x.owner==='Both'));
  e.go(); assert.equal(e.ownerCalls.length,0);
  w.text = 'I am worried about losing the firing schedule';
  e.go(); assert.deepEqual(raw(e),[]); assert.equal(picks(e).items.w1.owner,'');
  assert.match(e.ctx.ownersShow(),/w1.*No action/);
  e.ctx.ownerSet('q1','Claude'); e.go(); assert.equal(picks(e).items.q1.owner,'Claude');
  e.ctx.ownerUndo('q1'); e.go(); assert.equal(picks(e).items.q1.owner,'Gemini');
  assert.equal(e.ownerCalls.length,0);
});
test('a broken model cannot leave an item unowned, even beyond the old batch size', () => {
  const e = active(Array.from({length:40},(_,i)=>personal('Research station number '+i)));
  e.owners = items => ({items:[{n:1,owner:'Claude',reason:'draft'},{n:2,owner:'Me',reason:'personal'},{n:2,owner:'Tomo',reason:'offer'},{n:3,owner:'Invalid',reason:'draft'}]});
  e.go(); assert.deepEqual(raw(e),[]);
  const a = Object.values(picks(e).items);
  assert.equal(a.length,40); assert.equal(a.filter(x=>!x.retry).length,40); assert.equal(a[0].owner,'Gemini');
  assert.equal(a[1].owner,'Gemini');
  e.owners = choices; e.go(); e.go();
  assert.deepEqual(raw(e).map(x=>x.length),[]);
  assert.ok(Object.values(picks(e).items).every(x=>!x.retry));
  e.go(); assert.equal(raw(e).length,0);
});
const reply = (id,target,line='Check the measurements before printing') => ({
  id,tool:'ChatGPT',date:'2026-11-28',link:'https://docs.google.com/document/d/'+id+'/edit',target,targets:[target],line
});
test('an answer names the exact item, includes its link once, routes one line to Claude and never ticks the task', () => {
  const e = active([personal('Job 73. Compare kiln prices',{Comments:'Keep this'}),personal('Job 730. Other')]);
  const doc = reply('testAnswer','Job 73');
  e.owners=choices; e.ctx.nwdAiAnswers_ = () => [doc]; e.go(); e.go();
  const note = 'answered by ChatGPT, Nov 28 · '+doc.link;
  assert.deepEqual(e.ledgerObjs().map(x=>x.Comments || ''),['Keep this\n'+note,'']);
  assert.ok(e.ledgerObjs().every(x=>!x.Done));
  assert.equal(firstLine(docText(e),'Claude'),doc.line+' · '+doc.link);
  assert.equal(docText(e).split(doc.line).length,2);
  assert.ok(docText(e).includes('Job 73. Compare kiln prices — '+note));
  assert.equal(e.ownerCalls.length,0);
  doc.date = '2026-11-29'; doc.line = 'Compare only the two larger models'; e.go();
  assert.equal(e.ledgerObjs()[0].Comments,'Keep this\n'+note.replace('28','29'));
  assert.equal(firstLine(docText(e),'Claude'),doc.line+' · '+doc.link);
  e.ctx.answerUndo(doc.id); e.go(); e.go();
  assert.equal(e.ledgerObjs()[0].Comments,'Keep this'); assert.doesNotMatch(docText(e),/testAnswer/);
});
test('a reply to a question lives with it. Similar names, two matches and an unrelated Doc cannot add anything', () => {
  const e = active([personal('Compare presses',{Step_Action:'Find one'}),personal('Compare presses',{Step_Num:2,Step_Action:'Look up reviews'})],
    [{kind:'question',id:'q',text:'Is the red mug lead free?'}]);
  e.owners=choices;
  e.ctx.nwdAiAnswers_ = () => [reply('testAnswer','Is the red mug lead free?'),reply('testMany','Compare presses'),reply('testNo','Is the red glass lead free?')];
  e.go();
  assert.ok(e.ledgerObjs().every(x=>!x.Done && !x.Comments));
  assert.match(docText(e),/Is the red mug lead free\? — answered by ChatGPT/);
  assert.doesNotMatch(docText(e),/testMany|testNo/);
  assert.equal(picks(e).links['doc:testAnswer'].item,'q');
});
test('a lost reply cannot duplicate a Ledger answer and deleting its line prevents a rewrite', () => {
  const e = active([personal('Job 44')]), doc = reply('test44','Job 44');
  e.owners=choices; e.ctx.nwdAiAnswers_ = () => [doc];
  const base = e.ctx.nwcSetCells_; let lost = false;
  e.ctx.nwcSetCells_ = (L,cells) => {
    const v = base(L,cells);
    if (!lost && /answered by/.test(JSON.stringify(cells))) { lost = true; throw new Error('Lost answer'); }
    return v;
  };
  e.go(); assert.ok(lost); e.go(); e.go();
  assert.equal(e.ledgerObjs()[0].Comments.split(doc.link).length,2);
  e.ledger()[1][e.ledger()[0].indexOf('Comments')] = 'Keep my wording';
  e.go(); e.go(); assert.equal(e.ledgerObjs()[0].Comments,'Keep my wording');
  assert.doesNotMatch(docText(e),/test44/);
  assert.equal(e.ownerCalls.length,0);
});

test('a shopping question keeps its link when it comes from Comments and does not expose the rest of the line', () => {
  const e = active([personal('Check a listing',{Comments:'Other thoughts.\nIs this real or a scam? https://shop.example.org/mug?sku=14&utm=ignore'})]);
  e.go();
  assert.equal(firstLine(docText(e),'Tomo'),'Is this real or a scam? https://shop.example.org/mug?sku=14');
  assert.doesNotMatch(docText(e),/Other thoughts|utm=/);
  assert.ok(e.ctx.nwoMustDo_('Tomo, pay for the mug'));
  assert.ok(!e.ctx.nwoMustDo_('Draft a checklist for buying the mug'));
});
test('a quiet question stays in Catch up. An AI answer or a manual edit never takes the decision for him', () => {
  const e = active([], [{id:'q',text:'Test which one?',kind:'question',personal:true,quiet:true}]);
  e.go();
  assert.equal(picks(e).items.q.owner,'Me');
  assert.doesNotMatch(docText(e),/Test which one/);
  e.ctx.ownerSet('q','Claude'); e.go();
  assert.equal(picks(e).items.q.owner,'Me');
  assert.doesNotMatch(docText(e),/Test which one/);
});

test('no owner call during a dry run or past the shared cap, and the next live run costs no model calls', () => {
  const e = active([personal('Compare public paint brands')]);
  e.props.CONSOLIDATE_DRY_RUN = 'true'; e.go();
  assert.equal(e.ownerCalls.length,0);
  e.props.CONSOLIDATE_DRY_RUN = 'false'; e.props.CONSOLIDATE_DAILY_MAX = '1';
  e.props.CONSOLIDATE_CALLS = JSON.stringify({day:'2026-11-29',hand:1,n:1}); e.go();
  assert.equal(e.ownerCalls.length,0);
  e.props.CONSOLIDATE_DAILY_MAX = '300';
  const before = JSON.parse(e.props.CONSOLIDATE_CALLS).hand;
  e.go(); assert.equal(e.ownerCalls.length,0);
  assert.equal(JSON.parse(e.props.CONSOLIDATE_CALLS).hand,before);
  e.go(); assert.equal(e.ownerCalls.length,0);
});

console.log(failed ? '\n' + failed + ' FAILED, ' + passed + ' passed' : '\nALL PASS (' + passed + ')');
process.exitCode = failed ? 1 : 0;
