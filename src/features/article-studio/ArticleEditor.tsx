import {
  Button,
  Card,
  Dropdown,
  Space,
  Tag,
} from "@/components/shared/controls";
import { EyeOutlined } from "@/components/shared/icons";
import { ArticleCanvas } from "./creation/ArticleCanvas";
import { CreationPublishActions } from "./creation/CreationPublishActions";
import { useRemoveAi } from "./useRemoveAi";
import { RemoveAiDialog } from "./RemoveAiDialog";
import { TOOLBAR } from "./model";
import { useArticleWorkspace } from "./workspace-context";
import { useEffect, useState } from "react";
import { ArticleCompositionPanel } from "./ArticleCompositionPanel";
import { useEditorialRewrite } from "./useEditorialRewrite";
import { EditorialRewriteDialog } from "./EditorialRewriteDialog";
export function ArticleEditor() {
  const {
    removeAiText,
    adoptRemoveAi,
    contentType,
    effective,
    coverTpl,
    setStickerPreviewIdx,
    setStickerPreviewOpen,
    setPreviewOpen,
    saveEdit,
    addBlock,
    blocks, generating, renderingCover, pushLoading,
    insertCompositionImages, moveCompositionImage, captionCompositionImage, coverCompositionImage, removeBlock,
    messageApi,
    compositionDocumentId,
    rewriteBlocks, adoptEditorialRewrite,
  } = useArticleWorkspace();
  const [compositionOpen, setCompositionOpen] = useState(false);
  useEffect(() => { setCompositionOpen(false); }, [compositionDocumentId]);
  const locateBlock = (id: string) => {
    setCompositionOpen(false);
    window.setTimeout(() => {
      const target = [...document.querySelectorAll<HTMLElement>('.creation-article-editor .article-paper [data-article-block-id]')]
        .find(element => element.dataset.articleBlockId === id);
      if (target) { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); target.focus({ preventScroll: true }); }
      else messageApi.info('当前排版将这段内容合并到封面，请在文章顶部查看。');
    }, 120);
  };
  const removeAi = useRemoveAi(removeAiText, adoptRemoveAi);
  const rewrite = useEditorialRewrite({ blocks: rewriteBlocks, documentId: compositionDocumentId, onAdopt: adoptEditorialRewrite });
  return (
    <section className="creation-article-editor">
      <Card
        title={
          <Space>
            {contentType === "article" ? "文章编辑器" : "贴图编辑器"}
            {contentType === "article" && (
              <Tag color="blue">已选：{effective.name}</Tag>
            )}
            {contentType === "sticker" && (
              <Tag color="purple">首图：{coverTpl.name}</Tag>
            )}
          </Space>
        }
        extra={
          <Space>
            <Button
              icon={<EyeOutlined />}
              onClick={() => {
                saveEdit();
                if (contentType === "sticker") {
                  setStickerPreviewIdx(0);
                  setStickerPreviewOpen(true);
                } else {
                  setPreviewOpen(true);
                }
              }}
            >
              手机预览
            </Button>
            <CreationPublishActions />
          </Space>
        }
      >
        <>
          <div className="creation-editor-toolbar">
            <p>点击内容直接编辑，按需插入新的模块。</p>
            <Space>
              {contentType === 'article' && <Button
                disabled={!blocks.length || generating || renderingCover || pushLoading}
                onClick={() => { saveEdit(); setCompositionOpen(true); }}
              >图文编排</Button>}
              <Button
                disabled={!removeAiText.trim() || generating || renderingCover || pushLoading}
                onClick={() => { saveEdit(); void rewrite.show(); }}
              >
                去 AI / 降低 AI 痕迹
              </Button>
              <Dropdown
                menu={{
                  items: (contentType === "sticker"
                    ? TOOLBAR.filter(
                        (item) => item.type === "p" || item.type === "image",
                      )
                    : TOOLBAR
                  ).map((item) => ({ key: item.type, label: item.label })),
                  onClick: ({ key }) => {
                    const item = TOOLBAR.find((item) => item.type === key);
                    if (item) addBlock(item.type, item.sample, item.items);
                  },
                }}
              >
                <Button>添加模块</Button>
              </Dropdown>
            </Space>
          </div>
          <ArticleCanvas />
        </>
      </Card>
      <RemoveAiDialog flow={removeAi} />
      <EditorialRewriteDialog flow={rewrite} onOpenQiling={() => { void rewrite.close(); void removeAi.show(); }} />
      <ArticleCompositionPanel key={compositionDocumentId} open={compositionOpen && contentType === 'article'} onClose={() => setCompositionOpen(false)}
        blocks={blocks} busy={generating || renderingCover || pushLoading} onInsert={insertCompositionImages}
        onMove={moveCompositionImage} onCaption={captionCompositionImage} onRemove={removeBlock}
        onCover={coverCompositionImage} onLocate={locateBlock} />
    </section>
  );
}
