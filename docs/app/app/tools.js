/* =========================================================
   OUTILS (CALCULATEURS)
   ========================================================= */
function renderTds(){
  const solveFor = el('tdsSolveFor').value;
  const distEl = el('tdsDistance'), spdEl = el('tdsSpeed'), timeEl = el('tdsTime');
  distEl.readOnly = solveFor === 'distance';
  spdEl.readOnly = solveFor === 'speed';
  timeEl.readOnly = solveFor === 'time';
  [distEl, spdEl, timeEl].forEach(i => i.classList.toggle('tool-output', i.readOnly));

  const dist = parseFloat(distEl.value);
  const spd = parseFloat(spdEl.value);
  const timeMin = parseDurationToMin(timeEl.value.trim());
  const out = el('tdsResult');

  if(solveFor === 'time'){
    if(!(dist>0) || !(spd>0)){ out.innerHTML = 'Renseigne la distance et la vitesse sol.'; timeEl.value=''; return; }
    const min = (dist/spd)*60;
    timeEl.value = minToHhmm(min);
    out.innerHTML = `Durée estimée : <span class="hl">${minToHhmm(min)}</span> <span class="muted">(à ${spd} kt sur ${dist} NM)</span>`;
  } else if(solveFor === 'speed'){
    if(!(dist>0) || !(timeMin>0)){ out.innerHTML = 'Renseigne la distance et la durée.'; spdEl.value=''; return; }
    const speed = dist/(timeMin/60);
    spdEl.value = Math.round(speed*10)/10;
    out.innerHTML = `Vitesse sol nécessaire : <span class="hl">${Math.round(speed)} kt</span>`;
  } else {
    if(!(spd>0) || !(timeMin>0)){ out.innerHTML = 'Renseigne la vitesse et la durée.'; distEl.value=''; return; }
    const distance = spd*(timeMin/60);
    distEl.value = Math.round(distance*10)/10;
    out.innerHTML = `Distance parcourue : <span class="hl">${Math.round(distance*10)/10} NM</span>`;
  }
}

let fuelMode = 'endurance';
function setFuelMode(mode){
  fuelMode = mode;
  const btns = document.querySelectorAll('#fuelModeToggle button');
  btns.forEach(b => b.classList.remove('active-vfr','active-ifr'));
  if(mode === 'endurance') btns[0].classList.add('active-vfr'); else btns[1].classList.add('active-ifr');
  el('fuelOnboardField').classList.toggle('hidden', mode !== 'endurance');
  el('fuelDurationField').classList.toggle('hidden', mode !== 'required');
  renderFuel();
}
function renderFuel(){
  const flow = parseFloat(el('fuelFlow').value);
  const reserveMin = parseFloat(el('fuelReserve').value) || 0;
  const out = el('fuelResult');
  if(!(flow>0)){ out.innerHTML = 'Renseigne la consommation horaire.'; return; }

  if(fuelMode === 'endurance'){
    const onboard = parseFloat(el('fuelOnboard').value);
    if(!(onboard>0)){ out.innerHTML = 'Renseigne le carburant à bord.'; return; }
    const totalMin = (onboard/flow)*60;
    const usableMin = Math.max(0, totalMin - reserveMin);
    out.innerHTML = `Autonomie totale : <span class="hl">${minToHhmm(totalMin)}</span><br>
      Autonomie utilisable (réserve ${reserveMin} min déduite) : <span class="hl">${minToHhmm(usableMin)}</span>`;
  } else {
    const durationMin = parseDurationToMin(el('fuelDuration').value.trim());
    if(!(durationMin>0)){ out.innerHTML = 'Renseigne la durée de vol prévue.'; return; }
    const fuelFlight = flow * (durationMin/60);
    const fuelReserveQty = flow * (reserveMin/60);
    const fuelNeeded = fuelFlight + fuelReserveQty;
    out.innerHTML = `Carburant nécessaire (vol + réserve) : <span class="hl">${fuelNeeded.toFixed(1)}</span><br>
      <span class="muted">dont vol : ${fuelFlight.toFixed(1)} · réserve (${reserveMin} min) : ${fuelReserveQty.toFixed(1)}</span>`;
  }
}

