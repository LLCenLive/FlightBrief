// v2.7 — Modèles des publications Discord : node --test
const test = require('node:test');
const assert = require('node:assert');
const D = require('../renderer/discord-text.js');
const V = { callsign: 'AFR23F', dep: 'LFPG', arr: 'LFBO', fpm: '-142 ft/min', grade: 'A', aircraft: 'A320' };

test('modèles par défaut : même texte que la 2.5', () => {
  assert.strictEqual(D.fill(D.DEFAULTS.shot, V), '📷 AFR23F · LFPG → LFBO');
  assert.strictEqual(D.fill(D.DEFAULTS.landing, V), '🛬 AFR23F · LFPG → LFBO · -142 ft/min · A');
});

test('donnée absente : segment, séparateur et ligne retirés, jamais de variable brute', () => {
  assert.strictEqual(D.fill(D.DEFAULTS.landing, { arr: 'LFBO', fpm: '-142 ft/min' }), '🛬 LFBO · -142 ft/min');
  assert.strictEqual(D.fill('**{dep} → {arr}**', { dep: 'LFPG' }), '**LFPG**');
  assert.strictEqual(D.fill('**{dep} → {arr}**', { arr: 'LFBO' }), '**LFBO**');
  assert.strictEqual(D.fill('Vol {callsign}\nAvion : {aircraft} ({registration})\nVent : {inconnu}\nFin', V), 'Vol AFR23F\nFin');
  assert.strictEqual(D.fill('{aircraft} ({registration})', V), 'A320');
  assert.strictEqual(D.fill('Posé à {arrival_name} à {fpm} · {grade}', V), 'A');
  assert.strictEqual(D.fill('{callsign} {pilot}', V), 'AFR23F');
  assert.strictEqual(D.fill('{eta}', V), '');
  for (const tpl of [...Object.values(D.DEFAULTS), Object.keys(D.VARS).map(k => `{${k}}`).join(' — '), '{x}{y} {CALLSIGN}'])
    for (const vars of [{}, V, { ...V, dep: null, fpm: NaN }]) assert.ok(!/[{}]|null|undefined|NaN/.test(D.fill(tpl, vars)), tpl);
});

test('texte libre, retours à la ligne et valeurs piégées', () => {
  assert.strictEqual(D.fill('Bonjour 👋\n\n{callsign}\n{eta}\n\n\nfin', V), 'Bonjour 👋\n\nAFR23F\n\nfin');
  assert.strictEqual(D.fill('{callsign}', { callsign: '{dep}\n@everyone', dep: 'X' }), '{dep} @everyone', 'une valeur n’est jamais réinterprétée');
  assert.deepStrictEqual(D.unknown('{callsign} {vent} {Vent}'), ['vent']);
});

test('trop long : modèle court en automatique', () => {
  const r = D.auto('x'.repeat(2000), 'landing', V);
  assert.ok(r.shortened && r.text.length <= D.MAX && r.text.includes('AFR23F'));
  assert.strictEqual(D.auto('{callsign}', 'shot', V).shortened, false);
});

test('aperçu : Markdown rendu, HTML échappé', () => {
  const h = D.preview('**a** *b* <img src=x onerror=1>\n> c');
  assert.ok(h.includes('<b>a</b>') && h.includes('<i>b</i>') && !h.includes('<img') && h.includes('dc-q'));
});
