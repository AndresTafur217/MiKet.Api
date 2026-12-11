import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../src/app.js";

test("expone salud del API y respuestas JSON para rutas inexistentes", async (t) => {
  const server = createApp().listen(0);
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok", service: "miket-api" });

  const missingRoute = await fetch(`${baseUrl}/api/v1/not-found`);
  assert.equal(missingRoute.status, 404);
  assert.deepEqual(await missingRoute.json(), { error: "Ruta no encontrada." });
});
