import test from "node:test";
import assert from "node:assert/strict";
import { addMonths, buildBriefing, guessCategory, nextDue, occursOn, hourIn, todayIn } from "../public/shared.js";

const settings = {
  members: [
    { id: "p1", name: "Anna", role: "adult" }, { id: "p2", name: "Tom", role: "adult" },
    { id: "k1", name: "Lena", role: "child" }, { id: "k2", name: "Max", role: "child" },
  ],
  shoppingDay: 6,
};

test("wöchentliche Termine und Ausfälle", () => {
  const ev = { type: "event", date: "2026-11-03", repeat: "weekly", skip: ["2026-11-17"] };
  assert.equal(occursOn(ev, "2026-11-10"), true);
  assert.equal(occursOn(ev, "2026-11-11"), false);
  assert.equal(occursOn(ev, "2026-11-17"), false);
  assert.equal(occursOn(ev, "2026-10-27"), false);
  assert.equal(occursOn({ ...ev, until: "2026-11-20" }, "2026-11-24"), false);
  // über die Zeitumstellung hinweg
  assert.equal(occursOn({ date: "2026-10-20", repeat: "weekly" }, "2026-11-03"), true);
  assert.equal(occursOn({ date: "2026-11-03", repeat: "biweekly" }, "2026-11-10"), false);
  assert.equal(occursOn({ date: "2026-11-03", repeat: "biweekly" }, "2026-11-17"), true);
  assert.equal(occursOn({ date: "2020-05-12", repeat: "yearly" }, "2027-05-12"), true);
});

test("wiederkehrende Aufgaben springen in die Zukunft", () => {
  assert.equal(nextDue("2026-11-20", "weekly", "2026-11-29"), "2026-12-04");
  assert.equal(nextDue("2026-11-29", "daily", "2026-11-29"), "2026-11-30");
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(nextDue("2026-11-29", "none", "2026-11-29"), null);
});

test("Morgen-Briefing ist persönlich", () => {
  const items = [
    { type: "event", title: "Turnen", date: "2026-11-24", time: "15:00", repeat: "weekly", who: ["k1"] },
    { type: "event", title: "Elternabend", date: "2026-12-02", time: "19:30", who: [] },
    { type: "task", title: "Brotdose kaufen", due: "2026-11-30", who: ["p2"] },
    { type: "task", title: "Arzt anrufen", due: "2026-11-28", who: ["p1"] },
    { type: "task", title: "Müll rausbringen", due: "2026-12-01", who: [] },
    { type: "shopping", title: "Milch", checked: false },
    { type: "shopping", title: "Brot", checked: true },
  ];
  const anna = buildBriefing(items, { ...settings, briefingScope: "mine" }, "2026-12-01", "p1");
  assert.equal(anna.title, "Guten Morgen, Anna! ☀️");
  assert.match(anna.body, /15:00 Turnen \(Lena\)/);
  assert.match(anna.body, /2 Aufgaben \(1 überfällig\)/);
  assert.doesNotMatch(anna.body, /Brotdose/);
  assert.match(anna.body, /Morgen: 19:30 Elternabend/);
  assert.match(anna.body, /1 Artikel auf der Einkaufsliste/);
  const tomSat = buildBriefing(items, settings, "2026-12-05", "p2");
  assert.match(tomSat.body, /Heute ist Einkaufstag/);
});

test("Kategorien und Zeitzone", () => {
  assert.equal(guessCategory("Bio Bananen"), "Obst & Gemüse");
  assert.equal(guessCategory("Windeln Gr. 5"), "Baby & Kinder");
  assert.equal(guessCategory("Geschenk"), "Sonstiges");
  assert.equal(guessCategory("Zahnpasta"), "Drogerie");
  assert.equal(guessCategory("Pasta"), "Vorrat");
  const d = new Date("2026-07-01T05:00:00Z"); // Sommerzeit: 7 Uhr in Berlin
  assert.equal(hourIn("Europe/Berlin", d), 7);
  assert.equal(hourIn("Europe/Berlin", new Date("2026-12-01T06:00:00Z")), 7);
  assert.equal(todayIn("Europe/Berlin", new Date("2026-12-01T23:30:00Z")), "2026-12-02");
});

