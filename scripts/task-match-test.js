// Exercise both real writers against invented spreadsheets. No external services.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const G = require('./google-fake'), { cEnv } = require('./consolidate-test');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const html = read('index.html'), gs = read('tools/inbox/Consolidate.gs');
const part = (s,a,b) => { const i=s.indexOf(a), j=s.indexOf(b,i); assert(i>=0 && j>i); return s.slice(i,j); };
const rule = s => part(s,'// BEGIN shared Ledger matching','// END shared Ledger matching');
assert.equal(rule(html),rule(gs));
const task = (name, more={}) => ({ Parent_Task:name,Step_Action:name,Domain:'Home',Bucket:'Inbox',Step_Num:1,Comments:'Earlier note',...more });
const old = 'Find a flight to Opalport', next = 'Reserve the Opalport flight', trip = 'Plan a trip to Opalport';
function setup(rows) {
  const fake = G.makeGoogle({sheet:{Ledger:[G.LEDGER_HEAD,...rows.map(G.ledgerRow)],Rules:G.RULES_ROWS}});
  const state = {link:G.SHEET_ID, online:true};
  const ctx = vm.createContext({
    window:{nwGoogle:{token:()=> 'TEST'}}, NW_DEV:{link:'link',cache:'cache',pending:'pending'},
    nwDev:{get:(k,d)=>structuredClone(state[k] ?? d),set:(k,v)=>{state[k]=structuredClone(v); return true;}},
    nwGoogleOnline:()=>state.online, nwGErr:e=>e.message,
    nwGFetch:async (url,options={})=>{
      assert(state.online);
      let result;
      await fake.handler({request:()=>({method:()=>options.method || 'GET',postDataJSON:()=>JSON.parse(options.body || 'null'),headers:()=>({authorization:'Bearer TEST'})}),
        fulfill:async ({status,body})=>{assert.equal(status,200); result=JSON.parse(body);}},url);
      return result;
    }
  });
  vm.runInContext([part(html,'const nwSheetId =','// ── Ledger strip'),part(html,'async function nwLedgerSend(','// ── Part 2 (v4-A)'),
    part(html,'// Ledger additions.','// BUILD v4-A · PART 4')].join('\n'),ctx);
  const add = async (title,more={}) => {
    const op={kind:'task',parent:title,rows:[task(title,{Comments:'New note',...more})]};
    const result=await ctx.nwLedgerSend(op); assert(result.ok,result.error);
    return {result,undo:ctx.nwLedgerAddUndo(result),actions:ctx.nwLedgerMatchActions(op,result)};
  };
  return {state,ctx,add,get:()=>ctx.nwParseLedger(fake.sheets.Ledger).rows};
}
function inbox(rows) {
  const env=cEnv({rows}).setup(), c=env.ctx;
  vm.runInContext('NWC=nwcFresh_(); nwcLoadLog_();',c);
  const add=title=>c.nwcTask_({from_label:'memo',text:title,own:true,when:new Date('2026-11-29T20:00:00Z')},
    c.nwcNormItem_({kind:'task',quote:title,title,steps:[],confidence:1,match_tasks:[]}),true);
  return {c,add,get:()=>env.ledgerObjs(),env};
}
(async()=>{
  for (const build of [setup,inbox]) {
    const rows=[task(old,{Deadline:'2026-12-10'})], x=build(rows);
    const hit=await x.add(next);
    assert.equal(x.get().length,1);
    const row=x.get()[0]; assert.equal(row.Step_Action,next); assert.match(row.Comments,/Earlier note/);
    assert.match(row.Comments,/Find a flight/); assert.equal(row.Deadline,'2026-12-10');
    if (x.c) {
      assert.match(row.Comments,/\(consolidator\)/);
      const [n]=x.c.nwcTaskNotices_(); assert.equal(n.kind,'same');
      assert.equal(x.c.nwcTaskAnswer_(n.id,'undo'),'undone');
    } else {
      assert.equal(hit.actions.taskActions[0].label,'Make it separate');
      await hit.undo();
    }
    assert.equal(x.get()[0].Step_Action,old); assert.equal(x.get()[0].Comments,'Earlier note');
    for (const [a,b] of [['Book Cora a ticket to Greenbay','Book Lio a ticket to Greenbay'],
      ['Book a flight to Opalport in June','Book a flight to Opalport in March'],
      ['Apply for Opalport visa','Book Opalport flight'],['Trip to Opalport in May','Trip to Opalport in June']]) {
      const d=build([task(a)]); await d.add(b); assert.equal(d.get().length,2,b);
    }
    const w=build([task(next,{Domain:'Work'})]); await w.add(next);
    assert.equal(w.get().filter(r=>r.Domain!=='Work').length,1);
    const y=build([task(trip)]); await y.add(next);
    assert.equal(y.get()[1].Parent_Task,trip);
    assert.equal(y.get()[1].Bucket,'Inbox'); assert.equal(y.get()[1].Domain,'Home'); assert.equal(Number(y.get()[1].Step_Num),2);
    const z=build([task(old),task('Book a hotel in Opalport')]), api=z.c || z.ctx;
    const tag=api.nwTaskTag_(z.get()[0]), grouped=await z.add(trip);
    assert.equal(z.get().length,2); assert(z.get().every(r=>r.Parent_Task===trip));
    assert(api.nwTaskAliases_(z.get()[0]).includes(tag));
    if (z.c) {
      assert.equal(z.c.nwcTaskTagHits_(z.c.nwcLedgerNow_(),tag).length,1);
      assert.equal(z.c.nwcTaskAnswer_(z.c.nwcTaskNotices_()[0].id,'undo'),'undone');
    } else await grouped.undo();
    assert.equal(z.get()[0].Parent_Task,old);
  }
  const off=setup([task(old)]); await off.ctx.nwLedgerLoad(); off.state.online=false;
  const queued=await off.add(next); assert.equal(queued.result.match.kind,'same');
  assert.match(queued.actions.taskMessage,/Waiting/); await queued.undo(); assert.equal(off.state.pending.length,0);
  const recent=setup([task(old,{Done:true,Completed_At:new Date(Date.now()-86400000).toISOString()})]);
  const repeat=await recent.add(next); assert.match(repeat.actions.taskMessage,/again/); assert.equal(recent.get().length,2);
  const maybe=setup([task('Draft Opalport map'),task('Draft Opalport guide')]);
  const prompt=await maybe.add('Draft Opalport'); assert.equal(prompt.result.match.kind,'ask');
  assert.equal(prompt.actions.taskActions.length,2); assert.equal(maybe.get().length,3);
  const review=inbox([task('Deliver an atlas')]); review.c.nwcTaskReview_();
  review.env.makeLedger([task('Deliver an atlas'),task('Send the map book')]);
  review.c.NWC.ledger=null; review.env.same=()=>[{item:1,sure:0.7,ids:['T1']}];
  review.c.nwcTaskReview_(); review.c.nwcTaskReview_();
  assert.equal(review.env.sameCalls.length,1);
  assert.equal(review.c.nwcTaskNotices_()[0].kind,'ask');
  console.log('Both Ledger writers, entity conflicts, regrouping, guarded Undo, offline, repeat and hourly review passed.');
})().catch(e=>{console.error(e); process.exitCode=1;});
