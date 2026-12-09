"use strict";

// A single-process reference gallery. Only administrator-approved JSON feeds are read.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function fault(message, code = "GALLERY_ERROR", status = 400) {
  return Object.assign(new Error(message), { code, status, retryable: false });
}
function clean(value, maximum = 500) {
  return typeof value === "string" ? value.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, maximum) : "";
}
function id(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(value)) throw fault("记录或分类标识不正确", "GALLERY_INPUT");
  return value;
}
function integer(value, fallback, minimum, maximum, label) {
  const next = Number(value ?? fallback);
  if (!Number.isInteger(next) || next < minimum || next > maximum) throw fault(`${label}须为 ${minimum}–${maximum} 的整数`, "GALLERY_CONFIG");
  return next;
}
function httpUrl(value, label, allowQuery = true) {
  let url;
  try { url = new URL(value); } catch { throw fault(`${label}须为完整 HTTP(S) 地址`, "GALLERY_CONFIG"); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.hash || (!allowQuery && url.search))
    throw fault(`${label}不能包含 URL 账号或片段`, "GALLERY_CONFIG");
  return url;
}
function publicUrl(value) {
  if (!value) return "";
  try {
    const url = httpUrl(value, "来源链接");
    // Signed downloads and feed credentials belong in private configuration, never in catalogue metadata.
    if ([...url.searchParams.keys()].some((key) => /token|secret|signature|credential|api.?key|authorization|password/i.test(key))) return "";
    return url.href;
  } catch { return ""; }
}
function normalizeConfig(input = {}) {
  const categories = (Array.isArray(input.categories) ? input.categories : []).map((entry) => ({
    id: id(entry.id), name: clean(entry.name, 160) || entry.id,
    keywords: (Array.isArray(entry.keywords) ? entry.keywords : []).slice(0, 100).map((word) => clean(word, 80)).filter(Boolean),
    tags: (Array.isArray(entry.tags) ? entry.tags : []).slice(0, 30).map((word) => clean(word, 80)).filter(Boolean),
  }));
  if (new Set(categories.map((item) => item.id)).size !== categories.length || categories.length > 100) throw fault("分类标识重复或超过 100 个", "GALLERY_CONFIG");
  const sources = (Array.isArray(input.sources) ? input.sources : []).map((entry) => {
    const source = {
      id: id(entry.id), name: clean(entry.name, 160) || entry.id,
      enabled: entry.enabled === true, trusted: entry.trusted === true,
      url: httpUrl(entry.url, "图片清单地址").href,
      allowedImageHosts: (Array.isArray(entry.allowedImageHosts) ? entry.allowedImageHosts : []).map((host) => clean(host, 300).toLowerCase()),
      categoryIds: (Array.isArray(entry.categoryIds) ? entry.categoryIds : []).map(id),
      creator: clean(entry.creator, 300), license: clean(entry.license, 300), licenseUrl: publicUrl(entry.licenseUrl),
      headers: {},
    };
    if (source.allowedImageHosts.some((host) => !host || /[*/?#@\s]/.test(host))) throw fault("允许的图片主机须为精确 host[:port]，不能含通配符或路径", "GALLERY_CONFIG");
    if (source.categoryIds.some((categoryId) => !categories.some((category) => category.id === categoryId))) throw fault("来源引用了不存在的分类", "GALLERY_CONFIG");
    for (const [name, value] of Object.entries(entry.headers || {})) {
      if (!["authorization", "x-api-key", "accept"].includes(name.toLowerCase()) || typeof value !== "string" || /[\r\n\0]/.test(value))
        throw fault("来源请求头只支持 Authorization、X-Api-Key、Accept", "GALLERY_CONFIG");
      source.headers[name] = value;
    }
    return source;
  });
  if (sources.length > 20 || new Set(sources.map((item) => item.id)).size !== sources.length) throw fault("来源重复或超过 20 个", "GALLERY_CONFIG");
  const schedules = (Array.isArray(input.schedules) ? input.schedules : []).filter((entry) => entry.enabled === true).map((entry) => ({
    categoryId: id(entry.categoryId), query: clean(entry.query),
    limit: integer(entry.limit, 30, 1, 500, "计划采集数量"),
    intervalMinutes: integer(entry.intervalMinutes, 60, 1, 10080, "采集间隔分钟"),
  }));
  if (schedules.some((entry) => !categories.some((category) => category.id === entry.categoryId))) throw fault("计划引用了不存在的分类", "GALLERY_CONFIG");
  const limits = input.limits || {};
  return {
    host: clean(input.host, 300) || "127.0.0.1", port: integer(input.port, 7357, 0, 65535, "端口"),
    token: typeof input.token === "string" ? input.token : "",
    categories, sources, schedules,
    limits: {
      maxItemsPerJob: integer(limits.maxItemsPerJob, 100, 1, 500, "单次候选数量"),
      maxImageBytes: integer(limits.maxImageBytes, 10 * 1024 * 1024, 1024, 25 * 1024 * 1024, "图片最大字节"),
      maxFeedBytes: integer(limits.maxFeedBytes, 2 * 1024 * 1024, 1024, 10 * 1024 * 1024, "清单最大字节"),
      timeoutMs: integer(limits.timeoutMs, 15000, 100, 120000, "下载超时毫秒"),
      maxQueuedJobs: integer(limits.maxQueuedJobs, 10, 1, 100, "排队任务数"),
      maxJobs: integer(limits.maxJobs, 500, 20, 5000, "保留任务数"),
    },
  };
}

function imageInfo(bytes) {
  let mime, extension, width, height;
  if (bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && bytes.toString("ascii", 12, 16) === "IHDR") {
    mime = "image/png"; extension = "png"; width = bytes.readUInt32BE(16); height = bytes.readUInt32BE(20);
    if (!bytes.subarray(-12, -8).equals(Buffer.alloc(4)) || bytes.toString("ascii", bytes.length - 8, bytes.length - 4) !== "IEND") throw fault("PNG 文件不完整", "GALLERY_IMAGE");
  } else if (bytes.length >= 12 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217) {
    mime = "image/jpeg"; extension = "jpg";
    let offset = 2;
    while (offset + 3 < bytes.length) {
      if (bytes[offset] !== 255) break;
      const marker = bytes[offset + 1];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0xff || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += marker === 0xff ? 1 : 2; continue; }
      const size = bytes.readUInt16BE(offset + 2);
      if (size < 2 || offset + 2 + size > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && size >= 8) {
        height = bytes.readUInt16BE(offset + 5); width = bytes.readUInt16BE(offset + 7); break;
      }
      offset += size + 2;
    }
    if (!width || !height) throw fault("JPEG 缺少有效尺寸", "GALLERY_IMAGE");
  } else if (bytes.length >= 30 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" && bytes.readUInt32LE(4) + 8 === bytes.length) {
    mime = "image/webp"; extension = "webp";
    const format = bytes.toString("ascii", 12, 16);
    if (format === "VP8X") { width = 1 + bytes.readUIntLE(24, 3); height = 1 + bytes.readUIntLE(27, 3); }
    else if (format === "VP8 " && bytes.length >= 30 && bytes.subarray(23, 26).equals(Buffer.from([157, 1, 42]))) {
      width = bytes.readUInt16LE(26) & 0x3fff; height = bytes.readUInt16LE(28) & 0x3fff;
    } else if (format === "VP8L" && bytes[20] === 47) {
      const packed = bytes.readUInt32LE(21); width = (packed & 0x3fff) + 1; height = ((packed >>> 14) & 0x3fff) + 1;
    }
    if (!width || !height) throw fault("WebP 缺少有效尺寸", "GALLERY_IMAGE");
  } else throw fault("只接收完整的 PNG、JPEG 或 WebP 文件", "GALLERY_IMAGE");
  if (!width || !height || width > 50000 || height > 50000 || width * height > 100000000) throw fault("图片尺寸超出允许范围", "GALLERY_IMAGE");
  return { mime, extension, width, height };
}
async function bounded(response, maximum) {
  if (Number(response.headers.get("content-length")) > maximum) throw fault("下载内容超出大小限制", "GALLERY_SIZE");
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > maximum) throw fault("下载内容超出大小限制", "GALLERY_SIZE");
    return bytes;
  }
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maximum) throw fault("下载内容超出大小限制", "GALLERY_SIZE");
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  } finally { await reader.cancel().catch(() => {}); }
}

