/* =========================================================
   UTILITAIRES PERF — cache DOM + debounce/throttle
   ========================================================= */
// Filet de sécurité : une erreur JS non interceptée dans la fenêtre (ex. pendant le
// chargement ou la fermeture) ne doit plus rester invisible dans les DevTools — elle
// est aussi journalisée côté disque via le process principal (voir main.js), ce qui
// permet de diagnostiquer une prochaine erreur au lieu de deviner.
window.addEventListener('error', (e) => {
  console.error('[FlightBrief] Erreur non interceptée :', e.error || e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('[FlightBrief] Promesse rejetée non interceptée :', e.reason);
});

const _elCache = new Map();
function el(id){
  let node = _elCache.get(id);
  if(node && document.body.contains(node)) return node;
  node = document.getElementById(id);
  _elCache.set(id, node);
  return node;
}
function debounce(fn, wait){
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}
function throttle(fn, wait){
  let last = 0, pending = null;
  return (...args) => {
    const now = Date.now();
    if(now - last >= wait){
      last = now;
      fn(...args);
    } else {
      clearTimeout(pending);
      pending = setTimeout(() => { last = Date.now(); fn(...args); }, wait - (now - last));
    }
  };
}
// Met à jour le dégradé de remplissage (--range-fill) d'un <input type=range> custom.
function updateRangeFill(input){
  const min = parseFloat(input.min) || 0, max = parseFloat(input.max) || 100;
  const pct = ((parseFloat(input.value) - min) / (max - min || 1)) * 100;
  input.style.setProperty('--range-fill', pct + '%');
}

/* =========================================================
   STORAGE (fichier local sur le disque, via le processus principal)
   ========================================================= */
const defaultTheme = {
  bg:'#0a0d11', panel:'#12171c', text:'#e7edf2', textSec:'#7c8894',
  vfr:'#ffb020', ifr:'#54d6e8',
  fontDisplay:"'Space Grotesk',sans-serif", fontMono:"'IBM Plex Mono',monospace", fontBody:"'Inter',sans-serif",
  radius:10, glow:true,
  cardWidth:820, cardHeight:0, fontScale:100,
  showAircraft:true, showAltitude:true, showDuration:true,
  showWeather:true, showApproach:true, showNotes:true,
  cardBorder:true, cardShadow:true, cardTransparentBg:false,
  tileColumns:3, headerAlign:'left', brandText:''
};

// Configuration par défaut de l'overlay Twitch personnalisable (onglet Outil Live) :
// tous les champs visibles, style calé sur le thème sombre par défaut de l'appli.
const LIVE_OVERLAY_FIELD_ORDER = ['callsign','route','phase','altitude','heading','radio','distance','progress','tod','eta'];
const LIVE_OVERLAY_DEFAULT_LABELS = { callsign:'Indicatif', route:'Trajet', phase:'Phase', altitude:'Altitude', heading:'Cap', radio:'Fréquence radio', distance:'Distance', progress:'Progression', tod:'Début de descente', eta:'Arrivée' };
const LIVE_OVERLAY_ICONS = { callsign:'✈', route:'→', phase:'◎', altitude:'▲', heading:'◈', radio:'▮', distance:'↦', progress:'%', tod:'↘', eta:'◷' };
const defaultLiveOverlay = {
  fields: { callsign:true, route:true, progress:true, distance:true, radio:true, heading:true, altitude:true, phase:true, tod:false, eta:false },
  labels: {...LIVE_OVERLAY_DEFAULT_LABELS},
  // Jusqu'à 2 textes libres, entièrement facultatifs : si le champ est vide, rien ne
  // s'affiche dans l'overlay (contrairement aux champs de télémétrie qui affichent "—").
  custom: { text1:'', text2:'' },
  style: {
    bg:'#0a0d11', text:'#e7edf2', accent:'#39e88f', bgOpacity:78, font:"'Space Grotesk',sans-serif", scale:100, radius:12, layout:'bar',
    border:true, borderColor:'#ffffff', shadow:true, blur:true, gap:1, icons:false, uppercase:false, divider:true,
    anchor:'top-left', margin:18
  },
  // v1.6 : ordre des blocs (glisser-déposer) et positions du mode « Libre » (% de 1920×1080).
  order: [...LIVE_OVERLAY_FIELD_ORDER, 'custom1', 'custom2'],
  positions: {}
};
// Ordre complet et valide : clés connues, sans doublon, avec les clés manquantes ajoutées à la fin.
function normLiveOverlayOrder(order){
  const all = [...LIVE_OVERLAY_FIELD_ORDER, 'custom1', 'custom2'];
  const out = (Array.isArray(order) ? order : []).filter((k, i, a) => all.includes(k) && a.indexOf(k) === i);
  all.forEach(k => { if(!out.includes(k)) out.push(k); });
  return out;
}

// Profil utilisateur, récupéré au premier lancement (onboarding) et modifiable
// ensuite depuis l'onglet Profil. `onboarded`/`tourDone` pilotent respectivement
// l'affichage automatique de la modale d'accueil et de la visite guidée.
const defaultUserProfile = {
  firstName:'', network:'', vatsimId:'', ivaoId:'', twitchHandle:'', homeBase:'',
  onboarded:false, tourDone:false
  // twitchFeatures : absent = activé (utilisateurs d'avant la v1.7) ; l'accueil le demande aux nouveaux.
};

let db = { logbook: [], careers: [], hangar: [], mobile: { enabled:false }, theme: {...defaultTheme}, simbriefUsername: '', ofp: null, trackFollow: true, updateDismissed: '', lastSeenVersion: '', liveOverlay: {...defaultLiveOverlay, fields:{...defaultLiveOverlay.fields}, labels:{...defaultLiveOverlay.labels}, custom:{...defaultLiveOverlay.custom}, style:{...defaultLiveOverlay.style}, order:[...defaultLiveOverlay.order], positions:{}}, userProfile: {...defaultUserProfile} };

async function loadDb(){
  try{
    const stored = await window.api.loadDb();
    if(stored){
      db.logbook = stored.logbook || [];
      db.careers = stored.careers || [];
      db.hangar = stored.hangar || [];
      db.mobile = { enabled:false, ...(stored.mobile || {}) };
      db.theme = {...defaultTheme, ...(stored.theme || {})};
      db.simbriefUsername = stored.simbriefUsername || '';
      db.ofp = stored.ofp && stored.ofp.planHtml ? stored.ofp : null;
      db.trackFollow = stored.trackFollow !== false;
      db.updateDismissed = stored.updateDismissed || '';
      db.lastSeenVersion = stored.lastSeenVersion || '';
      const storedLo = stored.liveOverlay || {};
      db.liveOverlay = {
        fields: {...defaultLiveOverlay.fields, ...(storedLo.fields || {})},
        labels: {...defaultLiveOverlay.labels, ...(storedLo.labels || {})},
        custom: {...defaultLiveOverlay.custom, ...(storedLo.custom || {})},
        style: {...defaultLiveOverlay.style, ...(storedLo.style || {})},
        order: normLiveOverlayOrder(storedLo.order),
        positions: {...(storedLo.positions || {})}
      };
      db.userProfile = {...defaultUserProfile, ...(stored.userProfile || {})};
      // v1.5 : on conserve aussi les sections ajoutées par les nouveautés (bot Twitch, alertes,
      // succès…) et toute clé inconnue, pour ne jamais en perdre une à la sauvegarde suivante.
      Object.keys(stored).forEach(k => { if(!(k in db)) db[k] = stored[k]; });
      // v2.5 : vols déjà rattachés à un avion du hangar mais enregistrés sous son code OACI
      // (« A320 ») → renommés avec le nom du hangar (« A320-200 »), une fois pour toutes.
      db.logbook.forEach(f => {
        const a = f.aircraftId && db.hangar.find(x => x.id === f.aircraftId);
        if(a && a.icaoType && String(f.aircraft || '').trim().toUpperCase() === a.icaoType.toUpperCase() && a.name.trim().toUpperCase() !== a.icaoType.toUpperCase()) f.aircraft = a.name;
      });
    }
    FBShared.setLandingThresholds(db.userProfile.landingThresholds);
  }catch(e){
    console.warn('FlightBrief: lecture du fichier local impossible, valeurs par défaut utilisées.', e);
  }
}
// Écriture disque décalée (debounce) : évite une écriture synchrone à chaque
// pixel de glissement d'un slider ou d'un color-picker, principale source de
// ralentissement perçu dans l'onglet Admin.
const queueSaveDb = debounce(async () => {
  try{ await window.api.saveDb(db); }
  catch(e){ console.warn('FlightBrief: sauvegarde locale impossible.', e); }
}, 350);
async function saveDbNow(){
  try{ await window.api.saveDb(db); }
  catch(e){ console.warn('FlightBrief: sauvegarde locale impossible.', e); }
}

/* =========================================================
   TITLEBAR CUSTOM
   ========================================================= */
async function initTitlebar(){
  if(!window.winCtl) return;
  const platform = await window.winCtl.platform();
  if(platform === 'darwin') document.body.classList.add('platform-darwin');

  el('tbMin').addEventListener('click', () => window.winCtl.minimize());
  el('tbClose').addEventListener('click', () => window.winCtl.close());
  el('tbMax').addEventListener('click', async () => {
    const maximized = await window.winCtl.maximizeToggle();
    setMaxIcon(maximized);
  });
  window.winCtl.onMaximizedChange(v => setMaxIcon(v));
  const initiallyMax = await window.winCtl.isMaximized();
  setMaxIcon(initiallyMax);
}
function setMaxIcon(isMax){
  el('tbMaxIconRestore').classList.toggle('hidden', !isMax);
  el('tbMaxIconExpand').classList.toggle('hidden', isMax);
}

/* =========================================================
   TABS
   ========================================================= */
document.getElementById('tabs').addEventListener('click', (e)=>{
  const btn = e.target.closest('button[data-view]');
  if(!btn) return;
  switchView(btn.dataset.view);
});
function switchView(name){
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  if(name === 'career') renderCareers();
  if(name === 'hangar') renderHangar();
  if(name === 'logbook') { populateCareerSelect(); populateHangarSelect(); renderLogbook(); }
  if(name === 'profil') {
    fillUserProfileForm('pf', db.userProfile);
    renderProfileStats();
    initFlightsGlobe();
    populateFlightsGlobeNetworkFilter();
    setTimeout(resizeFlightsGlobe, 60);
    renderFlightsGlobeArcs();
    resumeFlightsGlobe();
  } else {
    // Le globe 3D ne sert que sur cet onglet : on coupe sa boucle de rendu dès qu'on le
    // quitte plutôt que de la laisser tourner en arrière-plan pour rien (voir animateFlightsGlobe).
    pauseFlightsGlobe();
  }
  // La carte de suivi vit désormais dans la page Briefing (plus de page Tracking dédiée) :
  // on force juste un recalcul de sa taille à chaque fois qu'on revient sur cet onglet,
  // Leaflet ayant besoin de ça quand son conteneur était caché (display:none).
  if(name === 'briefing') setTimeout(() => trackMap && trackMap.invalidateSize(), 60);
  if(name === 'livetool') renderLiveOverlayPreview(true);
  if(window.FBv15) FBv15.onViewChange(name);
}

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
    el('approachLabel').textContent = 'Repères visuels';
    el('approach').placeholder = 'ex : suivre la N7, seuil piste 27';
    el('outApproachCap').textContent = 'Repères';
  } else {
    btns[1].classList.add('active-ifr');
    document.documentElement.style.setProperty('--mode-color','var(--accent-ifr)');
    document.documentElement.style.setProperty('--mode-dim','var(--accent-ifr-dim)');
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

/* ---------------- SimBrief import ---------------- */
async function importFromSimbrief(){
  const username = el('sbUsername').value.trim();
  const statusEl = el('sbStatus');
  statusEl.className = 'status-msg';
  if(!username){ statusEl.textContent = 'Indique ton pseudo SimBrief.'; statusEl.classList.add('err'); return; }
  db.simbriefUsername = username;
  await saveDbNow();
  statusEl.textContent = 'Récupération du plan de vol…';
  try{
    const url = `https://www.simbrief.com/api/xml.fetcher.php?username=${encodeURIComponent(username)}&json=1`;
    const res = await fetch(url);
    if(!res.ok) throw new Error('Aucun plan de vol trouvé pour ce pseudo (ou compte SimBrief invalide).');
    const data = await res.json();
    applySimbriefData(data);
    storeOfpFromSimbrief(data);
    statusEl.textContent = 'Plan de vol importé ✓ — vérifie et ajuste les champs si besoin.';
    statusEl.classList.add('ok');
    switchView('briefing');
  }catch(err){
    statusEl.textContent = "Échec de l'import (" + err.message + "). Renseigne les champs manuellement, ou réessaie.";
    statusEl.classList.add('err');
  }
}
function pick(...vals){ for(const v of vals){ if(v !== undefined && v !== null && String(v).trim() !== '') return v; } return ''; }
function applySimbriefData(data){
  const origin = data.origin || {}, destination = data.destination || {}, aircraft = data.aircraft || {};
  const general = data.general || {}, times = data.times || {}, atc = data.atc || {}, weather = data.weather || {};
  el('depIcao').value = pick(origin.icao_code, origin.icao);
  el('arrIcao').value = pick(destination.icao_code, destination.icao);
  el('depName').value = pick(origin.name);
  el('arrName').value = pick(destination.name);
  el('routeText').value = pick(general.route);
  el('aircraft').value = pick(aircraft.name, aircraft.icaocode, aircraft.icao_code);
  // Code OACI de l'avion du plan SimBrief (ex : A20N), mémorisé à part : c'est lui qui part
  // dans le logbook (le Briefing / OBS garde le nom lisible, ex : « A320-251N »).
  state.simbriefAcIcao = String(pick(aircraft.icaocode, aircraft.icao_code) || '').trim().toUpperCase();
  state.simbriefAcName = el('aircraft').value;
  const alt = pick(general.initial_altitude);
  el('altitude').value = alt ? (isNaN(alt) ? alt : 'FL' + Math.round(alt/100)) : '';
  const ete = pick(times.est_time_enroute);
  if(ete && !isNaN(ete)){
    const secs = parseInt(ete, 10);
    el('duration').value = `${Math.floor(secs/3600)}h${String(Math.round((secs%3600)/60)).padStart(2,'0')}`;
  }
  const callsign = pick(atc.callsign, (general.icao_airline || '') + (general.flight_number || ''));
  if(callsign) el('callsign').value = callsign;
  const origMetar = pick(weather.orig_metar, origin.metar);
  const destMetar = pick(weather.dest_metar, destination.metar);
  const metarCombined = [origMetar && `Départ: ${origMetar}`, destMetar && `Arrivée: ${destMetar}`].filter(Boolean).join('\n');
  if(metarCombined) el('weather').value = metarCombined;
  render();
}

/* ---------------- OFP SimBrief (plan de vol actif) ----------------
   SimBrief ne garde qu'UN plan « actif » par compte : le dernier OFP généré. On le
   récupère via la même API publique que l'import (xml.fetcher.php), on en garde une
   copie locale (db.ofp) pour pouvoir le relire hors ligne / après redémarrage, et on
   l'affiche dans une iframe sandboxée (aucun script exécuté). */
function storeOfpFromSimbrief(data){
  const text = data.text || {}, files = data.files || {}, params = data.params || {};
  const general = data.general || {}, origin = data.origin || {}, destination = data.destination || {};
  const atc = data.atc || {}, aircraft = data.aircraft || {};
  const planHtml = typeof text.plan_html === 'string' ? text.plan_html : '';
  if(!planHtml) return null;
  const dir = files.directory || '';
  const pdfLink = files.pdf && files.pdf.link ? files.pdf.link : '';
  const genTs = parseInt(params.time_generated, 10);
  db.ofp = {
    fetchedAt: new Date().toISOString(),
    generatedAt: genTs ? new Date(genTs * 1000).toISOString() : null,
    dep: String(pick(origin.icao_code) || '').toUpperCase(),
    arr: String(pick(destination.icao_code) || '').toUpperCase(),
    callsign: String(pick(atc.callsign, (general.icao_airline || '') + (general.flight_number || '')) || ''),
    aircraft: String(pick(aircraft.name, aircraft.icaocode) || ''),
    airac: String(pick(params.airac) || ''),
    route: String(pick(general.route) || ''),
    pdfUrl: dir && pdfLink ? dir + pdfLink : '',
    // v1.5 : points de la route (dont TOC / TOD) pour calculer en vol le début de descente et l'ETA.
    navlog: (() => {
      const fx = data.navlog && data.navlog.fix;
      const arr = Array.isArray(fx) ? fx : (fx ? [fx] : []);
      return arr.map(f => ({ id: String(f.ident || ''), lat: parseFloat(f.pos_lat), lon: parseFloat(f.pos_long) }))
        .filter(f => isFinite(f.lat) && isFinite(f.lon));
    })(),
    destElevFt: parseFloat(destination.elevation) || null,
    cruiseAltFt: parseFloat(general.initial_altitude) || null,
    planHtml
  };
  saveDbNow();
  return db.ofp;
}
async function fetchActiveOfp(){
  const username = (el('sbUsername').value || db.simbriefUsername || '').trim();
  if(!username) throw new Error('Indique ton pseudo SimBrief dans la section « Import SimBrief ».');
  if(username !== db.simbriefUsername){ db.simbriefUsername = username; saveDbNow(); }
  const url = `https://www.simbrief.com/api/xml.fetcher.php?username=${encodeURIComponent(username)}&json=1`;
  const res = await fetch(url);
  if(!res.ok) throw new Error('aucun plan de vol actif pour ce pseudo SimBrief');
  const data = await res.json();
  if(data.fetch && data.fetch.status && !/success/i.test(data.fetch.status)) throw new Error(data.fetch.status);
  const ofp = storeOfpFromSimbrief(data);
  if(!ofp) throw new Error("SimBrief n'a pas renvoyé d'OFP pour ce plan");
  return ofp;
}
// refresh=true : on retélécharge le plan actif (si ça échoue, on retombe sur la copie locale).
async function openOfp(refresh){
  el('ofpModalOverlay').classList.remove('hidden');
  const statusEl = el('ofpStatus');
  statusEl.className = 'status-msg';
  if(refresh){
    statusEl.textContent = 'Récupération de l’OFP depuis SimBrief…';
    if(db.ofp) renderOfp(db.ofp); else setOfpFrame('');
    try{
      renderOfp(await fetchActiveOfp());
      statusEl.textContent = 'OFP à jour ✓';
      statusEl.classList.add('ok');
    }catch(err){
      statusEl.textContent = db.ofp
        ? `Actualisation impossible (${err.message}) — affichage de la dernière copie enregistrée.`
        : `Impossible de récupérer l'OFP (${err.message}).`;
      statusEl.classList.add('err');
      if(db.ofp) renderOfp(db.ofp);
    }
  } else if(db.ofp){
    statusEl.textContent = '';
    renderOfp(db.ofp);
  }
}
function renderOfp(ofp){
  const fmt = iso => iso ? new Date(iso).toLocaleString(FBI18N.locale(), { dateStyle:'short', timeStyle:'short' }) : '—';
  el('ofpTitle').textContent = `OFP — ${ofp.dep || '????'} → ${ofp.arr || '????'}${ofp.callsign ? ' · ' + ofp.callsign : ''}`;
  const bDep = (el('depIcao').value || '').trim().toUpperCase(), bArr = (el('arrIcao').value || '').trim().toUpperCase();
  const mismatch = bDep && bArr && (bDep !== ofp.dep || bArr !== ofp.arr);
  el('ofpMeta').innerHTML = `
    <span><b>Généré</b> ${escapeHtml(fmt(ofp.generatedAt))}</span>
    ${ofp.aircraft ? `<span><b>Appareil</b> ${escapeHtml(ofp.aircraft)}</span>` : ''}
    ${ofp.airac ? `<span><b>AIRAC</b> ${escapeHtml(ofp.airac)}</span>` : ''}
    <span><b>Récupéré</b> ${escapeHtml(fmt(ofp.fetchedAt))}</span>
    ${mismatch ? `<span class="ofp-warn">⚠ Cet OFP (${escapeHtml(ofp.dep)} → ${escapeHtml(ofp.arr)}) ne correspond pas au briefing en cours (${escapeHtml(bDep)} → ${escapeHtml(bArr)}).</span>` : ''}`;
  el('ofpPdfBtn').disabled = !ofp.pdfUrl;
  setOfpFrame(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    html,body{margin:0; background:#0a0d11; color:#e7edf2;}
    body{padding:18px 20px; font-family:'IBM Plex Mono',Consolas,monospace; font-size:12.5px; line-height:1.35;}
    pre{font-family:inherit !important; font-size:inherit !important; line-height:inherit !important; white-space:pre; margin:0;}
    div{font-size:inherit !important; line-height:inherit !important;}
    b,strong{color:#54d6e8;} h2{color:#39e88f; font-size:13px;}
    a{color:#54d6e8;} img{max-width:100%; filter:invert(.9) hue-rotate(180deg);}
  </style></head><body>${ofp.planHtml}</body></html>`);
}
// L'iframe est recréée à chaque affichage : Chromium ignore parfois une 2e affectation de
// srcdoc faite dans la même tâche (ex. vidage puis contenu), ce qui laissait l'OFP vide.
function setOfpFrame(html){
  const old = el('ofpFrame');
  const fresh = document.createElement('iframe');
  fresh.id = 'ofpFrame'; fresh.className = old.className; fresh.title = old.title;
  fresh.setAttribute('sandbox', '');
  fresh.srcdoc = html || '<body style="background:#0a0d11"></body>';
  old.replaceWith(fresh);
  _elCache.delete('ofpFrame');
}
function closeOfp(){ el('ofpModalOverlay').classList.add('hidden'); }
function openOfpPdf(){ if(db.ofp && db.ofp.pdfUrl) window.api.openExternal(db.ofp.pdfUrl); }
async function copyOfpText(){
  if(!db.ofp) return;
  const statusEl = el('ofpStatus');
  const doc = new DOMParser().parseFromString(db.ofp.planHtml, 'text/html');
  try{
    await window.api.copyToClipboard(doc.body.innerText || doc.body.textContent || '');
    statusEl.textContent = 'Texte de l’OFP copié ✓'; statusEl.className = 'status-msg ok';
  }catch(e){
    statusEl.textContent = 'Copie impossible.'; statusEl.className = 'status-msg err';
  }
}

/* ---------------- Mise à jour disponible ----------------
   Vérifiée au démarrage (après quelques secondes) puis toutes les 6 h tant que l'appli
   est ouverte. La pop-up renvoie vers la landing page, qui propose toujours le dernier
   installeur. « Ignorer cette version » la fait taire jusqu'à la version suivante. */
let _updateInfo = null;
let _updateCheckDeferred = false;
async function checkForAppUpdate(manual){
  if(!window.api || !window.api.checkUpdate) return;
  const statusEl = manual ? el('aboutUpdateStatus') : null;
  if(statusEl){ statusEl.className = 'status-msg'; statusEl.textContent = 'Vérification…'; }
  const info = await window.api.checkUpdate();
  if(statusEl){
    if(!info || !info.ok){ statusEl.textContent = 'Vérification impossible (hors ligne ?).'; statusEl.classList.add('err'); return; }
    statusEl.textContent = info.store ? `Version Microsoft Store (v${info.current}) : les mises à jour arrivent par le Store.` : info.available ? `Nouvelle version disponible : v${info.latest}` : `Tu es à jour (v${info.current}) ✓`;
    statusEl.classList.add(info.available ? 'err' : 'ok');
  }
  if(!info || !info.ok || !info.available) return;
  _updateInfo = info;
  if(!manual && db.updateDismissed === info.latest) return;
  // Pas par-dessus l'accueil ni par-dessus le « Quoi de neuf » : on réessaie à sa fermeture.
  if(!el('onboardingModalOverlay').classList.contains('hidden')) return;
  if(!el('changelogModalOverlay').classList.contains('hidden')){ _updateCheckDeferred = true; return; }
  el('updateLatest').textContent = 'v' + info.latest;
  el('updateSub').textContent = `Tu utilises actuellement la v${info.current}. La nouvelle version se télécharge depuis la page officielle de FlightBrief — tes données (logbook, carrières, hangar) sont conservées.`;
  const notes = (info.notes || '').trim();
  el('updateNotes').textContent = notes;
  el('updateNotes').classList.toggle('hidden', !notes);
  el('updateModalOverlay').classList.remove('hidden');
}
function openUpdatePage(){
  window.api.openExternal((_updateInfo && _updateInfo.url) || 'https://llcenlive.github.io/FlightBrief/');
  closeUpdateModal(false);
}
function closeUpdateModal(dismissVersion){
  el('updateModalOverlay').classList.add('hidden');
  if(dismissVersion && _updateInfo){ db.updateDismissed = _updateInfo.latest; saveDbNow(); }
}
/* ---------------- « Quoi de neuf » après une mise à jour ----------------
   On mémorise la dernière version lancée (db.lastSeenVersion). Au premier lancement
   d'une version plus récente, on affiche les entrées du changelog intégré
   (renderer/changelog.js) comprises entre les deux versions ; à défaut d'entrée
   intégrée, on tente les notes de la release GitHub correspondante. */
function cmpVersions(a, b){
  const pa = String(a || '0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for(let i = 0; i < 3; i++){ if((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); }
  return 0;
}
let _appVersion = '';
function changelogEntriesBetween(fromExcl, toIncl){
  return (window.FB_CHANGELOG || [])
    .filter(e => (!fromExcl || cmpVersions(e.version, fromExcl) > 0) && cmpVersions(e.version, toIncl) <= 0)
    .sort((a, b) => cmpVersions(b.version, a.version));
}
function renderChangelogEntries(entries){
  const tagLabel = { new:'Nouveau', improved:'Amélioré', fix:'Correctif' };
  const fmtDate = d => d ? new Date(d).toLocaleDateString(FBI18N.locale(), { day:'numeric', month:'long', year:'numeric' }) : '';
  return entries.map(e => `<div class="cl-version">
    <div class="cl-head"><span class="v">v${escapeHtml(e.version)}</span><span class="t">${escapeHtml(e.title || '')}</span><span class="d">${escapeHtml(fmtDate(e.date))}</span></div>
    ${e.notes != null
      ? `<div class="cl-notes">${escapeHtml(e.notes || 'Pas de détails pour cette version.')}</div>`
      : `<ul class="cl-list">${(e.items || []).map(([t, txt]) => `<li><span class="cl-tag ${escapeHtml(t)}">${tagLabel[t] || escapeHtml(t)}</span><span>${escapeHtml(txt)}</span></li>`).join('')}</ul>`}
  </div>`).join('');
}
async function showChangelog(entries, justUpdated){
  if(!entries.length) return false;
  el('changelogBadge').textContent = justUpdated ? 'Mise à jour installée' : 'Quoi de neuf';
  el('changelogTitle').innerHTML = justUpdated
    ? `Bienvenue dans FlightBrief <span>v${escapeHtml(_appVersion)}</span> 🎉`
    : 'Nouveautés de FlightBrief';
  el('changelogBody').innerHTML = renderChangelogEntries(entries);
  el('changelogModalOverlay').classList.remove('hidden');
  return true;
}
// Depuis Admin → À propos : tout l'historique intégré (ou, à défaut, les notes GitHub de la version courante).
async function openChangelog(){
  let entries = changelogEntriesBetween(null, _appVersion || '999.0.0');
  if(!entries.length && window.api.releaseNotes){
    const rel = await window.api.releaseNotes(_appVersion);
    if(rel) entries = [{ version: rel.version, title: rel.name, date: rel.publishedAt, notes: rel.notes }];
  }
  if(!entries.length) entries = [{ version: _appVersion || '?', title: '', notes: 'Pas encore de notes pour cette version.' }];
  showChangelog(entries, false);
}
function closeChangelog(){
  el('changelogModalOverlay').classList.add('hidden');
  if(_updateCheckDeferred){ _updateCheckDeferred = false; checkForAppUpdate(); }
}
async function maybeShowChangelogAfterUpdate(){
  if(!window.api || !window.api.getVersion) return;
  _appVersion = await window.api.getVersion();
  if(el('aboutVersion')) el('aboutVersion').textContent = 'v' + _appVersion;
  const prev = db.lastSeenVersion;
  // Première installation (aucune donnée) : rien à annoncer. Utilisateur existant qui
  // arrive d'une version antérieure à ce système (pas de lastSeenVersion) : on affiche
  // les nouveautés de la version installée.
  const existingUser = !!(db.userProfile && db.userProfile.onboarded) || db.logbook.length > 0;
  const shouldShow = prev ? cmpVersions(_appVersion, prev) > 0 : existingUser;
  if(prev !== _appVersion){ db.lastSeenVersion = _appVersion; saveDbNow(); }
  if(!shouldShow) return;
  if(!el('onboardingModalOverlay').classList.contains('hidden')) return;
  let entries = changelogEntriesBetween(prev, _appVersion);
  if(!entries.length && window.api.releaseNotes){
    const rel = await window.api.releaseNotes(_appVersion);
    if(rel && rel.notes) entries = [{ version: rel.version, title: rel.name, date: rel.publishedAt, notes: rel.notes }];
  }
  showChangelog(entries, true);
}

function initUpdateChecks(){
  setTimeout(checkForAppUpdate, 4000);
  setInterval(checkForAppUpdate, 6 * 3600 * 1000);
}

/* =========================================================
   OBS LINK
   ========================================================= */
let obsUrl = '';
async function initObsLink(){
  const port = await window.api.getObsPort();
  obsUrl = `http://localhost:${port}/obs`;
  el('obsLink').value = obsUrl;
}
// Si le serveur local de la source OBS n'a pas pu démarrer (ex. port déjà utilisé
// par une autre instance de l'appli), on le signale ici plutôt que de laisser
// planter l'appli au démarrage sans explication.
function initObsServerErrorListener(){
  if(!window.api || !window.api.onObsServerError) return;
  window.api.onObsServerError(msg => {
    const statusEl = el('obsLinkStatus');
    statusEl.textContent = msg;
    statusEl.className = 'status-msg err';
  });
}
async function copyObsLink(){
  const statusEl = el('obsLinkStatus');
  statusEl.className = 'status-msg';
  try{
    await window.api.copyToClipboard(obsUrl);
    statusEl.textContent = 'Lien copié ✓';
    statusEl.classList.add('ok');
  }catch(e){
    statusEl.textContent = "Copie impossible — sélectionne le champ et copie-le avec Ctrl+C / Cmd+C.";
    statusEl.classList.add('err');
  }
}
function openObsPreview(){ window.api.openExternal(obsUrl); }

/* =========================================================
   OVERLAY LIVE PERSONNALISABLE (onglet Outil Live)
   ========================================================= */
let liveOverlayUrl = '';
async function initLiveOverlayLink(){
  const port = window.api.getLiveOverlayPort ? await window.api.getLiveOverlayPort() : await window.api.getObsPort();
  liveOverlayUrl = `http://localhost:${port}/live`;
  el('liveOverlayLink').value = liveOverlayUrl;
}
function initLiveOverlayServerErrorListener(){
  if(!window.api || !window.api.onLiveOverlayServerError) return;
  window.api.onLiveOverlayServerError(msg => {
    const statusEl = el('liveOverlayLinkStatus');
    statusEl.textContent = msg;
    statusEl.className = 'status-msg err';
  });
}
async function copyLiveOverlayLink(){
  const statusEl = el('liveOverlayLinkStatus');
  statusEl.className = 'status-msg';
  try{
    await window.api.copyToClipboard(liveOverlayUrl);
    statusEl.textContent = 'Lien copié ✓';
    statusEl.classList.add('ok');
  }catch(e){
    statusEl.textContent = "Copie impossible — sélectionne le champ et copie-le avec Ctrl+C / Cmd+C.";
    statusEl.classList.add('err');
  }
}
function openLiveOverlayPreview(){ window.api.openExternal(liveOverlayUrl); }

// Petit dictionnaire de libellés pour le champ "Phase de vol" — partagé visuellement
// avec PHASE_META (mêmes libellés que le reste de l'appli), avec les intitulés
// génériques idle/ground/airborne/landed en secours tant qu'aucun trajet n'a encore
// été segmenté (voir computeLivePhases côté tracker.js).
const LIVE_OVERLAY_PHASE_FALLBACK = { idle:'—', ground:'Au sol', airborne:'En vol', landed:'Atterri' };

function haversineNmRenderer(lat1, lon1, lat2, lon2){
  const R = 3440.065;
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

// Distance totale départ -> arrivée (grand cercle), calculée à partir des champs OACI
// du Briefing, pour donner un pourcentage de progression sur l'overlay. Recalculée
// (debounce) à chaque changement des champs départ/arrivée, mise en cache ensuite.
// On garde aussi les coordonnées d'arrivée : la progression est calculée à partir de la
// distance RESTANTE jusqu'à l'arrivée (position courante -> arrivée) plutôt que de la
// distance déjà parcourue -> total en ligne droite, qui dépasse presque toujours 100 %
// avant le toucher des roues (montée/descente/route non directe = trajet plus long que
// le grand cercle dép -> arr).
let _overlayTotalRouteNm = null;
let _overlayArrCoord = null;
const updateOverlayRouteDistance = debounce(async () => {
  _overlayTotalRouteNm = null;
  _overlayArrCoord = null;
  if(!window.api || !window.api.lookupAirport) return;
  const depIcao = el('depIcao').value.trim();
  const arrIcao = el('arrIcao').value.trim();
  if(!depIcao || !arrIcao) return;
  try{
    const [dep, arr] = await Promise.all([window.api.lookupAirport(depIcao), window.api.lookupAirport(arrIcao)]);
    if(dep && arr){
      _overlayTotalRouteNm = haversineNmRenderer(dep.lat, dep.lon, arr.lat, arr.lon);
      _overlayArrCoord = { lat: arr.lat, lon: arr.lon };
    }
  }catch(e){ /* ICAO inconnu ou lookup indisponible -> progression affichée en '—' */ }
}, 400);

// Dernière télémétrie connue pour l'overlay (fusion progressive des events telemetry
// [1/s, données instantanées] et progress [~5s, distance/phase issues du trajet]).
let _overlayTelemetry = { callsign:null, dep:null, arr:null, altFt:null, headingDeg:null, comFreqMhz:null, phase:null, distanceNm:null, progressPct:null };

function currentLiveOverlayConfig(){
  // v1.5 : les libellés personnalisés partent aussi vers OBS (avant, seul l'aperçu les affichait).
  return { fields: {...db.liveOverlay.fields}, labels: {...db.liveOverlay.labels}, custom: {...db.liveOverlay.custom}, style: {...db.liveOverlay.style},
    order: normLiveOverlayOrder(db.liveOverlay.order), positions: {...(db.liveOverlay.positions || {})} };
}

// Rendu d'un texte libre personnalisé (aucun libellé/cap au-dessus, juste le texte du
// user) — n'est jamais rendu si le champ est vide, à la différence des champs de
// télémétrie qui affichent toujours un "—" par défaut.
function liveOverlayCustomHtml(text){
  return `<div class="lo-item lo-custom"><div class="lo-val">${escapeHtml(text)}</div></div>`;
}

// Rendu partagé aperçu-en-app / logique reproduite à l'identique dans live-overlay.html
// (fichier statique servi à OBS, qui ne peut pas importer ce script directement).
function liveOverlayFieldValue(key, t){
  if(key === 'callsign') return escapeHtml(t.callsign || '—');
  if(key === 'route') return `<span>${escapeHtml((t.dep||'----').toUpperCase())}</span><span class="lo-arrow">→</span><span>${escapeHtml((t.arr||'----').toUpperCase())}</span>`;
  if(key === 'phase'){
    let label = '—';
    if(t.phase){
      if(PHASE_META[t.phase]) label = PHASE_META[t.phase].label;
      else if(LIVE_OVERLAY_PHASE_FALLBACK[t.phase]) label = LIVE_OVERLAY_PHASE_FALLBACK[t.phase];
      else label = t.phase;
    }
    return escapeHtml(label);
  }
  if(key === 'altitude') return t.altFt != null ? Math.round(t.altFt).toLocaleString(FBI18N.locale()) + ' ft' : '—';
  if(key === 'heading') return t.headingDeg != null ? String(Math.round(t.headingDeg)).padStart(3,'0') + '°' : '—';
  if(key === 'radio') return t.comFreqMhz != null ? t.comFreqMhz.toFixed(3) : '—';
  if(key === 'distance') return t.distanceNm != null ? Math.round(t.distanceNm) + ' NM' : '—';
  if(key === 'progress') return t.progressPct != null ? Math.max(0, Math.min(100, t.progressPct)) + ' %' : '—';
  if(key === 'tod'){
    if(t.todState === 'passed') return 'En descente';
    return t.todMin != null ? (t.todMin <= 0 ? 'Maintenant' : 'dans ' + fmtMinShort(t.todMin)) : '—';
  }
  if(key === 'eta') return t.etaIso ? new Date(t.etaIso).toLocaleTimeString(FBI18N.locale(), { hour:'2-digit', minute:'2-digit' }) + (t.etaMin != null ? ` <span class="lo-sub">${fmtMinShort(t.etaMin)}</span>` : '') : '—';
  return '—';
}
function fmtMinShort(min){
  min = Math.max(0, Math.round(min || 0));
  return min >= 60 ? `${Math.floor(min/60)} h ${String(min % 60).padStart(2,'0')}` : `${min} min`;
}

// Rendu d'un champ de l'overlay live — partagé par l'aperçu in-app et repris à
// l'identique (mêmes classes) dans live-overlay.html.
function liveOverlayFieldHtml(key, t, cfg){
  const labels = cfg.labels || LIVE_OVERLAY_DEFAULT_LABELS;
  const label = (labels[key] || LIVE_OVERLAY_DEFAULT_LABELS[key] || key);
  const icon = cfg.style.icons ? `<span class="lo-icon">${LIVE_OVERLAY_ICONS[key] || ''}</span>` : '';
  const accentClass = key === 'phase' ? ' lo-accent' : '';
  const extraClass = key === 'route' ? ' lo-route' : (key === 'progress' ? ' lo-progress' : '');
  let valueBlock = `<div class="lo-val${accentClass}">${liveOverlayFieldValue(key, t)}</div>`;
  if(key === 'progress'){
    const pct = t.progressPct != null ? Math.max(0, Math.min(100, t.progressPct)) : 0;
    valueBlock += `<div class="lo-progress-track"><div class="lo-progress-fill" style="width:${pct}%"></div></div>`;
  }
  return `<div class="lo-item${extraClass}"><div class="lo-cap">${icon}${escapeHtml(label)}</div>${valueBlock}</div>`;
}

function applyLiveOverlayStyleVars(targetEl, cfg){
  const s = cfg.style;
  const bgHex = (s.bg || '#0a0d11').replace('#','');
  const r = parseInt(bgHex.length===3? bgHex[0]+bgHex[0] : bgHex.substring(0,2), 16) || 0;
  const g = parseInt(bgHex.length===3? bgHex[1]+bgHex[1] : bgHex.substring(2,4), 16) || 0;
  const b = parseInt(bgHex.length===3? bgHex[2]+bgHex[2] : bgHex.substring(4,6), 16) || 0;
  const a = Math.max(0, Math.min(100, s.bgOpacity != null ? s.bgOpacity : 78)) / 100;

  targetEl.style.setProperty('--lo-bg', `rgba(${r},${g},${b},${a.toFixed(2)})`);
  targetEl.style.setProperty('--lo-text', s.text || '#e7edf2');
  targetEl.style.setProperty('--lo-accent', s.accent || '#39e88f');
  targetEl.style.setProperty('--lo-font', s.font || defaultLiveOverlay.style.font);
  targetEl.style.setProperty('--lo-radius', (s.radius != null ? s.radius : 12) + 'px');
  targetEl.style.setProperty('--lo-scale', (s.scale || 100) / 100);
  targetEl.style.setProperty('--lo-gap', (s.gap != null ? s.gap : 1) + 'px');
  targetEl.style.setProperty('--lo-border-w', s.border === false ? '0px' : '1px');
  targetEl.style.setProperty('--lo-border-color', s.borderColor ? hexToRgbaJs(s.borderColor, 22) : 'rgba(255,255,255,.08)');
  targetEl.classList.toggle('lo-stack', s.layout === 'stack');
  targetEl.classList.toggle('lo-cards', s.layout === 'cards');
  targetEl.classList.toggle('lo-shadow', s.shadow !== false);
  targetEl.classList.toggle('lo-blur', s.blur !== false);
  targetEl.classList.toggle('lo-uppercase', !!s.uppercase);
  targetEl.classList.toggle('lo-divider', s.divider !== false);
}

function hexToRgbaJs(hex, opacityPct){
  const h = (hex || '#ffffff').replace('#','');
  const r = parseInt(h.length===3? h[0]+h[0] : h.substring(0,2), 16) || 0;
  const g = parseInt(h.length===3? h[1]+h[1] : h.substring(2,4), 16) || 0;
  const b = parseInt(h.length===3? h[2]+h[2] : h.substring(4,6), 16) || 0;
  const a = Math.max(0, Math.min(100, opacityPct != null ? opacityPct : 100)) / 100;
  return `rgba(${r},${g},${b},${a.toFixed(2)})`;
}

function renderLiveOverlayPreview(force){
  // v1.6 : l'aperçu n'est redessiné que si l'onglet Outil Live est affiché (avant : 2 fois
  // par seconde pendant tout le vol, même invisible). Il est rafraîchi à l'ouverture de l'onglet.
  const view = el('view-livetool');
  if(!force && view && !view.classList.contains('active')) return;
  const cfg = db.liveOverlay;
  const t = _overlayTelemetry;
  const free = cfg.style.layout === 'free';
  el('loBarShell').classList.toggle('hidden', free);
  el('loFreeWrap').classList.toggle('hidden', !free);
  if(el('loFreeHint')) el('loFreeHint').style.display = free ? '' : 'none';
  if(el('loAnchorField')) el('loAnchorField').style.display = free ? 'none' : '';
  if(free){ if(window.FBv15) FBv15.renderFreeCanvas(); return; }
  const bar = el('loPreviewBar');
  applyLiveOverlayStyleVars(bar, cfg);
  const blocks = liveOverlayBlocks(cfg);
  bar.innerHTML = blocks.map(b => b.html(t)).join('');
  el('loPreviewBar').classList.toggle('lo-empty', blocks.length === 0);
}
// Blocs visibles dans l'ordre choisi par l'utilisateur (champs cochés + textes libres non vides).
function liveOverlayBlocks(cfg){
  return normLiveOverlayOrder(cfg.order).map(k => {
    if(k === 'custom1' || k === 'custom2'){
      const txt = ((cfg.custom || {})[k === 'custom1' ? 'text1' : 'text2'] || '').trim();
      return txt ? { key: k, html: () => liveOverlayCustomHtml(txt) } : null;
    }
    return cfg.fields[k] ? { key: k, html: tt => liveOverlayFieldHtml(k, tt, cfg) } : null;
  }).filter(Boolean);
}

function pushLiveOverlayConfig(){
  if(!window.api || !window.api.pushLiveOverlayUpdate) return;
  window.api.pushLiveOverlayUpdate({ config: currentLiveOverlayConfig() });
  // v1.6.1 : les alertes « assorties à l'overlay live » suivent ses changements de style.
  if(window.FBv15 && FBv15.onLiveStyleChanged) FBv15.onLiveStyleChanged();
}
function pushLiveOverlayTelemetry(){
  if(!window.api || !window.api.pushLiveOverlayUpdate) return;
  window.api.pushLiveOverlayUpdate({ telemetry: {..._overlayTelemetry} });
}

function setLiveOverlayLayout(layout){
  db.liveOverlay.style.layout = layout;
  el('loLayoutToggle').dataset.layout = layout;
  const order = ['bar','stack','cards','free'];
  document.querySelectorAll('#loLayoutToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if(order[i] === layout) b.classList.add('active-vfr');
  });
  if(layout === 'free' && window.FBv15) FBv15.ensureFreePositions();
  renderLiveOverlayPreview(true);
  pushLiveOverlayConfig();
  queueSaveDb();
}

const LIVE_OVERLAY_FIELD_INPUTS = {
  loFieldCallsign:'callsign', loFieldRoute:'route', loFieldProgress:'progress', loFieldDistance:'distance',
  loFieldRadio:'radio', loFieldHeading:'heading', loFieldAltitude:'altitude', loFieldPhase:'phase',
  loFieldTod:'tod', loFieldEta:'eta'
};
function loadLiveOverlayIntoForm(cfg){
  Object.entries(LIVE_OVERLAY_FIELD_INPUTS).forEach(([id, key]) => { if(el(id)) el(id).checked = !!cfg.fields[key]; });

  LIVE_OVERLAY_FIELD_ORDER.forEach(key => {
    const input = document.getElementById('loLabel_' + key);
    if(input) input.value = (cfg.labels && cfg.labels[key]) || LIVE_OVERLAY_DEFAULT_LABELS[key];
  });

  el('loCustom1').value = (cfg.custom && cfg.custom.text1) || '';
  el('loCustom2').value = (cfg.custom && cfg.custom.text2) || '';

  el('loBg').value = cfg.style.bg;
  el('loText').value = cfg.style.text;
  el('loAccent').value = cfg.style.accent;
  el('loBorderColor').value = cfg.style.borderColor || '#ffffff';
  el('loBgOpacity').value = cfg.style.bgOpacity;
  el('loBgOpacityVal').textContent = cfg.style.bgOpacity + '%';
  updateRangeFill(el('loBgOpacity'));
  el('loFont').value = cfg.style.font;
  el('loScale').value = cfg.style.scale;
  el('loScaleVal').textContent = cfg.style.scale + '%';
  updateRangeFill(el('loScale'));
  el('loRadius').value = cfg.style.radius;
  el('loRadiusVal').textContent = cfg.style.radius + 'px';
  updateRangeFill(el('loRadius'));
  el('loGap').value = cfg.style.gap != null ? cfg.style.gap : 1;
  el('loGapVal').textContent = (cfg.style.gap != null ? cfg.style.gap : 1) + 'px';
  updateRangeFill(el('loGap'));
  el('loBorder').checked = cfg.style.border !== false;
  el('loShadow').checked = cfg.style.shadow !== false;
  el('loBlur').checked = cfg.style.blur !== false;
  el('loIcons').checked = !!cfg.style.icons;
  el('loUppercase').checked = !!cfg.style.uppercase;
  el('loDivider').checked = cfg.style.divider !== false;

  el('loLayoutToggle').dataset.layout = cfg.style.layout;
  const order = ['bar','stack','cards','free'];
  document.querySelectorAll('#loLayoutToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if(order[i] === cfg.style.layout) b.classList.add('active-vfr');
  });
}

function bindLiveOverlayControls(){
  Object.entries(LIVE_OVERLAY_FIELD_INPUTS).forEach(([elemId, key]) => {
    if(!el(elemId)) return;
    el(elemId).addEventListener('change', () => {
      db.liveOverlay.fields[key] = el(elemId).checked;
      renderLiveOverlayPreview();
      pushLiveOverlayConfig();
      queueSaveDb();
    });
  });

  // Libellés personnalisés par champ (le user renomme comme il veut, ex. "Cap" -> "HDG")
  LIVE_OVERLAY_FIELD_ORDER.forEach(key => {
    const input = document.getElementById('loLabel_' + key);
    if(!input) return;
    input.addEventListener('input', () => {
      db.liveOverlay.labels[key] = input.value.trim() || LIVE_OVERLAY_DEFAULT_LABELS[key];
      renderLiveOverlayPreview();
      pushLiveOverlayConfig();
      queueSaveDb();
    });
  });

  // Textes libres personnalisés (jusqu'à 2) : rien n'est affiché tant que le champ est vide.
  ['text1','text2'].forEach((key, i) => {
    const input = el('loCustom' + (i + 1));
    if(!input) return;
    input.addEventListener('input', () => {
      db.liveOverlay.custom[key] = input.value;
      renderLiveOverlayPreview();
      pushLiveOverlayConfig();
      queueSaveDb();
    });
  });

  const colorMap = { loBg:'bg', loText:'text', loAccent:'accent', loBorderColor:'borderColor' };
  Object.entries(colorMap).forEach(([elemId, key]) => {
    el(elemId).addEventListener('input', () => {
      db.liveOverlay.style[key] = el(elemId).value;
      renderLiveOverlayPreview();
      pushLiveOverlayConfig();
      queueSaveDb();
    });
  });

  const switchMap = { loBorder:'border', loShadow:'shadow', loBlur:'blur', loIcons:'icons', loUppercase:'uppercase', loDivider:'divider' };
  Object.entries(switchMap).forEach(([elemId, key]) => {
    el(elemId).addEventListener('change', () => {
      db.liveOverlay.style[key] = el(elemId).checked;
      renderLiveOverlayPreview();
      pushLiveOverlayConfig();
      queueSaveDb();
    });
  });

  el('loBgOpacity').addEventListener('input', () => {
    db.liveOverlay.style.bgOpacity = parseInt(el('loBgOpacity').value, 10);
    el('loBgOpacityVal').textContent = db.liveOverlay.style.bgOpacity + '%';
    updateRangeFill(el('loBgOpacity'));
    renderLiveOverlayPreview();
    pushLiveOverlayConfig();
    queueSaveDb();
  });
  el('loFont').addEventListener('change', () => {
    db.liveOverlay.style.font = el('loFont').value;
    renderLiveOverlayPreview();
    pushLiveOverlayConfig();
    queueSaveDb();
  });
  el('loScale').addEventListener('input', () => {
    db.liveOverlay.style.scale = parseInt(el('loScale').value, 10);
    el('loScaleVal').textContent = db.liveOverlay.style.scale + '%';
    updateRangeFill(el('loScale'));
    renderLiveOverlayPreview();
    pushLiveOverlayConfig();
    queueSaveDb();
  });
  el('loRadius').addEventListener('input', () => {
    db.liveOverlay.style.radius = parseInt(el('loRadius').value, 10);
    el('loRadiusVal').textContent = db.liveOverlay.style.radius + 'px';
    updateRangeFill(el('loRadius'));
    renderLiveOverlayPreview();
    pushLiveOverlayConfig();
    queueSaveDb();
  });
  el('loGap').addEventListener('input', () => {
    db.liveOverlay.style.gap = parseInt(el('loGap').value, 10);
    el('loGapVal').textContent = db.liveOverlay.style.gap + 'px';
    updateRangeFill(el('loGap'));
    renderLiveOverlayPreview();
    pushLiveOverlayConfig();
    queueSaveDb();
  });

  // La progression/distance de l'overlay dépendent des champs OACI départ/arrivée du Briefing.
  ['depIcao','arrIcao'].forEach(id => el(id).addEventListener('input', updateOverlayRouteDistance));
}

/* =========================================================
   LOGBOOK
   ========================================================= */
let editingLogbookId = null;
let _pendingTrackData = null; // trajet suivi en attente d'association au prochain vol enregistré

function parseDurationToMin(str){
  if(!str) return 0;
  let m = str.match(/^(\d{1,3}):(\d{2})$/);
  if(m) return parseInt(m[1])*60 + parseInt(m[2]);
  m = str.match(/(\d{1,3})\s*h\s*(\d{0,2})/i);
  if(m) return parseInt(m[1])*60 + (m[2] ? parseInt(m[2]) : 0);
  return 0;
}
function minToHhmm(min){
  const h = Math.floor(min/60), m = Math.round(min%60);
  return `${h}h${String(m).padStart(2,'0')}`;
}

function setLbRules(rules){
  el('lbRulesToggle').dataset.rules = rules;
  document.querySelectorAll('#lbRulesToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && rules==='VFR') || (i===1 && rules==='IFR')) b.classList.add(rules==='VFR' ? 'active-vfr':'active-ifr');
  });
}

function populateCareerSelect(){
  const sel = el('lbCareer');
  const current = sel.value;
  sel.innerHTML = '<option value="">Aucune</option>' + db.careers.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  sel.value = current;
}

function resetLogbookForm(){
  editingLogbookId = null;
  el('logbookFormTitle').textContent = 'Ajouter un vol';
  ['lbCallsign','lbDep','lbArr','lbDuration','lbAircraft','lbNetwork','lbRemarks','lbDistance'].forEach(id => el(id).value = '');
  setLogbookDistanceTracked(null);
  el('lbDate').value = new Date().toISOString().slice(0,10);
  el('lbCareer').value = '';
  populateHangarSelect();
  el('lbHangar').value = '';
  el('lbPirep').value = 'none';
  setLbRules('VFR');
}

// v2.1 — anti-doublon : un seul enregistrement à la fois. Le formulaire est vidé et la liste
// redessinée AVANT l'écriture disque (lente avec beaucoup de vols trackés) : un 2e clic pendant
// l'écriture ne peut plus recréer le vol, et l'utilisateur voit tout de suite le résultat.
let _lbSaving = false;
async function saveLogbookEntry(){
  if(_lbSaving) return;
  _lbSaving = true;
  const btn = el('lbSaveBtn'), btnLabel = btn ? btn.textContent : '';
  if(btn){ btn.disabled = true; btn.classList.add('is-busy'); btn.textContent = 'Enregistrement…'; }
  try{ await saveLogbookEntryInner(); }
  finally{
    _lbSaving = false;
    if(btn){ btn.disabled = false; btn.classList.remove('is-busy'); btn.textContent = btnLabel; }
  }
}
async function saveLogbookEntryInner(){
  const editingId = editingLogbookId;
  const entry = {
    id: editingId || 'f' + Date.now(),
    date: el('lbDate').value || new Date().toISOString().slice(0,10),
    callsign: el('lbCallsign').value.trim(),
    dep: el('lbDep').value.trim().toUpperCase(),
    arr: el('lbArr').value.trim().toUpperCase(),
    aircraft: el('lbAircraft').value.trim(),
    rules: el('lbRulesToggle').dataset.rules || 'VFR',
    durationMin: parseDurationToMin(el('lbDuration').value.trim()),
    network: el('lbNetwork').value.trim(),
    careerId: el('lbCareer').value || null,
    aircraftId: el('lbHangar').value || null,
    pirep: el('lbPirep').value,
    remarks: el('lbRemarks').value.trim()
  };
  // v2.5 : vol rattaché à un avion du hangar mais « Appareil » vide ou réduit au code OACI
  // (A320) → on enregistre le nom du hangar (A320-200) pour que les stats restent groupées.
  const hgLinked = entry.aircraftId && db.hangar.find(a => a.id === entry.aircraftId);
  if(hgLinked && hangarAircraftLabelIsGeneric(hgLinked, entry.aircraft)) entry.aircraft = hgLinked.name;
  const distVal = parseFloat(el('lbDistance').value);
  if(!el('lbDistance').disabled && isFinite(distVal) && distVal > 0) entry.distanceNm = Math.round(distVal);
  if(_pendingTrackData && !editingId){
    entry.trackData = _pendingTrackData;
    _pendingTrackData = null;
  } else if(editingId){
    const prev = db.logbook.find(f => f.id === editingId);
    // On garde tout ce que le formulaire ne montre pas (trace, captures, import, toucher…).
    if(prev) Object.keys(prev).forEach(k => { if(!(k in entry)) entry[k] = prev[k]; });
    if(prev && prev.distanceNm != null && entry.distanceNm == null && el('lbDistance').disabled) entry.distanceNm = prev.distanceNm;
  }
  if(editingId){
    const idx = db.logbook.findIndex(f => f.id === editingId);
    if(idx > -1) db.logbook[idx] = entry;
    else db.logbook.unshift(entry);
  } else {
    db.logbook.unshift(entry);
  }
  resetLogbookForm();
  renderLogbook();
  await saveDbNow();
  if(window.FBNotice) FBNotice.show({ kind: 'ok', title: editingId ? 'Vol modifié' : 'Vol enregistré', text: `${entry.dep || '----'} → ${entry.arr || '----'}`, ms: 2600, sound: false });
  if(window.FBv15) setTimeout(() => FBv15.afterLogbookChange(), 0);
}

function editLogbookEntry(id){
  const f = db.logbook.find(x => x.id === id);
  if(!f) return;
  editingLogbookId = id;
  el('logbookFormTitle').textContent = 'Modifier le vol';
  el('lbDate').value = f.date;
  el('lbCallsign').value = f.callsign;
  el('lbDep').value = f.dep;
  el('lbArr').value = f.arr;
  el('lbAircraft').value = f.aircraft;
  el('lbDuration').value = minToHhmm(f.durationMin);
  el('lbNetwork').value = f.network;
  populateCareerSelect();
  el('lbCareer').value = f.careerId || '';
  populateHangarSelect();
  el('lbHangar').value = (f.aircraftId && db.hangar.some(a => a.id === f.aircraftId)) ? f.aircraftId : '';
  el('lbPirep').value = f.pirep;
  el('lbRemarks').value = f.remarks;
  el('lbDistance').value = f.distanceNm != null ? f.distanceNm : '';
  setLogbookDistanceTracked(FBShared.flightTrackedDistance(f));
  setLbRules(f.rules);
  window.scrollTo({top:0, behavior:'smooth'});
}

async function deleteLogbookEntry(id){
  if(!confirm('Supprimer ce vol du logbook ?')) return;
  db.logbook = db.logbook.filter(f => f.id !== id);
  await saveDbNow();
  renderLogbook();
}

// Distance d'un vol non tracké : estimation orthodromique (+5 % en IFR, les routes
// aériennes étant rarement directes), modifiable ensuite à la main.
async function estimateLogbookDistance(){
  const dep = el('lbDep').value.trim().toUpperCase(), arr = el('lbArr').value.trim().toUpperCase();
  const hint = el('lbDistanceHint');
  if(!dep || !arr){ hint.textContent = 'Renseigne d\'abord les OACI de départ et d\'arrivée.'; return; }
  const c = await resolveAirportCoords([dep, arr]);
  if(!c[dep] || !c[arr]){ hint.textContent = `Aéroport inconnu : ${[!c[dep] && dep, !c[arr] && arr].filter(Boolean).join(', ')}.`; return; }
  const direct = FBShared.haversineNm(c[dep].lat, c[dep].lon, c[arr].lat, c[arr].lon);
  const ifr = (el('lbRulesToggle').dataset.rules || 'VFR') === 'IFR';
  el('lbDistance').value = Math.round(direct * (ifr ? 1.05 : 1));
  hint.textContent = `Estimation : ${Math.round(direct)} NM en direct${ifr ? ' + 5 % (route IFR)' : ''}. Tu peux corriger la valeur.`;
}
// Vol tracké : la distance mesurée par le GPS fait foi (champ verrouillé).
function setLogbookDistanceTracked(nm){
  const input = el('lbDistance'), btn = el('lbDistanceEstimate'), hint = el('lbDistanceHint');
  const tracked = nm != null;
  input.disabled = tracked; btn.disabled = tracked;
  if(tracked){ input.value = Math.round(nm); hint.textContent = 'Distance mesurée par le tracker (non modifiable).'; }
  else hint.textContent = 'Pour un vol fait sans le tracker. Vide = distance directe départ → arrivée.';
}

const pirepLabels = { none:['Aucun','pending'], pending:['En attente','pending'], ok:['Validé','ok'], rejected:['Refusé','rejected'] };

/* ---- v1.9 — recherche et filtres de l'historique (gardés le temps de la session) ---- */
const LB_FILTER_DEF = { q: '', year: '', network: '', aircraft: '', rules: '', pirep: '', career: '', tracked: false };
let lbFilter = { ...LB_FILTER_DEF };
const lbNorm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function setLogbookFilter(k, v){ lbFilter[k] = v; renderLogbook(); }
function resetLogbookFilters(){
  lbFilter = { ...LB_FILTER_DEF };
  el('lbfQuery').value = ''; el('lbfTracked').checked = false;
  ['lbfYear','lbfNetwork','lbfAircraft','lbfRules','lbfPirep','lbfCareer'].forEach(id => el(id).value = '');
  renderLogbook();
}
// Le vol correspond-il aux filtres ? Recherche : tous les mots, dans l'indicatif, les OACI, l'appareil,
// le réseau, la carrière, les remarques et les noms des passagers du chat (sans tenir compte des accents).
function logbookMatches(f, F){
  F = F || lbFilter;
  if(F.year && String(f.date || '').slice(0, 4) !== F.year) return false;
  if(F.network && (f.network || '') !== F.network) return false;
  if(F.aircraft && (f.aircraft || '') !== F.aircraft) return false;
  if(F.rules && (f.rules || '') !== F.rules) return false;
  if(F.pirep && (f.pirep || 'none') !== F.pirep) return false;
  if(F.career && (f.careerId || '') !== F.career) return false;
  if(F.tracked && !f.trackData) return false;
  const words = lbNorm(F.q).split(/\s+/).filter(Boolean);
  if(!words.length) return true;
  const career = db.careers.find(c => c.id === f.careerId);
  const hay = lbNorm([f.callsign, f.dep, f.arr, `${f.dep || ''}-${f.arr || ''}`, f.aircraft, f.network, f.remarks, f.date, career && career.name, ...((f.trackData && f.trackData.passengers) || [])].filter(Boolean).join(' '));
  return words.every(w => hay.includes(w));
}
// Listes déroulantes remplies avec les valeurs présentes dans le logbook (la valeur choisie est gardée).
function fillLogbookFilterOptions(){
  const fillSel = (id, values, label) => {
    const s = el(id); if(!s) return;
    const cur = s.value, first = s.options[0] ? s.options[0].outerHTML : '';
    s.innerHTML = first + values.map(([v, t]) => `<option value="${escapeHtml(v)}">${escapeHtml(t)}</option>`).join('');
    s.value = values.some(([v]) => v === cur) ? cur : '';
    if(s.value !== cur) lbFilter[label] = '';
  };
  const uniq = arr => [...new Set(arr.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
  fillSel('lbfYear', uniq(db.logbook.map(f => String(f.date || '').slice(0, 4)).filter(y => /^\d{4}$/.test(y))).reverse().map(y => [y, y]), 'year');
  fillSel('lbfNetwork', uniq(db.logbook.map(f => f.network)).map(v => [v, v]), 'network');
  fillSel('lbfAircraft', uniq(db.logbook.map(f => f.aircraft)).map(v => [v, v]), 'aircraft');
  fillSel('lbfCareer', db.careers.filter(c => db.logbook.some(f => f.careerId === c.id)).map(c => [c.id, c.name]), 'career');
}

function renderLogbook(){
  const rows = el('logbookRows');
  if(el('lbFilters')) fillLogbookFilterOptions();
  const all = [...db.logbook].sort((a,b) => (b.date||'').localeCompare(a.date||''));
  const sorted = all.filter(f => logbookMatches(f));
  const filtering = JSON.stringify(lbFilter) !== JSON.stringify(LB_FILTER_DEF);
  if(el('lbfSummary')){
    const min = sorted.reduce((s, f) => s + (f.durationMin || 0), 0);
    el('lbfSummary').textContent = filtering ? `${sorted.length} vol${sorted.length > 1 ? 's' : ''} sur ${all.length} · ${minToHhmm(min)}` : '';
    el('lbfReset').disabled = !filtering;
  }
  rows.innerHTML = sorted.map(f => {
    const career = db.careers.find(c => c.id === f.careerId);
    const [pLabel, pClass] = pirepLabels[f.pirep] || pirepLabels.none;
    return `<tr>
      <td>${escapeHtml(f.date||'—')}</td>
      <td>${escapeHtml(f.callsign||'—')}</td>
      <td>${escapeHtml(f.dep||'----')} → ${escapeHtml(f.arr||'----')}</td>
      <td>${escapeHtml(f.aircraft||'—')}</td>
      <td>${f.rules ? `<span class="pill ${escapeHtml(f.rules.toLowerCase())}">${escapeHtml(f.rules)}</span>` : '—'}</td>
      <td>${f.durationMin != null ? minToHhmm(f.durationMin) : '—'}</td>
      <td>${(() => { const sc = FBShared.flightLandingScore(f); return sc ? `<span class="score-pill" style="--sc:${sc.color}" title="${escapeHtml(FBShared.fmtFpm(FBShared.flightLandingRate(f)))} — note ${sc.score}/100">${sc.letter}</span>` : '<span class="muted">—</span>'; })()}</td>
      <td>${(() => { const d = FBShared.flightDistance(f, cachedAirportLookup); return d.nm != null ? FBShared.fmtNm(d.nm) + (d.estimated ? '<sup title="Distance directe départ → arrivée">*</sup>' : '') : '—'; })()}</td>
      <td>${escapeHtml(f.network||'—')}</td>
      <td>${career ? escapeHtml(career.name) : '—'}</td>
      <td><span class="pill ${pClass}">${pLabel}</span></td>
      <td><div class="row-actions">
        ${f.trackData ? `<button class="icon-btn" onclick="openRouteModal('${f.id}')">Carte</button>` : ''}
        <button class="icon-btn" onclick="editLogbookEntry('${f.id}')">Modifier</button>
        <button class="icon-btn" onclick="deleteLogbookEntry('${f.id}')">Suppr.</button>
      </div></td>
    </tr>`;
  }).join('');
  el('logbookEmpty').style.display = all.length ? 'none' : 'block';
  if(el('logbookNoMatch')) el('logbookNoMatch').classList.toggle('hidden', !all.length || !!sorted.length);

  const totalMin = db.logbook.reduce((s,f) => s + f.durationMin, 0);
  el('statFlights').textContent = db.logbook.length;
  el('statHours').textContent = minToHhmm(totalMin);
  el('statLast').textContent = all.length ? all[0].date : '—';
}

function sendBriefingToLogbook(){
  editingLogbookId = null;
  el('logbookFormTitle').textContent = 'Ajouter un vol';
  el('lbDate').value = new Date().toISOString().slice(0,10);
  el('lbCallsign').value = el('callsign').value;
  el('lbDep').value = el('depIcao').value.toUpperCase();
  el('lbArr').value = el('arrIcao').value.toUpperCase();
  el('lbAircraft').value = el('aircraft').value;
  el('lbDuration').value = el('duration').value.match(/\d/) ? minToHhmm(parseDurationToMin(el('duration').value)) : '';
  el('lbNetwork').value = '';
  el('lbRemarks').value = el('notes').value;
  populateCareerSelect();
  el('lbCareer').value = '';
  populateHangarSelect();
  const hgSuggest = FBShared.suggestHangarAircraft(db.hangar, el('aircraft').value);
  el('lbHangar').value = hgSuggest ? hgSuggest.id : '';
  if(hgSuggest) el('lbAircraft').value = hgSuggest.name;
  el('lbPirep').value = 'none';
  setLbRules(state.rules);
  switchView('logbook');
}

function escapeHtml(str){
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/* =========================================================
   CAREER
   ========================================================= */
/* ---- v2.1 — Carrière refondue ----
   • Un seul bouton « + » en haut à droite (menu : Nouvelle carrière / Nouveau tour).
   • Création et modification dans des modales : grades et étapes saisis ligne par ligne,
     avec saisie rapide (coller « LFPG EDDF LOWW LIRF » ou « LFPG-EDDF » ligne à ligne).
   • Tours possibles pour toutes les carrières (plus seulement IVAO).
   • Étapes validées automatiquement quand un vol du logbook correspond (option par tour). */
let editingCareerId = null;
let _careerRanksDraft = [];

const CAREER_TYPES = { VA: 'Compagnie virtuelle', IVAO: 'IVAO', VATSIM: 'VATSIM', Autre: 'Autre' };
const CAREER_PRESETS = {
  VA: [['Cadet', 0], ['First Officer', 50], ['Senior First Officer', 150], ['Captain', 300], ['Senior Captain', 600]],
  IVAO: [['FS1', 0], ['FS2', 25], ['FS3', 50], ['PP', 100], ['SPP', 300], ['CP', 500], ['ADP', 750], ['APE', 1000]],
  VATSIM: [['P0', 0], ['P1', 10], ['P2', 50], ['P3', 100], ['P4', 300]]
};

function careerMenuClose(){ const m = el('careerAddPop'); if(m) m.classList.add('hidden'); document.removeEventListener('click', careerMenuOutside, true); }
function careerMenuOutside(e){ if(!e.target.closest('#careerAddMenu')) careerMenuClose(); }
function toggleCareerAddMenu(e){
  if(e) e.stopPropagation();
  const m = el('careerAddPop');
  const open = m.classList.contains('hidden');
  m.classList.toggle('hidden', !open);
  if(open) setTimeout(() => document.addEventListener('click', careerMenuOutside, true), 0);
  else careerMenuClose();
}

/* ---------------- Carrière : modale ---------------- */
function resetCareerForm(){
  editingCareerId = null;
  el('careerFormTitle').textContent = 'Nouvelle carrière';
  el('carName').value = '';
  el('carType').value = 'VA';
  _careerRanksDraft = CAREER_PRESETS.VA.map(([name, hours]) => ({ name, hours }));
  renderCareerRanksEditor();
}
function openCareerEditor(id){
  careerMenuClose();
  resetCareerForm();
  if(id){
    const c = db.careers.find(x => x.id === id);
    if(c){
      editingCareerId = id;
      el('careerFormTitle').textContent = 'Modifier la carrière';
      el('carName').value = c.name;
      el('carType').value = c.type;
      _careerRanksDraft = (c.ranks || []).map(r => ({ name: r.name, hours: r.hours }));
      renderCareerRanksEditor();
    }
  }
  el('careerEditOverlay').classList.remove('hidden');
  setTimeout(() => el('carName').focus(), 30);
}
function closeCareerEditor(){ el('careerEditOverlay').classList.add('hidden'); editingCareerId = null; }
function editCareer(id){ openCareerEditor(id); }

function renderCareerRanksEditor(){
  const box = el('carRanksList');
  if(!_careerRanksDraft.length) _careerRanksDraft.push({ name: '', hours: 0 });
  box.innerHTML = _careerRanksDraft.map((r, i) => `<div class="rank-row" data-i="${i}">
      <span class="rank-idx">${i + 1}</span>
      <input type="text" class="rk-name" value="${escapeHtml(r.name)}" placeholder="Nom du grade" maxlength="40">
      <div class="rk-hours"><input type="number" class="rk-h" value="${r.hours}" min="0" step="1"${i === 0 ? ' title="Le premier grade commence à 0 h"' : ''}><span>h</span></div>
      <button class="icon-btn" type="button" data-act="del" title="Retirer ce grade"${_careerRanksDraft.length < 2 ? ' disabled' : ''}>✕</button>
    </div>`).join('');
  box.querySelectorAll('.rank-row').forEach(row => {
    const i = +row.dataset.i;
    row.querySelector('.rk-name').oninput = e => { _careerRanksDraft[i].name = e.target.value; };
    row.querySelector('.rk-h').oninput = e => { _careerRanksDraft[i].hours = parseFloat(e.target.value) || 0; };
    row.querySelector('.rk-name').onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); row.querySelector('.rk-h').focus(); } };
    row.querySelector('.rk-h').onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); addCareerRank(); } };
    row.querySelector('[data-act="del"]').onclick = () => { _careerRanksDraft.splice(i, 1); renderCareerRanksEditor(); };
  });
}
function addCareerRank(){
  const last = _careerRanksDraft[_careerRanksDraft.length - 1];
  _careerRanksDraft.push({ name: '', hours: last ? Math.round((last.hours || 0) + 50) : 0 });
  renderCareerRanksEditor();
  const rows = el('carRanksList').querySelectorAll('.rk-name');
  if(rows.length) rows[rows.length - 1].focus();
}
function applyCareerPreset(){
  const p = CAREER_PRESETS[el('carType').value];
  if(!p) return;
  const filled = _careerRanksDraft.some(r => r.name.trim());
  if(filled && !confirm('Remplacer les grades saisis par le modèle de ce type de carrière ?')) return;
  _careerRanksDraft = p.map(([name, hours]) => ({ name, hours }));
  renderCareerRanksEditor();
}

