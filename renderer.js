// ZEUGNIS MANAGER - RENDERER
// Mit Auto-Save und Dropdown-Übersicht

let currentUser = null;
let currentClass = null;
let currentStudent = null;
let classData = {
    id: null,
    name: '',
    jahrgangsstufe: null,
    students: [],
    subjects: [],
    grades: {},
    manualGrades: {}
};
let overviewMode = 'einzeln';

// Schuldaten (Schulname, Ort, Zusatzzeile) – werden auf dem Gerät gespeichert, nicht im Programmcode
let schulDaten = { schulname: '', ort: '', zusatz: '' };

async function loadSchulDaten() {
    try {
        const d = await window.electronAPI.getSetting('schuldaten');
        schulDaten = Object.assign({ schulname: '', ort: '', zusatz: '' }, d || {});
    } catch (e) { console.error('Schuldaten konnten nicht geladen werden:', e); }
    renderSchulDatenInfo();
    return schulDaten;
}

function schulDatenVollstaendig() {
    return !!(schulDaten.schulname && schulDaten.schulname.trim() && schulDaten.ort && schulDaten.ort.trim());
}

function renderSchulDatenInfo() {
    const box = document.getElementById('schuldaten-info');
    if (!box) return;
    if (schulDatenVollstaendig()) {
        box.innerHTML = `<strong>🏫 Schule:</strong> ${escapeHtml(schulDaten.schulname)}<br>` +
            `<strong>📍 Ort:</strong> ${escapeHtml(schulDaten.ort)}` +
            (schulDaten.zusatz ? `<br><strong>➕ Zusatzzeile:</strong> ${escapeHtml(schulDaten.zusatz)}` : '') +
            `<br><button class="btn btn-small" style="margin-top: 0.5rem;" onclick="openSchulDatenModal()">✏️ Ändern</button>`;
    } else {
        box.innerHTML = `<strong>⚠️ Noch keine Schuldaten eingetragen.</strong> Schulname und Ort erscheinen im Kopf jedes Zeugnisses.<br>` +
            `<button class="btn btn-primary btn-small" style="margin-top: 0.5rem;" onclick="openSchulDatenModal()">🏫 Schuldaten eintragen</button>`;
    }
}

function openSchulDatenModal() {
    document.getElementById('schuldaten-name').value = schulDaten.schulname || '';
    document.getElementById('schuldaten-ort').value = schulDaten.ort || '';
    document.getElementById('schuldaten-zusatz').value = schulDaten.zusatz || '';
    document.getElementById('modal-schuldaten').classList.add('show');
    setTimeout(() => document.getElementById('schuldaten-name').focus(), 50);
}

async function saveSchulDaten() {
    const neu = {
        schulname: document.getElementById('schuldaten-name').value.trim(),
        ort: document.getElementById('schuldaten-ort').value.trim(),
        zusatz: document.getElementById('schuldaten-zusatz').value.trim()
    };
    if (!neu.schulname || !neu.ort) {
        alert('Bitte Schulname und Ort eintragen.');
        return;
    }
    await window.electronAPI.setSetting('schuldaten', neu);
    schulDaten = neu;
    renderSchulDatenInfo();
    closeModal('modal-schuldaten');
    showToast('Schuldaten gespeichert');
}

// Vor dem Erstellen eines Zeugnisses: Schuldaten vorhanden?
async function ensureSchulDaten() {
    await loadSchulDaten();
    if (schulDatenVollstaendig()) return true;
    showToast('Bitte zuerst Schulname und Ort eintragen', 'error');
    openSchulDatenModal();
    return false;
}

// Text sicher in HTML einsetzen (Namen mit Apostroph o. Ä. brechen sonst Schaltflächen)
function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Alle Noten und manuellen Zeugnisnoten der Klasse aus dem Speicher laden
// (vor Zeugnisdruck, Archivierung und Versetzung, damit nichts fehlt)
async function loadAllClassGrades() {
    for (const student of classData.students) {
        await loadGrades(student.id);
    }
    classData.manualGrades = await window.electronAPI.getManualGrades(currentClass);
}
let autoSaveTimeout = null;

// ============ INITIALISIERUNG ============

async function init() {
    const userStr = sessionStorage.getItem('currentUser');
    if (!userStr) {
        // Nicht angemeldet: Anmeldung auf dieser Seite anzeigen
        if (window.zmShowLogin) window.zmShowLogin(); else window.location.href = 'index.html';
        return;
    }
    
    currentUser = JSON.parse(userStr);
    loadSchulDaten();
    if (currentUser.must_change_password) {
        // Passwort muss erst geändert werden – zurück zur Anmeldung
        sessionStorage.removeItem('currentUser');
        if (window.zmShowLogin) window.zmShowLogin();
        return;
    }
    document.getElementById('user-name').textContent = currentUser.name;
    document.getElementById('user-role').textContent = currentUser.is_admin ? '👑 Administrator' : '👨‍🏫 Lehrer';
    
    // Zeige Admin-Button im Header für Administratoren
    if (currentUser.is_admin) {
        const adminBtn = document.getElementById('btn-admin');
        if (adminBtn) {
            adminBtn.style.display = 'inline-block';
        }
    }
    
    await loadClasses();
}

// Admin-Panel anzeigen
function showAdminPanel() {
    document.getElementById('modal-admin-panel').classList.add('show');
    loadUsers();
}

// Globale Funktionen für onclick
window.showAdminPanel = showAdminPanel;

function logout() {
    sessionStorage.clear();
    window.location.href = 'app.html';
}

// ============ KLASSEN ============

async function loadClasses() {
    try {
        const classes = await window.electronAPI.getClasses(currentUser.id);
        
        const container = document.getElementById('classes-container');
        
        if (classes.length === 0) {
            container.innerHTML = `
                <div class="card">
                    <div class="empty-state">
                        <div class="empty-icon">📚</div>
                        <p>Noch keine Klassen angelegt</p>
                    </div>
                </div>
            `;
            return;
        }
        
        container.innerHTML = '<div class="classes-grid">' + classes.map(cls => `
            <div class="class-card" style="position: relative;">
                <button class="btn-icon btn-remove" 
                        onclick="event.stopPropagation(); deleteClass(${cls.id})"
                        style="position: absolute; top: 0.5rem; right: 0.5rem; background: rgba(255,255,255,0.9);">
                    🗑️
                </button>
                <div onclick="openClass(${cls.id})" style="cursor: pointer;">
                    <div class="class-name">${escapeHtml(cls.name)}</div>
                    <div class="class-info">
                        📚 Klasse ${cls.jahrgangsstufe || '?'}<br>
                        📅 ${escapeHtml(cls.schuljahr)}<br>
                        👥 ${cls.student_count} Schüler
                    </div>
                </div>
            </div>
        `).join('') + '</div>';
    } catch (error) {
        showToast('Fehler beim Laden der Klassen', 'error');
        console.error(error);
    }
}

function getSchoolYearOptions() {
    const years = generateSchoolYears();
    return years.map(year => `<option value="${year}">${year}</option>`).join('');
}

function showNewClassModal() {
    document.getElementById('modal-new-class').classList.add('show');
    // Schuljahre dynamisch einfügen, aktuelles Schuljahr vorausgewählt
    populateSchoolYearDropdown('new-class-schuljahr');
}

async function createClass() {
    const name = document.getElementById('new-class-name').value.trim();
    const jahrgangsstufe = document.getElementById('new-class-jahrgangsstufe').value;
    const schuljahr = document.getElementById('new-class-schuljahr').value.trim();
    
    if (!name) {
        alert('Bitte Klassennamen eingeben!');
        return;
    }
    
    try {
        const result = await window.electronAPI.createClass(currentUser.id, { 
            name, 
            jahrgangsstufe: parseInt(jahrgangsstufe), 
            schuljahr 
        });
        const classId = result.id;
        
        const jahrgang = parseInt(jahrgangsstufe);
        
        // Standard-Fächer für Grundschule
        // schriftlich: 0, muendlich: 0 = KEIN Verhältnis, direkte Noteneingabe
        const standardFaecher = [
            { name: 'Arbeitsverhalten', schriftlich: 0, muendlich: 100 },
            { name: 'Sozialverhalten', schriftlich: 0, muendlich: 100 },
            { name: 'Religion/Ethik', schriftlich: 0, muendlich: 0 },           // KEIN Verhältnis
            { name: 'Deutsch', schriftlich: 50, muendlich: 50 },                // 50/50
            { name: 'Sachunterricht', schriftlich: 40, muendlich: 60 },         // 40/60
            { name: 'Mathematik', schriftlich: 50, muendlich: 50 },             // 50/50
            { name: 'Kunst/Werken/Textiles Gestalten', schriftlich: 0, muendlich: 0 },  // KEIN Verhältnis
            { name: 'Musik', schriftlich: 40, muendlich: 60 },                  // 40/60
            { name: 'Sport', schriftlich: 0, muendlich: 0 }                     // KEIN Verhältnis
        ];
        
        // Englisch NUR für Klasse 3 und 4 - KEIN Verhältnis
        if (jahrgang >= 3) {
            standardFaecher.splice(4, 0, { name: 'Englisch', schriftlich: 0, muendlich: 0 });
        }
        
        // Fächer nacheinander hinzufügen MIT VERZÖGERUNG für eindeutige IDs
        for (let i = 0; i < standardFaecher.length; i++) {
            await window.electronAPI.addSubject(classId, standardFaecher[i]);
            // Kleine Verzögerung damit Date.now() unterschiedliche Werte liefert
            await new Promise(resolve => setTimeout(resolve, 5));
        }
        
        const anzahlFaecher = standardFaecher.length;
        closeModal('modal-new-class');
        document.getElementById('new-class-name').value = '';
        await loadClasses();
        showToast(`Klasse "${name}" (Stufe ${jahrgang}) mit ${anzahlFaecher} Standard-Fächern angelegt!`);
    } catch (error) {
        showToast('Fehler beim Anlegen', 'error');
        console.error('Create class error:', error);
    }
}


window.deleteClass = deleteClass;

async function openClass(classId) {
    currentClass = classId;
    
    // Lade Klassen-Informationen
    const classes = await window.electronAPI.getClasses(currentUser.id);
    const currentClassInfo = classes.find(c => c.id === classId);
    
    if (currentClassInfo) {
        classData.id = currentClassInfo.id;
        classData.name = currentClassInfo.name;
        classData.jahrgangsstufe = currentClassInfo.jahrgangsstufe || 2;
    }
    
    await Promise.all([loadStudents(), loadSubjects()]);
    
    // Prüfe ob Klasse 1 für Verbalzeugnis-Tab
    const isGrade1 = classData.jahrgangsstufe === 1;
    const verbalButton = document.getElementById('tab-verbal-button');
    if (verbalButton) {
        verbalButton.style.display = isGrade1 ? 'block' : 'none';
    }
    
    console.log('Class opened:', classData.name, 'Grade:', classData.jahrgangsstufe, 'Verbal tab:', isGrade1);
    
    const titleEl = document.getElementById('class-detail-title');
    if (titleEl && currentClassInfo) {
        titleEl.textContent = `Klasse ${currentClassInfo.name}` +
            (currentClassInfo.schuljahr ? ` · Schuljahr ${currentClassInfo.schuljahr}` : '');
    }
    // Zusatzdaten-Formular gehört noch zur vorherigen Klasse → zurücksetzen
    currentZusatzStudent = null;
    const zusatzContainer = document.getElementById('zusatzdaten-container');
    if (zusatzContainer) zusatzContainer.style.display = 'none';
    
    document.getElementById('view-classes').style.display = 'none';
    document.getElementById('view-class-detail').style.display = 'block';
    
    switchClassTab('students');
}

function showClassesView() {
    document.getElementById('view-classes').style.display = 'block';
    document.getElementById('view-class-detail').style.display = 'none';
    currentClass = null;
}

// ============ TABS ============

function switchClassTab(tabName) {
    // Entferne active von allen Tabs
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    // Verstecke alle Tab-Inhalte
    document.querySelectorAll('.tab-content').forEach(t => t.style.display = 'none');
    
    // Aktiviere den richtigen Tab-Button
    const tabButtons = document.querySelectorAll('.tab');
    tabButtons.forEach(btn => {
        if (btn.textContent.includes('Schüler') && tabName === 'students') btn.classList.add('active');
        else if (btn.textContent.includes('Fächer') && tabName === 'subjects') btn.classList.add('active');
        else if (btn.textContent.includes('Noten') && tabName === 'grades') btn.classList.add('active');
        else if (btn.textContent.includes('Zusatzdaten') && tabName === 'zusatzdaten') btn.classList.add('active');
        else if (btn.textContent.includes('Übersicht') && tabName === 'overview') btn.classList.add('active');
        else if (btn.textContent.includes('Zeugnisse') && tabName === 'export') btn.classList.add('active');
        else if (btn.textContent.includes('Verbalzeugnis') && tabName === 'verbal') btn.classList.add('active');
    });
    
    // Zeige den richtigen Tab-Inhalt
    const tabContent = document.getElementById('tab-' + tabName);
    if (tabContent) {
        tabContent.style.display = 'block';
    }
    
    // Spezielle Aktionen für bestimmte Tabs
    if (tabName === 'students') {
        renderStudents();
    } else if (tabName === 'grades') {
        renderStudentSelect();
    } else if (tabName === 'zusatzdaten') {
        renderZusatzdatenSelect();
    } else if (tabName === 'overview') {
        renderOverviewSelect();
        if (overviewMode === 'alle') showAllStudentsOverview();
    } else if (tabName === 'admin') {
        loadUsers();
    } else if (tabName === 'verbal') {
        renderVerbalStudentSelect();
    } else if (tabName === 'export') {
        loadSchulDaten(); // aktuelle Schuldaten anzeigen
        // Schuljahre dynamisch einfügen beim Öffnen des Export-Tabs
        const exportSelect = document.getElementById('export-schuljahr');
        if (exportSelect) {
            exportSelect.innerHTML = getSchoolYearOptions();
        }
    }
}

// ============ SCHÜLER ============

async function loadStudents() {
    try {
        classData.students = await window.electronAPI.getStudents(currentClass);
        renderStudents();
    } catch (error) {
        showToast('Fehler beim Laden der Schüler', 'error');
    }
}

// Helper: Nur aktive Schüler
function getActiveStudents() {
    return classData.students.filter(s => !s.archived);
}

function showAddStudentModal() {
    document.getElementById('modal-add-student').classList.add('show');
}

async function addStudent() {
    const vorname = document.getElementById('new-student-vorname').value.trim();
    const nachname = document.getElementById('new-student-nachname').value.trim();
    const geschlecht = document.getElementById('new-student-geschlecht').value;
    const religion_ethik = document.getElementById('new-student-religion-ethik').value;
    const jahrgangsstufe = classData.jahrgangsstufe || 2; // Von Klasse übernehmen!
    
    if (!vorname || !nachname) {
        alert('Bitte Vor- und Nachname eingeben!');
        return;
    }
    
    try {
        await window.electronAPI.addStudent(currentClass, { 
            vorname, 
            nachname,
            geschlecht,
            religion_ethik,
            jahrgangsstufe
        });
        closeModal('modal-add-student');
        document.getElementById('new-student-vorname').value = '';
        document.getElementById('new-student-nachname').value = '';
        await loadStudents();
        showToast(`Schüler hinzugefügt! (Klasse ${jahrgangsstufe})`);
    } catch (error) {
        showToast('Fehler', 'error');
    }
}

async function deleteStudent(studentId) {
    if (!confirm('Schüler wirklich löschen?')) return;
    
    try {
        await window.electronAPI.deleteStudent(studentId);
        await loadStudents();
        showToast('Schüler gelöscht');
    } catch (error) {
        showToast('Fehler', 'error');
    }
}

let currentEditStudentId = null;

function editStudent(studentId) {
    currentEditStudentId = studentId;
    const student = classData.students.find(s => s.id === studentId);
    
    if (!student) {
        alert('Schüler nicht gefunden!');
        return;
    }
    
    // Felder füllen
    document.getElementById('edit-student-vorname').value = student.vorname;
    document.getElementById('edit-student-nachname').value = student.nachname;
    document.getElementById('edit-student-geschlecht').value = student.geschlecht || 'divers';
    document.getElementById('edit-student-religion-ethik').value = student.religion_ethik || 'keine_teilnahme';
    
    // Modal öffnen
    document.getElementById('modal-edit-student').classList.add('show');
    
    // Focus auf Vorname
    setTimeout(() => {
        document.getElementById('edit-student-vorname').focus();
    }, 100);
}

async function saveStudentEdit() {
    if (!currentEditStudentId) return;
    
    const vorname = document.getElementById('edit-student-vorname').value.trim();
    const nachname = document.getElementById('edit-student-nachname').value.trim();
    const geschlecht = document.getElementById('edit-student-geschlecht').value;
    const religion_ethik = document.getElementById('edit-student-religion-ethik').value;
    
    if (!vorname || !nachname) {
        alert('Bitte Vor- und Nachname eingeben!');
        return;
    }
    
    try {
        await window.electronAPI.updateStudent(currentEditStudentId, {
            vorname,
            nachname,
            geschlecht,
            religion_ethik
        });
        
        // Update local data
        const student = classData.students.find(s => s.id === currentEditStudentId);
        if (student) {
            student.vorname = vorname;
            student.nachname = nachname;
            student.geschlecht = geschlecht;
            student.religion_ethik = religion_ethik;
        }
        
        closeModal('modal-edit-student');
        renderStudents();
        showToast('Schüler aktualisiert!');
        currentEditStudentId = null;
    } catch (error) {
        showToast('Fehler beim Speichern', 'error');
        console.error('Save error:', error);
    }
}

// Globale Funktionen
window.editStudent = editStudent;
window.saveStudentEdit = saveStudentEdit;

// ============ FÄCHER ============

async function loadSubjects() {
    try {
        classData.subjects = await window.electronAPI.getSubjects(currentClass);
        // Ältere Datensätze (z. B. automatisch angelegtes Englisch) ohne Gewichtung absichern
        classData.subjects.forEach(sub => {
            if (typeof sub.schriftlich !== 'number' || isNaN(sub.schriftlich)) sub.schriftlich = 0;
            if (typeof sub.muendlich !== 'number' || isNaN(sub.muendlich)) sub.muendlich = 0;
        });
        
        // Sortiere: Englisch ans Ende
        classData.subjects.sort((a, b) => {
            // Englisch immer ans Ende
            if (a.name.toLowerCase() === 'englisch') return 1;
            if (b.name.toLowerCase() === 'englisch') return -1;
            // Sonst nach ID (Erstellungszeit)
            return a.id - b.id;
        });
        
        renderSubjects();
    } catch (error) {
        showToast('Fehler beim Laden der Fächer', 'error');
    }
}

function renderSubjects() {
    const container = document.getElementById('subjects-list');
    
    if (classData.subjects.length === 0) {
        container.innerHTML = '<div class="card"><div class="empty-state"><div class="empty-icon">📖</div><p>Noch keine Fächer</p></div></div>';
        return;
    }
    
    container.innerHTML = '<div class="card"><div class="student-list">' + 
        classData.subjects.map(s => {
            // Prüfe ob Verhältnis vorhanden: 0/0 = kein Verhältnis, sonst schon
            const hasRatio = s.schriftlich > 0 || s.muendlich > 0;
            const ratioText = hasRatio 
                ? `📝 ${s.schriftlich}% • 🗣️ ${s.muendlich}%`
                : `✏️ Nur manuelle Noteneingabe`;
            
            return `
            <div class="list-item">
                <div>
                    <strong>${escapeHtml(s.name)}</strong><br>
                    <span style="font-size: 0.85rem; color: var(--text-light);">
                        ${ratioText}
                    </span>
                </div>
                <button class="btn btn-small btn-remove" onclick="deleteSubject(${s.id})">🗑️</button>
            </div>
        `;
        }).join('') + '</div></div>';
}

function showAddSubjectModal() {
    document.getElementById('modal-add-subject').classList.add('show');
}

async function addSubject() {
    const name = document.getElementById('new-subject-name').value.trim();
    const schriftlich = parseInt(document.getElementById('new-subject-schriftlich').value);
    const muendlich = parseInt(document.getElementById('new-subject-muendlich').value);
    
    if (!name) {
        alert('Bitte Fachnamen eingeben!');
        return;
    }
    
    if (schriftlich + muendlich !== 100) {
        alert('Schriftlich + Mündlich muss 100% ergeben!');
        return;
    }
    
    try {
        await window.electronAPI.addSubject(currentClass, { name, schriftlich, muendlich });
        closeModal('modal-add-subject');
        document.getElementById('new-subject-name').value = '';
        await loadSubjects();
        showToast('Fach hinzugefügt!');
    } catch (error) {
        showToast('Fehler', 'error');
    }
}

async function deleteSubject(subjectId) {
    if (!confirm('Fach wirklich löschen?')) return;
    
    try {
        await window.electronAPI.deleteSubject(subjectId);
        await loadSubjects();
        showToast('Fach gelöscht');
    } catch (error) {
        showToast('Fehler', 'error');
    }
}

// ============ NOTEN MIT AUTO-SAVE ============

function renderStudentSelect() {
    const container = document.getElementById('student-select-list');
    
    const activeStudents = getActiveStudents(); // NUR AKTIVE!
    
    if (activeStudents.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-icon">👥</div><p>Bitte erst Schüler hinzufügen</p></div>';
        return;
    }
    
    container.innerHTML = '<div class="student-list student-pick-grid">' + activeStudents.map(s => `
        <div class="student-item ${currentStudent === s.id ? 'selected' : ''}" 
             onclick="selectStudentForGrades(${s.id})">
            <div><strong>${escapeHtml(s.vorname)} ${escapeHtml(s.nachname)}</strong></div>
        </div>
    `).join('') + '</div>';
}

async function selectStudentForGrades(studentId) {
    currentStudent = studentId;
    renderStudentSelect();
    await loadGrades(studentId);
    showGradesInput();
}

async function loadGrades(studentId) {
    try {
        const gradesData = await window.electronAPI.getGrades(studentId);
        classData.grades[studentId] = gradesData;
    } catch (error) {
        console.error('Fehler beim Laden der Noten:', error);
    }
}

// Sprungleiste: Knöpfe, die direkt zu einem Fach bzw. Bereich scrollen
function renderJumpBar(ziele) {
    if (!ziele || ziele.length < 2) return '';
    return '<nav class="jump-bar" aria-label="Direkt zu einem Fach springen"><span class="jump-label">Direkt zu:</span>' +
        ziele.map(z => `<button type="button" class="jump-chip${z.oben ? ' jump-chip-top' : ''}" onclick="jumpToSection('${z.id}')">${escapeHtml(z.label)}</button>`).join('') +
        '</nav>';
}

