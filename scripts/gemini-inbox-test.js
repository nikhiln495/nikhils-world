// Invented Docs only. All Google services, mail, the clock and Sheets are fakes.
const assert = require('node:assert/strict');
const { cEnv, LROWS } = require('./consolidate-test');
const start = 'UPDATES START BELOW THIS LINE', header = 'UPDATE 2026-11-29 14:00 IST', end = 'END OF UPDATE';
const task = 'ADD | no row | Paint the gate | because: weather | notebook | sure';
const lines = [
  header, task, end, start,
  header, '1. NOTE | no row | unfinished | source | sure',
  header, '1. ' + task, '2. CHANGE | Ledger row 2 | Step: Buy a bolt | because: broken | notebook | likely',
  '3. CLOSE | Ledger row 3 | Fixed it | because: checked | notebook | sure',
  '4. CHANGE | Ledger row 4 | First step: Check hinges | because: stuck | notebook | likely',
  '5. CLOSE | Ledger row 5 | Sanded | because: smooth | notebook | sure',
  '6. ADD | calendar | Add Workshop event on Mon Nov 30, 3:00 AM–4:00 AM IST. | because: seats | flyer | sure',
  '7. NOTE | no row | Review supplies | because: low | notebook | sure', end,
  header, task, end
];
const rows = [1,2,3,4].map(i => ({Done:false, Parent_Task:'Repair ' + i, Step_Num:'Step 1', Step_Action:'Inspect ' + i, Bucket:LROWS[0].Bucket}));
const env = cEnv({rows}).setup(), c = env.ctx;
c.setupHandoff();
env.bucketList = [LROWS[0].Bucket,'0. INBOX','9. DROPPED','7. DONE LOG'];
const docs = [lines, [start,header,'ADD | no row | Paint the gate! | different mail | likely',
  'NOTE | no row | Order brushes | mail receipt | likely',end],
  [start,header,'NAME: Sky break','WHEN: After lunch','FIRST STEP: Stand up','STEPS: Look out; Look up','FROM: sky.png',end]]
  .map((body,i) => env.newDoc(c.NWS_TITLES[i],body));
