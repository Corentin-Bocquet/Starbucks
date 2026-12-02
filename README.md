# EVER

**En ligne : [corentin-bocquet.github.io/Starbucks](https://corentin-bocquet.github.io/Starbucks/)**

Une seule application pour décider : quoi boire, quoi manger, quoi faire,
quoi regarder, quoi offrir, quoi porter, et où en est ta forme.

PWA installable sur l'écran d'accueil iPhone, sous le nom **EVER**.
Base de données, comptes et IA déjà branchés. L'IA passe par le serveur
EVER (`ever-ai`) : aucune clé à coller. Une clé Gemini personnelle reste
possible, en option.

---

## Démarrer en deux minutes

| # | Étape | Détail |
|---|---|---|
| 1 | **Ouvrir le site sur iPhone** | Safari → Partager → *Sur l'écran d'accueil* → **EVER** |
| 2 | **Clé Gemini (facultative)** | L'IA marche sans. Pour utiliser ton propre quota : Moi (la bulle avatar) → *Intelligence artificielle* → *Avancé* → *Clé Gemini personnelle*, à créer sur [aistudio.google.com](https://aistudio.google.com/apikey) |
| 3 | **Créer son compte** | Moi (la bulle avatar) → *Se connecter* ou *Créer un compte*. Facultatif : tout marche sans, mais rien ne se synchronise ni ne se partage |

C'est tout. Rien d'autre à configurer.

**Aucune clé Gemini n'est dans le dépôt, et c'est délibéré.** Une clé Google
en clair dans un dépôt public est lisible par tout le monde et le quota se
vide en quelques heures. La clé du projet vit dans les secrets Supabase, et
la fonction `sql/edge/ever-ai.ts` appelle Google à la place de l'app. Elle
n'accepte que les modèles *flash* et ne bascule jamais d'elle-même sur un
modèle *pro*. Une clé personnelle, si tu en mets une, reste sur ton
téléphone : refusée par Google, elle est mise de côté dix minutes et l'app
repasse par le serveur. Une nouvelle clé, ou Moi → Intelligence artificielle → Avancé → *Tester l'IA*,
lève cette pause tout de suite.

---

## Ce qu'il y a dedans

**Cinq univers en bas**, en icônes seules (le nom est dit au lecteur
d'écran, et s'affiche en bulle à l'appui long). Chacun a sa
sous-navigation en verre, collée sous la barre du haut.

| Univers | Segments | Contenu |
|---|---|---|
| **Aujourd'hui** (soleil) | aucun | L'accueil : lieu et météo, quatre gestes (Repas, Eau +250 ml, Mon café, Humeur), tenue du jour (Je la porte, Une autre), bilan du jour (pas un avis médical), brief du jour. Il résume et renvoie vers l'écran propriétaire, sans rien dupliquer |
| **Manger** (fourchette et couteau) | Recettes · Café · Bar · Délices | 22 recettes de famille ; 103 boissons Starbucks en millilitres et réglages De'Longhi ; 134 cocktails aux dosages IBA, bar à cocher, liste de courses ; la roue « Qu'est-ce qu'on mange ? » |
| **Sortir** (boussole) | Idées · Ville · Films · Cadeaux | Activités et humeurs ; guide de ville et **bons plans de la semaine** en tête ; films et séries ; cadeaux, avec la grille « Pour qui ? » et une fiche par proche |
| **Style** (t-shirt) | Tenues · Penderie | La tenue du jour, choisie parmi mes tenues selon la météo et le mood, puis Mes tenues ; la penderie en photos |
| **Forme** (cœur) | Alimentation · Santé | Journal, macros, scan de repas, eau, mini-bilan de la semaine ; le bilan santé d'abord, puis Apple Santé et les tendances en replis. **Mon sport** est une page sous Santé |

**Moi**, la bulle avatar en haut à droite : le compte, **Progression**
(ex-Paliers), **Partage et listes** (ex-Profils), toutes les sections des
Réglages et l'aide, rangés comme les Réglages d'iOS.

**La loupe**, en haut à gauche : une recherche plein écran sur les pages,
les segments et les rubriques de Moi, avec les mots du quotidien (« muscu »,
« séance », « bons plans », « proches », « objectifs »), et sur tout le
contenu : boissons, cocktails, recettes, Délices, idées et adresses, films,
proches, tenues, vêtements et la table d'aliments. Un résultat ouvre
directement sa fiche (voir *Phase 4* plus bas).

**Trois façons de décider**, dans Sortir > Idées comme dans Manger > Délices :

- **TOURNER** : le hasard pondéré par le contexte
- **SURPRENDS-MOI** : l'app règle tout elle-même et lance
- **3 IDÉES** : trois propositions, et la roue tranche si on hésite

**Et une quatrième, par l'humeur** : six états en haut de Sortir > Idées.

### Aujourd'hui > Brief du jour

La « newsletter » du matin, lue dans l'app en trois minutes
(`js/engines/brief.js`). La carte d'Aujourd'hui en montre trois puces ;
un toucher ouvre la feuille complète.

- **Deux couches.** La première, sans IA, s'affiche tout de suite :
  météo et tenue, ta forme (bilan, kcal et eau restantes), crypto par
  CoinGecko (API publique, sans clé, cours gardé dix minutes) et tes
  proches à quatorze jours. La seconde, avec l'IA, tient en un seul appel
  groupé par jour, à partir de 6 h : le fait prouvé, la leçon (cinq
  domaines en rotation, avec sa question), les indices boursiers, le monde, ce soir
  et cinq idées atypiques.
- **Chaque section a son état.** Une section IA en panne montre sa version
  de la veille, datée, ou « Revient demain » : jamais de sablier sans fin.
  Après un échec, une nouvelle tentative au plus par heure, trois par jour.
- **Stockage.** `brief.<date>` garde le brief IA du jour sur l'appareil
  (huit jours, jamais synchronisé : préfixe `brief.` dans
  `LOCAL_PREFIX`). `briefHistory` retient les titres déjà donnés pour ne
  pas se répéter, `briefReponses` les réponses aux questions de la leçon,
  `briefConfig` les sections actives, leur ordre et les domaines.
- **Vue Affiche** : le bouton *Affiche* de la feuille ouvre une mise en
  page imprimable (ou en PDF depuis le partage de Safari).
- **Réglages > Brief du jour** (`#/moi/reglages/brief`) : sections à
  afficher et leur ordre, domaines de la leçon, oubli de l'historique.

### Style > Tenues

- **Moods et saisons multiples.** Une tenue porte un ou plusieurs moods
  (Chill, Soirée, Classe, Old money, Sport) et une ou plusieurs saisons,
  suggérées d'après la chaleur des pièces. Les anciennes tenues à un seul
  `mood` sont lues telles quelles ; `outfitsSchema` (2) marque la migration.
- **La tenue du jour est choisie parmi les tenues enregistrées**, jamais
  inventée. Un pré-score local classe les tenues (météo et ressenti,
  saison, mood du jour, variété), puis l'IA choisit parmi les huit
  premières avec un identifiant en `enum` strict et donne son pourquoi en
  une ligne. Sans IA, en cas de délai dépassé ou de réponse hors liste,
  c'est le premier du pré-score : aucune tenue fantôme. Le choix du jour
  est gardé dans `tenuesJour` et ne bouge que si la météo, le mood ou les
  tenues changent.
- **Je la porte** ajoute une entrée à l'historique (famille Tenues des
  statistiques, anti-répétition) et la date du dernier port, annulable
  cinq secondes. **Une autre** passe à la candidate suivante sans rappeler
  l'IA. Les deux gestes existent aussi sur la carte d'Aujourd'hui, qui se
  replie en une ligne « Portée aujourd'hui · Changer » une fois la tenue
  notée.
- **Mood du jour** en puces (`tenueMoodJour`, pour la journée) et filtre
  **De saison** dans Mes tenues (`tenuesDeSaison`).
- **Un seul éditeur** pour créer et modifier : nom, moods, saisons, pièces
  par catégorie. **Proposer une combinaison** compose une tenue avec la
  penderie, dans le ton du jour ; **Idées (IA)** propose des tenues à partir
  de la penderie ou des achats à envisager, à garder d'un toucher.

### Forme > Santé

- **Le bilan d'abord.** `js/engines/bilan.js` est une fonction pure : les
  journées, les repas, le moral et les objectifs en entrée, un feu, une
  phrase et au plus trois lignes vérifiables en sortie (valeur et repère,
  par exemple « 138/86 mmHg, repère : sous 130/85 »).
- **Ses règles**, dans l'ordre de lecture : tension, cœur au repos,
  oxygène, perte de poids rapide, moral, récupération, sommeil, stress,
  calories, alcool, protéines, sel, sucres, fibres, effort, pas, lien
  social. Une règle sans données se tait : ni zéro, ni « pas de données ».
  Deux niveaux seulement : « à surveiller », et « à montrer à un médecin »
  quand un repère grand public est franchi.
- **Replis** sous le bilan : Tendances, Explique-moi (IA), Signaux à
  surveiller, Sources et données. Un repli ouvert le reste.
- **IA réduite** : une seule demande, à la main, qui rend un verdict et
  trois actions à partir du bilan déjà calculé.
- **Mini-bilan Alimentation** : en tête du journal, une ligne sur la
  semaine (fibres, sel, sucres, protéines par kilo, calories trop basses)
  et la remarque du jour ; le détail s'ouvre au toucher.
- **Pas un avis médical**, écrit sous chaque bilan. Jamais de diagnostic.

### Phase 4 (version 13.0.0) : passe de designer et nouvelles fonctions

Chaque écran a été repris en designer produit : une action principale par
écran, du verre neutre partout, la couleur seulement dans le contenu d'un
univers, des cibles de 44 px, et un plan B quand l'IA ou le réseau manque.
Le CSS de la phase vit dans `css/components.css`, sections 52 à 56.

**La coque**

- **Recherche dans le contenu.** La loupe cherche aussi dans les fiches
  (voir plus haut). Chaque module expose de quoi ouvrir la sienne :
  `Codex.ouvrir(id, onglet)`, `Media.ouvrir(id)`, `Outfits.ouvrirTenue(id)`,
  `Outfits.ouvrirPiece(id)`, `FoodRoulette.ouvrir(id)`,
  `Activities.ouvrir(id)` et `Activities.ficheLieu(id)` ; un proche ouvre
  `#/sortir/cadeaux/<id>`.
- **Humeur rapide.** Le geste Humeur d'Aujourd'hui ouvre une feuille de
  deux questions (humeur et énergie, de 1 à 5) ; *Saisir toute ma journée*
  ouvre la saisie complète, titrée « Ta journée d'aujourd'hui ».
- **Mon café.** Le geste consigne d'un toucher le café habituel (le dernier
  noté depuis le Café, sinon le premier favori du Café, à sa taille) avec
  un toast *Annuler* ; sans café connu, il ouvre Manger > Café.
