# À faire

## Lots

- [x] 1 Audit et mesures de référence
- [x] 2 Performances (reste : PC modeste, OBS et simulateur ouverts)
- [x] 3 Messages Discord
- [x] 4 Nouvelle année et périodes
- [x] 5 Tracker et notation
- [x] 6 Découpage du code : `app.js` et `v15.js` séparés en 36 fichiers dans `renderer/app/`, sans changement de comportement ; `main.js` et `v17.js` à `v23.js` laissés entiers
- [x] 7 Coach et entraînement
- [x] 8 Opérationnel : contrôle du plan, prévu / réalisé, arrivée, déroutement, continuité du hangar, veille long-courrier et profils d'avion faits
- [x] 9 VFR et aviation générale (hors relief et espaces aériens : aucune source de données retenue)
- [x] 10 Interface : Briefing selon l'étape du vol, mini-fenêtre, taille, clavier, contrastes, EFB de nuit, recherche de commande, unités indépendantes de la langue, sous-titres des appels, mini-fenêtre depuis le Stream Deck
- [x] 10 bis Partage : vol en fichier, PIREP à copier, chapitres vidéo, défis, API locale documentée, vol de groupe
- [x] 11 Page de téléchargement : vraies captures, vidéo de 45 s, entrées par usage
- [ ] 12 Validation réelle et publication

## Prochaines tâches

| Priorité | Tâche | Dépend de | Validé quand | Fichiers |
|---|---|---|---|---|
| P1 | Voir passer les tests automatiques sur GitHub (écrits, jamais lancés là-bas) | Premier push | Vert sous Windows et Linux | `.github/workflows` |
| P2 | Plan de 3° et axe dans l'annonce à 1 000 ft | Essais réels | Critère inconnu = « Mille pieds » | `renderer/copilot.js` |
| P3 | Route VFR sur la tablette et l'EFB | | Mêmes repères que sur le PC | `main.js`, `renderer/mobile/` |

## Protocole d'essai manuel

**31/12/2026 : essais du créateur sur la 2.7.0 installée, tous réussis** (sortie validée). Le détail ligne par ligne n'a pas été noté : les cases restent à cocher par le créateur. Exporter ses données avant de commencer.

- [ ] **MSFS 2020 et 2024** : un vol complet ; deux touch-and-go puis un complet (3 touchers, 0 rebond) ; une remise de gaz ; une pause de 10 min (non comptée) ; accélération ×4.
- [ ] **Liaison** : fermer puis rouvrir le simulateur en vol, reprise en moins de 30 min.
- [ ] **X-Plane 11 et 12** : les mêmes essais.
- [ ] **Suivi du plan** : vol SimBrief en kg puis en lbs, carburant et temps comparés à l'OFP ; ravitaillement en vol ; déroutement vérifié sur l'EFB, l'overlay et le chat.
- [ ] **Navigation VFR** : un vol avec trois repères puis une boucle ; le prochain repère change au bon moment ; caps comparés à Little Navmap ; impression papier.
- [ ] **Bloc-notes** : page manuscrite sur une vraie tablette, au doigt et au stylet, avec rotation d'écran.
- [ ] **Veille long-courrier** : vol de plus de 2 h avec un changement de niveau ; réveil à l'heure, changement annoncé au bon point (sinon, décalage d'un point dans la lecture du navlog SimBrief) ; ×4 : heures réelles justes ; couper le pilote automatique, puis fermer le simulateur ; heure UTC identique au cockpit, sous MSFS et X-Plane.
- [ ] **Réponse à distance** : « Je suis là » depuis la tablette, l'EFB de MSFS 2024 et la touche Infos du Stream Deck (plugin à réinstaller).
- [ ] **Profil d'avion** : avec un add-on qui parle (Fenix, PMDG…), cocher ses annonces et vérifier qu'aucune n'est dite deux fois ; noter les états mal transmis (train, volets, pilote automatique) ; changer d'avion et vérifier la vitesse d'approche.
- [ ] **Mini-fenêtre** : visible au-dessus de MSFS et de X-Plane en plein écran fenêtré, sur chaque écran, à 100, 125 et 150 % ; « Agrandir » rend la fenêtre à sa place. Un plein écran exclusif la cache.
- [ ] **Étapes du Briefing** : un vol réel complet, touch-and-go compris ; le bandeau passe par les six étapes sans revenir en arrière.
- [ ] **Mode nuit de l'EFB** : lisible dans un cockpit de nuit, sur tablette et dans la tablette de MSFS 2024.
- [ ] **Continuité du hangar** : finir un vol au parking, moteurs coupés ; terrain, poste et carburant corrects dans la fiche de l'avion, sous MSFS et X-Plane.
- [ ] **Partage** : envoyer un vol avec photos à un autre PC et l'ouvrir ; comparer trace, toucher et rejeu 3D ; relever un défi reçu, réussi puis manqué.
- [ ] **Chapitres** : entrer le temps du décollage lu dans une vraie vidéo, coller le texte sur YouTube, vérifier que chaque chapitre tombe juste, remise de gaz comprise.
- [ ] **Entraînement** : deux touch-and-go et un complet sur la même piste donnent 3/3.
- [ ] **Copilote** : vitesse d'approche réglée, puis vide (« Mille pieds » attendu). Avec les sous-titres : texte et voix ensemble en courte finale, et bande visible dans la mini-fenêtre.
- [ ] **Discord** : capture et carte dans un salon de test, à la main puis en automatique.
- [ ] **OBS** : les trois sources pendant un vol, sans saccade.
- [ ] **Twitch** : paris ouverts, remise de gaz, puis résultat au toucher.
- [ ] **Stream Deck, téléphone, EFB de MSFS 2024** : affichage et actions pendant un vol. Touche « Mini-fenêtre » (plugin réinstallé) : simulateur au premier plan, FlightBrief ouvert puis réduit ; le simulateur garde le clavier.
- [ ] **Vol de groupe** : fichier ouvert sur un autre PC (autre fuseau si possible), deux pilotes connectés à VATSIM ou IVAO ; distances, heures et passage au point suivant après une attente en vol et après une escale.
- [ ] **Nouvelle année** : passer minuit appli ouverte, en vol puis au sol.
- [ ] **Mise à jour** : installer la 2.7 sur une 2.5 avec un vrai carnet, vérifier vols et trajets, puis restaurer une sauvegarde.

## Publier la 2.7.0

1. Version déjà à `2.7.0` dans `package.json` et `package-lock.json` ; ajuster la date dans `renderer/changelog.js`.
2. Si l'interface a changé, `npm run site-shots` (captures) et `npm run site-video` (vidéo, ffmpeg nécessaire), puis tout regarder. Puis `node scripts/build-docs.js`, `node scripts/build-web.js`, `npm test`, `node scripts/check-build.js`.
3. Commit, push, attendre l'action « Tests » au vert, puis pousser le tag `v2.7.0` (posé en local ; le déplacer s'il y a eu un commit depuis). Le tag relance les tests ; s'ils passent, il construit et publie.

Pousser `docs/` met aussi à jour la version web, avant même la sortie de l'appli.
