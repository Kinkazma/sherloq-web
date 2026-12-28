import {pcaCloudScene} from './pca-cloud-scene.js?v=0.38.0';
import {createScatterView,createPlotCamera,createPlotIntroState} from './scatter-view.js?v=0.38.0';
import {createPcaRasterView} from './pca-raster-view.js?v=0.38.0';
import {bindSliderReset} from './slider-reset.js?v=0.38.0';

// The plot camera frames the scene with min(stage width, stage height).
// Reserve the actual toolbar and help before comparing usable plot sizes.
function pcaOpeningSplit({width,height,imageWidth,imageHeight,scale,measure}){
 const minimum=240;
 function candidate(stacked){
  const length=stacked?height:width,available=Math.max(0,length-6),limit=Math.max(0,available-1);
  const axis=stacked?imageHeight:imageWidth;
  const clamp=n=>Math.min(limit,Math.max(0,n));
  let pixels=clamp(Math.floor(available-axis*scale+1e-7));
  if(!stacked)pixels=clamp(Math.max(minimum,pixels));
  let chrome=measure(stacked,pixels);
  if(stacked)pixels=clamp(Math.max(pixels,minimum+chrome.height));
  else{
   if(chrome.width>pixels){pixels=clamp(chrome.width);chrome=measure(false,pixels);}
   if(height-chrome.height<minimum&&pixels<limit){
    // Wider controls may wrap to one fewer line. Find the first width
    // allowing the full stage, without taking any more of the image.
    let lo=pixels,hi=limit;
    const best=height-measure(false,hi).height;
    if(best>=minimum){
     while(hi-lo>1){
      const mid=Math.floor((lo+hi)/2);
      if(height-measure(false,mid).height>=minimum)hi=mid;else lo=mid;
     }
     pixels=hi;chrome=measure(false,pixels);
    }
   }
  }
  const stage=Math.max(0,Math.min(stacked?width:pixels,(stacked?pixels:height)-chrome.height));
  return {stacked,pixels,stage,scale:Math.min(scale,Math.max(0,available-pixels)/axis)};
 }
 const top=candidate(true),right=candidate(false);
 if((top.stage>=minimum)!==(right.stage>=minimum))return top.stage>=minimum?top:right;
 if(top.scale!==right.scale)return top.scale>right.scale?top:right;
 if(top.stage!==right.stage)return top.stage>right.stage?top:right;
 return imageWidth>imageHeight?top:right;
}