const open = c.DocumentApp.openById;
let reads = 0;
c.DocumentApp.openById = id => { if (docs.some(d => d.id === id)) reads++; return open(id); };
const state = () => env.gs[env.logId()].tabs.State;
const items = () => JSON.parse(state().find(r => r[0] === 'gemini:review')[4]).items;
const pick = f => items().find(f);
const row = n => pick(x => x.row === n);
const send = (x,id,answer='yes',fields={}) => {
  const at = '2026-11-29T22:25:00Z';
  state().push(['review:tap:' + id + ':1', x.id, at, answer, JSON.stringify({id,at,item:x.id,answer,...fields})]);
};
const run = () => { env.advance(60000); env.go(); };
run();
assert.equal(reads,3);
assert.equal(items().length,9);
assert.ok(!items().some(x => x.text === 'unfinished'));
assert.deepEqual(pick(x => x.name).steps,['Look out','Look up']);
assert.equal(pick(x => x.calendar).event?.time,'03:00');
assert.ok(row(2).expected);
assert.equal(env.ledgerObjs().length,4);
assert.equal(env.gemCalls.length + env.sameCalls.length,0);
const brief = env.fsVal('brief_today');
assert.deepEqual(Object.keys(brief.review).sort(),['row','version']);
assert.ok(!JSON.stringify(brief).includes('Paint the gate'));
run();
assert.equal(reads,3,'unchanged Docs are never reopened');
console.log('✓ only complete updates, five and six fields, repeated action, practices, no model, no public text');
const add = pick(x => x.text === 'Paint the gate');
send(add,'first','yes',{edit:{row:0,text:'Stain the fence',day:'2026-12-05'}});
send(row(2),'second','yes',{edit:{row:2,col:'Step_Action',text:'Buy two bolts'}});
send(row(3),'third');
send(row(4),'fourth');
send(row(5),'fifth');
env.ledger()[2][env.ledger()[0].indexOf('Comments')] = 'New information';
env.ledger()[3][env.ledger()[0].indexOf('Step_Action')] = 'Different plan';
run();
const ledger = () => env.ledgerObjs();
assert.equal(ledger()[0].Step_Action,'Buy two bolts',row(2).tap?.result + JSON.stringify(c.NWC.notes));
assert.ok(!ledger()[1].Done && /changed/.test(row(3).tap.result));
assert.ok(!ledger()[2].First_Physical_Step && /changed/.test(row(4).tap.result));
assert.ok(ledger()[3].Done,row(5).tap?.result);
assert.equal(ledger().at(-1).Parent_Task,'Stain the fence');
assert.equal(ledger().at(-1).Deadline,'2026-12-05');
assert.equal(env.gemCalls.length + env.sameCalls.length,0);
console.log('✓ edited approval and date, changed rows rejected for CHANGE and CLOSE');
send(row(2),'takeback','undo',{value:'second'});
send(row(5),'reopen','undo',{value:'fifth'});
send(add,'takebackadd','undo',{value:'first'});
const note = pick(x => x.text === 'Order brushes');
send(note,'decline','no');
run();
assert.equal(ledger()[0].Step_Action,rows[0].Step_Action);
assert.ok(!ledger()[3].Done);
assert.equal(pick(x => x.id === add.id).tap.undo,'undone');
env.drive.files[docs[0].id].updated = new Date();
open(docs[0].id).getBody().setText([start,header,task,end].join('\n'));
c.nwiSet_('NWS_DIRTY','1');
run();
assert.equal(items().length,9);
assert.equal(reads,4);
assert.equal(pick(x => x.id === note.id).tap.answer,'no');
console.log('✓ Undo and changed Doc replay keep the original identities and receipts');

const backlog = cEnv().setup();
const setting = answer => backlog.fsPut('brief_answers',{entries:[{id:'inbox:history',item:'inbox:history',answer}]});
setting('skip');
backlog.setBd([{h:'Sunday, Nov 29, 2026'},'TEST green fence today',{h:'Saturday, Nov 28, 2026'},'TEST purple fence yesterday']);
const now = Date.parse('2026-11-29T22:30:00Z');
backlog.addMail({id:'fresh',body:'TEST the kettle is ready',internalDate:now-3600000});
backlog.addMail({id:'old',body:'TEST winter gloves are ready',internalDate:now-5*86400000});
const seen = () => backlog.gemCalls.map(c => c.body.contents[0].parts.map(p => p.text).join('\n').split('<<<CONTENT')[1]).join('\n');
backlog.go();
assert.match(seen(),/green fence/);
assert.match(seen(),/kettle/);
assert.doesNotMatch(seen(),/purple fence|winter gloves/);
backlog.gemCalls.length=0;
setting('read');
backlog.go();
assert.match(seen(),/purple fence/);
assert.match(seen(),/winter gloves/);
assert.doesNotMatch(seen(),/green fence|kettle/);
console.log('✓ older days and mail wait without consuming their cursors, current work files once');

const cal = new Map(), baseRoute = env.route;
env.props.CONSOLIDATE_CALENDAR = 'true';
env.route = req => {
  const url = new URL(req.url);
  if (!url.pathname.startsWith('/calendar/v3/')) return baseRoute(req);
  const id = url.pathname.split('/').pop();
  if (req.method === 'post') {
    assert.equal(url.searchParams.get('sendUpdates'),'none');
    assert.equal(req.body.visibility,'private');
    assert.ok(!req.body.attendees);
    const result = {...req.body,etag:'one',htmlLink:'https://calendar.google.com/calendar/event?eid=example'};
    cal.set(req.body.id,result);
    return {code:200,body:result};
  }
  if (req.method === 'delete') { cal.delete(id); return {code:204,body:{}}; }
  if (id === 'events') return {code:200,body:{items:[...cal.values()]}};
  return {code:cal.has(id)?200:404,body:cal.get(id)||{}};
};
const calendar = () => pick(x => x.calendar);
send(calendar(),'event','yes',{edit:{text:'Workshop practice',day:'2026-12-01',time:'15:20',minutes:45}});
run();
assert.equal(cal.size,1,JSON.stringify([calendar().tap,c.NWC.notes]));
assert.match([...cal.values()][0].summary,/Workshop practice/);
assert.ok(calendar().tap.link);
send(calendar(),'cancel','undo',{value:'event'});
run();
assert.equal(cal.size,0);
console.log('✓ edited calendar event and guarded Undo');

