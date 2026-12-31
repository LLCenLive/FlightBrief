# Architecture

Electron, JavaScript sans bundler. Les scripts de `renderer/` se partagent les variables globales `db` et `state`, et sont chargés dans l'ordre de `renderer/index.html`.

- `main.js` : fenêtres, fichiers, IPC, réseau. `preload.js` : ce que l'interface a le droit d'appeler.
- `tracker.js` : machine à états du vol. `LivePhases` additionne les phases au fil de l'eau ; seuls les nouveaux points partent vers l'interface (`progressDelta`).
- `backups.js` : enregistrement et sauvegardes. Les trajets GPS restent côté principal ; l'interface envoie `{"$ref": clé}` à leur place. Une référence inconnue fait refuser l'enregistrement. Le format du fichier sur le disque n'a pas changé.
- `renderer/app/` : interface, un fichier par domaine, dans l'ordre de `renderer/index.html`.
  - Socle : `core` (cache DOM, debounce), `storage` (données, trajets), `shell` (titre, onglets), `start` (démarrage).
  - Préparation : `briefing`, `simbrief`, `weather`, `tools`. Vol : `track-map`, `eta`, `brief-map`, `atc`, `watch-reminder`. Après : `landing-card`, `replay`, `approach-3d`, `shots`.
  - Carnet : `logbook`, `hangar`, `career`, `tours`, `profile`, `globe`, `achievements`. Stream : `live-overlay`, `overlay-layout`, `alerts`, `twitch`.
  - Réglages : `theme`, `plane-icon`, `mobile-link`, `guide`, `updates`, `one-click-update`, `backups`.
  - `core` à `start` partagent leurs variables globales. De `ui-kit` à `plane-icon`, chaque fichier est fermé sur lui-même : il exporte par `Object.assign(FBv15, {…})` et importe par `const { … } = FBv15`, donc après le fichier qui exporte.
- `renderer/v15.js` démarre ces derniers. `v17.js` à `v26.js` et `ops-ui.js` : interface des versions suivantes.
- `renderer/flight-stage.js` décide de l'étape du vol (fonction pure) ; `stage-ui.js` remplit le bandeau et pose `data-stage` sur `#view-briefing`, que le CSS utilise pour montrer ou cacher les panneaux. Il gère aussi la mini-fenêtre (la même fenêtre, classe `mini` sur `body`) et le clavier dans les fenêtres.
- `renderer/long-haul.js` (événements à venir, réveil ; pur) et `watch-ui.js` (panneau, silence, son). L'état part vers la tablette, l'EFB et le Stream Deck par `deck:watch` ; ils répondent par l'action `watch-ack`. Réglages dans `db.longHaul`.
- `renderer/aircraft-profile.js` (règles, pures) et `aircraft-ui.js` : profil d'un avion, dans `db.hangar[].profile` (facultatif, sans migration). `FBAircraftUi.telemetry(t)` retire les états que l'add-on transmet mal : l'utiliser avant toute alerte fondée sur `t.sys`.
- `renderer/share.js` (formats, relecture, doublons, PIREP, chapitres, critères ; pur) et `share-ui.js`. Un fichier reçu peut venir de n'importe qui : `read()` ne garde que les champs connus, typés, sans HTML. Un nouveau champ texte dans `trackData` doit être ajouté à `TRACK_KEYS` et `TEXT_KEYS`, sinon il ne part pas. Défis dans `db.challenges` (facultatif, sans migration). Adresses locales et formats : `API-LOCALE.md`.
- `renderer/palette.js` (Ctrl+K) : la liste est lue dans la page à chaque ouverture (titres `h2`/`h3`, `label`, interrupteurs, boutons). Un nouveau panneau y apparaît tout seul. Seuls les boutons de `RUN` sont actionnés, jamais un bouton qui efface, publie ou écrit dans le chat ; les autres sont montrés.
- Unités : les données restent en lbs, ft, hPa et milles. L'écriture passe par `FBShared.fmtFuel`, `fmtLen`, `fmtPressure` et `fmtVisibility`, réglés par `db.units` (`setUnits`). Un changement émet `fb:units`, que les écrans déjà remplis écoutent. Dans les traductions, l'unité fait partie de la valeur (`Toucher à {0} du seuil`).
- Sous-titres du copilote (`v17.js`, `db.copilot.captions`) : affichés au début réel de la voix (`onstart`, ou lecture du WAV), retirés après sa fin. Sans voix installée, le texte s'affiche seul.
- `renderer/group.js` (heures, prochain point, retard ; pur) et `group-ui.js` : vol de groupe. `db.groups` et `db.groupLive` (facultatifs, sans migration). Aucun serveur : le fichier `.fbgroup` passe de main en main, les positions sont celles des amis VATSIM / IVAO (`fb:friends`). Même `gid` : version plus récente du même vol.
- `window-state.js` : place de la fenêtre ; taille d'interface et place sont dans `prefs.json`, hors du carnet.
- Calculs purs, testés sans interface : `fb-shared.js` (note, distances), `year-stats.js` (périodes, nouvelle année), `debrief.js` (approche), `flight-ops.js` (plan SimBrief, carburant, arrivée, entraînement ; interface dans `ops-ui.js`), `nav-log.js` (navigation VFR ; interface et bloc-notes dans `nav-ui.js`), `hangar-ui.js` (où est chaque avion ; calcul dans `fb-shared.js`), `discord-text.js` (messages), `copilot.js`.

## Fichiers générés, à ne pas modifier à la main

- `docs/app/` : `node scripts/build-web.js`, après tout changement dans `renderer/` ou `web/`.
- `docs/img/app-*.jpg` : `npm run site-shots`. Vraie appli, profil temporaire, carnet et vol de démonstration ; les données du pilote ne sont pas lues et la capture d'écran du PC est coupée. Internet nécessaire (fond de carte).
- `docs/img/demo-*.mp4` : `npm run site-video` (même script, ffmpeg dans le PATH). Cinq scènes de durée fixe ; `docs/img/demo-fr.vtt` suit ces durées, `build-docs.js` en tire les sous-titres anglais et espagnols.
- `docs/en/`, `docs/es/`, et la version affichée dans `docs/index.html` : `node scripts/build-docs.js`.

Un nouveau fichier à la racine utilisé par `main.js` doit être ajouté à `build.files` dans `package.json`.

## Tests sur GitHub

`.github/workflows/test.yml` lance `npm test` et `check-build` sous Windows et Linux : à chaque push sur `main`, à chaque pull request, et avant chaque build (`build.yml` l'appelle ; en cas d'échec, ni installeur ni Release). Les tests doivent donc passer sous Linux et sans Electron installé.

## Réglages ajoutés en 2.7

`statsPeriod`, `newYear`, `shotInfo`, `discord.templates`, `discord.saved`, `copilot.vapp`. Tous facultatifs : absents, l'appli garde son comportement par défaut. Aucune migration. `db.logbook` n'est jamais filtré sur place.
