// Synthetic entries only. No Google requests or live writes.
const vm = require('node:vm'), fs = require('node:fs'), assert = require('node:assert/strict');
const root = __dirname + '/../tools/inbox/';
let post, sheet = [], shared = false, live = true;
const ctx = vm.createContext({
  nwqSafe_: s => !s.includes('excluded text'), nwqWork_: s => s.includes('staff-only'),
  nwcWorkNamed_: r => r.Domain === 'Work', nwcIsLive_: () => live, nwiProp_: () => 'handoff', nwcHash_: (s, n) => require('node:crypto').createHash('sha256').update(s).digest('hex').slice(0,n),
  nwcHandoffDue_: v => v && { day: v }, nwaLive_: a => (a || []).filter(e => !e.deleted), nwaArr_: a => a || [],
  nwcRowKey_: (_,r) => r.Parent_Task, nwcKeyTag_: s => s.startsWith('Case ') ? 'opaque' : s, nwcIsDone_: r => r.Done, nwaInApp_: e => !e.by, nwaMs_: s => Date.parse(s) || 0, nwcDay_: d => d.toISOString().slice(0,10),
  nwcSheetUrl_: () => 'sheet', nwcValues_: () => JSON.parse(JSON.stringify(sheet)),
  nwcFetch_: url => url.includes('drive/v3') ? { shared, ownedByMe: true, trashed: false, mimeType: 'application/vnd.google-apps.spreadsheet' } :
    url.includes('documents/') ? { revisionId: 'v7', body: { content: [{endIndex: 7, paragraph:{elements:[{textRun:{content:'Brief for yesterday'}}]}}] } } :
    {sheets: (sheet.length ? ['Log','Review'] : ['Log']).map((title,sheetId)=>({properties:{sheetId,title,gridProperties:{rowCount:100}}}))},
  nwcPost_: (url,p) => { post = p; if(url === 'sheet') sheet = p.requests.find(x=>x.updateCells).updateCells.rows.map(r=>r.values.map(v=>v.userEnteredValue.stringValue)); }
});
vm.runInContext(fs.readFileSync(root+'Sweep.gs','utf8'), ctx);
const ledger = { id:'test', rows: [
  {row:8,Parent_Task:'Lamp',Step_Action:'=1+1',Deadline:'2030-04-02'}, {row:4,Parent_Task:'Pen',Bucket:'STALE'},
  {row:5,Parent_Task:'Print',Bucket:'WAITING'}, {row:6,Parent_Task:'Pot',Done:true}, {row:7,Parent_Task:'Pen'}
]};
const log = [[],['','test','','task','sample','already filed','','check','','','x'],['','','','','','','','check','changed']];
const practice = [{day:'2030-01-01', entries:[{id:'a',bd:1,situation:'a button is broken',stepNotes:[{note:'a button is broken'}]},
  {id:'b',deleted:true,situation:'never'}, {id:'c',source:'app-waking-sleep',situation:'a quiet room'}]}];
const feedback = {entries:[{status:'wontdo'},{status:'new',revisions:[{status:'done'}]}, {revisions:[{withdrawn:true}]}, {status:'done',revisions:[{status:'new',text:'edited'}]}]};
const brief = {lines:[{id:'row:Lamp',row:5},{id:'row:Pot',row:6},{id:'row:Pen',row:4}],asks:[{id:'check:'+ctx.nwcHash_('x',12)}]};
const input = {entries:[{id:'m',at:'2030-01-01',text:'energy +2 oz, −1 oz'}, {id:'m',text:'energy +2 oz'}, {id:'x',text:'energy +7 oz',by:'AI'}, {id:'z',status:'removed',text:'energy +5 oz'}]};
const v = ctx.nwsvBuild_('2030-02-01',ledger,log,practice,feedback,brief,input);
assert.deepEqual({...v.counts},{open:4, stale:1, checks:1, notes:2, feedback:1, drift:3});
for (const kind of ['Possible feedback','Context','Energy','Later','Waiting','Stale','Undated','Feedback','Compare records'])
  assert.equal(v.rows.filter(r=>r.data[0]===kind).length,1,kind);
