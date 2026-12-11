# 持久工作器、阶段执行与平台交付设计

状态：详细设计，尚未实现。核查日期：2026-12-09。本文件只新增执行层方案，不改变当前生成、账号登录、草稿或发布行为。内容蓝图、来源证据和章节补写见 [内容工作流设计](workflow-content-design.md)；本文规定这些产物如何被可靠执行、编辑、恢复和交付。

业务协议统一以 `articleId`、`documentRevision`、`documentHash` 定位稿件，以 `SourceSnapshot`、`ContentBlueprint`、`Block[] + sidecar`、`ImageSlot`、`MediaAsset/Variant`、`RenderArtifact`、`ReviewReport`、`DeliveryIntent`、`ExternalOperation`、`PlatformReceipt` 表示跨层对象。下文的数据库表/列使用 snake_case，仅为持久化映射，不另建含义不同的文档对象。

## 1. 当前边界与目标

当前 `useTaskCenter.tsx` 在渲染进程中定时检查任务，以组件内运行标记串行处理；任务和历史主要使用本机存储。`withRetry` 是调用级重试工具，并没有跨进程的阶段日志、租约、外部操作核对或恢复协议。工作草稿自动保存解决的是编辑恢复，不是后台任务恢复。

当前公众号通道是 `electron/wechatMp.cjs` 的 Cookie 网页会话适配器，其他平台也有各自的既有适配逻辑。它们不是通用官方发布 API，不能把网页登录 token 当作官方 `access_token`。本文中的官方 API 通道、平台能力发现、发布状态查询和服务端工作器都是待新增能力。

执行层需要达到以下结果：

- UI 刷新、切页、窗口隐藏不影响已经由工作器接管的任务。
- 每个阶段有明确输入、产物、依赖与状态；恢复时复用有效产物。
- 不因超时、进程重启或租约过期，重复生成同一阶段或重复创建平台稿件。
- 外部结果不明时保留核对状态，允许查询与补充信息，不凭本机日志宣称成功。
- 编辑只产生新稿件版本和必要的失效关系，不覆盖正在核验的旧版本回执。
- 人工操作、自动草稿和自动发布遵守各自的授权范围；撤销授权后不发起新的外部变更。

本地进程退出、机器关机时不会继续执行；主进程工作器不能消除这一限制。需要全天运行时，使用独立服务端执行器，并明确迁移哪个任务的执行归属。

## 2. 工作器部署与职责

```text
编辑器 / 工作台 / 自动任务设置
        │ 有边界的内部命令、状态订阅
        ▼
执行协调器：权限、版本、依赖、状态迁移、调度
        │
        ├── SQLite：任务、阶段、操作、审阅、回执、事件
        ├── 产物库：来源快照、结构化稿件、图片、HTML
        ├── 本地处理器：规则检查、图片变换、排版
        └── 外部适配器：采集、生成、素材、平台上传/草稿/发布
```

| 组件 | 负责什么 | 不承担什么 |
| --- | --- | --- |
| 渲染进程 | 编辑、显示进度、提交命令、呈现待确认项 | 持有后台运行锁、决定外部请求是否可以重提 |
| 协调器 | 验证命令、固定配置快照、声明依赖、分配阶段、执行状态迁移 | 在数据库事务中等待模型、网络或图片处理 |
| 工作器 | 领取阶段、续租、运行处理器、上报产物和观察结果 | 凭过期租约修改当前任务状态 |
| 适配器 | 实现一种具体协议，返回有类型的受理/成功/失败/未知结果 | 把任意 HTTP 200 当作最终发布成功 |
| 产物库 | 保存不可变数据与哈希，维护引用关系 | 在新版本编辑时覆盖历史产物 |
| 核验器 | 查询已知任务/稿件、消费经过验证的事件、解决未知结果 | 因搜索不到一条记录就立即认定上次操作没有发生 |

单机第一版将协调器置于 Electron 主进程，耗时图片处理可使用受控工作线程。桌面和服务端复用处理器契约，但凭据、调度和会话各自管理。依赖 DOM 的贴图渲染先作为专用渲染任务，通过隔离隐藏窗口完成，返回可验证的文件产物；它不再依赖用户当前打开的编辑页面。

一个任务同一时刻只有一个权威协调器。服务端接管前先冻结本地新增阶段、核对已发送操作、生成迁移快照，再修改执行归属和 epoch。不能让桌面与服务端分别读取一份任务后同时发布，也不能把 SQLite 放在网络共享目录上充当多机协调数据库。

## 3. 三种执行模式与授权

| 模式 | 自动推进范围 | 人工决定 | 完成条件 |
| --- | --- | --- | --- |
| `assistance` 人工协作 | 用户发起的编辑阶段及其明确包含的本地依赖；完成后返回编辑器 | 启动生成、采用候选，以及相应本地依赖的执行范围 | 本次命令的本地产物完成，不推进到平台操作 |
| `platform-draft` 自动平台草稿 | 授权来源→蓝图→正文→图片→检查→资源转存→平台草稿→草稿核验 | 缺材料、来源不清、账号失效、未允许操作或结果无法核验时等待处理 | 指定版本在指定账号有已核验草稿；不调用发布接口 |
| `publish` 自动发布 | 自动平台草稿的全部阶段，再按任务策略发布与核验 | 任务策略要求的稿件审阅，以及所有超出授权范围的情况 | 只有平台已核实发布成功才完成；待核验、unknown或人工等待不是成功 |

