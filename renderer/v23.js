/* =========================================================
   FlightBrief 2.3
   ---------------------------------------------------------
   • Captures : watermark automatique et atelier de retouche (rendu : photo.js, fichiers : shots.js).
   • Discord : publication des captures et des cartes d'atterrissage (discord.js).
   • Outils : trouver un parking (stands.js).
   ========================================================= */
(function(){
'use strict';
const FBv23 = {};
window.FBv23 = FBv23;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));
const notice = o => FBNotice.show(o);
const fail = (title, text) => notice({ kind: 'err', title, text, ms: 9000 });

/* ---------------- Captures : image, watermark ---------------- */
const loadImg = src => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Image illisible.')); i.src = src; });
let _logo = null;
async function assets(){
  if(!_logo) _logo = window.shots.logo().then(loadImg).catch(() => null);
  // Hors ligne, la police du web manque : on n'attend pas plus d'une seconde et demie.
  await Promise.race([document.fonts.load(`700 40px ${FBPhoto.FONT}`).catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
  return _logo;
}
function photoCfg(){ const c = db.photoCfg = db.photoCfg || {}; if(c.auto == null) c.auto = true; c.wm = { ...FBPhoto.WATERMARK, ...(c.wm || {}) }; return c; }
function pilotName(){ const p = db.userProfile || {}; return p.twitchHandle ? '@' + p.twitchHandle.replace(/^@/, '') : (p.firstName || ''); }
function defaultWm(){ const wm = { ...photoCfg().wm }; if(!wm.text) wm.text = pilotName(); return wm; }
const mimeOf = name => /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg';
// Safari ne sait pas écrire du WebP et rend alors du PNG : le contenu reste lisible partout.
const toData = (cv, name) => cv.toDataURL(mimeOf(name), 0.92);

// Appelé à chaque nouvelle capture : renvoie la capture avec son watermark (ou telle quelle).
FBv23.onShot = async shot => {
  try{
    const c = photoCfg(), wm = defaultWm();
    if(c.auto && wm.on){
      const o = await window.shots.original(shot.name), edit = FBPhoto.newEdit(wm);
      const r = await window.shots.saveEdit(shot.name, toData(FBPhoto.render(await loadImg(o.dataUrl), edit, { logo: await assets() }), shot.name), edit);
      if(r.ok) shot = { ...shot, url: r.url };
    }
    rememberShot(shot);
    // Simulateur introuvable : la capture montre tout l'écran, elle ne part jamais toute seule.
    if(discordCfg().autoShots && shot.from === 'window') autoPost('shot', await shotVars(shot.name), () => window.shots.dataUrl(shot.name));
    else if(discordCfg().autoShots) notice({ kind: 'info', title: 'Capture non publiée', text: "Elle montre tout ton écran, pas seulement le simulateur. Vérifie-la avant de l'envoyer sur Discord.", ms: 9000, actions: [{ label: 'Publier sur Discord', fn: () => FBv23.shareShot(shot.name) }] });
  }catch(e){ console.warn('[v2.3] watermark', e); }
  return shot;
};

/* ---------------- Atelier de retouche ---------------- */
let ED = null; // { name, img, logo, edit, had, cropping, done }
const SLIDERS = [['exposure', 'Exposition'], ['contrast', 'Contraste'], ['saturation', 'Saturation'], ['warmth', 'Température'], ['shadows', 'Ombres'], ['vignette', 'Vignettage', 0]];
const RATIOS = [['', 'Libre'], ['16:9', '16:9'], ['4:3', '4:3'], ['1:1', '1:1'], ['4:5', '4:5'], ['9:16', '9:16']];

FBv23.editPhoto = async (name, done) => {
  const o = await window.shots.original(name);
  if(!o) return fail('Retouche impossible', 'Capture introuvable.');
  let img; try{ img = await loadImg(o.dataUrl); }catch(e){ return fail('Retouche impossible', e.message); }
  const base = FBPhoto.newEdit(defaultWm()), e = o.edit;
  ED = { name, img, logo: await assets(), had: !!e, cropping: false, ratio: '', done,
    edit: e ? { filter: e.filter, adjust: { ...base.adjust, ...e.adjust }, crop: e.crop || null, wm: { ...base.wm, ...e.wm } } : base };
  buildEditor();
  $('photoEditor').classList.remove('hidden');
  paint();
};
function buildEditor(){
  const thumb = { ...ED.edit, wm: { on: false }, crop: null, adjust: { ...FBPhoto.ADJUST } };
  $('peFilters').innerHTML = Object.entries(FBPhoto.FILTERS).map(([k, f]) => `<button type="button" data-filter="${k}"><img alt="" src="${FBPhoto.render(ED.img, { ...thumb, filter: k }, { maxW: 120 }).toDataURL('image/jpeg', 0.7)}"><span>${esc(f.label)}</span></button>`).join('');
  $('peSliders').innerHTML = SLIDERS.map(([k, l, min]) => `<div class="field"><label for="pe_${k}">${l}</label><div class="range-row"><input type="range" id="pe_${k}" data-adj="${k}" min="${min == null ? -100 : min}" max="100" step="1"><span class="val-label"></span></div></div>`).join('');
  $('peRatios').innerHTML = RATIOS.map(([v, l]) => `<button type="button" class="btn small" data-ratio="${v}">${l}</button>`).join('');
  syncEditor();
}
function syncEditor(){
  const e = ED.edit;
  $('peFilters').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.filter === e.filter); b.setAttribute('aria-pressed', b.dataset.filter === e.filter); });
  $('peSliders').querySelectorAll('input').forEach(i => { i.value = e.adjust[i.dataset.adj]; i.nextElementSibling.textContent = (i.value > 0 ? '+' : '') + i.value; updateRangeFill(i); });
  $('peCropBtn').textContent = ED.cropping ? '✓ Valider le cadre' : '✂ Recadrer';
  $('peRatios').classList.toggle('hidden', !ED.cropping);
  $('peRatios').querySelectorAll('button').forEach(b => b.classList.toggle('primary', b.dataset.ratio === ED.ratio));
  $('peWmOn').checked = e.wm.on; $('peWmLogo').checked = e.wm.logo; $('peWmName').checked = e.wm.name; $('peWmApp').checked = e.wm.app;
  $('peWmText').value = e.wm.text; $('peWmPos').value = e.wm.pos;
  $('peWmOpacity').value = e.wm.opacity; $('peWmOpacity').nextElementSibling.textContent = e.wm.opacity + '%'; updateRangeFill($('peWmOpacity'));
  $('peWmSub').classList.toggle('disabled', !e.wm.on);
  $('peRevert').classList.toggle('hidden', !ED.had);
}
let _raf = 0;
function paint(){
  cancelAnimationFrame(_raf);
  _raf = requestAnimationFrame(() => {
    if(!ED) return;
    const src = FBPhoto.render(ED.img, ED.edit, { logo: ED.logo, maxW: 1400, full: ED.cropping }), cv = $('peCanvas');
    cv.width = src.width; cv.height = src.height; cv.getContext('2d').drawImage(src, 0, 0);
    placeCrop();
  });
}
function placeCrop(){
  const box = $('peCrop'), c = ED.edit.crop || { x: 0, y: 0, w: 1, h: 1 };
  box.classList.toggle('hidden', !ED.cropping);
  Object.assign(box.style, { left: c.x * 100 + '%', top: c.y * 100 + '%', width: c.w * 100 + '%', height: c.h * 100 + '%' });
}
const ratioValue = () => { const [a, b] = ED.ratio.split(':'); return b ? a / b : null; };
function dragCrop(ev){
  if(!ED || !ED.cropping) return;
  ev.preventDefault();
  const box = $('peCrop'), r = $('peCanvas').getBoundingClientRect(), corner = ev.target.dataset.c || '', s = { ...(ED.edit.crop || { x: 0, y: 0, w: 1, h: 1 }) }, x0 = ev.clientX, y0 = ev.clientY;
  const k = ratioValue() && ratioValue() * ED.img.naturalHeight / ED.img.naturalWidth; // largeur / hauteur, en fractions
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), MIN = 0.08;
  const move = m => {
    const dx = (m.clientX - x0) / r.width, dy = (m.clientY - y0) / r.height;
    if(!corner){ ED.edit.crop = { ...s, x: clamp(s.x + dx, 0, 1 - s.w), y: clamp(s.y + dy, 0, 1 - s.h) }; return placeCrop(); }
    const left = corner[1] === 'l', top = corner[0] === 't', ax = left ? s.x + s.w : s.x, ay = top ? s.y + s.h : s.y; // coin opposé, fixe
    const maxW = left ? ax : 1 - ax, maxH = top ? ay : 1 - ay;
    let w = clamp(s.w + (left ? -dx : dx), MIN, maxW), h = clamp(s.h + (top ? -dy : dy), MIN, maxH);
    if(k){ w = Math.min(w, maxH * k); h = w / k; }
    ED.edit.crop = { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h };
    placeCrop();
  };
  const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up); };
  box.setPointerCapture(ev.pointerId);
  box.addEventListener('pointermove', move); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
}
FBv23.editorClose = () => { ED = null; $('photoEditor').classList.add('hidden'); };
FBv23.editorCrop = () => { ED.cropping = !ED.cropping; syncEditor(); paint(); };
FBv23.editorReset = () => { ED.edit = FBPhoto.newEdit(defaultWm()); ED.ratio = ''; syncEditor(); paint(); };
FBv23.editorKeepWm = () => {
  const { text, ...wm } = ED.edit.wm;
  photoCfg().wm = { ...wm, text: text === pilotName() ? '' : text }; queueSaveDb(); // '' = suit le Profil
  notice({ kind: 'ok', title: 'Watermark enregistré', text: 'Il sera appliqué aux prochaines captures.', ms: 4000 });
};
async function saveEditor(revert){
  const ed = ED, btns = $('photoEditor').querySelectorAll('.pe-foot button');
  btns.forEach(b => b.disabled = true);
  try{
    const r = await window.shots.saveEdit(ed.name, revert ? null : toData(FBPhoto.render(ed.img, ed.edit, { logo: ed.logo }), ed.name), ed.edit);
    if(!r.ok) return fail('Enregistrement impossible', r.error);
    FBv23.editorClose();
    if(ed.done) await ed.done();
  } finally { btns.forEach(b => b.disabled = false); }
}
FBv23.editorSave = () => saveEditor(false);
FBv23.editorRevert = () => saveEditor(true);
function bindEditor(){
  $('peFilters').addEventListener('click', e => { const b = e.target.closest('[data-filter]'); if(b){ ED.edit.filter = b.dataset.filter; syncEditor(); paint(); } });
  $('peSliders').addEventListener('input', e => { ED.edit.adjust[e.target.dataset.adj] = +e.target.value; syncEditor(); paint(); });
  $('peRatios').addEventListener('click', e => {
    const b = e.target.closest('[data-ratio]'); if(!b) return;
    ED.ratio = b.dataset.ratio;
    ED.edit.crop = ED.ratio ? FBPhoto.centeredCrop(ratioValue(), ED.img.naturalWidth, ED.img.naturalHeight) : null;
    syncEditor(); placeCrop();
  });
  $('peCrop').addEventListener('pointerdown', dragCrop);
  [['peWmOn', 'on'], ['peWmLogo', 'logo'], ['peWmName', 'name'], ['peWmApp', 'app']].forEach(([id, k]) => $(id).addEventListener('change', e => { ED.edit.wm[k] = e.target.checked; syncEditor(); paint(); }));
  $('peWmText').addEventListener('input', e => { ED.edit.wm.text = e.target.value; paint(); });
  $('peWmPos').addEventListener('change', e => { ED.edit.wm.pos = e.target.value; paint(); });
  $('peWmOpacity').addEventListener('input', e => { ED.edit.wm.opacity = +e.target.value; syncEditor(); paint(); });
  // Avant les raccourcis de la visionneuse, ouverte dessous.
  window.addEventListener('keydown', e => {
    if(!ED) return;
    if(e.key === 'Escape') FBv23.editorClose();
    e.stopImmediatePropagation();
  }, true);
  $('shotWmAuto').checked = photoCfg().auto;
  $('shotWmAuto').addEventListener('change', e => { photoCfg().auto = e.target.checked; queueSaveDb(); });
}

