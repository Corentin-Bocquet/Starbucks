/* ============================================================
   EVER · Activités : « Qu'est-ce qu'on fait ? »

   Deux étages :
     1. la roulette choisit un TYPE d'activité (bar, karting, musée)
     2. le moteur choisit ensuite un ÉTABLISSEMENT réel parmi ceux
        qui correspondent, par tirage pondéré sur le score

   Trois façons de décider, selon l'humeur :
     TOURNER        le hasard pondéré
     SURPRENDS-MOI  l'app règle tout et lance elle-même
     3 IDÉES        trois propositions, et la roue tranche

   Le tout tient compte du lieu, de la météo, de la saison, de
   l'heure, du budget, de l'historique, des goûts appris, des
   événements du moment et du temps réellement libre dans l'agenda.
   ============================================================ */
(function (global) {
  'use strict';

  let root = null, ctx = null, roul = null, events = [], eventsLoading = false;

  /* Une seule source de verite pour le lieu : Ctx.place(). La ville
     des activites (prefs.city) en est toujours derivee, jamais
     stockee a part : le guide, les bons plans et la position
     peuvent changer de ville, la pastille suit. */
  const prefs = () => Object.assign({
    category: 'all', favOnly: false, avoidRecent: true,
    source: 'all', events: false, mood: null
  }, Store.get('actPrefs', {}), { city: villeCourante() });
  const setPrefs = (p) => {
    const next = Object.assign(prefs(), p);
    delete next.city;
    Store.set('actPrefs', next);
  };

  /* Les villes connues de l'app, avec leurs coordonnees : choisir
     « Le Touquet » dans la liste marche aussi hors ligne. */
  const VILLES_CONNUES = {
    'le-touquet': { name: 'Le Touquet', lat: 50.5167, lon: 1.5833, country: 'France', admin: 'Hauts-de-France' },
    'meribel':    { name: 'Méribel', lat: 45.3967, lon: 6.5656, country: 'France', admin: 'Auvergne-Rhône-Alpes' }
  };
  /* « Le Touquet-Paris-Plage » (nom officiel renvoye par la
     recherche) doit retrouver les activites de « le-touquet ». */
  function citySlug(name) {
    const s = slug(name);
    if (!s) return '';
    const ids = Object.keys(VILLES_CONNUES);
    Store.all('activities').forEach((a) => { if (a.city && ids.indexOf(a.city) < 0) ids.push(a.city); });
    return ids.find((id) => s === id || s.indexOf(id + '-') === 0) || s;
  }
  function villeCourante() {
    const pl = global.Ctx ? Ctx.place() : null;
    return citySlug(pl && pl.name) || 'le-touquet';
  }
  /* Le nom a afficher : le nom court d'une ville connue (« Le
     Touquet » plutot que « Le Touquet-Paris-Plage »), sinon le nom
     du lieu tel quel, avec ses accents. */
  function nomLieu() {
    const id = prefs().city;
    if (VILLES_CONNUES[id]) return VILLES_CONNUES[id].name;
    const pl = global.Ctx ? Ctx.place() : null;
    return (pl && pl.name) || cityName(id);
  }

  /* Migration, une seule fois : avant le lieu unique, la ville de
     Sortir etait rangee dans actPrefs.city (par exemple 'meribel').
     Ce choix explicite devient le lieu, sinon l'utilisateur
     retomberait sur Le Touquet sans rien comprendre. On efface la
     vieille cle seulement une fois le lieu pose : une ville inconnue
     hors ligne reessaie au prochain passage. */
  let migrationEnCours = false;
  function migrerVilleAncienne() {
    if (!global.Ctx || migrationEnCours) return;
    const brut = Store.get('actPrefs', {}) || {};
    const ancienne = brut.city;
    if (!ancienne || typeof ancienne !== 'string') return;
    const oublier = () => {
      const cur = Object.assign({}, Store.get('actPrefs', {}) || {});
      delete cur.city;
      Store.set('actPrefs', cur);
    };
    if (ancienne === villeCourante()) { oublier(); return; }
    const connue = VILLES_CONNUES[ancienne];
    if (connue) { Ctx.setPlace(Object.assign({}, connue)); oublier(); return; }
    migrationEnCours = true;
    Ctx.searchCity(cityName(ancienne)).then((trouve) => {
      migrationEnCours = false;
      if (!trouve || !trouve[0]) return;
      Ctx.setPlace(trouve[0]);
      oublier();
      if (root && root.isConnected) render();
    }).catch(() => { migrationEnCours = false; });
  }

  const cities = () => {
    const set = new Map();
    Store.all('activities').forEach((a) => { if (a.city) set.set(a.city, cityName(a.city)); });
    return Array.from(set, ([id, nom]) => ({ id, nom }));
  };
  const cityName = (id) => ({ 'le-touquet': 'Le Touquet', 'meribel': 'Méribel' })[id] ||
    id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  /* Français correct : « au Touquet », pas « à Le Touquet ». */
  function prep(name, kind) {
    const n = String(name || '');
    if (/^Le /i.test(n))  return (kind === 'de' ? 'du ' : 'au ') + n.slice(3);
    if (/^Les /i.test(n)) return (kind === 'de' ? 'des ' : 'aux ') + n.slice(4);
    if (/^La /i.test(n))  return (kind === 'de' ? 'de la ' : 'à la ') + n.slice(3);
    if (/^L'/i.test(n))   return (kind === 'de' ? "de l'" : "à l'") + n.slice(2);
    return (kind === 'de' ? 'de ' : 'à ') + n;
  }

  function slug(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  /* ============================================================
     Autour de toi : une base d'idées pour n'importe quelle ville

     Une ville ou un village sans liste enregistrée ne donnait rien
     à tourner. L'IA regarde maintenant ce qui existe vraiment dans
     le rayon choisi (karting, bowling, plage, musée, balade...), en
     privilégiant ce que tu aimes déjà, et le verse dans la roue.
     Le résultat est gardé une semaine par ville et par rayon.
     ============================================================ */
  let locales = [], localesEtat = 'idle';
  const rayon = () => UI.clamp(Number(Store.get('rayonKm', 50)) || 50, 1, 200);
  const cleLocale = () => 'actLoc.' + slug((ctx && ctx.place && ctx.place.name) || prefs().city) + '.' + rayon();

  const LOCAL_SCHEMA = AI.T.obj({
    activites: AI.T.arr(AI.T.obj({
      nom: AI.T.str('Nom court et concret, ex. Karting de Berck'),
      type: AI.T.str('Un seul mot parmi la liste des types'),
      categorie: AI.T.str('Sport, Fun, Food, Culture, Plage et nature, Insolite ou Détente'),
      lieu: AI.T.str('Commune ou adresse'),
      distance_km: AI.T.num('Distance approximative depuis le centre, en km'),
      prix: AI.T.int('0 gratuit, 1 à 4'),
      exterieur: AI.T.bool('Vrai si ça se fait dehors'),
      pourquoi: AI.T.str('Une phrase simple : pourquoi ça peut plaire')
    }))
  });

  function profilGouts() {
    const favs = Store.all('activities').filter((a) => Store.isFav('activity', a.id)).map((a) => a.nom);
    const faits = {};
    Store.history('activite', 200).forEach((h) => { const k = h.payload && (h.payload.kind || h.payload.label); if (k) faits[k] = (faits[k] || 0) + 1; });
    const top = Object.keys(faits).sort((a, b) => faits[b] - faits[a]).slice(0, 10);
    const w = Reco.prefs ? Reco.prefs() : Store.get('prefWeights', {});
    const aime = Object.keys(w).filter((k) => w[k] > 0.2);
    const evite = Object.keys(w).filter((k) => w[k] < -0.2);
    return [
      favs.length ? 'Favoris : ' + favs.slice(0, 12).join(', ') : '',
      top.length ? 'Déjà fait souvent : ' + top.join(', ') : '',
      aime.length ? 'Aime : ' + aime.join(', ') : '',
      evite.length ? 'Évite : ' + evite.join(', ') : ''
    ].filter(Boolean).join('\n') || 'Pas encore de goûts connus : propose un éventail varié.';
  }

  async function chargerLocales(force) {
    if (!ctx || !ctx.place || !global.AI || !AI.available()) return;
    const cle = cleLocale();
    const c = Store.get(cle, null);
    if (c && !force && Date.now() - c.at < 7 * 86400e3) { locales = c.items || []; return; }
    if (localesEtat === 'load') return;
    localesEtat = 'load';
    if (root && root.isConnected) render();
    const pl = ctx.place;
    const types = Object.keys(Vis.KINDS).join(', ');
    try {
      const res = await AI.json(
        "Tu es un guide local qui connaît très bien la région.\n" +
        'Point de départ : ' + pl.name + (pl.admin ? ' (' + pl.admin + ')' : '') +
        (pl.lat ? ', coordonnées ' + Number(pl.lat).toFixed(3) + ', ' + Number(pl.lon).toFixed(3) : '') + '.\n' +
        'Rayon : ' + rayon() + ' km autour.\n' + Ctx.describe(ctx) + '\n\n' +
        'Goûts de la personne :\n' + profilGouts() + '\n\n' +
        "Liste entre 18 et 26 activités qu'on peut RÉELLEMENT faire dans ce rayon : établissements et lieux qui existent " +
        "(karting, bowling, escape game, laser game, cinéma, musée, parc, plage, randonnée, piscine, spa, patinoire, " +
        "équitation, golf, accrobranche, marché, restaurant réputé...).\n" +
        "Règles :\n- d'abord ce qui colle à ses goûts, puis de quoi varier ;\n" +
        "- n'invente rien : si tu n'es pas sûr qu'un lieu existe, ne le mets pas ;\n" +
        "- tient compte de la saison et de la météo ;\n" +
        '- type : un seul mot parmi ' + types + ' ;\n- distance réaliste, jamais plus que le rayon.',
        LOCAL_SCHEMA, { ttl: 7 * 86400e3, temperature: 0.4 });
      locales = (res.activites || []).filter((x) => x && x.nom).map((x) => ({
        id: 'loc-' + slug(x.nom), nom: x.nom,
        kind: Vis.KINDS[x.type] ? x.type : 'autre',
        category: x.categorie || 'Autour de toi',
        lieu: x.lieu || '', distance: x.distance_km > 0 ? x.distance_km : null,
        price: x.prix == null ? null : UI.clamp(Number(x.prix), 0, 4),
        outdoor: !!x.exterieur, description: x.pourquoi || '',
        city: prefs().city, source: 'ia-local'
      })).filter((a) => a.distance == null || a.distance <= rayon() + 2);
      Store.set(cle, { at: Date.now(), items: locales });
    } catch (e) {
      UI.toast(AI.humanError(e));
    }
    localesEtat = 'idle';
    if (root && root.isConnected) render();
  }

  /* Le rayon se règle d'un geste : un curseur dans une pop-up. */
  function ouvrirRayon(apres) {
    let v = rayon();
    UI.openSheet(
      teteSheet('Distance', 'Jusqu\'où tu veux bien aller ?', ['#2F6B5A', '#58A68C'], 'lieu') +
      '<div class="mbody">' +
        '<div class="rayonval"><b data-rv>' + v + '</b><span>km</span></div>' +
        '<input class="rayonslider" type="range" min="1" max="200" step="1" value="' + v + '" data-rs aria-label="Rayon en kilomètres">' +
        '<div class="rayonbornes"><span>1 km</span><span>100</span><span>200 km</span></div>' +
        '<div class="rayonvite">' + [5, 15, 30, 50, 100, 200].map((n) =>
          '<button class="chip' + (n === v ? ' on' : '') + '" data-rk="' + n + '">' + n + ' km</button>').join('') + '</div>' +
        '<button class="btn primary block lg" style="margin-top:18px" data-ok>' + Icon('check', 17) + 'Chercher dans ce rayon</button>' +
      '</div>',
      { onMount: (sh) => {
        const r = sh.querySelector('[data-rs]'), out = sh.querySelector('[data-rv]');
        const poser = (n) => {
          v = n; r.value = n; out.textContent = n;
          r.style.setProperty('--p', ((n - 1) / 199 * 100).toFixed(1) + '%');
          sh.querySelectorAll('[data-rk]').forEach((b) => b.classList.toggle('on', +b.dataset.rk === n));
        };
        poser(v);
        r.oninput = () => { poser(+r.value); UI.haptic('tick'); };
        sh.querySelectorAll('[data-rk]').forEach((b) => b.onclick = () => { poser(+b.dataset.rk); UI.haptic('select'); });
        sh.querySelector('[data-ok]').onclick = () => {
          Store.set('rayonKm', v);
          UI.closeSheet();
          locales = [];
          /* Ouverte depuis une autre page (Ville, Aujourd'hui) : Idées
             n'est pas affichée, elle se mettra à jour à son retour. */
          if (root && root.isConnected) { chargerLocales(false); render(); }
          if (typeof apres === 'function') apres();
        };
      } });
  }

  /* ---------- Le budget ----------
     Un filtre dur, pas une simple préférence : avec « € » coché, rien
     de plus cher ne sort. Un prix inconnu passe, un gratuit aussi. */
  function budget() { return (ctx && ctx.budget) || Store.get('budget', 2); }
  function dansBudget(a) {
    const prix = a.price != null ? a.price : a.prix;
    if (prix == null || prix === '') return true;
    return Number(prix) <= budget();
  }

  /* ---------- Le vivier ---------- */
  function pool(opts) {
    opts = opts || {};
    const p = prefs();

    /* Une humeur choisie prend le dessus sur tout le reste : elle ne
       filtre pas la liste habituelle, elle la remplace. C'est ce qui
       permet d'appliquer la règle sociale sans exception (voir
       js/engines/mood.js). L'humeur n'est jamais gardée en mémoire :
       elle n'existe que le temps de la pop-up de la roue, qui la
       passe ici en paramètre. */
    if (opts.mood && global.Mood && Mood.etat(opts.mood)) {
      let list = Mood.sourcesFor(opts.mood, {
        city: p.city, ctx: ctx,
        temps: (global.Cal ? Cal.timeAvailable() : 0) || null
      });
      if (!opts.ignoreFav && p.favOnly) list = list.filter((a) => Store.isFav('activity', a.id));
      return list.filter(dansBudget);
    }

    let list = Store.all('activities').filter((a) => !a.city || a.city === p.city)
      .concat(locales.filter((a) => a.distance == null || a.distance <= rayon() + 2));
    if (!opts.ignoreCategory && p.category !== 'all') list = list.filter((a) => a.category === p.category);
    if (!opts.ignoreFav && p.favOnly) list = list.filter((a) => Store.isFav('activity', a.id));
    if (p.source === 'mine') list = list.filter((a) => a.source !== 'seed');
    list = list.filter(dansBudget);

    const season = ctx ? ctx.season : UI.day.season();
    list = list.filter((a) => !a.seasons || !a.seasons.length || a.seasons.indexOf(season) >= 0);

    /* Les événements entrent dans la roue comme des activités. */
    if (p.events && events.length && !opts.noEvents) {
      const upcoming = Events.soon(events, 3);
      const ok = (!opts.ignoreCategory && p.category !== 'all') ? [] : upcoming;
      list = list.concat(ok);
    }

    /* Calendrier intelligent : on écarte ce qui ne rentre pas dans le
       temps libre restant, sauf s'il ne reste rien d'autre. */
    if (!opts.ignoreTime && global.Cal) {
      const fitting = list.filter((a) => Cal.fits(a, UI.day.today()));
      if (fitting.length >= 3) list = fitting;
    }
    return list;
  }

  /* ============================================================
     Rendu
     ============================================================ */
  function mount(el) {
    root = el;
    migrerVilleAncienne();
    /* L'humeur ne survit pas a la sortie de l'onglet : on arrive
       toujours sur une page neutre, sans sentiment pre-coche. Seule
       exception : un autre ecran (Stats, « Voir du monde ») peut en
       demander une explicitement ; on ouvre alors la roue avec, une
       seule fois, sans la garder. */
    const demande = prefs().mood;
    if (demande) setPrefs({ mood: null });
    ctx = {
      place: Ctx.place(), weather: null,
      season: UI.day.season(), slot: UI.day.slot(),
      hour: new Date().getHours(), weekend: [0, 6].indexOf(new Date().getDay()) >= 0,
      date: UI.day.today(), budget: Store.get('budget', 2)
    };
    events = [];
    render();
    if (demande && global.Mood && Mood.etat(demande)) setTimeout(() => ouvrirTirage({ mode: 'roue', mood: demande }), 0);
    Ctx.snapshot().then((full) => {
      if (!root.isConnected) return;
      ctx = full;
      render();
      chargerLocales(false);
      if (prefs().events) loadEvents();
    }).catch(() => {});
    if (global.Cal && Cal.googleReady()) Cal.refreshGoogleDay();
  }

  /* Renvoie toujours une promesse : la feuille des réglages s'en
     sert pour se mettre à jour quand la recherche se termine. */
  let eventsPromesse = Promise.resolve();
  function loadEvents() {
    if (eventsLoading || !ctx) return eventsPromesse;
    eventsPromesse = chargerEvents();
    return eventsPromesse;
  }
  async function chargerEvents() {
    eventsLoading = true;
    render();
    try { events = await Events.fetchFor(ctx, 10); }
    catch (e) { events = []; UI.toast(AI.humanError(e)); }
    eventsLoading = false;
    if (root && root.isConnected) render();
  }

  /* ============================================================
     La page

     Une seule action principale : « Trouve-moi une idée ». Au-dessus,
     ce qui règle le tirage d'un toucher (le lieu et la distance, ton
     humeur, le budget, les filtres actifs, chacun retirable). En
     dessous, ce que tu as fait ou tiré récemment. Le reste (ajouter,
     mes adresses, l'historique, les réglages du tirage) est rangé
     dans le menu ⋯.

     Avant : trois grandes cartes à faire défiler, six bulles
     d'humeur, deux boutons et un lien vers le guide (déjà présent
     dans le segment Ville). Tout avait le même poids.
     ============================================================ */
  function render() {
    if (!root) return;
    const n = pool().length;
    root.innerHTML = '<div class="wrap act-page">' +
      headerBlock() +
      humeursBlock() +
      filtresBlock() +
      lanceurBlock(n) +
      agendaBlock() +
      recentsBlock() +
      '</div>';
    bind();
    if (global.Stock) Stock.peupler(root);
  }

  /* Les trois points du menu ⋯ : l'icône commune si elle existe,
     sinon un tracé au même trait que les autres icônes. */
  const DOTS = (global.Icon && Icon.has && Icon.has('more')) ? Icon('more', 20)
    : '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">' +
      '<circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>';

  /* Les humeurs, en mots courts : une puce ne tient pas une phrase. */
  const COURT = { aplat: 'Sans énergie', invisible: 'Besoin de réussir', seul: 'Voir du monde',
    avif: 'Stressé', mou: 'Pas confiant', tendresse: 'Moment calme' };

  /* Une rangée qui défile : une touche ouvre le tirage déjà réglé sur
     cette humeur, sans rien retenir à la fermeture. */
  function humeursBlock() {
    const puce = (e) => {
      const mol = MOODS.MOLECULES[e.molecule] || {};
      return '<button class="chip act-mood" data-mood="' + e.id + '" style="--mc:' + UI.attr(mol.teinte || '#6FB2E8') + '">' +
        '<span class="pt">' + Icon(e.icon, 13) + '</span>' + UI.esc(COURT[e.id] || e.nom) + '</button>';
    };
    return '<div class="section act-humeurs">' +
      '<h2 class="act-label">Comment tu te sens ?</h2>' +
      '<div class="chips act-rangee">' + MOODS.ETATS.map(puce).join('') + '</div></div>';
  }

  /* Le budget en puce compacte, puis les filtres actifs, chacun avec
     sa croix. Un filtre réglé dans « Réglages du tirage » se voit
     donc toujours, et se retire sans y retourner. */
  function filtresActifs() {
    const p = prefs();
    const l = [];
    if (p.category && p.category !== 'all') l.push({ k: 'category', nom: p.category });
    if (p.favOnly) l.push({ k: 'favOnly', nom: 'Mes favoris' });
    if (p.events) l.push({ k: 'events', nom: 'Événements' });
    if (p.source === 'mine') l.push({ k: 'source', nom: 'Mes idées' });
    if (!p.avoidRecent) l.push({ k: 'avoidRecent', nom: 'Déjà proposé inclus' });
    return l;
  }
  function filtresBlock() {
    const b = budget();
    return '<div class="section act-filtres"><div class="chips act-rangee">' +
      '<div class="seg compact act-budget" role="group" aria-label="Budget">' + [1, 2, 3, 4].map((n) =>
        '<button data-budget="' + n + '" class="' + (b === n ? 'on' : '') + '" aria-label="Budget ' + n + ' sur 4"' +
        (b === n ? ' aria-pressed="true"' : '') + '>' + '€'.repeat(n) + '</button>').join('') +
      '</div>' +
      filtresActifs().map((f) =>
        '<button class="chip act-filtre" data-retire="' + f.k + '" aria-label="Retirer le filtre ' + UI.attr(f.nom) + '">' +
          UI.esc(f.nom) + Icon('close', 13) + '</button>').join('') +
      '</div></div>';
  }

  function lanceurBlock(n) {
    const charge = localesEtat === 'load';
    const sous = charge ? '<span class="minispin"></span>Je regarde ce qu\'il y a autour de toi…'
      : (n ? 'Parmi ' + n + ' idée' + (n > 1 ? 's' : '') + ' ' + UI.esc(prep(nomLieu())) + ', selon l\'heure et la météo'
        : (filtresActifs().length ? 'Aucune idée avec ces filtres : retires-en un.' : 'Aucune idée ici pour l\'instant.'));
    return '<div class="section act-cta">' +
      '<button class="btn primary block lg act-trouve" data-act="tirage">' + Icon('dice', 20) + 'Trouve-moi une idée</button>' +
      '<p class="act-sous">' + sous + '</p>' +
      (!n && !charge ? '<button class="btn ghost block" data-act="add">' + Icon('plus', 16) + 'Ajouter une idée à moi</button>' : '') +
      '</div>';
  }

  /* Ce qui vient de se passer : les trois dernières lignes de
     l'historique. Une sortie faite (« On y va ») se distingue d'un
     simple tirage. */
  function recentsBlock() {
    const h = lignesHistorique().slice(0, 3);
    if (!h.length) {
      return '<div class="section"><p class="act-vide">' + Icon('clock', 15) +
        '<span>Tes sorties et tes tirages s\'afficheront ici.</span></p></div>';
    }
    return '<div class="section"><div class="sechead"><h2 style="font-size:16px">Récemment</h2>' +
      '<button data-act="history">Tout voir</button></div>' +
      '<div class="list">' + h.map((x) => {
        const pl = x.payload || {};
        const fait = estFait(x);
        const titre = (x.kind === 'tirage' && pl.venue) || pl.venue || pl.label || 'Idée';
        const sous = (fait ? 'Fait' : 'Proposé') + ' · ' + UI.fmt.dateShort(x.at) +
          (pl.venue && pl.label && pl.venue !== pl.label ? ' · ' + pl.label : '');
        return '<button class="rowitem" data-act="history">' +
          '<span class="ic">' + Icon(fait ? 'check' : 'dice', 17) + '</span>' +
          '<span class="tx"><b>' + UI.esc(titre) + '</b><small>' + UI.esc(sous) + '</small></span>' +
          '<span class="rt">' + Icon('next', 15) + '</span></button>';
      }).join('') + '</div></div>';
  }

  /* Le curseur à glisser. Au-delà de 70 % de la course, ça lance ;
     en deçà, il revient. Le bouton reste un vrai bouton : au
     clavier ou d'un simple toucher, il lance aussi. */
  function glisseurHtml(nom, texte) {
    return '<div class="act-glisse"><div class="glisseur" data-glisse="' + nom + '">' +
      '<span class="glisse-tx">' + UI.esc(texte) + '</span>' +
      '<button class="bouton" aria-label="' + UI.attr(texte) + '">' + Icon('next', 20) + '</button>' +
      '</div></div>';
  }
  function brancherGlisseurs(scope, lancer) {
    scope.querySelectorAll('[data-glisse]').forEach((g) => {
      const btn = g.querySelector('.bouton');
      let x0 = null, dx = 0, max = 0, glisse = false;
      const poser = (v, anim) => {
        btn.style.transition = anim ? 'transform .35s cubic-bezier(.2,.85,.3,1)' : 'none';
        btn.style.transform = 'translateX(' + v + 'px)';
        g.style.setProperty('--p', max ? (v / max).toFixed(3) : 0);
      };
      btn.addEventListener('pointerdown', (e) => {
        x0 = e.clientX; dx = 0; glisse = false;
        max = g.clientWidth - btn.offsetWidth - 8;
        btn.setPointerCapture(e.pointerId);
        e.stopPropagation();
      });
      btn.addEventListener('pointermove', (e) => {
        if (x0 == null) return;
        dx = Math.max(0, Math.min(max, e.clientX - x0));
        if (dx > 6) glisse = true;
        poser(dx, false);
        e.stopPropagation();
      });
      const fin = () => {
        if (x0 == null) return;
        x0 = null;
        if (glisse && dx >= max * 0.7) {
          poser(max, true);
          UI.haptic('success');
          btn.dataset.lance = '1';
          setTimeout(() => { poser(0, true); lancer(g.dataset.glisse); }, 220);
        } else poser(0, true);
      };
      btn.addEventListener('pointerup', fin);
      btn.addEventListener('pointercancel', fin);
      /* Le clic qui suit une glissade ne doit pas relancer. */
      btn.addEventListener('click', (e) => {
        e.stopImmediatePropagation();
        if (btn.dataset.lance) { delete btn.dataset.lance; return; }
        if (glisse) return;
        UI.haptic('light');
        lancer(g.dataset.glisse);
      }, true);
    });
  }

  /* ============================================================
     La pop-up de tirage

     Trois façons de décider, en modes d'une même pop-up :
       Roue        tu filtres, tu lances, la roue choisit ;
       Trois idées trois propositions, tu gardes la tienne ;
       Surprise    zéro réglage, une seule idée, tout de suite.
     Le dernier mode utilisé est retenu. Une humeur choisie sur la
     page s'applique aux trois modes, le temps de la pop-up.
     ============================================================ */
  const MODES = [['roue', 'Roue'], ['trois', 'Trois idées'], ['surprise', 'Surprise']];

  function ouvrirTirage(opts) {
    opts = opts || {};
    let mode = opts.mode || Store.get('actMode', 'roue');
    if (!MODES.some((m) => m[0] === mode)) mode = 'roue';
    let mood = opts.mood || null;
    const etat = mood && global.Mood ? Mood.etat(mood) : null;
    if (!etat) mood = null;
    const sousTitre = etat
      ? 'Pour : ' + (COURT[mood] || etat.nom) + (Mood.estSociale(etat.molecule) ? '. Rien de solo ici.' : '.')
      : 'Selon l\'heure, la météo et tes goûts.';

    UI.openSheet(
      teteSheet('Trouve-moi une idée', sousTitre, ['#B4472C', '#E8804F'], 'cible') +
      '<div class="mbody">' +
        '<div class="seg full act-modes" role="tablist" aria-label="Façon de décider">' + MODES.map((m) =>
          '<button role="tab" data-mode="' + m[0] + '" class="' + (m[0] === mode ? 'on' : '') + '"' +
          ' aria-selected="' + (m[0] === mode) + '">' + m[1] + '</button>').join('') + '</div>' +
        (etat ? '<div data-moodban></div>' : '') +
        '<div data-zone></div>' +
      '</div>',
      { onMount: (sh) => {
        const zone = sh.querySelector('[data-zone]');
        const ban = sh.querySelector('[data-moodban]');
        if (ban) ban.innerHTML = moodBanner(mood);
        const dessiner = () => {
          sh.querySelectorAll('[data-mode]').forEach((b) => {
            const on = b.dataset.mode === mode;
            b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on));
          });
          if (mode === 'roue') modeRoue(zone, mood);
          else if (mode === 'trois') modeTrois(zone, mood);
          else modeSurprise(zone, mood);
        };
        sh.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => {
          if (b.dataset.mode === mode) return;
          mode = b.dataset.mode;
          Store.set('actMode', mode);
          UI.haptic('select');
          dessiner();
        });
        dessiner();
      } });
  }

  /* Mode Roue : les catégories du lieu en puces, puis la roue. */
  function modeRoue(zone, mood) {
    const p = prefs();
    const cats = mood ? [] : Array.from(new Set(pool({ ignoreCategory: true }).map((a) => a.category).filter(Boolean)));
    zone.innerHTML =
      (cats.length > 1 ? '<div class="chips act-cats">' +
        '<button class="chip ' + (p.category === 'all' ? 'on' : '') + '" data-cat="all">Tout</button>' +
        cats.map((c) => '<button class="chip ' + (p.category === c ? 'on' : '') + '" data-cat="' + UI.attr(c) + '">' + UI.esc(c) + '</button>').join('') +
        '</div>' : '') +
      '<div data-roul></div>';
    roul = Roulette.mount(zone.querySelector('[data-roul]'), {
      items: () => pool({ mood: mood }).map((a) => Object.assign({}, a, { label: a.nom, icon: iconFor(a) })),
      weight: (a) => weightOf(a),
      cta: 'TOURNER',
      emptyText: 'Aucune idée avec ces filtres',
      onResult: (a, box) => onResult(a, box, null, { mood: mood })
    });
    zone.querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => {
      UI.haptic('select');
      setPrefs({ category: b.dataset.cat });
      zone.querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('on', x === b));
      if (roul) roul.refresh();
      render();
    });
  }

  /* Mode Trois idées : on glisse, trois cartes arrivent ; on touche
     la sienne, ou la roue tranche entre les trois. */
  function modeTrois(zone, mood) {
    zone.innerHTML = glisseurHtml('trois', 'Glisse pour trois idées') + '<div data-trois></div>';
    const tirer = () => {
      const all = pool({ mood: mood });
      const out = zone.querySelector('[data-trois]');
      if (all.length < 3) {
        out.innerHTML = '<p class="act-vide">' + Icon('info', 15) + '<span>' + (localesEtat === 'load'
          ? 'Je regarde ce qu\'il y a autour de toi, une seconde…'
          : 'Pas assez d\'idées pour en proposer trois. Essaie la roue, ou retire un filtre.') + '</span></p>';
        return;
      }
      const picks = Roulette.pickMany(all, 3, { weight: weightOf, sharpness: 2 });
      UI.haptic('launch');
      out.innerHTML = '<div class="idees">' + picks.map(carteIdee).join('') + '</div>' +
        '<button class="btn block lg" style="margin-top:12px" data-wheel>' + Icon('dice', 17) + 'Laisser la roue décider</button>' +
        '<div data-result></div>';
      Photos.hydrate(out);
      const box = out.querySelector('[data-result]');
      const choisir = (i, why) => {
        out.querySelectorAll('[data-i]').forEach((b) => b.classList.toggle('choisie', +b.dataset.i === i));
        onResult(picks[i], box, why, { mood: mood });
        setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
      };
      out.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => { UI.haptic('select'); choisir(+b.dataset.i, 'tu l\'as choisie parmi trois'); });
      out.querySelector('[data-wheel]').onclick = async () => {
        const winner = Roulette.pick(picks, { weight: weightOf });
        const i = picks.indexOf(winner);
        const cartes = Array.from(out.querySelectorAll('[data-i]'));
        for (let k = 0; k < 7 + i; k++) {
          cartes.forEach((c, j) => c.classList.toggle('balaye', j === k % 3));
          UI.haptic('tick');
          await UI.sleep(90 + k * 18);
        }
        cartes.forEach((c) => c.classList.remove('balaye'));
        UI.haptic('success');
        choisir(i, 'la roue a tranché entre trois idées');
      };
    };
    brancherGlisseurs(zone, tirer);
  }

  /* Mode Surprise : aucun réglage. L'app regarde le moment, la
     météo et tes goûts, et révèle UNE idée. */
  function modeSurprise(zone, mood) {
    zone.innerHTML = glisseurHtml('surprise', 'Glisse pour être surpris') +
      '<div class="suspense hide" data-sus>' + Vis.html('surprise', { classe: 'bond' }) +
        '<p>Je regarde l\'heure, la météo et ce que tu aimes…</p></div>' +
      '<div data-result></div>';
    const box = zone.querySelector('[data-result]'), sus = zone.querySelector('[data-sus]');
    let dernier = null;
    const reveler = () => {
      const all = pool({ ignoreCategory: true, ignoreFav: true, mood: mood });
      if (!all.length) {
        box.innerHTML = '<p class="act-vide">' + Icon('info', 15) + '<span>' + (localesEtat === 'load'
          ? 'Je regarde ce qu\'il y a autour de toi, une seconde…' : 'Rien à proposer ici pour l\'instant.') + '</span></p>';
        return;
      }
      const tirer = () => Roulette.pick(all, { weight: weightOf, sharpness: 2.2 });
      let w = tirer(), essais = 0;
      while (w && dernier && w.id === dernier.id && all.length > 1 && essais++ < 6) w = tirer();
      dernier = w;
      const wx = ctx && ctx.weather;
      const bits = [];
      if (wx) bits.push(wx.text.toLowerCase() + ', ' + wx.temp + ' degrés');
      if (ctx) { bits.push(ctx.slot); if (ctx.weekend) bits.push('week-end'); }
      const free = global.Cal ? Cal.timeAvailable() : 0;
      if (free && free < 240) bits.push(UI.fmt.dur(free) + ' devant toi');
      UI.haptic('launch');
      box.innerHTML = '';
      sus.classList.remove('hide');
      setTimeout(() => {
        if (!sus.isConnected) return;
        sus.classList.add('hide');
        onResult(w, box, bits.join(', '), { mood: mood });
      }, 900);
    };
    brancherGlisseurs(zone, reveler);
  }

  /* Ajouter : une activité ou une adresse, en deux grandes cartes.
     Dessous, ce qu'on a déjà ajouté, modifiable d'une touche. */
  function ouvrirAjout() {
    const mine = Store.all('activities').filter((a) => a.source !== 'seed');
    const places = Store.all('places').length;
    const porte = (k, slug, titre, sous) =>
      '<button class="porte2" data-n="' + k + '">' +
        '<span class="p2vis">' + Vis.html(slug) + '</span>' +
        '<span class="p2tx"><b>' + titre + '</b><small>' + sous + '</small></span>' +
      '</button>';
    UI.openSheet(
      teteSheet('Ajouter', 'Qu\'est-ce que tu veux enregistrer ?', ['#1F6E5A', '#3FAF8A'], 'etoile') +
      '<div class="mbody"><div class="portes2">' +
        porte('activite', 'activite', 'Une activité', mine.length + ' à toi') +
        porte('lieu', 'lieu', 'Une adresse', places + ' enregistrée' + (places > 1 ? 's' : '')) +
      '</div>' +
      (mine.length ? '<h4 class="ftitre">Mes activités</h4><div class="idees">' +
        mine.map((a, i) => carteIdee(a, i)).join('') + '</div>' : '') +
      '</div>',
      { onMount: (sh) => {
        Photos.hydrate(sh);
        sh.querySelector('[data-n="activite"]').onclick = () => addActivity();
        sh.querySelector('[data-n="lieu"]').onclick = () => { UI.closeSheet(); managePlaces(); };
        sh.querySelectorAll('.idees [data-i]').forEach((b) => b.onclick = () => addActivity(mine[+b.dataset.i]));
      } });
  }

  /* Les reglages de la page : trois interrupteurs, et rien de
     tout ca n'a besoin d'etre visible en permanence. */
  function ouvrirReglages() {
    const p = prefs();
    const ligne = (k, nom, sub, on) =>
      '<button class="rowitem" data-toggle="' + k + '">' +
      '<span class="ic">' + Icon(k === 'favOnly' ? 'star' : (k === 'events' ? 'calendar' : 'clock'), 17) + '</span>' +
      '<span class="tx"><b>' + UI.esc(nom) + '</b><small>' + UI.esc(sub) + '</small></span>' +
      '<span class="switch ' + (on ? 'on' : '') + '"></span></button>';
    UI.openSheet(
      teteSheet('Réglages du tirage', 'Ce qui entre dans le tirage.', ['#4A5464', '#8492A6'], 'roue') +
      '<div class="mbody"><div class="list">' +
        ligne('favOnly', 'Mes favoris seulement', 'Ignore tout le reste', p.favOnly) +
        ligne('avoidRecent', 'Éviter ce qui vient de sortir', 'Sur les ' + JOURS_RECENTS + ' derniers jours', p.avoidRecent) +
        ligne('events', 'Événements du moment', 'Concerts, marchés, expositions', p.events) +
      '</div>' +
      '<div id="evOut">' + eventsBlock() + '</div>' +
      '</div>',
      { onMount: (sh) => {
        /* La liste des événements se redessine quand la recherche se
           termine, et ses boutons sont branchés à chaque fois. */
        const majEvents = () => {
          const out = sh.querySelector('#evOut');
          if (!out || !out.isConnected) return;
          out.innerHTML = eventsBlock();
          const ref = out.querySelector('[data-act="refreshEvents"]');
          if (ref) ref.onclick = () => {
            UI.haptic('tap');
            Events.clearCache(ctx.place.name);
            events = [];
            const pr = loadEvents();
            majEvents();
            pr.then(majEvents);
          };
          out.querySelectorAll('[data-ev]').forEach((b) => b.onclick = () => {
            const ev = events.find((e) => e.id === b.dataset.ev);
            if (ev) ouvrirEvenement(ev);
          });
        };
        majEvents();
        if (prefs().events && eventsLoading) eventsPromesse.then(majEvents);
        sh.querySelectorAll('[data-toggle]').forEach((b) => b.onclick = () => {
          const k = b.dataset.toggle, next = !prefs()[k];
          setPrefs({ [k]: next });
          UI.haptic('toggle');
          b.querySelector('.switch').classList.toggle('on', next);
          if (k === 'events') {
            const pr = next && !events.length ? loadEvents() : null;
            majEvents();
            if (pr) pr.then(majEvents);
          }
          render();
        });
      } });
  }

  /* Un événement de la liste : sa carte résultat, avec Voir sur la
     carte et Planifier, dans sa propre pop-up. Ce n'est pas un
     tirage : rien n'est noté dans l'historique. */
  function ouvrirEvenement(ev) {
    UI.openSheet(
      teteSheet(ev.nom, Events.label(ev), ['#4A5464', '#8492A6'], 'etoile') +
      '<div class="mbody"><div data-result></div></div>',
      { onMount: (sh) => {
        const box = sh.querySelector('[data-result]');
        onResult(ev, box, null, { pasDeLog: true });
      } });
  }

  /* En-tete commune a toutes les pop-up : un aplat colore, une
     illustration, un titre. Le contenu commence juste dessous,
     sans blanc entre les deux. */
  function teteSheet(titre, sous, g, art) {
    return '<div class="mtete" style="--t1:' + g[0] + ';--t2:' + g[1] + '">' +
      (art && global.Anime ? '<span class="ill">' + Anime.art(art, 46) + '</span>' : '') +
      '<h2>' + UI.esc(titre) + '</h2>' +
      (sous ? '<p>' + UI.esc(sous) + '</p>' : '') + '</div>';
  }

  /* ============================================================
     L'en-tête : une pastille Lieu + rayon (la même que Ville et
     Aujourd'hui), la météo du moment, le menu ⋯, puis la question
     en grand.
     ============================================================ */
  const QUAND = { matin: 'ce matin', midi: 'ce midi', 'après-midi': 'cet après-midi', soiree: 'ce soir', nuit: 'cette nuit' };
  function headerBlock() {
    const wx = ctx && ctx.weather;
    const quand = QUAND[UI.day.slot()] || "aujourd'hui";
    return '<div class="section tete-act">' +
      '<div class="act-barre">' +
        '<button class="chip act-lieu" data-place aria-label="' + UI.attr('Lieu : ' + nomLieu() + ', rayon ' + rayon() + ' km. Changer') + '">' +
          Icon('pin', 15) + '<span class="act-ville">' + UI.esc(nomLieu()) + '</span>' +
          '<span class="act-rayon">' + rayon() + ' km</span>' + Icon('next', 13) + '</button>' +
        (wx ? '<span class="chip act-meteo">' + Icon(wx.icon, 15) + wx.temp + '°</span>' : '') +
        '<button class="tbtn act-plus" data-act="menu" aria-label="Plus d\'actions">' + DOTS + '</button>' +
      '</div>' +
      '<h1>On fait quoi<br>' + UI.esc(quand) + '&nbsp;?</h1>' +
    '</div>';
  }

  /* Le bandeau qui explique la règle. C'est lui qui fait la
     différence entre un filtre et un vrai conseil. */
  function moodBanner(mood) {
    const e = Mood.etat(mood);
    if (!e) return '';
    const mol = Mood.molecule(e.molecule);
    const sociale = Mood.estSociale(e.molecule);
    const jours = Mood.joursSansLien();
    /* Une seule carte, courte : ce que l'humeur demande, et la règle
       sociale quand elle s'applique. Le détail scientifique reste
       dans Progression. */
    return '<div class="panel act-moodban" style="--mc:' + UI.attr(mol.teinte) + '">' +
      '<span class="pt">' + Icon(sociale ? 'users' : mol.icon, 16) + '</span>' +
      '<div><b>' + UI.esc(e.sub) + '</b>' +
      '<p>' + UI.esc(sociale
        ? 'Rien de solo ici : cette tasse ne se remplit qu\'avec quelqu\'un d\'autre.' +
          (jours != null && jours >= 3 ? ' Ça fait ' + jours + ' jours.' : '')
        : e.phrase) + '</p></div>' +
      '</div>';
  }

  function eventsBlock() {
    if (!prefs().events) return '';
    if (eventsLoading) return '<div class="section"><div class="panel">' + UI.thinking('Recherche des événements…') + '</div></div>';
    const up = Events.soon(events, 10);
    if (!up.length) {
      return '<div class="section"><div class="banner">' + Icon('calendar', 18) +
        '<span>Rien d\'annoncé ' + UI.esc(prep(nomLieu())) + ' ces jours-ci.</span></div></div>';
    }
    return '<div class="section"><div class="sechead"><h2 style="font-size:16px">En ce moment</h2>' +
      '<button data-act="refreshEvents">Actualiser</button></div>' +
      '<div class="list">' + up.slice(0, 6).map((e) =>
        '<button class="rowitem" data-ev="' + UI.attr(e.id) + '">' +
        '<span class="ic">' + Icon(evIcon(e.type), 17) + '</span>' +
        '<span class="tx"><b>' + UI.esc(e.nom) + '</b><small>' + UI.esc(Events.label(e)) +
        (e.lieu ? ' · ' + UI.esc(e.lieu) : '') + (e.fiable ? '' : ' · à vérifier') + '</small></span>' +
        '<span class="rt">' + Icon('next', 15) + '</span></button>').join('') + '</div></div>';
  }
  const evIcon = (t) => ({ concert: 'sparkle', festival: 'sparkle', marche: 'bag', exposition: 'book',
    spectacle: 'film', sport: 'activity', animation: 'users', saisonnier: 'sun' })[t] || 'calendar';


  function agendaBlock() {
    if (!global.Cal) return '';
    const list = Cal.dayEvents();
    const free = Cal.timeAvailable();
    if (!list.length) return '';
    return '<div class="section"><div class="banner">' + Icon('clock', 18) +
      '<span><b>' + list.length + ' chose' + (list.length > 1 ? 's' : '') + ' de prévu aujourd\'hui.</b> ' +
      (free ? 'Il te reste environ ' + UI.fmt.dur(free) + ' de libre, et les propositions en tiennent compte.' :
        'La journée est pleine : les propositions restent courtes.') + '</span></div></div>';
  }



  function iconFor(a) {
    if (a.isEvent) return evIcon(a.type);
    if (a.isMood && a.avecQuelquun) return 'users';
    const m = { bar: 'glass', cafe: 'coffee', restaurant: 'fork', brunch: 'fork', glacier: 'apple',
      musee: 'book', galerie: 'book', exposition: 'book', monument: 'pin', cinema: 'film',
      plage: 'sun', promenade: 'map', randonnee: 'map', velo: 'activity', vtt: 'activity',
      ski: 'activity', spa: 'water', shopping: 'bag', karting: 'dice', bowling: 'dice', escape: 'dice' };
    return m[a.kind] || 'activity';
  }

  /* « Éviter ce qui vient de sortir » : ce que la roue a déjà
     proposé (tirage) et ce qui a vraiment été fait (activite), sur la
     même fenêtre que le libellé du réglage. */
  const JOURS_RECENTS = 14;
  function recentsActivites() {
    const out = Reco.recentMap('activite', JOURS_RECENTS);
    const tires = Reco.recentMap('tirage', JOURS_RECENTS);
    Object.keys(tires).forEach((id) => { if (!out[id] || tires[id] > out[id]) out[id] = tires[id]; });
    return out;
  }
  /* Les lieux récents : ceux des tirages et ceux des sorties faites
     (le `venueId` de « activite »). L'ancienne famille
     « etablissement » n'a jamais été écrite : on ne la lit plus. */
  function recentsLieux() {
    const out = {};
    const cut = Date.now() - JOURS_RECENTS * 86400e3;
    Store.history('activite', 200).concat(Store.history('tirage', 400)).forEach((h) => {
      const id = h.payload && h.payload.venueId;
      if (id && h.at >= cut && (!out[id] || h.at > out[id])) out[id] = h.at;
    });
    return out;
  }

  function weightOf(a) {
    const p = prefs();
    if (a.isMood && global.Mood) return Mood.weight(a, ctx);
    const copy = Object.assign({}, a);
    Reco.scorePlace(copy, ctx, {
      favIds: new Set(Store.all('activities').filter((x) => Store.isFav('activity', x.id)).map((x) => x.id)),
      recent: p.avoidRecent ? recentsActivites() : {},
      recentMot: 'proposé'
    });
    /* Un événement qui a lieu aujourd'hui mérite d'être poussé. */
    if (a.isEvent) {
      copy._score *= a.debut === UI.day.today() ? 1.7 : 1.25;
      if (!a.fiable) copy._score *= 0.6;
      copy._why = (copy._why || []).concat([Events.label(a).toLowerCase()]);
    }
    a._why = copy._why; a._score = copy._score;
    return copy._score;
  }

  /* ============================================================
     Résultat
     ============================================================ */
  /* Un tirage n'est pas une sortie. On le note sous « tirage »
     (ce que la roue a proposé), une seule fois, avec l'établissement
     quand il y en a un. L'historique « activite », qui nourrit
     l'équilibre des humeurs et l'alerte « jours sans voir
     personne », est réservé à ce qui a vraiment été fait. */
  function noterTirage(a, venue) {
    Store.log('tirage', {
      id: a.id, label: a.nom, kind: a.kind, category: a.category,
      venueId: venue ? venue.id : undefined, venue: venue ? venue.nom : undefined
    });
  }

  async function onResult(a, box, why, opts) {
    opts = opts || {};
    const loguer = !opts.pasDeLog;
    if (loguer && global.Game) Game.award('roulette', 5);
    if (loguer && a.isMood && global.Mood && opts.mood) Mood.log(opts.mood, a);

    box.innerHTML = resultCard(a, null, true, why);
    bindResult(box, a, null, opts);
    Photos.hydrate(box);
    const sansLieu = () => {
      const s = box.querySelector('[data-venue]'); if (s) s.innerHTML = '';
      if (loguer) noterTirage(a, null);
    };
    if (a.isEvent) return sansLieu();

    /* Une source d'humeur qui ne se rattache à aucun lieu (un câlin,
       une douche froide, un appel) n'a pas d'établissement à
       chercher. Aller interroger l'IA là-dessus serait absurde. */
    if (a.isMood && !needsVenue(a.kind)) return sansLieu();

    const p = prefs();
    if (p.source === 'mine') return sansLieu();
    /* Les adresses gardées autrefois portaient les coordonnées du
       centre-ville, pas les leurs : on les oublie pour que la carte
       cherche la vraie adresse et qu'aucune distance fausse
       (« 0 m ») ne s'affiche. */
    const pl = (ctx && ctx.place) || {};
    const local = Store.all('places').filter((x) => x.kind === a.kind && (!x.city || x.city === p.city))
      .map((x) => (x.lat === pl.lat && x.lon === pl.lon) ? Object.assign({}, x, { lat: undefined, lon: undefined }) : x);
    let candidates = local;

    if (AI.available() && needsVenue(a.kind)) {
      const spin = box.querySelector('[data-venue]');
      if (spin) spin.innerHTML = UI.thinking('Recherche des adresses…');
      try { candidates = local.concat(await findVenues(a)); }
      catch (e) {
        const s2 = box.querySelector('[data-venue]');
        if (s2) s2.innerHTML = '<p class="muted" style="font-size:12.5px">' + UI.esc(AI.humanError(e)) + '</p>';
        if (loguer) noterTirage(a, null);
        return;
      }
    }
    const avant = candidates.length;
    candidates = candidates.filter(dansBudget);
    if (!candidates.length) {
      const s = box.querySelector('[data-venue]');
      if (s) s.innerHTML = avant ? '<p class="muted" style="font-size:12.5px">Aucune adresse connue dans ton budget ' + '€'.repeat(budget()) + ' pour ça.</p>' : '';
      if (loguer) noterTirage(a, null);
      return;
    }

    const ranked = Reco.rank(candidates, ctx, {
      favIds: new Set(Store.all('places').filter((x) => Store.isFav('place', x.id)).map((x) => x.id)),
      recent: p.avoidRecent ? recentsLieux() : {},
      recentMot: 'proposé'
    });
    const venue = Roulette.pick(ranked, { weight: (x) => x._score, sharpness: 1.9 });
    if (!box.isConnected) { if (loguer) noterTirage(a, venue); return; }
    box.innerHTML = resultCard(a, Object.assign(venue, { _pool: ranked.length }), false, why);
    bindResult(box, a, venue, opts);
    Photos.hydrate(box);
    if (loguer) noterTirage(a, venue);
  }

  const VENUE_KINDS = new Set(['bar', 'cafe', 'restaurant', 'brunch', 'glacier', 'musee', 'galerie', 'exposition', 'cinema', 'bowling', 'karting', 'escape', 'spa', 'golf', 'shopping', 'marche', 'equitation', 'tennis']);
  const needsVenue = (k) => VENUE_KINDS.has(k);

  /* Un aplat par famille d'activite : le regard associe une
     couleur a un type avant de lire le titre. */
  const TEINTES = {
    _defaut:    ['#2C5F8A', '#16344B'],
    restaurant: ['#B4622A', '#5C2C13'],
    bar:        ['#7B2D56', '#3B1630'],
    cafe:       ['#00643C', '#0B4A31'],
    brunch:     ['#C07A2A', '#5E3712'],
    glacier:    ['#C9457B', '#5E1839'],
    apero:      ['#8A3E6B', '#3F1730'],
    cinema:     ['#3B3690', '#1A1750'],
    musee:      ['#5B3E96', '#251A45'],
    galerie:    ['#5B3E96', '#251A45'],
    exposition: ['#5B3E96', '#251A45'],
    spa:        ['#2F8B84', '#12403C'],
    randonnee:  ['#3B7A3E', '#173418'],
    marche:     ['#3B7A3E', '#173418'],
    sport:      ['#B4402E', '#511710'],
    tennis:     ['#B4402E', '#511710'],
    golf:       ['#3B7A3E', '#173418'],
    bowling:    ['#1B6C7A', '#0A3038'],
    karting:    ['#1B6C7A', '#0A3038'],
    escape:     ['#1B6C7A', '#0A3038'],
    shopping:   ['#A9713C', '#4B2F14'],
    equitation: ['#8A6A3E', '#3D2D16']
  };

  const POUCE = (bas) => '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' +
    (bas ? ' style="transform:rotate(180deg)"' : '') + '><path d="M7 10v11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h3Z"/><path d="M7 10l4-7a2.5 2.5 0 0 1 3 2.6L13.5 9H19a2 2 0 0 1 2 2.3l-1.3 7.6A2.5 2.5 0 0 1 17.2 21H7"/></svg>';

  function resultCard(a, venue, loading, extraWhy) {
    const title = venue ? venue.nom : a.nom;
    const kicker = venue ? a.nom : (a.isEvent ? Events.label(a) : a.category);
    /* La valeur (note ou prix) s'affiche en grand dans la tête de
       carte et la catégorie en surtitre : la ligne de méta ne les
       répète pas. */
    const meta = [];
    if (venue) {
      if (venue.reviews) meta.push(UI.fmt.n(venue.reviews) + ' avis');
      if (venue._distance != null) meta.push(UI.fmt.km(venue._distance));
      if (venue.price) meta.push('€'.repeat(venue.price));
      if (venue.hours) meta.push(venue.hours);
      if (venue._pool > 1) meta.push('choisi parmi ' + venue._pool);
    } else {
      if (a.lieu) meta.push(a.lieu);
      if (a.isMood && a.avecQuelquun) meta.push(a.social === 'groupe' ? 'à plusieurs' : 'à deux');
      meta.push(UI.fmt.dur(a.minutes || Cal.durationOf(a)));
    }
    const why = Reco.why(venue || a, ctx, extraWhy);
    const isFav = venue ? Store.isFav('place', venue.id) : Store.isFav('activity', a.id);

    /* La tete de carte reprend le modele des maquettes : un aplat
       colore, le surtitre, le nom en grand et la valeur a droite.
       Le detail continue en dessous, sur fond clair. */
    const teinte = TEINTES[a.kind] || TEINTES._defaut;
    const valeur = venue && venue.rating ? String(venue.rating).replace('.', ',') + ' ★'
                 : (a.price != null ? (a.price === 0 ? 'Gratuit' : '€'.repeat(a.price)) : '');

    return '<div class="result">' +
      '<div class="rtete avecvis" style="--g1:' + teinte[0] + ';--g2:' + teinte[1] + '">' +
        '<span class="rvis">' + visuel(venue ? Object.assign({}, a, { photo: venue.photo, photoUrl: venue.photoUrl }) : a) + '</span>' +
        '<div class="sur">' + UI.esc(kicker) + '</div>' +
        '<div class="titreligne"><h3>' + UI.esc(title) + '</h3>' +
        (valeur ? '<span class="valeur">' + UI.esc(valeur) + '</span>' : '') + '</div>' +
      '</div>' +
      '<div class="rbody">' +
      (venue && venue.pitch ? '<p class="muted" style="font-size:13.5px;margin-top:6px">' + UI.esc(venue.pitch) + '</p>' : '') +
      (a.description && !(venue && venue.pitch) ? '<p class="muted" style="font-size:13.5px;margin-top:6px">' + UI.esc(a.description) + '</p>' : '') +
      (meta.length ? '<div class="rmeta">' + meta.map((m) => '<span>' + UI.esc(m) + '</span>').join('') + '</div>' : '') +
      (a.isEvent && a.source ? '<p class="muted" style="font-size:11.5px;margin-top:8px">Source : ' + UI.esc(a.source) + '</p>' : '') +
      (a.isEvent && !a.fiable ? '<div class="warn" style="margin-top:10px">Date et lieu à vérifier avant de te déplacer.</div>' : '') +
      (a.isMood && a.note ? '<div class="rwhy">' + UI.esc(a.note) + '</div>' : '') +
      /* avecQuelquun vaut déjà « social » pour les activités locales
         (mood.js) : un café pour « Sans énergie » n'avertit pas. Une
         source dédiée duo ou groupe avertit toujours, avec un mot plus
         doux quand la tasse visée peut se remplir seul. */
      (a.isMood && a.avecQuelquun
        ? '<div class="warn" style="margin-top:10px">' + (global.Mood && Mood.estSociale(a.molecule)
            ? 'Celle-là ne marche qu\'à plusieurs. Seul, elle ne t\'apportera rien.'
            : 'Celle-là se fait avec quelqu\'un d\'autre.') + '</div>'
        : '') +
      (why ? '<div class="rwhy"><b>Pourquoi ? </b>' + UI.esc(why) + '</div>' : '') +
      '<div data-venue>' + (loading && !a.isEvent && needsVenue(a.kind) && AI.available() ? UI.thinking('Recherche des adresses…') : '') + '</div>' +
      /* Une action principale, « On y va », qui note une vraie sortie.
         À côté, la carte, le favori et « Garder ». Dessous, en
         discret : planifier, avec qui, et l'avis qui apprend. */
      '<div class="ract">' +
        '<button class="btn primary grow lg" data-y>' + Icon('check', 17) + 'On y va</button>' +
        (venue || a.lieu ? '<button class="btn lg" data-maps aria-label="Voir sur la carte">' + Icon('location', 17) + '</button>' : '') +
        '<button class="btn lg" data-fav aria-label="Favori"><span class="etoile' + (isFav ? ' on' : '') + '">' + Icon('star', 17) + '</span></button>' +
        (venue ? '<button class="btn lg" data-save aria-label="Garder dans mes adresses">' + Icon('plus', 17) + '</button>' : '') +
      '</div>' +
      '<div class="act-second">' +
        '<button class="btn sm ghost" data-cal>' + Icon('calendar', 15) + 'Planifier</button>' +
        '<button class="btn sm ghost" data-who>' + Icon('users', 15) + 'Avec qui ?</button>' +
        '<span class="grow"></span>' +
        '<button class="btn sm ghost act-pouce" data-like="1" aria-label="Bon choix" title="Bon choix">' + POUCE(false) + '</button>' +
        '<button class="btn sm ghost act-pouce" data-like="0" aria-label="Pas envie" title="Pas envie">' + POUCE(true) + '</button>' +
      '</div>' +
      '</div></div>';
  }

  function bindResult(box, a, venue, opts) {
    opts = opts || {};
    const q = (s) => box.querySelector(s);
    const target = venue || a;
    if (q('[data-maps]')) q('[data-maps]').onclick = () => openMaps(venue || { nom: a.nom, adresse: a.lieu });
    if (q('[data-fav]')) q('[data-fav]').onclick = (e) => {
      const on = Store.toggleFav(venue ? 'place' : 'activity', target.id);
      UI.haptic('toggle'); UI.toast(on ? 'Ajouté aux favoris' : 'Retiré');
      e.currentTarget.innerHTML = '<span class="etoile' + (on ? ' on' : '') + '">' + Icon('star', 17) + '</span>';
    };
    if (q('[data-y]')) q('[data-y]').onclick = (e) => onYVa(e.currentTarget, a, venue, opts);
    if (q('[data-cal]')) q('[data-cal]').onclick = () => {
      const slotFree = Cal.freeSlot(a.isEvent ? a.debut : UI.day.today(), Cal.durationOf(a));
      Cal.add({
        title: (venue ? venue.nom : a.nom),
        location: venue ? (venue.adresse || nomLieu()) : (a.lieu || nomLieu()),
        description: a.isEvent ? a.description : a.nom,
        kind: 'activite',
        sous: a.kind || null,
        ref: { mod: 'activities', id: a.id },
        minutes: Cal.durationOf(a),
        date: a.isEvent ? a.debut : UI.day.today(),
        time: slotFree ? String(slotFree.getHours()).padStart(2, '0') + ':' + String(slotFree.getMinutes()).padStart(2, '0') : null
      });
    };
    if (q('[data-who]')) q('[data-who]').onclick = () => avecQui(a);
    if (q('[data-save]')) q('[data-save]').onclick = () => {
      if (Store.find('places', venue.id)) { UI.toast('Déjà enregistré'); return; }
      Store.add('places', Object.assign({}, venue, { id: venue.id, city: prefs().city, source: 'ai-kept' }));
      UI.toast('Ajouté à mes adresses'); if (root && root.isConnected) render();
    };
    box.querySelectorAll('[data-like]').forEach((b) => b.onclick = () => {
      Reco.learn(target, b.dataset.like === '1');
      UI.haptic(b.dataset.like === '1' ? 'success' : 'tap');
      UI.toast(b.dataset.like === '1' ? 'Noté : plus d\'idées comme ça' : 'Noté : on en proposera moins');
      box.querySelectorAll('[data-like]').forEach((x) => x.classList.toggle('on', x === b));
    });
  }

  /* « On y va » : la différence entre un tirage et une sortie.
     Un tirage est noté sous « tirage » (il sert seulement à varier).
     Une sortie, elle, est un moment vécu : elle entre dans
     l'historique comme « fait », et, pour une humeur, dans
     l'équilibre des tasses (Mood.logFait), ce qui remet à zéro
     l'alerte « jours sans voir personne » quand c'était à plusieurs.
     Une humeur n'est notée qu'une fois, sous « humeur » : la noter
     aussi sous « activite » la compterait deux fois. */
  function onYVa(btn, a, venue, opts) {
    if (btn.dataset.fait) return;
    const parHumeur = !!(a.isMood && opts.mood && global.Mood && Mood.etat(opts.mood));
    /* Une idée planifiée aujourd'hui avec un proche (« Avec qui ? ») :
       la sortie lui est rattachée (sa fiche, la tasse sociale). */
    const person = personnePlanifiee(a);
    if (parHumeur) Mood.logFait(opts.mood, a);
    else {
      const p = {
        id: a.id, label: a.nom, kind: a.kind, category: a.category, fait: true,
        venueId: venue ? venue.id : undefined, venue: venue ? venue.nom : undefined
      };
      if (person) p.person = person;
      Store.log('activite', p);
    }
    const entree = Store.history(parHumeur ? 'humeur' : 'activite', 1)[0];
    if (global.Game) Game.award('sortie', 10);
    btn.dataset.fait = '1';
    btn.classList.add('fait');
    btn.innerHTML = Icon('check', 17) + 'C\'est noté';
    UI.haptic('success');
    if (root && root.isConnected) render();
    const annuler = () => {
      if (entree) Store.del('history', entree.id);
      delete btn.dataset.fait;
      btn.classList.remove('fait');
      btn.innerHTML = Icon('check', 17) + 'On y va';
      if (root && root.isConnected) render();
    };
    /* C11 : au restaurant, au bar, au café… une fois le filet
       « Annuler » écoulé, le toast devient « Noter le repas ? ». Rien
       n'est écrit sans validation dans la feuille d'Alimentation. */
    const repas = KINDS_REPAS.has(a.kind) && global.Food && typeof Food.noterDehors === 'function';
    UI.toast('Notée dans ton historique', 0, { label: 'Annuler', fn: annuler, expire: !repas ? null : () => {
      setTimeout(() => {
        const t = document.getElementById('toast');
        if (!btn.dataset.fait || (t && t.classList.contains('on'))) return;
        UI.toast('Noter le repas ?', 6000, { label: 'Noter', fn: () => {
          try { Food.noterDehors({ nom: venue ? venue.nom : a.nom, kind: a.kind, venue: venue ? venue.nom : null }); }
          catch (e) { console.warn(e); }
        } });
      }, 60);
    } });
  }
  const KINDS_REPAS = new Set(['restaurant', 'brunch', 'bar', 'cafe', 'glacier', 'apero']);

  /* L'id du proche avec qui cette idée est planifiée aujourd'hui
     (événement d'agenda posé par « Avec qui ? »), sinon null. */
  function personnePlanifiee(a) {
    const today = UI.day.today();
    const ev = Store.all('calendarEvents').find((e) => e.person && e.ref && e.ref.mod === 'activities' &&
      String(e.ref.id) === String(a.id) && UI.day.key(e.at) === today);
    return ev ? ev.person : null;
  }

  /* « Avec qui ? », l'étape qui manque à toutes les applications de
     ce genre. Choisir l'activité ne sert à rien si on ne va pas
     jusqu'à décider avec quelle personne, et quand. */
  function avecQui(a) {
    const gens = global.Mood ? Mood.gens() : [];
    const duree = a.minutes || Cal.durationOf(a);

    const planifier = (nom, personId) => {
      const slot = Cal.freeSlot(UI.day.today(), duree, 11, 22) ||
                   Cal.freeSlot(UI.day.add(UI.day.today(), 1), duree, 11, 22);
      const quand = slot || new Date();
      UI.closeSheet();
      Cal.add({
        title: a.nom + (nom ? ' avec ' + nom : ''),
        description: a.molecule && global.Mood && Mood.molecule(a.molecule)
          ? 'Proposé pour nourrir : ' + (Mood.molecule(a.molecule).court || Mood.molecule(a.molecule).nom)
          : a.nom,
        kind: 'activite', minutes: duree,
        sous: a.kind || null,
        person: personId || null,
        ref: { mod: 'activities', id: a.id },
        date: UI.day.key(quand),
        time: String(quand.getHours()).padStart(2, '0') + ':' + String(quand.getMinutes()).padStart(2, '0')
      });
    };

    UI.openSheet(
      '<div class="mbody" style="padding-top:6px">' +
        '<h2 style="font-size:22px;margin-bottom:4px">Avec qui ?</h2>' +
        '<p class="secdesc">' + UI.esc(a.nom) + ', ' + UI.fmt.dur(duree) + '. ' +
        'Poser un nom et une heure, c\'est ce qui fait la différence entre une bonne intention et un moment réel.</p>' +
        (gens.length
          ? '<div class="list">' + gens.map((g) =>
              '<button class="rowitem" data-p="' + UI.attr(g.nom) + '" data-pid="' + UI.attr(g.id) + '">' +
              '<span class="ic">' + Icon('user', 17) + '</span>' +
              '<span class="tx"><b>' + UI.esc(g.nom) + '</b>' +
              (g.relation ? '<small>' + UI.esc(g.relation) + '</small>' : '') + '</span>' +
              '<span class="rt">' + Icon('calendar', 15) + '</span></button>').join('') + '</div>'
          : '<div class="banner">' + Icon('info', 18) +
            '<span>Aucune personne enregistrée. Ajoute-en une, elle servira aussi aux cadeaux.</span></div>') +
        '<div class="btnrow" style="margin-top:14px">' +
          '<button class="btn primary grow" data-new>' + Icon('plus', 16) + 'Quelqu\'un d\'autre</button>' +
          '<button class="btn" data-skip>' + Icon('calendar', 16) + 'Planifier sans nom</button>' +
        '</div>' +
      '</div>',
      { onMount: (s) => {
        s.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => planifier(b.dataset.p, b.dataset.pid));
        s.querySelector('[data-skip]').onclick = () => planifier(null);
        s.querySelector('[data-new]').onclick = async () => {
          const r = await UI.promptSheet('Avec qui ?', [
            { name: 'nom', label: 'Prénom' },
            { name: 'relation', label: 'Relation', placeholder: 'pote, frère, copine…' }
          ], 'Planifier');
          if (!r || !r.nom) return;
          const p = Store.add('people', { nom: r.nom, relation: r.relation });
          planifier(r.nom, p && p.id);
        };
      } }
    );
  }

  /* On ne quitte plus l'application d'un coup : la fiche du lieu
     s'ouvre en pop-up avec sa carte, et c'est de la qu'on decide
     d'aller dans Plans ou dans Google Maps. */
  function openMaps(v) {
    if (!v) return;
    if (!global.MapPick || !MapPick.fiche) {
      const q = encodeURIComponent((v.nom || '') + ' ' + (v.adresse || nomLieu()));
      window.open('https://maps.apple.com/?q=' + q, '_blank', 'noopener');
      return;
    }
    MapPick.fiche({
      nom: v.nom, adresse: v.adresse || '', ville: nomLieu(),
      lat: v.lat, lon: v.lon, rating: v.rating, reviews: v.reviews,
      price: v.price, hours: v.hours, pitch: v.pitch,
      distance: v._distance, categorie: v.categorie || v.kind || ''
    });
  }

  /* ============================================================
     Les visuels des idées
     ============================================================ */

  /* Le visuel d'une activité : la photo qu'on lui a donnée, sinon
     l'image de son type, sinon celle de sa catégorie. */
  function visuel(a, classe) {
    if (a && (a.photo || a.photoUrl)) {
      return '<span class="vis3d photo' + (classe ? ' ' + classe : '') + '">' + Photos.img(a, 'photo') + '</span>';
    }
    return Vis.html(Vis.activite(a), { classe: classe });
  }

  /* Une carte d'idée : l'objet détouré à gauche, le texte à droite. */
  function carteIdee(a, i) {
    const sous = [a.isEvent ? Events.label(a) : a.category, UI.fmt.dur(a.minutes || Cal.durationOf(a)),
      a.price ? '€'.repeat(a.price) : (a.price === 0 ? 'Gratuit' : ''), a.distance != null ? UI.fmt.km(a.distance) : '']
      .filter(Boolean).join(' · ');
    return '<button class="idee" data-i="' + i + '">' +
      '<span class="idvis">' + visuel(a) + '</span>' +
      '<span class="idtx"><b>' + UI.esc(a.nom) + '</b><small>' + UI.esc(sous) + '</small>' +
      (a.description ? '<i>' + UI.esc(a.description) + '</i>' : '') + '</span>' +
      '<span class="idgo">' + Icon('next', 16) + '</span></button>';
  }

  /* ============================================================
     Recherche d'établissements par IA
     ============================================================ */
  const VENUE_SCHEMA = AI.T.obj({
    etablissements: AI.T.arr(AI.T.obj({
      nom: AI.T.str('Nom exact'),
      adresse: AI.T.str('Adresse ou rue'),
      note: AI.T.num('Note sur 5, 0 si inconnue'),
      avis: AI.T.int('Nombre d avis approximatif, 0 si inconnu'),
      prix: AI.T.int('1 à 4'),
      pitch: AI.T.str('Une phrase, ce qui le distingue'),
      horaires: AI.T.str('Horaires connus, vide sinon')
    }))
  });

  async function findVenues(a) {
    const p = prefs();
    const res = await AI.json(
      "Liste des établissements réels de type « " + a.nom + " » " + prep(nomLieu()) + ".\n" +
      Ctx.describe(ctx) + "\n\n" +
      "Règles strictes :\n" +
      "- uniquement des lieux qui existent vraiment et que tu connais ;\n" +
      "- si tu n'es pas sûr d'un établissement, ne l'invente pas, renvoie moins de résultats ;\n" +
      "- mets 0 pour la note et le nombre d'avis quand tu ne les connais pas plutôt que de deviner ;\n" +
      "- budget maximum : " + '€'.repeat(budget()) + " sur €€€€, rien de plus cher ;\n" +
      "- huit résultats maximum.",
      VENUE_SCHEMA, { ttl: 3 * 86400e3, temperature: 0.4 });

    return (res.etablissements || []).map((v) => ({
      id: 'ai-' + a.kind + '-' + slug(v.nom),
      nom: v.nom, adresse: v.adresse, kind: a.kind, category: a.category,
      rating: v.note > 0 ? v.note : null, reviews: v.avis > 0 ? v.avis : null,
      price: v.prix || null, pitch: v.pitch, hours: v.horaires || '',
      /* Pas de coordonnées : l'IA ne les connaît pas, et celles du
         centre-ville donnaient « 0 m » et une épingle au mauvais
         endroit. La fiche carte géocode l'adresse elle-même. */
      city: p.city, source: 'ai'
    }));
  }

  /* ============================================================
     Interactions
     ============================================================ */
  function bind() {
    root.querySelectorAll('[data-budget]').forEach((b) => b.onclick = () => {
      Store.set('budget', +b.dataset.budget);
      if (ctx) ctx.budget = +b.dataset.budget;
      UI.haptic('select');
      /* Le budget filtre le vivier : le nombre d'idées suit. */
      render();
    });
    root.querySelectorAll('[data-retire]').forEach((b) => b.onclick = () => {
      const k = b.dataset.retire;
      const raz = { category: 'all', favOnly: false, events: false, source: 'all', avoidRecent: true };
      setPrefs({ [k]: raz[k] });
      UI.haptic('select');
      render();
    });
    const pb = root.querySelector('[data-place]');
    if (pb) pb.onclick = () => placePicker();
    root.querySelectorAll('[data-mood]').forEach((b) => b.onclick = () => {
      UI.haptic('select');
      ouvrirTirage({ mood: b.dataset.mood });
    });
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => acts[b.dataset.act] && acts[b.dataset.act]());
  }

  /* Le menu ⋯ : ce qui sert moins souvent que le tirage. Chaque
     entrée s'ouvre par-dessus, et la flèche y ramène. */
  function ouvrirMenu() {
    const nbPlaces = Store.all('places').length;
    const nbFaits = Store.history('activite', 200).filter((h) => h.payload && h.payload.fait).length;
    const ligne = (act, ic, nom, sous) =>
      '<button class="rowitem" data-m="' + act + '"><span class="ic">' + Icon(ic, 17) + '</span>' +
      '<span class="tx"><b>' + nom + '</b><small>' + UI.esc(sous) + '</small></span>' +
      '<span class="rt">' + Icon('next', 15) + '</span></button>';
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px;margin-bottom:12px">Idées</h2>' +
      '<div class="list">' +
        ligne('add', 'plus', 'Ajouter', 'Une activité ou une adresse à toi') +
        ligne('adresses', 'pin', 'Mes adresses', nbPlaces ? nbPlaces + ' adresse' + (nbPlaces > 1 ? 's' : '') + ', toujours prioritaires' : 'Aucune pour l\'instant') +
        ligne('history', 'clock', 'Historique', nbFaits ? nbFaits + ' sortie' + (nbFaits > 1 ? 's' : '') + ' et tes tirages' : 'Ce que la roue t\'a proposé') +
        ligne('reglages', 'settings', 'Réglages du tirage', 'Favoris, déjà proposé, événements') +
      '</div></div>', { onMount: (sh) => {
        sh.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => acts[b.dataset.m]());
      } });
  }

  const acts = {
    tirage: () => ouvrirTirage(),
    menu: () => ouvrirMenu(),
    add: () => ouvrirAjout(),
    adresses: () => managePlaces(),
    history: () => showHistory(),
    reglages: () => ouvrirReglages(),
    refreshEvents: () => { Events.clearCache(ctx.place.name); events = []; return loadEvents(); }
  };

  /* ============================================================
     Choisir sa ville

     Trois listes, dans cet ordre : les favorites, les dernières
     visitées, puis tout le reste. Avant d'avoir tapé la moindre
     lettre, on retrouve déjà ce qu'on cherche neuf fois sur dix.

     L'étoile est la même dans toute l'application : pleine et
     jaune quand c'est en favori, vide sinon.
     ============================================================ */
  const villesFav = () => Store.get('villesFav', []);
  const estFav = (id) => villesFav().indexOf(id) >= 0;
  function basculerFav(id, nom) {
    const l = villesFav();
    const i = l.indexOf(id);
    if (i >= 0) l.splice(i, 1); else l.push(id);
    Store.set('villesFav', l);
    UI.haptic('toggle');
    UI.toast(i >= 0 ? nom + ' retirée des favoris' : nom + ' en favori');
  }

  const villesRecentes = () => Store.get('villesRecentes', []);
  function noterVisite(id, nom, place) {
    const l = villesRecentes().filter((v) => v.id !== id);
    l.unshift({ id: id, nom: nom, place: place || null, at: Date.now() });
    Store.set('villesRecentes', l.slice(0, 8));
  }

  const etoile = (on) => '<span class="etoile' + (on ? ' on' : '') + '">' + Icon('star', 17) + '</span>';

  /* `apres` remplace le redessin d'Activités quand la feuille est
     ouverte depuis une autre page (la pastille Lieu d'Aujourd'hui) :
     Activités n'y est pas montée et ne doit pas se dessiner. */
  function placePicker(apres) {
    const fini = typeof apres === 'function' ? apres : refreshCtx;
    const toutes = cities();
    const favs = villesFav();
    const recentes = villesRecentes();

    /* La coche de la ville active se pose à GAUCHE de l'étoile :
       l'étoile garde toujours la même place, qu'une ville soit
       choisie ou non. */
    const coche = (id) => '<span class="villecoche' + (prefs().city === id ? ' on' : '') + '" aria-hidden="true">' +
      (prefs().city === id ? Icon('check', 15) : '') + '</span>';
    const ligne = (id, nom, sous) =>
      '<div class="rowitem villeligne" data-c="' + UI.attr(id) + '" data-nom="' + UI.attr(nom) + '">' +
        '<span class="ic">' + Icon('location', 17) + '</span>' +
        '<span class="tx"><b>' + UI.esc(nom) + '</b>' + (sous ? '<small>' + UI.esc(sous) + '</small>' : '') + '</span>' +
        coche(id) +
        '<button class="etoilebtn" data-fav="' + UI.attr(id) + '" data-favnom="' + UI.attr(nom) + '" aria-label="Favori">' +
          etoile(estFav(id)) + '</button>' +
      '</div>';

    const bloc = (titre, lignes) => lignes.length
      ? '<h4 class="ftitre">' + titre + '</h4><div class="list">' + lignes.join('') + '</div>' : '';

    const listeFav = toutes.filter((c) => estFav(c.id)).map((c) => ligne(c.id, c.nom));
    const favsHorsListe = favs.filter((id) => !toutes.some((c) => c.id === id))
      .map((id) => ligne(id, nomDepuisId(id)));
    const listeRecentes = recentes
      .filter((v) => !estFav(v.id))
      .map((v) => ligne(v.id, v.nom, 'Vue ' + UI.fmt.dateShort(v.at)));
    const listeAutres = toutes
      .filter((c) => !estFav(c.id) && !recentes.some((v) => v.id === c.id))
      .map((c) => ligne(c.id, c.nom));

    UI.openSheet(
      '<div class="mbody" style="padding-top:6px">' +
        '<h2 style="font-size:22px;margin-bottom:12px">Où es-tu ?</h2>' +
        '<button class="rowitem act-distance" data-rayonp>' +
          '<span class="ic">' + Icon('location', 17) + '</span>' +
          '<span class="tx"><b>Distance</b><small>Jusqu\'où tu veux bien aller</small></span>' +
          '<span class="rt">' + rayon() + ' km' + Icon('next', 14) + '</span></button>' +
        '<label class="search" style="box-shadow:var(--sh-inset)">' + Icon('search', 17) +
          '<input data-q placeholder="Chercher une ville" autocomplete="off" aria-label="Chercher une ville"></label>' +
        '<div data-res>' +
          bloc('Mes favorites', listeFav.concat(favsHorsListe)) +
          bloc('Récemment', listeRecentes) +
          bloc('Toutes', listeAutres) +
        '</div>' +
        '<div class="btnrow" style="margin-top:14px">' +
          '<button class="btn grow" data-map>' + Icon('map', 16) + 'Sur la carte</button>' +
          '<button class="btn grow" data-locate>' + Icon('location', 16) + 'Ma position</button>' +
        '</div>' +
      '</div>',
      { onMount: (sh) => {
          const q = sh.querySelector('[data-q]'), out = sh.querySelector('[data-res]');
          sh.querySelector('[data-rayonp]').onclick = () => ouvrirRayon(typeof apres === 'function' ? apres : null);

          const brancher = (racine) => {
            racine.querySelectorAll('[data-fav]').forEach((b) => b.onclick = (e) => {
              e.stopPropagation();
              basculerFav(b.dataset.fav, b.dataset.favnom);
              b.querySelector('.etoile').classList.toggle('on');
            });
            racine.querySelectorAll('[data-c]').forEach((b) => b.onclick = async (e) => {
              if (e.target.closest('[data-fav]')) return;
              const id = b.dataset.c, nom = b.dataset.nom;
              /* Le lieu réel d'abord (Ctx.place) : la ville affichée en
                 découle. On prend les coordonnées déjà connues, et on
                 ne cherche en ligne qu'à défaut. */
              const connue = (villesRecentes().find((v) => v.id === id && v.place && v.place.lat != null) || {}).place ||
                VILLES_CONNUES[id] || (await Ctx.searchCity(nom))[0];
              if (!connue) { UI.toast('Ville introuvable, vérifie ta connexion'); return; }
              Ctx.setPlace(connue);
              setPrefs({ category: 'all' });
              noterVisite(id, nom, connue);
              UI.closeSheet();
              await fini();
            });
          };
          brancher(out);

          q.oninput = UI.debounce(async () => {
            const v = q.value.trim();
            if (v.length < 2) {
              out.innerHTML =
                bloc('Mes favorites', listeFav.concat(favsHorsListe)) +
                bloc('Récemment', listeRecentes) +
                bloc('Toutes', listeAutres);
              brancher(out);
              return;
            }
            out.innerHTML = UI.thinking('Recherche…');
            const r = await Ctx.searchCity(v);
            if (!r.length) { out.innerHTML = '<p class="muted" style="font-size:13px">Aucune ville trouvée.</p>'; return; }
            out.innerHTML = '<div class="list">' + r.map((c, i) => {
              const id = citySlug(c.name);
              return '<div class="rowitem villeligne" data-i="' + i + '">' +
                (global.MapPick && MapPick.vignette(c) || '<span class="ic">' + Icon('location', 17) + '</span>') +
                '<span class="tx"><b>' + UI.esc(c.name) + '</b><small>' + UI.esc(c.label) + '</small></span>' +
                coche(id) +
                '<button class="etoilebtn" data-fav="' + UI.attr(id) + '" data-favnom="' + UI.attr(c.name) + '" aria-label="Favori">' +
                  etoile(estFav(id)) + '</button>' +
              '</div>';
            }).join('') + '</div>';

            out.querySelectorAll('[data-fav]').forEach((b) => b.onclick = (e) => {
              e.stopPropagation();
              basculerFav(b.dataset.fav, b.dataset.favnom);
              b.querySelector('.etoile').classList.toggle('on');
            });
            out.querySelectorAll('[data-i]').forEach((b) => b.onclick = async (e) => {
              if (e.target.closest('[data-fav]')) return;
              const c = r[+b.dataset.i];
              Ctx.setPlace(c);
              setPrefs({ category: 'all' });
              noterVisite(citySlug(c.name), c.name, c);
              UI.closeSheet();
              await fini();
            });
          }, 400);

          sh.querySelector('[data-map]').onclick = async () => {
            UI.closeSheet();
            const choisi = await MapPick.pick(Ctx.place());
            if (!choisi) return;
            Ctx.setPlace(choisi);
            setPrefs({ category: 'all' });
            noterVisite(citySlug(choisi.name), choisi.name, choisi);
            await fini();
          };
          sh.querySelector('[data-locate]').onclick = async () => {
            try {
              const p = await Ctx.locate();
              setPrefs({ category: 'all' });
              noterVisite(citySlug(p.name), p.name, p);
              UI.closeSheet();
              await fini();
            } catch (e) { UI.toast(e.message); }
          };
        } }
    );
  }

  /* Une ville mise en favori depuis la recherche n'est pas encore
     dans la liste des activités : on retrouve son nom ailleurs. */
  function nomDepuisId(id) {
    const r = villesRecentes().find((v) => v.id === id);
    if (r) return r.nom;
    return id.split('-').map((m) => m.charAt(0).toUpperCase() + m.slice(1)).join(' ');
  }

  async function refreshCtx() {
    events = [];
    locales = [];
    ctx = await Ctx.snapshot();
    render();
    chargerLocales(false);
    if (prefs().events) loadEvents();
  }

  /* Les catégories et les types, chacun avec son visuel. */
  const CATS_ACT = [
    { v: 'Plage et nature', n: 'Nature', ph: 'cat-plage' }, { v: 'Sport', n: 'Sport', ph: 'cat-sport' },
    { v: 'Fun', n: 'Fun', ph: 'cat-fun' }, { v: 'Food', n: 'Manger', ph: 'cat-food' },
    { v: 'Culture', n: 'Culture', ph: 'cat-culture' }, { v: 'Insolite', n: 'Insolite', ph: 'cat-insolite' },
    { v: 'Hiver', n: 'Hiver', ph: 'cat-hiver' }, { v: 'Ete', n: 'Été', ph: 'cat-ete' },
    { v: 'Mes activités', n: 'Autre', ph: 'cat-autre' }
  ];
  const TYPES_ACT = [
    { v: 'restaurant', n: 'Restaurant' }, { v: 'bar', n: 'Bar' }, { v: 'cafe', n: 'Café' },
    { v: 'glacier', n: 'Glacier' }, { v: 'brunch', n: 'Brunch' }, { v: 'apero', n: 'Apéro' },
    { v: 'plage', n: 'Plage' }, { v: 'promenade', n: 'Balade' }, { v: 'randonnee', n: 'Randonnée' },
    { v: 'velo', n: 'Vélo' }, { v: 'tennis', n: 'Tennis' }, { v: 'golf', n: 'Golf' },
    { v: 'karting', n: 'Karting' }, { v: 'bowling', n: 'Bowling' }, { v: 'escape', n: 'Escape game' },
    { v: 'petanque', n: 'Pétanque' }, { v: 'musee', n: 'Musée' }, { v: 'exposition', n: 'Expo' },
    { v: 'cinema', n: 'Cinéma' }, { v: 'spa', n: 'Spa' }, { v: 'ski', n: 'Ski' },
    { v: 'escalade', n: 'Escalade' }, { v: 'marche', n: 'Marché' }, { v: 'autre', n: 'Autre' }
  ].map((t) => Object.assign(t, { ph: Vis.KINDS[t.v] || 'activite' }));

  async function addActivity(existante) {
    const e = existante || null;
    const res = await UI.promptSheet(e ? 'Modifier' : 'Nouvelle activité', [
      { name: 'nom', label: 'Nom', placeholder: 'Karting indoor', value: e ? e.nom : '' },
      { name: 'category', label: 'Catégorie', type: 'tiles', options: CATS_ACT, value: e ? e.category : 'Fun' },
      { name: 'kind', label: 'Type', type: 'tiles', options: TYPES_ACT, value: e ? e.kind : 'autre' },
      { name: 'photo', label: 'Photo (facultatif)', type: 'photo', value: '',
        apercu: e && (e.photo || e.photoUrl) ? e : null,
        hint: 'Sans photo, l\'image du type choisi s\'affiche.' },
      { name: 'price', label: 'Budget', type: 'seg', value: String(e ? (e.price || 0) : 2), options: [
        { v: '0', n: 'Gratuit' }, { v: '1', n: '€' }, { v: '2', n: '€€' }, { v: '3', n: '€€€' }, { v: '4', n: '€€€€' }] }
    ], { submit: e ? 'Enregistrer' : 'Ajouter', teinte: ['#1F6E5A', '#3FAF8A'], photo: 'activite', pasDeFocus: !!e });
    if (!res || !res.nom) { if (e) ouvrirAjout(); return; }
    const data = {
      nom: res.nom, category: res.category || 'Mes activités', kind: res.kind || 'autre',
      price: Number(res.price) || 0
    };
    if (res.photo && /^data:/.test(res.photo)) {
      try { const ph = await Photos.save(res.photo, 'illustrations', 1000); data.photo = ph.id; data.photoUrl = ph.url || null; }
      catch (err) { UI.toast('Photo non enregistrée'); }
    } else if (res.photo === '__suppr__') { data.photo = null; data.photoUrl = null; }
    if (e) {
      Store.put('activities', e.id, data);
      UI.toast('Modifié');
    } else {
      Store.add('activities', Object.assign(data, { city: prefs().city, source: 'user' }));
      UI.toast('Activité ajoutée');
    }
    render();
  }

  /* ============================================================
     Mes etablissements

     Deux manques : on ne pouvait que supprimer ou ajouter, jamais
     corriger une adresse ou une note ; et la liste etait grise.
     Maintenant : des cartes photo, et une fiche modifiable.
     ============================================================ */
  const CHAMPS_LIEU = [
    { name: 'nom',     label: 'Nom' },
    { name: 'kind',    label: 'Type', type: 'tiles', phType: 'lieu', options: [
        { v: 'bar', n: 'Bar' }, { v: 'cafe', n: 'Café' }, { v: 'restaurant', n: 'Restaurant' },
        { v: 'brunch', n: 'Brunch' }, { v: 'glacier', n: 'Glacier' }, { v: 'musee', n: 'Musée' },
        { v: 'cinema', n: 'Cinéma' }, { v: 'shopping', n: 'Boutique' }, { v: 'spa', n: 'Spa' },
        { v: 'autre', n: 'Autre' } ] },
    { name: 'adresse', label: 'Adresse', placeholder: 'Rue, ville' },
    { name: 'rating',  label: 'Ta note sur 5', type: 'stars' },
    { name: 'price',   label: 'Budget', type: 'seg', options: [
        { v: '1', n: '€' }, { v: '2', n: '€€' }, { v: '3', n: '€€€' }, { v: '4', n: '€€€€' } ] }
  ];

  function managePlaces() {
    const liste = Store.all('places');

    const cartes = liste.map((p) => ({
      id: p.id,
      titre: p.nom,
      sous: [p.kind, p.rating ? p.rating + '/5' : ''].filter(Boolean).join(' · ') || 'Enregistré',
      ph: p.nom + ' ' + (p.kind || ''),
      type: 'lieu'
    }));

    Cartes.ouvrir({
      tete: Cartes.tete('Mes adresses',
        liste.length ? liste.length + ' adresses à toi' : 'Aucune adresse pour l\'instant',
        ['#1F6E5A', '#3FAF8A'], 'lieu'),
      corps:
        (cartes.length ? Cartes.grille(cartes) :
          UI.empty('pin', 'Aucune adresse', 'Ajoute les tiennes, ou garde celles que la roue ou le guide te proposent.')) +
        '<button class="btn primary block lg" style="margin-top:16px" data-add>' +
          Icon('plus', 17) + 'Ajouter une adresse</button>' +
        '<p class="aide">Les tiennes passent toujours avant celles trouvées par l\'IA.</p>',
      onMount: (sh) => {
        sh.querySelector('[data-add]').onclick = () => nouveauLieu();
      },
      onCarte: (id) => ficheLieu(id)
    });
  }

  /* La fiche d'un etablissement : la carte en vrai, et tout
     modifiable. */
  function ficheLieu(id) {
    const p = Store.find('places', id);
    if (!p) return;
    const tuiles = [p.adresse ? { l: 'Adresse', v: p.adresse } : null,
      p.rating ? { l: 'Ta note', v: p.rating + ' / 5' } : null,
      p.price ? { l: 'Budget', v: '€'.repeat(Math.min(4, p.price)) } : null].filter(Boolean);

    Cartes.empiler({
      tete: Cartes.tete(p.nom, p.kind || 'Établissement', ['#1F6E5A', '#3FAF8A'], 'lieu'),
      corps:
        '<div class="minicarte" data-mini></div>' +
        (tuiles.length ? '<div class="list" style="margin-top:14px">' + tuiles.map((t) =>
          '<div class="rowitem"><span class="tx"><b>' + UI.esc(t.l) + '</b></span>' +
          '<span class="rt">' + UI.esc(t.v) + '</span></div>').join('') + '</div>' : '') +
        '<div class="btnrow" style="margin-top:16px">' +
          '<button class="btn primary grow lg" data-modif>' + Icon('edit', 17) + 'Modifier</button>' +
          '<button class="btn lg" data-carte aria-label="Voir sur la carte">' + Icon('map', 17) + '</button>' +
          '<button class="btn danger lg" data-sup aria-label="Supprimer">' + Icon('trash', 17) + '</button>' +
        '</div>',
      onMount: (sh) => {
        if (global.MapPick && MapPick.mini) {
          MapPick.mini(sh.querySelector('[data-mini]'), { lat: p.lat, lon: p.lon, nom: p.nom });
        }
        sh.querySelector('[data-modif]').onclick = () => modifierLieu(id);
        sh.querySelector('[data-carte]').onclick = () => {
          UI.closeSheet();
          MapPick.fiche({ nom: p.nom, adresse: p.adresse, lat: p.lat, lon: p.lon });
        };
        sh.querySelector('[data-sup]').onclick = async () => {
          if (!await UI.confirmSheet('Supprimer ?', p.nom + ' disparaît de tes adresses.', true)) { ficheLieu(id); return; }
          Store.del('places', id); UI.closeSheet(); render();
        };
      }
    });
  }

  async function modifierLieu(id) {
    const p = Store.find('places', id);
    if (!p) return;
    const champs = CHAMPS_LIEU.map((c) => Object.assign({}, c, {
      value: c.name === 'price' ? String(p.price || 2) : (p[c.name] == null ? '' : String(p[c.name]))
    }));
    const r = await UI.promptSheet('Modifier', champs,
      { submit: 'Enregistrer', art: 'lieu', teinte: ['#1F6E5A', '#3FAF8A'], sub: p.nom });
    if (!r) { ficheLieu(id); return; }
    Store.put('places', id, {
      nom: r.nom || p.nom, kind: (r.kind || p.kind || 'autre').toLowerCase(),
      adresse: r.adresse, rating: Number(r.rating) || null, price: Number(r.price) || null
    });
    UI.toast('Modifié'); render();
    ficheLieu(id);
  }

  async function nouveauLieu() {
    const r = await UI.promptSheet('Nouvel établissement',
      CHAMPS_LIEU.map((c) => Object.assign({}, c, { value: c.name === 'price' ? '2' : '' })),
      { submit: 'Ajouter', art: 'lieu', teinte: ['#1F6E5A', '#3FAF8A'] });
    if (!r || !r.nom) return;
    Store.add('places', {
      nom: r.nom, kind: (r.kind || 'autre').toLowerCase(), adresse: r.adresse,
      rating: Number(r.rating) || null, reviews: null, price: Number(r.price) || null,
      city: prefs().city, source: 'user'
    });
    UI.toast('Ajouté'); render();
    managePlaces();
  }


  /* ============================================================
     L'historique

     Une liste de soixante lignes grises ne se lit pas : on la
     fait defiler jusqu'en bas sans rien y voir.

     Ici, l'historique est range par famille (bars, culture,
     dehors...), chaque famille a son carrousel, et chaque sortie
     est une carte avec la photo de ce que c'etait.
     ============================================================ */
  const FAMILLES = [
    ['Manger et boire', ['bar', 'cafe', 'restaurant', 'brunch', 'glacier'], 'restaurant'],
    ['Culture',         ['musee', 'galerie', 'exposition', 'monument', 'cinema', 'theatre'], 'culture'],
    ['Dehors',          ['plage', 'promenade', 'randonnee', 'velo', 'vtt', 'ski', 'parc'], 'nature'],
    ['Sport et jeux',   ['karting', 'bowling', 'escape', 'golf', 'tennis', 'equitation', 'piscine'], 'sport'],
    ['Autres',          [], 'surprise']
  ];

  function familleDe(kind) {
    const f = FAMILLES.find((x) => x[1].indexOf(kind) >= 0);
    return f ? f[0] : 'Autres';
  }

  /* Les tirages (« tirage »), plus les anciennes lignes où chaque
     tirage notait l'activité PUIS l'établissement : on fusionne
     ces paires pour ne pas compter deux fois la même proposition. */
  function lignesHistorique() {
    const tirages = Store.history('tirage', 200);
    const acts = Store.history('activite', 200);
    /* Les sorties faites depuis une humeur (« On y va ») sont notées
       sous « humeur » : elles comptent aussi. */
    const humeurs = Store.history('humeur', 200);
    return tirages.concat(acts, humeurs).sort((a, b) => b.at - a.at);
  }

  const estFait = (x) => (x.kind === 'activite' && x.payload && x.payload.fait) || x.kind === 'humeur';
  function resumeHistorique(h) {
    const f = h.filter(estFait).length, t = h.length - f;
    return [f ? f + ' sortie' + (f > 1 ? 's' : '') : '', t ? t + ' tirage' + (t > 1 ? 's' : '') : ''].filter(Boolean).join(' · ');
  }

  function showHistory() {
    const h = lignesHistorique();

    if (!h.length) {
      Cartes.ouvrir({
        tete: Cartes.tete('Historique', 'Tes sorties et tes tirages.', ['#6B5330', '#A98A55'], 'refaire'),
        corps: UI.empty('clock', 'Rien encore', 'Touche « Trouve-moi une idée », puis « On y va » quand tu sors.')
      });
      return;
    }

    /* On range par famille en gardant l'ordre chronologique. */
    const paquets = {};
    h.forEach((x, i) => {
      const pl = x.payload || {};
      const venue = (x.kind === 'tirage' || x.kind === 'activite') ? pl.venue : null;
      const nom = venue || pl.label || '';
      const kind = pl.kind || '';
      const fam = familleDe(kind);
      const act = Store.all('activities').find((a) => a.nom === nom);
      const slugImg = venue
        ? (Vis.trouve(nom, 'activite') || (kind && Vis.KINDS[kind]) || 'lieu')
        : (act ? Vis.activite(act) : Vis.activite({ nom: nom, kind: kind, category: pl.category }));
      (paquets[fam] = paquets[fam] || []).push({
        id: 'h' + i,
        titre: nom,
        sous: (venue && pl.label ? pl.label + ' · ' : '') + UI.fmt.date(x.at),
        fait: (x.kind === 'activite' && !!pl.fait) || x.kind === 'humeur',
        img: Vis.src(slugImg),
        slug: slugImg,
        at: x.at
      });
    });

    const corps = FAMILLES.map(([nom]) => {
      const l = paquets[nom];
      if (!l || !l.length) return '';
      return '<h4 class="ftitre">' + UI.esc(nom) + ' · ' + l.length + '</h4>' +
        Cartes.carrousel(l, { classe: 'petit' });
    }).join('');

    Cartes.ouvrir({
      tete: Cartes.tete('Historique', resumeHistorique(h), ['#6B5330', '#A98A55'], 'refaire'),
      corps: corps,
      onCarte: (id) => {
        const tous = [].concat.apply([], Object.values(paquets));
        const c = tous.find((x) => x.id === id);
        if (!c) return;
        Cartes.empiler({
          tete: Cartes.tete(c.titre, c.sous, ['#6B5330', '#A98A55'], 'lieu'),
          corps: '<div class="histvis">' + Vis.html(c.slug) + '</div>' +
            '<p class="mdesc" style="margin-top:14px">' + (c.fait ? 'Fait le ' : 'Proposé le ') + UI.esc(UI.fmt.date(c.at)) + '.</p>' +
            '<button class="btn primary block lg" style="margin-top:14px" data-refaire>' +
              Icon('refresh', 17) + 'Le refaire</button>',
          onMount: (sh) => {
            const b = sh.querySelector('[data-refaire]');
            if (b) b.onclick = () => { UI.closeSheet(); ouvrirTirage(); };
          }
        });
      }
    });
  }


  App.register('activities', { mount: mount });
  /* Des le chargement : le guide et les bons plans lisent aussi le lieu. */
  try { migrerVilleAncienne(); } catch (e) { /* rien a migrer */ }
  /* La carte d'une idée précise, avec ses lieux et « On y va » :
     pour la recherche globale. */
  function ouvrir(id) {
    const a = Store.find('activities', id);
    if (!a) return;
    UI.openSheet(teteSheet(a.nom, 'Une idée de sortie', ['#B4472C', '#E8804F'], 'cible') +
      '<div class="mbody"><div data-result></div></div>',
      { onMount: (sh) => onResult(a, sh.querySelector('[data-result]'), '', { pasDeLog: true }) });
  }

  /* ============================================================
     Ce que les autres univers lisent (v14)
     ============================================================ */
  /* C19 : la semaine de sorties. Une sortie, c'est un « On y va »
     (activite faite, ou humeur), ou un moment de l'agenda posé avec
     un proche et passé sans « On y va ». */
  function semaine() {
    try {
      const cut = Date.now() - 7 * 86400e3;
      const sociaux = (global.Mood && Mood.KINDS_SOCIAUX) || new Set();
      const l = [];
      Store.history('activite', 200).forEach((h) => {
        const p = h.payload || {};
        if (h.at < cut || !p.fait) return;
        l.push({ label: p.venue || p.label || 'Une sortie', at: h.at, avec: !!p.person || sociaux.has(p.kind) });
      });
      Store.history('humeur', 200).forEach((h) => {
        const p = h.payload || {};
        if (h.at < cut) return;
        l.push({ label: p.label || 'Une sortie', at: h.at, avec: !!p.avecQuelquun });
      });
      const deja = new Set(Store.history('activite', 200).filter((h) => h.payload && h.payload.person)
        .map((h) => h.payload.person + '|' + UI.day.key(h.at)));
      const now = Date.now();
      Store.all('calendarEvents').forEach((e) => {
        if (!e.person || e.kind !== 'activite' || e.at < cut || e.at + (e.minutes || 90) * 60000 > now) return;
        if (deja.has(e.person + '|' + UI.day.key(e.at))) return;
        l.push({ label: e.title, at: e.at, avec: true });
      });
      l.sort((a, b) => b.at - a.at);
      return {
        sorties: l.length,
        avecQuelquun: l.filter((x) => x.avec).length,
        derniere: l.length ? { label: l[0].label, at: l[0].at } : null
      };
    } catch (e) { return { sorties: 0, avecQuelquun: 0, derniere: null }; }
  }

  /* N6 : les idées et les adresses en favori. */
  const allerPuis = (fn) => {
    if (global.App && App.go) App.go('#/sortir/idees');
    setTimeout(() => { try { fn(); } catch (e) { console.error(e); } }, 160);
  };
  function favoris() {
    try {
      const idees = Store.all('activities').filter((a) => Store.isFav('activity', a.id)).map((a) => ({
        type: 'activity', id: a.id, nom: a.nom,
        sous: 'Idée de sortie' + (a.city && a.city !== villeCourante() ? ' · ' + String(a.city).replace(/-/g, ' ') : ''),
        icon: 'activity',
        ouvrir: () => allerPuis(() => ouvrir(a.id))
      }));
      const lieux = Store.all('places').filter((p) => Store.isFav('place', p.id)).map((p) => ({
        type: 'place', id: p.id, nom: p.nom,
        sous: 'Adresse' + (p.adresse ? ' · ' + p.adresse : ''),
        icon: 'pin',
        ouvrir: () => allerPuis(() => ficheLieu(p.id))
      }));
      return idees.concat(lieux);
    } catch (e) { return []; }
  }

  global.Activities = {
    semaine, favoris,
    mount, citySlug, lieu: placePicker, adresses: managePlaces, ouvrir, ficheLieu,
    tirage: ouvrirTirage,
    surprise: () => ouvrirTirage({ mode: 'surprise' }),
    threeIdeas: () => ouvrirTirage({ mode: 'trois' })
  };
})(window);
