"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { createGalleryClient } = require("../electron/gallery-client.cjs");
const { createGalleryServer, imageInfo, normalizeConfig } = require("../server/gallery-server.cjs");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "aimedia-gallery-check-"));
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lF8AAAAASUVORK5CYII=", "base64");
const token = "gallery-test-only-token";
const sourceKey = "source-test-only-token";
const replacementToken = "gallery-replacement-test-token";
const safeStorage = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => "test-backend",
  encryptString: (value) => Buffer.from(Buffer.from(value).toString("base64")),
  decryptString: (value) => Buffer.from(value.toString(), "base64").toString(),
};
const hits = [];
let fixture, gallery;
let fixtureBase;
function responseJson(response, value, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json" }); response.end(JSON.stringify(value));
}
function config(sources = []) {
  return {
    port: 0, token,
    categories: [{ id: "science", name: "科学", keywords: ["太阳"], tags: ["科普"] }, { id: "nature", name: "自然", keywords: ["森林"] }],
    sources,
    limits: { timeoutMs: 150, maxImageBytes: 1024, maxFeedBytes: 4096, maxItemsPerJob: 10 },
  };
}
function source(endpoint = "/feed") {
  return { id: "owned", name: "本地许可测试源", enabled: true, trusted: true, url: fixtureBase + endpoint, allowedImageHosts: [new URL(fixtureBase).host], categoryIds: ["science"], headers: { Authorization: "Bearer " + sourceKey } };
}
async function start(settings, data = "store") {
  gallery = createGalleryServer({ config: settings, dataDir: path.join(temp, data) });
  const address = await gallery.listen();
  return `http://127.0.0.1:${address.port}`;
}
async function finished(client, job) {
  for (let index = 0; index < 150; index += 1) {
    const result = (await client.job({ id: job.id })).job;
    if (!["queued", "running"].includes(result.status)) return result;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw Error("Fixture collection did not finish");
}

(async () => {
  fixture = http.createServer((request, response) => {
    hits.push({ url: request.url, auth: request.headers.authorization });
    if (request.url === "/api/gallery/categories") {
      if (request.headers.authorization !== "Bearer " + replacementToken) return responseJson(response, { ok: false, error: "Wrong fixture key", code: "GALLERY_AUTH" }, 401);
      return responseJson(response, { ok: true, categories: [{ id: "replacement", name: "新图库", count: 0 }] });
    }
    if (request.url === "/feed") {
      assert.equal(request.headers.authorization, "Bearer " + sourceKey);
      return responseJson(response, { items: [
        { title: "太阳原图", imageUrl: fixtureBase + "/image.png", sourceUrl: "https://example.test/owned/sun", tags: ["太阳", "原创"], creator: "测试作者", apiKey: sourceKey },
        { title: "太阳重复图", imageUrl: fixtureBase + "/image.png", license: "CC0" },
        { title: "太阳无效图", imageUrl: fixtureBase + "/invalid.png" },
        { title: "太阳非许可主机", imageUrl: "http://unapproved.invalid/private.png" },
        { title: "森林图片", imageUrl: fixtureBase + "/image.png" },
      ] });
    }
    if (request.url === "/image.png") { assert.equal(request.headers.authorization, "Bearer " + sourceKey); response.writeHead(200, { "Content-Type": "image/png" }); return response.end(png); }
    if (request.url === "/invalid.png") { response.writeHead(200, { "Content-Type": "image/png" }); return response.end("<html>not an image</html>"); }
    if (request.url === "/redirect") { response.writeHead(302, { Location: fixtureBase + "/feed" }); return response.end(); }
    if (request.url === "/slow") return;
    if (request.url === "/malformed") return responseJson(response, { unrelated: [] });
    if (request.url === "/oversized") { response.writeHead(200, { "Content-Length": "99999999", "Content-Type": "application/json" }); return response.end("{}"); }
    if (request.url === "/truncated") { response.writeHead(200, { "Content-Type": "image/png" }); return response.end(png.subarray(0, 40)); }
    if (request.url === "/signed-feed") return responseJson(response, { items: [{ title: "太阳签名测试", imageUrl: fixtureBase + "/image.png", sourceUrl: "https://example.test/asset?api_key=private-value", licenseUrl: "https://example.test/terms?token=private-value" }] });
    if (request.url === "/cross-host-feed") return responseJson(response, { items: [{ title: "太阳跨主机", imageUrl: fixtureBase.replace("127.0.0.1", "localhost") + "/cross-host.png" }] });
    if (request.url === "/cross-host.png") { assert.equal(request.headers.authorization, undefined, "Source credentials must not cross origin"); response.writeHead(200, { "Content-Type": "image/png" }); return response.end(png); }
    if (request.url === "/truncated-feed") return responseJson(response, { items: [{ title: "太阳截断图", imageUrl: fixtureBase + "/truncated" }] });
    responseJson(response, { error: "Unknown fixture" }, 404);
  });
  await new Promise((resolve) => fixture.listen(0, resolve));
  fixtureBase = "http://127.0.0.1:" + fixture.address().port;
  assert.deepEqual(imageInfo(png), { mime: "image/png", extension: "png", width: 1, height: 1 });
  assert.throws(() => imageInfo(Buffer.from("<svg/>")), /PNG/);
  assert.throws(() => normalizeConfig({ sources: [{ ...source(), allowedImageHosts: ["*.example.test"] }] }), /主机/);
  assert.throws(() => createGalleryServer({ config: { host: "0.0.0.0" }, dataDir: path.join(temp, "bad-host") }), /令牌/);

  const client = createGalleryClient({ configPath: path.join(temp, "client.json"), safeStorage });
  assert.equal(client.readConfig().hasApiKey, false);
  assert.equal((await client.search()).configured, false);
  assert.deepEqual((await client.categories()).categories, []);
  await assert.rejects(client.collect({ categoryId: "science" }), (error) => error.code === "GALLERY_CONFIG");
  assert.equal(hits.length, 0, "Unconfigured reads never access the network");
  const emptyBase = await start(config());
  client.saveConfig({ baseUrl: emptyBase, auth: "bearer", apiKey: token, timeout: 5 });
  const publicConfig = client.readConfig();
  assert.equal(publicConfig.hasApiKey, true);
  assert(!JSON.stringify(publicConfig).includes(token));
  assert(!fs.readFileSync(path.join(temp, "client.json"), "utf8").includes(token));
  client.saveConfig({ apiKey: "" });
  assert.equal(client.readConfig().hasApiKey, true, "Blank key retains stored key");
  assert.equal((await client.categories()).categories.length, 2);
  assert.equal((await client.search()).total, 0);
  await assert.rejects(client.collect({ categoryId: "science" }), (error) => error.code === "GALLERY_NO_SOURCE");
  assert.equal(hits.length, 0, "Default server has no random feed or startup collection");
  assert.equal((await fetch(emptyBase + "/api/gallery/categories")).status, 401);
  await gallery.close(); gallery = null;

  const activeBase = await start(config([source()]));
  client.saveConfig({ baseUrl: activeBase + "/api/gallery", apiKey: token });

  // Credential ownership follows the origin, while a same-origin API path can be adjusted safely.
  const boundaryCalls = [];
  const boundaryClient = createGalleryClient({ configPath: path.join(temp, "boundary-client.json"), safeStorage,
    fetch: (url, options) => { boundaryCalls.push({ url, auth: options.headers.Authorization }); return fetch(url, options); } });
  boundaryClient.saveConfig({ baseUrl: activeBase, auth: "bearer", apiKey: token, timeout: 5 });
  const sameOrigin = boundaryClient.saveConfig({ baseUrl: activeBase + "/api/gallery", apiKey: "" });
  assert.equal(sameOrigin.hasApiKey, true, "Changing a path within the same origin retains the saved key");
  assert.equal((await boundaryClient.categories()).categories.length, 2);
  assert.equal(boundaryCalls.at(-1).auth, "Bearer " + token);
  const callsBeforeOriginChange = boundaryCalls.length, hitsBeforeOriginChange = hits.length;
  const otherOrigin = boundaryClient.saveConfig({ baseUrl: fixtureBase, apiKey: "" });
  assert.equal(otherOrigin.hasApiKey, false, "A blank key at a different origin must not inherit the previous credential");
  assert.equal(boundaryClient.readConfig().hasApiKey, false);
  await assert.rejects(boundaryClient.categories(), (error) => error.code === "GALLERY_CONFIG");
  assert.equal(boundaryCalls.length, callsBeforeOriginChange, "A cross-origin request with no new key is blocked before fetch");
  assert.equal(hits.length, hitsBeforeOriginChange, "The new server must not receive the old key or any automatic request");
  const replaced = boundaryClient.saveConfig({ apiKey: replacementToken });
  assert.equal(replaced.hasApiKey, true);
  assert.equal((await boundaryClient.categories()).categories[0].id, "replacement");
  assert.equal(boundaryCalls.at(-1).auth, "Bearer " + replacementToken);
  assert.equal(hits.at(-1).auth, "Bearer " + replacementToken);
  assert(!JSON.stringify(boundaryClient.readConfig()).includes(replacementToken));
  const callsBeforeClearAddress = boundaryCalls.length;
  const clearedAddress = boundaryClient.saveConfig({ baseUrl: "", apiKey: "" });
  assert.equal(clearedAddress.baseUrl, "");
  assert.equal(clearedAddress.hasApiKey, false, "Removing the service address clears its saved credential");
  assert.equal((await boundaryClient.categories()).configured, false);
  assert.equal((await boundaryClient.search()).configured, false);
  await assert.rejects(boundaryClient.collect({ categoryId: "science" }), (error) => error.code === "GALLERY_CONFIG");
  assert.equal(boundaryCalls.length, callsBeforeClearAddress, "An empty address never reuses the previous connection");
  boundaryClient.saveConfig({ baseUrl: activeBase });
  assert.equal(boundaryClient.readConfig().hasApiKey, false, "Restoring an old address does not resurrect its cleared key");

  const accepted = await client.collect({ categoryId: "science", limit: 10 });
  assert.equal(accepted.job.status, "queued");
  const result = await finished(client, accepted.job);
  assert.equal(result.status, "partial");
  assert.equal(result.added, 1); assert.equal(result.duplicates, 1); assert.equal(result.failed, 2); assert.equal(result.skipped, 1); assert.equal(result.processed, 4);
  assert.equal(result.imageIds.length, 1);
  assert(result.errors.some((item) => item.code === "GALLERY_SOURCE_HOST"));
  assert(result.errors.some((item) => item.code === "GALLERY_IMAGE"));
  const search = await client.search({ q: "原创", category: "science", pageSize: 1 });
  assert.equal(search.total, 1); assert.equal(search.items.length, 1);
  const item = search.items[0];
  assert.equal(item.id, result.imageIds[0]); assert.equal(item.license, "未知", "Unknown rights are not changed by a duplicate's licence");
  assert.equal(item.creator, "测试作者"); assert.equal(item.width, 1); assert.equal(item.height, 1);
  assert(item.tags.includes("科普")); assert.equal(item.tagSource, "source+category-rules");
  assert(!JSON.stringify(search).includes(sourceKey));
  assert.equal((await client.categories()).categories[0].count, 1);
  assert.equal((await client.search({ page: 2, pageSize: 1 })).items.length, 0);
  const image = await client.readImage({ id: item.id });
  assert.equal(image.dataUrl, "data:image/png;base64," + png.toString("base64"));
  assert.equal(image.item.id, item.id); assert.equal(image.item.license, "未知");
  assert.equal((await fetch(activeBase + "/api/gallery/images/" + item.id + "/file")).status, 401, "Image files also require authentication");
  assert.equal(fs.readdirSync(path.join(temp, "store", "images")).length, 1);
  const again = await finished(client, (await client.collect({ categoryId: "science", limit: 2 })).job);
  assert.equal(again.added, 0); assert.equal(again.duplicates, 2); assert.equal(again.status, "succeeded");
  assert.deepEqual(again.imageIds, result.imageIds);
  const beforeValidation = hits.length;
  for (const call of [() => client.readImage({ id: "../private" }), () => client.collect({ categoryId: "science", limit: 501 }), () => client.search({ page: 0 })]) await assert.rejects(call(), (error) => error.code === "GALLERY_INPUT");
  assert.equal(hits.length, beforeValidation);
  assert.throws(() => client.saveConfig({ baseUrl: "https://user:secret@example.test" }), /地址/);
  const insecure = createGalleryClient({ configPath: path.join(temp, "insecure.json"), safeStorage: { isEncryptionAvailable: () => false } });
  assert.throws(() => insecure.saveConfig({ apiKey: token }), /安全存储/);
  client.saveConfig({ clearApiKey: true });
  assert.equal(client.readConfig().hasApiKey, false);
  await assert.rejects(client.search(), (error) => error.code === "GALLERY_CONFIG");
  client.saveConfig({ apiKey: token });
  await gallery.close(); gallery = null;

  // An interrupted process leaves all committed image rows intact and does not replay its queue.
  const statePath = path.join(temp, "store", "catalog.json");
  const stored = JSON.parse(fs.readFileSync(statePath, "utf8"));
  stored.jobs[0].status = "running"; fs.writeFileSync(statePath, JSON.stringify(stored));
  const restartBase = await start(config([source()])); client.saveConfig({ baseUrl: restartBase, apiKey: token });
  assert.equal((await client.job({ id: stored.jobs[0].id })).job.status, "interrupted");
  assert.equal((await client.search()).total, 1);
  const beforeRestartWait = hits.length; await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(hits.length, beforeRestartWait, "Restart does not silently replay interrupted jobs");
  await gallery.close(); gallery = null;

  for (const [endpoint, expectedCode] of [["/redirect", "GALLERY_SOURCE_NETWORK"], ["/slow", "GALLERY_SOURCE_TIMEOUT"], ["/malformed", "GALLERY_FEED"], ["/oversized", "GALLERY_SIZE"], ["/truncated-feed", "GALLERY_IMAGE"]]) {
    const isolatedBase = await start(config([source(endpoint)]), "case-" + expectedCode);
    client.saveConfig({ baseUrl: isolatedBase, apiKey: token });
    const failed = await finished(client, (await client.collect({ categoryId: "science", limit: 5 })).job);
    assert.equal(failed.status, "failed"); assert.equal(failed.errors[0].code, expectedCode);
    assert(!JSON.stringify(failed).includes(sourceKey));
    await gallery.close(); gallery = null;
  }
  const signedBase = await start(config([source("/signed-feed")]), "signed");
  client.saveConfig({ baseUrl: signedBase, apiKey: token });
  assert.equal((await finished(client, (await client.collect({ categoryId: "science" })).job)).status, "succeeded");
  const signed = (await client.search()).items[0]; assert.equal(signed.sourceUrl, ""); assert.equal(signed.licenseUrl, "");
  await gallery.close(); gallery = null;
  const crossSource = source("/cross-host-feed"); crossSource.allowedImageHosts.push(new URL(fixtureBase.replace("127.0.0.1", "localhost")).host);
  const crossBase = await start(config([crossSource]), "cross"); client.saveConfig({ baseUrl: crossBase, apiKey: token });
  assert.equal((await finished(client, (await client.collect({ categoryId: "science" })).job)).status, "succeeded");
  await gallery.close(); gallery = null;

  const multiSource = source(); multiSource.categoryIds = ["science", "nature"];
  const multiBase = await start(config([multiSource]), "multi-category"); client.saveConfig({ baseUrl: multiBase, apiKey: token });
  await finished(client, (await client.collect({ categoryId: "science", limit: 2 })).job);
  const nature = await finished(client, (await client.collect({ categoryId: "nature", limit: 2 })).job);
  assert.equal(nature.added, 1);
  assert.equal((await client.search()).total, 2, "Same content can have separate category records");
  assert.equal(fs.readdirSync(path.join(temp, "multi-category", "images")).length, 1, "Categories share one physical SHA-256 content file");
  await gallery.close(); gallery = null;

  const disabledSource = source(); disabledSource.trusted = false;
  const disabledBase = await start(config([disabledSource]), "untrusted"); client.saveConfig({ baseUrl: disabledBase, apiKey: token });
  const beforeUntrusted = hits.length;
  await assert.rejects(client.collect({ categoryId: "science" }), (error) => error.code === "GALLERY_NO_SOURCE");
  assert.equal(hits.length, beforeUntrusted);
  await gallery.close(); gallery = null;

  // Capture the timer to exercise the explicitly enabled background path without waiting one minute.
  const scheduledConfig = config([source()]);
  scheduledConfig.schedules = [{ enabled: true, categoryId: "science", limit: 2, intervalMinutes: 1 }];
  const originalInterval = global.setInterval;
  let trigger, intervalMs;
  global.setInterval = (callback, delay) => { trigger = callback; intervalMs = delay; return { unref() {} }; };
  let scheduledBase;
  const beforeSchedule = hits.length;
  try { scheduledBase = await start(scheduledConfig, "scheduled"); } finally { global.setInterval = originalInterval; }
  assert.equal(intervalMs, 60000);
  assert.equal(hits.length, beforeSchedule, "Schedule waits for the first full interval");
  client.saveConfig({ baseUrl: scheduledBase, apiKey: token });
  trigger(); trigger();
  const scheduledState = JSON.parse(fs.readFileSync(path.join(temp, "scheduled", "catalog.json"), "utf8"));
  assert.equal(scheduledState.jobs.length, 1, "An active category is not scheduled twice");
  assert.equal((await finished(client, scheduledState.jobs[0])).status, "succeeded");
  await gallery.close(); gallery = null;

  const corruptDir = path.join(temp, "corrupt"); fs.mkdirSync(corruptDir); fs.writeFileSync(path.join(corruptDir, "catalog.json"), "invalid-json");
  assert.throws(() => createGalleryServer({ dataDir: corruptDir }), /未覆盖/);
  assert.equal(fs.readFileSync(path.join(corruptDir, "catalog.json"), "utf8"), "invalid-json");

  const noAuthConfig = config([]); noAuthConfig.token = "";
  const noAuthBase = await start(noAuthConfig, "no-auth");
  const observedHeaders = [];
  const noAuthClient = createGalleryClient({ configPath: path.join(temp, "no-auth-client.json"), safeStorage, fetch: (url, options) => { observedHeaders.push(options.headers); return fetch(url, options); } });
  noAuthClient.saveConfig({ baseUrl: noAuthBase, auth: "none", apiKey: "must-not-be-sent" });
  await noAuthClient.search();
  assert.equal(observedHeaders[0].Authorization, undefined);
  const redactionClient = createGalleryClient({ configPath: path.join(temp, "redact.json"), safeStorage, fetch: async () => new Response(JSON.stringify({ ok: false, error: "Denied " + token, code: "GALLERY_AUTH", apiKey: token }), { status: 401 }) });
  redactionClient.saveConfig({ baseUrl: noAuthBase, auth: "bearer", apiKey: token });
  await assert.rejects(redactionClient.search(), (error) => !error.message.includes(token) && error.code === "GALLERY_AUTH");
  console.log("PASS: local HTTP gallery collection, category/rule tags, unknown licences, authenticated images, encrypted configuration, origin-bound credential clearing/replacement, bounded downloads, source allowlists, credential isolation, partial failures, SHA-256 deduplication/shared category files, explicit periodic collection, persistent catalogue and restart recovery. No external image or model calls.");
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (gallery) await gallery.close();
  if (fixture) { fixture.closeAllConnections(); await new Promise((resolve) => fixture.close(resolve)); }
  // The script only removes its own freshly-created OS temporary directory.
  assert(path.resolve(temp).startsWith(path.resolve(os.tmpdir()) + path.sep + "aimedia-gallery-check-"));
  fs.rmSync(temp, { recursive: true, force: true });
});
