# 🧠 Brain – der gemeinsame Kopf eurer Familie

Brain ist eine Web-App (PWA) für die ganze Familie, die auf **Netlify** läuft. Jedes Familienmitglied
nutzt sie auf dem eigenen Handy, Tablet oder PC, und alle sehen sofort dieselben Daten.

| Bereich | Was es kann |
|---|---|
| **Heute** | Dein Tag auf einen Blick: Termine, fällige Aufgaben, Einkaufsliste, Vorschau auf die nächsten 7 Tage, angepinnte Notizen |
| **Termine** | Kita, Schule, Sport, Arzt … mit Person (Farbe), Ort und „Mitbringen“ (z. B. Impfpass). Wiederholungen (wöchentlich, alle 2 Wochen …) und „nur diesmal ausfallen“ (z. B. Ferien) |
| **Aufgaben** | Schnelleingabe mit Datum („Turnbeutel waschen morgen“, „Elternbrief bis Freitag“, „in 3 Tagen“) oder per Tages-Knopf. Wer macht was? Zuordnung zu Personen, Fälligkeit, wiederkehrende Aufgaben (z. B. Müll jeden Dienstag) springen nach dem Abhaken automatisch weiter |
| **Einkauf** | Gemeinsame Wocheneinkaufsliste, automatisch nach Kategorien sortiert (Obst, Kühlregal, Drogerie …). Mehrere Artikel auf einmal eintragen: `2 Milch, Bananen, 500g Mehl`. Standardartikel per Knopfdruck, fester Einkaufstag |
| **Notizen** | Packlisten, Rezepte, Kleidergrößen, WLAN-Passwort für Oma … mit Farben, Schlagworten, Suche und Anpinnen |
| **🎂 Geburtstage** | Geburtstage der Familie (unter ⚙️) und von Oma, Freunden & Co. mit Alter und Geschenkideen. Vorwarnung z. B. 1 Woche vorher |
| **🌙 Abend-Erinnerung** | Um 19 Uhr (einstellbar): Was steht morgen an, was muss eingepackt werden (z. B. Impfpass, Badetasche)? Kommt nur, wenn morgen etwas ansteht |
| **📷 Fotos** | Fotos zu Aufgaben, Terminen und Notizen – z. B. Aushang im Kindergarten abfotografieren. Direkt mit der Kamera oder aus der Mediathek, automatisch verkleinert, für die ganze Familie sichtbar (nur mit Familien-Code abrufbar) |
| **🔗 Kalender-Abos** | iCal-/ICS-Links einbinden (Müllabfuhr, Schule, Kita, Verein). Brain aktualisiert täglich. Müll-Termine erscheinen als „🗑️ Heute Abend rausstellen: Restmüll“ in der Abend-Erinnerung. Für den ZAW Straubing: auf [zaw-sr.de/abfuhrkalender](https://www.zaw-sr.de/abfuhrkalender) Adresse eingeben → Link unter „ical-Kalenderabo“ kopieren → in Brain unter ⚙️ → Kalender-Abos einfügen (Art: Müll) |
| **☀️ Morgen-Erinnerung** | Jeden Morgen (Standard 7:00 Uhr) bekommt jedes Familienmitglied eine **persönliche Push-Nachricht** mit den eigenen Aufgaben, den Terminen des Tages, der Einkaufsliste und dem, was morgen ansteht |

**Zugang für alle Familienmitglieder:** Es gibt einen gemeinsamen **Familien-Code**. Wer ihn kennt, kommt
rein. Danach wählt jeder auf seinem Gerät einmal „Wer bist du?“. Familienmitglieder (Eltern, Kinder,
auch Oma/Opa) verwaltet ihr in den Einstellungen.

---

## 🚀 Auf Netlify einrichten (ca. 10 Minuten)

### 1. Seite anlegen
1. Bei [netlify.com](https://app.netlify.com) einloggen → **Add new site → Import an existing project → GitHub**.
2. Dieses Repository (`Brain`) auswählen. Build-Einstellungen werden aus `netlify.toml` übernommen (kein Build-Befehl, Ordner `public`).

### 2. Umgebungsvariablen setzen
Unter **Site configuration → Environment variables**:

| Variable | Wert |
|---|---|
| `FAMILY_CODE` | Euer gemeinsamer Familien-Code, z. B. `Sonnenblume-Kakao-2026` (lang & nicht erratbar!) |
| `VAPID_PUBLIC_KEY` | siehe unten |
| `VAPID_PRIVATE_KEY` | siehe unten (geheim halten) |
| `VAPID_SUBJECT` | `mailto:eure@email.de` (Kontaktadresse für die Push-Dienste) |

Die VAPID-Schlüssel (für Push-Nachrichten) einmalig erzeugen:

```bash
npx web-push generate-vapid-keys
```

Danach **Deploys → Trigger deploy** ausführen, damit die Variablen greifen.

### 3. Auf den Handys installieren
- **iPhone/iPad (ab iOS 16.4):** Seite in **Safari** öffnen → Teilen → **„Zum Home-Bildschirm“**. Dann Brain *vom Home-Bildschirm* öffnen (nur so funktionieren Push-Nachrichten auf iOS).
- **Android:** In Chrome öffnen → Menü → **„App installieren“**.
- Anmelden mit dem Familien-Code → „Wer bist du?“ wählen → ⚙️ Einstellungen → **„Morgen-Erinnerung aktivieren“** → „Jetzt testen“.

Beim ersten Start richtet ihr unter ⚙️ eure Familie ein: Namen, Farben, Eltern/Kinder, Uhrzeit der
Erinnerung, Einkaufstag und Standardartikel.

---

## 🛠 Technik

- **Frontend:** reines HTML/CSS/JavaScript ohne Build-Schritt, installierbar als PWA, offline startbar (`public/`)
- **API:** Netlify Function `netlify/functions/api.mjs` (`/api/*`), geschützt durch den Familien-Code
- **Speicher:** [Netlify Blobs](https://docs.netlify.com/blobs/overview/). Jeder Eintrag ist ein eigener Blob, so gibt es keine Konflikte, wenn zwei gleichzeitig schreiben
- **Morgen-Erinnerung:** geplante Funktion `netlify/functions/reminders.mjs` läuft stündlich und sendet morgens die Tagesübersicht und abends die Erinnerung für morgen (Zeitzone Europe/Berlin, Sommer-/Winterzeit automatisch) per Web Push, höchstens einmal pro Tag
- **Gemeinsame Logik:** `public/shared.js` (wiederkehrende Termine, Morgen-Text, Kategorien) wird von Browser und Server genutzt

### Lokal ausprobieren

```bash
npm install
```

```bash
FAMILY_CODE=test node scripts/dev-server.mjs
```

Dann http://localhost:8888 öffnen (Code: `test`). Alternativ mit der Netlify CLI: `npx netlify dev`.

### Tests

```bash
npm test
```

Die Tests prüfen wiederkehrende Termine, Aufgaben, den Morgen-Text, die Zeitzonen-Logik und einen
vollständigen verschlüsselten Push-Versand gegen einen lokalen Test-Push-Dienst.

## 🔒 Hinweise
- Alle, die den Familien-Code kennen, sehen alle Daten. Wählt einen langen Code und gebt ihn nur in der Familie weiter. Wenn ihr den Code in Netlify ändert, werden alle Geräte abgemeldet.
- Die Daten liegen in eurem eigenen Netlify-Konto.
