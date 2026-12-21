import { secondElaLesson } from './tutorial-ela-second.js?v=0.35.0';

const media = new URL('./tutorial-ela-media/', import.meta.url);
const namespace = 'http://www.w3.org/2000/svg';
const firstElaLesson = {
  source: { width: 5284, height: 3523, name: '_dsc1831_081023-Tampon.jpg',
    edited: 'lionesses-edited.jpg', original: 'lionesses-original.jpg' },
  settings: { quality: 95, scale: 50, contrast: 77, linear: true, equalization: 'histogram' },
  outlines: 'mask-outlines.json',
  regions: [
    { frame: [970, 470, 3660, 1420], annotations: [
      { bounds: [1140, 690, 2640, 1250], map: 'seam', jpeg: 'seamOnJpeg' },
      { bounds: [3070, 715, 3500, 1175], map: 'ear', jpeg: 'earOnJpeg', witness: true, above: false },
    ] },
    { frame: [3430, 240, 5284, 1000], annotations: [
      { outline: 'wire', map: 'wireOnMap', jpeg: 'wireOnJpeg' },
    ] },
    { frame: [2540, 1630, 3460, 2250], annotations: [
      { outline: 'nose', mask: true, map: 'nose', above: false },
      { bounds: [2810, 1720, 3045, 1845], map: 'fur', witness: true },
    ] },
  ],
};
const lessons = { ela: firstElaLesson, 'ela-2': secondElaLesson };
const cursorTravelDuration = 930;
const sliderDragDuration = 715;
const zoomDuration = 1800;
const copy = {
  fr: {
    launch: 'Tutoriels', title: 'Lire une carte ELA', close: 'Fermer le tutoriel', back: 'Précédent',
    displayMap: 'Afficher la carte ELA',
    next: 'Continuer', done: 'Terminer', waiting: 'Calcul en cours…', replay: 'Rejouer la démonstration',
    loading: 'Ouverture de la photo…',
    start: 'Lancer la démonstration', playing: 'Démonstration en cours…', navigation: 'Navigation du tutoriel',
    move: 'Glisser pour déplacer le panneau',
    keyboard: ['Naviguez avec ← et →.', 'Maintenez O pour comparer les images.'],
    keys: ['O', 'P', '^', '$', 'L', 'M', 'Ù', '↩', ',', ';', ':', '='],
    keyLead: 'Maintenez', keyTail: 'pour voir le JPEG analysé. Relâchez pour revoir la carte.',
    beforeKeyTail: 'pour voir la carte ELA.', releaseKeyLead: 'Relâchez', releaseKeyTail: 'pour revoir l’image d’origine.',
    touchEla: 'Maintenir pour voir la carte ELA',
    error: 'Le calcul ELA a échoué. Le détail apparaît dans l’outil. Vous pouvez réessayer.',
    mediaError: 'Impossible d’ouvrir une ressource de la leçon. Vous pouvez réessayer.',
    touchOriginal: 'Maintenir pour voir le JPEG', toBefore: 'Avant retouche', toEla: 'Carte ELA',
    reveal: 'Voir l’image d’origine', retry: 'Réessayer',
    focus: 'Examiner les deux têtes', showMask: 'Voir le masque', hideMask: 'Masquer le masque',
    guides: {
      seam: ['Le raccord', 'Deux pointes d’oreilles ?'],
      seamOnJpeg: ['Le raccord', 'Même bord entre le pelage et le fond.'],
      ear: ['L’oreille bleue', 'Elle est pourtant intacte.'],
      earOnJpeg: ['L’oreille intacte', 'Le pelage se détache ici du fond.'],
      wireOnMap: ['Là où passait le fil', 'La trace se distingue peu du fond voisin.'],
      wireOnJpeg: ['Le même passage dans le JPEG', 'Le fil a disparu du fond.'],
      nose: ['La truffe retouchée', 'Cherchez une zone un peu plus claire et rosée dans le grain de la carte.'],
      fur: ['Le pelage intact', 'Prenez ce pelage de netteté voisine comme référence.'],
    },
    steps: [
      ['Une photo retouchée', 'Cette photo a été retouchée. Votre objectif est de repérer les zones qui méritent un examen, puis de vérifier ce qui a changé avec la photo d’avant. Regardez d’abord toute la photo.'],
      ['Ce que calcule l’ELA', 'SHERLOQ réenregistre une copie du JPEG, puis compare les deux images pixel par pixel. Suivez les curseurs. La qualité règle la recompression. Le gain, le contraste et l’égalisation rendent les écarts plus visibles. La démonstration lance ensuite l’analyse.'],
      ['Lire la carte entière', 'Le pelage et le feuillage produisent eux aussi des écarts. Une zone claire ou colorée mérite une comparaison avec un détail semblable. Maintenez O pour retrouver le JPEG analysé, puis relâchez pour revoir la carte.'],
      ['Des oreilles effacées ?', 'À gauche, le raccord évoque deux pointes d’oreilles. À droite, l’oreille intacte apparaît bleue sur la carte. Le bleu seul est peu fiable. Comparez la densité et la régularité de la luminosité des artefacts entre zones de texture et de netteté proches. Maintenez O pour voir les mêmes bords dans le JPEG analysé.'],
      ['Suivre le fil', 'Voici une autre zone de la carte. Comparez la densité et la luminosité des artefacts le long du tracé au fond voisin, à netteté comparable. Maintenez O pour examiner ce même passage dans le JPEG analysé, puis relâchez pour revoir la carte.'],
      ['Lire le grain autour de la truffe', 'La truffe a été remplacée par du pelage. Sur la carte, la zone est un peu plus claire et plus rose. Comparez la densité et la luminosité du grain avec le pelage intact de même netteté. Une tache qui traverse une texture continue sans suivre de contour mérite un examen. Vérifiez la zone avec la photo d’avant et le masque.'],
    ],
    before: [
      'Deux pointes dépassaient derrière la tête de gauche. Sur la carte, leur retrait se lit surtout dans le raccord du pelage avec le fond.',
      'Le fil traversait le fond. Sa disparition est nette entre les deux photos. Sur la carte, sa trace se distingue peu de la texture voisine.',
      'La truffe sombre est visible dans l’original. Elle a été remplacée par du pelage. Cette zone donne un grain plus clair et plus rosé sur la carte.',
    ],
  },
  en: {
    launch: 'Tutorials', title: 'Read an ELA map', close: 'Close tutorial', back: 'Back',
    displayMap: 'Show the ELA map',
    next: 'Continue', done: 'Finish', waiting: 'Calculating…', replay: 'Replay the demonstration',
    loading: 'Opening the photo…',
    start: 'Start the demonstration', playing: 'Demonstration in progress…', navigation: 'Tutorial navigation',
    move: 'Drag to move the panel',
    keyboard: ['Use ← and → to move through the tutorial.', 'Hold O to compare images.'],
    keys: ['O', 'P', '[', ']', 'L', ';', "'", '↩', ',', '.', '/', '\\'],
    keyLead: 'Hold', keyTail: 'to see the analyzed JPEG. Release to return to the map.',
    beforeKeyTail: 'to see the ELA map.', releaseKeyLead: 'Release', releaseKeyTail: 'to see the unedited photo again.',
    touchEla: 'Hold to see the ELA map',
    error: 'The ELA calculation failed. See the tool for details. You can try again.',
    mediaError: 'A lesson resource could not be opened. You can try again.',
    touchOriginal: 'Hold to see the JPEG', toBefore: 'Before editing', toEla: 'ELA map',
    reveal: 'See the unedited photo', retry: 'Try again',
    focus: 'Inspect the two heads', showMask: 'Show the mask', hideMask: 'Hide the mask',
    guides: {
      seam: ['The seam', 'Two ear tips?'],
      seamOnJpeg: ['The seam', 'The same edge against the background.'],
      ear: ['The blue ear', 'This ear was untouched.'],
      earOnJpeg: ['The untouched ear', 'The fur stands out against the background.'],
      wireOnMap: ['Where the wire used to be', 'The trace barely stands out from the background.'],
      wireOnJpeg: ['The same spot in the JPEG', 'The wire is gone from the background.'],
      nose: ['The edited nose', 'Look for a slightly brighter, pinker patch in the grain of the map.'],
      fur: ['Untouched fur', 'Use this patch of similar sharpness as your reference.'],
    },
    steps: [
      ['An edited photo', 'This photo has been edited. Your goal is to spot areas worth a closer look, then check what changed against the unedited photo. Start by looking at the whole photo.'],
      ['What ELA calculates', 'SHERLOQ resaves a copy of the JPEG, then compares the two images pixel by pixel. Follow the sliders. Quality sets the recompression level. Gain, contrast and equalization make the differences easier to see. The demonstration then runs the analysis.'],
      ['Read the whole map', 'Fur and foliage also produce differences. When a patch is bright or colorful, compare it with a similar detail. Hold O to see the analyzed JPEG, then release it to return to the map.'],
      ['Were ears removed?', 'The seam on the left suggests two ear tips. The untouched ear on the right looks blue on the map. Blue alone is an unreliable clue. Compare how dense the artifacts are and how consistent their brightness is across areas of similar texture and sharpness. Hold O to see the same edges in the analyzed JPEG.'],
      ['Follow the wire', 'Here is another area of the map. Compare the density and brightness along this stretch with nearby background of similar sharpness. Hold O to inspect the same spot in the analyzed JPEG, then release it to see the map again.'],
      ['Read the grain around the nose', 'The nose was replaced with fur. On the map, the area looks slightly brighter and pinker. Compare the density and brightness of the grain with untouched fur of similar sharpness. A patch that cuts across a continuous texture without following an edge deserves a closer look. Check it against the unedited photo and the mask.'],
    ],
    before: [
      'Two ear tips stuck out behind the head on the left. On the map, their removal shows up mainly where the fur meets the replacement background.',
      'The wire crossed the background. Its removal is clear when comparing the photos. Its trace on the map barely stands out from the nearby texture.',
      'The dark nose is visible in the unedited photo. It was replaced with fur. That patch has brighter, pinker grain on the map.',
    ],
  },
};
export function elaCourseLabels(language, lessonKey = 'ela') {
  const lang = language === 'en' ? 'en' : 'fr';
  const localized = lessons[lessonKey]?.copy?.[lang];
  return localized ? { ...copy[lang], ...localized } : copy[lang];
}

