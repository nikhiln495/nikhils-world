// Synthetic local data, Firestore and Google responses only.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
const assert = require('node:assert/strict');
const stringify = JSON.stringify;
const day = '2025-03-12', at = day+'T12:00:00Z', later = '2025-04-23T14:00:00Z';
const sheet = 'synthetic-collection-000', schedule = 'synthetic-schedule-001';
const doc = (id,name,modifiedTime = at) => ({id,name,modifiedTime});
const old = doc('stored','Brain Dump Archive'), voice = doc('recording','NW Inbox — Automatic Voice Memo Transcripts (2)');
const paste = doc('paste','Brain Dump Pastes'), other = doc('other','Other Brain Dump');
const docs = Object.fromEntries(Object.entries({...F.base(),
  'notes:2025_03_12':stringify({notes:[{id:'note1',at,text:'Zinnia orchard',tab:'home'},{id:'note2',at,text:'disappeared zinnia',deleted:true}]}),
  'brief:days:2025_03':stringify({entries:[{id:day,day,at,lines:[{id:'daily',t:'Zinnia trellis'}]}]}),
  'kaizen4:logs':stringify({}),
}).map(([key,value]) => [key.replace(/:/g,'_'),{key,value}]));
docs.kaizen4_logs.parts = [{id:'kaizen4_logs__part_1',n:1}];
docs.kaizen4_logs.deleted = [{date:'2024-03-19'}];
docs.kaizen4_logs__part_1 = {sealed:true,n:1,value:stringify({'2024-03-18':{highlight:'Zinnia cuttings'},'2024-03-19':{highlight:'disappeared petals'}})};
const hist = {docs:{stored:{n:old.name,m:at,p:[{h:'2023-02-03',t:'Zinnia from a cellar'}]},vanished:{n:'Brain Dump Old',m:at,p:[{t:'delisted acorn'}]}}};
const headers = ['Parent_Task','Step_Num','Step_Action','Domain','Done','Comments','Deadline'];
const rows = [headers,['Planter','1','Zinnia clippings','Garden','TRUE','NW daily source: https://docs.google.com/spreadsheets/d/'+schedule+'/edit',day],
  ['Pavilion','2','Zinnia fountain','Work','FALSE','',''],['Pavilion','3','Indigo urn','Other','FALSE','','']];
const plan = [{values:[['Day','Time','Action','Ledger tag','ID','Link','Kind','Details'],[day,'12:00','Zinnia bulbs','','bulbs','','','Show the tray']]},
  {values:[['Change','Block','Action','After','Time'],['a','work/bulbs',stringify({text:'Zinnia terracotta',start:at}),'-',at],
    ['b','note/bulbs/one',stringify({text:'Zinnia marigold',at,nid:'one',who:'me'}),'-',at],
    ['c','note/bulbs/two',stringify({text:'disappeared compost',at,nid:'two',gone:true}),'-',at]]}];
