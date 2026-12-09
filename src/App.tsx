import { useEffect, useState } from "react";
import AppShell, { PageKey } from "./layout/AppShell";
import AccountCenter from "./pages/AccountCenter";
import ArticleStudio from "./pages/ArticleStudio";
import HelpPage from "./pages/HelpPage";
import AiConfig from "./pages/AiConfig";
import type { ArticleHistoryItem } from "./data/localStore";
import PublishCenter from "./pages/PublishCenter";
import ResourceLibrary from "./pages/ResourceLibrary";
import SkillCenter from "./pages/SkillCenter";
import TaskCenter from "./pages/TaskCenter";
import Workbench from "./pages/Workbench";
import TemplateCenter from "./pages/TemplateCenter";
import MediaStudio from "./pages/MediaStudio";
import GalleryCenter from "./pages/GalleryCenter";
import CreationResearch from "./pages/CreationResearch";
import type { WritingProfile } from "./data/writingProfiles";
import type { StudioImage } from "./data/studioDraft";
import { migrateLocalImages } from "./utils/imageStore";

export default function App() {
  const [page, setPage] = useState<PageKey>("workbench");
  const [pendingTemplate, setPendingTemplate] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<StudioImage | null>(null);
  const [imageUsage, setImageUsage] = useState<"body" | "cover">("body");
  const [mediaInput, setMediaInput] = useState<{ url: string; caption: string } | null>(null);
  const openArticle = (work: ArticleHistoryItem) => { setPendingArticle(null); setPendingEditArticle(work); setPage("article"); };
  const [pendingArticle, setPendingArticle] = useState<{
    title: string;
    content: string;
    images?: string[];
    writingProfile?: WritingProfile;
    writingReference?: string;
  } | null>(null);
  const [pendingEditArticle, setPendingEditArticle] =
    useState<ArticleHistoryItem | null>(null);

  // 启动后把旧 base64 图片后台迁移到磁盘（一次性）
  useEffect(() => {
    void migrateLocalImages();
  }, []);

  return (
    <AppShell page={page} onNavigate={setPage} onOpenArticle={openArticle}>
      <div style={{ display: page === "workbench" ? undefined : "none" }}>
        <Workbench active={page === "workbench"} onNavigate={setPage} onOpenArticle={openArticle} onPrepareMedia={(work) => { openArticle(work); setPage("media"); }} />
      </div>
      <div style={{ display: page === "templates" ? undefined : "none" }}>
        <TemplateCenter active={page === "templates"} onApply={(id) => { setPendingTemplate(id); setPage("article"); }} />
      </div>
      <div style={{ display: page === "research" ? undefined : "none" }}>
        <CreationResearch onTemplates={() => setPage('templates')} onStart={(task) => {
          setPendingEditArticle(null); setPendingArticle(task); setPendingTemplate(task.templateId); setPage('article');
        }} />
      </div>
      <div style={{ display: page === "gallery" ? undefined : "none" }}>
        <GalleryCenter active={page === 'gallery'} onUseImage={(image) => { setPendingImage(image); setPage('article'); }}
          onOpenMedia={(image) => { if (image) { setMediaInput(image); setImageUsage(image.usage); } setPage('media'); }} />
      </div>
      <div style={{ display: page === "media" ? undefined : "none" }}>
        <div className="studio-media-context"><span>处理结果用于当前作品</span><label><input type="radio" name="image-usage" checked={imageUsage === "body"} onChange={() => setImageUsage("body")} />正文插图</label><label><input type="radio" name="image-usage" checked={imageUsage === "cover"} onChange={() => setImageUsage("cover")} />文章封面</label><button onClick={() => setPage("article")}>返回当前作品</button></div>
        <MediaStudio pendingImage={mediaInput} onConsumePendingImage={() => setMediaInput(null)} onOpenConfig={() => setPage("ai")} onUseImage={(image) => { setPendingImage({ ...image, usage: imageUsage }); setPage("article"); }} />
      </div>
      <div style={{ display: page === "resource" ? undefined : "none" }}>
        <ResourceLibrary
          active={page === "resource"}
          onGenerateArticle={(a) => {
            setPendingEditArticle(null);
            setPendingArticle(a);
            setPage("article");
          }}
        />
      </div>
      <div style={{ display: page === "accounts" ? undefined : "none" }}>
        <AccountCenter active={page === "accounts"} />
      </div>
      <div style={{ display: page === "article" ? undefined : "none" }}>
        <ArticleStudio
          active={page === "article"}
          pendingArticle={pendingArticle}
          onConsumePending={() => setPendingArticle(null)}
          pendingEditArticle={pendingEditArticle}
          onConsumePendingEdit={() => setPendingEditArticle(null)}
          pendingTemplate={pendingTemplate}
          onConsumePendingTemplate={() => setPendingTemplate(null)}
          pendingImage={pendingImage}
          onConsumePendingImage={() => setPendingImage(null)}
          onOpenMedia={() => setPage("media")}
          onOpenAccounts={() => setPage("accounts")}
        />
      </div>
      <div style={{ display: page === "publish" ? undefined : "none" }}>
        <PublishCenter
          active={page === "publish"}
          onEditArticle={openArticle}
        />
      </div>
      <div style={{ display: page === "task" ? undefined : "none" }}>
        <TaskCenter active={page === "task"} />
      </div>
      <div style={{ display: page === "ai" ? undefined : "none" }}>
        <AiConfig active={page === "ai"} />
      </div>
      <div style={{ display: page === "skills" ? undefined : "none" }}>
        <SkillCenter active={page === "skills"} />
      </div>
      <div style={{ display: page === "help" ? undefined : "none" }}>
        <HelpPage onNavigate={setPage} />
      </div>
    </AppShell>
  );
}
