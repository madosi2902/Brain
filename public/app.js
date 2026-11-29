import {
  addDays, buildBriefing, CATEGORIES, eventsOn, formatDay, guessCategory, isFor, memberNames,
  nextDue, occursOn, parseISO, REPEAT_LABELS, toISO, WEEKDAYS,
} from "/shared.js";

// ---------- Zustand ----------
const ls = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privat-Modus */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* */ } },
};

const params = new URLSearchParams(location.search);
const S = {
  code: ls.get("brain.code"),
  me: ls.get("brain.me"),
  view: params.get("view") || ls.get("brain.view", "today"),
  items: ls.get("brain.cache.items", []),
  settings: ls.get("brain.cache.settings", null),
  config: null,
  filter: { tasks: "all", events: "all" },
  noteSearch: "",
  showDone: false,
  online: true,
};

const $ = (sel, root = document) => root.querySelector(sel);
const view = $("#view");
const sheet = $("#sheet");
const sheetForm = $("#sheet-form");
const today = () => toISO(new Date());
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const members = () => S.settings?.members || [];
const member = (id) => members().find((m) => m.id === id);

// ---------- API ----------
async function api(path, { method = "GET", body } = {}) {
  setSync("busy");
  try {
    const res = await fetch(`/api/${path}`, {
      method,
      headers: { "content-type": "application/json", "x-family-code": S.code || "", "x-member": S.me || "" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      if (path !== "login") logout(true);
      throw new Error("Falscher Familien-Code");
    }
    if (!res.ok) throw new Error(data.error || `Fehler ${res.status}`);
    setSync("ok");
    return data;
  } catch (err) {
    setSync(navigator.onLine ? "ok" : "off");
    throw err;
  }
}

function setSync(state) {
  const el = $("#sync");
  el.className = "sync" + (state === "busy" ? " busy" : state === "off" ? " off" : "");
  el.title = state === "off" ? "Offline" : "Synchronisiert";
}

function cache() {
  ls.set("brain.cache.items", S.items);
  ls.set("brain.cache.settings", S.settings);
}

async function loadData({ quiet = false } = {}) {
  try {
    const data = await api("data");
    S.items = data.items;
    S.settings = data.settings;
    cache();
    if (!userIsTyping()) render();
  } catch (err) {
    if (!quiet) toast(err.message);
  }
}

async function saveItem(item) {
  const prev = S.items.find((i) => i.id === item.id);
  item.createdAt ||= new Date().toISOString();
  S.items = prev ? S.items.map((i) => (i.id === item.id ? item : i)) : [...S.items, item];
  cache(); render();
  try {
    const saved = await api(`items/${item.id}`, { method: "PUT", body: item });
    S.items = S.items.map((i) => (i.id === saved.id ? saved : i));
    cache();
  } catch (err) {
    toast("Nicht gespeichert: " + err.message);
    loadData({ quiet: true });
  }
}

async function deleteItem(id, { undo = true } = {}) {
  const prev = S.items.find((i) => i.id === id);
  S.items = S.items.filter((i) => i.id !== id);
  cache(); render();
  try {
    await api(`items/${id}`, { method: "DELETE" });
    if (undo && prev) toast("Gelöscht", { label: "Rückgängig", fn: () => saveItem(prev) });
  } catch (err) {
    toast("Nicht gelöscht: " + err.message);
    loadData({ quiet: true });
  }
}

// ---------- Hilfen fürs Rendern ----------
function avatar(m, sm = false) {
  if (!m) return "";
  return `<span class="avatar${sm ? " sm" : ""}" style="background:${esc(m.color)}" title="${esc(m.name)}">${esc(m.name.slice(0, 1).toUpperCase())}</span>`;
}
function avatars(ids) {
  const list = (ids || []).map(member).filter(Boolean);
  return list.length ? `<span class="avatars">${list.map((m) => avatar(m, true)).join("")}</span>` : "";
}
function filterChips(kind) {
  const cur = S.filter[kind];
  const chip = (id, label, extra = "") => `<button class="chip${cur === id ? " active" : ""}" data-filter="${kind}" data-value="${id}">${extra}${esc(label)}</button>`;
  return `<div class="chips">${chip("all", "Alle")}${S.me ? chip("me", "Meine") : ""}${members().map((m) => chip(m.id, m.name, `<span class="dot" style="background:${esc(m.color)}"></span>`)).join("")}</div>`;
}
function passesFilter(item, kind) {
  const f = S.filter[kind];
  if (f === "all") return true;
  return isFor(item, f === "me" ? S.me : f);
}
function userIsTyping() {
  const a = document.activeElement;
  return (a && view.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.value) || sheet.open;
}

// ---------- Views ----------
const views = {
  today() {
    const t = today();
    const brief = buildBriefing(S.items, S.settings, t, S.me);
    const tasks = S.items
      .filter((i) => i.type === "task" && !i.done && i.due && i.due <= t && isFor(i, S.me))
      .sort((a, b) => a.due.localeCompare(b.due));
    const evToday = eventsOn(S.items, t);
    const shopOpen = S.items.filter((i) => i.type === "shopping" && !i.checked).length;
    const pinned = S.items.filter((i) => i.type === "note" && i.pinned);
    const d = new Date();
    const hour = d.getHours();
    const hi = hour < 11 ? "Guten Morgen" : hour < 18 ? "Hallo" : "Guten Abend";
    const me = member(S.me);

    const week = [];
    for (let k = 1; k <= 7; k++) {
      const day = addDays(t, k);
      const evs = eventsOn(S.items, day);
      if (evs.length) week.push({ day, evs });
    }

    return `
      <div class="hero">
        <h1>${hi}${me ? ", " + esc(me.name) : ""}!</h1>
        <p class="sub">${WEEKDAYS[d.getDay()]}, ${d.toLocaleDateString("de-DE", { day: "numeric", month: "long" })}</p>
      </div>
      <div class="briefing">
        <div class="b-title">Dein Tag auf einen Blick</div>
        ${brief.body.split("\n").map((l) => `<div class="b-line">${esc(l)}</div>`).join("")}
      </div>
      <div class="stats">
        <button class="stat" data-go="events"><b>${evToday.length}</b><span>Termine heute</span></button>
        <button class="stat" data-go="tasks"><b>${tasks.length}</b><span>Aufgaben fällig</span></button>
        <button class="stat" data-go="shopping"><b>${shopOpen}</b><span>auf der Einkaufsliste</span></button>
      </div>

      <h2>Termine heute <button class="link" data-new="event">+ Termin</button></h2>
      <div class="card list">${evToday.length ? evToday.map((e) => eventRow(e, t)).join("") : `<div class="empty">Heute steht nichts im Kalender. 🌿</div>`}</div>

      <h2>Fällige Aufgaben <button class="link" data-new="task">+ Aufgabe</button></h2>
      <div class="card list">${tasks.length ? tasks.map(taskRow).join("") : `<div class="empty">Alles erledigt – stark! 🎉</div>`}</div>

      ${week.length ? `<h2>Nächste 7 Tage <button class="link" data-go="events">Alle</button></h2>
      <div class="card list">${week.map(({ day, evs }) => evs.map((e) => eventRow(e, day, true)).join("")).join("")}</div>` : ""}

      ${pinned.length ? `<h2>Angepinnt <button class="link" data-go="notes">Notizen</button></h2>
      <div class="notes">${pinned.map(noteCard).join("")}</div>` : ""}
    `;
  },

  events() {
    const t = today();
    const days = [];
    for (let k = 0; k <= 120; k++) {
      const day = addDays(t, k);
      const evs = eventsOn(S.items, day).filter((e) => passesFilter(e, "events"));
      if (evs.length) days.push({ day, evs });
    }
    const series = S.items.filter((i) => i.type === "event" && i.repeat && i.repeat !== "none" && passesFilter(i, "events"));
    return `
      <h1>Termine</h1>
      <p class="sub">Kita, Schule, Sport, Arzt – alles an einem Ort.</p>
      ${filterChips("events")}
      ${days.length ? days.map(({ day, evs }) => `
        <h2><span class="day-head">${esc(formatDay(day, t))}<span class="muted small">${parseISO(day).toLocaleDateString("de-DE", { day: "numeric", month: "short" })}</span></span></h2>
        <div class="card list">${evs.map((e) => eventRow(e, day)).join("")}</div>`).join("")
        : `<div class="card"><div class="empty">Keine anstehenden Termine. Tippe auf + um einen anzulegen.</div></div>`}
      ${series.length ? `<h2>Regelmäßige Termine</h2><div class="card list">${series.map((e) => `
        <div class="row clickable" data-edit="${e.id}">
          <span class="event-bar" style="background:${esc(member(e.who?.[0])?.color || "var(--accent)")}"></span>
          <div class="grow"><div class="title">${esc(e.title)}</div>
          <div class="meta"><span>${esc(REPEAT_LABELS[e.repeat])}, ${WEEKDAYS[parseISO(e.date).getDay()]}${e.time ? " " + esc(e.time) : ""}</span>${e.until ? `<span>bis ${esc(formatDay(e.until))}</span>` : ""}</div></div>
          ${avatars(e.who)}
        </div>`).join("")}</div>` : ""}
    `;
  },

  tasks() {
    const t = today();
    const open = S.items.filter((i) => i.type === "task" && !i.done && passesFilter(i, "tasks"));
    const done = S.items.filter((i) => i.type === "task" && i.done && passesFilter(i, "tasks"))
      .sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || ""));
    const by = (a, b) => (a.due || "9999").localeCompare(b.due || "9999") || a.title.localeCompare(b.title);
    const groups = [
      ["Überfällig", open.filter((i) => i.due && i.due < t)],
      ["Heute", open.filter((i) => i.due === t)],
      ["Demnächst", open.filter((i) => i.due && i.due > t)],
      ["Ohne Datum", open.filter((i) => !i.due)],
    ];
    return `
      <h1>Aufgaben</h1>
      <p class="sub">Wer macht was? Wiederkehrendes kommt von allein wieder.</p>
      <form class="quick" data-quick="task"><input name="title" placeholder="Neue Aufgabe für heute …" autocomplete="off" enterkeyhint="done"><button class="btn">Hinzufügen</button></form>
      ${filterChips("tasks")}
      ${groups.filter(([, list]) => list.length).map(([label, list]) => `
        <h2>${label} <span class="pill">${list.length}</span></h2>
        <div class="card list">${list.sort(by).map(taskRow).join("")}</div>`).join("") ||
        `<div class="card" style="margin-top:12px"><div class="empty">Keine offenen Aufgaben. 🎉</div></div>`}
      ${done.length ? `<h2>Erledigt <button class="link" data-toggle-done>${S.showDone ? "Ausblenden" : `Anzeigen (${done.length})`}</button></h2>
        ${S.showDone ? `<div class="card list">${done.slice(0, 30).map(taskRow).join("")}</div>
        <div class="toolbar"><button class="btn secondary" data-clear-done>Erledigte löschen</button></div>` : ""}` : ""}
    `;
  },

  shopping() {
    const items = S.items.filter((i) => i.type === "shopping");
    const open = items.filter((i) => !i.checked);
    const inCart = items.filter((i) => i.checked);
    const order = [...CATEGORIES.map(([c]) => c), "Sonstiges"];
    const groups = order.map((c) => [c, open.filter((i) => (i.category || "Sonstiges") === c)]).filter(([, l]) => l.length);
    const other = open.filter((i) => !order.includes(i.category));
    if (other.length) groups.push(["Sonstiges", other]);
    const pct = items.length ? Math.round((inCart.length / items.length) * 100) : 0;
    const sday = S.settings?.shoppingDay;
    return `
      <h1>Einkauf</h1>
      <p class="sub">${sday !== "" && sday !== undefined ? `Einkaufstag: ${WEEKDAYS[sday]} · ` : ""}${open.length} offen${inCart.length ? ` · ${inCart.length} im Wagen` : ""}</p>
      ${items.length ? `<div class="progress"><div style="width:${pct}%"></div></div>` : ""}
      <form class="quick" data-quick="shopping"><input name="title" placeholder="z. B. 2 Milch, Bananen …" autocomplete="off" enterkeyhint="done"><button class="btn">+</button></form>
      <div class="toolbar">
        <button class="btn secondary" data-staples>⭐ Standardartikel</button>
        ${inCart.length ? `<button class="btn secondary" data-finish>✓ Einkauf abschließen</button>` : ""}
      </div>
      ${groups.map(([cat, list]) => `<h2>${esc(cat)}</h2><div class="card list">${list.sort((a, b) => a.title.localeCompare(b.title)).map(shopRow).join("")}</div>`).join("")}
      ${!open.length ? `<div class="card" style="margin-top:14px"><div class="empty">Die Liste ist leer. Trag ein, was fehlt – alle sehen es sofort.</div></div>` : ""}
      ${inCart.length ? `<h2>Im Wagen</h2><div class="card list">${inCart.map(shopRow).join("")}</div>` : ""}
    `;
  },

  notes() {
    const q = S.noteSearch.toLowerCase();
    const notes = S.items
      .filter((i) => i.type === "note")
      .filter((n) => !q || (n.title + " " + n.body + " " + n.tag).toLowerCase().includes(q))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    const tags = [...new Set(S.items.filter((i) => i.type === "note" && i.tag).map((n) => n.tag))];
    return `
      <h1>Notizen</h1>
      <p class="sub">Ideen, Packlisten, Rezepte, Kleidergrößen, Wichtiges.</p>
      <input class="input" type="search" data-search placeholder="Notizen durchsuchen …" value="${esc(S.noteSearch)}">
      ${tags.length ? `<div class="chips" style="margin-top:8px">${tags.map((t) => `<button class="chip${S.noteSearch === t ? " active" : ""}" data-tag="${esc(t)}">#${esc(t)}</button>`).join("")}</div>` : ""}
      <div class="notes" style="margin-top:12px">${notes.length ? notes.map(noteCard).join("") : `<div class="card"><div class="empty">${q ? "Nichts gefunden." : "Noch keine Notizen."}</div></div>`}</div>
    `;
  },
};