function jumpToSection(id) {
    const ziel = document.getElementById(id);
    if (!ziel) return;
    const tab = ziel.closest('.tab-content') || ziel;
    const leiste = tab.querySelector('.jump-bar');
    const istOben = ziel.classList.contains('tab-content');
    const abstand = istOben ? 16 : ((leiste ? leiste.offsetHeight : 0) + 16); // nicht unter der Leiste verschwinden
    const top = ziel.getBoundingClientRect().top + window.scrollY - abstand;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

function showGradesInput() {
    const student = classData.students.find(s => s.id === currentStudent);
    if (!student) return;
    
    document.getElementById('grades-input-section').style.display = 'block';
    document.getElementById('grades-student-name').textContent = `Noten für ${student.vorname} ${student.nachname}`;
    
    renderGradesInputs();
}

async function renderGradesInputs() {
    const container = document.getElementById('grades-inputs');
    const studentGrades = classData.grades[currentStudent] || {};
    
    // Lade Archiv für aktuellen Schüler
    const student = classData.students.find(s => s.id === currentStudent);
    let gradeHistory = {};
    
    if (student) {
        try {
            const archive = await window.electronAPI.getArchivedGrades(currentClass);
            const studentArchive = archive.filter(a => a.student_id === currentStudent);
            
            // Gruppiere nach Fach und hole Zeugnisnote aus letzten Perioden
            studentArchive.forEach(entry => {
                if (!gradeHistory[entry.subject_id]) {
                    gradeHistory[entry.subject_id] = [];
                }
                
                // Berechne Zeugnisnote
                const subject = classData.subjects.find(s => s.id === entry.subject_id);
                let zeugnisnote = '-';
                if (entry.manual_grade !== undefined && entry.manual_grade !== null) {
                    zeugnisnote = roundGradeForCertificate(entry.manual_grade);
                } else if (entry.noten_schriftlich.length > 0 || entry.noten_muendlich.length > 0) {
                    const calculated = calculateSubjectGrade({
                        schriftlich: entry.noten_schriftlich,
                        muendlich: entry.noten_muendlich
                    }, subject);
                    zeugnisnote = calculated !== '-' ? roundGradeForCertificate(parseFloat(calculated)) : '-';
                }
                
                gradeHistory[entry.subject_id].push({
                    jahrgangsstufe: entry.jahrgangsstufe,
                    periode: entry.periode,
                    zeugnisnote: zeugnisnote
                });
            });
            
            // Sortiere nach Jahrgangsstufe
            Object.keys(gradeHistory).forEach(subjectId => {
                gradeHistory[subjectId].sort((a, b) => a.jahrgangsstufe - b.jahrgangsstufe);
            });
        } catch (error) {
            console.error('Error loading grade history:', error);
        }
    }
    
    // Sprungleiste: direkt zu einem Fach springen
    const sprungZiele = [{ id: 'tab-grades', label: '⬆ Schülerauswahl', oben: true }]
        .concat(classData.subjects.map(s => ({ id: 'grades-fach-' + s.id, label: s.name })));
    container.innerHTML = renderJumpBar(sprungZiele) + classData.subjects.map(subject => {
        const subjectGrades = studentGrades[subject.id] || { schriftlich: [], muendlich: [] };
        const history = gradeHistory[subject.id] || [];
        
        // Historie-String erstellen
        let historyHTML = '';
        if (history.length > 0) {
            const historyItems = history
                .filter(h => h.periode === 'jahr') // Nur Jahreszeugnis-Noten
                .map(h => `Kl. ${h.jahrgangsstufe}: <strong>${h.zeugnisnote}</strong>`)
                .join(' • ');
            
            if (historyItems) {
                // Prüfe auf Notensprung zwischen letzter archivierter Note und aktueller Note
                const jahresNoten = history.filter(h => h.periode === 'jahr' && h.zeugnisnote !== '-');
                let warningHTML = '';
                
                if (jahresNoten.length >= 1) {
                    // Hole aktuelle Note
                    const manualKey = `${currentStudent}_${subject.id}`;
                    const manualGrade = classData.manualGrades[manualKey];
                    let aktuelleNote = null;
                    
                    if (manualGrade !== undefined && manualGrade !== null) {
                        aktuelleNote = roundGradeForCertificate(manualGrade);
                    } else {
                        const calculated = calculateSubjectGrade(subjectGrades, subject);
                        if (calculated !== '-') {
                            aktuelleNote = roundGradeForCertificate(parseFloat(calculated));
                        }
                    }
                    
                    if (aktuelleNote !== null && aktuelleNote !== '-') {
                        const letzteArchivNote = parseFloat(jahresNoten[jahresNoten.length - 1].zeugnisnote);
                        const aktuell = parseFloat(aktuelleNote);
                        
                        if (!isNaN(letzteArchivNote) && !isNaN(aktuell)) {
                            const diff = Math.abs(aktuell - letzteArchivNote);
                            if (diff >= 2) {
                                const richtung = aktuell > letzteArchivNote ? '📉 Verschlechterung' : '📈 Verbesserung';
                                warningHTML = `<br><span style="color: var(--warning); font-weight: bold;">⚠️ Notensprung: ${diff} Note(n) ${richtung}!</span>`;
                            }
                        }
                    }
                }
                
                historyHTML = `
                    <div style="background: var(--bg-secondary); padding: 0.75rem; border-radius: 6px; margin-bottom: 1rem; font-size: 0.9rem;">
                        📚 Vorjahre: ${historyItems}${warningHTML}
                    </div>
                `;
            }
        }
        
        // Check if this is a "no ratio" subject (both 0)
        const noRatio = subject.schriftlich === 0 && subject.muendlich === 0;
        
        if (noRatio) {
            // Direkte Noteneingabe OHNE schriftlich/mündlich
            return `
                <div class="grades-section" id="grades-fach-${subject.id}">
                    <h3>${escapeHtml(subject.name)}</h3>
                    ${historyHTML}
                    <p style="color: var(--text-light); font-size: 0.9rem; margin-bottom: 1rem;">
                        Direkte Noteneingabe (ohne Gewichtung)
                    </p>
                    
                    <div class="grades-row">
                        <label>Noten</label>
                        <div class="grades-input">
                            ${(subjectGrades.schriftlich || []).map((grade, i) => `
                                <div class="grade-item">
                                    <input type="text" class="grade-input" 
                                           placeholder="${i+1}." 
                                           value="${escapeHtml(grade || '')}"
                                           oninput="autoSaveGrade(${subject.id}, 'schriftlich', ${i}, this)"
                                           onblur="flushGradeSave(${subject.id}, 'schriftlich', ${i}, this)"
                                           inputmode="text" autocomplete="off"
                                           data-subject="${subject.id}" 
                                           data-type="schriftlich" 
                                           data-index="${i}">
                                    <span class="save-indicator" id="save-${subject.id}-schriftlich-${i}">✓</span>
                                    <button class="btn-icon btn-remove" 
                                            onclick="removeGrade(${subject.id}, 'schriftlich', ${i})">×</button>
                                </div>
                            `).join('')}
                            <button class="btn-icon btn-add" 
                                    onclick="addGrade(${subject.id}, 'schriftlich')" title="Note hinzufügen">+</button>
                        </div>
                    </div>
                    
                    <div class="calculated-grade">
                        Durchschnitt: ${calculateSubjectGrade(subjectGrades, subject)} 
                        ${calculateSubjectGrade(subjectGrades, subject) !== '-' ? 
                          `(im Zeugnis: ${roundGradeForCertificate(parseFloat(calculateSubjectGrade(subjectGrades, subject)))})` : ''}
                    </div>
                </div>
            `;
        }
        
        // Normale Darstellung mit schriftlich/mündlich
        return `
            <div class="grades-section" id="grades-fach-${subject.id}">
                <h3>${escapeHtml(subject.name)}</h3>
                ${historyHTML}
                
                <div class="grades-row">
                    <label>Schriftliche Noten (${subject.schriftlich}%)</label>
                    <div class="grades-input">
                        ${(subjectGrades.schriftlich || []).map((grade, i) => `
                            <div class="grade-item">
                                <input type="text" class="grade-input" 
                                       placeholder="${i+1}." 
                                       value="${escapeHtml(grade || '')}"
                                       oninput="autoSaveGrade(${subject.id}, 'schriftlich', ${i}, this)"
                                           onblur="flushGradeSave(${subject.id}, 'schriftlich', ${i}, this)"
                                           inputmode="text" autocomplete="off"
                                       data-subject="${subject.id}" 
                                       data-type="schriftlich" 
                                       data-index="${i}">
                                <span class="save-indicator" id="save-${subject.id}-schriftlich-${i}">✓</span>
                                <button class="btn-icon btn-remove" 
                                        onclick="removeGrade(${subject.id}, 'schriftlich', ${i})">×</button>
                            </div>
                        `).join('')}
                        <button class="btn-icon btn-add" 
                                onclick="addGrade(${subject.id}, 'schriftlich')">+</button>
                    </div>
                </div>
                
                <div class="grades-row">
                    <label>Mündliche Noten (${subject.muendlich}%)</label>
                    <div class="grades-input">
                        ${(subjectGrades.muendlich || []).map((grade, i) => `
                            <div class="grade-item">
                                <input type="text" class="grade-input" 
                                       placeholder="${i+1}." 
                                       value="${escapeHtml(grade || '')}"
                                       oninput="autoSaveGrade(${subject.id}, 'muendlich', ${i}, this)"
                                           onblur="flushGradeSave(${subject.id}, 'muendlich', ${i}, this)"
                                           inputmode="text" autocomplete="off"
                                       data-subject="${subject.id}" 
                                       data-type="muendlich" 
                                       data-index="${i}">
                                <span class="save-indicator" id="save-${subject.id}-muendlich-${i}">✓</span>
                                <button class="btn-icon btn-remove" 
                                        onclick="removeGrade(${subject.id}, 'muendlich', ${i})">×</button>
                            </div>
                        `).join('')}
                        <button class="btn-icon btn-add" 
                                onclick="addGrade(${subject.id}, 'muendlich')">+</button>
                    </div>
                </div>
                
                <div class="calculated-grade">
                    Gesamtnote: ${calculateSubjectGrade(subjectGrades, subject)} 
                    ${calculateSubjectGrade(subjectGrades, subject) !== '-' ? 
                      `(im Zeugnis: ${roundGradeForCertificate(parseFloat(calculateSubjectGrade(subjectGrades, subject)))})` : ''}
                </div>
            </div>
        `;
    }).join('');
}

// AUTO-SAVE FUNKTION - MIT FOCUS-ERHALTUNG!
// Jedes Notenfeld hat einen eigenen Speicher-Timer. Früher gab es nur einen gemeinsamen
// Timer: Wer schnell ins nächste Feld tippte, verlor die Note im vorigen Feld.
const gradeSaveTimers = {};

// Erlaubt: 1–6, optional mit + oder - (z. B. 2+, 3-), oder Dezimalzahl 1,5 / 2.25
function normalizeGradeInput(raw) {
    const v = String(raw || '').replace(/\s+/g, '');
    if (v === '') return '';
    if (/^[1-6][+-]?$/.test(v)) return v;
    if (/^[1-6][.,]\d{1,2}$/.test(v)) {
        const n = parseFloat(v.replace(',', '.'));
        if (n >= 1 && n <= 6) return String(n);
    }
    return null; // ungültig
}

function autoSaveGrade(subjectId, gradeType, position, inputElement) {
    const studentId = currentStudent; // beim Tippen festhalten (nicht erst nach 800 ms)
    const key = `${studentId}-${subjectId}-${gradeType}-${position}`;
    if (gradeSaveTimers[key]) clearTimeout(gradeSaveTimers[key]);

    const value = normalizeGradeInput(inputElement.value);
    if (value === null) {
        inputElement.classList.add('grade-invalid');
        inputElement.title = 'Bitte eine Note von 1 bis 6 eingeben, optional mit + oder - (z. B. 2+, 3-)';
        return; // ungültige Eingabe wird nicht gespeichert
    }
    inputElement.classList.remove('grade-invalid');
    inputElement.title = '';

    // Debounce: 800 ms nach der letzten Eingabe speichern (Zeit für + und -)
    gradeSaveTimers[key] = setTimeout(() => {
        delete gradeSaveTimers[key];
        saveGradeNow(studentId, subjectId, gradeType, position, value, inputElement);
    }, 800);
}

// Beim Verlassen des Feldes sofort speichern
function flushGradeSave(subjectId, gradeType, position, inputElement) {
    const studentId = currentStudent;
    const key = `${studentId}-${subjectId}-${gradeType}-${position}`;
    if (!gradeSaveTimers[key]) return;
    clearTimeout(gradeSaveTimers[key]);
    delete gradeSaveTimers[key];
    const value = normalizeGradeInput(inputElement.value);
    if (value !== null) saveGradeNow(studentId, subjectId, gradeType, position, value, inputElement);
}

async function saveGradeNow(studentId, subjectId, gradeType, position, value, inputElement) {
    try {
        const activeElement = document.activeElement;
        const cursorPosition = activeElement && typeof activeElement.selectionStart === 'number' ? activeElement.selectionStart : null;

        if (!classData.grades[studentId]) classData.grades[studentId] = {};
        if (!classData.grades[studentId][subjectId]) classData.grades[studentId][subjectId] = { schriftlich: [], muendlich: [] };
        const list = classData.grades[studentId][subjectId][gradeType];
        while (list.length <= position) list.push('');
        list[position] = value;

        const result = await window.electronAPI.saveSingleGrade(studentId, subjectId, gradeType, position, value);
        if (!result || !result.success) throw new Error(result && result.error ? result.error : 'Speichern fehlgeschlagen');

        // Nur anzeigen, wenn noch derselbe Schüler geöffnet ist
        if (studentId !== currentStudent) return;

        const indicator = document.getElementById(`save-${subjectId}-${gradeType}-${position}`);
        if (indicator) {
            indicator.classList.add('show');
            setTimeout(() => indicator.classList.remove('show'), 2000);
        }

        // Update Gesamtnote OHNE neu zu rendern (Focus bleibt!)
        updateCalculatedGrade(subjectId);

        if (activeElement && activeElement === inputElement && cursorPosition !== null) {
            setTimeout(() => {
                inputElement.focus();
                try { inputElement.setSelectionRange(cursorPosition, cursorPosition); } catch (e) { /* */ }
            }, 10);
        }
    } catch (error) {
        console.error('Auto-Save Fehler:', error);
        showToast('Fehler beim Speichern', 'error');
    }
}

// Enter im Notenfeld: zum nächsten Feld springen bzw. ein neues Feld anlegen
document.addEventListener('keydown', (event) => {
    const input = event.target;
    if (event.key !== 'Enter' || !input.classList || !input.classList.contains('grade-input')) return;
    event.preventDefault();
    const subjectId = parseInt(input.dataset.subject);
    const type = input.dataset.type;
    const index = parseInt(input.dataset.index);
    const next = document.querySelector(`.grade-input[data-subject="${subjectId}"][data-type="${type}"][data-index="${index + 1}"]`);
    if (next) { next.focus(); next.select(); }
    else if (input.value.trim() !== '') addGrade(subjectId, type);
});

// Neue Funktion: Nur Gesamtnote aktualisieren (ohne neu zu rendern)
async function updateCalculatedGrade(subjectId) {
    const subject = classData.subjects.find(s => s.id === subjectId);
    if (!subject) return;
    
    const studentGrades = classData.grades[currentStudent] || {};
    const subjectGrades = studentGrades[subjectId] || { schriftlich: [], muendlich: [] };
    
    const calculated = calculateSubjectGrade(subjectGrades, subject);
    const certificateGrade = calculated !== '-' ? roundGradeForCertificate(parseFloat(calculated)) : '-';
    
    // Finde das entsprechende Gesamtnoten-Element und aktualisiere es
    const gradeElements = document.querySelectorAll('.calculated-grade');
    gradeElements.forEach(el => {
        if (el.closest('.grades-section')?.querySelector('h3')?.textContent === subject.name) {
            el.innerHTML = `Gesamtnote: ${calculated} ${calculated !== '-' ? `(im Zeugnis: ${certificateGrade})` : ''}`;
        }
    });
    
    // Update Notensprung-Warnung
    await updateNotensprungWarning(subjectId);
}

// Funktion: Notensprung-Warnung aktualisieren
async function updateNotensprungWarning(subjectId) {
    const subject = classData.subjects.find(s => s.id === subjectId);
    if (!subject) return;
    
    const student = classData.students.find(s => s.id === currentStudent);
    if (!student) return;
    
    try {
        // Lade Archiv
        const archive = await window.electronAPI.getArchivedGrades(currentClass);
        const studentArchive = archive.filter(a => a.student_id === currentStudent && a.subject_id === subjectId);
        
        // Hole letzte Jahreszeugnis-Note
        const jahresNoten = studentArchive
            .filter(a => a.periode === 'jahr' && a.zeugnisnote !== '-')
            .sort((a, b) => a.jahrgangsstufe - b.jahrgangsstufe);
        
        if (jahresNoten.length === 0) return; // Keine Historie
        
        // Berechne aktuelle Note
        const studentGrades = classData.grades[currentStudent] || {};
        const subjectGrades = studentGrades[subjectId] || { schriftlich: [], muendlich: [] };
        
        const manualKey = `${currentStudent}_${subjectId}`;
        const manualGrade = classData.manualGrades[manualKey];
        let aktuelleNote = null;
        
        if (manualGrade !== undefined && manualGrade !== null) {
            aktuelleNote = roundGradeForCertificate(manualGrade);
        } else {
            const calculated = calculateSubjectGrade(subjectGrades, subject);
            if (calculated !== '-') {
                aktuelleNote = roundGradeForCertificate(parseFloat(calculated));
            }
        }
        
        // Finde Historie-Box für dieses Fach
        const gradesSections = document.querySelectorAll('.grades-section');
        let targetSection = null;
        
        gradesSections.forEach(section => {
            const h3 = section.querySelector('h3');
            if (h3 && h3.textContent === subject.name) {
                targetSection = section;
            }
        });
        
        if (!targetSection) return;
        
        const historieBox = targetSection.querySelector('div[style*="background: var(--bg-secondary)"]');
        if (!historieBox) return;
        
        // Berechne Notensprung
        let warningHTML = '';
        if (aktuelleNote !== null && aktuelleNote !== '-') {
            // Hole letzte archivierte Zeugnisnote
            const letzterEintrag = jahresNoten[jahresNoten.length - 1];
            let letzteNote = null;
            
            if (letzterEintrag.manual_grade !== undefined && letzterEintrag.manual_grade !== null) {
                letzteNote = roundGradeForCertificate(letzterEintrag.manual_grade);
            } else if (letzterEintrag.noten_schriftlich.length > 0 || letzterEintrag.noten_muendlich.length > 0) {
                const calculated = calculateSubjectGrade({
                    schriftlich: letzterEintrag.noten_schriftlich,
                    muendlich: letzterEintrag.noten_muendlich
                }, subject);
                letzteNote = calculated !== '-' ? roundGradeForCertificate(parseFloat(calculated)) : null;
            }
            
            if (letzteNote !== null) {
                const diff = Math.abs(parseFloat(aktuelleNote) - parseFloat(letzteNote));
                if (diff >= 2) {
                    const richtung = parseFloat(aktuelleNote) > parseFloat(letzteNote) ? '📉 Verschlechterung' : '📈 Verbesserung';
                    warningHTML = `<br><span style="color: var(--warning); font-weight: bold;">⚠️ Notensprung: ${diff} Note(n) ${richtung}!</span>`;
                }
            }
        }
        
        // Update Historie-Box Content
        const jahresNotenText = jahresNoten
            .map(h => `Kl. ${h.jahrgangsstufe}: <strong>${
                h.manual_grade !== undefined && h.manual_grade !== null ? 
                    roundGradeForCertificate(h.manual_grade) :
                    (h.noten_schriftlich.length > 0 || h.noten_muendlich.length > 0 ?
                        roundGradeForCertificate(parseFloat(calculateSubjectGrade({
                            schriftlich: h.noten_schriftlich,
                            muendlich: h.noten_muendlich
                        }, subject))) : '-')
            }</strong>`)
            .join(' • ');
        
        historieBox.innerHTML = `📚 Vorjahre: ${jahresNotenText}${warningHTML}`;
        
    } catch (error) {
        console.error('Error updating notensprung warning:', error);
    }
}

function addGrade(subjectId, type) {
    if (!classData.grades[currentStudent]) {
        classData.grades[currentStudent] = {};
    }
    if (!classData.grades[currentStudent][subjectId]) {
        classData.grades[currentStudent][subjectId] = { schriftlich: [], muendlich: [] };
    }
    
    classData.grades[currentStudent][subjectId][type].push('');
    const newIndex = classData.grades[currentStudent][subjectId][type].length - 1;
    renderGradesInputs().then(() => {
        const field = document.querySelector(`.grade-input[data-subject="${subjectId}"][data-type="${type}"][data-index="${newIndex}"]`);
        if (field) field.focus();
    });
}

async function removeGrade(subjectId, type, index) {
    const prefix = `${currentStudent}-${subjectId}-${type}-`;
    Object.keys(gradeSaveTimers).forEach(k => { if (k.startsWith(prefix)) { clearTimeout(gradeSaveTimers[k]); delete gradeSaveTimers[k]; } });
    // Noch nicht gespeicherte Eingaben dieser Zeile übernehmen, damit nichts verloren geht
    if (classData.grades[currentStudent] && classData.grades[currentStudent][subjectId]) {
        const row = classData.grades[currentStudent][subjectId][type];
        document.querySelectorAll(`.grade-input[data-subject="${subjectId}"][data-type="${type}"]`).forEach(inp => {
            const i = parseInt(inp.dataset.index);
            const v = normalizeGradeInput(inp.value);
            if (v !== null && !isNaN(i)) { while (row.length <= i) row.push(''); row[i] = v; }
        });
    }
    if (classData.grades[currentStudent] && classData.grades[currentStudent][subjectId]) {
        // Lösche aus lokalem Array
        classData.grades[currentStudent][subjectId][type].splice(index, 1);
        
        // Speichere alle Noten neu (um Positionen zu aktualisieren)
        const gradesData = classData.grades[currentStudent];
        await window.electronAPI.saveAllGrades(currentStudent, gradesData);
        
        renderGradesInputs();
        showToast('Note gelöscht');
    }
}

// Noten-Berechnungen
function gradeToNumber(grade) {
    if (!grade || grade === '') return null;
    
    grade = String(grade).trim();
    
    if (grade.includes('+')) {
        const baseGrade = parseInt(grade.replace('+', ''));
        return baseGrade - 0.25;
    } else if (grade.includes('-')) {
        const baseGrade = parseInt(grade.replace('-', ''));
        return baseGrade + 0.25;
    } else {
        return parseFloat(grade);
    }
}

function calculateSubjectGrade(grades, subject) {
    const schriftlich = (grades.schriftlich || []).filter(g => g).map(gradeToNumber).filter(g => g !== null);
    const muendlich = (grades.muendlich || []).filter(g => g).map(gradeToNumber).filter(g => g !== null);
    
    if (schriftlich.length === 0 && muendlich.length === 0) return '-';
    
    const avgSchriftlich = schriftlich.length > 0 
        ? schriftlich.reduce((a, b) => a + b, 0) / schriftlich.length 
        : 0;
    const avgMuendlich = muendlich.length > 0 
        ? muendlich.reduce((a, b) => a + b, 0) / muendlich.length 
        : 0;
    
    let weighted;
    if (schriftlich.length === 0) {
        weighted = avgMuendlich;
    } else if (muendlich.length === 0) {
        weighted = avgSchriftlich;
    } else {
        weighted = (avgSchriftlich * subject.schriftlich + avgMuendlich * subject.muendlich) / 100;
    }
    
    return weighted > 0 ? weighted.toFixed(2) : '-';
}

function roundGradeForCertificate(num) {
    if (!num && num !== 0) return '-';
    const firstDecimal = Math.floor((num * 10) % 10);
    if (firstDecimal >= 5) {
        return Math.ceil(num);
    } else {
        return Math.floor(num);
    }
}

// ============ MANUELLE NOTEN-ANPASSUNG ============

function editManualGrade(studentId, subjectId, calculatedGrade) {
    console.log('==========================================');
    console.log('editManualGrade called with:');
    console.log('  studentId:', studentId, 'type:', typeof studentId);
    console.log('  subjectId:', subjectId, 'type:', typeof subjectId);
    console.log('  calculatedGrade:', calculatedGrade);
    console.log('==========================================');
    
    const student = classData.students.find(s => s.id === studentId);
    const subject = classData.subjects.find(s => s.id === subjectId);
    
    console.log('Found student:', student?.vorname, student?.nachname, 'ID:', student?.id);
    console.log('Found subject:', subject?.name, 'ID:', subject?.id);
    console.log('All subjects:', classData.subjects.map(s => ({ id: s.id, name: s.name })));
    
    if (!student || !subject) {
        console.error('Student or subject not found!', { student, subject });
        alert('Fehler: Schüler oder Fach nicht gefunden!');
        return;
    }
    
    const manualKey = `${studentId}_${subjectId}`;
    const currentManual = classData.manualGrades[manualKey];
    
    console.log('Manual key:', manualKey);
    console.log('Current manual grade:', currentManual);
    console.log('All manual grades:', classData.manualGrades);
    
    const currentValue = currentManual !== undefined ? roundGradeForCertificate(currentManual) : 
                         (calculatedGrade !== '-' ? roundGradeForCertificate(parseFloat(calculatedGrade)) : '');
    
    // Erstelle Custom Modal statt prompt()
    showGradeEditModal(student, subject, calculatedGrade, currentValue, studentId, subjectId);
}

function showGradeEditModal(student, subject, calculatedGrade, currentValue, studentId, subjectId) {
    // WICHTIG: Altes Modal entfernen falls noch vorhanden!
    const oldModal = document.getElementById('modal-edit-grade');
    if (oldModal) {
        oldModal.remove();
    }
    
    const modal = document.createElement('div');
    modal.className = 'modal show';
    modal.id = 'modal-edit-grade';
    
    // WICHTIG: IDs als data-Attribute speichern für sicheren Zugriff
    modal.setAttribute('data-student-id', studentId);
    modal.setAttribute('data-subject-id', subjectId);
    
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">Note bearbeiten</div>
            <div style="margin-bottom: 1.5rem;">
                <strong>${escapeHtml(student.vorname)} ${escapeHtml(student.nachname)}</strong> in <strong>${escapeHtml(subject.name)}</strong>
            </div>
            <div style="background: var(--bg); padding: 1rem; border-radius: 8px; margin-bottom: 1.5rem;">
                <div style="margin-bottom: 0.5rem;">📊 Berechnete Note: <strong>${calculatedGrade}</strong> 
                    ${calculatedGrade !== '-' ? `(gerundet: <strong>${roundGradeForCertificate(parseFloat(calculatedGrade))}</strong>)` : ''}</div>
                <div>📝 Aktuelle Zeugnisnote: <strong>${currentValue || '-'}</strong></div>
            </div>
            <div class="form-group">
                <label>Neue Note eingeben (1-6) oder leer lassen für berechnete Note:</label>
                <input type="number" id="edit-grade-input" min="1" max="6" step="0.01" 
                       value="${currentValue}" 
                       style="font-size: 1.2rem; text-align: center;"
                       autofocus>
            </div>
            <div class="modal-footer">
                <button class="btn btn-primary" onclick="saveEditedGradeFromModal()">💾 Speichern</button>
                <button class="btn btn-secondary" onclick="clearManualGradeFromModal()">🔄 Zurück zur berechneten Note</button>
                <button class="btn btn-secondary" onclick="closeGradeEditModal()">❌ Abbrechen</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    
    // Focus auf Input
    setTimeout(() => {
        document.getElementById('edit-grade-input').focus();
        document.getElementById('edit-grade-input').select();
    }, 100);
}

async function saveEditedGradeFromModal() {
    const modal = document.getElementById('modal-edit-grade');
    const studentId = parseInt(modal.getAttribute('data-student-id'));
    const subjectId = parseInt(modal.getAttribute('data-subject-id'));
    
    await saveEditedGrade(studentId, subjectId);
}

async function clearManualGradeFromModal() {
    const modal = document.getElementById('modal-edit-grade');
    const studentId = parseInt(modal.getAttribute('data-student-id'));
    const subjectId = parseInt(modal.getAttribute('data-subject-id'));
    
    await clearManualGrade(studentId, subjectId);
}

async function saveEditedGrade(studentId, subjectId) {
    const input = document.getElementById('edit-grade-input');
    const value = input.value.trim();
    
    console.log('==========================================');
    console.log('saveEditedGrade called with:');
    console.log('  studentId:', studentId, 'type:', typeof studentId);
    console.log('  subjectId:', subjectId, 'type:', typeof subjectId);
    console.log('  value from input:', value);
    console.log('==========================================');
    
    const manualGrade = value === '' ? null : parseFloat(value);
    
    if (manualGrade !== null && (isNaN(manualGrade) || manualGrade < 1 || manualGrade > 6)) {
        alert('Bitte geben Sie eine gültige Note zwischen 1 und 6 ein!');
        return;
    }
    
    console.log('Saving to backend - studentId:', studentId, 'subjectId:', subjectId, 'grade:', manualGrade);
    
    try {
        await window.electronAPI.setManualGrade(studentId, subjectId, manualGrade);
        
        const manualKey = `${studentId}_${subjectId}`;
        console.log('Manual key for local storage:', manualKey);
        
        if (manualGrade === null) {
            console.log('Deleting manual grade with key:', manualKey);
            delete classData.manualGrades[manualKey];
        } else {
            console.log('Setting manual grade:', manualKey, '=', manualGrade);
            classData.manualGrades[manualKey] = manualGrade;
        }
        
        console.log('Manual grades after save:', classData.manualGrades);
        
        closeGradeEditModal();
        await refreshOverviewViews();
        showToast('Note aktualisiert!');
        
        // Update Warnung wenn aktueller Schüler betroffen ist
        if (studentId === currentStudent) {
            await updateNotensprungWarning(subjectId);
        }
    } catch (error) {
        showToast('Fehler beim Speichern', 'error');
        console.error('Error:', error);
    }
}

async function clearManualGrade(studentId, subjectId) {
    try {
        await window.electronAPI.setManualGrade(studentId, subjectId, null);
        
        const manualKey = `${studentId}_${subjectId}`;
        delete classData.manualGrades[manualKey];
        
        closeGradeEditModal();
        await refreshOverviewViews();
        showToast('Note zurückgesetzt auf berechneten Wert!');
    } catch (error) {
        showToast('Fehler', 'error');
        console.error('Error:', error);
    }
}

// Übersicht neu zeichnen – je nachdem, welche Ansicht gerade offen ist
async function refreshOverviewViews() {
    if (overviewMode === 'einzeln') {
        const sel = document.getElementById('overview-student-select');
        if (sel && sel.value) await showOverview();
    } else {
        await showAllStudentsOverview();
    }
}

function closeGradeEditModal() {
    const modal = document.getElementById('modal-edit-grade');
    if (modal) {
        modal.remove();
    }
}

// Globale Funktionen
window.saveEditedGrade = saveEditedGrade;
window.clearManualGrade = clearManualGrade;
window.closeGradeEditModal = closeGradeEditModal;
window.saveEditedGradeFromModal = saveEditedGradeFromModal;
window.clearManualGradeFromModal = clearManualGradeFromModal;

// ============ ÜBERSICHT MIT DROPDOWN ============

function renderOverviewSelect() {
    const select = document.getElementById('overview-student-select');
    const activeStudents = getActiveStudents(); // NUR AKTIVE!
    select.innerHTML = '<option value="">-- Schüler wählen --</option>' + 
        activeStudents.map(s => `<option value="${s.id}">${escapeHtml(s.vorname)} ${escapeHtml(s.nachname)}</option>`).join('');
}


// DROPDOWN-ÜBERSICHT FÜR EINZELNEN SCHÜLER
async function showOverview() {
    const studentId = parseInt(document.getElementById('overview-student-select').value);
    const content = document.getElementById('overview-content');
    
    if (!studentId) {
        content.innerHTML = '';
        return;
    }
    
    const student = classData.students.find(s => s.id === studentId);
    await loadGrades(studentId);
    classData.manualGrades = await window.electronAPI.getManualGrades(currentClass);
    const grades = classData.grades[studentId] || {};
    
    const cards = classData.subjects.map(subject => {
        const calculated = calculateSubjectGrade(grades[subject.id] || { schriftlich: [], muendlich: [] }, subject);
        const manualGrade = classData.manualGrades[`${studentId}_${subject.id}`];
        const isManual = manualGrade !== undefined && manualGrade !== null;
        const certificateGrade = isManual ? roundGradeForCertificate(manualGrade)
            : (calculated !== '-' ? roundGradeForCertificate(parseFloat(calculated)) : '-');
        
        return `
            <div class="grade-card" style="cursor: pointer;" title="Klicken, um die Zeugnisnote anzupassen"
                 onclick="editManualGrade(${studentId}, ${subject.id}, '${String(calculated).replace(/'/g, "\\'")}')">
                <div class="grade-card-subject">${escapeHtml(subject.name)}</div>
                <div class="grade-card-value">${calculated}</div>
                <div style="font-size: 0.9rem; opacity: 0.9; margin-top: 0.5rem;">
                    Im Zeugnis: <strong>${certificateGrade}</strong>${isManual ? ' ✏️ angepasst' : ''}
                </div>
            </div>
        `;
    }).join('');
    
    content.innerHTML = `<p class="info-text" style="margin-bottom: 1rem;">💡 Klicken Sie auf ein Fach, um die Zeugnisnote anzupassen (pädagogische Freiheit)</p><div class="grade-summary">${cards}</div>`;
}

// Tabellen-Übersicht für alle Schüler
async function showAllStudentsOverview() {
    const container = document.getElementById('overview-table');
    
    const activeStudents = getActiveStudents(); // NUR AKTIVE!
    
    if (activeStudents.length === 0 || classData.subjects.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-icon">📊</div><p>Bitte erst Schüler und Fächer hinzufügen</p></div>';
        return;
    }
    
    // Lade manuelle Noten
    try {
        classData.manualGrades = await window.electronAPI.getManualGrades(currentClass);
    } catch (error) {
        console.error('Fehler:', error);
    }
    
    let html = `
        <table>
            <thead>
                <tr>
                    <th>Schüler</th>
                    ${classData.subjects.map(s => `<th>${escapeHtml(s.name)}</th>`).join('')}
                </tr>
            </thead>
            <tbody>
    `;
    
    for (const student of activeStudents) { // NUR AKTIVE!
        await loadGrades(student.id);
        const studentGrades = classData.grades[student.id] || {};
        
        html += `<tr><td>${escapeHtml(student.vorname)} ${escapeHtml(student.nachname)}</td>`;
        
        for (const subject of classData.subjects) {
            const subjectGrades = studentGrades[subject.id] || { schriftlich: [], muendlich: [] };
            const calculated = calculateSubjectGrade(subjectGrades, subject);
            const manualKey = `${student.id}_${subject.id}`;
            const manualGrade = classData.manualGrades[manualKey];
            
            const finalGrade = manualGrade !== undefined ? manualGrade : 
                               (calculated !== '-' ? parseFloat(calculated) : '-');
            const displayGrade = finalGrade !== '-' ? roundGradeForCertificate(finalGrade) : '-';
            
            const gradeClass = displayGrade !== '-' ? `grade-${displayGrade}` : '';
            const isManual = manualGrade !== undefined;
            
            // WICHTIG: IDs für onclick müssen eindeutig sein
            const studentIdStr = student.id;
            const subjectIdStr = subject.id;
            const calculatedStr = calculated.toString().replace(/'/g, "\\'");
            
            html += `
                <td>
                    <span class="grade-badge ${gradeClass}"
                          style="${isManual ? 'border: 2px solid var(--warning); cursor: pointer;' : 'cursor: pointer;'}"
                          onclick="window.editManualGrade(${studentIdStr}, ${subjectIdStr}, '${calculatedStr}')">
                        ${displayGrade}
                    </span>
                    ${isManual ? '<div style="font-size: 0.75rem; color: var(--warning); margin-top: 0.25rem;">✏️ angepasst</div>' : ''}
                </td>
            `;
        }
        
        html += `</tr>`;
    }
    
    html += `</tbody></table>`;
    container.innerHTML = html;
}

// WICHTIG: Globale Funktionen für onclick in HTML
window.editManualGrade = editManualGrade;

// ============ PDF EXPORT ============

async function exportAllCertificates() {
    if (!(await ensureSchulDaten())) return;
    const exportStudents = getActiveStudents(); // archivierte Schüler bekommen kein Zeugnis
    if (exportStudents.length === 0) {
        alert('Keine Schüler vorhanden!');
        return;
    }
    
    if (!confirm(`${exportStudents.length} Zeugnisse als PDF erstellen?`)) return;
    
    // Prüfe ob jsPDF verfügbar ist
    if (typeof window.jspdf === 'undefined') {
        alert('PDF-Bibliothek konnte nicht geladen werden. Bitte Seite neu laden!');
        return;
    }
    
    showToast('PDF wird erstellt...', 'info');
    
    try {
        // Noten UND manuell angepasste Zeugnisnoten laden (sonst wird die berechnete Note gedruckt)
        await loadAllClassGrades();
        
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF();
        
        for (let i = 0; i < exportStudents.length; i++) {
            if (i > 0) pdf.addPage();
            addCertificatePage(pdf, exportStudents[i]);
        }
        
        pdf.save(`Zeugnisse.pdf`);
        showToast('PDF erfolgreich erstellt!');
    } catch (error) {
        console.error('Export error:', error);
        showToast('Fehler beim PDF-Export: ' + error.message, 'error');
    }
}

async function exportSingleCertificate() {
    if (!(await ensureSchulDaten())) return;
    const exportStudents = getActiveStudents();
    if (exportStudents.length === 0) {
        alert('Keine Schüler vorhanden!');
        return;
    }
    
    const studentOptions = exportStudents.map(s => 
        `<option value="${s.id}">${escapeHtml(s.vorname)} ${escapeHtml(s.nachname)}</option>`
    ).join('');
    
    const modal = document.createElement('div');
    modal.className = 'modal show';
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">Schüler auswählen</div>
            <div class="form-group">
                <label>Schüler</label>
                <select id="export-single-student" class="select-large">${studentOptions}</select>
            </div>
            <div class="modal-footer">
                <button class="btn btn-primary" onclick="doExportSingle()">Erstellen</button>
                <button class="btn btn-secondary" onclick="this.closest('.modal').remove()">Abbrechen</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
}

async function doExportSingle() {
    console.log('doExportSingle called');
    
    if (typeof window.jspdf === 'undefined') {
        alert('PDF-Bibliothek konnte nicht geladen werden. Bitte Seite neu laden!');
        return;
    }
    
    try {
        const studentId = parseInt(document.getElementById('export-single-student').value);
        const student = classData.students.find(s => s.id === studentId);
        
        console.log('Export student:', student);
        
        if (!student) {
            alert('Schüler nicht gefunden!');
            return;
        }
        
        await loadGrades(studentId);
        classData.manualGrades = await window.electronAPI.getManualGrades(currentClass);
        
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF();
        
        addCertificatePage(pdf, student);
        pdf.save(`Zeugnis_${student.vorname}_${student.nachname}.pdf`);
        
        // Schließe Modal (finde das richtige Modal das die Schülerauswahl enthält)
        const modal = document.getElementById('export-single-student')?.closest('.modal');
        if (modal) {
            modal.remove();
        } else {
            // Fallback: Entferne alle Modals mit Schülerauswahl
            document.querySelectorAll('.modal').forEach(m => {
                if (m.querySelector('#export-single-student')) {
                    m.remove();
                }
            });
        }
        
        showToast('PDF erfolgreich erstellt!');
    } catch (error) {
        console.error('Export single error:', error);
        alert('Fehler beim PDF-Export: ' + error.message);
    }
}

// Export-Funktionen global machen
window.exportAllCertificates = exportAllCertificates;
window.exportSingleCertificate = exportSingleCertificate;
window.doExportSingle = doExportSingle;
window.exportOverviewList = exportOverviewList;

// Übersichtsliste exportieren (HTML → PDF)
async function exportOverviewList() {
    if (classData.students.length === 0) {
        alert('Keine Schüler vorhanden!');
        return;
    }
    
    showToast('Übersichtsliste wird erstellt...', 'info');
    
    try {
        // Hole Klassenname
        const classes = await window.electronAPI.getClasses(currentUser.id);
        const currentClassData = classes.find(c => c.id === currentClass);
        const className = currentClassData ? currentClassData.name : 'Klasse';
        
        // Lade Archiv für alle Halbjahres-Noten
        const archive = await window.electronAPI.getArchivedGrades(currentClass);
        
        // Lade aktuelle Noten
        for (const student of classData.students) {
            await loadGrades(student.id);
        }
        classData.manualGrades = await window.electronAPI.getManualGrades(currentClass);
        
        // Ermittle aktuelle Klassenstufe der Schüler
        const activeStudents = getActiveStudents();
        const currentGrade = activeStudents.length > 0 ? activeStudents[0].jahrgangsstufe : 2;
        const previousGrade = currentGrade - 1;
        // Wurde das Halbjahr dieser Jahrgangsstufe schon abgeschlossen? Sonst stehen die aktuellen Noten unter 1.HJ.
        const halbjahrAbgeschlossen = archive.some(a => a.periode === 'halbjahr' && a.jahrgangsstufe === currentGrade && a.student_id);

        const heute = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' });
        
        // Baue HTML-Tabelle
        let html = `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <style>
                @page {
                    size: A4 landscape;
                    margin: 15mm;
                }
                body {
                    font-family: Arial, sans-serif;
                    margin: 0;
                    padding: 20px;
                }
                h1 {
                    text-align: center;
                    font-size: 18pt;
                    margin-bottom: 5px;
                }
                .subtitle {
                    text-align: center;
                    font-size: 10pt;
                    color: #666;
                    margin-bottom: 20px;
                }
                table {
                    width: 100%;
                    border-collapse: collapse;
                    font-size: 9pt;
                }
                th, td {
                    border: 1px solid #ccc;
                    padding: 6px;
                    text-align: center;
                }
                th {
                    background-color: #f0f0f0;
                    font-weight: bold;
                }
                .name-col {
                    text-align: left;
                    width: 120px;
                }
                .prev-year {
                    background-color: #e6f2ff;
                }
                .curr-year {
                    background-color: #e6ffe6;
                }
                .header-subject {
                    background-color: #d0d0d0;
                    font-weight: bold;
                }
                .header-grade {
                    background-color: #e8e8e8;
                    font-size: 8pt;
                }
                .header-hj {
                    background-color: #f0f0f0;
                    font-size: 7pt;
                }
                tr:nth-child(even) {
                    background-color: #fafafa;
                }
                .legend {
                    margin-top: 10px;
                    font-size: 8pt;
                    color: #666;
                    font-style: italic;
                }
            </style>
        </head>
        <body>
            <h1>Notenübersicht ${className}</h1>
            <div class="subtitle">Stand: ${heute}`;
        
        if (previousGrade >= 1) {
            html += ` • Klasse ${previousGrade} und ${currentGrade}`;
        } else {
            html += ` • Klasse ${currentGrade}`;
        }
        
        html += `</div>
            <table>
                <thead>
                    <tr class="header-subject">
                        <th rowspan="3" class="name-col">Name</th>`;
        
        // Header: Fächer
        classData.subjects.forEach(subject => {
            const colspan = previousGrade >= 1 ? 4 : 2;
            html += `<th colspan="${colspan}">${escapeHtml(subject.name)}</th>`;
        });
        
        html += `</tr><tr class="header-grade">`;
        
        // Header: Klassenstufen
        classData.subjects.forEach(subject => {
            if (previousGrade >= 1) {
                html += `<th colspan="2" class="prev-year">Kl.${previousGrade}</th>`;
                html += `<th colspan="2" class="curr-year">Kl.${currentGrade}</th>`;
            } else {
                html += `<th colspan="2" class="curr-year">Kl.${currentGrade}</th>`;
            }
        });
        
        html += `</tr><tr class="header-hj">`;
        
        // Header: Halbjahre
        classData.subjects.forEach(subject => {
            if (previousGrade >= 1) {
                html += `<th class="prev-year">1.HJ</th><th class="prev-year">2.HJ</th>`;
                html += `<th class="curr-year">1.HJ</th><th class="curr-year">2.HJ</th>`;
            } else {
                html += `<th class="curr-year">1.HJ</th><th class="curr-year">2.HJ</th>`;
            }
        });
        
        html += `</tr></thead><tbody>`;
        
        // Datenzeilen
        for (const student of activeStudents) {
            html += `<tr><td class="name-col">${escapeHtml(student.vorname)} ${escapeHtml(student.nachname)}</td>`;
            
            for (const subject of classData.subjects) {
                if (previousGrade >= 1) {
                    // Vorjahr 1.HJ
                    const prevHJ1 = archive.find(a => 
                        a.student_id === student.id && 
                        a.subject_id === subject.id && 
                        a.periode === 'halbjahr' &&
                        a.jahrgangsstufe === previousGrade
                    );
                    let prevHJ1Note = '-';
                    if (prevHJ1) {
                        if (prevHJ1.manual_grade !== undefined && prevHJ1.manual_grade !== null) {
                            prevHJ1Note = String(roundGradeForCertificate(prevHJ1.manual_grade));
                        } else if (prevHJ1.noten_schriftlich.length > 0 || prevHJ1.noten_muendlich.length > 0) {
                            const calc = calculateSubjectGrade({
                                schriftlich: prevHJ1.noten_schriftlich,
                                muendlich: prevHJ1.noten_muendlich
                            }, subject);
                            prevHJ1Note = calc !== '-' ? String(roundGradeForCertificate(parseFloat(calc))) : '-';
                        }
                    }
                    
                    // Vorjahr 2.HJ
                    const prevHJ2 = archive.find(a => 
                        a.student_id === student.id && 
                        a.subject_id === subject.id && 
                        a.periode === 'jahr' &&
                        a.jahrgangsstufe === previousGrade
                    );
                    let prevHJ2Note = '-';
                    if (prevHJ2) {
                        if (prevHJ2.manual_grade !== undefined && prevHJ2.manual_grade !== null) {
                            prevHJ2Note = String(roundGradeForCertificate(prevHJ2.manual_grade));
                        } else if (prevHJ2.noten_schriftlich.length > 0 || prevHJ2.noten_muendlich.length > 0) {
                            const calc = calculateSubjectGrade({
                                schriftlich: prevHJ2.noten_schriftlich,
                                muendlich: prevHJ2.noten_muendlich
                            }, subject);
                            prevHJ2Note = calc !== '-' ? String(roundGradeForCertificate(parseFloat(calc))) : '-';
                        }
                    }
                    
                    html += `<td class="prev-year">${prevHJ1Note}</td><td class="prev-year">${prevHJ2Note}</td>`;
                }
                
                // Aktuell 1.HJ
                const currHJ1 = archive.find(a => 
                    a.student_id === student.id && 
                    a.subject_id === subject.id && 
                    a.periode === 'halbjahr' &&
                    a.jahrgangsstufe === currentGrade
                );
                let currHJ1Note = '-';
                if (currHJ1) {
                    if (currHJ1.manual_grade !== undefined && currHJ1.manual_grade !== null) {
                        currHJ1Note = String(roundGradeForCertificate(currHJ1.manual_grade));
                    } else if (currHJ1.noten_schriftlich.length > 0 || currHJ1.noten_muendlich.length > 0) {
                        const calc = calculateSubjectGrade({
                            schriftlich: currHJ1.noten_schriftlich,
                            muendlich: currHJ1.noten_muendlich
                        }, subject);
                        currHJ1Note = calc !== '-' ? String(roundGradeForCertificate(parseFloat(calc))) : '-';
                    }
                }
                
                // Aktuell 2.HJ
                const studentGrades = classData.grades[student.id] || {};
                const subjectGrades = studentGrades[subject.id] || { schriftlich: [], muendlich: [] };
                const manualKey = `${student.id}_${subject.id}`;
                const manualGrade = classData.manualGrades[manualKey];
                
                let currHJ2Note = '-';
                let aktuelleNotenVorhanden = false;
                if (manualGrade !== undefined && manualGrade !== null) {
                    currHJ2Note = String(roundGradeForCertificate(manualGrade));
                    aktuelleNotenVorhanden = true;
                } else if (subjectGrades.schriftlich.length > 0 || subjectGrades.muendlich.length > 0) {
                    const calc = calculateSubjectGrade(subjectGrades, subject);
                    currHJ2Note = calc !== '-' ? String(roundGradeForCertificate(parseFloat(calc))) : '-';
                    aktuelleNotenVorhanden = true;
                } else {
                    const currHJ2 = archive.find(a =>
                        a.student_id === student.id &&
                        a.subject_id === subject.id &&
                        a.periode === 'jahr' &&
                        a.jahrgangsstufe === currentGrade
                    );
                    if (currHJ2) {
                        if (currHJ2.manual_grade !== undefined && currHJ2.manual_grade !== null) {
                            currHJ2Note = String(roundGradeForCertificate(currHJ2.manual_grade));
                        } else if (currHJ2.noten_schriftlich.length > 0 || currHJ2.noten_muendlich.length > 0) {
                            const calc = calculateSubjectGrade({
                                schriftlich: currHJ2.noten_schriftlich,
                                muendlich: currHJ2.noten_muendlich
                            }, subject);
                            currHJ2Note = calc !== '-' ? String(roundGradeForCertificate(parseFloat(calc))) : '-';
                        }
                    }
                }

                // Halbjahr dieser Jahrgangsstufe noch nicht abgeschlossen → die aktuellen Noten sind Noten des 1. Halbjahres
                if (!halbjahrAbgeschlossen && aktuelleNotenVorhanden && currHJ1Note === '-') {
                    currHJ1Note = currHJ2Note;
                    currHJ2Note = '-';
                }

                html += `<td class="curr-year">${currHJ1Note}</td><td class="curr-year">${currHJ2Note}</td>`;
            }
            
            html += `</tr>`;
        }
        
        html += `</tbody></table>`;
        
        // Legende
        if (previousGrade >= 1) {
            html += `<div class="legend">Kl.${previousGrade} = Klasse ${previousGrade} (Vorjahr) • Kl.${currentGrade} = Klasse ${currentGrade} (aktuell) • 1.HJ = 1. Halbjahr • 2.HJ = 2. Halbjahr • - = keine Note</div>`;
        } else {
            html += `<div class="legend">Kl.${currentGrade} = Klasse ${currentGrade} • 1.HJ = 1. Halbjahr • 2.HJ = 2. Halbjahr • - = keine Note</div>`;
        }
        
        html += `</body></html>`;
        
        // Sende HTML an Main-Prozess für PDF-Konvertierung
        const result = await window.electronAPI.generatePDFFromHTML(html, `Notenuebersicht_${className}.pdf`);
        
        if (result.success) {
            showToast(result.printView ? 'Notenübersicht geöffnet – mit „Drucken / als PDF sichern" speichern' : 'PDF erfolgreich erstellt!');
        } else {
            showToast('Fehler beim PDF-Export: ' + result.error, 'error');
        }
        
    } catch (error) {
        console.error('Export overview error:', error);
        showToast('Fehler beim Export: ' + error.message, 'error');
    }
}
function addCertificatePage(pdf, student) {
    const studentGrades = classData.grades[student.id] || {};
    
    // Sichere Abfrage aller Felder
    const typEl = document.getElementById('export-typ');
    const datumEl = document.getElementById('export-datum');
    
    if (!typEl) {
        throw new Error('Export-Formular nicht gefunden! Bitte öffnen Sie erst den Tab "Zeugnisse".');
    }
    
    // SCHULDATEN (bei der Ersteinrichtung eingetragen, nur auf dem Gerät gespeichert)
    const schulname = schulDaten.schulname || '';
    const ort = schulDaten.ort || '';
    
    // AUTOMATISCHES SCHULJAHR berechnen
    const heute = new Date();
    const jahr = heute.getFullYear();
    const monat = heute.getMonth(); // 0-11
    // Schuljahr wechselt im August (Monat 7)
    const schuljahr = monat >= 7 ? `${jahr}/${jahr + 1}` : `${jahr - 1}/${jahr}`;
    
    const typ = typEl.value || 'jahr';
    const datumInput = datumEl ? datumEl.value : '';
    const datum = datumInput ? new Date(datumInput).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : 
                  new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
    
    // === HEADER (GRÖßER) ===
    pdf.setFontSize(18);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(80, 80, 80);
    pdf.text(schulname, 105, 18, { align: 'center' });
    
    pdf.setFontSize(13);
    pdf.setFont('helvetica', 'normal');
    pdf.text(ort, 105, 26, { align: 'center' });
    
    pdf.setFontSize(10);
    if (schulDaten.zusatz) pdf.text(schulDaten.zusatz, 105, 32, { align: 'center' });
    
    // Trennlinie
    pdf.setLineWidth(0.8);
    pdf.setDrawColor(0, 0, 0);
    pdf.line(20, 36, 190, 36);
    
    // Jahrgangsstufe und Schuljahr
    pdf.setFontSize(10);
    pdf.setTextColor(0, 0, 0);
    pdf.text(`Jahrgangsstufe ${student.jahrgangsstufe || 2}`, 20, 43);
    pdf.text(`Schuljahr ${schuljahr}`, 190, 43, { align: 'right' });
    
    // === ZEUGNIS TITEL (GRÖßER) ===
    let y = 58;
    pdf.setFontSize(22);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Z e u g n i s', 105, y, { align: 'center' });
    
    y += 12;
    pdf.setFontSize(11);
    pdf.setFont('helvetica', 'normal');
    pdf.text('für', 105, y, { align: 'center' });
    
    // === BLAUER NAMENS-KASTEN (HELLER & LÄNGER) ===
    y += 5;
    pdf.setFillColor(200, 230, 240); // HELLERES Blau
    pdf.rect(50, y, 110, 9, 'F'); // LÄNGER
    pdf.setFontSize(14);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(0, 0, 0);
    pdf.text(`${student.vorname} ${student.nachname}`, 105, y + 6.5, { align: 'center' });
    
    // === ARBEITS- UND SOZIALVERHALTEN (GRÖßER) ===
    y += 20;
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'normal');
    
    const arbeitGrade = getSubjectGrade(student, 'Arbeitsverhalten');
    const sozialGrade = getSubjectGrade(student, 'Sozialverhalten');
    
    // Arbeitsverhalten mit Punkten
    pdf.text('Arbeitsverhalten', 20, y);
    const arbeitWidth = pdf.getTextWidth('Arbeitsverhalten');
    pdf.setFontSize(8);
    let dotX = 20 + arbeitWidth + 1;
    while (dotX < 85) {
        pdf.text('.', dotX, y);
        dotX += 2;
    }
    pdf.setFontSize(10);
    pdf.setFillColor(200, 230, 240); // Blaue Hinterlegung für Note
    pdf.rect(86, y - 4, 14, 6, 'F');
    pdf.text(arbeitGrade, 93, y, { align: 'center' });
    
    // Sozialverhalten mit Punkten
    pdf.text('Sozialverhalten', 110, y);
    const sozialWidth = pdf.getTextWidth('Sozialverhalten');
    pdf.setFontSize(8);
    dotX = 110 + sozialWidth + 1;
    while (dotX < 175) {
        pdf.text('.', dotX, y);
        dotX += 2;
    }
    pdf.setFontSize(10);
    pdf.setFillColor(200, 230, 240); // Blaue Hinterlegung für Note
    pdf.rect(176, y - 4, 14, 6, 'F');
    pdf.text(sozialGrade, 183, y, { align: 'center' });
    
    // === PFLICHTUNTERRICHT HEADER ===
    y += 12;
    pdf.setFont('helvetica', 'bold');
    pdf.text('PFLICHTUNTERRICHT', 105, y, { align: 'center' });
    
    // === FÄCHER IN 2 SPALTEN (GRÖßER & MIT PUNKTEN) ===
    y += 8;
    pdf.setFont('helvetica', 'normal');
    
    // Linke Spalte
    const leftColumn = ['Religion/Ethik', 'Deutsch', 'Sachunterricht', 'Mathematik'];
    // Rechte Spalte  
    const rightColumn = ['Kunst/Werken/Textiles Gestalten', 'Musik', 'Sport'];
    
    // Englisch für Klasse 3+4 - AUF DER RECHTEN SEITE nach Sport
    if ((student.jahrgangsstufe || 2) >= 3) {
        rightColumn.push('Einführung in eine Fremdsprache: Englisch'); // Ans Ende der rechten Spalte!
    }
    
    const maxRows = Math.max(leftColumn.length, rightColumn.length);
    
    for (let i = 0; i < maxRows; i++) {
        const rowY = y + (i * 7);
        
        // Linke Spalte
        if (i < leftColumn.length) {
            const fachName = leftColumn[i];
            const note = getSubjectGrade(student, fachName);
            pdf.text(fachName, 20, rowY);
            
            // Punkte nach Fachname
            const fachWidth = pdf.getTextWidth(fachName);
            pdf.setFontSize(8);
            let dotX = 20 + fachWidth + 1;
            while (dotX < 85) {
                pdf.text('.', dotX, rowY);
                dotX += 2;
            }
            pdf.setFontSize(10);
            
            // Blaue Box für Note
            pdf.setFillColor(200, 230, 240);
            pdf.rect(86, rowY - 4, 14, 6, 'F');
            pdf.text(note, 93, rowY, { align: 'center' });
        }
        
        // Rechte Spalte
        if (i < rightColumn.length) {
            const fachName = rightColumn[i];
            const note = getSubjectGrade(student, fachName);
            
            // Spezialbehandlung für Englisch: 2 Zeilen
            if (fachName.includes('Fremdsprache')) {
                pdf.setFontSize(9);
                pdf.text('Einführung in eine', 110, rowY - 2);
                pdf.text('Fremdsprache: Englisch', 110, rowY + 3);
                
                // Punkte nach der zweiten Zeile
                const fachWidth = pdf.getTextWidth('Fremdsprache: Englisch');
                pdf.setFontSize(8);
                let dotX = 110 + fachWidth + 1;
                while (dotX < 175) {
                    pdf.text('.', dotX, rowY + 3);
                    dotX += 2;
                }
                pdf.setFontSize(10);
                
                // Blaue Box für Note (mittig zwischen beiden Zeilen)
                pdf.setFillColor(200, 230, 240);
                pdf.rect(176, rowY - 3, 14, 6, 'F');
                pdf.text(note, 183, rowY + 1, { align: 'center' });
                
                // Sternchen *) bei Englisch
                if ((student.jahrgangsstufe || 2) >= 3) {
                    pdf.setFontSize(7);
                    pdf.text('*)', 191, rowY);
                    pdf.setFontSize(10);
                }
            } else {
                // Normale einzeilige Fächer
                pdf.text(fachName, 110, rowY);
                
                // Punkte nach Fachname
                const fachWidth = pdf.getTextWidth(fachName);
                pdf.setFontSize(8);
                let dotX = 110 + fachWidth + 1;
                while (dotX < 175) {
                    pdf.text('.', dotX, rowY);
                    dotX += 2;
                }
                pdf.setFontSize(10);
                
                // Blaue Box für Note
                pdf.setFillColor(200, 230, 240);
                pdf.rect(176, rowY - 4, 14, 6, 'F');
                pdf.text(note, 183, rowY, { align: 'center' });
            }
        }
    }
    
    // === BEMERKUNGEN (KOMPLETT WEIß, KEIN RAHMEN) ===
    y += (maxRows * 7) + 10;
    pdf.setFont('helvetica', 'bold');
    pdf.text('Bemerkungen:', 20, y);
    
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    
    if (student.bemerkungen && student.bemerkungen.trim()) {
        y += 6; // Neue Zeile für Bemerkungstext
        const lines = pdf.splitTextToSize(student.bemerkungen, 165);
        pdf.text(lines, 20, y);
        y += lines.length * 5; // Dynamischer Abstand je nach Text
    } else {
        // Wenn leer: "Keine" in gleicher Zeile
        pdf.text('Keine', 60, y); // X=60 (nach "Bemerkungen:")
        y += 5; // Abstand für eine Zeile
    }
    
    // === DEUTSCH BEIBLATT HINWEIS (GRÖßERER ABSTAND) ===
    y += 15; // ABSTAND nach Bemerkungen
    pdf.setFontSize(9);
    pdf.setFont('helvetica', 'normal');
    pdf.text('Die Kommentierung der Leistungen im Fach Deutsch erfolgt auf einem Beiblatt zum Zeugnis.', 20, y);
    
    // === VERSÄUMNISSE (GRÖßER) ===
    y += 10;
    pdf.setFontSize(10);
    const tage = student.versaeumnisse_tage || 0;
    const stunden = student.versaeumnisse_stunden || 0;
    const tageUnent = student.versaeumnisse_tage_unentschuldigt || 0;
    const stundenUnent = student.versaeumnisse_stunden_unentschuldigt || 0;
    
    pdf.text(`Versäumnisse:    ${tage} Tag/e    ${stunden} Stunde/n, davon    ${tageUnent} Tag/e    ${stundenUnent} Stunde/n unentschuldigt`, 20, y);
    
    // === VERSETZUNG (GRÖßER) ===
    y += 10;
    const pronomen = student.geschlecht === 'junge' ? 'Er' : (student.geschlecht === 'maedchen' ? 'Sie' : 'Das Kind');
    const naechsteKlasse = (student.jahrgangsstufe || 2) + 1;
    const versetzungsText = student.versetzt ? 'versetzt' : 'nicht versetzt';
    pdf.setFont('helvetica', 'bold');
    pdf.text(`${pronomen} wird in die Jahrgangsstufe ${naechsteKlasse} ${versetzungsText}.`, 20, y);
    
    // === ORT UND DATUM (GRÖßER) ===
    y += 15;
    pdf.setFont('helvetica', 'normal');
    pdf.text(`${ort}, ${datum}`, 20, y);
    
    // === UNTERSCHRIFTEN - FESTE POSITION GANZ UNTEN ===
    y = 238; // FESTE Position für Unterschriften
    
    // Nur 2 Linien oben: Klassenlehrer & Schulleiter (GEPUNKTET)
    pdf.setDrawColor(0, 0, 0);
    drawDottedLine(pdf, 20, y, 80, y);      // Klassenlehrer
    drawDottedLine(pdf, 110, y, 170, y);    // Schulleiter
    
    y += 5;
    pdf.setFontSize(9);
    pdf.text('Klassenlehrer/in', 20, y);
    pdf.text('Schulleiter/in', 110, y);
    
    // === KENNTNIS GENOMMEN (DARUNTER) ===
    y += 15;
    pdf.text('Kenntnis genommen:', 20, y);
    
    y += 8;
    // 2 Linien nebeneinander für Eltern (GEPUNKTET)
    drawDottedLine(pdf, 70, y, 120, y);     // Ort und Datum
    drawDottedLine(pdf, 130, y, 190, y);    // Unterschrift Erziehungsberechtigte
    
    y += 5;
    pdf.setFontSize(8);
    pdf.text('Ort und Datum', 70, y);
    pdf.text('Unterschrift eines Erziehungsberechtigten', 130, y);
    
    // === ENGLISCH HINWEIS (GANZ UNTEN, ÜBER NOTENSTUFEN) ===
    if ((student.jahrgangsstufe || 2) >= 3) {
        pdf.setFontSize(7.5);
        pdf.setFont('helvetica', 'normal');
        pdf.text('*) Die Leistungen in der Fremdsprache bleiben bei der Versetzungsentscheidung unberücksichtigt.', 105, 275, { align: 'center' });
    }
    
    // === NOTENSTUFEN LEGENDE (GANZ UNTEN) ===
    pdf.setFontSize(7.5);
    pdf.setFont('helvetica', 'normal');
    pdf.text('Notenstufen: 1 = sehr gut, 2 = gut, 3 = befriedigend, 4 = ausreichend, 5 = mangelhaft, 6 = ungenügend', 105, 280, { align: 'center' });
    pdf.text('mgEg = mit gutem Erfolg teilgenommen, mErfolg = mit Erfolg teilgenommen, tg = teilgenommen', 105, 285, { align: 'center' });
}

// Hilfsfunktion für gepunktete Linien
function drawDottedLine(pdf, x1, y1, x2, y2) {
    const dotSpacing = 1.5; // Abstand zwischen Punkten
    const dotSize = 0.3;    // Größe der Punkte
    const distance = x2 - x1;
    const numDots = Math.floor(distance / dotSpacing);
    
    pdf.setFillColor(0, 0, 0);
    for (let i = 0; i < numDots; i++) {
        const x = x1 + (i * dotSpacing);
        pdf.circle(x, y1, dotSize, 'F'); // 'F' = gefüllt
    }
}

// Hilfsfunktion um Note für ein Fach zu holen
function getSubjectGrade(student, subjectName) {
    // Im Zeugnis heißt das Fach „Einführung in eine Fremdsprache: Englisch", in der Fächerliste „Englisch"
    const lookupName = /Fremdsprache:\s*Englisch/.test(subjectName) ? 'Englisch' : subjectName;
    const subject = classData.subjects.find(s => s.name === lookupName);
    if (!subject) return '-';
    
    const studentGrades = classData.grades[student.id] || {};
    const subjectGrades = studentGrades[subject.id] || { schriftlich: [], muendlich: [] };
    const calculated = calculateSubjectGrade(subjectGrades, subject);
    
    const manualKey = `${student.id}_${subject.id}`;
    const manualGrade = classData.manualGrades[manualKey];
    
    const finalGrade = manualGrade !== undefined ? manualGrade : 
                       (calculated !== '-' ? parseFloat(calculated) : '-');
    const displayGrade = finalGrade !== '-' ? roundGradeForCertificate(finalGrade) : '-';
    
    return displayGrade.toString();
}


// ============ HILFSFUNKTIONEN ============

function generateSchoolYears() {
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth(); // 0-11
    
    // Wenn wir nach August sind (Monat >= 8), dann ist das aktuelle Schuljahr schon gestartet
    const startYear = currentMonth >= 7 ? currentYear : currentYear - 1;
    
    const years = [];
    
    // 1 Jahr zurück, aktuelles Jahr, 4 Jahre voraus = 6 Jahre total
    for (let i = -1; i <= 4; i++) {
        const year1 = startYear + i;
        const year2 = year1 + 1;
        years.push(`${year1}/${year2}`);
    }
    
    return years;
}

function populateSchoolYearDropdown(selectId, selectedValue = null) {
    const select = document.getElementById(selectId);
    if (!select) return;
    
    const years = generateSchoolYears();
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth();
    const currentSchoolYear = currentMonth >= 7 ? 
        `${currentYear}/${currentYear + 1}` : 
        `${currentYear - 1}/${currentYear}`;
    
    select.innerHTML = years.map(year => 
        `<option value="${year}" ${(selectedValue === year) || (!selectedValue && year === currentSchoolYear) ? 'selected' : ''}>
            ${year}
        </option>`
    ).join('');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.remove('show');
}

function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${type || ''}`;
    toast.textContent = message;
    
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// ============ BENUTZERVERWALTUNG (Admin) ============

async function loadUsers() {
    if (!currentUser.is_admin) {
        showToast('Keine Berechtigung', 'error');
        return;
    }
    
    try {
        const users = await window.electronAPI.getUsers();
        renderUsers(users);
    } catch (error) {
        showToast('Fehler beim Laden der Benutzer', 'error');
        console.error('Load users error:', error);
    }
}

function renderUsers(users) {
    const container = document.getElementById('users-list-admin');
    
    if (!container) {
        console.error('users-list-admin container not found!');
        return;
    }
    
    if (users.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-icon">👥</div><p>Noch keine Benutzer</p></div>';
        return;
    }
    
    container.innerHTML = '<div class="student-list">' + 
        users.map(u => `
            <div class="list-item">
                <div>
                    <strong>${escapeHtml(u.name)}</strong> (${escapeHtml(u.username)})<br>
                    <span style="font-size: 0.85rem; color: var(--text-light);">
                        ${u.is_admin ? '👑 Administrator' : '👨‍🏫 Lehrer'} • ${escapeHtml(u.email) || 'Keine E-Mail'}
                        ${u.must_change_password ? ' • 🔒 Muss Passwort ändern' : ''}
                    </span>
                </div>
                <div style="display: flex; gap: 0.5rem;">
                    ${u.id !== currentUser.id ? `
                        <button class="btn btn-small" onclick="resetUserPassword(${u.id})">🔑 Passwort zurücksetzen</button>
                        <button class="btn btn-small btn-remove" onclick="deleteUser(${u.id})">🗑️</button>
                    ` : '<span style="color: var(--text-light); font-size: 0.9rem;">Sie selbst</span>'}
                </div>
            </div>
        `).join('') + '</div>';
}

function showAddUserModal() {
    closeModal('modal-admin-panel');
    document.getElementById('modal-add-user').classList.add('show');
}

async function createUser() {
    const username = document.getElementById('new-user-username').value.trim();
    const name = document.getElementById('new-user-name').value.trim();
    const password = document.getElementById('new-user-password').value;
    const email = document.getElementById('new-user-email').value.trim();
    const mustChange = document.getElementById('new-user-must-change').checked ? 1 : 0;
    
    if (!username || !name || !password) {
        alert('Bitte füllen Sie alle Pflichtfelder aus!');
        return;
    }
    
    if (password.length < 8) {
        alert('Passwort muss mindestens 8 Zeichen lang sein!');
        return;
    }
    
    try {
        const result = await window.electronAPI.createUser({
            username,
            name,
            password,
            email,
            is_admin: 0,
            must_change_password: mustChange
        });
        
        if (result.success) {
            closeModal('modal-add-user');
            document.getElementById('new-user-username').value = '';
            document.getElementById('new-user-name').value = '';
            document.getElementById('new-user-password').value = '';
            document.getElementById('new-user-email').value = '';
            document.getElementById('new-user-must-change').checked = true;
            
            showToast(`Benutzer "${name}" erfolgreich angelegt!`);
            
            // Admin-Panel wieder öffnen
            setTimeout(() => {
                showAdminPanel();
            }, 500);
        } else {
            alert(result.error || 'Fehler beim Anlegen');
        }
    } catch (error) {
        showToast('Fehler beim Anlegen', 'error');
        console.error('Create user error:', error);
    }
}

async function resetUserPassword(userId, userName) {
    if (!userName) {
        const users = await window.electronAPI.getUsers();
        const u = users.find(x => x.id === userId);
        userName = u ? u.name : '';
    }
    // Erstelle Modal für Passwort-Eingabe
    const modal = document.createElement('div');
    modal.className = 'modal show';
    modal.id = 'modal-reset-password';
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">🔑 Passwort zurücksetzen</div>
            <div style="margin-bottom: 1.5rem;">
                Neues Passwort für <strong>${escapeHtml(userName)}</strong> vergeben
            </div>
            <div class="form-group">
                <label>Neues Passwort (mindestens 8 Zeichen):</label>
                <input type="password" id="reset-password-input" 
                       placeholder="Neues Passwort" 
                       style="font-size: 1.1rem;"
                       autofocus>
            </div>
            <div class="form-group">
                <label>Passwort wiederholen:</label>
                <input type="password" id="reset-password-confirm" 
                       placeholder="Passwort wiederholen" 
                       style="font-size: 1.1rem;">
            </div>
            <div class="form-group">
                <label style="display: flex; align-items: center; gap: 0.5rem;">
                    <input type="checkbox" id="reset-must-change" checked>
                    Benutzer muss Passwort bei nächster Anmeldung ändern
                </label>
            </div>
            <div class="modal-footer">
                <button class="btn btn-primary" onclick="doResetPassword(${userId})">
                    🔑 Passwort zurücksetzen
                </button>
                <button class="btn btn-secondary" onclick="closeResetPasswordModal()">
                    ❌ Abbrechen
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    
    setTimeout(() => {
        document.getElementById('reset-password-input').focus();
    }, 100);
}

async function doResetPassword(userId) {
    const userName = (await window.electronAPI.getUsers()).find(u => u.id === userId)?.name || '';
    const passwordInput = document.getElementById('reset-password-input');
    const confirmInput = document.getElementById('reset-password-confirm');
    const mustChange = document.getElementById('reset-must-change').checked;
    
    const newPassword = passwordInput.value.trim();
    const confirmPassword = confirmInput.value.trim();
    
    if (!newPassword) {
        alert('Bitte geben Sie ein Passwort ein!');
        return;
    }
    
    if (newPassword.length < 8) {
        alert('Passwort muss mindestens 8 Zeichen lang sein!');
        return;
    }
    
    if (newPassword !== confirmPassword) {
        alert('Passwörter stimmen nicht überein!');
        return;
    }
    
    try {
        const result = await window.electronAPI.resetPassword(userId, newPassword, mustChange ? 1 : 0);
        if (!result || !result.success) throw new Error(result && result.error ? result.error : 'Fehler');
        
        closeResetPasswordModal();
        
        if (mustChange) {
            showToast(`Passwort für ${userName} zurückgesetzt! Benutzer muss es bei nächster Anmeldung ändern.`);
        } else {
            showToast(`Passwort für ${userName} zurückgesetzt!`);
        }
        
        await loadUsers();
    } catch (error) {
        showToast('Fehler beim Zurücksetzen', 'error');
        console.error('Reset password error:', error);
    }
}

function closeResetPasswordModal() {
    const modal = document.getElementById('modal-reset-password');
    if (modal) {
        modal.remove();
    }
}

window.doResetPassword = doResetPassword;
window.closeResetPasswordModal = closeResetPasswordModal;

async function deleteUser(userId) {
    const classesOfUser = await window.electronAPI.getClasses(userId);
    let msg = 'Benutzer wirklich löschen?';
    if (classesOfUser.length > 0) {
        msg += `\n\nDiese Person hat ${classesOfUser.length} Klasse(n): ${classesOfUser.map(c => c.name).join(', ')}.\n` +
               'Die Klassen werden Ihnen übertragen (nichts geht verloren). Nicht mehr benötigte Klassen können Sie danach selbst löschen.';
    }
    if (!confirm(msg)) return;
    
    try {
        const result = await window.electronAPI.deleteUser(userId, currentUser.id);
        if (result && result.success === false) { alert(result.error || 'Löschen nicht möglich'); return; }
        await loadUsers();
        await loadClasses();
        showToast(classesOfUser.length ? 'Benutzer gelöscht, Klassen übertragen' : 'Benutzer gelöscht');
    } catch (error) {
        showToast('Fehler beim Löschen', 'error');
        console.error('Delete user error:', error);
    }
}

// Globale Funktionen
window.showAddUserModal = showAddUserModal;
window.createUser = createUser;
window.resetUserPassword = resetUserPassword;
window.deleteUser = deleteUser;

// ============ ZUSATZDATEN (Bemerkungen, Versäumnisse) ============

let currentZusatzStudent = null;

function renderZusatzdatenSelect() {
    const select = document.getElementById('zusatz-student-select');
    if (!select) return;
    
    const activeStudents = getActiveStudents(); // NUR AKTIVE!
    const previous = currentZusatzStudent;
    select.innerHTML = '<option value="">-- Schüler wählen --</option>' +
        activeStudents.map(s => 
            `<option value="${s.id}">${escapeHtml(s.vorname)} ${escapeHtml(s.nachname)}</option>`
        ).join('');
    // Formular nur offen lassen, wenn das Kind zu dieser Klasse gehört
    if (previous && activeStudents.some(s => s.id === previous)) {
        select.value = String(previous);
    } else {
        currentZusatzStudent = null;
        const container = document.getElementById('zusatzdaten-container');
        if (container) container.style.display = 'none';
    }
}

async function loadZusatzdaten() {
    const select = document.getElementById('zusatz-student-select');
    const studentId = parseInt(select.value);
    
    if (!studentId) {
        document.getElementById('zusatzdaten-container').style.display = 'none';
        return;
    }
    
    currentZusatzStudent = studentId;
    const student = classData.students.find(s => s.id === studentId);
    
    if (!student) return;
    
    // Felder füllen
    document.getElementById('zusatz-bemerkungen').value = student.bemerkungen || '';
    document.getElementById('zusatz-tage').value = student.versaeumnisse_tage || 0;
    document.getElementById('zusatz-stunden').value = student.versaeumnisse_stunden || 0;
    document.getElementById('zusatz-tage-unentsch').value = student.versaeumnisse_tage_unentschuldigt || 0;
    document.getElementById('zusatz-stunden-unentsch').value = student.versaeumnisse_stunden_unentschuldigt || 0;
    
    // Versetzung
    const versetzt = student.versetzt !== undefined ? student.versetzt : 1;
    const versetztRadio = document.querySelector(`input[name="zusatz-versetzt"][value="${versetzt}"]`);
    if (versetztRadio) versetztRadio.checked = true;
    
    // Bemerkungen aus dem Vorjahr anzeigen (nur wenn vorhanden)
    const oldRemarksDiv = document.getElementById('old-remarks-display');
    if (oldRemarksDiv) {
        oldRemarksDiv.innerHTML = '';
        oldRemarksDiv.style.display = 'none';
        try {
            const archive = await window.electronAPI.getArchivedGrades(currentClass);
            const previousGrade = (student.jahrgangsstufe || 2) - 1;
            const previousYearArchive = archive.find(a =>
                a.periode === 'jahr' && a.jahrgangsstufe === previousGrade && a.bemerkungen);
            const oldRemarks = previousYearArchive ? (previousYearArchive.bemerkungen[studentId] || previousYearArchive.bemerkungen[String(studentId)]) : null;
            if (oldRemarks) {
                oldRemarksDiv.innerHTML = `
                    <div style="background: #f0f0f0; padding: 10px; border-radius: 4px; margin-bottom: 10px;">
                        <strong>📋 Bemerkungen aus Klasse ${previousGrade}:</strong><br>
                        <div style="margin-top: 5px; font-style: italic; color: #666;">${escapeHtml(oldRemarks)}</div>
                    </div>`;
                oldRemarksDiv.style.display = 'block';
            }
        } catch (error) {
            console.error('Archiv-Bemerkungen konnten nicht geladen werden:', error);
        }
    }
    
    document.getElementById('zusatzdaten-container').style.display = 'block';
}

async function saveZusatzdaten() {
    if (!currentZusatzStudent) {
        alert('Bitte zuerst einen Schüler auswählen!');
        return;
    }
    
    const data = {
        bemerkungen: document.getElementById('zusatz-bemerkungen').value.trim(),
        versaeumnisse_tage: parseInt(document.getElementById('zusatz-tage').value) || 0,
        versaeumnisse_stunden: parseInt(document.getElementById('zusatz-stunden').value) || 0,
        versaeumnisse_tage_unentschuldigt: parseInt(document.getElementById('zusatz-tage-unentsch').value) || 0,
        versaeumnisse_stunden_unentschuldigt: parseInt(document.getElementById('zusatz-stunden-unentsch').value) || 0,
        versetzt: parseInt(document.querySelector('input[name="zusatz-versetzt"]:checked').value)
    };
    
    try {
        await window.electronAPI.updateStudent(currentZusatzStudent, data);
        
        // Update local data
        const student = classData.students.find(s => s.id === currentZusatzStudent);
        if (student) {
            Object.assign(student, data);
        }
        
        showToast('Zusatzdaten erfolgreich gespeichert!');
    } catch (error) {
        showToast('Fehler beim Speichern', 'error');
        console.error('Save zusatzdaten error:', error);
    }
}

// Globale Funktionen
window.loadZusatzdaten = loadZusatzdaten;
window.saveZusatzdaten = saveZusatzdaten;

// App starten
window.onload = init;
// ============ NOTEN-ARCHIV FUNKTIONEN ============

// Halbjahr abschließen (speichert Noten, behält sie)
async function archiveHalbjahr() {
    if (!confirm('Halbjahr abschließen?\n\nAlle aktuellen Noten werden archiviert.\nSie können danach weiter Noten eingeben für das Jahreszeugnis.')) {
        return;
    }
    
    try {
        // Berechne aktuelles Schuljahr
        const heute = new Date();
        const jahr = heute.getFullYear();
        const monat = heute.getMonth();
        const schuljahr = monat >= 7 ? `${jahr}/${jahr + 1}` : `${jahr - 1}/${jahr}`;
        
        // Alle Noten der Klasse laden (nicht nur die bereits geöffneten)
        await loadAllClassGrades();
        const aktive = getActiveStudents();
        const stufe = aktive[0]?.jahrgangsstufe || classData.jahrgangsstufe || 2;
        const klasseInfo = (await window.electronAPI.getClasses(currentUser.id)).find(c => c.id === currentClass);
        const schuljahrKlasse = klasseInfo && /^\d{4}\/\d{4}$/.test(klasseInfo.schuljahr || '') ? klasseInfo.schuljahr : schuljahr;
        const vorhanden = (await window.electronAPI.getArchivedGrades(currentClass))
            .filter(a => a.periode === 'halbjahr' && a.jahrgangsstufe === stufe && a.student_id);
        if (vorhanden.length > 0) {
            const datum = vorhanden.map(a => a.archived_at).sort().pop();
            const datumText = datum ? new Date(datum).toLocaleDateString('de-DE') : '';
            if (!confirm(`Für Jahrgangsstufe ${stufe} wurde das Halbjahr bereits ${datumText ? 'am ' + datumText + ' ' : ''}abgeschlossen.\n\n` +
                         `Wenn Sie fortfahren, werden die damals gespeicherten Halbjahresnoten durch den heutigen Stand ersetzt.\n\nÜberschreiben?`)) return;
        }
        
        // Sammle alle Daten
        const archiveData = {
            schuljahr: schuljahrKlasse,
            periode: 'halbjahr',
            jahrgangsstufe: stufe,
            grades: classData.grades,
            manualGrades: classData.manualGrades
        };
        
        const result = await window.electronAPI.archiveGrades(currentClass, archiveData);
        if (!result || !result.success) throw new Error(result && result.error ? result.error : 'Archivierung fehlgeschlagen');
        
        showToast('✅ Halbjahr archiviert! Noten bleiben für weiteren Eintrag.');
    } catch (error) {
        showToast('Fehler beim Archivieren', 'error');
        console.error('Archive error:', error);
    }
}

// Klasse versetzen aktualisiert (MIT Archivierung)
async function promoteWholeClass() {
    const activeStudents = getActiveStudents(); // NUR AKTIVE!
    
    if (activeStudents.length === 0) {
        alert('Keine aktiven Schüler in der Klasse!');
        return;
    }
    
    const maxStufe = Math.max(...activeStudents.map(s => s.jahrgangsstufe || 2));
    
    if (maxStufe >= 4) {
        const confirmMsg = 'Achtung: Einige Schüler sind bereits in Jahrgangsstufe 4.\n\n' +
                          'Sollen diese Schüler trotzdem auf Stufe 5 gesetzt werden?\n' +
                          '(Normalerweise verlassen sie nach Stufe 4 die Grundschule)';
        if (!confirm(confirmMsg)) return;
    }
    
    const nichtVersetzt = activeStudents.filter(s => s.versetzt === 0 || s.versetzt === false || s.versetzt === '0');
    if (nichtVersetzt.length > 0) {
        const namen = nichtVersetzt.map(s => `• ${s.vorname} ${s.nachname}`).join('\n');
        if (!confirm(`Achtung: Diese Schüler sind als „nicht versetzt" markiert:\n${namen}\n\n` +
                     `Beim Versetzen der Klasse würden sie trotzdem in die nächste Jahrgangsstufe gesetzt.\n` +
                     `Tipp: Vorher archivieren („Schüler verlässt die Klasse") und in der neuen Klasse anlegen.\n\nTrotzdem fortfahren?`)) return;
    }
    
    const anzahl = activeStudents.length;
    const confirmMsg = `Schuljahr abschließen und Klasse versetzen?\n\n` +
                      `1️⃣ Alle Noten werden archiviert\n` +
                      `2️⃣ Notenfelder werden geleert\n` +
                      `3️⃣ Alle ${anzahl} aktiven Schüler → nächste Jahrgangsstufe\n\n` +
                      `Fortfahren?`;
    
    if (!confirm(confirmMsg)) return;
    
    try {
        // 1. Noten UND Bemerkungen archivieren
        const heute = new Date();
        const jahr = heute.getFullYear();
        const monat = heute.getMonth();
        // Schuljahr der Klasse verwenden (nicht das heutige Datum – wichtig beim Versetzen im August)
        const klasseVorher = (await window.electronAPI.getClasses(currentUser.id)).find(c => c.id === currentClass);
        const schuljahr = klasseVorher && /^\d{4}\/\d{4}$/.test(klasseVorher.schuljahr || '')
            ? klasseVorher.schuljahr
            : (monat >= 7 ? `${jahr}/${jahr + 1}` : `${jahr - 1}/${jahr}`);
        const bereitsArchiviert = (await window.electronAPI.getArchivedGrades(currentClass))
            .some(a => a.periode === 'jahr' && a.jahrgangsstufe === (activeStudents[0]?.jahrgangsstufe || 2) && a.student_id);
        if (bereitsArchiviert && !confirm('Für diese Jahrgangsstufe gibt es bereits ein Jahresarchiv. Es wird durch den heutigen Stand ersetzt.\n\nFortfahren?')) return;
        
        // Sammle Bemerkungen aller Schüler
        const studentRemarks = {};
        for (const student of activeStudents) {
            if (student.bemerkungen && student.bemerkungen.trim()) {
                studentRemarks[student.id] = student.bemerkungen;
            }
        }
        
        // Alle Noten der Klasse laden – sonst würden nicht geöffnete Schüler ohne Archiv gelöscht
        await loadAllClassGrades();
        
        const archiveData = {
            schuljahr: schuljahr,
            periode: 'jahr',
            jahrgangsstufe: activeStudents[0]?.jahrgangsstufe || 2, // Von AKTIVEN Schülern
            grades: classData.grades,
            manualGrades: classData.manualGrades,
            bemerkungen: studentRemarks // NEU: Bemerkungen archivieren
        };
        
        const archivResult = await window.electronAPI.archiveGrades(currentClass, archiveData);
        if (!archivResult || !archivResult.success) {
            throw new Error('Archivierung fehlgeschlagen – es wurden keine Noten gelöscht.');
        }
        
        // 2. Noten löschen
        const clearResult = await window.electronAPI.clearCurrentGrades(currentClass);
        if (!clearResult || !clearResult.success) throw new Error('Noten konnten nicht geleert werden.');
        classData.grades = {};
        classData.manualGrades = {};
        
        // 3. Nur AKTIVE Schüler versetzen
        let erfolg = 0;
        let wasGrade2 = false; // Prüfe ob Schüler von Klasse 2 kommen
        
        for (const student of activeStudents) { // NUR AKTIVE!
            const alteJahrgangsstufe = student.jahrgangsstufe || 2;
            const neueJahrgangsstufe = alteJahrgangsstufe + 1;
            
            if (alteJahrgangsstufe === 2 && neueJahrgangsstufe === 3) {
                wasGrade2 = true;
            }
            
            await window.electronAPI.updateStudent(student.id, {
                jahrgangsstufe: neueJahrgangsstufe,
                versetzt: 1, // Vermerk für das neue Schuljahr zurücksetzen
                // Lösche Fehltage
                versaeumnisse_tage: 0,
                versaeumnisse_stunden: 0,
                versaeumnisse_tage_unentschuldigt: 0,
                versaeumnisse_stunden_unentschuldigt: 0,
                // Lösche Bemerkungen
                bemerkungen: ''
            });
            
            // Aktualisiere lokale Daten
            student.jahrgangsstufe = neueJahrgangsstufe;
            student.versetzt = 1;
            student.versaeumnisse_tage = 0;
            student.versaeumnisse_stunden = 0;
            student.versaeumnisse_tage_unentschuldigt = 0;
            student.versaeumnisse_stunden_unentschuldigt = 0;
            student.bemerkungen = '';
            
            erfolg++;
        }
        
        // 3b. Klasse selbst hochstufen (Jahrgangsstufe und Schuljahr)
        const neueStufe = Math.max(...activeStudents.map(st => st.jahrgangsstufe || 1)); // bereits hochgezählt
        const altesSchuljahr = (klasseVorher && klasseVorher.schuljahr) || '';
        const m = /^(\d{4})\/(\d{4})$/.exec(altesSchuljahr);
        const neuesSchuljahr = m ? `${parseInt(m[1]) + 1}/${parseInt(m[2]) + 1}` : altesSchuljahr;
        await window.electronAPI.updateClass(currentClass, { jahrgangsstufe: neueStufe, schuljahr: neuesSchuljahr });
        classData.jahrgangsstufe = neueStufe;
        const verbalButton = document.getElementById('tab-verbal-button');
        if (verbalButton) verbalButton.style.display = neueStufe === 1 ? 'block' : 'none';
        const titleEl = document.getElementById('class-detail-title');
        if (titleEl) titleEl.textContent = `Klasse ${classData.name}` + (neuesSchuljahr ? ` · Schuljahr ${neuesSchuljahr}` : '');
        
        // 4. Falls von Klasse 2→3: Füge Englisch hinzu
        if (wasGrade2) {
            // Prüfe ob Englisch schon existiert
            const hasEnglisch = classData.subjects.some(s => 
                s.name.toLowerCase() === 'englisch'
            );
            
            if (!hasEnglisch) {
                // Füge Englisch ohne Verhältnis hinzu - mit Delay damit es ans Ende kommt
                await new Promise(resolve => setTimeout(resolve, 50)); // Längerer Delay
                
                const englischSubject = {
                    name: 'Englisch',
                    schriftlich: 0, // Kein Verhältnis (richtige Feldnamen!)
                    muendlich: 0
                };
                
                const result = await window.electronAPI.addSubject(currentClass, englischSubject);
                
                if (result.success) {
                    // Aktualisiere lokale Daten
                    await loadSubjects();
                    showToast(`✅ ${erfolg} Schüler versetzt! Fach "Englisch" hinzugefügt.`);
                } else {
                    showToast(`✅ ${erfolg} Schüler versetzt! (Englisch konnte nicht hinzugefügt werden)`, 'warning');
                }
            } else {
                showToast(`✅ ${erfolg} Schüler versetzt! Noten archiviert & gelöscht.`);
            }
        } else {
            showToast(`✅ ${erfolg} Schüler versetzt! Noten archiviert & gelöscht.`);
        }
        
        await loadStudents();
        renderStudents();
    } catch (error) {
        showToast('Fehler beim Versetzen: ' + (error.message || ''), 'error');
        console.error('Promote error:', error);
    }
}

