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
