/* =========================================================
   FlightBrief 2.6 — partage d'un vol, PIREP à copier, chapitres vidéo, fichiers reçus, défis à partager
   Format et calculs dans share.js. Rien ne part sur Internet : tout passe par un fichier ou le presse-papiers.
   ========================================================= */
(function(){
'use strict';
const UI = {};
window.FBShareUi = UI;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));
const T = s => FBI18N.tr(s);
const note = o => FBNotice.show({ ms: 5000, sound: false, ...o });
const val = id => $(id).value.trim();
const ICAO = /^[A-Z][A-Z0-9]{3}$/;

async function saveFile(name, text, title){
  let r = null;
  try{ r = await window.logbookIO.exportFile(name, text); }catch(e){ r = { ok: false, error: e.message }; }
  if(!r || !r.ok) return note({ kind: 'err', title: 'Fichier non créé', text: (r && r.error) || 'écriture impossible', ms: 8000 });
  note({ kind: 'ok', title, text: r.file.split(/[\\/]/).pop(), ms: 12000,
    actions: window.FB_ONLINE ? [] : [{ label: 'Afficher le fichier', primary: true, fn: () => window.logbookIO.reveal(r.file) }] });
}
async function copy(text, title){
  try{ await window.api.copyToClipboard(text); note({ kind: 'ok', title, ms: 2500 }); }
  catch(e){ note({ kind: 'err', title: 'Copie impossible', text: 'Sélectionne le texte et copie-le à la main.' }); }
}

