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
  const flights = window.FBv26 ? FBv26.flights() : db.logbook; // v2.7 : période choisie en haut du Profil
  const sum = FBYear.summary(flights, cachedAirportLookup), totalMin = sum.min, totalDistance = sum.nm, longest = sum.longest;
  el('pfStatFlights').textContent = flights.length;

  el('pfStatHours').textContent = (totalMin / 60).toFixed(1) + 'h';

  // Distance totale : cumule la distance réellement mesurée des vols trackés (les
  // vols saisis manuellement n'ont pas de trajet GPS, donc pas de distance connue).
  // (+ distance saisie/estimée pour les vols ajoutés à la main, sinon orthodromie).
  const missing = Array.from(new Set(flights.flatMap(f => [f.dep, f.arr]).filter(Boolean).map(x => x.toUpperCase()))).filter(k => _airportCoordCache[k] === undefined && !_profileCoordsRequested.has(k));
  if(missing.length && !renderProfileStats._pending){
    renderProfileStats._pending = true;
    missing.forEach(k => _profileCoordsRequested.add(k)); // une seule tentative par OACI (pas de boucle si l'IPC échoue)
    resolveAirportCoords(missing).then(() => { renderProfileStats._pending = false; if(el('view-profil').classList.contains('active')) renderProfileStats(); });
  }
  el('pfStatDistance').textContent = totalDistance ? Math.round(totalDistance).toLocaleString(FBI18N.locale()) + ' NM' : '0 NM';

  el('pfStatLongest').textContent = longest ? `${longest.callsign || (longest.dep + '→' + longest.arr)} · ${minToHhmm(longest.durationMin || 0)}` : '—';

  el('pfStatAvgDuration').textContent = flights.length ? minToHhmm(Math.round(totalMin / flights.length)) : '—';

  el('pfStatAirportCount').textContent = sum.airports.length;
  if(window.FBv26) FBv26.onStats(sum);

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
    hours: flights.filter(f => f.careerId === c.id).reduce((s,f) => s + (f.durationMin || 0), 0) / 60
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