let _careerSaving = false;
async function saveCareer(){
  if(_careerSaving) return;
  const name = el('carName').value.trim();
  if(!name){ el('carName').focus(); el('carName').classList.add('field-err'); setTimeout(() => el('carName').classList.remove('field-err'), 1400); return; }
  const ranks = _careerRanksDraft.map(r => ({ name: (r.name || '').trim(), hours: Math.max(0, parseFloat(r.hours) || 0) }))
    .filter(r => r.name).sort((a, b) => a.hours - b.hours);
  if(ranks.length) ranks[0].hours = 0;
  _careerSaving = true;
  try{
    const career = { id: editingCareerId || 'c' + Date.now(), name, type: el('carType').value, ranks };
    if(editingCareerId){
      const idx = db.careers.findIndex(c => c.id === editingCareerId);
      if(idx > -1) db.careers[idx] = { ...db.careers[idx], ...career };
    } else {
      db.careers.push(career);
    }
    closeCareerEditor();
    renderCareers();
    populateCareerSelect();
    await saveDbNow();
  } finally { _careerSaving = false; }
}

async function deleteCareer(id){
  const c = db.careers.find(x => x.id === id);
  const nTours = c && c.tours ? c.tours.length : 0;
  if(!confirm(`Supprimer cette carrière${nTours ? ` et ses ${nTours} tour${nTours > 1 ? 's' : ''}` : ''} ? Les vols liés resteront dans le logbook mais perdront ce lien.`)) return;
  db.careers = db.careers.filter(c => c.id !== id);
  db.logbook.forEach(f => { if(f.careerId === id) f.careerId = null; });
  renderCareers();
  populateCareerSelect();
  renderLogbook();
  await saveDbNow();
}