import { parseQuickDate, birthdaysOn, buildEvening, nextBirthday } from "../public/shared.js";

test("Schnelleingabe erkennt Tage", () => {
  const t = "2026-11-29"; // Sonntag
  const q = (s) => parseQuickDate(s, t);
  assert.deepEqual(q("Turnbeutel waschen morgen"), { title: "Turnbeutel waschen", due: "2026-11-30" });
  assert.deepEqual(q("Morgen Arzt anrufen"), { title: "Arzt anrufen", due: "2026-11-30" });
  assert.deepEqual(q("Elternbrief unterschreiben bis Freitag"), { title: "Elternbrief unterschreiben", due: "2026-12-04" });
  assert.deepEqual(q("Müll am Di"), { title: "Müll", due: "2026-12-01" });
  assert.deepEqual(q("Geschenk kaufen in 3 Tagen"), { title: "Geschenk kaufen", due: "2026-12-02" });
  assert.deepEqual(q("Reifen wechseln in zwei Wochen"), { title: "Reifen wechseln", due: "2026-12-13" });
  assert.deepEqual(q("Fotos bestellen 12.12."), { title: "Fotos bestellen", due: "2026-12-12" });
  assert.deepEqual(q("Steuer 3.1."), { title: "Steuer", due: "2027-01-03" });
  assert.deepEqual(q("Fenster putzen nächste Woche"), { title: "Fenster putzen", due: "2026-11-30" });
  assert.deepEqual(q("Kirche Sonntag"), { title: "Kirche", due: "2026-11-29" });
  assert.deepEqual(q("Kirche nächsten Sonntag"), { title: "Kirche", due: "2026-12-06" });
  assert.deepEqual(q("Mach das so"), { title: "Mach das so", due: null });
  assert.deepEqual(q("morgen"), { title: "morgen", due: null });
  assert.equal(q("Übermorgen Zoo").due, "2026-12-01");
  assert.equal(q("Abgabe 31.2.").due, null);
});

test("Geburtstage und Abend-Erinnerung", () => {
  const settings = { members: [{ id: "k1", name: "Lena", birthday: "2018-12-06" }, { id: "p1", name: "Anna" }], birthdayLeadDays: 7, shoppingDay: 6 };
  const items = [
    { type: "birthday", id: "b1", title: "Oma Helga", date: "1956-11-30", note: "Gartenschere" },
    { type: "event", title: "Kinderarzt", date: "2026-11-30", time: "08:00", who: ["k1"], bring: "Impfpass" },
    { type: "task", title: "Brotdose packen", due: "2026-11-30", who: ["p1"] },
  ];
  assert.equal(birthdaysOn(items, settings, "2026-12-06")[0].age, 8);
  assert.equal(nextBirthday("2018-12-06", "2026-11-29").inDays, 7);
  const ev = buildEvening(items, settings, "2026-11-29", "p1");
  assert.equal(ev.title, "Für morgen, Anna 🌙");
  assert.match(ev.body, /🎂 Morgen: Oma Helga wird 70!/);
  assert.match(ev.body, /08:00 Kinderarzt \(Lena\) – 🎒 Impfpass/);
  assert.match(ev.body, /Morgen fällig – Anna: Brotdose packen/);
  assert.equal(buildEvening([], { members: [], eveningAlways: false }, "2026-11-29", "p1"), null);
  assert.match(buildEvening([], { members: [] }, "2026-11-29", "p1").body, /Morgen stehen keine Termine oder Aufgaben an/);
  assert.match(buildEvening([], { shoppingDay: 6 }, "2026-12-04").body, /Morgen ist Einkaufstag/);
  const morning = buildBriefing(items, settings, "2026-11-29", "p1");
  assert.match(morning.body, /🎁 In 7 Tagen: Lena wird 8 – an ein Geschenk denken/);
  assert.match(buildBriefing(items, settings, "2026-12-06", "p1").body, /🎂 Heute: Lena wird 8! 🎉/);
  // 29. Februar
  assert.equal(birthdaysOn([], { members: [{ name: "X", birthday: "2020-02-29" }] }, "2027-02-28").length, 1);
});

