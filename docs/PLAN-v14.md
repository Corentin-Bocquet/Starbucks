# Plan EVER 14.0.0 : relier les univers

> Rédigé le 04/12/2026, à partir du code de la 13.0.0 (lu module par module)
> et d'un passage Playwright en 390x844 (réseau externe coupé, météo et IA
> simulées). Aucun fichier de code n'a été modifié pour l'écrire.
>
> La demande de Corentin : « Pousse le truc encore plus loin en gardant
> toute la DA et tout ce qu'on a fait. Améliore les fonctionnalités, les
> connexions entre les fonctionnalités, trouve d'autres fonctionnalités
> cohérentes, améliore le design, fixe tous les bugs. »
>
> Fil rouge de la 14 : **une action faite dans un univers doit servir
> ailleurs, sans qu'on ait à la refaire, et sans ajouter d'écran.** Chaque
> lien se voit en une ligne ou en une carte de moment, jamais en une
> nouvelle section permanente.

Règles qui ne bougent pas (CLAUDE.md, DESIGN.md) : liquid glass partout,
couleur seulement dans le contenu d'un univers, barre du bas en icônes
seules, boutons actuels, aucun écran en double, Forme = Alimentation +
Santé, pas de diagnostic médical (« à surveiller », « pas un avis
médical »), anciennes routes gardées, clés jamais synchronisées, pas de
`!important`, pas de nouveau CSS dans `finition.css`.

---

## 1. Carte des données (ce que chaque univers écrit et lit)

Rappel du modèle (`js/core/store.js`) : réglages `Store.get/set`
(`ever.v1.s.<clé>`, synchronisés sauf `LOCAL_ONLY`, préfixes `bq.`,
`img.`, `dernier.`, `brief.` et toute clé en `_`), collections
`Store.all/add/put/del` (`ever.v1.c.<nom>`, objets `{id,_at,_up,_del}`),
journal transversal `Store.log(kind, payload)` dans la collection
`history` (800 entrées au plus, la plus récente en tête), favoris
transversaux `Store.toggleFav(type, id)` dans le réglage `favs`.

### 1.1 Par univers

