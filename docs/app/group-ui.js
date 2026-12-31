/* =========================================================
   FlightBrief 2.7 — vol de groupe (Outils, panneau du Briefing et carte)
   Calculs dans group.js, fichier .fbgroup dans share.js. Positions : les amis VATSIM / IVAO de la carte.
   db.groups : vols gardés ; db.groupLive : { id, i, here } du vol suivi.
   ========================================================= */
(function(){
'use strict';
const UI = {};
window.FBGroupUi = UI;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));
const T = s => FBI18N.tr(s);
const ICAO = /^[A-Z][A-Z0-9]{3}$/;
const NET = { vatsim: 'VATSIM', ivao: 'IVAO' };
const list = () => db.groups || [];
const by = id => list().find(g => g.id === id);
const live = () => { const l = db.groupLive, g = l && by(l.id); return g ? { ...l, g } : null; };
const note = o => FBNotice.show({ sound: false, ...o });
const hm = ts => new Date(ts).toLocaleTimeString(FBI18N.locale(), { hour: '2-digit', minute: '2-digit' });
const utc = ts => new Date(ts).toISOString().slice(11, 16) + 'z';
const day = ts => new Date(ts).toLocaleDateString(FBI18N.locale(), { weekday: 'short', day: 'numeric', month: 'short' });
const when = ts => ts ? `${hm(ts)} · ${utc(ts)}` : '';
const mine = p => { const u = db.userProfile || {}; return String(p.network === 'vatsim' ? u.vatsimId : u.ivaoId).trim() === p.id; };
const friends = () => (db.atcMap && db.atcMap.friends) || [];
const isFriend = p => friends().some(f => f.network === p.network && String(f.id) === p.id);
let tel = null, layer = null, editing = null;

