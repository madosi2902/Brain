// REST-API für Brain. Alle Familienmitglieder melden sich mit dem gemeinsamen
// Familien-Code an (Umgebungsvariable FAMILY_CODE in Netlify).
import { timingSafeEqual, createHash } from "node:crypto";
import { todayIn } from "../../public/shared.js";
import {
  DEFAULT_SETTINGS, loadItems, loadSettings, loadSubscriptions, photoStore, pushConfigured, refreshCalendars, sendBriefings, store, subKey,
} from "../lib/store.mjs";

const TYPES = new Set(["task", "event", "shopping", "note", "birthday"]);

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function codeOk(given) {
  const expected = process.env.FAMILY_CODE;
  if (!expected || !given) return false;
  const a = createHash("sha256").update(String(given)).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

const str = (v, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isTime = (v) => typeof v === "string" && /^\d{2}:\d{2}$/.test(v);
const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 20).map((x) => x.slice(0, 40)) : []);

function cleanItem(id, body, by) {
  if (!TYPES.has(body.type)) throw new Error("Ungültiger Typ");
  const base = {
    id,
    type: body.type,
    title: str(body.title, 200).trim(),
    who: ids(body.who),
    createdAt: isNaN(Date.parse(body.createdAt)) ? new Date().toISOString() : body.createdAt,
    updatedAt: new Date().toISOString(),
    updatedBy: str(by, 40),
  };
  if (["task", "event", "note"].includes(body.type)) {
    base.photos = (Array.isArray(body.photos) ? body.photos : []).filter((x) => typeof x === "string" && /^[\w-]{8,60}$/.test(x)).slice(0, 12);
  }
  if (!base.title) throw new Error("Titel fehlt");
  const repeat = ["none", "daily", "weekly", "biweekly", "monthly", "yearly"].includes(body.repeat) ? body.repeat : "none";
  switch (body.type) {
    case "task":
      return { ...base, due: isDate(body.due) ? body.due : "", repeat, done: Boolean(body.done), doneAt: str(body.doneAt, 40), note: str(body.note, 2000) };
    case "event":
      if (!isDate(body.date)) throw new Error("Datum fehlt");
      return {
        ...base, date: body.date, time: isTime(body.time) ? body.time : "", endTime: isTime(body.endTime) ? body.endTime : "",
        repeat, until: isDate(body.until) ? body.until : "", skip: Array.isArray(body.skip) ? body.skip.filter(isDate).slice(-200) : [],
        location: str(body.location, 200), note: str(body.note, 2000), bring: str(body.bring, 500),
      };
    case "shopping":
      return { ...base, qty: str(body.qty, 40), category: str(body.category, 60) || "Sonstiges", checked: Boolean(body.checked) };
    case "birthday":
      if (!isDate(body.date)) throw new Error("Geburtsdatum fehlt");
      return { ...base, date: body.date, note: str(body.note, 1000) };
    case "note":
      return { ...base, body: str(body.body, 20000), pinned: Boolean(body.pinned), color: str(body.color, 20), tag: str(body.tag, 40) };
  }
}

