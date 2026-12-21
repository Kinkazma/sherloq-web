import "../../runtime-context.js?v=0.33.3";
// An admission hint only. The real budget and allocator remain authoritative.
// A maximum is an upper bound, not a reservation for independent tasks.
export function automaticConcurrency(requested,image,profile,budget,cpu){
  const limit=requested===undefined?5:requested;
  const form=profile?.workingSet?.form;
  if(cpu||(form!=='tablet'&&form!=='phone')||!Number.isInteger(limit)||limit<2||limit>5)return requested;
  if(form==='phone'&&profile.workingSet.narrow)return 1;
  const {width,height}=image?.surface?.descriptor??image?.pixels??image??{};
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1)return requested;
  const free=Math.max(0,budget.limit-budget.total());
  // Native SIFT uses up to two 128-component f32 views, plus masks,
  // propagation state, temporary working arrays and retained result fields.
  const denseBytes=width*height*(2*128*4+160);
  const slots=Math.max(1,Math.floor(free/denseBytes));
  return slots<limit?slots:requested;
}
