/// <reference path="../pb_data/types.d.ts" />

// Push endpoint for automations (iOS Shortcuts, Tasker/MacroDroid, cron scripts):
//
//   POST /api/habitgrid/ingest
//   Header: X-Ingest-Token: <your token from the Stats page>
//   Body:   { "habit": "Steps", "count": 8432, "date": "2026-07-03" }
//
// `date` is optional (defaults to today, UTC — automations should send it
// explicitly to avoid timezone surprises). Never overwrites a manually logged
// day unless `"overwrite": true` is included.
routerAdd("POST", "/api/habitgrid/ingest", (e) => {
  const body = e.requestInfo().body || {};
  const token = e.request.header.get("X-Ingest-Token") || String(body.token || "");
  if (token.length < 16) {
    return e.json(401, { error: "missing or malformed token" });
  }

  let user;
  try {
    user = e.app.findFirstRecordByFilter("users", "ingest_token = {:t}", { t: token });
  } catch (_) {
    return e.json(401, { error: "invalid token" });
  }

  const name = String(body.habit || "");
  const count = Number(body.count);
  if (!name || !isFinite(count) || count < 0) {
    return e.json(400, { error: "'habit' (name) and non-negative 'count' are required" });
  }

  let habit;
  try {
    habit = e.app.findFirstRecordByFilter(
      "habits",
      "user = {:u} && name = {:n} && archived = false",
      { u: user.id, n: name },
    );
  } catch (_) {
    return e.json(404, { error: "no active habit named '" + name + "'" });
  }

  const date = String(body.date || new Date().toISOString().slice(0, 10));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return e.json(400, { error: "'date' must be YYYY-MM-DD" });
  }

  let entry = null;
  try {
    entry = e.app.findFirstRecordByFilter("entries", "habit = {:h} && date = {:d}", {
      h: habit.id,
      d: date,
    });
  } catch (_) {
    // not found — will create
  }

  // Protect anything not written by the API itself: "manual", "import", and
  // legacy rows with an empty source (pre-dating the field) are all user data.
  if (entry && entry.getString("source") !== "api" && body.overwrite !== true) {
    return e.json(200, { ok: false, skipped: "user-entered value exists for " + date });
  }

  if (!entry) {
    const collection = e.app.findCollectionByNameOrId("entries");
    entry = new Record(collection);
    entry.set("user", user.id);
    entry.set("habit", habit.id);
    entry.set("date", date);
  }
  entry.set("count", count);
  entry.set("source", "api");
  e.app.save(entry);

  return e.json(200, { ok: true, habit: name, date: date, count: count });
});

// Bulk variant for imports and analysis pipelines:
//
//   POST /api/habitgrid/ingest-batch
//   Header: X-Ingest-Token: <token>
//   Body: { "entries": [ { "habit": "Steps", "count": 8432, "date": "2026-07-01" }, ... ] }
//
// Same protection rules as the single endpoint (per-item or top-level
// "overwrite": true to replace user-entered days). Max 5000 per request.
// Only problem items are echoed back in "results".
routerAdd("POST", "/api/habitgrid/ingest-batch", (e) => {
  const body = e.requestInfo().body || {};
  const token = e.request.header.get("X-Ingest-Token") || String(body.token || "");
  if (token.length < 16) return e.json(401, { error: "missing or malformed token" });

  let user;
  try {
    user = e.app.findFirstRecordByFilter("users", "ingest_token = {:t}", { t: token });
  } catch (_) {
    return e.json(401, { error: "invalid token" });
  }

  const items = body.entries;
  if (!Array.isArray(items) || items.length === 0) {
    return e.json(400, { error: "'entries' must be a non-empty array" });
  }
  if (items.length > 5000) return e.json(400, { error: "max 5000 entries per request" });

  const habitCache = {};
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;
  const results = [];

  for (const item of items) {
    const name = String((item && item.habit) || "");
    const count = Number(item && item.count);
    const date = String((item && item.date) || "");
    if (!name || !isFinite(count) || count < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      failed++;
      results.push({ habit: name, date: date, error: "invalid habit/count/date" });
      continue;
    }

    let habit = habitCache[name];
    if (habit === undefined) {
      try {
        habit = e.app.findFirstRecordByFilter(
          "habits",
          "user = {:u} && name = {:n} && archived = false",
          { u: user.id, n: name },
        );
      } catch (_) {
        habit = null;
      }
      habitCache[name] = habit;
    }
    if (!habit) {
      failed++;
      results.push({ habit: name, date: date, error: "no active habit with that name" });
      continue;
    }

    let entry = null;
    try {
      entry = e.app.findFirstRecordByFilter("entries", "habit = {:h} && date = {:d}", {
        h: habit.id,
        d: date,
      });
    } catch (_) {
      // not found — will create
    }

    if (entry && entry.getString("source") !== "api" && item.overwrite !== true && body.overwrite !== true) {
      skipped++;
      results.push({ habit: name, date: date, skipped: "user-entered value exists" });
      continue;
    }

    if (!entry) {
      const collection = e.app.findCollectionByNameOrId("entries");
      entry = new Record(collection);
      entry.set("user", user.id);
      entry.set("habit", habit.id);
      entry.set("date", date);
      created++;
    } else {
      updated++;
    }
    entry.set("count", count);
    entry.set("source", "api");
    e.app.save(entry);
  }

  return e.json(200, { ok: true, created: created, updated: updated, skipped: skipped, failed: failed, results: results });
});

