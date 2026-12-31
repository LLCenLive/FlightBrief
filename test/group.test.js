'use strict';
// Vol de groupe : fichier reçu, avancée du groupe et retard de chacun.
const test = require('node:test');
const assert = require('node:assert');
const G = require('../renderer/group.js');
const S = require('../renderer/share.js');
const t0 = Date.UTC(2027, 0, 9, 18, 0);
const stops = [{ name: 'LFPG', icao: 'LFPG', lat: 49, lon: 2.5, at: t0 }, { name: 'RDV', icao: '', lat: 48, lon: 2.5, at: t0 + 36e5 }, { name: 'LFLL', icao: 'LFLL', lat: 45.7, lon: 5, at: null }];

test('fichier : aller-retour fidèle, contenu piégé nettoyé', () => {
  const g = { gid: 'abcdef1234', name: 'Sortie', aircraft: 'TBM', note: 'Freq 122.8', stops, pilots: [{ network: 'vatsim', id: '1234567', label: 'Ana' }] };
  assert.deepStrictEqual(S.read(S.groupFile(g)), { kind: 'group', group: g });
  const bad = S.group({ gid: '"><img>', name: '<b>x</b>', stops: [null, { lat: 'x', lon: 2 }, { lat: 91, lon: 0 }, ...Array(20).fill({ name: '<i>', icao: 'lfpg<', lat: 1, lon: 1, at: 'hier' })],
    pilots: [{ network: 'x', id: '123' }, { network: 'ivao', id: '12"3' }, { network: 'ivao', id: '4567', label: '<script>' }, { network: 'ivao', id: '4567' }, null] });
  assert.strictEqual(bad.gid, ''); assert.strictEqual(bad.stops.length, S.MAX_STOPS); assert.strictEqual(bad.stops[0].at, null);
  assert.deepStrictEqual(bad.pilots, [{ network: 'ivao', id: '4567', label: 'script' }]); assert.doesNotMatch(JSON.stringify(bad), /[<>]/);
  assert.throws(() => S.read(S.groupFile({ ...g, stops: stops.slice(0, 1) })), /deux points/);
  assert.doesNotThrow(() => S.group({ stops: 'x', pilots: 3 }));
});
test('coordonnées et heures', () => {
  assert.deepStrictEqual(G.coords('48.8566, 2.3522'), { lat: 48.8566, lon: 2.3522 }); assert.deepStrictEqual(G.coords('-33.9 151.2'), { lat: -33.9, lon: 151.2 });
  for (const x of ['LFPG', '95, 2', '48', '12, 200', '']) assert.strictEqual(G.coords(x), null);
  const s = new Date(2027, 0, 9, 22, 30).getTime();
  assert.deepStrictEqual(G.times(s, ['23:15', '', '00:40', '01:00']), [new Date(2027, 0, 9, 23, 15).getTime(), null, new Date(2027, 0, 10, 0, 40).getTime(), new Date(2027, 0, 10, 1, 0).getTime()]);
  assert.deepStrictEqual(G.times(null, ['10:00']), [null]);
});
test('le point suivant ne vient qu\'une fois reparti', () => {
  let l = { i: 0, here: false }; const go = (lat, lon, onGround) => (l = G.advance(l, stops, { lat, lon, onGround }));
  assert.deepStrictEqual(go(49, 2.5, true), { i: 0, here: true }); assert.deepStrictEqual(go(48.95, 2.5, false), { i: 0, here: true });
  assert.deepStrictEqual(go(48.5, 2.5, false), { i: 1, here: false }); assert.deepStrictEqual(go(48.02, 2.5, false), { i: 1, here: true }); // attente en vol
  assert.strictEqual(go(47.5, 2.7, false).i, 2); assert.strictEqual(go(45.7, 5, false).here, false); // survol : pas encore posé
  assert.deepStrictEqual(go(45.7, 5, true), { i: 2, here: true }); assert.strictEqual(go(44, 5, false).i, 2);
});
test('chaque pilote : distance, heure estimée et écart, sans estimer un avion arrêté', () => {
  const p = G.pilot({ lat: 49, lon: 2.5, gsKt: 120 }, stops[1], t0);
  assert.ok(Math.abs(p.nm - 60) < 0.2); assert.strictEqual(p.state, 'moving'); assert.ok(Math.abs(p.late + 30) <= 1);
  assert.deepStrictEqual([G.pilot({ lat: 49, lon: 2.5, gsKt: 10 }, stops[1], t0).eta, G.pilot({ lat: 48.01, lon: 2.5, gsKt: 90 }, stops[1], t0).state, G.pilot({ lat: 49, lon: 2.5, gsKt: 120 }, stops[2], t0).late], [null, 'here', null]);
});
test('étape à préparer, avec ses rendez-vous en vol', () => {
  for (const i of [0, 1, 2]) { const l = G.leg(stops, i); assert.deepStrictEqual([l.dep, l.arr, l.via.map(v => v.name)], ['LFPG', 'LFLL', ['RDV']]); }
  assert.strictEqual(G.leg(stops.slice(0, 2), 1), null);
});
