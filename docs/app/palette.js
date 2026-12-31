/* =========================================================
   FlightBrief 2.7 — recherche de commande (Ctrl+K)
   ---------------------------------------------------------
   La liste est lue dans l'interface à chaque ouverture : onglets, titres de panneaux, réglages et
   boutons, dans la langue affichée. Rien à tenir à jour quand un panneau change.
   Seuls les boutons de RUN sont actionnés ; tous les autres sont seulement montrés, pour qu'une
   recherche ne puisse ni effacer, ni publier, ni parler dans le chat.
   Le classement (search) est pur, testé dans test/palette.test.js.
   ========================================================= */
(function(root){
'use strict';
const norm = s => String(s || '').toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const KIND = { tab: 3, run: 2, section: 1.5, control: 0 };
// Chaque mot tapé doit se trouver quelque part ; le nom compte plus que l'emplacement et les mots associés.
function search(items, query, max){
  const words = norm(query).split(' ').filter(Boolean);
  if(!words.length) return items.filter(i => i.kind === 'tab' || i.kind === 'run').slice(0, max);
  const q = words.join(' '), out = [];
  items.forEach((item, order) => {
    const label = norm(item.label), more = norm(`${item.path || ''} ${item.words || ''}`);
    let score = KIND[item.kind] || 0;
    for(const w of words){
      const start = (' ' + label).includes(' ' + w), in2 = (' ' + more).includes(' ' + w);
      if(start) score += 10; else if(w.length > 2 && label.includes(w)) score += 6; else if(in2) score += 3; else if(w.length > 2 && more.includes(w)) score += 1; else return;
    }
    if(label === q) score += 20; else if(label.startsWith(q)) score += 8;
    out.push({ item, score: score - Math.min(label.length, 80) / 40, order });
  });
  return out.sort((a, b) => b.score - a.score || a.order - b.order).slice(0, max).map(x => x.item);
}
if(typeof module === 'object' && module.exports){ module.exports = { search, norm }; return; }

const UI = { search };
root.FBPalette = UI;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));
const MAX = 12;
// Boutons actionnés depuis la recherche : sans effacement, sans publication. [sélecteur, nom si le bouton n'en a pas d'assez clair]
const RUN = [
  ['#sbImportBtn'], ['#ofpBtn'], ['#trkConnectBtn'], ['#shotBtn'], ['#watchBtn'], ['#opsArrBtn'],
  ['[onclick="FBv17.copilotBrief()"]'], ['#lbAddBtn'], ['[onclick="FBv21.netImportOpen()"]'], ['[onclick="FBv17.importOpen()"]'], ['#lbExportBtn'], ['#view-logbook [onclick="FBShareUi.open()"]'],
  ['[onclick="openCareerEditor()"]', 'Nouvelle carrière'], ['[onclick="openTourEditor()"]', 'Nouveau tour'], ['#view-hangar [onclick="openHangarForm()"]'], ['#view-hangar [onclick="openLandingThresholds()"]'],
  ['[onclick="FBv15.galleryImport()"]'], ['#screensFolder', 'Ouvrir le dossier des captures'], ['[onclick="FBv17.flySuggest()"]'], ['#view-admin [onclick="FBv15.openShotsSettings()"]'],
  ['[onclick="copyObsLink()"]', 'Copier le lien OBS du briefing'], ['[onclick="copyLiveOverlayLink()"]', "Copier le lien OBS de l'overlay live"], ['[onclick="FBv15.copyAlertsLink()"]', 'Copier le lien OBS des alertes'],
  ['[onclick="FBv17.wrappedOpen()"]'], ['#colScratch', 'Gratte-pays'], ['#colChal', 'Défis aéroports'],
  ['[onclick="FBv15.backupNow()"]'], ['[onclick="openChangelog()"]'], ['[onclick="checkForAppUpdate(true)"]'], ['[onclick="startTour()"]'], ['.bug-btn', 'Signaler un bug']
];
// Autres noms courants d'un onglet, dans les trois langues.
const WORDS = { briefing: 'vol plan simbrief flight vuelo', tools: 'calcul calculators cálculos', logbook: 'carnet de vol historique flights libro de vuelo', career: 'carrière tours', hangar: 'avions aircraft fleet aviones',
  screens: 'captures photos images screenshots capturas fotos', livetool: 'obs overlay stream', twitch: 'bot chat paris bets apuestas', cabin: 'passagers passengers pasajeros viewers', profil: 'statistiques stats estadísticas',
  admin: 'paramètres options préférences configuration settings preferences ajustes configuración' };

