// L'interface est faite de scripts classiques qui partagent leurs variables : un fichier oublié,
// chargé deux fois ou un nom déclaré deux fois empêche l'appli de démarrer.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'renderer'), html = fs.readFileSync(path.join(dir, 'index.html'), 'utf-8');
const srcs = [...html.matchAll(/<script src="([^":]+\.js)"/g)].map(m => m[1]);
const twice = list => [...new Set(list.filter((x, i) => list.indexOf(x) !== i))];

test('chaque script de index.html existe, une seule fois, et tout renderer/app est chargé', () => {
  assert.deepStrictEqual(srcs.filter(s => !fs.existsSync(path.join(dir, s))), []);
  assert.deepStrictEqual(twice(srcs), []);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'app')).filter(f => !srcs.includes('app/' + f)), []);
});
test('aucun nom global déclaré deux fois', () => {
  const names = srcs.flatMap(s => [...fs.readFileSync(path.join(dir, s), 'utf-8').matchAll(/^(?:async )?(?:function|const|let|var|class) (\w+)/gm)].map(m => ({ n: m[1], s })))
    .filter(({ s }) => !/^\(function|^\(\(\) =>|^\(function \(/m.test(fs.readFileSync(path.join(dir, s), 'utf-8').slice(0, 3000)));
  assert.ok(names.length > 300, 'noms trouvés : ' + names.length);
  assert.deepStrictEqual(twice(names.map(x => x.n)), []);
});
test('aucun identifiant en double dans la page', () => {
  assert.deepStrictEqual(twice([...html.matchAll(/\sid="([^"$]+)"/g)].map(m => m[1])), []);
});
