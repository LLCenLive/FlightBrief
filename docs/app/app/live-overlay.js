/* =========================================================
   OBS LINK
   ========================================================= */
let obsUrl = '';
async function initObsLink(){
  const port = await window.api.getObsPort();
  obsUrl = `http://localhost:${port}/obs`;
  el('obsLink').value = obsUrl;
}
// Si le serveur local de la source OBS n'a pas pu démarrer (ex. port déjà utilisé
// par une autre instance de l'appli), on le signale ici plutôt que de laisser
// planter l'appli au démarrage sans explication.
function initObsServerErrorListener(){
  if(!window.api || !window.api.onObsServerError) return;
  window.api.onObsServerError(msg => {
    const statusEl = el('obsLinkStatus');
    statusEl.textContent = msg;
    statusEl.className = 'status-msg err';
  });
}
async function copyObsLink(){
  const statusEl = el('obsLinkStatus');
  statusEl.className = 'status-msg';
  try{
    await window.api.copyToClipboard(obsUrl);
    statusEl.textContent = 'Lien copié ✓';
    statusEl.classList.add('ok');
  }catch(e){
    statusEl.textContent = "Copie impossible — sélectionne le champ et copie-le avec Ctrl+C / Cmd+C.";
    statusEl.classList.add('err');
  }
}
function openObsPreview(){ window.api.openExternal(obsUrl); }

/* =========================================================
   OVERLAY LIVE PERSONNALISABLE (onglet Outil Live)
   ========================================================= */
let liveOverlayUrl = '';
async function initLiveOverlayLink(){
  const port = window.api.getLiveOverlayPort ? await window.api.getLiveOverlayPort() : await window.api.getObsPort();
  liveOverlayUrl = `http://localhost:${port}/live`;
  el('liveOverlayLink').value = liveOverlayUrl;
}
function initLiveOverlayServerErrorListener(){
  if(!window.api || !window.api.onLiveOverlayServerError) return;
  window.api.onLiveOverlayServerError(msg => {
    const statusEl = el('liveOverlayLinkStatus');
    statusEl.textContent = msg;
    statusEl.className = 'status-msg err';
  });
}
async function copyLiveOverlayLink(){
  const statusEl = el('liveOverlayLinkStatus');
  statusEl.className = 'status-msg';
  try{
    await window.api.copyToClipboard(liveOverlayUrl);
    statusEl.textContent = 'Lien copié ✓';
    statusEl.classList.add('ok');
  }catch(e){
    statusEl.textContent = "Copie impossible — sélectionne le champ et copie-le avec Ctrl+C / Cmd+C.";
    statusEl.classList.add('err');
  }
}
function openLiveOverlayPreview(){ window.api.openExternal(liveOverlayUrl); }

// Petit dictionnaire de libellés pour le champ "Phase de vol" — partagé visuellement
// avec PHASE_META (mêmes libellés que le reste de l'appli), avec les intitulés
// génériques idle/ground/airborne/landed en secours tant qu'aucun trajet n'a encore
// été segmenté (voir computeLivePhases côté tracker.js).
const LIVE_OVERLAY_PHASE_FALLBACK = { idle:'—', ground:'Au sol', airborne:'En vol', landed:'Atterri' };

