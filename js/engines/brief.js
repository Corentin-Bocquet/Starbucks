/* ============================================================
   EVER : Brief du jour

   La « newsletter » du matin (docs/NEWSLETTER.md, PLAN 3C),
   rendue dans l'app au lieu d'un mail. Elle se lit en trois
   minutes et vit en deux couches (DESIGN §5.6) :

     Couche 1, sans IA, tout de suite :
       météo et tenue, ta forme (bilan, kcal et eau restantes),
       crypto (CoinGecko, sans clé), tes proches à J-14 (avec la
       première idée de « Sa liste »), « Il y a X ans » (Wikimedia,
       sans clé, masqué hors ligne).

     Couche 2, avec l'IA, un seul appel groupé par jour :
       le fait prouvé, la leçon (5 domaines en rotation), les
       indices, le monde, ce soir et 5 idées atypiques.

   Chaque section a son propre état. Une section IA en panne
   montre sa version de la veille, datée, ou « Revient demain » :
   jamais un sablier sans fin, jamais un écran vide.

   Stockage :
     brief.<date>   le brief IA du jour (local, 8 jours gardés) ;
     brief.histoire.<date>  l'événement « Il y a X ans » du jour (local) ;
     briefHistory   les titres déjà envoyés (anti-répétition) ;
     briefReponses  les réponses aux questions de la leçon ;
     briefConfig    sections actives, ordre, domaines ;
     _briefCrypto   le dernier cours (local, 10 min).
   ============================================================ */
