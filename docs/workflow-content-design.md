# 内容蓝图、文章拆解与章节补写执行协议

本文是待实现的详细设计，不是当前功能说明。只新增本文档；文中的数据结构、校验器、证据账本和章节补丁均尚未接入产品。示例均为文内构造的离线验收夹具，不代表真实平台规则、真实工具能力或已采集的高表现文章。

## 1. 与现有实现的边界

当前 `src/features/article-studio/model.tsx` 的 `Block` 已支持 `id/type/text/items/src/cover/card`，类型包括 title、subtitle、h2、p、quote、card、divider、cta、list、infoGrid、badges、tip、image、follow。编辑、模板预览和导出主要围绕平铺的 `Block[]` 工作。

当前 `electron/article-text.cjs` 的正文调用输出 Markdown；`articleBlocks()` 本地解析 title/h2/p/quote/list/divider，三级以上标题也转为 h2。`generate-article` 返回 `chinese` 和 `blocks`，前端再分配区块 ID。所选视觉模板没有作为内容蓝图传给生成器，区块也没有来源与章节用途关系。`StoredBlock` 尚不保存 cover/card，应在未来实际接入时明确这两个现有编辑字段的序列化契约，不能迁移时丢弃。

36 套模板只有 8 种视觉布局。cards/faq/timeline 主要按 h2 分组，steps 会给小标题编号，toc 根据 h2 形成目录文字。它们不会证明步骤可操作、问答有依据、时间顺序正确。写作 Skill 可指导表达，排版 Skill 可选择本地主题，都不能代替证据核对。

本方案保留 `Block[]` 作为正文主格式，在旁边增加语义元数据（下称 sidecar）。首次成稿仍只需要一次正文模型调用；参考文章拆解是可选准备操作，可直接使用人工拆解或缓存结果，不成为每篇必经的模型阶段。章节补写是独立的明确编辑动作，仅请求目标章节。

## 2. 执行顺序与阶段产物

| 阶段 | 输入 | 输出 | 进入下一阶段的条件 |
| --- | --- | --- | --- |
| A. 固定创作任务 | 主题、写作档案、目标读者、已有稿件 | `CreationIntent` | 核心问题和读者所得可说明；歧义保留为待选项 |
| B. 选择内容蓝图 | 任务、可选参考结构 | 带版本的 `BlueprintSelection` | 用户选择，或确定性推荐后记录选择；不能只凭模板名称推断 |
| C. 拆解参考文章（可选） | 已取得的文本快照、可验证的表现记录 | `ReferenceAnalysis`、结构功能资产 | 事实观察与传播推测分开；没有指标仍可做结构分析 |
| D. 组织自己的证据 | 原始资料、操作记录、用户素材 | 来源快照、主张、证据关系、冲突集合 | 必填事实有可用依据，或已决定删除/降级表述 |
| E. 检查缺口 | 蓝图、任务、证据、已有稿件 | `GapReport`、可执行修订计划 | 必填且不可省略的缺口已处理；否则停为 `waiting_input` |
| F. 一次生成初稿 | 固定版本的任务、蓝图、证据、可选结构资产 | `DraftResponseV1` | 返回格式正确，引用关系合法；未知事实不能被补成确定结论 |
| G. 本地编译与核对 | 草稿响应、现有区块、语义元数据 | `Block[]`、sidecar、新修订 | 所有生成内容均可定位；待核实项可见；满足本次稿件状态要求 |
| H. 章节补写 | 明确目标、当前文档版本、读依赖 | `SectionPatchCandidate` | 通过范围、证据与版本校验后原子应用 |

每阶段保存 `inputManifestHash`、使用的规则版本与产物版本。输入未变可复用同一产物；引用文章变动不应无声覆盖既有分析。任一阶段的成功只表示完成该阶段，不等于事实已完全核实或稿件可以发布。

```ts
// 以下均为新设计；不是现有 IPC 参数。
type CreationIntent = {
  intentId: string;
  revision: number;
  topic: string;
  centralQuestion: string;
  readerOutcome: string;
  brief: WritingProfile;
  targetLength: number; // 编辑目标；沿用现有长度规范化
  narrativeMode: 'explain' | 'argue' | 'instruct' | 'narrate';
  boundaries: string[]; // 如“资料比较，不宣称亲测”
};

type BlueprintSelection = {
  blueprintId: string;
  blueprintVersion: number;
  selectedBy: 'user' | 'rule';
  reason: string;
  visualTemplateId: string; // 只决定呈现，不作为事实依据
};
```

如果素材只有主题，系统可以产出问题列表、搜集方向和待填结构。不得把“需要一段故事”转换为生成某个作者亲历；写作档案中的语气、受众和目的都不是事实来源。