/* ---------------- Fenêtre d'un vol : « Partager ce vol » ---------------- */
let cur = null, shots = [];
UI.renderFlight = f => {
  const box = $('routeShare');
  cur = f; shots = []; box.open = false; $('routeShareBody').innerHTML = '';
};
async function openShare(){
  const f = cur, body = $('routeShareBody'); if(!f || body.innerHTML) return;
  const names = FBv15.flightShotNames(f), list = names.length ? await window.shots.resolve(names) : [];
  if(cur !== f || body.innerHTML) return;
  shots = list;
  const a = FBShare.anchor(f), first = f.trackData.path && f.trackData.path[0];
  body.innerHTML = `<div class="sh-block"><h4>Fichier du vol</h4>
      <p class="hint">Trace, phases, toucher et photos choisies, dans un seul fichier. Il se rouvre dans FlightBrief, sur n'importe quel PC. Les pseudos des passagers, ta carrière et ton hangar n'y sont jamais.</p>
      <label class="check-row"><input type="checkbox" id="shCall"> <span>Joindre l'indicatif</span></label>
      <label class="check-row"><input type="checkbox" id="shRem"> <span>Joindre les remarques</span></label>
      ${shots.length ? `<div class="sh-photos">${shots.map((s, i) => `<label><input type="checkbox" data-i="${i}"><img src="${esc(s.url)}" alt="Capture du vol" loading="lazy"></label>`).join('')}</div><p class="hint">Coche les photos à joindre. Une photo peut montrer un indicatif ou un pseudo : vérifie-la.</p>` : ''}
      <div class="btn-row"><button class="btn small primary" id="shSave">Créer le fichier</button><button class="btn small" id="shChal">En faire un défi</button></div></div>
    <div class="sh-block"><h4>PIREP à copier</h4><p class="hint">L'indicatif et les remarques suivent les cases cochées ci-dessus.</p><textarea id="shPirep" rows="8" readonly data-no-i18n aria-label="PIREP à copier"></textarea>
      <div class="btn-row"><button class="btn small" id="shPirepCopy">Copier le PIREP</button></div></div>
    ${a ? `<div class="sh-block"><h4>Chapitres vidéo</h4>
      <div class="sh-video"><div class="field"><label for="shAt">${a.kind === 'takeoff' ? 'Les roues quittent le sol dans la vidéo à' : 'Le toucher des roues est dans la vidéo à'}</label><input type="text" id="shAt" placeholder="1:02:30" value="${FBShare.clock(first ? (a.ts - first.ts) / 1000 : 0)}"></div>
      <label class="check-row"><input type="checkbox" id="shAll"> <span>Conducteur de montage : ajouter les captures et les moments marquants</span></label></div>
      <p class="hint">Pour une vidéo continue. Si tu coupes un passage au montage, les temps suivants se décalent.</p>
      <textarea id="shChap" rows="8" readonly data-no-i18n aria-label="Chapitres vidéo"></textarea><div class="status-msg err" id="shChapMsg" role="status"></div>
      <div class="btn-row"><button class="btn small" id="shChapCopy">Copier les chapitres</button></div></div>` : ''}`;
  const opts = () => ({ callsign: $('shCall').checked, remarks: $('shRem').checked, colon: FBI18N.lang === 'fr' ? ' : ' : ': ' });
  const drawPirep = () => { $('shPirep').value = FBShare.pirep(f, T, opts()); };
  $('shCall').onchange = $('shRem').onchange = drawPirep; drawPirep();
  $('shPirepCopy').onclick = () => copy($('shPirep').value, 'PIREP copié');
  $('shSave').onclick = () => saveFlight(f, opts());
  $('shChal').onclick = () => { closeRouteModal(); fillChallenge(FBShare.challengeFrom(f)); };
  if(!a) return;
  const ev = FBShare.events(f, shots);
  const drawChap = () => {
    const sec = FBShare.parseClock($('shAt').value), all = $('shAll').checked, start = a.ts - sec * 1000;
    const list = sec == null ? [] : all ? FBShare.outline(ev, start) : FBShare.chapters(ev, start);
    $('shChap').value = FBShare.lines(list, T); $('shChapCopy').disabled = !list.length;
    $('shChapMsg').textContent = sec == null ? 'Écris le temps comme sur le lecteur vidéo, par exemple 1:02:30 ou 12:30.' : !all && list.length < 3 ? 'YouTube demande au moins trois chapitres.' : '';
  };
  $('shAt').oninput = $('shAll').onchange = drawChap; drawChap();
  $('shChapCopy').onclick = () => copy($('shChap').value, 'Chapitres copiés');
}
// Photo réencodée : plus légère, et sans les métadonnées du fichier d'origine.
function shrink(dataUrl){
  return new Promise((ok, ko) => {
    const i = new Image();
    i.onload = () => {
      const k = Math.min(1, 1920 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k);
      c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
      ok(c.toDataURL('image/jpeg', 0.85));
    };
    i.onerror = () => ko(new Error('image illisible')); i.src = dataUrl;
  });
}
async function saveFlight(f, opts){
  const btn = $('shSave'), picked = [...$('routeShareBody').querySelectorAll('.sh-photos input:checked')].map(x => shots[+x.dataset.i]);
  if(picked.length > FBShare.MAX_PHOTOS) return note({ kind: 'warn', title: 'Trop de photos', text: `Choisis ${FBShare.MAX_PHOTOS} photos au plus.` });
  btn.disabled = true;
  try{
    const photos = []; let lost = 0;
    for(const s of picked){ try{ photos.push({ ts: Math.round(s.ts), dataUrl: await shrink(await window.shots.dataUrl(s.name)) }); }catch(e){ lost++; } }
    if(lost) note({ kind: 'warn', title: 'Photo non jointe', text: `${lost} photo(s) illisible(s), laissée(s) de côté.` });
    const text = FBShare.flightFile(f, opts, photos);
    if(text.length > FBShare.MAX_BYTES) return note({ kind: 'warn', title: 'Fichier trop volumineux', text: 'Joins moins de photos.' });
    await saveFile(FBShare.slug('vol', f.dep, f.arr, f.date) + '.fbflight', text, 'Vol prêt à partager');
  } finally { btn.disabled = false; }
}

