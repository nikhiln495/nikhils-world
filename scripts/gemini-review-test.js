// All services mocked. No real source material, account or identifiers.
const assert = require('node:assert/strict');
const { openPage } = require('./p1-check');
const { makeGoogle } = require('./google-fake');
const { base } = require('./p1-fixtures');
const now = '2026-12-24T13:30:00';
const day = '2026-12-23';
const examples = [
  { kind:'ADD', text:'Collect test tiles', from:'a shelf', reason:'empty box', row:0 },
  { kind:'NOTE', text:'Sweep the studio', brief:true, from:'https://mail.google.com/mail/u/0/#all/thread', row:0 },
  { kind:'PRACTICE', name:'Make circles', when:'At lunch', now:'Grab chalk', steps:['Draw once'], from:'sky.png' }
].map((x,i) => ({ ...x, id:'gemini:example-' + i, date:{day} }));
const ref = {row:2,version:'batch'};
const state = [['gemini:review','','','',JSON.stringify({items:examples,version:ref.version})]];
const drive = makeGoogle({ doc:{ title:'Brain Dump Dec 2026', paras:[{text:'Older entry'}] } });
const dump = () => drive.doc.paras.map(p => p.text).join('\n');
const events = () => state.slice(1).filter(r => !r[0].startsWith('review:part:')).map(r => {
  const i = state.indexOf(r);
  return JSON.parse(state.slice(i,i+Number(r[0].split(':').pop())).map(row => row[4]).join(''));
});
async function google(route,url) {
  const u = new URL(url), req = route.request();
  if (req.method() === 'OPTIONS') return drive.handler(route,url);
  const reply = async json => { await route.fulfill({ status:200, headers:{'access-control-allow-origin':'*'}, json }); return true; };
  if (u.searchParams.get('q')?.includes('NW Consolidator log')) return reply({files:[{id:'private',shared:false}]});
  if (u.pathname.includes('/private/values')) {
    if (u.pathname.endsWith(':append')) {
      assert.equal(u.searchParams.get('valueInputOption'),'RAW');
      const {values} = req.postDataJSON();
      state.push(...values);
      return reply({updates:{updatedRows:values.length}});
    }
    const ranges = u.searchParams.getAll('ranges');
    return reply({ valueRanges:ranges.map(range => {
      if (range === 'State!A2:A') return {values:state.map(r => [r[0]])};
      if (range === 'State!2:2') return {values:[state[0]]};
      const [,a,b] = /!A(\d+):E(\d+)/.exec(range);
      return {values:state.slice(+a-2,+b-1)};
    }) });
  }
  return drive.handler(route,url);
}
const button = (scope,name) => scope.getByRole('button',{name,exact:true});
const docs = base(), book = JSON.parse(docs['practice:playbook']);
const prior = {id:'already',name:'Make circles!',steps:['Keep this'],status:'new',stage:'any'};
book.practices.push(prior);
docs['practice:playbook'] = JSON.stringify(book);
docs['brief:today'] = JSON.stringify({day:'2026-12-24',at:now,lines:[],marked:[],maybe:[],review:ref});
const fakeFirestore = Object.fromEntries(Object.entries(docs).map(([key,value]) => [key.replace(/[:/\\.#$\[\]]/g,'_'),{key,value}]));
const proxy = async () => ({json:{model:'test',stop_reason:'end_turn',usage:{input_tokens:2,output_tokens:3},
  content:[{type:'text',text:JSON.stringify({answer:'Try a wider line.',changes:[{do:'task',asked:true,value:'Unrequested change'}]})}]}});
async function run() {
  const ctx = await openPage({now,google,token:true,fakeFirestore,proxy}), {page} = ctx;
  const card = k => page.locator('[data-nw-proposal="' + k + '"]:visible').first();
  const response = k => card(k).getByLabel('My response');
  const tap = async (k,label) => {
    await button(card(k),label).first().click();
    await page.waitForFunction(() => !nwDev.get('__nw_review_pending',[]).length || !navigator.onLine);
  };
  const playbook = () => page.evaluate(() => JSON.parse(window.__fakeDocs.get('practice_playbook').value).practices);
  try {
    await response('ADD').waitFor();
    await tap('ADD','Open');
    await card('ADD').getByText('Nothing to open.').waitFor();
    await page.evaluate(() => { window.open = url => { window.__opened = url; }; });
    await tap('NOTE','Open');
    assert.equal(await page.evaluate(() => window.__opened),examples[1].from);
    assert.equal(await page.evaluate(() => nwrLink('https://docs.google.com.invalid/open?test=yes')), '');
    await tap('ADD','Edit');
    await card('ADD').getByLabel('Wording').fill('Collect test paint');
    const words = '  The green one.\n\nKeep   spacing.  ';
    await response('ADD').fill(words);
    // The test needs the rehydrated editor. Slow fonts and Babel can outlive navigation.
    await page.reload({waitUntil:'commit'});
    await response('ADD').waitFor({timeout:60000});
    await page.evaluate(() => { Object.defineProperty(navigator,'onLine',{value:false,configurable:true}); });
    await page.locator('nav button').filter({hasText:'System'}).first().click();
    await page.locator('nav button').filter({hasText:'Home'}).first().click();
    assert.equal(await response('ADD').inputValue(),words);
    assert.equal(await card('ADD').getByLabel('Wording').inputValue(),'Collect test paint');
    await tap('ADD','Save response');
    assert.equal(events().length,0);
    await page.evaluate(() => { Object.defineProperty(navigator,'onLine',{value:true,configurable:true}); window.dispatchEvent(new Event('online')); });
    await page.waitForFunction(() => !nwDev.get('__nw_review_pending',[]).length);
    assert.equal(events()[0].message.text,words);
    assert.equal(events()[0].answer,'talk');
    assert.ok(dump().includes(words));
    assert.equal(ctx.proxyCalls.length,0);
    console.log('✓ offline drafts, response without decision, exact Brain Dump text, nothing to open');
    await button(card('ADD').locator('[data-nw-talk-msg]'),'Edit').click();
    const changed = '  Revised colors\nwith two lines  ';
    await card('ADD').getByLabel('Edit your comment').fill(changed);
    await tap('ADD','Save');
    await page.waitForFunction(() => !nwDev.get('__nw_review_pending',[]).length);
    assert.equal(events().at(-1).message.text,changed);
    assert.ok(dump().includes(changed) && !dump().includes(words));
    assert.equal(Object.keys(drive.doc.namedRanges).length,1);
    await tap('ADD','Yes');
    assert.equal(events().at(-1).edit.text,'Collect test paint');
    assert.equal(events().at(-1).answer,'yes');
    await tap('ADD','Undo');
    assert.equal(events().at(-1).answer,'undo');
    assert.equal(dump().split(changed).length,2);
    const long = 'x'.repeat(41000) + ' end of long answer';
    await response('NOTE').fill(long);
    await tap('NOTE','No thanks');
    assert.equal(events().at(-1).answer,'no');
    assert.equal(events().at(-1).message.text,long);
    assert.equal(ctx.proxyCalls.length,0);
    await button(page,'Earlier days').first().click();
    await card('ADD').getByText(/Revised colors/).waitFor();
    await response('ADD').fill('Later thought');
    await tap('ADD','Save response');
    assert.equal(events().at(-1).message.text,'Later thought');
    console.log('✓ response edit updates one range, edited Yes, Undo keeps response, long No thanks, earlier threads');
    await page.locator('nav button').filter({hasText:'Practice'}).first().click();
    await card('PRACTICE').getByText('Make circles!',{exact:true}).waitFor();
    await tap('PRACTICE','Edit');
    await card('PRACTICE').getByLabel('Name',{exact:true}).fill('Sketch loops');
    await response('PRACTICE').fill('Can I draw on cardboard?');
    await tap('PRACTICE','Add');
    const after = await playbook();
    assert.deepEqual(after.slice(0,-1),book.practices);
    assert.equal(after.at(-1).name,'Sketch loops');
    assert.equal(after.at(-1).status,'new');
    assert.equal(after.at(-1).stage,'any');
    await page.locator('[data-nw-gemini]:visible summary').filter({hasText:'Answered'}).click();
    assert.equal(await response('PRACTICE').inputValue(),'');
    await tap('PRACTICE','Ask Claude');
    await card('PRACTICE').getByText('Try a wider line.').waitFor();
    // A reply appears from the durable device queue before Google acknowledges it.
    await page.waitForFunction(() => !nwDev.get('__nw_review_pending',[]).length);
    assert.equal(ctx.proxyCalls.length,1);
    assert.equal(events().at(-1).message.who,'claude');
    assert.ok(!events().at(-1).message.changes);
    assert.ok(!dump().includes('Try a wider line.'));
    await tap('PRACTICE','Undo');
    assert.deepEqual(await playbook(),book.practices);
    const cloud = await page.evaluate(() => JSON.stringify([...window.__fakeDocs]));
    assert.doesNotMatch(cloud,/Revised colors|Collect test paint|end of long answer|Later thought|Can I draw|wider line/);
    await page.locator('nav button').filter({hasText:'System'}).first().click();
    const setting = page.getByRole('switch',{name:/Leave older mail/});
    assert.equal(await setting.getAttribute('aria-checked'),'false');
    await setting.click();
    await page.waitForFunction(() => JSON.parse(window.__fakeDocs.get('brief_answers')?.value || '{}').entries?.some(e => e.id === 'inbox:history' && e.answer === 'skip'));
    assert.equal(await setting.getAttribute('aria-checked'),'true');
    assert.deepEqual(ctx.errors,[]);
    console.log('✓ near match, append-only practice, same Claude thread, private responses and guarded Undo');
  } catch (err) {
    console.error(ctx.errors.slice(0,2), await page.locator('[data-nw-gemini]').first().innerText({timeout:1000}).then(s => s.slice(0,600)).catch(() => 'No suggestions shown'));
    throw err;
  } finally { await ctx.browser.close(); }
}
run().catch(e => {console.error(e);process.exitCode = 1;});