/* ---------------- Formulaire ---------------- */
const local = ts => { const d = new Date(ts - new Date(ts).getTimezoneOffset() * 6e4); return d.toISOString().slice(0, 16); };
function row(s){
  const d = document.createElement('div'); d.className = 'gr-row';
  d.innerHTML = `<input type="text" class="gr-pt" maxlength="60" list="grMarks" autocomplete="off" aria-label="Point" placeholder="LFPG">
    <input type="text" class="gr-name" maxlength="40" aria-label="Nom du point" placeholder="Nom (facultatif)"><input type="time" class="gr-time" aria-label="Heure prévue"><button type="button" class="btn small" title="Retirer ce point" aria-label="Retirer ce point">×</button>`;
  if(s){ d.querySelector('.gr-pt').value = s.icao || `${s.lat}, ${s.lon}`; d.querySelector('.gr-name').value = s.name === s.icao ? '' : s.name; if(s.at) d.querySelector('.gr-time').value = local(s.at).slice(11); }
  d.querySelector('button').onclick = () => { if($('grStops').children.length > 2){ d.remove(); first(); } };
  $('grStops').append(d); first();
}
// L'heure du premier point est celle du départ, saisie au-dessus.
const first = () => $('grStops').querySelectorAll('.gr-time').forEach((t, i) => { t.style.visibility = i ? '' : 'hidden'; });
UI.addStop = () => { if($('grStops').children.length >= FBShare.MAX_STOPS) return; row(); $('grStops').lastElementChild.querySelector('input').focus(); };
function fill(g){
  editing = g ? g.id : null;
  $('grName').value = g ? g.name : ''; $('grAircraft').value = g ? g.aircraft : ''; $('grNote').value = g ? g.note : ''; $('grStart').value = g && g.stops[0].at ? local(g.stops[0].at) : '';
  $('grStops').innerHTML = ''; (g ? g.stops : [null, null]).forEach(row);
  $('grMarks').innerHTML = (db.navMarks || []).map(m => `<option value="${esc(m.lat)}, ${esc(m.lon)}">${esc(m.name)}</option>`).join('');
  // Pilotes proposés : soi-même et ses amis. Rien n'est coché d'avance : leur identifiant part dans le fichier.
  const u = db.userProfile || {}, known = [...(g ? g.pilots : [])];
  const offer = [['vatsim', u.vatsimId], ['ivao', u.ivaoId]].filter(x => /^\d{3,9}$/.test(String(x[1] || '').trim())).map(([network, id]) => ({ network, id: String(id).trim(), label: u.firstName || u.twitchHandle || '' })).concat(friends().map(f => ({ network: f.network, id: String(f.id), label: f.label || '' })));
  offer.forEach(p => { if(!known.some(k => k.network === p.network && k.id === p.id)) known.push(p); });
  $('grPilots').innerHTML = known.map(p => `<label class="check-row"><input type="checkbox" data-net="${esc(p.network)}" data-id="${esc(p.id)}" data-label="${esc(p.label)}"${g && g.pilots.some(k => k.network === p.network && k.id === p.id) ? ' checked' : ''}><span data-no-i18n>${esc(p.label || p.id)} <small>${NET[p.network]} ${esc(p.id)}</small></span></label>`).join('')
    || '<div class="hint">Ajoute ton CID VATSIM ou ton VID IVAO dans le Profil, et tes amis dans le Briefing, pour les proposer ici.</div>';
  $('grSubmit').textContent = g ? 'Mettre à jour' : 'Créer le vol de groupe'; $('grMsg').textContent = '';
}
async function readStop(d, i){
  const raw = d.querySelector('.gr-pt').value.trim(), name = d.querySelector('.gr-name').value.trim(), c = FBGroup.coords(raw), up = raw.toUpperCase();
  if(c) return { ...c, icao: '', name: name || `${T('Rendez-vous')} ${i}` };
  if(!ICAO.test(up)) throw new Error(`Point ${i + 1} : écris un code OACI (LFPG) ou des coordonnées (48.8566, 2.3522).`);
  const a = await window.api.lookupAirport(up).catch(() => null);
  if(!a || !Number.isFinite(a.lat)) throw new Error(`Aérodrome ${up} introuvable.`);
  return { lat: a.lat, lon: a.lon, icao: up, name: name || up };
}
UI.save = async () => {
  const rows = [...$('grStops').children], btn = $('grSubmit'), id = editing; $('grMsg').textContent = ''; btn.disabled = true;
  try{
    const stops = []; for(let i = 0; i < rows.length; i++) stops.push(await readStop(rows[i], i));
    const start = $('grStart').value ? new Date($('grStart').value).getTime() : null, hours = rows.slice(1).map(r => r.querySelector('.gr-time').value);
    if(start == null && hours.some(Boolean)) throw new Error("Indique la date et l'heure de départ : les autres heures en dépendent.");
    const at = [start, ...FBGroup.times(start, hours)];
    const g = FBShare.group({ gid: (id && by(id).gid) || Math.random().toString(36).slice(2, 12).padEnd(10, '0'), name: $('grName').value, aircraft: $('grAircraft').value, note: $('grNote').value,
      stops: stops.map((s, i) => ({ ...s, at: at[i] })), pilots: [...$('grPilots').querySelectorAll('input:checked')].map(c => ({ network: c.dataset.net, id: c.dataset.id, label: c.dataset.label })) });
    keep(g); $('grForm').open = false; fill(null);
    note({ kind: 'ok', key: 'group', title: id ? 'Vol de groupe mis à jour' : 'Vol de groupe créé', text: 'Envoie le fichier aux autres pilotes.', ms: 12000, actions: [{ label: 'Créer le fichier', primary: true, fn: () => send(g) }] });
  }catch(e){ $('grMsg').textContent = e.message; } finally { btn.disabled = false; }
};
// Même gid : version plus récente du même vol, elle remplace l'ancienne.
function keep(g){
  const old = list().find(x => x.gid === g.gid), e = { ...g, id: old ? old.id : 'g' + Date.now().toString(36) };
  db.groups = [e, ...list().filter(x => x.gid !== g.gid)].slice(0, 30);
  if(old && db.groupLive && db.groupLive.id === old.id && JSON.stringify(old.stops.map(s => [s.lat, s.lon])) !== JSON.stringify(e.stops.map(s => [s.lat, s.lon]))) db.groupLive = { id: old.id, i: 0, here: false };
  queueSaveDb(); draw(); return e;
}
const send = g => FBShareUi.save(FBShare.slug('groupe', g.name || g.stops[0].name) + '.fbgroup', FBShare.groupFile(g), 'Vol de groupe prêt à partager');

