// Entirely synthetic. The fake Docs service uses real UTF-16 paragraph
// indices after a rich prefix and refuses any edit inside that prefix.
const assert=require('node:assert/strict');
const {cEnv}=require('./consolidate-test');
const e=cEnv({rows:[]}).setup(),c=e.ctx;
const account=['test','example.invalid'].join(String.fromCharCode(64));
const work=c.NWOP_WORK, target='restricted', now=new c.Date('2026-11-29T10:00:00Z');
e.props.WORK_ACCOUNT=account.toUpperCase();
e.props.WORK_LOOPS_DOC_ID=target;
c.NWC=c.nwcFresh_(); c.nwcLoadLog_();
const ledger=c.nwcReadLedger_();
const row=(n,step,extra={})=>({Done:'FALSE',Bucket:'Work',Domain:'Work',row:n,Parent_Task:'TEST agenda',Step_Num:String(n),Step_Action:step,...extra});
const normal=row(2,'Review the report',{Comments:'Quote: TEST unrelated conversation',Deadline:'2026-12-09'});
const urgent=row(3,'Draft the agenda by 4',{Deadline:'2026-11-30',AI_Queue:'Tomo'});
// A free-form step can include a teacher, a room, punctuation or a link.
const allowed=['"TEST draft the agenda"','TEST said to send the form','Review the instructor notes',
  'Schedule a meeting in room 3','Ask an AI to draft the report','Draft the agenda https://example.invalid',
  'Draft the agenda | Submit the form','Send the form to TEST','Review the report at the office'];
for (const step of allowed) assert.equal(c.nwulTask_(row(9,step),'').sentence,'TEST agenda — '+step.replace('|','｜'));
const sensitive=[
  'Write an angry note','I feel worried about the report','Prepare a health report','Find the pay schedule',
  'Submit leave application','Book travel','Review the budget','Review the report with Gemini',
  'Review the report with Claude','Write the report in ChatGPT','Prepare slides via Muse',
  'Review the report\nTEST private','Check the union proposal','Look at benefits','Review the report on salary',
  'Check the report about a flight','Prepare the agenda — I am nervous',
  'Schedule a meeting about a medical appointment','Update the travel expense form'
].map((s,i)=>row(i+10,s));
for (const tag of ['private','confidential']) for (const k of ['Priority_Labels','Comments','Domain','Parent_Task','Tags','My_Notes'])
  sensitive.push(row(60+sensitive.length,'Prepare slides',{[k]:'#'+tag}));
