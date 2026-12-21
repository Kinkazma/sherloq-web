import {presentation} from './presentation.mjs?v=0.36.0';

const page=new URL(location.href);
const choice=presentation({ua:navigator.userAgent,mobile:navigator.userAgentData?.mobile,
  interfaceName:page.searchParams.get('interface'),touch:navigator.maxTouchPoints,
  shortEdge:Math.min(screen.width,screen.height)});
const root=document.documentElement;
const viewport=document.head.querySelector('meta[name=viewport]');
function attach(tag,attrs){
  const node=document.createElement(tag);
  for(const [name,value] of Object.entries(attrs))node.setAttribute(name,value);
  document.head.append(node);
}
async function phoneStyle(){
  const link=document.createElement('link');
  link.rel='stylesheet';
  link.href=new URL('./phone.css?v=0.36.0',import.meta.url).href;
  const ok=await new Promise(ready=>{
    link.onload=()=>ready(true);
    link.onerror=()=>ready(false);
    document.head.append(link);
  });
  if(!ok){link.remove();return false;}
  if(viewport&&!viewport.content.includes('viewport-fit'))viewport.content+=',viewport-fit=cover';
  attach('meta',{name:'theme-color',content:'#202124'});
  attach('meta',{name:'apple-mobile-web-app-capable',content:'yes'});
  attach('meta',{name:'apple-mobile-web-app-status-bar-style',content:'black-translucent'});
  if(!document.querySelector('link[rel=manifest]'))attach('link',{rel:'manifest',href:new URL('./phone.webmanifest?v=0.36.0',import.meta.url).href});
  return true;
}
async function start(){
  if(choice==='phone'&&await phoneStyle()){
    root.dataset.presentation='phone';
    await import('./phone-entry.js?v=0.36.0');
  }else{
    root.dataset.presentation='desktop';
    await import('./workspace-entry.js?v=0.36.0');
  }
}
start().catch(error=>{
  const notice=document.getElementById('startup-notice');
  if(notice)notice.textContent='Ouverture impossible. Rechargez la page. / Unable to open. Reload the page.';
  console.error(error);
});