export function mountElaCourse({ document, root, controller, onClose, onComplete, language, lessonKey = 'ela' }) {
  const lesson = lessons[lessonKey];
  const { automaticSetup, source: sourceImage, settings } = lesson;
  const setupStep = automaticSetup ? 0 : 1;
  const mapStep = setupStep + 1;
  const views = [
    ...Array.from({ length: mapStep }, (_, step) => ({ step, layer: 'source' })),
    { step: mapStep, layer: 'ela' },
    ...lesson.regions.flatMap((region, i) => ['ela', 'before'].map((layer, j) => ({
      step: mapStep + i + 1, layer, substep: j + 1, region,
    }))),
  ];
  const view = root.getElementById('viewport');
  const touch = document.defaultView.matchMedia('(any-pointer: coarse)');
  const reducedMotion = document.defaultView.matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = document.defaultView.matchMedia('(max-width: 900px)');
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let viewIndex = 0, imageLoaded = false, presentation = 'source', showMask = false;
  let loading = true, waiting = false, problem, outlines, geometry;
  let serial = 0, markerTarget, imageResource, lastGeometry;
  let guideTimer, guideAnimation, sliderFrame, rippleAnimation, cameraMove, pendingZoom, noteAnimation;
  let automaticClick = false, calculationComplete = false, annotatedStep;
  let demonstrationPending = false, hintState;
  let beforeReady = false, beforeAnimation, beforeStamp = 0;
  let keyHeld = false, touchHeld = false;
  let cameraWindow;
  const noteHeights = new Map();
  const text = () => elaCourseLabels(language(), lessonKey);
  const currentView = () => views[viewIndex];
  // Bump this key when the lesson's ordered views change. One label per tab,
  // independent of completion, settings, photos and analysis results.
  const positionKey = 'sherloq.tutorial.position.v1.' + lessonKey;
  const viewLabel = ({ step, substep }) => String(step + 1) + (substep ? '.' + substep : '');
  let resumeIndex = -1;
  try {
    const saved = document.defaultView.sessionStorage.getItem(positionKey);
    resumeIndex = views.findIndex((view, i) => i >= mapStep && viewLabel(view) === saved);
  } catch { /* Session storage may be disabled. */ }
  let savedIndex = resumeIndex;
  function savePosition(index) {
    savedIndex = index;
    try {
      const storage = document.defaultView.sessionStorage;
      if (index < 0) storage.removeItem(positionKey);
      else storage.setItem(positionKey, viewLabel(views[index]));
    } catch { /* Navigation must also work without storage. */ }
  }
  function rememberView() {
    if (viewIndex === savedIndex || viewIndex < mapStep || loading || waiting || problem ||
        cameraMove || pendingZoom || signal.aborted) return;
    if (currentView().layer === 'before' && !beforeVisible()) return;
    if (controller.tutorial.result({ painted: true }) && controller.tutorial.geometry()) savePosition(viewIndex);
  }
  function forgetPosition() {
    resumeIndex = -1;
    savePosition(-1);
  }
  const region = () => currentView().region;
  const node = (tag, className, content) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (content) element.textContent = content;
    return element;
  };
  const svgNode = (tag, attributes) => {
    const element = document.createElementNS(namespace, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
  };
  function button(action, className) {
    const element = node('button', className);
    element.type = 'button';
    element.addEventListener('click', action, { signal });
    return element;
  }
  const panel = node('aside', 'ela-course');
  const heading = node('h2');
  const progress = node('span', 'ela-course-progress');
  const header = node('div', 'ela-course-head');
  const close = button(onClose, 'ela-course-close');
  close.textContent = '×';
  header.append(heading, progress, close);
  const navigation = node('nav', 'ela-course-navigation');
  const back = button(retreat, 'ela-course-back');
  const next = button(forward, 'primary ela-course-next');
  back.append(node('span', '', '←'));
  next.append(node('span', '', '→'));
  back.firstChild.setAttribute('aria-hidden', 'true');
  next.firstChild.setAttribute('aria-hidden', 'true');
  back.setAttribute('aria-keyshortcuts', 'ArrowLeft');
  next.setAttribute('aria-keyshortcuts', 'ArrowRight');
  const nextLabel = node('span', 'ela-course-next-label');
  navigation.append(back, nextLabel, next);
  const body = node('div', 'ela-course-body');
  const instructions = node('div', 'ela-course-instructions');
  instructions.setAttribute('aria-live', 'polite');
  const stepTitle = node('h3');
  const explanation = node('p');
  instructions.append(stepTitle, explanation);
  const shortcuts = node('div', 'ela-course-shortcuts');
  const keyboard = node('div', 'ela-course-keyboard');
  keyboard.setAttribute('aria-hidden', 'true');
  const keyboardKeys = Array.from({ length: 12 }, (_, index) => {
    const cap = node('kbd', index === 0 ? 'is-action' : '');
    cap.style.gridArea = index === 7 ? 'enter' : 'key' + index;
    return cap;
  });
  keyboard.append(...keyboardKeys);
  for (const [area, label] of [['shift', '⇧'], ['command', '⌘'], ['option', '⌥'],
    ['left', '←'], ['up', '↑'], ['down', '↓'], ['right', '→']]) {
    const cap = node('kbd', ['left', 'right'].includes(area) ? 'is-action' : '', label);
    cap.style.gridArea = area;
    keyboard.append(cap);
  }
  const navigationHelp = node('p');
  const compareHelp = node('p');
  shortcuts.append(keyboard, navigationHelp, compareHelp);
  const options = node('div', 'ela-course-controls');
  const replay = button(() => { forgetPosition(); void go(setupStep, { play: true }); });
  const toggle = button(() => { showMask = !showMask; render(); updateGeometry(); }, 'ela-course-mask-toggle');
  options.append(replay, toggle);
  const status = node('p', 'ela-course-status');
  status.setAttribute('role', 'status');
  body.append(instructions, shortcuts, status, options);
  panel.append(header, navigation, body);
  view.after(panel);

  const panelInset = 12;
  let position, drag;
  function positionPanel(requested = position) {
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    // Keep the navigation and a portion of the scrollable lesson visible at the bottom edge.
    const maxTop = Math.max(panelInset, height - Math.min(180, height / 2) - panelInset);
    const bounds = requested ? null : view.getBoundingClientRect();
    if (bounds && (!bounds.width || !bounds.height)) return;
    const targetTop = requested?.y ?? (narrow.matches ? bounds.bottom - Math.min(260, height * .42) : bounds.top + panelInset);
    const y = Math.min(maxTop, Math.max(panelInset, targetTop));
    panel.style.setProperty('--ela-course-top', y + 'px');
    if (requested) {
      const x = Math.max(panelInset, Math.min(width - (drag?.width ?? panel.offsetWidth) - panelInset, requested.x));
      panel.style.setProperty('--ela-course-left', x + 'px');
      panel.style.setProperty('--ela-course-right', 'auto');
    } else {
      panel.style.setProperty('--ela-course-right', Math.max(panelInset, width - bounds.right + panelInset) + 'px');
    }
  }
  header.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0 || !event.isPrimary || event.target.closest('button')) return;
    event.preventDefault();
    const { left, top, width } = panel.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX - left, y: event.clientY - top, width };
    header.setPointerCapture(event.pointerId);
    panel.classList.add('is-dragging');
  }, { signal });
  header.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    position = { x: event.clientX - drag.x, y: event.clientY - drag.y };
    positionPanel();
  }, { signal });
  header.addEventListener('lostpointercapture', event => {
    if (event.pointerId !== drag?.id) return;
    drag = null;
    panel.classList.remove('is-dragging');
    if (position) {
      const { left, top } = panel.getBoundingClientRect();
      position = { x: left, y: top };
    }
  }, { signal });
  document.defaultView.addEventListener('resize', () => positionPanel(), { signal });

  const sample = node('img', 'ela-course-sample');
  sample.alt = '';
  sample.draggable = false;
  sample.hidden = true;
  const overview = node('canvas', 'ela-course-camera');
  overview.hidden = true;
  overview.setAttribute('aria-hidden', 'true');
  const overlay = svgNode('svg', { class: 'ela-course-overlay', 'aria-hidden': 'true' });
  const keyHint = node('div', 'ela-course-key-hint');
  const hintShortcut = node('div');
  const touchKey = originalKey();
  keyHint.append(hintShortcut, touchKey);
  keyHint.hidden = true;
  view.append(overview, sample, overlay, keyHint);
  const cursor = svgNode('svg', { class: 'ela-course-cursor', viewBox: '0 0 21 24', 'aria-hidden': 'true' });
  cursor.append(svgNode('path', { d: 'M2 2v17l5-4 4 7 3-2-4-7 7-1Z' }));
  cursor.classList.add('is-hidden');
  const ripple = node('span', 'ela-course-ripple');
  ripple.setAttribute('aria-hidden', 'true');
  root.append(cursor, ripple);
  const run = root.getElementById('task-run');
  const nativeRun = run.onclick;
  const classicControls = root.getElementById('classic-controls');

  async function asset(name) {
    const response = await fetch(new URL(name, media), { signal });
    if (!response.ok) throw Error('Lesson asset: ' + name);
    return response;
  }
  function setTarget(target) {
    if (target === markerTarget) return;
    markerTarget?.classList.remove('ela-course-target');
    markerTarget = target;
    markerTarget?.classList.add('ela-course-target');
  }
  function clickEffect(x, y) {
    if (reducedMotion.matches) return;
    rippleAnimation?.cancel();
    ripple.style.left = x + 'px';
    ripple.style.top = y + 'px';
    rippleAnimation = ripple.animate([
      { transform: 'translate(-50%, -50%) scale(.22)', opacity: 1 },
      { transform: 'translate(-50%, -50%) scale(1.25)', opacity: 0 },
    ], { duration: 780, easing: 'ease-out' });
  }
  function placeCursor(x, y) {
    cursor.style.left = x - 2 + 'px';
    cursor.style.top = y - 2 + 'px';
  }
  function sliderPoint(control, value) {
    const { left, top, width, height } = control.getBoundingClientRect();
    const fraction = (value - Number(control.min)) / (Number(control.max) - Number(control.min));
    return { x: left + 8 + (width - 16) * fraction, y: top + height / 2 };
  }
  function showSliderValue(control, value) {
    const serialized = String(Math.round(value));
    if (control.value !== serialized) control.value = serialized;
    const output = control.parentElement.querySelector('.native-range-value');
    if (output && output.value !== serialized) output.value = serialized;
  }
  function dragSlider(control, value, duration, current, done) {
    const from = Number(control.value);
    const started = performance.now();
    const detour = from === value ? (value + Number(control.min)) / 2 : null;
    function drag(time) {
      if (!current()) return;
      const progress = Math.min(1, (time - started) / duration);
      const smooth = progress * progress * (3 - 2 * progress);
      const display = detour === null ? from + (value - from) * smooth : from + (detour - from) * Math.sin(Math.PI * progress);
      showSliderValue(control, display);
      const point = sliderPoint(control, display);
      placeCursor(point.x, point.y);
      if (progress < 1) sliderFrame = requestAnimationFrame(drag);
      else done(point);
    }
    sliderFrame = requestAnimationFrame(drag);
  }
  function guideSettings(version) {
    const current = () => !signal.aborted && serial === version && currentView().step === setupStep && !waiting;
    if (!current()) return;
    if (resumeIndex >= mapStep || reducedMotion.matches) {
      applySettings();
      analyze();
      return;
    }
    const cues = ['quality', 'scale', 'contrast'].map(key => ({ target: root.getElementById(key), key, value: settings[key], slider: true }));
    cues.push(
      { target: root.getElementById('linear'), key: 'linear', value: settings.linear },
      { target: root.querySelector('.ela-equalization summary'), key: 'equalization', value: settings.equalization },
      { target: run },
    );
    let previous;
    function pointTo(index) {
      if (!current()) return;
      const cue = cues[index];
      const { target, key, value, slider } = cue;
      const bounds = target.getBoundingClientRect();
      const nextPoint = slider ? sliderPoint(target, Number(target.value)) : { x: bounds.left + bounds.width * .65, y: bounds.top + bounds.height * .55 };
      placeCursor(nextPoint.x, nextPoint.y);
      cursor.classList.remove('is-hidden');
      guideAnimation?.cancel();
      guideAnimation = cursor.animate([
        { transform: previous ? 'translate(' + (previous.x - nextPoint.x) + 'px,' + (previous.y - nextPoint.y) + 'px)' : 'translate(34px,29px)', opacity: previous ? 1 : 0 },
        { transform: 'translate(0,0)', opacity: 1 },
      ], { duration: cursorTravelDuration, easing: 'cubic-bezier(.36,.04,.25,1)' });
      previous = nextPoint;
      guideAnimation.finished.then(() => {
        if (!current()) return;
        setTarget(target);
        if (!key) {
          guideTimer = setTimeout(() => { if (current()) analyze(); }, 150);
          return;
        }
        clickEffect(nextPoint.x, nextPoint.y);
        if (slider) {
          dragSlider(target, value, sliderDragDuration, current, point => {
            previous = point;
            controller.tutorial.set(key, value);
            guideTimer = setTimeout(() => pointTo(index + 1), 300);
          });
        } else {
          controller.tutorial.set(key, value);
          guideTimer = setTimeout(() => pointTo(index + 1), 450);
        }
      }, () => {});
    }
    pointTo(0);
  }
  function applySettings() {
    for (const [key, value] of Object.entries(settings)) controller.tutorial.set(key, value);
  }
  function stopGuide() {
    clearTimeout(guideTimer);
    cancelAnimationFrame(sliderFrame);
    guideAnimation?.cancel();
    rippleAnimation?.cancel();
    cursor.classList.add('is-hidden');
    setTarget(null);
  }
  run.addEventListener('click', event => {
    if (currentView().step >= mapStep || automaticClick) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  run.onclick = event => {
    const job = nativeRun.call(run, event);
    if (automaticClick) void finishCalculation(job, serial);
    return job;
  };
  function setImage(layer) {
    if (layer !== presentation) body.scrollTop = 0;
    beforeAnimation?.cancel();
    beforeStamp++;
    beforeReady = false;
    presentation = layer;
    imageResource = layer === 'before' ? new URL(sourceImage.original, media).href : null;
    if (layer === 'before') showMask = false;
    if (imageResource && sample.src !== imageResource) {
      sample.hidden = true;
      sample.src = imageResource;
    }
    sample.hidden = true;
    if (imageResource) showBefore();
    else controller.tutorial.layer(layer === 'ela' ? 'result' : 'source');
    syncComparison();
  }
  function showBefore() {
    if (!imageResource || sample.currentSrc !== imageResource || !sample.complete || !sample.naturalWidth || !sample.hidden) return;
    sample.hidden = false;
    const stamp = beforeStamp;
    const painted = () => {
      if (signal.aborted || stamp !== beforeStamp || presentation !== 'before') return;
      beforeReady = true;
      render();
    };
    if (reducedMotion.matches) requestAnimationFrame(painted);
    else {
      beforeAnimation = sample.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
      beforeAnimation.finished.then(painted, () => {});
    }
  }
  function beforeVisible() {
    return beforeReady && !sample.hidden && sample.style.visibility === 'visible';
  }
  function comparingWithEla() {
    return presentation === 'before' && (keyHeld || touchHeld);
  }
  function syncComparison() {
    controller.setCompareOriginal(presentation === 'ela' && (keyHeld || touchHeld));
    updateGeometry();
    render();
  }
  sample.addEventListener('load', showBefore, { signal });
  sample.addEventListener('error', () => {
    if (!imageResource) return;
    sample.hidden = true;
    sample.removeAttribute('src');
    problem = 'mediaError';
    render();
  }, { signal });
  function originalKey() {
    const key = button(() => {}, 'ela-course-original-key');
    key.textContent = text().touchOriginal;
    key.addEventListener('pointerdown', event => {
      event.preventDefault();
      key.setPointerCapture(event.pointerId);
      touchHeld = true;
      syncComparison();
    }, { signal });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      key.addEventListener(name, () => {
        touchHeld = false;
        syncComparison();
      }, { signal });
    }
    return key;
  }
  function startGuide() {
    demonstrationPending = false;
    const version = serial;
    render();
    requestAnimationFrame(() => guideSettings(version));
  }
  function renderKeyHint() {
    const before = presentation === 'before';
    keyHint.hidden = loading || currentView().step < mapStep || presentation === 'source' || (before && !beforeReady);
    const temporaryEla = comparingWithEla();
    const state = [language(), presentation, beforeReady, temporaryEla, touch.matches].join(':');
    if (keyHint.hidden || hintState === state) return;
    hintState = state;
    const labels = text();
    touchKey.hidden = !touch.matches;
    touchKey.textContent = before ? labels.touchEla : labels.touchOriginal;
    hintShortcut.hidden = touch.matches;
    if (!hintShortcut.hidden) {
      const lead = temporaryEla ? labels.releaseKeyLead : labels.keyLead;
      const tail = temporaryEla ? labels.releaseKeyTail : before ? labels.beforeKeyTail : labels.keyTail;
      hintShortcut.replaceChildren(lead + ' ', node('kbd', '', 'O'), ' ' + tail);
    }
  }
  function render() {
    if (signal.aborted) return;
    const labels = text();
    const { step, layer } = currentView();
    const cameraBusy = !!cameraMove || !!pendingZoom;
    panel.setAttribute('aria-label', labels.title);
    heading.textContent = labels.title;
    progress.textContent = viewLabel(currentView()) + ' / ' + labels.steps.length;
    header.title = labels.move;
    close.setAttribute('aria-label', labels.close);
    close.title = labels.close;
    const before = layer === 'before';
    const [title, detail] = before ? [labels.toBefore, labels.before[step - mapStep - 1]] : labels.steps[step];
    if (stepTitle.textContent !== title || explanation.textContent !== detail) {
      stepTitle.textContent = title;
      explanation.textContent = detail;
    }
    shortcuts.hidden = step !== 0;
    if (step === 0) {
      for (const [index, key] of labels.keys.entries()) keyboardKeys[index].textContent = key;
      [navigationHelp.textContent, compareHelp.textContent] = labels.keyboard;
    }
    navigation.setAttribute('aria-label', labels.navigation);
    const backLabel = before ? labels.toEla : labels.back;
    back.title = backLabel;
    back.setAttribute('aria-label', backLabel);
    back.disabled = viewIndex === 0 || loading || waiting || cameraBusy;
    replay.textContent = labels.replay;
    const demoStep = step === setupStep;
    const hasResult = demoStep && controller.tutorial.result();
    replay.hidden = step !== mapStep && !(demoStep && !demonstrationPending && !waiting);
    replay.disabled = loading || waiting;
    toggle.hidden = loading || !region()?.annotations.some(annotation => annotation.mask);
    toggle.textContent = showMask ? labels.hideMask : labels.showMask;
    toggle.setAttribute('aria-pressed', String(showMask));
    next.disabled = loading || waiting || cameraBusy ||
      (demoStep && !hasResult && !demonstrationPending && !problem) || (before && !beforeVisible() && !problem);
    const forwardLabel = problem ? labels.retry : demoStep ? (hasResult ? labels.displayMap : demonstrationPending && !loading ? labels.start : labels.playing) :
      step === mapStep ? labels.focus :
      region() && !before ? labels.reveal : viewIndex === views.length - 1 ? labels.done : labels.next;
    nextLabel.textContent = forwardLabel;
    next.title = forwardLabel;
    next.setAttribute('aria-label', forwardLabel);
    run.inert = step < mapStep && !waiting;
    classicControls.inert = demoStep;
    status.textContent = problem ? labels[problem] : loading || (presentation === 'before' && !beforeReady) ? labels.loading : waiting ? labels.waiting : '';
    status.hidden = !status.textContent;
    renderKeyHint();
    rememberView();
  }
  function updateGeometry() {
    if (signal.aborted || !imageLoaded) return;
    geometry = controller.tutorial.geometry();
    if (cameraMove && geometry) {
      const { committed, from, destination } = cameraMove;
      const reference = committed ? destination : from;
      const matches = geometry.x === reference.x && geometry.y === reference.y && geometry.scale === reference.scale;
      if (committed ? matches : !matches) finishCamera();
    }
    overlay.setAttribute('visibility', geometry && !cameraMove && !pendingZoom ? 'visible' : 'hidden');
    const temporaryEla = comparingWithEla();
    const visibility = geometry && !temporaryEla ? 'visible' : 'hidden';
    if (sample.style.visibility !== visibility) {
      sample.style.visibility = visibility;
      if (beforeReady) render();
    }
    if (!geometry || cameraMove || pendingZoom) return;
    rememberView();
    const { width, height, x, y, scale, viewportWidth, viewportHeight, comparingOriginal } = geometry;
    const key = [width,height,x,y,scale,viewportWidth,viewportHeight,viewIndex,loading,showMask,presentation,temporaryEla,comparingOriginal,language()].join(':');
    if (lastGeometry === key) return;
    lastGeometry = key;
    Object.assign(sample.style, { left: x + 'px', top: y + 'px', width: width * scale + 'px', height: height * scale + 'px' });
    overlay.setAttribute('viewBox', '0 0 ' + viewportWidth + ' ' + viewportHeight);
    overlay.replaceChildren();
    const focused = region();
    if (loading || !focused) return;
    const guides = text().guides;
    const xAt = value => x + scale * value;
    const yAt = value => y + scale * value;
    function annotate(bounds, [title, detail], kind, { box = true, above = true } = {}) {
      const [x0, y0, x1, y1] = bounds;
      const px = xAt(x0), py = yAt(y0);
      const right = xAt(x1), bottom = yAt(y1);
      if (box) overlay.append(svgNode('rect', { class: kind, x: px, y: py, width: right - px, height: bottom - py, rx: '11' }));
      if (right < 0 || px > viewportWidth || bottom < 0 || py > viewportHeight) return;
      const cardWidth = Math.min(215, Math.round(viewportWidth * .42));
      const cx = Math.max(8, Math.min((px + right - cardWidth) / 2, viewportWidth - cardWidth - 8));
      const callout = svgNode('foreignObject', { x: cx, y: 0, width: cardWidth, height: 175 });
      const note = node('div', 'ela-course-note' + (kind === 'ela-course-witness' ? ' is-witness' : ''));
      note.append(node('strong', '', title), node('p', '', detail));
      callout.append(note);
      const noteKey = cardWidth + ':' + title + ':' + detail;
      let cardHeight = noteHeights.get(noteKey);
      if (!cardHeight) {
        overlay.append(callout);
        cardHeight = Math.ceil(note.getBoundingClientRect().height);
        noteHeights.set(noteKey, cardHeight);
        callout.remove();
      }
      const gap = viewportWidth < 490 ? 5 : 12;
      const canAbove = py >= cardHeight + gap + 4, canBelow = viewportHeight - bottom >= cardHeight + gap + 4;
      const onTop = above ? canAbove : !canBelow && canAbove;
      if (!canAbove && !canBelow) return;
      const cy = onTop ? py - cardHeight - gap : bottom + gap;
      const leaderX = Math.max(cx + 12, Math.min((px + right) / 2, cx + cardWidth - 12));
      overlay.append(svgNode('line', { class: kind, x1: leaderX, x2: leaderX, y1: onTop ? cy + cardHeight : cy, y2: onTop ? py : bottom }));
      callout.setAttribute('y', cy);
      callout.setAttribute('height', cardHeight);
      overlay.append(callout);
    }
    function mask(region, value, above = true) {
      if (!region) return;
      overlay.append(svgNode('path', { class: 'ela-course-outline', d: region.path, transform: 'translate(' + x + ' ' + y + ') scale(' + scale + ')' }));
      annotate(region.bounds, value, 'ela-course-outline', { box: false, above });
    }
    const showingEla = presentation === 'ela' || temporaryEla;
    for (const guide of focused.annotations) {
      const outline = guide.outline && outlines.lionesses.regions[guide.outline];
      if (guide.mask && showMask) {
        mask(outline, guides[guide.map], guide.above);
      } else if (showingEla || guide.before) {
        const label = comparingOriginal ? guide.jpeg ?? guide.map : showingEla ? guide.map : guide.before;
        annotate(guide.bounds ?? outline.bounds, guides[label], guide.witness ? 'ela-course-witness' : 'ela-course-outline', { above: guide.above });
      }
    }
    if (annotatedStep !== viewIndex && overlay.childElementCount) {
      annotatedStep = viewIndex;
      noteAnimation?.cancel();
      if (!reducedMotion.matches) noteAnimation = overlay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
    }
  }
  function frame() {
    advanceAfterCalculation();
    if (pendingZoom && controller.tutorial.geometry()) {
      const target = pendingZoom;
      pendingZoom = null;
      zoomTo(target);
      render();
    }
    updateGeometry();
  }
  const framing = () => region()?.frame;
  function clearCameraWindow() {
    cameraWindow = null;
    overview.width = overview.height = 0;
  }
  function prepareCameraWindow(from, destination) {
    // Each visible edge in image coordinates stays between its two endpoint positions.
    const bounds = {
      left: Math.min(-from.x / from.scale, -destination.x / destination.scale),
      top: Math.min(-from.y / from.scale, -destination.y / destination.scale),
      right: Math.max((from.viewportWidth - from.x) / from.scale, (destination.viewportWidth - destination.x) / destination.scale),
      bottom: Math.max((from.viewportHeight - from.y) / from.scale, (destination.viewportHeight - destination.y) / destination.scale),
    };
    const dpr = Math.min(document.defaultView.devicePixelRatio || 1, 2);
    const request = controller.tutorial.cameraRead(bounds, Math.max(from.scale, destination.scale) * dpr);
    if (!request) return null;
    const { surface, tile } = request;
    const key = [tile.x, tile.y, tile.w, tile.h, tile.step].join(':');
    if (cameraWindow?.surface === surface && cameraWindow.key === key) return cameraWindow.ready;
    clearCameraWindow();
    const entry = { surface, key };
    cameraWindow = entry;
    entry.ready = surface.readSampledDisplayPixels(tile).then(pixels => {
      if (signal.aborted || cameraWindow !== entry) return null;
      overview.width = pixels.width;
      overview.height = pixels.height;
      overview.style.clipPath = 'inset(0 ' + (pixels.width - tile.w / tile.step) + 'px ' +
        (pixels.height - tile.h / tile.step) + 'px 0)';
      const context = overview.getContext('2d');
      const image = context.createImageData(pixels.width, pixels.height);
      for (let rgb = 0, rgba = 0; rgb < pixels.data.length; rgb += 3, rgba += 4) {
        image.data[rgba] = pixels.data[rgb];
        image.data[rgba + 1] = pixels.data[rgb + 1];
        image.data[rgba + 2] = pixels.data[rgb + 2];
        image.data[rgba + 3] = 255;
      }
      context.putImageData(image, 0, 0);
      return tile;
    }).catch(() => {
      if (cameraWindow === entry) clearCameraWindow();
      return null;
    });
    return entry.ready;
  }
  function stopCamera() {
    const move = cameraMove;
    cameraMove = null;
    pendingZoom = null;
    overview.hidden = true;
    move?.animation?.cancel();
  }
  function finishCamera() {
    stopCamera();
    if (currentView().layer === 'before' && presentation !== 'before') setImage('before');
    else render();
  }
  async function zoomTo(target) {
    const from = controller.tutorial.geometry();
    const destination = controller.tutorial.focus(target, { preview: true });
    if (reducedMotion.matches || !from || !destination ||
        (from.scale === destination.scale && from.x === destination.x && from.y === destination.y)) {
      controller.tutorial.focus(target);
      finishCamera();
      return;
    }
    const move = { from, destination, committed: false };
    cameraMove = move;
    updateGeometry();
    const tile = await prepareCameraWindow(from, destination);
    if (cameraMove !== move || signal.aborted) return;
    if (tile) {
      const transform = ({ x, y, scale }) => 'translate(' + (x + tile.x * scale) + 'px,' +
        (y + tile.y * scale) + 'px) scale(' + scale * tile.step + ')';
      overview.hidden = false;
      move.animation = overview.animate([
        { transform: transform(from) }, { transform: transform(destination) },
      ], { duration: zoomDuration, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'forwards' });
      try { await move.animation.finished; } catch { return; }
      if (cameraMove !== move || signal.aborted) return;
    }
    // Keep the moving view visible until the native renderer has painted the destination.
    move.committed = true;
    controller.tutorial.focus(target);
    updateGeometry();
  }
  for (const name of ['pointerdown', 'wheel']) {
    view.addEventListener(name, () => {
      if (!cameraMove && !pendingZoom) return;
      finishCamera();
      updateGeometry();
    }, { capture: true, passive: true, signal });
  }
  function analyze() {
    stopGuide();
    if (run.disabled) {
      problem = 'error';
      render();
      return;
    }
    const bounds = run.getBoundingClientRect();
    const x = bounds.left + bounds.width * .65, y = bounds.top + bounds.height * .55;
    if (!reducedMotion.matches) {
      placeCursor(x, y);
      cursor.classList.remove('is-hidden');
      clickEffect(x, y);
    }
    problem = null;
    calculationComplete = false;
    waiting = true;
    render();
    automaticClick = true;
    try { run.click(); } finally { automaticClick = false; }
  }
  async function finishCalculation(job, version) {
    try {
      await job;
      if (signal.aborted || version !== serial) return;
      if (!controller.tutorial.result()) throw Error('The ELA did not produce a final result');
      calculationComplete = true;
      advanceAfterCalculation();
    } catch {
      if (signal.aborted || version !== serial) return;
      stopGuide();
      waiting = false;
      problem = 'error';
      render();
    }
  }
  function advanceAfterCalculation() {
    if (!calculationComplete || !waiting || currentView().step !== setupStep || !controller.tutorial.result({ painted: true })) return;
    const version = serial;
    calculationComplete = false;
    queueMicrotask(() => {
      if (signal.aborted || version !== serial) return;
      waiting = false;
      const target = resumeIndex >= mapStep ? resumeIndex : mapStep;
      resumeIndex = -1;
      void go(target);
    });
  }
  async function go(index, { play = false } = {}) {
    const destination = views[index];
    if (signal.aborted || !destination) return;
    const version = ++serial;
    const previous = currentView();
    stopGuide();
    stopCamera();
    noteAnimation?.cancel();
    calculationComplete = false;
    annotatedStep = null;
    viewIndex = index;
    body.scrollTop = 0;
    demonstrationPending = destination.step === setupStep && !play && !controller.tutorial.result();
    problem = null;
    showMask = false;
    if (!imageLoaded) {
      loading = true;
      sample.hidden = true;
      sample.removeAttribute('src');
      updateGeometry();
      render();
      try {
        const [response, shape] = await Promise.all([
          asset(sourceImage.edited),
          lesson.outlines && (outlines ?? asset(lesson.outlines).then(result => result.json())),
        ]);
        const bytes = await response.blob();
        if (signal.aborted || serial !== version) return;
        outlines = shape;
        await controller.load(new File([bytes], sourceImage.name, { type: 'image/jpeg' }));
        if (signal.aborted || serial !== version) return;
        const source = controller.input().source;
        if (source?.width !== sourceImage.width || source.height !== sourceImage.height) throw Error('Unexpected lesson image size');
        imageLoaded = true;
      } catch (error) {
        if (signal.aborted || serial !== version) return;
        console.debug('SHERLOQ ELA tutorial could not prepare its example.', error);
        problem = 'mediaError';
        return;
      } finally {
        if (serial === version) {
          loading = false;
          render();
        }
      }
    }
    if (signal.aborted || serial !== version) return;
    if (destination.step === setupStep && (play || demonstrationPending)) {
      clearCameraWindow();
      controller.tutorial.reset();
    }
    const differentStep = previous.step !== destination.step;
    const toWholeMap = destination.step === mapStep && previous.step > mapStep;
    const target = framing() ?? (toWholeMap ? [0, 0, sourceImage.width, sourceImage.height] : null);
    const transition = differentStep && target && !reducedMotion.matches;
    if (transition) pendingZoom = target;
    setImage(transition ? 'ela' : destination.layer);
    if (transition) {
      if (pendingZoom && !controller.tutorial.geometry()) controller.fit();
      frame();
    } else if (differentStep || index === 0) {
      if (target) controller.tutorial.focus(target);
      else controller.fit();
    }
    updateGeometry();
    render();
    if (play) startGuide();
  }
  function forward() {
    if (signal.aborted || next.disabled) return;
    if (problem === 'mediaError') {
      if (presentation !== 'before') return go(viewIndex, { play: (automaticSetup || resumeIndex >= mapStep) && currentView().step === setupStep });
      problem = null;
      return setImage('before');
    }
    if (currentView().step === setupStep) {
      if (problem) return go(setupStep, { play: true });
      if (!controller.tutorial.result()) return startGuide();
    }
    if (viewIndex === views.length - 1) { forgetPosition(); return onComplete(); }
    return go(viewIndex + 1);
  }
  function retreat() {
    if (signal.aborted || back.disabled) return;
    if (viewIndex <= mapStep) forgetPosition();
    return go(viewIndex - 1);
  }
  function keydown(event) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
        event.composedPath()[0]?.closest?.('input, select, textarea, [contenteditable]:not([contenteditable="false"]), [role="slider"]')) return false;
    event.preventDefault();
    if (!event.repeat) (event.key === 'ArrowLeft' ? retreat : forward)();
    return true;
  }
  let previousSize;
  const resize = new ResizeObserver(() => {
    positionPanel();
    const size = view.clientWidth + ':' + view.clientHeight;
    if (size === previousSize) return;
    previousSize = size;
    if (loading || !imageLoaded || !view.clientWidth || !view.clientHeight) return;
    if (pendingZoom) {
      controller.fit();
      return;
    }
    if (cameraMove && view.clientWidth === cameraMove.destination.viewportWidth && view.clientHeight === cameraMove.destination.viewportHeight) return;
    finishCamera();
    const target = framing();
    if (target) controller.tutorial.focus(target);
    else controller.fit();
  });
  resize.observe(view);
  positionPanel();
  render();
  if (resumeIndex >= mapStep) void go(setupStep, { play: true });
  else void go(0, { play: automaticSetup });
  return { frame, keydown, setCompareOriginal(value){keyHeld=value;syncComparison();}, translate(){render();updateGeometry();}, dispose() {
    lifetime.abort();
    resize.disconnect();
    stopGuide();
    stopCamera();
    clearCameraWindow();
    noteAnimation?.cancel();
    beforeAnimation?.cancel();
    run.onclick = nativeRun;
    panel.remove();
    overview.remove();
    overlay.remove();
    sample.remove();
    keyHint.remove();
    cursor.remove();
    ripple.remove();
  } };
}