// Übersicht-Modus wechseln (erweitert)
function switchOverviewMode(mode) {
    overviewMode = mode;
    
    // Buttons
    document.querySelectorAll('.overview-switch button').forEach(btn => {
        btn.classList.remove('active');
    });
    event.target.classList.add('active');
    
    // Content
    document.getElementById('overview-einzeln').style.display = mode === 'einzeln' ? 'block' : 'none';
    document.getElementById('overview-alle').style.display = mode === 'alle' ? 'block' : 'none';
    document.getElementById('overview-archiv').style.display = mode === 'archiv' ? 'block' : 'none';
    document.getElementById('overview-historie').style.display = mode === 'historie' ? 'block' : 'none';
    
    if (mode === 'einzeln') {
        renderOverviewSelect();
        showOverview();
    } else if (mode === 'alle') {
        showAllStudentsOverview();
    } else if (mode === 'archiv') {
        renderArchivSelect();
    } else if (mode === 'historie') {
        renderHistorieSubjectSelect();
        showCompleteHistory();
    }
}

// Archiv-Select rendern (nur aktive Schüler für Archiv-Ansicht)
function renderArchivSelect() {
    const select = document.getElementById('archiv-student-select');
    if (!select) return;
    
    const activeStudents = getActiveStudents(); // NUR AKTIVE!
    select.innerHTML = '<option value="">-- Schüler wählen --</option>' +
        activeStudents.map(s => 
            `<option value="${s.id}">${escapeHtml(s.vorname)} ${escapeHtml(s.nachname)}</option>`
        ).join('');
}