/* ---------------- Discord ---------------- */
let discordReady = false;
function discordCfg(){
  const c = db.discordCfg = { autoLanding: false, autoShots: false, ...(db.discordCfg || {}) };
  c.templates = { ...FBDiscord.DEFAULTS, ...(c.templates || {}) }; // un modèle par usage, utilisé aussi en automatique
  if(!Array.isArray(c.saved)) c.saved = [];                        // modèles enregistrés : [{ name, text }]
  return c;
}

async function post(text, dataUrl, quiet){
  if(!discordReady){
    if(!quiet) notice({ kind: 'info', title: "Discord n'est pas configuré", text: 'Colle le webhook de ton salon dans Réglages → Application.', ms: 9000,
      actions: [{ label: 'Configurer', primary: true, fn: () => { ['lightbox', 'routeModalOverlay'].forEach(id => $(id).classList.add('hidden')); switchView('admin'); adminShow('app'); $('dcWebhook').scrollIntoView({ block: 'center' }); $('dcWebhook').focus(); } }] });
    return { ok: false };
  }
  const r = await window.discord.post(text, dataUrl);
  if(r.ok) notice({ kind: 'ok', title: 'Publié sur Discord', ms: 3500, sound: !quiet, key: 'discord' }); else fail('Publication Discord impossible', r.error);
  return r;
}