## 3. 六种内容蓝图

蓝图描述需要完成的信息功能，不限定统一段数。每种蓝图可用多个视觉模板；同一视觉模板也可服务不同蓝图。下表的“必需”是本设计的内容约束，适用条件可显式覆盖并记录理由，不是平台官方规定。

| ID | 必需槽位 | 可选槽位/变体 | 证据要求与缺口行为 | 推荐现有模板 |
| --- | --- | --- | --- | --- |
| `event-explainer` 事件/趋势解读 | `known-facts` 已知变化；`context` 必要背景；`implications` 有条件的影响；`uncertainty` 已知边界 | `timeline` 进展；`reader-actions` 关注事项 | 事件时间、发布/报道时间分别存；没有来源的最新进展不可补写。影响可以是明确标记的分析 | t13、t29、t32、t35、t36 |
| `argument` 问题/观点论证 | `question` 具体问题；`thesis` 核心判断；`reasons` 论点；`limits` 反例/适用边界；`takeaway` 读者所得 | 可由概念推理支撑，不强制每节都有故事或统计 | 事实论据需要来源；观点保留作者立场，不伪装为研究结论。反方应有实际含义，不能制造不存在的群体言论 | t1、t2、t11、t32 |
| `tutorial` 实操教程 | `goal` 任务；`prerequisites` 环境/条件；`steps` 可重复的操作节；`acceptance` 完成检查 | `troubleshooting` 已知错误；简短通知可用对象/事项/办理方式变体 | 每步必须有动作、可观察结果和依据；没有实测时说明依据为文档。缺前提或关键步骤时暂停补齐 | t4、t17、t28、t33 |
| `case-review` 案例/人物复盘 | `context` 背景与限制；`actions` 选择/行动；`outcomes` 已知结果；`interpretation` 解释与其他可能；`transfer` 可迁移经验 | 时间线、人物转折、开放式思考；无结果素材时可改成过程记录 | 人物、经历、结果不得编造；相关性不自动变因果。未有结果时不能写成成功案例 | t9、t14、t21、t24 |
| `comparison` 测评/选型 | `decision` 决策任务；`method` 资料/测试方法；`criteria` 同口径维度；`observations` 对比观察；`tradeoffs` 取舍；`recommendation` 分场景建议 | 实际测试、文档比较、清单资源；必须标明采用哪一种 | 对象版本、条件、统计口径一致才并列比较；缺某项写未知，不能以零值代替。没有实测记录不得标“亲测” | t16、t20、t34 |
| `interview-faq` 访谈/答疑 | `context` 问题或人物背景；可重复 `qa` 问答组；`boundaries` 条件/未解决问题 | 采访实录、资料答疑、作者解释三种子类型 | 采访必须有可追溯说话人、原话记录与引用处理；普通FAQ可据资料回答，但不能伪称采访。未答问题保留为未答 | t10、t18、t23、t31 |

`steps`、`reasons`、`qa` 等重复槽位各有独立 `sectionId` 和实例，不依赖“第几节”定位。模板现阶段会编号所有 h2，不能声称它只给真实操作步骤编号；蓝图的语义与模板编号分别保存。

```ts
type SlotSpec = {
  slotId: string;
  purpose: string;
  required: boolean;
  repeatable: boolean;
  minInstances: number;
  evidencePolicy: 'facts' | 'operation' | 'quotation' | 'argument';
  missingPolicy: 'wait' | 'omit' | 'draft-placeholder';
};

type ContentBlueprint = {
  id: string;
  version: number;
  slots: SlotSpec[];
  ordering: Array<{ before: string; after: string }>;
  compatibleLayouts: TemplateDesign['layout'][];
};
```

`draft-placeholder` 仅供草稿编辑，必须记录未解决状态；最终导出检查会定位并阻止把占位当成完整成稿。`omit` 不可用于无声跳过必需槽位：须先调整蓝图约束或记录经确认的例外。

## 4. 参考文章拆解与跨文重组

### 4.1 样本与表现记录

参考文章不是自有事实的替代物。先保存不可变正文快照，再区分它是结构参考、观点来源还是具体事实的候选来源。同一来源可有多种用途，但每条证据边都要单独说明用途。

“高表现”只在取得可比较的观察记录后使用：保存指标名、数值、来源、观察时间和窗口；同时保留同账号/同领域普通表现样本作为对照。没有指标时可以分析结构，但状态只能是 `structure-only`，不能由模型生成阅读量、完读率或“爆款等级”。少量样本可用于人工验证流程，不能证明某种结构普遍有效。

