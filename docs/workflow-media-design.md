# 章节配图与平台交付子工作流

设计日期：2026-12-09。本文只定义待实现的媒体编排和数据契约，不代表新增功能已经上线。所有示例均为设计用数据，可按 JSON 解析；其中的文件、来源和图片 ID 不表示仓库已有对应资产。

目标是让每张图回答一个明确的问题：为什么需要它、支持哪一节、从哪里取得、做过什么修改、最终插在哪里，以及平台接收的是哪个版本。

## 1. 当前能力与设计边界

| 环节 | 当前已有 | 本设计待实现 |
| --- | --- | --- |
| 图片接口 | `mediaConfigRead/Save`；`mediaRun` 的 `generate/edit/analyze`；`mediaCancel` | 按槽位拆任务、候选比较、持久运行记录和阶段恢复 |
| 原图输入 | 上传或从我的图库载入；改图 1 张，解读最多 4 张 | 按章节取图、截图请求、可替换的外部素材适配器 |
| 本地处理 | 居中裁剪、最长边缩小、JPEG 压缩；输出透明处填白 | 焦点裁切、方向校正、文字保护、独立封面／正文变体 |
| 使用结果 | 预览、保存图库、继续改图；通过 `onUseImage({url, caption})` 回填正文或封面 | 按稳定槽位和区块 ID 插入；来源、图注与署名随图保存 |
| 托管 | 从本地／远程图库选图，固定排版中插图，自动排版另选封面 | 调用媒体接口、图表渲染、按章节布图；当前托管没有这条智能媒体链 |
| 微信网页发布 | 本地／外部图片转存微信 CDN，正文换 URL 后保存草稿；转存失败阻断提交 | 跨运行转存收据、图片内容哈希去重、提交结果核验 |

当前入口在 `electron/media-client.cjs`、`electron/ipc.cjs`、`src/features/media-studio/`。现有 HTTP 协议详见 [media-api.md](media-api.md)。这是桌面 IPC 加 HTTP 服务适配器，没有已部署的公共媒体 REST 服务。

现有 `Block[]` 已有 `id`，但没有 `slotId/assetId/variantId`。现有 `StudioImage` 只有 `url/caption/usage`。托管的 `insertImages` 把图片插在正文中部，尚不能保证图片紧跟指定章节。以下扩展须实际开发后才能供任务使用。

## 2. 执行路径

```text
锁定文章版本与章节 ID
  → 建立媒体槽位
  → 取得候选：自有图／授权素材／操作截图／生成图／数据图
  → 核对用途、来源、内容相关性与证据
  → 选定候选并登记不可变原图
  → 生成所需变体：正文、封面、信息流等
  → 编写图注、替代文本、署名和修改说明
  → 按槽位与稳定锚点插入文档
  → 检查文章版本与媒体清单
  → 为目标账号转存并记录平台收据
  → 保存平台草稿
  → 核验草稿，再按发布策略继续
```

图像分析提供候选建议；来源核对、结构检查、尺寸计算和数据图渲染尽可能使用确定性逻辑。每步输出独立产物。后续失败只恢复尚未完成的阶段，不重新生成已经选定的图片，也不重写已完成的文章。

## 3. 槽位从章节任务产生

槽位由内容蓝图或用户显式添加。每个槽位至少包含用途、阅读位置、图像类型和替代策略。

| 槽位用途 | 合适的内容 | 不能混用的内容 |
| --- | --- | --- |
| 操作证据 `evidence` | 对应版本的真实界面截图、过程记录 | AI 生成的“看起来像”产品界面 |
| 数据解释 `data` | 有数据源和口径的图表 | 无来源数字或模型补出的趋势 |
| 原理说明 `explanation` | 标明示意的流程图、结构图、概念插画 | 冒充真实现场、真实测试的示意图 |
| 场景帮助 `context` | 与段落对象一致的照片或插画 | 只靠颜色相近、无法解释正文的装饰图 |
| 封面 `cover` | 传达主题、给标题留下空间的独立构图 | 直接拉伸正文截图或遮挡关键文字 |

设计示例：一篇教程需要一张独立封面、一张关键操作截图、一张真实记录的耗时图。三个槽位的候选策略不同，不统一走“搜索图片”。

