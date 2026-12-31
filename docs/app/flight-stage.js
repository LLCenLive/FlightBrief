/* =========================================================
   FlightBrief 2.7 — à quelle étape du vol en est-on ?
   ---------------------------------------------------------
   Fonctions pures, testées dans test/flight-stage.test.js. L'affichage est dans stage-ui.js.
   ========================================================= */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory();
  else root.FBStage = factory();
})(typeof self !== 'undefined' ? self : this, function(){
  const STAGES = ['prepare', 'ground', 'flight', 'approach', 'landed', 'debrief'];
  const FINAL = ['approach', 'final_approach'];

  // s : { connected, phase (tracker), leg (phase détaillée), result (vol terminé pas encore envoyé), remainingNm, totalNm }
  function stage(s){
    if(s.connected && s.phase === 'airborne'){
      // 30 NM, ou moins sur un vol court : un saut de 20 NM n'est pas une approche dès le décollage.
      const near = s.remainingNm != null && s.remainingNm <= Math.min(30, s.totalNm ? s.totalNm * 0.4 : 30);
      return near || FINAL.includes(s.leg) ? 'approach' : 'flight';
    }
    if(s.connected && s.phase === 'landed') return 'landed';
    if(s.result) return 'debrief';
    return s.connected ? 'ground' : 'prepare';
  }
  // Étape de tour à proposer : celle qui part d'où l'on s'est posé, sinon le premier tour entamé, sinon le premier tour.
  function nextTourLeg(careers, lastArr){
    const all = [];
    (careers || []).forEach(c => (c.tours || []).forEach(t => {
      const legs = t.legs || [], i = legs.findIndex(l => !l.done), l = legs[i];
      if(l && l.dep && l.arr) all.push({ careerId: c.id, tourId: t.id, i, dep: l.dep, arr: l.arr, tour: t.name });
    }));
    const here = String(lastArr || '').toUpperCase();
    return all.find(x => here && String(x.dep).toUpperCase() === here) || all.find(x => x.i > 0) || all[0] || null;
  }

  /* ---------------- Lisibilité (WCAG) ---------------- */
  const rgb = h => { const m = /^#([0-9a-f]{6})$/i.exec(h || ''); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null; };
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  function contrast(a, b){ const x = rgb(a), y = rgb(b); return x && y ? ratio(x, y) : null; }
  // Rapproche une couleur de texte de « toward » juste assez pour atteindre le contraste voulu.
  function readable(fg, bg, toward, min = 4.5){
    const f = rgb(fg), b = rgb(bg), t = rgb(toward); if(!f || !b || !t) return fg;
    for(let k = 0; k <= 1.001; k += 0.05){
      const c = f.map((v, i) => Math.round(v + (t[i] - v) * k));
      if(ratio(c, b) >= min) return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
    }
    return fg; // même le texte principal du thème est trop sombre : on respecte le choix
  }
  const inkOn = bg => (contrast('#0a0d11', bg) || 0) >= (contrast('#ffffff', bg) || 0) ? '#0a0d11' : '#ffffff';

  return { STAGES, stage, nextTourLeg, contrast, readable, inkOn };
});
