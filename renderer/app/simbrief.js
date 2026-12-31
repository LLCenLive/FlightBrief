/* ---------------- SimBrief import ---------------- */
// v2.7 — Une seule requête à la fois par pseudo, partagée entre l'import et la fenêtre OFP.
// Si un autre plan est demandé entre-temps, la réponse tardive du premier est ignorée.
const SIMBRIEF_TIMEOUT_MS = 20000;
let _sbReq = null; // { username, ctrl, promise }
function requestSimbriefPlan(username){
  if(_sbReq && _sbReq.username === username) return _sbReq.promise;
  if(_sbReq) _sbReq.ctrl.abort();
  const ctrl = new AbortController(), req = { username, ctrl };
  let late = false;
  const timer = setTimeout(() => { late = true; ctrl.abort(); }, SIMBRIEF_TIMEOUT_MS);
  req.promise = (async () => {
    try{
      const res = await fetch(`https://www.simbrief.com/api/xml.fetcher.php?username=${encodeURIComponent(username)}&json=1`, { signal: ctrl.signal, cache:'no-store' });
      if(!res.ok) throw new Error('Aucun plan de vol trouvé pour ce pseudo (ou compte SimBrief invalide).');
      const data = await res.json();
      if(data.fetch && data.fetch.status && !/success/i.test(data.fetch.status)) throw new Error(data.fetch.status);
      if(!pick((data.origin || {}).icao_code) || !pick((data.destination || {}).icao_code)) throw new Error('Plan de vol incomplet : départ ou arrivée manquant.');
      return data;
    }catch(e){
      if(late) throw new Error('SimBrief ne répond pas');
      if(ctrl.signal.aborted){ const a = new Error('Import annulé'); a.cancelled = true; throw a; }
      throw e instanceof TypeError ? new Error('Pas de connexion à SimBrief') : e;
    }finally{
      clearTimeout(timer);
      if(_sbReq === req) _sbReq = null;
    }
  })();
  return (_sbReq = req).promise;
}
function rememberSimbriefUser(username){
  if(username === db.simbriefUsername) return;
  db.simbriefUsername = username;
  queueSaveDb();
}
let _sbImporting = false;
async function importFromSimbrief(){
  const statusEl = el('sbStatus'), btn = el('sbImportBtn');
  if(_sbImporting){ if(_sbReq) _sbReq.ctrl.abort(); return; } // le bouton sert d'« Annuler » pendant l'import
  const status = (cls, text) => { statusEl.className = 'status-msg' + (cls ? ' ' + cls : ''); statusEl.textContent = text; };
  const username = el('sbUsername').value.trim();
  if(!username){ status('err', 'Indique ton pseudo SimBrief.'); return; }
  _sbImporting = true;
  btn.textContent = 'Annuler'; btn.setAttribute('aria-busy', 'true');
  status('', 'Récupération du plan de vol…');
  rememberSimbriefUser(username);
  try{
    const data = await requestSimbriefPlan(username);
    // Champs retouchés à la main depuis le dernier import : récupérables en un clic.
    const before = window.FBv18 && FBv18.briefingSnapshot();
    applySimbriefData(data);
    status('ok', 'Plan de vol importé ✓ — vérifie et ajuste les champs si besoin.');
    if(before && Object.values(before.v).some(x => x && x.trim()) && JSON.stringify(before.v) !== state.sbImported){
      const now = FBv18.briefingSnapshot();
      if(JSON.stringify(before.v) !== JSON.stringify(now.v)) FBNotice.show({ kind:'info', key:'sb-replaced', sound:false, ms:12000, title:'Briefing remplacé par le plan SimBrief', text:'Tes champs précédents sont encore récupérables.',
        actions:[{ label:'Rétablir', fn: () => FBv18.briefingRestore(before) }] });
    }
    if(window.FBv18) state.sbImported = JSON.stringify(FBv18.briefingSnapshot().v);
    storeOfpFromSimbrief(data);
    switchView('briefing');
  }catch(err){
    if(err.cancelled) status('', 'Import annulé : le briefing n’a pas changé.');
    else{
      status('err', `Échec de l'import (${err.message}). Le briefing précédent est conservé.`);
      const retry = document.createElement('button');
      retry.className = 'btn small'; retry.style.marginLeft = '8px'; retry.textContent = 'Réessayer';
      retry.onclick = importFromSimbrief;
      statusEl.appendChild(retry);
    }
  }finally{
    _sbImporting = false;
    btn.textContent = 'Importer le dernier plan de vol'; btn.removeAttribute('aria-busy');
  }
}
function pick(...vals){ for(const v of vals){ if(v !== undefined && v !== null && String(v).trim() !== '') return v; } return ''; }
function applySimbriefData(data){
  const origin = data.origin || {}, destination = data.destination || {}, aircraft = data.aircraft || {};
  const general = data.general || {}, times = data.times || {}, atc = data.atc || {}, weather = data.weather || {};
  el('depIcao').value = pick(origin.icao_code, origin.icao);
  el('arrIcao').value = pick(destination.icao_code, destination.icao);
  el('depName').value = pick(origin.name);
  el('arrName').value = pick(destination.name);
  el('routeText').value = pick(general.route);
  el('aircraft').value = pick(aircraft.name, aircraft.icaocode, aircraft.icao_code);
  // Code OACI de l'avion du plan SimBrief (ex : A20N), mémorisé à part : c'est lui qui part
  // dans le logbook (le Briefing / OBS garde le nom lisible, ex : « A320-251N »).
  state.simbriefAcIcao = String(pick(aircraft.icaocode, aircraft.icao_code) || '').trim().toUpperCase();
  state.simbriefAcName = el('aircraft').value;
  const alt = pick(general.initial_altitude);
  el('altitude').value = alt ? (isNaN(alt) ? alt : 'FL' + Math.round(alt/100)) : '';
  const ete = pick(times.est_time_enroute);
  if(ete && !isNaN(ete)){
    const secs = parseInt(ete, 10);
    el('duration').value = `${Math.floor(secs/3600)}h${String(Math.round((secs%3600)/60)).padStart(2,'0')}`;
  }
  const callsign = pick(atc.callsign, (general.icao_airline || '') + (general.flight_number || ''));
  if(callsign) el('callsign').value = callsign;
  const origMetar = pick(weather.orig_metar, origin.metar);
  const destMetar = pick(weather.dest_metar, destination.metar);
  const metarCombined = [origMetar && `Départ: ${origMetar}`, destMetar && `Arrivée: ${destMetar}`].filter(Boolean).join('\n');
  if(metarCombined) el('weather').value = metarCombined;
  render();
}

