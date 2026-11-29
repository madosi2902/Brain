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

/** Text für die Morgen-Erinnerung. memberId personalisiert (eigene + Familien-Aufgaben). */
export function buildBriefing(items, settings, today, memberId) {
  const member = (settings?.members || []).find((m) => m.id === memberId);
  const tasks = items.filter(
    (i) => i.type === "task" && !i.done && i.due && i.due <= today && isFor(i, memberId),
  );
  const overdue = tasks.filter((t) => t.due < today).length;
  const evToday = eventsOn(items, today);
  const evTomorrow = eventsOn(items, addDays(today, 1));
  const shopping = items.filter((i) => i.type === "shopping" && !i.checked).length;
  const isShoppingDay = settings?.shoppingDay !== undefined && settings.shoppingDay !== "" &&
    Number(settings.shoppingDay) === parseISO(today).getDay();

  const fmtEv = (e) => {
    const who = memberNames(settings, e.who);
    return `${e.time ? e.time + " " : ""}${e.title}${who ? ` (${who})` : ""}`;
  };

  const lines = [];
  if (evToday.length) lines.push(`📅 Heute: ${evToday.map(fmtEv).join(" · ")}`);
  else lines.push("📅 Heute keine Termine");
  if (tasks.length) {
    const names = tasks.slice(0, 3).map((t) => t.title).join(", ");
    const more = tasks.length > 3 ? ` +${tasks.length - 3}` : "";
    lines.push(`✅ ${tasks.length} Aufgabe${tasks.length === 1 ? "" : "n"}${overdue ? ` (${overdue} überfällig)` : ""}: ${names}${more}`);
  }
  if (isShoppingDay) lines.push(`🛒 Heute ist Einkaufstag – ${shopping} Artikel auf der Liste`);
  else if (shopping) lines.push(`🛒 ${shopping} Artikel auf der Einkaufsliste`);
  if (evTomorrow.length) lines.push(`🔜 Morgen: ${evTomorrow.map(fmtEv).join(" · ")}`);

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
