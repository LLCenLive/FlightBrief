(function(){
'use strict';
const FBv15 = window.FBv15;
const { cfgIn, fx, volGain, sfxCtx, sfxBell } = FBv15;
const $ = id => document.getElementById(id);

/* =========================================================
   5 quinquies. RAPPEL « TRACKER NON LANCÉ » (v1.6)
   ========================================================= */
function watchCfgR(){
  return cfgIn(db, 'watchCfg', { enabled: true, autoStart: false, volume: 50 });
}
let watchMuteUntil = 0, watchBanner = null;
// v1.6.2 : carillon doux façon « appel cabine » (deux notes de cloche montantes, Do–Mi)
// à la place des bips carrés « master caution », jugés agressifs.
function watchSound(){
  const vol = volGain(watchCfgR().volume, 0.32);
  if(vol <= 0) return;
  const ac = sfxCtx(); if(!ac) return;
  try{
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4200; lp.connect(ac.destination);
    const t = ac.currentTime + 0.02;
    sfxBell(ac, lp, 659.25, t, vol, 1.6);         // Mi5
    sfxBell(ac, lp, 523.25, t + 0.42, vol, 2.0);  // Do5 (ding… dong)
  }catch(e){ /* pas d'audio */ }
}
FBv15.watchTestSound = () => watchSound();
function onWatchMoving(d){
  if(Date.now() < watchMuteUntil) return;
  watchSound();
  if(watchBanner && document.body.contains(watchBanner)) return;
  watchBanner = fx(`<div class="watch-alert"><div class="wa-ic">⚠</div><div><div class="lc-eyebrow">Tracker non lancé</div><div class="ach-title">${d.airborne ? 'Tu voles' : 'Ton avion roule'} sans suivi</div>
    <div class="hint" style="margin:2px 0 8px;">Ce vol ne sera ni enregistré dans le logbook ni affiché sur ton overlay.</div>
    <div class="btn-row" style="margin:0;"><button class="btn small primary" onclick="FBv15.watchStartTracker(this)">Lancer le tracker</button><button class="btn small" onclick="FBv15.watchMute(this)">Ignorer 30 min</button></div></div></div>`, 'fx-watch', 0);
}
FBv15.watchStartTracker = async (btn) => {
  const card = btn.closest('.fx-card'); if(card) card.remove();
  switchView('briefing');
  if(!(await window.tracker.isConnected())) toggleTrackerConnection();
};
FBv15.watchMute = (btn) => { watchMuteUntil = Date.now() + 30 * 60000; const card = btn.closest('.fx-card'); if(card) card.remove(); };
// v2.5 — choix du simulateur (MSFS / X-Plane 11-12), poussé au processus principal.
FBv15.simCfg = () => simCfgR(); // visite guidée (guide.js)
function simCfgR(){ return cfgIn(db, 'simCfg', { sim: 'auto', xplaneHost: '127.0.0.1', xplanePort: 49000 }); }
function bindSimSettings(){
  const c = simCfgR();
  const send = () => window.tracker && window.tracker.setSimConfig && window.tracker.setSimConfig({ ...c });
  send();
  if(!$('simPanel')) return;
  const src = $('simSource'), host = $('simXpHost'), port = $('simXpPort');
  const showXp = () => $('simXpOpts').classList.toggle('hidden', c.sim === 'msfs');
  src.value = c.sim; host.value = c.xplaneHost; port.value = c.xplanePort; showXp();
  const push = () => { queueSaveDb(); send(); };
  src.addEventListener('change', () => { c.sim = src.value; showXp(); push(); });
  host.addEventListener('change', () => { c.xplaneHost = host.value.trim() || '127.0.0.1'; host.value = c.xplaneHost; push(); });
  port.addEventListener('change', () => { const p = parseInt(port.value, 10); c.xplanePort = p > 0 && p < 65536 ? p : 49000; port.value = c.xplanePort; push(); });
}
function bindWatchSettings(){
  try{ bindSimSettings(); }catch(e){ console.warn('[v2.5] simulateur', e); }
  const c = watchCfgR();
  if(window.watch) window.watch.setConfig({ enabled: c.enabled, autoStart: c.autoStart });
  if(!$('watchPanel')) return;
  $('watchEnabled').checked = c.enabled; $('watchAutoStart').checked = c.autoStart;
  $('watchVolume').value = c.volume; $('watchVolumeVal').textContent = c.volume + '%'; updateRangeFill($('watchVolume'));
  const push = () => { queueSaveDb(); window.watch && window.watch.setConfig({ enabled: c.enabled, autoStart: c.autoStart }); };
  $('watchEnabled').addEventListener('change', e => { c.enabled = e.target.checked; push(); });
  $('watchAutoStart').addEventListener('change', e => { c.autoStart = e.target.checked; push(); });
  $('watchVolume').addEventListener('input', e => { watchCfgR().volume = +e.target.value; $('watchVolumeVal').textContent = e.target.value + '%'; updateRangeFill(e.target); queueSaveDb(); });
  $('watchVolume').addEventListener('change', () => watchSound());
  window.watch.onMoving(onWatchMoving);
  window.watch.onAutoStarted(() => fx(`<div class="lc-eyebrow">Tracker lancé automatiquement</div><div class="hint" style="margin:4px 0 0;">Ton avion bougeait : le suivi du vol a démarré tout seul.</div>`, 'fx-shot', 6000));
  window.watch.onFocusTracker(() => switchView('briefing'));
  if(window.tracker) window.tracker.onStatus(d => { if(d.connected && watchBanner){ watchBanner.remove(); watchBanner = null; } });
}

Object.assign(FBv15, { bindWatchSettings });
})();
