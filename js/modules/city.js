/* ============================================================
   EVER · Guide de ville

   Un Routard court, ecrit a la demande pour la ville choisie, la
   saison en cours et la date du jour. Ce n'est pas une
   encyclopedie : c'est ce qu'on veut savoir en arrivant.

   Le guide est mis en cache par ville et par saison, et affiche
   sa date de génération. On peut le rafraichir a la main.
   ============================================================ */
(function (global) {
  'use strict';

  let root = null, city = null, data = null, niveau2 = false;

  const SECTIONS = [
    { k: 'a_savoir',      nom: 'À savoir',            icon: 'info',    art: 'livre',      type: 'list',   ph: 'ic-savoir' },
    { k: 'histoire',      nom: 'Histoire',            icon: 'book',    art: 'livre',      type: 'text',   ph: 'histoire' },
    { k: 'culture',       nom: 'Culture',             icon: 'book',    art: 'carte',      type: 'text',   ph: 'culture' },
    { k: 'connue_pour',   nom: 'Pourquoi elle est connue', icon: 'star', art: 'etoile',   type: 'text',   ph: 'connue' },
    { k: 'a_voir',        nom: 'À voir',              icon: 'eye',     art: 'lieu',       type: 'places', ph: 'a-voir' },
    { k: 'a_faire',       nom: 'À faire',             icon: 'activity', art: 'ballon',    type: 'places', ph: 'a-faire' },
    { k: 'ou_manger',     nom: 'Où manger',           icon: 'fork',    art: 'marmite',    type: 'places', ph: 'ic-manger' },
    { k: 'ou_boire',      nom: 'Où boire un verre',   icon: 'glass',   art: 'verre',      type: 'places', ph: 'ic-verre' },
    { k: 'ou_cafe',       nom: 'Où prendre un café',  icon: 'coffee',  art: 'tasse',      type: 'places', ph: 'ic-cafe' },
    { k: 'ou_sortir',     nom: 'Où sortir',           icon: 'sparkle', art: 'eclair',     type: 'places', ph: 'ic-sortir' },
    { k: 'shopping',      nom: 'Shopping',            icon: 'bag',     art: 'cadeau',     type: 'places', ph: 'ic-shopping' },
    { k: 'bons_plans',    nom: 'Bons plans',          icon: 'target',  art: 'cible',      type: 'list',   ph: 'bons-plans' },
    { k: 'insolite',      nom: 'Les coins discrets',  icon: 'map',     art: 'loupe',      type: 'places', ph: 'coins-discrets' },
    { k: 'pratique',      nom: 'Pratique',            icon: 'settings', art: 'roue',      type: 'list',   ph: 'pratique' }
  ];
  const CONTEXTES = [
    { id: 'auto',    nom: 'Peu importe' },
    { id: 'solo',    nom: 'Seul' },
    { id: 'couple',  nom: 'À deux' },
    { id: 'amis',    nom: 'Entre amis' },
    { id: 'famille', nom: 'En famille' }
  ];
  const SAISON = { hiver: 'hiver', printemps: 'printemps', ete: 'été', automne: 'automne' };
  const contexte = () => Store.get('guideContexte', 'auto');
  const cacheKey = (name, season) => 'guide:' + name.toLowerCase() + ':' + season + ':' + contexte();

  function prep(name, kind) {
    const n = String(name || '');
    if (/^Le /i.test(n))  return (kind === 'de' ? 'du ' : 'au ') + n.slice(3);
    if (/^Les /i.test(n)) return (kind === 'de' ? 'des ' : 'aux ') + n.slice(4);
    if (/^La /i.test(n))  return (kind === 'de' ? 'de la ' : 'à la ') + n.slice(3);
    if (/^L'/i.test(n))   return (kind === 'de' ? "de l'" : "à l'") + n.slice(2);
    return (kind === 'de' ? 'de ' : 'à ') + n;
  }

  function mount(el, rest) {
    root = el;
    const slug = rest && rest[0];
    /* Le lieu courant (Ctx.place) prime quand la route le désigne :
       on garde ainsi son vrai nom, avec ses accents. */
    const pl = Ctx.place();
    city = (!slug || (pl && pl.name && villeSlug(pl.name) === villeSlug(unslug(slug)))) ? (pl.name || 'Le Touquet') : unslug(slug);
    /* Une autre ville s'ouvre en page de niveau 2 : son nom est déjà
       le titre de la barre du haut, l'en-tête ne le répète pas. */
    niveau2 = city !== (pl && pl.name);
    load();
  }
  const unslug = (s) => ({ 'le-touquet': 'Le Touquet', 'meribel': 'Méribel' })[s] || s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  function load() {
    const season = UI.day.season();
    const cached = Store.get(cacheKey(city, season), null);
    perime = false; majRatee = false; dataAt = null;
    if (cached) { data = cached.data; render(cached.at); return; }
    /* Plan B : un guide déjà écrit pour cette ville (une autre saison,
       un autre « avec qui ») s'affiche tout de suite, daté, pendant
       que le nouveau s'écrit. Si l'IA ne répond pas, il reste. */
    const ancien = guideEnCache(city);
    data = ancien ? ancien.data : null;
    perime = !!ancien;
    render(ancien ? ancien.at : null);
    generate();
  }
  let perime = false, majRatee = false;
  function guideEnCache(nom) {
    const pre = 'ever.v1.s.guide:' + String(nom).toLowerCase() + ':';
    let best = null;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf(pre) !== 0) continue;
        const v = JSON.parse(localStorage.getItem(k));
        if (v && v.data && (!best || v.at > best.at)) best = v;
      }
    } catch (e) { /* stockage indisponible : pas de plan B */ }
    return best;
  }

  let dataAt = null;
  function render(at) {
    if (at) dataAt = at;
    at = at || dataAt;
    if (!data) {
      root.innerHTML = '<div class="wrap">' + header() +
        '<div class="section"><div class="panel" style="text-align:center;padding:30px 18px">' +
        UI.thinking('Écriture du guide ' + prep(city, 'de') + '…') +
        '<p class="muted" style="font-size:12.5px;margin-top:8px">Une dizaine de secondes, une seule fois par saison.</p>' +
        '</div></div>' + ZONE + '</div>';
      bindHeader(); monterBonsPlans();
      return;
    }

    /* ============================================================
       Le guide, en cartes

       Le contenu ne bouge pas : c'est la forme qui changeait tout.
       Quatorze sections empilees les unes sous les autres se
       parcourent au pouce pendant une minute avant de trouver
       « ou boire un verre ». En cartes, on voit tout d'un coup et
       on ouvre celle qu'on veut.
       ============================================================ */
    const dispo = SECTIONS.filter((sec) => {
      const v = data[sec.k];
      return v && (Array.isArray(v) ? v.length : String(v).trim());
    });

    root.innerHTML = '<div class="wrap">' +
      header() +
      (at ? '<div class="section" style="padding-bottom:0"><p class="ville-date">' +
        Icon('clock', 14) + '<span>' + (perime
          ? 'Guide du ' + UI.esc(UI.fmt.date(at)) + ', écrit pour une autre saison. ' + (AI.available() && !majRatee ? 'Mise à jour en cours…' : 'Mise à jour impossible pour l\'instant.')
          : 'Guide écrit le ' + UI.esc(UI.fmt.date(at)) + '. Vérifie les horaires avant de te déplacer.') +
        '</span></p></div>' : '') +
      ZONE +
      fiveThings() +
      mustSee() +
      '<div class="section">' +
        '<div class="secbar"><h2>Le guide ' + UI.esc(prep(city, 'de')) + '</h2></div>' +
        Cartes.grille(dispo.map((sec) => ({
          id: sec.k, titre: sec.nom, ph: sec.ph, type: 'icone',
          sous: Array.isArray(data[sec.k]) ? data[sec.k].length + (data[sec.k].length > 1 ? ' entrées' : ' entrée') : 'À lire'
        }))) +
      '</div>' +
      Portes.section('', [
        { act: 'roue',     nom: 'Tourner ici',  sub: 'Dans le guide', ph: 'boussole' },
        { act: 'adresses', nom: 'Mes adresses', sub: nbAdresses(), ph: 'lieu' },
        { act: 'refresh',  nom: 'Actualiser',   sub: at ? 'Écrit le ' + UI.fmt.dateShort(at) : 'Réécrire le guide', ph: 'actualiser' }
      ]) +
      '<div class="section" style="padding-top:0"><p class="muted" style="font-size:11px;line-height:1.5">' +
      'Guide écrit par IA. Les horaires et les établissements changent.</p></div>' +
      '</div>';

    bindHeader(); bindBody(); monterBonsPlans();
    if (global.Stock) Stock.peupler(root);

    root.querySelectorAll('[data-kart]').forEach((b) => b.onclick = () => {
      const sec = SECTIONS.find((x) => x.k === b.dataset.kart);
      if (sec) ouvrirSection(sec);
    });
  }

  /* Les bons plans et sorties de la semaine, propres au profil.
     Ils vivent dans leur propre module et se chargent en parallele
     du guide : on n'attend pas l'un pour voir l'autre. La zone est
     remontee a chaque rendu, le module garde son cache du jour. */
  const ZONE = '<div data-bonsplans></div>';
  function monterBonsPlans() {
    const z = root.querySelector('[data-bonsplans]');
    if (!z || !global.BonsPlans) return;
    const p = Ctx.place();
    BonsPlans.monter(z, city, p && p.name === city ? p : null, (c) => { city = c.name; niveau2 = false; load(); });
  }

  /* Une section du guide, dans sa pop-up. Les lieux y sont des
     cartes ; toucher une carte ouvre la fiche avec sa carte
     geographique, et la fleche ramene a la section. */
  function ouvrirSection(sec) {
    const v = data[sec.k];
    const teinte = ['#7A2E54', '#BE5F8C'];

    /* Une fiche à lire doit donner envie : l'objet de la rubrique en
       grand, une première phrase mise en avant, puis des paragraphes
       courts qui respirent. Les listes deviennent des cartes
       numérotées. */
    const entete = '<div class="lecvis">' + Vis.html(sec.ph) + '</div>';
    if (sec.type === 'text') {
      const phrases = String(v).match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [String(v)];
      const lead = phrases.shift().trim();
      const paras = [];
      for (let i = 0; i < phrases.length; i += 2) paras.push(phrases.slice(i, i + 2).join(' ').trim());
      Cartes.ouvrir({
        tete: Cartes.tete(sec.nom, city, teinte, sec.art),
        corps: '<article class="lecture">' + entete +
          '<p class="lead">' + UI.esc(lead) + '</p>' +
          paras.filter(Boolean).map((x) => '<p>' + UI.esc(x) + '</p>').join('') +
          '</article>'
      });
      return;
    }
    if (sec.type === 'list') {
      Cartes.ouvrir({
        tete: Cartes.tete(sec.nom, v.length + (v.length > 1 ? ' points' : ' point'), teinte, sec.art),
        corps: '<article class="lecture">' + entete +
          '<div class="lecliste">' + v.map((x, i) =>
            '<div class="lecpoint"><span class="n">' + (i + 1) + '</span><p>' + UI.esc(x) + '</p></div>').join('') + '</div>' +
          '</article>'
      });
      return;
    }

    Cartes.ouvrir({
      tete: Cartes.tete(sec.nom, v.length + (v.length > 1 ? ' adresses ' : ' adresse ') + prep(city), teinte, sec.art),
      corps: Cartes.grille(v.map((x, i) => ({
        id: 'p' + i, titre: x.nom, sous: x.description || x.adresse || '',
        img: Vis.src(Vis.trouve(x.nom, 'lieu') || sec.ph)
      }))),
      onCarte: (id) => {
        const x = v[Number(String(id).slice(1))];
        if (!x) return;
        ouvrirLieuGuide(x, sec);
      }
    });
  }

  /* La fiche d'un lieu du guide : la carte geographique en haut,
     jamais un rectangle gris. */
  function ouvrirLieuGuide(x, sec) {
    Cartes.empiler({
      tete: Cartes.tete(x.nom, sec.nom, ['#1F5E93', '#4E93CE'], sec.art),
      corps:
        '<div class="minicarte" data-mini></div>' +
        (x.description ? '<p class="mdesc" style="margin-top:14px">' + UI.esc(x.description) + '</p>' : '') +
        (x.adresse ? '<p class="aide">' + UI.esc(x.adresse) + '</p>' : '') +
        '<div class="btnrow" style="margin-top:16px">' +
          '<button class="btn primary grow lg" data-plan>' + Icon('map', 17) + 'Voir le plan</button>' +
          '<button class="btn lg" data-gard aria-label="Garder">' + Icon('star', 17) + '</button>' +
        '</div>',
      onMount: (sh) => {
        if (global.MapPick && MapPick.mini) {
          MapPick.mini(sh.querySelector('[data-mini]'),
            { nom: x.nom, adresse: [x.adresse, city].filter(Boolean).join(', ') });
        }
        sh.querySelector('[data-plan]').onclick = () => {
          UI.closeSheet();
          MapPick.fiche({ nom: x.nom, adresse: x.adresse, ville: city, categorie: sec.nom, pitch: x.description });
        };
        sh.querySelector('[data-gard]').onclick = () => {
          garder({ nom: x.nom, kind: kindOf(sec.k), adresse: x.adresse || '' });
        };
      }
    });
  }

  /* La ville, puis la pastille Lieu + rayon : la même feuille que
     dans Idées et sur Aujourd'hui, une seule source pour le lieu. */
  function header() {
    return '<div class="section" style="padding-top:16px">' +
      '<div class="ville-tete">' +
        '<div class="grow">' + (niveau2 ? '' : '<b>' + UI.esc(city) + '</b>') +
        '<small>Guide · ' + UI.esc(SAISON[UI.day.season()] || UI.day.season()) + '</small></div>' +
        '<button class="chip ville-lieu" data-city aria-label="Changer de ville">' + Icon('pin', 15) + 'Changer' + '</button>' +
      '</div>' +
      '<div class="chips ville-ctx" role="group" aria-label="Avec qui">' + CONTEXTES.map((c) =>
        '<button class="chip ' + (contexte() === c.id ? 'on' : '') + '" data-ctxt="' + c.id + '"' +
        (contexte() === c.id ? ' aria-pressed="true"' : '') + '>' + UI.esc(c.nom) + '</button>').join('') +
      '</div></div>';
  }

  function fiveThings() {
    const l = data.cinq_choses || [];
    if (!l.length) return '';
    return '<div class="section"><div class="panel" style="background:var(--accent-soft)">' +
      '<h3 style="font-size:15px;margin-bottom:10px;display:flex;align-items:center;gap:8px">' + Icon('sparkle', 17) + 'Cinq choses à savoir</h3>' +
      '<ol style="padding-left:20px">' + l.map((x) => '<li style="margin-bottom:8px;font-size:14px;line-height:1.5">' + UI.esc(x) + '</li>').join('') + '</ol>' +
      '</div></div>';
  }

  function mustSee() {
    const l = data.a_ne_pas_manquer || [];
    if (!l.length) return '';
    return '<div class="section"><div class="sechead"><h2 style="font-size:17px">À ne pas manquer</h2></div>' +
      '<div class="grid tight">' + l.map((x) =>
        '<div class="card" data-place="' + UI.attr(x.nom) + '" data-pitch="' + UI.attr(x.description || '') + '" data-adresse="' + UI.attr(x.adresse || '') + '" data-cat="À ne pas manquer" style="cursor:pointer">' +
        '<div class="bd" style="padding:14px">' +
        '<h3 style="font-size:15px">' + UI.esc(x.nom) + '</h3>' +
        '<p class="muted" style="font-size:12.5px;margin-top:6px;line-height:1.45">' + UI.esc(x.description || '') + '</p>' +
        (x.distance ? '<div class="meta"><span>' + UI.esc(x.distance) + '</span></div>' : '') +
        '</div></div>').join('') + '</div></div>';
  }

  const kindOf = (k) => ({ ou_manger: 'restaurant', ou_boire: 'bar', ou_cafe: 'cafe', shopping: 'shopping', ou_sortir: 'bar', a_voir: 'monument', a_faire: 'autre', insolite: 'monument' })[k] || 'autre';

  /* ---------- Génération ---------- */
  const SCHEMA = AI.T.obj({
    cinq_choses: AI.T.arr(AI.T.str(''), 'Exactement cinq informations utiles ou surprenantes'),
    a_savoir: AI.T.arr(AI.T.str(''), 'Informations essentielles, quatre a six'),
    histoire: AI.T.str('Un paragraphe, l essentiel seulement'),
    culture: AI.T.str('Un paragraphe sur les particularites locales'),
    connue_pour: AI.T.str('Deux phrases'),
    a_voir: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), description: AI.T.str('Une ligne'), adresse: AI.T.str('') }), 'Cinq maximum'),
    a_faire: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), description: AI.T.str(''), adresse: AI.T.str('') }), 'Cinq maximum'),
    ou_manger: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), description: AI.T.str(''), adresse: AI.T.str('') }), 'Cinq maximum'),
    ou_boire: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), description: AI.T.str(''), adresse: AI.T.str('') }), 'Cinq maximum'),
    ou_cafe: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), description: AI.T.str(''), adresse: AI.T.str('') }), 'Trois maximum'),
    ou_sortir: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), description: AI.T.str(''), adresse: AI.T.str('') }), 'Trois maximum'),
    shopping: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), description: AI.T.str(''), adresse: AI.T.str('') }), 'Trois maximum'),
    bons_plans: AI.T.arr(AI.T.str(''), 'Quatre conseils concrets'),
    insolite: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), description: AI.T.str(''), adresse: AI.T.str('') }), 'Trois maximum'),
    a_ne_pas_manquer: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), description: AI.T.str(''), distance: AI.T.str('') }), 'Trois maximum'),
    pratique: AI.T.arr(AI.T.str(''), 'Transport, stationnement, meilleure période, spécificités')
  }, ['cinq_choses', 'a_savoir', 'connue_pour']);

  async function generate(force) {
    if (!AI.available()) {
      if (data) { render(null); return; }
      sansGuide('Le guide s\'écrit avec l\'IA, indisponible pour l\'instant.', false);
      return;
    }
    const pour = city;
    const season = UI.day.season();
    try {
      const res = await AI.json(
        "Ecris un guide court et utile de " + city + ", pour quelqu'un qui vient d'arriver.\n\n" +
        "Contexte : nous sommes en " + season + ", le " + new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) + ".\n" +
        (contexte() !== 'auto' ? "Le visiteur vient " + ({ solo: 'seul', couple: 'à deux', amis: 'entre amis', famille: 'en famille avec des enfants' })[contexte()] + " : adapte les sélections sans jamais le mentionner explicitement.\n" : '') +
        "\n" +
        "Règles :\n" +
        "- Qualite plutôt que quantite : quelques lignes justes valent mieux qu'une liste longue.\n" +
        "- Mets en avant ce qui a du sens a cette saison.\n" +
        "- N'invente aucun établissement. Si tu n'es pas sur, mets moins d'entrées.\n" +
        "- Pas de superlatifs creux, pas de ton d'office de tourisme.\n" +
        "- Une ligne par lieu, précise et concrete.\n" +
        "- Réponds en francais.",
        SCHEMA, { cache: !force, ttl: 30 * 86400e3, temperature: 0.7 });
      Store.set(cacheKey(pour, season), { at: Date.now(), data: res });
      /* L'utilisateur a pu changer de ville ou quitter la page pendant
         l'écriture : on garde le guide en cache sans l'afficher. */
      if (pour !== city || !root || !root.isConnected) return;
      data = res;
      perime = false;
      /* « Découvrir une ville » : seulement le guide d'une ville
         autre que celle où l'on est (B6). */
      const ici = Ctx.place();
      if (global.Game && !(ici && ici.name && villeSlug(ici.name) === villeSlug(pour))) Game.award('guide', 12);
      render(Date.now());
    } catch (e) {
      if (pour !== city || !root || !root.isConnected) return;
      /* Un ancien guide reste affiché : on le dit, sans l'effacer. */
      if (data) { majRatee = true; UI.toast('Mise à jour impossible : ' + AI.humanError(e)); render(null); return; }
      sansGuide(AI.humanError(e), true);
    }
  }

  /* Pas de guide du tout (jamais écrit, IA absente ou en panne) : un
     message neutre, et ce qui marche sans IA. */
  function sansGuide(message, reessayer) {
    root.innerHTML = '<div class="wrap">' + header() + ZONE + '<div class="section">' +
      '<div class="panel ville-sans">' + Icon('book', 22) +
      '<b>Pas de guide ' + UI.esc(prep(city, 'de')) + ' pour l\'instant</b><p>' + UI.esc(message) + '</p>' +
      (reessayer ? '<button class="btn primary block" data-act="retry">' + Icon('refresh', 16) + 'Réessayer</button>' : '') +
      '<button class="btn block" data-act="adresses" style="margin-top:8px">' + Icon('pin', 16) + 'Mes adresses</button>' +
      '</div></div></div>';
    bindHeader(); monterBonsPlans();
    const r = root.querySelector('[data-act="retry"]');
    if (r) r.onclick = () => { UI.haptic('tap'); data = null; render(); generate(true); };
    root.querySelector('[data-act="adresses"]').onclick = ouvrirAdresses;
  }

  /* La roue depuis le guide : elle tire dans les listes du guide
     lui-même, pas dans les activités génériques. C'est ce qui rend
     le guide utile le premier jour dans une ville inconnue. */
  const SPINNABLE = [
    { k: 'ou_manger', nom: 'Un restaurant', icon: 'fork', kind: 'restaurant' },
    { k: 'ou_boire',  nom: 'Un bar',        icon: 'glass', kind: 'bar' },
    { k: 'ou_cafe',   nom: 'Un café',       icon: 'coffee', kind: 'cafe' },
    { k: 'a_faire',   nom: 'Une activité',  icon: 'activity', kind: 'autre' },
    { k: 'a_voir',    nom: 'Un lieu à voir', icon: 'pin', kind: 'monument' }
  ];

  function spinFromGuide() {
    const avail = SPINNABLE.filter((s) => (data[s.k] || []).length);
    if (!avail.length) { UI.toast('Le guide n\'a rien à faire tourner'); return; }

    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px;margin-bottom:4px">Faire tourner la roue</h2>' +
      '<p class="secdesc">Dans les sélections du guide ' + UI.esc(prep(city, 'de')) + '.</p>' +
      '<div class="list">' + avail.map((s, i) =>
        '<button class="rowitem" data-s="' + i + '"><span class="ic">' + Icon(s.icon, 17) + '</span>' +
        '<span class="tx"><b>' + UI.esc(s.nom) + '</b><small>' + (data[s.k] || []).length + ' dans le guide</small></span>' +
        '<span class="rt">' + Icon('next', 15) + '</span></button>').join('') + '</div>' +
      '<div id="guideRoul" style="margin-top:16px"></div></div>', {
      onMount: (sheet) => {
        sheet.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => {
          const sec = avail[+b.dataset.s];
          const rows = (data[sec.k] || []).map((x, i) => ({
            id: 'g' + i, label: x.nom, nom: x.nom, icon: sec.icon,
            description: x.description, adresse: x.adresse || '', kind: sec.kind
          }));
          const box = sheet.querySelector('#guideRoul');
          Roulette.mount(box, {
            items: () => rows,
            cta: 'TOURNER',
            onResult: (r, out) => {
              out.innerHTML = '<div class="result"><div class="rbody">' +
                '<div class="rkick">' + UI.esc(sec.nom) + '</div>' +
                '<h3>' + UI.esc(r.nom) + '</h3>' +
                (r.description ? '<p class="muted" style="font-size:13.5px;margin-top:6px">' + UI.esc(r.description) + '</p>' : '') +
                (r.adresse ? '<div class="rmeta"><span>' + UI.esc(r.adresse) + '</span></div>' : '') +
                '<div class="ract">' +
                  '<button class="btn sm primary" data-go>' + Icon('location', 15) + 'Voir sur la carte</button>' +
                  '<button class="btn sm" data-keep>' + Icon('star', 15) + 'Garder</button>' +
                '</div></div></div>';
              /* On ouvre la fiche du lieu dans l'application, avec
                 sa carte, plutot que de partir directement dehors. */
              out.querySelector('[data-go]').onclick = () => MapPick.fiche({
                nom: r.nom, adresse: r.adresse || '', ville: city,
                pitch: r.description || '', categorie: r.kind || ''
              });
              out.querySelector('[data-keep]').onclick = () => {
                garder({ nom: r.nom, kind: r.kind, adresse: r.adresse || '' });
              };
              /* Un tirage, pas une sortie : voir activities.js. */
              Store.log('tirage', { id: 'guide-' + slug(r.nom), label: r.nom, kind: r.kind });
            }
          });
          box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      }
    });
  }

  function bindHeader() {
    const b = root.querySelector('[data-city]');
    if (b) b.onclick = () => {
      if (global.Activities && Activities.lieu) {
        Activities.lieu(() => {
          const pl = Ctx.place();
          if (pl && pl.name && pl.name !== city) { city = pl.name; niveau2 = false; load(); } else render(null);
        });
      } else pickCity();
    };
    root.querySelectorAll('[data-ctxt]').forEach((x) => x.onclick = () => {
      Store.set('guideContexte', x.dataset.ctxt);
      UI.haptic('select');
      load();
    });
  }

  function bindBody() {
    root.querySelectorAll('[data-place]').forEach((el) => el.onclick = (e) => {
      if (e.target.closest('[data-savep]')) return;
      MapPick.fiche({
        nom: el.dataset.place, ville: city,
        adresse: el.dataset.adresse || '',
        pitch: el.dataset.pitch || '',
        categorie: el.dataset.cat || ''
      });
    });
    root.querySelectorAll('[data-savep]').forEach((b) => b.onclick = (e) => {
      e.stopPropagation();
      let p; try { p = JSON.parse(b.dataset.savep); } catch (err) { return; }
      garder(p);
    });
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => {
      /* Le guide actuel reste affiché pendant la réécriture. */
      if (b.dataset.act === 'refresh') { UI.haptic('tap'); UI.toast('Je réécris le guide…'); generate(true); }
      if (b.dataset.act === 'roue') spinFromGuide();
      if (b.dataset.act === 'adresses') ouvrirAdresses();
    });
  }
  /* Mes adresses : la même liste que dans Idées (menu ⋯). */
  function nbAdresses() {
    const ville = villeSlug(city);
    const n = Store.all('places').filter((x) => !x.city || x.city === ville).length;
    return n ? n + ' à toi ici' : 'Garde celles du guide';
  }
  function ouvrirAdresses() {
    if (global.Activities && Activities.adresses) Activities.adresses();
  }
  function slug(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  /* La même clé de ville qu'Activités (« le-touquet » pour « Le
     Touquet-Paris-Plage »), pour que les adresses gardées ici
     ressortent dans la roue. */
  function villeSlug(nom) {
    return (global.Activities && Activities.citySlug) ? Activities.citySlug(nom) : slug(nom);
  }

  /* Garder une adresse du guide, une seule fois. Sans coordonnées :
     celles du centre-ville fausseraient la carte et les distances ;
     la fiche géocode l'adresse elle-même. */
  const normNom = (s) => slug(s).replace(/-/g, '');
  function garder(p) {
    const ville = villeSlug(city);
    const deja = Store.all('places').find((x) => normNom(x.nom) === normNom(p.nom) && (!x.city || x.city === ville));
    if (deja) { UI.haptic('light'); UI.toast('Déjà dans tes adresses'); return; }
    Store.add('places', { nom: p.nom, kind: p.kind || 'autre', adresse: p.adresse || '', city: ville, source: 'guide' });
    UI.haptic('success'); UI.toast('Ajouté à tes adresses');
  }

  function pickCity() {
    UI.openSheet('<div class="mbody" style="padding-top:6px"><h2 style="font-size:22px;margin-bottom:12px">Quelle ville ?</h2>' +
      '<label class="search" style="box-shadow:var(--sh-inset)">' + Icon('search', 17) +
      '<input data-q placeholder="Paris, Lisbonne, Méribel…" autocomplete="off"></label>' +
      '<div data-res style="margin-top:12px"></div></div>', {
      onMount: (s) => {
        const q = s.querySelector('[data-q]'), out = s.querySelector('[data-res]');
        setTimeout(() => q.focus(), 260);
        q.oninput = UI.debounce(async () => {
          if (q.value.trim().length < 2) { out.innerHTML = ''; return; }
          out.innerHTML = UI.thinking('Recherche…');
          const r = await Ctx.searchCity(q.value.trim());
          out.innerHTML = r.length ? '<div class="list">' + r.map((c, i) =>
            '<button class="rowitem" data-i="' + i + '">' +
            (global.MapPick && MapPick.vignette(c) || '<span class="ic">' + Icon('pin', 17) + '</span>') +
            '<span class="tx"><b>' + UI.esc(c.name) + '</b><small>' + UI.esc(c.label) + '</small></span></button>').join('') + '</div>'
            : '<p class="muted" style="font-size:13px">Aucun résultat.</p>';
          out.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => {
            const c = r[+b.dataset.i];
            Ctx.setPlace(c); city = c.name; niveau2 = false; UI.closeSheet(); load();
          });
        }, 400);
      }
    });
  }

  App.register('city', { mount: mount });
  global.City = { mount };
})(window);
