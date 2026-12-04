/* ============================================================
   EVER : Aliments : "Qu'est-ce qu'on mange ?"

   La liste appartient a l'utilisateur : tout est modifiable.
   Le résultat de la roue se consigne en un geste dans le journal
   d'Alimentation, et peut partir dans un fichier reimportable
   par MyFitnessPal.
   ============================================================ */
(function (global) {
  'use strict';

  let root = null, roul = null;
  const prefs = () => Object.assign({ cat: 'all', favOnly: false, listId: null }, Store.get('foodRoulPrefs', {}));
  const setPrefs = (p) => Store.set('foodRoulPrefs', Object.assign(prefs(), p));

  /* L'objectif du jour (séance comprise) quand Alimentation le donne,
     sinon l'objectif de base. */
  function objectif() {
    if (!global.Food) return { kcal: 2400, prot: 150 };
    const g = Food.goals();
    if (typeof Food.objectifJour !== 'function') return g;
    const o = Food.objectifJour(UI.day.today());
    return Object.assign({}, g, { kcal: o.kcal, prot: o.prot });
  }

  function pool() {
    const p = prefs();
    let list = Store.all('foods');
    if (p.cat !== 'all') list = list.filter((f) => f.cat === p.cat);
    if (p.favOnly) list = list.filter((f) => Store.isFav('food', f.id));
    return list;
  }

  function mount(el) { root = el; render(); }

  /* Les six familles, en photos. « Salé » sur une pastille grise
     ne dit rien ; une assiette de pates, si. */
  const PHOTO_CAT = {
    all: 'plate of food variety', sale: 'savoury dish plate', sucre: 'dessert sweet',
    boisson: 'fresh juice glass', alcool: 'cocktail glass bar', commander: 'takeaway delivery box'
  };

  function render() {
    const p = prefs(), list = pool();
    const cat = SEED.FOOD_CATS.find((c) => c.id === p.cat) || SEED.FOOD_CATS[0];

    root.innerHTML = '<div class="wrap">' +
      '<div class="section" style="padding:16px 0 0">' +
        '<div class="secbar">' +
          '<div><h2>Qu\'est-ce qu\'on mange ?</h2>' +
          '<small class="muted" style="display:block;margin-top:2px">' + list.length +
            ' idée' + (list.length > 1 ? 's' : '') +
            (p.cat === 'all' ? '' : ' en ' + UI.esc(cat.nom.toLowerCase())) +
            (p.favOnly ? ' · favoris' : '') + '</small></div>' +
          '<button class="rondgris" data-act="manage" aria-label="Gérer ma liste et les listes partagées">' + Icon('settings', 18) + '</button>' +
        '</div>' +
      '</div>' +

      /* Les familles sont un filtre : des puces, pas des images. */
      '<div class="section" style="padding-top:4px">' +
        '<div class="chips">' +
          '<button class="chip' + (p.favOnly ? ' on' : '') + '" data-act="favoris" aria-pressed="' + p.favOnly + '">' + Icon('star', 14) + 'Favoris</button>' +
          SEED.FOOD_CATS.map((c) =>
          '<button class="chip' + (p.cat === c.id ? ' on' : '') + '" data-cat="' + c.id + '">' + UI.esc(c.nom) + '</button>').join('') + '</div>' +
      '</div>' +

      Portes.section('', [
        { act: 'roue',     nom: 'Tourner',   sub: 'Le hasard choisit',  ph: 'roue' },
        { act: 'ai',       nom: 'Choisis pour moi', sub: 'Selon mes macros', ph: 'baguette-magique' },
        { act: 'three',    nom: 'Trois idées', sub: 'Puis la roue',     ph: 'trois-idees' },
        { act: 'add',      nom: 'Ajouter',   sub: 'Un aliment de plus', ph: 'ajouter' }
      ], { serre: true }) +
      /* Le filtre Favoris est passé dans les puces, et les listes
         partagées dans la roue dentée : quatre portes, pas six. */
      '</div>';

    bind();
    if (global.Stock) Stock.peupler(root);
  }

  /* La roue vit dans sa pop-up : sur la page, elle poussait tout
     le reste vers le bas et il fallait defiler pour la voir. */
  function ouvrirRoue() {
    Portes.ouvrir('Tourner la roue', 'Elle tient compte de tes goûts et de l\'heure.',
      ['#B4472C', '#E8804F'], 'marmite', '<div id="foodRoul"></div>',
      { onMount: (sh) => monterRoue(sh.querySelector('#foodRoul')) });
  }

  /* La roue n'est plus posee sur la page : avant de l'utiliser,
     il faut donc s'assurer que sa pop-up est ouverte. */
  function avecRoue() {
    const deja = UI.$('#foodRoul');
    if (deja) return Promise.resolve(deja);
    return new Promise((res) => {
      Portes.ouvrir('Tourner la roue', 'Elle tient compte de tes goûts et de l\'heure.',
        ['#B4472C', '#E8804F'], 'marmite', '<div id="foodRoul"></div>',
        { onMount: (sh) => { const c = sh.querySelector('#foodRoul'); monterRoue(c); res(c); } });
    });
  }

  function monterRoue(cible) {
    roul = Roulette.mount(cible, {
      items: () => pool().map((f) => Object.assign({}, f, { label: f.nom, icon: catIcon(f.cat) })),
      weight: (f) => weightOf(f),
      cta: 'TOURNER',
      emptyText: 'Aucun aliment avec ces filtres',
      onResult: (f, box) => { box.innerHTML = card(f); bindCard(box, f); Photos.hydrate(box); Store.log('aliment', { id: f.id, label: f.nom }); if (global.Game) Game.award('roulette', 5); }
    });
  }

  const catIcon = (c) => (SEED.FOOD_CATS.find((x) => x.id === c) || { icon: 'plate' }).icon;
  const CAT_VIS = { sale: 'sale', sucre: 'sucre-cat', boisson: 'sans-alcool', alcool: 'alcoolise', commander: 'a-commander', all: 'tous' };
  /* L'image d'un aliment de la liste : la sienne si elle existe,
     sinon l'image générique des aliments ajoutés à la main. */
  const visAliment = (f) => (f.photo || f.photoUrl) ? null : (Vis.trouve(f.nom, 'aliment') || 'aliment');
  function visuel(f, classe) {
    if (f.photo || f.photoUrl) return '<span class="vis3d photo' + (classe ? ' ' + classe : '') + '">' + Photos.img(f, 'photo') + '</span>';
    return Vis.html(visAliment(f), { classe: classe });
  }
  const catNom = (c) => (SEED.FOOD_CATS.find((x) => x.id === c) || {}).nom || '';

  /* ============================================================
     Le temps qu'il fait (C6)

     Lu dans le cache météo déjà tenu par Sortir et la tenue, sans
     appel réseau. Les aliments n'ont pas de température : on la
     devine au nom (« fondue », « soupe » : chaud ; « glace »,
     « poke » : frais), ou on prend `temp` s'il existe.
     ============================================================ */
  function meteo() {
    if (!global.Ctx || typeof Ctx.place !== 'function') return null;
    try {
      const p = Ctx.place();
      const c = Store.get('wx:' + Number(p.lat).toFixed(2) + ',' + Number(p.lon).toFixed(2), null);
      if (!c || !c.data || Date.now() - (c.at || 0) > 3 * 3600e3) return null;
      return c.data;
    } catch (e) { return null; }
  }
  function envieMeteo() {
    const w = meteo();
    if (!w) return null;
    const t = w.feels != null ? w.feels : w.temp;
    if ((t != null && t < 8) || w.rain) return { temp: 'chaud', t: t, rain: !!w.rain };
    if (t != null && t > 24) return { temp: 'glace', t: t };
    return null;
  }
  const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const CHAUD = /fondue|raclette|tartiflette|soupe|veloute|potage|gratin|pot.au.feu|bourguignon|blanquette|cassoulet|choucroute|ramen|pho|curry|dahl|dal |chili|lasagne|hachis|ragout|caramel|ribs|puree|crepe|gaufre|chocolat chaud|vin chaud|the |tisane|pancake|croque|quiche|pizza/;
  const FRAIS = /glace|sorbet|granite|smoothie|milkshake|frappe|salade|sushi|poke|gaspacho|ceviche|tartare|carpaccio|melon|pasteque|mojito|spritz|limonade|ice tea|the glace|bowl/;
  function tempDe(f) {
    if (f.temp === 'chaud' || f.temp === 'glace') return f.temp;
    const n = ' ' + norm(f.nom) + ' ';
    if (FRAIS.test(n)) return 'glace';
    if (CHAUD.test(n)) return 'chaud';
    return null;
  }
  /* La phrase du « Pourquoi », quand la météo a pesé. */
  function phraseMeteo(f, env) {
    if (!env || tempDe(f) !== env.temp) return '';
    if (env.temp === 'chaud') return env.t != null && env.t < 8 ? 'il fait ' + env.t + '°, un plat chaud' : 'il pleut, un plat chaud';
    return 'il fait ' + env.t + '°, quelque chose de frais';
  }

  function weightOf(f) {
    let w = 50;
    if (Store.isFav('food', f.id)) w += 25;
    w += Reco.prefOf(f) * 15;
    const rec = Reco.recentMap('aliment', 21)[f.id];
    if (rec) { const days = (Date.now() - rec) / 86400e3; w *= 0.3 + 0.7 * Math.min(1, days / 21); }
    /* On evite l'alcool le matin, ce n'est pas de la morale, c'est du bon sens. */
    const h = new Date().getHours();
    if (f.cat === 'alcool' && h < 16) w *= 0.15;
    if (f.cat === 'sucre' && h < 10) w *= 0.6;
    const env = envieMeteo();
    if (env) { const t = tempDe(f); if (t === env.temp) w *= 1.6; else if (t) w *= 0.7; }
    return Math.max(1, w);
  }

  function card(f) {
    const isFav = Store.isFav('food', f.id);
    return '<div class="result"><div class="rbody alimres">' +
      '<span class="alvis">' + visuel(f) + '</span>' +
      '<div class="rkick">' + UI.esc(catNom(f.cat)) + '</div>' +
      '<h3>' + UI.esc(f.nom) + '</h3>' +
      (f.note ? '<div class="rwhy">' + UI.esc(f.note) + '</div>' : '') +
      '<div class="ract">' +
        '<button class="btn sm primary" data-log>' + Icon('plus', 15) + 'J\'ai mangé ça</button>' +
        '<button class="btn sm" data-fav><span class="etoile' + (isFav ? ' on' : '') + '">' + Icon('star', 15) + '</span>' + (isFav ? 'Retirer' : 'Favori') + '</button>' +
        '<button class="btn sm ghost" data-like="0">Pas envie</button>' +
      '</div></div></div>';
  }

  function bindCard(box, f) {
    box.querySelector('[data-log]').onclick = () => logIt(f);
    box.querySelector('[data-fav]').onclick = (e) => {
      const on = Store.toggleFav('food', f.id);
      e.currentTarget.innerHTML = '<span class="etoile' + (on ? ' on' : '') + '">' + Icon('star', 15) + '</span>' + (on ? 'Retirer' : 'Favori');
      UI.haptic('light');
    };
    box.querySelector('[data-like]').onclick = () => { Reco.learn(f, false); UI.toast('On évitera'); };
  }

  /* « J'ai mangé ça » : une quantité, puis la table d'aliments
     (sans réseau), l'IA si elle est là, et sinon la ligne part au
     journal avec le badge « à estimer ». Jamais 0 kcal en silence,
     et on reste dans Délices. */
  async function logIt(f) {
    const res = await UI.promptSheet(f.nom, [
      { name: 'qty', label: 'Quantité', type: 'number', inputmode: 'decimal', value: 1 },
      { name: 'unit', label: 'Unité', type: 'select', value: 'portion', options: [
        { v: 'portion', n: 'portion' }, { v: 'g', n: 'grammes' }, { v: 'ml', n: 'millilitres' }, { v: 'pièce', n: 'pièce' } ] },
      { name: 'slot', label: 'Moment', type: 'select', value: guess(), options: Food.SLOTS.map((s) => ({ v: s.id, n: s.nom })) }
    ], 'Ajouter au journal');
    if (!res) return;
    const qty = Number(res.qty) || 1;

    let m = Food.depuisTable ? Food.depuisTable(f.nom, qty, res.unit) : null, src = 'table';
    if (!(m && m.kcal > 0) && AI.available()) {
      try {
        const e = await AI.json(
          'Valeurs nutritionnelles réalistes pour : ' + f.nom + ', quantité ' + qty + ' ' + res.unit + '. Base de données française.',
          AI.T.obj({ kcal: AI.T.num(''), proteines: AI.T.num(''), glucides: AI.T.num(''), lipides: AI.T.num(''), fibres: AI.T.num(''), sucres: AI.T.num(''), sodium: AI.T.num('') }),
          { ttl: 30 * 86400e3 });
        if (e && e.kcal > 0) { m = { kcal: e.kcal, prot: e.proteines, carb: e.glucides, fat: e.lipides, fiber: e.fibres, sugar: e.sucres, sodium: e.sodium }; src = 'ai'; }
      } catch (e) { m = null; }
    }
    Food.quickAdd(Object.assign({ nom: f.nom, qty: qty, unit: res.unit, slot: res.slot, src: m ? src : 'manual', estime: !!m },
      m || { kcal: null }));
  }
  const guess = () => { const h = new Date().getHours(); return h < 11 ? 'matin' : h < 15 ? 'midi' : h < 18 ? 'collation' : 'soir'; };

  function bind() {
    root.querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => {
      UI.haptic('select'); setPrefs({ cat: b.dataset.cat }); render();
    });
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => acts[b.dataset.act] && acts[b.dataset.act]());
  }

  /* Surprends-moi : on ignore les filtres, on prend le contexte du
     moment (heure, ce qui a déjà été mangé aujourd'hui) et on lance. */
  async function surprise() {
    UI.haptic('launch');
    const all = Store.all('foods');
    if (!all.length) { UI.toast('Ta liste est vide'); return; }
    /* Toujours aujourd'hui, quel que soit le jour affiché dans
       Alimentation (B2), et l'objectif du jour, séance comprise. */
    const t = global.Food ? Food.totals(Food.entries(UI.day.today())) : { kcal: 0, prot: 0 };
    const g = objectif();

    /* Pondération contextuelle : s'il manque des protéines, le salé
       remonte ; si le quota calorique est explosé, le sucré descend. */
    const w = (f) => {
      let x = weightOf(f);
      if (t.prot < g.prot * 0.6 && f.cat === 'sale') x *= 1.5;
      if (t.kcal > g.kcal * 0.9 && f.cat === 'sucre') x *= 0.4;
      return x;
    };
    const winner = Roulette.pick(all, { weight: w, sharpness: 2.2 });
    const hote = await avecRoue();
    const box = hote.querySelector('[data-result]');
    await Roulette.spin(hote.querySelector('.roulwin'),
      all.map((f) => Object.assign({}, f, { label: f.nom, icon: catIcon(f.cat) })),
      Object.assign({}, winner, { label: winner.nom, icon: catIcon(winner.cat) }), 2200);

    const bits = [];
    bits.push(new Date().getHours() + ' h');
    if (t.kcal) bits.push(Math.round(t.kcal) + ' kcal déjà consignées');
    if (t.prot < g.prot * 0.6) bits.push('il te manque des protéines');
    const pm = phraseMeteo(winner, envieMeteo());
    if (pm) bits.push(pm);
    box.innerHTML = card(winner).replace('</h3>', '</h3><div class="rwhy" style="margin-top:10px"><b>Pourquoi ? </b>' + UI.esc(bits.join(', ')) + '.</div>');
    bindCard(box, winner);
    Store.log('aliment', { id: winner.id, label: winner.nom });
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function threeIdeas() {
    const all = pool();
    if (all.length < 3) { UI.toast('Pas assez d\'aliments pour trois idées'); return; }
    const picks = Roulette.pickMany(all, 3, { weight: weightOf, sharpness: 2 });
    UI.openSheet(
      '<div class="mbody" style="padding-top:6px">' +
        '<h2 style="font-size:22px;margin-bottom:4px">Trois idées</h2>' +
        '<p class="secdesc">Choisis, ou laisse la roue trancher.</p>' +
        '<div class="idees">' + picks.map((f, i) =>
          '<button class="idee" data-i="' + i + '"><span class="idvis">' + visuel(f) + '</span>' +
          '<span class="idtx"><b>' + UI.esc(f.nom) + '</b><small>' + UI.esc(catNom(f.cat)) + '</small></span>' +
          '<span class="idgo">' + Icon('next', 16) + '</span></button>').join('') + '</div>' +
        '<button class="btn primary block lg" style="margin-top:14px" data-wheel>' + Icon('dice', 17) + 'Laisser la roue décider</button>' +
      '</div>',
      { onMount: (s) => {
        const show = async (f, why) => {
          const hote = await avecRoue();
          const box = hote.querySelector('[data-result]');
          box.innerHTML = card(f).replace('</h3>', '</h3><div class="rwhy" style="margin-top:10px"><b>Pourquoi ? </b>' + UI.esc(why) + '</div>');
          bindCard(box, f);
          Store.log('aliment', { id: f.id, label: f.nom });
          box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
        s.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => {
          UI.closeSheet(); show(picks[+b.dataset.i], 'tu l\'as choisi parmi trois.');
        });
        s.querySelector('[data-wheel]').onclick = async () => {
          UI.closeSheet();
          const winner = Roulette.pick(picks, { weight: weightOf });
          await Roulette.spin(UI.$('#foodRoul').querySelector('.roulwin'),
            picks.map((f) => Object.assign({}, f, { label: f.nom, icon: catIcon(f.cat) })),
            Object.assign({}, winner, { label: winner.nom, icon: catIcon(winner.cat) }), 2000);
          show(winner, 'la roue a tranché entre trois idées.');
        };
      } }
    );
  }

  const acts = {
    roue: () => ouvrirRoue(),
    favoris: () => { setPrefs({ favOnly: !prefs().favOnly }); UI.haptic('toggle'); render(); },
    manage: () => manage(),
    surprise: () => surprise(),
    three: () => threeIdeas(),
    add: () => addFood(),
    ai: () => aiPick(),
    share: () => Lists.open('foods')
  };

  function manage() {
    const list = Store.all('foods');
    UI.openSheet(
      '<div class="mtete" style="--t1:#8A4B1E;--t2:#C98A4A"><h2>Ma liste</h2><p>' + list.length + ' aliments · touche pour modifier</p></div>' +
      '<div class="mbody"><div class="list">' + list.map((f) =>
        '<div class="rowitem aliligne" data-ed="' + UI.attr(f.id) + '">' + visuel(f, 'lic') +
        '<span class="tx"><b>' + UI.esc(f.nom) + '</b><small>' + UI.esc(catNom(f.cat)) + '</small></span>' +
        '<button class="rt" data-rm="' + UI.attr(f.id) + '" aria-label="Retirer">' + Icon('trash', 16) + '</button></div>').join('') + '</div>' +
      '<button class="btn primary block lg" style="margin-top:14px" data-add>' + Icon('plus', 17) + 'Ajouter un aliment</button>' +
      '<button class="btn block" style="margin-top:8px" data-listes>' + Icon('users', 17) + 'Listes partagées (couple, famille)</button></div>', {
      onMount: (s) => {
        Photos.hydrate(s);
        s.querySelectorAll('[data-rm]').forEach((b) => b.onclick = (e) => {
          e.stopPropagation();
          Store.del('foods', b.dataset.rm); b.closest('.rowitem').remove(); render();
        });
        s.querySelectorAll('[data-ed]').forEach((b) => b.onclick = () => addFood(Store.find('foods', b.dataset.ed)));
        s.querySelector('[data-add]').onclick = () => addFood();
        s.querySelector('[data-listes]').onclick = () => { UI.closeSheet(); setTimeout(() => Lists.open('foods'), 200); };
      }
    });
  }

  async function addFood(e) {
    const res = await UI.promptSheet(e ? 'Modifier' : 'Nouvel aliment', [
      { name: 'nom', label: 'Nom', value: e ? e.nom : '' },
      { name: 'cat', label: 'Catégorie', type: 'tiles', value: e ? e.cat : 'sale',
        options: SEED.FOOD_CATS.filter((c) => c.id !== 'all').map((c) => ({ v: c.id, n: c.nom, ph: CAT_VIS[c.id] })) },
      { name: 'photo', label: 'Photo (facultatif)', type: 'photo', apercu: e && (e.photo || e.photoUrl) ? e : null,
        hint: 'Sans photo, une image générique s\'affiche.' },
      { name: 'note', label: 'Note (facultatif)', placeholder: 'Chez le traiteur du marché', value: e ? (e.note || '') : '' }
    ], { submit: e ? 'Enregistrer' : 'Ajouter', teinte: ['#8A4B1E', '#C98A4A'], photo: 'aliment', pasDeFocus: !!e });
    if (!res || !res.nom) return;
    const data = { nom: res.nom, cat: res.cat || 'sale', note: res.note };
    if (res.photo && /^data:/.test(res.photo)) {
      try { const ph = await Photos.save(res.photo, 'illustrations', 900); data.photo = ph.id; data.photoUrl = ph.url || null; } catch (err) {}
    } else if (res.photo === '__suppr__') { data.photo = null; data.photoUrl = null; }
    if (e) { Store.put('foods', e.id, data); UI.toast('Modifié'); }
    else { Store.add('foods', Object.assign(data, { source: 'user' })); UI.toast('Ajouté'); }
    render();
  }

  /* Choix fait sur l'appareil, sans IA : on part du poids habituel
     (favori, goûts appris, récence, heure) et on l'ajuste selon ce
     qui reste dans la journée et la famille déjà mangée. */
  const FAMILLE = { sale: 'de salé', sucre: 'de sucré', boisson: 'de boisson', alcool: 'd\'alcool', commander: 'de plat à commander' };
  function choixLocal(list) {
    const g = objectif();
    const t = global.Food ? Food.totals(Food.entries(UI.day.today())) : { kcal: 0, prot: 0 };
    const reste = (g.kcal || 2400) - t.kcal;
    const manqueProt = t.prot < (g.prot || 150) * 0.6;
    const h = new Date().getHours();
    /* Familles déjà choisies aujourd'hui à la roue : on varie. */
    const debut = new Date(); debut.setHours(0, 0, 0, 0);
    const parId = {};
    list.forEach((f) => { parId[f.id] = f; });
    const dejaCat = {};
    const recents = Reco.recentMap('aliment', 1);
    Object.keys(recents).forEach((id) => {
      const ts = recents[id];
      if (ts >= debut.getTime() && parId[id]) dejaCat[parId[id].cat] = (dejaCat[parId[id].cat] || 0) + 1;
    });
    const score = (f) => {
      let x = weightOf(f);
      if (manqueProt && f.cat === 'sale') x *= 1.6;
      if (reste < 300) {
        if (f.cat === 'sucre' || f.cat === 'alcool' || f.cat === 'commander') x *= 0.3;
        if (f.cat === 'boisson') x *= 1.4;
      } else if (reste > 900 && (f.cat === 'sale' || f.cat === 'commander')) x *= 1.3;
      if (dejaCat[f.cat]) x *= Math.pow(0.6, dejaCat[f.cat]);
      return Math.max(1, x);
    };
    const f = Roulette.pick(list, { weight: score, sharpness: 2.4 });
    const bits = [];
    if (reste > 0) bits.push('il te reste environ ' + Math.round(reste) + ' kcal');
    else bits.push('ton quota de calories est atteint');
    if (manqueProt) bits.push('il te manque des protéines');
    const fam = FAMILLE[f.cat];
    if (fam && !dejaCat[f.cat]) bits.push('pas encore ' + fam + ' aujourd\'hui');
    const pm = phraseMeteo(f, envieMeteo());
    if (pm) bits.push(pm);
    return { f: f, pourquoi: bits.join(', ') + '.' };
  }

  async function montrerChoix(f, pourquoi, note) {
    const hote = await avecRoue();
    const box = hote.querySelector('[data-result]');
    box.innerHTML = card(f).replace('</h3>', '</h3><div class="rwhy" style="margin-top:10px"><b>Pourquoi ? </b>' + UI.esc(pourquoi) + '</div>' +
      (note ? '<div class="muted" style="font-size:12px;margin-top:6px">' + UI.esc(note) + '</div>' : ''));
    bindCard(box, f);
    Store.log('aliment', { id: f.id, label: f.nom });
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function aiPick() {
    const items = pool();
    if (!items.length) { UI.toast('Ta liste est vide'); return; }
    /* Sans IA (pas de clé, ou échec), le choix se fait sur l'appareil :
       jamais une simple erreur. */
    const repli = (raison) => {
      const c = choixLocal(items);
      return montrerChoix(c.f, c.pourquoi, raison);
    };
    if (!AI.available()) return repli('Choix fait sur ton appareil, sans IA.');
    const g = objectif(), t = Food.totals(Food.entries(UI.day.today()));
    const env = envieMeteo();
    const list = items.map((f) => f.nom).slice(0, 120);
    UI.openSheet('<div class="mbody">' + UI.thinking('Je regarde ta journée…') + '</div>');
    let res = null;
    try {
      res = await AI.json(
        "Choisis dans cette liste ce qui va le mieux maintenant.\n\n" +
        "LISTE : " + list.join(' | ') + "\n\n" +
        "Déjà mange aujourd'hui : " + Math.round(t.kcal) + " kcal sur " + g.kcal + ", " + Math.round(t.prot) + " g de protéines sur " + g.prot + ".\n" +
        "Heure : " + new Date().getHours() + " h." + (env ? " Météo : " + (env.temp === 'chaud' ? 'froid ou pluie, envie de chaud' : 'chaud, envie de frais') + "." : "") + "\n\n" +
        "Choisis exactement un aliment de la liste, et explique en une phrase, sans flatterie.",
        AI.T.obj({ choix: AI.T.str('Nom exact repris de la liste'), pourquoi: AI.T.str('Une phrase') }),
        { cache: false, temperature: 0.8 });
    } catch (e) { res = null; }
    UI.closeSheet();
    const found = res && items.find((f) => f.nom.toLowerCase() === String(res.choix || '').trim().toLowerCase());
    if (!found) return repli("L'IA n'a pas pu choisir : choix fait sur ton appareil.");
    return montrerChoix(found, res.pourquoi || 'choisi selon ta journée.');
  }

  App.register('foods', { mount: mount });
  /* La carte d'un Délice précis, dans la pop-up de la roue : pour la
     recherche globale. */
  async function ouvrir(id) {
    const f = Store.find('foods', id);
    if (!f) return;
    const hote = await avecRoue();
    const box = hote.querySelector('[data-result]');
    if (!box) return;
    box.innerHTML = card(f);
    bindCard(box, f);
    if (global.Photos) Photos.hydrate(box);
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ============================================================
     Pour Aujourd'hui et « Mes favoris »
     ============================================================ */
  /* « On mange quoi ? » entre 11 h 30 et 13 h 30, tant que rien
     n'est noté au déjeuner. */
  function moment() {
    const now = new Date(), h = now.getHours() + now.getMinutes() / 60;
    if (h < 11.5 || h >= 13.5) return null;
    const list = Store.all('foods');
    if (!list.length || !global.Food) return null;
    const auj = UI.day.today();
    if (Food.entries(auj).some((m) => m.slot === 'midi')) return null;
    let sous = 'Trois idées de ta liste, ou la roue';
    /* Le plat le mieux placé (goûts, favoris, heure, météo), sans
       tirage : la carte ne change pas à chaque redessin. */
    try {
      const top = list.map((f) => ({ f: f, w: weightOf(f) })).sort((a, b) => b.w - a.w)[0];
      if (top) sous = 'Pourquoi pas : ' + top.f.nom;
    } catch (e) {}
    return {
      id: 'midi:' + auj, prio: 40, icon: 'fork', sur: 'Midi', titre: 'On mange quoi ?', sous: sous,
      go: '#/manger/delices',
      act: { label: 'Choisis pour moi', fn: () => {
        if (global.App && App.go) App.go('#/manger/delices');
        setTimeout(() => aiPick(), 320);
      } }
    };
  }
  function favoris() {
    return Store.all('foods').filter((f) => Store.isFav('food', f.id)).map((f) => ({
      type: 'plat', id: f.id, nom: f.nom, sous: 'Délices · ' + catNom(f.cat), icon: catIcon(f.cat),
      ouvrir: () => {
        if (global.App && App.go) App.go('#/manger/delices');
        setTimeout(() => ouvrir(f.id), 260);
      }
    }));
  }

  global.FoodRoulette = { mount, ouvrir, moment, favoris };
})(window);
