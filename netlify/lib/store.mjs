import { getStore } from "@netlify/blobs";
import * as webpush from "web-push";
import { addDays, buildBriefing, buildEvening, calendarEvents, parseICS, todayIn } from "../../public/shared.js";

export const store = () => getStore({ name: "brain", consistency: "strong" });
export const photoStore = () => getStore({ name: "brain-photos", consistency: "strong" });

/** Löscht Fotos, die zu keinem Eintrag mehr gehören (älter als 1 Tag, damit „Rückgängig“ funktioniert). */
export async function cleanupPhotos() {
  const ps = photoStore();
  const items = await loadItems(store(), { withExternal: false });
  const used = new Set(items.flatMap((i) => i.photos || []));
  const { blobs } = await ps.list();
  let removed = 0;
  for (const b of blobs) {
    if (used.has(b.key)) continue;
    const meta = await ps.getMetadata(b.key);
    const created = Date.parse(meta?.metadata?.createdAt || 0);
    if (Date.now() - created > 24 * 3600e3) { await ps.delete(b.key); removed++; }
  }
  return { total: blobs.length, removed };
}

export const DEFAULT_SETTINGS = {
  familyName: "Familie",
  members: [
    { id: "p1", name: "Mama", role: "adult", color: "#e86a5f" },
    { id: "p2", name: "Papa", role: "adult", color: "#4f7cff" },
    { id: "k1", name: "Kind 1", role: "child", color: "#f2a93b" },
    { id: "k2", name: "Kind 2", role: "child", color: "#3fb27f" },
  ],
  reminderHour: 7,
  eveningHour: 19,
  birthdayLeadDays: 7,
  briefingScope: "all",
  eveningAlways: true,
  timezone: "Europe/Berlin",
  shoppingDay: 6,
  calendars: [],
  staples: ["Milch", "Brot", "Eier", "Butter", "Bananen", "Äpfel", "Joghurt", "Käse", "Nudeln", "Toilettenpapier"],
  setupDone: false,
};

export async function loadSettings(s = store()) {
  const saved = await s.get("settings", { type: "json" });
  return { ...DEFAULT_SETTINGS, ...(saved || {}) };
}

/** Eigene Einträge + Termine aus Kalender-Abos (z. B. Müllabfuhr). */
export async function loadItems(s = store(), { withExternal = true } = {}) {
  const { blobs } = await s.list({ prefix: "item/" });
  const items = (await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })))).filter(Boolean);
  if (!withExternal) return items;
  const settings = await loadSettings(s);
  const ext = await Promise.all((settings.calendars || []).map(async (cal) => {
    const data = await s.get(`ext/${cal.id}`, { type: "json" });
    return data ? calendarEvents(cal, data.events || []) : [];
  }));
  return [...items, ...ext.flat()];
}

/** Lädt Kalender-Abos neu (höchstens alle 12 Stunden, außer force). */
export async function refreshCalendars(s = store(), { force = false } = {}) {
  const settings = await loadSettings(s);
  const tz = settings.timezone || "Europe/Berlin";
  const today = todayIn(tz);
  const results = [];
  for (const cal of settings.calendars || []) {
    const key = `ext/${cal.id}`;
    const old = await s.get(key, { type: "json" });
    if (!force && old && old.url === cal.url && Date.now() - Date.parse(old.fetchedAt) < 12 * 3600e3) {
      results.push({ id: cal.id, name: cal.name, count: old.events.length, cached: true });
      continue;
    }
    try {
      const res = await fetch(cal.url, { headers: { "user-agent": "Brain-Familienkalender/1.0" }, signal: AbortSignal.timeout(15000), redirect: "follow" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text.includes("BEGIN:VCALENDAR")) throw new Error("Keine Kalenderdatei");
      const min = addDays(today, -14);
      const max = addDays(today, 500);
      const events = parseICS(text, tz).filter((e) => e.date >= min && e.date <= max).slice(0, 1500)
        .map(({ date, time, title, location }) => ({ date, time, title, location }));
      await s.setJSON(key, { url: cal.url, fetchedAt: new Date().toISOString(), events });
      results.push({ id: cal.id, name: cal.name, count: events.length });
    } catch (err) {
      console.error("Kalender-Abo fehlgeschlagen", cal.name, err.message);
      results.push({ id: cal.id, name: cal.name, error: err.message, count: old?.events?.length || 0 });
    }
  }
  return results;
}

export async function loadSubscriptions(s = store()) {
  const { blobs } = await s.list({ prefix: "sub/" });
  const subs = await Promise.all(
    blobs.map(async (b) => ({ key: b.key, ...(await s.get(b.key, { type: "json" })) })),
  );
  return subs.filter((x) => x.subscription);
}

export function pushConfigured() {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function initPush() {
  if (!pushConfigured()) throw new Error("VAPID-Schlüssel fehlen (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).");
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:brain@example.org",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  );
}

/** Sendet jedem registrierten Gerät seine persönliche Morgen-Zusammenfassung. */
export async function sendBriefings({ today, onlyKey, onlyMember, kind = "morning" } = {}) {
  initPush();
  const s = store();
  const [settings, items, subs] = await Promise.all([loadSettings(s), loadItems(s), loadSubscriptions(s)]);
  const results = { sent: 0, removed: 0, failed: 0 };
  for (const sub of subs) {
    if (onlyKey && sub.key !== onlyKey) continue;
    if (onlyMember && sub.memberId !== onlyMember) continue;
    const brief = kind === "evening"
      ? buildEvening(items, settings, today, sub.memberId)
      : buildBriefing(items, settings, today, sub.memberId);
    if (!brief) { results.skipped = (results.skipped || 0) + 1; continue; }
    const payload = JSON.stringify({ title: brief.title, body: brief.body, url: kind === "evening" ? "/?view=events" : "/?view=today", tag: `brain-${kind}-${today}` });
    try {
      await webpush.sendNotification(sub.subscription, payload, { TTL: 6 * 3600 });
      results.sent++;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {
        await s.delete(sub.key);
        results.removed++;
      } else {
        console.error("Push fehlgeschlagen", err.statusCode, err.body, err.message);
        results.failed++;
      }
    }
  }
  return results;
}

export async function subKey(endpoint) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return "sub/" + Buffer.from(hash).toString("hex").slice(0, 32);
}