/* v2.7 — Valeurs des variables. Le vol auquel l'image est rattachée passe d'abord ; sinon, ce qui a
   été noté au moment de la capture. Une image sans vol connu ne reçoit jamais le briefing en cours. */
let _tel = null, _telAt = 0, _simName = '';
if(window.tracker){
  window.tracker.onTelemetry(d => { _tel = d; _telAt = Date.now(); });
  window.tracker.onStatus(d => { if(d && d.sim) _simName = d.sim; if(!d || !d.connected) _tel = null; });
}
const nf = v => Math.round(v).toLocaleString(FBI18N.locale());
const hhmm = ts => new Date(ts).toLocaleTimeString(FBI18N.locale(), { hour: '2-digit', minute: '2-digit' });
const day = ts => new Date(ts).toLocaleDateString(FBI18N.locale());
const airlineOf = cs => (/^([A-Z]{3})\d/.exec(String(cs || '').trim().toUpperCase()) || [])[1] || ''; // shortcut: code OACI seulement, une table de noms si on veut « Air France »
// Vol en cours, vu par le tracker (null s'il ne suit rien).
function liveVars(ts){
  if(!_tel || Date.now() - _telAt > 15000 || !Number.isFinite(_tel.lat)) return null;
  const v = id => el(id).value.trim(), o = _overlayTelemetry, cs = v('callsign');
  return { callsign: cs, airline: airlineOf(cs), aircraft: v('aircraft') || _tel.title, dep: v('depIcao').toUpperCase(), arr: v('arrIcao').toUpperCase(), departure_name: v('depName'), arrival_name: v('arrName'), route: v('routeText'),
    altitude: nf(_tel.altFt) + ' ft', speed: nf(_tel.gsKt) + ' kt', phase: o.phase ? FBI18N.tr(phaseMeta(o.phase).label) : '', distance: o.distanceNm != null ? nf(o.distanceNm) + ' NM' : '',
    eta: o.etaIso ? hhmm(o.etaIso) : '', date: day(ts), time: hhmm(ts), simulator: _simName };
}
async function flightVars(f){
  const td = f.trackData || {}, t = td.touchdown || {}, sc = FBShared.flightLandingScore(f), fpm = FBShared.flightLandingRate(f), d = FBShared.flightDistance(f, cachedAirportLookup), h = db.hangar.find(x => x.id === f.aircraftId);
  return { callsign: f.callsign, airline: airlineOf(f.callsign), aircraft: f.aircraft, registration: h && h.registration, dep: f.dep, arr: f.arr,
    distance: d.nm != null ? nf(d.nm) + ' NM' : '', duration: f.durationMin ? minToHhmm(f.durationMin) : '', runway: t.zone && (t.zone.thresholdIdent || t.zone.runway),
    fpm: fpm != null ? FBShared.fmtFpm(fpm) : '', gforce: t.gForce != null ? (+t.gForce).toFixed(2) + ' G' : '', grade: sc && sc.letter, date: f.date ? FBShared.fmtDateFr(f.date) : '', simulator: td.simulator, network: f.network };
}
async function withNames(v){
  v = { ...v, pilot: pilotName() };
  for(const [code, key] of [['dep', 'departure_name'], ['arr', 'arrival_name']]) if(v[code] && !v[key]){
    const a = await window.api.lookupAirport(v[code]).catch(() => null);
    if(a) v[key] = a.name;
  }
  return v;
}
function rememberShot(shot){
  const v = liveVars(shot.ts || Date.now()); if(!v) return;
  const all = db.shotInfo = db.shotInfo || {};
  all[shot.name] = Object.fromEntries(Object.entries(v).filter(([, x]) => x));
  Object.keys(all).slice(0, -300).forEach(k => delete all[k]); // les 300 dernières suffisent
  queueSaveDb();
}
async function shotVars(name){
  const f = db.logbook.find(x => [...((x.trackData && x.trackData.screenshots) || []), ...(x.screenshots || [])].includes(name));
  const fv = f ? Object.fromEntries(Object.entries(await flightVars(f)).filter(([, x]) => x)) : {};
  return withNames({ ...((db.shotInfo || {})[name] || {}), ...fv });
}
async function cardVars(a, f){
  const z = a.zone, base = f ? await flightVars(f) : (liveVars(Date.now()) || {});
  return withNames({ ...base, callsign: a.callsign || base.callsign, dep: a.dep || base.dep, arr: a.arr || a.icao || base.arr, arrival_name: a.airport || '',
    fpm: FBShared.fmtFpm(a.fpm), gforce: a.gForce != null ? (+a.gForce).toFixed(2) + ' G' : '', grade: a.letter, runway: z && (z.thresholdIdent || String(z.runway || '')) });
}
async function autoPost(kind, vars, image){
  if(!discordReady) return;
  const r = FBDiscord.auto(discordCfg().templates[kind], kind, vars);
  if(r.shortened) notice({ kind: 'warn', title: 'Message Discord raccourci', text: 'Ton modèle dépasse 1 900 caractères une fois rempli : le message court a été envoyé.', ms: 9000 });
  return post(r.text, await image(), true);
}
FBv23.shareShot = async name => openDc({ kind: 'shot', vars: await shotVars(name), image: await window.shots.dataUrl(name) });

