(function(){
'use strict';
const FBv15 = window.FBv15;
const { cfgIn } = FBv15;
const $ = id => document.getElementById(id);
const esc = s => escapeHtml(s == null ? '' : String(s));

/* =========================================================
   8. BOT TWITCH + OVERLAY ALERTES
   ========================================================= */
// [clé, nom d'origine, exemple d'argument, description, groupe, délai par défaut (s) ou null = délai général]
// Même catalogue que commands.js (processus principal).
const TW_COMMANDS = [
  ['eta', 'eta', '', "heure d'arrivée, distance restante, début de descente", 'bot', null],
  ['route', 'route', '', 'départ, arrivée et route du plan de vol', 'bot', null],
  ['metar', 'metar', '', 'météo de l\'arrivée (ou !metar LFPG)', 'bot', null],
  ['avion', 'avion', '', 'appareil du vol', 'bot', null],
  ['alt', 'alt', '', 'altitude, vitesse sol et phase de vol', 'bot', null],
  ['landing', 'landing', '', 'dernier atterrissage : taux, G, note', 'bot', null],
  ['pari', 'pari', ' 180', 'pronostic sur le taux de toucher', 'bot', 0],
  ['top', 'top', '', 'classement des meilleurs parieurs', 'bot', null],
  ['fb', 'fb', '', 'liste des commandes actives', 'bot', null],
  ['board', 'embarquer', '', 'monter à bord du vol', 'cabin', 0],
  ['miles', 'miles', '', 'miles, statut et classement du viewer', 'cabin', 30],
  ['passport', 'passeport', '', 'tampons et pays visités', 'cabin', 30],
  ['city', 'maville', ' Lyon', 'ville du viewer, saluée au survol', 'cabin', 30],
  ['trip', 'voyage', '', 'correspondances enchaînées', 'cabin', 30],
  ['pax', 'passagers', '', 'liste des passagers à bord', 'cabin', 20],
  ['answer', 'rep', ' Paris', 'réponse au quiz du hublot', 'cabin', 0],
  ['arrival', 'arrivee', ' 21:47', "pronostic de l'heure d'arrivée", 'cabin', 0],
  ['seatbelt', 'ceinture', '', 'boucler sa ceinture pendant les turbulences', 'cabin', 0],
  ['dutyfree', 'dutyfree', '', 'catalogue du duty free et solde de miles', 'cabin', 30],
  ['buy', 'acheter', ' canard', 'acheter (ou remettre) un article du duty free', 'cabin', 5],
  ['vatsim', 'vatsim', ' 1234567', 'apparaître sur la carte du Briefing quand le viewer vole sur VATSIM', 'cabin', 10],
  ['ivao', 'ivao', ' 123456', 'apparaître sur la carte du Briefing quand le viewer vole sur IVAO', 'cabin', 10],
  ['help', 'cabine', '', 'aide des commandes À bord', 'cabin', 60]
];
const twCleanName = v => String(v || '').replace(/^!+/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 25);
let twState = null;
function twCfg(){
  const d = { enabled: false, channel: '', botName: 'FlightBot', prefixMessages: true, clientId: '', cooldownSec: 15, replyOnOverlay: false,
    commands: Object.fromEntries(TW_COMMANDS.map(x => [x[0], true])), cmdNames: {}, cmdCooldowns: {},
    alerts: { metar: false, taxiSpeed: false, taxiSpeedKt: 30 },
    bets: { autoOpen: true, autoLock: true, lockAglFt: 1000, announceInChat: true, prediction: false } };
  const c = db.twitch || {};
  db.twitch = { ...d, ...c, commands: { ...d.commands, ...(c.commands || {}) }, cmdNames: { ...(c.cmdNames || {}) }, cmdCooldowns: { ...(c.cmdCooldowns || {}) },
    alerts: { ...d.alerts, ...(c.alerts || {}) }, bets: { ...d.bets, ...(c.bets || {}) } };
  if(!db.twitch.channel && db.userProfile && db.userProfile.twitchHandle) db.twitch.channel = db.userProfile.twitchHandle.replace(/^@/, '').toLowerCase();
  return db.twitch;
}
// Ce qui part vers le bot : coupé si les fonctions streaming sont désactivées (Profil), sans toucher au réglage enregistré.
const twPayload = () => ({ ...twCfg(), enabled: twCfg().enabled && streamFeaturesOn() });
FBv15.pushTwitch = () => pushTwitchCfg();
let _pushTwTimer = null;
function pushTwitchCfg(){
  clearTimeout(_pushTwTimer);
  _pushTwTimer = setTimeout(async () => {
    queueSaveDb();
    if(window.twitch){ twState = await window.twitch.setConfig(twPayload()); renderTwitch(); }
  }, 300);
}
function bindTwitch(){
  const c = twCfg();
  $('twEnabled').checked = c.enabled;
  $('twChannel').value = c.channel;
  $('twBotName').value = c.botName;
  $('twPrefix').checked = c.prefixMessages;
  $('twCooldown').value = c.cooldownSec; $('twCooldownVal').textContent = c.cooldownSec + ' s'; updateRangeFill($('twCooldown'));
  $('twReplyOverlay').checked = !!c.replyOnOverlay;
  $('twBetAutoOpen').checked = c.bets.autoOpen;
  $('twBetAutoLock').checked = c.bets.autoLock;
  $('twBetLockAgl').value = c.bets.lockAglFt; $('twBetLockAglVal').textContent = c.bets.lockAglFt + ' ft'; updateRangeFill($('twBetLockAgl'));
  $('twBetAnnounce').checked = c.bets.announceInChat;
  $('twBetPrediction').checked = !!c.bets.prediction;
  $('twAlertMetar').checked = !!c.alerts.metar;
  $('twAlertTaxi').checked = !!c.alerts.taxiSpeed;
  $('twAlertTaxiKt').value = c.alerts.taxiSpeedKt; $('twAlertTaxiKtVal').textContent = c.alerts.taxiSpeedKt + ' kt'; updateRangeFill($('twAlertTaxiKt'));
  const cmdRow = ([k, name, arg, d, , cd]) => {
    const cur = c.cmdNames[k] || name, cdv = c.cmdCooldowns[k];
    return `<div class="switch-row tw-cmd"><span><code data-cmd-label="${k}" data-arg="${esc(arg)}">!${esc(cur)}${esc(arg)}</code><small>${esc(d)}</small></span>
      <span class="tw-cmd-edit"><input type="text" data-cmd-name="${k}" value="${esc(c.cmdNames[k] || '')}" placeholder="!${esc(name)}" maxlength="26" title="Nouveau nom de la commande (vide = !${esc(name)})" data-no-i18n>
      <input type="number" data-cmd-cd="${k}" value="${cdv != null ? cdv : ''}" placeholder="${cd != null ? cd : c.cooldownSec} s" min="0" max="3600" step="5" title="Délai anti-spam en secondes (vide = par défaut)"></span>
      <label class="switch"><input type="checkbox" data-cmd="${k}" ${c.commands[k] !== false ? 'checked' : ''}><span class="slider"></span></label></div>`;
  };
  $('twCommands').innerHTML = '<div class="tw-cmd-group">Vol et paris</div>' + TW_COMMANDS.filter(x => x[4] === 'bot').map(cmdRow).join('')
    + '<div class="tw-cmd-group">À bord (miles, passeport…)</div>' + TW_COMMANDS.filter(x => x[4] === 'cabin').map(cmdRow).join('');
  $('twCommands').querySelectorAll('input[data-cmd]').forEach(i => i.addEventListener('change', () => { twCfg().commands[i.dataset.cmd] = i.checked; pushTwitchCfg(); }));
  $('twCommands').querySelectorAll('input[data-cmd-name]').forEach(i => i.addEventListener('change', () => {
    const k = i.dataset.cmdName, v = twCleanName(i.value), def = TW_COMMANDS.find(x => x[0] === k)[1];
    if (v && v !== def) twCfg().cmdNames[k] = v; else delete twCfg().cmdNames[k];
    i.value = twCfg().cmdNames[k] || '';
    const lab = $('twCommands').querySelector(`[data-cmd-label="${k}"]`);
    if (lab) lab.textContent = '!' + (twCfg().cmdNames[k] || def) + lab.dataset.arg;
    pushTwitchCfg();
  }));
  $('twCommands').querySelectorAll('input[data-cmd-cd]').forEach(i => i.addEventListener('change', () => {
    const k = i.dataset.cmdCd, v = i.value.trim();
    if (v === '' || !isFinite(v)) delete twCfg().cmdCooldowns[k]; else twCfg().cmdCooldowns[k] = Math.max(0, Math.min(3600, Math.round(+v)));
    i.value = twCfg().cmdCooldowns[k] != null ? twCfg().cmdCooldowns[k] : '';
    pushTwitchCfg();
  }));
  const on = (id, ev, fn) => $(id).addEventListener(ev, fn);
  on('twEnabled', 'change', e => { twCfg().enabled = e.target.checked; pushTwitchCfg(); });
  on('twChannel', 'change', e => { twCfg().channel = e.target.value.trim().replace(/^.*twitch\.tv\//i, '').replace(/^[#@]/, '').toLowerCase(); e.target.value = twCfg().channel; pushTwitchCfg(); });
  on('twBotName', 'input', e => { twCfg().botName = e.target.value.trim() || 'FlightBot'; pushTwitchCfg(); });
  on('twPrefix', 'change', e => { twCfg().prefixMessages = e.target.checked; pushTwitchCfg(); });
  on('twCooldown', 'input', e => { twCfg().cooldownSec = +e.target.value; $('twCooldownVal').textContent = e.target.value + ' s'; updateRangeFill(e.target); pushTwitchCfg(); });
  on('twReplyOverlay', 'change', e => { twCfg().replyOnOverlay = e.target.checked; pushTwitchCfg(); });
  on('twBetAutoOpen', 'change', e => { twCfg().bets.autoOpen = e.target.checked; pushTwitchCfg(); });
  on('twBetAutoLock', 'change', e => { twCfg().bets.autoLock = e.target.checked; pushTwitchCfg(); });
  on('twBetLockAgl', 'input', e => { twCfg().bets.lockAglFt = +e.target.value; $('twBetLockAglVal').textContent = e.target.value + ' ft'; updateRangeFill(e.target); pushTwitchCfg(); });
  on('twBetAnnounce', 'change', e => { twCfg().bets.announceInChat = e.target.checked; pushTwitchCfg(); });
  on('twBetPrediction', 'change', e => { twCfg().bets.prediction = e.target.checked; pushTwitchCfg(); });
  on('twAlertMetar', 'change', e => { twCfg().alerts.metar = e.target.checked; pushTwitchCfg(); });
  on('twAlertTaxi', 'change', e => { twCfg().alerts.taxiSpeed = e.target.checked; pushTwitchCfg(); });
  on('twAlertTaxiKt', 'input', e => { twCfg().alerts.taxiSpeedKt = +e.target.value; $('twAlertTaxiKtVal').textContent = e.target.value + ' kt'; updateRangeFill(e.target); pushTwitchCfg(); });
}
function renderTwitch(){
  const s = twState;
  if(!s || !$('twStatusText')) return;
  const st = s.status || {}, c = twCfg();
  const cf = s.cmdConflicts || {}, cfEl = $('twCmdConflicts');
  const cfList = Object.entries(cf).map(([n, keys]) => `!${n} (${keys.map(k => '!' + (TW_COMMANDS.find(x => x[0] === k) || [k, k])[1]).join(', ')})`).join(' · ');
  if(cfEl) cfEl.textContent = cfList ? `Même nom pour plusieurs commandes : ${cfList} — une seule y répondra.` : '';
  const pr = s.prediction || {}, prEl = $('twPredStatus');
  if(prEl){
    const PR = { active: 'Prédiction en cours sur Twitch', locked: 'Prédiction verrouillée — en attente du toucher', resolved: 'Prédiction terminée ✓', canceled: 'Prédiction annulée (points remboursés)' };
    prEl.className = 'status-msg' + (pr.state === 'error' ? ' err' : '');
    prEl.textContent = !c.bets.prediction ? '' : pr.state === 'error' ? pr.error : (PR[pr.state] || 'Prête : s\'ouvrira avec les paris d\'atterrissage');
  }
  const dot = $('twStatusDot');
  const label = !c.enabled ? 'Désactivé'
    : st.state === 'connected' ? (st.anonymous ? `Connecté au chat de #${st.channel} en lecture — réponses sur l'overlay Alertes` : `Connecté au chat de #${st.channel} en tant que ${st.login}`)
    : st.state === 'connecting' ? 'Connexion au chat…'
    : st.state === 'reconnecting' ? `Connexion perdue — nouvel essai dans ${st.retryInSec || '…'} s`
    : st.state === 'error' ? (st.error || 'Erreur de connexion')
    : (st.error || (c.channel ? 'Déconnecté' : 'Indique ta chaîne Twitch pour démarrer'));
  $('twStatusText').textContent = label;
  $('twStatusText').className = 'tw-status ' + (st.state === 'connected' && c.enabled ? 'ok' : st.state === 'error' ? 'err' : '');
  dot.style.background = c.enabled && st.state === 'connected' ? 'var(--phosphor)' : c.enabled ? 'var(--accent-vfr)' : 'var(--text-secondary)';
  dot.style.boxShadow = c.enabled && st.state === 'connected' ? '0 0 8px var(--phosphor)' : 'none';

  const a = s.auth || {};
  renderTwitchApp();
  $('twAccountBox').innerHTML = !c.clientId
    ? `<div class="tw-acc-row tw-locked"><span class="tw-avatar off">?</span><div><b>Lecture seule</b><div class="hint" style="margin:0;">Déclare d'abord ton application Twitch ci-dessus pour pouvoir connecter un compte.</div></div></div>`
    : a.loggedIn
    ? `<div class="tw-acc-row"><span class="tw-avatar">${esc((a.login || '?')[0].toUpperCase())}</span><div><b>${esc(a.login)}</b><div class="hint" style="margin:0;">Le bot répond dans le chat avec ce compte${c.prefixMessages ? `, sous la forme « [${esc(c.botName)}] … »` : ''}.</div></div><button class="btn small" onclick="FBv15.twitchLogout()">Déconnecter</button></div>`
    : `<div class="tw-acc-row"><span class="tw-avatar off">?</span><div><b>Lecture seule</b><div class="hint" style="margin:0;">Aucun compte connecté.</div></div><button class="btn small primary" onclick="FBv15.twitchLogin()">Connecter un compte</button></div>`;

  const b = s.bet || {};
  const stateLabel = { closed: 'Fermé', open: 'Ouvert', locked: 'Verrouillé — en attente du toucher', resolved: 'Terminé' }[b.state] || b.state;
  $('betState').textContent = stateLabel + (b.count ? ` · ${b.count} pronostic${b.count > 1 ? 's' : ''}` : '');
  $('betState').className = 'bet-state s-' + b.state;
  const r = b.result;
  $('betResult').classList.toggle('hidden', !r);
  if(r){
    $('betResult').innerHTML = `<div class="bet-actual">−${r.actual} <small>ft/min</small></div>
      <div class="bet-podium">${(r.podium || []).map((p, i) => `<div class="pod p${i+1}"><span class="pos">${['🥇','🥈','🥉'][i]}</span><b>${esc(p.name)}</b><span>${p.fpm} (±${p.diff})</span></div>`).join('') || '<div class="hint">Aucun pronostic.</div>'}</div>`;
  }
  const g = (b.guesses || []).slice().sort((x, y) => x.fpm - y.fpm);
  $('betGuesses').innerHTML = g.length ? `<div class="guess-strip">${g.map(x => `<span class="guess" title="${esc(x.name)}">${esc(x.name)} <b>${x.fpm}</b></span>`).join('')}</div>`
    : `<div class="hint">${b.state === 'open' ? 'Paris ouverts : en attente des pronostics du chat (!pari 180).' : "Les pronostics du chat (<code>!pari 180</code>) s'affichent ici pendant que les paris sont ouverts."}</div>`;

  const lb = s.leaderboard || [];
  const maxW = lb.length ? lb[0].wins : 1;
  $('betLeaderboard').innerHTML = lb.length ? lb.map((p, i) => `<div class="row${i === 0 ? ' top-rank' : ''}" style="--row-accent:#ffd166;">
      <span class="rank">${i + 1}</span><span class="name">${esc(p.name)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.round(100 * p.wins / maxW)}%"></div></div>
      <span class="count">${p.wins}<span class="pct">/${p.bets}</span></span></div>`).join('') : '<div class="empty">Personne n\'a encore gagné de pari.</div>';
  const kindIcon = { cmd: '💬', reply: '🤖', bet: '🎲', error: '⚠', info: 'ℹ' };
  $('twLog').innerHTML = (s.log || []).length ? s.log.map(l => `<div class="tw-log-row k-${esc(l.kind)}"><span class="t">${new Date(l.at).toLocaleTimeString(FBI18N.locale(), { hour:'2-digit', minute:'2-digit' })}</span><span>${kindIcon[l.kind] || ''}</span><span>${l.user ? '<b>' + esc(l.user) + '</b> ' : ''}${esc(l.text)}${l.kind === 'reply' && !l.inChat ? ' <i>(overlay)</i>' : ''}</span></div>`).join('') : '<div class="hint">Rien pour l\'instant. Tape <code>!fb</code> dans ton chat pour tester.</div>';
}
/* ---- Application Twitch propre à chaque utilisateur (Client ID) ---- */
let twAppEditing = false;
function renderTwitchApp(){
  const box = $('twAppBox');
  if(!box) return;
  const c = twCfg();
  if(c.clientId && !twAppEditing){
    box.innerHTML = `<div class="tw-app-ok"><span class="tw-app-ic">✓</span><div><b>Application déclarée</b><div class="hint" style="margin:0;">ID client <code>${esc(c.clientId.slice(0, 4) + '…' + c.clientId.slice(-4))}</code></div></div>
      <button class="btn small" onclick="FBv15.twitchAppEdit(true)">Modifier</button></div>`;
    return;
  }
  const handle = (c.channel || (db.userProfile && db.userProfile.twitchHandle) || 'tonpseudo').replace(/[^a-z0-9_]/gi, '');
  box.innerHTML = `<div class="tw-app-setup">
    <p class="hint" style="margin:0 0 10px;">Pour que le bot puisse parler dans ton chat, Twitch demande que chaque streamer déclare <b>sa propre application</b> (gratuit, 2 minutes, une seule fois). Elle reste à toi : FlightBrief n'utilise aucun identifiant commun.</p>
    <ol class="tw-steps">
      <li><span>Ouvre la console développeur de Twitch et connecte-toi avec ton compte.</span>
        <button class="btn small" onclick="window.api.openExternal('https://dev.twitch.tv/console/apps/create')">Ouvrir la console Twitch ↗</button>
        <div class="hint">Si Twitch le demande, active d'abord la double authentification sur ton compte.</div></li>
      <li><span>Remplis le formulaire « Enregistrer votre application » :</span>
        <div class="tw-form">
          <div><small>Nom</small><code>FlightBrief-${esc(handle)}</code><button class="tw-copy" onclick="FBv15.copyText('FlightBrief-${esc(handle)}', this)">Copier</button></div>
          <div><small>URL de redirection OAuth</small><code>http://localhost</code><button class="tw-copy" onclick="FBv15.copyText('http://localhost', this)">Copier</button></div>
          <div><small>Catégorie</small><b>Chat Bot</b></div>
          <div><small>Type de client</small><b class="tw-must">Public</b></div>
        </div>
        <div class="hint">Le nom doit être unique sur tout Twitch : garde ton pseudo dedans. « Public » est indispensable, c'est ce qui permet la connexion par code sans mot de passe.</div></li>
      <li><span>Clique sur « Créer », puis sur « Gérer » à côté de ton application, et copie l'<b>ID client</b> ici :</span>
        <div class="simbrief-row" style="margin-top:6px;">
          <input type="text" id="twClientIdInput" placeholder="ex : abcd1234efgh5678ijkl9012mnop34" value="${esc(c.clientId || '')}" spellcheck="false" autocomplete="off">
          <button class="btn small primary" id="twClientIdSave" onclick="FBv15.twitchSaveClientId()">Valider</button>
        </div>
        <div class="status-msg" id="twClientIdMsg"></div></li>
    </ol>
    ${c.clientId ? '<div class="btn-row"><button class="btn small" onclick="FBv15.twitchAppEdit(false)">Annuler</button><button class="btn small danger" onclick="FBv15.twitchClearClientId()">Retirer l\'application</button></div>' : ''}
  </div>`;
}
FBv15.copyText = async (txt, btn) => {
  await window.api.copyToClipboard(txt);
  if(btn){ const t = btn.textContent; btn.textContent = 'Copié ✓'; setTimeout(() => { btn.textContent = t; }, 1400); }
};
FBv15.twitchAppEdit = (on) => { twAppEditing = !!on; renderTwitchApp(); };
FBv15.twitchSaveClientId = async () => {
  const input = $('twClientIdInput'), msg = $('twClientIdMsg'), btn = $('twClientIdSave');
  const id = (input.value || '').trim().toLowerCase().replace(/\s+/g, '');
  input.value = id;
  msg.className = 'status-msg'; msg.textContent = 'Vérification auprès de Twitch…';
  btn.disabled = true;
  const r = window.twitch.checkClientId ? await window.twitch.checkClientId(id) : { ok: /^[a-z0-9]{30}$/.test(id) };
  btn.disabled = false;
  if(!r.ok){ msg.className = 'status-msg err'; msg.textContent = r.error || 'ID client refusé.'; return; }
  const changed = twCfg().clientId !== id;
  twCfg().clientId = id;
  twAppEditing = false;
  queueSaveDb();
  twState = await window.twitch.setConfig(twPayload());
  renderTwitch();
  const m = $('twLoginMsg');
  m.className = 'status-msg ok';
  m.textContent = changed ? 'Application Twitch enregistrée ✓ — tu peux maintenant connecter le compte qui parlera dans le chat.' : 'Application Twitch inchangée ✓';
};
FBv15.twitchClearClientId = async () => {
  if(!confirm('Retirer ton application Twitch ? Le compte connecté sera déconnecté et le bot repassera en lecture seule.')) return;
  twCfg().clientId = '';
  twAppEditing = false;
  queueSaveDb();
  twState = await window.twitch.setConfig(twPayload());
  renderTwitch();
};
FBv15.twitchLogin = async () => {
  const m = $('twLoginMsg'); m.className = 'status-msg'; m.textContent = 'Ouverture de Twitch…';
  const r = await window.twitch.startLogin();
  if(!r.ok){ m.className = 'status-msg err'; m.textContent = r.error; return; }
  m.textContent = '';
  $('twDeviceCode').textContent = r.userCode;
  $('twDeviceBox').classList.remove('hidden');
};
FBv15.twitchCopyCode = () => window.api.copyToClipboard($('twDeviceCode').textContent);
FBv15.twitchCancelLogin = async () => { await window.twitch.cancelLogin(); $('twDeviceBox').classList.add('hidden'); };
FBv15.twitchLogout = async () => { twState = await window.twitch.logout(); renderTwitch(); };
FBv15.twitchBet = async (action) => {
  if(action === 'reset-leaderboard' && !confirm('Remettre le classement des parieurs à zéro ?')) return;
  await window.twitch.bet(action);
  twState = await window.twitch.getState(); renderTwitch();
};
FBv15.twitchState = () => twState; // paris résolus : comptés dans les succès
function openTwitch(){ if(window.twitch) window.twitch.getState().then(s => { twState = s; renderTwitch(); }); }
async function initTwitch(){
  if(!window.twitch) return;
  bindTwitch();
  window.twitch.onState(s => { twState = s; renderTwitch(); });
  window.twitch.onLoginResult(r => {
    $('twDeviceBox').classList.add('hidden');
    const m = $('twLoginMsg');
    m.className = 'status-msg ' + (r.ok ? 'ok' : 'err');
    m.textContent = r.ok ? `Compte ${r.login} connecté ✓` : `Connexion annulée ou refusée (${r.error}).`;
  });
  twState = await window.twitch.setConfig(twPayload());
  renderTwitch();
}

Object.assign(FBv15, { initTwitch, openTwitch });
})();
