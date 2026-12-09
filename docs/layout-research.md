# 公众号、头条排版与编辑工作流研究

核查日期：2026-12-09。研究方式为公开仓库 API、固定 commit 的文件与官方公开帮助页面只读访问；没有登录账号、发布内容或调用付费接口。下文区分平台公开说明、开源设计参考与本项目自己的阅读建议。新模板为本项目独立组合现有版式组件并编写示例，没有复制第三方品牌文章、配图或主题 CSS。

## 可引用的模板与编辑器来源

| 项目与核查版本 | 许可证证据 | 可借鉴方向与本次使用范围 |
| --- | --- | --- |
| [doocs/md @ 7ee0e9d4](https://github.com/doocs/md/tree/7ee0e9d4e2af3043fe6113d534595b59d213878f) | [固定版本 LICENSE：WTFPL v2](https://github.com/doocs/md/blob/7ee0e9d4e2af3043fe6113d534595b59d213878f/LICENSE) | 微信 Markdown → 主题 → 预览与复制的闭环；[主题目录](https://github.com/doocs/md/tree/7ee0e9d4e2af3043fe6113d534595b59d213878f/packages/shared/src/configs/theme-css)包含 base/default/grace/simple；[剪贴板处理](https://github.com/doocs/md/blob/7ee0e9d4e2af3043fe6113d534595b59d213878f/apps/web/src/services/export/clipboard-dom.ts)提示必须考虑目标编辑器的粘贴行为。本次仅研究分层思路，沿用本项目的 inline HTML 导出。 |
| [Markdown Nice @ 6525a5ab](https://github.com/mdnice/markdown-nice/tree/6525a5aba371209c2840593e8f537b4a69137a4b) | [LICENSE：GPL-3.0](https://github.com/mdnice/markdown-nice/blob/6525a5aba371209c2840593e8f537b4a69137a4b/LICENSE) | README 明确支持自定义样式及微信公众号，链接到[主题列表](https://product.mdnice.com/themes/)；可研究[主题面板](https://github.com/mdnice/markdown-nice/blob/6525a5aba371209c2840593e8f537b4a69137a4b/src/component/MenuLeft/Theme.js)的选择与预览关系。本站主题列表和用户主题不自动继承为可随意复制的资产；本次没有搬用源码、主题 CSS 或示例内容。 |
| [Ghost @ 3fd084bf](https://github.com/TryGhost/Ghost/tree/3fd084bf90e1280feb862bd938b7f1e78e40f1cb) | [LICENSE：MIT](https://github.com/TryGhost/Ghost/blob/3fd084bf90e1280feb862bd938b7f1e78e40f1cb/LICENSE)；README 另提醒商标受保护 | 参考专业发布工具把写作、预览、发布设置分开的层级；本次不导入 Ghost 代码、Logo 或主题素材，也不把 Ghost(Pro) 托管服务误称免费。 |
| [Gutenberg @ 140e83de](https://github.com/WordPress/gutenberg/tree/140e83dee8a824a3ccbacc79b04f2d769a7accd4) | [LICENSE.md](https://github.com/WordPress/gutenberg/blob/140e83dee8a824a3ccbacc79b04f2d769a7accd4/LICENSE.md)写明项目仍是 GPL-2.0-or-later；2021-04-15 起新贡献采用 GPL 与 MPL 双许可，整体转换流程尚有说明，不能笼统把整个项目当 MIT/MPL | [区块检查器](https://github.com/WordPress/gutenberg/blob/140e83dee8a824a3ccbacc79b04f2d769a7accd4/packages/block-editor/src/components/block-inspector/index.tsx)、[大纲列表](https://github.com/WordPress/gutenberg/tree/140e83dee8a824a3ccbacc79b04f2d769a7accd4/packages/block-editor/src/components/list-view)、[发布前面板](https://github.com/WordPress/gutenberg/tree/140e83dee8a824a3ccbacc79b04f2d769a7accd4/packages/editor/src/components/post-publish-panel)提供适合研究的职责分工。仅借鉴信息架构。 |
| [Outline @ 5666e92d](https://github.com/outline/outline/tree/5666e92d08282d2f5bd82e3d7d97ff7ed8192a00) | [LICENSE：Business Source License 1.1](https://github.com/outline/outline/blob/5666e92d08282d2f5bd82e3d7d97ff7ed8192a00/LICENSE)明确写着不是开源许可证，并限制商业 Document Service；该版本注明 Change Date 2030-11-15、Change License Apache-2.0 | 可以作为公开产品的导航与文档组织研究对象，不能列作当前可直接复用的宽松开源编辑器。此次未复制源码。 |

仓库许可证不等于对其商标、用户文章、图片和第三方主题的授权；若未来导入任何第三方具体文件，应按该文件和依赖的实际许可保留相应声明。已有 `docs/doocs-md-notes.md` 包含历史方案，本文件只描述此次核查及新增设计。

## 官方平台公开帮助：核查到什么

### 微信公众号

从[腾讯客服公众平台专区](https://kf.qq.com/product/weixinmp.html)的“功能模块 → 素材编辑/保存/预览问题”查到以下公开页面，均成功读取正文：

- [公众号/服务号图文消息编辑方法](https://kf.qq.com/faq/161220AVNfeI161220AVvAr6.html)：标题必填、长度不超过 64 字；封面必须上传图片；正文需要文字；支持字号、颜色、加粗、段落对齐与间隔。帮助页也说明可发送到个人微信预览。因此应把平台标题、封面与正文分开存储，最终效果还要进平台草稿核对。
- [图文编辑常见问题](https://kf.qq.com/faq/120911VrYVrA150827zAfumm.html)及[图文消息添加链接方法](https://kf.qq.com/faq/120322fu63YV130422RR3Ajq.html)：站外链接与已发表公众号文章链接的能力和账号条件有区别。桌面本地预览能显示 Markdown 链接，不代表任何账号都能发布任意外链。
- [图文消息预览提示短期失效](https://kf.qq.com/faq/161221JbqYve161221BnqA7n.html)：平台预览链接可能失效，不能把临时预览地址当成永久发布地址或素材来源存档。

这些是核查日可读的官方说明，帮助页的图片尺寸和旧后台路径可能随产品演进而改变，不把旧尺寸示例固化为本项目唯一裁图规则。新模板字号 16–18px、行高约 1.85–2.1 是本项目阅读设计；本地“标题超过30字、段落超过300字、正文少于200字”的提示也都是编辑建议，不是微信官方上限。

补充核查：以上64字来自网页编辑帮助。新的[官方新增草稿 API](https://developers.weixin.qq.com/doc/subscription/api/draftbox/draftmanage/api_draft_add.html)写的是标题不超过32字、HTML少于2万字符且小于1M，外部图片 URL 将被过滤；[官方正文图上传接口](https://developers.weixin.qq.com/doc/subscription/api/material/permanent/api_uploadimage.html)要求 jpg/png、1MB以下。必须区分网页编辑与官方 API 的能力配置。现有发布代码使用网页登录会话路径，尚未实现官方 API 适配器；完整的渠道规则和自动化设计见[按模板创作与自动化方案](template-content-automation.md)。

### 头条号

实查[头条号官方入口](https://mp.toutiao.com/)（返回 `/profile_v4/`）、[图文发布入口](https://mp.toutiao.com/profile_v4/graphic/publish)及公开 `/profile_v4/faq` 路径。无登录的 HTML 主要是应用加载壳，`/faq` 返回同一应用壳，不能据此宣称已读到具体排版规则。官方应用脚本引用了字节[帮助中心组件入口](https://helpdesk.bytedance.com/sites/standalone/helpcenter_pc/)，它是服务组件而非可引用的某篇头条排版规范。此次未得到可公开核实的头条字号、行距、标题字数硬限制，因而没有编造这些数值或把第三方营销文章当官方要求。

对应落地是原创“头条净读”模板：白底、连续正文、18px 本地预览字号、简洁小标题及短段阅读建议；`platforms:['toutiao']` 表示设计适用意图，不表示头条官方认证或排版完全保真。跨平台发布应保留语义层级与图片、减少依赖复杂容器，始终在头条草稿复核是否发生字号重排、卡片降级或封面裁切。官方页面没有公开提供的能力不能靠桌面 CSS 凭空实现。

## 本轮新增 8 套原创布局

保持旧 `t1–t28` 的 ID 与配置不变，新增模板均具有平台意图、设计来源说明、独立示例和字体参数。示例仅讲写作方法，不虚构新闻、测评成绩、采访原话或产品价格。

| ID / 名称 | 平台意图 | 骨架与信息组织 | 默认字号 / 行高 / 字距 |
| --- | --- | --- | --- |
| t29 资讯日刊 | 公众号、头条 | cards：编号摘要分组、消息与影响分离 | 16 / 1.9 / 0 |
| t30 公文公告 | 公众号、头条 | flow：居中标题、清楚分节、正式办理清单 | 16 / 2.05 / 0.02em |
| t31 采访实录 | 公众号 | faq：问题与答复组、原话引用与背景分开 | 17 / 2.05 / 0.02em |
| t32 深读专题 | 公众号 | toc：导读目录、章节编号、长文证据结构 | 17 / 2.1 / 0.03em |
| t33 工具实操 | 公众号、头条 | steps：准备条件、逐步操作、完成检查 | 16 / 1.95 / 0.01em |
| t34 产品对比档案 | 公众号、头条 | cards：统一比较维度、条件与观察证据分组 | 16 / 1.9 / 0.01em |
| t35 头条净读 | 头条 | flow：少装饰、较大正文、清楚分节 | 18 / 1.85 / 0 |
| t36 进展追踪 | 公众号、头条 | timeline：按确认时间组织、已知与待核实分开 | 16 / 2 / 0.01em |

“头条适用”是布局选择提示。模板适配不改变目标平台的审核、外链资格或最终 HTML 清洗规则，也没有引入新的付费服务。

## 工作台布局建议与已提供的接入契约

推荐一条作品主线：**整理素材 → 写作成稿 → 准备配图 → 选择排版 → 发布前审稿 → 分发到平台**。这是一条可自由返回的工作流，不要求每步都另开一个页面，也不通过新增 AI 阶段制造成本。

- 左侧保持项目和素材导航，中间保留当前作品画布，右侧按当前步骤显示写作档案、图库、模板或审稿建议；避免把 36 套缩略图永久挤在正文旁边。
- 顶部展示当前作品、保存状态和当前步骤；主按钮说明下一步动作。自动排版与固定模板都应提供明确的模板库入口，切换只改样式、不重写正文。
- “发布前审稿”先显示需要补齐的正文/标题，再显示阅读建议和配置提醒；默认检查完全本地运行。带数字、报道和来源链接的提示只要求人工核对，绝不称作“事实验证通过”。
- 分发设置集中显示平台、账号、封面、草稿或发布方式和时间，避免在模板面板混入发布操作。结果未知时保留待核对状态，不自动重复发布。
- 对 1024 宽窗口，右侧工具可作为抽屉或模式面板；目录与模板筛选可折叠。每个工具区独立滚动时应保证正文和当前动作始终可见。

纯逻辑位于 `src/data/editorialWorkflow.ts`：

```ts
reviewArticle({ blocks, profile, layout, platform, coverImageUrl,
  sourceUrls, accountConfigured, scheduledAt, now })
// → { ready, metrics, issues, actions }

buildEditorialWorkflow({ ...reviewInput, sourceText, imagesReviewed,
  reviewed, published })
// → { steps, nextAction, actions, review, progress }
```

`ready` 仅表示没有本地识别的缺标题/正文（以及选定微信时超64字标题）错误，不等于可跳过人工审核或自动发布。字符数为去除常见 Markdown 标记后非空白 Unicode 字符近似数，不是模型 token 数。重复段落为精确归一化匹配，不宣称语义去重。

`steps` 的 ID 为 `source/write/images/layout/review/publish`，状态为 `complete/current/pending`。`nextAction` 含 `id/label/step/priority/reason`，数字越小越优先；它只描述推荐动作，不执行 AI、账号登录或发布。纯文字作品可传 `imagesReviewed:true` 确认已检查配图需求。`now` 显式传入时才判断计划时间是否已过期，便于测试和统一时区。

`EditorialReviewPanel` 是 props 驱动的命名导出组件，接收上述 `reviewArticle` 输入及 `onAction?(action)`，不依赖编辑器 hook。界面可按 action.step 切换工具区。事实用语检测、悬空 Markdown 和占位词为启发式，显示“可能/请核对”，不自动删除内容。

验证：`node scripts/workflow-check.cjs`，覆盖空稿、Unicode 标题、本地建议与官方标题限制、重复段、长段、Markdown、占位、来源、封面、账号、定时、步骤优先级、纯文字确认及36套模板元数据。检查不使用网络或真实账号。
