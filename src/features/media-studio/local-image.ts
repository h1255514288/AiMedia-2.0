import { readImage } from "@/utils/imageStore";

export async function mediaImageData(url: string): Promise<string> {
  if (url.startsWith("data:")) return url;
  if (url.startsWith("wgh-image://")) {
    const data = await readImage(url);
    if (!data.startsWith("data:")) throw Error("本地图片读取失败，请重新选择图片");
    return data;
  }
  if (!/^https?:\/\//i.test(url)) throw Error("图片地址不受支持");
  const result = await window.wangaohui?.downloadImage({ url });
  if (!result?.ok || !result.dataUrl) throw Error(result?.error || "结果图片下载失败，请保留预览并稍后重试");
  if (!/^data:image\/(?:png|jpeg|webp);base64,/i.test(result.dataUrl)) throw Error("结果不是可处理的 PNG、JPEG 或 WebP 图片");
  return result.dataUrl;
}

export interface LocalImageOptions {
  ratio: "original" | "1:1" | "16:9" | "4:3" | "3:4" | "9:16";
  maxEdge: number;
  quality: number;
}

/** Center-crop and resize locally; no request is sent to an AI service. */
export async function transformMediaImage(url: string, options: LocalImageOptions): Promise<string> {
  const dataUrl = await mediaImageData(url);
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(Error("图片无法解码，请选择有效的图片文件"));
    element.src = dataUrl;
  });
  if (!image.naturalWidth || !image.naturalHeight) throw Error("图片尺寸无效");
  let width = image.naturalWidth;
  let height = image.naturalHeight;
  if (options.ratio !== "original") {
    const [rw, rh] = options.ratio.split(":").map(Number);
    if (width / height > rw / rh) width = height * rw / rh;
    else height = width * rh / rw;
  }
  const maxEdge = Math.min(4096, Math.max(256, Number(options.maxEdge) || 1600));
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw Error("当前环境不支持本地图片处理");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, (image.naturalWidth - width) / 2, (image.naturalHeight - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", Math.min(1, Math.max(0.4, options.quality)));
}