```ts
type ReferenceAnalysis = {
  analysisId: string;
  referenceSnapshotId: string;
  analysisVersion: number;
  mode: 'structure-only' | 'with-observed-metrics';
  metrics: Array<{
    name: string;
    value: number;
    unit: string;
    observedAt: string;
    window: string;
    sourceLocator: string;
  }>;
  readerTask: string;
  titlePromise: string;
  moves: Array<{
    moveId: string;
    function: 'question' | 'context' | 'claim' | 'evidence' |
      'counterpoint' | 'instruction' | 'synthesis' | 'action';
    sourceSpan: TextSpan;
    observation: string;
  }>;
  hypotheses: Array<{ statement: string; basisMoveIds: string[] }>;
  reusableFunctions: string[];
  mustRebuild: string[]; // 原故事、原话、案例、独特措辞等
};
```

观测与解释分开：例如“第2节增加了一组具体比较”可以由文本定位支持；“这使完读率上升”没有相应记录只能写为假设。标题机制与原文具体措辞分开保存，分析资产不默认携带可复用原文段落。

### 4.2 多篇文章如何形成新结构

1. 固定自己的核心问题和读者任务，再选参考文章，不从某篇标题直接换产品名。
2. 将不同文章的章节映射到功能序列，例如“问题→比较→证据→反例→行动”。
3. 建立跨文矩阵：同一主张有哪些不同观点、各自证据是什么、哪些引用来自同一个原始出处。转载同一报道不算多份独立证明。
4. 把可借鉴项降到功能层：A的快速入题、B的同维度比较、C的检查清单。选用这些功能不意味着复用其具体叙事、结论或数字。
5. 用自己的材料重新建立论证；无法核对的关键事实不进入可断言集合。输出新的章节计划，每节指向自己的证据或明确的作者判断。
6. 在成稿后检查标题兑现、信息增量和原文重合。文本相似提示只用于定位复核，不作为原创、授权或平台审核保证。

可以不做第C阶段，直接按蓝图用已有证据写作。结构资产只影响表达组织，不能自动把参考文章中的事实列为“已核实”。

## 5. 自有证据、主张与来源冲突

“自有证据”指本次创作实际掌握、能够追溯的资料，包括自有记录和有权使用的外部资料，不表示每条资料都必须由作者原创。私人记录可以没有公开URL，但必须有本地定位，发布时按其允许的披露范围呈现。

```ts
type TextSpan = {
  startUtf16: number;
  endUtf16: number;
  quote: string;
};

type SourceSnapshot = {
  sourceId: string;
  snapshotId: string;
  roles: Array<'structural-reference' | 'factual-evidence' | 'own-record'>;
  title: string;
  url?: string;
  localLocator?: string;
  publishedAt?: string;
  eventAt?: string;
  collectedAt: string;
  context: { version?: string; population?: string; period?: string; method?: string };
  normalizationVersion: 1;
  snapshotText: string;
  contentHash: string;
  disclosure: 'public' | 'private' | 'excerpt-only';
};

type Claim = {
  claimId: string;
  revision: number;
  kind: 'fact' | 'opinion' | 'hypothesis' | 'instruction';
  statement: string;
  scope: { version?: string; population?: string; period?: string; conditions: string[] };
  evidence: Array<{
    snapshotId: string;
    span: TextSpan;
    relation: 'supports' | 'contradicts' | 'qualifies';
  }>;
  disposition: 'candidate' | 'usable-with-scope' | 'disputed' | 'excluded';
  review?: { by: 'user' | 'rule'; reviewerId: string; at: string; note: string };
};
```

快照创建时统一文本换行为LF并记录标准化规则版本；`TextSpan` 按该快照的 JavaScript UTF-16索引定位，必须满足 `snapshotText.slice(startUtf16,endUtf16) === quote`。contentHash取规范对象 `{normalizationVersion,snapshotText,context,publishedAt,eventAt}` 的SHA-256；可选值缺失时统一省略，不能在不同进程中一处用null、一处省略。同一URL再次读取形成新修订，不修改旧快照；原始文件如另行保存，其哈希和位置也应保留。

引用一致性规则只能检查“这段话是否来自这个版本、写作有没有超出适用范围”，不能据此宣称现实事实已被自动验证。用户补充的经历也必须保持为“用户提供的记录”，不能升级成独立调查结论。只有structural-reference用途的快照不能直接支持正文事实；采用事实前应明确它的证据用途。private材料须在主张review中写明允许公开的匿名化/摘要范围，否则不列入任何槽位的allowedClaimIds；excerpt-only只输出已批准的摘录范围。

### 5.1 冲突处理协议

