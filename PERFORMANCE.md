# Performances

Mesures faites sur le PC du créateur (écran 144 Hz), avec une copie de ses données : 434 vols, 53 Mo. Référence : 2.5.0. Elles ne disent rien d'un autre PC, sauf la ligne « processeur ralenti ».

| Mesure (médiane) | 2.5.0 | 2.6 |
|---|---|---|
| Appli prête | 7 927 ms | 1 553 ms |
| Enregistrement, interface bloquée | 2 087 ms | 9 ms |
| Import SimBrief, premier retour visible | 4 825 ms | 0,6 ms |
| Import SimBrief, champs remplis | 4 825 ms | 6,4 ms |
| Ouverture du Logbook | 142 ms | 42 ms |
| Mémoire JavaScript | 65 Mo | 22 Mo |
| Vol de 12 h : processeur du tracker | 171 s | 0,24 s |
| Vol de 12 h : données envoyées à l'interface | 5 102 Mo | 7,1 Mo |

L'import est mesuré avec une réponse SimBrief enregistrée : le temps du réseau s'y ajoute. L'écriture sur le disque continue en arrière-plan après l'enregistrement.

## Carte (2.6 seulement, pas de mesure de la 2.5.0)

| Scénario | Images/s | Processeur ralenti 4 fois |
|---|---|---|
| Déplacement | 137 | 67 |
| Déplacement, trace de 12 h (14 400 points) | 76 | 60 |
| Zoom | 120 | 60 (pire image : 90 ms) |

Aucun gain n'est revendiqué sur la carte, faute de point de comparaison.

## Refaire les mesures

`node scripts/bench.js` rejoue un vol de 12 h dans le tracker. Les autres mesures ont été faites en pilotant l'appli avec un profil jetable ; ces scripts ne sont pas dans le dépôt.

## Pas mesuré

PC modeste réel, simulateur et OBS ouverts en même temps, 1 000 vols, fuite de mémoire sur plusieurs heures.
