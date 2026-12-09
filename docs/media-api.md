# 图片与图文处理接口

图文工作台通过桌面应用的 Electron IPC 调用 HTTP 服务。它是客户端适配器，**不会启动或部署公共 API 服务器**。本文中的 `https://media.example.com` 和 `http://127.0.0.1:8000` 是接入示例，需替换成你已有的服务地址。

## 配置自己的服务

在「AI 配置 → 图片与图文处理接口」选择处理能力，分别保存以下三套配置：

| 能力 | operation | 输入 | 成功结果 |
| --- | --- | --- | --- |
| 图片生成 | `generate` | 文字要求，不上传参考图 | 图片 |
| 图文改图 | `edit` | 文字要求和 1 张原图 | 修改后的图片 |
| 图片解读 | `analyze` | 文字要求和 1–4 张原图 | 解读文本 |

每套配置都有独立的协议、地址、模型、鉴权方式、API Key 和超时。可以把三种能力接到同一服务，也可以使用不同服务商；**不会借用文本 AI 的密钥或模型**。

1. 选择「OpenAI 兼容」或「自定义 HTTP（JSON）」。
2. 填写接口地址和支持该操作的模型 ID。改图需要服务支持图像编辑，解读需要支持图片输入；只有文字能力的模型不能替代。
3. 有鉴权时选择 `Bearer API Key` 并填写该操作的图片密钥。自有、本地免鉴权服务可选「无鉴权」，此时不发送 `Authorization`。
4. 设置 10–600 秒的请求超时，默认 180 秒，点击「保存图片接口」。保存和读取配置不会调用图片模型。

地址只接受 HTTP(S)，不允许 URL 账号密码、查询参数或片段。需要鉴权时使用 Bearer 请求头；目前不提供自定义请求头、查询参数密钥或任意请求体模板。

配置存入 Electron `userData` 目录的 `ai-config.json`。地址、模型等设置保存在配置中；各操作的密钥通过 Electron `safeStorage` 加密保存。界面只收到 `hasApiKey` 等状态，不读取已保存的原始密钥。密钥留空表示保留原值，勾选清除可移除对应操作的密钥；清除后 Bearer 操作需要重新配置才能调用。系统安全存储不可用时会拒绝保存凭据。

## OpenAI 兼容协议

地址按当前操作补全端点：

| 填入地址 | `generate` 实际请求 | `edit` 实际请求 | `analyze` 实际请求 |
| --- | --- | --- | --- |
| `https://media.example.com` | `/v1/images/generations` | `/v1/images/edits` | `/v1/chat/completions` |
| `https://media.example.com/v1` | `/v1/images/generations` | `/v1/images/edits` | `/v1/chat/completions` |
| `https://media.example.com/api/v3` | `/api/v3/images/generations` | `/api/v3/images/edits` | `/api/v3/chat/completions` |

如果已填入以 `/images/generations`、`/images/edits` 或 `/chat/completions` 结尾的完整端点，则保持该地址，不再次拼路径。请为每种能力填写正确的端点，客户端不会把生成端点自动改成编辑端点。

鉴权方式为 Bearer 时发送：

```http
Authorization: Bearer YOUR_MEDIA_API_KEY
```

### 图片生成

`POST /v1/images/generations`，`Content-Type: application/json`，实际请求体示例：

```json
{
  "model": "your-image-model",
  "prompt": "为一篇介绍太阳能的科普文章制作横向配图，不添加文字。",
  "size": "1536x1024",
  "n": 1
}
```

目前每次请求生成 1 张，不附加 `response_format`、`quality`、`style` 等服务商专用参数。输出尺寸可选 `auto`、`1024x1024`、`1536x1024`、`1024x1536`、`1792x1024`、`1024x1792`；具体模型支持哪些尺寸由服务商决定。

### 图文改图

`POST /v1/images/edits` 使用 **multipart/form-data**，不是 JSON。由客户端自动生成 multipart boundary，包含以下表单字段：