const name = e => { const c = e.cloneNode(true); c.querySelectorAll('.info-tip,kbd,.lo-grip,[class*=count],input,select,textarea,output,svg').forEach(x => x.remove()); c.querySelectorAll('*').forEach(x => x.append(' ')); return c.textContent.replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+/u, '').replace(/[\s:]+$/, '').trim(); };
const T = s => FBI18N.tr(s);
function tabs(){ return [...document.querySelectorAll('.tabs [data-view]')].filter(b => b.getClientRects().length); }
// Caché pour une autre raison que l'onglet ou la page de réglages fermés.
function hidden(e, view, seen){
  if(e === view) return false;
  if(!seen.has(e)) seen.set(e, (!e.classList.contains('admin-sec') || e.classList.contains(root.FB_ONLINE ? 'desktop-only' : 'online-only')) && getComputedStyle(e).display === 'none' || hidden(e.parentElement, view, seen));
  return seen.get(e);
}
function collect(){
  const out = [], seen = new Map(), used = new Set(), done = new Set(), runs = new Map();
  RUN.forEach(([sel, label]) => { const b = document.querySelector(sel); if(b) runs.set(b, label); });
  const add = i => { const k = `${i.kind === 'tab'}|${norm(i.label)}|${norm(i.path)}`; if(i.label.length > 1 && !done.has(k)){ done.add(k); out.push(i); } };
  const list = tabs();
  // L'onglet Profil porte le pseudo du pilote : son nom est donné ici.
  list.forEach(b => add({ kind: 'tab', label: b.dataset.view === 'profil' ? T('Profil') : b.title.split(' — ')[0] || name(b), words: WORDS[b.dataset.view], el: b, view: b.dataset.view, key: (/Ctrl\+\d/.exec(b.title) || [''])[0] }));
  const items = [];
  list.forEach(b => {
    const view = $('view-' + b.dataset.view), title = out.find(i => i.view === b.dataset.view).label;
    let head = null, box = null; // dernier titre rencontré, et le panneau qu'il coiffe
    view.querySelectorAll('h2,h3,label,summary,button').forEach(e => {
      if(e.closest('td,.rec,.ev-row') || hidden(e, view, seen)) return; // lignes du carnet, records, events : ce ne sont pas des commandes
      const isHead = /^H[23]$/.test(e.tagName);
      if(isHead){ head = e; box = /(^|[ -])(head|top)\b/.test(e.parentElement.className) ? e.parentElement.parentElement : e.parentElement; }
      const row = e.classList.contains('switch') ? e.closest('.switch-row') : null; // interrupteur : son texte est à côté
      const run = runs.has(e), label = run && runs.get(e) ? T(runs.get(e)) : name(row || e);
      if(!label || (!run && (label.length < 4 || label.length > 90))) return;
      const tip = (row || e).querySelector('.info-tip'), at = head && head !== e && box !== view && box.contains(e) && name(head) !== label ? name(head) : '';
      items.push({ kind: run ? 'run' : isHead ? 'section' : 'control', label, path: at ? `${title} › ${at}` : title, words: [tip && tip.dataset.tip, e.title].filter(Boolean).join(' '), el: row || e, view: b.dataset.view });
      used.add(e);
    });
  });
  runs.forEach((label, e) => { if(!used.has(e) && !e.closest('.view') && e.getClientRects().length) items.push({ kind: 'run', label: label ? T(label) : name(e), path: '', el: e }); });
  if(root.winCtl && winCtl.mini) items.push({ kind: 'run', label: T('Mini-fenêtre au-dessus du simulateur'), path: '', fn: () => FBStageUi.mini(true) }); // son bouton change de place selon l'étape du vol
  items.sort((a, b) => (b.kind === 'run') - (a.kind === 'run')).forEach(add);
  return out;
}
UI.collect = collect;