执行模式不是权限。`publish` 字符串、客户端传来的 `confirmed: true` 或 UI 中的开关，都不能单独授予发布权限。早期草案的 `manual / auto_draft / auto_publish` 分别映射到上述三种模式；不增加独立 `local-draft` 模式，避免把产物终点误作权限类别。

辅助编辑里的手动“存草稿”或“发布”动作创建独立、限定到本次交付的`platform-draft`或`publish`运行。它复用当前稿件、来源和有效检查产物，只有缺少的交付依赖需要执行，不重新成稿；对应人工决定授权本次目标和动作。这样平台操作始终经过同一交付状态机，不另开一条绕过核验的人工路径。

建议保存 `ExecutionGrant`，字段包括：`id`、主体/工作空间、`policy_revision`、允许的任务或任务模板、来源集合、服务配置引用、允许的阶段/操作、目标平台与账号、渠道、执行时间范围、稿件范围、人工审阅要求、签发时间、到期时间和撤销时间。只保存服务配置 ID 和凭据引用，不把 API Key、Cookie 或会话 token 写入授权正文、SQLite 普通 JSON、模型提示或日志。

- 单次人工确认绑定具体操作和输入快照，输入或目标改变后不能复用。
- 自动任务使用用户明确创建的持续授权；授权说明展示允许的服务、生成/处理行为、发布范围和停止条件。
- 任务从草稿升级为发布、切换账号/平台/渠道、增加外部处理能力时，产生新授权版本，不能沿用原来的较窄授权。
- 服务端对调用者鉴权，并逐次验证其对文档、任务、账号和授权的访问权。桌面 IPC 也做字段校验与目标引用检查，不暴露任意脚本或任意 SQL 执行入口。
- 每次新建外部操作、从人工等待恢复以及发布前重新检查授权。授权撤销后停止新增操作；已发送操作继续只读核验，不能声称已经被上游取消。
- 技术并发、来源站速率和账号会话互斥属于调度约束，不由扩大执行授权来绕过。

## 4. 阶段图与输入产物

阶段图由固定版本的工作流定义生成。一个任务引用定义版本、配置快照、稿件版本和目标集合，运行中不偷偷换成最新规则。

启动时固定的是本次运行的基准修订与配置；正文采用、图片装配等阶段可以产生后继不可变修订，下游明确读取相应上游产物中的新修订，不反过来改写已完成阶段的输入。界面独立编辑形成的 head 不能自动替换阶段输入。补充资料或主动调整范围时记录新的图修订/阶段意图与失效关系，原运行快照仍可追溯。

| 阶段 | 输入 | 产物 / 后续依赖 |
| --- | --- | --- |
| `source.snapshot` | 用户素材或已授权的来源引用 | 原文快照、来源版本、获取时间、内容哈希 |
| `blueprint.resolve` | 蓝图版本、账号档案、来源快照 | 槽位分配、证据需求、缺口清单；缺必填证据时等待 |
| `reference.analyze` 可选 | 明确选择的参考快照 | 功能结构与证据关系；无参考时不强制创建 |
| `article.compose` | 蓝图、来源、写作档案、本地 Skill 内容及参考文件哈希 | 新稿件候选与来源关联，不直接覆盖编辑中的当前稿 |
| `article.adopt` | 候选、基准稿件版本、采用策略 | 不可变稿件版本；人工模式需用户采用 |
| `image.plan` | 稿件章节和槽位、平台用途 | 稳定槽位 ID、位置、图种、来源/处理要求 |
| `image.resolve:{slotId}` | 单个槽位、允许的素材或生成配置 | 原图引用、来源/许可记录；各槽位可独立运行 |
| `image.transform:{assetId}` | 原图哈希、方向/裁切/压缩参数 | 衍生图、尺寸与处理记录，保留原图 |
| `article.assemble` | 稿件版本、已采用图片、槽位定位 | 带图文档版本与图片清单；不按易漂移的段落序号关联 |
| `layout.render:{target}` | 文档、视觉模板/Skill 快照、渠道配置 | 目标 HTML 与语义完整性报告 |
| `review.check:{target}` | 文档、来源状态、图片记录、布局、目标账号能力 | 本地检查结果与需要人工处理的项目 |
| `review.decide:{target}` | 上传前的 ContentManifest、检查结果、人工或任务放行策略 | 绑定内容、版本和目标的放行决定，不等于自动证明事实正确 |
| `delivery.prepare:{target}` | 已放行 ContentManifest、动作与授权 | 上传前建立不可变 DeliveryIntent，固定本地资源清单和外部操作归属 |
| `platform.assets:{target}` | DeliveryIntent、图片衍生物、目标账号/渠道 | 平台正文图地址、封面素材 ID、有效期及上传回执 |
| `platform.prepare_delivery:{target}` | 已放行 ContentManifest、平台资源映射、固定的本地 RenderArtifact | 仅替换资源引用的最终 HTML、派生验证结果与 DeliveryManifest |
| `platform.draft:{target}` | DeliveryManifest、与其 ContentManifest 对应的放行决定 | 草稿受理回执或未知结果 |
| `platform.verify_draft:{target}` | 已知草稿 ID 或待核对的创建操作 | 账号、标题、图片和内容摘要的核验结果 |
| `platform.publish:{target}` | 已核验草稿、发布授权、指定文档版本 | 发布任务/受理回执；不直接表示最终成功 |
| `platform.verify_publish:{target}` | 发布任务 ID、平台事件或查询能力 | 最终状态、文章 ID/链接、核验时间与证据 |

