(function(){
'use strict';
const FBv15 = window.FBv15;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));

/* =========================================================
   7. MISE À JOUR EN UN CLIC
   ========================================================= */
let updBusy = false;
FBv15.startOneClickUpdate = async function(){
  if(!window.updater){ openUpdatePage(); return; }
  const btn = $('updateNowBtn');
  if(btn.dataset.ready === '1'){ btn.disabled = true; btn.textContent = 'Redémarrage…'; await window.updater.install(); return; }
  if(updBusy) return;
  updBusy = true;
  btn.disabled = true; btn.textContent = 'Préparation…';
  $('updateProgress').classList.remove('hidden');
  $('updateProgressFill').style.width = '0%';
  $('updateProgressText').textContent = 'Recherche du fichier de mise à jour…';
  const r = await window.updater.download();
  if(!r.ok){
    updBusy = false;
    btn.disabled = false; btn.textContent = 'Mettre à jour maintenant';
    $('updateProgressText').innerHTML = `Mise à jour automatique impossible (${esc(r.error)}). Utilise le bouton « Télécharger depuis la page officielle » ci-dessous.`;
    return;
  }
  btn.textContent = 'Téléchargement…';
  $('updateProgressText').textContent = `Téléchargement de la v${r.version}…`;
};
function initUpdater(){
  if(!window.updater) return;
  window.updater.onProgress(p => {
    $('updateProgress').classList.remove('hidden');
    $('updateProgressFill').style.width = p.percent + '%';
    const mb = x => (x / 1048576).toFixed(1);
    $('updateProgressText').textContent = `Téléchargement… ${p.percent} %${p.total ? ` (${mb(p.transferred)} / ${mb(p.total)} Mo)` : ''}`;
  });
  window.updater.onDownloaded(info => {
    updBusy = false;
    const btn = $('updateNowBtn');
    btn.disabled = false; btn.dataset.ready = '1';
    btn.textContent = 'Redémarrer et installer';
    $('updateProgressFill').style.width = '100%';
    $('updateProgressText').textContent = `v${info.version || ''} prête. FlightBrief va se fermer, s'installer puis se relancer tout seul (tes données sont conservées).`;
  });
  window.updater.onError(e => {
    updBusy = false;
    const btn = $('updateNowBtn');
    btn.disabled = false; btn.textContent = 'Mettre à jour maintenant'; btn.dataset.ready = '';
    $('updateProgressText').textContent = `Échec du téléchargement (${e.error}). Réessaie, ou passe par la page officielle.`;
  });
}

Object.assign(FBv15, { initUpdater });
})();
