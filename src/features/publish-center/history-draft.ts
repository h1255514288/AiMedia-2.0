import { ARTICLE_TEMPLATES } from '@/data/articleTemplates';
import type { ArticleHistoryItem, DraftItem, QueueItem } from '@/data/localStore';
import { effectiveTemplate } from '@/data/themeOverrides';
import type { CustomTemplate, ThemeOverrides } from '@/data/themeOverrides';
import { buildInlineHtml } from '@/utils/articleHtml';
import { buildSkillInlineHtml } from '@/utils/skillArticleHtml';

export interface HistoryDraftOptions {
  newDraftId: string;
  /** Set only for an explicit template choice made in the publishing flow. */
  publishTemplateId?: string;
  templates?: readonly CustomTemplate[];
  overrides?: Record<string, ThemeOverrides>;
}

/** Exact, temporary version used to guard asynchronous publication results. */
export function publicationHistoryVersion(history: ArticleHistoryItem): string {
  return JSON.stringify({
    title: history.title, blocks: history.blocks, html: history.html,
    templateId: history.templateId, layoutMode: history.layoutMode,
    coverImageUrl: history.coverImageUrl,
  });
}

/** A cache marker only: every resolution still derives HTML from the latest source. */
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${text.length}:${(hash >>> 0).toString(16)}`;
}

/** Pure projection. Never adopt an unlinked same-title draft as this work's source. */
export function draftFromHistory(
  history: ArticleHistoryItem,
  drafts: readonly DraftItem[],
  options: HistoryDraftOptions,
): DraftItem {
  const existing = drafts.find(draft => draft.historyId === history.id && draft.platform === '公众号');
  const publishTemplateId = options.publishTemplateId ?? existing?.publishTemplateId;
  const templates = options.templates || ARTICLE_TEMPLATES;
  const templateId = publishTemplateId || history.templateId;
  const template: CustomTemplate | undefined = templates.find(candidate => candidate.id === templateId)
    || (publishTemplateId ? undefined : ARTICLE_TEMPLATES[0]);
  if (!template) throw Error('所选发布模板已不存在，请重新选择模板。');
  const overrides = { ...template.overrides, ...options.overrides?.[template.id] };
  const bodyBlocks = (history.blocks || []).filter(block => block.type !== 'title');
  const html = !publishTemplateId && history.html
    ? history.html
    : !publishTemplateId && history.layoutMode === 'auto'
      ? buildSkillInlineHtml(history.blocks || []).html
      : buildInlineHtml(bodyBlocks, effectiveTemplate(template, overrides), template.accent, overrides);
  const content = bodyBlocks
    .map(block => block.text || (block.items ? block.items.join('\n') : ''))
    .filter(Boolean)
    .join('\n\n');
  return {
    id: existing?.id || options.newDraftId,
    historyId: history.id,
    historyFingerprint: fingerprint(publicationHistoryVersion(history)),
    publishTemplateId,
    platform: '公众号',
    title: history.title,
    content,
    html,
    templateId: publishTemplateId || history.templateId || template.id,
    status: history.status === '已发布' ? '已发布' : '待发布',
    createdAt: existing?.createdAt || history.time,
  };
}

/** Resolve on confirmation, not from the snapshot used when opening the dialog. */
export function resolvePublicationDraft(
  item: QueueItem,
  histories: readonly ArticleHistoryItem[],
  drafts: readonly DraftItem[],
  options: HistoryDraftOptions & { requiredHistoryId?: string | null },
) {
  const historyId = options.requiredHistoryId || histories.find(history => history.id === item.id)?.id;
  if (historyId) {
    const history = histories.find(candidate => candidate.id === historyId);
    if (!history) throw Error('这篇作品已被删除，请关闭发布窗口后重新选择。');
    const draft = draftFromHistory(history, drafts, options);
    return { historyId, historyVersion: publicationHistoryVersion(history), draft, title: history.title, html: draft.html || draft.content, coverImageUrl: history.coverImageUrl };
  }
  // Old standalone queues have no reliable history relationship. Preserve their
  // unlinked draft path without taking a different same-title work's cache.
  const unlinked = drafts.filter(draft => !draft.historyId && draft.title === item.title);
  const draft = unlinked.find(candidate => candidate.platform === item.platform) || unlinked[0];
  return {
    historyId: undefined,
    historyVersion: undefined,
    draft,
    title: item.title,
    html: draft?.html || draft?.content || item.title,
    coverImageUrl: item.coverImageUrl,
  };
}