`review.check` 只验证本地能判断的条件；事实和许可仍要有可追溯材料、明确处理结果或相应人工决定。自动放行不能把模型给出的分数变成已经核验的事实。

每个阶段声明 `read_set` 和 `input_manifest_hash`。清单包含实际读取的来源版本、章节/区块哈希、图片哈希、蓝图/写作档案/模板/Skill 版本、处理参数、适配器版本及目标账号能力快照。凭据内容不参与普通清单，使用凭据配置版本引用。

正文阶段依赖文本生成能力，不依赖图片服务是否配置。排版不依赖平台账号在线。平台草稿依赖必需图片转存成功，不能跳过失败图片继续提交。多目标任务共用正文和可复用原图；渠道 HTML、封面与平台资源映射分别生成。

## 5. 稿件版本、并发编辑与重跑

### 5.1 不可变版本与候选采用

`documentRevision` 是同一 `articleId` 下的不可变修订，`documentHash` 覆盖其权威正文和 sidecar 的规范化内容；`documents.head_revision_id` 指向当前编辑版本。章节、区块和图片槽位使用稳定 ID：移动不改 ID，复制创建新 ID，删除留墓碑；拆分/合并记录派生关系。

补写请求带 `articleId`、`baseRevision`、`sectionId`、`baseSectionHash` 与实际 `readSet`。结果先成为候选，通过事务比较当前版本和相关依赖后才允许采用。若来源、目标节或引用的其他节已变，返回 `VERSION_CONFLICT`，保留候选供查看；不自动覆盖较新的人工修改。

独立章节的并行结果可以在校验各自读集未变化后重新定位采用。仅凭“改的是不同章节”不够：两个章节可能引用同一结论、来源或图片槽位。无法证明兼容时，由用户比较后采用。

### 5.2 按依赖失效，不重做整条流水线

| 改动 | 必须失效 | 通常可以复用 |
| --- | --- | --- |
| 修改某节正文/事实 | 读取该节的图文规划、文档装配、排版、审稿和交付清单 | 未受影响的来源快照、原图和其他独立章节 |
| 更新来源证据或许可记录 | 读取该来源的生成候选、事实/许可检查与放行决定 | 没有依赖该来源的确定性图像变换 |
| 修改原图/裁切/图注 | 对应衍生图或文档装配、排版、图片检查与交付清单 | 正文内容和其他图片槽位 |
| 换视觉模板或字号 | 对应目标渲染、版式检查、交付清单 | 语义正文与原图；通常无需重新生成正文 |
| 换目标账号/发布渠道 | 该目标能力检查、平台资源映射、交付授权与回执关联 | 允许跨目标复用的本地正文和图像产物 |
| 修改写作 Skill | 后续新生成/主动重写阶段 | 已经采用的人工稿件；不自动重写旧稿 |
| 修改工作流定义 | 新运行的阶段图 | 老运行按原快照完成或显式迁移，不热替换阶段 |

失效表示产物不能用于新版本，不删除旧版本和已提交回执。阶段重跑创建新的 `stage_run`，通过 `supersedes_run_id` 关联历史，不能把成功记录改回“未执行”来隐去历史。

复用判定是“处理器版本、输入清单和产物均有效”，不是简单的任务标题相同。模型请求不是确定性计算；已有合格产物可以复用，但输入相同不保证重提会得到相同内容。用户明确选择重新生成时创建新的候选意图，不覆盖先前产物。

### 5.3 编辑与正在提交的版本

交付使用两个不可变清单，避免“必须先审阅才能上传，但审阅又依赖上传结果”的环：

- `ContentManifest` 在上传前形成，绑定 `articleId/documentRevision/documentHash`、正文/标题、来源快照、图片衍生物与图注、视觉配置、本地 RenderArtifact、目标账号/渠道、适配器版本和允许的交付动作。`ReviewReport` 与放行决定绑定其哈希。
- `DeliveryManifest` 在上传后形成，引用原 `ContentManifest.hash`，再绑定平台资源映射版本、最终 HTML/封面引用和派生验证结果。资源引用必须通过已固定的规则由本地资产引用替换为目标账号的上传结果；正文、图片内容/顺序、图注、目标和其他被审阅字段不得改变。

仅平台 URL/素材 ID 的替换或同一已审阅资产的映射更新不要求重做事实审阅，但必须重建 DeliveryManifest 并通过传输与语义一致性检查。图片内容、正文、事实来源、呈现语义或目标改变时，创建新 ContentManifest，使受影响的审阅过期。任何无法证明只是资源引用替换的 HTML 改写，都不能沿用原放行决定。

`DeliveryIntent` 在上传前创建，绑定不可变版本、目标账号、渠道、动作和 ContentManifest 中的本地资源清单，使每次上传一开始就有持久归属；它不依赖尚未产生的平台 URL。上传后创建 DeliveryManifest，提交记录再同时引用既有意图 ID 与最终清单哈希，不原地改写意图。发布动作可以引用已核验草稿创建单独的发布意图，不复用创建草稿的操作身份。

