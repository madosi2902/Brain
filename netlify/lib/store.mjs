import { getStore } from "@netlify/blobs";
import * as webpush from "web-push";
import { buildBriefing, buildEvening } from "../../public/shared.js";

export const store = () => getStore({ name: "brain", consistency: "strong" });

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
  timezone: "Europe/Berlin",
  shoppingDay: 6,
  staples: ["Milch", "Brot", "Eier", "Butter", "Bananen", "Äpfel", "Joghurt", "Käse", "Nudeln", "Toilettenpapier"],
  setupDone: false,
};

export async function loadSettings(s = store()) {
  const saved = await s.get("settings", { type: "json" });
  return { ...DEFAULT_SETTINGS, ...(saved || {}) };
}

export async function loadItems(s = store()) {
  const { blobs } = await s.list({ prefix: "item/" });
  const items = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })));
  return items.filter(Boolean);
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
export async function sendBriefings({ today, onlyKey, kind = "morning" } = {}) {
  initPush();
  const s = store();
  const [settings, items, subs] = await Promise.all([loadSettings(s), loadItems(s), loadSubscriptions(s)]);
  const results = { sent: 0, removed: 0, failed: 0 };
  for (const sub of subs) {
    if (onlyKey && sub.key !== onlyKey) continue;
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
