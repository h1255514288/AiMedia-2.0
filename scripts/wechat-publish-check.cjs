"use strict";

// Execute the real cookie/web publishing implementation with only transport,
// authentication refresh and local image reads mocked. No WeChat request runs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../electron/wechatMp.cjs"), "utf8");
const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lF8AAAAASUVORK5CYII=";
const cdn = "https://mmbiz.qpic.cn/mmbiz_png/mock/picture.png";
const local = "wgh-image://library/mock.png";
const external = "https://images.example.test/reference.png";

function fixture({ uploadMode = "ok", failAt = 1, failRead = false } = {}) {
  const calls = [];
  const logs = [];
  let uploads = 0;
  const context = vm.createContext({
    module: { exports: {} }, Buffer, URL, URLSearchParams, AbortSignal, setTimeout, clearTimeout,
    console: { log(...items) { logs.push(items.join(' ')); }, warn(...items) { logs.push(items.join(' ')); } },
    require(name) {
      if (name === "./images.cjs") return { readImageBuffer: async () => {
        if (failRead) throw Error("模拟本地图片不存在");
        return { buf: Buffer.from("local-image-mock"), contentType: "image/png" };
      } };
      if (name === "https") return { request() { throw Error("Unexpected real HTTPS call"); } };
      if (name === "url") return require("node:url");
      throw Error(`Unexpected module in offline WeChat check: ${name}`);
    },
    fetch: async (url) => {
      calls.push({ kind: "download", url: String(url) });
      if (failRead) throw Error("模拟外部图片下载失败");
      return { ok: true, headers: { get: () => "image/png" }, arrayBuffer: async () => Buffer.from("remote-image-mock") };
    },
  });
  vm.runInContext(source + `
    module.exports.__mockTransport = (transport) => {
      requestJson = transport;
      seedSession = async () => {};
      refreshAuth = async (token, cookies) => ({ token, cookies });
    };
  `, context, { filename: "wechatMp.cjs" });
  const api = context.module.exports;
  api.__mockTransport(async (url, options = {}) => {
    const pathname = new URL(url).pathname;
    calls.push({ kind: "wechat", path: pathname, url, options });
    if (pathname === "/cgi-bin/uploadimg2cdn") {
      uploads++;
      if (uploads === failAt) {
        if (uploadMode === "network") throw Error("模拟上传连接中断");
        if (uploadMode === "reject") return { headers: {}, data: { base_resp: { ret: 1, err_msg: `模拟图片上传失败 https://images.example.test/fail.png?secret-signature=hidden ${image}` } } };
        if (uploadMode === "invalid-cdn") return { headers: {}, data: { base_resp: { ret: 0 }, url: "https://images.example.test/not-wechat.png?secret-signature=hidden" } };
      }
      return { headers: {}, data: { base_resp: { ret: 0 }, url: `${cdn}?upload=${uploads}`, file_id: String(uploads) } };
    }
    if (pathname === "/cgi-bin/operate_appmsg") return { headers: {}, data: { base_resp: { ret: 0 }, appMsgId: "mock-draft-id", data_seq: "1" } };
    return { headers: {}, data: { base_resp: { ret: 0 } } };
  });
  const submit = (mode, options) => mode === "create"
    ? api.createDraft("mock-token", "mock_cookie=value", "mock-fingerprint", { title: "测试文章", ...options })
    : api.updateDraft("mock-token", "mock_cookie=value", "mock-fingerprint", "existing-mock-draft", "1", { title: "测试文章", ...options });
  const submissions = () => calls.filter((call) => call.path === "/cgi-bin/operate_appmsg");
  return { calls, logs, submit, submissions, uploadCount: () => uploads };
}