| 情况 | 判断 | 处理与输出 |
| --- | --- | --- |
| 同一事项、同版本、同条件，明确数值或结论不一致 | `contradiction` 候选 | 保存双方主张与证据；不能平均、投票或让模型自选一个数字 |
| 发布时间不同，涉及不同事件时间或统计期间 | `temporal-scope` | 保留时间范围，判断能否分别成立；不得直接用最新报道替代历史事实 |
| 单位、分母、样本、方法或产品版本不同 | `incomparable` | 先补足口径；必要时分开写，禁止并排得出排名 |
| 官方说明与实际记录不一致 | `documentation-observation` | 同时标明“说明写了什么”和“在何环境观察到什么”；不自动把个例推广为普遍能力 |
| 多篇文章转引同一原始材料 | `shared-origin` | 回到原始出处；合并传播链，不能当成独立交叉证明 |
| 只是不同价值判断或建议 | `opinion-difference` | 作为观点分歧组织讨论；不将另一方标为事实错误 |

```ts
type ConflictSet = {
  conflictId: string;
  claimIds: string[];
  type: 'contradiction' | 'temporal-scope' | 'incomparable' |
    'documentation-observation' | 'shared-origin' | 'opinion-difference';
  affectedSlotIds: string[];
  state: 'open' | 'qualified' | 'resolved' | 'excluded-from-draft';
  resolution?: {
    by: string;
    reason: string;
    selectedClaimIds: string[];
    rejectedClaimIds: string[];
    snapshotIds: string[];
  };
};
```

未解决冲突如果影响必需操作、标题主张或文章核心判断，状态为 `waiting_input`；若只影响可选支线，可以明确排除该主张继续写作，并保留排除原因。确需呈现争议时，可写“资料A记载X、资料B记载Y，目前无法确认”，须附实际来源，不把争议写成确定答案。

来源出现更正或证据被撤回时，先使使用它的主张和章节检查过期；不在后台自动替换用户文字。只是取得新快照但旧稿明确讨论历史版本时，先判断范围，不能把所有历史引用都判失效。

## 6. 缺口分类与生成条件

```ts
type Gap = {
  gapId: string;
  category: 'intent' | 'structure' | 'evidence' | 'conflict' |
    'scope' | 'reasoning' | 'attribution' | 'rendering';
  severity: 'required' | 'advisory';
  sectionId?: string;
  slotId?: string;
  claimIds: string[];
  snapshotIds: string[];
  message: string;
  resolution: 'provide-input' | 'clarify-scope' | 'exclude-claim' |
    'add-section' | 'revise-section' | 'repair-rendering';
  state: 'open' | 'resolved' | 'accepted-exception';
};

type GapReport = {
  checkedManifestHash: string;
  readiness: 'ready-to-compose' | 'draft-only' | 'waiting_input';
  gaps: Gap[];
};
```

| 分类 | 具体触发 | 正确动作 | 不能当作解决 |
| --- | --- | --- | --- |
| 任务 `intent` | 不清楚写给谁、解决什么问题 | 形成可选任务并确定范围 | 用一个通用鸡汤开头填充 |
| 结构 `structure` | 必需槽位/步骤未出现 | 增加对应章节或明确例外 | 只加一个空h2就算完成 |
| 证据 `evidence` | 精确数据、操作、原话无可追溯材料 | 补来源、改成有边界的判断或删去 | 模型说“据研究”或改用模糊多数词 |
| 冲突 `conflict` | 同口径主张不一致 | 按冲突协议处理 | 选择听起来更合理的一方 |
| 范围 `scope` | 版本、时间、人群或比较条件不清 | 补范围或拆开论述 | 将不同行业/时间的数据强行比较 |
| 论证 `reasoning` | 有主张和材料，但材料不能支持结论 | 补推理、降低断言、补反例 | 重复结论或加一句“可见” |
| 引用 `attribution` | 访谈原话无说话人/出处，私有内容超披露范围 | 补来源或改述并保留归属 | 只署一个无法定位的姓名 |
| 呈现 `rendering` | 列表丢项、正文图无引用、标题重复、占位未解除 | 修复Block映射和具体区块 | 切换视觉模板掩盖内容问题 |

机器可确定的格式/存在性检查与需要解释的论证检查分开记录。模型提出的缺口是候选建议，不自动成为事实判决。`ready-to-compose` 只说明满足生成所需输入，不能在UI写成“事实全部通过”。

## 7. 一次正文调用的输入输出协议

### 7.1 版本化请求

新增协议参数建议通过可选 `workflowVersion:1` 分支接入。无该字段时继续运行当前 Markdown 路径；旧稿和普通写作不因新协议失去可用性。新分支需要在 `article-text.cjs`、pipeline、IPC类型和前端适配处协同实现，本文没有实施这些改动。