function cleanSettings(body) {
  const members = (Array.isArray(body.members) ? body.members : [])
    .slice(0, 12)
    .map((m) => ({
      id: str(m.id, 40) || crypto.randomUUID(),
      name: str(m.name, 40).trim(),
      role: m.role === "child" ? "child" : "adult",
      color: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : "#888888",
      birthday: isDate(m.birthday) ? m.birthday : "",
    }))
    .filter((m) => m.name);
  const hour = Number(body.reminderHour);
  const evening = body.eveningHour === "" ? "" : Number(body.eveningHour);
  const lead = Number(body.birthdayLeadDays);
  const day = body.shoppingDay === "" ? "" : Number(body.shoppingDay);
  return {
    familyName: str(body.familyName, 60).trim() || DEFAULT_SETTINGS.familyName,
    members: members.length ? members : DEFAULT_SETTINGS.members,
    reminderHour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 7,
    eveningHour: evening === "" || (Number.isInteger(evening) && evening >= 0 && evening <= 23) ? evening : 19,
    birthdayLeadDays: [0, 1, 3, 7, 14].includes(lead) ? lead : 7,
    briefingScope: body.briefingScope === "mine" ? "mine" : "all",
    eveningAlways: body.eveningAlways !== false,
    timezone: str(body.timezone, 60) || "Europe/Berlin",
    shoppingDay: day === "" || (Number.isInteger(day) && day >= 0 && day <= 6) ? day : 6,
    calendars: (Array.isArray(body.calendars) ? body.calendars : []).slice(0, 10).map((c) => ({
      id: (str(c.id, 20).replace(/[^\w-]/g, "") || crypto.randomUUID().slice(0, 8)),
      name: str(c.name, 60).trim() || "Kalender",
      url: str(c.url, 1000).trim().replace(/^webcals?:\/\//i, "https://"),
      kind: c.kind === "waste" ? "waste" : "events",
    })).filter((c) => /^https:\/\/[^/\s]+\.[^/\s]+\//i.test(c.url)),
    staples: (Array.isArray(body.staples) ? body.staples : []).map((x) => str(x, 60).trim()).filter(Boolean).slice(0, 100),
    setupDone: true,
  };
}

export default async (req) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const route = parts[0] || "";
  const method = req.method;

  if (route === "config") {
    return json({
      configured: Boolean(process.env.FAMILY_CODE),
      push: pushConfigured(),
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY || "",
    });
  }

  if (!process.env.FAMILY_CODE) {
    return json({ error: "FAMILY_CODE ist in Netlify nicht gesetzt." }, 503);
  }
  if (!codeOk(req.headers.get("x-family-code"))) {
    return json({ error: "Falscher Familien-Code" }, 401);
  }

  if (route === "photos") {
    const ps = photoStore();
    const id = parts[1];
    if (!id && method === "POST") {
      const type = (req.headers.get("content-type") || "").split(";")[0];
      if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return json({ error: "Nur Bilder erlaubt" }, 415);
      const buf = await req.arrayBuffer();
      if (!buf.byteLength || buf.byteLength > 5 * 1024 * 1024) return json({ error: "Bild zu groß (max. 5 MB)" }, 413);
      const newId = crypto.randomUUID();
      await ps.set(newId, buf, { metadata: { type, createdAt: new Date().toISOString(), size: buf.byteLength } });
      return json({ id: newId });
    }
    if (!id || !/^[\w-]{8,60}$/.test(id)) return json({ error: "Ungültige ID" }, 400);
    if (method === "GET") {
      const res = await ps.getWithMetadata(id, { type: "arrayBuffer" });
      if (!res) return json({ error: "Foto nicht gefunden" }, 404);
      return new Response(res.data, {
        headers: { "content-type": res.metadata?.type || "image/jpeg", "cache-control": "private, max-age=31536000, immutable" },
      });
    }
    if (method === "DELETE") {
      await ps.delete(id);
      return json({ ok: true });
    }
    return json({ error: "Nicht unterstützt" }, 405);
  }

  const s = store();
  const by = req.headers.get("x-member") || "";
  let body = {};
  if (method === "POST" || method === "PUT") {
    try { body = await req.json(); } catch { body = {}; }
  }

  try {
    if (route === "login") return json({ ok: true });

    if (route === "data" && method === "GET") {
      const [items, settings] = await Promise.all([loadItems(s), loadSettings(s)]);
      return json({ items, settings, serverTime: new Date().toISOString() });
    }

    if (route === "items" && parts[1]) {
      const id = parts[1].slice(0, 60);
      if (!/^[\w-]+$/.test(id) || id.startsWith("ext-")) return json({ error: "Ungültige ID" }, 400);
      if (method === "PUT") {
        const item = cleanItem(id, body, by);
        await s.setJSON(`item/${id}`, item);
        return json(item);
      }
      if (method === "DELETE") {
        await s.delete(`item/${id}`);
        return json({ ok: true });
      }
    }

    if (route === "settings" && method === "PUT") {
      const settings = cleanSettings(body);
      await s.setJSON("settings", settings);
      const calendars = await refreshCalendars(s);
      return json({ ...settings, calendarStatus: calendars });
    }

    if (route === "calendars" && parts[1] === "refresh" && method === "POST") {
      return json({ calendars: await refreshCalendars(s, { force: true }) });
    }

    if (route === "push") {
      const action = parts[1];
      if (action === "subscribe" && method === "POST") {
        const sub = body.subscription;
        if (!sub?.endpoint || !sub?.keys) return json({ error: "Ungültiges Abo" }, 400);
        const key = await subKey(sub.endpoint);
        await s.setJSON(key, { subscription: sub, memberId: str(body.memberId, 40), createdAt: new Date().toISOString() });
        return json({ ok: true });
      }
      if (action === "unsubscribe" && method === "POST") {
        if (body.endpoint) await s.delete(await subKey(body.endpoint));
        return json({ ok: true });
      }
      if (action === "devices" && method === "GET") {
        // Nur Anzahl und Person je Gerät – keine Push-Adressen
        const subs = await loadSubscriptions(s);
        return json({ devices: subs.map((x) => ({ memberId: x.memberId || "", createdAt: x.createdAt || "" })) });
      }
      if (action === "test" && method === "POST") {
        if (!body.endpoint && !body.memberId) return json({ error: "Kein Gerät" }, 400);
        const settings = await loadSettings(s);
        const kind = body.kind === "evening" ? "evening" : "morning";
        const target = body.endpoint ? { onlyKey: await subKey(body.endpoint) } : { onlyMember: str(body.memberId, 40) };
        const result = await sendBriefings({ today: todayIn(settings.timezone), kind, ...target });
        return json(result);
      }
    }

    return json({ error: "Nicht gefunden" }, 404);
  } catch (err) {
    return json({ error: err.message || "Fehler" }, 400);
  }
};

export const config = { path: "/api/*" };
