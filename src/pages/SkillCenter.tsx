import {
  Alert,
  Button,
  Card,
  Input,
  Modal,
  Select,
  Space,
  message,
} from "@/components/shared/controls";
import { Badge } from "@/components/ui/badge";
import {
  FileTextIcon,
  LayersIcon,
  ReloadIcon,
  TrashIcon,
  UploadIcon,
} from "@radix-ui/react-icons";
import { FolderOpenOutlined } from "@/components/shared/icons";
import { useEffect, useMemo, useState } from "react";

const TYPE_LABEL = {
  writing: "写作 Skill",
  layout: "排版 Skill",
} as const;
const STAGE_LABEL: Record<string, string> = { writing: "正文写作", layout: "本地排版", media: "图文规划辅助", review: "审稿辅助" };
const THEMES = [
  ["auto", "自动选择"], ["moyu-green", "教程清单绿"], ["red-white", "编辑红白"],
  ["graphite-minimal", "石墨极简"], ["zen-whitespace", "留白随笔"],
  ["moyu-ticket", "测评票据"], ["olive-journal", "案例手记"],
];

function timeText(value?: number | string) {
  if (!value) return "尚未检查";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

export default function SkillCenter({ active }: { active: boolean }) {
  const [messageApi, contextHolder] = message.useMessage();
  const [skills, setSkills] = useState<InstalledSkill[]>([]);
  const [lastCheckedAt, setLastCheckedAt] = useState<number>();
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [viewedSkill, setViewedSkill] = useState<InstalledSkill | null>(null);
  const [content, setContent] = useState("");
  const [copyName, setCopyName] = useState("");
  const [themeId, setThemeId] = useState("auto");
  const [references, setReferences] = useState<Array<{ path: string; content: string }>>([]);
  const [saving, setSaving] = useState(false);

  const viewSkill = async (skill: InstalledSkill) => {
    try {
      const result = await window.wangaohui?.skillsRead({ key: skill.key });
      if (!result?.ok || result.content === undefined) throw Error(result?.error || "读取失败");
      setViewedSkill(skill);
      setContent(result.content);
      setCopyName(skill.scope === "official" ? `${skill.name}（定制）` : skill.name);
      setThemeId(skill.themeId || "auto");
      setReferences(result.references || []);
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "读取失败");
    }
  };
  const saveCopy = async () => {
    if (!viewedSkill) return;
    setSaving(true);
    try {
      const result = await window.wangaohui?.skillsSaveCopy({ key: viewedSkill.key, content, name: copyName, themeId });
      if (!result?.ok) throw Error(result?.error || "保存失败");
      messageApi.success(viewedSkill.stage === "media" || viewedSkill.stage === "review"
        ? "辅助规则副本已保存，供查看和后续扩展；不会自动追加调用"
        : "定制 Skill 已保存；可在创作或托管中选择，不会被内置同步覆盖");
      setViewedSkill(null);
      await refresh();
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "保存失败");
    } finally { setSaving(false); }
  };
  const restore = async (skill: InstalledSkill) => {
    try {
      const result = await window.wangaohui?.skillsRestore({ key: skill.key });
      if (!result?.ok) throw Error(result?.error || "恢复失败");
      messageApi.success("已恢复应用内置版本，定制副本未改动");
      await refresh();
    } catch (err) { messageApi.error(err instanceof Error ? err.message : "恢复失败"); }
  };

  const refresh = async () => {
    if (!window.wangaohui?.skillsList) {
      setError("请在桌面应用中使用 Skill 管理");
      return;
    }
    setLoading(true);
    try {
      const result = await window.wangaohui.skillsList();
      setSkills(result.skills || []);
      setLastCheckedAt(result.lastCheckedAt);
      setError(result.error || "");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (active) void refresh();
  }, [active]);

  const checkUpdates = async () => {
    if (!window.wangaohui?.skillsCheck) return;
    setChecking(true);
    setError("");
    try {
      const result = await window.wangaohui.skillsCheck();
      setSkills(result.skills || []);
      setLastCheckedAt(Date.now());
      const failed = (result.results || []).filter(
        (row) => typeof row === "object" && row && "ok" in row && !row.ok,
      );
      if (failed.length) {
        messageApi.warning("部分本地内置 Skill 同步失败，请检查应用文件");
      } else {
        messageApi.success("本地内置 Skill 已同步，定制副本未改动");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "检查更新失败");
    } finally {
      setChecking(false);
    }
  };

  const importSkill = async () => {
    const action = window.wangaohui?.skillsImportZip;
    if (!action) return;
    try {
      const result = await action();
      if (result.canceled) return;
      if (!result.ok) throw new Error(result.error || "导入失败");
      messageApi.success(`已导入 Skill：${result.skill?.name || ""}`);
      await refresh();
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "导入失败");
    }
  };

  const removeSkill = (skill: InstalledSkill) => {
    Modal.confirm({
      title: "删除自定义 Skill？",
      content: `将删除「${skill.name}」的本机文件，删除后需要重新导入。`,
      okText: "删除",
      okType: "danger",
      cancelText: "取消",
      onOk: async () => {
        const result = await window.wangaohui?.skillsRemove({ key: skill.key });
        if (!result?.ok) throw new Error(result?.error || "删除失败");
        messageApi.success("Skill 已删除");
        await refresh();
      },
    });
  };

  const groups = useMemo(
    () => ({
      writing: skills.filter((skill) => skill.type === "writing"),
      layout: skills.filter((skill) => skill.type === "layout"),
    }),
    [skills],
  );

  const renderSkill = (skill: InstalledSkill) => (
    <article
      key={skill.key}
      className="flex flex-wrap items-start gap-4 rounded-xl border border-border/70 bg-white p-4"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
        {skill.type === "layout" ? <LayersIcon /> : <FileTextIcon />}
      </span>
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-sm">{skill.name}</strong>
          <Badge variant="secondary">v{skill.version}</Badge>
          <Badge variant={skill.scope === "official" ? "default" : "outline"}>
            {skill.scope === "official" ? "本地内置" : "本地定制"}
          </Badge>
          <Badge variant="outline">{STAGE_LABEL[skill.stage || skill.type] || skill.type}</Badge>
        </div>
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
          {skill.description || TYPE_LABEL[skill.type]}
        </p>
        <p className="mt-2 text-[11px] text-muted-foreground">
          来源：{skill.sourceName || "用户导入"} · {skill.license || "许可由导入者确认"}
        </p>
      </div>
      <Button size="small" onClick={() => void viewSkill(skill)}>查看 / 定制</Button>
      {skill.scope === "official" && <Button size="small" onClick={() => void restore(skill)}>恢复内置</Button>}
      {skill.scope === "custom" && (
        <Button
          size="small"
          danger
          icon={<TrashIcon />}
          onClick={() => removeSkill(skill)}
        >
          删除
        </Button>
      )}
    </article>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {contextHolder}
      {error && <Alert type="error" showIcon message={error} />}
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto min-w-0">
            <strong className="text-[15px]">本地 Skill 工作库</strong>
            <p className="mt-1 text-xs text-muted-foreground">
              内置规则随应用提供，离线可用；不再定时下载或覆盖定制副本。最后同步：
              {timeText(lastCheckedAt)}
            </p>
          </div>
          <Button
            icon={<ReloadIcon className={checking ? "animate-spin" : ""} />}
            loading={checking}
            onClick={() => void checkUpdates()}
          >
            同步本地内置版本
          </Button>
          <Button
            icon={<FolderOpenOutlined />}
            onClick={() => void window.wangaohui?.skillsOpenDir()}
          >
            打开 Skill 目录
          </Button>
        </div>
      </Card>

      <Card
        title="写作 Skill"
        extra={
          <Button
            size="small"
            icon={<UploadIcon />}
            onClick={() => void importSkill()}
          >
            导入 ZIP
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          {groups.writing.length ? (
            groups.writing.map(renderSkill)
          ) : (
            <Alert
              type="info"
              showIcon
              message="本地写作 Skill 尚未读取，可点击「同步本地内置版本」。"
            />
          )}
        </div>
      </Card>

      <Card
        title="排版 Skill"
        extra={
          <Space>
            <Button
              size="small"
              icon={<UploadIcon />}
              onClick={() => void importSkill()}
            >
              导入 ZIP
            </Button>
          </Space>
        }
      >
        <div className="flex flex-col gap-3">
          {groups.layout.length ? (
            groups.layout.map(renderSkill)
          ) : (
            <Alert
              type="info"
              showIcon
              message="本地排版 Skill 尚未读取，可点击「同步本地内置版本」。"
            />
          )}
        </div>
      </Card>

      {loading && (
        <p className="text-xs text-muted-foreground">正在读取本地 Skill…</p>
      )}
      <Modal title={viewedSkill ? `本地 Skill · ${viewedSkill.name}` : "本地 Skill"}
        open={!!viewedSkill} width={850} onCancel={() => setViewedSkill(null)}
        footer={<Space><Button onClick={() => setViewedSkill(null)}>关闭</Button>
          <Button type="primary" loading={saving} onClick={() => void saveCopy()}>
            {viewedSkill?.scope === "official" ? "保存为定制副本" : "保存定制修改"}
          </Button></Space>}>
        <div className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">内置文件只读；保存会创建独立定制副本。正文写作会读取 SKILL.md 及其链接的本地参考文件；辅助阶段不会自动追加模型调用。</p>
          <label className="text-xs">定制名称<Input aria-label="定制 Skill 名称" value={copyName} onChange={(event) => setCopyName(event.target.value)} /></label>
          {viewedSkill?.type === "layout" && <label className="text-xs">实际本地主题
            <Select aria-label="Skill 排版主题" value={themeId} onChange={setThemeId}
              options={THEMES.map(([value, label]) => ({ value, label }))} />
            <span className="text-muted-foreground">改变版式请在这里选择主题。修改下面的说明文字不会改变视觉排版；不会执行 CSS、脚本或额外模型请求。</span>
          </label>}
          <Input.TextArea aria-label="SKILL.md 内容" value={content} rows={15}
            style={{ fontFamily: "Consolas,monospace", fontSize: 12 }}
            onChange={(event) => setContent(event.target.value)} />
          {viewedSkill?.type === "layout" && <p className="text-xs text-muted-foreground">排版说明可作为定制笔记保存。字号、颜色和组件样式的精细调整，请到创作工坊的固定模板「主题生成器」。</p>}
          <div className="text-xs text-muted-foreground break-all">来源：{viewedSkill?.sourceName || "用户导入"}<br />
            {viewedSkill?.sourceUrl}<br />版本：{viewedSkill?.sourceCommit || "本地版本"}<br />许可：{viewedSkill?.license || "由导入者确认"}
          </div>
          {references.map((reference) => <details key={reference.path} className="text-xs"><summary>{reference.path}（实际写作参考）</summary>
            <pre className="whitespace-pre-wrap break-words rounded bg-muted p-3">{reference.content}</pre></details>)}
        </div>
      </Modal>
    </div>
  );
}
