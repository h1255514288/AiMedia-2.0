import { useEffect, useState } from "react";
import { Modal } from "@/components/shared/controls";
import { Button } from "@/components/ui/button";
import { galleryApi, type GalleryConfig, type GalleryImage } from "./api";
import { DEFAULT_CATEGORIES, errorText, localCategory, safeLink, sourceLabel, splitTags, validateImageData, type GalleryAsset, type GalleryUseImage } from "./model";

export function GalleryConfigDialog({ open, config, onClose, onSaved }: {
  open: boolean; config: GalleryConfig; onClose: () => void; onSaved: (config: GalleryConfig) => void;
}) {
  const [baseUrl, setBaseUrl] = useState("");
  const [auth, setAuth] = useState<"none" | "bearer">("none");
  const [key, setKey] = useState("");
  const [clear, setClear] = useState(false);
  const [timeout, setTimeoutValue] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const originChanged = (() => {
    try { return !!config.baseUrl && !!baseUrl.trim() && new URL(config.baseUrl).origin !== new URL(baseUrl.trim()).origin; }
    catch { return false; }
  })();
  useEffect(() => {
    if (open) { setBaseUrl(config.baseUrl); setAuth(config.auth); setTimeoutValue(config.timeout || 30); }
    setKey(""); setClear(false); setError("");
  }, [open, config]);
  const save = async () => {
    setBusy(true); setError("");
    try {
      const trimmed = baseUrl.trim();
      if (trimmed && !safeLink(trimmed)) throw new Error("请输入完整的 HTTP 或 HTTPS 服务地址");
      if (auth === "bearer" && trimmed && !key.trim() && (!config.hasApiKey || clear || originChanged)) throw new Error(originChanged ? "服务地址已变更，请填写新服务的连接密钥" : "请填写连接密钥，或选择无鉴权方式");
      const result = await galleryApi.saveConfig({ baseUrl: trimmed, auth, timeout,
        ...(key.trim() ? { apiKey: key.trim() } : {}), ...(clear ? { clearApiKey: true } : {}) });
      setKey(""); onSaved(result); onClose();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  };
  return <Modal open={open} title="连接在线图库" onCancel={() => { if (!busy) onClose(); }} footer={null} width={520} maskClosable={!busy}>
    <form className="gallery-form" onSubmit={event => { event.preventDefault(); void save(); }}>
      <p className="gallery-hint">填写你的图库服务地址。连接后可按分类浏览、采集图片并导入本机。</p>
      <label>服务地址<input aria-label="图库服务地址" type="url" placeholder="http://127.0.0.1:8787" value={baseUrl} disabled={busy} onChange={event => setBaseUrl(event.target.value)} /></label>
      <div className="gallery-form-row"><label>鉴权方式<select aria-label="图库鉴权方式" value={auth} disabled={busy} onChange={event => setAuth(event.target.value as "none" | "bearer")}><option value="none">无需密钥</option><option value="bearer">Bearer 密钥</option></select></label>
        <label>等待时间（秒）<input aria-label="图库等待时间" type="number" min={5} max={300} value={timeout} disabled={busy} onChange={event => setTimeoutValue(Number(event.target.value))} required /></label></div>
      {auth === "bearer" && <><label>连接密钥<input aria-label="图库连接密钥" type="password" autoComplete="new-password" value={key} disabled={busy || clear} placeholder={originChanged ? "请输入新服务的密钥" : config.hasApiKey ? "已保存密钥；留空保留" : "填写 Bearer 密钥"} onChange={event => setKey(event.target.value)} /></label>
        {originChanged && <p className="gallery-hint">服务地址已变更，需要填写新服务密钥；旧密钥不会沿用。</p>}
        {config.hasApiKey && <label className="gallery-check"><input type="checkbox" checked={clear} disabled={busy} onChange={event => { setClear(event.target.checked); setKey(""); }} />清除已保存密钥</label>}</>}
      {error && <div className="gallery-error" role="alert">{error}</div>}
      <div className="gallery-dialog-actions"><Button variant="outline" type="button" disabled={busy} onClick={onClose}>取消</Button><Button type="submit" disabled={busy}>{busy ? "保存中…" : "保存连接"}</Button></div>
    </form>
  </Modal>;
}

export function GalleryDetails({ asset, remote, categories, onClose, onSave, onUse, onOpenMedia, onImport, importing, serverKey }: {
  asset?: GalleryAsset; remote?: GalleryImage; categories: string[]; onClose: () => void;
  onSave: (id: string, patch: Partial<GalleryAsset>) => void;
  onUse?: (image: GalleryUseImage) => void;
  onOpenMedia?: (image?: GalleryUseImage) => void;
  onImport: (image: GalleryImage) => Promise<GalleryAsset | undefined>;
  importing: boolean; serverKey: string;
}) {
  const [name, setName] = useState(asset?.name || remote?.title || "");
  const [category, setCategory] = useState(asset ? localCategory(asset) : remote?.categoryId || "");
  const [tags, setTags] = useState((asset?.tags || remote?.tags || []).join("，"));
  const [src, setSrc] = useState(asset?.dataUrl || asset?.sourceUrl || "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!remote);
  const [using, setUsing] = useState(false);
  useEffect(() => {
    let live = true;
    if (remote) void galleryApi.image(remote.id).then(reply => { validateImageData(reply.dataUrl); if (live) setSrc(reply.dataUrl); })
      .catch(failure => { if (live) setError(errorText(failure)); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [remote?.id, serverKey]);
  const use = async (usage: "body" | "cover", edit = false) => {
    if (using || importing) return;
    setUsing(true); setError("");
    try {
      const local = asset || (remote ? await onImport(remote) : undefined);
      if (!local) return;
      const url = local.dataUrl || local.sourceUrl;
      if (!url) throw new Error("该图片没有可用文件，请重新导入");
      const image = { url, caption: local.name, usage };
      if (edit) onOpenMedia?.(image); else onUse?.(image);
      onClose();
    } catch (failure) { setError(errorText(failure)); }
    finally { setUsing(false); }
  };
  const source = asset || remote;
  return <Modal open title="图片详情" onCancel={onClose} footer={null} width={850}>
    <div className="gallery-detail">
      <div className="gallery-detail-preview">{src ? <img src={src} alt={name} onError={() => { setSrc(""); setError("图片无法显示，请重新导入"); }} /> : <span>{loading ? "正在读取图片…" : "没有可用预览"}</span>}</div>
      <div className="gallery-form gallery-detail-copy">
        {asset ? <><label>图片名称<input aria-label="图片名称" value={name} maxLength={160} onChange={event => setName(event.target.value)} /></label>
          <label>分类<input aria-label="图片分类" list="gallery-detail-categories" value={category} maxLength={50} onChange={event => setCategory(event.target.value)} /><datalist id="gallery-detail-categories">{[...new Set([...DEFAULT_CATEGORIES, ...categories])].map(value => <option key={value} value={value} />)}</datalist></label>
          <label>标签<input aria-label="图片标签" value={tags} placeholder="用逗号分隔" maxLength={400} onChange={event => setTags(event.target.value)} /></label>
          <Button variant="outline" onClick={() => { try { if (!name.trim()) throw new Error("请填写图片名称"); onSave(asset.id, { name: name.trim(), category: category.trim() || "未分类", tags: splitTags(tags), tagSource: "manual" }); onClose(); } catch (failure) { setError(errorText(failure)); } }}>保存分类与标签</Button></>
          : <><h3>{name}</h3><p className="gallery-hint">在线图片导入本机后，可修改分类与标签。</p></>}
        <dl className="gallery-source-details"><dt>标注方式</dt><dd>{sourceLabel(source?.tagSource)}</dd><dt>作者</dt><dd>{source?.creator || "未提供"}</dd><dt>许可</dt><dd>{source?.license || "未提供，请核对来源"}</dd>
          {safeLink(source?.sourceUrl) && <><dt>来源</dt><dd><a href={safeLink(source?.sourceUrl)} target="_blank" rel="noreferrer">查看原始页面 ↗</a></dd></>}
          {safeLink(source?.licenseUrl) && <><dt>条款</dt><dd><a href={safeLink(source?.licenseUrl)} target="_blank" rel="noreferrer">查看许可说明 ↗</a></dd></>}
        </dl>
        {!!asset?.gallerySources?.length && <details className="gallery-linked-sources"><summary>在线来源与分类（{asset.gallerySources.length}）</summary>{asset.gallerySources.map(source => <dl className="gallery-source-details" key={`${source.server}:${source.imageId}`}><dt>分类</dt><dd>{source.category}</dd><dt>图片</dt><dd>{source.title}</dd><dt>作者</dt><dd>{source.creator || "未提供"}</dd><dt>许可</dt><dd>{source.license || "未提供"}</dd>{safeLink(source.sourceUrl) && <><dt>出处</dt><dd><a href={safeLink(source.sourceUrl)} target="_blank" rel="noreferrer">查看来源 ↗</a></dd></>}{safeLink(source.licenseUrl) && <><dt>条款</dt><dd><a href={safeLink(source.licenseUrl)} target="_blank" rel="noreferrer">查看许可 ↗</a></dd></>}</dl>)}</details>}
        {error && <div className="gallery-error" role="alert">{error}</div>}
        <div className="gallery-detail-actions">{onUse && <><Button disabled={importing || using} onClick={() => void use("body")}>用于正文</Button><Button variant="outline" disabled={importing || using} onClick={() => void use("cover")}>设为封面</Button></>}
          {onOpenMedia && <Button variant="outline" disabled={importing || using} onClick={() => void use("body", true)}>进入图文处理</Button>}
          {remote && <Button variant="outline" disabled={importing || using} onClick={() => { setError(""); void onImport(remote).catch(failure => setError(errorText(failure))); }}>{importing || using ? "导入中…" : "导入本机"}</Button>}
        </div>
      </div>
    </div>
  </Modal>;
}