// Full data export for analysis tools (R, pandas, Tableau, the MCP server):
//
//   GET /api/habitgrid/export?format=json|csv
//   Header: X-Ingest-Token: <token>   (or ?token=... for tools that can't set headers)
routerAdd("GET", "/api/habitgrid/export", (e) => {
  const q = e.requestInfo().query || {};
  const token = e.request.header.get("X-Ingest-Token") || String(q.token || "");
  if (token.length < 16) return e.json(401, { error: "missing or malformed token" });
  let user;
  try {
    user = e.app.findFirstRecordByFilter("users", "ingest_token = {:t}", { t: token });
  } catch (_) {
    return e.json(401, { error: "invalid token" });
  }

  const habits = e.app.findRecordsByFilter("habits", "user = {:u}", "created", 0, 0, { u: user.id });
  const entries = e.app.findRecordsByFilter("entries", "user = {:u}", "date", 0, 0, { u: user.id });
  const habitById = {};
  for (const h of habits) habitById[h.id] = h;

  if (String(q.format || "json") === "csv") {
    const esc = (v) => {
      const s = String(v == null ? "" : v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = ["habit,kind,unit,daily_goal,weekly_target,date,count,source"];
    for (const en of entries) {
      const h = habitById[en.getString("habit")];
      if (!h) continue;
      lines.push(
        [
          esc(h.getString("name")),
          esc(h.getString("kind") || "habit"),
          esc(h.getString("unit")),
          h.getFloat("daily_goal"),
          h.getFloat("weekly_target"),
          en.getString("date"),
          en.getFloat("count"),
          esc(en.getString("source") || "manual"),
        ].join(","),
      );
    }
    return e.string(200, lines.join("\n"));
  }

  return e.json(200, {
    habits: habits.map((h) => ({
      id: h.id,
      name: h.getString("name"),
      kind: h.getString("kind") || "habit",
      unit: h.getString("unit"),
      color: h.getString("color"),
      daily_goal: h.getFloat("daily_goal"),
      weekly_target: h.getFloat("weekly_target"),
      baseline: h.getFloat("baseline"),
      fun_factor: h.getFloat("fun_factor"),
      fun_label: h.getString("fun_label"),
      archived: h.getBool("archived"),
    })),
    entries: entries.map((en) => ({
      habit: en.getString("habit"),
      date: en.getString("date"),
      count: en.getFloat("count"),
      source: en.getString("source") || "manual",
    })),
  });
});

// Log-event metadata export (time-of-day / device / location analysis):
//
//   GET /api/habitgrid/events
routerAdd("GET", "/api/habitgrid/events", (e) => {
  const q = e.requestInfo().query || {};
  const token = e.request.header.get("X-Ingest-Token") || String(q.token || "");
  if (token.length < 16) return e.json(401, { error: "missing or malformed token" });
  let user;
  try {
    user = e.app.findFirstRecordByFilter("users", "ingest_token = {:t}", { t: token });
  } catch (_) {
    return e.json(401, { error: "invalid token" });
  }
  const events = e.app.findRecordsByFilter("log_events", "user = {:u}", "ts", 0, 0, { u: user.id });
  return e.json(200, {
    events: events.map((ev) => ({
      habit: ev.getString("habit"),
      date: ev.getString("date"),
      delta: ev.getFloat("delta"),
      count_after: ev.getFloat("count_after"),
      ts: ev.getString("ts"),
      tz: ev.getString("tz"),
      device: ev.getString("device"),
      standalone: ev.getBool("standalone"),
      online: ev.getBool("online"),
      lat: ev.getFloat("lat"),
      lon: ev.getFloat("lon"),
      source: ev.getString("source") || "manual",
    })),
  });
});

// Push an analysis-generated insight to the Life tab:
//
//   POST /api/habitgrid/insight
//   Body: { "text": "...", "tag": "correlation|trend|record|wrapped|fun", "r": 0.62 }
routerAdd("POST", "/api/habitgrid/insight", (e) => {
  const body = e.requestInfo().body || {};
  const token = e.request.header.get("X-Ingest-Token") || String(body.token || "");
  if (token.length < 16) return e.json(401, { error: "missing or malformed token" });
  let user;
  try {
    user = e.app.findFirstRecordByFilter("users", "ingest_token = {:t}", { t: token });
  } catch (_) {
    return e.json(401, { error: "invalid token" });
  }
  const text = String(body.text || "").trim();
  if (!text || text.length > 300) return e.json(400, { error: "'text' required (max 300 chars)" });
  const tags = ["correlation", "trend", "record", "wrapped", "fun"];
  const tag = tags.includes(body.tag) ? body.tag : "fun";

  const collection = e.app.findCollectionByNameOrId("insights");
  const rec = new Record(collection);
  rec.set("user", user.id);
  rec.set("text", text);
  rec.set("tag", tag);
  if (isFinite(Number(body.r))) rec.set("r", Number(body.r));
  e.app.save(rec);
  return e.json(200, { ok: true, id: rec.id });
});
