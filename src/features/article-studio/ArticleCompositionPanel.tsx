import { useEffect, useMemo, useRef, useState } from "react";
import ImageLibraryModal, { type LibraryImage } from "@/components/ImageLibraryModal";
import { Button, Drawer } from "@/components/shared/controls";
import { ImageIcon, UploadIcon } from "@radix-ui/react-icons";
import { buildArticleOutline, getImageTargets } from "@/data/articleComposition";
import type { Block } from "./model";
import "./article-composition.css";

export interface ArticleCompositionPanelProps {
  open: boolean;
  onClose: () => void;
  blocks: Block[];
  busy: boolean;
  onInsert: (afterId: string, images: LibraryImage[]) => Promise<void>;
  onMove: (imageId: string, afterId: string) => void;
  onCaption: (imageId: string, text: string) => void;
  onRemove: (imageId: string) => void;
  onCover: (imageId: string) => void;
  onLocate: (blockId: string) => void;
}

type ImageTarget = ReturnType<typeof getImageTargets>[number];
const failureText = (error: unknown) => error instanceof Error ? error.message : "操作未完成，请重试。";

function CompositionImage({ image, index, targets, currentAnchor, busy, onMove, onCaption, onRemove, onCover, onLocate }: {
  image: Block;
  index: number;
  targets: ImageTarget[];
  currentAnchor: string;
  busy: boolean;
  onMove: ArticleCompositionPanelProps["onMove"];
  onCaption: ArticleCompositionPanelProps["onCaption"];
  onRemove: ArticleCompositionPanelProps["onRemove"];
  onCover: ArticleCompositionPanelProps["onCover"];
  onLocate: ArticleCompositionPanelProps["onLocate"];
}) {
  const [caption, setCaption] = useState(image.text || "");
  const [destination, setDestination] = useState(currentAnchor);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => { setCaption(image.text || ""); }, [image.id, image.text]);
  useEffect(() => { setDestination(currentAnchor); }, [image.id, currentAnchor]);
  const validDestination = targets.some(target => target.id === destination);
  const act = (action: () => void, message: string) => {
    setError(""); setStatus("");
    try { action(); setStatus(message); }
    catch (failure) { setError(failureText(failure)); }
  };
  return <article className="composition-image" data-composition-image={image.id}>
    <div className="composition-image-heading">
      <div className="composition-image-preview">
        {image.src ? <img src={image.src} alt={image.text || `正文配图 ${index + 1}`} /> : <span>尚未选图</span>}
      </div>
      <div className="composition-image-summary"><strong>正文图 {index + 1}</strong>
        <p>{targets.find(target => target.id === currentAnchor)?.label || "位于正文开头"}</p>
        <Button type="text" size="small" disabled={busy} onClick={() => onLocate(image.id)} aria-label={`定位正文图${index + 1}`}>定位图片</Button>
      </div>
    </div>
    {!image.src && <p className="composition-notice">该图片块没有文件，可删除后在合适位置重新选图。</p>}
    <label className="composition-field">图片说明
      <textarea aria-label={`正文图${index + 1}图注`} value={caption} rows={2} maxLength={1000} disabled={busy}
        placeholder="说明这张图解释了什么；留空则不显示图注。"
        onChange={event => { setCaption(event.target.value); setStatus(""); }} />
    </label>
    {Array.from(caption).length > 100 && <p className="composition-notice">图注较长，可把详细解释放入正文，保留简短说明。</p>}
    <div className="composition-actions">
      <Button size="small" disabled={busy || caption === (image.text || "")} onClick={() => act(() => onCaption(image.id, caption), "图注已保存。")} aria-label={`保存正文图${index + 1}图注`}>保存图注</Button>
      <Button size="small" type="text" disabled={busy || (!caption && !image.text)} onClick={() => { act(() => onCaption(image.id, ""), "已隐藏这张图的图注。"); setCaption(""); }} aria-label={`清空正文图${index + 1}图注`}>清空图注</Button>
    </div>
    <label className="composition-field">移动到
      <select aria-label={`正文图${index + 1}移动位置`} value={destination} disabled={busy || !targets.length} onChange={event => { setDestination(event.target.value); setStatus(""); }}>
        {!validDestination && <option value={destination}>{destination ? "原位置已变化，请重新选择" : "选择段落位置"}</option>}
        {targets.map(target => <option key={target.id} value={target.id}>{target.label}</option>)}
      </select>
    </label>
    <div className="composition-actions composition-image-actions">
      <Button size="small" disabled={busy || !validDestination} onClick={() => act(() => onMove(image.id, destination), "图片位置已更新。")} aria-label={`移动正文图${index + 1}`}>移动图片</Button>
      <Button size="small" type="text" disabled={busy || !image.src} onClick={() => act(() => onCover(image.id), "已指定为文章封面。")} aria-label={`正文图${index + 1}设为封面`}>设为封面</Button>
      <Button size="small" type="text" disabled={busy} onClick={() => act(() => onRemove(image.id), "")} aria-label={`移除正文图${index + 1}`}>移除正文图</Button>
    </div>
    {error && <p className="composition-error" role="alert">{error}</p>}
    {status && <p className="composition-status" role="status">{status}</p>}
  </article>;
}