/* ---------------- OFP SimBrief (plan de vol actif) ----------------
   SimBrief ne garde qu'UN plan « actif » par compte : le dernier OFP généré. On le
   récupère via la même API publique que l'import (xml.fetcher.php), on en garde une
   copie locale (db.ofp) pour pouvoir le relire hors ligne / après redémarrage, et on
   l'affiche dans une iframe sandboxée (aucun script exécuté). */
function storeOfpFromSimbrief(data){
  const text = data.text || {}, files = data.files || {}, params = data.params || {};
  const general = data.general || {}, origin = data.origin || {}, destination = data.destination || {};
  const atc = data.atc || {}, aircraft = data.aircraft || {};
  const planHtml = typeof text.plan_html === 'string' ? text.plan_html : '';
  if(!planHtml) return null;
  const dir = files.directory || '';
  const pdfLink = files.pdf && files.pdf.link ? files.pdf.link : '';
  const genTs = parseInt(params.time_generated, 10), plan = FBOps.planFrom(data); // v2.7 : carburant, dégagement, pistes prévues
  db.ofp = {
    fetchedAt: new Date().toISOString(),
    generatedAt: genTs ? new Date(genTs * 1000).toISOString() : null,
    dep: String(pick(origin.icao_code) || '').toUpperCase(),
    arr: String(pick(destination.icao_code) || '').toUpperCase(),
    callsign: String(pick(atc.callsign, (general.icao_airline || '') + (general.flight_number || '')) || ''),
    aircraft: String(pick(aircraft.name, aircraft.icaocode) || ''),
    airac: String(pick(params.airac) || ''),
    route: String(pick(general.route) || ''),
    pdfUrl: dir && pdfLink ? dir + pdfLink : '',
    // v1.5 : points de la route (dont TOC / TOD) pour calculer en vol le début de descente et l'ETA.
    navlog: (() => {
      const fx = data.navlog && data.navlog.fix;
      const arr = Array.isArray(fx) ? fx : (fx ? [fx] : []);
      return arr.map(f => ({ id: String(f.ident || ''), lat: parseFloat(f.pos_lat), lon: parseFloat(f.pos_long), ...FBOps.fixPlan(f, plan.units) }))
        .filter(f => isFinite(f.lat) && isFinite(f.lon));
    })(),
    destElevFt: parseFloat(destination.elevation) || null,
    cruiseAltFt: parseFloat(general.initial_altitude) || null,
    plan,
    planHtml
  };
  queueSaveDb();
  if(window.FBOpsUi) FBOpsUi.refresh();
  return db.ofp;
}
async function fetchActiveOfp(){
  const username = (el('sbUsername').value || db.simbriefUsername || '').trim();
  if(!username) throw new Error('Indique ton pseudo SimBrief dans la section « Import SimBrief ».');
  rememberSimbriefUser(username);
  const data = await requestSimbriefPlan(username);
  const ofp = storeOfpFromSimbrief(data);
  if(!ofp) throw new Error("SimBrief n'a pas renvoyé d'OFP pour ce plan");
  return ofp;
}
// refresh=true : on retélécharge le plan actif (si ça échoue, on retombe sur la copie locale).
async function openOfp(refresh){
  el('ofpModalOverlay').classList.remove('hidden');
  const statusEl = el('ofpStatus');
  statusEl.className = 'status-msg';
  if(refresh){
    statusEl.textContent = 'Récupération de l’OFP depuis SimBrief…';
    if(db.ofp) renderOfp(db.ofp); else setOfpFrame('');
    try{
      renderOfp(await fetchActiveOfp());
      statusEl.textContent = 'OFP à jour ✓';
      statusEl.classList.add('ok');
    }catch(err){
      statusEl.textContent = db.ofp
        ? `Actualisation impossible (${err.message}) — affichage de la dernière copie enregistrée.`
        : `Impossible de récupérer l'OFP (${err.message}).`;
      statusEl.classList.add('err');
      if(db.ofp) renderOfp(db.ofp);
    }
  } else if(db.ofp){
    statusEl.textContent = '';
    renderOfp(db.ofp);
  }
}
function renderOfp(ofp){
  const fmt = iso => iso ? new Date(iso).toLocaleString(FBI18N.locale(), { dateStyle:'short', timeStyle:'short' }) : '—';
  el('ofpTitle').textContent = `OFP — ${ofp.dep || '????'} → ${ofp.arr || '????'}${ofp.callsign ? ' · ' + ofp.callsign : ''}`;
  const bDep = (el('depIcao').value || '').trim().toUpperCase(), bArr = (el('arrIcao').value || '').trim().toUpperCase();
  const mismatch = bDep && bArr && (bDep !== ofp.dep || bArr !== ofp.arr);
  el('ofpMeta').innerHTML = `
    <span><b>Généré</b> ${escapeHtml(fmt(ofp.generatedAt))}</span>
    ${ofp.aircraft ? `<span><b>Appareil</b> ${escapeHtml(ofp.aircraft)}</span>` : ''}
    ${ofp.airac ? `<span><b>AIRAC</b> ${escapeHtml(ofp.airac)}</span>` : ''}
    <span><b>Récupéré</b> ${escapeHtml(fmt(ofp.fetchedAt))}</span>
    ${mismatch ? `<span class="ofp-warn">⚠ Cet OFP (${escapeHtml(ofp.dep)} → ${escapeHtml(ofp.arr)}) ne correspond pas au briefing en cours (${escapeHtml(bDep)} → ${escapeHtml(bArr)}).</span>` : ''}`;
  el('ofpPdfBtn').disabled = !ofp.pdfUrl;
  setOfpFrame(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    html,body{margin:0; background:#0a0d11; color:#e7edf2;}
    body{padding:18px 20px; font-family:'IBM Plex Mono',Consolas,monospace; font-size:12.5px; line-height:1.35;}
    pre{font-family:inherit !important; font-size:inherit !important; line-height:inherit !important; white-space:pre; margin:0;}
    div{font-size:inherit !important; line-height:inherit !important;}
    b,strong{color:#54d6e8;} h2{color:#39e88f; font-size:13px;}
    a{color:#54d6e8;} img{max-width:100%; filter:invert(.9) hue-rotate(180deg);}
  </style></head><body>${ofp.planHtml}</body></html>`);
}
// L'iframe est recréée à chaque affichage : Chromium ignore parfois une 2e affectation de
// srcdoc faite dans la même tâche (ex. vidage puis contenu), ce qui laissait l'OFP vide.
function setOfpFrame(html){
  const old = el('ofpFrame');
  const fresh = document.createElement('iframe');
  fresh.id = 'ofpFrame'; fresh.className = old.className; fresh.title = old.title;
  fresh.setAttribute('sandbox', '');
  fresh.srcdoc = html || '<body style="background:#0a0d11"></body>';
  old.replaceWith(fresh);
  _elCache.delete('ofpFrame');
}
function closeOfp(){ el('ofpModalOverlay').classList.add('hidden'); }
function openOfpPdf(){ if(db.ofp && db.ofp.pdfUrl) window.api.openExternal(db.ofp.pdfUrl); }
async function copyOfpText(){
  if(!db.ofp) return;
  const statusEl = el('ofpStatus');
  const doc = new DOMParser().parseFromString(db.ofp.planHtml, 'text/html');
  try{
    await window.api.copyToClipboard(doc.body.innerText || doc.body.textContent || '');
    statusEl.textContent = 'Texte de l’OFP copié ✓'; statusEl.className = 'status-msg ok';
  }catch(e){
    statusEl.textContent = 'Copie impossible.'; statusEl.className = 'status-msg err';
  }
}

