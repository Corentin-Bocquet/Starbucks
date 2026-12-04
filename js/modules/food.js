/* ============================================================
   EVER : Alimentation

   Ce que fait ce module :
     - un journal par jour, quatre moments, ajout en trois secondes
     - trois facons d'ajouter : photo analysee par Gemini, recherche
       dans Open Food Facts (900 000 produits, code-barres compris),
       saisie manuelle
     - macros complètes avec objectifs et anneaux
     - une analyse quotidienne qui dit ce qui va, ce qui ne va pas,
       et surtout qui reecrit le repas en changeant deux ou trois
       aliments plutôt que de tout jeter
     - passerelle MyFitnessPal par import et export de fichiers

   Sur MyFitnessPal, une précision honnete : l'API publique est
   fermee depuis 2020, l'acces est réservé aux partenaires sous
   contrat. Aucune bibliotheque ne contourne cela sans stocker le
   mot de passe de l'utilisateur, ce qu'on ne fera pas. Le pont
   passe donc par des fichiers, dans les deux sens, et l'interface
   NutritionBridge ci-dessous est prête a recevoir une vraie API
   le jour ou l'acces existe.
   ============================================================ */
(function (global) {
  'use strict';

  const SLOTS = [
    { id: 'matin',     nom: 'Petit-déjeuner', icon: 'coffee' },
    { id: 'midi',      nom: 'Déjeuner',       icon: 'fork' },
    { id: 'soir',      nom: 'Dîner',          icon: 'plate' },
    { id: 'collation', nom: 'Collations',     icon: 'apple' }
  ];

  const MACROS = [
    { k: 'prot',  nom: 'Protéines', unit: 'g', kcal: 4 },
    { k: 'carb',  nom: 'Glucides',  unit: 'g', kcal: 4 },
    { k: 'fat',   nom: 'Lipides',   unit: 'g', kcal: 9 },
    { k: 'fiber', nom: 'Fibres',    unit: 'g', kcal: 0 }
  ];

  let viewDay = UI.day.today();
  let root = null;
  let detacheGeste = null;
  let detacheLignes = null;
  let actif = false;

  /* Retirer un repas : tout de suite, avec 5 s pour Annuler. */
  function retirerRepas(id) {
    const m = Store.find('meals', id);
    if (!m) return;
    /* Le repas retiré faisait partie de l'analyse : elle est fausse,
       à l'aller comme au retour. */
    const refaire = () => { Store.set('analysis.' + m.day, null); if (actif && root) render(); };
    UI.supprimer('meals', id, { message: m.nom + ' retiré', rendu: refaire });
    refaire();
  }

  function dupliquerRepas(id) {
    const m = Store.find('meals', id);
    if (!m) return;
    const copie = Object.assign({}, m);
    delete copie.id; delete copie._up;
    copie.day = viewDay;
    Store.add('meals', copie);
    Store.set('analysis.' + viewDay, null);
    UI.haptic('success');
    render();
    UI.toast(m.nom + ' ajouté une deuxième fois');
  }

  /* L'objectif de base, tel qu'enregistré dans Moi > Objectifs. Il ne
     porte jamais le bonus d'une séance : Moi > Objectifs enregistre
     `Object.assign(Food.goals(), …)`, un bonus ici y resterait collé. */
  const goals = () => Object.assign({}, SEED.NUTRI_DEFAULTS, Store.get('nutriGoals', {}));
  /* Sans jour, `entries()` rend le jour AFFICHÉ dans Alimentation
     (`viewDay`), pas aujourd'hui : c'est réservé à ce module. Les
     autres (Délices, Aujourd'hui, le brief) passent toujours
     `UI.day.today()`, sinon un balayage vers hier faussait leurs
     calculs. */
  const entries = (d) => Store.all('meals').filter((m) => m.day === (d || viewDay));

  /* ============================================================
     L'objectif du jour

     Une séance notée ce jour-là s'ajoute à l'objectif : ses kcal à
     l'énergie, et 500 ml d'eau par heure d'effort. L'interrupteur
     « Ajuster selon mon sport » (nutriGoals.sport, activé par
     défaut) le coupe. Calculé à la lecture, jamais enregistré.
     ============================================================ */
  function objectifJour(day) {
    const d = day || UI.day.today();
    const g = goals();
    const out = { kcal: Number(g.kcal) || 0, water: Number(g.water) || 0, prot: Number(g.prot) || 0, bonus: null };
    if (g.sport === false || !global.Sport || typeof Sport.duJour !== 'function') return out;
    let j = null;
    try { j = Sport.duJour(d); } catch (e) { j = null; }
    if (!j || !j.seances) return out;
    const kcal = Math.max(0, Math.round(Number(j.kcal) || 0));
    const minutes = Math.max(0, Math.round(Number(j.minutes) || 0));
    const water = Math.round(minutes / 60 * 500 / 50) * 50;
    if (!kcal && !water) return out;
    out.kcal += kcal; out.water += water;
    out.bonus = { kcal: kcal, water: water,
      raison: (j.seances > 1 ? j.seances + ' séances' : 'séance') + (minutes ? ' de ' + UI.fmt.dur(minutes).trim() : '') };
    return out;
  }
  /* Les objectifs de base, avec l'énergie et l'eau du jour. */
  const goalsDu = (d) => { const o = objectifJour(d); return Object.assign(goals(), { kcal: o.kcal, water: o.water, bonus: o.bonus }); };

  function totals(list) {
    const t = { kcal: 0, prot: 0, carb: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0 };
    (list || entries()).forEach((m) => {
      Object.keys(t).forEach((k) => { t[k] += Number(m[k]) || 0; });
    });
    return t;
  }
  const water = (d) => Store.get('water.' + (d || viewDay), 0);
  const setWater = (v, d) => Store.set('water.' + (d || viewDay), Math.max(0, v));

  /* ============================================================
     Rendu principal
     ============================================================ */
  function mount(el, rest) {
    root = el;
    actif = true;
    render();
    /* Raccourci de l'écran d'accueil « Scanner un repas » (#/food/scan) :
       on lance le scan photo, puis on remet l'adresse sur Alimentation pour
       qu'un redessin ou un retour ne le relance pas. */
    if (rest && rest[0] === 'scan') {
      try { history.replaceState(null, '', location.pathname + location.search + '#/forme/alimentation'); } catch (e) { /* sans effet */ }
      setTimeout(scanRaccourci, 60);
    }
  }

  /* Sur un ordinateur, le sélecteur de fichiers exige un clic de
     l'utilisateur : on passe par une petite fiche avec un bouton.
     Sur téléphone, scanFlow ouvre déjà sa propre fiche de choix. */
  function scanRaccourci() {
    if (!actif) return;
    if (!AI.available()) return needKey();
    if (matchMedia('(pointer: coarse)').matches) return scanFlow();
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px">Scanner un repas</h2>' +
      '<p class="mdesc">Prends ou choisis une photo de ton assiette, l\'IA estime les calories et les macros.</p>' +
      '<button class="btn primary block lg" style="margin-top:18px" data-go>' + Icon('camera', 18) + 'Choisir une photo</button>' +
      '</div>',
      { onMount: (sh) => { sh.querySelector('[data-go]').onclick = () => { UI.closeSheet(); setTimeout(scanFlow, 180); }; } });
  }

  /* Appelé par le routeur quand on quitte la page : les flèches du
     clavier et le balayage restaient branchés et changeaient le
     jour du journal depuis une autre page. */
  function unmount() {
    actif = false;
    if (detacheGeste) { detacheGeste(); detacheGeste = null; }
    if (detacheLignes) { detacheLignes(); detacheLignes = null; }
  }

  function render() {
    /* Un ajout lancé depuis une autre page (Aujourd'hui, Santé) ne
       redessine pas une vue cachée et ne rebranche pas les gestes. */
    if (!root || !actif) return;
    const g = goalsDu(viewDay), list = entries(), t = totals(list);
    const isToday = viewDay === UI.day.today();

    /* L'ordre de la page suit ce qu'on vient regarder, pas l'ordre
       dans lequel les blocs ont ete ecrits. Ce qui reste a manger
       et l'analyse du jour etaient tout en bas : c'est justement ce
       qu'on ouvre l'application pour savoir. */
    root.innerHTML =
      '<div class="wrap">' +
        dayNav(isToday) +
        bilanNutri() +
        ringsBlock(t, g) +
        addBlock() +
        habituelBlock(isToday) +
        macroBlock(t, g) +
        mealsBlock(list) +
        waterBlock(g) +
        cafeineBlock(list, isToday) +
        conseilsBlock(t, g, isToday) +
      '</div>';

    bind();
    Imagerie.peupler(root, { generer: true, max: 3 });
  }

  function dayNav(isToday) {
    /* L'astuce du balayage ne s'affiche que les premieres fois :
       une fois le geste connu, la phrase devient du bruit. */
    const vus = Store.get('astuceBalayage', 0);
    const astuce = (vus < 4 && global.Gestes && Gestes.tactile())
      ? '<div class="indice-geste">' + Icon('swipe', 15) + 'Balaie l\'écran pour changer de jour</div>' : '';
    if (astuce) Store.set('astuceBalayage', vus + 1);

    return '<div class="row-between" style="padding:14px 0 2px">' +
      '<button class="tbtn" data-day="-1" aria-label="Jour précédent">' + Icon('back', 18) + '</button>' +
      '<div style="text-align:center"><b style="font-size:17px;letter-spacing:-.02em">' + UI.esc(UI.day.label(viewDay)) + '</b></div>' +
      '<button class="tbtn" data-day="1" aria-label="Jour suivant" ' + (isToday ? 'style="opacity:.3"' : '') + '>' + Icon('next', 18) + '</button>' +
      '</div>' + astuce;
  }

  /* L'anneau de la maquette Aurora : un dégradé cyan vers indigo,
     le total mangé au centre, et à droite ce qui reste, en grand. */
  function ringsBlock(t, g) {
    const over = t.kcal > g.kcal;
    const left = Math.max(0, Math.round(g.kcal - t.kcal));
    const p = Math.min(1, g.kcal ? t.kcal / g.kcal : 0);
    const R = 59, C = 2 * Math.PI * R;
    const protReste = Math.max(0, Math.round(g.prot - t.prot));
    return '<div class="panel anneau-jour">' +
      '<div class="ajr">' +
        '<svg viewBox="0 0 132 132" aria-hidden="true"><defs><linearGradient id="ajg" x1="0" x2="1" y1="0" y2="1">' +
          '<stop offset="0" stop-color="' + (over ? '#FFB36B' : '#5BE0F5') + '"/><stop offset="1" stop-color="' + (over ? '#FF5E7A' : '#7B8CFF') + '"/></linearGradient></defs>' +
          '<circle class="ajpiste" cx="66" cy="66" r="' + R + '" fill="none" stroke-width="14"/>' +
          (p > 0 ? '<circle cx="66" cy="66" r="' + R + '" fill="none" stroke="url(#ajg)" stroke-width="14" stroke-linecap="round" ' : '<circle r="0" ') +
            'stroke-dasharray="' + (C * p).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 66 66)"/></svg>' +
        '<div class="ajc"><b>' + UI.fmt.n(t.kcal) + '</b><small>sur ' + UI.fmt.n(g.kcal) + ' kcal</small></div>' +
      '</div>' +
      '<div class="ajd">' +
        '<small class="eyebrow">' + (over ? 'Dépassement' : 'Il te reste') + '</small>' +
        '<b>' + UI.fmt.n(over ? Math.round(t.kcal - g.kcal) : left) + '</b>' +
        '<span>' + (over ? 'kcal au-dessus de l\'objectif' : 'kcal, dont ' + UI.fmt.n(protReste) + ' g de protéines') + '</span>' +
        (g.bonus && g.bonus.kcal ? '<small class="mg-bonus">' + Icon('dumbbell', 13) + 'dont +' + UI.fmt.n(g.bonus.kcal) + ' kcal de séance</small>' : '') +
      '</div></div>';
  }

  const TEINTES_MACRO = { prot: '#5BC8F5', carb: '#F5B85B', fat: '#F57FA0', fiber: '#7FE08A' };
  /* Les macros tiennent sur une ligne qu'on déplie : le détail en
     barres, les sucres et le sodium ne servent qu'à qui les cherche. */
  let macrosOuvertes = false;
  function macroBlock(t, g) {
    const rows = MACROS.map((m) => {
      const v = t[m.k] || 0, target = g[m.k] || 0;
      const pct = target ? Math.min(100, 100 * v / target) : 0;
      const over = target && v > target * 1.08;
      const c = over ? 'var(--warn)' : TEINTES_MACRO[m.k];
      return '<div class="macro"><div class="row-between">' +
        '<b>' + UI.esc(m.nom) + '</b>' +
        '<span class="muted tabnum">' + UI.fmt.n(v) + ' / ' + UI.fmt.n(target) + ' ' + m.unit + '</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct.toFixed(0) + '%;background:' + c + ';--c:' + c + '"></div></div></div>';
    }).join('');
    const extra = [['Sucres', t.sugar, g.sugar, 'g'], ['Sodium', t.sodium, g.sodium, 'mg']].map((x) =>
      '<div class="row-between macro-extra"><span>' + x[0] + '</span><span class="muted tabnum">' + UI.fmt.n(x[1] || 0) +
        (x[2] ? ' / ' + UI.fmt.n(x[2]) : '') + ' ' + x[3] + '</span></div>').join('');
    const resume = MACROS.map((m) => '<span><small><i style="--c:' + TEINTES_MACRO[m.k] + '"></i>' + UI.esc(m.nom) + '</small>' +
      '<b class="tabnum">' + UI.fmt.n(t[m.k] || 0) + ' g</b></span>').join('');
    return '<details class="repli macros-pli"' + (macrosOuvertes ? ' open' : '') + '>' +
      '<summary><span class="macros-ligne">' + resume + '</span><span class="rchev" aria-hidden="true">' + Icon('next', 15) + '</span></summary>' +
      '<div class="rcorps macros-jour">' + rows + extra + '</div></details>';
  }

  /* ============================================================
     Le mini-bilan nutrition

     Le même calcul que la carte Bilan de Santé (js/engines/bilan.js),
     vu par l'assiette : une ligne pour la semaine, une pour le jour.
     Un toucher ouvre le détail, chiffres et repères compris.
     ============================================================ */
  function nutriDuBilan() {
    if (!global.Health || !Health.bilan) return null;
    try { const b = Health.bilan(viewDay); return b && b.nutrition ? b.nutrition : null; } catch (e) { return null; }
  }

  function bilanNutri() {
    const n = nutriDuBilan();
    if (!n) return '';
    const sem = n.semaine, j = n.jour;
    if (!j.n && !sem.nJours) return '';
    const liste = (l) => l.length > 1 ? l.slice(0, -1).join(', ') + ' et ' + l[l.length - 1] : l[0];
    let feu = 'neutre', phrase;
    if (sem.nJours < 3) phrase = 'Note 3 jours pour le bilan de la semaine (' + sem.nJours + ' sur 3)';
    else if (sem.lignes.length) {
      feu = 'orange';
      const t = liste(sem.lignes.slice(0, 2).map((l) => l.titre.toLowerCase()));
      phrase = t.charAt(0).toUpperCase() + t.slice(1) + ' à surveiller cette semaine';
    } else { feu = 'vert'; phrase = 'Semaine équilibrée, rien à signaler'; }
    /* Une journée en cours ne se juge pas : avant 18 h, on dit
       seulement où on en est. La remarque vient le soir, ou pour un
       jour passé. */
    const enCours = viewDay === UI.day.today() && new Date().getHours() < 18;
    const jourTxt = !j.n ? 'Rien de noté ce jour'
      : enCours ? 'En cours · ' + UI.fmt.n(j.kcal || 0) + ' kcal notées'
      : (j.remarques.length ? 'Ce jour : ' + j.remarques.join(', ')
        : 'Ce jour : protéines à ' + (j.pctProt || 0) + ' % de l\'objectif');
    return '<button class="panel nutri-bilan" data-act="bilanNutri">' +
      '<span class="auj-feu" data-feu="' + feu + '" role="img" aria-label="Bilan nutrition"><i></i></span>' +
      '<span class="tx"><b>' + UI.esc(phrase) + '</b><small>' + UI.esc(jourTxt) + '</small></span>' +
      '<span class="auj-chev">' + Icon('next', 16) + '</span></button>';
  }

  function detailNutri() {
    const n = nutriDuBilan();
    if (!n) return;
    const sem = n.semaine;
    const NIV = { surveiller: 'À surveiller', medecin: 'À montrer à un médecin' };
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px">Bilan nutrition</h2>' +
      '<p class="mdesc">' + (sem.nJours >= 3 ? sem.nJours + ' jours notés sur les 7 derniers' : 'Pas encore assez de jours notés : il en faut 3 sur 7.') + '</p>' +
      '<div class="panel bilan2-det" style="margin-top:12px">' +
        (sem.lignes.length ? sem.lignes.map((l) =>
          '<div class="b2det" data-niveau="' + l.niveau + '"><span class="b2pt" aria-hidden="true"><i></i></span><div class="b2c">' +
            '<span class="b2h"><b>' + UI.esc(l.titre) + '</b><span class="b2v tabnum">' + UI.esc(l.valeur) + '</span></span>' +
            '<small>' + NIV[l.niveau] + ' · ' + UI.esc(l.repere) + '</small><p>' + UI.esc(l.texte) + '</p>' +
            (l.conseil ? '<p class="b2faire">' + Icon('next', 13) + '<span>' + UI.esc(l.conseil) + '</span></p>' : '') +
          '</div></div>').join('') : '<p class="b2rien">' + (sem.nJours >= 3 ? 'Rien à surveiller cette semaine.' : 'Le bilan apparaîtra ici.') + '</p>') +
        (sem.ok.length ? '<div class="b2okliste"><small class="b2eti">Ce qui va bien</small>' + sem.ok.map((x) =>
          '<div class="b2okl"><span>' + Icon('check', 14) + UI.esc(x.titre) + '</span><span class="tabnum">' + UI.esc(x.valeur) + '</span></div>').join('') + '</div>' : '') +
        '<p class="b2pied">Repères grand public. Pas un avis médical.</p>' +
      '</div></div>');
  }

  function waterBlock(g) {
    const w = water(), pct = Math.min(100, 100 * w / (g.water || 2500));
    return '<div class="panel" style="margin-top:12px">' +
      '<div class="row-between" style="margin-bottom:8px">' +
        '<b style="display:flex;align-items:center;gap:7px">' + Icon('water', 17) + 'Eau</b>' +
        '<span class="muted tabnum">' + UI.fmt.n(w) + ' / ' + UI.fmt.n(g.water) + ' ml' +
          (g.bonus && g.bonus.water ? ' · dont ' + UI.fmt.n(g.bonus.water) + ' de séance' : '') + '</span></div>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + pct.toFixed(0) + '%;background:var(--info)"></div></div>' +
      '<div class="btnrow" style="margin-top:10px">' +
        '<button class="btn sm soft" data-water="250">+ 25 cl</button>' +
        '<button class="btn sm soft" data-water="500">+ 50 cl</button>' +
        '<button class="btn sm ghost" data-water="-250">Retirer</button>' +
      '</div></div>';
  }

  /* Quatre facons d'ajouter, quatre tuiles photo. Avant, c'etait
     deux boutons pleins et deux boutons fantomes : la hierarchie
     ne voulait rien dire et rien ne donnait envie d'etre touche. */
  /* Les façons d'ajouter : des carrés de verre, icône et mot, comme
     sur la maquette. Ils défilent si l'écran est étroit. */
  function addBlock() {
    const A = [
      ['scan', 'camera', 'Photo', 'Photo du plat'], ['barcode', 'scan', 'Code-barres', 'Code-barres'], ['search', 'search', 'Chercher', 'Chercher un aliment'],
      ['manual', 'edit', 'À la main', 'Saisir à la main'], ['fromcodex', 'pot', 'Manger', 'Depuis Café, Bar, Recettes']
    ];
    /* Cinq façons, toutes visibles d'un coup : la cinquième ne se
       cache plus derrière un défilement. */
    return '<div class="carres cinq">' + A.map((x) =>
      '<button class="carre" data-act="' + x[0] + '" aria-label="' + UI.attr(x[3]) + '">' + Icon(x[1], 22) + '<span>' + x[2] + '</span></button>').join('') + '</div>';
  }

  /* Un repas = une carte de verre : son nom, ce qu'il contient en
     une ligne, ses calories, et le « + » pour y ajouter. Les plats
     déjà notés se déplient dessous. */
  function mealsBlock(list) {
    return '<div class="section repas-jour">' + SLOTS.map((s) => {
      const items = list.filter((m) => m.slot === s.id);
      const kcal = items.reduce((a, b) => a + (Number(b.kcal) || 0), 0);
      const resume = items.length ? items.map((m) => m.nom).join(', ') : 'Rien de noté';
      return '<div class="repas">' +
        '<button class="rtete" data-addslot="' + s.id + '" aria-label="Ajouter au ' + UI.attr(s.nom.toLowerCase()) + '">' +
          '<span class="ric">' + Icon(s.icon, 18) + '</span>' +
          '<span class="rtx"><b>' + UI.esc(s.nom) + '</b><small>' + UI.esc(resume) + '</small></span>' +
          '<span class="rk tabnum">' + (kcal ? UI.fmt.n(kcal) + ' kcal' : '') + '</span>' +
          '<span class="rplus">' + Icon('plus', 16) + '</span>' +
        '</button>' +
        (items.length ? '<div class="list">' + items.map(mealRow).join('') + '</div>' : '') +
      '</div>';
    }).join('') + '</div>';
  }

  function mealRow(m) {
    const q = m.qty ? UI.fmt.n(m.qty) + ' ' + UI.esc(m.unit || 'g') : '';
    /* Un aliment de la table interne rapporte sa famille, donc sa
       couleur : le journal se lit alors comme une image et pas
       comme un tableau. */
    const ref = global.ALIMENTS ? ALIMENTS.TABLE.find((a) => ALIMENTS.norm(a.nom) === ALIMENTS.norm(m.nom)) : null;
    /* Une photo de l'aliment, toujours. La photo enregistree si on
       en a une, sinon celle de la photothèque libre. L'icone sur
       aplat colore n'est plus qu'un dernier recours invisible. */
    const vign = m.photoUrl || m.image
      ? '<span class="thumb"><img loading="lazy" src="' + UI.attr(m.photoUrl || m.image) + '" alt=""></span>'
      : '';
    const ligne = '<div class="rowitem" data-meal="' + UI.attr(m.id) + '">' + vign +
      '<span class="tx"><b>' + UI.esc(m.nom) + '</b><small>' + [q, m.brand ? UI.esc(m.brand) : '', m.caf ? UI.fmt.n(m.caf) + ' mg de caféine' : ''].filter(Boolean).join(' · ') + '</small></span>' +
      (m.aEstimer
        ? '<span class="rt badge-estimer">à estimer</span>'
        : '<span class="rt tabnum">' + (m.estime ? '<i class="env">env.</i>' : '') + UI.fmt.n(m.kcal) + ' kcal</span>') + '</div>';
    /* Tirer la ligne vers la gauche decouvre les deux actions
       qu'on fait vraiment : dupliquer et supprimer. */
    return global.Gestes ? Gestes.ligne(ligne, [
      { id: 'dup:' + m.id, icon: 'copy', label: 'Copier', classe: 'accent' },
      { id: 'del:' + m.id, icon: 'trash', label: 'Retirer', classe: 'danger' }
    ]) : ligne;
  }

  /* ============================================================
     Comme d'habitude

     Ce qu'on mange souvent au même moment revient en un toucher :
     un repas noté au moins trois fois en 14 jours sur ce moment de
     la journée (petit-déjeuner, déjeuner…), pas encore noté
     aujourd'hui. On reprend la dernière fois telle quelle.
     ============================================================ */
  function habitudes(slot) {
    const debut = UI.day.add(UI.day.today(), -14);
    const auj = UI.day.today();
    const deja = new Set(entries(auj).filter((m) => m.slot === slot).map((m) => global.ALIMENTS ? ALIMENTS.norm(m.nom) : m.nom));
    const par = new Map();
    Store.all('meals').forEach((m) => {
      if (m.slot !== slot || m.day < debut || m.day >= auj || m.aEstimer) return;
      const k = global.ALIMENTS ? ALIMENTS.norm(m.nom) : m.nom;
      const x = par.get(k) || { n: 0, jours: new Set(), dernier: m };
      x.jours.add(m.day); x.n = x.jours.size;
      if ((m._at || 0) >= (x.dernier._at || 0)) x.dernier = m;
      par.set(k, x);
    });
    return Array.from(par.entries()).filter(([k, x]) => x.n >= 3 && !deja.has(k))
      .sort((a, b) => b[1].n - a[1].n).slice(0, 3).map(([, x]) => x.dernier);
  }
  function habituelBlock(isToday) {
    if (!isToday) return '';
    const slot = guessSlot();
    const l = habitudes(slot);
    if (!l.length) return '';
    const nomSlot = (SLOTS.find((x) => x.id === slot) || {}).nom || '';
    return '<div class="habitude"><small class="eyebrow">Comme d\'habitude · ' + UI.esc(nomSlot.toLowerCase()) + '</small>' +
      '<div class="habchips">' + l.map((m) =>
        '<button class="habchip" data-hab="' + UI.attr(m.id) + '" aria-label="Ajouter ' + UI.attr(m.nom) + '">' + Icon('plus', 14) +
          '<span>' + UI.esc(m.nom) + '</span><i class="tabnum">' + UI.fmt.n(m.kcal) + ' kcal</i></button>').join('') + '</div></div>';
  }
  function ajouterHabitude(id) {
    const m = Store.find('meals', id);
    if (!m) return;
    const copie = Object.assign({}, m);
    delete copie.id; delete copie._up; delete copie._at;
    const auj = UI.day.today();
    const n = addEntry(copie, guessSlot(), { day: auj, toast: false });
    UI.haptic('success');
    /* Annuler défait aussi l'analyse du jour, comme retirerRepas :
       elle avait compté le repas annulé. */
    UI.toast(m.nom + ' ajouté', 5000, { label: 'Annuler', fn: () => {
      Store.del('meals', n.id); Store.set('analysis.' + auj, null); render();
    } });
  }

  /* ============================================================
     La caféine du jour

     Comptée sur ce qui est consigné : les cafés du Codex portent
     leur caféine, et les anciennes lignes la retrouvent par leur
     nom. Repère doux, pas un avis médical : 400 mg par jour pour un
     adulte (repère européen), et après 14 h un café peut encore
     peser sur la nuit.
     ============================================================ */
  const CAF_TAILLE = { tall: 355 / 473, grande: 1, venti: 591 / 473 };
  function cafeineDe(m) {
    if (m.caf != null) return Number(m.caf) || 0;
    if (typeof DRINKS === 'undefined') return 0;
    const p = String(m.nom || '').split(' · ');
    const d = DRINKS.find((x) => x.nom === p[0]);
    if (!d || !d.caf) return 0;
    const f = CAF_TAILLE[String(p[1] || 'grande').toLowerCase()] || 1;
    return Math.round(d.caf * f * (Number(m.qty) > 0 && m.unit !== 'g' && m.unit !== 'ml' ? Number(m.qty) : 1));
  }
  /* L'heure d'un repas : celle où il a été noté quand c'était le jour
     même, sinon l'heure typique de son moment (une ligne ajoutée le
     lendemain ne dit rien de l'heure où on l'a bue). */
  const HEURE_SLOT = { matin: 8, midi: 13, collation: 16, soir: 20 };
  function heureDe(m) {
    if (m._at && UI.day.key(m._at) === m.day) return new Date(m._at).getHours() + new Date(m._at).getMinutes() / 60;
    return HEURE_SLOT[m.slot] != null ? HEURE_SLOT[m.slot] : 12;
  }
  /* Ce que le journal d'un jour dit pour Santé : l'eau, les boissons
     à caféine (et celles d'après 14 h), les verres d'alcool (et ceux
     d'après 18 h). Une seule source, lue par Santé et le bilan. */
  /* Les verres d'alcool d'une ligne : enregistrés depuis la 14, et
     retrouvés par la fiche du Bar pour une ligne plus ancienne. */
  function verresDe(m) {
    if (!m) return 0;
    if (m.verres != null) return Number(m.verres) || 0;
    if (m.codex && m.codex.tab === 'ck' && global.Codex && typeof Codex.verresDe === 'function') {
      const v = Codex.verresDe(m.codex.id) || 0;
      const q = Number(m.qty) > 0 && m.unit === 'verre' ? Number(m.qty) : 1;
      return Math.round(v * q * 10) / 10;
    }
    return 0;
  }
  function journal(day, liste) {
    const d = day || UI.day.today();
    const l = Array.isArray(liste) ? liste : entries(d);
    const cafs = l.filter((m) => cafeineDe(m) > 0);
    const tard = cafs.filter((m) => heureDe(m) >= 14);
    const verres = (x) => x.reduce((a, m) => a + verresDe(m), 0);
    const soir = l.filter((m) => verresDe(m) > 0 && heureDe(m) >= 18);
    const r1 = (v) => Math.round(v * 10) / 10;
    return {
      day: d, n: l.length, eau: Number(water(d)) || 0,
      cafes: cafs.length, caf: cafs.reduce((a, m) => a + cafeineDe(m), 0),
      cafesTard: tard.length, heureCafeTard: tard.length ? Math.max.apply(null, tard.map(heureDe)) : null,
      verres: r1(verres(l)), verresSoir: r1(verres(soir))
    };
  }

  function cafeineBlock(list, isToday) {
    const avec = list.filter((m) => cafeineDe(m) > 0);
    if (!avec.length) return '';
    const tot = avec.reduce((a, m) => a + cafeineDe(m), 0);
    const tard = avec.some((m) => m._at && new Date(m._at).getHours() >= 14 && m.day === UI.day.today());
    const apres14 = isToday && new Date().getHours() >= 14;
    const pct = Math.min(100, tot / 400 * 100);
    const note = tot > 400 ? 'Au-dessus du repère de 400 mg : à surveiller, pas un avis médical.'
      : tard ? 'Un café après 14 h peut encore raccourcir la nuit.'
      : apres14 ? 'Après 14 h, un déca ménage ton sommeil.'
      : 'Repère : 400 mg par jour pour un adulte.';
    return '<div class="panel cafeine">' +
      '<div class="row-between"><b class="cafti">' + Icon('coffee', 17) + 'Caféine</b>' +
        '<span class="muted tabnum">' + UI.fmt.n(tot) + ' mg · ' + avec.length + ' boisson' + (avec.length > 1 ? 's' : '') + '</span></div>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + pct.toFixed(0) + '%"></div></div>' +
      '<p class="cafnote' + (tot > 400 || tard ? ' doux' : '') + '">' + UI.esc(note) + '</p></div>';
  }

  /* « Quoi manger ? » et « Analyser » rangés dans un repli Conseils :
     l'écran sert d'abord à noter. Le repli s'ouvre seul quand une
     réponse de l'IA est là. */
  let conseilsOuverts = false;
  function conseilsBlock(t, g, isToday) {
    const ia = iaRow(t, g, isToday), reste = resteBlock(t, g, isToday), ana = analysisBlock();
    if (!ia && !reste && !ana) return '';
    const ouvert = conseilsOuverts || !!reste || !!ana;
    return '<details class="repli conseils"' + (ouvert ? ' open' : '') + '>' +
      '<summary><span class="tx"><b>Conseils</b><small>Quoi manger ensuite, analyse du jour</small></span>' +
        '<span class="rchev" aria-hidden="true">' + Icon('next', 15) + '</span></summary>' +
      '<div class="rcorps">' + ia + reste + ana + '</div></details>';
  }

  /* ============================================================
     Ce qu'il reste à manger

     L'analyse regarde en arrière : elle juge une journée finie.
     Ce bloc-là regarde en avant, et c'est le plus utile des deux :
     à seize heures, savoir quoi mettre dans l'assiette du soir
     pour tomber juste vaut mieux que d'apprendre le lendemain
     qu'on est passé à côté.

     Il n'apparaît que sur la journée en cours, et seulement s'il
     reste de la place.
     ============================================================ */
  function resteBlock(t, g, isToday) {
    if (!isToday) return '';
    const reste = Math.round(g.kcal - t.kcal);
    if (reste < 150) return '';

    const cache = Store.get('reste.' + viewDay, null);
    const frais = cache && Math.abs(cache.reste - reste) < 120;

    if (frais && !Store.get('ferme.reste.' + viewDay, false)) {
      return '<div class="section"><div class="sechead"><h2 style="font-size:16px">Pour finir la journée</h2>' +
        '<div class="row" style="gap:6px"><button data-act="reste">Refaire</button>' +
        '<button class="fermebloc" data-act="fermerReste" aria-label="Fermer">' + Icon('close', 15) + '</button></div></div>' +
        resteHtml(cache.data) + '</div>';
    }
    /* Sans réponse en mémoire, le bouton vit dans la rangée IA. Le
       grand « 2 400 kcal restantes » répétait l'anneau juste au-dessus. */
    return '';
  }

  /* Les deux questions qu'on pose à l'IA, côte à côte, sous l'ajout.
     Un bouton n'apparaît que tant que sa réponse n'est pas là. */
  function iaRow(t, g, isToday) {
    const reste = Math.round(g.kcal - t.kcal);
    const cr = Store.get('reste.' + viewDay, null);
    const vReste = isToday && reste >= 150 && (!(cr && Math.abs(cr.reste - reste) < 120) || Store.get('ferme.reste.' + viewDay, false));
    const vAna = !Store.get('analysis.' + viewDay, null) || Store.get('ferme.analyse.' + viewDay, false);
    if (!vReste && !vAna) return '';
    return '<div class="ia-boutons"><div class="row" style="gap:8px">' +
      (vReste ? '<button class="btn primary grow" data-act="reste">' + Icon('sparkle', 16) + 'Quoi manger ?</button>' : '') +
      (vAna ? '<button class="btn grow" data-act="analyse">' + Icon('activity', 16) + 'Analyser</button>' : '') +
      '</div></div>';
  }

  const RESTE_SCHEMA = AI.T.obj({
    resume: AI.T.str('Une phrase : ce qu il faut viser pour la fin de journee'),
    repas: AI.T.arr(AI.T.obj({
      moment: AI.T.str('Diner, collation, ou autre'),
      plat: AI.T.str('Un plat precis et courant en France'),
      quantite: AI.T.str('La portion, en grammes ou en unites'),
      kcal: AI.T.int('Calories de cette portion'),
      prot: AI.T.int('Proteines en grammes'),
      pourquoi: AI.T.str('Une ligne : ce que ca comble')
    }), 'Deux a trois propositions qui, ensemble, comblent le reste'),
    total: AI.T.str('Ce que ca donnerait en tout sur la journee'),
    a_eviter: AI.T.str('Une chose a ne pas faire ce soir, en une ligne')
  }, ['resume', 'repas']);

  async function quoiManger() {
    if (!AI.available()) return needKey();
    const g = goalsDu(viewDay), t = totals(entries());
    const reste = Math.round(g.kcal - t.kcal);

    const cible = root.querySelector('[data-act="reste"]');
    if (cible) cible.outerHTML = UI.thinking('Je regarde ce qui manque…');

    const mange = entries().map((m) => m.nom).join(', ');
    try {
      const res = await AI.json(
        "Tu es nutritionniste. Il est " + new Date().getHours() + " heures. " +
        "Voici ce qui a déjà été mangé aujourd'hui : " + (mange || 'rien') + ".\n\n" +
        'RESTE À PRENDRE : ' + reste + ' kcal, ' +
        Math.max(0, Math.round(g.prot - t.prot)) + ' g de protéines, ' +
        Math.max(0, Math.round(g.fiber - t.fiber)) + ' g de fibres.\n\n' +
        'Propose deux à trois choses concrètes à manger pour finir la journée au bon compte. ' +
        'Des plats courants en France, achetables ou faisables ce soir, avec les portions en grammes. ' +
        'Pas de conseils généraux, pas de compléments alimentaires. Réponds en français simple.',
        RESTE_SCHEMA, { cache: false, temperature: 0.6 });

      Store.set('reste.' + viewDay, { reste: reste, data: res, at: Date.now() });
      Store.set('ferme.reste.' + viewDay, false);
      render();
    } catch (e) {
      UI.echecIA(e, { titre: 'Pas de suggestion pour ce soir', reessayer: () => quoiManger() });
      render();
    }
  }

  function resteHtml(r) {
    return '<div class="panel" style="background:var(--accent-soft)">' +
        '<div class="row" style="gap:10px;align-items:flex-start">' + Icon('sparkle', 18) +
        '<p style="font-size:14px;line-height:1.5">' + UI.esc(r.resume || '') + '</p></div></div>' +
      '<div class="list" style="margin-top:10px">' + (r.repas || []).map((x) =>
        '<div class="rowitem">' +

          '<span class="tx"><b>' + UI.esc(x.plat) + '</b><small>' +
            UI.esc([x.moment, x.quantite, x.pourquoi].filter(Boolean).join(' · ')) + '</small></span>' +
          '<span class="rt tabnum">' + UI.fmt.n(x.kcal) + ' kcal</span>' +
        '</div>').join('') + '</div>' +
      (r.total ? '<p class="muted" style="font-size:13px;margin-top:10px">' + UI.esc(r.total) + '</p>' : '') +
      (r.a_eviter ? '<div class="warn" style="margin-top:10px">' + UI.esc(r.a_eviter) + '</div>' : '');
  }

  function analysisBlock() {
    const cached = Store.get('analysis.' + viewDay, null);
    if (cached && !Store.get('ferme.analyse.' + viewDay, false)) {
      return '<div class="section"><div class="sechead"><h2 style="font-size:16px">Analyse du jour</h2>' +
        '<div class="row" style="gap:6px"><button data-act="analyse">Refaire</button>' +
        '<button class="fermebloc" data-act="fermerAnalyse" aria-label="Fermer">' + Icon('close', 15) + '</button></div></div>' +
        analysisHtml(cached) + '</div>';
    }
    return '';
  }

  /* Un verdict et deux remplacements : ce qu'on retient. Une
     ancienne analyse (note sur 10, listes) se lit encore, on n'en
     garde que ces deux parts. */
  function analysisHtml(a) {
    const swaps = (a.remplacements || []).slice(0, 2).map((s) =>
      '<div class="rowitem">' +
        '<span class="ic">' + Icon('refresh', 16) + '</span>' +
        '<span class="tx"><b>' + UI.esc(s.a_la_place_de) + ' → ' + UI.esc(s.mettre) + '</b><small>' + UI.esc(s.pourquoi || '') + '</small></span>' +
      '</div>').join('');
    return '<div class="ia-verdict">' + Icon('sparkle', 17) + '<p>' + UI.esc(a.verdict || '') + '</p></div>' +
      (swaps ? '<div class="list ia-actions">' + swaps + '</div>' : '') +
      '<p class="muted" style="font-size:11px;margin-top:10px;text-align:center">Analyse générée par IA. Pas un avis médical.</p>';
  }

  /* ============================================================
     Interactions
     ============================================================ */
  /* Un seul chemin pour changer de jour : la fleche, le balayage
     et le clavier passent tous par la. */
  function allerJour(n) {
    if (n > 0 && viewDay === UI.day.today()) { UI.toast("On ne consigne pas l'avenir"); return; }
    viewDay = UI.day.add(viewDay, n);
    render();
  }

  function bind() {
    root.querySelectorAll('[data-day]').forEach((b) => b.onclick = () => allerJour(+b.dataset.day));

    /* Le pouce vers la droite recule d'un jour, comme on tourne
       une page en arriere. Les fleches du clavier font pareil sur
       ordinateur. */
    if (global.Gestes) {
      if (detacheGeste) detacheGeste();
      detacheGeste = Gestes.page(root, {
        onPrecedent: () => allerJour(-1),
        onSuivant: () => allerJour(1)
      });
      detacheLignes = Gestes.activer(root, (action) => {
        const [quoi, id] = action.split(':');
        if (quoi === 'del') retirerRepas(id);
        if (quoi === 'dup') dupliquerRepas(id);
      }) || null;
    }
    root.querySelectorAll('[data-water]').forEach((b) => b.onclick = () => {
      const ajout = +b.dataset.water;
      const avant = water();
      const apres = Math.max(0, avant + ajout);
      setWater(apres); UI.haptic('light');
      if (ajout > 0 && global.Anim) {
        Anim.gouttes(b);
        /* L'objectif franchi merite son onde : c'est le seul
           moment de la journee ou l'eau devient une bonne nouvelle. */
        const but = objectifJour(viewDay).water || 2500;
        if (avant < but && apres >= but) setTimeout(() => Anim.halo(b, 'var(--info)'), 180);
      }
      render();
    });
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => actions[b.dataset.act] && actions[b.dataset.act]());
    root.querySelectorAll('[data-addslot]').forEach((b) => b.onclick = () => actions.search(b.dataset.addslot));
    root.querySelectorAll('[data-meal]').forEach((b) => b.onclick = () => openMeal(b.dataset.meal));
    root.querySelectorAll('[data-hab]').forEach((b) => b.onclick = () => ajouterHabitude(b.dataset.hab));
    const cons = root.querySelector('.conseils');
    if (cons) cons.addEventListener('toggle', () => { conseilsOuverts = cons.open; });
    const pli = root.querySelector('.macros-pli');
    if (pli) pli.addEventListener('toggle', () => { macrosOuvertes = pli.open; });
  }

  const actions = {
    scan: () => scanFlow(),
    search: (slot) => searchFlow(typeof slot === 'string' ? slot : null),
    manual: () => manualFlow(),
    barcode: (slot) => barcodeFlow(typeof slot === 'string' ? slot : null),
    fermerReste: () => { Store.set('ferme.reste.' + viewDay, true); UI.haptic('light'); render(); },
    fermerAnalyse: () => { Store.set('ferme.analyse.' + viewDay, true); UI.haptic('light'); render(); },
    fromcodex: () => codexFlow(),
    analyse: () => analyse(),
    reste: () => quoiManger(),
    bilanNutri: () => { UI.haptic('light'); detailNutri(); }
  };

  function guessSlot() {
    const h = new Date().getHours();
    return h < 11 ? 'matin' : h < 15 ? 'midi' : h < 18 ? 'collation' : 'soir';
  }

  /* ---------- Ajout ---------- */
  /* Jamais de 0 kcal silencieux : une ligne sans calories connues
     part au journal avec le badge « à estimer ». Si l'IA répond,
     l'estimation arrive en fond et le badge tombe ; sinon il reste,
     et un toucher sur la ligne permet de corriger.
     opts : { day, toast: false | 'voir' } */
  function addEntry(item, slot, opts) {
    const o = opts || {};
    const day = o.day || viewDay;
    const kc = Number(item.kcal);
    const inconnu = !(kc > 0) && !item.zeroOk;
    const m = Store.add('meals', Object.assign({
      day: day, slot: slot || item.slot || guessSlot(),
      nom: item.nom, qty: item.qty || null, unit: item.unit || 'g', brand: item.brand || '',
      kcal: inconnu ? 0 : Math.round(kc || 0),
      prot: r1(item.prot), carb: r1(item.carb), fat: r1(item.fat),
      fiber: r1(item.fiber), sugar: r1(item.sugar), sodium: Math.round(item.sodium || 0),
      src: item.src || 'manual'
    }, item.caf ? { caf: Math.round(item.caf) } : {},
       Number(item.verres) > 0 ? { verres: Math.round(Number(item.verres) * 10) / 10 } : {},
       inconnu ? { aEstimer: true } : {},
       item.estime ? { estime: true } : {},
       item.photoUrl ? { photoUrl: item.photoUrl } : {}, item.image ? { image: item.image } : {},
       item.codex ? { codex: item.codex } : {}));
    Store.log('meal', { id: m.id, nom: m.nom, kcal: m.kcal });
    if (global.Game) Game.award('repas', 10);
    Store.set('analysis.' + day, null);
    render();
    if (o.toast === 'voir') {
      UI.toast((inconnu ? 'Ajouté, calories à estimer' : 'Ajouté au journal'), 4000, { label: 'Voir', fn: () => {
        viewDay = day; if (global.App) App.go('#/forme/alimentation');
      } });
    } else if (o.toast !== false) {
      UI.toast(item.nom + (inconnu ? ' ajouté · calories à estimer' : ' ajouté'), inconnu ? 3200 : null);
    }
    if (inconnu) estimerEnFond(m.id);
    return m;
  }

  /* L'estimation d'une ligne « à estimer » : la table d'aliments
     d'abord (sans réseau), puis l'IA si elle est là. */
  function depuisTable(nom, qty, unit) {
    if (!global.ALIMENTS) return null;
    const r = ALIMENTS.chercher(nom, 1)[0];
    /* chercher() exige tous les mots du nom : « pizza » trouve la
       margherita, « gratin de chou » ne trouve rien d'approchant. */
    if (!r) return null;
    const n = Number(qty) > 0 ? Number(qty) : 1;
    const grams = /^(g|ml)$/i.test(unit || '') ? n : (r.defaultQty || 100) * n;
    const f = grams / 100;
    return { kcal: r.kcal100 * f, prot: (r.per100.prot || 0) * f, carb: (r.per100.carb || 0) * f, fat: (r.per100.fat || 0) * f,
      fiber: (r.per100.fiber || 0) * f, sugar: (r.per100.sugar || 0) * f, sodium: (r.per100.sodium || 0) * f };
  }
  async function estimer(m) {
    const t = depuisTable(m.nom, m.qty, m.unit);
    if (t && t.kcal > 0) return t;
    if (!AI.available()) return null;
    const est = await AI.json(
      'Valeurs nutritionnelles réalistes pour : ' + m.nom + ', quantité ' + (m.qty || 1) + ' ' + (m.unit || 'portion') + '. Base de données française.',
      AI.T.obj({ kcal: AI.T.num(''), proteines: AI.T.num(''), glucides: AI.T.num(''), lipides: AI.T.num(''), fibres: AI.T.num(''), sucres: AI.T.num(''), sodium: AI.T.num('') }),
      { ttl: 30 * 86400e3 });
    return est && est.kcal > 0 ? { kcal: est.kcal, prot: est.proteines, carb: est.glucides, fat: est.lipides, fiber: est.fibres, sugar: est.sucres, sodium: est.sodium } : null;
  }
  async function estimerEnFond(id, bruyant) {
    const m = Store.find('meals', id);
    if (!m) return false;
    let e = null;
    try { e = await estimer(m); } catch (err) { e = null; }
    if (!e) { if (bruyant) UI.toast('Pas d\'estimation possible : corrige à la main'); return false; }
    const patch = { kcal: Math.round(e.kcal), prot: r1(e.prot), carb: r1(e.carb), fat: r1(e.fat), fiber: r1(e.fiber),
      sugar: r1(e.sugar), sodium: Math.round(e.sodium || 0), aEstimer: false, estime: true };
    Store.put('meals', id, patch);
    Store.set('analysis.' + m.day, null);
    render();
    if (bruyant) UI.toast('Estimé : ' + UI.fmt.n(patch.kcal) + ' kcal');
    return true;
  }
  const r1 = (v) => v == null ? 0 : Math.round(Number(v) * 10) / 10;

  /* ============================================================
     La fiche d'un aliment, entierement modifiable

     Deux facons de corriger, et elles ne se melangent pas :

       la QUANTITE tire tout le reste. Passer de 100 a 150 grammes
       multiplie par 1,5 les calories, les proteines, les glucides,
       les lipides, les fibres, les sucres et le sodium. C'est le
       comportement attendu neuf fois sur dix.

       un MACRO se corrige seul. Un produit plus riche en proteines
       que la moyenne de la table, ca arrive : on entre la vraie
       valeur et rien d'autre ne bouge.

     Avant, cette fiche etait en lecture seule et ne montrait meme
     pas la photo de l'aliment.
     ============================================================ */
  const CHAMPS = [
    ['kcal',   'Calories',  'kcal', 0],
    ['prot',   'Protéines', 'g',    1],
    ['carb',   'Glucides',  'g',    1],
    ['fat',    'Lipides',   'g',    1],
    ['fiber',  'Fibres',    'g',    1],
    ['sugar',  'Sucres',    'g',    1],
    ['sodium', 'Sodium',    'mg',   0]
  ];

  function openMeal(id) {
    const m = Store.find('meals', id);
    if (!m) return;

    const cur = { qty: Number(m.qty) || 100, unit: m.unit || 'g' };
    CHAMPS.forEach(([k]) => { cur[k] = Number(m[k]) || 0; });

    /* Pas d'image inventée pour un aliment : sa photo s'il en a
       une, sinon un en-tête coloré avec son nom. */
    const tete = m.photoUrl || m.image
      ? '<div class="mimg cover"><img src="' + UI.attr(m.photoUrl || m.image) + '" alt=""></div>'
      : '<div class="mtete" style="--t1:#2F6B5A;--t2:#58A68C"><h2>' + UI.esc(m.nom) + '</h2>' +
          '<p>' + UI.esc([m.qty ? UI.fmt.n(m.qty) + ' ' + (m.unit || 'g') : '', m.brand || ''].filter(Boolean).join(' · ')) + '</p></div>';

    const ligne = ([k, nom, unite, dec]) =>
      '<div class="macroligne">' +
        '<span class="lb">' + UI.esc(nom) + '</span>' +
        '<span class="ch"><input type="number" inputmode="decimal" step="' + (dec ? '0.1' : '1') +
          '" data-m="' + k + '" value="' + (dec ? Math.round(cur[k] * 10) / 10 : Math.round(cur[k])) + '">' +
          '<i>' + UI.esc(unite) + '</i></span>' +
      '</div>';

    UI.openSheet(
      tete +
      '<div class="mbody">' +
        ((m.photoUrl || m.image) ? '<h2 class="ftitre-gros">' + UI.esc(m.nom) + '</h2>' : '') +
        (m.brand ? '<p class="mdesc">' + UI.esc(m.brand) + '</p>' : '') +

        '<h4 class="ftitre">Quantité</h4>' +
        '<div class="compteur">' +
          '<button type="button" data-q="-1" aria-label="Moins">' + Icon('minus', 20) + '</button>' +
          '<input type="number" inputmode="decimal" data-qty value="' + Math.round(cur.qty) + '">' +
          '<button type="button" data-q="1" aria-label="Plus">' + Icon('plus', 20) + '</button>' +
        '</div>' +
        '<p class="aide">En ' + UI.esc(cur.unit) + '. Tout le reste suit automatiquement.</p>' +

        (m.aEstimer ? '<div class="warn estimer"><b>Calories à estimer.</b> Entre-les, ou laisse EVER les estimer.' +
          '<button class="btn sm" data-estimer>' + Icon('sparkle', 15) + 'Estimer</button></div>' : '') +
        '<h4 class="ftitre">Valeurs</h4>' +
        '<div class="macros">' + CHAMPS.map(ligne).join('') + '</div>' +
        '<p class="aide">Corrige une valeur seule si le produit sort de l\'ordinaire : elle ne bouge plus toute seule.</p>' +

        '<button class="btn primary block lg" style="margin-top:18px" data-ok>' + Icon('check', 18) + 'Enregistrer</button>' +
        '<div class="btnrow" style="margin-top:8px">' +
          '<button class="btn grow" data-dup>' + Icon('copy', 16) + 'Dupliquer</button>' +
          '<button class="btn danger" data-del>' + Icon('trash', 16) + 'Supprimer</button>' +
        '</div>' +
      '</div>',
      { onMount: (sh) => {
        Imagerie.peupler(sh, { generer: true, max: 1 });
        const qEl = sh.querySelector('[data-qty]');

        /* La quantite tire tout le reste, proportionnellement. */
        const majQuantite = (nouvelle) => {
          const avant = cur.qty || 1;
          const apres = Math.max(1, Number(nouvelle) || 1);
          if (apres === avant) return;
          const k = apres / avant;
          CHAMPS.forEach(([c, , , dec]) => {
            cur[c] = cur[c] * k;
            const el = sh.querySelector('[data-m="' + c + '"]');
            if (el) el.value = dec ? Math.round(cur[c] * 10) / 10 : Math.round(cur[c]);
          });
          cur.qty = apres;
          qEl.value = Math.round(apres);
          UI.haptic('tick');
        };

        qEl.onchange = () => majQuantite(qEl.value);
        sh.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => {
          const pas = cur.qty >= 200 ? 25 : (cur.qty >= 50 ? 10 : 5);
          majQuantite(cur.qty + Number(b.dataset.q) * pas);
        });

        /* Un macro corrige a la main ne touche a rien d'autre. */
        sh.querySelectorAll('[data-m]').forEach((el) => el.oninput = () => {
          cur[el.dataset.m] = Number(el.value) || 0;
        });

        sh.querySelector('[data-ok]').onclick = () => {
          const patch = { qty: cur.qty, unit: cur.unit };
          CHAMPS.forEach(([k]) => { patch[k] = Math.round(cur[k] * 10) / 10; });
          /* Des calories entrées à la main font tomber le badge. */
          if (patch.kcal > 0) patch.aEstimer = false;
          Store.put('meals', id, patch);
          Store.set('analysis.' + viewDay, null);
          UI.closeSheet(); UI.haptic('success'); UI.toast('Modifié'); render();
        };
        sh.querySelector('[data-del]').onclick = () => { UI.closeSheet(); retirerRepas(id); };
        sh.querySelector('[data-dup]').onclick = () => { UI.closeSheet(); addEntry(m, m.slot); };
        const est = sh.querySelector('[data-estimer]');
        if (est) est.onclick = async () => {
          est.classList.add('is-loading');
          const ok = await estimerEnFond(id, true);
          est.classList.remove('is-loading');
          if (ok) UI.closeSheet();
        };
      } }
    );
  }

  /* ============================================================
     Le schema de la photo d'assiette

     Il MANQUAIT. `scanFlow` le passait a `AI.vision` sans qu'il
     soit defini nulle part : le scan levait une ReferenceError
     avant meme le premier appel reseau. Vu de l'exterieur, l'IA
     avait l'air en panne alors qu'elle n'etait jamais appelee.

     Les champs collent exactement a ce que `showScanResult` lit
     ensuite, et les valeurs nutritionnelles sont demandees POUR LA
     PORTION VISIBLE, jamais pour 100 g : c'est l'erreur classique
     qui triple les calories d'une assiette.
     ============================================================ */
  const SCAN_SCHEMA = AI.T.obj({
    aliments: AI.T.arr(AI.T.obj({
      nom:        AI.T.str("Le nom de l'aliment en francais, court et concret"),
      quantite:   AI.T.num('La quantite estimee de la portion visible'),
      unite:      AI.T.enu(['g', 'ml', 'piece', 'tranche', 'cuillere', 'portion'], "L'unite de la quantite"),
      kcal:       AI.T.num('Calories de la portion visible, pas pour 100 g'),
      proteines:  AI.T.num('Proteines en grammes, pour la portion visible'),
      glucides:   AI.T.num('Glucides en grammes, pour la portion visible'),
      lipides:    AI.T.num('Lipides en grammes, pour la portion visible'),
      fibres:     AI.T.num('Fibres en grammes, pour la portion visible'),
      sucres:     AI.T.num('Sucres en grammes, pour la portion visible'),
      sodium:     AI.T.num('Sodium en milligrammes, pour la portion visible'),
      confiance:  AI.T.enu(['haute', 'moyenne', 'basse'], "La confiance dans l'identification et la portion")
    }, ['nom', 'quantite', 'unite', 'kcal']), 'Un element par aliment identifie sur la photo'),
    commentaire: AI.T.str("Une phrase sur ce que montre l'assiette, en francais")
  }, ['aliments']);

  function scanFlow() {
    if (!AI.available()) return needKey();
    /* On demande la source : une assiette se photographie sur le
       moment, mais on veut aussi pouvoir reprendre une photo déjà
       faite au restaurant hier soir. */
    Photos.choisir(async (f) => {
      if (!f) return;
      UI.openSheet('<div class="mbody">' + UI.thinking('Analyse de la photo…') + '</div>');
      try {
        const img = await AI.shrink(f, 1280, 0.82);
        const res = await AI.vision([img],
          "Analyse cette photo de repas. Identifie chaque aliment visible et estime la portion reelle à partir des repères de l'image (assiette, couverts, verre). " +
          "Donne les valeurs nutritionnelles POUR LA PORTION VISIBLE, pas pour 100 g. Reste realiste : une estimation honnete vaut mieux qu'un chiffre précis invente. " +
          "Si un aliment est incertain, mets confiance basse. Réponds en francais.",
          SCAN_SCHEMA, { cache: false });
        showScanResult(res, img);
      } catch (e) {
        UI.closeSheet();
        UI.echecIA(e, {
          titre: "La photo n'a pas pu être analysée",
          reessayer: () => scanFlow(),
          repli: { nom: 'Saisir le repas à la main', faire: () => manualFlow('', guessSlot()) }
        });
      }
    }, { capture: 'environment' });
  }

  function showScanResult(res, img) {
    const list = (res.aliments || []).map((a, i) =>
      '<label class="rowitem" style="cursor:pointer">' +
        '<input type="checkbox" data-i="' + i + '" checked style="width:20px;height:20px;accent-color:var(--accent)">' +
        '<span class="tx"><b>' + UI.esc(a.nom) + '</b><small>' + UI.fmt.n(a.quantite) + ' ' + UI.esc(a.unite) +
        (a.confiance === 'basse' ? ' · estimation incertaine' : '') + '</small></span>' +
        '<span class="rt tabnum">' + UI.fmt.n(a.kcal) + ' kcal</span></label>').join('');

    UI.openSheet(
      '<div class="mimg"><img class="bg" src="' + img + '" alt=""><img src="' + img + '" alt=""></div>' +
      '<div class="mbody">' +
        '<h2 style="font-size:22px">Ce que je vois</h2>' +
        (res.commentaire ? '<p class="mdesc">' + UI.esc(res.commentaire) + '</p>' : '') +
        '<label class="field" style="margin-top:14px"><span>Moment</span><select data-slot>' +
          SLOTS.map((s) => '<option value="' + s.id + '"' + (s.id === guessSlot() ? ' selected' : '') + '>' + s.nom + '</option>').join('') +
        '</select></label>' +
        '<div class="list">' + (list || '<div class="rowitem"><span class="tx"><b>Rien d\'identifiable</b></span></div>') + '</div>' +
        '<button class="btn primary block lg" style="margin-top:16px" data-confirm>Ajouter au journal</button>' +
        '<p class="muted" style="font-size:11px;margin-top:10px;text-align:center">Estimations IA. Corrige une ligne en la rouvrant après ajout.</p>' +
      '</div>',
      { onMount: (s) => {
        s.querySelector('[data-confirm]').onclick = () => {
          const slot = s.querySelector('[data-slot]').value;
          const checks = Array.from(s.querySelectorAll('[data-i]'));
          let n = 0;
          checks.forEach((c) => {
            if (!c.checked) return;
            const a = res.aliments[+c.dataset.i];
            addEntry({ nom: a.nom, qty: a.quantite, unit: a.unite, kcal: a.kcal,
              prot: a.proteines, carb: a.glucides, fat: a.lipides,
              fiber: a.fibres, sugar: a.sucres, sodium: a.sodium, src: 'ai' }, slot);
            n++;
          });
          UI.closeSheet();
          if (n && global.Game) Game.award('scan', 20);
        };
      } }
    );
  }

  /* ---------- Recherche Open Food Facts ---------- */
  /* ============================================================
     Recherche d'aliments

     Deux sources, dans cet ordre :
       1. la table interne (js/data/aliments.js) : les plats, la
          street food, les fruits, tout ce qui n'a pas de
          code-barres. C'est elle qui permet enfin de consigner un
          kebab ;
       2. Open Food Facts pour les produits emballes.

     La table repond instantanement, sans reseau. Open Food Facts
     arrive ensuite et vient completer la liste.
     ============================================================ */
  function searchFlow(slot) {
    slot = slot || guessSlot();
    UI.openSheet(
      '<div class="mbody" style="padding-top:6px">' +
        '<h2 style="font-size:22px;margin-bottom:12px">Ajouter un aliment</h2>' +
        '<label class="search" style="box-shadow:var(--sh-inset)">' + Icon('search', 17) +
        '<input type="search" data-q placeholder="Kebab, pates, yaourt, code-barres…" autocomplete="off"></label>' +
        '<div class="btnrow" style="margin-top:10px">' +
          '<button class="btn soft sm" data-bar>' + Icon('scan', 16) + 'Scanner un code-barres</button>' +
          '<button class="btn soft sm" data-manual>' + Icon('plus', 16) + 'Saisir à la main</button>' +
        '</div>' +
        '<div data-res style="margin-top:14px"></div>' +
      '</div>',
      { onMount: (s) => {
        const q = s.querySelector('[data-q]'), out = s.querySelector('[data-res]');
        setTimeout(() => q.focus(), 260);

        s.querySelector('[data-bar]').onclick = () => { UI.closeSheet(); barcodeFlow(slot); };
        s.querySelector('[data-manual]').onclick = () => { UI.closeSheet(); manualFlow(q.value.trim(), slot); };

        const run = UI.debounce(async () => {
          const v = q.value.trim();
          if (v.length < 2) { out.innerHTML = startBlock(slot); bindPick(out, slot); return; }

          /* La table repond tout de suite. */
          const locaux = global.ALIMENTS ? ALIMENTS.chercher(v, 10) : [];
          out.innerHTML = resultList(locaux) + UI.thinking('On regarde aussi les produits emballés…');
          bindPick(out, slot);

          const rows = await offSearch(v);
          const vus = new Set(locaux.map((x) => ALIMENTS.norm(x.nom)));
          const nets = rows.filter((r) => !vus.has(ALIMENTS.norm(r.nom)));
          const tout = locaux.concat(nets);

          if (!tout.length) {
            out.innerHTML = UI.empty('search', 'Rien sous ce nom', "Ajoute-le à la main : l'IA remplira les calories toute seule.") +
              '<button class="btn primary block" data-man2>' + Icon('plus', 16) + 'Ajouter « ' + UI.esc(v) + ' »</button>';
            out.querySelector('[data-man2]').onclick = () => { UI.closeSheet(); manualFlow(v, slot); };
            return;
          }
          out.innerHTML = resultList(tout) +
            '<button class="btn ghost block" style="margin-top:10px" data-man2>' + Icon('plus', 16) + 'Aucun ne correspond, saisir à la main</button>';
          bindPick(out, slot);
          out.querySelector('[data-man2]').onclick = () => { UI.closeSheet(); manualFlow(v, slot); };
        }, 320);

        q.oninput = run;
        out.innerHTML = startBlock(slot);
        bindPick(out, slot);
      } }
    );
  }

  /* Une vignette pour chaque aliment : photo du produit quand Open
     Food Facts en fournit une, sinon une pastille de couleur par
     famille. Une liste d'aliments doit se lire d'un coup d'oeil. */
  const CATICON = {
    plat: 'pot', sandwich: 'fork', viande: 'fork', poisson: 'fork',
    feculent: 'fork', legume: 'apple', fruit: 'apple', laitier: 'apple',
    petitdej: 'coffee', entree: 'fork', dessert: 'apple', snack: 'apple',
    boisson: 'glass', sauce: 'fork'
  };
  /* L'image propre d'un aliment de la table interne, quand elle
     existe (img/v/al-<nom>.webp). Jamais d'image approchante. */
  function imageAliment(nom) {
    const slug = 'al-' + String(nom || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return Vis.src(slug);
  }
  function vignette(r) {
    const img = r.image || imageAliment(r.nom);
    if (img) return '<span class="thumb' + (r.image ? '' : ' vis') + '"><img loading="lazy" src="' + UI.attr(img) + '" alt=""></span>';
    /* Pas d'image fiable : une simple icône, lisible, sans carré. */
    return '<span class="thumb nu">' + Icon(CATICON[r.cat] || 'fork', 20) + '</span>';
  }

  function resultList(rows) {
    if (!rows.length) return '';
    return '<div class="list">' + rows.map((r) =>
      '<button class="rowitem" data-pick=\'' + UI.attr(JSON.stringify(r)) + '\'>' +
        vignette(r) +
        '<span class="tx"><b>' + UI.esc(r.nom) + '</b><small>' +
          (r.brand ? UI.esc(r.brand) + ' · ' : (r.catNom ? UI.esc(r.catNom) + ' · ' : '')) +
          UI.fmt.n(r.kcal100) + (r.parUnite ? ' kcal / ' + UI.esc(r.base) : ' kcal / 100 ' + r.base) + '</small></span>' +
        '<span class="rt">' + Icon('next', 15) + '</span></button>').join('') + '</div>';
  }

  /* Avant la premiere lettre : ce qu'il a mange recemment, puis les
     aliments les plus courants. Rien de vide, jamais. */
  function startBlock(slot) {
    const seen = new Map();
    Store.all('meals').slice().reverse().forEach((m) => { if (!seen.has(m.nom)) seen.set(m.nom, m); });
    const recents = Array.from(seen.values()).slice(0, 6).map(mealToPick);

    const courants = global.ALIMENTS
      ? ['Kebab', 'Pizza margherita', 'Pâtes cuites', 'Riz blanc cuit', 'Escalope de poulet', 'Salade composée',
         'Œuf', 'Yaourt nature', 'Banane', 'Pomme', 'Baguette', 'Frites']
          /* Comparaison sans accents ni ligatures : « Oeuf » trouve « Œuf ». */
          .map((n) => ALIMENTS.TABLE.find((a) => ALIMENTS.norm(a.nom) === ALIMENTS.norm(n))).filter(Boolean)
      : [];

    const titre = (t) => '<h4 style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin:14px 0 8px">' + t + '</h4>';
    return (recents.length ? titre('Récemment') + resultList(recents) : '') +
           (courants.length ? titre('Les plus courants') + resultList(courants) : '');
  }

  /* Un repas noté en portions (ou pièces, tasses...) ne se ramène
     pas à 100 g : 250 kcal pour 1 portion devenaient 25 000 kcal
     pour 100 g, puis « 1 g » une fois rajouté. On garde alors son
     unité, et les valeurs sont données pour une unité. */
  function mealToPick(m) {
    const u = String(m.unit || '').trim();
    if (!/^(g|ml)$/i.test(u)) {
      const q = Number(m.qty) > 0 ? Number(m.qty) : 1;
      const parU = (v) => (Number(v) || 0) / q;
      return {
        nom: m.nom, brand: m.brand || '', base: u || 'portion', parUnite: true,
        kcal100: Math.round(parU(m.kcal)),
        per100: { prot: parU(m.prot), carb: parU(m.carb), fat: parU(m.fat),
                  fiber: parU(m.fiber), sugar: parU(m.sugar), sodium: parU(m.sodium) },
        defaultQty: Number(m.qty) > 0 ? Number(m.qty) : 1, src: m.src, cat: 'plat'
      };
    }
    return {
      nom: m.nom, brand: m.brand || '', base: m.unit === 'ml' ? 'ml' : 'g',
      kcal100: Math.round(m.qty ? (m.kcal / m.qty) * 100 : m.kcal),
      per100: { prot: safe100(m.prot, m.qty), carb: safe100(m.carb, m.qty), fat: safe100(m.fat, m.qty),
                fiber: safe100(m.fiber, m.qty), sugar: safe100(m.sugar, m.qty), sodium: safe100(m.sodium, m.qty) },
      defaultQty: m.qty || 100, src: m.src, cat: 'plat'
    };
  }

  function bindPick(out, slot) {
    out.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => {
      let r; try { r = JSON.parse(b.dataset.pick); } catch (e) { return; }
      askQuantity(r, slot);
    });
  }

  const safe100 = (v, q) => (q ? (Number(v) || 0) / q * 100 : (Number(v) || 0));

  async function offSearch(q) {
    const isBarcode = /^\d{8,14}$/.test(q);
    const base = (global.EVER_CONFIG && EVER_CONFIG.foodApi) || 'https://world.openfoodfacts.org/api/v2';
    const url = isBarcode
      ? base + '/product/' + encodeURIComponent(q) + '?fields=product_name,product_name_fr,brands,nutriments,quantity,serving_quantity,image_front_small_url,image_small_url'
      : base + '/search?search_terms=' + encodeURIComponent(q) + '&page_size=24&fields=product_name,product_name_fr,brands,nutriments,quantity,serving_quantity,image_front_small_url,image_small_url';
    try {
      const r = await fetch(url, { headers: { 'Accept': 'application/json' } });
      if (!r.ok) return [];
      const j = await r.json();
      const raw = isBarcode ? (j.product ? [j.product] : []) : (j.products || []);
      return raw.map(offMap).filter((x) => x && x.nom && x.kcal100 != null);
    } catch (e) { return []; }
  }

  function offMap(p) {
    const n = p.nutriments || {};
    const kcal = n['energy-kcal_100g'] != null ? n['energy-kcal_100g'] : (n.energy_100g ? n.energy_100g / 4.184 : null);
    if (kcal == null) return null;
    return {
      nom: p.product_name_fr || p.product_name || '',
      brand: (p.brands || '').split(',')[0].trim(),
      base: 'g',
      kcal100: Math.round(kcal),
      per100: {
        prot: n.proteins_100g || 0, carb: n.carbohydrates_100g || 0, fat: n.fat_100g || 0,
        fiber: n.fiber_100g || 0, sugar: n.sugars_100g || 0, sodium: (n.sodium_100g || 0) * 1000
      },
      defaultQty: Number(p.serving_quantity) || 100,
      image: p.image_front_small_url || p.image_small_url || '',
      src: 'off'
    };
  }

  async function askQuantity(r, slot) {
    const res = await UI.promptSheet(r.nom, [
      { name: 'qty', label: 'Quantité', type: 'number', inputmode: 'decimal', value: r.defaultQty || (r.parUnite ? 1 : 100),
        hint: r.parUnite ? 'en ' + (r.base === 'portion' ? 'portions' : r.base) : (r.base === 'ml' ? 'en millilitres' : 'en grammes') },
      { name: 'slot', label: 'Moment', type: 'select', value: slot, options: SLOTS.map((s) => ({ v: s.id, n: s.nom })) }
    ], 'Ajouter');
    if (!res) return;
    const q = Number(res.qty) || (r.parUnite ? 1 : 100), f = r.parUnite ? q : q / 100;
    addEntry({
      nom: r.nom, brand: r.brand, qty: q, unit: r.base,
      kcal: r.kcal100 * f,
      prot: (r.per100.prot || 0) * f, carb: (r.per100.carb || 0) * f, fat: (r.per100.fat || 0) * f,
      fiber: (r.per100.fiber || 0) * f, sugar: (r.per100.sugar || 0) * f, sodium: (r.per100.sodium || 0) * f,
      src: r.src || 'off'
    }, res.slot);
  }

  /* ---------- Saisie manuelle ---------- */
  async function manualFlow(prefill, slot) {
    const res = await UI.promptSheet('Ajouter un aliment', [
      { name: 'nom', label: 'Nom', value: prefill || '', placeholder: 'Poulet rôti' },
      { name: 'qty', label: 'Quantité (g ou ml)', type: 'number', inputmode: 'decimal', value: 100 },
      { name: 'kcal', label: 'Calories', type: 'number', inputmode: 'numeric', value: '' },
      { name: 'prot', label: 'Protéines (g)', type: 'number', inputmode: 'decimal', value: '' },
      { name: 'carb', label: 'Glucides (g)', type: 'number', inputmode: 'decimal', value: '' },
      { name: 'fat', label: 'Lipides (g)', type: 'number', inputmode: 'decimal', value: '' },
      { name: 'slot', label: 'Moment', type: 'select', value: slot || guessSlot(), options: SLOTS.map((s) => ({ v: s.id, n: s.nom })) }
    ], 'Ajouter');
    if (!res || !res.nom) return;

    /* Si l'utilisateur ne remplit que le nom, on demande a Gemini
       une estimation plutôt que d'enregistrer des zeros. */
    if (!res.kcal && AI.available()) {
      try {
        UI.toast('Estimation en cours…');
        const est = await AI.json(
          'Valeurs nutritionnelles de : ' + res.nom + ', pour ' + (res.qty || 100) + ' g. Chiffres réalistes, base de données francaise.',
          AI.T.obj({ kcal: AI.T.num(''), proteines: AI.T.num(''), glucides: AI.T.num(''), lipides: AI.T.num(''), fibres: AI.T.num(''), sucres: AI.T.num(''), sodium: AI.T.num('') }),
          { ttl: 30 * 86400e3 });
        res.kcal = est.kcal; res.prot = est.proteines; res.carb = est.glucides; res.fat = est.lipides;
        res.fiber = est.fibres; res.sugar = est.sucres; res.sodium = est.sodium;
      } catch (e) {}
    }
    addEntry({
      nom: res.nom, qty: Number(res.qty) || null, unit: 'g',
      kcal: Number(res.kcal) || 0, prot: Number(res.prot) || 0, carb: Number(res.carb) || 0, fat: Number(res.fat) || 0,
      fiber: Number(res.fiber) || 0, sugar: Number(res.sugar) || 0, sodium: Number(res.sodium) || 0,
      src: 'manual'
    }, res.slot);
  }

  /* ============================================================
     Code-barres

     Deux chemins, parce qu'aucun ne marche partout :
       - BarcodeDetector, natif, quand le navigateur le propose
         (Chrome, Android). Lecture en direct, instantanee.
       - sinon une photo du code-barres, lue par Gemini. C'est le
         cas d'iOS, ou l'API native n'existe pas dans Safari.
     Dans les deux cas on finit par un chiffre, qu'on envoie a Open
     Food Facts.
     ============================================================ */
  /* ============================================================
     Lire un code-barres

     BarcodeDetector n'existe que sur Android et ChromeOS. Sur un
     Mac, sur un iPhone, sur Firefox : rien. Le bouton retombait
     alors sur la lecture par photo, qui exige une cle IA et une
     photo nette du code. Autant dire que ca ne marchait jamais.

     Trois chemins, dans cet ordre, et le premier qui repond gagne :
       1. BarcodeDetector du navigateur, quand il existe ;
       2. ZXing, une bibliotheque de decodage chargee a la volee,
          qui marche partout ou il y a une camera ;
       3. la photo lue par l'IA, en dernier recours.
     ============================================================ */
  /* La bibliothèque est livrée avec l'application : pas de CDN qui
     tombe, pas de réseau nécessaire pour lire un code. */
  const ZXING = 'js/vendor/zxing.min.js';
  let zxing = null;

  function chargerZxing() {
    if (global.ZXing) return Promise.resolve(global.ZXing);
    if (zxing) return zxing;
    zxing = new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = ZXING; sc.async = true;
      sc.onload = () => global.ZXing ? res(global.ZXing) : rej(new Error('lecteur indisponible'));
      sc.onerror = () => rej(new Error('lecteur injoignable'));
      document.head.appendChild(sc);
    });
    return zxing;
  }

  function barcodeFlow(slot) {
    return barcodeLive(slot);
  }

  async function barcodeLive(slot) {
    let flux = null, arret = false, lecteur = null;

    UI.openSheet(
      '<div class="mtete" style="--t1:#1F5E93;--t2:#4E93CE">' +
        (global.Anime ? '<span class="ill">' + Anime.art('codebarre', 46) + '</span>' : '') +
        '<h2>Vise le code-barres</h2>' +
        '<p>Approche jusqu\'à ce que les barres remplissent le cadre.</p></div>' +
      '<div class="mbody">' +
        '<div class="scanbox"><video data-v playsinline muted autoplay></video><div class="scanline"></div></div>' +
        '<p class="aide" data-etat>Ouverture de la caméra…</p>' +
        '<button class="btn block" style="margin-top:12px" data-scanphoto>' + Icon('camera', 16) + 'Plutôt une photo</button>' +
        '<button class="btn ghost block" style="margin-top:8px" data-saisie>Saisir le code à la main</button>' +
      '</div>',
      { onMount: async (sh) => {
          const v = sh.querySelector('[data-v]');
          const etat = sh.querySelector('[data-etat]');
          const dire = (t) => { if (etat) etat.textContent = t; };
          /* Déclaré avant les boutons : « Saisir le code » touché
             pendant l'ouverture de la caméra appelait fin(), qui
             lisait natif avant sa déclaration et plantait. */
          let natif = null;

          sh.querySelector('[data-scanphoto]').onclick = () => { fin(); UI.closeSheet(); barcodePhoto(slot); };
          sh.querySelector('[data-saisie]').onclick = () => { fin(); UI.closeSheet(); saisirCode(slot); };

          try {
            flux = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }
            });
            v.srcObject = flux;
            await v.play().catch(() => {});
          } catch (e) {
            dire("Pas d'accès à la caméra sur cet appareil.");
            UI.closeSheet(); barcodePhoto(slot); return;
          }

          const trouve = (code) => {
            const c = String(code || '').replace(/\D/g, '');
            if (c.length < 8) return false;
            fin(); UI.closeSheet();
            UI.haptic('success');
            lookupBarcode(c, slot);
            return true;
          };

          /* Deux lecteurs en même temps, le premier qui lit gagne :
             - celui du navigateur, s'il existe VRAIMENT (sur iPhone il
               peut être déclaré mais incapable de lire un EAN, et il
               échouait alors en silence, à l'infini) ;
             - ZXing, sur une image recadrée au centre, cinq fois par
               seconde. C'est lui qui fait le travail sur iPhone. */
          if ('BarcodeDetector' in global) {
            try {
              const f = global.BarcodeDetector.getSupportedFormats ? await global.BarcodeDetector.getSupportedFormats() : [];
              if (f.indexOf('ean_13') >= 0) {
                natif = new global.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'].filter((x) => f.indexOf(x) >= 0) });
              }
            } catch (e) { natif = null; }
          }
          if (natif) {
            let echecs = 0;
            const boucle = async () => {
              if (arret || !natif) return;
              if (v.readyState >= 2) {
                try {
                  const codes = await natif.detect(v);
                  if (codes && codes.length && trouve(codes[0].rawValue)) return;
                } catch (e) { if (++echecs > 20) { natif = null; return; } }
              }
              setTimeout(boucle, 120);
            };
            boucle();
          }

          try {
            dire('Préparation du lecteur…');
            const Z = await chargerZxing();
            const indices = new Map();
            indices.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8,
              Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.CODE_128]);
            indices.set(Z.DecodeHintType.TRY_HARDER, true);
            lecteur = new Z.MultiFormatReader();
            lecteur.setHints(indices);
            const toile = document.createElement('canvas');
            const cx = toile.getContext('2d', { willReadFrequently: true });
            dire('Lecture en cours : vise les barres, bien à plat.');
            let tour = 0;
            const lire = () => {
              if (arret) return;
              const w = v.videoWidth, h = v.videoHeight;
              if (w && h) {
                /* On alterne deux cadrages : une bande centrale large,
                   puis toute l'image. Un code tenu un peu de travers
                   ou un peu loin finit toujours par passer. */
                const bande = (tour++ % 3) !== 2;
                const sx = bande ? Math.round(w * 0.06) : 0, sw = bande ? Math.round(w * 0.88) : w;
                const sy = bande ? Math.round(h * 0.28) : 0, sh2 = bande ? Math.round(h * 0.44) : h;
                const echelle = Math.min(1, 1100 / sw);
                toile.width = Math.round(sw * echelle); toile.height = Math.round(sh2 * echelle);
                cx.drawImage(v, sx, sy, sw, sh2, 0, 0, toile.width, toile.height);
                try {
                  const lum = new Z.HTMLCanvasElementLuminanceSource(toile);
                  const res = lecteur.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(lum)), indices);
                  if (res && trouve(res.getText())) return;
                } catch (e) { /* rien sur cette image, on continue */ }
              }
              setTimeout(lire, 180);
            };
            lire();
          } catch (e) {
            if (!natif) dire("Le lecteur n'a pas pu se charger. Essaie la photo.");
          }

          function fin() {
            arret = true;
            try { if (lecteur && lecteur.reset) lecteur.reset(); } catch (e2) {}
            natif = null;
            if (flux) { flux.getTracks().forEach((t) => t.stop()); flux = null; }
          }
          sh._fin = fin;
        },
        onClose: () => {
          arret = true;
          try { if (lecteur && lecteur.reset) lecteur.reset(); } catch (e) {}
          if (flux) { flux.getTracks().forEach((t) => t.stop()); flux = null; }
        } }
    );
  }

  /* Les chiffres sous les barres, tapés à la main : marche sans
     caméra et sans IA. */
  async function saisirCode(slot) {
    const r = await UI.promptSheet('Le code du produit',
      [{ name: 'code', label: 'Les chiffres sous les barres', type: 'text', inputmode: 'numeric', placeholder: '3017620422003' }],
      { submit: 'Chercher', art: 'codebarre', teinte: ['#1F5E93', '#4E93CE'] });
    const c = r && String(r.code || '').replace(/\D/g, '');
    if (c && c.length >= 8) lookupBarcode(c, slot);
    else if (r) UI.toast('Il faut au moins 8 chiffres');
  }

  function barcodePhoto(slot) {
    if (!AI.available()) return UI.echecIA('NO_KEY', {
      titre: 'Pas de caméra pour lire le code',
      repli: { nom: 'Taper les chiffres du code', faire: () => saisirCode(slot) }
    });
    Photos.pick(async (f) => {
      if (!f) return;
      UI.toast('Lecture du code…');
      try {
        const petite = await AI.shrink(f, 1100, 0.85);
        const lu = await AI.vision([petite],
          "Cette photo contient un code-barres de produit alimentaire. Renvoie uniquement la suite de chiffres imprimee sous les barres, sans espace ni tiret. Si aucun code n'est lisible, renvoie une chaine vide.",
          AI.T.obj({ code: AI.T.str('Les chiffres du code-barres, ou une chaine vide') }, ['code']),
          { cache: false });
        const code = String((lu && lu.code) || '').replace(/\D/g, '');
        if (code.length < 8) { UI.toast('Code illisible, réessaie de plus près'); return; }
        lookupBarcode(code, slot);
      } catch (e) {
        UI.echecIA(e, {
          titre: "Le code-barres n'a pas pu être lu",
          reessayer: () => barcodePhoto(slot),
          repli: { nom: 'Saisir le produit à la main', faire: () => manualFlow('', slot) }
        });
      }
    }, { capture: 'environment' });
  }

  /* ============================================================
     Code-barres inconnu

     Un produit absent d'Open Food Facts (ou sans calories) n'est
     plus un cul-de-sac. On propose de photographier l'étiquette
     nutritionnelle (lue par l'IA quand elle est là), ou de remplir
     les valeurs pour 100 g. Dans les deux cas le produit est retenu
     sous son code (produitsPerso) : au prochain scan, il est connu.
     ============================================================ */
  const persos = () => Store.get('produitsPerso', {}) || {};
  function retenirProduit(code, r) {
    const p = persos(); p[code] = Object.assign({}, r, { src: 'perso', code: code }); Store.set('produitsPerso', p);
  }

  async function lookupBarcode(code, slot) {
    slot = slot || guessSlot();
    const perso = persos()[code];
    if (perso) return askQuantity(perso, slot);
    UI.toast('Produit ' + code + '…');
    const rows = await offSearch(code);
    if (rows.length) return askQuantity(rows[0], slot);
    produitInconnu(code, slot);
  }

  function produitInconnu(code, slot) {
    const ia = AI.available();
    UI.openSheet('<div class="mtete" style="--t1:#1F5E93;--t2:#4E93CE">' +
        (global.Anime ? '<span class="ill">' + Anime.art('codebarre', 46) + '</span>' : '') +
        '<h2>Produit inconnu</h2><p>Code ' + UI.esc(code) + '. Ajoute-le une fois, il sera reconnu ensuite.</p></div>' +
      '<div class="mbody">' +
        (ia ? '<button class="btn primary block lg" data-etiquette>' + Icon('camera', 18) + 'Photographier l\'étiquette</button>' +
              '<p class="aide">Le tableau « Valeurs nutritionnelles » au dos du paquet.</p>' : '') +
        '<button class="btn block' + (ia ? '' : ' primary lg') + '" style="margin-top:' + (ia ? '10' : '0') + 'px" data-form>' + Icon('edit', 16) + 'Saisir les valeurs pour 100 g</button>' +
      '</div>',
      { onMount: (sh) => {
        const e = sh.querySelector('[data-etiquette]');
        if (e) e.onclick = () => { UI.closeSheet(); lireEtiquette(code, slot); };
        sh.querySelector('[data-form]').onclick = () => { UI.closeSheet(); formulaire100(code, slot); };
      } });
  }

  const ETIQUETTE = AI.T.obj({
    nom: AI.T.str('Le nom du produit si visible, sinon une description courte en francais'),
    kcal: AI.T.num('Energie en kcal pour 100 g ou 100 ml'),
    proteines: AI.T.num('Proteines pour 100 g'), glucides: AI.T.num('Glucides pour 100 g'),
    sucres: AI.T.num('Dont sucres pour 100 g'), lipides: AI.T.num('Matieres grasses pour 100 g'),
    fibres: AI.T.num('Fibres pour 100 g'), sel: AI.T.num('Sel en grammes pour 100 g'),
    liquide: AI.T.bool('Vrai si les valeurs sont pour 100 ml')
  }, ['kcal']);

  function lireEtiquette(code, slot) {
    Photos.pick(async (f) => {
      if (!f) return;
      UI.openSheet('<div class="mbody">' + UI.thinking('Lecture de l\'étiquette…') + '</div>');
      try {
        const img = await AI.shrink(f, 1280, 0.85);
        const r = await AI.vision([img],
          "Photo d'un tableau de valeurs nutritionnelles. Recopie les valeurs POUR 100 g (ou 100 ml), pas par portion. Si l'energie n'est donnee qu'en kJ, divise par 4,184.",
          ETIQUETTE, { cache: false });
        if (!r || !(r.kcal > 0)) throw new Error('illisible');
        UI.closeSheet();
        formulaire100(code, slot, r);
      } catch (e) {
        UI.closeSheet();
        UI.echecIA(e, { titre: 'L\'étiquette n\'a pas pu être lue',
          reessayer: () => lireEtiquette(code, slot),
          repli: { nom: 'Saisir les valeurs pour 100 g', faire: () => formulaire100(code, slot) } });
      }
    }, { capture: 'environment' });
  }

  /* Le formulaire « pour 100 g », prérempli par l'étiquette lue. */
  async function formulaire100(code, slot, lu) {
    const v = lu || {};
    const liquide = v.liquide === true || v.liquide === 'oui';
    const res = await UI.promptSheet('Valeurs pour 100 ' + (liquide ? 'ml' : 'g'), [
      { name: 'nom', label: 'Nom du produit', value: v.nom || '', placeholder: 'Biscuits au chocolat' },
      { name: 'kcal', label: 'Calories pour 100 ' + (liquide ? 'ml' : 'g'), type: 'number', inputmode: 'decimal', value: v.kcal || '' },
      { name: 'prot', label: 'Protéines (g)', type: 'number', inputmode: 'decimal', value: v.proteines != null ? v.proteines : '' },
      { name: 'carb', label: 'Glucides (g)', type: 'number', inputmode: 'decimal', value: v.glucides != null ? v.glucides : '' },
      { name: 'fat', label: 'Lipides (g)', type: 'number', inputmode: 'decimal', value: v.lipides != null ? v.lipides : '' },
      { name: 'portion', label: 'Portion habituelle (' + (liquide ? 'ml' : 'g') + ')', type: 'number', inputmode: 'decimal', value: 100 }
    ], { submit: 'Enregistrer le produit', art: 'codebarre', teinte: ['#1F5E93', '#4E93CE'] });
    if (!res) return;
    const kcal = Number(res.kcal);
    const r = {
      nom: res.nom || 'Produit ' + code, brand: '', base: liquide ? 'ml' : 'g',
      kcal100: kcal > 0 ? Math.round(kcal) : 0,
      per100: { prot: Number(res.prot) || 0, carb: Number(res.carb) || 0, fat: Number(res.fat) || 0,
        fiber: Number(v.fibres) || 0, sugar: Number(v.sucres) || 0, sodium: v.sel ? Math.round(v.sel * 400) : 0 },
      defaultQty: Number(res.portion) || 100
    };
    if (!(kcal > 0)) {
      /* Sans calories, on ne retient pas le produit : on le note
         quand même, badge « à estimer ». */
      return addEntry({ nom: r.nom, qty: r.defaultQty, unit: r.base, kcal: null, src: 'barcode' }, slot);
    }
    retenirProduit(code, r);
    UI.toast('Produit retenu pour la prochaine fois');
    askQuantity(Object.assign({}, r, { src: 'perso' }), slot);
  }

  /* ============================================================
     Depuis le Codex

     L'ancienne version lisait `global.DRINKS`, qui n'existe pas :
     les donnees du Codex sont declarees en `const` au niveau du
     script, donc visibles par la portee mais absentes de `window`.
     Resultat : une feuille vide des qu'aucun favori n'existait.
     On lit maintenant directement les trois jeux de donnees, et on
     affiche les photos.
     ============================================================ */
  function codexFlow(slot) {
    slot = slot || guessSlot();
    const favs = (global.Codex && Codex.favorites) ? Codex.favorites() : [];
    /* Les calories viennent du Codex : taille Grande pour le Café,
       estimées dose par dose au Bar et par part en Recettes. */
    const entree = (tab, id) => global.Codex && Codex.pourJournal ? Codex.pourJournal(tab, id, { parts: 1 }) : null;
    const ligne = (tab, d, img) => {
      const e = entree(tab, d.id) || { kcal: null };
      return { tab: tab, id: d.id, nom: d.nom, kcal: e.kcal, estime: e.estime, img: img };
    };
    const boissons = (typeof DRINKS !== 'undefined' ? DRINKS : []).map((d) => ligne('sb', d, IMG[d.id]));
    const cocktails = (typeof COCKTAILS !== 'undefined' ? COCKTAILS : []).map((d) => ligne('ck', d, IMG['ck-' + d.id]));
    const plats = (typeof MAMIE !== 'undefined' ? MAMIE : []).map((d) => ligne('mm', d, IMG['mm-' + (d.img || 'crepes-bocuse')]));
    /* Délices : la liste de l'utilisateur, à la portion. Les kcal
       viennent de la table d'aliments quand elle connaît le plat,
       sinon la ligne part « à estimer », jamais à 0. */
    const delice = (f) => {
      const t = depuisTable(f.nom, 1, 'portion');
      return { tab: 'fr', id: f.id, nom: f.nom, kcal: t && t.kcal > 0 ? Math.round(t.kcal) : null, estime: true, img: f.photoUrl || null };
    };
    const delices = Store.all('foods').map(delice);
    const tous = { sb: boissons, ck: cocktails, mm: plats };
    const favRows = favs.map((f) => (tous[f.tab] || []).find((r) => r.id === f.id)).filter(Boolean);

    const bloc = (titre, rows) => rows.length
      ? '<h4 class="ftitre">' + titre + '</h4>' +
        '<div class="list">' + rows.map((r) =>
          '<button class="rowitem" data-c="' + UI.attr(r.nom) + '" data-tab="' + r.tab + '" data-id="' + UI.attr(r.id) + '">' +
            (r.img ? '<span class="thumb"><img loading="lazy" src="' + UI.attr(r.img) + '" alt=""></span>'
                   : '<span class="ic">' + Icon('coffee', 17) + '</span>') +
            '<span class="tx"><b>' + UI.esc(r.nom) + '</b></span>' +
            (r.kcal != null ? '<span class="rt tabnum">' + (r.estime ? '<i class="env">env.</i>' : '') + UI.fmt.n(r.kcal) + ' kcal</span>'
              : '<span class="rt badge-estimer">à estimer</span>') +
          '</button>').join('') + '</div>'
      : '';

    UI.openSheet(
      '<div class="mbody" style="padding-top:6px">' +
        '<h2 style="font-size:22px;margin-bottom:2px">Depuis Manger</h2>' +
        '<p class="muted" style="font-size:13px">Café en taille Grande, cocktail au verre, recette à la part, délice à la portion.</p>' +
        '<label class="search" style="box-shadow:var(--sh-inset);margin-top:12px">' + Icon('search', 17) +
          '<input type="search" data-cq placeholder="Filtrer…" autocomplete="off" aria-label="Filtrer"></label>' +
        '<div data-cout>' +
          bloc('Mes favoris', favRows) +
          bloc('Café', boissons) +
          bloc('Bar', cocktails) +
          bloc('Recettes', plats) +
          bloc('Délices', delices) +
        '</div>' +
      '</div>',
      { onMount: (sh) => {
          sh.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => {
            UI.closeSheet();
            if (b.dataset.tab === 'fr') {
              const f = Store.find('foods', b.dataset.id);
              const t = f ? depuisTable(f.nom, 1, 'portion') : null;
              addEntry(Object.assign({ nom: b.dataset.c, qty: 1, unit: 'portion', src: t && t.kcal > 0 ? 'table' : 'manual' },
                t && t.kcal > 0 ? Object.assign({ estime: true }, t) : { kcal: null }), slot);
              return;
            }
            const e = entree(b.dataset.tab, b.dataset.id) || { nom: b.dataset.c, kcal: null, qty: 1, unit: 'portion' };
            addEntry(e, slot);
          });
          const q = sh.querySelector('[data-cq]'), out = sh.querySelector('[data-cout]');
          q.oninput = () => {
            const v = global.ALIMENTS ? ALIMENTS.norm(q.value) : q.value.toLowerCase();
            out.querySelectorAll('[data-c]').forEach((b) => {
              const n = global.ALIMENTS ? ALIMENTS.norm(b.dataset.c) : b.dataset.c.toLowerCase();
              b.style.display = !v || n.indexOf(v) >= 0 ? '' : 'none';
            });
          };
        } }
    );
  }

  /* Depuis Manger (fiches Café, Bar, Recettes, Délices) : toujours
     sur aujourd'hui, quel que soit le jour affiché ici, et sans
     quitter l'écran. Le toast propose d'aller voir. */
  function quickAdd(item) {
    return addEntry(Object.assign({ qty: 1, unit: 'portion', src: 'manual' }, item, { kcal: item.kcal == null ? null : item.kcal }),
      item.slot || guessSlot(), { day: UI.day.today(), toast: 'voir' });
  }

  /* ============================================================
     Un repas pris dehors

     « On y va » au restaurant (Sortir > Idées) propose de le noter.
     La feuille arrive remplie : le lieu et son type, le moment selon
     l'heure, et un repère de calories par type de sortie, marqué
     « env. ». Rien n'est écrit sans « Ajouter ».
     ============================================================ */
  const DEHORS = {
    restaurant: ['Restaurant', 900], brunch: ['Brunch', 850], bar: ['Bar', 350],
    cafe: ['Café', 250], glacier: ['Glacier', 300], apero: ['Apéro', 450]
  };
  function noterDehors(o) {
    o = o || {};
    const type = DEHORS[o.kind] || ['Sortie', 700];
    const lieu = String(o.venue || o.nom || '').trim();
    const nom = lieu && Vis.norm(lieu) !== Vis.norm(type[0]) ? lieu + ' · ' + type[0] : type[0];
    const slot = o.slot && SLOTS.some((s) => s.id === o.slot) ? o.slot : guessSlot();
    return UI.promptSheet('Noter le repas', [
      { name: 'nom', label: 'Repas', value: nom },
      { name: 'kcal', label: 'Calories', type: 'number', inputmode: 'numeric', value: type[1],
        hint: 'Repère moyen pour ce type de sortie, à ajuster' },
      { name: 'slot', label: 'Moment', type: 'select', value: slot, options: SLOTS.map((s) => ({ v: s.id, n: s.nom })) }
    ], { submit: 'Ajouter au journal', teinte: ['#8A4B1E', '#C98A4A'] }).then((res) => {
      if (!res || !res.nom) return null;
      const kc = Number(res.kcal);
      return addEntry({ nom: res.nom, qty: 1, unit: 'repas', kcal: kc > 0 ? kc : null, estime: kc > 0, src: 'dehors' },
        res.slot, { day: UI.day.today(), toast: 'voir' });
    });
  }

  /* ---------- Analyse du jour ---------- */
  const ANALYSIS_SCHEMA = AI.T.obj({
    verdict: AI.T.str('Deux phrases maximum, direct, sans flatterie, avec le chiffre qui compte'),
    remplacements: AI.T.arr(AI.T.obj({
      a_la_place_de: AI.T.str('Aliment consomme a remplacer'),
      mettre: AI.T.str('Aliment de remplacement concret et courant en France'),
      pourquoi: AI.T.str('Une ligne, avec le gain chiffre si possible')
    }), 'Exactement deux remplacements, on garde le meme repas')
  }, ['verdict', 'remplacements']);

  async function analyse() {
    if (!AI.available()) return needKey();
    const list = entries();
    if (!list.length) { UI.toast('Rien à analyser pour ce jour'); return; }
    const g = goalsDu(viewDay), t = totals(list);

    const target = root.querySelector('[data-act="analyse"]');
    if (target) target.outerHTML = UI.thinking('Analyse de la journée…');

    const detail = SLOTS.map((s) => {
      const it = list.filter((m) => m.slot === s.id);
      if (!it.length) return null;
      return s.nom + ' : ' + it.map((m) => m.nom + ' (' + UI.fmt.n(m.qty) + ' ' + m.unit + ', ' + Math.round(m.kcal) + ' kcal, P ' + r1(m.prot) + ' G ' + r1(m.carb) + ' L ' + r1(m.fat) + ')').join(', ');
    }).filter(Boolean).join('\n');

    const prompt =
      "Tu es un nutritionniste francais, direct, sans flatterie. Analyse cette journée alimentaire.\n\n" +
      "OBJECTIFS : " + g.kcal + " kcal, " + g.prot + " g de protéines, " + g.carb + " g de glucides, " + g.fat + " g de lipides, " + g.fiber + " g de fibres.\n" +
      "REALISE : " + Math.round(t.kcal) + " kcal, " + r1(t.prot) + " g de protéines, " + r1(t.carb) + " g de glucides, " + r1(t.fat) + " g de lipides, " + r1(t.fiber) + " g de fibres, " + r1(t.sugar) + " g de sucrés, " + Math.round(t.sodium) + " mg de sodium.\n\n" +
      "DETAIL :\n" + detail + "\n\n" +
      "Règles de reponse :\n" +
      "- Ne felicite pas pour rien. Si la journée est médiocre, dis-le.\n" +
      "- Donne un verdict de deux phrases et exactement deux remplacements, les plus utiles.\n" +
      "- Les remplacements doivent garder le même repas et le même plaisir : on change deux ou trois aliments, on ne remplace pas un burger par une salade.\n" +
      "- Les aliments proposes doivent exister en supermarche francais.\n" +
      "- Chiffre les gains quand c'est possible.\n" +
      "- Pas de conseil medical, pas de discours sur le poids.";

    try {
      const res = await AI.json(prompt, ANALYSIS_SCHEMA, { cache: false, temperature: 0.6 });
      Store.set('analysis.' + viewDay, res);
      Store.set('ferme.analyse.' + viewDay, false);
      if (global.Game) Game.award('analyse', 15);
      render();
    } catch (e) {
      UI.echecIA(e, { titre: "La journée n'a pas pu être analysée", reessayer: () => analyse() });
      render();
    }
  }

  /* Le scan photo a besoin d'un modele de vision, et le seul
     branche ici est Gemini. Plutot qu'un cul-de-sac, on explique
     ce qui manque et on propose les deux routes qui marchent
     sans cle : le code-barres et la saisie manuelle. */
  function needKey(slot) {
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px">Le scan photo a besoin d\'une clé IA</h2>' +
      '<p class="mdesc">Reconnaître une assiette demande un modèle de vision. EVER utilise Gemini, et la clé est gratuite. Elle reste sur cet appareil, elle n\'est jamais publiée.</p>' +
      '<button class="btn primary block lg" style="margin-top:18px" data-go>Ajouter ma clé (2 min)</button>' +
      '<div style="height:1px;background:var(--hairline);margin:16px 0"></div>' +
      '<p class="muted" style="font-size:12px;margin-bottom:10px">Sans clé, ça marche quand même :</p>' +
      '<button class="btn soft block" style="margin-bottom:8px" data-bar>Scanner un code-barres</button>' +
      '<button class="btn soft block" data-main>Saisir à la main</button>' +
      '</div>',
      { onMount: (s) => {
        s.querySelector('[data-go]').onclick = () => { UI.closeSheet(); App.go('#/m/settings/ia'); };
        s.querySelector('[data-bar]').onclick = () => { UI.closeSheet(); barcodeFlow(typeof slot === 'string' ? slot : null); };
        s.querySelector('[data-main]').onclick = () => { UI.closeSheet(); manualFlow('', typeof slot === 'string' ? slot : null); };
      } });
  }

  /* ============================================================
     Passerelle nutrition (MyFitnessPal et autres)
     ------------------------------------------------------------
     L'interface est stable. Aujourd'hui seul l'adaptateur fichier
     est branche. Le jour ou une API existe, on ajoute un
     adaptateur ici sans toucher au reste de l'application.
     ============================================================ */
  const Bridge = {
    providers: {
      file: {
        id: 'file', nom: 'Fichier (MyFitnessPal, Yazio, Cronometer)',
        canRead: true, canWrite: true, live: false,
        note: "Import du CSV exporté depuis MyFitnessPal et export d'un CSV reimportable."
      }
    },
    /* Import CSV MyFitnessPal : Date, Meal, Food, Calories, ... */
    importCsv(text) {
      const rows = parseCsv(text);
      if (!rows.length) throw new Error('Fichier vide');
      const head = rows[0].map((h) => h.toLowerCase().trim());
      const col = (names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; } return -1; };
      const iDate = col(['date']);
      const iMeal = col(['meal', 'repas']);
      const iName = col(['food', 'aliment', 'food name', 'nom']);
      const iKcal = col(['calories', 'energy (kcal)', 'kcal']);
      const iProt = col(['protein (g)', 'protéines (g)', 'protein']);
      const iCarb = col(['carbohydrates (g)', 'carbs (g)', 'glucides (g)']);
      const iFat  = col(['fat (g)', 'lipides (g)']);
      const iFib  = col(['fiber (g)', 'fibres (g)']);
      const iSug  = col(['sugar (g)', 'sucrés (g)']);
      const iSod  = col(['sodium (mg)', 'sodium']);
      if (iName < 0 || iKcal < 0) throw new Error('Colonnes Food et Calories introuvables');

      const slotMap = { breakfast: 'matin', lunch: 'midi', dinner: 'soir', snacks: 'collation', snack: 'collation' };
      /* Réimporter le même fichier doublait chaque journée : une
         ligne déjà présente (même jour, moment, nom, calories) est
         ignorée. */
      const signe = (day, slot, nom, kcal) => day + '|' + slot + '|' + String(nom || '').trim().toLowerCase() + '|' + Math.round(Number(kcal) || 0);
      /* On compte ce qui existait avant l'import : deux bananes
         identiques dans le même fichier restent deux repas, et un
         second import du même fichier n'en ajoute aucune. */
      const deja = new Map();
      Store.all('meals').forEach((m) => { const k = signe(m.day, m.slot, m.nom, m.kcal); deja.set(k, (deja.get(k) || 0) + 1); });
      let n = 0, doublons = 0;
      rows.slice(1).forEach((r) => {
        if (!r[iName]) return;
        const d = iDate >= 0 ? normDate(r[iDate]) : UI.day.today();
        const slot = iMeal >= 0 ? (slotMap[(r[iMeal] || '').toLowerCase().trim()] || 'collation') : 'collation';
        const sig = signe(d, slot, r[iName], num(r[iKcal]));
        if (deja.get(sig) > 0) { deja.set(sig, deja.get(sig) - 1); doublons++; return; }
        Store.add('meals', {
          day: d, slot: slot, nom: r[iName], qty: null, unit: 'portion',
          kcal: num(r[iKcal]), prot: num(r[iProt]), carb: num(r[iCarb]), fat: num(r[iFat]),
          fiber: num(r[iFib]), sugar: num(r[iSug]), sodium: num(r[iSod]),
          src: 'mfp'
        });
        n++;
      });
      /* Le nombre de lignes ignorées, pour qui veut l'afficher. */
      Bridge.dernierImport = { ajoutes: n, doublons: doublons };
      return n;
    },
    exportCsv(fromDay, toDay) {
      const rows = [['Date', 'Meal', 'Food', 'Calories', 'Protein (g)', 'Carbohydrates (g)', 'Fat (g)', 'Fiber (g)', 'Sugar (g)', 'Sodium (mg)']];
      const meals = Store.all('meals')
        .filter((m) => (!fromDay || m.day >= fromDay) && (!toDay || m.day <= toDay))
        .sort((a, b) => a.day < b.day ? -1 : 1);
      const back = { matin: 'Breakfast', midi: 'Lunch', soir: 'Dinner', collation: 'Snacks' };
      meals.forEach((m) => rows.push([m.day, back[m.slot] || 'Snacks', m.nom,
        Math.round(m.kcal || 0), r1(m.prot), r1(m.carb), r1(m.fat), r1(m.fiber), r1(m.sugar), Math.round(m.sodium || 0)]));
      return rows.map((r) => r.map(csvCell).join(',')).join('\n');
    }
  };

  function csvCell(v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function num(v) { const x = parseFloat(String(v || '').replace(',', '.').replace(/[^\d.\-]/g, '')); return isNaN(x) ? 0 : x; }
  function normDate(s) {
    const t = String(s || '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t); if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/.exec(t);
    if (m) return m[3] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
    const d = new Date(t);
    return isNaN(d.getTime()) ? UI.day.today() : UI.day.key(d);
  }
  function parseCsv(text) {
    const out = []; let row = [], cell = '', q = false;
    const s = String(text).replace(/\r\n?/g, '\n');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',' || c === ';') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    return out.filter((r) => r.some((x) => String(x).trim()));
  }

  /* Statistiques exposees aux autres modules (sante, paliers). */
  function summary(days) {
    days = days || 7;
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = UI.day.add(UI.day.today(), -i);
      out.push(Object.assign({ day: d }, totals(entries(d))));
    }
    return out;
  }

  /* Pour l'accueil Aujourd'hui : les façons d'ajouter un repas
     (photo, code-barres, recherche, à la main, mes recettes), et
     l'eau du jour. Toujours sur la journée d'aujourd'hui. */
  function ajouter(kind) {
    viewDay = UI.day.today();
    if (actions[kind]) actions[kind]();
  }
  function eau(delta) {
    const d = UI.day.today(), avant = water(d);
    setWater(avant + delta, d);
    render();
    return avant;
  }

  global.Food = { mount, quickAdd, depuisTable, cafeineDe, totals, entries, goals, objectifJour, noterDehors, journal, verresDe, summary, Bridge, SLOTS, addEntry, analyse,
    ajouter, eau, water: (d) => water(d || UI.day.today()), setWater: (v, d) => { setWater(v, d || UI.day.today()); render(); } };
  App.register('food', { mount: mount, unmount: unmount });
})(window);
