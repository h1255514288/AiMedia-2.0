import { useState } from "react";
import { Button, Modal, Switch } from "@/components/shared/controls";
import { TPL_SAMPLE, type TemplateDesign } from "@/data/articleTemplates";
import { effectiveTemplate } from "@/data/themeOverrides";
import { buildInlineHtml } from "@/utils/articleHtml";
import { handleArticleLink } from "@/utils/articleLinks";
import { useArticleWorkspace } from "./workspace-context";

function sampleBlocks(template: TemplateDesign) {
  const sample = TPL_SAMPLE[template.id] || TPL_SAMPLE.t1;
  return [
    { type: "title", text: sample.title },
    { type: "subtitle", text: sample.sub },
    { type: "h2", text: sample.h2 },
    { type: "p", text: sample.p },
    { type: "quote", text: sample.quote },
    { type: "card", text: sample.card },
    { type: "list", items: sample.list },
    { type: "tip", text: sample.tip },
  ];
}

export function TemplatePreviewDialog() {
  const { tplPreview, setTplPreview, setTemplateId, themeOverrides, tplCustom, blocks, setLayoutMode } = useArticleWorkspace();
  const [useCurrentArticle, setUseCurrentArticle] = useState(true);
  return (
    <Modal
      title={tplPreview ? `模板预览 · ${tplPreview.name}` : "模板预览"}
      open={!!tplPreview}
      width={560}
      onCancel={() => setTplPreview(null)}
      footer={tplPreview && (
        <Button type="primary" onClick={() => {
          setTemplateId(tplPreview.id);
          setLayoutMode("fixed");
          setTplPreview(null);
        }}>使用此模板</Button>
      )}
    >
      {tplPreview && (() => {
        const overrides = themeOverrides[tplPreview.id] || {};
        const effective = effectiveTemplate(tplPreview, overrides);
        const accent = tplCustom[tplPreview.id] || tplPreview.accent;
        const previewBlocks = useCurrentArticle && blocks.length ? blocks : sampleBlocks(tplPreview);
        return (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>{tplPreview.desc}</span>
              {blocks.length > 0 && (
                <label className="flex items-center gap-2">
                  <Switch size="small" checked={useCurrentArticle} onChange={setUseCurrentArticle} />
                  使用当前正文预览
                </label>
              )}
            </div>
            <div className="phone-frame" data-template-preview={tplPreview.id}
              onClick={handleArticleLink}
              dangerouslySetInnerHTML={{ __html: buildInlineHtml(previewBlocks, effective, accent, overrides) }} />
            <p className="mt-3 text-xs text-muted-foreground">预览使用与导出相同的排版。切换模板保留正文，平台标题在发布时单独提交。</p>
          </>
        );
      })()}
    </Modal>
  );
}
