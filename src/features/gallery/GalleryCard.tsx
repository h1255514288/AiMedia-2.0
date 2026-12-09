import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ImageIcon, ReloadIcon } from "@radix-ui/react-icons";
import { galleryApi, type GalleryImage } from "./api";
import { errorText, localCategory, sourceLabel, validateImageData, type GalleryAsset } from "./model";

export function GalleryCard({ asset, remote, selected, onSelect, onDetails, onImport, importing, imported, serverKey }: {
  asset?: GalleryAsset; remote?: GalleryImage; selected: boolean; onSelect: () => void;
  onDetails: () => void; onImport?: () => void; importing?: boolean; imported?: boolean; serverKey?: string;
}) {
  const [src, setSrc] = useState(asset?.dataUrl || asset?.sourceUrl || "");
  const [loading, setLoading] = useState(!!remote);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setSrc(asset?.dataUrl || asset?.sourceUrl || ""); setError("");
    if (!remote) { setLoading(false); return; }
    setLoading(true);
    void galleryApi.image(remote.id).then(result => {
      validateImageData(result.dataUrl);
      if (current) setSrc(result.dataUrl);
    }).catch(failure => { if (current) setError(errorText(failure)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [asset?.dataUrl, asset?.sourceUrl, remote?.id, serverKey, attempt]);
  const name = asset?.name || remote?.title || "未命名图片";
  const tags = asset?.tags || remote?.tags || [];
  return <article className={`gallery-card${selected ? " is-selected" : ""}`} data-gallery-card={asset?.id || remote?.id}>
    <div className="gallery-card-visual">
      <button className="gallery-card-preview" aria-label={`查看图片 ${name}`} onClick={onDetails}>
        {src && !error ? <img src={src} alt={name} loading="lazy" onError={() => setError("图片无法显示")} />
          : <span className="gallery-image-placeholder"><ImageIcon aria-hidden="true" /><span>{loading ? "载入预览…" : error ? "预览暂不可用" : "没有预览"}</span></span>}
      </button>
      <label className="gallery-card-checkbox"><input type="checkbox" aria-label={`选择图片 ${name}`} checked={selected} onChange={onSelect} /></label>
      {asset && <span className="gallery-category-pill">{localCategory(asset)}</span>}
      {remote?.width && remote?.height && <span className="gallery-dimensions">{remote.width} × {remote.height}</span>}
    </div>
    <div className="gallery-card-copy"><button className="gallery-card-title" onClick={onDetails}>{name}</button>
      <div className="gallery-tags">{tags.slice(0, 3).map(tag => <span key={tag}>{tag}</span>)}{tags.length === 0 && <span>暂无标签</span>}</div>
      <div className="gallery-card-bottom"><span title={sourceLabel(asset?.tagSource || remote?.tagSource)}>{sourceLabel(asset?.tagSource || remote?.tagSource)}</span>
        {remote ? <Button size="xs" variant={imported ? "ghost" : "outline"} disabled={importing || imported} onClick={onImport}>{importing ? "导入中…" : imported ? "已在本机" : "导入本机"}</Button>
          : <Button size="xs" variant="ghost" onClick={onDetails}>管理</Button>}
      </div>
      {error && remote && <button className="gallery-preview-retry" onClick={() => setAttempt(value => value + 1)} title={error}><ReloadIcon />重试预览</button>}
    </div>
  </article>;
}
