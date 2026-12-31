/* =========================================================
   TRACKING DE VOL (SimConnect) + CARTE
   ========================================================= */
let trackMap = null, trackPathLine = null, trackPlaneMarker = null;
let modalMap = null, modalPhaseLayers = [];
let _liveTrackPoints = [];
let _lastTrackedFlight = null; // en attente d'ajout au logbook
let _trackerConnectedState = false; // connecté ou en tracking auprès du simulateur
let _pendingManualStop = false; // true entre le clic sur "Arrêter le vol & envoyer le PIREP" et l'événement flight-end correspondant

// Un seul chemin d'envoi vers le logbook pour un vol suivi par le simulateur : tant que
// le tracking est actif (connecté/en vol) ou qu'un vol tracké attend son envoi de PIREP,
// le bouton d'enregistrement manuel du Briefing est masqué pour éviter le doublon
// "Enregistrer ce vol dans le logbook" + "Envoyer le PIREP" pour un seul et même vol.
function updateBriefingSaveVisibility(){
  const row = el('briefingSaveRow');
  const hint = el('briefingSaveHint');
  if(!row) return;
  const hideManualSave = _trackerConnectedState || !!_lastTrackedFlight;
  row.style.display = hideManualSave ? 'none' : '';
  if(hint) hint.style.display = hideManualSave ? '' : 'none';
}

const PHASE_META = {
  taxi_out:       { label:'Roulage (départ)',   color:'#7c8894' },
  liftoff:        { label:'Décollage',          color:'#ffd166' },
  initial_climb:  { label:'Montée initiale',    color:'#ff9f43' },
  climb:          { label:'Montée',             color:'#ffb020' },
  cruise:         { label:'Croisière',          color:'#39e88f' },
  descent:        { label:'Descente',           color:'#54d6e8' },
  approach:       { label:'Approche',           color:'#4d7cff' },
  final_approach: { label:'Approche finale',    color:'#a06cf5' },
  touchdown:      { label:'Toucher des roues',  color:'#ff5c5c' },
  taxi_in:        { label:'Roulage (arrivée)',  color:'#7c8894' }
};
function phaseMeta(p){ return PHASE_META[p] || { label:p, color:'#7c8894' }; }
function fmtDuration(sec){
  if(sec < 60) return sec + ' s';
  const m = Math.floor(sec/60), s = Math.round(sec%60);
  return m + ' min' + (s ? ' ' + s + 's' : '');
}

let trackPathGlow = null;

// Icône avion en SVG, tournée dynamiquement selon le cap (voir updatePlaneMarker).
function planeDivIcon(color){
  return L.divIcon({
    className: 'plane-marker',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    html: `<div class="plane-marker-rotor" style="--plane-color:${color}">
      <svg viewBox="0 0 24 24"><path d="M12 1.5 L15 10 L22.5 14 L22.5 16.5 L15 14.5 L15 19.5 L18.5 22 L18.5 23.5 L12 22 L5.5 23.5 L5.5 22 L9 19.5 L9 14.5 L1.5 16.5 L1.5 14 L9 10 Z"/></svg>
    </div>`
  });
}
function updatePlaneMarker(marker, latlng, headingDeg){
  marker.setLatLng(latlng);
  const el = marker.getElement();
  if(el){
    const rotor = el.querySelector('.plane-marker-rotor');
    if(rotor) rotor.style.transform = `rotate(${headingDeg || 0}deg)`;
  }
}

// Ajoute un fond de carte sombre (CARTO Dark Matter) + contrôles Leaflet restylés,
// nettement plus modernes que les tuiles OSM claires et les boutons par défaut.
// Clé API CARTO Basemaps requise depuis leur passage en accès authentifié (fair use
// jusqu'à 5M requêtes/mois) — sans elle, les tuiles raster ne se chargent plus du tout.
const CARTO_BASEMAPS_API_KEY = 'cb1_2im1_1_fa460d4190b921c1db2ac2f8';
function styleMapShell(map){
  map.zoomControl.setPosition('bottomright');
  map.attributionControl.setPrefix(false);
}
function darkTileLayer(extra){
  return L.tileLayer(`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${CARTO_BASEMAPS_API_KEY}`, {
    ...(extra || {}), subdomains: 'abcd', maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
  });
}

