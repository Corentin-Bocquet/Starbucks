/* ============================================================
   EVER : Boite a outils d'interface
   Selecteurs, echappement, feuilles modales, toasts, haptique,
   formatage. Aucune dependance.
   ============================================================ */
(function (global) {
  'use strict';

  const $  = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* --- Echappement : tout ce qui vient de l'utilisateur ou d'une API
     passe par la avant d'entrer dans un innerHTML. --- */
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const attr = (s) => esc(s);

  /* --- Retour physique : vibration + son, délégués à Feedback --- */
  /* Avant le premier toucher, le navigateur refuse la vibration et
     l'écrit en erreur dans la console : une feuille ouverte toute
     seule (la visite du premier lancement) n'en déclenche donc pas. */
  const peutVibrer = () => !(navigator.userActivation && !navigator.userActivation.hasBeenActive);
  function haptic(kind) {
    if (!peutVibrer()) return;
    if (global.Feedback) global.Feedback.fire(kind || 'light');
    else if ('vibrate' in navigator) { try { navigator.vibrate(8); } catch (e) {} }
  }

  /* --- Toast --- */
  let toastTimer = null;
  let toastFin = null;     /* rappel « le délai est passé sans action » */
  /* Un troisième argument facultatif ajoute une action au toast,
     { label: 'Annuler', fn, expire }, et le laisse 5 s à l'écran.
     `expire` est appelé si le toast disparaît sans qu'on ait
     touché l'action (délai écoulé, ou remplacé par un autre). */
  function toast(msg, ms, action) {
    const el = $('#toast');
    if (!el) return;
    /* Le toast précédent cède sa place : son délai est réputé
       écoulé, l'action qu'il proposait n'est plus possible. */
    const fin = toastFin; toastFin = null;
    if (fin) { try { fin(); } catch (e) { console.error(e); } }
    el.textContent = '';
    const t = document.createElement('span');
    t.className = 'toast-tx';
    t.textContent = msg;
    el.appendChild(t);
    el.classList.toggle('avec-action', !!action);
    const duree = ms || (action ? 5000 : 1900);
    if (action) {
      const b = document.createElement('button');
      b.className = 'toast-act';
      b.type = 'button';
      b.textContent = action.label || 'Annuler';
      b.onclick = () => {
        toastFin = null;
        el.classList.remove('on');
        clearTimeout(toastTimer);
        try { action.fn(); } catch (e) { console.error(e); }
      };
      el.appendChild(b);
      /* Une petite jauge dit combien de temps il reste : un
         élément neuf à chaque toast, donc l'animation repart. */
      const j = document.createElement('i');
      j.className = 'toast-jauge';
      j.setAttribute('aria-hidden', 'true');
      j.style.animationDuration = duree + 'ms';
      el.appendChild(j);
      toastFin = action.expire || null;
    }
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('on');
      const f = toastFin; toastFin = null;
      if (f) { try { f(); } catch (e) { console.error(e); } }
    }, duree);
  }

  /* ============================================================
     Annuler : un filet de 5 secondes pour tous les modules

     Une suppression (ou tout geste qu'on regrette dans la
     seconde) se fait tout de suite, sans fenêtre de
     confirmation, et un toast « Annuler » reste 5 s.

       UI.annuler(message, defaire, opts)
         message  ce qui vient d'arriver (« Repas supprimé ») ;
         defaire  la fonction qui remet tout comme avant ;
         opts     { label: 'Annuler', ms: 5000,
                    apres: () => …  appelé si on n'a PAS annulé,
                                    une fois le délai écoulé }.

       UI.supprimer(collection, id, opts)
         supprime l'objet (Store.del, donc la suppression se
         propage à la synchro) et propose de le rendre. Rend
         l'objet supprimé, ou null s'il n'existait pas.
         opts { message, nom, apres(), rendu(objet) } :
           message  le texte du toast (« Supprimé » par défaut,
                    « « Nom » supprimé » si `nom` est donné) ;
           rendu    appelé après un Annuler, pour redessiner.
     ============================================================ */
  function annuler(message, defaire, opts) {
    opts = opts || {};
    haptic('warn');
    toast(message, opts.ms || 5000, {
      label: opts.label || 'Annuler',
      fn: () => {
        try { defaire(); } finally { haptic('light'); }
      },
      expire: opts.apres || null
    });
  }

  function supprimer(coll, id, opts) {
    opts = opts || {};
    const S = global.Store;
    if (!S) return null;
    const avant = S.find(coll, id);
    if (!avant) return null;
    S.del(coll, id);
    const nom = opts.nom || '';
    annuler(opts.message || (nom ? '« ' + String(nom).slice(0, 28) + ' » supprimé' : 'Supprimé'), () => {
      /* La remise en place est une écriture neuve : elle gagne la
         synchro contre la suppression, sur tous les appareils. */
      S.put(coll, id, { _del: false });
      if (opts.rendu) opts.rendu(S.find(coll, id));
    }, { apres: opts.apres });
    return avant;
  }

  /* ============================================================
     La feuille modale, et le retour en arrière

     Une pop-up en ouvrait une autre en écrasant son contenu : la
     croix refermait tout et on repartait de la page. Impossible de
     revenir d'un cran.

     `openSheet` retient donc l'écran précédent. Dès qu'il y en a
     un, une flèche apparaît en haut à gauche et y ramène. Ça vaut
     pour TOUTES les pop-up de l'application, quel que soit le
     module qui les ouvre : le mécanisme est ici, pas chez eux.

     Le bouton retour du téléphone fait la même chose, et la touche
     Échap aussi.
     ============================================================ */
  const historique = [];   /* les écrans précédents, pour y revenir */
  let sautHistorique = false;
  let fermeture = null;    /* onClose de l'écran affiché */
  let retourPrevu = false; /* un history.back() est programmé */
  let retourEnVol = false; /* history.back() lancé, popstate attendu */
  let focusAvant = null;   /* rendu à la fermeture */

  /* Appelle un rappel de fermeture sans laisser une erreur bloquer
     la fermeture elle-même. */
  function rappeler(cb) { if (cb) { try { cb(); } catch (e) { console.error(e); } } }

  /* ============================================================
     L'historique du navigateur

     La première feuille ouverte ajoute une entrée (même adresse,
     état { sheet: 1 }). Le bouton retour du téléphone consomme
     cette entrée au lieu de changer de page : l'adresse ne bouge
     pas, donc aucun changement de route.

     Fermer depuis l'interface (croix, bouton) rend l'entrée avec
     history.back(), au tour suivant : si un lien a navigué entre
     temps (App.go la remplace), ou si une autre feuille s'est
     ouverte, il n'y a plus rien à rendre.
     ============================================================ */
  const etatFeuille = () => !!(history.state && history.state.sheet);
  /* Après un rechargement, l'entrée courante peut porter l'état
     d'une feuille qui n'est plus ouverte. */
  if (etatFeuille()) { try { history.replaceState(null, ''); } catch (e) {} }

  function openSheet(html, opts) {
    opts = opts || {};
    const ov = $('#ov'), sheet = $('#sheet');
    const dejaOuverte = ov.classList.contains('on');

    if (!dejaOuverte) {
      focusAvant = document.activeElement;
      /* Une fermeture vient d'être demandée mais son retour n'a pas
         encore eu lieu : on réutilise l'entrée existante. */
      if (etatFeuille()) retourPrevu = false;
      else { try { history.pushState({ sheet: 1 }, ''); } catch (e) {} }
    }

    /* On empile l'écran courant avant de le remplacer, sauf quand
       c'est justement un retour qui redessine, ou quand le nouvel
       écran remplace l'ancien (attente de l'IA : on ne veut pas
       revenir sur un sablier). */
    if (!sautHistorique && dejaOuverte && sheet.innerHTML) {
      if (opts.remplacer) rappeler(fermeture);
      else {
        historique.push({ html: sheet.innerHTML, remonter: sheet.__remonter || null, fermeture: fermeture });
        if (historique.length > 12) rappeler(historique.shift().fermeture);
      }
    }

    const peutRevenir = historique.length > 0 && !opts.racine;
    sheet.innerHTML =
      '<div class="grabber"><i></i></div>' +
      (peutRevenir
        ? '<button class="retourpop" data-sheet-back aria-label="Retour">' + Icon('back', 18) + '</button>'
        : '') +
      '<button class="close" data-sheet-close aria-label="Fermer">' + Icon('close', 16) + '</button>' +
      html;
    sheet.classList.toggle('a-retour', peutRevenir);
    marquerBandeau(sheet);
    /* Une feuille « pleine » occupe tout l'écran (le hub). */
    sheet.classList.toggle('plein', !!opts.plein);
    ov.classList.toggle('plein', !!opts.plein);

    ov.classList.add('on');
    document.body.style.overflow = 'hidden';
    sheet.scrollTop = 0;
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.tabIndex = -1;
    if (global.Feedback && peutVibrer()) global.Feedback.fire('sheetOpen');
    fermeture = opts.onClose || null;
    /* Le module peut fournir sa propre façon de se redessiner : on
       la rappelle au retour, ce qui rebranche ses évènements. */
    sheet.__remonter = opts.onMount || null;
    if (opts.onMount) opts.onMount(sheet);
    /* Le focus entre dans la feuille (clavier, lecteur d'écran),
       sur la feuille elle-même : pas de clavier qui surgit. */
    if (!sheet.contains(document.activeElement)) { try { sheet.focus({ preventScroll: true }); } catch (e) {} }
    return sheet;
  }

  /* ============================================================
     Le bandeau collé en haut

     Une pop-up qui commence par une image ou par un aplat coloré
     doit le faire toucher le bord haut. La règle CSS ne visait que
     l'enfant DIRECT de la feuille : dès que le bandeau était
     emballé dans un conteneur (la fiche d'un film, la carte d'un
     lieu), elle ne s'appliquait plus et une bande claire restait
     au-dessus du titre. C'est le fameux « espace moche ».

     On cherche donc le premier élément visible, en descendant tant
     qu'il n'a qu'un seul enfant, et on marque la feuille. Toutes
     les règles de collage partent de cette classe : plus aucune
     pop-up ne peut y échapper, quelle que soit son imbrication.
     ============================================================ */
  function marquerBandeau(sheet) {
    let n = sheet.firstElementChild;
    while (n && (n.classList.contains('grabber') || n.classList.contains('close') ||
                 n.classList.contains('retourpop'))) n = n.nextElementSibling;
    let profondeur = 0;
    while (n && profondeur < 3) {
      if (n.classList && (n.classList.contains('mimg') || n.classList.contains('mtete'))) {
        sheet.classList.add('bandeau');
        sheet.classList.toggle('bandeau-img', n.classList.contains('mimg'));
        return;
      }
      n = n.firstElementChild; profondeur++;
    }
    sheet.classList.remove('bandeau', 'bandeau-img');
  }

  /* Revient d'un cran. Le HTML précédent est réinjecté tel quel et
     son `onMount` rejoué, donc les boutons refonctionnent. */
  function backSheet() {
    if (!historique.length) { closeSheet(); return; }
    const p = historique.pop();
    const sheet = $('#sheet');
    /* L'écran qu'on quitte est fini : son rappel est appelé, et
       celui de l'écran retrouvé redevient le rappel courant. */
    rappeler(fermeture);
    fermeture = p.fermeture || null;
    sautHistorique = true;
    sheet.innerHTML = p.html;
    sheet.classList.toggle('a-retour', historique.length > 0);
    /* La flèche du nouvel écran doit disparaître s'il n'y a plus
       rien derrière lui. */
    const fl = sheet.querySelector('[data-sheet-back]');
    if (fl && !historique.length) fl.remove();
    sheet.scrollTop = 0;
    marquerBandeau(sheet);
    sheet.__remonter = p.remonter;
    if (p.remonter) { try { p.remonter(sheet); } catch (e) {} }
    sautHistorique = false;
    haptic('tap');
  }

  /* `parRetour` : la fermeture vient du bouton retour du
     téléphone, l'entrée d'historique est déjà consommée. */
  function closeSheet(parRetour) {
    const ov = $('#ov');
    if (!ov || !ov.classList.contains('on')) return;
    ov.classList.remove('on');
    document.body.style.overflow = '';
    if (global.Feedback && peutVibrer()) global.Feedback.fire('sheetClose');
    /* Tous les écrans encore empilés se ferment avec elle : chacun
       reçoit son rappel, du plus récent au plus ancien. Une invite
       restée dessous ne reste plus jamais sans réponse. */
    const cbs = [fermeture].concat(historique.map((h) => h.fermeture).reverse());
    fermeture = null;
    historique.length = 0;
    cbs.forEach(rappeler);
    if (global.Store) { try { Store.emit('sheet:fermee', true); } catch (e) {} }
    if (focusAvant && focusAvant.isConnected && !ov.classList.contains('on')) {
      try { focusAvant.focus({ preventScroll: true }); } catch (e) {}
    }
    focusAvant = null;
    if (parRetour !== true && etatFeuille()) {
      retourPrevu = true;
      setTimeout(() => {
        if (retourPrevu && etatFeuille() && !ov.classList.contains('on')) { retourEnVol = true; history.back(); }
        retourPrevu = false;
      }, 0);
    }
  }

  /* --- Confirmation, remplace window.confirm pour rester dans la DA --- */
  function confirmSheet(title, body, danger) {
    return new Promise((resolve) => {
      let answered = false;
      openSheet(
        '<div class="mbody" style="padding-top:6px">' +
          '<h2 style="font-size:22px">' + esc(title) + '</h2>' +
          '<p class="mdesc">' + esc(body || '') + '</p>' +
          '<div class="btnrow" style="margin-top:22px">' +
            '<button class="btn ' + (danger ? 'danger' : 'primary') + ' grow" data-yes>Confirmer</button>' +
            '<button class="btn ghost" data-no>Annuler</button>' +
          '</div>' +
        '</div>',
        {
          onClose: () => { if (!answered) resolve(false); },
          onMount: (s) => {
            s.querySelector('[data-yes]').onclick = () => { answered = true; closeSheet(); resolve(true); };
            s.querySelector('[data-no]').onclick  = () => { answered = true; closeSheet(); resolve(false); };
          }
        }
      );
    });
  }

  /* --- Invite de saisie --- */
  /* ============================================================
     Le formulaire visuel

     Un formulaire, ca doit se remplir avec le pouce, pas se lire
     comme un questionnaire administratif. Trois principes :

       - une illustration en tete, pour dire de quoi on parle ;
       - des choix qui se touchent (des tuiles, des segments, des
         etoiles) plutot que des menus deroulants ;
       - une seule question par ligne, en gros.

     Types disponibles : text, number, textarea, select (rendu en
     tuiles des qu'il y a peu d'options), tiles, seg, stars.

     Retro-compatible : le troisieme argument accepte toujours une
     simple chaine pour le libelle du bouton.
     ============================================================ */
  function promptSheet(title, fields, opts) {
    if (typeof opts === 'string') opts = { submit: opts };
    opts = opts || {};

    return new Promise((resolve) => {
      let answered = false;
      const etat = {};
      fields.forEach((f) => { etat[f.name] = f.value == null ? '' : String(f.value); });

      const tuiles = (f) => {
        const o = f.options || [];
        return '<div class="tuiles" data-tuiles="' + attr(f.name) + '">' + o.map((x) =>
          '<button type="button" class="tuile' + (String(x.v) === etat[f.name] ? ' on' : '') + '"' +
          ' data-v="' + attr(x.v) + '">' +
          '<span class="im">' + (global.Stock ? Stock.ic(x.ph || x.n, { type: f.phType || 'icone' }) : '') + '</span>' +
          '<b>' + esc(x.n) + '</b></button>').join('') + '</div>';
      };

      const segments = (f) => '<div class="seg large" data-seg="' + attr(f.name) + '">' +
        (f.options || []).map((x) => '<button type="button" data-v="' + attr(x.v) + '"' +
          (String(x.v) === etat[f.name] ? ' class="on"' : '') + '>' + esc(x.n) + '</button>').join('') + '</div>';

      const etoiles = (f) => '<div class="stars" data-stars="' + attr(f.name) + '">' +
        [1, 2, 3, 4, 5].map((i) => '<button type="button" data-v="' + i + '"' +
          (Number(etat[f.name]) >= i ? ' class="on"' : '') + '>' + Icon('star', 26) + '</button>').join('') +
        '<span class="val"></span></div>';

      const bloc = (f, inner, plein) =>
        '<div class="champ' + (plein ? ' plein' : '') + '">' +
        '<span class="lb">' + esc(f.label) + '</span>' + inner +
        (f.hint ? '<i class="hint">' + esc(f.hint) + '</i>' : '') + '</div>';

      const body = fields.map((f) => {
        /* Un simple intertitre : vingt champs a la suite forment un
           mur, ranges par groupe ils se parcourent. Il ne porte
           aucune valeur et ne ressort pas dans le resultat. */
        if (f.type === 'titre') return '<h4 class="ftitre">' + esc(f.label) + '</h4>';
        if (f.type === 'textarea') {
          return bloc(f, '<textarea name="' + attr(f.name) + '" rows="3" placeholder="' +
            attr(f.placeholder || '') + '">' + esc(f.value || '') + '</textarea>', true);
        }
        if (f.type === 'tiles' || (f.type === 'select' && (f.options || []).length <= 14)) {
          return bloc(f, tuiles(f), true);
        }
        if (f.type === 'select') {
          return bloc(f, '<select name="' + attr(f.name) + '">' +
            (f.options || []).map((o) => '<option value="' + attr(o.v) + '"' +
              (String(o.v) === etat[f.name] ? ' selected' : '') + '>' + esc(o.n) + '</option>').join('') +
            '</select>', true);
        }
        if (f.type === 'seg') return bloc(f, segments(f), true);
        if (f.type === 'photo') {
          /* Une photo, facultative : l'aperçu, et deux gestes, en
             mettre une ou la retirer. La valeur rendue est l'image
             en data:, ou « __suppr__ » si on l'a enlevée. */
          const deja = f.apercu && global.Photos ? Photos.img(f.apercu, 'photo') : '';
          return bloc(f, '<div class="photochamp' + (deja ? ' pleine' : '') + '" data-photochamp="' + attr(f.name) + '">' +
            '<span class="pcvue">' + (deja || Icon('camera', 26)) + '</span>' +
            '<span class="pcact"><button type="button" class="btn sm" data-pcajout>' + Icon('camera', 15) +
              '<span>' + (deja ? 'Changer' : 'Ajouter une photo') + '</span></button>' +
            '<button type="button" class="btn sm ghost' + (deja ? '' : ' hide') + '" data-pcsuppr>' + Icon('trash', 15) + 'Retirer</button></span>' +
            '</div>', true);
        }
        if (f.type === 'stars') return bloc(f, etoiles(f), true);
        if (f.type === 'number') {
          /* Les fleches natives d'un champ numerique font deux
             pixels de haut et changent d'aspect a chaque
             navigateur. Deux vrais boutons, assez gros pour le
             pouce, et le champ reste editable au clavier. */
          return bloc(f, '<div class="compteur" data-cpt="' + attr(f.name) + '">' +
            '<button type="button" data-pas="-1" aria-label="Moins">' + Icon('minus', 20) + '</button>' +
            '<input name="' + attr(f.name) + '" type="number" inputmode="decimal"' +
            (f.step ? ' step="' + attr(f.step) + '"' : '') +
            ' placeholder="' + attr(f.placeholder || '') + '"' +
            ' value="' + attr(f.value == null ? '' : f.value) + '">' +
            '<button type="button" data-pas="1" aria-label="Plus">' + Icon('plus', 20) + '</button>' +
            '</div>', true);
        }
        return bloc(f, '<input name="' + attr(f.name) + '" type="' + attr(f.type || 'text') + '" ' +
          (f.step ? 'step="' + attr(f.step) + '" ' : '') +
          (f.inputmode ? 'inputmode="' + attr(f.inputmode) + '" ' : '') +
          'placeholder="' + attr(f.placeholder || '') + '" value="' + attr(f.value == null ? '' : f.value) + '">');
      }).join('');

      const tete =
        '<div class="mtete' + (opts.teinte ? '' : '') + '"' +
        (opts.teinte ? ' style="--t1:' + attr(opts.teinte[0]) + ';--t2:' + attr(opts.teinte[1]) + '"' : '') + '>' +
        '<span class="ill">' + (opts.art && global.Anime ? Anime.art(opts.art, 46)
          : (opts.photo && global.Stock ? Stock.ic(opts.photo, { classe: 'gr' }) : '')) + '</span>' +
        '<h2>' + esc(title) + '</h2>' +
        (opts.sub ? '<p>' + esc(opts.sub) + '</p>' : '') +
        '</div>';

      openSheet(
        tete + '<div class="mbody form-visuel">' +
        '<form data-form>' + body +
        '<button class="btn primary block lg" style="margin-top:18px" type="submit">' +
        esc(opts.submit || 'Enregistrer') + '</button>' +
        '</form></div>',
        {
          onClose: () => { if (!answered) resolve(null); },
          onMount: (s) => {
            const form = s.querySelector('[data-form]');
            if (global.Stock) Stock.peupler(s);

            s.querySelectorAll('[data-tuiles]').forEach((g) => {
              g.querySelectorAll('.tuile').forEach((b) => b.onclick = () => {
                etat[g.dataset.tuiles] = b.dataset.v;
                g.querySelectorAll('.tuile').forEach((x) => x.classList.remove('on'));
                b.classList.add('on');
                haptic('select');
              });
            });
            s.querySelectorAll('[data-seg]').forEach((g) => {
              g.querySelectorAll('button').forEach((b) => b.onclick = () => {
                etat[g.dataset.seg] = b.dataset.v;
                g.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
                b.classList.add('on');
                haptic('select');
              });
            });
            s.querySelectorAll('[data-stars]').forEach((g) => {
              g.querySelectorAll('button').forEach((b) => b.onclick = () => {
                const v = Number(b.dataset.v);
                etat[g.dataset.stars] = String(v);
                g.querySelectorAll('button').forEach((x) => x.classList.toggle('on', Number(x.dataset.v) <= v));
                haptic('select');
              });
            });

            s.querySelectorAll('[data-photochamp]').forEach((g) => {
              const nom = g.dataset.photochamp, vue = g.querySelector('.pcvue');
              const sup = g.querySelector('[data-pcsuppr]');
              g.querySelector('[data-pcajout]').onclick = () => {
                if (!global.Photos) return;
                Photos.pick(async (file) => {
                  try {
                    const url = await AI.shrink(file, 1100, 0.84);
                    etat[nom] = url;
                    vue.innerHTML = '<img src="' + url + '" alt="">';
                    g.classList.add('pleine'); sup.classList.remove('hide');
                    g.querySelector('[data-pcajout] span').textContent = 'Changer';
                    haptic('success');
                  } catch (e) { toast('Photo illisible'); }
                });
              };
              sup.onclick = () => {
                etat[nom] = '__suppr__';
                vue.innerHTML = Icon('camera', 26);
                g.classList.remove('pleine'); sup.classList.add('hide');
                g.querySelector('[data-pcajout] span').textContent = 'Ajouter une photo';
              };
              if (global.Photos) Photos.hydrate(g);
            });

            s.querySelectorAll('[data-cpt]').forEach((g) => {
              const inp = g.querySelector('input');
              const pas = Number(inp.getAttribute('step')) || 1;
              g.querySelectorAll('[data-pas]').forEach((b) => b.onclick = () => {
                const v = (parseFloat(inp.value) || 0) + Number(b.dataset.pas) * pas;
                inp.value = Math.round(v * 1000) / 1000;
                haptic('tick');
              });
            });

            const first = form.querySelector('input,textarea');
            if (first && !opts.pasDeFocus) setTimeout(() => first.focus(), 300);

            form.onsubmit = (e) => {
              e.preventDefault();
              const out = {};
              fields.forEach((f) => {
                const el = form.elements[f.name];
                out[f.name] = el && el.value != null ? String(el.value).trim() : (etat[f.name] || '');
              });
              answered = true; closeSheet(); resolve(out);
            };
          }
        }
      );
    });
  }

  /* --- Formatage --- */
  const nf = new Intl.NumberFormat('fr-FR');
  const fmt = {
    n: (v, d) => (v == null || isNaN(v)) ? '–' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d == null ? 0 : d }).format(v),
    g: (v) => (v == null || isNaN(v)) ? '–' : Math.round(v) + ' g',
    kcal: (v) => (v == null || isNaN(v)) ? '–' : nf.format(Math.round(v)) + ' kcal',
    pct: (v) => (v == null || isNaN(v)) ? '–' : Math.round(v) + ' %',
    km: (v) => v == null ? '–' : (v < 1 ? Math.round(v * 1000) + ' m' : v.toFixed(1).replace('.', ',') + ' km'),
    dur: (min) => {
      if (min == null || isNaN(min)) return '–';
      const h = Math.floor(min / 60), m = Math.round(min % 60);
      return h ? h + ' h ' + (m ? String(m).padStart(2, '0') : '') : m + ' min';
    },
    date: (d) => new Date(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }),
    dateShort: (d) => new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }),
    time: (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  };

  /* --- Dates --- */
  const day = {
    key: (d) => { const x = d ? new Date(d) : new Date(); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); },
    add: (key, n) => { const [y, m, d] = key.split('-').map(Number); const x = new Date(y, m - 1, d + n); return day.key(x); },
    today: () => day.key(),
    label: (key) => {
      if (key === day.today()) return "Aujourd'hui";
      if (key === day.add(day.today(), -1)) return 'Hier';
      const [y, m, d] = key.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    },
    season: (d) => { const m = (d ? new Date(d) : new Date()).getMonth() + 1;
      return m <= 2 || m === 12 ? 'hiver' : m <= 5 ? 'printemps' : m <= 8 ? 'ete' : 'automne'; },
    slot: (d) => { const h = (d ? new Date(d) : new Date()).getHours();
      return h < 6 ? 'nuit' : h < 11 ? 'matin' : h < 14 ? 'midi' : h < 18 ? 'après-midi' : h < 23 ? 'soiree' : 'nuit'; }
  };

  /* --- Divers --- */
  const uid = () => (Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const debounce = (fn, ms) => { let t; return function () { clearTimeout(t); const a = arguments, c = this; t = setTimeout(() => fn.apply(c, a), ms || 220); }; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function download(name, text, mime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Copié'); return true; }
    catch (e) { toast('Copie impossible'); return false; }
  }

  /* --- Anneau de progression --- */
  function ring(value, max, label, sub, color) {
    const r = 46, c = 2 * Math.PI * r;
    const p = Math.max(0, Math.min(1, max ? value / max : 0));
    return '<div class="ring">' +
      '<svg viewBox="0 0 112 112"><circle class="bgc" cx="56" cy="56" r="' + r + '" stroke-width="11"/>' +
      '<circle class="fgc" cx="56" cy="56" r="' + r + '" stroke-width="11" ' +
      (color ? 'style="stroke:' + attr(color) + '" ' : '') +
      'stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + (c * (1 - p)).toFixed(1) + '"/></svg>' +
      '<div class="lab"><div><b>' + esc(label) + '</b><span>' + esc(sub || '') + '</span></div></div></div>';
  }

  /* --- Courbe simple --- */
  function sparkline(values, color) {
    const v = (values || []).filter((x) => typeof x === 'number' && !isNaN(x));
    if (v.length < 2) return '<div class="spark"></div>';
    const min = Math.min.apply(null, v), max = Math.max.apply(null, v);
    const span = (max - min) || 1;
    const w = 100, h = 40;
    const pts = v.map((y, i) => [(i / (v.length - 1)) * w, h - ((y - min) / span) * (h - 6) - 3]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const area = d + ' L' + w + ' ' + h + ' L0 ' + h + ' Z';
    const col = color || 'var(--accent)';
    return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<path d="' + area + '" fill="' + col + '" opacity=".12"/>' +
      '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
      '</svg>';
  }

  /* Un écran vide est le moment où l'application a le moins à
     montrer : c'est justement là qu'un trait gris de 26 pixels
     donne l'impression d'un bug. On y met une vraie illustration
     quand il en existe une pour le sujet. */
  const ART_VIDE = {
    users: 'gens', user: 'personne', shirt: 'chemise', key: 'cle',
    pin: 'lieu', location: 'lieu', clock: 'calendrier', calendar: 'calendrier',
    search: 'loupe', film: 'clap', list: 'livre', book: 'livre',
    heart: 'coeur', star: 'etoile', gift: 'cadeau', dumbbell: 'haltere',
    coffee: 'tasse', glass: 'verre', pot: 'marmite', apple: 'pomme',
    camera: 'appareil', image: 'image', folder: 'dossier', trash: 'corbeille',
    scale: 'balance', map: 'carte', dice: 'de'
  };

  function empty(iconName, title, text) {
    const nom = ART_VIDE[iconName];
    const dessin = (nom && global.Anime)
      ? Anime.art(nom, 66)
      : '<div class="ei">' + Icon(iconName || 'info', 26) + '</div>';
    return '<div class="empty' + (nom ? ' illustre' : '') + '">' + dessin +
      '<b>' + esc(title) + '</b><p>' + esc(text || '') + '</p></div>';
  }

  function thinking(text) {
    return '<div class="thinking"><div class="spinner"></div>' + esc(text || 'Un instant…') + '</div>';
  }

  /* --- Le petit point d'interrogation ---------------------------
     Tout ce qui est vrai mais dont personne n'a besoin pour agir
     part ici : dosages officiels, précisions de mesure, mises en
     garde. Le texte visible reste court, le détail attend qu'on le
     demande.

     Ça ouvre son propre calque et non une feuille modale : on doit
     pouvoir demander une précision depuis l'intérieur d'une fiche
     sans la faire disparaître. */
  function hint(text, title) {
    return '<button type="button" class="hintq" data-hint="' + attr(text) + '"' +
      (title ? ' data-hint-t="' + attr(title) + '"' : '') +
      ' aria-label="En savoir plus">?</button>';
  }
  function showHint(text, title) {
    let pop = $('#hintpop');
    if (!pop) { pop = document.createElement('div'); pop.id = 'hintpop'; document.body.appendChild(pop); }
    pop.innerHTML = '<div class="hintcard">' +
      '<h4>' + esc(title || 'Pour info') + '</h4>' +
      String(text).split('\n').filter(Boolean).map((l) => '<p>' + esc(l) + '</p>').join('') +
      '<button type="button" class="btn soft block" data-hint-close>Compris</button></div>';
    pop.classList.add('on');
  }
  function hideHint() { const p = $('#hintpop'); if (p) p.classList.remove('on'); }

  /* ============================================================
     La grande carte

     Le modele repris des maquettes : le visuel occupe le haut, un
     degrade le fond dans le texte, le titre et les informations se
     posent par-dessus, une pastille de valeur se cale a droite du
     titre, et l'action principale est une large pilule claire en
     bas de la carte.

     Un seul composant pour tous les endroits qui montrent une
     chose a choisir : un lieu, une boisson, un film, une tenue.
     Ils se ressemblent parce qu'ils font la meme promesse.

     opts : { image, degrade, sur, titre, valeur, texte, puces[],
              action{label,icon}, actions[] }
     ============================================================ */
  function grandeCarte(o) {
    o = o || {};
    const visuel = o.image
      ? '<img src="' + attr(o.image) + '" alt="" loading="lazy">'
      : '';
    const fond = o.degrade
      ? ' style="--g1:' + o.degrade[0] + ';--g2:' + o.degrade[1] + '"'
      : '';
    const puces = (o.puces || []).filter(Boolean);
    const actions = o.actions || (o.action ? [o.action] : []);

    return '<div class="gcarte' + (o.image ? '' : ' sansphoto') + (o.compacte ? ' compacte' : '') + '"' + fond + '>' +
      '<div class="visuel">' + visuel + '</div>' +
      '<div class="ombre"></div>' +
      '<div class="corps">' +
        (o.sur ? '<div class="sur">' + esc(o.sur) + '</div>' : '') +
        '<div class="titreligne">' +
          '<h3>' + esc(o.titre || '') + '</h3>' +
          (o.valeur ? '<span class="valeur">' + esc(o.valeur) + '</span>' : '') +
        '</div>' +
        (o.texte ? '<p>' + esc(o.texte) + '</p>' : '') +
        (puces.length ? '<div class="puces">' + puces.map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>' : '') +
        (actions.length
          ? '<div class="actions">' + actions.map((a, i) =>
              '<button class="cta' + (i ? ' secondaire' : '') + '" data-cta="' + attr(a.id || String(i)) + '">' +
                (a.icon ? Icon(a.icon, 17) : '') + esc(a.label) + '</button>').join('') + '</div>'
          : '') +
      '</div>' +
    '</div>';
  }

  /* ============================================================
     Quand l'IA echoue

     Quinze endroits de l'application attrapaient une erreur d'IA et
     affichaient un toast gris de deux secondes. Sur un telephone,
     ca donne « Impossible de recuperer les suggestions », le toast
     disparait, et il ne reste rien : ni le modele appele, ni la
     raison, ni un moyen de reessayer.

     Une action que l'utilisateur a declenchee exprès (scanner un
     plat, generer une tenue) merite une vraie reponse : ce qui a
     echoue, pourquoi, et deux boutons. Les degradations
     silencieuses, elles, gardent le toast : inutile d'ouvrir une
     fenetre pour une suggestion accessoire qui n'est pas venue.
     ============================================================ */
  function echecIA(e, opts) {
    opts = opts || {};
    const AI = global.AI;
    const code = String((e && e.message) || e || '');
    if (code === 'ABORT') return;

    const message = (AI && AI.humanError) ? AI.humanError(e) : "L'IA n'a pas repondu.";
    const detail = (e && e.detail) ? String(e.detail).slice(0, 220) : '';
    const modele = (AI && AI.currentModel && AI.currentModel()) || null;

    /* Une clé absente ou refusée n'est pas une panne : c'est une
       chose a faire. Le bouton mene droit au bon reglage. */
    const cle = code === 'NO_KEY' || code === 'BAD_KEY';

    openSheet('<div class="mbody" style="padding-top:6px">' +
      '<h2 style="font-size:22px;margin-bottom:4px">' +
        esc(opts.titre || (cle ? "L'IA n'est pas configurée" : "L'IA n'a pas répondu")) + '</h2>' +
      '<p class="mdesc">' + esc(message) + '</p>' +
      (detail ? '<p class="muted" style="font-size:11.5px;margin-top:10px;word-break:break-word">' +
        esc(detail) + '</p>' : '') +
      (modele && !cle ? '<p class="muted" style="font-size:11.5px;margin-top:6px">Modèle appelé : ' +
        esc(modele) + ' · code ' + esc(code) + '</p>' : '') +
      (opts.repli ? '<div style="height:1px;background:var(--hairline);margin:16px 0"></div>' +
        '<p class="muted" style="font-size:12px;margin-bottom:10px">En attendant :</p>' : '') +
      '<div style="margin-top:16px">' +
        (opts.reessayer ? '<button class="btn primary block lg" data-re>Réessayer</button>' : '') +
        (opts.repli ? '<button class="btn soft block" style="margin-top:8px" data-repli>' +
          esc(opts.repli.nom) + '</button>' : '') +
        '<button class="btn ghost block" style="margin-top:8px" data-diag>' +
          (cle ? 'Ouvrir les réglages' : 'Voir le diagnostic') + '</button>' +
      '</div></div>',
      { onMount: (sh) => {
        const re = sh.querySelector('[data-re]');
        if (re) re.onclick = () => { closeSheet(); opts.reessayer(); };
        const rp = sh.querySelector('[data-repli]');
        if (rp) rp.onclick = () => { closeSheet(); opts.repli.faire(); };
        sh.querySelector('[data-diag]').onclick = () => {
          closeSheet();
          if (global.App) App.go('#/m/settings/ia');
        };
      } });
  }

  global.UI = {
    $, $$, esc, attr, haptic, toast, annuler, supprimer, echecIA,
    openSheet, closeSheet, backSheet, confirmSheet, promptSheet,
    hint, showHint, hideHint, grandeCarte,
    fmt, day, uid, clamp, debounce, sleep, download, copy,
    ring, sparkline, empty, thinking
  };

  /* Fermetures globales */
  document.addEventListener('click', (e) => {
    const q = e.target.closest('[data-hint]');
    if (q) {
      e.preventDefault(); e.stopPropagation();
      haptic('light');
      showHint(q.dataset.hint, q.dataset.hintT);
      return;
    }
    if (e.target.closest('[data-hint-close]') || e.target.id === 'hintpop') { hideHint(); return; }
    if (e.target.closest('[data-sheet-back]')) { e.preventDefault(); backSheet(); return; }
    if (e.target.closest('[data-sheet-close]')) closeSheet();
  });
  /* Échap : d'abord la précision, puis un cran en arrière, et
     seulement si l'on est déjà au premier écran, on ferme. */
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const p = $('#hintpop');
    if (p && p.classList.contains('on')) { hideHint(); return; }
    const ov = $('#ov');
    if (ov && ov.classList.contains('on') && $('#sheet').classList.contains('a-retour')) {
      backSheet(); return;
    }
    closeSheet();
  });

  /* Le bouton retour du téléphone ferme la pop-up plutôt que de
     quitter la page : c'est ce que tout le monde attend. */
  global.addEventListener('popstate', () => {
    const ov = $('#ov');
    /* C'est le retour que closeSheet a lancé lui-même. Si une
       feuille s'est rouverte entre-temps, elle reprend une entrée. */
    if (retourEnVol) {
      retourEnVol = false;
      if (ov && ov.classList.contains('on') && !etatFeuille()) { try { history.pushState({ sheet: 1 }, ''); } catch (e) {} }
      return;
    }
    if (!ov || !ov.classList.contains('on')) return;
    /* On est revenu sur l'entrée d'une feuille (bouton Suivant du
       navigateur, par exemple) : rien à fermer. */
    if (etatFeuille()) return;
    if ($('#sheet').classList.contains('a-retour')) {
      backSheet();
      /* La feuille reste ouverte : elle reprend une entrée pour le
         prochain retour. */
      try { history.pushState({ sheet: 1 }, ''); } catch (e) {}
    } else closeSheet(true);
  });
})(window);
