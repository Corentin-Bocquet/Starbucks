/* ============================================================
   EVER : Partage et listes (ex-Profils)
   Qui partage quoi avec toi, et ce que tu partages.
   ============================================================ */
(function (global) {
  'use strict';

  let root = null;

  async function mount(el) {
    root = el;
    render(null);
    if (global.Cloud && Cloud.ready()) {
      try { render(await Cloud.myLists()); } catch (e) { render([]); }
    }
  }

  function render(lists) {
    const people = Store.all('people');
    const pret = !!(global.Cloud && Cloud.ready());
    const conf = !!(global.Cloud && Cloud.configured());
    const actionsListes = '<div class="btnrow partage-act">' +
      '<button class="btn primary grow" data-act="lists">' + Icon('plus', 16) + 'Nouvelle liste</button>' +
      '<button class="btn grow" data-act="lists">' + Icon('link', 16) + 'Rejoindre</button></div>';

    let listes;
    if (!pret) {
      /* Sans compte : on dit à quoi sert le partage et comment s'y
         mettre, au lieu d'un « Aucune liste » sans issue. */
      listes = '<div class="panel partage-vide">' +
        UI.empty('users', 'Partager une liste', 'Films à voir, lieux, idées de cadeaux ou plats : deux téléphones voient la même liste, chacun ajoute. ' +
          'Il faut un compte pour ça ; tout le reste d\'EVER marche sans.') +
        '<button class="btn primary block" data-act="account">' + Icon('user', 16) +
          (conf ? 'Se connecter ou créer un compte' : 'Configurer le compte') + '</button>' +
        '</div>';
    } else if (lists === null) {
      listes = UI.thinking('Chargement des listes…');
    } else if (lists.length) {
      listes = '<div class="list">' + lists.map((l) =>
        '<button class="rowitem" data-list="' + UI.attr(l.id) + '"><span class="ic neutre">' + Icon('users', 17) + '</span>' +
        '<span class="tx"><b>' + UI.esc(l.name) + '</b><small>Code ' + UI.esc(l.share_code) + '</small></span>' +
        '<span class="rt">' + Icon('next', 15) + '</span></button>').join('') + '</div>' + actionsListes;
    } else {
      listes = '<div class="panel partage-vide">' +
        UI.empty('users', 'Aucune liste partagée', 'Crée une liste et donne son code de six lettres, ou rejoins celle de quelqu\'un.') +
        actionsListes + '</div>';
    }

    root.innerHTML = '<div class="wrap partage">' +
      /* Le compte vit dans l'en-tête de Moi : pas de doublon ici. */
      '<div class="section" style="padding-top:16px"><div class="sechead"><h2>Listes partagées</h2></div>' +
        listes + '</div>' +

      /* Les proches vivent dans Sortir > Cadeaux (« Pour qui ? ») :
         ici, un seul lien, pour ne pas montrer deux fois la même
         liste. */
      '<div class="section"><div class="list">' +
        '<button class="rowitem" data-act="gifts"><span class="ic neutre">' + Icon('gift', 17) + '</span>' +
        '<span class="tx"><b>Mes proches</b><small>' + (people.length
          ? people.length + (people.length > 1 ? ' personnes' : ' personne') + ' dans Sortir, Cadeaux'
          : 'Ajoute-les dans Sortir, Cadeaux') + '</small></span>' +
        '<span class="rt">' + Icon('next', 15) + '</span></button>' +
      '</div></div>' +

      '<div class="section"><div class="banner neutre">' + Icon('lock', 18) +
      '<span>Les indices privés des fiches cadeaux ne sont jamais partagés, même quand la liste correspondante l\'est.</span></div></div>' +
      '</div>';

    Photos.hydrate(root);
    if (global.Stock) Stock.peupler(root);
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => {
      UI.haptic('light');
      ({
        account: () => App.go('#/moi/reglages/compte'),
        lists: () => Lists.open(),
        gifts: () => App.go('#/sortir/cadeaux')
      })[b.dataset.act]();
    });
    /* Toucher une liste l'ouvre directement : avant, la flèche
       était dessinée mais la ligne ne réagissait pas. */
    root.querySelectorAll('[data-list]').forEach((b) => b.onclick = () => {
      const l = (lists || []).find((x) => x.id === b.dataset.list);
      if (l && Lists.openList) Lists.openList(l); else Lists.open();
    });
  }

  App.register('profiles', { mount: mount });
  global.Profiles = { mount };
})(window);