| Univers / module | Collections écrites | Réglages écrits | `Store.log` | Lit ailleurs |
|---|---|---|---|---|
| **Aujourd'hui** `today.js` | `healthDays` (humeur, énergie), `meals` (Mon café, via `Food.quickAdd`) | `accueilFait`, `interets`, `dernier.<univers>`, `water.<jour>` (via `Food.eau`), `briefConfig` (via `Brief.setConfig`) | aucun direct | `place`, `meals`, `healthDays`, `garments`, `outfits`, `tenuesJour`, `Food.goals/totals/entries/water`, `Health.bilan`, `Outfits.duJour`, `Codex.cafeHabituel/pourJournal`, `Brief.apercu` |
| **Brief** `engines/brief.js` | aucune | `brief.<date>` (local), `briefHistory`, `briefReponses`, `briefConfig`, `_briefCrypto` | aucun | `people` (date), `Outfits.duJour`, `Health.bilan`, `Food.*`, `Ctx.weather/place` |
| **Moi, Réglages, Partage** | `people` (Profils) | `avatar`, `avatarUrl`, `theme`, `haptics`, `sound`, `nutriGoals`, `healthGoals`, clés IA/TMDB/Google (locales) | aucun | `game`, `_lastSync`, `Brief.config`, `Food.goals`, `Health.goals` |
| **Progression** `stats.js`, `game.js` | aucune | `game` (xp, série, compteurs de semaine), `actPrefs.mood` (raccourci « Voir du monde ») | aucun | `history` (toutes familles), `favs`, `codexFav`, `Food.summary`, `Health.lastDays`, `Mood.balance` |
| **Manger > Café, Bar, Recettes** `codex.js` | `creations`, `meals` (« J'ai bu / mangé ça », champ `codex:{tab,id,size}`) | `codexFav`, `codexStock_sb/ck/mm`, `codexSize`, `ck.monBar` | `codex-open` (à chaque fiche ouverte) | `meals` (café habituel) |
| **Manger > Délices** `foodroulette.js` | `foods`, `meals` (via `Food.quickAdd`) | `foodRoulPrefs` | `aliment` | `Food.goals/totals/entries` |
| **Sortir > Idées** `activities.js` | `activities`, `places`, `people` (Avec qui), `calendarEvents` (via `Cal.add`) | `actPrefs`, `actMode`, `budget`, `rayonKm`, `villesFav`, `villesRecentes`, `place` (via `Ctx.setPlace`), cache `actLoc.<ville>.<rayon>` | `tirage`, `activite` (On y va), `humeur-tire`, `humeur` (via `Mood.log/logFait`), `like`/`dislike` (via `Reco.learn`), `calendrier` | `history`, `Cal.dayEvents/timeAvailable/fits`, `Events.fetchFor` (cache `events:<ville>:<date>`), `Ctx.snapshot` |
| **Sortir > Ville** `city.js`, `bonsplans.js` | `bpVotes` | `guideContexte`, cache `guide:<ville>:<saison>:<ctx>`, `bpProfil`, `bpFiltre`, cache `bp:<ville>:<date>:<profil>` | `tirage`, `bonplan-vote`, `bonplan-vu` | `Ctx.place` |
| **Sortir > Films** `media.js` | `media`, `mediaIdeas`, `calendarEvents` (Planifier, `kind:'media'`) | `mediaPrefs`, `mesPlateformes`, `mediaFiltrePlats`, `tmdbKey` (local) | `media`, `dislike` | `history('dislike')` |
| **Sortir > Cadeaux** `gifts.js` | `people`, `gifts` (champ `offert`), `giftHints`, `giftIdeas`, `calendarEvents` (Planifier l'achat) | `lastPerson`, `mapsProvider` | `cadeau`, `cadeau-offert` | aucun hors module |
| **Style** `outfits.js` | `garments` (laverie : `ports`, `sale`), `outfits` (`moods[]`, `saisons[]`, `items[]`, `porteLe`, `nbPorte`, `favori`) | `tenuesJour` (v:2), `tenueMoodJour`, `tenuesDeSaison`, `lessiveSeuils`, `outfitsSchema`, `portraitPhoto(Url)`, cache `_wxh:` (local) | `tenue` | `Cal.dayEvents` (mood par l'agenda), cache `wx:` de `Ctx`, `place` |
| **Forme > Alimentation** `food.js` | `meals` | `water.<jour>`, `nutriGoals`, `produitsPerso`, `analysis.<jour>`, `reste.<jour>`, `ferme.reste.<jour>`, `ferme.analyse.<jour>`, `astuceBalayage` | `meal` | `Codex.favorites/pourJournal`, `Health.bilan(viewDay)` |
| **Forme > Santé** `health.js` | `healthDays` (dont `eau`, `cafe`, `alcool` saisis à la main), `workouts` | `healthGoals`, `healthImport`, `healthSync`, `healthToken`, `healthInsight` | aucun | `meals`, `Sport.seances`, `Mood.joursSansLien`, `history('humeur'/'activite')` |
| **Forme > Mon sport** `sport.js` | `seances` (`kcal`, `minutes`, `day`) | aucun (lit `poidsCorps`, jamais écrit) | `sport` | `Health.lastDays` (poids, énergie active) |
| **Moteurs Sortir** `context.js`, `mood.js`, `reco.js`, `events.js`, `calendar.js` | `calendarEvents` | `place`, cache `wx:<lat>,<lon>`, `prefWeights`, `googleDayCache` (local) | `humeur`, `humeur-tire`, `like`, `dislike`, `calendrier` | `history`, `activities`, `people` |

Favoris : `Store.favs()` porte `activity:`, `place:`, `food:`, `gift:`,
`media:` ; le Codex garde les siens dans `codexFav` (`sb:id`, `ck:id`,
`mm:id`) ; les tenues ont un champ `favori`.

### 1.2 Ce que la carte révèle

- **Trois données existent en double**, ce que la règle « aucun écran en
  double » interdit aussi pour les chiffres : l'eau (`water.<jour>` dans
  Alimentation, `healthDays.eau` saisi dans Santé, `hkWater` importé), la
  caféine (calculée du journal dans Alimentation, `healthDays.cafe` saisi
  dans Santé), l'alcool (`healthDays.alcool` saisi, alors que « J'ai bu
  ça » consigne déjà le cocktail dans `meals`). Le bilan (`bilan.js:278`)
  ne lit que la saisie manuelle.
- **Les liens existent déjà dans la donnée mais personne ne les lit** :
  `calendarEvents.kind` est écrit (`activite`, `media`) mais la tenue ne
  lit que le titre ; `Store.log('sport')` est écrit mais `Mood.balance`
  ne le compte pas, alors que son commentaire le promet
  (`mood.js:132-157`) ; `Sport.duJour(day).kcal` existe mais l'objectif
  kcal du jour l'ignore ; la date des proches et « Sa liste » existent
  mais le brief ne montre que la date.
- **Le journal `history` est saturé par du bruit** (`codex-open` à chaque
  fiche, `tirage`, `humeur-tire`, `aliment`, `meal` qui double `meals`),
  et chaque entrée repousse toute la collection au serveur (voir B5).

---

## 2. Connexions entre univers (19 liens)

Notation : **V** = valeur (1 à 5), **E** = effort (S, M, L), **Surcharge**
= risque d'alourdir l'écran. Zones : `coque`, `sortir`, `manger-forme`,
`style` (voir §5). Un lien qui touche deux zones est découpé en
**producteur** (expose une fonction ou écrit une donnée) et
**consommateur** (l'affiche), avec le contrat exact au §5.3.

Vérifié dans le code avant d'être retenu : chaque lien est **nouveau**
(absent de la 13.0.0). Écartés parce que déjà faits : « un film planifié
bloque la soirée dans Idées » (le film Planifier écrit `calendarEvents`,
et `Cal.fits`/`Cal.timeAvailable` le retirent déjà du temps libre,
`calendar.js:146-171`) ; « la liste de courses agrège Bar, Café,
Recettes » (`codex.js:1373` couvre déjà les favoris des trois onglets) ;
« Délices propose selon les macros » (`foodroulette.js:314-345`, déjà
fait, mais buggé, voir B2).

### Forme et Manger

**C1. Un cocktail « J'ai bu ça » compte dans l'alcool du bilan.** V5 · E S · Surcharge nulle
- Déclencheur : « J'ai bu ça » sur une fiche du Bar (ou une ligne du journal issue du Bar).
- Effet : la ligne Alcool du bilan (Santé, et la phrase du bilan sur Aujourd'hui) se remplit sans saisie ; la tuile « Verres d'alcool » de la saisie Santé est pré-remplie et marquée « depuis ton journal ».
- Où : Forme > Santé (bilan), Aujourd'hui (phrase du bilan), aucune nouvelle carte.
- Fichiers : `codex.js` (`pourJournal` ajoute `verres` : volume d'alcool pur / 10 g, à partir de l'abv et des doses de `kcalCocktail`), `food.js` (`addEntry` garde `verres`), `bilan.js` (alcool du jour = **max**(saisie manuelle, somme des `meals[].verres` du jour), jamais la somme des deux), `health.js` (`calculBilan` inchangé, il passe déjà `meals`).
- Zone : manger-forme seule.

**C2. La veille explique la nuit.** V4 · E S · Surcharge faible (une ligne grise)
- Déclencheur : des verres (C1) après 18 h, ou de la caféine après 14 h (`cafeineDe`, `food.js:401`), la veille d'une nuit notée.
- Effet : sous la tuile Sommeil de Santé, une ligne grise « Après 2 verres et un café à 16 h ». Rien si la veille était sans rien.
- Fichiers : `health.js` (tuile sommeil), lit `Food.entries(veille)` et `Food.cafeineDe`.
- Zone : manger-forme. Prépare N9 (« Tes nuits »).

**C3. La caféine du jour oriente le Café.** V3 · E S · Surcharge faible
- Déclencheur : 300 mg ou plus consignés aujourd'hui, ou après 16 h.
- Effet : en tête de Manger > Café, une seule ligne de verre « Ce soir, sans café : 6 boissons » qui filtre la grille sur les boissons à `caf` nul ou déca ; touchée, elle se retire.
- Fichiers : `codex.js` (`render` pour `sb`, nouvelle fonction interne `pourMaintenant('sb')`), lit `Food.entries(UI.day.today())` et `Food.cafeineDe`.
- Zone : manger-forme.

**C4. La séance du jour ajuste l'objectif kcal et l'eau.** V4 · E S · Surcharge faible
- Déclencheur : une séance notée aujourd'hui (`Sport.duJour().kcal`, `.minutes`).
- Effet : l'anneau d'Alimentation passe à « sur 2 720 kcal » avec une ligne « dont +320 kcal de séance » ; l'eau gagne +500 ml par heure de séance. Aujourd'hui (« Reste … kcal · … d'eau ») et le brief « Ta forme » suivent.
- Réglage : Moi > Objectifs, interrupteur « Ajuster selon mon sport » (par défaut activé).
- Fichiers : `food.js` (nouvelle `Food.objectifJour(day)`), `sport.js` (rien, `duJour` existe), consommateurs `today.js:271-275` et `brief.js:278-282` (coque).
- **Piège** : `settings.js:524` enregistre `Object.assign(Food.goals(), out)` ; `Food.goals()` doit donc rester l'objectif de base, sans le bonus, sinon le bonus du jour serait enregistré pour toujours.

**C5. Les kcal restantes choisissent le plat du soir.** V4 · E S · Surcharge faible
- Déclencheur : après 16 h, s'il reste au moins 300 kcal (`Food.objectifJour` moins `Food.totals`).
- Effet : Manger > Recettes montre une rangée « Ce soir, dans tes 750 kcal » (3 recettes au plus, `kcalRecette` à la part) au-dessus de la grille ; Délices garde son « Choisis pour moi », enfin calculé sur aujourd'hui (B2).
- Fichiers : `codex.js` (`recettesView`), `foodroulette.js` (B2).
- Zone : manger-forme.

**C6. La météo oriente Café et Délices.** V3 · E S · Surcharge nulle (pas d'élément ajouté)
- Déclencheur : ressenti sous 8° ou pluie, ou au-dessus de 24° (cache `wx:` de `Ctx.weather`, sans appel réseau supplémentaire).
- Effet : la pondération de la roue de Délices et l'ordre « Pour toi » du Café favorisent le chaud (`temp:'chaud'`) ou le glacé (`temp:'glace'`) ; le « Pourquoi » le dit (« Il fait 3°, un plat chaud »).
- Fichiers : `foodroulette.js` (`weightOf`, `choixLocal`), `codex.js` (tri de la grille `sb`). Lit `Ctx.weather()` (API existante, zone sortir, non modifiée).
- Zone : manger-forme.

**C7. Santé lit l'eau, les cafés et l'alcool d'Alimentation.** V4 · E S · Surcharge négative (retire une saisie)
- Déclencheur : ouverture de « Saisir ma journée » ou des tendances Santé.
- Effet : les champs Eau, Cafés et Verres d'alcool sont pré-remplis depuis le journal (`Food.water(day)`, nombre de boissons à caféine, C1), avec la mention « depuis ton journal ». Une valeur saisie à la main reste possible et l'emporte (max). Une seule mesure d'eau, comme le voulait DESIGN §2.
- Fichiers : `health.js` (alias de lecture `avecAlias`, `health.js:139-160`, et la saisie).
- Zone : manger-forme.

**C8. La récupération tempère la séance.** V3 · E S · Surcharge faible
- Déclencheur : ligne `recup` ou `sommeil` « à surveiller » dans le bilan, ou charge d'entraînement au-dessus de 130 % (`Sport.charge`).
- Effet : sur Mon sport, sous « + Séance », une ligne « Journée légère conseillée : nuit courte et charge haute » (à surveiller, pas un avis médical). Rien sinon.
- Fichiers : `sport.js` (`render`), lit `Health.bilan()`.
- Zone : manger-forme.

**C9. Acheté sur la liste de courses = coché dans Ma cuisine.** V4 · E M · Surcharge nulle
- Déclencheur : cocher une ligne de la liste de courses (N4).
- Effet : l'ingrédient passe dans le stock (`codexStock_<tab>`), « faisables » et « meilleur achat » se recalculent ; un toast « Citron vert dans Mon bar · 4 cocktails de plus » avec Annuler.
- Fichiers : `codex.js` (`ouvrirCourses`, `saveStock`).
- Zone : manger-forme.

### Sortir et Style

**C10. L'agenda typé choisit le mood de la tenue (et corrige B1).** V5 · E S · Surcharge nulle
- Déclencheur : un événement du jour posé par EVER (Idées « Planifier », « Avec qui ? », bon plan, brief C13) ou importé de Google.
- Effet : la tenue du jour suit le **type** de la sortie, pas seulement les mots du titre : restaurant, bar, apéro, concert, vernissage → Soirée ; sport, piscine, randonnée → Sport ; entretien, mariage → Classe ; **film à la maison (`kind:'media'`) → aucun mood** (aujourd'hui, « Soirée cinéma : Dune » impose une tenue de soirée, vérifié dans Playwright). Le pourquoi dit « Pour ton dîner au Bistrot, 20 h ».
- Producteur (sortir) : `Cal.add` enregistre `sous` (le `kind` de l'activité) et `person` (id de `people`) ; `Cal.dayEvents` les rend (contrat §5.3). Appelants : `activities.js:1098` et `:1168`, `bonsplans.js:572`, `media.js:513` (garde `kind:'media'`).
- Consommateur (style) : `outfits.js:596-618` (`MOTS_AGENDA`, `moodAgenda`) lit d'abord `kind`/`sous`, puis les mots du titre en repli ; `media` n'impose jamais de mood.

**C11. « On y va » au restaurant propose de noter le repas.** V4 · E S · Surcharge faible (un toast)
- Déclencheur : « On y va » sur une idée dont le `kind` est restaurant, brunch, bar, café, glacier ou apéro (`activities.js:1130`).
- Effet : après « C'est noté », le toast devient « Noter le repas ? » ; touché, une feuille courte d'Alimentation s'ouvre, déjà remplie (« Le Bistrot · Restaurant », moment selon l'heure, kcal à estimer ou repère local par type, marqué « env. »). Sans toucher, rien n'est noté.
- Producteur (manger-forme) : `Food.noterDehors({ nom, kind, venue, slot })`.
- Consommateur (sortir) : `onYVa` appelle `Food.noterDehors` si la fonction existe.

**C12. Une sortie « avec Léa » nourrit sa fiche et les six tasses.** V3 · E S · Surcharge faible
- Déclencheur : « Avec qui ? » puis un prénom, ou « On y va » d'une idée planifiée avec quelqu'un.
- Effet : la fiche de Léa (Cadeaux, niveau 2) montre une ligne « Dernier moment ensemble : bowling, il y a 3 semaines » ; l'équilibre des tasses crédite la tasse sociale ; l'alerte « jours sans voir personne » se remet à zéro.
- Fichiers : `activities.js` (`avecQui` passe `person` à `Cal.add` et au `payload` de `activite`), `gifts.js` (ligne de la fiche), `mood.js` (`joursSansLien` lit aussi `calendarEvents` passés avec `person`).
- Zone : sortir seule.

**C13. « Ce soir » du brief se planifie d'un toucher.** V3 · E S · Surcharge nulle
- Déclencheur : un élément des sections IA « Ce soir » et « 5 idées atypiques » du brief.
- Effet : un bouton secondaire « Je prends » dans l'élément : `Cal.add` avec l'heure proposée, le lieu et `sous` quand l'IA le donne ; la tenue (C10) et Idées (temps libre) en tiennent compte.
- Fichiers : `brief.js` (`htmlItem`, `brancher`, et une clé `type` facultative dans le schéma des sections `soir`/`idees`). Appelle l'API existante `Cal.add`.
- Zone : coque.

**C14. Une séance de sport compte dans les six tasses.** V3 · E S · Surcharge nulle
- Déclencheur : `Store.log('sport')` (déjà écrit par `sport.js:1025` et `:1117`).
- Effet : `Mood.balance` ajoute 0,5 à la dopamine pour chaque séance des 7 derniers jours, comme le promet son commentaire. Progression et l'alerte de la tasse la plus vide deviennent justes.
- Fichiers : `mood.js` (`balance`).
- Zone : sortir (lecture d'un journal écrit par manger-forme, format déjà stable).

### Vers Aujourd'hui et le brief (la coque consomme)

**C15. Un anniversaire proche remonte ses idées.** V4 · E S · Surcharge faible (carte de moment, 1 au plus)
- Déclencheur : un proche à J-14 ou moins (même calcul que `brief.js:289-317`).
- Effet : sur Aujourd'hui, une carte de moment « Léa · dans 8 jours » avec la première idée de « Sa liste » (« Bougie ») et deux actions : « Voir sa fiche », « Trouver une idée » (la roulette de la fiche). Dans le brief, la ligne du proche cite l'idée. À J-3, la carte passe en tête des cartes de moment.
- Producteur (sortir) : `Gifts.prochains(jours)`.
- Consommateur (coque) : `today.js` (cartes de moment, N1), `brief.js` (`sectionProches` lit `Gifts.prochains` s'il existe, sinon son calcul actuel).

**C16. Une humeur basse propose de voir quelqu'un.** V4 · E S · Surcharge faible (une ligne, une fois par jour)
- Déclencheur : l'humeur rapide d'Aujourd'hui notée à 1 ou 2 sur 5, ou `Mood.joursSansLien() >= 5`.
- Effet : après « Enregistrer », la feuille d'humeur ne se ferme pas tout de suite : une ligne de verre « Envie de voir quelqu'un ? Trois idées à plusieurs » ouvre `Activities.tirage({ mode: 'trois', mood: 'seul' })` dans Sortir > Idées. Jamais plus d'une fois par jour (réglage local `dernier.proposeLien`).
- Fichiers : `today.js` (`noterHumeur`). API existante `Activities.tirage` (`activities.js:519` accepte déjà `mood`).
- Zone : coque seule. Formulation douce, jamais d'injonction, pas de diagnostic.

**C17. « Ce soir » : un film de ta liste et un cocktail faisable.** V3 · E M · Surcharge faible (carte de moment)
- Déclencheur : après 18 h, vendredi ou samedi, ou si un événement `kind:'media'` est posé ce soir.
- Effet : une carte de moment « Ce soir » : le film ou la série de « Ma liste » sur une de mes plateformes (série en cours d'abord), et un cocktail faisable avec Mon bar. Chaque moitié ouvre sa fiche.
- Producteurs : `Media.pourCeSoir()` (sortir), `Codex.faisables('ck', 1)` (manger-forme).
- Consommateur : `today.js` (coque).

**C18. La séance et la tenue portée dans les gestes.** V3 · E S · Surcharge nulle (option)
- Déclencheur : Moi > Accueil et gestes (N7), gestes facultatifs « Séance » et « Je la porte ».
- Effet : « Séance » ouvre `Sport.nouvelleSeance(today)` puis consigne (C4 suit) ; « Je la porte » appelle `Outfits.porter()`.
- Fichiers : `today.js`, `moi.js` (coque), API existantes `Sport.nouvelleSeance`, `Outfits.porter`.

**C19. Le bilan du dimanche réunit toute la semaine.** V4 · E M · Surcharge faible (carte de moment le dimanche)
- Voir N2 : forme (bilan 7 j), assiette (`Food.summary(7)`), sport (`Sport.semaine(7)`), sorties et moments à plusieurs (`Activities.semaine()`), tenues portées et pièces dormantes (`Outfits.semaine()`), tasse la plus vide (`Mood.pluVide(7)`).

Tableau de synthèse, trié par valeur sur effort :

| # | Lien | V | E | Zones |
|---|---|---|---|---|
| C1 | Cocktail → alcool du bilan | 5 | S | manger-forme |
| C10 | Agenda typé → mood de la tenue (B1) | 5 | S | sortir → style |
| C4 | Séance → objectif kcal et eau | 4 | S | manger-forme → coque |
| C7 | Santé lit eau, cafés, alcool du journal | 4 | S | manger-forme |
| C11 | On y va restaurant → noter le repas | 4 | S | manger-forme → sortir |
| C15 | Anniversaire → carte et brief avec l'idée | 4 | S | sortir → coque |
| C16 | Humeur basse → trois idées à plusieurs | 4 | S | coque |
| C2 | La veille explique la nuit | 4 | S | manger-forme |
| C5 | Kcal restantes → plat du soir | 4 | S | manger-forme |
| C9 | Acheté → coché dans Ma cuisine | 4 | M | manger-forme |
| C19 | Bilan du dimanche | 4 | M | toutes → coque |
| C3 | Caféine → Café sans café le soir | 3 | S | manger-forme |
| C6 | Météo → Café et Délices | 3 | S | manger-forme |
| C8 | Récupération → séance légère | 3 | S | manger-forme |
| C12 | Sortie avec un proche → sa fiche, les tasses | 3 | S | sortir |
| C13 | Brief « Ce soir » → Je prends | 3 | S | coque |
| C14 | Séance → six tasses | 3 | S | sortir |
| C18 | Gestes Séance, Je la porte | 3 | S | coque |
| C17 | Ce soir : film + cocktail | 3 | M | sortir + manger-forme → coque |

---

## 3. Nouvelles fonctions (13)

Toutes ont un repli sans IA. Vérifiées absentes de la 13.0.0. Exclues :
les rejets de DESIGN §4 et de PLAN phase 5 (feuille Décide, secouer,
scan de vêtement, IA de secours, photo de menu, DLC, cuisine vocale,
« Ça va ensemble ? », masquer des segments, barre personnalisable, mode
simple, push, bouteille par code-barres, voyage, planificateur de la
semaine et valise).

| # | Fonction | Zone | Avec IA | Sans IA | V | E |
|---|---|---|---|---|---|---|
| N1 | **Cartes de moment sur Aujourd'hui** (DESIGN §1.6.6, jamais faites) : 0 à 2 cartes selon l'heure et les données, sous le brief. Sources : anniversaire (C15), Ce soir (C17), humeur ou lien (C16), nouvelle saison (N5), bilan du dimanche (N2), quête presque finie (`Game.quests`), midi « On mange quoi ? » (Délices). Chaque carte : une action principale, un ✕ qui la masque pour la journée (`dernier.momentMasque`). | coque | non | tout est local | 5 | M |
| N2 | **Bilan du dimanche** (PLAN 5-10) : le dimanche à partir de 17 h, une carte de moment puis une feuille de verre : forme, assiette, sport, sorties, tenues, une tasse à remplir, une phrase pour la semaine. Même moteur que `bilan.js`. | coque (+ producteurs) | une phrase de synthèse, facultative | phrase par règles | 4 | M |
| N3 | **Mode cuisine pas à pas** (PLAN 5-8) : depuis une fiche Recettes, plein écran, une étape à la fois en gros texte, boutons Précédent / Suivant de 56 px, écran gardé allumé (Wake Lock, ignoré s'il n'existe pas), minuteurs détectés dans le texte (« 10 min ») en un toucher, ingrédients de l'étape. À la fin : « J'ai mangé ça ». Sans voix (rejetée). | manger-forme | non | tout est local | 4 | M |
| N4 | **Liste de courses cochable** (PLAN 5-7) : la liste actuelle (`shopping()`) devient cochable ; on peut ajouter une ligne libre ; le coché vit dans un réglage synchronisé `courses` (`{cle, nom, fait, at}`) ; « Tout effacer ce qui est coché » ; copier ou télécharger restent. Branche C9. | manger-forme | non | local | 4 | M |
| N5 | **Suivi des nouvelles saisons** (PLAN 5-13) : une fois par semaine au plus, pour chaque série « en cours » (au moins une saison vue, pas toutes), `majSaisons` vérifie le nombre de saisons (TMDB si clé, sinon IA, sinon rien) ; une saison de plus pose `nouvelleSaison: n` sur l'objet `media`, un badge discret dans Films et une carte de moment. | sortir | recherche du nombre de saisons | TMDB sans IA ; sinon bouton « Vérifier » actuel | 3 | M |
| N6 | **Favoris transversaux dans Moi** (PLAN 5-12) : une ligne « Mes favoris » dans le groupe Toi, qui ouvre une feuille groupée par univers (boissons, cocktails, recettes, plats, idées, adresses, films, tenues, idées cadeaux). Chaque ligne ouvre l'écran propriétaire, comme la loupe : ce n'est pas un écran en double, c'est un index. | coque (+ producteurs) | non | local | 3 | S |
| N7 | **Accueil et gestes** (DESIGN §1.5) : dans Moi, choisir et ordonner 4 à 6 gestes parmi Repas, Eau, Mon café, Humeur, Séance, Je la porte ; taille du verre d'eau (250 ou 330 ml) ; « Mon café » masqué tant qu'aucun café habituel n'existe (aujourd'hui il est toujours là). | coque | non | local | 3 | S |
| N8 | **Minuteur de repos** (DESIGN réserve) : dans la saisie d'une séance de musculation, un toucher sur une série lance 90 s (réglable 60/90/120/180), vibration et son à la fin, compte à rebours dans la ligne. | manger-forme | non | local | 3 | S |
| N9 | **Tes nuits** (DESIGN réserve « Ce qui te fait bien dormir ») : repli dans Santé, comparaisons simples sur 30 jours avec au moins 5 nuits de chaque côté : nuits après alcool contre sans, café après 14 h contre sans, jour avec séance contre sans. Formulé « tes nuits durent en moyenne 40 min de moins après 2 verres », pas un avis médical. Raison nouvelle : C1 et la caféine rendent ces données automatiques. | manger-forme | non | local | 3 | M |
| N10 | **Pièces dormantes** : dans Penderie, un filtre « Pas portées depuis 60 jours » (d'après `nbPorte`, `porteLe` des tenues et les ports de la laverie) ; la tenue du jour donne un petit bonus (+8) à une tenue qui en contient une ; idée « Ressortir ce pull » dans le pourquoi. | style | non | local | 3 | S |
| N11 | **Vu en magasin, pour qui ?** (DESIGN §4 n°12, retenu, pas fait) : depuis Cadeaux, une photo, un prix, le magasin (lieu courant) et un proche choisi d'un toucher ; l'idée rejoint « Sa liste » avec sa photo. | sortir | vision : nom de l'objet, marque, prix | formulaire pré-rempli, photo gardée | 3 | S |
| N12 | **Soirée cocktails** (DESIGN réserve) : dans Bar, « Recevoir » : nombre d'invités, 3 cocktails faisables variés (base différente, un sans alcool), quantités totales, ce qui manque envoyé dans la liste de courses (N4). | manger-forme | non | local | 3 | S |
| N13 | **Il y a X ans** dans le brief (PLAN 3, reste) : section couche 1, un événement du jour via l'API Wikimedia « On this day » (sans clé), en cache `brief.` du jour ; masquée hors ligne. | coque | non | API publique, sinon section masquée | 2 | S |

Ordre conseillé si le temps manque : N1, N4, N3, N2, N7, N6, N10, N5,
N8, N12, N9, N11, N13.

---

## 4. Bugs et design

### 4.1 Bugs vérifiés

Chaque bug a été suivi dans le code ; ceux marqués (PW) ont été
reproduits dans Playwright.

| # | Fichier:ligne | Bug et chemin de code | Correctif | Zone |
|---|---|---|---|---|
| B1 (PW) | `outfits.js:598`, `media.js:513-515` | « Planifier » d'un film crée l'événement « Soirée cinéma : … ». `moodAgenda` teste `/soir[ée]e/i` sur le titre et impose le mood Soirée : la tenue du jour devient une tenue de soirée pour un film sur le canapé (reproduit : « Soirée chemise », pourquoi « Pour « Soirée cinéma : Dune » »). | C10 : lire `kind`/`sous` d'abord, `kind:'media'` n'impose rien ; titre en repli seulement pour Google. | sortir + style |
| B2 (PW) | `foodroulette.js:191`, `:316`, `:370` ; `food.js:70` | `Food.entries()` sans argument rend le journal de `viewDay`, le jour **affiché dans Alimentation**, pas aujourd'hui. Après un balayage vers hier, « Choisis pour moi », « Surprends-moi » et l'IA de Délices calculent les kcal restantes sur la veille (reproduit : `Food.entries()` rendait « Mojito » d'hier). | Passer `UI.day.today()` partout hors d'Alimentation ; dans `food.js`, documenter que `entries()` sans jour est réservé au module. | manger-forme |
| B3 (PW) | `context.js:137`, `:165` ; `store.js:28-36` | Le cache météo `wx:<lat>,<lon>` est un réglage synchronisé : chaque relevé (toutes les 45 min) marque `settings` sale et repousse **tout** le bloc de réglages au serveur (reproduit : `_dirty` contient `settings` après le seul relevé météo). | Ajouter `wx:` à `LOCAL_PREFIX`. | coque (`store.js`) |
| B4 | `bonsplans.js:170`, `:232` ; `events.js:34`, `:63` ; `food.js:522-523`, `:629-630`, `:667` | Des caches **datés** s'accumulent sans nettoyage et partent tous dans le réglage synchronisé : `bp:<ville>:<date>:…` (un par jour et par ville, réponse IA complète), `events:<ville>:<date>`, `analysis.<jour>`, `reste.<jour>`, `ferme.reste.<jour>`, `ferme.analyse.<jour>`. Seul `brief.` est purgé (`brief.js:152-162`). En quelques mois, le bloc de réglages pèse des centaines de Ko, repoussé à chaque `Store.set`, et menace le quota de `localStorage` (toast « Mémoire de l'appareil pleine », `store.js:49`). | `bp:`, `events:`, `actLoc.`, `ph.` en `LOCAL_PREFIX` ; une purge générique au démarrage (`Store.purger(prefixe, joursGardes)`) pour `bp:`, `events:`, `analysis.`, `reste.`, `ferme.` au-delà de 14 jours ; une fois, nettoyer le serveur au prochain envoi (déjà géré par `ancien` dans `pull`). | coque (`store.js`, appel au boot dans `app.js`) |
| B5 | `codex.js:1147` ; `store.js:117-124`, `:154-161` | Chaque fiche du Codex ouverte écrit `codex-open` dans `history` ; `Store.log` réécrit toute la collection (800 entrées) et la marque sale : 1,5 s plus tard, `push` envoie les 800 entrées au serveur. Le bruit (`codex-open`, `tirage`, `humeur-tire`, `aliment`, `meal`) chasse aussi du journal les entrées qui comptent (`tenue`, `activite`, `humeur`, `dislike`) au bout de quelques semaines d'usage. | Ne plus journaliser `codex-open` dans `history` (compteur local `dernier.codexVus` pour Progression) ; plafonds par famille dans `Store.log` (par exemple 150 pour `tirage`, `humeur-tire`, `aliment`, `meal`, sans toucher aux autres) ; regrouper l'envoi de `history` (délai de 15 s au lieu de 1,5 s). | coque (`store.js`) + manger-forme (`codex.js:1147`) |
| B6 | `bonsplans.js:361` ; `game.js:112-114` | Les bons plans se régénèrent seuls à l'ouverture de Ville (cache de 12 h) et appellent `Game.award('guide', 6)` : la quête « Découvrir une ville » se valide sans rien découvrir. | Retirer l'award des bons plans ; la quête compte un guide d'une ville **différente** de la ville courante (`city.js:337`, comparer à `Ctx.place().name`). | sortir |
| B7 | `today.js:113` ; `food.js:1512-1525` | Le geste Repas annonce « Café, bar, recettes et délices » mais `codexFlow` ne liste que `DRINKS`, `COCKTAILS`, `MAMIE` : aucun plat de Délices. | Ajouter un bloc « Délices » (collection `foods`, kcal par `Food.depuisTable`, sinon « à estimer ») dans `codexFlow`. | manger-forme |
| B8 | `activities.js:873`, `:1743`, `:1778` ; `stats.js:465` | La famille d'historique `etablissement` est lue (lieux récents, Historique « Adresses », Progression) mais **jamais écrite** : la rubrique Adresses de l'historique reste toujours vide. | Soit écrire `etablissement` dans `onYVa` quand il y a une adresse (et retirer `venueId` du payload `activite`), soit supprimer la famille et lire `activite.venueId`. Préférer la seconde (moins de bruit). | sortir (+ `stats.js` coque : retirer la clé) |
| B9 | `food.js:381-390` | « Comme d'habitude » puis Annuler supprime le repas mais ne remet pas `analysis.<jour>` à `null`, contrairement à `retirerRepas` (`food.js:52`) : l'analyse du jour reste celle qui incluait le repas annulé. | Même `refaire()` que `retirerRepas`. | manger-forme |
| B10 | `sport.js:38-41` | `poidsCorps` est lu (repli de 75 kg pour les kcal de séance) mais aucun écran ne l'écrit. Sans pesée dans Santé, toutes les séances sont calculées pour 75 kg. | Demander le poids une fois dans la première séance (molette), l'écrire dans `healthDays` du jour (une seule source), et retirer `poidsCorps`. | manger-forme |
| B11 | `today.js:31` | Aujourd'hui ne se redessine pas quand une séance (`coll:seances`), un proche (`coll:people`) ou l'agenda (`coll:calendarEvents`) changent, alors que C4, C10 et C15 en dépendent. | Étendre l'expression `suivis`. | coque |

### 4.2 Constats de design (Playwright)

- **Mini-bilan d'Alimentation trop tôt** (`food.js:240-243`) : à 9 h, avec un latte, la ligne dit « Ce jour : protéines à 8 % de l'objectif ». Une journée en cours ne se juge pas : avant 18 h, dire « En cours · 190 kcal notées » ; la remarque du jour seulement le soir ou pour un jour passé.
- **Geste « Mon café » sans café connu** (`today.js:94-99`, `:352-366`) : il est toujours affiché et, sans café habituel, il ouvre le Café. DESIGN §1.6 demandait de ne l'afficher qu'une fois un café habituel choisi : N7.
- **Rangée « Ce soir », carte de moment, ligne sous l'anneau** : réutiliser `.auj-carte`, `.habchip`, `.panel`, les pastilles de verre et les boutons existants. Aucun nouveau style de bouton.

### 4.3 Dette visuelle et technique (réservée à l'agent d'assemblage)

Rien de ceci n'est fait par les zones : ce sont des fichiers globaux.

1. **Aurora dans tokens** : `aurora.css` (733 lignes, 10 `!important`) devient le thème sombre de `tokens.css` ; supprimer `aurora.css` de `index.html` et de `CORE`.
2. **`finition.css`** (763 lignes, 38 `!important`) : rapatrier chaque bloc dans `components.css` (sections numérotées), en retirant les `!important` par la spécificité ; objectif 0 hors `base.css:57` (`[hidden]`) et `base.css:150` (mouvement réduit), qui sont légitimes. `bonsplans.css:113` (5 `!important`) à reprendre au passage.
3. **Contraste en clair** (`tokens.css:27-28`) : `--muted #857D78` donne 3,68:1 sur `--bg #F6F4F3` (sous 4,5:1) ; `--faint #B3ABA6` donne 2,06:1. Proposé : `--muted #6E6661` (5,13:1), `--faint #8F8782` (3,22:1, réservé aux textes décoratifs et aux grands chiffres).
4. **Manifeste et barre d'état sombres** : `manifest.webmanifest` a `theme_color #B00A32` (rouge) et `background_color #F7F5F4` alors que l'app s'ouvre en sombre : passer à `#050B10` pour les deux ; `index.html:25` `apple-mobile-web-app-status-bar-style` de `default` à `black-translucent` (le `viewport-fit=cover` et les safe areas existent déjà).
5. **CSS mort** : `.hubgrid`, `.hubtile` (`components.css:647-670`, `aurora.css:171-175`), `.brandmark` (`base.css:88-89`).
6. **JS mort** (aucune référence) : `outfits.js` `resumePieces`, `imagerie.js` `consommer` et `teinteDe`, `stock.js` `enchainer` et `artPour`. Les autres candidats de PLAN phase 4-6 ont déjà disparu.
7. **Fusion des `css/p5-*.css`** dans `components.css` (sections 57 à 60), puis suppression des fichiers, comme en 13.0.0.
8. Livraison : `VERSION = 'ever-v14.0.0'` dans `sw.js`, `appVersion: '14.0.0'` dans `config.js`, tout nouveau JS dans `CORE` et `index.html`, `README.md` (section « Version 14 : les univers se parlent »), `PLAN.md` mis à jour.

---

## 5. Répartition en 4 zones parallèles

### 5.1 Propriété des fichiers (un fichier n'appartient qu'à une zone)

| Zone | Fichiers JS possédés | CSS |
|---|---|---|
| **coque** | `js/app.js`, `js/core/ui.js`, `js/core/store.js`, `js/core/icons.js`, `js/core/feedback.js`, `js/core/gestes.js`, `js/core/molette.js`, `js/core/ai.js`, `js/core/cloud.js`, `js/core/anim.js`, `js/core/anime.js`, `js/core/graph.js`, `js/core/cartes.js`, `js/core/portes.js`, `js/engines/brief.js`, `js/engines/rang.js`, `js/modules/today.js`, `moi.js`, `settings.js`, `profiles.js`, `game.js`, `stats.js`, `js/data/seed.js` | `css/p5-coque.css` |
| **sortir** | `js/modules/activities.js`, `city.js`, `bonsplans.js`, `media.js`, `gifts.js`, `lists.js`, `js/engines/mood.js`, `reco.js`, `context.js`, `events.js`, `roulette.js`, `js/core/map.js`, `js/core/calendar.js`, `js/data/moods.js` | `css/p5-sortir.css` |
| **manger-forme** | `js/modules/codex.js`, `foodroulette.js`, `food.js`, `health.js`, `sport.js`, `js/engines/bilan.js`, `js/data/codex.config.js`, `codex.data.js`, `cocktails.plus.js`, `cocktails.plus2.js`, `aliments.js`, `sport.js` (données) | `css/p5-manger-forme.css` |
| **style** | `js/modules/outfits.js`, `js/core/visuels.js`, `art.js`, `banques.js`, `imagerie.js`, `photos.js`, `stock.js`, `ic.js` | `css/p5-style.css` |
| **assemblage (après les 4)** | `sw.js`, `index.html`, `manifest.webmanifest`, `js/config.js`, `README.md`, `docs/PLAN.md`, `css/tokens.css`, `css/base.css`, `css/components.css`, `css/aurora.css`, `css/finition.css`, `css/bonsplans.css` | fusion des `p5-*.css` |

Règles communes :
- Une zone **appelle** les fonctions publiques des autres, toujours derrière une garde (`global.X && typeof X.f === 'function'`), pour que chaque zone marche seule si l'autre n'est pas livrée.
- Une zone ne crée pas de nouveau fichier JS sauf nécessité ; si elle en crée un, elle le **signale** dans son rapport et l'assemblage l'ajoute à `CORE` et `index.html`. Les zones ne touchent ni `sw.js` ni `index.html`.
- Le CSS de zone va dans `css/p5-<zone>.css` (chargé à la main pour les tests, puis fusionné par l'assemblage), sans `!important`, en préfixant les classes nouvelles par l'univers (`.auj-`, `.mg-`, `.so-`, `.st-`).
- `data/seed.js` et `data/moods.js` ne changent que si c'est indispensable (données de départ synchronisées par id).

### 5.2 Travail par zone

**coque**
- B3, B4 (préfixes locaux, `Store.purger` appelée au boot), B5 (plafonds par famille, délai d'envoi de `history`), B11, B8 côté `stats.js` (retirer `etablissement` des familles si sortir supprime la famille).
- N1 cartes de moment (moteur, rendu, masquage du jour), N2 bilan du dimanche (feuille), N6 Mes favoris, N7 Accueil et gestes, N13 Il y a X ans.
- C4 consommateur (`Food.objectifJour` dans `today.js` et `brief.js`, interrupteur dans `settings.js` Objectifs : `nutriGoals.sport` booléen), C13, C15 consommateur, C16, C17 consommateur, C18.
- Moi > Objectifs : ne jamais enregistrer `Food.objectifJour`.

**sortir**
- B1 côté producteur (`Cal.add` avec `sous`, `person`, `ref`), B6, B8.
- C10 producteur, C11 consommateur, C12, C14, C15 producteur (`Gifts.prochains`), C17 producteur (`Media.pourCeSoir`), C19 producteur (`Activities.semaine`).
- N5 nouvelles saisons, N11 Vu en magasin.
- Producteurs de favoris : `Activities.favoris()`, `Media.favoris()`, `Gifts.favoris()` (idées cadeaux en favori).
- Producteurs de cartes de moment : `Gifts.moment()`, `Media.moment()`.

**manger-forme**
- B2, B5 côté `codex.js:1147`, B7, B9, B10 ; mini-bilan « en cours » (§4.2).
- C1, C2, C3, C4 producteur (`Food.objectifJour`), C5, C6, C7, C8, C9, C11 producteur (`Food.noterDehors`), C17 producteur (`Codex.faisables`).
- N3 mode cuisine, N4 courses cochables, N8 minuteur de repos, N9 Tes nuits, N12 Soirée cocktails.
- Producteurs de favoris : `Codex.favoris()`, `FoodRoulette.favoris()` ; de cartes de moment : `FoodRoulette.moment()` (midi), `Health.momentSemaine()` (données du dimanche).

**style**
- B1 côté consommateur (`moodAgenda` par `kind`/`sous`), N10 pièces dormantes.
- Producteurs : `Outfits.favoris()`, `Outfits.semaine()`.
- Visuels : les pièces sans photo d'une tenue montrent la bonne catégorie (vérifier `devinerSlot` sur des noms courts).

### 5.3 Contrats entre zones

Toutes les dates sont des clés `AAAA-MM-JJ` (`UI.day.today()`), toutes
les fonctions sont synchrones sauf mention, et rendent `null` ou `[]`
plutôt que de lever une erreur.

**Carte de moment** (forme commune, produite par sortir, manger-forme et style, consommée par `today.js`) :
```js
{ id: 'anniv:p1',          // unique et stable dans la journée (sert au masquage)
  prio: 0..100,            // 90 J-3 anniversaire, 70 Ce soir, 60 humeur, 50 dimanche, 40 midi, 30 saison
  icon: 'gift',            // nom d'icône existant dans icons.js
  sur: 'Dans 8 jours',     // surtitre court
  titre: 'Léa',
  sous: 'Sa liste : Bougie',
  go: '#/sortir/cadeaux/p1',                  // ouverture au toucher de la carte
  act: { label: 'Trouver une idée', fn: () => {} } // facultatif, un seul bouton
}
```
`today.js` en affiche 2 au plus, triées par `prio`, sous le brief.

**Sortir → coque**
- `Gifts.prochains(jours = 14)` → `[{ id, nom, relation, photo, photoUrl, jours, le: '12 décembre', idees: [{ id, nom }] /* Sa liste non offerte, 3 au plus */, hash: '#/sortir/cadeaux/<id>' }]`, trié par `jours`.
- `Gifts.moment()` → carte de moment ou `null` (proche à J-14 ou moins).
- `Media.pourCeSoir()` → `{ id, titre, type: 'film'|'serie', plateforme: 'netflix'|null, minutes } | null`.
- `Media.moment()` → carte « Nouvelle saison » (N5) ou `null`.
- `Activities.semaine()` → `{ sorties: n, avecQuelquun: n, derniere: { label, at } | null }` sur 7 jours (`activite` et `humeur` faits).
- `Activities.favoris()`, `Media.favoris()`, `Gifts.favoris()` → `[{ type, id, nom, sous, icon, ouvrir: () => void }]`.
- Existant, inchangé : `Activities.tirage({ mode, mood })`, `Mood.joursSansLien()`, `Mood.pluVide(7)`, `Ctx.weather()`.

**Sortir → style** (agenda)
- `Cal.add(ev)` accepte en plus `ev.sous` (le `kind` d'activité : `restaurant`, `bar`, `apero`, `cinema`, `concert`, `sport`, `randonnee`…), `ev.person` (id de `people`) et `ev.ref` (`{ mod: 'activities'|'bonsplans'|'brief', id }`), et les enregistre dans `calendarEvents`.
- `Cal.dayEvents(day)` → `[{ title, start, end, source: 'ever'|'google', kind, sous, person }]` ; `kind` vaut `'activite'`, `'media'`, `'cadeau'` ou `'autre'`.
- Règle de lecture côté style : `kind === 'media'` n'impose jamais de mood ; `sous` dans `restaurant|bar|apero|concert|vernissage|brunch` → `soiree` ; `sous` dans `sport|tennis|randonnee|velo|piscine|golf` → `sport` ; sinon les mots du titre (Google), comme aujourd'hui.

**Manger-forme → sortir**
- `Food.noterDehors({ nom, kind, venue, slot })` : ouvre une feuille d'ajout pré-remplie, rien n'est écrit sans validation ; `slot` facultatif (calculé par l'heure).

**Manger-forme → coque**
- `Food.objectifJour(day = aujourd'hui)` → `{ kcal, water, prot, bonus: { kcal, water, raison: 'séance de 45 min' } | null }`. `Food.goals()` reste l'objectif de base.
- `Codex.faisables(tab, n)` → `[{ id, nom, kcal }]` (faisables avec le stock, favoris d'abord).
- `FoodRoulette.moment()` → carte « On mange quoi ? » entre 11 h 30 et 13 h 30 si rien n'est noté à midi, sinon `null`.
- `Health.momentSemaine()` → `{ feu, phrase, lignes: [{ titre, valeur }] }` sur 7 jours (pour N2).
- `Codex.favoris()`, `FoodRoulette.favoris()` → même forme que les autres favoris.
- `Sport.semaine(7)`, `Sport.nouvelleSeance(day)`, `Food.summary(7)`, `Health.bilan()` : existants, inchangés.
- Entrée `meals` : nouveau champ facultatif `verres` (nombre de verres standard, 10 g d'alcool pur).

**Style → coque**
- `Outfits.semaine()` → `{ portees: n, dormantes: n, tenue: { id, nom } | null /* la plus portée */ }`.
- `Outfits.favoris()` → même forme que les autres favoris.
- Existant, inchangé : `Outfits.porter()`, `Outfits.duJour()`.

**Journal** (`Store.log`) : aucune famille nouvelle n'est nécessaire.
Familles conservées : `tenue`, `activite`, `humeur`, `humeur-tire`,
`tirage`, `meal`, `sport`, `aliment`, `media`, `like`, `dislike`,
`cadeau`, `cadeau-offert`, `calendrier`, `bonplan-vote`, `bonplan-vu`.
`codex-open` disparaît du journal (B5). `activite` gagne un champ
facultatif `person` (C12).

### 5.4 Tests par zone

Commun : `python3 -m http.server 8700`, Playwright chromium 390x844,
réseau externe bloqué (`ctx.route` : tout ce qui n'est pas
`localhost:8700` est refusé, Open-Meteo simulé), `AI.json` simulé
(réponse type, puis panne), `Cloud` simulé (`ready()` vrai,
`putSettings`/`putCollection` comptés). Données injectées dans
`localStorage` (`ever.v1.s.*`, `ever.v1.c.*`). Zéro erreur console
hors ressources externes refusées.

- **coque** : B3, un relevé météo ne marque plus `settings` sale ; B4, 30 clés `bp:` anciennes injectées → purgées au boot, absentes de `putSettings` ; B5, 20 fiches ouvertes → 0 appel `putCollection('history')` ; cartes de moment, jamais plus de 2, ✕ masque pour la journée ; Aujourd'hui tient toujours en 1,5 écran ; C16, humeur 1/5 → ligne « Envie de voir quelqu'un ? », une seule fois par jour.
- **sortir** : `Cal.dayEvents` rend `sous` et `person` ; un ancien `calendarEvents` sans `sous` reste lu ; B6, ouvrir Ville ne fait plus avancer la quête ; `Gifts.prochains` sur une date au 29 février ; C12, « Avec qui ? » Léa → ligne « Dernier moment ensemble ».
- **manger-forme** : C1, Mojito noté → `Health.bilan()` compte 1,6 verre (selon l'abv) sans saisie, et une saisie manuelle de 3 l'emporte (max) ; B2, Alimentation sur hier puis Délices → kcal d'aujourd'hui ; C4, séance de 320 kcal → anneau « sur 2 720 » et Moi > Objectifs toujours à 2 400 après enregistrement ; N3, Wake Lock absent → pas d'erreur ; N4, cocher « Citron vert » → stock du Bar coché.
- **style** : B1, événement `kind:'media'` « Soirée cinéma » → aucun mood ; `kind:'activite'`, `sous:'restaurant'` sans mot-clé dans le titre → Soirée ; N10, une pièce jamais portée → bonus visible dans le pourquoi.

---

## 6. Ce qu'il ne faut PAS faire

- **Pas de nouvelle section permanente pour un lien.** Un lien se voit dans une ligne existante, un toast, une carte de moment (2 au plus) ou un pré-remplissage. Si un lien exige un bloc de plus sur un écran, il est mal conçu.
- **Pas plus de 2 cartes de moment**, et aucune carte qui ne mène pas à l'écran propriétaire. Aujourd'hui reste sous 1,5 écran.
- **Pas d'écran en double** : « Mes favoris » et le bilan du dimanche sont des feuilles qui renvoient aux écrans propriétaires ; aucun ne recopie une fiche.
- **Pas de somme de deux sources pour un même chiffre** (eau, cafés, alcool) : on prend le maximum de la saisie et du journal, et on dit d'où vient la valeur.
- **Ne pas enregistrer l'objectif du jour ajusté** dans `nutriGoals` (piège de `settings.js:524`).
- **Pas d'injonction ni de diagnostic** dans C2, C8, C16, N9 : « à surveiller », « pas un avis médical », jamais « tu bois trop » ni « tu es déprimé ». Une humeur basse ouvre une proposition, pas une alerte.
- **Pas de nouvelle famille de journal** ni de nouveau `Store.log` à chaque ouverture d'écran (B5). Le journal sert aux moments vécus.
- **Pas d'IA obligatoire** : chaque lien et chaque fonction ont leur repli local ; aucun appel IA nouveau au chargement d'Aujourd'hui.
- **Ne pas laisser l'agenda imposer un mood depuis un titre seul** quand le type est connu (B1), et ne jamais laisser l'IA recomposer la tenue du jour à partir des pièces quand des tenues existent.
- **Ne pas toucher au CSS global dans les zones** (`tokens`, `aurora`, `finition`, `components`) : c'est l'assemblage qui fusionne et qui retire les `!important`.
- **Ne pas casser les anciennes routes ni les anciens objets** : `calendarEvents` sans `sous`, `outfit.mood`, `meals` sans `verres`, `media` sans `nouvelleSaison` restent lus.
- **Ne pas synchroniser de nouveaux caches** : tout cache daté ou recalculable va en préfixe local.
- **Ne pas reprendre les idées rejetées** de DESIGN §4 et PLAN phase 5 sans raison nouvelle (la seule reprise ici : N9, rendue possible par C1 et la caféine automatiques).