- **Annuler partout.** `UI.annuler(message, defaire, opts)` et
  `UI.supprimer(collection, id, opts)` (`js/core/ui.js`) : une suppression
  se fait tout de suite, sans confirmation, et un toast *Annuler* reste
  5 s avec sa jauge. Repas et séances supprimés, humeur, café, tenue
  portée, sortie notée, idée offerte : tout se défait ainsi. Un toast
  effacé ne capte plus les touchers.
- **Premier lancement.** Sur un profil neuf, trois écrans : la ville, les
  centres d'intérêt (qui rangent les écrans en premier), puis des bulles
  au-dessus de la barre du bas. Une seule fois (`accueilFait`) ; sur un
  appareil qui a déjà des données, la visite ne s'affiche pas.
- **Réglages par section.** `#/moi/reglages/<section>` (compte, ia, brief,
  objectifs, nutrition, apparence, donnees, apropos) n'affiche que cette
  section, avec son nom dans la barre. Moi les range en lignes.
- **Intelligence artificielle** : en surface, une ligne d'état seulement
  (« IA active, par le serveur EVER » ou « IA coupée »), les icônes 3D et
  Ma photo. Le repli **Avancé** garde la clé Gemini personnelle, TMDB,
  Google Agenda, *Tester l'IA* (diagnostic et journal des derniers appels)
  et le cache.
