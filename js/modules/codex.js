/* ============================================================
   EVER : Codex : Cafe, Bar, Recettes

   Reprise du moteur d'origine (assistant en trois étapes, fiches,
   stock, favoris, export) avec quatre changements :

   1. Le heros n'ecrase plus l'image. Le texte a desormais sa
      propre zone, au-dessus de la photo, et le haut de l'image se
      fond dans la couleur du bloc. Aucune superposition n'est plus
      possible, quelle que soit la largeur de l'ecran : c'etait le
      bug le plus visible sur iPhone, sur les trois onglets.
   2. Les trois onglets s'appellent Cafe, Bar et Recettes.
   3. L'état passe par Store, donc il se synchronise avec le compte.
   4. Les emoji de l'interface sont remplaces par des icones ;
      ceux des données d'origine sont conserves tels quels.
   ============================================================ */
(function (global) {
  'use strict';

  const TABKEY = { sb: 'cafe', ck: 'bar', mm: 'recettes' };
  const allKeys = (t) => STOCKDEF[t].map((b) => b.k);

  const S = {
    tab: 'sb', q: '', size: 'g', all: false, step: 0,
    fav: new Set(), stock: { sb: new Set(), ck: new Set(), mm: new Set() },
    wiz: { sb: [null, null, null], ck: [null, null, null], mm: [null, null, null] },
    cat: { sb: 'all', ck: 'all', mm: 'all' },
    moment: null, pileTout: false, sansCafe: false
  };

  function loadState() {
    S.fav = new Set(Store.get('codexFav', []));
    ['sb', 'ck', 'mm'].forEach((t) => {
      const v = Store.get('codexStock_' + t, null);
      S.stock[t] = new Set(v === null ? allKeys(t) : v);
    });
    S.size = Store.get('codexSize', 'g');
  }
  const saveFav = () => Store.set('codexFav', Array.from(S.fav));
  const saveStock = (t) => Store.set('codexStock_' + (t || S.tab), Array.from(S.stock[t || S.tab]));

  /* ============================================================
     Mes creations

     Chaque onglet peut fabriquer ses propres fiches avec l'IA :
     une boisson dans Cafe, un cocktail dans Bar, un plat dans
     Recettes. Elles sont rangees avec les autres, au meme format,
     et se retrouvent partout : recherche, categories, favoris,
     journal alimentaire.

     Point important : l'IA ne travaille pas dans le vide. On lui
     donne le stock coche par l'utilisateur, donc elle propose ce
     qui est faisable ce soir, pas une recette a faire les courses.
     ============================================================ */
  /* Les créations enregistrées avant que l'IA ne fournisse les clés
     de l'assistant (base, gour, alcool, moment, mode) et la liste sk
     les reçoivent ici, sans toucher à ce qui est stocké. */
  function completer(c) {
    const x = Object.assign({}, c);
    if (!x.sk || !x.sk.length) x.sk = skDepuis(x.tab, x.ing);
    /* Ancien tag sans accent. */
    if (Array.isArray(x.tag)) x.tag = x.tag.map((t) => t === 'Ma creation' ? 'Ma création' : t);
    if (x.tab === 'sb') {
      if (!x.gour) x.gour = gourDe(x.kcal);
      /* Base absente : du café dès qu'il y a de la caféine, sinon
         déduite du nom et des ingrédients. */
      if (!x.base) {
        const txt = Vis.norm((x.nom || '') + ' ' + (x.ing || []).map((i) => i.n).join(' '));
        x.base = (x.caf || 0) > 0 || /cafe|espresso|cold brew|ristretto/.test(txt) ? 'cafe'
          : /matcha|the |chai|earl grey|the$/.test(txt) ? 'the'
          : /fruit|citron|fraise|mangue|passion|framboise|peche|ananas|limonade/.test(txt) ? 'fruit' : 'lait';
      }
    }
    if (x.tab === 'ck') {
      if (!x.alcool) x.alcool = 'autre';
      /* Humeur absente : déduite des ingrédients, pour que la
         création ne disparaisse pas à cette étape de l'assistant. */
      if (!x.humeur || ![].concat(x.humeur).length) {
        const txt = Vis.norm((x.nom || '') + ' ' + (x.desc || '') + ' ' + (x.ing || []).map((i) => i.n).join(' '));
        const h = [];
        if (/ananas|passion|mangue|coco|tropical|goyave/.test(txt)) h.push('tropical');
        if (/creme|coco|chocolat|cafe|lait|vanille|baileys/.test(txt)) h.push('gourmand');
        if (/champagne|prosecco|cremant|petillant/.test(txt)) h.push('chic');
        if (/citron|menthe|tonic|soda|eau gazeuse|pamplemousse|concombre/.test(txt)) h.push('frais');
        if (/bitter|campari|vermouth|amer|whisky|bourbon/.test(txt)) h.push('corse');
        x.humeur = h.length ? h : ['frais'];
      }
      if (!x.abv || x.abv === '?') x.abv = 'degré inconnu';
    }
    if (x.tab === 'mm') {
      if (!x.moment) x.moment = x.cat === 'mamie-sucre' ? 'dessert' : 'plat';
      if (!x.mode) x.mode = /sans/i.test(x.four || '') ? 'sansfour' : 'four';
    }
    return x;
  }
  const creations = (t) => Store.all('creations').filter((c) => c.tab === (t || S.tab)).map(completer);
  const ALL = (t) => creations(t).concat(DATA[t] ? DATA[t]() : []);
  /* Ce que les listes montrent : tout, sauf quand « Ce soir, sans
     café » est actif dans le Café (C3). Les fiches, le journal et
     les autres modules lisent toujours ALL. */
  const sansCafeine = (d) => !(Number(d.caf) > 0) || /d[ée]ca/i.test((d.nom || '') + ' ' + (d.tag || []).join(' '));
  const LISTE = (t) => (t === 'sb' && S.sansCafe) ? ALL(t).filter(sansCafeine) : ALL(t);
  const estCreation = (d) => !!(d && d.cree);

  /* Vignette de remplacement : une creation n'a pas de photo, mais
     une liste d'images ne doit pas avoir de trou. */
  const TEINTE = { sb: ['#0E6E4B', '#31A876'], ck: ['#6B2A4E', '#AE4A80'], mm: ['#A8542A', '#D08A4E'] };
  const VIS_CREATION = { sb: 'boisson-inventee', ck: 'cocktail-invente' };
  function vignetteCreation(d, tab) {
    const t = tab || S.tab;
    const g = TEINTE[t] || TEINTE.sb;
    const slug = VIS_CREATION[t];
    /* Une boisson ou un cocktail inventé prend le visuel générique
       des créations. Un plat inventé n'a pas d'image : on ne montre
       pas une photo qui n'est pas la sienne. */
    return '<div class="ph creation' + (slug && Vis.SET.has(slug) ? ' avecvis' : ' sansvis') + '" style="--g1:' + g[0] + ';--g2:' + g[1] + '">' +
      (slug && Vis.SET.has(slug) ? Vis.html(slug, { classe: 'crvis' })
        : '<span class="crico">' + Icon(t === 'ck' ? 'glass' : t === 'mm' ? 'pot' : 'coffee', 30) + '</span>') +
      '<b>' + UI.esc(d.nom) + '</b></div>';
  }

  /* Les cocktails ajoutés n'ont pas de photo : un objet 3D sur
     l'aplat du Bar, le plus proche de la recette. */
  const visCK = (d) => (d.vis && Vis.SET.has(d.vis)) ? d.vis : 'cocktail-invente';
  const vignetteCK = (d) => '<div class="ph creation avecvis" style="--g1:' + TEINTE.ck[0] + ';--g2:' + TEINTE.ck[1] + '">' +
    Vis.html(visCK(d), { classe: 'crvis' }) + '</div>';
  const bandeauCK = (d) => '<div class="mimg creation cksans" style="--g1:' + TEINTE.ck[0] + ';--g2:' + TEINTE.ck[1] + '">' +
    Vis.html(visCK(d), { classe: 'ckvis' }) + '</div>';

  /* ---------- Stock ---------- */
  /* Ce qu'il faut vraiment : la liste de stock quand la fiche en a
     une, sinon les ingrédients non optionnels de la recette. Sans ça,
     un cocktail sans liste passait pour « réalisable » avec un bar vide. */
  const besoins = (d) => (d.sk && d.sk.length ? d.sk
    : (d.ing || []).filter((i) => i.k && !i.opt).map((i) => i.k));
  const missing = (d, t) => Array.from(new Set(besoins(d))).filter((k) => !S.stock[t].has(k));
  const doable = (d, t) => missing(d, t).length === 0;

  /* ---------- Filtrage ---------- */
  /* « Avec ce que j'ai » : un interrupteur, actif par défaut, qui ne
     garde que les cocktails faisables avec le bar coché. */
  const monBar = () => S.tab === 'ck' && Store.get('ck.monBar', true) !== false;
  function passes(d, depth) {
    const steps = WIZ[S.tab];
    if (monBar() && !doable(d, 'ck')) return false;
    for (let i = 0; i < Math.min(depth, steps.length); i++) {
      const st = steps[i], v = S.wiz[S.tab][i];
      if (v === null || v === undefined) continue;
      if (st.key === '__stock') { if (v === 'oui' && !doable(d, S.tab)) return false; }
      else if ([].concat(d[st.key]).indexOf(v) < 0) return false;
    }
    return true;
  }
  /* Au bout de l'assistant, jamais moins de cinq propositions : les
     recettes exactes d'abord, puis les plus proches (celles qui
     respectent le plus de choix), en relâchant le dernier critère. */
  const MINI = 5;
  function results() {
    const all = LISTE(S.tab), n = WIZ[S.tab].length;
    const exact = all.filter((d) => passes(d, n));
    if (exact.length >= MINI) return { list: exact, exact: exact.length, depth: n };
    const choix = S.wiz[S.tab];
    const score = (d) => WIZ[S.tab].reduce((acc, st, i) => {
      const v = choix[i];
      return acc + (v !== null && v !== undefined && st.key !== '__stock' && [].concat(d[st.key]).indexOf(v) >= 0 ? 1 : 0);
    }, 0);
    /* À égalité, la famille la plus parlante pour l'envie choisie. */
    const FAM = { tropical: 'fruite', frais: 'fruite', gourmand: 'digestif', chic: 'petillant', corse: 'classique' };
    const indice = (d) => choix.some((v) => v && FAM[v] === d.cat) ? 0.5 : 0;
    const pris = new Set(exact), proches = [];
    for (let depth = n - 1; depth >= 0 && exact.length + proches.length < MINI; depth--) {
      all.filter((d) => !pris.has(d) && passes(d, depth))
        .sort((a, b) => (score(b) + indice(b)) - (score(a) + indice(a)))
        .forEach((d) => { if (exact.length + proches.length < MINI) { pris.add(d); proches.push(d); } });
    }
    return { list: exact.concat(proches), exact: exact.length, depth: n };
  }
  function searchable(d) {
    const base = d.nom + ' ' + d.desc + ' ' + (d.tag || []).join(' ') + ' ' + d.ing.map((i) => i.n).join(' ');
    return S.tab === 'ck' ? base + ' ' + (d.verre || '') + ' ' + (d.tech || '') : base;
  }
  /* Sans accents (« creme » trouve « crème », « pina » trouve
     « Piña ») et triée : nom exact, nom qui commence par la
     recherche, nom qui la contient, puis tags et ingrédients, puis
     description. Avec « Avec ce que j'ai », même filtre qu'ailleurs. */
  const N = (s) => Vis.norm(s);
  function searchHits() {
    const q = N(S.q), w = q.split(' ').filter(Boolean);
    if (!w.length) return [];
    const score = (d) => {
      const nom = N(d.nom);
      if (nom === q) return 0;
      if (nom.indexOf(q) === 0) return 1;
      if (nom.indexOf(q) >= 0) return 2;
      if (w.every((x) => nom.indexOf(x) >= 0)) return 3;
      const tags = N((d.tag || []).join(' ') + ' ' + (d.ing || []).map((i) => i.n).join(' '));
      if (w.every((x) => tags.indexOf(x) >= 0)) return 4;
      return 5;
    };
    return LISTE(S.tab)
      .filter((d) => !monBar() || doable(d, 'ck'))
      .filter((d) => { const s = N(searchable(d)); return w.every((x) => s.indexOf(x) >= 0); })
      .map((d, i) => ({ d: d, s: score(d), i: i }))
      .sort((a, b) => a.s - b.s || a.i - b.i)
      .map((x) => x.d);
  }

  /* ---------- Cartes ---------- */
  const KEY = (d) => S.tab + ':' + d.id;
  const favBtn = (k) => '<button class="fav ' + (S.fav.has(k) ? 'on' : '') + '" data-fav="' + UI.attr(k) + '" aria-label="J\'aime">' + Icon('heart', 18) + '</button>';

  /* Carte ouvrable au clavier : la carte contient déjà le bouton
     coeur, elle ne peut donc pas être un <button> elle-même. */
  const A11Y = (d) => ' role="button" tabindex="0" aria-label="' + UI.attr('Ouvrir ' + (d.nom || '')) + '"';
  function activable(c) {
    c.onkeydown = (e) => {
      if (e.target !== c) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openIt(c.dataset.id); }
    };
  }
  function card(d) {
    const k = KEY(d), ms = missing(d, S.tab);
    const stockBadge = estCreation(d) ? '<span class="badge sec">Ma création</span>'
      : ms.length ? '<span class="badge miss">Il manque ' + ms.length + '</span>' : '';
    if (S.tab === 'sb') return '<div class="card" data-id="' + UI.attr(d.id) + '"' + A11Y(d) + '>' +
      (!estCreation(d) && BADGE[d.statut] ? '<span class="badge ' + (BCLS[d.statut] || '') + '">' + BADGE[d.statut] + '</span>' : stockBadge) +
      favBtn(k) +
      (estCreation(d) ? vignetteCreation(d, 'sb') : '<div class="ph"><img loading="lazy" src="' + IMG[d.id] + '" alt=""></div>') +
      '<div class="bd"><h3>' + UI.esc(d.nom) + '</h3>' +
      '<div class="tags">' + d.tag.slice(0, 2).map((t, i) => '<span class="tg ' + (i ? 'b' : '') + '">' + UI.esc(t) + '</span>').join('') + '</div>' +
      '<div class="meta"><span><b>' + d.kcal + '</b> kcal</span><span><b>' + d.caf + '</b> mg caf.</span></div></div></div>';

    if (S.tab === 'ck') return '<div class="card" data-id="' + UI.attr(d.id) + '"' + A11Y(d) + '>' +
      (ms.length ? stockBadge : '<span class="badge ok">Réalisable</span>') + favBtn(k) +
      (estCreation(d) ? vignetteCreation(d, 'ck') : IMG['ck-' + d.id] ? '<div class="ph"><img loading="lazy" src="' + IMG['ck-' + d.id] + '" alt=""></div>' : vignetteCK(d)) +
      '<div class="bd"><h3>' + d.ico + ' ' + UI.esc(d.nom) + '</h3>' +
      '<div class="tags">' + d.tag.slice(0, 2).map((t, i) => '<span class="tg ' + (i ? 'b' : '') + '">' + UI.esc(t) + '</span>').join('') + '</div>' +
      '<div class="meta"><span>' + (/\d/.test(d.abv || '') ? '<b>' + UI.esc(d.abv) + '</b> d\'alcool' : '<b>' + UI.esc(d.abv || 'degré inconnu') + '</b>') + '</span><span><b>' + UI.esc(d.temps) + '</b></span></div></div></div>';

    return '<div class="card wide" data-id="' + UI.attr(d.id) + '"' + A11Y(d) + '>' + stockBadge + favBtn(k) +
      (estCreation(d) ? vignetteCreation(d, 'mm') : '<div class="ph"><img loading="lazy" src="' + IMG['mm-' + (d.img || 'crepes-bocuse')] + '" alt=""></div>') +
      '<div class="bd"><h3>' + d.emoji + ' ' + UI.esc(d.nom) + '</h3>' +
      '<div class="tags">' + d.tag.slice(0, 2).map((t, i) => '<span class="tg ' + (i ? 'b' : '') + '">' + UI.esc(t) + '</span>').join('') + '</div>' +
      '<div class="meta">' + (d.temps ? '<span><b>' + UI.esc(d.temps) + '</b></span>' : '') + '<span><b>' + d.ing.length + '</b> ingr.</span></div></div></div>';
  }

  function bindCards(el) {
    el.querySelectorAll('.card').forEach((c) => {
      c.onclick = (e) => { if (e.target.closest('[data-fav]')) return; openIt(c.dataset.id); };
      activable(c);
    });
    el.querySelectorAll('[data-fav]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const k = b.dataset.fav;
        const on = !S.fav.has(k);
        on ? S.fav.add(k) : S.fav.delete(k);
        saveFav(); UI.haptic('light');
        b.classList.toggle('on', on);
        UI.toast(on ? 'Ajouté aux favoris' : 'Retiré des favoris');
        if (on && global.Game) Game.award('favori', 5);
      };
    });
  }

  /* ---------- Heros ---------- */
  /* ============================================================
     L'appel a creer

     Le bouton de creation etait une pastille a cote de la barre de
     recherche : minuscule, sans libelle, on ne le voyait pas et il
     ne donnait pas envie. Il devient une grande carte posee sous
     le carrousel, avec son illustration et sa promesse.
     ============================================================ */
  /* Une seule carte par segment, toujours au même endroit (en bas
     de la page), avec le même titre : « Inventer avec l'IA ». Le
     sous-titre dit ce qu'elle fabrique dans ce segment. Le bouton
     étincelle de la barre, qui faisait la même chose, est retiré. */
  const CREER = {
    sb: ['Inventer avec l\'IA', 'Une boisson sur mesure, avec ton placard', 'tasse', ['#0E6E4B', '#31A876']],
    ck: ['Inventer avec l\'IA', 'Un cocktail avec ce que tu as au bar',    'verre', ['#6B2A4E', '#AE4A80']],
    mm: ['Inventer avec l\'IA', 'Trois idées de plat, tu choisis',          'marmite', ['#8A4B1E', '#C98A4A']]
  };

  function boutonCreer() {
    const c = CREER[S.tab] || CREER.mm;
    return '<div class="section creer-ia">' +
      '<button class="appel" data-creer style="--a1:' + c[3][0] + ';--a2:' + c[3][1] + '">' +
        (global.Art ? '<span class="ill">' + Anime.art(c[2], 56) + '</span>' : '') +
        '<span class="tx"><b>' + UI.esc(c[0]) + '</b><small>' + UI.esc(c[1]) + '</small></span>' +
        '<span class="go">' + Icon('sparkle', 22) + '</span>' +
      '</button></div>';
  }

  function bindCreer(el) {
    el.querySelectorAll('[data-creer]').forEach((b) => b.onclick = () => createFlow());
  }

  /* Le héros de la maquette : la photo en entier, qui fond dans
     un verre flouté en bas, avec deux lignes posées dessus. */
  const ACCROCHE = {
    sb: ['Toute la carte, en millilitres', 'Refais-la chez toi.'],
    ck: [null, 'Le bar, à la maison.'],
    mm: [null, 'Les quantités de mamie, à la lettre.']
  };
  function renderHero() {
    const h = HERO[S.tab], a = ACCROCHE[S.tab];
    const el = UI.$('#codexHero');
    el.className = 'hero herophoto t-' + S.tab;
    el.innerHTML =
      '<img class="hp" src="' + h.img + '" alt="">' +
      '<span class="fonte"></span>' +
      '<div class="hptx"><small>' + UI.esc(a[0] || h.eye) + '</small><b>' + UI.esc(a[1]) + '</b></div>';
  }

  /* ---------- Rendu ---------- */
  function render() {
    const app = UI.$('#codexApp');
    const ph = { sb: 'Chercher une boisson', ck: 'Chercher un cocktail', mm: 'Chercher une recette' };
    UI.$('#codexQ').placeholder = ph[S.tab] || 'Chercher';

    if (S.q) {
      const l = searchHits();
      app.innerHTML = ligneSansCafe() + '<div class="section"><div class="sechead"><h2>Recherche</h2><span>' + l.length + ' résultat' + (l.length > 1 ? 's' : '') + '</span></div>' +
        interMonBar() +
        (l.length ? '<div class="rail" style="margin-top:14px">' + l.map(card).join('') + '</div>'
                  : UI.empty('search', 'Rien trouvé', monBar()
                    ? "Rien avec ton bar. Coupe « Avec ce que j'ai » pour chercher dans tous les cocktails."
                    : "Essaie un ingrédient, un nom d'alcool, ou vide la barre.")) +
        '</div>' + boutonCreer();
      bindCards(app); bindCreer(app); bindMonBar(app); bindSansCafe(app); Imagerie.peupler(app); renderFoot(); return;
    }

    if (S.all) {
      app.innerHTML = ligneSansCafe() + allView(); bindCards(app); bindCreer(app); bindMonBar(app); bindSansCafe(app); Imagerie.peupler(app);
      app.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { S.cat[S.tab] = b.dataset.c; render(); });
      app.querySelectorAll('[data-retourwiz]').forEach((b) => b.onclick = () => { S.all = false; UI.haptic('light'); render(); hautDeListe(); });
      renderFoot(); return;
    }

    if (S.tab === 'mm') {
      app.innerHTML = recettesView();
      bindCards(app); bindRecettes(app); bindCreer(app); renderFoot();
      return;
    }
    /* La carte « Inventer avec l'IA » ferme la page à chaque étape
       (le résultat l'a déjà dans son bloc). */
    app.innerHTML = ligneSansCafe() + wizView() + (S.step === 0 ? plusFaits() : '') +
      (S.step < WIZ[S.tab].length ? boutonCreer() : '');
    bindCards(app); bindWiz(); bindCreer(app); bindSansCafe(app); renderFoot();
    Imagerie.peupler(app);
  }

  /* ============================================================
     Recettes, comme sur la maquette

     Des pastilles pour le moment (apéro, entrée, plat, dessert),
     une grande carte en tête avec « Cuisiner », puis toutes les
     recettes en grille de photos. Un cœur sur chacune.
     ============================================================ */
  const mmImg = (d) => estCreation(d) ? null : IMG['mm-' + (d.img || 'crepes-bocuse')];
  function rcarte(d, grande) {
    const k = KEY(d), on = S.fav.has(k);
    const img = mmImg(d);
    const mo = (WIZ.mm[0].opts.find((o) => o.v === d.moment) || {}).n || '';
    return '<div class="rcarte' + (grande ? ' grande' : '') + '" data-id="' + UI.attr(d.id) + '"' + A11Y(d) + '>' +
      (img ? '<img class="rp" src="' + img + '" alt="" loading="lazy">' : vignetteCreation(d, 'mm')) +
      '<span class="fonte"></span>' +
      '<button class="coeur' + (on ? ' on' : '') + '" data-fav="' + UI.attr(k) + '" aria-label="J\'aime">' + Icon('heart', 17) + '</button>' +
      '<div class="rtx">' +
        (grande ? '<small>' + (on ? 'Ton coup de cœur' : 'À la une') + '</small>' : (mo ? '<small>' + UI.esc(mo) + '</small>' : '')) +
        '<b>' + UI.esc(d.nom) + '</b>' +
        (grande ? '<span class="cuisiner">' + Icon('pot', 16) + 'Cuisiner</span>' : '') +
      '</div></div>';
  }

  function recettesView() {
    const all = ALL('mm');
    const moments = WIZ.mm[0].opts.filter((o) => o.v);
    const list = S.moment ? all.filter((d) => d.moment === S.moment) : all;
    const favs = list.filter((d) => S.fav.has(KEY(d)));
    const une = favs[0] || list[0];
    const reste = list.filter((d) => d !== une);
    return '<div class="section" style="padding-top:12px"><div class="chips">' +
        '<button class="chip ' + (!S.moment ? 'on' : '') + '" data-moment="">Tout</button>' +
        moments.map((o) => '<button class="chip ' + (S.moment === o.v ? 'on' : '') + '" data-moment="' + UI.attr(o.v) + '">' + UI.esc(o.n) + '</button>').join('') +
      '</div></div>' +
      (!S.moment || S.moment === 'plat' ? rangeeCeSoir() : '') +
      (une ? '<div class="section" style="padding-top:12px">' + rcarte(une, true) + '</div>' : '') +
      (reste.length ? '<div class="section" style="padding-top:12px"><div class="rgrille">' + reste.map((d) => rcarte(d)).join('') + '</div></div>'
        : (!une ? UI.empty('pot', 'Rien pour ce moment', 'Choisis un autre moment ou invente un plat.') : '')) +
      boutonCreer();
  }

  function bindRecettes(app) {
    app.querySelectorAll('[data-moment]').forEach((b) => b.onclick = () => {
      S.moment = b.dataset.moment || null; UI.haptic('select'); render();
    });
    app.querySelectorAll('.rcarte').forEach((c) => {
      c.onclick = (e) => { if (e.target.closest('[data-fav]')) return; openIt(c.dataset.id); };
      activable(c);
    });
    app.querySelectorAll('[data-cesoir]').forEach((b) => b.onclick = () => { UI.haptic('light'); openIt(b.dataset.cesoir); });
  }

  /* Café et bar : sous le premier choix, les boissons qu'on refait
     le plus, en carrousel. Tes favoris d'abord, puis les best-sellers. */
  function plusFaits() {
    /* Même règle que l'assistant : interrupteur actif, seulement ce
       que le bar permet de faire. */
    const all = LISTE(S.tab).filter((d) => !monBar() || doable(d, 'ck'));
    const favs = all.filter((d) => S.fav.has(KEY(d)));
    const best = all.filter((d) => !S.fav.has(KEY(d)) && (d.tag || []).some((t) => /best|classique|incontournable|iconique/i.test(t)));
    let l = favs.concat(best).concat(all.filter((d) => favs.indexOf(d) < 0 && best.indexOf(d) < 0));
    /* La météo du moment range le Café (C6) : du chaud d'abord quand
       il fait froid ou qu'il pleut, du glacé quand il fait chaud. Les
       favoris restent devant, rien n'est retiré. */
    const voulu = S.tab === 'sb' ? tempVoulue() : null;
    if (voulu) {
      const va = (d) => voulu === 'chaud' ? (d.temp2 || d.temp) === 'chaud' : /glace|mixe/.test(d.temp2 || d.temp || '');
      const nf = l.filter((d) => !S.fav.has(KEY(d)));
      l = l.filter((d) => S.fav.has(KEY(d))).concat(nf.filter(va), nf.filter((d) => !va(d)));
    }
    l = l.slice(0, 10);
    if (!l.length) return '';
    return '<div class="section"><div class="secbar"><h2>' + (favs.length ? 'Tes favoris' : 'Les plus faits') + '</h2>' +
      '<span class="mg-liens">' + (S.tab === 'ck' ? '<button class="lientout" data-recevoir>Recevoir</button>' : '') +
      '<button class="lientout" data-toutvoir>Tout voir</button></span></div>' +
      '<div class="rail pfaits">' + l.map(card).join('') + '</div></div>';
  }

  function allView() {
    /* Même règle que l'assistant et « Les plus faits » : avec
       l'interrupteur actif, seulement ce que le bar permet. */
    const all = LISTE(S.tab).filter((d) => !monBar() || doable(d, 'ck')), c = S.cat[S.tab];
    const list = c === 'all' ? all : all.filter((d) => d.cat === c);
    let chips = '<button class="chip ' + (c === 'all' ? 'on' : '') + '" data-c="all">Tout <span class="n">' + all.length + '</span></button>';
    CATLIST[S.tab]().forEach((x) => {
      const n = all.filter((d) => d.cat === x.id).length;
      chips += '<button class="chip ' + (c === x.id ? 'on' : '') + '" data-c="' + UI.attr(x.id) + '">' + x.ico + ' ' + UI.esc(x.nom) + ' <span class="n">' + n + '</span></button>';
    });
    /* Une categorie = un carrousel. Sur telephone on voit une carte
       en grand, la suivante deborde a peine ; sur grand ecran la
       carte grandit avec la fenetre au lieu de laisser du vide a
       droite. Avant, c'etait une grille de vignettes de deux cent
       dix pixels : minuscules sur ordinateur, illisibles. */
    let body = '';
    if (c === 'all') {
      CATLIST[S.tab]().forEach((x) => {
        const s = all.filter((d) => d.cat === x.id); if (!s.length) return;
        body += '<div class="section"><div class="sechead"><h2>' + x.ico + ' ' + UI.esc(x.nom) + '</h2><span>' + s.length + '</span></div>' +
          '<p class="secdesc">' + UI.esc(x.desc) + '</p>' +
          '<div class="rail">' + s.map(card).join('') + '</div></div>';
      });
    } else {
      body = '<div class="section"><div class="sechead"><h2>' + CATOBJ[c].ico + ' ' + UI.esc(CATNAME[c]) + '</h2><span>' + list.length + '</span></div>' +
        '<p class="secdesc">' + UI.esc(CATOBJ[c].desc) + '</p>' +
        '<div class="rail">' + list.map(card).join('') + '</div></div>';
    }
    return '<div class="section tout-tete"><button class="lienretour" data-retourwiz>' + Icon('back', 15) + 'Revenir à l\'assistant</button>' +
        '<span class="muted">' + all.length + ' ' + (S.tab === 'ck' ? 'cocktails' : 'boissons') + '</span></div>' +
      (S.tab === 'ck' ? '<div class="section" style="padding-top:8px">' + interMonBar() + '</div>' : '') +
      '<div style="padding-top:12px"><div class="chips">' + chips + '</div></div>' + body +
      (!all.length ? UI.empty('glass', 'Rien de faisable avec ton bar', "Coupe « Avec ce que j'ai » pour voir tous les cocktails, ou complète ton stock.") : '') +
      boutonCreer();
  }

  function countFor(idx, val) {
    const save = S.wiz[S.tab][idx];
    S.wiz[S.tab][idx] = val;
    const n = LISTE(S.tab).filter((d) => passes(d, idx + 1)).length;
    S.wiz[S.tab][idx] = save;
    return n;
  }

  function interMonBar() {
    if (S.tab !== 'ck') return '';
    const on = monBar(), n = ALL('ck').filter((d) => doable(d, 'ck')).length;
    return '<button class="monbar' + (on ? ' on' : '') + '" data-monbar role="switch" aria-checked="' + on + '">' +
      '<span class="mbtx"><b>Avec ce que j\'ai</b><small>' + (on ? n + ' cocktail' + (n > 1 ? 's' : '') + ' faisable' + (n > 1 ? 's' : '') + ' avec ton bar' : 'Tous les cocktails, même s\'il faut acheter') + '</small></span>' +
      '<span class="bascule"><i></i></span></button>';
  }

  function wizView() {
    const steps = WIZ[S.tab], chosen = S.wiz[S.tab];
    let crumbs = '';
    steps.forEach((st, i) => {
      if (i < S.step) {
        const o = st.opts.find((o) => o.v === chosen[i]);
        crumbs += '<button class="crumb" data-goto="' + i + '">' + UI.esc(st.q.replace(/\s*\?.*/, '')) + ' · <b>' + UI.esc(o ? o.n : 'Peu importe') + '</b></button>';
      } else if (i === S.step) crumbs += '<span class="crumb step">Étape ' + (i + 1) + '</span>';
      else crumbs += '<span class="crumb ghost">' + (i + 1) + '</span>';
    });

    if (S.step < steps.length) {
      const st = steps[S.step], pal = CARDCOL[S.tab];
      /* Les photos de l'assistant etaient des rendus de boisson tires
         du catalogue : jolis un par un, sans unite les uns a cote des
         autres. Les icones 3D de la maison les remplacent partout ou
         il en existe une ; les choix trop precis (gin, vodka, rhum)
         gardent leur photo, aucune icone ne les couvre. */
      const VIS_OPT = {
        'sb-temp-chaud': 'sb-chaud', 'sb-temp-glace': 'sb-glace', 'sb-temp-mixe': 'sb-mixe',
        'sb-base-cafe': 'sb-cafe', 'sb-base-lait': 'sb-lait', 'sb-base-the': 'sb-the', 'sb-base-fruit': 'sb-fruit',
        'sb-gour-leger': 'sb-leger', 'sb-gour-equilibre': 'sb-equilibre', 'sb-gour-gourmand': 'sb-gourmand',
        'ck-alcool-rhum': 'ck-rhum', 'ck-alcool-whisky': 'ck-whisky', 'ck-alcool-vodka': 'ck-vodka',
        'ck-alcool-tequila': 'ck-tequila', 'ck-alcool-gin': 'ck-gin', 'ck-alcool-autre': 'cocktails',
        'ck-humeur-frais': 'ck-frais', 'ck-humeur-tropical': 'ck-tropical', 'ck-humeur-corse': 'ck-corse',
        'ck-humeur-gourmand': 'ck-cremeux', 'ck-humeur-chic': 'ck-chic', 'ck-bar-oui': 'ck-bar-oui',
        'mm-moment-apero': 'mm-apero', 'mm-moment-entree': 'mm-entree', 'mm-moment-plat': 'mm-plat', 'mm-moment-dessert': 'mm-dessert',
        'mm-serv-chaud': 'mm-chaud', 'mm-serv-froid': 'mm-froid', 'mm-mode-four': 'mm-four', 'mm-mode-sansfour': 'mm-sansfour'
      };
      const PEU = { sb: 'peu-importe', ck: 'ck-peu-importe', mm: 'mm-peu-importe' };
      const cards = st.opts.map((o, i) => {
        const col = pal[i % pal.length];
        const n = countFor(S.step, o.v);
        /* Interrupteur « Avec ce que j'ai » : un choix qui ne mène à
           aucun cocktail faisable n'a rien à faire dans le carrousel. */
        /* Un choix qui ne mène à rien (un café chaud aux fruits, un
           cocktail infaisable avec l'interrupteur) n'est pas proposé. */
        if (!n && o.v !== null) return '';
        if (monBar() && !n) return '';
        const slug = o.v === null || o.v === 'non' ? PEU[S.tab] : VIS_OPT[o.img];
        const visuel = slug && Vis.SET.has(slug)
          ? Vis.html(slug, { classe: 'im' })
          : '<img class="im photo" src="' + IMG[o.img] + '" alt="">';
        return '<button class="opt opt3d ' + (chosen[S.step] === o.v ? 'sel' : '') +
          '" data-v="' + UI.attr(o.v === null ? '' : o.v) + '" data-null="' + (o.v === null ? 1 : 0) + '"' +
          ' style="--oa:' + col[1] + ';--ob:' + col[0] + '">' +
          '<span class="optvis">' + visuel + '</span>' +
          '<span class="opttx"><span class="nm">' + UI.esc(o.n) + '</span><span class="sb">' + UI.esc(o.s) + '</span>' +
          '<span class="cnt">' + n + ' ' + (n > 1 ? 'recettes' : 'recette') + '</span></span></button>';
      }).join('');
      return '<div class="wiz"><div class="crumbs">' + crumbs + '</div>' +
        '<div class="wizhead"><div class="num">Étape ' + (S.step + 1) + ' sur ' + steps.length + '</div><h2>' + UI.esc(st.q) + '</h2><p>' + UI.esc(st.sub) + '</p></div>' +
        interMonBar() +
        (cards ? '' : '<div class="note">Rien de faisable avec ton bar pour l\'instant. Coupe l\'interrupteur pour voir tous les cocktails, ou complète ton stock.</div>') +
        '<div class="trackwrap"><div class="track" id="codexTrack">' + cards + '</div>' +
        '<div class="arrows"><button data-ar="-1">' + Icon('back', 17) + '</button><button data-ar="1">' + Icon('next', 17) + '</button></div></div>' +
        '<div class="wizact">' + (S.step > 0 ? '<button class="btn sm" data-back="1">' + Icon('back', 15) + 'Revenir</button>' : '') +
        '<button class="btn sm" data-skip="1">Passer cette étape</button></div></div>';
    }

    const r = results();
    /* Huit d'abord ; « Voir les N » ouvre toutes les recettes exactes. */
    const max = S.pileTout ? r.exact : Math.min(r.exact, 8);
    const pile = r.list.slice(0, max), proches = r.list.slice(r.exact);
    const shown = pile.concat(proches);
    const relax = !r.list.length && monBar()
      ? '<div class="note">Rien de faisable avec ton bar pour ces choix. Coupe « Avec ce que j\'ai » pour tout voir, ou complète ton bar.</div>'
      : r.list.length < MINI && monBar()
        ? '<div class="note">Ton bar ne permet que ' + r.list.length + ' recette' + (r.list.length > 1 ? 's' : '') + ' ici. Coupe « Avec ce que j\'ai » pour en voir plus.</div>' : '';
    const reste = r.exact - pile.length;
    const more = reste > 0 ? '<p class="secdesc">' + reste + (reste > 1 ? ' autres correspondent' : ' autre correspond') + ' aussi : affine ou ouvre la liste complète.</p>' : '';
    const voirTout = reste > 0 ? '<div class="wizact" style="margin-top:12px"><button class="btn sm" data-pletout="1">Voir les ' + r.exact + '</button></div>' : '';
    const railProches = proches.length
      ? '<div class="sechead" style="margin-top:14px"><h2 style="font-size:16px">' + (pile.length ? 'Proches de ton choix' : 'Rien de pile, mais très proche') + '</h2></div>' +
        '<div class="rail">' + proches.map(card).join('') + '</div>' : '';
    return '<div class="wiz"><div class="crumbs">' + crumbs + '<button class="crumb ghost" data-reset="1">recommencer</button></div>' +
      '<div class="wizhead"><div class="num">Résultat</div><h2>' + (S.pileTout ? r.list.length : shown.length) + ' proposition' + ((S.pileTout ? r.list.length : shown.length) > 1 ? 's' : '') + ' pour toi</h2>' +
      '<p>' + (S.tab === 'ck' ? (monBar() ? 'Seulement ce que tu peux faire avec ton bar.' : 'Le badge indique si ton bar suffit.') : 'Classées par pertinence.') + '</p></div>' + interMonBar() +
      relax + more + (pile.length ? (S.pileTout && pile.length > 8
        ? '<div class="grid two tight" style="margin-top:14px">' + pile.map(card).join('') + '</div>'
        : '<div class="rail">' + pile.map(card).join('') + '</div>') : '') + voirTout + railProches +
      '<div class="wizact" style="margin-top:18px"><button class="btn sm" data-back="1">' + Icon('back', 15) + 'Changer le dernier choix</button>' +
      '<button class="btn sm primary" data-reset="1">Recommencer</button></div>' +
      boutonCreer() + '</div>';
  }

  function bindMonBar(app) {
    app.querySelectorAll('[data-monbar]').forEach((b) => b.onclick = () => {
      Store.set('ck.monBar', !monBar()); UI.haptic('select'); render();
    });
  }

  /* Changer de vue (assistant, liste complète) remonte sous la
     barre : sinon on arrivait au milieu de la nouvelle liste. */
  function hautDeListe() {
    const bar = UI.$('#codexBar'), nav = UI.$('#sousnav');
    if (!bar) return;
    const haut = nav && !nav.hidden ? nav.getBoundingClientRect().bottom + 8 : 0;
    const cible = bar.getBoundingClientRect().top + window.scrollY - haut;
    if (window.scrollY > cible) window.scrollTo({ top: Math.max(0, cible) });
  }

  function bindWiz() {
    const app = UI.$('#codexApp');
    app.querySelectorAll('[data-toutvoir]').forEach((b) => b.onclick = () => { S.all = true; render(); hautDeListe(); });
    app.querySelectorAll('[data-recevoir]').forEach((b) => b.onclick = () => { UI.haptic('light'); recevoir(); });
    app.querySelectorAll('[data-pletout]').forEach((b) => b.onclick = () => { S.pileTout = true; UI.haptic('light'); render(); });
    app.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => {
      S.pileTout = false;
      S.wiz[S.tab][S.step] = b.dataset.null === '1' ? null : b.dataset.v;
      S.step++; UI.haptic('light'); render();
      const bar = UI.$('#codexBar');
      if (bar) window.scrollTo({ top: bar.offsetTop - 1, behavior: 'smooth' });
    });
    app.querySelectorAll('[data-back]').forEach((b) => b.onclick = () => { S.pileTout = false; S.step = Math.max(0, S.step - 1); render(); });
    app.querySelectorAll('[data-skip]').forEach((b) => b.onclick = () => { S.pileTout = false; S.wiz[S.tab][S.step] = null; S.step++; render(); });
    app.querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => { S.pileTout = false; S.step = +b.dataset.goto; render(); });
    app.querySelectorAll('[data-reset]').forEach((b) => b.onclick = () => { S.pileTout = false; S.wiz[S.tab] = [null, null, null]; S.step = 0; render(); });
    bindMonBar(app);

    const tr = UI.$('#codexTrack');
    if (tr) {
      const mark = () => {
        const c = tr.scrollLeft + tr.clientWidth / 2;
        let best = null, bd = 1e9;
        Array.from(tr.children).forEach((el) => { const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - c); if (d < bd) { bd = d; best = el; } });
        Array.from(tr.children).forEach((el) => el.classList.toggle('mid', el === best));
      };
      tr.addEventListener('scroll', () => { clearTimeout(tr._t); tr._t = setTimeout(mark, 40); }, { passive: true });
      mark();
      app.querySelectorAll('[data-ar]').forEach((b) => b.onclick = () => {
        const c = tr.firstElementChild;
        tr.scrollBy({ left: +b.dataset.ar * ((c ? c.offsetWidth : 260) + 14), behavior: 'smooth' });
      });
    }
  }

  /* Deux mots de vocabulaire de bar. Personne n'a besoin de les
     connaitre pour boire le cocktail, donc ils vivent derriere un
     point d'interrogation et pas dans la fiche. */
  const VERRES =
    "Highball : le grand verre droit, celui des sodas.\n" +
    "Old fashioned : le verre bas et large, pour boire sur un gros glaçon.\n" +
    "Coupe et verre à martini : les verres à pied, servis sans glace.\n" +
    "Hurricane et tiki : les grands verres galbés des cocktails exotiques.\n" +
    "Rien de tout ça sous la main ? N'importe quel verre fait l'affaire, le goût ne change pas.";
  const TECHS =
    "Shaké : on secoue au shaker avec des glaçons, puis on filtre.\n" +
    "Remué : on tourne à la cuillère, sans secouer, pour garder le liquide limpide.\n" +
    "Construit : on verse les ingrédients directement dans le verre, dans l'ordre.\n" +
    "Pilé : on écrase d'abord les herbes ou les fruits au fond du verre.\n" +
    "Blendé : on passe le tout au blender avec de la glace.";

  /* Le pied de page ne raconte plus rien : ces précisions sont
     vraies mais ne changent rien à ce qu'on fait. Elles attendent
     derrière un point d'interrogation. */
  const FOOT = {
    sb: ["D'où viennent ces recettes",
      "Starbucks ne publie pas ses recettes. Les quantités viennent de baristas et de reconstitutions qui donnent toutes les mêmes chiffres.\nLes calories correspondent à un format Grande au lait entier."],
    ck: ['À propos des cocktails',
      "Les doses suivent la référence internationale des barmans quand elle existe. Le Coco est une invention maison.\nL'abus d'alcool est dangereux pour la santé."],
    mm: ['À propos de ces recettes',
      'Ce sont les recettes de famille, reprises telles quelles depuis Notion, photos comprises.']
  };
  function renderFoot() {
    const f = FOOT[S.tab];
    UI.$('#codexFoot').innerHTML = f
      ? '<button type="button" class="footnote" data-hint="' + UI.attr(f[1]) + '" data-hint-t="' + UI.attr(f[0]) + '">' +
          '<span class="q">?</span>' + UI.esc(f[0]) + '</button>'
      : '';
  }

  /* ============================================================
     Creer avec l'IA

     Meme moteur pour les trois onglets, seul le schema change.
     L'IA recoit le stock coche : elle propose donc quelque chose
     de faisable maintenant, pas une recette a aller acheter.
     ============================================================ */
  const bandeauCreation = (d, tab) => {
    const g = TEINTE[tab] || TEINTE.sb;
    return '<div class="mimg creation" style="--g1:' + g[0] + ';--g2:' + g[1] + '">' +
      Imagerie.vignette('plat', d.visuel || d.nom, { cle: Imagerie.cleDe('plat', d.nom), classe: 'large fondu' }) +
      '<div>' + Icon(tab === 'ck' ? 'glass' : tab === 'mm' ? 'pot' : 'coffee', 40) +
      '<b>' + UI.esc(d.nom) + '</b><small>Créé avec l\'IA</small></div></div>';
  };

  const ING = () => AI.T.arr(AI.T.obj({
    n: AI.T.str('Nom de l ingredient'),
    q: AI.T.str('Quantite precise, avec l unite')
  }), 'Tous les ingredients, avec les quantites');

  /* Les valeurs permises par l'assistant pour une clé (base, alcool,
     humeur, moment, mode) : une création les reçoit, sinon elle
     disparaît dès qu'on fait un choix dans l'assistant. */
  const OPTS = (tab, key) => {
    const st = WIZ[tab].find((x) => x.key === key);
    return st ? st.opts.map((o) => o.v).filter(Boolean) : [];
  };
  const permis = (tab, key, v) => OPTS(tab, key).indexOf(v) >= 0 ? v : null;
  /* Mêmes seuils que l'étape « Léger ou gourmand ? » (taille Grande). */
  const gourDe = (kcal) => !kcal ? null : kcal < 150 ? 'leger' : kcal <= 300 ? 'equilibre' : 'gourmand';

  const SCHEMAS = {
    sb: () => AI.T.obj({
      nom: AI.T.str('Nom court et appetissant, en francais'),
      desc: AI.T.str('Deux phrases simples : le gout et pour qui c est'),
      cat: AI.T.str('Un identifiant parmi : ' + CATS.map((c) => c.id).join(', ')),
      tag: AI.T.arr(AI.T.str(''), 'Deux mots-cles courts'),
      kcal: AI.T.int('Calories estimees pour un format Grande'),
      caf: AI.T.int('Milligrammes de cafeine, 0 si sans cafe'),
      temp2: AI.T.str('chaud, glace ou mixe'),
      base: AI.T.enu(OPTS('sb', 'base'), 'Le gout dominant : cafe, lait (sans cafe), the ou fruit'),
      ing: ING(),
      steps: AI.T.arr(AI.T.str(''), 'Les etapes dans l ordre, une phrase chacune'),
      eletta: AI.T.str('Comment faire avec une machine a cafe automatique'),
      astuce: AI.T.str('Le detail qui change tout, une phrase')
    }, ['nom', 'desc', 'cat', 'tag', 'kcal', 'base', 'ing', 'steps']),
    ck: () => AI.T.obj({
      nom: AI.T.str('Nom court du cocktail, en francais'),
      desc: AI.T.str('Deux phrases simples : le gout et le moment'),
      cat: AI.T.str('Un identifiant parmi : ' + CKCATS.map((c) => c.id).join(', ')),
      tag: AI.T.arr(AI.T.str(''), 'Deux mots-cles courts'),
      verre: AI.T.str('Type de verre'),
      tech: AI.T.str('Shake, remue, construit, pile ou blende'),
      abv: AI.T.str('Degre estime, par exemple 14 %'),
      temps: AI.T.str('Temps de preparation, par exemple 4 min'),
      alcool: AI.T.enu(OPTS('ck', 'alcool'), 'L alcool principal ; autre pour cognac, cachaca, bulles ou sans alcool'),
      humeur: AI.T.arr(AI.T.enu(OPTS('ck', 'humeur'), ''), 'Un ou deux profils de gout'),
      ing: ING(),
      steps: AI.T.arr(AI.T.str(''), 'Les etapes dans l ordre'),
      astuce: AI.T.str('Le detail qui change tout')
    }, ['nom', 'desc', 'cat', 'tag', 'alcool', 'humeur', 'ing', 'steps']),
    mm: () => AI.T.obj({
      nom: AI.T.str('Nom du plat, en francais'),
      desc: AI.T.str('Deux phrases simples'),
      cat: AI.T.str('Un identifiant parmi : ' + MMCATS.map((c) => c.id).join(', ')),
      tag: AI.T.arr(AI.T.str(''), 'Deux mots-cles courts'),
      temps: AI.T.str('Temps total, par exemple 35 min'),
      portions: AI.T.str('Pour combien de personnes'),
      four: AI.T.str('Temperature et duree du four, ou « sans four »'),
      serv: AI.T.str('chaud ou froid'),
      moment: AI.T.enu(OPTS('mm', 'moment'), 'Le moment du repas'),
      mode: AI.T.enu(OPTS('mm', 'mode'), 'four si la recette passe au four, sinon sansfour'),
      ing: ING(),
      materiel: AI.T.arr(AI.T.str(''), 'Le materiel indispensable'),
      steps: AI.T.arr(AI.T.str(''), 'Les etapes dans l ordre'),
      astuce: AI.T.str('Le conseil qui evite de rater')
    }, ['nom', 'desc', 'cat', 'tag', 'moment', 'mode', 'ing', 'steps'])
  };

  const ENVIES = {
    sb: ['Doux et crémeux', 'Bien caféiné', 'Glacé', 'Sans café', 'Peu sucré', 'De saison'],
    ck: ['Frais', 'Fort', 'Sans alcool', 'Sucré', 'Amer', 'Pétillant'],
    mm: ['Rapide', 'Réconfortant', 'Léger', 'Pour recevoir', 'Sucré', "Avec ce que j'ai"]
  };
  const TITRE_CREER = { sb: 'Inventer une boisson', ck: 'Inventer un cocktail', mm: 'Inventer un plat' };

  function createFlow() {
    if (!AI.available()) return UI.echecIA('NO_KEY', { titre: "Créer demande une clé IA" });
    const tab = S.tab;
    const envies = ENVIES[tab];

    UI.openSheet(
      Portes.tete(TITRE_CREER[tab], 'Dis ce dont tu as envie.',
        tab === 'ck' ? ['#6B2A4E', '#AE4A80'] : (tab === 'sb' ? ['#0E6E4B', '#31A876'] : ['#8A4B1E', '#C98A4A']),
        tab === 'ck' ? 'verre' : (tab === 'sb' ? 'tasse' : 'marmite')) +
      '<div class="mbody form-visuel">' +
        '<div class="chips" style="margin-bottom:12px">' +
          envies.map((e) => '<button class="chip" data-envie="' + UI.attr(e) + '">' + UI.esc(e) + '</button>').join('') +
        '</div>' +
        '<div class="champ"><span class="lb">Ton envie</span>' +
          '<input type="text" data-envietxt placeholder="' + (tab === 'mm' ? 'Un truc chaud pour ce soir' : tab === 'ck' ? 'Quelque chose de frais' : 'Un latte gourmand') + '"></div>' +
        '<label class="rowitem" style="margin-top:10px;background:var(--surface);border-radius:var(--r-md);box-shadow:var(--sh-inset)">' +
          '<input type="checkbox" data-stockonly checked style="width:20px;height:20px;accent-color:var(--accent)">' +
          '<span class="tx"><b>Seulement avec ce que j\'ai</b><small>Sinon l\'IA peut proposer une course</small></span></label>' +
        '<button class="btn primary block lg" style="margin-top:16px" data-go>' + Icon('sparkle', 18) + 'Créer' + '</button>' +
        '<div data-out style="margin-top:14px"></div>' +
      '</div>',
      { onMount: (sh) => {
          const txt = sh.querySelector('[data-envietxt]'), out = sh.querySelector('[data-out]');
          sh.querySelectorAll('[data-envie]').forEach((b) => b.onclick = () => {
            b.classList.toggle('on');
            const on = Array.from(sh.querySelectorAll('[data-envie].on')).map((x) => x.dataset.envie);
            txt.value = on.join(', ');
          });
          sh.querySelector('[data-go]').onclick = async () => {
            const btn = sh.querySelector('[data-go]');
            btn.classList.add('is-loading');
            out.innerHTML = UI.thinking('L\'IA cherche trois idées…');
            try {
              const trois = await proposerTrois(tab, txt.value.trim(), sh.querySelector('[data-stockonly]').checked);
              btn.classList.remove('is-loading');
              montrerPropositions(sh, out, tab, trois, sh.querySelector('[data-stockonly]').checked);
            } catch (e) {
              btn.classList.remove('is-loading');
              out.innerHTML = UI.empty('alert', 'Ça n\'a pas marché', AI.humanError(e));
            }
          };
        } }
    );
  }

  /* ============================================================
     Trois idées, en carrousel

     Une seule proposition, c'est à prendre ou à laisser. Trois,
     on choisit. Chaque carte porte son image, fabriquée à la
     volée, et on les fait défiler du pouce.
     ============================================================ */
  const QUOI = { sb: 'une boisson', ck: 'un cocktail', mm: 'une recette' };

  async function proposerTrois(tab, envie, seulementStock) {
    const dispo = Array.from(S.stock[tab]).map((k) => STOCKNAME[tab][k]).filter(Boolean);
    const dejaLa = ALL(tab).map((d) => d.nom).slice(0, 60).join(', ');

    const res = await AI.json(
      'Propose trois idées différentes de ' + QUOI[tab] + '.\n\n' +
      (envie ? 'ENVIE : ' + envie + '\n\n' : '') +
      'CE QUE J AI SOUS LA MAIN : ' + (dispo.length ? dispo.join(', ') : 'rien de precise') + '\n' +
      (seulementStock
        ? "Regle absolue : n'utilise que des ingredients de cette liste, plus l'eau, le sel, le poivre et le sucre.\n"
        : 'Tu peux ajouter au maximum deux ingredients absents de la liste.\n') +
      'A NE PAS REPROPOSER : ' + dejaLa + '\n\n' +
      'Trois idees vraiment differentes les unes des autres. Pour chacune, un nom court, ' +
      'une phrase de description, et les ingredients principaux. Reponds en francais.',
      AI.T.obj({ idees: AI.T.arr(AI.T.obj({
        nom: AI.T.str('Nom court et appetissant'),
        desc: AI.T.str('Une phrase : le gout et le moment'),
        ingredients: AI.T.arr(AI.T.str(''), 'Quatre a six ingredients principaux'),
        temps: AI.T.str('Temps de preparation'),
        visuel: AI.T.str('Le plat decrit pour une photo : couleurs, texture, dressage')
      })) }), { cache: false, temperature: 1 });

    return (res.idees || []).slice(0, 3);
  }

  function montrerPropositions(sh, out, tab, idees, seulementStock) {
    if (!idees.length) { out.innerHTML = UI.empty('search', 'Rien trouvé', 'Reformule ton envie.'); return; }

    out.innerHTML =
      '<h4 style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin:16px 0 8px">Trois idées</h4>' +
      '<div class="carrousel">' + idees.map((x, i) =>
        '<div class="carteidee" data-idee="' + i + '">' +
          '<div class="visuel">' +
            Imagerie.vignette('plat', x.visuel || x.nom, { classe: 'large', cle: Imagerie.cleDe('plat', x.nom) }) +
          '</div>' +
          '<div class="corps">' +
            '<b>' + UI.esc(x.nom) + '</b>' +
            '<small>' + UI.esc(x.desc || '') + '</small>' +
            '<div class="puces">' + (x.ingredients || []).slice(0, 3).map((g) =>
              '<span>' + UI.esc(g) + '</span>').join('') + '</div>' +
            '<span class="cta">' + Icon('check', 15) + 'Choisir</span>' +
          '</div>' +
        '</div>').join('') + '</div>';

    Imagerie.peupler(out, { generer: true, max: 3 });

    out.querySelectorAll('[data-idee]').forEach((b) => b.onclick = async () => {
      const x = idees[+b.dataset.idee];
      b.querySelector('.cta').innerHTML = UI.thinking('Je détaille…');
      try {
        const d = await detailler(tab, x, seulementStock);
        UI.closeSheet();
        openIt(d.id);
        UI.toast('Ajouté à ' + (tab === 'sb' ? 'Café' : tab === 'ck' ? 'Bar' : 'Recettes'));
        if (global.Game) Game.award('creation', 12);
      } catch (e) {
        b.querySelector('.cta').innerHTML = Icon('alert', 15) + 'Réessayer';
        UI.echecIA(e, { titre: "La création n'a pas abouti" });
      }
    });
  }

  /* Une idée retenue devient une fiche complète. */
  async function detailler(tab, idee, seulementStock) {
    /* La case « Seulement avec ce que j'ai » vaut aussi pour la
       recette détaillée, pas seulement pour les trois idées. */
    return creerAvecIA(tab, idee.nom + '. ' + (idee.desc || '') +
      ' Ingredients principaux : ' + (idee.ingredients || []).join(', ') + '.', !!seulementStock, idee);
  }

  async function creerAvecIA(tab, envie, seulementStock, idee) {
    const dispo = Array.from(S.stock[tab]).map((k) => STOCKNAME[tab][k]).filter(Boolean);
    const dejaLa = ALL(tab).map((d) => d.nom).slice(0, 60).join(', ');
    const quoi = tab === 'sb' ? 'une boisson de type Starbucks, faisable a la maison'
               : tab === 'ck' ? 'un cocktail'
               : 'une recette de cuisine familiale';

    const prompt =
      'Invente ' + quoi + '.\n\n' +
      (envie ? 'ENVIE : ' + envie + '\n\n' : '') +
      'CE QUE J AI SOUS LA MAIN : ' + (dispo.length ? dispo.join(', ') : 'rien de precise') + '\n' +
      (seulementStock
        ? "Regle absolue : n'utilise que des ingredients de cette liste, plus l'eau, le sel, le poivre et le sucre. Si c'est impossible, fais au plus simple avec ce qui est disponible.\n"
        : "Tu peux ajouter au maximum deux ingredients qui ne sont pas dans la liste.\n") +
      'A NE PAS REPROPOSER : ' + dejaLa + '\n\n' +
      "Ecris en francais simple, comme pour quelqu'un qui debute. Pas de jargon : si un terme technique est indispensable, explique-le dans la meme phrase. " +
      'Les quantites doivent etre precises et realistes. Reponds uniquement avec les champs demandes.';

    const res = await AI.json(prompt, SCHEMAS[tab](), { cache: false, temperature: 1 });

    /* On range la creation exactement comme une fiche d'origine :
       meme forme, donc elle marche partout sans cas particulier. */
    const cats = tab === 'sb' ? CATS : tab === 'ck' ? CKCATS : MMCATS;
    const cat = cats.some((c) => c.id === res.cat) ? res.cat : cats[0].id;
    const base = {
      tab: tab, cree: true, cat: cat,
      nom: res.nom, desc: res.desc,
      tag: (res.tag || []).slice(0, 1).concat(['Ma création']),
      ing: (res.ing || []).map((i) => ({ n: i.n, q: i.q, t: i.q, g: i.q, v: i.q })),
      steps: res.steps || [],
      astuce: res.astuce || ''
    };
    /* Ce qu'il faut au placard ou au garde-manger, déduit des
       ingrédients : sans ça, une création passait toujours pour
       faisable. */
    base.sk = skDepuis(tab, base.ing);
    if (tab === 'sb') Object.assign(base, {
      statut: 'creation', kcal: res.kcal || 0, caf: res.caf || 0,
      temp2: ['chaud', 'glace', 'mixe'].indexOf(res.temp2) >= 0 ? res.temp2 : 'chaud',
      temp: res.temp2 === 'glace' ? 'froid' : 'chaud',
      base: permis('sb', 'base', res.base) || ((res.caf || 0) > 0 ? 'cafe' : null),
      gour: gourDe(res.kcal),
      eletta: res.eletta || 'À adapter selon ta machine.'
    });
    if (tab === 'ck') {
      const hum = [].concat(res.humeur || []).filter((h) => permis('ck', 'humeur', h));
      Object.assign(base, {
        ico: '', verre: res.verre || 'Highball', tech: res.tech || 'Construit',
        abv: res.abv || 'degré inconnu', temps: res.temps || '5 min',
        alcool: permis('ck', 'alcool', res.alcool) || 'autre',
        humeur: hum.length ? hum : null
      });
    }
    if (tab === 'mm') {
      const four = res.four || 'sans four';
      Object.assign(base, {
        emoji: '', temps: res.temps || '30 min', portions: res.portions || '4 personnes',
        four: four, serv: res.serv === 'froid' ? 'froid' : 'chaud',
        moment: permis('mm', 'moment', res.moment) || (cat === 'mamie-sucre' ? 'dessert' : 'plat'),
        mode: permis('mm', 'mode', res.mode) || (/sans/i.test(four) ? 'sansfour' : 'four'),
        materiel: res.materiel || [], notion: ''
      });
    }

    if (idee && idee.visuel) base.visuel = idee.visuel;
    const saved = Store.add('creations', base);
    render();
    /* L'image du plat part en fond : la fiche s'ouvre tout de
       suite, la photo arrive quelques secondes plus tard. */
    Imagerie.obtenir(tab === 'ck' ? 'boisson' : tab === 'sb' ? 'boisson' : 'plat',
      base.visuel || base.nom, { cle: Imagerie.cleDe('plat', base.nom) });
    return saved;
  }

  function supprimerCreation(id) {
    Store.del('creations', id);
    UI.closeSheet();
    UI.toast('Création supprimée');
    render();
  }

  const TAILLE = { t: ['Tall', 355 / 473], g: ['Grande', 1], v: ['Venti', 591 / 473] };

  /* ============================================================
     Pour le journal d'Alimentation

     « J'ai bu ça / J'ai mangé ça » consigne la fiche sans quitter
     Manger. Il faut donc des calories pour chaque fiche :
       - Café : les kcal de la fiche (Grande), ramenées à la taille
         choisie, et la caféine selon le nombre de shots ;
       - Bar : estimées dose par dose (un gin à 40 % pèse environ
         22 kcal le centilitre, un sirop 28, un jus 4,5) ;
       - Recettes : estimées ingrédient par ingrédient, divisées
         par le nombre de parts.
     Une estimation impossible ne devient jamais 0 kcal : la ligne
     part au journal avec le badge « à estimer ».
     ============================================================ */
  const nombre = (q) => {
    const m = /(\d+(?:[.,]\d+)?)(?:\s*(?:à|-)\s*(\d+(?:[.,]\d+)?))?/.exec(String(q || ''));
    if (!m) return null;
    const a = parseFloat(m[1].replace(',', '.')), b = m[2] ? parseFloat(m[2].replace(',', '.')) : null;
    return b ? (a + b) / 2 : a;
  };

  /* kcal par centilitre, par clé du Bar. */
  const KCAL_CL = {
    'rhum-overproof': 35, 'bourbon': 24, 'rye': 24, 'cognac': 24, 'vin-rouge': 8.5, 'vermouth-rouge': 14, 'vermouth-sec': 11,
    'campari': 24, 'aperol': 13, 'lillet': 12, 'amaro': 25, 'absinthe': 30, 'angostura': 0, 'prosecco': 8, 'champagne': 8,
    'citron-vert': 2.5, 'citron-jaune': 2.5, 'creme-coco': 30, 'creme-liquide': 30, 'lait': 6.5, 'lait-concentre': 32,
    'eau-gazeuse': 0, 'tonic': 3.5, 'cola': 4.2, 'ginger-beer': 4, 'limonade': 4, 'soda-pamplemousse': 4, 'espresso': 0.2,
    'jus-tomate': 2, 'fleur-oranger': 0, 'puree-peche': 6, 'mangue': 6
  };
  const SPIRITUEUX = /^(gin|vodka|rhum-blanc|rhum-ambre|tequila|mezcal|whisky|cachaca|pisco)$/;
  const PAR_NOM = [
    [/eau gazeuse|eau petillante|glace|glacon|zeste|feuille|angostura|bitter|sel |pincee/, 0],
    [/rhum|gin|vodka|tequila|mezcal|whisky|bourbon|cognac|cachaca|pisco|brandy/, 22],
    [/liqueur|triple sec|cointreau|baileys|amaretto|kahlua|curacao|chartreuse|creme de/, 32],
    [/sirop|grenadine|miel|agave|orgeat/, 28], [/vermouth|lillet|porto/, 13], [/campari|aperol|amaro/, 20],
    [/champagne|prosecco|cremant|vin /, 8], [/creme|coco/, 30], [/lait/, 6.5], [/citron/, 2.5],
    [/jus|puree|nectar/, 4.5], [/tonic|soda|limonade|cola|ginger/, 4]
  ];
  /* Une dose en centilitres : « 3 cl », « 45 ml », « 1 trait ». */
  function enCl(q, k, nom) {
    const t = Vis.norm(q || '');
    const n = nombre(t);
    if (/trait|goutte|dash/.test(t)) return 0.1 * (n || 1);
    if (n != null && /\bcl\b/.test(t)) return n;
    if (n != null && /\bml\b/.test(t)) return n / 10;
    if (n != null && /c\.? ?a soupe|cuillere a soupe/.test(t)) return 1.5 * n;
    if (n != null && /c\.? ?a cafe|cuillere a cafe/.test(t)) return 0.5 * n;
    /* « Compléter » de soda ou de bulles : un allongement moyen. */
    if (/complet|allonger|top|remplir/.test(t) && /tonic|soda|cola|ginger|limonade|gazeuse|prosecco|champagne/.test(Vis.norm((k || '') + ' ' + (nom || '')))) return 8;
    return null;
  }
  function kcalCocktail(d) {
    let tot = 0, lu = 0, caf = 0;
    (d.ing || []).forEach((i) => {
      if (i.opt) return;
      const k = i.k, nom = Vis.norm(i.n || '');
      if (k === 'blanc-oeuf') { tot += 17 * (nombre(i.q) || 1); lu++; return; }
      if (k === 'oeuf') { tot += 75 * (nombre(i.q) || 1); lu++; return; }
      const cl = enCl(i.q, k, i.n);
      if (cl == null) return;
      let par = k && KCAL_CL[k] != null ? KCAL_CL[k] : (k && SPIRITUEUX.test(k) ? 22 : null);
      if (par == null && k && /^(liqueur|triple|creme-c|creme-m|chambord|amaretto|maraschino|sureau|chartreuse|blue)/.test(k)) par = 32;
      if (par == null && k && /^(sirop|grenadine|sucre)/.test(k)) par = 28;
      if (par == null && k && /^(jus|fruit)/.test(k)) par = 4.5;
      if (par == null) { const r = PAR_NOM.find((x) => x[0].test(nom + ' ')); par = r ? r[1] : null; }
      if (par == null) return;
      tot += cl * par; lu++;
      if (k === 'espresso' || /espresso|cafe/.test(nom)) caf += Math.round(cl / 3 * 75);
    });
    return { kcal: lu ? Math.round(tot) : null, caf: caf };
  }

  /* kcal pour 100 g, par mot du nom de l'ingrédient (sans accents). */
  const KCAL100 = [
    [/(^| )(sucre|cassonade|vergeoise)/, 400], [/(^| )(sel|poivre|levure|bicarbonate|gelatine|eau|vanille|cannelle|muscade|thym|laurier|persil|ail|herbes|epices?|bouquet|estragon|basilic|ciboulette|fleur d oranger)( |$)/, 0],
    [/miel|sirop/, 320], [/beurre|margarine/, 745], [/huile/, 900], [/chocolat|nesquik|cacao/, 540], [/mascarpone/, 430],
    [/creme/, 300], [/parmesan|gruyere|comte|emmental|cheddar|fromage|mozzarella|raclette|chevre|feta/, 370],
    [/lait concentre/, 320], [/lait de coco/, 200], [/(^| )lait/, 55], [/oeuf/, 145], [/speculoos|biscuit|boudoir|cookie|galette/, 470],
    [/cacahuete|amande|noisette|(^| )noix|pistache/, 600], [/farine|maizena|fecule|semoule|chapelure/, 360], [/(^| )pates?|feuilletee|brisee/, 380],
    [/(^| )riz/, 350], [/pommes? de terre/, 80], [/lardon|bacon|chorizo|saucisse|lard/, 300], [/jambon/, 120],
    [/boeuf|veau|porc|agneau|viande|canard|roti/, 200], [/poulet|dinde/, 150], [/poisson|saumon|thon|cabillaud/, 150],
    [/(^| )mais/, 90], [/carotte|oignon|echalote|poireau|(^| )chou/, 38],
    [/tomate|courgette|salade|champignon|poivron|aubergine|epinard|betterave|asperge|concombre|haricot|legume/, 25],
    [/rhum|cognac|whisky|calvados|kirsch|liqueur|armagnac/, 230], [/(^| )vin|madere|marsala|porto|biere|cidre/, 80],
    [/compote|confiture/, 200], [/yaourt/, 60], [/pomme|poire|banane|fruit|fraise|framboise|orange|citron|abricot/, 55]
  ];
  function grammes(q, nom) {
    const t = Vis.norm(q || '');
    let m = /\((\d+(?:[.,]\d+)?)\s*g\)/.exec(t);
    if (m) return parseFloat(m[1].replace(',', '.'));
    const n = nombre(t);
    if (n == null) return null;
    if (/\bkg\b/.test(t)) return n * 1000;
    if (/\bg\b|gramme/.test(t)) return n;
    if (/\bml\b/.test(t)) return n;
    if (/\bcl\b/.test(t)) return n * 10;
    if (/\b(l|litre)s?\b/.test(t)) return n * 1000;
    if (/soupe/.test(t)) return n * 15;
    if (/cafe/.test(t)) return n * 5;
    if (/sachet/.test(t)) return n * 8;
    if (/oeuf/.test(nom)) return n * 55;
    return null;
  }
  function kcalRecette(d) {
    let tot = 0, lu = 0;
    (d.ing || []).forEach((i) => {
      const part = String(i.n || '').split('·');
      const nom = Vis.norm(part[part.length - 1]);
      const r = KCAL100.find((x) => x[0].test(nom));
      if (!r) return;
      if (r[1] === 0) return;
      const g = grammes(i.q, nom);
      if (g == null) return;
      tot += g * r[1] / 100; lu++;
    });
    const p = nombre(d.portions);
    const parts = p && p > 0 ? p : (d.cat === 'mamie-sucre' ? 8 : 4);
    /* « 4 crêpes », « 30 cookies » : la part est une crêpe, un cookie. */
    const u = /crepe|cookie|part|piece|tranche|verrine/.exec(Vis.norm(d.portions || ''));
    return { kcal: lu && tot > 0 ? Math.round(tot / parts) : null, parts: parts, unite: u ? u[0].replace('crepe', 'crêpe').replace('piece', 'pièce') : 'portion' };
  }

  /* La caféine d'une boisson du Café, à la taille choisie. Les
     données sont pour un Grande ; un Tall a souvent un shot de
     moins, un Venti chaud parfois un de plus. */
  function cafSB(d, size) {
    if (!d.caf) return 0;
    const esp = (d.ing || []).find((i) => /espresso|shot/i.test((i.n || '') + ' ' + (i.g || '')));
    const shots = (x) => nombre(String(x || '').replace(/[^\d,.\s]/g, ' '));
    if (esp && shots(esp.g) && shots(esp[size])) return Math.round(d.caf * shots(esp[size]) / shots(esp.g));
    return Math.round(d.caf * (TAILLE[size] || TAILLE.g)[1]);
  }

  /* L'entrée prête pour Food.quickAdd. */
  function pourJournal(tab, id, opts) {
    const o = opts || {};
    const d = ALL(tab).find((x) => x.id === id);
    if (!d) return null;
    if (tab === 'sb') {
      const size = o.size || S.size || 'g', f = TAILLE[size] || TAILLE.g;
      return { nom: d.nom + ' · ' + f[0], kcal: d.kcal != null ? Math.round(d.kcal * f[1]) : null, caf: cafSB(d, size),
        qty: 1, unit: 'boisson', src: 'codex', zeroOk: d.kcal === 0 || (d.kcal != null && d.kcal < 20),
        codex: { tab: 'sb', id: d.id, size: size } };
    }
    if (tab === 'ck') {
      const e = kcalCocktail(d);
      const v = verresCocktail(d);
      return Object.assign({ nom: d.nom, kcal: e.kcal, caf: e.caf || 0, qty: 1, unit: 'verre', src: 'codex', estime: true, codex: { tab: 'ck', id: d.id } },
        v > 0 ? { verres: v } : {});
    }
    const e = kcalRecette(d), n = o.parts || 1;
    return { nom: d.nom, kcal: e.kcal != null ? Math.round(e.kcal * n) : null, qty: n, unit: e.unite, src: 'codex', estime: true, codex: { tab: 'mm', id: d.id } };
  }

  /* Le bloc « J'ai bu ça / J'ai mangé ça » de la fiche. */
  function blocJournal(d) {
    const e = pourJournal(S.tab, d.id, { size: S.size, parts: 1 });
    const verbe = S.tab === 'mm' ? 'J\'ai mangé ça' : 'J\'ai bu ça';
    const kc = e && e.kcal != null ? (e.estime ? 'env. ' : '') + UI.fmt.n(e.kcal) + ' kcal' : 'calories à estimer';
    return '<div class="journalfiche" data-journal>' +
      (S.tab === 'mm' ? '<div class="parts" role="group" aria-label="Portions">' +
        [0.5, 1, 2].map((n) => '<button class="' + (n === 1 ? 'on' : '') + '" data-parts="' + n + '">' + (n === 0.5 ? '½' : n) + '</button>').join('') +
        '<span>' + UI.esc(e.unit || 'portion') + '</span></div>' : '') +
      '<button class="btn primary block" data-addfood>' + Icon('plus', 17) + '<span>' + verbe + '</span><small data-kc>' + UI.esc(kc) + '</small></button>' +
    '</div>';
  }

  /* Le sélecteur de taille, dans la fiche Café. */
  const tailles = () => '<div class="seg tailles" role="group" aria-label="Taille">' +
    ['t', 'g', 'v'].map((k) => '<button class="' + (S.size === k ? 'on' : '') + '" data-taille="' + k + '">' + TAILLE[k][0] +
      '<small>' + SIZENAME[k].split('· ')[1] + '</small></button>').join('') + '</div>';

  /* ---------- Fiche ---------- */
  function openIt(id) {
    const d = ALL(S.tab).find((x) => x.id === id);
    if (!d) return;
    const tab = S.tab;
    let body = tab === 'sb' ? sheetSB(d) : tab === 'ck' ? sheetCK(d) : sheetMM(d);
    if (estCreation(d)) body += '<div class="mbody" style="padding-top:0">' +
      '<button class="btn danger block" data-delcrea>' + Icon('trash', 16) + 'Supprimer ce que j\'ai créé</button></div>';
    UI.openSheet(body, {
      onMount: (s) => {
        /* Les vignettes du placard se remplissent en arriere-plan. */
        Imagerie.peupler(s);
        let parts = 1;
        const majKcal = () => {
          const e = pourJournal(tab, d.id, { size: S.size, parts: parts });
          const kc = s.querySelector('[data-kc]');
          if (kc && e) kc.textContent = e.kcal != null ? (e.estime ? 'env. ' : '') + UI.fmt.n(e.kcal) + ' kcal' : 'calories à estimer';
        };
        /* Tall, Grande, Venti : la composition, les kcal et la
           caféine suivent, sans quitter la fiche. */
        s.querySelectorAll('[data-taille]').forEach((b) => b.onclick = () => {
          S.size = b.dataset.taille; Store.set('codexSize', S.size); UI.haptic('select');
          s.querySelectorAll('[data-taille]').forEach((x) => x.classList.toggle('on', x === b));
          const c = s.querySelector('[data-compo]'); if (c) { c.innerHTML = compoSB(d); Imagerie.peupler(c); }
          const n = s.querySelector('[data-nums]'); if (n) n.innerHTML = numsSB(d);
          majKcal();
        });
        s.querySelectorAll('[data-parts]').forEach((b) => b.onclick = () => {
          parts = +b.dataset.parts; UI.haptic('select');
          s.querySelectorAll('[data-parts]').forEach((x) => x.classList.toggle('on', x === b));
          majKcal();
        });
        /* Consigner sans changer d'écran : la fiche reste ouverte,
           le bouton confirme, le toast propose d'aller voir. */
        const b = s.querySelector('[data-addfood]');
        if (b) b.onclick = () => {
          const e = pourJournal(tab, d.id, { size: S.size, parts: parts });
          if (!e || !global.Food) return;
          Food.quickAdd(e);
          b.classList.add('fait');
          b.innerHTML = Icon('check', 17) + '<span>Ajouté au journal</span>';
          setTimeout(() => { if (b.isConnected) { b.classList.remove('fait'); b.innerHTML = Icon('plus', 17) + '<span>' + (tab === 'mm' ? 'J\'ai mangé ça' : 'J\'ai bu ça') + '</span><small data-kc></small>'; majKcal(); } }, 2600);
        };
        const del = s.querySelector('[data-delcrea]');
        if (del) del.onclick = () => supprimerCreation(d.id);
        const cu = s.querySelector('[data-cuisine]');
        if (cu) cu.onclick = () => { UI.closeSheet(); setTimeout(() => modeCuisine(d), 220); };
      }
    });
    /* Plus de `codex-open` dans le journal (B5) : chaque fiche ouverte
       repoussait les 800 entrées au serveur et chassait celles qui
       comptent. Un compteur local suffit à Progression. */
    Store.set('dernier.codexVus', (Number(Store.get('dernier.codexVus', 0)) || 0) + 1);
  }

  /* ============================================================
     Une ligne d'ingrédient

     Chaque ingrédient porte sa vignette. Une liste de courses en
     texte pur se lit mal ; avec les images, on repère d'un coup
     d'œil ce qu'on a déjà dans le placard.
     ============================================================ */
  function ligneIngredient(nom, quantite, note, pastille, sansImage) {
    /* « Gâteau · Œufs » : on cherche l'image de l'ingrédient, pas
       celle de la partie de la recette. */
    const part = String(nom || '').split('·');
    const coeur = part[part.length - 1].trim();
    const slug = sansImage ? null : Vis.trouve(coeur, 'ingredient');
    if (!slug) {
      return '<div class="carteing texte">' +
        '<span class="tx"><b>' + UI.esc(nom) + '</b>' + (pastille || '') + '</span>' +
        '<span class="qt">' + UI.esc(quantite || note || '') + '</span>' +
      '</div>';
    }
    return '<div class="carteing">' +
      '<span class="vis">' + Vis.html(slug) + (pastille || '') + '</span>' +
      '<span class="tx"><b>' + UI.esc(part.length > 1 ? coeur : nom) + '</b>' +
      '<small>' + UI.esc(quantite || note || '') + (part.length > 1 ? ' · ' + UI.esc(part[0].trim().toLowerCase()) : '') + '</small></span>' +
    '</div>';
  }

  /* Les ingredients ne sont plus une liste : ce sont des cartes,
     avec la photo de l'ingredient dessus. « Vin blanc » sur une
     ligne de texte ne dit rien ; une bouteille de blanc, si.
     Les photos viennent de la photothèque libre, sans clé. */
  const grilleIngredients = (html, texte) => '<div class="grilleing' + (texte ? ' texte' : '') + '">' + html + '</div>';

  const mimg = (img, cover) => '<div class="mimg' + (cover ? ' cover' : '') + '"><img class="bg" src="' + img + '" alt=""><img src="' + img + '" alt=""></div>';
  const tagsOf = (d) => '<div class="mtags">' + d.tag.map((t, i) => '<span class="tg ' + (i % 2 ? 'b' : '') + '">' + UI.esc(t) + '</span>').join('') + '</div>';
  /* Ce qui manque, et par quoi le remplacer. La table locale
     (SUBSTITUTS) répond sans IA ; « tu en as » quand le
     remplaçant est coché dans ton stock. */
  function stockLine(d) {
    const ms = missing(d, S.tab);
    if (!ms.length) return '<div class="warn good"><b>Tu as tout ce qu\'il faut.</b></div>';
    const T = (typeof SUBSTITUTS !== 'undefined' && SUBSTITUTS[S.tab]) || {};
    const lignes = ms.map((k) => {
      const l = T[k] || [];
      const dispo = l.find((x) => x.k && S.stock[S.tab].has(x.k));
      const choix = dispo || l[0];
      return '<li><b>' + UI.esc(STOCKNAME[S.tab][k] || k) + '</b>' +
        (choix ? '<span class="par">' + Icon('next', 12) + UI.esc(choix.t) + (dispo ? ' <em>tu en as</em>' : '') + '</span>' : '') + '</li>';
    }).join('');
    return '<div class="warn manque"><b>Il te manque ' + ms.length + ' chose' + (ms.length > 1 ? 's' : '') + '</b>' +
      '<ul class="substituts">' + lignes + '</ul></div>';
  }

  const compoSB = (d) => '<h4>Composition <span class="sz">' + SIZENAME[S.size] + '</span></h4>' +
    grilleIngredients(d.ing.map((i) => ligneIngredient(i.n, i[S.size], i.note, '', estCreation(d))).join(''), estCreation(d));
  const numsSB = (d) => {
    const f = TAILLE[S.size] || TAILLE.g;
    return '<div class="num"><b>' + (d.kcal != null ? Math.round(d.kcal * f[1]) : '?') + '</b><span>kcal</span></div>' +
      '<div class="num"><b>' + cafSB(d, S.size) + '</b><span>mg caféine</span></div>' +
      '<div class="num"><b>' + (d.temp2 === 'mixe' ? 'Mixé' : d.temp2 === 'chaud' ? 'Chaud' : 'Glacé') + '</b><span>service</span></div>' +
      '<div class="num"><b>' + d.ing.length + '</b><span>ingrédients</span></div>';
  };
  function sheetSB(d) {
    const b = estCreation(d) ? 'Ma création' : BADGE[d.statut];
    return (estCreation(d) ? bandeauCreation(d, 'sb') : mimg(IMG[d.id])) + '<div class="mbody">' +
      '<div class="mcat">' + ((CATOBJ[d.cat] || {}).ico || '') + ' ' + UI.esc(CATNAME[d.cat] || '') + (b ? ' · ' + b : '') + '</div><h2>' + UI.esc(d.nom) + '</h2>' + tagsOf(d) +
      '<p class="mdesc">' + UI.esc(d.desc) + '</p>' +
      tailles() +
      '<div class="nums" data-nums>' + numsSB(d) + '</div>' +
      blocJournal(d) +
      stockLine(d) +
      '<div class="blk" data-compo>' + compoSB(d) + '</div>' +
      '<div class="blk"><h4>Ordre d\'assemblage</h4><ol class="steps">' + d.steps.map((s) => '<li>' + UI.esc(s) + '</li>').join('') + '</ol></div>' +
      '<div class="machbox"><h4>Sur la Eletta Explore</h4><p>' + UI.esc(d.eletta) + '</p></div>' +
      '<div class="tipbox"><h4>Le détail qui change tout</h4><p>' + UI.esc(d.astuce) + '</p></div></div>';
  }

  function sheetCK(d) {
    return (estCreation(d) ? bandeauCreation(d, 'ck') : IMG['ck-' + d.id] ? mimg(IMG['ck-' + d.id]) : bandeauCK(d)) + '<div class="mbody">' +
      '<div class="mcat">' + ((CATOBJ[d.cat] || {}).ico || '') + ' ' + UI.esc(CATNAME[d.cat] || '') + '</div><h2>' + d.ico + ' ' + UI.esc(d.nom) + '</h2>' + tagsOf(d) +
      '<p class="mdesc">' + UI.esc(d.desc) + '</p>' +
      '<div class="nums"><div class="num"><b>' + UI.esc(d.verre) + '</b><span>à servir dans' + UI.hint(VERRES, 'Les verres') + '</span></div>' +
      '<div class="num"><b>' + UI.esc(d.tech) + '</b><span>façon de faire' + UI.hint(TECHS, 'Les gestes') + '</span></div>' +
      '<div class="num"><b>' + UI.esc(d.abv) + '</b><span>alcool</span></div>' +
      '<div class="num"><b>' + UI.esc(d.temps) + '</b><span>à préparer</span></div></div>' +
      blocJournal(d) +
      stockLine(d) +
      '<div class="blk"><h4>Composition</h4>' +
      grilleIngredients(d.ing.map((i) => {
        const st = (!i.k || i.opt) ? '' : (S.stock.ck.has(i.k) ? '<span class="pill y">OK</span>' : '<span class="pill n">manque</span>');
        return ligneIngredient(i.n, i.q, i.opt ? 'optionnel' : '', st, estCreation(d));
      }).join(''), estCreation(d)) + '</div>' +
      '<div class="blk"><h4>Préparation</h4><ol class="steps">' + d.steps.map((s) => '<li>' + UI.esc(s) + '</li>').join('') + '</ol></div>' +
      '<div class="tipbox"><h4>Le détail qui change tout</h4><p>' + UI.esc(d.astuce) + '</p></div></div>';
  }

  /* Les repères d'une recette, sans les cases vides : une recette
     de famille n'a pas toujours sa durée ni son nombre de parts, et
     trois tirets côte à côte ne disaient rien. */
  function numsMM(d) {
    const vide = (v) => !v || /^[\s\u2014\u2013-]*$/.test(String(v));
    const l = [[d.temps, 'durée'], [d.portions, 'pour'], [d.four, 'four'], [d.serv === 'chaud' ? 'Chaud' : 'Froid', 'service']]
      .filter((x) => !vide(x[0]));
    /* Une case seule (« Chaud ») ne vaut pas un bloc entier. */
    if (l.length < 2) return '';
    return '<div class="nums n' + l.length + '">' + l.map((x) => '<div class="num"><b>' + UI.esc(x[0]) + '</b><span>' + x[1] + '</span></div>').join('') + '</div>';
  }
  function sheetMM(d) {
    const img = IMG['mm-' + (d.img || 'crepes-bocuse')];
    return (estCreation(d) ? bandeauCreation(d, 'mm') : mimg(img, true)) + '<div class="mbody">' +
      '<div class="mcat">' + ((CATOBJ[d.cat] || {}).ico || '') + ' ' + UI.esc(CATNAME[d.cat] || '') + '</div><h2>' + d.emoji + ' ' + UI.esc(d.nom) + '</h2>' + tagsOf(d) +
      '<p class="mdesc">' + UI.esc(d.desc) + '</p>' +
      numsMM(d) +
      blocJournal(d) +
      ((d.steps || []).length > 1 ? '<button class="btn soft block mg-cuisiner" data-cuisine>' + Icon('pot', 17) + 'Cuisiner pas à pas</button>' : '') +
      stockLine(d) +
      '<div class="blk"><h4>Ingrédients</h4>' +
      grilleIngredients(d.ing.map((i) => ligneIngredient(i.n, i.q, '', '', estCreation(d))).join(''), estCreation(d)) + '</div>' +
      (d.materiel && d.materiel.length ? '<div class="blk"><h4>Matériel</h4><ul class="mat">' + d.materiel.map((m) => '<li>' + UI.esc(m) + '</li>').join('') + '</ul></div>' : '') +
      '<div class="blk"><h4>Préparation</h4><ol class="steps">' + d.steps.map((s) => '<li>' + UI.esc(s) + '</li>').join('') + '</ol></div>' +
      (d.img2 ? '<div class="blk"><h4>En vrai</h4><img src="' + IMG['mm-' + d.img2] + '" style="border-radius:14px;width:100%"></div>' : '') +
      '<div class="tipbox"><h4>Le conseil de Mamie</h4><p>' + UI.esc(d.astuce) + '</p></div>' +
      (d.notion ? '<a class="srclink" href="' + UI.attr(d.notion) + '" target="_blank" rel="noopener">Ouvrir la recette dans Notion</a>' : '') + '</div>';
  }

  /* ---------- Tiroir de stock ---------- */
  /* ============================================================
     Ma cuisine / Mon bar

     Le tiroir ne sert qu'à une chose : cocher ce qu'on a. En tête,
     le compte de ce qui est faisable et l'ingrédient qui en
     débloquerait le plus ; en pied, la liste de courses. L'export
     et l'effacement sont partis dans Moi > Mes données (exposés par
     Codex.donnees), ils n'avaient rien à faire à côté des cases.
     ============================================================ */
  /* L'ingrédient absent qui, ajouté seul, rend faisables le plus
     de recettes de l'onglet. */
  function meilleurAchat(t) {
    const all = ALL(t);
    const gain = {};
    all.forEach((d) => {
      const ms = missing(d, t);
      if (ms.length === 1) gain[ms[0]] = (gain[ms[0]] || 0) + 1;
    });
    const k = Object.keys(gain).sort((a, b) => gain[b] - gain[a])[0];
    return k ? { k: k, n: gain[k], nom: STOCKNAME[t][k] || k } : null;
  }

  function renderDrawer() {
    const t = S.tab, def = STOCKDEF[t];
    const fams = Array.from(new Set(def.map((b) => b.fam)));
    const all = ALL(t), ok = all.filter((d) => doable(d, t)).length;
    const best = meilleurAchat(t);
    const quoi = t === 'ck' ? 'cocktails' : t === 'sb' ? 'boissons' : 'recettes';
    const courses = lignesCourses().filter((x) => !x.fait).length;
    UI.$('#drawer').setAttribute('role', 'dialog');
    UI.$('#drawer').setAttribute('aria-label', NOMSTOCK[t]);
    UI.$('#drawer').innerHTML =
      '<div class="dhead"><h3>' + UI.esc(NOMSTOCK[t]) + '</h3><button class="tbtn" data-close aria-label="Fermer">' + Icon('close', 16) + '</button></div>' +
      '<p class="dsub">Décoche ce que tu n\'as pas : les propositions suivent.</p>' +
      '<div class="dcount"><b>' + ok + ' sur ' + all.length + '</b><span>' + quoi + ' faisables avec ce que tu as</span></div>' +
      (best ? '<button class="dbest" data-best="' + UI.attr(best.k) + '">' +
          '<span class="tx"><small>Le meilleur achat</small><b>' + UI.esc(best.nom) + '</b>' +
          '<span>débloque ' + best.n + ' ' + (best.n > 1 ? quoi : quoi.replace(/s$/, '')) + ' de plus</span></span>' +
          '<span class="dplus">' + Icon('plus', 16) + '</span></button>' : '') +
      '<div class="dact"><button data-sall="1">Tout cocher</button><button data-sall="0">Tout décocher</button></div>' +
      fams.map((f) => '<div class="dfam"><h5>' + UI.esc(f) + '</h5>' +
        def.filter((b) => b.fam === f).map((b) => {
          const n = all.filter((d) => besoins(d).indexOf(b.k) >= 0).length;
          const vis = Vis.trouve(b.k, 'ingredient') || Vis.trouve(b.n, 'ingredient');
          const on = S.stock[t].has(b.k);
          return '<button class="dline ' + (on ? 'on' : '') + '" data-b="' + UI.attr(b.k) + '" role="checkbox" aria-checked="' + on + '"><b class="dbox" aria-hidden="true">' + Icon('check', 13) + '</b>' +
            (vis ? Vis.html(vis, { classe: 'dvis' }) : '') + '<span>' + UI.esc(b.n) + '</span><i aria-label="' + n + ' recettes">' + n + '</i></button>';
        }).join('') + '</div>').join('') +
      '<button class="dbtn dcourses" data-courses>' + Icon('list', 16) + 'Liste de courses' +
        (courses ? ' <i>' + courses + '</i>' : '') + '</button>';

    const dr = UI.$('#drawer');
    dr.querySelector('[data-close]').onclick = closeDrawer;
    dr.querySelectorAll('[data-b]').forEach((el) => el.onclick = () => {
      const k = el.dataset.b;
      S.stock[t].has(k) ? S.stock[t].delete(k) : S.stock[t].add(k);
      saveStock(t); renderDrawer(); render(); UI.haptic('tick');
    });
    const bb = dr.querySelector('[data-best]');
    if (bb) bb.onclick = () => {
      S.stock[t].add(bb.dataset.best); saveStock(t); renderDrawer(); render();
      UI.haptic('success'); UI.toast(best.nom + ' coché');
    };
    dr.querySelectorAll('[data-sall]').forEach((b) => b.onclick = () => {
      STOCKDEF[t].forEach((x) => b.dataset.sall === '1' ? S.stock[t].add(x.k) : S.stock[t].delete(x.k));
      saveStock(t); renderDrawer(); render();
    });
    dr.querySelector('[data-courses]').onclick = () => { closeDrawer(); ouvrirCourses(); };
  }

  /* ============================================================
     La liste de courses, cochable (N4, C9)

     Trois sources, une liste : ce qui manque pour refaire tes
     favoris (calculé), ce que « Recevoir » y a envoyé, et les lignes
     ajoutées à la main. Le coché vit dans le réglage synchronisé
     `courses` ({ cle, nom, fait, at }). Cocher un ingrédient du Café,
     du Bar ou des Recettes le coche aussi dans Ma cuisine / Mon bar :
     les « faisables » et le meilleur achat se recalculent.
     ============================================================ */
  const etatCourses = () => (Store.get('courses', []) || []).filter((x) => x && x.cle);
  const saveCourses = (l) => Store.set('courses', l);
  const cleStock = (cle) => {
    const p = String(cle).split(':');
    return p.length === 2 && STOCKDEF[p[0]] && STOCKNAME[p[0]][p[1]] ? { t: p[0], k: p[1] } : null;
  };
  /* Ce qui manque aux favoris, une ligne par paire onglet et clé. */
  function manquesFavoris() {
    const need = new Map();
    S.fav.forEach((k) => {
      const p = k.split(':'), t = p[0], id = p[1];
      if (!S.stock[t]) return;
      const d = ALL(t).find((x) => x.id === id);
      if (d) missing(d, t).forEach((m) => need.set(t + ':' + m, STOCKNAME[t][m] || m));
    });
    return need;
  }
  function lignesCourses() {
    const etat = etatCourses();
    const par = new Map(etat.map((x) => [x.cle, x]));
    const out = [];
    manquesFavoris().forEach((nom, cle) => {
      const e = par.get(cle);
      out.push({ cle: cle, nom: nom, fait: !!(e && e.fait), at: e ? e.at : 0 });
      par.delete(cle);
    });
    par.forEach((e) => {
      const st = cleStock(e.cle);
      /* Coché dans Ma cuisine entre-temps : c'est acheté. */
      out.push(Object.assign({}, e, { fait: !!e.fait || !!(st && S.stock[st.t].has(st.k)) }));
    });
    return out;
  }
  const ouDe = (cle) => { const st = cleStock(cle); return st ? OU[st.t] : ''; };
  /* Le texte d'une ligne, pour copier ou télécharger. */
  const texteLigne = (x) => x.nom + (ouDe(x.cle) ? ' (' + ouDe(x.cle) + ')' : '');

  function majEtat(cle, champs) {
    const l = etatCourses();
    const i = l.findIndex((x) => x.cle === cle);
    if (i >= 0) l[i] = Object.assign({}, l[i], champs);
    else l.push(Object.assign({ cle: cle, nom: champs.nom || cle, fait: false, at: Date.now() }, champs));
    saveCourses(l);
  }
  /* Ajouter des ingrédients manquants à la liste (Recevoir). */
  function ajouterCourses(tab, cles) {
    const l = etatCourses();
    let n = 0;
    cles.forEach((k) => {
      const cle = tab + ':' + k;
      const e = l.find((x) => x.cle === cle);
      if (e) { if (e.fait) { e.fait = false; n++; } return; }
      l.push({ cle: cle, nom: STOCKNAME[tab][k] || k, fait: false, at: Date.now() });
      n++;
    });
    saveCourses(l);
    return n;
  }

  function cocherCourse(x, sh, dessiner) {
    const st = cleStock(x.cle);
    const fait = !x.fait;
    if (st) {
      const t = st.t;
      const avant = ALL(t).filter((d) => doable(d, t)).length;
      if (fait) S.stock[t].add(st.k); else S.stock[t].delete(st.k);
      saveStock(t);
      majEtat(x.cle, { nom: x.nom, fait: fait, at: Date.now() });
      const apres = ALL(t).filter((d) => doable(d, t)).length;
      UI.haptic(fait ? 'success' : 'tick');
      if (fait) {
        const gain = apres - avant;
        const quoi = t === 'ck' ? 'cocktail' : t === 'sb' ? 'boisson' : 'recette';
        UI.toast(x.nom + ' dans ' + NOMSTOCK[t] + (gain > 0 ? ' · ' + gain + ' ' + quoi + (gain > 1 ? 's' : '') + ' de plus' : ''), 5000, {
          label: 'Annuler', fn: () => {
            S.stock[t].delete(st.k); saveStock(t);
            majEtat(x.cle, { fait: false });
            if (sh && sh.isConnected) dessiner();
            render();
          } });
      }
      render();
    } else {
      majEtat(x.cle, { nom: x.nom, fait: fait, at: Date.now() });
      UI.haptic(fait ? 'success' : 'tick');
    }
    if (sh && sh.isConnected) dessiner();
  }

  function ouvrirCourses() {
    UI.openSheet('<div class="mbody mg-courses" style="padding-top:6px"><div data-courses-corps></div></div>', {
      onMount: (sh) => {
        const corps = sh.querySelector('[data-courses-corps]');
        const dessiner = () => {
          const l = lignesCourses();
          const reste = l.filter((x) => !x.fait), faits = l.filter((x) => x.fait);
          const ligne = (x) => '<button class="rowitem mg-course' + (x.fait ? ' fait' : '') + '" data-cle="' + UI.attr(x.cle) + '" role="checkbox" aria-checked="' + x.fait + '">' +
            '<b class="dbox" aria-hidden="true">' + Icon('check', 13) + '</b>' +
            '<span class="tx"><b>' + UI.esc(x.nom) + '</b>' + (ouDe(x.cle) ? '<small>' + UI.esc(ouDe(x.cle)) + '</small>' : '') + '</span></button>';
          corps.innerHTML =
            '<h2 style="font-size:22px">Liste de courses</h2>' +
            '<p class="mdesc">' + (l.length ? 'Coche ce que tu as acheté : ça passe dans Ma cuisine et Mon bar.'
              : 'Rien ne manque pour tes favoris. Ajoute un cœur sur une fiche, ou une ligne ci-dessous.') + '</p>' +
            '<form class="search mg-ajout" data-ajout style="margin-top:12px">' + Icon('plus', 17) +
              '<input type="text" data-libre placeholder="Ajouter une ligne…" autocomplete="off" aria-label="Ajouter une ligne" enterkeyhint="done"></form>' +
            (reste.length ? '<div class="list" style="margin-top:12px">' + reste.map(ligne).join('') + '</div>' : '') +
            (faits.length ? '<div class="sechead" style="margin-top:16px"><h2 style="font-size:15px">Dans le panier</h2>' +
                '<button class="lientout" data-effacer>Tout effacer ce qui est coché</button></div>' +
              '<div class="list">' + faits.map(ligne).join('') + '</div>' : '') +
            (reste.length ? '<div class="btnrow" style="margin-top:14px"><button class="btn grow" data-copier>' + Icon('copy', 16) + 'Copier</button>' +
              '<button class="btn grow" data-dl>' + Icon('download', 16) + 'Télécharger</button></div>' : '');
          corps.querySelectorAll('[data-cle]').forEach((b) => b.onclick = () => {
            const x = lignesCourses().find((y) => y.cle === b.dataset.cle);
            if (x) cocherCourse(x, sh, dessiner);
          });
          const f = corps.querySelector('[data-ajout]');
          f.onsubmit = (e) => {
            e.preventDefault();
            const v = f.querySelector('[data-libre]').value.trim();
            if (!v) return;
            majEtat('libre:' + UI.uid(), { nom: v, fait: false, at: Date.now() });
            UI.haptic('light'); dessiner();
            const i = corps.querySelector('[data-libre]'); if (i) i.focus();
          };
          const ef = corps.querySelector('[data-effacer]');
          if (ef) ef.onclick = () => {
            saveCourses(etatCourses().filter((x) => {
              const st = cleStock(x.cle);
              return !(x.fait || (st && S.stock[st.t].has(st.k)));
            }));
            UI.haptic('light'); dessiner();
          };
          const c = corps.querySelector('[data-copier]');
          if (c) c.onclick = () => UI.copy('Liste de courses\n' + reste.map((x) => '- ' + texteLigne(x)).join('\n'));
          const d = corps.querySelector('[data-dl]');
          if (d) d.onclick = () => dlExp('txt');
        };
        dessiner();
      } });
  }

  function favNames() {
    const o = { sb: [], ck: [], mm: [] };
    S.fav.forEach((k) => {
      const p = k.split(':'), t = p[0], id = p[1];
      const d = ALL(t).find((x) => x.id === id);
      if (d) o[t].push(d.nom);
    });
    return o;
  }
  /* Une même clé n'a pas le même sens d'un onglet à l'autre (le
     lait du Café n'est pas celui de la cuisine) : on garde la paire
     onglet et clé, et on précise l'onglet dans la liste. */
  const OU = { sb: 'Café', ck: 'Bar', mm: 'Recettes' };
  function shopping() {
    return lignesCourses().filter((x) => !x.fait).map(texteLigne);
  }
  function exportObj() {
    const f = favNames();
    return {
      mon_placard: Array.from(S.stock.sb).map((k) => STOCKNAME.sb[k]).filter(Boolean).sort(),
      mon_bar: Array.from(S.stock.ck).map((k) => STOCKNAME.ck[k]).filter(Boolean).sort(),
      mon_garde_manger: Array.from(S.stock.mm).map((k) => STOCKNAME.mm[k]).filter(Boolean).sort(),
      cocktails_realisables: COCKTAILS.filter((c) => doable(c, 'ck')).map((c) => c.nom),
      favoris: { cafe: f.sb, bar: f.ck, recettes: f.mm },
      liste_de_courses: shopping()
    };
  }
  const exportText = () => JSON.stringify(exportObj(), null, 1);
  function dlExp(kind) {
    const o = exportObj();
    if (kind === 'json') UI.download('ever-codex.json', JSON.stringify(o, null, 2), 'application/json');
    else {
      const txt = 'LISTE DE COURSES\n\n' + (o.liste_de_courses.length ? o.liste_de_courses.map((x) => '- ' + x).join('\n') : 'Rien à acheter pour tes favoris.') +
        '\n\nCOCKTAILS RÉALISABLES\n\n' + o.cocktails_realisables.map((x) => '- ' + x).join('\n');
      UI.download('liste-de-courses.txt', txt, 'text/plain');
    }
    UI.toast('Téléchargé');
  }

  function openDrawer() { renderDrawer(); UI.$('#drawer').classList.add('on'); UI.$('#dov').classList.add('on'); }
  function closeDrawer() { UI.$('#drawer').classList.remove('on'); UI.$('#dov').classList.remove('on'); }

  /* ============================================================
     Les verres d'alcool d'un cocktail (C1)

     Un verre standard, c'est 10 g d'alcool pur. On part des doses
     de la fiche : chaque alcool porte son degré (un rhum à 40 %,
     un vermouth à 16 %), la densité de l'alcool fait le reste
     (0,8 g par ml). Faute de doses lisibles, le degré de la fiche
     sur le volume du verre.
     ============================================================ */
  const DEGRE = [
    [/overproof/, 60], [/absinthe|chartreuse/, 55],
    [/^(liqueur|triple|creme-c|creme-m|chambord|amaretto|maraschino|sureau|blue|brandy-mure|cointreau|curacao|kahlua|baileys)/, 25],
    [/^(gin|vodka|rhum|tequila|mezcal|whisky|bourbon|rye|cognac|cachaca|pisco|calvados|armagnac|brandy)/, 40],
    [/^campari/, 25], [/^amaro/, 30], [/^aperol/, 11], [/^lillet/, 17], [/^vermouth/, 16], [/^porto/, 19],
    [/^(vin|prosecco|champagne|cremant)/, 12], [/^(biere|cidre)/, 5]
  ];
  const DEGRE_NOM = [
    [/rhum|gin|vodka|tequila|mezcal|whisky|bourbon|cognac|cachaca|pisco|brandy|calvados|armagnac/, 40],
    [/liqueur|triple sec|cointreau|baileys|amaretto|kahlua|curacao|creme de/, 25],
    [/vermouth|lillet|porto/, 16], [/campari|amaro/, 25], [/aperol/, 11],
    [/champagne|prosecco|cremant|vin /, 12], [/biere|cidre/, 5]
  ];
  function verresCocktail(d) {
    if (!d) return 0;
    let pur = 0, lu = false, vol = 0;
    (d.ing || []).forEach((i) => {
      if (i.opt) return;
      const cl = enCl(i.q, i.k, i.n);
      if (cl == null) return;
      vol += cl;
      const k = String(i.k || ''), nom = Vis.norm(i.n || '') + ' ';
      let deg = null;
      const r = k ? DEGRE.find((x) => x[0].test(k)) : null;
      if (r) deg = r[1];
      else { const rn = DEGRE_NOM.find((x) => x[0].test(nom)); if (rn) deg = rn[1]; }
      if (deg == null) return;
      pur += cl * 10 * deg / 100; lu = true;
    });
    if (!lu) {
      const abv = nombre(d.abv);
      if (!(abv > 0) || !(vol > 0)) return 0;
      pur = vol * 10 * abv / 100;
    }
    return Math.round(pur * 0.8 / 10 * 10) / 10;
  }
  function verresDe(id) {
    const d = ALL('ck').find((x) => x.id === id);
    return d ? verresCocktail(d) : 0;
  }

  /* ============================================================
     La météo du moment (C6)

     Lue dans le cache que Sortir et la tenue entretiennent déjà :
     aucun appel réseau de plus. Trop vieille (3 h), on l'ignore.
     ============================================================ */
  function meteo() {
    if (!global.Ctx || typeof Ctx.place !== 'function') return null;
    try {
      const p = Ctx.place();
      const c = Store.get('wx:' + Number(p.lat).toFixed(2) + ',' + Number(p.lon).toFixed(2), null);
      if (!c || !c.data || Date.now() - (c.at || 0) > 3 * 3600e3) return null;
      return c.data;
    } catch (e) { return null; }
  }
  /* « chaud » quand il fait froid ou qu'il pleut, « glace » quand il
     fait chaud, sinon rien. */
  function tempVoulue() {
    const w = meteo();
    if (!w) return null;
    const t = w.feels != null ? w.feels : w.temp;
    if (t != null && t < 8) return 'chaud';
    if (w.rain) return 'chaud';
    if (t != null && t > 24) return 'glace';
    return null;
  }

  /* ============================================================
     Ce soir, sans café (C3)

     Après 16 h, ou dès 300 mg de caféine notés aujourd'hui, une
     ligne de verre en tête du Café : touchée, les listes ne gardent
     que les boissons sans caféine ou déca. Touchée encore, tout
     revient.
     ============================================================ */
  function cafeineDuJour() {
    if (!global.Food || typeof Food.entries !== 'function') return 0;
    try { return Food.entries(UI.day.today()).reduce((a, m) => a + (Food.cafeineDe ? Food.cafeineDe(m) : 0), 0); }
    catch (e) { return 0; }
  }
  function ligneSansCafe() {
    if (S.tab !== 'sb' || (S.q && !S.sansCafe)) return '';
    const caf = cafeineDuJour();
    const tard = new Date().getHours() >= 16;
    if (!S.sansCafe && caf < 300 && !tard) return '';
    const n = ALL('sb').filter(sansCafeine).length;
    if (!n) return '';
    const sous = S.sansCafe ? 'Touche pour revoir toute la carte'
      : caf >= 300 ? UI.fmt.n(caf) + ' mg de caféine déjà aujourd\'hui' : 'Un déca ménage ta nuit';
    return '<div class="section" style="padding-top:12px"><button class="panel mg-ligne' + (S.sansCafe ? ' on' : '') + '" data-sanscafe aria-pressed="' + S.sansCafe + '">' +
      '<span class="auj-ic">' + Icon(S.sansCafe ? 'check' : 'moon', 18) + '</span>' +
      '<span class="tx"><b>' + (S.sansCafe ? 'Sans café · ' : 'Ce soir, sans café : ') + n + ' boisson' + (n > 1 ? 's' : '') + '</b><small>' + UI.esc(sous) + '</small></span>' +
      (S.sansCafe ? '<span class="auj-chev">' + Icon('close', 15) + '</span>' : '<span class="auj-chev">' + Icon('next', 16) + '</span>') +
    '</button></div>';
  }
  function bindSansCafe(app) {
    app.querySelectorAll('[data-sanscafe]').forEach((b) => b.onclick = () => {
      S.sansCafe = !S.sansCafe; S.pileTout = false;
      S.step = Math.min(S.step, WIZ.sb.length);
      UI.haptic('select'); render();
    });
  }

  /* ============================================================
     Ce soir, dans tes kcal (C5)

     Après 16 h, s'il reste au moins 300 kcal sur l'objectif du jour
     (séance comprise), trois recettes qui tiennent dans ce reste,
     à la part. Une rangée de pastilles, rien de plus.
     ============================================================ */
  function resteDuJour() {
    if (!global.Food || typeof Food.totals !== 'function') return null;
    try {
      const auj = UI.day.today();
      const obj = Food.objectifJour ? Food.objectifJour(auj).kcal : Food.goals().kcal;
      return Math.round(obj - Food.totals(Food.entries(auj)).kcal);
    } catch (e) { return null; }
  }
  function rangeeCeSoir() {
    if (new Date().getHours() < 16) return '';
    const reste = resteDuJour();
    if (reste == null || reste < 300) return '';
    const cible = Math.min(reste * 0.8, 850);
    const l = ALL('mm').filter((d) => d.moment === 'plat' || !d.moment)
      .map((d) => ({ d: d, k: kcalRecette(d).kcal }))
      .filter((x) => x.k != null && x.k > 120 && x.k <= reste)
      .sort((a, b) => (S.fav.has(KEY(b.d)) - S.fav.has(KEY(a.d))) || (Math.abs(a.k - cible) - Math.abs(b.k - cible)))
      .slice(0, 3);
    if (!l.length) return '';
    return '<div class="section habitude mg-cesoir" style="padding-top:12px"><small class="eyebrow">Ce soir, dans tes ' + UI.fmt.n(reste) + ' kcal</small>' +
      '<div class="habchips">' + l.map((x) =>
        '<button class="habchip" data-cesoir="' + UI.attr(x.d.id) + '">' + Icon('pot', 14) +
          '<span>' + UI.esc(x.d.nom) + '</span><i class="tabnum">env. ' + UI.fmt.n(x.k) + ' kcal</i></button>').join('') + '</div></div>';
  }

  /* ============================================================
     Le mode cuisine (N3)

     Plein écran, une étape à la fois, en grand. Les minuteurs lus
     dans le texte (« 10 min ») se lancent d'un toucher, les
     ingrédients de l'étape sont rappelés dessous, et l'écran reste
     allumé quand le navigateur le permet. À la fin, « J'ai mangé
     ça ». Pas de voix.
     ============================================================ */
  let cuisine = null;
  function minuteursDe(txt) {
    const out = [];
    const re = /(\d+(?:[.,]\d+)?)(?:\s*(?:à|-)\s*(\d+(?:[.,]\d+)?))?\s*(h|heures?|min(?:utes?)?|mn|s(?:ec(?:ondes?)?)?)\b/gi;
    let m;
    while ((m = re.exec(String(txt || ''))) && out.length < 3) {
      const a = parseFloat(m[1].replace(',', '.')), b = m[2] ? parseFloat(m[2].replace(',', '.')) : a;
      const u = m[3].toLowerCase();
      const sec = Math.round(Math.max(a, b) * (/^h/.test(u) ? 3600 : /^s/.test(u) ? 1 : 60));
      if (sec >= 20 && sec <= 6 * 3600 && !out.some((x) => x.sec === sec)) out.push({ sec: sec, txt: m[0].trim() });
    }
    return out;
  }
  const mmss = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(r).padStart(2, '0'); };
  function ingredientsEtape(d, txt) {
    const t = ' ' + Vis.norm(txt) + ' ';
    return (d.ing || []).filter((i) => {
      const p = String(i.n || '').split('·');
      const mots = Vis.norm(p[p.length - 1]).split(' ').filter((w) => w.length > 3);
      return mots.length && mots.some((w) => t.indexOf(' ' + w) >= 0 || t.indexOf(' ' + w.replace(/s$/, '')) >= 0);
    }).slice(0, 5);
  }
  function modeCuisine(d) {
    if (!d || !(d.steps || []).length) return;
    fermerCuisine();
    const el = document.createElement('div');
    el.className = 'mg-cuisine';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Mode cuisine : ' + d.nom);
    document.body.appendChild(el);
    cuisine = { d: d, el: el, i: 0, fin: false, minuteurs: [], tic: null, verrou: null };
    const verrouiller = async () => {
      try {
        if (navigator.wakeLock && typeof navigator.wakeLock.request === 'function' && document.visibilityState === 'visible') {
          cuisine.verrou = await navigator.wakeLock.request('screen');
        }
      } catch (e) { /* écran géré par le système */ }
    };
    cuisine.visible = () => { if (cuisine && document.visibilityState === 'visible') verrouiller(); };
    document.addEventListener('visibilitychange', cuisine.visible);
    cuisine.cle = (e) => {
      if (!cuisine) return;
      if (e.key === 'Escape') fermerCuisine();
      else if (e.key === 'ArrowRight') allerEtape(1);
      else if (e.key === 'ArrowLeft') allerEtape(-1);
    };
    document.addEventListener('keydown', cuisine.cle);
    cuisine.route = () => fermerCuisine();
    addEventListener('hashchange', cuisine.route);
    verrouiller();
    cuisine.tic = setInterval(majMinuteurs, 500);
    dessinerCuisine();
    requestAnimationFrame(() => el.classList.add('on'));
    UI.haptic('sheetOpen');
  }
  function allerEtape(n) {
    if (!cuisine) return;
    const max = cuisine.d.steps.length;
    if (cuisine.fin) { if (n < 0) { cuisine.fin = false; cuisine.i = max - 1; dessinerCuisine(); } return; }
    const j = cuisine.i + n;
    if (j < 0) return;
    if (j >= max) { cuisine.fin = true; dessinerCuisine(); UI.haptic('success'); return; }
    cuisine.i = j; UI.haptic('select'); dessinerCuisine();
  }
  function dessinerCuisine() {
    const c = cuisine;
    if (!c) return;
    const d = c.d, max = d.steps.length;
    const tete = '<div class="mgc-tete"><span class="tx"><small>' + (c.fin ? 'Terminé' : 'Étape ' + (c.i + 1) + ' sur ' + max) + '</small>' +
        '<b>' + UI.esc(d.nom) + '</b></span>' +
        '<button class="tbtn" data-mgc-fermer aria-label="Fermer le mode cuisine">' + Icon('close', 18) + '</button></div>' +
      '<div class="mgc-prog" aria-hidden="true">' + d.steps.map((x, i) => '<i class="' + (c.fin || i <= c.i ? 'on' : '') + '"></i>').join('') + '</div>';
    let corps;
    if (c.fin) {
      const e = pourJournal('mm', d.id, { parts: 1 });
      corps = '<div class="mgc-corps fin">' + Anime.art('marmite', 96) +
        '<p class="mgc-etape">Bon appétit.</p>' +
        '<button class="btn primary block lg" data-mgc-mange>' + Icon('plus', 18) + '<span class="mgc-mtx"><b>J\'ai mangé ça</b>' +
          (e && e.kcal != null ? '<small>env. ' + UI.fmt.n(e.kcal) + ' kcal la part</small>' : '') + '</span></button></div>';
    } else {
      const txt = d.steps[c.i];
      const ings = ingredientsEtape(d, txt);
      const mins = minuteursDe(txt);
      corps = '<div class="mgc-corps"><p class="mgc-etape">' + UI.esc(txt) + '</p>' +
        (mins.length ? '<div class="mgc-minuteurs">' + mins.map((m) =>
          '<button class="habchip" data-mgc-min="' + m.sec + '" data-mgc-lib="' + UI.attr(m.txt) + '">' + Icon('timer', 15) +
            '<span data-mgc-cpt="' + m.sec + '">Minuteur ' + UI.esc(m.txt) + '</span></button>').join('') + '</div>' : '') +
        (ings.length ? '<div class="mgc-ings"><small class="eyebrow">Pour cette étape</small>' + ings.map((i) =>
          '<span><b>' + UI.esc(String(i.n).split('·').pop().trim()) + '</b>' + (i.q ? ' ' + UI.esc(i.q) : '') + '</span>').join('') + '</div>' : '') +
      '</div>';
    }
    c.el.innerHTML = '<div class="mgc-boite">' + tete + corps +
      '<div class="mgc-pied">' +
        '<button class="btn lg" data-mgc-pas="-1"' + (!c.fin && c.i === 0 ? ' disabled' : '') + '>' + Icon('back', 18) + 'Précédent</button>' +
        (c.fin ? '<button class="btn lg" data-mgc-fermer>Fermer</button>'
          : '<button class="btn primary lg" data-mgc-pas="1">' + (c.i === max - 1 ? 'Terminer' : 'Suivant') + Icon('next', 18) + '</button>') +
      '</div></div>';
    c.el.querySelectorAll('[data-mgc-fermer]').forEach((b) => b.onclick = fermerCuisine);
    c.el.querySelectorAll('[data-mgc-pas]').forEach((b) => b.onclick = () => allerEtape(+b.dataset.mgcPas));
    c.el.querySelectorAll('[data-mgc-min]').forEach((b) => b.onclick = () => lancerMinuteur(+b.dataset.mgcMin, b.dataset.mgcLib));
    const m = c.el.querySelector('[data-mgc-mange]');
    if (m) m.onclick = () => {
      const e = pourJournal('mm', d.id, { parts: 1 });
      if (e && global.Food) Food.quickAdd(e);
      fermerCuisine();
    };
    majMinuteurs();
  }
  function lancerMinuteur(sec, lib) {
    if (!cuisine) return;
    const deja = cuisine.minuteurs.find((x) => x.sec === sec && x.etape === cuisine.i && !x.sonne);
    if (deja) { cuisine.minuteurs.splice(cuisine.minuteurs.indexOf(deja), 1); UI.haptic('tick'); majMinuteurs(); return; }
    cuisine.minuteurs.push({ sec: sec, lib: lib, etape: cuisine.i, fin: Date.now() + sec * 1000, sonne: false });
    UI.haptic('select');
    majMinuteurs();
  }
  function majMinuteurs() {
    const c = cuisine;
    if (!c) return;
    const now = Date.now();
    c.minuteurs.forEach((m) => {
      if (!m.sonne && now >= m.fin) {
        m.sonne = true;
        if (global.Feedback) Feedback.fire('alert');
        else if ('vibrate' in navigator) { try { navigator.vibrate([14, 60, 14]); } catch (e) {} }
        UI.toast('Minuteur terminé : ' + m.lib + ' (étape ' + (m.etape + 1) + ')', 5000);
      }
    });
    c.minuteurs = c.minuteurs.filter((m) => !m.sonne || now - m.fin < 8000);
    if (!c.el) return;
    c.el.querySelectorAll('[data-mgc-cpt]').forEach((s) => {
      const sec = +s.dataset.mgcCpt;
      const m = c.minuteurs.find((x) => x.sec === sec && x.etape === c.i);
      const b = s.closest('[data-mgc-min]');
      if (b) b.classList.toggle('on', !!m);
      s.textContent = !m ? 'Minuteur ' + (b ? b.dataset.mgcLib : '') : m.sonne ? 'Terminé' : mmss((m.fin - now) / 1000);
    });
  }
  function fermerCuisine() {
    const c = cuisine;
    if (!c) return;
    cuisine = null;
    clearInterval(c.tic);
    document.removeEventListener('keydown', c.cle);
    document.removeEventListener('visibilitychange', c.visible);
    removeEventListener('hashchange', c.route);
    try { if (c.verrou && c.verrou.release) c.verrou.release(); } catch (e) {}
    if (c.el) { c.el.classList.remove('on'); setTimeout(() => c.el.remove(), 240); }
  }

  /* ============================================================
     Recevoir (N12)

     Le nombre d'invités, puis trois cocktails variés (alcools
     différents), dont un sans alcool : la version sans alcool d'un
     cocktail frais, puisque la carte n'en a pas. Ce qui se fait avec
     ton bar d'abord. Les quantités sont totales, un verre de chaque
     par personne ; ce qui manque part dans la liste de courses.
     ============================================================ */
  let recevoirGraine = 0;
  function composerSoiree(graine) {
    const all = ALL('ck');
    const alea = (d) => { let h = graine * 31; for (const ch of d.id) h = (h * 33 + ch.charCodeAt(0)) % 9973; return h / 9973; };
    const rang = (d) => missing(d, 'ck').length * 2 - (S.fav.has('ck:' + d.id) ? 1.5 : 0) + alea(d) * 1.4;
    const tri = all.filter((d) => verresCocktail(d) > 0 && missing(d, 'ck').length <= 2).sort((a, b) => rang(a) - rang(b));
    const pris = [];
    tri.forEach((d) => { if (pris.length < 2 && !pris.some((p) => p.alcool === d.alcool && d.alcool !== 'autre')) pris.push(d); });
    /* Le sans alcool : un cocktail frais ou fruité, sans ses alcools. */
    const virgin = all.filter((d) => pris.indexOf(d) < 0 && [].concat(d.humeur).some((h) => h === 'frais' || h === 'tropical'))
      .map((d) => ({ d: d, ing: (d.ing || []).filter((i) => !i.opt && !estAlcool(i)) }))
      .filter((x) => x.ing.length >= 2 && x.ing.some((i) => /jus|soda|tonic|gazeuse|ginger|limonade|puree|cola|fruit|coco|mangue|fraise/.test(String(i.k || '') + ' ' + Vis.norm(i.n))))
      .sort((a, b) => rang(a.d) - rang(b.d))[0];
    const out = pris.map((d) => ({ d: d, nom: d.nom, ing: (d.ing || []).filter((i) => !i.opt), sans: false }));
    if (virgin) out.push({ d: virgin.d, nom: virgin.d.nom + ' sans alcool', ing: virgin.ing, sans: true });
    else if (tri.length > 2) { const t = tri.find((d) => pris.indexOf(d) < 0); if (t) out.push({ d: t, nom: t.nom, ing: (t.ing || []).filter((i) => !i.opt), sans: false }); }
    return out;
  }
  function estAlcool(i) {
    const k = String(i.k || ''), nom = Vis.norm(i.n || '') + ' ';
    return !!((k && DEGRE.some((x) => x[0].test(k))) || (!k && DEGRE_NOM.some((x) => x[0].test(nom))));
  }
  function quantitesSoiree(choix, n) {
    const par = new Map();
    choix.forEach((c) => c.ing.forEach((i) => {
      const cle = i.k || Vis.norm(i.n);
      const x = par.get(cle) || { nom: i.k && STOCKNAME.ck[i.k] ? STOCKNAME.ck[i.k] : i.n, k: i.k, cl: 0, nb: 0, texte: '', alcool: estAlcool(i), unite: '' };
      const cl = enCl(i.q, i.k, i.n);
      if (cl != null) x.cl += cl * n;
      else {
        const v = nombre(i.q);
        if (v != null) {
          x.nb += v * n;
          /* « 8 à 10 » feuilles de menthe : l'unité est dans le nom. */
          const u = Vis.norm(String(i.q).replace(/[\d.,]+|\ba\b|à|-/g, ' ')).trim();
          x.unite = u || (/menthe|basilic|coriandre|feuille/.test(Vis.norm(i.n)) ? 'feuilles' : '');
        } else x.texte = i.q || '';
      }
      par.set(cle, x);
    }));
    /* Une bouteille d'alcool fait 70 cl ; le reste se dit en cl, ou en
       litres au-delà d'un litre. */
    const volume = (x) => x.alcool && x.cl >= 70
      ? UI.fmt.n(Math.round(x.cl)) + ' cl, environ ' + Math.ceil(x.cl / 70) + ' bouteille' + (Math.ceil(x.cl / 70) > 1 ? 's' : '')
      : x.cl >= 100 ? UI.fmt.n(Math.round(x.cl / 10) / 10, 1) + ' l' : UI.fmt.n(Math.round(x.cl * 10) / 10, 1) + ' cl';
    return Array.from(par.values()).map((x) => ({
      nom: x.nom, k: x.k,
      q: x.cl ? volume(x) : x.nb ? UI.fmt.n(Math.round(x.nb)) + (x.unite ? ' ' + x.unite : '') : x.texte
    }));
  }
  function recevoir() {
    let invites = Number(Store.get('dernier.invites', 6)) || 6;
    UI.openSheet('<div class="mbody mg-recevoir" style="padding-top:6px"><h2 style="font-size:22px">Recevoir</h2>' +
      '<p class="mdesc">Trois cocktails variés, dont un sans alcool, et les quantités pour tout le monde.</p>' +
      Molette.html({ id: 'invites', label: 'Invités', unite: 'personnes', min: 2, max: 20, pas: 1, decimales: 0, valeur: invites }) +
      '<div data-soiree></div></div>', {
      onMount: (sh) => {
        const out = sh.querySelector('[data-soiree]');
        const dessiner = () => {
          const choix = composerSoiree(recevoirGraine);
          if (!choix.length) { out.innerHTML = UI.empty('glass', 'Pas assez de cocktails', 'Coche ce que tu as dans Mon bar, puis reviens.'); return; }
          const manque = new Set();
          choix.forEach((c) => c.ing.forEach((i) => { if (i.k && STOCKNAME.ck[i.k] && !S.stock.ck.has(i.k)) manque.add(i.k); }));
          const qte = quantitesSoiree(choix, invites);
          out.innerHTML =
            '<div class="list" style="margin-top:14px">' + choix.map((c) => {
              const img = IMG['ck-' + c.d.id];
              const ms = c.ing.filter((i) => i.k && STOCKNAME.ck[i.k] && !S.stock.ck.has(i.k)).length;
              return '<button class="rowitem" data-voir="' + UI.attr(c.d.id) + '">' +
                (img ? '<span class="thumb"><img loading="lazy" src="' + UI.attr(img) + '" alt=""></span>' : '<span class="ic">' + Icon('glass', 17) + '</span>') +
                '<span class="tx"><b>' + UI.esc(c.nom) + '</b><small>' + UI.esc(c.sans ? 'Sans alcool' : (c.d.abv || '')) +
                  (ms ? ' · il manque ' + ms : ' · faisable') + '</small></span>' +
                '<span class="rt">' + Icon('next', 15) + '</span></button>';
            }).join('') + '</div>' +
            '<div class="sechead" style="margin-top:16px"><h2 style="font-size:15px">Pour ' + invites + ' personnes</h2><span>un verre de chaque</span></div>' +
            '<div class="list mg-qte">' + qte.map((x) =>
              '<div class="rowitem"><span class="tx"><b>' + UI.esc(x.nom) + '</b></span><span class="rt tabnum">' + UI.esc(x.q) + '</span></div>').join('') + '</div>' +
            '<div class="btnrow" style="margin-top:14px">' +
              '<button class="btn grow" data-autre>' + Icon('refresh', 16) + 'Autres idées</button>' +
              (manque.size ? '<button class="btn primary grow" data-manque>' + Icon('bag', 16) + 'Ajouter ' + manque.size + ' à la liste</button>' : '') +
            '</div>' +
            '<p class="aide">L\'abus d\'alcool est dangereux pour la santé.</p>';
          out.querySelectorAll('[data-voir]').forEach((b) => b.onclick = () => { if (S.tab !== 'ck') show('ck'); openIt(b.dataset.voir); });
          out.querySelector('[data-autre]').onclick = () => { recevoirGraine++; UI.haptic('select'); dessiner(); };
          const mq = out.querySelector('[data-manque]');
          if (mq) mq.onclick = () => {
            const n = ajouterCourses('ck', Array.from(manque));
            UI.haptic('success');
            UI.toast(n ? n + ' ligne' + (n > 1 ? 's' : '') + ' dans la liste de courses' : 'Déjà dans la liste', 4000, { label: 'Voir', fn: () => ouvrirCourses() });
          };
        };
        Molette.activer(sh, () => {
          const v = Molette.valeur(sh, 'invites');
          if (v && v !== invites) { invites = v; Store.set('dernier.invites', v); dessiner(); }
        });
        dessiner();
      } });
  }

  /* ============================================================
     Pour les autres modules (C17, N6)
     ============================================================ */
  /* Ce qui se fait avec le stock coché, favoris d'abord. */
  function faisables(tab, n) {
    const t = STOCKDEF[tab] ? tab : 'ck';
    try {
      const l = ALL(t).filter((d) => doable(d, t));
      const f = l.filter((d) => S.fav.has(t + ':' + d.id));
      return f.concat(l.filter((d) => f.indexOf(d) < 0)).slice(0, n || 3).map((d) => {
        const e = pourJournal(t, d.id, { parts: 1 }) || {};
        return { id: d.id, nom: d.nom, kcal: e.kcal != null ? e.kcal : null };
      });
    } catch (e) { return []; }
  }
  /* Les favoris du Café, du Bar et des Recettes, pour « Mes favoris ». */
  const TYPE_FAV = { sb: ['boisson', 'coffee', 'Café', 'cafe'], ck: ['cocktail', 'glass', 'Bar', 'bar'], mm: ['recette', 'pot', 'Recettes', 'recettes'] };
  function favoris() {
    return Array.from(S.fav).map((k) => {
      const p = k.split(':'), t = p[0], id = p[1];
      const d = TYPE_FAV[t] ? ALL(t).find((x) => x.id === id) : null;
      if (!d) return null;
      return { type: TYPE_FAV[t][0], id: id, nom: d.nom, sous: TYPE_FAV[t][2], icon: TYPE_FAV[t][1],
        ouvrir: () => {
          if (global.App && App.go) App.go('#/manger/' + TYPE_FAV[t][3]);
          setTimeout(() => ouvrir(id, t), 260);
        } };
    }).filter(Boolean);
  }

  /* ---------- Cycle de vie ---------- */
  function init() {
    loadState();
    /* La barre ne garde que la recherche et « Ma cuisine / Mon bar ».
       Créer et Voir tout vivent dans la page (la carte « Inventer
       avec l'IA » et le lien « Tout voir »), les tailles dans la fiche. */
    const bStock = UI.$('#codexStockBtn');
    bStock.classList.add('avecnom');
    bStock.onclick = openDrawer;
    UI.$('#dov').onclick = closeDrawer;
    UI.$('#codexQ').oninput = UI.debounce((e) => { S.q = e.target.value.trim(); render(); }, 140);
  }

  /* Le bouton du stock porte son nom : une icône de sac seule ne
     disait pas qu'on y coche ce qu'on a. */
  const NOMSTOCK = { sb: 'Ma cuisine', ck: 'Mon bar', mm: 'Ma cuisine' };
  function nommerStock() {
    const b = UI.$('#codexStockBtn');
    if (!b) return;
    b.innerHTML = Icon(S.tab === 'ck' ? 'glass' : 'pot', 17) + '<span>' + NOMSTOCK[S.tab] + '</span>';
    b.title = NOMSTOCK[S.tab];
    b.setAttribute('aria-label', NOMSTOCK[S.tab] + ' : ce que j\'ai sous la main');
  }

  function show(tab) {
    S.tab = tab; S.q = ''; S.step = 0; S.all = false; S.pileTout = false; S.sansCafe = false;
    nommerStock();
    const q = UI.$('#codexQ'); if (q) q.value = '';
    renderHero(); render();
  }

  /* Accessible aux autres modules : favoris du Codex et recettes. */
  function favorites() {
    return Array.from(S.fav).map((k) => {
      const p = k.split(':'), t = p[0], id = p[1];
      const d = ALL(t).find((x) => x.id === id);
      return d ? { tab: t, id: id, nom: d.nom, kcal: d.kcal } : null;
    }).filter(Boolean);
  }

  /* Pour Moi > Mes données : l'export et l'effacement du Codex,
     sortis du tiroir. */
  const donnees = {
    texte: exportText,
    telecharger: dlExp,
    effacerFavoris: () => { S.fav.clear(); saveFav(); render(); },
    reinitialiserStock: (t) => { (t ? [t] : ['sb', 'ck', 'mm']).forEach((x) => { S.stock[x] = new Set(allKeys(x)); saveStock(x); }); render(); },
    nbFavoris: () => S.fav.size
  };

  /* Ouvrir une fiche depuis ailleurs (la recherche globale) : l'onglet
     d'abord s'il change, puis la fiche. */
  function ouvrir(id, tab) {
    if (tab && tab !== S.tab && STOCKDEF[tab]) show(tab);
    openIt(id);
  }

  /* Le café habituel : le dernier consigné depuis le Café, sinon le
     premier favori du Café. Rend { id, size, nom } ou null. */
  function cafeHabituel() {
    const repas = (global.Store ? Store.all('meals') : [])
      .filter((m) => m.codex && m.codex.tab === 'sb' && m.codex.id)
      .sort((a, b) => (b._at || 0) - (a._at || 0));
    for (const m of repas) {
      const d = ALL('sb').find((x) => x.id === m.codex.id);
      if (d) return { id: d.id, size: m.codex.size || S.size || 'g', nom: d.nom };
    }
    const f = favorites().find((x) => x.tab === 'sb');
    return f ? { id: f.id, size: S.size || 'g', nom: f.nom } : null;
  }

  global.Codex = { init, show, ouvrir, favorites, cafeHabituel, openDrawer, createFlow, creations, state: S, donnees, pourJournal, courses: ouvrirCourses,
    faisables, favoris, verresDe, cuisiner: (id) => { const d = ALL('mm').find((x) => x.id === id); if (d) modeCuisine(d); } };
})(window);