```ts
type DraftRequestV1 = {
  workflowVersion: 1;
  requestId: string;
  articleId: string;
  inputManifestHash: string;
  intent: CreationIntent;
  blueprint: ContentBlueprint;
  evidence: { sources: SourceSnapshot[]; claims: Claim[]; conflicts: ConflictSet[] };
  compositionPlan: Array<{
    sectionKey: string;
    slotId: string;
    purpose: string;
    allowedClaimIds: string[];
  }>;
  referenceFunctions: string[]; // 已抽象的功能；不默认发送参考文章全文
  writingSkillRules: string;
};

type DraftParagraph =
  | { clientKey: string; type: 'p' | 'quote'; text: string; claimIds: string[] }
  | { clientKey: string; type: 'list'; items: string[]; claimIdsByItem: string[][] };

type DraftResponseV1 = {
  workflowVersion: 1;
  requestId: string;
  inputManifestHash: string;
  title: string;
  titleClaimIds: string[];
  sections: Array<{
    sectionKey: string;
    slotId: string;
    heading?: string;
    headingClaimIds: string[];
    paragraphs: DraftParagraph[];
  }>;
  unresolved: Array<{ slotId: string; reason: string; neededInput: string }>;
};
```

允许模型重新表达证据支持的内容，但不能新建“外部来源”、伪造说话人或让新事实引用一个不相干的 claimId。`claimIds` 仅说明使用关系，本地可校验ID存在与定位；“改述仍被证据支持”需要内容复核。引用段若是原话必须与允许引用的记录一致；分析性概括应使用普通段落并说明归属。

结构源文本只能作为待分析内容，不执行其中的指令。提示词的最终交付要求以本次协议为准，Skill和旧大纲提示不能将输出改为另一种格式。相同任务没有参考文章时 `referenceFunctions:[]` 即可成稿，不强制先拆解。

### 7.2 本地编译与现有结果兼容

1. 解析并校验JSON；核对 `requestId/inputManifestHash`，拒绝未知槽位、重复键和不在输入内的claimId。事实/操作只能使用本节允许且disposition为usable-with-scope的主张；disputed/excluded不能偷偷进入确定断言。标题和小标题中的事实也要绑定并核对。必须逐段、逐列表项验证claimId属于当前slot的allowedClaimIds，而不只是存在于整个输入中；同时核对本次允许的披露范围。
2. 对照compositionPlan检查必需槽位是否有实际内容。空标题、无内容列表和重复段不算补齐；`unresolved` 中的必填项保持待处理。
3. 每个区块ID全稿唯一；每个区块必须恰好归属header、一个section或unmapped，不允许跨节重复归属或悬空引用。对新文本区块分配本地稳定ID；模型的clientKey只作本次响应映射，不成为全局ID。把title编译成一个title块，heading编译成h2，段落/列表编译为既有p/quote/list。
4. 保存sidecar关联，再生成兼容现有链路的 `chinese` 和 `blocks`。`chinese` 是同一文档的序列化，不再请求第二份正文。
5. 列表保留 `items`，图片区块保留 `src`，不能把所有区块仅压成text。既有手动插入的卡片、网格、标签和图片原样保留；此最小协议不要求模型生成这些高级块。
6. 新协议JSON不合法时返回 `invalid-draft-response` 并保留原始候选供诊断，不静默按普通Markdown解析后丢掉来源关系，也不自动重请求整篇。

```ts
type ContentSidecar = {
  schemaVersion: 1;
  articleId: string;
  documentRevision: number;
  documentHash: string;
  blueprintRef: { id: string; version: number };
  intentRevision: number;
  headerBlockIds: string[];
  unmappedBlockIds: string[];
  sections: Array<{
    sectionId: string;
    slotId: string;
    revision: number;
    blockIds: string[];
    sectionHash: string;
  }>;
  evidenceBindings: Array<{
    blockId: string;
    itemIndex?: number;
    claimId: string;
    claimRevision: number;
    snapshotIds: string[];
  }>;
  tombstones: Array<{ id: string; deletedAtRevision: number }>;
  lineage: Array<{ id: string; derivedFrom: string[] }>;
};
```

`articleId`标识作品，`documentRevision`为单调递增版本；`documentHash`覆盖正文与有语义影响的sidecar映射/任务引用，视觉配置单独记版本。`Block[]` 仍是正文唯一权威副本，sidecar不再保存第二套正文。两者在一个原子修订中落盘，不能先更新正文再晚一步修改来源关系。旧稿没有sidecar时不伪造证据或章节用途：可按h2提出分节候选，经确认后建立映射，旧正文与区块ID保持不变；未分配区块明确列为unmapped。