function haversineNmRenderer(lat1, lon1, lat2, lon2){
  const R = 3440.065;
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

// Distance totale départ -> arrivée (grand cercle), calculée à partir des champs OACI
// du Briefing, pour donner un pourcentage de progression sur l'overlay. Recalculée
// (debounce) à chaque changement des champs départ/arrivée, mise en cache ensuite.
// On garde aussi les coordonnées d'arrivée : la progression est calculée à partir de la
// distance RESTANTE jusqu'à l'arrivée (position courante -> arrivée) plutôt que de la
// distance déjà parcourue -> total en ligne droite, qui dépasse presque toujours 100 %
// avant le toucher des roues (montée/descente/route non directe = trajet plus long que
// le grand cercle dép -> arr).
let _overlayTotalRouteNm = null;
let _overlayArrCoord = null;
const updateOverlayRouteDistance = debounce(async () => {
  _overlayTotalRouteNm = null;
  _overlayArrCoord = null;
  if(!window.api || !window.api.lookupAirport) return;
  const depIcao = el('depIcao').value.trim();
  const arrIcao = el('arrIcao').value.trim();
  if(!depIcao || !arrIcao) return;
  try{
    const [dep, arr] = await Promise.all([window.api.lookupAirport(depIcao), window.api.lookupAirport(arrIcao)]);
    if(dep && arr){
      _overlayTotalRouteNm = haversineNmRenderer(dep.lat, dep.lon, arr.lat, arr.lon);
      _overlayArrCoord = { lat: arr.lat, lon: arr.lon };
    }
  }catch(e){ /* ICAO inconnu ou lookup indisponible -> progression affichée en '—' */ }
}, 400);

// Dernière télémétrie connue pour l'overlay (fusion progressive des events telemetry
// [1/s, données instantanées] et progress [~5s, distance/phase issues du trajet]).
let _overlayTelemetry = { callsign:null, dep:null, arr:null, altFt:null, headingDeg:null, comFreqMhz:null, phase:null, distanceNm:null, progressPct:null };

function currentLiveOverlayConfig(){
  // v1.5 : les libellés personnalisés partent aussi vers OBS (avant, seul l'aperçu les affichait).
  return { fields: {...db.liveOverlay.fields}, labels: {...db.liveOverlay.labels}, custom: {...db.liveOverlay.custom}, style: {...db.liveOverlay.style},
    order: normLiveOverlayOrder(db.liveOverlay.order), positions: {...(db.liveOverlay.positions || {})} };
}

// Rendu d'un texte libre personnalisé (aucun libellé/cap au-dessus, juste le texte du
// user) — n'est jamais rendu si le champ est vide, à la différence des champs de
// télémétrie qui affichent toujours un "—" par défaut.
function liveOverlayCustomHtml(text){
  return `<div class="lo-item lo-custom"><div class="lo-val">${escapeHtml(text)}</div></div>`;
}

// Rendu partagé aperçu-en-app / logique reproduite à l'identique dans live-overlay.html
// (fichier statique servi à OBS, qui ne peut pas importer ce script directement).
function liveOverlayFieldValue(key, t){
  if(key === 'callsign') return escapeHtml(t.callsign || '—');
  if(key === 'route') return `<span>${escapeHtml((t.dep||'----').toUpperCase())}</span><span class="lo-arrow">→</span><span>${escapeHtml((t.arr||'----').toUpperCase())}</span>`;
  if(key === 'phase'){
    let label = '—';
    if(t.phase){
      if(PHASE_META[t.phase]) label = PHASE_META[t.phase].label;
      else if(LIVE_OVERLAY_PHASE_FALLBACK[t.phase]) label = LIVE_OVERLAY_PHASE_FALLBACK[t.phase];
      else label = t.phase;
    }
    return escapeHtml(label);
  }
  if(key === 'altitude') return t.altFt != null ? Math.round(t.altFt).toLocaleString(FBI18N.locale()) + ' ft' : '—';
  if(key === 'heading') return t.headingDeg != null ? String(Math.round(t.headingDeg)).padStart(3,'0') + '°' : '—';
  if(key === 'radio') return t.comFreqMhz != null ? t.comFreqMhz.toFixed(3) : '—';
  if(key === 'distance') return t.distanceNm != null ? Math.round(t.distanceNm) + ' NM' : '—';
  if(key === 'progress') return t.progressPct != null ? Math.max(0, Math.min(100, t.progressPct)) + ' %' : '—';
  if(key === 'tod'){
    if(t.todState === 'passed') return 'En descente';
    return t.todMin != null ? (t.todMin <= 0 ? 'Maintenant' : 'dans ' + fmtMinShort(t.todMin)) : '—';
  }
  if(key === 'eta') return t.etaIso ? new Date(t.etaIso).toLocaleTimeString(FBI18N.locale(), { hour:'2-digit', minute:'2-digit' }) + (t.etaMin != null ? ` <span class="lo-sub">${fmtMinShort(t.etaMin)}</span>` : '') : '—';
  return '—';
}
function fmtMinShort(min){
  min = Math.max(0, Math.round(min || 0));
  return min >= 60 ? `${Math.floor(min/60)} h ${String(min % 60).padStart(2,'0')}` : `${min} min`;
}

// Rendu d'un champ de l'overlay live — partagé par l'aperçu in-app et repris à
// l'identique (mêmes classes) dans live-overlay.html.
function liveOverlayFieldHtml(key, t, cfg){
  const labels = cfg.labels || LIVE_OVERLAY_DEFAULT_LABELS;
  const label = (labels[key] || LIVE_OVERLAY_DEFAULT_LABELS[key] || key);
  const icon = cfg.style.icons ? `<span class="lo-icon">${LIVE_OVERLAY_ICONS[key] || ''}</span>` : '';
  const accentClass = key === 'phase' ? ' lo-accent' : '';
  const extraClass = key === 'route' ? ' lo-route' : (key === 'progress' ? ' lo-progress' : '');
  let valueBlock = `<div class="lo-val${accentClass}">${liveOverlayFieldValue(key, t)}</div>`;
  if(key === 'progress'){
    const pct = t.progressPct != null ? Math.max(0, Math.min(100, t.progressPct)) : 0;
    valueBlock += `<div class="lo-progress-track"><div class="lo-progress-fill" style="width:${pct}%"></div></div>`;
  }
  return `<div class="lo-item${extraClass}"><div class="lo-cap">${icon}${escapeHtml(label)}</div>${valueBlock}</div>`;
}

function applyLiveOverlayStyleVars(targetEl, cfg){
  const s = cfg.style;
  const bgHex = (s.bg || '#0a0d11').replace('#','');
  const r = parseInt(bgHex.length===3? bgHex[0]+bgHex[0] : bgHex.substring(0,2), 16) || 0;
  const g = parseInt(bgHex.length===3? bgHex[1]+bgHex[1] : bgHex.substring(2,4), 16) || 0;
  const b = parseInt(bgHex.length===3? bgHex[2]+bgHex[2] : bgHex.substring(4,6), 16) || 0;
  const a = Math.max(0, Math.min(100, s.bgOpacity != null ? s.bgOpacity : 78)) / 100;

  targetEl.style.setProperty('--lo-bg', `rgba(${r},${g},${b},${a.toFixed(2)})`);
  targetEl.style.setProperty('--lo-text', s.text || '#e7edf2');
  targetEl.style.setProperty('--lo-accent', s.accent || '#39e88f');
  targetEl.style.setProperty('--lo-font', s.font || defaultLiveOverlay.style.font);
  targetEl.style.setProperty('--lo-radius', (s.radius != null ? s.radius : 12) + 'px');
  targetEl.style.setProperty('--lo-scale', (s.scale || 100) / 100);
  targetEl.style.setProperty('--lo-gap', (s.gap != null ? s.gap : 1) + 'px');
  targetEl.style.setProperty('--lo-border-w', s.border === false ? '0px' : '1px');
  targetEl.style.setProperty('--lo-border-color', s.borderColor ? hexToRgbaJs(s.borderColor, 22) : 'rgba(255,255,255,.08)');
  targetEl.classList.toggle('lo-stack', s.layout === 'stack');
  targetEl.classList.toggle('lo-cards', s.layout === 'cards');
  targetEl.classList.toggle('lo-shadow', s.shadow !== false);
  targetEl.classList.toggle('lo-blur', s.blur !== false);
  targetEl.classList.toggle('lo-uppercase', !!s.uppercase);
  targetEl.classList.toggle('lo-divider', s.divider !== false);
}

function hexToRgbaJs(hex, opacityPct){
  const h = (hex || '#ffffff').replace('#','');
  const r = parseInt(h.length===3? h[0]+h[0] : h.substring(0,2), 16) || 0;
  const g = parseInt(h.length===3? h[1]+h[1] : h.substring(2,4), 16) || 0;
  const b = parseInt(h.length===3? h[2]+h[2] : h.substring(4,6), 16) || 0;
  const a = Math.max(0, Math.min(100, opacityPct != null ? opacityPct : 100)) / 100;
  return `rgba(${r},${g},${b},${a.toFixed(2)})`;
}

function renderLiveOverlayPreview(force){
  // v1.6 : l'aperçu n'est redessiné que si l'onglet Outil Live est affiché (avant : 2 fois
  // par seconde pendant tout le vol, même invisible). Il est rafraîchi à l'ouverture de l'onglet.
  const view = el('view-livetool');
  if(!force && view && !view.classList.contains('active')) return;
  const cfg = db.liveOverlay;
  const t = _overlayTelemetry;
  const free = cfg.style.layout === 'free';
  el('loBarShell').classList.toggle('hidden', free);
  el('loFreeWrap').classList.toggle('hidden', !free);
  if(el('loFreeHint')) el('loFreeHint').style.display = free ? '' : 'none';
  if(el('loAnchorField')) el('loAnchorField').style.display = free ? 'none' : '';
  if(free){ if(window.FBv15) FBv15.renderFreeCanvas(); return; }
  const bar = el('loPreviewBar');
  applyLiveOverlayStyleVars(bar, cfg);
  const blocks = liveOverlayBlocks(cfg);
  bar.innerHTML = blocks.map(b => b.html(t)).join('');
  el('loPreviewBar').classList.toggle('lo-empty', blocks.length === 0);
}
// Blocs visibles dans l'ordre choisi par l'utilisateur (champs cochés + textes libres non vides).
function liveOverlayBlocks(cfg){
  return normLiveOverlayOrder(cfg.order).map(k => {
    if(k === 'custom1' || k === 'custom2'){
      const txt = ((cfg.custom || {})[k === 'custom1' ? 'text1' : 'text2'] || '').trim();
      return txt ? { key: k, html: () => liveOverlayCustomHtml(txt) } : null;
    }
    return cfg.fields[k] ? { key: k, html: tt => liveOverlayFieldHtml(k, tt, cfg) } : null;
  }).filter(Boolean);
}

function pushLiveOverlayConfig(){
  if(!window.api || !window.api.pushLiveOverlayUpdate) return;
  window.api.pushLiveOverlayUpdate({ config: currentLiveOverlayConfig() });
  // v1.6.1 : les alertes « assorties à l'overlay live » suivent ses changements de style.
  if(window.FBv15 && FBv15.onLiveStyleChanged) FBv15.onLiveStyleChanged();
}
function pushLiveOverlayTelemetry(){
  if(!window.api || !window.api.pushLiveOverlayUpdate) return;
  window.api.pushLiveOverlayUpdate({ telemetry: {..._overlayTelemetry} });
}

function setLiveOverlayLayout(layout){
  db.liveOverlay.style.layout = layout;
  el('loLayoutToggle').dataset.layout = layout;
  const order = ['bar','stack','cards','free'];
  document.querySelectorAll('#loLayoutToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if(order[i] === layout) b.classList.add('active-vfr');
  });
  if(layout === 'free' && window.FBv15) FBv15.ensureFreePositions();
  renderLiveOverlayPreview(true);
  pushLiveOverlayConfig();
  queueSaveDb();
}

