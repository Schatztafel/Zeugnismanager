/* Zeugnis-Manager – Offline-Fähigkeit und Installation als App (Progressive Web App) */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateNote();
          }
        });
      });
    }).catch(err => console.warn('Offline-Modus nicht verfügbar:', err));
  });

  function showUpdateNote() {
    if (document.getElementById('zm-update-note')) return;
    const note = document.createElement('div');
    note.id = 'zm-update-note';
    note.setAttribute('role', 'status');
    note.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:100000;' +
      'background:#1e293b;color:#fff;padding:12px 16px;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.25);' +
      'font:14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;max-width:calc(100% - 32px);';
    note.textContent = 'Eine neue Version des Zeugnis-Managers ist bereit. Sie wird beim nächsten Öffnen der App verwendet.';
    document.body.appendChild(note);
    setTimeout(() => note.remove(), 12000);
  }
})();