- **Mes données > Café, Bar et Recettes** (`Codex.donnees`) : copier en
  texte, télécharger en JSON ou la liste de courses en texte, effacer les
  favoris, réinitialiser le stock. Ces actions ont quitté le tiroir.
- **Thème clair** : barre du haut en capsule de verre, feuilles plein
  écran sur fond flouté, toasts en verre ; le tiroir fermé n'a plus d'ombre.

**Sortir**

- **Un seul bouton**, *Trouve-moi une idée*, ouvre une feuille avec trois
  **modes de tirage** (Roue, Trois idées, Surprise ; le dernier choisi est
  gardé dans `actMode`) et l'humeur choisie en tête.
- **On y va** est l'action principale d'un résultat : elle note une vraie
  sortie dans l'historique (différente d'un simple tirage) et compte pour la
  quête de la semaine **Sortir 3 fois** (points de type `sortie`).
- **Films > Mes plateformes** (`mesPlateformes`) : les services auxquels tu
  es abonné, cochés une fois ; les fiches les mettent en avant.
- **Cadeaux > Déjà offert** : une idée offerte garde sa ligne, avec la date,
  pour ne jamais offrir deux fois la même chose. Le rappel d'un proche dans
  le brief ouvre directement sa fiche.
- **Ville, plans B** : sans guide (jamais écrit, IA absente ou en panne),
  un message neutre et ce qui marche sans IA ; un ancien guide reste
  affiché si la mise à jour échoue, et le dit.

**Manger et Forme**

- **J'ai bu ça / J'ai mangé ça** dans chaque fiche du Codex : la ligne part
  au journal avec ses kcal (estimées pour un cocktail ou une recette, à la
  portion), sa caféine et la référence de la fiche (`codex`).
- **Tailles** Tall, Grande, Venti dans la fiche du Café : la composition,
  les kcal et la caféine suivent. La barre du Codex ne garde que la
  recherche et *Ma cuisine / Mon bar*.
- **Substitutions** : « Il te manque… → remplace par » depuis une table
  locale, sans IA. **Meilleur achat** : en tête du tiroir, l'ingrédient qui
  débloquerait le plus de recettes. **Liste de courses** : ce qui manque
  pour refaire tes favoris, à copier ou télécharger.
- **Caféine du jour** dans Alimentation : total en mg, repère de 400 mg,
  et une note douce après 14 h (à surveiller, pas un avis médical).
- **Comme d'habitude** : un repas noté au moins trois fois en 14 jours au
  même moment revient en un toucher.
- **Étiquette inconnue** : un code-barres absent d'Open Food Facts propose
  de photographier l'étiquette ; le produit est gardé sous son code
  (`produitsPerso`) pour le prochain scan.
- **À estimer** : une ligne sans calories connues porte le badge « à
  estimer » (jamais « 0 kcal ») et s'estime en fond, par la table puis par
  l'IA. Un scan de plat qui échoue le dit et propose la saisie à la main.
- **Charge d'entraînement** dans Mon sport : les 7 derniers jours contre la
  moyenne des 4 dernières semaines, avec la zone 80 à 130 % (repère
  sportif, pas un avis médical).

**Style**

- **Le pourquoi juste** : trois lignes au plus, la journée puis deux
  raisons ; la laverie y ajoute ce que l'IA ne sait pas.
- **Visuels par sous-type** : une pièce sans photo montre la pièce exacte
  découpée dans une image de la banque (`vcrop`), avec une pastille de sa
  couleur.
- **Laverie** : chaque pièce est propre ou au sale ; *Je la porte* compte un
  port par pièce et l'envoie au sale au seuil de sa catégorie
  (`lessiveSeuils`) ; *Lessive faite* remet tout au propre. La tenue du
  jour écarte les tenues dont une pièce est au sale.
- **Météo heure par heure** (Open-Meteo, gardée 45 minutes) : la tenue du
  matin tient compte du soir.

---

## Les six tasses

Toutes les émotions positives passent par six neurotransmetteurs. Une drogue
en remplit une très vite, et casse la capacité à la remplir seul. EVER fait
l'inverse : environ soixante sources sans substance, étiquetées par ce
qu'elles remplissent réellement.

| Ce que tu ressens | Molécule | Ce que le manque révèle |
|---|---|---|
| **À plat** | Dopamine | Plus de moteur, plus de direction |
| **Invisible** | Sérotonine | Le sentiment de ne pas être vu |
| **Seul** | Cannabinoïdes | Manque de liens simples |
| **À vif** | Opioïdes | Une douleur qu'on cherche à taire |
| **Sans cran** | Testostérone | On n'ose plus rien tenter |
| **Besoin des miens** | Ocytocine | Manque de chaleur intime |