function eventRow(e, day, showDay = false) {
  const who = e.who?.length ? e.who : [];
  const color = member(who[0])?.color || "var(--accent)";
  return `
    <div class="row clickable" data-edit="${e.id}" data-day="${day}">
      <span class="event-bar" style="background:${esc(color)}"></span>
      <span class="time">${e.time ? esc(e.time) : "ganztägig"}</span>
      <div class="grow">
        <div class="title">${esc(e.title)}</div>
        <div class="meta">
          ${showDay ? `<span>${esc(formatDay(day, today()))}</span>` : ""}
          ${e.endTime ? `<span>bis ${esc(e.endTime)}</span>` : ""}
          ${e.location ? `<span>📍 ${esc(e.location)}</span>` : ""}
          ${e.bring ? `<span>🎒 ${esc(e.bring)}</span>` : ""}
          ${e.repeat && e.repeat !== "none" ? `<span>🔁 ${esc(REPEAT_LABELS[e.repeat])}</span>` : ""}
        </div>
      </div>
      ${avatars(who)}
    </div>`;
}

function taskRow(task) {
  const t = today();
  const late = task.due && task.due < t && !task.done;
  return `
    <div class="row${task.done ? " done" : ""}">
      <input type="checkbox" class="check" data-toggle="${task.id}" ${task.done ? "checked" : ""} aria-label="Erledigt">
      <div class="grow clickable" data-edit="${task.id}">
        <div class="title">${esc(task.title)}</div>
        <div class="meta">
          ${task.due ? `<span class="${late ? "overdue" : ""}">${esc(formatDay(task.due, t))}</span>` : ""}
          ${task.repeat && task.repeat !== "none" ? `<span>🔁 ${esc(REPEAT_LABELS[task.repeat])}</span>` : ""}
          ${task.note ? `<span>📝</span>` : ""}
        </div>
      </div>
      ${avatars(task.who)}
    </div>`;
}

