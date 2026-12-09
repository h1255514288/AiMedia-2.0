"use strict";

const OPERATIONS = ["generate", "edit", "analyze"];
const LABELS = { generate: "图片生成", edit: "图文改图", analyze: "图片解读" };
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const SIZES = ["auto", "1024x1024", "1536x1024", "1024x1536", "1792x1024", "1024x1792"];
const DEFAULT_MEDIA_SETTINGS = { provider: "openai", baseUrl: "", model: "", auth: "bearer", timeout: 180 };

function fault(message, code = "MEDIA_ERROR") {
  return Object.assign(new Error(message), { code, retryable: false });
}
function operationOf(value) {
  if (!OPERATIONS.includes(value)) throw fault("请选择图片生成、图文改图或图片解读", "MEDIA_OPERATION");
  return value;
}
function endpoint(value) {
  let url;
  try { url = new URL(value); } catch { throw fault("图片接口须为完整的 HTTP(S) 地址", "MEDIA_CONFIG"); }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw fault("图片接口须为无账号、查询参数和片段的 HTTP(S) 地址", "MEDIA_CONFIG");
  return url.toString().replace(/\/+$/, "");
}
function normalizeMediaSettings(input = {}) {
  if (!input || typeof input !== "object") throw fault("图片服务配置不正确", "MEDIA_CONFIG");
  const next = { ...DEFAULT_MEDIA_SETTINGS };
  if (!["openai", "custom"].includes(input.provider)) throw fault("请选择图片接口协议", "MEDIA_CONFIG");
  if (!["bearer", "none"].includes(input.auth)) throw fault("请选择图片接口鉴权方式", "MEDIA_CONFIG");
  next.provider = input.provider;
  next.auth = input.auth;
  next.baseUrl = typeof input.baseUrl === "string" && input.baseUrl.trim() ? endpoint(input.baseUrl.trim()) : "";
  next.model = typeof input.model === "string" ? input.model.trim() : "";
  if (next.model.length > 200 || /[\r\n\0]/.test(next.model)) throw fault("图片模型名称不正确", "MEDIA_CONFIG");
  if (!!next.baseUrl !== !!next.model) throw fault("请同时填写图片接口地址和模型名称", "MEDIA_CONFIG");
  next.timeout = Number(input.timeout ?? 180);
  if (!Number.isInteger(next.timeout) || next.timeout < 10 || next.timeout > 600)
    throw fault("图片请求超时须为 10–600 秒的整数", "MEDIA_CONFIG");
  return next;
}
function mediaUrl(settings, operation) {
  const base = endpoint(settings.baseUrl);
  if (settings.provider === "custom") return base;
  const suffix = operation === "analyze" ? "/chat/completions" : operation === "edit" ? "/images/edits" : "/images/generations";
  // An entered endpoint is authoritative. A root URL gets the standard v1 path.
  if (/\/(?:images\/(?:generations|edits)|chat\/completions)$/.test(new URL(base).pathname)) return base;
  return base + (new URL(base).pathname === "/" || new URL(base).pathname === "" ? "/v1" : "") + suffix;
}
function imageData(value) {
  if (typeof value !== "string") throw fault("请上传 PNG、JPEG 或 WebP 图片", "MEDIA_IMAGE");
  const match = value.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i);
  if (!match) throw fault("输入图片须为 PNG、JPEG 或 WebP 数据", "MEDIA_IMAGE");
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw fault("每张输入图片须小于 10 MB，请先本地压缩", "MEDIA_IMAGE");
  return { bytes, mime: match[1].toLowerCase() };
}
function safeImage(value) {
  if (typeof value !== "string") return "";
  if (value.startsWith("data:")) {
    imageData(value);
    return value;
  }
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* The provider returned no usable image URL. */ }
  return "";
}
function redact(value, secret) {
  let text = String(value || "");
  if (secret) text = text.split(secret).join("[已隐藏]");
  return text.replace(/Bearer\s+[^\s"<>]+/gi, "Bearer [已隐藏]").slice(0, 400);
}
async function readLimited(response) {
  const length = Number(response.headers.get("content-length"));
  if (length > MAX_RESPONSE_BYTES) throw fault("图片响应超过 32 MB，请降低输出尺寸后手动重试", "MEDIA_RESPONSE");
  if (!response.body?.getReader) return response.text();
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_RESPONSE_BYTES) throw fault("图片响应超过 32 MB，请降低输出尺寸后手动重试", "MEDIA_RESPONSE");
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally { await reader.cancel().catch(() => {}); }
}
function normalizeResult(data, operation, secret) {
  const candidates = Array.isArray(data.data) ? data.data : Array.isArray(data.images) ? data.images : [];
  const images = candidates.slice(0, 8).map((item) => {
    if (typeof item === "string") return { url: safeImage(item), caption: "" };
    const raw = item?.url || item?.image_url?.url || (typeof item?.image_url === "string" ? item.image_url : "") ||
      (item?.b64_json ? `data:image/png;base64,${item.b64_json}` : "");
    return { url: safeImage(raw), caption: redact(item?.revised_prompt || item?.caption || "", secret) };
  }).filter((item) => item.url);
  const rawText = data.choices?.[0]?.message?.content ?? data.text ?? data.analysis ??
    (typeof data.result === "string" ? data.result : data.result?.text) ?? data.data?.text;
  const text = typeof rawText === "string" ? rawText : Array.isArray(rawText)
    ? rawText.map((part) => typeof part === "string" ? part : part?.text || "").join("\n") : "";
  if (operation === "analyze" ? !text.trim() : !images.length)
    throw fault(operation === "analyze" ? "接口未返回解读文本，请检查模型及响应格式" : "接口未返回图片，请检查模型及响应格式；已提交请求请核对服务商记录", "MEDIA_RESPONSE");
  return { images, text: secret ? text.split(secret).join("[已隐藏]").slice(0, 50000) : text.slice(0, 50000) };
}
function createMediaClient({ fetcher = (...args) => fetch(...args) } = {}) {
  return {
    async run(input, settings, apiKey = "", signal) {
      const operation = operationOf(input?.operation);
      if (input.confirmed !== true) throw fault("请先确认图片调用及服务商费用规则", "MEDIA_CONFIRM");
      const config = normalizeMediaSettings(settings);
      if (!config.baseUrl || !config.model) throw fault(`请先配置${LABELS[operation]}接口`, "MEDIA_CONFIG");
      if (config.auth === "bearer" && !apiKey) throw fault("请在图片服务配置中保存独立的 API Key", "MEDIA_CONFIG");
      const prompt = typeof input.prompt === "string" ? input.prompt.trim() : "";
      if (!prompt || prompt.length > 8000) throw fault("请填写 1–8000 字的图片提示词", "MEDIA_INPUT");
      const sourceImages = Array.isArray(input.images) ? input.images : [];
      if (operation !== "generate" && !sourceImages.length) throw fault("改图和解读需要先上传图片", "MEDIA_IMAGE");
      if (sourceImages.length > (operation === "analyze" ? 4 : operation === "edit" ? 1 : 0))
        throw fault(operation === "generate" ? "参考原图请切换到图文改图" : operation === "edit" ? "每次改图仅支持 1 张输入图" : "每次解读最多支持 4 张输入图", "MEDIA_IMAGE");
      const decoded = sourceImages.map(imageData);
      const size = input.size || "1024x1024";
      if (!SIZES.includes(size)) throw fault("请选择支持的输出尺寸", "MEDIA_INPUT");
      if (signal?.aborted) throw fault("图片请求已停止，未发起调用", "MEDIA_CANCELLED");
      const timer = new AbortController();
      const timeout = setTimeout(() => timer.abort(), config.timeout * 1000);
      const combined = signal ? AbortSignal.any([signal, timer.signal]) : timer.signal;
      let submitted = false;
      try {
        const headers = config.auth === "bearer" ? { Authorization: `Bearer ${apiKey}` } : {};
        let body;
        if (config.provider === "custom") {
          headers["Content-Type"] = "application/json";
          body = JSON.stringify({ operation, model: config.model, prompt, images: sourceImages, size, n: 1, request_id: input.requestId });
        } else if (operation === "edit") {
          body = new FormData();
          body.append("model", config.model);
          body.append("prompt", prompt);
          body.append("n", "1");
          body.append("size", size);
          body.append("image", new Blob([decoded[0].bytes], { type: decoded[0].mime }), `input.${decoded[0].mime.split("/")[1]}`);
        } else {
          headers["Content-Type"] = "application/json";
          body = JSON.stringify(operation === "analyze" ? {
            model: config.model, stream: false,
            messages: [{ role: "user", content: [{ type: "text", text: prompt }, ...sourceImages.map((url) => ({ type: "image_url", image_url: { url } }))] }],
          } : { model: config.model, prompt, size, n: 1 });
        }
        submitted = true;
        const response = await fetcher(mediaUrl(config, operation), { method: "POST", headers, body, signal: combined, redirect: "error" });
        const raw = await readLimited(response);
        let data;
        try { data = JSON.parse(raw); } catch { throw fault(`图片接口返回${response.ok ? "无法解析的内容" : ` HTTP ${response.status}`}，请核对端点与服务商调用记录`, "MEDIA_RESPONSE"); }
        if (!response.ok || data?.error || data?.ok === false) {
          const detail = data?.error?.message || data?.error || data?.message || data?.detail || "服务商拒绝请求";
          throw fault(`图片接口${response.ok ? "调用失败" : ` HTTP ${response.status}`}：${redact(typeof detail === "string" ? detail : JSON.stringify(detail), apiKey)}。本次不会自动重试。`, "MEDIA_HTTP");
        }
        if (!data || typeof data !== "object") throw fault("图片响应格式不正确", "MEDIA_RESPONSE");
        combined.throwIfAborted();
        return { ...normalizeResult(data, operation, apiKey), provider: config.provider, model: config.model, operation };
      } catch (error) {
        if (combined.aborted) throw fault(signal?.aborted
          ? "已停止等待，后续步骤已停止；已提交的请求可能仍在服务商处理和计费，请核对原调用记录"
          : "图片请求等待超时；已提交请求可能仍在处理，请核对服务商记录后再决定是否重试", signal?.aborted ? "MEDIA_CANCELLED" : "MEDIA_TIMEOUT");
        if (error.code?.startsWith("MEDIA_")) throw error;
        throw fault(`图片请求${submitted ? "连接中断，提交结果待核对" : "未提交成功"}；请检查网络及服务商调用记录，本次不会自动重试。`, "MEDIA_NETWORK");
      } finally { clearTimeout(timeout); }
    },
  };
}

module.exports = { OPERATIONS, DEFAULT_MEDIA_SETTINGS, normalizeMediaSettings, mediaUrl, imageData, createMediaClient };
