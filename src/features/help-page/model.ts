import type { PageKey } from "@/layout/AppShell";

interface HelpQuestion {
  id: string;
  question: string;
  answer: string;
  target?: PageKey;
  action?: string;
}

export const HELP_QUESTIONS: HelpQuestion[] = [
  {
    id: "start",
    question: "第一次使用，从哪里开始？",
    answer:
      "在工作台按素材、写作、配图、排版、审稿、分发六步开始。先配置 AI，再到创作工坊输入主题生成内容。需要发布时，在账号中心添加平台账号。本地 Skill、模板、审稿检查与裁剪压缩不需要付费模型。",
    target: "ai",
    action: "去配置 AI",
  },
  {
    id: "ai",
    question: "AI 怎么配置？",
    answer:
      "文字接口填写 Base URL、模型和 API Key，或授权器灵。图片生成、改图、图文理解在「图片与图文处理接口」分别配置，密钥独立加密保存；执行云端处理前需确认服务商费用。",
  },
  {
    id: "create",
    question: "怎么生成和修改文章？",
    answer:
      "创作工坊第一页输入素材并生成，第二页选择模板、编辑正文和预览。没有选题时，可以先去资源管理找素材。",
    target: "article",
    action: "去创作工坊",
  },
  {
    id: "history",
    question: "以前的作品在哪里找？",
    answer:
      "在创作工坊点击「历史作品」，可以搜索、翻页查看文章和贴图，点击作品即可载入编辑器。",
  },
  {
    id: "publish",
    question: "怎么发布内容？",
    answer:
      "先在账号中心扫码添加账号，再到内容发布选择作品、平台和账号。发布结果可以在发布历史中查看。",
    target: "publish",
    action: "去内容发布",
  },
  {
    id: "remove-ai",
    question: "「去 AI」怎么用，会收费吗？",
    answer:
      "在编辑器点击「去 AI / 降低 AI 痕迹」，默认用已配置的文字模型生成自然表达、精简冗余或理清表达候选；比较修改后点击采用，原稿会自动备份。模型原样返回会明确提示。也可选择器灵专用改写。接口按各自服务商规则计费，不保证检测分数。",
  },
  {
    id: "hosting",
    question: "自动托管怎么用？",
    answer:
      "新建任务，设置素材来源、目标账号和运行时间后启动。执行情况看任务日志，不需要继续运行时可以暂停。",
    target: "task",
    action: "去自动托管",
  },
  {
    id: "failed",
    question: "生成或发布失败了怎么办？",
    answer:
      "生成失败时检查 AI 配置和网络；发布失败时检查账号登录状态及失败提示。器灵提示「待核对」时，先查看使用记录，避免重复提交。",
  },
];
