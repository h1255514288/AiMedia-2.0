import { normalizeWritingProfile, writingPreset, type WritingProfile } from './writingProfiles';

export const ARTICLE_BLUEPRINTS = [
  { id: 'tutorial', name: '实操教程', preset: 'tutorial', template: 't33', question: '读者要完成什么操作？', sections: ['目标与适用条件', '准备事项', '操作步骤与预期结果', '常见问题', '完成检查'], images: '真实操作截图、局部标注、流程示意', evidence: '操作说明、产品版本、可观察结果' },
  { id: 'news', name: '事件解读', preset: 'news', template: 't29', question: '发生了什么，对谁有什么影响？', sections: ['已知事实与来源时间', '必要背景', '影响与解释', '不确定性', '读者应关注什么'], images: '授权事件图片、来源明确的时间线', evidence: '原始公告、发布时间、具体数据出处' },
  { id: 'argument', name: '观点论证', preset: 'opinion', template: 't32', question: '本文提出什么判断，依据是什么？', sections: ['具体问题', '核心判断', '论据与解释', '反例及适用边界', '读者所得'], images: '解释性插画、概念关系图', evidence: '事实论据、推理过程、实际反例' },
  { id: 'comparison', name: '测评选型', preset: 'review', template: 't34', question: '谁在什么条件下选择哪一种方案？', sections: ['选择任务', '比较方法与条件', '同口径观察', '取舍与限制', '分场景建议'], images: '真实截图、同口径对比图、实拍', evidence: '版本、测试记录或资料来源，缺项写未知' },
  { id: 'case', name: '案例复盘', preset: 'case', template: 't36', question: '做了什么，结果如何，经验适用于哪里？', sections: ['背景与限制', '行动与选择', '结果及证据', '其他解释', '可迁移经验'], images: '过程记录、结果图、进展时间线', evidence: '真实过程、结果记录，区分相关性与因果' },
  { id: 'faq', name: '采访答疑', preset: 'tutorial', template: 't31', question: '读者最需要回答哪些问题？', sections: ['问题背景', '逐项直接回答', '原话或资料依据', '条件与未解决问题'], images: '授权人物图片、问题相关截图', evidence: '说话人、原话记录或明确的资料出处' },
] as const;
export type BlueprintId = typeof ARTICLE_BLUEPRINTS[number]['id'];
const SECTION_IDS: Record<BlueprintId, readonly string[]> = {
  tutorial: ['goal', 'preparation', 'steps', 'troubleshooting', 'completion'],
  news: ['facts', 'background', 'impact', 'uncertainty', 'attention'],
  argument: ['problem', 'judgment', 'evidence', 'boundaries', 'takeaway'],
  comparison: ['task', 'method', 'observations', 'tradeoffs', 'recommendations'],
  case: ['context', 'actions', 'results', 'alternatives', 'lessons'],
  faq: ['background', 'answers', 'sources', 'unresolved'],
};
export const SECTION_PLAN_LIMITS = { question: 120, material: 3000, imageTask: 160 } as const;
export interface ResearchSectionPlan { question: string; material: string; imageTask: string; }
export type ResearchSectionPlans = Partial<Record<BlueprintId, Record<string, ResearchSectionPlan>>>;
export function blueprintSections(id: BlueprintId) {
  const blueprint = ARTICLE_BLUEPRINTS.find(item => item.id === id) || ARTICLE_BLUEPRINTS[0];
  return blueprint.sections.map((title, index) => ({ id: SECTION_IDS[blueprint.id][index], title }));
}
export function emptySectionPlan(): ResearchSectionPlan { return { question: '', material: '', imageTask: '' }; }
export const RESEARCH_PLATFORMS = ['微信公众号', '头条号', '抖音', '百度 / 百家号', '哔哩哔哩', '小红书', 'GitHub / 开源', '其他'] as const;
export interface ReferenceCard {
  id: string; title: string; platform: string; url: string; text: string;
  observation: string; functionNotes: string; capturedAt: string;
}
export interface CreationResearchDraft {
  blueprintId: BlueprintId; topic: string; audience: string; ownMaterial: string;
  domain: string; naturalExpression: boolean; references: ReferenceCard[];
  sectionPlans?: ResearchSectionPlans;
}
export interface CreationHandoff {
  title: string; content: string; writingProfile: WritingProfile;
  writingReference: string; templateId: string;
}
export const RESEARCH_DRAFT_KEY = 'wangaohui:creation-research-v1';
export function emptyResearchDraft(): CreationResearchDraft {
  return { blueprintId: 'tutorial', topic: '', audience: '', domain: '', ownMaterial: '', naturalExpression: true, references: [], sectionPlans: {} };
}
export function normalizeResearchDraft(value: unknown): CreationResearchDraft {
  const d = value && typeof value === 'object' ? value as Partial<CreationResearchDraft> : {};
  const clean = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/\0/g, '').slice(0, max) : '';
  const blueprint = ARTICLE_BLUEPRINTS.find(item => item.id === d.blueprintId) || ARTICLE_BLUEPRINTS[0];
  const sectionPlans: ResearchSectionPlans = {};
  const planSource = d.sectionPlans && typeof d.sectionPlans === 'object' && !Array.isArray(d.sectionPlans) ? d.sectionPlans : {};
  for (const articleType of ARTICLE_BLUEPRINTS) {
    const plans = planSource[articleType.id];
    if (!plans || typeof plans !== 'object' || Array.isArray(plans)) continue;
    const normalized: Record<string, ResearchSectionPlan> = {};
    for (const section of blueprintSections(articleType.id)) {
      const plan = plans[section.id];
      if (!plan || typeof plan !== 'object' || Array.isArray(plan)) continue;
      normalized[section.id] = { question: clean(plan.question, SECTION_PLAN_LIMITS.question), material: clean(plan.material, SECTION_PLAN_LIMITS.material), imageTask: clean(plan.imageTask, SECTION_PLAN_LIMITS.imageTask) };
    }
    if (Object.keys(normalized).length) sectionPlans[articleType.id] = normalized;
  }
  return { blueprintId: blueprint.id, topic: clean(d.topic, 300), audience: clean(d.audience, 200), domain: clean(d.domain, 100), ownMaterial: clean(d.ownMaterial, 40000), naturalExpression: d.naturalExpression !== false,
    sectionPlans,
    references: Array.isArray(d.references) ? d.references.filter(item => item && typeof item.id === 'string').slice(0, 12).map(item => ({ id: clean(item.id, 100), title: clean(item.title, 300), platform: clean(item.platform, 50), url: clean(item.url, 2000), text: clean(item.text, 30000), observation: clean(item.observation, 1000), functionNotes: clean(item.functionNotes, 3000), capturedAt: clean(item.capturedAt, 50) })) : [] };
}
export function loadResearchDraft(): CreationResearchDraft {
  try { return normalizeResearchDraft(JSON.parse(localStorage.getItem(RESEARCH_DRAFT_KEY) || 'null')); } catch { return emptyResearchDraft(); }
}
export function inspectReference(text: string) {
  const paragraphs = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const headings = text.split(/\r?\n/).map(line => line.trim()).filter(line => /^(?:#{1,6}\s+|[一二三四五六七八九十]+[、.]|\d+[、.]\s*\D)/.test(line));
  const images = (text.match(/!\[[^\]]*\]\([^)]+\)/g) || []).length;
  return { characters: Array.from(text.replace(/\s/g, '')).length, paragraphs: paragraphs.length, headings: headings.slice(0, 30), images, longParagraphs: paragraphs.filter(p => p.length > 300).length };
}
export function buildCreationHandoff(input: CreationResearchDraft): CreationHandoff {
  const draft = normalizeResearchDraft(input);
  if (!draft.topic.trim()) throw Error('先写清本次要回答的问题。');
  const blueprint = ARTICLE_BLUEPRINTS.find(item => item.id === draft.blueprintId)!;
  const sections = blueprintSections(blueprint.id).map(section => ({ ...section, plan: draft.sectionPlans?.[blueprint.id]?.[section.id] || emptySectionPlan() }));
  const sectionMaterials = sections.filter(section => section.plan.material.trim()).map(section => `### ${section.title}\n${section.plan.material}`).join('\n\n');
  if (!draft.ownMaterial.trim() && !sectionMaterials) throw Error('请提供自己的事实素材或章节资料；参考文章只用于结构，不能自动代替事实依据。');
  const sectionTasks = sections.filter(section => section.plan.question.trim() || section.plan.imageTask.trim()).map(section => `${section.title}：${section.plan.question.trim() ? `读者问题：${section.plan.question}。` : ''}${section.plan.imageTask.trim() ? `配图任务：${section.plan.imageTask}。` : ''}`).join('\n');
  const natural = '自然表达：删去空泛开场、机械转折、重复结论和口号；按信息需要安排段长，不强用第一人称，不编造经历、对话或数据，不承诺通过AI检测。';
  const writingProfile = normalizeWritingProfile({ ...writingPreset(blueprint.preset), domain: draft.domain || writingPreset(blueprint.preset).domain,
    audience: draft.audience || writingPreset(blueprint.preset).audience,
    purpose: draft.topic,
    requirements: `文章类型：${blueprint.name}。依内容需要组织：${blueprint.sections.join(' → ')}。证据要求：${blueprint.evidence}。缺少的事实明确标注待核实或省略，不补造。${draft.naturalExpression ? natural : ''}${sectionTasks ? `\n章节任务（创作要求，不作为已证实事实；无可用图片时保留文字，不编造图片地址或占位图）：\n${sectionTasks}` : ''}` });
  const structure = draft.references.filter(item => item.functionNotes.trim()).map((item, index) => `参考结构${index + 1}（${item.platform}；${item.title || '未命名'}）：\n${item.functionNotes}`).join('\n\n');
  return { title: draft.topic, content: [draft.ownMaterial, sectionMaterials ? `【按章节整理的自有资料；仍需核对原始出处】\n${sectionMaterials}` : ''].filter(Boolean).join('\n\n'), writingProfile, templateId: blueprint.template,
    writingReference: structure ? `以下只复用章节功能与表达节奏，不采用其中的具体事实、独特措辞、故事、数据和配图。不得将传播假设写成已验证规律。\n${structure}`.slice(0, 6000) : '' };
}
