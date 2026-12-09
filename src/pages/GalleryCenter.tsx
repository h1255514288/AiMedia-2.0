import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ImageIcon, MagnifyingGlassIcon, PlusIcon, ReloadIcon, UploadIcon } from "@radix-ui/react-icons";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/shared/controls";
import { listAssets, removeAssets, saveAsset, uid, updateAsset } from "@/data/localStore";
import { saveImage } from "@/utils/imageStore";
import { galleryApi, type GalleryCategory, type GalleryConfig, type GalleryImage, type GalleryJob } from "@/features/gallery/api";
import { GalleryCard } from "@/features/gallery/GalleryCard";
import { GalleryConfigDialog, GalleryDetails } from "@/features/gallery/GalleryDialogs";
import { ASSETS_EVENT, DEFAULT_CATEGORIES, JOB_LABEL, PAGE_SIZE, classifyLocal, errorText, existingHashes, hasRemoteSource, imageHash, jobFinished, localCategories, localCategory, mergeRemoteSource, remoteAsset, splitTags, validateImageData, type GalleryAsset, type GalleryCenterProps } from "@/features/gallery/model";
import "@/features/gallery/gallery.css";

const EMPTY_CONFIG: GalleryConfig = { baseUrl: "", auth: "none", timeout: 30, hasApiKey: false };
type Tab = "local" | "online" | "collect";
type UploadImage = { name: string; dataUrl: string };
function Empty({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <div className="gallery-empty"><span className="gallery-empty-icon"><ImageIcon /></span><strong>{title}</strong><p>{children}</p>{action}</div>;
}

export default function GalleryCenter({ active = true, onUseImage, onOpenMedia }: GalleryCenterProps) {
  const [tab, setTab] = useState<Tab>("local");
  const [assets, setAssets] = useState<GalleryAsset[]>([]);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [tag, setTag] = useState("");
  const [localPage, setLocalPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [config, setConfig] = useState<GalleryConfig>(EMPTY_CONFIG);
  const [configOpen, setConfigOpen] = useState(false);
  const [configReady, setConfigReady] = useState(false);
  const [configError, setConfigError] = useState("");
  const [categories, setCategories] = useState<GalleryCategory[]>([]);
  const [remoteQ, setRemoteQ] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [remoteCategory, setRemoteCategory] = useState("");
  const [remotePage, setRemotePage] = useState(1);
  const [items, setItems] = useState<GalleryImage[]>([]);
  const [total, setTotal] = useState(0);
  const [remoteSelected, setRemoteSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [onlineError, setOnlineError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [viewed, setViewed] = useState<{ asset?: GalleryAsset; remote?: GalleryImage }>();
  const [uploadPending, setUploadPending] = useState<UploadImage[]>();
  const [uploadCategory, setUploadCategory] = useState("");
  const [uploadTags, setUploadTags] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkCategory, setBulkCategory] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [collectCategory, setCollectCategory] = useState("");
  const [collectQuery, setCollectQuery] = useState("");
  const [collectLimit, setCollectLimit] = useState(20);
  const [collectBusy, setCollectBusy] = useState(false);
  const [job, setJob] = useState<GalleryJob>();
  const [jobError, setJobError] = useState("");
  const [pollTick, setPollTick] = useState(0);
  const taskKey = config.baseUrl ? `wangaohui:gallery-job:${config.baseUrl}` : "";
  const fileInput = useRef<HTMLInputElement>(null);
  const mutation = useRef(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const refreshLocal = useCallback(() => {
    const next = listAssets().filter(asset => asset.kind === "图片") as GalleryAsset[];
    setAssets(next); setSelected(previous => previous.filter(id => next.some(asset => asset.id === id)));
  }, []);
  useEffect(() => {
    refreshLocal();
    const onStorage = (event: StorageEvent) => { if (!event.key || event.key === "wangaohui:assets") refreshLocal(); };
    window.addEventListener(ASSETS_EVENT, refreshLocal); window.addEventListener("storage", onStorage); window.addEventListener("focus", refreshLocal);
    return () => { window.removeEventListener(ASSETS_EVENT, refreshLocal); window.removeEventListener("storage", onStorage); window.removeEventListener("focus", refreshLocal); };
  }, [refreshLocal]);
  useEffect(() => { if (active) refreshLocal(); }, [active, refreshLocal]);
  useEffect(() => {
    if (!active) return;
    let current = true;
    void (async () => {
      try { const next = await galleryApi.config(); if (current) { setConfig(next); setConfigError(""); } }
      catch (failure) { if (current) setConfigError(errorText(failure)); }
      finally { if (current) setConfigReady(true); }
    })();
    return () => { current = false; };
  }, [active]);
  useEffect(() => {
    if (!active || !config.baseUrl) { setCategories([]); return; }
    let current = true;
    void galleryApi.categories().then(result => {
      if (current) { setCategories(result.categories || []); setNotice(result.notice || ""); }
    }).catch(failure => { if (current) setOnlineError(errorText(failure)); });
    return () => { current = false; };
  }, [active, config, refreshKey]);
  useEffect(() => {
    if (!active || tab !== "online" || !config.baseUrl) return;
    let current = true;
    setLoading(true); setOnlineError(""); setItems([]);
    void galleryApi.search({ q: searchQ, category: remoteCategory, page: remotePage, pageSize: PAGE_SIZE }).then(result => {
      if (current) { setItems(result.items || []); setTotal(result.total || 0); setNotice(result.notice || ""); }
    }).catch(failure => { if (current) setOnlineError(errorText(failure)); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [active, tab, config, searchQ, remoteCategory, remotePage, refreshKey]);
  useEffect(() => { setRemoteSelected([]); }, [searchQ, remoteCategory, remotePage, config]);
  useEffect(() => { setLocalPage(1); }, [q, category, tag]);
  useEffect(() => {
    setJob(undefined); setJobError("");
    if (!taskKey) return;
    try { const saved = localStorage.getItem(taskKey); if (saved) setJob(JSON.parse(saved)); } catch { /* 旧记录不可读时允许新建采集。 */ }
  }, [taskKey]);
  useEffect(() => {
    if (!active || !job || jobFinished(job.status)) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void galleryApi.job(job.id).then(result => {
        if (!current) return;
        setJob(result.job); setJobError("");
        if (taskKey) localStorage.setItem(taskKey, JSON.stringify(result.job));
        if (jobFinished(result.job.status)) setRefreshKey(value => value + 1);
      }).catch(failure => { if (current) setJobError(errorText(failure)); });
    }, 1800);
    return () => { current = false; window.clearTimeout(timer); };
  }, [active, job, taskKey, pollTick]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const asset of assets) for (const value of localCategories(asset)) counts.set(value, (counts.get(value) || 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], "zh-CN"));
  }, [assets]);
  const allTags = useMemo(() => [...new Set(assets.flatMap(asset => asset.tags || []))].sort((a, b) => a.localeCompare(b, "zh-CN")), [assets]);
  const filtered = useMemo(() => assets.filter(asset => {
    if (category && !localCategories(asset).includes(category)) return false;
    if (tag && !asset.tags?.includes(tag)) return false;
    const text = `${asset.name} ${localCategories(asset).join(" ")} ${(asset.tags || []).join(" ")} ${asset.creator || ""} ${(asset.gallerySources || []).map(source => `${source.title} ${source.creator || ""}`).join(" ")}`.toLowerCase();
    return !q.trim() || text.includes(q.trim().toLowerCase());
  }), [assets, q, category, tag]);
  const maxLocalPage = Math.max(1, Math.ceil(filtered.length / 24));
  const visibleLocal = filtered.slice((Math.min(localPage, maxLocalPage) - 1) * 24, Math.min(localPage, maxLocalPage) * 24);
  const toggle = (id: string, remote = false) => (remote ? setRemoteSelected : setSelected)(previous => previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id]);
  const selectedAllVisible = visibleLocal.length > 0 && visibleLocal.every(asset => selected.includes(asset.id));
  const categoryName = (id: string) => categories.find(value => value.id === id)?.name || id || "未分类";

  const saveMetadata = (id: string, patch: Partial<GalleryAsset>) => {
    updateAsset(id, patch);
    const saved = listAssets().find(asset => asset.id === id) as GalleryAsset | undefined;
    if (!saved || Object.entries(patch).some(([key, value]) => JSON.stringify(saved[key as keyof GalleryAsset]) !== JSON.stringify(value))) throw new Error("分类保存失败，请检查本机存储空间后重试");
    refreshLocal(); setStatus("图片分类与标签已保存");
  };
  const importImages = async (images: GalleryImage[]): Promise<GalleryAsset[]> => {
    if (mutation.current) throw new Error("正在保存图片，请稍候");
    mutation.current = true; setBusy(true); setError(""); setStatus("正在下载并导入本机…");
    const saved: GalleryAsset[] = []; let skipped = 0; const failures: string[] = [];
    const server = config.baseUrl;
    try {
      const local = listAssets().filter(asset => asset.kind === "图片") as GalleryAsset[];
      const hashes = await existingHashes(local);
      for (const image of images) {
        try {
          const known = local.find(asset => hasRemoteSource(asset, image.id, server));
          if (known) { saved.push(known); skipped++; continue; }
          const response = await galleryApi.image(image.id);
          validateImageData(response.dataUrl);
          const hash = await imageHash(response.dataUrl);
          const duplicate = hashes.get(hash) || (listAssets() as GalleryAsset[]).find(asset => asset.contentHash === hash);
          if (duplicate) {
            const current = (listAssets() as GalleryAsset[]).find(asset => asset.id === duplicate.id) || duplicate;
            const patch = mergeRemoteSource(current, image, server, categoryName(image.categoryId), hash);
            saveMetadata(current.id, patch);
            const merged = { ...current, ...patch }; hashes.set(hash, merged);
            const index = local.findIndex(asset => asset.id === current.id); if (index >= 0) local[index] = merged;
            saved.push(merged); skipped++; continue;
          }
          const url = await saveImage(response.dataUrl, "library");
          const asset = remoteAsset(image, server, url, hash, categoryName(image.categoryId));
          saveAsset(asset); local.push(asset); hashes.set(hash, asset); saved.push(asset);
        } catch (failure) { failures.push(`${image.title || image.id}：${errorText(failure)}`); }
      }
      if (live.current) {
        refreshLocal(); setStatus(`已导入 ${saved.length - skipped} 张${skipped ? `，${skipped} 张已在本机` : ""}${failures.length ? `，${failures.length} 张失败` : ""}`);
        if (failures.length) setError(failures.slice(0, 5).join("；"));
      }
      return saved;
    } finally { mutation.current = false; if (live.current) setBusy(false); }
  };
  const importOne = async (image: GalleryImage) => {
    const saved = (await importImages([image]))[0];
    if (!saved) throw new Error("图片导入未完成，请重试并查看图库中的错误记录");
    return saved;
  };
  const importJobResults = async () => {
    if (!job?.imageIds?.length || mutation.current) return;
    setBusy(true); setError(""); setStatus("正在读取本次采集结果…");
    const results: GalleryImage[] = []; const missing: string[] = [];
    try {
      for (const id of [...new Set(job.imageIds)]) {
        try {
          const reply = await galleryApi.image(id);
          if (!reply.item || reply.item.id !== id) throw new Error("服务未返回这张图片的来源信息，请到分类中选择导入");
          results.push(reply.item);
        } catch (failure) { missing.push(`${id}：${errorText(failure)}`); }
      }
      if (results.length) await importImages(results);
      if (missing.length) setError(missing.slice(0, 5).join("；"));
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  };
  const pickImages = async () => {
    setError("");
    try {
      if (!window.wangaohui?.selectImages) { fileInput.current?.click(); return; }
      const result = await window.wangaohui.selectImages({ max: 100 });
      if (!result.ok && !result.canceled) throw new Error(result.error || "选择图片失败");
      if (result.images?.length) { setUploadPending(result.images); setUploadCategory(category); setUploadTags(""); }
    } catch (failure) { setError(errorText(failure)); }
  };
  const readFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      const images = await Promise.all(Array.from(files).slice(0, 100).map(file => new Promise<UploadImage>((resolve, reject) => {
        if (file.size > 32 * 1024 * 1024) { reject(new Error(`${file.name} 超过 32 MB`)); return; }
        const reader = new FileReader(); reader.onerror = () => reject(new Error(`${file.name} 读取失败`));
        reader.onload = () => resolve({ name: file.name, dataUrl: String(reader.result) }); reader.readAsDataURL(file);
      })));
      setUploadPending(images); setUploadCategory(category); setUploadTags("");
    } catch (failure) { setError(errorText(failure)); }
    finally { if (fileInput.current) fileInput.current.value = ""; }
  };
  const upload = async () => {
    if (!uploadPending || mutation.current) return;
    mutation.current = true; setBusy(true); setError("");
    let added = 0; let duplicates = 0; const failed: UploadImage[] = []; const failures: string[] = [];
    try {
      const hashes = await existingHashes(listAssets() as GalleryAsset[]);
      for (const image of uploadPending) {
        try {
          const hash = await imageHash(image.dataUrl);
          if (hashes.has(hash) || (listAssets() as GalleryAsset[]).some(asset => asset.contentHash === hash)) { duplicates++; continue; }
          const tags = splitTags(uploadTags);
          const url = await saveImage(image.dataUrl, "library");
          const asset: GalleryAsset = { id: uid("asset"), kind: "图片", name: image.name, dataUrl: url,
            tags, ...classifyLocal(image.name, tags, uploadCategory.trim()), contentHash: hash, createdAt: new Date().toISOString() };
          saveAsset(asset); hashes.set(hash, asset); added++;
        } catch (failure) { failed.push(image); failures.push(`${image.name}：${errorText(failure)}`); }
      }
      refreshLocal(); setUploadPending(failed.length ? failed : undefined);
      setStatus(`已入库 ${added} 张${duplicates ? `，跳过 ${duplicates} 张重复图片` : ""}`);
      if (failures.length) setError(failures.slice(0, 5).join("；"));
    } catch (failure) { setError(errorText(failure)); }
    finally { mutation.current = false; setBusy(false); }
  };
  const startCollect = async () => {
    if (!collectCategory || busy || collectBusy || job && !jobFinished(job.status)) return;
    setCollectBusy(true); setJobError("");
    try {
      const result = await galleryApi.collect({ categoryId: collectCategory, query: collectQuery.trim(), limit: collectLimit });
      setJob(result.job); if (taskKey) localStorage.setItem(taskKey, JSON.stringify(result.job));
      if (jobFinished(result.job.status)) setRefreshKey(value => value + 1);
    } catch (failure) { setJobError(errorText(failure)); }
    finally { setCollectBusy(false); }
  };
  const connectionEmpty = <Empty title={configReady ? "连接你的在线图库" : "正在读取图库配置…"} action={configReady && <Button onClick={() => setConfigOpen(true)}>配置服务地址</Button>}>本机图片随时可用；连接图库服务后，可以浏览分类、采集图片并下载到本机。{configError && <span className="gallery-empty-detail">{configError}</span>}</Empty>;

  return <div className="gallery-center" data-gallery-center>
    <header className="gallery-heading"><div><span className="gallery-eyebrow">图片资产</span><h1>图库</h1><p>把好图片整理在一起，让每次配图都有出处。</p></div><div className="gallery-heading-actions"><span className={`gallery-connection${config.baseUrl ? " is-configured" : ""}`}><i />{config.baseUrl ? "已配置在线图库" : "本机图库"}</span><Button variant="outline" disabled={busy || collectBusy} onClick={() => setConfigOpen(true)}>连接设置</Button>{onOpenMedia && <Button variant="outline" disabled={busy} onClick={() => onOpenMedia()}>图文工作台</Button>}</div></header>
    <div className="gallery-tabs" role="tablist" aria-label="图库位置">{([["local", "本机图库", assets.length], ["online", "在线图库"], ["collect", "分类采集"]] as const).map(([value, label, count]) => <button key={value} id={`gallery-tab-${value}`} role="tab" type="button" aria-selected={tab === value} aria-controls={`gallery-panel-${value}`} tabIndex={tab === value ? 0 : -1} onClick={() => setTab(value)} onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault(); const tabs: Tab[] = ["local", "online", "collect"]; const index = tabs.indexOf(tab);
      const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[2] : tabs[(index + (event.key === "ArrowRight" ? 1 : 2)) % 3]; setTab(next); document.getElementById(`gallery-tab-${next}`)?.focus();
    }}>{label}{count !== undefined && <span>{count}</span>}</button>)}</div>
    {error && <div className="gallery-error" role="alert">{error}<button aria-label="关闭图库错误提示" onClick={() => setError("")}>×</button></div>}
    {status && <div className="gallery-status" role="status">{status}</div>}
    {tab === "local" && <section role="tabpanel" id="gallery-panel-local" aria-labelledby="gallery-tab-local" className="gallery-local-layout">
      <aside className="gallery-sidebar"><div className="gallery-sidebar-title">我的分类<span>{categoryCounts.length}</span></div><button className={!category ? "is-active" : ""} onClick={() => setCategory("")}>全部图片<span>{assets.length}</span></button>{categoryCounts.map(([name, count]) => <button key={name} className={category === name ? "is-active" : ""} onClick={() => setCategory(name)} title={name}>{name}<span>{count}</span></button>)}<p>旧图库标签也会显示为分类。可在图片详情中重新整理。</p></aside>
      <div className="gallery-main"><div className="gallery-toolbar"><div className="gallery-search"><MagnifyingGlassIcon aria-hidden="true" /><input aria-label="搜索本机图片" placeholder="搜索名称、分类、标签或作者" value={q} onChange={event => setQ(event.target.value)} /></div><select aria-label="筛选图片标签" value={tag} onChange={event => setTag(event.target.value)}><option value="">所有标签</option>{allTags.map(value => <option key={value}>{value}</option>)}</select><Button onClick={() => void pickImages()} disabled={busy}><UploadIcon />上传图片</Button></div>
        <div className="gallery-results-heading"><div><h2>{category || "全部图片"}</h2><span>{filtered.length} 张图片</span></div><div className="gallery-selection-actions"><label className="gallery-check"><input type="checkbox" aria-label="选择当前页全部图片" checked={selectedAllVisible} disabled={!visibleLocal.length} onChange={() => setSelected(previous => selectedAllVisible ? previous.filter(id => !visibleLocal.some(asset => asset.id === id)) : [...new Set([...previous, ...visibleLocal.map(asset => asset.id)])])} />选择本页</label>{selected.length > 0 && <><span>已选 {selected.length} 张</span><Button size="sm" variant="outline" onClick={() => { setBulkCategory(category); setBulkOpen(true); }}>批量分类</Button><Button size="sm" variant="ghost" className="gallery-danger" onClick={() => setDeleteOpen(true)}>移除</Button><button className="gallery-text-button" onClick={() => setSelected([])}>取消选择</button></>}</div></div>
        {filtered.length ? <><div className="gallery-grid">{visibleLocal.map(asset => <GalleryCard key={asset.id} asset={asset} selected={selected.includes(asset.id)} onSelect={() => toggle(asset.id)} onDetails={() => setViewed({ asset })} />)}</div>{maxLocalPage > 1 && <div className="gallery-pagination"><Button variant="outline" size="sm" disabled={localPage <= 1} onClick={() => setLocalPage(value => value - 1)}>上一页</Button><span>{Math.min(localPage, maxLocalPage)} / {maxLocalPage}</span><Button variant="outline" size="sm" disabled={localPage >= maxLocalPage} onClick={() => setLocalPage(value => value + 1)}>下一页</Button></div>}</>
          : <Empty title={assets.length ? "没有匹配的图片" : "从第一张图片开始"} action={assets.length ? <Button variant="outline" onClick={() => { setQ(""); setCategory(""); setTag(""); }}>清空筛选</Button> : <Button onClick={() => void pickImages()}><PlusIcon />上传图片</Button>}>{assets.length ? "试试其他关键词、分类或标签。" : "上传操作截图、封面或常用配图，分类和来源会与图片一起保存。"}</Empty>}
      </div>
    </section>}
    {tab === "online" && <section role="tabpanel" id="gallery-panel-online" aria-labelledby="gallery-tab-online">
      {!config.baseUrl ? connectionEmpty : <><form className="gallery-toolbar" onSubmit={event => { event.preventDefault(); setSearchQ(remoteQ.trim()); setRemotePage(1); setRefreshKey(value => value + 1); }}><div className="gallery-search"><MagnifyingGlassIcon aria-hidden="true" /><input aria-label="搜索在线图片" placeholder="搜索在线图库" value={remoteQ} onChange={event => setRemoteQ(event.target.value)} /></div><select aria-label="在线图库分类" value={remoteCategory} onChange={event => { setRemoteCategory(event.target.value); setRemotePage(1); }}><option value="">全部分类</option>{categories.map(value => <option key={value.id} value={value.id}>{value.name} · {value.count}</option>)}</select><Button type="submit">搜索</Button><Button type="button" variant="outline" disabled={loading} onClick={() => setRefreshKey(value => value + 1)} aria-label="刷新在线图库"><ReloadIcon /></Button></form>
        {notice && <p className="gallery-hint gallery-service-notice">{notice}</p>}
        {onlineError && <div className="gallery-error" role="alert">{onlineError}<Button variant="outline" size="sm" onClick={() => setRefreshKey(value => value + 1)}>重新加载</Button></div>}
        <div className="gallery-results-heading"><div><h2>{categoryName(remoteCategory) === "未分类" ? "在线图片" : categoryName(remoteCategory)}</h2><span>共 {total} 张</span></div><div className="gallery-selection-actions">{items.length > 0 && <label className="gallery-check"><input type="checkbox" aria-label="选择当前页在线图片" checked={items.every(image => remoteSelected.includes(image.id))} onChange={() => setRemoteSelected(items.every(image => remoteSelected.includes(image.id)) ? [] : items.map(image => image.id))} />选择本页</label>}{remoteSelected.length > 0 && <Button size="sm" disabled={busy} onClick={() => void importImages(items.filter(image => remoteSelected.includes(image.id))).catch(failure => setError(errorText(failure)))}>{busy ? "导入中…" : `导入所选 ${remoteSelected.length} 张`}</Button>}</div></div>
        {loading ? <div className="gallery-grid" role="status" aria-label="正在加载在线图库">{Array.from({ length: 6 }, (_, index) => <div className="gallery-skeleton" key={index}><span /><i /><i /></div>)}</div>
          : items.length ? <div className="gallery-grid">{items.map(image => <GalleryCard key={image.id} remote={image} serverKey={config.baseUrl} selected={remoteSelected.includes(image.id)} onSelect={() => toggle(image.id, true)} onDetails={() => setViewed({ remote: image })} imported={assets.some(asset => hasRemoteSource(asset, image.id, config.baseUrl))} importing={busy} onImport={() => void importOne(image).catch(failure => setError(errorText(failure)))} />)}</div>
            : !onlineError && <Empty title="这里还没有匹配的图片" action={<Button variant="outline" onClick={() => { setCollectCategory(remoteCategory); setCollectQuery(searchQ); setTab("collect"); }}>按分类采集</Button>}>换个关键词，或采集一组图片到在线图库。</Empty>}
        {total > PAGE_SIZE && <div className="gallery-pagination"><Button size="sm" variant="outline" disabled={loading || remotePage <= 1} onClick={() => setRemotePage(value => value - 1)}>上一页</Button><span>第 {remotePage} / {Math.max(1, Math.ceil(total / PAGE_SIZE))} 页</span><Button size="sm" variant="outline" disabled={loading || remotePage * PAGE_SIZE >= total} onClick={() => setRemotePage(value => value + 1)}>下一页</Button></div>}
      </>}
    </section>}
    {tab === "collect" && <section role="tabpanel" id="gallery-panel-collect" aria-labelledby="gallery-tab-collect">
      {!config.baseUrl ? connectionEmpty : <div className="gallery-collect-layout"><form className="gallery-collect-form gallery-form" onSubmit={event => { event.preventDefault(); void startCollect(); }}><span className="gallery-eyebrow">按需积累</span><h2>采集一个图片分类</h2><p className="gallery-hint">从已配置的来源取得图片，按分类规则与源标签整理到在线图库。</p><label>目标分类<select aria-label="采集目标分类" required value={collectCategory} disabled={collectBusy || !!job && !jobFinished(job.status)} onChange={event => setCollectCategory(event.target.value)}><option value="">请选择分类</option>{categories.map(value => <option key={value.id} value={value.id}>{value.name}</option>)}</select></label><label>搜索词<input aria-label="采集搜索词" placeholder="例如：办公桌、山林、编辑器截图" value={collectQuery} maxLength={200} disabled={collectBusy} onChange={event => setCollectQuery(event.target.value)} /></label><label>本次数量<input aria-label="采集数量" type="number" min={1} max={100} required value={collectLimit} disabled={collectBusy} onChange={event => setCollectLimit(Number(event.target.value))} /></label><Button type="submit" disabled={!collectCategory || collectBusy || !!job && !jobFinished(job.status)}>{collectBusy ? "提交中…" : job && !jobFinished(job.status) ? "采集正在进行" : "开始分类采集"}</Button>{categories.length === 0 && <p className="gallery-hint">服务尚未返回分类，请检查连接设置并刷新。</p>}</form>
        <div className="gallery-job-panel">{job ? <><div className="gallery-job-heading"><div><span className="gallery-eyebrow">采集记录</span><h2>{categoryName(job.categoryId)}</h2></div><span className={`gallery-job-state is-${job.status}`}>{JOB_LABEL[job.status] || job.status}</span></div><p className="gallery-hint">{job.query || "按分类默认关键词"} · 目标 {job.limit} 张</p><div className="gallery-job-metrics">{[["已处理", job.processed], ["新增入库", job.added], ["重复图片", job.duplicates], ["已跳过", job.skipped], ["失败", job.failed]].map(([label, count]) => <div key={label}><strong>{count || 0}</strong><span>{label}</span></div>)}</div><div className="gallery-job-progress"><span style={{ width: `${Math.min(100, jobFinished(job.status) ? 100 : job.processed / Math.max(1, job.limit) * 100)}%` }} /></div><p className="gallery-hint">{jobFinished(job.status) ? "本次采集已结束，可查看该分类并选择图片导入本机。" : "正在采集并记录结果，离开此页后可回来查看。"}</p>
          {job.errors?.length > 0 && <details className="gallery-job-errors" open><summary>逐项记录（{job.errors.length}）</summary><ul>{job.errors.map((item, index) => <li key={index}><strong>{item.item || item.sourceId || `第 ${index + 1} 项`}</strong><span>{item.message}</span></li>)}</ul></details>}
          {jobFinished(job.status) && <div className="gallery-detail-actions"><Button variant="outline" onClick={() => { setRemoteCategory(job.categoryId); setRemoteQ(job.query || ""); setSearchQ(job.query || ""); setRemotePage(1); setRefreshKey(value => value + 1); setTab("online"); }}>查看分类并选择导入</Button>{!!job.imageIds?.length && <Button disabled={busy} onClick={() => void importJobResults()}>{busy ? "导入中…" : `导入本次结果 ${job.imageIds.length} 张`}</Button>}</div>}
          <p className="gallery-job-id">任务 {job.id}</p></> : <Empty title="采集进度会显示在这里">选择分类和数量后开始。已入库图片会在在线图库中保留。</Empty>}
          {jobError && <div className="gallery-error" role="alert">{jobError}{job && !jobFinished(job.status) && <Button variant="outline" size="sm" onClick={() => setPollTick(value => value + 1)}>重新查询</Button>}</div>}
        </div></div>}
    </section>}
    <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp" multiple hidden onChange={event => void readFiles(event.target.files)} />
    <GalleryConfigDialog open={configOpen} config={config} onClose={() => setConfigOpen(false)} onSaved={next => { setConfig(next); setConfigError(""); setRemotePage(1); setItems([]); setRemoteSelected([]); setRefreshKey(value => value + 1); setStatus("图库连接已保存"); }} />
    {viewed && <GalleryDetails key={viewed.asset?.id || viewed.remote?.id} {...viewed} categories={categoryCounts.map(([name]) => name)} onClose={() => setViewed(undefined)} onSave={saveMetadata} onUse={onUseImage} onOpenMedia={onOpenMedia} onImport={importOne} importing={busy} serverKey={config.baseUrl} />}
    <Modal open={!!uploadPending} title={`上传 ${uploadPending?.length || 0} 张图片`} onCancel={() => { if (!busy) setUploadPending(undefined); }} maskClosable={!busy} footer={null} width={540}><div className="gallery-form"><p className="gallery-hint">{uploadPending?.slice(0, 4).map(image => image.name).join("、")}{(uploadPending?.length || 0) > 4 ? " 等" : ""}</p><label>分类<input aria-label="上传图片分类" list="gallery-upload-categories" placeholder="留空时按文件名和标签规则分类" value={uploadCategory} maxLength={50} disabled={busy} onChange={event => setUploadCategory(event.target.value)} /><datalist id="gallery-upload-categories">{[...new Set([...DEFAULT_CATEGORIES, ...categoryCounts.map(([name]) => name)])].map(value => <option key={value}>{value}</option>)}</datalist></label><label>标签<input aria-label="上传图片标签" placeholder="可选，用逗号分隔" value={uploadTags} maxLength={400} disabled={busy} onChange={event => setUploadTags(event.target.value)} /></label><p className="gallery-hint">会跳过内容完全相同的图片。自动分类依据文件名和标签规则，可在详情中修改。</p>{error && <div className="gallery-error" role="alert">{error}</div>}<div className="gallery-dialog-actions"><Button variant="outline" disabled={busy} onClick={() => setUploadPending(undefined)}>取消</Button><Button disabled={busy} onClick={() => void upload()}>{busy ? "正在入库…" : "确认入库"}</Button></div></div></Modal>
    <Modal open={bulkOpen} title={`整理 ${selected.length} 张图片`} onCancel={() => setBulkOpen(false)} footer={null}><form className="gallery-form" onSubmit={event => { event.preventDefault(); try { for (const id of selected) saveMetadata(id, { category: bulkCategory.trim() || "未分类", tagSource: "manual" }); setBulkOpen(false); setStatus(`已更新 ${selected.length} 张图片的分类`); } catch (failure) { setError(errorText(failure)); } }}><label>新分类<input aria-label="批量图片分类" list="gallery-bulk-categories" value={bulkCategory} maxLength={50} onChange={event => setBulkCategory(event.target.value)} /><datalist id="gallery-bulk-categories">{[...new Set([...DEFAULT_CATEGORIES, ...categoryCounts.map(([name]) => name)])].map(value => <option key={value}>{value}</option>)}</datalist></label><p className="gallery-hint">只调整分类，原有标签、来源和图片内容会保留。</p><div className="gallery-dialog-actions"><Button variant="outline" type="button" onClick={() => setBulkOpen(false)}>取消</Button><Button type="submit">保存分类</Button></div></form></Modal>
    <Modal open={deleteOpen} title={`从图库移除 ${selected.length} 张图片？`} onCancel={() => setDeleteOpen(false)} footer={null}><p className="gallery-hint">移除本机图库记录后，仍可重新上传或从在线图库导入。</p><div className="gallery-dialog-actions"><Button variant="outline" onClick={() => setDeleteOpen(false)}>取消</Button><Button variant="destructive" onClick={() => { try { removeAssets(selected); setDeleteOpen(false); setSelected([]); refreshLocal(); setStatus("已从本机图库移除所选图片"); } catch (failure) { setError(errorText(failure)); } }}>确认移除</Button></div></Modal>
  </div>;
}