// Archiv anzeigen
async function showArchiv() {
    const select = document.getElementById('archiv-student-select');
    const container = document.getElementById('archiv-content');
    const studentId = parseInt(select.value);
    
    if (!studentId) {
        container.innerHTML = '';
        return;
    }
    
    const student = classData.students.find(s => s.id === studentId);
    if (!student) return;
    
    try {
        const archive = await window.electronAPI.getArchivedGrades(currentClass);
        const studentArchive = archive.filter(a => a.student_id === studentId);
        
        if (studentArchive.length === 0) {
            container.innerHTML = '<div class="card"><p style="text-align: center; padding: 2rem;">Noch keine archivierten Noten für diesen Schüler.</p></div>';
            return;
        }
        
        // Gruppiere nach Schuljahr und Periode
        const grouped = {};
        studentArchive.forEach(entry => {
            const key = `${entry.schuljahr}_${entry.jahrgangsstufe}_${entry.periode}`;
            if (!grouped[key]) {
                grouped[key] = {
                    schuljahr: entry.schuljahr,
                    jahrgangsstufe: entry.jahrgangsstufe,
                    periode: entry.periode,
                    entries: []
                };
            }
            grouped[key].entries.push(entry);
        });
        
        // HTML generieren
        let html = '';
        Object.values(grouped).sort((a, b) => a.jahrgangsstufe - b.jahrgangsstufe).forEach(group => {
            const periodeText = group.periode === 'halbjahr' ? '📄 Halbjahr' : '📕 Jahreszeugnis';
            
            html += `
                <div class="card" style="margin-bottom: 1rem;">
                    <div class="card-header">
                        Klasse ${group.jahrgangsstufe} • ${group.schuljahr} • ${periodeText}
                    </div>
                    <table style="width: 100%; border-collapse: collapse;">
                        <thead>
                            <tr style="border-bottom: 2px solid var(--border);">
                                <th style="text-align: left; padding: 0.5rem;">Fach</th>
                                <th style="text-align: left; padding: 0.5rem;">Schriftliche Noten</th>
                                <th style="text-align: left; padding: 0.5rem;">Mündliche Noten</th>
                                <th style="text-align: center; padding: 0.5rem;">Zeugnisnote</th>
                            </tr>
                        </thead>
                        <tbody>
            `;
            
            group.entries.forEach(entry => {
                const subject = classData.subjects.find(s => s.id === entry.subject_id);
                if (!subject) return;
                
                const schriftlich = entry.noten_schriftlich.length > 0 ? 
                    entry.noten_schriftlich.join(', ') : '-';
                const muendlich = entry.noten_muendlich.length > 0 ? 
                    entry.noten_muendlich.join(', ') : '-';
                
                // Berechne Zeugnisnote
                let zeugnisnote = '-';
                if (entry.manual_grade !== undefined && entry.manual_grade !== null) {
                    zeugnisnote = roundGradeForCertificate(entry.manual_grade);
                } else if (entry.noten_schriftlich.length > 0 || entry.noten_muendlich.length > 0) {
                    const calculated = calculateSubjectGrade({
                        schriftlich: entry.noten_schriftlich,
                        muendlich: entry.noten_muendlich
                    }, subject);
                    zeugnisnote = calculated !== '-' ? roundGradeForCertificate(parseFloat(calculated)) : '-';
                }
                
                html += `
                    <tr style="border-bottom: 1px solid var(--border-light);">
                        <td style="padding: 0.5rem;"><strong>${escapeHtml(subject.name)}</strong></td>
                        <td style="padding: 0.5rem;">${schriftlich}</td>
                        <td style="padding: 0.5rem;">${muendlich}</td>
                        <td style="padding: 0.5rem; text-align: center; font-size: 1.2rem; font-weight: bold;">${zeugnisnote}</td>
                    </tr>
                `;
            });
            
            html += `
                        </tbody>
                    </table>
                </div>
            `;
        });
        
        container.innerHTML = html;
        
    } catch (error) {
        container.innerHTML = '<div class="card"><p style="color: var(--error);">Fehler beim Laden des Archivs</p></div>';
        console.error('Archive load error:', error);
    }
}

// Globale Funktionen
window.archiveHalbjahr = archiveHalbjahr;
window.showArchiv = showArchiv;
// ============ GESAMT-HISTORIE ÜBERSICHT ============

function renderHistorieSubjectSelect() {
    const select = document.getElementById('historie-subject-select');
    if (!select) return;
    
    select.innerHTML = '<option value="">-- Alle Fächer --</option>' +
        classData.subjects.map(s => 
            `<option value="${s.id}">${escapeHtml(s.name)}</option>`
        ).join('');
}

async function showCompleteHistory() {
    const container = document.getElementById('historie-content');
    const subjectFilter = document.getElementById('historie-subject-select')?.value;
    
    if (classData.students.length === 0) {
        container.innerHTML = '<div class="card"><p style="text-align: center; padding: 2rem;">Keine Schüler vorhanden.</p></div>';
        return;
    }
    
    try {
        // Lade komplettes Archiv
        const archive = await window.electronAPI.getArchivedGrades(currentClass);
        
        // Ermittle alle Perioden (Klasse X HJ/Jahr)
        const perioden = new Set();
        archive.forEach(entry => {
            perioden.add(`${entry.jahrgangsstufe}_halbjahr`);
            perioden.add(`${entry.jahrgangsstufe}_jahr`);
        });
        
        // Sortiere Perioden chronologisch
        const sortedPerioden = Array.from(perioden).sort((a, b) => {
            const [klasseA, periodeA] = a.split('_');
            const [klasseB, periodeB] = b.split('_');
            if (klasseA !== klasseB) return parseInt(klasseA) - parseInt(klasseB);
            return periodeA === 'halbjahr' ? -1 : 1;
        });
        
        // Filtere Fächer
        const subjects = subjectFilter ? 
            classData.subjects.filter(s => s.id === parseInt(subjectFilter)) : 
            classData.subjects;
        
        if (subjects.length === 0) {
            container.innerHTML = '<div class="card"><p style="text-align: center; padding: 2rem;">Keine Fächer vorhanden.</p></div>';
            return;
        }
        
        // Erstelle Tabelle für jedes Fach
        let html = '';
        
        for (const subject of subjects) {
            const subjectArchive = archive.filter(a => a.subject_id === subject.id);
            
            if (subjectArchive.length === 0 && !subjectFilter) continue; // Überspringe leere Fächer wenn alle angezeigt
            
            html += `
                <div class="card" style="margin-bottom: 2rem; overflow-x: auto;">
                    <div class="card-header">${escapeHtml(subject.name)}</div>
                    <table style="width: 100%; border-collapse: collapse; min-width: 800px;">
                        <thead>
                            <tr style="background: var(--bg-secondary);">
                                <th style="padding: 0.75rem; text-align: left; border: 1px solid var(--border); position: sticky; left: 0; background: var(--bg-secondary); z-index: 10;">Name</th>
            `;
            
            // Header: Alle Perioden
            sortedPerioden.forEach(periode => {
                const [klasse, periodeType] = periode.split('_');
                const label = periodeType === 'halbjahr' ? '1. HJ' : '2. HJ';
                
                // Prüfe ob es für diese Periode Daten gibt
                const hasData = subjectArchive.some(a => 
                    a.jahrgangsstufe === parseInt(klasse) && a.periode === periodeType
                );
                
                if (hasData) {
                    html += `<th style="padding: 0.75rem; text-align: center; border: 1px solid var(--border); font-size: 0.85rem;">Kl. ${klasse}<br>${label}</th>`;
                }
            });
            
            html += `
                            </tr>
                        </thead>
                        <tbody>
            `;
            
            // Zeilen: Alle AKTIVEN Schüler
            const activeStudents = getActiveStudents(); // NUR AKTIVE!
            for (const student of activeStudents) {
                const studentArchive = subjectArchive.filter(a => a.student_id === student.id);
                
                html += `
                    <tr style="border-bottom: 1px solid var(--border);">
                        <td style="padding: 0.75rem; font-weight: bold; border: 1px solid var(--border); position: sticky; left: 0; background: white; z-index: 5;">
                            ${escapeHtml(student.vorname)} ${escapeHtml(student.nachname)}
                        </td>
                `;
                
                // Noten für alle Perioden
                sortedPerioden.forEach(periode => {
                    const [klasse, periodeType] = periode.split('_');
                    
                    // Prüfe ob diese Periode-Spalte existiert
                    const hasColumnData = subjectArchive.some(a => 
                        a.jahrgangsstufe === parseInt(klasse) && a.periode === periodeType
                    );
                    
                    if (!hasColumnData) return;
                    
                    const entry = studentArchive.find(a => 
                        a.jahrgangsstufe === parseInt(klasse) && a.periode === periodeType
                    );
                    
                    let note = '-';
                    let bgColor = 'white';
                    
                    if (entry) {
                        // Berechne Zeugnisnote
                        if (entry.manual_grade !== undefined && entry.manual_grade !== null) {
                            note = roundGradeForCertificate(entry.manual_grade);
                        } else if (entry.noten_schriftlich.length > 0 || entry.noten_muendlich.length > 0) {
                            const calculated = calculateSubjectGrade({
                                schriftlich: entry.noten_schriftlich,
                                muendlich: entry.noten_muendlich
                            }, subject);
                            note = calculated !== '-' ? roundGradeForCertificate(parseFloat(calculated)) : '-';
                        }
                        
                        // Farbe basierend auf Note
                        if (note !== '-') {
                            const n = parseFloat(note);
                            if (n === 1) bgColor = '#d4edda'; // Grün
                            else if (n === 2) bgColor = '#d1ecf1'; // Hellblau
                            else if (n === 3) bgColor = '#fff3cd'; // Gelb
                            else if (n === 4) bgColor = '#f8d7da'; // Hellrot
                            else if (n >= 5) bgColor = '#f5c6cb'; // Rot
                        }
                    }
                    
                    html += `<td style="padding: 0.75rem; text-align: center; border: 1px solid var(--border); background: ${bgColor}; font-weight: bold; font-size: 1.1rem;">${note}</td>`;
                });
                
                html += `</tr>`;
            }
            
            html += `
                        </tbody>
                    </table>
                </div>
            `;
        }
        
        if (html === '') {
            container.innerHTML = '<div class="card"><p style="text-align: center; padding: 2rem;">Noch keine archivierten Noten vorhanden.</p></div>';
        } else {
            container.innerHTML = html;
        }
        
    } catch (error) {
        container.innerHTML = '<div class="card"><p style="color: var(--error);">Fehler beim Laden der Historie</p></div>';
        console.error('History load error:', error);
    }
}

// Globale Funktionen
window.showCompleteHistory = showCompleteHistory;
// ============ SCHÜLER ARCHIVIEREN ============

let archiveStudentId = null;

// renderStudents anpassen: Nur AKTIVE Schüler zeigen + Archivieren-Button
function renderStudents() {
    const container = document.getElementById('students-list');
    
    // Filtere NUR aktive Schüler
    const activeStudents = classData.students.filter(s => !s.archived);
    
    if (activeStudents.length === 0) {
        container.innerHTML = '<div class="card"><div class="empty-state"><div class="empty-icon">👥</div><p>Noch keine aktiven Schüler</p></div></div>';
        return;
    }
    
    container.innerHTML = '<div class="card"><div class="student-list">' + 
        activeStudents.map(s => {
            const geschlechtIcon = s.geschlecht === 'junge' ? '👦' : (s.geschlecht === 'maedchen' ? '👧' : '👤');
            const geschlechtText = s.geschlecht === 'junge' ? 'Junge' : (s.geschlecht === 'maedchen' ? 'Mädchen' : 'Divers');
            
            return `
            <div class="list-item">
                <div>
                    <div><strong>${escapeHtml(s.vorname)} ${escapeHtml(s.nachname)}</strong></div>
                    <div style="font-size: 0.9rem; color: var(--text-light); margin-top: 0.25rem;">
                        ${geschlechtIcon} ${geschlechtText} • Jahrgangsstufe ${s.jahrgangsstufe || 2}
                    </div>
                </div>
                <div style="display: flex; gap: 0.5rem;">
                    <button class="btn btn-small" onclick="editStudent(${s.id})" title="Bearbeiten">✏️</button>
                    <button class="btn btn-small" style="background: var(--warning);" onclick="showArchiveModal(${s.id})" title="Archivieren">📦</button>
                    <button class="btn btn-small btn-remove" onclick="deleteStudent(${s.id})" title="Löschen">🗑️</button>
                </div>
            </div>
        `;
        }).join('') + '</div></div>';
}

// Archivierte Schüler anzeigen
function renderArchivedStudents() {
    const container = document.getElementById('archived-students-list');
    
    const archivedStudents = classData.students.filter(s => s.archived);
    
    if (archivedStudents.length === 0) {
        container.innerHTML = '<div class="card"><div class="empty-state"><div class="empty-icon">📦</div><p>Keine archivierten Schüler</p></div></div>';
        return;
    }
    
    container.innerHTML = '<div class="card"><div class="student-list">' + 
        archivedStudents.map(s => {
            const geschlechtIcon = s.geschlecht === 'junge' ? '👦' : (s.geschlecht === 'maedchen' ? '👧' : '👤');
            const geschlechtText = s.geschlecht === 'junge' ? 'Junge' : (s.geschlecht === 'maedchen' ? 'Mädchen' : 'Divers');
            const archivedDate = s.archived_at ? new Date(s.archived_at).toLocaleDateString('de-DE') : '';
            
            return `
            <div class="list-item" style="opacity: 0.8;">
                <div>
                    <div><strong>${escapeHtml(s.vorname)} ${escapeHtml(s.nachname)}</strong> <span style="color: var(--warning); font-weight: bold;">📦 Archiviert</span></div>
                    <div style="font-size: 0.9rem; color: var(--text-light); margin-top: 0.25rem;">
                        ${geschlechtIcon} ${geschlechtText} • Jahrgangsstufe ${s.jahrgangsstufe || 2}
                    </div>
                    ${s.archived_reason ? `<div style="font-size: 0.85rem; color: var(--text-light); margin-top: 0.25rem;">Grund: ${escapeHtml(s.archived_reason)}</div>` : ''}
                    ${archivedDate ? `<div style="font-size: 0.85rem; color: var(--text-light);">Archiviert am: ${archivedDate}</div>` : ''}
                </div>
                <div style="display: flex; gap: 0.5rem;">
                    <button class="btn btn-small btn-primary" onclick="unarchiveStudent(${s.id})" title="Reaktivieren">↩️ Reaktivieren</button>
                    <button class="btn btn-small btn-remove" onclick="deleteStudent(${s.id})" title="Endgültig löschen">🗑️</button>
                </div>
            </div>
        `;
        }).join('') + '</div></div>';
}

// Archivieren-Modal öffnen
function showArchiveModal(studentId) {
    archiveStudentId = studentId;
    document.getElementById('archive-reason').value = '';
    document.getElementById('modal-archive-student').classList.add('show');
}

// Archivierung bestätigen
async function confirmArchiveStudent() {
    if (!archiveStudentId) return;
    
    const reason = document.getElementById('archive-reason').value;
    
    try {
        await window.electronAPI.archiveStudent(archiveStudentId, reason);
        
        // Update lokale Daten
        const student = classData.students.find(s => s.id === archiveStudentId);
        if (student) {
            student.archived = true;
            student.archived_reason = reason;
            student.archived_at = new Date().toISOString();
        }
        
        closeModal('modal-archive-student');
        renderStudents();
        showToast('Schüler archiviert!');
        archiveStudentId = null;
    } catch (error) {
        showToast('Fehler beim Archivieren', 'error');
        console.error('Archive error:', error);
    }
}