协调器用事务获取交付屏障，检查最新稿件版本、ContentManifest 放行决定、DeliveryManifest 派生关系、授权和目标，再固定本次提交记录。编辑若先于屏障提交，旧提交准备失效；屏障之后的编辑产生下一版本，界面明确显示“版本 R 正在提交，版本 R+1 尚未提交”。不能承诺在请求已经发出后，输入一个字符就能撤销平台操作。

最终清单的 URL/映射更新只适用于尚未提交的意图；不能把一个已保存草稿悄然改指向新清单。已提交稿件需要刷新图片时，使用平台明确支持的草稿更新动作，创建新意图并重新核验，发布始终绑定实际核验过的草稿及清单。

已发布 R 后再修改为 R+1，不自动覆盖、删除或重新发布 R。用户必须选择创建新稿、更新平台草稿或使用平台明确支持的更新操作；每一种都形成新的交付意图。

## 6. 状态模型

不要用一个“运行中”字段同时表示排队、等待人工和平台审核。

| 对象 | 状态 | 关键含义 |
| --- | --- | --- |
| 任务 `job` | `queued / running / waiting_input / reconciling / paused / cancel_requested / succeeded / failed / cancelled / superseded` | 任务状态由必要阶段与目标交付状态汇总，不代表每个外部操作都处于同一状态 |
| 阶段 `stage_run` | `pending / ready / leased / running / awaiting_external / waiting_input / retry_wait / reconciling / succeeded / failed / cancelled / invalidated` | `pending` 等依赖，`ready` 可领取；`awaiting_external` 已有上游任务待查询；`reconciling` 不清楚操作结果 |
| 外部操作 `external_operation` | `prepared / sending / accepted / succeeded / failed / unknown / cancel_requested / cancelled` | `accepted` 有受理证据，`unknown` 不能确定是否被受理或完成；两者都不能直接当失败重提 |
| 目标交付 `delivery` | `preparing / draft_pending / draft_verified / publish_pending / published / waiting_input / unknown / failed / cancelled` | 每个平台/账号分别记录；一个目标完成不等于所有目标完成 |

主要迁移规则：

1. 依赖全部满足且授权有效，`pending → ready`；缺必填输入进入 `waiting_input`，给出具体对象和原因。
2. 领取租约后 `ready → leased → running`；只有有效持有者能提交阶段完成事务。
3. 本地处理提交有效产物后 `running → succeeded`。异步生成等以最终产物为阶段目标的处理器，在受理后进入 `awaiting_external`，取得产物后才成功。独立的平台提交阶段以“持久化有效受理回执”为目标：受理后该阶段可成功，同时交付仍是 `draft_pending/publish_pending`，由后续核验阶段决定交付结果；阶段成功不等于已保存或已发布。
4. 明确未受理且可恢复的故障进入 `retry_wait`；无效参数、账号权限不足、素材缺口等进入等待或失败，不通过反复调用修复。
5. 已经可能发出请求而无法取得可靠结果时，外部操作进入 `unknown`，阶段和任务进入 `reconciling`；下游交付阻断。
6. `pause` 停止领取新的生产/交付阶段，不伪装为上游取消。已发送操作的只读核验、回执接收与持久化可以继续；这类恢复工作不新增变更。`resume` 重新检查授权、版本、依赖和外部未决操作。
7. `cancel_requested` 停止新增操作；已完成产物保留。只有全部外部未决操作已核对或已确认取消，才进入最终 `cancelled`；否则继续显示未决对象。
8. 人工解决 `unknown` 需要证据和有权限的操作。未决状态不能靠点击“重试”直接清空。

多目标任务默认采用“全部必需目标完成才成功”。目标可配置为可选，但可选失败仍在结果中明确展示，不能隐藏成全平台成功。已经成功的目标不会因另一个目标失败而再次提交。

核验阶段的激活输入是外部操作记录/受理回执，而不是“交付已经成功”。提交结果为 unknown 时，协调器也可以按原操作激活只读核验处理器，原提交阶段继续 reconciling；核验取得证据后统一更新原操作与相关阶段。它不通过新建提交满足依赖，因此不会出现提交等核验、核验又等提交成功的死锁。

## 7. 租约、互斥与执行权

### 7.1 阶段领取

使用短事务领取阶段，写入 `lease_owner`、`lease_expires_at` 和递增的 `lease_token`。建议初始租期 60 秒、约 15 秒续租一次；这是实现起点，按处理器特征调整。外部请求可以比租期长，但必须持续心跳；休眠、进程冻结后恢复的旧工作器不能凭旧 token 提交完成。

SQLite 初始实现可以在 `BEGIN IMMEDIATE` 中筛选满足依赖和 `not_before` 的一个阶段，再通过条件更新领取。没有领取到记录就等待事件或短周期唤醒，不持有事务轮询。

工作器完成运行中的本地阶段时，状态写入必须包含执行权条件，例如：

```sql
UPDATE stage_runs
SET state = 'succeeded', completed_at = :now
WHERE id = :run_id
  AND lease_owner = :worker
  AND lease_token = :token
  AND lease_expires_at > :now
  AND state = 'running';
```

