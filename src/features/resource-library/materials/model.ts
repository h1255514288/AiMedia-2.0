export const PROMPT_KEY = "wangaohui:materialAiPromptV2";

export const LEGACY_DEFAULT_AI_SYSTEM =
  '你是资深公众号内容策划。根据账号定位生成指定数量的内容大纲。只输出 JSON 数组，每个元素格式为 {"title":"标题","outline":"大纲内容"}，不要输出任何其他说明。';

export const DEFAULT_OUTLINE_FRAMEWORK = `按账号目标选择内容结构，不固定领域或性别：
- 教程：目标与条件 → 操作步骤与预期结果 → 常见错误 → 完成检查。
- 资讯：已知事实与来源时间 → 背景 → 影响分析 → 不确定性。
- 观点：具体问题 → 核心判断 → 论据 → 反例与边界 → 读者所得。
- 测评：比较任务与方法 → 同口径观察 → 取舍 → 分场景建议。
- 复盘：背景限制 → 行动选择 → 结果证据 → 其他解释 → 可迁移经验。
- 答疑：问题背景 → 直接回答 → 依据 → 条件与未解决问题。
按主题选最合适的一种，可省略无意义的可选部分，不强制六段式、升华金句或第一人称。`;

export const DEFAULT_AI_SYSTEM =
  "你是中文内容策划。根据账号定位生成内容素材包，只输出 JSON 数组。" +
  '每个元素为 {"title":"标题","facts":"已提供且有出处的事实；没有则写待补资料","story":"已提供的真实案例；没有则为空","outline":"按题材选择的章节功能与信息需求"}。' +
  "事实与案例只能取自可用参考，保留来源、时间和条件；参考不足时只给选题与缺口，不生成虚构数字、人物、亲历、对话或效果。" +
  "结构服务于读者任务，不固定人群，不要求每篇有故事或强行升华；不声称保证爆款或通过AI检测。";

export const DEFAULT_POSITION =
  "面向希望理解问题并采取行动的普通读者，围绕提供的主题给出有依据、具体、易读的内容方案；领域和读者以用户输入为准。";

export const DEFAULT_AI_USER = `账号定位：{position}
数量：{count} 篇
该账号最近的大纲，请避免重复并保留有效定位：
{history}
要求：
1. 标题清楚说明对象和具体帮助，正文应能兑现；
2. facts 只写有参考依据的信息，保留出处和时间，缺失则写待补；
3. story 没有真实案例时为空，不为叙事完整编造人物或对话；
4. 依据题材选择结构，逐节说明要回答的问题和需要的证据；
5. 简洁自然，删除空泛承诺、机械排比与重复结论；
6. 输出可编辑素材，不宣称已经得到完整事实核验。`;

export interface AiPromptCfg {
  system: string;
  user: string;
}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error("timeout")), ms);
    }),
  ]);
}

export async function callWithRetry<T>(
  fn: () => Promise<T>,
  times = 3,
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < times; i += 1) {
    try {
      return await fn();
    } catch (err) {
      if (err && typeof err === "object" && "retryable" in err && err.retryable === false) throw err;
      lastErr = err;
      await new Promise((resolve) => setTimeout(resolve, 800 * (i + 1)));
    }
  }
  throw lastErr;
}

export function repairJsonStringNewlines(s: string): string {
  return s.replace(/"((?:[^"\\]|\\.)*)"/g, (m, inner: string) =>
    /[\r\n]/.test(inner)
      ? '"' + inner.replace(/\r\n/g, "\\n").replace(/[\r\n]/g, "\\n") + '"'
      : m,
  );
}

export function parseMaterialJsonArray(raw: string): Array<{
  title?: string;
  outline?: string;
  facts?: string;
  story?: string;
}> | null {
  const s = String(raw || "")
    .replace(/```(?:json)?/gi, "")
    .trim();
  const start = s.indexOf("[");
  const end = s.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  const json = s.slice(start, end + 1);
  const candidates = [
    json,
    json.replace(/,\s*([}\]])/g, "$1"),
    repairJsonStringNewlines(json),
    repairJsonStringNewlines(json).replace(/,\s*([}\]])/g, "$1"),
  ];
  for (const c of candidates) {
    try {
      const arr = JSON.parse(c);
      if (Array.isArray(arr)) {
        return arr as Array<{
          title?: string;
          outline?: string;
          facts?: string;
          story?: string;
        }>;
      }
    } catch {
      /* 尝试下一种修复 */
    }
  }
  return null;
}

export function loadPrompt(): AiPromptCfg {
  try {
    const raw = JSON.parse(
      localStorage.getItem(PROMPT_KEY) || "{}",
    ) as Partial<AiPromptCfg>;
    if ((raw.system || "") === LEGACY_DEFAULT_AI_SYSTEM) {
      const next = { system: DEFAULT_AI_SYSTEM, user: DEFAULT_AI_USER };
      savePrompt(next);
      return next;
    }
    return {
      system: raw.system || DEFAULT_AI_SYSTEM,
      user: raw.user || DEFAULT_AI_USER,
    };
  } catch {
    return { system: DEFAULT_AI_SYSTEM, user: DEFAULT_AI_USER };
  }
}

export function savePrompt(cfg: AiPromptCfg): void {
  localStorage.setItem(PROMPT_KEY, JSON.stringify(cfg));
}

export function parseTxt(
  text: string,
  sep: "---" | "【标题】",
): Array<{ title: string; content: string }> {
  const norm = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u2028\u2029]/g, "\n")
    .trim();
  if (!norm) return [];

  const toMaterial = (part: string) => {
    const lines = part.trim().split("\n");
    const rawTitle = (lines[0] || "").replace(/^#+\s*/, "").trim();
    const bracketedTitle = rawTitle.match(/^【([^】]+)】/)?.[1];
    const title =
      (bracketedTitle || rawTitle.replace(/^标题\s*[：:]\s*/, "")).trim() ||
      "未命名素材";
    const content = lines
      .slice(1)
      .join("\n")
      .replace(/^[\s:：]+/, "")
      .trim();
    return { title, content };
  };

  if (sep === "---") {
    const separator =
      /(?:^|\n)[ \t]*(?:-{3,}|\*{3,}|={3,}|_{3,})[ \t]*(?=\n|$)/g;
    let parts = norm.split(separator).map((part) => part.trim()).filter(Boolean);

    // 用户选了“---”但文件实际用了【标题】时自动兼容，避免整篇只识别成一条。
    if (parts.length === 1 && /(?:^|\n)\s*【[^】\n]+】/.test(norm)) {
      parts = norm.split(/(?=【[^】\n]+】)/).map((part) => part.trim());
    }

    return parts.filter(Boolean).map(toMaterial);
  }
  return norm
    .split(/(?=【[^】\n]+】)/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((p) => {
      const m = p.match(/^【([^】]+)】/);
      const title = m ? m[1].trim() : "未命名素材";
      const content = m ? p.slice(m[0].length).trim() : p;
      return { title, content };
    });
}
