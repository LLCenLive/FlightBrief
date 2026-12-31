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

// v2.6 : le formulaire ne s'ouvre qu'à la demande, l'historique reste en haut de la page.
function logbookFormOpen(){
  el('logbookForm').classList.remove('hidden');
  el('logbookFormTitle').focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function resetLogbookForm(){
  el('logbookForm').classList.add('hidden');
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
  logbookFormOpen();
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

let _lbObserver = null;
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
  const rowHtml = f => {
    const career = db.careers.find(c => c.id === f.careerId);
    const [pLabel, pClass] = pirepLabels[f.pirep] || pirepLabels.none;
    return `<tr>
      <td>${escapeHtml(f.date||'—')}</td>
      <td>${escapeHtml(f.callsign||'—')}</td>
      <td>${escapeHtml(f.dep||'----')} → ${escapeHtml(f.arr||'----')}</td>
      <td>${escapeHtml(f.aircraft||'—')}</td>
      <td>${f.rules ? `<span class="pill ${escapeHtml(f.rules.toLowerCase())}">${escapeHtml(f.rules)}</span>` : '—'}</td>
      <td>${f.durationMin != null ? minToHhmm(f.durationMin) : '—'}</td>
      <td>${(() => { const sc = FBShared.flightLandingScore(f); return sc ? `<span class="score-pill${sc.partial ? ' partial' : ''}" style="--sc:${sc.color}" title="${escapeHtml(FBShared.fmtFpm(FBShared.flightLandingRate(f)))} — note ${sc.score}/100${sc.partial ? ' (partielle)' : ''}">${sc.letter}</span>` : '<span class="muted">—</span>'; })()}</td>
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
  };
  // v2.6 : 100 lignes à la fois, la suite arrive en défilant (la mise en page d'un gros carnet figeait l'onglet).
  let shown = 0;
  const more = () => {
    const btn = rows.querySelector('.lb-more'); if(btn) btn.remove();
    rows.insertAdjacentHTML('beforeend', sorted.slice(shown, shown += 100).map(rowHtml).join(''));
    if(_lbObserver) _lbObserver.disconnect();
    if(shown >= sorted.length) return;
    rows.insertAdjacentHTML('beforeend', `<tr class="lb-more"><td colspan="12"><button class="btn small">Afficher la suite (${sorted.length - shown})</button></td></tr>`);
    const row = rows.lastElementChild;
    row.querySelector('button').onclick = more;
    (_lbObserver = new IntersectionObserver(e => { if(e.some(x => x.isIntersecting)) more(); }, { rootMargin:'600px' })).observe(row);
  };
  rows.innerHTML = '';
  more();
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
  logbookFormOpen();
}

function escapeHtml(str){
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

