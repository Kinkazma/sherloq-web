// Empty, disposable French workspace on the isolated qualification server.
// The plan is owned by the driver. The page sees observation names and fixed selectors only.
const schema='sherloq.chrome-ui/1',scenario='chrome-ui';
const digest='#tool-tree [data-tool-id="file.digest"]';
const group='#tool-tree details:has([data-tool-id="file.digest"]) > summary';
const popup='#settings-menu .eq-select-options [role="option"]';
const controls={
  profile:['compute-profile','computeProfile',['maximum','aggressive']],
  navigation:['navigation-mode','navigationMode',['auto','mouse','trackpad']],
  organization:['tool-organization','organization',['historical','families']]
};
const defaults={language:'fr',theme:'dark',layout:'tabs',toolsVisible:true,profile:'maximum',
  navigation:'auto',organization:'historical',highlight:false,sliders:true,favorite:false};
const plan=[];
function add(step,kind,selector,values,key,index){
  plan.push({step,selector,index,values,read:{kind,key,control:controls[key]}});
}
add('start','initial',null,{...defaults,empty:true,welcome:true});
add('file-open','file','#file-menu > summary',{open:true,openEnabled:true,restoreEnabled:true,originalHidden:true,
  saveEnabled:false,quickEnabled:false,imageEnabled:false,tabsEnabled:false,reportEnabled:false,
  fitEnabled:false,zoomInEnabled:false,zoomOutEnabled:false});
add('file-close','menu','#file-menu > summary',{open:false},'file-menu');
for(const lang of ['en','fr'])add('language-'+lang,'language','#language-toggle',
  {state:lang,html:lang,saved:lang,next:lang==='fr'?'en':'fr',file:lang,settings:lang,digest:lang});
for(const theme of ['light','dark'])add('theme-'+theme,'theme','#theme-toggle',
  {theme,scheme:theme,saved:theme});
for(const mode of ['tile','cascade','tabs'])add('layout-'+mode,'layout','#layout-'+mode,
  {state:mode,desk:mode,saved:mode,tile:mode==='tile',cascade:mode==='cascade',tabs:mode==='tabs'});
for(const on of [false,true])add(on?'tools-show':'tools-hide','tools','#toggle-tools',
  {state:on,pressed:on,hidden:!on,visible:on,saved:on});
// A descendant of a closed details can still expose a layout box and inherited
// visibility. Preserve this observation separately from visibility and hit testing.
const bool=v=>typeof v==='boolean';
const native=expected=>v=>v===expected||v===null;
add('digest-open','group',group,{open:true,digestVisible:true,digestNative:native(true),digestHit:true});
for(const on of [true,false])add(on?'favorite-add':'favorite-remove','favorite',digest+' + .tool-star',
  {favorite:on,rows:on?2:1,pressed:on?2:0,unpressed:on?0:1,inFavorites:on,saved:on},undefined,'last');
add('digest-close','group',group,{open:false,digestVisible:bool,digestNative:native(false),digestHit:false});
add('settings-open','menu','#settings-menu > summary',{open:true},'settings-menu');
for(const [key,[id,,options]] of Object.entries(controls)){
  let previous=options[0];
  for(let turn=1;turn<=options.length;turn++){
    const index=turn%options.length,value=options[index];
    add(key+'-'+value+'-open','popup','#'+id,
      {expanded:true,visible:true,linked:true,options:options.length,labels:true,current:previous,selected:previous},key);
    add(key+'-'+value,'choice',popup,
      {closed:true,current:value,saved:value,...(key==='organization'?{digestGroup:value}:{})},key,index);
    previous=value;
  }
}
for(const on of [false,true])add(on?'sliders-on':'sliders-off','checkbox','#all-sliders',
  {checked:on,saved:on},'sliders');
for(const on of [true,false])add(on?'highlight-on':'highlight-off','checkbox','#highlight-tools',
  {checked:on,saved:on,highlightClass:on},'highlight');
add('settings-close','menu','#settings-menu > summary',{open:false},'settings-menu');
add('finish','final',null,{...defaults,empty:true,welcome:true,fileOpen:false,settingsOpen:false,
  popupOpen:false,savedDefaults:true});

