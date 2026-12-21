import {desktopAddress} from './presentation.mjs?v=0.36.0'
const $=q=>document.querySelector(q),icons={
grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
settings:'M3 7h3m5 0h10M3 17h10m5 0h3 M11 7a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0 M18 17a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0',
search:'M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0 M15 15l6 6',
photo:'M3 4H21V20H3Z M3 17L9 11L14 16L17 13L21 17 M16 8a1.5 1.5 0 1 1-3 0a1.5 1.5 0 1 1 3 0',
layers:'M2 7L12 2L22 7L12 12Z M2 12L12 17L22 12 M2 17L12 22L22 17',
compare:'M12 2V22 M9 5H3V19H9 M15 5H21V19H15Z',
full:'M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15',
minus:'M5 12H19',plus:'M5 12H19 M12 5V19',next:'M9 5L16 12L9 19',hand:'M8 13V5a1.5 1.5 0 0 1 3 0v7V9a1.5 1.5 0 0 1 3 0v3-2a1.5 1.5 0 0 1 3 0v3-1a1.5 1.5 0 0 1 3 0v4q0 6-6 6h-2q-3 0-5-3l-4-6q1-2 3-1l2 2 M4 7a5.5 5.5 0 0 1 11-2',check:'M4 13L9 18L20 6',close:'M5 5L19 19M5 19L19 5'}
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[k]+'"/></svg>'
Object.assign(icons,{
 menu:'M3 5h18M3 12h18M3 19h18',back:'M15 5l-7 7 7 7',save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 folder:'M2 5h8l2 3h10v12H2z',batch:'M3 3h14v14H3z M7 21h14V7 M6 7h8M6 10h8M6 13h5',
 star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',info:'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M12 11v6M12 7v.2',
 resume:'M5 5a10 10 0 1 1-2 10M5 1v6h6M12 7v5l4 2'})
