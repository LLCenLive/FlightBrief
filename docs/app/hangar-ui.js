/* =========================================================
   FlightBrief 2.7 — continuité du hangar : chaque avion est là où son dernier vol l'a laissé
   Calcul dans FBShared.aircraftPlace. Toujours une proposition : rien n'est rempli sans un clic.
   ========================================================= */
(function(){
'use strict';
const UI = {};
window.FBHangarUi = UI;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));
const code = id => $(id).value.trim().toUpperCase();
const byId = id => (db.hangar || []).find(a => a.id === id);
const flightsOf = a => FBShared.assignFlightsToHangar(db.hangar, db.logbook)[a.id].flights;
const place = a => a && FBShared.aircraftPlace(a, flightsOf(a));
const fuel = (p, a) => { const u = (a && a.profile && a.profile.units) || FBShared.getUnits().fuel; return !(p.fuelLbs > 0) ? '' : u ? FBOps.weight(p.fuelLbs, u) : `${FBOps.weight(p.fuelLbs, 'kg')} (${FBOps.weight(p.fuelLbs, 'lbs')})`; };
const set = (id, v) => { $(id).value = v; ['input', 'change'].forEach(e => $(id).dispatchEvent(new Event(e, { bubbles: true }))); };
const nameOf = async icao => { try{ const a = await window.api.lookupAirport(icao); return a && a.name || ''; }catch(e){ return ''; } };

// Prochaine étape d'un tour en cours qui part du terrain où est l'avion.
function nextLeg(icao){
  for(const c of db.careers || []) for(const t of c.tours || []){
    const i = (t.legs || []).findIndex(l => !l.done), l = i >= 0 && t.legs[i];
    if(l && l.arr && FBShared.up(l.dep) === icao) return { arr: FBShared.up(l.arr), tour: t.name };
  }
  return null;
}
UI.prepare = async (id, arr) => {
  const a = byId(id), p = place(a); if(!p) return;
  const before = FBv18.briefingSnapshot(), had = Object.values(before.v).some(x => x && x.trim());
  if(typeof closeHangarDetail === 'function') closeHangarDetail();
  set('aircraft', a.name); set('depIcao', p.icao); set('depName', await nameOf(p.icao));
  if(arr || code('arrIcao') === p.icao){ set('arrIcao', arr || ''); set('arrName', arr ? await nameOf(arr) : ''); }
  render(); switchView('briefing');
  FBNotice.show({ kind: 'info', key: 'hg-prep', sound: false, title: `Départ de ${p.icao}`, text: a.name, ms: 7000, actions: had ? [{ label: 'Rétablir', fn: () => FBv18.briefingRestore(before) }] : [] });
};
// L'avion a été déplacé hors de FlightBrief : la correction vaut jusqu'à son prochain vol.
UI.move = (id, icao) => {
  const a = byId(id), to = FBShared.up(icao), m = $('hpMsg');
  if(!/^[A-Z0-9]{3,4}$/.test(to)){ if(m) m.textContent = 'Indique un code OACI à 4 caractères (ex : LFPG).'; return; }
  const old = a.moved; a.moved = { icao: to, after: FBShared.lastFlight(flightsOf(a))?.id || null }; done();
  FBNotice.show({ kind: 'ok', key: 'hg-move', sound: false, title: `${a.name} est maintenant à ${to}`, actions: [{ label: 'Rétablir', fn: () => { if(old) a.moved = old; else delete a.moved; done(); } }] });
};
const done = () => { queueSaveDb(); if($('view-hangar').classList.contains('active')) renderHangar(); hint(); };