import { parseICS, calendarEvents, wasteLabel } from "../public/shared.js";

const ZAW_SAMPLE = [
  "BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Abfuhrtermine",
  "BEGIN:VEVENT", "DTSTART;TZID=Europe/Berlin:20261210T053000", "DTEND;TZID=Europe/Berlin:20261210T060000",
  "LOCATION;LANGUAGE=de:Musterweg 1\\, 94339 Leiblfing", "UID:1-1@straubing.zaw-sr.de",
  "SUMMARY;LANGUAGE=de:Restmuell 2-woechentlich ", "END:VEVENT",
  "BEGIN:VEVENT", "DTSTART;TZID=Europe/Berlin:20261216T053000", "SUMMARY;LANGUAGE=de:Bio 2-woe", " chentlich", "END:VEVENT",
  "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20261218", "SUMMARY:Papier 4-woechentlich", "END:VEVENT",
  "BEGIN:VEVENT", "DTSTART:20261218T170000Z", "SUMMARY:Elternabend\\, Klasse 2b", "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

test("Kalender-Abo (ZAW-Format) wird gelesen", () => {
  const ev = parseICS(ZAW_SAMPLE);
  assert.equal(ev.length, 4);
  assert.deepEqual([ev[0].date, ev[0].time, ev[0].title], ["2026-12-10", "05:30", "Restmuell 2-woechentlich"]);
  assert.equal(ev[1].title, "Bio 2-woechentlich");
  assert.deepEqual([ev[2].date, ev[2].time], ["2026-12-18", ""]);
  assert.deepEqual([ev[3].time, ev[3].title], ["18:00", "Elternabend, Klasse 2b"]);
  assert.equal(wasteLabel("Restmuell 2-woechentlich"), "🗑️ Restmüll");
  assert.equal(wasteLabel("Bio 2-woechentlich"), "🟤 Biotonne");
  assert.equal(wasteLabel("Papier 4-woechentlich"), "📦 Papiertonne");

  const items = calendarEvents({ id: "zaw", name: "Müllabfuhr", kind: "waste" }, ev.slice(0, 3));
  assert.equal(items[0].title, "🗑️ Restmüll");
  assert.equal(items[0].readonly, true);
  const evening = buildEvening(items, { members: [] }, "2026-12-09", null);
  assert.match(evening.body, /^🗑️ Heute Abend rausstellen: Restmüll/);
  // morgens am Abholtag nicht mehr als „Heute“-Termin (Tonne ist schon draußen)
  assert.doesNotMatch(buildBriefing(items, { members: [] }, "2026-12-10").body, /Restmüll/);
  assert.match(buildBriefing(items, { members: [] }, "2026-12-09").body, /Morgen: 🗑️ Restmüll/);
});

test("Alle sehen die Aufgaben aller – nach Person sortiert", () => {
  const settings = { members: [{ id: "p1", name: "Sophia" }, { id: "p2", name: "Marc" }, { id: "k1", name: "Aurelia" }] };
  const items = [
    { type: "task", title: "Treppe abräumen", due: "2026-12-01", who: ["p2"] },
    { type: "task", title: "Arzt anrufen", due: "2026-11-30", who: ["p1"] },
    { type: "task", title: "Müll trennen", due: "2026-12-01", who: [] },
    { type: "task", title: "Hausaufgaben", due: "2026-12-01", who: ["k1"] },
    { type: "task", title: "Morgen-Ding", due: "2026-12-02", who: ["p1"] },
  ];
  const sophia = buildBriefing(items, settings, "2026-12-01", "p1");
  assert.match(sophia.body, /✅ 4 Aufgaben \(1 überfällig\) – Sophia: Arzt anrufen · Marc: Treppe abräumen · Aurelia: Hausaufgaben · Alle: Müll trennen/);
  const leer = buildBriefing([], settings, "2026-12-01", "p1");
  assert.match(leer.body, /✅ Heute keine Aufgaben fällig/);
  const abend = buildEvening(items, settings, "2026-12-01", "p2");
  assert.match(abend.body, /✅ Morgen fällig – Sophia: Morgen-Ding/);
});