// Schüler reaktivieren
async function unarchiveStudent(studentId) {
    if (!confirm('Schüler wieder aktivieren?')) return;
    
    try {
        await window.electronAPI.unarchiveStudent(studentId);
        
        // Update lokale Daten
        const student = classData.students.find(s => s.id === studentId);
        if (student) {
            student.archived = false;
            student.archived_reason = '';
            student.archived_at = null;
        }
        
        renderArchivedStudents();
        showToast('Schüler reaktiviert!');
    } catch (error) {
        showToast('Fehler beim Reaktivieren', 'error');
        console.error('Unarchive error:', error);
    }
}

// showTab erweitern für archived tab
function showTab(tabId) {
    // Hide all tabs
    document.querySelectorAll('.tab-content').forEach(t => t.style.display = 'none');
    
    // Show selected tab
    const selectedTab = document.getElementById(tabId);
    if (selectedTab) {
        selectedTab.style.display = 'block';
    }
    
    // Special handling for archived tab
    if (tabId === 'tab-archived') {
        renderArchivedStudents();
    }
}

// deleteClass mit Warnung
async function deleteClass(classId, className) {
    try {
        // Falls von Klassenübersicht aufgerufen: nutze Parameter
        // Falls von Detail-Ansicht: nutze currentClass
        const targetClassId = classId || currentClass;
        
        if (!targetClassId) {
            showToast('Keine Klasse ausgewählt', 'error');
            return;
        }
        
        // Hole Klassenname falls nicht übergeben
        let targetClassName = className;
        if (!targetClassName) {
            const classes = await window.electronAPI.getClasses(currentUser.id);
            const currentClassData = classes.find(c => c.id === targetClassId);
            
            if (!currentClassData) {
                showToast('Klasse nicht gefunden', 'error');
                return;
            }
            
            targetClassName = currentClassData.name;
        }
        
        // Hole Schülerzahlen
        const counts = await window.electronAPI.getClassStudentCounts(targetClassId);
        
        let message = `Klasse "${targetClassName}" wirklich löschen?\n\n`;
        message += `Diese Klasse enthält:\n`;
        message += `• ${counts.active} aktive Schüler\n`;
        if (counts.archived > 0) {
            message += `• ${counts.archived} archivierte Schüler\n`;
        }
        message += `• Alle Noten & Archive\n\n`;
        message += `⚠️ ALLES wird UNWIDERRUFLICH gelöscht!`;
        
        if (!confirm(message)) return;
        
        // Zweite Bestätigung
        if (!confirm('Sind Sie WIRKLICH sicher? Dies kann nicht rückgängig gemacht werden!')) return;
        
        const delResult = await window.electronAPI.deleteClass(currentUser.id, targetClassId);
        if (!delResult || !delResult.success) throw new Error(delResult && delResult.error ? delResult.error : 'Löschen fehlgeschlagen');
        
        // Falls wir in der gelöschten Klasse waren: zurück zur Übersicht
        if (currentClass === targetClassId) {
            currentClass = null;
            classData = { name: '', students: [], subjects: [], grades: {}, manualGrades: {} };
        }
        
        showToast('Klasse gelöscht');
        
        // Zurück zur Klassenübersicht
        await loadClasses();
        showClassesView();
        
    } catch (error) {
        console.error('Delete class error:', error);
        showToast('Fehler beim Löschen: ' + (error.message || 'Unbekannter Fehler'), 'error');
    }
}

// Globale Funktionen
window.showArchiveModal = showArchiveModal;
window.confirmArchiveStudent = confirmArchiveStudent;
window.unarchiveStudent = unarchiveStudent;
window.showNewClassModal = showNewClassModal;