(async () => {
  let blocked = 0;
  for (const mode of ["create", "update"]) {
    for (const src of [local, image, external]) {
      for (const uploadMode of ["reject", "network", "invalid-cdn"]) {
        for (const usage of ["body", "cover"]) {
          const f = fixture({ uploadMode });
          const result = await f.submit(mode, usage === "body" ? { content: `<p>完整正文</p><img src="${src}">`, cover: cdn }
            : { content: "<p>完整正文</p>", cover: src });
          assert.equal(result.success, false, `${mode}/${usage}/${src.slice(0, 20)}: transfer failure must fail the draft`);
          assert.equal(result.errorCode, "WECHAT_IMAGE_UPLOAD_FAILED");
          assert(/已中止/.test(result.error));
          assert.equal(f.submissions().length, 0, "Image transfer failure must never reach create/update draft submission");
          assert.equal(f.uploadCount(), 1, "Generic image errors must not silently retry upload");
          assert(!result.error.includes("secret-signature") && !result.error.includes(image));
          assert(!f.logs.join("\n").includes("secret-signature") && !f.logs.join("\n").includes(image), "Errors must not log complete image data or signed URLs");
          blocked++;
        }
      }
    }
    for (const src of [local, external]) {
      const f = fixture({ failRead: true });
      const result = await f.submit(mode, { content: `<img src='${src}'>` });
      assert.equal(result.success, false);
      assert.equal(f.submissions().length, 0, "Unreadable local/downloaded images must block a draft");
      blocked++;
    }
    // A partial upload cannot justify publishing a later missing image.
    const partial = fixture({ uploadMode: "reject", failAt: 2 });
    assert.equal((await partial.submit(mode, { content: `<img src="${local}"><img src="${external}">`, cover: cdn })).success, false);
    assert.equal(partial.submissions().length, 0);
    blocked++;
    // Match CDN hosts, not a lookalike or a CDN domain inside another URL's path.
    for (const fake of ["https://mmbiz.qpic.cn.example.test/image.png", "https://example.test/mmbiz.qpic.cn/image.png"]) {
      const f = fixture({ uploadMode: "reject" });
      assert.equal((await f.submit(mode, { content: `<img src="${fake}">`, cover: cdn })).success, false);
      assert.equal(f.uploadCount(), 1);
      assert.equal(f.submissions().length, 0);
      blocked++;
    }
    const successful = fixture();
    const saved = await successful.submit(mode, {
      content: `<p>完整正文</p><img src="${local}"><img src="${external}"><img src="${local}">`, cover: image,
    });
    assert.equal(saved.success, true);
    assert.equal(saved.appmsgid, "mock-draft-id");
    assert.equal(successful.submissions().length, 1);
    assert.equal(successful.uploadCount(), 3, "Repeated body sources upload once; cover also transfers");
    const raw = successful.submissions()[0].options.rawBody.toString("utf8");
    assert(!raw.includes(local) && !raw.includes(external) && !raw.includes(image), "Draft payload must contain CDN URLs instead of original image sources");
    assert(raw.includes(cdn));
    const alreadyCdn = fixture({ uploadMode: "reject" });
    assert.equal((await alreadyCdn.submit(mode, { content: `<img src="${cdn}"><img src="//mmbiz.qlogo.cn/mock.jpg">`, cover: cdn })).success, true);
    assert.equal(alreadyCdn.uploadCount(), 0, "Existing valid WeChat CDN URLs must remain usable without another upload");
    assert.equal(alreadyCdn.submissions().length, 1);
    const plain = fixture();
    assert.equal((await plain.submit(mode, { content: "<p>纯文字正文</p>" })).success, true);
    assert.equal(plain.uploadCount(), 0, "Plain text drafts must not require an image");
  }
  const sticker = fixture({ uploadMode: "reject", failAt: 2 });
  const partialSticker = await sticker.submit("create", { postType: "sticker", content: "贴图说明", images: [local, external] });
  assert.equal(partialSticker.success, false);
  assert.equal(sticker.submissions().length, 0, "Sticker uploads must not silently drop failed pictures");
  blocked++;
  const stickerSuccess = fixture();
  assert.equal((await stickerSuccess.submit("create", { postType: "sticker", content: "完整贴图说明", images: [local, external] })).success, true);
  assert.equal(stickerSuccess.uploadCount(), 2, "A complete sticker must keep all original upload operations");
  assert.equal(stickerSuccess.submissions().length, 1);
  const stickerPayload = stickerSuccess.submissions()[0].options.rawBody.toString("utf8");
  assert(stickerPayload.includes('"file_id":1') && stickerPayload.includes('"file_id":2'), "Successful sticker drafts must preserve every uploaded image");
  console.log(`PASS: ${blocked} image-transfer failure cases blocked before draft submission; create/update, local/data/remote images, covers, partial sticker uploads, deduplication, valid WeChat CDN and plain-text compatibility. Offline transport mocks only.`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
