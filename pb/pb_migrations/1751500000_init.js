/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const ownerRules = {
      listRule: "user = @request.auth.id",
      viewRule: "user = @request.auth.id",
      createRule: '@request.auth.id != "" && user = @request.auth.id',
      updateRule: "user = @request.auth.id",
      deleteRule: "user = @request.auth.id",
    };

    const habits = new Collection({
      name: "habits",
      type: "base",
      ...ownerRules,
      fields: [
        { name: "user", type: "relation", required: true, collectionId: "_pb_users_auth_", cascadeDelete: true, maxSelect: 1 },
        { name: "name", type: "text", required: true, max: 100 },
        { name: "color", type: "text", required: true, max: 9 },
        { name: "unit", type: "text", max: 20 },
        { name: "daily_goal", type: "number", required: true, min: 0.1 },
        { name: "weekly_target", type: "number", required: true, min: 1, max: 7, onlyInt: true },
        { name: "archived", type: "bool" },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    });
    app.save(habits);

    const entries = new Collection({
      name: "entries",
      type: "base",
      ...ownerRules,
      indexes: ["CREATE UNIQUE INDEX idx_entries_habit_date ON entries (habit, date)"],
      fields: [
        { name: "user", type: "relation", required: true, collectionId: "_pb_users_auth_", cascadeDelete: true, maxSelect: 1 },
        { name: "habit", type: "relation", required: true, collectionId: habits.id, cascadeDelete: true, maxSelect: 1 },
        { name: "date", type: "text", required: true, pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        { name: "count", type: "number", min: 0 },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    });
    app.save(entries);
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("entries"));
    app.delete(app.findCollectionByNameOrId("habits"));
  },
);
