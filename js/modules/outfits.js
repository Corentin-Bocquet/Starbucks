/* ============================================================
   EVER : Penderie et tenues

   Reprise du projet Outfit, avec ce qui lui manquait : un vrai
   stockage des photos et la couche IA.

   Le geste quotidien tient en une phrase : j'ouvre, l'app regarde
   la météo et me donne UNE de mes tenues enregistrées. Si elle ne
   me plait pas, j'en demande une autre ; si je la porte, je le dis.
   ============================================================ */
(function (global) {
  'use strict';

  let root = null, ctx = null, view = 'jour';
  /* Le choix de la tenue du jour est en cours (appel IA). Le jeton
     écarte la réponse d'une demande dépassée par une plus récente. */
  let enAttente = false, jetonJour = 0;

  const garments = () => Store.all('garments');
  const outfits  = () => Store.all('outfits');
  const bySlot   = (slot) => garments().filter((g) => g.slot === slot);

  /* ============================================================
     Le modèle d'une tenue (v2)

     Une tenue porte plusieurs moods (Old money ET Soirée) et une ou
     plusieurs saisons. `mood` reste égal à `moods[0]` : un appareil
     resté sur l'ancienne version ne lit que lui.

     Les lectures passent toujours par moodsDe et saisonsDe, qui
     tolèrent les anciens objets, les valeurs inconnues et les
     doublons. Une tenue sans saison vaut pour toutes.
     ============================================================ */
  const SAISON_IDS = ['printemps', 'ete', 'automne', 'hiver'];
  const moodIds = () => SEED.MOODS.map((m) => m.id);

  function moodsDe(o) {
    const ok = moodIds();
    const l = (Array.isArray(o && o.moods) ? o.moods : [])
      .filter((m, i, a) => ok.indexOf(m) >= 0 && a.indexOf(m) === i);
    /* Un ancien appareil ne change que `mood` : s'il n'est plus dans
       la liste, c'est la modification la plus récente. */
    if (o && ok.indexOf(o.mood) >= 0 && l.indexOf(o.mood) < 0) l.unshift(o.mood);
    return l.length ? l : ['chill'];
  }

  function saisonsDe(o) {
    const l = Array.isArray(o && o.saisons) ? o.saisons : [];
    const ok = SAISON_IDS.filter((s) => l.indexOf(s) >= 0);
    return ok.length ? ok : SAISON_IDS.slice();
  }
  const toutesSaisons = (l) => l.length === SAISON_IDS.length;

  /* La chaleur d'une pièce, de 1 (un t-shirt) à 5 (une doudoune).
     Les pièces en texte des idées de l'IA n'ont pas de fiche : on
     la devine d'après leur nom. */
  const MOTS_CHAUD = /laine|manteau|doudoune|parka|flanelle|cachemire|velours|col roul|bonnet|[ée]charpe|gants?\b|boots|bottes|polaire|caban|moufle/i;
  const MOTS_LEGER = /\blin\b|short|bermuda|sandale|tong|d[ée]bardeur|espadrille|maillot|claquette|seersucker/i;
  function chaleurPiece(p) {
    if (p && typeof p === 'object' && Number(p.chaleur)) return Number(p.chaleur);
    const nom = typeof p === 'string' ? p : (p && p.nom) || '';
    return MOTS_CHAUD.test(nom) ? 4.5 : (MOTS_LEGER.test(nom) ? 1.2 : null);
  }
  const moyenne = (l) => l.length ? l.reduce((a, b) => a + b, 0) / l.length : null;
  const slotDe = (p) => typeof p === 'string' ? devinerSlot(p) : ((p && p.slot) || devinerSlot(p && p.nom));

  /* Les saisons qu'on peut proposer pour une tenue, d'après ses
     pièces : celles que toutes les pièces renseignées ont en commun,
     sinon la chaleur moyenne. */
  function saisonsSuggerees(pieces) {
    const l = (pieces || []).filter(Boolean);
    const listes = l.filter((p) => typeof p === 'object')
      .map((g) => SAISON_IDS.filter((s) => (g.saisons || []).indexOf(s) >= 0))
      .filter((x) => x.length && x.length < SAISON_IDS.length);
    if (listes.length) {
      const commun = SAISON_IDS.filter((s) => listes.every((x) => x.indexOf(s) >= 0));
      if (commun.length) return commun;
    }
    const ch = moyenne(l.map(chaleurPiece).filter((v) => v != null));
    if (ch == null) return SAISON_IDS.slice();
    if (ch >= 3.6) return ['automne', 'hiver'];
    if (ch <= 1.8) return ['printemps', 'ete'];
    return SAISON_IDS.slice();
  }

  /* Une seule fois par compte : chaque tenue reçoit ses moods, ses
     saisons et son compteur de ports. Le drapeau est synchronisé,
     les autres appareils ne refont donc pas la migration ; les
     lectures tolérantes couvrent les objets arrivés entre-temps. */
  function migrer() {
    if (Number(Store.get('outfitsSchema', 1)) >= 2) return;
    const hist = Store.history('tenue', 800);
    outfits().forEach((o) => {
      const patch = {};
      const ms = moodsDe(o);
      if (!Array.isArray(o.moods) || !o.moods.length) patch.moods = ms;
      if (o.mood !== ms[0]) patch.mood = ms[0];
      if (!Array.isArray(o.saisons) || !o.saisons.length) patch.saisons = saisonsSuggerees(piecesDe(o));
      const portes = hist.filter((h) => h.payload && h.payload.id === o.id);
      if (o.nbPorte == null) patch.nbPorte = portes.length;
      if (o.porteLe == null) patch.porteLe = portes.length ? portes[0].at : null;
      if (o.favori == null) patch.favori = false;
      if (Object.keys(patch).length) Store.put('outfits', o.id, patch);
    });
    Store.set('outfitsSchema', 2);
  }

  /* Deux segments dans Style : Tenues (la tenue du jour, puis Mes
     tenues) et Penderie. Le segment vient de la route. */
  function mount(el, rest) {
    root = el;
    view = rest && rest[0] === 'penderie' ? 'penderie' : 'jour';
    ctx = {
      place: Ctx.place(), weather: null, season: UI.day.season(),
      slot: UI.day.slot(), hour: new Date().getHours(),
      weekend: [0, 6].indexOf(new Date().getDay()) >= 0,
      date: UI.day.today(), budget: Store.get('budget', 2)
    };
    migrer();
    enAttente = false;
    render();
    preparerLeJour(el);

    /* Rattrapage discret : sur un appareil qui vient de se connecter,
       les images n'existent qu'en ligne. On les redescend en fond, et
       on envoie celles qui ne sont encore que sur cet appareil. Les
       photos portées des tenues suivent le même chemin. */
    if (global.Cloud && Cloud.ready()) {
      [['garments', garments()], ['outfits', outfits()]].forEach((c) => {
        if (!c[1].some((r) => (r.photoUrl && !r.photo) || (r.photo && !r.photoUrl))) return;
        Photos.sync(c[0], 'photo', 'garments').then((r) => {
          if ((r.down || r.up) && root === el && el.isConnected) render();
        }).catch(() => {});
      });
    }
  }

  /* La météo d'abord, la tenue ensuite. Sans cela, la tenue du jour
     était calculée pour 16 degrés et sans pluie, puis figée pour la
     journée. On attend la météo trois secondes au plus ; si elle
     arrive plus tard, on recompose tant que l'utilisateur n'a rien
     touché. */
  async function preparerLeJour(el) {
    const snap = Ctx.snapshot().catch(() => null);
    const tout = Promise.all([snap, chargerHeures().catch(() => null)]);
    const premier = await Promise.race([tout, new Promise((r) => setTimeout(() => r(null), 3000))]);
    if (root !== el || !el.isConnected) return;
    if (premier && premier[0]) ctx = premier[0];
    render();
    choisirLeJour();
    if (premier) return;
    const full = await tout;
    if (root !== el || !el.isConnected) return;
    if (full[0]) ctx = full[0];
    render();
    if ((full[0] && full[0].weather) || full[1]) choisirLeJour();
  }

  /* ============================================================
     La météo heure par heure

     Le relevé de l'instant ne suffit pas : 13 degrés à dix heures,
     6 degrés et la pluie à dix-sept heures, et la tenue choisie le
     matin ne tient plus le soir. On lit les heures qui restent dans
     la journée (Open-Meteo, sans clé), gardées sur l'appareil 45
     minutes. Sans réseau, la dernière lecture du jour sert encore ;
     sans aucune, on s'en tient au relevé de l'instant.
     ============================================================ */
  const CODES_NEIGE = [71, 73, 75, 77, 85, 86];
  const cleHeures = (p) => '_wxh:' + p.lat.toFixed(2) + ',' + p.lon.toFixed(2);

  function heuresEnCache() {
    try {
      const c = Store.get(cleHeures(Ctx.place()), null);
      return c && c.day === UI.day.today() && Array.isArray(c.rows) && Date.now() - c.at < 6 * 3600e3 ? c : null;
    } catch (e) { return null; }
  }

  async function chargerHeures() {
    if (!Store.get('useWeather', true)) return null;
    const p = Ctx.place();
    const c = heuresEnCache();
    if (c && Date.now() - c.at < 45 * 60e3) return c;
    const base = (global.EVER_CONFIG && EVER_CONFIG.weatherApi) || 'https://api.open-meteo.com/v1/forecast';
    try {
      const r = await fetch(base + '?latitude=' + p.lat + '&longitude=' + p.lon +
        '&hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code&timezone=auto&forecast_days=1');
      if (!r.ok) throw new Error('météo');
      const h = (await r.json()).hourly || {};
      if (!Array.isArray(h.time)) throw new Error('météo');
      const day = UI.day.today();
      const col = (k, i) => Array.isArray(h[k]) && h[k][i] != null ? Math.round(h[k][i]) : null;
      const rows = [];
      h.time.forEach((t, i) => {
        if (String(t).slice(0, 10) !== day || col('temperature_2m', i) == null) return;
        rows.push([Number(String(t).slice(11, 13)), col('temperature_2m', i), col('apparent_temperature', i),
          col('precipitation_probability', i), col('weather_code', i)]);
      });
      if (!rows.length) throw new Error('météo');
      const v = { at: Date.now(), day: day, rows: rows };
      Store.set(cleHeures(p), v);
      return v;
    } catch (e) { return c; }
  }

  /* Le reste de la journée, de l'heure en cours à 22 h : la
     température maintenant, la plus basse et la plus haute avec leur
     heure, le ressenti le plus bas, la première heure de pluie. */
  function journee() {
    const c = heuresEnCache();
    if (!c) return null;
    const hNow = new Date().getHours();
    const l = c.rows.filter((r) => r[0] >= hNow && r[0] <= 22);
    if (l.length < 2) return null;
    let min = l[0], max = l[0];
    l.forEach((r) => { if (r[1] < min[1]) min = r; if (r[1] > max[1]) max = r; });
    const pl = l.find((r) => (r[3] != null && r[3] >= 50) || (r[4] != null && r[4] >= 51));
    return {
      heure: hNow, now: l[0][1], min: min[1], minH: min[0], max: max[1], maxH: max[0],
      appMin: Math.min.apply(null, l.map((r) => r[2] != null ? r[2] : r[1])),
      pluieH: pl ? pl[0] : null, neige: !!(pl && CODES_NEIGE.indexOf(pl[4]) >= 0)
    };
  }
  const moment = (h) => h >= 18 ? 'ce soir' : (h >= 12 ? 'cet après-midi' : 'ce matin');

  /* Ce qui, dans la météo, change la tenue : la température par
     tranches de trois degrés et le ciel, réduit à ce qui s'habille
     (sec, pluie, neige), pluie annoncée plus tard comprise. Nuageux
     ou clair ne change rien à la tenue : avant, ce seul passage
     relançait l'IA et les cartes changeaient sous les yeux. */
  const pluvieux = (wx) => !!wx && (['pluie', 'orage', 'neige'].indexOf(wx.kind) >= 0 ||
    (wx.rainProb != null && wx.rainProb >= 60));
  const cielJour = (c) => !c.pluie ? 'sec'
    : ((c.wx && c.wx.kind === 'neige') || (c.jr && c.jr.neige) ? 'neige' : 'pluie');
  function empreinteMeteo(c) {
    if (!c.wx || c.wx.temp == null) return 'sans';
    return (Math.floor(c.wx.temp / 3) * 3) + '|' + cielJour(c);
  }
  /* La météo du cache vaut-elle encore ? Même ciel, moins de trois
     degrés d'écart avec la température qui a servi, et la même
     fraîcheur du soir à trois degrés près : un degré de plus à la
     frontière d'une tranche ne recompose rien. Un choix fait avant
     l'arrivée des heures est refait une fois qu'on les a. Lit aussi
     l'ancienne empreinte « tranche|ciel|p ou s ». */
  function memeMeteo(jour, c) {
    const wx = c.wx;
    if (!wx || wx.temp == null) return true;           /* rien de mieux à proposer */
    if (!jour.meteo || jour.meteo === 'sans') return false;
    const bits = String(jour.meteo).split('|');
    let temp = jour.temp, ciel = bits[1];
    if (bits.length === 3) {                            /* ancienne empreinte */
      ciel = bits[2] === 'p' ? (bits[1] === 'neige' ? 'neige' : 'pluie') : 'sec';
      if (temp == null) temp = Number(bits[0]) * 3;
    }
    if (temp == null) temp = Number(bits[0]) + 1;
    if (c.jr && jour.bas == null) return false;
    if (c.jr && Math.abs(jour.bas - c.bas) >= 3) return false;
    return ciel === cielJour(c) && Math.abs(wx.temp - temp) < 3;
  }

  /* La sous-navigation de Style : le segment Tenues (la tenue du
     jour, puis Mes tenues) et le segment Penderie. */
  function render() {
    if (!root || !root.isConnected) return;
    const penderie = view === 'penderie';
    root.innerHTML = '<div class="wrap">' +
      (penderie ? wardrobeView()
        : dayView() + outfitsView()) +
      '</div>';
    bind();
    Photos.hydrate(root);
    if (global.App && App.syncSegment) App.syncSegment('style', penderie ? 'penderie' : 'tenues');
  }

  /* ============================================================
     Pour aujourd'hui

     UNE tenue, tirée de MES tenues enregistrées : l'app ne compose
     plus à la volée avec des pièces de la penderie. Elle est
     choisie après la météo, d'abord par un score local (saison,
     chaleur, pluie, mood, récence, favori), puis l'IA départage les
     huit meilleures. Si l'IA se tait ou se trompe, le score local
     décide seul.

     Composer depuis la penderie reste possible, en action
     secondaire : « Proposer une combinaison » ouvre l'éditeur avec
     des pièces déjà choisies.
     ============================================================ */
  function dayView() {
    const wx = ctx && ctx.weather;
    return '<div class="section tj">' +
      '<div class="secbar"><h2>Pour aujourd\'hui</h2>' + (wx ? pastilleMeteo(wx) : '') + '</div>' +
      corpsJour() +
      '</div>';
  }

  const attente = () => '<div class="panel tj-attente" data-attente>' + UI.thinking('Je choisis parmi tes tenues…') + '</div>';

  function corpsJour() {
    if (!outfits().some((o) => piecesDe(o).length)) return etatVide();
    if (enAttente) return attente();
    /* Sans choix du jour et avec l'IA, on attend son avis plutôt que
       d'afficher une tenue qui changerait sous les yeux. */
    const h = heroJour(!AI.available());
    if (!h) return attente();
    return rangeeMoods(h) + carteHero(h) +
      '<div class="tj-plus"><button class="btn sm" data-act="proposer">' + Icon('dice', 15) +
        'Proposer une combinaison</button></div>';
  }

  /* Aucune tenue enregistrée : une seule action, et la tenue de la
     météo en attendant, pour que l'écran serve dès le premier jour. */
  function etatVide() {
    const n = garments().length;
    const actions = n >= 3
      ? '<button class="btn primary grow" data-act="proposer">' + Icon('dice', 16) + 'Proposer une combinaison</button>' +
        '<button class="btn grow" data-act="nouvelle">' + Icon('plus', 16) + 'Composer</button>'
      : '<button class="btn primary grow" data-act="addGarment">' + Icon('camera', 16) + 'Ajouter mes vêtements</button>' +
        (n ? '<button class="btn grow" data-act="nouvelle">' + Icon('plus', 16) + 'Composer</button>' : '');
    return '<div class="panel tj-vide">' +
      '<span class="tj-vide-ic">' + Icon('shirt', 24) + '</span>' +
      '<b>Enregistre ta première tenue</b>' +
      '<p>Chaque matin, EVER choisira parmi tes tenues celle qui va avec la météo et ton mood.</p>' +
      '<div class="tj-act">' + actions + '</div>' +
      '<button class="btn sm ghost" data-act="idees">' + Icon('sparkle', 15) + 'Idées de tenues (IA)</button>' +
      '</div>' +
      (n < 3 ? tenueDeBase(ctx && ctx.weather, n ? ceQuiManque() : null) : '');
  }

  /* La tenue héros : son visuel, ses moods, son nom, et pourquoi
     elle aujourd'hui, en une ligne. */
  function carteHero(h) {
    const o = h.o, ms = moodsDe(o);
    const m0 = SEED.MOODS.find((x) => x.id === ms[0]) || SEED.MOODS[0];
    const t = TEINTES_MOOD[ms[0]] || TEINTES_MOOD.chill;
    return '<div class="tj-hero" role="button" tabindex="0" data-outfit="' + UI.attr(o.id) + '"' +
        ' style="--g1:' + t[0] + ';--g2:' + t[1] + '" aria-label="' + UI.attr('Voir la tenue ' + (o.nom || m0.nom)) + '">' +
        '<span class="tj-vis">' + visuelTenue(o) + '</span>' +
        '<span class="tj-tx">' +
          '<span class="tsur">' + Icon(m0.icon, 12) + '<span>' + UI.esc(surtitre(o)) + '</span></span>' +
          '<b>' + UI.esc(o.nom || m0.nom) + '</b>' +
          '<span class="tj-pq"><i>Pourquoi</i>' + UI.esc(h.pourquoi) + '</span>' +
        '</span>' +
        (h.porte ? '<span class="tj-badge">' + Icon('check', 13) + 'Portée aujourd\'hui</span>' : '') +
        (o.favori ? '<span class="tj-fav" aria-label="Favorite">' + Icon('star', 14) + '</span>' : '') +
      '</div>' +
      '<div class="tj-act">' + (h.porte
        ? '<button class="btn grow lg" data-act="changer">' + Icon('refresh', 17) + 'Changer de tenue</button>'
        : '<button class="btn primary grow lg" data-act="porter">' + Icon('check', 17) + 'Je la porte</button>' +
          '<button class="btn grow lg" data-act="autre"' + (h.n < 2 ? ' disabled' : '') + '>' +
            Icon('refresh', 17) + 'Une autre</button>') +
      '</div>';
  }

  /* Le mood du jour, en puces : « Tous » et les moods où j'ai au
     moins une tenue. Toucher une puce refait le choix. */
  function rangeeMoods(h) {
    const presents = SEED.MOODS.filter((m) => outfits().some((o) => moodsDe(o).indexOf(m.id) >= 0));
    if (presents.length < 2) return '';
    const actuel = h.c.mood || '';
    return '<div class="chips tj-moods" role="radiogroup" aria-label="Mood du jour">' +
      '<button class="chip' + (!actuel ? ' on' : '') + '" role="radio" aria-checked="' + !actuel + '" data-moodjour="">Tous</button>' +
      presents.map((m) =>
        '<button class="chip' + (actuel === m.id ? ' on' : '') + '" role="radio" aria-checked="' + (actuel === m.id) + '" data-moodjour="' + m.id + '">' +
          Icon(m.icon, 14) + UI.esc(m.nom) + '</button>').join('') +
      '</div>';
  }

  /* Trois pièces ne suffisent pas si ce sont trois hauts : il faut
     de quoi faire une tenue. On dit ce qui manque. */
  function ceQuiManque() {
    const manque = [['haut', 'un haut'], ['bas', 'un bas'], ['chaussures', 'des chaussures']]
      .filter((x) => !bySlot(x[0]).length).map((x) => x[1]);
    if (!manque.length) return 'Tes pièces ne vont pas encore ensemble : ajoute un bas ou des chaussures pour composer une tenue.';
    const liste = manque.length > 1 ? manque.slice(0, -1).join(', ') + ' et ' + manque[manque.length - 1] : manque[0];
    return 'Ajoute ' + liste + ' à ta penderie, et EVER composera avec ce que tu as vraiment.';
  }

  /* ============================================================
     La tenue de base

     Une penderie vide affichait « Ta penderie est vide » et rien
     d'autre : l'onglet ne servait à rien le premier jour. On
     propose maintenant, toujours, une tenue qui colle à la météo,
     tirée de règles simples. Aucune IA, aucun réseau requis : elle
     s'affiche même hors ligne. Les vêtements ajoutés prennent le
     relais dès qu'il y en a trois.
     ============================================================ */
  function piecesDuTemps(wx) {
    const t = wx ? wx.temp : ({ hiver: 4, automne: 12, printemps: 15, ete: 25 })[UI.day.season()] || 15;
    const pluie = !!wx && (pluvieux(wx) || /pluie|averse|orage|bruine|neige/i.test(wx.text || ''));
    let p;
    if (t < 8)       p = { haut: 'Pull en laine', bas: 'Jean brut', manteau: 'Manteau chaud', chaussures: 'Boots en cuir' };
    else if (t < 15) p = { haut: 'Pull fin ou sweat', bas: 'Chino', manteau: 'Veste ou trench', chaussures: 'Baskets en cuir' };
    else if (t < 22) p = { haut: 'T-shirt ou chemise', bas: 'Chino ou jean', manteau: 'Surchemise pour le soir', chaussures: 'Baskets' };
    else             p = { haut: 'T-shirt léger ou lin', bas: 'Short ou pantalon en lin', manteau: null, chaussures: 'Sneakers en toile' };
    if (pluie) { p.manteau = 'Imperméable'; p.chaussures = 'Boots imperméables'; }
    return { t: t, pluie: pluie, p: p };
  }

  function tenueDeBase(wx, manque) {
    const r = piecesDuTemps(wx);
    const slots = [['haut', 'Haut'], ['bas', 'Bas'], ['manteau', 'Veste'], ['chaussures', 'Chaussures']]
      .filter((x) => r.p[x[0]]);
    const conseil = r.pluie ? (wx && wx.kind === 'neige' ? 'Il va neiger : couvre-toi.' : 'Il va pleuvoir : couvre-toi.')
      : r.t < 8 ? 'Il fait froid : superpose.'
      : r.t < 15 ? 'Frais : une couche en plus.'
      : r.t < 22 ? 'Doux : léger, avec une veste le soir.' : 'Chaud : matières légères.';
    return '<div class="tj-base">' +
      '<h3 class="tj-soustitre">En attendant, la tenue de la météo</h3>' +
      '<p class="muted" style="font-size:13px;margin:0 0 12px">' + UI.esc(conseil) + '</p>' +
      '<div class="tenuebase">' + slots.map((x) =>
        '<div class="piece"><span class="pv">' + Vis.vetement(r.p[x[0]], { slot: x[0] === 'manteau' ? 'veste' : x[0] }) + '</span>' +
        '<small>' + x[1] + '</small><b>' + UI.esc(r.p[x[0]]) + '</b></div>').join('') + '</div>' +
      '<p class="muted" style="font-size:12px;margin-top:10px" data-manque>' +
        UI.esc(manque || 'Ajoute trois vêtements en photo, puis enregistre tes tenues : EVER choisira parmi elles.') + '</p>' +
      '</div>';
  }

  /* La météo tient dans une pastille de verre, à droite du titre :
     la tenue héros et ses deux boutons restent au-dessus de la
     ligne de flottaison. */
  function pastilleMeteo(wx) {
    return '<span class="tj-meteo" aria-label="' + UI.attr('Météo à ' + ((ctx && ctx.place && ctx.place.name) || 'ta ville') + ' : ' +
        wx.temp + ' degrés, ' + String(wx.text || '').toLowerCase() + ', ressenti ' + wx.feels + ' degrés') + '">' +
      Icon(wx.icon, 16) + '<b>' + wx.temp + '°</b><span>ressenti ' + wx.feels + '°</span></span>';
  }

  /* ============================================================
     L'image d'une tenue

     Une mosaique de quatre bouts de vetements ne donne pas envie de
     cliquer : on voit un patchwork, pas une tenue. Une carte doit
     montrer UNE image, celle de la tenue portee.

     Trois niveaux, du meilleur au dernier recours :
       1. l'apercu genere avec le visage de Corentin, s'il existe ;
       2. sinon une image de la tenue sur un mannequin, dessinee a
          partir de la liste des pieces. Gratuite, sans cle, stable
          dans le temps : la meme tenue rend toujours la meme image ;
       3. sinon seulement, la photo d'une piece.
     ============================================================ */
  function resumePieces(t) {
    const p = (t.pieces || []).map((g) => (typeof g === 'string' ? g : g.nom)).filter(Boolean);
    return p.slice(0, 5).join(', ');
  }

  /* ============================================================
     L'image d'une tenue

     Plus aucune image dessinée par l'IA. Deux cas seulement :
       1. la photo que tu as prise de toi dans la tenue ;
       2. sinon, une mosaïque de mini-cartes : les pièces qui la
          composent (quatre au plus), chacune avec sa photo ou le
          visuel de sa catégorie.
     ============================================================ */
  const SLOT_VIS = { haut: 'haut', bas: 'bas', chaussures: 'chaussures', veste: 'veste',
    accessoire: 'accessoires', sousvetement: 'sous-vetement', chaussettes: 'chaussettes' };

  const piecesDe = (t) => (t.items && t.items.length
    ? t.items.map((id) => garments().find((g) => g.id === id)).filter(Boolean)
    : (t.pieces || [])).filter(Boolean);

  /* ============================================================
     La laverie

     Chaque pièce est propre ou au sale. « Je la porte » compte un
     port pour chacune des pièces de la tenue ; au bout du nombre de
     ports de sa catégorie (un pour un haut, trois pour un bas,
     jamais pour des chaussures), elle part au sale. « Lessive
     faite » remet tout au propre. La tenue du jour écarte les tenues
     dont une pièce est au sale, et le dit.
     ============================================================ */
  const SEUILS_DEFAUT = { haut: 1, bas: 3, veste: 0, chaussures: 0, accessoire: 0, sousvetement: 1, chaussettes: 1 };
  function seuils() {
    const s = Object.assign({}, SEUILS_DEFAUT, Store.get('lessiveSeuils', null) || {});
    Object.keys(s).forEach((k) => { s[k] = Math.max(0, Math.min(20, Math.round(Number(s[k]) || 0))); });
    return s;
  }
  const seuilDe = (g) => seuils()[g && g.slot] || 0;
  const estSale = (g) => !!(g && typeof g === 'object' && g.sale);
  const texteports = (n) => n + ' port' + (n > 1 ? 's' : '') + ' depuis la lessive';
  const maj1 = (t) => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  const salesDe = (o) => piecesDe(o).filter(estSale);
  const garmentsSales = () => garments().filter(estSale);

  /* ============================================================
     Les pièces dormantes (N10)

     Une pièce dort quand elle n'a pas été portée depuis 60 jours :
     ni dans une tenue notée « Je la porte » (journal `tenue`, date
     `porteLe` des tenues), ni depuis la dernière lessive (`ports`).
     Une pièce jamais portée dort à partir de 60 jours dans la
     penderie. Les sous-vêtements et les chaussettes ne comptent pas :
     « ressortir ces chaussettes » ne dirait rien.

     La penderie les montre sous un filtre ; la tenue du jour donne
     un petit coup de pouce (+8) à une tenue qui en contient une, et
     le dit dans son pourquoi.
     ============================================================ */
  const JOURS_DORMANTE = 60, BONUS_DORMANTE = 8;
  const SANS_DORMANCE = ['sousvetement', 'chaussettes'];

  /* Le dernier port connu de chaque pièce, en une passe. */
  function derniersPorts() {
    const m = new Map();
    const noter = (id, t) => { if (id && t && (!m.has(id) || m.get(id) < t)) m.set(id, t); };
    outfits().forEach((o) => { if (o.porteLe) (o.items || []).forEach((id) => noter(id, o.porteLe)); });
    Store.history('tenue', 800).forEach((h) => {
      if (h && h.payload) (h.payload.items || []).forEach((id) => noter(id, h.at));
    });
    return m;
  }

  /* L'état de sommeil de chaque pièce : { g, dernier, jours, jamais }. */
  function sommeilPieces(now) {
    now = now || Date.now();
    const ports = derniersPorts();
    /* Sans aucun « Je la porte » noté, tout dormirait : on ne dit rien. */
    if (!ports.size && !garments().some((g) => g && (Number(g.ports) > 0 || estSale(g)))) return [];
    return garments().filter((g) => g && SANS_DORMANCE.indexOf(g.slot) < 0 && !estSale(g) && !(Number(g.ports) > 0))
      .map((g) => {
        const dernier = ports.get(g.id) || null;
        const ref = dernier || g._at || null;
        return { g: g, dernier: dernier, jamais: !dernier, jours: ref ? Math.floor((now - ref) / 864e5) : null };
      })
      .filter((x) => x.jours == null || x.jours >= JOURS_DORMANTE)
      .sort((a, b) => (b.jours == null ? 1e9 : b.jours) - (a.jours == null ? 1e9 : a.jours));
  }
  const dormantesIds = (now) => { try { return new Set(sommeilPieces(now).map((x) => x.g.id)); } catch (e) { return new Set(); } };

  /* La pièce qui dort le plus dans une tenue, ou null. */
  function piecesDormantesDe(o, c) {
    const set = (c && c.dormantes) || dormantesIds();
    if (!set.size) return null;
    const l = piecesDe(o).filter((g) => typeof g === 'object' && set.has(g.id));
    if (!l.length) return null;
    const ports = derniersPorts();
    const g = l.slice().sort((a, b) => (ports.get(a.id) || a._at || 0) - (ports.get(b.id) || b._at || 0))[0];
    return { g: g, jamais: !ports.get(g.id) };
  }

  /* L'empreinte d'une tenue : ses vêtements, triés, ou à défaut ses
     pièces inventées. Deux tenues de même empreinte sont la même
     tenue, quel que soit leur nom. */
  function signature(t) {
    if (t.items && t.items.length) return 'i:' + t.items.slice().sort().join(',');
    const p = (t.pieces || []).map((x) => String(typeof x === 'string' ? x : (x && x.nom) || '').trim().toLowerCase())
      .filter(Boolean).sort();
    return p.length ? 'p:' + p.join('|') : '';
  }
  function tenueIdentique(t) {
    const s = signature(t);
    return s ? outfits().find((o) => signature(o) === s) || null : null;
  }
  function nomLibre(base) {
    const pris = new Set(outfits().map((o) => String(o.nom || '').trim().toLowerCase()));
    let n = outfits().length + 1;
    while (pris.has((base + ' ' + n).toLowerCase())) n++;
    return base + ' ' + n;
  }

  const court = (n) => { const x = String(n || '').trim(); return x.length > 22 ? x.slice(0, 21) + '…' : x; };

  /* Le visuel d'une pièce sans photo : la pièce exacte de la banque
     (un sweat à capuche, des derbies, un trench), pas l'image de sa
     catégorie. Le même partout : mosaïque, fiche, éditeur, penderie,
     idées de l'IA et tenue de la météo. */
  const visuelPiece = (g, classe) => typeof g === 'string'
    ? Vis.vetement(g, { slot: devinerSlot(g), classe: classe })
    : Vis.vetement(g, { slot: g.slot || devinerSlot(g.nom), classe: classe });

  function miniPiece(g) {
    const nom = typeof g === 'string' ? g : g.nom;
    const aPhoto = typeof g !== 'string' && (g.photo || g.photoUrl);
    return '<span class="mini' + (estSale(g) ? ' sale' : '') + '">' +
      '<span class="mvis' + (aPhoto ? ' photo' : '') + '">' +
        (aPhoto ? Photos.img(g, 'photo') : visuelPiece(g)) + '</span>' +
      '<small>' + UI.esc(court(nom)) + '</small></span>';
  }

  function mosaique(pieces) {
    const l = (pieces || []).filter(Boolean).slice(0, 4);
    if (!l.length) return '<span class="mosaique n0">' + Vis.html('tenue') + '</span>';
    return '<span class="mosaique n' + l.length + '">' + l.map(miniPiece).join('') + '</span>';
  }

  /* Le détail d'une tenue : toutes ses pièces en grandes cartes, en
     carrousel. Les mini-cartes ne servent qu'à présenter la tenue. */
  function cartePieceTenue(g) {
    const nom = typeof g === 'string' ? g : g.nom;
    const slot = typeof g === 'string' ? devinerSlot(g) : (g.slot || devinerSlot(g.nom));
    const aPhoto = typeof g !== 'string' && (g.photo || g.photoUrl);
    const sale = estSale(g);
    return '<div class="pcarte' + (sale ? ' sale' : '') + '">' +
      '<span class="pvis' + (aPhoto ? ' photo' : '') + '">' +
        (aPhoto ? Photos.img(g, 'photo') : visuelPiece(g)) + '</span>' +
      (sale ? '<span class="lv-pastille">Au sale</span>' : '') +
      '<span class="ptx"><small>' + UI.esc(slotName(slot)) + '</small><b>' + UI.esc(nom) + '</b></span>' +
    '</div>';
  }
  function carrouselPieces(pieces) {
    const l = (pieces || []).filter(Boolean);
    if (!l.length) return '<p class="muted">Aucune pièce dans cette tenue.</p>';
    return '<div class="pcarrousel">' + l.map(cartePieceTenue).join('') + '</div>';
  }

  function visuelTenue(t) {
    if (t.photo || t.photoUrl) return '<span class="tphoto">' + Photos.img(t, 'photo') + '</span>';
    return mosaique(piecesDe(t));
  }

  /* La carte d'une tenue, partout la même : le visuel en haut, le
     texte en bas, jamais l'un sur l'autre. Le surtitre donne tous
     ses moods : « Old money · Soirée ». */
  const surtitre = (o) => moodsDe(o).map(moodName).join(' · ');
  const NOMS_SAISON = { printemps: 'Printemps', ete: 'Été', automne: 'Automne', hiver: 'Hiver' };
  const texteSaisons = (l) => toutesSaisons(l) ? 'Toutes saisons' : l.map((s) => NOMS_SAISON[s]).join(' · ');

  function carteT(o, attrs, extra) {
    const ms = moodsDe(o);
    const m = SEED.MOODS.find((x) => x.id === ms[0]) || SEED.MOODS[0];
    const teinte = TEINTES_MOOD[ms[0]] || TEINTES_MOOD.chill;
    const n = piecesDe(o).length;
    return '<div class="tcarte" role="button" tabindex="0" ' + attrs + ' style="--g1:' + teinte[0] + ';--g2:' + teinte[1] + '">' +
      '<span class="tvis">' + visuelTenue(o) + '</span>' +
      '<span class="ttx">' +
        '<span class="tsur">' + Icon(m.icon, 12) + '<span>' + UI.esc(surtitre(o)) + '</span></span>' +
        '<b>' + UI.esc(o.nom || m.nom) + '</b>' +
        '<small>' + n + ' pièce' + (n > 1 ? 's' : '') + ' · ' + UI.esc(texteSaisons(saisonsDe(o))) + '</small>' +
      '</span>' + (o.favori ? '<span class="tj-fav" aria-label="Favorite">' + Icon('star', 13) + '</span>' : '') + (extra || '') +
    '</div>';
  }

  /* ============================================================
     Le choix de la tenue du jour

     1. Le contexte : la saison, la météo (ressenti, pluie), le mood
        du jour (la puce touchée, sinon l'agenda).
     2. Un score local pour chaque tenue enregistrée. Une tenue hors
        saison est écartée tant qu'il reste une autre candidate.
     3. Un seul appel à l'IA sur les huit meilleures, avec la liste
        exacte des identifiants permis. Une réponse hors liste, une
        erreur ou un silence : le score local décide.

     Le résultat du jour est gardé dans `tenuesJour` (v: 2) : l'ordre
     des candidates, celle qu'on montre, et celle qu'on porte.
     ============================================================ */
  const CACHE_V = 2;
  const NOMS_SAISON_ADJ = { printemps: 'de printemps', ete: 'd\'été', automne: 'd\'automne', hiver: 'd\'hiver' };

  /* Des mots de l'agenda qui disent comment s'habiller. */
  const MOTS_AGENDA = [
    ['soiree', /d[îi]ner|soir[ée]e|anniv|f[êe]te|\bbar\b|concert|resto|vernissage|cocktail/i],
    ['classe', /entretien|r[ée]union|client|pr[ée]sentation|mariage|c[ée]r[ée]monie|rendez-vous pro/i],
    ['sport', /sport|salle|muscu|foot|running|course|yoga|padel|tennis|natation|piscine|v[ée]lo/i]
  ];
  /* v14 : le type de la sortie passe avant les mots du titre. Une
     « Soirée cinéma : Dune » posée par Films (`kind: 'media'`) se
     regarde sur le canapé : elle n'impose aucun mood. Un dîner au
     Bistrot posé par Idées (`sous: 'restaurant'`) appelle une tenue
     de soirée même si son titre ne dit que « Le Bistrot ». Les mots
     du titre ne servent plus qu'aux événements sans type (Google,
     anciens événements). */
  const SOUS_MOOD = {
    soiree: ['restaurant', 'bar', 'apero', 'concert', 'vernissage', 'brunch', 'theatre', 'spectacle', 'festival'],
    sport: ['sport', 'tennis', 'randonnee', 'velo', 'piscine', 'golf', 'vtt', 'trail', 'escalade', 'ski',
      'ski-fond', 'snowboard', 'equitation', 'kitesurf', 'beach-volley', 'via-ferrata', 'canyoning', 'rafting', 'patinoire'],
    classe: ['entretien', 'mariage', 'ceremonie']
  };
  /* Ce que la sortie est, dit dans le pourquoi : « Pour ton dîner au
     Bistrot, 20 h ». */
  const SOUS_NOM = {
    restaurant: (h) => h >= 17 ? 'ton dîner' : 'ton déjeuner', brunch: () => 'ton brunch', bar: () => 'ton verre',
    apero: () => 'ton apéro', concert: () => 'ton concert', vernissage: () => 'ton vernissage',
    theatre: () => 'ta pièce de théâtre', spectacle: () => 'ton spectacle', festival: () => 'ton festival',
    sport: () => 'ta séance', tennis: () => 'ton tennis', randonnee: () => 'ta randonnée', velo: () => 'ta sortie à vélo',
    piscine: () => 'ta piscine', golf: () => 'ton golf', escalade: () => 'ta séance d\'escalade',
    entretien: () => 'ton entretien', mariage: () => 'le mariage', ceremonie: () => 'la cérémonie'
  };
  const moodDuSous = (sous) => Object.keys(SOUS_MOOD).find((m) => SOUS_MOOD[m].indexOf(sous) >= 0) || null;
  function heureCourte(t) {
    const d = new Date(t);
    if (isNaN(d.getTime())) return '';
    return d.getHours() + ' h' + (d.getMinutes() ? ' ' + String(d.getMinutes()).padStart(2, '0') : '');
  }
  /* « au Bistrot », « à la Cantine », « à l'Atelier » ; sinon le nom
     entre guillemets, sans deviner l'article. */
  function chezLieu(titre) {
    const t = court(titre);
    let m;
    if ((m = /^le\s+(.+)$/i.exec(t))) return ' au ' + m[1];
    if ((m = /^les\s+(.+)$/i.exec(t))) return ' aux ' + m[1];
    if ((m = /^la\s+(.+)$/i.exec(t))) return ' à la ' + m[1];
    if ((m = /^l['’]\s*(.+)$/i.exec(t))) return ' à l\'' + m[1];
    return ' : « ' + t + ' »';
  }
  function raisonAgenda(e) {
    const h = heureCourte(e.start);
    const nom = SOUS_NOM[e.sous] ? SOUS_NOM[e.sous](new Date(e.start).getHours()) : null;
    const titre = String(e.title || '').trim();
    if (!nom) return 'Pour « ' + court(titre) + ' »' + (h ? ', ' + h : '') + '.';
    /* Un titre qui dit déjà la sortie (« Dîner chez Léa ») se cite tel quel. */
    const plat = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]+/g, ' ').trim();
    /* « Rando » pour une randonnée ne se répète pas. */
    const redit = titre && plat(nom).indexOf(plat(titre)) >= 0;
    const lieu = !titre || redit ? ''
      : /d[îi]ner|d[ée]jeuner|brunch|ap[ée]ro|verre|concert|s[ée]ance|match/i.test(titre) ? ' : « ' + court(titre) + ' »'
      : chezLieu(titre);
    return 'Pour ' + nom + lieu + (h ? ', ' + h : '') + '.';
  }
  function moodAgenda() {
    let evts = [];
    try { evts = global.Cal && Cal.dayEvents ? Cal.dayEvents() : []; } catch (e) { evts = []; }
    if (!Array.isArray(evts)) evts = [];
    /* Ce qui reste à venir aujourd'hui passe avant ce qui est fini. */
    const now = Date.now();
    const l = evts.filter(Boolean).slice().sort((a, b) =>
      ((a.end || a.start || 0) < now ? 1 : 0) - ((b.end || b.start || 0) < now ? 1 : 0));
    for (const e of l) {
      /* Un film, une série ou un achat de cadeau ne s'habillent pas. */
      if (e.kind === 'media' || e.kind === 'cadeau') continue;
      if (e.sous) {
        const m = moodDuSous(e.sous);
        /* Type connu sans tenue dédiée (cinéma, musée…) : le titre ne
           décide pas à sa place. */
        if (m) return { mood: m, titre: e.title, raison: raisonAgenda(e) };
        continue;
      }
      const r = MOTS_AGENDA.find((x) => x[1].test(e.title || ''));
      if (r) return { mood: r[0], titre: e.title, raison: raisonAgenda(e) };
    }
    return null;
  }
  /* La puce touchée aujourd'hui l'emporte ; « Tous » est un choix
     aussi, qui fait taire l'agenda. */
  function moodDuJour() {
    const m = Store.get('tenueMoodJour', null);
    if (m && m.day === UI.day.today()) return { mood: m.mood || null, source: 'choix' };
    const a = moodAgenda();
    return a ? { mood: a.mood, source: 'agenda', titre: a.titre, raison: a.raison } : { mood: null, source: null };
  }

  /* La météo du module si la page est montée, sinon celle du cache
     de Ctx : l'aperçu d'Aujourd'hui en a besoin sans rien attendre. */
  function meteoConnue() {
    if (ctx && ctx.weather) return ctx.weather;
    try {
      const p = Ctx.place();
      const c = Store.get('wx:' + p.lat.toFixed(2) + ',' + p.lon.toFixed(2), null);
      return (c && c.data) || null;
    } catch (e) { return null; }
  }

  /* Les saisons « de saison » aujourd'hui : celle du calendrier, plus
     celle que dit le thermomètre. Novembre à 2 degrés, c'est déjà
     l'hiver ; un 15 avril à 24 degrés, c'est déjà l'été. Printemps et
     automne s'échangent par temps doux. */
  function saisonsValables(saison, ressenti) {
    const l = [saison];
    if (ressenti != null) {
      if (ressenti <= 8) l.push('hiver');
      if (ressenti >= 22) l.push('ete');
      if (ressenti > 8 && ressenti < 22) l.push('printemps', 'automne');
    }
    return SAISON_IDS.filter((s) => l.indexOf(s) >= 0);
  }

  /* Le contexte du jour. `ressenti` est celui de l'instant, `bas` le
     plus frais qui reste dans la journée (le soir), `pluie` vaut aussi
     pour une pluie annoncée plus tard : la tenue doit tenir jusqu'au
     soir. */
  function contexteJour() {
    const wx = meteoConnue();
    const saison = UI.day.season();
    const ressenti = wx ? (wx.feels != null ? wx.feels : wx.temp)
      : ({ hiver: 4, automne: 12, printemps: 15, ete: 25 })[saison];
    const jr = wx ? journee() : null;
    const bas = jr ? Math.min(ressenti, jr.appMin) : ressenti;
    const md = moodDuJour();
    return { saison: saison, wx: wx, jr: jr, ressenti: ressenti, bas: bas,
      pluie: pluvieux(wx) || !!(jr && jr.pluieH != null), valables: saisonsValables(saison, ressenti),
      mood: md.mood, moodSource: md.source, agenda: md.titre || null, agendaRaison: md.raison || null,
      dormantes: dormantesIds(Date.now()), now: Date.now() };
  }

  const cibleChaleur = (t) => t >= 26 ? 1 : t >= 20 ? 2 : t >= 13 ? 3 : t >= 5 ? 4 : 5;
  /* La chaleur visée : celle de l'instant, tirée vers le soir quand la
     journée se rafraîchit nettement. */
  const cibleJour = (c) => cibleChaleur(c.bas <= c.ressenti - 4 ? (c.ressenti + c.bas) / 2 : c.ressenti);
  const chaleurTenue = (o) => moyenne(piecesDe(o).map(chaleurPiece).filter((v) => v != null));
  const vesteDe = (o) => piecesDe(o).find((p) => slotDe(p) === 'veste') || null;
  const aUneVeste = (o) => !!vesteDe(o);
  const estDeSaison = (o, c) => saisonsDe(o).some((s) => c.valables.indexOf(s) >= 0);
  const joursDepuis = (t, now) => t ? Math.floor(((now || Date.now()) - t) / 864e5) : null;

  function preScore(o, c) {
    let s = 100;
    const saisons = saisonsDe(o);
    if (estDeSaison(o, c)) s += toutesSaisons(saisons) ? 25 : 40;
    else s -= 60;

    const ch = chaleurTenue(o);
    if (ch != null) s -= Math.abs(ch - cibleJour(c)) * 12;
    const veste = aUneVeste(o);
    if (Math.min(c.ressenti, c.bas) < 10 && !veste) s -= 20;
    if (c.bas <= c.ressenti - 5 && !veste) s -= 12;
    if (c.ressenti >= 24 && piecesDe(o).some((p) => slotDe(p) === 'veste' && (chaleurPiece(p) || 3) >= 4)) s -= 25;
    if (c.pluie) {
      if (piecesDe(o).some((p) => p && p.pluie === true)) s += 12;
      else if (!veste) s -= 15;
    }
    if (c.mood && moodsDe(o).indexOf(c.mood) >= 0) s += 55;
    if (o.favori) s += 10;
    if (piecesDormantesDe(o, c)) s += BONUS_DORMANTE;
    const j = joursDepuis(o.porteLe, c.now);
    if (j != null && j < 7) s *= 0.4;
    return Math.max(1, Math.round(s));
  }

  /* Les tenues candidates, de la meilleure à la moins bonne. */
  function classer(c) {
    const l = outfits().filter((o) => piecesDe(o).length)
      .map((o) => ({ o: o, s: preScore(o, c), ok: estDeSaison(o, c), sale: salesDe(o).length > 0 }));
    const enSaison = l.filter((x) => x.ok);
    let garde = enSaison.length ? enSaison : l;
    /* Un mood choisi à la main restreint le choix : demander « Chill »
       et recevoir une tenue de soirée n'aurait pas de sens. Le mood
       tiré de l'agenda, lui, ne fait que pousser. */
    if (c.mood && c.moodSource === 'choix') {
      const duMood = garde.filter((x) => moodsDe(x.o).indexOf(c.mood) >= 0);
      if (duMood.length) garde = duMood;
    }
    /* Une tenue dont une pièce est au sale attend la lessive, tant
       qu'il reste une tenue propre. */
    const propres = garde.filter((x) => !x.sale);
    if (propres.length) garde = propres;
    return garde.sort((a, b) => b.s - a.s).map((x) => x.o);
  }

  /* ============================================================
     Pourquoi cette tenue, sans l'IA

     D'abord la journée en une ligne (« 13° puis 6° ce soir, pluie
     vers 17 h »), puis deux raisons au plus, toutes sur le même
     modèle « ce qui compte : la pièce qui y répond ». Une raison ne
     nomme que des pièces de la tenue, ou de la penderie quand il en
     manque une pour tenir la journée ; jamais une pièce inventée.
     ============================================================ */
  const minus = (t) => t ? t.charAt(0).toLowerCase() + t.slice(1) : '';
  /* Le nom d'une pièce dans une phrase : en minuscule, coupé à un mot
     entier, jamais au milieu d'un mot ni sur « en » ou « de ». */
  function nomPiece(p) {
    let t = String(typeof p === 'string' ? p : (p && p.nom) || 'pièce').trim();
    if (t.length > 28) {
      t = t.slice(0, 28).replace(/\s+\S*$/, '');
      t = t.replace(/\s+(en|de|du|des|à|a|au|et|avec|d'|l')$/i, '');
    }
    return minus(t);
  }

  function teteMeteo(c) {
    let jr = c.jr;
    const wx = c.wx;
    if (jr) {
      const now = wx && wx.temp != null ? wx.temp : jr.now;
      jr = Object.assign({}, jr, { now: now });
      let t = now + '°';
      if (jr.min <= jr.now - 4) t += ' puis ' + jr.min + '° ' + moment(jr.minH);
      else if (jr.max >= jr.now + 4) t += ', ' + jr.max + '° ' + moment(jr.maxH);
      if (jr.pluieH != null) {
        const ciel = jr.neige ? 'neige' : 'pluie';
        t += jr.pluieH <= jr.heure ? ', ' + ciel : ', ' + ciel + ' vers ' + jr.pluieH + ' h';
      }
      return t;
    }
    if (wx) return wx.temp + '°, ressenti ' + (wx.feels != null ? wx.feels : wx.temp) + '°' + (c.pluie ? ', pluie annoncée' : '');
    return (NOMS_SAISON[c.saison] || 'Saison') + ', sans météo';
  }

  /* Les tenues écartées parce qu'une pièce est au sale, et qui
     seraient passées devant celle-ci. */
  function noteLessive(o, c) {
    if (salesDe(o).length) return '';
    const ref = preScore(o, c);
    const devant = outfits().filter((x) => x.id !== o.id && piecesDe(x).length && salesDe(x).length &&
      estDeSaison(x, c) && (!c.mood || c.moodSource !== 'choix' || moodsDe(x).indexOf(c.mood) >= 0) && preScore(x, c) > ref);
    if (!devant.length) return '';
    return devant.length === 1 ? '« ' + court(devant[0].nom || 'Tenue') + ' » attend la lessive.'
      : devant.length + ' tenues attendent la lessive.';
  }

  /* Une veste propre de la penderie qui tiendrait le soir, à
     ajouter à une tenue qui n'en a pas. */
  function vesteAAjouter(c) {
    const l = bySlot('veste').filter((g) => !estSale(g));
    if (!l.length) return null;
    const cible = cibleChaleur(c.bas);
    return l.slice().sort((a, b) => ((c.pluie && b.pluie ? 1 : 0) - (c.pluie && a.pluie ? 1 : 0)) ||
      (Math.abs((Number(a.chaleur) || 3) - cible) - Math.abs((Number(b.chaleur) || 3) - cible)))[0];
  }

  function raisonLocale(o, c) {
    const r = [];
    const pieces = piecesDe(o);
    const veste = pieces.find((p) => slotDe(p) === 'veste' && p && p.pluie === true) || vesteDe(o);
    const froid = Math.min(c.ressenti, c.bas) < 10;
    const soir = c.bas <= c.ressenti - 4;
    const sales = salesDe(o);

    if (sales.length) r.push('Seule option, même au sale : ' + nomPiece(sales[0]) + '.');
    if (veste && (c.pluie || froid || soir)) {
      const pour = c.pluie && (froid || soir) ? 'Pour la pluie et le soir'
        : c.pluie ? 'Contre la ' + (cielJour(c) === 'neige' ? 'neige' : 'pluie')
        : soir ? 'Pour la fraîcheur du soir' : 'Contre le froid';
      r.push(pour + ' : ' + nomPiece(veste) + '.');
    } else if (!veste && (froid || soir || c.pluie)) {
      const v = vesteAAjouter(c);
      if (v) r.push('À ajouter pour ' + (c.pluie && (froid || soir) ? 'la pluie et le soir' : c.pluie ? 'la pluie' : 'le soir') + ' : ' + nomPiece(v) + '.');
    }
    if (c.mood && moodsDe(o).indexOf(c.mood) >= 0) {
      r.push(c.moodSource === 'agenda' && c.agenda ? (c.agendaRaison || 'Pour « ' + court(c.agenda) + ' ».')
        : 'Ton mood du jour : ' + moodName(c.mood) + '.');
    }
    /* N10 : une pièce qui dort au fond de la penderie. */
    const dort = piecesDormantesDe(o, c);
    if (dort) r.push((dort.jamais ? 'Pour étrenner une pièce : ' : 'Pour ressortir une pièce oubliée : ') + nomPiece(dort.g) + '.');
    const lessive = noteLessive(o, c);
    if (lessive) r.push(lessive);

    const ch = chaleurTenue(o), cible = cibleJour(c);
    if (ch != null && cible >= 4 && ch >= 3.4) {
      const chaude = pieces.filter((p) => slotDe(p) !== 'veste' && (chaleurPiece(p) || 0) >= 4)[0];
      r.push(chaude ? 'Bien au chaud : ' + nomPiece(chaude) + '.' : 'Des pièces chaudes pour la journée.');
    } else if (ch != null && cible <= 2 && ch <= 2.2) r.push('Des matières légères pour la chaleur.');
    else if (ch != null && Math.abs(ch - cible) <= 0.8) r.push('La bonne épaisseur pour la journée.');

    const j = joursDepuis(o.porteLe, c.now);
    if (dort) { /* déjà dit : la pièce qui dort */ }
    else if (j != null && j >= 10) r.push('Pas portée depuis ' + j + ' jours.');
    else if (o.favori) r.push('Une de tes préférées.');
    else if (!o.porteLe) r.push('Pas encore portée.');
    if (!r.length) {
      const s = saisonsDe(o).filter((x) => c.valables.indexOf(x) >= 0);
      r.push(toutesSaisons(saisonsDe(o)) || !s.length ? 'Elle va en toute saison.' : 'Une tenue ' + NOMS_SAISON_ADJ[s[0]] + '.');
    }
    return teteMeteo(c) + '. ' + r.slice(0, 2).join(' ');
  }

  /* Ce qui, dans mes tenues, change le choix : la liste, leurs moods,
     leurs saisons et leurs pièces. Pas la date du dernier port. */
  function empreinteTenues() {
    const txt = outfits().map((o) => o.id + ':' + moodsDe(o).join(',') + ':' + saisonsDe(o).join(',') + ':' +
      piecesDe(o).length + ':' + (o.favori ? 1 : 0) + ':' + salesDe(o).length).join('|');
    let h = 5381;
    for (let i = 0; i < txt.length; i++) h = ((h << 5) + h + txt.charCodeAt(i)) | 0;
    return String(h >>> 0);
  }

  function lireJour() {
    const j = Store.get('tenuesJour', null);
    return j && j.v === CACHE_V && j.day === UI.day.today() && Array.isArray(j.ordre) ? j : null;
  }

  /* Le choix gardé vaut encore si rien n'a changé : même mood, mêmes
     tenues, même météo à trois degrés près. Une tenue portée, ou une
     tenue que j'ai fait défiler, ne m'est pas retirée en douce. */
  function jourAJour(j, c) {
    if (!j) return false;
    if (j.porte) return true;
    if ((j.mood || null) !== (c.mood || null)) return false;
    if (j.tenues !== empreinteTenues()) return false;
    if (j.touche) return true;
    return memeMeteo(j, c);
  }

  function nouveauJour(c, ordre, avant) {
    return {
      v: CACHE_V, day: UI.day.today(), meteo: empreinteMeteo(c), bas: c.jr ? c.bas : null,
      temp: c.wx && c.wx.temp != null ? c.wx.temp : null,
      mood: c.mood || null, tenues: empreinteTenues(),
      ordre: ordre.map((o) => o.id), idx: 0, source: 'local', pourquoi: {},
      porte: avant ? avant.porte || null : null,
      porteEntree: avant ? avant.porteEntree || null : null,
      porteAvant: avant ? avant.porteAvant || null : null,
      porteLinge: avant ? avant.porteLinge || null : null
    };
  }

  /* La consigne de l'IA : elle choisit, elle ne compose pas. */
  function promptJour(top, c) {
    const wx = c.wx;
    const ligne = (o) => {
      const j = joursDepuis(o.porteLe, c.now);
      return '- ' + o.id + ' : « ' + (o.nom || 'Tenue') + ' » ; moods ' + moodsDe(o).map(moodName).join(', ') +
        ' ; saisons ' + texteSaisons(saisonsDe(o)).toLowerCase() +
        ' ; pièces : ' + piecesDe(o).map((p) => {
          const nom = typeof p === 'string' ? p : p.nom;
          const ch = chaleurPiece(p);
          return nom + (ch != null ? ' (chaleur ' + Math.round(ch) + '/5)' : '');
        }).join(', ') +
        ' ; ' + (j == null ? 'jamais portée' : (j === 0 ? 'portée aujourd\'hui' : 'portée il y a ' + j + ' jour' + (j > 1 ? 's' : ''))) +
        (o.favori ? ' ; favorite' : '') +
        (piecesDormantesDe(o, c) ? ' ; contient une pièce pas portée depuis ' + JOURS_DORMANTE + ' jours (bonus léger)' : '');
    };
    return "Choisis LA tenue du jour parmi mes tenues enregistrées, listées plus bas. Tu ne composes rien et tu " +
      "n'ajoutes aucune pièce : tu renvoies l'identifiant exact d'une de ces tenues.\n\n" +
      (wx ? 'Météo : ' + wx.temp + ' degrés, ressenti ' + (wx.feels != null ? wx.feels : wx.temp) + '°, ' + String(wx.text || '').toLowerCase() +
        (wx.tmin != null && wx.tmax != null ? ', entre ' + wx.tmin + ' et ' + wx.tmax + ' degrés dans la journée' : '') +
        (wx.rainProb != null ? ', ' + wx.rainProb + ' % de risque de pluie' : '') + '.\n' : 'Météo inconnue.\n') +
      (c.jr ? 'Heure par heure : ' + teteMeteo(c) + '. La tenue doit tenir toute la journée, jusqu\'au soir.\n' : '') +
      'Saison : ' + c.saison + ' (saisons qui conviennent : ' + c.valables.join(', ') + ').\n' +
      (c.mood ? 'Mood voulu : ' + moodName(c.mood) + (c.agenda ? ' (agenda : « ' + c.agenda + ' »)' : '') + '.\n' : 'Pas de mood imposé.\n') +
      '\nMes tenues, triées par un premier score local (la première est la mieux notée) :\n' +
      top.map(ligne).join('\n') + '\n\n' +
      "Priorités, dans l'ordre : la météo et la saison (jamais une tenue légère par le froid, ni une tenue chaude par " +
      "la chaleur, et de quoi couvrir la pluie ou la fraîcheur du soir), puis le mood voulu, puis la variété " +
      "(évite une tenue portée ces sept derniers jours). Ne conseille aucune pièce absente de la tenue. " +
      "Le pourquoi tient en une ligne de moins de 90 caractères, sans tiret. Réponds en français.";
  }

  const propre = (t) => String(t || '').replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s+/g, ' ').trim().slice(0, 140);
  const phrase = (t) => !t ? t : t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?…]$/.test(t) ? '' : '.');
  const delai = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT')), ms));

  async function choisirLeJour(force) {
    if (!force && enAttente) return;
    migrer();
    const c = contexteJour();
    const avant = lireJour();
    if (!force && jourAJour(avant, c)) return;
    const ordre = classer(c);
    if (!ordre.length) { enAttente = false; render(); return; }
    const jour = nouveauJour(c, ordre, avant);
    const top = ordre.slice(0, 8);
    const jeton = ++jetonJour;

    if (top.length >= 2 && AI.available()) {
      enAttente = true;
      render();
      try {
        const ids = top.map((o) => o.id);
        const res = await Promise.race([
          AI.json(promptJour(top, c), AI.T.obj({
            id: AI.T.enu(ids, 'Identifiant exact d une des tenues listees'),
            pourquoi: AI.T.str('Une ligne, moins de 90 caracteres : pourquoi cette tenue aujourd hui')
          }), { cache: false, temperature: 0.4 }),
          delai(15000)
        ]);
        if (jeton !== jetonJour) return;
        /* L'identifiant doit être l'un de ceux qu'on a envoyés. */
        const id = res && typeof res.id === 'string' ? res.id.trim() : '';
        if (ids.indexOf(id) >= 0) {
          jour.ordre = [id].concat(jour.ordre.filter((x) => x !== id));
          jour.source = 'ia';
          if (res.pourquoi) jour.pourquoi[id] = phrase(propre(res.pourquoi));
        }
      } catch (e) {
        if (jeton !== jetonJour) return;
      }
    }
    if (jeton !== jetonJour) return;
    enAttente = false;
    Store.set('tenuesJour', jour);
    render();
  }

  /* La tenue à montrer : celle qu'on porte, sinon la candidate en
     cours. Sans choix gardé, le score local (si permis). */
  function heroJour(permettreLocal) {
    const c = contexteJour();
    const j = lireJour();
    let ordre = j ? j.ordre.map((id) => Store.find('outfits', id)).filter((o) => o && piecesDe(o).length) : [];
    const porte = j && j.porte ? Store.find('outfits', j.porte) : null;
    let idx = j ? (j.idx || 0) : 0;
    if (!ordre.length) {
      if (!permettreLocal && !porte) return null;
      ordre = classer(c); idx = 0;
    }
    if (!ordre.length && !porte) return null;
    const o = porte || ordre[idx % ordre.length];
    /* Le pourquoi de l'IA ne connaît pas la laverie : on ajoute la
       tenue écartée, s'il y en a une. */
    const ia = j && j.pourquoi && j.pourquoi[o.id];
    const sale = salesDe(o);
    const note = !ia || porte ? '' : sale.length ? 'Seule option, même au sale : ' + nomPiece(sale[0]) + '.' : noteLessive(o, c);
    const pq = ia ? ia + (note ? ' ' + note : '') : raisonLocale(o, c);
    return { o: o, c: c, j: j, porte: !!porte, pourquoi: pq, n: ordre.length,
      suivantes: ordre.filter((x) => x.id !== o.id) };
  }

  /* « Une autre » : la candidate suivante, sans rappeler l'IA. */
  function autre() {
    const c = contexteJour();
    let j = lireJour();
    if (!j) j = nouveauJour(c, classer(c));
    if (j.ordre.length < 2) { UI.toast('C\'est ta seule tenue pour ce temps-là'); return; }
    j.idx = ((j.idx || 0) + 1) % j.ordre.length;
    j.touche = true;
    Store.set('tenuesJour', j);
    UI.haptic('light');
    render();
  }

  /* « Je la porte » : une entrée d'historique (famille Tenues des
     statistiques, anti-répétition de la penderie) et la date du
     dernier port sur la tenue. Annulable cinq secondes. */
  function porter(id) {
    const h = heroJour(true);
    const o = id ? Store.find('outfits', id) : (h && h.o);
    if (!o) return;
    const c = contexteJour();
    const j = lireJour() || nouveauJour(c, classer(c));
    if (j.porte === o.id) { UI.toast('Déjà notée pour aujourd\'hui'); return; }
    if (j.porte) annulerPort(true);
    const j2 = lireJour() || j;
    Store.log('tenue', { id: o.id, nom: o.nom || 'Tenue', label: o.nom || 'Tenue',
      items: (o.items || []).slice(), moods: moodsDe(o) });
    const entree = (Store.history('tenue', 1)[0] || {}).id || null;
    const avantPort = { porteLe: o.porteLe || null, nbPorte: Number(o.nbPorte) || 0 };
    /* La laverie : un port de plus pour chaque pièce, et au sale au
       bout du nombre de ports de sa catégorie. L'état d'avant est
       gardé pour « Annuler » et « Changer de tenue ». */
    const linge = {};
    let auSale = 0;
    (o.items || []).forEach((gid) => {
      const g = Store.find('garments', gid);
      if (!g || linge[gid]) return;
      linge[gid] = { ports: Number(g.ports) || 0, sale: !!g.sale };
      const n = linge[gid].ports + 1, seuil = seuilDe(g);
      const sale = linge[gid].sale || (seuil > 0 && n >= seuil);
      if (sale && !linge[gid].sale) auSale++;
      Store.put('garments', gid, { ports: n, sale: sale });
    });
    Store.put('outfits', o.id, { porteLe: Date.now(), nbPorte: avantPort.nbPorte + 1 });
    Object.assign(j2, { porte: o.id, porteEntree: entree, porteAvant: avantPort, porteLinge: linge, touche: true });
    Store.set('tenuesJour', j2);
    UI.haptic('success');
    render();
    UI.toast('Notée : « ' + court(o.nom || 'Tenue') + ' »' +
      (auSale ? ', ' + auSale + ' pièce' + (auSale > 1 ? 's' : '') + ' au sale' : ' aujourd\'hui'), 5000,
      { label: 'Annuler', fn: () => { annulerPort(); render(); } });
  }

  function annulerPort(silencieux) {
    const j = lireJour();
    if (!j || !j.porte) return;
    if (j.porteEntree) Store.del('history', j.porteEntree);
    if (j.porteAvant && Store.find('outfits', j.porte)) Store.put('outfits', j.porte, j.porteAvant);
    Object.keys(j.porteLinge || {}).forEach((gid) => {
      if (Store.find('garments', gid)) Store.put('garments', gid, j.porteLinge[gid]);
    });
    Object.assign(j, { porte: null, porteEntree: null, porteAvant: null, porteLinge: null });
    Store.set('tenuesJour', j);
    if (!silencieux) UI.haptic('light');
  }

  /* « Changer de tenue » : on n'a finalement pas porté celle-là. */
  function changer() {
    annulerPort();
    autre();
  }

  function choisirMood(id) {
    Store.set('tenueMoodJour', { day: UI.day.today(), mood: id || null });
    UI.haptic('select');
    choisirLeJour(true);
  }

  /* ============================================================
     Idées de tenues (IA)

     Un seul bouton pour deux sources, avec un aperçu avant d'ajouter
     quoi que ce soit :
       - « Avec mes pièces » associe des vêtements de ma penderie ;
       - « Pièces à acheter » invente des tenues avec des pièces que
         je n'ai pas forcément, pour donner des idées.

     Les règles de style comptent autant que la météo : un jogging
     dans une tenue « classe » ou « old money » est une faute, on
     l'interdit explicitement.
     ============================================================ */
  const REGLES = {
    chill:    "Confortable et simple : jean droit ou chino, t-shirt ou sweat uni, baskets propres. Rien de technique, rien de brillant.",
    soiree:   "Sombre et net : pantalon foncé, chemise ou pull fin, une pièce forte. Chaussures habillées ou baskets minimalistes en cuir.",
    classe:   "STRICTEMENT habillé. Pantalon à pinces ou chino net, chemise, éventuellement une veste. INTERDIT : jogging, survêtement, short, sweat à capuche, baskets de sport, casquette.",
    oldmoney: "Discret et cher : maille fine, couleurs neutres (beige, crème, marine, gris), matières nobles (laine, lin, coton épais), mocassins ou derbies. INTERDIT : jogging, survêtement, logo visible, couleur vive, sweat à capuche, baskets de sport.",
    sport:    "Technique et respirant : short ou jogging, t-shirt technique, baskets de running. C'est le seul registre où le survêtement a sa place."
  };

  async function demanderIdees(source) {
    const wx = meteoConnue();
    const saison = UI.day.season();
    const meteo = wx ? 'Météo : ' + wx.temp + ' degrés, ' + wx.text + ', ressenti ' + wx.feels + '°' +
      (wx.rainProb != null ? ', ' + wx.rainProb + ' % de risque de pluie' : '') + '.\n' : '';
    if (source === 'penderie') {
      const all = garments();
      const list = all.map((g) => g.id + ' = ' + g.nom + ' (' + g.slot + ', couleurs ' + (g.couleurs || []).join(' ') +
        ', styles ' + (g.styles || []).join(' ') + ', chaleur ' + (g.chaleur || '?') + '/5)').join('\n');
      const res = await AI.json(
        "Voici une garde-robe. Compose cinq tenues cohérentes en couleur et en registre, avec ces pièces seulement.\n\n" +
        list + "\n\n" + meteo + 'Saison : ' + saison + ".\n\n" +
        SEED.MOODS.map((m) => '- ' + m.nom + ' : ' + REGLES[m.id]).join('\n') + "\n\n" +
        "Règles : un haut, un bas, des chaussures au minimum ; harmonie ou contraste assumé, jamais trois couleurs vives ; " +
        "au maximum deux accessoires. Utilise uniquement les identifiants fournis. Réponds en français.",
        AI.T.obj({ tenues: AI.T.arr(AI.T.obj({
          nom: AI.T.str('Nom court et parlant, trois mots maximum'),
          moods: AI.T.arr(AI.T.enu(moodIds(), ''), 'Un ou deux registres qui conviennent'),
          pieces: AI.T.arr(AI.T.str('Identifiant exact'), ''),
          pourquoi: AI.T.str('Une ligne sur l accord des couleurs')
        })) }), { cache: false, temperature: 0.9 });
      const known = new Set(all.map((g) => g.id));
      return (res.tenues || []).map((t) => ({
        nom: t.nom, moods: (t.moods || []).filter((m) => moodIds().indexOf(m) >= 0),
        items: Array.from(new Set((t.pieces || []).filter((p) => known.has(p)))), pourquoi: t.pourquoi, source: 'ia'
      })).filter((t) => t.items.length >= 2);
    }
    const res = await AI.json(
      "Compose une tenue masculine pour chacun de ces registres, pour aujourd'hui.\n\n" + meteo +
      (pluvieux(wx) ? 'Il pleut ou va pleuvoir : chaque tenue a une veste ou un manteau imperméable.\n' : '') +
      'Saison : ' + saison + '.\n\n' +
      SEED.MOODS.map((m) => '- ' + m.nom + ' : ' + REGLES[m.id]).join('\n') + '\n\n' +
      "Chaque tenue liste quatre à cinq pièces précises, avec leur couleur : « chino beige », « chemise en lin blanche ». " +
      "Respecte les interdits à la lettre. Réponds en français.",
      AI.T.obj({ tenues: AI.T.arr(AI.T.obj({
        mood: AI.T.enu(moodIds(), ''),
        nom: AI.T.str('Nom court de la tenue, trois mots maximum'),
        pieces: AI.T.arr(AI.T.str('Une pièce avec sa couleur'), 'Quatre a cinq pieces'),
        pourquoi: AI.T.str('Une ligne : pourquoi ca marche aujourd hui')
      })) }), { cache: false, temperature: 0.95 });
    return (res.tenues || []).map((t) => ({
      nom: t.nom, moods: moodIds().indexOf(t.mood) >= 0 ? [t.mood] : [], pieces: (t.pieces || []).filter(Boolean),
      pourquoi: t.pourquoi, source: 'ia'
    })).filter((t) => t.pieces.length >= 2);
  }

  function idees() {
    let source = garments().length >= 4 ? 'penderie' : 'achat';
    let liste = null, erreur = null, jeton = 0;
    const gardees = new Set();

    const carteIdee = (t, i) => {
      const ms = t.moods.length ? t.moods : ['chill'];
      const m = SEED.MOODS.find((x) => x.id === ms[0]) || SEED.MOODS[0];
      const pieces = t.items ? t.items.map((id) => garments().find((g) => g.id === id)).filter(Boolean) : t.pieces;
      return '<div class="panel tv2-idee">' +
        '<span class="tsur">' + Icon(m.icon, 12) + '<span>' + UI.esc(ms.map(moodName).join(' · ')) + '</span></span>' +
        '<b>' + UI.esc(t.nom || m.nom) + '</b>' +
        '<span class="tv2-pieces">' + pieces.map((p) => {
          const ph = typeof p !== 'string' && (p.photo || p.photoUrl);
          return '<i><span class="tv2-pv' + (ph ? ' photo' : '') + '">' + (ph ? Photos.img(p, 'photo') : visuelPiece(p)) + '</span>' +
            UI.esc(typeof p === 'string' ? p : p.nom) + '</i>';
        }).join('') + '</span>' +
        (t.pourquoi ? '<small>' + UI.esc(propre(t.pourquoi)) + '</small>' : '') +
        (gardees.has(i)
          ? '<button class="btn sm" disabled>' + Icon('check', 15) + 'Gardée</button>'
          : '<button class="btn sm" data-garder="' + i + '">' + Icon('plus', 15) + 'Garder</button>') +
      '</div>';
    };

    /* Le plan B quand l'IA se tait : la penderie compose seule, sans
       réseau. */
    const planB = () => garments().length >= 2
      ? '<button class="btn block" data-combi>' + Icon('dice', 16) + 'Proposer une combinaison, sans IA</button>' : '';
    const contenu = () => {
      if (!AI.available()) {
        return '<div class="tv2-info"><b>Les idées demandent l\'IA</b><p class="muted">Ajoute ta clé Gemini dans les réglages, ou compose avec ta penderie.</p>' +
          '<button class="btn primary block" data-reglages>Ouvrir les réglages</button>' + planB() + '</div>';
      }
      if (source === 'penderie' && garments().length < 4) {
        return '<div class="tv2-info"><b>Encore quelques pièces</b><p class="muted">Il en faut quatre dans ta penderie pour les associer. En attendant, « Pièces à acheter » donne des idées.</p>' +
          '<button class="btn primary block" data-ajouter>' + Icon('camera', 16) + 'Ajouter mes vêtements</button></div>';
      }
      if (erreur) {
        return '<div class="tv2-info"><b>Pas d\'idées pour cette fois</b><p class="muted">' + UI.esc(erreur) + '</p>' +
          '<button class="btn primary block" data-relancer>' + Icon('refresh', 16) + 'Réessayer</button>' + planB() + '</div>';
      }
      if (!liste) return '<div class="tv2-info">' + UI.thinking(source === 'penderie' ? 'Association de tes pièces…' : 'L\'IA imagine des tenues…') + '</div>';
      if (!liste.length) return '<div class="tv2-info"><b>Rien de nouveau</b><p class="muted">Ces idées sont déjà dans tes tenues. Réessaie dans un instant.</p>' +
        '<button class="btn primary block" data-relancer>' + Icon('refresh', 16) + 'D\'autres idées</button>' + planB() + '</div>';
      return liste.map(carteIdee).join('') +
        '<button class="btn block" data-relancer style="margin-top:4px">' + Icon('refresh', 16) + 'D\'autres idées</button>';
    };

    const corps = () =>
      '<div class="mtete" style="--t1:#3E4A63;--t2:#7C8CA8"><h2>Idées de tenues</h2>' +
        '<p>' + (source === 'penderie' ? 'Des associations de tes vêtements, à garder si elles te plaisent.'
          : 'Des pièces que tu n\'as pas forcément : des idées d\'achat ou d\'association.') + '</p></div>' +
      '<div class="mbody">' +
        '<div class="bascule">' +
          '<button class="cote' + (source === 'penderie' ? ' on' : '') + '" data-src="penderie">' + Icon('shirt', 16) + 'Avec mes pièces</button>' +
          '<button class="cote' + (source === 'achat' ? ' on' : '') + '" data-src="achat">' + Icon('bag', 16) + 'Pièces à acheter</button>' +
        '</div>' +
        '<div class="tv2-idees" data-idees>' + contenu() + '</div>' +
      '</div>';

    let feuille = null;
    const redessiner = () => {
      if (!feuille || !feuille.isConnected) return;
      feuille.querySelector('.mtete').outerHTML = corps().split('<div class="mbody">')[0];
      feuille.querySelector('[data-idees]').innerHTML = contenu();
      feuille.querySelectorAll('[data-src]').forEach((b) => b.classList.toggle('on', b.dataset.src === source));
      Photos.hydrate(feuille);
      brancher();
    };
    const lancer = async () => {
      liste = null; erreur = null; gardees.clear();
      const mon = ++jeton;
      redessiner();
      if (!AI.available() || (source === 'penderie' && garments().length < 4)) return;
      try {
        const l = await demanderIdees(source);
        if (mon !== jeton) return;
        liste = l;
      } catch (e) {
        if (mon !== jeton) return;
        erreur = AI.humanError ? AI.humanError(e) : 'L\'IA n\'a pas répondu.';
      }
      redessiner();
    };
    const brancher = () => {
      feuille.querySelectorAll('[data-src]').forEach((b) => b.onclick = () => {
        if (source === b.dataset.src) return;
        source = b.dataset.src; UI.haptic('select'); lancer();
      });
      const r = feuille.querySelector('[data-relancer]');
      if (r) r.onclick = () => { UI.haptic('light'); lancer(); };
      const rg = feuille.querySelector('[data-reglages]');
      if (rg) rg.onclick = () => { UI.closeSheet(); App.go('#/m/settings/ia'); };
      const cb = feuille.querySelector('[data-combi]');
      if (cb) cb.onclick = () => { UI.closeSheet(); proposer(); };
      const aj = feuille.querySelector('[data-ajouter]');
      if (aj) aj.onclick = () => { UI.closeSheet(); addGarment(); };
      feuille.querySelectorAll('[data-garder]').forEach((b) => b.onclick = () => {
        const i = Number(b.dataset.garder);
        const t = liste && liste[i];
        if (!t) return;
        if (tenueIdentique({ items: t.items, pieces: t.pieces })) { UI.toast('Déjà dans tes tenues'); gardees.add(i); redessiner(); return; }
        const ms = t.moods.length ? t.moods : ['chill'];
        const pieces = t.items ? t.items.map((id) => garments().find((g) => g.id === id)).filter(Boolean) : t.pieces;
        const pris = outfits().some((o) => String(o.nom || '').trim().toLowerCase() === String(t.nom || '').trim().toLowerCase());
        Store.add('outfits', {
          nom: !t.nom || pris ? nomLibre(t.nom || 'Tenue') : t.nom, moods: ms, mood: ms[0],
          saisons: saisonsSuggerees(pieces), items: t.items || [], pieces: t.items ? null : t.pieces,
          note: t.pourquoi || '', source: 'ia', nbPorte: 0, porteLe: null, favori: false
        });
        gardees.add(i);
        UI.haptic('success'); UI.toast('Ajoutée à tes tenues');
        redessiner(); render();
      });
    };

    UI.openSheet(corps(), { onMount: (sh) => { feuille = sh; brancher(); lancer(); } });
  }

  /* « Proposer une combinaison » : la penderie compose (sans IA), et
     l'éditeur s'ouvre avec ces pièces, à ajuster puis enregistrer. */
  function proposer() {
    if (garments().length < 2) { UI.toast('Ajoute d\'abord quelques vêtements'); addGarment(); return; }
    /* Le mood du jour, sinon celui de la tenue montrée : la
       combinaison reste dans le ton de la journée. */
    const h = heroJour(true);
    const mood = moodDuJour().mood || (h ? moodsDe(h.o)[0] : 'chill');
    const p = buildOutfit(mood);
    if (!p.items || p.items.length < 2) { UI.toast(ceQuiManque()); return; }
    editeur(null, { nom: nomLibre('Tenue'), moods: [mood], items: p.items, proposee: mood });
  }

  /* Une couleur par ambiance de tenue. */
  const TEINTES_MOOD = {
    chill:    ['#2F6B5A', '#17372E'],
    soiree:   ['#3B2A5E', '#1A1230'],
    classe:   ['#2C4A6B', '#132435'],
    oldmoney: ['#6B5A3E', '#332B1C'],
    sport:    ['#B4402E', '#511710']
  };

  const moodName = (id) => (SEED.MOODS.find((m) => m.id === id) || {}).nom || 'Tenue';
  const slotName = (id) => (SEED.GARMENT_SLOTS.find((s) => s.id === id) || {}).nom || 'Pièce';

  /* ============================================================
     Penderie
     ============================================================ */
  /* ============================================================
     La penderie

     Avant : sept sections empilees, chacune une grille de vignettes
     de cent pixels. Il fallait defiler pour trouver ses chaussures.

     Maintenant : une carte par categorie. On touche « Hauts », la
     pop-up s'ouvre avec le carrousel de tous les hauts, on touche
     une piece, la pop-up se met a jour sur cette piece, et la
     fleche en haut a gauche ramene a la categorie.

     Un bouton « Tout voir » garde l'ancien affichage complet, pour
     les fois ou on veut embrasser toute la penderie d'un coup.
     ============================================================ */
  /* Une icône 3D par catégorie de penderie. Le sous-vêtement et
     les chaussettes n'en ont pas : ils reprennent celle du haut et
     du bas, plus juste qu'une photo de banque prise au hasard. */
  const PHOTO_SLOT = SLOT_VIS;

  const cartePiece = (g) => ({
    id: g.id,
    titre: g.nom,
    sous: [slotName(g.slot), g.matiere].filter(Boolean).join(' · '),
    img: (g.photo || g.photoUrl) ? null : null,
    ph: g.nom, type: 'vetement'
  });

  /* Une piece avec sa vraie photo quand elle existe. */
  function carteVetement(g, sous) {
    const aPhoto = g.photo || g.photoUrl;
    return '<button class="kart' + (estSale(g) ? ' sale' : '') + '" data-kart="' + UI.attr(g.id) + '">' +
      '<span class="vis">' + (aPhoto
        ? Photos.img(g, 'photo', 'width:100%;height:100%;object-fit:cover')
        : visuelPiece(g, 'fond')) + '</span>' +
      '<span class="voile"></span>' +
      (g.couleurs && g.couleurs.length
        ? '<span class="pts">' + g.couleurs.slice(0, 3).map((c) =>
            '<i style="background:' + UI.attr(safeHex(c)) + '"></i>').join('') + '</span>'
        : '') +
      (estSale(g) ? '<span class="lv-pastille">Au sale</span>' : '') +
      '<span class="tx"><b>' + UI.esc(g.nom) + '</b>' +
      '<small>' + UI.esc(sous || slotName(g.slot)) + '</small></span>' +
      '</button>';
  }

  /* Le filtre de la penderie : par catégorie (par défaut) ou les
     pièces qui dorment. Il ne vit que le temps de la session. */
  let filtreDormantes = false;
  const texteSommeil = (x) => x.jamais ? 'Jamais portée' : 'Portée il y a ' + x.jours + ' j';
  function filtresPenderie(dorment) {
    if (!dorment.length) { filtreDormantes = false; return ''; }
    return '<div class="chips tv2-filtres st-filtres" role="radiogroup" aria-label="Filtrer la penderie">' +
      '<button class="chip' + (!filtreDormantes ? ' on' : '') + '" role="radio" aria-checked="' + !filtreDormantes + '" data-dormantes="">' +
        'Toutes <span class="n">' + garments().length + '</span></button>' +
      '<button class="chip' + (filtreDormantes ? ' on' : '') + '" role="radio" aria-checked="' + filtreDormantes + '" data-dormantes="1">' +
        Icon('moon', 14) + 'Pas portées depuis ' + JOURS_DORMANTE + ' jours <span class="n">' + dorment.length + '</span></button>' +
    '</div>';
  }
  function grilleDormantes(dorment) {
    return '<p class="muted st-dort-aide">Elles dorment au fond de la penderie : la tenue du jour leur donne un coup de pouce.</p>' +
      '<div class="kgrille trois st-dormantes">' + dorment.map((x) => carteVetement(x.g, texteSommeil(x))).join('') + '</div>';
  }

  function wardrobeView() {
    const all = garments();
    const dorment = all.length ? sommeilPieces() : [];
    /* Toutes les catégories principales sont là, même vides : une
       catégorie vide est grisée et s'ouvre sur « ajouter ». */
    const cats = SEED.GARMENT_SLOTS.filter((sl) => bySlot(sl.id).length || ['haut', 'bas', 'chaussures', 'veste', 'accessoire'].indexOf(sl.id) >= 0)
      .map((sl) => {
        const l = bySlot(sl.id);
        return { id: sl.id, titre: sl.nom, n: l.length,
          sous: l.length ? l.length + (l.length > 1 ? ' pièces' : ' pièce') : 'Ajouter' };
      });

    return '<div class="section">' +
      '<div class="secbar">' +
        '<h2>' + (all.length ? all.length + ' pièce' + (all.length > 1 ? 's' : '') : 'Ta penderie') + '</h2>' +
        '<div class="btnrow">' +
          (all.length ? '<button class="lientout" data-act="toutePenderie">Tout voir</button>' : '') +
          '<button class="btn sm primary" data-act="addGarment">' + Icon('camera', 15) + 'Ajouter</button>' +
        '</div>' +
      '</div>' +
      (all.length ? '' : '<p class="muted tv2-intro">Prends tes vêtements en photo, un par un ou plusieurs à la fois : ' +
        'l\'IA reconnaît la pièce, sa couleur et sa saison. Touche une catégorie pour y ajouter directement.</p>') +
      photoSyncBlock(all) +
      ligneLaverie(all) +
      filtresPenderie(dorment) +
      (filtreDormantes ? grilleDormantes(dorment) :
      '<div class="kgrille penderie">' + cats.map((c) =>
        '<button class="kart catpiece' + (c.n ? '' : ' gris') + '" data-cat="' + UI.attr(c.id) + '">' +
          '<span class="vis">' + Vis.html(PHOTO_SLOT[c.id] || 'haut', { classe: 'fond' }) + '</span>' +
          (c.n ? '<span class="badge">' + c.n + '</span>' : '<span class="badge plus">' + Icon('plus', 13) + '</span>') +
          '<span class="tx"><b>' + UI.esc(c.titre) + '</b><small>' + UI.esc(c.sous) + '</small></span>' +
        '</button>').join('') + '</div>') +
      '</div>';
  }

  /* Toutes les pieces d'une categorie, en carrousel. */
  function ouvrirCategorie(slotId) {
    const sl = SEED.GARMENT_SLOTS.find((x) => x.id === slotId);
    const l = bySlot(slotId);
    if (!sl) return;
    if (!l.length) { addGarment(slotId); return; }

    Cartes.ouvrir({
      tete: Cartes.tete(sl.nom, l.length + (l.length > 1 ? ' pièces' : ' pièce'),
        ['#3E4A63', '#7C8CA8'], 'chemise'),
      corps: '<div class="kcarrousel">' + l.map(carteVetement).join('') + '</div>' +
        '<button class="btn block" style="margin-top:10px" data-tout>' + Icon('grid', 16) + 'Tout voir en grille</button>' +
        '<button class="btn primary block lg" style="margin-top:8px" data-add>' +
          Icon('camera', 17) + 'Ajouter dans ' + UI.esc(sl.nom.toLowerCase()) + '</button>',
      onMount: async (sh) => {
        await Photos.hydrate(sh);
        sh.querySelector('[data-add]').onclick = () => { UI.closeSheet(); addGarment(slotId); };
        sh.querySelector('[data-tout]').onclick = () => {
          Cartes.empiler({
            tete: Cartes.tete(sl.nom, 'Tout, d\'un coup', ['#3E4A63', '#7C8CA8'], 'chemise'),
            corps: '<div class="kgrille">' + l.map(carteVetement).join('') + '</div>',
            onMount: (s2) => { Photos.hydrate(s2); },
            onCarte: (id) => { UI.closeSheet(); openGarment(id); }
          });
        };
      },
      onCarte: (id) => { UI.closeSheet(); openGarment(id); }
    });
  }

  /* Toute la penderie, sans passer par les categories. */
  function toutePenderie() {
    const all = garments();
    if (!all.length) return;
    Cartes.ouvrir({
      tete: Cartes.tete('Toute la penderie', all.length + ' pièces', ['#3E4A63', '#7C8CA8'], 'chemise'),
      corps: SEED.GARMENT_SLOTS.map((sl) => {
        const l = bySlot(sl.id);
        if (!l.length) return '';
        return '<h4 class="ftitre">' + UI.esc(sl.nom) + ' · ' + l.length + '</h4>' +
          '<div class="kgrille trois">' + l.map(carteVetement).join('') + '</div>';
      }).join(''),
      onMount: (sh) => { Photos.hydrate(sh); },
      onCarte: (id) => { UI.closeSheet(); openGarment(id); }
    });
  }


  /* Les photos ne suivent pas toutes seules : IndexedDB est propre à
     un appareil. Ce bloc dit franchement où en est la penderie et
     propose de rattraper en un geste. */
  function photoSyncBlock(all) {
    if (!all.length) return '';
    const connecte = global.Cloud && Cloud.ready();
    const aEnvoyer = Photos.pendingUploads('garments') + Photos.pendingUploads('outfits');

    if (!connecte) {
      if (!aEnvoyer) return '';
      return '<div class="banner warn" style="margin-bottom:12px">' + Icon('info', 18) +
        '<span><b>' + aEnvoyer + ' photo' + (aEnvoyer > 1 ? 's' : '') + ' seulement sur cet appareil.</b> ' +
        'Connecte-toi pour les retrouver sur ton téléphone.</span>' +
        '<button class="btn sm" data-act="account" style="flex:none">Compte</button></div>';
    }
    if (aEnvoyer) {
      return '<div class="banner warn" style="margin-bottom:12px">' + Icon('sync', 18) +
        '<span><b>' + aEnvoyer + ' photo' + (aEnvoyer > 1 ? 's' : '') + ' à envoyer.</b> ' +
        'Tant qu\'elles ne sont pas en ligne, les autres appareils voient un carré vide.</span>' +
        '<button class="btn sm primary" data-act="syncPhotos" style="flex:none">Envoyer</button></div>';
    }
    /* Rien à faire : pas de bandeau. Une pièce sans photo a son
       visuel de banque, et sa fiche propose d'en ajouter une. */
    return '';
  }

  async function syncPhotos() {
    if (!global.Cloud || !Cloud.ready()) { App.go('#/m/settings/compte'); return; }
    const box = UI.openSheet('<div class="mbody"><h2 style="font-size:20px;margin-bottom:14px">Synchronisation des photos</h2>' +
      '<div class="bar-track"><div class="bar-fill" data-prog style="width:2%"></div></div>' +
      '<p class="muted" style="font-size:13px;margin-top:10px" data-msg>Préparation…</p></div>');
    const setMsg = (t) => { const e = box.querySelector('[data-msg]'); if (e) e.textContent = t; };
    const setProg = (a, b) => { const e = box.querySelector('[data-prog]'); if (e) e.style.width = Math.max(2, Math.round(a / Math.max(1, b) * 100)) + '%'; };
    try {
      /* Les vêtements puis les photos portées des tenues, sur une
         seule barre de progression. */
      const nG = garments().length, nT = outfits().length, total = nG + nT;
      const progres = (base) => (a) => { setProg(base + a, total); setMsg((base + a) + ' sur ' + total); };
      const r = await Photos.sync('garments', 'photo', 'garments', progres(0));
      const r2 = await Photos.sync('outfits', 'photo', 'garments', progres(nG));
      r.up += r2.up; r.down += r2.down;
      UI.closeSheet();
      UI.toast(r.up + ' envoyée' + (r.up > 1 ? 's' : '') + (r.down ? ', ' + r.down + ' récupérée' + (r.down > 1 ? 's' : '') : ''));
      render();
    } catch (e) {
      UI.closeSheet(); UI.toast('Synchronisation impossible pour le moment');
    }
  }

  /* La laverie dans la penderie : une ligne de verre, qui dit l'état
     du linge et, s'il y a du sale, propose « Lessive faite » d'un
     toucher. Le reste (la liste, les réglages) est dans sa feuille. */
  function ligneLaverie(all) {
    if (!all.length) return '';
    const n = garmentsSales().length;
    return '<div class="panel lv-ligne' + (n ? ' a-laver' : '') + '">' +
      '<button class="lv-ouvrir" data-act="laverie" aria-label="' + UI.attr('Laverie : ' + (n ? n + ' au sale' : 'tout est propre')) + '">' +
        '<span class="lv-ic">' + Icon('water', 18) + '</span>' +
        '<span class="lv-tx"><b>Laverie</b><small>' +
          (n ? n + ' pièce' + (n > 1 ? 's' : '') + ' au sale' : 'Tout est propre') + '</small></span>' +
        (n ? '' : '<span class="lv-chev">' + Icon('next', 16) + '</span>') +
      '</button>' +
      (n ? '<button class="btn sm" data-act="lessive">' + Icon('check', 15) + 'Lessive faite</button>' : '') +
    '</div>';
  }

  function lessiveFaite() {
    const avant = garments().filter((g) => g.sale || Number(g.ports))
      .map((g) => ({ id: g.id, ports: Number(g.ports) || 0, sale: !!g.sale }));
    if (!avant.length) { UI.toast('Tout est déjà propre'); return; }
    const n = avant.filter((x) => x.sale).length;
    avant.forEach((x) => Store.put('garments', x.id, { ports: 0, sale: false }));
    UI.haptic('success');
    render();
    choisirLeJour();
    UI.toast(n ? n + ' pièce' + (n > 1 ? 's' : '') + ' de nouveau propre' + (n > 1 ? 's' : '') : 'Compteurs remis à zéro', 5000, {
      label: 'Annuler', fn: () => {
        avant.forEach((x) => { if (Store.find('garments', x.id)) Store.put('garments', x.id, { ports: x.ports, sale: x.sale }); });
        render(); choisirLeJour();
      }
    });
  }

  /* La feuille de la laverie : ce qui est au sale (une pièce se remet
     au propre d'un toucher), puis après combien de ports chaque
     catégorie part au sale. */
  function laverie() {
    const NOMS = { haut: 'Hauts', bas: 'Bas', veste: 'Vestes', chaussures: 'Chaussures',
      sousvetement: 'Sous-vêtements', chaussettes: 'Chaussettes', accessoire: 'Accessoires' };
    const ports = (n) => n ? 'Au sale après ' + n + ' port' + (n > 1 ? 's' : '') : 'Jamais au sale';
    const corps = () => {
      const sales = garmentsSales();
      const sv = seuils();
      return '<div class="mtete" style="--t1:#3E4A63;--t2:#7C8CA8"><h2>Laverie</h2>' +
          '<p>' + (sales.length ? sales.length + ' pièce' + (sales.length > 1 ? 's' : '') + ' au sale' : 'Tout est propre') + '</p></div>' +
        '<div class="mbody lv-feuille">' +
          (sales.length
            ? '<div class="list lv-liste">' + sales.map((g) =>
                '<div class="rowitem"><span class="lv-mini">' +
                  ((g.photo || g.photoUrl) ? Photos.img(g, 'photo', 'width:100%;height:100%;object-fit:cover') : visuelPiece(g)) + '</span>' +
                  '<span class="lv-nom"><b>' + UI.esc(g.nom || 'Pièce') + '</b><small>' + UI.esc(slotName(g.slot)) +
                    ' · ' + texteports(Number(g.ports) || 1) + '</small></span>' +
                  '<button class="btn sm" data-propre="' + UI.attr(g.id) + '">Propre</button></div>').join('') + '</div>' +
              '<button class="btn primary block lg" data-tout>' + Icon('check', 18) + 'Lessive faite</button>'
            : '<p class="muted lv-vide">Chaque « Je la porte » compte un port pour les pièces de la tenue. ' +
              'Au bout du nombre choisi ci-dessous, elles passent au sale et la tenue du jour les évite.</p>') +
          '<h4 class="ftitre">Au sale après</h4>' +
          '<div class="list lv-seuils">' + SEED.GARMENT_SLOTS.map((sl) => {
            const n = sv[sl.id] || 0;
            return '<div class="rowitem"><span class="lv-nom"><b>' + UI.esc(NOMS[sl.id] || sl.nom) + '</b>' +
                '<small>' + ports(n) + '</small></span>' +
              '<span class="lv-pas">' +
                '<button class="btn sm" data-moins="' + sl.id + '" aria-label="' + UI.attr('Moins de ports pour ' + (NOMS[sl.id] || sl.nom)) + '"' + (n ? '' : ' disabled') + '>' + Icon('minus', 16) + '</button>' +
                '<b aria-live="polite">' + (n || '∞') + '</b>' +
                '<button class="btn sm" data-plus="' + sl.id + '" aria-label="' + UI.attr('Plus de ports pour ' + (NOMS[sl.id] || sl.nom)) + '"' + (n >= 20 ? ' disabled' : '') + '>' + Icon('plus', 16) + '</button>' +
              '</span></div>';
          }).join('') + '</div>' +
          '<p class="muted lv-aide">∞ : la catégorie ne part jamais au sale toute seule. Une pièce se marque aussi à la main, dans sa fiche.</p>' +
        '</div>';
    };
    const monter = (sh) => {
      Photos.hydrate(sh);
      /* Sur place : la feuille reste ouverte et garde son défilement. */
      const redessiner = () => {
        const y = sh.scrollTop;
        sh.querySelector('.mtete').remove();
        sh.querySelector('.lv-feuille').remove();
        sh.insertAdjacentHTML('beforeend', corps());
        sh.scrollTop = y;
        monter(sh);
        render();
      };
      sh.querySelectorAll('[data-propre]').forEach((b) => b.onclick = () => {
        Store.put('garments', b.dataset.propre, { sale: false, ports: 0 });
        UI.haptic('tick'); redessiner(); choisirLeJour();
      });
      const t = sh.querySelector('[data-tout]');
      if (t) t.onclick = () => { UI.closeSheet(); lessiveFaite(); };
      const regler = (slot, d) => {
        const sv = Object.assign({}, Store.get('lessiveSeuils', null) || {});
        sv[slot] = Math.max(0, Math.min(20, (seuils()[slot] || 0) + d));
        Store.set('lessiveSeuils', sv);
        UI.haptic('tick'); redessiner();
      };
      sh.querySelectorAll('[data-moins]').forEach((b) => b.onclick = () => regler(b.dataset.moins, -1));
      sh.querySelectorAll('[data-plus]').forEach((b) => b.onclick = () => regler(b.dataset.plus, 1));
    };
    UI.openSheet(corps(), { onMount: monter });
  }

  /* ============================================================
     Tenues enregistrées
     ============================================================ */
  /* ============================================================
     Mes tenues

     Des cartes, toutes de la meme taille, triees par registre.
     Ce qu'on voit sur une carte, dans l'ordre de preference :
       1. la photo generee ou on porte la tenue ;
       2. a defaut, la photo de la piece principale ;
       3. a defaut seulement, une mosaique.

     Une ligne de titre, une ligne de sous-titre, jamais deux : des
     cartes de hauteurs differentes dans une meme grille, ca se
     voit tout de suite et ca fait brouillon.
     ============================================================ */
  const MOOD_VIS = { chill: 'chill', soiree: 'soiree', classe: 'classe', oldmoney: 'oldmoney', sport: 'sport-tenue' };

  /* Le filtre « De saison » : ce qui va avec la saison et le temps
     d'aujourd'hui. Il vaut pour la grille, les carrousels et Tout voir. */
  const filtreSaison = () => !!Store.get('tenuesDeSaison', false);
  function tenuesVisibles() {
    const all = outfits();
    if (!filtreSaison()) return all;
    const c = contexteJour();
    return all.filter((o) => estDeSaison(o, c));
  }
  const deCeMood = (l, id) => l.filter((o) => moodsDe(o).indexOf(id) >= 0);

  function outfitsView() {
    const all = outfits();
    /* Sans aucune tenue, la carte « Enregistre ta première tenue »
       suffit : cinq cases grises de plus ne diraient rien. */
    if (!all.length) return '';
    const vis = tenuesVisibles();
    const nSaison = all.length ? (() => { const c = contexteJour(); return all.filter((o) => estDeSaison(o, c)).length; })() : 0;
    return '<div class="section">' +
      '<div class="secbar">' +
        '<h2>Mes tenues</h2>' +
        '<div class="btnrow">' +
          (all.length ? '<button class="lientout" data-act="toutesTenues">Tout voir</button>' : '') +
        '</div>' +
      '</div>' +
      (all.length ? '<div class="chips tv2-filtres" role="radiogroup" aria-label="Filtrer mes tenues">' +
        '<button class="chip' + (!filtreSaison() ? ' on' : '') + '" role="radio" aria-checked="' + !filtreSaison() + '" data-filtre="">' +
          'Toutes <span class="n">' + all.length + '</span></button>' +
        '<button class="chip' + (filtreSaison() ? ' on' : '') + '" role="radio" aria-checked="' + filtreSaison() + '" data-filtre="saison">' +
          Icon('leaf', 14) + 'De saison <span class="n">' + nSaison + '</span></button>' +
      '</div>' : '') +
      /* Les moods en carrousel, ceux qui ont des tenues d'abord : la
         section tient en une rangée au lieu de trois écrans. */
      '<div class="kcarrousel petit tv2-moods">' + SEED.MOODS.slice().sort((a, b) =>
        (deCeMood(vis, b.id).length ? 1 : 0) - (deCeMood(vis, a.id).length ? 1 : 0)).map((m) => {
        const n = deCeMood(vis, m.id).length;
        return '<button class="kart catpiece' + (n ? '' : ' gris') + '" data-mood="' + m.id + '">' +
          '<span class="vis">' + Vis.html(MOOD_VIS[m.id], { classe: 'fond' }) + '</span>' +
          (n ? '<span class="badge">' + n + '</span>' : '<span class="badge plus">' + Icon('plus', 13) + '</span>') +
          '<span class="tx"><b>' + UI.esc(m.nom) + '</b><small>' + (n ? n + ' tenue' + (n > 1 ? 's' : '') : 'Ajouter') + '</small></span>' +
        '</button>';
      }).join('') + '</div>' +
      '<div class="row" style="gap:8px;margin-top:14px">' +
        '<button class="btn grow" data-act="nouvelle">' + Icon('plus', 16) + 'Nouvelle tenue</button>' +
        '<button class="btn grow" data-act="idees">' + Icon('sparkle', 16) + 'Idées (IA)</button>' +
      '</div>' +
      '</div>';
  }

  /* Les tenues d'un mood, en carrousel : une tenue apparaît dans
     chacun de ses moods. Une carte grise pour en ajouter une. */
  function ouvrirMoodTenues(mood) {
    const m = SEED.MOODS.find((x) => x.id === mood);
    const l = deCeMood(tenuesVisibles(), mood);
    if (!l.length) { editeur(null, { moods: [mood] }); return; }
    const t = TEINTES_MOOD[mood] || TEINTES_MOOD.chill;
    Cartes.ouvrir({
      tete: Cartes.tete(m.nom, l.length + ' tenue' + (l.length > 1 ? 's' : '') + (filtreSaison() ? ' de saison' : ''), t, 'chemise'),
      corps: '<div class="tcarrousel">' + l.map((o) => carteT(o, 'data-o="' + UI.attr(o.id) + '"')).join('') +
        '<button class="tcarte ajout" data-ajout>' + '<span class="tvis"><span class="tplus">' + Icon('plus', 26) + '</span></span>' +
        '<span class="ttx"><b>Nouvelle tenue</b><small>' + UI.esc(m.nom) + '</small></span></button></div>',
      onMount: (sh) => {
        Photos.hydrate(sh);
        sh.querySelectorAll('[data-o]').forEach((b) => b.onclick = () => ouvrirTenue(b.dataset.o, true));
        sh.querySelector('[data-ajout]').onclick = () => { UI.closeSheet(); editeur(null, { moods: [mood] }); };
      }
    });
  }

  function toutesTenues() {
    const all = tenuesVisibles();
    Cartes.ouvrir({
      tete: Cartes.tete('Toutes mes tenues', all.length + ' tenue' + (all.length > 1 ? 's' : '') + (filtreSaison() ? ' de saison' : ''),
        ['#3E4A63', '#7C8CA8'], 'chemise'),
      corps: all.length ? SEED.MOODS.map((m) => {
        const l = deCeMood(all, m.id);
        return l.length ? '<h4 class="ftitre">' + UI.esc(m.nom) + ' · ' + l.length + '</h4>' +
          '<div class="tgrille">' + l.map((o) => carteT(o, 'data-o="' + UI.attr(o.id) + '"')).join('') + '</div>' : '';
      }).join('') : '<p class="muted">Aucune tenue de saison pour l\'instant.</p>',
      onMount: (sh) => {
        Photos.hydrate(sh);
        sh.querySelectorAll('[data-o]').forEach((b) => b.onclick = () => ouvrirTenue(b.dataset.o, true));
      }
    });
  }

  /* ============================================================
     La fiche d'une tenue

     On l'ouvre pour REGARDER, pas pour remplir un formulaire. Donc
     par defaut : la tenue en grand, puis ses pieces en carrousel,
     une par ecran. Modifier est un bouton, et ca ouvre une
     deuxieme pop-up.
     ============================================================ */
  function ouvrirTenue(id, empile) {
    const o = Store.find('outfits', id);
    if (!o) return;
    const items = piecesDe(o);
    const ms = moodsDe(o);
    const t = TEINTES_MOOD[ms[0]] || TEINTES_MOOD.chill;
    const aPhoto = o.photo || o.photoUrl;
    const jour = lireJour();
    const porteeAuj = !!(jour && jour.porte === id);
    const nb = Number(o.nbPorte) || 0;
    const historique = nb
      ? 'Portée ' + nb + ' fois' + (o.porteLe ? ', la dernière le ' + UI.fmt.dateShort(o.porteLe) : '')
      : 'Jamais portée encore';

    const vue = {
      tete: Cartes.tete(o.nom || 'Tenue', surtitre(o) + ' · ' + items.length + ' pièce' + (items.length > 1 ? 's' : ''), t, 'chemise'),
      corps:
        (aPhoto ? '<div class="tphotogrande">' + Photos.img(o, 'photo') + '</div>' : '') +
        '<div class="tv2-meta">' +
          '<span>' + Icon('leaf', 15) + UI.esc(texteSaisons(saisonsDe(o))) + '</span>' +
          '<span>' + Icon('clock', 15) + UI.esc(historique) + '</span>' +
        '</div>' +
        '<h4 class="ftitre">Ce qu\'il y a dedans · ' + items.length + '</h4>' +
        carrouselPieces(items) +
        (o.note ? '<div class="rwhy" style="margin-top:12px">' + UI.esc(o.note) + '</div>' : '') +
        '<div class="btnrow" style="margin-top:18px">' +
          (porteeAuj
            ? '<button class="btn grow lg" disabled>' + Icon('check', 17) + 'Portée aujourd\'hui</button>'
            : '<button class="btn primary grow lg" data-porter>' + Icon('check', 17) + 'Je la porte</button>') +
          '<button class="btn lg tv2-fav' + (o.favori ? ' on' : '') + '" data-fav aria-pressed="' + !!o.favori + '" aria-label="Favorite">' + Icon('star', 17) + '</button>' +
          '<button class="btn lg" data-edit aria-label="Modifier">' + Icon('edit', 17) + '</button>' +
        '</div>' +
        '<button class="btn block" style="margin-top:8px" data-maphoto>' + Icon('camera', 16) + (aPhoto ? 'Changer ma photo' : 'Ajouter ma photo dans cette tenue') + '</button>' +
        (aPhoto ? '<button class="btn ghost block" style="margin-top:8px" data-sansphoto>' + Icon('trash', 15) + 'Retirer la photo</button>' : ''),
      onMount: async (sh) => {
        await Photos.hydrate(sh);
        const bp = sh.querySelector('[data-porter]');
        if (bp) bp.onclick = () => { UI.closeSheet(); porter(id); };
        const bf = sh.querySelector('[data-fav]');
        bf.onclick = () => {
          const on = !(Store.find('outfits', id) || {}).favori;
          Store.put('outfits', id, { favori: on });
          bf.classList.toggle('on', on);
          bf.setAttribute('aria-pressed', String(on));
          UI.haptic('select');
          UI.toast(on ? 'Ajoutée à tes favorites' : 'Retirée de tes favorites');
          render();
        };
        sh.querySelector('[data-maphoto]').onclick = () => {
          Photos.choisir(async (f) => {
            if (!f) return;
            try {
              const saved = await Photos.save(f, 'garments', 1200);
              const ancienne = (Store.find('outfits', id) || {}).photo;
              Store.put('outfits', id, { photo: saved.id, photoUrl: saved.url || null });
              if (ancienne && ancienne !== saved.id) await Photos.del(ancienne);
              UI.toast('Photo ajoutée'); UI.haptic('success');
              render();
              ouvrirTenue(id);
            } catch (e) { UI.toast('Photo non enregistrée'); }
          }, { titre: 'Ta photo dans cette tenue', capture: 'user' });
        };
        const sp = sh.querySelector('[data-sansphoto]');
        if (sp) sp.onclick = async () => {
          const ancienne = (Store.find('outfits', id) || {}).photo;
          Store.put('outfits', id, { photo: null, photoUrl: null });
          if (ancienne) await Photos.del(ancienne);
          render(); ouvrirTenue(id);
        };
        sh.querySelector('[data-edit]').onclick = () => { UI.closeSheet(); editeur(id); };
      }
    };
    if (empile) Cartes.empiler(vue); else Cartes.ouvrir(vue);
  }

  /* Un vêtement supprimé quitte aussi les tenues qui le portaient.
     On signale celles qui tombent sous deux pièces, au lieu de les
     laisser amputées en silence. */
  function retirerDesTenues(id, touchees) {
    let bancales = 0;
    (touchees || []).forEach((o) => {
      const items = (o.items || []).filter((x) => x !== id);
      Store.put('outfits', o.id, { items: items });
      if (items.length < 2) bancales++;
    });
    if (bancales) {
      UI.toast(bancales + ' tenue' + (bancales > 1 ? 's ont' : ' a') + ' maintenant moins de deux pièces');
    } else if (touchees && touchees.length) {
      UI.toast('Retiré de ' + touchees.length + ' tenue' + (touchees.length > 1 ? 's' : ''));
    }
  }

  /* ============================================================
     L'éditeur de tenue

     Un seul, pour créer, modifier et ajuster une combinaison
     proposée : le nom, un ou plusieurs moods, une ou plusieurs
     saisons (ou « Toutes »), et les pièces. Tout se met à jour sur
     place, la feuille ne se ferme jamais entre deux touches.

     À la création, les saisons sont suggérées d'après les pièces,
     tant qu'on n'y a pas touché.
     ============================================================ */
  function editeur(id, preset) {
    const o = id ? Store.find('outfits', id) : null;
    if (id && !o) return;
    preset = preset || {};
    const base = o || preset;
    const w = {
      nom: base.nom || nomLibre('Tenue'),
      moods: o || (preset.moods && preset.moods.length) ? moodsDe(o || { moods: preset.moods }) : [moodDuJour().mood || 'chill'],
      items: (base.items || []).filter((x) => garments().some((g) => g.id === x)),
      pieces: (Array.isArray(base.pieces) ? base.pieces : []).filter((p) => typeof p === 'string' && p.trim()),
      saisons: o && Array.isArray(o.saisons) && o.saisons.length ? saisonsDe(o) : null
    };
    let auto = !w.saisons;
    const piecesW = () => w.items.map((x) => garments().find((g) => g.id === x)).filter(Boolean).concat(w.pieces);
    const saisonsW = () => auto ? saisonsSuggerees(piecesW()) : w.saisons;

    const chip = (on, attr, val, texte, ic) =>
      '<button type="button" class="chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-' + attr + '="' + UI.attr(val) + '">' +
        (ic ? Icon(ic, 14) : '') + UI.esc(texte) + '</button>';

    const corps = () => {
      const sa = saisonsW();
      const parSlot = SEED.GARMENT_SLOTS.map((sl) => ({ sl: sl, liste: bySlot(sl.id) })).filter((x) => x.liste.length);
      return '<div class="mbody form-visuel tv2-ed">' +
        '<div class="champ"><span class="lb">Nom</span>' +
          '<input type="text" data-nom value="' + UI.attr(w.nom) + '" maxlength="40"></div>' +

        '<div class="champ"><span class="lb">Moods <em>un ou plusieurs</em></span>' +
          '<div class="chips tv2-wrap">' + SEED.MOODS.map((m) => chip(w.moods.indexOf(m.id) >= 0, 'mo', m.id, m.nom, m.icon)).join('') + '</div></div>' +

        '<div class="champ"><span class="lb">Saisons' + (auto ? ' <em>suggérées d\'après les pièces</em>' : '') + '</span>' +
          '<div class="chips tv2-wrap">' + chip(toutesSaisons(sa), 'sa', 'toutes', 'Toutes') +
            SAISON_IDS.map((s) => chip(!toutesSaisons(sa) && sa.indexOf(s) >= 0, 'sa', s, NOMS_SAISON[s])).join('') + '</div></div>' +

        (w.pieces.length ? '<div class="champ"><span class="lb">Pièces de l\'idée <em>que tu n\'as pas forcément</em></span>' +
          '<div class="chips tv2-wrap">' + w.pieces.map((p, i) =>
            '<button type="button" class="chip tv2-txt" data-txt="' + i + '" aria-label="' + UI.attr('Retirer ' + p) + '">' +
              UI.esc(p) + Icon('close', 12) + '</button>').join('') + '</div></div>' : '') +

        (preset.proposee ? '<button type="button" class="btn block" data-encore style="margin-bottom:16px">' +
          Icon('dice', 16) + 'Une autre combinaison</button>' : '') +

        (parSlot.length ? parSlot.map((x) =>
          '<div class="champ"><span class="lb">' + UI.esc(x.sl.nom) + '</span>' +
          '<div class="choixpieces">' + x.liste.map((g) =>
            '<button type="button" class="pc' + (w.items.indexOf(g.id) >= 0 ? ' on' : '') + (estSale(g) ? ' sale' : '') + '" aria-pressed="' + (w.items.indexOf(g.id) >= 0) + '" data-pc="' + UI.attr(g.id) + '"' +
              ' aria-label="' + UI.attr(g.nom + (estSale(g) ? ', au sale' : '')) + '">' +
              '<span class="ph">' +
                (g.photo || g.photoUrl ? Photos.img(g, 'photo', 'width:100%;height:100%;object-fit:cover') : visuelPiece(g)) +
                (estSale(g) ? '<span class="lv-pastille">Au sale</span>' : '') +
                (!(g.photo || g.photoUrl) && g.couleurs && g.couleurs[0] ? '<i class="pc-coul" style="background:' + UI.attr(safeHex(g.couleurs[0])) + '"></i>' : '') +
              '</span><small>' + UI.esc(g.nom) + '</small></button>').join('') + '</div></div>').join('')
          : '<p class="muted" style="font-size:13px;margin-bottom:16px">Ajoute des vêtements à ta penderie pour les associer ici.</p>') +

        '<button class="btn primary block lg" style="margin-top:10px" data-save>' + Icon('check', 18) +
          (id ? 'Enregistrer' : 'Enregistrer la tenue') + '</button>' +
        (id ? '<button class="btn danger block" style="margin-top:8px" data-sup>' + Icon('trash', 16) + 'Supprimer</button>' : '') +
      '</div>';
    };

    const tete = () => {
      const t = TEINTES_MOOD[w.moods[0]] || TEINTES_MOOD.chill;
      const n = w.items.length + w.pieces.length;
      const titre = id ? 'Modifier la tenue' : (preset.proposee ? 'Une combinaison pour toi' : 'Nouvelle tenue');
      return '<div class="mtete" style="--t1:' + t[0] + ';--t2:' + t[1] + '">' +
        '<h2>' + titre + '</h2><p>' + UI.esc(w.moods.map(moodName).join(' · ')) + ' · ' + n + ' pièce' + (n > 1 ? 's' : '') + '</p></div>';
    };

    UI.openSheet(tete() + corps(), { onMount: monter });

    function monter(sh) {
      Photos.hydrate(sh);
      const relire = () => { const n = sh.querySelector('[data-nom]'); if (n) w.nom = n.value.trim(); };
      /* Sur place : l'en-tête et le corps sont redessinés, la feuille
         reste ouverte et garde son défilement. */
      const redessiner = () => {
        relire();
        const tt = sh.querySelector('.mtete'), bd = sh.querySelector('.tv2-ed');
        if (tt) tt.outerHTML = tete();
        if (bd) bd.outerHTML = corps();
        monter(sh);
      };

      sh.querySelectorAll('[data-mo]').forEach((b) => b.onclick = () => {
        const m = b.dataset.mo, i = w.moods.indexOf(m);
        if (i >= 0 && w.moods.length === 1) { UI.toast('Garde au moins un mood'); return; }
        if (i >= 0) w.moods.splice(i, 1); else w.moods.push(m);
        UI.haptic('tick'); redessiner();
      });
      sh.querySelectorAll('[data-sa]').forEach((b) => b.onclick = () => {
        const s = b.dataset.sa;
        if (s === 'toutes') { w.saisons = SAISON_IDS.slice(); }
        else {
          const cur = toutesSaisons(saisonsW()) ? [] : saisonsW().slice();
          const i = cur.indexOf(s);
          if (i >= 0) cur.splice(i, 1); else cur.push(s);
          if (!cur.length) { UI.toast('Garde au moins une saison, ou « Toutes »'); return; }
          w.saisons = SAISON_IDS.filter((x) => cur.indexOf(x) >= 0);
        }
        auto = false;
        UI.haptic('tick'); redessiner();
      });
      sh.querySelectorAll('[data-txt]').forEach((b) => b.onclick = () => {
        w.pieces.splice(Number(b.dataset.txt), 1); UI.haptic('tick'); redessiner();
      });
      sh.querySelectorAll('[data-pc]').forEach((b) => b.onclick = () => {
        const i = w.items.indexOf(b.dataset.pc);
        if (i >= 0) w.items.splice(i, 1); else w.items.push(b.dataset.pc);
        UI.haptic('tick'); redessiner();
      });
      const enc = sh.querySelector('[data-encore]');
      if (enc) enc.onclick = () => {
        const p = buildOutfit(preset.proposee);
        if (!p.items || p.items.length < 2) { UI.toast(ceQuiManque()); return; }
        w.items = p.items;
        UI.haptic('light'); redessiner();
      };
      sh.querySelector('[data-save]').onclick = () => {
        relire();
        if (w.items.length + w.pieces.length < 2) { UI.toast('Choisis au moins deux pièces'); return; }
        const data = {
          nom: w.nom || nomLibre('Tenue'), moods: w.moods.slice(), mood: w.moods[0],
          saisons: saisonsW().slice(), items: w.items.slice(), pieces: w.pieces.length ? w.pieces.slice() : null
        };
        if (id) {
          Store.put('outfits', id, data);
          UI.toast('Tenue enregistrée');
        } else {
          const deja = tenueIdentique(data);
          if (deja) { UI.toast('Déjà dans tes tenues : ' + (deja.nom || 'Tenue')); return; }
          Store.add('outfits', Object.assign({ nbPorte: 0, porteLe: null, favori: false, note: '', source: preset.source || null }, data));
          UI.toast('Tenue enregistrée');
        }
        UI.closeSheet(); UI.haptic('success');
        view = 'jour'; render();
        choisirLeJour();
      };
      const sup = sh.querySelector('[data-sup]');
      if (sup) sup.onclick = async () => {
        if (!await UI.confirmSheet('Supprimer ?', 'La tenue disparaît, les vêtements restent.', true)) { editeur(id); return; }
        Store.del('outfits', id); UI.closeSheet(); render(); choisirLeJour();
      };
    }
  }

  /* ============================================================
     Ajout d'un vêtement avec reconnaissance
     ============================================================ */
  /* La reconnaissance ratait souvent la categorie et sortait des
     couleurs approximatives. Trois corrections :
       - on nomme le type exact avant de le classer, ce qui force
         le modele a regarder la piece plutot qu'a deviner ;
       - la couleur est demandee en francais ET en hexadecimal, et
         les deux doivent correspondre ;
       - la photo part en meilleure definition. */
  const GARMENT_SCHEMA = AI.T.obj({
    type: AI.T.str('Le type exact du vetement en un ou deux mots : t-shirt, chemise, pull, sweat, jean, chino, short, jupe, robe, veste, manteau, basket, botte, chaussure de ville, casquette, echarpe, ceinture, sac…'),
    nom: AI.T.str('Nom court et parlant, en francais : matiere ou motif + type + couleur. Exemple : chemise en lin beige'),
    slot: AI.T.enu(['haut', 'bas', 'chaussures', 'veste', 'sousvetement', 'chaussettes', 'accessoire'], 'La categorie deduite du type'),
    couleur_nom: AI.T.str('La couleur principale en francais courant : beige, bleu marine, blanc casse…'),
    couleurs: AI.T.arr(AI.T.str('Code hexadecimal exact, ex. #2C3E50'), 'Une a trois couleurs dominantes, la principale en premier'),
    motif: AI.T.str('uni, raye, carreaux, imprime, jean brut, delave, ou autre'),
    matiere: AI.T.str('Matiere apparente'),
    marque: AI.T.str('Marque si un logo est nettement lisible, sinon chaine vide'),
    styles: AI.T.arr(AI.T.enu(['chill', 'soiree', 'classe', 'oldmoney', 'sport'], ''), 'Registres qui conviennent'),
    saisons: AI.T.arr(AI.T.enu(['printemps', 'ete', 'automne', 'hiver'], ''), ''),
    chaleur: AI.T.int('De 1 (tres leger, un t-shirt) a 5 (tres chaud, une doudoune)'),
    pluie: AI.T.bool('Convient sous la pluie')
  }, ['type', 'nom', 'slot', 'couleur_nom', 'couleurs', 'chaleur']);

  const PROMPT_VETEMENT =
    "Tu remplis la fiche d'un vetement dans un dressing numerique.\n\n" +
    "Methode, dans cet ordre :\n" +
    "1. Nomme d'abord le type exact de la piece (t-shirt, chemise, pull, jean, veste, basket, casquette…).\n" +
    "2. Deduis-en la categorie : un t-shirt, une chemise, un pull, un sweat et un polo sont des « haut » ; " +
    "un jean, un chino, un pantalon, un short et une jupe sont des « bas » ; " +
    "une veste, un blouson, un manteau et un blazer sont des « veste » ; " +
    "les baskets, bottes et chaussures de ville sont des « chaussures » ; " +
    "casquettes, bonnets, echarpes, ceintures, sacs, montres et bijoux sont des « accessoire ».\n" +
    "3. Donne la couleur principale en francais courant, puis son code hexadecimal. Les deux doivent decrire la meme couleur : " +
    "si tu ecris « bleu marine », le code doit etre sombre. Prends la couleur du tissu, pas celle du fond ni de l'ombre.\n" +
    "4. Estime la chaleur d'apres l'epaisseur visible du tissu.\n\n" +
    "Si plusieurs vetements sont visibles, ne decris que celui du premier plan. " +
    "N'invente pas de marque : si aucun logo n'est nettement lisible, laisse le champ vide. Reponds en francais.";

  /* Un seul chemin de reconnaissance, utilise a l'ajout et au
     bouton « relancer l'IA » de la fiche. */
  async function reconnaitre(image) {
    const meta = await AI.vision([image], PROMPT_VETEMENT, GARMENT_SCHEMA, { cache: false, temperature: 0.2 });
    const slots = SEED.GARMENT_SLOTS.map((x) => x.id);
    if (slots.indexOf(meta.slot) < 0) meta.slot = devinerSlot(meta.type);
    meta.couleurs = (meta.couleurs || []).map((c) => safeHex(c)).slice(0, 4);
    if (!meta.couleurs.length) meta.couleurs = ['#888888'];
    if (!meta.nom) meta.nom = [meta.type, meta.couleur_nom].filter(Boolean).join(' ') || 'Piece';
    meta.chaleur = Math.max(1, Math.min(5, Number(meta.chaleur) || 3));
    if (meta.marque === 'chaine vide') meta.marque = '';
    return meta;
  }

  /* Filet de securite quand le modele renvoie une categorie hors
     liste : on retombe sur le type, qui lui est presque toujours bon. */
  const MOTS_SLOT = [
    ['chaussures', /basket|sneaker|botte|chaussure|mocassin|derby|sandale|tong|escarpin/i],
    ['veste',      /veste|blouson|manteau|parka|doudoune|blazer|trench|gilet/i],
    ['bas',        /jean|pantalon|chino|short|jupe|jogging|bermuda|legging/i],
    ['chaussettes', /chaussette|socquette/i],
    ['sousvetement', /calecon|boxer|slip|sous-vetement|maillot de corps/i],
    ['accessoire', /casquette|bonnet|echarpe|ceinture|sac|montre|lunette|bijou|chapeau|gant|cravate/i],
    ['haut',       /t-shirt|tee-shirt|chemise|pull|sweat|polo|debardeur|hoodie|robe|top/i]
  ];
  function devinerSlot(type) {
    /* Mots entiers, sans accents, le plus tôt dans le nom l'emporte
       (Vis.slotDe) ; l'ancienne liste reste en repli. */
    const v = global.Vis && typeof Vis.slotDe === 'function' ? Vis.slotDe(type) : null;
    if (v) return v;
    const t = String(type || '');
    for (const [slot, re] of MOTS_SLOT) if (re.test(t)) return slot;
    return 'haut';
  }

  /* `slotVoulu` force la categorie quand on ajoute depuis une
     categorie precise : sans ca, l'IA reclassait la piece ailleurs
     et elle disparaissait de la liste qu'on venait d'ouvrir. */
  function addGarment(slotVoulu) {
    /* Photos.choisir demande d'abord la source : appareil photo,
       photothèque ou fichiers. Avant, le système tranchait seul et
       on tombait rarement là où on voulait. */
    Photos.choisir(async (files) => {
      files = [].concat(files || []);
      if (!files.length) return;
      UI.openSheet('<div class="mbody">' + UI.thinking((AI.available() ? 'Analyse de ' : 'Enregistrement de ') +
        files.length + ' photo' + (files.length > 1 ? 's' : '') + '…') + '</div>');
      let n = 0, dernier = null, reconnu = false;
      for (const f of files) {
        try {
          /* 1400 px : la definition d'origine etait trop basse pour
             que le modele distingue une maille d'un tissage. */
          const small = await AI.shrink(f, 1400, 0.86);
          const saved = await Photos.save(small, 'garments');
          let meta = { nom: 'Pièce ' + (garments().length + 1), slot: slotVoulu || 'haut', couleurs: ['#888888'], styles: ['chill'], chaleur: 3 };
          reconnu = false;
          if (AI.available()) {
            try { meta = await reconnaitre(small); reconnu = true; } catch (e) { console.warn(e); }
          }
          if (slotVoulu) meta.slot = slotVoulu;
          dernier = Store.add('garments', Object.assign({ photo: saved.id, photoUrl: saved.url || null, ports: 0, sale: false }, meta));
          n++;
        } catch (e) { console.warn(e); }
      }
      UI.closeSheet();
      if (n && global.Game) Game.award('vetement', 5);
      view = 'penderie'; render();
      if (!n) { UI.toast('Aucune pièce ajoutée, réessaie avec une autre photo'); return; }
      /* Une seule pièce : sa fiche s'ouvre, pour vérifier ce que l'IA a
         lu (ou nommer la pièce si elle n'a rien lu). */
      if (n === 1 && dernier) {
        openGarment(dernier.id);
        UI.toast(reconnu ? 'Pièce ajoutée : vérifie et enregistre' : 'Pièce ajoutée : donne-lui un nom');
      } else UI.toast(n + ' pièces ajoutées');
    }, { multiple: true });
  }

  /* ============================================================
     La fiche d'un vetement

     Tout est modifiable : la categorie, les couleurs une par une,
     la matiere, les styles, les saisons, la chaleur, la pluie et
     la photo. L'IA propose, elle ne decide pas, et une categorie
     fausse se corrige en deux touches.
     ============================================================ */
  const SAISONS = [
    { id: 'printemps', nom: 'Printemps' }, { id: 'ete', nom: 'Été' },
    { id: 'automne', nom: 'Automne' }, { id: 'hiver', nom: 'Hiver' }
  ];
  const CHALEURS = ['Très léger', 'Léger', 'Moyen', 'Chaud', 'Très chaud'];

  function openGarment(id, brouillon) {
    const g = Store.find('garments', id);
    if (!g) return;

    /* Copie de travail : on n'ecrit dans le stock qu'a l'enregistrement.
       Un brouillon (repli apres un echec de l'IA) reprend la saisie
       en cours au lieu de la perdre. */
    const w = brouillon || {
      nom: g.nom || '',
      slot: g.slot || 'haut',
      couleurs: (g.couleurs && g.couleurs.length ? g.couleurs.slice() : ['#888888']),
      matiere: g.matiere || '',
      marque: g.marque || '',
      styles: (g.styles || []).slice(),
      saisons: (g.saisons || []).slice(),
      chaleur: Number(g.chaleur) || 3,
      pluie: !!g.pluie,
      sale: !!g.sale,
      details: false
    };
    const aPhoto = !!(g.photo || g.photoUrl);

    const chip = (actif, attr, val, texte, extra) =>
      '<button class="chip' + (actif ? ' on' : '') + '" aria-pressed="' + !!actif + '" data-' + attr + '="' + UI.attr(val) + '">' + (extra || '') + UI.esc(texte) + '</button>';

    /* L'essentiel d'abord (nom, laverie, catégorie, couleurs, saisons) ;
       le style, la chaleur, la pluie, la matière et la marque dans
       « Détails », replié : l'IA les a remplis, on y revient rarement. */
    const ports = Number(g.ports) || 0;
    const resumeDetails = () => [w.styles.map(moodName).join(', '), CHALEURS[w.chaleur - 1], w.pluie ? 'pluie' : '', w.matiere]
      .filter(Boolean).join(' · ');
    const corps = () =>
      '<div class="mbody vv-fiche">' +
        '<label class="field"><span>Nom</span><input type="text" data-nom value="' + UI.attr(w.nom) + '" placeholder="Chemise en lin beige"></label>' +

        '<h4 class="ftitre">Laverie</h4>' +
        '<div class="chips vv-etat">' + chip(!w.sale, 'etat', 'propre', 'Propre', Icon('check', 14) + ' ') +
          chip(w.sale, 'etat', 'sale', 'Au sale', Icon('water', 14) + ' ') + '</div>' +
        '<p class="vv-note">' + (w.sale ? 'La tenue du jour l\'évite jusqu\'à la lessive.'
          : ports ? maj1(texteports(ports)) + (seuilDe(w) ? ', au sale après ' + seuilDe(w) + '.' : '.')
            : 'Pas encore de port depuis la lessive.') + '</p>' +

        '<h4 class="ftitre">Catégorie</h4>' +
        '<div class="chips">' + SEED.GARMENT_SLOTS.map((sl) => chip(w.slot === sl.id, 'slot', sl.id, sl.nom)).join('') + '</div>' +

        '<h4 class="ftitre">Couleurs</h4>' +
        '<div class="couleurs" data-cols>' +
          w.couleurs.map((c, i) =>
            '<label class="pastille" style="background:' + UI.attr(c) + '">' +
              '<input type="color" data-col="' + i + '" value="' + UI.attr(safeHex(c)) + '">' +
              '<button class="x" data-delcol="' + i + '" aria-label="Retirer">' + Icon('close', 12) + '</button>' +
            '</label>').join('') +
          (w.couleurs.length < 4 ? '<button class="pastille add" data-addcol>' + Icon('plus', 18) + '</button>' : '') +
        '</div>' +
        /* Trois façons de corriger une couleur, parce qu'aucune ne
           suffit seule : la pipette sur la photo quand elle existe,
           la palette des teintes de vêtements, et le nuancier du
           téléphone en touchant la pastille. */
        '<div class="btnrow" style="margin-top:10px">' +
          ((g.photo || g.photoUrl) ? '<button class="btn sm" data-pipette>' + Icon('pipette', 15) + 'Pipette</button>' : '') +
          '<button class="btn sm" data-palette>' + Icon('palette', 15) + 'Palette</button>' +
        '</div>' +

        '<h4 class="ftitre">Saisons</h4>' +
        '<div class="chips">' + SAISONS.map((x) => chip(w.saisons.indexOf(x.id) >= 0, 'saison', x.id, x.nom)).join('') + '</div>' +

        '<details class="repli vv-details"' + (w.details ? ' open' : '') + '>' +
        '<summary><span class="tx"><b>Détails</b><small>' + UI.esc(resumeDetails() || 'Style, chaleur, pluie, matière, marque') + '</small></span>' +
          '<span class="rchev">' + Icon('next', 16) + '</span></summary><div class="rcorps">' +
        '<h4 class="ftitre">Style</h4>' +
        '<div class="chips">' + SEED.MOODS.map((m) => chip(w.styles.indexOf(m.id) >= 0, 'style', m.id, m.nom)).join('') + '</div>' +

        '<h4 class="ftitre">Chaleur</h4>' +
        '<div class="chips">' + CHALEURS.map((n, i) => chip(w.chaleur === i + 1, 'chaleur', i + 1, n)).join('') + '</div>' +

        '<h4 class="ftitre">Et aussi</h4>' +
        '<div class="chips">' + chip(w.pluie, 'pluie', '1', 'Va sous la pluie', Icon('water', 14) + ' ') + '</div>' +

        '<label class="field" style="margin-top:14px"><span>Matière</span><input type="text" data-mat value="' + UI.attr(w.matiere) + '" placeholder="Coton, lin, laine…"></label>' +
        '<label class="field"><span>Marque</span><input type="text" data-marque value="' + UI.attr(w.marque) + '" placeholder="Facultatif"></label>' +
        '</div></details>' +

        '<button class="btn primary block lg" style="margin-top:18px" data-save>' + Icon('check', 18) + 'Enregistrer</button>' +
        '<div class="btnrow" style="margin-top:8px">' +
          (aPhoto ? '<button class="btn grow" data-reia>' + Icon('sparkle', 16) + 'Relancer l\'IA</button>' : '') +
          '<button class="btn grow" data-rephoto>' + Icon('camera', 16) + (aPhoto ? 'Changer la photo' : 'Ajouter une photo') + '</button>' +
        '</div>' +
        '<button class="btn danger block" style="margin-top:8px" data-del>' + Icon('trash', 16) + 'Supprimer ce vêtement</button>' +
      '</div>';

    /* Sans photo, la pièce de la banque qui lui correspond, posée sur
       le verre : la fiche ne s'ouvre plus sur un champ de saisie. */
    const entete = () => aPhoto ? '<div class="mimg cover">' + Photos.img(g) + '</div>'
      : '<div class="vv-tete"><span class="vv-vis">' + visuelPiece(Object.assign({}, g, { nom: w.nom, slot: w.slot, couleurs: w.couleurs })) + '</span>' +
        '<span class="vv-sans">Sans photo</span></div>';

    UI.openSheet(entete() + corps(), { onMount: monter });

    async function monter(sh) {
      await Photos.hydrate(sh);

      const relire = () => {
        const el = (sel) => sh.querySelector(sel);
        w.nom = el('[data-nom]').value.trim();
        w.matiere = el('[data-mat]').value.trim();
        w.marque = el('[data-marque]').value.trim();
      };
      const redessiner = () => {
        relire();
        const body = sh.querySelector('.mbody');
        body.outerHTML = corps();
        const tete = sh.querySelector('.vv-tete');
        if (tete) tete.outerHTML = entete();
        monter(sh);
      };

      const det = sh.querySelector('.vv-details');
      if (det) det.ontoggle = () => { w.details = det.open; };
      sh.querySelectorAll('[data-etat]').forEach((b) => b.onclick = () => {
        const sale = b.dataset.etat === 'sale';
        if (sale === w.sale) return;
        w.sale = sale; UI.haptic('tick'); redessiner();
      });
      sh.querySelectorAll('[data-slot]').forEach((b) => b.onclick = () => { w.slot = b.dataset.slot; redessiner(); });
      sh.querySelectorAll('[data-style]').forEach((b) => b.onclick = () => { bascule(w.styles, b.dataset.style); redessiner(); });
      sh.querySelectorAll('[data-saison]').forEach((b) => b.onclick = () => { bascule(w.saisons, b.dataset.saison); redessiner(); });
      sh.querySelectorAll('[data-chaleur]').forEach((b) => b.onclick = () => { w.chaleur = Number(b.dataset.chaleur); redessiner(); });
      const bp = sh.querySelector('[data-pluie]');
      if (bp) bp.onclick = () => { w.pluie = !w.pluie; redessiner(); };

      sh.querySelectorAll('[data-col]').forEach((inp) => {
        inp.oninput = () => {
          w.couleurs[Number(inp.dataset.col)] = inp.value;
          inp.parentNode.style.background = inp.value;
        };
      });
      sh.querySelectorAll('[data-delcol]').forEach((b) => b.onclick = (e) => {
        e.preventDefault(); e.stopPropagation();
        if (w.couleurs.length <= 1) return;
        w.couleurs.splice(Number(b.dataset.delcol), 1); redessiner();
      });
      const add = sh.querySelector('[data-addcol]');
      if (add) add.onclick = () => { w.couleurs.push('#cccccc'); redessiner(); };

      const pip = sh.querySelector('[data-pipette]');
      if (pip) pip.onclick = () => pipette(g, (hex) => {
        if (!w.couleurs.length || w.couleurs[0] === '#888888' || w.couleurs[0] === '#cccccc') w.couleurs[0] = hex;
        else if (w.couleurs.length < 4) w.couleurs.push(hex);
        else w.couleurs[w.couleurs.length - 1] = hex;
        redessiner();
      });
      const pal = sh.querySelector('[data-palette]');
      if (pal) pal.onclick = () => choisirDansPalette((hex) => {
        if (w.couleurs.length < 4) w.couleurs.push(hex); else w.couleurs[w.couleurs.length - 1] = hex;
        redessiner();
      });

      sh.querySelector('[data-save]').onclick = () => {
        relire();
        Store.put('garments', id, {
          nom: w.nom || 'Pièce', slot: w.slot, couleurs: w.couleurs,
          matiere: w.matiere, marque: w.marque, styles: w.styles,
          saisons: w.saisons, chaleur: w.chaleur, pluie: w.pluie,
          sale: w.sale, ports: w.sale === !!g.sale ? ports : (w.sale ? Math.max(ports, seuilDe(w) || 1) : 0)
        });
        UI.closeSheet(); UI.haptic('success'); UI.toast('Enregistré'); render();
        if (w.sale !== !!g.sale) choisirLeJour();
      };

      sh.querySelector('[data-del]').onclick = async () => {
        const touchees = outfits().filter((o) => (o.items || []).indexOf(id) >= 0);
        const nb = touchees.length;
        const sur = await UI.confirmSheet('Supprimer ?', nb
          ? 'Ce vêtement est utilisé dans ' + nb + ' tenue' + (nb > 1 ? 's' : '') + '. Il disparaît de la penderie et en sera retiré.'
          : 'Ce vêtement disparaît de la penderie.', true);
        if (!sur) { openGarment(id); return; }
        await Photos.del(g.photo);
        Store.del('garments', id);
        retirerDesTenues(id, touchees);
        UI.closeSheet(); render();
      };

      sh.querySelector('[data-rephoto]').onclick = () => {
        Photos.choisir(async (f) => {
          if (!f) return;
          UI.toast('Enregistrement…');
          const petite = await AI.shrink(f, 1400, 0.85);
          const saved = await Photos.save(petite, 'garments');
          if (g.photo) await Photos.del(g.photo);
          Store.put('garments', id, { photo: saved.id, photoUrl: saved.url || null });
          render(); openGarment(id);
        });
      };

      /* Sans IA, on garde la main : le repli rouvre la fiche avec ce
         qui a deja ete saisi, le curseur dans le nom. */
      const aLaMain = () => {
        relire();
        const copie = JSON.parse(JSON.stringify(w));
        return { nom: 'Ajouter la pièce à la main', faire: () => {
          openGarment(id, copie);
          setTimeout(() => { const n = document.querySelector('#sheet [data-nom]'); if (n) n.focus(); }, 60);
        } };
      };
      const reia = sh.querySelector('[data-reia]');
      if (reia) reia.onclick = async () => {
        if (!AI.available()) return UI.echecIA('NO_KEY', { titre: 'Reconnaître une pièce demande une clé IA', repli: aLaMain() });
        /* Photos.pourIA ramene la photo en data:, qu'elle vienne de
           l'appareil ou du compte. Une URL https etait ignoree par
           l'API de vision : le modele repondait sans rien voir. */
        const src = await Photos.pourIA(g);
        if (!src) { UI.toast('Pas de photo à analyser'); return; }
        UI.toast('Analyse…');
        try {
          const meta = await reconnaitre(src);
          Object.assign(w, {
            nom: meta.nom || w.nom, slot: meta.slot || w.slot,
            couleurs: (meta.couleurs && meta.couleurs.length ? meta.couleurs : w.couleurs),
            matiere: meta.matiere || w.matiere,
            styles: meta.styles || w.styles, saisons: meta.saisons || w.saisons,
            chaleur: meta.chaleur || w.chaleur, pluie: meta.pluie != null ? meta.pluie : w.pluie
          });
          redessiner();
          UI.toast('Propositions mises à jour, vérifie et enregistre');
        } catch (e) { UI.echecIA(e, { titre: "La pièce n'a pas pu être analysée", repli: aLaMain() }); }
      };
    }
  }

  /* ============================================================
     La pipette

     On affiche la photo du vêtement, on touche le tissu, on
     récupère la couleur exacte. C'est plus juste que n'importe
     quelle description et plus rapide que n'importe quel nuancier :
     la couleur vient de l'objet lui-même.

     La valeur retenue est la moyenne d'un petit carré autour du
     doigt, pas le pixel exact : sur une photo, un pixel isolé peut
     être un reflet ou une ombre.
     ============================================================ */
  async function pipette(g, onChoix) {
    const src = await Photos.pourIA(g);
    if (!src) { UI.toast('Pas de photo'); return; }

    UI.openSheet(
      '<div class="mbody" style="padding-top:6px">' +
        '<h2 style="font-size:21px;margin-bottom:2px">Touche la couleur</h2>' +
        '<p class="muted" style="font-size:13px;margin-bottom:12px">Appuie sur le tissu, la teinte est relevée sur place.</p>' +
        '<div class="pipettebox"><canvas data-cv></canvas><span class="viseur" data-viseur hidden></span></div>' +
        '<div class="apercu-couleur" data-apercu hidden>' +
          '<span class="pastille" data-pst></span>' +
          '<b data-hex></b>' +
          '<button class="btn sm primary" data-ok>Choisir</button>' +
        '</div>' +
      '</div>',
      { onMount: (sh) => {
          const cv = sh.querySelector('[data-cv]');
          const ctx2d = cv.getContext('2d', { willReadFrequently: true });
          const viseur = sh.querySelector('[data-viseur]');
          const zone = sh.querySelector('[data-apercu]');
          const pst = sh.querySelector('[data-pst]');
          const hexEl = sh.querySelector('[data-hex]');
          let choisi = null;

          const im = new Image();
          im.crossOrigin = 'anonymous';
          im.onload = () => {
            const L = 640;
            const r = Math.min(1, L / Math.max(im.width, im.height));
            cv.width = Math.round(im.width * r);
            cv.height = Math.round(im.height * r);
            ctx2d.drawImage(im, 0, 0, cv.width, cv.height);
          };
          im.src = src;

          const relever = (ev) => {
            const p = ev.touches ? ev.touches[0] : ev;
            const b = cv.getBoundingClientRect();
            const x = Math.round((p.clientX - b.left) / b.width * cv.width);
            const y = Math.round((p.clientY - b.top) / b.height * cv.height);
            if (x < 0 || y < 0 || x >= cv.width || y >= cv.height) return;

            /* Moyenne sur un carré de neuf pixels : un pixel isolé
               peut être un reflet ou une poussière. */
            const t = 3;
            const d = ctx2d.getImageData(Math.max(0, x - t), Math.max(0, y - t), t * 2 + 1, t * 2 + 1).data;
            let R = 0, G = 0, B = 0, n = 0;
            for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; n++; }
            const hex = '#' + [R / n, G / n, B / n].map((v) =>
              Math.round(v).toString(16).padStart(2, '0')).join('');

            choisi = hex;
            viseur.hidden = false;
            viseur.style.left = ((p.clientX - b.left) / b.width * 100) + '%';
            viseur.style.top = ((p.clientY - b.top) / b.height * 100) + '%';
            viseur.style.background = hex;
            zone.hidden = false;
            pst.style.background = hex;
            hexEl.textContent = hex.toUpperCase();
            UI.haptic('tick');
          };

          cv.addEventListener('pointerdown', relever);
          cv.addEventListener('pointermove', (e) => { if (e.buttons) relever(e); });
          cv.addEventListener('touchmove', (e) => { e.preventDefault(); relever(e); }, { passive: false });

          sh.querySelector('[data-ok]').onclick = () => {
            if (!choisi) return;
            UI.closeSheet();
            onChoix(choisi);
          };
        } }
    );
  }

  /* Les teintes qu'on trouve vraiment dans une garde-robe. Plus
     rapide qu'un nuancier complet, et le résultat est meilleur :
     personne n'a de pantalon fuchsia électrique. */
  const PALETTE = [
    ['Noir', '#16181B'], ['Anthracite', '#33373C'], ['Gris', '#8A8F96'], ['Gris clair', '#C6CBD1'],
    ['Blanc', '#F5F4F1'], ['Écru', '#E9E1D3'], ['Beige', '#D5C3A5'], ['Camel', '#B08A5F'],
    ['Marron', '#6B4A2E'], ['Chocolat', '#41291A'], ['Kaki', '#6E6B4A'], ['Olive', '#4C5233'],
    ['Vert forêt', '#2C4A38'], ['Vert sauge', '#9BAE97'], ['Bleu marine', '#1E2A43'], ['Bleu jean', '#3E5A82'],
    ['Bleu clair', '#9EB8D4'], ['Bordeaux', '#5C1F27'], ['Rouge', '#B02A2A'], ['Rouille', '#A9552F'],
    ['Moutarde', '#C79A32'], ['Rose poudré', '#DDB6B1'], ['Violet', '#4A3A63'], ['Crème', '#F0E7D6']
  ];

  /* ============================================================
     La roue chromatique

     Le nuancier de vingt-quatre teintes allait vite mais fermait
     la porte : impossible d'attraper le bleu exact d'une chemise
     qui n'y figurait pas.

     Ici, c'est la roue complete. La teinte tourne autour du
     centre, la saturation part du centre vers le bord, et un
     curseur sous la roue regle la luminosite. On pose le doigt et
     on le deplace : la couleur suit en direct.

     Les vingt-quatre teintes restent dessous, en acces rapide,
     parce que neuf fois sur dix c'est l'une d'elles.
     ============================================================ */
  function hsl2hex(h, s2, l) {
    const a = s2 * Math.min(l, 1 - l);
    const f = (n) => {
      const k = (n + h / 30) % 12;
      const c = l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
      return Math.round(255 * c).toString(16).padStart(2, '0');
    };
    return '#' + f(0) + f(8) + f(4);
  }

  function choisirDansPalette(onChoix, depart) {
    let teinte = 210, sat = 0.7, lum = 0.5;

    UI.openSheet(
      '<div class="mtete" style="--t1:#6D4B9E;--t2:#C86FA8">' +
        '<h2>Choisis ta couleur</h2>' +
        '<p>Fais glisser sur la roue, puis règle la clarté.</p>' +
      '</div>' +
      '<div class="mbody">' +
        '<div class="roue-couleur">' +
          '<canvas data-roue width="320" height="320"></canvas>' +
          '<span class="curseur" data-cur></span>' +
        '</div>' +
        '<input type="range" class="jauge-lum" data-lum min="6" max="94" value="50">' +
        '<div class="apercu-couleur ouvert">' +
          '<span class="pastille" data-pst></span>' +
          '<b data-hex>#3E5A82</b>' +
          '<button class="btn sm primary" data-ok>Choisir</button>' +
        '</div>' +
        '<h4 class="ftitre">Teintes courantes</h4>' +
        '<div class="nuancier">' + PALETTE.map(([nom, hex]) =>
          '<button class="teinte" data-hex="' + hex + '" style="--c:' + hex + '">' +
            '<span></span><small>' + UI.esc(nom) + '</small></button>').join('') + '</div>' +
      '</div>',
      { onMount: (sh) => {
          const cv = sh.querySelector('[data-roue]');
          const c2 = cv.getContext('2d');
          const cur = sh.querySelector('[data-cur]');
          const pst = sh.querySelector('[data-pst]');
          const hexEl = sh.querySelector('[data-hex]');
          const lumEl = sh.querySelector('[data-lum]');
          const R = cv.width / 2;

          /* On peint la roue une fois, pixel par pixel : c'est le
             seul moyen d'avoir un vrai degre de saturation continu
             du centre vers le bord. */
          function peindre(l) {
            const im = c2.createImageData(cv.width, cv.height);
            const d = im.data;
            for (let y = 0; y < cv.height; y++) {
              for (let x = 0; x < cv.width; x++) {
                const dx = x - R, dy = y - R;
                const r = Math.sqrt(dx * dx + dy * dy);
                const k = (y * cv.width + x) * 4;
                if (r > R) { d[k + 3] = 0; continue; }
                const h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
                const sv = Math.min(1, r / R);
                const hex = hsl2hex(h, sv, l);
                d[k] = parseInt(hex.slice(1, 3), 16);
                d[k + 1] = parseInt(hex.slice(3, 5), 16);
                d[k + 2] = parseInt(hex.slice(5, 7), 16);
                d[k + 3] = r > R - 1.5 ? Math.round(255 * (R - r) / 1.5) : 255;
              }
            }
            c2.putImageData(im, 0, 0);
          }

          function majAffichage() {
            const hex = hsl2hex(teinte, sat, lum);
            pst.style.background = hex;
            hexEl.textContent = hex.toUpperCase();
            cur.style.background = hex;
            const rad = teinte * Math.PI / 180;
            cur.style.left = (50 + Math.cos(rad) * sat * 50) + '%';
            cur.style.top = (50 + Math.sin(rad) * sat * 50) + '%';
          }

          function viser(ev) {
            const p = ev.touches ? ev.touches[0] : ev;
            const b = cv.getBoundingClientRect();
            const dx = (p.clientX - b.left) / b.width * cv.width - R;
            const dy = (p.clientY - b.top) / b.height * cv.height - R;
            const r = Math.sqrt(dx * dx + dy * dy);
            teinte = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
            sat = Math.min(1, r / R);
            majAffichage();
            UI.haptic('tick');
          }

          cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); viser(e); });
          cv.addEventListener('pointermove', (e) => { if (e.buttons) viser(e); });
          cv.addEventListener('touchmove', (e) => { e.preventDefault(); viser(e); }, { passive: false });

          lumEl.oninput = () => { lum = Number(lumEl.value) / 100; peindre(lum); majAffichage(); };

          if (depart && /^#[0-9a-f]{6}$/i.test(depart)) {
            const r0 = parseInt(depart.slice(1, 3), 16) / 255;
            const g0 = parseInt(depart.slice(3, 5), 16) / 255;
            const b0 = parseInt(depart.slice(5, 7), 16) / 255;
            const mx = Math.max(r0, g0, b0), mn = Math.min(r0, g0, b0);
            lum = (mx + mn) / 2;
            const dd = mx - mn;
            sat = dd === 0 ? 0 : dd / (1 - Math.abs(2 * lum - 1));
            if (dd !== 0) {
              teinte = mx === r0 ? ((g0 - b0) / dd % 6) : (mx === g0 ? (b0 - r0) / dd + 2 : (r0 - g0) / dd + 4);
              teinte = (teinte * 60 + 360) % 360;
            }
            lumEl.value = Math.round(lum * 100);
          }
          peindre(lum);
          majAffichage();

          sh.querySelector('[data-ok]').onclick = () => {
            UI.closeSheet(); UI.haptic('select'); onChoix(hsl2hex(teinte, sat, lum));
          };
          sh.querySelectorAll('[data-hex][style]').forEach((b) => b.onclick = () => {
            UI.closeSheet(); UI.haptic('select'); onChoix(b.dataset.hex);
          });
        } }
    );
  }

  const bascule = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); };
  const safeHex = (c) => /^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? c : '#888888';

  /* ============================================================
     Composition
     ============================================================ */
  /* ============================================================
     Ce qui n'a pas sa place

     Un jogging dans une tenue « classe » ou « old money » n'est
     pas une approximation, c'est une faute. Le score ne suffit
     pas : une pièce mal notée finit quand même par sortir si le
     vestiaire est petit. Ces registres appliquent donc une
     exclusion sèche, pas une pénalité.
     ============================================================ */
  const HABILLE = ['classe', 'oldmoney'];
  const BANNIS = /jogging|surv[eê]tement|jogg|short|sweat|capuche|hoodie|training|running|basket de sport|claquette|tong/i;

  function interdit(g, mood) {
    if (!mood || mood === 'random') return false;
    const nom = String(g.nom || '');
    const styles = g.styles || [];

    if (HABILLE.indexOf(mood) >= 0) {
      if (BANNIS.test(nom)) return true;
      /* Une pièce marquée « sport » et rien d'autre n'a rien à
         faire dans un registre habillé. */
      if (styles.length && styles.indexOf(mood) < 0 && styles.indexOf('sport') >= 0) return true;
    }
    if (mood === 'soiree' && /jogging|surv[eê]tement|short|claquette|tong/i.test(nom)) return true;
    if (mood === 'sport' && /costume|blazer|mocassin|derby|cravate/i.test(nom)) return true;
    return false;
  }

  /* Les pièces portées ces dix derniers jours, calculées une fois
     par composition : « Je la porte » note les pièces de la tenue. */
  function piecesRecentes() {
    const cut = Date.now() - 10 * 864e5;
    const s = new Set();
    Store.history('tenue', 200).forEach((h) => {
      if ((h.at || 0) < cut || !h.payload) return;
      (h.payload.items || []).forEach((id) => s.add(id));
      if (h.payload.id) s.add(h.payload.id);
    });
    return s;
  }

  function buildOutfit(mood) {
    const wx = meteoConnue();
    const cj = contexteJour();
    const temp = wx ? (cj.bas <= cj.ressenti - 4 ? (cj.ressenti + cj.bas) / 2 : cj.ressenti) : 16;
    const fraisLeSoir = wx && Math.min(cj.ressenti, cj.bas) < 15;
    const saison = (ctx && ctx.season) || UI.day.season();
    /* La neige compte comme la pluie, et un après-midi pluvieux
       aussi, même s'il fait sec au réveil. */
    const rain = cj.pluie;

    /* Chaleur cible : 1 quand il fait 30 degres, 5 quand il gele. */
    const targetWarm = cibleChaleur(temp);
    const recentes = piecesRecentes();

    function score(g) {
      let s = 50;
      /* Le registre pèse lourd : une pièce du bon style doit sortir
         presque toujours, sinon on retrouve un pantalon à pinces
         dans une tenue de sport. */
      if (mood && mood !== 'random' && g.styles && g.styles.indexOf(mood) >= 0) s += 55;
      else if (mood && mood !== 'random') s -= 28;
      if (g.chaleur) s -= Math.abs(g.chaleur - targetWarm) * 9;
      if (rain && g.pluie === false) s -= 22;
      if (g.saisons && g.saisons.length && g.saisons.indexOf(saison) < 0) s -= 18;
      if (recentes.has(g.id)) s *= 0.55;
      return Math.max(1, s);
    }

    const items = [];
    /* Une pièce au sale ne sort que s'il n'y a rien de propre. */
    const propresDe = (l) => { const p = l.filter((g) => !estSale(g)); return p.length ? p : l; };
    ['haut', 'bas', 'chaussures'].forEach((slot) => {
      const pool = propresDe(bySlot(slot).filter((g) => !interdit(g, mood)));
      if (!pool.length) return;
      /* Un plancher bas : un t-shirt ne sort presque plus dans une
         combinaison « classe » tant qu'il y a une chemise propre. */
      const pick = Roulette.pick(pool, { weight: score, sharpness: 2.6, floor: 0.02 });
      if (pick) items.push(pick.id);
    });
    if (temp < 15 || fraisLeSoir || rain) {
      const vestes = propresDe(bySlot('veste').filter((g) => !interdit(g, mood)));
      if (vestes.length) { const v = Roulette.pick(vestes, { weight: score }); if (v) items.push(v.id); }
    }
    const acc = bySlot('accessoire').filter((g) => !interdit(g, mood));
    if (acc.length && Math.random() < 0.6) {
      const a = Roulette.pick(acc, { weight: score });
      if (a) items.push(a.id);
    }
    return { mood: mood === 'random' ? SEED.MOODS[(Math.random() * SEED.MOODS.length) | 0].id : mood, items: items, nom: 'Tenue du jour' };
  }

  /* Le portrait enregistré dans les réglages (conservé pour le
     compte, plus utilisé pour fabriquer des images). */
  async function definirPortrait() {
    return new Promise((resolve) => {
      Photos.choisir(async (f) => {
        if (!f) { resolve(null); return; }
        UI.toast('Enregistrement…');
        const saved = await Photos.save(f, 'garments', 900);
        Store.set('portraitPhoto', saved.id);
        Store.set('portraitPhotoUrl', saved.url || null);
        UI.toast('Photo enregistrée');
        /* Les Réglages peuvent appeler cette fonction alors que la
           page Tenues n'est pas montée : pas de racine, pas de
           redessin. */
        if (root) render();
        resolve(saved.id);
      });
    });
  }

  async function portraitSource() {
    const id = Store.get('portraitPhoto', null);
    const url = Store.get('portraitPhotoUrl', null);
    if (url) return url;
    if (id) return await Photos.get(id);
    return null;
  }

  /* ============================================================
     Interactions
     ============================================================ */
  function bind() {
    root.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => { view = b.dataset.view; render(); });
    root.querySelectorAll('[data-g]').forEach((b) => b.onclick = () => openGarment(b.dataset.g));
    root.querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => ouvrirCategorie(b.dataset.cat));
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => acts[b.dataset.act] && acts[b.dataset.act]());
    root.querySelectorAll('[data-outfit]').forEach((b) => {
      b.onclick = () => ouvrirTenue(b.dataset.outfit);
      b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ouvrirTenue(b.dataset.outfit); } };
    });
    root.querySelectorAll('[data-moodjour]').forEach((b) => b.onclick = () => {
      if (b.classList.contains('on')) return;
      choisirMood(b.dataset.moodjour);
    });
    root.querySelectorAll('[data-filtre]').forEach((b) => b.onclick = () => {
      const on = b.dataset.filtre === 'saison';
      if (on === filtreSaison()) return;
      Store.set('tenuesDeSaison', on); UI.haptic('select'); render();
    });
    root.querySelectorAll('[data-mood]').forEach((b) => b.onclick = () => { UI.haptic('select'); ouvrirMoodTenues(b.dataset.mood); });
    root.querySelectorAll('[data-dormantes]').forEach((b) => b.onclick = () => {
      const on = !!b.dataset.dormantes;
      if (on === filtreDormantes) return;
      filtreDormantes = on; UI.haptic('select'); render();
    });
    root.querySelectorAll('[data-kart]').forEach((b) => b.onclick = () => openGarment(b.dataset.kart));
  }

  const acts = {
    addGarment: () => addGarment(),
    syncPhotos: syncPhotos,
    account: () => App.go('#/m/settings/compte'),
    nouvelle: () => editeur(null),
    proposer: proposer,
    idees: idees,
    porter: () => porter(),
    autre: autre,
    changer: changer,
    reglagesIA: () => App.go('#/m/settings/ia'),
    toutePenderie: () => toutePenderie(),
    laverie: laverie,
    lessive: lessiveFaite,
    toutesTenues: () => toutesTenues(),
    portrait: definirPortrait
  };

  /* ============================================================
     Pour l'aperçu d'Aujourd'hui

     duJour() renvoie la tenue du jour d'abord, puis deux autres
     candidates, sans appeler l'IA ni rien écrire : la carte de
     l'accueil se redessine à chaque changement de `tenuesJour`, et
     une écriture ici bouclerait. Sans choix gardé, c'est le score
     local, sur la météo en cache.

     Chaque tenue renvoyée porte ses pièces résolues, `mood`
     (le premier), `moods`, `saisons`, `pourquoi` et `porte`.
     ============================================================ */
  function duJour() {
    try { migrer(); } catch (e) {}
    const h = heroJour(true);
    if (!h) return null;
    const fiche = (o, pq, porte) => Object.assign({}, o, {
      mood: moodsDe(o)[0], moods: moodsDe(o), saisons: saisonsDe(o),
      pieces: piecesDe(o), pourquoi: pq, porte: !!porte
    });
    return [fiche(h.o, h.pourquoi, h.porte)]
      .concat(h.suivantes.slice(0, 2).map((o) => fiche(o, raisonLocale(o, h.c), false)));
  }

  /* La vue générique est partagée par tous les modules : une fois
     Style quitté, un choix qui finit en retard (IA, météo) ou un
     « Je la porte » lancé d'Aujourd'hui ne doit plus la redessiner. */
  function unmount() { root = null; }

  /* ============================================================
     Pour le bilan du dimanche et Mes favoris (v14)

     semaine() : les tenues notées « Je la porte » ces 7 derniers
     jours, les pièces qui dorment, et la tenue la plus portée.
     favoris() : les tenues favorites, au format commun des favoris ;
     chaque ligne ouvre la fiche de la tenue dans Style.
     ============================================================ */
  function semaine() {
    try {
      const cut = Date.now() - 7 * 864e5;
      const l = Store.history('tenue', 200).filter((h) => h && (h.at || 0) >= cut && h.payload && h.payload.id);
      const compte = {};
      l.forEach((h) => { compte[h.payload.id] = (compte[h.payload.id] || 0) + 1; });
      /* La plus portée ; à égalité, la plus récente (le journal est
         trié du plus récent au plus ancien). */
      let tenue = null, max = 0;
      l.forEach((h) => {
        const id = h.payload.id;
        if (compte[id] > max) {
          const o = Store.find('outfits', id);
          max = compte[id];
          tenue = { id: id, nom: (o && o.nom) || h.payload.nom || 'Tenue' };
        }
      });
      return { portees: l.length, dormantes: sommeilPieces().length, tenue: tenue };
    } catch (e) {
      return { portees: 0, dormantes: 0, tenue: null };
    }
  }

  function favoris() {
    try {
      return outfits().filter((o) => o.favori && piecesDe(o).length).map((o) => {
        const n = Number(o.nbPorte) || 0;
        return {
          type: 'tenue', id: o.id, nom: o.nom || moodName(moodsDe(o)[0]), icon: 'shirt',
          sous: surtitre(o) + (n ? ' · portée ' + n + ' fois' : ''),
          ouvrir: () => {
            if (global.App && App.go) App.go('#/style/tenues');
            setTimeout(() => { try { ouvrirTenue(o.id); } catch (e) {} }, 160);
          }
        };
      });
    } catch (e) {
      return [];
    }
  }

  App.register('outfits', { mount: mount, unmount: unmount });
  global.Outfits = {
    mount, definirPortrait, portraitSource, duJour,
    visuel: (t) => visuelTenue(t),
    nbPieces: () => garments().length,
    nbTenues: () => outfits().filter((o) => piecesDe(o).length).length,
    /* Le choix complet (avec l'IA), pour qui veut le lancer hors de
       Style ; il écrit `tenuesJour` une fois fini. */
    choisir: () => chargerHeures().catch(() => null).then(() => choisirLeJour()),
    porter: (id) => porter(id),
    /* La fiche d'une tenue, d'une pièce : pour la recherche globale. */
    ouvrirTenue: (id) => ouvrirTenue(id),
    ouvrirPiece: (id) => openGarment(id),
    autre: () => autre(),
    changer: () => changer(),
    porteeAujourdhui: () => { const j = lireJour(); return j && j.porte ? j.porte : null; },
    semaine, favoris,
    moodsDe, saisonsDe
  };
})(window);
