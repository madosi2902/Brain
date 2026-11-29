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
  const anna = buildBriefing(items, settings, "2026-12-01", "p1");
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