assert.equal(v.rows[0].data[1],'2030-01-01');
assert.equal(v.rows[0].data[4],'+2 -1 = 1 oz change in this note only');
assert.equal(ctx.nwsvEnergy_('one +4 oz\nanother −9 oz'),'+4 -9 = -5 oz change in this note only');
assert.match(ctx.nwsvEnergy_('energy +3 oz\n-2oz'),/= 1 oz/);
assert.match(ctx.nwsvEnergy_('moving or packing +3 oz\nbreak -2 oz'),/= 1 oz/);
for(const s of ['energy +3 oz or +5 oz','energy +3 oz to +5 oz','energy +3 oz\n-2 oz\nnet +1 oz','+4 oz tea','energy +4-7 oz', 'energy might +3 oz','energy -3 oz and 5 oz']) assert.match(ctx.nwsvEnergy_(s),/Excluded/);
const hidden = ctx.nwsvBuild_('2030-02-01', {id:'test',rows:[
  {row:1,Parent_Task:'Case A',Comments:'excluded text'}, {row:2,Domain:'Work',Parent_Task:'Case B'}
]}, [[]], [{entries:[{id:'z',situation:'staff-only topic'}, {id:'y',situation:'x'.repeat(2400)+'excluded text'},
  {id:'x',private:true,myNote:'hidden string'}]}], {entries:[]}, {lines:[]}, {entries:[]});
assert.equal(hidden.rows.length,2);
assert(!/Case A|Case B|hidden string|staff-only|xxxx/.test(JSON.stringify(hidden.rows)));
shared = true;
assert.throws(()=>ctx.nwsvPublish_('log',v,'now'),/private/);
assert.equal(post,undefined);
shared=false;
ctx.nwsvPublish_('log',v,'now');
assert(sheet.some(r=>r[3]==='=1+1'));
ctx.nwsvPublish_('log',v,'later');
assert(!post.requests.some(x=>x.addSheet));
sheet[4][3]='manual edit';
assert.throws(()=>ctx.nwsvPublish_('log',v,'again'),/other content/);
assert.equal(sheet[4][3],'manual edit');
live=false;
assert.equal(ctx.setupPrivateReview(),'Off or preview');
assert.throws(()=>ctx.nwsvHandoff_('handoff',[['h','Example']]),/destination/);
live=true;
ctx.nwsvHandoff_('handoff',[['h','Brief for 🍵'],['p','Read','https://example.com/']]);
assert.equal(post.writeControl.requiredRevisionId,'v7');
assert.equal(post.requests[0].deleteContentRange.range.endIndex,6);
const link=post.requests.at(-1).updateTextStyle;
assert.equal(link.range.startIndex,'Brief for 🍵\n'.length+1);
assert.equal(link.textStyle.link.url,'https://example.com/');
ctx.nwcPost_=()=>{throw new Error('conflict')};
assert.throws(()=>ctx.nwsvHandoff_('handoff',[['h','Example']]),/conflict/);
assert.throws(()=>ctx.nwsvHandoff_('different',[['h','Example']]),/destination/);
ctx.nwiToken_=()=>''; ctx.nwiFsUrl_=k=>k;
ctx.UrlFetchApp={fetchAll:()=>[{getResponseCode:()=>200,getContentText:()=>'{"fields":{"split":{}}}'}]};
ctx.nwiFsJoined_=(k,id)=>{assert.equal(k,'practice:log:2030_01_02');return '{"entries":[]}';};
assert.equal(ctx.nwsvPractice_([{id:'practice_log_2030_01_02'}])[0].day,'2030-01-02');
console.log('Private review and handoff safeguards passed.');