```json
{
  "schemaVersion": 1,
  "planId": "media-plan-tutorial-01",
  "articleId": "article-tutorial-01",
  "documentRevision": 7,
  "slots": [
    {
      "id": "slot-cover-01",
      "sectionId": null,
      "purpose": "cover",
      "question": "这篇教程帮助读者完成什么任务？",
      "kinds": ["illustration", "photo"],
      "required": true,
      "placement": { "type": "cover" },
      "acquisitionOrder": ["own-library", "generate"],
      "missingPolicy": "needs-input",
      "variantRoles": ["cover-wide", "cover-square"]
    },
    {
      "id": "slot-enable-step-02",
      "sectionId": "section-enable-feature",
      "purpose": "evidence",
      "question": "读者应该在第 2 步点击哪个按钮，完成后看到什么？",
      "kinds": ["screenshot"],
      "required": true,
      "placement": {
        "type": "body",
        "anchorBlockId": "block-step-02-result",
        "relation": "after"
      },
      "evidenceRefs": ["evidence-ui-version-2026-12"],
      "acquisitionOrder": ["own-library", "user-capture"],
      "missingPolicy": "needs-input",
      "variantRoles": ["body-natural"]
    },
    {
      "id": "slot-duration-chart-01",
      "sectionId": "section-observations",
      "purpose": "data",
      "question": "三次同条件操作的耗时分别是多少？",
      "kinds": ["chart"],
      "required": false,
      "placement": {
        "type": "body",
        "anchorBlockId": "block-observations-data",
        "relation": "after"
      },
      "evidenceRefs": ["evidence-duration-table-01"],
      "acquisitionOrder": ["render-chart"],
      "missingPolicy": "omit-with-record",
      "variantRoles": ["body-natural"]
    }
  ]
}
```

`required` 表示内容是否依赖这张图。可选槽位省略时记录原因，并检查正文是否仍有“见下图”等悬空指代。关键步骤截图缺失时等待真实图片，不能自动改成生成界面来填满位置。

计划保存文章版本和槽位版本。换视觉模板通常只改变变体要求，不删除已选图片；正文论点改变时仅使受影响的槽位进入重新核对状态。

## 4. 候选获取、生成与编辑

### 4.1 统一候选，不统一伪装成搜索结果

图库、外部素材、用户截图、生成服务和图表渲染器分别实现适配器，统一返回 `MediaCandidate[]`。当前只有图库、上传、三个媒体操作和基础本地处理可复用，外部检索与截图适配器均待实现。

```json
{
  "candidateId": "candidate-step-02-screen-01",
  "slotId": "slot-enable-step-02",
  "kind": "screenshot",
  "acquisition": "user-capture",
  "providerAssetId": null,
  "previewUrl": "wgh-image://library/capture-step-02.png",
  "width": 1920,
  "height": 1080,
  "source": {
    "id": "source-capture-01",
    "originPage": null,
    "creator": "项目操作人员",
    "capturedAt": "2026-12-09T09:00:00+08:00",
    "applicationVersion": "示例产品 2026.12",
    "rights": {
      "status": "confirmed",
      "basis": "self-created",
      "recordRef": "rights-record-capture-01",
      "allowedUses": ["article-body", "platform-upload"],
      "allowsDerivative": true,
      "attributionRequired": false
    }
  },
  "evidence": {
    "role": "primary-observation",
    "refs": ["evidence-ui-version-2026-12"],
    "review": "confirmed",
    "note": "来自本文所述版本的实际界面；仅支持第 2 步界面状态。"
  },
  "checks": {
    "relevance": "confirmed",
    "resolution": "passed",
    "textLegibility": "passed",
    "sensitiveRegions": "reviewed",
    "duplicateOf": null
  }
}
```

`rights` 记录能否使用和如何使用，`evidence` 记录能证明什么；二者不能互相推导。模型识别出作者名不能证明授权，图像与正文相似也不能证明它来自真实事件。来源缺失保留未知，不自动写“图片来自网络”代替出处。

外部适配器还须保存稳定的服务商资产 ID、来源页、许可页、采用时的条款快照、可导出平台范围，以及热链／缓存／下载／采用回调等要求。需要热链的预览不能直接推导成允许下载再上传微信。适配器无法完成目标导出要求时，保留候选并换来源或等待处理。

### 4.2 候选选择

按以下顺序过滤和比较：