function careerProgress(c){
  const flights = db.logbook.filter(f => f.careerId === c.id);
  const totalMin = flights.reduce((s, f) => s + (f.durationMin || 0), 0);
  const totalHours = totalMin / 60;
  const ranks = c.ranks && c.ranks.length ? c.ranks : [{ name: 'Non défini', hours: 0 }];
  let current = ranks[0], next = null, idx = 0;
  for(let i = 0; i < ranks.length; i++){
    if(totalHours >= ranks[i].hours){ current = ranks[i]; idx = i; }
    if(totalHours < ranks[i].hours){ next = ranks[i]; break; }
  }
  const from = current.hours || 0;
  const pct = next ? Math.max(0, Math.min(100, ((totalHours - from) / Math.max(0.01, next.hours - from)) * 100)) : 100;
  const last = flights.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
  return { flights, totalHours, ranks, current, next, idx, pct, last };
}

function renderCareers(){
  autoValidateTours(false);
  const grid = el('careerGrid');
  if(!db.careers.length){
    grid.innerHTML = `<div class="career-empty">
      <div class="ce-icon">🎖️</div>
      <div><b>Aucune carrière pour l'instant</b><p>Crée une carrière (compagnie virtuelle, IVAO, VATSIM…) pour suivre tes heures, tes grades et tes tours.</p></div>
      <button class="btn primary" onclick="openCareerEditor()">＋ Nouvelle carrière</button>
    </div>`;
  } else {
    grid.innerHTML = db.careers.map(c => {
      const p = careerProgress(c);
      const tours = c.tours || [];
      const toursActive = tours.filter(t => t.legs && t.legs.length && !FBShared.tourIsComplete(t)).length;
      const toursDone = tours.filter(t => FBShared.tourIsComplete(t)).length;
      return `<div class="career-card">
        <div class="cc-head">
          <span class="cc-type t-${escapeHtml(c.type)}">${escapeHtml(CAREER_TYPES[c.type] || c.type)}</span>
          <div class="cc-actions">
            <button class="icon-btn" onclick="openCareerEditor('${c.id}')" title="Modifier la carrière">✎</button>
            <button class="icon-btn" onclick="deleteCareer('${c.id}')" title="Supprimer la carrière">🗑</button>
          </div>
        </div>
        <div class="name">${escapeHtml(c.name)}</div>
        <div class="cc-rank"><span class="rank-now">${escapeHtml(p.current.name)}</span>${p.ranks.length > 1 ? `<span class="cc-rank-n">grade ${p.idx + 1}/${p.ranks.length}</span>` : ''}</div>
        <div class="progress-track"><div class="progress-fill" style="width:${p.pct.toFixed(1)}%"></div></div>
        <div class="meta">
          <span>${p.totalHours.toFixed(1)} h</span>
          <span>${p.next ? `${escapeHtml(p.next.name)} dans ${Math.max(0, p.next.hours - p.totalHours).toFixed(1)} h` : 'Grade maximum atteint'}</span>
        </div>
        <div class="cc-stats">
          <div><b>${p.flights.length}</b><span>vol${p.flights.length > 1 ? 's' : ''}</span></div>
          <div><b>${toursActive}</b><span>tour${toursActive > 1 ? 's' : ''} en cours</span></div>
          <div><b>${toursDone}</b><span>terminé${toursDone > 1 ? 's' : ''}</span></div>
          <div><b>${p.last ? escapeHtml(FBShared.fmtDateFr(p.last.date)) : '—'}</b><span>dernier vol</span></div>
        </div>
        <button class="btn small block cc-addtour" onclick="openTourEditor(null, '${c.id}')">＋ Ajouter un tour à cette carrière</button>
      </div>`;
    }).join('');
  }
  renderTours();
  renderBriefingTourMatch();
}

/* =========================================================
   TOURS — liste, éditeur (modale), validation des étapes
   ========================================================= */
let editingTourId = null; // { careerId, tourId } ou null
let _justCompletedTourId = null;
let _tourLegsDraft = [];
let _toursDoneOpen = false; // état replié/déplié de la section "Tours terminés", conservé entre deux rendus
let _tourCoordsRequested = new Set(); // OACI déjà demandés à l'index local pour les distances des tours

// Timeline horizontale d'un tour (réutilisée dans la liste ET dans la fenêtre de détail).
function tourTrackHtml(c, t){
  const done = t.legs.filter(l => l.done).length;
  const nextIdx = t.legs.findIndex(l => !l.done);
  const nodes = [{ icao: t.legs[0].dep, done: t.legs[0].done || done > 0 }];
  let html = `<div class="tour-node ${nodes[0].done ? 'done':''}"><div class="dot"></div><div class="icao">${escapeHtml(nodes[0].icao || '----')}</div></div>`;
  t.legs.forEach((l, i) => {
    html += `<div class="tour-leg ${l.done ? 'done':''}${i === nextIdx ? ' next' : ''}"></div>`;
    html += `<div class="tour-node ${l.done ? 'done':''}${i === nextIdx ? ' next' : ''}" onclick="toggleTourLeg('${c.id}','${t.id}',${i})" title="Étape ${i + 1} : ${escapeHtml(l.dep)} → ${escapeHtml(l.arr)} — ${l.done ? 'cliquer pour annuler cette étape et les suivantes' : 'cliquer pour valider (et les étapes précédentes)'}">
      <div class="dot"></div><div class="icao">${escapeHtml(l.arr || '----')}</div>
    </div>`;
  });
  return html;
}

// Charge en tâche de fond les coordonnées des aéroports des tours (pour les distances
// orthodromiques des étapes non trackées), puis relance un rendu une seule fois.
function ensureTourCoords(tours){
  const missing = [];
  tours.forEach(({ t }) => t.legs.forEach(l => [l.dep, l.arr].forEach(icao => {
    const k = (icao || '').toUpperCase();
    if(k && _airportCoordCache[k] === undefined && !_tourCoordsRequested.has(k)){ missing.push(k); _tourCoordsRequested.add(k); }
  })));
  if(missing.length) resolveAirportCoords(missing).then(() => { renderTours(); refreshTourModalIfOpen(); });
}
function legNm(l){
  const a = cachedAirportLookup(l.dep), b = cachedAirportLookup(l.arr);
  return a && b ? Math.round(FBShared.haversineNm(a.lat, a.lon, b.lat, b.lon)) : null;
}

function renderTours(){
  const container = el('toursList');
  if(!container) return;

  // Le innerHTML est reconstruit à chaque rendu : on sauvegarde le scroll horizontal de
  // chaque piste de tour avant reconstruction, puis on le restaure juste après.
  const scrollPositions = {};
  container.querySelectorAll('.tour-card[data-tour-id]').forEach(card => {
    const track = card.querySelector('.tour-track');
    if(track) scrollPositions[card.dataset.tourId] = track.scrollLeft;
  });

  const all = [];
  db.careers.forEach(c => (c.tours || []).forEach(t => { if(t.legs && t.legs.length) all.push({ c, t }); }));
  el('toursHeadCount').textContent = '';
  if(!all.length){
    container.innerHTML = `<div class="tours-empty">Aucun tour pour le moment.${db.careers.length ? ' Clique sur <b>＋</b> en haut à droite puis « Nouveau tour ».' : ' Crée d\'abord une carrière.'}</div>`;
    return;
  }
  ensureTourCoords(all);

  // Un tour tout juste terminé reste affiché le temps de son animation, puis bascule
  // dans la section repliée "Tours terminés".
  const active = all.filter(({ t }) => !FBShared.tourIsComplete(t) || t.id === _justCompletedTourId);
  const completed = all.filter(({ t }) => FBShared.tourIsComplete(t) && t.id !== _justCompletedTourId)
    .map(x => ({ ...x, stats: FBShared.tourStats(x.c, x.t, db.logbook, cachedAirportLookup) }))
    .sort((a, b) => (b.stats.completedAt || '').localeCompare(a.stats.completedAt || ''));
  el('toursHeadCount').textContent = active.length ? String(active.length) : '';

  const activeHtml = active.length ? active.map(({ c, t }) => {
    const done = t.legs.filter(l => l.done).length;
    const pct = Math.round(100 * done / t.legs.length);
    const justCompleted = _justCompletedTourId === t.id;
    const nextIdx = t.legs.findIndex(l => !l.done);
    const next = nextIdx > -1 ? t.legs[nextIdx] : null;
    const nmTotal = t.legs.reduce((s, l) => s + (legNm(l) || 0), 0);
    const nmDone = t.legs.reduce((s, l) => s + (l.done ? (legNm(l) || 0) : 0), 0);
    const nextNm = next ? legNm(next) : null;
    const nextInfo = next ? cachedAirportLookup(next.arr) : null;
    return `<div class="tour-card ${justCompleted ? 'just-completed':''}" data-tour-id="${t.id}">
      <div class="tour-card-head">
        <div class="titles">
          <div class="career-name">${escapeHtml(c.name)}${t.autoValidate !== false ? ' · <span class="tc-auto" title="Les étapes se valident toutes seules quand un vol correspondant arrive dans le logbook">auto</span>' : ''}</div>
          <div class="tour-name">${escapeHtml(t.name)}</div>
        </div>
        <div class="tour-card-actions">
          <button class="icon-btn" onclick="openTourModal('${c.id}','${t.id}')">Détails</button>
          <button class="icon-btn" onclick="startEditTour('${c.id}','${t.id}')" title="Modifier le tour">✎</button>
          <button class="icon-btn" onclick="deleteTour('${c.id}','${t.id}')" title="Supprimer le tour">🗑</button>
        </div>
      </div>
      <div class="tc-progress">
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        <span class="tc-pct"><b>${done}</b>/${t.legs.length} étapes · ${pct} %${nmTotal ? ` · ${FBShared.fmtNm(nmDone)} / ${FBShared.fmtNm(nmTotal)}` : ''}</span>
      </div>
      ${justCompleted ? '<div class="tour-complete-badge">✓ Tour terminé — rangé dans « Tours terminés »</div>' : ''}
      ${next ? `<div class="tc-next">
        <span class="tc-next-k">Prochaine étape ${nextIdx + 1}</span>
        <span class="tc-next-v">${escapeHtml(next.dep)} → ${escapeHtml(next.arr)}${nextInfo && nextInfo.name ? ` <small>${escapeHtml(nextInfo.name)}</small>` : ''}${nextNm ? ` <small>· ${FBShared.fmtNm(nextNm)}</small>` : ''}</span>
        <button class="btn small" onclick="prepareTourLeg('${c.id}','${t.id}',${nextIdx})" title="Remplir le Briefing avec cette étape">✈ Préparer le vol</button>
        <button class="btn small" onclick="toggleTourLeg('${c.id}','${t.id}',${nextIdx})" title="Marquer cette étape comme faite">✓ Faite</button>
      </div>` : ''}
      <div class="tour-track">${tourTrackHtml(c, t)}</div>
    </div>`;
  }).join('') : '<div class="tours-empty">Aucun tour en cours — tous tes tours sont terminés 🎉</div>';

  const completedHtml = completed.length ? `
    <details class="tours-done" id="toursDone" ${_toursDoneOpen ? 'open' : ''}>
      <summary>
        <span class="chev"></span>
        <span class="tours-done-title">Tours terminés</span>
        <span class="tours-done-count">${completed.length}</span>
      </summary>
      <div class="tours-done-list">
        ${completed.map(({ c, t, stats }) => `
          <div class="tour-done-card" onclick="openTourModal('${c.id}','${t.id}')" title="Voir le détail du tour">
            <div class="tdc-titles">
              <div class="career-name">${escapeHtml(c.name)}</div>
              <div class="tour-name"><span class="tdc-check">✓</span>${escapeHtml(t.name)}</div>
            </div>
            <div class="tdc-stats">
              <div><span class="k">Terminé le</span><span class="v">${FBShared.fmtDateFr(stats.completedAt)}</span></div>
              <div><span class="k">Étapes</span><span class="v">${stats.legCount}</span></div>
              <div><span class="k">Temps de vol</span><span class="v">${stats.linkedCount ? FBShared.fmtHm(stats.totalMin) : '—'}</span></div>
              <div><span class="k">Distance</span><span class="v">${stats.distanceNm ? FBShared.fmtNm(stats.distanceNm) : '—'}</span></div>
              <div><span class="k">Durée</span><span class="v">${stats.elapsedDays != null ? stats.elapsedDays + ' j' : '—'}</span></div>
            </div>
            <span class="tdc-open">Détails ›</span>
          </div>`).join('')}
      </div>
    </details>` : '';

  container.innerHTML = activeHtml + completedHtml;
  const details = el('toursDone');
  if(details) details.addEventListener('toggle', () => { _toursDoneOpen = details.open; });

  container.querySelectorAll('.tour-card[data-tour-id]').forEach(card => {
    const saved = scrollPositions[card.dataset.tourId];
    const track = card.querySelector('.tour-track');
    if(track && saved) track.scrollLeft = saved;
    else if(track){ const nx = track.querySelector('.tour-node.next'); if(nx) track.scrollLeft = Math.max(0, nx.offsetLeft - track.clientWidth / 2); }
  });

  if(_justCompletedTourId){
    const id = _justCompletedTourId;
    setTimeout(() => {
      if(_justCompletedTourId !== id) return;
      _justCompletedTourId = null;
      renderTours(); // bascule du tour dans la section "Tours terminés"
    }, 2600);
  }
}

// Remplit le Briefing avec l'étape (départ / arrivée) et y bascule.
function prepareTourLeg(careerId, tourId, i){
  const c = db.careers.find(x => x.id === careerId);
  const t = c && (c.tours || []).find(x => x.id === tourId);
  const l = t && t.legs[i];
  if(!l) return;
  el('depIcao').value = l.dep; el('arrIcao').value = l.arr;
  const a = cachedAirportLookup(l.dep), b = cachedAirportLookup(l.arr);
  if(a && a.name && !el('depName').value) el('depName').value = a.name;
  if(b && b.name) el('arrName').value = b.name;
  ['depIcao', 'arrIcao', 'depName', 'arrName'].forEach(id => el(id).dispatchEvent(new Event('input', { bubbles: true })));
  render();
  switchView('briefing');
  if(window.FBNotice) FBNotice.show({ kind: 'info', title: 'Étape chargée dans le Briefing', text: `${t.name} · étape ${i + 1} : ${l.dep} → ${l.arr}`, ms: 3500, sound: false });
}

/* ---------------- Éditeur de tour (modale) ---------------- */
function populateTourCareerSelect(){
  const sel = el('tourCareerSelect');
  if(!sel) return;
  const current = sel.value;
  sel.innerHTML = db.careers.length
    ? db.careers.map(c => `<option value="${c.id}">${escapeHtml(c.name)} · ${escapeHtml(CAREER_TYPES[c.type] || c.type)}</option>`).join('')
    : '<option value="">Aucune carrière</option>';
  if(current && db.careers.some(c => c.id === current)) sel.value = current;
}
function resetTourForm(){
  editingTourId = null;
  el('tourFormTitle').textContent = 'Nouveau tour';
  el('tourSaveBtn').textContent = 'Créer le tour';
  el('tourName').value = '';
  el('tourQuick').value = '';
  el('tourAuto').checked = true;
  _tourLegsDraft = [{ dep: '', arr: '' }];
  renderTourLegsEditor();
}
function openTourEditor(tour, careerId){
  careerMenuClose();
  if(!db.careers.length){
    if(confirm("Un tour appartient à une carrière. Créer d'abord une carrière ?")) openCareerEditor();
    return;
  }
  resetTourForm();
  populateTourCareerSelect();
  if(careerId) el('tourCareerSelect').value = careerId;
  if(tour){
    editingTourId = { careerId, tourId: tour.id };
    el('tourFormTitle').textContent = 'Modifier le tour';
    el('tourSaveBtn').textContent = 'Enregistrer les modifications';
    el('tourName').value = tour.name;
    el('tourAuto').checked = tour.autoValidate !== false;
    _tourLegsDraft = tour.legs.map(l => ({ dep: l.dep, arr: l.arr }));
    renderTourLegsEditor();
  }
  el('tourEditOverlay').classList.remove('hidden');
  setTimeout(() => el(tour ? 'tourName' : 'tourName').focus(), 30);
}
function closeTourEditor(){ el('tourEditOverlay').classList.add('hidden'); editingTourId = null; }
function startEditTour(careerId, tourId){
  const career = db.careers.find(c => c.id === careerId);
  const tour = career && (career.tours||[]).find(t => t.id === tourId);
  if(tour) openTourEditor(tour, careerId);
}

// Saisie rapide : « LFPG EDDF LOWW » (chaîne) ou une étape par ligne « LFPG-EDDF », « LFPG;EDDF »…
function parseTourLegsText(text){
  const lines = String(text || '').toUpperCase().split(/\r?\n/).map(l => l.match(/\b[A-Z][A-Z0-9]{3}\b/g) || []).filter(t => t.length);
  if(!lines.length) return [];
  if(lines.length > 1 && lines.every(t => t.length === 2)) return lines.map(([dep, arr]) => ({ dep, arr }));
  const chain = lines.flat();
  const legs = [];
  for(let i = 0; i + 1 < chain.length; i++) if(chain[i] !== chain[i + 1]) legs.push({ dep: chain[i], arr: chain[i + 1] });
  return legs;
}
function applyTourQuick(mode){
  const legs = parseTourLegsText(el('tourQuick').value);
  const msg = el('tourQuickMsg');
  if(!legs.length){ msg.className = 'status-msg err'; msg.textContent = 'Aucun code OACI reconnu (4 caractères, ex : LFPG EDDF LOWW).'; return; }
  const cur = _tourLegsDraft.filter(l => l.dep || l.arr);
  _tourLegsDraft = mode === 'append' ? cur.concat(legs) : legs;
  el('tourQuick').value = '';
  // Phrases complètes (et non assemblées par morceaux) pour qu'elles se traduisent en EN / ES.
  const n = legs.length, added = mode === 'append';
  const legsMsg = n > 1 ? (added ? `${n} étapes ajoutées.` : `${n} étapes créées.`) : (added ? `${n} étape ajoutée.` : `${n} étape créée.`);
  msg.className = 'status-msg ok'; msg.textContent = legsMsg;
  const shown = msg.textContent;
  setTimeout(() => { if(msg.textContent === shown) msg.textContent = ''; }, 3000);
  renderTourLegsEditor();
}

const refreshTourLegsMeta = debounce(async () => {
  const codes = [...new Set(_tourLegsDraft.flatMap(l => [l.dep, l.arr]).filter(c => /^[A-Z0-9]{4}$/.test(c || '')))];
  if(codes.length) await resolveAirportCoords(codes);
  const rows = el('tourLegsList').querySelectorAll('.leg-row');
  let total = 0, count = 0;
  _tourLegsDraft.forEach((l, i) => {
    const row = rows[i]; if(!row) return;
    const a = l.dep && cachedAirportLookup(l.dep), b = l.arr && cachedAirportLookup(l.arr);
    const nm = a && b ? Math.round(FBShared.haversineNm(a.lat, a.lon, b.lat, b.lon)) : null;
    if(nm != null){ total += nm; count++; }
    row.querySelector('.lg-nm').textContent = nm != null ? FBShared.fmtNm(nm) : '';
    row.querySelector('.lg-dep').classList.toggle('field-warn', !!(l.dep && l.dep.length === 4 && _airportCoordCache[l.dep] === null));
    row.querySelector('.lg-arr').classList.toggle('field-warn', !!(l.arr && l.arr.length === 4 && _airportCoordCache[l.arr] === null));
    row.querySelector('.lg-dep').title = a && a.name ? a.name : (l.dep && _airportCoordCache[l.dep] === null ? 'Aéroport inconnu de l\'index' : '');
    row.querySelector('.lg-arr').title = b && b.name ? b.name : (l.arr && _airportCoordCache[l.arr] === null ? 'Aéroport inconnu de l\'index' : '');
    const brk = i > 0 && _tourLegsDraft[i - 1].arr && l.dep && _tourLegsDraft[i - 1].arr !== l.dep;
    row.classList.toggle('leg-break', !!brk);
  });
  const valid = _tourLegsDraft.filter(l => /^[A-Z0-9]{4}$/.test(l.dep || '') && /^[A-Z0-9]{4}$/.test(l.arr || '')).length;
  const legsLabel = valid > 1 ? `${valid} étapes` : `${valid} étape`;
  el('tourLegsSummary').textContent = count ? `${legsLabel} · ${FBShared.fmtNm(total)}` : legsLabel;
}, 180);

function renderTourLegsEditor(focus){
  const box = el('tourLegsList');
  if(!_tourLegsDraft.length) _tourLegsDraft.push({ dep: '', arr: '' });
  box.innerHTML = _tourLegsDraft.map((l, i) => `<div class="leg-row" data-i="${i}">
      <span class="lg-idx">${i + 1}</span>
      <input type="text" class="lg-dep" value="${escapeHtml(l.dep)}" placeholder="Départ" maxlength="4" spellcheck="false">
      <span class="lg-arrow">→</span>
      <input type="text" class="lg-arr" value="${escapeHtml(l.arr)}" placeholder="Arrivée" maxlength="4" spellcheck="false">
      <span class="lg-nm"></span>
      <div class="lg-actions">
        <button class="icon-btn" type="button" data-act="up" title="Monter"${i === 0 ? ' disabled' : ''}>↑</button>
        <button class="icon-btn" type="button" data-act="down" title="Descendre"${i === _tourLegsDraft.length - 1 ? ' disabled' : ''}>↓</button>
        <button class="icon-btn" type="button" data-act="ins" title="Insérer une étape après">＋</button>
        <button class="icon-btn" type="button" data-act="del" title="Supprimer l'étape">✕</button>
      </div>
    </div>`).join('');
  box.querySelectorAll('.leg-row').forEach(row => {
    const i = +row.dataset.i;
    const dep = row.querySelector('.lg-dep'), arr = row.querySelector('.lg-arr');
    const norm = inp => { const v = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); if(v !== inp.value) inp.value = v; return v; };
    dep.oninput = () => { _tourLegsDraft[i].dep = norm(dep); if(dep.value.length === 4) arr.focus(); refreshTourLegsMeta(); };
    arr.oninput = () => {
      _tourLegsDraft[i].arr = norm(arr);
      // Chaînage : l'arrivée devient le départ de l'étape suivante si celui-ci est vide.
      const nx = _tourLegsDraft[i + 1];
      if(nx && !nx.dep && arr.value.length === 4){ nx.dep = arr.value; const nd = box.querySelector(`.leg-row[data-i="${i + 1}"] .lg-dep`); if(nd) nd.value = arr.value; }
      refreshTourLegsMeta();
    };
    arr.onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); insertTourLeg(i); } };
    dep.onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); arr.focus(); } };
    row.querySelector('[data-act="up"]').onclick = () => { [_tourLegsDraft[i - 1], _tourLegsDraft[i]] = [_tourLegsDraft[i], _tourLegsDraft[i - 1]]; renderTourLegsEditor(); };
    row.querySelector('[data-act="down"]').onclick = () => { [_tourLegsDraft[i + 1], _tourLegsDraft[i]] = [_tourLegsDraft[i], _tourLegsDraft[i + 1]]; renderTourLegsEditor(); };
    row.querySelector('[data-act="ins"]').onclick = () => insertTourLeg(i);
    row.querySelector('[data-act="del"]').onclick = () => { _tourLegsDraft.splice(i, 1); renderTourLegsEditor(); };
  });
  if(focus != null){ const f = box.querySelector(`.leg-row[data-i="${focus}"] ${_tourLegsDraft[focus].dep ? '.lg-arr' : '.lg-dep'}`); if(f) f.focus(); }
  refreshTourLegsMeta();
}
function insertTourLeg(after){
  const i = after == null ? _tourLegsDraft.length - 1 : after;
  const prev = _tourLegsDraft[i];
  _tourLegsDraft.splice(i + 1, 0, { dep: prev && prev.arr ? prev.arr : '', arr: '' });
  renderTourLegsEditor(i + 1);
}

let _tourSaving = false;
async function saveTour(){
  if(_tourSaving) return;
  const careerId = el('tourCareerSelect').value;
  const career = db.careers.find(c => c.id === careerId);
  if(!career){ alert("Crée d'abord une carrière."); return; }
  const name = el('tourName').value.trim() || 'Tour sans nom';
  const legs = _tourLegsDraft.map(l => ({ dep: (l.dep || '').trim().toUpperCase(), arr: (l.arr || '').trim().toUpperCase(), done: false }))
    .filter(l => l.dep && l.arr);
  const msg = el('tourEditMsg');
  if(!legs.length){ msg.className = 'status-msg err'; msg.textContent = 'Ajoute au moins une étape complète (départ et arrivée).'; return; }
  if(legs.some(l => !/^[A-Z0-9]{4}$/.test(l.dep) || !/^[A-Z0-9]{4}$/.test(l.arr))){ msg.className = 'status-msg err'; msg.textContent = 'Chaque code OACI doit faire 4 caractères.'; return; }
  msg.textContent = '';
  const autoValidate = el('tourAuto').checked;
  _tourSaving = true;
  try{
    if(editingTourId){
      // Si le tour est déplacé vers une autre carrière, on le retire de l'ancienne.
      const oldCareer = db.careers.find(c => c.id === editingTourId.careerId);
      const oldTour = oldCareer && (oldCareer.tours||[]).find(t => t.id === editingTourId.tourId);
      const previousLegs = oldTour ? oldTour.legs : [];
      // Conserve l'état "done" des étapes identiques (même départ / arrivée, dans l'ordre).
      const pool = previousLegs.map(l => ({ ...l }));
      const mergedLegs = legs.map(l => {
        const k = pool.findIndex(p => p && p.dep === l.dep && p.arr === l.arr);
        if(k < 0) return l;
        const prev = pool[k]; pool[k] = null;
        const kept = { ...l, done: prev.done };
        if(prev.doneAt) kept.doneAt = prev.doneAt;
        if(prev.flightId) kept.flightId = prev.flightId;
        return kept;
      });
      if(oldCareer && oldCareer.id !== careerId){
        oldCareer.tours = (oldCareer.tours||[]).filter(t => t.id !== editingTourId.tourId);
      }
      career.tours = career.tours || [];
      const existingIdx = career.tours.findIndex(t => t.id === editingTourId.tourId);
      const tourObj = { ...(oldTour || {}), id: editingTourId.tourId, name, legs: mergedLegs, autoValidate };
      if(FBShared.tourIsComplete(tourObj)) tourObj.completedAt = (oldTour && oldTour.completedAt) || new Date().toISOString();
      else delete tourObj.completedAt;
      if(existingIdx > -1) career.tours[existingIdx] = tourObj;
      else career.tours.push(tourObj);
    } else {
      career.tours = career.tours || [];
      career.tours.push({ id: 't' + Date.now(), name, legs, autoValidate, createdAt: new Date().toISOString() });
    }
    closeTourEditor();
    renderCareers();
    refreshTourModalIfOpen();
    await saveDbNow();
  } finally { _tourSaving = false; }
}

// v2.1 — validation automatique : la prochaine étape d'un tour (option « auto ») est validée dès
// qu'un vol du logbook a le même départ et la même arrivée, daté au plus tôt du jour de création du
// tour (ou de l'étape précédente) et pas déjà associé à une autre étape. Renvoie le nombre d'étapes validées.
function autoValidateTours(save){
  let changed = 0;
  const used = new Set();
  db.careers.forEach(c => (c.tours || []).forEach(t => (t.legs || []).forEach(l => { if(l.flightId) used.add(l.flightId); })));
  const byDate = db.logbook.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  db.careers.forEach(c => (c.tours || []).forEach(t => {
    if(t.autoValidate === false || !t.legs || !t.legs.length || FBShared.tourIsComplete(t)) return;
    let floor = String(t.createdAt || '').slice(0, 10);
    t.legs.forEach(l => { if(l.done && l.doneAt) floor = String(l.doneAt).slice(0, 10) > floor ? String(l.doneAt).slice(0, 10) : floor; });
    for(let i = t.legs.findIndex(l => !l.done); i > -1 && i < t.legs.length; i++){
      const l = t.legs[i];
      if(l.done) continue;
      const skip = new Set(t.autoSkip || []);
      const f = byDate.find(x => !used.has(x.id) && !skip.has(x.id) && (x.dep || '').toUpperCase() === l.dep && (x.arr || '').toUpperCase() === l.arr && (!floor || String(x.date || '') >= floor)
        && (!x.careerId || x.careerId === c.id));
      if(!f) break;
      used.add(f.id);
      l.done = true; l.flightId = f.id; l.doneAt = f.date ? `${f.date}T12:00:00.000Z` : new Date().toISOString(); l.auto = true;
      floor = String(f.date || floor);
      if(!t.startedAt) t.startedAt = l.doneAt;
      changed++;
      if(FBShared.tourIsComplete(t)){ t.completedAt = l.doneAt; _justCompletedTourId = t.id; }
      if(window.FBNotice) FBNotice.show({ kind: 'ok', title: FBShared.tourIsComplete(t) ? `Tour terminé : ${t.name} 🎉` : 'Étape de tour validée', text: `${t.name} · étape ${i + 1} : ${l.dep} → ${l.arr}`, ms: 5000 });
    }
  }));
  if(changed && save !== false) saveDbNow();
  else if(changed) queueSaveDb();
  return changed;
}

async function toggleTourLeg(careerId, tourId, legIndex){
  const career = db.careers.find(c => c.id === careerId);
  const tour = career && (career.tours||[]).find(t => t.id === tourId);
  if(!tour) return;
  const wasDone = tour.legs[legIndex].done;
  const wasComplete = FBShared.tourIsComplete(tour);
  const nowIso = new Date().toISOString();
  if(!wasDone){
    // Cliquer sur une étape valide aussi automatiquement toutes celles qui précèdent.
    // On mémorise la date de validation + le vol du logbook correspondant (s'il existe
    // déjà), pour les statistiques du tour une fois terminé.
    for(let i=0;i<=legIndex;i++){
      if(!tour.legs[i].done){ tour.legs[i].done = true; tour.legs[i].doneAt = nowIso; }
    }
    if(!tour.startedAt) tour.startedAt = nowIso;
    const matched = FBShared.tourLegFlights(career, tour, db.logbook);
    tour.legs.forEach((l, i) => { if(l.done && !l.flightId && matched[i]) l.flightId = matched[i].id; });
  } else {
    if(legIndex < tour.legs.length - 1 && tour.legs.slice(legIndex + 1).some(l => l.done)
      && !confirm(`Annuler l'étape ${legIndex + 1} et toutes les étapes suivantes déjà validées ?`)) return;
    // Recliquer dessus revient en arrière : dévalide cette étape et toutes celles qui suivent.
    // Les vols retirés d'une étape validée automatiquement ne la revalideront plus.
    for(let i=legIndex;i<tour.legs.length;i++){
      if(tour.legs[i].auto && tour.legs[i].flightId) tour.autoSkip = [...new Set([...(tour.autoSkip || []), tour.legs[i].flightId])].slice(-200);
      tour.legs[i].done = false;
      delete tour.legs[i].doneAt;
      delete tour.legs[i].flightId;
      delete tour.legs[i].auto;
    }
  }
  const nowAllDone = FBShared.tourIsComplete(tour);
  if(nowAllDone && !wasComplete){ _justCompletedTourId = tourId; tour.completedAt = nowIso; }
  if(!nowAllDone) delete tour.completedAt;
  renderCareers();
  refreshTourModalIfOpen();
  await saveDbNow();
}

async function deleteTour(careerId, tourId){
  if(!confirm('Supprimer ce tour ?')) return;
  const career = db.careers.find(c => c.id === careerId);
  if(!career) return;
  career.tours = (career.tours||[]).filter(t => t.id !== tourId);
  if(editingTourId && editingTourId.tourId === tourId) closeTourEditor();
  if(_tourModalRef && _tourModalRef.tourId === tourId) closeTourModal();
  renderCareers();
  await saveDbNow();
}

/* ---------------- Fenêtre de détail d'un tour (en cours ou terminé) ---------------- */
let _tourModalRef = null; // { careerId, tourId }
let tourModalMap = null, tourModalLayers = [];

// v2.5 : la modale s'ouvre toujours en haut (avant, elle gardait le défilement de la
// précédente ouverture, ou la carte la faisait défiler en se dessinant).
let _tourModalScrollTop = false;
function scrollModalTop(overlayId){
  const m = el(overlayId) && el(overlayId).querySelector('.modal');
  if(m) m.scrollTop = 0;
}
function openTourModal(careerId, tourId){
  _tourModalRef = { careerId, tourId };
  el('tourModalOverlay').classList.remove('hidden');
  scrollModalTop('tourModalOverlay');
  _tourModalScrollTop = true; // remis en haut une fois la carte dessinée (voir renderTourModal)
  renderTourModal();
}
function closeTourModal(){
  el('tourModalOverlay').classList.add('hidden');
  _tourModalRef = null;
}
function refreshTourModalIfOpen(){
  if(_tourModalRef && !el('tourModalOverlay').classList.contains('hidden')) renderTourModal();
}
function editTourFromModal(){
  if(!_tourModalRef) return;
  const { careerId, tourId } = _tourModalRef;
  closeTourModal();
  startEditTour(careerId, tourId);
}
function deleteTourFromModal(){
  if(!_tourModalRef) return;
  deleteTour(_tourModalRef.careerId, _tourModalRef.tourId);
}

