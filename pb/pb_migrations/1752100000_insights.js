/// <reference path="../pb_data/types.d.ts" />
// AI/analysis-generated insights, pushed via the token-authenticated hook
// route and rendered on the Life tab. Created server-side only (createRule
// null); users can read and dismiss (delete) their own.
migrate(
  (app) => {
    const insights = new Collection({
      name: "insights",
      type: "base",
      listRule: "user = @request.auth.id",
      viewRule: "user = @request.auth.id",
      createRule: null,
      updateRule: null,
      deleteRule: "user = @request.auth.id",
      fields: [
        { name: "user", type: "relation", required: true, collectionId: "_pb_users_auth_", cascadeDelete: true, maxSelect: 1 },
        { name: "text", type: "text", required: true, max: 300 },
        { name: "tag", type: "select", values: ["correlation", "trend", "record", "wrapped", "fun"], maxSelect: 1 },
        { name: "r", type: "number" },
        { name: "pinned", type: "bool" },
        { name: "created", type: "autodate", onCreate: true },
      ],
    });
    app.save(insights);
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("insights"));
  },
);