### La règle qui fait toute la différence

**Trois de ces six molécules ne se sécrètent pas seul.** Cannabinoïdes,
opioïdes, ocytocine : aucune activité en solo ne les déclenche, quel que
soit le niveau de confort.

L'application applique cette règle sans exception. Choisis *Seul* ou *À vif*,
et elle ne propose **que** des choses impliquant quelqu'un d'autre, vérifié
par test : sur les 28 propositions de l'état *Seul*, zéro est solo. Puis elle
demande **avec qui**, et pose le créneau dans un trou libre de la journée.

Sans cette contrainte, on rebâtit exactement le piège des réseaux sociaux :
tu ouvres l'app parce que tu te sens seul, elle te donne un shoot de dopamine,
et la tasse que tu cherchais à remplir reste vide.

### Où ça se voit ailleurs

- **Progression** affiche les six tasses sur sept jours glissants. Au-delà de
  quatre jours sans rien faire avec quelqu'un, une alerte le dit franchement
  et renvoie directement sur l'état *Seul*.
- **Santé** croise cette donnée avec le sommeil et le cardio : plusieurs jours
  sans contact humain sont traités comme un facteur de forme, au même titre
  qu'une mauvaise nuit.

Aucun nouvel onglet : l'humeur vit dans Sortir > Idées, et le reste s'y branche.

Source : entretien du chercheur Axel Bouchon repris par Max Joseph.
Vulgarisation, pas médecine.

---

## Ce qui est déjà branché

| Service | État | Détail |
|---|---|---|
| **Supabase** | ✅ opérationnel | Projet `qjxeimsinxqvlodsusww`, schéma `ever`, RLS partout, compartiments de stockage créés, inscription et synchronisation testées de bout en bout |
| **Open-Meteo** | ✅ | Météo et géocodage, sans clé, sans compte |
| **Open Food Facts** | ✅ | 900 000 produits, code-barres compris, sans clé |
| **OpenStreetMap** | ✅ | Carte intégrée pour choisir un lieu au doigt |
| **Gemini** | ✅ via le serveur `ever-ai` | Plus de clé à coller : la clé vit dans les secrets Supabase (`sql/edge/ever-ai.ts`). Scan de repas, analyses, guides, événements, cadeaux, tenues. **Le modèle n'est pas écrit en dur** : l'app interroge Google, classe ce qui existe, et bascule toute seule si un modèle est retiré ou saturé |
| **TMDB** | ⚙️ facultatif | Affiches de films, clé gratuite |
| **Google Calendar** | ⚠️ voir plus bas | Les événements passent par `.ics`, qui marche partout |
| **MyFitnessPal** | ⛔ impossible | Voir plus bas |
| **Apple Santé** | ✅ envoi automatique | L'iPhone pousse ses chiffres chaque jour (Raccourci ou Health Auto Export) vers `ever-sante`. Voir plus bas |

### Pourquoi le schéma `ever` et pas un projet dédié

Le plan gratuit Supabase plafonne à **deux projets actifs**, et les deux
places étaient prises (`learno` et `WALLET`). Plutôt que de mettre un de tes
projets en pause sans te demander, EVER vit dans son propre **schéma
Postgres** à l'intérieur du projet WALLET.

Ce n'est pas un bricolage : un schéma est une frontière réelle. Aucune table
partagée, aucune collision de noms possible (WALLET a lui aussi des tables
`profiles` et `user_settings`), des policies RLS indépendantes, et le client
configuré avec `db: { schema: 'ever' }` ne voit rien d'autre. Seul
`auth.users` est commun, ce qui est plutôt confortable : un seul compte pour
les deux applications.

Si tu veux un projet dédié : mets `learno` en pause, crée le projet, colle
`sql/schema.sql` en remplaçant `ever.` par `public.`, et change trois lignes
dans `js/config.js`. Dix minutes.

---

## Les trois murs, et ce qu'il y a à la place

Ce sont des limites de plateforme, pas des raccourcis.

### MyFitnessPal

L'API publique est **fermée depuis 2020**. L'accès est réservé aux
partenaires sous contrat commercial. Aucune bibliothèque ne contourne cela
sans stocker ton mot de passe MyFitnessPal, ce qu'on ne fera pas.

**À la place** : import du CSV exporté depuis MFP, export d'un CSV
réimportable, et une couche `Food.Bridge` dont l'interface est déjà celle
d'une vraie API : le jour où l'accès existe, on ajoute un adaptateur sans
toucher au reste.

### Apple Santé

HealthKit est une **API native iOS**. Aucune page web, aucune PWA, aucun
connecteur ne peut y accéder. Ce n'est pas une limite de l'app, c'est une
limite d'iOS.

**Mais l'iPhone peut ENVOYER ses chiffres.** Santé → *Connecter Apple Santé*
donne une adresse privée (un jeton aléatoire, sans compte). Deux façons
de l'alimenter :

