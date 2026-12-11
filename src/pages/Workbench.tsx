import { useEffect, useState } from 'react';
import { ArrowRightIcon, FileTextIcon, ImageIcon, LayersIcon, ReaderIcon, CheckIcon, ClockIcon, PlusIcon } from '@radix-ui/react-icons';
import { listAccounts, listHostTasks, loadArticleHistory, type ArticleHistoryItem, type AccountItem, type HostTaskItem } from '@/data/localStore';
import { ARTICLE_TEMPLATES } from '@/data/articleTemplates';
import { EDITORIAL_STEPS, reviewArticle } from '@/data/editorialWorkflow';
import type { PageKey } from '@/layout/AppShell';
import './workbench.css';

interface Props { active: boolean; onNavigate: (page: PageKey) => void; onOpenArticle: (article: ArticleHistoryItem) => void; onPrepareMedia: (article: ArticleHistoryItem) => void; }
export default function Workbench({ active, onNavigate, onOpenArticle, onPrepareMedia }: Props) {
  const [articles, setArticles] = useState<ArticleHistoryItem[]>([]);
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [tasks, setTasks] = useState<HostTaskItem[]>([]);
  const [skillCount, setSkillCount] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    setArticles(loadArticleHistory()); setAccounts(listAccounts()); setTasks(listHostTasks());
    window.wangaohui?.skillsList?.().then(result => setSkillCount(result.skills?.length ?? 0)).catch(() => setSkillCount(null));
  }, [active]);
  const pending = articles.filter(item => !item.status || ['待发布', '发布失败'].includes(item.status));
  const drafted = articles.filter(item => item.status === '已存草稿');
  const published = articles.filter(item => item.status === '已发布');
  const latest = pending[0] || articles[0];
  const review = latest ? reviewArticle({ blocks: latest.blocks, layout: { mode: latest.layoutMode || 'fixed', templateId: latest.templateId }, coverImageUrl: latest.coverImageUrl, profile: latest.writingProfile, accountConfigured: accounts.some(account => account.authed) }) : null;
  const running = tasks.filter(task => task.enabled && task.status !== '已完成');
  const date = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());
  const quick = [
    { title: '进入创作工坊', desc: '继续当前作品，或从新的主题开始', page: 'article' as PageKey, icon: <FileTextIcon />, label: '写作' },
    { title: '准备文章配图', desc: '图片生成、处理与图文理解', page: 'media' as PageKey, icon: <ImageIcon />, label: '图文' },
    { title: '找到合适的版式', desc: `${ARTICLE_TEMPLATES.length} 套排版，适配公众号与头条`, page: 'templates' as PageKey, icon: <LayersIcon />, label: '排版' },
  ];
  return (
    <div className="workbench-page">
      <section className="workbench-welcome">
        <div className="workbench-welcome-copy"><div className="workbench-date"><span className="studio-status-dot" />{date} · 你的本地编辑部</div><h2>让好内容，<br />有条不紊地发生<span>。</span></h2><p>把灵感变成文章，把文章变成值得阅读的作品。<br />写作、配图、排版与分发，在同一个工作空间完成。</p><button className="studio-primary" onClick={() => onNavigate('article')}><PlusIcon />进入创作工坊<ArrowRightIcon /></button></div>
        <div className="workbench-workflow-card"><div className="workbench-workflow-title"><span>创作路径</span><small>六步，从选题到分发</small></div>{EDITORIAL_STEPS.map((step, index) => <button key={step.id} onClick={() => onNavigate(index === 0 ? 'resource' : index === 2 ? 'media' : index === 3 ? 'templates' : index === 5 ? 'publish' : 'article')}><span className="workbench-step-index">{String(index + 1).padStart(2, '0')}</span><strong>{step.label}</strong><span>{['资料与出处', '读者与表达', '封面与正文图', '平台与阅读节奏', '结构与发布检查', '草稿优先，确认结果'][index]}</span><ArrowRightIcon /></button>)}</div>
      </section>
      <section className="workbench-metrics" aria-label="本地内容概况">{[
        { label: '待完成作品', value: pending.length, suffix: '篇', page: 'article' as PageKey },
        { label: '已存平台草稿', value: drafted.length, suffix: '篇', page: 'publish' as PageKey },
        { label: '已发布作品', value: published.length, suffix: '篇', page: 'publish' as PageKey },
        { label: '可用平台账号', value: accounts.filter(account => account.authed).length, suffix: '个', page: 'accounts' as PageKey },
      ].map(metric => <button key={metric.label} onClick={() => onNavigate(metric.page)}><span>{metric.label}</span><strong>{metric.value}<small>{metric.suffix}</small></strong><ArrowRightIcon /></button>)}</section>
      <section><div className="studio-section-heading"><h2>从这里开始</h2><span>把重复操作留给工具，把判断留给自己</span></div><div className="workbench-quick">{quick.map(item => <button key={item.page} onClick={() => onNavigate(item.page)}><span className={`workbench-quick-icon is-${item.page}`}>{item.icon}</span><span className="workbench-quick-label">{item.label}</span><strong>{item.title}</strong><p>{item.desc}</p><ArrowRightIcon /></button>)}</div></section>
      <div className="workbench-bottom-grid">
        <section className="workbench-panel"><div className="studio-section-heading"><h2>最近的作品</h2><button onClick={() => onNavigate('article')}>前往创作工坊 <ArrowRightIcon /></button></div>{articles.length ? articles.slice(0, 4).map(item => <button className="workbench-document" key={item.id} onClick={() => onOpenArticle(item)}><span className="workbench-document-icon"><FileTextIcon /></span><span><strong>{item.title}</strong><small>{item.tag || '未分类'} · {item.time ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit' }).format(new Date(item.time)) : '本地作品'}</small></span><em className={`workbench-work-status ${item.status === '已发布' ? 'is-done' : ''}`}>{item.status || '草稿'}</em><ArrowRightIcon /></button>) : <div className="workbench-empty"><FileTextIcon /><strong>你的第一篇作品，从这里开始</strong><p>文章生成或保存后，会出现在这里。</p><button className="studio-secondary" onClick={() => onNavigate('article')}>开始创作</button></div>}</section>
        <section className="workbench-panel workbench-assistant"><div className="studio-section-heading"><h2><span className="studio-status-dot" /> 编辑助手</h2><small>本地检查，不调用模型</small></div>{latest && review ? <><div className="workbench-assistant-target">继续完善<strong>{latest.title}</strong></div>{review.actions.slice(0, 3).map(action => <button className="workbench-suggestion" key={action.id} onClick={() => action.step === 'images' ? onPrepareMedia(latest) : action.step === 'publish' ? onNavigate('accounts') : onOpenArticle(latest)}><span><strong>{action.label}</strong><small>{action.reason}</small></span><ArrowRightIcon /></button>)}</> : <div className="workbench-start-advice"><CheckIcon /><span>先明确读者和目的，再选择写作场景。生成后检查事实、图片来源和目标平台预览。</span></div>}<div className="workbench-system-status"><span><ReaderIcon />{skillCount === null ? '本地 Skill 待加载' : `${skillCount} 个本地 Skill 可用`}</span><span><ClockIcon />{running.length} 个任务已启用</span></div></section>
      </div>
    </div>
  );
}
