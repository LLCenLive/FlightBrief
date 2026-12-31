// v2.7 — étape du vol, place de la fenêtre, contrastes : node --test
const test = require('node:test');
const assert = require('node:assert');
const { stage, nextTourLeg, contrast, readable, inkOn } = require('../renderer/flight-stage.js');
const { fit } = require('../window-state');

test('l\'étape suit le vol, de la préparation au débriefing', () => {
  assert.strictEqual(stage({}), 'prepare');
  assert.strictEqual(stage({ connected: true }), 'ground');
  assert.strictEqual(stage({ connected: true, phase: 'ground' }), 'ground');
  const air = { connected: true, phase: 'airborne' };
  assert.strictEqual(stage({ ...air, remainingNm: 300, totalNm: 400 }), 'flight');
  assert.strictEqual(stage({ ...air, remainingNm: 25, totalNm: 400 }), 'approach');
  assert.strictEqual(stage({ ...air, remainingNm: 19, totalNm: 20 }), 'flight', 'un saut court ne commence pas en approche');
  assert.strictEqual(stage({ ...air, remainingNm: null, leg: 'final_approach' }), 'approach', 'vol libre : la phase mesurée suffit');
  assert.strictEqual(stage({ ...air, remainingNm: null }), 'flight');
  assert.strictEqual(stage({ connected: true, phase: 'landed' }), 'landed');
  assert.strictEqual(stage({ connected: true, phase: 'idle', result: {} }), 'debrief');
  assert.strictEqual(stage({ connected: false, result: {} }), 'debrief', 'vol récupéré au démarrage');
  assert.strictEqual(stage({ ...air, result: {}, remainingNm: 200 }), 'flight', 'un nouveau vol passe devant l\'ancien rapport');
});
test('étape de tour proposée : celle qui part d\'ici, sinon le tour entamé', () => {
  const leg = (dep, arr, done) => ({ dep, arr, done });
  const c = [{ id: 'c', tours: [{ id: 'a', name: 'A', legs: [leg('LIMC', 'LFMN')] }, { id: 'b', name: 'B', legs: [leg('LFAR', 'LFJS', true), leg('LFJS', 'LFGO')] }, { id: 'f', legs: [leg('X', 'Y', true)] }] }];
  assert.strictEqual(nextTourLeg(c, 'limc').tourId, 'a');
  assert.deepStrictEqual([nextTourLeg(c, 'EGLL').tourId, nextTourLeg(c, 'EGLL').i], ['b', 1]);
  assert.strictEqual(nextTourLeg([{ id: 'c', tours: [c[0].tours[0]] }], '').tourId, 'a');
  assert.strictEqual(nextTourLeg([], ''), null); assert.strictEqual(nextTourLeg(undefined), null);
});
test('le texte secondaire atteint 4,5:1, une couleur déjà lisible ne change pas', () => {
  assert.ok(contrast('#70747a', '#111d30') < 4.5);
  assert.ok(contrast(readable('#70747a', '#111d30', '#ffffff'), '#111d30') >= 4.5);
  assert.strictEqual(readable('#7c8894', '#12171c', '#e7edf2'), '#7c8894');
  assert.strictEqual(readable('pas une couleur', '#111d30', '#fff'), 'pas une couleur');
  assert.deepStrictEqual([inkOn('#ffb020'), inkOn('#1d2b8f')], ['#0a0d11', '#ffffff']);
});
test('la fenêtre revient à sa place, jamais hors des écrans', () => {
  const main = { x: 0, y: 0, width: 1920, height: 1040 }, left = { x: -1920, y: 0, width: 1920, height: 1040 }, def = { width: 1440, height: 920 };
  const s = { x: -1800, y: 50, width: 1200, height: 800 };
  assert.deepStrictEqual(fit(s, [main, left], def), s);
  assert.deepStrictEqual(fit(s, [main], def), { x: 240, y: 60, width: 1440, height: 920 }, 'écran débranché : retour au centre');
  assert.deepStrictEqual(fit(null, [{ x: 0, y: 0, width: 1092, height: 582 }], def), { x: 0, y: 0, width: 1092, height: 582 }, 'petit écran à 125 %');
  assert.strictEqual(fit({ x: 0, y: 'a', width: 1, height: 1 }, [main], def).width, 1440);
});
