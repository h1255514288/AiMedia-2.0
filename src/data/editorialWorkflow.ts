import type { WritingProfile } from './writingProfiles';

export type EditorialPlatform = 'wechat' | 'toutiao';
export type EditorialStepId = 'source' | 'write' | 'images' | 'layout' | 'review' | 'publish';
export type EditorialSeverity = 'error' | 'warning' | 'info';

export interface EditorialBlock {
  id?: string;
  type: string;
  text?: string;
  items?: readonly string[];
  src?: string;
  cover?: boolean;
}

export interface EditorialLayout {
  mode: 'auto' | 'fixed';
  templateId?: string;
}

export interface EditorialAction {
  id: string;
  label: string;
  step: EditorialStepId;
  /** 数值越小越应先处理，生成内容和发布动作不会自动执行。 */
  priority: number;
  reason: string;
}

export interface EditorialIssue {
  id: string;
  severity: EditorialSeverity;
  title: string;
  detail: string;
  action: EditorialAction;
  blockIds?: string[];
}

export interface EditorialReviewInput {
  blocks: readonly EditorialBlock[];
  profile?: Partial<WritingProfile>;
  layout?: EditorialLayout;
  platform?: EditorialPlatform;
  coverImageUrl?: string;
  sourceUrls?: readonly string[];
  accountConfigured?: boolean;
  scheduledAt?: string;
  /** 显式传入时间使定时检查可重复测试；省略时不判断是否过期。 */
  now?: string | number | Date;
}

export interface EditorialReview {
  ready: boolean;
  issues: EditorialIssue[];
  actions: EditorialAction[];
  metrics: {
    titleCharacters: number;
    bodyCharacters: number;
    paragraphs: number;
    images: number;
    hasCover: boolean;
    sourceLinks: number;
    duplicateParagraphs: number;
  };
}

export const EDITORIAL_STEPS: readonly { id: EditorialStepId; label: string }[] = [
  { id: 'source', label: '整理素材' },
  { id: 'write', label: '写作成稿' },
  { id: 'images', label: '准备配图' },
  { id: 'layout', label: '选择排版' },
  { id: 'review', label: '发布前审稿' },
  { id: 'publish', label: '分发到平台' },
];

const CONTENT_TYPES = new Set(['p', 'quote', 'card', 'list', 'infoGrid', 'tip', 'badges']);
const PLAIN_LINK = /https?:\/\/[^\s<>\]）)]+/g;

function plainText(value: string): string {
  return value
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, '')
    .replace(/[*_`#>]/g, '')
    .trim();
}

function characterCount(value: string): number {
  return Array.from(plainText(value).replace(/\s/g, '')).length;
}

function blockText(block: EditorialBlock): string {
  return [block.text || '', ...(block.items || [])].filter(Boolean).join('\n');
}

function unfinishedMarkdown(value: string): boolean {
  const withoutEscapes = value.replace(/\\./g, '');
  const withoutLinks = withoutEscapes.replace(/!?\[[^\]]*\]\([^)]*\)/g, '');
  const fences = (withoutEscapes.match(/```/g) || []).length;
  const bold = (withoutLinks.match(/\*\*/g) || []).length;
  return fences % 2 === 1 || bold % 2 === 1 || /!?\[[^\]\n]*\]\([^)]*$/.test(withoutLinks)
    || /\[[^\]\n]*$/.test(withoutLinks);
}

