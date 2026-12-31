/* =========================================================
   INIT
   ========================================================= */
(async function init(){
  // En ligne, les scripts suivants (v15.js … v23.js) peuvent arriver après la lecture des données.
  if(document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
  await loadDb();
  await initTitlebar();
  attachLiveInputs();
  setFlightRules('VFR');
  render();
  setLbRules('VFR');
  el('lbDate').value = new Date().toISOString().slice(0,10);
  populateCareerSelect();
  populateHangarSelect();
  bindHangarLogbookControls();
  bindHangarFormControls();
  // Échap ferme la modale du hangar / de l'aéroport la plus haute.
  document.addEventListener('keydown', e => {
    if(e.key !== 'Escape') return;
    if(!el('routeModalOverlay').classList.contains('hidden')) closeRouteModal(); // ouverte par-dessus les autres
    else if(!el('hangarFormOverlay').classList.contains('hidden')) closeHangarForm();
    else if(!el('careerEditOverlay').classList.contains('hidden')) closeCareerEditor();
    else if(!el('evModalOverlay').classList.contains('hidden')) FBv21.eventClose();
    else if(!el('tourEditOverlay').classList.contains('hidden')) closeTourEditor();
    else if(el('careerAddPop') && !el('careerAddPop').classList.contains('hidden')) careerMenuClose();
    else if(!el('hangarDetailOverlay').classList.contains('hidden')) closeHangarDetail();
    else if(!el('airportModalOverlay').classList.contains('hidden')) closeAirportModal();
    else if(!el('landingThresholdsOverlay').classList.contains('hidden')) closeLandingThresholds();
    else if(!el('ofpModalOverlay').classList.contains('hidden')) closeOfp();
    else if(!el('changelogModalOverlay').classList.contains('hidden')) closeChangelog();
    else if(!el('updateModalOverlay').classList.contains('hidden')) closeUpdateModal(false);
  });
  renderLogbook();
  renderCareers();
  loadThemeIntoAdmin(db.theme);
  applyTheme(db.theme);
  bindAdminControls();
  renderThemePresets();
  initTrackerListeners();
  checkForRecoverableFlight();
  initTrackMap();
  updateBriefingSaveVisibility();
  bindFlightsGlobeControls();
  attachToolsListeners();
  el('sbUsername').value = db.simbriefUsername || '';
  el('sbUsername').addEventListener('change', async () => {
    db.simbriefUsername = el('sbUsername').value.trim();
    await saveDbNow();
  });
  await initObsLink();
  initObsServerErrorListener();
  loadLiveOverlayIntoForm(db.liveOverlay);
  bindLiveOverlayControls();
  renderLiveOverlayPreview();
  pushLiveOverlayConfig();
  await initLiveOverlayLink();
  initLiveOverlayServerErrorListener();
  if(window.api && window.api.getDataPath){
    el('dataPathDisplay').value = await window.api.getDataPath();
  }
  initMobilePanel();
  window.__fbAppReady = true;
  window.dispatchEvent(new Event('fb:ready')); // v1.9 — cabin-ui.js (onglet À bord) attend ce signal pour s'initialiser
  if(window.FBv15) await FBv15.init();
  if(window.FBv17) await FBv17.init().catch(e => console.warn('[v1.7]', e));
  if(window.FBv18) await FBv18.init().catch(e => console.warn('[v1.8]', e));
  if(window.FBv21) await FBv21.init().catch(e => console.warn('[v2.1]', e));
  await FBv23.init().catch(e => console.warn('[v2.3]', e));
  applyStreamFeatures();
  maybeShowOnboarding();
  await maybeShowChangelogAfterUpdate();
  initUpdateChecks();
})();