export function ArticleCompositionPanel({ open, onClose, blocks, busy, onInsert, onMove, onCaption, onRemove, onCover, onLocate }: ArticleCompositionPanelProps) {
  const sections = useMemo(() => buildArticleOutline(blocks), [blocks]);
  const targets = useMemo(() => getImageTargets(blocks), [blocks]);
  const images = blocks.filter(block => block.type === "image");
  const [afterId, setAfterId] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [inserting, setInserting] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const wasOpen = useRef(false);
  const targetAtSelection = useRef("");
  const fileInput = useRef<HTMLInputElement>(null);
  const latestTargets = useRef(targets);
  latestTargets.current = targets;
  const locked = busy || inserting;
  const validTarget = targets.some(target => target.id === afterId);
  const firstTarget = sections.find(section => section.anchorId)?.anchorId || targets[0]?.id || "";

  useEffect(() => {
    if (open && !wasOpen.current) { setAfterId(firstTarget); setError(""); setStatus(""); }
    if (!open) setLibraryOpen(false);
    wasOpen.current = open;
  }, [open, firstTarget]);

  const insert = async (targetId: string, selected: LibraryImage[]) => {
    if (!latestTargets.current.some(target => target.id === targetId)) throw new Error("插图位置已变化，请重新选择章节或段落。");
    if (!selected.length || selected.some(image => !image.dataUrl)) throw new Error("图片没有可用文件，请重新选择。");
    // 图片名称只供识别文件；图注由创作者在插入后填写。
    await onInsert(targetId, selected);
    setStatus(`已将 ${selected.length} 张图片插入所选位置，可继续补充图注。`);
  };
  const handleLibrary = async (selected: LibraryImage[]) => {
    if (locked) return;
    setError(""); setStatus(""); setInserting(true);
    try { await insert(targetAtSelection.current, selected); setLibraryOpen(false); }
    catch (failure) { setLibraryOpen(false); setError(failureText(failure)); }
    finally { setInserting(false); }
  };
  const upload = async () => {
    if (locked || !validTarget) return;
    targetAtSelection.current = afterId;
    setError(""); setStatus("");
    if (!window.wangaohui?.selectImage) { fileInput.current?.click(); return; }
    setInserting(true);
    try {
      const result = await window.wangaohui.selectImage();
      if (result.canceled) return;
      if (!result.ok || !result.dataUrl) throw new Error(result.error || "读取图片失败，请重试。");
      await insert(targetAtSelection.current, [{ id: `composition-upload-${Date.now()}`, name: result.name || "本机图片", dataUrl: result.dataUrl }]);
    } catch (failure) { setError(failureText(failure)); }
    finally { setInserting(false); }
  };
  const uploadFile = async (file?: File) => {
    if (!file) return;
    setInserting(true); setError(""); setStatus("");
    try {
      if (!file.type.startsWith("image/")) throw new Error("请选择图片文件。");
      if (file.size > 20 * 1024 * 1024) throw new Error("图片超过 20MB，请先压缩后再插入。");
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("图片读取失败。"));
        reader.onerror = () => reject(new Error("图片读取失败。")); reader.readAsDataURL(file);
      });
      await insert(targetAtSelection.current, [{ id: `composition-upload-${Date.now()}`, name: file.name, dataUrl }]);
    } catch (failure) { setError(failureText(failure)); }
    finally { setInserting(false); if (fileInput.current) fileInput.current.value = ""; }
  };
  const locate = (id: string) => { if (!locked) { onClose(); onLocate(id); } };
  const imageAnchor = (imageId: string) => {
    const imageIndex = blocks.findIndex(block => block.id === imageId);
    return blocks.slice(0, imageIndex).reverse().find(block => block.type !== "image" && block.type !== "divider")?.id || "";
  };

  return <>
    <Drawer title="图文编排" open={open} onClose={() => { if (!inserting) onClose(); }} width={520} className="article-composition-drawer" maskClosable={!inserting}>
      <div className="article-composition" aria-busy={locked}>
        <p className="composition-intro">按章节安排配图，让图片紧跟相关说明。调整位置和图注会保存到当前稿件，自动排版和固定模板均可使用。</p>
        <div className="composition-summary"><span>{sections.length} 个阅读区段</span><span>{sections.reduce((total, section) => total + section.characters, 0)} 字</span><span>{images.filter(image => image.src).length} 张正文图</span></div>
        <section className="composition-section" aria-labelledby="composition-outline-title">
          <div className="composition-section-heading"><h3 id="composition-outline-title">章节概览</h3><span>选择与段落相关的位置</span></div>
          {sections.length ? <ol className="composition-outline">{sections.map((section, index) => <li key={section.id} data-composition-section={section.id}>
            <span className="composition-section-number">{String(index + 1).padStart(2, "0")}</span>
            <div className="composition-section-copy"><strong>{section.title}</strong><small>{section.characters} 字 · {section.imageCount} 张图</small></div>
            <div className="composition-section-actions"><Button size="small" type="text" disabled={locked || !section.anchorId} onClick={() => { if (section.anchorId) locate(section.blocks[0]?.id || section.anchorId); }} aria-label={`定位章节${index + 1}`}>定位</Button>
              <Button size="small" disabled={locked || !section.anchorId} onClick={() => { if (section.anchorId) { setAfterId(section.anchorId); setError(""); setStatus(`已选择「${section.title}」的末尾，可上传或从图库选图。`); } }} aria-label={`在章节${index + 1}末插图`}>本节末插图</Button></div>
          </li>)}</ol> : <p className="composition-empty">先在正文中加入标题或段落，再安排配图。</p>}
        </section>
        <section className="composition-section" aria-labelledby="composition-insert-title">
          <h3 id="composition-insert-title">插入正文图</h3>
          <label className="composition-field">插图位置<select aria-label="正文插图位置" value={afterId} disabled={locked || !targets.length} onChange={event => { setAfterId(event.target.value); setError(""); setStatus(""); }}>
            {!validTarget && <option value={afterId}>{afterId ? "所选位置已变化，请重新选择" : "选择章节或段落"}</option>}
            {targets.map(target => <option key={target.id} value={target.id}>{target.label}</option>)}
          </select></label>
          {!validTarget && afterId && <p className="composition-notice">原段落已被移除或替换，重新选择后才能插图。</p>}
          <div className="composition-actions"><Button icon={<UploadIcon />} disabled={locked || !validTarget} onClick={() => void upload()}>上传图片</Button>
            <Button icon={<ImageIcon />} disabled={locked || !validTarget} onClick={() => { targetAtSelection.current = afterId; setError(""); setStatus(""); setLibraryOpen(true); }}>从图库选图</Button></div>
          <input ref={fileInput} type="file" accept="image/*" hidden onChange={event => void uploadFile(event.target.files?.[0])} aria-label="选择正文图片文件" />
          <p className="composition-help">图注可以留空；有来源要求时，请在图注或正文保留必要的作者与出处。</p>
          {inserting && <p className="composition-status" role="status">正在读取并保存图片…</p>}
          {error && <p className="composition-error" role="alert">{error}</p>}
          {status && <p className="composition-status" role="status">{status}</p>}
        </section>
        <section className="composition-section" aria-labelledby="composition-images-title">
          <div className="composition-section-heading"><h3 id="composition-images-title">正文图片</h3><span>按当前阅读顺序</span></div>
          {images.length ? <div className="composition-image-list">{images.map((image, index) => <CompositionImage key={image.id} image={image} index={index} targets={targets} currentAnchor={imageAnchor(image.id)} busy={locked}
            onMove={onMove} onCaption={onCaption} onRemove={onRemove} onCover={onCover} onLocate={locate} />)}</div> : <p className="composition-empty">当前没有正文图。纯文字可以保留；有步骤、对比或实物信息时，再添加相关图片。</p>}
        </section>
      </div>
    </Drawer>
    <ImageLibraryModal open={libraryOpen && open} maxCount={1} onClose={() => { if (!inserting) setLibraryOpen(false); }} onConfirm={selected => void handleLibrary(selected)} />
  </>;
}