/* ---------------- Liste et fichier reçu ---------------- */
const stopsHtml = g => `<table class="phase-table"><thead><tr><th>Point</th><th>Type</th><th>Heure prévue</th></tr></thead><tbody>${g.stops.map((s, i) => `<tr><td data-no-i18n>${esc(s.name)}${s.icao && s.icao !== s.name ? ` <small>${esc(s.icao)}</small>` : ''}</td><td>${!i ? 'Départ' : !s.icao ? 'Rendez-vous en vol' : i === g.stops.length - 1 ? 'Arrivée' : 'Étape'}</td><td data-no-i18n>${esc(when(s.at)) || '—'}</td></tr>`).join('')}</tbody></table>`;
const body = g => `<div class="hint"><span data-no-i18n>${esc([g.stops[0].at ? day(g.stops[0].at) : '', Math.round(FBGroup.total(g.stops)) + ' NM', g.aircraft].filter(Boolean).join(' · '))}</span></div>${stopsHtml(g)}${g.note ? `<div class="hint" data-no-i18n>${esc(g.note)}</div>` : ''}
  ${g.pilots.length ? `<div class="hint"><span>Pilotes :</span> <span data-no-i18n>${g.pilots.map(p => `${esc(p.label || p.id)} (${NET[p.network]} ${esc(p.id)})`).join(', ')}</span></div>` : ''}`;
