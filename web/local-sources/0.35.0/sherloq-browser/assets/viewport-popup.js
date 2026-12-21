import {interfaceTextScale} from './interface-text-size.js?v=0.35.0';
// Viewport-only placement; original menu ownership and contents stay intact.
const clamp=(value,min,max)=>Math.max(min,Math.min(value,Math.max(min,max)));
export function viewportPopupPosition(anchor,box,{left=0,top=0,width,height},{align='start',margin=8,gap=4,flip=false}={}){
 const m=Math.max(0,Math.min(margin,width/2,height/2)),w=Math.min(box.width,Math.max(1,width-2*m)),h=Math.min(box.height,Math.max(1,height-2*m));
 const below=anchor.bottom+gap,above=anchor.top-gap-h;
 const y=flip&&below+h>top+height-m&&above>=top+m?above:below;
 return{left:clamp(align==='end'?anchor.right-w:anchor.left,left+m,left+width-w-m),top:clamp(y,top+m,top+height-h-m),maxWidth:Math.max(1,width-2*m),maxHeight:Math.max(1,height-2*m)};
}
export function positionViewportPopup(anchor,popup,{align='start',width,flip=false,fitSide=false}={}){
 const win=anchor.ownerDocument.defaultView??globalThis,v=win.visualViewport,viewport={left:v?.offsetLeft??0,top:v?.offsetTop??0,width:v?.width??win.innerWidth??1024,height:v?.height??win.innerHeight??768};
 const set=(key,value)=>{if(popup.style[key]!==value)popup.style[key]=value;};
 set('position','fixed');set('boxSizing','border-box');set('right','auto');set('bottom','auto');set('minWidth','0');set('maxWidth',Math.max(1,viewport.width-16)+'px');
 if(width!==undefined)set('width',Math.max(1,Math.min(width,viewport.width-16))+'px');
 const rect=anchor.getBoundingClientRect();
 let maxHeight=viewport.height-16;
 if(fitSide){
  const below=viewport.top+viewport.height-8-rect.bottom-4,above=rect.top-4-viewport.top-8;
  const requestedHeight=popup.scrollHeight+popup.offsetHeight-popup.clientHeight;
  maxHeight=below>=requestedHeight||below>=above?below:above;
 }
 set('maxHeight',Math.max(1,maxHeight)+'px');
 const next=viewportPopupPosition(rect,popup.getBoundingClientRect(),viewport,{align,flip:flip||fitSide});set('left',next.left+'px');set('top',next.top+'px');return next;
}
export function bindViewportMenu(menu){
 const anchor=menu.querySelector('summary'),popup=menu.querySelector('div'),doc=menu.ownerDocument,win=doc.defaultView;if(!anchor||!popup)return{dispose(){}};
 let closed=false;
 const update=()=>{
  if(closed||!menu.open)return;
  const scale=interfaceTextScale(doc);
  positionViewportPopup(anchor,popup,{align:menu.id==='settings-menu'?'end':'start',width:230*scale,fitSide:scale>1});
 };
 const dismiss=event=>{
  if(!menu.open||event.defaultPrevented||event.key!=='Escape')return;
  event.preventDefault();menu.open=false;anchor.focus({preventScroll:true});
 };
 menu.addEventListener('keydown',dismiss);
 menu.addEventListener('toggle',update);doc.addEventListener('scroll',update,true);win?.addEventListener('resize',update);win?.visualViewport?.addEventListener('resize',update);win?.visualViewport?.addEventListener('scroll',update);
 // Placement can resize the observed popup. Write styles after observer delivery.
 let resizeFrame=null;
 const observer=win?.ResizeObserver?new win.ResizeObserver(()=>{
  if(closed||!menu.open||resizeFrame!==null)return;
  resizeFrame=win.requestAnimationFrame(()=>{resizeFrame=null;update();});
 }):null;observer?.observe(popup);observer?.observe(anchor);update();
 return{update,dispose(){closed=true;observer?.disconnect();if(resizeFrame!==null)win.cancelAnimationFrame(resizeFrame);menu.removeEventListener('keydown',dismiss);menu.removeEventListener('toggle',update);doc.removeEventListener('scroll',update,true);win?.removeEventListener('resize',update);win?.visualViewport?.removeEventListener('resize',update);win?.visualViewport?.removeEventListener('scroll',update);}};
}
