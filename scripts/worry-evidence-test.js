// Invented sources, mock Google endpoints and an in-memory Claude proxy.
const assert = require('node:assert/strict');
const {openPage} = require('./p1-check');
const F = require('./p1-fixtures');
const D = require('./dec24-drive-test');
const fakeId = 'test_thread';
function mail() {
  const env = D.world({props:{CONSOLIDATE_CLOSE:'true'}});
  env.ctx.setupHandoff();
  const c = {id:'test-sails',at:'2026-11-28T22:00:00Z',tag:'worry:',text:'TEST damaged sail',status:'sent'};
  env.fsPut('dump_captures_2026_11',{month:'2026_11',entries:[c]});
  const run = s => D.inCtx(env,s);
  run("NWC = nwcFresh_(); var sent = {own:true,srcKey:'email',label:'email',link:'https://mail.google.com/mail/u/0/#all/test_thread',when:Date.now()-10000,text:'TEST mailfilament repaired the sail.'}; nwyHeard_(sent,[]); nwyHeardKeep_();");
  assert.equal(run("nwyEvidenceRef_(Object.assign({},sent,{own:false}))"),null);
  assert.equal(run("nwyEvidenceRef_(Object.assign({},sent,{link:'data:,bad'}))"),null);
  const ref = run("var proof = nwyNotes_({proof:true,seen:[]},new Date()).filter(function(x){return /mailfilament/.test(x.text)})[0]; proof.sourceLink");
  assert.equal(ref.id,fakeId);
  run("var w=nwzOpen_(new Date()).filter(function(x){return x.k==='worry'})[0], state=nwzKeep_(); var span=nwzProof_(state,w,proof,'TEST mailfilament repaired the sail.', 'worked on it',.98);");
  assert.equal(run("span.sourceLink.id"),fakeId);
  run("nwzClose_(state, w, {proof:[span],by:proof.at,own:true,words:span.words,say:'mailfilament',src:proof.src,how:'worked on it',sure:.98},new Date())");
  const stored = env.fsVal('dump_captures_2026_11');
  const mark = stored.entries[0].settled[0];
  assert.equal(mark.guess,true);
  assert.equal(mark.sourceLink.kind,'gmail');
  assert.equal(mark.sourceLink.id,fakeId);
  assert.doesNotMatch(JSON.stringify(stored),/mailfilament/);
  run("var look=[], seen={seen:[],next:[]}, urls=[], previousFetch=nwcFetch_; nwcFetch_=function(url){urls.push(url);return urls.length===1 ? {messages:[{id:'testA'},{id:'testB'}]} : {labelIds:['SENT'],threadId:'thread'+urls.length,internalDate:Date.now()-5000,payload:{headers:[{name:'Subject',value:'sails'}]},snippet:urls.length===2 ? 'TEST I purchased a replacement sail for the damaged one.' : 'TEST private: damaged sail'};};");
  run("nwzSentEvidence_([{k:'worry',t:'TEST damaged sail',at:Date.now()-86400000}],look,seen,new Date());nwcFetch_=previousFetch;");
  assert.equal(run('look.length'),1);
  assert.equal(run('look[0].sourceLink.kind'),'gmail');
  assert.match(run('decodeURIComponent(urls[0])'),/in:sent from:me/);
  assert.equal(run("urls.slice(1).every(function(u){return u.indexOf('fields=internalDate,threadId,labelIds,snippet,payload(headers)')>0})"),true);
  console.log('Sent mail reaches a worry with a link and no copied mail or model text');
}
const now = '2026-11-30T10:00:00', stamp = '2026-11-28T20:00:00Z';
const cap = {id:'lamp1',at:stamp,text:'TEST lighthouse battery low - ADDRESSED\nTEST lighthouse door',tag:'worry:',status:'sent'};
const seed = {...F.base(),'dump:captures:2026_11':JSON.stringify({month:'2026_11',entries:[cap]}),
  'practice:asks:2026_11_28':JSON.stringify({entries:[
    {id:'testmine',words:'TEST I checked lighthouse wicktoken.',text:'TEST lighthouse botanswer',at:stamp},
    {id:'testgone',words:'TEST lighthouse deletedword',at:stamp,deleted:true}]})};
