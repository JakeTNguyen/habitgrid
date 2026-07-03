/// <reference path="../pb_data/types.d.ts" />
// Stats groundwork: lifetime baselines, fun equivalences, entry provenance,
// and a per-user token for the automation ingest endpoint (pb_hooks).
migrate(
  (app) => {
    const habits = app.findCollectionByNameOrId("habits");
    habits.fields.add(new NumberField({ name: "baseline", min: 0 })); // total before tracking started
    habits.fields.add(new NumberField({ name: "fun_factor", min: 0 })); // units per 1 equivalent
    habits.fields.add(new TextField({ name: "fun_label", max: 60 })); // e.g. "laps around the Earth"
    app.save(habits);

    const entries = app.findCollectionByNameOrId("entries");
    entries.fields.add(new SelectField({ name: "source", values: ["manual", "api", "import"], maxSelect: 1 }));
    app.save(entries);

    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new TextField({ name: "ingest_token", max: 64 }));
    app.save(users);
  },
  (app) => {
    const habits = app.findCollectionByNameOrId("habits");
    habits.fields.removeByName("baseline");
    habits.fields.removeByName("fun_factor");
    habits.fields.removeByName("fun_label");
    app.save(habits);

    const entries = app.findCollectionByNameOrId("entries");
    entries.fields.removeByName("source");
    app.save(entries);

    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("ingest_token");
    app.save(users);
  },
);
