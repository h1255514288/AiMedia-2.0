import type { TemplateDesign } from "@/data/articleTemplates";

export const TEMPLATE_LAYOUT_LABELS: Record<TemplateDesign["layout"], string> = {
  flow: "连续正文",
  cards: "分组卡片",
  steps: "步骤清单",
  journal: "杂志长文",
  banner: "横幅开篇",
  timeline: "时间线",
  faq: "问答结构",
  toc: "目录导航",
};

export type TemplateLayoutFilter = "all" | TemplateDesign["layout"];

type SearchableTemplate = Pick<
  TemplateDesign,
  "name" | "desc" | "category" | "layout"
> & { tags?: readonly string[] };

export interface TemplateQuery {
  query?: string;
  layout?: TemplateLayoutFilter;
}

/** 多个关键词取交集，名称、描述、分类及标签均可命中。 */
export function filterArticleTemplates<T extends SearchableTemplate>(
  templates: readonly T[],
  { query = "", layout = "all" }: TemplateQuery = {},
  layoutOf: (template: T) => TemplateDesign["layout"] = (template) =>
    template.layout,
): T[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return templates.filter((template) => {
    const resolvedLayout = layoutOf(template);
    if (layout !== "all" && resolvedLayout !== layout) return false;
    const text = [
      template.name,
      template.desc,
      template.category,
      TEMPLATE_LAYOUT_LABELS[resolvedLayout],
      ...(template.tags || []),
    ].join(" ").toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