1. 是否允许目标用途，是否符合槽位对真实证据的要求。
2. 主体、场景和时间／产品版本是否匹配；截图所示控件是否对应正文动作。
3. 原图能否产生所需变体，关键文字和主体会不会被裁掉。
4. 图像清晰度、遮挡、重复和文章内风格一致性。
5. 保存选择理由与被排除原因，允许用户替换选定候选。

视觉分析的相关性和焦点结果作为建议保存，不把相似度分数转换成“事实已验证”。候选选择不因已处理过某张图就优先忽略内容不匹配。

### 4.3 使用已有媒体 IPC

当前渲染进程可调用的真实接口示例：

```json
{
  "requestId": "media-slot-cover-01-attempt-01",
  "operation": "generate",
  "prompt": "为功能操作教程生成抽象封面插画，表现整理资料到完成任务的过程。无品牌标志，无文字，不表现真实产品界面，主体位于左侧。",
  "images": [],
  "size": "1536x1024",
  "confirmed": true
}
```

该对象可交给现有 `window.wangaohui.mediaRun(payload)`。生成、改图和解读分别使用已保存的操作配置。`edit` 需要 1 张 PNG/JPEG/WebP data URL，`analyze` 需要 1–4 张；不能把磁盘路径或 `wgh-image://` 原样传给当前模型接口，先使用 `readImage` 转成 data URL。

当前调用返回 `images: [{url, caption}]` 或 `text`，没有稳定资产 ID、槽位 ID、焦点结构或平台收据。编排器须在返回后登记产物，不能把 `requestId` 当作图片 ID。

利用 `analyze` 获取结构化建议时，提示词可以要求 JSON，但当前接口仍返回文本。新增编排器必须另行解析并校验候选 ID、坐标范围和字段类型；解析失败不能当作已有焦点。超过 4 张候选分成带稳定候选 ID 的批次，分别记录结果，不按返回数组位置猜测对应关系。

交互模式沿用显式确认。未来托管模式应保存用户选择的处理方式和允许的内容操作，由主进程编排器调用同一个媒体客户端；这条任务入口尚不存在，不能靠模拟点击按钮或在旧托管中随意补上 `confirmed: true` 代替任务设置。

生成图默认是 `synthetic-illustration`，不作为事件／产品实测证据。编辑图保存父资产、修改提示与改变区域；调整亮度和抹除／替换对象是不同修改，不应共用“原图未改动”的说明。

修改涉及证据所依赖的区域时，该变体的证据关联重新待核对，不能继承父图的已确认状态。同一图片字节从多个来源取得时可以复用本地文件，但保留各自来源和使用依据，不因去重而覆盖出处。

## 5. 图表与需要准确文字的图片

图表和流程标注优先使用可校验的结构数据，经 HTML/SVG/Canvas 确定性渲染。模型可建议图表类型与文案，数值、单位、顺序和来源由已确认资料提供。

拟议 `ChartSpec` 示例：

```json
{
  "schemaVersion": 1,
  "chartId": "chart-duration-01",
  "slotId": "slot-duration-chart-01",
  "type": "bar",
  "title": "同条件操作耗时记录",
  "description": "三次操作记录，用于本文示例，不代表产品整体性能。",
  "dataset": {
    "id": "dataset-duration-01",
    "sourceRefs": ["evidence-duration-table-01"],
    "observationWindow": "2026-12-09 09:00–09:30 +08:00",
    "rows": [
      { "label": "第 1 次", "seconds": 42 },
      { "label": "第 2 次", "seconds": 39 },
      { "label": "第 3 次", "seconds": 44 }
    ]
  },
  "encoding": {
    "category": "label",
    "value": "seconds",
    "valueLabel": "耗时",
    "unit": "秒",
    "zeroBaseline": true
  },
  "render": {
    "width": 1200,
    "height": 800,
    "fontFamily": "Microsoft YaHei",
    "themeId": "article-chart-neutral-v1"
  }
}
```

图表渲染前检查字段存在、数值有限、单位一致、来源可追溯；未知值保持缺失，不填零。明确区分原始值、换算值、归一化值；换算保留公式与输入。离线验收核对渲染标签与数据一致，不仅判断 PNG 文件存在。

当前尚无图表 IPC。建议实现本地主进程 `chartRender(spec)`，返回结构化图表产物并复用图片落盘服务；不要将其描述为已存在的 `/chart/render` REST 路由。

