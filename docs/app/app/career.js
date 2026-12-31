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

