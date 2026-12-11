"use strict";

const fs = require("node:fs");
const path = require("node:path");
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const DEFAULTS = { baseUrl: "", auth: "none", timeout: 30 };

function fault(message, code = "GALLERY_ERROR") {
  return Object.assign(new Error(message), { code, retryable: false });
}
function text(value, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function identifier(value) {
  const id = typeof value === "object" && value ? value.id : value;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(id)) throw fault("图库记录标识不正确", "GALLERY_INPUT");
  return id;
}
function normalize(input) {
  const baseUrl = text(input.baseUrl, 2000);
  if (baseUrl) {
    let url;
    try { url = new URL(baseUrl); } catch { throw fault("图库服务器须为完整的 HTTP(S) 地址", "GALLERY_CONFIG"); }
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw fault("图库服务器地址不能包含账号、查询参数或片段", "GALLERY_CONFIG");
  }
  if (!["none", "bearer"].includes(input.auth)) throw fault("请选择图库鉴权方式", "GALLERY_CONFIG");
  const timeout = Number(input.timeout ?? 30);
  if (!Number.isInteger(timeout) || timeout < 5 || timeout > 120) throw fault("图库请求超时须为 5–120 秒", "GALLERY_CONFIG");
  return { baseUrl: baseUrl.replace(/\/+$/, ""), auth: input.auth, timeout };
}
async function limitedBytes(response, maximum) {
  if (Number(response.headers.get("content-length")) > maximum) throw fault("图库响应超出允许大小", "GALLERY_RESPONSE");
  if (!response.body?.getReader) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > maximum) throw fault("图库响应超出允许大小", "GALLERY_RESPONSE");
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let count = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.length;
      if (count > maximum) throw fault("图库响应超出允许大小", "GALLERY_RESPONSE");
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  } finally { await reader.cancel().catch(() => {}); }
}
function imageMime(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && bytes.toString("ascii", 12, 16) === "IHDR") return "image/png";
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 20 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  throw fault("图库返回的内容不是 PNG、JPEG 或 WebP 图片", "GALLERY_IMAGE");
}
function cleanItem(item) {
  if (!item || typeof item !== "object") throw fault("图库记录格式不正确", "GALLERY_RESPONSE");
  const out = {
    id: identifier(item.id), title: text(item.title), categoryId: text(item.categoryId, 160),
    tags: Array.isArray(item.tags) ? item.tags.slice(0, 40).map((tag) => text(tag, 80)).filter(Boolean) : [],
    tagSource: text(item.tagSource, 100), sourceUrl: text(item.sourceUrl, 2000), creator: text(item.creator, 300),
    license: text(item.license, 300) || "未知", licenseUrl: text(item.licenseUrl, 2000), createdAt: text(item.createdAt, 100),
  };
  for (const key of ["width", "height", "bytes"]) if (Number.isSafeInteger(item[key]) && item[key] > 0) out[key] = item[key];
  if (typeof item.sha256 === "string" && /^[a-f0-9]{64}$/.test(item.sha256)) out.sha256 = item.sha256;
  return out;
}
function cleanJob(job, redact) {
  if (!job || typeof job !== "object" || !["queued", "running", "succeeded", "partial", "failed", "interrupted"].includes(job.status))
    throw fault("图库采集任务格式不正确", "GALLERY_RESPONSE");
  const out = { id: identifier(job.id), categoryId: text(job.categoryId, 160), query: text(job.query), status: job.status };
  for (const key of ["createdAt", "updatedAt", "startedAt", "finishedAt"]) if (job[key]) out[key] = text(job[key], 100);
  for (const key of ["limit", "processed", "added", "duplicates", "skipped", "failed"]) out[key] = Math.max(0, Number(job[key]) || 0);
  out.imageIds = [...new Set((Array.isArray(job.imageIds) ? job.imageIds : []).slice(0, 500).map(identifier))];
  out.errors = (Array.isArray(job.errors) ? job.errors : []).slice(0, 50).map((error) => ({
    sourceId: text(error?.sourceId, 160), item: text(error?.item, 160), code: text(error?.code, 100), message: redact(error?.message),
  }));
  return out;
}
function createGalleryClient({ configPath, safeStorage, fetch: fetcher = (...args) => fetch(...args) } = {}) {
  if (!configPath) throw fault("缺少图库配置保存路径", "GALLERY_CONFIG");
  function stored() {
    try {
      const data = JSON.parse(fs.readFileSync(configPath, "utf8"));
      if (data.version !== 1 || !data.settings || typeof data.encryptedKey !== "string") throw Error();
      return { settings: normalize(data.settings), encryptedKey: data.encryptedKey };
    } catch (error) {
      if (error.code === "ENOENT") return { settings: { ...DEFAULTS }, encryptedKey: "" };
      throw fault("图库配置文件无法读取，请检查本机配置", "GALLERY_CONFIG");
    }
  }
  function secure() {
    if (!safeStorage?.isEncryptionAvailable?.() || safeStorage.getSelectedStorageBackend?.() === "basic_text")
      throw fault("系统安全存储不可用，无法保存或使用图库密钥", "GALLERY_SECRET");
  }
  function readConfig() {
    const data = stored();
    return { ok: true, ...data.settings, hasApiKey: !!data.encryptedKey };
  }
  function saveConfig(input = {}) {
    const previous = stored();
    const settings = normalize({ ...previous.settings, ...input });
    let encryptedKey = previous.encryptedKey;
    const previousOrigin = previous.settings.baseUrl ? new URL(previous.settings.baseUrl).origin : '';
    const nextOrigin = settings.baseUrl ? new URL(settings.baseUrl).origin : '';
    if (previousOrigin !== nextOrigin) encryptedKey = '';
    if (input.clearApiKey === true) encryptedKey = "";
    else if (input.apiKey !== undefined && input.apiKey !== "") {
      if (typeof input.apiKey !== "string" || input.apiKey.length > 10000 || /[\r\n\0]/.test(input.apiKey) || !input.apiKey.trim())
        throw fault("图库密钥格式不正确", "GALLERY_CONFIG");
      secure();
      encryptedKey = safeStorage.encryptString(input.apiKey.trim()).toString("base64");
    }
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const temporary = configPath + ".tmp";
    fs.writeFileSync(temporary, JSON.stringify({ version: 1, settings, encryptedKey }, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, configPath);
    return readConfig();
  }
  async function request(route, { method = "GET", body, binary = false } = {}) {
    const data = stored();
    if (!data.settings.baseUrl) throw fault("请先配置图库服务器", "GALLERY_CONFIG");
    let key = "";
    if (data.settings.auth === "bearer") {
      if (!data.encryptedKey) throw fault("请保存图库服务器的 API Key", "GALLERY_CONFIG");
      secure();
      try { key = safeStorage.decryptString(Buffer.from(data.encryptedKey, "base64")); }
      catch { throw fault("图库密钥无法解密，请重新保存", "GALLERY_SECRET"); }
    }
    const redact = (value) => {
      let result = String(value || "图库请求失败");
      if (key) result = result.split(key).join("[已隐藏]");
      return result.replace(/Bearer\s+[^\s"<>]+/gi, "Bearer [已隐藏]").slice(0, 400);
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), data.settings.timeout * 1000);
    try {
      const root = data.settings.baseUrl.replace(/\/api\/gallery$/, "");
      const response = await fetcher(root + "/api/gallery" + route, {
        method, redirect: "error", signal: controller.signal,
        headers: { Accept: binary ? "image/png,image/jpeg,image/webp" : "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const bytes = await limitedBytes(response, binary && response.ok ? MAX_IMAGE_BYTES : MAX_JSON_BYTES);
      if (binary && response.ok) return { bytes, mime: imageMime(bytes) };
      let result;
      try { result = JSON.parse(bytes.toString("utf8")); } catch { throw fault(`图库服务器返回无法解析的内容（HTTP ${response.status}）`, "GALLERY_RESPONSE"); }
      if (!response.ok || result?.ok === false || result?.error) {
        const error = typeof result?.error === "string" ? result.error : result?.error?.message || result?.message;
        throw fault(`图库服务器 HTTP ${response.status}：${redact(error)}`, /^GALLERY_[A-Z_]+$/.test(result?.code) ? result.code : "GALLERY_HTTP");
      }
      return { result, redact };
    } catch (error) {
      if (controller.signal.aborted) throw fault("图库请求超时，请查询原采集任务状态后再决定是否重试", "GALLERY_TIMEOUT");
      if (error.code?.startsWith("GALLERY_")) throw error;
      throw fault("图库服务器连接失败，请检查地址和网络；采集提交结果未知时先核对原任务", "GALLERY_NETWORK");
    } finally { clearTimeout(timer); }
  }
  return {
    readConfig, saveConfig,
    async categories() {
      if (!stored().settings.baseUrl) return { ok: true, configured: false, categories: [], notice: "请先配置图库服务器" };
      const { result } = await request("/categories");
      if (!Array.isArray(result?.categories)) throw fault("图库分类响应格式不正确", "GALLERY_RESPONSE");
      return { ok: true, configured: true, categories: result.categories.map((item) => ({ id: identifier(item.id), name: text(item.name, 160), count: Math.max(0, Number(item.count) || 0) })) };
    },
    async search(input = {}) {
      const page = Number(input.page ?? 1), pageSize = Number(input.pageSize ?? 24);
      if (!Number.isInteger(page) || page < 1 || page > 100000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100)
        throw fault("图库分页参数不正确", "GALLERY_INPUT");
      if (!stored().settings.baseUrl) return { ok: true, configured: false, items: [], total: 0, page, pageSize, notice: "请先配置图库服务器" };
      const query = new URLSearchParams({ q: text(input.q), category: text(input.category, 160), page: String(page), pageSize: String(pageSize) });
      const { result } = await request("/images?" + query);
      if (!Array.isArray(result?.items) || !Number.isSafeInteger(result.total) || result.total < 0) throw fault("图库列表响应格式不正确", "GALLERY_RESPONSE");
      return { ok: true, configured: true, items: result.items.slice(0, pageSize).map(cleanItem), total: result.total, page, pageSize };
    },
    async collect(input = {}) {
      const categoryId = identifier(input.categoryId), query = text(input.query), limit = input.limit === undefined ? undefined : Number(input.limit);
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 500)) throw fault("每次采集数量须为 1–500", "GALLERY_INPUT");
      const { result, redact } = await request("/collections", { method: "POST", body: { categoryId, query, ...(limit !== undefined ? { limit } : {}) } });
      return { ok: true, job: cleanJob(result.job, redact) };
    },
    async job(input) {
      const { result, redact } = await request("/collections/" + identifier(input));
      return { ok: true, job: cleanJob(result.job, redact) };
    },
    async readImage(input) {
      const id = identifier(input);
      const [{ bytes, mime }, metadata] = await Promise.all([
        request("/images/" + id + "/file", { binary: true }),
        request("/images?id=" + id + "&page=1&pageSize=1").catch(() => null),
      ]);
      const rawItem = metadata?.result?.items?.find((entry) => entry?.id === id);
      return { ok: true, id, dataUrl: `data:${mime};base64,${bytes.toString("base64")}`, mime, bytes: bytes.length, ...(rawItem ? { item: cleanItem(rawItem) } : {}) };
    },
  };
}

module.exports = { createGalleryClient, DEFAULT_GALLERY_SETTINGS: DEFAULTS };
