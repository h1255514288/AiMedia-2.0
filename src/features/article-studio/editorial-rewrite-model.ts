import type { Block } from './model';

/** Include the document session and every block, including attachment order. */
export function editorialFingerprint(documentId: string, blocks: readonly Block[]): string {
  if (typeof documentId !== 'string' || !documentId.trim() || !Array.isArray(blocks))
    throw Error('稿件版本信息无效，请重新打开修订窗口。');
  return JSON.stringify({ documentId, blocks });
}

const isText = (block: Pick<Block, 'type'>) => block.type !== 'image' && block.type !== 'divider';
const allowedKeys = new Set(['id', 'type', 'text', 'items']);
function fail(detail: string): never { throw Error(`修订候选结构不完整：${detail}。原稿未修改。`); }

/** Merge wording only. Never reparse the article or reposition its attachments. */
export function mergeEditorialRewrite(current: Block[], candidate: EditorialRewriteBlock[]): Block[] {
  if (!Array.isArray(current) || !current.length || !Array.isArray(candidate) || !candidate.length)
    fail('没有可用的正文内容');
  const seen = new Set<string>();
  for (const block of current) {
    if (!block || typeof block.id !== 'string' || !block.id.trim() || seen.has(block.id))
      fail('原稿内容块标识缺失或重复，请重新载入稿件');
    seen.add(block.id);
  }
  const originals = current.filter(isText);
  if (!originals.length || candidate.length !== originals.length) fail('内容块数量与原稿不同');
  const byId = new Map<string, EditorialRewriteBlock>();
  for (const block of candidate) {
    if (!block || typeof block !== 'object' || Array.isArray(block)
      || typeof block.id !== 'string' || !block.id.trim() || byId.has(block.id))
      fail('候选内容块标识缺失或重复');
    if (Object.keys(block).some(key => !allowedKeys.has(key))) fail('候选包含正文以外的字段');
    byId.set(block.id, block);
  }

  const changes = new Map<string, Block>();
  for (const block of originals) {
    const revised = byId.get(block.id);
    if (!revised) fail('候选缺少原稿内容块，或加入了其他内容块');
    if (revised.type !== block.type) fail('内容块类型发生变化');
    if (Array.isArray(block.items)) {
      if (!Array.isArray(revised.items) || revised.items.length !== block.items.length)
        fail('列表或信息卡的项目数量发生变化');
      if (revised.items.some((item, index) => typeof item !== 'string' || item.includes('\0')
        || !item.trim() && (block.items![index].trim() || item !== block.items![index])))
        fail('列表或信息卡缺少有效文字');
      if (revised.text !== undefined && revised.text !== block.text) fail('列表或信息卡的文字字段发生变化');
      if (revised.items.some((item, index) => item !== block.items![index]))
        changes.set(block.id, { ...block, items: [...revised.items] });
    } else {
      if (revised.items !== undefined) fail('普通段落被改成列表');
      if (typeof revised.text !== 'string' || revised.text.includes('\0')
        || !revised.text.trim() && ((block.text || '').trim() || revised.text !== (block.text || '')))
        fail('段落缺少有效文字');
      if (['title', 'h2', 'quote'].includes(block.type) && revised.text !== (block.text || ''))
        fail('标题、章节标题或引用发生变化');
      if (revised.text !== (block.text || '')) changes.set(block.id, { ...block, text: revised.text });
    }
  }
  // Equal length plus every original ID present also rules out unexpected IDs.
  if (!changes.size) return current;
  return current.map(block => changes.get(block.id) || block);
}
