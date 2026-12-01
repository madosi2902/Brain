// Geplante Funktion: läuft stündlich und verschickt
//  - morgens die Tagesübersicht (Standard 7 Uhr)
//  - abends die Erinnerung für morgen (Standard 19 Uhr, nur wenn morgen etwas ansteht)
// Zeitzone Europe/Berlin, Sommer-/Winterzeit automatisch. Jede Nachricht höchstens einmal pro Tag.
import { hourIn, todayIn } from "../../public/shared.js";
import { cleanupPhotos, loadSettings, pushConfigured, refreshCalendars, sendBriefings, store } from "../lib/store.mjs";

export default async () => {
  // Kalender-Abos (z. B. Müllabfuhr) aktuell halten – lädt nur, wenn älter als 12 Stunden
  await refreshCalendars().catch((err) => console.error("Kalender-Abos", err.message));
  if (!pushConfigured()) {
    console.log("Push nicht konfiguriert – übersprungen.");
    return;
  }
  const s = store();
  const settings = await loadSettings(s);
  const tz = settings.timezone || "Europe/Berlin";
  const hour = hourIn(tz);
  const today = todayIn(tz);
  if (hour === 3) console.log("Foto-Aufräumen", await cleanupPhotos().catch((e) => e.message));

  const jobs = [
    ["morning", settings.reminderHour ?? 7, "meta/lastBriefing"],
    ["evening", settings.eveningHour ?? 19, "meta/lastEvening"],
  ];
  for (const [kind, at, metaKey] of jobs) {
    if (at === "" || at === null || hour !== Number(at)) continue;
    if ((await s.get(metaKey)) === today) continue;
    await s.set(metaKey, today);
    const result = await sendBriefings({ today, kind });
    console.log("Erinnerung", kind, today, result);
  }
};

export const config = { schedule: "@hourly" };