async function renderTourModal(){
  const ref = _tourModalRef;
  if(!ref) return;
  const c = db.careers.find(x => x.id === ref.careerId);
  const t = c && (c.tours || []).find(x => x.id === ref.tourId);
  if(!t){ closeTourModal(); return; }
  await resolveAirportCoords(Array.from(new Set(t.legs.flatMap(l => [l.dep, l.arr]).filter(Boolean).map(x => x.toUpperCase()))));
  if(_tourModalRef !== ref) return;

  const s = FBShared.tourStats(c, t, db.logbook, cachedAirportLookup);
  const complete = FBShared.tourIsComplete(t);
  const F = FBShared;
  el('tourModalTitle').textContent = t.name;
  el('tourModalSub').innerHTML = `${escapeHtml(c.name)} · ${complete
    ? `<span class="ok-text">✓ Terminé le ${F.fmtDateFr(s.completedAt)}</span>`
    : `En cours — ${s.doneCount}/${s.legCount} étapes validées`}`;

  const topAircraft = Object.entries(s.aircraft).sort((a, b) => b[1] - a[1]).map(([n]) => n);
  el('tourModalStats').innerHTML = `
    <div class="tstat"><div class="cap">Étapes</div><div class="val">${s.doneCount}/${s.legCount}</div></div>
    <div class="tstat"><div class="cap">Temps de vol</div><div class="val">${s.linkedCount ? F.fmtHm(s.totalMin) : '—'}</div></div>
    <div class="tstat"><div class="cap">Distance du tour</div><div class="val">${s.distanceNm ? F.fmtNm(s.distanceNm) + (s.distanceEstimatedCount ? '<sup>*</sup>' : '') : '—'}</div></div>
    <div class="tstat"><div class="cap">Durée pour le boucler</div><div class="val">${complete && s.elapsedDays != null ? s.elapsedDays + ' jour' + (s.elapsedDays > 1 ? 's' : '') : '—'}</div></div>
    <div class="tstat"><div class="cap">Commencé le</div><div class="val">${F.fmtDateFr(s.startDate)}</div></div>
    <div class="tstat"><div class="cap">Terminé le</div><div class="val">${complete ? F.fmtDateFr(s.completedAt) : '—'}</div></div>
    <div class="tstat"><div class="cap">Toucher moyen</div><div class="val">${F.fmtFpm(s.avgLandingFpm)}</div></div>
    <div class="tstat"><div class="cap">Appareil${topAircraft.length > 1 ? 's' : ''}</div><div class="val val-sm">${topAircraft.length ? escapeHtml(topAircraft.slice(0, 2).join(', ')) + (topAircraft.length > 2 ? ` +${topAircraft.length - 2}` : '') : '—'}</div></div>
  `;
  el('tourModalTrack').innerHTML = tourTrackHtml(c, t);

  el('tourModalLegRows').innerHTML = s.legs.map(({ index, leg, flight: f, distanceNm, distanceEstimated, landingFpm }) => {
    const grade = F.landingGrade(landingFpm, f ? F.flightCategory(f) : null);
    const date = f ? f.date : (leg.doneAt ? String(leg.doneAt).slice(0, 10) : null);
    return `<tr class="${leg.done ? '' : 'leg-todo'}">
      <td class="muted">${index + 1}</td>
      <td><span class="leg-state ${leg.done ? 'done' : ''}"></span>${escapeHtml(leg.dep)} → ${escapeHtml(leg.arr)}</td>
      <td>${F.fmtDateFr(date)}</td>
      <td>${f ? escapeHtml(f.callsign || '—') : '<span class="muted">—</span>'}</td>
      <td>${f ? escapeHtml(f.aircraft || '—') : '<span class="muted">—</span>'}</td>
      <td>${f ? F.fmtHm(f.durationMin) : '<span class="muted">—</span>'}</td>
      <td>${distanceNm != null ? F.fmtNm(distanceNm) + (distanceEstimated ? '<sup>*</sup>' : '') : '—'}</td>
      <td>${landingFpm != null ? `<span class="grade-dot" style="background:${grade.color}" title="${grade.label}"></span>${F.fmtFpm(landingFpm)}` : '<span class="muted">—</span>'}</td>
      <td>${f && f.trackData ? `<button class="icon-btn" onclick="openRouteModal('${f.id}')">Carte</button>` : (leg.done && !f ? '<span class="muted" title="Aucun vol du logbook avec ce départ et cette arrivée">non trouvé</span>' : '')}</td>
    </tr>`;
  }).join('');

  const notes = [];
  if(s.distanceEstimatedCount) notes.push('* distance orthodromique départ → arrivée (étape sans vol tracké).');
  const missing = s.legs.filter(x => x.leg.done && !x.flight).length;
  if(missing) notes.push(`${missing} étape${missing > 1 ? 's' : ''} validée${missing > 1 ? 's' : ''} sans vol correspondant dans le logbook (même OACI de départ et d'arrivée) : temps de vol et atterrissage incomplets.`);
  el('tourModalNotes').textContent = notes.join(' ');

  // Carte : trajet réel pour les étapes trackées, grand cercle sinon.
  setTimeout(() => {
    if(!window.L || _tourModalRef !== ref) return;
    if(!tourModalMap){
      tourModalMap = L.map('tourModalMap', { attributionControl:true, zoomControl:true });
      darkTileLayer().addTo(tourModalMap);
      styleMapShell(tourModalMap);
    }
    tourModalLayers.forEach(l => tourModalMap.removeLayer(l));
    tourModalLayers = [];
    const bounds = [];
    s.legs.forEach(({ leg, flight: f }) => {
      const a = cachedAirportLookup(leg.dep), b = cachedAirportLookup(leg.arr);
      const path = f && f.trackData && Array.isArray(f.trackData.path) && f.trackData.path.length > 1
        ? f.trackData.path.map(p => [p.lat, p.lon]) : (a && b ? FBShared.greatCirclePoints(a, b, 40) : null);
      if(!path) return;
      const color = leg.done ? '#39e88f' : '#7c8894';
      if(leg.done) tourModalLayers.push(L.polyline(path, { color, weight: 7, opacity: .15 }).addTo(tourModalMap));
      tourModalLayers.push(L.polyline(path, { color, weight: 2.4, opacity: .95, dashArray: leg.done ? null : '5 6' }).addTo(tourModalMap));
      path.forEach(p => bounds.push(p));
    });
    const seen = new Set();
    t.legs.forEach(leg => [leg.dep, leg.arr].forEach(icao => {
      const k = (icao || '').toUpperCase(); if(seen.has(k)) return; seen.add(k);
      const info = cachedAirportLookup(k); if(!info) return;
      const m = L.circleMarker([info.lat, info.lon], { radius: 4.5, color: '#0a0d11', weight: 2, fillColor: '#e7edf2', fillOpacity: 1 })
        .bindTooltip(k, { permanent: t.legs.length <= 14, direction: 'top', className: 'tour-map-label', offset: [0, -4] })
        .addTo(tourModalMap);
      tourModalLayers.push(m);
      bounds.push([info.lat, info.lon]);
    }));
    tourModalMap.invalidateSize();
    if(bounds.length > 1) tourModalMap.fitBounds(L.latLngBounds(bounds), { padding: [28, 28] });
    else if(bounds.length === 1) tourModalMap.setView(bounds[0], 8);
    else tourModalMap.setView([46.6, 2.4], 4);
    if(_tourModalScrollTop){ _tourModalScrollTop = false; requestAnimationFrame(() => scrollModalTop('tourModalOverlay')); }
  }, 40);
}

/* =========================================================
   HANGAR — avions de l'utilisateur + statistiques par avion
   ---------------------------------------------------------
   Un avion = { id, name, icaoType, developer, matchKeys, addedAt } (v1.3.1 : fiche simplifiée).
   Association des vols : champ "Avion du hangar" du logbook (f.aircraftId), sinon
   automatique par mots-clés (voir FBShared.assignFlightsToHangar).
   ========================================================= */
let editingHangarId = null;
let _hangarSelectedId = null;
let _hangarShowAllFlights = false;
let _hangarCoordsRequested = false;

function populateHangarSelect(){
  const sel = el('lbHangar');
  if(sel){
    const current = sel.value;
    sel.innerHTML = '<option value="">Auto (d\'après les mots-clés)</option>' + db.hangar.map(a =>
      `<option value="${a.id}">${escapeHtml(a.name)}${a.icaoType ? ' · ' + escapeHtml(a.icaoType) : ''}</option>`).join('');
    sel.value = db.hangar.some(a => a.id === current) ? current : '';
  }
  const list = el('hangarAircraftList');
  if(list) list.innerHTML = db.hangar.map(a => `<option value="${escapeHtml(a.name)}">`).join('');
}

// Choisir un avion du hangar dans le formulaire du logbook remplit le champ "Appareil" avec
// son nom (s'il est vide ou ne contient qu'un code OACI / un mot-clé de cet avion) ; et
// inversement, taper le nom exact d'un avion du hangar le sélectionne.
function hangarAircraftLabelIsGeneric(a, text){
  const v = String(text || '').trim().toLowerCase();
  return !v || FBShared.hangarMatchKeys(a).includes(v);
}
function bindHangarLogbookControls(){
  el('lbHangar').addEventListener('change', () => {
    const a = db.hangar.find(x => x.id === el('lbHangar').value);
    if(a && hangarAircraftLabelIsGeneric(a, el('lbAircraft').value)) el('lbAircraft').value = a.name;
  });
  el('lbAircraft').addEventListener('change', () => {
    if(el('lbHangar').value) return;
    const v = el('lbAircraft').value.trim().toLowerCase();
    const a = db.hangar.find(x => x.name.trim().toLowerCase() === v);
    if(a) el('lbHangar').value = a.id;
  });
}

// Catégories du hangar (turbulence de sillage « à la FlightBrief »).
const HANGAR_CATEGORIES = [
  { key:'light',  label:'Light',  desc:'Monomoteurs & légers', icon:'🛩️', color:'var(--phosphor)' },
  { key:'medium', label:'Medium', desc:'Régionaux & moyen-courriers', icon:'✈️', color:'var(--accent-ifr)' },
  { key:'heavy',  label:'Heavy',  desc:'Gros porteurs', icon:'🛫', color:'var(--accent-vfr)' },
  { key:'jumbo',  label:'Jumbo',  desc:'Très gros porteurs', icon:'🐘', color:'#ff5c5c' }
];
// Suggestion de catégorie d'après le code OACI (pré-remplit le menu, modifiable).
const HANGAR_CATEGORY_HINTS = {
  jumbo: ['A388','B741','B742','B743','B744','B748','B74S','A225','A124'],
  heavy: ['A332','A333','A338','A339','A342','A343','A345','A346','A359','A35K','B762','B763','B764','B772','B773','B77L','B77W','B778','B779','B788','B789','B78X','MD11','DC10','L101','IL96','A306','A310','C5M','C17'],
  medium: ['A318','A319','A320','A321','A19N','A20N','A21N','B736','B737','B738','B739','B37M','B38M','B39M','B3XM','B712','B752','B753','BCS1','BCS3','E170','E175','E190','E195','E290','E295','CRJ2','CRJ7','CRJ9','CRJX','AT43','AT45','AT72','AT75','AT76','DH8A','DH8B','DH8C','DH8D','MD82','MD83','MD88','F70','F100','B463','RJ85','RJ1H','SB20','JS41','D328','E145','E135','C130','A400']
};
function suggestHangarCategory(icao){
  const k = String(icao || '').trim().toUpperCase();
  if(!k) return '';
  for(const cat of ['jumbo','heavy','medium']) if(HANGAR_CATEGORY_HINTS[cat].includes(k)) return cat;
  return k.length >= 3 ? 'light' : '';
}
function hangarCategory(key){ return HANGAR_CATEGORIES.find(c => c.key === key) || null; }
let _hangarCatFilter = 'all';

function resetHangarForm(){
  editingHangarId = null;
  el('hangarFormTitle').textContent = 'Ajouter un avion';
  ['hgName','hgType','hgDeveloper','hgKeys','hgCategory'].forEach(id => el(id).value = '');
  el('hgCategory').dataset.touched = '';
}
function openHangarForm(id){
  if(id) fillHangarForm(id); else resetHangarForm();
  el('hangarFormOverlay').classList.remove('hidden');
  setTimeout(() => el('hgName').focus(), 30);
}
function closeHangarForm(){
  el('hangarFormOverlay').classList.add('hidden');
  resetHangarForm();
}
function bindHangarFormControls(){
  // Le code OACI propose une catégorie tant que l'utilisateur n'en a pas choisi une lui-même.
  el('hgType').addEventListener('input', () => {
    if(el('hgCategory').dataset.touched) return;
    el('hgCategory').value = suggestHangarCategory(el('hgType').value);
  });
  el('hgCategory').addEventListener('change', () => { el('hgCategory').dataset.touched = '1'; });
  el('hangarFormOverlay').addEventListener('keydown', e => { if(e.key === 'Enter' && e.target.tagName === 'INPUT') saveHangarAircraft(); });
}

async function saveHangarAircraft(){
  const name = el('hgName').value.trim();
  if(!name){ alert('Indique au moins un nom pour cet avion.'); return; }
  const prev = editingHangarId ? db.hangar.find(a => a.id === editingHangarId) : null;
  const aircraft = {
    id: editingHangarId || 'a' + Date.now(),
    name,
    icaoType: el('hgType').value.trim().toUpperCase(),
    category: el('hgCategory').value || '',
    developer: el('hgDeveloper').value.trim(),
    matchKeys: el('hgKeys').value.trim(),
    addedAt: prev ? prev.addedAt : new Date().toISOString()
  };
  if(prev) db.hangar[db.hangar.indexOf(prev)] = aircraft;
  else db.hangar.push(aircraft);
  await saveDbNow();
  closeHangarForm();
  populateHangarSelect();
  // Si la catégorie filtrée masquerait le nouvel avion, on revient sur « Tous ».
  if(_hangarCatFilter !== 'all' && _hangarCatFilter !== (aircraft.category || 'none')) _hangarCatFilter = 'all';
  renderHangar();
  // Petit repère visuel sur la carte ajoutée/modifiée, SANS faire défiler la page.
  const card = document.querySelector(`.hangar-card[data-id="${aircraft.id}"]`);
  if(card){ card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1600); }
}

function fillHangarForm(id){
  const a = db.hangar.find(x => x.id === id);
  if(!a) return;
  editingHangarId = id;
  el('hangarFormTitle').textContent = 'Modifier l\'avion';
  el('hgName').value = a.name || '';
  el('hgType').value = a.icaoType || '';
  el('hgCategory').value = a.category || '';
  el('hgCategory').dataset.touched = a.category ? '1' : '';
  el('hgDeveloper').value = a.developer || '';
  // Anciennes fiches (v1.3.0) : l'immatriculation rejoint les mots-clés.
  el('hgKeys').value = [a.matchKeys, a.registration].filter(Boolean).join(', ');
}
function editHangarAircraft(id){ openHangarForm(id); }

async function deleteHangarAircraft(id){
  const a = db.hangar.find(x => x.id === id);
  if(!a || !confirm(`Retirer « ${a.name} » du hangar ? Les vols restent dans le logbook.`)) return;
  db.hangar = db.hangar.filter(x => x.id !== id);
  db.logbook.forEach(f => { if(f.aircraftId === id) f.aircraftId = null; });
  if(_hangarSelectedId === id) closeHangarDetail();
  await saveDbNow();
  populateHangarSelect();
  renderHangar();
}

// Le détail d'un avion s'ouvre dans une modale : la page du hangar ne défile plus
// (avant, le panneau s'insérait sous la grille et la page sautait au milieu).
function selectHangarAircraft(id){
  _hangarSelectedId = id;
  _hangarShowAllFlights = false;
  refreshHangarDetail();
  el('hangarDetailOverlay').classList.remove('hidden');
  el('hangarDetail').scrollTop = 0;
  document.querySelectorAll('.hangar-card').forEach(c => c.classList.toggle('selected', c.dataset.id === id));
}
function closeHangarDetail(){
  _hangarSelectedId = null;
  el('hangarDetailOverlay').classList.add('hidden');
  el('hangarDetail').innerHTML = '';
  document.querySelectorAll('.hangar-card.selected').forEach(c => c.classList.remove('selected'));
}
function refreshHangarDetail(){
  const a = _hangarSelectedId && db.hangar.find(x => x.id === _hangarSelectedId);
  if(!a){ closeHangarDetail(); return; }
  const assign = FBShared.assignFlightsToHangar(db.hangar, db.logbook);
  renderHangarDetail(el('hangarDetail'), a, assign[a.id], FBShared.aircraftStats(assign[a.id].flights, cachedAirportLookup, a.category || null));
}
function setHangarCatFilter(key){ _hangarCatFilter = key; renderHangar(); }

// Coordonnées de tous les aéroports du logbook (distances orthodromiques des vols non
// trackés) : chargées une fois en tâche de fond, puis nouveau rendu.
function ensureHangarCoords(){
  if(_hangarCoordsRequested) return;
  _hangarCoordsRequested = true;
  const icaos = Array.from(new Set(db.logbook.flatMap(f => [f.dep, f.arr]).filter(Boolean).map(x => x.toUpperCase())))
    .filter(k => _airportCoordCache[k] === undefined);
  if(icaos.length) resolveAirportCoords(icaos).then(() => {
    _hangarCoordsRequested = false;
    if(el('view-hangar').classList.contains('active')) renderHangar();
  });
  else _hangarCoordsRequested = false;
}

function renderHangar(){
  ensureHangarCoords();
  const assign = FBShared.assignFlightsToHangar(db.hangar, db.logbook);
  const statsById = {};
  db.hangar.forEach(a => { statsById[a.id] = FBShared.aircraftStats(assign[a.id].flights, cachedAirportLookup, a.category || null); });
  const F = FBShared;

  const totalMin = db.hangar.reduce((s, a) => s + statsById[a.id].totalMin, 0);
  el('hgStatCount').textContent = db.hangar.length;
  el('hgStatHours').textContent = F.fmtHm(totalMin);
  el('hgStatUnassigned').textContent = assign._unassigned.length;

  // Filtre par catégorie (n'affiche que les catégories utilisées).
  const catOf = a => hangarCategory(a.category) ? a.category : 'none';
  const counts = {}; db.hangar.forEach(a => { const k = catOf(a); counts[k] = (counts[k] || 0) + 1; });
  const groups = [...HANGAR_CATEGORIES, { key:'none', label:'Sans catégorie', desc:'À classer (bouton Modifier)', icon:'❔', color:'var(--text-secondary)' }].filter(c => counts[c.key]);
  if(_hangarCatFilter !== 'all' && !counts[_hangarCatFilter]) _hangarCatFilter = 'all';
  el('hangarCatFilter').innerHTML = groups.length > 1 ? `<div class="toggle-group">
      <button class="${_hangarCatFilter === 'all' ? 'active-ifr' : ''}" onclick="setHangarCatFilter('all')">Tous · ${db.hangar.length}</button>
      ${groups.map(c => `<button class="${_hangarCatFilter === c.key ? 'active-ifr' : ''}" onclick="setHangarCatFilter('${c.key}')">${c.key === 'none' ? 'À classer' : c.label} · ${counts[c.key]}</button>`).join('')}
    </div>` : '';

  const maxMin = Math.max(1, ...db.hangar.map(a => statsById[a.id].totalMin));
  const card = a => {
    const s = statsById[a.id];
    const grade = F.landingGrade(s.avgLandingFpm, a.category || null);
    const cat = hangarCategory(a.category);
    return `<div class="hangar-card ${_hangarSelectedId === a.id ? 'selected' : ''}" data-id="${a.id}" onclick="selectHangarAircraft('${a.id}')">
      <div class="hc-head">
        <span class="hc-type">${escapeHtml(a.icaoType || 'Avion')}</span>
        ${cat ? `<span class="hc-cat" style="--cat:${cat.color}">${cat.label}</span>` : ''}
        ${a.developer ? `<span class="hc-reg">${escapeHtml(a.developer)}</span>` : ''}
      </div>
      <div class="hc-name">${escapeHtml(a.name)}</div>
      <div class="hc-bar"><div class="hc-bar-fill" style="width:${Math.round((s.totalMin / maxMin) * 100)}%"></div></div>
      <div class="hc-stats">
        <div><span class="k">Heures</span><span class="v">${F.fmtHm(s.totalMin)}</span></div>
        <div><span class="k">Vols</span><span class="v">${s.flights}</span></div>
        <div><span class="k">Distance</span><span class="v">${s.distanceNm ? Math.round(s.distanceNm).toLocaleString(FBI18N.locale()) : '—'}<small> NM</small></span></div>
        <div><span class="k">Toucher moy.</span><span class="v">${s.avgLandingFpm != null ? `<i class="grade-dot" style="background:${grade.color}"></i>${Math.round(Math.abs(s.avgLandingFpm))}` : '—'}${s.avgLandingFpm != null ? '<small> fpm</small>' : ''}</span></div>
      </div>
      <div class="hc-foot">${s.lastDate ? 'Dernier vol le ' + F.fmtDateFr(s.lastDate) : 'Aucun vol pour le moment'}</div>
    </div>`;
  };
  const sortFn = (a, b) => statsById[b.id].totalMin - statsById[a.id].totalMin || a.name.localeCompare(b.name);

  if(!db.hangar.length){
    el('hangarGrid').innerHTML = `<div class="hangar-empty">Ton hangar est vide. Clique sur <b>＋ Ajouter un avion</b> en haut à droite pour créer ta première fiche.</div>`;
    return;
  }
  el('hangarGrid').innerHTML = groups
    .filter(c => _hangarCatFilter === 'all' || _hangarCatFilter === c.key)
    .map(c => {
      const list = db.hangar.filter(a => catOf(a) === c.key).sort(sortFn);
      const min = list.reduce((n, a) => n + statsById[a.id].totalMin, 0);
      return `<section class="hangar-cat" style="--cat:${c.color}">
        <div class="hangar-cat-head"><span class="ic">${c.icon}</span><h3>${c.label}</h3><span class="desc">${c.desc}</span>
          <span class="meta">${list.length} avion${list.length > 1 ? 's' : ''} · ${F.fmtHm(min)}</span></div>
        <div class="hangar-grid">${list.map(card).join('')}</div>
      </section>`;
    }).join('');
  if(_hangarSelectedId && !el('hangarDetailOverlay').classList.contains('hidden')) refreshHangarDetail();
}

function renderHangarDetail(detail, a, group, s){
  const F = FBShared;
  const flights = [...group.flights].sort((x, y) => (y.date || '').localeCompare(x.date || ''));
  const GR = F.landingGradesFor(a.category || null);
  const gradeTotal = GR.reduce((n, g) => n + s.grades[g.key], 0);
  const gradeMax = Math.max(1, ...GR.map(g => s.grades[g.key]));
  const rulesTotal = s.vfr + s.ifr;

  detail.innerHTML = `
    <div class="hd-head">
      <div>
        <div class="eyebrow">${escapeHtml([a.icaoType, a.developer].filter(Boolean).join(' · ') || 'Avion')}</div>
        <div class="hd-name">${escapeHtml(a.name)}</div>
      </div>
      <div class="row-actions">
        <button class="icon-btn" onclick="editHangarAircraft('${a.id}')">Modifier</button>
        <button class="icon-btn" onclick="deleteHangarAircraft('${a.id}')">Retirer</button>
        <button class="icon-btn" onclick="closeHangarDetail()">Fermer</button>
      </div>
    </div>

    <div class="telemetry-grid hd-stats">
      <div class="tstat"><div class="cap">Vols</div><div class="val">${s.flights}</div></div>
      <div class="tstat"><div class="cap">Heures de vol</div><div class="val">${F.fmtHm(s.totalMin)}</div></div>
      <div class="tstat"><div class="cap">Durée moyenne</div><div class="val">${s.avgMin != null ? F.fmtHm(s.avgMin) : '—'}</div></div>
      <div class="tstat"><div class="cap">Distance parcourue</div><div class="val">${s.distanceNm ? F.fmtNm(s.distanceNm) + (s.distanceEstimatedCount ? '<sup>*</sup>' : '') : '—'}</div></div>
      <div class="tstat"><div class="cap">Distance moyenne / vol</div><div class="val">${s.avgDistanceNm != null ? F.fmtNm(s.avgDistanceNm) : '—'}</div></div>
      <div class="tstat"><div class="cap">Taux moyen au toucher</div><div class="val">${F.fmtFpm(s.avgLandingFpm)}</div></div>
      <div class="tstat"><div class="cap">Meilleur toucher</div><div class="val">${s.bestLanding ? F.fmtFpm(s.bestLanding.fpm) : '—'}</div></div>
      <div class="tstat"><div class="cap">Toucher le plus dur</div><div class="val">${s.worstLanding ? F.fmtFpm(s.worstLanding.fpm) : '—'}</div></div>
      <div class="tstat"><div class="cap">Rebonds</div><div class="val">${s.landingCount ? `${s.bounceTotal} <small>(${s.flightsWithBounce}/${s.trackedCount} vols)</small>` : '—'}</div></div>
      <div class="tstat"><div class="cap">Altitude max atteinte</div><div class="val">${s.maxAltFt != null ? s.maxAltFt.toLocaleString(FBI18N.locale()) + ' ft' : '—'}</div></div>
      <div class="tstat"><div class="cap">Vitesse max (IAS)</div><div class="val">${s.maxIasKt != null ? s.maxIasKt + ' kt' : '—'}</div></div>
      <div class="tstat"><div class="cap">Conso. moyenne</div><div class="val">${s.fuelPerHourLbs != null ? Math.round(s.fuelPerHourLbs).toLocaleString(FBI18N.locale()) + ' lbs/h' : '—'}</div></div>
      <div class="tstat"><div class="cap">Premier vol</div><div class="val">${F.fmtDateFr(s.firstDate)}</div></div>
      <div class="tstat"><div class="cap">Dernier vol</div><div class="val">${F.fmtDateFr(s.lastDate)}</div></div>
      <div class="tstat"><div class="cap">VFR / IFR</div><div class="val">${rulesTotal ? `${s.vfr} / ${s.ifr}` : '—'}</div></div>
      <div class="tstat"><div class="cap">Vols trackés</div><div class="val">${s.trackedCount}/${s.flights}</div></div>
    </div>

    <div class="hd-cols">
      <div>
        <h4 class="modal-subhead">Qualité des atterrissages</h4>
        ${gradeTotal ? `<div class="top-list">${GR.map(g => `
          <div class="row" style="--row-accent:${g.color};">
            <span class="rank" style="border-color:${g.color}55; color:${g.color};">●</span>
            <span class="name">${g.label}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.round((s.grades[g.key] / gradeMax) * 100)}%"></div></div>
            <span class="count">${s.grades[g.key]}<span class="pct">${Math.round((s.grades[g.key] / gradeTotal) * 100)}%</span></span>
          </div>`).join('')}</div>` : '<div class="hint">Aucun atterrissage mesuré : les taux de toucher viennent des vols trackés via SimConnect.</div>'}
      </div>
      <div>
        <h4 class="modal-subhead">Aéroports les plus fréquentés</h4>
        <div class="top-list" id="hdTopAirports"></div>
      </div>
    </div>


    <h4 class="modal-subhead">Vols (${flights.length})</h4>
    ${flights.length ? `<div style="overflow-x:auto;"><table class="phase-table">
      <thead><tr><th>Date</th><th>Indicatif</th><th>Trajet</th><th>Durée</th><th>Distance</th><th>Toucher</th><th>Lien</th><th></th></tr></thead>
      <tbody>${flights.slice(0, _hangarShowAllFlights ? flights.length : 25).map(f => {
        const lr = F.flightLandingRate(f), g = F.landingGrade(lr, a.category || null);
        const d = F.flightDistance(f, cachedAirportLookup);
        return `<tr>
          <td>${F.fmtDateFr(f.date)}</td>
          <td>${escapeHtml(f.callsign || '—')}</td>
          <td>${escapeHtml(f.dep || '----')} → ${escapeHtml(f.arr || '----')}</td>
          <td>${F.fmtHm(f.durationMin)}</td>
          <td>${d.nm != null ? F.fmtNm(d.nm) + (d.estimated ? '<sup>*</sup>' : '') : '—'}</td>
          <td>${lr != null ? `<span class="grade-dot" style="background:${g.color}"></span>${F.fmtFpm(lr)}` : '—'}</td>
          <td><span class="pill ${f.aircraftId === a.id ? 'ok' : 'pending'}" title="${f.aircraftId === a.id ? 'Choisi dans le logbook' : 'Associé automatiquement par mot-clé'}">${f.aircraftId === a.id ? 'Manuel' : 'Auto'}</span></td>
          <td>${f.trackData ? `<button class="icon-btn" onclick="openRouteModal('${f.id}')">Carte</button>` : ''}</td>
        </tr>`;
      }).join('')}</tbody></table></div>${flights.length > 25 && !_hangarShowAllFlights ? `<div class="btn-row"><button class="btn small" onclick="_hangarShowAllFlights = true; refreshHangarDetail();">Afficher les ${flights.length} vols</button></div>` : ''}` : '<div class="hint">Aucun vol associé. Choisis cet avion dans le champ « Avion du hangar » en enregistrant un vol, ou ajoute des mots-clés qui correspondent au champ « Appareil » de tes vols.</div>'}
    <div class="hint" style="margin-top:8px;">${[
      s.distanceEstimatedCount ? '* distance orthodromique départ → arrivée (vol non tracké).' : '',
      group.autoCount ? `${group.autoCount} vol${group.autoCount > 1 ? 's' : ''} associé${group.autoCount > 1 ? 's' : ''} automatiquement par mot-clé.` : ''
    ].filter(Boolean).join(' ')}</div>
  `;
  renderTopListFromCounts('hdTopAirports', s.airports, 5, 'var(--accent-vfr)');
}

/* =========================================================
   TRACKING DE VOL (SimConnect) + CARTE
   ========================================================= */
let trackMap = null, trackPathLine = null, trackPlaneMarker = null;
let modalMap = null, modalPhaseLayers = [];
let _liveTrackPoints = [];
let _lastTrackedFlight = null; // en attente d'ajout au logbook
let _trackerConnectedState = false; // connecté ou en tracking auprès du simulateur
let _pendingManualStop = false; // true entre le clic sur "Arrêter le vol & envoyer le PIREP" et l'événement flight-end correspondant

// Un seul chemin d'envoi vers le logbook pour un vol suivi par le simulateur : tant que
// le tracking est actif (connecté/en vol) ou qu'un vol tracké attend son envoi de PIREP,
// le bouton d'enregistrement manuel du Briefing est masqué pour éviter le doublon
// "Enregistrer ce vol dans le logbook" + "Envoyer le PIREP" pour un seul et même vol.
function updateBriefingSaveVisibility(){
  const row = el('briefingSaveRow');
  const hint = el('briefingSaveHint');
  if(!row) return;
  const hideManualSave = _trackerConnectedState || !!_lastTrackedFlight;
  row.style.display = hideManualSave ? 'none' : '';
  if(hint) hint.style.display = hideManualSave ? '' : 'none';
}

const PHASE_META = {
  taxi_out:       { label:'Roulage (départ)',   color:'#7c8894' },
  liftoff:        { label:'Décollage',          color:'#ffd166' },
  initial_climb:  { label:'Montée initiale',    color:'#ff9f43' },
  climb:          { label:'Montée',             color:'#ffb020' },
  cruise:         { label:'Croisière',          color:'#39e88f' },
  descent:        { label:'Descente',           color:'#54d6e8' },
  approach:       { label:'Approche',           color:'#4d7cff' },
  final_approach: { label:'Approche finale',    color:'#a06cf5' },
  touchdown:      { label:'Toucher des roues',  color:'#ff5c5c' },
  taxi_in:        { label:'Roulage (arrivée)',  color:'#7c8894' }
};
function phaseMeta(p){ return PHASE_META[p] || { label:p, color:'#7c8894' }; }
function fmtDuration(sec){
  if(sec < 60) return sec + ' s';
  const m = Math.floor(sec/60), s = Math.round(sec%60);
  return m + ' min' + (s ? ' ' + s + 's' : '');
}

let trackPathGlow = null;

// Icône avion en SVG, tournée dynamiquement selon le cap (voir updatePlaneMarker).
function planeDivIcon(color){
  return L.divIcon({
    className: 'plane-marker',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    html: `<div class="plane-marker-rotor" style="--plane-color:${color}">
      <svg viewBox="0 0 24 24"><path d="M12 1.5 L15 10 L22.5 14 L22.5 16.5 L15 14.5 L15 19.5 L18.5 22 L18.5 23.5 L12 22 L5.5 23.5 L5.5 22 L9 19.5 L9 14.5 L1.5 16.5 L1.5 14 L9 10 Z"/></svg>
    </div>`
  });
}
function updatePlaneMarker(marker, latlng, headingDeg){
  marker.setLatLng(latlng);
  const el = marker.getElement();
  if(el){
    const rotor = el.querySelector('.plane-marker-rotor');
    if(rotor) rotor.style.transform = `rotate(${headingDeg || 0}deg)`;
  }
}

// Ajoute un fond de carte sombre (CARTO Dark Matter) + contrôles Leaflet restylés,
// nettement plus modernes que les tuiles OSM claires et les boutons par défaut.
// Clé API CARTO Basemaps requise depuis leur passage en accès authentifié (fair use
// jusqu'à 5M requêtes/mois) — sans elle, les tuiles raster ne se chargent plus du tout.
const CARTO_BASEMAPS_API_KEY = 'cb1_2im1_1_fa460d4190b921c1db2ac2f8';
function styleMapShell(map){
  map.zoomControl.setPosition('bottomright');
  map.attributionControl.setPrefix(false);
}
function darkTileLayer(extra){
  return L.tileLayer(`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${CARTO_BASEMAPS_API_KEY}`, {
    ...(extra || {}), subdomains: 'abcd', maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
  });
}

function initTrackMap(){
  if(trackMap || !window.L) return;
  // Fluidité du zoom (v1.6.2) :
  // - preferCanvas : secteurs ATC, cercles d'approche, route et tracé sont dessinés sur un canvas
  //   au lieu de centaines de tracés SVG (le SVG recalculait chaque contour de FIR à chaque cran) ;
  // - pendant le suivi de l'avion, la molette zoome sur le centre (l'avion) au lieu de lutter
  //   avec le recentrage automatique.
  trackMap = L.map('trackMap', { attributionControl:true, zoomControl:true, preferCanvas:true, zoomSnap:0.5, zoomDelta:0.5, wheelPxPerZoomLevel:100, wheelDebounceTime:30, scrollWheelZoom: db.trackFollow ? 'center' : true }).setView([46.6, 2.4], 5);
  // Tuiles : pas de chargement des niveaux intermédiaires pendant l'animation, et une marge de
  // tuiles gardées en mémoire autour de la vue (moins de trous gris en dézoomant).
  darkTileLayer({ updateWhenZooming:false, keepBuffer:4 }).addTo(trackMap);
  styleMapShell(trackMap);
  trackPathGlow = L.polyline([], { color:'#54d6e8', weight:8, opacity:.18 }).addTo(trackMap);
  trackPathLine = L.polyline([], { color:'#54d6e8', weight:2.5, opacity:.95 }).addTo(trackMap);
  trackPlaneMarker = L.marker([46.6,2.4], { icon: planeDivIcon('var(--accent-vfr)') });
  // Déplacer la carte à la main coupe le suivi automatique (sinon elle se recentrerait
  // sur l'avion à la seconde suivante) ; le bouton « Suivre l'avion » le réactive.
  trackMap.on('dragstart', () => { if(db.trackFollow) setTrackFollow(false); });
  // Pendant une animation de zoom, on ne relance pas de panTo (sinon l'animation est coupée net).
  trackMap.on('zoomstart', () => { _trackMapZooming = true; });
  trackMap.on('zoomend', () => { _trackMapZooming = false; });
  setTrackFollow(db.trackFollow, true);
}
let _trackMapZooming = false;
function setTrackFollow(on, silent){
  db.trackFollow = !!on;
  if(trackMap && trackMap.scrollWheelZoom) trackMap.options.scrollWheelZoom = db.trackFollow ? 'center' : true;
  const btn = el('trackFollowBtn');
  if(btn){
    btn.classList.toggle('on', db.trackFollow);
    const lbl = btn.querySelector('span');
    if(lbl) lbl.textContent = db.trackFollow ? 'Suivi actif' : 'Suivre';
    else btn.textContent = db.trackFollow ? '◎ Suivi actif' : '○ Suivre';
  }
  if(!silent) queueSaveDb();
  if(db.trackFollow && trackMap && trackPlaneMarker && trackMap.hasLayer(trackPlaneMarker)){
    trackMap.panTo(trackPlaneMarker.getLatLng(), { animate:true, duration:0.5 });
  }
}
function toggleTrackFollow(){ setTrackFollow(!db.trackFollow); }

