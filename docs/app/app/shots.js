(function(){
'use strict';
const FBv15 = window.FBv15;
const { cfgIn, fx, volGain, sfxCtx, atcStations } = FBv15;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));

/* =========================================================
   5 quater. CAPTURES D'ÉCRAN DES VOLS (v1.6)
   ========================================================= */
function shotsCfg(){
  return cfgIn(db, 'shotsCfg', { hotkey: 'Ctrl+Alt+F12', source: 'auto', autoEnabled: true, auto: { takeoff: true, cruise: true, landing: true }, sound: true, volume: 50 });
}
const hotkeyLabel = acc => String(acc || '').split('+').filter(Boolean).map(k => k === 'Shift' ? 'Maj' : k === 'Control' ? 'Ctrl' : k);
function renderHotkeyCaps(acc, recording){
  const box = $('hotkeyCaps'); if(!box) return;
  box.innerHTML = recording ? '<span class="rec-dot"></span><span class="rec-txt">Appuie sur ta combinaison… <small>(Échap pour annuler)</small></span>'
    : acc ? hotkeyLabel(acc).map(k => `<kbd>${esc(k)}</kbd>`).join('<span class="plus">+</span>') : '<span class="hint" style="margin:0;">Aucun raccourci</span>';
  $('hotkeyBox').classList.toggle('rec', !!recording);
}
function renderShotsSummary(){
  const c = shotsCfg();
  if($('shotKeyHint')) $('shotKeyHint').textContent = c.hotkey ? hotkeyLabel(c.hotkey).join('+') : '';
  const chip = $('shotAutoChip');
  if(chip){ chip.classList.toggle('on', c.autoEnabled !== false); chip.title = c.autoEnabled !== false ? 'Captures automatiques activées (clic pour les couper)' : 'Captures automatiques désactivées (clic pour les activer)'; }
  const sum = $('shotsSummary');
  if(sum){
    const steps = [['takeoff','décollage'],['cruise','croisière'],['landing','atterrissage']].filter(([k]) => c.auto[k]).map(([, l]) => l);
    sum.innerHTML = `<div><span>Raccourci</span><b>${c.hotkey ? hotkeyLabel(c.hotkey).map(k => `<kbd>${esc(k)}</kbd>`).join('+') : 'aucun'}</b></div>
      <div><span>Captures auto</span><b>${c.autoEnabled !== false && steps.length ? esc(steps.join(', ')) : 'désactivées'}</b></div>
      <div><span>Son</span><b>${c.sound ? c.volume + ' %' : 'coupé'}</b></div>`;
  }
}
async function pushShotsCfg(){
  renderShotsSummary();
  if(!window.shots) return;
  const r = await window.shots.setConfig(shotsCfg());
  const m = $('shotHotkeyMsg');
  if(m && !hotkeyRec){ m.className = 'status-msg ' + (r.ok ? 'ok' : 'err'); m.textContent = r.ok ? (r.hotkey ? `Raccourci actif : ${hotkeyLabel(r.hotkey).join(' + ')}` : 'Aucun raccourci : utilise le bouton du Briefing.') : r.error; }
  return r;
}
// Son de capture : petit « tic » doux à deux notes (l'ancien bruit blanc faisait sursauter).
function shutterSound(force){
  const c = shotsCfg();
  if(!c.sound && !force) return;
  const vol = volGain(c.volume, 0.22);
  if(vol <= 0) return;
  const ac = sfxCtx(); if(!ac) return;
  try{
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200; lp.connect(ac.destination);
    [[1318, 0], [1760, 0.075]].forEach(([f, t0]) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + 0.01 + t0;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g); g.connect(lp); o.start(t); o.stop(t + 0.18);
    });
  }catch(e){ /* pas d'audio */ }
}
FBv15.shutterTest = () => shutterSound(true);
FBv15.toggleAutoShots = () => {
  const c = shotsCfg();
  c.autoEnabled = c.autoEnabled === false;
  if(c.autoEnabled && !c.auto.takeoff && !c.auto.cruise && !c.auto.landing) c.auto = { takeoff: true, cruise: true, landing: true };
  loadShotsForm(); queueSaveDb(); pushShotsCfg();
  fx(`<div class="lc-eyebrow">Captures automatiques ${c.autoEnabled ? 'activées' : 'désactivées'}</div><div class="hint" style="margin:4px 0 0;">${c.autoEnabled ? 'Décollage, croisière et atterrissage, selon tes réglages.' : 'Seuls le bouton et le raccourci prennent des captures.'}</div>`, 'fx-shot', 2600);
};
FBv15.openShotsSettings = () => { loadShotsForm(); $('shotsModalOverlay').classList.remove('hidden'); pushShotsCfg(); };
FBv15.closeShotsSettings = () => { if(hotkeyRec) hotkeyStop(true); $('shotsModalOverlay').classList.add('hidden'); };
FBv15.takeShot = async () => {
  const btn = $('shotBtn'); if(btn) btn.disabled = true;
  const r = await window.shots.capture('manuel');
  if(btn) btn.disabled = false;
  if(!r.ok) fx(`<div class="lc-eyebrow">Capture impossible</div><div class="hint" style="margin:4px 0 0;">${esc(r.error)}</div>`, 'fx-warn', 6000);
};
async function onShotTaken(shot){
  shutterSound();
  shot = await FBv23.onShot(shot); // v2.3 : watermark, publication Discord
  if($('view-screens').classList.contains('active') && $('lightbox').classList.contains('hidden')) FBv15.renderScreens();
  const labels = { 'manuel': 'Capture', 'raccourci': 'Capture (raccourci)', 'décollage': 'Capture auto · décollage', 'croisière': 'Capture auto · croisière', 'atterrissage': 'Capture auto · atterrissage' };
  fx(`<div class="shot-toast"><img src="${esc(shot.url)}" alt=""><div><div class="lc-eyebrow">${esc(labels[shot.reason] || 'Capture')}</div><div class="hint" style="margin:2px 0 0;">${shot.from === 'window' ? 'Fenêtre du simulateur' : 'Écran principal'} · ${new Date(shot.ts).toLocaleTimeString(FBI18N.locale(), { hour:'2-digit', minute:'2-digit', second:'2-digit' })}<br>Rattachée au PIREP de ce vol.</div></div></div>`, 'fx-shot', 3500);
}
// Au PIREP : on rattache au vol les captures prises entre son début et sa fin (+ 3 min).
FBv15.attachFlightShots = async (data) => {
  if(typeof _pendingTrackData === 'undefined' || !_pendingTrackData) return;
  // Contrôleurs VATSIM/IVAO présents au départ et à l'arrivée (pour les succès « réseau »).
  try{
    const dep = ($('lbDep').value || '').trim().toUpperCase(), arr = ($('lbArr').value || '').trim().toUpperCase();
    const st = atcStations().filter(x => x.facility !== 'ATIS' && x.ap);
    const n = icao => icao ? st.filter(x => x.ap.icao === icao).length : 0;
    if(st.length) _pendingTrackData.atc = { dep: n(dep), arr: n(arr) };
  }catch(e){ /* sans info ATC */ }
  if(!window.shots) return;
  const from = data.startedAt ? new Date(data.startedAt).getTime() - 60000 : null;
  const to = (data.endedAt ? new Date(data.endedAt).getTime() : Date.now()) + 180000;
  try{
    const list = await window.shots.list({ from, to });
    if(list.length) _pendingTrackData.screenshots = list.map(x => x.name);
  }catch(e){ /* sans captures */ }
};
let galleryItems = [], lbIndex = 0;
function flightShotNames(f){ return [ ...((f.trackData && f.trackData.screenshots) || []), ...(f.screenshots || []) ]; }
// Onglet Screens : toutes les images, ou celles du vol choisi dans la liste.
FBv15.renderScreens = async () => {
  const sel = $('screensFlight'), cur = sel.value, T = FBI18N.tr;
  sel.innerHTML = `<option value="">${esc(T('Toutes les images'))}</option>` + db.logbook.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map(f => { const n = flightShotNames(f).length; return `<option value="${esc(f.id)}">${esc(`${FBShared.fmtDateFr(f.date)} · ${f.callsign || T('Vol')} · ${f.dep || '----'} → ${f.arr || '----'}${n ? ` (${n})` : ''}`)}</option>`; }).join('');
  sel.value = cur; if(sel.selectedIndex < 0) sel.value = '';
  const f = db.logbook.find(x => x.id === sel.value);
  $('screensHint').classList.toggle('hidden', !f);
  galleryItems = f ? await window.shots.resolve(flightShotNames(f)) : (await window.shots.list()).reverse();
  $('galleryGrid').innerHTML = galleryItems.length ? galleryCells({ dateStyle:'short', timeStyle:'short' })
    : `<div class="g-empty"><div style="font-size:30px;">📷</div><b>${f ? 'Aucune capture pour ce vol' : "Aucune image pour l'instant"}</b><div class="hint">Prends une capture depuis le Briefing, ou ajoute des images avec le bouton en haut.</div></div>`;
};
const galleryCells = when => galleryItems.map((g, i) => `<button class="g-item" onclick="FBv15.lightboxOpen(${i})"><img src="${esc(g.url)}" loading="lazy" alt=""><span>${new Date(g.ts).toLocaleString(FBI18N.locale(), when)}</span></button>`).join('');
FBv15.galleryImport = async () => {
  const added = await window.shots.importFiles();
  if(!added.length) return;
  const f = db.logbook.find(x => x.id === $('screensFlight').value);
  if(f){ f.screenshots = [ ...(f.screenshots || []), ...added.map(a => a.name) ]; saveDbNow(); }
  FBv15.renderScreens();
};
FBv15.lightboxOpen = (i) => { lbIndex = i; $('lightbox').classList.remove('hidden'); showLb(); };
FBv15.lightboxClose = () => { $('lightbox').classList.add('hidden'); };
FBv15.lightboxStep = (d) => { if(!galleryItems.length) return; lbIndex = (lbIndex + d + galleryItems.length) % galleryItems.length; showLb(); };
function showLb(){
  const g = galleryItems[lbIndex]; if(!g) return FBv15.lightboxClose();
  $('lightboxImg').src = g.url;
  $('lightboxCap').textContent = `${lbIndex + 1} / ${galleryItems.length} · ${new Date(g.ts).toLocaleString(FBI18N.locale(), { dateStyle:'short', timeStyle:'medium' })}`;
}
FBv15.lightboxOpenFile = () => { const g = galleryItems[lbIndex]; if(g) window.shots.openFile(g.name); };
FBv15.lightboxEdit = () => { const g = galleryItems[lbIndex]; if(g) FBv23.editPhoto(g.name, async () => { await FBv15.renderScreens(); showLb(); }); };
FBv15.lightboxDiscord = async btn => { const g = galleryItems[lbIndex]; if(!g) return; btn.disabled = true; try{ await FBv23.shareShot(g.name); } finally { btn.disabled = false; } };
FBv15.lightboxDelete = async () => {
  const g = galleryItems[lbIndex]; if(!g) return;
  if(!confirm('Supprimer définitivement cette capture ?')) return;
  await window.shots.remove(g.name);
  db.logbook.forEach(f => [f, f.trackData].forEach(o => { if(o && o.screenshots) o.screenshots = o.screenshots.filter(n => n !== g.name); }));
  saveDbNow();
  await FBv15.renderScreens();
  if(galleryItems.length){ lbIndex = Math.min(lbIndex, galleryItems.length - 1); showLb(); } else FBv15.lightboxClose();
};
function loadShotsForm(){
  const c = shotsCfg();
  if(!$('shotsModalOverlay')) return;
  renderHotkeyCaps(c.hotkey, hotkeyRec);
  $('shotSource').value = c.source;
  $('shotAutoAll').checked = c.autoEnabled !== false;
  $('shotAutoTakeoff').checked = c.auto.takeoff; $('shotAutoCruise').checked = c.auto.cruise; $('shotAutoLanding').checked = c.auto.landing;
  $('shotAutoSub').classList.toggle('disabled', c.autoEnabled === false);
  $('shotSound').checked = c.sound;
  $('shotVolume').value = c.volume; $('shotVolumeVal').textContent = c.volume + '%'; updateRangeFill($('shotVolume'));
  renderShotsSummary();
}
// Enregistrement du raccourci : le raccourci actuel est libéré pendant l'écoute (sinon il
// serait intercepté par Windows avant d'arriver ici), puis réenregistré ou remplacé.
let hotkeyRec = false, hotkeyPrev = '';
function hotkeyKeyName(e){
  if(/^F([1-9]|1[0-9]|2[0-4])$/.test(e.key)) return e.key;
  if(/^[a-z]$/i.test(e.key)) return e.key.toUpperCase();             // lettres : selon la disposition (AZERTY…)
  if(e.code && /^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if(e.code && /^Digit\d$/.test(e.code)) return e.code.slice(5);     // chiffres : touche physique (sans Maj en AZERTY)
  if(e.code && /^Numpad\d$/.test(e.code)) return 'num' + e.code.slice(6);
  const map = { Space: 'Space', PrintScreen: 'PrintScreen', Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec', Pause: 'Pause', ScrollLock: 'Scrolllock' };
  return map[e.code] || map[e.key] || null;
}
FBv15.hotkeyRecord = async () => {
  if(hotkeyRec){ hotkeyStop(true); return; }
  hotkeyRec = true; hotkeyPrev = shotsCfg().hotkey || '';
  if(window.shots) await window.shots.setConfig({ ...shotsCfg(), hotkey: '' });
  renderHotkeyCaps('', true);
  $('hotkeyRecordBtn').textContent = 'Annuler';
  const m = $('shotHotkeyMsg'); m.className = 'status-msg'; m.textContent = 'Exemples : Ctrl+Alt+S, Maj+F10, F9, Impr. écran.';
};
async function hotkeyStop(cancel, acc){
  hotkeyRec = false;
  if($('hotkeyRecordBtn')) $('hotkeyRecordBtn').textContent = 'Modifier';
  const c = shotsCfg();
  if(cancel){ c.hotkey = hotkeyPrev; renderHotkeyCaps(c.hotkey); await pushShotsCfg(); return; }
  c.hotkey = acc;
  renderHotkeyCaps(acc);
  const r = await pushShotsCfg();
  if(r && !r.ok){
    // Raccourci refusé (déjà pris par une autre appli) : on garde l'ancien.
    c.hotkey = hotkeyPrev; renderHotkeyCaps(c.hotkey);
    const m = $('shotHotkeyMsg'); const err = r.error;
    await pushShotsCfg();
    m.className = 'status-msg err'; m.textContent = `${hotkeyLabel(acc).join(' + ')} : ${err} L'ancien raccourci est conservé.`;
    return;
  }
  queueSaveDb();
}
function onHotkeyKeydown(e){
  if(!hotkeyRec) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if(e.key === 'Escape'){ hotkeyStop(true); return; }
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
  if(['Control','Alt','Shift','Meta','AltGraph'].includes(e.key)){
    $('hotkeyCaps').innerHTML = mods.map(k => `<kbd>${k === 'Shift' ? 'Maj' : k}</kbd>`).join('<span class="plus">+</span>') + '<span class="plus">+</span><span class="rec-txt">…</span>';
    return;
  }
  const k = hotkeyKeyName(e);
  const m = $('shotHotkeyMsg');
  if(!k){ m.className = 'status-msg err'; m.textContent = `Touche « ${e.key} » non prise en charge : essaie une lettre, un chiffre ou une touche F.`; return; }
  if(!mods.length && !/^F\d{1,2}$|^PrintScreen$|^Pause$|^Scrolllock$|^num/.test(k)){ m.className = 'status-msg err'; m.textContent = 'Ajoute Ctrl, Alt ou Maj (sauf pour les touches F1–F24, Impr. écran et le pavé numérique).'; return; }
  hotkeyStop(false, [...mods, k].join('+'));
}
function bindShotsSettings(){
  if(!$('shotsModalOverlay')) return;
  const c = shotsCfg();
  loadShotsForm();
  const save = () => { queueSaveDb(); pushShotsCfg(); };
  $('shotSource').addEventListener('change', e => { c.source = e.target.value; save(); });
  $('shotAutoAll').addEventListener('change', e => {
    c.autoEnabled = e.target.checked;
    if(c.autoEnabled && !c.auto.takeoff && !c.auto.cruise && !c.auto.landing) c.auto = { takeoff: true, cruise: true, landing: true };
    loadShotsForm(); save();
  });
  [['shotAutoTakeoff','takeoff'],['shotAutoCruise','cruise'],['shotAutoLanding','landing']].forEach(([id, k]) => $(id).addEventListener('change', e => { c.auto[k] = e.target.checked; save(); }));
  $('shotSound').addEventListener('change', e => { shotsCfg().sound = e.target.checked; save(); if(e.target.checked) shutterSound(true); });
  $('shotVolume').addEventListener('input', e => { shotsCfg().volume = +e.target.value; $('shotVolumeVal').textContent = e.target.value + '%'; updateRangeFill(e.target); });
  $('shotVolume').addEventListener('change', () => { save(); shutterSound(true); });
  // Écoute du clavier AVANT tous les autres raccourcis de l'appli (Ctrl+1…9, F, V, P…).
  window.addEventListener('keydown', onHotkeyKeydown, true);
}
FBv15.shotHotkeyClear = () => { if(hotkeyRec) hotkeyRec = false; $('hotkeyRecordBtn').textContent = 'Modifier'; shotsCfg().hotkey = ''; renderHotkeyCaps(''); queueSaveDb(); pushShotsCfg(); };
FBv15.shotHotkeyReset = () => { if(hotkeyRec) hotkeyRec = false; $('hotkeyRecordBtn').textContent = 'Modifier'; shotsCfg().hotkey = 'Ctrl+Alt+F12'; renderHotkeyCaps('Ctrl+Alt+F12'); queueSaveDb(); pushShotsCfg(); };

Object.assign(FBv15, { bindShotsSettings, pushShotsCfg, onShotTaken, flightShotNames });
})();
