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

// Bring-your-own-model insight generation. The logged-in user configures an
// OpenAI-compatible endpoint (Ollama, LM Studio, vLLM, ...) on the Stats tab;
// this route builds a stat pack, asks the model for insights, and writes them
// to the insights collection (rendered on the Life tab).
//
//   POST /api/habitgrid/analyze      (regular user auth)
routerAdd("POST", "/api/habitgrid/analyze", (e) => {
  if (!e.auth) return e.json(401, { error: "login required" });
  const user = e.auth;
  const aiUrl = String(user.getString("ai_url") || "").replace(/\/+$/, "");
  const aiModel = String(user.getString("ai_model") || "");
  const aiKey = String(user.getString("ai_key") || "");
  if (!aiUrl || !aiModel) {
    return e.json(400, { error: "configure your model first (URL + model name on the Stats tab)" });
  }

  // ---- build the stat pack ----
  const habits = e.app.findRecordsByFilter("habits", "user = {:u} && archived = false", "created", 0, 0, { u: user.id });
  const entries = e.app.findRecordsByFilter("entries", "user = {:u}", "date", 0, 0, { u: user.id });
  const series = {}; // habit id -> { name, kind, unit, goal, map: {date: count} }
  for (const h of habits) {
    series[h.id] = {
      name: h.getString("name"),
      kind: h.getString("kind") || "habit",
      unit: h.getString("unit"),
      goal: h.getFloat("daily_goal"),
      map: {},
    };
  }
  for (const en of entries) {
    const s = series[en.getString("habit")];
    const c = en.getFloat("count");
    if (s && c > 0) s.map[en.getString("date")] = c;
  }

  const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const packHabits = [];
  for (const id in series) {
    const s = series[id];
    const dates = Object.keys(s.map).sort();
    if (dates.length === 0) continue;
    let total = 0;
    let best = { date: null, count: 0 };
    const wdSum = [0, 0, 0, 0, 0, 0, 0];
    const wdN = [0, 0, 0, 0, 0, 0, 0];
    for (const d of dates) {
      const c = s.map[d];
      total += c;
      if (c > best.count) best = { date: d, count: c };
      const dow = (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7;
      wdSum[dow] += c;
      wdN[dow]++;
    }
    const wdAvg = {};
    for (let i = 0; i < 7; i++) wdAvg[WD[i]] = wdN[i] ? Math.round((wdSum[i] / wdN[i]) * 100) / 100 : 0;
    packHabits.push({
      name: s.name,
      kind: s.kind,
      unit: s.unit,
      daily_goal: s.goal,
      days_logged: dates.length,
      since: dates[0],
      total: total,
      best_day: best,
      weekday_avgs: wdAvg,
    });
  }

  // pairwise same-day pearson (unlogged days = 0) over the shared span
  const ids = Object.keys(series).filter((id) => Object.keys(series[id].map).length >= 5);
  const cors = [];
  for (let a = 0; a < ids.length; a++) {
    for (let b = a + 1; b < ids.length; b++) {
      const A = series[ids[a]];
      const B = series[ids[b]];
      const dA = Object.keys(A.map).sort();
      const dB = Object.keys(B.map).sort();
      const start = dA[0] > dB[0] ? dA[0] : dB[0];
      const xs = [];
      const ys = [];
      const startT = new Date(start + "T12:00:00Z").getTime();
      const now = Date.now();
      for (let t = startT; t <= now; t += 86400000) {
        const k = new Date(t).toISOString().slice(0, 10);
        xs.push(A.map[k] || 0);
        ys.push(B.map[k] || 0);
      }
      if (xs.length < 14) continue;
      const n = xs.length;
      let mx = 0;
      let my = 0;
      for (let i = 0; i < n; i++) {
        mx += xs[i];
        my += ys[i];
      }
      mx /= n;
      my /= n;
      let cov = 0;
      let vx = 0;
      let vy = 0;
      for (let i = 0; i < n; i++) {
        cov += (xs[i] - mx) * (ys[i] - my);
        vx += (xs[i] - mx) * (xs[i] - mx);
        vy += (ys[i] - my) * (ys[i] - my);
      }
      if (!vx || !vy) continue;
      const r = cov / Math.sqrt(vx * vy);
      if (Math.abs(r) < 0.3) continue;
      cors.push({ a: A.name, b: B.name, r: Math.round(r * 100) / 100, days: n });
    }
  }

  // time-of-day + devices from log events
  const events = e.app.findRecordsByFilter("log_events", "user = {:u} && delta > 0", "ts", 0, 0, { u: user.id });
  const hours = [];
  for (let i = 0; i < 24; i++) hours.push(0);
  const devices = {};
  for (const ev of events) {
    const h = parseInt(ev.getString("ts").slice(11, 13), 10);
    if (!isNaN(h)) hours[h]++;
    const d = ev.getString("device") || "Unknown";
    devices[d] = (devices[d] || 0) + 1;
  }
  let peak = 0;
  for (let i = 0; i < 24; i++) if (hours[i] > hours[peak]) peak = i;

  const pack = {
    today: new Date().toISOString().slice(0, 10),
    habits: packHabits,
    correlations: cors,
    peak_logging_hour: events.length ? peak + ":00" : null,
    devices: devices,
  };

  // ---- call the user's model ----
  const headers = { "Content-Type": "application/json" };
  if (aiKey) headers["Authorization"] = "Bearer " + aiKey;
  let res;
  try {
    res = $http.send({
      url: aiUrl + "/chat/completions",
      method: "POST",
      headers: headers,
      timeout: 120,
      body: JSON.stringify({
        model: aiModel,
        temperature: 0.8,
        messages: [
          {
            role: "system",
            content:
              'You are HabitGrid\'s insight engine. Given a JSON stat pack about the user\'s habits, reply with ONLY a JSON array of 3 to 6 insight objects, no prose, no code fences. Each object: {"text": string (max 220 chars, playful, specific, addressed to "you", Spotify-Wrapped energy), "tag": one of "correlation"|"trend"|"record"|"wrapped"|"fun", "r": number (only for correlation insights)}.',
          },
          { role: "user", content: JSON.stringify(pack) },
        ],
      }),
    });
  } catch (err) {
    return e.json(502, { error: "could not reach the model: " + err });
  }
  if (res.statusCode < 200 || res.statusCode >= 300) {
    return e.json(502, { error: "model endpoint returned " + res.statusCode });
  }

  let content = "";
  try {
    content = res.json.choices[0].message.content || "";
  } catch (_) {
    return e.json(502, { error: "unexpected response shape from model endpoint" });
  }
  content = content.replace(/```json|```/g, "").trim();
  const startIdx = content.indexOf("[");
  const endIdx = content.lastIndexOf("]");
  if (startIdx < 0 || endIdx <= startIdx) {
    return e.json(502, { error: "model did not return a JSON array", raw: content.slice(0, 200) });
  }
  let items;
  try {
    items = JSON.parse(content.slice(startIdx, endIdx + 1));
  } catch (_) {
    return e.json(502, { error: "model returned invalid JSON", raw: content.slice(0, 200) });
  }

  const tags = ["correlation", "trend", "record", "wrapped", "fun"];
  const collection = e.app.findCollectionByNameOrId("insights");
  const created = [];
  for (const item of items.slice(0, 6)) {
    const text = String((item && item.text) || "").trim().slice(0, 300);
    if (!text) continue;
    const rec = new Record(collection);
    rec.set("user", user.id);
    rec.set("text", text);
    rec.set("tag", tags.includes(item.tag) ? item.tag : "fun");
    if (isFinite(Number(item.r))) rec.set("r", Number(item.r));
    e.app.save(rec);
    created.push(text);
  }
  return e.json(200, { ok: true, created: created.length, insights: created });
});
