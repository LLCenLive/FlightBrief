/* =========================================================
   TITLEBAR CUSTOM
   ========================================================= */
async function initTitlebar(){
  if(!window.winCtl) return;
  const platform = await window.winCtl.platform();
  if(platform === 'darwin') document.body.classList.add('platform-darwin');

  el('tbMin').addEventListener('click', () => window.winCtl.minimize());
  el('tbClose').addEventListener('click', () => window.winCtl.close());
  el('tbMax').addEventListener('click', async () => {
    const maximized = await window.winCtl.maximizeToggle();
    setMaxIcon(maximized);
  });
  window.winCtl.onMaximizedChange(v => setMaxIcon(v));
  const initiallyMax = await window.winCtl.isMaximized();
  setMaxIcon(initiallyMax);
}
function setMaxIcon(isMax){
  el('tbMaxIconRestore').classList.toggle('hidden', !isMax);
  el('tbMaxIconExpand').classList.toggle('hidden', isMax);
}

/* =========================================================
   TABS
   ========================================================= */
document.getElementById('tabs').addEventListener('click', (e)=>{
  const btn = e.target.closest('button[data-view]');
  if(!btn) return;
  switchView(btn.dataset.view);
});
function switchView(name){
  document.querySelectorAll('.tabs button').forEach(b => { b.classList.toggle('active', b.dataset.view === name); if(b.dataset.view === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  if(name === 'career') renderCareers();
  if(name === 'hangar') renderHangar();
  if(name === 'logbook') { populateCareerSelect(); populateHangarSelect(); renderLogbook(); }
  if(name === 'profil') {
    fillUserProfileForm('pf', db.userProfile);
    renderProfileStats();
    initFlightsGlobe();
    populateFlightsGlobeNetworkFilter();
    setTimeout(resizeFlightsGlobe, 60);
    renderFlightsGlobeArcs();
    resumeFlightsGlobe();
  } else {
    // Le globe 3D ne sert que sur cet onglet : on coupe sa boucle de rendu dès qu'on le
    // quitte plutôt que de la laisser tourner en arrière-plan pour rien (voir animateFlightsGlobe).
    pauseFlightsGlobe();
  }
  // La carte de suivi vit désormais dans la page Briefing (plus de page Tracking dédiée) :
  // on force juste un recalcul de sa taille à chaque fois qu'on revient sur cet onglet,
  // Leaflet ayant besoin de ça quand son conteneur était caché (display:none).
  if(name === 'briefing'){ setTimeout(() => trackMap && trackMap.invalidateSize(), 60); renderLiveReport(); }
  if(name === 'livetool') renderLiveOverlayPreview(true);
  if(window.FBv15) FBv15.onViewChange(name);
}

