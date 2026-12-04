/* ============================================================
   EVER : le bilan santé et nutrition

   Une fonction pure, sans accès au stockage ni à la page : on lui
   donne les journées, les repas, le moral et les objectifs, elle
   rend un feu, une phrase et au plus trois lignes vérifiables.

   Ce qu'elle cherche d'abord, ce sont les signaux qui méritent
   qu'on s'y arrête (tension, cœur, oxygène, perte de poids, moral),
   puis les habitudes qui pèsent (sommeil, effort, assiette, alcool).
   Le reste se tait : une règle sans données ne produit rien, ni
   zéro, ni « pas de données ».

   Jamais de diagnostic. Deux niveaux seulement :
     - « à surveiller » : on regarde de plus près ;
     - « à montrer à un médecin » : un repère grand public est
       franchi, un professionnel saura dire ce qu'il en est.

   Entrée :
     healthDays  [{ day: 'AAAA-MM-JJ', steps, sleep (min), hrRest,
                    hrv, resp, spo2, bpSys, bpDia, weight, exercise,
                    alcool, humeur, stress }]
     meals       [{ day, kcal, prot, fiber, sugar, sodium, verres }]
     mood        { saisieRecente: bool, joursSansLien: n | null }
     goals       { steps, sleep, kcal, prot, fiber, sugar, sodium }
     options     workouts [{ start (ms), minutes }],
                 seances  [{ day, minutes, type }],
                 today    'AAAA-MM-JJ' (par défaut : aujourd'hui)

   Sortie :
     { niveau: 'ok' | 'surveiller' | 'medecin', titre, lignes (3 max),
       autres (les lignes au-delà de 3), ok, nJours, vide,
       nutrition: { jour, semaine } }

   Chaque ligne : { id, domaine, titre, niveau, valeur, repere,
   texte, conseil }. La valeur et le repère se vérifient d'un coup
   d'œil ; le texte dit d'où vient le chiffre.

   Utilisable dans le navigateur (global Bilan) et dans node
   (module.exports), pour les tests.
   ============================================================ */
