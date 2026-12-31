/* Partagé par les fichiers suivants : réglages complétés en place, pop-ups, sons. */
(function(){
'use strict';
const FBv15 = window.FBv15 = {};
const $ = id => document.getElementById(id);

// Réglages stockés dans db : on complète les valeurs manquantes EN PLACE, sans jamais remplacer
// l'objet. (v1.6.2) Avant, chaque lecture recréait l'objet : les curseurs gardaient une référence
// vers l'ancien, si bien qu'après le premier réglage le volume ne changeait plus du tout.
function cfgIn(parent, key, defaults){
  let o = parent[key];
  if(!o || typeof o !== 'object' || Array.isArray(o)) o = parent[key] = {};
  for(const k in defaults){
    const d = defaults[k];
    if(!(k in o)) o[k] = (d && typeof d === 'object' && !Array.isArray(d)) ? { ...d } : d;
    else if(d && typeof d === 'object' && !Array.isArray(d)) cfgIn(o, k, d);
  }
  return o;
}
FBv15.fx = (...a) => fx(...a);
function fx(html, cls, ms){
  const stack = $('fxStack');
  if(!stack) return null;
  const n = document.createElement('div');
  n.className = 'fx-card ' + (cls || '');
  n.innerHTML = html + '<button class="fx-close" title="Fermer">×</button>';
  stack.appendChild(n);
  requestAnimationFrame(() => n.classList.add('in'));
  const close = () => { n.classList.remove('in'); n.classList.add('out'); setTimeout(() => n.remove(), 350); };
  n.querySelector('.fx-close').onclick = close;
  if(ms) setTimeout(close, ms);
  return n;
}
// Volume perçu : l'oreille est logarithmique, un curseur linéaire ne s'entend presque pas
// entre 40 et 100 %. On applique donc une courbe (≈ −12 dB à 50 %, silence à 0).
function volGain(pct, max){ const v = Math.max(0, Math.min(100, +pct || 0)) / 100; return (max || 1) * v * v; }
// Un seul AudioContext pour toute l'appli (en créer un par son est lent et Chromium en limite le nombre).
let _sfxCtx = null;
function sfxCtx(){
  try{
    if(!_sfxCtx || _sfxCtx.state === 'closed') _sfxCtx = new (window.AudioContext || window.webkitAudioContext)();
    if(_sfxCtx.state === 'suspended') _sfxCtx.resume();
    return _sfxCtx;
  }catch(e){ return null; }
}
// v1.8 : partagés avec v18.js (sons des pop-ups).
FBv15.sfx = { ctx: () => sfxCtx(), bell: (...a) => sfxBell(...a), gain: (...a) => volGain(...a) };
// Note de cloche douce : fondamentale + harmoniques légères, attaque rapide, longue extinction.
function sfxBell(ac, out, freq, t, peak, decay){
  [[1, 1], [2, 0.28], [3.01, 0.09]].forEach(([mul, amp]) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = freq * mul;
    const d = decay / mul;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak * amp, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.05);
  });
}

Object.assign(FBv15, { cfgIn, volGain, sfxCtx, sfxBell });
})();
