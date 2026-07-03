/// <reference path="../pb_data/types.d.ts" />
// Counters: goalless trackers ("beers drank"). Legacy rows with empty kind
// are treated as "habit" by the app.
migrate(
  (app) => {
    const habits = app.findCollectionByNameOrId("habits");
    habits.fields.add(new SelectField({ name: "kind", values: ["habit", "counter"], maxSelect: 1 }));
    app.save(habits);
  },
  (app) => {
    const habits = app.findCollectionByNameOrId("habits");
    habits.fields.removeByName("kind");
    app.save(habits);
  },
);
