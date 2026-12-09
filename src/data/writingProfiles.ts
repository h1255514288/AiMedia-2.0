export interface WritingProfile {
  presetId: string;
  domain: string;
  audience: string;
  tone: string;
  purpose: string;
  requirements: string;
}

export interface WritingPreset extends WritingProfile {
  name: string;
}

export const WRITING_FIELD_LIMITS = {
  domain: 100,
  audience: 200,
  tone: 200,
  purpose: 300,
  requirements: 2000,
} as const;

export const WRITING_PRESETS: readonly WritingPreset[] = [
  { presetId: "tutorial", name: "科普教程", domain: "通用知识与实用技能", audience: "希望理解原理并上手实践的普通读者", tone: "准确易懂、循序渐进，解释必要术语", purpose: "讲清一个问题，提供可执行的步骤与适用条件", requirements: "区分事实、推测与建议；涉及操作时说明前提和常见误区。" },
  { presetId: "news", name: "资讯解读", domain: "新闻资讯与行业动态", audience: "希望快速了解事件来龙去脉的读者", tone: "客观克制、信息清楚，区分报道与评论", purpose: "梳理事件背景、已知进展和影响，解释读者为什么需要关注", requirements: "标明素材中的时间与消息来源；未核实的说法明确标注，不补造最新进展。" },
  { presetId: "opinion", name: "观点随笔", domain: "生活观察与公共议题", audience: "愿意交流不同看法的普通读者", tone: "自然真诚、有个人判断，避免说教", purpose: "围绕一个清晰观点展开论证，呈现不同角度与适用边界", requirements: "不虚构作者亲历、对话或人物故事；举例需来自素材或明确标作假设。" },
  { presetId: "product", name: "产品介绍", domain: "产品与服务", audience: "正在了解或比较该类产品的潜在用户", tone: "清楚具体、以用户需求为中心，不过度营销", purpose: "说明产品解决什么问题、适用人群、核心功能和使用场景", requirements: "只使用素材中明确提供的功能、参数、价格与效果，不编造评价或作绝对承诺。" },
  { presetId: "review", name: "测评对比", domain: "产品测评与方案选型", audience: "需要比较选项并作出决策的读者", tone: "公正具体、依据透明，说明取舍", purpose: "按相同维度比较选项，给出适合不同需求的选择建议", requirements: "没有实际测试数据时明确说明；不伪装亲测，不编造评分、参数或排名。" },
  { presetId: "case", name: "案例复盘", domain: "项目实践与经验总结", audience: "希望借鉴方法并避开同类问题的实践者", tone: "务实清晰、重视过程与证据", purpose: "梳理背景、行动、结果与局限，提炼可迁移的经验", requirements: "结果和数据必须来自素材；区分相关性与因果，避免事后归因。" },
  { presetId: "guide", name: "生活指南", domain: "日常生活与消费决策", audience: "希望解决具体生活问题的普通读者", tone: "亲切实用、重点明确，少空泛劝告", purpose: "提供按场景组织的建议、检查清单和可选方案", requirements: "说明建议的适用条件；健康、财务等内容不作保证，不替代专业判断。" },
  { presetId: "brand", name: "品牌故事", domain: "品牌与团队文化", audience: "希望了解品牌理念与做事方式的用户", tone: "真诚具体、有叙事感，避免口号堆砌", purpose: "用已知人物、事件与选择呈现品牌价值和发展脉络", requirements: "人物、时间线、创业经历与客户反馈必须来自素材，不虚构故事或引语。" },
];

export const WRITING_PREFERENCES_KEY = "wangaohui:writingPreferences";

type WritingStorage = Pick<Storage, "getItem" | "setItem">;

export function normalizeWordCount(value: unknown): number {
  const parsed = typeof value === "number" || typeof value === "string"
    ? parseInt(String(value), 10)
    : NaN;
  return Number.isFinite(parsed) ? Math.min(5000, Math.max(200, parsed)) : 800;
}

export function writingPreset(id: string): WritingProfile {
  const preset = WRITING_PRESETS.find((item) => item.presetId === id) || WRITING_PRESETS[0];
  const { name: _name, ...profile } = preset;
  return { ...profile };
}

export function normalizeWritingProfile(value: unknown): WritingProfile {
  const source = value && typeof value === "object" && !Array.isArray(value)
    ? value as Partial<WritingProfile>
    : {};
  const profile = writingPreset(typeof source.presetId === "string" ? source.presetId : "");
  for (const field of Object.keys(WRITING_FIELD_LIMITS) as Array<keyof typeof WRITING_FIELD_LIMITS>) {
    if (typeof source[field] === "string") {
      profile[field] = source[field].replace(/\0/g, "").slice(0, WRITING_FIELD_LIMITS[field]);
    }
  }
  return profile;
}

export function loadWritingPreferences(storage?: WritingStorage): { profile: WritingProfile; words: number } {
  try {
    const saved = JSON.parse((storage || localStorage).getItem(WRITING_PREFERENCES_KEY) || "null");
    return { profile: normalizeWritingProfile(saved?.profile), words: normalizeWordCount(saved?.words) };
  } catch {
    return { profile: writingPreset(WRITING_PRESETS[0].presetId), words: 800 };
  }
}

export function saveWritingPreferences(profile: WritingProfile, words: unknown, storage: WritingStorage = localStorage): void {
  storage.setItem(WRITING_PREFERENCES_KEY, JSON.stringify({
    profile: normalizeWritingProfile(profile),
    words: normalizeWordCount(words),
  }));
}
