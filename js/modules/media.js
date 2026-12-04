/* ============================================================
   EVER · Films et séries

   Ce que la page sait faire :
     - chercher et ajouter plusieurs titres d'affilée, sans que le
       panneau se referme entre deux ;
     - reconnaitre ce qui est déjà dans les listes et le dire ;
     - marquer vu, et surtout dé-marquer vu ;
     - pour une série, cocher les saisons une par une, le nombre
       total étant tenu à jour par l'IA ;
     - dire où le voir, avec un lien direct vers la plateforme ;
     - proposer des titres proches de ce qu'on aime, en carrousel.

   Les affiches viennent de TMDB si une clé est renseignée (gratuite,
   deux minutes à obtenir). Sans clé, l'IA donne les titres et le
   service d'images fabrique une affiche. Rien ne reste vide.
   ============================================================ */
(function (global) {
  'use strict';

  const TMDB = 'https://api.themoviedb.org/3';
  const IMG = 'https://image.tmdb.org/t/p/w500';

  let root = null, roul = null;

  const prefs = () => Object.assign({ view: 'avoir', type: 'all' }, Store.get('mediaPrefs', {}));
  const setPrefs = (p) => Store.set('mediaPrefs', Object.assign(prefs(), p));

  const items = () => Store.all('media');
  const tmdbKey = () => Store.get('tmdbKey', '');

  /* ============================================================
     Doublons

     Deux titres sont le même dès qu'ils portent le même nom une
     fois débarrassé des accents, de la ponctuation et des articles.
     « Le Parrain » et « The Godfather » restent deux entrées, mais
     « Breaking Bad » et « breaking bad. » n'en font plus qu'une.
     ============================================================ */
  const clef = (t) => String(t || '').toLowerCase()
    .replace(/œ/g, 'oe').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/^(le |la |les |l'|the |a |an )/, '')
    .replace(/[^a-z0-9]+/g, '');

  const dejaLa = (titre, type) => items().find((m) =>
    clef(m.titre) === clef(titre) && (!type || !m.type || m.type === type));

  /* Fusionne les doublons déjà enregistrés. On garde la fiche la
     plus complète et on lui reporte ce que les autres avaient. */
  function fusionnerDoublons() {
    const par = {};
    items().forEach((m) => {
      const k = clef(m.titre) + '|' + (m.type || 'film');
      (par[k] = par[k] || []).push(m);
    });
    let n = 0;
    Object.values(par).forEach((groupe) => {
      if (groupe.length < 2) return;
      /* Le plus riche gagne : le plus de champs renseignés. */
      groupe.sort((a, b) => Object.keys(b).length - Object.keys(a).length);
      const garde = groupe[0];
      const patch = {};
      groupe.slice(1).forEach((autre) => {
        Object.keys(autre).forEach((c) => {
          if (c === 'id' || c === '_up') return;
          if (garde[c] == null || garde[c] === '') patch[c] = autre[c];
        });
        if (autre.status === 'vu') patch.status = 'vu';
        /* On force le favori au lieu de le basculer : si les deux
           copies étaient favorites, basculer le retirait. La clé de
           la copie supprimée est retirée aussi, sinon elle reste
           orpheline dans les favoris. */
        if (Store.isFav('media', autre.id)) {
          if (!Store.isFav('media', garde.id)) Store.toggleFav('media', garde.id);
          Store.toggleFav('media', autre.id);
        }
        Store.del('media', autre.id);
        n++;
      });
      if (Object.keys(patch).length) Store.put('media', garde.id, patch);
    });
    return n;
  }

  function filtered() {
    const p = prefs();
    let list = items();
    if (p.view === 'avoir') list = list.filter((m) => m.status !== 'vu');
    else if (p.view === 'vus') list = list.filter((m) => m.status === 'vu');
    else if (p.view === 'favoris') list = list.filter((m) => Store.isFav('media', m.id));
    if (p.type !== 'all') list = list.filter((m) => m.type === p.type);
    return list;
  }

  /* ============================================================
     Les plateformes

     Un lien de recherche par service : on tombe sur la fiche du
     titre, prêt à lancer. Ce sont des liens de recherche et non des
     liens directs, parce qu'aucune de ces plateformes ne publie
     d'adresse stable par titre sans contrat.
     ============================================================ */
  const PLATEFORMES = {
    netflix:   { nom: 'Netflix',     c1: '#E50914', c2: '#8B0009', url: (t) => 'https://www.netflix.com/search?q=' + encodeURIComponent(t) },
    prime:     { nom: 'Prime Video', c1: '#1FA2E1', c2: '#0B5C86', url: (t) => 'https://www.primevideo.com/search/ref=atv_nb_sr?phrase=' + encodeURIComponent(t) },
    disney:    { nom: 'Disney+',     c1: '#2B4B9B', c2: '#0F1B45', url: (t) => 'https://www.disneyplus.com/fr-fr/search?q=' + encodeURIComponent(t) },
    appletv:   { nom: 'Apple TV',    c1: '#3B3B3D', c2: '#101012', url: (t) => 'https://tv.apple.com/fr/search?term=' + encodeURIComponent(t) },
    canal:     { nom: 'Canal+',      c1: '#2B2B2B', c2: '#000000', url: (t) => 'https://www.canalplus.com/recherche/?q=' + encodeURIComponent(t) },
    maxi:      { nom: 'Max',         c1: '#0046FF', c2: '#001E6E', url: (t) => 'https://play.max.com/search?q=' + encodeURIComponent(t) },
    paramount: { nom: 'Paramount+',  c1: '#0064FF', c2: '#00286B', url: (t) => 'https://www.paramountplus.com/fr/search/?q=' + encodeURIComponent(t) },
    arte:      { nom: 'Arte',        c1: '#FF3C28', c2: '#8A1508', url: (t) => 'https://www.arte.tv/fr/search/?q=' + encodeURIComponent(t) },
    france:    { nom: 'france.tv',   c1: '#0A2E86', c2: '#04143C', url: (t) => 'https://www.france.tv/recherche/?q=' + encodeURIComponent(t) },
    youtube:   { nom: 'YouTube',     c1: '#FF0033', c2: '#8B0018', url: (t) => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(t + ' film complet') }
  };

  /* TMDB donne les fournisseurs par pays. On traduit ses noms vers
     nos identifiants ; ce qui ne correspond à rien est ignoré. */
  const CORRESPONDANCE = [
    [/netflix/i, 'netflix'], [/amazon|prime/i, 'prime'], [/disney/i, 'disney'],
    [/apple/i, 'appletv'], [/canal/i, 'canal'], [/hbo|max/i, 'maxi'],
    [/paramount/i, 'paramount'], [/arte/i, 'arte'], [/france/i, 'france'],
    [/youtube/i, 'youtube']
  ];
  const versId = (nom) => {
    for (const [re, id] of CORRESPONDANCE) if (re.test(nom)) return id;
    return null;
  };

  /* ============================================================
     Rendu
     ============================================================ */
  function mount(el) {
    root = el;
    const n = fusionnerDoublons();
    render();
    if (n) UI.toast(n + ' doublon' + (n > 1 ? 's fusionnés' : ' fusionné'));
    /* N5 : au plus une fois par semaine, en arrière-plan. */
    setTimeout(() => { verifierSaisons().catch(() => {}); }, 1200);
  }

  /* ============================================================
     La page : la liste d'abord

     En haut, ce qu'on cherche le plus souvent : sa liste, filtrée
     d'un toucher. La roue n'occupe plus le haut de l'écran : elle
     s'ouvre depuis un seul bouton, « On regarde quoi ? », dans une
     pop-up qui sait ne tirer que ce qui est sur tes plateformes.
     ============================================================ */
  function render() {
    if (!root) return;
    const p = prefs(), list = filtered();
    const mes = mesPlateformes();
    root.innerHTML = '<div class="wrap">' +
      enteteBlock() +
      '<div class="seg full" style="margin-top:16px" role="group" aria-label="Liste">' +
        [['avoir', 'À voir'], ['vus', 'Vus'], ['favoris', 'Favoris']].map((v) =>
          '<button data-view="' + v[0] + '" class="' + (p.view === v[0] ? 'on' : '') + '">' + v[1] + '</button>').join('') +
      '</div>' +
      '<div class="chips media-filtres">' +
        '<div class="seg compact" role="group" aria-label="Type">' +
        [['all', 'Tout'], ['film', 'Films'], ['serie', 'Séries']].map((v) =>
          '<button data-type="' + v[0] + '" class="' + (p.type === v[0] ? 'on' : '') + '">' + v[1] + '</button>').join('') +
        '</div>' +
        '<button class="chip media-plats" data-act="plats">' + Icon('tv', 15) +
          (mes.length ? 'Mes plateformes · ' + mes.length : 'Mes plateformes') + '</button>' +
      '</div>' +
      carrouselMien(list) +
      (list.length ? '<div class="section media-cta">' +
        '<button class="btn primary block lg" data-act="roue">' + Icon('dice', 19) + 'On regarde quoi ?</button>' +
        '<p class="act-sous">' + UI.esc(sousRoue()) + '</p></div>' : '') +
      carrouselIdees() +
      '</div>';
    bind();
    Imagerie.peupler(root);
  }

  /* ---------- Mes plateformes ----------
     Les services auxquels tu es abonné. Ils servent à la roue (ne
     tirer que ce que tu peux lancer ce soir) et à la fiche (tes
     plateformes passent en premier). Un titre dont on ne connaît pas
     encore les plateformes reste dans la roue : mieux vaut un titre
     à vérifier qu'une roue vide. */
  const mesPlateformes = () => (Store.get('mesPlateformes', []) || []).filter((id) => PLATEFORMES[id]);
  const filtrePlats = () => mesPlateformes().length > 0 && Store.get('mediaFiltrePlats', true) !== false;
  function surMesPlats(m) {
    const mes = mesPlateformes();
    const l = m.plateformes || [];
    return !l.length || l.some((id) => mes.indexOf(id) >= 0);
  }
  function pourLaRoue() {
    let l = filtered();
    if (filtrePlats()) l = l.filter(surMesPlats);
    return l;
  }
  function sousRoue() {
    const n = pourLaRoue().length;
    if (!n) return 'Rien dans cette liste sur tes plateformes.';
    return 'La roue choisit parmi ' + n + ' titre' + (n > 1 ? 's' : '') + (filtrePlats() ? ' sur tes plateformes' : '') + '.';
  }

  function ouvrirPlateformes() {
    const choisis = new Set(mesPlateformes());
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px;margin-bottom:4px">Mes plateformes</h2>' +
      '<p class="secdesc">Coche tes abonnements : la roue ne tirera que ce que tu peux regarder ce soir.</p>' +
      '<div class="media-platgrille">' + Object.keys(PLATEFORMES).map((id) => {
        const p = PLATEFORMES[id];
        return '<button class="media-platchoix' + (choisis.has(id) ? ' on' : '') + '" data-p="' + id + '" aria-pressed="' + choisis.has(id) + '"' +
          ' style="--g1:' + p.c1 + ';--g2:' + p.c2 + '"><b>' + UI.esc(p.nom) + '</b>' +
          '<span class="coche">' + Icon('check', 14) + '</span></button>';
      }).join('') + '</div>' +
      '<button class="btn primary block lg" style="margin-top:16px" data-ok>' + Icon('check', 17) + 'Enregistrer</button>' +
      '</div>', { onMount: (sh) => {
        sh.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => {
          const id = b.dataset.p;
          if (choisis.has(id)) choisis.delete(id); else choisis.add(id);
          b.classList.toggle('on', choisis.has(id));
          b.setAttribute('aria-pressed', String(choisis.has(id)));
          UI.haptic('select');
        });
        sh.querySelector('[data-ok]').onclick = () => {
          Store.set('mesPlateformes', Array.from(choisis));
          UI.closeSheet();
          UI.toast(choisis.size ? choisis.size + ' plateforme' + (choisis.size > 1 ? 's' : '') + ' enregistrée' + (choisis.size > 1 ? 's' : '') : 'Plateformes retirées');
          render();
        };
      } });
  }

  /* La roue, dans sa pop-up. Le filtre « sur mes plateformes » se
     retire d'un toucher, sans quitter la roue. */
  function ouvrirRoue() {
    const mes = mesPlateformes();
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px;margin-bottom:4px">On regarde quoi ?</h2>' +
      '<p class="secdesc" data-sous>' + UI.esc(sousRoue()) + '</p>' +
      (mes.length
        ? '<div class="chips"><button class="chip' + (filtrePlats() ? ' on' : '') + '" data-filtreplats aria-pressed="' + filtrePlats() + '">' +
          Icon('tv', 14) + 'Sur mes plateformes</button></div>'
        : '<button class="lien media-lienplats" data-act-plats>' + Icon('tv', 14) + 'Choisir mes plateformes</button>') +
      '<div data-roul style="margin-top:8px"></div></div>', { onMount: (sh) => {
        const r = Roulette.mount(sh.querySelector('[data-roul]'), {
          items: () => pourLaRoue().map((m) => Object.assign({}, m, { label: m.titre, icon: m.type === 'serie' ? 'tv' : 'film' })),
          weight: (m) => (Store.isFav('media', m.id) ? 80 : 50) + Reco.prefOf(m) * 20,
          cta: 'TOURNER',
          emptyText: 'Aucun titre à tirer ici',
          onResult: (m, box) => {
            box.innerHTML = grandeCarte(Store.find('media', m.id) || m);
            brancherCarte(box, Store.find('media', m.id) || m);
            Store.log('media', { id: m.id, label: m.titre });
          }
        });
        roul = r;
        const f = sh.querySelector('[data-filtreplats]');
        if (f) f.onclick = () => {
          Store.set('mediaFiltrePlats', !filtrePlats());
          f.classList.toggle('on', filtrePlats());
          f.setAttribute('aria-pressed', String(filtrePlats()));
          sh.querySelector('[data-sous]').textContent = sousRoue();
          UI.haptic('select');
          r.refresh();
          render();
        };
        const c = sh.querySelector('[data-act-plats]');
        if (c) c.onclick = ouvrirPlateformes;
      } });
  }

  function enteteBlock() {
    const n = items().length, vus = items().filter((m) => m.status === 'vu').length;
    return '<div class="section" style="padding:16px 0 0">' +
      '<div class="bandeau-media">' +
        '<div class="illu">' + (global.Vis ? Vis.html('popcorn') : Anime.art('coupe', 46)) + '</div>' +
        '<div class="grow">' +
          '<b>Films et séries</b>' +
          '<small>' + (n ? n + ' titre' + (n > 1 ? 's' : '') : 'Aucun titre pour l\'instant') + (vus ? ' · ' + vus + ' vu' + (vus > 1 ? 's' : '') : '') + '</small>' +
        '</div>' +
        '<button class="rond" data-act="add" aria-label="Ajouter des titres">' + Icon('plus', 20) + '</button>' +
      '</div></div>';
  }

  /* ---------- Le carrousel de mes titres ---------- */
  function carrouselMien(list) {
    if (!list.length) {
      const p = prefs();
      if (!items().length) {
        return '<div class="section">' + UI.empty('film', 'Ta liste est vide', 'Ajoute ce que tu veux voir : la roue choisira pour toi les soirs d\'hésitation.') +
          '<button class="btn primary block lg" data-act="add">' + Icon('plus', 17) + 'Ajouter des titres</button></div>';
      }
      const vide = { avoir: ['Tout est vu', 'Plus rien à voir dans ce filtre. Ajoute un titre, ou regarde « Pour toi ».'],
        vus: ['Aucun titre vu', 'Marque un titre « vu » depuis sa fiche : il apparaîtra ici.'],
        favoris: ['Aucun favori', 'Touche l\'étoile sur la fiche d\'un titre que tu as adoré.'] }[p.view] || ['Rien ici', ''];
      return '<div class="section">' + UI.empty('film', vide[0], vide[1]) + '</div>';
    }
    return '<div class="section"><div class="sechead"><h2 style="font-size:16px">Ma liste</h2>' +
      '<span>' + list.length + '</span></div>' +
      '<div class="carrousel">' + list.map((m) => carteAffiche(m)).join('') + '</div></div>';
  }

  /* Une carte d'affiche : image, dégradé, titre, badges. Le modèle
     des maquettes, en format portrait. */
  function carteAffiche(m) {
    const vu = m.status === 'vu';
    const fav = Store.isFav('media', m.id);
    const prog = progression(m);
    return '<button class="affiche" data-m="' + UI.attr(m.id) + '">' +
      visuel(m) +
      '<div class="voile"></div>' +
      (vu ? '<span class="marque vu">' + Icon('check', 13) + '</span>' : '') +
      (fav ? '<span class="marque fav"><span class="etoile on">' + Icon('star', 13) + '</span></span>' : '') +
      '<div class="txt">' +
        '<b>' + UI.esc(m.titre) + '</b>' +
        (m.nouvelleSaison
          ? '<small class="so-nouv">Saison ' + Number(m.nouvelleSaison) + ' disponible</small>'
          : '<small>' + UI.esc([m.annee, m.type === 'serie' ? 'Série' : 'Film'].filter(Boolean).join(' · ')) + '</small>') +
        (prog ? '<div class="jauge"><i style="width:' + prog.pct + '%"></i></div>' : '') +
      '</div>' +
    '</button>';
  }

  /* L'affiche : celle de TMDB quand on l'a. Sinon, plus d'affiche
     inventée par un générateur : une affiche typographique en verre,
     le titre en grand. Les anciennes affiches dessinées sont ignorées. */
  const vraieAffiche = (u) => u && !/pollinations|openverse/i.test(u);
  function afficheVerre(m) {
    return '<span class="afficheverre ' + (m.type === 'serie' ? 'serie' : 'film') + '">' +
      '<span class="av-ic">' + Icon(m.type === 'serie' ? 'tv' : 'film', 18) + '</span>' +
      '<b>' + UI.esc(m.titre) + '</b>' +
      (m.annee ? '<small>' + UI.esc(String(m.annee)) + '</small>' : '') + '</span>';
  }
  function visuel(m) {
    if (vraieAffiche(m.poster)) return '<img loading="lazy" src="' + UI.attr(m.poster) + '" alt="">';
    return afficheVerre(m);
  }

  /* ---------- Le carrousel des idées ---------- */
  function carrouselIdees() {
    const r = Store.all('mediaIdeas');
    if (!r.length) {
      return '<div class="section"><div class="panel" style="text-align:center">' +
        '<div style="margin-bottom:8px">' + Anime.art('eclair', 46) + '</div>' +
        '<b style="display:block;margin-bottom:6px">Des titres pour toi</b>' +
        '<p class="muted" style="font-size:13px;margin-bottom:12px">À partir de ce que tu as aimé, sans jamais reproposer ce que tu as déjà.</p>' +
        '<button class="btn soft" data-act="reco">' + Icon('sparkle', 17) + 'Me proposer</button>' +
        '</div></div>';
    }
    return '<div class="section"><div class="sechead"><h2 style="font-size:16px">Pour toi</h2>' +
      '<button data-act="reco">Régénérer</button></div>' +
      '<div class="carrousel">' + r.map((x) =>
        '<div class="affiche idee" data-idee="' + UI.attr(x.id) + '">' +
          visuel(x) +
          '<div class="voile"></div>' +
          '<div class="txt"><b>' + UI.esc(x.titre) + '</b>' +
          '<small>' + UI.esc(x.pourquoi || x.annee || '') + '</small></div>' +
          '<span class="ajout">' + Icon('plus', 15) + '</span>' +
        '</div>').join('') + '</div></div>';
  }

  const progression = (m) => {
    if (m.type !== 'serie' || !m.saisons) return null;
    const vues = (m.saisonsVues || []).length;
    return { vues: vues, total: m.saisons, pct: Math.round(vues / m.saisons * 100) };
  };

  /* ============================================================
     La fiche d'un titre
     ============================================================ */
  function grandeCarte(m) {
    const vu = m.status === 'vu';
    const fav = Store.isFav('media', m.id);
    const prog = progression(m);
    const plats = (m.plateformes || []).map((id) => PLATEFORMES[id]).filter(Boolean);

    /* L'affiche remplace l'aplat violet. Un film se reconnait a son
       affiche ; un degrade ne dit rien et, sur une pop-up, laissait
       une bande de couleur inutile au-dessus du titre. */
    return '<div class="result">' +
      afficheTete(m) +
      '<div class="rbody">' +
        badgesGenre(m) +
        (m.resume ? '<p class="muted" style="font-size:13.5px;line-height:1.5">' + UI.esc(m.resume) + '</p>' : '') +
        '<div class="rmeta">' +
          (m.duree ? '<span>' + UI.esc(m.duree) + '</span>' : '') +
          (prog ? '<span>' + prog.vues + ' / ' + prog.total + ' saisons</span>' : '') +
          (m.nouvelleSaison ? '<span class="so-nouv">Saison ' + Number(m.nouvelleSaison) + ' disponible</span>' : '') +
        '</div>' +
        (m.type === 'serie' ? blocSaisons(m) : '') +
        blocPlateformes(m, plats) +
        '<div class="ract">' +
          '<button class="btn primary grow lg" data-seen>' + Icon(vu ? 'refresh' : 'check', 17) +
            (vu ? 'Pas encore vu' : 'Marquer vu') + '</button>' +
          '<button class="btn lg" data-fav aria-label="Favori"><span class="etoile' + (fav ? ' on' : '') + '">' + Icon('star', 17) + '</span></button>' +
          '<button class="btn lg" data-cal aria-label="Planifier">' + Icon('calendar', 17) + '</button>' +
        '</div>' +
        (fav ? '<p class="muted" style="font-size:12px;margin-top:8px;text-align:center">Dans tes favoris</p>' : '') +
      '</div></div>';
  }

  /* ============================================================
     Le bandeau d'affiche

     L'affiche occupe toute la largeur, le titre se pose dessus sur
     un fondu sombre. Elle colle au bord haut de la pop-up : c'est
     ce liseré au-dessus du titre qui faisait tache.
     ============================================================ */
  function afficheTete(m) {
    return '<div class="mimg affiche-tete">' +
      visuel(m) +
      '<div class="ombre"></div>' +
      '<div class="dessus">' +
        '<div class="sur">' + (m.type === 'serie' ? 'Série' : 'Film') +
          (m.annee ? ' · ' + UI.esc(m.annee) : '') + '</div>' +
        '<div class="titreligne"><h3>' + UI.esc(m.titre) + '</h3>' +
        (m.note ? '<span class="valeur">' + String(m.note).replace('.', ',') + ' ★</span>' : '') +
        '</div></div></div>';
  }

  /* Les genres, en pastilles. Ils arrivent soit en une chaine
     (« Thriller, policier »), soit en liste selon la source. */
  function listeGenres(m) {
    const brut = m.genres || m.genre || '';
    const l = Array.isArray(brut) ? brut : String(brut).split(/[,;\/·]+/);
    return l.map((g) => String(g).trim()).filter(Boolean).slice(0, 4);
  }

  function badgesGenre(m) {
    const g = listeGenres(m);
    if (!g.length) return '';
    return '<div class="genres">' + g.map((x) =>
      '<span class="genre">' + UI.esc(x) + '</span>').join('') + '</div>';
  }

  /* Les saisons se cochent d'un appui. C'est le seul moyen simple
     de savoir où on en est dans une série de huit saisons. */
  function blocSaisons(m) {
    const vues = new Set(m.saisonsVues || []);
    let cases = '';
    for (let i = 1; i <= (m.saisons || 0); i++) {
      cases += '<button class="saison' + (vues.has(i) ? ' on' : '') + '" data-saison="' + i + '">' +
        (vues.has(i) ? Icon('check', 13) : '') + 'S' + i + '</button>';
    }
    return '<div class="blocsaisons">' +
      '<div class="row-between" style="margin-bottom:8px">' +
        '<b style="font-size:13px">Où j\'en suis</b>' +
        '<span class="row" style="gap:6px">' +
          '<button class="lien" data-nbsaisons="-1" aria-label="Une saison de moins">−</button>' +
          '<button class="lien" data-nbsaisons="1" aria-label="Une saison de plus">+</button>' +
          '<button class="lien" data-majsaisons>' + Icon('refresh', 13) + 'Vérifier</button>' +
        '</span>' +
      '</div>' +
      (cases ? '<div class="saisons">' + cases + '</div>'
        : '<p class="muted" style="font-size:12.5px">Nombre de saisons pas encore connu. Touche « Vérifier », ou ajoute-les avec « + ».</p>') +
    '</div>';
  }

  /* Sans information de disponibilité, on propose quand même les
     grandes plateformes : un appui lance la recherche du titre. */
  const PAR_DEFAUT = ['netflix', 'prime', 'canal', 'appletv', 'disney'];
  function blocPlateformes(m, plats) {
    const connues = plats.length > 0;
    const mes = mesPlateformes().map((id) => PLATEFORMES[id]);
    if (!connues) plats = mes.length ? mes : PAR_DEFAUT.map((id) => PLATEFORMES[id]);
    /* Tes plateformes d'abord, marquées : on sait tout de suite si
       le titre est inclus dans un de tes abonnements. */
    plats = plats.slice().sort((a, b) => (mes.indexOf(b) >= 0) - (mes.indexOf(a) >= 0));
    return '<div class="blocplats">' +
      '<b style="font-size:13px;display:block;margin-bottom:8px">' + (connues ? 'Où le voir' : 'Chercher sur') + '</b>' +
      '<div class="plats">' + plats.map((p) =>
        '<a class="plat' + (connues && mes.indexOf(p) >= 0 ? ' mien' : '') + '" href="' + UI.attr(p.url(m.titre)) + '" target="_blank" rel="noopener"' +
          ' style="--g1:' + p.c1 + ';--g2:' + p.c2 + '">' +
          (connues && mes.indexOf(p) >= 0 ? Icon('check', 13) : '') +
          '<b>' + UI.esc(p.nom) + '</b>' + Icon('external', 13) + '</a>').join('') + '</div>' +
      (m.acces ? '<p class="muted" style="font-size:12px;margin-top:8px">' + UI.esc(m.acces) + '</p>' : '') +
    '</div>';
  }

  function brancherCarte(box, m, rafraichir) {
    const q = (s) => box.querySelector(s);
    const maj = () => { render(); if (rafraichir) rafraichir(); };

    if (q('[data-seen]')) q('[data-seen]').onclick = async () => {
      /* On relit l'état en base : l'objet capturé au dessin de la
         carte peut être périmé (un premier clic l'a déjà changé). */
      const actuel = Store.find('media', m.id) || m;
      if (actuel.status === 'vu') {
        /* Le retour en arrière manquait : on ne pouvait plus
           dé-marquer un titre vu par erreur. */
        Store.put('media', m.id, { status: 'avoir', seenAt: null });
        m.status = 'avoir';
        UI.haptic('light');
        UI.toast('Remis dans « à voir »');
        maj();
        return;
      }
      Store.put('media', m.id, { status: 'vu', seenAt: Date.now() });
      m.status = 'vu';
      UI.haptic('success');
      if (global.Game) Game.award('media-vu', 8);
      maj();
      /* Oui / Non / Plus tard. Fermer la fenêtre ou répondre « Plus
         tard » n'apprend rien au moteur : seul un Oui ou un Non
         explicite compte. */
      const avis = await demanderAvis(actuel.titre);
      if (avis === 'oui' || avis === 'non') {
        Reco.learn(m, avis === 'oui');
        if (avis === 'oui' && !Store.isFav('media', m.id)) Store.toggleFav('media', m.id);
        maj();
      }
    };

    if (q('[data-fav]')) q('[data-fav]').onclick = () => {
      const on = Store.toggleFav('media', m.id);
      UI.haptic('toggle');
      UI.toast(on ? 'Ajouté aux favoris' : 'Retiré des favoris');
      maj();
    };

    /* `kind: 'media'` : un film à la maison n'impose aucune tenue
       (B1), même si le titre dit « Soirée ». */
    if (q('[data-cal]')) q('[data-cal]').onclick = () => Cal.add({
      title: 'Soirée cinéma : ' + m.titre,
      minutes: m.type === 'serie' ? 60 : 130, kind: 'media', sous: null, time: '20:30'
    });

    box.querySelectorAll('[data-saison]').forEach((b) => b.onclick = () => {
      const n = Number(b.dataset.saison);
      const vues = new Set(m.saisonsVues || []);
      if (vues.has(n)) vues.delete(n); else vues.add(n);
      const liste = Array.from(vues).sort((a, x) => a - x);
      const patchVu = { saisonsVues: liste };
      /* La nouvelle saison cochée n'est plus une nouveauté. */
      if (m.nouvelleSaison && vues.has(Number(m.nouvelleSaison))) { patchVu.nouvelleSaison = null; m.nouvelleSaison = null; }
      Store.put('media', m.id, patchVu);
      m.saisonsVues = liste;
      UI.haptic('select');
      /* Toutes les saisons cochées valent « vu ». */
      if (liste.length === m.saisons && m.status !== 'vu') Store.put('media', m.id, { status: 'vu', seenAt: Date.now() });
      maj();
    });

    box.querySelectorAll('[data-nbsaisons]').forEach((b) => b.onclick = () => {
      const n = Math.max(0, (m.saisons || 0) + Number(b.dataset.nbsaisons));
      const vues = (m.saisonsVues || []).filter((x) => x <= n);
      const patchNb = { saisons: n, saisonsVues: vues };
      if (m.nouvelleSaison && m.nouvelleSaison > n) patchNb.nouvelleSaison = null;
      Store.put('media', m.id, patchNb);
      UI.haptic('select');
      maj();
    });

    if (q('[data-majsaisons]')) q('[data-majsaisons]').onclick = async () => { await majSaisons(m.id); maj(); };
  }

  /* « Tu as aimé ? » avec trois réponses. Renvoie 'oui', 'non', ou
     null (Plus tard, ou fenêtre fermée). */
  function demanderAvis(titre) {
    return new Promise((resolve) => {
      let fini = false;
      /* Ouverte depuis la fiche d'un titre : on revient sur la fiche
         au lieu de tout fermer. */
      const repondre = (v) => {
        if (fini) return; fini = true;
        const sh = document.querySelector('#sheet');
        if (sh && sh.querySelector('[data-sheet-back]')) UI.backSheet(); else UI.closeSheet();
        resolve(v);
      };
      UI.openSheet(
        '<div class="mbody" style="padding-top:6px">' +
          '<h2 style="font-size:22px">Tu as aimé ?</h2>' +
          '<p class="mdesc">' + UI.esc(titre ? '« ' + titre + ' » : ta réponse' : 'Ta réponse') +
            ' sert directement aux prochaines propositions.</p>' +
          '<div class="btnrow" style="margin-top:22px">' +
            '<button class="btn primary grow" data-avis="oui">Oui</button>' +
            '<button class="btn grow" data-avis="non">Non</button>' +
          '</div>' +
          '<button class="btn ghost block" style="margin-top:8px" data-avis="plus-tard">Plus tard</button>' +
        '</div>',
        {
          onClose: () => { if (!fini) { fini = true; resolve(null); } },
          onMount: (sh) => sh.querySelectorAll('[data-avis]').forEach((b) => b.onclick = () => {
            const v = b.dataset.avis;
            repondre(v === 'plus-tard' ? null : v);
          })
        }
      );
    });
  }

  /* ============================================================
     Le nombre de saisons, tenu à jour

     Une série gagne des saisons. TMDB le sait tout de suite ; sans
     clé, on demande à l'IA, qui se trompe rarement sur une série
     connue mais qui peut avoir du retard. On le dit.
     ============================================================ */
  /* Le nombre de saisons, sans rien afficher : TMDB si on a la clé
     et l'identifiant, sinon l'IA si `ia`, sinon null. */
  async function lireSaisons(m, ia) {
    if (m.tmdb && tmdbKey()) {
      try {
        const r = await fetch(TMDB + '/tv/' + m.tmdb + '?api_key=' + encodeURIComponent(tmdbKey()) + '&language=fr-FR');
        if (r.ok) {
          const j = await r.json();
          if (j.number_of_seasons) return { n: j.number_of_seasons, suite: '' };
        }
      } catch (e) { /* réseau : on tente l'IA */ }
    }
    if (!ia || !AI.available()) return null;
    const res = await AI.json(
      'Combien de saisons de la série « ' + m.titre + ' » sont sorties à ce jour ? ' +
      'Donne le nombre de saisons diffusées, et la date de la dernière.',
      AI.T.obj({
        saisons: AI.T.int('Nombre total de saisons diffusées'),
        derniere: AI.T.str('Année de la dernière saison sortie'),
        suite: AI.T.str('Une saison de plus est-elle annoncée, et quand')
      }), { cache: false });
    const n = Number(res && res.saisons) || 0;
    return n > 0 ? { n: n, suite: (res && res.suite) || '' } : null;
  }

  /* Enregistre un nombre de saisons. Une saison de plus sur une série
     suivie (au moins une saison vue) pose `nouvelleSaison` : badge
     dans Films, carte de moment sur Aujourd'hui. Une série finie
     revient dans « À voir ». */
  function poserSaisons(m, lu, vue) {
    const ancien = Number(m.saisons) || 0;
    const patch = { saisons: lu.n, majSaisons: Date.now() };
    if (lu.suite) patch.suite = lu.suite;
    const suivie = (m.saisonsVues || []).length > 0;
    if (suivie && ancien > 0 && lu.n > ancien) {
      patch.nouvelleSaison = ancien + 1;
      patch.nouvelleSaisonVue = !!vue;
      if (m.status === 'vu') { patch.status = 'avoir'; patch.seenAt = null; }
    }
    Store.put('media', m.id, patch);
    return patch;
  }

  async function majSaisons(id) {
    const m = Store.find('media', id);
    if (!m) return;
    if (!(m.tmdb && tmdbKey()) && !AI.available()) {
      UI.toast('Vérification automatique indisponible : ajuste le nombre avec « + » et « − »');
      return;
    }
    UI.toast('Vérification…');
    try {
      const lu = await lireSaisons(m, true);
      if (!lu) { UI.toast('Nombre de saisons introuvable : ajuste-le avec « + » et « − »'); return; }
      const patch = poserSaisons(m, lu, true);
      const n = lu.n;
      UI.toast(patch.nouvelleSaison ? 'Saison ' + patch.nouvelleSaison + ' disponible'
        : n + ' saison' + (n > 1 ? 's' : '') + ' au total' + (lu.suite ? ' · ' + lu.suite : ''));
      render();
    } catch (e) {
      UI.echecIA(e, {
        titre: "Les saisons n'ont pas pu être mises à jour",
        repli: { nom: 'Ajuster à la main avec « + » et « − »', faire: () => {} }
      });
    }
  }

  /* N5 : les séries suivies, vérifiées une fois par semaine au plus,
     en silence. TMDB d'abord ; l'IA seulement pour quatre séries par
     passage ; sans l'un ni l'autre, rien (le bouton « Vérifier »
     reste là). */
  const SEMAINE = 7 * 86400e3;
  async function verifierSaisons() {
    if (Date.now() - (Number(Store.get('dernier.majSaisons', 0)) || 0) < SEMAINE) return 0;
    const suivies = items().filter((m) => m.type === 'serie' && (m.saisonsVues || []).length > 0 &&
      Date.now() - (m.majSaisons || 0) >= SEMAINE);
    if (!suivies.length) { Store.set('dernier.majSaisons', Date.now()); return 0; }
    if (!tmdbKey() && !AI.available()) return 0;
    Store.set('dernier.majSaisons', Date.now());
    let ia = 4, nouvelles = 0;
    for (const m of suivies) {
      const viaTmdb = !!(m.tmdb && tmdbKey());
      if (!viaTmdb && ia <= 0) continue;
      if (!viaTmdb) ia--;
      try {
        const lu = await lireSaisons(m, true);
        if (lu && poserSaisons(m, lu, false).nouvelleSaison) nouvelles++;
      } catch (e) { /* une série à la fois : l'échec de l'une n'arrête pas les autres */ }
    }
    if (nouvelles && root && root.isConnected) render();
    return nouvelles;
  }

  /* ============================================================
     Ajouter, plusieurs d'affilée

     Le panneau ne se ferme plus après chaque ajout : on tape une
     fois, on ajoute cinq titres, on ferme quand on a fini. Chaque
     ligne dit si le titre est déjà dans les listes.
     ============================================================ */
  function addFlow() {
    let resultats = [];

    UI.openSheet(
      '<div class="mbody" style="padding-top:6px;min-height:min(72vh,640px)">' +
        '<h2 style="font-size:22px;margin-bottom:2px">Ajouter des titres</h2>' +
        '<p class="muted" style="font-size:13px;margin-bottom:12px">Le panneau reste ouvert : ajoute-en autant que tu veux.</p>' +
        '<div class="recherchecollee"><label class="search" style="box-shadow:var(--sh-inset)">' + Icon('search', 17) +
        '<input data-q placeholder="Chercher" autocomplete="off"></label></div>' +
        '<div data-res style="margin-top:14px"></div>' +
        '<button class="btn primary block lg" style="margin-top:14px" data-fini>Terminé</button>' +
      '</div>',
      { onMount: (sh) => {
          const q = sh.querySelector('[data-q]'), out = sh.querySelector('[data-res]');
          setTimeout(() => q.focus(), 260);
          sh.querySelector('[data-fini]').onclick = () => { UI.closeSheet(); render(); };

          const dessiner = () => {
            out.innerHTML = '<div class="list">' + resultats.map((r, i) => {
              const dedans = dejaLa(r.titre, r.type);
              return '<button class="rowitem" data-i="' + i + '"' + (dedans ? ' data-dedans="1"' : '') + '>' +
                '<span class="thumb" style="width:38px;height:56px;border-radius:8px">' +
                  (vraieAffiche(r.poster) ? '<img src="' + UI.attr(r.poster) + '" alt="">' : Icon(r.type === 'serie' ? 'tv' : 'film', 17)) +
                '</span>' +
                '<span class="tx"><b>' + UI.esc(r.titre) + '</b><small>' +
                  UI.esc([r.annee, r.type === 'serie' ? 'Série' : 'Film', r.note ? r.note + '/10' : ''].filter(Boolean).join(' · ')) +
                '</small></span>' +
                (dedans
                  ? '<span class="rt pastille-ok">' + Icon('check', 14) + 'Déjà</span>'
                  : '<span class="rt plusrond" data-add="' + i + '" role="button" aria-label="Ajouter">' +
                    Icon('plus', 16) + '</span>') +
              '</button>';
            }).join('') + '</div>';

            /* Le titre ouvre l'aperçu, le « + » ajoute. On ne veut
               plus qu'un doigt posé sur une ligne engage quoi que
               ce soit sans qu'on ait vu de quoi il s'agit. */
            const pose = (r) => { ajouter(Object.assign({ status: 'avoir' }, r), true); UI.haptic('success'); dessiner(); };

            out.querySelectorAll('[data-add]').forEach((b) => b.onclick = (e) => {
              e.stopPropagation();
              pose(resultats[+b.dataset.add]);
            });
            out.querySelectorAll('[data-i]').forEach((b) => b.onclick = (e) => {
              if (e.target.closest('[data-add]')) return;
              const r = resultats[+b.dataset.i];
              apercu(r, { ajouter: () => { pose(r); } });
            });
          };

          /* Jeton de requête : la réponse d'une ancienne frappe ne
             doit pas écraser celle d'une frappe plus récente. */
          let jeton = 0;
          q.oninput = UI.debounce(async () => {
            const v = q.value.trim();
            const moi = ++jeton;
            if (v.length < 2) { resultats = []; out.innerHTML = ''; return; }
            out.innerHTML = UI.thinking('Recherche…');
            const trouves = tmdbKey() ? await tmdbSearch(v) : await aiSearch(v);
            if (moi !== jeton || !out.isConnected) return;
            resultats = trouves;
            if (!resultats.length) {
              const echec = trouves.echec && trouves.echec !== 'ABORT';
              out.innerHTML = (echec
                ? '<p class="muted" style="font-size:13px;margin-bottom:10px">' +
                  UI.esc(trouves.echec === 'NO_KEY'
                    ? "La recherche automatique n'est pas disponible. Tu peux ajouter le titre tel que tu l'as tapé."
                    : "La recherche n'a pas abouti (" + AI.humanError(trouves.echec).replace(/\.$/, '') +
                      "). Tu peux ajouter le titre tel que tu l'as tapé.") + '</p>'
                : '<p class="muted" style="font-size:13px;margin-bottom:10px">Aucun résultat pour « ' + UI.esc(v) + ' ».</p>') +
                '<button class="btn block" data-manuel>' + Icon('plus', 16) +
                'Ajouter « ' + UI.esc(v) + ' » quand même</button>';
              out.querySelector('[data-manuel]').onclick = () => {
                ajouter({ titre: v, type: 'film', status: 'avoir' }, true);
                q.value = ''; resultats = []; out.innerHTML = '';
              };
              return;
            }
            dessiner();
            /* Les premiers résultats d'abord : on remonte en haut de la
               liste au lieu d'atterrir sur les derniers. */
            const enHaut = () => {
              for (let e = out; e && e !== document.documentElement; e = e.parentElement) {
                if (e.scrollHeight > e.clientHeight + 2) e.scrollTop = 0;
              }
            };
            enHaut(); requestAnimationFrame(enHaut); setTimeout(enHaut, 120);
          }, 380);
        } }
    );
  }

  function ajouter(r, silencieux) {
    const m = Store.add('media', r);
    if (!silencieux) UI.toast(r.titre + ' ajouté');
    if (global.Game) Game.award('media-ajout', 3);
    /* On complète en arrière-plan : saisons et plateformes. */
    completer(m.id);
    return m;
  }

  /* Après l'ajout, on va chercher ce qui manque sans faire attendre. */
  async function completer(id) {
    const m = Store.find('media', id);
    if (!m) return;
    try {
      if (m.tmdb && tmdbKey()) {
        const chemin = m.type === 'serie' ? '/tv/' : '/movie/';
        const r = await fetch(TMDB + chemin + m.tmdb + '?api_key=' + encodeURIComponent(tmdbKey()) +
          '&language=fr-FR&append_to_response=watch/providers');
        if (r.ok) {
          const j = await r.json();
          const patch = {};
          if (j.number_of_seasons) patch.saisons = j.number_of_seasons;
          if (j.runtime) patch.duree = j.runtime + ' min';
          if (j.genres && j.genres.length) patch.genre = j.genres.map((g) => g.name).join(', ');
          const fr = ((j['watch/providers'] || {}).results || {}).FR || {};
          const ids = [];
          ['flatrate', 'free', 'rent', 'buy'].forEach((k) => {
            (fr[k] || []).forEach((p) => { const id2 = versId(p.provider_name); if (id2 && ids.indexOf(id2) < 0) ids.push(id2); });
          });
          if (ids.length) patch.plateformes = ids.slice(0, 5);
          if (fr.flatrate && fr.flatrate.length) patch.acces = 'Compris dans l\'abonnement';
          else if (fr.rent || fr.buy) patch.acces = 'À louer ou à acheter';
          if (Object.keys(patch).length) { Store.put('media', id, patch); render(); }
          return;
        }
      }
      if (!AI.available()) return;
      const res = await AI.json(
        'Pour « ' + m.titre + ' » (' + (m.type === 'serie' ? 'série' : 'film') + (m.annee ? ', ' + m.annee : '') + ') : ' +
        'sur quelles plateformes peut-on le voir en France aujourd\'hui, et est-ce compris dans l\'abonnement, à louer, ou gratuit ?' +
        (m.type === 'serie' ? ' Donne aussi le nombre total de saisons diffusées.' : ''),
        AI.T.obj({
          plateformes: AI.T.arr(AI.T.enu(Object.keys(PLATEFORMES), ''), 'Les plateformes françaises où il est disponible'),
          acces: AI.T.str('Compris dans l abonnement, a louer, a acheter, ou gratuit'),
          saisons: AI.T.int('Nombre de saisons diffusees, 0 pour un film'),
          genre: AI.T.str('Genres principaux'),
          duree: AI.T.str('Duree d un episode ou du film')
        }), { ttl: 7 * 86400e3 });
      const patch = { acces: res.acces || '', genre: m.genre || res.genre, duree: m.duree || res.duree };
      if (res.plateformes && res.plateformes.length) patch.plateformes = res.plateformes.slice(0, 5);
      if (m.type === 'serie' && res.saisons) patch.saisons = res.saisons;
      Store.put('media', id, patch);
      render();
    } catch (e) { /* silencieux : ce n'est qu'un complement */ }
  }

  async function tmdbSearch(q) {
    try {
      const r = await fetch(TMDB + '/search/multi?api_key=' + encodeURIComponent(tmdbKey()) + '&language=fr-FR&query=' + encodeURIComponent(q));
      if (!r.ok) return [];
      const j = await r.json();
      return (j.results || []).filter((x) => x.media_type === 'movie' || x.media_type === 'tv').slice(0, 12).map((x) => ({
        titre: x.title || x.name,
        type: x.media_type === 'tv' ? 'serie' : 'film',
        annee: (x.release_date || x.first_air_date || '').slice(0, 4),
        note: x.vote_average ? Math.round(x.vote_average * 10) / 10 : null,
        resume: x.overview || '',
        poster: x.poster_path ? IMG + x.poster_path : null,
        tmdb: x.id
      }));
    } catch (e) { return []; }
  }

  /* Renvoie la liste des résultats. En cas d'échec de l'IA, la
     liste porte `echec` (le code), pour que l'écran dise que la
     recherche a échoué au lieu de laisser croire qu'il n'y a rien. */
  async function aiSearch(q) {
    if (!AI.available()) { const r = []; r.echec = 'NO_KEY'; return r; }
    try {
      const res = await AI.json(
        'Films et séries correspondant à « ' + q + ' ». Titres réels uniquement, huit maximum.',
        AI.T.obj({ resultats: AI.T.arr(AI.T.obj({
          titre: AI.T.str(''), type: AI.T.enu(['film', 'serie'], ''), annee: AI.T.str(''),
          genre: AI.T.str(''), duree: AI.T.str('Duree ou nombre de saisons'),
          note: AI.T.num('Note sur 10'), saisons: AI.T.int('Nombre de saisons, 0 pour un film'),
          resume: AI.T.str('Deux phrases')
        })) }), { ttl: 30 * 86400e3 });
      return ((res && res.resultats) || []).map((r) => { if (!r.saisons) delete r.saisons; return r; });
    } catch (e) { const r = []; r.echec = String((e && e.message) || 'UPSTREAM'); return r; }
  }

  /* ============================================================
     Les idées
     ============================================================ */
  async function reco() {
    if (!AI.available()) {
      return UI.echecIA('NO_KEY', {
        titre: "Les idées de films ne sont pas disponibles",
        repli: { nom: 'Ajouter un titre moi-même', faire: addFlow }
      });
    }
    const all = items();
    const aimes = all.filter((m) => Store.isFav('media', m.id)).map((m) => m.titre);
    const vus = all.filter((m) => m.status === 'vu').map((m) => m.titre);
    const connus = all.map((m) => m.titre);
    const rejetes = Store.history('dislike', 40).map((h) => h.payload.label).filter(Boolean);

    UI.openSheet('<div class="mbody">' + UI.thinking('Je cherche…') + '</div>');
    try {
      const res = await AI.json(
        "Recommande des films et séries à quelqu'un dont voici les goûts.\n\n" +
        (aimes.length ? 'A adoré : ' + aimes.join(', ') + '\n' : '') +
        (vus.length ? 'Déjà vu : ' + vus.join(', ') + '\n' : '') +
        (rejetes.length ? "N'a pas aimé : " + rejetes.join(', ') + '\n' : '') +
        (connus.length ? 'Ne propose AUCUN titre de cette liste : ' + connus.join(', ') + '\n\n' : '\n') +
        'Dix propositions, moitié films moitié séries, varie les époques et les pays. ' +
        "Réponds en français.",
        AI.T.obj({ propositions: AI.T.arr(AI.T.obj({
          titre: AI.T.str(''), type: AI.T.enu(['film', 'serie'], ''), annee: AI.T.str(''),
          genres: AI.T.arr(AI.T.str(''), 'Un a trois genres, en francais : comedie, thriller, drame...'),
          resume: AI.T.str('Le pitch en deux phrases, sans divulgacher la fin'),
          duree: AI.T.str('Duree du film, ou nombre de saisons'),
          pourquoi: AI.T.str('Le lien avec ses gouts, une ligne')
        })) }), { cache: false, temperature: 1 });

      Store.all('mediaIdeas').forEach((x) => Store.del('mediaIdeas', x.id));
      const bas = new Set(connus.map(clef));
      const gardees = (res.propositions || []).filter((p) => !bas.has(clef(p.titre)));
      gardees.forEach((p) => Store.add('mediaIdeas', p));
      UI.closeSheet();
      render();

      /* Les affiches arrivaient seulement APRES l'ajout a la liste :
         le carrousel des suggestions n'affichait donc que des
         lettres. On va les chercher tout de suite, en tache de
         fond, et le carrousel se remplit tout seul. */
      affichesDesIdees();
    } catch (e) {
      UI.closeSheet();
      UI.echecIA(e, {
        titre: "Pas d'idées de films pour le moment", reessayer: () => reco(),
        repli: { nom: 'Ajouter un titre moi-même', faire: addFlow }
      });
    }
  }

  /* Va chercher l'affiche de chaque suggestion. TMDB quand la cle
     est renseignee, sinon une image fabriquee : jamais une lettre. */
  async function affichesDesIdees() {
    const idees = Store.all('mediaIdeas').filter((x) => !vraieAffiche(x.poster));
    if (!tmdbKey()) return;
    for (const x of idees) {
      let url = null;
      if (tmdbKey()) {
        try {
          const r = await fetch(TMDB + '/search/' + (x.type === 'serie' ? 'tv' : 'movie') +
            '?api_key=' + encodeURIComponent(tmdbKey()) +
            '&language=fr-FR&query=' + encodeURIComponent(x.titre));
          if (r.ok) {
            const j = await r.json();
            const t = (j.results || [])[0];
            if (t && t.poster_path) url = IMG + t.poster_path;
          }
        } catch (e) { /* on passe a l'image fabriquee */ }
      }
      if (url) Store.put('mediaIdeas', x.id, { poster: url });
    }
    if (idees.length && root) render();
  }

  async function accepterIdee(id) {
    const i = Store.find('mediaIdeas', id);
    if (!i) return;
    if (dejaLa(i.titre, i.type)) { UI.toast('Déjà dans tes listes'); Store.del('mediaIdeas', id); render(); return; }
    let extra = {};
    if (tmdbKey()) { const trouve = await tmdbSearch(i.titre); if (trouve[0]) extra = trouve[0]; }
    ajouter(Object.assign({ status: 'avoir', resume: i.pourquoi }, i, extra, { titre: i.titre }));
    Store.del('mediaIdeas', id);
    UI.haptic('success');
    UI.toast(i.titre + ' ajouté');
    render();
  }

  /* ============================================================
     L'aperçu avant d'ajouter

     Toucher une suggestion l'ajoutait droit aux favoris. On ne
     pouvait donc rien regarder sans l'accepter, ce qui est
     exactement l'inverse de ce qu'on veut faire devant une liste
     de titres qu'on ne connaît pas.

     Le doigt ouvre maintenant une fiche : l'affiche en grand, le
     genre en pastilles, le résumé, et la raison pour laquelle le
     titre est proposé. L'ajout se fait sur un bouton, et nulle
     part ailleurs.
     ============================================================ */
  function apercu(x, opts) {
    opts = opts || {};
    const dedans = dejaLa(x.titre, x.type);
    UI.openSheet(
      afficheTete(x) +
      '<div class="mbody" style="padding-top:14px">' +
        badgesGenre(x) +
        (x.resume ? '<p style="font-size:14px;line-height:1.55">' + UI.esc(x.resume) + '</p>' : '') +
        (x.pourquoi ? '<div class="rwhy" style="margin-top:12px"><b>Pourquoi toi ? </b>' +
          UI.esc(x.pourquoi) + '</div>' : '') +
        (x.duree ? '<p class="aide">' + UI.esc(x.duree) + '</p>' : '') +
        '<div class="btnrow" style="margin-top:16px">' +
          (dedans
            ? '<button class="btn block lg" disabled>Déjà dans tes listes</button>'
            : '<button class="btn primary grow lg" data-ok>' + Icon('plus', 17) + 'Ajouter à ma liste</button>') +
          (opts.rejet ? '<button class="btn lg" data-non aria-label="Pas pour moi">' +
            Icon('close', 17) + '</button>' : '') +
        '</div>' +
      '</div>',
      { onMount: (sh) => {
          const ok = sh.querySelector('[data-ok]');
          if (ok) ok.onclick = () => { UI.closeSheet(); if (opts.ajouter) opts.ajouter(); };
          const non = sh.querySelector('[data-non]');
          if (non) non.onclick = () => { UI.closeSheet(); if (opts.refuser) opts.refuser(); };
        } }
    );
  }

  /* Une suggestion : on la regarde d'abord, on décide ensuite. */
  async function apercuIdee(id) {
    const i = Store.find('mediaIdeas', id);
    if (!i) return;
    /* Le résumé et l'affiche manquent souvent : la reco ne renvoie
       qu'une raison. On complète à la volée avant d'afficher. */
    let x = i;
    if (!i.resume && tmdbKey()) {
      const t = await tmdbSearch(i.titre);
      if (t[0]) x = Object.assign({}, t[0], i, { poster: i.poster || t[0].poster, resume: i.resume || t[0].resume });
    }
    apercu(x, {
      rejet: true,
      ajouter: () => accepterIdee(id),
      refuser: () => {
        Store.log('dislike', { label: i.titre });
        Store.del('mediaIdeas', id);
        UI.toast('Noté, on ne te le repropose pas');
        render();
      }
    });
  }

  /* ============================================================
     Interactions
     ============================================================ */
  function bind() {
    root.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => { setPrefs({ view: b.dataset.view }); render(); });
    root.querySelectorAll('[data-type]').forEach((b) => b.onclick = () => { setPrefs({ type: b.dataset.type }); render(); });
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => ({ add: addFlow, reco: reco, roue: ouvrirRoue, plats: ouvrirPlateformes })[b.dataset.act]());
    root.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => ouvrir(b.dataset.m));
    /* Le corps de la carte ouvre l'aperçu ; seul le bouton « + »
       ajoute sans passer par la case fiche. */
    root.querySelectorAll('[data-idee]').forEach((b) => b.onclick = (e) => {
      if (e.target.closest('.ajout')) return;
      apercuIdee(b.dataset.idee);
    });
    root.querySelectorAll('[data-idee] .ajout').forEach((b) => b.onclick = (e) => {
      e.stopPropagation();
      accepterIdee(b.parentNode.dataset.idee);
    });
  }

  function ouvrir(id) {
    const m0 = Store.find('media', id);
    if (!m0) return;
    /* Ouvrir la fiche, c'est avoir vu la nouvelle : la carte de
       moment s'efface, le badge reste jusqu'à la saison cochée. */
    if (m0.nouvelleSaison && !m0.nouvelleSaisonVue) Store.put('media', id, { nouvelleSaisonVue: true });
    const fiche = (m) => '<div class="fichemedia">' +
      grandeCarte(m).replace('<div class="result">', '<div class="result plein">') + '</div>' +
      '<div class="mbody retirerzone">' +
        '<button class="btn ghost block danger-txt" data-del>' + Icon('trash', 16) + 'Retirer de mes listes</button>' +
      '</div>';
    UI.openSheet(fiche(m0), { onMount: (sh) => {
      /* La fiche se redessine sur place : cocher une saison, ajouter
         un favori ou recevoir les plateformes se voit tout de suite. */
      const rafraichir = () => {
        const m = Store.find('media', id), zone = sh.querySelector('.fichemedia');
        if (!m || !zone || !zone.isConnected) return;
        zone.innerHTML = grandeCarte(m).replace('<div class="result">', '<div class="result plein">');
        brancherCarte(zone, m, rafraichir);
      };
      /* Toujours depuis la base, jamais depuis l'objet de départ :
         au retour sur la fiche, onMount est rejoué. */
      rafraichir();
      sh.querySelector('[data-del]').onclick = () => {
        Store.del('media', id); UI.closeSheet(); UI.haptic('warning'); render();
      };
      /* Un titre ajouté sans saisons ni plateformes (réseau coupé,
         pas d'IA à ce moment-là) est complété à l'ouverture, au plus
         une fois par jour. */
      const manque = !(m0.plateformes || []).length || (m0.type === 'serie' && !m0.saisons);
      if (manque && Date.now() - (m0.essaiComplet || 0) > 86400e3) {
        Store.put('media', id, { essaiComplet: Date.now() });
        completer(id).then(rafraichir);
      }
    } });
  }

  /* ============================================================
     Ce que les autres univers lisent (v14)
     ============================================================ */
  /* Ouvre Films, puis la fiche, comme la loupe. */
  function allerPuis(id) {
    if (global.App && App.go) App.go('#/sortir/films');
    setTimeout(() => { try { ouvrir(id); } catch (e) { console.error(e); } }, 160);
  }

  /* La durée en minutes, d'après « 2 h 10 », « 130 min » ou « 45 min
     par épisode ». */
  function minutesDe(m) {
    const t = String(m.duree || '');
    const h = /(\d+)\s*h\s*(\d{1,2})?/i.exec(t);
    if (h) return Number(h[1]) * 60 + (Number(h[2]) || 0);
    const mn = /(\d{2,3})\s*min/i.exec(t);
    if (mn) return Number(mn[1]);
    return m.type === 'serie' ? 50 : 120;
  }

  /* C17 : un titre de « Ma liste » pour ce soir, sur une de mes
     plateformes. Une saison nouvelle ou une série en cours d'abord,
     puis les favoris. Le même titre toute la journée. */
  function pourCeSoir() {
    try {
      const mes = mesPlateformes();
      let l = items().filter((m) => m.status !== 'vu');
      if (mes.length) l = l.filter(surMesPlats);
      if (!l.length) return null;
      const enCours = (m) => m.type === 'serie' && (m.saisonsVues || []).length > 0 &&
        (!m.saisons || m.saisonsVues.length < m.saisons);
      const graine = UI.day.today().split('-').reduce((a, x) => a + Number(x), 0);
      const score = (m, i) => (m.nouvelleSaison ? 40 : 0) + (enCours(m) ? 30 : 0) +
        (Store.isFav('media', m.id) ? 20 : 0) +
        ((m.plateformes || []).some((id) => mes.indexOf(id) >= 0) ? 10 : 0) + ((i + graine) % 7);
      const m = l.map((x, i) => ({ x: x, s: score(x, i) })).sort((a, b) => b.s - a.s)[0].x;
      const plats = m.plateformes || [];
      return {
        id: m.id, titre: m.titre, type: m.type === 'serie' ? 'serie' : 'film',
        plateforme: plats.find((id) => mes.indexOf(id) >= 0) || plats[0] || null,
        minutes: minutesDe(m)
      };
    } catch (e) { return null; }
  }

  /* N5 : la carte de moment « Nouvelle saison », tant que la fiche
     n'a pas été ouverte. */
  function moment() {
    try {
      const m = items().find((x) => x.type === 'serie' && x.nouvelleSaison && !x.nouvelleSaisonVue);
      if (!m) return null;
      const plat = (m.plateformes || []).map((id) => PLATEFORMES[id]).filter(Boolean)[0];
      return {
        id: 'saison:' + m.id + ':' + m.nouvelleSaison,
        prio: 30, icon: 'tv',
        sur: 'Nouvelle saison',
        titre: m.titre,
        sous: 'Saison ' + m.nouvelleSaison + ' disponible' + (plat ? ' sur ' + plat.nom : ''),
        go: '#/sortir/films',
        act: { label: 'Voir la série', fn: () => allerPuis(m.id) }
      };
    } catch (e) { return null; }
  }

  /* N6 : les titres en favori, pour « Mes favoris » de Moi. */
  function favoris() {
    try {
      return items().filter((m) => Store.isFav('media', m.id)).map((m) => ({
        type: 'media', id: m.id, nom: m.titre,
        sous: [m.type === 'serie' ? 'Série' : 'Film', m.annee].filter(Boolean).join(' · '),
        icon: m.type === 'serie' ? 'tv' : 'film',
        ouvrir: () => allerPuis(m.id)
      }));
    } catch (e) { return []; }
  }

  App.register('media', { mount: mount });
  /* ouvrir(id) : la fiche d'un film ou d'une série (recherche globale). */
  global.Media = { mount, ouvrir, PLATEFORMES, pourCeSoir, moment, favoris, verifierSaisons };
})(window);
