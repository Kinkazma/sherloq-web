// Choose a workspace once, before mounting any panel. This decision does not
// enter the worker profile, allocation, backend or parallelism policies.
export function presentation({ua='',mobile,interfaceName,shortEdge,touch=0}={}) {
  if(interfaceName==='bureau')return 'desktop';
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

export function desktopAddress(href,language) {
  const page=new URL(href);
  page.searchParams.set('interface','bureau');
  const hash=new URLSearchParams(page.hash.slice(1));
  if(language==='fr'||language==='en')hash.set('lang',language);
  page.hash=hash.toString();
  return page.href;
}
