/* =========================================================
   HANGAR — avions de l'utilisateur + statistiques par avion
   ---------------------------------------------------------
   Un avion = { id, name, icaoType, developer, matchKeys, registration, profile, addedAt } (profil : aircraft-profile.js).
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
  ['hgName','hgType','hgDeveloper','hgKeys','hgCategory','hgReg'].forEach(id => el(id).value = '');
  el('hgCategory').dataset.touched = '';
  FBAircraftUi.fill(null);
  FBAircraftUi.showTemplates(true);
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
    registration: el('hgReg').value.trim().toUpperCase(),
    profile: FBAircraftUi.read(),
    addedAt: prev ? prev.addedAt : new Date().toISOString(),
    ...(prev && prev.moved ? { moved: prev.moved } : {})
  };
  if(prev) db.hangar[db.hangar.indexOf(prev)] = aircraft;
  else db.hangar.push(aircraft);
  await saveDbNow();
  closeHangarForm();
  FBAircraftUi.changed();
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
  el('hgKeys').value = a.matchKeys || '';
  el('hgReg').value = a.registration || '';
  FBAircraftUi.fill(a.profile);
  FBAircraftUi.showTemplates(false);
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
        ${a.developer || a.registration ? `<span class="hc-reg">${escapeHtml([a.developer, a.registration].filter(Boolean).join(' · '))}</span>` : ''}
      </div>
      <div class="hc-name">${escapeHtml(a.name)}</div>
      <div class="hc-bar"><div class="hc-bar-fill" style="width:${Math.round((s.totalMin / maxMin) * 100)}%"></div></div>
      <div class="hc-stats">
        <div><span class="k">Heures</span><span class="v">${F.fmtHm(s.totalMin)}</span></div>
        <div><span class="k">Vols</span><span class="v">${s.flights}</span></div>
        <div><span class="k">Distance</span><span class="v">${s.distanceNm ? Math.round(s.distanceNm).toLocaleString(FBI18N.locale()) : '—'}<small> NM</small></span></div>
        <div><span class="k">Toucher moy.</span><span class="v">${s.avgLandingFpm != null ? `<i class="grade-dot" style="background:${grade.color}"></i>${Math.round(Math.abs(s.avgLandingFpm))}` : '—'}${s.avgLandingFpm != null ? '<small> fpm</small>' : ''}</span></div>
      </div>
      <div class="hc-foot">${window.FBHangarUi ? FBHangarUi.foot(a, assign[a.id].flights) : ''}${s.lastDate ? 'Dernier vol le ' + F.fmtDateFr(s.lastDate) : 'Aucun vol pour le moment'}</div>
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
        <div class="eyebrow">${escapeHtml([a.icaoType, a.developer, a.registration].filter(Boolean).join(' · ') || 'Avion')}</div>
        <div class="hd-name">${escapeHtml(a.name)}</div>
      </div>
      <div class="row-actions">
        <button class="icon-btn" onclick="editHangarAircraft('${a.id}')">Modifier</button>
        <button class="icon-btn" onclick="deleteHangarAircraft('${a.id}')">Retirer</button>
        <button class="icon-btn" onclick="closeHangarDetail()">Fermer</button>
      </div>
    </div>

    <div id="hdPlace"></div>
    ${FBAircraftUi.summary(a)}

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
      <div class="tstat"><div class="cap">Conso. moyenne</div><div class="val">${s.fuelPerHourLbs != null ? F.fmtFuel(s.fuelPerHourLbs, a.profile && a.profile.units) + '/h' : '—'}</div></div>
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
  if(window.FBHangarUi) FBHangarUi.detail(a);
  renderTopListFromCounts('hdTopAirports', s.airports, 5, 'var(--accent-vfr)');
}
window.addEventListener('fb:units', () => renderHangar());
