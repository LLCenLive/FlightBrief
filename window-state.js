/* FlightBrief 2.7 — place de la fenêtre d'un lancement à l'autre, sur un ou plusieurs écrans.
   Fonction pure, testée dans test/flight-stage.test.js. */
const NUM = v => Number.isFinite(v);
// areas : zones utiles des écrans branchés, l'écran principal en premier.
function fit(saved, areas, def) {
  const s = saved && ['x', 'y', 'width', 'height'].every(k => NUM(saved[k])) ? saved : null;
  // La barre de titre doit rester attrapable, sinon la fenêtre serait perdue sur un écran débranché.
  const on = s && areas.find(a => s.x + s.width > a.x + 80 && s.x < a.x + a.width - 80 && s.y >= a.y - 10 && s.y < a.y + a.height - 40);
  const a = on || areas[0], want = on ? s : def;
  const width = Math.min(want.width, a.width), height = Math.min(want.height, a.height);
  if (!on) return { x: Math.round(a.x + (a.width - width) / 2), y: Math.round(a.y + (a.height - height) / 2), width, height };
  return { x: s.x, y: Math.max(a.y, s.y), width, height };
}
module.exports = { fit };
