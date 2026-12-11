"use strict";

// Tests the actual Windows executable and its real preload/IPC over loopback CDP.
// No injected bridge, development server, credentials, model calls or publishing.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { extractFile, listPackage } = require("@electron/asar");
const { createGalleryServer } = require("../server/gallery-server.cjs");
const executable = path.resolve(process.argv[2] || "release-test/win-unpacked/aimedia-test.exe");
const archive = path.join(path.dirname(executable), "resources/app.asar");
const metadata = JSON.parse(extractFile(archive, "package.json"));
assert.equal(metadata.buildFlavor, "local-test", "Only the isolated local test package may be launched");
assert.equal(metadata.autoUpdateEnabled, false);
const files = listPackage(archive).map(name => name.replaceAll("\\", "/").replace(/^\//, ""));
for (const name of ["electron/main.cjs", "electron/gallery-client.cjs", "skills/manifest.json", "skills/wechat-article-workflow/references/writing-check.md"]) assert(files.includes(name), "Missing packaged resource: " + name);
const manifest = JSON.parse(extractFile(archive, "skills/manifest.json")); assert.equal(manifest.length, 8);
for (const item of manifest) assert(files.includes(`skills/${item.id}/SKILL.md`));
const out = path.resolve(".tmp-package-smoke", new Date().toISOString().replace(/[:.]/g, "-"));
fs.mkdirSync(out, { recursive: true });
const profile = path.join(out, "profile");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lF8AAAAASUVORK5CYII=", "base64");
const token = "local-package-smoke-only";
const report = { executable, version: metadata.version, checks: [], screenshots: [], rendererErrors: [], blockedExternalRequests: [], profile };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const listen = server => new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", () => { server.removeListener("error", reject); resolve(server.address().port); }); });
let child, ws, gallery, fixture, log, startupError;
const pending = new Map(); let sequence = 0;
function command(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(Error("CDP timeout: " + method)); }, 20000);
    pending.set(id, { resolve, reject, timer }); ws.send(JSON.stringify({ id, method, params }));
  });
}
async function js(expression) {
  const result = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}
