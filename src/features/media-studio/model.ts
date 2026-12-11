export const MEDIA_OPERATIONS: Array<{ value: MediaOperation; label: string; description: string }> = [
  { value: "generate", label: "图片生成", description: "根据文字制作正文配图或封面，每次生成 1 张图片。" },
  { value: "edit", label: "图文改图", description: "上传 1 张图片，用文字说明修改内容；结果由所选模型返回。" },
  { value: "analyze", label: "图片解读", description: "上传最多 4 张图片，提取信息或获得描述与写作参考。" },
];
export const MEDIA_DEFAULT_SETTINGS: MediaServiceSettings = { provider: "openai", baseUrl: "", model: "", auth: "bearer", timeout: 180 };
export const MEDIA_SIZES = [
  { value: "1024x1024", label: "方图 · 1024 × 1024" },
  { value: "1536x1024", label: "横图 · 1536 × 1024" },
  { value: "1024x1536", label: "竖图 · 1024 × 1536" },
  { value: "1792x1024", label: "宽图 · 1792 × 1024" },
  { value: "1024x1792", label: "长图 · 1024 × 1792" },
  { value: "auto", label: "由模型选择" },
];
export interface MediaImageSelection { url: string; caption: string }
export interface MediaWorkbenchProps {
  onUseImage?: (image: MediaImageSelection) => void;
  onOpenConfig?: () => void;
  pendingImage?: MediaImageSelection | null;
  onConsumePendingImage?: () => void;
}