async function toggleTrackerConnection(){
  const btn = el('trkConnectBtn');
  const connected = await window.tracker.isConnected();
  if(connected){
    await window.tracker.disconnect();
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Connexion en cours…';
  const res = await window.tracker.connect();
  btn.disabled = false;
  if(!res.ok){
    el('trkStatusMsg').textContent = res.error || 'Connexion impossible.';
    el('trkStatusMsg').className = 'status-msg err';
    btn.textContent = 'Lancer le vol & le tracker';
  }
}

// Affiche/masque le bouton "Arrêter le vol & envoyer le PIREP", visible uniquement pendant
// qu'un vol est réellement en cours de suivi (du roulage au décollage jusqu'à l'atterrissage).
function setTrkStopVisible(visible){
  const row = el('trkStopRow'), hint = el('trkStopHint');
  if(row) row.classList.toggle('hidden', !visible);
  if(hint) hint.classList.toggle('hidden', !visible);
  if(!visible){
    const btn = el('trkStopBtn');
    if(btn){ btn.disabled = false; btn.textContent = 'Arrêter le vol & envoyer le PIREP'; }
  }
}

// Clôture le vol en cours immédiatement (sans attendre le délai de parking détecté
// automatiquement) et enchaîne directement sur l'envoi du PIREP complet dans le logbook —
// un seul clic pour arrêter le tracking ET envoyer le PIREP. La suite (remplissage des
// champs + enregistrement) est prise en charge par le handler onFlightEnd ci-dessous, une
// fois l'événement de fin de vol effectivement reçu du tracker.
async function stopTrackingAndSendPirep(){
  const btn = el('trkStopBtn');
  if(!btn || btn.disabled) return;
  btn.disabled = true;
  btn.textContent = 'Arrêt du vol…';
  _pendingManualStop = true;
  window.__fbManualStop = true; // v1.8 : pas de pop-up « Vol terminé » pour un arrêt manuel
  const res = await window.tracker.stopTracking();
  if(!res || !res.ok){
    _pendingManualStop = false;
    window.__fbManualStop = false;
    // v1.8 : vol trop court → pop-up « Enregistrer quand même » (événement flight-rejected).
    if(window.FBNotice && !(res && res.reason === 'too_short')) FBNotice.show({ kind: 'err', title: 'Aucun vol en cours à arrêter', text: "Le tracker ne suit aucun vol pour l'instant (avion pas encore parti ?).", ms: 8000 });
    btn.disabled = false;
    btn.textContent = 'Arrêter le vol & envoyer le PIREP';
    el('trkStatusMsg').textContent = res && res.reason === 'too_short'
      ? "Vol trop court pour être enregistré (moins de 2 minutes en l'air)."
      : 'Aucun vol en cours à arrêter.';
    el('trkStatusMsg').className = 'status-msg err';
  }
}

function setTrackerUiConnected(connected, tracking){
  const dot = el('trkStatusDot');
  dot.classList.toggle('connected', connected && !tracking);
  dot.classList.toggle('tracking', !!tracking);
  el('trkStatusText').textContent = tracking ? 'Vol en cours de tracking…' : (connected ? 'Connecté — en attente du décollage' : 'Non connecté');
  el('trkConnectBtn').textContent = connected ? 'Déconnecter' : 'Lancer le vol & le tracker';
  _trackerConnectedState = !!connected;
  updateBriefingSaveVisibility();
}

function initTrackerListeners(){
  if(!window.tracker) return;
  window.tracker.onStatus(data => {
    setTrackerUiConnected(!!data.connected, false);
    if(data.error){
      el('trkStatusMsg').textContent = 'Erreur : ' + data.error;
      el('trkStatusMsg').className = 'status-msg err';
    } else {
      el('trkStatusMsg').textContent = data.connected ? `Connecté (${data.sim || 'simulateur'}).` : '';
      el('trkStatusMsg').className = 'status-msg';
    }
    if(!data.connected){
      _liveTrackPoints = [];
      if(trackPathLine){ trackPathLine.setLatLngs([]); trackPathGlow.setLatLngs([]); }
      if(trackPlaneMarker && trackMap) trackMap.removeLayer(trackPlaneMarker);
      el('liveReportPanel').classList.add('hidden');
      el('liveTrackHint').textContent = 'Connecte-toi au simulateur ci-contre pour afficher la carte, la télémétrie et le rapport de vol en direct.';
      _overlayTelemetry = { callsign:null, dep:null, arr:null, altFt:null, headingDeg:null, comFreqMhz:null, phase:null, distanceNm:null, progressPct:null };
      renderLiveOverlayPreview();
      pushLiveOverlayTelemetry();
      setTrkStopVisible(false);
      _pendingManualStop = false;
    }
  });

  window.tracker.onFlightStart(data => {
    setTrackerUiConnected(true, true);
    setTrkStopVisible(true);
    _liveTrackPoints = [];
    if(trackPathLine){ trackPathLine.setLatLngs([]); trackPathGlow.setLatLngs([]); }
    if(data.aircraft) el('trkAircraftName').textContent = 'Appareil détecté : ' + data.aircraft;
    el('liveReportPanel').classList.add('hidden');
    el('liveTrackHint').textContent = 'Vol en cours de suivi — les phases et le rapport détaillé se complètent ci-dessous au fil du vol.';
    // Nouveau vol : on repart d'une télémétrie propre pour l'overlay live et on
    // (re)calcule la distance totale départ -> arrivée pour la progression en %.
    _overlayTelemetry = { callsign: el('callsign').value, dep: el('depIcao').value, arr: el('arrIcao').value, altFt:null, headingDeg:null, comFreqMhz:null, phase:null, distanceNm:null, progressPct:null };
    _overlayArrCoord = null;
    updateOverlayRouteDistance();
  });

  window.tracker.onTelemetry(data => {
    // v1.8 : ce qu'attend la clôture automatique une fois l'avion garé.
    const eh = el('trkEndHint');
    if(eh){
      const msg = data.endHint === 'engines' ? "🅿️ Avion garé : coupe les moteurs pour clôturer le vol (ou utilise le bouton ci-dessus)."
        : data.endHint === 'closing' ? '✅ Moteurs coupés : clôture du vol…'
        : data.endHint === 'parked' ? '🅿️ Avion immobile : le vol se clôture tout seul dans quelques secondes.' : '';
      eh.textContent = msg; eh.classList.toggle('hidden', !msg);
    }
    el('trkPhase').textContent = ({ idle:'—', ground:'Au sol / roulage', airborne:'En vol', landed:'Atterri / roulage' })[data.phase] || data.phase;
    el('trkAlt').textContent = Math.round(data.altFt).toLocaleString(FBI18N.locale()) + ' ft';
    el('trkIas').textContent = Math.round(data.iasKt) + ' kt';
    el('trkGs').textContent = Math.round(data.gsKt) + ' kt';
    el('trkVs').textContent = Math.round(data.vsFpm) + ' ft/min';
    el('trkHdg').textContent = Math.round(data.headingDeg) + '°';
    el('trkRadio').textContent = data.comFreqMhz != null ? data.comFreqMhz.toFixed(3) : '—';

    if(data.lat && data.lon && trackMap){
      const latlng = [data.lat, data.lon];
      if(!trackMap.hasLayer(trackPlaneMarker)) trackPlaneMarker.addTo(trackMap);
      updatePlaneMarker(trackPlaneMarker, latlng, data.headingDeg);
      if(data.phase === 'airborne'){
        // Un point tous les ~150 m suffit au tracé : la ligne reste légère même sur un long-courrier.
        const prev = _liveTrackPoints[_liveTrackPoints.length - 1];
        if(!prev || Math.abs(prev[0] - latlng[0]) + Math.abs(prev[1] - latlng[1]) > 0.0015){
          _liveTrackPoints.push(latlng);
          trackPathLine.addLatLng(latlng);
          trackPathGlow.addLatLng(latlng);
        }
      }
      if(db.trackFollow && !_trackMapZooming) trackMap.panTo(latlng, { animate:true, duration:0.5 });
    }

    // Overlay live personnalisable : champs instantanés (indicatif/route pris sur le
    // Briefing, le reste sur la télémétrie SimConnect).
    _overlayTelemetry.callsign = el('callsign').value;
    _overlayTelemetry.dep = el('depIcao').value;
    _overlayTelemetry.arr = el('arrIcao').value;
    _overlayTelemetry.altFt = data.altFt;
    _overlayTelemetry.headingDeg = data.headingDeg;
    _overlayTelemetry.comFreqMhz = data.comFreqMhz;
    if(!_overlayTelemetry.phase) _overlayTelemetry.phase = data.phase;
    renderLiveOverlayPreview();
    pushLiveOverlayTelemetry();
  });

  window.tracker.onFlightLanded(data => {
    setTrackerUiConnected(true, false);
    // Toucher des roues : progression forcée à 100 % pile à cet instant, plutôt que de
    // dépendre du calcul distance restante (qui peut ne pas retomber exactement à 0 NM).
    _overlayTelemetry.progressPct = 100;
    renderLiveOverlayPreview();
    pushLiveOverlayTelemetry();
    if(window.FBv15) FBv15.onLanded(data);
  });

  // Phases de vol + rapport détaillé qui se complètent directement dans l'app au fil
  // du vol (et pas seulement dans la vue synthétique de l'onglet Carte du Logbook une
  // fois le vol terminé) : réutilise les mêmes fonctions de rendu que la modale du
  // logbook (renderPhaseLegend / renderPhaseTable / renderProfileChart).
  if(window.tracker.onProgress){
    window.tracker.onProgress(data => {
      if(!data || !Array.isArray(data.phases) || !data.phases.length) return;
      el('liveTrackHint').textContent = `Vol en cours — ${minToHhmm(data.durationMin || 0)} écoulées, ${data.distanceNm || 0} NM parcourues.`;
      el('liveReportPanel').classList.remove('hidden');
      renderPhaseLegend(data.path, 'liveReportLegend');
      renderPhaseTable(data.phases, 'liveReportPhaseRows');
      renderProfileChart(data.path, 'liveReportProfile');

      // Overlay live : distance parcourue + progression (% de la distance totale
      // départ -> arrivée saisie dans le Briefing) + phase courante plus précise
      // (ex. "Croisière", "Descente"...) que le statut brut idle/ground/airborne/landed.
      _overlayTelemetry.distanceNm = data.distanceNm;
      // Progression = distance RESTANTE jusqu'à l'arrivée (voir onTelemetry, mis à jour à
      // chaque tick avec la position courante) plutôt que distance parcourue / ligne droite,
      // qui dépassait 100 % avant le toucher des roues sur un trajet non direct.
      const lastPt = Array.isArray(data.path) && data.path.length ? data.path[data.path.length - 1] : null;
      if(lastPt && lastPt.lat != null && lastPt.lon != null && _overlayArrCoord && _overlayTotalRouteNm){
        const remainingNm = haversineNmRenderer(lastPt.lat, lastPt.lon, _overlayArrCoord.lat, _overlayArrCoord.lon);
        _overlayTelemetry.progressPct = Math.max(0, Math.min(99, Math.round(100 * (1 - remainingNm / _overlayTotalRouteNm))));
      } else if(!_overlayTotalRouteNm){
        _overlayTelemetry.progressPct = null;
      }
      const lastPhase = data.phases[data.phases.length - 1];
      if(lastPhase) _overlayTelemetry.phase = lastPhase.phase;
      renderLiveOverlayPreview();
      pushLiveOverlayTelemetry();
    });
  }

  window.tracker.onFlightEnd(async data => {
    setTrackerUiConnected(true, false);
    setTrkStopVisible(false);
    _lastTrackedFlight = data;
    updateBriefingSaveVisibility();

    // Arrêt manuel via "Arrêter le vol & envoyer le PIREP" : un seul clic, donc pas d'étape
    // de relecture intermédiaire — on complète tous les champs et on enregistre directement.
    if(_pendingManualStop){
      _pendingManualStop = false;
      await applyTrackedFlightToLogbook(false);
      el('trkStatusMsg').textContent = 'Vol arrêté et PIREP envoyé dans le logbook (tous les champs complétés) ✓';
      el('trkStatusMsg').className = 'status-msg ok';
      window.tracker.clearPendingFlight();
      return;
    }

    // Fin de vol détectée automatiquement (parking + délai écoulé) : on affiche le résumé
    // et on laisse la main pour envoyer le PIREP ou ignorer ce vol (ex. faux positif).
    renderTrkResultPanel(data);
    window.tracker.clearPendingFlight(); // le vol a atteint le renderer, plus besoin de la sauvegarde de secours
  });
}

// Remplit le panneau de résultat post-vol (stats + rapport détaillé). Factorisé pour être
// réutilisé à la fois par la fin de vol normale (onFlightEnd ci-dessus) et par la récupération
// d'un vol resté en sauvegarde de secours après un crash/fermeture inattendue (voir
// checkForRecoverableFlight, appelée au démarrage de l'appli).
// v2.1 — assiette et angle de crabe au toucher (vols trackés à partir de la v2.1).
function fmtTdPitch(td){
  // Vols d'avant la v2.1 : assiette du point de toucher (1 Hz, signe SimConnect inversé).
  const v = td && (td.tdPitchDeg != null ? td.tdPitchDeg : (Number.isFinite(td.pitchDeg) ? -td.pitchDeg : null));
  if(v == null || !isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}°${v < 0 ? ' (nez bas)' : ''}`;
}
function fmtTdCrab(td){
  const v = td && td.crabDeg;
  if(v == null || !isFinite(v)) return '—';
  if(Math.abs(v) < 0.5) return '0° (aligné)';
  return `${Math.abs(v).toFixed(1)}° ${v > 0 ? 'à droite' : 'à gauche'}`;
}
function renderTrkResultPanel(data){
  const dep = data.depGuess ? data.depGuess.icao : '----';
  const arr = data.arrGuess ? data.arrGuess.icao : '----';
  el('trkResRoute').textContent = `${dep} → ${arr}`;
  el('trkResDuration').textContent = minToHhmm(data.durationMin);
  el('trkResDistance').textContent = data.distanceNm + ' NM';
  el('trkResMaxAlt').textContent = data.maxAltFt.toLocaleString(FBI18N.locale()) + ' ft';
  el('trkResMaxIas').textContent = data.maxIasKt + ' kt';
  el('trkResLanding').textContent = data.landingRateFpm != null ? data.landingRateFpm + ' ft/min' : '—';
  el('trkResBounce').textContent = data.bounceCount ? `${data.bounceCount} rebond${data.bounceCount > 1 ? 's' : ''}` : 'Aucun';
  el('trkResMaxBank').textContent = (data.turnStats && data.turnStats.maxBankDeg)
    ? `${data.turnStats.maxBankDeg}°${data.turnStats.aggressiveTurnCount ? ' ⚠️' : (data.turnStats.steepTurnCount ? ' (serré)' : '')}`
    : '—';
  // v1.5 : facteur de charge, vent au toucher et note globale.
  const tdx = data.touchdown || {};
  el('trkResG').textContent = tdx.gForce != null ? tdx.gForce.toFixed(2) + ' G' : '—';
  el('trkResWind').textContent = tdx.windKt != null ? `${String(tdx.windDir ?? 0).padStart(3,'0')}°/${tdx.windKt} kt${tdx.crosswindKt != null ? ' · travers ' + Math.abs(tdx.crosswindKt) + ' kt' : ''}` : '—';
  const scx = FBShared.landingScore({ fpm: data.landingRateFpm, gForce: tdx.gForce, bounces: data.bounceCount || 0, zone: tdx.zone }, currentFlightCategory(data));
  el('trkResPitch').textContent = fmtTdPitch(tdx);
  el('trkResCrab').textContent = fmtTdCrab(tdx);
  el('trkResScore').innerHTML = scx ? `<span class="score-pill" style="--sc:${scx.color}">${scx.letter}</span> ${scx.score}/100` : '—';
  el('trkResultPanel').classList.remove('hidden');
  // Rapport final complet (avec la vraie phase d'atterrissage) à la place du live partiel.
  if(Array.isArray(data.phases) && data.phases.length){
    el('liveTrackHint').textContent = `Vol terminé — ${minToHhmm(data.durationMin || 0)}, ${data.distanceNm || 0} NM parcourues.`;
    el('liveReportPanel').classList.remove('hidden');
    renderPhaseLegend(data.path, 'liveReportLegend');
    renderPhaseTable(data.phases, 'liveReportPhaseRows');
    renderProfileChart(data.path, 'liveReportProfile');
  }
}

// Au démarrage : si une sauvegarde de secours existe (vol tracké puis appli fermée/plantée
// avant l'envoi manuel du PIREP), on la propose immédiatement plutôt que de la perdre en
// silence. "final:false" = vol interrompu en plein trajet (crash en vol) ; "final:true" =
// vol correctement terminé mais jamais confirmé dans le logbook avant la fermeture.
async function checkForRecoverableFlight(){
  try {
    const snapshot = await window.tracker.loadPendingFlight();
    if(!snapshot || !snapshot.result) return;
    _lastTrackedFlight = snapshot.result;
    updateBriefingSaveVisibility();
    renderTrkResultPanel(snapshot.result);
    setTimeout(() => { if(window.FBv18) FBv18.onRecovered(snapshot); }, 800);
    el('trkStatusMsg').textContent = snapshot.final
      ? '⚠️ Vol récupéré après une fermeture inattendue — vérifie les infos puis envoie le PIREP (ou ignore-le ci-dessous).'
      : '⚠️ Vol interrompu (crash/fermeture en plein trajet) — récupération partielle, certaines données (atterrissage, carburant) manquent. Vérifie avant d\'envoyer.';
    el('trkStatusMsg').className = 'status-msg warn';
  } catch(e) { /* pas de sauvegarde à récupérer, ou lecture impossible — on continue normalement */ }
}

// Remplit TOUS les champs du formulaire logbook à partir du vol tracké : les champs saisis
// dans le Briefing (indicatif, appareil, règles VFR/IFR) autant que les données mesurées par
// le tracker (dép/arr devinés, durée, trajet, stats). Avant : seuls dép/arr/durée/remarques
// étaient repris, laissant indicatif/appareil/règles vides dans le PIREP envoyé.
function populateLogbookFieldsFromTrackedFlight(data){
  resetLogbookForm();
  el('lbDate').value = data.startedAt.slice(0,10);
  el('lbCallsign').value = el('callsign').value.trim();
  const dep = el('depIcao').value.trim().toUpperCase() || (data.depGuess ? data.depGuess.icao : '');
  const arr = el('arrIcao').value.trim().toUpperCase() || (data.arrGuess ? data.arrGuess.icao : '');
  el('lbDep').value = dep;
  el('lbArr').value = arr;
  // Appareil, dans cet ordre :
  //  1. l'avion du hangar reconnu (Briefing ou nom détecté dans le simulateur) → son NOM dans
  //     le Hangar (v2.5 : « A320-200 » plutôt que le code OACI « A320 », sinon les heures de vol
  //     par appareil se rangeaient sous le code OACI et il fallait corriger à la main) ;
  //  2. le code OACI du plan SimBrief importé (si le champ Appareil n'a pas été modifié depuis) ;
  //  3. le champ Appareil du Briefing tel quel ;
  //  4. le nom brut envoyé par le simulateur (variable TITLE = nom de la livrée, ex :
  //     « FlyByWire A320neo Air France F-HBNA »), faute de mieux.
  const briefAc = el('aircraft').value.trim();
  const hgMatch = FBShared.suggestHangarAircraft(db.hangar, briefAc, data.simAircraft);
  const sbIcao = state.simbriefAcIcao && briefAc === (state.simbriefAcName || '').trim() ? state.simbriefAcIcao : '';
  el('lbAircraft').value = (hgMatch && hgMatch.name) || sbIcao || briefAc || data.simAircraft || '';
  populateHangarSelect();
  el('lbHangar').value = hgMatch ? hgMatch.id : '';
  setLbRules(state.rules === 'IFR' ? 'IFR' : 'VFR');
  el('lbDuration').value = minToHhmm(data.durationMin);
  el('lbNetwork').value = '';
  populateCareerSelect();
  el('lbCareer').value = '';
  el('lbPirep').value = 'none';
  const remarksBits = [
    `Distance : ${data.distanceNm} NM`,
    `Altitude max : ${data.maxAltFt} ft`,
    `Vitesse max : ${data.maxIasKt} kt`,
    data.landingRateFpm != null ? `Atterrissage : ${data.landingRateFpm} ft/min` : null,
    data.bounceCount ? `${data.bounceCount} rebond${data.bounceCount > 1 ? 's' : ''} au toucher` : null,
    data.touchdown && data.touchdown.zone ? `Toucher : piste ${data.touchdown.zone.runway}, ${data.touchdown.zone.distanceFromThresholdFt} ft après le seuil, ${data.touchdown.zone.lateralOffsetFt} ft à ${data.touchdown.zone.side}` : null,
    data.turnStats && data.turnStats.maxBankDeg ? `Virage max : ${data.turnStats.maxBankDeg}°${data.turnStats.aggressiveTurnCount ? ' (' + data.turnStats.aggressiveTurnCount + ' virage(s) engagé(s) >' + 45 + '°)' : (data.turnStats.steepTurnCount ? ' (' + data.turnStats.steepTurnCount + ' virage(s) serré(s))' : '')}` : null,
    data.fuelUsedLbs != null ? `Carburant utilisé : ${data.fuelUsedLbs} lbs` : null
  ].filter(Boolean);
  const briefingNotes = el('notes').value.trim();
  const tdw = data.touchdown || {};
  if(tdw.gForce != null) remarksBits.push(`Facteur de charge : ${tdw.gForce.toFixed(2)} G`);
  if(tdw.windKt != null) remarksBits.push(`Vent au toucher : ${String(tdw.windDir ?? 0).padStart(3,'0')}°/${tdw.windKt} kt${tdw.crosswindKt != null ? ' (travers ' + Math.abs(tdw.crosswindKt) + ' kt)' : ''}`);
  // v1.5 : note d'atterrissage et vol de nuit calculés une fois pour toutes à l'enregistrement.
  const landScore = FBShared.landingScore({ fpm: data.landingRateFpm, gForce: tdw.gForce, bounces: data.bounceCount || 0, zone: tdw.zone }, currentFlightCategory(data));
  if(landScore) remarksBits.push(`Note d'atterrissage : ${landScore.letter} (${landScore.score}/100)`);
  const nightAt = tdw.lat != null ? FBShared.isNightAt(tdw.lat, tdw.lon, tdw.ts || data.endedAt || data.startedAt) : null;
  el('lbRemarks').value = 'Vol tracké automatiquement — ' + remarksBits.join(' · ') + (briefingNotes ? ' · Notes de briefing : ' + briefingNotes : '');
  // Trajet complet + segmentation de phases + zone de toucher, associés au vol du logbook.
  _pendingTrackData = {
    landingScore: landScore ? { score: landScore.score, letter: landScore.letter } : null,
    night: nightAt,
    path: data.path, phases: data.phases, touchdown: data.touchdown, takeoff: data.takeoff || null,
    distanceNm: data.distanceNm, maxAltFt: data.maxAltFt, maxIasKt: data.maxIasKt,
    landingRateFpm: data.landingRateFpm, fuelUsedLbs: data.fuelUsedLbs,
    bounceCount: data.bounceCount, turnStats: data.turnStats,
    depGuess: data.depGuess, arrGuess: data.arrGuess,
    simAircraft: data.simAircraft || null
  };
}

// Envoie le PIREP du vol tracké dans le logbook en un seul clic : remplit tous les champs
// (voir populateLogbookFieldsFromTrackedFlight) ET enregistre directement — plus besoin d'un
// second clic sur "Enregistrer le vol" une fois basculé sur l'onglet Logbook. Par défaut on
// bascule sur l'onglet Logbook pour montrer le résultat ; passer `false` pour rester sur le
// Briefing (utilisé par l'arrêt manuel, qui affiche déjà une confirmation sur place).
async function applyTrackedFlightToLogbook(switchToLogbook){
  if(!_lastTrackedFlight) return;
  const data = _lastTrackedFlight;
  const v18ctx = window.FBv18 ? await FBv18.beforePirep(data) : null; // v1.8 : toast « Annuler » + briefing remis à zéro
  populateLogbookFieldsFromTrackedFlight(data);
  if(window.FBv15) await FBv15.attachFlightShots(data);
  if(window.FBCabin) await FBCabin.attachToTrack(data);
  const idsBefore = new Set(db.logbook.map(f => f.id));
  await saveLogbookEntry();
  dismissTrackedFlight();
  if(v18ctx) FBv18.afterPirep(v18ctx);
  const saved = db.logbook.find(f => !idsBefore.has(f.id));
  if(saved && window.FBCabin && FBCabin.afterFlightSaved) FBCabin.afterFlightSaved(saved.id); // v1.9 — publication GitHub Pages
  if(switchToLogbook !== false) switchView('logbook');
}

function dismissTrackedFlight(){
  _lastTrackedFlight = null;
  el('trkResultPanel').classList.add('hidden');
  updateBriefingSaveVisibility();
  window.tracker.clearPendingFlight();
}

/* ---------------- Modale carte de trajet + relecture détaillée (depuis le logbook) ---------------- */
function openRouteModal(flightId){
  const f = db.logbook.find(x => x.id === flightId);
  if(!f || !f.trackData) return;
  const td = f.trackData;
  el('routeModalTitle').textContent = `Trajet — ${f.callsign || 'Vol'} (${f.dep || '----'} → ${f.arr || '----'})`;
  el('routeModalStats').innerHTML = `
    <div class="tstat"><div class="cap">Distance</div><div class="val">${td.distanceNm ?? '—'} NM</div></div>
    <div class="tstat"><div class="cap">Altitude max</div><div class="val">${td.maxAltFt ?? '—'} ft</div></div>
    <div class="tstat"><div class="cap">Vitesse max</div><div class="val">${td.maxIasKt ?? '—'} kt</div></div>
    <div class="tstat"><div class="cap">Atterrissage</div><div class="val">${(td.landingRateFpm ?? td.landingRate) != null ? (td.landingRateFpm ?? td.landingRate) + ' ft/min' : '—'}</div></div>
    <div class="tstat"><div class="cap">Rebonds</div><div class="val">${td.bounceCount ? td.bounceCount : 'Aucun'}</div></div>
    <div class="tstat"><div class="cap">Virage max</div><div class="val">${(td.turnStats && td.turnStats.maxBankDeg) ? td.turnStats.maxBankDeg + '°' : '—'}</div></div>
  `;

  const hasDetailed = Array.isArray(td.phases) && td.phases.length > 0;
  el('routeModalDetailed').classList.toggle('hidden', !hasDetailed);
  el('routeModalLegend').innerHTML = '';

  if(hasDetailed){
    // Légende des phases réellement présentes dans ce vol
    renderPhaseLegend(td.path, 'routeModalLegend');

    renderPhaseTable(td.phases);
    renderProfileChart(td.path);
    if(td.touchdown) td.touchdown._score = FBShared.flightLandingScore(f);
    renderTouchdownPanel(td.touchdown, td.turnStats, td.takeoff);
    if(td.touchdown) delete td.touchdown._score;
  }
  if(window.FBv15) FBv15.renderApproach3D(f);
  FBv23.onRouteModal(f);

  el('routeModalOverlay').classList.remove('hidden');
  setTimeout(() => {
    if(!modalMap && window.L){
      modalMap = L.map('routeModalMap', { attributionControl:true, zoomControl:true });
      darkTileLayer().addTo(modalMap);
      styleMapShell(modalMap);
    }
    modalPhaseLayers.forEach(l => modalMap.removeLayer(l));
    modalPhaseLayers = [];

    const addGlowLine = (pts, color, weight) => {
      modalPhaseLayers.push(L.polyline(pts, { color, weight: weight + 5, opacity:.16 }).addTo(modalMap));
      modalPhaseLayers.push(L.polyline(pts, { color, weight, opacity:.95 }).addTo(modalMap));
    };

    const path = td.path || [];
    if(hasDetailed){
      // Un segment de polyligne par sous-phase contiguë, coloré selon PHASE_META
      let current = null;
      path.forEach(p => {
        const ph = p.subPhase || p.phase;
        if(!current || current.phase !== ph){
          if(current && current.pts.length > 1) addGlowLine(current.pts, phaseMeta(current.phase).color, 3.5);
          current = { phase: ph, pts: [] };
        }
        current.pts.push([p.lat, p.lon]);
      });
      if(current && current.pts.length > 1) addGlowLine(current.pts, phaseMeta(current.phase).color, 3.5);
    } else {
      addGlowLine(path.map(p => [p.lat, p.lon]), '#54d6e8', 2.5);
    }

    if(td.touchdown){
      modalPhaseLayers.push(L.circleMarker([td.touchdown.lat, td.touchdown.lon], { radius:6, color:'#ff5c5c', weight:2, fillColor:'#ff5c5c', fillOpacity:.9 }).addTo(modalMap));
    }

    const allPts = path.map(p => [p.lat, p.lon]);
    if(allPts.length > 1){
      modalMap.fitBounds(L.latLngBounds(allPts), { padding:[24,24] });
    } else if(allPts.length === 1){
      modalMap.setView(allPts[0], 12);
    } else {
      modalMap.setView([46.6,2.4], 4);
    }
    modalMap.invalidateSize();
  }, 30);
}

function renderPhaseTable(phases, targetId){
  el(targetId || 'routeModalPhaseRows').innerHTML = phases.map(p => {
    const m = phaseMeta(p.phase);
    return `<tr>
      <td><span class="dot" style="background:${m.color}"></span></td>
      <td>${m.label}</td>
      <td>${fmtDuration(p.durationSec)}</td>
      <td>${p.distanceNm ? p.distanceNm + ' NM' : '—'}</td>
      <td>${p.minAltFt === p.maxAltFt ? p.maxAltFt + ' ft' : p.minAltFt + '–' + p.maxAltFt + ' ft'}</td>
      <td>${p.avgIasKt} kt / ${p.maxIasKt} kt</td>
    </tr>`;
  }).join('');
}

// Petit graphe altitude + vitesse en SVG pur (pas de dépendance de charting).
function renderProfileChart(path, targetId){
  const target = el(targetId || 'routeModalProfile');
  if(!path || path.length < 2){ target.innerHTML = ''; return; }
  const w = 860, h = 150, padL = 42, padR = 10, padT = 10, padB = 18;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const maxAlt = Math.max(1, ...path.map(p => p.altFt || 0));
  const maxIas = Math.max(1, ...path.map(p => p.iasKt || 0));
  const t0 = path[0].ts, t1 = path[path.length-1].ts || t0 + 1;
  const xAt = ts => padL + ((ts - t0) / (t1 - t0 || 1)) * plotW;
  const yAlt = a => padT + plotH - (a / maxAlt) * plotH;
  const yIas = s => padT + plotH - (s / maxIas) * plotH;

  const altPts = path.map(p => `${xAt(p.ts).toFixed(1)},${yAlt(p.altFt||0).toFixed(1)}`).join(' ');
  const iasPts = path.map(p => `${xAt(p.ts).toFixed(1)},${yIas(p.iasKt||0).toFixed(1)}`).join(' ');

  // Bandes de fond colorées par phase, pour situer visuellement le profil
  let bands = '';
  let segStart = 0;
  for(let i=1;i<=path.length;i++){
    const changed = i===path.length || (path[i].subPhase||path[i].phase) !== (path[segStart].subPhase||path[segStart].phase);
    if(changed){
      const x1 = xAt(path[segStart].ts), x2 = xAt(path[i-1].ts);
      const color = phaseMeta(path[segStart].subPhase||path[segStart].phase).color;
      bands += `<rect x="${x1.toFixed(1)}" y="${padT}" width="${Math.max(1,(x2-x1)).toFixed(1)}" height="${plotH}" fill="${color}" opacity="0.12"></rect>`;
      segStart = i;
    }
  }

  const svg = `<svg class="profile-chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    ${bands}
    <text class="axis-label" x="${padL}" y="${padT+8}">${Math.round(maxAlt).toLocaleString(FBI18N.locale())} ft</text>
    <text class="axis-label" x="${padL}" y="${h-4}">0 ft</text>
    <polyline class="alt-line" points="${altPts}"></polyline>
    <polyline class="ias-line" points="${iasPts}"></polyline>
  </svg>
  <div class="profile-legend">
    <span><span class="swatch alt"></span>Altitude (max ${Math.round(maxAlt).toLocaleString(FBI18N.locale())} ft)</span>
    <span><span class="swatch ias"></span>Vitesse IAS (max ${Math.round(maxIas)} kt)</span>
  </div>`;
  target.innerHTML = svg;
}

// Légende des phases réellement présentes dans un trajet donné — partagée par la
// modale du logbook et le rapport en direct de la page Briefing.
function renderPhaseLegend(path, targetId){
  const presentPhases = [...new Set((path || []).map(p => p.subPhase || p.phase).filter(Boolean))];
  el(targetId).innerHTML = presentPhases.map(p => {
    const m = phaseMeta(p);
    return `<span class="item"><span class="dot" style="background:${m.color}"></span>${m.label}</span>`;
  }).join('');
}

// v2.2 — Récap décollage / atterrissage du logbook, rangé par cartes : Atterrissage (taux,
// G, schéma de piste, position et attitude au toucher), Vent, Décollage, Virages. Chaque
// carte aligne ses valeurs en lignes « libellé … valeur » plutôt qu'en tuiles éparpillées.
function renderTouchdownPanel(touchdown, turnStats, takeoff){
  const container = el('routeModalTouchdown');
  const nf = v => Number(v).toLocaleString(FBI18N.locale());
  const kv = rows => `<dl class="td2-kv">${rows.filter(Boolean).map(([k, v, tip]) => `<div${tip ? ` title="${escapeHtml(tip)}"` : ''}><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const card = (title, badge, body, cls) => `<section class="td2-card${cls ? ' ' + cls : ''}"><h5><span>${title}</span>${badge ? `<span class="td2-badge">${escapeHtml(badge)}</span>` : ''}</h5>${body}</section>`;
  const side = s => s === 'droite' ? 'à droite' : 'à gauche';

  // --- Virages ---
  const turnsCard = (turnStats && turnStats.totalTurns) ? card('Virages en vol', null, kv([
    ['Virages', turnStats.totalTurns],
    ['Inclinaison max', `${turnStats.maxBankDeg}°`],
    ['Serrés (&gt;30°)', turnStats.steepTurnCount],
    ['Engagés (&gt;45°)', turnStats.aggressiveTurnCount]
  ])) : '';

  // --- Décollage ---
  let depCard = '';
  if(takeoff && (takeoff.liftoffTs != null || takeoff.zone)){
    const kz = takeoff.zone;
    const p = takeoff.liftoffPitchDeg;
    depCard = card('Décollage', kz && kz.thresholdIdent ? 'RWY ' + kz.thresholdIdent : null, kv([
      ['Vitesse au décollage', takeoff.liftoffIasKt != null ? `${takeoff.liftoffIasKt} kt` : '—', 'Vitesse indiquée au moment où les roues quittent le sol'],
      takeoff.liftoffDistFt != null ? ['Roues en l\'air à', `${nf(takeoff.liftoffDistFt)} ft <small>· ${takeoff.liftoffPct} %</small>`, 'Distance depuis le seuil de la piste de départ'] : null,
      p != null && isFinite(p) ? ['Assiette', `${p > 0 ? '+' : ''}${p.toFixed(1)}°`] : null,
      kz && kz.lengthFt ? ['Longueur de piste', `${nf(kz.lengthFt)} ft`] : null
    ]), 'td2-dep');
  }

  if(!touchdown){
    container.innerHTML = (depCard || turnsCard)
      ? `<div class="td2"><div class="hint">Pas de donnée de toucher des roues pour ce vol.</div><div class="td2-grid td2-grid-side">${depCard}${turnsCard}</div></div>`
      : '<div class="hint">Pas de donnée de toucher des roues pour ce vol.</div>';
    return;
  }
  const zone = touchdown.zone;
  const fpm = touchdown.vsFpm;
  const sc = touchdown._score;
  const scoreHtml = sc ? `<div class="score-breakdown">
      <div class="score-big" style="--sc:${sc.color}"><span class="l">${sc.letter}</span><span class="n">${sc.score}<small>/100</small></span></div>
      <div class="score-parts">${sc.parts.map(p => `<div class="sp"><span>${escapeHtml(p.label)}</span><div class="sp-bar"><i style="width:${Math.round(100 * p.pts / p.max)}%"></i></div><b>${p.pts}/${p.max}</b></div>`).join('')}</div>
    </div>` : '';

  // --- Atterrissage ---
  const exact = touchdown.measure === 'touchdown-velocity';
  const hero = `<div class="td2-hero">
      <div><b>${fpm != null ? fpm : '—'}</b><span>ft/min${exact ? ' <sup title="Valeur exacte mesurée par le simulateur à l\'impact">✓</sup>' : ''}</span><em>Taux de descente</em></div>
      <div><b>${touchdown.gForce != null ? touchdown.gForce.toFixed(2) : '—'}</b><span>G</span><em>Facteur de charge</em></div>
    </div>`;
  const diagram = zone ? `<div class="td2-rwy">${FBShared.runwayDiagramSvg(zone, { width: 360, height: 96, fluid: true })}</div>` : '';
  const landCard = card('Atterrissage', zone ? 'RWY ' + (zone.thresholdIdent || zone.runway) : 'Piste non identifiée', hero + diagram + kv([
    ['Distance du seuil', zone ? `${nf(zone.distanceFromThresholdFt)} ft <small>· ${zone.percentAlongRunway} %</small>` : '—'],
    ['Écart latéral', zone ? (zone.lateralOffsetFt ? `${zone.lateralOffsetFt} ft ${side(zone.side)}` : 'Dans l\'axe') : '—'],
    ['Assiette', fmtTdPitch(touchdown)],
    ['Angle de crabe', fmtTdCrab(touchdown), 'Écart entre l\'axe de l\'avion et sa trajectoire au contact']
  ]), 'td2-land');

  // --- Vent ---
  let windCard = '';
  if(touchdown.windKt != null){
    const xw = touchdown.crosswindKt, hw = touchdown.headwindKt;
    windCard = card('Vent au toucher', null, `<div class="td2-hero td2-hero-sm"><div><b>${String(touchdown.windDir ?? 0).padStart(3, '0')}°</b><span>/ ${touchdown.windKt} kt</span></div></div>` + kv([
      xw != null ? ['Traversier', Math.abs(xw) < 1 ? '0 kt' : `${Math.abs(xw)} kt <small>${xw >= 0 ? 'de droite' : 'de gauche'}</small>`] : null,
      hw != null ? [hw >= 0 ? 'Vent de face' : 'Vent arrière', `${Math.abs(hw)} kt`] : null
    ]));
  }

  container.innerHTML = `<div class="td2">
    ${scoreHtml}
    <div class="td2-grid">
      ${landCard}
      <div class="td2-side">${windCard}${depCard}${turnsCard}</div>
    </div>
  </div>`;
}

// v2.2 — Admin rangé en sous-onglets (Carte de briefing / Application / Mobile / Données).
function adminShow(sec){
  const btns = document.querySelectorAll('.admin-nav button');
  if(![...btns].some(b => b.dataset.admin === sec)) sec = 'card';
  btns.forEach(b => { const on = b.dataset.admin === sec; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
  document.querySelectorAll('.admin-sec').forEach(d => d.classList.toggle('hidden', d.dataset.admin !== sec));
  try { localStorage.setItem('fbAdminSec', sec); } catch(e) { /* stockage indisponible */ }
}
document.addEventListener('DOMContentLoaded', () => { let sec = null; try { sec = localStorage.getItem('fbAdminSec'); } catch(e) { /* rien */ } if(sec) adminShow(sec); });

function closeRouteModal(){
  el('routeModalOverlay').classList.add('hidden');
  if(window.FBv15) FBv15.disposeApproach3D();
}

/* =========================================================
   OUTILS (CALCULATEURS)
   ========================================================= */
function renderTds(){
  const solveFor = el('tdsSolveFor').value;
  const distEl = el('tdsDistance'), spdEl = el('tdsSpeed'), timeEl = el('tdsTime');
  distEl.readOnly = solveFor === 'distance';
  spdEl.readOnly = solveFor === 'speed';
  timeEl.readOnly = solveFor === 'time';
  [distEl, spdEl, timeEl].forEach(i => i.classList.toggle('tool-output', i.readOnly));

  const dist = parseFloat(distEl.value);
  const spd = parseFloat(spdEl.value);
  const timeMin = parseDurationToMin(timeEl.value.trim());
  const out = el('tdsResult');

  if(solveFor === 'time'){
    if(!(dist>0) || !(spd>0)){ out.innerHTML = 'Renseigne la distance et la vitesse sol.'; timeEl.value=''; return; }
    const min = (dist/spd)*60;
    timeEl.value = minToHhmm(min);
    out.innerHTML = `Durée estimée : <span class="hl">${minToHhmm(min)}</span> <span class="muted">(à ${spd} kt sur ${dist} NM)</span>`;
  } else if(solveFor === 'speed'){
    if(!(dist>0) || !(timeMin>0)){ out.innerHTML = 'Renseigne la distance et la durée.'; spdEl.value=''; return; }
    const speed = dist/(timeMin/60);
    spdEl.value = Math.round(speed*10)/10;
    out.innerHTML = `Vitesse sol nécessaire : <span class="hl">${Math.round(speed)} kt</span>`;
  } else {
    if(!(spd>0) || !(timeMin>0)){ out.innerHTML = 'Renseigne la vitesse et la durée.'; distEl.value=''; return; }
    const distance = spd*(timeMin/60);
    distEl.value = Math.round(distance*10)/10;
    out.innerHTML = `Distance parcourue : <span class="hl">${Math.round(distance*10)/10} NM</span>`;
  }
}

let fuelMode = 'endurance';
function setFuelMode(mode){
  fuelMode = mode;
  const btns = document.querySelectorAll('#fuelModeToggle button');
  btns.forEach(b => b.classList.remove('active-vfr','active-ifr'));
  if(mode === 'endurance') btns[0].classList.add('active-vfr'); else btns[1].classList.add('active-ifr');
  el('fuelOnboardField').classList.toggle('hidden', mode !== 'endurance');
  el('fuelDurationField').classList.toggle('hidden', mode !== 'required');
  renderFuel();
}
function renderFuel(){
  const flow = parseFloat(el('fuelFlow').value);
  const reserveMin = parseFloat(el('fuelReserve').value) || 0;
  const out = el('fuelResult');
  if(!(flow>0)){ out.innerHTML = 'Renseigne la consommation horaire.'; return; }

  if(fuelMode === 'endurance'){
    const onboard = parseFloat(el('fuelOnboard').value);
    if(!(onboard>0)){ out.innerHTML = 'Renseigne le carburant à bord.'; return; }
    const totalMin = (onboard/flow)*60;
    const usableMin = Math.max(0, totalMin - reserveMin);
    out.innerHTML = `Autonomie totale : <span class="hl">${minToHhmm(totalMin)}</span><br>
      Autonomie utilisable (réserve ${reserveMin} min déduite) : <span class="hl">${minToHhmm(usableMin)}</span>`;
  } else {
    const durationMin = parseDurationToMin(el('fuelDuration').value.trim());
    if(!(durationMin>0)){ out.innerHTML = 'Renseigne la durée de vol prévue.'; return; }
    const fuelFlight = flow * (durationMin/60);
    const fuelReserveQty = flow * (reserveMin/60);
    const fuelNeeded = fuelFlight + fuelReserveQty;
    out.innerHTML = `Carburant nécessaire (vol + réserve) : <span class="hl">${fuelNeeded.toFixed(1)}</span><br>
      <span class="muted">dont vol : ${fuelFlight.toFixed(1)} · réserve (${reserveMin} min) : ${fuelReserveQty.toFixed(1)}</span>`;
  }
}

function renderTod(){
  const cruise = parseFloat(el('todCruiseAlt').value);
  const target = parseFloat(el('todTargetAlt').value);
  const gs = parseFloat(el('todGs').value);
  const vs = parseFloat(el('todVs').value);
  const out = el('todResult');
  if(!(cruise>0) || isNaN(target) || cruise <= target){ out.innerHTML = "Renseigne une altitude de croisière supérieure à l'altitude cible."; return; }

  const altToLose = cruise - target;
  const dist3to1 = altToLose/1000*3;
  let html = `Distance avant descente (règle des 3) : <span class="hl">${dist3to1.toFixed(1)} NM</span> <span class="muted">avant l'altitude cible</span>`;
  if(gs>0 && dist3to1>0){
    const vsFor3to1 = altToLose/((dist3to1/gs)*60);
    html += `<br>Taux de descente pour tenir cette pente à ${gs} kt : <span class="hl">${Math.round(vsFor3to1)} ft/min</span>`;
  }
  if(vs>0){
    const timeMin = altToLose/vs;
    html += `<br>Avec un taux de ${vs} ft/min : durée de descente <span class="hl">${minToHhmm(timeMin)}</span>`;
    if(gs>0){
      const distFromVs = gs*(timeMin/60);
      html += `, soit <span class="hl">${distFromVs.toFixed(1)} NM</span> avant l'altitude cible.`;
    }
  }
  out.innerHTML = html;
}

function renderTas(){
  const ias = parseFloat(el('tasIas').value);
  const alt = parseFloat(el('tasAlt').value);
  const out = el('tasResult');
  if(!(ias>0)){ out.innerHTML = "Renseigne l'IAS."; return; }
  const tas = ias * (1 + 0.02 * ((alt||0)/1000));
  out.innerHTML = `TAS estimée : <span class="hl">${Math.round(tas)} kt</span> <span class="muted">(+${Math.round(tas-ias)} kt vs IAS)</span>`;
}

function attachToolsListeners(){
  ['tdsDistance','tdsSpeed','tdsTime'].forEach(id => el(id).addEventListener('input', renderTds));
  el('tdsSolveFor').addEventListener('change', renderTds);
  ['fuelFlow','fuelOnboard','fuelDuration','fuelReserve'].forEach(id => el(id).addEventListener('input', renderFuel));
  ['todCruiseAlt','todTargetAlt','todGs','todVs'].forEach(id => el(id).addEventListener('input', renderTod));
  ['tasIas','tasAlt'].forEach(id => el(id).addEventListener('input', renderTas));
  ['holdIc','holdHdg'].forEach(id => el(id).addEventListener('input', renderHold));
  el('patRwyHdg').addEventListener('input', renderPattern);
  el('convCategory').addEventListener('change', () => { populateConverterUnits(); el('convValueA').value = 1; runConverter('A'); });
  el('convValueA').addEventListener('input', () => runConverter('A'));
  el('convValueB').addEventListener('input', () => runConverter('B'));
  el('convUnitA').addEventListener('change', () => runConverter('A'));
  el('convUnitB').addEventListener('change', () => runConverter('A'));
  el('wxIcao').addEventListener('keydown', e => { if(e.key === 'Enter') fetchWx(); });
  setFuelMode('endurance');
  setHoldTurn('R');
  setPatTurn('L');
  populateConverterUnits();
  el('convValueA').value = 1;
  renderTds();
  renderTod();
  renderTas();
  runConverter('A');
}

/* ---------------- Entrée en hold (attente) ---------------- */
// Règle standard 70°/110°/180° (direct/teardrop/parallèle), cf. FAA AIM 5-3-8 / ENR 1.5.
function normAngle360(a){ return ((a % 360) + 360) % 360; }
function normAngle180(a){ let n = normAngle360(a); if(n > 180) n -= 360; return n; }

function setHoldTurn(dir){
  el('holdTurnToggle').dataset.dir = dir;
  document.querySelectorAll('#holdTurnToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && dir==='R') || (i===1 && dir==='L')) b.classList.add(dir==='R' ? 'active-ifr':'active-vfr');
  });
  renderHold();
}

function renderHold(){
  const out = el('holdResult');
  const icRaw = parseFloat(el('holdIc').value), hRaw = parseFloat(el('holdHdg').value);
  if(isNaN(icRaw) || isNaN(hRaw)){
    out.innerHTML = "Renseigne le cap d'insertion et le cap actuel de l'avion.";
    el('holdDiagram').innerHTML = '';
    return;
  }
  const ic = normAngle360(icRaw), h = normAngle360(hRaw);
  const right = el('holdTurnToggle').dataset.dir !== 'L';
  const oc = normAngle360(ic + 180);
  const delta = normAngle180(h - oc);

  let sector, entryHeading = null;
  if(right){
    if(delta <= 0 && delta >= -70){ sector = 'teardrop'; entryHeading = normAngle360(oc - 30); }
    else if(delta > 0){ sector = 'direct'; }
    else { sector = 'parallel'; entryHeading = normAngle360(ic - 30); }
  } else {
    if(delta >= 0 && delta <= 70){ sector = 'teardrop'; entryHeading = normAngle360(oc + 30); }
    else if(delta < 0){ sector = 'direct'; }
    else { sector = 'parallel'; entryHeading = normAngle360(ic + 30); }
  }

  const turnWord = right ? 'à droite' : 'à gauche';
  const r0 = Math.round(ic), r1 = Math.round(oc);
  const labels = {
    direct: `<span class="hl">Entrée directe</span> — survole le fix et vire ${turnWord} directement pour rejoindre l'éloignement (${r1}°).`,
    teardrop: `<span class="hl">Entrée en teardrop</span> — au fix, prends le cap <span class="hl">${Math.round(entryHeading)}°</span> (30° depuis l'éloignement, côté protégé) pendant 1 min, puis vire ${turnWord} pour intercepter le cap d'insertion (${r0}°).`,
    parallel: `<span class="hl">Entrée parallèle</span> — au fix, prends le cap <span class="hl">${Math.round(entryHeading)}°</span> (parallèle à l'insertion, côté non protégé) pendant 1 min, puis vire ${turnWord} (plus de 180°) pour intercepter le cap d'insertion (${r0}°).`
  };
  out.innerHTML = labels[sector] + `<br><span class="muted">Éloignement (cap réciproque) : ${r1}°</span>`;
  renderHoldDiagram(ic, oc, h, right, sector);
}

function polarPt(cx, cy, r, angleDeg){
  const rad = angleDeg * Math.PI / 180;
  return { x: cx + r * Math.sin(rad), y: cy - r * Math.cos(rad) };
}
function arcPath(cx, cy, r, startDeg, endDeg){
  let span = normAngle360(endDeg - startDeg);
  if(span === 0) span = 360;
  const large = span > 180 ? 1 : 0;
  const p1 = polarPt(cx, cy, r, startDeg), p2 = polarPt(cx, cy, r, endDeg);
  return `M ${p1.x.toFixed(1)},${p1.y.toFixed(1)} A ${r},${r} 0 ${large} 1 ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
}

function renderHoldDiagram(ic, oc, h, right, sector){
  const cx = 100, cy = 100, rRing = 78;
  let td, dr, pa;
  if(right){ td = [oc - 70, oc]; dr = [oc, ic]; pa = [ic, oc - 70]; }
  else { td = [oc, oc + 70]; dr = [ic, oc]; pa = [oc + 70, ic]; }

  const seg = (range, color, key) => {
    const active = sector === key;
    return `<path d="${arcPath(cx, cy, rRing, normAngle360(range[0]), normAngle360(range[1]))}" stroke="${color}" stroke-width="${active ? 18 : 11}" fill="none" opacity="${active ? 1 : 0.32}"/>`;
  };

  const icPt = polarPt(cx, cy, 64, ic), ocPt = polarPt(cx, cy, 64, oc), hPt = polarPt(cx, cy, 58, h);
  const svg = `<svg viewBox="0 0 200 200" class="hold-diagram">
    <circle cx="${cx}" cy="${cy}" r="${rRing}" fill="none" stroke="var(--hairline)" stroke-width="1"/>
    ${seg(td, '#a06cf5', 'teardrop')}
    ${seg(dr, '#39e88f', 'direct')}
    ${seg(pa, '#54d6e8', 'parallel')}
    <line x1="${cx}" y1="${cy}" x2="${icPt.x.toFixed(1)}" y2="${icPt.y.toFixed(1)}" stroke="var(--text-primary)" stroke-width="1.5"/>
    <line x1="${cx}" y1="${cy}" x2="${ocPt.x.toFixed(1)}" y2="${ocPt.y.toFixed(1)}" stroke="var(--text-secondary)" stroke-width="1.5" stroke-dasharray="4 3"/>
    <text x="${icPt.x.toFixed(1)}" y="${(icPt.y + (icPt.y < cy ? -6 : 14)).toFixed(1)}" class="axis-label" text-anchor="middle">IN</text>
    <text x="${ocPt.x.toFixed(1)}" y="${(ocPt.y + (ocPt.y < cy ? -6 : 14)).toFixed(1)}" class="axis-label" text-anchor="middle">OUT</text>
    <line x1="${cx}" y1="${cy}" x2="${hPt.x.toFixed(1)}" y2="${hPt.y.toFixed(1)}" stroke="var(--mode-color)" stroke-width="2.5"/>
    <circle cx="${hPt.x.toFixed(1)}" cy="${hPt.y.toFixed(1)}" r="4" fill="var(--mode-color)"/>
    <text x="100" y="13" class="axis-label" text-anchor="middle">N</text>
  </svg>`;
  el('holdDiagram').innerHTML = svg;
}

/* ---------------- Tour de piste ---------------- */
function setPatTurn(dir){
  el('patTurnToggle').dataset.dir = dir;
  document.querySelectorAll('#patTurnToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && dir==='L') || (i===1 && dir==='R')) b.classList.add(dir==='L' ? 'active-vfr':'active-ifr');
  });
  renderPattern();
}
function renderPattern(){
  const rh = parseFloat(el('patRwyHdg').value);
  const dir = el('patTurnToggle').dataset.dir || 'L';
  const s = dir === 'R' ? 1 : -1;
  if(isNaN(rh)){
    ['patCrosswind','patDownwind','patBase','patFinal'].forEach(id => el(id).textContent = '—');
    return;
  }
  el('patCrosswind').textContent = Math.round(normAngle360(rh + 90 * s)) + '°';
  el('patDownwind').textContent = Math.round(normAngle360(rh + 180)) + '°';
  el('patBase').textContent = Math.round(normAngle360(rh - 90 * s)) + '°';
  el('patFinal').textContent = Math.round(normAngle360(rh)) + '°';
}

/* ---------------- Convertisseur d'unités ---------------- */
// Chaque unité stocke son facteur vers l'unité de base de sa catégorie (valeur=1).
const converterUnits = {
  poids:    { units: { kg:1, lbs:0.45359237, t:1000 } },
  distance: { units: { m:1, km:1000, NM:1852, mi:1609.344, ft:0.3048 } },
  vitesse:  { units: { 'm/s':1, 'km/h':1/3.6, kt:0.514444, mph:0.44704 } },
  pression: { units: { hPa:1, inHg:33.8639, mmHg:1.333224, psi:68.94757 } }
};
function populateConverterUnits(){
  const units = Object.keys(converterUnits[el('convCategory').value].units);
  el('convUnitA').innerHTML = units.map(u => `<option value="${u}">${u}</option>`).join('');
  el('convUnitB').innerHTML = units.map(u => `<option value="${u}">${u}</option>`).join('');
  el('convUnitB').selectedIndex = units.length > 1 ? 1 : 0;
}
function convertValue(cat, value, fromUnit, toUnit){
  const units = converterUnits[cat].units;
  if(!(fromUnit in units) || !(toUnit in units) || isNaN(value)) return null;
  return (value * units[fromUnit]) / units[toUnit];
}
function runConverter(source){
  const cat = el('convCategory').value;
  const unitA = el('convUnitA').value, unitB = el('convUnitB').value;
  if(source === 'B'){
    const valB = parseFloat(el('convValueB').value);
    const result = convertValue(cat, valB, unitB, unitA);
    el('convValueA').value = (result == null || isNaN(result)) ? '' : Math.round(result * 100000) / 100000;
  } else {
    const valA = parseFloat(el('convValueA').value);
    const result = convertValue(cat, valA, unitA, unitB);
    el('convValueB').value = (result == null || isNaN(result)) ? '' : Math.round(result * 100000) / 100000;
  }
}

/* ---------------- METAR / TAF (aviationweather.gov, NOAA — public, sans clé) ---------------- */
const fltCatClass = { VFR:'ok', MVFR:'pending', IFR:'rejected', LIFR:'rejected' };
function fmtWxTime(epochSec){
  if(!epochSec) return null;
  return new Date(epochSec * 1000).toUTCString().replace(' GMT', '') + ' UTC';
}
async function fetchWx(){
  const icao = el('wxIcao').value.trim().toUpperCase();
  const statusEl = el('wxStatus');
  statusEl.className = 'status-msg';
  if(!/^[A-Z0-9]{4}$/.test(icao)){
    statusEl.textContent = 'Indique un code OACI à 4 caractères (ex : LFPG).';
    statusEl.classList.add('err');
    return;
  }
  statusEl.textContent = 'Récupération en cours…';
  el('wxResult').innerHTML = '';
  try{
    const [metarRes, tafRes] = await Promise.all([
      fetch(`https://aviationweather.gov/api/data/metar?ids=${icao}&format=json`),
      fetch(`https://aviationweather.gov/api/data/taf?ids=${icao}&format=json`)
    ]);
    const metars = metarRes.ok ? await metarRes.json() : [];
    const tafs = tafRes.ok ? await tafRes.json() : [];
    renderWx(icao, metars[0] || null, tafs[0] || null);
    if(!metars.length && !tafs.length){
      statusEl.textContent = "Aucune donnée pour ce code — vérifie qu'il s'agit bien d'un aéroport avec station météo publiée.";
      statusEl.classList.add('err');
    } else {
      statusEl.textContent = window.FB_ONLINE ? 'Données à jour (VATSIM / MET Norway).' : 'Données à jour (aviationweather.gov / NOAA).';
      statusEl.classList.add('ok');
    }
  }catch(err){
    statusEl.textContent = 'Échec de la récupération (connexion indisponible ou service injoignable).';
    statusEl.classList.add('err');
    el('wxResult').innerHTML = '';
  }
}
function renderWx(icao, metar, taf){
  let html = '';
  if(metar){
    const cat = metar.fltCat || '';
    const clouds = (metar.clouds || [])
      .map(c => c && c.base ? `${c.cover}${String(c.base).padStart(3,'0')}` : (c ? c.cover : null))
      .filter(Boolean).join(' ');
    const obsTime = fmtWxTime(metar.obsTime);
    html += `<div class="wx-block">
      <div class="wx-block-head">
        <span class="wx-icao">METAR ${escapeHtml(icao)}</span>
        ${cat ? `<span class="pill ${fltCatClass[cat] || 'pending'}">${escapeHtml(cat)}</span>` : ''}
        ${metar.name ? `<span class="muted">${escapeHtml(metar.name)}</span>` : ''}
      </div>
      <div class="wx-raw">${escapeHtml(metar.rawOb || '—')}</div>
      <div class="telemetry-grid" style="margin-top:8px;">
        <div class="tstat"><div class="cap">Vent</div><div class="val">${metar.wdir != null ? metar.wdir + '°' : '—'} / ${metar.wspd != null ? metar.wspd + ' kt' : '—'}</div></div>
        <div class="tstat"><div class="cap">Visibilité</div><div class="val">${metar.visib != null ? metar.visib + ' SM' : '—'}</div></div>
        <div class="tstat"><div class="cap">Temp. / Point de rosée</div><div class="val">${metar.temp != null ? metar.temp + '°C' : '—'} / ${metar.dewp != null ? metar.dewp + '°C' : '—'}</div></div>
        <div class="tstat"><div class="cap">QNH</div><div class="val">${metar.altim != null ? metar.altim + ' hPa' : '—'}</div></div>
        <div class="tstat"><div class="cap">Nuages</div><div class="val" style="font-size:13px;">${clouds || 'CLR / SKC'}</div></div>
        <div class="tstat"><div class="cap">Observé</div><div class="val" style="font-size:11px;">${obsTime || '—'}</div></div>
      </div>
    </div>`;
  } else {
    html += `<div class="wx-block"><div class="hint">Pas de METAR disponible pour ${escapeHtml(icao)}.</div></div>`;
  }
  if(taf){
    const raw = taf.rawTAF || taf.rawTaf || taf.raw_text || null;
    const from = fmtWxTime(taf.validTimeFrom), to = fmtWxTime(taf.validTimeTo);
    html += `<div class="wx-block" style="margin-top:14px;">
      <div class="wx-block-head"><span class="wx-icao">TAF ${escapeHtml(icao)}</span></div>
      <div class="wx-raw">${escapeHtml(raw || '—')}</div>
      ${from && to ? `<div class="hint" style="margin-top:6px;">Valide du ${from} au ${to}</div>` : ''}
    </div>`;
  } else {
    html += `<div class="wx-block" style="margin-top:14px;"><div class="hint">Pas de TAF disponible pour ${escapeHtml(icao)} (tous les aéroports n'en publient pas).</div></div>`;
  }
  el('wxResult').innerHTML = html;
}

