(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const data = JSON.parse(byId('payload').textContent);
  byId('payload').remove();
  const {accepted, statuses, axes, routes, proofs} = data;
  const format = new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 4});
  const tiny = new Intl.NumberFormat('fr-FR', {notation:'scientific', maximumFractionDigits:2});
  const n = value => value == null ? '—' :
    (value > 0 && value < .0001 ? tiny : format).format(value);
  const unit = (value, label) => value == null ? '—' : n(value) + ' ' + label;
  const count = (value, noun, plural = noun+'s') => n(value)+' '+(value > 1 ? plural : noun);
  const success = status => accepted.includes(status);
  const failed = status => status.startsWith('FAILED_') || ['CRASHED','HARNESS_ERROR','TIMEOUT'].includes(status);
  const tone = status => success(status) ? 'good' : failed(status) ? 'bad' :
    ['NOT_ASSESSED','SKIPPED','PENDING'].includes(status) ? 'dim' : 'warn';
  const bucket = status => success(status) ? 'pass' : failed(status) ? 'fail' :
    status === 'NOT_ASSESSED' ? 'missing' : 'other';
  const label = status => statuses[status] || statuses.NOT_ASSESSED;
  const join = values => values.filter(Boolean).join(' · ');
  function add(parent, tag, value, css) {
    const element = document.createElement(tag);
    if (value != null) element.textContent = value;
    if (css) element.className = css;
    parent.append(element);
    return element;
  }
  function table(id, title, labels, numeric) {
    const table = add(byId(id), 'table');
    add(table, 'caption', title);
    const heading = add(add(table,'thead'), 'tr');
    labels.forEach((text,i) => { add(heading,'th',text,i>=numeric?'number':'').scope='col'; });
    const body = add(table, 'tbody');
    return (fields, styles=[]) => {
      const row = add(body,'tr');
      fields.forEach((text,i) => {
        const cell = add(row,i?'td':'th',text,[(i>=numeric?'number':''),styles[i]].filter(Boolean).join(' '));
        if (!i) cell.scope = 'row';
      });
    };
  }
  const decision = code => ['Accepté','Incident technique','Résultats à examiner','Incomplet'][code] || 'En attente';
  const color = code => code===0?'good':code===1||code===2?'bad':'warn';
  const name = step => 'Étape '+n(step.position)+' · '+step.target;
  function suite({steps,stats}) {
    byId('etapes').hidden=false;
    byId('link-steps').hidden=false;
    byId('context').textContent=join([count(steps.length,'étape'),decision(stats.exitCode)]);
    byId('perimeter').textContent=join([count(stats.selected,'tâche'),
      count(new Set(steps.map(s=>s.target)).size,'navigateur')]);
    byId('summary').textContent='Les nombres ci-dessus portent sur les tâches individuelles. Les prérequis, les contrôles par paires et les comparaisons entre étapes comptent aussi dans le verdict du scénario.';
    const select=byId('step-select');
    const available=new Map();
    const template=byId('detail').cloneNode(true);
    for (const step of steps) {
      const li=add(byId('step-list'),'li');
      const body=add(li,'div');
      add(body,'h3',name(step));
      const state=step.blocked.length?'Étape bloquée':decision(step.exitCode);
      add(body,'p',join([state,count(step.finished,'tâche terminée','tâches terminées')+' sur '+n(step.selected),
        count(step.accepted,'acceptée'),step.pending?n(step.pending)+' en attente':null]),color(step.exitCode));
      if(step.after.length) add(body,'p',join(['Prérequis',step.after.map(k=>'étape '+k).join(', '),
        step.blocked.length?'En attente de '+step.blocked.map(k=>'l’étape '+k).join(', '):null]));
      if(step.comparison) {
        const c=step.comparison;
        add(body,'p',join(['Comparaison avec l’étape '+c.baseline,
          c.complete?count(c.paired,'paire alignée','paires alignées'):'En attente des deux bilans',
          c.sourceFailed?'Étape de départ non acceptée':
            c.complete?(c.exitCode===0?'Aucun écart signalé':'Écarts à examiner'):null]));
        if(c.issues.length) add(body,'p',join(c.issues.map(([reason,k])=>reason+' ('+n(k)+')')),'warn');
      }
      if(step.detail?.stats.ela)
        add(body,'p','Paires ELA · '+decision(step.detail.stats.ela.exitCode),color(step.detail.stats.ela.exitCode));
      if(!step.detail) continue;
      const button=add(li,'button','Voir le détail');
      button.type='button';
      button.setAttribute('aria-controls','detail');
      button.setAttribute('aria-label','Voir le détail · '+name(step));
      button.addEventListener('click',()=>show(step.position,true));
      available.set(step.position,{button,li,step});
      add(select,'option',name(step)).value=String(step.position);
    }
    if(!available.size) {
      byId('navigation').hidden=byId('detail').hidden=true;
      document.querySelector('.skip').href='#etapes';
      document.querySelector('.skip').textContent='Aller aux étapes';
      document.querySelector('#etapes>p').textContent='Aucun diagnostic d’étape disponible pour le moment.';
      return;
    }
    byId('stepbar').hidden=false;
    select.addEventListener('change',()=>show(+select.value,false));
    function show(position,focus) {
      const active=available.get(position);
      select.value=String(position);
      for (const [k,{button,li}] of available) {
        li.classList.toggle('current',k===position);
        button.setAttribute('aria-pressed',String(k===position));
      }
      // Reattach the existing controls on return to preserve filters, page and expanded cases.
      if(!active.view) {
        active.view=template.cloneNode(true);
        byId('detail').replaceWith(active.view);
        detail(active.step.detail,active.step);
      } else if (active.view!==byId('detail')) byId('detail').replaceWith(active.view);
      if(focus) byId('titre-mesures').focus();
    }
    show(available.keys().next().value,false);
  }

  function detail(model,step) {
    const {stats,records,required} = model;
    const perimeter = join([
      count(stats.selected,'tâche')+(model.total > 1 && model.partition != null ?
        ' sur les '+n(stats.wholePlan)+' du plan complet' : ''),
      count(stats.uniqueEncodedInputs,'entrée distincte','entrées distinctes'),
      count(stats.attempts,'tentative')+(stats.retries?' dont '+count(stats.retries,'reprise'):''),
      stats.recoveredJobs?count(stats.recoveredJobs,'tâche acceptée après reprise','tâches acceptées après reprise'):null
    ]);
    if(step) {
      byId('titre-mesures').textContent=name(step);
      add(byId('step-context'),'p',perimeter);
    } else {
      const fraction = model.partition == null ? 'Regroupement de '+count(model.total,'fraction') :
        model.total === 1 ? 'Plan complet' : 'Fraction '+model.partition+' sur '+model.total;
      byId('context').textContent = join([model.target, fraction,decision(stats.exitCode)]);
      byId('perimeter').textContent=perimeter;
      const unresolved = stats.finished-stats.accepted;
      byId('summary').textContent = unresolved ?
        count(unresolved,'tâche terminée','tâches terminées')+
          (unresolved > 1 ? ' n’ont pas été acceptées.' : ' n’a pas été acceptée.')+
          ' Le détail distingue les échecs, les cas écartés et les résultats sans conclusion.' :
        'Une tâche terminée a reçu un verdict. L’acceptation dépend des exigences du profil.';
    }
    if(stats.ela) {
      const p=stats.ela;
      add(byId('ela'),'h3',join(['Contrôle des paires ELA',decision(p.exitCode)]),color(p.exitCode));
      add(byId('ela'),'p',join([count(p.selected,'paire'),count(p.passed,'succès','succès'),count(p.failed,'échec'),
        n(p.inconclusive)+' sans conclusion',n(p.pending)+' en attente']));
      add(byId('ela'),'p','Le contrôle compare le rendu égalisé à celui attendu à partir de la sortie de base. Un écart affecte le verdict global. Le filtre correspondant regroupe les deux tâches de chaque paire concernée.');
    }
    for (const [reason, total] of model.stops)
      add(byId(step?'step-context':'stops'),'p',join([reason,model.partition==null?count(total,'fraction'):null]),'warn');
    const terms = ['le fonctionnement','la validité scientifique','la voie de calcul','la libération des ressources',
      'la mémoire','le temps de calcul','la reprise','l’accord entre voies','la référence indépendante',
      'le décodage de la mire'];
    const criteria = terms.filter((a,i)=>required[i]);
    const [maxBatch,maxPreview,maxFinal,maxMemory] = model.limits;
    const series = new Intl.ListFormat('fr-FR');
    byId('requirements').textContent = 'Le profil exige un résultat positif pour '+series.format(criteria)+'.'+
      (maxBatch!=null?' Durée maximale par lot de '+unit(maxBatch,'ms')+'.':'')+
      (maxPreview!=null?' Premier aperçu sous '+unit(maxPreview,'ms')+'.':'')+
      (maxFinal!=null?' Rendu final sous '+unit(maxFinal,'ms')+'.':'')+
      (maxMemory!=null?' Plafond de mémoire comptabilisée de '+unit(maxMemory,'Mio')+'.':'');
    const axisRow = table('axes','Verdicts des tâches terminées',['Axe','Réussi','Échec','Autre','Non évalué'],1);
    axes.forEach((axis,i)=>{
      const tally = {pass:0,fail:0,missing:0,other:0};
      for (const row of records) if(row.status!=='PENDING') tally[bucket(row.axes[i])]++;
      axisRow([axis,n(tally.pass),n(tally.fail),n(tally.other),n(tally.missing)],
              ['',tally.pass?'good':'',tally.fail?'bad':'']);
    });
    add(byId('axes'),'p','La colonne « Autre » regroupe les résultats sans conclusion, les voies indisponibles et les cas écartés.','note');
    const grouped = new Map(), routeCounts = new Map();
    function noteGroup(kind,text,times) {
      const key = kind+' '+text;
      if (!grouped.has(key)) grouped.set(key,{kind,text,hits:0,tasks:0});
      const group = grouped.get(key);
      group.hits+=times;
      group.tasks++;
      return key;
    }
    const norm = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    records.forEach((row,index)=>{
      row.index=index+1;
      row.search=norm(row.name+' '+row.case);
      row.groups=row.issues.map(text=>noteGroup('incident',text,1));
      for (const [text,total] of row.warnings) row.groups.push(noteGroup('warning',text,total));
      for (const mode of row.modes) {
        const key=[mode.asked,mode.seen,mode.proof].join('|');
        if (!routeCounts.has(key)) routeCounts.set(key,{mode,count:0});
        routeCounts.get(key).count++;
      }
    });
    if (routeCounts.size) {
      const routeRow = table('routes','Voies par passage déclaré',['Demandée','Observée','Preuve','Nombre'],3);
      for(const {mode,count} of routeCounts.values())
        routeRow([routes[mode.asked],routes[mode.seen],proofs[mode.proof],n(count)]);
    } else add(byId('routes'),'p','Aucun passage déclaré.');
    const times = table('times','Durées mesurées',['Périmètre','Nombre','Médiane','95ᵉ centile'],1);
    stats.timing.forEach((entry,i)=>{
      const title = ['Import du lot','Calcul du lot','Tâche avec reprises'][i];
      times([title,n(entry.n),unit(entry.median,i===2?'s':'ms'),unit(entry.p95,i===2?'s':'ms')]);
    });
    add(byId('times'),'p','Les temps des lots terminés et ceux des tâches avec reprises couvrent des étapes différentes.','note');

    const controls = ['status','asked','seen','axis','outcome','issue','sort'].map(byId);
    const [state,asked,seen,axis,outcome,issue,sort] = controls;
    const query = byId('recherche');
    function option(select,value,text) { add(select,'option',text).value=value; }
    option(state,'','Tous les états');
    option(state,'finished','Terminées');
    option(state,'approved','Acceptées');
    option(state,'review','Terminées sans acceptation');
    option(state,'warning','Avec avertissement');
    const activeStatuses = new Set(records.map(r=>r.status));
    for (const [id,text] of Object.entries(statuses)) if(activeStatuses.has(id)) option(state,id,text);
    for (const select of [asked,seen]) {
      option(select,'','Toutes');
      for (const [id,text] of Object.entries(routes)) {
        if(select===asked ? ['unknown','multiple'].includes(id) : id==='auto') continue;
        option(select,id,text);
      }
    }
    option(axis,'','Tous les axes');
    axes.forEach((text,index)=>option(axis,String(index),text));
    option(outcome,'','Tous les résultats');
    option(outcome,'pass','Réussi');
    option(outcome,'fail','Échec');
    option(outcome,'other','Autre ou sans conclusion');
    option(outcome,'missing','Non évalué');
    option(issue,'','Tous');
    const sortedGroups=[...grouped].sort((a,b)=>b[1].tasks-a[1].tasks);
    for (const [key,group] of sortedGroups)
      option(issue,key,(group.kind==='warning'?'Avertissement · ':'Incident · ')+group.text);
    for (const [cause,total] of model.infra)
      add(byId('infrastructure'),'p','Démarrage · '+cause+' · '+count(total,'incident'));
    if (!grouped.size) {
      add(byId('groups'),'p','Aucun incident ni avertissement associé aux tâches dans le bilan.');
    } else {
      add(byId('infrastructure'),'p','Choisissez un motif pour isoler les tâches concernées. Une tâche peut apparaître dans plusieurs groupes.');
      byId('groups').className='groups';
      for (const kind of ['incident','warning']) {
        const box = add(byId('groups'),'div');
        add(box,'h3',kind==='warning'?'Avertissements du navigateur':'Incidents et limites');
        const items=sortedGroups.filter(([,g])=>g.kind===kind);
        if(!items.length) add(box,'p','Aucun signalement.');
        let more;
        items.forEach(([key,group],i)=>{
          if (i===5) {
            more=add(box,'details');
            add(more,'summary','Autres motifs ('+n(items.length-5)+')');
          }
          const b=add(more||box,'button');
          b.type='button';
          add(b,'span',group.text);
          add(b,'strong',join([group.hits!==group.tasks?n(group.hits)+' fois':null,count(group.tasks,'tâche')]));
          b.addEventListener('click',()=>{reset();issue.value=key;apply();issue.focus();});
        });
      }
    }

    function verdicts(parent,values) {
      const facts = add(parent,'dl',null,'facts');
      values.forEach((value,i)=>{
        const pair=add(facts,'div');
        add(pair,'dt',axes[i]);add(pair,'dd',label(value),tone(value));
      });
    }
    function source(parent,output,i,mode) {
      const box=add(parent,'div',null,'source');
      add(box,'p',join(['Source '+(i+1),mode.seen!==output.seen?'Observation '+routes[output.seen]:null,
        count(output.exports,'sortie'),output.scope]));
      const [passed,total]=output.checks;
      add(box,'p',join([label(output.verdict),total?n(passed)+' sur '+count(total,'contrôle'):null,output.note]),tone(output.verdict));
      if(output.proof.length) add(box,'p',output.proof.join(' · '));
      for (const diff of output.differences) {
        const changed=diff.changedPixels;
        add(box,'p',join([diff.source,diff.mask?'Masque':null,diff.description,
          changed==null?null:count(changed,'pixel différent','pixels différents'),
          diff.alphaChanged==null?null:'Alpha modifié sur '+count(diff.alphaChanged,'pixel'),
          diff.maxAbs==null?null:'Écart maximal de '+n(diff.maxAbs),
          diff.mae==null?null:'Écart absolu moyen de '+n(diff.mae),diff.verdict?label(diff.verdict):null,diff.note]),
          diff.verdict?tone(diff.verdict):changed>0?'warn':'');
      }
    }
    function modeView(parent,mode) {
      const section=add(parent,'div',null,'mode');
      add(section,'h3',join(['Demande '+routes[mode.asked],'Observation '+routes[mode.seen],
        proofs[mode.proof],label(mode.status)]));
      if(mode.note) add(section,'p',mode.note,'warn');
      const timings=join(['importMs','batchMs','elapsedMs'].map((k,i)=>mode[k]==null?null:
        ['Import ','Calcul du lot ','Durée du mode '][i]+unit(mode[k],'ms')));
      if(timings) add(section,'p',timings);
      if(mode.accountedMiB!=null) add(section,'p','Pic de mémoire comptabilisée relevé · '+unit(mode.accountedMiB,'Mio'));
      if(mode.batch) {
        const b=mode.batch;
        add(section,'p',join([count(b.initial,'appel initial','appels initiaux'),count(b.retried,'appel repris','appels repris'),
          count(b.retained,'résultat conservé','résultats conservés'),n(b.ok)+' sur '+n(b.final)+' résultats finaux contrôlés avec succès']));
      }
      if(mode.gesture) {
        const g=mode.gesture;
        add(section,'p',join(['Geste synthétique',count(g.inputs,'valeur'),g.local?'Réglage local uniquement':
          join([count(g.computed,'calcul','calculs'),count(g.presented,'aperçu présenté','aperçus présentés'),
            'Premier aperçu '+unit(g.firstPresentationMs,'ms'),'Résultat après relâchement '+unit(g.finalMs,'ms')])]));
      }
      mode.images.forEach((output,i)=>source(section,output,i,mode));
      const per=add(section,'details');
      add(per,'summary','Verdicts de cette voie');
      verdicts(per,mode.axes);
    }
    function expand(details,row) {
      const body=add(details,'div',null,'body');
      add(body,'p',join(['Budget '+unit(row.budget,'s'),count(row.attempts.length,'tentative'),
        row.receipts?count(row.receipts,'reçu en attente','reçus en attente'):null]));
      if(row.attempts.length>1 || row.attempts.some(a=>a.cause))
        row.attempts.forEach((a,i)=>add(body,'p',join(['Tentative '+(i+1),label(a.status),unit(a.seconds,'s'),a.cause])));
      if(row.issues.length) add(body,'p',row.issues.join(' · '),'warn');
      for (const pair of row.ela||[]) add(body,'p',join([pair.base?'ELA de base':'ELA égalisée',
          'Paire avec la tâche '+n(pair.other),routes[pair.mode],label(pair.status)]),tone(pair.status));
      for(const [text,amount] of row.warnings) add(body,'p','Avertissement · '+text+' · '+n(amount)+' fois','warn');
      if(row.gap) add(body,'p','Les sorties du passage précédent ont été libérées. La comparaison entre voies est incomplète.','warn');
      verdicts(body,row.axes);
      if(!row.modes.length) add(body,'p',join(['Aucun passage déclaré',row.requested.length?'Demande '+row.requested.map(k=>routes[k]).join(', '):null]));
      if(row.excluded.length) add(body,'p','Voies écartées par le plan · '+row.excluded.map(k=>routes[k]).join(', '));
      row.modes.forEach(m=>modeView(body,m));
    }
    function card(row) {
      const details=add(byId('list'),'details',null,'task');
      const summary=add(details,'summary');
      const name=add(summary,'span');
      add(name,'strong',n(row.index)+' · '+row.name);
      add(name,'small',join([row.case||unit(row.size,'Mpx'),'Répétition '+n(row.repeat),
        model.total>1?'Fraction '+row.shard:null,row.warnings.length?'Avec avertissement':null]));
      add(summary,'span',label(row.status),'verdict '+tone(row.status));
      add(summary,'span',unit(row.seconds,'s'),'duration');
      details.addEventListener('toggle',()=>{if(details.open && details.children.length===1) expand(details,row);});
    }
    const limit=25;
    let page=0, matches=[];
    function render() {
      const start=page*limit, end=Math.min(matches.length,start+limit);
      byId('list').replaceChildren();
      byId('count').textContent=join([count(matches.length,'tâche')+' sur '+n(records.length),
        matches.length>limit?n(start+1)+' à '+n(end):null]);
      byId('prev').disabled=page===0;
      byId('next').disabled=end>=matches.length;
      for(let i=start;i<end;i++) card(matches[i]);
    }
    function apply() {
      const words=norm(query.value.trim()).split(/\s+/);
      const filter=state.value;
      matches=records.filter(row=>{
        if(!words.every(w=>row.search.includes(w))) return false;
        if(filter==='approved' && !success(row.status)) return false;
        if(filter==='finished' && row.status==='PENDING') return false;
        if(filter==='review' && (row.status==='PENDING'||success(row.status))) return false;
        if(filter==='warning' && !row.warnings.length) return false;
        if(Object.hasOwn(statuses,filter) && filter!==row.status) return false;
        if(asked.value && !row.requested.includes(asked.value)) return false;
        if(seen.value && !row.modes.some(m=>m.seen===seen.value && (!asked.value||asked.value===m.asked))) return false;
        if(axis.value!=='' && (row.status==='PENDING' || (outcome.value &&
          bucket(row.axes[+axis.value])!==outcome.value))) return false;
        return !issue.value||row.groups.includes(issue.value);
      });
      if(sort.value==='time') matches.sort((a,b)=>(b.seconds??-1)-(a.seconds??-1));
      page=0;
      render();
    }
    function reset() {
      query.value='';
      controls.forEach(c=>c.selectedIndex=0);
      outcome.disabled=true;
    }
    query.addEventListener('input',apply);
    for (const control of controls) control.addEventListener('change',()=>{
      if(control===axis) {
        outcome.disabled=axis.value==='';
        if(outcome.disabled) outcome.value='';
      }
      apply();
    });
    byId('clear').addEventListener('click',()=>{reset();apply();query.focus();});
    for (const id of ['prev','next']) byId(id).addEventListener('click',()=>{
      page+=id==='prev'?-1:1;
      render();
      byId('count').focus();
    });
    apply();
  }
  if(data.steps) suite(data);
  else detail(data);
  byId('context').className=color(data.stats.exitCode);
})();
