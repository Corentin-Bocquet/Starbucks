/* ============================================================
   EVER : Moi

   L'espace de la bulle avatar (docs/DESIGN.md, §1.5). Une page de
   niveau 2, rangée comme les Réglages d'iOS, en verre neutre :
     - l'en-tête du compte (ou « Se connecter ») ;
     - Toi : Progression (ex-Paliers), Mes favoris (un index qui
       renvoie aux écrans propriétaires), Partage et listes ;
     - Réglages : les sections existantes de la page Réglages, et
       Accueil et gestes (les gestes ronds d'Aujourd'hui) ;
     - Aide.
   Chaque ligne porte une ligne de résumé grise : on sait ce qu'il
   y a derrière avant d'ouvrir. Aucune donnée ne vit ici.
   ============================================================ */
(function (global) {
  'use strict';

  let root = null;

  function mount(el) {
    root = el;
    render();
  }

  const pluriel = (n, un, plusieurs) => n + ' ' + (n > 1 ? plusieurs : un);

  function quand(ts) {
    if (!ts) return 'jamais';
    const min = Math.round((Date.now() - ts) / 60000);
    if (min < 1) return 'à l\'instant';
    if (min < 60) return 'il y a ' + min + ' min';
    const h = Math.round(min / 60);
    if (h < 24) return 'il y a ' + h + ' h';
    return 'le ' + UI.fmt.dateShort(ts);
  }

  function entete() {
    const u = global.Cloud && Cloud.ready() ? Cloud.user() : null;
    const photo = Store.get('avatar', null), photoUrl = Store.get('avatarUrl', null);
    const nom = u ? ((u.user_metadata && u.user_metadata.pseudo) || u.email || 'Mon compte') : 'Sans compte';
    const initiale = u ? String(nom).charAt(0).toUpperCase() : '';
    const sous = u
      ? 'Dernière synchro ' + quand(Store.get('_lastSync', null)) + ((Store.pending && Store.pending()) ? ' · modifications en attente' : '')
      : 'Tout reste sur cet appareil';
    return '<div class="panel moi-compte">' +
      '<span class="moi-avatar">' + (initiale ? '<b>' + UI.esc(initiale) + '</b>' : Icon('user', 28)) +
        ((photo || photoUrl) ? Photos.img({ photo: photo, photoUrl: photoUrl }, 'photo') : '') + '</span>' +
      '<span class="tx"><b>' + UI.esc(nom) + '</b><small>' + UI.esc(sous) + '</small></span>' +
      (u
        ? '<button class="btn sm" data-act="sync">' + Icon('sync', 15) + 'Synchroniser</button>'
        : (global.Cloud && Cloud.configured()
          ? '<button class="btn sm primary" data-go="#/moi/reglages/compte">Se connecter</button>'
          : '')) +
      '</div>';
  }

  function ligne(o) {
    return '<button class="rowitem" ' + (o.go ? 'data-go="' + UI.attr(o.go) + '"' : 'data-act="' + UI.attr(o.act) + '"') +
      ' data-cherche="' + UI.attr((o.t + ' ' + (o.mots || '')).toLowerCase()) + '">' +
      '<span class="ic neutre">' + Icon(o.icon, 17) + '</span>' +
      '<span class="tx"><b>' + UI.esc(o.t) + '</b><small>' + UI.esc(o.s) + '</small></span>' +
      '<span class="rt">' + Icon('next', 15) + '</span></button>';
  }

  function groupe(titre, lignes) {
    return '<section class="moi-groupe" data-groupe>' +
      '<h4 class="ftitre">' + UI.esc(titre) + '</h4>' +
      '<div class="list">' + lignes.map(ligne).join('') + '</div></section>';
  }

  function render() {
    const u = global.Cloud && Cloud.ready() ? Cloud.user() : null;
    const s = global.Game ? Game.state() : { xp: 0 };
    const rang = global.Game ? Game.tierOf(s.xp || 0) : null;
    const proches = Store.all('people').length;
    const g = global.Food ? Food.goals() : {};
    const hg = global.Health ? Health.goals() : {};
    const theme = ({ auto: 'Comme le système', light: 'Thème clair', dark: 'Thème sombre' })[Store.get('theme', 'dark')] || 'Thème sombre';
    const ko = Math.round(Store.usage() / 1024);
    const version = (global.EVER_CONFIG || {}).appVersion || '';

    root.innerHTML = '<div class="wrap moi">' +
      '<label class="search moi-cherche">' + Icon('search', 17) +
        '<input type="search" placeholder="Rechercher dans Moi" aria-label="Rechercher dans Moi" data-q autocomplete="off"></label>' +
      entete() +
      groupe('Toi', [
        { t: 'Progression', s: rang ? rang.nom + ' · ' + UI.fmt.n(s.xp || 0) + ' XP' : 'Paliers, quêtes et ligue',
          icon: 'trophy', go: '#/moi/paliers', mots: 'paliers stats quetes ligue six tasses rang xp' },
        { t: 'Mes favoris', s: resumeFavoris(), icon: 'star', act: 'favoris',
          mots: 'favoris coeur etoile boissons cocktails recettes plats idees adresses films tenues cadeaux' },
        { t: 'Partage et listes', s: u ? 'Listes partagées, code d\'invitation' + (proches ? ' · ' + pluriel(proches, 'proche', 'proches') : '')
            : 'Connecte-toi pour partager des listes',
          icon: 'users', go: '#/moi/profils', mots: 'profils partage listes code rejoindre proches' }
      ]) +
      groupe('Réglages', [
        { t: 'Compte', s: u ? (u.email || 'Connecté') : 'Se connecter ou créer un compte',
          icon: 'user', go: '#/moi/reglages/compte', mots: 'connexion pseudo deconnecter synchroniser' },
        { t: 'Intelligence artificielle', s: global.AI && AI.available && AI.available() ? (Store.get('geminiKey', '') ? 'Active, avec ta clé' : 'Active, par le serveur EVER') : 'Coupée',
          icon: 'sparkle', go: '#/moi/reglages/ia', mots: 'ia gemini cle tmdb agenda icones portrait' },
        { t: 'Objectifs', s: UI.fmt.n(g.kcal || 0) + ' kcal · ' + UI.fmt.n(hg.steps || 0) + ' pas',
          icon: 'target', go: '#/moi/reglages/objectifs', mots: 'calories proteines pas sommeil' },
        { t: 'Accueil et gestes', s: resumeGestes(), icon: 'home', act: 'gestes',
          mots: 'aujourd hui gestes raccourcis eau verre cafe seance tenue humeur repas accueil' },
        { t: 'Brief du jour', s: resumeBrief(),
          icon: 'book', go: '#/moi/reglages/brief', mots: 'newsletter lecon fait prouve marches sections anti repetition' },
        { t: 'Apparence', s: theme + ', cartes, vibrations, sons',
          icon: 'theme', go: '#/moi/reglages/apparence', mots: 'theme sombre clair cartes vibrations sons meteo' },
        { t: 'Importer et exporter', s: 'MyFitnessPal, fichiers CSV',
          icon: 'download', go: '#/moi/reglages/nutrition', mots: 'myfitnesspal csv import export' },
        { t: 'Mes données', s: UI.fmt.n(ko) + ' Ko sur cet appareil',
          icon: 'lock', go: '#/moi/reglages/donnees', mots: 'sauvegarde exporter importer effacer favoris stock courses codex' }
      ]) +
      groupe('Aide', [
        { t: 'Découvrir EVER', s: 'Revoir la présentation en trois écrans', icon: 'sparkle', act: 'visite',
          mots: 'presentation visite tutoriel aide premier lancement' },
        { t: 'Ce qu\'il faut savoir', s: 'Recettes, cocktails, santé : les limites', icon: 'info', act: 'savoir',
          mots: 'aide mentions avertissement medecin' },
        { t: 'À propos', s: 'EVER' + (version ? ', version ' + version : ''), icon: 'book', go: '#/moi/reglages/apropos',
          mots: 'version application' }
      ]) +
      '<p class="moi-vide" data-vide hidden>Rien ne correspond dans Moi.</p>' +
      '</div>';

    bind();
    if (global.Photos) Photos.hydrate(root);
  }

  function bind() {
    root.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { UI.haptic('light'); App.go(b.dataset.go); });
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => actions[b.dataset.act] && actions[b.dataset.act](b));
    const q = root.querySelector('[data-q]');
    if (q) q.oninput = () => {
      const v = q.value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      let total = 0;
      root.querySelectorAll('[data-groupe]').forEach((gr) => {
        let n = 0;
        gr.querySelectorAll('[data-cherche]').forEach((r) => {
          const ok = !v || r.dataset.cherche.normalize('NFD').replace(/[\u0300-\u036f]/g, '').indexOf(v) >= 0;
          r.hidden = !ok;
          if (ok) n++;
        });
        gr.hidden = !n;
        total += n;
      });
      const c = root.querySelector('.moi-compte');
      if (c) c.hidden = !!v;
      root.querySelector('[data-vide]').hidden = total > 0;
    };
  }

  function resumeBrief() {
    if (!global.Brief || !Brief.config) return 'Sections, leçon, anti-répétition';
    try {
      const c = Brief.config();
      const n = c.ordre.length - c.off.length;
      return n + ' section' + (n > 1 ? 's' : '') + ' sur ' + c.ordre.length + ' · leçon, anti-répétition';
    } catch (e) { return 'Sections, leçon, anti-répétition'; }
  }

  /* ============================================================
     Mes favoris (N6)

     Un index, pas un écran en double : chaque univers rend ses
     favoris (`<Module>.favoris()`, forme commune
     { type, id, nom, sous, icon, ouvrir }) et chaque ligne ouvre la
     fiche dans l'écran propriétaire, comme la loupe.
     ============================================================ */
  const SOURCES_FAV = [
    ['Codex', 'Manger'], ['FoodRoulette', 'Délices'], ['Activities', 'Sortir'],
    ['Media', 'Films et séries'], ['Gifts', 'Idées cadeaux'], ['Outfits', 'Tenues']
  ];
  const GROUPES_FAV = {
    sb: 'Boissons', ck: 'Cocktails', mm: 'Recettes', cafe: 'Boissons', boisson: 'Boissons', cocktail: 'Cocktails', recette: 'Recettes',
    food: 'Plats', plat: 'Plats', activity: 'Idées de sortie', activite: 'Idées de sortie', place: 'Adresses', adresse: 'Adresses',
    media: 'Films et séries', film: 'Films et séries', serie: 'Films et séries', gift: 'Idées cadeaux', cadeau: 'Idées cadeaux',
    outfit: 'Tenues', tenue: 'Tenues'
  };
  function favoris() {
    const groupes = [];
    SOURCES_FAV.forEach(([mod, defaut]) => {
      const M = global[mod];
      if (!M || typeof M.favoris !== 'function') return;
      let l = [];
      try { l = M.favoris() || []; } catch (e) { console.warn('[EVER] favoris', mod, e); l = []; }
      if (!Array.isArray(l)) return;
      l.filter((x) => x && x.nom).forEach((x) => {
        const nom = GROUPES_FAV[x.type] || defaut;
        let g = groupes.find((y) => y.nom === nom);
        if (!g) { g = { nom: nom, items: [] }; groupes.push(g); }
        g.items.push(x);
      });
    });
    return groupes;
  }
  function resumeFavoris() {
    const n = favoris().reduce((a, g) => a + g.items.length, 0);
    return n ? pluriel(n, 'favori', 'favoris') + ', par univers' : 'Étoiles et cœurs, par univers';
  }
  function ouvrirFavoris() {
    const groupes = favoris();
    const tous = [];
    const corps = groupes.length
      ? groupes.map((g) => '<h4 class="ftitre">' + UI.esc(g.nom) + ' · ' + g.items.length + '</h4>' +
          '<div class="list">' + g.items.map((x) => {
            const i = tous.push(x) - 1;
            return '<button class="rowitem" data-fav="' + i + '"><span class="ic neutre">' + Icon(x.icon || 'star', 17) + '</span>' +
              '<span class="tx"><b>' + UI.esc(x.nom) + '</b>' + (x.sous ? '<small>' + UI.esc(x.sous) + '</small>' : '') + '</span>' +
              '<span class="rt">' + Icon('next', 15) + '</span></button>';
          }).join('') + '</div>').join('')
      : UI.empty('star', 'Aucun favori pour l\'instant', 'Touche l\'étoile ou le cœur d\'une boisson, d\'une idée, d\'un film ou d\'une tenue : il se range ici.');
    UI.openSheet('<div class="mbody moi-favoris">' +
      '<h2 style="font-size:22px;margin-bottom:4px">Mes favoris</h2>' +
      '<p class="mdesc">Chaque favori s\'ouvre dans son univers.</p>' + corps + '</div>', {
      onMount: (sh) => sh.querySelectorAll('[data-fav]').forEach((b) => b.onclick = () => {
        const x = tous[Number(b.dataset.fav)];
        if (!x) return;
        UI.haptic('light');
        UI.closeSheet();
        setTimeout(() => { try { if (typeof x.ouvrir === 'function') x.ouvrir(); } catch (e) { console.error(e); } }, 200);
      })
    });
  }

  /* ============================================================
     Accueil et gestes (N7)

     Choisir et ranger 4 à 6 gestes ronds d'Aujourd'hui, et la
     taille du verre d'eau. Réglage `accueilGestes` : { ids, verre }.
     ============================================================ */
  function resumeGestes() {
    if (!global.Today || !Today.accueil) return 'Les gestes ronds d\'Aujourd\'hui';
    const a = Today.accueil();
    return a.ids.length + ' gestes · verre de ' + a.verre + ' ml';
  }
  function reglerGestes() {
    if (!global.Today || !Today.accueil) return;
    const G = Today.GESTES;
    let a = Today.accueil();
    const sauver = () => Store.set('accueilGestes', { ids: a.ids.slice(), verre: a.verre });
    const nomDe = (id) => (typeof G[id].nom === 'function' ? 'Eau' : G[id].nom);
    const dessiner = () => {
      const actifs = a.ids, autres = Today.GESTES_ORDRE.filter((id) => actifs.indexOf(id) < 0);
      const ligne = (id, i) => {
        const on = i >= 0;
        const note = id === 'cafe' && !Today.cafeConnu() ? 'Dès qu\'un café habituel est connu' : G[id].desc;
        return '<div class="rowitem moi-geste">' +
          '<span class="ic neutre">' + Icon(G[id].icon, 17) + '</span>' +
          '<span class="tx"><b>' + UI.esc(nomDe(id)) + '</b><small>' + UI.esc(note) + '</small></span>' +
          (on ? '<span class="brief-regl-ord">' +
            '<button class="iconbtn" data-haut="' + id + '" aria-label="Monter ' + UI.attr(nomDe(id)) + '"' + (i === 0 ? ' disabled' : '') + '>' + Icon('back', 15) + '</button>' +
            '<button class="iconbtn" data-bas="' + id + '" aria-label="Descendre ' + UI.attr(nomDe(id)) + '"' + (i === actifs.length - 1 ? ' disabled' : '') + '>' + Icon('next', 15) + '</button>' +
          '</span>' : '') +
          '<button class="switch' + (on ? ' on' : '') + '" data-bascule="' + id + '" role="switch" aria-checked="' + on + '" aria-label="' + UI.attr(nomDe(id)) + '"' +
            ((on && actifs.length <= 4) || (!on && actifs.length >= 6) ? ' aria-disabled="true"' : '') + '></button>' +
        '</div>';
      };
      return '<div class="mbody moi-gestes">' +
        '<h2>Accueil et gestes</h2>' +
        '<p class="mdesc">Les gestes ronds d\'Aujourd\'hui, de 4 à 6, dans ton ordre.</p>' +
        '<div class="list">' + actifs.map((id, i) => ligne(id, i)).join('') + '</div>' +
        (autres.length ? '<h4 class="ftitre">À ajouter</h4><div class="list">' + autres.map((id) => ligne(id, -1)).join('') + '</div>' : '') +
        '<h4 class="ftitre">Verre d\'eau</h4>' +
        '<div class="seg full" role="radiogroup" aria-label="Taille du verre d\'eau">' + [250, 330].map((v) =>
          '<button type="button" role="radio" data-verre="' + v + '" aria-checked="' + (a.verre === v) + '"' + (a.verre === v ? ' class="on"' : '') + '>' + v + ' ml</button>').join('') + '</div>' +
        '<button class="btn ghost block" style="margin-top:12px" data-defaut>Gestes par défaut</button>' +
      '</div>';
    };
    const monter = (sh) => {
      sh.querySelectorAll('[data-bascule]').forEach((b) => b.onclick = () => {
        const id = b.dataset.bascule, i = a.ids.indexOf(id);
        if (i >= 0 && a.ids.length <= 4) { UI.toast('Garde au moins 4 gestes'); return; }
        if (i < 0 && a.ids.length >= 6) { UI.toast('6 gestes au plus'); return; }
        if (i >= 0) a.ids.splice(i, 1); else a.ids.push(id);
        sauver(); UI.haptic('light'); redessiner(sh);
      });
      const bouger = (id, d) => {
        const i = a.ids.indexOf(id), j = i + d;
        if (i < 0 || j < 0 || j >= a.ids.length) return;
        a.ids.splice(j, 0, a.ids.splice(i, 1)[0]);
        sauver(); UI.haptic('light'); redessiner(sh);
      };
      sh.querySelectorAll('[data-haut]').forEach((b) => b.onclick = () => bouger(b.dataset.haut, -1));
      sh.querySelectorAll('[data-bas]').forEach((b) => b.onclick = () => bouger(b.dataset.bas, 1));
      sh.querySelectorAll('[data-verre]').forEach((b) => b.onclick = () => {
        a.verre = Number(b.dataset.verre); sauver(); UI.haptic('select'); redessiner(sh);
      });
      const def = sh.querySelector('[data-defaut]');
      if (def) def.onclick = () => { a = { ids: Today.GESTES_DEFAUT.slice(), verre: 250 }; sauver(); UI.haptic('light'); redessiner(sh); };
    };
    const redessiner = (sh) => {
      const corps = sh.querySelector('.moi-gestes');
      if (corps) corps.outerHTML = dessiner();
      monter(sh);
    };
    UI.openSheet(dessiner(), { onMount: monter, onClose: () => { if (root && root.isConnected) render(); } });
  }

  const actions = {
    favoris: () => { UI.haptic('light'); ouvrirFavoris(); },
    gestes: () => { UI.haptic('light'); reglerGestes(); },
    visite: () => { UI.haptic('light'); if (global.Today && Today.visite) Today.visite(true); },
    sync: async (b) => {
      b.disabled = true;
      UI.toast('Synchronisation…');
      try { await Store.push(); await Store.pull(); UI.toast('À jour'); }
      catch (e) { UI.toast('Synchronisation différée'); }
      if (root && root.isConnected) render();
      if (App.majPointSynchro) App.majPointSynchro();
    },
    savoir: () => UI.showHint(
      "Les recettes Starbucks sont des reconstitutions, pas des recettes officielles.\n" +
      "Les doses de cocktails suivent la référence internationale des barmans quand elle existe. L'abus d'alcool est dangereux pour la santé.\n" +
      "Les analyses de nutrition et de forme sont des estimations : une lecture de tendance, pas un avis médical.",
      'Ce qu\'il faut savoir')
  };

  App.register('moi', { mount: mount });
  global.Moi = { mount, favoris: ouvrirFavoris, gestes: reglerGestes };
})(window);