const title = g => g.name || `${g.stops[0].name} → ${g.stops[g.stops.length - 1].name}`;
UI.preview = g => {
  const old = list().find(x => x.gid === g.gid), others = g.pilots.filter(p => !mine(p) && !isFriend(p));
  FBShareUi.show('Vol de groupe', `<p><b data-no-i18n>${esc(title(g))}</b></p>${body(g)}
    ${old ? '<div class="ops-line warn"><span>Tu as déjà ce vol : cette version remplacera la tienne.</span></div>' : ''}
    ${others.length ? `<label class="check-row"><input type="checkbox" id="grFriends" checked><span>Ajouter à mes amis les pilotes que je n'ai pas encore (${others.length}), pour les voir sur la carte</span></label>` : ''}
    <div class="btn-row"><button class="btn primary" id="grTake">${old ? 'Mettre à jour' : 'Garder et suivre ce vol'}</button></div>`);
  $('grTake').onclick = () => {
    const add = $('grFriends') && $('grFriends').checked ? others : [], e = keep(g);
    if(add.length){ FBv15.friendsToggle('friendsOn', true); db.atcMap.friends.push(...add.slice(0, Math.max(0, 50 - db.atcMap.friends.length)).map(p => ({ ...p }))); }
    FBShareUi.close(); UI.follow(e.id);
  };
};
UI.send = id => by(id) && send(by(id));
UI.edit = id => { fill(by(id)); $('grForm').open = true; $('grName').focus(); $('grForm').scrollIntoView({ block: 'center' }); };
UI.remove = id => {
  const old = list(), l = db.groupLive; db.groups = old.filter(g => g.id !== id); if(l && l.id === id) delete db.groupLive; if(editing === id) fill(null); queueSaveDb(); draw();
  note({ kind: 'info', key: 'group', title: 'Vol de groupe retiré', actions: [{ label: 'Rétablir', fn: () => { db.groups = old; if(l) db.groupLive = l; queueSaveDb(); draw(); } }] });
};
UI.follow = id => { db.groupLive = { id, i: 0, here: false }; queueSaveDb(); switchView('briefing'); draw(); FBv15.refreshFriends(); $('groupPanel').scrollIntoView({ block: 'center' }); };
UI.stop = () => { delete db.groupLive; queueSaveDb(); draw(); };
UI.move = d => { const l = live(); if(!l) return; db.groupLive = { id: l.id, i: Math.max(0, Math.min(l.g.stops.length - 1, l.i + d)), here: false }; queueSaveDb(); draw(); };
UI.prepare = () => {
  const l = live(), leg = l && FBGroup.leg(l.g.stops, l.i); if(!leg) return;
  const set = (k, v) => { $(k).value = v; $(k).dispatchEvent(new Event('input', { bubbles: true })); };
  // Repères du journal VFR : posés seulement si ce trajet n'en a pas déjà.
  const k = `${leg.dep}-${leg.arr}`; if(leg.via.length && !(db.navRoutes || {})[k]) db.navRoutes = { ...(db.navRoutes || {}), [k]: leg.via.map(s => ({ name: s.name, lat: s.lat, lon: s.lon })) };
  if(leg.dep) set('depIcao', leg.dep); set('arrIcao', leg.arr); queueSaveDb();
  note({ kind: 'ok', key: 'group', title: 'Étape préparée', text: `${leg.dep || '----'} → ${leg.arr}`, ms: 5000 });
};
function drawList(){
  const on = db.groupLive && db.groupLive.id;
  $('grList').innerHTML = list().map(g => `<div class="tr-item"><div class="tr-head"><b data-no-i18n>${esc(title(g))}</b>${g.id === on ? '<span>Suivi</span>' : ''}</div>${body(g)}
    <div class="btn-row"><button class="btn small primary" onclick="FBGroupUi.follow('${esc(g.id)}')">Suivre ce vol</button><button class="btn small" onclick="FBGroupUi.send('${esc(g.id)}')">Créer le fichier</button><button class="btn small" onclick="FBGroupUi.edit('${esc(g.id)}')">Modifier</button><button class="btn small" onclick="FBGroupUi.remove('${esc(g.id)}')">Retirer</button></div></div>`).join('') || '<div class="hint">Aucun vol de groupe pour le moment.</div>';
}

/* ---------------- Suivi dans le Briefing ---------------- */
function lateText(m){ return m == null ? '' : m > 2 ? `${m} min de retard` : m < -2 ? `${-m} min d'avance` : 'À l\'heure'; }
function line(name, p, stop, now, none = 'Hors ligne'){
  if(!p) return `<tr><td data-no-i18n>${esc(name)}</td><td>—</td><td>${none}</td><td></td></tr>`;
  const s = FBGroup.pilot(p, stop, now);
  return `<tr><td data-no-i18n>${esc(name)}</td><td data-no-i18n>${s.nm < 10 ? s.nm.toFixed(1) : Math.round(s.nm)} NM</td><td>${s.state === 'here' ? 'Sur place' : s.eta ? `<span data-no-i18n>${hm(s.eta)}</span>` : 'Au sol ou trop lent'}</td><td>${lateText(s.late)}</td></tr>`;
}
let sig = '';
function drawLive(){
  const l = live(); $('groupPanel').classList.toggle('hidden', !l); if(!l){ sig = ''; return; }
  const { g, i } = l, stop = g.stops[i], now = Date.now(), left = stop.at ? Math.round((stop.at - now) / 6e4) : null, F = FBv15.friendsState();
  const me = tel && tel.lat != null ? tel : null, on = new Map(F.pilots.map(p => [p.network + ':' + p.id, p])), rows = [];
  if(window.tracker && !window.FB_ONLINE) rows.push(line(T('Moi'), me, stop, now, 'Suivi non lancé'));
  // Une ligne par personne : un même nom peut avoir un compte VATSIM et un compte IVAO.
  const people = new Map();
  g.pilots.filter(p => !mine(p)).forEach(p => { const k = p.label || p.id, at = on.get(p.network + ':' + p.id); if(at || !people.has(k)) people.set(k, at); });
  people.forEach((p, name) => rows.push(line(name, p, stop, now)));
  const old = F.at && now - F.at > 18e4 ? Math.round((now - F.at) / 6e4) : 0;
  const html = `<div class="ops-line"><b>${i ? 'Prochain rendez-vous' : 'Point de départ'}</b><span><span data-no-i18n>${esc(stop.name)}${stop.at ? ' · ' + esc(when(stop.at)) : ''}</span>${left != null ? ` <small>${left > 0 ? `dans ${left >= 60 ? minToHhmm(left) : left + ' min'}` : left < 0 ? 'heure passée' : 'maintenant'}</small>` : ''}</span></div>
    ${rows.length ? `<table class="phase-table"><thead><tr><th>Pilote</th><th>Distance</th><th>Arrivée estimée</th><th>Écart</th></tr></thead><tbody>${rows.join('')}</tbody></table>` : '<div class="hint">Aucun pilote dans ce vol. Coche-les en modifiant le vol de groupe.</div>'}
    ${!F.on ? '<div class="hint">Les amis sont masqués sur la carte : réactive-les pour voir leur position.</div>' : g.pilots.some(p => !mine(p) && !isFriend(p)) ? '<div class="hint">Un pilote de ce vol n\'est pas dans tes amis : il restera affiché hors ligne.</div>' : ''}${old ? `<div class="hint">Positions reçues il y a ${old} min.</div>` : ''}`;
  if(html !== sig){ sig = html; $('groupBody').innerHTML = html; }
  $('groupTitle').textContent = title(g); $('grPrev').disabled = !i; $('grNext').disabled = i === g.stops.length - 1; $('grPrep').disabled = !FBGroup.leg(g.stops, i);
}
function drawMap(){
  if(typeof trackMap === 'undefined' || !trackMap) return;
  if(!layer) layer = L.layerGroup().addTo(trackMap);
  layer.clearLayers(); const l = live(); if(!l) return;
  L.polyline(l.g.stops.map(s => [s.lat, s.lon]), { color: '#c79bff', weight: 2, dashArray: '4 7', interactive: false }).addTo(layer);
  l.g.stops.forEach((s, i) => L.marker([s.lat, s.lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'nav-pt gr-mk' + (i === l.i ? ' on' : ''), iconSize: null, html: `<i></i><b data-no-i18n>${esc(s.name)}${s.at ? ' ' + esc(hm(s.at)) : ''}</b>` }) }).addTo(layer));
}
function draw(){ drawList(); drawLive(); drawMap(); }
UI.draw = drawLive;
function onTel(t){
  tel = t; const l = live(); if(!l || t.lat == null) return;
  const n = FBGroup.advance(l, l.g.stops, t);
  if(n.i !== l.i || n.here !== !!l.here){ db.groupLive = { id: l.id, ...n }; queueSaveDb(); if(n.i !== l.i) drawMap(); drawLive(); }
}

function init(){
  fill(null); draw();
  document.querySelector('.tabs [data-view="briefing"]').addEventListener('click', () => { drawLive(); drawMap(); });
  document.querySelector('.tabs [data-view="tools"]').addEventListener('click', () => { if(!$('grForm').open) fill(null); });
  window.addEventListener('fb:friends', drawLive);
  if(window.tracker){ window.tracker.onTelemetry(onTel); window.tracker.onStatus && window.tracker.onStatus(s => { if(s && s.connected === false) tel = null; }); }
  setInterval(() => { if(!document.hidden && db.groupLive) drawLive(); }, 5000);
}
if(window.__fbAppReady) init(); else window.addEventListener('fb:ready', init, { once: true });
})();
