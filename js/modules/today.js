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
    if (!Store.get('useWeather', true)) return;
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
    { id: 'cafe',   icon: 'coffee', nom: 'Mon café', aria: 'Ouvrir le café' },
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
        '<button class="rowitem" data-m="' + m[0] + '"><span class="ic">' + Icon(m[1], 17) + '</span>' +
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

  function bind() {
    root.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { UI.haptic('light'); App.go(b.dataset.go); });
    root.querySelectorAll('[data-geste]').forEach((b) => b.onclick = () => {
      const g = b.dataset.geste;
      if (g === 'repas') { UI.haptic('light'); feuilleRepas(); }
      else if (g === 'eau') boireEau(b);
      else if (g === 'cafe') { UI.haptic('light'); App.go('#/manger/cafe'); }
      else if (g === 'humeur') { UI.haptic('light'); if (global.Health && Health.saisir) Health.saisir(); }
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

  App.register('today', { mount: mount, unmount: unmount });
  global.Today = { mount };
})(window);