// Globale Funktionen exportieren
window.showTab = showTab;
window.closeModal = closeModal;
window.showToast = showToast;
window.loadClasses = loadClasses;
window.openClass = openClass;
window.showAddStudentModal = showAddStudentModal;
window.addStudent = addStudent;
window.deleteStudent = deleteStudent;
// Kompetenzbereiche für Verbalzeugnisse Klasse 1
const VERBAL_COMPETENCIES = {
  sozialverhalten: {
    title: "Sozialverhalten",
    competencies: {
      integration: {
        label: "Integration ins Klassengefüge",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Name} hat {Pron_pron_refl} schnell in den Schulalltag eingewöhnt und konnte rasch Kontakte knüpfen und Freundschaften schließen.", "{Pron_subj_groß} hat {Pron_pron_refl} sehr gut in die Klassengemeinschaft eingefunden und fand rasch Anschluss.", "{Name} konnte schnell Freundschaften schließen und ein gutes Verhältnis zu {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern aufbauen.", "{Name} hat {Pron_pron_refl} schnell in den Schulalltag eingewöhnt und konnte rasch Kontakte knüpfen und Freundschaften schließen. Mit {Pron_poss_dat_sg_f} freundlichen und offenen Art trägt {Pron_subj_klein} zu einer guten Klassengemeinschaft bei.", "Vom ersten Schultag an konnte {Name} {Pron_pron_refl} gut in den Klassenverband einfinden. {Pron_subj_groß} pflegt freundschaftliche Kontakte zu {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern."] },
          2: { varianten: ["{Name} hat {Pron_pron_refl} gut in den Schulalltag eingewöhnt und konnte Kontakte knüpfen.", "Nach einer kurzen Eingewöhnungsphase konnte {Pron_subj_klein} Freundschaften finden.", "{Pron_subj_groß} pflegt freundschaftliche Kontakte zu {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern.", "{Name} hat {Pron_pron_refl} gut in den Schulalltag eingewöhnt und konnte Kontakte knüpfen. In {Pron_poss_dat_sg_f} Klassengemeinschaft fühlt {Pron_subj_klein} {Pron_pron_refl} wohl.", "Nach einer kurzen Eingewöhnungsphase konnte {Name} Freundschaften finden und {Pron_pron_refl} im Klassenverband einleben."] },
          1: { varianten: ["Nach einer gewissen Eingewöhnungszeit konnte {Pron_subj_klein} {Pron_pron_refl} in den Schulalltag integrieren.", "{Name} bemüht {Pron_pron_refl}, {Pron_pron_refl} in das Klassengefüge einzuordnen.", "Schritt für Schritt findet {Pron_subj_klein} {Pron_pron_refl} im Klassenverband zurecht."] },
          0: { varianten: ["Beim Aufbau positiver Beziehungen zu {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern wird {Pron_subj_klein} weiterhin begleitet.", "{Name} übt, Kontakte zu {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern aufzubauen.", "An der Integration in die Klassengemeinschaft arbeitet {Pron_subj_klein} weiter."] }
        }
      },
      umgang_mitschueler: {
        label: "Umgang mit Mitschülern",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["Im Umgang mit {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern zeigt {Pron_subj_klein} {Pron_pron_refl} stets freundlich, rücksichtsvoll und hilfsbereit.", "{Pron_subj_groß} geht rücksichtsvoll und hilfsbereit mit anderen Kindern um.", "{Pron_subj_groß} ist stets freundlich, offen und hilfsbereit gegenüber {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern.", "Im Umgang mit {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern zeigt {Pron_subj_klein} {Pron_pron_refl} stets freundlich, rücksichtsvoll und hilfsbereit. Mit {Pron_poss_dat_sg_f} ausgleichenden Art trägt {Pron_subj_klein} zu einem guten Miteinander bei.", "{Pron_subj_groß} ist stets freundlich, offen und hilfsbereit gegenüber {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern. {Pron_subj_groß} zeichnet {Pron_pron_refl} durch {Pron_poss_akk_sg} achtsamen Umgang mit anderen aus.", "Im Klassengeschehen wirkt {Pron_subj_klein} ausgeglichen und achtsam. {Pron_subj_groß} ist stets bereit, anderen Kindern zu helfen."] },
          2: { varianten: ["Im Umgang mit {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern zeigt {Pron_subj_klein} {Pron_pron_refl} freundlich und offen.", "{Pron_subj_groß} verhält {Pron_pron_refl} den Mitschülern gegenüber freundlich und aufgeschlossen.", "{Pron_subj_groß} ist hilfsbereit und freundlich gegenüber {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern.", "Im Umgang mit {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern zeigt {Pron_subj_klein} {Pron_pron_refl} freundlich und offen. In Gruppen fühlt {Pron_subj_klein} {Pron_pron_refl} wohl und arbeitet kooperativ mit.", "{Pron_subj_groß} ist hilfsbereit und freundlich gegenüber {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern. Mit anderen Kindern arbeitet {Pron_subj_klein} gerne zusammen."] },
          1: { varianten: ["{Pron_subj_groß} zeigt zunehmend rücksichtsvolles Verhalten gegenüber anderen Kindern.", "Im Umgang mit anderen Kindern gewinnt {Pron_subj_klein} an Sicherheit.", "{Pron_subj_groß} übt, {Pron_poss_akk_pl} Mitschülerinnen und Mitschüler rücksichtsvoll zu behandeln."] },
          0: { varianten: ["Im freundlichen Umgang mit {Pron_poss_dat_pl} Mitschülerinnen und Mitschülern wird {Pron_subj_klein} weiterhin begleitet.", "{Pron_subj_groß} übt, {Pron_poss_akk_pl} Mitschülerinnen und Mitschüler freundlich und rücksichtsvoll zu behandeln.", "An einem rücksichtsvollen Umgang mit anderen Kindern arbeitet {Pron_subj_klein} weiter."] }
        }
      },
      regeln: {
        label: "Einhalten von Regeln",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} hält {Pron_pron_refl} zuverlässig an die vereinbarten Regeln und Absprachen.", "Auf die Einhaltung der vereinbarten Regeln kann {Pron_subj_klein} {Pron_pron_refl} stets verlassen.", "{Pron_subj_groß} achtet darauf, dass die vereinbarten Regeln eingehalten werden."] },
          2: { varianten: ["{Pron_subj_groß} hält {Pron_pron_refl} meist an die vereinbarten Klassenregeln.", "An die vereinbarten Regeln hält {Pron_subj_klein} {Pron_pron_refl} weitgehend.", "{Pron_subj_groß} respektiert die vereinbarten Absprachen."] },
          1: { varianten: ["{Pron_subj_groß} bemüht {Pron_pron_refl} um die Einhaltung der vereinbarten Regeln.", "An der Einhaltung der Klassenregeln arbeitet {Pron_subj_klein} weiter.", "Schritt für Schritt gelingt es {Pron_obj_dat} besser, die vereinbarten Regeln einzuhalten."] },
          0: { varianten: ["Bei der Einhaltung der vereinbarten Regeln wird {Pron_subj_klein} weiterhin begleitet.", "{Pron_subj_groß} übt, die vereinbarten Regeln einzuhalten.", "An der Einhaltung der Klassenregeln arbeitet {Pron_subj_klein} weiter."] }
        }
      },
      konflikte: {
        label: "Konfliktverhalten",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} äußert Wünsche und Kritik in angemessenem Ton und zeigt {Pron_pron_refl} stets kompromissbereit.", "In Konfliktsituationen findet {Pron_subj_klein} gemeinsam mit anderen Lösungen.", "{Pron_subj_groß} kann {Pron_poss_akk_pl} Anliegen sachlich mit Worten äußern und Kompromisse eingehen.", "In Konfliktsituationen findet {Pron_subj_klein} gemeinsam mit anderen Lösungen. {Pron_subj_groß} äußert {Pron_poss_akk_pl} Wünsche sachlich und kann auf die Meinungen anderer eingehen.", "Bei Meinungsverschiedenheiten verhält {Pron_subj_klein} {Pron_pron_refl} stets kompromissbereit. {Pron_subj_groß} kann {Pron_poss_akk_pl} Anliegen mit Worten äußern und gemeinsame Lösungen finden."] },
          2: { varianten: ["Bei Meinungsverschiedenheiten zeigt {Pron_subj_klein} {Pron_pron_refl} zunehmend einsichtig und versöhnungsbereit.", "{Pron_subj_groß} kann {Pron_poss_akk_pl} Anliegen mit Worten äußern.", "{Pron_subj_groß} ist im Gespräch offen und kann {Pron_poss_nom_sg} Verhalten reflektieren.", "Bei Meinungsverschiedenheiten zeigt {Pron_subj_klein} {Pron_pron_refl} zunehmend einsichtig und versöhnungsbereit. {Pron_subj_groß} kann {Pron_poss_akk_pl} Anliegen mit Worten äußern.", "{Pron_subj_groß} ist im Gespräch offen und kann {Pron_poss_nom_sg} Verhalten weitestgehend reflektieren. In Konfliktsituationen sucht {Pron_subj_klein} zunehmend nach gemeinsamen Lösungen."] },
          1: { varianten: ["{Pron_subj_groß} bemüht {Pron_pron_refl}, Konflikte friedlich zu lösen und die Meinung anderer gelten zu lassen.", "{Pron_subj_groß} übt, in Konfliktsituationen {Pron_poss_akk_pl} Anliegen mit Worten zu äußern.", "An einem rücksichtsvollen Umgang in Konfliktsituationen arbeitet {Pron_subj_klein} weiter."] },
          0: { varianten: ["In Konfliktsituationen reagiert {Pron_subj_klein} noch häufig körperlich. {Pron_subj_groß} übt, {Pron_poss_akk_pl} Anliegen mit Worten zu äußern und gemeinsame Lösungen zu finden.", "Im Umgang mit starken Gefühlen und in Konfliktsituationen wird {Pron_subj_klein} weiterhin begleitet.", "{Pron_subj_groß} arbeitet daran, Konflikte mit Worten zu lösen, anstatt körperlich zu reagieren."] }
        }
      },
      gespraechsverhalten: {
        label: "Gesprächsverhalten",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} hört aufmerksam zu, hält {Pron_pron_refl} an Gesprächsregeln und beteiligt {Pron_pron_refl} mit durchdachten Beiträgen.", "Im Unterrichtsgespräch bringt {Pron_subj_klein} {Pron_pron_refl} mit treffenden Beiträgen ein und hört anderen aufmerksam zu.", "{Pron_poss_nom_pl} Gesprächsbeiträge sind präzise und bereichern den Unterricht."] },
          2: { varianten: ["{Pron_subj_groß} meldet {Pron_pron_refl} im Unterrichtsgespräch und hört anderen meist zu.", "Im Unterrichtsgespräch beteiligt {Pron_subj_klein} {Pron_pron_refl} mit eigenen Beiträgen.", "{Pron_subj_groß} hört aufmerksam zu und nimmt Bezug auf die Beiträge anderer."] },
          1: { varianten: ["Im Unterrichtsgespräch beteiligt {Pron_subj_klein} {Pron_pron_refl} zunehmend.", "{Pron_poss_nom_pl} Gesprächsbeiträge, häufig auf Anfrage, sind sachgerecht.", "Im Unterricht beteiligt {Pron_subj_klein} {Pron_pron_refl} mit zunehmender Sicherheit."] },
          0: { varianten: ["{Pron_subj_groß} übt, {Pron_pron_refl} an die Gesprächsregeln zu halten und zu warten, bis {Pron_subj_klein} an der Reihe ist.", "An der Einhaltung der Gesprächsregeln arbeitet {Pron_subj_klein} weiter.", "{Pron_subj_groß} wird ermutigt, {Pron_pron_refl} an Unterrichtsgesprächen zu beteiligen."] }
        }
      },
      verhalten_lehrkraefte: {
        label: "Verhalten gegenüber Lehrkräften",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} verhält {Pron_pron_refl} Lehrkräften gegenüber stets respektvoll und folgt Anweisungen zuverlässig.", "Im Umgang mit den Lehrkräften ist {Pron_subj_klein} freundlich und zuvorkommend.", "{Pron_subj_groß} begegnet den Lehrkräften mit Respekt und setzt deren Anweisungen zuverlässig um."] },
          2: { varianten: ["{Pron_subj_groß} verhält {Pron_pron_refl} Lehrkräften gegenüber angemessen und folgt Anweisungen.", "Anweisungen der Lehrkraft setzt {Pron_subj_klein} meist zuverlässig um.", "{Pron_subj_groß} begegnet den Lehrkräften mit Respekt."] },
          1: { varianten: ["{Pron_subj_groß} reagiert zunehmend auf Ermahnungen der Lehrkraft.", "Auf Anweisungen der Lehrkraft reagiert {Pron_subj_klein} zunehmend zuverlässiger.", "Im Umgang mit den Lehrkräften gewinnt {Pron_subj_klein} an Sicherheit."] },
          0: { varianten: ["{Pron_subj_groß} übt, auf Anweisungen der Lehrkräfte angemessen zu reagieren.", "Im Umgang mit den Lehrkräften wird {Pron_subj_klein} weiterhin begleitet.", "An einem respektvollen Verhalten gegenüber den Lehrkräften arbeitet {Pron_subj_klein} weiter."] }
        }
      }
    }
  },
  arbeitsverhalten: {
    title: "Arbeitsverhalten",
    competencies: {
      konzentration: {
        label: "Konzentration und Ausdauer",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} arbeitet stets konzentriert und ausdauernd an {Pron_poss_dat_pl} Aufgaben.", "Auch über einen längeren Zeitraum kann {Pron_subj_klein} {Pron_pron_refl} konzentriert mit {Pron_poss_dat_pl} Aufgaben beschäftigen.", "{Pron_subj_groß} bleibt bei der Arbeit konzentriert und lässt {Pron_pron_refl} kaum ablenken.", "{Pron_subj_groß} arbeitet stets konzentriert und ausdauernd an {Pron_poss_dat_pl} Aufgaben. Auch über einen längeren Zeitraum bleibt {Pron_subj_klein} fokussiert und lässt {Pron_pron_refl} kaum ablenken.", "Bei der Bearbeitung {Pron_poss_gen_pl} Aufgaben zeigt {Pron_subj_klein} eine hohe Konzentration und Ausdauer. Auch in größeren Gruppen kann {Pron_subj_klein} {Pron_poss_akk_pl} Aufmerksamkeit beim Unterricht halten."] },
          2: { varianten: ["Über einen zunehmend längeren Zeitraum kann {Pron_subj_klein} {Pron_pron_refl} auf {Pron_poss_akk_pl} Aufgaben konzentrieren.", "{Pron_subj_groß} arbeitet zunehmend konzentriert an den gestellten Aufgaben.", "Im Hinblick auf {Pron_poss_akk_pl} Konzentration konnte {Pron_subj_klein} im Laufe des Schuljahres eine gute Entwicklung zeigen."] },
          1: { varianten: ["{Pron_subj_groß} zeigt bei Interesse konzentriertes Arbeiten, lässt {Pron_pron_refl} zeitweise aber auch ablenken.", "Es gelingt {Pron_obj_dat} zunehmend besser, {Pron_poss_akk_pl} Aufmerksamkeit beim Unterricht zu halten.", "Bei Themen, die {Pron_obj_akk} besonders interessieren, arbeitet {Pron_subj_klein} fokussiert.", "Bei Themen, die {Pron_obj_akk} besonders interessieren, arbeitet {Pron_subj_klein} fokussiert und ausdauernd. In anderen Phasen lässt {Pron_subj_klein} {Pron_pron_refl} leichter ablenken.", "{Pron_poss_akk_pl} Konzentration baut {Pron_subj_klein} weiter aus. Es gelingt {Pron_obj_dat} zunehmend besser, auch bei schwierigen Inhalten dranzubleiben."] },
          0: { varianten: ["{Pron_subj_groß} übt, {Pron_pron_refl} über einen längeren Zeitraum auf {Pron_poss_akk_pl} Aufgaben zu konzentrieren.", "Die Konzentration über einen längeren Zeitraum baut {Pron_subj_klein} weiter aus.", "{Pron_subj_groß} arbeitet daran, {Pron_poss_akk_pl} Aufmerksamkeit beim Unterricht zu halten."] }
        }
      },
      selbststaendigkeit: {
        label: "Selbstständigkeit",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} arbeitet sehr selbstständig und kann {Pron_pron_refl} auch bei schwierigen Aufgaben selbst helfen.", "Neue Lerninhalte erschließt {Pron_subj_klein} {Pron_pron_refl} eigenständig.", "Bei Bedarf holt {Pron_subj_klein} {Pron_pron_refl} gezielt Unterstützung.", "{Pron_subj_groß} arbeitet sehr selbstständig und kann {Pron_pron_refl} auch bei schwierigen Aufgaben selbst helfen. Neue Lerninhalte erschließt {Pron_subj_klein} {Pron_pron_refl} eigenständig, bei Bedarf holt {Pron_subj_klein} {Pron_pron_refl} gezielt Unterstützung.", "Bei der Bearbeitung {Pron_poss_gen_pl} Aufgaben arbeitet {Pron_subj_klein} sehr selbstständig. Auch in schwierigen Phasen findet {Pron_subj_klein} {Pron_pron_refl} eigene Lösungswege."] },
          2: { varianten: ["{Pron_poss_nom_pl} Aufgaben erledigt {Pron_subj_klein} zunehmend selbstständig.", "{Pron_subj_groß} kann {Pron_pron_refl} neue Inhalte zunehmend eigenständig erschließen.", "Bei Bedarf wendet {Pron_subj_klein} {Pron_pron_refl} an die Lehrkraft.", "{Pron_poss_nom_pl} Aufgaben erledigt {Pron_subj_klein} zunehmend selbstständig. Bei Bedarf holt {Pron_subj_klein} {Pron_pron_refl} gezielt Unterstützung bei der Lehrkraft."] },
          1: { varianten: ["{Pron_subj_groß} benötigt gelegentlich Ermutigung, um Aufgaben zu beginnen.", "Bei der Einführung neuer Lerninhalte benötigt {Pron_subj_klein} häufig zusätzliche Erklärungen, bevor {Pron_subj_klein} eigenständig arbeiten kann.", "{Pron_subj_groß} übt, {Pron_pron_refl} bei Schwierigkeiten zunächst selbst um eine Lösung zu bemühen."] },
          0: { varianten: ["Beim Erschließen neuer Aufgaben benötigt {Pron_subj_klein} viel Unterstützung.", "{Pron_subj_groß} arbeitet daran, {Pron_poss_akk_pl} Aufgaben zunehmend selbstständig zu bearbeiten.", "Beim Bearbeiten {Pron_poss_gen_pl} Aufgaben begleitet die Lehrkraft {Pron_obj_akk} eng."] }
        }
      },
      lernbereitschaft: {
        label: "Lernbereitschaft und Engagement",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} zeigt stets großes Interesse und arbeitet mit hoher Eigenmotivation.", "Mit großem Engagement bringt {Pron_subj_klein} {Pron_pron_refl} in das Unterrichtsgeschehen ein.", "{Pron_subj_groß} arbeitet motiviert, eigenständig und aktiv im Unterricht mit.", "{Name} arbeitet motiviert, eigenständig und aktiv im Unterricht mit. Mit großem Engagement bringt {Pron_subj_klein} {Pron_pron_refl} in das Unterrichtsgeschehen ein und bereichert es durch {Pron_poss_akk_pl} Beiträge.", "Mit großer Lernfreude und Eigenmotivation nimmt {Name} am Unterricht teil. {Pron_subj_groß} zeigt Interesse an neuen Lerninhalten und erschließt {Pron_pron_refl} diese eigenständig.", "{Name} zeichnet {Pron_pron_refl} durch {Pron_poss_akk_pl} hohe Lernbereitschaft aus. Im Unterricht beteiligt {Pron_subj_klein} {Pron_pron_refl} mit durchdachten Beiträgen."] },
          2: { varianten: ["{Pron_subj_groß} arbeitet motiviert und aktiv im Unterricht mit.", "Im Unterricht beteiligt {Pron_subj_klein} {Pron_pron_refl} mit Interesse.", "{Pron_subj_groß} arbeitet im Unterricht meist aufmerksam und interessiert mit.", "{Name} arbeitet motiviert und aktiv im Unterricht mit. Mit eigenen Beiträgen bringt {Pron_subj_klein} {Pron_pron_refl} in das Unterrichtsgeschehen ein.", "Im Unterricht zeigt sich {Name} interessiert und beteiligt {Pron_pron_refl} aktiv. Bei neuen Lerninhalten ist {Pron_subj_klein} aufmerksam und engagiert."] },
          1: { varianten: ["Bei Themen, die {Pron_obj_akk} ansprechen, zeigt {Pron_subj_klein} Interesse und Lernbereitschaft.", "{Pron_subj_groß} arbeitet zunehmend häufiger motiviert im Unterricht mit.", "Im Unterricht beteiligt {Pron_subj_klein} {Pron_pron_refl} zunehmend mit eigenen Beiträgen."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, {Pron_pron_refl} aktiv am Unterrichtsgeschehen zu beteiligen.", "An der aktiven Beteiligung am Unterricht arbeitet {Pron_subj_klein} weiter.", "{Pron_subj_groß} übt, {Pron_pron_refl} auf Unterrichtsinhalte einzulassen."] }
        }
      },
      sorgfalt: {
        label: "Sorgfalt und Genauigkeit",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} erledigt {Pron_poss_akk_pl} Arbeitsaufträge stets sorgfältig und gewissenhaft.", "Schriftliche Aufgaben erledigt {Pron_subj_klein} sorgfältig und mit großer Genauigkeit.", "Auf eine ordentliche Ausführung {Pron_poss_gen_pl} Arbeiten achtet {Pron_subj_klein} stets."] },
          2: { varianten: ["{Pron_subj_groß} achtet in der Regel auf eine ordentliche Ausführung der Arbeiten.", "Schriftliche Aufgaben erledigt {Pron_subj_klein} meist sorgfältig und konzentriert.", "{Pron_poss_nom_pl} Aufgaben bearbeitet {Pron_subj_klein} zunehmend sorgfältig."] },
          1: { varianten: ["{Pron_subj_groß} erledigt schriftliche Arbeiten schnell, jedoch nicht immer mit großer Sorgfalt.", "In {Pron_poss_dat_sg} hohen Arbeitstempo geht {Pron_obj_dat} manchmal die Sorgfalt verloren.", "{Pron_subj_groß} übt, schnelles Arbeiten mit einer gleichbleibenden Sorgfalt zu verbinden."] },
          0: { varianten: ["{Pron_subj_groß} arbeitet weiter an einer sorgfältigen Ausführung {Pron_poss_gen_pl} Aufgaben.", "An einer sorgfältigen Bearbeitung {Pron_poss_gen_pl} Aufgaben arbeitet {Pron_subj_klein} weiter.", "Die ordentliche Ausführung {Pron_poss_gen_pl} Aufgaben baut {Pron_subj_klein} weiter aus."] }
        }
      },
      ordnung_material: {
        label: "Ordnung der Arbeitsmaterialien",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} hat {Pron_poss_akk_pl} Materialien stets vollständig dabei und geht sorgsam mit ihnen um.", "{Pron_poss_nom_pl} Materialien hat {Pron_subj_klein} stets vollständig dabei.", "Mit {Pron_poss_dat_pl} Schulsachen geht {Pron_subj_klein} sorgfältig um."] },
          2: { varianten: ["{Pron_subj_groß} hat {Pron_poss_akk_pl} Materialien meist vollständig dabei und geht sorgsam mit ihnen um.", "{Pron_subj_groß} kümmert {Pron_pron_refl} zunehmend um {Pron_poss_akk_pl} Schulsachen und behandelt sie sorgfältig.", "Im Umgang mit {Pron_poss_dat_sg} Material zeigt {Pron_subj_klein} {Pron_pron_refl} sorgsam."] },
          1: { varianten: ["{Pron_subj_groß} bemüht {Pron_pron_refl} zunehmend um Ordnung am Arbeitsplatz.", "Bei der selbstständigen Ordnung {Pron_poss_gen_pl} Materialien gewinnt {Pron_subj_klein} an Sicherheit.", "{Pron_poss_nom_pl} Materialien hat {Pron_subj_klein} überwiegend vollständig dabei."] },
          0: { varianten: ["Bei der Vollständigkeit {Pron_poss_gen_pl} Materialien benötigt {Pron_subj_klein} weiterhin Unterstützung.", "{Pron_subj_groß} übt, {Pron_pron_refl} um die Vollständigkeit {Pron_poss_gen_pl} Materialien zu kümmern.", "Die selbstständige Ordnung {Pron_poss_gen_pl} Materialien baut {Pron_subj_klein} weiter auf."] }
        }
      },
      hausaufgaben: {
        label: "Hausaufgaben",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_poss_akk_pl} Hausaufgaben erledigt {Pron_subj_klein} stets zuverlässig und ordentlich.", "{Pron_subj_groß} erledigt {Pron_poss_akk_pl} Hausaufgaben zuverlässig und vollständig.", "Auf die Erledigung {Pron_poss_gen_pl} Hausaufgaben kann {Pron_subj_klein} {Pron_pron_refl} stets verlassen."] },
          2: { varianten: ["{Pron_poss_akk_pl} Hausaufgaben erledigt {Pron_subj_klein} zuverlässig und ordentlich.", "{Pron_subj_groß} erledigt {Pron_poss_akk_pl} Hausaufgaben in der Regel vollständig.", "{Pron_poss_nom_pl} Hausaufgaben sind meist vollständig erledigt."] },
          1: { varianten: ["{Pron_subj_groß} erledigt {Pron_poss_akk_pl} Hausaufgaben inzwischen zuverlässiger.", "Bei der Erledigung {Pron_poss_gen_pl} Hausaufgaben konnte {Pron_subj_klein} im Laufe des Schuljahres eine gute Entwicklung zeigen.", "{Pron_poss_nom_pl} Hausaufgaben hat {Pron_subj_klein} überwiegend dabei."] },
          0: { varianten: ["Bei der zuverlässigen Erledigung {Pron_poss_gen_pl} Hausaufgaben benötigt {Pron_subj_klein} weiterhin Unterstützung.", "{Pron_subj_groß} übt, {Pron_poss_akk_pl} Hausaufgaben zuverlässig zu erledigen.", "An einer vollständigen Erledigung {Pron_poss_gen_pl} Hausaufgaben arbeitet {Pron_subj_klein} weiter."] }
        }
      }
    }
  },
  deutsch: {
    title: "Deutsch",
    competencies: {
      stifthaltung: {
        label: "Stifthaltung und Schreibmotorik",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} hält den Stift sicher und schreibt mit lockerer Hand.", "Die Stifthaltung ist sicher und entspannt.", "Beim Schreiben zeigt {Pron_subj_klein} eine sichere und entspannte Stifthaltung."] },
          2: { varianten: ["{Pron_subj_groß} zeigt eine zunehmend sichere Stifthaltung.", "Die Stifthaltung wird zunehmend sicherer.", "Im Schreibprozess gewinnt {Pron_subj_klein} an Sicherheit in der Stifthaltung."] },
          1: { varianten: ["{Pron_subj_groß} übt die richtige Stifthaltung.", "An einer entspannten Stifthaltung arbeitet {Pron_subj_klein} weiter.", "Die richtige Stifthaltung baut {Pron_subj_klein} weiter auf."] },
          0: { varianten: ["{Pron_subj_groß} entwickelt die richtige Stifthaltung.", "An der Entwicklung einer sicheren Stifthaltung arbeitet {Pron_subj_klein} weiter.", "Die Stifthaltung wird im kommenden Schuljahr weiter aufgebaut."] }
        }
      },
      muendlicher_ausdruck: {
        label: "Mündlicher Ausdruck",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} hat keine Scheu, vor der Klasse zu sprechen, und kann Zusammenhänge sprachlich treffend beschreiben.", "In Gesprächen zeigt {Pron_subj_klein} {Pron_pron_refl} offen und mitteilungsfreudig. {Pron_poss_nom_pl} Beiträge sind sachlich und nachvollziehbar.", "{Pron_subj_groß} erzählt gerne von {Pron_poss_dat_pl} Erlebnissen, formuliert {Pron_poss_akk_pl} Meinung nachvollziehbar und vertritt diese.", "{Pron_poss_nom_sg} aktiver Wortschatz im Deutschen ist gut ausgeprägt und {Pron_subj_klein} drückt {Pron_pron_refl} klar und differenziert aus. In Gesprächen erzählt {Pron_subj_klein} gerne von {Pron_poss_dat_pl} Erlebnissen und formuliert {Pron_poss_akk_pl} Meinung nachvollziehbar.", "In Gesprächen zeigt {Pron_subj_klein} {Pron_pron_refl} offen und mitteilungsfreudig. {Pron_subj_groß} erzählt gerne von {Pron_poss_dat_pl} Erlebnissen, formuliert eigene Gedanken zusammenhängend und vertritt {Pron_poss_akk_pl} Meinung sachgerecht."] },
          2: { varianten: ["{Pron_subj_groß} drückt {Pron_pron_refl} verständlich aus und formuliert eigene Gedanken zusammenhängend.", "{Pron_subj_groß} erzählt gerne von {Pron_poss_dat_pl} Erlebnissen.", "{Pron_poss_nom_sg} aktiver Wortschatz ist gut ausgeprägt und {Pron_subj_klein} drückt {Pron_pron_refl} klar aus.", "{Pron_poss_nom_sg} aktiver Wortschatz ist gut ausgeprägt und {Pron_subj_klein} drückt {Pron_pron_refl} klar aus. In Gesprächen erzählt {Pron_subj_klein} gerne von {Pron_poss_dat_pl} Erlebnissen.", "{Pron_subj_groß} drückt {Pron_pron_refl} verständlich aus und formuliert eigene Gedanken zusammenhängend. In kleinen Gruppen beteiligt {Pron_subj_klein} {Pron_pron_refl} offen an Gesprächen."] },
          1: { varianten: ["{Pron_subj_groß} äußert {Pron_pron_refl} zu verschiedenen Themen und hört zunehmend aufmerksam zu.", "In kleinen Gruppen erzählt {Pron_subj_klein} zunehmend häufiger von {Pron_poss_dat_pl} Erlebnissen.", "{Pron_poss_nom_sg} aktiver Wortschatz baut {Pron_pron_refl} weiter auf.", "{Pron_poss_nom_sg} aktiver Wortschatz im Deutschen baut {Pron_pron_refl} weiter auf. In kleinen Gruppen erzählt {Pron_subj_klein} zunehmend häufiger von {Pron_poss_dat_pl} Erlebnissen.", "In Gesprächen zeigt {Pron_subj_klein} {Pron_pron_refl} zunehmend offener. {Pron_subj_groß} traut {Pron_pron_refl}, {Pron_poss_akk_pl} Gedanken zu äußern und {Pron_poss_akk_pl} Meinung mitzuteilen."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, {Pron_pron_refl} mündlich zu äußern und anderen zuzuhören.", "An einem zusammenhängenden mündlichen Ausdruck arbeitet {Pron_subj_klein} weiter.", "{Pron_subj_groß} übt, von {Pron_poss_dat_pl} Erlebnissen und Gefühlen zu erzählen."] }
        }
      },
      lesen_buchstaben_laute: {
        label: "Lesen – Buchstaben und Laute",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} unterscheidet alle Laute sicher und erkennt alle Buchstaben.", "Die Laut-Buchstaben-Beziehungen kennt {Pron_subj_klein} sicher.", "{Pron_subj_groß} kennt alle Buchstaben und ordnet sie sicher den passenden Lauten zu."] },
          2: { varianten: ["{Pron_subj_groß} kennt die Buchstaben und ordnet sie zunehmend sicher den Lauten zu.", "Die meisten Laut-Buchstaben-Beziehungen kennt {Pron_subj_klein} sicher.", "{Pron_subj_groß} unterscheidet die meisten Laute und kennt die zugehörigen Buchstaben."] },
          1: { varianten: ["{Pron_subj_groß} kennt bereits viele Buchstaben.", "Im Bereich der Laut-Buchstaben-Zuordnung gewinnt {Pron_subj_klein} an Sicherheit.", "An der sicheren Zuordnung der Laute zu den Buchstaben arbeitet {Pron_subj_klein} weiter."] },
          0: { varianten: ["{Pron_subj_groß} lernt die Buchstaben kennen.", "Die Buchstaben und ihre Laute erschließt {Pron_subj_klein} {Pron_pron_refl} Schritt für Schritt.", "An der Laut-Buchstaben-Zuordnung wird {Pron_subj_klein} weiter herangeführt."] }
        }
      },
      lesen_woerter_saetze: {
        label: "Lesen – Wörter und Sätze",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} liest längere Sätze und Texte flüssig und sinnverstehend.", "Wörter erfasst {Pron_subj_klein} ganzheitlich und liest längere Sätze und Texte eigenständig.", "{Pron_subj_groß} liest längere Texte zunehmend flüssig und in hohem Tempo.", "{Pron_subj_groß} erfasst Wörter ganzheitlich und liest längere Sätze und Texte flüssig und sinnverstehend. Auch unbekannte Texte erschließt {Pron_subj_klein} {Pron_pron_refl} eigenständig.", "Längere Sätze und Texte liest {Pron_subj_klein} flüssig und in hohem Tempo. Dabei versteht {Pron_subj_klein} den Sinn des Gelesenen sicher."] },
          2: { varianten: ["{Pron_subj_groß} erliest zunehmend sicher einfache Wörter.", "Einfache Wörter erliest {Pron_subj_klein} selbstständig, längere Wörter und Sätze liest {Pron_subj_klein} zunehmend eigenständig.", "{Pron_subj_groß} kann einfache kurze Wörter selbstständig erlesen. Längere Wörter und Sätze liest {Pron_subj_klein} mit Unterstützung.", "Einfache kurze Wörter erliest {Pron_subj_klein} selbstständig. Längere Wörter und Sätze liest {Pron_subj_klein} zunehmend eigenständig mit Unterstützung.", "{Pron_subj_groß} liest einfache Wörter flüssig. Bei längeren Sätzen und Texten gewinnt {Pron_subj_klein} an Sicherheit."] },
          1: { varianten: ["{Pron_subj_groß} beginnt, erste einfache Wörter zu erlesen.", "Beim Erlesen einfacher Wörter gewinnt {Pron_subj_klein} an Sicherheit.", "Einfache kurze Wörter erliest {Pron_subj_klein} mit Unterstützung."] },
          0: { varianten: ["{Pron_subj_groß} übt das Zusammenziehen von Buchstaben zu Wörtern.", "Das selbstständige Lesen einfacher Wörter befindet sich noch im Aufbau.", "An das Erlesen erster Wörter wird {Pron_subj_klein} weiter herangeführt."] }
        }
      },
      schreiben_buchstaben_woerter: {
        label: "Schreiben – Buchstaben und Wörter",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} schreibt Buchstaben formklar und in der vorgegebenen Lineatur.", "Die Buchstaben schreibt {Pron_subj_klein} ordentlich, formklar und in der vorgegebenen Lineatur.", "{Pron_poss_nom_sg} Schriftbild ist ordentlich und formklar."] },
          2: { varianten: ["{Pron_subj_groß} schreibt Buchstaben zunehmend formklar und setzt sie zu Wörtern zusammen.", "{Pron_poss_nom_sg} Schriftbild ist weitgehend ordentlich und formklar.", "Die Buchstaben schreibt {Pron_subj_klein} formklar. An der konstanten Einhaltung der Lineatur arbeitet {Pron_subj_klein} noch."] },
          1: { varianten: ["{Pron_subj_groß} übt das Schreiben von Buchstaben und ersten Wörtern.", "Das formklare Schreiben der Buchstaben baut {Pron_subj_klein} weiter aus.", "An einem ordentlichen Schriftbild arbeitet {Pron_subj_klein} weiter."] },
          0: { varianten: ["{Pron_subj_groß} lernt, Buchstaben zu schreiben.", "Das Schreiben einzelner Buchstaben befindet sich noch im Aufbau.", "An das formklare Schreiben der Buchstaben wird {Pron_subj_klein} weiter herangeführt."] }
        }
      },
      rechtschreibung: {
        label: "Rechtschreibung",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} kann Wörter nach Diktat fast fehlerfrei aufschreiben.", "Auch nicht lautgetreue Wörter kann {Pron_subj_klein} bereits fehlerfrei nach Diktat aufschreiben.", "Nach Diktat kann {Pron_subj_klein} bereits viele auch nicht lautgetreue Wörter fehlerfrei schreiben."] },
          2: { varianten: ["{Pron_subj_groß} schreibt einfache Wörter zunehmend lautgetreu.", "Das Schreiben geübter lautgetreuer Wörter nach Diktat gelingt {Pron_obj_dat} zunehmend sicher.", "Geübte lautgetreue Wörter kann {Pron_subj_klein} nach Diktat zunehmend fehlerfrei schreiben."] },
          1: { varianten: ["{Pron_subj_groß} übt das lautgetreue Verschriften einfacher Wörter.", "Beim Verschriften einfacher Wörter nach Gehör gewinnt {Pron_subj_klein} an Sicherheit.", "Das lautgetreue Schreiben einfacher Wörter baut {Pron_subj_klein} weiter auf."] },
          0: { varianten: ["{Pron_subj_groß} wird an das Verschriften erster Wörter herangeführt.", "Das Verschriften von Wörtern nach Gehör befindet sich noch im Aufbau.", "An das selbstständige Schreiben erster Wörter wird {Pron_subj_klein} weiter herangeführt."] }
        }
      }
    }
  },
  mathematik: {
    title: "Mathematik",
    competencies: {
      zahlenverstaendnis: {
        label: "Zahlenverständnis und Zahlorientierung",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["Im Zahlenraum bis 20 orientiert {Pron_subj_klein} {Pron_pron_refl} sicher und verfügt über ein sehr gutes Zahlenverständnis.", "{Pron_subj_groß} bewegt {Pron_pron_refl} sicher im Zahlenraum bis 20 und hat ein sehr gutes Zahlenverständnis aufgebaut.", "Im Zahlenraum bis 20 hat {Pron_subj_klein} ein sehr gutes Zahlenverständnis entwickelt."] },
          2: { varianten: ["Im Zahlenraum bis 20 findet {Pron_subj_klein} {Pron_pron_refl} zurecht und hat ein Zahlenverständnis aufgebaut.", "{Pron_subj_groß} bewegt {Pron_pron_refl} im Zahlenraum bis 20 zunehmend sicher.", "Im Zahlenraum bis 20 hat {Pron_subj_klein} ein gutes Zahlenverständnis entwickelt."] },
          1: { varianten: ["Im Zahlenraum bis 20 gewinnt {Pron_subj_klein} an Sicherheit.", "Das Zahlenverständnis im Zahlenraum bis 20 baut {Pron_subj_klein} weiter aus.", "{Pron_subj_groß} übt den Umgang mit Zahlen und entwickelt {Pron_poss_akk_pl} Zahlenvorstellungen."] },
          0: { varianten: ["Im Zahlenraum bis 20 orientiert {Pron_subj_klein} {Pron_pron_refl} noch unsicher.", "An das Zahlenverständnis im Zahlenraum bis 20 wird {Pron_subj_klein} weiter herangeführt.", "Das Zahlenverständnis im Zahlenraum bis 20 baut {Pron_subj_klein} im kommenden Schuljahr weiter auf."] }
        }
      },
      zahlen_erkennen_schreiben: {
        label: "Zahlen erkennen und schreiben",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} erkennt und schreibt die Zahlen bis 20 sicher.", "Die Zahlen bis 20 schreibt und erkennt {Pron_subj_klein} sicher.", "{Pron_subj_groß} kennt die Zahlen bis 20 und schreibt sie sicher."] },
          2: { varianten: ["{Pron_subj_groß} kennt die Zahlen bis 20 und schreibt sie zunehmend sicher.", "Die Zahlen bis 20 schreibt {Pron_subj_klein} zunehmend sicher.", "Beim Erkennen und Schreiben der Zahlen bis 20 gewinnt {Pron_subj_klein} an Sicherheit."] },
          1: { varianten: ["{Pron_subj_groß} lernt die Zahlen bis 20 kennen.", "Die Zahlen bis 20 erschließt {Pron_subj_klein} {Pron_pron_refl} Schritt für Schritt.", "Beim Erkennen der Zahlen bis 20 gewinnt {Pron_subj_klein} an Sicherheit."] },
          0: { varianten: ["{Pron_subj_groß} übt das Erkennen und Schreiben der Zahlen.", "Das Erkennen und Schreiben der Zahlen befindet sich noch im Aufbau.", "An das Erkennen und Schreiben der Zahlen wird {Pron_subj_klein} weiter herangeführt."] }
        }
      },
      rechnen_addition_subtraktion: {
        label: "Rechnen – Addition und Subtraktion",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["Plus- und Minusaufgaben im Zahlenraum bis 20 löst {Pron_subj_klein} sicher, eigenständig und zügig.", "{Pron_subj_groß} bewältigt alle geübten Plus- und Minusaufgaben im Zahlenraum bis 20 schnell und sicher.", "Im Zahlenraum bis 20 rechnet {Pron_subj_klein} sicher und in hohem Tempo."] },
          2: { varianten: ["Plus- und Minusaufgaben im Zahlenraum bis 20 löst {Pron_subj_klein} zunehmend selbstständig.", "{Pron_subj_groß} rechnet Plus- und Minusaufgaben im Zahlenraum bis 20 zunehmend sicher.", "Plus- und Minusaufgaben ohne Zehnerübergang rechnet {Pron_subj_klein} sicher."] },
          1: { varianten: ["{Pron_subj_groß} bearbeitet einfache Rechenaufgaben im Zahlenraum bis 20.", "Beim Rechnen im Zahlenraum bis 20 gewinnt {Pron_subj_klein} an Sicherheit.", "Einfache Plusaufgaben rechnet {Pron_subj_klein} zunehmend sicher."] },
          0: { varianten: ["{Pron_subj_groß} übt das Rechnen im Zahlenraum bis 20 mit Unterstützung.", "Das Rechnen im Zahlenraum bis 20 baut {Pron_subj_klein} weiter auf.", "Plus- und Minusaufgaben löst {Pron_subj_klein} mit Anschauungsmaterial."] }
        }
      },
      zehneruebergang: {
        label: "Zehnerübergang und Rechenstrategien",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["Den Zehnerübergang beherrscht {Pron_subj_klein} sicher und wendet verschiedene Rechenstrategien an.", "Plus- und Minusaufgaben mit Zehnerübergang rechnet {Pron_subj_klein} sicher, eigenständig und in zunehmendem Tempo.", "{Pron_subj_groß} löst Plus- und Minusaufgaben mit Zehnerübergang sicher und zügig."] },
          2: { varianten: ["Plus- und Minusaufgaben mit Zehnerübergang rechnet {Pron_subj_klein} weitgehend eigenständig.", "Beim Zehnerübergang gewinnt {Pron_subj_klein} an Sicherheit.", "Plus- und Minusaufgaben mit Zehnerübergang löst {Pron_subj_klein} mit passendem Anschauungsmaterial."] },
          1: { varianten: ["{Pron_subj_groß} übt den Zehnerübergang und entwickelt Rechenstrategien.", "An den Zehnerübergang wird {Pron_subj_klein} weiter herangeführt.", "Aufgaben mit Zehnerübergang löst {Pron_subj_klein} mit Anschauungsmaterial und benötigt dafür viel Zeit."] },
          0: { varianten: ["{Pron_subj_groß} übt grundlegende Rechenoperationen.", "An den Zehnerübergang wird {Pron_subj_klein} im kommenden Schuljahr weiter herangeführt.", "Aufgaben mit Zehnerübergang gelingen {Pron_obj_dat} mit Unterstützung der Lehrkraft und Anschauungsmaterial."] }
        }
      },
      sachaufgaben: {
        label: "Sachaufgaben und problemlösendes Denken",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["Sachaufgaben erfasst {Pron_subj_klein} schnell und findet eigenständig Lösungswege.", "{Pron_subj_groß} beweist gute Fähigkeiten im problemlösenden Denken.", "Bei Sachaufgaben findet {Pron_subj_klein} {Pron_pron_refl} eigenständig zurecht und löst sie sicher."] },
          2: { varianten: ["{Pron_subj_groß} versteht einfache Sachaufgaben und löst sie zunehmend selbstständig.", "Bei Sachaufgaben gewinnt {Pron_subj_klein} an Sicherheit.", "Einfache Sachaufgaben löst {Pron_subj_klein} mit zunehmender Selbstständigkeit."] },
          1: { varianten: ["{Pron_subj_groß} bearbeitet einfache Sachaufgaben mit Hilfestellung.", "Beim Verstehen einfacher Sachaufgaben benötigt {Pron_subj_klein} Unterstützung.", "An das Lösen einfacher Sachaufgaben wird {Pron_subj_klein} weiter herangeführt."] },
          0: { varianten: ["{Pron_subj_groß} benötigt Unterstützung beim Verstehen von Sachaufgaben.", "Beim Bearbeiten von Sachaufgaben begleitet die Lehrkraft {Pron_obj_akk} eng.", "An das Verstehen einfacher Sachaufgaben wird {Pron_subj_klein} im kommenden Schuljahr weiter herangeführt."] }
        }
      },
      groessen_geld_zeit: {
        label: "Größen – Geld und Zeit",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["Geldbeträge bestimmt {Pron_subj_klein} sicher und Uhrzeiten liest {Pron_subj_klein} sicher ab.", "{Pron_subj_groß} kennt verschiedene Geldbeträge und kann einfache Rechenaufgaben mit Geld lösen. Das Ablesen von Uhrzeiten gelingt {Pron_obj_dat} sicher.", "Im Umgang mit Geld und Uhrzeiten zeigt {Pron_subj_klein} {Pron_pron_refl} sicher."] },
          2: { varianten: ["Im Umgang mit Geldbeträgen und Uhrzeiten gewinnt {Pron_subj_klein} an Sicherheit.", "{Pron_subj_groß} kennt verschiedene Geldbeträge. Das Ablesen von Uhrzeiten gelingt {Pron_obj_dat} mit Anschauungsmaterial.", "Das Ablesen von Uhrzeiten gelingt {Pron_obj_dat} mit Unterstützung und Anschauungsmaterial."] },
          1: { varianten: ["{Pron_subj_groß} lernt Geldbeträge und Uhrzeiten kennen.", "Das Ablesen von Uhrzeiten baut {Pron_subj_klein} weiter auf.", "An den Umgang mit Geldbeträgen und Uhrzeiten wird {Pron_subj_klein} weiter herangeführt."] },
          0: { varianten: ["{Pron_subj_groß} wird an Geldbeträge und Uhrzeiten herangeführt.", "Der Umgang mit Geldbeträgen und Uhrzeiten befindet sich noch im Aufbau.", "Im Umgang mit Geld und Uhrzeiten wird {Pron_subj_klein} im kommenden Schuljahr weiter begleitet."] }
        }
      }
    }
  },
  sachunterricht: {
    title: "Sachunterricht",
    competencies: {
      naturphaenomene: {
        label: "Naturphänomene beobachten",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} beobachtet genau und beschreibt Naturphänomene differenziert.", "Naturphänomene nimmt {Pron_subj_klein} aufmerksam wahr und beschreibt sie sachgerecht.", "{Pron_subj_groß} zeigt großes Interesse an Naturphänomenen und beschreibt {Pron_poss_akk_pl} Beobachtungen differenziert."] },
          2: { varianten: ["{Pron_subj_groß} zeigt Interesse an Naturphänomenen und beschreibt {Pron_poss_akk_pl} Beobachtungen.", "Naturphänomene beobachtet {Pron_subj_klein} aufmerksam.", "An Naturphänomenen zeigt {Pron_subj_klein} Interesse und kann eigene Beobachtungen formulieren."] },
          1: { varianten: ["{Pron_subj_groß} nimmt Naturphänomene zunehmend bewusst wahr.", "Beim Beobachten und Beschreiben von Naturphänomenen gewinnt {Pron_subj_klein} an Sicherheit.", "{Pron_subj_groß} übt das genaue Beobachten und Beschreiben von Naturphänomenen."] },
          0: { varianten: ["{Pron_subj_groß} wird an die Beobachtung von Naturphänomenen herangeführt.", "Das Beobachten von Naturphänomenen baut {Pron_subj_klein} weiter auf.", "An die Beschreibung eigener Beobachtungen wird {Pron_subj_klein} weiter herangeführt."] }
        }
      },
      sachzusammenhaenge: {
        label: "Sachzusammenhänge verstehen",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} erkennt Zusammenhänge und zieht logische Schlussfolgerungen.", "Sachzusammenhänge erfasst {Pron_subj_klein} schnell und sicher.", "{Pron_subj_groß} versteht Sachzusammenhänge und kann diese eigenständig erklären."] },
          2: { varianten: ["{Pron_subj_groß} erfasst einfache Sachzusammenhänge zunehmend selbstständig.", "Sachzusammenhänge versteht {Pron_subj_klein} mit zunehmender Sicherheit.", "Bei der Erschließung von Sachzusammenhängen gewinnt {Pron_subj_klein} an Sicherheit."] },
          1: { varianten: ["{Pron_subj_groß} erkennt mit Unterstützung einfache Zusammenhänge.", "Bei der Erschließung einfacher Sachzusammenhänge wird {Pron_subj_klein} begleitet.", "An das Erfassen einfacher Sachzusammenhänge wird {Pron_subj_klein} weiter herangeführt."] },
          0: { varianten: ["{Pron_subj_groß} benötigt Hilfe beim Verstehen von Sachzusammenhängen.", "Beim Erfassen von Sachzusammenhängen begleitet die Lehrkraft {Pron_obj_akk} eng.", "An das Verstehen einfacher Sachzusammenhänge wird {Pron_subj_klein} im kommenden Schuljahr weiter herangeführt."] }
        }
      }
    }
  },
  sport: {
    title: "Sport",
    competencies: {
      bewegungsfreude: {
        label: "Bewegungsfreude und Aktivität",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} zeigt große Bewegungsfreude und beteiligt {Pron_pron_refl} stets aktiv am Sportunterricht.", "Am Sportunterricht nimmt {Pron_subj_klein} mit großer Begeisterung teil.", "Mit großer Freude und Motivation nimmt {Pron_subj_klein} am Sportunterricht teil."] },
          2: { varianten: ["Am Sportunterricht nimmt {Pron_subj_klein} motiviert teil.", "{Pron_subj_groß} beteiligt {Pron_pron_refl} mit Freude am Sportunterricht.", "Mit Freude und Motivation nimmt {Pron_subj_klein} am Sportunterricht teil."] },
          1: { varianten: ["{Pron_subj_groß} beteiligt {Pron_pron_refl} zunehmend aktiv am Sportunterricht.", "An der aktiven Teilnahme am Sportunterricht arbeitet {Pron_subj_klein} weiter.", "Am Sportunterricht nimmt {Pron_subj_klein} mit zunehmender Freude teil."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, {Pron_pron_refl} aktiv am Sportunterricht zu beteiligen.", "An der aktiven Teilnahme am Sportunterricht arbeitet {Pron_subj_klein} weiter.", "Im Sportunterricht wird {Pron_subj_klein} ermutigt, sich mit Freude einzubringen."] }
        }
      },
      bewegungskoordination: {
        label: "Bewegungskoordination",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} bewegt {Pron_pron_refl} sicher und körperbeherrscht in verschiedenen Bewegungssituationen.", "In Bewegungsabläufen zeigt {Pron_subj_klein} eine sichere Koordination.", "{Pron_subj_groß} verfügt über eine ausgeprägte Bewegungskoordination."] },
          2: { varianten: ["{Pron_subj_groß} zeigt zunehmend Sicherheit in der Bewegungskoordination.", "In der Bewegungskoordination gewinnt {Pron_subj_klein} an Sicherheit.", "Bei verschiedenen Bewegungsabläufen zeigt {Pron_subj_klein} zunehmend Sicherheit."] },
          1: { varianten: ["{Pron_subj_groß} übt grundlegende Bewegungsabläufe.", "An der Bewegungskoordination arbeitet {Pron_subj_klein} weiter.", "Bei grundlegenden Bewegungsabläufen gewinnt {Pron_subj_klein} an Sicherheit."] },
          0: { varianten: ["{Pron_subj_groß} entwickelt grundlegende motorische Fähigkeiten.", "Die Bewegungskoordination baut {Pron_subj_klein} weiter auf.", "An grundlegende Bewegungsabläufe wird {Pron_subj_klein} weiter herangeführt."] }
        }
      },
      fairness_teamgeist: {
        label: "Fairness und Teamgeist",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} verhält {Pron_pron_refl} stets fair und zeigt ausgeprägten Teamgeist.", "In Spielsituationen ist {Pron_subj_klein} stets fair und teamorientiert.", "{Pron_subj_groß} zeigt großen Teamgeist und ein faires Verhalten in Spielsituationen."] },
          2: { varianten: ["{Pron_subj_groß} spielt fair und arbeitet gut im Team.", "In Spielsituationen verhält {Pron_subj_klein} {Pron_pron_refl} fair und teamorientiert.", "{Pron_subj_groß} zeigt Teamgeist und ein faires Verhalten."] },
          1: { varianten: ["{Pron_subj_groß} zeigt zunehmend faires Verhalten in Spielsituationen.", "An einem fairen und teamorientierten Verhalten arbeitet {Pron_subj_klein} weiter.", "In Spielsituationen gewinnt {Pron_subj_klein} an Sicherheit im fairen Umgang mit anderen."] },
          0: { varianten: ["{Pron_subj_groß} übt faires Verhalten und Teamarbeit.", "An ein faires und teamorientiertes Verhalten wird {Pron_subj_klein} weiter herangeführt.", "Im fairen Umgang mit anderen Kindern wird {Pron_subj_klein} weiter begleitet."] }
        }
      }
    }
  },
  musik: {
    title: "Musik",
    competencies: {
      musikalisches_interesse: {
        label: "Musikalisches Interesse",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} zeigt großes musikalisches Interesse und beteiligt {Pron_pron_refl} aktiv am Unterricht.", "Am Musikunterricht nimmt {Pron_subj_klein} mit großer Begeisterung teil.", "Mit großer Freude und Motivation beteiligt {Pron_subj_klein} {Pron_pron_refl} am Musikunterricht."] },
          2: { varianten: ["Am Musikunterricht nimmt {Pron_subj_klein} mit Freude und Motivation teil.", "{Pron_subj_groß} zeigt Interesse am Musikunterricht und beteiligt {Pron_pron_refl} aktiv.", "Den Musikunterricht verfolgt {Pron_subj_klein} mit Freude und Interesse."] },
          1: { varianten: ["{Pron_subj_groß} zeigt zunehmendes Interesse an musikalischen Aktivitäten.", "Am Musikunterricht beteiligt {Pron_subj_klein} {Pron_pron_refl} zunehmend.", "An musikalischen Aktivitäten gewinnt {Pron_subj_klein} zunehmend Freude."] },
          0: { varianten: ["{Pron_subj_groß} wird an musikalische Aktivitäten herangeführt.", "An die Teilnahme am Musikunterricht wird {Pron_subj_klein} weiter herangeführt.", "{Pron_subj_groß} wird ermutigt, {Pron_pron_refl} am Musikunterricht zu beteiligen."] }
        }
      },
      rhythmusgefuehl: {
        label: "Rhythmusgefühl",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} verfügt über ein ausgeprägtes Rhythmusgefühl.", "Bei rhythmischen Aufgaben zeigt {Pron_subj_klein} ein sicheres Gefühl.", "{Pron_poss_nom_sg} Rhythmusgefühl ist ausgeprägt."] },
          2: { varianten: ["{Pron_subj_groß} zeigt ein gutes Rhythmusgefühl.", "{Pron_subj_groß} verfügt über ein gutes Rhythmusgefühl.", "Bei rhythmischen Aufgaben zeigt {Pron_subj_klein} ein gutes Gespür."] },
          1: { varianten: ["{Pron_subj_groß} entwickelt zunehmend Rhythmusgefühl.", "An {Pron_poss_dat_sg} Rhythmusgefühl arbeitet {Pron_subj_klein} weiter.", "Beim rhythmischen Musizieren gewinnt {Pron_subj_klein} an Sicherheit."] },
          0: { varianten: ["{Pron_subj_groß} übt das rhythmische Musizieren.", "Das Rhythmusgefühl baut {Pron_subj_klein} weiter auf.", "An rhythmische Aufgaben wird {Pron_subj_klein} weiter herangeführt."] }
        }
      },
      singen_musizieren: {
        label: "Singen und Musizieren",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} singt textsicher und mit Freude.", "Am Singen und Musizieren beteiligt {Pron_subj_klein} {Pron_pron_refl} mit Freude und Engagement.", "{Pron_subj_groß} singt mit Freude und beteiligt {Pron_pron_refl} aktiv am Musizieren."] },
          2: { varianten: ["{Pron_subj_groß} singt Lieder zunehmend textsicher mit.", "Am Singen und Musizieren beteiligt {Pron_subj_klein} {Pron_pron_refl} mit Motivation.", "Mit Freude beteiligt {Pron_subj_klein} {Pron_pron_refl} am Singen und Musizieren."] },
          1: { varianten: ["{Pron_subj_groß} beteiligt {Pron_pron_refl} am gemeinsamen Singen.", "Beim gemeinsamen Singen gewinnt {Pron_subj_klein} an Sicherheit.", "Am Singen beteiligt {Pron_subj_klein} {Pron_pron_refl} zunehmend."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, beim Singen mitzumachen.", "An die Teilnahme am gemeinsamen Singen wird {Pron_subj_klein} weiter herangeführt.", "{Pron_subj_groß} übt, {Pron_pron_refl} am gemeinsamen Singen zu beteiligen."] }
        }
      }
    }
  },
  kunst: {
    title: "Kunst",
    competencies: {
      kreativitaet: {
        label: "Kreativität und Ideenreichtum",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} zeigt großen Ideenreichtum und setzt kreative Aufgaben fantasievoll um.", "Im Kunstunterricht beweist {Pron_subj_klein} Kreativität und Fantasie.", "{Pron_subj_groß} arbeitet kreativ und bringt fantasievolle Ideen in {Pron_poss_akk_pl} Arbeiten ein."] },
          2: { varianten: ["{Pron_subj_groß} arbeitet kreativ und bringt eigene Ideen ein.", "Im Kunstunterricht beweist {Pron_subj_klein} Kreativität.", "Eigene Ideen setzt {Pron_subj_klein} kreativ um."] },
          1: { varianten: ["{Pron_subj_groß} entwickelt zunehmend eigene gestalterische Ideen.", "Bei kreativen Aufgaben gewinnt {Pron_subj_klein} an Sicherheit.", "Eigene gestalterische Ideen bringt {Pron_subj_klein} zunehmend ein."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, eigene Ideen zu entwickeln.", "An die Entwicklung eigener gestalterischer Ideen wird {Pron_subj_klein} weiter herangeführt.", "{Pron_subj_groß} übt, eigene Ideen kreativ umzusetzen."] }
        }
      },
      schneiden_kleben: {
        label: "Schneiden, Kleben, Gestalten",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} schneidet präzise aus, klebt sorgfältig und arbeitet geschickt mit verschiedenen Materialien.", "Im Schneiden, Kleben und Malen zeigt {Pron_subj_klein} {Pron_pron_refl} sicher und sorgfältig.", "Beim Schneiden, Kleben und Gestalten arbeitet {Pron_subj_klein} präzise und sorgfältig."] },
          2: { varianten: ["{Pron_subj_groß} zeigt zunehmend Geschicklichkeit beim Schneiden und Kleben.", "Im Schneiden, Kleben und Malen gewinnt {Pron_subj_klein} an Sicherheit.", "Beim Schneiden, Kleben und Gestalten arbeitet {Pron_subj_klein} zunehmend sorgfältig."] },
          1: { varianten: ["{Pron_subj_groß} übt den Umgang mit Schere und Klebstoff.", "Beim Schneiden und Kleben gewinnt {Pron_subj_klein} an Sicherheit.", "Den Umgang mit Schere und Klebstoff baut {Pron_subj_klein} weiter auf."] },
          0: { varianten: ["{Pron_subj_groß} entwickelt feinmotorische Fertigkeiten im Umgang mit Arbeitsmaterialien.", "An den Umgang mit Schere und Klebstoff wird {Pron_subj_klein} weiter herangeführt.", "Im Schneiden und Kleben wird {Pron_subj_klein} weiter begleitet."] }
        }
      },
      feinmotorik: {
        label: "Feinmotorische Fähigkeiten",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} schneidet, klebt und malt präzise und sorgfältig.", "Im Umgang mit Arbeitsmaterialien zeigt {Pron_subj_klein} sichere Feinmotorik.", "{Pron_subj_groß} verfügt über eine sichere und präzise Feinmotorik."] },
          2: { varianten: ["{Pron_subj_groß} zeigt zunehmend Geschicklichkeit im Umgang mit Arbeitsmaterialien.", "Im Umgang mit Arbeitsmaterialien gewinnt {Pron_subj_klein} an Sicherheit.", "{Pron_poss_nom_pl} feinmotorischen Fähigkeiten baut {Pron_subj_klein} zunehmend aus."] },
          1: { varianten: ["{Pron_subj_groß} übt den Umgang mit verschiedenen Gestaltungsmaterialien.", "An {Pron_poss_dat_pl} feinmotorischen Fähigkeiten arbeitet {Pron_subj_klein} weiter.", "Im Umgang mit Gestaltungsmaterialien gewinnt {Pron_subj_klein} an Sicherheit."] },
          0: { varianten: ["{Pron_subj_groß} entwickelt feinmotorische Fähigkeiten.", "{Pron_poss_nom_pl} feinmotorischen Fähigkeiten baut {Pron_subj_klein} weiter auf.", "An feinmotorische Tätigkeiten wird {Pron_subj_klein} weiter herangeführt."] }
        }
      },
      farbgefuehl: {
        label: "Farbgefühl",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} verfügt über ein ausgeprägtes Farbgefühl und setzt Farben gezielt ein.", "Im Umgang mit Farben zeigt {Pron_subj_klein} ein sicheres Gespür.", "{Pron_poss_nom_sg} Farbgefühl ist ausgeprägt und {Pron_subj_klein} kombiniert Farben gezielt."] },
          2: { varianten: ["{Pron_subj_groß} wählt Farben bewusst aus und kombiniert sie ansprechend.", "Im Umgang mit Farben zeigt {Pron_subj_klein} ein gutes Gefühl.", "Farben setzt {Pron_subj_klein} bewusst und ansprechend ein."] },
          1: { varianten: ["{Pron_subj_groß} experimentiert mit Farben.", "Im Umgang mit Farben gewinnt {Pron_subj_klein} an Sicherheit.", "Das Experimentieren mit Farben baut {Pron_subj_klein} weiter aus."] },
          0: { varianten: ["{Pron_subj_groß} lernt den Umgang mit Farben kennen.", "An den Umgang mit Farben wird {Pron_subj_klein} weiter herangeführt.", "Das Farbgefühl baut {Pron_subj_klein} weiter auf."] }
        }
      }
    }
  },
  religion: {
    title: "Religion",
    competencies: {
      religion_interesse: {
        label: "Interesse und Mitarbeit",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} zeigt großes Interesse am Religionsunterricht und beteiligt {Pron_pron_refl} aktiv.", "Am Religionsunterricht nimmt {Pron_subj_klein} mit großer Freude und Engagement teil.", "Mit Begeisterung beteiligt {Pron_subj_klein} {Pron_pron_refl} am Religionsunterricht."] },
          2: { varianten: ["Am Religionsunterricht nimmt {Pron_subj_klein} mit Freude und Motivation teil.", "Den Religionsunterricht verfolgt {Pron_subj_klein} mit Interesse und Motivation.", "{Pron_subj_groß} zeigt Interesse am Religionsunterricht und beteiligt {Pron_pron_refl} aktiv."] },
          1: { varianten: ["Am Religionsunterricht beteiligt {Pron_subj_klein} {Pron_pron_refl} zunehmend.", "An religiösen Themen zeigt {Pron_subj_klein} zunehmend Interesse.", "{Pron_subj_groß} verfolgt den Religionsunterricht und beteiligt {Pron_pron_refl} bei vertrauten Themen."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, {Pron_pron_refl} aktiv am Religionsunterricht zu beteiligen.", "An die Teilnahme am Religionsunterricht wird {Pron_subj_klein} weiter herangeführt.", "Im Religionsunterricht wird {Pron_subj_klein} ermutigt, {Pron_pron_refl} einzubringen."] }
        }
      },
      religion_neugier: {
        label: "Neugier und Fragen",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} folgt den Inhalten des Religionsunterrichts mit großer Neugier und stellt interessierte Fragen.", "Neugierig und wissbegierig verfolgt {Pron_subj_klein} die Themen des Religionsunterrichts und bringt eigene Fragen ein.", "Den Geschichten und Themen des Religionsunterrichts begegnet {Pron_subj_klein} mit großer Neugier und stellt dazu durchdachte Fragen."] },
          2: { varianten: ["{Pron_subj_groß} folgt den Inhalten des Religionsunterrichts interessiert und stellt Fragen.", "Mit Neugier verfolgt {Pron_subj_klein} die Themen des Religionsunterrichts und stellt dazu Fragen.", "Den Inhalten des Religionsunterrichts folgt {Pron_subj_klein} aufmerksam und bringt eigene Fragen ein."] },
          1: { varianten: ["{Pron_subj_groß} zeigt zunehmend Neugier auf die Inhalte des Religionsunterrichts.", "Bei ansprechenden Themen stellt {Pron_subj_klein} gelegentlich Fragen.", "Den Inhalten des Religionsunterrichts folgt {Pron_subj_klein} zunehmend interessiert und stellt erste eigene Fragen."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, Fragen zu den Inhalten des Religionsunterrichts zu stellen.", "Im Religionsunterricht wird {Pron_subj_klein} ermutigt, neugierig nachzufragen.", "Das Interesse an den Inhalten des Religionsunterrichts wird bei {Pron_obj_dat} weiter geweckt."] }
        }
      },
      religion_gespraeche: {
        label: "Gespräche und Reflexion",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["In Gesprächen bringt {Pron_subj_klein} {Pron_pron_refl} mit durchdachten Beiträgen ein und reflektiert religiöse Themen sachgerecht.", "{Pron_subj_groß} äußert {Pron_pron_refl} differenziert zu religiösen Fragestellungen und hört anderen aufmerksam zu.", "{Pron_poss_nom_pl} Gesprächsbeiträge im Religionsunterricht sind nachvollziehbar und bereichernd."] },
          2: { varianten: ["In Gesprächen bringt {Pron_subj_klein} {Pron_pron_refl} mit eigenen Gedanken ein.", "{Pron_subj_groß} äußert {Pron_pron_refl} zu religiösen Themen und hört anderen zu.", "Bei Gesprächen über religiöse Inhalte beteiligt {Pron_subj_klein} {Pron_pron_refl} aktiv."] },
          1: { varianten: ["{Pron_subj_groß} äußert {Pron_pron_refl} zunehmend zu religiösen Themen.", "In Gesprächen über religiöse Inhalte gewinnt {Pron_subj_klein} an Sicherheit.", "An Gesprächen im Religionsunterricht beteiligt {Pron_subj_klein} {Pron_pron_refl} mit zunehmender Sicherheit."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, {Pron_pron_refl} an Gesprächen im Religionsunterricht zu beteiligen.", "An die Beteiligung an religiösen Gesprächen wird {Pron_subj_klein} weiter herangeführt.", "{Pron_subj_groß} übt, {Pron_pron_refl} im Religionsunterricht mit eigenen Beiträgen einzubringen."] }
        }
      },
      religion_inhalte: {
        label: "Umgang mit Inhalten und Geschichten",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} erfasst religiöse Inhalte und biblische Geschichten sicher und stellt Bezüge zum eigenen Leben her.", "Biblische Geschichten und religiöse Inhalte erschließt {Pron_subj_klein} {Pron_pron_refl} sicher und kann sie nacherzählen.", "{Pron_subj_groß} versteht religiöse Inhalte und kann diese eigenständig wiedergeben."] },
          2: { varianten: ["{Pron_subj_groß} versteht religiöse Inhalte und biblische Geschichten zunehmend selbstständig.", "Biblische Geschichten erschließt {Pron_subj_klein} {Pron_pron_refl} mit zunehmender Sicherheit.", "Religiöse Inhalte und Geschichten gibt {Pron_subj_klein} verständlich wieder."] },
          1: { varianten: ["Beim Verstehen religiöser Inhalte gewinnt {Pron_subj_klein} an Sicherheit.", "An das Erfassen biblischer Geschichten wird {Pron_subj_klein} weiter herangeführt.", "Religiöse Inhalte erschließt {Pron_subj_klein} {Pron_pron_refl} mit Unterstützung."] },
          0: { varianten: ["{Pron_subj_groß} wird an religiöse Inhalte und biblische Geschichten herangeführt.", "Beim Verstehen religiöser Inhalte begleitet die Lehrkraft {Pron_obj_akk} eng.", "An biblische Geschichten und religiöse Inhalte wird {Pron_subj_klein} weiter herangeführt."] }
        }
      }
    }
  },
  ethik: {
    title: "Ethik",
    competencies: {
      ethik_interesse: {
        label: "Interesse und Mitarbeit",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} zeigt großes Interesse am Ethikunterricht und beteiligt {Pron_pron_refl} aktiv.", "Am Ethikunterricht nimmt {Pron_subj_klein} mit großer Freude und Engagement teil.", "Mit Begeisterung beteiligt {Pron_subj_klein} {Pron_pron_refl} am Ethikunterricht."] },
          2: { varianten: ["Am Ethikunterricht nimmt {Pron_subj_klein} mit Freude und Motivation teil.", "Den Ethikunterricht verfolgt {Pron_subj_klein} mit Interesse und Motivation.", "{Pron_subj_groß} zeigt Interesse am Ethikunterricht und beteiligt {Pron_pron_refl} aktiv."] },
          1: { varianten: ["Am Ethikunterricht beteiligt {Pron_subj_klein} {Pron_pron_refl} zunehmend.", "An ethischen Themen zeigt {Pron_subj_klein} zunehmend Interesse.", "{Pron_subj_groß} verfolgt den Ethikunterricht und beteiligt {Pron_pron_refl} bei vertrauten Themen."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, {Pron_pron_refl} aktiv am Ethikunterricht zu beteiligen.", "An die Teilnahme am Ethikunterricht wird {Pron_subj_klein} weiter herangeführt.", "Im Ethikunterricht wird {Pron_subj_klein} ermutigt, {Pron_pron_refl} einzubringen."] }
        }
      },
      ethik_neugier: {
        label: "Neugier und Fragen",
        tendenz: "positiv",
        levels: {
          3: { varianten: ["{Pron_subj_groß} folgt den Inhalten des Ethikunterrichts mit großer Neugier und stellt interessierte Fragen.", "Neugierig und wissbegierig verfolgt {Pron_subj_klein} die Themen des Ethikunterrichts und bringt eigene Fragen ein.", "Den Geschichten und Fragestellungen des Ethikunterrichts begegnet {Pron_subj_klein} mit großer Neugier und stellt dazu durchdachte Fragen."] },
          2: { varianten: ["{Pron_subj_groß} folgt den Inhalten des Ethikunterrichts interessiert und stellt Fragen.", "Mit Neugier verfolgt {Pron_subj_klein} die Themen des Ethikunterrichts und stellt dazu Fragen.", "Den Inhalten des Ethikunterrichts folgt {Pron_subj_klein} aufmerksam und bringt eigene Fragen ein."] },
          1: { varianten: ["{Pron_subj_groß} zeigt zunehmend Neugier auf die Inhalte des Ethikunterrichts.", "Bei ansprechenden Themen stellt {Pron_subj_klein} gelegentlich Fragen.", "Den Inhalten des Ethikunterrichts folgt {Pron_subj_klein} zunehmend interessiert und stellt erste eigene Fragen."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, Fragen zu den Inhalten des Ethikunterrichts zu stellen.", "Im Ethikunterricht wird {Pron_subj_klein} ermutigt, neugierig nachzufragen.", "Das Interesse an den Inhalten des Ethikunterrichts wird bei {Pron_obj_dat} weiter geweckt."] }
        }
      },
      ethik_gespraeche: {
        label: "Gespräche und Reflexion",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["In Gesprächen bringt {Pron_subj_klein} {Pron_pron_refl} mit durchdachten Beiträgen ein und reflektiert ethische Fragestellungen sachgerecht.", "{Pron_subj_groß} äußert {Pron_pron_refl} differenziert zu ethischen Themen und hört anderen aufmerksam zu.", "{Pron_poss_nom_pl} Gesprächsbeiträge im Ethikunterricht sind nachvollziehbar und bereichernd."] },
          2: { varianten: ["In Gesprächen bringt {Pron_subj_klein} {Pron_pron_refl} mit eigenen Gedanken ein.", "{Pron_subj_groß} äußert {Pron_pron_refl} zu ethischen Themen und hört anderen zu.", "Bei Gesprächen über ethische Fragestellungen beteiligt {Pron_subj_klein} {Pron_pron_refl} aktiv."] },
          1: { varianten: ["{Pron_subj_groß} äußert {Pron_pron_refl} zunehmend zu ethischen Themen.", "In Gesprächen über ethische Inhalte gewinnt {Pron_subj_klein} an Sicherheit.", "An Gesprächen im Ethikunterricht beteiligt {Pron_subj_klein} {Pron_pron_refl} mit zunehmender Sicherheit."] },
          0: { varianten: ["{Pron_subj_groß} wird ermutigt, {Pron_pron_refl} an Gesprächen im Ethikunterricht zu beteiligen.", "An die Beteiligung an ethischen Gesprächen wird {Pron_subj_klein} weiter herangeführt.", "{Pron_subj_groß} übt, {Pron_pron_refl} im Ethikunterricht mit eigenen Beiträgen einzubringen."] }
        }
      },
      ethik_inhalte: {
        label: "Umgang mit Inhalten und Geschichten",
        tendenz: "neutral",
        levels: {
          3: { varianten: ["{Pron_subj_groß} erfasst ethische Inhalte und Geschichten sicher und stellt Bezüge zum eigenen Leben her.", "Geschichten und ethische Fragestellungen erschließt {Pron_subj_klein} {Pron_pron_refl} sicher und kann sie reflektieren.", "{Pron_subj_groß} versteht ethische Inhalte und kann diese eigenständig wiedergeben."] },
          2: { varianten: ["{Pron_subj_groß} versteht ethische Inhalte und Geschichten zunehmend selbstständig.", "Geschichten und ethische Inhalte erschließt {Pron_subj_klein} {Pron_pron_refl} mit zunehmender Sicherheit.", "Ethische Inhalte und Geschichten gibt {Pron_subj_klein} verständlich wieder."] },
          1: { varianten: ["Beim Verstehen ethischer Inhalte gewinnt {Pron_subj_klein} an Sicherheit.", "An das Erfassen ethischer Geschichten wird {Pron_subj_klein} weiter herangeführt.", "Ethische Inhalte erschließt {Pron_subj_klein} {Pron_pron_refl} mit Unterstützung."] },
          0: { varianten: ["{Pron_subj_groß} wird an ethische Inhalte und Geschichten herangeführt.", "Beim Verstehen ethischer Inhalte begleitet die Lehrkraft {Pron_obj_akk} eng.", "An ethische Geschichten und Inhalte wird {Pron_subj_klein} weiter herangeführt."] }
        }
      }
    }
  }
};