async function waitFor(expression, label) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) { if (await js(expression)) return; await pause(100); }
  throw Error("Not ready: " + label);
}
async function click(selector) {
  const point = await js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length&&!e.closest('[inert]'));if(!e)throw Error('Missing control '+${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await command("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  for (const type of ["mousePressed", "mouseReleased"]) await command("Input.dispatchMouseEvent", { type, button: "left", clickCount: 1, ...point });
  await pause(130);
}
async function button(label) {
  await js(`(()=>{const dialog=[...document.querySelectorAll('[role="dialog"][data-state="open"]')].at(-1),scope=dialog||document;const e=[...scope.querySelectorAll('button')].find(e=>e.getClientRects().length&&!e.closest('[inert]')&&e.textContent.trim()===${JSON.stringify(label)});if(!e)throw Error('Missing button '+${JSON.stringify(label)});e.dataset.packageClick='yes'})()`);
  await click('[data-package-click="yes"]'); await js(`document.querySelector('[data-package-click]')?.removeAttribute('data-package-click')`);
}
async function input(label, value) {
  await js(`(()=>{const e=document.querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']');if(!e)throw Error('Missing input');Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`); await pause(100);
}
async function select(label, value) {
  await js(`(()=>{const e=document.querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`); await pause(100);
}
async function navigate(name) { await click(`nav [aria-label="${name}"]`); await waitFor(`document.querySelector('[data-slot="page-title"]')?.textContent===${JSON.stringify(name)}`, name); }
function check(description) { report.checks.push(description); console.log("PASS:", description); }
async function screenshot(name) {
  await js('document.fonts.ready.then(()=>true)'); await pause(100);
  const result = await command("Page.captureScreenshot", { format: "png", fromSurface: true });
  fs.writeFileSync(path.join(out, name + ".png"), Buffer.from(result.data, "base64")); report.screenshots.push(name + ".png");
}

(async () => {
  let fixtureBase;
  fixture = http.createServer((request, response) => {
    if (request.url === "/image.png") { response.writeHead(200, { "Content-Type": "image/png" }); return response.end(png); }
    response.writeHead(200, { "Content-Type": "application/json" }); response.end(JSON.stringify({ items: [{ title: "测试流程配图", imageUrl: fixtureBase + "/image.png", sourceUrl: fixtureBase + "/source", categoryId: "smoke", tags: ["流程", "测试"], creator: "本机测试", license: "自有测试素材" }] }));
  });
  fixtureBase = "http://127.0.0.1:" + await listen(fixture);
  gallery = createGalleryServer({ dataDir: path.join(out, "gallery-data"), config: { port: 0, token, categories: [{ id: "smoke", name: "测试配图", keywords: ["流程"] }], sources: [{ id: "fixture", name: "本机测试清单", url: fixtureBase + "/feed", enabled: true, trusted: true, allowedImageHosts: [new URL(fixtureBase).host], categoryIds: ["smoke"] }] } });
  const address = await gallery.listen(); const baseUrl = "http://127.0.0.1:" + address.port;
  const probe = net.createServer(); const port = await listen(probe); await new Promise(resolve => probe.close(resolve));
  log = fs.createWriteStream(path.join(out, "application.log"));
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.VITE_DEV_SERVER_URL;
  child = spawn(executable, [`--remote-debugging-port=${port}`, "--remote-debugging-address=127.0.0.1", `--wgh-user-data-dir=${profile}`, "--wgh-hidden-test", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  child.on("error", error => { startupError = error; });
  child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
  const deadline = Date.now() + 30000; let target;
  while (Date.now() < deadline) {
    if (startupError) throw startupError;
    if (child.exitCode !== null) throw Error("Packaged executable exited: " + child.exitCode);
    try { const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); target = targets.find(item => item.type === "page" && item.url.startsWith("file:")); if (target) break; } catch {}
    await pause(150);
  }
  assert(target, "Packaged application did not open its local page");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  ws.addEventListener("close", () => { for (const task of pending.values()) { clearTimeout(task.timer); task.reject(Error("Packaged application connection closed")); } pending.clear(); });
  ws.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.id) { const task = pending.get(message.id); if (task) { clearTimeout(task.timer); pending.delete(message.id); message.error ? task.reject(Error(JSON.stringify(message.error))) : task.resolve(message.result); } }
    if (message.method === "Runtime.exceptionThrown") report.rendererErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === "Fetch.requestPaused") {
      const { requestId, request } = message.params; const url = new URL(request.url);
      const local = !/^https?:$/.test(url.protocol) || ["localhost", "127.0.0.1"].includes(url.hostname);
      if (!local) report.blockedExternalRequests.push(url.origin + url.pathname);
      command(local ? "Fetch.continueRequest" : "Fetch.failRequest", local ? { requestId } : { requestId, errorReason: "BlockedByClient" }).catch(() => {});
    }
  });
  await new Promise((resolve, reject) => { ws.addEventListener("open", resolve, { once: true }); ws.addEventListener("error", reject, { once: true }); });
  await command("Runtime.enable"); await command("Page.enable"); await command("Fetch.enable", { patterns: [{ urlPattern: "http://*" }, { urlPattern: "https://*" }] });
  await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await waitFor(`window.wangaohui&&document.querySelector('nav')&&document.querySelector('[data-slot="page-title"]')?.textContent==='工作台'`, "Real packaged App");
  assert.equal(await js('window.wangaohui.appVersion()'), metadata.version);
  assert.equal(await js('window.wangaohui.updateCheck().then(r=>r.disabled)'), true);
  assert.equal(await js('window.wangaohui.updateInstall().then(r=>r.ok)'), false);
  check("Actual Windows executable loads local production assets, real preload and disabled update IPC");
  const skills = await js('window.wangaohui.skillsList()'); assert(skills.ok); assert.equal(skills.skills.length, 8);
  const rules = await js(`window.wangaohui.skillsReadRules({key:'official:wechat-article-workflow'})`); assert(rules.ok && rules.rules.includes('不虚构受访者'));
  assert(fs.existsSync(path.join(profile, "images/library")));
  check("All eight packaged Skills and their reference rules load through real IPC in the isolated profile");
  for (const name of ["选题与对标", "图库中心", "图文工作台", "模板中心", "创作工坊", "Skill 管理", "AI 配置", "内容发布", "工作台"]) await navigate(name);
  check("Nine core pages open in the packaged production frontend without a development server");
  await navigate("模板中心"); assert.equal(await js(`document.querySelector('.template-center-total b').textContent`), '36');
  await click('.template-center-preview-button'); await waitFor(`!!document.querySelector('[role="dialog"][data-state="open"]')`, "Template preview"); await button("使用此模板");
  await waitFor(`document.querySelector('[data-slot="page-title"]')?.textContent==='创作工坊'`, "Apply template");
  check("36-template catalog, full HTML preview and actual apply-to-editor navigation work");
  await navigate("选题与对标"); assert.equal(await js(`document.querySelectorAll('.research-blueprints button').length`), 6);
  await input("研究创作主题", "测试版图文创作流程"); await input("研究目标读者", "本机验收人员"); await input("自己的事实素材", "操作记录：测试版加载了六类创作计划与三十六套模板；图库使用本机自有测试图片。");
  await screenshot("research-1440"); await button("带入创作工坊");
  await waitFor(`document.querySelector('#creation-topic')?.value.includes('本机自有测试图片')`, "Research task handoff");
  await waitFor(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')||'{}').source?.includes('测试版图文创作流程')`, "Working draft persisted");
  await command("Page.reload"); await waitFor(`!!document.querySelector('nav')`, "Production reload"); await navigate("创作工坊");
  assert((await js(`document.querySelector('#creation-topic').value`)).includes("测试版图文创作流程"));
  check("Content task and own-evidence handoff survive a full file:// application reload");
  await navigate("图库中心"); await button("连接设置"); await input("图库服务地址", baseUrl); await select("图库鉴权方式", "bearer"); await input("图库连接密钥", token); await button("保存连接");
  await click("#gallery-tab-collect"); await waitFor(`!!document.querySelector('[aria-label="采集目标分类"]')?.querySelector('option[value="smoke"]')`, "Real server category");
  await select("采集目标分类", "smoke"); await input("采集数量", "1"); await button("开始分类采集");
  await waitFor(`document.querySelector('.gallery-job')?.innerText.includes('采集完成')||document.body.innerText.includes('导入本次结果 1 张')`, "Live collection completed");
  await button("导入本次结果 1 张"); await waitFor(`JSON.parse(localStorage.getItem('wangaohui:assets')||'[]').some(i=>i.name==='测试流程配图')`, "Imported image stored");
  const assets = await js(`JSON.parse(localStorage.getItem('wangaohui:assets'))`); const asset = assets.find(item => item.name === "测试流程配图"); assert(asset.dataUrl.startsWith("wgh-image://")); assert.equal(asset.license, "自有测试素材");
  assert(fs.existsSync(path.join(profile, "images", new URL(asset.dataUrl).hostname, new URL(asset.dataUrl).pathname)));
  const config = await js('window.wangaohui.galleryConfigRead()'); assert(config.hasApiKey && !config.apiKey);
  const configFiles = fs.readdirSync(profile).filter(name => /gallery.*json/i.test(name)); assert(configFiles.length); for (const file of configFiles) assert(!fs.readFileSync(path.join(profile, file), "utf8").includes(token), "Gallery key must be encrypted on disk");
  check("Real authenticated gallery service downloads/classifies a local fixture; packaged IPC imports bytes and encrypts its connection key");
  await click("#gallery-tab-local"); await click('[aria-label="查看图片 测试流程配图"]'); await button("用于正文");
  await waitFor(`document.querySelector('[data-slot="page-title"]')?.textContent==='创作工坊'`, "Gallery body handoff");
  await waitFor(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')||'{}').pendingImages?.length===1`, "Image prepared for writing");
  await navigate("图库中心"); await screenshot("gallery-1440"); await click('[aria-label="查看图片 测试流程配图"]'); await button("进入图文处理");
  await waitFor(`document.querySelector('[data-slot="page-title"]')?.textContent==='图文工作台'`, "Local image processor");
  await waitFor(`[...document.querySelectorAll('.media-inputs img')].some(i=>i.src.startsWith('data:image/')&&i.complete&&i.naturalWidth>0)`, "Image decoded in processor");
  check("Imported disk image returns to article preparation and opens in the real image workbench");
  await command("Emulation.setDeviceMetricsOverride", { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
  for (const name of ["选题与对标", "图库中心", "图文工作台", "模板中心"]) { await navigate(name); assert(await js('document.documentElement.scrollWidth<=innerWidth+2'), "Horizontal overflow: " + name); }
  await screenshot("templates-1024");
  check("Research, gallery, media and templates fit a 1024px viewport");
  assert.deepEqual(report.rendererErrors, []);
  report.ok = true; fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
  console.log("Packaged smoke test passed. Report:", path.join(out, "report.json"));
})().catch(async error => {
  report.ok = false; report.error = error.stack || String(error); console.error(error);
  if (ws?.readyState === WebSocket.OPEN) { try { await screenshot("failure"); report.pageText = await js('document.body.innerText'); } catch {} }
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2)); process.exitCode = 1;
}).finally(async () => {
  if (ws) ws.close(); for (const task of pending.values()) clearTimeout(task.timer); pending.clear();
  if (child?.pid && child.exitCode === null) { const exited = new Promise(resolve => child.once("exit", resolve)); child.kill(); await Promise.race([exited, pause(5000)]); }
  if (gallery) await gallery.close(); if (fixture?.listening) { fixture.closeAllConnections?.(); await new Promise(resolve => fixture.close(resolve)); } log?.end();
});
