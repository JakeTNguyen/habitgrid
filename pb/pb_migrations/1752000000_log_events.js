/// <reference path="../pb_data/types.d.ts" />
// Per-tap log events with metadata (time-of-day, timezone, device, network
// state, opt-in coarse location). The entries collection stays the daily
// source of truth for the graphs; log_events is the analysis layer.
// Immutable once written (no update rule); users can delete their own.
migrate(
  (app) => {
    const habits = app.findCollectionByNameOrId("habits");
    const events = new Collection({
      name: "log_events",
      type: "base",
      listRule: "user = @request.auth.id",
      viewRule: "user = @request.auth.id",
      createRule: '@request.auth.id != "" && user = @request.auth.id',
      updateRule: null,
      deleteRule: "user = @request.auth.id",
      indexes: ["CREATE INDEX idx_log_events_user_ts ON log_events (user, ts)"],
      fields: [
        { name: "user", type: "relation", required: true, collectionId: "_pb_users_auth_", cascadeDelete: true, maxSelect: 1 },
        { name: "habit", type: "relation", required: true, collectionId: habits.id, cascadeDelete: true, maxSelect: 1 },
        { name: "date", type: "text", required: true, pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        { name: "delta", type: "number" }, // change applied by this log (+1, -1, +8000…)
        { name: "count_after", type: "number", min: 0 },
        { name: "ts", type: "text", required: true, max: 40 }, // client local time with offset
        { name: "tz", type: "text", max: 60 },
        { name: "device", type: "text", max: 120 }, // e.g. "Windows · Chrome · PWA"
        { name: "ua", type: "text", max: 400 },
        { name: "standalone", type: "bool" },
        { name: "online", type: "bool" },
        { name: "lat", type: "number" }, // rounded ~1km; only when opted in
        { name: "lon", type: "number" },
        { name: "source", type: "select", values: ["manual", "api", "import"], maxSelect: 1 },
        { name: "created", type: "autodate", onCreate: true },
      ],
    });
    app.save(events);
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("log_events"));
  },
);
