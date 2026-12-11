import { Button,Popconfirm } from "@/components/shared/controls";
import {
DeleteOutlined,
StarFilled,
StarOutlined,
} from "@/components/shared/icons";
import TplThumb from "@/components/TplThumb";
import type { TemplateDesign } from "@/data/articleTemplates";
import {
TPL_SAMPLE,
templateClasses,
} from "@/data/articleTemplates";
import { effectiveTemplate } from "@/data/themeOverrides";
import { templateVariables } from "@/utils/templatePresentation";
import { useArticleWorkspace } from "../workspace-context";
import { TEMPLATE_LAYOUT_LABELS } from "./template-query";
export function ArticleTemplateOption({
  template: t,
}: {
  template: TemplateDesign;
}) {
  const {
    tplCustom,
    themeOverrides,
    templateId,
    setTemplateId,
    setTplPreview,
    toggleFav,
    favorites,
    removeCustomTemplate,
  } = useArticleWorkspace();

  const tAccent = tplCustom[t.id] || t.accent;
  const tCustom = tAccent !== t.accent;
  const tEff = effectiveTemplate(t, themeOverrides[t.id]);
  const selected = t.id === templateId;
  const s = TPL_SAMPLE[t.id] || TPL_SAMPLE.t1;
  const tStyle = templateVariables(tEff, tAccent, themeOverrides[t.id]);
  return (
    <div className={`template-library-card ${selected ? "is-selected" : ""}`}>
      <div className="template-preview-shell">
      <div
        className={`tpl-preview-frame ${selected ? "selected" : ""}`}
        aria-hidden="true"
      >
        <TplThumb className={templateClasses(tEff, tCustom)} style={tStyle}>
          {tEff.layout === "banner" ? (
            <div className="layout-banner">
              <h1 className="ae-title">{s.title}</h1>
              <div className="ae-subtitle">{s.sub}</div>
            </div>
          ) : (
            <>
              <h1 className="ae-title">{s.title}</h1>
              <div className="ae-subtitle">{s.sub}</div>
            </>
          )}
          {tEff.layout === "toc" && (
            <div className="layout-toc">
              <div className="toc-title">📑 本文目录</div>
              <div className="toc-item">
                <span className="toc-num">1</span>
                <span>{s.h2}</span>
              </div>
              <div className="toc-item">
                <span className="toc-num">2</span>
                <span>第二个小标题</span>
              </div>
            </div>
          )}
          {tEff.layout === "cards" ||
          tEff.layout === "faq" ||
          tEff.layout === "timeline" ? (
            <div
              className={
                tEff.layout === "faq"
                  ? "layout-faq"
                  : tEff.layout === "timeline"
                    ? "layout-timeline"
                    : "layout-card"
              }
            >
              <div className="ae-h2">{s.h2}</div>
              <p className="ae-p">{s.p}</p>
              <div className="ae-quote">{s.quote}</div>
              <div className="ae-card">{s.card}</div>
            </div>
          ) : (
            <>
              <div className="ae-h2">{s.h2}</div>
              <p className="ae-p">{s.p}</p>
              <div className="ae-quote">{s.quote}</div>
              <div className="ae-card">{s.card}</div>
            </>
          )}
          <ul className="ae-list">
            {s.list.map((li, liIdx) => (
              <li key={liIdx}>{li}</li>
            ))}
          </ul>
          <div className="ae-tip">
            <span className="ae-tip-mark">提示</span>
            <span>{s.tip}</span>
          </div>
          <div className="ae-divider" />
          <div className="ae-cta">点赞 · 在看 · 关注不迷路</div>
        </TplThumb>
      </div>
        <button
          type="button"
          className="template-select-control"
          aria-label={`选择模板 ${t.name}`}
          aria-pressed={selected}
          onClick={() => setTemplateId(t.id)}
        />
        <button
          type="button"
          className="tpl-fav"
          aria-label={
            favorites.includes(t.id) ? `取消收藏 ${t.name}` : `收藏 ${t.name}`
          }
          aria-pressed={favorites.includes(t.id)}
          onClick={(e) => {
            e.stopPropagation();
            toggleFav(t.id);
          }}
        >
          {favorites.includes(t.id) ? (
            <StarFilled style={{ color: "#f5a623" }} />
          ) : (
            <StarOutlined />
          )}
        </button>
        {t.id.startsWith("custom-") && (
          <Popconfirm
            title="删除该自定义模板？"
            onConfirm={(e) => {
              e?.stopPropagation();
              removeCustomTemplate(t.id);
            }}
            onCancel={(e) => e?.stopPropagation()}
          >
            <button
              type="button"
              className="tpl-del"
              aria-label={`删除模板 ${t.name}`}
              onClick={(e) => e.stopPropagation()}
            >
              <DeleteOutlined />
            </button>
          </Popconfirm>
        )}
      </div>
      <div className="tpl-meta">
        <div className="template-card-heading">
          <strong title={t.name}>{t.name}</strong>
          <Button
            type="text"
            size="small"
            aria-label={`预览模板 ${t.name}`}
            onClick={() => setTplPreview(t)}
          >
            预览
          </Button>
        </div>
        <p className="template-card-description" title={t.desc}>{t.desc}</p>
        <div className="template-card-details">
          <span>{TEMPLATE_LAYOUT_LABELS[tEff.layout]}</span>
          <span className={selected ? "template-selected-label" : "muted"}>
            {selected ? "已选用" : t.category}
          </span>
        </div>
      </div>
    </div>
  );
}
