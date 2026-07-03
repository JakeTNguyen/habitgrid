/// <reference path="../pb_data/types.d.ts" />
// Per-user colors for the Overall grid (empty = defaults).
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new TextField({ name: "overall_color", max: 9 }));
    users.fields.add(new TextField({ name: "overall_outline_color", max: 9 }));
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("overall_color");
    users.fields.removeByName("overall_outline_color");
    app.save(users);
  },
);
