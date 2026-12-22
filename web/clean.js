/* Sauvegarde importée dans la version en ligne : le fichier peut venir de n'importe qui. L'interface
   insère les identifiants dans des onclick et certains champs dans le HTML : on retire ici de quoi y
   glisser du code. Le remplacement est toujours le même, les liens entre vols, avions et carrières tiennent. */
const text = s => s.replace(/<(?=[a-z/!?])/gi, '‹').replace(/\b(on[a-z]+)\s*=/gi, '$1:');
function clean(v, key) {
  if (typeof v === 'string') return key === 'planHtml' ? v : /^id$|Ids?$/.test(key || '') ? v.replace(/[^\w-]/g, '_') : text(v); // OFP : affiché dans une iframe sans script
  if (Array.isArray(v)) return v.map(x => clean(x, key));
  if (!v || typeof v !== 'object') return v;
  if (/^id$|Id$/.test(key || '')) return null;
  return Object.fromEntries(Object.entries(v).filter(([k]) => k !== '__proto__').map(([k, x]) => [text(k), clean(x, k)]));
}
module.exports = { clean };
