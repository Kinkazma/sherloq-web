import {interactionWait, startOperation} from './open-ui.mjs';

// Each traversal runs in its own existing isolated observer. No page text or
// raw documents enter the journal. Distinct from a completed observation,
// an exception records its phase and preserves all earlier milestones.
export async function flow(page, note, scenario, traverse) {
  const started = performance.now(), rows = [];
  let phase = 'starting', samples = 0;
  const wait = interactionWait(async (step, sample) => {
    if (++samples <= 32) await note(step, sample);
  });
  const point = async (step, facts = {}) => {
    phase = step;
    rows.push({step, ms: Math.round(performance.now()-started), facts});
    await note(step, facts);
  };
  const at = async (step, operation) => {
    phase = step;
    await note(step);
    return operation();
  };
  const cleanup = async (...values) => {
    const prior = phase;
    try {await point(...values);} finally {phase = prior;}
  };
  const click = async (step, locator) => at(step, () => startOperation(locator));
  const read = async (step, observe) => {
    phase = step;
    const value = await wait(step, observe);
    if (!value || value.pending) throw Object.assign(Error(), {code:'no-change'});
    await point(step, value);
    return value;
  };
  const summary = status => ({schema:'sherloq.interface-flow/1', status, scenario, step:phase, samples, rows});
  try {
    await traverse({page, point, at, read, click, cleanup});
    return summary('finished');
  } catch (error) {
    const failed = phase;
    // A selector/action error may race an ongoing operation. Wait for the
    // owned controllers to settle, even if the gesture itself was refused.
    let release = 'idle';
    try {
      await wait('release', async () => await page.evaluate(active) || {idle:true});
    } catch {release = 'unknown';}
    const codes = ['no-change', 'missing', 'binding', 'retry', 'file', 'source', 'detached'];
    const reason = codes.includes(error?.code) ? error.code :
      error?.name === 'TimeoutError' ? 'control-unavailable' : 'driver';
    return {...summary('failed'), step:failed, reason, release};
  }
}

// This is evaluated in the Playwright page. The host clock never decides
// that an active operation must be interrupted.
export function active() {
  const dialog=document.querySelector('dialog.batch-scope-editor[open]');
  if (dialog?.querySelector('[data-scope-action="cancel"]')?.disabled ||
      dialog?.querySelector('.batch-scope-editor-status')?.textContent==='Création de l’aperçu PNG annoté…')
    return {waitingFor:'editor-preview'};
  const docs = globalThis.labWorkspace?.state?.documents;
  if (!docs) return null;
  for (const r of docs.values()) {
    const c = r.controller, s = c?.snapshot?.();
    const busy = c?.busy || s?.busy || r.originalRegions?.busy || s?.sherloqScheduling?.active;
    const pending = r.loading || c?.importing || c?.previewPreparationBusy ||
      s?.previewPending || s?.sherloqScheduling?.pending || s?.openingPresentation;
    if (!r.closed && (busy || (pending && !r.error))) {
      return {waitingFor:busy?'busy':'preparing', sample:{progress:Number.isFinite(s?.progress)?s.progress:null}};
    }
  }
  return null;
}
