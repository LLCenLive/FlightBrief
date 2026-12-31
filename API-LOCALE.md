# API locale et fichiers partagés

Pour écrire un overlay, un script ou un outil à côté de FlightBrief. Aucune clé, aucun compte. L'API répond seulement sur ton PC (`127.0.0.1`) et tant que l'appli est ouverte. Elle ne fait que lire.

Ces adresses sont celles des sources OBS. Elles acceptent les requêtes de n'importe quelle page ouverte dans un navigateur du même PC : n'écris rien de confidentiel dans les notes du briefing.

Champ absent ou `null` : donnée inconnue. De nouveaux champs peuvent apparaître ; ignore ceux que tu ne connais pas.

## `GET http://localhost:4813/api/state` : le briefing

`rules`, `callsign`, `dep`, `arr`, `depName`, `arrName`, `route`, `aircraft`, `altitude`, `duration`, `approach`, `weather`, `notes`, `theme`. Ce sont les textes du formulaire, tels quels.

## `GET http://localhost:4814/api/live-state` : le vol en cours

`telemetry` contient :

| Champ | Contenu |
|---|---|
| `callsign`, `dep`, `arr` | textes du briefing |
| `altFt`, `headingDeg`, `comFreqMhz` | altitude, cap, fréquence COM |
| `phase` | `taxi_out`, `liftoff`, `initial_climb`, `climb`, `cruise`, `descent`, `approach`, `final_approach`, `touchdown`, `taxi_in`. Juste après la connexion : `ground`, `airborne` ou `landed` |
| `distanceNm`, `remainingNm`, `progressPct` | parcouru, restant, avancement |
| `etaIso`, `etaMin` | arrivée estimée, en heure réelle |
| `todMin`, `todNm`, `todState` | début de descente ; `passed` une fois dépassé |

`config` décrit l'apparence de l'overlay et peut changer d'une version à l'autre. Une requête par seconde suffit.

## `GET http://localhost:4814/api/alerts?since=N` : les événements

Renvoie `lastId` et `events`, les événements des cinq dernières minutes dont l'`id` dépasse `N` (40 au plus). Premier appel avec `since=0`, puis avec le dernier `lastId` reçu. Si `lastId` diminue, l'appli a redémarré : repars de 0.

Chaque événement a `id`, `ts` (millisecondes), `type`, et selon le cas `title`, `text`, `data`.

| `type` | Quand | Condition |
|---|---|---|
| `landing` | au toucher ; `data` : `fpm`, `gForce`, `bounces`, `score`, `letter`, `partial`, `icao`, `zone`, vent | alertes d'atterrissage activées |
| `achievement` | succès ou nouveau rang | alertes de succès activées |
| `bet-open`, `bet-locked`, `bet-result` | paris du chat | bot Twitch |
| `chat-answer` | réponse du bot | bot Twitch |
| `cabin-…` | passagers, survols, quiz, carte postale | « À bord » |

```js
let last = 0;
setInterval(async () => {
  const r = await (await fetch('http://localhost:4814/api/alerts?since=' + last)).json();
  if (r.lastId < last) { last = 0; return; }
  last = r.lastId;
  r.events.filter(e => e.type === 'landing').forEach(e => console.log(e.data.fpm, e.data.letter));
}, 1000);
```

## Autres adresses

- `GET http://localhost:4814/api/ping` : l'appli est-elle ouverte ?
- `GET http://localhost:4814/api/cabin` : passagers du chat à bord.
- `/api/deck/…`, `/api/efb/…` et le port 4816 (téléphone) demandent un code d'appairage et ne sont pas documentés : ils changent sans prévenir.

## Fichiers partagés

Deux fichiers JSON en UTF-8, lisibles dans un éditeur de texte. Un fichier d'une `version` inconnue est refusé.

**Vol de groupe, `.fbgroup`**

`{ "format": "flightbrief-group", "version": 1, "group": { gid, name, aircraft, note, stops, pilots } }`. `stops` : 2 à 12 points `{ name, icao, lat, lon, at }`, `icao` vide pour un rendez-vous en vol, `at` en millisecondes UTC ou `null`. `pilots` : `{ network: "vatsim" | "ivao", id, label }`, seulement ceux que l'organisateur a cochés.

**Défi, `.fbchallenge`**

```json
{
  "format": "flightbrief-challenge", "version": 1,
  "challenge": {
    "name": "Innsbruck par vent du sud", "dep": "LOWW", "arr": "LOWI", "rwy": "26",
    "aircraft": "A320", "note": "Vent réel conseillé",
    "goals": { "fpm": 250, "distFt": 2500, "offFt": 20 }
  }
}
```

Seul `arr` est obligatoire. `goals` : taux au toucher, distance du seuil et écart à l'axe, au plus. L'avion est une proposition, il n'est pas vérifié.

**Vol, `.fbflight`** : `{ "format": "flightbrief-flight", "version": 1, "flight": {…}, "photos": [{ "ts", "dataUrl" }] }`. `flight` reprend une entrée du carnet et sa trace. L'indicatif et les remarques sont vides si le pilote ne les a pas joints. Les champs acceptés sont listés dans `renderer/share.js`.