(function (global) {
  'use strict';

  /* ---------- Les sections ---------- */
  const SECTIONS = [
    { id: 'meteo',   nom: 'Météo et tenue',        icon: 'sun',      teinte: 'ciel',   ia: false },
    { id: 'proches', nom: 'Tes proches',           icon: 'gift',     teinte: 'rose',   ia: false },
    { id: 'fait',    nom: 'Le fait prouvé du jour', icon: 'sparkle', teinte: 'violet', ia: true },
    { id: 'lecon',   nom: 'Leçon du jour',         icon: 'book',     teinte: 'ambre',  ia: true },
    { id: 'histoire', nom: 'Il y a X ans',         icon: 'clock',    teinte: 'ambre',  ia: false },
    { id: 'marches', nom: 'Marchés',               icon: 'chart',    teinte: 'menthe', ia: true },
    { id: 'monde',   nom: 'Monde',                 icon: 'flag',     teinte: 'bleu',   ia: true },
    { id: 'soir',    nom: 'Ce soir',               icon: 'moon',     teinte: 'nuit',   ia: true },
    { id: 'idees',   nom: '5 idées atypiques',     icon: 'dice',     teinte: 'corail', ia: true },
    { id: 'forme',   nom: 'Ta forme',              icon: 'pulse',    teinte: 'vert',   ia: false }
  ];
  const PAR_ID = {};
  SECTIONS.forEach((s) => { PAR_ID[s.id] = s; });
  const IA_IDS = SECTIONS.filter((s) => s.ia).map((s) => s.id);

  const DOMAINES = [
    { id: 'youtube',    nom: 'YouTube' },
    { id: 'muscu',      nom: 'Musculation' },
    { id: 'ia',         nom: 'IA et Claude' },
    { id: 'amf',        nom: 'AMF' },
    { id: 'patrimoine', nom: 'Gestion de patrimoine' }
  ];

  const HEURE = 6;            // le brief IA du jour se prépare à partir de 6 h
  const GARDER = 8;           // jours de briefs gardés (pour la version de la veille)
  const HISTO_MAX = 240;      // titres gardés
  const HISTO_PROMPT = 60;    // titres envoyés à l'IA
  const RELANCE = 3600e3;     // après un échec, une nouvelle tentative au plus toutes les heures
  const ESSAIS = 3;           // et 3 tentatives automatiques par jour

  const jour = () => UI.day.today();
  const cle = (d) => 'brief.' + d;
  const esc = (s) => UI.esc(s == null ? '' : String(s));
  const sansAccent = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  /* Le tiret cadratin n'a pas sa place dans l'app, même s'il vient
     de l'IA. */
  const propre = (s) => String(s == null ? '' : s).replace(/\s*\u2014\s*/g, ', ').replace(/\s+/g, ' ').trim()
    /* « +0,4 % » ou « 8 112 points » ne se coupent pas en fin de ligne. */
    .replace(/(\d) (%|€|°|\$|points?\b|pts\b)/g, '$1\u00a0$2').replace(/(\d) (\d{3})\b/g, '$1\u202f$2');

  /* ---------- Réglages ---------- */
  function config() {
    const c = Store.get('briefConfig', null) || {};
    const ids = SECTIONS.map((s) => s.id);
    const ordre = (Array.isArray(c.ordre) ? c.ordre : []).filter((id) => PAR_ID[id]);
    ids.forEach((id) => { if (ordre.indexOf(id) < 0) ordre.push(id); });
    const off = (Array.isArray(c.off) ? c.off : []).filter((id) => PAR_ID[id]);
    let dom = (Array.isArray(c.domaines) ? c.domaines : DOMAINES.map((d) => d.id)).filter((id) => DOMAINES.some((d) => d.id === id));
    if (!dom.length) dom = DOMAINES.map((d) => d.id);
    return { ordre: ordre, off: off, domaines: dom };
  }
  function setConfig(patch) {
    const c = Object.assign(config(), patch);
    Store.set('briefConfig', { ordre: c.ordre, off: c.off, domaines: c.domaines });
    signaler();
  }
  const actives = () => { const c = config(); return c.ordre.filter((id) => c.off.indexOf(id) < 0); };
  const iaActives = () => actives().filter((id) => PAR_ID[id].ia);

  /* La leçon tourne sur les domaines choisis, un par jour. */
  function domaineDuJour(d) {
    const dom = config().domaines;
    const [y, m, j] = String(d || jour()).split('-').map(Number);
    const n = Math.floor(Date.UTC(y, m - 1, j) / 864e5);
    const id = dom[((n % dom.length) + dom.length) % dom.length];
    return DOMAINES.find((x) => x.id === id) || DOMAINES[0];
  }

  /* ---------- Anti-répétition ---------- */
  const historique = () => { const h = Store.get('briefHistory', []); return Array.isArray(h) ? h : []; };
  function memoriser(d, sections) {
    const h = historique();
    const vus = new Set(h.map((x) => String(x.t).toLowerCase()));
    sections.forEach((s) => {
      if (['fait', 'lecon', 'idees', 'soir'].indexOf(s.id) < 0) return;
      /* De la leçon, seul le sujet compte, pas « Erreur commune ». */
      const items = s.id === 'lecon' ? s.items.slice(0, 1) : s.items;
      items.forEach((it) => {
        const t = propre(it.titre).slice(0, 140);
        if (!t || vus.has(t.toLowerCase())) return;
        vus.add(t.toLowerCase());
        h.push({ d: d, s: s.id, t: s.id === 'lecon' && s.domaine ? s.domaine + ' : ' + t : t });
      });
    });
    Store.set('briefHistory', h.slice(-HISTO_MAX));
  }
  function oublier() { Store.set('briefHistory', []); signaler(); }
  /* Import facultatif d'une liste existante (le registre Notion,
     collé à la main) : un titre par ligne. */
  function importer(texte) {
    const h = historique();
    const vus = new Set(h.map((x) => String(x.t).toLowerCase()));
    let n = 0;
    String(texte || '').split(/\r?\n/).map(propre).filter(Boolean).forEach((t) => {
      if (vus.has(t.toLowerCase())) return;
      vus.add(t.toLowerCase()); n++;
      h.push({ d: 'import', s: 'import', t: t.slice(0, 140) });
    });
    Store.set('briefHistory', h.slice(-HISTO_MAX));
    signaler();
    return n;
  }

  /* ---------- Réponses aux questions de la leçon ---------- */
  const reponses = () => { const r = Store.get('briefReponses', {}); return r && typeof r === 'object' ? r : {}; };
  function repondre(d, texte) {
    const r = reponses();
    const b = lire(d) || {};
    const s = (b.sections || []).find((x) => x.id === 'lecon') || {};
    const t = propre(texte).slice(0, 600);
    if (!t) delete r[d];
    else r[d] = { domaine: s.domaine || domaineDuJour(d).nom, sujet: s.items && s.items[0] ? s.items[0].titre : '', question: s.question || '', reponse: t, at: Date.now() };
    /* 60 réponses suffisent pour ajuster le niveau. */
    const cles = Object.keys(r).sort();
    while (cles.length > 60) delete r[cles.shift()];
    Store.set('briefReponses', r);
    signaler();
  }

  /* ---------- Cache local du brief IA ---------- */
  const lire = (d) => Store.get(cle(d), null);
  function ecrire(d, v) { Store.set(cle(d), v); nettoyer(); }
  function nettoyer() {
    const limite = UI.day.add(jour(), -GARDER);
    const pre = Store.NS + 's.brief.';
    try {
      Object.keys(localStorage).forEach((k) => {
        if (k.indexOf(pre) !== 0) return;
        const m = k.slice(pre.length).match(/(\d{4}-\d{2}-\d{2})$/);
        if (m && m[1] < limite) localStorage.removeItem(k);
      });
    } catch (e) {}
  }

  /* ---------- Abonnements ---------- */
  function signaler() { Store.emit('brief:maj', jour()); }
  const on = (fn) => Store.on('brief:maj', fn);

  /* ============================================================
     Couche 1 : sans IA
     ============================================================ */
  let c1 = { wx: null, crypto: null, histoire: null, pret: false };
  let c1Vol = null;

  function avecDelai(p, ms) {
    return Promise.race([p, new Promise((res) => setTimeout(() => res(null), ms))]);
  }

  const COINS = [['bitcoin', 'BTC'], ['ethereum', 'ETH'], ['solana', 'SOL']];
  let cryptoKO = 0;           // après un échec, on laisse CoinGecko tranquille 5 min
  async function crypto() {
    const memo = Store.get('_briefCrypto', null);
    if (memo && Date.now() - memo.at < 10 * 60e3) return memo;
    if (navigator.onLine === false || Date.now() - cryptoKO < 5 * 60e3) return memo;
    const ctl = global.AbortController ? new AbortController() : null;
    const t = setTimeout(() => { if (ctl) ctl.abort(); }, 6000);
    try {
      const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=eur&include_24hr_change=true',
        ctl ? { signal: ctl.signal } : {});
      if (!r.ok) throw new Error('coingecko');
      const j = await r.json();
      const data = COINS.map(([id, sym]) => {
        const x = j && j[id];
        if (!x || typeof x.eur !== 'number' || !isFinite(x.eur)) return null;
        const v = Number(x.eur_24h_change);
        return { sym: sym, prix: x.eur, varia: isFinite(v) ? v : null };
      }).filter(Boolean);
      if (!data.length) throw new Error('coingecko');
      const out = { at: Date.now(), data: data };
      Store.set('_briefCrypto', out);
      return out;
    } catch (e) {
      /* Échec silencieux : le dernier cours connu, daté, ou rien. */
      cryptoKO = Date.now();
      return memo;
    } finally { clearTimeout(t); }
  }

  /* ---------- Il y a X ans (N13) ----------
     L'API publique « On this day » de Wikimedia, sans clé. Un seul
     appel par jour, gardé dans `brief.histoire.<date>` (local) ;
     hors ligne ou en échec, la section se masque. */
  let histoireKO = 0;
  async function histoire() {
    const d = jour();
    const k = 'brief.histoire.' + d;
    const memo = Store.get(k, null);
    if (memo) return memo;
    if (navigator.onLine === false || Date.now() - histoireKO < 30 * 60e3) return null;
    const [y, m, j] = d.split('-');
    const ctl = global.AbortController ? new AbortController() : null;
    const t = setTimeout(() => { if (ctl) ctl.abort(); }, 6000);
    try {
      const r = await fetch('https://api.wikimedia.org/feed/v1/wikipedia/fr/onthisday/selected/' + m + '/' + j,
        Object.assign({ headers: { 'Accept': 'application/json' } }, ctl ? { signal: ctl.signal } : {}));
      if (!r.ok) throw new Error('wikimedia');
      const data = await r.json();
      const an = Number(y);
      const liste = (data && Array.isArray(data.selected) ? data.selected : [])
        .filter((e) => e && e.text && isFinite(e.year) && e.year < an);
      if (!liste.length) throw new Error('wikimedia');
      /* Un anniversaire rond d'abord (100, 50, 25, 10 ans), sinon le
         premier de la sélection du jour. */
      const rond = (e) => { const n = an - e.year; return n % 100 === 0 ? 4 : n % 50 === 0 ? 3 : n % 25 === 0 ? 2 : n % 10 === 0 ? 1 : 0; };
      const e = liste.slice().sort((a, b) => rond(b) - rond(a))[0];
      const page = Array.isArray(e.pages) && e.pages[0] ? e.pages[0] : null;
      const url = page && page.content_urls && (page.content_urls.mobile || page.content_urls.desktop) ? (page.content_urls.mobile || page.content_urls.desktop).page : '';
      const n = an - e.year;
      const out = { at: Date.now(), annee: e.year, ans: n, texte: propre(e.text).slice(0, 400), source: url ? String(url) : 'Wikipédia' };
      Store.set(k, out);
      return out;
    } catch (err) {
      histoireKO = Date.now();
      return null;
    } finally { clearTimeout(t); }
  }

  function sectionHistoire() {
    const h = c1.histoire;
    if (!h || navigator.onLine === false && !h.texte) return { etat: c1.pret ? 'vide' : 'attente', items: [] };
    return { etat: 'ok', titre: 'Il y a ' + h.ans + ' ans', items: [{ titre: String(h.annee), texte: h.texte, source: h.source }] };
  }

  /* Météo, crypto et « Il y a X ans » en parallèle : l'un ne retient
     pas l'autre. */
  function chargerCouche1() {
    if (c1Vol) return c1Vol;
    c1Vol = (async () => {
      const [wx, cr, hi] = await Promise.allSettled([
        Store.get('useWeather', true) && global.Ctx ? avecDelai(Ctx.weather(), 5000) : Promise.resolve(null),
        crypto(),
        actives().indexOf('histoire') >= 0 ? histoire() : Promise.resolve(null)
      ]);
      c1 = { wx: wx.status === 'fulfilled' ? wx.value : null, crypto: cr.status === 'fulfilled' ? cr.value : null,
        histoire: hi.status === 'fulfilled' ? hi.value : null, pret: true };
      c1Vol = null;
      signaler();
      return c1;
    })();
    return c1Vol;
  }

  function sectionMeteo() {
    const items = [];
    const wx = c1.wx;
    const p = global.Ctx ? Ctx.place() : { name: '' };
    if (wx && wx.temp != null) {
      const bouts = [];
      if (wx.tmin != null && wx.tmax != null) bouts.push('De ' + wx.tmin + '° à ' + wx.tmax + '°');
      if (wx.rainProb != null) bouts.push('pluie ' + wx.rainProb + ' %');
      if (wx.wind != null) bouts.push('vent ' + wx.wind + ' km/h');
      items.push({ titre: (p.name ? p.name + ' · ' : '') + wx.temp + '°, ' + String(wx.text || '').toLowerCase(),
        texte: bouts.length ? bouts.join(', ') + '.' : '' });
    }
    try {
      const tenues = global.Outfits && Outfits.duJour ? Outfits.duJour() : null;
      if (tenues && tenues.length) {
        const t = tenues[0];
        const noms = (t.pieces || []).map((x) => (typeof x === 'string' ? x : x && x.nom)).filter(Boolean);
        items.push({ titre: 'À porter : ' + (t.nom || 'ta tenue du jour'), texte: noms.slice(0, 4).join(', ') + (noms.length > 4 ? '…' : ''),
          lien: '#/style/tenues' });
      } else if (global.Outfits && Outfits.nbPieces && Outfits.nbPieces() >= 3) {
        items.push({ titre: 'Ta tenue t\'attend', texte: 'Style la compose avec ta penderie et la météo.', lien: '#/style/tenues' });
      }
    } catch (e) {}
    return { etat: items.length ? 'ok' : (c1.pret ? 'vide' : 'attente'), items: items };
  }

  /* C4 : l'objectif ajusté par la séance du jour, jamais enregistré. */
  function objectifDuJour(d) {
    const base = Food.goals();
    if (base.sport !== false && typeof Food.objectifJour === 'function') {
      try {
        const o = Food.objectifJour(d);
        if (o && isFinite(o.kcal)) return { kcal: o.kcal, water: isFinite(o.water) ? o.water : base.water, bonus: o.bonus || null };
      } catch (e) {}
    }
    return { kcal: base.kcal, water: base.water, bonus: null };
  }

  function sectionForme() {
    if (!global.Food || !Food.goals) return { etat: 'vide', items: [] };
    const items = [];
    try {
      /* Version filtrée : le bilan et l'alerte seulement, sinon « RAS ».
         Health.bilan rend l'ancienne liste ou le bilan du moteur. */
      let B = null;
      try { B = global.Health && Health.bilan ? Health.bilan() : null; } catch (e) { B = null; }
      const nom = (x) => String(x.titre || '').toLowerCase();
      if (Array.isArray(B)) {
        const mauvais = B.filter((x) => x.etat === 'mauvais'), moyens = B.filter((x) => x.etat === 'moyen');
        if (mauvais.length || moyens.length) {
          const a = (mauvais.length ? mauvais : moyens)[0];
          items.push({ titre: 'À surveiller : ' + nom(a), texte: propre(a.solution || a.constat || ''), note: 'Pas un avis médical.', lien: '#/forme/sante' });
        } else if (B.length) {
          items.push({ titre: 'RAS', texte: 'Ta semaine est dans les clous.', lien: '#/forme/sante' });
        }
      } else if (B && typeof B === 'object' && !B.vide) {
        const l = Array.isArray(B.lignes) ? B.lignes[0] : null;
        if (B.niveau && B.niveau !== 'ok' && l) {
          items.push({ titre: 'À surveiller : ' + nom(l), texte: propre([l.valeur, l.repere].filter(Boolean).join(', ')),
            note: 'Pas un avis médical.', lien: '#/forme/sante' });
        } else if (B.niveau === 'ok') {
          items.push({ titre: 'RAS', texte: propre(B.titre) || 'Ta semaine est dans les clous.', lien: '#/forme/sante' });
        }
      }
      const d = jour(), g = objectifDuJour(d);
      const mange = Food.totals(Food.entries(d)).kcal || 0;
      const reste = Math.round((g.kcal || 2000) - mange);
      const eau = Food.water ? Food.water(d) : Store.get('water.' + d, 0);
      const eauReste = Math.max(0, (g.water || 2500) - (eau || 0));
      const litres = (Math.round(eauReste / 100) / 10).toLocaleString('fr-FR') + ' L';
      const n = (v) => UI.fmt.n(v).replace(/\u202f/g, '\u00a0');
      items.push({ titre: reste >= 0 ? 'Il te reste ' + n(reste) + ' kcal' : n(-reste) + ' kcal au-dessus',
        texte: (eauReste > 0 ? 'Et ' + litres + ' d\'eau à boire.' : 'Ton objectif d\'eau est atteint.') +
          (g.bonus && g.bonus.kcal ? ' Objectif du jour : +' + n(g.bonus.kcal) + ' kcal (' + propre(g.bonus.raison || 'séance') + ').' : ''),
        lien: '#/forme/alimentation' });
    } catch (e) {}
    return { etat: items.length ? 'ok' : 'vide', items: items };
  }

  /* Les proches à J-`jours` ou moins. Forme du contrat
     Gifts.prochains (zone Sortir) : quand Cadeaux l'expose, c'est lui
     qui fait foi (avec « Sa liste ») ; sinon le calcul local, sans
     idées. */
  function prochainsLocal(jours) {
    const out = [];
    const auj = jour();
    const [y, m, j] = auj.split('-').map(Number);
    const base = Date.UTC(y, m - 1, j);
    Store.all('people').forEach((p) => {
      const dt = String(p.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || !p.nom) return;
      const mm = Number(dt.slice(5, 7));
      let jj = Number(dt.slice(8, 10));
      /* Un 29 février fêté le 28 les années sans. */
      const jourValide = (an) => (mm === 2 && jj === 29 && !(an % 4 === 0 && (an % 100 !== 0 || an % 400 === 0))) ? 28 : jj;
      let cible = Date.UTC(y, mm - 1, jourValide(y));
      if (cible < base) cible = Date.UTC(y + 1, mm - 1, jourValide(y + 1));
      const ecart = Math.round((cible - base) / 864e5);
      if (ecart > (jours == null ? 14 : jours)) return;
      out.push({ id: p.id, nom: p.nom, relation: p.relation || '', photo: p.photo || null, photoUrl: p.photoUrl || null,
        jours: ecart, le: new Date(cible).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }),
        idees: [], hash: '#/sortir/cadeaux/' + encodeURIComponent(p.id) });
    });
    return out.sort((a, b) => a.jours - b.jours);
  }
  function prochains(jours) {
    if (global.Gifts && typeof Gifts.prochains === 'function') {
      try {
        const l = Gifts.prochains(jours == null ? 14 : jours);
        if (Array.isArray(l)) return l.filter((p) => p && p.nom && isFinite(p.jours));
      } catch (e) { console.warn('[EVER] Gifts.prochains', e); }
    }
    try { return prochainsLocal(jours); } catch (e) { return []; }
  }
  const quandProche = (n) => (n === 0 ? 'aujourd\'hui' : n === 1 ? 'demain' : 'dans ' + n + ' jours');

  function sectionProches() {
    const items = prochains(14).map((p) => {
      const quand = quandProche(p.jours);
      const idee = p.idees && p.idees[0] && p.idees[0].nom ? p.idees[0].nom : null;
      return { ecart: p.jours, titre: p.nom + ' · ' + quand, apercu: 'Pense à ' + p.nom + ' : c\'est ' + quand,
        texte: 'Sa date importante, le ' + p.le + '. ' + (idee
          ? 'Dans sa liste : ' + idee + '.'
          : (p.jours <= 3 ? 'C\'est le moment de penser au cadeau.' : 'Tu as le temps de trouver une idée.')),
        lien: p.hash || '#/sortir/cadeaux/' + encodeURIComponent(p.id) };
    });
    return { etat: items.length ? 'ok' : 'vide', items: items.slice(0, 3) };
  }

  /* ============================================================
     Couche 2 : l'IA, un seul appel groupé par jour
     ============================================================ */
  let enVol = null;

  function etatJour(d) {
    const b = lire(d);
    if (b && Array.isArray(b.sections)) return 'pret';
    if (enVol) return 'attente';
    if (b && b.echec) return 'echec';
    return 'rien';
  }

  /* Faut-il appeler l'IA maintenant ? À la première ouverture après
     6 h, puis plus jamais de la journée (sauf Régénérer). Après un
     échec, on retente au plus une fois par heure, 3 fois par jour. */
  function doitGenerer() {
    const d = jour();
    if (enVol || new Date().getHours() < HEURE) return false;
    if (!iaActives().length) return false;
    if (!global.AI || !AI.available()) return false;
    if (navigator.onLine === false) return false;
    const b = lire(d);
    if (b && Array.isArray(b.sections)) return false;
    if (b && b.echec && ((b.essais || 0) >= ESSAIS || Date.now() - (b.at || 0) < RELANCE)) return false;
    return true;
  }

  function prompt(d, ids, wx) {
    const p = global.Ctx ? Ctx.place() : { name: 'Paris' };
    const ville = p.name || 'Paris';
    const dom = domaineDuJour(d);
    const [y, m, j] = d.split('-').map(Number);
    const date = new Date(y, m - 1, j).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const deja = historique().slice(-HISTO_PROMPT).map((h) => h.t);
    const passees = Object.keys(reponses()).sort().map((k) => reponses()[k])
      .filter((r) => r && r.domaine === dom.nom).slice(-3);

    const L = [];
    L.push('Tu prépares le brief du matin d\'un ami, à lire en 3 minutes dans son app.');
    L.push('Date : ' + date + '. Ville : ' + ville + (p.admin ? ' (' + p.admin + ')' : '') + '.' +
      (wx && wx.temp != null ? ' Météo : ' + wx.temp + '°, ' + String(wx.text || '').toLowerCase() + '.' : ''));
    L.push('Règles :');
    L.push('- Français, ton de pote, phrases courtes et concrètes. Jamais de tiret cadratin.');
    L.push('- Aucun chiffre inventé. Chaque chiffre vient de ta recherche et sa source est dans "source" (nom du site ou URL). Sans source, pas de chiffre.');
    L.push('- 3 éléments au maximum par section (sauf "idees" : 5). Rien d\'utile ? Renvoie la section avec "items" vide.');
    L.push('- "date" vaut "' + d + '".');
    L.push('Sections, dans cet ordre (id entre guillemets) :');
    ids.forEach((id) => {
      if (id === 'fait') L.push('- "fait", titre "Le fait prouvé du jour" : 1 élément. titre = l\'étude avec le chercheur et l\'année (ex. "Asch, 1951 : le conformisme"). texte = le fait clé chiffré, en 1 ou 2 phrases. application = comment s\'en servir aujourd\'hui, en une ligne. source obligatoire.');
      if (id === 'lecon') {
        L.push('- "lecon", titre "Leçon du jour", domaine "' + dom.nom + '" : exactement 3 éléments, dans cet ordre : ' +
          '{titre: le sujet précis, texte: l\'insight}, {titre: "Erreur commune", texte}, {titre: "Action immédiate", texte: une action faisable aujourd\'hui}. ' +
          '"question" = une question active à laquelle répondre en 1 ou 2 phrases.');
        if (passees.length) L.push('  Ses dernières réponses en ' + dom.nom + ', pour ajuster le niveau : ' +
          passees.map((r) => '« ' + propre(r.question).slice(0, 120) + ' » → « ' + propre(r.reponse).slice(0, 200) + ' »').join(' ; '));
      }
      if (id === 'marches') L.push('- "marches", titre "Marchés" : 2 éléments, titre "CAC 40" puis "S&P 500". texte = dernière clôture et variation, avec le jour de la séance, plus une phrase de lecture. source obligatoire, sinon écris "Chiffre non trouvé" sans aucun nombre. Pas de crypto.');
      if (id === 'monde') L.push('- "monde", titre "Monde" : 3 éléments, titres "France", "États-Unis", "Monde". texte = l\'info qui compte aujourd\'hui, en 1 ou 2 phrases. source.');
      if (id === 'soir') L.push('- "soir", titre "Ce soir à ' + ville + '" : 1 ou 2 sorties ce soir à ' + ville + ' ou à moins de 30 minutes, de préférence à partir de 19 h (expo, concert, événement). titre = le nom, texte = lieu, heure, prix si connu. heure = HH:MM de début, lieu = le lieu, type = le genre de sortie. source. Rien de fiable ? items vide.');
      if (id === 'idees') L.push('- "idees", titre "5 idées atypiques" : 5 choses inattendues à faire aujourd\'hui à ' + ville + ', de 30 à 60 minutes chacune, adaptées à la météo et à la saison. titre court, texte = la durée et pourquoi ça vaut le coup. lieu et type si utile.');
    });
    if (deja.length) L.push('Déjà traités, à ne jamais répéter (ni le même sujet, ni la même étude) : ' + deja.join(' | '));
    return L.join('\n');
  }

  function schema(ids) {
    const T = AI.T;
    const item = T.obj({
      titre: T.str('Titre court'),
      texte: T.str('Une ou deux phrases'),
      source: T.str('Nom du site ou URL, vide si aucune'),
      application: T.str('Pour "fait" : l\'application en une ligne'),
      heure: T.str('Pour "soir" et "idees" : heure de début HH:MM, vide si inconnue'),
      lieu: T.str('Pour "soir" et "idees" : le lieu ou l\'adresse, vide si aucun'),
      type: T.str('Pour "soir" et "idees" : un mot parmi restaurant, bar, apero, concert, expo, vernissage, cinema, theatre, spectacle, sport, balade, atelier, marche, autre')
    }, ['titre', 'texte']);
    const section = T.obj({
      id: T.enu(ids, 'Identifiant de la section'),
      titre: T.str('Titre de la section'),
      domaine: T.str('Pour "lecon" : le domaine'),
      question: T.str('Pour "lecon" : la question active'),
      items: T.arr(item, 'Éléments de la section')
    }, ['id', 'titre', 'items']);
    return T.obj({ date: T.str('AAAA-MM-JJ'), sections: T.arr(section, 'Sections') }, ['date', 'sections']);
  }

  /* On ne garde que ce qui se lit : une section mal formée ou vide
     n'empêche pas les autres de s'afficher. */
  function filtrer(res, ids) {
    const out = [];
    const brut = res && Array.isArray(res.sections) ? res.sections : [];
    ids.forEach((id) => {
      const s = brut.find((x) => x && x.id === id);
      if (!s || !Array.isArray(s.items)) return;
      const max = id === 'idees' ? 5 : 3;
      const items = s.items.map((it) => {
        if (!it || typeof it !== 'object') return null;
        const titre = propre(it.titre).slice(0, 160), texte = propre(it.texte).slice(0, 420);
        if (!titre && !texte) return null;
        const o = { titre: titre, texte: texte };
        const src = propre(it.source).slice(0, 300);
        if (src && !/^(aucune?|n\/?a|non|none|-)$/i.test(src)) o.source = src;
        const app = propre(it.application).slice(0, 220);
        if (app && id === 'fait') o.application = app;
        if (id === 'soir' || id === 'idees') {
          const h = String(it.heure || '').match(/^(\d{1,2})[:h](\d{2})$/);
          if (h && Number(h[1]) < 24 && Number(h[2]) < 60) o.heure = ('0' + Number(h[1])).slice(-2) + ':' + h[2];
          const lieu = propre(it.lieu).slice(0, 140);
          if (lieu) o.lieu = lieu;
          const type = sansAccent(it.type).replace(/[^a-z]/g, '').slice(0, 20);
          if (type && type !== 'autre') o.type = type;
        }
        return o;
      }).filter(Boolean).slice(0, max);
      const o = { id: id, titre: PAR_ID[id].nom, items: items };
      if (id === 'lecon') {
        o.domaine = propre(s.domaine).slice(0, 40) || domaineDuJour().nom;
        o.question = propre(s.question).slice(0, 300);
      }
      out.push(o);
    });
    return out;
  }

  /* Un seul appel à la fois. `force` : le bouton Régénérer. */
  function generer(force) {
    if (enVol) return enVol;
    const d = jour();
    const ids = iaActives();
    if (!ids.length) return Promise.resolve({ ok: false, code: 'AUCUNE' });
    if (!force && !doitGenerer()) return Promise.resolve({ ok: false, code: 'PAS_MAINTENANT' });
    enVol = (async () => {
      const avant = lire(d);
      let wx = c1.wx;
      if (!wx && Store.get('useWeather', true) && global.Ctx) { try { wx = await avecDelai(Ctx.weather(), 3000); } catch (e) { wx = null; } }
      try {
        if (!global.AI || !AI.available()) throw new Error('NO_KEY');
        if (navigator.onLine === false) throw new Error('NETWORK');
        const fn = AI.jsonCherche || AI.json;
        const res = await fn(prompt(d, ids, wx), schema(ids), { cache: false, temperature: 0.8, maxTokens: 8192 });
        const sections = filtrer(res, ids);
        if (!sections.some((s) => s.items.length)) throw new Error('EMPTY');
        const sources = (res && Array.isArray(res._sources) ? res._sources : [])
          .filter((x) => x && x.uri).slice(0, 8).map((x) => ({ titre: propre(x.title || '').slice(0, 80), uri: String(x.uri) }));
        ecrire(d, { date: d, at: Date.now(), sections: sections, sources: sources,
          cherche: !!(res && res._cherche), domaine: domaineDuJour(d).nom });
        memoriser(d, sections);
        return { ok: true };
      } catch (e) {
        const code = String(e && e.message || e || 'ERREUR');
        /* Une régénération ratée ne fait pas perdre le brief du matin. */
        if (!(avant && Array.isArray(avant.sections))) {
          ecrire(d, { date: d, at: Date.now(), echec: code, essais: ((avant && avant.essais) || 0) + 1 });
        }
        return { ok: false, code: code };
      }
    })();
    signaler();
    enVol.then(() => { enVol = null; signaler(); }, () => { enVol = null; signaler(); });
    return enVol;
  }

  /* La version d'un jour précédent (7 jours au plus), datée. */
  function veille(id) {
    const d = jour();
    for (let k = 1; k < GARDER; k++) {
      const j = UI.day.add(d, -k);
      const b = lire(j);
      const s = b && Array.isArray(b.sections) ? b.sections.find((x) => x.id === id && x.items && x.items.length) : null;
      if (s) {
        const [y, m, dd] = j.split('-').map(Number);
        const quand = k === 1 ? 'd\'hier' : 'du ' + new Date(y, m - 1, dd).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
        return Object.assign({}, s, { quand: quand, dateVeille: j });
      }
    }
    return null;
  }

  /* L'état d'une section IA. */
  function sectionIA(id) {
    const d = jour();
    const b = lire(d);
    if (b && Array.isArray(b.sections)) {
      const s = b.sections.find((x) => x.id === id);
      if (s) return Object.assign({ etat: s.items.length ? 'ok' : 'vide', cherche: b.cherche }, s);
      /* Section ajoutée dans Réglages après la génération du matin. */
    }
    if (enVol) return { etat: 'attente', items: [] };
    const v = veille(id);
    if (v) return Object.assign({ etat: 'veille' }, v);
    let motif = 'Revient demain.';
    if (!b && new Date().getHours() < HEURE) motif = 'Arrive à 6 h.';
    else if (!global.AI || !AI.available()) motif = 'Arrive quand l\'IA sera active.';
    return { etat: 'absent', items: [], motif: motif };
  }

  /* Toutes les sections actives, dans l'ordre choisi. */
  function sections() {
    return actives().map((id) => {
      const def = PAR_ID[id];
      let s;
      if (id === 'meteo') s = sectionMeteo();
      else if (id === 'forme') s = sectionForme();
      else if (id === 'proches') s = sectionProches();
      else if (id === 'histoire') s = sectionHistoire();
      else s = sectionIA(id);
      if (id === 'marches') {
        s = Object.assign({}, s, { crypto: c1.crypto && c1.crypto.data ? c1.crypto : null });
        if (s.crypto && s.etat === 'vide') s.etat = 'ok';
        if (!s.crypto && s.etat === 'vide' && !c1.pret) s.etat = 'attente';
      }
      let titre = s.titre || def.nom;
      if (id === 'soir' && !s.titre) titre = 'Ce soir à ' + ((global.Ctx && Ctx.place().name) || 'ta ville');
      return Object.assign({ id: id, def: def }, s, { titre: titre });
    }).filter((s) => s.etat !== 'vide');
  }

  /* ---------- Les 3 puces de la carte ----------
     La météo, la tenue et la forme sont déjà sur Aujourd'hui, juste
     au-dessus : l'aperçu parle de ce qu'on ne voit pas encore. */
  function apercu() {
    const L = [];
    const S = sections();
    const de = (id) => S.find((s) => s.id === id);
    const ok = (s) => s && (s.etat === 'ok' || s.etat === 'veille') && s.items && s.items.length;
    const fait = de('fait'), lecon = de('lecon'), soir = de('soir'), proches = de('proches'), monde = de('monde'), marches = de('marches');
    if (ok(proches)) L.push(proches.items[0].apercu || proches.items[0].titre);
    if (ok(fait) && fait.etat === 'ok') L.push(fait.items[0].titre);
    if (ok(lecon) && lecon.etat === 'ok') L.push('Leçon ' + (lecon.domaine || '') + ' : ' + lecon.items[0].titre);
    if (ok(soir) && soir.etat === 'ok') L.push('Ce soir : ' + soir.items[0].titre);
    if (marches && marches.crypto) {
      const btc = marches.crypto.data.find((x) => x.sym === 'BTC') || marches.crypto.data[0];
      L.push(btc.sym + ' ' + prix(btc.prix) + (btc.varia != null ? ' (' + variation(btc.varia) + ' sur 24 h)' : ''));
    }
    if (ok(monde) && monde.etat === 'ok') L.push(monde.items[0].titre + ' : ' + monde.items[0].texte);
    const enAttente = S.some((s) => s.etat === 'attente' && s.def.ia);
    if (enAttente) L.unshift('Fait et leçon en préparation…');
    return L.filter(Boolean).slice(0, 3);
  }

  /* ---------- Formats ---------- */
  function prix(v) {
    const d = v >= 1000 ? 0 : v >= 10 ? 1 : 2;
    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: 0 }).format(v) + ' €';
  }
  function variation(v) {
    const s = (v >= 0 ? '+' : '−') + Math.abs(v).toLocaleString('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' %';
    return s;
  }
  function depuis(at) {
    const min = Math.round((Date.now() - at) / 60e3);
    if (min < 60) return 'il y a ' + Math.max(1, min) + ' min';
    const h = Math.round(min / 60);
    return h < 24 ? 'il y a ' + h + ' h' : 'il y a ' + Math.round(h / 24) + ' j';
  }
  function hote(u) {
    try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }
  /* Une source : un lien si c'est une adresse, du texte sinon. */
  function source(s) {
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) {
      const h = hote(s);
      return '<a class="brief-src" href="' + UI.attr(s) + '" target="_blank" rel="noopener">' + esc(h || 'source') + '</a>';
    }
    return '<span class="brief-src">' + esc(s) + '</span>';
  }

  /* ============================================================
     La feuille plein écran
     ============================================================ */
  let feuille = null, detacheFeuille = null;

  function titreJour(d) {
    const [y, m, j] = (d || jour()).split('-').map(Number);
    return new Date(y, m - 1, j).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function htmlItem(s, it, i) {
    const nonVerifie = (s.id === 'marches' || s.id === 'monde' || s.id === 'soir' || s.id === 'fait') && !it.source;
    const ouvre = it.lien ? ' data-go="' + UI.attr(it.lien) + '"' : '';
    const tag = it.lien ? 'button' : 'div';
    return '<' + tag + ' class="brief-item' + (it.lien ? ' lien' : '') + '"' + ouvre + '>' +
      (s.id === 'idees' ? '<span class="brief-num" aria-hidden="true">' + (i + 1) + '</span>' : '') +
      '<span class="brief-it-tx">' +
        '<b>' + esc(it.titre) + '</b>' +
        (it.texte ? '<span>' + esc(it.texte) + '</span>' : '') +
        (it.application ? '<span class="brief-appli">' + Icon('next', 13) + esc(it.application) + '</span>' : '') +
        (it.note ? '<em class="brief-note">' + esc(it.note) + '</em>' : '') +
        ((it.source || nonVerifie) ? '<span class="brief-pied-it">' + (it.source ? source(it.source) : '<span class="brief-nv">non vérifié</span>') + '</span>' : '') +
        (prenable(s) && !it.lien ? (it.pris
          ? '<span class="brief-pris">' + Icon('check', 14) + 'Dans ton agenda</span>'
          : '<button class="btn sm brief-prendre" data-prendre="' + UI.attr(s.id + ':' + i) + '" aria-label="' + UI.attr('Je prends : ' + (it.titre || '')) + '">' + Icon('calendar', 14) + 'Je prends</button>') : '') +
      '</span>' +
      (it.lien ? '<span class="brief-chev">' + Icon('next', 14) + '</span>' : '') +
      '</' + tag + '>';
  }

  /* C13 : une sortie de « Ce soir » ou des 5 idées se pose dans
     l'agenda d'un toucher. Seulement pour le brief du jour (une idée
     de la veille n'a plus d'heure). */
  const prenable = (s) => (s.id === 'soir' || s.id === 'idees') && s.etat === 'ok' && !!(global.Cal && Cal.add);
  function heureDe(it, secId) {
    if (it.heure) return it.heure;
    const m = String(it.texte || '').match(/\b(\d{1,2})\s?(?:h|:)\s?(\d{2})?\b/);
    if (m && Number(m[1]) < 24) return ('0' + Number(m[1])).slice(-2) + ':' + (m[2] || '00');
    if (secId === 'soir') return '19:00';
    /* Une idée de la journée : la prochaine demi-heure. */
    const d = new Date(Date.now() + 30 * 60e3);
    const min = d.getMinutes() < 30 ? 30 : 0;
    if (min === 0) d.setHours(d.getHours() + 1);
    return ('0' + d.getHours()).slice(-2) + ':' + (min ? '30' : '00');
  }
  async function prendre(secId, i) {
    const d = jour();
    const b = lire(d);
    const s = b && Array.isArray(b.sections) ? b.sections.find((x) => x.id === secId) : null;
    const it = s && s.items ? s.items[i] : null;
    if (!it || !global.Cal || !Cal.add) return;
    UI.haptic('light');
    const duree = secId === 'soir' ? 120 : (Number((String(it.texte || '').match(/(\d{2,3})\s?min/) || [])[1]) || 60);
    const ev = { title: it.titre, date: d, time: heureDe(it, secId), minutes: duree, location: it.lieu || '',
      kind: 'activite', ref: { mod: 'brief', id: secId + ':' + i } };
    if (it.type) ev.sous = it.type;
    let fait = null;
    try { fait = await Cal.add(ev); } catch (e) { console.warn('[EVER] agenda', e); fait = null; }
    if (!fait) return;
    const b2 = lire(d);
    const s2 = b2 && Array.isArray(b2.sections) ? b2.sections.find((x) => x.id === secId) : null;
    if (s2 && s2.items[i]) { s2.items[i].pris = true; Store.set(cle(d), b2); }
    UI.haptic('success');
    signaler();
  }

  function htmlCrypto(c) {
    if (!c || !c.data || !c.data.length) return '';
    const vieux = Date.now() - c.at > 30 * 60e3;
    return '<div class="brief-crypto" role="list">' + c.data.map((x) =>
      '<div class="brief-coin" role="listitem">' +
        '<small>' + esc(x.sym) + '</small>' +
        '<b class="tabnum">' + esc(prix(x.prix)) + '</b>' +
        (x.varia != null ? '<span class="brief-var tabnum" data-sens="' + (x.varia >= 0 ? 'haut' : 'bas') + '">' + esc(variation(x.varia)) + '</span>' : '') +
      '</div>').join('') + '</div>' +
      '<span class="brief-pied-it brief-coin-src"><span class="brief-src">CoinGecko · 24 h' + (vieux ? ' · ' + esc(depuis(c.at)) : '') + '</span></span>';
  }

  function htmlLecon(s) {
    const d = s.dateVeille || jour();
    const r = reponses()[d];
    const q = s.question;
    let bloc = '';
    if (q) {
      bloc = '<div class="brief-question">' +
        '<span class="brief-q-lab">Question active</span>' +
        '<p>' + esc(q) + '</p>' +
        (r && r.reponse
          ? '<div class="brief-rep"><span>' + esc(r.reponse) + '</span>' +
              '<button class="btn sm ghost" data-rep-modif>Modifier</button></div>'
          : '<label class="brief-champ"><span class="sr">Ta réponse</span>' +
              '<textarea rows="2" data-rep placeholder="Ta réponse, en une ou deux phrases"></textarea></label>' +
            '<button class="btn sm" data-rep-ok>' + Icon('check', 15) + 'Enregistrer</button>') +
        '<input type="hidden" data-rep-jour value="' + UI.attr(d) + '">' +
      '</div>';
    }
    const [sujet, erreur, action] = s.items;
    return '<div class="brief-lecon">' +
      (sujet ? '<div class="brief-item"><span class="brief-it-tx"><b>' + esc(sujet.titre) + '</b><span>' + esc(sujet.texte) + '</span></span></div>' : '') +
      (erreur ? '<div class="brief-duo"><span class="brief-duo-lab">' + esc(erreur.titre || 'Erreur commune') + '</span><span>' + esc(erreur.texte) + '</span></div>' : '') +
      (action ? '<div class="brief-duo action"><span class="brief-duo-lab">' + esc(action.titre || 'Action immédiate') + '</span><span>' + esc(action.texte) + '</span></div>' : '') +
      bloc + '</div>';
  }

  function htmlSection(s) {
    const def = s.def;
    const tete = '<header class="brief-sec-tete">' +
      '<span class="brief-pastille" data-teinte="' + def.teinte + '">' + Icon(def.icon, 16) + '</span>' +
      '<h3>' + esc(s.titre) + '</h3>' +
      (s.id === 'lecon' && s.domaine ? '<span class="brief-dom" data-teinte="' + def.teinte + '">' + esc(s.domaine) + '</span>' : '') +
      (s.etat === 'veille' ? '<span class="brief-quand">' + esc(s.quand) + '</span>' : '') +
      '</header>';
    let corps = '';
    if (s.id === 'marches') corps += htmlCrypto(s.crypto);
    if (s.etat === 'attente') {
      corps += '<div class="brief-attente" aria-label="En préparation"><i></i><i></i><i class="court"></i></div>';
    } else if (s.etat === 'absent') {
      if (s.id !== 'marches' || !s.crypto) corps += '<p class="brief-absent">' + esc(s.motif || 'Revient demain.') + '</p>';
      else corps += '<p class="brief-absent">' + esc(String(s.motif || 'Revient demain.').replace(/^Revient/, 'Les indices reviennent').replace(/^Arrive/, 'Les indices arrivent')) + '</p>';
    } else if (s.id === 'lecon') {
      corps += htmlLecon(s);
    } else {
      corps += '<div class="brief-items' + (s.id === 'idees' ? ' idees' : '') + '">' + (s.items || []).map((it, i) => htmlItem(s, it, i)).join('') + '</div>';
    }
    return '<section class="panel brief-sec" data-sec="' + s.id + '" data-etat="' + s.etat + '" data-teinte="' + def.teinte + '">' + tete + corps + '</section>';
  }

  /* Les sections IA absentes ne s'empilent pas en six cartes
     « Revient demain » : elles tiennent dans un seul encart, à la
     place de la première d'entre elles. Chacune garde son état. */
  const COURT = { fait: 'le fait prouvé', lecon: 'la leçon', marches: 'les indices', monde: 'le monde', soir: 'ce soir', idees: 'les 5 idées' };
  function suite(motif) {
    if (motif === 'Arrive quand l\'IA sera active.') return 'Tout le reste marche sans elle.';
    if (motif === 'Arrive à 6 h.') return 'Le reste du brief est déjà là.';
    if (navigator.onLine === false) return 'Tu es hors ligne : le reste du brief marche sans réseau.';
    return 'L\'IA n\'a pas répondu ce matin ; le reste du brief est à jour.';
  }
  function corpsSections(S) {
    const absentes = S.filter((s) => s.etat === 'absent' && !(s.id === 'marches' && s.crypto));
    let pause = '';
    if (absentes.length) {
      const motifs = Array.from(new Set(absentes.map((s) => s.motif || 'Revient demain.')));
      const noms = absentes.map((s) => COURT[s.id] || s.titre);
      const liste = noms.length > 1 ? noms.slice(0, -1).join(', ') + ' et ' + noms[noms.length - 1] : noms[0];
      const titre = motifs.length === 1 ? motifs[0].replace(/\.$/, '') : 'Revient demain';
      const pluriel = absentes.length > 1;
      pause = '<section class="panel brief-sec brief-pause" data-sec="pause" data-etat="absent" data-absentes="' + absentes.map((s) => s.id).join(' ') + '">' +
        '<header class="brief-sec-tete"><span class="brief-pastille neutre">' + Icon('clock', 16) + '</span>' +
          '<h3>' + esc(titre) + '</h3></header>' +
        '<p class="brief-absent">' + esc(liste.charAt(0).toUpperCase() + liste.slice(1)) + (pluriel ? ' sont' : ' est') + ' en pause pour aujourd\'hui. ' +
          suite(motifs[0]) + '</p>' +
      '</section>';
    }
    let place = false;
    return S.map((s) => {
      if (absentes.indexOf(s) < 0) return htmlSection(s);
      if (place) return '';
      place = true;
      return pause;
    }).join('');
  }

  function htmlFeuille() {
    const d = jour();
    const b = lire(d);
    const S = sections();
    const p = global.Ctx ? Ctx.place() : { name: '' };
    const meta = [];
    if (p.name) meta.push(p.name);
    meta.push('3 min de lecture');
    if (b && b.at && Array.isArray(b.sections)) meta.push('préparé à ' + UI.fmt.time(b.at).replace(':', ' h '));
    const sources = b && Array.isArray(b.sources) ? b.sources : [];
    return '<div class="mbody brief" data-brief-feuille>' +
      '<header class="brief-tete">' +
        '<small>Brief du jour</small>' +
        '<h2>Ton brief · ' + esc(titreJour(d)) + '</h2>' +
        '<p class="brief-meta">' + esc(meta.join(' · ')) + '</p>' +
        '<div class="brief-actions">' +
          '<button class="btn sm" data-regen' + (enVol ? ' disabled' : '') + '>' + Icon('refresh', 15) + (enVol ? 'En préparation…' : 'Régénérer') + '</button>' +
          /* Même poids que Régénérer : deux actions secondaires sœurs. */
          '<button class="btn sm" data-affiche>' + Icon('download', 15) + 'Affiche</button>' +
        '</div>' +
      '</header>' +
      (S.length ? corpsSections(S) :
        '<p class="brief-absent brief-rien">Toutes les sections sont coupées. Rallume-les dans Moi > Réglages > Brief du jour.</p>') +
      (sources.length ? '<footer class="brief-sources"><span>Sources</span>' + sources.map((x) =>
        '<a href="' + UI.attr(x.uri) + '" target="_blank" rel="noopener">' + esc(x.titre || hote(x.uri) || 'source') + '</a>').join('') + '</footer>' : '') +
      '<p class="brief-legal">Sans source, un chiffre est marqué « non vérifié ». La partie forme est une lecture de tendance, pas un avis médical.</p>' +
      '<button class="btn ghost block brief-regler" data-regler>' + Icon('settings', 15) + 'Choisir mes sections</button>' +
    '</div>';
  }

  function brancher(sh) {
    feuille = sh;
    sh.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => {
      UI.haptic('light'); UI.closeSheet(); setTimeout(() => App.go(b.dataset.go), 180);
    });
    const regen = sh.querySelector('[data-regen]');
    if (regen) regen.onclick = async () => {
      if (enVol) return;
      UI.haptic('light');
      const r = await generer(true);
      if (r && !r.ok && r.code !== 'AUCUNE') {
        const m = global.AI && AI.humanError ? AI.humanError(r.code) : '';
        UI.toast(m || 'Le brief n\'a pas pu se mettre à jour.');
      }
    };
    sh.querySelectorAll('[data-prendre]').forEach((b) => b.onclick = (ev) => {
      ev.stopPropagation();
      const [secId, i] = b.dataset.prendre.split(':');
      prendre(secId, Number(i));
    });
    const aff = sh.querySelector('[data-affiche]');
    if (aff) aff.onclick = () => { UI.haptic('light'); affiche(); };
    const regl = sh.querySelector('[data-regler]');
    if (regl) regl.onclick = () => { UI.haptic('light'); reglerSections(null, true); };
    const ok = sh.querySelector('[data-rep-ok]');
    if (ok) ok.onclick = () => {
      const t = sh.querySelector('[data-rep]');
      const d = sh.querySelector('[data-rep-jour]').value;
      if (!t || !propre(t.value)) { if (t) t.focus(); return; }
      repondre(d, t.value);
      UI.haptic('success');
      UI.toast('Réponse enregistrée : la prochaine leçon en tiendra compte');
    };
    const modif = sh.querySelector('[data-rep-modif]');
    if (modif) modif.onclick = () => {
      const d = sh.querySelector('[data-rep-jour]').value;
      const avant = (reponses()[d] || {}).reponse || '';
      const zone = modif.closest('.brief-rep');
      zone.outerHTML = '<label class="brief-champ"><span class="sr">Ta réponse</span><textarea rows="2" data-rep></textarea></label>' +
        '<button class="btn sm" data-rep-ok>' + Icon('check', 15) + 'Enregistrer</button>';
      const t = sh.querySelector('[data-rep]');
      t.value = avant;
      brancher(sh);
      t.focus();
    };
  }

  /* Redessine la feuille ouverte sans perdre la saisie en cours ni
     la position de lecture. */
  function rafraichirFeuille() {
    if (!feuille || !feuille.isConnected || !feuille.querySelector('[data-brief-feuille]')) return;
    const t = feuille.querySelector('[data-rep]');
    const brouillon = t ? t.value : null;
    const haut = feuille.scrollTop;
    const corps = feuille.querySelector('[data-brief-feuille]');
    corps.outerHTML = htmlFeuille();
    const t2 = feuille.querySelector('[data-rep]');
    if (t2 && brouillon) t2.value = brouillon;
    feuille.scrollTop = haut;
    brancher(feuille);
  }

  function ouvrir() {
    chargerCouche1();
    if (doitGenerer()) generer(false);
    UI.openSheet(htmlFeuille(), {
      plein: true,
      onMount: (sh) => {
        /* Au retour d'un écran empilé (Choisir mes sections), la
           feuille reprend le plein écran et son contenu à jour. */
        sh.classList.add('plein');
        const ov = document.getElementById('ov');
        if (ov) ov.classList.add('plein');
        brancher(sh);
        if (detacheFeuille) detacheFeuille();
        detacheFeuille = on(() => rafraichirFeuille());
        rafraichirFeuille();
      },
      onClose: () => {
        if (detacheFeuille) { detacheFeuille(); detacheFeuille = null; }
        feuille = null;
      }
    });
  }

  /* ---------- Vue « affiche » imprimable ---------- */
  function affiche() {
    const body = document.body;
    body.classList.add('brief-impression');
    const fin = () => { body.classList.remove('brief-impression'); global.removeEventListener('afterprint', fin); };
    global.addEventListener('afterprint', fin);
    try { global.print(); } catch (e) { fin(); }
    /* Safari iOS ne déclenche pas toujours afterprint. */
    setTimeout(() => { if (!global.matchMedia || !global.matchMedia('print').matches) fin(); }, 1500);
  }

  /* ============================================================
     Réglages > Brief du jour
     ============================================================ */
  function reglerSections(apres, plein) {
    const dessiner = () => {
      const c = config();
      return '<div class="mbody brief-regl">' +
        '<h2>Sections du brief</h2>' +
        '<p class="mdesc">Allume ce que tu veux lire, et range-le dans ton ordre.</p>' +
        '<div class="list">' + c.ordre.map((id, i) => {
          const s = PAR_ID[id], on = c.off.indexOf(id) < 0;
          return '<div class="rowitem brief-regl-ligne">' +
            '<span class="ic neutre">' + Icon(s.icon, 17) + '</span>' +
            '<span class="tx"><b>' + esc(s.nom) + '</b><small>' + (s.id === 'marches' ? 'Crypto sans IA' : s.ia ? 'Avec l\'IA' : 'Sans IA') + '</small></span>' +
            '<span class="brief-regl-ord">' +
              '<button class="iconbtn" data-haut="' + id + '" aria-label="Monter ' + UI.attr(s.nom) + '"' + (i === 0 ? ' disabled' : '') + '>' + Icon('back', 15) + '</button>' +
              '<button class="iconbtn" data-bas="' + id + '" aria-label="Descendre ' + UI.attr(s.nom) + '"' + (i === c.ordre.length - 1 ? ' disabled' : '') + '>' + Icon('next', 15) + '</button>' +
            '</span>' +
            '<button class="switch' + (on ? ' on' : '') + '" data-bascule="' + id + '" role="switch" aria-checked="' + on + '" aria-label="' + UI.attr(s.nom) + '"></button>' +
          '</div>';
        }).join('') + '</div>' +
        '<button class="btn ghost block" style="margin-top:12px" data-defaut>Ordre par défaut</button>' +
      '</div>';
    };
    const monter = (sh) => {
      sh.querySelectorAll('[data-bascule]').forEach((b) => b.onclick = () => {
        const c = config(), id = b.dataset.bascule, i = c.off.indexOf(id);
        if (i < 0) c.off.push(id); else c.off.splice(i, 1);
        setConfig({ off: c.off }); UI.haptic('light'); redessiner(sh);
      });
      const bouger = (id, delta) => {
        const c = config(), i = c.ordre.indexOf(id), j = i + delta;
        if (i < 0 || j < 0 || j >= c.ordre.length) return;
        c.ordre.splice(j, 0, c.ordre.splice(i, 1)[0]);
        setConfig({ ordre: c.ordre }); UI.haptic('light'); redessiner(sh);
      };
      sh.querySelectorAll('[data-haut]').forEach((b) => b.onclick = () => bouger(b.dataset.haut, -1));
      sh.querySelectorAll('[data-bas]').forEach((b) => b.onclick = () => bouger(b.dataset.bas, 1));
      const def = sh.querySelector('[data-defaut]');
      if (def) def.onclick = () => { setConfig({ ordre: SECTIONS.map((s) => s.id) }); UI.haptic('light'); redessiner(sh); };
    };
    const redessiner = (sh) => {
      const corps = sh.querySelector('.brief-regl');
      if (corps) corps.outerHTML = dessiner();
      monter(sh);
    };
    UI.openSheet(dessiner(), { onMount: monter, onClose: apres || null, plein: !!plein });
  }

  function reglerDomaines(apres) {
    const dessiner = () => {
      const c = config();
      const b = lire(jour());
      const faite = b && Array.isArray(b.sections) ? b.sections.find((x) => x.id === 'lecon') : null;
      const auj = faite && faite.domaine ? faite.domaine : domaineDuJour().nom;
      const demain = domaineDuJour(UI.day.add(jour(), 1)).nom;
      return '<div class="mbody brief-regl">' +
        '<h2>Leçon du jour</h2>' +
        '<p class="mdesc">Un domaine par jour, à tour de rôle. Aujourd\'hui : ' + esc(auj) + '. Demain : ' + esc(demain) + '.</p>' +
        '<div class="list">' + DOMAINES.map((d) => {
          const on = c.domaines.indexOf(d.id) >= 0;
          return '<button class="rowitem" data-dom="' + d.id + '" role="switch" aria-checked="' + on + '">' +
            '<span class="tx"><b>' + esc(d.nom) + '</b></span>' +
            '<span class="switch' + (on ? ' on' : '') + '"></span></button>';
        }).join('') + '</div>' +
        '<p class="mdesc" style="margin-top:10px">Il en faut au moins un.</p>' +
      '</div>';
    };
    const monter = (sh) => {
      sh.querySelectorAll('[data-dom]').forEach((b) => b.onclick = () => {
        const c = config(), id = b.dataset.dom, i = c.domaines.indexOf(id);
        if (i >= 0 && c.domaines.length === 1) { UI.toast('Garde au moins un domaine'); return; }
        if (i >= 0) c.domaines.splice(i, 1);
        else c.domaines = DOMAINES.map((x) => x.id).filter((x) => x === id || c.domaines.indexOf(x) >= 0);
        setConfig({ domaines: c.domaines }); UI.haptic('light');
        const corps = sh.querySelector('.brief-regl');
        if (corps) corps.outerHTML = dessiner();
        monter(sh);
      });
    };
    UI.openSheet(dessiner(), { onMount: monter, onClose: apres });
  }

  async function reinitialiser() {
    const n = historique().length;
    if (!n) { UI.toast('Aucun sujet en mémoire'); return false; }
    const ok = await UI.confirmSheet('Repartir de zéro',
      'Les ' + n + ' sujets déjà vus seront oubliés : le brief pourra les reproposer. Tes réponses aux questions restent.', true);
    if (!ok) return false;
    oublier();
    UI.toast('Anti-répétition remise à zéro');
    return true;
  }

  async function importerSujets() {
    const r = await UI.promptSheet('Sujets déjà vus', [
      { name: 'liste', label: 'Un titre par ligne', type: 'textarea', value: '',
        placeholder: 'Asch, 1951 : le conformisme\nMilgram, 1963 : la soumission à l\'autorité',
        hint: 'Par exemple le registre de ta newsletter. Le brief ne les reproposera pas.' }
    ], 'Importer');
    if (!r || !r.liste) return 0;
    const n = importer(r.liste);
    UI.toast(n ? n + ' sujet' + (n > 1 ? 's' : '') + ' ajouté' + (n > 1 ? 's' : '') : 'Rien de nouveau');
    return n;
  }

  /* Démarrage depuis Aujourd'hui : la couche 1 tout de suite, la
     couche 2 en arrière-plan si c'est la première ouverture après 6 h. */
  function preparer() {
    nettoyer();
    chargerCouche1();
    if (doitGenerer()) generer(false);
  }

  global.Brief = {
    SECTIONS, DOMAINES,
    preparer, ouvrir, generer, apercu, sections, on,
    etat: () => etatJour(jour()),
    config, setConfig, domaineDuJour,
    historique, oublier, importer, reponses, repondre, prochains,
    reglerSections, reglerDomaines, reinitialiser, importerSujets,
    affiche,
    /* Pour les tests et le diagnostic */
    _prompt: (ids) => prompt(jour(), ids || iaActives(), c1.wx),
    _doitGenerer: doitGenerer
  };
})(window);
