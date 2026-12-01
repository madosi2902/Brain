// Gemeinsame Logik für Browser und Netlify Functions (ES-Modul, keine Abhängigkeiten).

export const pad = (n) => String(n).padStart(2, "0");

export function toISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseISO(s) {
  const [y, m, d] = String(s).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s, n) {
  const d = parseISO(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function addMonths(s, n) {
  const d = parseISO(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toISO(d);
}

export function daysBetween(a, b) {
  return Math.round((parseISO(b) - parseISO(a)) / 86400000);
}

export function todayIn(timeZone = "Europe/Berlin", date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

export function hourIn(timeZone = "Europe/Berlin", date = new Date()) {
  return Number(new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", hourCycle: "h23",
  }).format(date));
}

export const WEEKDAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

export function formatDay(s, today) {
  if (today) {
    const diff = daysBetween(today, s);
    if (diff === 0) return "Heute";
    if (diff === 1) return "Morgen";
    if (diff === -1) return "Gestern";
  }
  const d = parseISO(s);
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()}.${d.getMonth() + 1}.`;
}

export const REPEAT_LABELS = {
  none: "Einmalig",
  daily: "Täglich",
  weekly: "Wöchentlich",
  biweekly: "Alle 2 Wochen",
  monthly: "Monatlich",
  yearly: "Jährlich",
};

/** Findet ein wiederkehrender oder einmaliger Termin an einem Tag statt? */
export function occursOn(ev, day) {
  if (!ev || !ev.date || day < ev.date) return false;
  if (ev.until && day > ev.until) return false;
  if (Array.isArray(ev.skip) && ev.skip.includes(day)) return false;
  const diff = daysBetween(ev.date, day);
  switch (ev.repeat || "none") {
    case "daily": return true;
    case "weekly": return diff % 7 === 0;
    case "biweekly": return diff % 14 === 0;
    case "monthly": return parseISO(day).getDate() === parseISO(ev.date).getDate();
    case "yearly": return day.slice(5) === ev.date.slice(5);
    default: return day === ev.date;
  }
}

export function eventsOn(items, day) {
  return items
    .filter((i) => i.type === "event" && occursOn(i, day))
    .sort((a, b) => (a.time || "00:00").localeCompare(b.time || "00:00"));
}

/** Nächstes Fälligkeitsdatum einer wiederkehrenden Aufgabe (immer nach heute). */
export function nextDue(due, repeat, today) {
  let d = due || today;
  const step = (x) => {
    switch (repeat) {
      case "daily": return addDays(x, 1);
      case "weekly": return addDays(x, 7);
      case "biweekly": return addDays(x, 14);
      case "monthly": return addMonths(x, 1);
      case "yearly": return addMonths(x, 12);
      default: return null;
    }
  };
  let guard = 0;
  do {
    d = step(d);
    if (!d) return null;
  } while (d <= today && guard++ < 5000);
  return d;
}

/** Gehört ein Eintrag zu einer Person? Leere Zuordnung = ganze Familie. */
export function isFor(item, memberId) {
  const who = item.who || [];
  return !memberId || who.length === 0 || who.includes(memberId);
}

export function memberNames(settings, ids) {
  const members = settings?.members || [];
  return (ids || [])
    .map((id) => members.find((m) => m.id === id)?.name)
    .filter(Boolean)
    .join(", ");
}

/** Aufgaben nach Person gruppiert: „Marc: A, B · Sophia: C · Alle: D“. */
export function tasksByPerson(tasks, settings, max = 8) {
  const members = settings?.members || [];
  const groups = new Map();
  for (const t of tasks) {
    const key = (t.who || []).length ? memberNames(settings, t.who) || "Alle" : "Alle";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t.title);
  }
  // Reihenfolge wie in den Einstellungen, „Alle“ zuletzt
  const order = (k) => (k === "Alle" ? 999 : members.findIndex((m) => k.startsWith(m.name)) + 0.5);
  let shown = 0;
  const parts = [];
  for (const [k, titles] of [...groups].sort((a, b) => order(a[0]) - order(b[0]))) {
    const take = titles.slice(0, Math.max(0, max - shown));
    shown += take.length;
    if (take.length) parts.push(`${k}: ${take.join(", ")}`);
  }
  const rest = tasks.length - shown;
  return parts.join(" · ") + (rest > 0 ? ` (+${rest} weitere)` : "");
}

/** Text für die Morgen-Erinnerung. memberId personalisiert (eigene + Familien-Aufgaben). */
export function buildBriefing(items, settings, today, memberId) {
  const member = (settings?.members || []).find((m) => m.id === memberId);
  const scopeAll = (settings?.briefingScope || "all") === "all";
  const tasks = items.filter(
    (i) => i.type === "task" && !i.done && i.due && i.due <= today && (scopeAll || isFor(i, memberId)),
  );
  const overdue = tasks.filter((t) => t.due < today).length;
  const evToday = eventsOn(items, today).filter((e) => !e.waste);
  const evTomorrow = eventsOn(items, addDays(today, 1));
  const shopping = items.filter((i) => i.type === "shopping" && !i.checked).length;
  const isShoppingDay = settings?.shoppingDay !== undefined && settings.shoppingDay !== "" &&
    Number(settings.shoppingDay) === parseISO(today).getDay();

  const fmtEv = (e) => {
    const who = memberNames(settings, e.who);
    return `${e.time ? e.time + " " : ""}${e.title}${who ? ` (${who})` : ""}`;
  };

  const lines = [];
  for (const b of birthdaysOn(items, settings, today)) lines.push(`🎂 Heute: ${bdayText(b)}! 🎉`);
  if (evToday.length) lines.push(`📅 Heute: ${evToday.map(fmtEv).join(" · ")}`);
  else lines.push("📅 Heute keine Termine");
  if (tasks.length) {
    lines.push(`✅ ${tasks.length} Aufgabe${tasks.length === 1 ? "" : "n"}${overdue ? ` (${overdue} überfällig)` : ""} – ${tasksByPerson(tasks, settings)}`);
  } else {
    lines.push("✅ Heute keine Aufgaben fällig");
  }
  if (isShoppingDay) lines.push(`🛒 Heute ist Einkaufstag – ${shopping} Artikel auf der Liste`);
  else if (shopping) lines.push(`🛒 ${shopping} Artikel auf der Einkaufsliste`);
  if (evTomorrow.length) lines.push(`🔜 Morgen: ${evTomorrow.map(fmtEv).join(" · ")}`);
  const lead = Number(settings?.birthdayLeadDays ?? 7);
  if (lead > 1) {
    for (const b of birthdaysOn(items, settings, addDays(today, lead))) {
      lines.push(`🎁 In ${lead} Tagen: ${bdayText(b)} – an ein Geschenk denken${b.note ? ` (Ideen: ${b.note})` : ""}`);
    }
  }

  return {
    title: `Guten Morgen${member ? ", " + member.name : ""}! ☀️`,
    body: lines.join("\n"),
    counts: { tasks: tasks.length, overdue, events: evToday.length, shopping },
  };
}

// Einkaufs-Kategorien mit einfacher Stichwort-Erkennung
export const CATEGORIES = [
  ["Obst & Gemüse", "apfel äpfel banane birne obst gemüse tomate gurke salat karotte möhre zwiebel kartoffel paprika zitrone orange beeren trauben brokkoli zucchini knoblauch pilze avocado mandarine kiwi spinat lauch kräuter petersilie"],
  ["Brot & Backwaren", "brot brötchen toast croissant brezel semmel baguette knäcke kuchen"],
  ["Milch & Kühlregal", "milch joghurt käse butter sahne quark eier ei frischkäse schmand mozzarella pudding margarine aufschnitt wurst schinken"],
  ["Fleisch & Fisch", "fleisch hähnchen huhn hack rind schwein fisch lachs würstchen pute thunfisch"],
  ["Vorrat", "nudeln pasta reis mehl zucker salz öl essig müsli haferflocken cornflakes honig marmelade nutella tomatensoße soße konserve linsen bohnen gewürz pfeffer kaffee tee kakao brühe"],
  ["Tiefkühl", "tiefkühl tk pizza eis pommes fischstäbchen erbsen"],
  ["Getränke", "wasser saft sprudel apfelschorle cola limo bier wein getränk"],
  ["Snacks", "schokolade chips kekse gummibärchen süßigkeiten riegel nüsse salzstangen"],
  ["Baby & Kinder", "windeln feuchttücher babybrei quetschie kindertee schnuller"],
  ["Drogerie", "zahnpasta zahnbürste shampoo duschgel seife deo creme pflaster taschentücher toilettenpapier klopapier küchenrolle sonnencreme"],
  ["Haushalt", "spülmittel waschmittel müllbeutel schwamm reiniger tabs alufolie backpapier batterien glühbirne"],
];

export function guessCategory(name) {
  // Längstes passendes Stichwort gewinnt (z. B. „zahnpasta“ vor „pasta“)
  const n = String(name).toLowerCase();
  let best = "Sonstiges";
  let len = 0;
  for (const [cat, words] of CATEGORIES) {
    for (const w of words.split(" ")) {
      if (w.length > len && n.includes(w)) { best = cat; len = w.length; }
    }
  }
  return best;
}

// ---------- Schnelleingabe: Datum aus dem Text erkennen ----------
const WD = { sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6 };
const WD_SHORT = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6 };
const NUM_WORDS = { einem: 1, einen: 1, einer: 1, eine: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, vierzehn: 14 };

function nextWeekday(today, wd, strictlyAfter = false) {
  const cur = parseISO(today).getDay();
  let diff = (wd - cur + 7) % 7;
  if (diff === 0 && strictlyAfter) diff = 7;
  return addDays(today, diff);
}

/**
 * Erkennt Datumsangaben am Anfang oder Ende einer Schnelleingabe, z. B.
 * „Turnbeutel waschen morgen“, „Freitag Elternbrief“, „Arzt anrufen am Mo“,
 * „Geschenk kaufen in 3 Tagen“, „Fotos bestellen 12.12.“, „Reifen wechseln nächste Woche“.
 * Gibt { title, due } zurück; due ist null, wenn nichts erkannt wurde.
 */
export function parseQuickDate(text, today) {
  const raw = String(text).trim();
  const pre = "(?:(?:am|bis|zum|für|ab)\\s+)?";
  const rules = [
    [`(?:heute)`, () => today],
    [`(?:übermorgen|uebermorgen)`, () => addDays(today, 2)],
    [`(?:morgen)`, () => addDays(today, 1)],
    [`(?:nächste|naechste|kommende)\\s+woche`, () => nextWeekday(today, 1, true)],
    [`in\\s+(\\d{1,3}|${Object.keys(NUM_WORDS).join("|")})\\s+(tag|tagen|woche|wochen|monat|monaten)`, (m) => {
      const n = Number(m[1]) || NUM_WORDS[m[1]];
      if (m[2].startsWith("tag")) return addDays(today, n);
      if (m[2].startsWith("woche")) return addDays(today, 7 * n);
      return addMonths(today, n);
    }],
    [`(?:nächsten|naechsten|kommenden)\\s+(${Object.keys(WD).join("|")})`, (m) => nextWeekday(today, WD[m[1]], true)],
    [`(${Object.keys(WD).join("|")})`, (m) => nextWeekday(today, WD[m[1]])],
    // Kurzformen nur mit „am“/„bis“ davor, damit „so“ oder „do“ im Satz nicht stören
    [`(?:am|bis|ab)\\s+(${Object.keys(WD_SHORT).join("|")})\\.?`, (m) => nextWeekday(today, WD_SHORT[m[1]]), true],
    [`(\\d{1,2})\\.(\\d{1,2})\\.(\\d{2,4})?`, (m) => {
      const [d, mo] = [Number(m[1]), Number(m[2])];
      if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
      let y = m[3] ? Number(m[3].length === 2 ? "20" + m[3] : m[3]) : Number(today.slice(0, 4));
      let iso = `${y}-${pad(mo)}-${pad(d)}`;
      if (!m[3] && iso < today) iso = `${y + 1}-${pad(mo)}-${pad(d)}`;
      return toISO(parseISO(iso)) === iso ? iso : null;
    }],
  ];
  for (const [src, fn, noPrefix] of rules) {
    const p = noPrefix ? "" : pre;
    const end = new RegExp(`\\s+${p}${src}\\s*[!.]?$`, "i");
    const start = new RegExp(`^${p}${src}[:,]?\\s+`, "i");
    for (const re of [end, start]) {
      const m = raw.match(re);
      if (!m) continue;
      const groups = m.slice(1).map((g) => (g === undefined ? g : g.toLowerCase()));
      const due = fn([m[0], ...groups]);
      const title = raw.replace(re, " ").trim();
      if (due && title) return { title, due };
    }
  }
  return { title: raw, due: null };
}

// ---------- Geburtstage ----------
function sameDayOfYear(birth, day) {
  const md = birth.slice(5);
  if (md === day.slice(5)) return true;
  // 29. Februar in Nicht-Schaltjahren am 28. feiern
  if (md === "02-29" && day.slice(5) === "02-28") {
    const y = Number(day.slice(0, 4));
    return !((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0);
  }
  return false;
}

/** Alle Geburtstage (Familienmitglieder + eingetragene Personen) an einem Tag. */
export function birthdaysOn(items, settings, day) {
  const people = [
    ...(settings?.members || []).filter((m) => m.birthday).map((m) => ({ id: m.id, name: m.name, date: m.birthday, member: true, color: m.color })),
    ...items.filter((i) => i.type === "birthday" && i.date).map((i) => ({ id: i.id, name: i.title, date: i.date, note: i.note, member: false })),
  ];
  return people
    .filter((p) => sameDayOfYear(p.date, day))
    .map((p) => {
      const age = Number(day.slice(0, 4)) - Number(p.date.slice(0, 4));
      return { ...p, age: Number(p.date.slice(0, 4)) > 1900 && age > 0 ? age : null };
    });
}

/** Nächster Geburtstag ab heute (Datum + Alter). */
export function nextBirthday(date, today) {
  for (let k = 0; k < 367; k++) {
    const day = addDays(today, k);
    if (sameDayOfYear(date, day)) {
      const age = Number(day.slice(0, 4)) - Number(date.slice(0, 4));
      return { day, inDays: k, age: Number(date.slice(0, 4)) > 1900 && age > 0 ? age : null };
    }
  }
  return null;
}

const bdayText = (b) => `${b.name}${b.age ? ` wird ${b.age}` : " hat Geburtstag"}`;

/** Abend-Erinnerung für morgen. Gibt null zurück, wenn morgen nichts ansteht. */
export function buildEvening(items, settings, today, memberId) {
  const member = (settings?.members || []).find((m) => m.id === memberId);
  const tmr = addDays(today, 1);
  const evs = eventsOn(items, tmr);
  const scopeAll = (settings?.briefingScope || "all") === "all";
  const tasks = items.filter((i) => i.type === "task" && !i.done && i.due === tmr && (scopeAll || isFor(i, memberId)));
  const bdays = birthdaysOn(items, settings, tmr);
  const shopping = items.filter((i) => i.type === "shopping" && !i.checked).length;
  const shopDay = settings?.shoppingDay !== undefined && settings.shoppingDay !== "" &&
    Number(settings.shoppingDay) === parseISO(tmr).getDay();

  const lines = [];
  const waste = evs.filter((e) => e.waste);
  if (waste.length) lines.push(`🗑️ Heute Abend rausstellen: ${waste.map((e) => e.title.replace(/^\S+\s/, "")).join(", ")}`);
  for (const b of bdays) lines.push(`🎂 Morgen: ${bdayText(b)}!`);
  for (const e of evs.filter((x) => !x.waste)) {
    const who = memberNames(settings, e.who);
    lines.push(`📅 ${e.time ? e.time + " " : ""}${e.title}${who ? ` (${who})` : ""}${e.bring ? ` – 🎒 ${e.bring}` : ""}`);
  }
  if (tasks.length) lines.push(`✅ Morgen fällig – ${tasksByPerson(tasks, settings)}`);
  if (shopDay) lines.push(`🛒 Morgen ist Einkaufstag – ${shopping} Artikel auf der Liste`);
  if (!lines.length) {
    if (settings?.eveningAlways === false) return null;
    lines.push("🌿 Morgen stehen keine Termine oder Aufgaben an – schönen Abend!");
    if (shopping) lines.push(`🛒 ${shopping} Artikel auf der Einkaufsliste`);
  }
  return { title: `Für morgen${member ? ", " + member.name : ""} 🌙`, body: lines.join("\n") };
}

// ---------- Kalender-Abos (iCal/ICS) ----------
function icsUnescape(v) {
  return v.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
}

/** Liest Termine aus einer iCal-Datei (ohne Wiederholungsregeln). */
export function parseICS(text, timeZone = "Europe/Berlin") {
  const lines = String(text).replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const events = [];
  let cur = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = {}; continue; }
    if (line === "END:VEVENT") { if (cur?.date && cur.title) events.push(cur); cur = null; continue; }
    if (!cur) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const [name, ...params] = line.slice(0, idx).split(";");
    const value = line.slice(idx + 1);
    const key = name.toUpperCase();
    if (key === "SUMMARY") cur.title = icsUnescape(value);
    else if (key === "UID") cur.uid = value.trim();
    else if (key === "LOCATION") cur.location = icsUnescape(value);
    else if (key === "STATUS" && value.trim().toUpperCase() === "CANCELLED") cur.cancelled = true;
    else if (key === "DTSTART") {
      const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
      if (!m) continue;
      const allDay = !m[4] || params.some((p) => /VALUE=DATE$/i.test(p));
      if (allDay) { cur.date = `${m[1]}-${m[2]}-${m[3]}`; cur.time = ""; continue; }
      if (m[7]) {
        // UTC-Zeit in lokale Zeit umrechnen
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
        cur.date = todayIn(timeZone, d);
        cur.time = `${pad(hourIn(timeZone, d))}:${m[5]}`;
      } else {
        cur.date = `${m[1]}-${m[2]}-${m[3]}`;
        cur.time = `${m[4]}:${m[5]}`;
      }
    }
  }
  return events.filter((e) => !e.cancelled);
}

const WASTE = [
  [/rest\s*m(ue|ü|u)ll|restabfall|graue?\s*tonne/i, "🗑️", "Restmüll"],
  [/bio/i, "🟤", "Biotonne"],
  [/papier|altpapier|blaue?\s*tonne/i, "📦", "Papiertonne"],
  [/gelbe?r?\s*(sack|tonne)|wertstoff|verpackung/i, "🟡", "Gelber Sack"],
  [/glas/i, "🍾", "Glas"],
  [/sperr/i, "🛋️", "Sperrmüll"],
  [/schadstoff|problem/i, "☣️", "Schadstoffe"],
];

/** Hübscher Name für Müll-Termine, z. B. „Restmuell 2-woechentlich“ → „🗑️ Restmüll“. */
export function wasteLabel(title) {
  for (const [re, icon, label] of WASTE) if (re.test(title)) return `${icon} ${label}`;
  return `🗑️ ${title}`;
}

/** Wandelt ein Kalender-Abo in Brain-Termine um (nur lesbar). */
export function calendarEvents(cal, parsed) {
  return parsed.map((e) => {
    const waste = cal.kind === "waste";
    const title = waste ? wasteLabel(e.title) : e.title;
    const key = `${e.date}-${title}`.replace(/[^\w-]/g, "").slice(0, 60);
    return {
      id: `ext-${cal.id}-${key}`,
      type: "event",
      title,
      date: e.date,
      time: waste ? "" : e.time || "",
      repeat: "none",
      who: [],
      location: waste ? "" : e.location || "",
      bring: waste ? "Tonne am Vorabend rausstellen" : "",
      waste,
      readonly: true,
      source: cal.name,
    };
  });
}
