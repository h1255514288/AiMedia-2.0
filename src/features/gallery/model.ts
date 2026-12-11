import type { AssetItem } from "@/data/localStore";
import { readImage } from "@/utils/imageStore";
import type { GalleryImage } from "./api";

export interface GallerySource {
  server: string; imageId: string; category: string; title: string; tags: string[];
  sourceUrl?: string; creator?: string; license?: string; licenseUrl?: string; tagSource?: string;
}
export type GalleryAsset = AssetItem & {
  category?: string; creator?: string; license?: string; licenseUrl?: string;
  tagSource?: string; remoteId?: string; galleryServer?: string; contentHash?: string;
  gallerySources?: GallerySource[];
};
export interface GalleryUseImage { url: string; caption: string; usage: "body" | "cover" }
export interface GalleryCenterProps {
  active?: boolean;
  onUseImage?: (image: GalleryUseImage) => void;
  onOpenMedia?: (image?: GalleryUseImage) => void;
}
export const DEFAULT_CATEGORIES = ["操作截图", "科技数码", "工作学习", "生活方式", "自然风景", "人物场景", "图表资料", "封面插画", "其他"];
export const ASSETS_EVENT = "wangaohui:assets-changed";
export const PAGE_SIZE = 12;
export function splitTags(value: string): string[] {
  return [...new Set(value.split(/[,，;；\n]/).map(tag => tag.trim()).filter(Boolean))].slice(0, 24);
}
export function localCategory(asset: GalleryAsset): string {
  return asset.category || asset.tags?.[0] || "未分类";
}
export function localCategories(asset: GalleryAsset): string[] {
  return [...new Set([localCategory(asset), ...(asset.gallerySources || []).map(source => source.category)].filter(Boolean))];
}
export function hasRemoteSource(asset: GalleryAsset, imageId: string, server: string): boolean {
  return asset.remoteId === imageId && asset.galleryServer === server || !!asset.gallerySources?.some(source => source.imageId === imageId && source.server === server);
}
export function sourceRecord(image: GalleryImage, server: string, category: string): GallerySource {
  return { server, imageId: image.id, category, title: image.title, tags: image.tags || [],
    sourceUrl: safeLink(image.sourceUrl), creator: image.creator, license: image.license,
    licenseUrl: safeLink(image.licenseUrl), tagSource: image.tagSource || "source+category-rules" };
}
export function mergeRemoteSource(asset: GalleryAsset, image: GalleryImage, server: string, category: string, hash: string): Partial<GalleryAsset> {
  const sources = [...(asset.gallerySources || [])];
  if (!sources.some(source => source.server === server && source.imageId === image.id)) sources.push(sourceRecord(image, server, category));
  return { gallerySources: sources, contentHash: hash, tags: [...new Set([...(asset.tags || []), ...(image.tags || [])])],
    sourceUrl: asset.sourceUrl || safeLink(image.sourceUrl), creator: asset.creator || image.creator,
    license: asset.license || image.license, licenseUrl: asset.licenseUrl || safeLink(image.licenseUrl),
    remoteId: asset.remoteId || image.id, galleryServer: asset.galleryServer || server };
}
export function sourceLabel(source?: string): string {
  if (!source) return "历史标签";
  if (source === "manual") return "手动标注";
  if (source.includes("source") && source.includes("rule")) return "源标签 + 分类规则";
  if (source.includes("rule")) return "分类规则";
  if (source.includes("source")) return "源标签";
  return "来源标注";
}
export function classifyLocal(name: string, tags: string[], selectedCategory: string): { category: string; tagSource: string } {
  if (selectedCategory) return { category: selectedCategory, tagSource: "manual" };
  const text = `${name} ${tags.join(" ")}`;
  const rules: Array<[RegExp, string]> = [
    [/截图|截屏|screenshot|screen[_ -]?shot/i, "操作截图"],
    [/图表|报表|数据|chart|graph/i, "图表资料"],
    [/封面|插画|cover|illustration/i, "封面插画"],
    [/科技|数码|电脑|手机|tech|computer/i, "科技数码"],
    [/工作|办公|学习|教育|office|study/i, "工作学习"],
    [/自然|风景|山|海|landscape|nature/i, "自然风景"],
    [/人物|人像|portrait|people/i, "人物场景"],
    [/生活|食物|美食|家居|food|lifestyle/i, "生活方式"],
  ];
  return { category: rules.find(([pattern]) => pattern.test(text))?.[1] || "其他", tagSource: "filename-rules" };
}
export function safeLink(value?: string): string | undefined {
  if (!value) return undefined;
  try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : undefined; }
  catch { return undefined; }
}
export function errorText(error: unknown): string { return error instanceof Error ? error.message : "操作失败，请重试"; }
export function jobFinished(status: string): boolean { return !["queued", "running"].includes(status); }
export const JOB_LABEL: Record<string, string> = { queued: "排队中", running: "采集中", succeeded: "采集完成", partial: "部分完成", failed: "采集失败", interrupted: "采集中断" };
export function validateImageData(data: string): void {
  if (!/^data:image\/(png|jpe?g|webp|gif|avif|bmp);base64,/i.test(data)) throw new Error("图片格式不支持，请使用 PNG、JPEG、WebP、GIF、AVIF 或 BMP");
  if (data.length > 45 * 1024 * 1024) throw new Error("图片过大，请选择小于 32 MB 的图片");
}
export async function imageHash(data: string): Promise<string> {
  validateImageData(data);
  const raw = atob(data.slice(data.indexOf(",") + 1));
  const bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map(byte => byte.toString(16).padStart(2, "0")).join("");
}
export async function existingHashes(assets: GalleryAsset[]): Promise<Map<string, GalleryAsset>> {
  const hashes = new Map<string, GalleryAsset>();
  for (const asset of assets) {
    if (asset.contentHash) { hashes.set(asset.contentHash, asset); continue; }
    if (!asset.dataUrl || !/^(data:image\/|wgh-image:\/\/)/i.test(asset.dataUrl)) continue;
    try { hashes.set(await imageHash(await readImage(asset.dataUrl)), asset); } catch { /* 旧失效图片不阻断新图片入库。 */ }
  }
  return hashes;
}
export function remoteAsset(image: GalleryImage, server: string, localUrl: string, hash: string, category: string): GalleryAsset {
  return { id: crypto.randomUUID(), kind: "图片", name: image.title || "在线图片", dataUrl: localUrl,
    sourceUrl: safeLink(image.sourceUrl), tags: image.tags || [], category, creator: image.creator,
    license: image.license, licenseUrl: safeLink(image.licenseUrl), tagSource: image.tagSource || "source+category-rules",
    remoteId: image.id, galleryServer: server, gallerySources: [sourceRecord(image, server, category)], contentHash: hash, createdAt: new Date().toISOString() };
}