## 6. 不可变原图、焦点裁切和多变体

### 6.1 原图与变体分别编号

`assetId` 指不可变原图内容，`variantId` 指从它派生的一份确定输出。远程 URL 是取得原图的定位信息，不能充当图片身份。

原图登记内容哈希、实际 MIME、方向、像素尺寸和来源链。处理参数规范化后生成 `transformHash`；相同原图、相同处理参数和渲染版本复用已有变体。若输出内容不同，创建新变体，不覆盖旧文件。

用户手工修订的裁切优先于后续自动建议。重新分析可以提出新候选焦点，但不得覆盖已选裁切。

### 6.2 焦点坐标约定

所有坐标基于**方向校正后的原图**，范围为 0–1。`focalPoint` 是主体焦点，`protectedRegions` 表示不能裁掉的主体或文字。裁切矩形需要落在原图边界内；输出图变换须保留原图到输出图的坐标映射。

```json
{
  "assetId": "asset-screen-01",
  "analysisId": "vision-screen-01",
  "coordinateSpace": "oriented-original-normalized",
  "focalPoint": { "x": 0.63, "y": 0.41 },
  "protectedRegions": [
    {
      "id": "region-action-button",
      "type": "ui-target",
      "box": { "x": 0.55, "y": 0.32, "width": 0.18, "height": 0.13 },
      "label": "正文第 2 步所指的操作按钮"
    }
  ],
  "origin": "human-confirmed",
  "review": "confirmed"
}
```

当前本地处理只有居中裁切，不输出上述结构。焦点识别、OCR 文本区域、主体框和人工焦点拖动均待实现。可先扩展本地裁切器：有已确认焦点时围绕焦点求矩形，否则先按原比例缩放；强行裁掉关键内容不作为成功结果。

### 6.3 变体规则

| 变体 | 处理重点 |
| --- | --- |
| `body-natural` | 保持自然比例和可读文字；长截图可拆页，保留顺序与合图关系 |
| `cover-wide` | 主体焦点、标题留白及目标封面裁切区 |
| `cover-square` | 从原图独立计算，不把宽封面二次截短当作默认方案 |
| `feed-preview` | 根据已选平台的展示区域生成，不修改正文图片 |
| `annotated-body` | 原图不变，箭头、编号、框线作为可编辑注释层保存 |

示例中的比例是文章设计要求，不是声称某平台统一要求该尺寸。平台要求由渠道能力配置提供，官方接口与 cookie 网页适配必须分别标记。

```json
{
  "assetId": "asset-illustration-cover-01",
  "variantId": "variant-cover-wide-v1",
  "role": "cover-wide",
  "transformVersion": "media-transform-v1",
  "sourceDimensions": { "width": 1536, "height": 1024 },
  "crop": { "x": 0, "y": 0.125, "width": 1, "height": 0.75 },
  "output": {
    "width": 1200,
    "height": 600,
    "mime": "image/jpeg",
    "quality": 0.9,
    "background": "#ffffff"
  },
  "localUrl": "wgh-image://generated/variant-cover-wide-v1.jpg",
  "review": "confirmed"
}
```

本例先在 1536×1024 原图上裁出 1536×768 区域，再等比缩成 1200×600。尺寸计算须能还原，不允许只改输出宽高造成拉伸。透明图转 JPEG 前明确填充色；需要透明度的正文资产保留 PNG/WebP 变体。

## 7. 图注、署名和证据随资产走

分别保存以下字段，避免把服务商返回的 `revised_prompt` 直接当成正式图注：

- `altText`：简要描述读者需要理解的主体与信息，避免只写“图片”。
- `caption`：说明本图与正文的关系，必要时交代时间、单位、版本和“示意图”。
- `credit`：作者／来源、许可名称与链接、按要求展示的署名。
- `modifications`：裁切、标注、对象修改、合成等记录。
- `evidenceRefs`：图支持的事实或操作记录；示意图可以为空。