const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n}
function button(name,image,fn){
 const b=el('button','ph-btn');b.type='button'
 if(image)b.innerHTML=icon(image)
 if(name)b.append(el('span','',name))
 b.onclick=fn;return b
}
const normalize=s=>s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g,'')
export function mountPhone(api){
 const {state}=api,app=$('#workspace-app'),head=app.querySelector('.app-toolbar')
 const drawer=el('div','ph-drawer'),nav=el('nav','ph-nav'),title=el('div','ph-title'),tools=$('#tool-tree')
 const tr=(fr,en)=>state.language==='en'?en:fr
 const tabs=$('#workspace-tabs'),desk=$('#workspace-desk'),fs=$('#fullscreen')
 const active=()=>state.documents.get(state.active)
 let mode='tools',filter='',sort=false,group='',prev,view='',lastLang='',timer
 const installed=new WeakSet()
 const count=button(null,'layers',()=>show('docs'))
 const feedback=el('div','ph-toast')
 feedback.hidden=true;feedback.setAttribute('role','status')
 head.append(title,count,fs);app.append(drawer,nav,feedback)
 function message(text){feedback.textContent=text;feedback.hidden=false;clearTimeout(timer);timer=setTimeout(()=>feedback.hidden=true,6500)}
 function fullIcon(){
   const on=!!(document.fullscreenElement||document.webkitFullscreenElement)
   fs.innerHTML=icon(on?'close':'full')
   fs.setAttribute('aria-label',on?tr('Quitter le plein écran','Exit full screen'):tr('Plein écran','Full screen'))
   fs.setAttribute('aria-pressed',String(on))
 }
 document.addEventListener('fullscreenchange',fullIcon)
 document.addEventListener('webkitfullscreenchange',fullIcon)
 fs.onclick=async()=>{
   const root=document.documentElement
   const req=root.requestFullscreen||root.webkitRequestFullscreen
   const exit=document.exitFullscreen||document.webkitExitFullscreen
   try{
     if(document.fullscreenElement||document.webkitFullscreenElement)await exit.call(document)
     else if(req)await req.call(root,{navigationUI:'hide'})
     else if(navigator.standalone||matchMedia('(display-mode: standalone)').matches)
       message(tr('SHERLOQ est déjà ouvert comme application.','SHERLOQ is already running as an app.'))
     else throw Error()
   }catch{
     message(tr('Le navigateur garde ses barres. Sur iPhone, utilisez Partager → Sur l’écran d’accueil, puis ouvrez SHERLOQ depuis son icône.','Browser bars remain visible. On iPhone, use Share → Add to Home Screen, then launch SHERLOQ from its icon.'))
   }
   fullIcon()
 }
 function command(id,label,key='next',stay=false){
   const native=document.getElementById(id)
   if(!native)return
   const b=button(label||native.textContent.trim()||native.title,key,()=>{if(!stay)show('');native.click()})
   b.disabled=native.disabled;b.dataset.command=id;drawer.append(b)
 }
 function sub(name,key,route){
   const b=button(name,key,()=>show(route));b.insertAdjacentHTML('beforeend',icon('next'));drawer.append(b)
 }
 function back(name){drawer.append(button(name,'back',()=>show('menu')))}
 function show(route){
   if(shelf&&drawer.contains(shelf))$('#toolbox').append(shelf)
   if(drawer.contains(drawerSettings)){head.insertBefore(drawerSettings,title);drawerSettings.open=false}
   mode=route;drawer.replaceChildren();drawer.hidden=!route||route==='settings'
   drawer.className='ph-drawer '+route;drawer.scrollTop=0
   app.dataset.sheet=route
   for(const r of state.documents.values())r.panel?.toggleAttribute('data-sheet',route==='settings')
   const labels=[[tr('Outils','Tools'),'grid','tools'],[tr('Réglages','Controls'),'settings','settings'],['Menu','menu','menu']]
   nav.replaceChildren(...labels.map(([name,k,m])=>{
     const b=button(name,k,()=>show(mode===m?'':m))
     b.setAttribute('aria-pressed',String(m===mode||m==='menu'&&!!mode&&!['settings','tools'].includes(mode)))
     b.disabled=m==='settings'&&!active();b.dataset.route=m;return b
   }))
   if(route==='tools')catalog()
   if(route==='menu'){
    command('open-image',tr('Ouvrir une image ou un PDF','Open image or PDF'),'folder')
    sub(tr('Documents et onglets','Documents and tabs'),'layers','docs')
    sub(tr('Exporter','Export'),'save','export')
    command('batch-open',null,'batch')
    sub(tr('Paramètres','Preferences'),'settings','prefs')
    sub(tr('Sessions et réglages','Sessions and settings'),'resume','session')
    if($('#tutorials-menu'))sub(tr('Tutoriels','Tutorials'),'info','lessons')
    command('loupe-settings',tr('Loupe','Magnifier'),'search')
    command('language-toggle',tr('English','Français'),'menu',true)
    command('theme-toggle',tr('Changer de thème','Change theme'),'photo',true)
    const desktop=button(tr('Version bureau · nouvel onglet','Desktop version · new tab'),'layers',()=>{
      window.open(desktopAddress(location.href,state.language),'_blank','noopener')
    })
    desktop.dataset.presentation='desktop'
    drawer.append(desktop)
    if($('#home'))command('home',tr('Accueil','Home'),'back')
   }
   if(route==='docs'){
    back(tr('Documents et onglets','Documents and tabs'))
    for(const [id,r] of state.documents){
      const row=el('div','ph-doc')
      const b=button(r.element.querySelector('.window-name').textContent,id===state.active?'check':'photo',()=>{api.selectDocument(id);show('')})
      const close=button(null,'close',()=>r.element.querySelector('.window-close').click());close.setAttribute('aria-label',tr('Fermer','Close'))
      row.append(b,close);drawer.append(row)
    }
    for(const n of ['show-original','layout-tabs','layout-tile','layout-cascade','close-all'])command(n,null,'layers')
   }
   if(route==='export'||route==='session'){
    back(route==='export'?tr('Exporter','Export'):tr('Sessions et réglages','Sessions and settings'))
    const all=[...$('#file-menu').querySelectorAll('button')]
    if(route==='export'){
      for(const b of all)if(!['open-file-menu','show-original','restore-session','save-session','export-session-log'].includes(b.id)){
        const act=button(b.textContent,'save',()=>{show('');b.click()});act.disabled=b.disabled;drawer.append(act)
      }
      command('quick-export-settings',null,'settings');if(shelf)drawer.prepend(shelf)
    }else{
      for(const k of ['save-session','restore-session','export-settings','import-settings','export-session-log'])command(k,null,'resume')
    }
   }
   if(route==='lessons'){
     back(tr('Tutoriels','Tutorials'))
     const lessons=$('#tutorials-menu')
     lessons.open=true;lessons.open=false
     for(const b of lessons.querySelectorAll('.tutorial-menu-lessons button'))drawer.append(button(b.textContent,'photo',()=>{show('settings');b.click()}))
   }
   if(route==='prefs'){
     back(tr('Paramètres','Preferences'))
     for(const n of ['language-toggle','theme-toggle'])command(n,n==='language-toggle'?tr('English','Français'):tr('Changer de thème','Change theme'),'settings',true)
     const menu=$('#settings-menu')
     menu.open=true
     drawer.append(menu)
   }
   if(route!=='prefs'&&drawerSettings.parentNode!==head){head.insertBefore(drawerSettings,title);drawerSettings.open=false}
   requestAnimationFrame(()=>{if(active()?.kind==='tutorial')active()?.course?.frame?.()})
 }
 const drawerSettings=$('#settings-menu')
 const shelf=$('.download-shelf')
 const saves=button(null,'save',()=>show('export'))
 saves.hidden=true;saves.setAttribute('aria-label',tr('Fichiers prêts','Files ready'))
 head.insertBefore(saves,count)
 if(shelf)new MutationObserver(()=>{
   saves.hidden=shelf.hidden
   saves.setAttribute('aria-label',shelf.getAttribute('aria-label')||tr('Fichiers prêts','Files ready'))
 }).observe(shelf,{attributes:true,attributeFilter:['hidden','aria-label']})
 function catalog(){
   const bar=el('div','ph-search'),input=el('input','')
   bar.innerHTML=icon('search');input.type='search';input.value=filter;input.placeholder=tr('Rechercher un outil','Search tools')
   input.setAttribute('aria-label',input.placeholder);input.enterKeyHint='search'
   const ab=button('A–Z',null,()=>{sort=!sort;list()})
   bar.append(input,ab);const cats=el('div','ph-cats'),rows=el('div','ph-rows')
   drawer.append(bar,cats,rows)
   const groups=[...tools.querySelectorAll('.tool-group')]
   const groupName=g=>g.querySelector('summary').textContent
   if(!groups.some(g=>groupName(g)===group))group=''
   for(const n of ['',...groups.map(groupName)]){
     const b=button(n||tr('Tous','All'),null,()=>{group=n;filter=input.value='';list()});b.dataset.category=n;cats.append(b)
   }
   function list(){
     rows.replaceChildren();ab.setAttribute('aria-pressed',sort)
     for(const b of cats.children)b.setAttribute('aria-pressed',String(b.dataset.category===group))
     const seen=new Set(),entries=[],q=normalize(filter)
     for(const g of [...groups].sort((a,b)=>Number(a===groups[0]&&/Favoris|Favorites/i.test(groupName(a)))-Number(b===groups[0]&&/Favoris|Favorites/i.test(groupName(b))))){
       const name=groupName(g)
       if(!q&&group&&name!==group)continue
       for(const open of g.querySelectorAll('.tool-open')){
         const id=open.dataset.toolId
         if(seen.has(id))continue
         const aliases=id.includes('trufor')?'noiseprint++ 333 confiance confidence':id==='ai.clones.d2prl'?'d2prl forgeryscope cmseg mgcfdn selfdm':id==='tampering.copyMove.sparse'?'sift patchmatch orb akaze brisk aliked xfeat ssg efficientloftr':''
         if(q&&!normalize(open.textContent+' '+name+' '+id+' '+aliases).includes(q))continue
         entries.push({name,open,id});seen.add(id)
       }
     }
     const rank=id=>{const i=['m2.trufor-v3','m2.catnet','ela.classic','tampering.copyMove.sparse','ai.clones.d2prl'].indexOf(id);return i<0?10:i}
     entries.sort((a,b)=>sort?a.open.textContent.localeCompare(b.open.textContent,state.language):rank(a.id)-rank(b.id))
     for(const {open,name,id} of entries){
       const row=el('div','ph-doc'),b=button(open.textContent,null,()=>{filter='';open.click();show(id==='inspection.histogram'?'':'settings')})
       b.dataset.pick=id;b.firstChild.append(el('small','',name))
       const orig=open.nextElementSibling,star=button(orig.textContent,null,()=>orig.click())
       star.setAttribute('aria-label',orig.title);star.setAttribute('aria-pressed',orig.getAttribute('aria-pressed'))
       row.append(b,star);rows.append(row)
     }
     if(!entries.length)rows.append(el('p','',tr('Aucun outil trouvé','No tools found')))
   }
   input.oninput=()=>{filter=input.value;list()};input.onkeydown=e=>{if(e.key==='Enter')input.blur()}
   list();cats.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 function bind(r){
   if(installed.has(r))return
   installed.add(r)
   r.ready.then(()=>{
     const host=r.panel,root=host.shadowRoot
     if(!root||r.closed)return
     const css=el('link','');css.rel='stylesheet';css.href=new URL('./panel-phone.css?v=0.36.0',import.meta.url).href
     css.onload=()=>{r.controller?.fit?.();r.course?.frame?.()}
     root.append(css)
     host.toggleAttribute('data-sheet',mode==='settings')
     const ws=root.querySelector('main.workspace')
     const view=root.getElementById('viewport')
     if(!ws||!view)return
     const sheet=el('div','phone-sheet'),area=ws.querySelector('.image-area')
     if(!area)return
     for(const n of [...ws.children])if(!n.matches('.image-area,.tabs'))sheet.append(n)
     ws.append(sheet)
     if(r.id==='inspection.histogram'){
       const panel=root.querySelector('.local-channel-histogram')
       const controls=panel?.querySelector('.local-histogram-controls')
       const table=panel?.querySelector('.local-histogram-details')
       if(controls&&table){
         host.setAttribute('data-histogram','')
         const stats=el('details','ph-stats')
         stats.append(el('summary','',tr('Statistiques par canal','Channel statistics')),table)
         sheet.prepend(controls,stats)
         const langObserver=new MutationObserver(()=>{
           stats.firstChild.textContent=tr('Statistiques par canal','Channel statistics')
         })
         langObserver.observe(host,{attributes:true,attributeFilter:['lang']})
       }
     }
     // A first report should be readable without closing the settings by hand.
     // Leave the drawer alone if the reader has already begun adjusting it.
     const report=root.getElementById('tool-results')
     if(report&&(/^(file|metadata|ai\.generation)\./.test(r.id)||['jpeg.quality','jpeg.multiple','various.stereogram'].includes(r.id))){
       const ready=new MutationObserver(reveal)
       function reveal(){
         if(report.hidden||!report.childElementCount)return
         ready.disconnect()
         if(active()===r&&mode==='settings'&&!sheet.scrollTop&&!sheet.matches(':focus-within'))show('')
       }
       ready.observe(report,{attributes:true,attributeFilter:['hidden'],childList:true})
       reveal()
     }
     if(r.id==='file.hex'&&report){
       // Only translate the navigation and captions, never the byte content.
       function localizeHex(){
         if(!report.querySelector('.hex-table'))return
         const text=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value}
         const [prev,next]=report.querySelectorAll('.row button')
         text(prev,tr('← Page précédente','← Previous page'))
         text(next,tr('Page suivante →','Next page →'))
         const count=report.querySelector('.row span')
         if(count)text(count,count.textContent.replace(/ (?:bytes|octets)$/,tr(' octets',' bytes')))
         text(report.querySelector(':scope > p'),tr('Les octets saisis seront enregistrés dans une copie du fichier. L’original reste intact.','Edits are saved to a copy. The original file stays unchanged.'))
         for(const byte of report.querySelectorAll('.hex-table input[data-offset]'))byte.setAttribute('aria-label',tr('Octet ','Byte ')+byte.dataset.offset)
         const commands=sheet.querySelectorAll('.tool-exports button')
         text(commands[0],tr('Enregistrer la copie modifiée','Save edited copy'))
         text(commands[1],tr('Annuler les modifications','Undo edits'))
       }
       new MutationObserver(localizeHex).observe(report,{childList:true})
       new MutationObserver(localizeHex).observe(host,{attributes:true,attributeFilter:['lang']})
       localizeHex()
     }
     if(r.id==='analysis.complete'||r.id==='analysis.clones'){
       const pause=root.getElementById('automatic-pause')
       const resume=root.getElementById('automatic-resume')
       const progress=root.querySelector('.automatic-progress')
       const actions=el('div','ph-execution')
       actions.append(pause,resume)
       sheet.prepend(actions)
       // Keep the original progress list in one scroll area and within thumb reach.
       if(progress){
         actions.append(progress)
         const groups=root.getElementById('automatic-groups')
         const warning=button('','info',()=>{
           progress.open=true
           groups.querySelector('[data-state=failed]')?.scrollIntoView({block:'nearest'})
         })
         warning.hidden=true
         warning.classList.add('ph-groups-failed')
         actions.after(warning)
         function updateFailures(){
           const failures=Array.from(groups.querySelectorAll('[data-state=failed]'))
           warning.hidden=!failures.length
           if(!failures.length)return
           const msg=failures.map(n=>n.dataset.method+(n.dataset.error==='MEMORY_LIMIT'?tr(' · mémoire insuffisante',' · insufficient memory'):tr(' · échec',' · failed'))).join(' / ')
           const caption=warning.querySelector('span')
           if(!caption)warning.append(el('span','',msg))
           else if(caption.textContent!==msg)caption.textContent=msg
         }
         new MutationObserver(updateFailures).observe(groups,{childList:true})
         updateFailures()
       }
     }
     if(r.id==='noise.prnu'){
       const training=sheet.querySelector('[data-attachment=training]')
       if(training){
         const note=el('small','ph-training')
         function updateHint(){
           note.textContent=tr('Au moins deux JPEG du même appareil, distincts de la photo examinée.','At least two JPEGs from the same camera, excluding the photo being examined.')
         }
         updateHint()
         training.after(note)
         new MutationObserver(updateHint).observe(host,{attributes:true,attributeFilter:['lang']})
       }
     }
     const evaluation=root.querySelector('.dtd-evaluation-popup')
     if(evaluation){
       const close=button(null,'close',()=>evaluation.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:false})))
       close.classList.add('ph-dismiss')
       function ensureClose(){
         if(evaluation.hidden)return
         close.setAttribute('aria-label',tr('Fermer','Close'))
         if(!evaluation.contains(close))evaluation.prepend(close)
       }
       new MutationObserver(ensureClose).observe(evaluation,{childList:true,attributes:true,attributeFilter:['hidden']})
       ensureClose()
     }
     if(r.id==='colors.pca'||r.id==='colors.plots'){
       const result=root.getElementById('tool-results')
       const dock=el('div','ph-cloud')
       sheet.prepend(dock)
       function dockControls(){
         const panel=result.querySelector('.pca-cloud-controls')
         if(panel){dock.replaceChildren(panel);sheet.scrollTop=0}
         dock.hidden=result.hidden||!result.querySelector('.pca-cloud-panel')
       }
       if(result){
         new MutationObserver(dockControls).observe(result,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']})
         dockControls()
       }
     }
     const layer=root.getElementById('tool-layer')
     if(layer&&!r.id.startsWith('m2.trufor')){
       // Keep the tool's own result selector as the only source of selection.
       const bar=el('div','ph-layers')
       const picker=el('select','')
       const previous=button(null,'back',()=>step(-1))
       const next=button(null,'next',()=>step(1))
       const names={
         'maskSurfaces.mask_f':['Grilles étrangères','Foreign grids'],
         'maskSurfaces.mask_f_reg':['Grilles étrangères · régions','Foreign grids · regions'],
         'maskSurfaces.mask_m':['Grilles manquantes','Missing grids'],
         'maskSurfaces.mask_m_reg':['Grilles manquantes · régions','Missing grids · regions'],
         'rgbSurfaces.probability0':['Probabilité · 1','Probability · 1'],
         'maskSurfaces.valid':['Validité · surface','Validity · surface'],
         'maskSurfaces.decisions':['Décisions · surface','Decisions · surface'],
         'masks.valid':['Validité · masque','Validity · mask'],
         'masks.decisions':['Décisions · masque','Decisions · mask'],
         'maskSurfaces.candidates':['Pixels candidats','Candidate pixels'],
         'flagSurfaces.channels':['Canaux signalés','Flagged channels'],
         'rgbSurfaces.high':['Hautes fréquences','High frequencies'],
         'rgbSurfaces.low':['Basses fréquences','Low frequencies'],
         'rgbSurfaces.magnitude':['Amplitude','Magnitude'],
         'rgbSurfaces.phase':['Phase','Phase'],
         'maskSurfaces.minimum':['Masque des minima','Minimum mask'],
         'maskSurfaces.maximum':['Masque des maxima','Maximum mask'],
         'maskSurfaces.plane':['Masque du plan de bits','Bit plane mask']
       }
       function name(o){return names[o.text]?tr(...names[o.text]):o.text}
       function choose(i){
         const o=layer.options[i]
         if(!o||o.disabled||layer.disabled)return
         layer.selectedIndex=i
         layer.dispatchEvent(new Event('change',{bubbles:true}))
       }
       function step(direction){
         for(let i=layer.selectedIndex+direction;layer.options[i];i+=direction){
           if(!layer.options[i].disabled)return choose(i)
         }
       }
       picker.onchange=()=>choose(picker.selectedIndex)
       const label=el('label','ph-layer-label')
       const value=el('span','ph-layer-value')
       label.append(value,picker)
       bar.append(previous,label,next)
       sheet.prepend(bar)
       function sync(){
         const active=!layer.hidden&&layer.options.length>1
         bar.hidden=!active
         layer.classList.toggle('phone-native-layer',active)
         if(!active)return
         const options=Array.from(layer.options)
         const i=layer.selectedIndex
         previous.setAttribute('aria-label',tr('Vue précédente','Previous view'))
         next.setAttribute('aria-label',tr('Vue suivante','Next view'))
         previous.disabled=layer.disabled||!options.slice(0,i).some(o=>!o.disabled)
         next.disabled=layer.disabled||!options.slice(i+1).some(o=>!o.disabled)
         picker.setAttribute('aria-label',tr('Affichage','Display'))
         picker.disabled=layer.disabled
         if(options.length!==picker.length||options.some((o,j)=>name(o)!==picker.options[j].text||o.disabled!==picker.options[j].disabled)){
           picker.replaceChildren(...options.map(o=>Object.assign(new Option(name(o),o.value),{disabled:o.disabled})))
         }
         picker.selectedIndex=i
         const text=i<0?tr('Affichage','Display'):name(options[i])
         if(value.textContent!==text)value.textContent=text
       }
       layer.addEventListener('change',sync)
       new MutationObserver(sync).observe(layer,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','disabled','selected']})
       new MutationObserver(sync).observe(host,{attributes:true,attributeFilter:['lang','data-sheet']})
       sync()
     }
     if(layer&&r.id.startsWith('m2.trufor')){
       const choices=el('div','phone-views')
       const sync=()=>{
         const showLayer=!layer.hidden&&layer.options.length>1
         choices.hidden=!showLayer;layer.classList.toggle('phone-native-layer',showLayer)
         if(!showLayer)return
         const label=el('small','',tr('Affichage','Display'))
         choices.replaceChildren(label,...Array.from(layer.options,(o,i)=>{
           const b=button(o.text,i===layer.selectedIndex?'check':null,()=>{
             if(layer.disabled||o.disabled)return
             layer.selectedIndex=i
             layer.dispatchEvent(new Event('change',{bubbles:true}))
             sync()
           })
           b.disabled=layer.disabled||o.disabled
           b.setAttribute('aria-pressed',String(i===layer.selectedIndex))
           b.dataset.layer=o.value
           return b
         }))
       }
       sheet.prepend(choices)
       new MutationObserver(sync).observe(layer,{childList:true,attributes:true,subtree:true,attributeFilter:['hidden','disabled','selected']})
       layer.addEventListener('change',sync);sync()
     }
     function wide(){
       for(const select of sheet.querySelectorAll('label:not(.ph-layer-label) select')){
         const label=select.closest('label')
         if(select.closest('[hidden]')||label.querySelectorAll('select,input').length!==1)continue
         const value=select.selectedOptions[0]?.textContent||''
         label.classList.toggle('ph-long',value.length>24)
         if(value.length>24)label.dataset.value=value
       }
     }
     sheet.addEventListener('change',()=>requestAnimationFrame(wide))
     new MutationObserver(wide).observe(sheet,{childList:true,subtree:true})
     wide()
     if(r.kind==='tutorial'){
       host.setAttribute('data-lesson','')
       const dock=()=>{
         const lesson=root.querySelector('.ela-course')
         if(lesson&&lesson.parentNode!==ws){sheet.before(lesson);r.controller?.fit?.()}
       }
       dock()
       new MutationObserver(dock).observe(view.parentNode,{childList:true})
       const observe=new MutationObserver(()=>{
         const target=root.querySelector('.ela-course-target')
         if(active()!==r||!target||!sheet.contains(target))return
         if(mode!=='settings'&&!mode)show('settings')
         target.scrollIntoView({block:'nearest',inline:'nearest'})
       })
       observe.observe(sheet,{subtree:true,attributes:true,attributeFilter:['class']})
     }
     let hold,last=0,owner,point
     const fingers=new Set()
     function stop(){clearTimeout(hold);if(owner){owner.setCompareOriginal?.(false);owner=null}}
     view.addEventListener('contextmenu',e=>{if(e.pointerType==='touch'||fingers.size)e.preventDefault()})
     view.addEventListener('pointerdown',e=>{
       if(e.button!==0||view.classList.contains('drawing')||e.target.closest('button,input,select,textarea,a,#tool-results'))return
       fingers.add(e.pointerId);stop()
       if(fingers.size>1){point=null;last=0;return}
       point=[e.clientX,e.clientY]
       hold=setTimeout(()=>{if(active()===r&&point&&fingers.size===1){owner=r.course??r.controller;owner?.setCompareOriginal?.(true);point=null}},300)
     },true)
     view.addEventListener('pointermove',e=>{if(point&&Math.hypot(e.clientX-point[0],e.clientY-point[1])>9){stop();point=null}},true)
     for(const ev of ['pointerup','pointercancel','lostpointercapture'])view.addEventListener(ev,e=>{
       if(!fingers.delete(e.pointerId))return
       if(point&&ev==='pointerup'&&e.pointerType==='touch'){
         if(last&&e.timeStamp-last.t<320&&Math.hypot(e.clientX-last.x,e.clientY-last.y)<32){r.controller?.fit();last=0}
         else last={t:e.timeStamp,x:e.clientX,y:e.clientY}
       }
       stop();point=null
     },true)
     host.phStop=()=>{stop();fingers.clear();point=null}
   }).catch(()=>{})
 }
 function update(){
   const r=active(),language=state.language
   for(const rec of state.documents.values())bind(rec)
   if(r!==prev){
     prev?.panel?.phStop?.()
     prev=r
     show(!r?'tools':r.kind==='pdf'||r.id==='inspection.histogram'?'':r.id==='original'?'tools':'settings')
   }
   if(lastLang!==language){lastLang=language;show(mode);fullIcon()}
   title.textContent=r?.element.querySelector('.window-name')?.textContent||''
   count.setAttribute('aria-label',tr('Onglets','Tabs')+' · '+state.documents.size)
   count.hidden=!r;count.dataset.count=state.documents.size
   if(mode==='docs')show('docs')
   if(r)tabs.querySelector('.selected')?.scrollIntoView({inline:'nearest',block:'nearest'})
 }
 new MutationObserver(update).observe(tabs,{childList:true})
 new MutationObserver(()=>{if(mode==='tools')show('tools')}).observe(tools,{childList:true})
 new MutationObserver(update).observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
 drawerSettings.addEventListener('toggle',()=>{if(mode==='prefs'&&!drawerSettings.open)drawerSettings.open=true})
 function paint(){document.querySelector('meta[name=theme-color]').content=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()}
 new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']})
 document.addEventListener('visibilitychange',()=>{if(document.hidden)active()?.panel?.phStop?.()})
 window.addEventListener('blur',()=>active()?.panel?.phStop?.())
 function batchSearch(){
   const panel=document.querySelector('.batch-dialog[open] [data-batch-step="2"]')
   if(!panel||panel.querySelector('.ph-batch-search'))return
   const input=el('input','ph-batch-search')
   input.type='search';input.placeholder=tr('Rechercher une analyse','Search analyses')
   input.setAttribute('aria-label',input.placeholder)
   input.oninput=()=>{
     const q=normalize(input.value)
     for(const g of panel.querySelectorAll('.batch-tool-group')){
       let count=0
       for(const row of g.querySelectorAll('.batch-tool')){
         row.hidden=!normalize(row.querySelector('.batch-tool-title')?.textContent||'').includes(q)
         if(!row.hidden)count++
       }
       g.hidden=!count
       if(q&&count)g.open=true
     }
   }
   panel.prepend(input)
 }
 new MutationObserver(batchSearch).observe(document.body,{attributes:true,subtree:true,attributeFilter:['open']})
 show('tools');update();paint()
}