// ============================================================
// PRONOMEN-SYSTEM (alle grammatikalischen Formen)
// ============================================================
// Gemeinsame Reihenfolge der Bereiche (Eingabemaske, Zeugnis, Editor)
const VERBAL_AREA_ORDER = ['sozialverhalten', 'arbeitsverhalten', 'deutsch', 'mathematik', 'sachunterricht', 'kunst', 'musik', 'religion', 'ethik', 'sport'];

// SCHRITT 1: Welche Kompetenz eroeffnet einen Bereich? (null = erste angekreuzte)
const BEREICHS_EROEFFNUNG = {
  sozialverhalten: "integration",
  arbeitsverhalten: "lernbereitschaft",
  deutsch: "muendlicher_ausdruck",
  mathematik: "zahlenverstaendnis",
  sachunterricht: null,
  sport: "bewegungsfreude",
  musik: "musikalisches_interesse",
  kunst: "kreativitaet",
  religion: "religion_interesse",
  ethik: "ethik_interesse"
};

// SCHRITT 3: Kuratierte Namens-Eroeffnungssaetze (beginnen mit {Name})
const EROEFFNUNG_VARIANTEN = {
  arbeitsverhalten: { lernbereitschaft: {
    3: ["{Name} arbeitet motiviert, eigenstaendig und aktiv im Unterricht mit.".replace("eigenstaendig","eigenständig"),
        "{Name} zeigt stets grosses Interesse und arbeitet mit hoher Eigenmotivation.".replace("grosses","großes")],
    2: ["{Name} arbeitet motiviert und aktiv im Unterricht mit.",
        "{Name} arbeitet im Unterricht aufmerksam und interessiert mit."],
    1: ["{Name} arbeitet zunehmend haeufiger motiviert im Unterricht mit.".replace("haeufiger","häufiger"),
        "{Name} zeigt bei ansprechenden Themen Interesse und Lernbereitschaft."],
    0: ["{Name} wird ermutigt, {Pron_pron_refl} aktiv am Unterrichtsgeschehen zu beteiligen."]
  }},
  deutsch: { muendlicher_ausdruck: {
    3: ["{Name} hat keine Scheu, vor der Klasse zu sprechen, und kann Zusammenhaenge sprachlich treffend beschreiben.".replace("Zusammenhaenge","Zusammenhänge"),
        "{Name} aeussert {Pron_pron_refl} im Unterricht offen und beschreibt Zusammenhaenge sprachlich treffend.".replace("aeussert","äußert").replace("Zusammenhaenge","Zusammenhänge")],
    2: ["{Name} drueckt {Pron_pron_refl} verstaendlich aus und formuliert eigene Gedanken zusammenhaengend.".replace("drueckt","drückt").replace("verstaendlich","verständlich").replace("zusammenhaengend","zusammenhängend")],
    1: ["{Name} aeussert {Pron_pron_refl} zu verschiedenen Themen und hoert zunehmend aufmerksam zu.".replace("aeussert","äußert").replace("hoert","hört")],
    0: ["{Name} wird ermutigt, {Pron_pron_refl} muendlich zu aeussern und anderen zuzuhoeren.".replace("muendlich","mündlich").replace("aeussern","äußern").replace("zuzuhoeren","zuzuhören")]
  }},
  mathematik: { zahlenverstaendnis: {
    3: ["{Name} bewegt {Pron_pron_refl} sicher im Zahlenraum bis 20 und hat ein sehr gutes Zahlenverstaendnis aufgebaut.".replace("Zahlenverstaendnis","Zahlenverständnis")],
    2: ["{Name} bewegt {Pron_pron_refl} im Zahlenraum bis 20 zunehmend sicher."],
    1: ["{Name} uebt den Umgang mit Zahlen und entwickelt {Pron_poss_akk_pl} Zahlenvorstellungen.".replace("uebt","übt")],
    0: ["{Name} orientiert {Pron_pron_refl} im Zahlenraum bis 20 noch unsicher."]
  }},
  sport: { bewegungsfreude: {
    3: ["{Name} zeigt grosse Bewegungsfreude und beteiligt {Pron_pron_refl} stets aktiv am Sportunterricht.".replace("grosse","große")],
    2: ["{Name} nimmt motiviert am Sportunterricht teil."],
    1: ["{Name} beteiligt {Pron_pron_refl} zunehmend aktiv am Sportunterricht."],
    0: ["{Name} wird ermutigt, {Pron_pron_refl} aktiv am Sportunterricht zu beteiligen."]
  }},
  musik: { musikalisches_interesse: {
    3: ["{Name} zeigt grosses musikalisches Interesse und beteiligt {Pron_pron_refl} aktiv am Unterricht.".replace("grosses","großes")],
    2: ["{Name} nimmt mit Freude und Motivation am Musikunterricht teil."],
    1: ["{Name} zeigt zunehmendes Interesse an musikalischen Aktivitaeten.".replace("Aktivitaeten","Aktivitäten")],
    0: ["{Name} wird an musikalische Aktivitaeten herangefuehrt.".replace("Aktivitaeten","Aktivitäten").replace("herangefuehrt","herangeführt")]
  }},
  kunst: { kreativitaet: {
    3: ["{Name} zeigt grossen Ideenreichtum und setzt kreative Aufgaben fantasievoll um.".replace("grossen","großen")],
    2: ["{Name} arbeitet kreativ und bringt eigene Ideen ein."],
    1: ["{Name} entwickelt zunehmend eigene gestalterische Ideen."],
    0: ["{Name} wird ermutigt, eigene Ideen zu entwickeln."]
  }},
  religion: { religion_interesse: {
    3: ["{Name} zeigt grosses Interesse am Religionsunterricht und beteiligt {Pron_pron_refl} aktiv.".replace("grosses","großes")],
    2: ["{Name} nimmt mit Freude und Motivation am Religionsunterricht teil."],
    1: ["{Name} beteiligt {Pron_pron_refl} zunehmend am Religionsunterricht."],
    0: ["{Name} wird ermutigt, {Pron_pron_refl} aktiv am Religionsunterricht zu beteiligen."]
  }},
  ethik: { ethik_interesse: {
    3: ["{Name} zeigt grosses Interesse am Ethikunterricht und beteiligt {Pron_pron_refl} aktiv.".replace("grosses","großes")],
    2: ["{Name} nimmt mit Freude und Motivation am Ethikunterricht teil."],
    1: ["{Name} beteiligt {Pron_pron_refl} zunehmend am Ethikunterricht."],
    0: ["{Name} wird ermutigt, {Pron_pron_refl} aktiv am Ethikunterricht zu beteiligen."]
  }}
};

// SCHRITT 4: Inhaltsbasierte Verkettung
// Uebergangswoerter NUR zwischen Kompetenzen, die fachlich aufeinander aufbauen.
// Reihenfolge zaehlt: { von, zu } = "zu" folgt direkt auf "von".
const KOMPETENZ_AUFBAU = {
  // Deutsch
  "deutsch_stifthaltung→deutsch_schreiben_buchstaben_woerter": "Dabei",
  "deutsch_lesen_buchstaben_laute→deutsch_lesen_woerter_saetze": "Darauf aufbauend",
  "deutsch_schreiben_buchstaben_woerter→deutsch_rechtschreibung": "Darauf aufbauend",
  // Mathematik
  "mathematik_zahlenverstaendnis→mathematik_rechnen_addition_subtraktion": "Auf dieser Grundlage",
  "mathematik_rechnen_addition_subtraktion→mathematik_zehneruebergang": "Dabei",
  "mathematik_rechnen_addition_subtraktion→mathematik_sachaufgaben": "Darauf aufbauend",
  // Sozialverhalten
  "sozialverhalten_integration→sozialverhalten_umgang_mitschueler": "Dabei"
};

// Liefert den passenden Konnektor, falls "thisComp" inhaltlich auf "prevComp" aufbaut.
function getAufbauKonnektor(areaKey, prevComp, thisComp) {
  if (!prevComp || !thisComp) return null;
  const key = areaKey + '_' + prevComp + '→' + areaKey + '_' + thisComp;
  return KOMPETENZ_AUFBAU[key] || null;
}

// Ordnet die Kompetenzen so, dass aufeinander aufbauende direkt nebeneinander stehen.
function chainByAufbau(areaKey, openerEntry, rest) {
  const pool = rest.slice();
  const result = [];
  if (openerEntry) result.push(openerEntry);
  else if (pool.length) result.push(pool.shift());
  while (pool.length) {
    const lastComp = result[result.length - 1].compKey;
    let nextIdx = pool.findIndex(function(e) { return getAufbauKonnektor(areaKey, lastComp, e.compKey) !== null; });
    if (nextIdx === -1) nextIdx = 0;
    result.push(pool.splice(nextIdx, 1)[0]);
  }
  return result;
}

// Setzt einen Konnektor an den Satzanfang (nur bei einfachen "Er/Sie VERB ..."-Saetzen).
function applyUebergang(satz, wort) {
  const m = satz.match(/^(Er|Sie) (\S+) ([\s\S]*)$/);
  if (!m) return satz; // Inversionssaetze behalten ihren thematischen Anker
  if (m[3].indexOf('und ') === 0) return satz; // koordinierte Verben (z. B. "erkennt und schreibt") nicht umstellen
  if (/[.,;:!?]/.test(m[2])) return satz; // Verb mit Satzzeichen (z. B. "übt,") nicht umstellen
  const pron = (m[1] === 'Er') ? 'er' : 'sie';
  return wort + ' ' + m[2] + ' ' + pron + ' ' + m[3];
}

// Eröffnungssatz eines Absatzes: enthält immer den Namen des Kindes –
// mal am Satzanfang („Nele bewegt sich …“), mal nach einer Umstellung
// („Im Zahlenraum bis 20 bewegt sich Nele …“).
// Platzhalter, an deren Stelle der Name grammatisch passt (Subjekt oder Objekt):
const NAME_ERSETZBAR = ['Pron_subj_groß', 'Pron_subj_gross', 'Pron_subj_klein', 'Pron_obj_dat', 'Pron_obj_akk'];

function ersterPlatzhalter(satz) {
  const m = satz.match(/\{(Name|Pron_[A-Za-zß_]+)\}/);
  return m ? m[1] : null;
}

// Passt der Name in diesen Satz? (erster Platzhalter ist {Name}, Subjekt oder Objekt –
// nicht bei Sätzen, die mit einem Possessivpronomen beginnen wie „Ihre Beiträge …“)
function nameEinsetzbar(satz) {
  const p = ersterPlatzhalter(satz);
  return p === 'Name' || NAME_ERSETZBAR.indexOf(p) !== -1;
}

// Ersetzt den ersten passenden Platzhalter durch {Name}.
// „bewegt {Pron_subj_klein} {Pron_pron_refl}“ wird zu „bewegt sich {Name}“ (natürliche Wortstellung).
function nameEinsetzen(satz) {
  const p = ersterPlatzhalter(satz);
  if (!p || p === 'Name') return satz;
  if (p === 'Pron_subj_klein') {
    const i = satz.indexOf('{Pron_subj_klein}');
    if (satz.indexOf('{Pron_subj_klein} {Pron_pron_refl}') === i) {
      return satz.replace('{Pron_subj_klein} {Pron_pron_refl}', '{Pron_pron_refl} {Name}');
    }
  }
  return satz.replace('{' + p + '}', '{Name}');
}

function buildOpenerSatz(areaKey, compKey, varianten, level, studentId, fullKey, geschlecht, name) {
  // Pool: kuratierte Namens-Eröffnungen + alle Varianten der Stufe, in die der Name passt.
  // Ohne Doppelgewichtung, damit umgestellte Sätze öfter vorkommen.
  let pool = [];
  const a = EROEFFNUNG_VARIANTEN[areaKey];
  const curated = a && a[compKey] && a[compKey][level];
  if (curated && curated.length) pool = pool.concat(curated);
  pool = pool.concat(varianten.filter(nameEinsetzbar));
  if (pool.length === 0) pool = varianten.slice(); // kein Satz mit Platz für den Namen
  const roh = nameEinsetzen(chooseVariante(pool, studentId, fullKey + '_' + level + '_open'));
  return capFirst(applyPronouns(roh, geschlecht, name));
}

const PRONOMEN = {
  junge: {
    Pron_subj_gross: "Er",
    Pron_subj_klein: "er",
    Pron_obj_akk: "ihn",
    Pron_obj_dat: "ihm",
    Pron_pron_refl: "sich",
    Pron_poss_nom_sg: "sein",
    Pron_poss_akk_sg: "seinen",
    Pron_poss_dat_sg: "seinem",
    Pron_poss_nom_pl: "seine",
    Pron_poss_akk_pl: "seine",
    Pron_poss_dat_pl: "seinen",
    Pron_poss_dat_sg_f: "seiner",
    Pron_poss_gen_pl: "seiner"
  },
  maedchen: {
    Pron_subj_gross: "Sie",
    Pron_subj_klein: "sie",
    Pron_obj_akk: "sie",
    Pron_obj_dat: "ihr",
    Pron_pron_refl: "sich",
    Pron_poss_nom_sg: "ihr",
    Pron_poss_akk_sg: "ihren",
    Pron_poss_dat_sg: "ihrem",
    Pron_poss_nom_pl: "ihre",
    Pron_poss_akk_pl: "ihre",
    Pron_poss_dat_pl: "ihren",
    Pron_poss_dat_sg_f: "ihrer",
    Pron_poss_gen_pl: "ihrer"
  }
};

// Ersetzt alle Platzhalter in einem Satz durch die korrekten Formen.
// Akzeptiert {Pron_subj_gross} und {Pron_subj_groß}.
function applyPronouns(text, geschlecht, name) {
  const formen = PRONOMEN[geschlecht] || PRONOMEN.junge;
  let result = text;
  if (name !== undefined && name !== null) {
    result = result.split("{Name}").join(name);
  }
  result = result.split("{Pron_subj_groß}").join("{Pron_subj_gross}");
  Object.keys(formen).forEach(key => {
    result = result.split("{" + key + "}").join(formen[key]);
  });
  return result;
}

// ============================================================
// Deterministische Variantenauswahl per Hash
// ============================================================
function chooseVariante(varianten, studentId, kompetenzName) {
  if (!Array.isArray(varianten) || varianten.length === 0) return "";
  const key = String(studentId) + String(kompetenzName);
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash + key.charCodeAt(i)) % 1000000;
  }
  return varianten[hash % varianten.length];
}

// Erster Buchstabe gross (faengt sentence-initial Platzhalter wie {Pron_poss_nom_pl} ab)
function capFirst(s) {
  if (!s) return s;
  // Grossschreibung am Satzanfang und nach Satzzeichen (. ! ?)
  return s.replace(/(^\s*|[.!?]\s+)([a-zäöüß])/g, function(m, p1, p2) {
    return p1 + p2.toUpperCase();
  });
}

// Liefert den fertigen Satz fuer eine Kompetenz/Stufe.
// useName=true ersetzt das fuehrende Subjekt-Pronomen durch den Namen.
function buildKompetenzSatz(varianten, level, studentId, fullKey, geschlecht, name, useName) {
  if (useName) {
    let roh = chooseVariante(varianten, studentId, fullKey + "_" + level);
    const subjektVariante = varianten.find(v => v.indexOf("{Pron_subj_groß}") === 0 || v.indexOf("{Pron_subj_gross}") === 0);
    if (subjektVariante) roh = subjektVariante;
    roh = roh.replace("{Pron_subj_groß}", "{Name}").replace("{Pron_subj_gross}", "{Name}");
    return capFirst(applyPronouns(roh, geschlecht, name));
  }
  // Folgesatz: Namens-Varianten ausschliessen (Name nur im Eroeffnungssatz)
  let pool = varianten.filter(v => v.indexOf("{Name}") === -1 && v.indexOf("Auch ") !== 0);
  if (pool.length === 0) pool = varianten.filter(v => v.indexOf("{Name}") === -1);
  if (pool.length === 0) pool = varianten;
  const roh = chooseVariante(pool, studentId, fullKey + "_" + level);
  return capFirst(applyPronouns(roh, geschlecht, name));
}


// ==================== VERBALZEUGNIS FUNKTIONEN ====================

let currentVerbalStudent = null;
let verbalAssessmentData = {};

// Rendere Schüler-Dropdown für Verbalzeugnis
function renderVerbalStudentSelect() {
    const select = document.getElementById('verbal-student-select');
    if (!select) return;
    
    const activeStudents = getActiveStudents();
    
    select.innerHTML = '<option value="">-- Schüler wählen --</option>';
    activeStudents.forEach(student => {
        const option = document.createElement('option');
        option.value = student.id;
        option.textContent = `${student.vorname} ${student.nachname}`;
        select.appendChild(option);
    });
}

// Lade Verbal-Assessment für Schüler
async function loadVerbalAssessment() {
    await loadCustomTemplates();
    const select = document.getElementById('verbal-student-select');
    const studentId = parseInt(select.value);
    
    if (!studentId) {
        document.getElementById('verbal-content').style.display = 'none';
        return;
    }
    
    currentVerbalStudent = studentId;
    const student = classData.students.find(s => s.id === studentId);
    
    console.log('Loading verbal assessment for student:', studentId);
    
    // Lade gespeicherte Bewertungen
    const saved = await window.electronAPI.getVerbalAssessment(studentId);
    verbalAssessmentData = saved?.assessments || {};
    
    // Lade bearbeiteten Text, falls vorhanden
    const savedEditedText = saved?.editedText || null;
    if (savedEditedText) {
        document.getElementById('verbal-edit-text').value = savedEditedText;
        document.getElementById('verbal-edit-text').dataset.originalText = savedEditedText;
    } else {
        document.getElementById('verbal-edit-text').value = '';
        document.getElementById('verbal-edit-text').dataset.originalText = '';
    }
    
    console.log('Loaded assessments:', verbalAssessmentData);
    
    // Rendere Kompetenzbereiche
    renderVerbalCompetencies();
    
    document.getElementById('verbal-content').style.display = 'block';
}

// ============================================================
// SCHRITT 7: Textbausteine aus Speicher (electron-store)
// customTemplates["bereich_kompetenz_level"] = { varianten: [...] }
// Fehlt ein Eintrag -> Standard aus VERBAL_COMPETENCIES
// ============================================================
let customTemplates = {};
let customTemplatesLoaded = false;

