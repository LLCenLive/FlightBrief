// v2.6 — Débrief de l'approche et comparaison : node --test
const test = require('node:test');
const assert = require('node:assert');
const D = require('../renderer/debrief.js');
// Piste 09 à l'équateur : seuil en 0,0, 8 000 ft vers l'est. Finale de 6 NM, un point toutes les 5 s environ.
const NM = 1 / 60;
function flight(o = {}){
  const { slope = 318, vs = -700, ias = () => 135, off = 0, id = 'f', ts0 = 1e12, zone = {}, fpm = -140 } = o, path = [];
  let ts = ts0;
  for (let nm = 6; nm > 0.02; nm -= 0.2, ts += 5000) path.push({ phase: 'air', lat: -off / 6076.12 * NM, lon: -nm * NM, altFt: Math.round(100 + nm * slope + 50), vsFpm: typeof vs === 'function' ? vs(nm) : vs, iasKt: ias(nm), ts });
  const z = { thresholdLat: 0, thresholdLon: 0, oppositeLat: 0, oppositeLon: 8000 / 6076.12 * NM, thresholdIdent: '09', lengthFt: 8000, distanceFromThresholdFt: 1200, percentAlongRunway: 15, lateralOffsetFt: 5, ...zone };
  path.push({ phase: 'touchdown', lat: 0, lon: 0.002, altFt: 100, ts });
  return { id, arr: 'TEST', aircraft: 'A320', trackData: { landingRateFpm: fpm, bounceCount: 0, path, touchdown: { ts, lat: 0, lon: 0.002, altFt: 100, gForce: 1.2, vsFpm: fpm, zone: z } } };
}

test('approche propre : un point fort, aucun écart inventé', () => {
  const r = D.debrief(flight());
  assert.ok(r.good); assert.strictEqual(r.gap, null); assert.strictEqual(r.action, null);
});
test("écarts : le plus gros, daté, avec l'action", () => {
  assert.strictEqual(D.debrief(flight({ vs: nm => nm < 2.5 && nm > 1.5 ? -1600 : -700 })).gap.key, 'vs');
  const high = D.debrief(flight({ slope: 500 }));
  assert.strictEqual(high.gap.key, 'slope'); assert.match(high.gap.text, /au-dessus/); assert.ok(high.gap.beforeSec > 10);
  assert.match(D.debrief(flight({ off: 600 })).gap.text, /600 ft à droite/);
  assert.strictEqual(D.debrief({ ...flight({ off: 600, slope: 500 }), rules: 'VFR' }).gap, null, 'tour de piste VFR');
  assert.strictEqual(D.debrief(flight({ ias: nm => nm > 2.5 ? 180 : 135 })).gap.key, 'speed');
  assert.strictEqual(D.debrief(flight({ zone: { distanceFromThresholdFt: 5000, percentAlongRunway: 62 } })).gap.key, 'zone');
  // Une seule trame à −1 600 : bruit, pas un écart.
  assert.strictEqual(D.debrief(flight({ vs: nm => Math.abs(nm - 2) < .05 ? -1600 : -700 })).gap, null);
});
test('données manquantes : rien plutôt que du faux', () => {
  assert.strictEqual(D.debrief({}), null);
  const f = flight(); f.trackData.path = f.trackData.path.slice(-3);
  assert.ok(!/500 ft|1 100/.test(D.debrief(f).good));
  assert.deepStrictEqual(D.approach(flight({ zone: { uncertain: true } })), []);
});
test('remise de gaz : la première présentation reste en dehors de la finale', () => {
  const f = flight(), first = flight({ ts0: 1e12 - 6e5, slope: 600 }).trackData.path.filter(p => p.phase === 'air');
  const n = D.approach(f).length; f.trackData.path.unshift(...first);
  assert.strictEqual(D.approach(f).length, n);
});
test('comparaison : même piste, même avion, vols antérieurs ; médiane dès trois', () => {
  const f = flight({ id: 'n', ts0: 2e12 }), old = [1, 2, 3].map(i => flight({ id: 'o' + i, ts0: 1e12 + i * 1e9, zone: { distanceFromThresholdFt: 1000 * i } }));
  const others = [flight({ id: 'x', zone: { thresholdIdent: '27' } }), flight({ id: 'later', ts0: 3e12 }), { ...flight({ id: 'b' }), aircraft: 'C172' }];
  const s = D.similar([...old, ...others, f], f);
  assert.deepStrictEqual(s.map(x => x.id), ['o3', 'o2', 'o1']);
  assert.strictEqual(D.trend(s).distFt, 2000); assert.strictEqual(D.trend(s.slice(1)), null);
});
