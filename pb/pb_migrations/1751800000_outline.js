/// <reference path="../pb_data/types.d.ts" />
// Optional secondary color for the weekly super-block outline.
// Empty = use the habit's base color.
migrate(
  (app) => {
    const habits = app.findCollectionByNameOrId("habits");
    habits.fields.add(new TextField({ name: "outline_color", max: 9 }));
    app.save(habits);
  },
  (app) => {
    const habits = app.findCollectionByNameOrId("habits");
    habits.fields.removeByName("outline_color");
    app.save(habits);
  },
);
