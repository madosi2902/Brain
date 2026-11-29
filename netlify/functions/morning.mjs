// Geplante Funktion: läuft stündlich und verschickt die Morgen-Erinnerung
// zur eingestellten Uhrzeit (Standard 7 Uhr, Zeitzone Europe/Berlin – Sommerzeit inklusive).
import { hourIn, todayIn } from "../../public/shared.js";
import { loadSettings, pushConfigured, sendBriefings, store } from "../lib/store.mjs";

export default async () => {
  if (!pushConfigured()) {
    console.log("Push nicht konfiguriert – übersprungen.");
    return;
  }
  const s = store();
  const settings = await loadSettings(s);
  const tz = settings.timezone || "Europe/Berlin";
  const hour = hourIn(tz);
  const today = todayIn(tz);
  if (hour !== Number(settings.reminderHour ?? 7)) return;

  const last = await s.get("meta/lastBriefing");
  if (last === today) return;
  await s.set("meta/lastBriefing", today);

  const result = await sendBriefings({ today });
  console.log("Morgen-Erinnerung", today, result);
};

export const config = { schedule: "@hourly" };