function initTrackMap(){
  if(trackMap || !window.L) return;
  // Fluidité du zoom (v1.6.2) :
  // - preferCanvas : secteurs ATC, cercles d'approche, route et tracé sont dessinés sur un canvas
  //   au lieu de centaines de tracés SVG (le SVG recalculait chaque contour de FIR à chaque cran) ;
  // - pendant le suivi de l'avion, la molette zoome sur le centre (l'avion) au lieu de lutter
  //   avec le recentrage automatique.
  trackMap = L.map('trackMap', { attributionControl:true, zoomControl:true, preferCanvas:true, zoomSnap:0.5, zoomDelta:0.5, wheelPxPerZoomLevel:100, wheelDebounceTime:30, scrollWheelZoom: db.trackFollow ? 'center' : true }).setView([46.6, 2.4], 5);
  // Tuiles : pas de chargement des niveaux intermédiaires pendant l'animation, et une marge de
  // tuiles gardées en mémoire autour de la vue (moins de trous gris en dézoomant).
  darkTileLayer({ updateWhenZooming:false, keepBuffer:4 }).addTo(trackMap);
  styleMapShell(trackMap);
  trackPathGlow = L.polyline([], { color:'#54d6e8', weight:8, opacity:.18 }).addTo(trackMap);
  trackPathLine = L.polyline([], { color:'#54d6e8', weight:2.5, opacity:.95 }).addTo(trackMap);
  trackPlaneMarker = L.marker([46.6,2.4], { icon: planeDivIcon('var(--accent-vfr)') });
  // Déplacer la carte à la main coupe le suivi automatique (sinon elle se recentrerait
  // sur l'avion à la seconde suivante) ; le bouton « Suivre l'avion » le réactive.
  trackMap.on('dragstart', () => { if(db.trackFollow) setTrackFollow(false); });
  // Pendant une animation de zoom, on ne relance pas de panTo (sinon l'animation est coupée net).
  trackMap.on('zoomstart', () => { _trackMapZooming = true; });
  trackMap.on('zoomend', () => { _trackMapZooming = false; });
  setTrackFollow(db.trackFollow, true);
}
let _trackMapZooming = false;
function setTrackFollow(on, silent){
  db.trackFollow = !!on;
  if(trackMap && trackMap.scrollWheelZoom) trackMap.options.scrollWheelZoom = db.trackFollow ? 'center' : true;
  const btn = el('trackFollowBtn');
  if(btn){
    btn.classList.toggle('on', db.trackFollow);
    const lbl = btn.querySelector('span');
    if(lbl) lbl.textContent = db.trackFollow ? 'Suivi actif' : 'Suivre';
    else btn.textContent = db.trackFollow ? '◎ Suivi actif' : '○ Suivre';
  }
  if(!silent) queueSaveDb();
  if(db.trackFollow && trackMap && trackPlaneMarker && trackMap.hasLayer(trackPlaneMarker)){
    trackMap.panTo(trackPlaneMarker.getLatLng(), { animate:true, duration:0.5 });
  }
}
function toggleTrackFollow(){ setTrackFollow(!db.trackFollow); }

