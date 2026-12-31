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

