import CoverThumb from "@/components/CoverThumb";
import {
ColorPicker,
Modal,
Select,
Space,
} from "@/components/shared/controls";
import StickerBodyCard from "@/components/StickerBodyCard";
import type { TemplateDesign } from "@/data/articleTemplates";
import { allArticleTemplates, resolveArticleTemplate } from "@/data/templateCatalog";
import { SAMPLE_ARTICLE_BLOCKS } from "@/data/sampleArticle";
import type { StickerCoverTemplate } from "@/data/stickerTemplates";
import { allCoverTemplates } from "@/data/stickerTemplates";
import { buildInlineHtml } from "@/utils/articleHtml";
import { useTaskCenter } from "./useTaskCenter";
type Props = Pick<
  ReturnType<typeof useTaskCenter>,
  | "previewOpen"
  | "setPreviewOpen"
  | "form"
  | "previewTpl"
  | "previewAccent"
  | "previewTplId"
  | "setPreviewTplId"
  | "setPreviewAccent"
>;
export function TemplatePreview({
  previewOpen,
  setPreviewOpen,
  form,
  previewTpl,
  previewAccent,
  previewTplId,
  setPreviewTplId,
  setPreviewAccent,
}: Props) {
  return (
    <Modal
      title="模板预览"
      open={previewOpen}
      footer={null}
      width={560}
      onCancel={() => setPreviewOpen(false)}
    >
      {(() => {
        const v = form.getFieldValue("contentType");
        if (v === "sticker") {
          const tpl =
            (previewTpl() as StickerCoverTemplate) || allCoverTemplates()[0];
          return (
            <div style={{ display: "flex", gap: 16, justifyContent: "center" }}>
              <div style={{ width: 180 }}>
                <div className="form-label" style={{ textAlign: "center" }}>
                  首图
                </div>
                <CoverThumb tpl={tpl} title="越是想做个完美的母亲" text="" />
              </div>
              <div style={{ width: 180 }}>
                <div className="form-label" style={{ textAlign: "center" }}>
                  内容卡
                </div>
                <StickerBodyCard
                  tpl={tpl}
                  page={2}
                  total={3}
                  heading="越追求完美，自己就越崩溃"
                  text="“因为我是母亲”这句话比我想象的更沉重。"
                />
              </div>
            </div>
          );
        }
        const selected = previewTpl() as TemplateDesign | undefined;
        const presentation = selected ? resolveArticleTemplate(selected.id, previewAccent) : null;
        const accent = presentation?.accent || "#2F54EB";
        return (
          <div>
            <Space style={{ marginBottom: 8 }}>
              <Select
                size="small"
                style={{ width: 220 }}
                value={previewTplId}
                onChange={(v) => {
                  setPreviewTplId(v);
                  form.setFieldsValue({ templateId: v });
                }}
                options={allArticleTemplates().map((x) => ({
                  value: x.id,
                  label: x.category === "我的模板" ? `${x.name} · 我的模板` : x.name,
                }))}
              />
              <ColorPicker
                size="small"
                value={accent}
                onChange={(c) => {
                  setPreviewAccent(c.toHexString());
                  form.setFieldsValue({ accent: c.toHexString() });
                }}
              />
            </Space>
            {!presentation ? <p role="alert">排版模板已删除或不可用，请重新选择模板。</p> : <div
              style={{
                border: "1px solid #e5e7eb",
                borderRadius: 10,
                padding: 20,
                maxHeight: 460,
                overflow: "auto",
                background: "#fff",
              }}
              dangerouslySetInnerHTML={{
                __html: buildInlineHtml(
                  SAMPLE_ARTICLE_BLOCKS as never[],
                  presentation.template,
                  accent,
                  presentation.overrides,
                ),
              }}
            />}
          </div>
        );
      })()}
    </Modal>
  );
}