function renderTod(){
  const cruise = parseFloat(el('todCruiseAlt').value);
  const target = parseFloat(el('todTargetAlt').value);
  const gs = parseFloat(el('todGs').value);
  const vs = parseFloat(el('todVs').value);
  const out = el('todResult');
  if(!(cruise>0) || isNaN(target) || cruise <= target){ out.innerHTML = "Renseigne une altitude de croisière supérieure à l'altitude cible."; return; }

  const altToLose = cruise - target;
  const dist3to1 = altToLose/1000*3;
  let html = `Distance avant descente (règle des 3) : <span class="hl">${dist3to1.toFixed(1)} NM</span> <span class="muted">avant l'altitude cible</span>`;
  if(gs>0 && dist3to1>0){
    const vsFor3to1 = altToLose/((dist3to1/gs)*60);
    html += `<br>Taux de descente pour tenir cette pente à ${gs} kt : <span class="hl">${Math.round(vsFor3to1)} ft/min</span>`;
  }
  if(vs>0){
    const timeMin = altToLose/vs;
    html += `<br>Avec un taux de ${vs} ft/min : durée de descente <span class="hl">${minToHhmm(timeMin)}</span>`;
    if(gs>0){
      const distFromVs = gs*(timeMin/60);
      html += `, soit <span class="hl">${distFromVs.toFixed(1)} NM</span> avant l'altitude cible.`;
    }
  }
  out.innerHTML = html;
}

function renderTas(){
  const ias = parseFloat(el('tasIas').value);
  const alt = parseFloat(el('tasAlt').value);
  const out = el('tasResult');
  if(!(ias>0)){ out.innerHTML = "Renseigne l'IAS."; return; }
  const tas = ias * (1 + 0.02 * ((alt||0)/1000));
  out.innerHTML = `TAS estimée : <span class="hl">${Math.round(tas)} kt</span> <span class="muted">(+${Math.round(tas-ias)} kt vs IAS)</span>`;
}

function attachToolsListeners(){
  ['tdsDistance','tdsSpeed','tdsTime'].forEach(id => el(id).addEventListener('input', renderTds));
  el('tdsSolveFor').addEventListener('change', renderTds);
  ['fuelFlow','fuelOnboard','fuelDuration','fuelReserve'].forEach(id => el(id).addEventListener('input', renderFuel));
  ['todCruiseAlt','todTargetAlt','todGs','todVs'].forEach(id => el(id).addEventListener('input', renderTod));
  ['tasIas','tasAlt'].forEach(id => el(id).addEventListener('input', renderTas));
  ['holdIc','holdHdg'].forEach(id => el(id).addEventListener('input', renderHold));
  el('patRwyHdg').addEventListener('input', renderPattern);
  el('convCategory').addEventListener('change', () => { populateConverterUnits(); el('convValueA').value = 1; runConverter('A'); });
  el('convValueA').addEventListener('input', () => runConverter('A'));
  el('convValueB').addEventListener('input', () => runConverter('B'));
  el('convUnitA').addEventListener('change', () => runConverter('A'));
  el('convUnitB').addEventListener('change', () => runConverter('A'));
  el('wxIcao').addEventListener('keydown', e => { if(e.key === 'Enter') fetchWx(); });
  setFuelMode('endurance');
  setHoldTurn('R');
  setPatTurn('L');
  populateConverterUnits();
  el('convValueA').value = 1;
  renderTds();
  renderTod();
  renderTas();
  runConverter('A');
}

/* ---------------- Entrée en hold (attente) ---------------- */
// Règle standard 70°/110°/180° (direct/teardrop/parallèle), cf. FAA AIM 5-3-8 / ENR 1.5.
function normAngle360(a){ return ((a % 360) + 360) % 360; }
function normAngle180(a){ let n = normAngle360(a); if(n > 180) n -= 360; return n; }

function setHoldTurn(dir){
  el('holdTurnToggle').dataset.dir = dir;
  document.querySelectorAll('#holdTurnToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && dir==='R') || (i===1 && dir==='L')) b.classList.add(dir==='R' ? 'active-ifr':'active-vfr');
  });
  renderHold();
}

