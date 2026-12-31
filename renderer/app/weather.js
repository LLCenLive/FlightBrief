/* ---------------- METAR / TAF (aviationweather.gov, NOAA — public, sans clé) ---------------- */
const fltCatClass = { VFR:'ok', MVFR:'pending', IFR:'rejected', LIFR:'rejected' };
function fmtWxTime(epochSec){
  if(!epochSec) return null;
  return new Date(epochSec * 1000).toUTCString().replace(' GMT', '') + ' UTC';
}
async function fetchWx(){
  const icao = el('wxIcao').value.trim().toUpperCase();
  const statusEl = el('wxStatus');
  statusEl.className = 'status-msg';
  if(!/^[A-Z0-9]{4}$/.test(icao)){
    statusEl.textContent = 'Indique un code OACI à 4 caractères (ex : LFPG).';
    statusEl.classList.add('err');
    return;
  }
  statusEl.textContent = 'Récupération en cours…';
  el('wxResult').innerHTML = '';
  try{
    const [metarRes, tafRes] = await Promise.all([
      fetch(`https://aviationweather.gov/api/data/metar?ids=${icao}&format=json`),
      fetch(`https://aviationweather.gov/api/data/taf?ids=${icao}&format=json`)
    ]);
    const metars = metarRes.ok ? await metarRes.json() : [];
    const tafs = tafRes.ok ? await tafRes.json() : [];
    renderWx(icao, metars[0] || null, tafs[0] || null);
    if(!metars.length && !tafs.length){
      statusEl.textContent = "Aucune donnée pour ce code — vérifie qu'il s'agit bien d'un aéroport avec station météo publiée.";
      statusEl.classList.add('err');
    } else {
      statusEl.textContent = window.FB_ONLINE ? 'Données à jour (VATSIM / MET Norway).' : 'Données à jour (aviationweather.gov / NOAA).';
      statusEl.classList.add('ok');
    }
  }catch(err){
    statusEl.textContent = 'Échec de la récupération (connexion indisponible ou service injoignable).';
    statusEl.classList.add('err');
    el('wxResult').innerHTML = '';
  }
}
let _wxLast = null;
window.addEventListener('fb:units', () => { if(_wxLast && el('wxResult').innerHTML) renderWx(..._wxLast); });
function renderWx(icao, metar, taf){
  _wxLast = [icao, metar, taf];
  let html = '';
  if(metar){
    const cat = metar.fltCat || '';
    const clouds = (metar.clouds || [])
      .map(c => c && c.base ? `${c.cover}${String(c.base).padStart(3,'0')}` : (c ? c.cover : null))
      .filter(Boolean).join(' ');
    const obsTime = fmtWxTime(metar.obsTime);
    html += `<div class="wx-block">
      <div class="wx-block-head">
        <span class="wx-icao">METAR ${escapeHtml(icao)}</span>
        ${cat ? `<span class="pill ${fltCatClass[cat] || 'pending'}">${escapeHtml(cat)}</span>` : ''}
        ${metar.name ? `<span class="muted">${escapeHtml(metar.name)}</span>` : ''}
      </div>
      <div class="wx-raw">${escapeHtml(metar.rawOb || '—')}</div>
      <div class="telemetry-grid" style="margin-top:8px;">
        <div class="tstat"><div class="cap">Vent</div><div class="val">${metar.wdir != null ? metar.wdir + '°' : '—'} / ${metar.wspd != null ? metar.wspd + ' kt' : '—'}</div></div>
        <div class="tstat"><div class="cap">Visibilité</div><div class="val">${metar.visib != null ? escapeHtml(FBShared.fmtVisibility(metar.visib)) : '—'}</div></div>
        <div class="tstat"><div class="cap">Temp. / Point de rosée</div><div class="val">${metar.temp != null ? metar.temp + '°C' : '—'} / ${metar.dewp != null ? metar.dewp + '°C' : '—'}</div></div>
        <div class="tstat"><div class="cap">QNH</div><div class="val">${metar.altim != null ? FBShared.fmtPressure(metar.altim) : '—'}</div></div>
        <div class="tstat"><div class="cap">Nuages</div><div class="val" style="font-size:13px;">${clouds || 'CLR / SKC'}</div></div>
        <div class="tstat"><div class="cap">Observé</div><div class="val" style="font-size:11px;">${obsTime || '—'}</div></div>
      </div>
    </div>`;
  } else {
    html += `<div class="wx-block"><div class="hint">Pas de METAR disponible pour ${escapeHtml(icao)}.</div></div>`;
  }
  if(taf){
    const raw = taf.rawTAF || taf.rawTaf || taf.raw_text || null;
    const from = fmtWxTime(taf.validTimeFrom), to = fmtWxTime(taf.validTimeTo);
    html += `<div class="wx-block" style="margin-top:14px;">
      <div class="wx-block-head"><span class="wx-icao">TAF ${escapeHtml(icao)}</span></div>
      <div class="wx-raw">${escapeHtml(raw || '—')}</div>
      ${from && to ? `<div class="hint" style="margin-top:6px;">Valide du ${from} au ${to}</div>` : ''}
    </div>`;
  } else {
    html += `<div class="wx-block" style="margin-top:14px;"><div class="hint">Pas de TAF disponible pour ${escapeHtml(icao)} (tous les aéroports n'en publient pas).</div></div>`;
  }
  el('wxResult').innerHTML = html;
}

