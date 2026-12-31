(function(){
'use strict';
const FBv15 = window.FBv15;
const { fx } = FBv15;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));

/* =========================================================
   6. SAUVEGARDES
   ========================================================= */
async function renderBackups(){
  const box = $('backupList');
  if(!box || !window.backups) return;
  const list = await window.backups.list();
  box.innerHTML = list.length ? list.map(b => `<div class="backup-row">
      <span class="bk-date">${esc(new Date(b.date + 'T12:00:00').toLocaleDateString(FBI18N.locale(), { weekday:'short', day:'numeric', month:'short', year:'numeric' }))}</span>
      <span class="bk-meta">${b.valid ? (b.flights != null ? b.flights + ' vol' + (b.flights > 1 ? 's' : '') : '') : '⚠ illisible'} · ${(b.size / 1024).toFixed(0)} Ko</span>
      <button class="btn small" ${b.valid ? '' : 'disabled'} onclick="FBv15.restoreBackup('${esc(b.name)}')">Restaurer</button>
    </div>`).join('') : '<div class="hint">Aucune sauvegarde pour l\'instant — la première sera faite à ta prochaine modification.</div>';
}
FBv15.backupNow = async () => {
  const r = await window.backups.now();
  const m = $('backupStatus'); m.className = 'status-msg ' + (r.ok ? 'ok' : 'err');
  m.textContent = r.ok ? 'Sauvegarde du jour mise à jour ✓' : 'Sauvegarde impossible.';
  renderBackups();
};
FBv15.openBackupFolder = () => window.backups.openFolder();
FBv15.restoreBackup = async (name) => {
  if(!confirm('Restaurer cette sauvegarde ? Tes données actuelles seront remplacées (une copie de sécurité de l\'état actuel est gardée dans le dossier de données), puis l\'appli se rechargera.')) return;
  const r = await window.backups.restore(name);
  if(!r.ok){ const m = $('backupStatus'); m.className = 'status-msg err'; m.textContent = r.error || 'Restauration impossible.'; return; }
  window.api.reload();
};
async function checkRecovery(){
  if(!window.backups) return;
  const info = await window.backups.recoveryInfo();
  if(!info) return;
  if(info.from){
    fx(`<div class="lc-eyebrow">Sauvegarde restaurée</div><div class="ach-title">Ton fichier de données était illisible</div><div class="hint" style="margin:4px 0 0;">FlightBrief a repris automatiquement la sauvegarde du ${esc(new Date(info.date + 'T12:00:00').toLocaleDateString(FBI18N.locale()))}. Le fichier abîmé a été mis de côté dans le dossier de données.</div>`, 'fx-warn', 0);
  } else {
    fx(`<div class="lc-eyebrow">Attention</div><div class="ach-title">Fichier de données illisible</div><div class="hint" style="margin:4px 0 0;">Aucune sauvegarde valide n'a été trouvée. Le fichier abîmé a été copié dans le dossier de données (Réglages → Données) : ne le supprime pas.</div>`, 'fx-warn', 0);
  }
}

Object.assign(FBv15, { renderBackups, checkRecovery });
})();