const shape=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function matching(fact,{step,values}){
  const keys=Object.keys(values);
  return shape(fact,['step','values'])&&fact.step===step&&shape(fact.values,keys)&&
    keys.every(k=>typeof values[k]==='function'?values[k](fact.values[k]):fact.values[k]===values[k]);
}
export function verifyChromeUi(doc){
  try{
    return !!(shape(doc,['schema','scenario','status','reason','step','facts'])&&doc.schema===schema&&
      doc.scenario===scenario&&doc.status==='passed'&&doc.reason===null&&doc.step==='finish'&&
      Array.isArray(doc.facts)&&doc.facts.length===plan.length&&plan.every((p,i)=>matching(doc.facts[i],p)));
  }catch{return false}
}

// Serialized by Playwright. No unfiltered preference object, text, URL, file or exception leaves the page.
function observe({kind,key,control}){
  if(self!==top||!/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(location.href))return null;
  const state=globalThis.labWorkspace?.state;
  if(!state)return null;
  const by=id=>document.getElementById(id);
  const known=(v,...allowed)=>allowed.includes(v)?v:null;
  const flag=v=>typeof v==='boolean'?v:null;
  const lang=v=>known(v,'fr','en'),theme=v=>known(v,'dark','light'),layout=v=>known(v,'tabs','tile','cascade');
  const app=by('workspace-app'),html=document.documentElement;
  const menu=id=>flag(by(id)?.open);
  const visible=node=>!!node&&!node.hidden&&node.getClientRects().length>0&&
    getComputedStyle(node).visibility==='visible';
  const pressed=node=>{
    const value=node?.getAttribute('aria-pressed');
    return value==='true'?true:value==='false'?false:null;
  };
  const enabled=id=>by(id)?!by(id).disabled:null;
  const rows=[...document.querySelectorAll('#tool-tree [data-tool-id="file.digest"]')];
  const digest=rows.at(-1),group=digest?.closest('details');
  const label=(node,fr,en)=>node?.textContent===fr?'fr':node?.textContent===en?'en':null;
  let saved={};
  try{saved=JSON.parse(localStorage.getItem('sherloq.workspace.preferences'))??{}}catch{}
  const favorite=()=>flag(state.favorites?.has('file.digest'));
  const savedFav=()=>Array.isArray(saved.favorites)?saved.favorites.includes('file.digest'):null;
  const options=()=>document.querySelector('#settings-menu .eq-select-options');
  switch(kind){
    case 'initial':
    case 'final':{
      const data={empty:state.documents?.size===0,welcome:visible(by('welcome')),language:lang(state.language),
        theme:theme(html.dataset.theme),layout:layout(state.layout),toolsVisible:flag(state.toolsVisible),
        profile:known(by('compute-profile')?.value,'maximum','aggressive'),
        navigation:known(by('navigation-mode')?.value,'auto','mouse','trackpad'),
        organization:known(by('tool-organization')?.value,'historical','families'),
        sliders:flag(by('all-sliders')?.checked),highlight:flag(by('highlight-tools')?.checked),favorite:favorite()};
      if(kind==='final')Object.assign(data,{fileOpen:menu('file-menu'),settingsOpen:menu('settings-menu'),
        popupOpen:!!options(),savedDefaults:saved.language==='fr'&&saved.theme==='dark'&&saved.layout==='tabs'&&
        saved.toolsVisible===true&&saved.computeProfile==='maximum'&&saved.navigationMode==='auto'&&
        saved.organization==='historical'&&saved.highlight===false&&saved.allSliders===true&&savedFav()===false});
      return data;
    }
    case 'file':return {open:menu('file-menu'),openEnabled:enabled('open-file-menu'),restoreEnabled:enabled('restore-session'),
      originalHidden:flag(by('show-original')?.hidden),saveEnabled:enabled('save-session'),quickEnabled:enabled('quick-export-image'),
      imageEnabled:enabled('export-image'),tabsEnabled:enabled('export-all-tabs'),reportEnabled:enabled('export-report'),
      fitEnabled:enabled('fit'),zoomInEnabled:enabled('zoom-in'),zoomOutEnabled:enabled('zoom-out')};
    case 'menu':return {open:menu(key)};
    case 'language':return {state:lang(state.language),html:lang(html.lang),saved:lang(saved.language),
      next:label(by('language-toggle'),'FR','EN'),file:label(by('file-menu')?.querySelector('summary'),'Fichier','File'),
      settings:label(by('settings-menu')?.querySelector('summary'),'Réglages','Settings'),
      digest:label(digest,'Empreintes du fichier','File Digest')};
    case 'theme':return {theme:theme(html.dataset.theme),scheme:theme(getComputedStyle(html).colorScheme),saved:theme(saved.theme)};
    case 'layout':return {state:layout(state.layout),desk:layout(by('workspace-desk')?.dataset.layout),saved:layout(saved.layout),
      tile:pressed(by('layout-tile')),cascade:pressed(by('layout-cascade')),tabs:pressed(by('layout-tabs'))};
    case 'tools':return {state:flag(state.toolsVisible),pressed:pressed(by('toggle-tools')),
      hidden:flag(app?.classList.contains('tools-hidden')),visible:visible(by('toolbox')),saved:flag(saved.toolsVisible)};
    case 'group':{
      const digestNative=typeof digest?.checkVisibility==='function'?
        flag(digest.checkVisibility({visibilityProperty:true,opacityProperty:true})):null;
      const box=digest?.getBoundingClientRect();
      const pointed=box?.width>0&&box.height>0?
        document.elementFromPoint(box.left+box.width/2,box.top+box.height/2):null;
      return {open:flag(group?.open),digestVisible:visible(digest),digestNative,
        digestHit:digest?!!pointed&&digest.contains(pointed):null};
    }
    case 'favorite':{
      const stars=rows.map(node=>pressed(node.nextElementSibling));
      return {favorite:favorite(),rows:rows.length,pressed:stars.filter(x=>x===true).length,
        unpressed:stars.filter(x=>x===false).length,saved:savedFav(),
        inFavorites:rows.some(node=>node.closest('details')?.querySelector('summary')?.textContent==='Favoris')};
    }
    case 'popup':
    case 'choice':{
      const [id,pref,allowed]=control,select=by(id),current=known(select?.value,...allowed);
      const expanded=select?.getAttribute('aria-expanded')==='true',list=options();
      if(kind==='choice'){
        const data={current,saved:known(saved[pref],...allowed),closed:!expanded&&!list};
        if(key==='organization'){
          const caption=group?.querySelector('summary')?.textContent;
          data.digestGroup=caption==='Général'?'historical':caption==='Fichier et provenance'?'families':null;
        }
        return data;
      }
      const buttons=[...list?.querySelectorAll('[role="option"]')??[]];
      const selected=buttons.filter(b=>b.getAttribute('aria-selected')==='true');
      const parent=list?.closest('.eq-select-popover');
      return {expanded,visible:visible(list),linked:!!parent?.id&&select?.getAttribute('aria-controls')===parent.id,
        current,options:buttons.length,selected:selected.length===1?allowed[buttons.indexOf(selected[0])]??null:null,
        labels:buttons.length===allowed.length&&buttons.every((b,i)=>!b.disabled&&!!b.textContent&&
          b.textContent===select?.options[i]?.label&&select.options[i].value===allowed[i])};
    }
    case 'checkbox':return key==='sliders'?{checked:flag(by('all-sliders')?.checked),saved:flag(saved.allSliders)}:
      {checked:flag(by('highlight-tools')?.checked),saved:flag(saved.highlight),
        highlightClass:flag(app?.classList.contains('highlight-new-features'))};
  }
  return null;
}

export async function chromeUi(page,note=async()=>{},{recordOnly=false}={}){
  const doc={schema,scenario,status:'failed',reason:null,step:'start',facts:[]};
  const until=Date.now()+45000;
  let phase='address';
  try{
    if(!/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(page.url()))
      return {...doc,status:'excluded',reason:'not-local'};
    for(const action of plan){
      const {step,selector,index,read}=action;doc.step=step;
      if(Date.now()>=until)return {...doc,reason:'deadline'};
      if(selector){
        phase='click';
        const locator=page.locator(selector);
        const target=index==='last'?locator.last():Number.isInteger(index)?locator.nth(index):locator;
        await target.click({timeout:Math.max(1,Math.min(until-Date.now(),4000))});
      }
      phase='observe';
      const values=await page.evaluate(observe,read);
      if(!values)return {...doc,reason:'unavailable'};
      doc.facts.push({step,values});
      await note(step,values);
      if(step==='start'&&(!values.empty||values.language!=='fr'))
        return {...doc,status:'excluded',reason:'precondition'};
    }
    doc.status='passed';
    if(!recordOnly&&!verifyChromeUi(doc)){doc.status='failed';doc.reason='observations'}
  }catch{doc.reason=phase}
  return doc;
}
