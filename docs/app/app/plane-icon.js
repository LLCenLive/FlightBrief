(function(){
'use strict';
const FBv15 = window.FBv15;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));

/* =========================================================
   ICÔNE AVION (v1.5) — silhouette d'avion de ligne vue de dessus
   ========================================================= */
function planeStyle(){ return (db.planeIcon && FBShared.PLANE_ICONS[db.planeIcon]) ? db.planeIcon : 'airliner'; }
function installPlaneIcon(){
  // Remplace l'icône Leaflet de la carte de suivi (la fonction globale de track-map.js est redéfinie).
  window.planeDivIcon = function(color){
    return L.divIcon({ className: 'plane-marker v15', iconSize: [44, 44], iconAnchor: [22, 22],
      html: `<div class="plane-marker-rotor" style="--plane-color:${color}"><span class="plane-halo"></span>${FBShared.planeSvg(planeStyle())}</div>` });
  };
  if(typeof trackPlaneMarker !== 'undefined' && trackPlaneMarker){
    const ll = trackPlaneMarker.getLatLng();
    const rot = trackPlaneMarker.getElement() && trackPlaneMarker.getElement().querySelector('.plane-marker-rotor');
    const tf = rot ? rot.style.transform : '';
    trackPlaneMarker.setIcon(window.planeDivIcon('var(--accent-vfr)'));
    trackPlaneMarker.setLatLng(ll);
    const r2 = trackPlaneMarker.getElement() && trackPlaneMarker.getElement().querySelector('.plane-marker-rotor');
    if(r2 && tf) r2.style.transform = tf;
  }
}
function renderPlanePicker(){
  const box = $('planePicker');
  if(!box) return;
  const cur = planeStyle();
  box.innerHTML = Object.entries(FBShared.PLANE_ICONS).map(([k, v]) => `<button class="${k === cur ? 'on' : ''}" onclick="FBv15.setPlaneIcon('${k}')">${FBShared.planeSvg(k)}<span>${esc(v.label)}</span></button>`).join('');
}
FBv15.setPlaneIcon = function(k){
  db.planeIcon = k;
  saveDbNow();
  installPlaneIcon();
  renderPlanePicker();
};

Object.assign(FBv15, { installPlaneIcon, renderPlanePicker });
})();
