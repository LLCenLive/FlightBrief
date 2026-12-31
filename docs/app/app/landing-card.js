(function(){
'use strict';
const FBv15 = window.FBv15;
const { fx, alertsCfg } = FBv15;
const esc = s => escapeHtml(s == null ? '' : String(s));

/* =========================================================
   2. CARTE D'ATTERRISSAGE
   ========================================================= */
function landingAlertData(d){
  const cat = currentFlightCategory(d);
  const zone = d.zone || (d.touchdown && d.touchdown.zone) || null;
  const sc = FBShared.landingScore({ fpm: d.landingRate, gForce: d.gForce, bounces: d.bounceCount || 0, zone }, cat);
  const grade = FBShared.landingGrade(d.landingRate, cat);
  return {
    fpm: d.landingRate, gForce: d.gForce, bounces: d.bounceCount || 0,
    partial: !!(sc && sc.partial), score: sc ? sc.score : null, letter: sc ? sc.letter : null, color: sc ? sc.color : '#7c8894',
    gradeLabel: grade ? grade.label.replace(/\s*\(.*\)$/, '') : null, gradeColor: grade ? grade.color : null,
    windDir: d.windDir, windKt: d.windKt, crosswindKt: d.crosswindKt, headwindKt: d.headwindKt,
    pitchDeg: d.pitchDeg != null ? d.pitchDeg : null, crabDeg: d.crabDeg != null ? d.crabDeg : null,
    icao: d.arr ? d.arr.icao : null, airport: d.arr ? d.arr.name : null,
    zone: zone ? { runway: zone.runway, lengthFt: zone.lengthFt, distanceFromThresholdFt: zone.distanceFromThresholdFt, percentAlongRunway: zone.percentAlongRunway, lateralOffsetFt: zone.lateralOffsetFt, side: zone.side,
      distText: FBShared.fmtLen(zone.distanceFromThresholdFt || 0), offText: FBShared.fmtLen(zone.lateralOffsetFt || 0) } : null,
    callsign: (el('callsign').value || '').trim() || null
  };
}
FBv15.onLanded = function(d){
  if(!d || d.landingRate == null) return;
  const a = landingAlertData(d);
  FBv15.lastLandingCard = a; // repris par la carte postale (v1.7)
  FBv23.onLanding(a, showLandingToast(a));
  if(window.alerts && alertsCfg().types.landing) window.alerts.push({ type: 'landing', title: 'Atterrissage', data: a });
  if(window.twitch) window.twitch.landingInfo({ fpm: a.fpm, icao: a.icao, gForce: a.gForce, grade: a.letter, bounces: a.bounces });
};

function landingCardHtml(a){
  const wind = a.windKt != null ? `${String(a.windDir ?? 0).padStart(3,'0')}/${a.windKt}` : '—';
  const xw = a.crosswindKt != null ? `${Math.abs(a.crosswindKt)} kt` : '—';
  return `<div class="lc-top">
      <div class="lc-letter" style="--sc:${a.color}">${esc(a.letter || '—')}</div>
      <div class="lc-main">
        <div class="lc-eyebrow">Atterrissage${a.icao ? ' · ' + esc(a.icao) : ''}${a.zone ? ' · piste ' + esc(a.zone.runway.split('/')[0]) : ''}</div>
        <div class="lc-fpm">${esc(FBShared.fmtFpm(a.fpm))}</div>
        <div class="lc-grade" style="color:${a.gradeColor || 'inherit'}">${esc(a.gradeLabel || '')}${a.score != null ? ` · ${a.score}/100` : ''}${a.partial ? ' · note partielle' : ''}</div>
      </div>
    </div>
    <div class="lc-stats">
      <div><span>Facteur G</span><b>${a.gForce != null ? a.gForce.toFixed(2) : '—'}</b></div>
      <div><span>Rebonds</span><b>${a.bounces || 0}</b></div>
      <div><span>Vent</span><b>${wind}</b></div>
      <div><span>Travers</span><b>${xw}</b></div>
      ${a.pitchDeg != null ? `<div><span>Assiette</span><b>${a.pitchDeg > 0 ? '+' : ''}${(+a.pitchDeg).toFixed(1)}°</b></div>` : ''}
      ${a.crabDeg != null ? `<div><span>Crabe</span><b>${Math.abs(a.crabDeg).toFixed(1)}°${Math.abs(a.crabDeg) >= 0.5 ? (a.crabDeg > 0 ? ' D' : ' G') : ''}</b></div>` : ''}
    </div>
    ${a.zone ? `<div class="lc-rwy">${FBShared.runwayDiagramSvg(a.zone, { width: 300, height: 70, fluid: true })}</div>` : ''}`;
}
function showLandingToast(a){ return fx(landingCardHtml(a), 'fx-landing', 14000); }

Object.assign(FBv15, { showLandingToast });
})();