function shopRow(i) {
  return `
    <div class="row shop-row${i.checked ? " done" : ""}">
      <input type="checkbox" class="check square" data-toggle="${i.id}" ${i.checked ? "checked" : ""} aria-label="Im Wagen">
      <div class="grow clickable" data-toggle-row="${i.id}"><span class="title">${esc(i.title)}</span> ${i.qty ? `<span class="qty">${esc(i.qty)}</span>` : ""}</div>
      <button class="icon-btn" data-edit="${i.id}" aria-label="Bearbeiten"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg></button>
    </div>`;
}

function noteCard(n) {
  return `
    <button class="note" data-edit="${n.id}" data-color="${esc(n.color || "")}">
      <h3><span>${esc(n.title)}</span>${n.pinned ? "📌" : ""}</h3>
      ${n.body ? `<p>${esc(n.body)}</p>` : ""}
      <div class="meta">${n.tag ? `<span>#${esc(n.tag)}</span>` : ""}${avatars(n.who)}</div>
    </button>`;
}

// ---------- Rendern ----------
function render() {
  if (!S.settings) return;
  $("#family-name").textContent = S.settings.familyName || "";
  const me = member(S.me);
  $("#me-btn").innerHTML = me ? avatar(me) : `<span class="avatar" style="background:var(--muted)">?</span>`;
  const fn = views[S.view] || views.today;
  view.innerHTML = fn();
  document.querySelectorAll("#tabbar button").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === S.view);
    b.querySelector(".badge")?.remove();
  });
  const due = S.items.filter((i) => i.type === "task" && !i.done && i.due && i.due <= today() && isFor(i, S.me)).length;
  if (due) $('#tabbar [data-view="tasks"]').insertAdjacentHTML("beforeend", `<span class="badge">${due}</span>`);
}

function go(v) {
  S.view = v;
  ls.set("brain.view", v);
  history.replaceState(null, "", `/?view=${v}`);
  render();
  window.scrollTo({ top: 0 });
}

// ---------- Formulare ----------
function whoField(selected = [], label = "Für wen?") {
  return `<div class="field"><span>${label}</span><div class="chips" style="flex-wrap:wrap">
    ${members().map((m) => `<label class="chip"><input type="checkbox" name="who" value="${esc(m.id)}" ${selected.includes(m.id) ? "checked" : ""}><span class="dot" style="background:${esc(m.color)}"></span>${esc(m.name)}</label>`).join("")}
  </div><small class="muted">Niemand ausgewählt = ganze Familie</small></div>`;
}
function repeatField(value = "none", label = "Wiederholen") {
  return `<label class="field"><span>${label}</span><select name="repeat">${Object.entries(REPEAT_LABELS).map(([k, v]) => `<option value="${k}" ${value === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>`;
}
const head = (title) => `<div class="sheet-head"><h3>${title}</h3><button class="icon-btn" value="cancel" formnovalidate aria-label="Schließen">✕</button></div>`;
const actions = (isEdit, extra = "") => `<div class="sheet-actions">${isEdit ? `<button type="button" class="btn danger" data-delete>Löschen</button>` : ""}${extra}<div class="right"><button class="btn" value="save">Speichern</button></div></div>`;

const forms = {
  task: (i) => `${head(i.id ? "Aufgabe bearbeiten" : "Neue Aufgabe")}
    <label class="field"><span>Was ist zu tun?</span><input name="title" required value="${esc(i.title)}" placeholder="z. B. Turnbeutel waschen"></label>
    <div class="grid2"><label class="field"><span>Fällig am</span><input type="date" name="due" value="${esc(i.due ?? today())}"></label>${repeatField(i.repeat)}</div>
    ${whoField(i.who, "Wer kümmert sich?")}
    <label class="field"><span>Notiz</span><textarea name="note" rows="3" style="min-height:70px">${esc(i.note)}</textarea></label>
    ${actions(!!i.id)}`,
  event: (i, opts) => `${head(i.id ? "Termin bearbeiten" : "Neuer Termin")}
    <label class="field"><span>Termin</span><input name="title" required value="${esc(i.title)}" placeholder="z. B. Kinderarzt U8, Schwimmkurs"></label>
    <div class="grid2"><label class="field"><span>Datum</span><input type="date" name="date" required value="${esc(i.date || opts.day || today())}"></label>
      <div class="grid2" style="gap:8px"><label class="field"><span>Von</span><input type="time" name="time" value="${esc(i.time)}"></label><label class="field"><span>Bis</span><input type="time" name="endTime" value="${esc(i.endTime)}"></label></div></div>
    <div class="grid2">${repeatField(i.repeat)}<label class="field"><span>Wiederholen bis</span><input type="date" name="until" value="${esc(i.until)}"></label></div>
    ${whoField(i.who)}
    <label class="field"><span>Ort</span><input name="location" value="${esc(i.location)}" placeholder="z. B. Turnhalle Grundschule"></label>
    <label class="field"><span>Mitbringen</span><input name="bring" value="${esc(i.bring)}" placeholder="z. B. Impfpass, Sportzeug, 5 € Ausflugsgeld"></label>
    <label class="field"><span>Notiz</span><textarea name="note" rows="2" style="min-height:60px">${esc(i.note)}</textarea></label>
    ${actions(!!i.id, i.id && i.repeat && i.repeat !== "none" && opts.day ? `<button type="button" class="btn secondary" data-skip="${esc(opts.day)}">Nur ${esc(formatDay(opts.day, today()))} ausfallen</button>` : "")}`,
  shopping: (i) => `${head(i.id ? "Artikel bearbeiten" : "Auf die Einkaufsliste")}
    <label class="field"><span>Artikel</span><input name="title" required value="${esc(i.title)}" placeholder="z. B. Haferflocken"></label>
    <div class="grid2"><label class="field"><span>Menge</span><input name="qty" value="${esc(i.qty)}" placeholder="z. B. 2 Pck"></label>
    <label class="field"><span>Kategorie</span><select name="category">${[...CATEGORIES.map(([c]) => c), "Sonstiges"].map((c) => `<option ${c === (i.category || "Sonstiges") ? "selected" : ""}>${c}</option>`).join("")}</select></label></div>
    ${actions(!!i.id)}`,
  note: (i) => `${head(i.id ? "Notiz" : "Neue Notiz")}
    <label class="field"><span>Titel</span><input name="title" required value="${esc(i.title)}" placeholder="z. B. Packliste Urlaub"></label>
    <label class="field"><span>Inhalt</span><textarea name="body" rows="8">${esc(i.body)}</textarea></label>
    <div class="grid2"><label class="field"><span>Schlagwort</span><input name="tag" value="${esc(i.tag)}" placeholder="z. B. Rezepte" list="tag-list"></label>
    <div class="field"><span>Farbe</span><div class="swatches">${["", "yellow", "green", "blue", "pink", "purple"].map((c) => `<label class="swatch" data-color="${c}" style="${c ? "" : "background:var(--surface)"}"><input type="radio" name="color" value="${c}" ${(i.color || "") === c ? "checked" : ""}></label>`).join("")}</div></div></div>
    <datalist id="tag-list">${[...new Set(S.items.filter((x) => x.type === "note" && x.tag).map((x) => x.tag))].map((t) => `<option value="${esc(t)}">`).join("")}</datalist>
    <label class="chip" style="align-self:flex-start"><input type="checkbox" name="pinned" ${i.pinned ? "checked" : ""}>📌 Auf „Heute“ anpinnen</label>
    ${whoField(i.who, "Betrifft")}
    ${actions(!!i.id)}`,
};

function openForm(type, item = null, opts = {}) {
  const i = item ? { ...item } : { type, who: [] };
  sheetForm.innerHTML = forms[type](i, opts);
  sheetForm.onsubmit = null;
  sheet.onclose = () => {
    if (sheet.returnValue !== "save") return;
    const fd = new FormData(sheetForm);
    const data = { ...i, type, id: i.id || uid() };
    for (const [k, v] of fd.entries()) if (k !== "who") data[k] = typeof v === "string" ? v.trim() : v;
    data.who = fd.getAll("who");
    if (type === "note") data.pinned = fd.has("pinned");
    if (!data.title) return toast("Bitte einen Titel eingeben");
    saveItem(data);
  };
  sheetForm.querySelector("[data-delete]")?.addEventListener("click", () => {
    sheet.close("cancel");
    deleteItem(i.id);
  });
  sheetForm.querySelector("[data-skip]")?.addEventListener("click", (e) => {
    const day = e.currentTarget.dataset.skip;
    sheet.close("cancel");
    saveItem({ ...i, skip: [...(i.skip || []), day] });
    toast(`Fällt am ${formatDay(day)} aus`);
  });
  sheet.returnValue = "";
  sheet.showModal();
  if (!item) setTimeout(() => sheetForm.querySelector("input[name=title]")?.focus(), 50);
}

// ---------- Einstellungen ----------
function memberRow(m) {
  return `<div class="member-row" data-member="${esc(m.id)}">
    <input type="color" name="m-color" value="${esc(m.color)}" aria-label="Farbe">
    <input type="text" name="m-name" value="${esc(m.name)}" placeholder="Name" aria-label="Name">
    <select name="m-role" aria-label="Rolle"><option value="adult" ${m.role !== "child" ? "selected" : ""}>Elternteil</option><option value="child" ${m.role === "child" ? "selected" : ""}>Kind</option></select>
    <button type="button" class="icon-btn" data-remove-member aria-label="Entfernen">✕</button>
  </div>`;
}

async function openSettings() {
  const st = S.settings;
  const pushState = await getPushState();
  sheetForm.innerHTML = `${head("Einstellungen")}
    <label class="field"><span>Familienname</span><input name="familyName" value="${esc(st.familyName)}" placeholder="z. B. Familie Müller"></label>
    <div class="section"><h4>Familienmitglieder</h4>
      <p class="muted small" style="margin:0">Alle Familienmitglieder können Brain mit dem gemeinsamen Familien-Code nutzen – auf dem eigenen Handy, Tablet oder am Familien-PC.</p>
      <div id="member-list" style="display:flex;flex-direction:column;gap:8px">${st.members.map(memberRow).join("")}</div>
      <button type="button" class="btn secondary" data-add-member>+ Person hinzufügen</button>
    </div>
    <div class="section"><h4>Morgen-Erinnerung & Einkauf</h4>
      <div class="grid2">
        <label class="field"><span>Erinnerung um</span><select name="reminderHour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${Number(st.reminderHour) === h ? "selected" : ""}>${String(h).padStart(2, "0")}:00 Uhr</option>`).join("")}</select></label>
        <label class="field"><span>Einkaufstag</span><select name="shoppingDay"><option value="">Kein fester Tag</option>${WEEKDAYS.map((d, k) => `<option value="${k}" ${st.shoppingDay !== "" && Number(st.shoppingDay) === k ? "selected" : ""}>${d}</option>`).join("")}</select></label>
      </div>
      <label class="field"><span>Standardartikel (einer pro Zeile)</span><textarea name="staples" rows="5" style="min-height:100px">${esc((st.staples || []).join("\n"))}</textarea></label>
    </div>
    <div class="section"><h4>Dieses Gerät</h4>
      <label class="field"><span>Ich bin</span><select name="me"><option value="">– bitte wählen –</option>${st.members.map((m) => `<option value="${esc(m.id)}" ${S.me === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></label>
      <div id="push-box">${pushBox(pushState)}</div>
      <button type="button" class="btn ghost" data-logout style="align-self:flex-start">Abmelden</button>
    </div>
    <div class="sheet-actions"><div class="right"><button class="btn" value="save">Speichern</button></div></div>`;

  const list = $("#member-list", sheetForm);
  sheetForm.querySelector("[data-add-member]").onclick = () => {
    const palette = ["#e86a5f", "#4f7cff", "#f2a93b", "#3fb27f", "#a36cf0", "#e05fa8", "#1fb3c4", "#8a8f2a"];
    list.insertAdjacentHTML("beforeend", memberRow({ id: uid().slice(0, 8), name: "", role: "child", color: palette[list.children.length % palette.length] }));
    list.lastElementChild.querySelector("input[type=text]").focus();
  };
  list.addEventListener("click", (e) => {
    if (e.target.closest("[data-remove-member]") && list.children.length > 1) e.target.closest(".member-row").remove();
  });
  sheetForm.querySelector("[data-logout]").onclick = () => { sheet.close("cancel"); logout(); };
  wirePushBox();

  sheet.onclose = async () => {
    if (sheet.returnValue !== "save") return;
    const fd = new FormData(sheetForm);
    const next = {
      familyName: fd.get("familyName"),
      members: [...list.querySelectorAll(".member-row")].map((row) => ({
        id: row.dataset.member,
        name: row.querySelector("[name=m-name]").value.trim(),
        role: row.querySelector("[name=m-role]").value,
        color: row.querySelector("[name=m-color]").value,
      })).filter((m) => m.name),
      reminderHour: Number(fd.get("reminderHour")),
      shoppingDay: fd.get("shoppingDay") === "" ? "" : Number(fd.get("shoppingDay")),
      staples: String(fd.get("staples") || "").split("\n").map((s) => s.trim()).filter(Boolean),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin",
    };
    setMe(fd.get("me") || S.me);
    try {
      S.settings = await api("settings", { method: "PUT", body: next });
      cache(); render();
      toast("Gespeichert");
      if (!S.me || !member(S.me)) pickMe();
    } catch (err) { toast(err.message); }
  };
  sheet.returnValue = "";
  sheet.showModal();
}

function pickMe() {
  sheetForm.innerHTML = `${head("Wer bist du?")}
    <p class="muted" style="margin:0">Damit Brain dir deine Aufgaben zeigt und dir morgens deine persönliche Übersicht schickt. Jedes Familienmitglied wählt auf seinem Gerät sich selbst.</p>
    <div class="who-grid">${members().map((m) => `<button class="who-card${S.me === m.id ? " active" : ""}" value="${esc(m.id)}">${avatar(m)}${esc(m.name)}</button>`).join("")}</div>`;
  sheet.onclose = () => {
    const id = sheet.returnValue;
    if (member(id)) { setMe(id); render(); toast(`Hallo ${member(id).name}!`); }
  };
  sheet.returnValue = "";
  sheet.showModal();
}

function setMe(id) {
  if (!id || id === S.me) return;
  S.me = id;
  ls.set("brain.me", id);
  // Push-Abo dieses Geräts dem neuen Mitglied zuordnen
  getPushState().then((p) => { if (p.sub) api("push/subscribe", { method: "POST", body: { subscription: p.sub.toJSON(), memberId: id } }).catch(() => {}); });
}

// ---------- Push ----------
async function getPushState() {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return { supported: false };
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return { supported: true, reg, sub, permission: Notification.permission, server: S.config?.push };
}

function pushBox(p) {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (!S.config?.push) return `<p class="muted small" style="margin:0">🔔 Push-Nachrichten sind auf dem Server noch nicht eingerichtet (VAPID-Schlüssel fehlen, siehe README).</p>`;
  if (!p.supported) {
    return `<p class="muted small" style="margin:0">🔔 ${ios && !standalone ? "Auf iPhone/iPad: Erst über <b>Teilen → Zum Home-Bildschirm</b> installieren, dann Brain vom Home-Bildschirm öffnen und hier die Erinnerung aktivieren." : "Dieser Browser unterstützt keine Push-Nachrichten."}</p>`;
  }
  if (p.permission === "denied") return `<p class="muted small" style="margin:0">🔕 Benachrichtigungen sind für Brain blockiert. Bitte in den Browser-/Systemeinstellungen erlauben.</p>`;
  if (p.sub) {
    return `<p class="small" style="margin:0">🔔 Morgen-Erinnerung ist auf diesem Gerät <b>aktiv</b> (${String(S.settings.reminderHour).padStart(2, "0")}:00 Uhr).</p>
      <div class="toolbar" style="margin:0"><button type="button" class="btn secondary" data-push-test>Jetzt testen</button><button type="button" class="btn ghost" data-push-off>Deaktivieren</button></div>`;
  }
  return `<button type="button" class="btn" data-push-on>🔔 Morgen-Erinnerung aktivieren</button>`;
}

function wirePushBox() {
  const box = $("#push-box", sheetForm);
  if (!box) return;
  box.onclick = async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    btn.disabled = true;
    try {
      if (btn.hasAttribute("data-push-on")) await enablePush();
      if (btn.hasAttribute("data-push-off")) await disablePush();
      if (btn.hasAttribute("data-push-test")) {
        const p = await getPushState();
        const r = await api("push/test", { method: "POST", body: { endpoint: p.sub.endpoint } });
        toast(r.sent ? "Test-Nachricht gesendet 📬" : "Senden fehlgeschlagen");
      }
    } catch (err) { toast(err.message); }
    box.innerHTML = pushBox(await getPushState());
  };
}

async function enablePush() {
  const memberId = sheetForm.querySelector("[name=me]")?.value || S.me;
  if (!memberId) throw new Error("Bitte zuerst auswählen, wer du bist.");
  setMe(memberId);
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Benachrichtigungen wurden nicht erlaubt.");
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(S.config.vapidPublicKey) });
  await api("push/subscribe", { method: "POST", body: { subscription: sub.toJSON(), memberId } });
  toast("Erinnerung aktiviert ☀️");
}