const LIVE_OVERLAY_FIELD_INPUTS = {
  loFieldCallsign:'callsign', loFieldRoute:'route', loFieldProgress:'progress', loFieldDistance:'distance',
  loFieldRadio:'radio', loFieldHeading:'heading', loFieldAltitude:'altitude', loFieldPhase:'phase',
  loFieldTod:'tod', loFieldEta:'eta'
};
function loadLiveOverlayIntoForm(cfg){
  Object.entries(LIVE_OVERLAY_FIELD_INPUTS).forEach(([id, key]) => { if(el(id)) el(id).checked = !!cfg.fields[key]; });

  LIVE_OVERLAY_FIELD_ORDER.forEach(key => {
    const input = document.getElementById('loLabel_' + key);
    if(input) input.value = (cfg.labels && cfg.labels[key]) || LIVE_OVERLAY_DEFAULT_LABELS[key];
  });

  el('loCustom1').value = (cfg.custom && cfg.custom.text1) || '';
  el('loCustom2').value = (cfg.custom && cfg.custom.text2) || '';

  el('loBg').value = cfg.style.bg;
  el('loText').value = cfg.style.text;
  el('loAccent').value = cfg.style.accent;
  el('loBorderColor').value = cfg.style.borderColor || '#ffffff';
  el('loBgOpacity').value = cfg.style.bgOpacity;
  el('loBgOpacityVal').textContent = cfg.style.bgOpacity + '%';
  updateRangeFill(el('loBgOpacity'));
  el('loFont').value = cfg.style.font;
  el('loScale').value = cfg.style.scale;
  el('loScaleVal').textContent = cfg.style.scale + '%';
  updateRangeFill(el('loScale'));
  el('loRadius').value = cfg.style.radius;
  el('loRadiusVal').textContent = cfg.style.radius + 'px';
  updateRangeFill(el('loRadius'));
  el('loGap').value = cfg.style.gap != null ? cfg.style.gap : 1;
  el('loGapVal').textContent = (cfg.style.gap != null ? cfg.style.gap : 1) + 'px';
  updateRangeFill(el('loGap'));
  el('loBorder').checked = cfg.style.border !== false;
  el('loShadow').checked = cfg.style.shadow !== false;
  el('loBlur').checked = cfg.style.blur !== false;
  el('loIcons').checked = !!cfg.style.icons;
  el('loUppercase').checked = !!cfg.style.uppercase;
  el('loDivider').checked = cfg.style.divider !== false;

  el('loLayoutToggle').dataset.layout = cfg.style.layout;
  const order = ['bar','stack','cards','free'];
  document.querySelectorAll('#loLayoutToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if(order[i] === cfg.style.layout) b.classList.add('active-vfr');
  });
}

