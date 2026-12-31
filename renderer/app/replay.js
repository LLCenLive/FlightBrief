/* ---------------- Modale carte de trajet + relecture détaillée (depuis le logbook) ---------------- */
// flightId : identifiant dans le carnet, ou un vol reçu en fichier ({ viewOnly:true, … }), montré sans y être ajouté.
function openRouteModal(flightId){
  const f = typeof flightId === 'object' ? flightId : db.logbook.find(x => x.id === flightId);
  if(!f || !f.trackData) return;
  const td = f.trackData;
  el('routeModalTitle').textContent = `Trajet — ${f.callsign || 'Vol'} (${f.dep || '----'} → ${f.arr || '----'})`;
  el('routeModalStats').innerHTML = `
    <div class="tstat"><div class="cap">Distance</div><div class="val">${td.distanceNm ?? '—'} NM</div></div>
    <div class="tstat"><div class="cap">Altitude max</div><div class="val">${td.maxAltFt ?? '—'} ft</div></div>
    <div class="tstat"><div class="cap">Vitesse max</div><div class="val">${td.maxIasKt ?? '—'} kt</div></div>
    <div class="tstat"><div class="cap">Atterrissage</div><div class="val">${(td.landingRateFpm ?? td.landingRate) != null ? (td.landingRateFpm ?? td.landingRate) + ' ft/min' : '—'}</div></div>
    <div class="tstat"><div class="cap">Rebonds</div><div class="val">${td.bounceCount ? td.bounceCount : 'Aucun'}</div></div>
    <div class="tstat"><div class="cap">Virage max</div><div class="val">${(td.turnStats && td.turnStats.maxBankDeg) ? td.turnStats.maxBankDeg + '°' : '—'}</div></div>
  `;

  const hasDetailed = Array.isArray(td.phases) && td.phases.length > 0;
  el('routeModalDetailed').classList.toggle('hidden', !hasDetailed);
  el('routeModalLegend').innerHTML = '';

  if(hasDetailed){
    // Légende des phases réellement présentes dans ce vol
    renderPhaseLegend(td.path, 'routeModalLegend');

    renderPhaseTable(td.phases);
    renderProfileChart(td.path);
    if(td.touchdown) td.touchdown._score = FBShared.flightLandingScore(f);
    renderTouchdownPanel(td.touchdown, td.turnStats, td.takeoff);
    if(td.touchdown) delete td.touchdown._score;
  }
  if(window.FBv15) FBv15.renderApproach3D(f);
  FBv23.onRouteModal(f);
  if(window.FBv26) FBv26.renderDebrief(f);
  if(window.FBOpsUi) FBOpsUi.renderFix(f);
  if(window.FBShareUi) FBShareUi.renderFlight(f);
  el('routeModalOverlay').classList.toggle('view-only', !!f.viewOnly);

  el('routeModalOverlay').classList.remove('hidden');
  setTimeout(() => {
    if(!modalMap && window.L){
      modalMap = L.map('routeModalMap', { attributionControl:true, zoomControl:true });
      darkTileLayer().addTo(modalMap);
      styleMapShell(modalMap);
    }
    modalPhaseLayers.forEach(l => modalMap.removeLayer(l));
    modalPhaseLayers = [];

    const addGlowLine = (pts, color, weight) => {
      modalPhaseLayers.push(L.polyline(pts, { color, weight: weight + 5, opacity:.16 }).addTo(modalMap));
      modalPhaseLayers.push(L.polyline(pts, { color, weight, opacity:.95 }).addTo(modalMap));
    };

    const path = td.path || [];
    if(hasDetailed){
      // Un segment de polyligne par sous-phase contiguë, coloré selon PHASE_META
      let current = null;
      path.forEach(p => {
        const ph = p.subPhase || p.phase;
        if(!current || current.phase !== ph){
          if(current && current.pts.length > 1) addGlowLine(current.pts, phaseMeta(current.phase).color, 3.5);
          current = { phase: ph, pts: [] };
        }
        current.pts.push([p.lat, p.lon]);
      });
      if(current && current.pts.length > 1) addGlowLine(current.pts, phaseMeta(current.phase).color, 3.5);
    } else {
      addGlowLine(path.map(p => [p.lat, p.lon]), '#54d6e8', 2.5);
    }

    if(td.touchdown){
      modalPhaseLayers.push(L.circleMarker([td.touchdown.lat, td.touchdown.lon], { radius:6, color:'#ff5c5c', weight:2, fillColor:'#ff5c5c', fillOpacity:.9 }).addTo(modalMap));
    }

    const allPts = path.map(p => [p.lat, p.lon]);
    if(allPts.length > 1){
      modalMap.fitBounds(L.latLngBounds(allPts), { padding:[24,24] });
    } else if(allPts.length === 1){
      modalMap.setView(allPts[0], 12);
    } else {
      modalMap.setView([46.6,2.4], 4);
    }
    modalMap.invalidateSize();
  }, 30);
}

