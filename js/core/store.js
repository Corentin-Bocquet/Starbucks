/* ============================================================
   EVER : Stockage local d'abord, synchronise ensuite

   Principe : l'application ecrit toujours en local et répond
   immediatement. La synchronisation Supabase se fait en arrière
   plan et n'est jamais bloquante. Sans compte, ou hors ligne,
   tout continue de fonctionner sur l'appareil.

   Modele de données côté client :
     - réglages      -> paires clé/valeur (Store.get / Store.set)
     - collections   -> tableaux d'objets identifies (Store.all / add / put / del)

   Chaque objet porte : id, _at (création), _up (dernière écriture),
   _del (suppression logique, pour que la suppression se propage).
   ============================================================ */
(function (global) {
  'use strict';

  const NS = 'ever.v1.';
  const listeners = new Map();
  let syncTimer = null;
  let syncAt = 0;

  /* ---------- Ce qui ne quitte jamais l'appareil ----------
     Les clés d'API, les caches et les petits souvenirs d'interface
     ne sont ni poussés vers le serveur ni écrasés au retour. Les
     clés qui commencent par `_` (comme `_lastSync`) non plus.
     L'export manuel « Tout exporter » reste complet. */
  const LOCAL_ONLY = new Set([
    'geminiKey', 'geminiProxyUrl', 'tmdbKey', 'googleClientId',
    'aiCache', 'aiJournal', 'aiModels', 'imgQuota', 'googleDayCache',
    'lastTab', 'portraitPhoto'
  ]);
  /* Les caches datés ou recalculables (météo `wx:`, bons plans `bp:`,
     événements `events:`, lieux `actLoc.`, photos `ph.`) restent ici :
     les synchroniser repoussait tout le bloc de réglages au serveur à
     chaque relevé. */
  const LOCAL_PREFIX = ['bq.', 'img.', 'dernier.', 'brief.', 'wx:', 'bp:', 'events:', 'actLoc.', 'ph.'];
  function localOnly(key) {
    const k = String(key || '');
    return k.charAt(0) === '_' || LOCAL_ONLY.has(k) || LOCAL_PREFIX.some((p) => k.indexOf(p) === 0);
  }

  /* ---------- Acces brut ---------- */
  function raw(key, fallback) {
    try {
      const v = localStorage.getItem(NS + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(NS + key, JSON.stringify(value)); return true; }
    catch (e) {
      console.warn('[EVER] écriture locale impossible', key, e);
      if (e && /quota/i.test(e.name || '')) UI.toast("Memoire de l'appareil pleine");
      return false;
    }
  }

  /* Ce qui reste à pousser survit à un rechargement : une
     modification faite hors ligne remonte à la session suivante. */
  let dirty = new Set(raw('_dirty', []));
  function saveDirty() { write('_dirty', Array.from(dirty)); }

  /* ---------- Réglages ---------- */
  function get(key, fallback) { return raw('s.' + key, fallback); }
  function set(key, value) {
    write('s.' + key, value);
    emit('setting:' + key, value);
    if (!localOnly(key)) markDirty('settings');
    return value;
  }

  /* ---------- Collections ---------- */
  function all(name, includeDeleted) {
    const arr = raw('c.' + name, []);
    return includeDeleted ? arr : arr.filter((x) => !x._del);
  }
  function saveAll(name, arr) { write('c.' + name, arr); emit('coll:' + name, arr); markDirty(name); }

  function add(name, obj) {
    const arr = raw('c.' + name, []);
    const now = Date.now();
    const item = Object.assign({}, obj, { id: obj.id || UI.uid(), _at: obj._at || now, _up: now });
    arr.push(item);
    saveAll(name, arr);
    return item;
  }
  function put(name, id, patch) {
    const arr = raw('c.' + name, []);
    const i = arr.findIndex((x) => x.id === id);
    if (i < 0) return null;
    arr[i] = Object.assign({}, arr[i], patch, { id: id, _up: Date.now() });
    saveAll(name, arr);
    return arr[i];
  }
  function del(name, id) {
    const arr = raw('c.' + name, []);
    const i = arr.findIndex((x) => x.id === id);
    if (i < 0) return false;
    arr[i] = Object.assign({}, arr[i], { _del: true, _up: Date.now() });
    saveAll(name, arr);
    return true;
  }
  function find(name, id) { return all(name).find((x) => x.id === id) || null; }
  function upsert(name, obj) { return obj.id && find(name, obj.id) ? put(name, obj.id, obj) : add(name, obj); }

  /* ---------- Favoris (transversaux) ---------- */
  function favKey(type, id) { return type + ':' + id; }
  function favs() { return new Set(get('favs', [])); }
  function isFav(type, id) { return favs().has(favKey(type, id)); }
  function toggleFav(type, id) {
    const s = favs(), k = favKey(type, id);
    const on = !s.has(k);
    on ? s.add(k) : s.delete(k);
    set('favs', Array.from(s));
    emit('favs', s);
    return on;
  }

  /* ---------- Historique transversal ----------
     Les familles bavardes (tirages, aliments, repas, qui doublent
     déjà leur propre collection) ont un plafond : elles ne chassent
     plus du journal les moments qui comptent (tenue, sortie, humeur,
     refus). Les autres familles gardent le plafond général. */
  const PLAFONDS = { 'tirage': 150, 'humeur-tire': 150, 'aliment': 150, 'meal': 150 };
  function log(kind, payload) {
    /* Une fiche ouverte n'est pas un moment vécu : un simple compteur
       local (pour Progression), rien dans le journal synchronisé. */
    if (kind === 'codex-open') {
      const v = raw('s.dernier.codexVus', 0);
      write('s.dernier.codexVus', (typeof v === 'number' ? v : (v && v.n) || 0) + 1);
      return;
    }
    const arr = raw('c.history', []);
    arr.unshift({ id: UI.uid(), kind: kind, at: Date.now(), _at: Date.now(), _up: Date.now(), payload: payload || {} });
    const max = PLAFONDS[kind];
    if (max !== undefined) {
      let n = 0;
      for (let i = 0; i < arr.length; i++) {
        if (arr[i].kind !== kind || arr[i]._del) continue;
        n++;
        if (n > max) { arr.splice(i, 1); i--; }
      }
    }
    if (arr.length > 800) arr.length = 800;
    saveAll('history', arr);
    emit('history', kind);
  }
  function history(kind, limit) {
    const arr = all('history');
    return (kind ? arr.filter((x) => x.kind === kind) : arr).slice(0, limit || 100);
  }

  /* ---------- Événements ---------- */
  function on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    return () => listeners.get(evt).delete(fn);
  }
  function emit(evt, data) {
    const s = listeners.get(evt);
    if (s) s.forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });
    const star = listeners.get('*');
    if (star) star.forEach((fn) => { try { fn(evt, data); } catch (e) {} });
  }

  /* ---------- Synchronisation ---------- */
  function markDirty(name) {
    if (!name || String(name).charAt(0) === '_') return;
    dirty.add(name);
    saveDirty();
    /* Le point de synchro de la barre du haut passe en « creux ». */
    emit('dirty', name);
    if (!global.Cloud || !Cloud.ready()) return;
    /* Le journal (800 entrées) part groupé, 15 s après la dernière
       écriture ; le reste part 1,5 s après. Un envoi emporte tout ce
       qui est en attente, journal compris. */
    const delai = name === 'history' ? 15000 : 1500;
    const echeance = Date.now() + delai;
    if (syncTimer && syncAt && syncAt <= echeance && name === 'history') return;
    clearTimeout(syncTimer);
    syncAt = echeance;
    syncTimer = setTimeout(() => { syncTimer = null; syncAt = 0; push(); }, delai);
  }

  async function push() {
    if (!global.Cloud || !Cloud.ready() || !dirty.size) return;
    const names = Array.from(dirty); dirty = new Set(); saveDirty();
    try {
      for (const n of names) {
        if (n === 'settings') await Cloud.putSettings(exportSettings(true));
        else await Cloud.putCollection(n, all(n, true));
      }
      /* Écrit sans markDirty : sinon chaque push en relançait un
         autre 1,5 s plus tard, indéfiniment. */
      write('s._lastSync', Date.now());
      emit('sync', { ok: true, at: Date.now() });
    } catch (e) {
      names.forEach((n) => dirty.add(n));
      saveDirty();
      emit('sync', { ok: false, error: String(e && e.message || e) });
    }
  }

  async function pull() {
    if (!global.Cloud || !Cloud.ready()) return false;
    try {
      /* Des réglages modifiés ici et pas encore partis seraient
         écrasés par la version du serveur : on pousse d'abord les
         réglages, et seulement eux. Une collection envoyée avant la
         fusion remplacerait la version du serveur et ferait perdre
         ce qu'un autre appareil y a ajouté : elles partent après. */
      if (dirty.has('settings')) {
        try { await Cloud.putSettings(exportSettings(true)); }
        catch (e) { return false; }
        dirty.delete('settings');
        saveDirty();
      }
      const remote = await Cloud.getAll();
      if (!remote) return false;
      /* Ce qui a vraiment changé ici : l'interface ne se redessine
         que si la synchro a apporté du nouveau. */
      const changes = { settings: [], collections: [] };
      const remplacer = (cle, valeur) => {
        if (stable(raw(cle, null)) === stable(valeur)) return false;
        write(cle, valeur);
        return true;
      };
      if (remote.settings) {
        let ancien = false;
        Object.keys(remote.settings).forEach((k) => {
          if (localOnly(k)) { ancien = true; return; }
          if (remplacer('s.' + k, remote.settings[k])) changes.settings.push(k);
        });
        /* Le serveur garde encore des clés d'une version précédente :
           le prochain envoi, filtré, les fera disparaître. */
        if (ancien) dirty.add('settings');
      }
      Object.keys(remote.collections || {}).forEach((name) => {
        if (remplacer('c.' + name, mergeCollections(raw('c.' + name, []), remote.collections[name] || []))) changes.collections.push(name);
      });
      /* Ce qui a été modifié depuis la dernière synchro (hors ligne,
         avant la connexion) repart, fusionné avec le serveur. */
      const depuis = get('_lastSync', 0) || 0;
      COLL_KEYS().forEach((name) => {
        if (raw('c.' + name, []).some((x) => (x._up || 0) > depuis)) dirty.add(name);
      });
      saveDirty();
      changes.changed = changes.settings.length > 0 || changes.collections.length > 0;
      emit('pulled', changes);
      return true;
    } catch (e) {
      console.warn('[EVER] synchronisation descendante impossible', e);
      return false;
    }
  }

  /* JSON à clés triées : le serveur (jsonb) ne rend pas les clés
     dans l'ordre où on les a écrites, ce n'est pas un changement. */
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }

  /* La dernière écriture gagne, par objet. Les suppressions logiques
     se propagent comme n'importé quelle autre modification. */
  function mergeCollections(local, remote) {
    const byId = new Map();
    local.forEach((x) => byId.set(x.id, x));
    remote.forEach((r) => {
      const l = byId.get(r.id);
      if (!l || (r._up || 0) > (l._up || 0)) byId.set(r.id, r);
    });
    return Array.from(byId.values());
  }

  /* ---------- Export / import / effacement ---------- */
  const SETTING_KEYS = () => Object.keys(localStorage).filter((k) => k.indexOf(NS + 's.') === 0).map((k) => k.slice((NS + 's.').length));
  const COLL_KEYS = () => Object.keys(localStorage).filter((k) => k.indexOf(NS + 'c.') === 0).map((k) => k.slice((NS + 'c.').length));

  /* `pourSynchro` : sans les clés qui restent sur l'appareil. */
  function exportSettings(pourSynchro) {
    const o = {};
    SETTING_KEYS().forEach((k) => { if (!pourSynchro || !localOnly(k)) o[k] = get(k); });
    return o;
  }
  function exportAll() {
    const o = { version: 1, exportedAt: new Date().toISOString(), settings: exportSettings(), collections: {} };
    COLL_KEYS().forEach((k) => { o.collections[k] = all(k, true); });
    return o;
  }
  function importAll(obj) {
    if (!obj || typeof obj !== 'object') throw new Error('Fichier illisible');
    Object.keys(obj.settings || {}).forEach((k) => write('s.' + k, obj.settings[k]));
    Object.keys(obj.collections || {}).forEach((k) => write('c.' + k, mergeCollections(raw('c.' + k, []), obj.collections[k] || [])));
    emit('imported', true);
  }
  function wipe(scope) {
    const keys = Object.keys(localStorage).filter((k) => k.indexOf(NS) === 0);
    keys.forEach((k) => {
      const short = k.slice(NS.length);
      if (scope === 'all') localStorage.removeItem(k);
      else if (scope === 'collections' && short.indexOf('c.') === 0) localStorage.removeItem(k);
      else if (scope === 'settings' && short.indexOf('s.') === 0) localStorage.removeItem(k);
    });
    emit('wiped', scope);
  }

  /* ---------- Purge des caches datés ----------
     `purger('bp:', 14)` retire les réglages dont la clé commence par
     le préfixe et porte une date (AAAA-MM-JJ) de plus de `jours`.
     Une clé sans date n'est jamais touchée. Rend le nombre retiré. */
  function purger(prefixe, jours) {
    const limite = new Date();
    limite.setHours(0, 0, 0, 0);
    limite.setDate(limite.getDate() - (jours == null ? 14 : jours));
    let n = 0, synchro = false;
    SETTING_KEYS().forEach((k) => {
      if (k.indexOf(prefixe) !== 0) return;
      const m = k.match(/(\d{4})-(\d{2})-(\d{2})/);
      if (!m) return;
      const d = new Date(+m[1], +m[2] - 1, +m[3]);
      if (isNaN(d) || d >= limite) return;
      try { localStorage.removeItem(NS + 's.' + k); n++; if (!localOnly(k)) synchro = true; } catch (e) {}
    });
    /* Une clé synchronisée retirée doit aussi disparaître du serveur. */
    if (synchro) markDirty('settings');
    return n;
  }

  function usage() {
    let bytes = 0;
    Object.keys(localStorage).forEach((k) => { if (k.indexOf(NS) === 0) bytes += (localStorage.getItem(k) || '').length + k.length; });
    return bytes;
  }

  global.Store = {
    get, set, all, add, put, del, find, upsert, saveAll,
    favs, isFav, toggleFav, favKey,
    log, history,
    on, emit,
    push, pull, markDirty, localOnly,
    pending: () => dirty.size,
    exportAll, importAll, wipe, usage, purger,
    NS: NS
  };
})(window);