const stepDoc = open(docs[0].id);
stepDoc.getBody().setText([start,header,'ADD | no row | Test the hinge | because: repair | checklist | sure',end].join('\n'));
env.drive.files[docs[0].id].updated = new Date(Date.now()+1000);
c.nwiSet_('NWS_DIRTY','1');
run();
const step = () => pick(x => x.text === 'Test the hinge');
const target = c.nwcReadLedger_().rows[0];
const count = ledger().length;
send(step(),'step','yes',{edit:{row:target.row,target,text:'Test both hinges',day:'2026-12-06'}});
run();
assert.equal(ledger().length,count+1,JSON.stringify([step().tap,c.NWC.notes]));
assert.equal(ledger().at(-1).Parent_Task,target.Parent_Task);
assert.equal(ledger().at(-1).Step_Action,'Test both hinges');
assert.equal(ledger().at(-1).Deadline,'2026-12-06');
console.log('✓ an edited ADD can go to a chosen task');

const marked = cEnv().setup();
marked.setBd([{h:'Sunday, Nov 29, 2026'},'TEST private marker']);
const body = marked.ctx.DocumentApp.openById(marked.bd.id);
body._d.named.push({name:'nw-app:review_example',r:body._d.children[1]});
marked.go();
assert.doesNotMatch(JSON.stringify(marked.gemCalls),/private marker/);
console.log('✓ a response in Brain Dump is never extracted again');

const shared = cEnv().setup();
shared.newDoc(c.NWS_TITLES[0],lines);
shared.drive.files[shared.logId()].shared = true;
shared.go();
assert.ok(!shared.props.NWS_VERSION && !shared.gs[shared.logId()].tabs.State.some(r => r[0] === 'gemini:review'));
console.log('✓ shared private log refuses the import');

// A later write in a column outside the proposed change must also stop the
// final write, even after the initial fingerprint comparison succeeded.
const race = cEnv({rows}).setup(), rc = race.ctx;
race.newDoc(rc.NWS_TITLES[0],[start,header,'CHANGE | Ledger row 2 | Step: Replace hinge | because: rust | list | sure',end]);
race.go();
const tab = race.gs[race.logId()].tabs.State;
const current = () => JSON.parse(tab.find(r => r[0] === 'gemini:review')[4]).items[0];
const at = '2026-11-29T22:25:00Z';
tab.push(['review:tap:later:1',current().id,at,'yes',JSON.stringify({item:current().id,id:'later',at,answer:'yes'})]);
race.props.CONSOLIDATE_DRY_RUN = 'true';
race.go();
assert.ok(!race.props.NWS_TAP_ROW && !current().tap,'a dry run cannot consume or apply a private decision');
race.props.CONSOLIDATE_DRY_RUN = 'false';
const beforeWrite = rc.nwcRowsMoved_;
rc.nwcRowsMoved_ = (L,cells) => {
  if (rc.NWC.suggestionGuard) race.ledger()[1][race.ledger()[0].indexOf('My_Notes')] = 'Changed while open';
  return beforeWrite(L,cells);
};
race.go();
assert.equal(race.ledgerObjs()[0].Step_Action,rows[0].Step_Action);
assert.match(current().tap.result,/row changed/);
console.log('✓ a change between the read and final write blocks approval');
