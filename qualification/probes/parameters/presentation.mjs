// The same clipped panel area as menu-panel, without screenshot or export.
// Samples of the visible canvas stay in the page. A changed report is a
// separate observation, as is a redraw of a previously published layer.
import {region} from '../../interaction/panel-view.mjs';

// Serialized into the isolated page. A hidden tab need not schedule animation
// frames. It cannot provide evidence of presentation while hidden.
export function frames(){
  if(document.hidden||typeof requestAnimationFrame!=='function')return false;
  return new Promise(resolve=>{
    let frame;
    function done(visible){
      document.removeEventListener('visibilitychange',hidden);
      cancelAnimationFrame(frame);resolve(visible);
    }
    function hidden(){if(document.hidden)done(false);}
    document.addEventListener('visibilitychange',hidden);
    frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(()=>done(!document.hidden));});
  });
}

// No functions close over the Playwright host. The baseline and the reading
// after idle use a fresh region from panel-view. Draws are scoped to one panel.
export async function surface(probe,{box,stage}){
  const tracking=probe.visual;
  const panel=probe.resultPanel();
  if(!panel)return {state:'unbound'};
  const root=panel.panel.shadowRoot;
  const active=()=>probe.resultPanel()===panel&&!document.hidden;
  const layer=()=>root.getElementById('layer')?.value;
  const painted=el=>active()&&el?.isConnected&&!el.hidden&&el.width>0&&el.height>0&&
    getComputedStyle(el).visibility==='visible'&&(!el.checkVisibility||el.checkVisibility({checkOpacity:true}))&&
    el.getClientRects().length>0;
  const elapsed=t=>Math.max(0,Math.round((performance.now()-t)*10)/10);
  const el=box.state?null:probe.previousView;
  const geometry=()=>{
    if(!el||box.kind==='dom')return null;
    const r=el.getBoundingClientRect();
    return [r.left,r.top,r.width,r.height,el.width,el.height];
  };
  const rect=geometry();
  // A layer can synchronously add a row of controls. Only reframe a whole
  // canvas still inside its clipping ancestors. A partially clipped reflow
  // needs the fresh panel-view region at idle.
  function resize([left,top,w,h]){
    const x=Math.ceil(left),y=Math.ceil(top),right=Math.floor(left+w),bottom=Math.floor(top+h);
    const viewport=globalThis.visualViewport,vx=viewport?.offsetLeft??0,vy=viewport?.offsetTop??0;
    if(x<vx||y<vy||right>vx+(viewport?.width??innerWidth)||bottom>vy+(viewport?.height??innerHeight)||
      right<=x||bottom<=y)return;
    for(let n=el.parentElement??el.getRootNode()?.host;n;n=n.parentElement??n.getRootNode()?.host){
      const style=getComputedStyle(n),r=n.getBoundingClientRect();
      if(style.opacity==='0'||style.visibility!=='visible'||
        style.overflowX!=='visible'&&(x<r.left||right>r.right)||
        style.overflowY!=='visible'&&(y<r.top||bottom>r.bottom))return;
    }
    return {x,y,width:right-x,height:bottom-y,kind:box.kind,tests:0,hits:0};
  }
  async function sample(first=false){
    if(!active())return {state:document.hidden?'hidden':'unbound'};
    if(box.state)return {state:box.state};
    if(box.kind==='dom')return {state:'non-canvas'};
    if(!painted(el))return {state:'no-view'};
    if(box.kind==='canvas'&&layer()==='source')return {state:'source'};
    if(!panel.controller.snapshot().hasResult)return {state:'no-result'};
    if(tracking.requests?.pending())return {state:'read-pending'};
    const current=geometry();
    const area=current.every((n,i)=>n===rect[i])?box:first&&resize(current);
    if(!area)return {state:'changed'};
    const [left,top,w,h,bw,bh]=current;
    if(!(w>0&&h>0))return {state:'clipped'};
    const {x,y,width,height,hits,tests,kind}=area;
    const nx=Math.min(width,32),ny=Math.min(height,32);
    let tile;
    try{
      if(el.getContext('2d')?.isContextLost?.())return {state:'read-unavailable'};
      // Read only the portion inside the viewport and clipping ancestors.
      // Keep at most 4 KiB of RGBA in the page, never a full output raster.
      tile=document.createElement('canvas');tile.width=nx;tile.height=ny;
      const ctx=tile.getContext('2d',{willReadFrequently:true});
      if(!ctx||ctx.isContextLost?.())return {state:'read-unavailable'};
      ctx.imageSmoothingEnabled=false;
      ctx.drawImage(el,(x-left)*bw/w,(y-top)*bh/h,width*bw/w,height*bh/h,0,0,nx,ny);
      const {data}=ctx.getImageData(0,0,nx,ny);
      let nonzeroAlpha=0,min=255,max=0;
      const rgb=new Set();
      for(let i=0;i<data.length;i+=4){
        if(!data[i+3])continue;
        nonzeroAlpha++;
        rgb.add((data[i]<<16)|(data[i+1]<<8)|data[i+2]);
        const luma=(77*data[i]+150*data[i+1]+29*data[i+2]+128)>>8;
        min=Math.min(min,luma);max=Math.max(max,luma);
      }
      const hash=await crypto.subtle.digest('SHA-256',data);
      if(!active()||!painted(el)||!geometry().every((n,i)=>n===current[i]))return {state:'changed'};
      return {state:'sampled',kind,area:[width,height],source:[bw,bh],grid:[nx,ny],tests,hits,
        ...(area!==box?{resized:true}:{}),
        nonzeroAlpha,distinctRgb:rgb.size,min:nonzeroAlpha?min:null,max:nonzeroAlpha?max:null,
        sha256:[...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('')};
    }catch{return {state:'read-unavailable'};}
    finally{if(tile)tile.width=tile.height=0;}
  }
  if(stage==='before'){
    tracking.release?.();
    let watch,start,event,firstDrawMs,paint,resolvePaint,frame,closed=false;
    const finish=()=>{
      if(frame!==undefined)cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange',hidden);
      resolvePaint?.({state:'hidden'});resolvePaint=null;
    };
    function hidden(){if(document.hidden)finish();}
    tracking.release=()=>{
      if(closed)return;
      closed=true;finish();watch?.restore();tracking.begin=tracking.result=null;
    };
    tracking.begin=type=>{
      if(!closed&&start===undefined){event=type;start=performance.now();watch?.reset();tracking.requests?.begin();}
    };
    const seen=()=>{
      // A failure in the observer must not break the product's drawImage.
      try{
        if(closed||start===undefined||!painted(el)||box.kind==='canvas'&&layer()==='source')return false;
        firstDrawMs??=elapsed(start);
        if(!paint&&!tracking.requests?.pending()&&panel.controller.snapshot().hasResult){
          const reads=tracking.requests?.facts().reads;
          paint=new Promise(resolve=>{
            resolvePaint=resolve;
            document.addEventListener('visibilitychange',hidden);
            frame=requestAnimationFrame(()=>{
              frame=requestAnimationFrame(async()=>{
                document.removeEventListener('visibilitychange',hidden);
                const ms=elapsed(start);
                try{
                  const frame=await sample(true);
                  if(frame.state==='no-result'||frame.state==='read-pending'||reads!==tracking.requests?.facts().reads){
                    resolve(null);paint=null;
                  }else resolve({...frame,ms});
                }
                catch{resolve({state:'observe-error'});}
                resolvePaint=null;
              });
            });
          });
        }
        return true;
      }catch{return false;}
    };
    try{
      const ctx=el&&box.kind!=='dom'&&el.getContext('2d');
      if(ctx&&!ctx.isContextLost?.()){
        const {watchDraws}=tracking.doubles??await import('./browser/views.mjs');
        watch=watchDraws(ctx,seen);
      }
    }catch{} // The clipped pixel sample is independent of the draw observer.
    tracking.result=async current=>{
      const first=paint?await paint:null;
      return {event:event??null,draws:watch?watch.count:null,sameSurface:el&&current?el===current:null,
        ...(firstDrawMs==null?{}:{firstDrawMs}),...(first?{first}:{})};
    };
  }
  const observation=await sample();
  return {...observation,...(stage==='before'?{}:await tracking.result?.(el)),
    ...(tracking.requests?{requests:tracking.requests.facts()}:{})};
}

export async function readView(handle,guard,stage){
  guard();
  try{
    const box=await handle.evaluate(region,false);
    const info=await handle.evaluate(surface,{box,stage});
    if(info.state==='sampled'){
      const again=await handle.evaluate(region,true);
      if(Object.keys(box).some(key=>again[key]!==box[key]))return {state:'changed'};
    }
    return info;
  }catch{return {state:'observe-error'};}
}