function renderHold(){
  const out = el('holdResult');
  const icRaw = parseFloat(el('holdIc').value), hRaw = parseFloat(el('holdHdg').value);
  if(isNaN(icRaw) || isNaN(hRaw)){
    out.innerHTML = "Renseigne le cap d'insertion et le cap actuel de l'avion.";
    el('holdDiagram').innerHTML = '';
    return;
  }
  const ic = normAngle360(icRaw), h = normAngle360(hRaw);
  const right = el('holdTurnToggle').dataset.dir !== 'L';
  const oc = normAngle360(ic + 180);
  const delta = normAngle180(h - oc);

  let sector, entryHeading = null;
  if(right){
    if(delta <= 0 && delta >= -70){ sector = 'teardrop'; entryHeading = normAngle360(oc - 30); }
    else if(delta > 0){ sector = 'direct'; }
    else { sector = 'parallel'; entryHeading = normAngle360(ic - 30); }
  } else {
    if(delta >= 0 && delta <= 70){ sector = 'teardrop'; entryHeading = normAngle360(oc + 30); }
    else if(delta < 0){ sector = 'direct'; }
    else { sector = 'parallel'; entryHeading = normAngle360(ic + 30); }
  }

  const turnWord = right ? 'à droite' : 'à gauche';
  const r0 = Math.round(ic), r1 = Math.round(oc);
  const labels = {
    direct: `<span class="hl">Entrée directe</span> — survole le fix et vire ${turnWord} directement pour rejoindre l'éloignement (${r1}°).`,
    teardrop: `<span class="hl">Entrée en teardrop</span> — au fix, prends le cap <span class="hl">${Math.round(entryHeading)}°</span> (30° depuis l'éloignement, côté protégé) pendant 1 min, puis vire ${turnWord} pour intercepter le cap d'insertion (${r0}°).`,
    parallel: `<span class="hl">Entrée parallèle</span> — au fix, prends le cap <span class="hl">${Math.round(entryHeading)}°</span> (parallèle à l'insertion, côté non protégé) pendant 1 min, puis vire ${turnWord} (plus de 180°) pour intercepter le cap d'insertion (${r0}°).`
  };
  out.innerHTML = labels[sector] + `<br><span class="muted">Éloignement (cap réciproque) : ${r1}°</span>`;
  renderHoldDiagram(ic, oc, h, right, sector);
}