function renderPhaseTable(phases, targetId){
  el(targetId || 'routeModalPhaseRows').innerHTML = phases.map(p => {
    const m = phaseMeta(p.phase);
    return `<tr>
      <td><span class="dot" style="background:${m.color}"></span></td>
      <td>${m.label}</td>
      <td>${fmtDuration(p.durationSec)}</td>
      <td>${p.distanceNm ? p.distanceNm + ' NM' : '—'}</td>
      <td>${p.minAltFt === p.maxAltFt ? p.maxAltFt + ' ft' : p.minAltFt + '–' + p.maxAltFt + ' ft'}</td>
      <td>${p.avgIasKt} kt / ${p.maxIasKt} kt</td>
    </tr>`;
  }).join('');
}

// Petit graphe altitude + vitesse en SVG pur (pas de dépendance de charting).
// Un point sur n, en gardant toujours le dernier.
function thinPath(path, max){
  const step = Math.ceil(path.length / max);
  return step <= 1 ? path : path.filter((p, i) => i % step === 0 || i === path.length - 1);
}
function renderProfileChart(path, targetId){
  const target = el(targetId || 'routeModalProfile');
  if(!path || path.length < 2){ target.innerHTML = ''; return; }
  const w = 860, h = 150, padL = 42, padR = 10, padT = 10, padB = 18;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const maxAlt = path.reduce((m, p) => Math.max(m, p.altFt || 0), 1);
  const maxIas = path.reduce((m, p) => Math.max(m, p.iasKt || 0), 1);
  const t0 = path[0].ts, t1 = path[path.length-1].ts || t0 + 1;
  // 860 px de large : au-delà d'environ un point par pixel, le tracé ne gagne plus rien.
  const line = thinPath(path, 900);
  const xAt = ts => padL + ((ts - t0) / (t1 - t0 || 1)) * plotW;
  const yAlt = a => padT + plotH - (a / maxAlt) * plotH;
  const yIas = s => padT + plotH - (s / maxIas) * plotH;

  const altPts = line.map(p => `${xAt(p.ts).toFixed(1)},${yAlt(p.altFt||0).toFixed(1)}`).join(' ');
  const iasPts = line.map(p => `${xAt(p.ts).toFixed(1)},${yIas(p.iasKt||0).toFixed(1)}`).join(' ');

  // Bandes de fond colorées par phase, pour situer visuellement le profil
  let bands = '';
  let segStart = 0;
  for(let i=1;i<=path.length;i++){
    const changed = i===path.length || (path[i].subPhase||path[i].phase) !== (path[segStart].subPhase||path[segStart].phase);
    if(changed){
      const x1 = xAt(path[segStart].ts), x2 = xAt(path[i-1].ts);
      const color = phaseMeta(path[segStart].subPhase||path[segStart].phase).color;
      bands += `<rect x="${x1.toFixed(1)}" y="${padT}" width="${Math.max(1,(x2-x1)).toFixed(1)}" height="${plotH}" fill="${color}" opacity="0.12"></rect>`;
      segStart = i;
    }
  }

  const svg = `<svg class="profile-chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    ${bands}
    <text class="axis-label" x="${padL}" y="${padT+8}">${Math.round(maxAlt).toLocaleString(FBI18N.locale())} ft</text>
    <text class="axis-label" x="${padL}" y="${h-4}">0 ft</text>
    <polyline class="alt-line" points="${altPts}"></polyline>
    <polyline class="ias-line" points="${iasPts}"></polyline>
  </svg>
  <div class="profile-legend">
    <span><span class="swatch alt"></span>Altitude (max ${Math.round(maxAlt).toLocaleString(FBI18N.locale())} ft)</span>
    <span><span class="swatch ias"></span>Vitesse IAS (max ${Math.round(maxIas)} kt)</span>
  </div>`;
  target.innerHTML = svg;
}