async function loadCustomTemplates() {
    if (customTemplatesLoaded) return;
    try {
        const raw = await window.electronAPI.getSetting('verbal_templates');
        if (raw) {
            customTemplates = (typeof raw === 'string') ? JSON.parse(raw) : raw;
        }
    } catch (e) {
        console.error('Bausteine laden fehlgeschlagen:', e);
        customTemplates = {};
    }
    customTemplatesLoaded = true;
}

async function saveCustomTemplates() {
    try {
        await window.electronAPI.setSetting('verbal_templates', JSON.stringify(customTemplates));
    } catch (e) {
        console.error('Bausteine speichern fehlgeschlagen:', e);
    }
}

// Effektive Varianten: eigene Bausteine schlagen Standard
function getVarianten(areaKey, compKey, level) {
    const key = areaKey + '_' + compKey + '_' + level;
    const custom = customTemplates[key];
    if (custom && Array.isArray(custom.varianten) && custom.varianten.length > 0) {
        return custom.varianten;
    }
    const area = VERBAL_COMPETENCIES[areaKey];
    if (!area) return [];
    const comp = area.competencies[compKey];
    if (!comp || !comp.levels[level]) return [];
    return comp.levels[level].varianten || [];
}

// SCHRITT 6: kleines Freitextfeld erzeugen (schreibt in verbalAssessmentData)
function makeFreitextField(labelText, key, placeholder) {
    const wrap = document.createElement('div');
    wrap.style.padding = '0.5rem 1rem 0.75rem';

    const lbl = document.createElement('div');
    lbl.textContent = labelText;
    lbl.style.fontSize = '0.8rem';
    lbl.style.color = 'var(--text-light)';
    lbl.style.marginBottom = '0.25rem';

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.value = verbalAssessmentData[key] || '';
    inp.placeholder = placeholder || '';
    inp.style.width = '100%';
    inp.style.padding = '0.5rem';
    inp.style.border = '1px solid var(--border)';
    inp.style.borderRadius = '6px';
    inp.style.fontSize = '0.85rem';
    inp.oninput = () => {
        const v = inp.value.trim();
        if (v) { verbalAssessmentData[key] = v; }
        else { delete verbalAssessmentData[key]; }
    };

    wrap.appendChild(lbl);
    wrap.appendChild(inp);
    return wrap;
}

// Welcher Bereich (Religion/Ethik/keiner) gilt fuer diesen Schueler?
function getReligionEthikMode(student) {
    const v = (student && student.religion_ethik) ? student.religion_ethik : 'keine_teilnahme';
    if (v === 'religion_kath' || v === 'religion_ev') return 'religion';
    if (v === 'ethik') return 'ethik';
    return 'none';
}

// Mehrzeiliges Freitextfeld (z. B. Volltext-Override Religion/Ethik)
function makeFreitextArea(labelText, key, placeholder) {
    const wrap = document.createElement('div');
    wrap.style.padding = '0.5rem 1rem 0.75rem';
    const lbl = document.createElement('div');
    lbl.textContent = labelText;
    lbl.style.fontSize = '0.8rem';
    lbl.style.color = 'var(--text-light)';
    lbl.style.marginBottom = '0.25rem';
    const ta = document.createElement('textarea');
    ta.value = verbalAssessmentData[key] || '';
    ta.placeholder = placeholder || '';
    ta.rows = 3;
    ta.style.width = '100%';
    ta.style.padding = '0.5rem';
    ta.style.border = '1px solid var(--border)';
    ta.style.borderRadius = '6px';
    ta.style.fontSize = '0.85rem';
    ta.style.fontFamily = 'inherit';
    ta.style.resize = 'vertical';
    ta.oninput = () => {
        const v = ta.value.trim();
        if (v) { verbalAssessmentData[key] = v; }
        else { delete verbalAssessmentData[key]; }
    };
    wrap.appendChild(lbl);
    wrap.appendChild(ta);
    return wrap;
}

// Rendere alle Kompetenzbereiche
function renderVerbalCompetencies() {
    const container = document.getElementById('verbal-competencies');
    container.innerHTML = '';

    const stud = classData.students.find(s => s.id === currentVerbalStudent);
    const gesch = (stud && stud.geschlecht === 'maedchen') ? 'maedchen' : 'junge';
    const vorname = stud ? stud.vorname : 'Das Kind';
    const reMode = getReligionEthikMode(stud);

    // Sprungleiste: direkt zu einem Bereich springen
    const sichtbareBereiche = VERBAL_AREA_ORDER.filter(k => VERBAL_COMPETENCIES[k] &&
        !(k === 'religion' && reMode !== 'religion') && !(k === 'ethik' && reMode !== 'ethik'));
    container.insertAdjacentHTML('beforeend', renderJumpBar(
        [{ id: 'tab-verbal', label: '⬆ Nach oben', oben: true }]
            .concat(sichtbareBereiche.map(k => ({ id: 'verbal-bereich-' + k, label: VERBAL_COMPETENCIES[k].title })))));

    VERBAL_AREA_ORDER.forEach(areaKey => {
        const area = VERBAL_COMPETENCIES[areaKey];
        if (!area) return;
        if (areaKey === 'religion' && reMode !== 'religion') return;
        if (areaKey === 'ethik' && reMode !== 'ethik') return;

        const areaCard = document.createElement('div');
        areaCard.id = 'verbal-bereich-' + areaKey;
        areaCard.className = 'card';
        areaCard.style.marginBottom = '1.5rem';

        const header = document.createElement('div');
        header.className = 'card-header';
        header.textContent = area.title;
        areaCard.appendChild(header);

        if (areaKey === 'religion' || areaKey === 'ethik') {
            areaCard.appendChild(makeFreitextArea(
                '\u270F\uFE0F Eigener Text der Fachlehrkraft (ersetzt den automatisch erzeugten Text vollständig):',
                areaKey + '_freitext',
                'Wenn ausgefüllt, wird dieser Text als kompletter Religions-/Ethik-Absatz übernommen \u2026'
            ));
        }

        // SCHRITT 6: Eroeffnungssatz fuer den Bereich
        areaCard.appendChild(makeFreitextField(
            '\u270F\uFE0F Eigener Eröffnungssatz (optional, wird vorangestellt):',
            areaKey + '_eroeffnung',
            'z. B. ' + vorname + ' kam als Wiederholer zu uns in die Klasse.'
        ));

        Object.keys(area.competencies).forEach(compKey => {
            const comp = area.competencies[compKey];
            const fullKey = areaKey + '_' + compKey;
            const currentLevel = verbalAssessmentData[fullKey] !== undefined ? verbalAssessmentData[fullKey] : -1;

            const compDiv = document.createElement('div');
            compDiv.style.padding = '1rem';
            compDiv.style.borderBottom = '1px solid var(--border)';

            const label = document.createElement('div');
            label.style.fontWeight = '600';
            label.style.marginBottom = '0.75rem';
            label.textContent = comp.label;
            compDiv.appendChild(label);

            const levelsDiv = document.createElement('div');
            levelsDiv.style.display = 'flex';
            levelsDiv.style.flexDirection = 'column';
            levelsDiv.style.gap = '0.75rem';
            levelsDiv.style.marginTop = '0.5rem';

            [3, 2, 1, 0].forEach(level => {
                const radioDiv = document.createElement('label');
                radioDiv.style.display = 'flex';
                radioDiv.style.alignItems = 'center';
                radioDiv.style.gap = '0.75rem';
                radioDiv.style.cursor = 'pointer';
                radioDiv.style.padding = '0.75rem';
                radioDiv.style.borderRadius = '6px';
                radioDiv.style.transition = 'all 0.2s';
                radioDiv.style.border = '1px solid var(--border)';

                radioDiv.onmouseover = () => {
                    if (radioDiv.querySelector('input').checked) return;
                    radioDiv.style.background = 'var(--bg-secondary)';
                    radioDiv.style.borderColor = 'var(--primary)';
                };
                radioDiv.onmouseout = () => {
                    if (radioDiv.querySelector('input').checked) return;
                    radioDiv.style.background = 'transparent';
                    radioDiv.style.borderColor = 'var(--border)';
                };

                const radio = document.createElement('input');
                radio.type = 'radio';
                radio.name = fullKey;
                radio.value = level;
                radio.checked = (currentLevel === level);
                radio.style.flexShrink = '0';
                radio.style.width = '18px';
                radio.style.height = '18px';
                radio.style.cursor = 'pointer';
                radio.onchange = () => {
                    verbalAssessmentData[fullKey] = level;
                    levelsDiv.querySelectorAll('label').forEach(l => {
                        l.style.background = 'transparent';
                        l.style.fontWeight = '400';
                        l.style.borderColor = 'var(--border)';
                    });
                    radioDiv.style.background = 'var(--primary-light)';
                    radioDiv.style.fontWeight = '600';
                    radioDiv.style.borderColor = 'var(--primary)';
                };

                if (radio.checked) {
                    radioDiv.style.background = 'var(--primary-light)';
                    radioDiv.style.fontWeight = '600';
                    radioDiv.style.borderColor = 'var(--primary)';
                }

                const text = document.createElement('span');
                const varianten = getVarianten(areaKey, compKey, level);
                text.textContent = varianten.length > 0 ? applyPronouns(varianten[0], gesch, vorname) : '';
                text.style.fontSize = '0.95rem';
                text.style.lineHeight = '1.5';
                text.style.flex = '1';

                radioDiv.appendChild(radio);
                radioDiv.appendChild(text);
                levelsDiv.appendChild(radioDiv);
            });

            compDiv.appendChild(levelsDiv);

            // SCHRITT 6: individuelle Ergaenzung pro Kompetenz
            compDiv.appendChild(makeFreitextField(
                '\u270F\uFE0F Individuelle Ergänzung (optional, wird angehängt):',
                fullKey + '_zusatz',
                'Zusätzlicher Satz zu dieser Kompetenz \u2026'
            ));

            areaCard.appendChild(compDiv);
        });

        // SCHRITT 6: Abschlusssatz fuer den Bereich
        areaCard.appendChild(makeFreitextField(
            '\u270F\uFE0F Eigener Abschlusssatz (optional, wird angehängt):',
            areaKey + '_abschluss',
            'z. B. Insgesamt entwickelt sich ' + vorname + ' erfreulich.'
        ));

        container.appendChild(areaCard);
    });
}

// Speichere Verbal-Assessment
async function saveVerbalAssessment() {
    if (!currentVerbalStudent) {
        showToast('Bitte erst einen Schüler auswählen', 'error');
        return;
    }
    
    try {
        console.log('Saving verbal assessment:', verbalAssessmentData);
        
        // Speichere auch den bearbeiteten Text, falls vorhanden
        const editedText = document.getElementById('verbal-edit-text').value || null;
        
        await window.electronAPI.saveVerbalAssessment(currentVerbalStudent, {
            assessments: verbalAssessmentData,
            editedText: editedText
        });
        
        showToast('Verbalzeugnis gespeichert! ✅');
    } catch (error) {
        console.error('Save error:', error);
        showToast('Fehler beim Speichern', 'error');
    }
}

// Generiere Zeugnis-Text (Varianten-Struktur + Freitext, Schritt 1-6)
function generateVerbalText() {
    const student = classData.students.find(s => s.id === currentVerbalStudent);
    if (!student) return '';

    const name = student.vorname;
    const geschlecht = (student.geschlecht === 'maedchen') ? 'maedchen' : 'junge';
    const studentId = student.id;
    const reMode = getReligionEthikMode(student);

    const areasOrder = VERBAL_AREA_ORDER;
    const kreativ = { kunst: true, musik: true, sport: true };

    const paragraphs = [];

    areasOrder.forEach(areaKey => {
        const area = VERBAL_COMPETENCIES[areaKey];
        if (!area) return;
        if (areaKey === 'religion' && reMode !== 'religion') return;
        if (areaKey === 'ethik' && reMode !== 'ethik') return;
        if (areaKey === 'religion' || areaKey === 'ethik') {
            const ov = (verbalAssessmentData[areaKey + '_freitext'] || '').trim();
            if (ov) { paragraphs.push(capFirst(applyPronouns(ov, geschlecht, name))); return; }
        }

        let assessed = [];
        Object.keys(area.competencies).forEach(compKey => {
            const fullKey = areaKey + '_' + compKey;
            const level = verbalAssessmentData[fullKey];
            if (level !== undefined && level >= 0) {
                const varianten = getVarianten(areaKey, compKey, level);
                if (varianten.length > 0) {
                    assessed.push({ compKey: compKey, varianten: varianten, level: level, fullKey: fullKey });
                }
            }
        });

        const eroeffnung = (verbalAssessmentData[areaKey + '_eroeffnung'] || '').trim();
        const abschluss = (verbalAssessmentData[areaKey + '_abschluss'] || '').trim();

        if (assessed.length === 0 && !eroeffnung && !abschluss) return;

        // Eroeffnungs-Kompetenz nach vorne holen
        const eroeffKomp = BEREICHS_EROEFFNUNG[areaKey];
        let openerEntry = null;
        if (eroeffKomp) {
            const oi = assessed.findIndex(e => e.compKey === eroeffKomp);
            if (oi >= 0) openerEntry = assessed.splice(oi, 1)[0];
        }
        if (!openerEntry && assessed.length > 0) {
            openerEntry = assessed.shift();
        }
        let ordered = chainByAufbau(areaKey, openerEntry, assessed);

        // Nebenfaecher kompakt halten
        if (kreativ[areaKey]) {
            ordered = ordered.slice(0, 2);
        }

        const saetze = [];
        let prevCompKey = null;
        const usedKonnektoren = new Set();

        if (eroeffnung) {
            saetze.push(capFirst(applyPronouns(eroeffnung, geschlecht, name)));
        }

        ordered.forEach((e, idx) => {
            const isOpener = (idx === 0 && !eroeffnung);
            let satz;
            if (isOpener) {
                satz = buildOpenerSatz(areaKey, e.compKey, e.varianten, e.level, studentId, e.fullKey, geschlecht, name);
            } else {
                satz = buildKompetenzSatz(e.varianten, e.level, studentId, e.fullKey, geschlecht, name, false);
                // Konnektor NUR, wenn diese Kompetenz inhaltlich auf die vorige aufbaut
                const konnektor = (prevCompKey !== null) ? getAufbauKonnektor(areaKey, prevCompKey, e.compKey) : null;
                if (konnektor && !usedKonnektoren.has(konnektor)) {
                    const verbunden = applyUebergang(satz, konnektor);
                    if (verbunden !== satz) { satz = verbunden; usedKonnektoren.add(konnektor); }
                }
            }
            const zusatz = (verbalAssessmentData[e.fullKey + '_zusatz'] || '').trim();
            if (zusatz) {
                satz += ' ' + capFirst(applyPronouns(zusatz, geschlecht, name));
            }
            saetze.push(satz);
            prevCompKey = e.compKey;
        });

        if (abschluss) {
            saetze.push(capFirst(applyPronouns(abschluss, geschlecht, name)));
        }

        paragraphs.push(saetze.join(' '));
    });

    return paragraphs.join('\n\n');
}

// ============================================================
// SCHRITT 7: Bausteine-Editor (Modal)
// ============================================================
const STUFEN_NAMEN = { 3: 'sehr ausgeprägt', 2: 'ausgeprägt', 1: 'teilweise', 0: 'Förderbedarf' };

async function openBausteineModal() {
    await loadCustomTemplates();
    renderBausteineEditor();
    document.getElementById('bausteine-modal').style.display = 'flex';
}

function closeBausteineModal() {
    document.getElementById('bausteine-modal').style.display = 'none';
}

function renderBausteineEditor() {
    const container = document.getElementById('bausteine-container');
    container.innerHTML = '';

    VERBAL_AREA_ORDER.forEach(areaKey => {
        const area = VERBAL_COMPETENCIES[areaKey];
        if (!area) return;

        const details = document.createElement('details');
        details.style.marginBottom = '0.75rem';
        details.style.border = '1px solid var(--border)';
        details.style.borderRadius = '8px';
        details.style.padding = '0.5rem 0.75rem';

        const summary = document.createElement('summary');
        summary.textContent = area.title;
        summary.style.fontWeight = '700';
        summary.style.cursor = 'pointer';
        summary.style.padding = '0.25rem 0';
        details.appendChild(summary);

        Object.keys(area.competencies).forEach(compKey => {
            const comp = area.competencies[compKey];

            const compHead = document.createElement('div');
            compHead.textContent = comp.label;
            compHead.style.fontWeight = '600';
            compHead.style.marginTop = '0.75rem';
            compHead.style.marginBottom = '0.25rem';
            details.appendChild(compHead);

            [3, 2, 1, 0].forEach(level => {
                const lvlLbl = document.createElement('div');
                lvlLbl.textContent = 'Stufe ' + level + ' (' + STUFEN_NAMEN[level] + ') \u2013 ein Satz pro Zeile:';
                lvlLbl.style.fontSize = '0.78rem';
                lvlLbl.style.color = 'var(--text-light)';
                lvlLbl.style.margin = '0.4rem 0 0.2rem';
                details.appendChild(lvlLbl);

                const ta = document.createElement('textarea');
                ta.dataset.area = areaKey;
                ta.dataset.comp = compKey;
                ta.dataset.level = String(level);
                ta.value = getVarianten(areaKey, compKey, level).join('\n');
                ta.rows = 2;
                ta.style.width = '100%';
                ta.style.padding = '0.4rem';
                ta.style.border = '1px solid var(--border)';
                ta.style.borderRadius = '6px';
                ta.style.fontSize = '0.82rem';
                ta.style.fontFamily = 'inherit';
                ta.style.resize = 'vertical';
                details.appendChild(ta);
            });
        });

        container.appendChild(details);
    });
}

async function saveBausteine() {
    const tas = document.querySelectorAll('#bausteine-container textarea[data-area]');
    tas.forEach(ta => {
        const areaKey = ta.dataset.area;
        const compKey = ta.dataset.comp;
        const level = parseInt(ta.dataset.level);
        const key = areaKey + '_' + compKey + '_' + level;

        const lines = ta.value.split('\n').map(s => s.trim()).filter(s => s.length > 0);

        let def = [];
        try {
            def = VERBAL_COMPETENCIES[areaKey].competencies[compKey].levels[level].varianten || [];
        } catch (e) { def = []; }

        if (lines.length > 0 && JSON.stringify(lines) !== JSON.stringify(def)) {
            customTemplates[key] = { varianten: lines };
        } else {
            delete customTemplates[key];
        }
    });

    await saveCustomTemplates();
    showToast('Bausteine gespeichert! \u2705');
    closeBausteineModal();

    // Vorschau in der Eingabemaske aktualisieren, falls ein Schueler geladen ist
    if (currentVerbalStudent) {
        renderVerbalCompetencies();
    }
}

async function resetAllBausteine() {
    customTemplates = {};
    await saveCustomTemplates();
    renderBausteineEditor();
    showToast('Alle Bausteine auf Standard zurückgesetzt');
}

// Vorschau anzeigen
function previewVerbalText() {
    if (!currentVerbalStudent) {
        showToast('Bitte erst einen Schüler auswählen', 'error');
        return;
    }
    
    // Prüfe ob bereits ein bearbeiteter Text im Textfeld ist (wurde beim Laden geladen)
    const currentText = document.getElementById('verbal-edit-text').value;
    
    let text;
    if (currentText && currentText.trim()) {
        // Verwende gespeicherten bearbeiteten Text
        text = currentText;
    } else {
        // Generiere neuen Text
        text = generateVerbalText();
        document.getElementById('verbal-edit-text').value = text;
    }
    
    // Original-Text speichern für Reset-Funktion
    document.getElementById('verbal-edit-text').dataset.originalText = generateVerbalText();
    document.getElementById('verbal-preview-modal').style.display = 'flex';
}

// Vorschau schließen (und automatisch speichern)
async function closeVerbalPreview() {
    // Speichere Änderungen automatisch
    if (currentVerbalStudent) {
        try {
            const editedText = document.getElementById('verbal-edit-text').value || null;
            await window.electronAPI.saveVerbalAssessment(currentVerbalStudent, {
                assessments: verbalAssessmentData,
                editedText: editedText
            });
            console.log('Änderungen automatisch gespeichert');
        } catch (error) {
            console.error('Auto-save error:', error);
        }
    }
    
    document.getElementById('verbal-preview-modal').style.display = 'none';
}

// Text auf Original zurücksetzen
function resetVerbalText() {
    const textElement = document.getElementById('verbal-edit-text');
    const originalText = textElement.dataset.originalText;
    if (originalText) {
        textElement.value = originalText;
        showToast('Text zurückgesetzt ✅', 'success');
    }
}

// Export als PDF
async function exportVerbalPDF() {
    if (!currentVerbalStudent) {
        showToast('Bitte erst einen Schüler auswählen', 'error');
        return;
    }
    if (!(await ensureSchulDaten())) return;
    
    const student = classData.students.find(s => s.id === currentVerbalStudent);
    if (!student) return;
    
    // Text aus dem bearbeitbaren Textfeld nehmen
    const textElement = document.getElementById('verbal-edit-text');
    const text = textElement && textElement.value ? textElement.value : generateVerbalText();
    
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
    });
    
    // === SCHULKOPF ===
    pdf.setFont('helvetica', 'bold');
    
    // Schulname zentriert
    pdf.setFontSize(14);
    pdf.text(schulDaten.schulname || '', 105, 15, { align: 'center' });
    
    // Ort
    pdf.setFontSize(11);
    pdf.text(schulDaten.ort || '', 105, 20, { align: 'center' });
    
    // Zusatzzeile (z. B. Schulträger)
    pdf.setFontSize(10);
    if (schulDaten.zusatz) pdf.text(schulDaten.zusatz, 105, 25, { align: 'center' });
    
    // Linie unter dem Kopf
    pdf.setLineWidth(1);
    pdf.line(15, 28, 195, 28);
    
    // === JAHRGANGSSTUFE UND SCHULJAHR ===
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdf.text(`Jahrgangsstufe ${student.jahrgangsstufe || 1}`, 15, 35);
    
    // Schuljahr korrekt berechnen: Bis Juli = aktuelles Schuljahr, ab August = nächstes
    const today = new Date();
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth(); // 0 = Januar, 7 = August
    
    let schuljahrStart, schuljahrEnd;
    if (currentMonth >= 7) { // Ab August = neues Schuljahr
        schuljahrStart = currentYear;
        schuljahrEnd = currentYear + 1;
    } else { // Januar bis Juli = vorheriges Schuljahr
        schuljahrStart = currentYear - 1;
        schuljahrEnd = currentYear;
    }
    
    pdf.text(`Schuljahr ${schuljahrStart}/${schuljahrEnd}`, 160, 35);
    
    // === ZEUGNIS (GROß UND GESPERRT) ===
    pdf.setFontSize(25);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Z e u g n i s', 105, 50, { align: 'center' });
    
    // "für"
    pdf.setFontSize(11);
    pdf.setFont('helvetica', 'normal');
    pdf.text('für', 105, 58, { align: 'center' });
    
    // === NAME IM BLAUEN KASTEN ===
    const nameY = 63;
    pdf.setFillColor(200, 230, 240); // Hellblau
    pdf.rect(50, nameY, 110, 9, 'F');
    pdf.setFontSize(14);
    pdf.setFont('helvetica', 'bold');
    pdf.text(`${student.vorname} ${student.nachname}`, 105, nameY + 6.5, { align: 'center' });
    
    // === ALLGEMEINE BEURTEILUNG ===
    let y = 78;
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Allgemeine Beurteilung:', 15, y);
    
    // Text (maximal bis y=230 für Platz für Footer)
    y += 6;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    
    const maxWidth = 180;
    const lineHeight = 5;
    const maxY = 220; // Obergrenze, danach zweite Seite
    
    // Text in Zeilen aufteilen
    const textLines = pdf.splitTextToSize(text, maxWidth);
    
    let needsSecondPage = false;
    let firstPageLines = [];
    let secondPageLines = [];
    
    for (let i = 0; i < textLines.length; i++) {
        if (y + lineHeight > maxY) {
            needsSecondPage = true;
            secondPageLines = textLines.slice(i);
            break;
        }
        firstPageLines.push(textLines[i]);
        y += lineHeight;
    }
    // Rest des Textes für Seite 2 (dort andere Schriftgröße und Breite, daher neu umbrechen)
    const restText = needsSecondPage ? verbalRestText(pdf, text, maxWidth, firstPageLines.length, secondPageLines) : '';

    // Erste Seite: Text
    y = 84;
    firstPageLines.forEach(line => {
        pdf.text(line, 15, y);
        y += lineHeight;
    });
    
    // === FOOTER AUF ERSTER SEITE (immer unten) ===
    addVerbalFooter(pdf, student, 230);
    
    // === ZWEITE SEITE (falls nötig) – aufgebaut nach der Word-Vorlage „Seite 2" der Schule ===
    if (needsSecondPage && restText.trim()) {
        addVerbalContinuationPages(pdf, restText);
    }

    // === PDF SPEICHERN ===
    const filename = `Verbalzeugnis_${student.vorname}_${student.nachname}.pdf`;
    pdf.save(filename);
    
    showToast('PDF erstellt! ✅');
    closeVerbalPreview();
}

// Rest des Verbalzeugnis-Textes ab Zeile startLine als Absätze zurückgeben
// (die auf Seite 1 umbrochenen Zeilen eines Absatzes werden wieder zusammengefügt).
function verbalRestText(pdf, text, maxWidth, startLine, fallbackLines) {
    const paras = String(text).split(/\r?\n/);
    const owners = [];
    paras.forEach((p, pi) => {
        const ls = pdf.splitTextToSize(p, maxWidth);
        (ls.length ? ls : ['']).forEach((line, li) => owners.push({ pi, li, line }));
    });
    const all = pdf.splitTextToSize(text, maxWidth);
    const gleich = owners.length === all.length && owners.every((o, i) => o.line === all[i]);
    if (!gleich || !owners[startLine]) return fallbackLines.join('\n'); // Sicherheitsnetz
    const { pi, li } = owners[startLine];
    const ersterRest = pdf.splitTextToSize(paras[pi], maxWidth).slice(li).join(' ');
    return [ersterRest, ...paras.slice(pi + 1)].join('\n').replace(/^(\s*\n)+/, '');
}

// Folgeseite(n) des Verbalzeugnisses nach der Word-Vorlage „Seite 2":
// Schulkopf (22/20/12 pt, Doppellinie), „Allgemeine Beurteilung  (Fortsetzung):" (13 pt fett),
// Text im Rahmen ab 55,1 mm, Breite 180,5 mm, 10,5 pt, Blocksatz.
function addVerbalContinuationPages(pdf, restText) {
    const PT = 25.4 / 72;                 // 1 pt in mm
    const X = 14.82, BREITE = 180.06;     // Rahmen: x = 840 twip, Breite 10232 twip, rechter Einzug 25 twip
    const ERSTE_GRUNDLINIE = 58.48;       // Rahmenoberkante 55,12 mm + Oberlänge
    const UNTERGRENZE = 267.3;            // Rahmenunterkante 268,1 mm
    const SCHRIFT = 10.5;
    const ZEILE = SCHRIFT * 1.15 * PT;    // einfacher Zeilenabstand (Arial)

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(SCHRIFT);
    const zeilen = [];                    // null = Leerzeile zwischen Absätzen
    restText.split(/\r?\n/).forEach(absatz => {
        if (!absatz.trim()) { zeilen.push(null); return; }
        const ls = pdf.splitTextToSize(absatz, BREITE);
        ls.forEach((t, i) => zeilen.push({ t, blocksatz: i < ls.length - 1 }));
    });
    while (zeilen.length && zeilen[zeilen.length - 1] === null) zeilen.pop();

    let i = 0;
    while (i < zeilen.length) {
        pdf.addPage();
        drawVerbalFolgeseitenKopf(pdf);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(SCHRIFT);
        while (i < zeilen.length && zeilen[i] === null) i++; // keine Leerzeile oben auf der Seite
        let y = ERSTE_GRUNDLINIE;
        while (i < zeilen.length && y <= UNTERGRENZE) {
            const z = zeilen[i];
            if (z) drawBlocksatzZeile(pdf, z.t, X, y, BREITE, z.blocksatz);
            y += ZEILE;
            i++;
        }
    }
}

function drawVerbalFolgeseitenKopf(pdf) {
    const PT = 25.4 / 72;
    pdf.setTextColor(0, 0, 0);
    pdf.setDrawColor(0, 0, 0);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(22);
    pdf.text(schulDaten.schulname || '', 105, 14.53, { align: 'center' });
    pdf.setFontSize(20);
    pdf.text(schulDaten.ort || '', 105, 23.87, { align: 'center' });
    pdf.setFontSize(12);
    if (schulDaten.zusatz) pdf.text(schulDaten.zusatz, 105, 32.83, { align: 'center' });
    // Doppellinie unter dem Kopf (zwei Linien à 0,5 pt)
    pdf.setLineWidth(0.5 * PT);
    pdf.line(15, 36.60, 195, 36.60);
    pdf.line(15, 36.94, 195, 36.94);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13);
    pdf.text('Allgemeine Beurteilung  (Fortsetzung):', 15.05, 49.50);
}

// Eine Zeile im Blocksatz ausgeben (letzte Zeile eines Absatzes linksbündig)
function drawBlocksatzZeile(pdf, zeile, x, y, breite, blocksatz) {
    const woerter = zeile.split(' ').filter(w => w !== '');
    if (!blocksatz || woerter.length < 2) { pdf.text(zeile, x, y); return; }
    const wortBreite = woerter.reduce((s, w) => s + pdf.getTextWidth(w), 0);
    const abstand = (breite - wortBreite) / (woerter.length - 1);
    let cx = x;
    woerter.forEach(w => { pdf.text(w, cx, y); cx += pdf.getTextWidth(w) + abstand; });
}

// Hilfsfunktion für Verbalzeugnis-Footer
function addVerbalFooter(pdf, student, startY) {
    let y = startY;
    
    // === VERSÄUMNISSE ===
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    
    const versaeumnisseTage = student.versaeumnisse_tage || 0;
    const versaeumnisseStunden = student.versaeumnisse_stunden || 0;
    const versaeumnisseTageUnentschuldigt = student.versaeumnisse_tage_unentschuldigt || 0;
    const versaeumnisseStundenUnentschuldigt = student.versaeumnisse_stunden_unentschuldigt || 0;
    
    pdf.text('Versäumnisse:', 15, y);
    pdf.text(`${versaeumnisseTage} Tag/e  ${versaeumnisseStunden} Stunde/n, davon ${versaeumnisseTageUnentschuldigt} Tag/e  ${versaeumnisseStundenUnentschuldigt} Stunde/n unentschuldigt`, 55, y);
    
    // === VERSETZUNGSVERMERK ===
    y += 8;
    const versetzt = student.versetzt !== false && student.versetzt !== 0 && student.versetzt !== '0';
    const pronomen = student.geschlecht === 'maedchen' ? 'Sie' : 'Er';
    
    if (versetzt) {
        pdf.text(`Dieses Zeugnis berechtigt zum Besuch der Jahrgangsstufe ${(student.jahrgangsstufe || 1) + 1}.`, 15, y);
    } else {
        pdf.text(`${pronomen} besucht die Jahrgangsstufe ${student.jahrgangsstufe || 1} weiterhin.`, 15, y);
    }
    
    // === DATUM UND ORT ===
    y += 10;
    const today = new Date();
    const dateStr = `${today.getDate()}. ${['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'][today.getMonth()]} ${today.getFullYear()}`;
    pdf.text(`${schulDaten.ort || ''}, ${dateStr}`, 15, y);
    
    // === UNTERSCHRIFTEN (gepunktete Linien) ===
    y += 15;
    drawDottedLine(pdf, 15, y, 75, y);
    drawDottedLine(pdf, 125, y, 185, y);
    
    y += 5;
    pdf.setFontSize(9);
    pdf.text('Klassenlehrer/in', 15, y);
    pdf.text('Schulleiter/in', 125, y);
    
    // === KENNTNIS GENOMMEN ===
    y += 10;
    pdf.setFontSize(10);
    pdf.text('Kenntnis genommen:', 15, y);
    
    y += 8;
    drawDottedLine(pdf, 55, y, 105, y);
    drawDottedLine(pdf, 115, y, 185, y);
    
    y += 5;
    pdf.setFontSize(9);
    pdf.text('Ort und Datum', 55, y);
    pdf.text('Unterschrift eines Erziehungsberechtigten', 115, y);
}