/* =========================================================
   THEME / ADMIN
   ========================================================= */
const presetThemes = {
  cockpit: {
    label:'Cockpit Nuit', sub:'Thème par défaut, esthétique avionique',
    swatches:['#0a0d11','#12171c','#ffb020','#54d6e8'],
    theme: {...defaultTheme}
  },
  blueglass: {
    label:'Blue Glass — DA Stream', sub:'Calé sur ton overlay "Le stream va commencer"',
    swatches:['#080f1a','#111d30','#f5a623','#3b7fe8'],
    theme: {
      bg:'#080f1a', panel:'#111d30', text:'#ffffff', textSec:'#70747a',
      vfr:'#f5a623', ifr:'#3b7fe8',
      fontDisplay:"'Evogria','Space Grotesk',sans-serif", fontMono:"'JetBrains Mono',monospace", fontBody:"'Roboto',sans-serif",
      radius:18, glow:true,
      cardWidth:820, cardHeight:0, fontScale:100,
      showAircraft:true, showAltitude:true, showDuration:true,
      showWeather:true, showApproach:true, showNotes:true
    }
  }
};

function renderThemePresets(){
  el('themePresets').innerHTML = Object.entries(presetThemes).map(([key, p]) => `
    <div class="theme-preset-card" onclick="applyPreset('${key}')">
      <div class="swatch-row">${p.swatches.map(s => `<span class="swatch-dot" style="background:${s}"></span>`).join('')}</div>
      <div class="label">${p.label}</div>
      <div class="sub">${p.sub}</div>
    </div>`).join('');
}

async function applyPreset(key){
  const preset = presetThemes[key];
  if(!preset) return;
  db.theme = {...preset.theme};
  loadThemeIntoAdmin(db.theme);
  applyTheme(db.theme);
  await saveDbNow();
}

function applyTheme(t){
  const r = document.documentElement.style;
  r.setProperty('--cockpit-night', t.bg);
  r.setProperty('--panel-bezel', t.panel);
  r.setProperty('--panel-bezel-2', t.panel);
  r.setProperty('--text-primary', t.text);
  r.setProperty('--text-secondary', t.textSec);
  r.setProperty('--accent-vfr', t.vfr);
  r.setProperty('--accent-ifr', t.ifr);
  r.setProperty('--font-display', t.fontDisplay);
  r.setProperty('--font-mono', t.fontMono);
  r.setProperty('--font-body', t.fontBody);
  r.setProperty('--radius', t.radius + 'px');
  r.setProperty('--font-scale', (t.fontScale || 100) / 100);

  const card = el('card');
  card.style.width = (t.cardWidth || 820) + 'px';
  if(t.cardHeight && t.cardHeight > 0){
    card.style.height = t.cardHeight + 'px';
    card.style.overflow = 'hidden';
  } else {
    card.style.height = 'auto';
    card.style.overflow = 'visible';
  }

  card.classList.toggle('no-glow', !t.glow);
  card.classList.toggle('no-border', !t.cardBorder);
  card.classList.toggle('no-shadow', !t.cardShadow);
  card.classList.toggle('transparent-bg', !!t.cardTransparentBg);
  el('cardHeader').classList.toggle('align-center', t.headerAlign === 'center');
  el('tilesGrid').classList.toggle('cols-2', t.tileColumns === 2);
  const brand = el('brandTag');
  if(t.brandText && t.brandText.trim()){
    brand.textContent = t.brandText.trim();
    brand.classList.remove('hidden');
  } else {
    brand.classList.add('hidden');
  }

  el('tileAircraft').style.display = t.showAircraft ? '' : 'none';
  el('tileAltitude').style.display = t.showAltitude ? '' : 'none';
  el('tileDuration').style.display = t.showDuration ? '' : 'none';
  el('tileWeather').style.display = t.showWeather ? '' : 'none';
  el('tileApproach').style.display = t.showApproach ? '' : 'none';
  el('notesBar').style.display = t.showNotes ? '' : 'none';

  setFlightRules(state.rules);
}

function bindAdminControls(){
  const map = {
    thBg:'bg', thPanel:'panel', thText:'text', thTextSec:'textSec',
    thVfr:'vfr', thIfr:'ifr', thFontDisplay:'fontDisplay', thFontMono:'fontMono', thFontBody:'fontBody'
  };
  Object.entries(map).forEach(([elemId, key]) => {
    el(elemId).addEventListener('input', () => {
      db.theme[key] = el(elemId).value;
      applyTheme(db.theme);
      queueSaveDb();
    });
  });
  el('thWidth').addEventListener('input', () => {
    db.theme.cardWidth = parseInt(el('thWidth').value, 10) || defaultTheme.cardWidth;
    applyTheme(db.theme);
    queueSaveDb();
  });
  el('thHeight').addEventListener('input', () => {
    db.theme.cardHeight = parseInt(el('thHeight').value, 10) || 0;
    applyTheme(db.theme);
    queueSaveDb();
  });
  el('thFontScale').addEventListener('input', () => {
    db.theme.fontScale = parseInt(el('thFontScale').value, 10);
    el('thFontScaleVal').textContent = db.theme.fontScale + '%';
    updateRangeFill(el('thFontScale'));
    applyTheme(db.theme);
    queueSaveDb();
  });
  el('thRadius').addEventListener('input', () => {
    db.theme.radius = parseInt(el('thRadius').value, 10);
    el('thRadiusVal').textContent = db.theme.radius + 'px';
    updateRangeFill(el('thRadius'));
    applyTheme(db.theme);
    queueSaveDb();
  });
  const switches = { thGlow:'glow', thCardBorder:'cardBorder', thCardShadow:'cardShadow', thCardTransparentBg:'cardTransparentBg', thShowAircraft:'showAircraft', thShowAltitude:'showAltitude', thShowDuration:'showDuration', thShowApproach:'showApproach', thShowWeather:'showWeather', thShowNotes:'showNotes' };
  Object.entries(switches).forEach(([elemId, key]) => {
    el(elemId).addEventListener('change', () => {
      db.theme[key] = el(elemId).checked;
      applyTheme(db.theme);
      queueSaveDb();
    });
  });
  el('thBrandText').addEventListener('input', () => {
    db.theme.brandText = el('thBrandText').value;
    applyTheme(db.theme);
    queueSaveDb();
  });
}

function setHeaderAlign(align){
  db.theme.headerAlign = align;
  el('thHeaderAlignToggle').dataset.align = align;
  document.querySelectorAll('#thHeaderAlignToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && align==='left') || (i===1 && align==='center')) b.classList.add('active-vfr');
  });
  applyTheme(db.theme);
  queueSaveDb();
}

function setTileColumns(cols){
  db.theme.tileColumns = cols;
  el('thTileColumnsToggle').dataset.cols = cols;
  document.querySelectorAll('#thTileColumnsToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && cols===2) || (i===1 && cols===3)) b.classList.add('active-vfr');
  });
  applyTheme(db.theme);
  queueSaveDb();
}

function loadThemeIntoAdmin(t){
  el('thBg').value = t.bg; el('thPanel').value = t.panel; el('thText').value = t.text; el('thTextSec').value = t.textSec;
  el('thVfr').value = t.vfr; el('thIfr').value = t.ifr;
  el('thFontDisplay').value = t.fontDisplay; el('thFontMono').value = t.fontMono; el('thFontBody').value = t.fontBody;
  el('thWidth').value = t.cardWidth || 820;
  el('thHeight').value = t.cardHeight || 0;
  el('thFontScale').value = t.fontScale || 100; el('thFontScaleVal').textContent = (t.fontScale || 100) + '%';
  el('thRadius').value = t.radius; el('thRadiusVal').textContent = t.radius + 'px';
  updateRangeFill(el('thFontScale'));
  updateRangeFill(el('thRadius'));
  el('thGlow').checked = t.glow;
  el('thCardBorder').checked = t.cardBorder !== false;
  el('thCardShadow').checked = t.cardShadow !== false;
  el('thCardTransparentBg').checked = !!t.cardTransparentBg;
  el('thBrandText').value = t.brandText || '';
  el('thHeaderAlignToggle').dataset.align = t.headerAlign || 'left';
  document.querySelectorAll('#thHeaderAlignToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && (t.headerAlign||'left')==='left') || (i===1 && t.headerAlign==='center')) b.classList.add('active-vfr');
  });
  el('thTileColumnsToggle').dataset.cols = t.tileColumns || 3;
  document.querySelectorAll('#thTileColumnsToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && t.tileColumns===2) || (i===1 && (t.tileColumns||3)===3)) b.classList.add('active-vfr');
  });
  el('thShowAircraft').checked = t.showAircraft; el('thShowAltitude').checked = t.showAltitude; el('thShowDuration').checked = t.showDuration;
  el('thShowWeather').checked = t.showWeather; el('thShowApproach').checked = t.showApproach; el('thShowNotes').checked = t.showNotes;
}

async function resetTheme(){
  if(!confirm('Réinitialiser toutes les couleurs, polices et options de disposition ?')) return;
  db.theme = {...defaultTheme};
  loadThemeIntoAdmin(db.theme);
  applyTheme(db.theme);
  await saveDbNow();
}

/* =========================================================
   PROFIL UTILISATEUR & ONBOARDING PREMIER LANCEMENT
   ========================================================= */
function readUserProfileForm(prefix){
  return {
    firstName: el(prefix + 'FirstName').value.trim(),
    network: el(prefix + 'Network').value,
    vatsimId: el(prefix + 'VatsimId').value.trim(),
    ivaoId: el(prefix + 'IvaoId').value.trim(),
    twitchHandle: el(prefix + 'TwitchHandle').value.trim(),
    homeBase: el(prefix + 'HomeBase').value.trim().toUpperCase(),
    twitchFeatures: el(prefix + 'TwitchFeatures').checked
  };
}
function fillUserProfileForm(prefix, p){
  el(prefix + 'FirstName').value = p.firstName || '';
  el(prefix + 'Network').value = p.network || '';
  el(prefix + 'VatsimId').value = p.vatsimId || '';
  el(prefix + 'IvaoId').value = p.ivaoId || '';
  el(prefix + 'TwitchHandle').value = p.twitchHandle || '';
  el(prefix + 'HomeBase').value = p.homeBase || '';
  el(prefix + 'TwitchFeatures').checked = p.twitchFeatures !== false;
}

/* v1.7 — fonctions streaming (Outil Live, Twitch, À bord) : masquées et coupées pour qui ne fait pas de live. */
function streamFeaturesOn(){ return !window.FB_ONLINE && (!db.userProfile || db.userProfile.twitchFeatures !== false); }
function applyStreamFeatures(on){
  if(on == null) on = streamFeaturesOn();
  document.body.classList.toggle('no-stream', !on);
  const active = document.querySelector('.tabs button.active');
  if(!on && active && active.closest('.stream-only')) switchView('briefing');
  if(window.FBv15 && FBv15.pushTwitch) FBv15.pushTwitch(); // bot et « À bord » suivent
}
['pf', 'ob'].forEach(pre => el(pre + 'TwitchFeatures').addEventListener('change', e => { if(pre === 'ob') document.body.classList.toggle('no-stream', !e.target.checked); }));

