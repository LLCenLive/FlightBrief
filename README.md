# FlightBrief

FlightBrief est une application Windows (avec un compagnon mobile consultable hors ligne) pour les créateurs de contenu et streamers de simulation aérienne. Elle affiche un briefing de vol clair et personnalisable, tient un logbook, suit une progression de carrière (compagnie virtuelle, IVAO, VATSIM), suit un vol en direct via SimConnect, et expose le tout comme **sources navigateur OBS** en local — sans dépendre d'un fichier ouvert manuellement dans un onglet.

## Fonctionnalités

- **Briefing de vol** : indicatif, aéroports départ/arrivée, route, appareil, altitude, durée, météo, notes — avec bascule **VFR / IFR**. Import SimBrief automatique, connexion au simulateur et suivi de vol en direct (carte, télémétrie, rapport de phases détaillé) directement sur la même page.
- **Import SimBrief** : récupère automatiquement ton dernier plan de vol via ton pseudo SimBrief.
- **Logbook** : historique des vols, statut PIREP, lien avec une carrière, et pour les vols trackés : relecture complète sur carte (trajet coloré par phase), profil altitude/vitesse, table de phases détaillée (roulage, montée initiale, croisière, descente, approche finale) et schéma de la zone de toucher des roues sur la piste (distance au seuil, écart latéral, taux de descente).
- **Carrière** : compagnies virtuelles, IVAO, VATSIM — grades, heures requises, progression automatique. Pour IVAO, création de **Tours** affichés en timeline horizontale (étapes OACI reliées, cochables directement sur la carte), modifiables à tout moment, avec une petite animation à la complétion.
- **Suivi de vol (SimConnect)** : connexion directe à MSFS pour récupérer la télémétrie en direct (position, altitude, vitesses, cap, vario, fréquence radio active), affichage sur une carte interactive, phases de vol calculées en direct au fil du vol, et détection automatique décollage/atterrissage/fin de vol pour pré-remplir le logbook.
- **Outil Live** : la carte de briefing destinée à OBS (aperçu + lien source), et un **overlay Twitch de télémétrie entièrement personnalisable** (indicatif, trajet, phase, altitude, cap, fréquence radio, distance, progression) — champs à cocher, libellés renommables, couleurs, police, disposition (barre / bloc / cartes), bordure, ombre, flou, tout est configurable, avec aperçu en direct dans l'app.
- **Trois sources OBS locales** : `http://localhost:4813/obs` (carte de briefing), `http://localhost:4814/live` (overlay de télémétrie live) et `http://localhost:4814/alerts` (alertes : carte d'atterrissage, paris, succès, réponses du bot) — chacune à coller une fois dans OBS (Source → Navigateur → URL).
- **API locale et fichiers partagés** : adresses, événements et formats décrits dans [API-LOCALE.md](API-LOCALE.md).
- **Bot Twitch (v1.5)** : commandes `!eta`, `!route`, `!metar`, `!avion`, `!alt`, `!landing`, `!top`, `!fb` et **paris d'atterrissage** (`!pari 180`) avec classement. Lecture du chat sans compte ; pour que le bot réponde dans le chat, connexion d'un compte Twitch par code (Device Code Flow), jeton chiffré localement.
- **Atterrissage précis (v1.5)** : vitesse verticale exacte à l'impact (`PLANE TOUCHDOWN NORMAL VELOCITY`), facteur G, vent et vent traversier sur la piste identifiée, note de A+ à F ; **approche finale rejouée en 3D** face au plan de 3°.
- **TOD / ETA en direct (v1.5)** le long de la route de l'OFP SimBrief, **ATC VATSIM + IVAO sur la carte** du Briefing (secteurs, approches, badges d'aéroport), **succès**, **sauvegardes automatiques** (7 jours) et **mise à jour en un clic**.
- **Profil** : identité pilote (prénom, réseau, VID VATSIM/IVAO, pseudo Twitch, aéroport de base) et tableau de bord de statistiques calculées à partir du logbook (heures totales, distance, répartition VFR/IFR, appareils et aéroports les plus fréquentés, heures par carrière).
- **Accueil & visite guidée** : au premier lancement, une courte modale demande quelques infos de profil (facultatives), puis propose une visite guidée de l'application — rejouable à tout moment depuis l'onglet Profil.
- **Réglages** : couleurs, polices (15+ préchargées), rayon des angles, halo lumineux, bordure/ombre/fond transparent, alignement, disposition des cases, texte de marque, visibilité des sections — avec thèmes prédéfinis, dont un calé sur une identité visuelle bleu/nuit.
- **Fenêtre sans cadre** : barre de titre intégrée à l'interface (drag, réduire/agrandir/fermer), navigation figée au défilement, cohérente avec le thème.
- **Langues (v1.7)** : français, anglais et espagnol — interface, overlays OBS, appli mobile, carnet public, messages et commandes du bot, page de téléchargement. Choix dans l'onglet **Profil**.
- **En vol (v1.7)** : copilote vocal à activer, par catégorie (décollage, montée, approche stabilisée, minimums, radiosonde, alertes façon GPWS, annonces cabine, point de situation), EFB sur téléphone/tablette (carte avec l'ATC VATSIM/IVAO, OFP, cartes d'aéroport).
- **Préparer & collectionner (v1.7)** : « Où voler aujourd'hui ? » (destinations selon le temps dispo, l'avion, la météo réelle, l'ATC en ligne, les events VATSIM et les terrains préférés), liens vers les cartes d'aéroport, gratte-pays, défis aéroports, Flight Wrapped, import d'historique CSV (Little Navmap, Volanta, tableurs).
- **Stream Deck (v1.7)** : plugin (touches + molettes du Stream Deck +) installé d'un clic depuis Profil → Stream Deck, appairé par un code local.
- **Pas de live ?** Profil → « Je fais des lives » : désactivé, les onglets Outil Live, Twitch et À bord disparaissent.
- **Prédictions Twitch (v1.7)** : en plus de `!pari`, le chat mise ses points de chaîne sur une tranche de taux de toucher (chaîne Affiliée ou Partenaire, compte de la chaîne connecté dans l'onglet À bord).
- **Version 2.1** : events VATSIM et IVAO (liste et fiche dans Outils, terrains en surbrillance sur la carte du Briefing), Carrière repensée (bouton « + », tours avec prochaine étape et validation automatique), assiette et angle de crabe au toucher, PFD dans l'approche 3D, import de l'historique VATSIM / IVAO et export CSV du logbook, couleurs et ATC pour les amis sur la carte.
- **Stockage local** : toutes les données (logbook, carrières, thème, overlay live, profil) sont enregistrées dans un fichier JSON sur ta machine (dossier de données utilisateur de l'application), pas dans le cloud.

## Installation (utilisateurs)

Télécharge **un seul fichier**, `FlightBrief-Setup-<version>.exe`, depuis la [page de téléchargement](https://llcenlive.github.io/FlightBrief/) ou la page [Releases](../../releases), puis double-clique dessus : l'installation se fait en un clic (raccourci sur le Bureau, tes données sont conservées lors des mises à jour). L'installeur n'étant pas signé, Windows SmartScreen peut demander de cliquer sur « Informations complémentaires → Exécuter quand même ».

## Développement

Prérequis : [Node.js](https://nodejs.org/) 18+.

```bash
npm install
npm start
```

L'application s'ouvre dans une fenêtre. Les deux sources OBS sont disponibles sur `http://localhost:4813/obs` (briefing) et `http://localhost:4814/live` (overlay live) dès que l'app est lancée.

### Suivi de vol (SimConnect)

Depuis l'onglet **Briefing**, le bouton « Connecter au simulateur » se connecte à Microsoft Flight Simulator via `node-simconnect` (aucun logiciel tiers requis). MSFS doit être lancé, avec un vol chargé, avant de cliquer dessus. La carte utilise les tuiles OpenStreetMap et la bibliothèque Leaflet chargées en ligne (connexion Internet nécessaire pour l'affichage cartographique).

## Générer les installeurs

```bash
# Régénère les icônes (ico/icns/png) à partir de build/icon.png si tu la remplaces
npm run icons

# Génère l'installeur pour ta plateforme actuelle
npm run dist

# Ou cible une plateforme précise
npm run dist:win
npm run dist:mac
npm run dist:linux
```

Les installeurs sont produits dans `dist/`. Note : la génération d'un installeur macOS (`.dmg`) signé nécessite d'être lancée sur macOS ; sans machine Apple, tu peux tout de même construire les versions Windows et Linux depuis n'importe quel OS pris en charge par `electron-builder`. Le dépôt inclut aussi un workflow GitHub Actions (`.github/workflows/build.yml`) qui construit l'installeur Windows et attache uniquement ce `.exe` à une Release dès qu'un tag `v*` est poussé — voir plus bas.

## Structure du projet

```
main.js                processus principal Electron (fenêtre sans cadre, stockage disque, serveurs OBS, SimConnect, bot Twitch, mises à jour)
backups.js             écriture atomique du fichier de données + sauvegardes quotidiennes (7 gardées) + restauration
twitch.js              chat Twitch (IRC TLS), connexion par code (Device Code Flow), commandes et paris d'atterrissage
atc.js                 contrôleurs en ligne VATSIM (data.vatsim.net + secteurs VATSpy, gardés 7 jours) et IVAO (whazzup v2)
preload.js              pont sécurisé entre le processus principal et l'interface (stockage, fenêtre, tracker)
server.js               deux petits serveurs HTTP locaux : briefing (/obs, /api/state) et overlay live (/live, /api/live-state)
tracker.js               connexion SimConnect + machine à états de suivi de vol + segmentation des phases (fin de vol et en direct) + recherche d'aéroport le plus proche
cabin.js                « À bord » (v1.7) : passagers du chat, miles, statuts, passeport, correspondances, survols, vue du hublot, quiz
cabin-geo.js            villes du monde hors ligne (!maville, ville et pays survolés)
public-logbook.js       export du carnet de vol public (site statique pour GitHub Pages)
predictions.js          prédictions Twitch (points de chaîne) calées sur les paris d'atterrissage
suggest.js              « Où voler aujourd'hui ? » (destinations selon temps, avion, pistes, ATC, events, favoris)
zip.js                  archive zip minimale (fichier .streamDeckPlugin)
streamdeck/             plugin Stream Deck (com.flightbrief.deck.sdPlugin) ; icônes : node scripts/build-streamdeck-icons.js
renderer/
  index.html             interface principale (titlebar, Briefing, Logbook, Carrière, Outil Live, Outils, Réglages, Profil)
  app/                   interface principale, un fichier par domaine (briefing, logbook, hangar, carte, ATC, captures, Twitch…)
  styles.css             styles de l'interface principale
  v15.js                 démarrage des fichiers de app/ qui partagent FBv15
  alerts-overlay.html    page servie à OBS pour les alertes (/alerts)
  obs.html                page servie à OBS pour la carte de briefing, mise à jour en direct par polling
  live-overlay.html       page servie à OBS pour l'overlay de télémétrie live, mise à jour en direct par polling
  data/airports.json      aéroports (grands + moyens, ICAO/nom/lat/lon) pour le rapprochement auto au décollage/atterrissage
  data/runways.json       pistes par aéroport, pour le calcul de la zone de toucher des roues
  data/cities.json        villes (GeoNames, CC BY 4.0) : communes de plus de 1 000 hab. des pays francophones, villes de plus de 15 000 hab. ailleurs
  cabin-ui.js             onglet « À bord », titre du stream, carte postale (canvas)
  copilot.js              copilote vocal : moteur d'annonces (testé), sans synthèse vocale
  v17.js                  copilote vocal (voix, réglages), « Où voler aujourd'hui ? », gratte-pays, défis, Flight Wrapped, import, Stream Deck
  logimport.js            lecture des CSV d'historique (colonnes, dates, durées)
  i18n.js                 traduction à la volée de tout texte affiché (pages et messages du bot)
  i18n/translations.js    dictionnaire FR | EN | ES (une ligne par texte, séparée par des tabulations)
  cabin-overlay.html      page servie à OBS pour le manifeste des passagers (/cabin)
  public-logbook/         modèle du carnet de vol public (HTML/CSS/JS, aucune ressource externe)
  vendor/three, vendor/leaflet   Three.js 0.128 et Leaflet 1.9.4 embarqués (plus de CDN au démarrage)
build/
  icon.png / icon.ico / icon.icns   icônes de l'application
docs/
  index.html             page de téléchargement statique (GitHub Pages) — voir CONTRIBUTING.md
  fonctionnalites.html   liste complète des fonctionnalités (simmers et streamers)
  site.css               styles communs ; en/ et es/ générés par node scripts/build-docs.js
```

## Où sont stockées mes données ?

Dans un fichier `flightbrief-data.json`, dans le dossier de données de l'application propre à ton système d'exploitation (visible dans l'onglet **Réglages** de l'application). Sauvegarde ce fichier si tu changes de machine.

## Partager le projet sur GitHub

Voir le guide pas-à-pas dans [CONTRIBUTING.md](CONTRIBUTING.md) pour publier ce dépôt et distribuer des installeurs à tes amis via les Releases GitHub.

## Licence

MIT — voir [LICENSE](LICENSE).


## Mise à jour en un clic (v1.5) — à faire à chaque release

L'appli installée lit **`latest.yml`** dans la Release GitHub pour savoir quoi télécharger. Après `npm run dist:win`, publie donc dans la Release (tag `vX.Y.Z`) **les trois fichiers** du dossier `dist/` :

- `FlightBrief-Setup-X.Y.Z.exe`
- `FlightBrief-Setup-X.Y.Z.exe.blockmap`
- `latest.yml`

Sans `latest.yml`, l'appli propose simplement d'ouvrir la page de téléchargement, comme avant. Le workflow GitHub Actions joint ces fichiers automatiquement.

Page de téléchargement en anglais et en espagnol : le badge « New » et le « What's new » traduisent les notes de version (`RELEASE_NOTES_vX.Y.Z.md`) ligne à ligne. Lance `node scripts/build-docs.js` : il liste les lignes des dernières notes sans traduction, à ajouter dans `docs/translations.js`. Sans elles, le badge annonce quand même la bonne version et renvoie vers la Release.

## Bot Twitch : application propre à chaque utilisateur

FlightBrief n'embarque **aucun Client ID** : chaque streamer déclare sa propre application Twitch, depuis l'onglet **Twitch → Ton application Twitch** (assistant pas à pas) :

1. https://dev.twitch.tv/console/apps/create (double authentification Twitch requise).
2. Nom unique (ex. `FlightBrief-tonpseudo`) · URL de redirection OAuth : `http://localhost` · Catégorie : `Chat Bot` · **Type de client : Public**.
3. Copier l'« ID client » dans l'appli → « Valider » : FlightBrief vérifie l'ID auprès de Twitch avant de l'enregistrer.

L'ID est enregistré localement avec le jeton du compte connecté (chiffré). Changer d'application déconnecte le compte lié à l'ancienne. Sans application déclarée, le bot reste utilisable en lecture seule (réponses affichées sur l'overlay Alertes).

## Crédits des données

Aéroports et pistes : [OurAirports](https://ourairports.com/data/) (domaine public). Côtes : [Natural Earth](https://www.naturalearthdata.com/) (domaine public). Villes : [GeoNames](https://www.geonames.org/) (CC BY 4.0).

## Traductions (anglais, espagnol)

Le code reste écrit en français ; les textes affichés sont traduits à la volée par `renderer/i18n.js`, à partir de `renderer/i18n/translations.js` (3 colonnes : FR, EN, ES ; `{0}`, `{1}`… pour les parties variables).

```bash
# Textes de l'appli encore sans traduction (après avoir ajouté ou modifié des textes)
node scripts/i18n-extract.js

# Régénère la page de téléchargement en anglais et en espagnol (docs/en, docs/es)
node scripts/build-docs.js

# Tests (lancés aussi par GitHub à chaque push sur main et avant chaque build)
npm test
```
