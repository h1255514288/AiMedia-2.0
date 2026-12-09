"use strict";
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const cache = new Map();
function load(relative) {
  const file = path.resolve(__dirname, relative);
  if (cache.has(file)) return cache.get(file).exports;
  const mod = new Module(file, module); mod.filename = file; cache.set(file, mod);
  mod.require = name => name.startsWith('.') ? load(path.relative(__dirname, path.resolve(path.dirname(file), name + '.ts'))) : require(name);
  mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, file);
  return mod.exports;
}
const research = load('../src/data/creationResearch.ts');
const { articleMessages } = require('../electron/article-text.cjs');
for (const blueprint of research.ARTICLE_BLUEPRINTS) {
  const task = research.buildCreationHandoff({ ...research.emptyResearchDraft(), blueprintId: blueprint.id, topic: '怎样完成有依据的教程？', ownMaterial: '已确认事实：产品版本12.9，操作记录见文档A。', references: [{ id: 'ref', platform: '微信公众号', title: '结构参考', text: '不得进入新稿素材的独有原句与9999阅读数', observation: '未核实指标', functionNotes: '先解释准备条件，再给完成检查。', capturedAt: '2026-12-09', url: 'https://example.invalid/article' }] });
  assert.equal(task.templateId, blueprint.template);
  assert(task.writingProfile.requirements.includes(blueprint.sections[0]));
  const [, user] = articleMessages({ writingBrief: task.writingProfile, writingReference: task.writingReference }, task.content);
  assert(user.content.includes('产品版本12.9'));
  assert(user.content.includes('先解释准备条件'));
  assert(!user.content.includes('独有原句') && !user.content.includes('9999') && !user.content.includes('未核实指标'), 'Reference text and performance notes must not silently become article evidence');
}
assert.throws(() => research.buildCreationHandoff({ ...research.emptyResearchDraft(), topic: '问题', references: [{ id:'r',text:'完整的参考文章',functionNotes:'结构' }] }), /事实素材/);
assert.throws(() => research.buildCreationHandoff({ ...research.emptyResearchDraft(), ownMaterial: '资料' }), /问题/);
const normalized = research.normalizeResearchDraft({ topic: 'a\0b', blueprintId:'unknown', references:[null, {id:'id',text:'x'.repeat(50000)}] });
assert.equal(normalized.topic,'ab'); assert.equal(normalized.blueprintId,'tutorial'); assert.equal(normalized.references.length,1); assert.equal(normalized.references[0].text.length,30000);
const analysis=research.inspectReference('# 标题\n\n## 步骤\n\n正文\n\n![说明](https://example.invalid/a.png)');
assert.equal(analysis.headings.length,2); assert.equal(analysis.images,1); assert.equal(analysis.paragraphs,4);
const naturalOff=research.buildCreationHandoff({...research.emptyResearchDraft(),topic:'任务',ownMaterial:'资料',naturalExpression:false});
assert(!naturalOff.writingProfile.requirements.includes('自然表达：'));
const material=load('../src/features/resource-library/materials/model.ts');
assert(!material.DEFAULT_OUTLINE_FRAMEWORK.includes('女性成长') && !material.DEFAULT_AI_SYSTEM.includes('严格遵循') && !material.DEFAULT_AI_USER.includes('六段式'));
assert(material.DEFAULT_AI_SYSTEM.includes('没有则为空') && material.DEFAULT_AI_SYSTEM.includes('待补资料'));
console.log('PASS: six article types reach actual prompts, structure/evidence separation, empty-evidence rejection, bounded reference persistence, observational parsing and source-based material planning. Offline only.');
