import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon, Cross2Icon, FileTextIcon,
  GearIcon, ImageIcon, LayersIcon, MagnifyingGlassIcon, MinusIcon, QuestionMarkCircledIcon,
  ReaderIcon, RocketIcon, SquareIcon, StackIcon, TimerIcon, ViewGridIcon, PersonIcon,
} from "@radix-ui/react-icons";
import { Input, Modal } from "@/components/shared/controls";
import { useAccountKeepAlive } from "@/hooks/useAccountKeepAlive";
import { loadArticleHistory, type ArticleHistoryItem } from "@/data/localStore";
import { PageActionsSlot } from "./page-actions";
import logo from "../assets/logo-mark-custom.png";
import "./studio-shell.css";

export type PageKey = "workbench" | "resource" | "accounts" | "article" | "media" | "gallery" | "research" | "templates" | "publish" | "task" | "ai" | "skills" | "help";
export const STUDIO_PAGES: { key: PageKey; label: string; desc: string; group: string; icon: ReactNode }[] = [
  { key: "workbench", label: "工作台", desc: "从一个想法，到一篇准备好发布的作品", group: "创作空间", icon: <ViewGridIcon /> },
  { key: "article", label: "创作工坊", desc: "整理思路，完成写作、图文编排与发布前检查", group: "创作空间", icon: <FileTextIcon /> },
  { key: "research", label: "选题与对标", desc: "选择文章类型，拆解参考结构，整理自己的创作任务", group: "创作空间", icon: <ReaderIcon /> },
  { key: "media", label: "图文工作台", desc: "生成、编辑和理解图片，为文章准备合适的视觉素材", group: "创作空间", icon: <ImageIcon /> },
  { key: "gallery", label: "图库中心", desc: "管理本地图片，连接在线图库，按分类采集和整理素材", group: "创作空间", icon: <ImageIcon /> },
  { key: "templates", label: "模板中心", desc: "按内容和平台选择版式，用你的正文试排", group: "创作空间", icon: <LayersIcon /> },
  { key: "resource", label: "资源管理", desc: "发现选题，整理自己的资料和图片", group: "创作空间", icon: <StackIcon /> },
  { key: "publish", label: "内容发布", desc: "统一管理待发布作品、平台草稿和发布记录", group: "发布运营", icon: <RocketIcon /> },
  { key: "accounts", label: "账号中心", desc: "管理平台账号及登录状态", group: "发布运营", icon: <PersonIcon /> },
  { key: "task", label: "自动托管", desc: "安排内容任务，查看执行进度与结果", group: "发布运营", icon: <TimerIcon /> },
  { key: "skills", label: "Skill 管理", desc: "维护随应用分发的本地规则，建立自己的写作方法", group: "工作空间设置", icon: <ReaderIcon /> },
  { key: "ai", label: "AI 配置", desc: "分别配置文字模型、图片生成和图文分析服务", group: "工作空间设置", icon: <GearIcon /> },
  { key: "help", label: "使用帮助", desc: "了解工作流、服务费用和常见问题", group: "工作空间设置", icon: <QuestionMarkCircledIcon /> },
];

function platform() {
  const value = (window.wangaohui as unknown as { platform?: string } | undefined)?.platform;
  return typeof value === "string" ? value : /Mac/i.test(navigator.userAgent) ? "darwin" : "win32";
}

interface Props {
  page: PageKey;
  onNavigate: (page: PageKey) => void;
  onOpenArticle?: (article: ArticleHistoryItem) => void;
  children: ReactNode;
}

