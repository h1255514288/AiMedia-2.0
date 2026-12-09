import type { CSSProperties } from 'react';
import { templatePaperBg, templateTypography, type TemplateDesign } from '../data/articleTemplates';
import type { ThemeOverrides } from '../data/themeOverrides';

/** Typography defaults must be the same in thumbnails, editable canvas and export. */
export function templateVariables(template: TemplateDesign, accent: string, overrides: ThemeOverrides = {}): CSSProperties {
  const defaults = templateTypography(template);
  return {
    '--tpl-accent': accent,
    '--tpl-custom-bg': templatePaperBg(template),
    '--tpl-font-size': `${overrides.fontSize ?? defaults.fontSize}px`,
    '--tpl-line-height': `${overrides.lineHeight ?? defaults.lineHeight}`,
    '--tpl-letter-spacing': `${overrides.letterSpacing ?? defaults.letterSpacing}em`,
    '--tpl-indent': overrides.indent ? '2em' : '0em',
    '--tpl-body-color': overrides.bodyColor || (template.paper === 'dark' ? '#c9d2df' : '#333a48'),
    '--tpl-quote-color': overrides.bodyColor || undefined,
    '--tpl-title-color': overrides.titleColor || (template.paper === 'dark' ? '#ffffff' : accent !== template.accent ? accent : '#1f2430'),
  } as CSSProperties;
}