| Moyen | Coût | Réglage |
|---|---|---|
| [Health Auto Export](https://apps.apple.com/app/health-auto-export-json-csv/id1115567069) | quelques euros | Automatisation « REST API », format JSON, l'adresse en URL. Tout part, sommeil compris |
| Raccourcis iPhone | gratuit | Automatisation quotidienne, « Rechercher des échantillons de santé », puis POST JSON `{steps, active, hrRest, weight, sleepH}` |

La fonction `sql/edge/ever-sante.ts` range chaque journée dans
`ever.health_inbox` (fermée à tout sauf elle), et l'app la relit à chaque
ouverture de Santé.

**En complément** : un importeur complet de l'export Apple Santé
(`export.zip` ou `export.xml`), lu **par tranches de 4 Mo dans le
navigateur** : un export fait souvent 300 Mo. Il couvre 22 types HealthKit
et les entraînements, déduplique les mesures iPhone/Watch, agrège par jour.
Santé → photo de profil → *Exporter toutes les données*.

**Le groupe Cœur** réunit la fréquence au repos, la tension (haute et
basse), la respiration et la VO2 max. Le bilan lit la tension moyenne des
14 derniers jours avec des repères grand public :

| Tension moyenne | Ce que dit le bilan |
|---|---|
| Sous 130/85 | Dans les repères habituels |
| À partir de 130/85 | À surveiller |
| À partir de 140/90 | À montrer à un médecin |

Jamais un diagnostic : pas un avis médical.

### Google Calendar

Créer un identifiant OAuth Google demande de passer par la console Google
Cloud : créer un projet, configurer l'écran de consentement, déclarer le
domaine autorisé. **Il n'existe aucune API pour faire ça à ta place** : c'est
précisément le but d'un écran de consentement.

**À la place** : chaque événement génère un fichier `.ics`. Sur iPhone il
s'ouvre directement dans Calendrier, et si ton calendrier par défaut est un
compte Google, l'événement atterrit dans Google Calendar. Zéro configuration,
zéro autorisation à accorder.

Si tu veux quand même l'API : console Google Cloud → *Identifiants* →
*ID client OAuth* → type « Application Web » → origine autorisée
`https://corentin-bocquet.github.io` → colle l'identifiant dans Réglages.
Le code est déjà là et l'utilisera automatiquement.

**Et le calendrier intelligent fonctionne sans tout ça** : l'app connaît son
propre agenda, prévient avant de poser deux choses au même moment, propose
un créneau libre, calcule le temps restant dans la journée et écarte de la
roue ce qui n'y rentre pas.

---

## L'audit des 138 points

| Section | Points | État |
|---|---|---|
| 0 – 5 · Règles, inspection, DA, icônes, icône d'app | 1-5 | ✅ |
| 6 · Hub des fonctionnalités | 6 | ✅ remplacé en v12 par la loupe (recherche) et les cinq univers |
| 7 · Architecture par moteurs | 7 | ✅ Roulette, Reco, AI, Ctx, Lists, Cal, Nutrition, Events |
| 8 – 15 · Activités, roulette, types, établissements, pondération, score, distance | 8-15 | ✅ |
| 16 – 18 · Localisation, carte, Maps/Plans | 16-18 | ✅ carte Leaflet + OpenStreetMap intégrée |
| 19 – 21 · Météo, date et heure, saison | 19-21 | ✅ |
| 22 · Événements | 22 | ✅ recherche Gemini, dates vérifiées, rien de périmé, source affichée |
| 23 – 27 · Budget, favoris, historique, apprentissage, activités perso | 23-27 | ✅ 👍👎 partout |
| 28 – 29 · Le Touquet, Méribel | 28-29 | ✅ listes exactes, adaptation saisonnière |
| 30 – 38 · Aliments, listes, catégories, partage, groupes | 30-38 | ✅ listes reprises telles quelles |
| 39 – 45 · Cadeaux, roue, partage, IA, indices privés, lieux d'achat | 39-45 | ✅ |
| 46 – 48 · Cadeaux + calendrier, Google Calendar, planification | 46-48 | ✅ / ⚠️ OAuth à créer par toi / ✅ |
| 49 – 58 · Cinéma et séries | 49-58 | ✅ |
| 59 – 74 · Guide de ville | 59-74 | ✅ contexte solo/couple/amis/famille, roue depuis le guide, sources et date |
| 75 – 83 · Nutrition, MyFitnessPal | 75-83 | ⛔ API fermée · pont par fichiers |
| 84 – 88 · Calendrier partout | 84-88 | ✅ |
| 89 – 90 · Recommandation unifiée, « Pourquoi ? » | 89-90 | ✅ |
| 91 – 92 · Surprends-moi, 3 idées | 91-92 | ✅ |
| 93 – 99 · Design, principe Apple, performance, erreurs, hors ligne, ajout rapide | 93-99 | ✅ |
| 100 – 103 · Historique, favoris, personnalisation, généricité | 100-103 | ✅ |
| 104 – 108 · Supabase, RLS, partage, profils | 104-108 | ✅ déployé et testé |
| 109 – 110 · Intégrations externes | 109-110 | ✅ celles qui existent réellement |
| 111 – 115 · UX des résultats, mobile, responsive, animations, accessibilité | 111-115 | ✅ |
| 116 – 123 · Tests | 116-123 | ✅ tests navigateur automatisés, zéro erreur console |
| 124 – 138 · Phases et philosophie | 124-138 | ✅ |

Trois points restent partiellement bloqués, toujours les mêmes : 47 (OAuth
Google), 75-83 (MyFitnessPal), et la connexion directe à Apple Santé. Les
trois sont des murs de plateforme, pas des raccourcis.

---

## Ce qui a été corrigé

**Le texte des héros par-dessus les images.** Le bug le plus visible, sur les
trois onglets et sur tout iPhone. La cause : le bloc de texte était ancré
**en bas** de la carte, en superposition, alors que les photos sont des plans
produits en 16:9 dont le sujet occupe la moitié basse. Sur un écran étroit,
la carte devient presque carrée, le texte s'étire et retombe pile sur les
tasses, les verres et les plats.

La correction ne déplace pas le texte, elle **sépare les deux zones** : le
texte a sa propre bande, au-dessus, sur la couleur profonde de l'onglet, et
l'image occupe la bande du dessous avec un dégradé qui fond son haut dans
cette couleur. Aucune superposition n'est plus possible, quelle que soit la
longueur du titre ou la largeur de l'écran. Sur écran large, les deux zones
passent côte à côte.

**Au passage** : barre de recherche écrasée par le sélecteur de taille sur
iPhone, écrans qui attendaient la météo avant de s'afficher, emoji
d'interface remplacés par un jeu d'icônes cohérent, zones tactiles à 44 px,
safe areas et Dynamic Island partout, contractions françaises correctes
(« au Touquet », pas « à Le Touquet »).

---

## Ce qui vient de WALLET

Le projet WALLET a servi de référence, comme demandé :

- **Retour sonore et haptique**, même principe : les sons sont décodés une
  fois puis rejoués via WebAudio, parce qu'un `<audio>` par clic sature et
  retarde sur iOS. Contexte créé au premier geste, comme l'exige Safari.
  Onze sons repris, convertis en MP3 (116 Ko au lieu de 644 Ko). Coupés par
  défaut, activables dans Réglages.
- **La densité et le calme** : beaucoup d'air vertical, peu d'éléments par
  écran, rayons généreux, boutons complètement arrondis, chiffres gros et
  serrés, libellés gris moyen.
- **La séparation tokens / base / composants**, et le découpage
  `lib` + `components` + `engine` + `data`, qu'EVER suit à l'identique.
- **« Je regarde → je comprends. Je clique → j'apprends. »** C'est
  exactement ce que fait le bouton *Pourquoi ?* sur chaque résultat.

Ce qui n'a **pas** été repris : le fond noir absolu et l'accent lime. EVER
garde la direction artistique du Codex (vert pour le café, prune pour le
bar, terre cuite pour les recettes), parce qu'elle est bonne et qu'elle
porte l'identité du projet.

---

## Architecture

Pas de build, pas de framework, pas de dépendance obligatoire. Du JavaScript
qui tourne tel quel.

```
index.html              coque : barre haute, sous-navigation, vues, barre d'onglets
manifest.webmanifest    PWA, nom EVER, icônes
sw.js                   service worker (réseau d'abord, médias en cache)
css/
  tokens.css            couleurs, espaces, rayons, ombres, clair et sombre
  base.css              remise à zéro, gabarit, chrome
  components.css        cartes, feuilles, roulette, anneaux, listes ; tout nouveau CSS va ici, à la fin, en section numérotée (52 à 56 : phase 4)
sounds/                 onze retours sonores, coupés par défaut
js/
  config.js             valeurs publiques uniquement
  core/
    icons.js            bibliothèque d'icônes, aucune dépendance
    feedback.js         son et vibration
    ui.js               feuilles modales, toasts, formatage
    store.js            stockage local d'abord, synchronisation ensuite
    photos.js           images en IndexedDB
    ai.js               Gemini : texte, JSON structuré, vision, cache
    cloud.js            Supabase : comptes, sync, listes partagées
    calendar.js         .ics, Google Calendar, calendrier intelligent
    map.js              choix d'un lieu sur carte
  engines/
    roulette.js         tirage pondéré et animation
    reco.js             scoring : note, distance, météo, saison, horaire
    context.js          lieu, météo, saison, moment
    events.js           événements du moment, jamais périmés
    bilan.js            bilan santé et nutrition, fonction pure
    brief.js            brief du jour, en deux couches
  data/
    codex.data.js       les 146 recettes, extraites telles quelles
    codex.config.js     assistant en trois étapes, palettes, héros
    seed.js             activités, aliments, moods, paliers
  modules/              un fichier par module
sql/
  schema.sql            ce qui tourne réellement sur Supabase
  edge/ever-ai.ts       fonction edge : l'IA, la clé Gemini reste au serveur
  edge/ever-sante.ts    fonction edge : réception des chiffres Apple Santé
tools/
  verif-bar.js          contrôle de cohérence du Codex, avant chaque livraison
```

### Pourquoi le modèle Gemini n'est écrit nulle part

La première version nommait `gemini-2.0-flash` dans le code. Google l'a
retiré, et toute l'IA de l'app est tombée d'un coup, avec pour seul indice
un « impossible de récupérer les suggestions ». Le nom d'un modèle est une
donnée périssable : le figer dans du code, c'est programmer une panne.

`js/core/ai.js` demande donc à Google la liste de ce qui existe, la classe
selon des intentions plutôt que des numéros (le plus récent, rapide plutôt
que lourd, pas une variante expérimentale, ni un modèle d'embedding ou de
transcription) et garde les cinq meilleurs en cache une semaine.

Trois replis sont branchés dessus :

- **modèle retiré** (404) : le cache est vidé, la liste redécouverte, l'appel
  rejoué sur le suivant ;
- **modèle saturé** (503, fréquent sur le tout dernier sorti) : on descend
  d'un cran dans la liste, et celui qui a répondu remonte en tête ;
- **réponse vide** : les Gemini 3 réfléchissent avant d'écrire et consomment
  le budget de sortie en raisonnement. Une réponse vide avec `MAX_TOKENS`
  n'est pas une panne, c'est un budget trop court : l'appel est rejoué avec
  trois fois plus de marge.

Moi → Intelligence artificielle → Avancé → **Tester l'IA** affiche le modèle réellement utilisé, le modèle
d'images, et le nombre de modèles disponibles. En cas d'échec, il dit
laquelle des cinq causes possibles s'applique, au lieu du message générique.

### Où vivent les photos

Deux endroits, et c'est voulu. **IndexedDB** sur l'appareil, pour un
affichage instantané et hors ligne. Le **compartiment Supabase** quand un
compte est connecté, parce qu'un identifiant IndexedDB d'ordinateur ne veut
rien dire sur un téléphone.

Chaque photo porte donc deux références : `photo` (local) et `photoUrl`
(en ligne). L'affichage prend l'URL en secours quand le local est absent.
La penderie dit franchement où elle en est (« 3 photos seulement sur cet
appareil ») et propose de rattraper en un geste. À la connexion, ce qui
manque en local est retéléchargé en tâche de fond : les vêtements, et les
photos « portée » des tenues, rangées dans le même compartiment.

Sans cela, on ajoute ses vêtements sur l'ordinateur et on trouve des carrés
vides sur le téléphone.

### La synchronisation

L'app écrit toujours en local d'abord ; Supabase suit en arrière-plan.
Ce qui reste à envoyer survit à un rechargement (une modification faite
hors ligne repart à la session suivante).

Une synchro se fait dans cet ordre : les **réglages seuls** partent
d'abord, pour ne pas être écrasés par ceux du serveur, puis on récupère
le serveur et on fusionne objet par objet (la dernière écriture gagne),
et seulement ensuite les collections repartent, fusionnées. Envoyer une
collection avant la fusion effacerait ce qu'un autre appareil vient d'y
ajouter. Après la synchro, la page ne se redessine que si quelque chose a
changé, jamais pendant qu'une pop-up est ouverte ou qu'un champ est en
cours de saisie, et sans remonter en haut de la page.

**Ce qui ne quitte jamais l'appareil** (`LOCAL_ONLY` dans `store.js`) :

| Clés | Pourquoi |
|---|---|
| `geminiKey`, `geminiProxyUrl`, `tmdbKey`, `googleClientId` | Les clés et adresses personnelles restent sur le téléphone |
| `aiCache`, `aiJournal`, `aiModels`, `imgQuota`, `googleDayCache` | Caches et journal propres à l'appareil |
| `lastTab`, `portraitPhoto` | Souvenirs d'interface |
| Préfixes `bq.`, `img.`, `dernier.` | Caches et brouillons |
| Toute clé qui commence par `_` (`_lastSync`, `_dirty`) | État interne de la synchro |

Si le serveur garde encore une de ces clés d'une version précédente, elle
est ignorée au retour et disparaît au prochain envoi. *Tout exporter*
reste complet, clés comprises.

### Les données de départ

Les activités et les aliments fournis avec l'app portent un identifiant
stable : `seed:<ville>:<slug>` pour les activités, `seed:food:<slug>` pour
les aliments. Deux appareils créent donc les mêmes objets au lieu de
doublons. Les anciennes copies, nées avec des identifiants aléatoires,
sont dédoublonnées une fois (réglage `seedSchema` passé à 2), puis après
chaque synchro descendante : on garde la copie modifiée, sinon la plus
ancienne, et un favori posé sur une copie supprimée passe sur celle
gardée.

### La navigation

Tout part de `js/app.js` (docs/DESIGN.md, §1 à §3 : la spec de référence).

- **Routes symétriques** : `#/<univers>/<segment>[/<détail>]`, par exemple
  `#/manger/bar`, `#/sortir/ville/lille`, `#/sortir/cadeaux/<id>`,
  `#/style/penderie`, `#/forme/sante/sport`, et l'espace Moi :
  `#/moi`, `#/moi/paliers`, `#/moi/profils`, `#/moi/reglages[/<section>]`.
- **Les anciennes routes restent des alias** et sont réécrites dans la
  barre d'adresse : `#/activities`, `#/outfits[/penderie|/tenues]`,
  `#/recettes`, `#/food`, `#/food/scan`, `#/health`, `#/m/<id>`,
  `#/m/city/<ville>`, `#/m/gifts/<id>`, `#/m/sport`, `#/m/stats`,
  `#/m/profiles`, `#/m/settings[/<section>]`, `#/settings`, `#/hub/<id>`.
- **Les modules ne savent rien des univers** : ils restent montés par leur
  id. Le regroupement vit dans `UNIVERS` et `ALIAS`. Un module qui change
  de segment de lui-même (la penderie après un ajout) appelle
  `App.syncSegment`.
- **Deux niveaux** : niveau 1 = onglet et segment, avec la loupe à gauche ;
  niveau 2 = une page (Mon sport, fiche d'un proche, autre ville, pages de
  Moi) sans sous-navigation, avec une flèche retour. Moi n'allume aucun
  onglet et ramène à l'écran d'où l'on vient.
- **Mémoire** : chaque univers rouvre son dernier segment
  (`dernier.<univers>`). Retoucher l'onglet actif remonte en haut, un
  second toucher revient au segment par défaut.
- **Ouverture** : sur Aujourd'hui au premier lancement de la journée, puis
  sur le dernier écran vu (`dernier.route`, `dernier.jour`). Toutes ces
  clés sont locales (préfixe `dernier.`), jamais synchronisées.
- **Point de synchro** : sur la bulle avatar, plein quand tout est parti,
  creux quand une modification attend (`Store.pending()`). Sans compte,
  pas de point.
- Le bouton grille et le hub « Tous les modules » n'existent plus ;
  `App.openHub` ouvre la recherche.

### Les pop-up et le bouton retour

Toutes les pop-up passent par `UI.openSheet`. Ouvrir une pop-up depuis une
autre empile l'écran précédent : une flèche en haut à gauche y ramène, de
même que le bouton retour du téléphone et la touche Échap. Une attente
(le sablier de l'IA) s'ouvre avec `{ remplacer: true }` : le résultat
prend sa place, et le retour ne retombe pas sur le sablier. Pour quitter
une pop-up vers une autre page, on passe par `App.go(hash)`, qui remplace
l'entrée d'historique de la pop-up.

Un module peut déclarer `unmount()` à côté de `mount()` : le routeur
l'appelle en quittant la page, pour détacher ce qui vit hors de sa vue
(gestes, flèches du clavier, minuteries).

### Le cache hors ligne

Le service worker garde deux caches. La coque (HTML, CSS, JS) suit
`VERSION` dans `sw.js` et se renouvelle à chaque livraison. Les images
vivent dans `ever-media-v1`, un nom fixe : elles ne changent pas d'une
version à l'autre, inutile de retélécharger 24 Mo.

### Les moteurs

**Roulette.** `pick(items, {weight})` fait un tirage aléatoire pondéré : le
meilleur score gagne souvent, jamais toujours. Un seul moteur pour les
activités, les aliments, les cadeaux, les films, les séries et le guide.

**Reco.** Un score unique combinant note, nombre d'avis, distance, budget,
météo, saison, horaire, préférences apprises et historique. Jamais montré
brut : il pondère le tirage et écrit la phrase *Pourquoi ?*. Un 4,9 avec sept
avis à quarante kilomètres ne bat pas un 4,4 avec neuf cents avis à six cents
mètres.

**Cal.** Le calendrier intelligent : conflits, créneaux libres, temps
restant, et filtrage des propositions qui ne rentrent pas dans la journée.

**Bilan.** `Bilan.calculer(entrée)` rend `{ niveau, titre, lignes, autres,
ok, nJours, vide, nutrition }`. Sans accès au stockage : testable dans node
(`module.exports`). Santé, Alimentation, Aujourd'hui et le brief lisent tous
`Health.bilan()`, qui l'appelle.

**Brief.** `Brief.preparer()` calcule la couche sans IA et lance l'appel IA
du jour s'il est dû ; `Brief.on(fn)` prévient à chaque étape,
`Brief.apercu()` donne les trois puces, `Brief.ouvrir()` la feuille.

**AI.** Trois entrées : `ask` pour du texte, `json` pour une réponse
structurée garantie par schéma, `vision` pour les images. Cache par empreinte
du prompt, messages d'erreur humains, aucune erreur technique à l'écran.

---

## Livrer une version

| # | Étape | Détail |
|---|---|---|
| 1 | **Vérifier le Codex** | `node tools/verif-bar.js` : bar, placard du Café (`sk` contre les ingrédients, règles `SKREGLES`) et garde-manger des Recettes. Zéro erreur avant de livrer |
| 2 | **Monter `VERSION`** | Dans `sw.js`, et ajouter tout nouveau JS à `CORE` et à `index.html` |
| 3 | **Tester** | `python3 -m http.server`, puis Playwright en 390x844 avec `AI` et `Cloud` simulés |
| 4 | **Mettre ce fichier à jour** | Ce README décrit ce qui tourne vraiment |

### À faire côté Supabase (propriétaire)

| # | Étape | Détail |
|---|---|---|
| 1 | **Rejouer `sql/schema.sql`** | Il est rejouable sans risque. Il apporte `ever.join_list(code)` (on rejoint une liste ou une ligue par son code, avec la permission choisie par son propriétaire) et l'inscription du propriétaire sur sa propre ligue |
| 2 | **Redéployer `ever-ai`** | `supabase functions deploy ever-ai --no-verify-jwt`. Une requête sans en-tête Origin est refusée, sauf avec un jeton utilisateur |
| 3 | **Exiger le jeton, plus tard** | Quand tous les appareils ont la nouvelle version : secret `EVER_AI_REQUIRE_JWT=1` |
| 4 | **Supprimer `gemini-proxy`** | L'ancienne fonction n'existe plus dans le dépôt ; si elle tourne encore sur Supabase, la supprimer |

Les sons sont coupés par défaut, sur un appareil neuf comme après un
effacement ; ils s'activent dans Réglages.

---

## Vie privée

- Tout est local par défaut. Sans compte, aucune donnée ne quitte l'appareil.
- L'export Apple Santé est lu **dans le navigateur**, par tranches. Le
  fichier n'est envoyé nulle part.
- Les photos de vêtements vivent dans IndexedDB, sur l'appareil.
- Les indices privés des fiches cadeaux ne sont **jamais** partagés, même
  quand la liste de cadeaux correspondante l'est.
- Avec un compte, chaque utilisateur n'accède qu'à ses propres données et à
  celles qui lui sont explicitement partagées (RLS vérifié par test).
- Moi → Réglages → *Tout exporter* rend l'intégralité des données en JSON, et
  *Tout effacer* les supprime pour de bon.

---

## Limites à connaître

Starbucks ne publie **aucun barème officiel de pumps** : les quantités
viennent de témoignages de baristas et de recettes copycat concordantes.
Valeurs indicatives.

Les dosages cocktails suivent l'IBA quand il existe. Le Coco est une création
maison. L'abus d'alcool est dangereux pour la santé.

Deux recettes de Mamie (gratin de courgettes, tarte jambon asperge) n'ont pas
de texte dans Notion : le détail y est en capture d'écran. Leurs quantités
renvoient à la page d'origine.

Les analyses nutritionnelles, les lectures de forme, les guides de ville, les
événements et les recherches d'établissements sont **générés par IA**, à
titre indicatif. Ce ne sont pas des conseils médicaux, et les horaires et
adresses se vérifient avant de se déplacer.

## Crédits visuels

Les 124 visuels de boissons et cocktails sont générés par IA, sans logo ni
élément de marque. Les 24 photos de recettes viennent du carnet Notion
familial. Les onze sons viennent du projet WALLET. Projet personnel non
affilié à Starbucks Corporation.
