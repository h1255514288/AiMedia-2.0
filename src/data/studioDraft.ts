import type { StoredBlock } from './localStore';
import { normalizeBlockIds } from './articleComposition';

export interface StudioImage { url: string; caption: string; usage: 'body' | 'cover'; }
export interface StudioDraft {
  source: string;
  blocks: StoredBlock[];
  coverImageUrl: string;
  pendingImages?: { name: string; dataUrl: string }[];
  contentType: 'article' | 'sticker';
  historyId: string | null;
  savedAt: string;
  writingReference?: string;
  articleWritingReference?: string;
  articleSourceText?: string;
  hasPendingSourceTask?: boolean;
}
export const STUDIO_DRAFT_KEY = 'wangaohui:working-draft-v1';
export function loadStudioDraft(): StudioDraft | null {
  try {
    const value = JSON.parse(localStorage.getItem(STUDIO_DRAFT_KEY) || 'null');
    if (!value || typeof value.source !== 'string' || !Array.isArray(value.blocks)) return null;
    return { source: value.source.slice(0, 100000), blocks: normalizeBlockIds(value.blocks.filter((block: StoredBlock) => block && typeof block === 'object' && typeof block.type === 'string')), coverImageUrl: typeof value.coverImageUrl === 'string' ? value.coverImageUrl : '', pendingImages: Array.isArray(value.pendingImages) ? value.pendingImages.filter((image: { name?: string; dataUrl?: string }) => typeof image?.name === 'string' && typeof image.dataUrl === 'string').slice(0, 3) : [], contentType: value.contentType === 'sticker' ? 'sticker' : 'article', historyId: typeof value.historyId === 'string' ? value.historyId : null, savedAt: typeof value.savedAt === 'string' ? value.savedAt : '', writingReference: typeof value.writingReference === 'string' ? value.writingReference.slice(0,6000) : '', articleWritingReference: typeof value.articleWritingReference === 'string' ? value.articleWritingReference.slice(0,6000) : undefined, articleSourceText: typeof value.articleSourceText === 'string' ? value.articleSourceText.slice(0,100000) : undefined, hasPendingSourceTask: value.hasPendingSourceTask === true };
  } catch { return null; }
}
export function saveStudioDraft(value: Omit<StudioDraft, 'savedAt'>): string {
  const savedAt = new Date().toISOString();
  localStorage.setItem(STUDIO_DRAFT_KEY, JSON.stringify({ ...value, savedAt }));
  return savedAt;
}
