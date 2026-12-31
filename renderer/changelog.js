/* =========================================================
   FlightBrief — journal des nouveautés (affiché dans l'appli)
   ---------------------------------------------------------
   Une entrée par version, la plus récente EN PREMIER. À chaque release :
   ajoute une entrée ici avant de lancer `npm run dist:win`. Au premier lancement
   après une mise à jour, l'appli affiche toutes les entrées comprises entre la
   version précédemment utilisée (exclue) et la version installée (incluse).
   Types de lignes : 'new' (nouveauté), 'improved' (amélioration), 'fix' (correctif).
   ========================================================= */
window.FB_CHANGELOG = [
  {
    version: '2.7.0',
    date: '2027-01-01',
    title: "Nouvelle année, débrief d'approche, messages Discord et appli bien plus rapide",
    items: [
      ['new', "Nouvelle année : au premier lancement de l'année, une fenêtre présente ton bilan et te propose de repartir sur une nouvelle année, sans rien effacer."],
      ['new', "Profil par période : cette année, l'année précédente, depuis toujours ou des dates au choix, et comparaison entre deux années."],
      ['new', "Débrief de l'approche : un point fort, un écart à travailler avec le rejeu 3D au bon moment, un conseil, et tes approches précédentes sur la même piste (Logbook → Trajet)."],
      ['new', "Messages Discord : écris le texte de tes publications avec aperçu, variables et modèles ; une donnée absente n'est jamais publiée."],
      ['new', "Remises de gaz et touch-and-go : chaque toucher et chaque remise de gaz est noté dans le vol."],
      ['new', "Suivi du plan SimBrief : avant le départ, les écarts avec le simulateur (avion, position, carburant) ; en vol, carburant et temps par rapport au plan."],
      ['new', "Fiche arrivée : météo du moment, calage, pistes face au vent, minimums, vitesse d'approche et tes notes pour le terrain, avec une alerte réglable avant la descente."],
      ['new', "Déroutement en un geste depuis le Briefing : distance et arrivée recalculées, destination prévue gardée dans le PIREP."],
      ['new', "Entraînement : trois atterrissages sur la même piste et leur régularité (Outils, ou depuis un débrief)."],
      ['new', "Rebonds, touchers et remises de gaz se corrigent à la main dans Logbook → Trajet, avec retour possible aux mesures."],
      ['new', "Journal de navigation VFR : pose tes repères sur la carte ; caps, distances, temps et carburant se calculent avec le vent, et le journal s'imprime."],
      ['new', "Bloc-notes ATC dans le Briefing, et une page à écrire au doigt ou au stylet sur tablette."],
      ['new', "Continuité du hangar : chaque avion garde le terrain, le poste et le carburant de son dernier vol, et le Briefing propose d'en repartir."],
      ['new', "Le Briefing suit ton vol : préparation, départ, en vol, approche, arrivée, débriefing. L'action utile et les chiffres du moment restent en haut, avec « Vol libre » pour partir sans plan et l'étape suivante de ton tour."],
      ['new', "Mini-fenêtre au-dessus du simulateur, avec trois mesures au choix."],
      ['new', "Veille long-courrier : le copilote se tait, et un réveil te rappelle avant la descente ou un changement de niveau, si le pilote automatique se coupe ou si la liaison se perd. Tu réponds depuis le PC, la tablette ou le Stream Deck."],
      ['new', "Profil par avion dans le Hangar : unités de carburant, vitesse d'approche, immatriculation, et les annonces que ton add-on fait déjà, pour que le copilote ne les répète pas."],
      ['new', "Partager un vol : trace, phases, toucher et photos choisies dans un seul fichier, à rouvrir dans FlightBrief avec un aperçu et la détection des doublons ; l'indicatif et les remarques ne partent que si tu les joins."],
      ['new', "PIREP à copier et chapitres YouTube tirés du vol, calés sur ta vidéo, avec un conducteur de montage."],
      ['new', "Défis à partager : un petit fichier avec trajet, avion proposé et critères, comparés à tes atterrissages (Outils, ou depuis un vol)."],
      ['new', "Recherche de commande : Ctrl+K ouvre une recherche qui mène à un panneau, à un réglage ou lance une action courante, au clavier."],
      ['new', "Unités au choix, quelle que soit la langue : kg ou lbs, pieds ou mètres pour les pistes, hPa ou inHg, milles ou kilomètres de visibilité."],
      ['new', "Sous-titres du copilote : chaque annonce peut s'afficher pendant qu'il la dit, aussi dans la mini-fenêtre."],
      ['new', "Stream Deck : une touche affiche ou retire la mini-fenêtre, même quand FlightBrief est réduit (réinstalle le plugin pour l'avoir)."],
      ['new', "Vol de groupe : prépare étapes et rendez-vous, envoie le fichier, et vois en vol la distance et l'heure d'arrivée de chaque ami connecté."],
      ['improved', "Heure d'arrivée juste en temps accéléré, et un déroutement en cours se reprend si l'appli redémarre."],
      ['improved', "Taille de l'interface réglable de 90 à 150 %, textes secondaires plus lisibles, navigation au clavier dans toutes les fenêtres, mode nuit sur tablette."],
      ['improved', "La fenêtre rouvre à sa place, sur le bon écran. Le logbook montre l'historique en premier, et « Admin » s'appelle maintenant « Réglages »."],
      ['improved', "Rapidité : démarrage, enregistrement et import SimBrief nettement plus rapides avec un gros logbook, long-courriers compris."],
      ['improved', "Import SimBrief : annulable, avec un message clair en cas de problème, et ton briefing précédent se récupère d'un clic."],
      ['improved', "Note d'atterrissage : elle tient compte de la longueur de la piste, sépare douceur et précision, et signale les notes partielles (elles ne comptent plus dans le record)."],
      ['fix', "Liaison perdue avec le simulateur : le vol est gardé 30 minutes et reprend tout seul si le simulateur revient."],
      ['fix', "Changer de langue en vol : le suivi et le tracé restent affichés, et le vol n'est plus proposé comme interrompu."],
      ['fix', "Après le toucher : le suivi reste affiché « en cours » jusqu'au parking, au lieu d'attendre un décollage."],
      ['fix', "Durée du vol : les pauses du simulateur ne sont plus comptées."],
      ['fix', "Visite guidée : le choix du simulateur (MSFS ou X-Plane) est maintenant pris en compte."],
      ['fix', "Copilote vocal : « Stabilisé » n'est annoncé que si ta vitesse d'approche est réglée et que tous les critères sont vérifiés ; sinon il annonce « Mille pieds »."]
    ]
  },
  {
    version: '2.5.0',
    date: '2026-12-22',
    title: "X-Plane, onglet Screens, retouche photo, Discord, parkings et version en ligne",
    items: [
      ['new', "FlightBrief fonctionne avec X-Plane 11 et 12 : tracker, rapport de vol, atterrissage mesuré, copilote vocal et rappel « tracker non lancé ». Rien à installer dans X-Plane. Choix du simulateur dans Réglages → Simulateur (automatique par défaut)."],
      ['new', "Quiz du hublot : mode Automatique ou Manuel. En manuel, tu écris tes questions (plusieurs bonnes réponses possibles, texte ou nombre), leur moment d'apparition après le décollage, leur temps de réponse et leurs miles. Bouton « Quiz ! » pour en lancer un tout de suite."],
      ['new', "Bouton ❤ « Don » à côté de « Bug » pour soutenir FlightBrief sur PayPal."],
      ['new', "Nouvel onglet Screens, à côté du Hangar : consulte toutes tes captures, ajoute tes images et rattache-les à un vol. Il remplace les anciens accès du Logbook et du rapport de vol."],
      ['new', "Retouche photo dans l'appli : filtres, recadrage, exposition, contraste, saturation, température, ombres et vignettage. L'image d'origine est toujours gardée."],
      ['new', "Watermark sur les nouvelles captures : logo, ton nom et FlightBrief, chaque élément se retire dans la retouche. À couper dans les réglages des captures."],
      ['new', "Discord : publie tes captures et tes cartes d'atterrissage dans ton salon, d'un clic ou automatiquement (Réglages → Application)."],
      ['new', "Outils : trouve un parking à la taille de ton avion, en priorité ceux que ta compagnie utilise dans la réalité, avec la carte."],
      ['new', "Version en ligne : FlightBrief dans ton navigateur, sans rien installer (sans le suivi du vol)."],
      ['improved', "Logbook : l'appareil enregistré est le nom de ton avion du Hangar (ex. A320-200) et plus son code OACI (A320). Les heures de vol par avion se rangent enfin au bon endroit, y compris pour tes anciens vols."],
      ['improved', "Quiz automatique : délai du premier quiz, temps de réponse et miles du gagnant réglables."],
      ['improved', "Visite guidée : nouvelle étape pour choisir ton simulateur."],
      ['fix', "Aéroports d'Ouzbékistan sous leurs nouveaux codes OACI (UZTT Tachkent, UZSS Samarcande, UZSB Boukhara…), anciens codes UT toujours reconnus."],
      ['fix', "Carrière : la fenêtre « Détails » d'un tour s'ouvre en haut, et plus au milieu du défilement."],
      ['fix', "Anglais et espagnol : tous les textes restés en français sont traduits."]
    ]
  },
  {
    version: '2.2.0',
    date: '2026-11-18',
    title: "Décollage en 3D, PFD plus réaliste, Réglages et logbook mieux rangés",
    items: [
      ['new', "Rejeu 3D du décollage : course au décollage et montée initiale rejouées en 3D avec le PFD, comme l'approche (menu « Approche / Décollage »). Les nouveaux vols sont enregistrés à un point par seconde au décollage."],
      ['new', "Logbook : le décollage est mesuré (piste de départ, vitesse et assiette au lâcher des roues, distance depuis le seuil), y compris pour tes vols déjà enregistrés."],
      ['improved', "PFD : le vario fonctionne comme sur un vrai PFD (aiguille partant de la droite, vers le bas à gauche en descente) et la piste + distance DME sont en bas à gauche. Merci aux pilotes qui l'ont signalé !"],
      ['improved', "Logbook : récap décollage / atterrissage rangé en cartes lisibles (Atterrissage, Vent, Décollage, Virages)."],
      ['improved', "Réglages rangés en 4 onglets : Carte de briefing, Application, Mobile, Données."],
      ['improved', "Twitch, À bord et Outils : textes explicatifs remplacés par de petits (i) qui s'affichent au survol."]
    ]
  },
  {
    version: '2.1.0',
    date: '2026-11-14',
    title: "Carrière repensée, PFD en rediffusion, logbook connecté à VATSIM et IVAO",
    items: [
      ['new', "Carrière : un seul bouton « + » (Nouvelle carrière / Nouveau tour) et des fenêtres de saisie claires. Grades et étapes se saisissent ligne par ligne, ou en collant d'un coup la liste des aéroports du tour (LFPG EDDF LOWW…)."],
      ['new', "Tours : prochaine étape mise en avant avec bouton « Préparer le vol » (remplit le Briefing), progression en % et en NM, validation automatique des étapes quand le vol arrive dans le logbook. Tours possibles pour toutes les carrières."],
      ['new', "Atterrissage : assiette (pitch) et angle de crabe mesurés au moment du toucher, dans le rapport de vol et la carte d'atterrissage."],
      ['new', "Approche 3D : un PFD reconstitué accompagne la rediffusion (horizon, vitesse, hauteur, vario, cap, écarts ILS, annonces de hauteur)."],
      ['new', "Logbook : import automatique de tes vols VATSIM (CID) et IVAO (VID, avec ta clé API IVAO), et export CSV dans le dossier « exports » de FlightBrief (ré-importable)."],
      ['new', "Events VATSIM et IVAO : liste filtrable et fiche détaillée (horaires, terrains, routes, description) dans Outils, terrains en surbrillance sur la carte du Briefing, et alerte quand ton départ ou ton arrivée accueille un event. Une route d'event remplit le Briefing en un clic."],
      ['new', "Amis sur la carte : une couleur au choix pour chaque ami, et les amis connectés en tant que contrôleurs (ATC) apparaissent aussi."],
      ['improved', "Briefing : indicateur de chargement sur la carte quand tu actives VATSIM, IVAO ou les amis ; panneaux « Copilote vocal » et « ATC en ligne » repliables."],
      ['improved', "Profil : textes d'aide remplacés par de petits (i) qui s'affichent au survol."],
      ['fix', "Logbook : enregistrer une modification de vol ne crée plus de doublon en cas de double clic, et la liste se met à jour immédiatement."],
      ['fix', "Anglais et espagnol : les derniers textes restés en français sont traduits (À bord, carte postale, Hangar, Carrière, Live, historique des nouveautés)."]
    ]
  },
  {
    version: '2.0.1',
    date: '2026-10-29',
    title: "EFB lisible dans MSFS 2024",
    items: [
      ['fix', "EFB de MSFS 2024 : lettres accentuées, flèches et symboles s'affichent enfin (polices complètes fournies par FlightBrief)."],
      ['fix', "EFB : l'OFP SimBrief se ferme avec un gros bouton toujours visible ou en touchant le fond, et ses colonnes sont alignées."],
      ['improved', "EFB : statut des passagers en toutes lettres (Argent, Or…) au lieu des emojis, que le simulateur n'affiche pas."]
    ]
  },
  {
    version: '2.0.0',
    date: '2026-10-29',
    title: "Commandes du chat à ta main, duty free, EFB dans MSFS 2024",
    items: [
      ['new', "Appli FlightBrief dans la tablette (EFB) de MSFS 2024 : Briefing, Logbook, Carrière et Live (bot, paris, passagers, classement, chat). Installation en un clic depuis le Profil."],
      ['new', "Commandes du chat personnalisables (onglet Twitch) : renomme chaque commande et règle son délai anti-spam. Une commande renommée ne répond plus à son ancien nom."],
      ['new', "Turbulences : le chat doit taper !ceinture à temps, sinon il perd des miles. Secousses réelles du simulateur, turbulences surprises ou bouton."],
      ['new', "Duty free : les viewers dépensent leurs miles en badges, titres et couleurs de pseudo (!dutyfree, !acheter), visibles dans le chat, sur les overlays et le carnet public."],
      ['new', "Alertes dans le chat (au choix) : nouveau METAR à destination et excès de vitesse au roulage."],
      ['new', "Amis sur la carte du Briefing grâce à leur CID VATSIM / VID IVAO, et les viewers s'y ajoutent eux-mêmes avec !vatsim ou !ivao."],
      ['new', "Carnet de vol public publié automatiquement sur GitHub Pages (jeton limité au dépôt), après chaque vol ou en le demandant."],
      ['new', "Recherche et filtres dans le logbook : texte libre, année, réseau, appareil, règles, PIREP, carrière, vols tracés."],
      ['new', "Bouton « Signaler un bug » : rapport prérempli sur GitHub ou à copier, infos techniques nettoyées de toute donnée personnelle."],
      ['improved', "Carte du Briefing plus fluide au zoom quand les ATC sont affichés."],
      ['improved', "Version Microsoft Store en préparation (paquet MSIX) : les mises à jour y passeront par le Store."],
      ['fix', "L'onglet À bord se charge à nouveau correctement : réglages appliqués au bot, vol en cours, classement et cartes postales."],
      ['fix', "Les overlays affichent les bons noms de commandes, dans la langue de l'appli."]
    ]
  },
  {
    version: '1.8.5',
    date: '2026-10-19',
    title: "Copilote sur ta sortie audio, bot plus discret",
    items: [
      ['new', "Copilote vocal : choix de la sortie audio (casque, enceintes, entrée VoiceMeeter…), sans changer la sortie par défaut de Windows."],
      ['improved', "Bot plus discret : pause réglable entre deux messages automatiques (À bord → Animations de croisière, 6 min par défaut), vue du hublot et quiz moins fréquents."],
      ['improved', "Moins de messages inutiles dans le chat : plus de vue du hublot sans ville, ni de réponse de quiz, de fermeture ou de résultat de paris quand personne n'a joué."]
    ]
  },
  {
    version: '1.8.0',
    date: '2026-10-14',
    title: 'Confort, records et télécommande sur le téléphone',
    items: [
      ['new', "Fin de vol intelligente : le vol se clôture quand tu coupes les moteurs au parking, plus au premier arrêt au point d'attente ou dans une file de roulage. Sous le bouton d'arrêt, l'appli te dit ce qu'elle attend."],
      ['new', "Pop-ups en bas de l'appli avec un petit son : vol terminé, PIREP enregistré, vol trop court, erreur du simulateur… Son et volume réglables dans le Profil."],
      ['new', "PIREP enregistré : un bouton « Annuler » pendant 10 secondes, en cas de fausse manip."],
      ['new', "Briefing remis à zéro après l'envoi du PIREP, prêt pour le vol suivant (avec « Rétablir »)."],
      ['new', "Profil : records personnels (atterrissage le plus doux, meilleure note, vol le plus long, plus longue distance, plus haute altitude, aéroport fétiche). Un clic rouvre le vol."],
      ['improved', "Profil : Gratte-pays et Défis aéroports ramenés à deux tuiles compactes. Le détail s'ouvre dans une fenêtre, avec recherche, tri et filtres par niveau."],
      ['new', "Téléphone, pour les streamers : onglet Stream avec l'état du bot, les paris en cours, les passagers à bord, le chat du bot et une télécommande (tracker, capture, paris, embarquement, copilote, alertes)."],
      ['new', "Téléphone : tes photos de vol, rangées par vol, avec une visionneuse plein écran (sur le Wi-Fi de la maison)."],
      ['improved', "Rappel « tracker non lancé » : plus d'alarme au lancement du simulateur. Il attend 5 minutes de roulage ou de vol avant de sonner."],
      ['improved', "Un vol trop court n'est plus effacé en silence : l'appli te propose de l'enregistrer quand même."],
      ['fix', "Un roulage rapide (plus de 40 kt au sol) était pris pour un décollage : le vrai vol devenait un rebond et était rejeté comme « trop court »."],
      ['fix', "Des aéroports restés dans le Briefing passaient devant ceux du vol réel dans le PIREP (ex. LFPG → LFBO pour un LEMD → LEPP). Le terrain où l'avion s'est vraiment posé l'emporte désormais."],
      ['fix', "Replay 3D de l'approche : l'avion se dressait à la verticale au toucher. Il suit maintenant le cap, l'assiette et l'inclinaison réelles."]
    ]
  },
  {
    version: '1.7.0',
    date: '2026-10-12',
    title: 'À bord : le chat voyage avec toi',
    items: [
      ['new', "Nouvel onglet « À bord » : les viewers montent à bord de tes vols avec !embarquer et gagnent des miles tant qu'ils sont actifs dans le chat. Statuts Membre, Argent, Or, Platine et Légende, et classement des fidèles."],
      ['new', "Passeport : chaque atterrissage tamponne le passeport des passagers (aéroport, ville, pays). !passeport pour le consulter, !miles pour son statut."],
      ['new', "Correspondances : enchaîne les vols sans en rater un pour cumuler un bonus de miles. !voyage montre le trajet en cours (Paris → Toulouse → Madrid…)."],
      ['new', "Survol de chez les viewers : chacun donne sa ville (!maville Lyon). L'appli annonce au décollage les survols prévus, prévient quelques minutes avant, puis « On survole chez Kéro ! » sur l'overlay et dans le chat."],
      ['new', "Animations de croisière : vue du hublot (ville et pays survolés), annonce de chaque nouveau pays, quiz du hublot (!rep) et pronostic de l'heure d'arrivée (!arrivee 21:47)."],
      ['new', "Carte postale à chaque arrivée : ta capture d'atterrissage, la carte du trajet, la ville d'arrivée et la liste des passagers. Elle s'affiche sur l'overlay Alertes et dans le détail du vol."],
      ['new', "Titre du stream proposé au lancement du vol, à partir de ton briefing. Tu le modifies, et rien n'est envoyé à Twitch sans ta validation."],
      ['new', "Carnet de vol public : un mini-site statique (vols, carte, passagers, passeports, cartes postales) à publier sur GitHub Pages. Aucune connexion vers ton PC, pas de ville de viewer publiée, et !passeport cacher pour se retirer."],
      ['new', "4e source OBS « À bord » : le manifeste des passagers en direct, avec le prochain survol et le quiz en cours."],
      ['new', "FlightBrief parle anglais et espagnol : interface, overlays OBS, appli mobile, carnet public et messages du bot. Choix de la langue dans l'onglet Profil."],
      ['new', "Prédictions Twitch : en plus de !pari, ton chat mise ses points de chaîne sur une tranche de taux de toucher, ouverte et fermée avec les paris (chaîne Affiliée ou Partenaire)."],
      ['improved', "Commandes du chat aussi en anglais et en espagnol (!board, !bet, !mycity, !embarcar, !apuesta…)."],
      ['new', "Pas de live ? Profil → « Je fais des lives » : désactivé, les onglets Outil Live, Twitch et À bord disparaissent et le bot est coupé. Demandé au premier lancement."],
      ['new', "Copilote vocal (Briefing) : décollage, montée, croisière, approche stabilisée, minimums, radiosonde 50-40-30-20-10 (« Retard » sur Airbus), alertes façon GPWS, annonces cabine et point de situation. Catégories, voix et débit au choix."],
      ['new', "EFB sur téléphone ou tablette : carte avec l'ATC VATSIM / IVAO, plan de vol SimBrief et cartes d'aéroport, mise en page tablette."],
      ['new', "« Où voler aujourd'hui ? » (Outils) : 3 destinations selon ton temps, ton avion, la météo réelle, l'ATC en ligne et les events VATSIM — terrains jamais visités ou tes préférés —, avec ouverture dans SimBrief."],
      ['new', "Cartes d'aéroport en un clic (ChartFox, Navigraph, SkyVector…) sous le départ et l'arrivée du Briefing."],
      ['new', "Profil : Flight Wrapped (ton année + image à partager), gratte-pays et défis des aéroports les plus redoutés."],
      ['new', "Import d'historique (Logbook) : Little Navmap, Volanta ou tableur, colonnes détectées toutes seules, sans doublons."],
      ['new', "Plugin Stream Deck (Profil → Stream Deck) : tracker, capture, copilote, infos de vol sur les touches, molettes du Stream Deck +. Installé d'un clic."],
      ['fix', "Miles et paris : sauvegarde sûre (copie de secours), plus aucune perte si l'ordinateur s'éteint pendant l'écriture."],
      ['fix', "Le message d'arrivée annonçait 100 miles de trop pour le meilleur passager."],
      ['fix', "L'export du carnet public ne supprime plus que ses propres cartes postales."]
    ]
  },
  {
    version: '1.6.2',
    date: '2026-10-11',
    title: 'Patch : volumes, fluidité & allègement',
    items: [
      ['fix', "Les curseurs de volume fonctionnent enfin à chaque réglage (alerte du tracker, son de capture, alertes OBS) : avant, seul le premier changement était pris en compte."],
      ['improved', "Nouveau son pour le rappel « tracker non lancé » : un carillon doux façon appel cabine, à la place des bips stridents."],
      ['improved', "Zoom fluide sur le globe du Profil et sur l'approche 3D : la molette glisse en douceur au lieu d'avancer par à-coups."],
      ['improved', "Carte du Briefing bien plus fluide au zoom : secteurs ATC, cercles d'approche et route dessinés en accéléré, badges ATC affichés seulement autour de la vue (de simples points quand on dézoome), plus d'à-coups quand le suivi recentre la carte."],
      ['improved', "Moins de charge pour ton PC pendant que tu voles : le globe et l'approche 3D ne se redessinent plus quand rien ne bouge."],
      ['improved', "Lancement plus rapide et 100 % hors ligne : les moteurs carte et 3D sont désormais inclus dans l'appli (plus de téléchargement au démarrage)."],
      ['improved', "Ménage dans le code : styles et fonctions inutilisés retirés."]
    ]
  },
  {
    version: '1.6.1',
    date: '2026-10-10',
    title: 'Patch : alertes sur mesure, captures & profil',
    items: [
      ['new', "Cartes d'événement personnalisables comme l'overlay live : couleur et titre propres à chaque type de carte (atterrissage, paris, succès, réponse du bot), couleur et épaisseur de bordure, fond en dégradé, taille du texte."],
      ['new', "Option « Assortir à mon overlay live » : les alertes reprennent les couleurs, la police, les arrondis, la bordure, l'ombre et le flou de ton overlay, et suivent ses changements."],
      ['new', "Réglages des captures dans une fenêtre dédiée (⚙ à côté du bouton de capture, ou Réglages) : nouveau raccourci en une touche avec un vrai enregistreur, retour au raccourci par défaut, captures automatiques activables d'un clic (bouton « Auto » dans le Briefing)."],
      ['improved', "Volumes réglables pour de vrai : le curseur suit l'oreille (50 % s'entend nettement moins fort) et le son est joué quand tu relâches le curseur, pour l'alerte du tracker, le son des alertes OBS et le son de capture."],
      ['improved', "Nouveau son de capture : un petit « tic » doux à la place du bruit qui faisait sursauter, avec son propre volume."],
      ['improved', "Onglet Profil : ton prénom (ou ton pseudo Twitch) et l'icône de ton rang, au lieu du chiffre qui ressemblait à une notification."],
      ['fix', "Enregistrer un raccourci comme Ctrl+1 ne change plus d'onglet, et l'ancien raccourci ne bloque plus l'enregistrement du nouveau."]
    ]
  },
  {
    version: '1.6.0',
    date: '2026-10-10',
    title: 'Captures, rangs & overlays à ta façon',
    items: [
      ['new', "Captures d'écran de tes vols : bouton dans le Briefing, raccourci clavier global (Ctrl+Alt+F12 par défaut, utilisable pendant que le simulateur a le focus) et captures automatiques au décollage, en croisière et à l'atterrissage. Elles sont rattachées au vol enregistré : galerie depuis le logbook (📷) et dans le détail du trajet."],
      ['new', "Rappel « tracker non lancé » : si l'avion roule ou vole alors que le suivi est arrêté, une alerte sonore et un bandeau te préviennent, avec un bouton pour le lancer. Le tracker peut aussi démarrer tout seul (Réglages)."],
      ['new', "Design des alertes du bot (succès, paris, atterrissage…) entièrement personnalisable : 5 thèmes, couleurs, police, largeur, arrondis, animation, ombre, flou, son, avec un aperçu en direct."],
      ['new', "Outil Live : réordonne les blocs de l'overlay par glisser-déposer, choisis le coin de l'écran où il s'affiche, ou passe en mode « Libre » pour placer chaque bloc où tu veux sur une scène 1920×1080, avec magnétisme et guides."],
      ['new', "Rangs FlightBrief : chaque succès et chaque vol rapporte de l'XP, avec 9 rangs de « Élève pilote » à « Légende de l'air ». Ton niveau s'affiche à côté de l'onglet Profil."],
      ['new', "67 succès (au lieu de 26), classés en bronze, argent, or et platine : réseaux VATSIM et IVAO, vols contrôlés par l'ATC, stream et bot Twitch, captures, flotte… Ils se consultent dans une fenêtre dédiée, avec des filtres et la progression de chacun."],
      ['improved', "Appli plus réactive : les sauvegardes du logbook se font en arrière-plan au lieu de bloquer l'interface à chaque clic, et l'aperçu de l'overlay n'est plus recalculé quand l'onglet Outil Live est fermé."],
      ['improved', "Touche Échap pour fermer la galerie, la visionneuse et la fenêtre des succès ; flèches ← → pour passer d'une capture à l'autre."]
    ]
  },
  {
    version: '1.5.0',
    date: '2026-10-10',
    title: 'Twitch, atterrissages notés & approche en 3D',
    items: [
      ['new', "Nouvel onglet Twitch : un bot répond dans ton chat à !eta, !route, !metar, !avion, !alt, !landing et !fb, avec le nom que tu lui donnes. Chaque streamer utilise sa propre application Twitch, déclarée en 2 minutes grâce à un assistant intégré. Sans compte connecté, le bot lit le chat et répond sur l'overlay."],
      ['new', "Paris d'atterrissage : le chat devine ton taux au toucher avec !pari 180. Ouverture au début de la descente, fermeture en courte finale, podium à l'écran et classement (!top)."],
      ['new', "3e source OBS « Alertes » (localhost:4814/alerts) : carte d'atterrissage, paris, succès débloqués et réponses du bot, avec position, durée et taille réglables."],
      ['new', "Atterrissage mesuré précisément : vitesse verticale exacte à l'impact (lue dans le simulateur), facteur G, vent et vent traversier sur la piste, et une note de A+ à F."],
      ['new', "Début de descente (TOD) et heure d'arrivée (ETA) en direct, calculés le long de la route de l'OFP SimBrief. Ils s'affichent dans le Briefing et peuvent être ajoutés à l'overlay live."],
      ['new', "Approche finale rejouée en 3D dans le détail de chaque vol, comparée au plan de descente de 3°, avec plusieurs vues et un relief accentué."],
      ['new', "26 succès à débloquer dans le Profil (beurre, vol de nuit, globe-trotter, tour du monde…), avec une animation dans l'appli et sur le stream."],
      ['new', "ATC en ligne VATSIM et IVAO sur la carte du Briefing : secteurs des centres, cercles d'approche et badges d'aéroport (ATIS, sol, tour, approche). Un clic donne le détail, et la liste en dessous montre tes aéroports de départ et d'arrivée."],
      ['new', "Sauvegardes automatiques : une copie par jour, les 7 dernières gardées, restauration automatique si le fichier de données devient illisible (Réglages → Sauvegardes)."],
      ['new', "Mise à jour en un clic : la nouvelle version se télécharge et s'installe depuis l'appli."],
      ['improved', "Nouvelles icônes d'avion sur les cartes (PC et téléphone), au choix dans Réglages : avion de ligne, silhouette, aviation légère ou flèche."],
      ['improved', "Logbook : colonne « Atterro » avec la note de chaque vol, et la colonne Durée est de nouveau alignée."],
      ['improved', "Barre de navigation rangée par usage (Vol · Carnet · Stream), avec des icônes, Profil et Réglages à droite, et les raccourcis Ctrl+1 à Ctrl+9."],
      ['improved', "Carte du Briefing : route prévue avec départ, arrivée, TOC et TOD, bouton « Vol entier », plein écran, bandeau de vol sur la carte (phase, altitude, vitesse, TOD, ETA), zoom plus fin, légende ATC et raccourcis F / V / P."],
      ['fix', "Compagnon mobile : la barre d'onglets touche de nouveau le bas de l'écran sur iPhone (appli installée)."],
      ['fix', "Overlay live : les libellés personnalisés et les textes libres s'affichent maintenant aussi dans OBS, pas seulement dans l'aperçu."]
    ]
  },
  {
    version: '1.3.4',
    date: '2026-09-30',
    title: 'OFP SimBrief, suivi de la carte & mises à jour',
    items: [
      ['new', "Récupération de l'OFP du plan de vol actif SimBrief, lisible directement dans l'appli (copie locale consultable hors ligne, PDF, copie du texte)."],
      ['new', "Pop-up quand une nouvelle version de FlightBrief est disponible, avec lien vers la page de téléchargement."],
      ['new', "Fenêtre « Quoi de neuf » au premier lancement après une mise à jour (et consultable à tout moment depuis Réglages → À propos)."],
      ['new', "Carte du vol en direct : bouton pour suivre ou non l'avion. Déplacer la carte à la main coupe le suivi."],
      ['improved', "Schéma de piste du rapport de vol : marquages de seuil, zone de toucher (TDZ) et point de visée à l'échelle, aussi affiché sur le compagnon mobile."],
      ['fix', "Compagnon mobile : la barre d'onglets reste désormais figée en bas de l'écran pendant le défilement (iPhone / appli installée)."]
    ]
  }
];
