// Daily message files. All Drive, Sheets, app storage and model calls are fakes.
const assert = require('node:assert/strict');
const D = require('./dec24-drive-test');
const hour = 3600000, mime = 'application/octet-stream', day = '2026-12-29';
const base = 'TEST Finch', secret = 'TEST cobalt';
function world(options = {}) {
  const env = D.world({props:{CONSOLIDATE_CLOSE:'false', ...options}});
  env.advance(30*24*hour);
  const G = env.gd;
  env.ctx.NWI_VOICE_FOLDER = base + ' Voice Inbox';
  G.folder('top',base + ' and Claude');
  G.folder('both','WhatsApp and iMessage Archive','top');
  G.folder('wa','WhatsApp','both');
  G.folder('im','iMessage','both');
  // Model the unique path lookup, including duplicate and foreign folders.
  const calls = [];
  G.busy = c => {
    const q = new URL(c.url).searchParams.get('q') || '';
    if (!q.includes("'me' in owners and name =")) return;
    calls.push(q);
    const m = /^'(\w+)' in parents and trashed = false and mimeType = 'application\/vnd.google-apps.folder' and 'me' in owners and name = '(.*)'$/.exec(q);
    assert.ok(m,q);
    const files = Object.values(G.files).filter(x => x.mime === D.F.FOLDER && !x.trashed && !x.owner &&
      x.parents[0] === (m[1] === 'root' ? 'ROOT' : m[1]) && x.name === m[2].replace(/\\'/g,"'"))
      .map(x => ({id:x.id, name:x.name, ownedByMe:true, mimeType:x.mime}));
    return {code:200,body:{files}};
  };
  env.pathCalls = calls;
  env.runCode = text => D.inCtx(env,text);
  return env;
}
const msg = (id,text,x={}) => ({message_id:'invented-'+id,thread_key:'pond',thread_name:'Reed Club',
  source:'whatsapp',sender:'You',is_from_me:true,text,timestamp_utc:day+'T19:30:00Z',
  timestamp_ist:'2026-12-30T01:00:00+05:30',timezone:'Asia/Kolkata',...x});
function put(env,id,lines,opts={}) {
  const apple = id.startsWith('apple'), service = apple ? 'imessage' : 'whatsapp';
  const text = lines.map(m => typeof m === 'string' ? m : JSON.stringify({...m,source:apple ? 'iMessage' : m.source})).join('\n');
  env.gd.put({id,mime,name:service+'-'+day+'.jsonl',parent:apple ? 'im' : 'wa',text,...opts});
}
const read = (env,id) => env.gd.calls.filter(c => c.includes('files/'+id+'?alt=media')).length;
const sent = env => D.calls(env).map(t => t.split('<<<CONTENT').pop()).join('\n');
function test(label,fn) {
  const log = console.log;
  try { console.log = () => {}; fn(); } finally { console.log = log; }
  log('PASS',label);
}
test('only owned daily files under the unique root, with explicit authors and isolated threads', () => {
  const env = world(), G = env.gd;
  const guest = {sender:'You',is_from_me:false};
  const lines = [msg('one','TEST pinecone basket',guest),msg('two','TEST blue canoe',{thread_key:'other',thread_name:'West Lake'}),
    msg('three','TEST under the elm',guest),msg('four','TEST I delivered a net',{sender:'Finch'}),'{"unfinished"',msg('five','TEST badflag',{is_from_me:'false'})];
  put(env,'chat',lines);
  put(env,'apple',[msg('one','TEST goldfinch',{thread_name:'',is_from_me:false,sender:'+1 555 010 5555',
    participants:['TEST Piper'],is_group:false,service:'iMessage',attachments:[{text:'badattachment'}],reactions:[{text:'badreaction'}]}),
    msg('second','TEST I mailed the parcel',{thread_name:'',timestamp_utc:'',reply_to_message_id:'badref'})]);
  G.folder('otherTop','Other shelf'); G.folder('otherBoth','WhatsApp and iMessage Archive','otherTop'); G.folder('copy','WhatsApp','otherBoth');
  for (const [id,opts] of Object.entries({loose:{parent:'ROOT',mime:'text/plain'},copycat:{parent:'copy'},foreign:{owner:'guest@example.org'},
    swapped:{parent:'im'},early:{name:'whatsapp-2026-12-28.jsonl'},random:{name:'settings.jsonl'},impossible:{name:'whatsapp-2026-14-01.jsonl'}})) put(env,id,lines,opts);
  env.go();
  const t = sent(env);
  assert.equal(D.calls(env).length,3,JSON.stringify([D.files(env),t]));
  assert.match(t,/You: TEST pinecone basket\nTEST under the elm/);
  assert.match(t,/HIS WORDS: TEST I delivered a net/);
  assert.match(t,/\+1 555 010 5555: TEST goldfinch/);
  assert.match(t,/HIS WORDS: TEST I mailed the parcel/);
  assert.doesNotMatch(t,/badflag|badattachment|badreaction|badref|unfinished/);
  assert.equal(D.calls(env).filter(t=> t.includes('blue canoe') && t.includes('basket')).length,0);
  for (const id of ['loose','copycat','foreign','swapped','early','random','impossible']) assert.equal(read(env,id),0,id);
  assert.match(D.file(env,'chat').what,/2 unreadable/);
  assert.equal(env.whoCalls.length,0);
  assert.doesNotMatch(JSON.stringify(env.gs[env.logId()].tabs.State),/invented-|pinecone|goldfinch|555 010/);
  put(env,'chat',[...lines,msg('one','TEST same id edited'),msg('new','TEST waxwing')]);
  D.next(env);
  assert.equal(D.calls(env).length,4);
  assert.match(D.content(env),/waxwing/);
  assert.doesNotMatch(D.content(env),/pinecone|basket|elm|canoe|delivered|edited/);
  put(env,'replacement',[msg('one','TEST same id moved'),msg('new','TEST waxwing')],{name:'whatsapp-2026-12-30.jsonl'});
  D.next(env); assert.equal(D.calls(env).length,4);
});
test('ambiguous folders and misplaced copies are never downloaded', () => {
  const env = world();
  env.gd.folder('duplicate','iMessage','both');
  put(env,'appleA',[msg(1,'TEST hidden maple')]);
  env.go();
  assert.equal(read(env,'appleA'),0);
  assert.equal(D.calls(env).length,0);
});
test('thread names, private lists, senders, secrets, work and one-time codes stay out', () => {
  const env = world();
  const lines = ['Lab Bench','Rowers Union','Private','Confidential','Sign in','Teachers','Labor union','Passwords']
    .map((name,i) => msg(i,secret+i,{thread_name:name,thread_key:'blocked'+i}));
  lines.push(msg('hidden',secret+' previous',{thread_name:'',thread_key:'blocked0'}));
  lines.push(...['confidential:','the teachers asked','OTp is 124678','Lab Bench','rowers union','password: hidden','study data',
      'Your verification code is','the union voted','access token: FAKE1234','private:'].map((x,i)=>msg('line'+i,x+' '+secret)));
  lines.push(msg(50,'482736'),msg(51,'448-032'),msg(52,'A72BC5'),msg(53,'Your code is 438291'),msg(54,'TEST deleted',{deleted:true}),
    msg(55,'TEST sender',{sender:'Lab Bench',is_from_me:false}),msg(56,'TEST forbidden',{thread_key:'third',participants:['Lab Bench']}),
    msg(57,'TEST forged',{source:'imessage'}),msg(58,'TEST still here',{thread_key:'12345',sender:'12345678',thread_name:''}));
  put(env,'x',lines);
  env.go();
  assert.match(sent(env),/still here/);
  assert.doesNotMatch(JSON.stringify([env.gemCalls,env.gs[env.logId()].tabs.State,env.firestoreWrites()]),
    /cobalt|482736|448-032|A72BC5|438291|TEST (deleted|sender|forbidden|forged)/);
});
test('one inventory finds unchanged files that predate the change cursor, once only', () => {
  const env = world({CONSOLIDATE_DRIVE_SINCE:'2026-12-29T22:00:00Z'});
  const old = {modified:day+'T20:00:00Z'};
  env.gd.page = 1;
  for (const id of ['frozen','appleFrozen','second']) put(env,id,[msg(id,'TEST recovered '+id)],old);
  env.gs[env.logId()].tabs.Files = [env.runCode('NWD_FILES_HEAD')];
  env.gs[env.logId()].tabs.Files.push(['','whatsapp-'+day+'.jsonl','','','','left out','unknown file','','','','frozen']);
  env.go();
  assert.ok(env.gd.calls.some(c=>decodeURIComponent(c).includes("name contains 'whatsapp-'")));
  assert.match(sent(env),/recovered frozen/);
  assert.match(sent(env),/recovered appleFrozen/);
  assert.equal(D.file(env,'frozen').how,'read whole');
  D.next(env);
  assert.match(sent(env),/recovered second/);
  const n = env.gd.calls.length;
  D.next(env);
  assert.equal(D.calls(env).length,3);
  assert.equal(read(env,'frozen'),1);
  assert.equal(env.gd.calls.slice(n).filter(c=>/in%20parents/.test(c)).length,0);
});
for (const first of ['zip','archive']) test('one filing across zip and daily file, first '+first, () => {
  const env = world();
  const archive = () => put(env,'chat',[msg('a','TEST I ordered the paddle',{sender:'Finch'}),
    msg('b','TEST Please bring a rope',{sender:'Piper',is_from_me:false})]);
  const zip = () => env.gd.put({id:'zip',name:'WhatsApp Chat - Reed Club.zip',mime:'application/zip',
    bytes:D.F.zip({'_chat.txt':'[29/12/26, 10:30:01] You: TEST I ordered the paddle\n[29/12/26, 10:30:10] Piper: TEST Please bring a rope'})});
  (first === 'zip' ? zip : archive)();
  env.go();
  assert.equal(D.calls(env).length,1);
  (first === 'zip' ? archive : zip)();
  D.next(env);
  assert.equal(D.calls(env).length,1, sent(env));
  assert.equal(sent(env).split('TEST Please bring a rope').length,2);
  put(env,'chat',[msg('a','TEST I ordered the paddle'),msg('c','TEST additional item')]);
  D.next(env);
  assert.equal(D.calls(env).length,2);
  assert.doesNotMatch(D.content(env),/paddle/);
});
test('bounded turns resume without disclosing a prior batch, even with a new file id', () => {
  const env = world(), lines = Array.from({length:7},(_,i)=>msg('part'+i,'TEST stem'+i+' '+('x'.repeat(2600))));
  put(env,'bulk',lines);
  put(env,'appleB',[msg(88,'TEST separate orchard')]);
  env.go();
  assert.match(sent(env),/orchard/);
  assert.equal(D.calls(env).length,4);
  assert.doesNotMatch(sent(env),/stem3/);
  env.gd.remove('bulk');
  put(env,'bulk2',lines);
  for (let i=0;i<3;i++) D.next(env);
  for(let i=0;i<7;i++) assert.equal(sent(env).split('stem'+i).length,2);
  assert.equal(D.calls(env).length,8);
  env.runCode('NWC=nwcFresh_();nwdStart_();NWC_STEP_DEADLINE=Date.now()+3000;');
  assert.equal(env.runCode("nwdArchive_({name:'whatsapp-2026-12-29.jsonl',parents:['wa'],ownedByMe:true}).wait"),true);
  env.runCode("NWC_STEP_DEADLINE=0;NWC.byHand=false;nwcPut_('CONSOLIDATE_CALLS',JSON.stringify({day:nwcDay_(new Date()),n:299}));");
  assert.equal(env.runCode("nwdArchive_({name:'whatsapp-2026-12-29.jsonl',parents:['wa'],ownedByMe:true}).wait"),true);
});
test('matched sent excerpts alone reach the proof pass and the public guess contains only the link', () => {
  const env = world({CONSOLIDATE_CLOSE:'true'}), run = env.runCode;
  const c = {id:'test-lens',at:day+'T18:00:00Z',tag:'worry:',text:'TEST telescope mirror damage',status:'sent'};
  env.fsPut('dump_captures_2026_12',{month:'2026_12',entries:[c]});
  put(env,'appleProof',[msg('t1','I repaired the telescope mirror. TEST glimmerquartz'),
    msg('t2','I fixed the telescope lens. TEST incoming',{is_from_me:false,sender:'Piper'}),
    msg('t3','unrelated waterfall'),msg('t4','private: telescope costs')]);
  run("var previousClose = nwzRun_; nwzRun_=function(){};");
  env.go();
  run("nwzRun_=previousClose; NWC=nwcFresh_(); var picks=[], open=nwzOpen_(new Date()), w=open.filter(function(x){return x.k==='worry'})[0], state=nwzKeep_();nwzMessageEvidence_(open,picks,{seen:[],next:[]})");
  assert.equal(run('picks.length'),1);
  assert.match(run('picks[0].text'),/glimmerquartz/);
  assert.ok(run('picks[0].text.length')<=240);
  assert.doesNotMatch(JSON.stringify(env.gs[env.logId()].tabs.State),/unrelated waterfall|TEST incoming|telescope costs/);
  run("var proof=picks[0], span=nwzProof_(state,w,proof,'I repaired the telescope mirror.','worked on it',.96)");
  assert.equal(run('span.sourceLink.id'),'appleProof');
  run("nwzClose_(state,w,{proof:[span],by:proof.at,own:true,words:span.words,say:'glimmerquartz',src:proof.src,how:'worked on it',sure:.96},new Date())");
  const stored = () => env.fsVal('dump_captures_2026_12').entries[0].settled[0];
  assert.equal(stored().guess,true);
  assert.equal(stored().sourceLink.kind,'drive');
  assert.equal(stored().sourceLink.id,'appleProof');
  assert.doesNotMatch(JSON.stringify(env.firestoreWrites()),/glimmerquartz|repaired the telescope|TEST incoming/);
  assert.equal(run('nwzReopen_(state,state.made[0],new Date())'),1);
  assert.ok(stored().off);
});
test('a task gets one row, one quote and a stable source across rewrites and exports', () => {
  const env = world();
  const before = D.tasks(env);
  const quote = 'I need to order a sail for the dinghy';
  env.say(/order a sail/,[require('./consolidate-test').taskItem({title:'Order a sail',quote,steps:[{action:'Order a sail'}]})]);
  put(env,'taskFile',[msg('sail',quote),msg('unrelated','TEST moonbeam')]);
  env.go();
  assert.deepEqual(D.tasks(env),before.concat('Order a sail'));
  assert.doesNotMatch(JSON.stringify(env.rows()),/moonbeam/);
  env.gd.put({id:'copyZip',name:'WhatsApp Chat - Reed Club.zip',mime:'application/zip',
    bytes:D.F.zip({'_chat.txt':'[29/12/26, 10:30:01] You: '+quote})});
  D.next(env);
  put(env,'taskFile',[msg('sail',quote+' this evening')]);
  D.next(env);
  assert.deepEqual(D.tasks(env),before.concat('Order a sail'));
  assert.equal(D.calls(env).length,1);
});
test('independent ids with identical text and receipt pages survive reload without pruning', () => {
  const env = world(), run = env.runCode;
  put(env,'logA',[msg('a','TEST zinnia'),msg('b','TEST zinnia')]);
  env.go();
  assert.equal(sent(env).split('TEST zinnia').length,3);
  run("NWC=nwcFresh_();nwdStart_();nwdReceipts_().add(Array.from({length:4700},function(_,i){return 'm'+String(i).padStart(18,'0')}));");
  run("NWC=nwcFresh_();nwdStart_();");
  assert.equal(run("Object.keys(nwdReceipts_().has).length >= 4702"),true);
  assert.ok(env.gs[env.logId()].tabs.State.every(row=>String(row[4]||'').length<50000));
});
