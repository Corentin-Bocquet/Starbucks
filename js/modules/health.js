/* ============================================================
   EVER : Sante

   Point d'honnetete, ecrit une fois pour toutes : HealthKit est
   une API native iOS. Aucune page web, aucune PWA, aucun
   connecteur ne peut lire Apple Santé en direct. Ce n'est pas une
   limite de cette application, c'est une limite d'iOS.

   Le seul chemin qui existe reellement :
     Sante > photo de profil > Exporter toutes les données
     -> export.zip -> on le depose ici.

   Ce module lit ce fichier, agrege tout par jour, et garde ensuite
   les données en local. On peut reimporter un nouvel export quand
   on veut : seules les journées plus recentes sont ajoutées.

   Une saisie manuelle rapide couvre les jours entre deux exports.
   ============================================================ */
(function (global) {
  'use strict';

  const FFLATE = 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js';

  /* Types HealthKit retenus. Le reste est ignore volontairement :
     un export contient des centaines de types dont la plupart
     n'apportent rien a une lecture quotidienne. */
  const TYPES = {
    HKQuantityTypeIdentifierStepCount:              { k: 'steps',    agg: 'sum',  label: 'Pas',                icon: 'steps' },
    HKQuantityTypeIdentifierDistanceWalkingRunning: { k: 'distance', agg: 'sum',  label: 'Distance',           icon: 'map',    unit: 'km' },
    HKQuantityTypeIdentifierActiveEnergyBurned:     { k: 'active',   agg: 'sum',  label: 'Énergie active',     icon: 'flame',  unit: 'kcal' },
    HKQuantityTypeIdentifierBasalEnergyBurned:      { k: 'basal',    agg: 'sum',  label: 'Métabolisme de base', icon: 'flame', unit: 'kcal' },
    HKQuantityTypeIdentifierFlightsClimbed:         { k: 'floors',   agg: 'sum',  label: 'Étages',             icon: 'activity' },
    HKQuantityTypeIdentifierAppleExerciseTime:      { k: 'exercise', agg: 'sum',  label: 'Exercice',           icon: 'dumbbell', unit: 'min' },
    HKQuantityTypeIdentifierAppleStandTime:         { k: 'stand',    agg: 'sum',  label: 'Debout',             icon: 'clock',  unit: 'min' },
    HKQuantityTypeIdentifierHeartRate:              { k: 'hr',       agg: 'avg',  label: 'Fréquence cardiaque', icon: 'pulse', unit: 'bpm' },
    HKQuantityTypeIdentifierRestingHeartRate:       { k: 'hrRest',   agg: 'avg',  label: 'FC au repos',        icon: 'pulse',  unit: 'bpm' },
    HKQuantityTypeIdentifierWalkingHeartRateAverage:{ k: 'hrWalk',   agg: 'avg',  label: 'FC à la marche',     icon: 'pulse',  unit: 'bpm' },
    HKQuantityTypeIdentifierHeartRateVariabilitySDNN:{ k: 'hrv',     agg: 'avg',  label: 'Variabilite (VFC)',  icon: 'pulse',  unit: 'ms' },
    HKQuantityTypeIdentifierVO2Max:                 { k: 'vo2',      agg: 'last', label: 'VO2 max',            icon: 'activity', unit: 'ml/kg/min' },
    HKQuantityTypeIdentifierRespiratoryRate:        { k: 'resp',     agg: 'avg',  label: 'Respiration',        icon: 'water',  unit: '/min' },
    HKQuantityTypeIdentifierOxygenSaturation:       { k: 'spo2',     agg: 'avg',  label: 'Oxygene sanguin',    icon: 'water',  unit: '%' },
    HKQuantityTypeIdentifierBodyMass:               { k: 'weight',   agg: 'last', label: 'Poids',              icon: 'scale',  unit: 'kg' },
    HKQuantityTypeIdentifierBodyFatPercentage:      { k: 'fat',      agg: 'last', label: 'Masse grasse',       icon: 'scale',  unit: '%' },
    HKQuantityTypeIdentifierLeanBodyMass:           { k: 'lean',     agg: 'last', label: 'Masse maigre',       icon: 'scale',  unit: 'kg' },
    HKQuantityTypeIdentifierDietaryWater:           { k: 'hkWater',  agg: 'sum',  label: 'Eau',                icon: 'water',  unit: 'ml' },
    HKQuantityTypeIdentifierBloodPressureSystolic:  { k: 'bpSys',    agg: 'avg',  label: 'Tension systolique', icon: 'pulse' },
    HKQuantityTypeIdentifierBloodPressureDiastolic: { k: 'bpDia',    agg: 'avg',  label: 'Tension diastolique', icon: 'pulse' },
    HKCategoryTypeIdentifierSleepAnalysis:          { k: 'sleep',    agg: 'dur',  label: 'Sommeil',            icon: 'moon',   unit: 'min' },
    HKCategoryTypeIdentifierMindfulSession:         { k: 'mindful',  agg: 'dur',  label: 'Meditation',         icon: 'leaf',   unit: 'min' }
  };

  const WORKOUTS = {
    HKWorkoutActivityTypeRunning: 'Course', HKWorkoutActivityTypeWalking: 'Marche',
    HKWorkoutActivityTypeCycling: 'Velo', HKWorkoutActivityTypeSwimming: 'Natation',
    HKWorkoutActivityTypeTraditionalStrengthTraining: 'Musculation',
    HKWorkoutActivityTypeFunctionalStrengthTraining: 'Renforcement',
    HKWorkoutActivityTypeHighIntensityIntervalTraining: 'HIIT',
    HKWorkoutActivityTypeYoga: 'Yoga', HKWorkoutActivityTypeElliptical: 'Elliptique',
    HKWorkoutActivityTypeRowing: 'Rameur', HKWorkoutActivityTypeHiking: 'Randonnée',
    HKWorkoutActivityTypeTennis: 'Tennis', HKWorkoutActivityTypeSoccer: 'Football',
    HKWorkoutActivityTypeBasketball: 'Basket', HKWorkoutActivityTypeDownhillSkiing: 'Ski',
    HKWorkoutActivityTypeSnowboarding: 'Snowboard', HKWorkoutActivityTypeCoreTraining: 'Gainage',
    HKWorkoutActivityTypeOther: 'Autre'
  };

  let root = null;
  let range = 7;

  /* ============================================================
     Le catalogue des mesures

     Avant, six champs figes, tous affiches, tous vides pour la
     plupart : la page montrait surtout des trous. Le principe est
     inverse maintenant. On propose beaucoup de mesures, on n'en
     impose aucune, et l'application n'affiche QUE celles qui ont
     ete renseignees. Une mesure jamais remplie n'existe pas.

     `cle`      identifiant stocke dans la journee
     `nom`      ce qu'on lit a l'ecran
     `unite`    suffixe affiche sous le chiffre
     `art`      l'illustration de la tuile
     `fmt`      mise en forme du chiffre
     `bas`      vrai quand baisser est un progres (FC, poids, tour de taille)
     `pas`      le pas du champ numerique
     `groupe`   pour ranger le formulaire de saisie
     ============================================================ */
  const METRIQUES = [
    { cle: 'steps',    nom: 'Pas',            groupe: 'Activité', art: 'pas',      teinte: '#3FAE79', unite: '',     fmt: (v) => UI.fmt.n(v) },
    { cle: 'exercise', nom: 'Exercice',       groupe: 'Activité', art: 'eclair',   teinte: '#D98324', unite: 'min',  fmt: (v) => Math.round(v) },
    { cle: 'active',   nom: 'Énergie active', groupe: 'Activité', art: 'flamme',   teinte: '#E0653C', unite: 'kcal', fmt: (v) => UI.fmt.n(v) },
    { cle: 'standing', nom: 'Heures debout',  groupe: 'Activité', art: 'personne', teinte: '#4F9D8C', unite: 'h',    fmt: (v) => v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v), pas: '0.5' },
    { cle: 'distance', nom: 'Distance',       groupe: 'Activité', art: 'lieu',     teinte: '#3D95D8', unite: 'km',   fmt: (v) => v.toFixed(1).replace('.', ','), pas: '0.1' },

    { cle: 'sleep',    nom: 'Sommeil',        groupe: 'Récupération', art: 'lune', teinte: '#8F76D0', unite: 'h',    fmt: (v) => (v / 60).toFixed(1).replace('.', ','), stockeEnMinutes: true },
    { cle: 'hrRest',   nom: 'FC au repos',    groupe: 'Récupération', art: 'coeur', teinte: '#C6402F', unite: 'bpm', fmt: (v) => Math.round(v), bas: true },
    { cle: 'hrv',      nom: 'Variabilité',    groupe: 'Récupération', art: 'eclair', teinte: '#3D95D8', unite: 'ms', fmt: (v) => Math.round(v) },
    { cle: 'spo2',     nom: 'Oxygène du sang', groupe: 'Récupération', art: 'goutte', teinte: '#4A9BE0', unite: '%', fmt: (v) => Math.round(v) },
    { cle: 'energie',  nom: 'Énergie ressentie', groupe: 'Récupération', art: 'etoile', teinte: '#C8A22C', unite: 'sur 10', fmt: (v) => Math.round(v), max: 10 },
    { cle: 'humeur',   nom: 'Moral',          groupe: 'Récupération', art: 'coeur',   teinte: '#B0264F', unite: 'sur 10', fmt: (v) => Math.round(v), max: 10 },
    { cle: 'stress',   nom: 'Stress',         groupe: 'Récupération', art: 'flamme',  teinte: '#8A5A2B', unite: 'sur 10', fmt: (v) => Math.round(v), max: 10, bas: true },

    /* Le cœur et le souffle : importés d'Apple Santé (tensiomètre,
       montre) mais jamais montrés avant. Une mesure sans tuile est
       une mesure perdue, surtout la tension. */
    { cle: 'bpSys',    nom: 'Tension (haute)', groupe: 'Cœur', art: 'coeur', teinte: '#C6402F', unite: 'mmHg', fmt: (v) => Math.round(v), bas: true },
    { cle: 'bpDia',    nom: 'Tension (basse)', groupe: 'Cœur', art: 'coeur', teinte: '#9E3326', unite: 'mmHg', fmt: (v) => Math.round(v), bas: true },
    { cle: 'resp',     nom: 'Respiration',     groupe: 'Cœur', art: 'goutte', teinte: '#4A9BE0', unite: '/min', fmt: (v) => Math.round(v) },
    { cle: 'vo2',      nom: 'VO2 max',         groupe: 'Cœur', art: 'eclair', teinte: '#3FAE79', unite: 'ml/kg/min', fmt: (v) => v.toFixed(1).replace('.', ','), pas: '0.1' },

    { cle: 'weight',   nom: 'Poids',          groupe: 'Corps', art: 'balance',  teinte: '#43A86B', unite: 'kg', fmt: (v) => v.toFixed(1).replace('.', ','), pas: '0.1', bas: true },
    { cle: 'bodyFat',  nom: 'Masse grasse',   groupe: 'Corps', art: 'balance',  teinte: '#B37814', unite: '%',  fmt: (v) => v.toFixed(1).replace('.', ','), pas: '0.1', bas: true },
    { cle: 'muscle',   nom: 'Masse musculaire', groupe: 'Corps', art: 'haltere', teinte: '#1F4E79', unite: 'kg', fmt: (v) => v.toFixed(1).replace('.', ','), pas: '0.1' },
    { cle: 'taille',   nom: 'Tour de taille', groupe: 'Corps', art: 'balance',  teinte: '#6B5330', unite: 'cm', fmt: (v) => v.toFixed(1).replace('.', ','), pas: '0.5', bas: true },
    { cle: 'bras',     nom: 'Tour de bras',   groupe: 'Corps', art: 'haltere',  teinte: '#2F6B5A', unite: 'cm', fmt: (v) => v.toFixed(1).replace('.', ','), pas: '0.5' },
    { cle: 'cuisse',   nom: 'Tour de cuisse', groupe: 'Corps', art: 'velo',     teinte: '#4F5D8C', unite: 'cm', fmt: (v) => v.toFixed(1).replace('.', ','), pas: '0.5' },

    { cle: 'eau',      nom: 'Eau',            groupe: 'Autres', art: 'goutte',   teinte: '#3D95D8', unite: 'L',  fmt: (v) => v.toFixed(1).replace('.', ','), pas: '0.1' },
    { cle: 'cafe',     nom: 'Cafés',          groupe: 'Autres', art: 'tasse',    teinte: '#8A4B1E', unite: '',   fmt: (v) => Math.round(v), bas: true },
    { cle: 'alcool',   nom: 'Verres d\'alcool', groupe: 'Autres', art: 'verre',  teinte: '#6B2A4E', unite: '',   fmt: (v) => Math.round(v * 10) % 10 ? (Math.round(v * 10) / 10).toFixed(1).replace('.', ',') : Math.round(v), bas: true, pas: '0.1' },
    { cle: 'ecrans',   nom: 'Temps d\'écran', groupe: 'Autres', art: 'appareil', teinte: '#5A6371', unite: 'h',  fmt: (v) => v.toFixed(1).replace('.', ','), pas: '0.5', bas: true }
  ];

  const metrique = (k) => METRIQUES.find((m) => m.cle === k) || null;
  const GROUPES = ['Activité', 'Récupération', 'Cœur', 'Corps', 'Autres'];

  /* ============================================================
     Les alias de clés

     L'import Apple Santé et la synchro écrivent les noms de
     HealthKit (`fat`, `lean`, `stand`, `hkWater`), la saisie et
     l'affichage utilisent les noms de l'appli (`bodyFat`, `muscle`,
     `standing`, `eau`). Sans pont, la masse grasse de la balance
     connectée restait invisible. On traduit à la lecture, sans
     toucher aux données stockées : la saisie à la main garde la
     priorité quand les deux existent.
     ============================================================ */
  const ALIAS = [
    { cle: 'bodyFat',  src: 'fat',     conv: (v) => v <= 1 ? v * 100 : v },   /* HealthKit donne parfois 0,22 pour 22 % */
    { cle: 'muscle',   src: 'lean',    conv: (v) => v },
    { cle: 'standing', src: 'stand',   conv: (v) => Math.round(v / 6) / 10 }, /* minutes vers heures */
    { cle: 'eau',      src: 'hkWater', conv: (v) => Math.round(v / 100) / 10 } /* millilitres vers litres */
  ];
  function avecAlias(d) {
    let out = d;
    ALIAS.forEach((a) => {
      if ((d[a.cle] == null || d[a.cle] === '') && d[a.src] != null && d[a.src] !== '' && isFinite(Number(d[a.src]))) {
        if (out === d) out = Object.assign({}, d);
        out[a.cle] = a.conv(Number(d[a.src]));
      }
    });
    return out;
  }

  /* La liste des mesures qui ont au moins une valeur enregistree.
     C'est elle qui decide de ce que la page affiche. */
  function metriquesRenseignees(jours) {
    return METRIQUES.filter((m) => jours.some((d) => d[m.cle] != null && d[m.cle] !== ''));
  }

  /* ============================================================
     Le journal d'Alimentation, lu par Santé (C7)

     L'eau, les cafés et les verres d'alcool se notent déjà dans
     Alimentation (« + 25 cl », « J'ai bu ça »). Santé les lit au
     lieu de les redemander : une seule mesure par chiffre. Une
     saisie à la main reste possible ; pour un jour, on garde la plus
     grande des deux, jamais la somme, et `_journal` dit d'où vient
     la valeur. Rien n'est écrit : c'est une lecture.
     ============================================================ */
  const JOURNAL_JOURS = 60;
  let memo = null;
  if (Store.on) Store.on('*', (evt) => {
    if (/^coll:(healthDays|meals)$/.test(evt) || /^setting:water\./.test(evt)) memo = null;
  });
  function journaux() {
    if (!global.Food || typeof Food.journal !== 'function') return {};
    const debut = UI.day.add(UI.day.today(), -(JOURNAL_JOURS - 1));
    const par = {};
    Store.all('meals').forEach((m) => { if (m && m.day >= debut) (par[m.day] || (par[m.day] = [])).push(m); });
    const out = {};
    for (let i = 0; i < JOURNAL_JOURS; i++) {
      const k = UI.day.add(UI.day.today(), -i);
      const j = Food.journal(k, par[k] || []);
      if (j.eau > 0 || j.cafes > 0 || j.verres > 0) out[k] = j;
    }
    return out;
  }
  function avecJournal(d, j) {
    if (!j) return d;
    const out = Object.assign({}, d), src = {};
    const eauL = j.eau > 0 ? Math.round(j.eau / 100) / 10 : null;
    if (eauL != null && !(Number(out.eau) >= eauL)) { out.eau = eauL; src.eau = true; }
    if (j.cafes > 0 && !(Number(out.cafe) >= j.cafes)) { out.cafe = j.cafes; src.cafe = true; }
    if (j.verres > 0 && !(Number(out.alcool) >= j.verres)) { out.alcool = j.verres; src.alcool = true; }
    if (Object.keys(src).length) out._journal = src;
    return out;
  }
  function daily() {
    if (memo && Date.now() - memo.at < 3000) return memo.val;
    const lignes = Store.all('healthDays').map(avecAlias);
    const js = journaux();
    jsMemo = js;
    const vus = new Set();
    const val = lignes.map((d) => { vus.add(d.day); return avecJournal(d, js[d.day]); });
    /* Un jour sans saisie Santé mais avec de l'eau ou un café notés. */
    Object.keys(js).forEach((k) => { if (!vus.has(k)) val.push(avecJournal({ day: k }, js[k])); });
    memo = { at: Date.now(), val: val };
    return val;
  }
  let jsMemo = {};
  /* Le journal d'un jour (lu avec daily, donc sur 60 jours). */
  const journalDu = (k) => { daily(); return jsMemo[k] || null; };
  const dayOf = (k) => daily().find((d) => d.day === k) || null;
  /* La saisie de ce jour, telle qu'enregistrée (sans le journal). */
  const saisieDe = (k) => Store.all('healthDays').find((d) => d.day === k) || null;
  const goals = () => Object.assign({ steps: 10000, exercise: 30, active: 500, sleep: 450 }, Store.get('healthGoals', {}));

  function lastDays(n) {
    const map = {}; daily().forEach((d) => map[d.day] = d);
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const k = UI.day.add(UI.day.today(), -i);
      out.push(map[k] || { day: k });
    }
    return out;
  }

  /* ============================================================
     Rendu
     ============================================================ */
  function mount(el) {
    root = el; render();
    /* Les chiffres envoyés par l'iPhone arrivent tout seuls : on va
       les chercher à chaque ouverture, au plus toutes les 10 minutes. */
    const s = Store.get('healthSync', null);
    if (s && Date.now() - (s.pull || 0) > 10 * 60e3) tirer(true);
  }

  /* ============================================================
     Apple Santé en automatique

     iOS interdit à une page web de LIRE Santé, mais rien n'empêche
     l'iPhone d'ENVOYER ses chiffres. Un Raccourci programmé le soir,
     ou l'app Health Auto Export, les poste sur la fonction serveur
     `ever-sante` (sql/edge/ever-sante.ts). L'appli les récupère ici.

     Pas besoin de compte : l'appareil tire un jeton secret au
     hasard, qui sert d'adresse privée. Qui n'a pas le jeton ne
     voit rien.
     ============================================================ */
  const CLES_SANTE = ['steps', 'distance', 'active', 'basal', 'floors', 'exercise', 'stand', 'hr', 'hrRest', 'hrWalk',
    'hrv', 'vo2', 'resp', 'spo2', 'weight', 'fat', 'lean', 'hkWater', 'bpSys', 'bpDia', 'sleep', 'mindful'];

  function jeton() {
    let t = Store.get('healthToken', '');
    if (!t) {
      const a = new Uint8Array(24);
      crypto.getRandomValues(a);
      t = btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      Store.set('healthToken', t);
    }
    return t;
  }
  function adresseSync() {
    return ((global.EVER_CONFIG || {}).supabaseUrl || '') + '/functions/v1/ever-sante?t=' + jeton();
  }

  async function tirer(silencieux) {
    let r;
    try {
      r = await fetch(adresseSync() + '&since=' + UI.day.add(UI.day.today(), -120));
    } catch (e) {
      if (!silencieux) UI.toast('Pas de réseau pour le moment');
      return 0;
    }
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.ok) { if (!silencieux) UI.toast('Synchro impossible pour le moment'); return 0; }

    const existants = {};
    Store.all('healthDays').forEach((d) => existants[d.day] = d);
    let n = 0, dernier = null;
    (j.days || []).forEach((x) => {
      const row = { day: x.day };
      CLES_SANTE.forEach((k) => { if (x[k] != null) row[k] = x[k]; });
      if (Object.keys(row).length < 2) return;
      if (existants[x.day]) Store.put('healthDays', existants[x.day].id, row);
      else Store.add('healthDays', row);
      n++; dernier = x;
    });
    const avant = Store.get('healthSync', null) || {};
    Store.set('healthSync', {
      pull: Date.now(), jours: n || avant.jours || 0,
      recu: dernier ? dernier._at : avant.recu || null,
      src: dernier ? dernier._src : avant.src || null
    });
    if (n) Store.set('healthInsight', null);
    if (root && root.isConnected) render();
    if (!silencieux) UI.toast(n ? n + (n > 1 ? ' journées à jour' : ' journée à jour') : 'Rien de reçu pour l\'instant');
    return n;
  }

  function depuis(iso) {
    if (!iso) return 'jamais';
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 2) return "à l'instant";
    if (m < 60) return 'il y a ' + m + ' min';
    const h = Math.round(m / 60);
    if (h < 48) return 'il y a ' + h + ' h';
    return 'il y a ' + Math.round(h / 24) + ' jours';
  }

  /* La connexion en une ligne, qui dit si ça marche. */
  function ligneConnexion() {
    const s = Store.get('healthSync', null);
    if (s && s.recu) {
      return '<div class="panel santelien on">' +
        '<span class="pastille">' + Icon('heart', 18) + '</span>' +
        '<span class="tx"><b>Apple Santé connecté</b><small>Dernier envoi ' + UI.esc(depuis(s.recu)) + '</small></span>' +
        '<button class="iconbtn" data-act="tirer" aria-label="Actualiser">' + Icon('refresh', 18) + '</button>' +
        '</div>';
    }
    return '<button class="panel santelien" data-act="connecter">' +
      '<span class="pastille">' + Icon('heart', 18) + '</span>' +
      '<span class="tx"><b>Connecter Apple Santé</b><small>' +
        (s ? 'En attente du premier envoi de ton iPhone' : 'Tes pas, ton sommeil et ton cœur, chaque jour, tout seuls') +
      '</small></span>' + Icon('next', 17) + '</button>';
  }

  /* En surface, seulement quand il y a quelque chose à faire : une
     connexion commencée qui n'a rien reçu, ou plus rien depuis 48 h.
     Le reste du temps, la ligne vit dans « Sources et données ». */
  function bandeauSync() {
    const s = Store.get('healthSync', null);
    if (!s) return '';
    const vieux = s.recu && Date.now() - new Date(s.recu).getTime() > 48 * 3600e3;
    if (s.recu && !vieux) return '';
    return '<div class="section" style="padding-top:10px">' + ligneConnexion() + '</div>';
  }

  function etape(n, t, sous) {
    return '<div class="rowitem"><span class="ic">' + n + '</span><span class="tx"><b style="font-weight:600">' + t + '</b>' +
      (sous ? '<small>' + sous + '</small>' : '') + '</span></div>';
  }

  function connecter() {
    const url = adresseSync();
    Store.set('healthSync', Store.get('healthSync', null) || { pull: 0, jours: 0, recu: null });
    UI.openSheet(
      '<div class="mbody" style="padding-top:6px">' +
        '<h2 style="font-size:22px">Connecter Apple Santé</h2>' +
        '<p class="mdesc">Ton iPhone envoie ses chiffres à EVER chaque jour. Tu règles ça une fois, ensuite tu n\'y touches plus.</p>' +
        '<div class="panel" style="margin-top:14px">' +
          '<small class="muted" style="display:block;margin-bottom:6px">Ton adresse privée (ne la partage pas)</small>' +
          '<code style="display:block;font-size:11.5px;word-break:break-all;line-height:1.45">' + UI.esc(url) + '</code>' +
          '<button class="btn primary block" style="margin-top:10px" data-copier>' + Icon('link', 16) + 'Copier l\'adresse</button>' +
        '</div>' +

        '<div class="sechead" style="margin-top:18px"><h2 style="font-size:16px">Option 1 · La plus simple</h2><span>Health Auto Export</span></div>' +
        '<div class="list">' +
          etape(1, 'Installe <a href="https://apps.apple.com/app/health-auto-export-json-csv/id1115567069" target="_blank" rel="noopener">Health Auto Export</a>', 'L\'automatisation REST fait partie de l\'offre payante (quelques euros)') +
          etape(2, 'Automatisations, puis « Nouvelle », type « REST API »') +
          etape(3, 'Colle ton adresse dans URL, format JSON', 'Données : Health Metrics · Période : depuis la dernière synchro') +
          etape(4, 'Active-la, puis touche « Exporter maintenant »', 'Ensuite elle envoie toute seule') +
        '</div>' +

        '<div class="sechead" style="margin-top:18px"><h2 style="font-size:16px">Option 2 · Gratuite</h2><span>Raccourcis iPhone</span></div>' +
        '<div class="list">' +
          etape(1, 'Raccourcis, onglet Automatisation, « + »', '« Heure de la journée », 22:00, Quotidiennement, « Exécuter immédiatement »') +
          etape(2, 'Action « Rechercher des échantillons de santé »', 'Type : Nombre de pas · Date de début : aujourd\'hui') +
          etape(3, 'Action « Calculer des statistiques » : Somme', 'Refais 2 et 3 pour Énergie active (Somme) et FC au repos (Moyenne)') +
          etape(4, 'Action « Dictionnaire »', 'Clés : steps, active, hrRest (et weight, sleepH si tu veux), chacune reliée à son résultat') +
          etape(5, 'Action « Obtenir le contenu de l\'URL »', 'Colle l\'adresse · Méthode POST · Corps JSON · Fichier : le Dictionnaire') +
        '</div>' +

        '<button class="btn block lg" style="margin-top:16px" data-verifier>' + Icon('refresh', 17) + 'Vérifier la connexion</button>' +
        '<button class="btn ghost block" style="margin-top:8px" data-act-import>' + Icon('upload', 16) + 'Plutôt importer un export complet</button>' +
        '<p class="aide">Les chiffres arrivent sur ton adresse privée, puis dans l\'appli à chaque ouverture de Santé.</p>' +
      '</div>');
    const sh = document.getElementById('sheet');
    if (!sh) return;
    const c = sh.querySelector('[data-copier]'); if (c) c.onclick = () => UI.copy(url);
    const v = sh.querySelector('[data-verifier]'); if (v) v.onclick = async () => {
      v.disabled = true;
      const n = await tirer(true);
      v.disabled = false;
      if (n) { UI.closeSheet(); UI.toast('Apple Santé est connecté'); }
      else UI.toast('Rien reçu pour l\'instant. Lance l\'envoi sur l\'iPhone, puis réessaie.');
    };
    const im = sh.querySelector('[data-act-import]'); if (im) im.onclick = () => { UI.closeSheet(); importFlow(); };
  }

  /* Le jour affiche. Comme dans l'alimentation, on peut remonter :
     on oublie souvent de saisir le soir meme, et les donnees sont
     encore la le lendemain. */
  let jour = UI.day.today();

  function render() {
    /* Une saisie lancée depuis Aujourd'hui, avant toute visite de
       Santé : rien à redessiner. */
    if (!root) return;
    const days = lastDays(range);
    const today = dayOf(jour) || { day: jour };
    const has = daily().length > 0;
    const rien = !has && !Store.all('meals').length;
    const b = calculBilan(jour);

    /* Ce qu'on vient chercher d'abord : est-ce que ça va ? Le bilan
       passe donc en tête, juste sous la barre de jour, puis les
       quatre mesures du quotidien, le sport et les deux gestes.
       Tout le reste se replie. */
    const tendances = has ? trendBlock(days) + workoutsBlock() : '';
    const nuits = has ? nuitsComparees() : null;
    const nSignaux = b.lignes.length + b.autres.length;
    const sync = Store.get('healthSync', null);
    root.innerHTML = '<div class="wrap">' +
      barreJour() +
      (rien ? onboarding() : carteBilan(b) + tuilesMesures()) +
      ligneSport() +
      (rien ? '' : actionsSante()) +
      bandeauSync() +
      (rien ? '' : '<div class="section replis">' +
        (tendances ? repli('tendances', 'Tendances', range === 365 ? 'Sur un an' : 'Sur ' + range + ' jours', rangeBar() + tendances) : '') +
        (nuits ? repli('nuits', 'Tes nuits', nuits.lignes.some((l) => l.ecart != null) ? 'Ce qui les allonge ou les raccourcit' : nuits.n + ' nuits notées sur 30 jours', nuitsHtml(nuits)) : '') +
        repli('ia', 'Explique-moi (IA)', 'Un verdict et trois actions', insightContenu()) +
        (b.vide ? '' : repli('signaux', 'Signaux à surveiller',
          nSignaux ? pluriel(nSignaux, 'signal', 'signaux') + ' · ' + pluriel(b.ok.length, 'point va bien', 'points vont bien')
            : 'Aucun signal · ' + pluriel(b.ok.length, 'point va bien', 'points vont bien'),
          signauxHtml(b, today))) +
        repli('donnees', 'Sources et données',
          sync && sync.recu ? 'Apple Santé connecté · ' + depuis(sync.recu) : 'Connexion, import, effacement', sourcesBlock()) +
      '</div>') +
      '</div>';
    bind();
  }

  /* ============================================================
     La barre de jour

     Le sport et la sante n'avaient aucun moyen de revenir en
     arriere : une journee oubliee etait perdue, alors que les
     donnees, elles, sont encore la le lendemain. On reprend la
     barre de l'alimentation, a l'identique, pour que le geste
     soit le meme partout.
     ============================================================ */
  function barreJour() {
    const demain = UI.day.add(jour, 1);
    const futur = demain > UI.day.today();
    return '<div class="barrejour">' +
      '<button data-jour="-1" aria-label="Jour précédent">' + Icon('back', 17) + '</button>' +
      '<span class="tx"><b>' + UI.esc(UI.day.label(jour)) + '</b>' +
        (saisieDe(jour) ? '<small>Journée renseignée</small>' : '<small>Rien de noté</small>') + '</span>' +
      '<button data-jour="1" aria-label="Jour suivant"' + (futur ? ' disabled' : '') + '>' + Icon('next', 17) + '</button>' +
      '</div>';
  }

  /* ============================================================
     Le score du jour (l'ancien anneau « forme »)

     Ce n'est pas un chiffre magique : la moyenne de ce qui est
     atteint par rapport à TES objectifs (pas, sommeil, exercice),
     sur les mesures qu'on a pour ce jour. Il ne s'affiche plus en
     surface : on le retrouve dans « Signaux à surveiller ».
     ============================================================ */
  function forme(d) {
    const g = goals(), parts = [];
    if (d.steps != null) parts.push(Math.min(1, d.steps / g.steps));
    if (d.sleep != null) parts.push(Math.min(1, d.sleep / g.sleep));
    if (d.exercise != null) parts.push(Math.min(1, d.exercise / g.exercise));
    if (d.active != null) parts.push(Math.min(1, d.active / g.active));
    if (!parts.length) return null;
    return Math.round(100 * parts.reduce((a, b) => a + b, 0) / parts.length);
  }

  /* Pas de donnée : un trait dessiné, centré, plutôt qu'un caractère. */
  const TIRET = '<i class="tiret" role="img" aria-label="Pas de donnée"></i>';
  const valeur = (v) => v === '–' ? '<b class="tabnum vide">' + TIRET + '</b>' : '<b class="tabnum">' + UI.esc(v) + '</b>';

  /* ============================================================
     Les quatre tuiles, datées

     Une valeur sans date ment : 80 kg pesés il y a deux mois ne
     sont pas le poids du jour, et les pas d'hier ne sont pas ceux
     d'aujourd'hui. Chaque tuile prend la dernière mesure connue
     jusqu'au jour affiché, et dit son âge.
     ============================================================ */
  function tuilesMesures() {
    const T = [
      ['Sommeil', 'sleep', 'sommeil', (v) => UI.fmt.dur(v)],
      ['Pas', 'steps', 'pas', (v) => UI.fmt.n(v)],
      ['Cœur au repos', 'hrRest', 'cardio', (v) => Math.round(v) + ' bpm'],
      ['Poids', 'weight', 'poids', (v) => Number(v).toFixed(1).replace('.', ',') + ' kg']
    ];
    return '<div class="section" style="padding-top:10px"><div class="mesures datees">' + T.map((t) => {
      const dp = dernierJour(t[1], jour);
      const v = dp ? t[3](Number(dp[t[1]])) : '–';
      const veille = t[1] === 'sleep' && dp ? ligneVeille(dp.day) : '';
      return '<button class="mesure avecvis' + (veille ? ' mg-avecveille' : '') + '" data-detail="' + t[1] + '" data-label="' + UI.attr(t[0]) + '">' + Vis.html(t[2], { classe: 'mvis3d' }) +
        '<span class="mtx"><small>' + t[0] + '</small>' + valeur(v) +
          (dp ? '<small class="mdate">' + UI.esc(fraicheur(dp.day)) + '</small>' : '') +
          (veille ? '<small class="mg-veille">' + UI.esc(veille) + '</small>' : '') +
        '</span></button>';
    }).join('') + '</div></div>';
  }

  /* ============================================================
     La veille explique la nuit (C2)

     La nuit notée le jour J suit la journée J-1 (Apple Santé range
     le sommeil au jour du réveil). Des verres après 18 h ou un café
     après 14 h, la veille : une ligne grise sous la tuile. Rien si
     la veille était sans rien. Un constat, pas un jugement.
     ============================================================ */
  const nVerres = (v) => v < 1.5 ? 'un verre' : Math.round(v) + ' verres';
  function ligneVeille(jourNuit) {
    const j = journalDu(UI.day.add(jourNuit, -1));
    if (!j) return '';
    const bouts = [];
    if (j.verresSoir > 0) bouts.push(nVerres(j.verresSoir));
    if (j.cafesTard === 1) bouts.push('un café à ' + Math.floor(j.heureCafeTard) + ' h');
    else if (j.cafesTard > 1) bouts.push(j.cafesTard + ' cafés après 14 h');
    return bouts.length ? 'Après ' + bouts.join(' et ') : '';
  }

  /* ============================================================
     Tes nuits (N9)

     Sur 30 jours, trois comparaisons simples, chacune seulement
     avec au moins 5 nuits de chaque côté : après de l'alcool ou
     sans, après un café passé 14 h ou sans, après une séance ou
     sans. Une moyenne, pas une cause, et pas un avis médical.
     ============================================================ */
  function nuitsComparees() {
    const nuits = lastDays(30).filter((d) => Number(d.sleep) > 0);
    if (nuits.length < 5) return null;
    const jourDeMontre = {};
    Store.all('workouts').forEach((w) => { if (w && w.start) jourDeMontre[UI.day.key(w.start)] = true; });
    const parJour = {}; daily().forEach((d) => { parJour[d.day] = d; });
    const facteurs = [
      { id: 'alcool', avec: 'après de l\'alcool', sans: 'sans alcool la veille',
        test: (v) => { const r = parJour[v]; return !!(r && Number(r.alcool) > 0); } },
      { id: 'cafe', avec: 'après un café passé 14 h', sans: 'sans café l\'après-midi',
        test: (v) => { const j = journalDu(v); return !!(j && j.cafesTard > 0); } },
      { id: 'sport', avec: 'après une séance', sans: 'les jours sans séance',
        test: (v) => !!((global.Sport && Sport.duJour && Sport.duJour(v).seances) || jourDeMontre[v]) }
    ];
    const moyenne = (l) => l.reduce((a, b) => a + b, 0) / l.length;
    const lignes = facteurs.map((f) => {
      const avec = [], sans = [];
      nuits.forEach((d) => (f.test(UI.day.add(d.day, -1)) ? avec : sans).push(Number(d.sleep)));
      if (avec.length < 5 || sans.length < 5) return { f: f, avec: avec.length, sans: sans.length, ecart: null };
      return { f: f, avec: avec.length, sans: sans.length, ecart: Math.round(moyenne(avec) - moyenne(sans)) };
    });
    return { n: nuits.length, lignes: lignes };
  }
  function nuitsHtml(c) {
    const pretes = c.lignes.filter((l) => l.ecart != null);
    const phrase = (l) => Math.abs(l.ecart) < 10
      ? 'Pas d\'écart net ' + l.f.avec + ' : moins de 10 min.'
      : 'Tes nuits durent en moyenne ' + UI.fmt.dur(Math.abs(l.ecart)).trim() + ' de ' + (l.ecart < 0 ? 'moins ' : 'plus ') + l.f.avec + '.';
    return (pretes.length ? '<div class="list">' + pretes.map((l) =>
        '<div class="rowitem mg-nuit"><span class="tx"><b>' + UI.esc(phrase(l)) + '</b>' +
          '<small>' + l.avec + ' nuit' + (l.avec > 1 ? 's' : '') + ' ' + UI.esc(l.f.avec) + ', ' + l.sans + ' ' + UI.esc(l.f.sans) + '</small></span></div>').join('') + '</div>'
      : '<p class="muted" style="font-size:13px;line-height:1.5">' + c.n + ' nuits notées sur 30 jours. Il en faut au moins 5 de chaque côté pour comparer (avec ou sans alcool, café l\'après-midi, séance).</p>') +
      '<p class="b2pied">Des moyennes sur tes nuits, pas une cause. À surveiller, pas un avis médical.</p>';
  }

  /* Le sport a sa page : ici, une seule ligne qui y mène. */
  function ligneSport() {
    if (!global.Sport) return '';
    const j = Sport.duJour(jour), s7 = Sport.semaine(7);
    const quand = jour === UI.day.today() ? 'aujourd\'hui' : (jour === UI.day.add(UI.day.today(), -1) ? 'hier' : 'ce jour-là');
    const sous = j.seances
      ? pluriel(j.seances, 'séance', 'séances') + ' ' + quand + ' · ' + UI.fmt.n(j.kcal) + ' kcal'
      : (s7.seances ? pluriel(s7.seances, 'séance', 'séances') + ' cette semaine' : 'Rien de noté cette semaine');
    /* La charge d'entraînement vit dans Mon sport ; la ligne en
       donne le chiffre pour qu'on sache s'il faut y aller voir. */
    let ch = null;
    try { ch = Sport.charge ? Sport.charge() : null; } catch (e) { ch = null; }
    const chTxt = ch && !ch.vide ? ' · charge ' + Math.round(ch.r * 100) + ' %' : '';
    return '<div class="section" style="padding-top:10px"><button class="panel ligne-sport" data-go="#/forme/sante/sport">' +
      '<span class="auj-ic">' + Icon('dumbbell', 20) + '</span>' +
      '<span class="tx"><b>Mon sport</b><small>' + UI.esc(sous + chTxt) + '</small></span>' +
      '<span class="auj-chev">' + Icon('next', 16) + '</span></button></div>';
  }

  /* Les deux gestes du quotidien, et les objectifs. Un seul bouton
     séance : il demande ensuite musculation ou autre sport. */
  function actionsSante() {
    const rempli = saisieDe(jour);
    return '<div class="section" style="padding-top:12px"><div class="actsante">' +
      '<button class="btn primary lg" data-act="manual">' + Icon(rempli ? 'edit' : 'plus', 18) + '<span>' + (rempli ? 'Modifier ce jour' : 'Saisir ce jour') + '</span></button>' +
      '<button class="btn lg" data-act="seance">' + Icon('plus', 18) + '<span>Séance</span></button>' +
      '<button class="btn lg rond" data-act="goals" aria-label="Mes objectifs">' + Icon('target', 20) + '</button>' +
    '</div></div>';
  }

  function choisirSeance() {
    if (!global.Sport) return;
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px">Nouvelle séance</h2>' +
      '<p class="mdesc">' + UI.esc(UI.day.label(jour)) + '</p>' +
      '<div class="grid tight two" style="margin-top:16px">' +
        '<button class="btn primary lg" data-s="muscu">' + Icon('dumbbell', 19) + 'Musculation</button>' +
        '<button class="btn lg" data-s="sport">' + Icon('activity', 19) + 'Un sport</button>' +
      '</div></div>',
      { onMount: (sh) => sh.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => {
        UI.closeSheet();
        setTimeout(() => (b.dataset.s === 'muscu' ? acts.muscu : acts.sportauto)(), 200);
      }) });
  }

  /* ============================================================
     Les replis

     Ce qu'on consulte de temps en temps (tendances, explication,
     détail des signaux, sources) est rangé sous une ligne de verre.
     Rien n'est perdu, rien n'encombre. Un repli ouvert le reste
     d'un redessin à l'autre.
     ============================================================ */
  const ouverts = new Set();
  function repli(id, titre, sous, contenu) {
    if (!contenu) return '';
    return '<details class="repli" data-repli="' + id + '"' + (ouverts.has(id) ? ' open' : '') + '>' +
      '<summary><span class="tx"><b>' + UI.esc(titre) + '</b>' + (sous ? '<small>' + UI.esc(sous) + '</small>' : '') + '</span>' +
        '<span class="rchev" aria-hidden="true">' + Icon('next', 15) + '</span></summary>' +
      '<div class="rcorps">' + contenu + '</div></details>';
  }

  function onboarding() {
    return '<div class="section">' +
      '<div class="panel" style="text-align:center;padding:26px 18px">' +
        '<div class="ei" style="width:56px;height:56px;margin:0 auto 14px;border-radius:18px;display:grid;place-items:center;background:var(--accent-soft);color:var(--accent)">' + Icon('heart', 28) + '</div>' +
        '<b style="font-size:18px;display:block;margin-bottom:8px">Tes données Apple Santé, ici</b>' +
        '<p class="muted" style="font-size:13.5px;line-height:1.55;max-width:380px;margin:0 auto 16px">' +
          'Le plus simple : connecter ton iPhone une fois, il envoie ses chiffres tout seul chaque jour. Sinon, un export complet.' +
        '</p>' +
        '<button class="btn primary block lg" style="margin-bottom:14px" data-act="connecter">' + Icon('heart', 18) + 'Connecter Apple Santé</button>' +
        '<div class="list" style="text-align:left;margin-bottom:16px">' +
          step(1, 'Ouvre l\'app Santé sur ton iPhone') +
          step(2, 'Touche ta photo de profil, en haut à droite') +
          step(3, 'Descends jusqu\'à « Exporter toutes les données »') +
          step(4, 'Enregistre le fichier, puis reviens ici') +
        '</div>' +
        '<button class="btn block lg" data-act="import">' + Icon('upload', 18) + 'Importer un export</button>' +
        '<button class="btn ghost block" style="margin-top:8px" data-act="manual">' + Icon('plus', 16) + 'Saisir une journée à la main</button>' +
        '<p class="muted" style="font-size:11.5px;margin-top:14px">Un export est lu sur l\'appareil, rien n\'est envoyé.</p>' +
      '</div></div>';
  }
  const step = (n, t) => '<div class="rowitem"><span class="ic">' + n + '</span><span class="tx"><b style="font-weight:600">' + UI.esc(t) + '</b></span></div>';

  /* La dernière journée, au plus tard `avant`, qui porte la mesure. */
  function dernierJour(key, avant) {
    return daily().filter((d) => d[key] != null && d[key] !== '' && (!avant || d.day <= avant))
      .sort((a, b) => a.day < b.day ? 1 : -1)[0] || null;
  }
  /* L'âge d'une mesure, compté depuis aujourd'hui. */
  function fraicheur(day) {
    const e = Math.round((new Date(UI.day.today() + 'T12:00:00') - new Date(day + 'T12:00:00')) / 86400e3);
    return e <= 0 ? 'aujourd\'hui' : e === 1 ? 'hier' : 'il y a ' + e + ' j';
  }

  function rangeBar() {
    return '<div class="seg full" style="margin:6px 0 2px">' +
      [7, 30, 90, 365].map((n) => '<button data-range="' + n + '" class="' + (range === n ? 'on' : '') + '">' +
        (n === 365 ? '1 an' : n + ' j') + '</button>').join('') + '</div>';
  }

  /* ============================================================
     Les tendances

     Six panneaux empiles, chacun avec une ligne brisee dix fois
     plus large que haute : on ne comparait rien, on faisait
     defiler. Ce sont maintenant des tuiles, deux par ligne sur
     telephone, quatre sur grand ecran, avec la valeur du jour en
     gros et la courbe de la periode dessous.
     ============================================================ */
  function trendBlock(days) {
    /* On ne dessine que ce qui existe. Une mesure jamais saisie ne
       produit ni tuile vide, ni zero, ni « pas de donnees » : elle
       n'apparait pas du tout. Deux points sont le minimum pour
       qu'une tendance veuille dire quelque chose. */
    const tuiles = metriquesRenseignees(days).map((m) => {
      const vals = days.map((d) => d[m.cle]).filter((v) => v != null && v !== '');
      if (vals.length < 2) return '';
      const dernier = vals[vals.length - 1];
      const moitie = Math.floor(vals.length / 2);
      const a1 = vals.slice(0, moitie).reduce((a, b) => a + b, 0) / (moitie || 1);
      const a2 = vals.slice(moitie).reduce((a, b) => a + b, 0) / (vals.length - moitie || 1);
      const ecart = a1 ? ((a2 - a1) / a1) * 100 : 0;
      const sens = Math.abs(ecart) < 2 ? 'stable'
        : (ecart > 0 ? '+' : '') + ecart.toFixed(0) + ' %';

      /* Barres pour ce qui se compte par jour, courbe pour ce qui
         se suit dans le temps. Meme hauteur dans les deux cas. */
      const parJour = ['sleep', 'cafe', 'alcool', 'eau'].indexOf(m.cle) >= 0;
      const graph = parJour
        ? Graph.barres({ valeurs: vals.slice(-7), c2: m.teinte })
        : Graph.courbe({ valeurs: vals.slice(-14), c1: m.teinte });

      return Graph.tuile({
        nom: m.nom, art: m.art, teinte: m.teinte,
        valeur: m.fmt(dernier), unite: m.unite + (sens === 'stable' ? '' : ' · ' + sens),
        graph: graph, detail: m.cle
      });
    }).filter(Boolean);

    /* Une seule mesure suivie ne merite pas une grille de quatre
       colonnes a moitie vide : la grille s'adapte au nombre. */
    if (!tuiles.length) return '';
    const classe = tuiles.length === 1 ? 'gsolo' : (tuiles.length % 3 === 0 ? 'gtrois' : 'gquatre');
    /* Le titre « Tendances » est porté par le repli qui l'entoure. */
    return '<div class="tendances">' +
      '<div class="' + classe + '">' + tuiles.join('') + '</div>' +
      '<p class="aide">' + tuiles.length + (tuiles.length > 1 ? ' mesures suivies' : ' mesure suivie') +
      '. Seules celles que tu remplis apparaissent ici.</p></div>';
  }


  function workoutsBlock() {
    const w = Store.all('workouts').sort((a, b) => b.start - a.start).slice(0, 12);
    if (!w.length) return '';
    return '<div class="section"><div class="sechead"><h2 style="font-size:16px">Entraînements de la montre</h2><span>' + Store.all('workouts').length + '</span></div>' +
      '<div class="list">' + w.map((x) =>
        '<div class="rowitem"><span class="ic">' + Icon('dumbbell', 17) + '</span>' +
        '<span class="tx"><b>' + UI.esc(x.nom) + '</b><small>' + UI.esc(UI.fmt.dateShort(x.start)) + ' · ' + UI.fmt.dur(x.minutes) +
        (x.km ? ' · ' + UI.fmt.km(x.km) : '') + '</small></span>' +
        '<span class="rt tabnum">' + (x.kcal ? UI.fmt.n(x.kcal) + ' kcal' : '') + '</span></div>').join('') + '</div></div>';
  }

  /* ============================================================
     Le bilan

     Le calcul vit dans js/engines/bilan.js, une fonction pure. Ce
     module ne fait que lui passer les données de l'appareil et
     dessiner sa réponse : un feu, une phrase, trois lignes au plus.
     Tout le détail (les autres signaux, ce qui va bien, le score
     du jour) est rangé dans le repli « Signaux à surveiller ».
     ============================================================ */
  /* « N jours sans voir personne » ne repose que sur ce qui est
     noté dans l'appli. Si rien n'a été noté depuis une semaine, le
     compteur grimpe tout seul alors qu'on a peut-être vu du monde
     tous les jours : dans ce cas on se tait plutôt que d'accuser. */
  function joursSansLienFiable() {
    if (!global.Mood || !Mood.joursSansLien) return null;
    const cut = Date.now() - 7 * 86400e3;
    const recent = (k) => Store.history(k, 400).some((h) => (h.at || 0) >= cut);
    if (!recent('humeur') && !recent('activite')) return null;
    return Mood.joursSansLien();
  }

  /* Les repas, avec les verres des cocktails notés avant la 14 (C1). */
  function repasAvecVerres() {
    const l = Store.all('meals');
    if (!global.Food || typeof Food.verresDe !== 'function') return l;
    return l.map((m) => (m.verres == null && m.codex && m.codex.tab === 'ck') ? Object.assign({}, m, { verres: Food.verresDe(m) }) : m);
  }

  const BILAN_VIDE = { niveau: 'ok', titre: 'Pas encore assez de données pour un bilan.', lignes: [], autres: [], ok: [], nJours: 0, vide: true,
    nutrition: { jour: { n: 0, remarques: [] }, semaine: { nJours: 0, lignes: [], ok: [] } } };

  function calculBilan(day) {
    if (!global.Bilan) return BILAN_VIDE;
    const seul = joursSansLienFiable();
    try {
      return Bilan.calculer({
        today: day || UI.day.today(),
        healthDays: daily(),
        meals: repasAvecVerres(),
        mood: { saisieRecente: seul != null, joursSansLien: seul },
        goals: Object.assign({}, global.Food ? Food.goals() : {}, goals()),
        workouts: Store.all('workouts'),
        seances: global.Sport && Sport.seances ? Sport.seances() : []
      });
    } catch (e) {
      console.error(e);
      return BILAN_VIDE;
    }
  }

  const FEU = { ok: 'vert', surveiller: 'orange', medecin: 'rouge' };
  const NIV = { surveiller: 'à surveiller', medecin: 'à montrer à un médecin' };
  const pluriel = (n, un, plus) => n + ' ' + (n > 1 ? plus : un);

  /* La carte de tête : un feu de verre (la teinte reste dans le
     disque), une phrase, trois lignes au plus. Chaque ligne donne
     sa valeur et son repère, pour qu'on puisse vérifier. */
  function carteBilan(b) {
    const feu = b.vide ? 'neutre' : FEU[b.niveau];
    const lignes = b.lignes.map((l) =>
      '<li class="b2l" data-niveau="' + l.niveau + '">' +
        '<span class="b2pt" role="img" aria-label="' + UI.attr(NIV[l.niveau]) + '"><i></i></span>' +
        '<span class="b2c">' +
          '<span class="b2h"><b>' + UI.esc(l.titre) + '</b><span class="b2v tabnum">' + UI.esc(l.valeur) + '</span></span>' +
          '<small>' + (l.niveau === 'medecin' ? '<em>À montrer à un médecin</em> · ' : '') + UI.esc(l.repere) + '</small>' +
        '</span></li>').join('');
    const nOk = b.ok.length, nAutres = b.autres.length;
    let plus = '';
    if (nAutres) plus = pluriel(nAutres, 'autre point à surveiller', 'autres points à surveiller') + (nOk ? ', ' + pluriel(nOk, 'va bien', 'vont bien') : '');
    else if (nOk) plus = b.lignes.length ? pluriel(nOk, 'autre point va bien', 'autres points vont bien') : pluriel(nOk, 'point va bien', 'points vont bien');
    const libelles = { vert: 'rien à signaler', orange: 'à surveiller', rouge: 'à montrer à un médecin', neutre: 'pas encore de bilan' };
    return '<div class="section" style="padding-top:12px"><div class="panel bilan2" data-niveau="' + (b.vide ? 'vide' : b.niveau) + '">' +
      '<div class="b2tete">' +
        '<span class="auj-feu" data-feu="' + feu + '" role="img" aria-label="Bilan : ' + libelles[feu] + '"><i></i></span>' +
        '<span class="b2tx"><small>Bilan · 7 derniers jours</small><b>' + UI.esc(b.titre) + '</b></span>' +
      '</div>' +
      (lignes ? '<ul class="b2lignes">' + lignes + '</ul>' : '') +
      (b.vide ? '<p class="b2vide">Note ton sommeil, tes pas ou ta tension : le bilan se remplit tout seul.</p>' : '') +
      (plus ? '<button class="b2plus" data-act="signaux"><span>' + UI.esc(plus) + '</span>' + Icon('next', 14) + '</button>' : '') +
      '<p class="b2pied">Pas un avis médical' + (b.nJours ? ' · ' + pluriel(b.nJours, 'jour de données', 'jours de données') : '') + '</p>' +
    '</div></div>';
  }

  /* Le détail, dans le repli : chaque signal avec ce qui le
     justifie et quoi faire, puis ce qui va bien, puis le score
     du jour (l'ancien anneau « forme »). */
  function signauxHtml(b, d) {
    const toutes = b.lignes.concat(b.autres);
    const f = d ? forme(d) : null;
    return (toutes.length ? toutes.map((l) =>
        '<div class="b2det" data-niveau="' + l.niveau + '">' +
          '<span class="b2pt" aria-hidden="true"><i></i></span>' +
          '<div class="b2c">' +
            '<span class="b2h"><b>' + UI.esc(l.titre) + '</b><span class="b2v tabnum">' + UI.esc(l.valeur) + '</span></span>' +
            '<small>' + UI.esc(NIV[l.niveau].replace(/^./, (c) => c.toUpperCase())) + ' · ' + UI.esc(l.repere) + '</small>' +
            '<p>' + UI.esc(l.texte) + '</p>' +
            (l.conseil ? '<p class="b2faire">' + Icon('next', 13) + '<span>' + UI.esc(l.conseil) + '</span></p>' : '') +
          '</div></div>').join('')
      : '<p class="b2rien">Aucun signal à surveiller cette semaine.</p>') +
      (b.ok.length ? '<div class="b2okliste"><small class="b2eti">Ce qui va bien</small>' + b.ok.map((x) =>
        '<div class="b2okl"><span>' + Icon('check', 14) + UI.esc(x.titre) + '</span><span class="tabnum">' + UI.esc(x.valeur) + '</span></div>').join('') + '</div>' : '') +
      (f != null ? '<p class="aide">Score du jour : <b>' + f + ' sur 100</b>, la part de tes objectifs atteinte (pas, sommeil, exercice, calories actives).</p>' : '') +
      '<p class="b2pied">Repères grand public, calculés sur ton appareil. Une lecture de tendance, pas un avis médical.</p>';
  }

  /* Le contenu du repli « Explique-moi » : la réponse si elle est
     fraîche, sinon le bouton. */
  function insightContenu() {
    const c = Store.get('healthInsight', null);
    const frais = c && c.data && Date.now() - c.at < 20 * 3600e3;
    if (frais) {
      return insightHtml(c.data) +
        '<div class="row" style="justify-content:center;margin-top:10px"><button class="btn sm ghost" data-act="insight">' + Icon('refresh', 14) + 'Refaire</button></div>';
    }
    return '<p class="muted" style="font-size:13px;line-height:1.5;margin-bottom:12px">L\'IA relit ton bilan et tes chiffres, puis propose trois choses à faire aujourd\'hui.</p>' +
      '<button class="btn primary block" data-act="insight">' + Icon('sparkle', 17) + 'Analyser avec l\'IA</button>';
  }

  /* Un verdict, trois actions. Une ancienne réponse (note sur 10,
     six panneaux) se lit encore : on n'en garde que ces deux parts. */
  function insightHtml(a) {
    const actions = (a.actions || []).slice(0, 3);
    return '<div class="ia-verdict">' + Icon('sparkle', 17) + '<p>' + UI.esc(a.verdict || '') + '</p></div>' +
      (actions.length ? '<div class="list ia-actions">' + actions.map((x, i) =>
        '<div class="rowitem"><span class="ic tabnum">' + (i + 1) + '</span>' +
          '<span class="tx"><b>' + UI.esc(x.quoi || '') + '</b>' + (x.pourquoi ? '<small>' + UI.esc(x.pourquoi) + '</small>' : '') + '</span></div>').join('') + '</div>' : '') +
      '<p class="muted" style="font-size:11px;margin-top:10px;text-align:center">Estimation par IA. Une lecture de tendance, pas un avis médical.</p>';
  }

  /* Sources et données : la connexion, l'import complet, l'effacement.
     On y vient rarement, c'est donc rangé dans un repli. */
  function sourcesBlock() {
    const meta = Store.get('healthImport', null);
    return ligneConnexion() +
      '<div class="list" style="margin-top:10px">' +
        '<button class="rowitem" data-act="import">' + Vis.html('apple-sante', { classe: 'lic' }) +
          '<span class="tx"><b>Export Apple Santé</b><small>' + (meta ? UI.fmt.n(meta.records) + ' mesures importées' : 'Importer l\'historique complet') + '</small></span>' +
          '<span class="rt">' + Icon('next', 15) + '</span></button>' +
      '</div>' +
      '<p class="muted" style="font-size:11.5px;line-height:1.5;margin-top:10px">' +
      'La connexion automatique envoie les chiffres de chaque jour. L\'export complet, lui, rattrape tout l\'historique d\'un coup.</p>' +
      (daily().length ? '<div class="row" style="justify-content:flex-end;margin-top:10px">' +
        '<button class="btn sm ghost danger-txt" data-act="clear">' + Icon('trash', 14) + 'Tout effacer (' + daily().length + ' j)</button></div>' : '');
  }

  function bind() {
    root.querySelectorAll('[data-kart]').forEach((b) => b.onclick = () => acts[b.dataset.kart] && acts[b.dataset.kart]());
    if (global.Stock) Stock.peupler(root);
    root.querySelectorAll('[data-range]').forEach((b) => b.onclick = () => { range = +b.dataset.range; render(); });
    root.querySelectorAll('[data-jour]').forEach((b) => b.onclick = () => {
      const suivant = UI.day.add(jour, +b.dataset.jour);
      if (suivant > UI.day.today()) return;
      jour = suivant; UI.haptic('tap'); render();
    });
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => acts[b.dataset.act] && acts[b.dataset.act]());
    root.querySelectorAll('[data-detail]').forEach((b) => {
      b.onclick = () => detailMetrique(b.dataset.detail, b.dataset.label);
      b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); detailMetrique(b.dataset.detail, b.dataset.label); } };
    });
    root.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { UI.haptic('light'); App.go(b.dataset.go); });
    root.querySelectorAll('details[data-repli]').forEach((d) => d.addEventListener('toggle', () => {
      if (d.open) ouverts.add(d.dataset.repli); else ouverts.delete(d.dataset.repli);
    }));
  }

  /* ============================================================
     Le detail d'une mesure

     La tuile donne la derniere valeur et une silhouette. Quand on
     la touche, on veut le reste : la courbe en grand, les reperes
     qui permettent de la lire (moyenne, mini, maxi, objectif) et
     les journees une par une. Meme grammaire visuelle que la
     tuile, juste la place en plus.

     Regle importante : une journee sans mesure n'est pas un zero.
     On ne garde que les jours renseignes, sinon la moyenne ment et
     la courbe plonge chaque fois qu'on oublie de saisir.
     ============================================================ */
  function detailMetrique(cle, libelle) {
    const m = metrique(cle);
    if (!m) return;
    const lire = (n) => lastDays(n)
      .map((d) => ({ jour: d.day, v: d[cle] }))
      .filter((x) => x.v != null && x.v !== '' && isFinite(Number(x.v)))
      .map((x) => ({ jour: x.jour, v: Number(x.v) }));
    /* Rien sur la période choisie : on élargit jusqu'à la dernière
       mesure connue plutôt que de ne rien ouvrir du tout. */
    let portee = range;
    let serie = lire(portee);
    if (!serie.length) {
      const der = dernierJour(cle);
      /* Le nom garde sa casse (« Cœur au repos », « VO2 max »). */
      if (!der) { UI.toast((libelle || m.nom) + ' : aucune mesure pour l\'instant'); return; }
      portee = Math.round((new Date(UI.day.today() + 'T12:00:00') - new Date(der.day + 'T12:00:00')) / 86400e3) + 1;
      portee = Math.max(range, Math.min(3650, portee + 30));
      serie = lire(portee);
      if (!serie.length) return;
    }

    const vals = serie.map((x) => x.v);
    const dernier = vals[vals.length - 1];
    const moy = vals.reduce((a, b) => a + b, 0) / vals.length;
    const mini = Math.min.apply(null, vals);
    const maxi = Math.max.apply(null, vals);
    const moitie = Math.floor(vals.length / 2);
    const a1 = vals.slice(0, moitie).reduce((a, b) => a + b, 0) / (moitie || 1);
    const a2 = vals.slice(moitie).reduce((a, b) => a + b, 0) / (vals.length - moitie || 1);
    const ecart = (vals.length > 1 && a1) ? ((a2 - a1) / a1) * 100 : 0;
    const sens = vals.length < 2 ? 'trop tôt pour dire'
      : (Math.abs(ecart) < 2 ? 'stable'
        : (ecart > 0 ? 'en hausse de ' : 'en baisse de ') + Math.abs(ecart).toFixed(0) + ' %');
    const mieux = Math.abs(ecart) < 2 ? null : ((ecart > 0) !== !!m.bas);

    const parJour = ['sleep', 'cafe', 'alcool', 'eau'].indexOf(cle) >= 0;
    const grand = parJour
      ? Graph.barres({ valeurs: vals.slice(-14), c2: m.teinte, classe: 'haute', L: 660, H: 260 })
      : Graph.courbe({ valeurs: vals.slice(-30), c1: m.teinte, classe: 'haute', L: 660, H: 260 });

    const obj = goals()[cle];
    const u = m.unite ? ' ' + m.unite : '';
    const chiffre = (nom, v) => '<div class="gstat"><small>' + nom + '</small><b>' + UI.esc(m.fmt(v)) + u + '</b></div>';

    const lignes = serie.slice().reverse().slice(0, 30).map((x) =>
      '<div class="rowitem"><span class="tx"><b>' + UI.esc(UI.day.label(x.jour)) + '</b></span>' +
      '<span class="rt tabnum">' + UI.esc(m.fmt(x.v)) + u + '</span></div>').join('');

    UI.openSheet(
      '<div class="mbody" style="padding-top:6px">' +
        '<h2 style="font-size:22px">' + UI.esc(m.nom) + '</h2>' +
        '<p class="mdesc">' + serie.length + (serie.length > 1 ? ' journées renseignées' : ' journée renseignée') +
          ' sur les ' + portee + ' derniers jours · ' + sens +
          (mieux === null ? '' : (mieux ? ' (dans le bon sens)' : ' (dans le mauvais sens)')) + '</p>' +
        '<div class="gtuile pleine" style="--t:' + UI.attr(m.teinte) + ';margin-top:14px">' +
          '<div class="bas">' + grand + '</div>' +
        '</div>' +
        '<div class="gstats">' +
          chiffre('Dernier', dernier) + chiffre('Moyenne', moy) +
          chiffre('Mini', mini) + chiffre('Maxi', maxi) +
        '</div>' +
        (obj != null ? '<p class="aide">Objectif : ' + UI.esc(m.fmt(obj)) + u +
          ' · ' + (((dernier >= obj) !== !!m.bas) ? 'atteint sur la dernière journée' : 'pas encore atteint') + '</p>' : '') +
        '<div class="sechead" style="margin-top:18px"><h2 style="font-size:16px">Jour par jour</h2><span>' + serie.length + '</span></div>' +
        '<div class="list">' + lignes + '</div>' +
        '<p class="aide">Les journées sans saisie sont ignorées : elles ne comptent pas comme un zéro.</p>' +
      '</div>');
  }

  function rafraichirSiVisible() { if (root && root.isConnected) render(); }

  const acts = {
    /* La séance part sur le jour affiché ici, pas sur celui de la
       page Sport, et Santé se redessine une fois enregistrée. */
    muscu: () => { if (global.Sport) Sport.nouvelleSeance(jour, rafraichirSiVisible); },
    sportauto: () => { if (global.Sport) Sport.choisirSport(jour, rafraichirSiVisible); },
    import: () => importFlow(),
    connecter: () => connecter(),
    tirer: () => tirer(false),
    manual: () => manualDay(),
    goals: () => editGoals(),
    insight: () => insight(),
    seance: () => choisirSeance(),
    /* « N autres points » ouvre le détail et le montre. */
    signaux: () => {
      ouverts.add('signaux'); UI.haptic('light'); render();
      const d = root.querySelector('[data-repli="signaux"]');
      if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    clear: async () => {
      if (!await UI.confirmSheet('Effacer les données santé', 'Les journées importées et les entraînements seront supprimés de cet appareil.', true)) return;
      Store.all('healthDays').forEach((d) => Store.del('healthDays', d.id));
      Store.all('workouts').forEach((d) => Store.del('workouts', d.id));
      Store.set('healthImport', null);
      render(); UI.toast('Effacé');
    }
  };

  /* ============================================================
     Import
     ============================================================ */
  function importFlow() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,.xml,application/zip,text/xml';
    input.onchange = async () => {
      const f = input.files && input.files[0];
      if (!f) return;
      const box = UI.openSheet('<div class="mbody"><h2 style="font-size:20px;margin-bottom:14px">Import en cours</h2>' +
        '<div class="bar-track"><div class="bar-fill" data-prog style="width:2%"></div></div>' +
        '<p class="muted" style="font-size:13px;margin-top:10px" data-msg>Lecture du fichier…</p></div>');
      const msg = (t) => { const e = box.querySelector('[data-msg]'); if (e) e.textContent = t; };
      const prog = (p) => { const e = box.querySelector('[data-prog]'); if (e) e.style.width = Math.max(2, Math.min(100, p * 100)).toFixed(0) + '%'; };

      try {
        let stats;
        if (/\.zip$/i.test(f.name) || f.type === 'application/zip') {
          msg('Décompression…');
          const xml = await unzipExport(f);
          msg('Analyse des mesures…');
          stats = await parseXmlText(xml, prog, msg);
        } else {
          stats = await parseXmlFile(f, prog, msg);
        }
        commit(stats);
        UI.closeSheet();
        UI.toast(UI.fmt.n(stats.records) + ' mesures importées');
        if (global.Game) Game.award('import-sante', 40);
        render();
      } catch (e) {
        UI.closeSheet();
        console.error(e);
        UI.openSheet('<div class="mbody"><h2 style="font-size:20px">Import impossible</h2>' +
          '<p class="mdesc">' + UI.esc(String(e.message || e)) + '</p>' +
          '<div class="banner warn" style="margin-top:14px">' + Icon('info', 18) +
          '<span>Si le fichier dépasse quelques centaines de mégaoctets, dézippe-le sur ton téléphone et choisis directement <b>export.xml</b> : la lecture se fait alors par morceaux et ne sature plus la mémoire.</span></div></div>');
      }
    };
    input.click();
  }

  function loadFflate() {
    if (global.fflate) return Promise.resolve(global.fflate);
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = FFLATE; s.onload = () => res(global.fflate); s.onerror = () => rej(new Error('Décompression indisponible hors ligne'));
      document.head.appendChild(s);
    });
  }

  async function unzipExport(file) {
    const fflate = await loadFflate();
    const buf = new Uint8Array(await file.arrayBuffer());
    const files = fflate.unzipSync(buf, {
      filter: (f) => /export\.xml$/i.test(f.name) || /экспорт|Exportar|Ausfuhr/i.test(f.name)
    });
    const name = Object.keys(files).find((n) => /export\.xml$/i.test(n)) || Object.keys(files)[0];
    if (!name) throw new Error("export.xml introuvable dans l'archive");
    return new TextDecoder('utf-8').decode(files[name]);
  }

  /* Lecture par tranches : on ne charge jamais tout le XML d'un
     coup, et on garde la fin de chaque tranche pour ne pas couper
     un enregistrement en deux. */
  function parseXmlFile(file, prog, msg) {
    return new Promise((resolve, reject) => {
      const CHUNK = 4 * 1024 * 1024;
      const acc = newAcc();
      let offset = 0, tail = '';
      const dec = new TextDecoder('utf-8');
      const reader = new FileReader();

      reader.onerror = () => reject(new Error('Lecture du fichier interrompue'));
      reader.onload = () => {
        const text = tail + dec.decode(new Uint8Array(reader.result), { stream: true });
        const cut = text.lastIndexOf('<');
        const usable = cut > 0 ? text.slice(0, cut) : text;
        tail = cut > 0 ? text.slice(cut) : '';
        scan(usable, acc);
        offset += CHUNK;
        prog(Math.min(0.98, offset / file.size));
        if (offset < file.size) next();
        else { scan(tail, acc); msg('Consolidation…'); resolve(finish(acc)); }
      };
      const next = () => reader.readAsArrayBuffer(file.slice(offset, offset + CHUNK));
      next();
    });
  }

  async function parseXmlText(text, prog, msg) {
    const acc = newAcc();
    const CH = 4 * 1024 * 1024;
    for (let i = 0; i < text.length; i += CH) {
      scan(text.slice(i, i + CH + 4096), acc);
      prog(i / text.length);
      await UI.sleep(0);
    }
    msg('Consolidation…');
    return finish(acc);
  }

  function newAcc() { return { days: {}, sleep: {}, workouts: [], records: 0, seen: new Set() }; }

  /* Une balise Record entière, puis chaque attribut lu à part.
     L'ancienne expression exigeait `unit` juste avant `startDate`,
     alors qu'Apple place `creationDate` entre les deux : l'unité
     n'était jamais lue, et les miles jamais convertis. */
  const RE_RECORD = /<Record\s[^>]*>/g;
  const RE_A_TYPE = /\stype="([^"]+)"/;
  const RE_A_UNIT = /\sunit="([^"]*)"/;
  const RE_A_START = /\sstartDate="([^"]+)"/;
  const RE_A_END = /\sendDate="([^"]+)"/;
  const RE_A_VALUE = /\svalue="([^"]*)"/;
  const attr = (re, tag) => { const x = re.exec(tag); return x ? x[1] : null; };
  const RE_WORKOUT = /<Workout\s+workoutActivityType="([^"]+)"[^>]*?duration="([^"]*)"[^>]*?(?:duration[Uu]nit="([^"]*)")?[^>]*?startDate="([^"]+)"/g;
  const RE_WO_DIST = /totalDistance="([\d.]+)"/;
  const RE_WO_KCAL = /totalEnergyBurned="([\d.]+)"/;

  function scan(text, acc) {
    let m;
    RE_RECORD.lastIndex = 0;
    while ((m = RE_RECORD.exec(text))) {
      const tag = m[0];
      const type = attr(RE_A_TYPE, tag);
      const def = type ? TYPES[type] : null;
      if (!def) continue;
      const start = attr(RE_A_START, tag), end = attr(RE_A_END, tag), value = attr(RE_A_VALUE, tag);
      if (!start || !end || value == null) continue;
      const unit = attr(RE_A_UNIT, tag) || '';
      const dayKey = start.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) continue;

      /* Anti-doublon : un export contient les mêmes mesures venues
         du telephone et de la montre. */
      const sig = type + '|' + start + '|' + value;
      if (acc.seen.has(sig)) continue;
      acc.seen.add(sig);
      if (acc.seen.size > 900000) acc.seen.clear();

      acc.records++;

      /* Le sommeil : l'iPhone écrit « au lit » (InBed), la montre
         écrit les phases (AsleepCore, Deep, REM). Les additionner
         donnait 15 h pour une nuit de 7 h. On garde les intervalles,
         rattachés au jour du RÉVEIL, et on les fusionne à la fin. */
      if (type === 'HKCategoryTypeIdentifierSleepAnalysis') {
        if (/Awake/i.test(value)) continue;
        const t1 = horodatage(start), t2 = horodatage(end);
        if (isNaN(t1) || isNaN(t2) || t2 <= t1) continue;
        const jourReveil = end.slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(jourReveil)) continue;
        const nuit = acc.sleep[jourReveil] || (acc.sleep[jourReveil] = { dort: [], lit: [] });
        (/InBed/i.test(value) ? nuit.lit : nuit.dort).push([t1, t2]);
        continue;
      }

      const d = acc.days[dayKey] || (acc.days[dayKey] = {});
      const slot = d[def.k] || (d[def.k] = { sum: 0, n: 0, last: null, dur: 0 });

      if (def.agg === 'dur') {
        slot.dur += minutesBetween(start, end);
      } else {
        let v = parseFloat(value);
        if (isNaN(v)) continue;
        if (def.unit === 'km' && /^mi$/i.test(unit)) v *= 1.60934;
        if (def.k === 'spo2' && v <= 1) v *= 100;
        slot.sum += v; slot.n++; slot.last = v;
      }
    }

    RE_WORKOUT.lastIndex = 0;
    while ((m = RE_WORKOUT.exec(text))) {
      const tag = text.slice(m.index, m.index + 700);
      const dist = RE_WO_DIST.exec(tag), kcal = RE_WO_KCAL.exec(tag);
      acc.workouts.push({
        nom: WORKOUTS[m[1]] || m[1].replace('HKWorkoutActivityType', ''),
        minutes: Math.round(parseFloat(m[2]) || 0),
        start: new Date(m[4]).getTime(),
        km: dist ? parseFloat(dist[1]) : null,
        kcal: kcal ? Math.round(parseFloat(kcal[1])) : null
      });
    }
  }

  /* « 2024-03-02 07:10:00 +0100 » : Safari refuse l'espace avant
     le fuseau, on le recolle. */
  function horodatage(s) {
    const x = String(s).trim().replace(' ', 'T').replace(/\s*([+-]\d{2}):?(\d{2})$/, '$1:$2');
    return new Date(x).getTime();
  }
  /* Durée couverte par des intervalles qui peuvent se chevaucher. */
  function minutesUnion(liste) {
    if (!liste.length) return 0;
    const l = liste.slice().sort((a, b) => a[0] - b[0]);
    let total = 0, d = l[0][0], f = l[0][1];
    for (let i = 1; i < l.length; i++) {
      if (l[i][0] <= f) f = Math.max(f, l[i][1]);
      else { total += f - d; d = l[i][0]; f = l[i][1]; }
    }
    total += f - d;
    return total / 60000;
  }

  function minutesBetween(a, b) {
    const t1 = horodatage(a), t2 = horodatage(b);
    if (isNaN(t1) || isNaN(t2)) return 0;
    return Math.max(0, (t2 - t1) / 60000);
  }

  function finish(acc) {
    const out = { days: [], workouts: acc.workouts, records: acc.records };
    const cles = new Set(Object.keys(acc.days).concat(Object.keys(acc.sleep || {})));
    cles.forEach((k) => {
      const src = acc.days[k] || {}, row = { day: k };
      Object.keys(TYPES).forEach((t) => {
        const def = TYPES[t], s = src[def.k];
        if (!s) return;
        if (def.agg === 'sum') row[def.k] = round2(s.sum);
        else if (def.agg === 'avg') row[def.k] = s.n ? round2(s.sum / s.n) : null;
        else if (def.agg === 'last') row[def.k] = s.last;
        else if (def.agg === 'dur') row[def.k] = Math.round(s.dur);
      });
      /* Le sommeil réel : les phases dormies si la montre les a
         notées, sinon le temps au lit. */
      const nuit = acc.sleep && acc.sleep[k];
      if (nuit) {
        const min = Math.round(nuit.dort.length ? minutesUnion(nuit.dort) : minutesUnion(nuit.lit));
        if (min > 0) row.sleep = min;
      }
      if (Object.keys(row).length < 2) return;
      out.days.push(row);
    });
    out.days.sort((a, b) => a.day < b.day ? -1 : 1);
    return out;
  }
  const round2 = (v) => Math.round(v * 100) / 100;

  function commit(stats) {
    const existing = {};
    Store.all('healthDays').forEach((d) => existing[d.day] = d);
    stats.days.forEach((row) => {
      if (existing[row.day]) Store.put('healthDays', existing[row.day].id, row);
      else Store.add('healthDays', row);
    });
    const known = new Set(Store.all('workouts').map((w) => w.start + '|' + w.nom));
    stats.workouts.forEach((w) => { if (!known.has(w.start + '|' + w.nom)) Store.add('workouts', w); });
    Store.set('healthImport', { at: Date.now(), records: stats.records, days: stats.days.length });
    Store.set('healthInsight', null);
  }

  /* ============================================================
     Saisie manuelle et objectifs
     ============================================================ */
  /* ============================================================
     Saisir une journee

     Vingt-deux mesures proposees, zero obligatoire. On laisse vide
     ce qu'on ne mesure pas, et rien de vide ne sera jamais affiche
     ailleurs. Les champs sont ranges par groupe pour qu'on trouve
     le sien sans lire les vingt autres.
     ============================================================ */
  async function manualDay() {
    const k = jour;
    const cur = dayOf(k) || {};
    const deJournal = cur._journal || {};
    const champs = [];
    GROUPES.forEach((g) => {
      const dedans = METRIQUES.filter((m) => m.groupe === g);
      if (!dedans.length) return;
      champs.push({ type: 'titre', label: g });
      dedans.forEach((m) => {
        /* Le sommeil est stocke en minutes, comme Apple Sante le
           fournit, mais personne ne pense « 465 minutes ». On
           saisit 7,75 et la conversion se fait au moment
           d'enregistrer. */
        let val = cur[m.cle];
        if (m.stockeEnMinutes && val != null) val = Math.round(val / 6) / 10;
        champs.push({
          name: m.cle,
          label: m.nom + (m.unite ? ' (' + m.unite + ')' : ''),
          type: 'number',
          step: m.stockeEnMinutes ? '0.25' : (m.pas || '1'),
          max: m.max,
          inputmode: (m.pas || m.stockeEnMinutes) ? 'decimal' : 'numeric',
          value: val != null ? val : '',
          hint: deJournal[m.cle] ? 'Depuis ton journal' : undefined
        });
      });
    });

    /* « Ta journée d'aujourd'hui », « Ta journée d'hier », « Ta journée
       du lundi 30 novembre » : jamais « Journée du Aujourd'hui ». */
    const titreJour = k === UI.day.today() ? 'Ta journée d\'aujourd\'hui'
      : k === UI.day.add(UI.day.today(), -1) ? 'Ta journée d\'hier'
      : 'Ta journée du ' + UI.day.label(k);
    const res = await UI.promptSheet(titreJour, champs, 'Enregistrer');
    if (!res) return;
    /* On repart de la journee existante : modifier le poids ne doit
       pas effacer les pas notes hier soir. Un champ vide efface
       explicitement la mesure, c'est le seul moyen de se corriger. */
    const row = { day: k };
    let n = 0;
    METRIQUES.forEach((m) => {
      const v = res[m.cle];
      if (v === undefined) return;
      /* Une valeur venue du journal et laissée telle quelle n'est pas
         une saisie : elle reste au journal, qui suivra s'il change. */
      if (deJournal[m.cle] && v !== '' && Number(v) === Number(cur[m.cle])) return;
      if (v === '' || !isFinite(Number(v))) {
        /* Store.put fusionne : sans un `null` explicite, l'ancienne
           valeur restait. On vide aussi la clé importée qui
           l'alimente (fat, lean...), sinon elle réapparaîtrait. */
        row[m.cle] = null;
        const al = ALIAS.find((a) => a.cle === m.cle);
        if (al) row[al.src] = null;
        return;
      }
      row[m.cle] = m.stockeEnMinutes ? Math.round(Number(v) * 60) : Number(v);
      n++;
    });
    const sienne = saisieDe(k);
    if (sienne && sienne.id) cur.id = sienne.id;
    else delete cur.id;
    if (cur.id) {
      const fusion = Object.assign({}, Store.find('healthDays', cur.id) || {}, row);
      const reste = Object.keys(fusion).filter((c) => c !== 'day' && c !== 'id' && c.charAt(0) !== '_' &&
        fusion[c] != null && fusion[c] !== '');
      /* Plus aucune mesure : la journée disparaît vraiment. */
      if (!reste.length) Store.del('healthDays', cur.id);
      else Store.put('healthDays', cur.id, row);
    } else if (n) Store.add('healthDays', row);
    Store.set('healthInsight', null);
    render();
    UI.toast(n ? n + (n > 1 ? ' mesures enregistrées' : ' mesure enregistrée') : 'Journée vidée');
    if (n && global.Anim) Anim.confettis(24);
  }

  async function editGoals() {
    const g = goals();
    const res = await UI.promptSheet('Mes objectifs', [
      { name: 'steps', label: 'Pas par jour', type: 'number', inputmode: 'numeric', value: g.steps },
      { name: 'exercise', label: 'Minutes d\'exercice', type: 'number', inputmode: 'numeric', value: g.exercise },
      { name: 'active', label: 'Calories actives', type: 'number', inputmode: 'numeric', value: g.active },
      { name: 'sleep', label: 'Sommeil (heures)', type: 'number', step: '0.25', inputmode: 'decimal', value: Math.round(g.sleep / 6) / 10 }
    ], 'Enregistrer');
    if (!res) return;
    Store.set('healthGoals', { steps: +res.steps || 10000, exercise: +res.exercise || 30, active: +res.active || 500, sleep: Math.round((+res.sleep || 7.5) * 60) });
    render();
  }

  /* ============================================================
     Lecture IA

     Réduite à ce qu'on lit vraiment : un verdict et trois actions.
     L'IA part du bilan déjà calculé sur l'appareil, elle ne le
     refait pas : elle l'explique et dit quoi faire.
     ============================================================ */
  const INSIGHT_SCHEMA = AI.T.obj({
    verdict: AI.T.str('Deux phrases maximum, en francais simple, sans jargon medical, sans flatterie et sans diagnostic'),
    actions: AI.T.arr(AI.T.obj({
      quoi: AI.T.str('Une action precise et faisable aujourd hui, en une ligne'),
      pourquoi: AI.T.str('Le gain attendu, en une ligne simple, avec le chiffre qui le justifie')
    }), 'Exactement trois actions concretes, la plus utile d abord')
  }, ['verdict', 'actions']);

  async function insight() {
    if (!AI.available()) return UI.echecIA('NO_KEY', { titre: "L'explication demande une clé IA" });
    const days = lastDays(Math.max(14, range));
    const food = global.Food ? Food.summary(7) : [];
    ouverts.add('ia');
    const cible = root && root.querySelector('[data-repli="ia"] .rcorps');
    if (cible) cible.innerHTML = UI.thinking('Je relis ton bilan…');
    const CLES = ['steps', 'sleep', 'hrRest', 'hrv', 'resp', 'spo2', 'vo2', 'weight', 'bpSys', 'bpDia', 'exercise'];
    const table = days.filter((d) => CLES.some((k) => d[k] != null)).map((d) =>
      d.day + ' : ' + [
        d.steps != null ? d.steps + ' pas' : null,
        d.exercise != null ? d.exercise + ' min exercice' : null,
        d.active != null ? Math.round(d.active) + ' kcal actives' : null,
        d.sleep != null ? Math.round(d.sleep) + ' min de sommeil' : null,
        d.hrRest != null ? 'FC repos ' + Math.round(d.hrRest) : null,
        d.hrv != null ? 'VFC ' + Math.round(d.hrv) + ' ms' : null,
        d.weight != null ? d.weight + ' kg' : null,
        d.spo2 != null ? 'oxygène ' + Math.round(d.spo2) + ' %' : null,
        d.bpSys != null || d.bpDia != null ? 'tension ' + (d.bpSys != null ? Math.round(d.bpSys) : '?') + '/' + (d.bpDia != null ? Math.round(d.bpDia) : '?') + ' mmHg' : null,
        d.resp != null ? 'respiration ' + Math.round(d.resp) + '/min' : null,
        d.vo2 != null ? 'VO2 max ' + d.vo2 + ' ml/kg/min' : null
      ].filter(Boolean).join(', ')).join('\n');

    const nutri = food.filter((f) => f.kcal).map((f) => f.day + ' : ' + Math.round(f.kcal) + ' kcal, ' + Math.round(f.prot) + ' g de protéines').join('\n');
    const b = calculBilan(UI.day.today());
    const constats = b.lignes.concat(b.autres).map((l) => '- ' + l.titre + ' [' + NIV[l.niveau] + '] : ' + l.valeur + ' (' + l.repere + '). ' + l.texte)
      .concat(b.ok.map((x) => '- ' + x.titre + ' [va bien] : ' + x.valeur)).join('\n');

    try {
      const res = await AI.json(
        "Tu lis des données Apple Santé. Sois factuel, direct, sans flatterie et sans alarmisme. Tu n'es pas médecin : aucun diagnostic, " +
        "seulement « à surveiller » ou « à montrer à un médecin ».\n\n" +
        "BILAN DÉJÀ CALCULÉ (fiable, pars de là, ne le contredis pas) :\n" + (constats || 'rien de notable') + "\n\n" +
        "DONNÉES QUOTIDIENNES :\n" + (table || 'aucune') + "\n\n" +
        (nutri ? "ALIMENTATION :\n" + nutri + "\n\n" : "") +
        (global.Mood ? "VIE SOCIALE ET ÉQUILIBRE :\n" + Mood.describe() + "\n\n" : "") +
        "Objectifs : " + JSON.stringify(goals()) + "\n\n" +
        "Regarde en particulier la tension, la respiration et la VO2 max quand elles sont présentes. " +
        "Donne un verdict de deux phrases au plus, puis exactement trois actions faisables aujourd'hui, la plus utile d'abord, " +
        "chacune avec le chiffre qui la justifie. Des phrases courtes, des mots de tous les jours : « battements du cœur au repos » " +
        "plutôt que « FC de repos », « récupération » plutôt que « VFC ». Réponds en français.",
        INSIGHT_SCHEMA, { cache: false, temperature: 0.5 });
      Store.set('healthInsight', { at: Date.now(), data: res });
      render();
    } catch (e) {
      render();
      UI.echecIA(e, {
        titre: "L'explication n'a pas pu être faite",
        reessayer: () => insight(),
        repli: { nom: 'Voir mes mesures', faire: () => mesMesures() }
      });
    }
  }

  /* Repli sans IA : le bilan complet calculé sur l'appareil et la
     dernière valeur connue de chaque mesure. Un appui ouvre sa courbe. */
  function mesMesures() {
    const b = calculBilan(UI.day.today());
    const lignes = METRIQUES.map((m) => ({ m: m, d: dernierJour(m.cle) })).filter((x) => x.d);
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px">Mes mesures</h2>' +
      (b.vide ? '' : '<div class="panel bilan2-det" style="margin-top:10px">' + signauxHtml(b, null) + '</div>') +
      (lignes.length
        ? '<div class="list" style="margin-top:12px">' + lignes.map((x) =>
            '<button class="rowitem" style="width:100%;text-align:left" data-mesure="' + UI.attr(x.m.cle) + '">' +
              '<span class="tx"><b style="font-weight:600">' + UI.esc(x.m.nom) + '</b>' +
              '<small>' + UI.esc(String(x.m.fmt(Number(x.d[x.m.cle])))) + (x.m.unite ? ' ' + UI.esc(x.m.unite) : '') +
              ' · ' + UI.esc(fraicheur(x.d.day)) + '</small></span>' +
              Icon('chevron', 16) + '</button>').join('') + '</div>'
        : UI.empty('pulse', 'Aucune mesure', 'Importe tes données Santé ou saisis une valeur pour commencer.')) +
      (b.vide ? '<p class="muted" style="font-size:11px;margin-top:10px">Une lecture de tendance, pas un avis médical.</p>' : '') +
      '</div>',
      { onMount: (sh) => sh.querySelectorAll('[data-mesure]').forEach((x) => x.onclick = () => { UI.closeSheet(); setTimeout(() => detailMetrique(x.dataset.mesure), 200); }) });
  }

  /* Expose pour les autres modules. */
  function today() { return dayOf(UI.day.today()) || {}; }
  function streakActive(goalSteps) {
    const g = goalSteps || goals().steps;
    let n = 0;
    for (let i = 0; i < 400; i++) {
      const d = dayOf(UI.day.add(UI.day.today(), -i));
      if (d && d.steps >= g) n++; else if (i > 0) break;
    }
    return n;
  }

  /* Pour l'accueil : la saisie de la journée (moral, sommeil...)
     et les constats chiffrés du bilan. */
  function saisir() { jour = UI.day.today(); return manualDay(); }

  /* Pour le bilan du dimanche (N2) : la forme des 7 derniers jours,
     un feu, une phrase, quatre lignes au plus. */
  function momentSemaine() {
    const b = calculBilan(UI.day.today());
    if (!b || b.vide) return null;
    const lignes = b.lignes.map((l) => ({ titre: l.titre, valeur: l.valeur }))
      .concat(b.ok.map((x) => ({ titre: x.titre, valeur: x.valeur }))).slice(0, 4);
    return { feu: FEU[b.niveau] || 'neutre', phrase: b.titre, lignes: lignes };
  }

  global.Health = { mount, today, lastDays, goals, streakActive, TYPES, saisir, momentSemaine, bilan: (day) => calculBilan(day || UI.day.today()) };
  App.register('health', { mount: mount });
})(window);
