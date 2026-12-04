/* ============================================================
   EVER : Réglages
   ============================================================ */
(function (global) {
  'use strict';

  let root = null, focus = null, avanceOuvert = false;

  /* Moi range chaque section sur sa propre ligne : la route
     #/moi/reglages/<section> n'affiche donc QUE cette section, avec
     son nom dans la barre du haut. #/moi/reglages seule montre tout. */
  const TITRES = {
    compte: 'Compte', ia: 'Intelligence artificielle', brief: 'Brief du jour', objectifs: 'Objectifs',
    nutrition: 'Importer et exporter', apparence: 'Apparence', donnees: 'Mes données', apropos: 'À propos'
  };

  function mount(el, rest) {
    root = el;
    focus = rest && TITRES[rest[0]] ? rest[0] : null;
    render();
  }

  function filtrer() {
    if (!focus) return;
    const garde = root.querySelector('[data-sec="' + focus + '"]');
    if (!garde) return;
    root.querySelectorAll('[data-sec]').forEach((x) => { if (x !== garde) x.remove(); });
    garde.classList.add('seule');
    const tete = garde.querySelector(':scope > .sechead');
    if (tete) tete.remove();
    if (global.App && App.setTitle) App.setTitle(TITRES[focus]);
  }

  function render() {
    const u = Cloud.ready() ? Cloud.user() : null;
    const g = Food.goals(), hg = Health.goals();
    const theme = Store.get('theme', 'dark');

    root.innerHTML = '<div class="wrap">' +

      /* ---- Compte ---- */
      '<div class="section" data-sec="compte" style="padding-top:16px">' +
        '<div class="sechead"><h2 style="font-size:16px">Compte</h2></div>' +
        (u ? '<div class="list">' +
              '<button class="rowitem" data-act="avatar">' + avatarBubble(38) +
                '<span class="tx"><b>' + UI.esc((u.user_metadata && u.user_metadata.pseudo) || 'Connecté') + '</b>' +
                '<small>' + UI.esc(u.email) + '</small></span>' +
                '<span class="rt">' + (Store.get('avatar', null) || Store.get('avatarUrl', null) ? 'Changer' : 'Ajouter une photo') + Icon('next', 15) + '</span></button>' +
              '<button class="rowitem" data-act="pseudo">' + ico('user') +
                '<span class="tx"><b>Pseudo</b></span>' +
                '<span class="rt">' + UI.esc((u.user_metadata && u.user_metadata.pseudo) || '–') + Icon('next', 15) + '</span></button>' +
              '<button class="rowitem" data-act="sync">' + ico('sync') +
                '<span class="tx"><b>Synchroniser maintenant</b><small>' + lastSync() + '</small></span>' +
                '<span class="rt">' + Icon('next', 15) + '</span></button>' +
              '<button class="rowitem" data-act="signout">' + ico('logout') +
                '<span class="tx"><b>Se déconnecter</b></span><span class="rt">' + Icon('next', 15) + '</span></button>' +
            '</div>'
          : Cloud.configured()
            ? '<div class="list">' +
                '<button class="rowitem" data-act="login">' + ico('key') +
                  '<span class="tx"><b>Se connecter</b><small>Retrouver ses données partout</small></span>' +
                  '<span class="rt">' + Icon('next', 15) + '</span></button>' +
                '<button class="rowitem" data-act="signup">' + ico('user') +
                  '<span class="tx"><b>Créer un compte</b></span><span class="rt">' + Icon('next', 15) + '</span></button>' +
              '</div>'
            : '<div class="banner" style="margin-bottom:10px">' + Icon('info', 18) +
              '<span>Aucun projet Supabase n\'est configuré : l\'application fonctionne en local, sans compte ni partage. ' +
              'Le schéma complet à coller est dans <b>sql/schema.sql</b>.</span></div>' +
              '<button class="btn block" data-act="supabase">' + Icon('key', 16) + 'Renseigner un projet Supabase</button>') +
        (Cloud.configured() && !u ? '<p class="muted" style="font-size:11.5px;margin-top:10px;line-height:1.5">' +
          'Base connectée. EVER vit dans son propre schéma Postgres, isolé des autres applications du même projet : ' +
          'aucune table n\'est partagée, seul le compte l\'est.</p>' : '') +
      '</div>' +

      /* ---- IA ----
         En surface, une seule ligne d'état : un nouveau venu n'a rien
         à régler, le serveur EVER fait marcher l'IA. Les clés, le test,
         le journal et le cache attendent dans « Avancé ». */
      '<div class="section" data-sec="ia">' +
        '<div class="sechead"><h2 style="font-size:16px">Intelligence artificielle</h2></div>' +
        '<div class="list">' +
          '<div class="rowitem ia-etat">' + ico('sparkle') +
            '<span class="tx"><b>' + (AI.available() ? 'IA active' : 'IA coupée') + '</b><small>' + etatIA() + '</small></span>' +
            '<span class="ia-point' + (AI.available() ? ' on' : '') + '" aria-hidden="true"></span></div>' +
          /* Les icones 3D ont ete essayees a la place des photos sur
             toutes les cartes. Les photos restent plus parlantes,
             mais les 33 fichiers sont toujours la : l'interrupteur
             permet de comparer sans rien reinstaller. */
          '<button class="rowitem" data-act="ic3d">' + ico('palette') +
            '<span class="tx"><b>Icônes 3D sur les cartes</b><small>' +
            (Store.get('icones3d', true)
              ? 'Activées · les cartes montrent les icônes en verre'
              : 'Coupées · les cartes montrent des photos') + '</small></span>' +
            '<span class="rt">' + Icon('next', 15) + '</span></button>' +
          /* Le portrait sert a la fonction « Me voir avec » des
             tenues. Il se depose ici une fois pour toutes : avant,
             l'application le redemandait a chaque essai. */
          '<button class="rowitem" data-act="portrait">' +
            (Store.get('portraitPhotoUrl', null)
              ? '<span class="ic photo"><img src="' + UI.attr(Store.get('portraitPhotoUrl')) + '" alt=""></span>'
              : ico('user')) +
            '<span class="tx"><b>Ma photo</b><small>' +
            (Store.get('portraitPhoto', null) || Store.get('portraitPhotoUrl', null)
              ? 'Enregistrée'
              : 'Pour « Me voir avec » dans les tenues') + '</small></span>' +
            '<span class="rt">' + Icon('next', 15) + '</span></button>' +
        '</div>' +
        '<details class="repli avance"' + (avanceOuvert ? ' open' : '') + '>' +
          '<summary><span class="tx"><b>Avancé</b><small>Clés personnelles, test, journal et cache</small></span>' +
            '<span class="rchev" aria-hidden="true">' + Icon('next', 15) + '</span></summary>' +
          '<div class="rcorps"><div class="list">' +
            '<button class="rowitem" data-act="gemini"><span class="ic marque">' + Icon.marque('gemini', 21) + '</span>' +
              '<span class="tx"><b>Clé Gemini personnelle</b><small>' + (Store.get('geminiKey', '') ? 'Clé personnelle · ' + mask(Store.get('geminiKey', '')) : 'Facultative : le serveur EVER suffit') + '</small></span>' +
              '<span class="rt">' + Icon('next', 15) + '</span></button>' +
            '<button class="rowitem" data-act="tmdb">' + ico('film') +
              '<span class="tx"><b>Clé TMDB</b><small>' + (Store.get('tmdbKey', '') ? 'Configurée' : 'Facultative, pour les affiches de films') + '</small></span>' +
              '<span class="rt">' + Icon('next', 15) + '</span></button>' +
            '<button class="rowitem" data-act="google"><span class="ic marque">' + Icon.marque('gcal', 21) + '</span>' +
              '<span class="tx"><b>Google Agenda</b><small>' + (Store.get('googleClientId', '') ? 'Configuré' : 'Sans cela, les événements passent par un fichier .ics') + '</small></span>' +
              '<span class="rt">' + Icon('next', 15) + '</span></button>' +
            '<button class="rowitem" data-act="diag">' + ico('bolt') +
              '<span class="tx"><b>Tester l\'IA</b><small>' +
              (AI.currentModel() ? 'Modèle actif : ' + UI.esc(AI.currentModel()) : 'Diagnostic et journal des derniers appels') +
              '</small></span><span class="rt">' + Icon('next', 15) + '</span></button>' +
            '<button class="rowitem" data-act="clearcache">' + ico('refresh') +
              '<span class="tx"><b>Vider le cache des réponses IA</b></span><span class="rt">' + Icon('next', 15) + '</span></button>' +
          '</div></div>' +
        '</details>' +
      '</div>' +

      sectionBrief() +

      /* ---- Objectifs ---- */
      '<div class="section" data-sec="objectifs">' +
        '<div class="sechead"><h2 style="font-size:16px">Objectifs</h2></div>' +
        '<div class="list">' +
          row('flame', 'Calories', UI.fmt.n(g.kcal) + ' kcal', 'goalsFood') +
          row('activity', 'Protéines', UI.fmt.n(g.prot) + ' g', 'goalsFood') +
          '<button class="rowitem" data-act="sportAjuste" role="switch" aria-checked="' + (g.sport !== false) + '">' + ico('dumbbell') +
            '<span class="tx"><b>Ajuster selon mon sport</b><small>Une séance notée ajoute ses calories et de l\'eau à l\'objectif du jour</small></span>' +
            '<span class="switch ' + (g.sport !== false ? 'on' : '') + '"></span></button>' +
          row('steps', 'Pas', UI.fmt.n(hg.steps), 'goalsHealth') +
          row('moon', 'Sommeil', UI.fmt.dur(hg.sleep), 'goalsHealth') +
        '</div>' +
      '</div>' +

      /* ---- Nutrition externe ---- */
      '<div class="section" data-sec="nutrition">' +
        '<div class="sechead"><h2 style="font-size:16px">Importer et exporter</h2></div>' +
        '<div class="list">' +
          '<button class="rowitem" data-act="mfpImport">' + ico('upload') +
            '<span class="tx"><b>Importer un export MyFitnessPal</b><small>Fichier CSV</small></span>' +
            '<span class="rt">' + Icon('next', 15) + '</span></button>' +
          '<button class="rowitem" data-act="mfpExport">' + ico('download') +
            '<span class="tx"><b>Exporter mon journal</b><small>CSV compatible</small></span>' +
            '<span class="rt">' + Icon('next', 15) + '</span></button>' +
        '</div>' +
      '</div>' +

      /* ---- Apparence et cartes ---- */
      '<div class="section" data-sec="apparence">' +
        '<div class="sechead"><h2 style="font-size:16px">Apparence</h2></div>' +
        '<div class="panel"><div class="row-between" style="margin-bottom:10px"><b style="font-size:14px">Thème</b></div>' +
        '<div class="seg full">' + [['auto', 'Système'], ['light', 'Clair'], ['dark', 'Sombre']].map((t) =>
          '<button data-theme="' + t[0] + '" class="' + (theme === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div></div>' +
        '<div class="panel" style="margin-top:10px"><div class="row-between" style="margin-bottom:10px"><b style="font-size:14px">Cartes</b></div>' +
        '<div class="seg full">' + [['apple', 'Plans'], ['google', 'Google Maps']].map((t) =>
          '<button data-maps="' + t[0] + '" class="' + (Store.get('mapsProvider', 'apple') === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div></div>' +
        '<div class="list" style="margin-top:10px">' +
          '<button class="rowitem" data-act="haptics">' + ico('pulse') +
            '<span class="tx"><b>Vibrations</b><small>Retour au toucher sur iPhone</small></span>' +
            '<span class="switch ' + (Store.get('haptics', true) ? 'on' : '') + '"></span></button>' +
          '<button class="rowitem" data-act="sound">' + ico('bell') +
            '<span class="tx"><b>Sons</b><small>Coupés par défaut</small></span>' +
            '<span class="switch ' + (Store.get('sound', false) ? 'on' : '') + '"></span></button>' +
          '<button class="rowitem" data-act="weather">' + ico('rain') +
            '<span class="tx"><b>Tenir compte de la météo</b></span>' +
            '<span class="switch ' + (Store.get('useWeather', true) ? 'on' : '') + '"></span></button>' +
        '</div>' +
      '</div>' +

      /* ---- Données ---- */
      '<div class="section" data-sec="donnees">' +
        '<div class="sechead"><h2 style="font-size:16px">Mes données</h2></div>' +
        '<div class="list">' +
          '<button class="rowitem" data-act="export">' + ico('download') +
            '<span class="tx"><b>Tout exporter</b><small>' + Math.round(Store.usage() / 1024) + ' Ko en local</small></span>' +
            '<span class="rt">' + Icon('next', 15) + '</span></button>' +
          '<button class="rowitem" data-act="import">' + ico('upload') +
            '<span class="tx"><b>Importer une sauvegarde</b></span><span class="rt">' + Icon('next', 15) + '</span></button>' +
          '<button class="rowitem" data-act="codex">' + ico('coffee') +
            '<span class="tx"><b>Café, Bar et Recettes</b><small>Favoris, stock et liste de courses</small></span>' +
            '<span class="rt">' + Icon('next', 15) + '</span></button>' +
          '<button class="rowitem" data-act="wipe">' + ico('trash') +
            '<span class="tx"><b>Tout effacer</b><small>Définitif sur cet appareil</small></span>' +
            '<span class="rt">' + Icon('next', 15) + '</span></button>' +
        '</div>' +
      '</div>' +

      /* ---- À propos ---- */
      '<div class="section" data-sec="apropos">' +
        '<div class="panel" style="text-align:center">' +
          '<img src="icons/icon-96.png" alt="" style="width:52px;height:52px;border-radius:15px;margin:0 auto 10px">' +
          '<b style="display:block;font-size:16px">EVER</b>' +
          '<small class="muted">Version ' + UI.esc((global.EVER_CONFIG || {}).appVersion || '2.0.0') + '</small>' +
          /* Les mentions legales sont vraies et n'apprennent rien a
             l'usage : elles attendent derriere le point d'interrogation. */
          '<p class="muted" style="font-size:12px;margin-top:10px">Application personnelle' +
            UI.hint("Les recettes Starbucks sont des reconstitutions, pas des recettes officielles.\n" +
                    "Les doses de cocktails suivent la référence internationale des barmans quand elle existe. L'abus d'alcool est dangereux pour la santé.\n" +
                    "Les analyses de nutrition et de forme sont des estimations : elles ne remplacent pas un médecin.",
                    'Ce qu\'il faut savoir') + '</p>' +
        '</div>' +
      '</div>' +
      '</div>';

    filtrer();
    bind();
    Photos.hydrate(root);
  }

  /* ---- Brief du jour : sections, ordre, leçon, anti-répétition ---- */
  function sectionBrief() {
    if (!global.Brief) return '';
    const c = Brief.config();
    const nOn = c.ordre.length - c.off.length;
    const nVus = Brief.historique().length;
    const doms = Brief.DOMAINES.filter((d) => c.domaines.indexOf(d.id) >= 0).map((d) => d.nom);
    return '<div class="section" data-sec="brief">' +
      '<div class="sechead"><h2 style="font-size:16px">Brief du jour</h2></div>' +
      '<div class="list">' +
        '<button class="rowitem" data-act="briefSections">' + ico('list') +
          '<span class="tx"><b>Sections et ordre</b><small>' + nOn + ' sur ' + c.ordre.length + ' affichées</small></span>' +
          '<span class="rt">' + Icon('next', 15) + '</span></button>' +
        '<button class="rowitem" data-act="briefDomaines">' + ico('book') +
          '<span class="tx"><b>Leçon du jour</b><small>' + UI.esc(doms.length === Brief.DOMAINES.length ? 'Les 5 domaines, à tour de rôle' : doms.join(', ')) + '</small></span>' +
          '<span class="rt">' + Icon('next', 15) + '</span></button>' +
        '<button class="rowitem" data-act="briefImport">' + ico('upload') +
          '<span class="tx"><b>Sujets déjà vus</b><small>Importer une liste pour ne pas les revoir</small></span>' +
          '<span class="rt">' + Icon('next', 15) + '</span></button>' +
        '<button class="rowitem" data-act="briefOubli">' + ico('refresh') +
          '<span class="tx"><b>Réinitialiser l\'anti-répétition</b><small>' +
            (nVus ? nVus + ' sujet' + (nVus > 1 ? 's' : '') + ' en mémoire' : 'Aucun sujet en mémoire') + '</small></span>' +
          '<span class="rt">' + Icon('next', 15) + '</span></button>' +
      '</div>' +
    '</div>';
  }

  /* La pastille de compte : photo si elle existe, initiale sinon. */
  function avatarBubble(size) {
    const id = Store.get('avatar', null), url = Store.get('avatarUrl', null);
    const u = Cloud.ready() ? Cloud.user() : null;
    const initiale = u ? ((u.user_metadata && u.user_metadata.pseudo) || u.email || '?').charAt(0).toUpperCase() : '?';
    const s = size || 38;
    return '<span class="ic neutre" style="position:relative;width:' + s + 'px;height:' + s + 'px;border-radius:50%;overflow:hidden;' +
      'font-weight:800;font-size:' + Math.round(s * 0.42) + 'px">' +
      UI.esc(initiale) +
      ((id || url) ? Photos.img({ photo: id, photoUrl: url }, 'photo',
        'position:absolute;inset:0;width:100%;height:100%;object-fit:cover') : '') +
      '</span>';
  }

  const row = (ic, k, v, act) => '<button class="rowitem" data-act="' + act + '">' + ico(ic) +
    '<span class="tx"><b>' + UI.esc(k) + '</b></span><span class="rt">' + UI.esc(v) + Icon('next', 15) + '</span></button>';
  const mask = (k) => k.slice(0, 6) + '…' + k.slice(-4);
  const lastSync = () => { const t = Store.get('_lastSync', 0); return t ? 'Dernière fois ' + UI.fmt.dateShort(t) + ' à ' + UI.fmt.time(t) : 'Jamais'; };
  /* L'IA marche sans clé, par le serveur EVER : « Non configurée »
     laissait croire qu'elle était coupée. */
  function etatIA() {
    if (Store.get('geminiKey', '')) return 'Avec ta clé Gemini personnelle';
    if (AI.available()) return 'Par le serveur EVER, rien à régler';
    return 'Aucun serveur ni clé : réglable dans Avancé';
  }

  function bind() {
    root.querySelectorAll('[data-theme]').forEach((b) => b.onclick = () => { Store.set('theme', b.dataset.theme); App.applyTheme(); render(); });
    root.querySelectorAll('[data-maps]').forEach((b) => b.onclick = () => { Store.set('mapsProvider', b.dataset.maps); render(); });
    root.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => acts[b.dataset.act] && acts[b.dataset.act]());
    const av = root.querySelector('.repli.avance');
    if (av) av.ontoggle = () => { avanceOuvert = av.open; };
  }

  /* Une illustration 3D a la place de l'icone de trait : une icone
     bleue sur un fond bleu ne se voit pas, un objet dessine si. */
  /* Des icônes de trait sur du verre neutre, comme dans Moi : les
     illustrations 3D en couleur faisaient de chaque ligne de
     réglage un petit univers, ce que la navigation ne doit pas être. */
  const ico = (nom) => '<span class="ic neutre">' + Icon(nom, 17) + '</span>';

  const acts = {
    /* --- Ma photo, pour « Me voir avec » --- */
    portrait: async () => {
      if (!global.Outfits) { UI.toast('Ouvre les tenues une fois'); return; }
      await Outfits.definirPortrait();
      render();
    },

    /* --- Compte --- */
    login: () => authSheet('login'),
    signup: () => authSheet('signup'),
    signout: async () => {
      if (!await UI.confirmSheet('Se déconnecter', 'Tes données restent sur cet appareil.', false)) return;
      await Cloud.signOut(); render();
    },
    sync: async () => { UI.toast('Synchronisation…'); await Store.pull(); await Store.push(); render(); UI.toast('À jour'); },

    /* Photo de compte : enregistrée comme les autres, en local et en
       ligne, et recopiée dans le profil Supabase pour qu'elle suive
       le compte plutôt que l'appareil. */
    avatar: () => {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = 'image/*';
      input.onchange = async () => {
        const f = input.files && input.files[0];
        if (!f) return;
        UI.toast('Enregistrement…');
        try {
          const saved = await Photos.save(f, 'avatars', 512);
          Store.set('avatar', saved.id);
          Store.set('avatarUrl', saved.url || null);
          if (saved.url && Cloud.ready()) { try { await Cloud.updateProfile({ avatar_url: saved.url }); } catch (e) {} }
          App.refreshTopbar();
          render();
          UI.toast(saved.url ? 'Photo enregistrée' : 'Photo enregistrée sur cet appareil');
        } catch (e) { UI.toast("Photo impossible à enregistrer"); }
      };
      input.click();
    },
    pseudo: async () => {
      const u = Cloud.ready() ? Cloud.user() : null;
      const r = await UI.promptSheet('Mon pseudo', [
        { name: 'pseudo', label: 'Pseudo', value: (u && u.user_metadata && u.user_metadata.pseudo) || '' }
      ], 'Enregistrer');
      if (!r || !r.pseudo) return;
      try { await Cloud.updateProfile({ pseudo: r.pseudo }); App.refreshTopbar(); render(); UI.toast('Pseudo mis à jour'); }
      catch (e) { UI.toast('Modification impossible'); }
    },
    supabase: async () => {
      const r = await UI.promptSheet('Projet Supabase', [
        { name: 'url', label: 'URL du projet', value: Store.get('supabaseUrl', ''), placeholder: 'https://xxxx.supabase.co', hint: 'Réglages > API > Project URL' },
        { name: 'key', label: 'Clé publique (anon)', value: Store.get('supabaseAnonKey', ''), placeholder: 'eyJhbGciOi…', hint: 'Publiable : ce sont les policies RLS qui protègent les données' }
      ], 'Enregistrer');
      if (!r) return;
      Store.set('supabaseUrl', r.url.trim().replace(/\/$/, ''));
      Store.set('supabaseAnonKey', r.key.trim());
      UI.toast('Connexion au projet…');
      const ok = await Cloud.init();
      UI.toast(ok ? 'Projet connecté' : 'Projet injoignable : vérifie l\'URL');
      render();
    },

    /* --- IA ---
       La ligne « Images générées » a été retirée : la génération est
       coupée dans le code (Imagerie.actif() renvoie toujours false),
       l'interrupteur n'avait donc aucun effet. Les images viennent du
       catalogue livré avec l'app (img/v/). */
    gemini: async () => {
      const r = await UI.promptSheet('Clé Gemini', [
        { name: 'key', label: 'Clé d\'API (facultative)', value: Store.get('geminiKey', ''), placeholder: 'AIza…',
          hint: "À créer sur aistudio.google.com. Sans clé, l'IA passe par le serveur EVER. Elle reste sur cet appareil." },
        { name: 'proxy', label: 'Autre serveur IA (avancé)', value: Store.get('geminiProxyUrl', ''), placeholder: 'https://…/functions/v1/ever-ai',
          hint: 'Laisse vide pour utiliser le serveur EVER.' }
      ], 'Enregistrer');
      if (!r) return;
      Store.set('geminiKey', (r.key || '').trim());
      Store.set('geminiProxyUrl', (r.proxy || '').trim());
      if (AI.available()) {
        UI.toast('Vérification…');
        AI.forget();
        /* Sans la génération d'image : elle consomme du quota et ne
           dit rien de la clé. */
        const t = await AI.selfTest({ image: false });
        UI.toast(t.ok ? 'IA active · ' + t.model : t.message);
      }
      render();
    },
    tmdb: async () => {
      const r = await UI.promptSheet('Clé TMDB', [
        { name: 'key', label: 'Clé d\'API (v3)', value: Store.get('tmdbKey', ''),
          hint: 'Gratuite sur themoviedb.org. Sert uniquement aux affiches et aux fiches de films.' }
      ], 'Enregistrer');
      if (!r) return;
      Store.set('tmdbKey', r.key.trim()); render();
    },
    google: async () => {
      const r = await UI.promptSheet('Google Agenda', [
        { name: 'id', label: 'Identifiant client OAuth', value: Store.get('googleClientId', ''),
          placeholder: '…apps.googleusercontent.com',
          hint: 'Console Google Cloud, type « application web », avec ce domaine en origine autorisée.' }
      ], 'Enregistrer');
      if (!r) return;
      Store.set('googleClientId', r.id.trim()); render();
    },
    /* --- Brief du jour --- */
    briefSections: () => Brief.reglerSections(() => { if (root && root.isConnected) render(); }),
    briefDomaines: () => Brief.reglerDomaines(() => { if (root && root.isConnected) render(); }),
    briefImport: async () => { await Brief.importerSujets(); render(); },
    briefOubli: async () => { await Brief.reinitialiser(); render(); },

    clearcache: () => { AI.clearCache(); AI.forget(); UI.toast('Cache vidé'); render(); },

    ic3d: async () => {
      const on = Store.get('icones3d', true);
      const ok = await UI.confirmSheet(
        on ? 'Revenir aux photos' : 'Passer aux icônes 3D',
        on
          ? "Les cartes reprendront des photos de plats, de lieux et de vêtements."
          : "Les cartes afficheront les 33 icônes en verre à la place des photos. En thème sombre, celles dont le verre est très pâle perdent une partie de leur dessin : c'est une limite des fichiers d'origine, rendus sur fond blanc.",
        false);
      if (!ok) return;
      Store.set('icones3d', !on);
      UI.toast(!on ? 'Icônes 3D activées' : 'Photos rétablies');
      render();
    },

    /* ============================================================
       Diagnostic

       Avant, ce panneau disait « l'IA ne repond pas » et s'arretait
       la. Sur un telephone, sans console, c'etait un cul-de-sac.

       Il teste maintenant les quatre briques separement, parce
       qu'elles tombent en panne separement : la liste des modeles,
       le texte, la lecture d'image (le scan de plat et de
       code-barres) et la generation d'image (les tenues). Une cle
       gratuite a couramment du texte illimite et zero quota image :
       dire « l'IA est cassee » serait faux.

       Le journal en dessous garde les vrais messages de Google.
       C'est ce qui permet de comprendre une panne a distance.
       ============================================================ */
    diag: async () => {
      UI.openSheet('<div class="mbody">' + UI.thinking('Test des quatre briques…') + '</div>');
      AI.forget();
      let r;
      try { r = await AI.selfTest(); }
      catch (e) { r = { ok: false, etapes: [], message: AI.humanError(e), code: String((e && e.message) || e) }; }

      /* La pastille `.ic` prend l'accent de la page, rouge dans les
         reglages : une coche de succes dans un rond rouge se lit
         comme un echec. On force donc les deux couleurs. */
      const ligne = (e) => {
        const c = e.ok ? '#2E9E5B' : '#C6402F';
        return '<div class="rowitem">' +
          '<span class="ic" style="color:' + c +
            ';background:color-mix(in srgb, ' + c + ' 14%, transparent);box-shadow:none">' +
            Icon(e.ok ? 'check' : 'alert', 17) + '</span>' +
          '<span class="tx"><b>' + UI.esc(e.nom) + '</b><small>' +
            UI.esc(e.ok ? String(e.info || 'ok').slice(0, 90) : (e.message || e.code)) +
          '</small></span>' +
          '<span class="rt tabnum" style="font-size:11px">' + e.ms + ' ms</span>' +
        '</div>';
      };

      const brut = (r.etapes || []).filter((e) => !e.ok && e.detail);
      const j = (AI.journal() || []).slice(0, 8);
      const quand = (t) => {
        const d = Math.round((Date.now() - t) / 60000);
        return d < 1 ? "à l'instant" : (d < 60 ? 'il y a ' + d + ' min' : 'il y a ' + Math.round(d / 60) + ' h');
      };

      UI.openSheet('<div class="mbody" style="padding-top:6px">' +
        '<h2 style="font-size:22px;margin-bottom:4px">' +
          (r.ok ? "L'IA répond" : "L'IA ne répond pas") + '</h2>' +
        '<p class="mdesc">' + (r.cle ? 'Clé personnelle enregistrée sur cet appareil.' : (r.proxy ? 'Passe par le serveur EVER.' : 'Aucune clé.')) + '</p>' +

        '<div class="list" style="margin-top:14px">' + (r.etapes || []).map(ligne).join('') + '</div>' +

        (r.ok
          ? '<p class="muted" style="font-size:12px;margin-top:12px">Modèle retenu : <b>' + UI.esc(r.model || '?') + '</b>' +
            (r.imageModel ? ' · images : <b>' + UI.esc(r.imageModel) + '</b>' : '') +
            ". Le choix est refait automatiquement si Google retire un modèle."
            + '</p>'
          : '<div class="banner danger" style="margin-top:14px">' + Icon('alert', 18) +
            '<span>' + UI.esc(r.message || 'Erreur inconnue') + '</span></div>') +

        (brut.length
          ? '<div class="sechead" style="margin-top:18px"><h2 style="font-size:15px">Réponse exacte de Google</h2></div>' +
            brut.map((e) => '<p class="muted" style="font-size:11.5px;word-break:break-word;margin-top:6px">' +
              '<b>' + UI.esc(e.nom) + '</b> · ' + UI.esc(e.code) + '<br>' + UI.esc(e.detail) + '</p>').join('')
          : '') +

        (j.length
          ? '<div class="sechead" style="margin-top:18px"><h2 style="font-size:15px">Derniers appels</h2>' +
            '<button data-vider>Vider</button></div>' +
            '<div class="list">' + j.map((e) =>
              '<div class="rowitem"><span class="tx"><b>' +
                UI.esc(e.ev === 'echec' ? (e.model || '?') : e.ev) + '</b><small>' +
                UI.esc([e.code, e.kind, e.text, e.rates,
                  (e.n != null ? e.n + ' modèles' : null),
                  (e.ok === true ? 'tout répond' : null)].filter(Boolean).join(' · ') || '–') +
              '</small></span><span class="rt" style="font-size:11px">' + quand(e.t) + '</span></div>').join('') +
            '</div>'
          : '') +

        (r.ok ? '' : '<p class="muted" style="font-size:12px;margin-top:14px">En attendant, tout ce qui ne dépend pas de l\'IA continue de marcher : ' +
          'saisie manuelle des repas, recherche dans la base d\'aliments, listes, tenues de ta penderie.</p>') +

        '<div class="btnrow" style="margin-top:18px">' +
          '<button class="btn primary grow" data-refaire>Refaire le test</button>' +
          '<button class="btn" data-sheet-close>Fermer</button>' +
        '</div>' +
        '<p class="muted" style="font-size:11px;margin-top:10px">Rien de tout ceci ne quitte le téléphone. La clé n\'est jamais journalisée.</p>' +
        '</div>', { remplacer: true, onMount: (sh) => {
          const b = sh.querySelector('[data-refaire]');
          if (b) b.onclick = () => { UI.closeSheet(); acts.diag(); };
          const v = sh.querySelector('[data-vider]');
          if (v) v.onclick = () => { AI.viderJournal(); UI.closeSheet(); acts.diag(); };
        } });
      render();
    },

    /* --- Objectifs --- */
    goalsFood: async () => {
      const g = Food.goals();
      const r = await UI.promptSheet('Objectifs alimentaires', [
        { name: 'kcal', label: 'Calories', type: 'number', inputmode: 'numeric', value: g.kcal },
        { name: 'prot', label: 'Protéines (g)', type: 'number', inputmode: 'numeric', value: g.prot },
        { name: 'carb', label: 'Glucides (g)', type: 'number', inputmode: 'numeric', value: g.carb },
        { name: 'fat', label: 'Lipides (g)', type: 'number', inputmode: 'numeric', value: g.fat },
        { name: 'fiber', label: 'Fibres (g)', type: 'number', inputmode: 'numeric', value: g.fiber },
        { name: 'water', label: 'Eau (ml)', type: 'number', inputmode: 'numeric', value: g.water }
      ], 'Enregistrer');
      if (!r) return;
      const out = {};
      Object.keys(r).forEach((k) => { if (r[k] !== '') out[k] = Number(r[k]); });
      Store.set('nutriGoals', Object.assign(Food.goals(), out));
      render();
    },
    goalsHealth: async () => {
      const g = Health.goals();
      const r = await UI.promptSheet('Objectifs santé', [
        { name: 'steps', label: 'Pas', type: 'number', inputmode: 'numeric', value: g.steps },
        { name: 'exercise', label: 'Minutes d\'exercice', type: 'number', inputmode: 'numeric', value: g.exercise },
        { name: 'active', label: 'Calories actives', type: 'number', inputmode: 'numeric', value: g.active },
        { name: 'sleep', label: 'Sommeil (minutes)', type: 'number', inputmode: 'numeric', value: g.sleep }
      ], 'Enregistrer');
      if (!r) return;
      /* Comme pour l'alimentation : un champ vidé garde l'ancienne
         valeur au lieu d'enregistrer 0. */
      const out = {};
      ['steps', 'exercise', 'active', 'sleep'].forEach((k) => {
        const v = r[k] == null ? '' : String(r[k]).trim();
        if (v !== '' && isFinite(Number(v))) out[k] = Number(v);
      });
      Store.set('healthGoals', Object.assign({}, Health.goals(), out));
      render();
    },

    /* --- Nutrition externe --- */
    mfpImport: () => {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = '.csv,text/csv';
      input.onchange = () => {
        const f = input.files && input.files[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          try {
            const n = Food.Bridge.importCsv(String(r.result));
            /* Les lignes déjà présentes (même jour, repas, aliment et
               calories) ne sont pas recopiées : on le dit. */
            const bilan = Food.Bridge.dernierImport || { ajoutes: n, doublons: 0 };
            const a = bilan.ajoutes != null ? bilan.ajoutes : n;
            const d = bilan.doublons || 0;
            UI.toast(a + ' ligne' + (a > 1 ? 's importées' : ' importée') +
              (d ? ', ' + d + ' déjà présente' + (d > 1 ? 's' : '') : ''));
          } catch (e) { UI.toast(e.message || 'Fichier illisible'); }
        };
        r.readAsText(f, 'utf-8');
      };
      input.click();
    },
    mfpExport: () => {
      const csv = Food.Bridge.exportCsv();
      UI.download('ever-journal.csv', csv, 'text/csv');
      UI.toast('Export téléchargé');
    },

    /* --- Apparence --- */
    weather: () => { Store.set('useWeather', !Store.get('useWeather', true)); render(); },
    /* L'objectif de base garde sa valeur : seul l'interrupteur change.
       Food.objectifJour n'est jamais enregistré ici. */
    sportAjuste: () => {
      const base = Store.get('nutriGoals', {}) || {};
      Store.set('nutriGoals', Object.assign({}, base, { sport: base.sport === false }));
      UI.haptic('toggle'); render();
    },
    haptics: () => { Store.set('haptics', !Store.get('haptics', true)); UI.haptic('toggle'); render(); },
    sound: () => {
      const next = !Store.get('sound', false);
      Store.set('sound', next);
      if (next && global.Feedback) { Feedback.arm(); Feedback.fire('success'); }
      render();
    },

    /* --- Données --- */
    /* Les données du Codex (Café, Bar, Recettes) : sorties du tiroir
       « Ma cuisine / Mon bar », elles vivent ici avec les autres. */
    codex: () => {
      if (!global.Codex || !Codex.donnees) return;
      const D = Codex.donnees;
      const nb = D.nbFavoris();
      UI.openSheet('<div class="mbody" style="padding-top:6px">' +
        '<h2 style="font-size:22px">Café, Bar et Recettes</h2>' +
        '<p class="mdesc">Tes favoris, ce que tu as en stock et ta liste de courses.</p>' +
        '<div class="list" style="margin-top:14px">' +
          '<button class="rowitem" data-cx="texte">' + ico('copy') +
            '<span class="tx"><b>Copier en texte</b><small>Pour le coller dans une note ou un message</small></span></button>' +
          '<button class="rowitem" data-cx="json">' + ico('download') +
            '<span class="tx"><b>Télécharger en JSON</b><small>Stock, favoris, cocktails réalisables</small></span></button>' +
          '<button class="rowitem" data-cx="txt">' + ico('download') +
            '<span class="tx"><b>Télécharger la liste de courses</b><small>Fichier texte</small></span></button>' +
        '</div>' +
        '<div class="list" style="margin-top:12px">' +
          '<button class="rowitem" data-cx="favoris"' + (nb ? '' : ' disabled') + '>' + ico('heart') +
            '<span class="tx"><b>Effacer les favoris</b><small>' + (nb ? nb + ' favori' + (nb > 1 ? 's' : '') : 'Aucun favori') + '</small></span></button>' +
          '<button class="rowitem" data-cx="stock">' + ico('refresh') +
            '<span class="tx"><b>Réinitialiser le stock</b><small>Tout redevient coché, dans les trois onglets</small></span></button>' +
        '</div></div>', { onMount: (sh) => {
          const on = (k, fn) => { const b = sh.querySelector('[data-cx="' + k + '"]'); if (b) b.onclick = fn; };
          on('texte', () => UI.copy(D.texte()));
          on('json', () => D.telecharger('json'));
          on('txt', () => D.telecharger('txt'));
          on('favoris', async () => {
            if (!await UI.confirmSheet('Effacer les favoris', 'Les cœurs posés dans Café, Bar et Recettes seront retirés.', true)) return;
            D.effacerFavoris(); UI.toast('Favoris effacés');
          });
          on('stock', async () => {
            if (!await UI.confirmSheet('Réinitialiser le stock', 'Tous les ingrédients redeviennent cochés dans Café, Bar et Recettes.', true)) return;
            D.reinitialiserStock(); UI.toast('Stock réinitialisé');
          });
        } });
    },
    export: () => {
      UI.download('ever-sauvegarde-' + UI.day.today() + '.json', JSON.stringify(Store.exportAll(), null, 2), 'application/json');
      UI.toast('Sauvegarde téléchargée');
    },
    import: () => {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = '.json,application/json';
      input.onchange = () => {
        const f = input.files && input.files[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          try { Store.importAll(JSON.parse(String(r.result))); UI.toast('Sauvegarde restaurée'); location.reload(); }
          catch (e) { UI.toast('Fichier illisible'); }
        };
        r.readAsText(f);
      };
      input.click();
    },
    wipe: async () => {
      if (!await UI.confirmSheet('Tout effacer', 'Toutes tes données locales seront supprimées. Si tu as un compte, elles restent sur le serveur.', true)) return;
      Store.wipe('all');
      location.reload();
    }
  };

  /* ---------- Connexion ---------- */
  function authSheet(mode) {
    const isSignup = mode === 'signup';
    UI.openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:23px;margin-bottom:4px">' + (isSignup ? 'Créer un compte' : 'Se connecter') + '</h2>' +
      '<p class="secdesc">Uniquement pour synchroniser et partager. Tout le reste marche sans.</p>' +
      '<form data-form>' +
        (isSignup ? '<label class="field"><span>Pseudo</span><input name="pseudo" autocomplete="nickname"></label>' : '') +
        '<label class="field"><span>Adresse e-mail</span><input name="email" type="email" autocomplete="email" required></label>' +
        '<label class="field"><span>Mot de passe</span><input name="password" type="password" autocomplete="' + (isSignup ? 'new-password' : 'current-password') + '" required></label>' +
        '<div data-err class="banner danger" style="display:none;margin-bottom:12px"></div>' +
        '<button class="btn primary block lg" type="submit">' + (isSignup ? 'Créer le compte' : 'Se connecter') + '</button>' +
      '</form>' +
      '<button class="btn ghost block" style="margin-top:8px" data-switch>' + (isSignup ? "J'ai déjà un compte" : 'Créer un compte') + '</button>' +
      (isSignup ? '' : '<button class="btn ghost block" data-forgot>Mot de passe oublié</button>') +
      '</div>', {
      onMount: (s) => {
        const form = s.querySelector('[data-form]'), err = s.querySelector('[data-err]');
        form.onsubmit = async (e) => {
          e.preventDefault();
          const btn = form.querySelector('button[type=submit]');
          btn.classList.add('is-loading'); err.style.display = 'none';
          try {
            if (isSignup) {
              await Cloud.signUp(form.email.value.trim(), form.password.value, form.pseudo.value.trim());
              UI.closeSheet();
              UI.toast('Compte créé : confirme ton adresse par mail');
            } else {
              await Cloud.signIn(form.email.value.trim(), form.password.value);
              UI.closeSheet(); UI.toast('Connecté');
              /* Une seule synchro : Cloud.sync() est aussi appelée par
                 l'évènement SIGNED_IN, elle ne s'exécute qu'une fois. */
              await Cloud.sync();
            }
            render();
          } catch (e2) {
            err.textContent = e2.message; err.style.display = 'flex';
          } finally { btn.classList.remove('is-loading'); }
        };
        s.querySelector('[data-switch]').onclick = () => authSheet(isSignup ? 'login' : 'signup');
        const fg = s.querySelector('[data-forgot]');
        if (fg) fg.onclick = async () => {
          const r = await UI.promptSheet('Réinitialiser', [{ name: 'email', label: 'Adresse e-mail', type: 'email' }], 'Envoyer');
          if (!r || !r.email) return;
          try { await Cloud.resetPassword(r.email); UI.toast('Mail envoyé'); }
          catch (e) { UI.toast(e.message); }
        };
      }
    });
  }

  App.register('settings', { mount: mount });
  global.Settings = { mount };
})(window);
