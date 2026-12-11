import { useState } from "react";
import { Button,Card,ColorPicker,Input,Space } from "@/components/shared/controls";
import { SettingOutlined } from "@/components/shared/icons";
import { TEMPLATE_CATEGORIES, type TemplateDesign } from "@/data/articleTemplates";
import { effectiveTemplate } from "@/data/themeOverrides";
import { ACCENT_PRESETS } from "../model";
import { useArticleWorkspace } from "../workspace-context";
import { ArticleTemplateOption } from "./ArticleTemplateOption";
import {
  filterArticleTemplates,
  TEMPLATE_LAYOUT_LABELS,
  type TemplateLayoutFilter,
} from "./template-query";
export function ArticleTemplateGallery() {
  const [query, setQuery] = useState("");
  const [layout, setLayout] = useState<TemplateLayoutFilter>("all");
  const {
    tplCat,
    setTplCat,
    visibleTemplates,
    currentAccent,
    setAccent,
    isCustom,
    resetAccent,
    effective,
    openGenerator,
    themeOverrides,
  } = useArticleWorkspace();
  const matches = filterArticleTemplates(
    visibleTemplates,
    { query, layout },
    (template) => effectiveTemplate(template, themeOverrides[template.id]).layout,
  );
  const hasFilters = query.length > 0 || layout !== "all" || tplCat !== "全部";
  const clearFilters = () => {
    setQuery("");
    setLayout("all");
    setTplCat("全部");
  };
  return (
    <Card
      className="template-library"
      title="排版模板"
      size="small"
      extra={
        <Button icon={<SettingOutlined />} onClick={openGenerator}>
          主题生成器
        </Button>
      }
    >
      <div className="template-library-filters">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="搜索排版模板"
          placeholder="搜索模板名称、用途或标签"
          allowClear
        />
        <label className="template-layout-filter">
          <span>版式骨架</span>
          <select
            aria-label="筛选模板版式骨架"
            value={layout}
            onChange={(event) => setLayout(event.target.value as TemplateLayoutFilter)}
          >
            <option value="all">全部骨架</option>
            {(Object.keys(TEMPLATE_LAYOUT_LABELS) as TemplateDesign["layout"][]).map((key) => (
              <option key={key} value={key}>{TEMPLATE_LAYOUT_LABELS[key]}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="tpl-cats" role="group" aria-label="模板分类">
        {TEMPLATE_CATEGORIES.map((c) => (
          <button
            type="button"
            key={c}
            className={`cat-chip ${tplCat === c ? "selected" : ""}`}
            aria-pressed={tplCat === c}
            onClick={() => setTplCat(c)}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="template-library-summary">
        <span role="status" aria-live="polite">找到 {matches.length} 套模板</span>
        {hasFilters && (
          <Button type="text" size="small" onClick={clearFilters}>
            清除筛选
          </Button>
        )}
      </div>
      <div className="tpl-list template-library-list" aria-label="排版模板列表">
        {matches.map((t) => (
          <ArticleTemplateOption key={t.id} template={t} />
        ))}
        {!matches.length && (
          <div className="template-library-empty">
            <strong>没有匹配的模板</strong>
            <p>试试其他关键词、分类或版式骨架。</p>
            <Button size="small" onClick={clearFilters}>清除筛选</Button>
          </div>
        )}
      </div>
      <div className="creation-template-controls">
        <div className="form-label">主题色（一键换色）</div>
        <Space wrap size={4}>
          {ACCENT_PRESETS.map((c) => (
            <button
              type="button"
              aria-label={`主题色 ${c}`}
              key={c}
              className="color-swatch"
              style={{
                background: c,
                outline: currentAccent === c ? "2px solid #2F54EB" : "none",
              }}
              onClick={() => setAccent(c)}
            />
          ))}
          <ColorPicker
            value={currentAccent}
            onChange={(c) => setAccent(c.toHexString())}
            size="small"
          />
          {isCustom && (
            <Button size="small" type="text" onClick={resetAccent}>
              重置
            </Button>
          )}
        </Space>
      </div>
      <div className="muted" style={{ fontSize: 12, marginTop: 10 }}>
        已应用：{effective.name} · {effective.desc}
      </div>
    </Card>
  );
}