| 字段 | 示例值 |
| --- | --- |
| `model` | `your-image-edit-model` |
| `prompt` | `保留产品外观，将背景改为纯白。` |
| `size` | `1024x1024` |
| `n` | `1` |
| `image` | 原图二进制文件，例如 `input.png`，附图片 MIME 类型 |

每次编辑 1 张原图，目前不发送 mask，也不实现上传图片后的异步任务轮询。若你的服务只接受 JSON 图片输入，使用下一节的「自定义 HTTP」协议。

### 图片解读

`POST /v1/chat/completions`，`Content-Type: application/json`，实际多模态请求示例：

```json
{
  "model": "your-vision-model",
  "stream": false,
  "messages": [
    {
      "role": "user",
      "content": [
        { "type": "text", "text": "描述这张图片中的主体和构图，给出一段适合正文的图片说明。" },
        {
          "type": "image_url",
          "image_url": {
            "url": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lF8AAAAASUVORK5CYII="
          }
        }
      ]
    }
  ]
}
```

上面的 data URL 是完整的 1×1 PNG 测试数据，实际使用时由所选原图替换。多张图片会依次附在同一个 `content` 数组中。目前不发送流式请求、`temperature` 或 Token 上限参数。

## 自定义 HTTP 协议

选择此协议时，必须填写你的服务的**完整处理端点**，例如 `http://127.0.0.1:8000/media/process`。客户端向该地址 POST JSON，不自动补 `/v1` 或操作路径。三套配置可以使用同一个端点，由 `operation` 分流，也可以分别填写不同地址。

实际改图请求示例：

```json
{
  "operation": "edit",
  "model": "your-custom-model",
  "prompt": "保留产品外观，将背景改为纯白。",
  "images": [
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lF8AAAAASUVORK5CYII="
  ],
  "size": "1024x1024",
  "n": 1,
  "request_id": "4835609b-b243-4d38-971c-75aeabf1c620"
}
```

`generate` 使用相同字段，但 `operation` 为 `generate`，`images` 为 `[]`。`analyze` 使用 `operation: "analyze"`，`images` 为 1–4 个 data URL。即使是解读，自定义请求仍带 `size` 和 `n`；服务端可以忽略不适用字段。

`request_id` 是本次桌面请求的标识，适合你的服务记录和查账。客户端目前不会调用状态查询或异步任务轮询接口；服务需要在这次 HTTP 响应中返回最终图片或文本。服务端如需支持幂等，可使用该字段实现，但客户端不能保证第三方服务具备幂等能力。

## 服务端响应格式

HTTP 响应须为 JSON。图片生成、编辑必须返回至少一张可用图片；解读必须返回非空文本。下面列出的格式，OpenAI 兼容和自定义 HTTP 都会经过同一个结果适配器。

### 图片

返回图片 URL：

```json
{
  "data": [
    {
      "url": "https://media.example.com/results/image.png",
      "revised_prompt": "配图说明"
    }
  ]
}
```

返回 PNG Base64，不含 `data:` 前缀：

```json
{
  "data": [
    {
      "b64_json": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lF8AAAAASUVORK5CYII=",
      "caption": "1×1 测试图片"
    }
  ]
}
```

也接受 `images` 数组：

```json
{
  "images": [
    "https://media.example.com/results/first.png",
    {
      "image_url": { "url": "https://media.example.com/results/second.png" },
      "caption": "第二张图片"
    }
  ]
}
```

数组元素可以是 HTTP(S) URL、完整图片 data URL，或者包含 `url`、`image_url`（字符串或 `{ "url": "..." }`）、`b64_json` 的对象。说明文字优先取 `revised_prompt`，其次取 `caption`。`b64_json` 按 PNG 处理；其他格式建议返回正确 MIME 类型的完整 data URL。

如果 `data` 和 `images` 同时是数组，优先使用 `data`。单次最多适配前 8 张图片；工作台会话最多保留 24 张预览。仅返回任务 ID、原始图片二进制、`output[]` 或服务商其他专用结构时，需要由你自己的服务先转换成上述格式。

### 解读文本

最简单的响应：

```json
{ "text": "图片主体是一只放在浅色桌面上的白色杯子，光线来自左上方。" }
```