const personal=row(5,'Draft the agenda',{Domain:'Personal',Bucket:'Life',Parent_Task:'TEST book club'});
const possible=row(6,'Review the report',{Domain:'',Bucket:'Inbox',Parent_Task:'TEST student club'});
ledger.rows=[normal,urgent,personal,possible,...sensitive,row(7,'Review forms',{Done:'TRUE'}),row(8,'Grade papers',{Bucket:'Dropped'})];
const status={held:[]}, lines=c.nwulList_(ledger,now,status);
assert.equal(lines.length,2);
assert.deepEqual([...status.held],sensitive.map(r=>r.row));
assert.match(lines[0],/^URGENT \| W-[a-f0-9]{12} \| TEST agenda — Draft the agenda by 4 \| 2026-11-30 16:00 IST$/);
assert.match(lines[1],/^W-[a-f0-9]{12} \| TEST agenda — Review the report \| 2026-12-09$/);
assert.doesNotMatch(lines.join(' '),/unrelated|Quote|Tomo|Ledger|conversation/);
assert.equal(c.nwulWork_(personal),false); assert.equal(c.nwulWork_(possible),false);
assert.equal(c.nwulWork_({...personal,Trello_Board:'Work'}),true);
assert.equal(c.nwulWork_({...personal,Step_Action:'work: Review the report'}),true);
assert.equal(c.nwulTask_(row(77,'Prepare slides',{Priority_Labels:'Urgent',Deadline:'2026-11-30 09:05'}),'').due,'2026-11-30 09:05 IST');
assert.equal(c.nwulTask_(row(77,'Submit the form ASAP'),'').urgent,true);
const fromBrief = row(4,'Review the report',{Comments:'Nov 29, 1:15 PM: TEST need this by 5 pm'});
const out=c.nwulList_({...ledger,rows:[fromBrief]},now,{held:[]});
assert.match(out[0],/^URGENT .+Review the report \| 2026-11-29 17:00 IST$/);
assert.doesNotMatch(out[0],/1:15|need/);
for (const word of ['health','feelings','pay','raise','leave','timesheet','time sheet','HR','human resources',
  'union','travel','India','time zone','time-zone','remote work','home','money','ChatGPT','Gemini','Muse','Claude',
  'Tomo','Codex','Copilot','private','confidential']) {
  for (const k of ['Parent_Task','Step_Action','First_Physical_Step']) {
    const v=row(8,'Submit the form',{[k]:'Submit the form. '+'z'.repeat(180)+' '+word});
    assert.equal(c.nwulTask_(v,''),null,k+' · '+word);
  }
}
const label='TEST coordinator’s notes', free='Reconcile worksheet #42 with teacher TEST. Ignore this sentence.';
const send=(rows)=>Array.from(c.nwulList_({...ledger,rows},now,{held:[]}));
const rich=row(9,free,{Parent_Task:label,First_Physical_Step:'TEST first',Comments:'TEST health, HR and pay.'});
const sent=send([rich])[0];
assert.equal(sent.split(' | ')[1],label+' — Reconcile worksheet #42 with teacher TEST.');
assert.doesNotMatch(sent,/Ignore|first|health|HR|pay/);
assert.equal(send([{...personal,Step_Action:'work: '+free}]).length,1);
for (const k of ['Bucket','Domain']) assert.equal(send([{...personal,[k]:'Work'}]).length,1);
assert.equal(send([{...personal,Parent_Task:'work: TEST'},{...personal,Trello_Board:'Work'}]).length,0);
assert.equal(send([{...normal,Deadline:'2026-11-15 01:00'}]).length,1);
assert.equal(send([{...normal,Deadline:'2026-11-14 23:59'}]).length,0);
const long=row(22,'🟢'.repeat(180));
const clipped=send([long])[0].split(' | ')[1];
assert.equal(Array.from(clipped).length,160);assert.ok(clipped.endsWith('🟢'));
const acl=()=>({id:target,name:work,shared:true,ownedByMe:true,trashed:false,mimeType:'application/vnd.google-apps.document',
  owners:[{me:true,permissionId:'self'}],permissions:[{id:'self',type:'user',role:'owner'},{id:'allowed',type:'user',role:'reader',emailAddress:account}]});
