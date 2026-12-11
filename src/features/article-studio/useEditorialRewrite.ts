import { useEffect, useMemo, useRef, useState } from 'react';
import type { Block } from './model';
import { editorialFingerprint } from './editorial-rewrite-model';

export type EditorialRewriteGoal = 'natural' | 'concise' | 'clarify';
export type EditorialRewriteStrength = 'light' | 'standard';

export interface EditorialRewriteCandidate {
  sourceBlocks: Block[];
  blocks: EditorialRewriteBlock[];
  fingerprint: string;
  documentId: string;
  unchanged: boolean;
  changes: {
    totalBlocks: number;
    changedBlocks: number;
    changedItems: number;
    charactersBefore: number;
    charactersAfter: number;
  };
  warnings: string[];
}

export interface EditorialRewriteOptions {
  blocks: Block[];
  documentId: string;
  onAdopt: (expectedFingerprint: string, candidate: EditorialRewriteBlock[]) => void;
}

const contentText = (block: { text?: string; items?: string[] }) => block.items ? block.items.join('\n') : block.text || '';
const failureMessage = (error: unknown) => error instanceof Error ? error.message : '表达修订失败，请检查文字接口后重试。';

/** One explicit request yields a separate candidate; document changes never get overwritten. */
export function useEditorialRewrite({ blocks, documentId, onAdopt }: EditorialRewriteOptions) {
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState<EditorialRewriteGoal>('natural');
  const [strength, setStrength] = useState<EditorialRewriteStrength>('standard');
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [candidate, setCandidate] = useState<EditorialRewriteCandidate | null>(null);
  const currentFingerprint = editorialFingerprint(documentId, blocks);
  const latest = useRef({ blocks, documentId, fingerprint: currentFingerprint, onAdopt });
  latest.current = { blocks, documentId, fingerprint: currentFingerprint, onAdopt };
  const live = useRef(true);
  const opened = useRef(false);
  const operation = useRef(0);
  const request = useRef('');
  const busyRef = useRef(false);
  const priorDocument = useRef(documentId);

  const invalidate = () => {
    operation.current += 1;
    const id = request.current;
    request.current = '';
    busyRef.current = false;
    if (id) void Promise.resolve(window.wangaohui?.cancelGeneration?.({ requestId: id })).catch(() => {});
  };

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; opened.current = false; invalidate(); };
  }, []);

  useEffect(() => {
    if (priorDocument.current === documentId) return;
    priorDocument.current = documentId;
    opened.current = false;
    invalidate();
    setOpen(false);
    setBusy(false);
    setLoadingConfig(false);
    setCandidate(null);
    setError('');
    setStatus('');
  }, [documentId]);

  const show = async () => {
    invalidate();
    const token = operation.current;
    const expectedDocument = latest.current.documentId;
    opened.current = true;
    setOpen(true);
    setBusy(false);
    setCandidate(null);
    setError('');
    setStatus('');
    setConfigured(false);
    setModel('');
    setLoadingConfig(true);
    try {
      const config = await window.wangaohui?.readAiConfig();
      if (!config?.ok) throw Error(config?.error || '请在桌面软件中配置文字模型后使用表达修订。');
      if (!live.current || !opened.current || token !== operation.current || latest.current.documentId !== expectedDocument) return;
      const useQiling = config.service === 'qiling';
      const ready = useQiling ? !!config.qilingConfigured && !!config.qilingModel : !!config.hasApiKey && !!config.baseUrl && !!config.model;
      setModel((useQiling ? config.qilingModel : config.model) || '');
      setConfigured(ready);
      if (!ready) setError('当前文字模型尚未配置完整。请到「AI 配置」保存接口、模型和密钥，再重新打开此窗口。');
    } catch (failure) {
      if (live.current && opened.current && token === operation.current) setError(failureMessage(failure));
    } finally {
      if (live.current && token === operation.current) setLoadingConfig(false);
    }
  };

  const close = () => {
    opened.current = false;
    invalidate();
    setOpen(false);
    setBusy(false);
    setLoadingConfig(false);
    setCandidate(null);
    setError('');
    setStatus('');
  };

  const cancel = () => {
    invalidate();
    setBusy(false);
    setStatus('已停止等待，迟到结果不会采用。已提交的请求以服务商记录为准。');
  };

  const sourceTextBlocks = blocks.filter(block => block.type !== 'image' && block.type !== 'divider');
  const characters = sourceTextBlocks.reduce((total, block) => total + Array.from(contentText(block)).length, 0);
  const hasEditableText = sourceTextBlocks.some(block => !['title', 'h2', 'quote'].includes(block.type) && contentText(block).trim());
  const limitError = characters > 20000 ? '当前文字超过 20000 字，请先缩短稿件；不会静默截断或自动分段提交。'
    : sourceTextBlocks.length > 300 ? '当前文字模块超过 300 个，请先整理稿件后再修订。' : '';

  const start = async () => {
    if (busyRef.current || !opened.current || !configured || loadingConfig || !hasEditableText || limitError) return;
    const source = latest.current;
    const snapshot = structuredClone(source.blocks);
    const fingerprint = source.fingerprint;
    const expectedDocument = source.documentId;
    const token = ++operation.current;
    const requestId = crypto.randomUUID();
    request.current = requestId;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setCandidate(null);
    setStatus('正在使用当前文字模型生成修订候选，原稿暂不替换。');
    try {
      if (!window.wangaohui?.editorialRewrite) throw Error('当前软件版本尚未包含表达修订接口，请更新本地版本。');
      const result = await window.wangaohui.editorialRewrite({ requestId,
        blocks: snapshot.filter(block => block.type !== 'image' && block.type !== 'divider'),
        goal, strength, confirmed: true });
      if (!live.current || !opened.current || token !== operation.current || latest.current.documentId !== expectedDocument) return;
      if (!result?.ok || !Array.isArray(result.blocks) || !result.blocks.length) throw Error(result?.error || '接口未返回可用的修订候选，原稿已保留。');
      const originals = new Map(snapshot.map(block => [block.id, block]));
      const changed = result.blocks.filter(block => {
        const original = originals.get(block.id);
        return !original || original.text !== block.text || JSON.stringify(original.items) !== JSON.stringify(block.items);
      });
      const charsBefore = snapshot.filter(block => block.type !== 'image' && block.type !== 'divider')
        .reduce((total, block) => total + Array.from(contentText(block)).length, 0);
      const charsAfter = result.blocks.reduce((total, block) => total + Array.from(contentText(block)).length, 0);
      const unchanged = result.unchanged === true || changed.length === 0;
      setCandidate({ sourceBlocks: snapshot, blocks: result.blocks, fingerprint, documentId: expectedDocument,
        unchanged, changes: result.changes || { totalBlocks: result.blocks.length, changedBlocks: changed.length,
          changedItems: 0, charactersBefore: charsBefore, charactersAfter: charsAfter },
        warnings: Array.isArray(result.warnings) ? result.warnings.filter((warning): warning is string => typeof warning === 'string') : [] });
      setStatus(unchanged ? '未发现可采用的文字变化，原稿没有替换。可调整修订目标或强度后主动重试。' : '修订候选已生成。比较改动后，再决定是否采用。');
    } catch (failure) {
      if (live.current && opened.current && token === operation.current) { setError(failureMessage(failure)); setStatus('原稿已保留，未自动重试。'); }
    } finally {
      if (token === operation.current) {
        request.current = '';
        busyRef.current = false;
        if (live.current) setBusy(false);
      }
    }
  };

  const stale = !!candidate && candidate.fingerprint !== currentFingerprint;
  const adopt = () => {
    if (!opened.current || !candidate || candidate.unchanged || busyRef.current) return;
    if (candidate.fingerprint !== latest.current.fingerprint || candidate.documentId !== latest.current.documentId) {
      setError('正文、图片或作品已变化，此候选不能覆盖当前稿件。请按当前内容重新生成。');
      return;
    }
    try {
      latest.current.onAdopt(candidate.fingerprint, candidate.blocks);
      close();
    } catch (failure) { setError(failureMessage(failure)); }
  };

  const discard = () => { setCandidate(null); setError(''); setStatus('已放弃候选，原稿保持原样。'); };
  const diffBlocks = useMemo(() => {
    if (!candidate) return [];
    const source = new Map(candidate.sourceBlocks.map(block => [block.id, block]));
    return candidate.blocks.map((block, index) => {
      const original = source.get(block.id);
      const before = original ? contentText(original) : '';
      const after = contentText(block);
      return { id: block.id, type: block.type, source: before, candidate: after, changed: before !== after, index };
    }).sort((a, b) => Number(b.changed) - Number(a.changed) || a.index - b.index);
  }, [candidate]);

  return { open, show, close, start, cancel, adopt, discard,
    goal, setGoal, strength, setStrength, loadingConfig, configured, model, busy, error, status,
    candidate, stale, diffBlocks, characters, limitError, hasEditableText,
    canStart: !busy && !loadingConfig && configured && hasEditableText && !limitError,
    canAdopt: !busy && !!candidate && !candidate.unchanged && !stale };
}
