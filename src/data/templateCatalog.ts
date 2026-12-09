import { ARTICLE_TEMPLATES, type TemplateDesign } from './articleTemplates';
import {
  effectiveTemplate,
  loadCustomTemplates,
  loadThemeOverrides,
  type CustomTemplate,
  type ThemeOverrides,
} from './themeOverrides';

/** Read on demand so a task sees templates edited in the creation studio. */
export function allArticleTemplates(
  customTemplates: readonly CustomTemplate[] = loadCustomTemplates(),
): CustomTemplate[] {
  return [...ARTICLE_TEMPLATES, ...(Array.isArray(customTemplates) ? customTemplates : [])];
}

function loadCustomAccents(): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem('wangaohui:tplCustom') || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

interface TemplateCatalogSettings {
  templates?: readonly CustomTemplate[];
  themeOverrides?: Readonly<Record<string, ThemeOverrides>>;
  customAccents?: Readonly<Record<string, string>>;
}

/** Missing fixed templates are configuration errors, never a fallback to t1. */
export function resolveArticleTemplate(
  templateId: string,
  taskAccent?: string,
  settings: TemplateCatalogSettings = {},
): { template: TemplateDesign; overrides: ThemeOverrides; accent: string } {
  const templates = settings.templates ?? allArticleTemplates();
  const template = templates.find((item) => item.id === templateId);
  if (!template) {
    throw Object.assign(
      new Error(`排版模板已删除或不可用（${templateId || '未选择'}），请重新选择固定排版模板`),
      { code: 'TEMPLATE_UNAVAILABLE', retryable: false },
    );
  }
  const themes = settings.themeOverrides ?? loadThemeOverrides();
  const accents = settings.customAccents ?? loadCustomAccents();
  const overrides = { ...template.overrides, ...themes[template.id] };
  return {
    template: effectiveTemplate(template, overrides),
    overrides,
    accent: taskAccent || accents[template.id] || template.accent,
  };
}
