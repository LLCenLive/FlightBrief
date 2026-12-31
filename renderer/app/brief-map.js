(function(){
'use strict';
const FBv15 = window.FBv15;
const { routeOfp } = FBv15;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));

/* =========================================================
   5 bis. CARTE DU BRIEFING — lecture et navigation
   ---------------------------------------------------------
   Route prévue (OFP SimBrief ou ligne directe) avec départ/arrivée et TOC/TOD,
   bandeau de vol sur la carte, bouton « Vol entier », plein écran, raccourcis clavier,
   légende ATC et allègement des étiquettes quand on dézoome.
   ========================================================= */
let routeLayer = null, routeSig = '', routeBounds = null, hudVisible = false;
function ensureRoutePanes(){
  if(typeof trackMap === 'undefined' || !trackMap) return false;
  if(!trackMap.getPane('routePlan')){
    trackMap.createPane('routePlan').style.zIndex = 380;
    trackMap.createPane('routeAirports').style.zIndex = 595;
    routeLayer = L.layerGroup().addTo(trackMap);
    trackMap.on('zoomend', applyZoomClasses);
    applyZoomClasses();
  }
  return true;
}
function applyZoomClasses(){
  const z = trackMap.getZoom(), c = trackMap.getContainer();
  c.classList.toggle('atc-zoomed-out', z < 5);
  c.classList.toggle('atc-far', z < 4);
  c.classList.toggle('route-far', z < 6);
}
async function updateRouteLayer(){
  if(!ensureRoutePanes()) return;
  const dep = (el('depIcao').value || '').trim().toUpperCase(), arr = (el('arrIcao').value || '').trim().toUpperCase();
  const o = routeOfp(arr, dep);
  const sig = [dep, arr, o ? (o.fetchedAt || o.navlog.length) : ''].join('|');
  if(sig === routeSig) return;
  routeSig = sig;
  routeLayer.clearLayers(); routeBounds = null;
  if(!dep && !arr) return;
  const [a, b] = await Promise.all([dep ? window.api.lookupAirport(dep) : null, arr ? window.api.lookupAirport(arr) : null]);
  if(routeSig !== sig) return; // les champs ont changé entre-temps
  let pts = [];
  if(o) pts = o.navlog.map(f => [f.lat, f.lon]);
  else if(a && b) pts = FBShared.greatCirclePoints(a, b, 48);
  // v1.7 : route prévue transmise à « À bord » (survols de viewers annoncés au décollage).
  if(window.cabin) window.cabin.setPlan({ dep, arr, pts });
  if(pts.length > 1){
    L.polyline(pts, { pane: 'routePlan', color: '#b6c2cf', weight: 2, opacity: .55, dashArray: '2 8', lineCap: 'round', interactive: false }).addTo(routeLayer);
    routeBounds = L.latLngBounds(pts);
  }
  if(o && !o.vfr){
    o.navlog.forEach(f => {
      if(f.id === 'TOC' || f.id === 'TOD'){
        L.marker([f.lat, f.lon], { pane: 'routeAirports', interactive: false, icon: L.divIcon({ className: 'route-pt', iconSize: null, html: `<span class="rp-${f.id.toLowerCase()}">${f.id}</span>` }) }).addTo(routeLayer);
      } else if(f.id !== dep && f.id !== arr){
        L.circleMarker([f.lat, f.lon], { pane: 'routePlan', radius: 2.2, color: '#b6c2cf', weight: 1, opacity: .7, fillOpacity: .6 }).bindTooltip(esc(f.id), { className: 'atc-tip', direction: 'top' }).addTo(routeLayer);
      }
    });
  }
  [[a, 'dep', 'Départ'], [b, 'arr', 'Arrivée']].forEach(([ap, k, label]) => {
    if(!ap) return;
    L.marker([ap.lat, ap.lon], { pane: 'routeAirports', icon: L.divIcon({ className: 'route-ap', iconSize: null, html: `<div class="ra ra-${k}"><i></i><b>${esc(ap.icao)}</b></div>` }) })
      .bindTooltip(`${label} · ${esc(ap.name || ap.icao)}`, { className: 'atc-tip', direction: 'top', offset: [0, -10] }).addTo(routeLayer);
    routeBounds = routeBounds ? routeBounds.extend([ap.lat, ap.lon]) : L.latLngBounds([[ap.lat, ap.lon]]);
  });
}
FBv15.updateRoute = updateRouteLayer;
FBv15.mapFitRoute = function(){
  if(!trackMap) return;
  let bounds = routeBounds ? L.latLngBounds(routeBounds.getSouthWest(), routeBounds.getNorthEast()) : null;
  if(trackPlaneMarker && trackMap.hasLayer(trackPlaneMarker)){
    const p = trackPlaneMarker.getLatLng();
    bounds = bounds ? bounds.extend(p) : L.latLngBounds([p, p]);
  }
  if(!bounds) return;
  if(db.trackFollow) setTrackFollow(false);
  if(bounds.getNorthEast().equals(bounds.getSouthWest())) trackMap.setView(bounds.getCenter(), 9);
  else trackMap.fitBounds(bounds, { padding: [60, 60], maxZoom: 10 });
};
FBv15.mapFullscreen = function(force){
  const shell = el('trackMap').closest('.map-shell');
  const on = force != null ? force : !shell.classList.contains('map-full');
  shell.classList.toggle('map-full', on);
  document.body.classList.toggle('map-full-open', on);
  $('mapFullBtn').classList.toggle('on', on);
  $('mapFullBtn').title = on ? 'Quitter le plein écran (Échap)' : 'Plein écran (touche P, Échap pour sortir)';
  setTimeout(() => { trackMap.invalidateSize(); }, 30);
};
const PH_FR = { taxi_out:'Roulage', liftoff:'Décollage', initial_climb:'Montée initiale', climb:'Montée', cruise:'Croisière', descent:'Descente', approach:'Approche', final_approach:'Finale', touchdown:'Toucher', taxi_in:'Roulage', ground:'Au sol', airborne:'En vol', landed:'Atterri' };
function renderMapHud(t){
  const hud = $('mapHud');
  if(!hud) return;
  if(!t){ hud.classList.add('hidden'); hudVisible = false; return; }
  hud.classList.remove('hidden'); hudVisible = true;
  const ot = _overlayTelemetry || {};
  const ph = PH_FR[ot.phase] || PH_FR[t.phase] || '—';
  const vs = Math.round(t.vsFpm || 0);
  const vsArrow = vs > 150 ? '↗' : vs < -150 ? '↘' : '→';
  const cell = (k, v, cls) => `<div class="mh${cls ? ' ' + cls : ''}"><span>${k}</span><b>${v}</b></div>`;
  hud.innerHTML = cell('Phase', esc(ph), 'mh-phase')
    + cell('Altitude', (t.altFt >= 18000 ? 'FL' + String(Math.round(t.altFt / 100)).padStart(3, '0') : Math.round(t.altFt || 0).toLocaleString(FBI18N.locale()) + ' ft'))
    + cell('Vit. sol', Math.round(t.gsKt || 0) + ' kt')
    + cell('Vario', `${vsArrow} ${vs > 0 ? '+' : ''}${vs}`)
    + cell('Cap', String(Math.round(t.headingDeg || 0)).padStart(3, '0') + '°')
    + (ot.todState === 'passed' ? cell('TOD', 'passé') : ot.todMin != null ? cell('TOD', fmtMinShort(ot.todMin)) : '')
    + (ot.etaIso ? cell('ETA', new Date(ot.etaIso).toLocaleTimeString(FBI18N.locale(), { hour: '2-digit', minute: '2-digit' }) + (ot.remainingNm != null ? ` <small>${Math.round(ot.remainingNm)} NM</small>` : '')) : '');
}
FBv15.toggleAtcLegend = function(){ const l = $('atcLegend'); if(l) l.classList.toggle('hidden'); };
function initMapUx(){
  if(!ensureRoutePanes()) return;
  updateRouteLayer();
  ['depIcao', 'arrIcao'].forEach(id => el(id).addEventListener('input', debounce(updateRouteLayer, 500)));
  // render() est appelée après un import SimBrief : on en profite pour redessiner la route prévue.
  const origRender = window.render;
  if(typeof origRender === 'function') window.render = function(){ const r = origRender.apply(this, arguments); setTimeout(updateRouteLayer, 50); return r; };
  setInterval(() => { if(el('view-briefing').classList.contains('active')) updateRouteLayer(); }, 15000); // OFP récupéré plus tard
  if(window.tracker){
    window.tracker.onTelemetry(d => { if(d.lat != null) renderMapHud(d); });
    window.tracker.onStatus(d => { if(!d.connected) renderMapHud(null); });
  }
  // Légende ATC (dans la carte)
  const shell = el('trackMap').closest('.map-shell');
  const leg = document.createElement('div');
  leg.className = 'atc-legend hidden'; leg.id = 'atcLegend';
  leg.innerHTML = `<div class="al-h">Légende ATC <button onclick="FBv15.toggleAtcLegend()">×</button></div>
    <div class="al-row"><span class="atc-ap-badge" style="--net:#3ee0a8;transform:none"><b>LFPG</b><span class="f-ATIS">i</span><span class="f-DEL">D</span><span class="f-GND">G</span><span class="f-TWR">T</span><span class="f-APP">A</span></span></div>
    <div class="al-row"><b class="lt f-ATIS">i</b>ATIS <b class="lt f-DEL">D</b>Prévol <b class="lt f-GND">G</b>Sol <b class="lt f-TWR">T</b>Tour <b class="lt f-APP">A</b>Approche</div>
    <div class="al-row"><i class="sw" style="--c:#3ee0a8"></i>Secteur VATSIM <i class="sw" style="--c:#5b93ff"></i>Secteur IVAO</div>
    <div class="al-row"><i class="sw dash"></i>Zone d'approche (~35 NM) <i class="sw route"></i>Route prévue</div>`;
  shell.appendChild(leg);
  // Raccourcis : Ctrl+1…9 pour les onglets ; F / V / P / Échap sur la carte du Briefing.
  const order = ['briefing', 'tools', 'logbook', 'career', 'hangar', 'livetool', 'twitch', 'profil', 'admin'];
  document.addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
    if((e.ctrlKey || e.metaKey) && !e.altKey && /^[0-9]$/.test(e.key)){ e.preventDefault(); const v = e.key === '0' ? 'cabin' : order[+e.key - 1]; if(streamFeaturesOn() || !['livetool', 'twitch', 'cabin'].includes(v)) switchView(v); return; }
    if(e.key === 'Escape' && document.body.classList.contains('map-full-open')){ FBv15.mapFullscreen(false); e.stopImmediatePropagation(); return; }
    if(e.key === 'Escape'){
      if(!$('lightbox').classList.contains('hidden')){ FBv15.lightboxClose(); e.stopImmediatePropagation(); return; }
      if(!$('achModalOverlay').classList.contains('hidden')){ FBv15.closeAchievements(); e.stopImmediatePropagation(); return; }
      if($('shotsModalOverlay') && !$('shotsModalOverlay').classList.contains('hidden')){ FBv15.closeShotsSettings(); e.stopImmediatePropagation(); return; }
    }
    if(!$('lightbox').classList.contains('hidden') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')){ FBv15.lightboxStep(e.key === 'ArrowLeft' ? -1 : 1); e.preventDefault(); return; }
    if(typing || e.ctrlKey || e.metaKey || e.altKey || !el('view-briefing').classList.contains('active')) return;
    if(document.querySelector('.modal-overlay:not(.hidden)')) return;
    const k = e.key.toLowerCase();
    if(k === 'f') toggleTrackFollow();
    else if(k === 'v') FBv15.mapFitRoute();
    else if(k === 'p') FBv15.mapFullscreen();
  }, true);
}

Object.assign(FBv15, { initMapUx });
})();
