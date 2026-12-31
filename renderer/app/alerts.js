/* Overlay Alertes : réglages, design, carillon, essais. */
(function(){
'use strict';
const FBv15 = window.FBv15;
const { cfgIn, fx, volGain, sfxCtx } = FBv15;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));

const ALERT_THEMES = {
  flightbrief: { label: 'FlightBrief', bg: '#181e25', bg2: '#0c1014', text: '#e7edf2', sub: '#8a96a2', opacity: 94, blur: false, accent: '#54d6e8' },
  glass:       { label: 'Verre', bg: '#1b2430', bg2: '#0f141b', text: '#ffffff', sub: '#b7c3cf', opacity: 62, blur: true, accent: '#7cc4ff' },
  neon:        { label: 'Néon', bg: '#07080d', bg2: '#07080d', text: '#f2f5ff', sub: '#8d93b8', opacity: 88, blur: false, accent: '#bf5af2' },
  minimal:     { label: 'Minimal', bg: '#0b0e12', bg2: '#0b0e12', text: '#f0f3f6', sub: '#8a96a2', opacity: 80, blur: false, accent: '#39e88f' },
  light:       { label: 'Clair', bg: '#ffffff', bg2: '#eef2f6', text: '#0f1720', sub: '#5b6875', opacity: 96, blur: false, accent: '#2563eb' }
};
// Cartes d'événement : couleur propre à chaque type ('' = couleur par défaut) et titre modifiable.
const ALERT_CARD_TYPES = [
  { k: 'landing', icon: '🛬', label: 'Atterrissage', def: '#54d6e8', title: 'Atterrissage', grade: true },
  { k: 'bet', icon: '🎯', label: 'Paris d\'atterrissage', def: '#ffd166' },
  { k: 'achievement', icon: '🏆', label: 'Succès', def: '#ffd166', title: 'Succès débloqué' },
  { k: 'chat', icon: '💬', label: 'Réponse du bot', def: '#9146ff' },
  { k: 'cabin', icon: '🎫', label: 'À bord', def: '#39e88f' }
];
function defaultAlertCards(){ return { landing: { color: '', byGrade: true, label: '' }, bet: { color: '', label: '' }, achievement: { color: '', label: '' }, chat: { color: '', label: '' }, cabin: { color: '', label: '' } }; }
function defaultAlertStyle(theme){
  const t = ALERT_THEMES[theme] || ALERT_THEMES.flightbrief;
  return { theme: theme || 'flightbrief', bg: t.bg, bg2: t.bg2, gradient: t.bg2 !== t.bg, text: t.text, sub: t.sub, opacity: t.opacity, accent: t.accent, accentMode: 'type',
    font: "'Space Grotesk',sans-serif", width: 420, textScale: 100, radius: 18, animation: 'drop', border: true, borderColor: theme === 'light' ? '#0f1720' : '#e7edf2', borderWidth: 1,
    stripe: true, shadow: true, blur: t.blur, timer: true, sound: false, volume: 60, matchLive: false, cards: defaultAlertCards() };
}
function alertsCfg(){
  const c = cfgIn(db, 'alertsOverlay', { durationSec: 9, position: 'top-right', scale: 100, types: { landing: true, bet: true, achievement: true, chat: true, cabin: true } });
  const raw = c.style && typeof c.style === 'object' ? c.style : null;
  cfgIn(c, 'style', defaultAlertStyle(raw && raw.theme));
  return c;
}
function hexToRgbaStr(hex, pct){
  const h = String(hex || '#e7edf2').replace('#', ''), n = h.length === 3 ? h.split('').map(c => c + c).join('') : h.padEnd(6, '0');
  return `rgba(${parseInt(n.slice(0, 2), 16) || 0},${parseInt(n.slice(2, 4), 16) || 0},${parseInt(n.slice(4, 6), 16) || 0},${(pct / 100).toFixed(2)})`;
}
// Style réellement envoyé à OBS : en mode « Assortir », les réglages visuels viennent de
// l'overlay live (Outil Live) et suivent ses changements.
function effectiveAlertStyle(){
  const st = alertsCfg().style;
  if(!st.matchLive) return { ...st };
  const lo = (db.liveOverlay && db.liveOverlay.style) || {};
  return { ...st, theme: 'custom', bg: lo.bg || '#0a0d11', bg2: lo.bg || '#0a0d11', gradient: false, text: lo.text || '#e7edf2', sub: hexToRgbaStr(lo.text || '#e7edf2', 62),
    opacity: lo.bgOpacity != null ? lo.bgOpacity : 78, accent: lo.accent || '#39e88f', font: lo.font || st.font, radius: lo.radius != null ? lo.radius : 12,
    border: lo.border !== false, borderColor: lo.borderColor || '#ffffff', borderAlpha: 22, borderWidth: 1, shadow: lo.shadow !== false, blur: lo.blur !== false };
}
function alertsPayload(){ const c = alertsCfg(); return { ...c, style: effectiveAlertStyle() }; }
FBv15.alertsCfg = () => alertsCfg(); // v1.7 : volumes des alertes pilotés depuis le Stream Deck
let alertsUrl = '';
function bindAlertsOverlay(){
  const c = alertsCfg();
  $('alPosition').value = c.position;
  $('alDuration').value = c.durationSec; $('alDurationVal').textContent = c.durationSec + ' s'; updateRangeFill($('alDuration'));
  $('alScale').value = c.scale; $('alScaleVal').textContent = c.scale + '%'; updateRangeFill($('alScale'));
  $('alTypeLanding').checked = c.types.landing; $('alTypeBet').checked = c.types.bet; $('alTypeAchievement').checked = c.types.achievement; $('alTypeChat').checked = c.types.chat; $('alTypeCabin').checked = c.types.cabin;
  const push = () => { queueSaveDb(); window.alerts && window.alerts.setConfig(alertsPayload()); };
  $('alPosition').addEventListener('change', e => { alertsCfg().position = e.target.value; push(); });
  $('alDuration').addEventListener('input', e => { alertsCfg().durationSec = +e.target.value; $('alDurationVal').textContent = e.target.value + ' s'; updateRangeFill(e.target); push(); });
  $('alScale').addEventListener('input', e => { alertsCfg().scale = +e.target.value; $('alScaleVal').textContent = e.target.value + '%'; updateRangeFill(e.target); push(); });
  [['alTypeLanding','landing'],['alTypeBet','bet'],['alTypeAchievement','achievement'],['alTypeChat','chat'],['alTypeCabin','cabin']].forEach(([id, k]) => $(id).addEventListener('change', e => { alertsCfg().types[k] = e.target.checked; push(); }));
  bindAlertsDesign(push);
  push();
}
/* ---- Design des alertes (v1.6, enrichi en v1.6.1) ---- */
function loadAlertsDesignForm(){
  const st = alertsCfg().style, eff = effectiveAlertStyle();
  $('alThemes').innerHTML = Object.entries(ALERT_THEMES).map(([k, t]) => `<button class="al-theme ${st.theme === k ? 'on' : ''}" data-theme="${k}" style="--tb:${t.bg};--tt:${t.text};--ta:${t.accent}"><i></i>${t.label}</button>`).join('');
  $('alThemes').querySelectorAll('button').forEach(b => b.onclick = () => {
    const cur = alertsCfg().style;
    const keep = { sound: cur.sound, volume: cur.volume, width: cur.width, textScale: cur.textScale, font: cur.font, animation: cur.animation, cards: cur.cards, accentMode: cur.accentMode, stripe: cur.stripe, timer: cur.timer };
    alertsCfg().style = Object.assign(defaultAlertStyle(b.dataset.theme), keep); loadAlertsDesignForm(); _pushAlerts();
  });
  // En mode « Assortir », le formulaire montre les valeurs reprises de l'overlay live.
  const hex = v => /^#[0-9a-f]{6}$/i.test(v || '') ? v : '#e7edf2';
  $('alsMatch').checked = !!st.matchLive;
  $('alsLockable').classList.toggle('locked', !!st.matchLive);
  $('alsBg').value = hex(eff.bg); $('alsBg2').value = hex(eff.bg2 || eff.bg); $('alsText').value = hex(eff.text); $('alsSub').value = st.matchLive ? hex(eff.text) : hex(eff.sub);
  $('alsAccent').value = hex(eff.accent); $('alsBorderColor').value = hex(eff.borderColor);
  $('alsGradient').checked = !!eff.gradient; $('alsBg2').disabled = !eff.gradient;
  $('alsAccentByType').checked = st.accentMode !== 'custom';
  const rng = (id, v, suf) => { $(id).value = v; $(id + 'Val').textContent = v + suf; updateRangeFill($(id)); };
  rng('alsOpacity', eff.opacity, '%'); rng('alsWidth', st.width, ' px'); rng('alsRadius', eff.radius, ' px'); rng('alsVolume', st.volume, '%');
  rng('alsTextScale', st.textScale || 100, '%'); rng('alsBorderWidth', eff.borderWidth || 1, ' px');
  $('alsFont').value = eff.font; if(!$('alsFont').value) $('alsFont').selectedIndex = 0;
  $('alsAnim').value = st.animation;
  ['Border','Stripe','Shadow','Blur','Timer','Sound'].forEach(k => { $('als' + k).checked = !!eff[k.toLowerCase()]; });
  renderAlertCards();
}
function renderAlertCards(){
  const st = alertsCfg().style, byType = st.accentMode !== 'custom';
  $('alsCards').classList.toggle('single', !byType);
  $('alsCards').innerHTML = ALERT_CARD_TYPES.map(t => {
    const c = st.cards[t.k] || {};
    const gradeLock = t.grade && c.byGrade !== false;
    return `<div class="al-card-row" data-k="${t.k}">
      <span class="al-card-name">${t.icon} ${t.label}</span>
      <input type="color" class="al-card-color" value="${esc(c.color || t.def)}" ${!byType || gradeLock ? 'disabled' : ''} title="Couleur de cette carte">
      ${t.grade ? `<label class="al-card-opt"><input type="checkbox" class="al-card-grade" ${gradeLock ? 'checked' : ''} ${!byType ? 'disabled' : ''}> selon la note</label>` : '<span></span>'}
      ${t.title ? `<input type="text" class="al-card-label" maxlength="32" placeholder="${esc(t.title)}" value="${esc(c.label || '')}" title="Titre affiché sur la carte">` : '<span class="hint" style="margin:0;">—</span>'}
    </div>`;
  }).join('') + `<div class="hint" style="margin:6px 0 0;">${byType ? 'Chaque type de carte garde sa couleur. Laisse un titre vide pour garder celui par défaut.' : 'Toutes les cartes utilisent la couleur d\'accent ci-dessus.'}</div>`;
  $('alsCards').querySelectorAll('.al-card-row').forEach(row => {
    const c = st.cards[row.dataset.k];
    const color = row.querySelector('.al-card-color'), grade = row.querySelector('.al-card-grade'), label = row.querySelector('.al-card-label');
    color.addEventListener('input', () => { c.color = color.value; _pushAlerts(); });
    if(grade) grade.addEventListener('change', () => { c.byGrade = grade.checked; if(!grade.checked && !c.color) c.color = '#54d6e8'; renderAlertCards(); _pushAlerts(); });
    if(label) label.addEventListener('input', () => { c.label = label.value.trim(); _pushAlerts(); });
  });
}
// Carillon des alertes, joué dans l'appli pour régler le volume (même courbe que dans OBS).
function alertsChime(type){
  const st = alertsCfg().style;
  const vol = volGain(st.volume != null ? st.volume : 60, 0.3);
  if(vol <= 0) return;
  const ac = sfxCtx(); if(!ac) return;
  try{
    const notes = type === 'achievement' ? [660, 880, 1320] : type === 'landing' ? [523, 784] : [784];
    notes.forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + 0.01 + i * 0.13;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.65);
    });
  }catch(e){ /* pas d'audio */ }
}
FBv15.alertsChimeTest = () => alertsChime('achievement');
let _pushAlerts = () => {};
function bindAlertsDesign(push){
  if(!$('alDesign')) return;
  _pushAlerts = push;
  loadAlertsDesignForm();
  const st = () => alertsCfg().style;
  const unlockedOnly = fn => e => { if(st().matchLive) return; fn(e); };
  $('alsMatch').addEventListener('change', e => {
    st().matchLive = e.target.checked;
    if(e.target.checked) st().accentMode = 'custom';   // une seule couleur : celle de l'overlay live
    loadAlertsDesignForm(); push();
  });
  [['alsBg','bg'],['alsBg2','bg2'],['alsText','text'],['alsSub','sub'],['alsBorderColor','borderColor']].forEach(([id, k]) => $(id).addEventListener('input', unlockedOnly(e => { st()[k] = e.target.value; if(k === 'bg' && !st().gradient) st().bg2 = e.target.value; push(); })));
  $('alsAccent').addEventListener('input', unlockedOnly(e => { st().accent = e.target.value; st().accentMode = 'custom'; $('alsAccentByType').checked = false; renderAlertCards(); push(); }));
  $('alsGradient').addEventListener('change', unlockedOnly(e => { st().gradient = e.target.checked; if(!e.target.checked) st().bg2 = st().bg; else if(st().bg2 === st().bg) st().bg2 = '#06080b'; loadAlertsDesignForm(); push(); }));
  $('alsAccentByType').addEventListener('change', e => { st().accentMode = e.target.checked ? 'type' : 'custom'; renderAlertCards(); push(); });
  const ranges = [['alsOpacity','opacity','%', true],['alsRadius','radius',' px', true],['alsBorderWidth','borderWidth',' px', true],['alsWidth','width',' px'],['alsTextScale','textScale','%'],['alsVolume','volume','%']];
  ranges.forEach(([id, k, suf, lockable]) => $(id).addEventListener('input', e => {
    if(lockable && st().matchLive){ loadAlertsDesignForm(); return; }
    st()[k] = +e.target.value; $(id + 'Val').textContent = e.target.value + suf; updateRangeFill(e.target); push();
  }));
  $('alsVolume').addEventListener('change', () => alertsChime('achievement'));
  $('alsFont').addEventListener('change', unlockedOnly(e => { st().font = e.target.value; push(); }));
  $('alsAnim').addEventListener('change', e => { st().animation = e.target.value; push(); });
  ['Border','Shadow','Blur'].forEach(k => $('als' + k).addEventListener('change', e => { if(st().matchLive){ loadAlertsDesignForm(); return; } st()[k.toLowerCase()] = e.target.checked; push(); }));
  ['Stripe','Timer','Sound'].forEach(k => $('als' + k).addEventListener('change', e => { st()[k.toLowerCase()] = e.target.checked; push(); if(k === 'Sound' && e.target.checked) alertsChime('achievement'); }));
  $('alDesign').addEventListener('toggle', () => {
    const f = $('alPreviewFrame');
    if($('alDesign').open && alertsUrl && !f.src) f.src = alertsUrl + '?preview=1';
  });
}
// Appelé par live-overlay.js quand le style de l'overlay live change.
FBv15.onLiveStyleChanged = () => {
  if(!alertsCfg().style.matchLive) return;
  if(window.alerts) window.alerts.setConfig(alertsPayload());
  if($('alDesign')) loadAlertsDesignForm();
};
FBv15.alertsDesignReset = () => {
  if(!confirm('Revenir au design FlightBrief par défaut pour les alertes ?')) return;
  alertsCfg().style = defaultAlertStyle('flightbrief');
  loadAlertsDesignForm(); _pushAlerts();
};
FBv15.copyAlertsLink = async () => {
  await window.api.copyToClipboard(alertsUrl);
  const m = $('alertsLinkStatus'); m.className = 'status-msg ok'; m.textContent = 'Lien copié ✓ — OBS → Source → Navigateur → URL, 1920 × 1080.';
};
FBv15.openAlertsPreview = () => window.api.openExternal(alertsUrl);
FBv15.testAlert = (kind) => {
  if(kind === 'landing'){
    const a = { fpm: -142, gForce: 1.18, bounces: 0, score: 94, letter: 'A', color: '#39e88f', gradeLabel: 'Doux', gradeColor: '#54d6e8', windDir: 250, windKt: 12, crosswindKt: 6, headwindKt: 10, icao: 'LFBO', airport: 'Toulouse-Blagnac',
      zone: { runway: '32L/14R', lengthFt: 11483, distanceFromThresholdFt: 1240, percentAlongRunway: 11, lateralOffsetFt: 6, side: 'droite' }, callsign: 'AFR23F' };
    window.alerts.push({ type: 'landing', title: 'Atterrissage (test)', data: a });
    FBv15.showLandingToast(a);
  } else if(kind === 'achievement'){
    const a = FBv15.ACHIEVEMENTS.find(x => x.id === 'butter');
    window.alerts.push({ type: 'achievement', title: a.title, text: a.desc, icon: a.icon });
    fx(`<div class="ach-toast"><div class="ach-burst">${a.icon}</div><div><div class="lc-eyebrow">Succès débloqué (test)</div><div class="ach-title">${esc(a.title)}</div><div class="hint" style="margin:0;">${esc(a.desc)}</div></div></div>`, 'fx-ach', 6000);
  } else if(window.twitch) window.twitch.test(kind);
};
async function initAlerts(){
  try{ bindAlertsOverlay(); }catch(e){ console.warn('[v1.5] overlay alertes', e); }
  try{
    const port = window.alerts ? await window.alerts.getPort() : 4814;
    alertsUrl = `http://localhost:${port}/alerts`;
    if($('alertsLink')) $('alertsLink').value = alertsUrl;
  }catch(e){ /* ignoré */ }
}

Object.assign(FBv15, { initAlerts });
})();