兼容字段按以下顺序查找：

1. `choices[0].message.content`
2. `text`
3. `analysis`
4. `result` 为字符串时使用 `result`，否则使用 `result.text`
5. `data.text`

`content` 也可以是字符串／文本块数组，例如：

```json
{
  "choices": [
    {
      "message": {
        "content": [
          { "type": "text", "text": "主体：白色杯子。" },
          { "type": "text", "text": "构图：居中，背景简洁。" }
        ]
      }
    }
  ]
}
```

字段优先级使用“第一个非 null／undefined 值”，高优先级字段若是空字符串，不会再尝试低优先级字段。服务端应返回一个明确的非空文本字段。解读结果最多保留 50000 个字符。

### 错误

非 2xx HTTP 状态、顶层 `error`，或 `ok: false` 都会按失败处理。例如：

```json
{
  "error": {
    "message": "该模型不支持当前输出尺寸"
  }
}
```

错误详情优先读取 `error.message`、`error`、`message`、`detail`。客户端会隐藏本次 API Key，不自动重试。服务端应返回明确的错误消息，避免在错误正文中回显密钥和完整输入图片。

## 图片工作流与费用

- 在图文工作台上传原图或从「我的图库」载入，填写文字要求、选择尺寸，勾选本次发送确认后再点击处理。界面显示当前配置的协议、模型与服务域名；不会在进入页面、保存配置或切换能力时自动生成图片。
- 原图接受 PNG、JPEG、WebP data URL，每张解码后最多 10 MB。HTTP JSON 响应最多 32 MB；返回的内联图片也按每张 10 MB 检查。
- 图片处理实际费用由所选服务商决定，项目没有把某个固定图片价格作为扣费规则，也不保证免费额度。Token 上限或器灵文本预算不覆盖这些独立图片请求。
- 本地裁剪、缩放和 JPEG 压缩不调用图片 API，没有 AI 接口费用。裁剪为居中裁剪，不放大原图；最长边可设 256–4096 px，JPEG 质量为 0.4–1，透明区域填白色。处理远程结果时需要先下载图片。
- 结果可保存到「我的图库」，再用于正文插图或文章封面。选择「用于文章」会先下载／落盘并保存图库，再通过回调交给当前作品，避免直接依赖服务商的短效图片 URL。下载结果图不附带图片 API 的 Bearer 密钥，因此服务返回的 URL 需要能直接访问，例如带有效签名的下载地址。
- 超时、网络中断或点击「停止等待」后不会自动重试，也不会继续采用返回结果。停止等待不等于取消服务商的上游生成任务；上游可能仍处理并计费，请先核对原调用记录再决定是否重新提交。

## 桌面开发接口

这些方法由 `electron/preload.cjs` 提供给桌面渲染进程，不是远程 HTTP 路由：

| 方法 | 用途 |
| --- | --- |
| `window.wangaohui.mediaConfigRead()` | 读取三种能力的公开配置与是否已保存密钥 |
| `window.wangaohui.mediaConfigSave(payload)` | 保存指定 `operation` 的配置；`apiKey` 留空保留，`clearApiKey: true` 清除 |
| `window.wangaohui.mediaRun(payload)` | 发起一次显式确认的调用，要求 `requestId`、`operation`、`prompt`、`confirmed: true` |
| `window.wangaohui.mediaCancel({ requestId })` | 停止该桌面请求的等待 |

`mediaRun` 的成功返回包含 `ok: true`、`operation`、`provider`、`model`、`images: [{ url, caption }]` 和 `text`。失败返回 `ok: false`、`error`、`code`、`retryable: false`。同一窗口不并发提交多个媒体请求，也不重复使用已经提交的请求 ID。

`MediaStudio`／`MediaWorkbench` 提供 `onUseImage({ url, caption })` 回调，以及 `onOpenConfig()`。正文／封面用途由应用工作流决定；回调收到的是已经保存的图片地址。

可运行 `node scripts/media-check.cjs` 检查本地 HTTP mock、加密配置隔离、生成／编辑／解读参数、错误、取消和超时。此测试不调用真实付费服务。
