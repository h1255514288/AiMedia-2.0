"use strict";
// Only local HTTP mocks are used. No external image or text model is contacted.
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const { createMediaClient, mediaUrl, normalizeMediaSettings } = require("../electron/media-client.cjs");
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lF8AAAAASUVORK5CYII=";
const calls = [];
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "aimedia-media-check-"));
const originalLoad = Module._load;
Module._load = function(name, ...args) {
  if (name === "electron") return {
    app: { getPath: () => temp },
    safeStorage: {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => "test-encrypted",
      encryptString: (value) => Buffer.from("encrypted:" + Buffer.from(value).toString("base64")),
      decryptString: (value) => Buffer.from(value.toString().slice(10), "base64").toString(),
    },
  };
  return originalLoad.call(this, name, ...args);
};
const config = require("../electron/ai-config.cjs");
Module._load = originalLoad;
const server = http.createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  calls.push({ url: request.url, auth: request.headers.authorization, type: request.headers["content-type"], raw });
  response.setHeader("Content-Type", "application/json");
  const pathname = request.url;
  if (pathname === "/bad-key") { response.writeHead(401); response.end(JSON.stringify({ error: { message: "bad key media-generate-secret" } })); return; }
  if (pathname === "/invalid-json") { response.end("not JSON"); return; }
  if (pathname === "/empty") { response.end(JSON.stringify({ data: [] })); return; }
  if (pathname === "/slow") return;
  if (pathname === "/v1/chat/completions") { response.end(JSON.stringify({ choices: [{ message: { content: "这是一张用于测试的示例图片。" } }] })); return; }
  if (pathname === "/custom-text") { response.end(JSON.stringify({ analysis: "自定义图文分析" })); return; }
  if (pathname === "/custom-images") { response.end(JSON.stringify({ images: [{ url: "https://images.example.test/sample.png", caption: "自定义图片说明" }, png] })); return; }
  response.end(JSON.stringify({ data: [{ b64_json: png.split(",")[1], revised_prompt: "mock image result" }] }));
});

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const defaults = { provider: "openai", baseUrl: base, model: "image-mock", auth: "bearer", timeout: 10 };
  const payload = (operation, extra = {}) => ({ requestId: "offline-" + operation, operation, prompt: "离线图片处理要求", size: "1024x1536", confirmed: true, ...extra });
  const client = createMediaClient();
  assert.equal(mediaUrl(defaults, "generate"), base + "/v1/images/generations");
  assert.equal(mediaUrl({ ...defaults, baseUrl: base + "/v1" }, "edit"), base + "/v1/images/edits");
  assert.equal(mediaUrl({ ...defaults, baseUrl: base + "/v1/chat/completions" }, "analyze"), base + "/v1/chat/completions");
  assert.equal(mediaUrl({ ...defaults, provider: "custom", baseUrl: base + "/custom-images" }, "generate"), base + "/custom-images");

  config.saveConfig({ baseUrl: base + "/text", apiPath: "", model: "text-mock", apiKey: "text-only-secret" });
  assert(!config.mediaPublicConfig().operations.generate.configured, "Text credentials must not silently configure media");
  for (const operation of ["generate", "edit", "analyze"]) {
    config.saveMediaConfig({ ...defaults, operation, model: `${operation}-model`, apiKey: `media-${operation}-secret` });
    const runtime = config.mediaRuntimeConfig(operation);
    assert.equal(runtime.apiKey, `media-${operation}-secret`);
    assert.equal(runtime.settings.model, `${operation}-model`);
  }
  const publicInfo = config.mediaPublicConfig();
  assert(publicInfo.operations.generate.hasApiKey && publicInfo.operations.analyze.configured);
  assert(!JSON.stringify(publicInfo).includes("secret"), "No media key may be returned to the renderer");
  assert.equal(config.runtimeConfig().AI_API_KEY, "text-only-secret");
  const stored = fs.readFileSync(path.join(temp, "ai-config.json"), "utf8");
  for (const raw of ["media-generate-secret", "media-edit-secret", "media-analyze-secret", "text-only-secret"]) assert(!stored.includes(raw), "Keys must be encrypted on disk");
  config.saveConfig({ baseUrl: base + "/other-text", model: "other-text-model", apiKey: "new-text-secret" });
  assert.equal(config.mediaRuntimeConfig("edit").apiKey, "media-edit-secret", "Text saves must preserve image credentials");
  config.saveMediaConfig({ ...defaults, operation: "generate", apiKey: "" });
  assert.equal(config.mediaRuntimeConfig("generate").apiKey, "media-generate-secret", "Blank key means retain saved key");

  const generated = await client.run(payload("generate"), defaults, "media-generate-secret");
  assert.equal(generated.images[0].url, png);
  let call = calls.at(-1);
  assert.equal(call.auth, "Bearer media-generate-secret");
  assert.deepEqual(JSON.parse(call.raw), { model: "image-mock", prompt: "离线图片处理要求", n: 1, size: "1024x1536" });
  assert.equal(generated.model, "image-mock");
  await client.run(payload("edit", { images: [png] }), defaults, "media-edit-secret");
  call = calls.at(-1);
  assert.equal(call.url, "/v1/images/edits");
  assert(call.type.startsWith("multipart/form-data; boundary="));
  for (const value of ['name="model"', "image-mock", 'name="prompt"', 'name="size"', "1024x1536", 'name="image"; filename="input.png"', "Content-Type: image/png"]) assert(call.raw.includes(value), `Missing multipart field ${value}`);
  const analyzed = await client.run(payload("analyze", { images: [png, png] }), defaults, "media-analyze-secret");
  call = calls.at(-1);
  const body = JSON.parse(call.raw);
  assert.equal(call.url, "/v1/chat/completions");
  assert.equal(body.model, "image-mock");
  assert.equal(body.stream, false);
  assert.deepEqual(body.messages[0].content, [{ type: "text", text: "离线图片处理要求" }, { type: "image_url", image_url: { url: png } }, { type: "image_url", image_url: { url: png } }]);
  assert(analyzed.text.includes("示例图片"));

  const custom = { ...defaults, provider: "custom", baseUrl: base + "/custom-images", auth: "none" };
  const customResult = await client.run(payload("edit", { images: [png] }), custom, "must-not-send");
  call = calls.at(-1);
  assert.equal(call.auth, undefined, "No-auth custom services must not receive a saved key");
  assert.deepEqual(JSON.parse(call.raw), { operation: "edit", model: "image-mock", prompt: "离线图片处理要求", images: [png], size: "1024x1536", n: 1, request_id: "offline-edit" });
  assert.equal(customResult.images.length, 2);
  assert.equal(customResult.images[0].caption, "自定义图片说明");
  assert.equal((await client.run(payload("analyze", { images: [png] }), { ...custom, baseUrl: base + "/custom-text" })).text, "自定义图文分析");

  const beforeValidation = calls.length;
  for (const [input, settings, code] of [
    [payload("generate", { confirmed: false }), defaults, "MEDIA_CONFIRM"],
    [payload("edit"), defaults, "MEDIA_IMAGE"],
    [payload("edit", { images: [png, png] }), defaults, "MEDIA_IMAGE"],
    [payload("analyze", { images: Array(5).fill(png) }), defaults, "MEDIA_IMAGE"],
    [payload("edit", { images: ["https://remote.example.test/img.png"] }), defaults, "MEDIA_IMAGE"],
    [payload("generate", { size: "invalid" }), defaults, "MEDIA_INPUT"],
    [payload("generate"), { ...defaults, baseUrl: "https://user:secret@example.test/v1" }, "MEDIA_CONFIG"],
    [payload("generate"), { ...defaults, baseUrl: "file:///c:/secret" }, "MEDIA_CONFIG"],
  ]) await assert.rejects(client.run(input, settings, "key"), (error) => error.code === code && error.retryable === false);
  assert.equal(calls.length, beforeValidation, "Validation must not make paid requests");
  assert.throws(() => normalizeMediaSettings({ ...defaults, timeout: 601 }), /10–600/);
  const aborted = new AbortController(); aborted.abort();
  await assert.rejects(client.run(payload("generate"), defaults, "key", aborted.signal), (error) => error.code === "MEDIA_CANCELLED");
  assert.equal(calls.length, beforeValidation);

  const beforeErrors = calls.length;
  await assert.rejects(client.run(payload("generate"), { ...custom, baseUrl: base + "/bad-key" }, "media-generate-secret"), (error) => error.code === "MEDIA_HTTP" && !error.message.includes("media-generate-secret") && error.message.includes("401"));
  await assert.rejects(client.run(payload("generate"), { ...custom, baseUrl: base + "/invalid-json" }), (error) => error.code === "MEDIA_RESPONSE");
  await assert.rejects(client.run(payload("generate"), { ...custom, baseUrl: base + "/empty" }), (error) => error.code === "MEDIA_RESPONSE");
  assert.equal(calls.length, beforeErrors + 3, "Failed requests must never be automatically retried");
  const controller = new AbortController();
  const pending = client.run(payload("generate"), { ...custom, baseUrl: base + "/slow" }, "", controller.signal);
  setTimeout(() => controller.abort(), 40);
  await assert.rejects(pending, (error) => error.code === "MEDIA_CANCELLED" && error.message.includes("计费"));
  const timeoutStarted = Date.now();
  await assert.rejects(client.run(payload("generate"), { ...custom, baseUrl: base + "/slow" }), (error) => error.code === "MEDIA_TIMEOUT" && error.message.includes("超时"));
  assert(Date.now() - timeoutStarted >= 9500);
  config.saveMediaConfig({ ...defaults, operation: "generate", clearApiKey: true });
  assert(!config.mediaPublicConfig().operations.generate.configured);
  assert.equal(config.mediaRuntimeConfig("generate").apiKey, "");
  assert.equal(config.mediaRuntimeConfig("edit").apiKey, "media-edit-secret");
  assert.equal(config.runtimeConfig().AI_API_KEY, "new-text-secret");
  console.log("PASS: separate encrypted image/text configuration, OpenAI generation/edit/vision and custom JSON contracts, normalised URL/base64 results, validation, error redaction, cancellation/timeouts, no implicit retries. Local HTTP only.");
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  Module._load = originalLoad;
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  // This directory was created by this script, never a user-selected path.
  assert(path.resolve(temp).startsWith(path.resolve(os.tmpdir()) + path.sep + "aimedia-media-check-"));
  fs.rmSync(temp, { recursive: true, force: true });
});
