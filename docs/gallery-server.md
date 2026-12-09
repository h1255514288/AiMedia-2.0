# 本地图库与在线图库服务器

在线图库客户端位于 `electron/gallery-client.cjs`；可独立运行的参考服务器位于 `server/gallery-server.cjs`。服务器使用 Node.js 内置模块，无新增 npm 依赖。它读取管理员配置的可信 JSON 图片清单，下载图片、检查格式和尺寸、计算 SHA-256、按分类与来源标签入库，再向桌面应用提供鉴权访问。没有配置来源时返回空图库，不会搜索或抓取随机网站图片。

## 启动与接入

需要 Node.js 20 或更新版本。在项目目录运行：

```powershell
node server/gallery-server.cjs --config gallery-config.json --data E:\gallery-data
```

也可通过 `GALLERY_CONFIG`、`GALLERY_DATA_DIR` 指定上述路径。设置 `GALLERY_TOKEN` 可以覆盖配置文件中的服务器令牌。配置文件内的来源请求头可能包含私有凭据，应放在服务器私有目录中，限制操作系统文件访问权限，不要提交到代码仓库。

最小配置可以是 `{}`：仅监听 `127.0.0.1:7357`，无分类、无来源、无采集计划。以下示例需替换为你拥有或取得许可的清单服务：

```json
{
  "host": "127.0.0.1",
  "port": 7357,
  "categories": [
    { "id": "science", "name": "科学", "keywords": ["太阳能", "科学"], "tags": ["科普"] },
    { "id": "nature", "name": "自然", "keywords": ["森林", "自然"], "tags": [] }
  ],
  "sources": [
    {
      "id": "owned-photos",
      "name": "已获许可图片清单",
      "enabled": false,
      "trusted": false,
      "url": "https://images.example.com/feed.json",
      "allowedImageHosts": ["images.example.com"],
      "categoryIds": ["science", "nature"],
      "headers": {},
      "creator": "",
      "license": "",
      "licenseUrl": ""
    }
  ],
  "schedules": [
    { "enabled": false, "categoryId": "science", "query": "", "limit": 30, "intervalMinutes": 60 }
  ],
  "limits": {
    "maxItemsPerJob": 100,
    "maxImageBytes": 10485760,
    "maxFeedBytes": 2097152,
    "timeoutMs": 15000,
    "maxQueuedJobs": 10,
    "maxJobs": 500
  }
}
```

只有同时设置 `enabled: true` 和 `trusted: true` 的来源才参与采集。`trusted` 表示管理员已确认该地址和内容来源，不代表程序验证了图片版权。所有图片主机必须逐个列入 `allowedImageHosts`，精确匹配 `host[:port]`，不接受通配符。来源及图片请求都禁止自动跟随重定向；需要图片 CDN 时填入最终主机与地址。

来源清单请求头仅支持 `Authorization`、`X-Api-Key` 和 `Accept`。图片与清单地址同源时可携带相同请求头；跨源图片即使位于允许主机中，也不会收到清单凭据。需要跨源私有图片时，由你的服务提供临时下载地址或统一到同源接口。短效下载地址不会保存在图库公开元信息中。

桌面「在线图库」配置填写服务器根地址，例如 `http://127.0.0.1:7357`，也接受以 `/api/gallery` 结尾的地址。可选「无鉴权」或 Bearer API Key。桌面密钥通过 Electron `safeStorage` 加密保存，界面只收到 `hasApiKey`；留空保留，显式清除才删除。安全存储不可用时拒绝保存或解密凭据。读取图片由主进程携带服务器凭据请求，向界面返回 data URL，不把凭据放入图片链接。

密钥绑定服务器 origin（协议、主机和端口）。切换到不同 origin 或清空地址会清除旧密钥，需重新填写新服务器密钥；同 origin 下调整路径可以保留。导入正在执行时界面锁定连接设置，避免把不同服务器的文件和来源记录串在一起。

非本机监听必须配置服务器令牌；公开部署应通过 HTTPS 反向代理，设置 `GALLERY_TOKEN`，然后把 `host` 改为适用的监听地址。此服务是单进程参考实现：一个数据目录只运行一个实例；跨进程并发和共享存储请由独立服务实现。桌面应用不会自动启动或部署该服务器。

## 可信图片清单

清单必须是 JSON，含 `items` 数组：

```json
{
  "items": [
    {
      "title": "屋顶太阳能设备",
      "imageUrl": "https://images.example.com/photos/solar.jpg",
      "sourceUrl": "https://images.example.com/photos/solar",
      "creator": "已核对的作者名称",
      "license": "CC BY 4.0",
      "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
      "tags": ["太阳能", "屋顶"],
      "categoryId": "science"
    }
  ]
}
```

`imageUrl` 是实际下载地址，`sourceUrl` 是应保留的出处页面。只接收 PNG、JPEG、WebP；检查字节大小、文件签名、基本完整性与尺寸，并从文件中读取宽高，不信任清单声明的尺寸。此校验不等同于完整图像解码或恶意文件扫描。图片上限默认 10 MB，可设为 1 KB–25 MB；单次清单上限默认 2 MB，可设为 1 KB–10 MB。图片最多一亿像素，边长不超过五万像素。

