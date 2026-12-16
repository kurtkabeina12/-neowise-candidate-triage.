//test.js
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const port = 3100 + Math.floor(Math.random() * 1000);
const baseUrl = `http://127.0.0.1:${port}`;
let server;

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      await fetch(baseUrl);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error("Server did not start");
}

test("triage API validates input and falls back safely on model failures", async (t) => {
  server = spawn(process.execPath, ["server.mjs"], {
    cwd: dirname(fileURLToPath(import.meta.url)),
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore",
  });
  t.after(() => server.kill());
  await waitForServer();

  const post = (body, raw = false) => fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ? body : JSON.stringify(body),
  });

  const invalid = await post({ text: "   " });
  assert.equal(invalid.status, 400);
  assert.deepEqual(await invalid.json(), { status: "invalid_input" });

  const brokenJson = await post("{", true);
  assert.equal(brokenJson.status, 400);
  assert.deepEqual(await brokenJson.json(), { status: "invalid_input" });

  for (const marker of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    const response = await post({ text: `Проверьте заявку ${marker}` });
    assert.equal(response.status, 200, marker);
    assert.deepEqual(await response.json(), {
      status: "manual_review",
      topic: null,
      draft: null,
    }, marker);
  }

  const success = await post({ text: "Где моя доставка?" });
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), {
    status: "ready",
    topic: "delivery",
    draft: "Спасибо за обращение. Уточним детали заявки.",
  });
});