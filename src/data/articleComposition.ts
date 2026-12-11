/** Stable block positions shared by fixed templates and automatic layout. */
export interface CompositionBlock {
  id: string;
  type: string;
  text?: string;
  items?: string[];
  src?: string;
}

export interface ArticleSection<T extends CompositionBlock = CompositionBlock> {
  id: string;
  title: string;
  blocks: T[];
  characters: number;
  imageCount: number;
  /** Last content block in this section; images and dividers are not anchors. */
  anchorId: string | null;
}

export interface ImageTarget { id: string; label: string; sectionId: string }
export interface ArticleImageInput { url: string; caption?: string }

const CONTENT_TYPES = new Set(['p', 'quote', 'card', 'list', 'infoGrid', 'badges', 'tip', 'cta', 'follow']);
const LABELS: Record<string, string> = {
  title: '标题', subtitle: '副标题', h2: '小标题', p: '正文', quote: '引用',
  card: '重点卡片', list: '清单', infoGrid: '信息卡', badges: '标签组',
  tip: '提示', cta: '引导文字', follow: '关注引导',
};
const newId = () => `b-${crypto.randomUUID()}`;
const blockText = (block: CompositionBlock) => block.items ? block.items.join(' ') : block.text || '';
const excerpt = (text: string, limit = 28) => {
  const characters = Array.from(text.replace(/\s+/g, ' ').trim());
  return characters.slice(0, limit).join('') + (characters.length > limit ? '…' : '');
};

/** Repair only missing/duplicate IDs. Keep every valid block and first existing ID. */
export function normalizeBlockIds<T extends { id?: unknown }>(blocks: readonly T[]): Array<T & { id: string }> {
  const reserved = new Set(blocks.flatMap(block => typeof block.id === 'string' && block.id.trim() ? [block.id] : []));
  const seen = new Set<string>();
  return blocks.map(block => {
    if (typeof block.id === 'string' && block.id.trim() && !seen.has(block.id)) {
      seen.add(block.id);
      return block as T & { id: string };
    }
    let id = newId();
    while (reserved.has(id)) id = newId();
    reserved.add(id); seen.add(id);
    return { ...block, id };
  });
}

/** Group existing blocks without mutating text, order, objects or IDs. */
export function buildArticleOutline<T extends CompositionBlock>(blocks: readonly T[]): ArticleSection<T>[] {
  if (!blocks.length) return [];
  const ids = new Set(blocks.map(block => block.id));
  let introId = '__intro__';
  while (ids.has(introId)) introId += '_';
  const sections: ArticleSection<T>[] = [];
  for (const block of blocks) {
    if (!sections.length || block.type === 'h2') {
      sections.push({ id: block.type === 'h2' ? block.id : introId,
        title: block.type === 'h2' ? block.text?.trim() || '未命名章节' : '开篇',
        blocks: [], characters: 0, imageCount: 0, anchorId: null });
    }
    const section = sections[sections.length - 1];
    section.blocks.push(block);
    if (CONTENT_TYPES.has(block.type)) section.characters += Array.from(blockText(block).replace(/\s/g, '')).length;
    if (block.type === 'image') section.imageCount += 1;
    if (block.type !== 'image' && block.type !== 'divider') section.anchorId = block.id;
  }
  return sections;
}

/** Each option points to a real content ID, so preceding edits do not shift it. */
export function getImageTargets(blocks: readonly CompositionBlock[]): ImageTarget[] {
  return buildArticleOutline(blocks).flatMap(section => section.blocks
    .filter(block => block.type !== 'image' && block.type !== 'divider')
    .map(block => ({ id: block.id, sectionId: section.id,
      label: `${section.title} · ${LABELS[block.type] || '内容'}${blockText(block).trim() ? `「${excerpt(blockText(block))}」` : ''}后` })));
}

function anchorIndex(blocks: readonly CompositionBlock[], afterId: string | null): number {
  if (afterId === null) return -1;
  const matches = blocks.flatMap((block, index) => block.id === afterId ? [index] : []);
  if (matches.length === 0) throw new Error('插入位置已不存在，请重新选择章节或段落');
  if (matches.length > 1) throw new Error('插入位置的标识重复，请重新载入稿件后再试');
  return matches[0];
}

/** Insert one new body image. An empty caption stays empty, including after reload. */
export function insertArticleImage<T extends CompositionBlock>(
  blocks: readonly T[], image: ArticleImageInput, afterId: string | null,
): T[] {
  const index = anchorIndex(blocks, afterId);
  if (!image.url?.trim()) throw new Error('图片文件不可用，请重新选择图片');
  const ids = new Set(blocks.map(block => block.id));
  let id = newId();
  while (ids.has(id)) id = newId();
  const block = { id, type: 'image', src: image.url, text: image.caption ?? '' } as T;
  return [...blocks.slice(0, index + 1), block, ...blocks.slice(index + 1)];
}

/** Reposition the original image object and retain all other block identities. */
export function moveArticleImage<T extends CompositionBlock>(
  blocks: readonly T[], imageId: string, afterId: string | null,
): T[] {
  const matches = blocks.filter(block => block.id === imageId);
  if (matches.length !== 1 || matches[0].type !== 'image') throw new Error('待移动的图片已不存在或标识重复，请重新选择');
  if (afterId === imageId) throw new Error('不能把图片放在它自己之后，请选择章节或段落');
  // Validate before removing anything, including stale IDs and duplicate anchors.
  anchorIndex(blocks, afterId);
  const next = blocks.filter(block => block.id !== imageId);
  next.splice(anchorIndex(next, afterId) + 1, 0, matches[0]);
  return next;
}
