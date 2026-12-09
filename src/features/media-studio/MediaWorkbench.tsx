import { useEffect, useRef, useState } from "react";
import { Alert, Button, Card, Checkbox, Input, InputNumber, Select, message } from "@/components/shared/controls";
import { listAssets, saveAsset, updateAsset, uid } from "@/data/localStore";
import { saveImage } from "@/utils/imageStore";
import { MEDIA_OPERATIONS, MEDIA_SIZES, type MediaWorkbenchProps } from "./model";
import { mediaImageData, transformMediaImage, type LocalImageOptions } from "./local-image";
import "./media-studio.css";

interface ResultImage { id: string; url: string; caption: string; localUrl?: string; assetId?: string }
export function MediaWorkbench({ onUseImage, onOpenConfig, pendingImage, onConsumePendingImage }: MediaWorkbenchProps) {
  const [operation, setOperation] = useState<MediaOperation>("generate");
  const [prompt, setPrompt] = useState("");
  const [size, setSize] = useState("1024x1024");
  const [inputs, setInputs] = useState<Array<{ name: string; url: string }>>([]);
  const [results, setResults] = useState<ResultImage[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [analysis, setAnalysis] = useState("");
  const [configs, setConfigs] = useState<MediaConfigResult["operations"]>();
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localBusy, setLocalBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [libraryId, setLibraryId] = useState("");
  const [, refreshLibrary] = useState(0);
  const [crop, setCrop] = useState<LocalImageOptions["ratio"]>("original");
  const [maxEdge, setMaxEdge] = useState(1600);
  const [quality, setQuality] = useState(0.85);
  const currentRequest = useRef("");
  const stoppedRequest = useRef("");
  const live = useRef(true);
  const selected = results.find((item) => item.id === selectedId);
  const service = configs?.[operation];
  const operationInfo = MEDIA_OPERATIONS.find((item) => item.value === operation)!;
  const library = listAssets().filter((asset) => asset.kind === "图片" && (asset.dataUrl || asset.sourceUrl));
  useEffect(() => {
    const refresh = () => refreshLibrary(value => value + 1);
    window.addEventListener('wangaohui:assets-changed', refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener('wangaohui:assets-changed', refresh); window.removeEventListener('storage', refresh); };
  }, []);
  useEffect(() => {
    if (!pendingImage) return;
    let current = true;
    setLocalBusy(true); setOperation('edit'); setConfirmed(false); setError('');
    void mediaImageData(pendingImage.url).then(data => {
      if (!current) return;
      setInputs([{ name: pendingImage.caption || '图库图片', url: data }]);
      setStatus('图片已从图库载入，可本地处理或填写改图要求。');
      setLocalBusy(false);
      onConsumePendingImage?.();
    }).catch(failure => { if (current) report(failure); })
      .finally(() => { if (current) setLocalBusy(false); });
    return () => { current = false; };
    // The selected image is the input identity; parent callback changes do not reload it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingImage]);
  useEffect(() => {
    live.current = true;
    const load = async () => {
      try {
        const result = await window.wangaohui?.mediaConfigRead();
        if (!result?.ok || !result.operations) throw Error(result?.error || "请在桌面应用中使用图片工作台");
        if (live.current) setConfigs(result.operations);
      } catch (failure) { if (live.current) setError(failure instanceof Error ? failure.message : "图片配置读取失败"); }
    };
    void load();
    window.addEventListener("media-config-changed", load);
    return () => {
      live.current = false;
      window.removeEventListener("media-config-changed", load);
      if (currentRequest.current) void window.wangaohui?.mediaCancel({ requestId: currentRequest.current });
    };
  }, []);
  useEffect(() => setConfirmed(false), [operation, prompt, size, inputs, service]);
  const report = (failure: unknown) => setError(failure instanceof Error ? failure.message : "图片处理失败");
  const addResult = (url: string, caption: string) => {
    const id = uid("media");
    setResults((previous) => [{ id, url, caption }, ...previous].slice(0, 24));
    setSelectedId(id);
  };
  const upload = async () => {
    setError("");
    try {
      const response = await window.wangaohui?.selectImages({ max: operation === "analyze" ? 4 : 1 });
      if (response?.canceled) return;
      if (!response?.ok || !response.images?.length) throw Error(response?.error || "图片选择失败");
      for (const image of response.images) {
        if (!/^data:image\/(?:png|jpeg|webp);base64,/i.test(image.dataUrl)) throw Error("请上传 PNG、JPEG 或 WebP 图片");
        if (image.dataUrl.length > 14 * 1024 * 1024) throw Error("图片过大，请先选择较小的图片");
      }
      setInputs(response.images.map((image) => ({ name: image.name, url: image.dataUrl })));
    } catch (failure) { report(failure); }
  };
  const addLibraryImage = async () => {
    const asset = library.find((item) => item.id === libraryId);
    if (!asset) return;
    setLocalBusy(true); setError("");
    try {
      const data = await mediaImageData(asset.dataUrl || asset.sourceUrl || "");
      setInputs((previous) => [...(operation === "analyze" ? previous.slice(0, 3) : []), { name: asset.name, url: data }]);
    } catch (failure) { report(failure); }
    finally { setLocalBusy(false); }
  };
  const run = async () => {
    if (busy || !confirmed) return;
    const requestId = crypto.randomUUID();
    currentRequest.current = requestId;
    stoppedRequest.current = "";
    setBusy(true); setError(""); setStatus("已提交请求，正在等待服务商返回；不会自动重试。");
    try {
      const response = await window.wangaohui?.mediaRun({ requestId, operation, prompt,
        images: operation === "generate" ? [] : inputs.map((image) => image.url), size, confirmed: true });
      if (!response?.ok) throw Error(response?.error || "图片请求失败，请核对服务商调用记录");
      if (!live.current) return;
      if (stoppedRequest.current === requestId) { setStatus("已停止等待；没有继续采用返回结果，请核对服务商记录。"); return; }
      const newImages = (response.images || []).map((image) => ({ id: uid("media"), url: image.url, caption: (image.caption || prompt).slice(0, 400) }));
      if (newImages.length) {
        setResults((previous) => [...newImages, ...previous].slice(0, 24));
        setSelectedId(newImages[0].id);
      }
      if (response.text) setAnalysis(response.text);
      setStatus(`${operationInfo.label}完成。费用及任务状态以服务商记录为准。`);
    } catch (failure) { if (live.current) { report(failure); setStatus(""); } }
    finally { currentRequest.current = ""; if (live.current) { setBusy(false); setConfirmed(false); } }
  };
  const cancel = async () => {
    if (!currentRequest.current) return;
    stoppedRequest.current = currentRequest.current;
    setStatus("正在停止等待；已提交的上游请求可能继续处理和计费。");
    try {
      const response = await window.wangaohui?.mediaCancel({ requestId: currentRequest.current });
      if (!response?.ok) setError(response?.error || "停止请求未确认，请保留当前任务并核对记录");
    } catch (failure) { report(failure); }
  };
  const ensureSaved = async (image: ResultImage) => {
    if (image.assetId && image.localUrl) {
      updateAsset(image.assetId, { name: image.caption.slice(0, 80) || "图文工作台图片" });
      return image.localUrl;
    }
    const data = await mediaImageData(image.localUrl || image.url);
    const localUrl = await saveImage(data, "library");
    const assetId = uid("asset");
    saveAsset({ id: assetId, kind: "图片", name: image.caption.slice(0, 80) || "图文工作台图片", dataUrl: localUrl,
      tags: ["图文工作台"], createdAt: new Date().toISOString() });
    setResults((previous) => previous.map((item) => item.id === image.id ? { ...item, localUrl, assetId } : item));
    return localUrl;
  };
  const saveSelected = async (use: boolean) => {
    if (!selected || saving) return;
    setSaving(true); setError("");
    try {
      const url = await ensureSaved(selected);
      if (use) onUseImage?.({ url, caption: selected.caption });
      message.success(use ? "已保存图片并交给文章编辑器" : "已保存到我的图库");
    } catch (failure) { report(failure); }
    finally { setSaving(false); }
  };
  const useAsInput = async () => {
    if (!selected) return;
    setLocalBusy(true); setError("");
    try {
      const url = await mediaImageData(selected.localUrl || selected.url);
      setInputs([{ name: selected.caption.slice(0, 40) || "结果图片", url }]);
      setOperation("edit"); setStatus("已将结果载入改图输入，继续修改后需再次手动确认提交。");
    } catch (failure) { report(failure); }
    finally { setLocalBusy(false); }
  };
  const localTransform = async () => {
    const source = selected?.localUrl || selected?.url || inputs[0]?.url;
    if (!source) return;
    setLocalBusy(true); setError("");
    try {
      const url = await transformMediaImage(source, { ratio: crop, maxEdge, quality });
      addResult(url, selected?.caption || inputs[0]?.name || "本地处理图片");
      setStatus("本地裁剪与压缩完成，未调用 AI。结果为 JPEG，透明区域填充白色。");
    } catch (failure) { report(failure); }
    finally { setLocalBusy(false); }
  };
  return (
    <div className="media-workbench" data-media-workbench>
      <div className="media-workbench-heading">
        <div><h1>图文工作台</h1><p>制作配图、按文字改图、解读图片，再保存到图库或用于正文与封面。</p></div>
        {onOpenConfig && <Button onClick={onOpenConfig}>配置图片接口</Button>}
      </div>
      {error && <Alert type="error" message={error} />}
      {status && <Alert message={status} />}
      <div className="media-workbench-columns">
        <div className="media-workbench-controls">
          <Card title="图片处理">
            <div className="media-form">
              <label>处理方式<Select aria-label="图文处理方式" value={operation} disabled={busy}
                options={MEDIA_OPERATIONS.map(({ value, label }) => ({ value, label }))}
                onChange={(value: MediaOperation) => { setOperation(value); if (value === "edit") setInputs((previous) => previous.slice(0, 1)); setError(""); }} /></label>
              <p className="media-hint">{operationInfo.description}</p>
              <div className="media-service-status" data-media-provider>
                {service?.configured ? <><strong>{service.provider === "openai" ? "OpenAI 兼容接口" : "自定义 HTTP 接口"} · {service.model}</strong><span>{new URL(service.baseUrl).host}</span></> : <span>此处理能力尚未配置。请到「AI 配置 → 图片与图文处理接口」保存配置。</span>}
              </div>
              <div className="media-input-actions"><Button disabled={busy || localBusy} onClick={() => void upload()}>上传原图</Button>
                {inputs.length > 0 && <Button type="text" disabled={busy} onClick={() => setInputs([])}>清空原图</Button>}</div>
              {operation === "generate" && inputs.length > 0 && <p className="media-hint">当前为文字生图，原图仅供本地处理。需要参考原图时请选择「图文改图」。</p>}
              <div className="media-inputs">{inputs.map((image, index) => <figure key={`${image.name}-${index}`}><img src={image.url} alt={image.name} /><figcaption>{image.name}</figcaption></figure>)}</div>
              {library.length > 0 && <div className="media-library-picker"><Select aria-label="选择图库原图" value={libraryId || undefined} placeholder="从我的图库选择原图"
                disabled={busy || localBusy} onChange={setLibraryId} options={library.map((asset) => ({ value: asset.id, label: asset.name }))} />
                <Button disabled={!libraryId || busy || localBusy} onClick={() => void addLibraryImage()}>载入</Button></div>}
              <label>文字要求<Input.TextArea aria-label="图片提示词" rows={5} value={prompt} maxLength={8000} disabled={busy}
                placeholder={operation === "analyze" ? "如：提取图片中的要点，并写一段用于文章的客观说明。" : "描述主体、风格、构图与用途；改图时说明需要保留和修改的内容。"}
                onChange={(event) => setPrompt(event.target.value)} /></label>
              {operation !== "analyze" && <label>输出尺寸<Select aria-label="图片输出尺寸" value={size} disabled={busy} onChange={setSize} options={MEDIA_SIZES} /></label>}
              <div className="media-confirm"><Checkbox checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)}>
                确认将本次文字要求{operation !== "generate" ? "与原图" : ""}发送给所选服务商。费用未知，以服务商规则结算。
              </Checkbox></div>
              <div className="media-input-actions"><Button type="primary" loading={busy} disabled={!confirmed || !prompt.trim() || !service?.configured || (operation !== "generate" && !inputs.length)} onClick={() => void run()}>确认并{operationInfo.label}</Button>
                {busy && <Button onClick={() => void cancel()}>停止等待</Button>}</div>
            </div>
          </Card>
          <Card title="本地裁剪与压缩 · 0 次 AI 调用">
            <div className="media-form"><p className="media-hint">处理当前选中的结果图；没有结果时处理第一张原图。裁剪居中，不放大原图，导出 JPEG。</p>
              <label>居中裁剪比例<Select aria-label="本地裁剪比例" value={crop} onChange={setCrop} options={["original", "1:1", "16:9", "4:3", "3:4", "9:16"].map((value) => ({ value, label: value === "original" ? "保留原比例" : value }))} /></label>
              <div className="media-form-row"><label>最长边（px）<InputNumber aria-label="本地最长边" min={256} max={4096} value={maxEdge} onChange={(value) => setMaxEdge(value || 1600)} /></label>
                <label>JPEG 质量<InputNumber aria-label="本地JPEG质量" min={0.4} max={1} step={0.05} value={quality} onChange={(value) => setQuality(value || 0.85)} /></label></div>
              <Button loading={localBusy} disabled={busy || (!selected && !inputs.length)} onClick={() => void localTransform()}>应用本地处理</Button>
            </div>
          </Card>
        </div>
        <div className="media-workbench-results">
          <Card title="图片结果">
            {selected ? <>
              <div className="media-result-preview"><img src={selected.localUrl || selected.url} alt={selected.caption || "处理结果"} /></div>
              <label className="media-caption">图片说明<Input aria-label="结果图片说明" value={selected.caption} maxLength={400} disabled={saving}
                onChange={(event) => setResults((previous) => previous.map((image) => image.id === selected.id ? { ...image, caption: event.target.value } : image))} /></label>
              <div className="media-result-actions"><Button loading={saving} onClick={() => void saveSelected(false)}>{selected.assetId ? "已保存到图库" : "保存到我的图库"}</Button>
                {onUseImage && <Button type="primary" disabled={saving} onClick={() => void saveSelected(true)}>用于文章</Button>}
                <Button disabled={busy || localBusy} onClick={() => void useAsInput()}>作为改图原图</Button></div>
            </> : <div className="media-empty"><strong>等待你的第一张图片</strong><p>手动调用图片接口，或上传原图进行本地裁剪与压缩。</p></div>}
            {results.length > 1 && <div className="media-result-strip">{results.map((image, index) => <button type="button" key={image.id} aria-label={`选择结果图片 ${index + 1}`} aria-pressed={image.id === selectedId}
              onClick={() => setSelectedId(image.id)}><img src={image.localUrl || image.url} alt="" /></button>)}</div>}
            {results.length > 0 && <p className="media-hint">当前会话最多保留 24 张预览；需要留用的图片请保存到图库。</p>}
          </Card>
          {analysis && <Card title="图片解读结果"><Input.TextArea aria-label="图片解读结果" readOnly rows={12} value={analysis} /><p className="media-hint">解读可能有误，请核实后用于文章；可直接选择文本复制。</p></Card>}
        </div>
      </div>
    </div>
  );
}