function bindLiveOverlayControls(){
  Object.entries(LIVE_OVERLAY_FIELD_INPUTS).forEach(([elemId, key]) => {
    if(!el(elemId)) return;
    el(elemId).addEventListener('change', () => {
      db.liveOverlay.fields[key] = el(elemId).checked;
      renderLiveOverlayPreview();
      pushLiveOverlayConfig();
      queueSaveDb();
    });
  });

  // Libellés personnalisés par champ (le user renomme comme il veut, ex. "Cap" -> "HDG")
  LIVE_OVERLAY_FIELD_ORDER.forEach(key => {
    const input = document.getElementById('loLabel_' + key);
    if(!input) return;
    input.addEventListener('input', () => {
      db.liveOverlay.labels[key] = input.value.trim() || LIVE_OVERLAY_DEFAULT_LABELS[key];
      renderLiveOverlayPreview();
      pushLiveOverlayConfig();
      queueSaveDb();
    });
  });

  // Textes libres personnalisés (jusqu'à 2) : rien n'est affiché tant que le champ est vide.
  ['text1','text2'].forEach((key, i) => {
    const input = el('loCustom' + (i + 1));
    if(!input) return;
    input.addEventListener('input', () => {
      db.liveOverlay.custom[key] = input.value;
      renderLiveOverlayPreview();
      pushLiveOverlayConfig();
      queueSaveDb();
    });
  });

  const colorMap = { loBg:'bg', loText:'text', loAccent:'accent', loBorderColor:'borderColor' };
  Object.entries(colorMap).forEach(([elemId, key]) => {
    el(elemId).addEventListener('input', () => {
      db.liveOverlay.style[key] = el(elemId).value;
      renderLiveOverlayPreview();
      pushLiveOverlayConfig();
      queueSaveDb();
    });
  });

  const switchMap = { loBorder:'border', loShadow:'shadow', loBlur:'blur', loIcons:'icons', loUppercase:'uppercase', loDivider:'divider' };
  Object.entries(switchMap).forEach(([elemId, key]) => {
    el(elemId).addEventListener('change', () => {
      db.liveOverlay.style[key] = el(elemId).checked;
      renderLiveOverlayPreview();
      pushLiveOverlayConfig();
      queueSaveDb();
    });
  });

  el('loBgOpacity').addEventListener('input', () => {
    db.liveOverlay.style.bgOpacity = parseInt(el('loBgOpacity').value, 10);
    el('loBgOpacityVal').textContent = db.liveOverlay.style.bgOpacity + '%';
    updateRangeFill(el('loBgOpacity'));
    renderLiveOverlayPreview();
    pushLiveOverlayConfig();
    queueSaveDb();
  });
  el('loFont').addEventListener('change', () => {
    db.liveOverlay.style.font = el('loFont').value;
    renderLiveOverlayPreview();
    pushLiveOverlayConfig();
    queueSaveDb();
  });
  el('loScale').addEventListener('input', () => {
    db.liveOverlay.style.scale = parseInt(el('loScale').value, 10);
    el('loScaleVal').textContent = db.liveOverlay.style.scale + '%';
    updateRangeFill(el('loScale'));
    renderLiveOverlayPreview();
    pushLiveOverlayConfig();
    queueSaveDb();
  });
  el('loRadius').addEventListener('input', () => {
    db.liveOverlay.style.radius = parseInt(el('loRadius').value, 10);
    el('loRadiusVal').textContent = db.liveOverlay.style.radius + 'px';
    updateRangeFill(el('loRadius'));
    renderLiveOverlayPreview();
    pushLiveOverlayConfig();
    queueSaveDb();
  });
  el('loGap').addEventListener('input', () => {
    db.liveOverlay.style.gap = parseInt(el('loGap').value, 10);
    el('loGapVal').textContent = db.liveOverlay.style.gap + 'px';
    updateRangeFill(el('loGap'));
    renderLiveOverlayPreview();
    pushLiveOverlayConfig();
    queueSaveDb();
  });

  // La progression/distance de l'overlay dépendent des champs OACI départ/arrivée du Briefing.
  ['depIcao','arrIcao'].forEach(id => el(id).addEventListener('input', updateOverlayRouteDistance));
}