let all = [], shown = [], at = 0;
function draw(){
  shown = search(all, $('paletteInput').value, MAX); at = 0;
  $('paletteList').innerHTML = shown.map((i, n) => `<li role="option" id="pal${n}" data-n="${n}"><span data-no-i18n>${esc(i.label)}</span><small data-no-i18n>${esc(i.path)}</small>${i.key ? `<kbd data-no-i18n>${i.key}</kbd>` : `<em>${i.kind === 'run' ? 'Lancer' : i.kind === 'tab' ? 'Onglet' : 'Aller à'}</em>`}</li>`).join('');
  $('paletteNone').textContent = shown.length ? '' : 'Rien ne correspond. Certains panneaux du Briefing ne se montrent qu\'à leur étape du vol.';
  mark(0);
}
function mark(n){
  if(!shown.length){ $('paletteInput').removeAttribute('aria-activedescendant'); return; }
  at = (n + shown.length) % shown.length;
  [...$('paletteList').children].forEach((li, i) => li.setAttribute('aria-selected', String(i === at)));
  $('paletteInput').setAttribute('aria-activedescendant', 'pal' + at);
  $('pal' + at).scrollIntoView({ block: 'nearest' });
}
UI.open = () => {
  if(document.body.classList.contains('mini') || document.querySelector('.modal-overlay:not(.hidden),.wr-overlay:not(.hidden),.lightbox:not(.hidden),.photo-editor:not(.hidden)')) return;
  if(document.body.classList.contains('map-full-open')) FBv15.mapFullscreen(false);
  all = collect(); $('paletteInput').value = ''; $('paletteOverlay').classList.remove('hidden'); draw(); $('paletteInput').focus();
};
UI.close = () => $('paletteOverlay').classList.add('hidden');
function go(i){
  UI.close(); if(!i) return;
  if(i.view && !$('view-' + i.view).classList.contains('active')) switchView(i.view);
  if(i.kind === 'tab') return;
  const sec = i.el && i.el.closest('.admin-sec'); if(sec) adminShow(sec.dataset.admin);
  for(let d = i.el && i.el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  // Après le retour du focus fait à la fermeture de la fenêtre (stage-ui.js).
  setTimeout(() => {
    if(i.fn) return i.fn();
    const e = i.el; if(!e.isConnected) return;
    if(i.kind === 'run') return e.click();
    const f = e.control || (e.classList.contains('switch-row') && e.querySelector('.switch input')) || e; if(f === e && !/^(BUTTON|SUMMARY)$/.test(e.tagName)) e.tabIndex = -1;
    e.scrollIntoView({ block: 'center' }); f.focus({ preventScroll: true });
    e.classList.add('pal-found'); setTimeout(() => e.classList.remove('pal-found'), 2200);
  }, 60);
}
function init(){
  document.addEventListener('keydown', e => {
    if((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k'){ e.preventDefault(); if($('paletteOverlay').classList.contains('hidden')) UI.open(); else UI.close(); }
  });
  $('paletteOverlay').addEventListener('keydown', e => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if(step) mark(at + step); else if(e.key === 'Enter' && !e.isComposing) go(shown[at]); else if(e.key === 'Escape') UI.close(); else return;
    e.preventDefault(); e.stopPropagation();
  });
  $('paletteInput').addEventListener('input', draw);
  $('paletteList').addEventListener('click', e => { const li = e.target.closest('li'); if(li) go(shown[+li.dataset.n]); });
}
if(root.__fbAppReady) init(); else root.addEventListener('fb:ready', init, { once: true });
})(typeof window !== 'undefined' ? window : globalThis);
