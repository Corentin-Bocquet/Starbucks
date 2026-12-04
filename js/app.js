/* ============================================================
   EVER : Coque applicative
   Barre du haut, cinq univers, sous-navigation, recherche,
   routage par ancre, thème, amorçage des données.
   ============================================================ */
(function (global) {
  'use strict';

  /* ============================================================
     Les modules

     Chaque module reste monté par son id, comme avant la refonte :
     le regroupement en univers se fait plus bas, dans UNIVERS et
     dans la table des alias, jamais dans les modules eux-mêmes.
     ============================================================ */
  const DEST = [
    { id: 'today',      label: 'Aujourd\'hui',       icon: 'sun',      accent: 'neutre' },
    { id: 'activities', label: 'Idées',              icon: 'activity', accent: 'activites' },
    { id: 'outfits',    label: 'Tenues',             icon: 'shirt',    accent: 'tenues' },
    { id: 'recettes',   label: 'Recettes',           icon: 'pot',      accent: 'recettes', codex: 'mm' },
    { id: 'food',       label: 'Alimentation',       icon: 'apple',    accent: 'food' },
    { id: 'health',     label: 'Santé',              icon: 'heart',    accent: 'health' },
    { id: 'cafe',       label: 'Café',               icon: 'coffee',   accent: 'cafe', codex: 'sb' },
    { id: 'bar',        label: 'Bar',                icon: 'glass',    accent: 'bar',  codex: 'ck' },
    { id: 'foods',      label: 'Délices',            icon: 'fork',     accent: 'brand' },
    { id: 'gifts',      label: 'Cadeaux',            icon: 'gift',     accent: 'brand' },
    { id: 'media',      label: 'Films',              icon: 'film',     accent: 'brand' },
    { id: 'city',       label: 'Ville',              icon: 'map',      accent: 'brand' },
    { id: 'sport',      label: 'Mon sport',          icon: 'dumbbell', accent: 'health' },
    { id: 'moi',        label: 'Moi',                icon: 'user',     accent: 'neutre' },
    { id: 'stats',      label: 'Progression',        icon: 'trophy',   accent: 'brand' },
    /* Partage et Réglages vivent dans Moi : du verre neutre, sans
       la couleur de la marque (un trait rouge ou cyan devant chaque
       titre de section se lisait comme une couleur de navigation). */
    { id: 'profiles',   label: 'Partage et listes',  icon: 'users',    accent: 'neutre' },
    { id: 'settings',   label: 'Réglages',           icon: 'settings', accent: 'neutre' }
  ];
  const dest = (id) => DEST.find((d) => d.id === id) || null;

  /* ============================================================
     Les cinq univers de la barre du bas (docs/DESIGN.md, §1)

     L'ordre est celui de la barre. Le premier segment de chaque
     univers est celui d'ouverture par défaut ; ensuite, l'onglet
     rouvre le dernier segment vu (`dernier.<univers>`, local).
     ============================================================ */
  const UNIVERS = [
    { id: 'today',  label: 'Aujourd\'hui', icon: 'sun', mod: 'today' },
    { id: 'manger', label: 'Manger', icon: 'fork', segs: [
      { id: 'recettes', label: 'Recettes', mod: 'recettes' },
      { id: 'cafe',     label: 'Café',     mod: 'cafe' },
      { id: 'bar',      label: 'Bar',      mod: 'bar' },
      { id: 'delices',  label: 'Délices',  mod: 'foods' }] },
    { id: 'sortir', label: 'Sortir', icon: 'activity', segs: [
      { id: 'idees',   label: 'Idées',   mod: 'activities' },
      { id: 'ville',   label: 'Ville',   mod: 'city' },
      { id: 'films',   label: 'Films',   mod: 'media' },
      { id: 'cadeaux', label: 'Cadeaux', mod: 'gifts' }] },
    { id: 'style',  label: 'Style', icon: 'shirt', segs: [
      { id: 'tenues',   label: 'Tenues',   mod: 'outfits', rest: ['tenues'] },
      { id: 'penderie', label: 'Penderie', mod: 'outfits', rest: ['penderie'] }] },
    { id: 'forme',  label: 'Forme', icon: 'heart', segs: [
      { id: 'alimentation', label: 'Alimentation', mod: 'food' },
      { id: 'sante',        label: 'Santé',        mod: 'health' }] }
  ];
  const univers = (id) => UNIVERS.find((u) => u.id === id) || null;

  /* Les anciennes routes (`#/<id>`, `#/m/<id>`, `#/hub/<id>`) et les
     ids de modules mènent à leur nouvelle place. Rien ne casse : un
     lien ancien est simplement réécrit en route symétrique. */
  const ALIAS = {
    activities: ['sortir', 'idees'], city: ['sortir', 'ville'], media: ['sortir', 'films'], gifts: ['sortir', 'cadeaux'],
    recettes: ['manger', 'recettes'], cafe: ['manger', 'cafe'], bar: ['manger', 'bar'],
    foods: ['manger', 'delices'], delices: ['manger', 'delices'],
    food: ['forme', 'alimentation'], health: ['forme', 'sante'], sport: ['forme', 'sante', 'sport'],
    stats: ['moi', 'paliers'], profiles: ['moi', 'profils'], settings: ['moi', 'reglages']
  };

  const registry = {};           /* id -> { mount(el, route), unmount?() } */
  let actuelle = null;           /* la route affichée */
  let monte = null;              /* id du module affiché, pour son unmount */
  let origineMoi = null;         /* l'écran d'où l'on est entré dans Moi */
  let retourDemande = false;     /* la flèche retour : on reprend la position */
  const positions = {};          /* hash -> position de lecture */

  function register(id, mod) { registry[id] = mod; }

  /* ---------- Thème ---------- */
  /* En mode « Système », on pose quand même data-theme selon le
     téléphone : tout le thème Aurora et une partie des finitions ne
     visent que [data-theme="dark"]. Sans attribut, un téléphone en
     sombre recevait des fonds blancs sous des titres blancs. */
  function applyTheme() {
    const t = Store.get('theme', 'dark');
    const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#050B10' : '#F6F4F3');
  }

  /* ---------- Amorcage ---------- */
  function seedOnce() {
    if (Store.get('seeded', false)) { dedoublonnerDepart(); return; }

    Object.keys(SEED.ACTIVITIES).forEach((cityId) => {
      SEED.ACTIVITIES[cityId].forEach((a) => {
        Store.add('activities', Object.assign({}, a, { city: cityId, source: 'seed' }));
      });
    });
    SEED.FOODS.forEach((f) => Store.add('foods', Object.assign({}, f, { source: 'seed' })));

    Store.set('nutriGoals', SEED.NUTRI_DEFAULTS);
    Store.set('seeded', true);
    Store.set('seededAt', Date.now());
    dedoublonnerDepart(true);
  }

  /* ============================================================
     Migration : jeu de départ en double

     Avant les ids stables (seed.js), un deuxième appareil ou une
     reconnexion après « Tout effacer » doublait les 62 activités et
     les 70 aliments. Pour chaque nom, on garde une seule copie et on
     marque les autres supprimées, pour que la suppression se propage
     aux autres appareils :
       - d'abord la copie modifiée le plus récemment ;
       - si aucune n'a été modifiée, la plus ancienne, celle à
         laquelle l'historique et les favoris renvoient déjà.
     Un favori posé sur une copie supprimée passe sur celle gardée.

     Le choix ne dépend que des données (dates, puis id) : tous les
     appareils font le même et convergent. Rejouée après chaque
     synchro descendante, car le serveur peut ramener d'anciennes
     copies.
     ============================================================ */
  function dedoublonnerDepart(force) {
    if (!force && Store.get('seedSchema', 0) >= 2) return 0;
    let n = 0;
    const regles = {
      activities: { fav: 'activity', cle: (x) => (x.city || '') + '|' + String(x.nom || '').toLowerCase().trim() },
      foods:      { fav: 'food',     cle: (x) => (x.cat || '') + '|' + String(x.nom || '').toLowerCase().trim() }
    };
    const modifie = (x) => (x._up || 0) - (x._at || 0) > 2000;
    const favs = Store.favs();
    let favsChanges = false;
    Object.keys(regles).forEach((coll) => {
      const r = regles[coll];
      const groupes = new Map();
      Store.all(coll).forEach((x) => {
        if (x.source !== 'seed') return;
        const k = r.cle(x);
        if (!groupes.has(k)) groupes.set(k, []);
        groupes.get(k).push(x);
      });
      groupes.forEach((g) => {
        if (g.length < 2) return;
        g.sort((a, b) =>
          (Number(modifie(b)) - Number(modifie(a))) ||
          (modifie(a) ? (b._up || 0) - (a._up || 0) : (a._at || 0) - (b._at || 0)) ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        const garde = g[0];
        g.slice(1).forEach((x) => {
          const fk = Store.favKey(r.fav, x.id);
          if (favs.has(fk)) { favs.delete(fk); favs.add(Store.favKey(r.fav, garde.id)); favsChanges = true; }
          Store.del(coll, x.id);
          n++;
        });
      });
    });
    if (favsChanges) Store.set('favs', Array.from(favs));
    if (Store.get('seedSchema', 0) < 2) Store.set('seedSchema', 2);
    return n;
  }

  /* ============================================================
     Routage

     Une route symétrique : #/<univers>/<segment>[/<détail>], plus
     l'espace Moi (#/moi[/paliers|/profils|/reglages[/section]]).
     `resoudre` transforme n'importe quelle ancre, ancienne ou
     nouvelle, en une route complète :
       hash    l'ancre canonique, réécrite dans la barre d'adresse ;
       univ    l'univers allumé en bas (aucun dans Moi) ;
       seg     le segment allumé dans la sous-navigation ;
       mod     le module à monter, et `rest` ses arguments ;
       niveau  1 (onglet et segment) ou 2 (page avec flèche retour) ;
       retour  où ramène la flèche d'une page de niveau 2.
     ============================================================ */
  function segmentMemorise(u) {
    const m = Store.get('dernier.' + u.id, null);
    return u.segs.find((s) => s.id === m) || u.segs[0];
  }

  function resoudre(hash) {
    let parts = String(hash || '').replace(/^#\/?/, '').split('/').filter(Boolean);
    if (!parts.length) parts = ['today'];
    /* `m` et `hub` sont les anciens préfixes des modules du hub. */
    if (parts[0] === 'm' || parts[0] === 'hub') parts = parts.length > 1 ? parts.slice(1) : ['settings'];

    if (parts[0] !== 'moi' && !univers(parts[0])) {
      const id = parts[0], rest = parts.slice(1);
      if (id === 'outfits') parts = ['style', rest[0] === 'penderie' ? 'penderie' : 'tenues'];
      else if (ALIAS[id]) parts = ALIAS[id].concat(rest);
      else parts = ['today'];
    }

    if (parts[0] === 'moi') {
      const sous = parts[1];
      if (sous === 'paliers' || sous === 'progression')
        return { zone: 'moi', hash: '#/moi/paliers', mod: 'stats', rest: [], niveau: 2, titre: 'Progression', retour: '#/moi' };
      if (sous === 'profils' || sous === 'partage')
        return { zone: 'moi', hash: '#/moi/profils', mod: 'profiles', rest: [], niveau: 2, titre: 'Partage et listes', retour: '#/moi' };
      if (sous === 'reglages') {
        const sec = parts[2] ? [parts[2]] : [];
        return { zone: 'moi', hash: '#/moi/reglages' + (sec.length ? '/' + sec[0] : ''), mod: 'settings', rest: sec,
          niveau: 2, titre: 'Réglages', retour: '#/moi' };
      }
      return { zone: 'moi', hash: '#/moi', mod: 'moi', rest: [], niveau: 2, titre: 'Moi', retour: null };
    }

    const u = univers(parts[0]);
    if (!u.segs) return { univ: u.id, hash: '#/' + u.id, mod: u.mod, rest: [], niveau: 1, titre: u.label };

    const seg = u.segs.find((s) => s.id === parts[1]) || segmentMemorise(u);
    const base = '#/' + u.id + '/' + seg.id;
    const r = { univ: u.id, seg: seg.id, hash: base, mod: seg.mod, rest: (seg.rest || []).slice(), niveau: 1, titre: u.label };
    const detail = seg.id === parts[1] ? parts[2] : null;
    if (!detail) return r;

    if (u.id === 'forme' && seg.id === 'sante' && detail === 'sport')
      return Object.assign(r, { mod: 'sport', rest: [], niveau: 2, titre: 'Mon sport', retour: base, hash: base + '/sport' });
    if (u.id === 'forme' && seg.id === 'alimentation' && detail === 'scan')
      return Object.assign(r, { rest: ['scan'], hash: base + '/scan' });
    if (u.id === 'sortir' && seg.id === 'cadeaux') {
      const p = Store.find('people', detail);
      if (!p) return r;
      return Object.assign(r, { rest: [detail], niveau: 2, titre: p.nom || 'Cadeaux', retour: base, hash: base + '/' + detail });
    }
    if (u.id === 'sortir' && seg.id === 'ville') {
      /* La ville courante, c'est le segment lui-même : seule une
         autre ville s'ouvre en page de niveau 2. */
      const ici = sansAccent(Ctx.place().name).replace(/ /g, '-');
      if (detail === ici) return r;
      const nom = ({ 'le-touquet': 'Le Touquet', 'meribel': 'Méribel' })[detail] ||
        detail.replace(/-/g, ' ').replace(/(^|\s)\S/g, (c) => c.toUpperCase());
      return Object.assign(r, { rest: [detail], niveau: 2, titre: nom, retour: base, hash: base + '/' + detail });
    }
    return r;
  }

  function go(hash) {
    if (location.hash === hash) route();
    /* Une pop-up ouverte occupe une entrée d'historique (bouton
       retour du téléphone). On la remplace par la nouvelle page,
       sinon le retour suivant tomberait sur cette entrée morte. */
    else if (history.state && history.state.sheet) location.replace(hash);
    else location.hash = hash;
  }

  /* La flèche retour d'une page de niveau 2. Si la page d'avant est
     justement celle où l'on revient, on recule dans l'historique :
     le bouton retour du téléphone reste cohérent. */
  let precedente = null;
  function retour() {
    if (!actuelle) return;
    const cible = actuelle.retour || origineMoi || '#/today';
    retourDemande = true;
    if (precedente === cible) history.back();
    else go(cible);
  }

  /* Un module qui change de segment de lui-même (la penderie après
     l'ajout d'un vêtement) met l'adresse et la sous-navigation à
     jour, sans se remonter. */
  function syncSegment(univId, segId) {
    if (!actuelle || actuelle.univ !== univId || actuelle.seg === segId || actuelle.niveau !== 1) return;
    const u = univers(univId), s = u && u.segs && u.segs.find((x) => x.id === segId);
    if (!s) return;
    actuelle = Object.assign({}, actuelle, { seg: segId, hash: '#/' + univId + '/' + segId });
    try { history.replaceState(history.state, '', location.pathname + location.search + actuelle.hash); } catch (e) {}
    Store.set('dernier.' + univId, segId);
    Store.set('dernier.route', actuelle.hash);
    renderSousnav(actuelle);
  }

  function route() {
    const r = resoudre(location.hash);
    if (location.hash !== r.hash) {
      try { history.replaceState(history.state, '', location.pathname + location.search + r.hash); } catch (e) {}
    }

    const meme = actuelle && actuelle.hash === r.hash;
    if (actuelle && !meme) {
      positions[actuelle.hash] = window.scrollY;
      precedente = actuelle.hash;
      if (r.zone === 'moi' && actuelle.zone !== 'moi') origineMoi = actuelle.hash;
    }
    if (r.zone === 'moi' && !origineMoi) origineMoi = '#/today';
    const reprendre = retourDemande && !meme ? positions[r.hash] : null;
    retourDemande = false;

    /* Le module qu'on quitte détache ce qu'il a posé hors de sa vue
       (flèches du clavier, gestes, minuteries). */
    if (monte && registry[monte] && registry[monte].unmount) {
      try { registry[monte].unmount(); } catch (e) { console.error(e); }
    }
    monte = null;

    actuelle = r;
    /* Le scan d'un raccourci ne se rejoue pas à la réouverture. */
    Store.set('dernier.route', r.hash.replace(/\/scan$/, ''));
    if (r.univ && r.seg) Store.set('dernier.' + r.univ, r.seg);

    const d = dest(r.mod);
    document.body.dataset.accent = d ? d.accent : 'brand';
    document.body.dataset.niveau = String(r.niveau);
    document.body.dataset.univers = r.univ || r.zone || '';

    UI.$$('#tabbar button').forEach((b) => {
      const on = b.dataset.tab === r.univ;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    renderSousnav(r);
    majTopbar(r);

    UI.$$('.view').forEach((v) => v.classList.remove('on'));

    /* Café, bar et recettes partagent le même moteur de fiches. */
    if (d && d.codex) {
      UI.$('#viewCodex').classList.add('on');
      Codex.show(d.codex);
      window.scrollTo({ top: reprendre || 0, behavior: 'instant' });
      return;
    }

    /* Sinon : une vue dédiée si le HTML en déclare une, la vue
       générique pour tout le reste. */
    const propre = d ? UI.$('#view' + d.id.charAt(0).toUpperCase() + d.id.slice(1)) : null;
    const el = propre || UI.$('#viewModule');
    el.classList.add('on');
    if (!propre) el.innerHTML = '';

    const mod = registry[r.mod];
    if (mod && mod.mount) {
      monte = r.mod;
      try { mod.mount(el, r.rest.slice()); }
      catch (e) { console.error(e); el.innerHTML = UI.empty('alert', 'Souci de chargement', String(e.message || e)); }
    } else if (!propre) {
      el.innerHTML = UI.empty('info', 'Bientôt', "Cette partie n'est pas encore prête.");
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (reprendre) requestAnimationFrame(() => window.scrollTo({ top: reprendre, behavior: 'instant' }));
  }

  /* ============================================================
     Barre du haut : trois zones, sans couleur

     Gauche : la loupe (niveau 1) ou la flèche retour (niveau 2).
     Centre : le nom de l'univers ou de la page.
     Droite : la bulle avatar, qui ouvre Moi, et son point de
     synchro en verre (plein : à jour, creux : en attente).
     ============================================================ */
  let echecSynchro = false;

  function etatSynchro() {
    if (!global.Cloud || !Cloud.ready()) return '';
    const attente = echecSynchro || (Store.pending && Store.pending() > 0);
    return attente ? 'attente' : 'ok';
  }

  function majPoint() {
    const p = UI.$('#syncPoint');
    if (!p) return;
    const e = etatSynchro();
    p.dataset.etat = e;
    p.hidden = !e;
    p.setAttribute('aria-label', e === 'ok' ? 'Synchronisé' : 'Synchronisation en attente');
  }

  function dateDuJour() {
    const s = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function renderTopbar() {
    const bar = UI.$('#topbar');
    const u = global.Cloud && Cloud.ready() ? Cloud.user() : null;
    const initial = u ? (u.user_metadata && u.user_metadata.pseudo || u.email || '?').charAt(0).toUpperCase() : '';
    const photo = Store.get('avatar', null), photoUrl = Store.get('avatarUrl', null);

    bar.innerHTML =
      '<button class="tbtn" id="btnGauche" aria-label="Rechercher">' + Icon('search', 20) + '</button>' +
      '<div class="title" id="topTitle"><span class="t1"></span><small class="t2"></small></div>' +
      '<span class="avatarbulle">' +
        '<button class="tbtn" id="btnAccount" aria-label="Moi" style="overflow:hidden;position:relative">' +
          (initial ? '<b style="font-size:14px">' + UI.esc(initial) + '</b>' : Icon('user', 20)) +
          ((photo || photoUrl) ? Photos.img({ photo: photo, photoUrl: photoUrl }, 'photo',
            'position:absolute;inset:0;width:100%;height:100%;object-fit:cover') : '') +
        '</button>' +
        '<i class="syncpoint" id="syncPoint" role="img" hidden></i>' +
      '</span>';
    UI.$('#btnGauche').onclick = () => {
      UI.haptic('light');
      if (actuelle && actuelle.niveau === 2) retour(); else openRecherche();
    };
    UI.$('#btnAccount').onclick = () => {
      UI.haptic('light');
      if (actuelle && actuelle.hash === '#/moi') return;
      go('#/moi');
    };
    if (photo || photoUrl) Photos.hydrate(bar);
    if (actuelle) majTopbar(actuelle);
    majPoint();
  }

  function majTopbar(r) {
    const g = UI.$('#btnGauche');
    if (g) {
      const deux = r.niveau === 2;
      g.innerHTML = Icon(deux ? 'back' : 'search', 20);
      g.setAttribute('aria-label', deux ? 'Retour' : 'Rechercher');
    }
    const t = UI.$('#topTitle');
    if (t) {
      t.querySelector('.t1').textContent = r.titre || 'EVER';
      const sous = r.univ === 'today' ? dateDuJour() : '';
      t.querySelector('.t2').textContent = sous;
      t.classList.toggle('a-sous', !!sous);
    }
    const a = UI.$('#btnAccount');
    if (a) a.classList.toggle('on-moi', r.zone === 'moi');
  }

  function setTitle(t) { const el = UI.$('#topTitle .t1'); if (el) el.textContent = t; }

  /* ============================================================
     Barre du bas : cinq icônes, sans texte

     Le nom vit dans aria-label, et dans une bulle de verre à
     l'appui long. L'onglet actif est une lentille de verre plus
     dense, avec le même glyphe rempli : aucune couleur ne change.
     ============================================================ */
  function renderTabbar() {
    const bar = UI.$('#tabbar');
    bar.innerHTML = UNIVERS.map((u) =>
      '<button data-tab="' + u.id + '" aria-label="' + UI.attr(u.label) + '">' + Icon(u.icon, 23) + '</button>').join('') +
      '<span class="bullenom" id="bulleNom" aria-hidden="true"></span>';
    UI.$$('#tabbar button').forEach((b) => {
      let minuteur = null, long = false;
      const fin = () => { clearTimeout(minuteur); minuteur = null; };
      b.addEventListener('pointerdown', () => {
        long = false;
        minuteur = setTimeout(() => { long = true; montrerNom(b); }, 480);
      });
      b.addEventListener('pointerup', fin);
      b.addEventListener('pointerleave', fin);
      b.addEventListener('pointercancel', fin);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      b.onclick = () => {
        if (long) { long = false; return; }
        UI.haptic('light');
        toucherOnglet(b.dataset.tab);
      };
    });
  }

  let bulleMinuteur = null;
  function montrerNom(b) {
    const bulle = UI.$('#bulleNom');
    if (!bulle) return;
    UI.haptic('select');
    bulle.textContent = b.getAttribute('aria-label');
    const bar = UI.$('#tabbar').getBoundingClientRect(), r = b.getBoundingClientRect();
    bulle.style.left = (r.left - bar.left + r.width / 2) + 'px';
    bulle.classList.add('on');
    clearTimeout(bulleMinuteur);
    bulleMinuteur = setTimeout(() => bulle.classList.remove('on'), 1500);
  }

  /* Toucher un onglet rouvre son dernier segment. Retoucher
     l'onglet actif remonte en haut ; un second toucher, déjà en
     haut, revient au segment par défaut. Depuis une page de
     niveau 2, l'onglet ramène à son segment. */
  function toucherOnglet(id) {
    const u = univers(id);
    if (!u) return;
    const r = actuelle;
    if (r && r.univ === id) {
      if (r.niveau === 2) { go('#/' + id + (r.seg ? '/' + r.seg : '')); return; }
      if (window.scrollY > 4) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      if (u.segs && r.seg !== u.segs[0].id) go('#/' + id + '/' + u.segs[0].id);
      return;
    }
    go(u.segs ? '#/' + id + '/' + segmentMemorise(u).id : '#/' + id);
  }

  /* ============================================================
     Sous-navigation : contrôle segmenté en verre

     Collée sous la barre du haut, au-dessus de toutes les vues
     (Codex compris). Le segment actif est un verre plus dense et
     un texte en gras, jamais une couleur. Pas de balayage : il
     entrerait en conflit avec les carrousels et les jours.
     ============================================================ */
  function renderSousnav(r) {
    const nav = UI.$('#sousnav');
    if (!nav) return;
    const u = r.univ ? univers(r.univ) : null;
    const voir = !!(u && u.segs && r.niveau === 1);
    nav.hidden = !voir;
    document.body.classList.toggle('a-sousnav', voir);
    if (!voir) { nav.innerHTML = ''; return; }
    nav.innerHTML = '<div class="sousnav-in" role="tablist" aria-label="' + UI.attr(u.label) + '" style="--n:' + u.segs.length + '">' +
      u.segs.map((s) =>
        '<button role="tab" data-seg="' + s.id + '" aria-selected="' + (s.id === r.seg) + '"' +
        (s.id === r.seg ? ' class="on"' : '') + '>' + UI.esc(s.label) + '</button>').join('') +
      '</div>';
    nav.querySelectorAll('[data-seg]').forEach((b) => b.onclick = () => {
      if (b.dataset.seg === (actuelle && actuelle.seg)) {
        if (window.scrollY > 4) window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      UI.haptic('select');
      go('#/' + u.id + '/' + b.dataset.seg);
    });
  }

  /* ============================================================
     Recherche globale (la loupe)

     Deux sortes de résultats, triés ensemble par pertinence :
       - les pages, les segments et les rubriques de Moi, avec les
         mots qu'on tape vraiment (« muscu », « bons plans »...) ;
       - le contenu de chaque univers : boissons du Café, cocktails
         du Bar, recettes, plats de Délices, idées de sortie,
         adresses, films, proches, tenues, vêtements, aliments.
     Sans accents, groupés par univers avec son icône. Un résultat
     ouvre toujours l'écran propriétaire (et la fiche quand le
     module sait l'ouvrir), jamais une copie.
     ============================================================ */
  const PAGES = [
    { t: 'Aujourd\'hui', g: 'today', h: '#/today', m: 'accueil gestes eau humeur bilan meteo tenue du jour' },
    { t: 'Recettes', g: 'manger', h: '#/manger/recettes', m: 'cuisine plats recette famille marmiton' },
    { t: 'Café', g: 'manger', h: '#/manger/cafe', m: 'starbucks boisson boissons frappuccino cappuccino the' },
    { t: 'Bar', g: 'manger', h: '#/manger/bar', m: 'cocktail cocktails alcool apero aperitif mon bar' },
    { t: 'Délices', g: 'manger', h: '#/manger/delices', m: 'aliments qu est ce qu on mange roue plats envies' },
    { t: 'Idées', g: 'sortir', h: '#/sortir/idees', m: 'activites activite sortie que faire roue surprends moi trois idees' },
    { t: 'Ville', g: 'sortir', h: '#/sortir/ville', m: 'guide bons plans bon plan evenements quartier' },
    { t: 'Films', g: 'sortir', h: '#/sortir/films', m: 'series serie cinema netflix regarder ma liste' },
    { t: 'Cadeaux', g: 'sortir', h: '#/sortir/cadeaux', m: 'proches anniversaire offrir idee cadeau pour qui' },
    { t: 'Tenues', g: 'style', h: '#/style/tenues', m: 'tenue du jour look mood habiller' },
    { t: 'Penderie', g: 'style', h: '#/style/penderie', m: 'vetements garde robe habits' },
    { t: 'Alimentation', g: 'forme', h: '#/forme/alimentation', m: 'repas calories kcal journal macros proteines eau scan code barres' },
    { t: 'Santé', g: 'forme', h: '#/forme/sante', m: 'sommeil pas poids coeur bilan apple sante tendances humeur' },
    { t: 'Mon sport', g: 'forme', h: '#/forme/sante/sport', m: 'sport muscu musculation seance seances entrainement course' },
    { t: 'Moi', g: 'moi', h: '#/moi', m: 'compte profil avatar' },
    { t: 'Progression', g: 'moi', h: '#/moi/paliers', m: 'paliers stats xp quetes ligue badges six tasses rang' },
    { t: 'Partage et listes', g: 'moi', h: '#/moi/profils', m: 'profils partage listes partagees code rejoindre' },
    { t: 'Brief du jour', g: 'moi', h: '#/moi/reglages/brief', m: 'newsletter brief lecon fait prouve marches crypto anti repetition' },
    { t: 'Réglages', g: 'moi', h: '#/moi/reglages', m: 'parametres options' },
    { t: 'Compte', g: 'moi', h: '#/moi/reglages/compte', m: 'connexion se connecter synchroniser deconnecter pseudo' },
    { t: 'Intelligence artificielle', g: 'moi', h: '#/moi/reglages/ia', m: 'ia gemini cle tmdb google agenda icones 3d portrait ma photo' },
    { t: 'Objectifs', g: 'moi', h: '#/moi/reglages/objectifs', m: 'objectif calories proteines pas sommeil' },
    { t: 'Importer et exporter', g: 'moi', h: '#/moi/reglages/nutrition', m: 'myfitnesspal csv import export' },
    { t: 'Apparence', g: 'moi', h: '#/moi/reglages/apparence', m: 'theme sombre clair cartes plans vibrations sons meteo' },
    { t: 'Mes données', g: 'moi', h: '#/moi/reglages/donnees', m: 'sauvegarde exporter importer effacer tout effacer' },
    { t: 'Découvrir EVER', g: 'moi', fn: () => { if (global.Today && Today.visite) Today.visite(true); }, m: 'presentation visite aide tutoriel premier lancement' }
  ];
  const sansAccent = (s) => String(s || '').replace(/œ/g, 'oe').replace(/æ/g, 'ae')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();

  /* Attend qu'un élément apparaisse (le module vient d'être monté),
     puis agit dessus ; sinon, le plan B. */
  function quandPret(trouver, faire, sinon, max) {
    const t0 = Date.now();
    const tour = () => {
      let el = null;
      try { el = trouver(); } catch (e) { el = null; }
      if (el) { try { faire(el); } catch (e) { console.error(e); } return; }
      if (Date.now() - t0 > (max || 1600)) { if (sinon) { try { sinon(); } catch (e) { console.error(e); } } return; }
      setTimeout(tour, 90);
    };
    setTimeout(tour, 140);
  }
  const vue = () => document.querySelector('.view.on');
  const parId = (attr, id) => '[' + attr + '="' + (global.CSS && CSS.escape ? CSS.escape(String(id)) : String(id)) + '"]';
  /* Ouvre la page, puis la fiche : par la fonction du module si elle
     existe, sinon en touchant sa carte, sinon la page reste ouverte
     avec sa recherche préremplie quand elle en a une. */
  function ouvrirDans(hash, o) {
    go(hash);
    if (o.fn) { setTimeout(() => { try { o.fn(); } catch (e) { console.error(e); } }, 160); return; }
    if (o.chaine) toucherEnChaine(o.chaine);
  }
  /* Touche une suite d'éléments : la carte dans la page, puis, si la
     page range ses fiches dans une feuille (une catégorie), la carte
     dans la feuille. Chaque maillon : { sel, dans: 'vue' | 'feuille' }.
     Un maillon introuvable arrête simplement la suite. */
  function toucherEnChaine(chaine) {
    if (!chaine.length) return;
    const m = chaine[0];
    quandPret(() => {
      const zone = m.dans === 'feuille' ? document.querySelector('#ov.on #sheet') : vue();
      return zone && zone.querySelector(m.sel);
    }, (el) => {
      if (m.dans !== 'feuille') el.scrollIntoView({ block: 'center' });
      el.click();
      toucherEnChaine(chaine.slice(1));
    }, m.sinon || null);
  }
  /* Un module peut exposer une de ces fonctions : la loupe s'en sert
     pour ouvrir la fiche directement. */
  function fonction(mod, noms) {
    const M = global[mod];
    if (!M) return null;
    for (const n of noms) if (typeof M[n] === 'function') return M[n];
    return null;
  }
  function codexPrerempli(nom) {
    const q = document.getElementById('codexQ');
    if (!q) return;
    q.value = nom;
    q.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const CODEX = [
    { tab: 'sb', seg: 'cafe', icon: 'coffee', type: 'Café',
      sous: (d) => 'Café' + (d.kcal ? ' · ' + d.kcal + ' kcal' : '') },
    { tab: 'ck', seg: 'bar', icon: 'glass', type: 'Cocktail',
      sous: (d) => 'Cocktail' + (d.abv && /\d/.test(d.abv) ? ' · ' + d.abv : '') },
    { tab: 'mm', seg: 'recettes', icon: 'pot', type: 'Recette',
      sous: (d) => 'Recette' + (d.temps && /\d/.test(d.temps) ? ' · ' + d.temps : '') }
  ];

  /* L'index du contenu, refait à chaque ouverture de la loupe : il
     suit ce qu'on vient d'ajouter, sans rien mémoriser. */
  function indexContenu() {
    const L = [];
    const ajouter = (g, icon, t, sous, mots, ouvrir) => {
      if (!t) return;
      L.push({ g: g, icon: icon, t: String(t), sous: sous, k: sansAccent(t), m: sansAccent(mots || ''), ouvrir: ouvrir });
    };
    const lire = (f) => { try { return f() || []; } catch (e) { return []; } };

    /* Manger : Café, Bar, Recettes (le Codex), puis Délices. */
    CODEX.forEach((c) => {
      const crees = lire(() => global.Codex && Codex.creations ? Codex.creations(c.tab) : []);
      const base = lire(() => (typeof DATA !== 'undefined' && DATA[c.tab]) ? DATA[c.tab]() : []);
      crees.concat(base).forEach((d) => {
        if (!d || !d.nom) return;
        ajouter('manger', c.icon, d.nom, c.sous(d), (d.tag || []).join(' ') + ' ' + c.type, () => {
          const f = fonction('Codex', ['ouvrir', 'ouvrirFiche', 'openIt']);
          ouvrirDans('#/manger/' + c.seg, f ? { fn: () => f(d.id, c.tab) } : {
            fn: () => {
              codexPrerempli(d.nom);
              quandPret(() => document.querySelector('#codexApp ' + parId('data-id', d.id)),
                (el) => { el.scrollIntoView({ block: 'center' }); el.click(); });
            }
          });
        });
      });
    });
    lire(() => Store.all('foods')).forEach((f) => {
      ajouter('manger', 'fork', f.nom, 'Délices', f.cat, () => {
        const o = fonction('FoodRoulette', ['ouvrir', 'ouvrirFiche']);
        ouvrirDans('#/manger/delices', o ? { fn: () => o(f.id) } : {});
      });
    });

    /* Sortir : idées, adresses, films, proches. */
    const ici = String(lire(() => global.Activities && Activities.citySlug && global.Ctx ? Activities.citySlug(Ctx.place().name) : '') || '');
    lire(() => Store.all('activities')).forEach((a) => {
      /* Une idée d'une autre ville le dit dans sa ligne grise. */
      const ville = a.city && a.city !== ici ? String(a.city).replace(/-/g, ' ') : '';
      ajouter('sortir', 'activity', a.nom, 'Idée de sortie' + (ville ? ' · ' + ville.replace(/(^|\s)\S/g, (x) => x.toUpperCase()) : ''),
        [a.kind, a.cat, ville, (a.tags || []).join ? (a.tags || []).join(' ') : ''].join(' '), () => {
          const o = fonction('Activities', ['ouvrir', 'ouvrirFiche', 'fiche']);
          ouvrirDans('#/sortir/idees', o ? { fn: () => o(a.id) } : {});
        });
    });
    lire(() => Store.all('places')).forEach((p) => {
      ajouter('sortir', 'pin', p.nom, 'Adresse' + (p.kind ? ' · ' + p.kind : ''), [p.kind, p.adresse, p.city].join(' '), () => {
        const o = fonction('Activities', ['ficheLieu', 'ouvrirLieu']);
        if (o) { ouvrirDans('#/sortir/idees', { fn: () => o(p.id) }); return; }
        const liste = fonction('Activities', ['adresses']);
        ouvrirDans('#/sortir/idees', liste ? { fn: () => {
          liste();
          quandPret(() => document.querySelector('#sheet ' + parId('data-kart', p.id)), (el) => el.click());
        } } : {});
      });
    });
    lire(() => Store.all('media')).forEach((m) => {
      const nom = m.titre || m.nom;
      ajouter('sortir', 'film', nom, (m.type === 'serie' ? 'Série' : 'Film') + (m.annee ? ' · ' + m.annee : ''),
        [m.type === 'serie' ? 'serie' : 'film', (m.genres || []).join ? (m.genres || []).join(' ') : ''].join(' '), () => {
          const o = fonction('Media', ['ouvrir', 'ouvrirFiche']);
          ouvrirDans('#/sortir/films', o ? { fn: () => o(m.id) } : { chaine: [{ sel: parId('data-m', m.id) }] });
        });
    });
    lire(() => Store.all('people')).forEach((p) => {
      ajouter('sortir', 'gift', p.nom, 'Proche' + (p.relation ? ' · ' + p.relation : ''), 'proche cadeau ' + (p.relation || ''),
        () => go('#/sortir/cadeaux/' + encodeURIComponent(p.id)));
    });

    /* Style : tenues et vêtements. */
    const moods = (global.SEED && SEED.MOODS) || [];
    lire(() => Store.all('outfits')).forEach((o) => {
      const ms = (o.moods || (o.mood ? [o.mood] : [])).map((id) => (moods.find((x) => x.id === id) || {}).nom).filter(Boolean);
      ajouter('style', 'shirt', o.nom || ms[0] || 'Tenue', 'Tenue' + (ms.length ? ' · ' + ms.slice(0, 2).join(', ') : ''),
        'tenue ' + ms.join(' ') + ' ' + (o.saisons || []).join(' '), () => {
          const f = fonction('Outfits', ['ouvrirTenue', 'ouvrir']);
          ouvrirDans('#/style/tenues', f ? { fn: () => f(o.id) } : { chaine: [{ sel: parId('data-outfit', o.id) + ',' + parId('data-o', o.id) }] });
        });
    });
    const SLOTS = { haut: 'Haut', bas: 'Bas', chaussures: 'Chaussures', veste: 'Veste', accessoire: 'Accessoire' };
    lire(() => Store.all('garments')).forEach((g) => {
      ajouter('style', 'shirt', g.nom, 'Vêtement' + (SLOTS[g.slot] ? ' · ' + SLOTS[g.slot] : ''),
        'vetement ' + (g.slot || '') + ' ' + (g.matiere || '') + ' ' + (g.marque || ''), () => {
          const f = fonction('Outfits', ['ouvrirPiece', 'ouvrirVetement']);
          /* La penderie range les pièces par catégorie : la carte de
             la pièce si elle est dans la page, sinon sa catégorie
             puis la pièce dans la feuille qui s'ouvre. */
          ouvrirDans('#/style/penderie', f ? { fn: () => f(g.id) } : { chaine: [{
            sel: parId('data-kart', g.id) + ',' + parId('data-cat', g.slot || ''),
            dans: 'vue'
          }, { sel: parId('data-kart', g.id), dans: 'feuille' }] });
        });
    });

    /* Forme : la table des aliments, qui ouvre l'ajout au journal
       avec le nom déjà tapé. */
    lire(() => global.ALIMENTS ? ALIMENTS.TABLE : []).forEach((a) => {
      ajouter('forme', 'apple', a.nom, 'Aliment · ' + Math.round(a.kcal100) + ' kcal pour 100 ' + (a.base || 'g'), (a.catNom || '') + ' aliment', () => {
        ouvrirDans('#/forme/alimentation', { fn: () => {
          if (!global.Food || !Food.ajouter) return;
          Food.ajouter('search');
          quandPret(() => document.querySelector('#sheet [data-q]'), (q) => {
            q.value = a.nom;
            q.dispatchEvent(new Event('input', { bubbles: true }));
          });
        } });
      });
    });
    return L;
  }

  /* La note d'un résultat. Chaque mot tapé doit se retrouver : au
     début du titre (le mieux), au début d'un de ses mots, dedans,
     puis dans les mots-clés (début de mot, ou dedans à partir de
     4 lettres, pour que « lat » ne remonte pas « musculation »). */
  function noter(k, m, mots, phrase) {
    const motsT = k.split(' ');
    const motsM = m ? m.split(' ') : [];
    let score = 0;
    for (const w of mots) {
      let s = 0;
      if (k.indexOf(w) === 0) s = 100;
      else if (motsT.some((x) => x.indexOf(w) === 0)) s = 80;
      else if (w.length >= 3 && k.indexOf(w) > 0) s = 50;
      else if (motsM.some((x) => x.indexOf(w) === 0)) s = 40;
      else if (w.length >= 4 && m.indexOf(w) >= 0) s = 20;
      if (!s) return 0;
      score += s;
    }
    if (k === phrase) score += 80;
    else if (mots.length > 1 && (k + ' ' + m).indexOf(phrase) >= 0) score += 50;
    /* À note égale, un titre court (« Mojito ») passe avant un long. */
    return score - Math.min(12, k.length / 5);
  }

  function chercher(q, contenu) {
    const phrase = sansAccent(q);
    const mots = phrase.split(' ').filter(Boolean);
    if (!mots.length) return [];
    const res = [];
    PAGES.forEach((p) => {
      const s = noter(sansAccent(p.t), sansAccent(p.m), mots, phrase);
      /* Une page passe devant un contenu de même note. */
      if (s > 0) res.push({ page: true, g: p.g, t: p.t, sous: p.g === 'moi' ? 'Réglage' : 'Page', icon: null, p: p, score: s + 15 });
    });
    (contenu || []).forEach((c) => {
      const s = noter(c.k, c.m, mots, phrase);
      if (s > 0) res.push({ g: c.g, t: c.t, sous: c.sous, icon: c.icon, c: c, score: s });
    });
    return res.sort((a, b) => b.score - a.score);
  }

  function groupe(id) {
    if (id === 'moi') return { label: 'Moi', icon: 'user' };
    const u = univers(id);
    return u ? { label: u.label, icon: u.icon } : { label: 'EVER', icon: 'search' };
  }

  const PAR_GROUPE = 6;
  function resultatsHtml(q, contenu, ouverts) {
    const vus = [];
    if (!q.trim()) {
      return { vus: vus, html: '<p class="recherche-aide">Une boisson, un cocktail, un film, un proche, un vêtement, un aliment ou une page.</p>' +
        '<div class="recherche-idees">' + ['latte', 'mojito', 'muscu', 'bons plans', 'objectifs', 'pull'].map((s) =>
          '<button class="chip" data-essai="' + UI.attr(s) + '">' + UI.esc(s) + '</button>').join('') + '</div>' };
    }
    const res = chercher(q, contenu);
    if (!res.length) {
      return { vus: vus, html: '<p class="recherche-aide">Rien ne correspond à « ' + UI.esc(q.trim()) + ' ». ' +
        'Essaie un mot plus court, un ingrédient ou un nom.</p>' };
    }
    /* Les groupes dans l'ordre de leur meilleur résultat. */
    const ordre = [];
    res.forEach((r) => { if (ordre.indexOf(r.g) < 0) ordre.push(r.g); });
    const html = ordre.map((g) => {
      const G = groupe(g);
      const tous = res.filter((r) => r.g === g);
      const voir = ouverts[g] ? tous : tous.slice(0, PAR_GROUPE);
      return '<h4 class="ftitre recherche-groupe">' + Icon(G.icon, 14) + UI.esc(G.label) +
          '<span class="recherche-nb">' + tous.length + '</span></h4>' +
        '<div class="list">' + voir.map((r) => {
          const i = vus.push(r) - 1;
          return '<button class="rowitem" data-r="' + i + '"><span class="ic neutre">' + Icon(r.icon || G.icon, 17) + '</span>' +
            '<span class="tx"><b>' + UI.esc(r.t) + '</b><small>' + UI.esc(r.sous || '') + '</small></span>' +
            '<span class="rt">' + Icon('next', 15) + '</span></button>';
        }).join('') + '</div>' +
        (tous.length > voir.length
          ? '<button class="btn ghost sm recherche-plus" data-plus="' + UI.attr(g) + '">' +
            'Voir les ' + tous.length + ' résultats de ' + UI.esc(G.label) + '</button>'
          : '');
    }).join('');
    return { vus: vus, html: html };
  }

  function openRecherche(depart) {
    const contenu = indexContenu();
    const ouverts = {};
    UI.openSheet(
      '<div class="mbody recherche">' +
        '<h2>Rechercher</h2>' +
        '<label class="search">' + Icon('search', 18) +
          '<input type="search" placeholder="Latte, mojito, Léa, muscu…" aria-label="Rechercher dans EVER" data-q autocomplete="off" enterkeyhint="go"></label>' +
        '<div class="recherche-res" data-res aria-live="polite"></div>' +
      '</div>',
      {
        plein: true,
        onMount: (s) => {
          const q = s.querySelector('[data-q]'), out = s.querySelector('[data-res]');
          let vus = [];
          const ouvrir = (r) => {
            UI.haptic('light');
            UI.closeSheet();
            if (r.page) { if (r.p.fn) setTimeout(r.p.fn, 120); else go(r.p.h); return; }
            r.c.ouvrir();
          };
          const brancher = () => {
            out.querySelectorAll('[data-r]').forEach((b) => b.onclick = () => { const r = vus[Number(b.dataset.r)]; if (r) ouvrir(r); });
            out.querySelectorAll('[data-essai]').forEach((b) => b.onclick = () => { q.value = b.dataset.essai; maj(); });
            out.querySelectorAll('[data-plus]').forEach((b) => b.onclick = () => { ouverts[b.dataset.plus] = true; maj(); });
          };
          const maj = () => {
            const r = resultatsHtml(q.value, contenu, ouverts);
            out.innerHTML = r.html;
            vus = r.vus;
            brancher();
          };
          const majDiff = UI.debounce(maj, 90);
          q.value = typeof depart === 'string' ? depart : '';
          q.oninput = () => { Object.keys(ouverts).forEach((k) => delete ouverts[k]); majDiff(); };
          q.onkeydown = (e) => {
            if (e.key !== 'Enter') return;
            /* Sans ça, la touche Entrée « retombe » sur la loupe qui
               reprend le focus à la fermeture, et la rouvre. */
            e.preventDefault();
            maj();
            if (vus[0]) ouvrir(vus[0]);
          };
          maj();
          setTimeout(() => { try { q.focus({ preventScroll: true }); } catch (e) {} }, 60);
        }
      });
  }

  /* ---------- Redessin après une synchro ----------
     La page courante se redessine avec les données arrivées du
     serveur, sans jamais couper l'utilisateur : pas pendant qu'une
     pop-up est ouverte ou qu'un champ a le focus (on attend), et
     la position de lecture est gardée. */
  let rafraichirEnAttente = false;
  function occupe() {
    if (document.querySelector('#ov.on')) return true;
    const a = document.activeElement;
    return !!(a && a !== document.body &&
      (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable));
  }
  function rafraichirApresSynchro() {
    if (occupe()) { rafraichirEnAttente = true; return; }
    rafraichirEnAttente = false;
    const y = window.scrollY;
    route();
    window.scrollTo({ top: y, behavior: 'instant' });
    /* Un module qui dessine au tour suivant allonge la page après
       coup : on repose la position une fois le rendu posé. */
    requestAnimationFrame(() => { if (Math.abs(window.scrollY - y) > 1) window.scrollTo({ top: y, behavior: 'instant' }); });
  }

  /* ---------- Defilement : ombre de la barre superieure ---------- */
  function watchScroll() {
    const bar = UI.$('#topbar');
    let ticking = false;
    addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => { bar.classList.toggle('scrolled', scrollY > 8); ticking = false; });
    }, { passive: true });
  }

  /* ---------- Démarrage ---------- */
  /* L'app s'ouvre sur Aujourd'hui au premier lancement de la
     journée, puis sur le dernier écran vu. Un lien précis (raccourci
     de l'écran d'accueil, ancien favori) garde la main. */
  function ouverture() {
    const jour = UI.day.today();
    const vide = !location.hash || location.hash === '#' || location.hash === '#/';
    if (vide) {
      const dernier = Store.get('dernier.route', null);
      const cible = (Store.get('dernier.jour', null) === jour && dernier) ? dernier : '#/today';
      try { history.replaceState(null, '', location.pathname + location.search + cible); }
      catch (e) { location.hash = cible; }
    }
    Store.set('dernier.jour', jour);
  }

  async function boot() {
    applyTheme();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

    /* Les caches datés (bons plans, événements, analyses du jour)
       ne s'accumulent plus : au-delà de 14 jours, ils partent. */
    if (Store.purger) ['bp:', 'events:', 'analysis.', 'reste.', 'ferme.'].forEach((p) => {
      try { Store.purger(p, 14); } catch (e) { console.warn('[EVER] purge', p, e); }
    });

    seedOnce();
    renderTopbar();
    renderTabbar();
    watchScroll();

    Codex.init();
    Object.keys(registry).forEach((k) => { if (registry[k].init) registry[k].init(); });

    addEventListener('hashchange', route);
    ouverture();
    route();

    Store.on('auth', async (user) => {
      renderTopbar();
      if (!user) return;
      /* À la connexion : on récupère la photo du profil si l'appareil
         ne l'a pas, et on rattrape les photos de vêtements en fond. */
      try {
        const prof = await Cloud.getProfile();
        if (prof && prof.avatar_url && !Store.get('avatarUrl', null)) {
          Store.set('avatarUrl', prof.avatar_url);
          renderTopbar();
        }
      } catch (e) {}
      if (global.Photos) {
        Photos.sync('garments', 'photo', 'garments').catch(() => {});
        /* Les photos « portée » des tenues vont dans le même seau. */
        Photos.sync('outfits', 'photo', 'garments').catch(() => {});
      }
    });
    /* Après une synchro descendante : thème et page courante à jour,
       et nettoyage des doublons que le serveur aurait ramenés. */
    Store.on('pulled', (ch) => {
      /* Rien de neuf : on ne touche à rien. */
      if (ch && ch.changed === false) return;
      dedoublonnerDepart(true);
      applyTheme();
      renderTopbar();
      rafraichirApresSynchro();
    });
    /* Ce qui attendait qu'une pop-up se ferme ou qu'un champ soit
       quitté se redessine à ce moment-là. */
    Store.on('sheet:fermee', () => { if (rafraichirEnAttente) setTimeout(rafraichirApresSynchro, 0); });
    addEventListener('focusout', () => { if (rafraichirEnAttente) setTimeout(rafraichirApresSynchro, 0); });
    Store.on('sync', (s) => {
      echecSynchro = !s.ok;
      if (!s.ok) console.warn('[EVER] synchronisation differee');
      majPoint();
    });
    Store.on('dirty', majPoint);

    /* Supabase en arrière-plan : on n'attend jamais dessus. */
    if (global.Cloud && Cloud.configured()) Cloud.init();

    /* Gamification : on note le passage du jour. */
    if (global.Game) Game.touch();

    document.documentElement.classList.add('ready');
  }

  global.App = { boot, go, register, route, setTitle, retour, syncSegment, resoudre, ouvrirDans,
    UNIVERS, TABS: UNIVERS, DEST,
    /* L'ancien hub n'existe plus : la loupe le remplace. */
    openHub: openRecherche, openRecherche, applyTheme, seedOnce, dedoublonnerDepart,
    refreshTopbar: renderTopbar, majPointSynchro: majPoint,
    route_: () => actuelle,
    currentTab: () => (actuelle ? actuelle.univ || null : null),
    currentModule: () => (actuelle ? actuelle.mod : null) };
})(window);
