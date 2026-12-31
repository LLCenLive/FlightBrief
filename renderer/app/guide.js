/* =========================================================
   VISITE GUIDÉE
   ========================================================= */
const TOUR_STEPS = [
  { target: null, title: 'Bienvenue dans FlightBrief 👋', text: "Un tour rapide de l'application pour te repérer. Tu peux passer à tout moment, et la relancer plus tard depuis l'onglet Profil." },
  { target: '[data-view="briefing"]', title: 'Briefing', text: 'Prépare ton vol ici : import SimBrief, réglages du plan de vol, connexion à ton simulateur, carte et télémétrie en direct.' },
  // v2.5 — étape interactive : le choix est enregistré tout de suite (modifiable dans Réglages → Simulateur).
  { target: null, choice: 'sim', title: 'Ton simulateur', text: "FlightBrief suit tes vols sur Microsoft Flight Simulator 2020 / 2024 et sur X-Plane 11 / 12. Choisis le tien (Automatique : FlightBrief se connecte à celui qui est lancé). Tu pourras changer ça dans Réglages → Simulateur." },
  { target: '[data-view="logbook"]', title: 'Logbook', text: "L'historique de tous tes vols, avec les statistiques et le détail de chaque trajet tracké." },
  { target: '[data-view="career"]', title: 'Carrière', text: 'Suis ta progression de grade au sein de tes compagnies virtuelles, et gère tes tours.' },
  { target: '[data-view="hangar"]', title: 'Hangar', text: "Tes avions, avec pour chacun ses heures de vol, sa distance parcourue et la qualité de tes atterrissages." },
  { target: '[data-view="screens"]', title: 'Screens', text: "Tes captures d'écran et tes images : consulte-les, ajoutes-en, retouche-les et publie-les sur Discord." },
  { target: '[data-view="livetool"]', title: 'Outil Live', text: "La carte OBS de ton briefing, et un overlay Twitch entièrement personnalisable pour afficher ta télémétrie en direct." },
  { target: '[data-view="tools"]', title: 'Outils', text: 'Des calculateurs de vol rapides : temps/distance/vitesse, carburant, top of descent, entrée en hold, METAR/TAF...' },
  { target: '[data-view="admin"]', title: 'Réglages', text: "Apparence de la carte de briefing OBS, réglages de l'appli, appli mobile et sauvegardes." },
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
  const cur = (window.FBv15 && FBv15.simCfg ? FBv15.simCfg().sim : (db.simCfg && db.simCfg.sim)) || 'auto';
  box.innerHTML = TOUR_SIM_CHOICES.map(([v, label]) => `<button type="button" class="btn small${v === cur ? ' primary' : ''}" data-sim="${v}">${escapeHtml(label)}</button>`).join('');
  box.classList.remove('hidden');
}
function tourChooseSim(v){
  if(!window.FBv15 || !FBv15.simCfg) return;
  const c = FBv15.simCfg();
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

