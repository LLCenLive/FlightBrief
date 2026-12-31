/* =========================================================
   BRIEFING
   ========================================================= */
const state = { rules:'VFR' };
const ids = ['callsign','depIcao','arrIcao','depName','arrName','routeText','aircraft','altitude','duration','approach','weather','notes'];

function attachLiveInputs(){ ids.forEach(id => el(id).addEventListener('input', render)); }

function setFlightRules(rules){
  state.rules = rules;
  const btns = document.querySelectorAll('#vfrIfrToggle button');
  btns.forEach(b => b.classList.remove('active-vfr','active-ifr'));
  if(rules === 'VFR'){
    btns[0].classList.add('active-vfr');
    document.documentElement.style.setProperty('--mode-color','var(--accent-vfr)');
    document.documentElement.style.setProperty('--mode-dim','var(--accent-vfr-dim)');
    document.documentElement.style.setProperty('--mode-ink','var(--ink-vfr)');
    el('approachLabel').textContent = 'Repères visuels';
    el('approach').placeholder = 'ex : suivre la N7, seuil piste 27';
    el('outApproachCap').textContent = 'Repères';
  } else {
    btns[1].classList.add('active-ifr');
    document.documentElement.style.setProperty('--mode-color','var(--accent-ifr)');
    document.documentElement.style.setProperty('--mode-dim','var(--accent-ifr-dim)');
    document.documentElement.style.setProperty('--mode-ink','var(--ink-ifr)');
    el('approachLabel').textContent = "Type d'approche";
    el('approach').placeholder = 'ex : ILS RWY 32L';
    el('outApproachCap').textContent = 'Approche';
  }
  render();
}

function render(){
  const rules = state.rules;
  el('outCallsign').textContent = el('callsign').value || '—';
  const outRules = el('outRules');
  outRules.textContent = rules;
  outRules.className = 'badge ' + rules.toLowerCase();
  el('outDep').textContent = (el('depIcao').value || '----').toUpperCase();
  el('outArr').textContent = (el('arrIcao').value || '----').toUpperCase();
  el('outDepName').textContent = el('depName').value || 'Aéroport de départ';
  el('outArrName').textContent = el('arrName').value || "Aéroport d'arrivée";
  el('outAircraft').textContent = el('aircraft').value || '—';
  el('outAltitude').textContent = el('altitude').value || '—';
  el('outDuration').textContent = el('duration').value || '—';
  el('outApproach').textContent = el('approach').value || '—';
  el('outWeather').textContent = el('weather').value || '—';
  el('outNotes').textContent = el('notes').value || 'Aucune note particulière.';
  renderRoute();
  renderBriefingTourMatch();
  pushLiveStateThrottled();
}

/* ---------------- Ce trajet fait-il partie d'un tour ? ----------------
   Dès que départ + arrivée sont saisis (à la main ou via SimBrief), on cherche ce trajet
   dans les étapes de tous les tours. Un clic ouvre directement le tour dans Carrière. */
function findToursForRoute(dep, arr){
  const out = [];
  if(!dep || !arr) return out;
  db.careers.forEach(c => (c.tours || []).forEach(t => (t.legs || []).forEach((l, i) => {
    if((l.dep || '').toUpperCase() !== dep || (l.arr || '').toUpperCase() !== arr) return;
    const nextIdx = t.legs.findIndex(x => !x.done);
    out.push({ c, t, index: i, leg: l, isNext: nextIdx === i, complete: FBShared.tourIsComplete(t) });
  })));
  // Priorité : la prochaine étape d'un tour en cours, puis les étapes non faites, puis le reste.
  return out.sort((a, b) => (b.isNext - a.isNext) || (a.leg.done - b.leg.done) || (a.complete - b.complete));
}
function renderBriefingTourMatch(){
  const box = el('briefingTourMatch');
  if(!box) return;
  const dep = (el('depIcao').value || '').trim().toUpperCase();
  const arr = (el('arrIcao').value || '').trim().toUpperCase();
  if(dep.length < 3 || arr.length < 3){ box.innerHTML = ''; box.className = 'tour-match hidden'; return; }
  const matches = findToursForRoute(dep, arr);
  box.className = 'tour-match';
  if(!matches.length){
    box.innerHTML = `<div class="tm-none">Ce trajet ne fait partie d'aucun de tes tours.</div>`;
    return;
  }
  box.innerHTML = matches.map(m => {
    const state = m.leg.done ? '<span class="tm-state done">✓ Déjà faite</span>'
      : m.isNext ? '<span class="tm-state next">Prochaine étape</span>'
      : '<span class="tm-state">À faire</span>';
    return `<button class="tm-item" onclick="openTourFromBriefing('${m.c.id}','${m.t.id}')" title="Ouvrir ce tour dans l'onglet Carrière">
      <span class="tm-icon">🧭</span>
      <span class="tm-text"><b>Étape ${m.index + 1}/${m.t.legs.length}</b> de « ${escapeHtml(m.t.name)} »<small>${escapeHtml(m.c.name)}${m.complete ? ' · tour terminé' : ''}</small></span>
      ${state}
      <span class="tm-go">Voir ›</span>
    </button>`;
  }).join('');
}
function openTourFromBriefing(careerId, tourId){
  const c = db.careers.find(x => x.id === careerId);
  const t = c && (c.tours || []).find(x => x.id === tourId);
  switchView('career');
  if(t && FBShared.tourIsComplete(t)){ _toursDoneOpen = true; renderTours(); }
  // Mise en évidence du tour dans la liste, puis ouverture de son détail.
  setTimeout(() => {
    const card = document.querySelector(`.tour-card[data-tour-id="${tourId}"]`);
    if(card){
      card.scrollIntoView({ behavior:'smooth', block:'center' });
      card.classList.add('tour-flash');
      setTimeout(() => card.classList.remove('tour-flash'), 1800);
    }
    openTourModal(careerId, tourId);
  }, 80);
}

let _planeIconEl = null;
function renderRoute(){
  const routeRaw = el('routeText').value.trim();
  const svg = el('routeSvg');
  if(!_planeIconEl){
    _planeIconEl = document.createElementNS('http://www.w3.org/2000/svg','path');
    _planeIconEl.setAttribute('class','plane-icon');
    _planeIconEl.setAttribute('d','M48,11 L52,15 L48,19 L49,16 L44,16 L44,14 L49,14 Z');
    svg.appendChild(_planeIconEl);
  }
  el('outRouteCaption').textContent = routeRaw || 'Route à définir';
}

/* ---------------- Live state pushed to the local OBS server ---------------- */
function pushLiveState(){
  if(!window.api || !window.api.pushLiveUpdate) return;
  window.api.pushLiveUpdate({
    rules: state.rules,
    callsign: el('callsign').value,
    dep: el('depIcao').value, arr: el('arrIcao').value,
    depName: el('depName').value, arrName: el('arrName').value,
    route: el('routeText').value,
    aircraft: el('aircraft').value, altitude: el('altitude').value, duration: el('duration').value,
    approach: el('approach').value, weather: el('weather').value, notes: el('notes').value,
    theme: db.theme
  });
}
// Throttlé : la source OBS se met à jour ~10x/seconde max, largement suffisant
// visuellement, et évite de saturer l'IPC pendant une frappe rapide.
const pushLiveStateThrottled = throttle(pushLiveState, 100);

