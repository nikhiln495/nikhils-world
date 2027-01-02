// No live systems. Timings are injected into the same fake clock as the hourly run.
const assert=require('node:assert/strict'), fs=require('node:fs');
const {cEnv}=require('./consolidate-test');
const env=cEnv({rows:[]}).setup(), c=env.ctx;
const code=fs.readFileSync('tools/inbox/Loops.gs','utf8').split('// END shared loop protocol')[0];
assert.ok(fs.readFileSync('index.html','utf8').includes(code));
const time=Date.parse('2026-11-29T12:00:00+05:30');
const plan=(text,opts={},valid=false)=>c.nwopPlan_({kind:'question',text,...opts},'',valid);
for(const s of ['TEST see why the paint cracked','Maybe TEST orange','What about TEST red?','Not sure which TEST shade','TEST check if dry','Find a TEST phone number','Should I file a TEST form?','Send a TEST message','Book TEST travel'])
  assert.ok(plan(s).ai,s);
for(const s of ['Send a TEST message','Pay TEST deposit','File TEST form','Decide on TEST colour','Book TEST travel']) assert.ok(plan(s).me);
assert.equal(plan('TEST nervous',{kind:'worry'}).owner,'');
assert.equal(plan('TEST seller reviews').owner,'Tomo');
assert.equal(plan('TEST shop',{work:true}).owner,'UAF Gemini');
assert.equal(plan('Muse, compare TEST prices').owner,'Muse');
assert.equal(plan('ChatGPT, compare TEST sizes').owner,'Gemini');
assert.equal(plan('ChatGPT, compare TEST sizes',{},true).owner,'ChatGPT');
for(const s of ['The phrase need this asap','They need this by 4','Do not need this asap','"Need it asap"','Agent: Need this asap','how can we help you today?'])
  assert.equal(c.nwopUrgent(s,time),null);
assert.equal(c.nwopUrgent('I need TEST by 4',time).time,'2026-11-29 16:00 IST');
assert.equal(c.nwopUrgent('Compare TEST before my 5 pm',time).time,'2026-11-29 17:00 IST');
assert.ok(c.nwopUrgent('TEST need this asap',time));
c.NWC=c.nwcFresh_();c.nwcLoadLog_();
const today='Sunday, Nov 29, 2026';
const dump=c.nwopParagraphs_([today,'TEST notes','Agent: Where are you?','Find TEST asap','','TEST I need paint by 4','How can we help you today?','private: TEST need this asap'], 'fake',new c.Date());
const spoken={}; c.nwiProp_=(orig=>k=>k==='OPEN_LOOPS_THREAD_ID'?'thread':orig(k))(c.nwiProp_);
c.nwopVoiceFlag_(spoken,{text:'TEST need help asap'}); assert.equal(spoken.loop,true);
const partner={}; c.nwopVoiceFlag_(partner,{text:'',groups:[{speaker:'other',text:'TEST need help asap'}]}); assert.ok(!partner.loop);
assert.equal(dump.length,1); assert.equal(dump[0].text,'TEST I need paint by 4');
const thread='UPDATES START BELOW THIS LINE\nUPDATE 2026-11-29 10:00 IST · Gemini\n'+
  ['DONE','READY FOR ME','STUCK'].map((s,i)=>'LOOP: "TEST '+i+'" | https://example.org\nSTATUS: '+s+'\nRESULT: TEST answer\n\nMore detail\nLEFT FOR ME: TEST collect · 6 min\nNEXT AI: none\n').join('')+'END OF UPDATE';