没有更新行表示执行权失效，不能推进依赖。租约过期的本地纯计算阶段可以重新领取；已记录 `sending/accepted/unknown` 外部操作的阶段必须先走核验，不直接调用原处理器重发。

`awaiting_external/reconciling` 的完成由当前协调器验证操作观察后执行预期状态/控制版本 CAS，不套用上例只能更新 `running` 的 SQL。等待上游期间可释放执行工作器租约；查询处理器领取自己的租约，不能凭原生成或提交阶段的过期 token 修改状态。

### 7.2 资源锁与 fencing 的实际限制

还需要独立资源租约：

- 文档/目标交付屏障，防止同一交付意图被两个工作器提交。
- 平台账号上传/草稿/发布的串行资源；并发能力只能由适配器明确声明。
- 公众号 Cookie 通道按登录会话组互斥，而不只按公众号昵称锁定。同一微信下多个公众号共享切换上下文时，切号到提交全程持有同一会话组锁，并在提交前核对实际公众号身份。
- 当前贴图渲染器按隐藏渲染窗口互斥；后续实现完全隔离后才可并行。

`lease_token` 是本机防止过期结果覆盖的 fencing token，不是第三方平台会验证的锁。若旧工作器仍在网络中，租约到期并不能撤销其已经发出的请求。协调器必须保留外部操作记录并阻止第二次相同变更。

过期工作器拿到有效平台回执后，可追加不可变 `operation_observation`，但不能直接把当前阶段标成功。当前协调器验证观察与原操作、账号和提交清单一致后再迁移状态，避免丢弃真实回执又错误重发。

## 8. 幂等、操作日志与 unknown 恢复

### 8.1 四层防重复

| 层次 | 标识 / 唯一约束 | 能保证什么 |
| --- | --- | --- |
| 用户命令 | `(workspace_id, command_id)` | 双击或 IPC 重发返回同一命令结果 |
| 定时发生项 | `(schedule_id, scheduled_for_utc, schedule_revision)` | 多次唤醒不会重复创建同一次计划运行 |
| 本地阶段意图 | `(job_id, stage_key, input_manifest_hash, generation_intent)` | 同一阶段意图复用已有运行和产物；主动重生成使用新意图 |
| 外部交付 | `(workspace_id, delivery_intent_id, target_identity, operation_kind, operation_key)` | 本机只创建一次具体外部操作；不等于平台已经实现幂等 |

`target_identity` 使用平台稳定账号 ID 和渠道，不用可修改的显示名称。平台如支持幂等键，将持久化的 `external_operation.id` 映射到其幂等参数，所有安全重试沿用原键。平台不支持时，本机唯一约束只能防本机重入，不能消除“平台已完成、本机没收到回执”的窗口。

`operation_key` 进一步定位具体副作用：创建草稿/提交发布分别使用固定键，单张素材上传使用资产哈希、处理修订与用途，防止多张图片都被同一个 upload 键错误合并。生成等不属于交付的外部操作，以阶段意图、操作种类和具体输入对象建立同等唯一约束；不能先重新生成 stage run 来绕过尚未核对的旧操作。

### 8.2 外部调用协议

1. 事务中校验授权、稿件/交付清单和租约，创建 `prepared` 操作与 outbox 事件，提交事务。
2. dispatcher 领取事件，再次检查取消/撤销和交付屏障，持久化 `sending`、发送尝试号及请求摘要，然后发起网络请求。
3. 拿到回执先持久化观察记录、上游 ID 和受理状态，再推进阶段。不要先通知 UI 成功，再补写数据库。
4. 有明确上游任务 ID 时只查询原任务。受理回执和最终结果分两次记录，保持请求与事件关联。
5. 超时或崩溃落在 `sending` 窗口时按 `unknown` 恢复。即便实际请求可能尚未出机器，也不能仅从本机记录推导平台没有收到。

outbox 解决“数据库已写入但事件没发出”的一致性，不提供第三方网络操作的 exactly-once 保证。内部事件可至少一次投递，消费者按事件/操作 ID 去重。

### 8.3 核对路径

| 已有证据 | 恢复动作 | 禁止的动作 |
| --- | --- | --- |
| 可靠上游任务 ID | 查询同一 ID，或等待经过验证的回调事件 | 创建另一个生成/发布任务替代查询 |
| 平台支持明确幂等键 | 按适配器契约查询或使用同一键恢复 | 换新键把未知结果当新操作 |
| 已有草稿/文章 ID | 读取同账号对象，比较版本、内容摘要和图片清单 | 仅凭标题相同就视为同一稿件 |
| 只能列出近期平台记录 | 在限定时间窗口内比对候选，等待平台可见性；多条匹配转人工 | 一次列表未查到就认定不存在 |
| 无可用查询能力 | `waiting_input` 展示原请求时间、账号、摘要和待核对对象；人工提供可核验回执 | 自动重新提交，或把本机超时标成平台失败 |

人工核对记录确认者、时间、具体版本、证据和处理选择。人工确认与平台接口确认是不同证据等级，分别保存，不冒充同一自动查询结果。

## 9. 技术重试、超时、暂停与取消