async function disablePush() {
  const p = await getPushState();
  if (!p.sub) return;
  await api("push/unsubscribe", { method: "POST", body: { endpoint: p.sub.endpoint } }).catch(() => {});
  await p.sub.unsubscribe();
  toast("Erinnerung deaktiviert");
}

function b64ToBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// ---------- Einkauf-Aktionen ----------
function parseShopping(text) {
  const m = text.match(/^(\d+[.,]?\d*\s*(?:x|×|g|kg|l|ml|stk\.?|stück|pck\.?|packungen?|dosen?|flaschen?|becher|bund|netz)?)\s+(.+)$/i);
  const title = (m ? m[2] : text).trim();
  return { title, qty: m ? m[1].replace(/\s*[x×]$/i, "").trim() : "", category: guessCategory(title) };
}

function addShopping(text) {
  const parts = text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
  for (const p of parts) {
    const parsed = parseShopping(p);
    const existing = S.items.find((i) => i.type === "shopping" && i.title.toLowerCase() === parsed.title.toLowerCase());
    if (existing) {
      if (existing.checked || (parsed.qty && parsed.qty !== existing.qty)) saveItem({ ...existing, checked: false, qty: parsed.qty || existing.qty });
      continue;
    }
    saveItem({ id: uid(), type: "shopping", checked: false, who: [], ...parsed });
  }
}