```json
{
  "assetId": "asset-screen-01",
  "variantId": "variant-screen-body-v1",
  "altText": "设置页右侧的启用按钮及开启后的状态提示。",
  "caption": "图 1：第 2 步完成后的界面状态。截图对应示例产品 2026.12。",
  "credit": {
    "creator": "项目操作人员",
    "sourceName": "本文自制截图",
    "sourceUrl": null,
    "licenseName": null,
    "licenseUrl": null,
    "displayText": "截图：项目操作人员；已裁切并添加步骤标记。"
  },
  "modifications": ["crop", "step-annotation"],
  "evidenceRefs": ["evidence-ui-version-2026-12"],
  "review": "confirmed"
}
```

渲染层依据资产说明生成 figure／图注／署名。标题、图注和署名各有稳定区块 ID；导出到不支持图注的渠道时转成邻接正文块，不能静默丢掉必要署名。选择不同图片会使对应图注重新待核对，不沿用上一张图的事实描述。

## 8. 稳定 ID 插入与文章版本冲突

建议在文档 sidecar 增加 `mediaPlacements`，把文章锚点、资产和变体绑定。正文仍以 `Block[]` 为唯一权威副本，sidecar 只保存映射，不复制第二份正文。图片、图注和署名形成实际区块，与映射一起原子保存；定位不依赖图片在数组中的序号。

```json
{
  "patchId": "patch-media-plan-01-slot-step-02-v1",
  "articleId": "article-tutorial-01",
  "baseRevision": 7,
  "operation": "upsert-media-placement",
  "placement": {
    "id": "placement-step-02",
    "slotId": "slot-enable-step-02",
    "sectionId": "section-enable-feature",
    "anchorBlockId": "block-step-02-result",
    "relation": "after",
    "assetId": "asset-screen-01",
    "variantId": "variant-screen-body-v1",
    "imageBlockId": "block-media-step-02",
    "captionBlockId": "block-caption-step-02",
    "creditBlockId": "block-credit-step-02"
  }
}
```

应用补丁的本地规则：

1. 先查询 `patchId` 是否已有完成记录；相同补丁返回原结果，不再次递增文章版本。新补丁再验证文章 ID、版本、槽位和锚点存在。
2. 以 `placement.id`／`slotId` 做 upsert，同一补丁恢复执行不会重复插入图片。
3. 原子保存图片、图注、署名和文档版本；不能只保存半套区块。
4. 锚点被删除或章节已改写，返回 `needs-placement`，保留选定图片并要求重新定位；不退回“插到文章中间”。
5. 文章只发生无关段落变化时，可检查锚点与其上下文哈希，重新计算补丁后再应用；不越过版本冲突直接写入。
6. 重新选择变体只替换该 placement，不改变原文段落、其他槽位或封面。

封面使用独立 placement，没有正文锚点。正文图和封面可引用同一原图的不同变体；移除封面不删除原图、不移除正文插图。后续编辑过程保持区块 ID，不因重新渲染或切模板全部重新编号。

## 9. 平台转存、收据与恢复

### 9.1 渠道能力分开保存

采用 `channel` 明确区分 `wechat-web`、未来的 `wechat-official` 和其他平台。当前实际是 cookie/token 网页适配；官方草稿接口的素材 ID、权限和数据模型不能套到当前网页请求上。

平台适配器定义接受格式、尺寸／体积限制、图注保留方式、正文图和封面的上传差异、上传结果校验、草稿提交和状态核验。不能只因导出的 HTML 可以在本机显示，就认定目标平台能够读取 `wgh-image://`。

### 9.2 转存收据

建议以 `accountId + channel + variantContentHash + mediaUse` 查询有效收据。`mediaUse` 区分正文图、封面和可能的官方永久素材，不能跨账号或跨渠道复用上传地址。

```json
{
  "receiptId": "receipt-wechat-web-body-screen-01",
  "runId": "media-run-tutorial-01",
  "channel": "wechat-web",
  "accountId": "account-editorial-01",
  "mediaUse": "body",
  "assetId": "asset-screen-01",
  "variantId": "variant-screen-body-v1",
  "variantContentHash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "state": "succeeded",
  "platformUrl": "https://mmbiz.qpic.cn/mmbiz_png/design-example/screen.png",
  "platformFileId": "example-file-01",
  "uploadedAt": "2026-12-09T09:20:00+08:00",
  "verifiedAt": "2026-12-09T09:20:01+08:00"
}
```

这里的哈希和回执是格式示例，不是实际上传结果。当前微信实现只有一次提交内部的 src 去重，没有上述跨运行收据。

