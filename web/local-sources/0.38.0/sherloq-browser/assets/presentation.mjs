// Choose a workspace once, before mounting any panel. This decision does not
// enter the worker profile, allocation, backend or parallelism policies.
function detect({ua='',mobile,shortEdge,longEdge,touch=0,standalone=false,width=0,height=0}={}) {
  const handheld=/\b(?:iPhone|iPod|Windows Phone)\b/i.test(ua);
  const mac=/\bMacintosh\b/i.test(ua);
  const desktop=/\b(?:Windows NT|X11|CrOS)\b/i.test(ua);
  const portrait=width>0 && width<600 && height>width;
  const compact=shortEdge>0 ? shortEdge<600 : portrait;
  const touchPhone=touch>0 && compact;
  // Mobile Safari can report a Mac UA even in a phone-sized viewport.
  // Desktop-site mode can instead expose a virtual viewport wider than
  // either edge of the screen. A landscape phone fits its long edge.
  const wide=width>=960 && (!longEdge || width>longEdge);
  if(!standalone && touchPhone && !handheld && (desktop || (mac && (wide || !width))))
    return {layout:'desktop',reason:'desktop-agent'};
  let phone;
  if(/\biPad\b/i.test(ua))phone=false;
  else if(handheld)phone=true;
  else if(mac)phone=touchPhone;
  else if(desktop)phone=false;
  else if(/\bAndroid\b/i.test(ua))phone=mobile===true || /\bMobile\b/i.test(ua) || (touchPhone && mobile!==false);
  else if(mobile===true || /\b(?:Mobile|Mobi|KaiOS|Opera Mini)\b/i.test(ua))phone=true;
  else phone=touchPhone || (mobile!==false && portrait && (!shortEdge || compact));
  return {layout:phone?'phone':'desktop',reason:'auto'};
}

export function presentation(options={}) {
  if(options.interfaceName==='bureau')return 'desktop';
  if(options.interfaceName==='mobile')return 'phone';
  return detect(options).layout;
}

// Choice of layout is separate from the compute profile.
const valid=value=>value==='mobile'||value==='bureau'?value:null;

export function installed(win) {
  try {
    if(win.navigator.standalone===true || win.matchMedia?.('(display-mode: standalone)').matches)return true;
    return win.parent!==win && (win.parent.navigator.standalone===true ||
      !!win.parent.matchMedia?.('(display-mode: standalone)').matches);
  } catch {return false;}
}
function deviceLayout(win,standalone) {
  const {userAgent:ua,userAgentData,maxTouchPoints:touch}=win.navigator;
  const shortEdge=Math.min(win.screen?.width,win.screen?.height);
  const longEdge=Math.max(win.screen?.width,win.screen?.height);
  const coarse=win.matchMedia?.('(pointer: coarse) and (hover: none)')?.matches;
  let view=win;
  try{if(win.top?.innerWidth)view=win.top;}catch{}
  return detect({ua,standalone,mobile:userAgentData?.mobile,touch:touch || (coarse?1:0),shortEdge,longEdge,
    width:view.innerWidth,height:view.innerHeight});
}

// Only an explicit menu action writes a preference. Legacy keys lacked
// device scope and did not distinguish a preview from a persistent choice.
function storageKey(win) {
  const standalone=installed(win);
  return 'sherloq.presentation.v2.'+(standalone?'standalone.':'browser.')+deviceLayout(win,standalone).layout;
}

export function readLayout(win) {
  try{return valid(win.localStorage.getItem(storageKey(win)));}
  catch{return null;}
}

function parentLayout(win) {
  try {
    if(win.parent!==win)return valid(new URL(win.parent.location.href).searchParams.get('interface'));
  } catch {}
  return null;
}

function requestedLayout(win) {
  const value=new URL(win.location.href).searchParams.get('interface');
  return value==='auto'?'auto':valid(value)||parentLayout(win);
}

export function chooseLayout(win) {
  const standalone=installed(win);
  const device=deviceLayout(win,standalone);
  const explicit=requestedLayout(win);
  if(explicit==='auto')return {...device,standalone};
  const saved=!explicit && device.reason!=='desktop-agent' ? readLayout(win) : null;
  const choice=explicit||saved;
  const layout=choice?presentation({interfaceName:choice}):device.layout;
  return {layout,standalone,reason:explicit?'url':saved?'preference':device.reason};
}

export function layoutMenu({doc,language,busy,notice,closeMenus}) {
  const win=doc.defaultView;
  const entry=doc.querySelector('#import-settings');
  const current=doc.documentElement.dataset.presentation;
  if(!entry||!['phone','desktop'].includes(current))return ()=>{};
  const tr=(fr,en)=>language()==='fr'?fr:en;
  const change=doc.createElement('button'),reset=doc.createElement('button');
  change.type=reset.type='button';
  change.id='switch-presentation';
  reset.id='automatic-presentation';
  const next=current==='phone'?'bureau':'mobile';
  const remember=deviceLayout(win,installed(win)).reason!=='desktop-agent';
  // Consume the navigation parameter. A restored tab must use the current preference.
  const address=new URL(win.location.href);
  if(valid(address.searchParams.get('interface')) && !parentLayout(win)){
    address.searchParams.delete('interface');
    try{win.history.replaceState(win.history.state,'',address.href);}catch{}
  }
  function translate(){
    change.textContent=next==='mobile'?tr('Interface téléphone','Phone layout'):tr('Interface bureau','Desktop layout');
    reset.textContent=tr('Revenir au choix automatique','Restore automatic layout');
    reset.hidden=!valid(requestedLayout(win))&&!(remember&&readLayout(win));
  }
  function apply(value){
    closeMenus();
    const url=new URL(win.location.href);
    let saved=false;
    if(remember){
      try{
        if(value)win.localStorage.setItem(storageKey(win),value);
        else win.localStorage.removeItem(storageKey(win));
        saved=readLayout(win)===value;
      }catch{}
    }
    translate();
    if(busy()){
      notice(saved?tr('Le changement prendra effet à la prochaine ouverture.','The layout will change on the next launch.'):
        tr('Fermez les documents avant de changer d’interface.','Close open documents before switching layouts.'));
      return;
    }
    if(value)url.searchParams.set('interface',value);
    else if(parentLayout(win) || !saved)url.searchParams.set('interface','auto');
    else url.searchParams.delete('interface');
    const hash=new URLSearchParams(url.hash.slice(1));
    const lang=language();
    if((lang==='fr'||lang==='en') && hash.get('lang')!==lang){
      hash.set('lang',lang);
      url.hash=hash.toString();
    }
    if(url.search===new URL(win.location.href).search){
      if(url.href!==win.location.href)win.history.replaceState(win.history.state,'',url.href);
      win.location.reload();
    }
    else win.location.replace(url.href);
  }
  change.onclick=()=>apply(next);
  reset.onclick=()=>apply(null);
  entry.after(change,reset);
  translate();
  return translate;
}
