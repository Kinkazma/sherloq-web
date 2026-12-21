// Private stand-alone notebook. DOM-only, never open a product page or a returned link.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const entry=process.env.SHERLOQ_PLAYWRIGHT;
const {chromium}=await import(entry?pathToFileURL(entry).href:'playwright');
const url=pathToFileURL(process.argv[2]).href;
const fixture=process.argv.includes('--fixture');
const details=process.argv.includes('--annexes');
const browser=await chromium.launch({headless:true,args:['--disable-background-networking']});
try {
 const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',offline:true});
 let external=0,errors=0;
 context.on('request',req=>{if(req.url()!==url)external++});
 await context.route('**/*',r=>r.request().url()===url?r.continue():r.abort());
 const page=await context.newPage();
 page.setDefaultTimeout(4800);
 page.on('pageerror',()=>errors++);
 page.on('console',m=>{if(m.type()==='error')errors++});
 const el=id=>page.locator('#'+id);
 const entries=page.locator('details.task');
 const choose=(id,s)=>el(id).selectOption(String(s));
 const enter=async loc=>{await loc.focus();await page.keyboard.press('Enter')};
 const widths=[320,390,720,1140];
 await page.goto(url);
 const n=await el('lot').locator('option').count();
 assert(n>=2,'No campaigns');
 let total=0;
 for(let i=0;i<n;++i){
   await choose('lot',i);
   const count=await page.evaluate(i=>JSON.parse(document.getElementById('data').textContent)[i].tasks.length,i);
   total+=count;
   assert.equal(await entries.count(),Math.min(count,20));
   await enter(entries.first().locator('summary').first());
   await page.locator('.task .detail').first().waitFor();
   if(i===0)await enter(el('context').locator('summary').first());
   for(const width of widths){
     await page.setViewportSize({width,height:820});
     const good=await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth&&
       [...document.querySelectorAll('input,button,select,summary')].every(e=>{
         const r=e.getBoundingClientRect();return r.width===0||(r.right<=innerWidth+.01&&r.left>=0);
       }));
     assert(good,'Horizontal overflow at '+width+' in '+i);
   }
   if(count>20){
     await enter(el('next'));assert.equal(await entries.count(),Math.min(count-20,20));
     assert(await el('found').evaluate(e=>e===document.activeElement));
     await enter(el('prev'));assert.equal(await entries.count(),20);
   }
 }
 await choose('lot',0);
 if(details){
   const names=await page.evaluate(()=>JSON.parse(document.getElementById('data').textContent).map(a=>a.file));
   for(const [name,flag,words] of [
       ['clones','ui-control-unavailable',['Commande indisponible','Clics de calcul','Fermeture du panneau non confirmée']],
       ['clones-reprise','received',['Miroir','PatchMatch Zernike','Itérations déclarées','Attente · Méthode']],
       ['pixels-webkit','received',['SSIM · travail déclaré','Mixte','SSIM · moteur du rapport','WebGPU','pixels du canevas']],
       ['retour','destination-refused',['Destination refusée avant envoi','Étape interrompue','destination']],
       ['apres','batch-before-loss',['Lot déclaré','page-closed','2 tentatives']]
   ]){
     const i=names.indexOf(name+'.json.gz');
     assert(i>=0,'Receipt missing '+name);
     await choose('lot',i);
     await choose('flag',flag);assert.equal(await entries.count(),1);
     await enter(entries.first().locator('summary').first());
     await page.locator('.task .detail').first().waitFor();
     const contents=await entries.first().innerText();
     for(const word of words)assert(contents.includes(word),'No '+word+' in '+name);
     await enter(el('clear'));
   }
 }else if(fixture){
   assert.equal(await page.evaluate(()=>Boolean(window.injected)),false);
   assert((await entries.first().innerText()).includes('</script>'));
   await choose('flag','previous-fallback');
   await choose('requested','accelerated');await choose('actual','cpu');
   assert.equal(await entries.count(),0);
   await el('history').check();assert.equal(await entries.count(),1);
   await enter(entries.first().locator('summary').first());
   await page.locator('.task .detail').first().waitFor();
   assert.match(await entries.first().innerText(),/python3 -B -m capture select retour-1.json.gz --step alpha/);
   await enter(el('clear'));assert.equal(await entries.count(),2);
   assert.equal(await el('history').isChecked(),false);
   await el('search').fill('injected');
   assert.equal(await entries.count(),1);
 }else {
   await choose('flag','not-run');assert.equal(await entries.count(),4);
   await choose('requested','accelerated');assert.equal(await entries.count(),4);
   await choose('actual','cpu');assert.equal(await entries.count(),0);
   await enter(el('clear'));assert.equal(await entries.count(),8);
   await el('search').fill('NO-VERIFIED-DISPATCH');assert.equal(await entries.count(),4);
   await enter(entries.first().locator('summary').first());
   await page.locator('.task .detail').first().waitFor();
   assert.match(await entries.first().innerText(),/capture select routes.json.gz --step standard/);
 }
 assert.equal(errors,0);
 assert.equal(external,0);
 console.log(JSON.stringify({reports:n,tasks:total,widths,external,errors}));
}finally{await browser.close()}