// Fiche d'un avion.
UI.detail = a => {
  const p = place(a), box = $('hdPlace'); if(!box) return;
  const line = (k, v) => `<div class="ops-line"><b>${k}</b><span>${v}</span></div>`, leg = p && nextLeg(p.icao);
  const stand = p && p.stand ? ` · <span>${esc(`Poste ${p.stand}`)}</span> <small>(base X-Plane)</small>` : '', id = esc(a.id);
  box.innerHTML = `<h4 class="modal-subhead">Où il se trouve</h4>`
    + (p ? line(p.moved ? 'Déplacé à' : 'Laissé à', `<span data-no-i18n>${esc(p.icao)}</span><span id="hpName" data-no-i18n></span>${stand}${p.date ? ` <small>${FBShared.fmtDateFr(p.date)}</small>` : ''}`)
        + (fuel(p, a) ? line('Carburant restant', fuel(p, a)) : '') + (leg ? line('Prochaine étape', `<span data-no-i18n>${esc(p.icao)} → ${esc(leg.arr)} · ${esc(leg.tour)}</span>`) : '')
      : '<div class="hint">Pas encore connu : enregistre un vol avec cet avion, ou indique son terrain.</div>')
    + `<form class="ops-divert" onsubmit="event.preventDefault();FBHangarUi.move('${id}',document.getElementById('hpTo').value)">${p ? `<button type="button" class="btn small primary" onclick="FBHangarUi.prepare('${id}')">Repartir d'ici</button>${leg ? `<button type="button" class="btn small" onclick="FBHangarUi.prepare('${id}','${esc(leg.arr)}')">Préparer cette étape</button>` : ''}` : ''}
      <label for="hpTo">Le placer à</label><input type="text" id="hpTo" maxlength="4" placeholder="OACI" autocomplete="off" style="text-transform:uppercase;"><button class="btn small">Placer</button></form><div class="hint" id="hpMsg" role="status"></div>`;
  if(!p) return;
  nameOf(p.icao).then(n => { if(n && $('hpName')) $('hpName').textContent = ' · ' + n; });
  // Nom du poste : cherché une fois, puis gardé avec le vol.
  const f = p.flight, k = f && f.trackData && f.trackData.parked;
  if(!p.moved && k && k.stand === undefined && window.stands && window.stands.nearest) window.stands.nearest({ icao: p.icao, lat: k.lat, lon: k.lon }).then(r => {
    if(!r.ok) return; k.stand = r.name || ''; queueSaveDb(); if(r.name && _hangarSelectedId === a.id) UI.detail(a);
  }).catch(() => { /* hors ligne : on réessaiera */ });
};
UI.foot = (a, flights) => { const p = FBShared.aircraftPlace(a, flights); return p ? `<b class="hc-place" data-no-i18n>📍 ${esc(p.icao)}</b> · ` : ''; };

// Rappel sous le champ « Appareil » du Briefing.
function hint(){
  const box = $('acPlace'), a = val() && FBShared.suggestHangarAircraft(db.hangar, val()), p = a && place(a), dep = code('depIcao');
  box.classList.toggle('hidden', !p); if(!p) return;
  const id = esc(a.id), same = dep === p.icao, go = `<button class="btn small" onclick="FBHangarUi.prepare('${id}')">Repartir d'ici</button>`;
  box.innerHTML = `<span>${same ? `${esc(a.name)} est bien à ${esc(p.icao)}.` : `${esc(a.name)} est resté à ${esc(p.icao)}.`}</span>${fuel(p, a) ? ` <small>Carburant restant : ${fuel(p, a)}</small>` : ''}`
    + (same ? '' : `<div class="btn-row">${go}${/^[A-Z][A-Z0-9]{3}$/.test(dep) ? `<button class="btn small" onclick="FBHangarUi.move('${id}','${esc(dep)}')">${esc(`Le placer à ${dep}`)}</button>` : ''}</div>`);
}
const val = () => $('aircraft').value.trim();
function init(){
  const later = debounce(hint, 300);
  ['aircraft', 'depIcao'].forEach(id => $(id).addEventListener('input', later));
  const base = window.render; let seen = '';
  window.render = function(){ const r = base.apply(this, arguments), k = val() + '|' + code('depIcao'); if(k !== seen){ seen = k; later(); } return r; };
  const after = FBv15.afterLogbookChange; FBv15.afterLogbookChange = (...x) => { const r = after(...x); later(); return r; };
  // « Où voler ? » part du terrain de l'avion choisi.
  $('flyAircraft').addEventListener('change', e => { const p = e.target.value.startsWith('hg:') && place(byId(e.target.value.slice(3))); if(p) $('flyFrom').value = p.icao; });
  hint(); if($('view-hangar').classList.contains('active')) renderHangar();
}
if(window.__fbAppReady) init(); else window.addEventListener('fb:ready', init, { once: true });
})();
