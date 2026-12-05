/* Zeugnis-Manager – Anmeldung, Ersteinrichtung und Wiederherstellung (in app.html eingebettet,
 * damit Anmeldung und Programm dieselbe Seite nutzen – auch beim Start per Doppelklick) */
(function () {
        const errorMessage = document.getElementById('error-message');
        const successMessage = document.getElementById('success-message');
        const loginForm = document.getElementById('login-form');
        const setupForm = document.getElementById('setup-form');
        const restoreForm = document.getElementById('restore-form');
        const dbInfo = document.getElementById('db-info');
        let restoreReturnTo = 'login';

        function showError(msg) { errorMessage.textContent = msg; errorMessage.classList.add('show'); }
        function clearMessages() { errorMessage.classList.remove('show'); successMessage.classList.add('hidden'); }
        function showSuccess(msg) { successMessage.textContent = msg; successMessage.classList.remove('hidden'); }
        function showSection(name) {
            [loginForm, setupForm, restoreForm].forEach(f => f.classList.add('hidden'));
            ({ login: loginForm, setup: setupForm, restore: restoreForm })[name].classList.remove('hidden');
            const first = ({ login: 'username', setup: 'setup-name', restore: 'restore-file' })[name];
            setTimeout(() => { const el = document.getElementById(first); if (el) el.focus(); }, 50);
        }

        async function updateInfo() {
            const st = await window.zmStorage.status();
            const where = st.backend === 'memory'
                ? '⚠️ Speichern ist in diesem Browser-Modus nicht möglich (z. B. privates Fenster).'
                : '💾 Gespeichert nur auf diesem Gerät';
            dbInfo.textContent = where + (st.backend !== 'memory' && st.persisted ? ' · dauerhaft' : '');
            if (st.backend === 'error') dbInfo.textContent = '⚠️ Der Speicher dieses Browsers konnte nicht geöffnet werden. Bitte Browser neu starten.';
            else if (st.backend !== 'memory' && !st.persisted) {
                dbInfo.textContent += ' · Tipp: als App installieren und regelmäßig sichern (in privaten Fenstern gehen Daten beim Schließen verloren)';
            }
        }

        async function start() {
            await updateInfo();
            if (await window.zmStorage.needsSetup()) showSection('setup'); else showSection('login');
        }

        function proceed(user) {
            // Erst nach geändertem Passwort als angemeldet merken (sonst ließe sich der Wechsel per Neuladen umgehen)
            if (user.must_change_password) { sessionStorage.removeItem('currentUser'); showPasswordChangeDialog(user); return; }
            sessionStorage.setItem('currentUser', JSON.stringify(user));
            window.location.reload();
        }

        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearMessages();
            loginForm.classList.add('loading');
            try {
                const result = await window.electronAPI.login(document.getElementById('username').value.trim(),
                                                              document.getElementById('password').value);
                if (result.success) proceed(result.user);
                else showError(result.error || 'Anmeldung fehlgeschlagen');
            } catch (error) {
                showError('Fehler bei der Anmeldung. Bitte erneut versuchen.');
                console.error('Login error:', error);
            } finally { loginForm.classList.remove('loading'); }
        });

        setupForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearMessages();
            const pw = document.getElementById('setup-password').value;
            if (pw.length < 8) return showError('Das Passwort muss mindestens 8 Zeichen lang sein.');
            if (pw !== document.getElementById('setup-password2').value) return showError('Die Passwörter stimmen nicht überein.');
            setupForm.classList.add('loading');
            try {
                const r = await window.zmStorage.createFirstAdmin({
                    name: document.getElementById('setup-name').value,
                    username: document.getElementById('setup-username').value,
                    password: pw,
                    schuldaten: {
                        schulname: document.getElementById('setup-school').value.trim(),
                        ort: document.getElementById('setup-ort').value.trim(),
                        zusatz: document.getElementById('setup-zusatz').value.trim()
                    }
                });
                if (r.success) proceed(r.user); else showError(r.error);
            } catch (error) { showError(error.message); }
            finally { setupForm.classList.remove('loading'); }
        });

        // Auf der Anmeldeseite (es gibt schon Daten) keine Wiederherstellung ohne Anmeldung –
        // das geht nach Anmeldung als Administrator unter „Datensicherung".
        const restoreFromLogin = document.getElementById('show-restore-from-login');
        if (restoreFromLogin) restoreFromLogin.remove();
        document.getElementById('show-restore-from-setup').addEventListener('click', () => { clearMessages(); restoreReturnTo = 'setup'; showSection('restore'); });
        document.getElementById('restore-back').addEventListener('click', () => { clearMessages(); showSection(restoreReturnTo); });

        restoreForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearMessages();
            const file = document.getElementById('restore-file').files[0];
            if (!file) return showError('Bitte eine Datei auswählen.');
            if (!(await window.zmStorage.needsSetup())) {
                return showError('Auf diesem Gerät sind bereits Daten gespeichert. Bitte als Administrator anmelden und die Sicherung unter „Datensicherung" einspielen.');
            }
            restoreForm.classList.add('loading');
            try {
                const content = await window.zmStorage.readFile(file, document.getElementById('restore-password').value);
                if (content.kind === 'klasse') {
                    throw new Error('Diese Datei enthält nur eine einzelne Klasse. Bitte zuerst anmelden bzw. ein Konto anlegen und die Klasse dann unter „Datensicherung → Klasse übernehmen" einspielen.');
                }
                if (content.kind === 'alteinstellungen') {
                    throw new Error('Das ist die Einstellungsdatei (config.json). Bitte zuerst database.json einspielen; die Textbausteine können danach unter „Datensicherung" übernommen werden.');
                }
                const r = await window.zmStorage.restoreFull(content);
                showSection('login');
                showSuccess(`Daten übernommen: ${r.users} Benutzer, ${r.classes} Klassen. Bitte mit Ihrem bisherigen Benutzernamen und Passwort anmelden.`);
                await updateInfo();
            } catch (error) { showError(error.message); }
            finally { restoreForm.classList.remove('loading'); }
        });

        function showPasswordChangeDialog(user) {
            const container = document.querySelector('#zm-login .login-container');
            container.innerHTML = `
                <div class="logo">
                    <div class="logo-icon">🔒</div>
                    <h1 class="logo-title">Passwort ändern</h1>
                    <p class="logo-subtitle">Bitte legen Sie bei der ersten Anmeldung ein eigenes Passwort fest</p>
                </div>
                <div id="change-error-message" class="error-message"></div>
                <form id="change-password-form">
                    <div class="form-group">
                        <label for="new-password">Neues Passwort</label>
                        <input type="password" id="new-password" placeholder="Mindestens 8 Zeichen" required autocomplete="new-password" autofocus>
                    </div>
                    <div class="form-group">
                        <label for="confirm-password">Passwort wiederholen</label>
                        <input type="password" id="confirm-password" placeholder="Passwort wiederholen" required autocomplete="new-password">
                    </div>
                    <button type="submit" class="btn">Passwort ändern</button>
                </form>`;
            const changeForm = document.getElementById('change-password-form');
            const changeError = document.getElementById('change-error-message');
            changeForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                changeError.classList.remove('show');
                const newPassword = document.getElementById('new-password').value;
                if (newPassword.length < 8) { changeError.textContent = 'Passwort muss mindestens 8 Zeichen lang sein!'; changeError.classList.add('show'); return; }
                if (newPassword !== document.getElementById('confirm-password').value) { changeError.textContent = 'Passwörter stimmen nicht überein!'; changeError.classList.add('show'); return; }
                changeForm.classList.add('loading');
                try {
                    const result = await window.electronAPI.changePassword(user.id, newPassword);
                    if (result.success) {
                        user.must_change_password = 0;
                        sessionStorage.setItem('currentUser', JSON.stringify(user));
                        window.location.reload();
                    } else { changeError.textContent = result.error || 'Fehler beim Ändern des Passworts'; changeError.classList.add('show'); }
                } catch (error) {
                    changeError.textContent = 'Fehler beim Ändern des Passworts'; changeError.classList.add('show');
                } finally { changeForm.classList.remove('loading'); }
            });
        }

    
        window.zmShowLogin = function () {
            document.getElementById('zm-login').style.display = 'flex';
            document.title = 'Zeugnis-Manager – Anmeldung';
            start();
        };
})();