/* ---- Fenêtre de message : envoi (avec image) ou modification d'un modèle ---- */
let DC = null; // { kind, vars, image, onSent, template, busy }
function openDc(o){
  if(!o.template && !discordReady) return post('', null);
  DC = o;
  const c = discordCfg();
  $('dcTitle').textContent = o.template ? (o.kind === 'landing' ? 'Message des atterrissages' : 'Message des captures') : 'Publier sur Discord';
  $('dcImg').src = o.image || ''; $('dcImg').classList.toggle('hidden', !o.image);
  $('dcOnlyImg').classList.toggle('hidden', !o.image);
  $('dcReset').classList.toggle('hidden', !o.template);
  $('dcSend').textContent = o.template ? 'Enregistrer' : 'Envoyer';
  $('dcSavedName').value = '';
  $('dcText').value = c.templates[o.kind];
  dcTemplates('kind:' + o.kind); dcRefresh();
  $('dcModal').classList.remove('hidden'); $('dcText').focus();
}
function dcTemplates(cur){
  const c = discordCfg(), o = (v, l) => `<option value="${esc(v)}">${esc(l)}</option>`;
  $('dcTpl').innerHTML = o('kind:shot', FBI18N.tr('Captures')) + o('kind:landing', FBI18N.tr('Atterrissages')) + c.saved.map((s, i) => o('saved:' + i, s.name)).join('');
  $('dcTpl').value = cur;
  $('dcTplDel').classList.toggle('hidden', !cur.startsWith('saved:'));
}
function dcRefresh(){
  if(!DC) return;
  const src = $('dcText').value, text = FBDiscord.fill(src, DC.vars), bad = FBDiscord.unknown(src), long = text.length > FBDiscord.MAX, empty = !text && !DC.image;
  const gone = [...new Set([...src.matchAll(/\{([a-z_]+)\}/gi)].map(m => m[1].toLowerCase()))].filter(k => FBDiscord.VARS[k] && !DC.vars[k]);
  $('dcPreview').innerHTML = FBDiscord.preview(text) || '';
  $('dcCount').textContent = `${nf(text.length)} / ${nf(FBDiscord.MAX)}`; $('dcCount').classList.toggle('over', long);
  $('dcWarn').textContent = long ? 'Message trop long : raccourcis-le pour pouvoir l\'envoyer.' : bad.length ? `Variable inconnue, elle ne sera pas publiée : ${bad.join(', ')}` : gone.length && !DC.template ? `Donnée absente pour cette image, retirée du message : ${gone.join(', ')}` : '';
  $('dcSend').disabled = DC.busy || (!DC.template && (long || empty)); $('dcOnlyImg').disabled = !!DC.busy;
}
FBv23.dcClose = () => { DC = null; $('dcModal').classList.add('hidden'); $('dcImg').src = ''; };
FBv23.dcSend = async imageOnly => {
  const d = DC; if(!d || d.busy) return;
  if(d.template){ discordCfg().templates[d.kind] = $('dcText').value; queueSaveDb(); FBv23.dcClose(); renderDiscord(); return; }
  d.busy = true; dcRefresh();
  try{
    const r = await post(imageOnly ? '' : FBDiscord.fill($('dcText').value, d.vars), d.image);
    if(r.ok){ if(d.onSent) d.onSent(); if(DC === d) FBv23.dcClose(); }
  } finally { d.busy = false; dcRefresh(); }
};
FBv23.dcReset = () => { $('dcText').value = FBDiscord.DEFAULTS[DC.kind]; dcRefresh(); };
FBv23.dcSaveAs = () => {
  const c = discordCfg(), name = $('dcSavedName').value.trim().slice(0, 40); if(!name){ $('dcSavedName').focus(); return; }
  let i = c.saved.findIndex(s => s.name === name); if(i < 0) i = c.saved.push({ name, text: '' }) - 1;
  c.saved[i].text = $('dcText').value; $('dcSavedName').value = ''; queueSaveDb(); dcTemplates('saved:' + i);
  notice({ kind: 'ok', title: 'Modèle enregistré', text: name, ms: 3500, sound: false, key: 'dc-tpl' });
};
FBv23.dcDelTpl = () => { const i = +$('dcTpl').value.split(':')[1]; discordCfg().saved.splice(i, 1); queueSaveDb(); dcTemplates('kind:' + DC.kind); };
FBv23.dcEditTemplate = async kind => {
  const f = [...db.logbook].reverse().find(x => FBShared.flightLandingRate(x) != null) || db.logbook[db.logbook.length - 1];
  const ex = { callsign: 'AFR23F', airline: 'AFR', aircraft: 'A320', dep: 'LFPG', arr: 'LFBO', departure_name: 'Paris Charles de Gaulle', arrival_name: 'Toulouse Blagnac', distance: '323 NM', duration: '1h15', fpm: '-142 ft/min', gforce: '1.18 G', grade: 'A' };
  openDc({ kind, template: true, vars: await withNames(f ? await flightVars(f) : ex) });
};
// Insère une variable, un emoji ou une mise en forme à l'endroit du curseur.
function dcInsert(before, after){
  const t = $('dcText'), a = t.selectionStart, b = t.selectionEnd;
  t.setRangeText(before + t.value.slice(a, b) + (after || ''), a, b, 'end');
  if(after && a === b) t.selectionStart = t.selectionEnd = a + before.length;
  t.focus(); dcRefresh();
}
function bindDc(){
  $('dcVars').innerHTML = Object.entries(FBDiscord.VARS).map(([k, l]) => `<button type="button" data-ins="{${k}}" title="${esc(l)}">{${k}}</button>`).join('');
  $('dcTools').innerHTML = [['**', '**', '<b>G</b>', 'Gras'], ['*', '*', '<i>I</i>', 'Italique'], ['__', '__', '<u>S</u>', 'Souligné'], ['> ', '', '❝', 'Citation'], ...['✈️', '🛬', '🛫', '📷', '🌍', '🌙', '🔥', '👋'].map(x => [x, '', x, 'Emoji'])]
    .map(([a, b, h, l]) => `<button type="button" data-ins="${a}" data-after="${b}" title="${l}" aria-label="${l}">${h}</button>`).join('');
  $('dcModal').addEventListener('click', e => { const b = e.target.closest('[data-ins]'); if(b) dcInsert(b.dataset.ins, b.dataset.after); });
  $('dcText').addEventListener('input', dcRefresh);
  $('dcTpl').addEventListener('change', e => {
    const [k, v] = e.target.value.split(':'), c = discordCfg();
    $('dcText').value = k === 'kind' ? c.templates[v] : c.saved[+v].text; $('dcTplDel').classList.toggle('hidden', k === 'kind'); dcRefresh();
  });
  window.addEventListener('keydown', e => { if(DC && e.key === 'Escape'){ FBv23.dcClose(); e.stopImmediatePropagation(); } }, true);
}
const flightLine = f => [String(f.callsign || '').trim(), f.dep && f.arr ? `${f.dep} → ${f.arr}` : (f.arr || f.icao || '')].filter(Boolean).join(' · ') || 'FlightBrief';