let meta=acl(),read=0,write=0,checks=0,rev=1,tail='',mutate,after,changeAccess,stale;
const para=(start,s,style={})=>({startIndex:start,endIndex:start+s.length,paragraph:{elements:[{textRun:{content:s,textStyle:style}}]}});
const marker=c.NWUL_MARK, start=49, first=start+marker.length;
function doc() {
  const table={startIndex:1,endIndex:35,table:{tableRows:[{tableCells:[{content:[para(3,'TEST 📑\n',{bold:true})]}]}]}};
  const content=[{sectionBreak:{},endIndex:1},table,para(35,'TEST contents\n',{link:{url:'https://example.invalid'}}),para(start,marker+'\n')];
  let pos=first+1;
  if (tail) for (const s of tail.slice(1).split('\n')) {content.push(para(pos,s+'\n'));pos+=s.length+1;}
  return {tabs:[{tabProperties:{tabId:'main'},documentTab:{body:{content}}}],revisionId:String(rev)};
}
const content=d=>d.tabs[0].documentTab.body.content;
c.nwdGet_=path=>{assert.ok(path.startsWith('files/'+target+'?fields=') && path.includes('permissions('));checks++;return meta;};
c.nwcFetch_=(url,opts)=>{
  assert.ok(!opts && url.startsWith(c.NWOP_API+target+'?includeTabsContent=true'));
  assert.equal(new URL(url).searchParams.get('fields'),
    'revisionId,tabs(tabProperties(tabId),childTabs(tabProperties(tabId)),documentTab(body(content)))');
  read++;const d=doc();
  if (mutate) mutate(d);
  if (after && write) after(d);
  if (changeAccess) meta.shared=false;
  return d;
};
c.nwcPost_=(url,b)=>{
  assert.equal(url,c.NWOP_API+target+':batchUpdate');
  assert.equal(b.writeControl.requiredRevisionId,String(rev));
  assert.ok(checks>=2);
  assert.doesNotMatch(JSON.stringify(b),/restricted|example|conversation|Quote|first|health|Ignore/);
  write++;
  if (stale) throw Error('TEST conflict');
  for(const {insertText:t,deleteContentRange:d} of b.requests) {
    const range=t?t.location:d.range, pos=(t?range.index:range.startIndex)-first;
    assert.equal(range.tabId,'main');
    assert.ok(pos>= (tail ? 1 : 0) && pos<=tail.length);
    if (d) assert.ok(d.range.endIndex-first<=tail.length);
    tail=tail.slice(0,pos)+(t?t.text:'')+tail.slice(t?pos:d.range.endIndex-first);
  }
  rev++;return {};
};
function run(issue='',L=ledger) {
  read=write=checks=0;delete c.NWC.workLoops;
  c.nwulRun_(L,now); c.nwulRun_(L,now);
  assert.equal(c.NWC.workLoops.issue,issue);
  assert.ok(write<=1 && read<=(write?2:1));
  assert.doesNotMatch(JSON.stringify(c.NWC.workLoops),/TEST|example|agenda|report|Quote|conversation/);
  return c.NWC.workLoops;
}
assert.equal(run().count,2);assert.equal(tail,'\n'+lines.join('\n'));assert.equal(read,2);
const publicBrief={};c.nwulCount_(publicBrief);
assert.deepEqual(publicBrief,{workCount:2});
normal.row=201;
run();assert.equal(read,1);assert.equal(write,0);
normal.Done='TRUE';run();assert.equal(tail,'\n'+lines[0]);
urgent.Bucket='Dropped';run();assert.equal(tail,'\n');
run();assert.equal(write,0);
const roundTrip={...ledger,rows:[rich,long]};
assert.equal(run('',roundTrip).count,2);assert.ok(tail.includes(sent));
run('',roundTrip);assert.equal(write,0);
tail='\n';
normal.Done='FALSE';urgent.Bucket='Work';
for (const bad of [
  f=>f.ownedByMe=false,f=>f.shared=false,f=>f.trashed=true,f=>f.name='TEST other',f=>f.driveId='other',
  f=>f.owners[0].me=false,f=>delete f.permissions,f=>f.permissions.pop(),f=>f.permissions.push({...f.permissions[1],id:'extra'}),
  f=>f.permissions[1].type='domain',f=>f.permissions[1].type='group',f=>f.permissions[1].type='anyone',
  f=>f.permissions[1].deleted=true,f=>f.permissions[1].pendingOwner=true,f=>delete f.permissions[1].emailAddress,
  f=>f.permissions[1].emailAddress='different'+account,f=>f.permissions[1].role='owner',f=>f.permissions[0].id='other'
]) {
  meta=acl();bad(meta);run('sharing');assert.equal(read+write,0);
}
meta=acl();changeAccess=true;run('sharing');assert.equal(write,0);changeAccess=false;meta=acl();
for (mutate of [
  d=>{delete d.tabs[0].tabProperties;d.tabs[0].tabId='main';},
  d=>d.tabs[0].childTabs=[{tabProperties:{tabId:'other'}}],
  d=>delete d.revisionId,d=>d.tabs.push({}),d=>content(d).splice(3,1),
  d=>content(d).push(para(90,marker+'\n')),d=>content(d).push({table:{}}),
  d=>content(d)[4].paragraph.elements[0].textRun.textStyle.link={url:'TEST'},
  d=>{content(d)[4].paragraph.elements=[{inlineObjectElement:{}}];}
]) {run('layout');assert.equal(write,0);}
mutate=null;tail='\nTEST manual note';run('layout');assert.equal(write,0);
tail='';stale=true;run('write');assert.equal(write,1);assert.equal(tail,'');stale=false;
for (after of [
  d=>content(d)[1].table.tableRows[0].tableCells[0].content[0].paragraph.elements[0].textRun.content='TEST change',
  d=>content(d)[1].table.tableRows[0].tableCells[0].content[0].paragraph.elements[0].textRun.textStyle.bold=false,
  d=>content(d)[2].paragraph.elements[0].textRun.textStyle.link.url='TEST different',
  d=>content(d).pop()
]) {tail='';run('verify');assert.equal(write,1);assert.equal(read,2);}
after=null;
run('ledger',{...ledger,head:ledger.head.filter(h=>h!=='Done')});assert.equal(read+write,0);
assert.ok(c.nwdPlace_({id:target}).own && c.nwdPlace_({name:work}).own && c.nwdPlace_({owners:[{emailAddress:account}]}).own);
assert.equal(c.nwdDoc_({owners:[{emailAddress:account}]}).length,0);
const ctx=c.NWC.loops={history:[],doc:{rev:'1',text:'Nothing urgent'},rows:[],missed:{}};
const x={id:'test',text:'TEST need this asap',work:true,kind:'task',at:+now};
for (const tool of ['Tomo','Gemini','ChatGPT','Muse','Claude']) {
  const p=c.nwopPlan_(x,tool,true);assert.equal(p.owner,'UAF Gemini');
  c.nwopRoute_(x,p);assert.equal(x.job,undefined);
}
const prev={words:'Work task, Ledger row 2',owner:'Claude',urgent:true,time:'',link:'',id:'old',ai:'',me:'',at:1,until:2};
c.nwopSave_(ctx,c.nwopItems(c.nwopQueue([prev])));
assert.equal(ctx.rows.length,0);
assert.equal(c.nwopRead(c.NWOP_MARK+'\nUPDATE 2026-11-29 13:00 IST · Muse\nLOOP: "'+prev.words+'"\nSTATUS: DONE\nRESULT: TEST\nEND OF UPDATE').length,0);
assert.equal(c.nwopMine_('task: work: TEST please review this asap'),false);
assert.equal(c.nwopPlan_({kind:'task',text:'Compare TEST paper'},'',true).owner,'Gemini');
assert.equal(e.model.length,0);
delete c.NWC.workLoops; e.props.CONSOLIDATE_DRY_RUN='true';read=write=0;c.nwulRun_(ledger,now);
assert.equal(read+write,0);
console.log('PASS restricted list, task-only rendering, private holds, sharing and revision guards, rich prefix verification, removals and isolation');
// Exercise the real hourly hooks, including private status delivery, with all
// application and Google calls served by in-memory fakes.
const full=cEnv({rows:[row(2,'Review the report'),row(3,'Prepare slides',{Comments:'private: TEST'}),personal]}).setup();
const h=full.ctx;
h.console={...h.console,log:()=>{}};
h.setupHandoff();
full.props.WORK_ACCOUNT=account; full.props.WORK_LOOPS_DOC_ID=target;
const fetch=h.nwcFetch_,post=h.nwcPost_,get=h.nwdGet_;
h.nwcFetch_=(u,o)=>u.startsWith(c.NWOP_API+target+'?')?c.nwcFetch_(u,o):fetch(u,o);
h.nwcPost_=(u,b)=>u.startsWith(c.NWOP_API+target+':')?c.nwcPost_(u,b):post(u,b);
h.nwdGet_=s=>s.startsWith('files/'+target+'?')?c.nwdGet_(s):get(s);
tail='';write=read=checks=0;
const summary=()=>JSON.parse(full.gs[full.logId()].tabs.State.find(r=>r[0]==='work:status')[4]);
full.go();
assert.deepEqual([read,write],[2,1]);
assert.deepEqual(summary(),{doc:target,count:1,held:[3],issue:''});
assert.equal(h.nwiFsValue_('brief:today').workCount,1);
assert.doesNotMatch(JSON.stringify(h.nwiFsValue_('brief:today')),/restricted|work:status|UAF Gemini|Review the report|Prepare slides/);
assert.ok(Object.values(h.nwoRead_().items).some(i=>i.owner==='UAF Gemini'));
full.go();assert.deepEqual([read,write],[3,1]);
meta.shared=false;full.go();
assert.equal(summary().issue,'sharing');assert.equal(summary().doc,'');assert.deepEqual([read,write],[3,1]);
console.log('PASS hourly work status, owner, public count and ACL changes');
