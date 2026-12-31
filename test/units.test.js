'use strict';
// Unités affichées : indépendantes de la langue, sans jamais toucher aux données.
const test = require('node:test');
const assert = require('node:assert');
const F = require('../renderer/fb-shared.js');
const O = require('../renderer/flight-ops.js');
const D = s => s.replace(/[\u202f\u00a0]/g, ' ');

test("sans réglage, l'affichage d'origine est gardé", () => {
  F.setUnits(undefined);
  assert.deepStrictEqual(F.getUnits(), { fuel: '', length: 'ft', pressure: '', visibility: 'sm' });
  assert.strictEqual(D(F.fmtFuel(1500)), '1 500 lbs'); assert.strictEqual(D(F.fmtLen(1240)), '1 240 ft');
  assert.strictEqual(F.fmtPressure(1013), '1013 hPa · 29.91 inHg'); assert.strictEqual(F.fmtVisibility('10+'), '10+ SM');
});
test('chaque unité se règle séparément ; une valeur inconnue est ignorée', () => {
  F.setUnits({ fuel: 'kg', length: 'm', pressure: 'inHg', visibility: 'km' });
  assert.strictEqual(D(F.fmtFuel(2205)), '1 000 kg'); assert.strictEqual(F.fmtLen(1000), '305 m');
  assert.strictEqual(F.fmtPressure(1013), '29.91 inHg');
  assert.deepStrictEqual(['10+', '6+', 3, 0.5, 'x'].map(F.fmtVisibility), ['16+ km', '10+ km', '4.8 km', '0.8 km', 'x SM']);
  F.setUnits({ fuel: 'stones', length: null }); assert.strictEqual(F.getUnits().fuel, ''); assert.strictEqual(F.getUnits().length, 'ft');
});
test("le profil de l'avion passe avant le réglage général", () => {
  F.setUnits({ fuel: 'kg' });
  assert.strictEqual(F.fmtFuel(100, 'lbs'), '100 lbs'); assert.strictEqual(F.fmtFuel(100, ''), '45 kg');
  assert.strictEqual(O.LBS_PER_KG, F.LBS_PER_KG);
});
test("un objectif saisi en mètres revient au même nombre, et n'est jamais plus sévère", () => {
  F.setUnits({ length: 'm' });
  for(let m = 1; m <= 4572; m++) assert.strictEqual(F.lenLimit(F.lenToFt(m)), m);
  for(let ft = 1; ft <= 15000; ft++) assert.ok(F.lenToFt(F.lenLimit(ft)) >= ft, ft + ' ft');
  F.setUnits(null); assert.strictEqual(F.lenLimit(1300), 1300); assert.strictEqual(F.lenToFt(1300), 1300);
});
test.after(() => F.setUnits(null));
