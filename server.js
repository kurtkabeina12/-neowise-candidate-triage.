//server.js
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));
const ALLOWED_TOPICS = new Set(["delivery", "pricing", "other"]);
const MODEL_TIMEOUT_MS = 300;

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1_000_000) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function manualReview(response) {
  return json(response, 200, {
    status: "manual_review",
    topic: null,
    draft: null,
  });
}

async function handleTriage(request, response) {
  let body;
  try {
    body = await readBody(request);
  } catch {
    return json(response, 400, { status: "invalid_input" });
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    typeof body.text !== "string" ||
    body.text.trim().length === 0
  ) {
    return json(response, 400, { status: "invalid_input" });
  }

  const controller = new AbortController();
  let timeout;
  try {
    const modelOutput = await Promise.race([
      classify(body.text, { signal: controller.signal }),
      new Promise((_, reject) => {
        timeout = setTimeout(() => {
          controller.abort();
          reject(new Error("Model request timed out"));
        }, MODEL_TIMEOUT_MS);
      }),
    ]);

    let result;
    try {
      result = JSON.parse(modelOutput);
    } catch {
      return manualReview(response);
    }

    if (
      !result ||
      typeof result !== "object" ||
      !ALLOWED_TOPICS.has(result.topic) ||
      typeof result.draft !== "string" ||
      result.draft.trim().length === 0
    ) {
      return manualReview(response);
    }

    return json(response, 200, {
      status: "ready",
      topic: result.topic,
      draft: result.draft.trim(),
    });
  } catch {
    return manualReview(response);
  } finally {
    clearTimeout(timeout);
  }
}

const server = createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }
  if (request.method !== "POST" || request.url !== "/api/triage") {
    return json(response, 404, { status: "not_found" });
  }
  await handleTriage(request, response);
});

server.listen(Number(process.env.PORT || 3000), "127.0.0.1");