/** 本地可计算的编辑检查；不查询网络、不验证事实，也不代表平台审核结果。 */
export function reviewArticle(input: EditorialReviewInput): EditorialReview {
  const issues: EditorialIssue[] = [];
  const title = input.blocks.find((block) => block.type === 'title')?.text || '';
  const content = input.blocks.filter((block) => CONTENT_TYPES.has(block.type));
  const paragraphs = content.filter((block) => block.type === 'p');
  const allText = input.blocks.map(blockText).join('\n');
  const bodyCharacters = content.reduce((sum, block) => sum + characterCount(blockText(block)), 0);
  const titleCharacters = characterCount(title);
  const images = input.blocks.filter((block) => block.type === 'image' && !!block.src?.trim());
  const hasCover = !!input.coverImageUrl?.trim() || images.some((block) => block.cover);
  const links = new Set([
    ...(allText.match(PLAIN_LINK) || []),
    ...(input.sourceUrls || []).filter((url) => /^https?:\/\//i.test(url.trim())),
  ]);
  const add = (id: string, severity: EditorialSeverity, title: string, detail: string,
    step: EditorialStepId, label: string, priority: number, blockIds?: string[]) => {
    issues.push({ id, severity, title, detail, action: { id, label, step, priority, reason: detail }, blockIds });
  };
  const idsOf = (blocks: readonly EditorialBlock[]) => blocks.flatMap((block) => block.id ? [block.id] : []);

  if (!titleCharacters) add('missing-title', 'error', '还没有文章标题', '补充一个能概括正文的标题，再检查预览与发布参数。', 'write', '补充标题', 10);
  else if (input.platform === 'wechat' && titleCharacters > 64) add('wechat-title-limit', 'error', `公众号标题有 ${titleCharacters} 个字符`, '腾讯客服《图文消息编辑方法》列出标题不超过 64 字；请缩短后再到平台草稿中确认。', 'write', '缩短公众号标题', 15);
  else if (titleCharacters > 30) add('long-title', 'warning', `标题有 ${titleCharacters} 个字符`, '超过本地建议的 30 字阅读长度，请检查信息流截断；平台最终限制以发布页面为准。', 'write', '精简标题', 35);
  if (!bodyCharacters) add('missing-body', 'error', '还没有可审阅的正文', '先写入正文、清单或说明内容。标题与图片不计入正文长度。', 'write', '补充正文', 10);
  else if (bodyCharacters < 200) add('short-body', 'warning', `正文约 ${bodyCharacters} 字`, '短文、通知可保留；若是教程或测评，请检查是否缺少背景、步骤或结论。', 'write', '检查内容完整性', 45);
  else if (bodyCharacters > 8000) add('long-body', 'info', `正文约 ${bodyCharacters} 字`, '长文建议检查章节导航、段落长度与读者阅读负担，这不是平台字数上限。', 'layout', '检查长文结构', 75);
  if (!hasCover) add('missing-cover', 'warning', '还没有指定封面', '当前文章中未检测到封面标记或封面地址；请在发布前选择并核对平台封面裁切。', 'images', '准备封面', 40);
  if (!images.length) add('missing-images', 'info', '正文没有配图', '纯文字文章可以继续；需要图解或实物证据时，请加入自有或获授权的图片。', 'images', '检查配图需求', 80);

  const normalized = paragraphs.map((block) => ({ block, value: plainText(block.text || '').replace(/[\s，。！？、,.!?;；:：]/g, '') }));
  const seen = new Set<string>();
  const duplicates = normalized.filter(({ value }) => {
    if (Array.from(value).length < 20) return false;
    const duplicate = seen.has(value);
    seen.add(value);
    return duplicate;
  });
  if (duplicates.length) add('duplicate-paragraphs', 'warning', `${duplicates.length} 段正文重复出现`, '按去除空白与常见标点后的全文精确匹配；请确认是否为误粘贴，检查不代表语义去重。', 'write', '检查重复段落', 30, idsOf(duplicates.map(({ block }) => block)));
  const longParagraphs = paragraphs.filter((block) => characterCount(block.text || '') > 300);
  if (longParagraphs.length) add('long-paragraphs', 'warning', `${longParagraphs.length} 段正文超过 300 字`, '这是本地阅读建议。可在完整语句之间拆段，保留论证连续性。', 'write', '拆分过长段落', 50, idsOf(longParagraphs));
  const markdown = input.blocks.filter((block) => unfinishedMarkdown(blockText(block)));
  if (markdown.length) add('unfinished-markdown', 'warning', '发现可能未闭合的 Markdown', '检查加粗、代码围栏及链接括号；此检查为字符启发式，请以实际预览为准。', 'write', '修正未闭合标记', 25, idsOf(markdown));
  const placeholders = input.blocks.filter((block) => /\b(?:TODO|TBD|Lorem ipsum)\b|待补充|待填写|此处填写|这里是.{0,8}(?:标题|正文)|\{\{[^}]+\}\}|\[待[^\]]*\]/i.test(blockText(block)));
  if (placeholders.length) add('placeholders', 'warning', '发现待填写或示例占位文字', '逐项确认占位文字是否已替换，避免把模板提示当成正文发布。', 'write', '检查占位内容', 20, idsOf(placeholders));
  const factual = /\d+(?:\.\d+)?\s*(?:%|％|万元|亿元|万|亿|人|年|月|日)|研究(?:表明|显示)|报告(?:显示|指出)|据.{0,12}(?:统计|报道)|调查显示/.test(allText);
  if (factual && links.size === 0) add('missing-sources', 'warning', '含数据或事实表述，尚未检测到来源链接', '本地仅识别数字与常见事实用语，不能判断真伪；请人工核对出处、日期、统计口径并补充可追溯来源。', 'review', '补充并核对来源', 35);
  else if (links.size) add('verify-sources', 'info', `检测到 ${links.size} 个来源或正文链接`, '有链接不代表内容已核实；请人工打开原始资料并确认引用准确、链接可用。', 'review', '人工核对来源', 85);
  if (!input.layout || (input.layout.mode === 'fixed' && !input.layout.templateId)) add('missing-layout', 'info', '还没有明确排版方案', '选择自动排版或固定模板，再用目标平台预览检查标题层级与移动端阅读。', 'layout', '选择排版方案', 65);
  if (input.profile && (!input.profile.audience?.trim() || !input.profile.purpose?.trim())) add('incomplete-profile', 'info', '目标读者或写作目的尚未填写', '这不会阻止编辑；补齐后便于判断内容是否回答了读者的问题。', 'source', '完善写作目标', 70);
  if (input.accountConfigured === false) add('missing-account', 'warning', '还没有选择可用发布账号', '到账号中心确认登录状态，再选择目标账号；本地检查不会登录或发布。', 'publish', '配置发布账号', 60);
  else if (input.accountConfigured === undefined) add('check-account', 'info', '发布前确认目标账号与时间', '尚未传入账号配置状态，请在分发步骤核对账号、草稿或发布方式。', 'publish', '检查分发设置', 90);
  if (input.scheduledAt) {
    const time = Date.parse(input.scheduledAt);
    const now = input.now === undefined ? undefined : new Date(input.now).getTime();
    if (!Number.isFinite(time)) add('invalid-schedule', 'warning', '计划发布时间无法识别', '重新选择有效时间，并核对本机时区和任务执行条件。', 'publish', '调整发布时间', 55);
    else if (now !== undefined && Number.isFinite(now) && time <= now) add('past-schedule', 'warning', '计划发布时间已经过去', '请明确选择立即执行、跳过或重新安排，避免误以为任务仍在等待。', 'publish', '重新安排发布时间', 55);
  }
  const actions = issues.map((issue) => issue.action).sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  return { ready: !issues.some((issue) => issue.severity === 'error'), issues, actions,
    metrics: { titleCharacters, bodyCharacters, paragraphs: paragraphs.length, images: images.length, hasCover, sourceLinks: links.size, duplicateParagraphs: duplicates.length } };
}

