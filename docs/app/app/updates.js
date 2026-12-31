/* ---------------- Mise à jour disponible ----------------
   Vérifiée au démarrage (après quelques secondes) puis toutes les 6 h tant que l'appli
   est ouverte. La pop-up renvoie vers la landing page, qui propose toujours le dernier
   installeur. « Ignorer cette version » la fait taire jusqu'à la version suivante. */
let _updateInfo = null;
let _updateCheckDeferred = false;
async function checkForAppUpdate(manual){
  if(!window.api || !window.api.checkUpdate) return;
  const statusEl = manual ? el('aboutUpdateStatus') : null;
  if(statusEl){ statusEl.className = 'status-msg'; statusEl.textContent = 'Vérification…'; }
  const info = await window.api.checkUpdate();
  if(statusEl){
    if(!info || !info.ok){ statusEl.textContent = 'Vérification impossible (hors ligne ?).'; statusEl.classList.add('err'); return; }
    statusEl.textContent = info.store ? `Version Microsoft Store (v${info.current}) : les mises à jour arrivent par le Store.` : info.available ? `Nouvelle version disponible : v${info.latest}` : `Tu es à jour (v${info.current}) ✓`;
    statusEl.classList.add(info.available ? 'err' : 'ok');
  }
  if(!info || !info.ok || !info.available) return;
  _updateInfo = info;
  if(!manual && db.updateDismissed === info.latest) return;
  // Pas par-dessus l'accueil ni par-dessus le « Quoi de neuf » : on réessaie à sa fermeture.
  if(!el('onboardingModalOverlay').classList.contains('hidden')) return;
  if(!el('changelogModalOverlay').classList.contains('hidden')){ _updateCheckDeferred = true; return; }
  el('updateLatest').textContent = 'v' + info.latest;
  el('updateSub').textContent = `Tu utilises actuellement la v${info.current}. La nouvelle version se télécharge depuis la page officielle de FlightBrief — tes données (logbook, carrières, hangar) sont conservées.`;
  const notes = (info.notes || '').trim();
  el('updateNotes').textContent = notes;
  el('updateNotes').classList.toggle('hidden', !notes);
  el('updateModalOverlay').classList.remove('hidden');
}
function openUpdatePage(){
  window.api.openExternal((_updateInfo && _updateInfo.url) || 'https://llcenlive.github.io/FlightBrief/');
  closeUpdateModal(false);
}
function closeUpdateModal(dismissVersion){
  el('updateModalOverlay').classList.add('hidden');
  if(dismissVersion && _updateInfo){ db.updateDismissed = _updateInfo.latest; saveDbNow(); }
}
/* ---------------- « Quoi de neuf » après une mise à jour ----------------
   On mémorise la dernière version lancée (db.lastSeenVersion). Au premier lancement
   d'une version plus récente, on affiche les entrées du changelog intégré
   (renderer/changelog.js) comprises entre les deux versions ; à défaut d'entrée
   intégrée, on tente les notes de la release GitHub correspondante. */
function cmpVersions(a, b){
  const pa = String(a || '0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for(let i = 0; i < 3; i++){ if((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); }
  return 0;
}
let _appVersion = '';
function changelogEntriesBetween(fromExcl, toIncl){
  return (window.FB_CHANGELOG || [])
    .filter(e => (!fromExcl || cmpVersions(e.version, fromExcl) > 0) && cmpVersions(e.version, toIncl) <= 0)
    .sort((a, b) => cmpVersions(b.version, a.version));
}
function renderChangelogEntries(entries){
  const tagLabel = { new:'Nouveau', improved:'Amélioré', fix:'Correctif' };
  const fmtDate = d => d ? new Date(d).toLocaleDateString(FBI18N.locale(), { day:'numeric', month:'long', year:'numeric' }) : '';
  return entries.map(e => `<div class="cl-version">
    <div class="cl-head"><span class="v">v${escapeHtml(e.version)}</span><span class="t">${escapeHtml(e.title || '')}</span><span class="d">${escapeHtml(fmtDate(e.date))}</span></div>
    ${e.notes != null
      ? `<div class="cl-notes">${escapeHtml(e.notes || 'Pas de détails pour cette version.')}</div>`
      : `<ul class="cl-list">${(e.items || []).map(([t, txt]) => `<li><span class="cl-tag ${escapeHtml(t)}">${tagLabel[t] || escapeHtml(t)}</span><span>${escapeHtml(txt)}</span></li>`).join('')}</ul>`}
  </div>`).join('');
}
async function showChangelog(entries, justUpdated){
  if(!entries.length) return false;
  el('changelogBadge').textContent = justUpdated ? 'Mise à jour installée' : 'Quoi de neuf';
  el('changelogTitle').innerHTML = justUpdated
    ? `Bienvenue dans FlightBrief <span>v${escapeHtml(_appVersion)}</span> 🎉`
    : 'Nouveautés de FlightBrief';
  el('changelogBody').innerHTML = renderChangelogEntries(entries);
  el('changelogModalOverlay').classList.remove('hidden');
  return true;
}
// Depuis Réglages → À propos : tout l'historique intégré (ou, à défaut, les notes GitHub de la version courante).
async function openChangelog(){
  let entries = changelogEntriesBetween(null, _appVersion || '999.0.0');
  if(!entries.length && window.api.releaseNotes){
    const rel = await window.api.releaseNotes(_appVersion);
    if(rel) entries = [{ version: rel.version, title: rel.name, date: rel.publishedAt, notes: rel.notes }];
  }
  if(!entries.length) entries = [{ version: _appVersion || '?', title: '', notes: 'Pas encore de notes pour cette version.' }];
  showChangelog(entries, false);
}
function closeChangelog(){
  el('changelogModalOverlay').classList.add('hidden');
  if(_updateCheckDeferred){ _updateCheckDeferred = false; checkForAppUpdate(); }
}
async function maybeShowChangelogAfterUpdate(){
  if(!window.api || !window.api.getVersion) return;
  _appVersion = await window.api.getVersion();
  if(el('aboutVersion')) el('aboutVersion').textContent = 'v' + _appVersion;
  const prev = db.lastSeenVersion;
  // Première installation (aucune donnée) : rien à annoncer. Utilisateur existant qui
  // arrive d'une version antérieure à ce système (pas de lastSeenVersion) : on affiche
  // les nouveautés de la version installée.
  const existingUser = !!(db.userProfile && db.userProfile.onboarded) || db.logbook.length > 0;
  const shouldShow = prev ? cmpVersions(_appVersion, prev) > 0 : existingUser;
  if(prev !== _appVersion){ db.lastSeenVersion = _appVersion; saveDbNow(); }
  if(!shouldShow) return;
  if(!el('onboardingModalOverlay').classList.contains('hidden')) return;
  let entries = changelogEntriesBetween(prev, _appVersion);
  if(!entries.length && window.api.releaseNotes){
    const rel = await window.api.releaseNotes(_appVersion);
    if(rel && rel.notes) entries = [{ version: rel.version, title: rel.name, date: rel.publishedAt, notes: rel.notes }];
  }
  showChangelog(entries, true);
}

function initUpdateChecks(){
  setTimeout(checkForAppUpdate, 4000);
  setInterval(checkForAppUpdate, 6 * 3600 * 1000);
}

