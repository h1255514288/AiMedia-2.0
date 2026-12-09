import { useEffect, useState } from "react";
import { Alert, Button, Card, Checkbox, Input, InputNumber, Select } from "@/components/shared/controls";
import { MEDIA_DEFAULT_SETTINGS, MEDIA_OPERATIONS } from "@/features/media-studio/model";

type Draft = MediaServiceSettings & { apiKey: string; hasApiKey: boolean; clearApiKey: boolean };
const emptyDraft = (): Draft => ({ ...MEDIA_DEFAULT_SETTINGS, apiKey: "", hasApiKey: false, clearApiKey: false });

export function MediaProviderPanel({ active = true }: { active?: boolean }) {
  const [operation, setOperation] = useState<MediaOperation>("generate");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [configs, setConfigs] = useState<MediaConfigResult["operations"]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!active) return;
    let live = true;
    setBusy(true);
    void (async () => {
      try {
        const result = await window.wangaohui?.mediaConfigRead();
        if (!result?.ok || !result.operations) throw Error(result?.error || "请在桌面应用中配置图片接口");
        if (live) setConfigs(result.operations);
      } catch (failure) { if (live) setError(failure instanceof Error ? failure.message : "图片配置读取失败"); }
      finally { if (live) setBusy(false); }
    })();
    return () => { live = false; };
  }, [active]);
  useEffect(() => {
    setDraft({ ...emptyDraft(), ...configs?.[operation] });
  }, [operation, configs]);
  const patch = (value: Partial<Draft>) => { setDraft((current) => ({ ...current, ...value })); setFeedback(""); setError(""); };
  const save = async () => {
    setBusy(true); setError(""); setFeedback("");
    try {
      const result = await window.wangaohui?.mediaConfigSave({
        operation, provider: draft.provider, baseUrl: draft.baseUrl, model: draft.model,
        timeout: draft.timeout, auth: draft.auth, apiKey: draft.apiKey, clearApiKey: draft.clearApiKey,
      });
      if (!result?.ok || !result.operations) throw Error(result?.error || "图片配置保存失败");
      setConfigs(result.operations);
      setDraft({ ...emptyDraft(), ...result.operations[operation] });
      setFeedback("图片配置已保存，未发起图片调用。");
      window.dispatchEvent(new Event("media-config-changed"));
    } catch (failure) { setError(failure instanceof Error ? failure.message : "图片配置保存失败"); }
    finally { setBusy(false); }
  };
  return (
    <Card title="图片与图文处理接口" data-media-config>
      <p className="mt-0 text-xs leading-relaxed text-muted-foreground">生成、改图和解读分别配置；密钥独立加密保存在本机。保存配置不会调用模型。</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-2 text-xs">处理能力
          <Select aria-label="图片配置处理能力" value={operation} disabled={busy} onChange={(value: MediaOperation) => { setOperation(value); setFeedback(""); setError(""); }}
            options={MEDIA_OPERATIONS.map(({ value, label }) => ({ value, label }))} />
        </label>
        <label className="flex flex-col gap-2 text-xs">接口协议
          <Select aria-label="图片接口协议" value={draft.provider} disabled={busy}
            onChange={(provider: MediaApiProvider) => patch({ provider })} options={[
              { value: "openai", label: "OpenAI 兼容" }, { value: "custom", label: "自定义 HTTP（JSON）" },
            ]} />
        </label>
        <label className="flex flex-col gap-2 text-xs sm:col-span-2">{draft.provider === "custom" ? "完整接口端点" : "Base URL 或完整端点"}
          <Input aria-label="图片接口地址" value={draft.baseUrl} disabled={busy} maxLength={2000}
            placeholder={draft.provider === "custom" ? "https://你的服务/处理接口" : "https://你的服务/v1"}
            onChange={(event) => patch({ baseUrl: event.target.value })} />
        </label>
        <label className="flex flex-col gap-2 text-xs">模型名称
          <Input aria-label="图片模型名称" value={draft.model} disabled={busy} maxLength={200}
            placeholder={operation === "analyze" ? "填写支持图片输入的模型 ID" : "填写支持此操作的图片模型 ID"}
            onChange={(event) => patch({ model: event.target.value })} />
        </label>
        <label className="flex flex-col gap-2 text-xs">请求超时（秒）
          <InputNumber aria-label="图片请求超时" value={draft.timeout} min={10} max={600} disabled={busy}
            onChange={(timeout) => patch({ timeout: timeout || 180 })} />
        </label>
        <label className="flex flex-col gap-2 text-xs">鉴权方式
          <Select aria-label="图片鉴权方式" value={draft.auth} disabled={busy} onChange={(auth: "bearer" | "none") => patch({ auth })}
            options={[{ value: "bearer", label: "Bearer API Key" }, { value: "none", label: "无鉴权（本地或自有服务）" }]} />
        </label>
        <label className="flex flex-col gap-2 text-xs">图片 API Key
          <Input.Password aria-label="图片 API Key" autoComplete="off" disabled={busy || draft.auth === "none"}
            value={draft.apiKey} placeholder={draft.hasApiKey ? "已保存，留空保留" : "填写此图片接口的独立密钥"}
            onChange={(event) => patch({ apiKey: event.target.value, clearApiKey: false })} />
        </label>
      </div>
      <div className="mt-3 text-xs leading-relaxed text-muted-foreground">
        {draft.provider === "openai" ? "生成使用 /images/generations，改图使用 multipart /images/edits，解读使用支持图片的 /chat/completions。完整端点保持原样；不同模型支持的尺寸与操作以服务商为准。" : "向完整端点 POST JSON：operation、model、prompt、images（data URL 数组）、size、n、request_id；不自动补路径。图片响应接受 data[].url / b64_json 或 images[]，解读响应接受 text / analysis / choices。"}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <Checkbox checked={draft.clearApiKey} disabled={busy || !draft.hasApiKey}
          onChange={(event) => patch({ clearApiKey: event.target.checked, apiKey: "" })}>清除已保存的图片密钥</Checkbox>
        <Button type="primary" loading={busy} onClick={() => void save()}>保存图片接口</Button>
      </div>
      {error && <Alert className="mt-3" type="error" message={error} />}
      {feedback && <Alert className="mt-3" type="success" message={feedback} />}
    </Card>
  );
}