function createGalleryServer({ dataDir = path.join(process.cwd(), "gallery-data"), config = {}, fetch: fetcher = (...args) => fetch(...args) } = {}) {
  const settings = normalizeConfig(config);
  if (/[\r\n\0]/.test(settings.token)) throw fault("服务器令牌格式不正确", "GALLERY_CONFIG");
  if (!["127.0.0.1", "::1", "localhost"].includes(settings.host) && !settings.token) throw fault("非本机监听需要设置图库服务器令牌", "GALLERY_CONFIG");
  const directory = path.resolve(dataDir), imagesDir = path.join(directory, "images"), catalogPath = path.join(directory, "catalog.json");
  fs.mkdirSync(imagesDir, { recursive: true });
  let state;
  try {
    state = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
    if (state.version !== 1 || !Array.isArray(state.items) || !Array.isArray(state.jobs)) throw Error("format");
    for (const item of state.items) {
      id(item.id);
      if (!/^[a-f0-9]{64}$/.test(item.sha256) || !/^(png|jpg|webp)$/.test(item.extension)) throw Error("format");
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw fault("图库目录中的 catalog.json 无法读取，未覆盖原文件", "GALLERY_STORAGE", 500);
    state = { version: 1, items: [], jobs: [] };
  }
  function persist() {
    const temporary = catalogPath + ".tmp";
    fs.writeFileSync(temporary, JSON.stringify(state, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, catalogPath);
  }
  let recovered = false;
  for (const job of state.jobs) if (["queued", "running"].includes(job.status)) {
    job.status = "interrupted"; job.updatedAt = job.finishedAt = new Date().toISOString();
    job.errors = [...(job.errors || []), { code: "GALLERY_RESTART", message: "服务已重启；已入库图片保留，请人工重新采集，重复内容将跳过" }].slice(0, 50);
    recovered = true;
  }
  if (recovered) persist();
  let closing = false, working = null;
  const controllers = new Set(), timers = [];
  const activeSources = () => settings.sources.filter((source) => source.enabled && source.trusted);
  function publicItem(item) {
    const { extension, ...result } = item;
    return result;
  }
  async function download(url, maximum, headers = {}) {
    const controller = new AbortController(); controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), settings.limits.timeoutMs);
    try {
      const response = await fetcher(url, { signal: controller.signal, redirect: "error", headers });
      if (!response.ok) throw fault(`来源返回 HTTP ${response.status}`, "GALLERY_SOURCE_HTTP");
      return { bytes: await bounded(response, maximum), mime: (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase() };
    } catch (error) {
      if (controller.signal.aborted) throw fault(closing ? "服务器正在停止" : "来源下载超时", closing ? "GALLERY_INTERRUPTED" : "GALLERY_SOURCE_TIMEOUT");
      if (error.code?.startsWith("GALLERY_")) throw error;
      // Do not echo upstream URLs, headers, signed queries, or raw remote exception messages.
      throw fault("无法读取受信来源，自动重定向已禁用", "GALLERY_SOURCE_NETWORK");
    } finally { clearTimeout(timer); controllers.delete(controller); }
  }
  function addError(job, error, sourceId, item) {
    job.failed += 1;
    if (job.errors.length < 50) job.errors.push({ ...(sourceId ? { sourceId } : {}), ...(item ? { item: String(item).slice(0, 160) } : {}), code: error.code || "GALLERY_ITEM", message: error.code?.startsWith("GALLERY_") ? error.message : "图片处理失败" });
  }
  function matches(raw, source, category, query) {
    if (!raw || typeof raw !== "object") return false;
    const haystack = [raw.title, ...(Array.isArray(raw.tags) ? raw.tags : [])].filter((word) => typeof word === "string").join(" ").toLocaleLowerCase();
    if (query && !haystack.includes(query.toLocaleLowerCase())) return false;
    if (raw.categoryId) return raw.categoryId === category.id;
    if (category.keywords.length) return category.keywords.some((word) => haystack.includes(word.toLocaleLowerCase()));
    return source.categoryIds.includes(category.id);
  }
  async function runJob(job) {
    const category = settings.categories.find((entry) => entry.id === job.categoryId);
    job.status = "running"; job.updatedAt = job.startedAt = new Date().toISOString(); persist();
    let candidates = 0;
    for (const source of activeSources()) {
      if (closing || candidates >= job.limit) break;
      if (source.categoryIds.length && !source.categoryIds.includes(category.id)) continue;
      let feed;
      try {
        const { bytes } = await download(source.url, settings.limits.maxFeedBytes, { Accept: "application/json", ...source.headers });
        try { feed = JSON.parse(bytes.toString("utf8")); } catch { throw fault("来源不是有效 JSON 图片清单", "GALLERY_FEED"); }
        if (!Array.isArray(feed.items)) throw fault("来源清单需要 items 数组", "GALLERY_FEED");
      } catch (error) {
        if (closing) break;
        addError(job, error, source.id); job.updatedAt = new Date().toISOString(); persist(); continue;
      }
      for (let index = 0; index < feed.items.length && candidates < job.limit && !closing; index += 1) {
        const raw = feed.items[index];
        if (!matches(raw, source, category, job.query)) { job.skipped += 1; continue; }
        candidates += 1;
        try {
          const imageUrl = httpUrl(raw.imageUrl, "清单图片地址");
          if (!source.allowedImageHosts.includes(imageUrl.host.toLowerCase())) throw fault("图片地址不在此来源的允许主机列表", "GALLERY_SOURCE_HOST");
          // Feed credentials are never forwarded to a different host's image endpoint.
          const headers = imageUrl.origin === new URL(source.url).origin ? source.headers : {};
          const { bytes, mime } = await download(imageUrl.href, settings.limits.maxImageBytes, headers);
          const info = imageInfo(bytes);
          if (mime && mime !== info.mime && mime !== "application/octet-stream") throw fault("图片 MIME 类型与文件头不一致", "GALLERY_IMAGE");
          const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
          const existing = state.items.find((item) => item.sha256 === sha256 && item.categoryId === category.id);
          if (existing) { job.duplicates += 1; if (!job.imageIds.includes(existing.id)) job.imageIds.push(existing.id); }
          else {
            // One physical content file can be indexed under several categories without duplicating its bytes.
            const filename = path.join(imagesDir, `${sha256}.${info.extension}`);
            if (!fs.existsSync(filename)) {
              const temporary = filename + ".tmp";
              fs.writeFileSync(temporary, bytes, { mode: 0o600 }); fs.renameSync(temporary, filename);
            }
            const tags = [...new Set([...(Array.isArray(raw.tags) ? raw.tags : []).map((word) => clean(word, 80)), category.name, ...category.tags].filter(Boolean))].slice(0, 40);
            const record = {
              id: crypto.createHash("sha256").update(sha256 + ":" + category.id).digest("hex"),
              title: clean(raw.title) || `${category.name}图片`, categoryId: category.id, tags, tagSource: "source+category-rules",
              sourceId: source.id, sourceUrl: publicUrl(raw.sourceUrl), creator: clean(raw.creator, 300) || source.creator,
              license: clean(raw.license, 300) || source.license || "未知", licenseUrl: publicUrl(raw.licenseUrl) || source.licenseUrl,
              width: info.width, height: info.height, bytes: bytes.length, sha256, extension: info.extension,
              createdAt: new Date().toISOString(),
            };
            state.items.push(record);
            if (!job.imageIds.includes(record.id)) job.imageIds.push(record.id);
            job.added += 1;
          }
        } catch (error) {
          if (closing) break;
          addError(job, error, source.id, `items[${index}]`);
        }
        job.processed += 1; job.updatedAt = new Date().toISOString(); persist();
      }
    }
    job.status = closing ? "interrupted" : job.failed ? (job.added || job.duplicates ? "partial" : "failed") : "succeeded";
    if (closing && job.errors.length < 50) job.errors.push({ code: "GALLERY_INTERRUPTED", message: "服务器停止，已入库记录保留；重新采集会跳过重复内容" });
    job.updatedAt = job.finishedAt = new Date().toISOString(); persist();
  }
  function drain() {
    if (working || closing) return;
    const next = state.jobs.find((job) => job.status === "queued");
    if (!next) return;
    working = runJob(next).catch((error) => {
      next.status = "failed"; next.updatedAt = next.finishedAt = new Date().toISOString();
      addError(next, fault(error.code === "ENOSPC" ? "图库磁盘空间不足" : "采集任务无法继续，请检查服务器存储", "GALLERY_STORAGE", 500));
      try { persist(); } catch { /* Preserve original catalogue when storage is unavailable. */ }
    }).finally(() => { working = null; if (!closing) setImmediate(drain); });
  }
  function collect(input) {
    if (closing) throw fault("图库服务器正在停止", "GALLERY_STOPPING", 503);
    const categoryId = id(input?.categoryId);
    if (!settings.categories.some((entry) => entry.id === categoryId)) throw fault("分类不存在，请先配置分类", "GALLERY_CATEGORY", 404);
    if (!activeSources().some((source) => !source.categoryIds.length || source.categoryIds.includes(categoryId))) throw fault("此分类尚未配置启用并确认可信的 JSON 图片来源", "GALLERY_NO_SOURCE", 409);
    const limit = integer(input.limit, Math.min(30, settings.limits.maxItemsPerJob), 1, settings.limits.maxItemsPerJob, "单次采集数量");
    if (state.jobs.filter((job) => ["queued", "running"].includes(job.status)).length >= settings.limits.maxQueuedJobs) throw fault("采集队列已满，请等待现有任务结束", "GALLERY_BUSY", 429);
    const now = new Date().toISOString();
    const job = { id: crypto.randomUUID(), categoryId, query: clean(input.query), limit, status: "queued", createdAt: now, updatedAt: now,
      processed: 0, added: 0, duplicates: 0, skipped: 0, failed: 0, imageIds: [], errors: [] };
    state.jobs.push(job);
    while (state.jobs.length > settings.limits.maxJobs) {
      const index = state.jobs.findIndex((entry) => !["queued", "running"].includes(entry.status));
      if (index < 0) break;
      state.jobs.splice(index, 1);
    }
    persist(); setImmediate(drain);
    return JSON.parse(JSON.stringify(job));
  }
  function json(response, status, value) {
    const body = JSON.stringify(value);
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }); response.end(body);
  }
  async function bodyJson(request) {
    let size = 0; const chunks = [];
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 8192) throw fault("采集请求超出 8 KB", "GALLERY_INPUT", 413);
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw fault("采集请求须为 JSON", "GALLERY_INPUT"); }
  }
  function authorized(request) {
    if (!settings.token) return true;
    const received = Buffer.from(request.headers.authorization || "");
    const expected = Buffer.from("Bearer " + settings.token);
    return received.length === expected.length && crypto.timingSafeEqual(received, expected);
  }
  const server = http.createServer(async (request, response) => {
    try {
      if (!authorized(request)) throw fault("图库服务器鉴权失败", "GALLERY_AUTH", 401);
      const url = new URL(request.url, "http://gallery.local");
      const route = url.pathname;
      if (request.method === "GET" && route === "/api/gallery/categories") return json(response, 200, { ok: true, categories: settings.categories.map((entry) => ({ id: entry.id, name: entry.name, count: state.items.filter((item) => item.categoryId === entry.id).length })) });
      if (request.method === "GET" && route === "/api/gallery/images") {
        const page = integer(url.searchParams.get("page") ?? undefined, 1, 1, 100000, "页码"), pageSize = integer(url.searchParams.get("pageSize") ?? undefined, 24, 1, 100, "每页数量");
        const category = clean(url.searchParams.get("category"), 160), query = clean(url.searchParams.get("q")).toLocaleLowerCase(), imageId = clean(url.searchParams.get("id"), 160);
        const items = state.items.filter((item) => (!imageId || item.id === imageId) && (!category || item.categoryId === category) && (!query || [item.title, ...item.tags, item.creator].join(" ").toLocaleLowerCase().includes(query))).slice().reverse();
        return json(response, 200, { ok: true, items: items.slice((page - 1) * pageSize, page * pageSize).map(publicItem), total: items.length, page, pageSize });
      }
      const fileMatch = route.match(/^\/api\/gallery\/images\/([A-Za-z0-9_-]+)\/file$/);
      if (request.method === "GET" && fileMatch) {
        const item = state.items.find((entry) => entry.id === fileMatch[1]);
        if (!item) throw fault("图片记录不存在", "GALLERY_NOT_FOUND", 404);
        let bytes;
        try { bytes = fs.readFileSync(path.join(imagesDir, `${item.sha256}.${item.extension}`)); }
        catch { throw fault("图片原文件不可读取，请检查图库存储", "GALLERY_STORAGE", 404); }
        const info = imageInfo(bytes);
        response.writeHead(200, { "Content-Type": info.mime, "Content-Length": bytes.length, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" }); return response.end(bytes);
      }
      if (request.method === "POST" && route === "/api/gallery/collections") return json(response, 202, { ok: true, job: collect(await bodyJson(request)) });
      const jobMatch = route.match(/^\/api\/gallery\/collections\/([A-Za-z0-9_-]+)$/);
      if (request.method === "GET" && jobMatch) {
        const job = state.jobs.find((entry) => entry.id === jobMatch[1]);
        if (!job) throw fault("采集任务不存在或已超过保留数量", "GALLERY_NOT_FOUND", 404);
        return json(response, 200, { ok: true, job });
      }
      throw fault("图库接口不存在", "GALLERY_NOT_FOUND", 404);
    } catch (error) {
      if (!response.headersSent) json(response, error.status || 500, { ok: false, code: error.code?.startsWith("GALLERY_") ? error.code : "GALLERY_SERVER", error: error.code?.startsWith("GALLERY_") ? error.message : "图库服务器内部错误", retryable: false });
      else response.destroy();
    }
  });
  server.requestTimeout = 15000; server.headersTimeout = 10000;
  function schedule() {
    for (const entry of settings.schedules) {
      const timer = setInterval(() => {
        if (closing || state.jobs.some((job) => job.categoryId === entry.categoryId && ["queued", "running"].includes(job.status))) return;
        try { collect(entry); } catch { /* No source / queue unavailable: next configured interval can try again. */ }
      }, entry.intervalMinutes * 60000);
      timer.unref(); timers.push(timer);
    }
  }
  return {
    server,
    async listen() {
      await new Promise((resolve, reject) => { server.once("error", reject); server.listen(settings.port, settings.host, () => { server.removeListener("error", reject); resolve(); }); });
      schedule(); return server.address();
    },
    async close() {
      closing = true; for (const timer of timers) clearInterval(timer);
      for (const controller of controllers) controller.abort();
      if (working) await working;
      for (const job of state.jobs) if (job.status === "queued") { job.status = "interrupted"; job.updatedAt = job.finishedAt = new Date().toISOString(); }
      persist();
      if (server.listening) {
        server.closeIdleConnections?.();
        const completion = new Promise((resolve) => server.close(resolve));
        server.closeAllConnections?.(); await completion;
      }
    },
  };
}

if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const configIndex = args.indexOf("--config"), dataIndex = args.indexOf("--data");
    const configFile = configIndex >= 0 ? args[configIndex + 1] : process.env.GALLERY_CONFIG;
    const config = configFile ? JSON.parse(fs.readFileSync(path.resolve(configFile), "utf8")) : {};
    if (process.env.GALLERY_TOKEN) config.token = process.env.GALLERY_TOKEN;
    const gallery = createGalleryServer({ config, dataDir: dataIndex >= 0 ? args[dataIndex + 1] : process.env.GALLERY_DATA_DIR || path.join(process.cwd(), "gallery-data") });
    const address = await gallery.listen();
    console.log(`图库服务器已监听 ${typeof address === "object" ? address.address + ":" + address.port : address}；分类 ${config.categories?.length || 0}；已启用周期计划 ${(config.schedules || []).filter((entry) => entry.enabled === true).length} 个。`);
    let stopping = false;
    const stop = async () => { if (stopping) return; stopping = true; try { await gallery.close(); } catch { process.exitCode = 1; } };
    process.on("SIGINT", stop); process.on("SIGTERM", stop);
  })().catch((error) => { console.error(error.code?.startsWith("GALLERY_") ? error.message : "图库服务器启动失败，请检查配置与存储权限"); process.exitCode = 1; });
}

module.exports = { createGalleryServer, normalizeConfig, imageInfo };