(function (global) {
  'use strict';

  /* ---------- Petits outils de dates, sans fuseau ---------- */
  function cleDuJour(d) {
    const x = d || new Date();
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  }
  function ajouteJours(cle, n) {
    const p = String(cle).split('-').map(Number);
    const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
    return d.toISOString().slice(0, 10);
  }
  function ecartJours(a, b) {
    const pa = String(a).split('-').map(Number), pb = String(b).split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400e3);
  }

  const num = (v) => (v == null || v === '' || !isFinite(Number(v))) ? null : Number(v);
  const moy = (l) => l.length ? l.reduce((a, b) => a + b, 0) / l.length : null;
  const virgule = (v, n) => Number(v).toFixed(n == null ? 1 : n).replace('.', ',');
  const entier = (v) => {
    const s = String(Math.round(v));
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  };
  function duree(min) {
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h + ' h' + (m ? ' ' + String(m).padStart(2, '0') : '');
  }

  /* Les valeurs d'une mesure sur une fenêtre de jours. */
  function valeurs(jours, cle) {
    const out = [];
    jours.forEach((d) => { const v = num(d[cle]); if (v != null) out.push(v); });
    return out;
  }

  /* L'ordre dans lequel on lit : ce qui peut cacher un souci de
     santé avant les habitudes. */
  const PRIORITE = ['tension', 'coeur', 'o2', 'poids', 'moral', 'recup', 'sommeil', 'stress', 'kcal',
    'alcool', 'prot', 'sodium', 'sucres', 'fibres', 'effort', 'pas', 'lien'];
  const RANG = { medecin: 0, surveiller: 1 };

  /* ============================================================
     La fonction
     ============================================================ */
  function calculer(entree) {
    const e = entree || {};
    const today = e.today || cleDuJour();
    const g = Object.assign({ steps: 10000, sleep: 450, kcal: 2400, prot: 150, fiber: 30, sugar: 60, sodium: 2300 }, e.goals || {});
    const mood = e.mood || {};

    /* Les journées, rangées par date, la dernière saisie gagnant. */
    const parJour = {};
    (e.healthDays || []).forEach((d) => {
      if (!d || !d.day || d._del) return;
      parJour[d.day] = Object.assign(parJour[d.day] || {}, d);
    });
    const fenetre = (n) => {
      const out = [];
      for (let i = n - 1; i >= 0; i--) {
        const k = ajouteJours(today, -i);
        out.push(parJour[k] || { day: k });
      }
      return out;
    };
    const j7 = fenetre(7), j14 = fenetre(14), j28 = fenetre(28), j31 = fenetre(31);

    const lignes = [], ok = [];
    const signal = (l) => lignes.push(l);
    const bien = (id, titre, valeur, domaine) => ok.push({ id, titre, valeur, domaine: domaine || 'sante' });

    /* ---------- Tension artérielle (14 jours) ----------
       Repères grand public : 140/90 et plus, à montrer à un
       médecin ; 130/85 et plus, à surveiller. */
    const sys = valeurs(j14, 'bpSys'), dia = valeurs(j14, 'bpDia');
    if (sys.length || dia.length) {
      const ms = sys.length ? Math.round(moy(sys)) : null, md = dia.length ? Math.round(moy(dia)) : null;
      const n = Math.max(sys.length, dia.length);
      const valeur = (ms != null ? ms : '?') + '/' + (md != null ? md : '?') + ' mmHg';
      const haute = (ms != null && ms >= 140) || (md != null && md >= 90);
      const limite = (ms != null && ms >= 130) || (md != null && md >= 85);
      const texte = (n > 1 ? 'Moyenne de ' + n + ' mesures' : 'Une seule mesure') + ' sur 14 jours.';
      if (haute) {
        signal({ id: 'tension', domaine: 'sante', titre: 'Tension', niveau: 'medecin', valeur, repere: 'repère : sous 140/90',
          texte, conseil: 'Mesure-la au calme, assis, matin et soir pendant 3 jours, puis montre les chiffres à un médecin.' });
      } else if (limite) {
        signal({ id: 'tension', domaine: 'sante', titre: 'Tension', niveau: 'surveiller', valeur, repere: 'repère : sous 130/85',
          texte, conseil: 'Moins de sel et d\'alcool, et une nouvelle mesure au calme dans quelques jours.' });
      } else bien('tension', 'Tension', valeur);
    }

    /* ---------- Cœur au repos (7 jours) ---------- */
    const hr7 = valeurs(j7, 'hrRest');
    if (hr7.length >= 2) {
      const m = Math.round(moy(hr7));
      const valeur = m + ' bpm';
      const texte = 'Moyenne au repos sur ' + hr7.length + ' jours.';
      if (m > 100) {
        signal({ id: 'coeur', domaine: 'sante', titre: 'Cœur au repos', niveau: 'medecin', valeur, repere: 'repère : 50 à 100',
          texte, conseil: 'Un cœur au repos au-dessus de 100 mérite d\'être montré à un médecin.' });
      } else if (m < 40) {
        signal({ id: 'coeur', domaine: 'sante', titre: 'Cœur au repos', niveau: 'surveiller', valeur, repere: 'repère : 40 à 100',
          texte: texte + ' Fréquent chez les sportifs très entraînés.',
          conseil: 'En cas de malaise, de vertige ou d\'essoufflement, montre-le à un médecin.' });
      } else bien('coeur', 'Cœur au repos', valeur);
    }

    /* ---------- Le trio de la récupération ----------
       Cœur plus rapide que d'habitude, variabilité en baisse,
       respiration plus rapide : un signe seul ne dit rien, deux
       ensemble signalent souvent fatigue, stress ou infection qui
       commence. On compare la semaine à ses propres 3 semaines
       d'avant. */
    const ref = j28.slice(0, 21);
    const ecartsRecup = [];
    const hrRef = valeurs(ref, 'hrRest');
    if (hr7.length >= 3 && hrRef.length >= 5 && moy(hr7) - moy(hrRef) >= 5) ecartsRecup.push('cœur +' + Math.round(moy(hr7) - moy(hrRef)) + ' bpm');
    const v7 = valeurs(j7, 'hrv'), vRef = valeurs(ref, 'hrv');
    if (v7.length >= 3 && vRef.length >= 5 && moy(vRef) > 0 && (moy(v7) - moy(vRef)) / moy(vRef) <= -0.15) {
      ecartsRecup.push('variabilité ' + Math.round((moy(v7) - moy(vRef)) / moy(vRef) * 100) + ' %');
    }
    const r7 = valeurs(j7, 'resp'), rRef = valeurs(ref, 'resp');
    if (r7.length >= 3 && rRef.length >= 5 && moy(r7) - moy(rRef) >= 2) ecartsRecup.push('respiration +' + Math.round(moy(r7) - moy(rRef)) + '/min');
    if (ecartsRecup.length >= 2) {
      signal({ id: 'recup', domaine: 'sante', titre: 'Récupération', niveau: 'surveiller', valeur: ecartsRecup.join(', '),
        repere: 'par rapport à tes 3 semaines d\'avant',
        texte: 'Deux signes ensemble : souvent fatigue, stress ou un rhume qui arrive.',
        conseil: 'Journée légère, pas d\'alcool, une vraie nuit. Si de la fièvre s\'ajoute, demande un avis médical.' });
    }

    /* ---------- Oxygène du sang (7 jours) ---------- */
    const o2 = valeurs(j7, 'spo2').map((v) => v <= 1 ? v * 100 : v);
    if (o2.length >= 2) {
      const m = Math.round(moy(o2));
      const texte = 'Moyenne sur ' + o2.length + ' jours, mesurée par la montre.';
      if (m < 92) {
        signal({ id: 'o2', domaine: 'sante', titre: 'Oxygène du sang', niveau: 'medecin', valeur: m + ' %', repere: 'repère : 95 % et plus',
          texte, conseil: 'Vérifie que la montre est bien serrée ; si ça reste sous 92 %, montre-le à un médecin.' });
      } else if (m < 94) {
        signal({ id: 'o2', domaine: 'sante', titre: 'Oxygène du sang', niveau: 'surveiller', valeur: m + ' %', repere: 'repère : 95 % et plus',
          texte, conseil: 'Serre la montre la nuit et regarde si ça remonte.' });
      } else bien('o2', 'Oxygène du sang', m + ' %');
    }

    /* ---------- Poids : perte de plus de 5 % en 30 jours ---------- */
    const pesees = j31.filter((d) => num(d.weight) != null);
    if (pesees.length >= 2 && ecartJours(pesees[0].day, pesees[pesees.length - 1].day) >= 14) {
      const p0 = num(pesees[0].weight), p1 = num(pesees[pesees.length - 1].weight);
      const pct = (p1 - p0) / p0 * 100;
      const valeur = (pct > 0 ? '+' : '') + virgule(pct) + ' %';
      if (pct <= -5) {
        signal({ id: 'poids', domaine: 'sante', titre: 'Perte de poids', niveau: 'surveiller', valeur,
          repere: 'repère : moins de 5 % en un mois',
          texte: 'De ' + virgule(p0) + ' à ' + virgule(p1) + ' kg en ' + ecartJours(pesees[0].day, pesees[pesees.length - 1].day) + ' jours.',
          conseil: 'Si cette perte n\'est pas voulue, montre-la à un médecin.' });
      } else if (Math.abs(pct) < 5) bien('poids', 'Poids', valeur + ' sur un mois');
    }

    /* ---------- Moral et stress (saisis sur 10) ---------- */
    const hum14 = valeurs(j14, 'humeur'), hum7 = valeurs(j7, 'humeur');
    if (hum14.length >= 5 && moy(hum14) <= 3) {
      signal({ id: 'moral', domaine: 'moral', titre: 'Moral', niveau: 'medecin', valeur: virgule(moy(hum14)) + ' sur 10',
        repere: 'sur 14 jours', texte: 'Moyenne de ' + hum14.length + ' saisies : bas depuis deux semaines.',
        conseil: 'Un moral bas qui dure mérite d\'en parler à un médecin ou à un proche de confiance.' });
    } else if (hum7.length >= 3 && moy(hum7) <= 4) {
      signal({ id: 'moral', domaine: 'moral', titre: 'Moral', niveau: 'surveiller', valeur: virgule(moy(hum7)) + ' sur 10',
        repere: 'repère : 5 et plus', texte: 'Moyenne de ' + hum7.length + ' saisies cette semaine.',
        conseil: 'Une sortie avec quelqu\'un, un peu de lumière du jour. Si ça dure deux semaines, parles-en.' });
    } else if (hum7.length >= 3) bien('moral', 'Moral', virgule(moy(hum7)) + ' sur 10', 'moral');

    const st7 = valeurs(j7, 'stress');
    if (st7.length >= 3) {
      if (moy(st7) >= 7) {
        signal({ id: 'stress', domaine: 'moral', titre: 'Stress', niveau: 'surveiller', valeur: virgule(moy(st7)) + ' sur 10',
          repere: 'repère : sous 7', texte: 'Moyenne de ' + st7.length + ' saisies cette semaine.',
          conseil: 'Dix minutes de marche sans téléphone, et un coucher à heure fixe.' });
      } else bien('stress', 'Stress', virgule(moy(st7)) + ' sur 10', 'moral');
    }

    /* ---------- Sommeil (7 nuits) ---------- */
    const sl = valeurs(j7, 'sleep');
    if (sl.length >= 3) {
      const m = moy(sl);
      if (m < 360) {
        signal({ id: 'sommeil', domaine: 'sante', titre: 'Sommeil', niveau: 'surveiller', valeur: duree(m) + ' par nuit',
          repere: 'repère : 7 à 9 h', texte: 'Moyenne de ' + sl.length + ' nuits.',
          conseil: 'Couche-toi 30 minutes plus tôt ce soir, téléphone hors de la chambre.' });
      } else if (m >= 420) bien('sommeil', 'Sommeil', duree(m) + ' par nuit');
    }

    /* ---------- Effort : seulement si on le connaît ----------
       Sans minutes d'exercice mesurées ni séance notée, on ne sait
       rien de l'effort : pas de fausse alerte « 0 minute ». Une
       course vue par la montre et saisie dans l'appli ne compte
       qu'une fois : on garde le plus grand des deux par jour. */
    const debut7 = ajouteJours(today, -6);
    const montreParJour = {}, appliParJour = {};
    (e.workouts || []).forEach((w) => {
      if (!w || !w.start) return;
      const k = cleDuJour(new Date(w.start));
      if (k < debut7 || k > today) return;
      montreParJour[k] = (montreParJour[k] || 0) + (num(w.minutes) || 0);
    });
    (e.seances || []).forEach((s) => {
      if (!s || !s.day || s.day < debut7 || s.day > today) return;
      appliParJour[s.day] = (appliParJour[s.day] || 0) + (num(s.minutes) || 0);
    });
    const exConnu = valeurs(j7, 'exercise').length >= 3 || Object.keys(montreParJour).length || Object.keys(appliParJour).length;
    if (exConnu) {
      let ex = 0;
      j7.forEach((d) => {
        const montre = Math.max(num(d.exercise) || 0, montreParJour[d.day] || 0);
        ex += Math.max(montre, appliParJour[d.day] || 0);
      });
      if (ex < 75) {
        signal({ id: 'effort', domaine: 'sante', titre: 'Effort', niveau: 'surveiller', valeur: Math.round(ex) + ' min sur 7 jours',
          repere: 'repère : 150 min par semaine', texte: 'Montre et séances notées, sans compter deux fois.',
          conseil: 'Deux marches rapides de 30 minutes cette semaine suffisent à remonter.' });
      } else if (ex >= 150) bien('effort', 'Effort', Math.round(ex) + ' min sur 7 jours');
    }

    /* ---------- Pas (7 jours) ---------- */
    const pas = valeurs(j7, 'steps');
    if (pas.length >= 3) {
      const m = moy(pas);
      if (m < 5000) {
        signal({ id: 'pas', domaine: 'sante', titre: 'Pas', niveau: 'surveiller', valeur: entier(m) + ' par jour',
          repere: 'repère : 7 000 et plus', texte: 'Moyenne de ' + pas.length + ' jours.',
          conseil: 'Une marche de 15 minutes après le déjeuner.' });
      } else if (m >= Math.min(7000, g.steps)) bien('pas', 'Pas', entier(m) + ' par jour');
    }

    /* ---------- Alcool (7 jours) ----------
       Repère de Santé publique France : 10 verres par semaine au
       maximum, pas plus de 2 par jour. */
    /* Les cocktails notés « J'ai bu ça » portent leurs verres
       (`meals[].verres`, 10 g d'alcool pur chacun). Pour un jour, on
       prend le plus grand de la saisie et du journal, jamais la somme :
       c'est souvent le même verre noté deux fois. */
    const verresJournal = {};
    (e.meals || []).forEach((m) => {
      if (!m || !m.day || m._del) return;
      const v = num(m.verres);
      if (v) verresJournal[m.day] = (verresJournal[m.day] || 0) + v;
    });
    const alc = [];
    let duJournal = false;
    j7.forEach((d) => {
      const saisi = num(d.alcool), jr = verresJournal[d.day] || 0;
      if (saisi == null && !jr) return;
      if (jr > (saisi || 0)) duJournal = true;
      alc.push(Math.max(saisi || 0, jr));
    });
    if (alc.length) {
      const tot = alc.reduce((a, b) => a + b, 0), maxi = Math.max.apply(null, alc);
      const nv = (v) => (Math.round(v * 10) % 10 ? virgule(Math.round(v * 10) / 10) : entier(v)) + ' verre' + (v >= 2 ? 's' : '');
      const source = duJournal ? 'Verres notés et cocktails de ton journal.' : 'Total des verres notés.';
      if (tot > 10 || maxi > 4) {
        signal({ id: 'alcool', domaine: 'sante', titre: 'Alcool', niveau: 'surveiller',
          valeur: nv(tot) + ' sur 7 jours',
          repere: 'repère : 10 par semaine, 2 par jour', texte: maxi > 4 ? 'Dont ' + nv(maxi) + ' en une journée.' : source,
          conseil: 'Deux jours sans alcool cette semaine.' });
      } else bien('alcool', 'Alcool', nv(tot) + ' sur 7 jours');
    }

    /* ---------- Lien social ----------
       Seulement si quelque chose a été noté cette semaine (humeur,
       activité) : sinon le compteur grimpe tout seul alors qu'on a
       peut-être vu du monde tous les jours. */
    const seul = num(mood.joursSansLien);
    if (mood.saisieRecente && seul != null) {
      if (seul >= 5) {
        signal({ id: 'lien', domaine: 'moral', titre: 'Voir du monde', niveau: 'surveiller', valeur: seul + ' jours sans',
          repere: 'repère : moins de 4 jours', texte: 'D\'après tes humeurs et sorties notées.',
          conseil: 'Propose un café ou un repas à quelqu\'un aujourd\'hui.' });
      } else if (seul <= 2) bien('lien', 'Voir du monde', seul === 0 ? 'aujourd\'hui' : 'il y a ' + seul + ' j', 'moral');
    }

    /* ---------- Nutrition ---------- */
    const nutrition = nutritionDe(e.meals || [], g, today, j31);
    nutrition.semaine.lignes.forEach(signal);
    nutrition.semaine.ok.forEach((x) => ok.push(x));

    /* ---------- Le tri, le feu, la phrase ---------- */
    lignes.sort((a, b) => (RANG[a.niveau] - RANG[b.niveau]) || (PRIORITE.indexOf(a.id) - PRIORITE.indexOf(b.id)));
    const niveau = lignes.some((l) => l.niveau === 'medecin') ? 'medecin' : lignes.length ? 'surveiller' : 'ok';

    /* Les journées qui ont servi : une mesure santé sur 31 jours
       ou un repas sur 7. */
    const jours = new Set();
    j31.forEach((d) => { if (Object.keys(d).some((k) => k !== 'day' && k !== 'id' && k.charAt(0) !== '_' && num(d[k]) != null)) jours.add(d.day); });
    nutrition.semaine.jours.forEach((k) => jours.add(k));
    const nJours = jours.size;
    const vide = !lignes.length && !ok.length;

    return {
      niveau, titre: phrase(niveau, lignes, ok, vide),
      lignes: lignes.slice(0, 3), autres: lignes.slice(3), ok,
      nJours, vide,
      nutrition: { jour: nutrition.jour, semaine: { nJours: nutrition.semaine.nJours, lignes: nutrition.semaine.lignes, ok: nutrition.semaine.ok } }
    };
  }

  /* Une phrase qu'on lit en une seconde. */
  function phrase(niveau, lignes, ok, vide) {
    if (vide) return 'Pas encore assez de données pour un bilan.';
    const noms = lignes.map((l) => l.titre.toLowerCase());
    const liste = (l) => l.length > 1 ? l.slice(0, -1).join(', ') + ' et ' + l[l.length - 1] : l[0];
    if (niveau === 'medecin') {
      const med = lignes.filter((l) => l.niveau === 'medecin').map((l) => l.titre.toLowerCase());
      const aSurv = lignes.filter((l) => l.niveau === 'surveiller').map((l) => l.titre.toLowerCase());
      return 'À montrer à un médecin : ' + liste(med) + (aSurv.length ? ' ; ' + liste(aSurv.slice(0, 1)) + ' à surveiller' : '') + '.';
    }
    if (niveau === 'surveiller') {
      const l = noms.slice(0, 2);
      const debut = liste(l);
      return debut.charAt(0).toUpperCase() + debut.slice(1) + ' à surveiller' + (ok.length ? ', le reste va bien.' : '.');
    }
    return ok.length >= 4 ? 'Rien à signaler, tout va bien.' : 'Rien à signaler sur ce qui est mesuré.';
  }

  /* ============================================================
     La nutrition : la journée et la semaine
     ============================================================ */
  function nutritionDe(meals, g, today, j31) {
    const parJour = {};
    meals.forEach((m) => {
      if (!m || !m.day || m._del) return;
      const t = parJour[m.day] || (parJour[m.day] = { kcal: 0, prot: 0, fiber: 0, sugar: 0, sodium: 0, n: 0,
        avecFibres: false, avecSucres: false, avecSodium: false });
      t.kcal += num(m.kcal) || 0; t.prot += num(m.prot) || 0;
      t.fiber += num(m.fiber) || 0; t.sugar += num(m.sugar) || 0; t.sodium += num(m.sodium) || 0;
      if (num(m.fiber) != null) t.avecFibres = true;
      if (num(m.sugar) != null && num(m.sugar) > 0) t.avecSucres = true;
      if (num(m.sodium) != null && num(m.sodium) > 0) t.avecSodium = true;
      t.n++;
    });

    /* Le jour : de quoi dire en une ligne où on en est. */
    const tj = parJour[today] || null;
    const jour = tj ? {
      day: today, n: tj.n, kcal: Math.round(tj.kcal), prot: Math.round(tj.prot),
      pctKcal: g.kcal ? Math.round(tj.kcal / g.kcal * 100) : null,
      pctProt: g.prot ? Math.round(tj.prot / g.prot * 100) : null,
      remarques: [].concat(
        tj.avecSodium && tj.sodium > g.sodium ? ['sodium élevé (' + entier(tj.sodium) + ' mg)'] : [],
        tj.avecSucres && tj.sugar > g.sugar ? ['sucres élevés (' + entier(tj.sugar) + ' g)'] : []
      )
    } : { day: today, n: 0, remarques: [] };

    /* La semaine : les jours notés sur 7, aujourd'hui compris
       seulement s'il est déjà bien rempli (un jour entamé tirerait
       les moyennes vers le bas). */
    const jours = [];
    for (let i = 6; i >= 0; i--) {
      const k = ajouteJours(today, -i);
      const t = parJour[k];
      if (!t || !t.kcal) continue;
      if (i === 0 && g.kcal && t.kcal < g.kcal * 0.6) continue;
      jours.push(k);
    }
    const lignes = [], ok = [];
    const semaine = { nJours: jours.length, lignes, ok, jours };
    if (jours.length < 3) return { jour, semaine };

    const T = jours.map((k) => parJour[k]);
    const m = (cle) => moy(T.map((t) => t[cle]));
    const texte = 'Moyenne de ' + jours.length + ' jours notés sur 7.';

    /* Trop peu de calories : soit on mange trop peu, soit on oublie
       de tout noter. Les deux valent d'être dits. */
    if (g.kcal && m('kcal') < g.kcal * 0.6) {
      lignes.push({ id: 'kcal', domaine: 'nutrition', titre: 'Calories', niveau: 'surveiller',
        valeur: entier(m('kcal')) + ' kcal par jour', repere: 'objectif : ' + entier(g.kcal),
        texte: texte + ' Moins de 60 % de ton objectif.',
        conseil: 'Vérifie que tout est noté ; sinon, ajoute une vraie collation.' });
    }

    /* Protéines par kilo : il faut un poids récent. */
    const pesees = j31.filter((d) => num(d.weight) != null);
    const poids = pesees.length ? num(pesees[pesees.length - 1].weight) : null;
    if (poids) {
      const gk = m('prot') / poids;
      if (gk < 0.8) {
        lignes.push({ id: 'prot', domaine: 'nutrition', titre: 'Protéines', niveau: 'surveiller',
          valeur: virgule(gk) + ' g par kilo', repere: 'repère : 0,8 g/kg au minimum', texte,
          conseil: 'Ajoute deux œufs ou un yaourt grec par jour.' });
      } else if (gk >= 1.2) ok.push({ id: 'prot', titre: 'Protéines', valeur: virgule(gk) + ' g par kilo', domaine: 'nutrition' });
    }

    if (T.some((t) => t.avecSodium)) {
      const s = moy(T.filter((t) => t.avecSodium).map((t) => t.sodium));
      if (s > g.sodium) {
        lignes.push({ id: 'sodium', domaine: 'nutrition', titre: 'Sel', niveau: 'surveiller',
          valeur: entier(s) + ' mg de sodium', repere: 'repère : ' + entier(g.sodium) + ' mg', texte,
          conseil: 'Moins de plats préparés, de charcuterie et de fromage cette semaine.' });
      } else ok.push({ id: 'sodium', titre: 'Sel', valeur: entier(s) + ' mg de sodium', domaine: 'nutrition' });
    }

    if (T.some((t) => t.avecSucres)) {
      const s = moy(T.filter((t) => t.avecSucres).map((t) => t.sugar));
      if (s > g.sugar) {
        lignes.push({ id: 'sucres', domaine: 'nutrition', titre: 'Sucres', niveau: 'surveiller',
          valeur: entier(s) + ' g par jour', repere: 'repère : ' + entier(g.sugar) + ' g', texte,
          conseil: 'Remplace une boisson sucrée ou un dessert par un fruit.' });
      } else ok.push({ id: 'sucres', titre: 'Sucres', valeur: entier(s) + ' g par jour', domaine: 'nutrition' });
    }

    if (T.some((t) => t.avecFibres)) {
      const f = moy(T.filter((t) => t.avecFibres).map((t) => t.fiber));
      if (f < 20) {
        lignes.push({ id: 'fibres', domaine: 'nutrition', titre: 'Fibres', niveau: 'surveiller',
          valeur: entier(f) + ' g par jour', repere: 'repère : 25 à 30 g', texte,
          conseil: 'Des légumineuses, un fruit et du pain complet chaque jour.' });
      } else if (f >= 25) ok.push({ id: 'fibres', titre: 'Fibres', valeur: entier(f) + ' g par jour', domaine: 'nutrition' });
    }
    return { jour, semaine };
  }

  const Bilan = { calculer, _outils: { ajouteJours, ecartJours, cleDuJour } };
  if (typeof module !== 'undefined' && module.exports) module.exports = Bilan;
  if (global) global.Bilan = Bilan;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
