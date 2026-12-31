/* =========================================================
   FlightBrief 2.7 — profil d'un avion du hangar (add-on)
   ---------------------------------------------------------
   a.profile = { units, vapp, fixedGear, mute: [], ignore: [], notes }, tout est facultatif.
   mute : annonces du copilote que l'avion fait déjà. ignore : états que l'add-on transmet mal.
   Les modèles ne contiennent que des caractéristiques du type d'avion : ce qu'un add-on précis
   annonce ou transmet, seul l'utilisateur le sait. Fonctions pures.
   ========================================================= */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory();
  else root.FBAircraft = factory();
})(typeof self !== 'undefined' ? self : this, function(){
  'use strict';
  // [clé, titre, détail, exemple à écouter]
  const MUTES = [
    ['speeds', 'Vitesses au sol', '80 nœuds au décollage, 60 nœuds après le toucher', 'Quatre-vingts nœuds.'],
    ['togo', 'Mille pieds avant le niveau', 'Ton avion a déjà une alerte d\'altitude', 'Mille pieds avant le niveau.'],
    ['gates', '1 000 et 500 pieds', 'Une approche instable reste annoncée', 'Mille pieds.'],
    ['mins', 'Minimums', 'Approche des minimums, puis minimums', 'Minimums.'],
    ['ra', 'Hauteurs en finale', '100, 50, 40, 30, 20, 10 et « Retard »', 'Cinquante.'],
    ['gpws', 'Alertes de proximité du sol', 'Taux de descente, inclinaison, train non sorti', 'Taux de descente !'],
    ['cabin', 'Annonces cabine', 'L\'avion ou un autre outil parle déjà aux passagers', 'Mesdames et messieurs, bienvenue à destination. Merci d\'avoir voyagé avec nous.']
  ];
  const COCKPIT = ['gates', 'mins', 'ra', 'gpws']; // celles d'un avion de ligne, cochées en un geste
  // [clé, titre, variables ignorées]
  const IGNORES = [
    ['gear', 'Train', ['gearDown']],
    ['flaps', 'Volets', ['flapsIdx']],
    ['signs', 'Phares et ceintures', ['landingLight', 'seatbelts']],
    ['baro', 'Calage altimétrique', ['baroMb']],
    ['ap', 'Pilote automatique', ['apMaster']]
  ];
  const TEMPLATES = [
    { label: 'DA42', icaoType: 'DA42', category: 'light', units: 'lbs' },
    { label: 'Cessna 172', icaoType: 'C172', category: 'light', units: 'lbs', fixedGear: true },
    { label: 'A320', icaoType: 'A320', category: 'medium', units: 'kg' },
    { label: '737-800', icaoType: 'B738', category: 'medium', units: '' },
    { label: 'A380', icaoType: 'A388', category: 'jumbo', units: 'kg' },
    { label: 'Jet d\'affaires', icaoType: '', category: 'medium', units: 'lbs' }
  ];
  const pick = (list, keys) => list.map(x => x[0]).filter(k => (Array.isArray(keys) ? keys : []).includes(k));
  // Profil propre, ou null s'il ne contient rien.
  function clean(p){
    if(!p || typeof p !== 'object') return null;
    const v = Math.round(+p.vapp) || 0, out = {
      units: p.units === 'kg' || p.units === 'lbs' ? p.units : '', vapp: v ? Math.max(40, Math.min(220, v)) : 0,
      fixedGear: p.fixedGear === true, mute: pick(MUTES, p.mute), ignore: pick(IGNORES, p.ignore), notes: String(p.notes || '').trim().slice(0, 400)
    };
    return out.units || out.vapp || out.fixedGear || out.mute.length || out.ignore.length || out.notes ? out : null;
  }
  // Télémétrie corrigée : un état mal transmis devient « inconnu », un train fixe est toujours sorti.
  function telemetry(t, p){
    if(!t || !t.sys || !p || !(p.fixedGear || (p.ignore || []).length)) return t;
    const sys = { ...t.sys };
    IGNORES.forEach(([k, , vars]) => { if((p.ignore || []).includes(k)) vars.forEach(v => { delete sys[v]; }); });
    if(p.fixedGear) sys.gearDown = 1;
    return { ...t, sys };
  }
  // Vitesse d'approche à utiliser quand on change d'avion : celle du nouveau profil. Celle d'un
  // autre profil est oubliée ; une valeur saisie à la main reste. cp : réglages du copilote.
  function approachSpeed(cp, a){
    const v = a && a.profile && a.profile.vapp;
    if(v) return { vapp: v, vappFrom: a.id };
    return cp.vappFrom ? { vapp: 0, vappFrom: '' } : { vapp: cp.vapp || 0, vappFrom: '' };
  }
  return { MUTES, COCKPIT, IGNORES, TEMPLATES, clean, telemetry, approachSpeed };
});