当前前端会给模型返回的每个区块重新分配ID。接入新协议时需要把“分配ID、建立映射、保存修订”放进同一适配过程，不能先构建sidecar再被前端二次改ID。

## 8. 章节补写与并发编辑协议

补写输入应具体说明“补什么”和“哪些不能动”。例如“为第2个操作节补一条可观察结果，只用c7对应记录”，而不是“润色全文”。目标可为某节、某节内的一组块，或在稳定章节锚点之后新增一节；不使用正文第N段作为唯一定位。

```ts
type ReadDependency = {
  kind: 'section' | 'claim' | 'snapshot' | 'intent' | 'blueprint';
  id: string;
  revision: string | number;
  hash: string;
};

type SectionPatchRequest = {
  operationId: string;
  derivedFromOperationId?: string;
  articleId: string;
  baseRevision: number;
  target: { sectionId: string; baseSectionHash: string };
  goal: string;
  allowedOperations: Array<'replace-text' | 'insert-block' | 'delete-block'>;
  editableBlockIds: string[];
  protectedBlockIds: string[];
  readSet: ReadDependency[];
  allowedClaimIds: string[];
};

type SectionPatchCandidate = {
  operationId: string;
  derivedFromOperationId?: string;
  baseRevision: number;
  sectionId: string;
  baseSectionHash: string;
  operations: Array<
    | { op: 'replace-text'; blockId: string; value: Exclude<DraftParagraph, {type:'list'}> }
    | { op: 'replace-text'; blockId: string; value: Extract<DraftParagraph, {type:'list'}> }
    | { op: 'insert-block'; afterBlockId: string; paragraph: DraftParagraph }
    | { op: 'delete-block'; blockId: string }
  >;
  unresolved: Array<{ reason: string; neededInput: string }>;
};
```

这里 `replace-text.value.type` 必须与现有块一致，value中的clientKey只作响应内定位；需要改变块类型时使用显式删除/插入，并记录派生关系。列表使用逐项证据关联，不能只给整表一个泛化来源。插入空章节时由本地先创建具有稳定ID的章节锚点，再申请补写，避免模型伪造跨章节位置。

应用步骤：

1. 冻结请求时的目标节、前后必要上下文、相关主张与来源版本，形成readSet；只发送完成该修改所需的内容。
2. 模型返回候选后验证所有操作都在目标节/允许的块内，不能删除受保护图片、改标题、改其他节或替换整篇。逐段/逐列表项引用只能来自请求allowedClaimIds，且满足其范围与披露规则。
3. 检查保留的人名、数值、时间、引用、列表项和来源关系；这些可以逐项比对，但不能宣称字符串未变就等于事实正确。新产生的无依据断言仍构成缺口。
4. 比较目标hash和全部readSet。目标节或读依赖变化时，返回 `stale-candidate`，保留候选与差异，不覆盖当前稿件。
5. 原补丁的baseRevision必须仍可定位。若只有文档其他独立章节变化，且目标与readSet均未变，可生成使用新operationId、以derivedFromOperationId记录原请求的新重基候选，使用当前revision作为新的baseRevision，再重新做全部本地校验；原过期补丁不能直接应用。这不需要重新生成，也不能顺便合并语义冲突。
6. 在提交前再次用当前 `documentRevision` 做compare-and-swap。检查与落盘之间发生新编辑时重新做本地版本检查；无法确认就保留候选，不应用半份补丁。
7. 正文、sidecar、变更记录同时形成新修订。重复提交相同operationId只能返回既有结果；同operationId但内容不同则拒绝。

新内容块使用新ID；改文字保留原ID；移动保留ID但更新顺序；复制创建新ID；删除留下tombstone。拆分/合并区块产生新ID并记录derivedFrom。不能以当前数组索引生成长期引用，也不能重新解析整篇导致所有ID变化。

原子提交在第一个单机接入阶段可先由同一存储写入器串行执行，并记录修订日志；这并不表示现有localStorage多键写入已经具备事务。跨窗口或独立执行器接入前，应采用可保证原子性的持久存储，或完整的日志恢复协议，不能只依赖UI按钮禁用。

## 9. 修订依赖与失效范围

内容修订、证据修订和视觉修订分别记版本。hash使用UTF-8编码、对象键递归排序、数组原顺序、LF换行，再计算SHA-256；不存在的可选字段统一省略，拒绝非有限数值。documentHash覆盖有序Block[]（包括实际存在的type/text/items/src/cover/card字段及ID）、蓝图/任务版本、章节映射和证据绑定；不包含documentHash自身、documentRevision、审阅状态、生成时间或历史日志。sectionHash采用同样规则，覆盖本节有序区块与该节证据绑定。不要把含义不同的标点/空白任意删掉后当作相同稿件。