function polarPt(cx, cy, r, angleDeg){
  const rad = angleDeg * Math.PI / 180;
  return { x: cx + r * Math.sin(rad), y: cy - r * Math.cos(rad) };
}
function arcPath(cx, cy, r, startDeg, endDeg){
  let span = normAngle360(endDeg - startDeg);
  if(span === 0) span = 360;
  const large = span > 180 ? 1 : 0;
  const p1 = polarPt(cx, cy, r, startDeg), p2 = polarPt(cx, cy, r, endDeg);
  return `M ${p1.x.toFixed(1)},${p1.y.toFixed(1)} A ${r},${r} 0 ${large} 1 ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
}

function renderHoldDiagram(ic, oc, h, right, sector){
  const cx = 100, cy = 100, rRing = 78;
  let td, dr, pa;
  if(right){ td = [oc - 70, oc]; dr = [oc, ic]; pa = [ic, oc - 70]; }
  else { td = [oc, oc + 70]; dr = [ic, oc]; pa = [oc + 70, ic]; }

  const seg = (range, color, key) => {
    const active = sector === key;
    return `<path d="${arcPath(cx, cy, rRing, normAngle360(range[0]), normAngle360(range[1]))}" stroke="${color}" stroke-width="${active ? 18 : 11}" fill="none" opacity="${active ? 1 : 0.32}"/>`;
  };

  const icPt = polarPt(cx, cy, 64, ic), ocPt = polarPt(cx, cy, 64, oc), hPt = polarPt(cx, cy, 58, h);
  const svg = `<svg viewBox="0 0 200 200" class="hold-diagram">
    <circle cx="${cx}" cy="${cy}" r="${rRing}" fill="none" stroke="var(--hairline)" stroke-width="1"/>
    ${seg(td, '#a06cf5', 'teardrop')}
    ${seg(dr, '#39e88f', 'direct')}
    ${seg(pa, '#54d6e8', 'parallel')}
    <line x1="${cx}" y1="${cy}" x2="${icPt.x.toFixed(1)}" y2="${icPt.y.toFixed(1)}" stroke="var(--text-primary)" stroke-width="1.5"/>
    <line x1="${cx}" y1="${cy}" x2="${ocPt.x.toFixed(1)}" y2="${ocPt.y.toFixed(1)}" stroke="var(--text-secondary)" stroke-width="1.5" stroke-dasharray="4 3"/>
    <text x="${icPt.x.toFixed(1)}" y="${(icPt.y + (icPt.y < cy ? -6 : 14)).toFixed(1)}" class="axis-label" text-anchor="middle">IN</text>
    <text x="${ocPt.x.toFixed(1)}" y="${(ocPt.y + (ocPt.y < cy ? -6 : 14)).toFixed(1)}" class="axis-label" text-anchor="middle">OUT</text>
    <line x1="${cx}" y1="${cy}" x2="${hPt.x.toFixed(1)}" y2="${hPt.y.toFixed(1)}" stroke="var(--mode-color)" stroke-width="2.5"/>
    <circle cx="${hPt.x.toFixed(1)}" cy="${hPt.y.toFixed(1)}" r="4" fill="var(--mode-color)"/>
    <text x="100" y="13" class="axis-label" text-anchor="middle">N</text>
  </svg>`;
  el('holdDiagram').innerHTML = svg;
}

/* ---------------- Tour de piste ---------------- */
function setPatTurn(dir){
  el('patTurnToggle').dataset.dir = dir;
  document.querySelectorAll('#patTurnToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && dir==='L') || (i===1 && dir==='R')) b.classList.add(dir==='L' ? 'active-vfr':'active-ifr');
  });
  renderPattern();
}
function renderPattern(){
  const rh = parseFloat(el('patRwyHdg').value);
  const dir = el('patTurnToggle').dataset.dir || 'L';
  const s = dir === 'R' ? 1 : -1;
  if(isNaN(rh)){
    ['patCrosswind','patDownwind','patBase','patFinal'].forEach(id => el(id).textContent = '—');
    return;
  }
  el('patCrosswind').textContent = Math.round(normAngle360(rh + 90 * s)) + '°';
  el('patDownwind').textContent = Math.round(normAngle360(rh + 180)) + '°';
  el('patBase').textContent = Math.round(normAngle360(rh - 90 * s)) + '°';
  el('patFinal').textContent = Math.round(normAngle360(rh)) + '°';
}

/* ---------------- Convertisseur d'unités ---------------- */
// Chaque unité stocke son facteur vers l'unité de base de sa catégorie (valeur=1).
const converterUnits = {
  poids:    { units: { kg:1, lbs:0.45359237, t:1000 } },
  distance: { units: { m:1, km:1000, NM:1852, mi:1609.344, ft:0.3048 } },
  vitesse:  { units: { 'm/s':1, 'km/h':1/3.6, kt:0.514444, mph:0.44704 } },
  pression: { units: { hPa:1, inHg:33.8639, mmHg:1.333224, psi:68.94757 } }
};
function populateConverterUnits(){
  const units = Object.keys(converterUnits[el('convCategory').value].units);
  el('convUnitA').innerHTML = units.map(u => `<option value="${u}">${u}</option>`).join('');
  el('convUnitB').innerHTML = units.map(u => `<option value="${u}">${u}</option>`).join('');
  el('convUnitB').selectedIndex = units.length > 1 ? 1 : 0;
}
function convertValue(cat, value, fromUnit, toUnit){
  const units = converterUnits[cat].units;
  if(!(fromUnit in units) || !(toUnit in units) || isNaN(value)) return null;
  return (value * units[fromUnit]) / units[toUnit];
}
function runConverter(source){
  const cat = el('convCategory').value;
  const unitA = el('convUnitA').value, unitB = el('convUnitB').value;
  if(source === 'B'){
    const valB = parseFloat(el('convValueB').value);
    const result = convertValue(cat, valB, unitB, unitA);
    el('convValueA').value = (result == null || isNaN(result)) ? '' : Math.round(result * 100000) / 100000;
  } else {
    const valA = parseFloat(el('convValueA').value);
    const result = convertValue(cat, valA, unitA, unitB);
    el('convValueB').value = (result == null || isNaN(result)) ? '' : Math.round(result * 100000) / 100000;
  }
}

