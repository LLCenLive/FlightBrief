/* =========================================================
   FlightBrief — sauvegardes automatiques du fichier de données (v1.5)
   ---------------------------------------------------------
   Tout le logbook vit dans un seul flightbrief-data.json. Pour qu'un fichier corrompu
   (coupure de courant pendant une écriture, disque plein…) ne fasse jamais tout perdre :
     • écriture ATOMIQUE : on écrit dans un fichier temporaire puis on le renomme — le
       fichier réel n'est jamais à moitié écrit ;
     • une copie datée par jour (backups/flightbrief-data-AAAA-MM-JJ.json), les 7 plus
       récentes sont gardées ;
     • à la lecture, si le JSON est illisible, on met le fichier abîmé de côté et on
       repart de la sauvegarde valide la plus récente (au lieu de repartir de zéro et
       d'écraser le logbook à la première sauvegarde, comme avant).
   ========================================================= */
const fs = require('fs');
const path = require('path');

// v2.7 — Les trajets GPS (97 % du fichier) ne changent plus une fois le vol enregistré. Ils restent
// ici, en octets, et tout le reste circule sous forme de texte où chaque trajet est remplacé par un
// repère {"$ref":"clé"}. Le fichier sur le disque, lui, garde exactement son format d'avant.
// Dans un texte JSON, un guillemet à l'intérieur d'une chaîne est toujours échappé (\") : ces motifs
// ne peuvent donc pas correspondre à du texte écrit par le pilote.
const PATH_RE = /"path":\s*(\[\s*\{\s*"lat"[^[\]]*\])/g;
const REF_RE = /"path":\{"\$ref":"(\w+)"\}/g;
const NEW_RE = /"path":\{"\$ref":"(\w+)","points":(\[[^[\]]*\])\}/g;
const ref = k => `"path":{"$ref":"${k}"}`;

const KEEP_DAYS = 7;
const PREFIX = 'flightbrief-data-';

function localDay(d) {
  const x = d || new Date();
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

class DataStore {
  constructor(userDataDir) {
    this.dir = userDataDir;
    this.file = path.join(userDataDir, 'flightbrief-data.json');
    this.backupDir = path.join(userDataDir, 'backups');
    this.loads = 0; this._seq = 0;
    this.rev = 0;            // change à chaque nouvelle version des données
    this._text = null;       // données sans les trajets (JSON), version la plus récente
    this._light = null;      // la même chose décodée, à la demande
    this._paths = new Map(); // clé -> trajet (JSON, octets)
    this.lastRecovery = null; // { from, corruptCopy } si la dernière lecture a dû restaurer une sauvegarde
  }

  _validJson(file) {
    try {
      const raw = fs.readFileSync(file, 'utf-8');
      const data = JSON.parse(raw);
      return data && typeof data === 'object' ? data : null;
    } catch (e) { return null; }
  }

  read() {
    if (!fs.existsSync(this.file)) return null; // première utilisation
    const data = this._validJson(this.file);
    if (data) return data;
    // Fichier présent mais illisible : on le garde de côté puis on tente les sauvegardes.
    let corruptCopy = null;
    try {
      corruptCopy = path.join(this.dir, `flightbrief-data.corrompu-${Date.now()}.json`);
      fs.copyFileSync(this.file, corruptCopy);
    } catch (e) { corruptCopy = null; }
    for (const b of this.list()) {
      const restored = this._validJson(b.path);
      if (restored) {
        try { this._atomicWrite(JSON.stringify(restored, null, 2)); } catch (e) { /* on renvoie quand même les données */ }
        this.lastRecovery = { from: b.name, date: b.date, corruptCopy, at: new Date().toISOString() };
        return restored;
      }
    }
    this.lastRecovery = { from: null, corruptCopy, at: new Date().toISOString() };
    return null;
  }

  _atomicWrite(json) {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = this.file + '.sync.tmp'; // distinct de celui de _drain, qui peut être en cours d'écriture
    fs.writeFileSync(tmp, json);
    fs.renameSync(tmp, this.file);
  }

  /* ---- v2.7 — données sans les trajets ---- */
  // Lit le fichier et sépare les trajets. Renvoie le texte JSON allégé (null : première utilisation).
  load() {
    this._restored = false;
    this.flushSync(); // une sauvegarde encore en attente est plus récente que le fichier
    let raw = null;
    try { raw = fs.readFileSync(this.file, 'utf-8'); } catch (e) { /* pas encore de fichier */ }
    let text = raw && this._split(raw);
    if (text) try { this._light = JSON.parse(text); } catch (e) { text = null; }
    if (!text || !this._light || typeof this._light !== 'object') {
      const data = this.read(); // absent, ou abîmé : copie de côté puis reprise de la dernière sauvegarde valide
      if (!data) { this._text = this._light = null; return null; }
      text = this._split(JSON.stringify(data));
      this._light = JSON.parse(text);
    }
    this._text = text; this.rev++;
    return text;
  }
  _split(raw) {
    this._paths = new Map(); this.loads++;
    return raw.replace(PATH_RE, (m, points) => { const k = 'L' + (++this._seq); // jamais réutilisée : une page restée sur d'anciens repères est refusée, pas mélangée
      this._paths.set(k, Buffer.from(points)); return ref(k); });
  }
  // Données actuelles, trajets remplacés par leur repère : à lire sans les modifier.
  current() {
    if (this._text == null && this.load() == null) return null;
    return this._light || (this._light = JSON.parse(this._text));
  }
  // Trajet d'un vol, en JSON (null si inconnu).
  pathJson(k) { const b = this._paths.get(k); return b ? b.toString('utf-8') : null; }
  // Points d'un trajet : accepte un repère ou un trajet déjà complet.
  points(p) {
    if (!p || !p.$ref) return Array.isArray(p) ? p : [];
    try { return JSON.parse(this.pathJson(p.$ref) || '[]'); } catch (e) { return []; }
  }
  // Données complètes, trajets compris (exports).
  full() {
    const db = this.current();
    return db && { ...db, logbook: (db.logbook || []).map(f => f.trackData && f.trackData.path ? { ...f, trackData: { ...f.trackData, path: this.points(f.trackData.path) } } : f) };
  }
  // Nouvelle version envoyée par l'interface. Les trajets nouveaux y sont joints à leur repère.
  saveText(text) {
    if (this._restored) return true; // la page va se recharger : ses anciennes données ne comptent plus
    text = text.replace(NEW_RE, (m, k, points) => { this._paths.set(k, Buffer.from(points)); return ref(k); });
    for (const m of text.matchAll(REF_RE)) if (!this._paths.has(m[1])) throw new Error('Trajet manquant (' + m[1] + ') : sauvegarde refusée pour ne rien perdre.');
    if (text === this._text && !this.lastWriteError) return true; // rien n'a changé
    this._text = text; this._light = null; this.rev++;
    return this.write(text);
  }
  // Texte allégé -> contenu exact du fichier.
  _bytes(data) {
    if (typeof data !== 'string') return Buffer.from(JSON.stringify(data));
    return Buffer.concat(data.split(REF_RE).map((part, i) => i % 2 ? Buffer.concat([Buffer.from('"path":'), this._paths.get(part)]) : Buffer.from(part)));
  }

  // v1.6 — écriture NON bloquante, une seule à la fois ; si d'autres sauvegardes arrivent
  // pendant ce temps, seule la plus récente est écrite ensuite.
  write(data) {
    this._pending = data;
    if (!this._writing) this._drain();
    return true;
  }
  async _drain() {
    this._writing = true;
    try {
      while (this._pending) {
        const data = this._inflight = this._pending;
        this._pending = null;
        try {
          await fs.promises.mkdir(this.dir, { recursive: true });
          const tmp = this.file + '.tmp';
          await fs.promises.writeFile(tmp, this._bytes(data));
          if (this._inflight !== data) continue; // restauration ou fermeture entre-temps : elle a priorité
          await this._rename(tmp);
          this.lastWriteError = null;
          await this._daily();
        } catch (e) { this.lastWriteError = e.message || String(e); console.error('[FlightBrief] sauvegarde impossible :', this.lastWriteError); }
        if (this._inflight === data && !this.lastWriteError) this._inflight = null;
      }
    } finally { this._writing = false; }
  }
  // Windows : un antivirus ou une synchronisation peut tenir le fichier un court instant.
  async _rename(tmp) {
    for (let i = 0; ; i++) {
      try { return await fs.promises.rename(tmp, this.file); }
      catch (e) { if (i >= 4) throw e; await new Promise(r => setTimeout(r, 100 << i)); }
    }
  }
  // À la fermeture : écrit tout de suite ce qui n'est pas encore sur le disque (synchrone).
  flushSync() {
    const data = this._pending || this._inflight;
    this._pending = this._inflight = null;
    if (!data) return;
    try { this._atomicWrite(this._bytes(data)); } catch (e) { this.lastWriteError = e.message || String(e); }
  }
  // Sauvegarde du jour : copie du fichier qui vient d'être écrit.
  async _daily() {
    const day = localDay();
    if (this._backupDay === day) return;
    const target = path.join(this.backupDir, PREFIX + day + '.json');
    try {
      await fs.promises.mkdir(this.backupDir, { recursive: true });
      if (!fs.existsSync(target)) await fs.promises.copyFile(this.file, target);
      this._backupDay = day; this.prune();
    } catch (e) { /* nouvel essai à la prochaine sauvegarde */ }
  }

  // Copie du jour (au plus une par jour, sauf si force) puis rotation.
  dailyBackup(force) {
    try {
      if (!fs.existsSync(this.file)) return null;
      if (!this._validJson(this.file)) return null; // jamais sauvegarder un fichier abîmé
      fs.mkdirSync(this.backupDir, { recursive: true });
      const target = path.join(this.backupDir, PREFIX + localDay() + '.json');
      if (force || !fs.existsSync(target)) fs.copyFileSync(this.file, target);
      this._backupDay = localDay();
      this.prune();
      return target;
    } catch (e) { return null; }
  }

  prune() {
    const all = this.list();
    all.slice(KEEP_DAYS).forEach(b => { try { fs.unlinkSync(b.path); } catch (e) { /* ignoré */ } });
  }

  // Sauvegardes, la plus récente d'abord.
  list() {
    let names = [];
    try { names = fs.readdirSync(this.backupDir); } catch (e) { return []; }
    return names
      .filter(n => n.startsWith(PREFIX) && n.endsWith('.json'))
      .map(n => {
        const p = path.join(this.backupDir, n);
        let st = null;
        try { st = fs.statSync(p); } catch (e) { /* ignoré */ }
        return { name: n, path: p, date: n.slice(PREFIX.length, -5), size: st ? st.size : 0, mtime: st ? st.mtime.toISOString() : null };
      })
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  // Résumé lisible d'une sauvegarde (nombre de vols…) pour l'écran Admin.
  summary(b) {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(b.path, 'utf-8').replace(PATH_RE, '"path":[]')); } catch (e) { /* illisible */ }
    return { ...b, valid: !!d, flights: d && Array.isArray(d.logbook) ? d.logbook.length : null };
  }

  restore(name) {
    this._pending = this._inflight = null; // une sauvegarde en attente ou en cours ne doit pas écraser la restauration
    const b = this.list().find(x => x.name === name);
    if (!b) throw new Error('Sauvegarde introuvable.');
    const data = this._validJson(b.path);
    if (!data) throw new Error('Cette sauvegarde est illisible.');
    // Filet : l'état actuel est lui-même gardé avant d'être remplacé.
    try {
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, path.join(this.dir, `flightbrief-data.avant-restauration-${Date.now()}.json`));
    } catch (e) { /* ignoré */ }
    this._atomicWrite(JSON.stringify(data));
    this._text = this._light = null; // relu depuis le fichier restauré
    this._restored = true;
    return true;
  }
}

/* Petits fichiers JSON annexes (cabin.json, twitch-bets.json) : écriture atomique + copie .bak.
   Un fichier illisible n'est jamais écrasé en silence : il est mis de côté, et on repart du .bak. */
function writeJsonSafe(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
  try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch (e) { /* ignoré */ }
  fs.renameSync(tmp, file);
}
function readJsonSafe(file) {
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')); } catch (e) { /* abîmé : voir plus bas */ }
  try { fs.copyFileSync(file, `${file}.corrompu-${Date.now()}`); } catch (e) { /* ignoré */ }
  try { return JSON.parse(fs.readFileSync(file + '.bak', 'utf-8')); } catch (e) { return null; }
}

module.exports = { DataStore, writeJsonSafe, readJsonSafe };
