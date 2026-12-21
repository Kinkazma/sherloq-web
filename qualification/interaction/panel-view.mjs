// Playwright host. The only persisted pixel data is a digest of the decoded
// PNG samples. Extrema describe sampled luma, never a pass/fail threshold.
import {inspectPng,pngBands} from '../science/scientific.mjs';

const unavailable=new Set(['unbound','hidden','no-view','source','clipped','changed',
  'observe-error','capture-error','decode-error','size-mismatch']);

// Offline structural check only. A capture failure is not a failed calculation.
export function validPanelView(v){
  if(!v||typeof v!=='object')return false;
  if(unavailable.has(v.state))return Object.keys(v).length===1;
  return v.state==='captured'&&Object.keys(v).length===14&&['dom','histogram','canvas'].includes(v.kind)&&
    Number.isSafeInteger(v.captureMs)&&v.captureMs>=0&&Number.isSafeInteger(v.heldMs)&&v.heldMs>=1000&&
    [v.width,v.height].every(n=>Number.isSafeInteger(n)&&n>0&&n<=65535)&&
    [0,2,4,6].includes(v.colorType)&&typeof v.sampleSha256==='string'&&/^[a-f0-9]{64}$/.test(v.sampleSha256)&&
    v.samples===Math.min(v.width,32)*Math.min(v.height,32)&&
    Number.isInteger(v.distinctRgb)&&v.distinctRgb>0&&v.distinctRgb<=v.samples&&
    Number.isInteger(v.min)&&Number.isInteger(v.max)&&v.min>=0&&v.max>=v.min&&v.max<=255&&
    [0,9].includes(v.tests)&&Number.isInteger(v.hits)&&v.hits>=0&&v.hits<=v.tests;
}

// Serialized on the panel's private JSHandle. Do not scroll, focus or alter
// the page to bring a covered result into view.
export function region(probe,after){
  const record=probe.resultPanel();
  if(!record)return {state:'unbound'};
  if(document.hidden)return {state:'hidden'};
  const host=record.panel,root=host.shadowRoot;
  const shown=el=>el?.isConnected&&!el.hidden&&el.getClientRects().length&&
    getComputedStyle(el).visibility==='visible'&&(!el.checkVisibility||el.checkVisibility({checkOpacity:true}));
  const chart=root.querySelector('.local-channel-histogram .local-histogram-plot canvas');
  const dom=root.getElementById('tool-results');
  const kind=shown(chart)?'histogram':shown(dom)&&dom.childElementCount?'dom':'canvas';
  const el=kind==='histogram'?chart:kind==='dom'?dom:root.getElementById('canvas');
  if(!shown(el))return {state:'no-view'};
  if(kind==='canvas'){
    const layer=root.getElementById('layer')?.value;
    if(layer==='source')return {state:'source'};
    if(layer!=='result'&&!record.controller.snapshot().hasResult)return {state:'no-view'};
  }
  const v=globalThis.visualViewport;
  let x=v?.offsetLeft??0,y=v?.offsetTop??0,right=x+(v?.width??innerWidth),bottom=y+(v?.height??innerHeight);
  for(let n=el;n;n=n.parentElement??n.getRootNode()?.host){
    const style=getComputedStyle(n),r=n.getBoundingClientRect();
    if(style.opacity==='0'||style.visibility!=='visible')return {state:'hidden'};
    if(n===el||style.overflowX!=='visible'){x=Math.max(x,r.left);right=Math.min(right,r.right);}
    if(n===el||style.overflowY!=='visible'){y=Math.max(y,r.top);bottom=Math.min(bottom,r.bottom);}
  }
  x=Math.ceil(x);y=Math.ceil(y);
  const width=Math.floor(right)-x,height=Math.floor(bottom)-y;
  if(!(width>0&&height>0))return {state:'clipped'};
  // Hit tests describe pointer targeting only. A pointer-transparent canvas
  // can be visible, and browser chrome is outside the page.
  let hits=0,tests=0;
  if(typeof root.elementFromPoint==='function')for(const i of [1,3,5])for(const j of [1,3,5]){
    const a=x+i*width/6,b=y+j*height/6;
    tests++;
    if(document.elementFromPoint(a,b)===host&&el.contains(root.elementFromPoint(a,b)))hits++;
  }
  if(after&&probe.previousView!==el)return {state:'changed'};
  probe.previousView=after?null:el;
  return {kind,x,y,width,height,hits,tests};
}

// Sample at the centres of at most 32 x 32 cells. Reuse the bank's streaming
// PNG reader. No canvas reads, conversion, thumbnail or second raster.
export async function statistics({width,height,colorType,sampleSha256},bands){
  const nx=Math.min(width,32),ny=Math.min(height,32),colors=new Set();
  let min=255,max=0,j=0;
  const centre=(i,n,d)=>Math.floor((i+.5)*n/d);
  for await(const band of bands){
    const {channels,pixels}=band;
    while(j<ny&&centre(j,height,ny)<band.y+band.height){
      const iy=centre(j++,height,ny)-band.y;
      for(let i=0;i<nx;i++){
        const k=(iy*width+centre(i,width,nx))*channels;
        const r=pixels[k],g=channels>=3?pixels[k+1]:r,b=channels>=3?pixels[k+2]:r;
        colors.add((r<<16)|(g<<8)|b);
        const luma=(77*r+150*g+29*b+128)>>8;
        min=Math.min(min,luma);max=Math.max(max,luma);
      }
    }
  }
  return {width,height,colorType,sampleSha256,samples:nx*ny,distinctRgb:colors.size,min,max};
}

async function decode(bytes){
  const file=new Blob([bytes]);
  return statistics(await inspectPng(file),pngBands(file));
}

export async function panelView(page,handle,guard,{
  read=decode,now=()=>performance.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
}={}){
  let state='observe-error';
  try{
    guard();
    const before=await handle.evaluate(region,false);
    if(before.state)return before;
    const {kind,x,y,width,height,hits,tests}=before;
    guard();
    state='capture-error';
    const start=now();
    let bytes=await page.screenshot({clip:{x,y,width,height},type:'png',scale:'css',caret:'initial',timeout:0});
    state='decode-error';
    const info=await read(bytes);
    bytes=null; // No screenshot retained for the one-second presentation.
    if(info.width!==width||info.height!==height)return {state:'size-mismatch'};
    state='observe-error';
    guard();
    const after=await handle.evaluate(region,true);
    if(Object.keys(before).some(k=>before[k]!==after[k]))return {state:'changed'};
    // The full second starts after both the compositor read and the binding
    // check. No deadline or interruption applies to analysis or capture.
    const confirmed=now();
    let elapsed=0;
    do{
      await sleep(Math.ceil(1000-elapsed));
      elapsed=now()-confirmed;
    }while(elapsed<1000);
    return {state:'captured',kind,hits,tests,...info,captureMs:Math.round(confirmed-start),heldMs:Math.floor(elapsed)};
  }catch{return {state};}
}