const rows=c.nwopRead(thread,'Owner');
assert.equal(rows.length,3);
assert.equal(rows[1].result,'TEST answer\n\nMore detail');
assert.equal(c.nwopRead(thread.slice(0,-2),'Owner').length,0);
assert.throws(()=>c.nwopRead('not a thread','Owner'));
assert.equal(c.nwopStatus(c.nwopRead(thread.replace('LOOP: "TEST 1"','Owner: More detail please\nLOOP: "TEST 1"'),'Owner')[0]),'CONTINUE');
assert.equal(c.nwopMatch(rows,{id:'old',words:'  test   1'}),rows[1]);
assert.equal(c.nwopMatch(rows,{id:'old',words:'test'}),undefined);
assert.equal(c.nwopHome(rows),rows[1]);
assert.throws(()=>c.nwopItems('TEST notes'));
assert.ok(!c.nwopFile({name:c.NWOP_THREAD,ownedByMe:true,shared:true,id:'fake',mimeType:'application/vnd.google-apps.document'},c.NWOP_THREAD));
assert.ok(c.nwdPlace_({name:c.NWOP_THREAD}).own);
const state={items:{},overrides:{}}, jobs = Array.from({length:400},(_,i)=>({id:'q'+i,text:'TEST '+i,kind:'question',sig:'s'+i,personal:true}));
const fresh = Array.from({length:30},(_,i)=>({id:'new'+i,text:'TEST compare '+i,kind:'task',sig:'k'+i,at:time+i}));
const urgent = {id:'early',text:'TEST need details asap',kind:'question',at:c.Date.now(),sig:'early'};
const all=jobs.concat(fresh,[urgent,{id:'direct',text:'TEST next?',kind:'question',sig:'direct'}]);
const prior = [['h','For me'],...jobs.map(j=>['p',j.text])];
const ctx=c.NWC.loops={history:rows,thread:'thread',queue:'queue',rows:[],dump:[],missed:{},doc:{rev:'1',text:'Nothing urgent'}};
const writes=[];
c.nwcPost_=(url,body)=>{writes.push(body);return {writeControl:{requiredRevisionId:'2'}};};
c.nwoAssign_(state,all);
assert.ok(jobs[0].answered); assert.equal(jobs[2].pick.owner,'Muse');
c.nwopPublish_({rows:[]},state,all);
assert.equal(writes.length,1);
assert.equal(ctx.rows.length,12);
assert.equal(ctx.rows[0].words,urgent.text);
assert.equal(ctx.rows[1].words,'TEST next?');
assert.equal(ctx.rows[2].words,'TEST 2'); assert.equal(ctx.rows[3].words,'TEST compare 29');
assert.equal(c.nwopItems(ctx.doc.text).length,12);
assert.equal(writes[0].writeControl.requiredRevisionId,'1');
c.nwopPublish_({rows:[]},state,all); assert.equal(writes.length,1);
const publicBrief={asks:[{id:'q0',t:'TEST 0'}]};
c.nwopBrief_(publicBrief);
assert.equal(publicBrief.asks.length,0);
assert.doesNotMatch(JSON.stringify(publicBrief),/answer|TEST|example/);
ctx.history[0].at=0; ctx.missed.late=time;
c.nwopBrief_(publicBrief); assert.ok(publicBrief.loops.some(x=>x.status==='MISSED'));
const step={id:'s',text:'TEST 1',row:{row:2,Comments:'TEST keep'},kind:'task',at:time};
c.nwoAssign_(state,[step]);
const edits=[];
c.nwcWritable_=()=>true; c.nwcSetCells_=(_,changes)=>edits.push(...changes);
for(let i=0;i<2;i++) c.nwopPublish_({rows:[step.row]},state,[step]);
assert.equal(edits.length,1); assert.equal(edits[0].col,'Comments');
assert.match(edits[0].value,/TEST keep\nReady for me · TEST collect/); assert.doesNotMatch(edits[0].value,/answer/);
const page=c.nwoPage_(all,[]);
assert.ok(page.length<25);
const delta=parts=>c.nwsvChanges_([],parts.map(p=>[p[0]==='h'?'HEADING_1':'NORMAL_TEXT',p[1],'']),2);
const cost=(parts,extra)=>{
  const before=c.Date.now();
  const bytes=delta(parts).reduce((n,r)=>n+(r.insertText?.text.length||0),0);
  env.advance(500+Math.ceil(bytes*1.5)+extra);
  return (c.Date.now()-before)/1000;
};
// Synthetic changed list, no cached anchors. Ignore savings from the removed
// model pass. Add five 250ms reads, a 500ms dump scan and a 900ms queue write.
const before=cost(prior,0), after=cost(page,2650);
assert.ok(before>after);
console.log('PASS shared protocol, routing, privacy, deadlines, queue, receipts. Simulated seconds', {before,after});
// Exercise the early writer with live mode in the fake script, no real Docs.
const info = {thread:c.NWOP_THREAD,queue:c.NWOP_QUEUE};
env.props.OPEN_LOOPS_QUEUE_ID='queue';
const docText={thread,queue:'Nothing urgent'};
let version=0;
c.nwdGet_=url=>{
  const id=url.split('/')[1].split('?')[0];
  return {id,name:info[id],ownedByMe:true,shared:false,trashed:false,mimeType:'application/vnd.google-apps.document'};
};
c.nwcFetch_=url=>{
  const text=docText[url.split('/').pop()]+'\n';
  return {revisionId:'v'+version,body:{content:[{startIndex:1,endIndex:text.length+1,paragraph:{elements:[{textRun:{content:text}}]}}]}};
};
c.nwcPost_=(_url,body)=>{
  assert.equal(body.writeControl.requiredRevisionId,'v'+version);
  version++;
  docText.queue=body.requests.at(-1).insertText.text;
  return {writeControl:{requiredRevisionId:'v'+version}};
};
const sent=c.Date.now();
c.nwopDump_=()=>[{id:'q',at:sent,text:'TEST need proof asap',link:'https://example.org'}];
c.nwopVoice_=()=>[];
c.nwopStart_();
assert.match(docText.queue,/^URGENT \| .+ \|  \| TEST need proof asap \|/);
c.nwopStart_();assert.equal(version,1);
docText.thread=thread.replace('TEST 0','TEST need proof asap');
c.nwopStart_();assert.equal(docText.queue,'Nothing urgent');
docText.thread=thread;
const old=c.Date.now()-86400000;
c.nwopDump_=()=>[{id:'q',at:old,text:'TEST need proof asap',link:'https://example.org'}];
c.nwopStart_();
const report={};c.nwopBrief_(report);
assert.ok(report.loops.some(x=>x.status==='MISSED'));
env.advance(28*3600000);
c.nwopStart_();c.nwopBrief_(report);
assert.ok(report.loops.some(x=>x.status==='STALE'));
assert.equal(docText.queue,'Nothing urgent');
console.log('PASS early send, unchanged run, answer by words, expiry, stale warning');

