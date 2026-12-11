const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');
const assert = require('node:assert/strict');

function loadTypescript(filename) {
  const compiled = ts.transpileModule(fs.readFileSync(path.resolve(filename), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const module = { exports: {} };
  vm.runInNewContext(compiled.outputText, { module, exports: module.exports, Date, Set, console }, { filename });
  return module.exports;
}

const { reviewArticle, buildEditorialWorkflow, EDITORIAL_STEPS } = loadTypescript('src/data/editorialWorkflow.ts');
const { ARTICLE_TEMPLATES, TPL_SAMPLE, templateTypography } = loadTypescript('src/data/articleTemplates.ts');
let assertions = 0;
function check(name, run) { run(); assertions++; console.log('PASS:', name); }
const paragraph = '整理素材时先核对来源与讨论范围，再分别说明已知事实和需要判断的问题。阅读正文后应能够找到依据、适用条件与后续行动。';
const base = {
  blocks: [{ id: 'title', type: 'title', text: '怎样写出有依据的文章' },
    { id: 'body', type: 'p', text: paragraph.repeat(4) },
    { id: 'image', type: 'image', src: 'local-image.png', cover: true }],
  accountConfigured: true, layout: { mode: 'fixed', templateId: 't35' }, platform: 'toutiao',
};
const issueIds = (result) => Array.from(result.issues, (issue) => issue.id);

check('Empty drafts identify missing title/body as blockers', () => {
  const result = reviewArticle({ blocks: [], accountConfigured: false });
  assert.equal(result.ready, false);
  assert(issueIds(result).includes('missing-title'));
  assert(issueIds(result).includes('missing-body'));
  assert.equal(result.actions[0].priority, 10);
});
check('Readable draft computes body and image metrics without network calls', () => {
  const result = reviewArticle(base);
  assert.equal(result.ready, true);
  assert(result.metrics.bodyCharacters >= 200);
  assert.equal(result.metrics.images, 1);
  assert.equal(result.metrics.hasCover, true);
  assert.equal(result.issues.length, 0);
});
check('Title length counts Unicode characters and remains a recommendation', () => {
  const result = reviewArticle({ ...base, blocks: [{ type: 'title', text: '题'.repeat(30) + '😀' }, ...base.blocks.slice(1)] });
  assert.equal(result.metrics.titleCharacters, 31);
  assert(issueIds(result).includes('long-title'));
  assert.equal(result.ready, true);
});
check('Repeated paragraphs are matched after punctuation and whitespace normalization', () => {
  const result = reviewArticle({ ...base, blocks: [...base.blocks,
    { id: 'dup1', type: 'p', text: paragraph }, { id: 'dup2', type: 'p', text: paragraph.replaceAll('，', ' ') }] });
  assert.equal(result.metrics.duplicateParagraphs, 1);
  const issue = result.issues.find((item) => item.id === 'duplicate-paragraphs');
  assert.equal(issue.blockIds[0], 'dup2');
});
check('Official WeChat title rule is separate from a local reading suggestion', () => {
  const blocks = [{ type: 'title', text: '题'.repeat(65) }, ...base.blocks.slice(1)];
  assert(issueIds(reviewArticle({ ...base, blocks, platform: 'wechat' })).includes('wechat-title-limit'));
  assert.equal(reviewArticle({ ...base, blocks, platform: 'wechat' }).ready, false);
  assert(!issueIds(reviewArticle({ ...base, blocks, platform: 'toutiao' })).includes('wechat-title-limit'));
});
check('Very long paragraphs are reported independently of total length', () => {
  const result = reviewArticle({ ...base, blocks: [...base.blocks, { id: 'long', type: 'p', text: '文'.repeat(301) }] });
  assert(result.issues.find((issue) => issue.id === 'long-paragraphs').blockIds.includes('long'));
});
check('Placeholder and unfinished Markdown are flagged without treating a valid link as broken', () => {
  const result = reviewArticle({ ...base, blocks: [...base.blocks,
    { id: 'unfinished', type: 'p', text: '**未结束；[资料](https://example.com' },
    { id: 'placeholder', type: 'p', text: 'TODO：待补充案例 {{source}}' }] });
  assert(issueIds(result).includes('unfinished-markdown'));
  assert(issueIds(result).includes('placeholders'));
  assert(!issueIds(reviewArticle({ ...base, blocks: [...base.blocks, { type: 'p', text: '**重点** [来源](https://example.com)' }] })).includes('unfinished-markdown'));
});
check('Factual wording without source produces a manual verification suggestion', () => {
  const result = reviewArticle({ ...base, blocks: [...base.blocks, { type: 'p', text: '报告显示，增长达到25%。' }] });
  assert(issueIds(result).includes('missing-sources'));
  assert(result.issues.find((issue) => issue.id === 'missing-sources').detail.includes('不能判断真伪'));
});
check('A supplied source link produces a reminder instead of claiming fact verification', () => {
  const result = reviewArticle({ ...base, sourceUrls: ['https://example.com/report'], blocks: [...base.blocks, { type: 'p', text: '报告显示增长25%。' }] });
  assert.equal(result.metrics.sourceLinks, 1);
  assert(!issueIds(result).includes('missing-sources'));
  assert(issueIds(result).includes('verify-sources'));
});
check('Explicit cover URL is recognized and unknown account status is a reminder', () => {
  const result = reviewArticle({ blocks: base.blocks.slice(0, 2), coverImageUrl: 'cover.png' });
  assert.equal(result.metrics.hasCover, true);
  assert(!issueIds(result).includes('missing-cover'));
  assert(issueIds(result).includes('check-account'));
  assert(issueIds(result).includes('missing-images'));
});
check('Known missing account, missing fixed template and incomplete brief are actionable', () => {
  const result = reviewArticle({ ...base, accountConfigured: false, layout: { mode: 'fixed' }, profile: {} });
  assert(issueIds(result).includes('missing-account'));
  assert(issueIds(result).includes('missing-layout'));
  assert(issueIds(result).includes('incomplete-profile'));
});
check('Schedule checks use supplied time and reject invalid or expired dates', () => {
  assert(issueIds(reviewArticle({ ...base, scheduledAt: 'not-a-time' })).includes('invalid-schedule'));
  assert(issueIds(reviewArticle({ ...base, scheduledAt: '2026-12-08T09:00:00+08:00', now: '2026-12-09T09:00:00+08:00' })).includes('past-schedule'));
  assert(!issueIds(reviewArticle({ ...base, scheduledAt: '2026-12-08T09:00:00+08:00' })).includes('past-schedule'));
});
check('Actions are sorted by ascending priority', () => {
  const result = reviewArticle({ blocks: [{ type: 'p', text: 'TODO ' + '文'.repeat(301) }], accountConfigured: false });
  assert(result.actions.every((item, index) => index === 0 || result.actions[index - 1].priority <= item.priority));
});
check('Six workflow stages begin with source material and progress into writing', () => {
  assert.equal(EDITORIAL_STEPS.length, 6);
  const empty = buildEditorialWorkflow({ blocks: [] });
  assert.equal(empty.steps[0].status, 'current');
  assert.equal(empty.nextAction.step, 'source');
  const sourced = buildEditorialWorkflow({ blocks: [], sourceText: '已收集原始资料' });
  assert.equal(sourced.steps[0].status, 'complete');
  assert.equal(sourced.nextAction.step, 'write');
});
check('Existing articles need review before distribution; recommendations never publish', () => {
  const result = buildEditorialWorkflow(base);
  assert.equal(result.steps.find((step) => step.id === 'review').status, 'current');
  assert.equal(result.nextAction.step, 'review');
  const reviewed = buildEditorialWorkflow({ ...base, reviewed: true });
  assert.equal(reviewed.nextAction.step, 'publish');
  assert.equal(reviewed.nextAction.id, 'prepare-publish');
});
check('Pure-text works can explicitly acknowledge images; completed works have no automatic next action', () => {
  const pure = buildEditorialWorkflow({ ...base, blocks: base.blocks.slice(0, 2), coverImageUrl: 'cover.png', imagesReviewed: true, reviewed: true });
  assert.equal(pure.steps.find((step) => step.id === 'images').status, 'complete');
  const complete = buildEditorialWorkflow({ ...base, reviewed: true, published: true });
  assert.equal(complete.progress, 6);
  assert.equal(complete.nextAction, undefined);
});
check('Review is deterministic and does not mutate block content', () => {
  const before = JSON.stringify(base);
  assert.equal(JSON.stringify(reviewArticle(base)), JSON.stringify(reviewArticle(base)));
  assert.equal(JSON.stringify(base), before);
});
check('36 unique templates retain old IDs and eight platform-aware original samples', () => {
  assert.equal(ARTICLE_TEMPLATES.length, 36);
  assert.equal(new Set(ARTICLE_TEMPLATES.map((template) => template.id)).size, 36);
  for (let index = 1; index <= 36; index++) assert(ARTICLE_TEMPLATES.some((template) => template.id === 't' + index));
  const additions = ARTICLE_TEMPLATES.slice(28);
  assert(new Set(additions.map((template) => template.layout)).size >= 6);
  for (const template of additions) {
    assert(TPL_SAMPLE[template.id]?.p);
    assert(template.platforms.length > 0);
    assert(template.source.url.startsWith('https://'));
    const typography = templateTypography(template);
    assert(typography.fontSize >= 15 && typography.fontSize <= 18);
    assert(typography.lineHeight >= 1.8 && typography.lineHeight <= 2.2);
  }
  assert.deepEqual(Array.from(ARTICLE_TEMPLATES.find((template) => template.id === 't35').platforms), ['toutiao']);
});
console.log(`PASS: editorial workflow and layout checks (${assertions} groups; no external services)`);
