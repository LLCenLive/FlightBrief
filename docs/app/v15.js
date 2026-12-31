/* Démarrage et changement d'onglet des fichiers qui partagent FBv15 (chargés avant, voir index.html). */
(function(){
'use strict';
const FBv15 = window.FBv15;
const { installPlaneIcon, renderPlanePicker, initEta, initUpdater, initAlerts, initTwitch, openTwitch, renderAtc, renderAtcAll, renderAtcMapChips, startAtcPolling, stopAtcPolling, evaluateAchievements, renderBackups, checkRecovery, initMapUx, initLiveOverlayLayout, bindShotsSettings, pushShotsCfg, onShotTaken, bindWatchSettings } = FBv15;
const $ = id => document.getElementById(id);

FBv15.onViewChange = function(name){
  if(name === 'briefing') startAtcPolling(); else stopAtcPolling();
  if(name === 'profil') evaluateAchievements(false);
  if(name === 'screens') FBv15.renderScreens();
  if(name === 'admin'){ renderBackups(); renderPlanePicker(); if(window.shots) window.shots.stats().then(st => { if($('shotStats')) $('shotStats').textContent = `${st.count} capture${st.count > 1 ? 's' : ''} · ${st.sizeMb} Mo`; }); }
  if(name === 'twitch') openTwitch();
};
FBv15.init = async function(){
  if(FBv15._started) return;
  FBv15._started = true;
  installPlaneIcon();
  initEta();
  initUpdater();
  await initAlerts();
  await initTwitch();
  const atcSearch = $('atcSearch');
  if(atcSearch){
    atcSearch.addEventListener('input', debounce(renderAtcAll, 150));
    $('atcAllDetails').addEventListener('toggle', renderAtcAll);
    ['depIcao','arrIcao'].forEach(id => el(id).addEventListener('change', renderAtc));
  }
  try{ initMapUx(); }catch(e){ console.warn('[v1.5] carte', e); }
  try{ initLiveOverlayLayout(); }catch(e){ console.warn('[v1.6] outil live', e); }
  try{ if(window.shots){ bindShotsSettings(); pushShotsCfg(); window.shots.onTaken(onShotTaken); } }catch(e){ console.warn('[v1.6] captures', e); }
  try{ if(window.watch) bindWatchSettings(); }catch(e){ console.warn('[v1.6] rappel tracker', e); }
  renderAtcMapChips();
  if(el('view-briefing').classList.contains('active')) startAtcPolling();
  checkRecovery();
  evaluateAchievements(false);
};
// Si start.js a déjà terminé son initialisation (ordre de chargement inattendu), on démarre ici.
if(window.__fbAppReady) FBv15.init();
})();
