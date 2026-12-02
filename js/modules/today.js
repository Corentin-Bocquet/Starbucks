/* ============================================================
   EVER : Aujourd'hui

   L'accueil transversal (docs/DESIGN.md, §1.6). Il ne possède
   aucune donnée : il résume, et chaque carte ouvre l'écran
   propriétaire. Dans l'ordre :
     1. la pastille lieu et météo ;
     2. quatre gestes ronds (Repas, Eau, Mon café, Humeur) ;
     3. l'aperçu de la tenue du jour ;
     4. le bilan (une phrase, kcal et eau restantes) ;
     5. le brief du jour (js/engines/brief.js) : 3 puces d'aperçu,
        la feuille complète au toucher.
   Une carte vide devient une carte « premier pas », à une seule
   action. Le tout tient en un écran et demi à 390 x 844.
   ============================================================ */
(function (global) {
  'use strict';

  let root = null, actif = false, detache = null, detacheBrief = null, jeton = 0;

  const jour = () => UI.day.today();

  function mount(el) {
    root = el;
    actif = true;
    render();
    meteo();
    /* Le choix complet de la tenue (avec l'IA si elle est là). Il ne
       réécrit `tenuesJour` que si le choix gardé n'est plus à jour :
       le redessin qui suit ne le relance pas, pas de boucle. */
    if (global.Outfits && Outfits.choisir) Promise.resolve().then(() => Outfits.choisir()).catch(() => {});
    /* Ce qui change ailleurs (un repas, un verre d'eau, la ville, la
       tenue composée) se voit ici sans recharger. */
    const suivis = /^(coll:meals|coll:healthDays|coll:garments|coll:outfits|setting:water\.|setting:tenuesJour|setting:place|place$)/;
    let attente = null;
    detache = Store.on('*', (evt) => {
      if (!actif || !suivis.test(evt)) return;
      clearTimeout(attente);
      attente = setTimeout(() => { if (actif) { render(); meteo(); } }, 60);
    });
    /* Le brief arrive en deux temps (sans IA, puis avec) : seule sa
       carte se redessine. */
    if (global.Brief) {
      detacheBrief = Brief.on(() => { if (actif) majBrief(); });
      Brief.preparer();
    }
    /* Le premier lancement : la visite guidée, une seule fois. */
    if (!Store.get('accueilFait', null)) {
      if (profilNeuf()) setTimeout(() => { if (actif && !document.querySelector('#ov.on')) visite(); }, 700);
      else Store.set('accueilFait', Date.now());
    }
  }

  function unmount() {
    actif = false;
    if (detache) { detache(); detache = null; }
    if (detacheBrief) { detacheBrief(); detacheBrief = null; }
  }

  function render() {
    if (!root || !actif) return;
    root.innerHTML = '<div class="wrap aujourdhui">' +
      pastille() + gestes() + carteTenue() + carteBilan() + carteBrief() +
      '</div>';
    bind();
    if (global.Photos) Photos.hydrate(root);
  }

  /* ---------- 1. Lieu et météo ---------- */
  function pastille() {
    const choisi = !!Store.get('place', null);
    const p = Ctx.place();
    return '<div class="auj-tete">' +
      '<button class="chip auj-lieu" data-act="lieu" aria-label="' + (choisi ? 'Changer de lieu' : 'Choisir ta ville') + '">' +
        Icon('location', 15) + '<span>' + UI.esc(choisi ? p.name : 'Choisis ta ville') + '</span>' +
        '<span class="auj-meteo" data-meteo></span>' +
      '</button></div>';
  }

  async function meteo() {
    /* Sans ville choisie, la météo serait celle d'un lieu par défaut :
       « Choisis ta ville · 7° couvert » ne dit pas où il fait 7°. */
    if (!Store.get('useWeather', true) || !Store.get('place', null)) return;
    const n = ++jeton;
    let wx = null;
    try { wx = await Ctx.weather(); } catch (e) { wx = null; }
    if (n !== jeton || !actif || !root) return;
    const cible = root.querySelector('[data-meteo]');
    if (!cible || !wx || wx.temp == null) return;
    cible.textContent = ' · ' + wx.temp + '° ' + String(wx.text || '').toLowerCase();
  }

  /* ---------- 2. Les gestes ---------- */
  const GESTES = [
    { id: 'repas',  icon: 'plate',  nom: 'Repas',    aria: 'Ajouter un repas' },
    { id: 'eau',    icon: 'water',  nom: '+250 ml',  aria: 'Ajouter 250 ml d\'eau' },
    { id: 'cafe',   icon: 'coffee', nom: 'Mon café', aria: 'Noter mon café habituel' },
    { id: 'humeur', icon: 'pulse',  nom: 'Humeur',   aria: 'Noter mon humeur et ma journée' }
  ];
  function gestes() {
    return '<div class="auj-gestes" role="group" aria-label="Mes gestes">' + GESTES.map((g) =>
      '<div class="auj-geste">' +
        '<button class="iconbtn" data-geste="' + g.id + '" aria-label="' + UI.attr(g.aria) + '">' + Icon(g.icon, 22) + '</button>' +
        '<small aria-hidden="true">' + UI.esc(g.nom) + '</small>' +
      '</div>').join('') + '</div>';
  }

  const METHODES = [
    ['scan', 'camera', 'Photo du plat', 'L\'IA estime les calories'],
    ['barcode', 'scan', 'Code-barres', 'Un produit emballé'],
    ['search', 'search', 'Chercher', 'Dans la table des aliments'],
    ['manual', 'edit', 'À la main', 'Nom et calories'],
    ['fromcodex', 'pot', 'Mes recettes', 'Café, bar, recettes et délices']
  ];
  function feuilleRepas() {
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px;margin-bottom:4px">Ajouter un repas</h2>' +
      '<p class="mdesc" style="margin-bottom:14px">Il rejoint ton journal d\'aujourd\'hui, dans Forme.</p>' +
      '<div class="list">' + METHODES.map((m) =>
        '<button class="rowitem" data-m="' + m[0] + '"><span class="ic neutre">' + Icon(m[1], 17) + '</span>' +
        '<span class="tx"><b>' + UI.esc(m[2]) + '</b><small>' + UI.esc(m[3]) + '</small></span>' +
        '<span class="rt">' + Icon('next', 15) + '</span></button>').join('') + '</div>' +
      '<button class="btn ghost block" style="margin-top:10px" data-ouvrir>Ouvrir mon journal</button>' +
      '</div>', {
      onMount: (sh) => {
        sh.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => {
          const k = b.dataset.m;
          UI.closeSheet();
          setTimeout(() => { if (global.Food && Food.ajouter) Food.ajouter(k); }, 200);
        });
        sh.querySelector('[data-ouvrir]').onclick = () => { UI.closeSheet(); App.go('#/forme/alimentation'); };
      }
    });
  }

  function boireEau(btn) {
    if (!global.Food || !Food.eau) { App.go('#/forme/alimentation'); return; }
    const avant = Food.eau(250);
    UI.haptic('light');
    if (global.Anim && Anim.gouttes && btn) Anim.gouttes(btn);
    const total = avant + 250;
    UI.toast('+250 ml · ' + litres(total) + ' aujourd\'hui', 5000, {
      label: 'Annuler',
      fn: () => { Food.setWater(avant); UI.haptic('light'); }
    });
  }

  /* ---------- Humeur rapide ----------
     Deux questions, deux touchers : l'humeur et l'énergie, de 1 à 5.
     La donnée va exactement où la saisie de Santé l'écrit : la
     journée du jour dans `healthDays`, champs `humeur` (Moral) et
     `energie` (Énergie ressentie), notés sur 10. Le reste de la
     journée (22 mesures) reste à un lien de là. */
  const ECHELLES = [
    { cle: 'humeur',  titre: 'Ton humeur',  mots: ['Dure', 'Bof', 'Correcte', 'Bonne', 'Super'] },
    { cle: 'energie', titre: 'Ton énergie', mots: ['Vidé', 'Fatigué', 'Normale', 'En forme', 'À fond'] }
  ];
  function feuilleHumeur() {
    const d = jour();
    const avant = Store.all('healthDays').find((x) => x.day === d) || null;
    const choix = {};
    ECHELLES.forEach((e) => {
      const v = avant && avant[e.cle] != null && avant[e.cle] !== '' ? Number(avant[e.cle]) : null;
      choix[e.cle] = v != null && isFinite(v) ? Math.max(1, Math.min(5, Math.round(v / 2))) : null;
    });
    const ligne = (e) => '<div class="humeur-q">' +
      '<span class="lb">' + UI.esc(e.titre) + '</span>' +
      '<div class="seg large humeur-seg" role="radiogroup" aria-label="' + UI.attr(e.titre) + '" data-echelle="' + e.cle + '">' +
        e.mots.map((m, i) => '<button type="button" role="radio" data-v="' + (i + 1) + '" aria-checked="' + (choix[e.cle] === i + 1) + '"' +
          (choix[e.cle] === i + 1 ? ' class="on"' : '') + '><b>' + (i + 1) + '</b><small>' + UI.esc(m) + '</small></button>').join('') +
      '</div></div>';
    UI.openSheet('<div class="mbody humeur" style="padding-top:6px">' +
      '<h2 style="font-size:22px;margin-bottom:4px">Comment ça va\u00a0?</h2>' +
      '<p class="mdesc" style="margin-bottom:6px">Deux touchers, pour suivre ta forme dans Santé.</p>' +
      ECHELLES.map(ligne).join('') +
      '<button class="btn primary block lg" data-ok' + (choix.humeur || choix.energie ? '' : ' disabled') + '>Enregistrer</button>' +
      '<button class="btn ghost block humeur-tout" data-tout>' + Icon('edit', 15) + 'Saisir toute ma journée</button>' +
      '</div>', {
      onMount: (sh) => {
        const ok = sh.querySelector('[data-ok]');
        sh.querySelectorAll('[data-echelle]').forEach((g) => g.querySelectorAll('button').forEach((b) => b.onclick = () => {
          choix[g.dataset.echelle] = Number(b.dataset.v);
          g.querySelectorAll('button').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
          ok.disabled = false;
          UI.haptic('select');
        }));
        ok.onclick = () => { UI.closeSheet(); noterHumeur(choix, avant); };
        sh.querySelector('[data-tout]').onclick = () => {
          UI.closeSheet();
          setTimeout(() => { if (global.Health && Health.saisir) Health.saisir(); else App.go('#/forme/sante'); }, 200);
        };
      }
    });
  }
  function noterHumeur(choix, avant) {
    const d = jour();
    const patch = {};
    ECHELLES.forEach((e) => { if (choix[e.cle]) patch[e.cle] = choix[e.cle] * 2; });
    if (!Object.keys(patch).length) return;
    let cree = null;
    if (avant && avant.id && Store.find('healthDays', avant.id)) Store.put('healthDays', avant.id, patch);
    else cree = Store.add('healthDays', Object.assign({ day: d }, patch));
    /* L'analyse de Santé repart des nouvelles valeurs. */
    Store.set('healthInsight', null);
    UI.haptic('success');
    UI.annuler('Humeur notée · ' + ECHELLES.filter((e) => choix[e.cle]).map((e) => e.mots[choix[e.cle] - 1].toLowerCase()).join(', '), () => {
      if (cree) { Store.del('healthDays', cree.id); return; }
      const remis = {};
      ECHELLES.forEach((e) => { remis[e.cle] = avant[e.cle] != null ? avant[e.cle] : null; });
      Store.put('healthDays', avant.id, remis);
    });
  }

  const litres = (ml) => (Math.round(ml / 100) / 10).toLocaleString('fr-FR') + ' L';

  /* ---------- 3. La tenue du jour (aperçu) ----------
     Style choisit parmi mes tenues enregistrées ; ici on montre la
     première, ses moods, pourquoi elle, et les deux gestes du matin.
     Une fois portée, la carte se replie en une ligne. */
  function carteTenue() {
    if (!global.Outfits || !Outfits.duJour) return '';
    if (Outfits.nbTenues && Outfits.nbTenues() === 0) {
      return premierPas('#/style/tenues', 'shirt', 'Enregistre ta première tenue',
        'Chaque matin, EVER choisira parmi elles selon la météo.');
    }
    let tenues = null;
    try { tenues = Outfits.duJour(); } catch (e) { tenues = null; }
    if (!tenues || !tenues.length) {
      return '<button class="panel auj-carte auj-tenue vide" data-go="#/style/tenues">' +
        '<span class="auj-ic">' + Icon('shirt', 22) + '</span>' +
        '<span class="tx"><small>Tenue du jour</small><b>Ta tenue t\'attend</b>' +
        '<span class="auj-sous">Style la choisit parmi tes tenues, selon la météo.</span></span>' +
        '<span class="auj-chev">' + Icon('next', 16) + '</span></button>';
    }
    const t = tenues[0];
    const moods = (t.moods || (t.mood ? [t.mood] : [])).map((id) => ((SEED.MOODS || []).find((m) => m.id === id) || {}).nom).filter(Boolean);
    const nom = t.nom || moods[0] || 'Ta tenue';
    if (t.porte) {
      return '<div class="panel auj-carte auj-tenue portee">' +
        '<button class="auj-tenue-ligne" data-go="#/style/tenues" aria-label="' + UI.attr('Tenue du jour : ' + nom + ', portée aujourd\'hui') + '">' +
          '<span class="auj-vis">' + (Outfits.visuel ? Outfits.visuel(t) : '') + '</span>' +
          '<span class="tx"><small>Tenue du jour</small><b>Portée aujourd\'hui ' + Icon('check', 15) + '</b>' +
            '<span class="auj-sous">' + UI.esc(nom) + '</span></span>' +
        '</button>' +
        '<button class="btn sm" data-tenue="changer">Changer</button></div>';
    }
    const seule = tenues.length < 2;
    return '<div class="panel auj-carte auj-tenue">' +
      '<button class="auj-tenue-haut" data-go="#/style/tenues" aria-label="' + UI.attr('Voir la tenue du jour : ' + nom) + '">' +
        '<span class="auj-vis">' + (Outfits.visuel ? Outfits.visuel(t) : '') + '</span>' +
        '<span class="tx"><small>' + UI.esc(moods.length ? moods.join(' · ') : 'Tenue du jour') + '</small>' +
          '<b>' + UI.esc(nom) + '</b>' +
          (t.pourquoi ? '<span class="auj-sous">' + UI.esc(t.pourquoi) + '</span>' : '') +
        '</span>' +
        '<span class="auj-chev">' + Icon('next', 16) + '</span>' +
      '</button>' +
      '<div class="auj-tenue-act">' +
        '<button class="btn primary sm grow" data-tenue="porter" data-id="' + UI.attr(t.id || '') + '">' + Icon('check', 15) + 'Je la porte</button>' +
        '<button class="btn sm grow" data-tenue="autre"' + (seule ? ' disabled' : '') + '>' + Icon('refresh', 15) + 'Une autre</button>' +
      '</div></div>';
  }

  /* ---------- 4. Le bilan ---------- */
  function carteBilan() {
    const repasJamais = !Store.all('meals').length;
    const santeJamais = !Store.all('healthDays').length;
    if (repasJamais && santeJamais) {
      return premierPas('repas', 'plate', 'Note ton premier repas',
        'Le bilan du jour se remplit avec ton journal et ta santé.');
    }
    const g = Food.goals();
    const mange = Food.totals(Food.entries(jour())).kcal;
    const reste = Math.round((g.kcal || 2000) - mange);
    const eau = Food.water ? Food.water() : Store.get('water.' + jour(), 0);
    const eauReste = Math.max(0, (g.water || 2500) - eau);

    /* Health.bilan rend toujours le bilan du moteur js/engines/bilan.js
       ({ niveau, titre, vide }), même vide ou en erreur. */
    let B = null;
    try { B = global.Health && Health.bilan ? Health.bilan() : null; } catch (e) { B = null; }
    let feu = 'neutre', phrase = null;
    if (B && !B.vide && B.titre) {
      feu = { ok: 'vert', surveiller: 'orange', medecin: 'rouge' }[B.niveau] || 'neutre';
      phrase = String(B.titre);
    }
    if (!phrase) phrase = mange ? 'Ta journée se remplit.' : 'Rien de noté aujourd\'hui pour l\'instant.';

    /* Une ligne courte, qui tient sans laisser un mot seul. */
    const kcal = reste >= 0
      ? 'Reste ' + UI.fmt.n(reste) + ' kcal'
      : UI.fmt.n(-reste) + ' kcal au-dessus';
    const eauTxt = eauReste > 0 ? (reste >= 0 ? '' : 'encore ') + litres(eauReste) + ' d\'eau' : 'eau : objectif atteint';
    const libelles = { rouge: 'à montrer à un médecin', orange: 'à surveiller', vert: 'rien à signaler', neutre: 'pas encore de tendance' };
    return '<button class="panel auj-carte auj-bilan" data-go="#/forme/sante">' +
      '<span class="auj-feu" data-feu="' + feu + '" role="img" aria-label="Tendance : ' + libelles[feu] + '"><i></i></span>' +
      '<span class="tx"><small>Bilan du jour</small><b>' + UI.esc(phrase) + '</b>' +
        '<span class="auj-sous tabnum">' + kcal + ' · ' + eauTxt + '</span>' +
        '<span class="auj-note">Une lecture de tendance, pas un avis médical.</span></span>' +
      '<span class="auj-chev">' + Icon('next', 16) + '</span></button>';
  }

  /* ---------- 5. Le brief du jour ----------
     Titre, 3 puces d'aperçu et un chevron ; un toucher ouvre la
     feuille complète. Sans le moteur, l'ancienne carte d'attente. */
  function carteBrief() {
    if (!global.Brief) {
      return '<div class="panel auj-carte auj-brief inactif" aria-disabled="true">' +
        '<span class="auj-ic">' + Icon('book', 20) + '</span>' +
        '<span class="tx"><small>Brief du jour</small><b>Bientôt ici</b>' +
          '<span class="auj-sous">Météo, tenue, une leçon et ce soir, en une minute de lecture.</span></span>' +
        '</div>';
    }
    let puces = [];
    try { puces = Brief.apercu(); } catch (e) { puces = []; }
    const jourNom = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' });
    return '<button class="panel auj-carte auj-brief" data-brief>' +
      '<span class="auj-ic">' + Icon('book', 20) + '</span>' +
      '<span class="tx"><small>Brief du jour · 3 min</small><b>Ton brief · ' + UI.esc(jourNom) + '</b>' +
        (puces.length
          ? '<span class="auj-puces">' + puces.map((p) => '<span>' + UI.esc(p) + '</span>').join('') + '</span>'
          : '<span class="auj-sous">Météo, tenue, une leçon et ce soir, en trois minutes.</span>') +
      '</span>' +
      '<span class="auj-chev">' + Icon('next', 16) + '</span></button>';
  }

  function majBrief() {
    if (!root) return;
    const c = root.querySelector('.auj-brief');
    if (!c) return;
    c.outerHTML = carteBrief();
    lierBrief();
  }
  function lierBrief() {
    const b = root.querySelector('[data-brief]');
    if (b) b.onclick = () => { UI.haptic('light'); Brief.ouvrir(); };
  }

  /* Une carte « premier pas » : une seule action, qui disparaît une
     fois faite. */
  function premierPas(cible, icon, titre, texte) {
    const attr = cible.charAt(0) === '#' ? 'data-go="' + UI.attr(cible) + '"' : 'data-geste="' + UI.attr(cible) + '"';
    return '<button class="panel auj-carte premierpas" ' + attr + '>' +
      '<span class="auj-ic">' + Icon(icon, 20) + '</span>' +
      '<span class="tx"><small>Premier pas</small><b>' + UI.esc(titre) + '</b>' +
        '<span class="auj-sous">' + UI.esc(texte) + '</span></span>' +
      '<span class="auj-chev">' + Icon('next', 16) + '</span></button>';
  }

  /* « Mon café » : le café habituel (le dernier noté depuis le Café,
     sinon le favori) se consigne d'un toucher, avec Annuler. Sans
     café connu, le geste ouvre le Café pour en choisir un. */
  function monCafe() {
    const h = global.Codex && Codex.cafeHabituel ? Codex.cafeHabituel() : null;
    const e = h && Codex.pourJournal ? Codex.pourJournal('sb', h.id, { size: h.size }) : null;
    if (!e || !global.Food || !Food.quickAdd) { UI.haptic('light'); App.go('#/manger/cafe'); return; }
    const m = Food.quickAdd(e);
    UI.haptic('success');
    if (m && m.id) {
      UI.annuler(e.nom + ' noté', () => {
        Store.del('meals', m.id);
        Store.set('analysis.' + m.day, null);
        if (root && root.isConnected) render();
      }, { label: 'Annuler' });
    }
    if (root && root.isConnected) render();
  }

  function bind() {
    root.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { UI.haptic('light'); App.go(b.dataset.go); });
    root.querySelectorAll('[data-geste]').forEach((b) => b.onclick = () => {
      const g = b.dataset.geste;
      if (g === 'repas') { UI.haptic('light'); feuilleRepas(); }
      else if (g === 'eau') boireEau(b);
      else if (g === 'cafe') monCafe();
      else if (g === 'humeur') { UI.haptic('light'); feuilleHumeur(); }
    });
    root.querySelectorAll('[data-tenue]').forEach((b) => b.onclick = (ev) => {
      ev.stopPropagation();
      const a = b.dataset.tenue;
      if (a === 'porter') Outfits.porter(b.dataset.id || undefined);
      else if (a === 'autre') Outfits.autre();
      else if (a === 'changer') { UI.haptic('light'); if (Outfits.changer) Outfits.changer(); else App.go('#/style/tenues'); }
    });
    lierBrief();
    const lieu = root.querySelector('[data-act="lieu"]');
    if (lieu) lieu.onclick = () => {
      UI.haptic('light');
      if (global.Activities && Activities.lieu) Activities.lieu(async () => { render(); meteo(); });
      else App.go('#/sortir/idees');
    };
  }

  /* ============================================================
     Premier lancement : trois écrans de verre, passables

       1. Ta ville (géolocalisation ou recherche, la même feuille
          que la pastille Lieu) ;
       2. Ce qui t'intéresse : des puces qui RÉORDONNENT seulement
          (segment d'ouverture de chaque univers, ordre du brief),
          sans rien masquer ;
       3. Ta barre : une bulle au-dessus de chaque icône, puis de
          l'avatar, avec l'astuce de l'appui long.
     Aucune clé d'IA n'est demandée. Une seule fois : fermer ou
     passer compte comme vu. Rejouable depuis Moi > Aide.
     ============================================================ */
  function profilNeuf() {
    return !Store.get('place', null) && !Store.all('meals').length && !Store.all('garments').length &&
      !Store.all('outfits').length && !Store.all('healthDays').length;
  }
  const fini = () => Store.set('accueilFait', Date.now());

  const INTERETS = [
    { id: 'recettes', nom: 'Cuisiner',        univ: 'manger', seg: 'recettes' },
    { id: 'cafe',     nom: 'Café',            univ: 'manger', seg: 'cafe' },
    { id: 'bar',      nom: 'Cocktails',       univ: 'manger', seg: 'bar' },
    { id: 'delices',  nom: 'Quoi manger',     univ: 'manger', seg: 'delices' },
    { id: 'idees',    nom: 'Sortir',          univ: 'sortir', seg: 'idees', brief: ['soir', 'idees'] },
    { id: 'films',    nom: 'Films et séries', univ: 'sortir', seg: 'films', brief: ['soir'] },
    { id: 'cadeaux',  nom: 'Offrir',          univ: 'sortir', seg: 'cadeaux', brief: ['proches'] },
    { id: 'style',    nom: 'M\'habiller',      univ: 'style',  seg: 'tenues', brief: ['meteo'] },
    { id: 'sport',    nom: 'Sport et forme',  univ: 'forme',  seg: 'sante', brief: ['forme'] },
    { id: 'nutrition', nom: 'Nutrition',      univ: 'forme',  seg: 'alimentation', brief: ['forme'] },
    { id: 'savoir',   nom: 'Apprendre',       brief: ['lecon', 'fait'] },
    { id: 'marches',  nom: 'Marchés',         brief: ['marches', 'monde'] }
  ];

  function points(n) {
    return '<div class="visite-points" aria-label="Étape ' + n + ' sur 3">' +
      [1, 2, 3].map((i) => '<i' + (i === n ? ' class="on"' : '') + '></i>').join('') + '</div>';
  }

  function visite(rejouer) {
    if (rejouer) App.go('#/today');
    setTimeout(etapeVille, rejouer ? 350 : 0);
  }

  function etapeVille() {
    let suite = false;
    const p = Store.get('place', null);
    UI.openSheet('<div class="mbody visite">' + points(1) +
      '<span class="visite-ill">' + Icon('location', 30) + '</span>' +
      '<h2>Bienvenue dans EVER</h2>' +
      '<p class="mdesc">Une app pour décider vite : quoi boire, manger, faire, regarder, offrir et porter. ' +
        'D\'abord, où es-tu\u00a0? La météo, les idées de sortie et ta tenue du jour en dépendent.</p>' +
      (p ? '<p class="visite-deja">' + Icon('check', 15) + UI.esc(p.name) + '</p>' : '') +
      '<button class="btn primary block lg" data-ville>' + Icon('location', 17) + (p ? 'Changer de ville' : 'Choisir ma ville') + '</button>' +
      '<button class="btn ghost block" data-suite>' + (p ? 'Continuer' : 'Plus tard') + '</button>' +
      '</div>', {
      racine: true,
      onClose: () => { if (!suite) fini(); },
      onMount: (sh) => {
        sh.querySelector('[data-ville]').onclick = () => {
          suite = true;
          UI.closeSheet();
          const apres = () => { if (root && actif) { render(); meteo(); } setTimeout(etapeGouts, 250); };
          if (global.Activities && Activities.lieu) {
            /* Si le choix est abandonné, la visite continue quand même. */
            let fait = false;
            const fin = () => { if (fait) return; fait = true; apres(); };
            setTimeout(() => {
              Activities.lieu(async () => fin());
              const off = Store.on('sheet:fermee', () => { off(); setTimeout(() => { if (!document.querySelector('#ov.on')) fin(); }, 120); });
            }, 220);
          } else apres();
        };
        sh.querySelector('[data-suite]').onclick = () => { suite = true; UI.closeSheet(); setTimeout(etapeGouts, 250); };
      }
    });
  }

  function etapeGouts() {
    let suite = false;
    const deja = new Set(Store.get('interets', []));
    UI.openSheet('<div class="mbody visite">' + points(2) +
      '<span class="visite-ill">' + Icon('sparkle', 30) + '</span>' +
      '<h2>Ce qui t\'intéresse</h2>' +
      '<p class="mdesc">Touche ce qui te parle : EVER mettra ces écrans et ces sujets en premier. Rien n\'est caché, tout reste à un toucher.</p>' +
      '<div class="visite-puces" role="group" aria-label="Centres d\'intérêt">' + INTERETS.map((i) =>
        '<button type="button" class="chip' + (deja.has(i.id) ? ' on' : '') + '" aria-pressed="' + deja.has(i.id) + '" data-i="' + i.id + '">' +
        UI.esc(i.nom) + '</button>').join('') + '</div>' +
      '<button class="btn primary block lg" data-suite>Continuer</button>' +
      '<button class="btn ghost block" data-passer>Passer</button>' +
      '</div>', {
      racine: true,
      onClose: () => { if (!suite) fini(); },
      onMount: (sh) => {
        sh.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => {
          const on = !b.classList.contains('on');
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', String(on));
          UI.haptic('select');
        });
        sh.querySelector('[data-suite]').onclick = () => {
          const ids = Array.from(sh.querySelectorAll('[data-i].on')).map((b) => b.dataset.i);
          appliquerGouts(ids);
          suite = true; UI.closeSheet(); setTimeout(etapeBarre, 300);
        };
        sh.querySelector('[data-passer]').onclick = () => { suite = true; UI.closeSheet(); setTimeout(etapeBarre, 300); };
      }
    });
  }

  /* Les goûts réordonnent, ils ne masquent rien : le premier segment
     choisi devient celui d'ouverture de son univers, et les sections
     du brief qui en parlent remontent. */
  function appliquerGouts(ids) {
    Store.set('interets', ids);
    const choisis = INTERETS.filter((i) => ids.indexOf(i.id) >= 0);
    const vus = {};
    choisis.forEach((i) => {
      if (!i.univ || vus[i.univ]) return;
      vus[i.univ] = true;
      Store.set('dernier.' + i.univ, i.seg);
    });
    if (global.Brief && Brief.config && Brief.setConfig) {
      try {
        const ordre = Brief.config().ordre.slice();
        const devant = [];
        choisis.forEach((i) => (i.brief || []).forEach((b) => { if (devant.indexOf(b) < 0 && ordre.indexOf(b) >= 0) devant.push(b); }));
        if (devant.length) Brief.setConfig({ ordre: devant.concat(ordre.filter((x) => devant.indexOf(x) < 0)) });
      } catch (e) { console.error(e); }
    }
  }

  /* Étape 3 : des bulles de verre au-dessus de la barre du bas. */
  function etapeBarre() {
    const BULLES = [
      ['today',  'Aujourd\'hui', 'Ta journée en un coup d\'œil : gestes, tenue, bilan, brief.'],
      ['manger', 'Manger', 'Recettes, café, bar et l\'idée du repas.'],
      ['sortir', 'Sortir', 'Idées de sortie, ta ville, films et cadeaux.'],
      ['style',  'Style', 'Tes tenues et ta penderie.'],
      ['forme',  'Forme', 'Ton journal alimentaire et ta santé.'],
      ['moi',    'Moi', 'Ton compte, tes réglages et le thème. Quand tu veux.']
    ];
    const ov = document.createElement('div');
    ov.className = 'visite-barre';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', 'Présentation de la barre');
    document.body.appendChild(ov);
    let i = 0;
    const fermer = () => {
      ov.classList.remove('on');
      document.querySelectorAll('.visite-cible').forEach((x) => x.classList.remove('visite-cible'));
      setTimeout(() => ov.remove(), 260);
      document.removeEventListener('keydown', clavier);
      fini();
    };
    const clavier = (e) => { if (e.key === 'Escape') fermer(); };
    document.addEventListener('keydown', clavier);
    const montrer = () => {
      const [id, nom, texte] = BULLES[i];
      const cible = id === 'moi' ? document.getElementById('btnAccount') : document.querySelector('#tabbar [data-tab="' + id + '"]');
      document.querySelectorAll('.visite-cible').forEach((x) => x.classList.remove('visite-cible'));
      if (!cible) { suivant(); return; }
      cible.classList.add('visite-cible');
      const r = cible.getBoundingClientRect();
      const dernier = i === BULLES.length - 1;
      ov.innerHTML = '<div class="visite-bulle' + (id === 'moi' ? ' en-haut' : '') + '" role="document">' +
        '<b>' + UI.esc(nom) + '</b><p>' + UI.esc(texte) + '</p>' +
        (i === 0 ? '<p class="visite-astuce">Astuce : un appui long sur une icône affiche son nom.</p>' : '') +
        '<div class="visite-bas"><span class="visite-n">' + (i + 1) + ' / ' + BULLES.length + '</span>' +
          (dernier ? '' : '<button class="btn ghost sm" data-fin>Passer</button>') +
          '<button class="btn primary sm" data-suiv>' + (dernier ? 'C\'est parti' : 'Suivant') + '</button></div>' +
        '<i class="visite-pointe" aria-hidden="true"></i></div>';
      const bulle = ov.querySelector('.visite-bulle');
      const larg = Math.min(300, innerWidth - 32);
      const cx = r.left + r.width / 2;
      const gauche = Math.max(16, Math.min(innerWidth - 16 - larg, cx - larg / 2));
      bulle.style.width = larg + 'px';
      bulle.style.left = gauche + 'px';
      bulle.style.setProperty('--pointe', (cx - gauche) + 'px');
      if (id === 'moi') bulle.style.top = (r.bottom + 14) + 'px';
      else bulle.style.bottom = (innerHeight - r.top + 14) + 'px';
      ov.querySelector('[data-suiv]').onclick = (e) => { e.stopPropagation(); suivant(); };
      const f = ov.querySelector('[data-fin]');
      if (f) f.onclick = (e) => { e.stopPropagation(); fermer(); };
      try { ov.querySelector('[data-suiv]').focus({ preventScroll: true }); } catch (e) {}
      UI.haptic('select');
    };
    const suivant = () => { i++; if (i >= BULLES.length) fermer(); else montrer(); };
    ov.onclick = (e) => { if (e.target === ov) suivant(); };
    requestAnimationFrame(() => { ov.classList.add('on'); montrer(); });
  }

  App.register('today', { mount: mount, unmount: unmount });
  global.Today = { mount, visite: (rejouer) => visite(rejouer) };
})(window);
