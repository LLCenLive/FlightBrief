(function(){
'use strict';
const FBv15 = window.FBv15;
const $ = id => document.getElementById(id);
const nm = (a, b) => FBShared.haversineNm(a.lat, a.lon, b.lat, b.lon);

/* =========================================================
   1. TOD + ETA EN DIRECT
   ---------------------------------------------------------
   Avec un OFP SimBrief qui correspond au vol (même départ/arrivée) : distance restante
   le long de la route (points du navlog) et position du point TOD calculé par SimBrief.
   Sinon : distance directe jusqu'à l'arrivée du Briefing et TOD estimé sur une pente de
   3° (≈ 318 ft par NM) depuis l'altitude actuelle jusqu'à l'altitude du terrain.
   ========================================================= */
const etaState = { arrIcao: null, arr: null, lastVs: [] };

function routeOfp(arrIcao, depIcao){
  const nav = window.FBNavUi && FBNavUi.route(); // v2.6 : repères VFR posés à la main
  if(nav) return nav;
  const o = db.ofp;
  if(!o || !Array.isArray(o.navlog) || o.navlog.length < 2) return null;
  if(arrIcao && o.arr && o.arr !== arrIcao) return null;
  if(depIcao && o.dep && o.dep !== depIcao) return null;
  return o;
}
function legsSum(fixes, from, to){
  let d = 0;
  for(let i = from; i < to; i++) d += nm(fixes[i], fixes[i + 1]);
  return d;
}
async function ensureArrAirport(icao){
  if(etaState.arrIcao === icao) return etaState.arr;
  etaState.arrIcao = icao; etaState.arr = null;
  if(!icao) return null;
  try{ etaState.arr = await window.api.lookupAirport(icao); }catch(e){ etaState.arr = null; }
  return etaState.arr;
}
function computeEta(t){
  const arrIcao = (el('arrIcao').value || '').trim().toUpperCase();
  const depIcao = (el('depIcao').value || '').trim().toUpperCase();
  ensureArrAirport(arrIcao);
  const out = { etaIso: null, etaMin: null, todMin: null, todNm: null, todState: null, remainingNm: null, source: null };
  if(t.lat == null || t.lon == null) return out;
  const pos = { lat: t.lat, lon: t.lon };
  const gs = t.gsKt || 0;
  etaState.lastVs.push(t.vsFpm || 0); if(etaState.lastVs.length > 20) etaState.lastVs.shift();
  const vsAvg = etaState.lastVs.reduce((a, b) => a + b, 0) / etaState.lastVs.length;

  const o = routeOfp(arrIcao, depIcao);
  if(o && o.vfr){
    out.remainingNm = FBNavUi.follow(pos).remainingNm;
    out.todNm = out.remainingNm - Math.max(0, ((t.altFt || 0) - ((etaState.arr && etaState.arr.elevFt) || 0) - 1000) / 318);
    out.source = 'nav';
  } else if(o){
    const fx = o.navlog;
    let k = 0, best = Infinity;
    fx.forEach((f, i) => { const d = nm(pos, f); if(d < best){ best = d; k = i; } });
    // Point « suivant » : le plus proche s'il est encore devant nous, sinon celui d'après.
    let next = k;
    if(k < fx.length - 1){
      const leg = nm(fx[k], fx[k + 1]);
      if(nm(pos, fx[k + 1]) <= leg + 0.5) next = k + 1;
    }
    out.remainingNm = nm(pos, fx[next]) + legsSum(fx, next, fx.length - 1);
    const tod = fx.findIndex(f => f.id === 'TOD');
    if(tod >= 0){
      if(tod >= next) out.todNm = nm(pos, fx[next]) + legsSum(fx, next, tod);
      else out.todState = 'passed';
    }
    out.source = 'ofp';
  } else if(etaState.arr){
    out.remainingNm = nm(pos, etaState.arr);
    const elev = etaState.arr.elevFt || 0;
    const descentNm = Math.max(0, ((t.altFt || 0) - elev - 1500) / 318) + 5; // 3° + ~5 NM de palier/approche
    out.todNm = out.remainingNm - descentNm;
    out.source = 'direct';
  }
  if(out.todNm != null && out.todNm <= 0){ out.todState = vsAvg < -300 ? 'passed' : 'now'; out.todNm = 0; }
  if(out.todState !== 'passed' && vsAvg < -700 && (t.altFt || 0) < ((db.ofp && db.ofp.cruiseAltFt) || 99999) - 2000 && out.todNm != null && out.todNm < 40) out.todState = 'passed';
  if(gs >= 50 && out.remainingNm != null){
    const rate = window.FBLong ? FBLong.rateOf(t.sys && t.sys.simRate) : 1; // v2.6 : minutes réelles, même en temps accéléré
    out.etaMin = out.remainingNm / gs * 60 / rate;
    out.etaIso = new Date(Date.now() + out.etaMin * 60000).toISOString();
    if(out.todNm != null && out.todState !== 'passed') out.todMin = out.todNm / gs * 60 / rate;
  }
  return out;
}
function renderEtaTiles(r){
  const tod = $('trkTod'), eta = $('trkEta'), src = $('trkEtaSource');
  if(!tod) return;
  if(!r){ tod.textContent = '—'; eta.textContent = '—'; src.textContent = ''; return; }
  tod.textContent = r.todState === 'passed' ? 'En descente' : r.todMin != null ? (r.todMin < 1 ? 'Maintenant' : `dans ${fmtMinShort(r.todMin)}${r.todNm != null ? ' · ' + Math.round(r.todNm) + ' NM' : ''}`) : '—';
  eta.textContent = r.etaIso ? `${new Date(r.etaIso).toLocaleTimeString(FBI18N.locale(), { hour:'2-digit', minute:'2-digit' })} · ${Math.round(r.remainingNm)} NM` : '—';
  src.textContent = r.source === 'ofp' ? 'TOD et distance restante calculés le long de la route de l\'OFP SimBrief.'
    : r.source === 'nav' ? 'Distance restante calculée le long de tes repères, début de descente estimé sur une pente de 3°.'
    : r.source === 'direct' ? 'Sans OFP SimBrief pour ce vol : distance directe jusqu\'à l\'arrivée, début de descente estimé sur une pente de 3°.' : '';
}
function clearEta(){
  ['etaIso','etaMin','todMin','todNm','todState','remainingNm'].forEach(k => { _overlayTelemetry[k] = null; });
  etaState.lastVs = [];
  renderEtaTiles(null);
}
function initEta(){
  if(!window.tracker) return;
  window.tracker.onTelemetry(d => {
    if(d.phase !== 'airborne'){ if(d.phase === 'landed' || d.phase === 'ground') clearEta(); return; }
    const r = computeEta(d);
    Object.assign(_overlayTelemetry, { etaIso: r.etaIso, etaMin: r.etaMin, todMin: r.todMin, todNm: r.todNm, todState: r.todState, remainingNm: r.remainingNm });
    renderEtaTiles(r);
    renderLiveOverlayPreview();
    pushLiveOverlayTelemetry();
  });
  window.tracker.onStatus(d => { if(!d.connected) clearEta(); });
}

Object.assign(FBv15, { routeOfp, initEta });
})();