// Affichée automatiquement au tout premier lancement (voir init()) : demande un
// minimum d'infos pour personnaliser l'appli, tout est facultatif et modifiable
// ensuite depuis l'onglet Profil.
function maybeShowOnboarding(){
  if(db.userProfile && db.userProfile.onboarded) return;
  el('obTwitchFeatures').checked = false; // nouvel utilisateur : fonctions de live à activer s'il streame
  document.body.classList.add('no-stream');
  el('onboardingModalOverlay').classList.remove('hidden');
}
async function completeOnboarding(startTourAfter){
  db.userProfile = {...db.userProfile, ...readUserProfileForm('ob'), onboarded:true};
  if(window.FBv15 && FBv15.refreshNavProfile) FBv15.refreshNavProfile();
  await saveDbNow();
  el('onboardingModalOverlay').classList.add('hidden');
  fillUserProfileForm('pf', db.userProfile);
  applyStreamFeatures();
  if(startTourAfter) startTour();
}

async function saveUserProfile(){
  db.userProfile = {...db.userProfile, ...readUserProfileForm('pf'), onboarded:true};
  if(window.FBv15 && FBv15.refreshNavProfile) FBv15.refreshNavProfile();
  await saveDbNow();
  applyStreamFeatures();
  const statusEl = el('pfStatus');
  statusEl.textContent = 'Profil enregistré ✓';
  statusEl.className = 'status-msg ok';
}

/* ---------------- Seuils de toucher par catégorie d'avion (modale) ----------------
   Accessible depuis le Hangar (« ⚙ Seuils de toucher », là où vivent les catégories)
   et depuis Profil → Réglages. Rien n'est affiché en permanence. */
// Catégorie de chaque vol = celle de l'avion du hangar associé. Cache reconstruit dès
// qu'un vol inconnu est demandé ou que le hangar a changé.
let _flightCatMap = new WeakMap(), _flightCatSig = '';
function hangarSignature(){ return db.hangar.map(a => [a.id, a.category, a.name, a.icaoType, a.matchKeys].join('~')).join('|'); }
function rebuildFlightCategories(){
  _flightCatMap = new WeakMap();
  _flightCatSig = hangarSignature();
  const assign = FBShared.assignFlightsToHangar(db.hangar, db.logbook);
  db.hangar.forEach(a => assign[a.id].flights.forEach(f => _flightCatMap.set(f, a.category || null)));
  assign._unassigned.forEach(f => _flightCatMap.set(f, null));
}
// v1.5 : catégorie (échelle de toucher) de l'avion du vol EN COURS / tout juste tracké,
// d'après l'appareil du Briefing ou le nom de l'avion détecté dans le simulateur.
function currentFlightCategory(data){
  const briefAc = el('aircraft') ? el('aircraft').value.trim() : '';
  const hg = FBShared.suggestHangarAircraft(db.hangar, briefAc, data && (data.simAircraft || data.aircraft));
  return hg ? (hg.category || null) : null;
}
FBShared.setFlightCategoryResolver(f => {
  if(!f) return null;
  if(_flightCatSig !== hangarSignature() || !_flightCatMap.has(f)) rebuildFlightCategories();
  return _flightCatMap.get(f) || null;
});

const LT_ROWS = [
  { key:'light',  label:'Light',  desc:'Monomoteurs & légers' },
  { key:'medium', label:'Medium', desc:'Régionaux & moyen-courriers' },
  { key:'heavy',  label:'Heavy',  desc:'Gros porteurs' },
  { key:'jumbo',  label:'Jumbo',  desc:'Très gros porteurs' },
  { key:'none',   label:'Sans catégorie', desc:'Avions non classés / hors hangar' }
];
function openLandingThresholds(){
  renderLandingThresholdsModal(FBShared.getLandingThresholds());
  el('landingThresholdsOverlay').classList.remove('hidden');
}
function closeLandingThresholds(){ el('landingThresholdsOverlay').classList.add('hidden'); }
function renderLandingThresholdsModal(t){
  const F = FBShared;
  const counts = {}; // touchers mesurés par catégorie (aide au réglage)
  db.logbook.forEach(f => { if(F.flightLandingRate(f) != null){ const c = F.flightCategory(f) || 'none'; counts[c] = (counts[c] || 0) + 1; } });
  const inp = (cat, k, v) => `<input type="number" min="1" step="10" data-cat="${cat}" data-k="${k}" value="${v}">`;
  el('ltRows').innerHTML = LT_ROWS.map(r => {
    const x = t[r.key], cat = hangarCategory(r.key);
    const top = x.firm * 1.35, pct = v => Math.round(v / top * 100);
    return `<tr>
      <td><div class="lt-cat" style="--cat:${cat ? cat.color : 'var(--text-secondary)'}">${r.label}</div><div class="hint">${r.desc}${counts[r.key] ? ` · ${counts[r.key]} toucher${counts[r.key] > 1 ? 's' : ''}` : ''}</div></td>
      <td>&lt; ${inp(r.key, 'butter', x.butter)}</td>
      <td>≤ ${inp(r.key, 'smooth', x.smooth)}</td>
      <td>≤ ${inp(r.key, 'firm', x.firm)}</td>
      <td class="lt-hard">&gt; ${x.firm}</td>
      <td class="lt-scale"><div class="lt-bar">
        <span style="width:${pct(x.butter)}%; background:#39e88f"></span>
        <span style="width:${pct(x.smooth - x.butter)}%; background:#54d6e8"></span>
        <span style="width:${pct(x.firm - x.smooth)}%; background:#ffb020"></span>
        <span style="flex:1; background:#ff5c5c"></span>
      </div></td>
    </tr>`;
  }).join('');
  el('ltStatus').textContent = '';
}
function readLandingThresholdsModal(){
  const out = {};
  LT_ROWS.forEach(r => { out[r.key] = {}; });
  el('ltRows').querySelectorAll('input[data-cat]').forEach(i => { out[i.dataset.cat][i.dataset.k] = i.value; });
  LT_ROWS.forEach(r => { out[r.key] = FBShared.normLandingThresholds(out[r.key], r.key); });
  return out;
}
async function saveLandingThresholds(){
  const t = FBShared.setLandingThresholds(readLandingThresholdsModal());
  db.userProfile.landingThresholds = t;
  await saveDbNow();
  closeLandingThresholds();
  rerenderAfterThresholdChange();
}
function resetLandingThresholdsModal(){
  renderLandingThresholdsModal(JSON.parse(JSON.stringify(FBShared.DEFAULT_LANDING_THRESHOLDS)));
  el('ltStatus').textContent = 'Valeurs par défaut rétablies — clique sur Enregistrer pour les appliquer.';
  el('ltStatus').className = 'status-msg';
}
function rerenderAfterThresholdChange(){
  if(el('view-hangar').classList.contains('active')) renderHangar();
  if(el('view-profil').classList.contains('active')) renderProfileStats();
  if(!el('tourModalOverlay').classList.contains('hidden')) refreshTourModalIfOpen();
}

/* ---------------- Statistiques (calculées à partir du logbook) ---------------- */
function renderTopListFromCounts(targetId, counts, limit, accent){
  const entries = Object.entries(counts).filter(([k]) => k && k !== 'undefined').sort((a,b) => b[1]-a[1]).slice(0, limit);
  if(!entries.length){ el(targetId).innerHTML = '<div class="empty">Pas encore de données.</div>'; return; }
  const max = entries[0][1];
  const total = entries.reduce((s,[,c]) => s + c, 0);
  el(targetId).innerHTML = entries.map(([name,count], i) => `
    <div class="row${i === 0 ? ' top-rank' : ''}" style="--row-accent:${accent || 'var(--phosphor)'};">
      <span class="rank">${i+1}</span>
      <span class="name">${escapeHtml(name)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.round((count/max)*100)}%"></div></div>
      <span class="count">${count}<span class="pct">${Math.round((count/total)*100)}%</span></span>
    </div>`).join('');
}
function renderTopList(targetId, items, keyFn, limit, accent){
  const counts = {};
  items.forEach(it => {
    const k = keyFn(it);
    if(!k) return;
    counts[k] = (counts[k] || 0) + 1;
  });
  renderTopListFromCounts(targetId, counts, limit, accent);
}

const _profileCoordsRequested = new Set();
function renderProfileStats(){
  const flights = db.logbook;
  el('pfStatFlights').textContent = flights.length;

  const totalMin = flights.reduce((s,f) => s + (f.durationMin || 0), 0);
  el('pfStatHours').textContent = (totalMin / 60).toFixed(1) + 'h';

  // Distance totale : cumule la distance réellement mesurée des vols trackés (les
  // vols saisis manuellement n'ont pas de trajet GPS, donc pas de distance connue).
  // (+ distance saisie/estimée pour les vols ajoutés à la main, sinon orthodromie).
  const totalDistance = flights.reduce((s,f) => { const d = FBShared.flightDistance(f, cachedAirportLookup); return s + (d.nm || 0); }, 0);
  const missing = Array.from(new Set(flights.flatMap(f => [f.dep, f.arr]).filter(Boolean).map(x => x.toUpperCase()))).filter(k => _airportCoordCache[k] === undefined && !_profileCoordsRequested.has(k));
  if(missing.length && !renderProfileStats._pending){
    renderProfileStats._pending = true;
    missing.forEach(k => _profileCoordsRequested.add(k)); // une seule tentative par OACI (pas de boucle si l'IPC échoue)
    resolveAirportCoords(missing).then(() => { renderProfileStats._pending = false; if(el('view-profil').classList.contains('active')) renderProfileStats(); });
  }
  el('pfStatDistance').textContent = totalDistance ? Math.round(totalDistance).toLocaleString(FBI18N.locale()) + ' NM' : '0 NM';

  let longest = null;
  flights.forEach(f => { if(!longest || (f.durationMin || 0) > (longest.durationMin || 0)) longest = f; });
  el('pfStatLongest').textContent = longest ? `${longest.callsign || (longest.dep + '→' + longest.arr)} · ${minToHhmm(longest.durationMin || 0)}` : '—';

  el('pfStatAvgDuration').textContent = flights.length ? minToHhmm(Math.round(totalMin / flights.length)) : '—';

  const uniqueAirports = new Set();
  flights.forEach(f => { if(f.dep) uniqueAirports.add(f.dep); if(f.arr) uniqueAirports.add(f.arr); });
  el('pfStatAirportCount').textContent = uniqueAirports.size;

  const vfrCount = flights.filter(f => f.rules === 'VFR').length;
  const ifrCount = flights.filter(f => f.rules === 'IFR').length;
  const totalRules = vfrCount + ifrCount;
  const vfrPct = totalRules ? Math.round((vfrCount / totalRules) * 100) : 0;
  el('pfRulesFill').style.width = vfrPct + '%';
  el('pfRulesLabel').textContent = totalRules
    ? `${vfrPct}% VFR (${vfrCount}) · ${100 - vfrPct}% IFR (${ifrCount})`
    : 'Aucun vol enregistré pour l’instant.';

  renderTopList('pfTopAircraft', flights, f => f.aircraft, 5, 'var(--accent-ifr)');
  const airportCounts = {};
  flights.forEach(f => {
    if(f.dep) airportCounts[f.dep] = (airportCounts[f.dep] || 0) + 1;
    if(f.arr) airportCounts[f.arr] = (airportCounts[f.arr] || 0) + 1;
  });
  renderTopListFromCounts('pfTopAirports', airportCounts, 5, 'var(--accent-vfr)');
  renderTopList('pfTopNetworks', flights, f => f.network, 6, 'var(--phosphor)');

  const careerData = db.careers.map(c => ({
    name: c.name,
    hours: db.logbook.filter(f => f.careerId === c.id).reduce((s,f) => s + (f.durationMin || 0), 0) / 60
  })).sort((a,b) => b.hours - a.hours);
  if(!careerData.length){
    el('pfCareersSummary').innerHTML = '<div class="empty">Aucune carrière définie.</div>';
  } else {
    const maxH = Math.max(1, ...careerData.map(c => c.hours));
    const totalH = careerData.reduce((s,c) => s + c.hours, 0) || 1;
    el('pfCareersSummary').innerHTML = careerData.map((c, i) => `
      <div class="row${i === 0 ? ' top-rank' : ''}" style="--row-accent:var(--accent-ifr);">
        <span class="rank">${i+1}</span>
        <span class="name">${escapeHtml(c.name)}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.round((c.hours/maxH)*100)}%"></div></div>
        <span class="count">${c.hours.toFixed(1)}h<span class="pct">${Math.round((c.hours/totalH)*100)}%</span></span>
      </div>`).join('');
  }
}

/* =========================================================
   PROFIL — globe 3D des vols déjà effectués (logbook)
   ---------------------------------------------------------
   v1.3 — lisibilité au zoom dans les zones denses :
   • points aéroports en sprites à taille CONSTANTE à l'écran (ils ne gonflent plus
     quand on zoome, ce qui les faisait se chevaucher en Europe), avec liseré sombre
     pour séparer deux aéroports voisins ;
   • arcs beaucoup plus bas pour les vols courts (avant : 15 unités de "bosse" minimum,
     d'où le nœud de lignes au-dessus de l'Europe) ;
   • trajets identiques dédoublonnés (un seul arc, plus opaque selon le nombre de vols) ;
   • étiquettes OACI qui apparaissent en zoomant, sans jamais se chevaucher ;
   • survol d'un aéroport = ses trajets en surbrillance, le reste s'estompe ;
   • double-clic sur un aéroport = zoom centré dessus, bouton "Vue d'ensemble" ;
   • rotation/zoom ralentis automatiquement quand on est proche du sol.
   ========================================================= */
let flightsGlobeScene = null, flightsGlobeCamera = null, flightsGlobeRenderer = null, flightsGlobeControls = null;
let flightsGlobeGroup = null, flightsGlobeContentGroup = null, flightsGlobeRaycaster = null;
let flightsGlobeSphere = null; // sphère pleine : sert d'écran pour ignorer ce qui est caché derrière
let _flightsGlobeMeshes = []; // arcs + points aéroports, pour le hover/click
let _flightsGlobeArcs = [], _flightsGlobeDots = [], _flightsGlobeLabels = [];
let _flightsGlobeFilters = { rules: 'all', search: '', network: 'all' };
let _airportCoordCache = {}; // ICAO -> {icao,name,lat,lon,elevFt} | null, mémorisé entre 2 rendus
let _flightsGlobeHighlight = null; // clé de ce qui est actuellement mis en évidence
let _flightsGlobeFly = null; // animation de caméra en cours (double-clic / vue d'ensemble)
let _flightsGlobeViewKey = ''; // pour ne recalculer les étiquettes que si la vue a bougé
const GLOBE_RADIUS = 100;
const GLOBE_DEFAULT_DISTANCE = 260;
const GLOBE_FOV = 45;

// Conversion latitude/longitude -> position 3D sur la sphère (convention Three.js standard),
// réutilisée pour les points aéroports et les arcs de trajet.
function latLonToVector3(lat, lon, radius){
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -(radius * Math.sin(phi) * Math.cos(theta)),
    (radius * Math.cos(phi)),
    (radius * Math.sin(phi) * Math.sin(theta))
  );
}
function globePointerToNDC(evt, container){
  const rect = container.getBoundingClientRect();
  return {
    x: ((evt.clientX - rect.left) / rect.width) * 2 - 1,
    y: -((evt.clientY - rect.top) / rect.height) * 2 + 1
  };
}

let _flightsGlobeAutoRotate = true; // coupée dès que l'utilisateur clique/interagit avec le globe

/* Zoom molette progressif pour OrbitControls (v1.6.2). La version r128 applique chaque cran de
   molette d'un coup (sans amortissement), d'où des sauts saccadés. Ici la molette fixe une
   distance cible, rejointe en douceur image par image. `floor` = distance du « sol » (rayon du
   globe) : le zoom agit sur l'altitude, donc reste aussi précis de près que de loin. */
function attachSmoothZoom(controls, camera, dom, opts){
  const o = Object.assign({ floor: 0, speed: 0.0014 }, opts || {});
  const off = new THREE.Vector3();
  const st = { target: null };
  controls.enableZoom = false;
  dom.addEventListener('wheel', e => {
    e.preventDefault();
    let dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    dy = Math.max(-240, Math.min(240, dy));
    const cur = st.target != null ? st.target : camera.position.distanceTo(controls.target);
    const alt = Math.max(1e-3, cur - o.floor) * Math.exp(dy * o.speed);
    st.target = Math.max(controls.minDistance, Math.min(controls.maxDistance, o.floor + alt));
    if(o.onStart) o.onStart();
  }, { passive: false });
  // À appeler à chaque image : renvoie true tant que le zoom est en cours.
  st.step = () => {
    if(st.target == null) return false;
    off.copy(camera.position).sub(controls.target);
    const d = off.length(), nd = d + (st.target - d) * 0.22;
    const done = Math.abs(st.target - nd) < Math.max(0.005, (st.target - o.floor) * 0.002);
    off.setLength(done ? st.target : nd);
    camera.position.copy(controls.target).add(off);
    if(done) st.target = null;
    return true;
  };
  st.cancel = () => { st.target = null; };
  return st;
}

// Le globe n'est redessiné que lorsqu'il change (rotation, zoom, survol, données) : à l'arrêt,
// il ne consomme plus de GPU pendant que le simulateur tourne.
let _flightsGlobeDirty = 2, _flightsGlobeZoom = null, _flightsGlobeW = 600, _flightsGlobeH = 480;
function markFlightsGlobeDirty(){ _flightsGlobeDirty = 2; }
function initFlightsGlobe(){
  if(flightsGlobeScene || !window.THREE) return;
  const container = el('flightsGlobe');
  if(!container) return;
  const w = container.clientWidth || 600, h = container.clientHeight || 480;
  _flightsGlobeW = w; _flightsGlobeH = h;

  flightsGlobeScene = new THREE.Scene();
  flightsGlobeCamera = new THREE.PerspectiveCamera(GLOBE_FOV, w / h, 0.1, 2000);
  flightsGlobeCamera.position.set(0, 0, GLOBE_DEFAULT_DISTANCE);

  flightsGlobeRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  flightsGlobeRenderer.setSize(w, h);
  flightsGlobeRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.appendChild(flightsGlobeRenderer.domElement);

  // Éclairage léger pour donner un vrai relief 3D à la sphère.
  flightsGlobeScene.add(new THREE.AmbientLight(0x8fb8c9, 0.55));
  const globeSun = new THREE.DirectionalLight(0xffffff, 1.1);
  globeSun.position.set(120, 90, 160);
  flightsGlobeScene.add(globeSun);

  flightsGlobeControls = new THREE.OrbitControls(flightsGlobeCamera, flightsGlobeRenderer.domElement);
  flightsGlobeControls.enableDamping = true;
  flightsGlobeControls.dampingFactor = 0.08;
  // On peut maintenant descendre bien plus près du sol (8 unités ≈ 500 km) : les points
  // gardent leur taille à l'écran, donc un zoom fort écarte réellement les aéroports voisins.
  flightsGlobeControls.minDistance = GLOBE_RADIUS + 8;
  flightsGlobeControls.maxDistance = 520;
  flightsGlobeControls.rotateSpeed = 0.5;
  flightsGlobeControls.enablePan = false;
  flightsGlobeControls.addEventListener('start', () => { _flightsGlobeAutoRotate = false; _flightsGlobeFly = null; });
  _flightsGlobeZoom = attachSmoothZoom(flightsGlobeControls, flightsGlobeCamera, flightsGlobeRenderer.domElement, {
    floor: GLOBE_RADIUS, speed: 0.0014, onStart: () => { _flightsGlobeAutoRotate = false; _flightsGlobeFly = null; }
  });

  flightsGlobeGroup = new THREE.Group();
  flightsGlobeSphere = new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_RADIUS - 0.6, 64, 48),
    new THREE.MeshPhongMaterial({ color: 0x0d1620, emissive: 0x050a10, shininess: 4, transparent: true, opacity: .95 })
  );
  flightsGlobeGroup.add(flightsGlobeSphere);
  flightsGlobeGroup.add(new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_RADIUS + 6, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0x39e88f, transparent: true, opacity: .035, side: THREE.BackSide })
  ));
  flightsGlobeScene.add(flightsGlobeGroup);

  // Arcs de trajet + points aéroports, enfants du globe pour tourner avec lui.
  flightsGlobeContentGroup = new THREE.Group();
  flightsGlobeGroup.add(flightsGlobeContentGroup);

  loadFlightsGlobeCoastlines();
  addFlightsGlobeGraticule();

  flightsGlobeRaycaster = new THREE.Raycaster();
  flightsGlobeRaycaster.params.Line = { threshold: 2 };

  container.addEventListener('mousemove', onFlightsGlobePointerMove);
  container.addEventListener('mouseleave', () => { hideFlightsGlobeTooltip(); setFlightsGlobeHighlight(null); });
  container.addEventListener('pointerdown', e => { _flightsGlobeAutoRotate = false; _flightsGlobeDown = { x: e.clientX, y: e.clientY }; });
  container.addEventListener('click', onFlightsGlobeClick);
  container.addEventListener('dblclick', e => { clearTimeout(_flightsGlobeClickTimer); onFlightsGlobeDblClick(e); });
  window.addEventListener('resize', resizeFlightsGlobe);
  document.addEventListener('visibilitychange', () => {
    if(document.hidden) pauseFlightsGlobe();
    else if(el('view-profil') && el('view-profil').classList.contains('active')) resumeFlightsGlobe();
  });

  resumeFlightsGlobe();
}

// Tracé simplifié des côtes (renderer/data/coastlines.json, dérivé de Natural Earth 110m).
let _flightsGlobeCoastlinesLoaded = false;
async function loadFlightsGlobeCoastlines(){
  if(_flightsGlobeCoastlinesLoaded || !flightsGlobeGroup) return;
  _flightsGlobeCoastlinesLoaded = true;
  try{
    const res = await fetch('data/coastlines.json');
    const lines = await res.json();
    const coastR = GLOBE_RADIUS - 0.15;
    // Un peu moins opaques qu'avant (.8 -> .55) : au zoom, les côtes restent lisibles
    // mais ne rivalisent plus avec les points et les trajets, qui sont l'information utile.
    const material = new THREE.LineBasicMaterial({ color: 0xcfe9f2, transparent: true, opacity: .55 });
    const glowMaterial = new THREE.LineBasicMaterial({ color: 0x54d6e8, transparent: true, opacity: .16 });
    // Toutes les côtes dans 2 géométries (segments) au lieu de ~250 lignes séparées :
    // 2 appels de dessin par image au lieu de ~250.
    const segs = r => {
      const arr = [];
      lines.forEach(line => {
        if(!Array.isArray(line) || line.length < 2) return;
        let prev = null;
        line.forEach(([lon, lat]) => {
          const v = latLonToVector3(lat, lon, r);
          if(prev) arr.push(prev.x, prev.y, prev.z, v.x, v.y, v.z);
          prev = v;
        });
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      return g;
    };
    const coastGroup = new THREE.Group();
    coastGroup.add(new THREE.LineSegments(segs(coastR), material));
    coastGroup.add(new THREE.LineSegments(segs(coastR - 0.35), glowMaterial));
    flightsGlobeGroup.add(coastGroup);
    markFlightsGlobeDirty();
  }catch(e){ /* fichier de côtes indisponible -> globe seul, sans bloquer le reste */ }
}

// Quadrillage latitude/longitude discret (tous les 30°).
function addFlightsGlobeGraticule(){
  if(!flightsGlobeGroup) return;
  const r = GLOBE_RADIUS + 0.05;
  const graticule = new THREE.Group();
  const normalMat = new THREE.LineBasicMaterial({ color: 0x3d6b7a, transparent: true, opacity: .1 });
  const majorMat = new THREE.LineBasicMaterial({ color: 0x54d6e8, transparent: true, opacity: .2 });
  for(let lat = -60; lat <= 60; lat += 30){
    const pts = [];
    for(let lon = -180; lon <= 180; lon += 5) pts.push(latLonToVector3(lat, lon, r));
    graticule.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lat === 0 ? majorMat : normalMat));
  }
  for(let lon = -180; lon < 180; lon += 30){
    const pts = [];
    for(let lat = -90; lat <= 90; lat += 5) pts.push(latLonToVector3(lat, lon, r));
    graticule.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lon === 0 ? majorMat : normalMat));
  }
  flightsGlobeGroup.add(graticule);
}

function resizeFlightsGlobe(){
  const container = el('flightsGlobe');
  if(!container || !flightsGlobeRenderer || !flightsGlobeCamera) return;
  const w = container.clientWidth || 600, h = container.clientHeight || 480;
  _flightsGlobeW = w; _flightsGlobeH = h;
  flightsGlobeCamera.aspect = w / h;
  flightsGlobeCamera.updateProjectionMatrix();
  flightsGlobeRenderer.setSize(w, h);
  _flightsGlobeViewKey = '';
  updateFlightsGlobeDotScales(true);
  markFlightsGlobeDirty();
}

// Boucle de rendu : ne tourne QUE pendant que l'onglet Profil est affiché (voir switchView).
let _flightsGlobeAnimHandle = null;
function resumeFlightsGlobe(){
  if(_flightsGlobeAnimHandle || !flightsGlobeRenderer) return;
  markFlightsGlobeDirty();
  animateFlightsGlobe();
}
function pauseFlightsGlobe(){
  if(_flightsGlobeAnimHandle){ cancelAnimationFrame(_flightsGlobeAnimHandle); _flightsGlobeAnimHandle = null; }
}

function animateFlightsGlobe(){
  _flightsGlobeAnimHandle = requestAnimationFrame(animateFlightsGlobe);
  let changed = _flightsGlobeDirty > 0;
  if(_flightsGlobeDirty > 0) _flightsGlobeDirty--;
  if(_flightsGlobeFly){ stepFlightsGlobeFly(); changed = true; }
  if(_flightsGlobeZoom && _flightsGlobeZoom.step()) changed = true;
  if(flightsGlobeControls){
    // Plus on est près du sol, plus la rotation est lente : avant, un glisser de souris
    // à fort zoom faisait défiler un continent entier d'un coup.
    const alt = flightsGlobeCamera.position.length() - GLOBE_RADIUS;
    const k = Math.max(0.06, Math.min(1.2, alt / (GLOBE_DEFAULT_DISTANCE - GLOBE_RADIUS)));
    flightsGlobeControls.rotateSpeed = 0.5 * k;
    if(flightsGlobeControls.update()) changed = true;
  }
  if(flightsGlobeGroup && _flightsGlobeAutoRotate){ flightsGlobeGroup.rotation.y += 0.0006; changed = true; }
  if(!changed) return; // rien n'a bougé : pas de rendu
  updateFlightsGlobeDotScales(false);
  updateFlightsGlobeLabels();
  if(flightsGlobeRenderer && flightsGlobeScene && flightsGlobeCamera) flightsGlobeRenderer.render(flightsGlobeScene, flightsGlobeCamera);
}

function flightsGlobeColor(rules){
  return rules === 'VFR' ? 0xffb020 : 0x54d6e8; // mêmes teintes que --accent-vfr / --accent-ifr
}

function filteredFlightsGlobeData(){
  const q = (_flightsGlobeFilters.search || '').trim().toUpperCase();
  return db.logbook.filter(f => {
    if(!f.dep || !f.arr) return false;
    if(_flightsGlobeFilters.rules !== 'all' && f.rules !== _flightsGlobeFilters.rules) return false;
    if(_flightsGlobeFilters.network !== 'all' && (f.network || '').trim() !== _flightsGlobeFilters.network) return false;
    if(q){
      const hay = `${f.callsign || ''} ${f.aircraft || ''}`.toUpperCase();
      if(!hay.includes(q)) return false;
    }
    return true;
  });
}

// Résout les coordonnées de chaque OACI via l'index local (main process), avec cache mémoire.
async function resolveAirportCoords(icaoList){
  const results = {};
  await Promise.all(icaoList.map(async icao => {
    if(_airportCoordCache[icao] !== undefined){ results[icao] = _airportCoordCache[icao]; return; }
    let info = null, failed = false;
    try{ info = (window.api && window.api.lookupAirport) ? await window.api.lookupAirport(icao) : null; }
    catch(e){ info = null; failed = true; }
    // Un échec technique (IPC) n'est PAS mémorisé comme "aéroport inconnu" : on retentera.
    if(!failed && info) _airportCoordCache[icao] = info;
    else if(!failed) _airportCoordCache[icao] = null;
    results[icao] = info;
  }));
  return results;
}
// Lecture synchrone du cache (après resolveAirportCoords) — utilisée par les calculs partagés.
function cachedAirportLookup(icao){
  const v = _airportCoordCache[String(icao || '').toUpperCase()];
  return v || null;
}

// Arc de grand cercle stylisé. Hauteur proportionnelle à la distance, SANS plancher fixe :
// un saut de puce Paris–Lyon reste collé au sol au lieu de faire une grande boucle.
function buildArcPoints(startLatLon, endLatLon, radius){
  const startVec = latLonToVector3(startLatLon.lat, startLatLon.lon, radius);
  const endVec = latLonToVector3(endLatLon.lat, endLatLon.lon, radius);
  const distance = startVec.distanceTo(endVec);
  const mid = startVec.clone().add(endVec).multiplyScalar(0.5);
  const bulge = Math.min(radius * 0.32, 0.4 + distance * 0.26);
  if(mid.length() < 1e-6) mid.set(0, radius, 0); // antipodes : cas dégénéré
  mid.normalize().multiplyScalar(radius + bulge);
  const segments = Math.max(12, Math.min(64, Math.round(distance * 0.8)));
  return new THREE.QuadraticBezierCurve3(startVec, mid, endVec).getPoints(segments);
}

/* ---------------- Sprites des points aéroports ---------------- */
let _globeDotTexture = null, _globeHubTexture = null;
function globeDotTexture(){
  if(_globeDotTexture) return _globeDotTexture;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.beginPath(); ctx.arc(32, 32, 30, 0, Math.PI * 2); ctx.fillStyle = 'rgba(6,10,14,.95)'; ctx.fill(); // liseré sombre
  ctx.beginPath(); ctx.arc(32, 32, 22, 0, Math.PI * 2); ctx.fillStyle = '#39e88f'; ctx.fill();
  ctx.beginPath(); ctx.arc(27, 27, 7, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fill(); // reflet
  _globeDotTexture = new THREE.CanvasTexture(c);
  return _globeDotTexture;
}
function globeHubTexture(){
  if(_globeHubTexture) return _globeHubTexture;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 10, 32, 32, 32);
  g.addColorStop(0, 'rgba(57,232,143,.55)'); g.addColorStop(1, 'rgba(57,232,143,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  ctx.beginPath(); ctx.arc(32, 32, 24, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(57,232,143,.7)'; ctx.lineWidth = 2; ctx.stroke();
  _globeHubTexture = new THREE.CanvasTexture(c);
  return _globeHubTexture;
}
// Taille des sprites en pixels écran -> échelle Three.js (sprites sans atténuation de taille).
function globePxToSpriteScale(px){
  return px * 2 * Math.tan((GLOBE_FOV / 2) * Math.PI / 180) / (_flightsGlobeH || 480);
}
let _flightsGlobeLastScaleKey = '';
function updateFlightsGlobeDotScales(force){
  if(!flightsGlobeCamera || !_flightsGlobeDots.length) return;
  const dist = flightsGlobeCamera.position.length();
  // Légère croissance au zoom (x1 à x1.35) pour garder le "relief" sans jamais retomber
  // dans le chevauchement : bien moins que la croissance x5 d'avant (taille en unités monde).
  const zoomBoost = Math.pow(Math.max(1, (GLOBE_DEFAULT_DISTANCE - GLOBE_RADIUS) / Math.max(4, dist - GLOBE_RADIUS)), 0.16);
  const key = zoomBoost.toFixed(3) + '|' + _flightsGlobeH;
  if(!force && key === _flightsGlobeLastScaleKey) return;
  _flightsGlobeLastScaleKey = key;
  const boost = Math.min(1.35, zoomBoost);
  _flightsGlobeDots.forEach(d => {
    const s = globePxToSpriteScale(d.userData.px * boost);
    d.scale.set(s, s, 1);
    if(d.userData.halo){ const hs = s * 2.3; d.userData.halo.scale.set(hs, hs, 1); }
  });
}

function clearFlightsGlobeContent(){
  while(flightsGlobeContentGroup.children.length){
    const m = flightsGlobeContentGroup.children.pop();
    if(m.geometry && !m.isSprite) m.geometry.dispose(); // la géométrie des sprites est partagée par Three.js
    if(m.material) m.material.dispose(); // les textures (partagées) ne sont pas libérées par dispose()
  }
  _flightsGlobeMeshes = []; _flightsGlobeArcs = []; _flightsGlobeDots = [];
  const labels = el('fgLabels'); if(labels) labels.innerHTML = '';
  _flightsGlobeLabels = [];
  _flightsGlobeHighlight = null;
  _flightsGlobeViewKey = '';
  markFlightsGlobeDirty();
}

async function renderFlightsGlobeArcs(){
  if(!flightsGlobeContentGroup) return;
  const statusEl = el('fgStatusMsg');

  const flights = filteredFlightsGlobeData();
  if(!flights.length){
    clearFlightsGlobeContent();
    if(statusEl){ statusEl.textContent = 'Aucun vol avec départ/arrivée renseignés ne correspond aux filtres actuels.'; statusEl.className = 'status-msg'; }
    return;
  }

  if(statusEl){ statusEl.textContent = 'Chargement des coordonnées aéroports…'; statusEl.className = 'status-msg'; }
  const icaos = Array.from(new Set(flights.flatMap(f => [f.dep, f.arr]).filter(Boolean).map(x => x.toUpperCase())));
  const coords = await resolveAirportCoords(icaos);

  clearFlightsGlobeContent();

  // 1) Regroupement par trajet (A–B et B–A = même arc) : 10 allers-retours LFPG–LFBO ne
  //    dessinent plus 10 lignes superposées, mais un seul arc plus lumineux.
  const routes = {};
  const airportUsage = {}; // ICAO -> { info, count, icao }
  flights.forEach(f => {
    const depK = f.dep.toUpperCase(), arrK = f.arr.toUpperCase();
    const dep = coords[depK], arr = coords[arrK];
    if(!dep || !arr) return;
    const key = [depK, arrK].sort().join('|');
    if(!routes[key]) routes[key] = { key, a: depK, b: arrK, aInfo: dep, bInfo: arr, flights: [], ifr: 0, vfr: 0 };
    routes[key].flights.push(f);
    if(f.rules === 'VFR') routes[key].vfr++; else routes[key].ifr++;
    [[depK, dep], [arrK, arr]].forEach(([icao, info]) => {
      if(!airportUsage[icao]) airportUsage[icao] = { info, count: 0, icao };
      airportUsage[icao].count++;
    });
  });

  const routeList = Object.values(routes);
  const maxRoute = Math.max(1, ...routeList.map(r => r.flights.length));
  routeList.forEach(r => {
    const same = r.a === r.b; // tour de piste / vol local : pas d'arc, juste le point
    if(same) return;
    const rules = r.vfr > r.ifr ? 'VFR' : 'IFR';
    const baseOpacity = 0.3 + 0.55 * Math.sqrt(r.flights.length / maxRoute);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(buildArcPoints(r.aInfo, r.bInfo, GLOBE_RADIUS)),
      new THREE.LineBasicMaterial({ color: flightsGlobeColor(rules), transparent: true, opacity: baseOpacity })
    );
    line.userData.route = r;
    line.userData.baseOpacity = baseOpacity;
    flightsGlobeContentGroup.add(line);
    _flightsGlobeMeshes.push(line);
    _flightsGlobeArcs.push(line);
  });

  // 2) Points aéroports : sprites à taille fixe à l'écran (6 à 15 px selon la fréquentation).
  const airports = Object.values(airportUsage);
  const maxUsage = Math.max(1, ...airports.map(a => a.count));
  airports.sort((a, b) => a.count - b.count); // les plus fréquentés dessinés en dernier (au-dessus)
  airports.forEach((a, i) => {
    const ratio = Math.sqrt(a.count / maxUsage);
    const px = 6 + ratio * 9;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: globeDotTexture(), sizeAttenuation: false, depthWrite: false, transparent: true }));
    sprite.position.copy(latLonToVector3(a.info.lat, a.info.lon, GLOBE_RADIUS + 0.6));
    sprite.renderOrder = 10 + i;
    sprite.userData.airport = a;
    sprite.userData.px = px;
    if(a.count / maxUsage > 0.5 && airports.length > 2){
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: globeHubTexture(), sizeAttenuation: false, depthWrite: false, transparent: true, opacity: .8 }));
      halo.position.copy(sprite.position);
      halo.renderOrder = 5;
      flightsGlobeContentGroup.add(halo);
      sprite.userData.halo = halo; // décoratif : jamais dans _flightsGlobeMeshes (pas de raycast)
    }
    flightsGlobeContentGroup.add(sprite);
    _flightsGlobeMeshes.push(sprite);
    _flightsGlobeDots.push(sprite);
  });
  updateFlightsGlobeDotScales(true);
  markFlightsGlobeDirty();

  // 3) Étiquettes OACI (HTML par-dessus le canvas, positionnées à chaque changement de vue).
  const labelsEl = el('fgLabels');
  if(labelsEl){
    const byImportance = [...airports].sort((a, b) => b.count - a.count);
    labelsEl.innerHTML = byImportance.map(a => `<span class="globe-label" data-icao="${escapeHtml(a.icao)}">${escapeHtml(a.icao)}</span>`).join('');
    const nodes = labelsEl.querySelectorAll('.globe-label');
    _flightsGlobeLabels = byImportance.map((a, i) => ({
      airport: a, node: nodes[i],
      local: latLonToVector3(a.info.lat, a.info.lon, GLOBE_RADIUS + 0.6),
      w: a.icao.length * 7.2 + 10
    }));
  }

  if(statusEl && flights.length && !airports.length){
    // Diagnostic explicite plutôt qu'un globe vide sans explication.
    let why = '';
    try{
      const info = window.api && window.api.airportIndexInfo ? await window.api.airportIndexInfo() : null;
      if(info && !info.count) why = `l'index des aéroports (renderer/data/airports.json) n'a pas pu être chargé${info.error ? ' : ' + info.error : ''}.`;
      else why = `aucun des codes du logbook n'a été trouvé dans l'index (${(info && info.count) || '?'} aéroports). Exemples : ${icaos.slice(0, 5).map(x => '« ' + x + ' »').join(', ')}.`;
    }catch(e){ why = 'recherche des aéroports impossible.'; }
    statusEl.innerHTML = `⚠️ Aucun aéroport placé sur le globe : ${escapeHtml(why)} <a href="#" onclick="retryFlightsGlobe(); return false;">Réessayer</a>`;
    statusEl.className = 'status-msg warn';
    return;
  }
  if(statusEl){
    const airportCount = airports.length;
    statusEl.textContent = flights.length
      ? `${flights.length} vol${flights.length > 1 ? 's' : ''} · ${routeList.length} trajet${routeList.length > 1 ? 's' : ''} distinct${routeList.length > 1 ? 's' : ''} · ${airportCount} aéroport${airportCount > 1 ? 's' : ''}. Double-clic sur un aéroport pour zoomer dessus.`
      : "Aucun des vols filtrés n'a pu être placé sur le globe (aéroport introuvable dans l'index local).";
    statusEl.className = 'status-msg';
  }
}