// Carte d'atterrissage d'un vol du logbook, au même format que celle affichée au toucher.
function cardOfFlight(f){
  const td = f.trackData || {}, t = td.touchdown || {}, fpm = td.landingRateFpm ?? td.landingRate;
  if(fpm == null) return null;
  const sc = FBShared.flightLandingScore(f), g = FBShared.landingGrade(fpm, FBShared.flightCategory(f));
  return { fpm, gForce: t.gForce, bounces: td.bounceCount || 0, partial: !!(sc && sc.partial), score: sc && sc.score, letter: sc && sc.letter, color: sc ? sc.color : '#7c8894', gradeLabel: g && g.label.replace(/\s*\(.*\)$/, ''),
    windDir: t.windDir, windKt: t.windKt, crosswindKt: t.crosswindKt, zone: t.zone, callsign: f.callsign, dep: f.dep, arr: f.arr, icao: f.arr, aircraft: f.aircraft };
}
async function landingImage(a){
  const W = 1200, H = 675, cv = document.createElement('canvas'), ctx = cv.getContext('2d'), logo = await assets(), F = FBPhoto.FONT, T = FBI18N.tr;
  cv.width = W; cv.height = H;
  const bg = ctx.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#1b232c'); bg.addColorStop(1, '#0a0d11'); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = a.color; ctx.fillRect(0, 0, 12, H);
  const text = (s, x, y, font, color, max) => { ctx.font = font + ' ' + F; ctx.fillStyle = color; ctx.fillText(s, x, y, max); };
  ctx.lineWidth = 10; ctx.strokeStyle = a.color; ctx.beginPath(); ctx.arc(160, 185, 90, 0, Math.PI * 2); ctx.stroke();
  ctx.textAlign = 'center'; text(a.letter || '—', 160, 216, '700 88px', a.color); ctx.textAlign = 'left';
  text(flightLine(a), 300, 112, '600 34px', '#8a96a2', 840);
  text(FBShared.fmtFpm(a.fpm), 300, 204, '700 88px', '#e7edf2', 840);
  text([a.gradeLabel && T(a.gradeLabel), a.score != null ? a.score + '/100' : '', a.partial ? T('note partielle') : ''].filter(Boolean).join(' · '), 300, 256, '600 34px', a.color, 840);
  const stats = [['Facteur G', a.gForce != null ? (+a.gForce).toFixed(2) : '—'], ['Rebonds', String(a.bounces || 0)],
    ['Vent', a.windKt != null ? `${String(a.windDir ?? 0).padStart(3, '0')}/${a.windKt}` : '—'], ['Travers', a.crosswindKt != null ? Math.abs(a.crosswindKt) + ' kt' : '—']];
  stats.forEach(([l, v], i) => { const x = 60 + i * 275; ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.fillRect(x, 320, 255, 104); text(T(l), x + 20, 356, '600 22px', '#8a96a2'); text(v, x + 20, 402, '700 36px', '#e7edf2', 215); });
  const z = a.zone;
  if(z && z.lengthFt){
    const x = 60, w = 1080, y = 468, h = 62, px = x + w * Math.max(0, Math.min(1, z.distanceFromThresholdFt / z.lengthFt));
    const off = Math.max(-h / 2, Math.min(h / 2, (+z.lateralOffsetFt || 0) / 8 * 3)) * (z.side === 'droite' ? 1 : -1);
    ctx.fillStyle = '#2a323b'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 3; ctx.setLineDash([28, 22]); ctx.beginPath(); ctx.moveTo(x + 30, y + h / 2); ctx.lineTo(x + w - 30, y + h / 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#ff5c5c'; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(px, y + h / 2 + off, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    text(`${T('Piste')} ${String(z.runway).split('/')[0]} · ${FBShared.fmtLen(z.distanceFromThresholdFt)}`, x, y + h + 42, '600 26px', '#8a96a2', 600);
  }
  FBPhoto.drawWatermark(ctx, { ...FBPhoto.WATERMARK, text: pilotName(), opacity: 100 }, logo);
  return cv.toDataURL('image/png');
}
FBv23._landingImage = id => landingImage(cardOfFlight(db.logbook.find(x => x.id === id))); // (tests)
const shareCard = async (a, f, onSent) => openDc({ kind: 'landing', vars: await cardVars(a, f), image: await landingImage(a), onSent });
FBv23.shareLanding = id => { const f = db.logbook.find(x => x.id === id), a = f && cardOfFlight(f); if(a) return shareCard(a, f); };
// Au toucher : bouton sur la carte affichée, ou publication directe si l'option est cochée.
FBv23.onLanding = (a, toast) => {
  const card = { ...a, dep: el('depIcao').value.trim().toUpperCase(), arr: a.icao || el('arrIcao').value.trim().toUpperCase() };
  if(discordCfg().autoLanding){ cardVars(card).then(v => autoPost('landing', v, () => landingImage(card))).catch(e => console.warn('[discord]', e)); return; }
  if(!discordReady || !toast) return;
  const b = document.createElement('button');
  b.className = 'btn small'; b.style.marginTop = '10px'; b.textContent = 'Publier sur Discord';
  b.onclick = async () => { b.disabled = true; await shareCard(card, null, () => b.remove()); b.disabled = false; };
  toast.appendChild(b);
};
FBv23.onRouteModal = f => {
  const b = $('routeDiscordBtn'); b.classList.toggle('hidden', !cardOfFlight(f));
  b.onclick = async () => { b.disabled = true; try{ await FBv23.shareLanding(f.id); } finally { b.disabled = false; } };
};
function renderDiscord(){
  $('dcState').textContent = discordReady ? 'Salon connecté ✓' : 'Aucun salon connecté.';
  $('dcState').className = 'status-msg ' + (discordReady ? 'ok' : '');
  $('dcConnected').classList.toggle('hidden', !discordReady);
  const c = discordCfg(); $('dcTplShot').textContent = c.templates.shot || '—'; $('dcTplLanding').textContent = c.templates.landing || '—';
}
FBv23.discordSave = async clear => {
  const v = $('dcWebhook').value.trim();
  if(!clear && !v) return;
  const r = await window.discord.setWebhook(clear ? '' : v);
  if(!r.ok){ $('dcState').className = 'status-msg err'; $('dcState').textContent = r.error; return; }
  $('dcWebhook').value = ''; discordReady = r.configured; renderDiscord();
};
FBv23.discordTest = () => post('✈️ FlightBrief', null);
async function initDiscord(){
  discordReady = (await window.discord.info()).configured;
  const c = discordCfg();
  [['dcAutoLanding', 'autoLanding'], ['dcAutoShots', 'autoShots']].forEach(([id, k]) => { $(id).checked = c[k]; $(id).addEventListener('change', e => { db.discordCfg[k] = e.target.checked; queueSaveDb(); }); });
  bindDc(); renderDiscord();
}

/* ---------------- Outils : trouver un parking ---------------- */
let PK = null, pkMap = null, pkLayer = null;
const PK_CATS = { light: 'Avion léger', medium: 'Moyen-courrier', heavy: 'Gros porteur', jumbo: 'Très gros porteur' };
FBv23.onTools = () => {
  const v = id => el(id).value.trim(), cs = /^([A-Z]{3})\d/.exec(v('callsign').toUpperCase());
  if(!$('pkIcao').value) $('pkIcao').value = v('arrIcao').toUpperCase();
  if(!$('pkAirline').value && cs) $('pkAirline').value = cs[1];
  const cur = $('pkAircraft').value, hg = db.hangar || [], mine = FBShared.suggestHangarAircraft(hg, v('aircraft'));
  $('pkAircraft').innerHTML = hg.map(a => `<option value="hg:${esc(a.id)}">${esc(a.name)}${a.icaoType ? ' · ' + esc(a.icaoType) : ''}</option>`).join('')
    + Object.entries(PK_CATS).map(([k, l]) => `<option value="cat:${k}">${l}</option>`).join('');
  $('pkAircraft').value = cur || (mine ? 'hg:' + mine.id : 'cat:medium');
  if(pkMap) setTimeout(() => pkMap.invalidateSize(), 60);
};
FBv23.parkingFind = async () => {
  const sel = $('pkAircraft').value, a = sel.startsWith('hg:') ? db.hangar.find(x => 'hg:' + x.id === sel) : null, m = $('pkMsg');
  $('pkBtn').disabled = true; m.className = 'status-msg'; m.textContent = 'Recherche des parkings…';
  let r;
  try{ r = await window.stands.find({ icao: $('pkIcao').value, airline: $('pkAirline').value, type: a ? a.icaoType : '', category: a ? a.category : sel.slice(4) }); }
  catch(e){ r = { ok: false, error: e.message }; }
  finally{ $('pkBtn').disabled = false; }
  PK = r.ok && r.list.length ? r : null;
  $('pkResult').classList.toggle('hidden', !PK);
  if(!r.ok || !r.list.length){ m.className = 'status-msg err'; m.textContent = r.error || `Aucun parking assez grand pour cet avion à ${r.icao}.`; return; }
  m.textContent = '';
  const hits = r.list.filter(s => s.match).length;
  if(r.airline && !hits){ m.className = 'status-msg warn'; m.textContent = `Aucun poste connu pour ${r.airline} à ${r.icao} : voici ceux adaptés à ton avion.`; }
  // Le tirage se fait parmi les postes à égalité en tête : ceux de la compagnie, à la bonne taille.
  PK.best = r.list.filter(s => s.rank === r.list[0].rank);
  FBv23.parkingNext();
};
FBv23.parkingNext = () => { const o = PK.best.filter(s => s !== PK.sel), from = o.length ? o : PK.best; showStand(from[Math.floor(Math.random() * from.length)]); };
FBv23.parkingPick = i => showStand(PK.list[i]);
function showStand(s){
  PK.sel = s;
  const use = { airline: 'Passagers', cargo: 'Fret', general_aviation: 'Aviation générale' }[s.use] || '';
  $('pkPick').innerHTML = `<div class="pk-name" data-no-i18n>${esc(s.name)}</div>
    <div class="pk-tags"><span>Taille ${esc(s.size)}</span>${use ? `<span>${use}</span>` : ''}<span>${s.kind === 'gate' ? 'Au contact' : 'Au large'}</span>${s.match ? `<span class="on">Utilisé par ${esc(PK.airline)}</span>` : ''}</div>
    ${s.airlines.length ? `<div class="hint" data-no-i18n>${esc(s.airlines.join(' · '))}</div>` : ''}`;
  $('pkNext').classList.toggle('hidden', PK.best.length < 2);
  $('pkList').innerHTML = PK.list.slice(0, 40).map((x, i) => `<button type="button" class="${x === s ? 'on' : ''}${x.match ? ' match' : ''}" onclick="FBv23.parkingPick(${i})" data-no-i18n>${esc(x.name)}</button>`).join('');
  if(!window.L) return;
  if(!pkMap){ pkMap = L.map('pkMap', { attributionControl: true, zoomControl: true, preferCanvas: true }); darkTileLayer().addTo(pkMap); styleMapShell(pkMap); pkLayer = L.layerGroup().addTo(pkMap); }
  pkMap.invalidateSize(); pkLayer.clearLayers();
  PK.list.forEach(x => { if(x !== s) L.circleMarker([x.lat, x.lon], { radius: 4, weight: 1, color: x.match ? '#39e88f' : '#54d6e8', fillOpacity: .5 }).bindTooltip(esc(x.name)).on('click', () => showStand(x)).addTo(pkLayer); });
  L.circleMarker([s.lat, s.lon], { radius: 10, weight: 3, color: '#ffb020', fillOpacity: .6 }).bindTooltip(esc(s.name), { permanent: true, direction: 'top', offset: [0, -10] }).addTo(pkLayer);
  pkMap.setView([s.lat, s.lon], 16);
}

FBv23.init = async () => {
  if(FBv23._started) return; FBv23._started = true;
  bindEditor();
  const prev = FBv15.onViewChange; FBv15.onViewChange = name => { prev(name); if(name === 'tools') FBv23.onTools(); };
  $('pkForm').addEventListener('submit', e => { e.preventDefault(); FBv23.parkingFind(); });
  await initDiscord();
};
})();
