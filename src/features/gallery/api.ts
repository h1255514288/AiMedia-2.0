export interface GalleryConfig {
  baseUrl: string;
  auth: "none" | "bearer";
  timeout: number;
  hasApiKey: boolean;
}
export interface GalleryCategory { id: string; name: string; count: number }
export interface GalleryImage {
  id: string;
  title: string;
  categoryId: string;
  tags: string[];
  tagSource?: string;
  sourceUrl?: string;
  creator?: string;
  license?: string;
  licenseUrl?: string;
  width?: number;
  height?: number;
  bytes?: number;
  sha256?: string;
  createdAt: string;
}
export interface GalleryJob {
  id: string;
  categoryId: string;
  query: string;
  limit: number;
  status: "queued" | "running" | "succeeded" | "partial" | "failed" | "interrupted";
  createdAt: string;
  updatedAt: string;
  processed: number;
  added: number;
  duplicates: number;
  skipped: number;
  failed: number;
  imageIds?: string[];
  errors: Array<{ sourceId?: string; item?: string; code?: string; message: string }>;
}
type Reply<T> = T & { ok: boolean; error?: string; code?: string };
export interface GalleryBridge {
  galleryConfigRead(): Promise<Reply<GalleryConfig>>;
  galleryConfigSave(payload: { baseUrl: string; auth: "none" | "bearer"; apiKey?: string; clearApiKey?: boolean; timeout?: number }): Promise<Reply<GalleryConfig>>;
  galleryCategories(): Promise<Reply<{ configured: boolean; categories: GalleryCategory[]; notice?: string }>>;
  gallerySearch(payload: { q?: string; category?: string; page?: number; pageSize?: number }): Promise<Reply<{ configured: boolean; items: GalleryImage[]; total: number; page: number; pageSize: number; notice?: string }>>;
  galleryCollect(payload: { categoryId: string; query?: string; limit?: number }): Promise<Reply<{ job: GalleryJob }>>;
  galleryJob(payload: { id: string }): Promise<Reply<{ job: GalleryJob }>>;
  galleryReadImage(payload: { id: string }): Promise<Reply<{ id: string; dataUrl: string; mime?: string; bytes?: number; item?: GalleryImage }>>;
}

function bridge(): GalleryBridge {
  const api = window.wangaohui as unknown as GalleryBridge | undefined;
  if (!api?.galleryConfigRead) throw new Error("请在桌面应用中连接在线图库；本地图片仍可正常管理。");
  return api;
}
async function checked<T>(result: Promise<Reply<T>>): Promise<T> {
  const reply = await result;
  if (!reply?.ok) throw new Error(reply?.error || "图库服务暂时不可用，请稍后重试");
  return reply;
}
export const galleryApi = {
  config: () => checked(bridge().galleryConfigRead()),
  saveConfig: (payload: Parameters<GalleryBridge["galleryConfigSave"]>[0]) => checked(bridge().galleryConfigSave(payload)),
  categories: () => checked(bridge().galleryCategories()),
  search: (payload: Parameters<GalleryBridge["gallerySearch"]>[0]) => checked(bridge().gallerySearch(payload)),
  collect: (payload: Parameters<GalleryBridge["galleryCollect"]>[0]) => checked(bridge().galleryCollect(payload)),
  job: (id: string) => checked(bridge().galleryJob({ id })),
  image: (id: string) => checked(bridge().galleryReadImage({ id })),
};
