import { test } from "node:test";
import assert from "node:assert/strict";
import { isLocalUrl, resolveProvider, buildRequest, streamChat, complete, listModels } from "../extension/lib/providers.js";
import { withDefaults } from "../extension/lib/settings.js";

test("isLocalUrl recognises device and private-network addresses", () => {
  for (const u of ["http://localhost:11434/v1", "http://127.0.0.1:1234", "http://[::1]:8080", "http://192.168.1.20:8080", "http://10.0.0.5", "http://172.20.1.1", "http://box.local:8080"]) {
    assert.equal(isLocalUrl(u), true, u);
  }
  for (const u of ["https://api.openai.com/v1", "http://172.32.0.1", "http://8.8.8.8", "not a url"]) {
    assert.equal(isLocalUrl(u), false, u);
  }
});

test("resolveProvider picks the provider for the active mode and classifies custom servers", () => {
  const local = resolveProvider(withDefaults({}));
  assert.equal(local.id, "ollama");
  assert.equal(local.kind, "local");

  const cloud = resolveProvider(withDefaults({ mode: "cloud", cloudProvider: "openai", providers: { openai: { apiKey: "sk-1", model: "m" } } }));
  assert.equal(cloud.kind, "cloud");
  assert.equal(cloud.apiKey, "sk-1");

  const remoteCustom = resolveProvider(withDefaults({ localProvider: "custom", providers: { custom: { baseUrl: "https://llm.example.com/v1/" } } }));
  assert.equal(remoteCustom.kind, "cloud");
  assert.equal(remoteCustom.baseUrl, "https://llm.example.com/v1");

  const remoteOllama = resolveProvider(withDefaults({ providers: { ollama: { baseUrl: "https://ollama.example.com/v1" } } }));
  assert.equal(remoteOllama.kind, "cloud");
});

test("buildRequest splits system prompts out for Anthropic", () => {
  const p = resolveProvider(withDefaults({ mode: "cloud", cloudProvider: "anthropic", providers: { anthropic: { apiKey: "k" } } }));
  const { url, init } = buildRequest(p, [
    { role: "system", content: "be nice" },
    { role: "user", content: "hi" },
  ]);
  const body = JSON.parse(init.body);
  assert.equal(url, "https://api.anthropic.com/v1/messages");
  assert.equal(body.system, "be nice");
  assert.deepEqual(body.messages, [{ role: "user", content: "hi" }]);
  assert.equal(init.headers["x-api-key"], "k");
});

test("buildRequest includes temperature only when asked", () => {
  const p = resolveProvider(withDefaults({}));
  const withTemp = JSON.parse(buildRequest(p, [{ role: "user", content: "hi" }], { temperature: 0.1 }).init.body);
  const without = JSON.parse(buildRequest(p, [{ role: "user", content: "hi" }]).init.body);
  assert.equal(withTemp.temperature, 0.1);
  assert.equal("temperature" in without, false);
});

test("buildRequest refuses to send without a model", () => {
  const p = resolveProvider(withDefaults({ localProvider: "lmstudio" }));
  assert.throws(() => buildRequest(p, []), /Pick a model/);
});

function sseResponse(lines) {
  const enc = new TextEncoder();
  const body = new ReadableStream({
    start(c) {
      // Split mid-line to exercise buffering.
      const all = lines.join("\n") + "\n";
      c.enqueue(enc.encode(all.slice(0, 17)));
      c.enqueue(enc.encode(all.slice(17)));
      c.close();
    },
  });
  return new Response(body, { status: 200 });
}

test("streamChat parses OpenAI-style SSE", async () => {
  const p = resolveProvider(withDefaults({}));
  const fetchImpl = async () =>
    sseResponse([
      `data: ${JSON.stringify({ choices: [{ delta: { content: "Hel" } }] })}`,
      "",
      `data: ${JSON.stringify({ choices: [{ delta: { content: "lo" } }] })}`,
      "data: [DONE]",
    ]);
  let text = "";
  for await (const t of streamChat(p, [{ role: "user", content: "x" }], { fetchImpl })) text += t;
  assert.equal(text, "Hello");
});

test("streamChat parses Anthropic SSE", async () => {
  const p = resolveProvider(withDefaults({ mode: "cloud", cloudProvider: "anthropic" }));
  const fetchImpl = async () =>
    sseResponse([
      "event: content_block_delta",
      `data: ${JSON.stringify({ type: "content_block_delta", delta: { text: "Hi" } })}`,
      `data: ${JSON.stringify({ type: "message_stop" })}`,
    ]);
  let text = "";
  for await (const t of streamChat(p, [{ role: "user", content: "x" }], { fetchImpl })) text += t;
  assert.equal(text, "Hi");
});

test("errors explain what went wrong", async () => {
  const p = resolveProvider(withDefaults({}));
  await assert.rejects(complete(p, [], { fetchImpl: async () => { throw new TypeError("NetworkError"); } }), /Is it running at http:\/\/localhost:11434\/v1/);
  const cloud = resolveProvider(withDefaults({ mode: "cloud", cloudProvider: "openai" }));
  await assert.rejects(complete(cloud, [], { fetchImpl: async () => new Response("{}", { status: 401 }) }), /rejected the credentials/);
});

test("listModels reads OpenAI and Gemini style lists", async () => {
  const p = resolveProvider(withDefaults({}));
  const models = await listModels(p, {
    fetchImpl: async () => Response.json({ data: [{ id: "qwen" }, { id: "models/gemma" }] }),
  });
  assert.deepEqual(models, ["gemma", "qwen"]);
});
