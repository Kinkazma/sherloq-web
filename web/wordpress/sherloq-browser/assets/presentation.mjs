// Choose a workspace once, before mounting any panel. This decision does not
// enter the worker profile, allocation, backend or parallelism policies.
export function presentation({ua='',mobile,interfaceName,shortEdge,touch=0,standalone=false}={}) {
  if(interfaceName==='bureau')return 'desktop';
  if(interfaceName==='mobile')return 'phone';
  // A standalone app doesn’t offer the browser's desktop-site command.
  if(standalone && !/\biPad\b/i.test(ua) &&
     (/\b(?:iPhone|iPod)\b/i.test(ua)||(touch>0&&shortEdge>0&&shortEdge<600)))return 'phone';
  // A desktop request can still expose touch, a small physical screen and a
  // coarse pointer. None of these overrides an explicit desktop identity.
  if(/\b(?:Macintosh|Windows NT|X11|CrOS)\b/i.test(ua)&&!/\bWindows Phone\b/i.test(ua))
    return 'desktop';
  if(/\biPad\b/i.test(ua)||mobile===false)return 'desktop';
  if(/\b(?:iPhone|iPod|Windows Phone)\b/i.test(ua))return 'phone';
  if(/\bAndroid\b/i.test(ua))return mobile===true||/\bMobile\b/i.test(ua)?'phone':'desktop';
  if(mobile===true)return 'phone';
  if(/\bMobile\b/i.test(ua)&&touch>0&&shortEdge>0&&shortEdge<600)return 'phone';
  return 'desktop';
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
const storageKey=win=>'sherloq.presentation.'+(installed(win)?'standalone':'browser');

export function readLayout(win) {
  try{return valid(win.localStorage.getItem(storageKey(win)));}
  catch{return null;}
}

// Determine the default independently of the saved choice and viewport size.
// Only a device that normally opens the phone UI has a persistent override.
function deviceLayout(win,standalone) {
  const {userAgent:ua,userAgentData,maxTouchPoints:touch}=win.navigator;
  const shortEdge=Math.min(win.screen.width,win.screen.height);
  const layout=presentation({ua,standalone,mobile:userAgentData?.mobile,touch,shortEdge});
  const desktopAgent=!standalone && /\b(?:Macintosh|Windows NT|X11|CrOS)\b/i.test(ua)
    && touch>0 && shortEdge<600;
  return {layout,reason:desktopAgent?'desktop-agent':'auto'};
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
  const saved=!explicit && device.layout==='phone' ? readLayout(win) : null;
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
  const remember=deviceLayout(win,installed(win)).layout==='phone';
  // A desktop preview must not turn a restored tab into a phone at startup.
  const address=new URL(win.location.href);
  if(!remember && current==='phone' && address.searchParams.get('interface')==='mobile' && !parentLayout(win)){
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
    if(url.href===win.location.href)win.location.reload();
    else win.location.replace(url.href);
  }
  change.onclick=()=>apply(next);
  reset.onclick=()=>apply(null);
  entry.after(change,reset);
  translate();
  return translate;
}
