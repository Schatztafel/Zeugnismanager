/*
 * Zeugnis-Manager – Datenspeicher für die Browser-Version
 *
 * Ersetzt den bisherigen Electron-Unterbau (main.js + preload.js).
 * Stellt window.electronAPI mit denselben Funktionsnamen und Rückgabewerten
 * bereit, damit renderer.js (inkl. Zeugnis-PDF und Verbalzeugnis) unverändert
 * weiterläuft.
 *
 * Datenschutz: Alle Daten bleiben auf diesem Gerät (IndexedDB des Browsers).
 * Es werden keine Daten an einen Server gesendet. Sicherungen und Übergaben
 * werden mit AES-256-GCM verschlüsselt (Schlüssel aus Passwort, PBKDF2).
 */
(function () {
  'use strict';

  const IDB_NAME = 'zeugnis-manager';
  const IDB_STORE = 'daten';
  const LS_PREFIX = 'zeugnis-manager:';
  const COLLECTIONS = ['users', 'classes', 'students', 'subjects', 'grades', 'manual_grades',
    'grades_archive', 'remarks_archive', 'verbal_assessments'];
  const BACKUP_FORMAT = 'zeugnis-manager-sicherung';
  const PBKDF2_ITERATIONS = 600000;

  let backend = 'memory';      // 'indexeddb' | 'localstorage' | 'memory'
  let idb = null;
  let db = null;               // gesamte Datenbank im Arbeitsspeicher
  let settings = {};           // entspricht electron-store
  let meta = {};               // letzte Sicherung, letzte Änderung …
  let writeChain = Promise.resolve();
  let lastId = 0;
  let persisted = false;
  let loadedRev = 0;                 // Änderungszähler: erkennt Änderungen aus einem anderen Fenster
  let blockedByOtherWindow = false;  // App ist bereits in einem anderen Fenster/Tab geöffnet
  let conflictShown = false;

  function ConflictError() {
    const e = new Error('Die Daten wurden inzwischen in einem anderen Fenster geändert.');
    e.conflict = true;
    return e;
  }

  // ---------- Hilfsfunktionen ----------
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  const nowIso = () => new Date().toISOString();

  function emptyDb() {
    const d = {};
    COLLECTIONS.forEach(c => { d[c] = []; });
    return d;
  }

  function normalize(d) {
    const out = (d && typeof d === 'object') ? d : {};
    COLLECTIONS.forEach(c => { if (!Array.isArray(out[c])) out[c] = []; });
    return out;
  }

  function computeLastId() {
    let max = 0;
    COLLECTIONS.forEach(c => db[c].forEach(x => {
      if (Number.isInteger(x.id) && x.id > max) max = x.id;
    }));
    lastId = max;
  }

  // Eindeutige Zahlen-IDs (Date.now() allein kann bei schnellen Aufrufen doppelt vergeben werden)
  function newId() {
    let id = Date.now();
    if (id <= lastId) id = lastId + 1;
    lastId = id;
    return id;
  }

  function matches(item, criteria) {
    if (typeof criteria === 'function') return criteria(item);
    return Object.keys(criteria).every(k => item[k] === criteria[k]);
  }
  const where = (name, criteria) => db[name].filter(x => matches(x, criteria));
  const findOne = (name, criteria) => db[name].find(x => matches(x, criteria));
  function removeWhere(name, criteria) {
    db[name] = db[name].filter(x => !matches(x, criteria));
  }

  function byName(a, b, keys) {
    for (const k of keys) {
      const r = String(a[k] || '').localeCompare(String(b[k] || ''), 'de', { sensitivity: 'base' });
      if (r !== 0) return r;
    }
    return 0;
  }

  // ---------- Speicher (IndexedDB, Rückfall: localStorage) ----------
  function openIDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB nicht verfügbar'));
      let req;
      try { req = indexedDB.open(IDB_NAME, 1); } catch (e) { return reject(e); }
      req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB-Fehler'));
      req.onblocked = () => reject(new Error('IndexedDB blockiert'));
    });
  }

  function idbGet(key) {
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const r = tx.objectStore(IDB_STORE).get(key);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  function idbPut(entries) {
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      Object.keys(entries).forEach(k => store.put(entries[k], k));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Speichern fehlgeschlagen'));
      tx.onabort = () => reject(tx.error || new Error('Speichern abgebrochen (Speicher voll?)'));
    });
  }

  function attachIdbHandlers(conn) {
    conn.onclose = () => { idb = null; };
    conn.onversionchange = () => { try { conn.close(); } catch (e) { /* */ } idb = null; };
  }

  async function ensureIdb() {
    if (!idb) { idb = await openIDB(); attachIdbHandlers(idb); }
    return idb;
  }

  // Nur EIN Fenster/Tab darf gleichzeitig arbeiten – sonst überschreiben sie sich gegenseitig.
  async function acquireWindowLock() {
    if (!navigator.locks || typeof navigator.locks.request !== 'function') return;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    // bis zu 3 Sekunden warten (beim Neuladen gibt das alte Fenster die Sperre erst kurz danach frei)
    const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
    const got = await new Promise(resolve => {
      const opts = controller ? { signal: controller.signal } : { ifAvailable: true };
      navigator.locks.request('zeugnis-manager-fenster', opts, lock => {
        if (!lock) { resolve(false); return undefined; }
        resolve(true);
        return new Promise(() => {}); // Sperre halten, solange die Seite offen ist
      }).catch(() => resolve(false));
    });
    if (timer) clearTimeout(timer);
    if (!got) { blockedByOtherWindow = true; showBlockedNotice(); }
  }

  function showBlockedNotice() {
    const show = () => {
      if (document.getElementById('zm-blocked')) return;
      const d = document.createElement('div');
      d.id = 'zm-blocked';
      d.setAttribute('role', 'alertdialog');
      d.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#f8fafc;display:flex;align-items:center;justify-content:center;padding:24px;' +
        'font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#1e293b;';
      d.innerHTML = '<div style="max-width:520px;background:#fff;border-radius:14px;padding:28px;box-shadow:0 10px 30px rgba(0,0,0,.12);">' +
        '<div style="font-size:2rem;">🪟</div><h2 style="margin:8px 0;">Bereits in einem anderen Fenster geöffnet</h2>' +
        '<p>Der Zeugnis-Manager ist schon in einem anderen Fenster oder Tab geöffnet. Damit sich die beiden nicht gegenseitig ' +
        'Daten überschreiben, kann immer nur ein Fenster arbeiten.</p><p>Bitte dort weiterarbeiten – oder das andere Fenster schließen und hier neu laden.</p>' +
        '<button type="button" style="margin-top:8px;padding:10px 18px;border:0;border-radius:8px;background:#4f46e5;color:#fff;font-size:1rem;cursor:pointer;">Erneut versuchen</button></div>';
      d.querySelector('button').addEventListener('click', () => window.location.reload());
      document.body.appendChild(d);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }

  async function load() {
    if (window.indexedDB) {
      try {
        idb = await openIDB();
        attachIdbHandlers(idb);
        backend = 'indexeddb';
        db = await idbGet('database');
        settings = (await idbGet('settings')) || {};
        meta = (await idbGet('meta')) || {};
        loadedRev = (await idbGet('rev')) || 0;
      } catch (e) {
        // Kein stiller Wechsel auf einen anderen Speicher: sonst wären vorhandene Daten scheinbar „weg"
        console.error('IndexedDB konnte nicht geöffnet werden:', e);
        backend = 'error';
        db = null;
      }
    } else {
      try {
        const probe = LS_PREFIX + 'probe';
        localStorage.setItem(probe, '1');
        localStorage.removeItem(probe);
        backend = 'localstorage';
        db = JSON.parse(localStorage.getItem(LS_PREFIX + 'database') || 'null');
        settings = JSON.parse(localStorage.getItem(LS_PREFIX + 'settings') || '{}');
        meta = JSON.parse(localStorage.getItem(LS_PREFIX + 'meta') || '{}');
        loadedRev = parseInt(localStorage.getItem(LS_PREFIX + 'rev') || '0', 10) || 0;
      } catch (e2) {
        backend = 'memory';
        db = null;
      }
    }
    await acquireWindowLock();
    db = normalize(db);
    computeLastId();
    // Browser bitten, die Daten dauerhaft zu behalten (nicht automatisch zu löschen)
    try {
      if (navigator.storage && navigator.storage.persist) {
        persisted = await navigator.storage.persisted();
        if (!persisted) persisted = await navigator.storage.persist();
      }
    } catch (e) { /* nicht unterstützt */ }
  }

  const ready = load();

  // Schreiben nur, wenn seit dem Laden niemand anderes geschrieben hat (Änderungszähler „rev")
  function idbWriteChecked(entries) {
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = idb.transaction(IDB_STORE, 'readwrite'); } catch (e) { return reject(e); }
      const store = tx.objectStore(IDB_STORE);
      let conflict = false;
      let next = loadedRev;
      const r = store.get('rev');
      r.onsuccess = () => {
        const cur = r.result || 0;
        if (cur !== loadedRev) { conflict = true; try { tx.abort(); } catch (e) { /* */ } return; }
        next = cur + 1;
        store.put(next, 'rev');
        Object.keys(entries).forEach(k => store.put(entries[k], k));
      };
      tx.oncomplete = () => { loadedRev = next; resolve(); };
      tx.onerror = () => { /* wird in onabort behandelt */ };
      tx.onabort = () => reject(conflict ? ConflictError() : (tx.error || new Error('Speichern abgebrochen (Speicher voll?)')));
    });
  }

  async function writeNow(what) {
    const entries = {};
    if (what.includes('database')) entries.database = db;
    if (what.includes('settings')) entries.settings = settings;
    if (what.includes('meta')) entries.meta = meta;
    if (blockedByOtherWindow) throw new Error('Der Zeugnis-Manager ist in einem anderen Fenster geöffnet – hier wird nichts gespeichert.');
    if (backend === 'error') throw new Error('Der Speicher dieses Browsers ist nicht verfügbar.');
    if (backend === 'indexeddb') {
      try {
        await ensureIdb();
        return await idbWriteChecked(entries);
      } catch (e) {
        if (e && e.conflict) throw e;
        if (e && e.name === 'InvalidStateError') { idb = null; await ensureIdb(); return idbWriteChecked(entries); }
        throw e;
      }
    }
    if (backend === 'localstorage') {
      const cur = parseInt(localStorage.getItem(LS_PREFIX + 'rev') || '0', 10) || 0;
      if (cur !== loadedRev) throw ConflictError();
      Object.keys(entries).forEach(k => localStorage.setItem(LS_PREFIX + k, JSON.stringify(entries[k])));
      localStorage.setItem(LS_PREFIX + 'rev', String(cur + 1));
      loadedRev = cur + 1;
    }
  }

  // Schreibt in fester Reihenfolge; Aufrufer wartet, bis die Daten wirklich gespeichert sind.
  function save(what) {
    what = what || ['database', 'meta'];
    if (what.includes('database')) {
      meta.lastChangeAt = nowIso();
      if (!what.includes('meta')) what = what.concat('meta');
    }
    const p = writeChain.then(() => writeNow(what));
    writeChain = p.catch(() => {});
    return p.catch(err => {
      console.error('Speicherfehler:', err);
      if (err && err.conflict) {
        if (!conflictShown) {
          conflictShown = true;
          alert('Die Daten wurden inzwischen in einem anderen Fenster geändert.\n' +
            'Ihre letzte Eingabe wurde deshalb NICHT gespeichert, damit nichts überschrieben wird.\n\nDie Seite wird jetzt neu geladen.');
          window.location.reload();
        }
        throw err;
      }
      if (!blockedByOtherWindow) {
        alert('Achtung: Die Daten konnten nicht gespeichert werden.\n' + (err && err.message ? err.message : err) +
          '\n\nBitte erstellen Sie sofort eine Sicherung.');
      }
      throw err;
    });
  }

  // ---------- Passwörter (bcrypt, kompatibel zur bisherigen Version) ----------
  function bcryptLib() {
    const b = (window.dcodeIO && window.dcodeIO.bcrypt) || window.bcrypt;
    if (!b) throw new Error('bcrypt nicht geladen');
    return b;
  }
  const hashPassword = (pw) => bcryptLib().hashSync(pw, 10);
  const checkPassword = (pw, hash) => { try { return bcryptLib().compareSync(pw, hash); } catch (e) { return false; } };

  function publicUser(u) {
    return {
      id: u.id, username: u.username, name: u.name, email: u.email, is_admin: u.is_admin,
      must_change_password: u.must_change_password || 0, created_at: u.created_at
    };
  }

  // ---------- Archiv (flache Liste, wie sie renderer.js erwartet) ----------
  function archivedGradesFor(classId) {
    const entries = where('grades_archive', { class_id: classId });
    const remarks = where('remarks_archive', { class_id: classId })
      .slice().sort((a, b) => String(a.archived_at || '').localeCompare(String(b.archived_at || '')));
    const latestRemarks = (periode, stufe) => {
      let found = null;
      remarks.forEach(r => { if (r.periode === periode && r.jahrgangsstufe === stufe) found = r; });
      return found;
    };
    const result = entries.map(e => {
      const r = latestRemarks(e.periode, e.jahrgangsstufe);
      return r ? Object.assign({}, e, { bemerkungen: r.bemerkungen }) : Object.assign({}, e);
    });
    // Bemerkungen ohne zugehörige Noten trotzdem liefern
    remarks.forEach(r => {
      if (!result.some(e => e.periode === r.periode && e.jahrgangsstufe === r.jahrgangsstufe)) {
        result.push({ class_id: classId, schuljahr: r.schuljahr, periode: r.periode,
          jahrgangsstufe: r.jahrgangsstufe, bemerkungen: r.bemerkungen });
      }
    });
    return result;
  }

  // ---------- Druckansicht (ersetzt Electron printToPDF) ----------
  function showPrintView(html, filename) {
    const old = document.getElementById('zm-print-overlay');
    if (old) old.remove();
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const css = Array.from(parsed.querySelectorAll('style')).map(s => s.textContent).join('\n');
    const pageRule = (css.match(/@page\s*\{[^}]*\}/) || ['@page { size: A4 landscape; margin: 15mm; }'])[0];
    const scopedCss = css.replace(/@page\s*\{[^}]*\}/g, '').replace(/(^|[\s,}])body(\s*[{,])/g, '$1.zm-print-body$2');

    const overlay = document.createElement('div');
    overlay.id = 'zm-print-overlay';
    overlay.innerHTML =
      '<div class="zm-print-toolbar">' +
      '<span class="zm-print-title"></span>' +
      '<button type="button" class="btn btn-primary" data-act="print">🖨️ Drucken / als PDF sichern</button>' +
      '<button type="button" class="btn btn-secondary" data-act="close">Schließen</button>' +
      '</div><div class="zm-print-host"></div>';
    overlay.querySelector('.zm-print-title').textContent = (filename || '').replace(/\.pdf$/i, '').replace(/_/g, ' ').replace('Notenuebersicht', 'Notenübersicht');
    const host = overlay.querySelector('.zm-print-host');
    const root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    root.innerHTML = '<style>' + scopedCss + '</style><div class="zm-print-body">' + parsed.body.innerHTML + '</div>';

    const pageStyle = document.createElement('style');
    pageStyle.id = 'zm-print-page-style';
    pageStyle.textContent = pageRule;

    const close = () => {
      overlay.remove();
      pageStyle.remove();
      document.body.classList.remove('zm-printing');
      document.title = prevTitle;
    };
    const prevTitle = document.title;
    overlay.addEventListener('click', (ev) => {
      const act = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-act');
      if (act === 'close') close();
      if (act === 'print') {
        document.title = (filename || 'Druck').replace(/\.pdf$/i, '');
        window.print();
      }
    });
    document.head.appendChild(pageStyle);
    document.body.appendChild(overlay);
    document.body.classList.add('zm-printing');
  }

  // ---------- Verschlüsselung für Sicherungen/Übergaben ----------
  const b64 = {
    enc(buf) {
      const bytes = new Uint8Array(buf); let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(s);
    },
    dec(str) {
      const s = atob(str); const out = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
      return out;
    }
  };

  function cryptoAvailable() {
    return !!(window.crypto && window.crypto.subtle && window.isSecureContext !== false);
  }

  async function deriveKey(password, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function encryptPayload(kind, payload, password) {
    if (!cryptoAvailable()) throw new Error('Verschlüsselung ist in diesem Browser-Modus nicht verfügbar. Bitte die App über die Webadresse (https) öffnen.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, PBKDF2_ITERATIONS);
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
    return JSON.stringify({
      format: BACKUP_FORMAT, version: 1, kind, created_at: nowIso(),
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, salt: b64.enc(salt) },
      cipher: { name: 'AES-GCM', iv: b64.enc(iv) },
      data: b64.enc(data)
    });
  }

  async function decryptFile(text, password) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { throw new Error('Die Datei ist keine Zeugnis-Manager-Sicherung.'); }
    if (!obj || obj.format !== BACKUP_FORMAT) throw new Error('Die Datei ist keine Zeugnis-Manager-Sicherung.');
    if (!cryptoAvailable()) throw new Error('Entschlüsselung ist in diesem Browser-Modus nicht verfügbar. Bitte die App über die Webadresse (https) öffnen.');
    const iterations = Math.min(Math.max(parseInt(obj.kdf && obj.kdf.iterations, 10) || 0, 100000), 5000000);
    const key = await deriveKey(password, b64.dec(obj.kdf.salt), iterations);
    let plain;
    try {
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.dec(obj.cipher.iv) }, key, b64.dec(obj.data));
    } catch (e) {
      throw new Error('Falsches Passwort oder beschädigte Datei.');
    }
    return { kind: obj.kind, created_at: obj.created_at, payload: JSON.parse(new TextDecoder().decode(plain)) };
  }

  function downloadText(text, filename) {
    const blob = new Blob([text], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function fileStamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
  }

  function safeName(s) { return String(s || '').replace(/[^A-Za-z0-9ÄÖÜäöüß_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Klasse'; }

  // Alle Daten einer Klasse einsammeln
  function collectClass(classId) {
    const cls = findOne('classes', { id: classId });
    if (!cls) throw new Error('Klasse nicht gefunden');
    const students = where('students', { class_id: classId });
    const sIds = students.map(s => s.id);
    return clone({
      class: cls,
      students,
      subjects: where('subjects', { class_id: classId }),
      grades: db.grades.filter(g => sIds.includes(g.student_id)),
      manual_grades: db.manual_grades.filter(g => sIds.includes(g.student_id)),
      grades_archive: where('grades_archive', { class_id: classId }),
      remarks_archive: where('remarks_archive', { class_id: classId }),
      verbal_assessments: db.verbal_assessments.filter(v => sIds.includes(v.student_id)),
      schuldaten: settings.schuldaten || null
    });
  }

  // Texte aus Dateien entschärfen: keine HTML-Tags (Schutz vor eingeschleustem Code)
  function sanitize(value) {
    if (typeof value === 'string') return value.replace(/</g, '‹').replace(/>/g, '›');
    if (Array.isArray(value)) return value.map(sanitize);
    if (value && typeof value === 'object') {
      const out = {};
      Object.keys(value).forEach(k => { out[k] = sanitize(value[k]); });
      return out;
    }
    return value;
  }

  // IDs müssen Zahlen sein (sie landen in Schaltflächen-Code); Einträge mit ungültiger ID werden verworfen
  function isIdKey(k) { return k === 'id' || /_id$/.test(k); }
  function fixIds(item) {
    if (!item || typeof item !== 'object') return null;
    for (const k of Object.keys(item)) {
      if (!isIdKey(k) || item[k] === null || item[k] === undefined) continue;
      const n = Number(item[k]);
      if (!Number.isFinite(n)) return null;
      item[k] = n;
    }
    return item;
  }
  function validateCollections(d) {
    COLLECTIONS.forEach(c => { if (Array.isArray(d[c])) d[c] = d[c].map(fixIds).filter(Boolean); });
    d.manual_grades = (d.manual_grades || []).filter(m => {
      const n = Number(m.manual_grade); if (!Number.isFinite(n)) return false; m.manual_grade = n; return true;
    });
    return d;
  }

  // Klasse mit neuen IDs einfügen (für Übernahme von Kolleg:innen oder anderem Gerät)
  function insertClass(data, userId) {
    data = sanitize(data);
    if (data.class) data.class = fixIds(data.class) || {};
    COLLECTIONS.forEach(c => { if (Array.isArray(data[c])) data[c] = data[c].map(fixIds).filter(Boolean); });
    // Ursprüngliche IDs behalten, solange sie auf diesem Gerät frei sind. Wichtig: Die Auswahl der
    // Verbalzeugnis-Formulierungen hängt an der Schüler-ID – so bleibt der Text auf jedem Gerät gleich.
    const idFree = (coll, id) => Number.isInteger(id) && id > 0 && !db[coll].some(x => x.id === id);
    const pickId = (coll, id) => (idFree(coll, id) ? id : newId());
    const classId = pickId('classes', data.class && data.class.id);
    const sMap = {}, subMap = {};
    const cls = Object.assign({}, data.class, { id: classId, user_id: userId, imported_at: nowIso() });
    db.classes.push(cls);
    (data.students || []).forEach(s => { const id = pickId('students', s.id); sMap[s.id] = id; db.students.push(Object.assign({}, s, { id, class_id: classId })); });
    (data.subjects || []).forEach(s => { const id = pickId('subjects', s.id); subMap[s.id] = id; db.subjects.push(Object.assign({}, s, { id, class_id: classId })); });
    (data.grades || []).forEach(g => {
      if (sMap[g.student_id] === undefined || subMap[g.subject_id] === undefined) return;
      db.grades.push(Object.assign({}, g, { id: Date.now() + Math.random(), student_id: sMap[g.student_id], subject_id: subMap[g.subject_id] }));
    });
    (data.manual_grades || []).forEach(g => {
      if (sMap[g.student_id] === undefined || subMap[g.subject_id] === undefined) return;
      db.manual_grades.push(Object.assign({}, g, { id: newId(), student_id: sMap[g.student_id], subject_id: subMap[g.subject_id] }));
    });
    (data.grades_archive || []).forEach(g => {
      if (sMap[g.student_id] === undefined) return;
      db.grades_archive.push(Object.assign({}, g, { id: Date.now() + Math.random(), class_id: classId,
        student_id: sMap[g.student_id], subject_id: subMap[g.subject_id] !== undefined ? subMap[g.subject_id] : g.subject_id }));
    });
    (data.remarks_archive || []).forEach(r => {
      const bem = {};
      Object.keys(r.bemerkungen || {}).forEach(k => { if (sMap[k] !== undefined) bem[sMap[k]] = r.bemerkungen[k]; });
      db.remarks_archive.push(Object.assign({}, r, { id: newId(), class_id: classId, bemerkungen: bem }));
    });
    (data.verbal_assessments || []).forEach(v => {
      if (sMap[v.student_id] === undefined) return;
      db.verbal_assessments.push(Object.assign({}, v, { id: newId(), student_id: sMap[v.student_id] }));
    });
    computeLastId();
    return classId;
  }

  function deleteStudentData(studentIds) {
    const has = (id) => studentIds.includes(id);
    db.grades = db.grades.filter(g => !has(g.student_id));
    db.manual_grades = db.manual_grades.filter(g => !has(g.student_id));
    db.grades_archive = db.grades_archive.filter(g => !has(g.student_id));
    db.verbal_assessments = db.verbal_assessments.filter(v => !has(v.student_id));
    db.remarks_archive.forEach(r => {
      if (r.bemerkungen) studentIds.forEach(id => { delete r.bemerkungen[id]; delete r.bemerkungen[String(id)]; });
    });
    db.students = db.students.filter(s => !has(s.id));
  }

  // =====================================================================
  //  window.electronAPI – gleiche Funktionen wie bisher (preload.js)
  // =====================================================================
  const api = {
    async login(username, password) {
      await ready;
      try {
        const user = findOne('users', { username });
        if (user && checkPassword(password, user.password_hash)) {
          return { success: true, user: { id: user.id, username: user.username, name: user.name,
            is_admin: user.is_admin, must_change_password: user.must_change_password || 0 } };
        }
        return { success: false, error: 'Ungültige Anmeldedaten' };
      } catch (error) { return { success: false, error: error.message }; }
    },

    async changePassword(userId, newPassword) {
      await ready;
      try {
        const user = findOne('users', { id: userId });
        if (!user) return { success: false, error: 'Benutzer nicht gefunden' };
        user.password_hash = hashPassword(newPassword);
        user.must_change_password = 0;
        await save();
        return { success: true };
      } catch (error) { return { success: false, error: error.message }; }
    },

    async resetPassword(userId, newPassword, mustChange) {
      await ready;
      try {
        const user = findOne('users', { id: userId });
        if (!user) return { success: false, error: 'Benutzer nicht gefunden' };
        user.password_hash = hashPassword(newPassword);
        user.must_change_password = mustChange === 0 ? 0 : 1;
        await save();
        return { success: true };
      } catch (error) { return { success: false, error: error.message }; }
    },

    async getClasses(userId) {
      await ready;
      // Anzahl ohne archivierte Schüler (die erscheinen auch nicht in der Schülerliste)
      return clone(where('classes', { user_id: userId }).map(cls => {
        const all = where('students', { class_id: cls.id });
        const archived = all.filter(st => st.archived).length;
        return Object.assign({}, cls, { student_count: all.length - archived, archived_count: archived });
      }));
    },

    async createClass(userId, data) {
      await ready;
      const newClass = { id: newId(), user_id: userId, name: data.name,
        jahrgangsstufe: parseInt(data.jahrgangsstufe) || 2, schuljahr: data.schuljahr, created_at: nowIso() };
      db.classes.push(newClass);
      await save();
      return { success: true, id: newClass.id };
    },

    // Neu: Klasse ändern (z. B. Jahrgangsstufe und Schuljahr beim Versetzen)
    async updateClass(classId, data) {
      await ready;
      const cls = findOne('classes', { id: classId });
      if (!cls) return { success: false, error: 'Klasse nicht gefunden' };
      ['name', 'jahrgangsstufe', 'schuljahr'].forEach(k => { if (data[k] !== undefined) cls[k] = data[k]; });
      await save();
      return { success: true };
    },

    async deleteClass(userId, classId) {
      await ready;
      const cls = findOne('classes', { id: classId });
      if (!cls || cls.user_id !== userId) return { success: false, error: 'Keine Berechtigung' };
      // Vollständig löschen (bisher blieben Noten und Verbalbeurteilungen zurück)
      deleteStudentData(where('students', { class_id: classId }).map(s => s.id));
      removeWhere('subjects', { class_id: classId });
      removeWhere('grades_archive', { class_id: classId });
      removeWhere('remarks_archive', { class_id: classId });
      removeWhere('classes', { id: classId });
      await save();
      return { success: true };
    },

    async getClassStudentCounts(classId) {
      await ready;
      const students = where('students', { class_id: classId });
      const archived = students.filter(s => s.archived).length;
      return { active: students.length - archived, archived, total: students.length };
    },

    async generatePDFFromHTML(html, filename) {
      await ready;
      try { showPrintView(html, filename); return { success: true, printView: true }; }
      catch (error) { return { success: false, error: error.message }; }
    },

    async getStudents(classId) {
      await ready;
      return clone(where('students', { class_id: classId }).sort((a, b) => byName(a, b, ['nachname', 'vorname'])));
    },

    async addStudent(classId, data) {
      await ready;
      const s = {
        id: newId(), class_id: classId, vorname: data.vorname, nachname: data.nachname,
        geschlecht: data.geschlecht || 'divers', religion_ethik: data.religion_ethik || 'keine_teilnahme',
        jahrgangsstufe: data.jahrgangsstufe || 2, versetzt: data.versetzt !== undefined ? data.versetzt : 1,
        bemerkungen: data.bemerkungen || '', versaeumnisse_tage: data.versaeumnisse_tage || 0,
        versaeumnisse_stunden: data.versaeumnisse_stunden || 0,
        versaeumnisse_tage_unentschuldigt: data.versaeumnisse_tage_unentschuldigt || 0,
        versaeumnisse_stunden_unentschuldigt: data.versaeumnisse_stunden_unentschuldigt || 0,
        archived: false, archived_reason: '', archived_at: null, created_at: nowIso()
      };
      db.students.push(s);
      await save();
      return { success: true, id: s.id };
    },

    async updateStudent(studentId, data) {
      await ready;
      try {
        const s = findOne('students', { id: studentId });
        if (s) Object.assign(s, clone(data));
        await save();
        return { success: true };
      } catch (error) { return { success: false, error: error.message }; }
    },

    async archiveStudent(studentId, reason) {
      await ready;
      try {
        const s = findOne('students', { id: studentId });
        if (s) Object.assign(s, { archived: true, archived_reason: reason || '', archived_at: nowIso() });
        await save();
        return { success: true };
      } catch (error) { return { success: false, error: error.message }; }
    },

    async unarchiveStudent(studentId) {
      await ready;
      try {
        const s = findOne('students', { id: studentId });
        if (s) Object.assign(s, { archived: false, archived_reason: '', archived_at: null });
        await save();
        return { success: true };
      } catch (error) { return { success: false, error: error.message }; }
    },

    async deleteStudent(studentId) {
      await ready;
      deleteStudentData([studentId]);
      await save();
      return { success: true };
    },

    async saveVerbalAssessment(studentId, assessmentData) {
      await ready;
      try {
        const data = clone(assessmentData);
        const existing = findOne('verbal_assessments', { student_id: studentId });
        if (existing) Object.assign(existing, data, { updated_at: nowIso() });
        else db.verbal_assessments.push(Object.assign({ id: newId(), student_id: studentId }, data,
          { created_at: nowIso(), updated_at: nowIso() }));
        await save();
        return { success: true };
      } catch (error) { return { success: false, error: error.message }; }
    },

    async getVerbalAssessment(studentId) {
      await ready;
      return clone(findOne('verbal_assessments', { student_id: studentId }) || null);
    },

    async getSubjects(classId) {
      await ready;
      return clone(where('subjects', { class_id: classId }).sort((a, b) => byName(a, b, ['name'])));
    },

    async addSubject(classId, data) {
      await ready;
      const s = { id: newId(), class_id: classId, name: data.name, schriftlich: data.schriftlich,
        muendlich: data.muendlich, created_at: nowIso() };
      db.subjects.push(s);
      await save();
      return { success: true, id: s.id };
    },

    async deleteSubject(subjectId) {
      await ready;
      removeWhere('subjects', { id: subjectId });
      removeWhere('grades', { subject_id: subjectId });
      removeWhere('manual_grades', { subject_id: subjectId });
      await save();
      return { success: true };
    },

    async getGrades(studentId) {
      await ready;
      const result = {};
      where('grades', { student_id: studentId }).forEach(g => {
        if (!result[g.subject_id]) result[g.subject_id] = { schriftlich: [], muendlich: [] };
        const list = result[g.subject_id][g.grade_type];
        if (!list) return;
        while (list.length <= g.position) list.push(null);
        list[g.position] = g.grade_value;
      });
      return result;
    },

    async saveSingleGrade(studentId, subjectId, gradeType, position, value) {
      await ready;
      try {
        removeWhere('grades', { student_id: studentId, subject_id: subjectId, grade_type: gradeType, position });
        if (value && String(value).trim() !== '') {
          db.grades.push({ id: Date.now() + Math.random(), student_id: studentId, subject_id: subjectId,
            grade_type: gradeType, grade_value: String(value).trim(), position, created_at: nowIso() });
        }
        await save();
        return { success: true };
      } catch (error) { return { success: false, error: error.message }; }
    },

    async saveAllGrades(studentId, gradesData) {
      await ready;
      removeWhere('grades', { student_id: studentId });
      Object.entries(gradesData || {}).forEach(([subjectId, grades]) => {
        ['schriftlich', 'muendlich'].forEach(type => {
          (grades[type] || []).forEach((value, position) => {
            if (value) db.grades.push({ id: Date.now() + Math.random(), student_id: studentId,
              subject_id: parseInt(subjectId), grade_type: type, grade_value: value, position });
          });
        });
      });
      await save();
      return { success: true };
    },

    async setManualGrade(studentId, subjectId, manualGrade) {
      await ready;
      removeWhere('manual_grades', { student_id: studentId, subject_id: subjectId });
      if (manualGrade !== null && manualGrade !== undefined) {
        db.manual_grades.push({ id: newId(), student_id: studentId, subject_id: subjectId,
          manual_grade: manualGrade, created_at: nowIso() });
      }
      await save();
      return { success: true };
    },

    async getManualGrades(classId) {
      await ready;
      const ids = where('students', { class_id: classId }).map(s => s.id);
      const result = {};
      db.manual_grades.filter(mg => ids.includes(mg.student_id))
        .forEach(mg => { result[`${mg.student_id}_${mg.subject_id}`] = mg.manual_grade; });
      return result;
    },

    async archiveGrades(classId, archiveData) {
      await ready;
      try {
        const students = where('students', { class_id: classId });
        const subjects = where('subjects', { class_id: classId });
        for (const student of students) {
          for (const subject of subjects) {
            const sg = archiveData.grades && archiveData.grades[student.id] ? archiveData.grades[student.id][subject.id] : undefined;
            const manual = archiveData.manualGrades ? archiveData.manualGrades[`${student.id}_${subject.id}`] : undefined;
            if (sg || manual !== undefined) {
              // Doppelte Archivierung desselben Zeitraums ersetzt den alten Eintrag
              removeWhere('grades_archive', { class_id: classId, student_id: student.id, subject_id: subject.id,
                periode: archiveData.periode, jahrgangsstufe: archiveData.jahrgangsstufe });
              db.grades_archive.push({
                id: Date.now() + Math.random(), student_id: student.id, subject_id: subject.id, class_id: classId,
                schuljahr: archiveData.schuljahr, periode: archiveData.periode, jahrgangsstufe: archiveData.jahrgangsstufe,
                noten_schriftlich: (sg && sg.schriftlich) || [], noten_muendlich: (sg && sg.muendlich) || [],
                manual_grade: manual, archived_at: nowIso()
              });
            }
          }
        }
        if (archiveData.bemerkungen && archiveData.periode === 'jahr') {
          db.remarks_archive.push({ id: newId(), class_id: classId, schuljahr: archiveData.schuljahr,
            periode: archiveData.periode, jahrgangsstufe: archiveData.jahrgangsstufe,
            bemerkungen: clone(archiveData.bemerkungen), archived_at: nowIso() });
        }
        await save();
        return { success: true };
      } catch (error) {
        console.error('Archive error:', error);
        return { success: false, error: error.message };
      }
    },

    async getArchivedGrades(classId) {
      await ready;
      return clone(archivedGradesFor(classId));
    },

    async clearCurrentGrades(classId) {
      await ready;
      try {
        const ids = where('students', { class_id: classId }).map(s => s.id);
        db.grades = db.grades.filter(g => !ids.includes(g.student_id));
        db.manual_grades = db.manual_grades.filter(g => !ids.includes(g.student_id));
        await save();
        return { success: true };
      } catch (error) { return { success: false, error: error.message }; }
    },

    async getUsers() {
      await ready;
      return clone(db.users.map(publicUser));
    },

    async createUser(data) {
      await ready;
      try {
        if (!data.username || !data.password) return { success: false, error: 'Benutzername und Passwort angeben' };
        if (findOne('users', { username: data.username })) return { success: false, error: 'Benutzername bereits vergeben' };
        const u = { id: newId(), username: data.username, password_hash: hashPassword(data.password),
          name: data.name, email: data.email || '', is_admin: data.is_admin || 0,
          must_change_password: data.must_change_password || 0, created_at: nowIso() };
        db.users.push(u);
        await save();
        return { success: true, id: u.id };
      } catch (error) { return { success: false, error: error.message }; }
    },

    async deleteUser(userId, transferToUserId) {
      await ready;
      const admins = where('users', { is_admin: 1 });
      if (admins.length === 1 && admins[0].id === userId) {
        return { success: false, error: 'Der letzte Administrator kann nicht gelöscht werden.' };
      }
      // Klassen der Person nicht verwaisen lassen: übertragen
      const own = where('classes', { user_id: userId });
      if (own.length) {
        if (!transferToUserId || !findOne('users', { id: transferToUserId })) {
          return { success: false, error: 'Diese Person hat noch Klassen. Bitte zuerst übertragen oder löschen.' };
        }
        own.forEach(c => { c.user_id = transferToUserId; });
      }
      removeWhere('users', { id: userId });
      await save();
      return { success: true };
    },

    async getSetting(key) {
      await ready;
      return clone(settings[key]);
    },

    async setSetting(key, value) {
      await ready;
      if (value === undefined) delete settings[key]; else settings[key] = clone(value);
      await save(['settings']);
      return { success: true };
    },

    async getDatabaseInfo() {
      await ready;
      return { path: 'Dieses Gerät (Browser-Speicher)', location: 'local', onedrive_available: false, backend };
    }
  };

  window.electronAPI = api;

  // =====================================================================
  //  Zusatzfunktionen der Browser-Version: Ersteinrichtung, Sicherung, Übergabe
  // =====================================================================
  window.zmStorage = {
    ready,
    async status() {
      await ready;
      let estimate = null;
      try { if (navigator.storage && navigator.storage.estimate) estimate = await navigator.storage.estimate(); } catch (e) { /* */ }
      return { backend, persisted, blockedByOtherWindow, lastBackupAt: meta.lastBackupAt || null, lastChangeAt: meta.lastChangeAt || null,
        cryptoAvailable: cryptoAvailable(), usage: estimate ? estimate.usage : null, quota: estimate ? estimate.quota : null,
        userCount: db.users.length, classCount: db.classes.length };
    },

    async needsSetup() { await ready; return db.users.length === 0; },

    async createFirstAdmin(data) {
      await ready;
      if (db.users.length > 0) return { success: false, error: 'Es gibt bereits Benutzer.' };
      if (!data.username || !data.password || data.password.length < 8) return { success: false, error: 'Passwort mit mindestens 8 Zeichen wählen.' };
      const u = { id: newId(), username: data.username.trim(), password_hash: hashPassword(data.password),
        name: (data.name || data.username).trim(), email: '', is_admin: 1, must_change_password: 0, created_at: nowIso() };
      db.users.push(u);
      if (data.schuldaten && data.schuldaten.schulname) settings.schuldaten = sanitize(clone(data.schuldaten));
      await save(['database', 'settings', 'meta']);
      return { success: true, user: { id: u.id, username: u.username, name: u.name, is_admin: 1, must_change_password: 0 } };
    },

    // Komplette Sicherung (nur Administrator)
    async exportFullBackup(password) {
      await ready;
      const payload = { database: clone(db), settings: clone(settings) };
      const text = await encryptPayload('komplett', payload, password);
      downloadText(text, `Zeugnis-Manager_Sicherung_${fileStamp()}.zeugnis`);
      meta.lastBackupAt = nowIso();
      await save(['meta']);
      return { success: true };
    },

    // Eine Klasse für Kollegin/Kollegen oder ein anderes Gerät
    async exportClass(classId, password, userId) {
      await ready;
      const cls = findOne('classes', { id: classId });
      if (!cls || cls.user_id !== userId) return { success: false, error: 'Keine Berechtigung für diese Klasse' };
      const text = await encryptPayload('klasse', collectClass(classId), password);
      downloadText(text, `Klasse_${safeName(cls.name)}_${fileStamp()}.zeugnis`);
      return { success: true };
    },

    async readFile(file, password) {
      const text = await file.text();
      // Datei aus der bisherigen Desktop-Version (database.json, unverschlüsselt)
      try {
        const obj = JSON.parse(text);
        if (obj && Array.isArray(obj.users) && Array.isArray(obj.classes)) return { kind: 'altversion', payload: { database: obj } };
        if (obj && obj.format !== BACKUP_FORMAT && typeof obj === 'object' && obj.verbal_templates !== undefined) {
          return { kind: 'alteinstellungen', payload: { settings: obj } };
        }
      } catch (e) { /* weiter unten */ }
      return decryptFile(text, password);
    },

    // Ersetzt ALLE Daten auf diesem Gerät
    async restoreFull(result) {
      await ready;
      if (!result || !(result.kind === 'komplett' || result.kind === 'altversion')) throw new Error('Diese Datei ist keine komplette Sicherung.');
      const incoming = validateCollections(normalize(sanitize(clone(result.payload.database))));
      // M3: Standard-Zugang der alten Version (admin123) muss beim nächsten Login geändert werden
      incoming.users.forEach(u => { if (u.password_hash && checkPassword('admin123', u.password_hash)) u.must_change_password = 1; });
      if (!incoming.users.length) throw new Error('Die Sicherung enthält keine Benutzer.');
      db = incoming;
      if (result.payload.settings) settings = sanitize(clone(result.payload.settings));
      computeLastId();
      await save(['database', 'settings', 'meta']);
      return { success: true, users: db.users.length, classes: db.classes.length };
    },

    async importSettings(result) {
      await ready;
      if (!result || result.kind !== 'alteinstellungen') throw new Error('Keine Einstellungsdatei.');
      if (result.payload.settings.verbal_templates) settings.verbal_templates = sanitize(clone(result.payload.settings.verbal_templates));
      await save(['settings']);
      return { success: true };
    },

    // Fügt eine Klasse hinzu (vorhandene Daten bleiben unverändert)
    async importClass(result, userId) {
      await ready;
      if (!result || result.kind !== 'klasse') throw new Error('Diese Datei enthält keine einzelne Klasse.');
      const id = insertClass(clone(result.payload), userId);
      // Schuldaten übernehmen, falls auf diesem Gerät noch keine eingetragen sind
      const sd = result.payload.schuldaten;
      if (sd && sd.schulname && !(settings.schuldaten && settings.schuldaten.schulname)) settings.schuldaten = sanitize(clone(sd));
      await save(['database', 'settings', 'meta']);
      return { success: true, id, name: result.payload.class && result.payload.class.name };
    },

    async deleteAllData() {
      await ready;
      db = emptyDb(); settings = {}; meta = {};
      computeLastId();
      await save(['database', 'settings', 'meta']);
      return { success: true };
    }
  };
})();
