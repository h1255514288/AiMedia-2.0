import { Button, Card, Tag } from "@/components/shared/controls";
import { ArticleTemplateGallery } from "./creation/ArticleTemplateGallery";
import { StickerTemplateGallery } from "./creation/StickerTemplateGallery";
import { useArticleWorkspace } from "./workspace-context";
export function TemplatePanel() {
  const { contentType, layoutMode, skillLayout, setLayoutMode } =
    useArticleWorkspace();
  if (contentType === "article" && layoutMode === "auto") {
    return (
      <section className="creation-template-panel">
        <Card title="本地 Skill · 自动排版">
          <div className="flex flex-col gap-3 p-1 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Tag color="green">{skillLayout.themeName}</Tag>
              <span className="text-xs text-muted-foreground">
                {skillLayout.themeReason}
              </span>
            </div>
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              使用所选本地规则的主题；选择自动主题时按正文结构匹配。排版、章节组件和图片在本机渲染，不增加模型调用。
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="small" onClick={() => setLayoutMode("fixed")}>
                浏览排版模板
              </Button>
              <Button size="small" type="text" onClick={() => setLayoutMode("fixed")}>
                改用固定排版
              </Button>
            </div>
          </div>
        </Card>
      </section>
    );
  }
  return (
    <section className="creation-template-panel">
      {contentType === "article" ? (
        <ArticleTemplateGallery />
      ) : (
        <StickerTemplateGallery />
      )}
    </section>
  );
}