`creator`、`license`、`licenseUrl` 优先取单项，再取来源配置的默认值。没有许可记录时保存为「未知」，不会自动标成可商用；相同图片的后续清单项不会覆盖已存记录的版权声明。带 `token`、`signature`、`api_key` 等敏感查询参数的出处或许可 URL 不进入公开元信息，应另填稳定的公开页面链接。

分类顺序如下：来源的 `categoryIds` 先限制可参与的分类；清单项有 `categoryId` 时按该值匹配；否则按分类 `keywords` 与标题、标签的字面匹配；分类没有关键词时可按来源声明的分类归档。采集查询 `query` 进一步匹配标题、来源标签。入库标签来自来源标签、分类名、分类配置标签，`tagSource` 固定为 `source+category-rules`。这里没有调用视觉模型，也不把这些标签描述为 AI 识图结果。

## HTTP 接口

有令牌时，所有接口（包括图片二进制）均要求 `Authorization: Bearer ...`。JSON 成功包含 `ok: true`；错误含 `ok: false`、`error`、`code`、`retryable: false`，不返回来源配置或私有请求头。

| 方法与路径 | 参数 | 结果 |
| --- | --- | --- |
| `GET /api/gallery/categories` | 无 | `{ ok, categories: [{ id, name, count }] }` |
| `GET /api/gallery/images` | `q`、`category`、`page`（默认 1）、`pageSize`（默认 24，最大 100），可选 `id` 精确过滤 | `{ ok, items, total, page, pageSize }` |
| `GET /api/gallery/images/:id/file` | 图片记录 ID | PNG、JPEG、WebP 二进制 |
| `POST /api/gallery/collections` | JSON `{ "categoryId": "science", "query": "太阳能", "limit": 30 }` | HTTP 202，`{ ok, job }` |
| `GET /api/gallery/collections/:id` | 采集任务 ID | `{ ok, job }` |

图库条目包含 `id/title/categoryId/tags/tagSource/sourceId/sourceUrl/creator/license/licenseUrl/width/height/bytes/sha256/createdAt`。客户端只向界面传递公开字段，不透传服务器扩展字段。图片使用 SHA-256 文件名存放于 `images/`；相同内容、同一分类命中去重，相同内容可在多个分类有独立记录，但共用一个物理文件。

采集按任务排队串行执行，返回的任务包含：

```json
{
  "id": "b8bf6ac1-fc48-4bd4-8ae5-133b158361b1",
  "categoryId": "science",
  "query": "太阳能",
  "limit": 30,
  "status": "partial",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "updatedAt": "2026-01-01T00:00:01.000Z",
  "processed": 3,
  "added": 1,
  "duplicates": 1,
  "skipped": 2,
  "failed": 1,
  "imageIds": ["f4d78b68c0483b47152bf737dbd978d01fa365bd257d2ab60fe592ebd476266310"],
  "errors": [{ "sourceId": "owned-photos", "item": "items[2]", "code": "GALLERY_IMAGE", "message": "只接收完整的 PNG、JPEG 或 WebP 文件" }]
}
```

任务状态为 `queued/running/succeeded/partial/failed/interrupted`。`processed` 是已尝试下载处理的候选项，`failed` 也包含清单级失败；`skipped` 是不匹配的清单项。`limit` 限制候选处理数（含失败和重复），不承诺新增数量。`imageIds` 包含本次新增与同分类去重命中的唯一记录 ID，可据此精确选择本次结果；轮询过程中该数组逐步更新。错误最多记录 50 条。没有匹配项且无错误时是成功空结果，不能解释为已下载图片。

## 周期采集与恢复

默认没有自动采集。要启用周期任务，必须在 `schedules` 中显式设 `enabled: true`，配置分类、间隔和数量，并重启服务器。首次执行在完整间隔之后；已有同分类任务排队或运行时跳过该次触发。间隔支持 1–10080 分钟。计划缺少可用来源时不抓取替代网站，等待下次间隔再检查。更改配置需要重启。

`catalog.json` 持久保存图片记录和任务，通过临时文件与重命名更新；每处理完一项就保存进度。已完成的图片在失败、停止或重启后保留；启动时将原 `queued/running` 任务标为 `interrupted`，不自动重放。人工重新采集可复用 SHA-256 去重。`partial` 表示部分成功，可以先使用 `imageIds` 中的结果，再核对错误。最近任务默认保留 500 个，终态旧记录超量才清理，图片记录不会随之删除。

上游请求超时、文件过大、格式错误、主机未允许、重定向等都有可辨识的错误码。客户端不自动重发采集 POST。若提交响应丢失，先核对服务器 `catalog.json` 中的任务或服务器日志，再决定是否重新提交；协议目前没有客户端幂等键或列出所有任务的公共接口。服务器停止会中断下载并保留已提交记录。

## 本地验证

```powershell
node scripts/gallery-check.cjs
```

该回归启动本机 HTTP fixture，检查空态、真实下载入库、来源凭据隔离、图片鉴权、加密配置、分类标签、未知版权、重复内容、部分失败、大小与超时限制、禁用重定向、持久化及重启恢复，不访问外部图片站或模型服务。
