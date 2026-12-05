/* Zeugnis-Manager – Datensicherung, Übergabe an Kolleg:innen, Löschen (Browser-Version) */
(function () {
  'use strict';
  const REMIND_DAYS = 14;

  function me() {
    try { return JSON.parse(sessionStorage.getItem('currentUser') || 'null'); } catch (e) { return null; }
  }
  function toast(msg, type) {
    if (typeof window.showToast === 'function') window.showToast(msg, type); else alert(msg);
  }
  function fmt(iso) {
    if (!iso) return null;
    return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function daysSince(iso) { return iso ? (Date.now() - new Date(iso).getTime()) / 86400000 : Infinity; }
  function val(id) { return document.getElementById(id).value; }
  function clear(...ids) { ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; }); }

  function checkPw(a, b) {
    if (a.length < 8) { toast('Das Passwort muss mindestens 8 Zeichen lang sein.', 'error'); return false; }
    if (a !== b) { toast('Die Passwörter stimmen nicht überein.', 'error'); return false; }
    return true;
  }

  async function busy(btn, fn) {
    const b = btn || (document.activeElement && document.activeElement.tagName === 'BUTTON' ? document.activeElement : null);
    const old = b ? b.textContent : null;
    if (b) { b.disabled = true; b.textContent = '⏳ Bitte warten …'; }
    try { return await fn(); } finally { if (b) { b.disabled = false; b.textContent = old; } }
  }

  async function renderStatus() {
    const st = await window.zmStorage.status();
    const user = me();
    const isAdmin = !!(user && user.is_admin);
    const lines = [];
    lines.push('📍 Speicherort: <strong>nur dieses Gerät</strong> (keine Übertragung an einen Server)');
    if (st.backend === 'memory') lines.push('<span class="warn">⚠️ Dieser Browser-Modus speichert nichts dauerhaft (z. B. privates Fenster). Bitte normal öffnen.</span>');
    else lines.push(st.persisted ? '🛡️ Der Browser hat dauerhafte Speicherung zugesagt.' : '<span class="warn">⚠️ Dauerhafte Speicherung nicht bestätigt – bitte die App installieren (Dock / Home-Bildschirm) und regelmäßig sichern.</span>');
    if (isAdmin) {
      const last = fmt(st.lastBackupAt);
      lines.push(last ? `💾 Letzte komplette Sicherung: <strong>${last}</strong>` : '<span class="warn">💾 Noch keine komplette Sicherung erstellt.</span>');
    }
    if (!st.cryptoAvailable) lines.push('<span class="warn">⚠️ Verschlüsselte Dateien sind nur möglich, wenn die App über ihre Webadresse (https) geöffnet wird.</span>');
    document.getElementById('backup-status').innerHTML = lines.join('<br>');
    document.querySelectorAll('#modal-backup .admin-only').forEach(el => { el.style.display = isAdmin ? '' : 'none'; });
  }

  async function fillClassSelect() {
    const user = me();
    const sel = document.getElementById('backup-class-select');
    const classes = user ? await window.electronAPI.getClasses(user.id) : [];
    sel.innerHTML = classes.length
      ? classes.map(c => `<option value="${c.id}">${String(c.name).replace(/</g, '&lt;')} (${c.schuljahr || ''}, ${c.student_count} Schüler)</option>`).join('')
      : '<option value="">Noch keine Klassen</option>';
  }

  window.openBackupModal = async function () {
    await renderStatus();
    await fillClassSelect();
    document.getElementById('modal-backup').classList.add('show');
  };

  window.backupExportClass = async function () {
    const user = me();
    const classId = parseInt(val('backup-class-select'));
    if (!classId) return toast('Bitte eine Klasse auswählen.', 'error');
    const pw = val('backup-class-pw');
    if (!checkPw(pw, val('backup-class-pw2'))) return;
    await busy(null, async () => {
      try {
        const r = await window.zmStorage.exportClass(classId, pw, user.id);
        if (!r.success) return toast(r.error, 'error');
        clear('backup-class-pw', 'backup-class-pw2');
        toast('Klassendatei erstellt (Ordner „Downloads"). Passwort bitte separat mitteilen.');
      } catch (e) { toast(e.message, 'error'); }
    });
  };

  window.backupImportClass = async function () {
    const user = me();
    const file = document.getElementById('import-class-file').files[0];
    if (!file) return toast('Bitte eine Datei auswählen.', 'error');
    await busy(null, async () => {
      try {
        const content = await window.zmStorage.readFile(file, val('import-class-pw'));
        if (content.kind !== 'klasse') return toast('Diese Datei ist keine Klassendatei. Komplette Sicherungen bitte unter „Sicherung einspielen" laden.', 'error');
        const r = await window.zmStorage.importClass(content, user.id);
        clear('import-class-file', 'import-class-pw');
        toast(`Klasse „${r.name || ''}" übernommen.`);
        if (typeof window.loadClasses === 'function') await window.loadClasses();
        await fillClassSelect();
      } catch (e) { toast(e.message, 'error'); }
    });
  };

  window.backupExportFull = async function () {
    const pw = val('backup-full-pw');
    if (!checkPw(pw, val('backup-full-pw2'))) return;
    await busy(null, async () => {
      try {
        await window.zmStorage.exportFullBackup(pw);
        clear('backup-full-pw', 'backup-full-pw2');
        toast('Sicherung erstellt (Ordner „Downloads"). Bitte Passwort gut aufbewahren.');
        await renderStatus();
        updateReminder();
      } catch (e) { toast(e.message, 'error'); }
    });
  };

  window.backupRestoreFull = async function () {
    const file = document.getElementById('restore-full-file').files[0];
    if (!file) return toast('Bitte eine Datei auswählen.', 'error');
    await busy(null, async () => {
      try {
        const content = await window.zmStorage.readFile(file, val('restore-full-pw'));
        if (content.kind === 'alteinstellungen') {
          await window.zmStorage.importSettings(content);
          clear('restore-full-file', 'restore-full-pw');
          return toast('Eigene Textbausteine aus der bisherigen Version übernommen.');
        }
        if (content.kind === 'klasse') return toast('Das ist eine Klassendatei – bitte oben unter „Klasse übernehmen" einspielen.', 'error');
        if (!confirm('ALLE Daten auf diesem Gerät werden durch die Sicherung ersetzt.\nFortfahren?')) return;
        await window.zmStorage.restoreFull(content);
        alert('Sicherung eingespielt. Bitte melden Sie sich neu an.');
        sessionStorage.clear();
        window.location.href = 'app.html';
      } catch (e) { toast(e.message, 'error'); }
    });
  };

  window.backupDeleteAll = async function () {
    if (!confirm('Wirklich ALLE Daten (alle Benutzer, Klassen, Noten, Zeugnistexte) von diesem Gerät löschen?')) return;
    const word = prompt('Zur Bestätigung bitte LÖSCHEN eingeben:');
    if (!word || word.trim().toUpperCase() !== 'LÖSCHEN') return toast('Abgebrochen – es wurde nichts gelöscht.', 'info');
    await window.zmStorage.deleteAllData();
    sessionStorage.clear();
    alert('Alle Daten wurden von diesem Gerät gelöscht.');
    window.location.href = 'app.html';
  };

  // Erinnerung an regelmäßige Sicherung (nur Administrator)
  async function updateReminder() {
    const user = me();
    const dot = document.getElementById('backup-dot');
    const old = document.getElementById('backup-banner');
    if (old) old.remove();
    if (!user || !user.is_admin || !window.zmStorage) { if (dot) dot.style.display = 'none'; return; }
    const st = await window.zmStorage.status();
    const due = st.classCount > 0 && daysSince(st.lastBackupAt) > REMIND_DAYS && daysSince(st.lastChangeAt) < daysSince(st.lastBackupAt);
    if (dot) dot.style.display = due ? 'block' : 'none';
    const memoryOnly = st.backend === 'memory';
    if (due || memoryOnly) {
      const banner = document.createElement('div');
      banner.id = 'backup-banner';
      banner.className = 'backup-banner';
      banner.textContent = memoryOnly
        ? '⚠️ In diesem Browser-Modus werden keine Daten gespeichert (z. B. privates Fenster).'
        : (st.lastBackupAt ? `💾 Letzte Sicherung am ${fmt(st.lastBackupAt)} – seitdem wurde etwas geändert.` : '💾 Es gibt noch keine Sicherung Ihrer Daten.');
      if (!memoryOnly) {
        const b = document.createElement('button');
        b.textContent = 'Jetzt sichern';
        b.onclick = () => window.openBackupModal();
        banner.appendChild(b);
      }
      const header = document.querySelector('.app-header');
      if (header && header.parentNode) header.parentNode.insertBefore(banner, header.nextSibling);
    }
  }

  window.addEventListener('load', () => { setTimeout(updateReminder, 300); });
})();
