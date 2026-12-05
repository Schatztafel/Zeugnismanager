# Zeugnis-Manager – Hinweise für die Weiterentwicklung

Browser-App (Progressive Web App), keine Installation, kein Build-Schritt. Läuft per Doppelklick auf `app.html` oder unter einer https-Adresse (installierbar auf Mac, iPad, Windows).

## Dateien
- `app.html` – gesamte Oberfläche inkl. Anmeldung/Ersteinrichtung (`#zm-login`), Datensicherungs-Dialog, Sicherheitsrichtlinie (CSP)
- `renderer.js` – Programmlogik aus der Electron-Version (Klassen, Noten, Archiv, Zeugnis-PDF `addCertificatePage`, Verbalzeugnis-Engine, `exportVerbalPDF`)
- `browser-api.js` – Datenspeicher (IndexedDB). Stellt `window.electronAPI` mit denselben Funktionen bereit wie früher `main.js`/`preload.js`, dazu `window.zmStorage` (Ersteinrichtung, verschlüsselte Sicherung/Übergabe, Wiederherstellung, Löschen). Nur ein Fenster arbeitet gleichzeitig (Web Locks), zusätzlich Änderungszähler `rev` gegen Überschreiben.
- `login.js`, `datensicherung.js`, `pwa.js`, `sw.js`, `manifest.webmanifest`
- `vendor/` – jsPDF 2.5.1 (gleiche Version wie zuvor vom CDN), bcryptjs 2.4.3
- `fonts/` – Inter (SIL OFL), lokal
- `index.html` – leitet nur auf `app.html` weiter; `Anleitung.html` – Hilfe für Lehrkräfte

## Regeln
1. Zeugnis-Layout (`addCertificatePage`) und Verbalzeugnis (`VERBAL_COMPETENCIES`, `PRONOMEN`, `generateVerbalText`, `exportVerbalPDF`) sind abgenommen. Vor und nach jeder Änderung dort PDFs mit festen Testdaten erzeugen und seitenweise als Bild vergleichen.
2. Keine Abrufe aus dem Internet (CSP `connect-src 'self'`), keine Daten an Server.
3. Neue Version ausrollen: Dateien ersetzen und in `sw.js` die Konstante `VERSION` erhöhen.
4. Text aus Daten nur mit `escapeHtml()` in HTML einsetzen.
