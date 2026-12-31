(function(){
'use strict';
const FBv15 = window.FBv15;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));

/* =========================================================
   5. ATC EN LIGNE (VATSIM + IVAO) — carte du Briefing + liste
   ========================================================= */
let atcTimer = null, atcData = null, atcLayer = null, atcBusy = false;
// Étiquettes et badges ATC (éléments HTML) : seuls ceux proches de la vue, et à un niveau de zoom
// où ils sont lisibles, sont posés sur la carte. Dézoomé, les terrains contrôlés deviennent de
// simples points dessinés sur le canvas. Avant, des centaines de badges du monde entier étaient
// recalculés à chaque image du zoom : c'était la principale cause de saccades de la carte.
const ATC_BADGE_MIN_ZOOM = 5, ATC_LABEL_MIN_ZOOM = 4;
FBv15.stationsAt = icao => atcStations().filter(s => s.ap && s.ap.icao === icao); // v2.6 : fiche arrivée
let atcMarkers = [], atcMarkerLayer = null, atcDotLayer = null, atcSig = '', atcPendingRender = false;
const NET = { vatsim: { label: 'VATSIM', color: '#3ee0a8' }, ivao: { label: 'IVAO', color: '#5b93ff' } };
const FAC_ORDER = { ATIS: 0, DEL: 1, GND: 2, TWR: 3, DEP: 4, APP: 5, CTR: 6, FSS: 7 };
const FAC_LETTER = { ATIS: 'i', DEL: 'D', GND: 'G', TWR: 'T', APP: 'A', DEP: 'A' };
const APP_RADIUS_NM = 35;
function atcCfg(){
  db.atcMap = Object.assign({ vatsim: true, ivao: true, map: true, friendsOn: true, viewers: true, friends: [] }, db.atcMap || {});
  return db.atcMap;
}
function atcStations(){
  const c = atcCfg(), out = [];
  ['vatsim', 'ivao'].forEach(n => { const d = atcData && atcData[n]; if(c[n] && d && d.ok) out.push(...d.stations); });
  return out;
}
function atcSince(iso){
  if(!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  return m >= 60 ? `${Math.floor(m/60)} h ${String(m%60).padStart(2,'0')}` : `${m} min`;
}
function atcRow(c){
  const txt = (c.text || '').trim();
  return `<div class="atc-row">
    <span class="atc-fac f-${esc(c.facility)}">${esc(c.facility)}${c.atisCode ? ' ' + esc(c.atisCode) : ''}</span>
    <span class="atc-cs"><i class="net-dot" style="background:${NET[c.network].color}" title="${NET[c.network].label}"></i>${esc(c.callsign)}</span>
    <span class="atc-freq">${esc(c.frequency)}</span>
    <span class="atc-name">${esc(c.name || c.sector || NET[c.network].label)}</span>
    <span class="atc-since">${esc(atcSince(c.logonTime))}</span>
    ${txt ? `<div class="atc-txt">${esc(txt)}</div>` : ''}
  </div>`;
}
const sortStations = (a, b) => (FAC_ORDER[a.facility] ?? 9) - (FAC_ORDER[b.facility] ?? 9) || a.callsign.localeCompare(b.callsign);

/* ---- carte ---- */
function ensureAtcLayer(){
  if(atcLayer || typeof trackMap === 'undefined' || !trackMap) return atcLayer;
  // Panneaux dédiés : secteurs sous le tracé du vol, badges d'aéroport sous l'avion.
  trackMap.createPane('atcSectors').style.zIndex = 350;
  trackMap.createPane('atcLabels').style.zIndex = 450;
  trackMap.createPane('atcAirports').style.zIndex = 590;
  trackMap.getPane('atcLabels').style.pointerEvents = 'none';
  atcLayer = L.layerGroup().addTo(trackMap);
  atcMarkerLayer = L.layerGroup().addTo(trackMap);
  atcDotLayer = L.layerGroup();
  trackMap.on('moveend', cullAtcMarkers);
  // Données ATC arrivées pendant un zoom : on redessine à la fin de l'animation, pas au milieu.
  trackMap.on('zoomend', () => { if(atcPendingRender){ atcPendingRender = false; renderAtcMap(); } });
  return atcLayer;
}
function popupHtml(list, title){
  return `<div class="atc-pop"><div class="atc-pop-h">${title}</div>${list.slice().sort(sortStations).map(atcRow).join('')}</div>`;
}
function cullAtcMarkers(){
  if(!atcMarkerLayer || !trackMap) return;
  const z = trackMap.getZoom(), b = trackMap.getBounds().pad(0.25);
  atcMarkers.forEach(m => {
    const show = z >= m._fbMinZoom && b.contains(m.getLatLng());
    if(show !== atcMarkerLayer.hasLayer(m)) show ? atcMarkerLayer.addLayer(m) : atcMarkerLayer.removeLayer(m);
  });
  const dots = z < ATC_BADGE_MIN_ZOOM;
  if(dots !== trackMap.hasLayer(atcDotLayer)) dots ? atcDotLayer.addTo(trackMap) : trackMap.removeLayer(atcDotLayer);
}
function renderAtcMap(){
  if(!ensureAtcLayer()) return;
  if(trackMap._animatingZoom){ atcPendingRender = true; return; }
  const c = atcCfg();
  renderAtcMapChips();
  const st = c.map ? atcStations() : [];
  // Rien n'a changé depuis le dernier rafraîchissement (45 s) : on ne reconstruit pas la carte.
  const sig = c.map + '|' + st.map(s => s.network + s.callsign + s.frequency + s.facility).join(',');
  if(sig === atcSig) return;
  atcSig = sig;
  atcLayer.clearLayers(); atcMarkerLayer.clearLayers(); atcDotLayer.clearLayers(); atcMarkers = [];
  if(!c.map) return;
  // Centres / FSS : contours de secteur (ou point si le réseau ne donne pas de contour).
  st.filter(s => s.facility === 'CTR' || s.facility === 'FSS').forEach(s => {
    const col = NET[s.network].color;
    const tip = `<b>${esc(s.callsign)}</b> · ${esc(s.frequency)}${s.sector || s.name ? '<br>' + esc(s.sector || s.name) : ''}`;
    if(s.poly){
      L.polygon(s.poly, { pane: 'atcSectors', color: col, weight: 1.3, opacity: .75, fillColor: col, fillOpacity: .07, smoothFactor: 1.5 })
        .bindTooltip(tip, { sticky: true, className: 'atc-tip' }).bindPopup(popupHtml([s], NET[s.network].label), { className: 'atc-popup', maxWidth: 420 }).addTo(atcLayer);
    }
    const at = s.pos || (s.poly ? centroid(s.poly[0]) : null);
    if(at){
      const lbl = L.marker(at, { pane: 'atcLabels', interactive: false, icon: L.divIcon({ className: 'atc-ctr-label', iconSize: null,
        html: `<span style="--net:${col}">${esc(s.callsign.replace(/_(CTR|FSS)$/, ''))}<b>${esc(s.frequency)}</b></span>` }) });
      lbl._fbMinZoom = ATC_LABEL_MIN_ZOOM; atcMarkers.push(lbl);
      if(!s.poly) L.circleMarker(at, { pane: 'atcSectors', radius: 5, color: col, weight: 2, fillOpacity: .3 }).bindTooltip(tip, { className: 'atc-tip' }).bindPopup(popupHtml([s], NET[s.network].label), { className: 'atc-popup', maxWidth: 420 }).addTo(atcLayer);
    }
  });
  // Approches : cercle de ~35 NM autour du terrain.
  const appDone = new Set();
  st.filter(s => (s.facility === 'APP' || s.facility === 'DEP') && s.ap).forEach(s => {
    const k = s.network + s.ap.icao;
    if(appDone.has(k)) return; appDone.add(k);
    L.circle([s.ap.lat, s.ap.lon], { pane: 'atcSectors', radius: APP_RADIUS_NM * 1852, color: NET[s.network].color, weight: 1.2, opacity: .7, dashArray: '5 6', fillColor: '#54d6e8', fillOpacity: .05, interactive: false }).addTo(atcLayer);
  });
  // Aéroports : un badge par réseau avec les positions ouvertes (i D G T A).
  const groups = new Map();
  st.filter(s => s.ap && FAC_LETTER[s.facility]).forEach(s => {
    const k = s.network + '|' + s.ap.icao;
    if(!groups.has(k)) groups.set(k, { net: s.network, ap: s.ap, list: [] });
    groups.get(k).list.push(s);
  });
  const both = new Set();
  groups.forEach(g => { if(groups.has('vatsim|' + g.ap.icao) && groups.has('ivao|' + g.ap.icao)) both.add(g.ap.icao); });
  groups.forEach(g => {
    const facs = [...new Set(g.list.map(s => s.facility === 'DEP' ? 'APP' : s.facility))].sort((a, b) => FAC_ORDER[a] - FAC_ORDER[b]);
    const offset = both.has(g.ap.icao) && g.net === 'ivao' ? 24 : 0; // 2 réseaux : badges empilés au-dessus du terrain
    const pop = () => popupHtml(g.list, `${esc(g.ap.icao)} · ${NET[g.net].label}`);
    const tip = `<b>${esc(g.ap.icao)}</b><br>` + g.list.sort(sortStations).map(s => `${esc(s.callsign)} ${esc(s.frequency)}`).join('<br>');
    const badge = L.marker([g.ap.lat, g.ap.lon], { pane: 'atcAirports', zIndexOffset: -100, icon: L.divIcon({ className: 'atc-ap-badge-wrap', iconSize: null, iconAnchor: [0, offset],
      html: `<div class="atc-ap-badge" style="--net:${NET[g.net].color}"><b>${esc(g.ap.icao)}</b>${facs.map(f => `<span class="f-${f}">${FAC_LETTER[f]}</span>`).join('')}</div>` }) })
      .bindPopup(pop, { className: 'atc-popup', maxWidth: 440 })
      .bindTooltip(tip, { className: 'atc-tip', direction: 'top', offset: [0, -14] });
    badge._fbMinZoom = ATC_BADGE_MIN_ZOOM; atcMarkers.push(badge);
    // Version dézoomée : un point coloré sur le canvas (survol et clic identiques).
    L.circleMarker([g.ap.lat, g.ap.lon], { pane: 'atcSectors', radius: 3.5, color: NET[g.net].color, weight: 1.5, fillColor: NET[g.net].color, fillOpacity: .85 })
      .bindPopup(pop, { className: 'atc-popup', maxWidth: 440 })
      .bindTooltip(tip, { className: 'atc-tip', direction: 'top', offset: [0, -4] })
      .addTo(atcDotLayer);
  });
  cullAtcMarkers();
}
function centroid(ring){
  let la = 0, lo = 0; ring.forEach(p => { la += p[0]; lo += p[1]; });
  return [la / ring.length, lo / ring.length];
}
function renderAtcMapChips(){
  const box = $('atcMapChips');
  if(!box) return;
  const c = atcCfg();
  const count = n => { const d = atcData && atcData[n]; return d && d.ok ? d.stations.filter(s => s.facility !== 'ATIS').length : null; };
  box.innerHTML = `<button class="atc-chip ${c.map ? 'on' : ''}" onclick="FBv15.atcToggle('map')" title="Afficher les contrôleurs sur la carte">📡 ATC</button>`
    + ['vatsim', 'ivao'].map(n => { const k = count(n); const err = atcData && atcData[n] && !atcData[n].ok;
      return `<button class="atc-chip net ${c[n] ? 'on' : ''}" style="--net:${NET[n].color}" onclick="FBv15.atcToggle('${n}')" title="${err ? esc(NET[n].label + ' injoignable : ' + atcData[n].error) : 'Afficher / masquer ' + NET[n].label}"><i></i>${NET[n].label}${c[n] && k != null ? ` <small>${k}</small>` : ''}${err && c[n] ? ' ⚠' : ''}</button>`; }).join('')
    + `<button class="atc-chip ${c.friendsOn ? 'on' : ''}" onclick="FBv15.friendsToggle('friendsOn')" title="Afficher les amis et les viewers en ligne (en vol ou en tant que contrôleurs)">👥 Amis${c.friendsOn && (friendsOnline.length + friendsAtc.length) ? ` <small>${friendsOnline.length + friendsAtc.length}</small>` : ''}</button>`
    + (window.FBv21 && FBv21.eventsMapOn ? (() => { const on = FBv21.eventsMapOn(), n = FBv21.eventsMapCount(); return `<button class="atc-chip ${on ? 'on' : ''}" onclick="FBv21.eventsToggleMap()" title="Terrains avec un event VATSIM ou IVAO (en cours ou à venir) — détail dans l'onglet Outils">🎉 Events${on && n ? ` <small>${n}</small>` : ''}</button>`; })() : '')
    + `<button class="atc-chip atc-help" onclick="FBv15.toggleAtcLegend()" title="Légende">?</button>`;
}
FBv15.renderAtcChips = () => renderAtcMapChips();
FBv15.atcToggle = function(k){
  const c = atcCfg();
  c[k] = !c[k];
  queueSaveDb();
  renderAtcMapChips();
  if((k === 'vatsim' || k === 'ivao') && c[k]) FBv15.refreshAtc(false);
  else { renderAtcMap(); renderAtc(); }
};

/* ---- liste (panneau sous la carte) ---- */
function renderAtc(){
  const box = $('atcAirports');
  if(!box) return;
  const c = atcCfg();
  if(!c.vatsim && !c.ivao){ box.innerHTML = '<div class="hint">Active VATSIM et/ou IVAO sur la carte pour voir les contrôleurs en ligne.</div>'; $('atcUpdated').textContent = ''; return; }
  if(!atcData){ box.innerHTML = '<div class="hint">Chargement…</div>'; return; }
  const errs = ['vatsim','ivao'].filter(n => c[n] && atcData[n] && !atcData[n].ok).map(n => `${NET[n].label} injoignable (${esc(atcData[n].error || 'hors ligne ?')})`);
  const all = atcStations();
  const dep = (el('depIcao').value || '').trim().toUpperCase(), arr = (el('arrIcao').value || '').trim().toUpperCase();
  const section = (icao, label) => {
    if(!icao) return '';
    const list = all.filter(s => s.ap && s.ap.icao === icao).sort((a, b) => a.network.localeCompare(b.network) * 10 + sortStations(a, b));
    return `<div class="atc-ap"><div class="atc-ap-head"><b>${esc(icao)}</b><span>${label}</span><span class="atc-n ${list.length ? 'on' : ''}">${list.length ? list.length + ' en ligne' : 'aucun contrôleur'}</span></div>
      ${list.map(atcRow).join('')}</div>`;
  };
  box.innerHTML = (errs.length ? `<div class="status-msg err" style="margin:0 0 8px;">${errs.join(' · ')}</div>` : '')
    + ((dep || arr) ? section(dep, 'Départ') + (arr && arr !== dep ? section(arr, 'Arrivée') : '')
      : '<div class="hint">Renseigne le départ et l\'arrivée du vol pour voir les contrôleurs de tes aéroports.</div>');
  const parts = ['vatsim','ivao'].filter(n => c[n] && atcData[n] && atcData[n].ok).map(n => `${NET[n].label} ${atcData[n].stations.filter(s => s.facility !== 'ATIS').length}${atcData[n].stale ? ' ⚠' : ''}`);
  $('atcUpdated').textContent = parts.join(' · ') + ' · ' + new Date().toLocaleTimeString(FBI18N.locale(), { hour:'2-digit', minute:'2-digit' });
  $('atcAllCount').textContent = `(${all.filter(s => s.facility !== 'ATIS').length})`;
  renderAtcAll();
}
function renderAtcAll(){
  if(!atcData || !$('atcAllDetails').open) return;
  const q = ($('atcSearch').value || '').trim().toUpperCase();
  const list = atcStations().filter(c => c.facility !== 'ATIS' && (!q || c.callsign.includes(q) || (c.name || '').toUpperCase().includes(q) || c.frequency.includes(q) || NET[c.network].label.includes(q)))
    .sort((a, b) => a.callsign.localeCompare(b.callsign));
  $('atcAllList').innerHTML = list.slice(0, 300).map(atcRow).join('') + (list.length > 300 ? `<div class="hint">… ${list.length - 300} autres, affine le filtre.</div>` : '') || '<div class="hint">Aucun résultat.</div>';
}
FBv15.refreshAtc = async function(force){
  if(!window.atc || atcBusy) return;
  const c = atcCfg();
  if(!c.vatsim && !c.ivao){ atcData = null; renderAtc(); renderAtcMap(); return; }
  atcBusy = true;
  if(!atcData) renderAtc();
  try{ atcData = await window.atc.get({ networks: { vatsim: c.vatsim, ivao: c.ivao }, force: !!force }); }
  catch(e){ atcData = { vatsim: { ok: false, error: e.message, stations: [] }, ivao: { ok: false, error: e.message, stations: [] } }; }
  atcBusy = false;
  renderAtc();
  renderAtcMap();
};
/* ---- v1.9 — amis sur la carte (CID VATSIM / VID IVAO, et viewers inscrits avec !vatsim / !ivao) ---- */
let friendsOnline = [], friendsAtc = [], friendLayer = null, friendsBusy = false, friendsAt = 0;
FBv15.friendsState = () => ({ pilots: friendsOnline, at: friendsAt, on: atcCfg().friendsOn }); // vol de groupe
// v2.1 — couleur choisie par l'utilisateur pour un ami (sinon couleur du réseau).
function friendCfgOf(network, id){ const c = atcCfg(); return (c.friends || []).find(f => f.network === network && String(f.id) === String(id)) || null; }
function friendColor(p){ const f = friendCfgOf(p.network, p.id); return (f && /^#[0-9a-f]{6}$/i.test(f.color || '')) ? f.color : NET[p.network].color; }
const FR_ATC_FAC = { DEL: 'D', GND: 'G', TWR: 'T', APP: 'A', DEP: 'A', CTR: 'C', FSS: 'F', ATIS: 'i' };
function friendAtcPopup(a){
  return `<div class="atc-pop"><div class="atc-pop-h">${esc(a.label || a.callsign)} · ${NET[a.network].label} · ATC</div>
    <div class="fr-pop"><b>${esc(a.callsign)}</b> · ${esc(a.frequency || '—')}${a.sector ? '<br>' + esc(a.sector) : ''}${a.logonTime ? '<br>En ligne depuis ' + esc(atcSince(a.logonTime)) : ''}</div></div>`;
}
const FR_PLANE = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 2c.8 0 1.3.8 1.3 1.8v5.4l7.7 4.6v2.1l-7.7-2.3v4.6l2.2 1.7v1.7L12 20.6l-3.5 1v-1.7l2.2-1.7v-4.6l-7.7 2.3v-2.1l7.7-4.6V3.8C10.7 2.8 11.2 2 12 2z"/></svg>';
function ensureFriendLayer(){
  if(friendLayer || !ensureAtcLayer()) return friendLayer;
  friendLayer = L.layerGroup().addTo(trackMap);
  return friendLayer;
}
function friendFl(p){ return p.altFt == null ? '—' : p.altFt >= 10000 ? 'FL' + String(Math.round(p.altFt / 100)).padStart(3, '0') : nfmt(Math.round(p.altFt)) + ' ft'; }
function nfmt(n){ return Number(n).toLocaleString(FBI18N.locale()); }
function friendPopup(p){
  return `<div class="atc-pop"><div class="atc-pop-h">${esc(p.label || p.callsign)} · ${NET[p.network].label}${p.viewer ? ' · viewer' : ''}</div>
    <div class="fr-pop"><b>${esc(p.callsign)}</b>${p.aircraft ? ' · ' + esc(p.aircraft) : ''}<br>${esc(p.dep || '????')} → ${esc(p.arr || '????')}<br>${esc(friendFl(p))} · ${p.gsKt != null ? esc(p.gsKt) + ' kt' : '—'}</div></div>`;
}
function renderFriends(){
  const c = atcCfg();
  if(ensureFriendLayer()){
    friendLayer.clearLayers();
    if(c.friendsOn) friendsOnline.forEach(p => {
      L.marker([p.lat, p.lon], { pane: 'atcAirports', zIndexOffset: 500, keyboard: false, icon: L.divIcon({ className: 'fr-mk-wrap', iconSize: null,
        html: `<div class="fr-mk${p.viewer ? ' viewer' : ''}" style="--net:${friendColor(p)}"><i style="transform:rotate(${Math.round(p.hdg || 0)}deg)">${FR_PLANE}</i><span>${esc(p.label || p.callsign)}${p.label ? `<b>${esc(p.callsign)}</b>` : ''}</span></div>` }) })
        .bindPopup(() => friendPopup(p), { className: 'atc-popup', maxWidth: 300 })
        .bindTooltip(`${esc(p.callsign)} · ${esc(friendFl(p))}`, { className: 'atc-tip', direction: 'top', offset: [0, -12] })
        .addTo(friendLayer);
    });
    // v2.1 — amis connectés en tant que contrôleurs : étiquette sur leur aéroport / secteur.
    if(c.friendsOn && c.friendsAtcOn !== false) friendsAtc.filter(a => a.lat != null && a.lon != null).forEach(a => {
      L.marker([a.lat, a.lon], { pane: 'atcAirports', zIndexOffset: 600, keyboard: false, icon: L.divIcon({ className: 'fr-mk-wrap', iconSize: null,
        html: `<div class="fr-atc-mk" style="--fr:${friendColor(a)}"><b>${esc(FR_ATC_FAC[a.facility] || '·')}</b>${esc(a.label || a.callsign)} <small>${esc(a.label ? a.callsign + ' ' : '')}${esc(a.frequency || '')}</small></div>` }) })
        .bindPopup(() => friendAtcPopup(a), { className: 'atc-popup', maxWidth: 300 })
        .bindTooltip(`${esc(a.callsign)} · ${esc(a.frequency || '')}`, { className: 'atc-tip', direction: 'top', offset: [0, -22] })
        .addTo(friendLayer);
    });
  }
  renderAtcMapChips();
  renderFriendList();
  window.dispatchEvent(new Event('fb:friends'));
}
function renderFriendList(){
  const box = $('frList'); if(!box) return;
  const c = atcCfg(), on = new Map(friendsOnline.map(p => [p.network + ':' + p.id, p]));
  const onAtc = new Map(friendsAtc.map(a => [a.network + ':' + a.id, a]));
  $('frViewers').checked = c.viewers !== false;
  if($('frAtcOn')) $('frAtcOn').checked = c.friendsAtcOn !== false;
  const viewersOn = friendsOnline.filter(p => p.viewer);
  const nAtc = friendsAtc.length;
  $('frCount').textContent = `(${friendsOnline.length} en vol${nAtc ? ` · ${nAtc} ATC` : ''})`;
  box.innerHTML = (c.friends.length ? c.friends.map((f, i) => { const p = on.get(f.network + ':' + f.id), a = onAtc.get(f.network + ':' + f.id);
    const col = /^#[0-9a-f]{6}$/i.test(f.color || '') ? f.color : NET[f.network].color;
    const st = p ? `${esc(p.callsign)} · ${esc(friendFl(p))} <a href="#" onclick="FBv15.centerFriend('${esc(f.network)}','${esc(f.id)}'); return false;">voir</a>`
      : a ? `<span class="fr-atc" title="Connecté en tant que contrôleur">📡 ${esc(a.callsign)} ${esc(a.frequency || '')}</span>${a.lat != null ? ` <a href="#" onclick="FBv15.centerFriend('${esc(f.network)}','${esc(f.id)}', true); return false;">voir</a>` : ''}`
      : 'hors ligne';
    return `<div class="fr-row${p || a ? ' on' : ''}"><input type="color" class="fr-color" value="${esc(col)}" title="Couleur de cet ami sur la carte" onchange="FBv15.setFriendColor(${i}, this.value)"><b>${esc(f.label || f.id)}</b><small>${NET[f.network].label} ${esc(f.id)}</small>
      <span class="fr-st">${st}</span>
      ${f.color ? `<button class="icon-btn" onclick="FBv15.setFriendColor(${i}, '')" title="Revenir à la couleur du réseau">↺</button>` : ''}
      <button class="icon-btn" onclick="FBv15.removeFriend(${i})" title="Retirer">×</button></div>`; }).join('') : '<div class="hint">Aucun ami pour l\'instant.</div>')
    + (viewersOn.length ? `<div class="cb-sub">Viewers en vol</div>` + viewersOn.map(p => `<div class="fr-row on viewer"><i class="net-dot" style="background:${NET[p.network].color}"></i><b>${esc(p.label)}</b><small>${NET[p.network].label}</small><span class="fr-st">${esc(p.callsign)} · ${esc(friendFl(p))} <a href="#" onclick="FBv15.centerFriend('${esc(p.network)}','${esc(p.id)}'); return false;">voir</a></span></div>`).join('') : '');
}
FBv15.refreshFriends = async function(){
  if(!window.atc || !window.atc.friends || friendsBusy) return;
  const c = atcCfg();
  if(!c.friendsOn){ friendsOnline = []; friendsAtc = []; renderFriends(); return; }
  friendsBusy = true;
  try{ const r = await window.atc.friends({ friends: c.friends, viewers: c.viewers !== false }); friendsOnline = (r && r.pilots) || []; friendsAtc = (r && r.atc) || []; friendsAt = Date.now(); }
  catch(e){ /* réseau injoignable : on garde les dernières positions */ }
  friendsBusy = false;
  renderFriends();
};
FBv15.friendsToggle = function(k, v){
  const c = atcCfg();
  c[k] = v === undefined ? !c[k] : !!v;
  queueSaveDb();
  FBv15.refreshFriends();
};
FBv15.addFriend = function(){
  const c = atcCfg(), m = $('frMsg');
  const network = $('frNet').value, id = $('frId').value.replace(/\D/g, ''), label = $('frLabel').value.trim().slice(0, 40);
  if(!/^\d{3,9}$/.test(id)){ m.className = 'status-msg err'; m.textContent = network === 'vatsim' ? 'CID VATSIM invalide : 3 à 9 chiffres (ex : 1234567).' : 'VID IVAO invalide : 3 à 9 chiffres (ex : 123456).'; return; }
  if(c.friends.some(f => f.network === network && f.id === id)){ m.className = 'status-msg err'; m.textContent = 'Déjà dans ta liste.'; return; }
  const color = $('frColor') && $('frColor').dataset.touched ? $('frColor').value : '';
  c.friends.push(color ? { network, id, label, color } : { network, id, label });
  if($('frColor')) delete $('frColor').dataset.touched;
  $('frId').value = ''; $('frLabel').value = ''; m.className = 'status-msg'; m.textContent = '';
  queueSaveDb();
  FBv15.refreshFriends();
};
FBv15.removeFriend = function(i){ const c = atcCfg(); c.friends.splice(i, 1); queueSaveDb(); FBv15.refreshFriends(); };
FBv15.centerFriend = function(network, id, atc){
  const p = atc ? friendsAtc.find(x => x.network === network && x.id === id) : friendsOnline.find(x => x.network === network && x.id === id);
  if(p && p.lat != null && trackMap){ trackMap.setView([p.lat, p.lon], Math.max(trackMap.getZoom(), 7)); }
};
FBv15.setFriendColor = function(i, color){
  const c = atcCfg(); const f = c.friends[i]; if(!f) return;
  if(color && /^#[0-9a-f]{6}$/i.test(color)) f.color = color; else delete f.color;
  queueSaveDb();
  renderFriends();
};

function startAtcPolling(){
  stopAtcPolling();
  FBv15.refreshAtc(false);
  FBv15.refreshFriends();
  atcTimer = setInterval(() => { if(!document.hidden){ FBv15.refreshAtc(false); FBv15.refreshFriends(); } }, 45000);
}
function stopAtcPolling(){ if(atcTimer){ clearInterval(atcTimer); atcTimer = null; } }

Object.assign(FBv15, { atcStations, renderAtc, renderAtcAll, renderAtcMapChips, startAtcPolling, stopAtcPolling });
})();
