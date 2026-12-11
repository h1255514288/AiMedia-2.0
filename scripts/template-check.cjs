"use strict";

// Exercise the real data, search, preview variables and HTML exporter without
// Electron, a browser, a model request or any additional test dependencies.
const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const moduleCache = new Map();

function loadTs(file) {
  const filename = path.resolve(root, file);
  if (moduleCache.has(filename)) return moduleCache.get(filename).exports;
  const compiled = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    fileName: filename,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const errors = (compiled.diagnostics || []).filter(
    (item) => item.category === ts.DiagnosticCategory.Error,
  );
  assert.equal(errors.length, 0, `Cannot transpile ${file}`);
  const loaded = { exports: {} };
  moduleCache.set(filename, loaded);
  const localRequire = (specifier) => {
    if (!specifier.startsWith(".") && !specifier.startsWith("@/")) {
      throw Error(`Unexpected runtime dependency in offline template check: ${specifier}`);
    }
    const target = specifier.startsWith("@/")
      ? path.join(root, "src", specifier.slice(2))
      : path.resolve(path.dirname(filename), specifier);
    const resolved = [target, `${target}.ts`, path.join(target, "index.ts")].find(
      (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
    );
    assert(resolved, `Cannot resolve ${specifier} from ${file}`);
    return loadTs(resolved);
  };
  new Function("require", "module", "exports", compiled.outputText)(
    localRequire, loaded, loaded.exports,
  );
  return loaded.exports;
}

const {
  ARTICLE_TEMPLATES: templates,
  TEMPLATE_CATEGORIES: categories,
  TPL_SAMPLE: samples,
  templatePaperBg,
  templateTypography,
} = loadTs("src/data/articleTemplates.ts");
const { buildInlineHtml, journalDropCapIndex } = loadTs("src/utils/articleHtml.ts");
const { templateVariables } = loadTs("src/utils/templatePresentation.ts");
const { effectiveTemplate } = loadTs("src/data/themeOverrides.ts");
const { allArticleTemplates, resolveArticleTemplate } = loadTs("src/data/templateCatalog.ts");
const { filterArticleTemplates, TEMPLATE_LAYOUT_LABELS } = loadTs(
  "src/features/article-studio/creation/template-query.ts",
);
const { renderInlineText } = loadTs("src/utils/inlineText.ts");
const { articleBlocks } = require("../electron/article-text.cjs");

function visibleText(html) {
  return html.replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function paragraphStyle(html, marker) {
  const match = [...html.matchAll(/<p style="([^"]*)">([\s\S]*?)<\/p>/g)]
    .find((item) => visibleText(item[2]).includes(marker));
  assert(match, `Paragraph was dropped: ${marker}`);
  return match[1];
}

function assertPortable(html, label) {
  assert(!/\b(?:NaN|undefined|Infinity)\b/.test(html), `${label}: invalid rendered value`);
  assert(!/\b(?:var|color-mix)\s*\(/i.test(html), `${label}: unresolved CSS expression`);
  assert(!/\sclass\s*=/i.test(html), `${label}: exported HTML depends on CSS classes`);
  assert(!/<(?:script|iframe)\b/i.test(html), `${label}: executable raw HTML`);
}

assert(templates.length >= 36, "At least 36 built-in templates must remain available");
assert.equal(new Set(templates.map((template) => template.id)).size, templates.length,
  "Template IDs must be unique so selection and saved overrides remain stable");
const byId = new Map(templates.map((template) => [template.id, template]));
const layouts = ["flow", "cards", "steps", "journal", "banner", "timeline", "faq", "toc"];
assert.deepEqual([...new Set(templates.map((template) => template.layout))].sort(), layouts.slice().sort());
assert.deepEqual(Object.keys(TEMPLATE_LAYOUT_LABELS).sort(), layouts.slice().sort());
for (const category of ["科技", "财经", "教育", "品牌", "生活", "人物", "阅读", "活动"]) {
  assert(categories.includes(category), `New category cannot be selected: ${category}`);
  assert(templates.some((template) => template.category === category), `Empty category: ${category}`);
}
for (let number = 1; number <= 12; number++) {
  const template = byId.get(`t${number}`);
  assert(template, `Existing saved template t${number} no longer resolves`);
  assert.deepEqual(templateTypography(template), {
    fontSize: 15, lineHeight: number === 3 ? 2.05 : 1.9, letterSpacing: 0,
  }, `Legacy typography changed for ${template.id}`);
}

const structuralKey = (template) => [
  template.layout, template.title, template.h2, template.quote, template.card,
  template.divider, template.ctaStyle, template.list,
].join("/");
const oldStructures = new Set(templates.filter((template) => /^t(?:[1-9]|1[0-2])$/.test(template.id)).map(structuralKey));
const newStructures = new Set();
for (let number = 13; number <= 36; number++) {
  const template = byId.get(`t${number}`);
  assert(template, `Missing new template t${number}`);
  const sample = samples[template.id];
  assert(sample && sample !== samples.t1, `${template.id} falls back to the unrelated t1 sample`);
  for (const key of ["title", "sub", "h2", "p", "quote", "card", "tip"]) {
    assert(typeof sample[key] === "string" && sample[key].trim(), `${template.id} has no useful ${key} sample`);
  }
  assert(Array.isArray(sample.list) && sample.list.length >= 2 && sample.list.every((item) => typeof item === "string" && item.trim()),
    `${template.id} has no usable list example`);
  const structure = structuralKey(template);
  assert(!oldStructures.has(structure), `${template.id} only recolors an old template`);
  assert(!newStructures.has(structure), `${template.id} repeats another new template's component combination`);
  newStructures.add(structure);
}

let exportCount = 0;
for (const template of templates) {
  const sample = samples[template.id];
  assert(sample, `${template.id} has no preview content`);
  const blocks = [
    { type: "title", text: sample.title },
    { type: "subtitle", text: sample.sub },
    { type: "h2", text: sample.h2 },
    { type: "p", text: sample.p },
    { type: "quote", text: sample.quote },
    { type: "card", text: sample.card },
    { type: "list", items: sample.list },
    { type: "h2", text: "第二节保留标记" },
    { type: "p", text: "第二段保留标记：内容顺序与正文不能因为切换模板而消失。" },
    { type: "tip", text: sample.tip },
    { type: "divider" },
    { type: "cta", text: "结尾行动保留标记" },
  ];
  const configurations = [
    { effective: template, accent: template.accent, overrides: {} },
    { effective: template, accent: "#0E7490", overrides: {
      fontSize: 18, lineHeight: 2.15, letterSpacing: 0, indent: true,
      bodyColor: "#123456", titleColor: "#654321",
    } },
    { effective: effectiveTemplate(template, { layout: "faq", list: "check", quote: "bubble" }),
      accent: "#7C3AED", overrides: { fontSize: 17, lineHeight: 1.8, letterSpacing: 0.06 } },
  ];
  for (const { effective, accent, overrides } of configurations) {
    const html = buildInlineHtml(blocks, effective, accent, overrides);
    const label = `${template.id}/${effective.layout}`;
    assertPortable(html, label);
    const text = visibleText(html);
    for (const value of [sample.title, sample.sub, sample.h2, sample.p, sample.quote,
      sample.card, ...sample.list, sample.tip, "第二节保留标记", "第二段保留标记", "结尾行动保留标记"]) {
      assert(text.includes(value), `${label}: lost article content ${value}`);
    }
    assert(/<h1\b/.test(html), `${label}: title has no heading`);
    assert.equal((html.match(/<li\b/g) || []).length, sample.list.length, `${label}: list items were lost`);
    assert(html.includes(`background:${templatePaperBg(effective)};`), `${label}: wrong paper background`);
    const style = paragraphStyle(html, "第二段保留标记");
    const defaults = templateTypography(effective);
    assert(style.includes(`font-size:${overrides.fontSize ?? defaults.fontSize}px;`), `${label}: body font override ignored`);
    assert(style.includes(`line-height:${overrides.lineHeight ?? defaults.lineHeight};`), `${label}: body leading override ignored`);
    assert(style.includes(`letter-spacing:${overrides.letterSpacing ?? defaults.letterSpacing}em;`), `${label}: zero/explicit tracking ignored`);
    if (overrides.indent) assert(style.includes("text-indent:2em;"), `${label}: paragraph indent ignored`);
    if (overrides.bodyColor) assert(style.includes(`color:${overrides.bodyColor};`), `${label}: body color ignored`);
    if (overrides.titleColor) assert(html.includes(`color:${overrides.titleColor};`), `${label}: title color ignored`);
    if (effective.layout === "journal") assert(style.includes("margin:0 0 18px;"), `${label}: journal paragraph spacing differs from the editor`);
    const preview = templateVariables(effective, accent, overrides);
    assert.equal(preview["--tpl-font-size"], `${overrides.fontSize ?? defaults.fontSize}px`);
    assert.equal(preview["--tpl-line-height"], `${overrides.lineHeight ?? defaults.lineHeight}`);
    assert.equal(preview["--tpl-letter-spacing"], `${overrides.letterSpacing ?? defaults.letterSpacing}em`);
    exportCount++;
  }
}

const ids = (items) => items.map((item) => item.id);
assert.deepEqual(ids(filterArticleTemplates(templates, { query: "科技快报" })), ["t13"]);
assert.deepEqual(ids(filterArticleTemplates(templates, { query: "经营复盘" })), ["t16"], "Description search does not work");
assert.deepEqual(ids(filterArticleTemplates(templates, { query: "新品动态" })), ["t13"], "Tag search does not work");
assert.deepEqual(ids(filterArticleTemplates(templates, { query: "  科技   版本  " })), ["t14"], "Keywords must intersect across metadata");
assert(ids(filterArticleTemplates(templates, { query: "faq" })).includes("t10"), "Search must be case-insensitive");
assert(filterArticleTemplates(templates, { query: "问答结构" }).every((item) => item.layout === "faq"));
assert(filterArticleTemplates(templates, { query: "问答结构" }).length > 0, "Layout labels must be searchable");
for (const layout of layouts) {
  const matches = filterArticleTemplates(templates, { layout });
  assert(matches.length && matches.every((item) => item.layout === layout), `Wrong layout filter: ${layout}`);
}
assert.deepEqual(filterArticleTemplates(templates, { query: "不存在的模板检索标记" }), []);
assert.deepEqual(filterArticleTemplates(templates, { query: "科技快报", layout: "journal" }), []);
const favorites = [byId.get("t27"), byId.get("t13")];
assert.deepEqual(ids(filterArticleTemplates(favorites)), ["t27", "t13"], "Favorite subset/order must be preserved");
assert.deepEqual(filterArticleTemplates(favorites, { query: "教育" }), [], "Search must not leak templates outside the supplied subset");
assert.deepEqual(filterArticleTemplates([], { query: "科技" }), []);
assert.deepEqual(ids(filterArticleTemplates(favorites, { query: "杂志长文", layout: "journal" },
  (template) => template.id === "t13" ? "journal" : template.layout)), ["t13"],
  "Search/filter must use saved layout overrides");

// The scheduler must resolve the same custom theme as the creation studio;
// an absent/deleted template must fail before any generation work starts.
const customTemplate = {
  ...byId.get("t3"), id: "custom-offline", name: "离线自定义主题", category: "我的模板",
  accent: "#92400E", overrides: { fontSize: 17, letterSpacing: 0.03 },
};
const builtinCount = templates.length;
const catalog = allArticleTemplates([customTemplate]);
assert.equal(catalog.length, templates.length + 1);
assert.strictEqual(catalog.at(-1), customTemplate);
assert.equal(templates.length, builtinCount, "Building a custom catalog must not mutate the built-ins");
const catalogSettings = {
  templates: catalog,
  themeOverrides: { "custom-offline": { layout: "cards", fontSize: 19, lineHeight: 2.1, bodyColor: "#123456" } },
  customAccents: { "custom-offline": "#047857" },
};
const resolvedCustom = resolveArticleTemplate("custom-offline", undefined, catalogSettings);
assert.equal(resolvedCustom.template.id, "custom-offline");
assert.equal(resolvedCustom.template.layout, "cards");
assert.equal(resolvedCustom.overrides.fontSize, 19, "Saved theme settings must override embedded custom defaults");
assert.equal(resolvedCustom.overrides.letterSpacing, 0.03, "Custom defaults must survive partial saved settings");
assert.equal(resolvedCustom.accent, "#047857", "A saved local accent must override the template's base accent");
assert.equal(resolveArticleTemplate("custom-offline", "#7C3AED", catalogSettings).accent, "#7C3AED",
  "A task accent must take precedence over the local/template accent");
assert.equal(resolveArticleTemplate("custom-offline", "", { ...catalogSettings, customAccents: {} }).accent, "#92400E");
const customHtml = buildInlineHtml([{ type: "h2", text: "自定义小标题" }, { type: "p", text: "托管自定义正文" }],
  resolvedCustom.template, resolvedCustom.accent, resolvedCustom.overrides);
assertPortable(customHtml, "custom task catalog");
const customStyle = paragraphStyle(customHtml, "托管自定义正文");
for (const css of ["font-size:19px;", "line-height:2.1;", "letter-spacing:0.03em;", "color:#123456;"]) {
  assert(customStyle.includes(css), `Scheduler resolved custom settings were not rendered: ${css}`);
}
assert(customHtml.includes("#047857"), "Scheduler export lost the saved local accent");
for (const id of ["", "custom-deleted"]) {
  assert.throws(() => resolveArticleTemplate(id, undefined, catalogSettings),
    (error) => error.code === "TEMPLATE_UNAVAILABLE" && error.retryable === false && /重新选择/.test(error.message),
    "A missing fixed template must stop work instead of silently using t1");
}

const inline = renderInlineText('前文 **重点**、__强调__、*斜体*、`<b>代码</b>`、[资料](https://example.com/read?a=1&b=2)，后文仍在。');
assert(/<strong\b[^>]*>重点<\/strong>/.test(inline));
assert(/<strong\b[^>]*>强调<\/strong>/.test(inline));
assert(/<em\b[^>]*>斜体<\/em>/.test(inline));
assert(/<code\b[^>]*>&lt;b&gt;代码&lt;\/b&gt;<\/code>/.test(inline), "Code must remain opaque and escape HTML");
assert(inline.includes('href="https://example.com/read?a=1&amp;b=2"'));
assert.equal(visibleText(inline), "前文 重点、强调、斜体、<b>代码</b>、资料，后文仍在。", "Inline formatting lost surrounding text");
assert(renderInlineText("[邮件](mailto:editor@example.com)").includes('href="mailto:editor@example.com"'));
const raw = '<script>alert("原文")</script><img src=x onerror=alert(1)> & 尾文';
const escaped = renderInlineText(raw);
assert(!/<(?:script|img)\b/i.test(escaped), "Raw HTML must never create an element");
assert.equal(visibleText(escaped), raw, "Escaping must preserve the original text");
assert(!renderInlineText("`**不是粗体** [不是链接](https://example.com)`").includes("<strong"));
assert(!renderInlineText("`**不是粗体** [不是链接](https://example.com)`").includes("<a "));
for (const target of ["javascript:alert(1)", "data:text/html,test", "vbscript:msgbox(1)",
  "file:///C:/secret", "//example.com", "https://user:password@example.com/"]) {
  const input = `前文 [危险链接](${target}) 后文`;
  const result = renderInlineText(input);
  assert(!/<a\b/i.test(result), `Unsafe URL generated a link: ${target}`);
  assert.equal(visibleText(result), input, `Rejecting a URL must not discard its text: ${target}`);
}

// Run generated Markdown through the real local block parser and exporter;
// in particular, journal drop caps must not consume a Markdown delimiter.
const markdown = "# **正文标题**\n\n## 第一节\n\n**重点开头**与后续正文保持完整。\n\n> 引用中的 *斜体片段*。\n\n- 清单里的 `code`\n- [安全资料](https://example.com/reference)\n\n收尾段落保留 <script>原样文本</script>。";
const parsed = articleBlocks(markdown);
assert.deepEqual(parsed.map((block) => block.type), ["title", "h2", "p", "quote", "list", "p"]);
for (const template of templates) {
  const html = buildInlineHtml(parsed, template, template.accent);
  assertPortable(html, `${template.id}/Markdown`);
  for (const text of ["正文标题", "重点开头与后续正文保持完整。", "引用中的 斜体片段。", "清单里的 code", "安全资料", "收尾段落保留 <script>原样文本</script>。"]) {
    assert(visibleText(html).includes(text), `${template.id}: Markdown content was lost: ${text}`);
  }
  assert(/<strong\b/.test(html) && /<em\b/.test(html) && /<code\b/.test(html) && /<a\b/.test(html),
    `${template.id}: Markdown formatting was not exported`);
  exportCount++;
}

// Render the actual editor blocks without mounting an Electron window. Only the
// journal flow is exercised, so unrelated controls and cover editors stay inert.
const rendererFile = path.join(root, "src/features/article-studio/article-renderer.tsx");
const rendererCode = ts.transpileModule(fs.readFileSync(rendererFile, "utf8"), {
  fileName: rendererFile,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const rendererModule = { exports: {} };
new Function("require", "module", "exports", rendererCode)((specifier) => {
  if (specifier === "react" || specifier === "react/jsx-runtime") return require(specifier);
  if (specifier === "@/utils/articleHtml") return loadTs("src/utils/articleHtml.ts");
  if (specifier === "@/utils/inlineText") return loadTs("src/utils/inlineText.ts");
  return {};
}, rendererModule, rendererModule.exports);
const { renderToStaticMarkup } = require("react-dom/server");
const journal = templates.find((template) => template.layout === "journal");
for (const initial of ["首段正常文字。", "😀首段表情保持完整。", "**首段粗体**保留格式。", "[首段链接](https://example.com)", "`首段代码`", ""]) {
  const blocks = [
    { id: "title", type: "title", text: "杂志标题" },
    { id: "first", type: "p", text: initial },
    { id: "second", type: "p", text: "第二段也应保持正常字号和段间距。" },
  ];
  const expected = initial && !/^[`*_\[]/.test(initial) ? 1 : -1;
  assert.equal(journalDropCapIndex(blocks), expected);
  const editor = renderToStaticMarkup(rendererModule.exports.renderArticleBody(blocks, journal));
  const exported = buildInlineHtml(blocks, journal, journal.accent);
  assert.equal((editor.match(/ae-drop-cap/g) || []).length, expected < 0 ? 0 : 1,
    "Editor must drop only the eligible first paragraph, never a later paragraph");
  assert.equal((exported.match(/float:left;font-size:46px/g) || []).length, expected < 0 ? 0 : 1);
  for (const match of exported.matchAll(/<p style="([^"]*)">[\s\S]*?<\/p>/g)) {
    if (!match[1].includes("font-size:0;")) assert(match[1].includes("margin:0 0 18px;"));
  }
  assert(!exported.includes("\uFFFD"), "A surrogate pair must not be split by journal drop caps");
}
const multilineQuote = buildInlineHtml(articleBlocks("> 引用第一行\n> 引用第二行"), journal, journal.accent);
assert(multilineQuote.includes("引用第一行<br>引用第二行"), "Merged quote lines must keep their line break");
const darkGlass = buildInlineHtml([{ type: "card", text: "深色卡片正文" }],
  { ...journal, paper: "dark", card: "glass" }, journal.accent, { bodyColor: "#eeddcc" });
assert(darkGlass.includes("color:#eeddcc;"), "Dark glass cards must honor the saved text color");

console.log(`PASS: ${templates.length} templates, all 8 layouts, legacy defaults, complete samples, metadata/subset search, ${exportCount} real HTML exports with overrides and preview parity, scheduler custom themes/accent precedence/missing-template errors, safe inline Markdown and parser-to-export text preservation. Offline only.`);