/* ---------------- Étiquettes OACI sans chevauchement ---------------- */
const _globeTmpVec = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
const _globeTmpVec2 = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
function updateFlightsGlobeLabels(){
  if(!_flightsGlobeLabels.length || !flightsGlobeCamera || !flightsGlobeGroup) return;
  const W = _flightsGlobeW, H = _flightsGlobeH; // tailles en cache : aucune lecture de mise en page par image
  const cam = flightsGlobeCamera.position;
  const viewKey = `${cam.x.toFixed(2)},${cam.y.toFixed(2)},${cam.z.toFixed(2)},${flightsGlobeGroup.rotation.y.toFixed(4)},${W},${H},${_flightsGlobeHighlight || ''}`;
  if(viewKey === _flightsGlobeViewKey) return;
  _flightsGlobeViewKey = viewKey;
  // Matrices à jour AVANT la projection (sinon décalage d'une image, visible quand la
  // rotation s'arrête : les étiquettes restaient figées à côté de leur point).
  flightsGlobeScene.updateMatrixWorld();
  flightsGlobeCamera.updateMatrixWorld(); // la caméra n'est pas dans la scène : sa matrice inverse doit être recalculée ici

  const alt = cam.length() - GLOBE_RADIUS;
  // Loin : aucune étiquette (le globe entier est visible, elles seraient illisibles).
  // Moyen : seulement les plus fréquentés. Près : toutes celles qui tiennent sans se chevaucher.
  const maxLabels = alt > 230 ? 0 : alt > 140 ? 10 : alt > 70 ? 30 : 400;
  const camDir = _globeTmpVec2.copy(cam).normalize();
  const placed = [];
  let shown = 0;
  const hl = _flightsGlobeHighlight;
  const hlAirports = hl && hl.startsWith('ap:') ? flightsGlobeConnectedAirports(hl.slice(3)) : (hl && hl.startsWith('rt:') ? new Set(hl.slice(3).split('|')) : null);

  _flightsGlobeLabels.forEach(l => {
    const world = _globeTmpVec.copy(l.local).applyMatrix4(flightsGlobeContentGroup.matrixWorld);
    const facing = world.dot(camDir) / (world.length() || 1);
    const forced = hlAirports && hlAirports.has(l.airport.icao); // toujours afficher ceux mis en évidence
    let visible = facing > 0.25 && (forced || shown < maxLabels);
    let x = 0, y = 0;
    if(visible){
      const p = world.project(flightsGlobeCamera);
      x = (p.x * 0.5 + 0.5) * W; y = (-p.y * 0.5 + 0.5) * H;
      if(x < 0 || x > W || y < 0 || y > H) visible = false;
    }
    if(visible){
      const box = { x1: x + 7, y1: y - 8, x2: x + 7 + l.w, y2: y + 8 };
      if(!forced && placed.some(b => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1)) visible = false;
      else { placed.push(box); shown++; }
    }
    if(visible){
      l.node.style.transform = `translate(${Math.round(x + 7)}px, ${Math.round(y - 8)}px)`;
      l.node.classList.add('show');
      l.node.classList.toggle('dim', !!hlAirports && !hlAirports.has(l.airport.icao));
    } else {
      l.node.classList.remove('show');
    }
  });

  // Points situés sur la face cachée : masqués (sinon ils "saignent" à travers la sphère
  // semi-transparente et parasitent le survol).
  _flightsGlobeDots.forEach(d => {
    d.getWorldPosition(_globeTmpVec);
    const vis = _globeTmpVec.normalize().dot(camDir) > -0.02;
    d.visible = vis;
    if(d.userData.halo) d.userData.halo.visible = vis;
  });
}

// Aéroports reliés à un aéroport donné (lui compris), pour la surbrillance au survol.
function flightsGlobeConnectedAirports(icao){
  const set = new Set([icao]);
  _flightsGlobeArcs.forEach(a => { const r = a.userData.route; if(r.a === icao) set.add(r.b); if(r.b === icao) set.add(r.a); });
  return set;
}

// Surbrillance : survol d'un aéroport -> ses trajets à 100 %, les autres presque effacés ;
// survol d'un trajet -> ce trajet seul. null = retour à l'affichage normal.
function setFlightsGlobeHighlight(key){
  if(key === _flightsGlobeHighlight) return;
  _flightsGlobeHighlight = key;
  _flightsGlobeViewKey = '';
  markFlightsGlobeDirty();
  const apIcao = key && key.startsWith('ap:') ? key.slice(3) : null;
  const rtKey = key && key.startsWith('rt:') ? key.slice(3) : null;
  const related = apIcao ? flightsGlobeConnectedAirports(apIcao) : (rtKey ? new Set(rtKey.split('|')) : null);
  _flightsGlobeArcs.forEach(a => {
    const r = a.userData.route;
    let on;
    if(apIcao) on = r.a === apIcao || r.b === apIcao;
    else if(rtKey) on = r.key === rtKey;
    a.material.opacity = key ? (on ? 1 : 0.07) : a.userData.baseOpacity;
  });
  _flightsGlobeDots.forEach(d => {
    d.material.opacity = related ? (related.has(d.userData.airport.icao) ? 1 : 0.35) : 1;
  });
}

function retryFlightsGlobe(){
  Object.keys(_airportCoordCache).forEach(k => { if(_airportCoordCache[k] === null) delete _airportCoordCache[k]; });
  renderFlightsGlobeArcs();
}

function setFlightsGlobeRulesFilter(rules){
  _flightsGlobeFilters.rules = rules;
  el('fgRulesToggle').dataset.rules = rules;
  const order = ['all', 'IFR', 'VFR'];
  document.querySelectorAll('#fgRulesToggle button').forEach((b, i) => {
    b.classList.remove('active-vfr', 'active-ifr');
    if(order[i] === rules) b.classList.add(rules === 'VFR' ? 'active-vfr' : 'active-ifr');
  });
  renderFlightsGlobeArcs();
}

function populateFlightsGlobeNetworkFilter(){
  const sel = el('fgNetwork');
  if(!sel) return;
  const current = sel.value || 'all';
  const networks = Array.from(new Set(db.logbook.map(f => (f.network || '').trim()).filter(Boolean))).sort();
  sel.innerHTML = '<option value="all">Tous les réseaux</option>' + networks.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  sel.value = networks.includes(current) ? current : 'all';
  _flightsGlobeFilters.network = sel.value;
}

// Raycast commun (survol + double-clic) : ignore tout ce qui se trouve derrière la sphère,
// et donne la priorité aux aéroports sur les arcs (un point est une cible bien plus petite).
function flightsGlobePick(evt){
  if(!flightsGlobeRaycaster || !flightsGlobeCamera || !_flightsGlobeMeshes.length) return null;
  const container = el('flightsGlobe');
  const ndc = globePointerToNDC(evt, container);
  flightsGlobeRaycaster.setFromCamera(ndc, flightsGlobeCamera);
  // Tolérance de survol des arcs proportionnelle à l'altitude (fine au zoom, large de loin).
  const alt = flightsGlobeCamera.position.length() - GLOBE_RADIUS;
  flightsGlobeRaycaster.params.Line.threshold = Math.max(0.12, alt * 0.011);
  const sphereHit = flightsGlobeSphere ? flightsGlobeRaycaster.intersectObject(flightsGlobeSphere)[0] : null;
  const maxDist = sphereHit ? sphereHit.distance + 1.2 : Infinity;
  const hits = flightsGlobeRaycaster.intersectObjects(_flightsGlobeMeshes.filter(m => m.visible)).filter(h => h.distance <= maxDist);
  if(!hits.length) return null;
  return hits.find(h => h.object.userData.airport) || hits[0];
}

function onFlightsGlobePointerMove(evt){
  const container = el('flightsGlobe');
  const hit = flightsGlobePick(evt);
  if(hit){
    const obj = hit.object;
    if(obj.userData.route){
      showFlightsGlobeRouteTooltip(obj.userData.route, evt, container);
      setFlightsGlobeHighlight('rt:' + obj.userData.route.key);
    } else if(obj.userData.airport){
      showFlightsGlobeAirportTooltip(obj.userData.airport, evt, container);
      setFlightsGlobeHighlight('ap:' + obj.userData.airport.icao);
    }
    container.style.cursor = 'pointer';
  } else {
    hideFlightsGlobeTooltip();
    setFlightsGlobeHighlight(null);
    container.style.cursor = 'grab';
  }
}

function positionFlightsGlobeTooltip(tip, evt, container){
  const rect = container.getBoundingClientRect();
  const x = evt.clientX - rect.left, y = evt.clientY - rect.top;
  tip.style.left = Math.max(135, Math.min(rect.width - 135, x)) + 'px';
  tip.style.top = y + 'px';
  // Près du haut du globe, l'infobulle passe sous le curseur au lieu d'être coupée.
  tip.style.transform = y < 150 ? 'translate(-50%, 18px)' : 'translate(-50%, -115%)';
}
function showFlightsGlobeRouteTooltip(r, evt, container){
  const tip = el('fgTooltip');
  if(!tip) return;
  positionFlightsGlobeTooltip(tip, evt, container);
  const recent = [...r.flights].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 4);
  const nm = FBShared.haversineNm(r.aInfo.lat, r.aInfo.lon, r.bInfo.lat, r.bInfo.lon);
  tip.innerHTML = `
    <div class="tt-title ${r.vfr > r.ifr ? 'vfr' : 'ifr'}">${escapeHtml(r.a)} ↔ ${escapeHtml(r.b)}</div>
    <div class="tt-line">${r.flights.length} vol${r.flights.length > 1 ? 's' : ''} · ${Math.round(nm).toLocaleString(FBI18N.locale())} NM</div>
    ${recent.map(f => `<div class="tt-line tt-small">${escapeHtml(FBShared.fmtDateFr(f.date))} · ${escapeHtml(f.callsign || '—')} · ${escapeHtml(f.aircraft || '—')}</div>`).join('')}
    ${r.flights.length > recent.length ? `<div class="tt-line tt-small">+ ${r.flights.length - recent.length} autre(s)</div>` : ''}
  `;
  tip.classList.remove('hidden');
}
function showFlightsGlobeAirportTooltip(a, evt, container){
  const tip = el('fgTooltip');
  if(!tip) return;
  positionFlightsGlobeTooltip(tip, evt, container);
  const connected = flightsGlobeConnectedAirports(a.icao).size - 1;
  tip.innerHTML = `
    <div class="tt-title">${escapeHtml(a.icao)}</div>
    <div class="tt-line">${escapeHtml((a.info && a.info.name) || '')}</div>
    <div class="tt-line">${a.count} départ${a.count > 1 ? 's' : ''}/arrivée${a.count > 1 ? 's' : ''} · ${connected} destination${connected > 1 ? 's' : ''}</div>
    <div class="tt-line tt-small">Clic : départs & arrivées · double-clic : zoom</div>
  `;
  tip.classList.remove('hidden');
}
function hideFlightsGlobeTooltip(){
  const tip = el('fgTooltip');
  if(tip) tip.classList.add('hidden');
}

/* ---------------- Déplacements de caméra animés ---------------- */
function flyFlightsGlobeTo(dirWorld, distance){
  if(!flightsGlobeCamera) return;
  if(_flightsGlobeZoom) _flightsGlobeZoom.cancel();
  _flightsGlobeAutoRotate = false;
  _flightsGlobeFly = {
    fromDir: flightsGlobeCamera.position.clone().normalize(),
    toDir: dirWorld.clone().normalize(),
    fromDist: flightsGlobeCamera.position.length(),
    toDist: Math.max(flightsGlobeControls.minDistance, Math.min(flightsGlobeControls.maxDistance, distance)),
    t: 0
  };
}
function stepFlightsGlobeFly(){
  const fly = _flightsGlobeFly;
  if(!fly) return;
  fly.t = Math.min(1, fly.t + 0.035);
  const e = fly.t < 0.5 ? 2 * fly.t * fly.t : 1 - Math.pow(-2 * fly.t + 2, 2) / 2; // easeInOutQuad
  const dir = fly.fromDir.clone().lerp(fly.toDir, e);
  if(dir.lengthSq() < 1e-6) dir.copy(fly.toDir);
  dir.normalize();
  flightsGlobeCamera.position.copy(dir.multiplyScalar(fly.fromDist + (fly.toDist - fly.fromDist) * e));
  flightsGlobeCamera.lookAt(0, 0, 0);
  if(fly.t >= 1) _flightsGlobeFly = null;
}
function onFlightsGlobeDblClick(evt){
  const hit = flightsGlobePick(evt);
  if(!hit || !hit.object.userData.airport) return;
  const world = new THREE.Vector3();
  hit.object.getWorldPosition(world);
  const alt = flightsGlobeCamera.position.length() - GLOBE_RADIUS;
  flyFlightsGlobeTo(world, GLOBE_RADIUS + Math.max(12, Math.min(45, alt * 0.45)));
}
// Clic simple sur un aéroport : encadré avec tous ses départs et arrivées.
// Ignoré si la souris a bougé (rotation du globe) ; différé de 260 ms pour laisser
// passer un éventuel double-clic (qui, lui, zoome sur l'aéroport).
let _flightsGlobeDown = null, _flightsGlobeClickTimer = null;
function onFlightsGlobeClick(evt){
  if(_flightsGlobeDown && Math.hypot(evt.clientX - _flightsGlobeDown.x, evt.clientY - _flightsGlobeDown.y) > 5) return;
  const hit = flightsGlobePick(evt);
  if(!hit || !hit.object.userData.airport) return;
  const icao = hit.object.userData.airport.icao;
  clearTimeout(_flightsGlobeClickTimer);
  _flightsGlobeClickTimer = setTimeout(() => openAirportModal(icao), 260);
}
function openAirportModal(icao){
  const F = FBShared;
  icao = String(icao || '').toUpperCase();
  const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.id || '').localeCompare(a.id || '');
  const deps = db.logbook.filter(f => F.up(f.dep) === icao).sort(byDate);
  const arrs = db.logbook.filter(f => F.up(f.arr) === icao).sort(byDate);
  const all = new Set([...deps, ...arrs]);
  const info = cachedAirportLookup(icao);
  const minutes = [...all].reduce((n, f) => n + (f.durationMin || 0), 0);
  const others = new Set([...deps.map(f => F.up(f.arr)), ...arrs.map(f => F.up(f.dep))].filter(k => k && k !== icao));
  const lrs = arrs.map(F.flightLandingRate).filter(v => v != null);
  const avgLr = lrs.length ? -(lrs.reduce((n, v) => n + Math.abs(v), 0) / lrs.length) : null;
  const hangar = FBShared.assignFlightsToHangar(db.hangar, db.logbook);
  const acName = f => { for(const a of db.hangar) if(hangar[a.id].flights.includes(f)) return a.name; return f.aircraft || '—'; };
  const table = (list, otherKey, otherLabel, showLanding) => list.length ? `<div style="overflow-x:auto;"><table class="phase-table">
      <thead><tr><th>Date</th><th>Indicatif</th><th>${otherLabel}</th><th>Appareil</th><th>Durée</th>${showLanding ? '<th>Toucher</th>' : ''}<th></th></tr></thead>
      <tbody>${list.map(f => {
        const lr = F.flightLandingRate(f), g = F.flightLandingGrade(f);
        return `<tr>
          <td>${F.fmtDateFr(f.date)}</td>
          <td>${escapeHtml(f.callsign || '—')}</td>
          <td class="mono">${escapeHtml(f[otherKey] || '----')}</td>
          <td>${escapeHtml(acName(f))}</td>
          <td>${F.fmtHm(f.durationMin)}</td>
          ${showLanding ? `<td>${lr != null ? `<span class="grade-dot" style="background:${g.color}"></span>${F.fmtFpm(lr)}` : '—'}</td>` : ''}
          <td>${f.trackData ? `<button class="icon-btn" onclick="openRouteModal('${f.id}')">Carte</button>` : ''}</td>
        </tr>`;
      }).join('')}</tbody></table></div>` : '<div class="hint">Aucun vol.</div>';
  el('airportModal').innerHTML = `
    <div class="modal-head">
      <div>
        <div class="eyebrow">Aéroport</div>
        <h3 style="font-size:18px;">${escapeHtml(icao)}${info && info.name ? ` <span class="hint" style="font-size:13px; font-family:var(--font-body);">— ${escapeHtml(info.name)}</span>` : ''}</h3>
      </div>
      <button class="icon-btn" onclick="closeAirportModal()">Fermer</button>
    </div>
    <div class="telemetry-grid">
      <div class="tstat"><div class="cap">Départs</div><div class="val">${deps.length}</div></div>
      <div class="tstat"><div class="cap">Arrivées</div><div class="val">${arrs.length}</div></div>
      <div class="tstat"><div class="cap">Heures de vol</div><div class="val">${F.fmtHm(minutes)}</div></div>
      <div class="tstat"><div class="cap">Terrains reliés</div><div class="val">${others.size}</div></div>
      <div class="tstat"><div class="cap">Toucher moyen ici</div><div class="val">${F.fmtFpm(avgLr)}</div></div>
      <div class="tstat"><div class="cap">Dernière visite</div><div class="val">${F.fmtDateFr([...all].map(f => f.date).filter(Boolean).sort().pop())}</div></div>
    </div>
    <h4 class="modal-subhead">🛫 Départs (${deps.length})</h4>
    ${table(deps, 'arr', 'Destination', false)}
    <h4 class="modal-subhead">🛬 Arrivées (${arrs.length})</h4>
    ${table(arrs, 'dep', 'Provenance', true)}
  `;
  el('airportModalOverlay').classList.remove('hidden');
  el('airportModal').scrollTop = 0;
  hideFlightsGlobeTooltip();
}
function closeAirportModal(){ el('airportModalOverlay').classList.add('hidden'); }

function resetFlightsGlobeView(){
  if(!flightsGlobeCamera) return;
  flyFlightsGlobeTo(flightsGlobeCamera.position.clone(), GLOBE_DEFAULT_DISTANCE);
}

function bindFlightsGlobeControls(){
  const search = el('fgSearch');
  if(search){
    search.addEventListener('input', debounce(() => {
      _flightsGlobeFilters.search = search.value;
      renderFlightsGlobeArcs();
    }, 200));
  }
  const network = el('fgNetwork');
  if(network){
    network.addEventListener('change', () => {
      _flightsGlobeFilters.network = network.value;
      renderFlightsGlobeArcs();
    });
  }
}

/* =========================================================
   APPLICATION MOBILE — activation du serveur local + QR code d'appairage
   ========================================================= */
let _mobileStatus = null;

function renderMobileQr(url){
  const box = el('mobileQr');
  if(!box) return;
  if(!url || typeof qrcode !== 'function'){ box.innerHTML = ''; return; }
  try{
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }catch(e){ box.innerHTML = '<div class="hint">QR code indisponible — copie le lien.</div>'; }
}

function applyMobileStatus(st){
  _mobileStatus = st;
  const enabled = !!db.mobile.enabled;
  el('mobileEnabled').checked = enabled;
  const msg = el('mobileStatusMsg');
  const details = el('mobileDetails');
  if(!enabled || !st){
    msg.textContent = 'Désactivé — ton logbook n\'est visible que sur ce PC.';
    msg.className = 'status-msg';
    details.classList.add('hidden');
    return;
  }
  if(st.error){
    msg.textContent = st.error;
    msg.className = 'status-msg err';
    details.classList.add('hidden');
    return;
  }
  if(!st.urls || !st.urls.length){
    msg.textContent = "Activé, mais aucune connexion réseau locale détectée sur ce PC (Wi-Fi / Ethernet).";
    msg.className = 'status-msg warn';
    details.classList.add('hidden');
    return;
  }
  msg.textContent = `Activé ✓ — installation sur le port ${st.port}, appli sécurisée (HTTPS) sur ${st.hostname}:${st.httpsPort}.`;
  const mdnsMsg = el('mobileMdnsMsg');
  if(mdnsMsg){ mdnsMsg.textContent = st.mdnsError || ''; mdnsMsg.classList.toggle('hidden', !st.mdnsError); }
  const caInfo = el('mobileCaInfo');
  if(caInfo) caInfo.innerHTML = st.caName ? `Certificat local : <b>${escapeHtml(st.caName)}</b> — empreinte SHA-256 <span style="font-family:var(--font-mono); font-size:10px;">${escapeHtml(st.caFingerprint || '')}</span>` : '';
  msg.className = 'status-msg ok';
  details.classList.remove('hidden');
  const sel = el('mobileUrlSelect');
  const previous = sel.value;
  sel.innerHTML = st.urls.map(u => `<option value="${escapeHtml(u.url)}">${escapeHtml(u.url.replace(/\/setup\?t=.*/, ''))} — ${escapeHtml(u.iface)}</option>`).join('');
  sel.value = st.urls.some(u => u.url === previous) ? previous : st.urls[0].url;
  renderMobileQr(sel.value);
}

async function setMobileEnabled(enabled){
  db.mobile.enabled = !!enabled;
  await saveDbNow();
  if(!window.mobile){ applyMobileStatus(null); return; }
  applyMobileStatus(await window.mobile.setEnabled(!!enabled));
}

async function regenMobileToken(){
  if(!window.mobile) return;
  if(!confirm('Générer un nouveau lien ? Les téléphones déjà configurés ne pourront plus synchroniser tant qu\'ils n\'auront pas rescanné le QR code (leurs données restent consultables).')) return;
  applyMobileStatus(await window.mobile.regenToken());
}

async function copyMobileLink(){
  const url = el('mobileUrlSelect').value;
  if(!url) return;
  if(window.api && window.api.copyToClipboard) await window.api.copyToClipboard(url);
  const msg = el('mobileStatusMsg');
  msg.textContent = 'Lien copié ✓ — envoie-le sur ton téléphone ou scanne le QR code.';
  msg.className = 'status-msg ok';
}

async function initMobilePanel(){
  if(!el('mobileEnabled')) return;
  el('mobileEnabled').addEventListener('change', e => setMobileEnabled(e.target.checked));
  el('mobileUrlSelect').addEventListener('change', e => renderMobileQr(e.target.value));
  if(!window.mobile){ el('mobileEnabled').disabled = true; applyMobileStatus(null); return; }
  window.mobile.onStatus(st => applyMobileStatus(st));
  // Réactivation automatique au lancement si l'utilisateur l'avait activé.
  applyMobileStatus(db.mobile.enabled ? await window.mobile.setEnabled(true) : await window.mobile.getStatus());
}

/* =========================================================
   VISITE GUIDÉE
   ========================================================= */
const TOUR_STEPS = [
  { target: null, title: 'Bienvenue dans FlightBrief 👋', text: "Un tour rapide de l'application pour te repérer. Tu peux passer à tout moment, et la relancer plus tard depuis l'onglet Profil." },
  { target: '[data-view="briefing"]', title: 'Briefing', text: 'Prépare ton vol ici : import SimBrief, réglages du plan de vol, connexion à ton simulateur, carte et télémétrie en direct.' },
  // v2.5 — étape interactive : le choix est enregistré tout de suite (modifiable dans Admin → Simulateur).
  { target: null, choice: 'sim', title: 'Ton simulateur', text: "FlightBrief suit tes vols sur Microsoft Flight Simulator 2020 / 2024 et sur X-Plane 11 / 12. Choisis le tien (Automatique : FlightBrief se connecte à celui qui est lancé). Tu pourras changer ça dans Admin → Simulateur." },
  { target: '[data-view="logbook"]', title: 'Logbook', text: "L'historique de tous tes vols, avec les statistiques et le détail de chaque trajet tracké." },
  { target: '[data-view="career"]', title: 'Carrière', text: 'Suis ta progression de grade au sein de tes compagnies virtuelles, et gère tes tours.' },
  { target: '[data-view="hangar"]', title: 'Hangar', text: "Tes avions, avec pour chacun ses heures de vol, sa distance parcourue et la qualité de tes atterrissages." },
  { target: '[data-view="screens"]', title: 'Screens', text: "Tes captures d'écran et tes images : consulte-les, ajoutes-en, retouche-les et publie-les sur Discord." },
  { target: '[data-view="livetool"]', title: 'Outil Live', text: "La carte OBS de ton briefing, et un overlay Twitch entièrement personnalisable pour afficher ta télémétrie en direct." },
  { target: '[data-view="tools"]', title: 'Outils', text: 'Des calculateurs de vol rapides : temps/distance/vitesse, carburant, top of descent, entrée en hold, METAR/TAF...' },
  { target: '[data-view="admin"]', title: 'Admin', text: "Apparence de la carte de briefing OBS, réglages de l'appli, appli mobile et sauvegardes." },
  { target: '[data-view="profil"]', title: 'Profil', text: "Ton identité pilote, toutes tes statistiques de vol, et un globe 3D de tous tes trajets déjà effectués. Tu peux relancer cette visite ici à tout moment." }
];
let _tourIndex = 0;
// Étapes de la visite, sans les onglets masqués (fonctions streaming désactivées).
const tourSteps = () => TOUR_STEPS.filter(s => { const t = document.querySelector(s.target); return !t || !(t.closest('.stream-only') && !streamFeaturesOn() || window.FB_ONLINE && t.closest('.desktop-only')); });

function startTour(){
  _tourIndex = 0;
  el('onboardingModalOverlay').classList.add('hidden');
  el('tourSpotlight').classList.remove('hidden');
  el('tourTooltip').classList.remove('hidden');
  renderTourStep();
  window.addEventListener('resize', _tourResizeHandler);
}
function _tourResizeHandler(){
  if(!el('tourTooltip').classList.contains('hidden')) renderTourStep();
}

function renderTourStep(){
  const steps = tourSteps(), step = steps[_tourIndex];
  el('tourStepLabel').textContent = `Étape ${_tourIndex + 1}/${steps.length}`;
  el('tourTitle').textContent = step.title;
  el('tourText').textContent = step.text;
  el('tourPrevBtn').style.visibility = _tourIndex === 0 ? 'hidden' : 'visible';
  el('tourNextBtn').textContent = _tourIndex === steps.length - 1 ? 'Terminer' : 'Suivant';
  renderTourChoice(step);

  const spotlight = el('tourSpotlight');
  const tooltip = el('tourTooltip');
  const targetEl = step.target ? document.querySelector(step.target) : null;

  if(targetEl){
    const r = targetEl.getBoundingClientRect();
    const pad = 8;
    spotlight.style.top = (r.top - pad) + 'px';
    spotlight.style.left = (r.left - pad) + 'px';
    spotlight.style.width = (r.width + pad * 2) + 'px';
    spotlight.style.height = (r.height + pad * 2) + 'px';
    spotlight.classList.remove('hidden');

    const tooltipW = 300;
    let top = r.bottom + 14;
    let left = Math.min(Math.max(12, r.left), window.innerWidth - tooltipW - 12);
    if(top + 220 > window.innerHeight) top = Math.max(12, r.top - 210);
    tooltip.style.top = top + 'px';
    tooltip.style.left = left + 'px';
    tooltip.style.transform = 'none';
  } else {
    spotlight.classList.add('hidden');
    tooltip.style.top = '42%';
    tooltip.style.left = '50%';
    tooltip.style.transform = 'translate(-50%, -50%)';
  }
}

// v2.5 — choix du simulateur directement dans la visite guidée.
const TOUR_SIM_CHOICES = [
  ['auto', 'Automatique'],
  ['msfs', 'MSFS 2020 / 2024'],
  ['xplane', 'X-Plane 11 / 12']
];
function renderTourChoice(step){
  const box = el('tourChoice');
  if(!box) return;
  if(step.choice !== 'sim'){ box.classList.add('hidden'); box.innerHTML = ''; return; }
  const cur = (typeof simCfgR === 'function' ? simCfgR().sim : (db.simCfg && db.simCfg.sim)) || 'auto';
  box.innerHTML = TOUR_SIM_CHOICES.map(([v, label]) => `<button type="button" class="btn small${v === cur ? ' primary' : ''}" data-sim="${v}">${escapeHtml(label)}</button>`).join('');
  box.classList.remove('hidden');
}
function tourChooseSim(v){
  if(typeof simCfgR !== 'function') return;
  const c = simCfgR();
  c.sim = v;
  if(window.tracker && window.tracker.setSimConfig) window.tracker.setSimConfig({ ...c });
  const sel = el('simSource');
  if(sel){ sel.value = v; sel.dispatchEvent(new Event('change')); } // met aussi à jour le panneau Admin
  else queueSaveDb();
  renderTourChoice({ choice: 'sim' });
}

function tourNext(){
  if(_tourIndex >= tourSteps().length - 1){ endTour(); return; }
  _tourIndex++;
  renderTourStep();
}
function tourPrev(){
  if(_tourIndex === 0) return;
  _tourIndex--;
  renderTourStep();
}
function tourSkip(){ endTour(); }

async function endTour(){
  el('tourSpotlight').classList.add('hidden');
  el('tourTooltip').classList.add('hidden');
  window.removeEventListener('resize', _tourResizeHandler);
  db.userProfile.tourDone = true;
  db.userProfile.onboarded = true;
  await saveDbNow();
}

/* =========================================================
   INIT
   ========================================================= */
(async function init(){
  // En ligne, les scripts suivants (v15.js … v23.js) peuvent arriver après la lecture des données.
  if(document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
  await loadDb();
  await initTitlebar();
  attachLiveInputs();
  setFlightRules('VFR');
  render();
  setLbRules('VFR');
  el('lbDate').value = new Date().toISOString().slice(0,10);
  populateCareerSelect();
  populateHangarSelect();
  bindHangarLogbookControls();
  bindHangarFormControls();
  // Échap ferme la modale du hangar / de l'aéroport la plus haute.
  document.addEventListener('keydown', e => {
    if(e.key !== 'Escape') return;
    if(!el('routeModalOverlay').classList.contains('hidden')) closeRouteModal(); // ouverte par-dessus les autres
    else if(!el('hangarFormOverlay').classList.contains('hidden')) closeHangarForm();
    else if(!el('careerEditOverlay').classList.contains('hidden')) closeCareerEditor();
    else if(!el('evModalOverlay').classList.contains('hidden')) FBv21.eventClose();
    else if(!el('tourEditOverlay').classList.contains('hidden')) closeTourEditor();
    else if(el('careerAddPop') && !el('careerAddPop').classList.contains('hidden')) careerMenuClose();
    else if(!el('hangarDetailOverlay').classList.contains('hidden')) closeHangarDetail();
    else if(!el('airportModalOverlay').classList.contains('hidden')) closeAirportModal();
    else if(!el('landingThresholdsOverlay').classList.contains('hidden')) closeLandingThresholds();
    else if(!el('ofpModalOverlay').classList.contains('hidden')) closeOfp();
    else if(!el('changelogModalOverlay').classList.contains('hidden')) closeChangelog();
    else if(!el('updateModalOverlay').classList.contains('hidden')) closeUpdateModal(false);
  });
  renderLogbook();
  renderCareers();
  loadThemeIntoAdmin(db.theme);
  applyTheme(db.theme);
  bindAdminControls();
  renderThemePresets();
  initTrackerListeners();
  checkForRecoverableFlight();
  initTrackMap();
  updateBriefingSaveVisibility();
  bindFlightsGlobeControls();
  attachToolsListeners();
  el('sbUsername').value = db.simbriefUsername || '';
  el('sbUsername').addEventListener('change', async () => {
    db.simbriefUsername = el('sbUsername').value.trim();
    await saveDbNow();
  });
  await initObsLink();
  initObsServerErrorListener();
  loadLiveOverlayIntoForm(db.liveOverlay);
  bindLiveOverlayControls();
  renderLiveOverlayPreview();
  pushLiveOverlayConfig();
  await initLiveOverlayLink();
  initLiveOverlayServerErrorListener();
  if(window.api && window.api.getDataPath){
    el('dataPathDisplay').value = await window.api.getDataPath();
  }
  initMobilePanel();
  window.__fbAppReady = true;
  window.dispatchEvent(new Event('fb:ready')); // v1.9 — cabin-ui.js (onglet À bord) attend ce signal pour s'initialiser
  if(window.FBv15) await FBv15.init();
  if(window.FBv17) await FBv17.init().catch(e => console.warn('[v1.7]', e));
  if(window.FBv18) await FBv18.init().catch(e => console.warn('[v1.8]', e));
  if(window.FBv21) await FBv21.init().catch(e => console.warn('[v2.1]', e));
  await FBv23.init().catch(e => console.warn('[v2.3]', e));
  applyStreamFeatures();
  maybeShowOnboarding();
  await maybeShowChangelogAfterUpdate();
  initUpdateChecks();
})();