// ---------- Events ----------
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-view],[data-go],[data-new],[data-edit],[data-filter],[data-toggle-done],[data-clear-done],[data-staples],[data-finish],[data-tag],[data-toggle-row]");
  if (!t || sheet.contains(t)) return;
  const d = t.dataset;
  if (d.view) return go(d.view);
  if (d.go) return go(d.go);
  if (d.new) return openForm(d.new);
  if (d.edit) {
    const item = S.items.find((i) => i.id === d.edit);
    if (item) openForm(item.type, item, { day: d.day });
    return;
  }
  if (d.filter) { S.filter[d.filter] = d.value; return render(); }
  if (d.toggleRow) return toggle(d.toggleRow);
  if ("toggleDone" in d) { S.showDone = !S.showDone; return render(); }
  if ("clearDone" in d) {
    const done = S.items.filter((i) => i.type === "task" && i.done);
    if (confirm(`${done.length} erledigte Aufgaben löschen?`)) done.forEach((i) => deleteItem(i.id, { undo: false }));
    return;
  }
  if ("staples" in d) {
    const open = new Set(S.items.filter((i) => i.type === "shopping" && !i.checked).map((i) => i.title.toLowerCase()));
    const add = (S.settings.staples || []).filter((s) => !open.has(parseShopping(s).title.toLowerCase()));
    if (!add.length) return toast("Alle Standardartikel sind schon auf der Liste");
    addShopping(add.join(","));
    return toast(`${add.length} Standardartikel hinzugefügt`);
  }
  if ("finish" in d) {
    const inCart = S.items.filter((i) => i.type === "shopping" && i.checked);
    inCart.forEach((i) => deleteItem(i.id, { undo: false }));
    return toast(`Einkauf erledigt – ${inCart.length} Artikel abgehakt 🛍️`);
  }
  if (d.tag) { S.noteSearch = S.noteSearch === d.tag ? "" : d.tag; return render(); }
});