// Légende des phases réellement présentes dans un trajet donné — partagée par la
// modale du logbook et le rapport en direct de la page Briefing.
function renderPhaseLegend(path, targetId){
  const presentPhases = [...new Set((path || []).map(p => p.subPhase || p.phase).filter(Boolean))];
  el(targetId).innerHTML = presentPhases.map(p => {
    const m = phaseMeta(p);
    return `<span class="item"><span class="dot" style="background:${m.color}"></span>${m.label}</span>`;
  }).join('');
}

// v2.2 — Récap décollage / atterrissage du logbook, rangé par cartes : Atterrissage (taux,
// G, schéma de piste, position et attitude au toucher), Vent, Décollage, Virages. Chaque
// carte aligne ses valeurs en lignes « libellé … valeur » plutôt qu'en tuiles éparpillées.
// Douceur et précision séparées : un toucher doux n'importe où n'est pas un atterrissage précis.
function scoreDetail(sc){
  return `<div class="hint score-detail" data-no-i18n>${[`Douceur ${sc.soft}/100`, sc.precision != null ? `Précision ${sc.precision}/100` : 'Position inconnue', sc.partial ? `Note partielle, non mesuré : ${sc.missing.map(m => FBI18N.tr(m)).join(', ')}` : ''].filter(Boolean).map(x => FBI18N.tr(x)).join(' · ')}</div>`;
}
function renderTouchdownPanel(touchdown, turnStats, takeoff){
  const container = el('routeModalTouchdown');
  const nf = v => Number(v).toLocaleString(FBI18N.locale()), len = FBShared.fmtLen;
  const kv = rows => `<dl class="td2-kv">${rows.filter(Boolean).map(([k, v, tip]) => `<div${tip ? ` title="${escapeHtml(tip)}"` : ''}><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const card = (title, badge, body, cls) => `<section class="td2-card${cls ? ' ' + cls : ''}"><h5><span>${title}</span>${badge ? `<span class="td2-badge">${escapeHtml(badge)}</span>` : ''}</h5>${body}</section>`;
  const side = s => s === 'droite' ? 'à droite' : 'à gauche';

  // --- Virages ---
  const turnsCard = (turnStats && turnStats.totalTurns) ? card('Virages en vol', null, kv([
    ['Virages', turnStats.totalTurns],
    ['Inclinaison max', `${turnStats.maxBankDeg}°`],
    ['Serrés (&gt;30°)', turnStats.steepTurnCount],
    ['Engagés (&gt;45°)', turnStats.aggressiveTurnCount]
  ])) : '';

  // --- Décollage ---
  let depCard = '';
  if(takeoff && (takeoff.liftoffTs != null || takeoff.zone)){
    const kz = takeoff.zone;
    const p = takeoff.liftoffPitchDeg;
    depCard = card('Décollage', kz && kz.thresholdIdent ? 'RWY ' + kz.thresholdIdent : null, kv([
      ['Vitesse au décollage', takeoff.liftoffIasKt != null ? `${takeoff.liftoffIasKt} kt` : '—', 'Vitesse indiquée au moment où les roues quittent le sol'],
      takeoff.liftoffDistFt != null ? ['Roues en l\'air à', `${len(takeoff.liftoffDistFt)} <small>· ${takeoff.liftoffPct} %</small>`, 'Distance depuis le seuil de la piste de départ'] : null,
      p != null && isFinite(p) ? ['Assiette', `${p > 0 ? '+' : ''}${p.toFixed(1)}°`] : null,
      kz && kz.lengthFt ? ['Longueur de piste', len(kz.lengthFt)] : null
    ]), 'td2-dep');
  }

  if(!touchdown){
    container.innerHTML = (depCard || turnsCard)
      ? `<div class="td2"><div class="hint">Pas de donnée de toucher des roues pour ce vol.</div><div class="td2-grid td2-grid-side">${depCard}${turnsCard}</div></div>`
      : '<div class="hint">Pas de donnée de toucher des roues pour ce vol.</div>';
    return;
  }
  const zone = touchdown.zone;
  const fpm = touchdown.vsFpm;
  const sc = touchdown._score;
  const scoreHtml = sc ? `<div class="score-breakdown">
      <div class="score-big" style="--sc:${sc.color}"><span class="l">${sc.letter}</span><span class="n">${sc.score}<small>/100</small></span></div>
      <div class="score-parts">${scoreDetail(sc)}${sc.parts.map(p => `<div class="sp"><span>${escapeHtml(p.label)}</span><div class="sp-bar"><i style="width:${Math.round(100 * p.pts / p.max)}%"></i></div><b>${p.pts}/${p.max}</b></div>`).join('')}</div>
    </div>` : '';

  // --- Atterrissage ---
  const exact = touchdown.measure === 'touchdown-velocity';
  const hero = `<div class="td2-hero">
      <div><b>${fpm != null ? fpm : '—'}</b><span>ft/min${exact ? ' <sup title="Valeur exacte mesurée par le simulateur à l\'impact">✓</sup>' : ''}</span><em>Taux de descente</em></div>
      <div><b>${touchdown.gForce != null ? touchdown.gForce.toFixed(2) : '—'}</b><span>G</span><em>Facteur de charge</em></div>
    </div>`;
  const diagram = zone ? `<div class="td2-rwy">${FBShared.runwayDiagramSvg(zone, { width: 360, height: 96, fluid: true })}</div>` : '';
  const landCard = card('Atterrissage', zone ? 'RWY ' + (zone.thresholdIdent || zone.runway) : 'Piste non identifiée', hero + diagram + kv([
    ['Distance du seuil', zone ? `${len(zone.distanceFromThresholdFt)} <small>· ${zone.percentAlongRunway} %</small>` : '—'],
    zone && zone.lengthFt ? ['Piste restante', len(Math.max(0, zone.lengthFt - zone.distanceFromThresholdFt))] : null,
    ['Écart latéral', zone ? (zone.lateralOffsetFt ? `${len(zone.lateralOffsetFt)} ${side(zone.side)}` : 'Dans l\'axe') : '—'],
    ['Assiette', fmtTdPitch(touchdown)],
    ['Angle de crabe', fmtTdCrab(touchdown), 'Écart entre l\'axe de l\'avion et sa trajectoire au contact']
  ]), 'td2-land');

  // --- Vent ---
  let windCard = '';
  if(touchdown.windKt != null){
    const xw = touchdown.crosswindKt, hw = touchdown.headwindKt;
    windCard = card('Vent au toucher', null, `<div class="td2-hero td2-hero-sm"><div><b>${String(touchdown.windDir ?? 0).padStart(3, '0')}°</b><span>/ ${touchdown.windKt} kt</span></div></div>` + kv([
      xw != null ? ['Traversier', Math.abs(xw) < 1 ? '0 kt' : `${Math.abs(xw)} kt <small>${xw >= 0 ? 'de droite' : 'de gauche'}</small>`] : null,
      hw != null ? [hw >= 0 ? 'Vent de face' : 'Vent arrière', `${Math.abs(hw)} kt`] : null
    ]));
  }

  container.innerHTML = `<div class="td2">
    ${scoreHtml}
    <div class="td2-grid">
      ${landCard}
      <div class="td2-side">${windCard}${depCard}${turnsCard}</div>
    </div>
  </div>`;
}

// v2.2 — Réglages rangé en sous-onglets (Carte de briefing / Application / Mobile / Données).
function adminShow(sec){
  const btns = document.querySelectorAll('.admin-nav button');
  if(![...btns].some(b => b.dataset.admin === sec)) sec = 'card';
  btns.forEach(b => { const on = b.dataset.admin === sec; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
  document.querySelectorAll('.admin-sec').forEach(d => d.classList.toggle('hidden', d.dataset.admin !== sec));
  try { localStorage.setItem('fbAdminSec', sec); } catch(e) { /* stockage indisponible */ }
}
document.addEventListener('DOMContentLoaded', () => { let sec = null; try { sec = localStorage.getItem('fbAdminSec'); } catch(e) { /* rien */ } if(sec) adminShow(sec); });

function closeRouteModal(){
  el('routeModalOverlay').classList.add('hidden');
  if(window.FBv15) FBv15.disposeApproach3D();
}

