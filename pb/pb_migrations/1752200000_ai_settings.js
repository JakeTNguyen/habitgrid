/// <reference path="../pb_data/types.d.ts" />
// Bring-your-own-model settings: any OpenAI-compatible endpoint
// (Ollama, LM Studio, vLLM, OpenRouter, ...). Key optional (Ollama has none).
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new TextField({ name: "ai_url", max: 200 })); // e.g. http://127.0.0.1:11434/v1
    users.fields.add(new TextField({ name: "ai_model", max: 100 })); // e.g. llama3.1
    users.fields.add(new TextField({ name: "ai_key", max: 200 }));
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("ai_url");
    users.fields.removeByName("ai_model");
    users.fields.removeByName("ai_key");
    app.save(users);
  },
);