### 9.3 提交流程

1. 形成上传前的 `ContentManifest`，锁定文章版本、变体哈希和目标账号，取得对应检查决定；在首次上传前持久建立 `DeliveryIntent`，使每个外部操作都有归属。
2. 复用有效收据，只上传缺少的变体；正文和封面均检查返回值。
3. 只有成功转存后的平台地址进入 HTML／封面参数。任一必需图片失败，本次不提交草稿。当前微信代码已具备“失败阻断”修复，继续保留该行为。
4. 上传后建立 `DeliveryManifest`，验证最终地址映射派生于已检查的 `ContentManifest`，正文与图片内容保持一致；提交记录引用既有 `DeliveryIntent` 和最终清单。得到 `draftId` 后立即保存回执，再做核验。
5. 保存草稿成功与发布成功是两个阶段。草稿图像、账号、标题、正文版本不符时回到对应阶段，不直接发布。
6. 发布结果按渠道实际返回区分 `accepted/confirmed/unknown/failed`。没有状态查询能力时保留“平台已接受，最终状态待核对”，不把本地函数返回当成公开页面已可访问的证明。

网络中断时不能凭新建一个随机请求 ID 保证只提交一次。外部接口支持幂等标识时使用它；不支持时先尝试查询原上传／草稿／发布结果。查不到且结果仍不明确，进入 `unknown` 等待处理，不能反复创建草稿或重复发布。

已完成部分上传后中断：保留成功收据和未提交状态，恢复只处理未完成项。上传 URL 失效时通过稳定来源／资产 ID 重新取得；如果图片字节改变，应产生新资产或变体并重新核对，不能把新内容装进旧哈希收据。

## 10. 运行记录与失败分支

媒体编排器建议运行在 Electron 主进程，持久保存阶段、产物与状态。初期可以使用经过原子写入的本地运行记录；并行任务、多窗口与崩溃恢复需要事务型存储和租约锁。渲染进程负责展示和人工编辑，不能依赖某个隐藏页面持续挂载来推进整个链路。

拟议运行记录：

```json
{
  "schemaVersion": 1,
  "runId": "media-run-tutorial-01",
  "planId": "media-plan-tutorial-01",
  "articleId": "article-tutorial-01",
  "documentRevision": 7,
  "state": "needs-input",
  "stages": [
    {
      "id": "stage-cover-generation-01",
      "slotId": "slot-cover-01",
      "operation": "generate",
      "state": "succeeded",
      "requestId": "media-slot-cover-01-attempt-01",
      "outputAssetIds": ["asset-illustration-cover-01"]
    },
    {
      "id": "stage-step-capture-01",
      "slotId": "slot-enable-step-02",
      "operation": "acquire-user-capture",
      "state": "needs-input",
      "reason": "尚未取得对应版本的操作截图",
      "outputAssetIds": []
    }
  ]
}
```

运行记录不保存原始密钥；请求日志使用 ID 和输入摘要，不记录完整 data URL 或临时签名下载地址。分析结果、原图、派生图与文档补丁分别保存并引用，避免把大图片重复塞入文章状态。

| 失败情形 | 状态与恢复 |
| --- | --- |
| 未找到合适候选 | 按槽位允许顺序尝试其他来源；必须真实截图的槽位进入 `needs-input` |
| 来源／用途不明确 | 候选保留 `needs-review`，不伪造来源记录；换候选不影响其他槽位 |
| 原图下载失效 | 按稳定来源 ID 重新解析；不能重取得到同一内容时记录失败或另选候选 |
| 图像解读失败 | 保留原图；可跳过非必需分析，或等待人工选择；不自动反复提交 |
| 生成／编辑返回空结果 | 标记本阶段失败；文章和其他槽位产物保留，用户可重新选择操作 |
| 请求已提交但结果未知 | `unknown`，保存原请求标识；先核对原结果，不自动重新生成 |
| 无法同时保留焦点和关键文字 | 输出替代构图建议、保留原比例、加留白或拆图，等待选择 |
| 数据／单位缺失 | 图表阶段 `needs-input`，不补造数值，不用生图替代精确图表 |
| 图注与图片版本不符 | 该 placement 回到 `needs-review`，其他已确认图注不受影响 |
| 文章版本／锚点冲突 | `needs-placement`；保留选图、处理与来源产物，不重复取图 |
| 登录态失效 | `needs-login`；完成登录后从未完成的转存／草稿阶段恢复 |
| 任一必需转存失败 | 不提交本次草稿；复用成功收据，只补未完成项 |
| 草稿／发布结果未知 | 保留提交意图、账号、文档哈希及已知平台 ID，先查询再决定后续动作 |

