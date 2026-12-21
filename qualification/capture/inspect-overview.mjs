// Inspect the DOM of a freshly rendered inventory only. No product, server or screenshots.
import assert from 'node:assert/strict';
import {readFile,lstat} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const file=process.argv[2],fixture=process.argv.includes('--fixture');
const stat=await lstat(file);
assert(file.endsWith('.html')&&stat.isFile()&&stat.size<=16*1024**2);
const html=await readFile(file,'utf8');
const js=(await readFile(new URL('overview.js',import.meta.url),'utf8')).trim();
assert(html.endsWith('<script>'+js+'</script>\n</body>\n</html>'));
assert.equal((html.match(/<script\b/g)||[]).length,2);
const entry=process.env.SHERLOQ_PLAYWRIGHT;
const {chromium}=await import(entry?pathToFileURL(entry).href:'playwright');
const browser=await chromium.launch({headless:true,timeout:14000,
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
try{
  const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',offline:true});
  let external=0,errors=0;
  context.on('request',()=>external++);
  await context.route('**/*',r=>r.abort());
  await context.routeWebSocket('**/*',s=>{external++;s.close()});
  const page=await context.newPage();
  page.setDefaultTimeout(4500);
  page.on('pageerror',()=>errors++);
  page.on('console',m=>{if(m.type()==='error')errors++});
  await page.setContent(html);
  const rows=page.locator('details.record:visible');
  const select=(k,v)=>page.locator('#'+k).selectOption(v);
  const press=async target=>{await target.focus();await page.keyboard.press('Enter')};
  const search=page.locator('#search'),clear=page.locator('#clear');
  const total=await page.evaluate(()=>JSON.parse(document.getElementById('data').textContent).length);
  assert(total>0);
  assert.equal(await rows.count(),total);
  assert.equal(await page.locator('img,iframe,a,link,script[src],form').count(),0);
  const first=rows.first();
  await press(first.locator('summary'));
  await first.locator('.detail').waitFor();
  const widths=[320,390,686,960,1060,1380];
  for(const width of widths){
    await page.setViewportSize({width,height:820});
    const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth&&
      [...document.querySelectorAll('input,button,select,summary')].every(e=>{
        const r=e.getBoundingClientRect();return !r.width||r.left>=0&&r.right<=innerWidth+.01;
      }));
    assert(fits,'Horizontal overflow at '+width);
  }
  await search.fill('#'+total);
  assert.equal(await rows.count(),1);
  assert.equal(await first.getAttribute('data-index'),String(total));
  await search.fill('#99999999');
  assert.equal(await rows.count(),0);
  assert(await page.locator('#empty').isVisible());
  await press(clear);
  assert(await search.evaluate(e=>document.activeElement===e));
  for(const id of ['station','browser','signal','code']){
    const option=page.locator('#'+id+' option').nth(1);
    if(!await option.count())continue;
    await select(id,await option.getAttribute('value'));
    assert((await rows.count())>0);
    await press(clear);
  }
  if(fixture){
    assert.equal(total,6);
    await select('state','unverified');assert.equal(await rows.count(),1);
    await select('state','closing');
    await select('browser','firefox');
    await select('station','a'.repeat(31)+'b');
    await select('code','closure-refused');
    assert.equal(await rows.count(),1);
    await press(first.locator('summary'));
    await first.locator('pre').waitFor();
    assert((await first.locator('pre').textContent()).includes('"$FICHIER"'));
    await select('station','a'.repeat(32));assert.equal(await rows.count(),0);
    await press(clear);
    await select('state','related');assert.equal(await rows.count(),2);
    await select('state','duplicate');assert.equal(await rows.count(),1);
    await press(first.locator('summary'));
    await press(first.getByRole('button',{name:'Voir le n° 3'}));
    const target=page.locator('details[data-index="3"]');
    await target.locator('.detail').waitFor();
    assert(await target.locator('summary').evaluate(e=>e===document.activeElement));
    await press(target.getByRole('button',{name:'Isoler cette campagne'}));
    assert.equal(await rows.count(),4);
    await press(clear);
  }
  const repeated=page.locator('details.record').filter({hasText:'Nom répété'}).first();
  if(await repeated.count()){
    if(!await repeated.evaluate(e=>e.open))await press(repeated.locator('summary'));
    await repeated.locator('pre').waitFor();
    assert((await repeated.locator('pre').textContent()).includes('"$FICHIER"'));
  }
  assert.equal(await rows.count(),total);
  await context.close();
  assert.equal(errors,0);
  assert.equal(external,0);
  process.stdout.write(JSON.stringify({total,external,errors,widths})+'\n');
}finally{
  await browser.close();
}