export default function AppShell({ page, onNavigate, onOpenArticle, children }: Props) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("wangaohui:sidebar-collapsed") === "1");
  const [pageActions, setPageActions] = useState<ReactNode>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<ArticleHistoryItem[]>([]);
  const current = STUDIO_PAGES.find(item => item.key === page)!;
  const groups = [...new Set(STUDIO_PAGES.map(item => item.group))];
  const openCommand = () => { setRecent(loadArticleHistory()); setCommandOpen(true); };
  useAccountKeepAlive();
  useEffect(() => { document.title = `${current.label} · 万稿汇`; }, [current.label]);
  useEffect(() => { localStorage.setItem("wangaohui:sidebar-collapsed", collapsed ? "1" : "0"); }, [collapsed]);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); setRecent(loadArticleHistory()); setCommandOpen(value => !value);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  const results = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return {
      pages: STUDIO_PAGES.filter(item => `${item.label} ${item.desc}`.toLocaleLowerCase().includes(term)),
      articles: recent.filter(item => item.title.toLocaleLowerCase().includes(term)).slice(0, 6),
    };
  }, [query, recent]);
  const go = (key: PageKey) => { onNavigate(key); setCommandOpen(false); setQuery(""); };
  return (
    <div className={`studio-shell ${collapsed ? "is-collapsed" : ""}`}>
      <aside className="studio-sidebar">
        {platform() === "darwin" && <div className="studio-mac-spacer" />}
        <button className="studio-brand" onClick={() => onNavigate("workbench")} title="返回工作台">
          <img src={logo} alt="万稿汇" />
          {!collapsed && <span><strong>万稿汇<span className="studio-brand-dot">.</span></strong><small>LOCAL CONTENT STUDIO</small></span>}
        </button>
        {!collapsed && <button className="studio-space" onClick={() => onNavigate("workbench")}><span className="studio-space-avatar">W</span><span><strong>个人工作空间</strong><small>本地创作 · 自由连接</small></span><ChevronRightIcon /></button>}
        <nav aria-label="主导航" className="studio-navigation">
          {groups.map(group => <div className="studio-nav-group" key={group}>
            {!collapsed && <div className="studio-nav-label">{group}</div>}
            {STUDIO_PAGES.filter(item => item.group === group).map(item => <button
              key={item.key} type="button" title={item.label} aria-label={item.label}
              aria-current={page === item.key ? "page" : undefined} onClick={() => onNavigate(item.key)}
              className={`studio-nav-item ${page === item.key ? "is-active" : ""}`}>
              {item.icon}{!collapsed && <span>{item.label}</span>}{!collapsed && page === item.key && <span className="studio-nav-active-dot" />}
            </button>)}
          </div>)}
        </nav>
        <div className="studio-sidebar-bottom">
          {!collapsed && <div className="studio-local-note"><span className="studio-status-dot" /><span>数据保存在本机<small>外部服务按所选接口调用</small></span></div>}
          <button className="studio-collapse" onClick={() => setCollapsed(value => !value)} aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"} aria-expanded={!collapsed}>
            {collapsed ? <ChevronRightIcon /> : <><ChevronLeftIcon /><span>收起侧边栏</span></>}
          </button>
        </div>
      </aside>
      <div className="studio-main">
        <div className="studio-titlebar">
          <div className="studio-breadcrumb"><span>工作空间</span><ChevronRightIcon /><strong>{current.group}</strong></div>
          <div className="studio-titlebar-actions">
            <button className="studio-command" onClick={openCommand} aria-label="搜索功能和作品"><MagnifyingGlassIcon /><span>搜索功能和作品</span><kbd>{platform() === "darwin" ? "⌘" : "Ctrl"} K</kbd></button>
            {platform() !== "darwin" && <div className="studio-window-controls">
              <button aria-label="最小化窗口" onClick={() => window.wangaohui?.winMinimize?.()}><MinusIcon /></button>
              <button aria-label="最大化窗口" onClick={() => window.wangaohui?.winMaximize?.()}><SquareIcon /></button>
              <button aria-label="关闭窗口" onClick={() => window.wangaohui?.winClose?.()}><Cross2Icon /></button>
            </div>}
          </div>
        </div>
        <header className="studio-page-header">
          <div><div className="studio-eyebrow">{page === "workbench" ? "YOUR CREATIVE SPACE" : current.group}</div><h1 data-slot="page-title">{current.label}</h1><p>{current.desc}</p></div>
          <div className="studio-page-actions">{pageActions}{page === "workbench" && <button className="studio-primary" onClick={() => onNavigate("article")}><FileTextIcon />开始创作<ArrowRightIcon /></button>}</div>
        </header>
        <main className="app-content"><PageActionsSlot.Provider value={setPageActions}>{children}</PageActionsSlot.Provider></main>
      </div>
      <Modal title="搜索工作空间" open={commandOpen} onCancel={() => setCommandOpen(false)} footer={null} width={600}>
        <Input aria-label="搜索功能或作品标题" autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="输入功能或作品标题…" />
        <div className="studio-command-results"><p>功能入口</p>{results.pages.map(item => <button key={item.key} onClick={() => go(item.key)}>{item.icon}<span>{item.label}<small>{item.desc}</small></span><ArrowRightIcon /></button>)}
          {!!results.articles.length && <p>本地作品</p>}{results.articles.map(item => <button key={item.id} onClick={() => { onOpenArticle?.(item); go("article"); }}><FileTextIcon /><span>{item.title}<small>{item.status || "草稿"}</small></span><ArrowRightIcon /></button>)}
          {!results.pages.length && !results.articles.length && <p role="status">没有找到匹配的功能或作品</p>}
        </div>
      </Modal>
    </div>
  );
}