const para=(startIndex,content)=>({startIndex,endIndex:startIndex+content.length,paragraph:{elements:[{textRun:{content}}]}});
const namedRanges={'nw-app:test':{namedRanges:[{ranges:[{startIndex:3,endIndex:7}]}]}};
const lines=c.nwopUnmarked_({namedRanges,body:{content:[para(1,'a\n'),para(3,'b\n'),para(5,'c\n'),para(7,'d\n')]}});
assert.deepEqual(Array.from(lines),['a','','','d']);

// The hourly run must have filled a previously empty queue even when the
// brief runs out of time before owners or the handoff can finish.
const early=cEnv({rows:Array.from({length:16},(_,i)=>({
  Parent_Task:'Compare TEST paper '+i,Step_Action:'Check TEST options',Step_Num:'1',
  Domain:i===0?'Work':'Personal',Bucket:'Inbox',Done:i===1?'TRUE':'FALSE'
}))}).setup(), h=early.ctx;
h.console={...h.console,log:()=>{}};
h.setupHandoff();
early.props.OPEN_LOOPS_THREAD_ID='thread';
early.props.OPEN_LOOPS_QUEUE_ID='queue';
const get=h.nwdGet_,fetch=h.nwcFetch_,post=h.nwcPost_,brief=h.nwcBrief_;
const local={thread:h.NWOP_MARK,queue:'Nothing urgent'}, published=[];
h.nwdGet_=s=>{
  const id=s.split('/')[1]?.split('?')[0];
  return info[id]?{id,name:info[id],ownedByMe:true,shared:false,mimeType:'application/vnd.google-apps.document'}:get(s);
};
h.nwcFetch_=(url,opts)=>{
  const id=url.slice(h.NWOP_API.length);
  if (!url.startsWith(h.NWOP_API) || !local[id]) return fetch(url,opts);
  return {revisionId:'r'+published.length,body:{content:[para(1,local[id]+'\n')]}};
};
h.nwcPost_=(url,b)=>{
  if(url!==h.NWOP_API+'queue:batchUpdate') return post(url,b);
  assert.equal(b.writeControl.requiredRevisionId,'r'+published.length);
  local.queue=b.requests.at(-1).insertText.text;
  published.push(local.queue);
  return {writeControl:{requiredRevisionId:'r'+published.length}};
};
h.nwopDump_=()=>[{id:'inbox',text:'TEST compare two inks?',at:h.Date.now(),link:'https://example.invalid'}];
h.nwopVoice_=()=>[];
let atBrief;
h.nwcBrief_=()=>{atBrief=local.queue;early.advance(360000);h.nwcHandoffRoom_('brief');};
early.go();
assert.ok(atBrief && atBrief.startsWith('Nothing urgent\n\nID: '));
assert.equal(published.length,1);
const earlyJobs=h.nwopItems(atBrief);
assert.equal(earlyJobs.length,12);
assert.equal(earlyJobs[0].words,'TEST compare two inks?');
assert.ok(earlyJobs.every(j=>!/^Compare TEST paper [01] —/.test(j.words)));
assert.equal(h.NWC.ownerPage,undefined);
h.nwcBrief_=brief;
early.go();
assert.equal(h.nwopItems(local.queue).length,12);
assert.ok(h.NWC.ownerPage);
console.log('PASS full queue before handoff timeout and normal owner refresh next hour');