取消表示停止尚未开始的阶段和当前等待。上游已接收的任务不保证已经停止；原请求记录仍保留，迟到结果进入可核对产物，不在用户取消后偷偷写回文章。

## 11. 最小实施顺序

1. **槽位与稳定插入**：先支持用户手动创建槽位、选图库图、写图注署名、按 block ID 插入；把当前回填扩展为 placement 补丁。
2. **原图／变体登记**：本地内容哈希、方向校正、独立正文／封面变体和人工焦点裁切。先不依赖智能判断即可形成可靠链路。
3. **候选与分析**：接入来源适配器，再利用现有 `analyze` 提供相关性、焦点、文本区域建议，保存证据和选择理由。
4. **生成／改图／图表**：对明确允许的槽位复用 `generate/edit`；增加确定性图表渲染和标注层，纳入同一资产契约。
5. **平台收据与运行恢复**：为现有微信上传和草稿链增加可恢复阶段，再把媒体编排接入托管任务。不要先把所有动作拼进一个只能整条重跑的函数。

已有 IPC 保持兼容。新增计划与运行接口可以是拟议的 `mediaPlanCreate`、`mediaCandidateSelect`、`mediaVariantCreate`、`mediaPlacementApply`、`mediaWorkflowResume`；必须实现后再添加到 preload 和 TypeScript 定义，文档名称不代表当前可调用。

## 12. 可测试验收

以下先使用本地文件、固定数据和模拟接口验证，不需要真实账号发布。

| 场景 | 可验证结果 |
| --- | --- |
| 三章节、两个正文槽位和一个封面 | 每张图紧跟指定锚点；封面不重复插入正文 |
| 同一插入补丁执行两次 | 图片、图注和署名仍各一份，文档版本符合约定 |
| 用户删除锚点后收到生成结果 | 返回 `needs-placement`，图片仍在图库，不插入随机位置 |
| 切换视觉模板 | 原图、资产 ID、图注和署名不变；只重新求必要的变体 |
| 首次取图是生成示意图 | 来源角色保持 `synthetic-illustration`，不会升级为现场证据 |
| 操作截图槽位只有生成图候选 | 不替代真实截图，进入 `needs-input` |
| 原图含文字和偏右主体 | 裁切框保留保护区；无法满足比例时给替代方案，不拉伸主体 |
| 同图生成宽／方封面 | 两个变体各自来自原图，旧正文变体不被覆盖 |
| 数据包含缺失值、不同单位或 NaN | 渲染前报出具体行／字段；不绘制伪造数据 |
| 图表源数据和标题标签 | 输出可读标签、单位、数值与来源记录一致；离线比对渲染文本或渲染清单 |
| 署名要求包含作者、许可链接和修改说明 | 本地预览与平台导出均保留，改图后修改说明更新 |
| 两个槽位采用相同变体 | 本地文件只存一份，placement 仍各自独立 |
| 上传三张图时第 2 张失败 | 草稿提交次数为 0；恢复可复用第 1 张收据 |
| 上传接口返回外部 URL 或伪装 CDN 主机 | 判定转存失败，不把地址写成成功微信收据 |
| 已有效转存的同账号同变体 | 不重复上传；换账号或渠道重新取得对应收据 |
| 生成已成功、渲染进程崩溃 | 恢复使用已有产物，不再次调用生成接口 |
| 草稿提交后连接中断 | 状态为 `unknown`，不自动创建第二份草稿 |
| 用户取消后上游迟到成功 | 不自动写入文章；保留原任务和可核对结果 |
| 日志与导出检查 | 无原始密钥、完整图片 data URL 或临时签名地址；导出不依赖本机文件协议 |

当前 `scripts/media-check.cjs` 验证基础接口和取消行为，`scripts/wechat-publish-check.cjs` 验证转存失败阻断与合法 CDN 兼容。槽位、焦点、多变体、图表、收据和恢复场景需要新增测试，不能把现有基础检查当作这些设计已经通过验收。
