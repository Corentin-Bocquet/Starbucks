/* ============================================================
   EVER — Profils et connexions
   Qui partage quoi avec toi, et ce que tu partages.
   ============================================================ */
(function (global) {
  'use strict';

  let root = null;

  async function mount(el) {
    root = el;
    render([]);
    if (Cloud.ready()) {
      try { render(await Cloud.myLists()); } catch (e) { render([]); }
    }
  }

  function render(lists) {
    const people = Store.all('people');

    root.innerHTML = '<div class="wrap">' +
      /* Le compte vit dans l'en-tête de Moi : pas de doublon ici. */
      '<div class="section" style="padding-top:16px"><div class="sechead"><h2 style="font-size:16px">Listes partagées</h2>' +
        '<button data-act="lists">Gérer</button></div>' +
        (lists && lists.length ? '<div class="list">' + lists.map((l) =>
          '<button class="rowitem" data-list="' + UI.attr(l.id) + '"><span class="ic">' + Icon('users', 17) + '</span>' +
          '<span class="tx"><b>' + UI.esc(l.name) + '</b><small>Code ' + UI.esc(l.share_code) + '</small></span>' +
          '<span class="rt">' + Icon('next', 15) + '</span></button>').join('') + '</div>'
          : '<p class="muted" style="font-size:13px">Aucune liste partagée pour le moment.</p>') +
      '</div>' +

      /* Les proches vivent dans Sortir > Cadeaux (« Pour qui ? ») :
         ici, un seul lien, pour ne pas montrer deux fois la même
         liste. */
      '<div class="section"><div class="list">' +
        '<button class="rowitem" data-act="gifts"><span class="ic">' + Icon('gift', 17) + '</span>' +
        '<span class="tx"><b>Mes proches</b><small>' + (people.length
          ? people.length + (people.length > 1 ? ' personnes' : ' personne') + ' dans Cadeaux'
          : 'Ajoute-les dans Sortir, Cadeaux') + '</small></span>' +
        '<span class="rt">' + Icon('next', 15) + '</span></button>' +
      '</div></div>' +

      '<div class="section"><div class="banner">' + Icon('lock', 18) +
      '<span>Les indices privés des fiches cadeaux ne sont jamais partagés, même quand la liste correspondante l\'est.</span></div></div>' +
      '</div>';

    Photos.hydrate(root);
    if (global.Stock) Stock.peupler(root);
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => ({
      account: () => App.go('#/moi/reglages/compte'),
      lists: () => Lists.open(),
      gifts: () => App.go('#/sortir/cadeaux')
    })[b.dataset.act]());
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
