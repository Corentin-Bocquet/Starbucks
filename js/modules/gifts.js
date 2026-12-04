/* ============================================================
   EVER · Cadeaux : "Qu'est-ce que je lui offre ?"

   Trois couches :
     1. les listes explicites, celles que la personne assume
     2. les indices privés : ce que la personne aime sans l'avoir
        demandé. Ils restent invisibles pour elle et servent de
        matière à l'IA. C'est la partie qui change tout.
     3. les suggestions générées, qu'on peut promouvoir en vraie
        idée cadeau d'un geste.
   ============================================================ */
(function (global) {
  'use strict';

  let root = null, personId = null, roul = null;

  const people  = () => Store.all('people');
  /* « Sa liste » : les idées pas encore offertes. Une idée offerte
     garde sa ligne, avec la date, dans « Déjà offert ». */
  const gifts   = (pid) => Store.all('gifts').filter((g) => g.person === pid && !g.offert);
  const offerts = (pid) => Store.all('gifts').filter((g) => g.person === pid && g.offert)
    .sort((a, b) => String(b.offert).localeCompare(String(a.offert)));
  const hints   = (pid) => Store.all('giftHints').filter((h) => h.person === pid);
  const sugg    = (pid) => Store.all('giftIdeas').filter((s) => s.person === pid);

  function mount(el, rest) {
    root = el;
    /* La fiche d'une personne est une page de niveau 2,
       #/sortir/cadeaux/<id> : c'est la route qui la désigne. */
    personId = (rest && rest[0]) || null;
    if (personId && !Store.find('people', personId)) personId = null;
    render();
  }

  /* La prochaine fois que tombe sa date importante (un anniversaire
     revient chaque année), en jours depuis aujourd'hui. */
  function prochaineDate(p) {
    const dt = String((p && p.date) || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return null;
    const [y, m, j] = UI.day.today().split('-').map(Number);
    const base = Date.UTC(y, m - 1, j);
    const mm = Number(dt.slice(5, 7)), jj = Number(dt.slice(8, 10));
    /* Né un 29 février : les années sans 29, on fête le 28. */
    const bissextile = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
    const le = (a) => Date.UTC(a, mm - 1, (mm === 2 && jj === 29 && !bissextile(a)) ? 28 : jj);
    let cible = le(y);
    if (cible < base) cible = le(y + 1);
    const iso = new Date(cible).toISOString().slice(0, 10);
    return { jours: Math.round((cible - base) / 864e5), iso: iso,
      le: new Date(cible).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }) };
  }
  const dansJours = (n) => n === 0 ? 'aujourd\'hui' : n === 1 ? 'demain' : 'dans ' + n + ' jours';
  const DOTS = (global.Icon && Icon.has && Icon.has('more')) ? Icon('more', 20)
    : '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">' +
      '<circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>';

  /* ============================================================
     La fiche d'un proche (niveau 2)

     Le prénom est déjà le titre de la barre du haut : l'en-tête ne
     le répète pas. Il montre ce qui manque à la barre : le visage,
     la relation, la prochaine date et le compte à rebours. Une seule
     action principale (« Trouver une idée », la roue dans une
     pop-up), un menu ⋯ pour le reste (modifier, noter un cadeau
     offert, partager, supprimer).
     ============================================================ */
  function render() {
    if (!personId) return renderPeople();
    Store.set('lastPerson', personId);
    const p = Store.find('people', personId);
    const list = gifts(personId);
    const d = prochaineDate(p);
    const rel = p.relation && p.relation !== 'autre' ? p.relation.charAt(0).toUpperCase() + p.relation.slice(1) : 'Proche';
    const aPhoto = p.photo || p.photoUrl;

    root.innerHTML = '<div class="wrap">' +
      '<div class="section kp-tete">' +
        '<button class="kp-avatar" data-act="photoPerson" aria-label="' + UI.attr(aPhoto ? 'Changer la photo' : 'Ajouter une photo') + '">' +
          (aPhoto ? Photos.img(p, 'photo', 'width:100%;height:100%;object-fit:cover')
            : (global.Stock ? Stock.ic(p.relation || p.nom, { classe: 'fond' }) : Icon('user', 26))) +
        '</button>' +
        '<div class="kp-tx">' +
          '<b>' + UI.esc(rel) + '</b>' +
          '<small>' + (d ? 'Le ' + UI.esc(d.le) + (d.jours <= 30 ? '' : ' · ' + UI.esc(dansJours(d.jours))) : 'Pas de date importante') + '</small>' +
          ligneEnsemble(p.id) +
        '</div>' +
        (d && d.jours <= 30 ? '<span class="kp-j' + (d.jours <= 14 ? ' proche' : '') + '" aria-label="' + UI.attr(dansJours(d.jours)) + '">' + (d.jours ? 'J-' + d.jours : 'Aujourd\'hui') + '</span>' : '') +
        '<button class="tbtn kp-plus" data-act="menu" aria-label="Plus d\'actions">' + DOTS + '</button>' +
      '</div>' +
      '<div class="section kp-cta">' +
        (list.length
          ? '<button class="btn primary block lg" data-act="roue">' + Icon('dice', 19) + 'Trouver une idée</button>' +
            '<p class="act-sous">La roue choisit dans sa liste, ses favoris d\'abord.</p>'
          : '<button class="btn primary block lg" data-act="addGift">' + Icon('plus', 18) + 'Ajouter une première idée</button>') +
      '</div>' +
      listBlock(list) +
      hintBlock() +
      suggBlock() +
      offertsBlock() +
      '</div>';
    Photos.hydrate(root);
    if (global.Stock) Stock.peupler(root);
    bind();
  }

  const catIcon = (c) => (SEED.GIFT_CATS.find((x) => x.id === c) || { icon: 'gift' }).icon;
  const catNom = (c) => (SEED.GIFT_CATS.find((x) => x.id === c) || {}).nom || '';

  /* La grille « Pour qui ? » : les proches dont la date approche
     passent devant, avec leur compte à rebours. */
  function renderPeople() {
    const list = people().slice().sort((a, b) => {
      const da = prochaineDate(a), db = prochaineDate(b);
      return (da ? da.jours : 999) - (db ? db.jours : 999) || String(a.nom).localeCompare(String(b.nom), 'fr');
    });
    root.innerHTML = '<div class="wrap">' +
      '<div class="section" style="padding-top:16px">' +
        '<h2 style="font-size:22px">Pour qui ?</h2>' +
        '<p class="secdesc">Une fiche par proche : ses envies, ses goûts (privés) et ce que tu lui as déjà offert.</p>' +
        (list.length
          ? '<div class="kgrille">' + list.map((p) => {
              const aPhoto = p.photo || p.photoUrl;
              const d = prochaineDate(p);
              const n = gifts(p.id).length;
              /* L'image de repli reste toujours dessous : une photo
                 qui ne s'affiche pas (copie locale absente sur un
                 autre appareil, envoi raté) ne laisse plus une carte
                 vide, elle se cache et le repli apparaît. */
              return '<button class="kart" data-p="' + UI.attr(p.id) + '">' +
                '<span class="vis">' + (global.Stock ? Stock.ic(p.relation || p.nom, { classe: 'fond' }) : '') +
                  (aPhoto ? Photos.img(p, 'photo', 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover') : '') +
                '</span>' +
                '<span class="voile"></span>' +
                (d && d.jours <= 30 ? '<span class="badge kp-j' + (d.jours <= 14 ? ' proche' : '') + '">J-' + d.jours + '</span>' : '') +
                '<span class="tx"><b>' + UI.esc(p.nom) + '</b>' +
                '<small>' + (n ? n + ' idée' + (n > 1 ? 's' : '') : 'Aucune idée') + '</small></span>' +
                '</button>';
            }).join('') + '</div>'
          : UI.empty('users', "Personne pour l'instant", 'Ajoute un proche pour noter ses envies au fil de l\'eau.')) +
        '<div class="btnrow" style="margin-top:16px">' +
          '<button class="btn primary grow lg" data-act="addPerson">' + Icon('plus', 17) + 'Ajouter quelqu\'un</button>' +
          (list.length ? '<button class="btn lg" data-act="magasin" aria-label="Vu en magasin" title="Vu en magasin">' + Icon('camera', 17) + '</button>' : '') +
          '<button class="btn lg" data-act="share" aria-label="Listes partagées" title="Listes partagées">' + Icon('users', 17) + '</button>' +
        '</div>' +
      '</div></div>';
    Photos.hydrate(root);
    if (global.Stock) Stock.peupler(root);
    bind();
  }

  function listBlock(list) {
    return '<div class="section"><div class="sechead"><h2 style="font-size:16px">Sa liste</h2>' +
      '<button data-act="addGift">Ajouter</button></div>' +
      (list.length ? '<div class="list">' + list.map((g) =>
        '<div class="rowitem kp-ligne"><button class="kp-ouvre" data-gift="' + UI.attr(g.id) + '">' +
          '<span class="ic' + (g.photo || g.photoUrl ? ' photo' : '') + '">' +
            (g.photo || g.photoUrl ? Photos.img(g, 'photo') : Icon(catIcon(g.cat), 17)) + '</span>' +
          '<span class="tx"><b>' + UI.esc(g.nom) + '</b><small>' + UI.esc([catNom(g.cat), g.prix, g.magasin ? 'Vu ' + g.magasin : ''].filter(Boolean).join(' · ')) + '</small></span>' +
        '</button>' +
        '<button class="rt kp-suppr" data-rmgift="' + UI.attr(g.id) + '" aria-label="' + UI.attr('Retirer ' + g.nom) + '">' + Icon('trash', 16) + '</button></div>').join('') + '</div>'
        : '<p class="act-vide">' + Icon('info', 15) + '<span>Rien encore. Note une envie dès que tu l\'entends, ou ses goûts ci-dessous pour demander des idées.</span></p>') + '</div>';
  }

  function hintBlock() {
    const h = hints(personId);
    return '<div class="section"><div class="sechead"><h2 style="font-size:16px">Ses goûts</h2>' +
      '<button data-act="addHint">Ajouter</button></div>' +
      (h.length ? '<div class="list">' + h.map((x) =>
        '<div class="rowitem"><span class="ic">' + Icon('heart', 17) + '</span>' +
        '<span class="tx"><b>' + UI.esc(x.nom) + '</b>' + (x.note ? '<small>' + UI.esc(x.note) + '</small>' : '') + '</span>' +
        '<button class="rt kp-suppr" data-rmhint="' + UI.attr(x.id) + '" aria-label="' + UI.attr('Retirer ' + x.nom) + '">' + Icon('trash', 16) + '</button></div>').join('') + '</div>'
        : '<p class="act-vide">' + Icon('info', 15) + '<span>Les fleurs, un parfum précis, un restaurant, une couleur : tout compte.</span></p>') +
      '<p class="kp-prive">' + Icon('lock', 13) + 'Privé : jamais partagé, même avec sa liste. Sert seulement aux suggestions.</p>' +
      '</div>';
  }

  function suggBlock() {
    const s = sugg(personId);
    return '<div class="section"><div class="sechead"><h2 style="font-size:16px">Suggestions</h2>' +
      (s.length ? '<button data-act="ai">Renouveler</button>' : '') + '</div>' +
      (s.length ? '<div class="list">' + s.map((x) =>
        '<button class="rowitem" data-idea="' + UI.attr(x.id) + '"><span class="ic">' + Icon('sparkle', 17) + '</span>' +
        '<span class="tx"><b>' + UI.esc(x.nom) + '</b><small>' + UI.esc(x.pourquoi || '') + '</small></span>' +
        '<span class="rt">' + Icon('next', 15) + '</span></button>').join('') + '</div>'
        : '<div class="panel kp-sugg"><p class="muted">À partir de ses goûts, des idées du même esprit : objets, expériences, et où les trouver.</p>' +
          '<button class="btn soft" data-act="ai">' + Icon('sparkle', 17) + 'Chercher des idées</button></div>') +
      '</div>';
  }

  /* Déjà offert : la mémoire qui évite d'offrir deux fois la même
     chose, et qui nourrit les suggestions (« déjà offert, ne pas
     répéter »). */
  function offertsBlock() {
    const l = offerts(personId);
    if (!l.length) return '';
    return '<div class="section"><div class="sechead"><h2 style="font-size:16px">Déjà offert</h2>' +
      '<button data-act="offert">Noter</button></div>' +
      '<div class="list">' + l.map((g) =>
        '<div class="rowitem"><span class="ic">' + Icon('check', 17) + '</span>' +
        '<span class="tx"><b>' + UI.esc(g.nom) + '</b><small>' + UI.esc(['Offert le ' + new Date(String(g.offert).slice(0, 10) + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }), g.occasion].filter(Boolean).join(' · ')) + '</small></span>' +
        '<button class="rt kp-suppr" data-rmgift="' + UI.attr(g.id) + '" aria-label="' + UI.attr('Retirer ' + g.nom) + '">' + Icon('trash', 16) + '</button></div>').join('') + '</div></div>';
  }

  /* La carte d'une idée : une action principale (« Je l'ai offert »),
     puis planifier l'achat, où l'acheter et le favori. */
  function card(g) {
    const isFav = Store.isFav('gift', g.id);
    return '<div class="result">' +
      (g.photo || g.photoUrl ? '<div class="so-cadeau-photo">' + Photos.img(g, 'photo') + '</div>' : '') +
      '<div class="rbody">' +
      '<div class="rkick">' + UI.esc(catNom(g.cat) || 'Cadeau') + '</div>' +
      '<h3>' + UI.esc(g.nom) + '</h3>' +
      (g.note ? '<p class="muted" style="font-size:13.5px;margin-top:6px">' + UI.esc(g.note) + '</p>' : '') +
      (g.prix || g.magasin ? '<div class="rmeta">' + (g.prix ? '<span>' + UI.esc(g.prix) + '</span>' : '') +
        (g.magasin ? '<span>Vu ' + UI.esc(g.magasin) + '</span>' : '') + '</div>' : '') +
      '<div class="ract">' +
        '<button class="btn primary grow lg" data-offert>' + Icon('gift', 17) + 'Je l\'ai offert</button>' +
        '<button class="btn lg" data-fav aria-label="Favori"><span class="etoile' + (isFav ? ' on' : '') + '">' + Icon('star', 17) + '</span></button>' +
      '</div>' +
      '<div class="act-second">' +
        '<button class="btn sm ghost" data-cal>' + Icon('calendar', 15) + 'Planifier l\'achat</button>' +
        '<button class="btn sm ghost" data-where>' + Icon('pin', 15) + 'Où l\'acheter</button>' +
      '</div></div></div>';
  }

  function bindCard(box, g) {
    box.querySelector('[data-cal]').onclick = () => planBuy(g.nom);
    box.querySelector('[data-fav]').onclick = (e) => {
      const on = Store.toggleFav('gift', g.id);
      UI.haptic('toggle');
      e.currentTarget.innerHTML = '<span class="etoile' + (on ? ' on' : '') + '">' + Icon('star', 17) + '</span>';
    };
    box.querySelector('[data-where]').onclick = () => whereToBuy(g.nom);
    box.querySelector('[data-offert]').onclick = () => marquerOffert(g.id);
  }

  /* Passe une idée de « Sa liste » à « Déjà offert ». Annulable. */
  function marquerOffert(id) {
    const g = Store.find('gifts', id);
    if (!g) return;
    const p = Store.find('people', g.person) || {};
    const d = prochaineDate(p);
    Store.put('gifts', id, { offert: UI.day.today(), occasion: d && d.jours <= 30 ? 'Pour le ' + d.le : '' });
    Store.log('cadeau-offert', { id: id, label: g.nom, person: g.person });
    UI.closeSheet();
    UI.haptic('success');
    render();
    UI.toast('Rangé dans « Déjà offert »', 0, { label: 'Annuler', fn: () => {
      Store.put('gifts', id, { offert: null, occasion: '' });
      render();
    } });
  }

  function ouvrirCadeau(id) {
    const g = Store.find('gifts', id);
    if (!g) return;
    UI.openSheet('<div class="mbody" style="padding-top:6px">' + card(g) + '</div>', {
      onMount: (sh) => { bindCard(sh, g); Photos.hydrate(sh); }
    });
  }

  function ouvrirRoue() {
    const p = Store.find('people', personId) || {};
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px;margin-bottom:4px">Une idée pour ' + UI.esc(p.nom || 'ce proche') + '</h2>' +
      '<p class="secdesc">La roue tire dans sa liste, ses favoris d\'abord.</p>' +
      '<div data-roul></div></div>', { onMount: (sh) => {
        roul = Roulette.mount(sh.querySelector('[data-roul]'), {
          items: () => gifts(personId).map((g) => Object.assign({}, g, { label: g.nom, icon: catIcon(g.cat) })),
          weight: (g) => (Store.isFav('gift', g.id) ? 80 : 50) + (g.priority || 0) * 10,
          cta: 'TOURNER',
          emptyText: 'Aucune idée dans sa liste',
          onResult: (g, box) => { box.innerHTML = card(g); bindCard(box, g); Photos.hydrate(box); Store.log('cadeau', { id: g.id, label: g.nom }); }
        });
      } });
  }

  function ouvrirMenu() {
    const p = Store.find('people', personId);
    if (!p) return;
    const ligne = (act, ic, nom, sous, danger) =>
      '<button class="rowitem' + (danger ? ' danger-txt' : '') + '" data-m="' + act + '"><span class="ic">' + Icon(ic, 17) + '</span>' +
      '<span class="tx"><b>' + nom + '</b>' + (sous ? '<small>' + UI.esc(sous) + '</small>' : '') + '</span></button>';
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px;margin-bottom:12px">' + UI.esc(p.nom) + '</h2>' +
      '<div class="list">' +
        ligne('editPerson', 'edit', 'Modifier la fiche', 'Prénom, relation, date, photo') +
        ligne('magasin', 'camera', 'Vu en magasin', 'Une photo, un prix : l\'idée rejoint sa liste') +
        ligne('offert', 'gift', 'Noter un cadeau offert', 'Pour ne jamais offrir deux fois la même chose') +
        ligne('planGen', 'calendar', 'Planifier l\'achat', prochaineDate(p) ? 'Quelques jours avant le ' + prochaineDate(p).le : 'Sur un créneau libre') +
        ligne('share', 'share', 'Partager sa liste', 'Sans ses goûts, qui restent privés') +
      '</div>' +
      '<div class="list" style="margin-top:12px">' + ligne('delPerson', 'trash', 'Supprimer ' + UI.esc(p.nom), '', true) + '</div>' +
      '</div>', { onMount: (sh) => {
        sh.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => {
          const a = b.dataset.m;
          if (a !== 'share' && a !== 'offert') UI.closeSheet();
          acts[a]();
        });
      } });
  }

  /* ============================================================
     IA
     ============================================================ */
  const IDEA_SCHEMA = AI.T.obj({
    idees: AI.T.arr(AI.T.obj({
      nom: AI.T.str('Idée concrete, précise, pas une catégorie'),
      categorie: AI.T.enu(['vetements', 'parfums', 'livres', 'jeux', 'objets', 'experiences', 'restaurants', 'voyages', 'deco', 'autre'], ''),
      pourquoi: AI.T.str('Une ligne, le lien avec ce que la personne aime déjà'),
      budget: AI.T.str('Fourchette de prix en euros'),
      ou: AI.T.str('Type de commerce ou enseigne ou le trouver en France')
    }))
  });

  async function aiIdeas() {
    if (!AI.available()) {
      return UI.echecIA('NO_KEY', {
        titre: "Les suggestions de cadeaux ne sont pas disponibles",
        repli: { nom: 'Ajouter une idée moi-même', faire: () => acts.addGift() }
      });
    }
    const p = Store.find('people', personId);
    const h = hints(personId), g = gifts(personId);
    if (!h.length && !g.length) { UI.toast('Ajoute d\'abord un indice ou une idée'); return; }

    UI.openSheet('<div class="mbody">' + UI.thinking('Recherche d\'idées…') + '</div>');
    try {
      const res = await AI.json(
        "Trouve des idées de cadeau pour une personne dont voici ce que je sais.\n\n" +
        (p.relation ? "Relation : " + p.relation + "\n" : '') +
        (p.age ? "Age approximatif : " + p.age + "\n" : '') +
        "Ses goûts : " + h.map((x) => x.nom + (x.note ? ' (' + x.note + ')' : '')).join(', ') + "\n" +
        (g.length ? "Déjà dans sa liste, à ne pas répéter : " + g.map((x) => x.nom).join(', ') + "\n" : '') +
        (offerts(personId).length ? "Déjà offert, à ne surtout pas reproposer : " + offerts(personId).map((x) => x.nom).join(', ') + "\n" : '') +
        "Lieu : " + Ctx.place().name + ", France.\n\n" +
        "Règles :\n" +
        "- des idées précises, achetables, pas des catégories vagues ;\n" +
        "- varie les budgets et les registres, dont au moins une expérience ;\n" +
        "- cherche le lien réel avec ses goûts, pas le cliché du genre ;\n" +
        "- huit idées maximum ;\n" +
        "- réponds en français.",
        IDEA_SCHEMA, { cache: false, temperature: 0.95 });

      sugg(personId).forEach((s) => Store.del('giftIdeas', s.id));
      (res.idees || []).forEach((i) => Store.add('giftIdeas', {
        person: personId, nom: i.nom, cat: i.categorie, pourquoi: i.pourquoi, budget: i.budget, ou: i.ou
      }));
      UI.closeSheet();
      if (global.Game) Game.award('idée-cadeau', 10);
      render();
    } catch (e) {
      UI.closeSheet();
      UI.echecIA(e, {
        titre: "Pas d'idées de cadeaux pour le moment", reessayer: () => aiIdeas(),
        repli: { nom: 'Ajouter une idée moi-même', faire: () => acts.addGift() }
      });
    }
  }

  function openIdea(id) {
    const i = Store.find('giftIdeas', id);
    if (!i) return;
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<div class="mcat">Suggestion</div><h2 style="font-size:23px">' + UI.esc(i.nom) + '</h2>' +
      '<p class="mdesc">' + UI.esc(i.pourquoi || '') + '</p>' +
      '<div class="list" style="margin-top:14px">' +
        (i.budget ? '<div class="rowitem"><span class="tx"><b>Budget</b></span><span class="rt">' + UI.esc(i.budget) + '</span></div>' : '') +
        (i.ou ? '<div class="rowitem"><span class="tx"><b>Où</b></span><span class="rt">' + UI.esc(i.ou) + '</span></div>' : '') +
      '</div>' +
      '<div class="btnrow" style="margin-top:18px">' +
        '<button class="btn primary grow" data-add>' + Icon('plus', 16) + 'Ajouter à sa liste</button>' +
        '<button class="btn" data-where>' + Icon('pin', 16) + 'Où acheter</button>' +
      '</div>' +
      '<button class="btn ghost block" style="margin-top:8px" data-cal>' + Icon('calendar', 16) + 'Planifier l\'achat</button>' +
      '</div>', {
      onMount: (s) => {
        s.querySelector('[data-add]').onclick = () => {
          Store.add('gifts', { person: personId, nom: i.nom, cat: i.cat, note: i.pourquoi, prix: i.budget, source: 'ia' });
          Store.del('giftIdeas', id);
          UI.closeSheet(); UI.toast('Ajouté à sa liste'); render();
        };
        s.querySelector('[data-where]').onclick = () => whereToBuy(i.nom);
        s.querySelector('[data-cal]').onclick = () => planBuy(i.nom);
      }
    });
  }

  /* Planification intelligente : si la personne a une date importante,
     on propose d'acheter quelques jours avant, sur un créneau libre. */
  function planBuy(what) {
    const p = Store.find('people', personId) || {};
    let date = UI.day.today();
    /* La prochaine occurrence de sa date (un anniversaire revient
       chaque année), et l'achat quatre jours avant si on a le temps. */
    const d = prochaineDate(p);
    if (d) {
      const soon = UI.day.add(d.iso, -4);
      if (soon > UI.day.today()) date = soon;
    }
    const slot = Cal.freeSlot(date, 60, 10, 19);
    Cal.add({
      title: 'Acheter : ' + what,
      description: p.nom ? 'Cadeau pour ' + p.nom + (d ? ' (date importante le ' + d.le + ')' : '') : '',
      kind: 'cadeau', minutes: 60, date: date,
      time: slot ? String(slot.getHours()).padStart(2, '0') + ':' + String(slot.getMinutes()).padStart(2, '0') : '11:00'
    });
  }

  /* Sans IA, on peut toujours chercher le produit sur une carte. */
  function chercherSurCarte(what) {
    const place = Ctx.place();
    const prov = Store.get('mapsProvider', 'apple');
    const q = encodeURIComponent(what + ' ' + (place.name || ''));
    window.open(prov === 'google' ? 'https://www.google.com/maps/search/?api=1&query=' + q : 'https://maps.apple.com/?q=' + q, '_blank', 'noopener');
  }

  async function whereToBuy(what) {
    const repli = { nom: 'Chercher sur une carte', faire: () => chercherSurCarte(what) };
    if (!AI.available()) return UI.echecIA('NO_KEY', { titre: "La recherche de commerces n'est pas disponible", repli: repli });
    const place = Ctx.place();
    UI.openSheet('<div class="mbody">' + UI.thinking('Recherche des commerces…') + '</div>');
    try {
      const res = await AI.json(
        'Où acheter « ' + what + ' » à ' + place.name + ' ou aux alentours ? ' +
        'Donne des commerces qui existent vraiment, et des sites marchands français sérieux si le produit ne se trouve pas sur place. ' +
        "Si tu n'es pas sûr d'une enseigne locale, ne l'invente pas.",
        AI.T.obj({
          commerces: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), adresse: AI.T.str(''), pourquoi: AI.T.str('') })),
          en_ligne: AI.T.arr(AI.T.obj({ nom: AI.T.str(''), url: AI.T.str('Adresse du site') }))
        }), { ttl: 7 * 86400e3 });

      const rien = !(res.commerces && res.commerces.length) && !(res.en_ligne && res.en_ligne.length);
      /* remplacer : la flèche Retour ne doit pas ramener au sablier. */
      UI.openSheet('<div class="mbody" style="padding-top:6px"><h2 style="font-size:22px;margin-bottom:12px">Où trouver ça</h2>' +
        (rien ? '<p class="mdesc">Aucune adresse sûre trouvée.</p><button class="btn block" data-carte>' +
          Icon('map', 16) + 'Chercher sur une carte</button>' : '') +
        (res.commerces && res.commerces.length ? '<h4 style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Sur place</h4><div class="list">' +
          res.commerces.map((c) => '<button class="rowitem" data-q="' + UI.attr(c.nom + ' ' + (c.adresse || place.name)) + '">' +
            '<span class="ic">' + Icon('pin', 17) + '</span><span class="tx"><b>' + UI.esc(c.nom) + '</b><small>' + UI.esc(c.adresse || '') + ' · ' + UI.esc(c.pourquoi || '') + '</small></span>' +
            '<span class="rt">' + Icon('map', 15) + '</span></button>').join('') + '</div>' : '') +
        (res.en_ligne && res.en_ligne.length ? '<h4 style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin:16px 0 8px">En ligne</h4><div class="list">' +
          res.en_ligne.map((c) => '<a class="rowitem" href="' + UI.attr(/^https?:/.test(c.url || '') ? c.url : 'https://' + (c.url || '')) + '" target="_blank" rel="noopener">' +
            '<span class="ic">' + Icon('link', 17) + '</span><span class="tx"><b>' + UI.esc(c.nom) + '</b><small>' + UI.esc(c.url || '') + '</small></span>' +
            '<span class="rt">' + Icon('next', 15) + '</span></a>').join('') + '</div>' : '') +
        '<p class="muted" style="font-size:11px;margin-top:14px">Suggestions générées : vérifie l\'adresse avant de te déplacer.</p></div>', {
        remplacer: true,
        onMount: (s) => {
          s.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => {
            const prov = Store.get('mapsProvider', 'apple');
            const q = encodeURIComponent(b.dataset.q);
            window.open(prov === 'google' ? 'https://www.google.com/maps/search/?api=1&query=' + q : 'https://maps.apple.com/?q=' + q, '_blank', 'noopener');
          });
          const c = s.querySelector('[data-carte]');
          if (c) c.onclick = () => chercherSurCarte(what);
        }
      });
    } catch (e) {
      UI.closeSheet();
      UI.echecIA(e, { titre: "Pas d'adresses pour le moment", reessayer: () => whereToBuy(what), repli: repli });
    }
  }

  /* ============================================================
     Interactions
     ============================================================ */
  function bind() {
    root.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => App.go('#/sortir/cadeaux/' + b.dataset.p));
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => acts[b.dataset.act] && acts[b.dataset.act]());
    root.querySelectorAll('[data-rmgift]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); Store.del('gifts', b.dataset.rmgift); render(); });
    root.querySelectorAll('[data-rmhint]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); Store.del('giftHints', b.dataset.rmhint); render(); });
    root.querySelectorAll('[data-idea]').forEach((b) => b.onclick = () => openIdea(b.dataset.idea));
    root.querySelectorAll('[data-gift]').forEach((b) => b.onclick = () => ouvrirCadeau(b.dataset.gift));
  }

  /* ============================================================
     La photo d'un proche

     Elle change tout : une carte avec un visage se reconnaît sans
     lire, une carte sans visage se lit. Elle est donc proposée dès
     la création, et modifiable ensuite depuis « Modifier ».
     ============================================================ */
  async function proposerPhoto(id, nom) {
    const ok = await UI.confirmSheet('Une photo de ' + nom + ' ?',
      'Elle apparaîtra sur sa carte.' + (global.Cloud && Cloud.ready()
        ? ' Avec ton compte, elle est aussi sauvegardée en ligne pour tes autres appareils.'
        : ' Elle reste sur cet appareil.'), false);
    if (ok) choisirPhoto(id);
  }

  function choisirPhoto(id) {
    Photos.choisir(async (f) => {
      if (!f) return;
      UI.toast('Enregistrement…');
      await enregistrerPhoto(id, f);
    });
  }

  /* Enregistre la photo (fichier ou data:) et remplace l'ancienne.
     Le stockage local peut échouer (navigation privée, mémoire
     pleine) : on le dit au lieu de rester sur « Enregistrement… ». */
  async function enregistrerPhoto(id, f) {
    const avant = Store.find('people', id);
    try {
      const saved = await Photos.save(f, 'people', 700);
      if (avant) effacerPhoto(avant);
      Store.put('people', id, { photo: saved.id, photoUrl: saved.url || null });
      UI.haptic('success'); UI.toast('Photo enregistrée');
      render();
      return true;
    } catch (e) {
      console.warn('[EVER] photo du proche', e);
      UI.haptic('warning');
      UI.toast('Photo impossible à enregistrer');
      return false;
    }
  }

  /* Retire la photo d'une fiche : copie locale et copie en ligne. */
  function effacerPhoto(p) {
    if (!p) return;
    if (p.photo) Photos.del(p.photo).catch(() => {});
    const url = p.photoUrl || '';
    const i = url.indexOf('/ever-people/');
    if (i >= 0 && global.Cloud && Cloud.ready()) {
      Cloud.deleteImage('people', decodeURIComponent(url.slice(i + '/ever-people/'.length).split('?')[0])).catch(() => {});
    }
  }

  const acts = {
    addPerson: async () => {
      const r = await UI.promptSheet("Ajouter quelqu'un", [
        { name: 'nom', label: 'Prénom' },
        { name: 'relation', label: 'Relation', type: 'tiles', options: [
            { v: 'copine', n: 'Copine', ph: 'couple' }, { v: 'frère', n: 'Frère', ph: 'fratrie' }, { v: 'sœur', n: 'Sœur', ph: 'fratrie' },
            { v: 'mère', n: 'Mère', ph: 'parent' }, { v: 'père', n: 'Père', ph: 'parent' }, { v: 'ami', n: 'Ami', ph: 'ami' },
            { v: 'amie', n: 'Amie', ph: 'ami' }, { v: 'enfant', n: 'Enfant', ph: 'enfant' },
            { v: 'grand-parent', n: 'Grand-parent', ph: 'grands-parents' }, { v: 'collègue', n: 'Collègue', ph: 'collegue' },
            { v: 'autre', n: 'Autre', ph: 'cadeau' } ] },
        { name: 'date', label: 'Date importante', type: 'date', value: '' }
      ], { submit: 'Ajouter', photo: 'cadeau', teinte: ['#9C3D54', '#D0667E'] });
      if (!r || !r.nom) return;
      const p = Store.add('people', { nom: r.nom, relation: r.relation, date: r.date });
      App.go('#/sortir/cadeaux/' + p.id);
      /* On propose la photo dans la foulee : demandee plus tard,
         elle n'est jamais ajoutee, et la carte reste anonyme. */
      proposerPhoto(p.id, p.nom);
    },
    editPerson: async () => {
      const p = Store.find('people', personId);
      const r = await UI.promptSheet('Modifier', [
        { name: 'nom', label: 'Prénom', value: p.nom },
        { name: 'relation', label: 'Relation', type: 'tiles', value: p.relation || 'autre', options: [
            { v: 'copine', n: 'Copine', ph: 'couple' }, { v: 'frère', n: 'Frère', ph: 'fratrie' }, { v: 'sœur', n: 'Sœur', ph: 'fratrie' },
            { v: 'mère', n: 'Mère', ph: 'parent' }, { v: 'père', n: 'Père', ph: 'parent' }, { v: 'ami', n: 'Ami', ph: 'ami' },
            { v: 'amie', n: 'Amie', ph: 'ami' }, { v: 'enfant', n: 'Enfant', ph: 'enfant' },
            { v: 'grand-parent', n: 'Grand-parent', ph: 'grands-parents' }, { v: 'collègue', n: 'Collègue', ph: 'collegue' },
            { v: 'autre', n: 'Autre', ph: 'cadeau' } ] },
        { name: 'date', label: 'Date importante', type: 'date', value: p.date || '' },
        { name: 'photo', label: 'Photo', type: 'photo', apercu: (p.photo || p.photoUrl) ? p : null }
      ], { submit: 'Enregistrer', photo: 'cadeau', teinte: ['#9C3D54', '#D0667E'], sub: p.nom, pasDeFocus: true });
      if (!r) return;
      const id = personId;
      Store.put('people', id, { nom: (r.nom || '').trim() || p.nom, relation: r.relation, date: r.date });
      if (r.photo === '__suppr__') {
        effacerPhoto(Store.find('people', id));
        Store.put('people', id, { photo: null, photoUrl: null });
      } else if (/^data:/.test(r.photo || '')) {
        UI.toast('Enregistrement…');
        await enregistrerPhoto(id, r.photo);
        return;
      }
      render();
    },
    delPerson: async () => {
      const p = Store.find('people', personId);
      if (!p) return;
      const ok = await UI.confirmSheet('Supprimer ' + p.nom + ' ?',
        'Sa fiche, sa liste de cadeaux, ses goûts et les suggestions seront supprimés.', true);
      if (!ok) return;
      Store.all('gifts').filter((g) => g.person === p.id).forEach((g) => Store.del('gifts', g.id));
      hints(p.id).forEach((h) => Store.del('giftHints', h.id));
      sugg(p.id).forEach((x) => Store.del('giftIdeas', x.id));
      effacerPhoto(p);
      Store.del('people', p.id);
      personId = null;
      Store.set('lastPerson', null);
      UI.haptic('warning');
      UI.toast(p.nom + ' supprimé de tes proches');
      App.go('#/sortir/cadeaux');
    },
    photoPerson: () => {
      const p = Store.find('people', personId);
      if (p) choisirPhoto(p.id);
    },
    addGift: async () => {
      const r = await UI.promptSheet('Nouvelle idée', [
        { name: 'nom', label: 'Quoi' },
        { name: 'cat', label: 'Catégorie', type: 'select', value: 'objets', options: SEED.GIFT_CATS.map((c) => ({ v: c.id, n: c.nom })) },
        { name: 'prix', label: 'Budget', placeholder: '40 à 60 euros' },
        { name: 'note', label: 'Note', placeholder: 'Facultatif' }
      ], 'Ajouter');
      if (!r || !r.nom) return;
      Store.add('gifts', { person: personId, nom: r.nom, cat: r.cat, prix: r.prix, note: r.note });
      render();
    },
    addHint: async () => {
      const r = await UI.promptSheet('Un de ses goûts', [
        { name: 'nom', label: 'Quoi', placeholder: 'Les pivoines, les bougies Diptyque…' },
        { name: 'note', label: 'Précision', placeholder: 'Facultatif' }
      ], 'Ajouter');
      if (!r || !r.nom) return;
      Store.add('giftHints', { person: personId, nom: r.nom, note: r.note });
      render();
    },
    ai: () => aiIdeas(),
    magasin: () => vuEnMagasin(personId),
    share: () => Lists.open('gifts'),
    menu: () => ouvrirMenu(),
    roue: () => ouvrirRoue(),
    planGen: () => planBuy('un cadeau pour ' + ((Store.find('people', personId) || {}).nom || '')),
    /* Un cadeau offert sans être passé par la liste (un objet vu en
       magasin, une surprise de dernière minute). */
    offert: async () => {
      const d = prochaineDate(Store.find('people', personId));
      const r = await UI.promptSheet('Un cadeau offert', [
        { name: 'nom', label: 'Quoi' },
        { name: 'occasion', label: 'Occasion', placeholder: d && d.jours <= 30 ? 'Pour le ' + d.le : 'Anniversaire, Noël…' },
        { name: 'date', label: 'Quand', type: 'date', value: UI.day.today() }
      ], 'Enregistrer');
      if (!r || !r.nom) return;
      Store.add('gifts', { person: personId, nom: r.nom, cat: 'autre', offert: r.date || UI.day.today(), occasion: r.occasion || '' });
      Store.log('cadeau-offert', { label: r.nom, person: personId });
      UI.toast('Rangé dans « Déjà offert »');
      render();
    }
  };

  /* ============================================================
     C12 : le dernier moment passé ensemble

     « On y va » d'une idée planifiée avec ce proche (journal
     « activite » avec `person`), ou un moment de l'agenda posé avec
     lui par « Avec qui ? » et désormais passé. Une ligne grise sous
     la date, rien s'il n'y en a pas.
     ============================================================ */
  function dernierEnsemble(pid) {
    let best = null;
    Store.history('activite', 200).forEach((h) => {
      const pl = h.payload || {};
      if (pl.person === pid && (!best || h.at > best.at)) best = { label: pl.label || pl.venue || 'une sortie', at: h.at };
    });
    const now = Date.now();
    Store.all('calendarEvents').forEach((e) => {
      if (e.person !== pid || !e.at || e.at + (e.minutes || 90) * 60000 > now) return;
      if (!best || e.at > best.at) best = { label: titreSansNom(e.title, pid), at: e.at };
    });
    return best;
  }
  /* « Bowling avec Léa » devient « bowling ». */
  function titreSansNom(t, pid) {
    const p = Store.find('people', pid) || {};
    let x = String(t || 'une sortie');
    if (p.nom) x = x.replace(new RegExp('\\s+avec\\s+' + p.nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'i'), '');
    return x.trim() || 'une sortie';
  }
  function ilYa(at) {
    const j = Math.floor((Date.now() - at) / 864e5);
    if (j <= 0) return 'aujourd\'hui';
    if (j === 1) return 'hier';
    if (j < 14) return 'il y a ' + j + ' jours';
    if (j < 60) return 'il y a ' + Math.round(j / 7) + ' semaines';
    const m = Math.round(j / 30);
    return m < 12 ? 'il y a ' + m + ' mois' : 'il y a plus d\'un an';
  }
  function ligneEnsemble(pid) {
    const d = dernierEnsemble(pid);
    if (!d) return '';
    const l = String(d.label);
    return '<small class="so-ensemble">Dernier moment ensemble : ' +
      UI.esc(l.charAt(0).toLowerCase() + l.slice(1)) + ', ' + UI.esc(ilYa(d.at)) + '</small>';
  }

  /* ============================================================
     N11 : Vu en magasin, pour qui ?

     Une photo, puis un formulaire déjà rempli : l'objet (lu sur la
     photo quand l'IA est là), le prix, l'endroit, et le proche d'un
     toucher. L'idée rejoint « Sa liste » avec sa photo.
     ============================================================ */
  const CATS_VISION = ['vetements', 'parfums', 'livres', 'jeux', 'objets', 'experiences', 'restaurants', 'voyages', 'deco', 'autre'];
  function vuEnMagasin(pid) {
    const gens = people();
    if (!gens.length) { UI.toast('Ajoute d\'abord un proche'); return acts.addPerson(); }
    Photos.choisir(async (f) => {
      if (!f) return;
      let photo = null;
      try { photo = await AI.shrink(f, 1100, 0.84); } catch (e) { UI.toast('Photo illisible'); return; }
      let lu = {};
      if (AI.available()) {
        UI.toast('Je regarde la photo…');
        try {
          lu = await AI.vision([photo],
            "Photo d'un objet vu en magasin, qu'on pense offrir. Donne le nom court et précis de l'objet (sans la marque), " +
            "sa marque si elle est lisible, son prix si une étiquette est visible (avec le symbole €), et sa catégorie. " +
            "Si un champ n'est pas lisible, laisse-le vide. N'invente rien.",
            AI.T.obj({
              nom: AI.T.str("L'objet, en quelques mots"),
              marque: AI.T.str('La marque, ou vide'),
              prix: AI.T.str('Le prix lu, ou vide'),
              categorie: AI.T.enu(CATS_VISION, '')
            }), { cache: false, temperature: 0.2 }) || {};
        } catch (e) { lu = {}; }
      }
      const ici = (global.Ctx && Ctx.place && Ctx.place().name) || '';
      const nom = [lu.nom, lu.marque].filter(Boolean).join(' · ');
      const cat = SEED.GIFT_CATS.some((c) => c.id === lu.categorie) ? lu.categorie : 'objets';
      const r = await UI.promptSheet('Vu en magasin', [
        { name: 'photo', label: 'Photo', type: 'photo', value: photo, apercu: { photoUrl: photo } },
        { name: 'nom', label: 'Quoi', value: nom, placeholder: 'Une bougie, un pull…' },
        { name: 'prix', label: 'Prix', value: lu.prix || '', placeholder: '35 €' },
        { name: 'magasin', label: 'Où', value: ici ? 'à ' + ici : '', placeholder: 'chez Fnac, à Lille…' },
        { name: 'pour', label: 'Pour qui', type: 'tiles', value: pid && Store.find('people', pid) ? pid : gens[0].id,
          options: gens.map((p) => ({ v: p.id, n: p.nom, ph: p.relation || 'cadeau' })) }
      ], { submit: 'Ajouter à sa liste', photo: 'cadeau', teinte: ['#9C3D54', '#D0667E'], pasDeFocus: true });
      if (!r || !r.nom || !r.pour) return;
      const idee = { person: r.pour, nom: r.nom.trim(), cat: cat, prix: (r.prix || '').trim(), magasin: (r.magasin || '').trim(), source: 'magasin' };
      if (/^data:/.test(r.photo || '')) {
        try {
          const saved = await Photos.save(r.photo, 'people', 900);
          idee.photo = saved.id; idee.photoUrl = saved.url || null;
        } catch (e) { UI.toast('Photo non gardée : mémoire pleine'); }
      }
      Store.add('gifts', idee);
      const qui = Store.find('people', r.pour) || {};
      UI.haptic('success');
      UI.toast('Dans la liste de ' + (qui.nom || 'ce proche'));
      if (personId === r.pour || !personId) {
        if (root && root.isConnected) render();
      }
    }, { titre: 'Vu en magasin', sous: 'Une photo de l\'objet, et il rejoint sa liste.' });
  }

  /* ============================================================
     Ce que les autres univers lisent (v14)
     ============================================================ */
  const allerPuis = (hash, fn) => {
    if (global.App && App.go) App.go(hash);
    if (fn) setTimeout(() => { try { fn(); } catch (e) { console.error(e); } }, 160);
  };
  /* Sa liste, ses favoris d'abord. */
  const ideesDe = (pid) => gifts(pid).slice().sort((a, b) =>
    (Store.isFav('gift', b.id) - Store.isFav('gift', a.id)) || ((b.priority || 0) - (a.priority || 0)) || ((a._at || 0) - (b._at || 0)));

  /* C15 : les proches dont la date tombe d'ici `jours`, les plus
     proches d'abord, avec trois idées de « Sa liste ». */
  function prochains(jours) {
    const lim = jours == null ? 14 : Number(jours);
    try {
      return people().map((p) => {
        const d = prochaineDate(p);
        if (!d || d.jours > lim) return null;
        return {
          id: p.id, nom: p.nom, relation: p.relation || '', photo: p.photo || null, photoUrl: p.photoUrl || null,
          jours: d.jours, le: d.le,
          idees: ideesDe(p.id).slice(0, 3).map((g) => ({ id: g.id, nom: g.nom })),
          hash: '#/sortir/cadeaux/' + p.id
        };
      }).filter(Boolean).sort((a, b) => a.jours - b.jours);
    } catch (e) { return []; }
  }

  /* La carte de moment du proche le plus proche (J-14 au plus). */
  function moment() {
    const p = prochains(14)[0];
    if (!p) return null;
    const sur = p.jours === 0 ? 'Aujourd\'hui' : p.jours === 1 ? 'Demain' : 'Dans ' + p.jours + ' jours';
    const idee = p.idees[0];
    return {
      id: 'anniv:' + p.id,
      prio: p.jours <= 3 ? 90 : 45,
      icon: 'gift',
      sur: sur,
      titre: p.nom,
      sous: idee ? 'Sa liste : ' + idee.nom : 'Sa liste est vide',
      go: p.hash,
      act: idee
        ? { label: 'Trouver une idée', fn: () => allerPuis(p.hash, () => { if (personId === p.id) acts.roue(); }) }
        : { label: 'Ajouter une idée', fn: () => allerPuis(p.hash, () => { if (personId === p.id) acts.addGift(); }) }
    };
  }

  /* N6 : les idées cadeaux en favori. */
  function favoris() {
    try {
      return Store.all('gifts').filter((g) => !g.offert && Store.isFav('gift', g.id)).map((g) => {
        const p = Store.find('people', g.person);
        return {
          type: 'gift', id: g.id, nom: g.nom,
          sous: p ? 'Pour ' + p.nom : 'Idée cadeau',
          icon: 'gift',
          ouvrir: () => allerPuis(p ? '#/sortir/cadeaux/' + p.id : '#/sortir/cadeaux', () => ouvrirCadeau(g.id))
        };
      });
    } catch (e) { return []; }
  }

  App.register('gifts', { mount: mount });
  global.Gifts = { mount, prochains, moment, favoris, vuEnMagasin, dernierEnsemble };
})(window);
