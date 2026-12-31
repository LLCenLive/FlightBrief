const test = require('node:test');
const assert = require('node:assert');
const { search } = require('../renderer/palette');

const items = [
  { kind: 'tab', label: 'Réglages', words: 'paramètres settings' }, { kind: 'tab', label: 'Logbook', words: 'carnet de vol' },
  { kind: 'run', label: 'Exporter en CSV', path: 'Logbook' }, { kind: 'run', label: "Récupérer l'OFP du plan de vol actif", path: 'Briefing › Import SimBrief' },
  { kind: 'section', label: 'Discord', path: 'Réglages', words: 'salon webhook' }, { kind: 'control', label: 'Effacer', path: 'Briefing › Bloc-notes ATC' }, { kind: 'section', label: 'Bloc-notes ATC', path: 'Briefing' }
];
const first = q => (search(items, q, 5)[0] || {}).label;

test('accents, casse, ponctuation et ordre des mots ne comptent pas', () => {
  assert.strictEqual(first('REGLAGES'), 'Réglages'); assert.strictEqual(first('csv export'), 'Exporter en CSV'); assert.strictEqual(first("l'ofp"), "Récupérer l'OFP du plan de vol actif"); assert.strictEqual(first('bloc notes'), 'Bloc-notes ATC');
});
test('mots associés et emplacement trouvés, après les noms', () => {
  assert.strictEqual(first('parametres'), 'Réglages'); assert.strictEqual(first('webhook'), 'Discord'); assert.strictEqual(first('carnet'), 'Logbook'); assert.strictEqual(first('effacer notes'), 'Effacer');
  assert.deepStrictEqual(search(items, 'logbook', 5).map(i => i.label), ['Logbook', 'Exporter en CSV']);
});
test('tous les mots sont exigés ; sans texte, onglets et actions', () => {
  assert.deepStrictEqual(search(items, 'discord xyz', 5), []);
  assert.deepStrictEqual(search(items, '  ', 3).map(i => i.kind), ['tab', 'tab', 'run']);
});