let release;
const hold = new Promise(r => { release = r; });
const reads = [];
const google = async (route,url) => {
  const u = new URL(url), path = u.pathname;
  const send = async body => { await route.fulfill({status:200,json:body}); return true; };
  if (path.endsWith('/drive/v3/files') && u.searchParams.get('q')?.includes('Voice Memo')) {
    await hold;
    return send(u.searchParams.get('pageToken') ? {files:[voice,other]} : {files:[old,paste],nextPageToken:'next'});
  }
  if (path.endsWith('/files/'+schedule)) return send({id:schedule,ownedByMe:true,shared:false,trashed:false});
  if (path.includes('/spreadsheets/'+schedule)) return send({valueRanges:plan});
  if (path.includes('/spreadsheets/'+sheet)) return send({valueRanges:[{values:rows},{values:[]}]});
  if (path.startsWith('/v1/documents/')) {
    const id = path.split('/').pop();
    reads.push(id);
    const content = id === 'paste' ? 'Zinnia ' + 'bark '.repeat(460000) + 'sundial mosaic' : 'Zinnia hummingbird';
    return send({tabs:[{documentTab:{body:{content:[{paragraph:{elements:[{textRun:{content}}]}}]}}}]});
  }
  return send({files:[]});
};
(async () => {
  const {page,browser,proxyCalls,errors} = await openPage({now:'2026-09-10T10:30:00',token:true,fakeFirestore:docs,google,
    device:{__nw_dump_hist:stringify(hist),__nw_ledger_link:stringify(sheet)}});
  const box = page.locator('[data-nw-find]'), input = box.getByRole('searchbox'), hits = box.locator('[data-nw-result]');
  const click = name => box.getByRole('button',{name,exact:true}).click({timeout:8000});
  const search = async (q,text) => {
    await input.fill(q);
    const hit = hits.filter({hasText:text}).first();
    await hit.waitFor({timeout:8000});
    return hit;
  };
  try {
    await click('Find');
    await search('CELLAR zinnia','cellar');
    await search('zinnia','cuttings');
    console.log('Device and sealed entries arrive before Drive');
    release();
    await search('mosaic sundial','sundial mosaic');
    const link = await search('hummingbird','hummingbird');
    assert.match(await link.getAttribute('href'),/\/recording\/edit/);
    assert.deepEqual(reads.sort(),['paste','recording']);
    await search('zinnia','marigold');
    for (const t of ['clippings','fountain','trellis','terracotta','bulbs','orchard','cuttings','cellar']) assert.ok((await hits.allTextContents()).some(s => s.includes(t)),t);
    assert.ok((await hits.allTextContents()).at(-1).includes('cellar'));
    assert.match(await (await search('indigo','Indigo')).innerText(),/work/i);
    for (const q of ['disappeared','delisted']) {
      await input.fill(q);
      await box.getByText('0 results',{exact:false}).waitFor({timeout:6000});
      assert.equal(await hits.count(),0);
    }
    console.log('Pagination, large Docs, work groups, deleted items, schedule changes and ordering passed');
    await (await search('trellis','trellis')).click();
    assert.equal(await box.getByLabel('Edit wording').inputValue(),'Zinnia trellis');
    await click('Back to results');
    await (await search('terracotta','terracotta')).click();
    await box.locator('[data-nw-day-open]').waitFor({timeout:6000});
    await click('Back to results');
    await (await search('clippings','clippings')).click();
    await box.locator('[data-nw-brief-ledger]').waitFor({timeout:6000});
    await click('Back to results');
    await (await search('orchard','orchard')).click();
    await box.locator('textarea').first().waitFor({timeout:6000});
    await click('Close');
    await click('Find');
    await search('mosaic','sundial');
    await page.waitForTimeout(450);
    assert.equal(reads.length,2,'repeated opens skip every unchanged Doc');
    paste.modifiedTime = later;
    await click('Close'); await click('Find');
    await page.waitForFunction(() => window.storage.dev.getItem('__nw_cache:find-doc:paste')?.includes('2025-04-23'),null,{timeout:8000});
    assert.equal(reads.length,3);
    assert.equal(reads.at(-1),'paste');
    await click('Close');
    await page.evaluate(() => { Object.defineProperty(navigator,'onLine',{value:false,configurable:true}); window.__offline = true; window.dispatchEvent(new Event('offline')); });
    await click('Find');
    await search('mosaic','sundial');
    assert.match(await box.innerText(),/Searching this device/);
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate',{rate:4});
    const start = await page.evaluate(() => {
      window.framesDuringSearch = 0;
      const tick = () => { if (++window.framesDuringSearch < 100) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      return performance.now();
    });
    for (const q of ['bark','indigo','clippings','sundi']) await input.fill(q);
    await search('mosaic sundial','sundial mosaic');
    assert.equal(await hits.count(),1);
    const perf = await page.evaluate(start => ({frames:window.framesDuringSearch,ms:Math.round(performance.now()-start)}),start);
    await session.send('Emulation.setCPUThrottlingRate',{rate:1});
    assert.ok(perf.frames > 0,'the browser kept drawing while the query changed');
    console.log('Five queries with a large Doc at 4x CPU slowdown',perf);
    await (await search('cuttings','cuttings')).click();
    await page.locator('[data-nw-found]').waitFor({timeout:6000});
    assert.equal(await page.locator('[data-nw-found] input').first().inputValue(),'Zinnia cuttings');
    await page.locator('[data-nw-found] input').first().fill('Revised cuttings');
    await page.waitForFunction(() => window.storage.dev.getItem('kaizen4:logs')?.includes('Revised cuttings'),null,{timeout:8000});
    assert.equal(await page.evaluate(() => JSON.parse(window.__fakeDocs.get('kaizen4_logs__part_1').value)['2024-03-18'].highlight),'Zinnia cuttings');
    assert.equal(await page.evaluate(() => /mosaic|fountain|terracotta|hummingbird|clippings/.test(JSON.stringify([...window.__fakeDocs]))),false);
    assert.equal(proxyCalls.length,0);
    assert.deepEqual(errors,[]);
    console.log('Editors, Google changes, offline copies and privacy passed');
  } catch(e) {
    console.log('Find', (await box.innerText({timeout:1000}).catch(()=>'no panel')).slice(0,850),reads,errors.slice(0,5));
    throw e;
  } finally {release();await browser.close();}
})().catch(e => { console.error(e); process.exit(1); });