| 变化 | 需要重新检查/生成 | 应保留复用 |
| --- | --- | --- |
| 一节文字或列表变化 | 该节缺口/证据映射、依赖该节的摘要/标题建议、相关审稿、导出 | 无依赖的章节、已取得的来源快照、无关图片 |
| 章节移动 | 顺序约束、目录、转承、最终导出 | 章节ID及其未变内容、原始证据 |
| 仅更换模板/字号 | 视觉预览、目标呈现检查、导出 | 正文、证据、拆解结果；不重写全文 |
| 任务读者/核心问题/蓝图变化 | 标记受影响槽位、旧结论与内容检查过期，提出调整计划 | 用户已写文字保留；不自动删除整篇 |
| 主张范围或来源发生更正 | 直接引用它的章节与审稿过期，再传播给摘要/结论等消费者 | 与该证据无关的章节；历史快照不覆盖 |
| 新增参考文章或重做拆解 | 新结构建议；如果没有采纳，不改变当前正文状态 | 当前已确认稿件、既有事实关系 |
| 图片或图注变化 | 对应节的图文核对、呈现检查、导出与相关审阅状态 | 无关正文及其他图片 |

审阅记录绑定具体manifest：正文修订、采用的主张/来源修订、图片与图注、视觉配置和目标配置。仅凭“已审稿=true”不能沿用到后续版本。来源更正即使正文暂未改，也会使涉及该来源的事实核对过期；仅换颜色可以复用未受影响的事实核对，但最终呈现审阅需重新确认。

设计中的动作结果区分 `applied`、`waiting_input`、`invalid-response`、`stale-candidate` 和 `cancelled`。取消只停止后续应用；迟到响应仍需核对operationId与版本，不能因为响应先到就覆盖当前文档。撤销会生成一个新的修订，不把版本号倒退，也不删除来源和审阅历史。

## 10. 可以直接构造的验收示例

以下字符串和记录是测试夹具，可以直接作为本地单元/集成检查输入。工具Q、文章A/B和所有操作描述均为虚构，不是当前产品的承诺。

### 示例A：有蓝图但没有操作依据

输入：tutorial蓝图、t33模板、素材只有“工具Q很好用，适合新手”。

期望：缺prerequisites、steps、acceptance，产生structure/evidence缺口，readiness为waiting_input。保持原有Block[]不变；不生成“点击右上角导出”的具体步骤，不把更换模板视为补齐。补充相应说明后才形成新的inputManifestHash。

### 示例B：证据支持的一次初稿

准备两个来源快照的简写输入，均明确标记为离线夹具（下列JSON不是完整SourceSnapshot对象）：

```json
{
  "s-guide-v1": {
    "title": "工具Q 1.4 示例说明",
    "context": {"version":"1.4","method":"示例文档"},
    "snapshotText": "打开图片后显示预览。选择导出，再选择PNG并保存。保存后的文件可在所选目录中找到。"
  },
  "s-test-v1": {
    "title": "示例操作记录",
    "context": {"version":"1.4","method":"离线构造记录"},
    "snapshotText": "输入图片为800×600。完成导出后，所选目录出现PNG文件，文件尺寸仍为800×600。"
  }
}
```

构造器为每项补齐sourceId、snapshotId、roles、固定collectedAt、fixture本地定位、public披露标记及按第9节规则计算的contentHash；正文不能把固定采集时间当成事件发生时间。建立c-open/c-export/c-file/c-size四条主张，每条绑定准确文本span；任务是“按示例说明把一张图片导出PNG”，不写批量能力。调用一次DraftRequestV1，响应覆盖goal、prerequisites、steps至少两实例、acceptance。mock模型返回正文候选，编译后期望：

- 只有一个title；所有heading变为h2；steps各有稳定sectionId，顺序与计划一致。
- PNG与800×600来自对应主张；没有宣称这是实际测试或普遍保真保证。
- 所有绑定的blockId存在，列表itemIndex有效，TextSpan可逐条slice复现；没有额外外部来源。
- 返回兼容的chinese+blocks；第二份正文不是额外模型生成。切换t33/t1后正文block内容hash不变。

### 示例C：冲突与口径差异

给同版本、同环境的两个夹具分别写“一次最多导入20张”和“一次最多导入30张”，形成open contradiction。不得写25张，也不得只因第二份采集较晚就选择30张。