function toggle(id) {
  const item = S.items.find((i) => i.id === id);
  if (!item) return;
  if (item.type === "shopping") return saveItem({ ...item, checked: !item.checked });
  if (item.type === "task") {
    if (!item.done && item.repeat && item.repeat !== "none") {
      const next = nextDue(item.due, item.repeat, today());
      saveItem({ ...item, due: next, done: false });
      return toast(`Erledigt ✓ Nächstes Mal: ${formatDay(next, today())}`);
    }
    saveItem({ ...item, done: !item.done, doneAt: item.done ? "" : new Date().toISOString() });
    if (!item.done) toast("Erledigt ✓", { label: "Rückgängig", fn: () => saveItem(item) });
  }
}

view.addEventListener("change", (e) => {
  if (e.target.dataset.toggle) toggle(e.target.dataset.toggle);
});
view.addEventListener("input", (e) => {
  if ("search" in e.target.dataset) {
    S.noteSearch = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const input = $("[data-search]", view);
    input.focus();
    input.setSelectionRange(pos, pos);
  }
});
view.addEventListener("submit", (e) => {
  const form = e.target.closest("[data-quick]");
  if (!form) return;
  e.preventDefault();
  const text = form.title.value.trim();
  if (!text) return;
  if (form.dataset.quick === "shopping") addShopping(text);
  else saveItem({ id: uid(), type: "task", title: text, due: today(), repeat: "none", done: false, who: S.filter.tasks === "me" ? [S.me] : S.filter.tasks !== "all" ? [S.filter.tasks] : [] });
  const type = form.dataset.quick;
  setTimeout(() => $(`[data-quick="${type}"] input`, view)?.focus(), 0);
});