本地无副作用的规则检查、渲染、哈希和图像变换可有限重试；输出写到临时路径，完成验证后原子提交。资源站查询和平台只读查询可以按通道策略重试，遵守 `Retry-After`，使用指数退避加抖动，并设置最大尝试次数和截止时间。

外部变更不得直接套用通用 `withRetry`：

- 明确的本地输入校验失败，不发请求，等待修正。
- 明确未被受理且适配器判定可恢复，才可按原操作重试。
- 对带可靠幂等能力的接口，按其保证范围重试。
- 断连、超时、含义不明的 5xx 或响应解析失败，可能已经产生结果，应进入核验。
- 429 的处理取决于平台是否保证该请求未受理；不能只按状态码一律认定可重发。
- 平台登录失效进入 `waiting_input`，用户重新登录后仍要核验目标账号及原操作状态。

阶段的 `execution_timeout`、查询阶段的 `poll_deadline` 和人工处理的 `expires_at` 分开。查询超时不等于外部任务失败，只停止本轮自动轮询并保持未决状态。

暂停后不领取新阶段，运行中的本地步骤可完成到安全检查点。取消时向支持取消的适配器请求取消；不支持者停止新增步骤并继续查询原操作。只有平台确认取消或可确认尚未发送，才记录外部 `cancelled`。上传产生的孤立平台资源先登记，不自动批量删除，以免误删其他稿件仍在使用的内容。

## 10. 平台能力、图片转存与回执核验

每个适配器提供按账号与渠道的能力快照：`createDraft`、`updateDraft`、`readDraft`、`uploadBodyImage`、`uploadCover`、`submitPublish`、`queryPublish`、`cancelPublish`、`listRecent`、`idempotency`。能力可以是 `supported / unsupported / unknown`，不是用一个“已登录”推断全部权限。

Cookie 网页通道和未来官方 API 通道使用不同的 adapter ID、会话引用和约束版本。没有核实的官方能力默认不能用于自动发布。Cookie 通道缺乏稳定查询能力时，应降级为自动准备/平台草稿及人工核对，不以多点网页按钮代替可靠状态查询。

平台图片对象按 `(target_account, channel, source_asset_hash, transform_revision, purpose)` 建立映射。正文图 URL 和封面素材 ID 是不同用途字段；不得混用。映射记录有效期和核验结果，跨账号不直接复用。所有必需转存成功后构造最终 HTML，并验证没有未处理的本地地址、不可用来源地址或占位图。

| 回执层级 | 需要保存的证据 | 可以对用户显示的结果 |
| --- | --- | --- |
| 传输响应 | HTTP 状态、适配器响应摘要 | 已收到响应；尚不表示业务成功 |
| 草稿受理 | 业务成功码、稳定草稿 ID 或可追踪请求标识 | 平台已受理草稿，待核验 |
| 草稿核验 | 同账号读取的标题/正文摘要、资源清单、核验时间 | 已保存平台草稿；仅核对到的字段称已核验 |
| 发布受理 | 发布任务 ID、原草稿 ID 和目标版本 | 发布处理中 |
| 最终发布 | 可信状态查询/事件、文章 ID/链接、账号身份 | 已发布；链接暂不可读时单独标记链接状态 |
| 仅人工证据 | 人工记录、平台对象地址/截图说明、版本和确认时间 | 人工核对为已保存/已发布，并注明核验方式 |

平台会清洗 HTML，不能要求读取后的 HTML 字节完全等于本地。适配器应提供有版本的归一化规则，比较语义文本、图片顺序、必要图注和其他能读取的字段；未能读取的维度保留 `not_verified`。公共链接的可访问性只作辅助，不能替代平台账号内的发布结果，反之短暂无法访问公共链接也不自动推断发布失败。

服务端接收平台回调时验证签名、时间窗口、通道与账号，并以事件 ID 去重；乱序事件依据操作状态和平台事件版本处理。当前 Cookie 适配器没有此能力时不能伪造回调接口或声称已接入。

## 11. SQLite 对象与关键约束

SQLite 保存结构和引用，图片、原文快照和大 HTML 放产物目录。数据库启用外键、WAL、合理 `busy_timeout`，并为外部操作记录和回执采用可靠提交设置；网络调用不跨事务。单机 SQLite 是第一阶段选择，多实例服务端使用真正的共享数据库和协调机制。

