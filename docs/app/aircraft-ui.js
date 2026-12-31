/* =========================================================
   FlightBrief 2.7 — profil d'avion : fiche du hangar et avion en cours
   Règles dans aircraft-profile.js.
   ========================================================= */
(function(){
'use strict';
const UI = {};
window.FBAircraftUi = UI;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));

/* ---------------- Avion en cours ---------------- */
let title = '', key = null, cur = null, applied;
const text = () => [$('aircraft').value.trim(), title];
// Même règle que le logbook : le vol et le profil désignent toujours le même avion.
function current(){
  const k = text().join('|') + '|' + (db.hangar || []).length;
  if(k !== key){ key = k; cur = FBShared.suggestHangarAircraft(db.hangar, ...text()); }
  return cur;
}
UI.current = current;
UI.profile = () => { const a = current(); return a ? FBAircraft.clean(a.profile) : null; };
UI.telemetry = t => FBAircraft.telemetry(t, UI.profile());
UI.units = () => (UI.profile() || {}).units || FBShared.getUnits().fuel;
function apply(){
  if(!text().some(Boolean)) return line();
  const a = current(), id = a ? a.id : null;
  if(id !== applied){
    applied = id;
    const cp = db.copilot || (db.copilot = {}), v = FBAircraft.approachSpeed(cp, a);
    if(v.vapp !== (cp.vapp || 0) || v.vappFrom !== (cp.vappFrom || '')){
      Object.assign(cp, v); $('cpVapp').value = v.vapp || ''; if($('opsVapp')) $('opsVapp').value = v.vapp || '';
      queueSaveDb();
    }
  }
  line();
}
UI.changed = () => { key = null; applied = undefined; apply(); };
// Rappel dans le panneau du copilote.
function line(){
  const a = current(), p = UI.profile(), any = text().some(Boolean), box = $('cpProfile');
  box.classList.toggle('hidden', !any);
  const html = !any ? '' : !a ? '<span>Cet avion n\'a pas de fiche dans ton Hangar.</span><button type="button" class="btn small" onclick="FBAircraftUi.create()">Créer sa fiche</button>'
    : `<span>${p ? esc(`Profil utilisé : ${a.name}`) : esc(`${a.name} n'a pas encore de profil.`)}${p && p.mute.length ? ` <small>${esc(`Annonces laissées à l'avion : ${p.mute.length}`)}</small>` : ''}</span><button type="button" class="btn small" onclick="FBAircraftUi.edit()">${p ? 'Modifier' : 'Créer son profil'}</button>`;
  if(box._html !== html){ box._html = html; box.innerHTML = html; }
}
UI.edit = () => { const a = current(); if(!a) return; openHangarForm(a.id); $('hgProfile').open = true; };
UI.create = () => { openHangarForm(); $('hgName').value = title || $('aircraft').value.trim(); $('hgProfile').open = true; };

/* ---------------- Formulaire du hangar ---------------- */
const boxes = name => [...document.querySelectorAll(`#hgProfile input[name="${name}"]`)];
UI.fill = p => {
  p = FBAircraft.clean(p) || {};
  $('hgUnits').value = p.units || ''; $('hgVapp').value = p.vapp || ''; $('hgFixed').checked = !!p.fixedGear; $('hgNotes').value = p.notes || '';
  ['mute', 'ignore'].forEach(n => boxes('hg_' + n).forEach(b => { b.checked = (p[n] || []).includes(b.value); }));
  $('hgProfile').open = false;
};
UI.read = () => {
  const on = n => boxes('hg_' + n).filter(b => b.checked).map(b => b.value);
  return FBAircraft.clean({ units: $('hgUnits').value, vapp: $('hgVapp').value, fixedGear: $('hgFixed').checked, notes: $('hgNotes').value, mute: on('mute'), ignore: on('ignore') });
};
UI.template = i => {
  const m = FBAircraft.TEMPLATES[i];
  if(!$('hgName').value.trim() || FBAircraft.TEMPLATES.some(x => FBI18N.tr(x.label) === $('hgName').value)) $('hgName').value = FBI18N.tr(m.label);
  $('hgType').value = m.icaoType; $('hgCategory').value = m.category; $('hgUnits').value = m.units; $('hgFixed').checked = !!m.fixedGear;
  $('hgProfile').open = true;
};
UI.muteCockpit = () => boxes('hg_mute').forEach(b => { if(FBAircraft.COCKPIT.includes(b.value)) b.checked = true; });
UI.listen = i => FBv17.speak(FBAircraft.MUTES[i][3], true);
UI.showTemplates = v => $('hgTemplates').classList.toggle('hidden', !v);
// Résumé dans la fiche d'un avion.
UI.summary = a => {
  const p = FBAircraft.clean(a.profile), names = (list, keys) => list.filter(x => keys.includes(x[0])).map(x => esc(x[1])).join(' · '), row = (k, v) => v ? `<div class="ops-line"><b>${k}</b><span>${v}</span></div>` : '';
  return '<h4 class="modal-subhead">Profil de vol</h4>' + (!p ? '<div class="hint">Aucun profil. Avec « Modifier », indique ses unités, sa vitesse d\'approche et les annonces qu\'il fait déjà.</div>'
    : row('Carburant en', p.units) + row('Vitesse d\'approche', p.vapp ? `${p.vapp} kt` : '') + row('Train', p.fixedGear ? 'Fixe' : '')
      + row('Annonces laissées à l\'avion', names(FBAircraft.MUTES, p.mute)) + row('États non utilisés', names(FBAircraft.IGNORES, p.ignore)) + row('Notes', p.notes ? `<span data-no-i18n>${esc(p.notes)}</span>` : ''));
};

function init(){
  $('hgTemplates').insertAdjacentHTML('beforeend', FBAircraft.TEMPLATES.map((m, i) => `<button type="button" class="btn small" onclick="FBAircraftUi.template(${i})">${esc(m.label)}</button>`).join(''));
  $('hgMutes').innerHTML = FBAircraft.MUTES.map(([k, t, d], i) => `<div class="cp-group"><input type="checkbox" id="hgMute_${k}" name="hg_mute" value="${k}"><label for="hgMute_${k}"><b>${esc(t)}</b><small>${esc(d)}</small></label><button type="button" class="icon-btn" aria-label="Écouter cette annonce" title="Écouter cette annonce" onclick="FBAircraftUi.listen(${i})">▶</button></div>`).join('');
  $('hgIgnores').innerHTML = FBAircraft.IGNORES.map(([k, t]) => `<label class="check-row"><input type="checkbox" name="hg_ignore" value="${k}"> ${esc(t)}</label>`).join('');
  $('cpVapp').addEventListener('change', () => { if(db.copilot) db.copilot.vappFrom = ''; });
  $('aircraft').addEventListener('input', debounce(apply, 600));
  const base = window.render; let seen = ''; // champ rempli par un import ou le hangar
  window.render = function(){ const r = base.apply(this, arguments), v = $('aircraft').value; if(v !== seen){ seen = v; apply(); } return r; };
  if(window.tracker){
    tracker.onTelemetry(t => { if((t.title || '') !== title){ title = t.title || ''; apply(); } });
    tracker.onStatus(d => { if(!d.connected && !d.suspended){ title = ''; line(); } });
    tracker.onFlightEnd(() => { applied = undefined; }); // au prochain vol, on repart du profil
  }
  apply();
}
if(window.__fbAppReady) init(); else window.addEventListener('fb:ready', init, { once: true });
})();