export function createPcaCloudPanel({document,parent,controlsHost,data,display,getClient,createDisplaySurface,language=()=> 'fr',getNavigationMode=()=> 'auto',notify=()=>{},state={},forceCanvas=false,opening,rasterCamera}){
 const scene=pcaCloudScene(data),node=(tag,text,props={})=>Object.assign(document.createElement(tag),{textContent:text??'',...props});
 state.alpha??=.55;state.colored??=true;state.axes??=true;state.maxPoints??=null;state.camera??=createPlotCamera();state.intro??=createPlotIntroState();
 state.chartPixels??={};state.autoChartPixels??={};
 const hasRaster=!!display&&!!createDisplaySurface,openingMatches=!!opening&&!!display&&opening.displayId===display.id;
 const activating=!rasterCamera&&openingMatches&&opening.serial!==state.openingApplied;
 let manual=state.manualSplit=!!state.manualSplit&&!activating;
 let layout=manual&&state.placement==='stacked'?'stacked':'side',stacked=layout==='stacked';
 const initialPresentation=activating?opening.geometry:null;
 let effectiveChartPixels=0;
 const bar=node('div',null,{className:'pca-cloud-controls'}),densityLabel=node('label'),densityCaption=node('span','Points'),density=node('select',null,{ariaLabel:'Nombre de points du nuage PCA'});
 for(const [value,text]of [['auto','Auto'],['2048','2 k'],['8192','8 k'],['32768','32 k'],['131072','128 k']])density.append(node('option',text,{value}));density.value=state.maxPoints===null?'auto':String(state.maxPoints);densityLabel.append(densityCaption,density);bar.append(densityLabel);
 const labels=[];
 for(const key of ['colored','axes']){const label=node('label'),input=node('input',null,{type:'checkbox',checked:state[key]}),caption=node('span');label.append(input,caption);labels.push([key,caption]);input.onchange=()=>{state[key]=input.checked;update();};bar.append(label);}
 const opacityLabel=node('label'),opacityCaption=node('span'),opacity=node('input',null,{type:'range',min:'0.05',max:'1',step:'0.05',value:String(state.alpha),ariaLabel:'Opacité du nuage PCA'});opacityLabel.append(opacityCaption,opacity);bar.append(opacityLabel);
 const summary=node('span',null,{className:'pca-variance'});bar.append(summary);
 const root=node('section',null,{className:'pca-cloud-panel'}),imageHost=node('div',null,{className:'pca-image-pane'}),separator=node('div',null,{className:'pca-splitter',tabIndex:0,role:'separator'}),host=node('div',null,{className:'pca-cloud-pane'});root.append(imageHost,separator,host);parent.append(root);host.append(bar);
 const reset3D=node('button',null,{type:'button',className:'pca-cloud-reset'}),attachReset=()=>{host.prepend(bar);host.querySelector('.scatter-stage')?.append(reset3D);};
 const guides=[];
 const maximum=()=>state.maxPoints??Math.min(32768,Math.max(4096,Math.floor(host.clientWidth*host.clientHeight/24)));
 const style=()=>({kind:'3d',x:0,y:1,z:2,colored:state.colored,alpha:state.alpha,maxPoints:maximum()});
 let view,raster,observer,viewDisposed=false;
 function disposePanel(){observer?.disconnect();if(!viewDisposed){view?.dispose();viewDisposed=true;}bar.remove();root.remove();return raster?.dispose();}
 const constructionError=primary=>Object.assign(Error(String(primary?.message??primary),{cause:primary}),{...(primary?.code?{code:primary.code}:{}),cleanupOwner:{dispose:disposePanel}});
 let dragging=false,dragStart=0,dragPixels=0;
 let lastWidth=0,lastHeight=0,lastInset=0,lastSlider;
 const tools=parent.ownerDocument?.querySelector('#workspace-app #toolbox');
 function resize(force=false){
  // In a narrow workspace the tools are an overlay. On desktop they already
  // reduce the panel rectangle. Count only the part still covering the panel.
  if(tools&&!dragging){
   const box=parent.getBoundingClientRect(),nav=tools.getBoundingClientRect();
   const inset=nav.width>0&&nav.left<=box.left&&nav.bottom>box.top&&nav.top<box.bottom?
    Math.ceil(Math.min(box.width,Math.max(0,nav.right-box.left))):0;
   if(inset!==lastInset){root.style.marginLeft=inset+'px';lastInset=inset;}
  }
  const width=root.clientWidth,height=root.clientHeight;
  if(!width||!height)return;
  // The host can wrap the native slider after insertion, before the first
  // ResizeObserver delivery. Its final width may free space for the image.
  const changed=width!==lastWidth||height!==lastHeight||lastSlider!==opacity.parentNode;
  function tracks(top,pixels){
   const gap=Math.min(6,top?height:width);
   const value=top?String(pixels)+'px '+gap+'px minmax(0,1fr)':'minmax(0,1fr) '+gap+'px '+pixels+'px';
   root.style.gridTemplateColumns=!hasRaster||top?'minmax(0,1fr)':value;
   root.style.gridTemplateRows=hasRaster&&top?value:'minmax(0,1fr)';
   host.style.order=top?'-1':'';
   imageHost.style.order=top?'1':'';
  }
  function measure(top,pixels){
   tracks(top,pixels);
   const help=host.querySelector('.scatter-help'),style=help&&parent.ownerDocument.defaultView.getComputedStyle(help);
   return {width:bar.scrollWidth,height:Math.ceil(bar.getBoundingClientRect().height+
    (help?.getBoundingClientRect().height??0)+(parseFloat(style?.marginTop)||0)+(parseFloat(style?.marginBottom)||0))};
  }
  if(hasRaster&&view&&!dragging&&!manual&&(changed||force)){
   const previous=initialPresentation;
   const matched=Number.isFinite(previous?.scale)&&previous.scale>0&&previous.width===display.width&&previous.height===display.height;
   const fit=(w,h)=>Math.min(w/display.width,h/display.height)*.95;
   const fitted=!matched||Math.abs(previous.scale-fit(previous.viewportWidth,previous.viewportHeight))*Math.max(display.width,display.height)<1;
   const desired=fitted?fit(width,height):previous.scale;
   const plan=pcaOpeningSplit({width,height,imageWidth:display.width,imageHeight:display.height,scale:desired,measure});
   stacked=plan.stacked;layout=stacked?'stacked':'side';
   state.chartPixels[layout]=state.autoChartPixels[layout]=plan.pixels;
   state.placement=layout;
   if(openingMatches)state.openingApplied=opening.serial;
   const cx=matched?(previous.viewportWidth/2-previous.offsetX)/previous.scale:display.width/2;
   const cy=matched?(previous.viewportHeight/2-previous.offsetY)/previous.scale:display.height/2;
   raster.setInitialPresentation({width:display.width,height:display.height,scale:plan.scale,viewportWidth:width,viewportHeight:height,
    offsetX:width/2-(Number.isFinite(cx)?cx:display.width/2)*plan.scale,offsetY:height/2-(Number.isFinite(cy)?cy:display.height/2)*plan.scale});
  }
  if(view){lastWidth=width;lastHeight=height;lastSlider=opacity.parentNode;}
  const length=stacked?height:width,available=Math.max(0,length-6);
  root.dataset.layout=layout;
  separator.setAttribute('aria-orientation',stacked?'horizontal':'vertical');
  effectiveChartPixels=hasRaster?Math.min(available,Math.max(0,state.chartPixels[layout]??available*.3)):length;
  state.split=length?(stacked?effectiveChartPixels/length:1-effectiveChartPixels/length):0;
  tracks(stacked,effectiveChartPixels);
  separator.setAttribute('aria-valuemin','0');separator.setAttribute('aria-valuemax',String(Math.round(available)));
  separator.setAttribute('aria-valuenow',String(Math.round(effectiveChartPixels)));separator.setAttribute('aria-valuetext',Math.round(effectiveChartPixels)+' px');
  view?.setStyle(style());raster?.redraw();
 }
 const keepPlacement=()=>{manual=state.manualSplit=true;};
 imageHost.addEventListener('wheel',keepPlacement,{passive:true});
 imageHost.addEventListener('pointermove',e=>{if(e.buttons)keepPlacement();});
 imageHost.addEventListener('keydown',e=>{if(e.key.startsWith('Arrow'))keepPlacement();});

 // Fill every layout-bearing caption before the first geometry measurement.
 try{translate();resize();raster=hasRaster?createPcaRasterView({document,parent:imageHost,display,createDisplaySurface,getNavigationMode,notify,initialPresentation,rasterCamera}):null;
 if(!raster)imageHost.hidden=separator.hidden=true;
 view=createScatterView({document,parent:host,points:scene.points,columns:scene.columns,style:style(),language,getNavigationMode,forceCanvas,canvasMaxPoints:32768,cameraState:state.camera,introState:state.intro,onBackendChange:()=>{attachReset();if(view)translate();},guideSegments:guides,axisLabels:scene.axisLabels,ariaLabel:'Nuage PCA 3D interactif'});
 attachReset();resize();}catch(primary){throw constructionError(primary);}reset3D.onclick=e=>{e.stopPropagation();view.reinitialize();};
 const setPixels=value=>{keepPlacement();const length=stacked?root.clientHeight:root.clientWidth;
  state.chartPixels[layout]=Math.max(0,Math.min(Math.max(0,length-6),value));resize();};
 separator.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();dragging=true;dragStart=stacked?e.clientY:e.clientX;dragPixels=effectiveChartPixels;separator.setPointerCapture(e.pointerId);};
 separator.onpointermove=e=>{if(!dragging)return;setPixels(dragPixels+((stacked?e.clientY:e.clientX)-dragStart)*(stacked?1:-1));};
 separator.onpointerup=separator.onpointercancel=separator.onlostpointercapture=()=>{dragging=false;};
 separator.onkeydown=e=>{const previous=stacked?'ArrowUp':'ArrowLeft',next=stacked?'ArrowDown':'ArrowRight';if(![previous,next,'Home'].includes(e.key))return;e.preventDefault();const length=stacked?root.clientHeight:root.clientWidth;if(e.key==='Home'){manual=state.manualSplit=false;resize(true);return;}setPixels(effectiveChartPixels+(e.key===previous?-1:1)*(stacked?1:-1)*Math.max(1,length*.05));};
 function translate(){
  const fr=language()==='fr';separator.setAttribute('aria-label',fr?'Redimensionner image et nuage':'Resize image and point cloud');for(const [key,caption]of labels)caption.textContent=key==='colored'?(fr?'Couleurs':'Colors'):(fr?'Axes PCA':'PCA axes');
  reset3D.textContent=fr?'Réinitialiser':'Reset';reset3D.setAttribute('aria-label',fr?'Réinitialiser la vue 3D':'Reset 3D view');reset3D.title=fr?'Recentrer la vue 3D et relancer son animation':'Recenter the 3D view and restart its animation';
  opacityCaption.textContent=fr?'Opacité':'Opacity';
  summary.textContent=scene.explainedVariance.map((part,k)=>'PC'+(k+1)+' '+(100*part).toLocaleString(fr?'fr':'en',{maximumFractionDigits:1})+' %').join(' · ');
  summary.title=fr?'Variance sur tous les pixels admis. Axes ±2σ bornés au cube RGB.':'Variance from all admitted pixels. Axes ±2σ bounded by the RGB cube.';
  density.title=(fr?'Affichage seulement : ':'Display only: ')+(view?.displayCount??0).toLocaleString()+' / '+scene.points.total.toLocaleString()+(fr?' pixels. Auto adapte la densité à la taille du panneau ; la PCA conserve tous les pixels admis.':' pixels. Auto adapts density to panel size; PCA retains all admitted pixels.');view?.redraw();
 }
 function update(){guides.splice(0,guides.length,...(state.axes?scene.guideSegments:[]));view.setStyle(style());translate();}
 density.onchange=()=>{state.maxPoints=density.value==='auto'?null:Number(density.value);update();};opacity.oninput=()=>{state.alpha=Number(opacity.value);update();};bindSliderReset(opacity,.55);
 try{observer=new ResizeObserver(()=>{resize();translate();});observer.observe(parent);if(tools)observer.observe(tools);update();}catch(primary){throw constructionError(primary);}
 return {element:root,translate,setDisplay(value,options){if(!raster||!value||(value.width>value.height)!==(display.width>display.height))return false;if(!raster.setDisplay(value,options))return false;display=value;return true;},redraw(){view.redraw();raster?.redraw();},get snapshot(){return {backend:view.backend,count:view.displayCount,sampleCount:scene.points.count,total:scene.points.total,maxPoints:state.maxPoints,layout,split:state.split,preferredChartPixels:state.chartPixels[layout],chartPixels:effectiveChartPixels,imageCamera:raster?.camera,imageGeometry:raster?.geometry,camera:view.camera,vertexBytes:scene.points.values.byteLength};},dispose:disposePanel};
}
