/* ============================================================
   EVER : Aujourd'hui

   L'accueil transversal (docs/DESIGN.md, §1.6). Il ne possède
   aucune donnée : il résume, et chaque carte ouvre l'écran
   propriétaire. Dans l'ordre :
     1. la pastille lieu et météo ;
     2. les gestes ronds (4 à 6, choisis dans Moi > Accueil et
        gestes : Repas, Eau, Mon café, Humeur, Séance, Je la porte) ;
     3. l'aperçu de la tenue du jour ;
     4. le bilan (une phrase, kcal et eau restantes, objectif du
        jour ajusté par la séance) ;
     5. le brief du jour (js/engines/brief.js) : 3 puces d'aperçu,
        la feuille complète au toucher ;
     6. 0 à 2 cartes de moment (anniversaire, ce soir, voir
        quelqu'un, nouvelle saison, bilan du dimanche, quête presque
        finie, midi), chacune masquable pour la journée.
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
    const suivis = /^(coll:meals|coll:healthDays|coll:garments|coll:outfits|coll:seances|coll:people|coll:calendarEvents|coll:media|coll:giftIdeas|setting:water\.|setting:tenuesJour|setting:place|setting:nutriGoals|setting:accueilGestes|setting:codexStock_ck|setting:dernier\.momentMasque|place$)/;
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
      pastille() + gestes() + carteTenue() + carteBilan() + carteBrief() + cartesMoment() +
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

  /* ---------- 2. Les gestes ----------
     Choisis et rangés dans Moi > Accueil et gestes (4 à 6), réglage
     `accueilGestes` : { ids, verre }. « Mon café » ne s'affiche
     qu'une fois un café habituel connu. */
  const GESTES = {
    repas:  { icon: 'plate',    nom: 'Repas',       aria: 'Ajouter un repas', desc: 'Photo, code-barres ou recettes' },
    eau:    { icon: 'water',    nom: (v) => '+' + v + ' ml', aria: (v) => 'Ajouter ' + v + ' ml d\'eau', desc: 'Un verre d\'un toucher' },
    cafe:   { icon: 'coffee',   nom: 'Mon café',    aria: 'Noter mon café habituel', desc: 'Ton café habituel' },
    humeur: { icon: 'pulse',    nom: 'Humeur',      aria: 'Noter mon humeur et ma journée', desc: 'Humeur et énergie' },
    seance: { icon: 'dumbbell', nom: 'Séance',      aria: 'Noter une séance de sport', desc: 'Noter une séance' },
    porte:  { icon: 'shirt',    nom: 'Je la porte', aria: 'Je porte la tenue du jour', desc: 'Tenue du jour portée' }
  };
  const GESTES_DEFAUT = ['repas', 'eau', 'cafe', 'humeur'];
  const GESTES_ORDRE = ['repas', 'eau', 'cafe', 'humeur', 'seance', 'porte'];
  function accueil() {
    const c = Store.get('accueilGestes', null) || {};
    let ids = (Array.isArray(c.ids) ? c.ids : GESTES_DEFAUT).filter((id, i, a) => GESTES[id] && a.indexOf(id) === i).slice(0, 6);
    if (!ids.length) ids = GESTES_DEFAUT.slice();
    return { ids: ids, verre: Number(c.verre) === 330 ? 330 : 250 };
  }
  const verre = () => accueil().verre;
  function cafeConnu() {
    try { return !!(global.Codex && Codex.cafeHabituel && Codex.cafeHabituel()); } catch (e) { return false; }
  }
  function gestesVisibles() {
    return accueil().ids.filter((id) => {
      if (id === 'cafe') return cafeConnu();
      if (id === 'seance') return !!(global.Sport && Sport.nouvelleSeance);
      if (id === 'porte') return !!(global.Outfits && Outfits.porter);
      return true;
    });
  }
  function gestes() {
    const v = verre();
    const ids = gestesVisibles();
    const val = (x) => (typeof x === 'function' ? x(v) : x);
    return '<div class="auj-gestes" data-n="' + ids.length + '" role="group" aria-label="Mes gestes">' + ids.map((id) => {
      const g = GESTES[id];
      return '<div class="auj-geste">' +
        '<button class="iconbtn" data-geste="' + id + '" aria-label="' + UI.attr(val(g.aria)) + '">' + Icon(g.icon, 22) + '</button>' +
        '<small aria-hidden="true">' + UI.esc(val(g.nom)) + '</small>' +
      '</div>';
    }).join('') + '</div>';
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
    const ml = verre();
    const avant = Food.eau(ml);
    UI.haptic('light');
    if (global.Anim && Anim.gouttes && btn) Anim.gouttes(btn);
    const total = avant + ml;
    UI.toast('+' + ml + ' ml · ' + litres(total) + ' aujourd\'hui', 5000, {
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
        ok.onclick = () => {
          /* C16 : une humeur basse, ou cinq jours sans voir personne,
             ouvre une proposition douce, une fois par jour au plus. */
          const proposer = doitProposerLien(choix.humeur);
          if (!proposer) UI.closeSheet();
          noterHumeur(choix, avant);
          if (proposer) proposerLien(sh);
        };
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

  function doitProposerLien(humeur) {
    if (Store.get('dernier.proposeLien', null) === jour()) return false;
    if (!global.Activities || typeof Activities.tirage !== 'function') return false;
    if (humeur && humeur <= 2) return true;
    let n = null;
    try { n = global.Mood && Mood.joursSansLien ? Mood.joursSansLien() : null; } catch (e) { n = null; }
    return n != null && n >= 5;
  }
  function troisIdeesAPlusieurs() {
    Store.set('dernier.proposeLien', jour());
    App.ouvrirDans('#/sortir/idees', { fn: () => Activities.tirage({ mode: 'trois', mood: 'seul' }) });
  }
  function proposerLien(sh) {
    Store.set('dernier.proposeLien', jour());
    const corps = sh.querySelector('.mbody.humeur');
    if (!corps) { UI.closeSheet(); return; }
    corps.innerHTML = '<h2 style="font-size:22px;margin-bottom:4px">C\'est noté</h2>' +
      '<p class="mdesc">Tu retrouves ton humeur dans Santé.</p>' +
      '<div class="list auj-lien">' +
        '<button class="rowitem" data-lien><span class="ic neutre">' + Icon('users', 17) + '</span>' +
          '<span class="tx"><b>Envie de voir quelqu\'un\u00a0?</b><small>Trois idées à plusieurs, près de chez toi</small></span>' +
          '<span class="rt">' + Icon('next', 15) + '</span></button>' +
      '</div>' +
      '<button class="btn ghost block" data-fermer>Fermer</button>';
    corps.querySelector('[data-lien]').onclick = () => {
      UI.haptic('light');
      UI.closeSheet();
      setTimeout(troisIdeesAPlusieurs, 180);
    };
    corps.querySelector('[data-fermer]').onclick = () => UI.closeSheet();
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

  /* ---------- 4. Le bilan ----------
     C4 : l'objectif du jour vient de Food.objectifJour (base +
     séance du jour) quand Manger-Forme l'expose ; sinon l'objectif
     de base. Il n'est jamais enregistré : Food.goals() reste la base. */
  function objectif() {
    const base = Food.goals();
    if (base.sport === false || !global.Food || typeof Food.objectifJour !== 'function') return { kcal: base.kcal, water: base.water, prot: base.prot, bonus: null };
    try {
      const o = Food.objectifJour(jour());
      if (o && isFinite(o.kcal)) return { kcal: o.kcal, water: isFinite(o.water) ? o.water : base.water, prot: o.prot, bonus: o.bonus || null };
    } catch (e) {}
    return { kcal: base.kcal, water: base.water, prot: base.prot, bonus: null };
  }
  function carteBilan() {
    const repasJamais = !Store.all('meals').length;
    const santeJamais = !Store.all('healthDays').length;
    if (repasJamais && santeJamais) {
      return premierPas('repas', 'plate', 'Note ton premier repas',
        'Le bilan du jour se remplit avec ton journal et ta santé.');
    }
    const g = objectif();
    const mange = Food.totals(Food.entries(jour())).kcal;
    const reste = Math.round((g.kcal || 2000) - mange);
    const eau = Food.water ? Food.water(jour()) : Store.get('water.' + jour(), 0);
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
        (g.bonus && g.bonus.kcal ? '<span class="auj-plus tabnum">Dont +' + UI.fmt.n(g.bonus.kcal) + ' kcal de séance</span>' : '') +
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

  /* ============================================================
     6. Les cartes de moment (N1)

     0 à 2 cartes sous le brief, choisies selon l'heure et les
     données. Chaque source rend une carte au format commun (§5.3
     du plan v14) : { id, prio, icon, sur, titre, sous, go, act }.
     Les producteurs des autres univers (Gifts.moment, Media.moment,
     FoodRoulette.moment) sont appelés derrière une garde ; le ✕
     masque une carte pour la journée (`dernier.momentMasque`).
     ============================================================ */
  const MAX_MOMENTS = 2;
  const essayer = (f) => { try { return f(); } catch (e) { console.warn('[EVER] moment', e); return null; } };
  const fn = (mod, nom) => (global[mod] && typeof global[mod][nom] === 'function' ? global[mod][nom] : null);

  function masques() {
    const m = Store.get('dernier.momentMasque', null);
    return m && m.day === jour() && Array.isArray(m.ids) ? m.ids : [];
  }
  function masquer(id) {
    const ids = masques();
    if (ids.indexOf(id) < 0) ids.push(id);
    Store.set('dernier.momentMasque', { day: jour(), ids: ids });
  }

  const quandJ = (n) => (n === 0 ? 'Aujourd\'hui' : n === 1 ? 'Demain' : 'Dans ' + n + ' jours');

  /* C15 : un anniversaire à J-14 ou moins. */
  function momentAnniv() {
    const prod = fn('Gifts', 'moment');
    if (prod) return prod();
    const l = global.Brief && Brief.prochains ? Brief.prochains(14) : [];
    const p = l && l[0];
    if (!p) return null;
    const idee = p.idees && p.idees[0] && p.idees[0].nom;
    return {
      id: 'anniv:' + p.id, prio: p.jours <= 3 ? 90 : 55, icon: 'gift',
      sur: quandJ(p.jours), titre: p.nom,
      sous: idee ? 'Sa liste : ' + idee : 'Sa date, le ' + p.le,
      go: p.hash || '#/sortir/cadeaux/' + encodeURIComponent(p.id),
      act: { label: 'Trouver une idée', fn: () => App.ouvrirDans(p.hash || '#/sortir/cadeaux/' + encodeURIComponent(p.id), { chaine: [{ sel: '[data-act="roue"]' }] }) }
    };
  }

  /* C17 : ce soir, un film de ma liste et un cocktail faisable. */
  function soireeMedia() {
    const cal = fn('Cal', 'dayEvents');
    if (!cal) return null;
    const now = Date.now();
    return (cal(jour()) || []).find((e) => e.kind === 'media' && e.end > now && new Date(e.start).getHours() >= 17) || null;
  }
  function momentSoir() {
    const h = new Date().getHours(), j = new Date().getDay();
    const ev = soireeMedia();
    if (!ev && !(h >= 18 && (j === 5 || j === 6))) return null;
    const film = fn('Media', 'pourCeSoir') ? essayer(() => Media.pourCeSoir()) : null;
    const ck = fn('Codex', 'faisables') ? essayer(() => Codex.faisables('ck', 1)) : null;
    const cocktail = Array.isArray(ck) && ck[0] ? ck[0] : null;
    if (!film && !cocktail) return null;
    const plats = (global.Media && Media.PLATEFORMES) || {};
    const moities = [];
    if (film) moities.push({ icon: 'film', sur: film.type === 'serie' ? 'Une série' : 'Un film',
      titre: film.titre, sous: film.plateforme && plats[film.plateforme] ? plats[film.plateforme].nom : (film.minutes ? film.minutes + ' min' : 'Dans ta liste'),
      ouvrir: () => App.ouvrirDans('#/sortir/films', fn('Media', 'ouvrir') ? { fn: () => Media.ouvrir(film.id) } : {}) });
    if (cocktail) moities.push({ icon: 'glass', sur: 'Un cocktail', titre: cocktail.nom,
      sous: 'Avec ton bar',
      ouvrir: () => App.ouvrirDans('#/manger/bar', fn('Codex', 'ouvrir') ? { fn: () => Codex.ouvrir(cocktail.id, 'ck') } : {}) });
    return { id: 'soir:' + jour(), prio: 70, icon: 'moon', sur: ev ? 'Ce soir · ' + ev.title : 'Ce soir', titre: 'Ce soir', moities: moities };
  }

  /* C16 : cinq jours sans voir personne, une proposition douce. */
  function momentLien() {
    if (Store.get('dernier.proposeLien', null) === jour()) return null;
    if (!fn('Activities', 'tirage') || !fn('Mood', 'joursSansLien')) return null;
    const n = Mood.joursSansLien();
    if (n == null || n < 5) return null;
    return { id: 'lien:' + jour(), prio: 60, icon: 'users', sur: 'Une idée', titre: 'Envie de voir quelqu\'un ?',
      sous: 'Trois idées de sortie à plusieurs.', ouvrir: troisIdeesAPlusieurs };
  }

  /* N2 : le dimanche à partir de 17 h. */
  function momentDimanche() {
    const d = new Date();
    if (d.getDay() !== 0 || d.getHours() < 17) return null;
    return { id: 'dimanche:' + jour(), prio: 50, icon: 'chart', sur: 'Dimanche', titre: 'Ta semaine en un coup d\'œil',
      sous: phraseSemaine(donneesSemaine()), ouvrir: bilanDimanche };
  }

  /* Une quête de la semaine à un pas de la fin. */
  const QUETE_GO = { journal: '#/forme/alimentation', analyse: '#/forme/alimentation', bouger: '#/forme/sante',
    seance: '#/forme/sante/sport', roulette: '#/manger/delices', sortir: '#/sortir/idees', decouvrir: '#/sortir/ville' };
  function momentQuete() {
    if (!fn('Game', 'quests')) return null;
    const q = (Game.quests() || []).find((x) => x.value > 0 && x.target - x.value === 1);
    if (!q) return null;
    return { id: 'quete:' + q.id, prio: 25, icon: q.icon || 'trophy', sur: 'Quête de la semaine', titre: q.nom,
      sous: 'Plus qu\'une, ' + q.value + ' sur ' + q.target + '.', go: QUETE_GO[q.id] || '#/moi/paliers' };
  }

  function moments() {
    const caches = masques();
    const sources = [momentAnniv, momentSoir, momentLien, () => (fn('Media', 'moment') ? Media.moment() : null),
      momentDimanche, momentQuete, () => (fn('FoodRoulette', 'moment') ? FoodRoulette.moment() : null)];
    return sources.map(essayer)
      .filter((c) => c && c.id && (c.titre || c.moities) && caches.indexOf(c.id) < 0)
      .sort((a, b) => (b.prio || 0) - (a.prio || 0))
      .slice(0, MAX_MOMENTS);
  }

  let enCours = [];
  function cartesMoment() {
    enCours = moments();
    if (!enCours.length) return '';
    return '<div class="auj-moments">' + enCours.map((c, i) => {
      const fermer = '<button class="iconbtn auj-moment-x" data-mx="' + i + '" aria-label="' + UI.attr('Masquer « ' + (c.titre || '') + ' » pour aujourd\'hui') + '">' + Icon('close', 14) + '</button>';
      if (c.moities) {
        return '<div class="panel auj-carte auj-moment soir" data-moment="' + UI.attr(c.id) + '">' +
          '<div class="auj-moment-tete"><span class="auj-ic">' + Icon(c.icon || 'moon', 18) + '</span>' +
            '<span class="tx"><small>' + UI.esc(c.sur || 'Ce soir') + '</small></span>' + fermer + '</div>' +
          '<div class="auj-moities">' + c.moities.map((m, k) =>
            '<button class="auj-moitie" data-mm="' + i + ':' + k + '">' +
              '<span class="auj-moitie-ic">' + Icon(m.icon, 16) + '</span>' +
              '<span class="tx"><small>' + UI.esc(m.sur) + '</small><b>' + UI.esc(m.titre) + '</b>' +
                (m.sous ? '<span class="auj-sous">' + UI.esc(m.sous) + '</span>' : '') + '</span></button>').join('') +
          '</div></div>';
      }
      const act = c.act && c.act.label && typeof c.act.fn === 'function';
      return '<div class="panel auj-carte auj-moment' + (act ? ' avec-act' : '') + '" data-moment="' + UI.attr(c.id) + '">' +
        '<div class="auj-moment-ligne">' +
          '<button class="auj-moment-main" data-mo="' + i + '">' +
            '<span class="auj-ic">' + Icon(c.icon || 'sparkle', 20) + '</span>' +
            '<span class="tx">' + (c.sur ? '<small>' + UI.esc(c.sur) + '</small>' : '') + '<b>' + UI.esc(c.titre) + '</b>' +
              (c.sous ? '<span class="auj-sous">' + UI.esc(c.sous) + '</span>' : '') + '</span>' +
          '</button>' + fermer +
        '</div>' +
        (act ? '<div class="auj-moment-bas"><button class="btn sm auj-moment-act" data-ma="' + i + '">' + UI.esc(c.act.label) + '</button></div>' : '') +
        '</div>';
    }).join('') + '</div>';
  }

  function lierMoments() {
    const c = (i) => enCours[Number(i)];
    root.querySelectorAll('[data-mo]').forEach((b) => b.onclick = () => {
      const m = c(b.dataset.mo);
      if (!m) return;
      UI.haptic('light');
      if (typeof m.ouvrir === 'function') m.ouvrir();
      else if (m.go) App.go(m.go);
    });
    root.querySelectorAll('[data-ma]').forEach((b) => b.onclick = () => {
      const m = c(b.dataset.ma);
      if (!m || !m.act || typeof m.act.fn !== 'function') return;
      UI.haptic('light');
      try { m.act.fn(); } catch (e) { console.error(e); }
    });
    root.querySelectorAll('[data-mm]').forEach((b) => b.onclick = () => {
      const [i, k] = b.dataset.mm.split(':');
      const m = c(i), moitie = m && m.moities && m.moities[Number(k)];
      if (!moitie) return;
      UI.haptic('light');
      moitie.ouvrir();
    });
    root.querySelectorAll('[data-mx]').forEach((b) => b.onclick = () => {
      const m = c(b.dataset.mx);
      if (!m) return;
      UI.haptic('light');
      const carte = b.closest('.auj-moment');
      masquer(m.id);
      if (carte) carte.classList.add('part');
      setTimeout(() => { if (root && actif) render(); }, 200);
    });
  }

  /* ============================================================
     Le bilan du dimanche (N2, C19)

     Une feuille de verre : forme, assiette, sport, sorties, tenues,
     la tasse à remplir, une phrase pour la semaine. Chaque ligne
     ouvre l'écran qui possède la donnée : rien n'est recopié.
     ============================================================ */
  function donneesSemaine() {
    const o = {};
    o.forme = essayer(() => (fn('Health', 'momentSemaine') ? Health.momentSemaine() : null));
    if (!o.forme) {
      const B = essayer(() => (fn('Health', 'bilan') ? Health.bilan() : null));
      if (B && !B.vide && B.titre) o.forme = { feu: { ok: 'vert', surveiller: 'orange', medecin: 'rouge' }[B.niveau] || 'neutre', phrase: B.titre, lignes: [] };
    }
    const S = essayer(() => (fn('Food', 'summary') ? Food.summary(7) : null)) || [];
    const notes = S.filter((d) => d.kcal > 0);
    o.assiette = notes.length ? { jours: notes.length, kcal: Math.round(notes.reduce((a, d) => a + d.kcal, 0) / notes.length),
      prot: Math.round(notes.reduce((a, d) => a + (d.prot || 0), 0) / notes.length) } : null;
    o.sport = essayer(() => (fn('Sport', 'semaine') ? Sport.semaine(7) : null));
    o.sorties = essayer(() => (fn('Activities', 'semaine') ? Activities.semaine() : null));
    o.tenues = essayer(() => (fn('Outfits', 'semaine') ? Outfits.semaine() : null));
    const v = essayer(() => (fn('Mood', 'pluVide') ? Mood.pluVide(7) : null));
    const mol = v && v.molecule && global.MOODS && MOODS.MOLECULES ? MOODS.MOLECULES[v.molecule] : null;
    o.tasse = mol ? { nom: mol.court || mol.nom, role: mol.role, vide: v.compte === 0 } : null;
    return o;
  }

  /* Une phrase pour la semaine, par règles : ce qui a été tenu,
     puis une seule chose à tenter. Jamais d'injonction. */
  function phraseSemaine(o) {
    const bien = [], tenter = [];
    if (o.sport && o.sport.seances >= 2) bien.push(o.sport.seances + ' séances');
    else if (o.sport && o.sport.seances === 0) tenter.push('une séance courte');
    if (o.assiette && o.assiette.jours >= 5) bien.push('un journal tenu ' + o.assiette.jours + ' jours');
    if (o.sorties && o.sorties.avecQuelquun > 0) bien.push(o.sorties.avecQuelquun > 1 ? o.sorties.avecQuelquun + ' moments à plusieurs' : 'un moment à plusieurs');
    else if (o.sorties) tenter.push('un moment avec quelqu\'un');
    if (o.tasse && o.tasse.vide && !tenter.length) tenter.push(String(o.tasse.nom).toLowerCase());
    if (!bien.length && !tenter.length) return 'Une semaine calme. La prochaine se remplit au fil des gestes.';
    let p = bien.length ? 'Belle semaine : ' + (bien.length > 1 ? bien.slice(0, -1).join(', ') + ' et ' + bien[bien.length - 1] : bien[0]) + '.' : 'Une semaine tranquille.';
    if (tenter[0]) p += ' Cette semaine, peut-être ' + tenter[0] + '.';
    return p;
  }

  function bilanDimanche() {
    const o = donneesSemaine();
    const lignes = [];
    const l = (icon, titre, valeur, go) => lignes.push({ icon, titre, valeur, go });
    if (o.forme) l('pulse', 'Forme', o.forme.phrase || 'Pas encore de tendance', '#/forme/sante');
    l('plate', 'Assiette', o.assiette ? o.assiette.jours + ' jour' + (o.assiette.jours > 1 ? 's' : '') + ' notés · ' + UI.fmt.n(o.assiette.kcal) + ' kcal en moyenne'
      : 'Rien de noté cette semaine', '#/forme/alimentation');
    if (o.sport) l('dumbbell', 'Sport', o.sport.seances ? o.sport.seances + ' séance' + (o.sport.seances > 1 ? 's' : '') + ' · ' + UI.fmt.n(o.sport.minutes) + ' min'
      : 'Aucune séance', '#/forme/sante/sport');
    if (o.sorties) l('activity', 'Sorties', o.sorties.sorties ? o.sorties.sorties + ' sortie' + (o.sorties.sorties > 1 ? 's' : '') +
      (o.sorties.avecQuelquun ? ' · ' + o.sorties.avecQuelquun + ' à plusieurs' : '') : 'Pas de sortie notée', '#/sortir/idees');
    if (o.tenues) l('shirt', 'Tenues', (o.tenues.portees ? o.tenues.portees + ' portée' + (o.tenues.portees > 1 ? 's' : '') : 'Aucune portée') +
      (o.tenues.dormantes ? ' · ' + o.tenues.dormantes + ' pièce' + (o.tenues.dormantes > 1 ? 's' : '') + ' qui dort' + (o.tenues.dormantes > 1 ? 'ent' : '') : ''), '#/style/tenues');
    if (o.tasse) l('heart', 'Tasse à remplir', o.tasse.nom + (o.tasse.role ? ' · ' + o.tasse.role.toLowerCase() : ''), '#/moi/paliers');
    UI.openSheet('<div class="mbody auj-semaine">' +
      '<h2 style="font-size:22px;margin-bottom:4px">Ta semaine</h2>' +
      '<p class="mdesc">' + UI.esc(phraseSemaine(o)) + '</p>' +
      '<div class="list">' + lignes.map((x, i) =>
        '<button class="rowitem" data-sg="' + i + '"><span class="ic neutre">' + Icon(x.icon, 17) + '</span>' +
        '<span class="tx"><b>' + UI.esc(x.titre) + '</b><small>' + UI.esc(x.valeur) + '</small></span>' +
        '<span class="rt">' + Icon('next', 15) + '</span></button>').join('') + '</div>' +
      '<p class="auj-note" style="margin-top:12px">Une lecture de tendance, pas un avis médical.</p>' +
      '</div>', {
      onMount: (sh) => sh.querySelectorAll('[data-sg]').forEach((b) => b.onclick = () => {
        const x = lignes[Number(b.dataset.sg)];
        UI.haptic('light');
        UI.closeSheet();
        setTimeout(() => App.go(x.go), 180);
      })
    });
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

  /* C18 : la séance s'ouvre sur aujourd'hui ; une fois enregistrée,
     l'objectif du jour (C4) suit au redessin. */
  function seance() {
    UI.haptic('light');
    if (!global.Sport || !Sport.nouvelleSeance) { App.go('#/forme/sante/sport'); return; }
    Sport.nouvelleSeance(jour(), () => { if (root && actif) render(); });
  }
  function jeLaPorte() {
    if (!global.Outfits || !Outfits.porter) { App.go('#/style/tenues'); return; }
    let deja = null, t = null;
    try { deja = Outfits.porteeAujourdhui ? Outfits.porteeAujourdhui() : null; } catch (e) { deja = null; }
    if (deja) { UI.haptic('light'); UI.toast('Déjà portée aujourd\'hui'); return; }
    try { const l = Outfits.duJour ? Outfits.duJour() : null; t = l && l[0]; } catch (e) { t = null; }
    if (!t) { UI.haptic('light'); App.go('#/style/tenues'); return; }
    Outfits.porter(t.id || undefined);
  }

  function bind() {
    root.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { UI.haptic('light'); App.go(b.dataset.go); });
    root.querySelectorAll('[data-geste]').forEach((b) => b.onclick = () => {
      const g = b.dataset.geste;
      if (g === 'repas') { UI.haptic('light'); feuilleRepas(); }
      else if (g === 'eau') boireEau(b);
      else if (g === 'cafe') monCafe();
      else if (g === 'humeur') { UI.haptic('light'); feuilleHumeur(); }
      else if (g === 'seance') seance();
      else if (g === 'porte') jeLaPorte();
    });
    root.querySelectorAll('[data-tenue]').forEach((b) => b.onclick = (ev) => {
      ev.stopPropagation();
      const a = b.dataset.tenue;
      if (a === 'porter') Outfits.porter(b.dataset.id || undefined);
      else if (a === 'autre') Outfits.autre();
      else if (a === 'changer') { UI.haptic('light'); if (Outfits.changer) Outfits.changer(); else App.go('#/style/tenues'); }
    });
    lierBrief();
    lierMoments();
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
  global.Today = {
    mount, visite: (rejouer) => visite(rejouer),
    /* Pour Moi > Accueil et gestes */
    GESTES, GESTES_ORDRE, GESTES_DEFAUT, accueil, cafeConnu,
    moments, bilanDimanche
  };
})(window);