| 对象 | 主要字段 | 约束与用途 |
| --- | --- | --- |
| `workflow_definitions` | ID、版本、阶段图、处理器版本、配置 schema | 已被运行引用的版本不可原地修改 |
| `documents` / `document_revisions` | article ID、head revision；不可变内容、父版本、作者、document hash | head 更新使用 revision CAS，保存历史和来源引用 |
| `schedule_definitions` / `schedule_occurrences` | 时区、触发规则、策略版本；计划 UTC 时刻、job ID | 同一发生项唯一，休眠补跑策略明确 |
| `jobs` | 文档版本、工作流/配置快照、mode、grant ID、执行归属 epoch、状态、控制版本 | 锁定本次输入；取消/暂停使用控制版本 CAS |
| `stage_runs` | stage key、输入清单哈希、generation intent、状态、attempt、not_before、租约、父运行 | 逻辑运行唯一；重跑保留历史而非覆写 |
| `stage_dependencies` | 消费运行、输入角色、上游运行/产物/版本 | 有向无环依赖及最小失效传播 |
| `artifacts` / `artifact_refs` | 类型、路径、内容哈希、尺寸、生产运行、状态；消费者引用 | 内容不可变，按引用保留，不能清理仍被稿件使用的图 |
| `external_operations` | operation ID、意图 ID、账号/渠道、请求摘要、幂等键、状态、上游 ID、发送时间 | 同一意图唯一；未知结果保留原操作，不以新 attempt 偷换身份 |
| `operation_observations` | operation ID、外部事件/查询 ID、证据来源、摘要、接收时间、原始响应引用 | 追加式，去重，允许延迟回执参与核对 |
| `platform_asset_mappings` | 账号/渠道、源图与处理版本、用途、平台 ID/URL、有效期、核验状态 | 分用途映射，失效后走明确更新流程 |
| `content_manifests` / `delivery_manifests` | 内容清单；其哈希、平台映射、最终 HTML 和派生验证 | 两层清单不可变；后者必须可证明来自前者 |
| `delivery_intents` / `platform_deliveries` | 意图 ID、稿件版本、目标账号/渠道/动作、content manifest hash；提交时的 delivery manifest hash、草稿 ID、发布任务 ID、文章 ID/URL、状态 | 意图上传前建立且不变；多目标独立，关联原操作和全部核验证据 |
| `authorization_grants` | 授权主体、范围、策略版本、有效期、撤销时间 | 无明文服务凭据，逐操作验证 |
| `review_decisions` | content manifest hash、决定、规则版本、确认者、证据引用、时间 | 旧决定只对应旧内容清单，不凭 article ID 跨版本复用 |
| `resource_leases` | 资源类型/ID、持有者、token、失效时间 | 会话组、交付屏障、专用渲染资源互斥 |
| `command_receipts` / `outbox_events` / `audit_events` | 命令结果；待分发事件；主体、动作、目标和时间 | 命令去重、事务事件、可追溯控制操作 |

`source_items`、`media_assets` 和章节证据模型由内容层管理；执行数据库引用其不可变版本，不复制一套含义不同的“已核实”布尔值。

产物写入流程：临时文件→内容/尺寸验证→计算哈希→原子改名→数据库标记 `ready`。数据库提交失败留下的文件登记为孤立候选，后续清理；文件缺失或哈希不符则产物不可消费。不能只凭数据库有路径就假设图片仍在。

所有存储时间使用 UTC；计划保存原始 IANA 时区，如 `Asia/Shanghai`。日程计算必须规定夏令时重复/缺失时刻、时钟跳变与休眠补跑：建议默认跳过错过的频繁发生项，并只补最近一次允许的运行，避免恢复时一次性提交积压稿件。该策略是显式任务配置，不由机器启动时随意决定。

## 12. 内部命令与适配器契约

以下为新增接口设计，当前 IPC/HTTP 中不存在这些执行接口。桌面 IPC 和未来 HTTP 共用业务命令，不共用调用者提供的任意路径或凭据。

```ts
type WorkflowMode = 'assistance' | 'platform-draft' | 'publish';

type StartWorkflow = {
  commandId: string;
  articleId: string;
  baseRevision: number;
  documentHash: string;
  workflowDefinition: { id: string; version: number };
  configSnapshotId: string;
  mode: WorkflowMode;
  executionGrantId: string;
  targetIds: string[];
  requestedGoal: 'local_document' | 'platform_draft' | 'published';
};

type ContentManifest = {
  id: string;
  articleId: string;
  documentRevision: number;
  documentHash: string;
  sourceSnapshotIds: string[];
  assetRevisionIds: string[];
  targetIdentity: string;
  channel: string;
  adapterVersion: string;
  renderedArtifactId: string;
  permittedGoal: 'platform_draft' | 'published';
  hash: string;
};

type DeliveryManifest = {
  id: string;
  contentManifestHash: string;
  finalRenderArtifactId: string;
  platformAssetMappingRevision: string;
  derivationVerificationId: string;
  hash: string;
};

type DeliveryIntent = {
  id: string;
  articleId: string;
  documentRevision: number;
  documentHash: string;
  targetIdentity: string;
  channel: string;
  action: 'create_draft' | 'update_draft' | 'publish';
  contentManifestHash: string;
  sourceDraftReceiptId?: string; // 更新/发布时必须定位已核验草稿
  executionGrantId: string;
  hash: string;
};

type ExternalOutcome =
  | { state: 'accepted'; externalId: string; evidenceId: string }
  | { state: 'succeeded'; artifactIds: string[]; evidenceId: string }
  | { state: 'failed'; definitelyNotAccepted: boolean;
      retryClass: 'never' | 'after_input' | 'safe_same_operation'; evidenceId: string }
  | { state: 'unknown'; operationId: string; reason: string };

interface StageContext {
  jobId: string;
  stageRunId: string;
  leaseToken: number;
  inputManifestHash: string;
  operationId?: string;
  signal: AbortSignal;
}
```