$("#fab").onclick = () => {
  const map = { today: "task", events: "event", tasks: "task", shopping: "shopping", notes: "note" };
  openForm(map[S.view] || "task");
};
$("#settings-btn").onclick = () => S.settings && openSettings();
$("#me-btn").onclick = () => S.settings && pickMe();

let toastTimer;
function toast(msg, action) {
  const el = $("#toast");
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ""}`;
  if (action) el.querySelector("button").onclick = () => { el.classList.remove("show"); action.fn(); };
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), action ? 5000 : 2600);
}

// ---------- Anmeldung ----------
function logout(expired = false) {
  S.code = null;
  ls.del("brain.code");
  ls.del("brain.cache.items");
  S.items = [];
  showLogin(expired ? "Der Familien-Code stimmt nicht (mehr). Bitte neu eingeben." : "");
}

function showLogin(msg = "") {
  document.body.classList.add("logged-out");
  $("#tabbar").classList.add("hidden");
  $("#fab").classList.add("hidden");
  view.innerHTML = `<div class="center"><form class="login" id="login">
    <img src="/icons/icon.svg" width="84" height="84" alt="">
    <h1>Brain</h1>
    <p>Der gemeinsame Kopf eurer Familie. Gib euren Familien-Code ein – alle Familienmitglieder nutzen denselben.</p>
    ${msg ? `<p class="overdue">${esc(msg)}</p>` : ""}
    <input class="input" name="code" type="password" placeholder="Familien-Code" autocomplete="current-password" required>
    <button class="btn">Los geht's</button>
  </form></div>`;
  $("#login").onsubmit = async (e) => {
    e.preventDefault();
    S.code = e.target.code.value.trim();
    try {
      await api("login", { method: "POST" });
      ls.set("brain.code", S.code);
      start();
    } catch (err) {
      showLogin(err.message);
    }
  };
}

function showNotConfigured() {
  $("#tabbar").classList.add("hidden");
  $("#fab").classList.add("hidden");
  view.innerHTML = `<div class="center"><div class="login"><img src="/icons/icon.svg" width="84" height="84" alt=""><h1>Fast fertig!</h1>
    <p>In Netlify fehlt noch die Umgebungsvariable <b>FAMILY_CODE</b>. Lege sie unter <i>Site configuration → Environment variables</i> an und deploye neu.</p></div></div>`;
}

async function start() {
  $("#tabbar").classList.remove("hidden");
  $("#fab").classList.remove("hidden");
  if (S.settings) render();
  await loadData();
  if (!S.settings) return;
  if (!S.settings.setupDone) { toast("Willkommen! Richte kurz eure Familie ein."); return openSettings(); }
  if (!S.me || !member(S.me)) pickMe();
}

async function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  try {
    S.config = await (await fetch("/api/config")).json();
    ls.set("brain.config", S.config);
  } catch {
    S.config = ls.get("brain.config", { configured: true, push: false });
  }
  if (!S.config.configured) return showNotConfigured();
  if (!S.code) return showLogin();
  start();
}

// Änderungen der anderen regelmäßig abholen
setInterval(() => { if (S.code && document.visibilityState === "visible") loadData({ quiet: true }); }, 30000);
document.addEventListener("visibilitychange", () => { if (S.code && document.visibilityState === "visible") loadData({ quiet: true }); });
window.addEventListener("online", () => S.code && loadData({ quiet: true }));
window.addEventListener("offline", () => setSync("off"));

boot();
