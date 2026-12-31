/* =========================================================
   UTILITAIRES PERF — cache DOM + debounce/throttle
   ========================================================= */
// Filet de sécurité : une erreur JS non interceptée dans la fenêtre (ex. pendant le
// chargement ou la fermeture) ne doit plus rester invisible dans les DevTools — elle
// est aussi journalisée côté disque via le process principal (voir main.js), ce qui
// permet de diagnostiquer une prochaine erreur au lieu de deviner.
window.addEventListener('error', (e) => {
  console.error('[FlightBrief] Erreur non interceptée :', e.error || e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('[FlightBrief] Promesse rejetée non interceptée :', e.reason);
});

const _elCache = new Map();
function el(id){
  let node = _elCache.get(id);
  if(node && document.body.contains(node)) return node;
  node = document.getElementById(id);
  _elCache.set(id, node);
  return node;
}
function debounce(fn, wait){
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}
function throttle(fn, wait){
  let last = 0, pending = null;
  return (...args) => {
    const now = Date.now();
    if(now - last >= wait){
      last = now;
      fn(...args);
    } else {
      clearTimeout(pending);
      pending = setTimeout(() => { last = Date.now(); fn(...args); }, wait - (now - last));
    }
  };
}
// Met à jour le dégradé de remplissage (--range-fill) d'un <input type=range> custom.
function updateRangeFill(input){
  const min = parseFloat(input.min) || 0, max = parseFloat(input.max) || 100;
  const pct = ((parseFloat(input.value) - min) / (max - min || 1)) * 100;
  input.style.setProperty('--range-fill', pct + '%');
}