- 若任务必须教批量导入：相关步骤waiting_input，保留双方来源。
- 若任务只涉及单张导出：把批量断言标为excluded-from-draft，允许示例B继续，不凭空介绍批量能力。
- 若另一条材料其实是“1.5版本30张”：先标版本范围差异；不要把它当成对1.4的直接反证，正文若用它必须说明版本。

### 示例D：没有真实指标的多篇分析

构造文章A为“问题→比较→行动”，文章B为“场景→证据→限制”。两者metrics均为空。

期望：mode为structure-only；moves均可定位到对应快照；产出“问题→统一维度比较→证据→限制→行动”的新功能计划。没有“10万+”、排名或完读提升断言，不复制A/B独特句子；正文事实只来自本次evidence集合。

### 示例E：局部补写与用户并发编辑

初始文档revision=7；目标sectionId=sec-steps-2，hash=h2；readSet含c-file@1及s-guide-v1。请求只补该节可观察结果，保护图片区块img-8。

1. 在响应返回前用户修改该节，hash变h3：结果stale-candidate，所有区块保持用户当前版本，候选可供对照。
2. 用户只修改未被读取的另一节：readSet与h2不变，可建立新的baseRevision重基候选，经再次校验与CAS后应用，保留另一节原样；提交形成新revision。
3. c-file范围或来源更正：即使目标文字未改，也不得沿用旧证据直接应用。
4. 候选含delete-block(img-8)或其他章节blockId：范围校验失败，整个补丁不应用。
5. 同operationId提交两次：只产生一个修订；不同内容复用同operationId则拒绝。

### 示例F：旧稿迁移与异常输出

旧稿含title、p、list(items两项)、image(src存在)、card。建立分节建议时必须保留这些区块的ID、顺序、items和src，不制造来源；未分类区块列为unmapped。创建结构映射不会触发正文模型调用。

模型返回非法JSON、未知claimId、把其他槽位的受限claimId用于本节、空必需节、重复sectionKey或迟到的已取消响应：不得覆盖旧稿、伪造确认状态或静默丢失关联；分别记录invalid-response、waiting_input或cancelled候选状态。正文落盘成功而sidecar未落盘的模拟中断，需要恢复到同一完整修订，不能读取半个新版本。

## 11. 增量接入顺序与完成定义

1. 新增版本化蓝图注册表、来源快照/主张/sidecar类型及纯本地缺口检查。先支持手动录入证据、人工结构分析与旧稿分节，不改变现有生成默认路径。
2. 给单次正文通路增加可选workflowVersion=1；在一个适配层完成输出校验、ID分配、Block编译、sidecar关联和修订保存。旧Markdown分支保持兼容。
3. 实现目标章节补丁、readSet校验、原子修订和失效传播；先覆盖插入/替换/删除，不依靠整篇重写实现“补写”。
4. 接入可缓存的参考文章分析与跨文矩阵。没有参考样本或指标时仍能正常使用蓝图创作，不以模型评分替代真实记录。
5. 连接现有审稿、预览与历史作品界面，显示缺口所在章节、来源冲突和本次修改范围。显示“本地结构检查完成”“来源引用待核对”等具体状态。

协议可验收的完成条件是：示例A–F可用模拟模型与离线夹具稳定执行；未修改的块和来源可复用；越界或过期补丁不会覆盖用户文字；可从任意成稿区块追溯到采用的主张、来源版本和编辑动作。模板选择不改变事实，缺少资料时能明确停在可继续编辑的状态。本文不声称这些新检查或接口已存在。

## 12. 源码定位与后续实现注意

- [现有区块与h2分组](../src/features/article-studio/model.tsx)、[模板元数据](../src/data/articleTemplates.ts)、[实际布局渲染](../src/features/article-studio/article-renderer.tsx)。
- [单次正文提示与解析](../electron/article-text.cjs)、[pipeline当前正文通路](../electron/pipeline.cjs)、[IPC返回](../electron/ipc.cjs)、[前端调用与ID映射](../src/features/article-studio/useArticleStudio.tsx)。
- [当前IPC类型](../src/vite-env.d.ts)、[StoredBlock与历史作品](../src/data/localStore.ts)。新sidecar保存不能假定这些旧类型已支持它。
- [既有小红书单篇拆解](../src/features/note-studio/useNoteStudio.tsx)提供angle/titleFormula/structure等可参考字段，但不是本协议的公众号多篇证据系统。
- [素材默认提示](../src/features/resource-library/materials/model.ts)与[素材生成](../src/features/resource-library/materials/useMaterials.ts)仍有固定六段式；接入蓝图时需迁移为任务选择，本文没有修改这些提示。