/* ---------------- Fichier reçu : aperçu avant tout ajout ---------------- */
UI.open = () => {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = '.fbflight,.fbchallenge,.fbgroup,.json';
  i.onchange = () => i.files[0] && UI.openFile(i.files[0]);
  i.click();
};
UI.openFile = async file => {
  let r = null;
  try{
    if(file.size > FBShare.MAX_BYTES) throw new Error('Ce fichier est trop volumineux.');
    r = FBShare.read(await file.text());
  }catch(e){ return note({ kind: 'err', title: 'Fichier non ouvert', text: e.message, ms: 8000 }); }
  if(r.kind === 'group') FBGroupUi.preview(r.group); else if(r.kind === 'challenge') previewChallenge(r.challenge); else previewFlight(r);
};
UI.close = () => { $('shareModalOverlay').classList.add('hidden'); $('shareModalBody').innerHTML = ''; };
function show(title, html){ $('shareModalTitle').textContent = title; $('shareModalBody').innerHTML = html; $('shareModalOverlay').classList.remove('hidden'); }
UI.show = show; UI.save = saveFile; // vol de groupe (group-ui.js)
const cell = (cap, v) => `<div class="tstat"><div class="cap">${cap}</div><div class="val" data-no-i18n>${esc(v)}</div></div>`;

function previewFlight({ flight: f, photos }){
  const td = f.trackData, dup = FBShare.duplicates(f, db.logbook), fpm = FBShared.flightLandingRate(f), dist = td && td.distanceNm != null ? td.distanceNm : f.distanceNm;
  show('Vol partagé', `<p><b data-no-i18n>${esc(f.dep || '----')} → ${esc(f.arr || '----')}</b> <span data-no-i18n>${esc([FBShared.fmtDateFr(f.date), f.callsign, f.aircraft].filter(Boolean).join(' · '))}</span></p>
    <div class="telemetry-grid">${cell('Durée', FBShared.fmtHm(f.durationMin))}${cell('Distance', dist != null ? Math.round(dist) + ' NM' : '—')}${cell('Atterrissage', fpm ? Math.round(fpm) + ' ft/min' : '—')}${cell('Points de trace', td ? td.path.length : 0)}${cell('Photos', photos.length)}</div>
    ${f.remarks ? `<p class="hint" data-no-i18n>${esc(f.remarks)}</p>` : ''}
    ${photos.length ? `<div class="sh-photos">${photos.map(p => `<label><img src="${p.dataUrl}" alt="Photo jointe"></label>`).join('')}</div>` : ''}
    ${dup.length ? `<div class="ops-line warn"><span>${dup[0].same ? 'Ce vol est déjà dans ton carnet.' : 'Ton carnet contient déjà un vol du même jour sur ce trajet.'}</span></div>
      <table class="phase-table"><thead><tr><th>Dans ton carnet</th><th>Appareil</th><th>Durée</th><th>Trace</th></tr></thead><tbody>${dup.slice(0, 5).map(d => `<tr><td data-no-i18n>${esc(d.flight.date)} ${esc(d.flight.callsign)}</td><td data-no-i18n>${esc(d.flight.aircraft)}</td><td data-no-i18n>${FBShared.fmtHm(d.flight.durationMin || 0)}</td><td>${d.flight.trackData ? 'Oui' : 'Non'}</td></tr>`).join('')}</tbody></table>` : ''}
    <p class="hint">Ajouté au carnet, ce vol compte dans tes heures et tes statistiques. Si c'est le vol de quelqu'un d'autre, regarde-le sans l'ajouter.</p>
    <div class="btn-row">${td && td.path.length ? '<button class="btn primary" id="shView">Voir le vol</button>' : ''}<button class="btn" id="shAdd">${dup.length ? 'Ajouter quand même' : 'Ajouter à mon carnet'}</button></div>`);
  if($('shView')) $('shView').onclick = () => { UI.close(); openRouteModal({ id: '', viewOnly: true, ...f }); };
  $('shAdd').onclick = async () => { $('shAdd').disabled = true; await addFlight(f, photos); };
}
async function addFlight(f, photos){
  const e = FBShare.entry(f, 'f' + Date.now(), Date.now()), names = [];
  for(const p of photos){ let s = null; try{ s = await window.shots.add(p); }catch(err){ /* compté dessous */ } if(s) names.push(s.name); }
  if(names.length){ if(e.trackData) e.trackData.screenshots = names; else e.screenshots = names; }
  const refresh = () => { renderLogbook(); if(window.FBv15) FBv15.afterLogbookChange(); };
  db.logbook = [e, ...db.logbook].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  await saveDbNow(); UI.close(); switchView('logbook'); refresh();
  const lost = photos.length - names.length;
  note({ kind: lost ? 'warn' : 'ok', title: 'Vol ajouté au carnet', text: lost ? `${lost} photo(s) n'ont pas pu être enregistrée(s).` : `${e.dep || '----'} → ${e.arr || '----'}`, ms: 12000,
    actions: [{ label: 'Annuler', fn: async () => {
      db.logbook = db.logbook.filter(x => x.id !== e.id); await saveDbNow(); refresh();
      for(const n of names) await window.shots.remove(n); // copies créées par cet ajout
    } }] });
}