async function toggleTrackerConnection(){
  const btn = el('trkConnectBtn');
  const connected = await window.tracker.isConnected();
  if(connected){
    await window.tracker.disconnect();
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Connexion en cours…';
  const res = await window.tracker.connect();
  btn.disabled = false;
  if(!res.ok){
    el('trkStatusMsg').textContent = res.error || 'Connexion impossible.';
    el('trkStatusMsg').className = 'status-msg err';
    btn.textContent = 'Lancer le vol & le tracker';
  }
}

// Affiche/masque le bouton "Arrêter le vol & envoyer le PIREP", visible uniquement pendant
// qu'un vol est réellement en cours de suivi (du roulage au décollage jusqu'à l'atterrissage).
function setTrkStopVisible(visible){
  const row = el('trkStopRow'), hint = el('trkStopHint');
  if(row) row.classList.toggle('hidden', !visible);
  if(hint) hint.classList.toggle('hidden', !visible);
  if(!visible){
    const btn = el('trkStopBtn');
    if(btn){ btn.disabled = false; btn.textContent = 'Arrêter le vol & envoyer le PIREP'; }
  }
}

// Clôture le vol en cours immédiatement (sans attendre le délai de parking détecté
// automatiquement) et enchaîne directement sur l'envoi du PIREP complet dans le logbook —
// un seul clic pour arrêter le tracking ET envoyer le PIREP. La suite (remplissage des
// champs + enregistrement) est prise en charge par le handler onFlightEnd ci-dessous, une
// fois l'événement de fin de vol effectivement reçu du tracker.
async function stopTrackingAndSendPirep(){
  const btn = el('trkStopBtn');
  if(!btn || btn.disabled) return;
  btn.disabled = true;
  btn.textContent = 'Arrêt du vol…';
  _pendingManualStop = true;
  window.__fbManualStop = true; // v1.8 : pas de pop-up « Vol terminé » pour un arrêt manuel
  const res = await window.tracker.stopTracking();
  if(!res || !res.ok){
    _pendingManualStop = false;
    window.__fbManualStop = false;
    // v1.8 : vol trop court → pop-up « Enregistrer quand même » (événement flight-rejected).
    if(window.FBNotice && !(res && res.reason === 'too_short')) FBNotice.show({ kind: 'err', title: 'Aucun vol en cours à arrêter', text: "Le tracker ne suit aucun vol pour l'instant (avion pas encore parti ?).", ms: 8000 });
    btn.disabled = false;
    btn.textContent = 'Arrêter le vol & envoyer le PIREP';
    el('trkStatusMsg').textContent = res && res.reason === 'too_short'
      ? "Vol trop court pour être enregistré (moins de 2 minutes en l'air)."
      : 'Aucun vol en cours à arrêter.';
    el('trkStatusMsg').className = 'status-msg err';
  }
}

function setTrackerUiConnected(connected, tracking){
  const dot = el('trkStatusDot');
  dot.classList.toggle('connected', connected && !tracking);
  dot.classList.toggle('tracking', !!tracking);
  el('trkStatusText').textContent = tracking ? 'Vol en cours de tracking…' : (connected ? 'Connecté — en attente du décollage' : 'Non connecté');
  el('trkConnectBtn').textContent = connected ? 'Déconnecter' : 'Lancer le vol & le tracker';
  _trackerConnectedState = !!connected;
  updateBriefingSaveVisibility();
}

// Rapport en direct : redessiné seulement quand la page Briefing est visible (voir switchView).
let _livePath = [], _liveProgress = null;
function renderLiveReport(){
  if(!_liveProgress || document.hidden || !el('view-briefing').classList.contains('active')) return;
  renderPhaseLegend(_livePath, 'liveReportLegend');
  renderPhaseTable(_liveProgress.phases, 'liveReportPhaseRows');
  renderProfileChart(_livePath, 'liveReportProfile');
}
document.addEventListener('visibilitychange', renderLiveReport);

function initTrackerListeners(){
  if(!window.tracker) return;
  window.tracker.onStatus(data => {
    setTrackerUiConnected(!!data.connected, false);
    if(data.error){
      el('trkStatusMsg').textContent = 'Erreur : ' + data.error;
      el('trkStatusMsg').className = 'status-msg err';
    } else {
      el('trkStatusMsg').textContent = data.connected ? `Connecté (${data.sim || 'simulateur'}).` : '';
      el('trkStatusMsg').className = 'status-msg';
    }
    if(data.suspended){ // liaison perdue en vol : rien n'est effacé, le vol reprend à la reconnexion
      el('trkStatusText').textContent = 'Liaison perdue — vol gardé en mémoire';
      el('trkStatusMsg').textContent = 'Liaison avec le simulateur perdue : le vol reprend tout seul si elle revient dans les 30 minutes.';
      el('trkStatusMsg').className = 'status-msg warn';
      return;
    }
    if(!data.connected){
      _liveTrackPoints = [];
      if(trackPathLine){ trackPathLine.setLatLngs([]); trackPathGlow.setLatLngs([]); }
      if(trackPlaneMarker && trackMap) trackMap.removeLayer(trackPlaneMarker);
      el('liveReportPanel').classList.add('hidden');
      el('liveTrackHint').textContent = 'Connecte-toi au simulateur ci-contre pour afficher la carte, la télémétrie et le rapport de vol en direct.';
      _overlayTelemetry = { callsign:null, dep:null, arr:null, altFt:null, headingDeg:null, comFreqMhz:null, phase:null, distanceNm:null, progressPct:null };
      renderLiveOverlayPreview();
      pushLiveOverlayTelemetry();
      setTrkStopVisible(false);
      _pendingManualStop = false;
    }
  });

  window.tracker.onFlightStart(data => {
    setTrackerUiConnected(true, true);
    setTrkStopVisible(true);
    _liveTrackPoints = [];
    if(trackPathLine){ trackPathLine.setLatLngs([]); trackPathGlow.setLatLngs([]); }
    if(data.aircraft) el('trkAircraftName').textContent = 'Appareil détecté : ' + data.aircraft;
    el('liveReportPanel').classList.add('hidden');
    el('liveTrackHint').textContent = 'Vol en cours de suivi — les phases et le rapport détaillé se complètent ci-dessous au fil du vol.';
    // Nouveau vol : on repart d'une télémétrie propre pour l'overlay live et on
    // (re)calcule la distance totale départ -> arrivée pour la progression en %.
    _overlayTelemetry = { callsign: el('callsign').value, dep: el('depIcao').value, arr: el('arrIcao').value, altFt:null, headingDeg:null, comFreqMhz:null, phase:null, distanceNm:null, progressPct:null };
    _overlayArrCoord = null;
    updateOverlayRouteDistance();
  });

  if(window.tracker.onFlightResumed) window.tracker.onFlightResumed(() => {
    setTrackerUiConnected(true, true);
    setTrkStopVisible(true);
    el('trkStatusMsg').textContent = 'Liaison rétablie : le vol continue.';
    el('trkStatusMsg').className = 'status-msg ok';
  });
  if(window.tracker.onGoAround) window.tracker.onGoAround(d => {
    if(window.FBNotice) FBNotice.show({ kind:'info', key:'go-around', sound:false, title:'Remise de gaz', text:`${d.icao || '—'} · hauteur minimale ${d.minAglFt} ft. Le suivi continue.`, ms:8000 });
  });
  if(window.tracker.onTouchAndGo) window.tracker.onTouchAndGo(() => { setTrackerUiConnected(true, true); });

  window.tracker.onTelemetry(data => {
    // v1.8 : ce qu'attend la clôture automatique une fois l'avion garé.
    const eh = el('trkEndHint');
    if(eh){
      const msg = data.endHint === 'engines' ? "🅿️ Avion garé : coupe les moteurs pour clôturer le vol (ou utilise le bouton ci-dessus)."
        : data.endHint === 'closing' ? '✅ Moteurs coupés : clôture du vol…'
        : data.endHint === 'parked' ? '🅿️ Avion immobile : le vol se clôture tout seul dans quelques secondes.' : '';
      eh.textContent = msg; eh.classList.toggle('hidden', !msg);
    }
    el('trkPhase').textContent = ({ idle:'—', ground:'Au sol / roulage', airborne:'En vol', landed:'Atterri / roulage' })[data.phase] || data.phase;
    el('trkAlt').textContent = Math.round(data.altFt).toLocaleString(FBI18N.locale()) + ' ft';
    el('trkIas').textContent = Math.round(data.iasKt) + ' kt';
    el('trkGs').textContent = Math.round(data.gsKt) + ' kt';
    el('trkVs').textContent = Math.round(data.vsFpm) + ' ft/min';
    el('trkHdg').textContent = Math.round(data.headingDeg) + '°';
    el('trkRadio').textContent = data.comFreqMhz != null ? data.comFreqMhz.toFixed(3) : '—';

    if(Number.isFinite(data.lat) && Number.isFinite(data.lon) && trackMap){
      const latlng = [data.lat, data.lon];
      if(!trackMap.hasLayer(trackPlaneMarker)) trackPlaneMarker.addTo(trackMap);
      updatePlaneMarker(trackPlaneMarker, latlng, data.headingDeg);
      if(data.phase === 'airborne'){
        // Un point tous les ~150 m suffit au tracé : la ligne reste légère même sur un long-courrier.
        const prev = _liveTrackPoints[_liveTrackPoints.length - 1];
        if(!prev || Math.abs(prev[0] - latlng[0]) + Math.abs(prev[1] - latlng[1]) > 0.0015){
          _liveTrackPoints.push(latlng);
          trackPathLine.addLatLng(latlng);
          trackPathGlow.addLatLng(latlng);
        }
      }
      if(db.trackFollow && !_trackMapZooming && !document.hidden && el('view-briefing').classList.contains('active')) trackMap.panTo(latlng, { animate:true, duration:0.5 });
    }

    // Overlay live personnalisable : champs instantanés (indicatif/route pris sur le
    // Briefing, le reste sur la télémétrie SimConnect).
    _overlayTelemetry.callsign = el('callsign').value;
    _overlayTelemetry.dep = el('depIcao').value;
    _overlayTelemetry.arr = el('arrIcao').value;
    _overlayTelemetry.altFt = data.altFt;
    _overlayTelemetry.headingDeg = data.headingDeg;
    _overlayTelemetry.comFreqMhz = data.comFreqMhz;
    if(!_overlayTelemetry.phase) _overlayTelemetry.phase = data.phase;
    renderLiveOverlayPreview();
    pushLiveOverlayTelemetry();
  });

  window.tracker.onFlightLanded(data => {
    setTrackerUiConnected(true, true); // le suivi continue jusqu'au parking (onFlightEnd, ou onFlightRejected dans v18.js)
    // Toucher des roues : progression forcée à 100 % pile à cet instant, plutôt que de
    // dépendre du calcul distance restante (qui peut ne pas retomber exactement à 0 NM).
    _overlayTelemetry.progressPct = 100;
    renderLiveOverlayPreview();
    pushLiveOverlayTelemetry();
    if(window.FBv15) FBv15.onLanded(data);
  });

  // Phases de vol + rapport détaillé qui se complètent directement dans l'app au fil
  // du vol (et pas seulement dans la vue synthétique de l'onglet Carte du Logbook une
  // fois le vol terminé) : réutilise les mêmes fonctions de rendu que la modale du
  // logbook (renderPhaseLegend / renderPhaseTable / renderProfileChart).
  if(window.tracker.onProgress){
    window.tracker.onProgress(data => {
      if(!data || !Array.isArray(data.phases) || !data.phases.length) return;
      // v2.7 : seuls les nouveaux points arrivent ; from = 0 quand le trajet repart de zéro.
      if(data.from === 0){
        _livePath = data.points;
        if(trackPathLine && _livePath.length > _liveTrackPoints.length){ // interface rechargée en vol : le tracé déjà parcouru revient
          _liveTrackPoints = _livePath.filter(p => p.lat != null).map(p => [p.lat, p.lon]);
          trackPathLine.setLatLngs(_liveTrackPoints); trackPathGlow.setLatLngs(_liveTrackPoints);
        }
      } else _livePath.push(...data.points);
      _liveProgress = data;
      el('liveTrackHint').textContent = `Vol en cours — ${minToHhmm(data.durationMin || 0)} écoulées, ${data.distanceNm || 0} NM parcourues.`;
      el('liveReportPanel').classList.remove('hidden');
      renderLiveReport();

      // Overlay live : distance parcourue + progression (% de la distance totale
      // départ -> arrivée saisie dans le Briefing) + phase courante plus précise
      // (ex. "Croisière", "Descente"...) que le statut brut idle/ground/airborne/landed.
      _overlayTelemetry.distanceNm = data.distanceNm;
      // Progression = distance RESTANTE jusqu'à l'arrivée (voir onTelemetry, mis à jour à
      // chaque tick avec la position courante) plutôt que distance parcourue / ligne droite,
      // qui dépassait 100 % avant le toucher des roues sur un trajet non direct.
      const lastPt = _livePath[_livePath.length - 1];
      if(lastPt && lastPt.lat != null && lastPt.lon != null && _overlayArrCoord && _overlayTotalRouteNm){
        const remainingNm = haversineNmRenderer(lastPt.lat, lastPt.lon, _overlayArrCoord.lat, _overlayArrCoord.lon);
        _overlayTelemetry.progressPct = Math.max(0, Math.min(99, Math.round(100 * (1 - remainingNm / _overlayTotalRouteNm))));
      } else if(!_overlayTotalRouteNm){
        _overlayTelemetry.progressPct = null;
      }
      const lastPhase = data.phases[data.phases.length - 1];
      if(lastPhase) _overlayTelemetry.phase = lastPhase.phase;
      renderLiveOverlayPreview();
      pushLiveOverlayTelemetry();
    });
  }

  window.tracker.onFlightEnd(async data => {
    setTrackerUiConnected(true, false);
    setTrkStopVisible(false);
    _lastTrackedFlight = data;
    _livePath = []; _liveProgress = null; // le rapport final prend la place du direct
    updateBriefingSaveVisibility();

    // Arrêt manuel via "Arrêter le vol & envoyer le PIREP" : un seul clic, donc pas d'étape
    // de relecture intermédiaire — on complète tous les champs et on enregistre directement.
    if(_pendingManualStop){
      _pendingManualStop = false;
      await applyTrackedFlightToLogbook(false);
      el('trkStatusMsg').textContent = 'Vol arrêté et PIREP envoyé dans le logbook (tous les champs complétés) ✓';
      el('trkStatusMsg').className = 'status-msg ok';
      window.tracker.clearPendingFlight();
      return;
    }

    // Fin de vol détectée automatiquement (parking + délai écoulé) : on affiche le résumé
    // et on laisse la main pour envoyer le PIREP ou ignorer ce vol (ex. faux positif).
    renderTrkResultPanel(data);
    window.tracker.clearPendingFlight(); // le vol a atteint le renderer, plus besoin de la sauvegarde de secours
  });
}

// Remplit le panneau de résultat post-vol (stats + rapport détaillé). Factorisé pour être
// réutilisé à la fois par la fin de vol normale (onFlightEnd ci-dessus) et par la récupération
// d'un vol resté en sauvegarde de secours après un crash/fermeture inattendue (voir
// checkForRecoverableFlight, appelée au démarrage de l'appli).
// v2.1 — assiette et angle de crabe au toucher (vols trackés à partir de la v2.1).
function fmtTdPitch(td){
  // Vols d'avant la v2.1 : assiette du point de toucher (1 Hz, signe SimConnect inversé).
  const v = td && (td.tdPitchDeg != null ? td.tdPitchDeg : (Number.isFinite(td.pitchDeg) ? -td.pitchDeg : null));
  if(v == null || !isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}°${v < 0 ? ' (nez bas)' : ''}`;
}
function fmtTdCrab(td){
  const v = td && td.crabDeg;
  if(v == null || !isFinite(v)) return '—';
  if(Math.abs(v) < 0.5) return '0° (aligné)';
  return `${Math.abs(v).toFixed(1)}° ${v > 0 ? 'à droite' : 'à gauche'}`;
}
// v2.7 — Ce qui sort d'un vol « un décollage, un atterrissage » : contacts, remises de gaz, pauses, coupures.
function flightEventsHtml(d){
  const out = [], land = d.landings || [], ga = d.goArounds || [], ck = d.clock || {};
  if(land.length > 1) out.push(`${land.length} atterrissages`, ...land.map((l, i) => `${i + 1}. ${escapeHtml(l.icao || '—')}${l.runway ? ' · ' + escapeHtml(l.runway) : ''} · ${FBShared.fmtFpm(l.fpm)}${l.touchAndGo ? ' · touch-and-go' : ''}`));
  if(land.length === 1 && land[0].uncertain) out.push('Contact peu après le décollage : à vérifier');
  if(ga.length) out.push(ga.length > 1 ? `${ga.length} remises de gaz` : '1 remise de gaz');
  if(ck.pausedSec >= 30) out.push(`Pause exclue de la durée : ${Math.round(ck.pausedSec / 60) || 1} min`);
  if(ck.simMin > (d.durationMin || 0) + 1) out.push(`Temps accéléré : ${minToHhmm(ck.simMin)} simulées`);
  if((ck.interruptions || []).length) out.push(`${ck.interruptions.length} coupure(s) de liaison pendant le vol`);
  return out.map(x => `<span>${x}</span>`).join('');
}
function renderTrkResultPanel(data){
  const dep = data.depGuess ? data.depGuess.icao : '----';
  const arr = data.arrGuess ? data.arrGuess.icao : '----';
  el('trkResRoute').textContent = `${dep} → ${arr}`;
  el('trkResDuration').textContent = minToHhmm(data.durationMin);
  el('trkResDistance').textContent = data.distanceNm + ' NM';
  el('trkResMaxAlt').textContent = data.maxAltFt.toLocaleString(FBI18N.locale()) + ' ft';
  el('trkResMaxIas').textContent = data.maxIasKt + ' kt';
  el('trkResLanding').textContent = data.landingRateFpm != null ? data.landingRateFpm + ' ft/min' : '—';
  el('trkResBounce').textContent = data.bounceCount ? `${data.bounceCount} rebond${data.bounceCount > 1 ? 's' : ''}` : 'Aucun';
  el('trkResEvents').innerHTML = flightEventsHtml(data);
  el('trkResEvents').classList.toggle('hidden', !el('trkResEvents').innerHTML);
  el('trkResMaxBank').textContent = (data.turnStats && data.turnStats.maxBankDeg)
    ? `${data.turnStats.maxBankDeg}°${data.turnStats.aggressiveTurnCount ? ' ⚠️' : (data.turnStats.steepTurnCount ? ' (serré)' : '')}`
    : '—';
  // v1.5 : facteur de charge, vent au toucher et note globale.
  const tdx = data.touchdown || {};
  el('trkResG').textContent = tdx.gForce != null ? tdx.gForce.toFixed(2) + ' G' : '—';
  el('trkResWind').textContent = tdx.windKt != null ? `${String(tdx.windDir ?? 0).padStart(3,'0')}°/${tdx.windKt} kt${tdx.crosswindKt != null ? ' · travers ' + Math.abs(tdx.crosswindKt) + ' kt' : ''}` : '—';
  const scx = FBShared.landingScore({ fpm: data.landingRateFpm, gForce: tdx.gForce, bounces: data.bounceCount || 0, zone: tdx.zone }, currentFlightCategory(data));
  el('trkResPitch').textContent = fmtTdPitch(tdx);
  el('trkResCrab').textContent = fmtTdCrab(tdx);
  el('trkResScore').innerHTML = scx ? `<span class="score-pill" style="--sc:${scx.color}">${scx.letter}</span> ${scx.score}/100${scoreDetail(scx)}` : '—';
  el('trkResultPanel').classList.remove('hidden');
  // Rapport final complet (avec la vraie phase d'atterrissage) à la place du live partiel.
  if(Array.isArray(data.phases) && data.phases.length){
    el('liveTrackHint').textContent = `Vol terminé — ${minToHhmm(data.durationMin || 0)}, ${data.distanceNm || 0} NM parcourues.`;
    el('liveReportPanel').classList.remove('hidden');
    renderPhaseLegend(data.path, 'liveReportLegend');
    renderPhaseTable(data.phases, 'liveReportPhaseRows');
    renderProfileChart(data.path, 'liveReportProfile');
  }
}

// Au démarrage : si une sauvegarde de secours existe (vol tracké puis appli fermée/plantée
// avant l'envoi manuel du PIREP), on la propose immédiatement plutôt que de la perdre en
// silence. "final:false" = vol interrompu en plein trajet (crash en vol) ; "final:true" =
// vol correctement terminé mais jamais confirmé dans le logbook avant la fermeture.
async function checkForRecoverableFlight(){
  try {
    const snapshot = await window.tracker.loadPendingFlight();
    if(snapshot && snapshot.live){ setTrackerUiConnected(true, true); setTrkStopVisible(true); return; }
    if(!snapshot || !snapshot.result) return;
    _lastTrackedFlight = snapshot.result;
    updateBriefingSaveVisibility();
    renderTrkResultPanel(snapshot.result);
    setTimeout(() => { if(window.FBv18) FBv18.onRecovered(snapshot); }, 800);
    el('trkStatusMsg').textContent = snapshot.final
      ? '⚠️ Vol récupéré après une fermeture inattendue — vérifie les infos puis envoie le PIREP (ou ignore-le ci-dessous).'
      : '⚠️ Vol interrompu (crash/fermeture en plein trajet) — récupération partielle, certaines données (atterrissage, carburant) manquent. Vérifie avant d\'envoyer.';
    el('trkStatusMsg').className = 'status-msg warn';
  } catch(e) { /* pas de sauvegarde à récupérer, ou lecture impossible — on continue normalement */ }
}

// Remplit TOUS les champs du formulaire logbook à partir du vol tracké : les champs saisis
// dans le Briefing (indicatif, appareil, règles VFR/IFR) autant que les données mesurées par
// le tracker (dép/arr devinés, durée, trajet, stats). Avant : seuls dép/arr/durée/remarques
// étaient repris, laissant indicatif/appareil/règles vides dans le PIREP envoyé.
function populateLogbookFieldsFromTrackedFlight(data){
  resetLogbookForm();
  el('lbDate').value = data.startedAt.slice(0,10);
  el('lbCallsign').value = el('callsign').value.trim();
  const dep = el('depIcao').value.trim().toUpperCase() || (data.depGuess ? data.depGuess.icao : '');
  const arr = el('arrIcao').value.trim().toUpperCase() || (data.arrGuess ? data.arrGuess.icao : '');
  el('lbDep').value = dep;
  el('lbArr').value = arr;
  // Appareil, dans cet ordre :
  //  1. l'avion du hangar reconnu (Briefing ou nom détecté dans le simulateur) → son NOM dans
  //     le Hangar (v2.5 : « A320-200 » plutôt que le code OACI « A320 », sinon les heures de vol
  //     par appareil se rangeaient sous le code OACI et il fallait corriger à la main) ;
  //  2. le code OACI du plan SimBrief importé (si le champ Appareil n'a pas été modifié depuis) ;
  //  3. le champ Appareil du Briefing tel quel ;
  //  4. le nom brut envoyé par le simulateur (variable TITLE = nom de la livrée, ex :
  //     « FlyByWire A320neo Air France F-HBNA »), faute de mieux.
  const briefAc = el('aircraft').value.trim();
  const hgMatch = FBShared.suggestHangarAircraft(db.hangar, briefAc, data.simAircraft);
  const sbIcao = state.simbriefAcIcao && briefAc === (state.simbriefAcName || '').trim() ? state.simbriefAcIcao : '';
  el('lbAircraft').value = (hgMatch && hgMatch.name) || sbIcao || briefAc || data.simAircraft || '';
  populateHangarSelect();
  el('lbHangar').value = hgMatch ? hgMatch.id : '';
  setLbRules(state.rules === 'IFR' ? 'IFR' : 'VFR');
  el('lbDuration').value = minToHhmm(data.durationMin);
  el('lbNetwork').value = '';
  populateCareerSelect();
  el('lbCareer').value = '';
  el('lbPirep').value = 'none';
  const remarksBits = [
    `Distance : ${data.distanceNm} NM`,
    `Altitude max : ${data.maxAltFt} ft`,
    `Vitesse max : ${data.maxIasKt} kt`,
    data.landingRateFpm != null ? `Atterrissage : ${data.landingRateFpm} ft/min` : null,
    data.bounceCount ? `${data.bounceCount} rebond${data.bounceCount > 1 ? 's' : ''} au toucher` : null,
    (data.landings || []).length > 1 ? `${data.landings.length} atterrissages dont ${data.landings.filter(l => l.touchAndGo).length} touch-and-go` : null,
    (data.goArounds || []).length ? `Remises de gaz : ${data.goArounds.length}` : null,
    data.touchdown && data.touchdown.zone ? `Toucher : piste ${data.touchdown.zone.runway}, ${FBShared.fmtLen(data.touchdown.zone.distanceFromThresholdFt)} après le seuil, ${FBShared.fmtLen(data.touchdown.zone.lateralOffsetFt || 0)} à ${data.touchdown.zone.side}` : null,
    data.turnStats && data.turnStats.maxBankDeg ? `Virage max : ${data.turnStats.maxBankDeg}°${data.turnStats.aggressiveTurnCount ? ' (' + data.turnStats.aggressiveTurnCount + ' virage(s) engagé(s) >' + 45 + '°)' : (data.turnStats.steepTurnCount ? ' (' + data.turnStats.steepTurnCount + ' virage(s) serré(s))' : '')}` : null,
    data.fuelUsedLbs != null ? `Carburant utilisé : ${FBShared.fmtFuel(data.fuelUsedLbs, FBAircraftUi.units())}` : null
  ].filter(Boolean);
  const briefingNotes = el('notes').value.trim();
  const tdw = data.touchdown || {};
  if(tdw.gForce != null) remarksBits.push(`Facteur de charge : ${tdw.gForce.toFixed(2)} G`);
  if(tdw.windKt != null) remarksBits.push(`Vent au toucher : ${String(tdw.windDir ?? 0).padStart(3,'0')}°/${tdw.windKt} kt${tdw.crosswindKt != null ? ' (travers ' + Math.abs(tdw.crosswindKt) + ' kt)' : ''}`);
  // v1.5 : note d'atterrissage et vol de nuit calculés une fois pour toutes à l'enregistrement.
  const landScore = FBShared.landingScore({ fpm: data.landingRateFpm, gForce: tdw.gForce, bounces: data.bounceCount || 0, zone: tdw.zone }, currentFlightCategory(data));
  const divertedFrom = window.FBOpsUi && FBOpsUi.flightExtras().divertedFrom;
  if(divertedFrom) remarksBits.push(`Déroutement, destination prévue : ${divertedFrom}`);
  if(landScore) remarksBits.push(`Note d'atterrissage : ${landScore.letter} (${landScore.score}/100)`);
  const nightAt = tdw.lat != null ? FBShared.isNightAt(tdw.lat, tdw.lon, tdw.ts || data.endedAt || data.startedAt) : null;
  el('lbRemarks').value = 'Vol tracké automatiquement — ' + remarksBits.join(' · ') + (briefingNotes ? ' · Notes de briefing : ' + briefingNotes : '');
  // Trajet complet + segmentation de phases + zone de toucher, associés au vol du logbook.
  _pendingTrackData = {
    landingScore: landScore ? { score: landScore.score, letter: landScore.letter } : null,
    night: nightAt,
    path: data.path, phases: data.phases, touchdown: data.touchdown, takeoff: data.takeoff || null,
    distanceNm: data.distanceNm, maxAltFt: data.maxAltFt, maxIasKt: data.maxIasKt,
    landingRateFpm: data.landingRateFpm, fuelUsedLbs: data.fuelUsedLbs,
    ...(data.parked ? { parked: data.parked } : {}),
    bounceCount: data.bounceCount, turnStats: data.turnStats,
    // Seulement quand il y a quelque chose à dire : le fichier de données reste léger.
    ...((data.landings || []).length > 1 || (data.landings || []).some(l => l.uncertain) ? { landings: data.landings } : {}),
    ...((data.goArounds || []).length ? { goArounds: data.goArounds } : {}),
    ...(data.clock ? { clock: data.clock } : {}),
    ...(window.FBOpsUi ? FBOpsUi.flightExtras() : {}),
    depGuess: data.depGuess, arrGuess: data.arrGuess,
    simAircraft: data.simAircraft || null,
    simulator: data.simulator || null
  };
}

// Envoie le PIREP du vol tracké dans le logbook en un seul clic : remplit tous les champs
// (voir populateLogbookFieldsFromTrackedFlight) ET enregistre directement — plus besoin d'un
// second clic sur "Enregistrer le vol" une fois basculé sur l'onglet Logbook. Par défaut on
// bascule sur l'onglet Logbook pour montrer le résultat ; passer `false` pour rester sur le
// Briefing (utilisé par l'arrêt manuel, qui affiche déjà une confirmation sur place).
async function applyTrackedFlightToLogbook(switchToLogbook){
  if(!_lastTrackedFlight) return;
  const data = _lastTrackedFlight;
  const v18ctx = window.FBv18 ? await FBv18.beforePirep(data) : null; // v1.8 : toast « Annuler » + briefing remis à zéro
  populateLogbookFieldsFromTrackedFlight(data);
  if(window.FBv15) await FBv15.attachFlightShots(data);
  if(window.FBCabin) await FBCabin.attachToTrack(data);
  const idsBefore = new Set(db.logbook.map(f => f.id));
  await saveLogbookEntry();
  dismissTrackedFlight();
  if(v18ctx) FBv18.afterPirep(v18ctx);
  const saved = db.logbook.find(f => !idsBefore.has(f.id));
  if(saved && window.FBCabin && FBCabin.afterFlightSaved) FBCabin.afterFlightSaved(saved.id); // v1.9 — publication GitHub Pages
  if(switchToLogbook !== false) switchView('logbook');
}

function dismissTrackedFlight(){
  _lastTrackedFlight = null;
  el('trkResultPanel').classList.add('hidden');
  updateBriefingSaveVisibility();
  window.tracker.clearPendingFlight();
}

