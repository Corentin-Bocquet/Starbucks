/* ============================================================
   EVER : Moi

   L'espace de la bulle avatar (docs/DESIGN.md, §1.5). Une page de
   niveau 2, rangée comme les Réglages d'iOS, en verre neutre :
     - l'en-tête du compte (ou « Se connecter ») ;
     - Toi : Progression (ex-Paliers), Partage et listes (ex-Profils) ;
     - Réglages : les sections existantes de la page Réglages ;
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

  const actions = {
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
  global.Moi = { mount };
})(window);
