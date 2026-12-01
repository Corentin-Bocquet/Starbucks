/* ============================================================
   EVER : Coque applicative
   Barre superieure, cinq onglets, hub de modules secondaires,
   routage par ancre, theme, amorcage des données.
   ============================================================ */
(function (global) {
  'use strict';

  /* ============================================================
     Une seule liste de destinations.

     `bas: true` place la destination dans la barre du bas, les
     autres vivent dans le hub. Déplacer une entrée d'un endroit à
     l'autre revient à changer ce booléen : les routes, les titres
     et les icônes suivent tout seuls.

     La barre du bas garde cinq entrées. Au-delà, on ne vise plus
     rien au pouce.
     ============================================================ */
  const DEST = [
    /* --- Barre du bas --- */
    { id: 'activities', label: 'Activités',    icon: 'activity', accent: 'activites', bas: true },
    { id: 'outfits',    label: 'Tenues',       icon: 'shirt',    accent: 'tenues',    bas: true },
    { id: 'recettes',   label: 'Recettes',     icon: 'pot',      accent: 'recettes',  bas: true, codex: 'mm' },
    { id: 'food',       label: 'Alimentation', icon: 'apple',    accent: 'food',      bas: true },
    { id: 'health',     label: 'Santé',        icon: 'heart',    accent: 'health',    bas: true },

    /* --- Hub ---
       Un nom, une icône, un dégradé. Rien d'autre : le sous-titre
       n'apprenait rien qu'on ne devine en ouvrant. */
    { id: 'cafe',  label: 'Café',    icon: 'coffee', art: 'tasse', accent: 'cafe', codex: 'sb',
      g1: '#0E6E4B', g2: '#31A876' },
    { id: 'bar',   label: 'Bar',     icon: 'glass', art: 'verre',  accent: 'bar',  codex: 'ck',
      g1: '#6B2A4E', g2: '#AE4A80' },
    { id: 'foods', label: 'Délices', titre: 'Les délices de la vie', cherche: 'aliments', icon: 'fork', art: 'marmite',  accent: 'brand',
      g1: '#C05F26', g2: '#EBA255' },
    { id: 'gifts', label: 'Cadeaux', icon: 'gift', art: 'cadeau',   accent: 'brand',
      g1: '#A31F46', g2: '#E45C82' },
    { id: 'media', label: 'Films',   icon: 'film', art: 'clap',     accent: 'brand',
      g1: '#3B3690', g2: '#7268CF' },
    { id: 'city',  label: 'Ville',   icon: 'map', art: 'carte',    accent: 'brand',
      g1: '#1B6C7A', g2: '#3FA9B6' },
    { id: 'profiles', label: 'Profils', icon: 'users', art: 'gens', accent: 'brand',
      g1: '#46536A', g2: '#8090A6' },
    { id: 'stats', label: 'Paliers', icon: 'trophy', art: 'medaille', accent: 'brand',
      g1: '#96660F', g2: '#DCA842' },

    /* --- Pages sans tuile ---
       On y arrive depuis une autre page (Sport depuis Paliers et
       Santé). L'entrée leur donne un titre et une couleur, sans
       ajouter de tuile en double dans le hub. */
    { id: 'sport', label: 'Sport', icon: 'dumbbell', accent: 'health', cache: true }
  ];

  const TABS = DEST.filter((d) => d.bas);
  const MODULES = DEST.filter((d) => !d.bas && !d.cache);
  const dest = (id) => DEST.find((d) => d.id === id) || null;

  const registry = {};           /* id -> { mount(el, route), unmount?() } */
  let current = null;            /* onglet actif */
  let currentModule = null;      /* module secondaire actif */
  let monte = null;              /* id du module affiché, pour son unmount */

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

  /* ---------- Barre superieure ---------- */
  function renderTopbar() {
    const bar = UI.$('#topbar');
    const title = UI.$('#topTitle') ? UI.$('#topTitle').textContent : 'EVER';
    const u = global.Cloud && Cloud.ready() ? Cloud.user() : null;
    const initial = u ? (u.user_metadata && u.user_metadata.pseudo || u.email || '?').charAt(0).toUpperCase() : '';
    const photo = Store.get('avatar', null), photoUrl = Store.get('avatarUrl', null);

    bar.innerHTML =
      '<button class="tbtn" id="btnHub" aria-label="Modules">' + Icon('grid', 20) + '</button>' +
      '<div class="title" id="topTitle">' + UI.esc(title) + '</div>' +
      '<button class="tbtn" id="btnAccount" aria-label="Compte" style="overflow:hidden;position:relative">' +
        (initial ? '<b style="font-size:14px">' + UI.esc(initial) + '</b>' : Icon('user', 20)) +
        ((photo || photoUrl) ? Photos.img({ photo: photo, photoUrl: photoUrl }, 'photo',
          'position:absolute;inset:0;width:100%;height:100%;object-fit:cover') : '') +
      '</button>';
    UI.$('#btnHub').onclick = () => { UI.haptic('light'); openHub(); };
    UI.$('#btnAccount').onclick = () => { UI.haptic('light'); go('#/m/settings'); };
    if (photo || photoUrl) Photos.hydrate(bar);
  }

  function setTitle(t) { const el = UI.$('#topTitle'); if (el) el.textContent = t; }

  /* ---------- Barre d'onglets ---------- */
  function renderTabbar() {
    const bar = UI.$('#tabbar');
    bar.innerHTML = TABS.map((t) =>
      /* Le titre reste dans l'attribut : l'icone seule a l'ecran,
         mais un lecteur d'ecran annonce toujours le nom. */
      '<button data-tab="' + t.id + '" aria-label="' + UI.attr(t.label) + '" title="' + UI.attr(t.label) + '">' +
        Icon(t.icon, 23) + '<span class="lb">' + UI.esc(t.label) + '</span>' +
      '</button>').join('');
    UI.$$('#tabbar button').forEach((b) => {
      b.onclick = () => { UI.haptic('light'); go('#/' + b.dataset.tab); };
    });
  }

  /* ---------- Hub ---------- */
  function openHub() {
    /* Plein écran, comme sur la maquette Aurora : un titre, une
       recherche qui filtre les tuiles au fil de la frappe, et neuf
       tuiles de verre teinté à la couleur de chaque module. */
    const tuiles = MODULES.concat([{ id: 'settings', label: 'Réglages', icon: 'settings', g1: '#5B5754', g2: '#918B86' }]);
    const html =
      '<div class="mbody hubplein">' +
        '<div class="hubtete"><small>EVER</small><h2>Tous les modules</h2></div>' +
        '<label class="search hubcherche">' + Icon('search', 18) +
          '<input type="search" placeholder="Chercher un module" aria-label="Chercher un module" data-hubq></label>' +
        '<div class="hubcases">' +
          tuiles.map((m) =>
            '<button class="hubcase" data-mod="' + m.id + '" data-nom="' + UI.attr((m.label + ' ' + (m.cherche || '')).toLowerCase()) + '" style="--g1:' + m.g1 + ';--g2:' + m.g2 + '">' +
              '<span class="rond">' + Icon(m.icon, 24) + '</span>' +
              '<b>' + UI.esc(m.label) + '</b>' +
            '</button>').join('') +
        '</div>' +
      '</div>';
    UI.openSheet(html, {
      plein: true,
      onMount: (s) => {
        s.querySelectorAll('[data-mod]').forEach((b) => {
          b.onclick = () => { UI.closeSheet(); go('#/m/' + b.dataset.mod); };
        });
        const q = s.querySelector('[data-hubq]');
        if (q) q.oninput = () => {
          const v = q.value.trim().toLowerCase();
          s.querySelectorAll('.hubcase').forEach((c) => { c.style.display = !v || c.dataset.nom.indexOf(v) >= 0 ? '' : 'none'; });
        };
      }
    });
  }

  /* ---------- Routage ---------- */
  function go(hash) {
    if (location.hash === hash) route();
    /* Une pop-up ouverte occupe une entrée d'historique (bouton
       retour du téléphone). On la remplace par la nouvelle page,
       sinon le retour suivant tomberait sur cette entrée morte. */
    else if (history.state && history.state.sheet) location.replace(hash);
    else location.hash = hash;
  }

  /* Une destination se rejoint par `#/<id>` ou `#/m/<id>`, peu
     importe où elle vit. Les anciens liens continuent donc de
     fonctionner après le déménagement du café et du bar. */
  function parse() {
    const defaut = TABS[0].id;
    const h = (location.hash || '#/' + defaut).replace(/^#\/?/, '');
    const parts = h.split('/').filter(Boolean);
    if (!parts.length) return { id: defaut, rest: [] };
    /* `hub` est l'ancien nom de `m` (raccourcis du manifeste). */
    if (parts[0] === 'm' || parts[0] === 'hub') return { id: parts[1] || 'settings', rest: parts.slice(2) };
    if (parts[0] === 'settings') return { id: 'settings', rest: parts.slice(1) };
    if (dest(parts[0])) return { id: parts[0], rest: parts.slice(1) };
    return { id: defaut, rest: [] };
  }

  function route() {
    const r = parse();
    const d = dest(r.id);
    const reglages = r.id === 'settings';

    /* Le module qu'on quitte détache ce qu'il a posé hors de sa vue
       (flèches du clavier, gestes, minuteries). */
    if (monte && registry[monte] && registry[monte].unmount) {
      try { registry[monte].unmount(); } catch (e) { console.error(e); }
    }
    monte = null;

    current = d ? d.id : null;
    currentModule = d && d.bas ? null : r.id;
    document.body.dataset.accent = d ? d.accent : 'brand';
    if (d && d.bas) Store.set('lastTab', d.id);

    UI.$$('.view').forEach((v) => v.classList.remove('on'));
    /* Le second argument de toggle doit etre un vrai booleen :
       avec `undefined` il bascule au lieu de forcer, et tous les
       onglets finissaient allumes en meme temps sur une page de
       module. */
    UI.$$('#tabbar button').forEach((b) => b.classList.toggle('on', !!(d && d.bas && b.dataset.tab === d.id)));
    setTitle(reglages ? 'Réglages' : (d ? (d.titre || d.label) : 'EVER'));

    /* Café, bar et recettes partagent le même moteur de fiches. */
    if (d && d.codex) {
      UI.$('#viewCodex').classList.add('on');
      Codex.show(d.codex);
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    /* Sinon : une vue dédiée si le HTML en déclare une, la vue
       générique pour tout le reste. */
    const propre = d ? UI.$('#view' + d.id.charAt(0).toUpperCase() + d.id.slice(1)) : null;
    const el = propre || UI.$('#viewModule');
    el.classList.add('on');
    if (!propre) el.innerHTML = '';

    const mod = registry[r.id];
    if (mod && mod.mount) {
      monte = r.id;
      try { mod.mount(el, r.rest); }
      catch (e) { console.error(e); el.innerHTML = UI.empty('alert', 'Souci de chargement', String(e.message || e)); }
    } else if (!propre) {
      el.innerHTML = UI.empty('info', 'Bientôt', "Cette partie n'est pas encore prête.");
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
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
  async function boot() {
    applyTheme();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

    seedOnce();
    renderTopbar();
    renderTabbar();
    watchScroll();

    Codex.init();
    Object.keys(registry).forEach((k) => { if (registry[k].init) registry[k].init(); });

    addEventListener('hashchange', route);
    if (!location.hash) {
      const memo = Store.get('lastTab', TABS[0].id);
      location.hash = '#/' + (TABS.some((t) => t.id === memo) ? memo : TABS[0].id);
    }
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
    Store.on('sync', (s) => { if (!s.ok) console.warn('[EVER] synchronisation differee'); });

    /* Supabase en arrière-plan : on n'attend jamais dessus. */
    if (global.Cloud && Cloud.configured()) Cloud.init();

    /* Gamification : on note le passage du jour. */
    if (global.Game) Game.touch();

    document.documentElement.classList.add('ready');
  }

  global.App = { boot, go, register, route, setTitle, TABS, MODULES, openHub, applyTheme, seedOnce, dedoublonnerDepart,
    refreshTopbar: renderTopbar,
    currentTab: () => current, currentModule: () => currentModule };
})(window);
