// Optional DOM-only test. Uses synthetic diagnostics from test_reader.py.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const entry = process.env.SHERLOQ_PLAYWRIGHT;
const {chromium} = await import(entry ? pathToFileURL(entry).href : 'playwright');
let url = pathToFileURL(process.argv[2]).href;
const browser = await chromium.launch({headless:true, args:['--disable-background-networking']});
try {
  const context = await browser.newContext({acceptDownloads:false,serviceWorkers:'block',offline:true});
  let extraRequests=0, failed=0;
  context.on('request',req=>{if(req.url()!==url) extraRequests++;});
  await context.route('**/*',r=>r.request().url()===url?r.continue():r.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(2800);
  page.on('pageerror',()=>failed++);
  page.on('console',m=>{if(m.type()==='error') failed++;});
  await page.goto(url);
  const el=id=>page.locator('#'+id);
  const change=(id,value)=>el(id).selectOption(value);
  const tasks=page.locator('details.task');
  const first=tasks.first().locator('summary').first();
  const total=async n=>assert.ok((await el('count').textContent()).startsWith(n+' tâche'));
  const enter=async loc=>{await loc.focus();await page.keyboard.press('Enter');};
  const clear=async()=>{await enter(el('clear'));assert.ok(await el('recherche').evaluate(e=>e===document.activeElement));};
  await total(28);
  assert.deepEqual(await page.locator('#figures dd').allTextContents(),['27','26','1']);
  assert.equal(await tasks.count(),25);
  await enter(first);
  await page.locator('.body').first().waitFor();
  assert.ok((await first.evaluate(e=>e.parentElement.open)));
  const inner=page.locator('.body').first();
  for (const token of ['3 pixels différents','Empreinte SHA-256 du fichier','Requête annulée','Calcul utile CPU'])
    assert.ok((await inner.textContent()).includes(token));
  for (const width of [320,390,720,1100]) {
    await page.setViewportSize({width,height:720});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),
      'Unexpected horizontal scroll at '+width);
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll('input,button,select,table,summary')].every(e=>{
      const r=e.getBoundingClientRect();return r.width===0||r.right<=innerWidth && r.left>=0;
    })));
  }
  await enter(el('next'));
  assert.equal(await tasks.count(),3);
  assert.ok(await el('count').evaluate(e=>e===document.activeElement));
  await enter(el('prev'));
  assert.equal(await tasks.count(),25);
  await clear();
  await page.keyboard.type('EMPREINTES fichier');
  await total(14);
  await change('status','approved');
  await total(13);
  await clear();
  await change('status','PENDING');
  await total(1);
  await change('status','review');
  await total(1);
  await change('status','finished');
  await total(27);
  await clear();
  await change('asked','cpu');
  await change('seen','mixed');
  await total(0); // requested and observed must belong to one mode, not merely one task
  await change('asked','mixed');
  await total(27);
  await clear();
  await change('axis','7');
  await change('outcome','fail');
  await total(1);
  await change('status','approved');
  await total(1); // optional differential failed on one accepted job
  await enter(page.getByRole('button',{name:/Requête annulée/}));
  await total(1);
  assert.ok(await el('issue').evaluate(e=>e===document.activeElement));
  await clear();
  await change('sort','time');
  assert.match(await first.textContent(),/^27 /);
  if(process.argv[3]) {
    url=pathToFileURL(process.argv[3]).href;
    await page.goto(url);
    await total(2);
    assert.deepEqual(await page.locator('#figures dd').allTextContents(),['4','4','2']);
    assert.match(await el('context').textContent(),/Résultats à examiner/);
    const buttons=page.locator('#step-list button');
    assert.equal(await buttons.count(),2);
    assert.equal(await page.locator('#step-list li').count(),3);
    assert.match(await el('step-list').textContent(),/Étape bloquée/);
    assert.match(await el('step-list').textContent(),/Fichiers sources différents/);
    await change('status','warning');
    await total(1);
    await enter(first);
    await page.locator('.body').first().waitFor();
    await enter(buttons.nth(1));
    assert.match(await el('titre-mesures').textContent(),/Firefox/);
    assert.ok(await el('titre-mesures').evaluate(e=>e===document.activeElement));
    assert.equal(await buttons.nth(1).getAttribute('aria-pressed'),'true');
    await total(2);
    await change('status','warning');
    await total(0);
    await change('step-select','1');
    await total(1);
    assert.match(await el('titre-mesures').textContent(),/Chromium/);
    assert.ok(await first.evaluate(e=>e.parentElement.open));
    await clear();
    await total(2);
    for (const width of [320,390,720,1100]) {
      await page.setViewportSize({width,height:720});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
      assert.equal(await page.evaluate(()=>{
        const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);
        return ids.length-new Set(ids).size;
      }),0);
    }
  }
  if(process.argv[4]) {
    url=pathToFileURL(process.argv[4]).href;
    await page.goto(url);
    assert.equal(await page.locator('#step-list li').count(),3);
    assert.ok(await el('detail').isHidden());
    assert.ok(await el('stepbar').isHidden());
    assert.equal(await tasks.count(),0);
  }
  if(process.argv[5]) {
    url=pathToFileURL(process.argv[5]).href;
    await page.goto(url);
    await total(8);
    assert.deepEqual(await page.locator('#figures dd').allTextContents(),['8','8','0']);
    assert.match(await el('context').textContent(),/Résultats à examiner/);
    assert.match(await el('ela').textContent(),/4 paires.*3 succès.*1 échec/);
    await enter(page.getByRole('button',{name:/Paire ELA/}));
    await total(2);
    await enter(first);
    await page.locator('.body').first().waitFor();
    assert.match(await page.locator('.body').first().textContent(),/Paire avec la tâche/);
  }
  assert.equal(extraRequests,0);
  assert.equal(failed,0);
  await context.close();
} finally { await browser.close(); }