| 建议命令 | 关键校验和结果 |
| --- | --- |
| `workflow.start` | command 去重、base revision CAS、模式与授权匹配；返回 job ID 和固定输入版本 |
| `workflow.get` / `workflow.events` | 按工作空间鉴权；返回持久状态与递增事件序号，断线后按序号恢复，不依赖临时 toast |
| `workflow.pause/resume/cancel` | `expectedControlRevision`；失败返回控制冲突，不覆盖其他窗口的更新 |
| `workflow.provideInput` | 指定 waiting item ID、当前阶段版本和补充产物，验证后失效必要下游并继续 |
| `workflow.adoptCandidate` | 基准稿件/章节/读集校验，冲突保留候选并返回 `VERSION_CONFLICT` |
| `workflow.review` | 绑定 ContentManifest、规则版本、决定与确认主体；平台提交前另校验 DeliveryManifest 的派生关系 |
| `workflow.rerunStage` | 指定基准阶段与输入版本、明确新的生成意图；返回受影响阶段列表后执行 |
| `workflow.reconcileOperation` | 只查询原操作，不创建替代提交；返回当前证据和剩余待核对项 |
| `workflow.resolveOperation` | 人工权限、证据引用、预期操作状态；用于人工核验或明确建立后续新意图 |

适配器必须在输出中区分“明确未受理”与“结果未知”，不能只返回 `ok: false`。网络异常是否发生在业务受理前通常无法从客户端确定，不应自动填 `definitelyNotAccepted: true`。

若后续提供 HTTP：提交异步命令返回 `202 + jobId + revision`，重复 `commandId` 返回同一结果；版本冲突返回409；权限不足返回403；资料或配置缺口使用结构化 waiting item。HTTP 断连不取消已持久接收的任务，用户须发送显式取消命令。

## 13. 恢复顺序与迁移

工作器启动后依次执行：

1. 完成数据库 schema 迁移与一致性检查，确认当前执行归属和 epoch。
2. 读取 `sending/accepted/unknown` 外部操作，优先恢复核验，不先重建新提交。
3. 对租约过期阶段分类：无外部副作用者重新排队；存在外部记录者进入核验。
4. 验证已完成产物的存在性、哈希与版本引用；重算依赖就绪状态。
5. 按显式补跑策略创建缺失的计划发生项；不会重建已有同一发生项。
6. 恢复可安全执行的阶段，向 UI 发布当前真实状态和待处理项。

旧任务导入时创建新系统任务映射和幂等迁移记录。无法确定旧“执行中”是否已经提交的记录先标待核对，不转成可重跑。旧平台发布日志不足以推断稳定平台 ID 时保留原日志为证据，不编造回执。

迁移完成后同一批任务只由新工作器调度，关闭旧渲染进程 `checkDue` 的执行入口；界面只订阅。此切换应带版本标记和可回退的只读导出，不能让新旧调度器并行试运行真实发布。

## 14. 验收与故障注入

首先使用模拟生成服务和平台，验证状态与副作用次数；真实平台的适配能力另行验证。以下不是已完成的测试清单。

| 场景 | 必须观察到的结果 |
| --- | --- |
| UI 刷新、切页、窗口隐藏 | job ID、阶段与产物继续存在；没有重复领取或重复提交 |
| 本地处理时崩溃 | 重新领取纯计算阶段；不消费半文件，原有效产物可用 |
| 平台已创建草稿，回执返回前进程退出 | 原操作进入 unknown；恢复只查询，不再次创建 |
| 保存回执后、推进阶段前崩溃 | 回执仍可读，恢复阶段成功，不新发外部操作 |
| 两个工作器同时领取 | 只有一个有效 token；过期结果不能覆盖，晚到回执仍可追加观察 |
| 暂停/撤销授权与提交竞争 | 屏障前阻断新增提交；已发送者显示原版本和核验状态，不声称被撤销 |
| 用户编辑与章节候选返回竞争 | 读集冲突返回409或stale candidate；人工文字不被覆盖 |
| 审阅后换图、换账号或改来源 | 新 ContentManifest 使相关旧审阅失效；仅资源 URL 替换则校验派生关系并重建 DeliveryManifest |
| 已发布旧版本后再编辑 | 新版本保持未提交，旧链接/回执不被删除或改写 |
| 同一公众号登录组同时跑两个账号 | 切号、上传与提交串行，提交前核对真实账号，无串号 |
| 正文图或封面上传失败 | 不创建平台草稿；保留已成功资源和对应失败项 |
| 多目标中一个成功一个失败 | 成功目标不重发；失败目标独立恢复，任务展示部分结果 |
| 相同命令重发、重复时钟唤醒 | 相同command/计划发生项返回同一job，不重复执行 |
| 查询短暂找不到草稿、事件延迟或乱序 | 不过早认定未提交；按证据与平台一致性窗口核对 |
| 平台只返回受理成功 | 显示处理中；没有最终证据不显示已发布 |
| Cookie 失效或能力未知 | 等待重新登录/人工核验；不会凭“已登录”调用未确认的官方能力 |
| 机器休眠跨多个计划时刻 | 按补跑策略运行，计划时区不漂移，不集中重发积压内容 |
| 用户取消而上游仍完成 | 保留原操作结果与停止后续动作；不自动采用或发布后继产物 |

推荐实施顺序：先做本地 SQLite 任务/产物/版本与纯本地阶段，再引入外部操作日志及模拟平台恢复，接着迁移现有 Cookie 草稿通道，最后按实际账号能力增加官方 API 发布和服务端部署。每一步先证明恢复与不重复行为，再增加自动推进范围。