/* ---------------- Défis à partager (Outils) ---------------- */
const GOAL = { fpm: 'Taux au toucher', distFt: 'Distance du seuil', offFt: "Écart à l'axe" }, FIELD = { fpm: 'dfFpm', distFt: 'dfDist', offFt: 'dfOff' };
const list = () => db.challenges || [];
const goals = c => Object.keys(c.goals).map(k => `<li><span>${GOAL[k]}</span> <b data-no-i18n>≤ ${k === 'fpm' ? c.goals[k] + ' ft/min' : `${FBShared.lenLimit(c.goals[k])} ${FBShared.getUnits().length}`}</b></li>`).join('') || '<li>Se poser sur le terrain</li>';
const route = c => `${c.dep ? c.dep + ' → ' : ''}${c.arr}${c.rwy ? ' · ' + c.rwy : ''}`;
const details = c => `${c.aircraft ? `<div class="hint"><span>Avion proposé :</span> <span data-no-i18n>${esc(c.aircraft)}</span></div>` : ''}<ul class="sh-goals">${goals(c)}</ul>${c.note ? `<div class="hint" data-no-i18n>${esc(c.note)}</div>` : ''}`;
// Libellés et bornes du formulaire dans l'unité choisie ; le défi reste enregistré en pieds.
UI.challengeUnits = () => {
  const u = FBShared.getUnits().length;
  for(const [id, label, ft, m] of [['dfDist', 'Distance du seuil, au plus', [100, 15000], [31, 4572]], ['dfOff', "Écart à l'axe, au plus", [1, 300], [1, 91]]]){
    $(id).labels[0].textContent = T(`${label} (${u})`); [$(id).min, $(id).max] = u === 'm' ? m : ft; $(id).value = ''; // un nombre déjà saisi changerait de sens
  }
};
function form(){
  const g = {}; for(const k in FIELD) if(val(FIELD[k])) g[k] = k === 'fpm' ? Math.abs(+val(FIELD[k])) : FBShared.lenToFt(Math.abs(+val(FIELD[k])));
  return { name: val('dfName'), dep: val('dfDep').toUpperCase(), arr: val('dfArr').toUpperCase(), rwy: val('dfRwy').toUpperCase(), aircraft: val('dfAircraft'), note: val('dfNote'), goals: g };
}
function fillChallenge(c){
  const set = { dfName: c.name, dfDep: c.dep, dfArr: c.arr, dfRwy: c.rwy, dfAircraft: c.aircraft, dfNote: c.note };
  for(const k in FIELD) set[FIELD[k]] = c.goals[k] == null ? '' : k === 'fpm' ? c.goals[k] : FBShared.lenLimit(c.goals[k]);
  for(const id in set) $(id).value = set[id];
  switchView('tools'); $('dfForm').open = true; $('dfCard').scrollIntoView({ block: 'center' }); $('dfName').focus({ preventScroll: true });
}
function add(c){
  db.challenges = [{ id: 'd' + Date.now().toString(36), createdAt: Date.now(), ...c }, ...list()].slice(0, 100);
  queueSaveDb(); UI.renderChallenges();
}
const send = c => saveFile(FBShare.slug('defi', c.arr, c.name) + '.fbchallenge', FBShare.challengeFile(c), 'Défi prêt à partager');
UI.challengeNew = () => {
  const raw = form(), c = FBShare.challenge(raw), bad = !ICAO.test(raw.arr) ? "Indique le code OACI du terrain d'arrivée (ex : LFPG)." : raw.dep && !ICAO.test(raw.dep) ? 'Le code OACI du départ doit avoir 4 caractères.'
    : raw.rwy && !c.rwy ? 'Écris la piste comme 25 ou 25L.' : Object.keys(raw.goals).some(k => c.goals[k] == null) ? 'Un objectif est hors des valeurs possibles.' : '';
  $('dfMsg').textContent = bad; if(bad) return;
  add(c); send(c); $('dfForm').querySelector('form').reset(); $('dfForm').open = false;
};
function previewChallenge(c){
  show('Défi partagé', `<p><b data-no-i18n>${esc(c.name || route(c))}</b>${c.name ? ` <span data-no-i18n>${esc(route(c))}</span>` : ''}</p>${details(c)}
    <p class="hint">FlightBrief comparera tes prochains atterrissages enregistrés à ces critères.</p><div class="btn-row"><button class="btn primary" id="shTake">Relever le défi</button></div>`);
  $('shTake').onclick = () => { add(c); UI.close(); switchView('tools'); $('dfCard').scrollIntoView({ block: 'center' }); };
}
const by = id => list().find(c => c.id === id);
UI.challengeSend = id => { const c = by(id); if(c) send(c); };
UI.challengeGo = id => {
  const c = by(id); if(!c) return;
  const set = (k, v) => { $(k).value = v; $(k).dispatchEvent(new Event('input', { bubbles: true })); };
  if(c.dep) set('depIcao', c.dep);
  set('arrIcao', c.arr); switchView('briefing');
};
UI.challengeDelete = id => {
  const old = list(); db.challenges = old.filter(c => c.id !== id); queueSaveDb(); UI.renderChallenges();
  note({ kind: 'info', key: 'df-del', title: 'Défi retiré', text: 'Tes vols restent dans le logbook.', actions: [{ label: 'Rétablir', fn: () => { db.challenges = old; queueSaveDb(); UI.renderChallenges(); } }] });
};
const WHY = { rwy: 'autre piste', fpm: 'toucher trop ferme', distFt: 'trop loin du seuil', offFt: "trop loin de l'axe" };
UI.renderChallenges = () => {
  $('dfAircrafts').innerHTML = (db.hangar || []).map(a => `<option value="${esc(a.name)}">`).join('');
  $('dfList').innerHTML = list().map(c => {
    const at = FBShare.attempts(c, db.logbook), won = at.find(a => a.ok), last = at[at.length - 1], id = esc(c.id);
    const state = won ? `<div class="ops-line ok"><b>Réussi</b><span data-no-i18n>${new Date(won.ts).toLocaleDateString(FBI18N.locale())}</span></div>`
      : last ? `<div class="ops-line warn"><b>Pas encore</b><span>${last.miss.length ? last.miss.map(k => `<span>${WHY[k]}</span>`).join(', ') : 'Le dernier vol ne permet pas de tout mesurer'}</span></div>` : '';
    return `<div class="tr-item"><div class="tr-head"><b data-no-i18n>${esc(c.name || route(c))}</b>${c.name ? `<small data-no-i18n>${esc(route(c))}</small>` : ''}<span>${at.length > 1 ? `${at.length} essais` : at.length ? '1 essai' : 'Aucun essai'}</span></div>${details(c)}${state}
      <div class="btn-row"><button class="btn small primary" onclick="FBShareUi.challengeGo('${id}')">Préparer le vol</button><button class="btn small" onclick="FBShareUi.challengeSend('${id}')">Créer le fichier</button><button class="btn small" onclick="FBShareUi.challengeDelete('${id}')">Retirer</button></div></div>`;
  }).join('') || '<div class="hint">Aucun défi pour le moment.</div>';
};

function init(){
  $('routeShare').addEventListener('toggle', () => { if($('routeShare').open) openShare(); });
  document.querySelector('.tabs [data-view="tools"]').addEventListener('click', UI.renderChallenges);
  const units = () => { UI.challengeUnits(); UI.renderChallenges(); };
  window.addEventListener('fb:units', units); units();
}
if(window.__fbAppReady) init(); else window.addEventListener('fb:ready', init, { once: true });
})();