export interface EditorialWorkflowInput extends EditorialReviewInput {
  sourceText?: string;
  imagesReviewed?: boolean;
  reviewed?: boolean;
  published?: boolean;
}

/** 工作流状态描述已知的本地状态，下一步只提供建议，不替用户自动调用模型或发布。 */
export function buildEditorialWorkflow(input: EditorialWorkflowInput) {
  const review = reviewArticle(input);
  const written = review.metrics.bodyCharacters > 0;
  const complete: Record<EditorialStepId, boolean> = {
    source: !!input.sourceText?.trim() || written,
    write: written && review.metrics.titleCharacters > 0,
    images: !!input.imagesReviewed || review.metrics.hasCover || review.metrics.images > 0,
    layout: !!input.layout && (input.layout.mode === 'auto' || !!input.layout.templateId),
    review: !!input.reviewed && review.ready,
    publish: !!input.published,
  };
  const firstPending = EDITORIAL_STEPS.find((step) => !complete[step.id])?.id;
  const steps = EDITORIAL_STEPS.map((step) => ({ ...step,
    status: complete[step.id] ? 'complete' as const : step.id === firstPending ? 'current' as const : 'pending' as const,
  }));
  let nextAction: EditorialAction | undefined;
  if (!complete.source) nextAction = { id: 'import-source', step: 'source', label: '整理创作素材', priority: 0, reason: '加入原始资料或明确主题，开始一篇作品。' };
  else if (!complete.write) nextAction = review.actions.find((action) => action.step === 'write') || { id: 'write-article', step: 'write', label: '开始写作', priority: 10, reason: '根据素材与写作目标完成初稿。' };
  else if (!input.published) nextAction = review.actions.find((action) => action.priority < 60);
  if (!nextAction && firstPending && !input.published) nextAction = { id: firstPending === 'publish' ? 'prepare-publish' : `complete-${firstPending}`, step: firstPending,
    label: { source: '整理素材', write: '完成初稿', images: '确认配图与封面', layout: '检查排版预览', review: '完成人工审稿', publish: '核对并分发' }[firstPending],
    priority: 60, reason: firstPending === 'publish' ? '核对目标账号、封面和发布方式后，由你确认发布。' : '按当前作品状态继续准备；本地建议不会触发外部调用。' };
  return { steps, nextAction, actions: review.actions, review, progress: steps.filter((step) => step.status === 'complete').length };
}