const docs = Object.fromEntries(Object.entries(seed).map(([key,value]) => [key.replace(/:/g,'_'),{key,value}]));
const requests = [];
const google = async (route,url) => {
  const u = new URL(url), path = u.pathname;
  const send = async json => {await route.fulfill({status:200,json}); return true;};
  requests.push(u);
  if (path.endsWith('/drive/v3/files') && u.searchParams.get('q')?.includes('fullText')) return send({files:[
    {id:'test-pastes',modifiedTime:stamp,mimeType:'application/vnd.google-apps.document',name:'Brain Dump Pastes TEST'},
    {id:'test-export',modifiedTime:stamp,mimeType:'application/json',name:'Test conversation.json'},
    {id:'test-excluded',name:'TEST confidential chat',mimeType:'text/plain'},
    {id:'test-trash',name:'TEST chat',trashed:true,mimeType:'text/plain'}
  ]});
  if (path.endsWith('/test-pastes/export')) {
    const body = 'filler '.repeat(310000)+'\nAssistant: TEST lighthouse omitword.\nTEST lighthouse alsoomit\nMe: TEST I fixed lighthouse lanterncodex.\nprivate: TEST lighthouse quietword';
    await route.fulfill({status:200,body}); return true;
  }
  if (path.endsWith('/test-export')) return send({messages:[
    {role:'user',content:'TEST I replaced lighthouse beaconmarker.'},
    {role:'assistant',content:'TEST lighthouse fictitiousadvice'}]});
  if (path.endsWith('/calendarList')) return send({items:[{id:'testcal',selected:true,summary:'TEST Home'}]});
  if (path.includes('testcal/events')) return send({items:[
    {summary:'TEST lighthouse',description:'TEST I booked calendarword.',creator:{self:true},start:{dateTime:stamp},htmlLink:'https://calendar.google.com/calendar/event?eid=testcalid'},
    {summary:'TEST lighthouse otherinvite',creator:{self:false},start:{dateTime:stamp},htmlLink:'https://calendar.google.com/calendar/event?eid=other'},
    {summary:'Work lighthouse',description:'TEST worksecret',creator:{self:true},start:{dateTime:stamp},htmlLink:'https://calendar.google.com/calendar/event?eid=work'}
  ]});
  return send({files:[]});
};
async function app() {
  const proxy = async body => {
    const {evidence,actions} = JSON.parse(body.messages[0].content);
    const links = evidence.map((x,source) => ({source,worry:0}));
    links.push({source:999,worry:1},{source:'bad',worry:1});
    return {json:{usage:{input_tokens:30,output_tokens:20},content:[{type:'text',text:JSON.stringify({
      matches:actions.length ? [{action:0,worry:0,confidence:'certain'}] : [],evidence:links})}]}};
  };
  const ctx = await openPage({now,token:true,google,proxy,fakeFirestore:docs,device:{
    __nw_cal_token:JSON.stringify({token:'TEST',expiresAt:Date.parse('2026-12-12T02:00:00Z')})
  }});
  const p = ctx.page, btn = (s,name) => s.getByRole('button',{name,exact:true});
  try {
    p.setDefaultTimeout(15000);
    await p.evaluate(() => {Object.defineProperty(window,'LanguageModel',{value:undefined,configurable:true});});
    await btn(p,'Dump').last().click();
    const d = p.locator('[data-nw-dump]'), row = d.locator('[data-nw-capture]').filter({hasText:'lighthouse battery'});
    await btn(row,'Look for evidence').click();
    const linked = row.locator('[data-nw-worry-reply]');
    await linked.getByText('guess',{exact:true}).waitFor();
    const sent = JSON.parse(ctx.proxyCalls[0].messages[0].content).evidence;
    const written = () => p.evaluate(() => JSON.stringify([...window.__fakeDocs].filter(([k]) => k !== 'practice_asks_2026_11_28')));
    assert.ok(sent.length <= 6 && sent.every(e => e.passage.length <= 240));
    for (const term of ['wicktoken','lanterncodex','beaconmarker','calendarword']) assert.ok(JSON.stringify(sent).includes(term),JSON.stringify(sent));
    assert.doesNotMatch(JSON.stringify(sent),/botanswer|deletedword|otherinvite|omitword|alsoomit|quietword|fictitiousadvice|worksecret|test-export|testcalid/);
    assert.ok(!requests.some(u => /test-trash|test-excluded/.test(u.pathname)));
    const hrefs = await linked.locator('a').evaluateAll(l => l.map(a => a.href));
    for (const id of ['test-pastes','test-export','testcalid']) assert.ok(hrefs.some(h => h.endsWith(id)));
    await btn(linked,'Open app source').click();
    await linked.getByText(/wicktoken/).waitFor();
    assert.equal(ctx.proxyCalls.length,1);
    assert.doesNotMatch(await written(),/wicktoken|beaconmarker|lanterncodex|calendarword|botanswer/);
    await btn(linked,'Undo match').click();
    await linked.waitFor({state:'detached'});
    const read = () => p.evaluate(() => window.nwBrainDump.captures().find(x => x.id === 'lamp1'));
    assert.equal((await read()).text,cap.text);
    await d.locator('[data-nw-wide]').click();
    await d.getByLabel('What did you do about your worries?').fill('TEST I charged the lighthouse cells.');
    await btn(d,'Send').click();
    await d.locator('[data-nw-action]').getByText('1 worry addressed',{exact:true}).waitFor();
    assert.equal(ctx.proxyCalls.length,2);
    const hit = (await read()).worryReplies[0];
    assert.ok(hit.guess && hit.refs.length >= 3);
    assert.equal(hit.text,'TEST I charged the lighthouse cells.');
    assert.doesNotMatch(await written(),/wicktoken|beaconmarker|lanterncodex|calendarword|botanswer/);
    assert.deepEqual(ctx.errors.filter(x => !/Failed to load resource/.test(x)),[]);
    console.log('Browser evidence caps, authorship, links, guesses, Undo and public data passed');
  } catch (e) {
    console.log(ctx.errors.slice(0,3),ctx.proxyCalls.map(x => x.messages[0].content.slice(0,1200)));
    throw e;
  } finally { await ctx.browser.close(); }
}
(async () => { if (process.argv[2] !== 'browser') mail(); if (process.argv[2] !== 'mail') await app(); })().catch(e => {console.error(e);process.exitCode=1;});
