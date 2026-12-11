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
assert.deepEqual(research.normalizeResearchDraft({topic:'旧任务',ownMaterial:'旧资料'}).sectionPlans,{},'Old saved drafts stay compatible without section plans');
assert.deepEqual(research.normalizeResearchDraft({sectionPlans:[]}).sectionPlans,{});
assert.deepEqual(research.normalizeResearchDraft({sectionPlans:{tutorial:[],news:null,case:{context:42},unknown:{unexpected:{material:'ignore'}}}}).sectionPlans,{});
let localModelCalls=0;const originalFetch=global.fetch;
global.fetch=()=>{localModelCalls++;throw Error('Planning must not make network or model calls');};
try{
 for(const blueprint of research.ARTICLE_BLUEPRINTS){
  const sections=research.blueprintSections(blueprint.id);assert.equal(sections.length,blueprint.sections.length);assert.equal(new Set(sections.map(s=>s.id)).size,sections.length);
  const plans=Object.fromEntries(sections.map((section,index)=>[section.id,{question:`读者任务${index}:`+'问'.repeat(research.SECTION_PLAN_LIMITS.question-9)+`尾${index}`,material:`自有记录${index}；原始文档日期2026-12-11；待核对。`,imageTask:`配图任务${index}:`+'图'.repeat(research.SECTION_PLAN_LIMITS.imageTask-9)+`尾${index}`} ]));
  const otherType=research.ARTICLE_BLUEPRINTS.find(type=>type.id!==blueprint.id),otherId=research.blueprintSections(otherType.id)[0].id;
  const input={...research.emptyResearchDraft(),topic:'按章节准备内容',blueprintId:blueprint.id,sectionPlans:{[blueprint.id]:plans,[otherType.id]:{[otherId]:{question:'另一类型问题勿带入',material:'另一类型事实勿带入',imageTask:'另一类型配图勿带入'}}},references:[{id:'ref',platform:'微信公众号',title:'对标',text:'原文独特说法请勿带入',observation:'876543阅读不可作为事实',functionNotes:'先给背景，再给完成清单。'}]};
  const normalizedPlan=research.normalizeResearchDraft(input);
  const handed=research.buildCreationHandoff(input);
  assert(handed.content.includes('自有记录0'));assert(handed.content.includes('待核对'));assert(!handed.content.includes('读者任务')&&!handed.content.includes('配图任务'),'Tasks must stay requirements, not become source facts');
  assert(handed.writingProfile.requirements.length<=2000);
  for(const section of sections){const plan=normalizedPlan.sectionPlans[blueprint.id][section.id];assert(handed.writingProfile.requirements.includes(plan.question),'No entered chapter question is silently truncated');assert(handed.writingProfile.requirements.includes(plan.imageTask),'No entered image task is silently truncated');assert(handed.content.includes(plan.material));}
  const [,message]=articleMessages({writingBrief:handed.writingProfile,writingReference:handed.writingReference},handed.content);
  assert(!message.content.includes('另一类型')&&!message.content.includes('876543')&&!message.content.includes('原文独特说法'));
  assert(message.content.includes('先给背景'));
 }
 assert.equal(localModelCalls,0,'Local chapter planning and handoff add no model calls');
}finally{global.fetch=originalFetch;}
const boundedPlans=research.normalizeResearchDraft({sectionPlans:{tutorial:{goal:{question:'q\0'.repeat(500),material:'m'.repeat(5000),imageTask:'i'.repeat(500)},notAStableSection:{material:'ignored'},steps:null},news:{facts:{question:42,material:{unexpected:true},imageTask:['not','text']}}}});
assert.equal(boundedPlans.sectionPlans.tutorial.goal.question.length,research.SECTION_PLAN_LIMITS.question);assert(!boundedPlans.sectionPlans.tutorial.goal.question.includes('\0'));assert.equal(boundedPlans.sectionPlans.tutorial.goal.material.length,research.SECTION_PLAN_LIMITS.material);assert.equal(boundedPlans.sectionPlans.tutorial.goal.imageTask.length,research.SECTION_PLAN_LIMITS.imageTask);assert(!boundedPlans.sectionPlans.tutorial.notAStableSection);assert.deepEqual(boundedPlans.sectionPlans.news.facts,research.emptySectionPlan());
const onlyTasks={...research.emptyResearchDraft(),topic:'任务',sectionPlans:{tutorial:{goal:{question:'读者要理解什么',material:'',imageTask:'画一个关系图'}}}};
assert.throws(()=>research.buildCreationHandoff(onlyTasks),/事实素材或章节资料/);
assert.throws(()=>research.buildCreationHandoff({...onlyTasks,sectionPlans:{news:{facts:{question:'',material:'其他类型的资料不能代替当前类型',imageTask:''}}}}),/事实素材或章节资料/);
assert.throws(()=>research.buildCreationHandoff({...onlyTasks,topic:'',sectionPlans:{tutorial:{goal:{question:'',material:'已有章节资料',imageTask:''}}}}),/问题/);
const storedByType={...research.emptyResearchDraft(),sectionPlans:{tutorial:{goal:{question:'教程问题',material:'教程资料',imageTask:'教程截图'}},news:{facts:{question:'事件问题',material:'事件资料',imageTask:'事件时间线'}}}};
const savedStorage=global.localStorage;let savedDraft=JSON.stringify(storedByType);
global.localStorage={getItem:key=>key===research.RESEARCH_DRAFT_KEY?savedDraft:null};
try{const first=research.loadResearchDraft();first.blueprintId='news';savedDraft=JSON.stringify(first);const restored=research.loadResearchDraft();assert.equal(restored.blueprintId,'news');assert.equal(restored.sectionPlans.tutorial.goal.material,'教程资料');assert.equal(restored.sectionPlans.news.facts.imageTask,'事件时间线');assert.deepEqual(restored.sectionPlans,storedByType.sectionPlans);}finally{if(savedStorage===undefined)delete global.localStorage;else global.localStorage=savedStorage;}
const material=load('../src/features/resource-library/materials/model.ts');
assert(!material.DEFAULT_OUTLINE_FRAMEWORK.includes('女性成长') && !material.DEFAULT_AI_SYSTEM.includes('严格遵循') && !material.DEFAULT_AI_USER.includes('六段式'));
assert(material.DEFAULT_AI_SYSTEM.includes('没有则为空') && material.DEFAULT_AI_SYSTEM.includes('待补资料'));
console.log('PASS: six article types and bounded per-type chapter plans reach actual prompts without extra model calls; section facts can replace global source; tasks/reference prose/metrics stay isolated; old drafts, switching and reload remain compatible. Offline only.');
