import { useEffect, useMemo, useState } from 'react';
import { ArrowRightIcon, CheckIcon, LayersIcon, MagnifyingGlassIcon, StarFilledIcon, StarIcon } from '@radix-ui/react-icons';
import { Button, Input, Modal } from '@/components/shared/controls';
import { allArticleTemplates, resolveArticleTemplate } from '@/data/templateCatalog';
import { TPL_SAMPLE, type TemplateDesign } from '@/data/articleTemplates';
import { loadArticleHistory } from '@/data/localStore';
import { buildInlineHtml } from '@/utils/articleHtml';
import { handleArticleLink } from '@/utils/articleLinks';
import { filterArticleTemplates, TEMPLATE_LAYOUT_LABELS } from '@/features/article-studio/creation/template-query';
import './template-center.css';

function sample(template: TemplateDesign) {
  const s = TPL_SAMPLE[template.id] || TPL_SAMPLE.t1;
  return [{ type: 'title', text: s.title }, { type: 'subtitle', text: s.sub }, { type: 'h2', text: s.h2 }, { type: 'p', text: s.p }, { type: 'quote', text: s.quote }, { type: 'list', items: s.list }, { type: 'card', text: s.card }, { type: 'h2', text: '把方法用在实际场景里' }, { type: 'p', text: s.tip }];
}
function savedFavorites(): string[] { try { const value = JSON.parse(localStorage.getItem('wangaohui:tplFav') || '[]'); return Array.isArray(value) ? value : []; } catch { return []; } }
export default function TemplateCenter({ active, onApply }: { active: boolean; onApply: (id: string) => void }) {
  const [templates, setTemplates] = useState(allArticleTemplates);
  const [query, setQuery] = useState(''); const [category, setCategory] = useState('全部');
  const [platform, setPlatform] = useState('all'); const [layout, setLayout] = useState('all');
  const [favorites, setFavorites] = useState(savedFavorites); const [page, setPage] = useState(0);
  const [preview, setPreview] = useState<TemplateDesign | null>(null); const [previewOwn, setPreviewOwn] = useState(false);
  useEffect(() => { if (active) { setTemplates(allArticleTemplates()); setFavorites(savedFavorites()); } }, [active]);
  const categories = ['全部', '收藏', '我的模板', ...new Set(templates.map(item => item.category).filter(item => item !== '我的模板'))];
  const filtered = useMemo(() => filterArticleTemplates(templates.filter(template =>
    (category === '全部' || category === '收藏' && favorites.includes(template.id) || template.category === category)
    && (platform === 'all' || !template.platforms?.length || template.platforms.includes(platform as 'wechat' | 'toutiao'))
  ), { query, layout: layout as 'all' | TemplateDesign['layout'] }), [templates, query, layout, category, platform, favorites]);
  useEffect(() => setPage(0), [query, layout, category, platform, favorites]);
  const toggleFavorite = (id: string) => { const next = favorites.includes(id) ? favorites.filter(value => value !== id) : [...favorites, id]; setFavorites(next); localStorage.setItem('wangaohui:tplFav', JSON.stringify(next)); };
  const latest = loadArticleHistory().find(item => item.kind !== 'sticker' && item.blocks?.length);
  const previewPresentation = preview ? resolveArticleTemplate(preview.id) : null;
  return (
    <div className="template-center" data-template-center>
      <section className="template-center-intro"><div><span className="template-center-icon"><LayersIcon /></span><strong>给内容一个合适的阅读节奏</strong><p>目录长文、步骤教程、人物访谈、头条纯净正文。从内容结构出发，而不只是换一种颜色。</p></div><span className="template-center-total"><b>{templates.length}</b>套可用模板</span></section>
      <div className="template-center-controls"><div className="template-center-search"><MagnifyingGlassIcon /><Input aria-label="搜索模板中心" placeholder="搜索名称、用途或标签" value={query} onChange={event => setQuery(event.target.value)} allowClear /></div><label>目标平台<select aria-label="模板目标平台" value={platform} onChange={event => setPlatform(event.target.value)}><option value="all">全部平台</option><option value="wechat">微信公众号</option><option value="toutiao">头条号</option></select></label><label>结构<select aria-label="模板结构" value={layout} onChange={event => setLayout(event.target.value)}><option value="all">全部骨架</option>{Object.entries(TEMPLATE_LAYOUT_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label></div>
      <div className="template-center-categories" aria-label="模板用途分类">{categories.map(value => <button key={value} aria-pressed={category === value} onClick={() => setCategory(value)}>{value}</button>)}</div>
      <div className="studio-section-heading"><h2>{category === '全部' ? '全部排版' : category}<span className="template-center-count">{filtered.length}</span></h2><span>本地模板 · 可定制 · 不产生模型费用</span></div>
      <div className="template-center-grid">{filtered.slice(page * 12, page * 12 + 12).map(template => {
        const presentation = resolveArticleTemplate(template.id);
        return <article className="template-center-card" key={template.id} data-template-id={template.id}>
          <div className="template-center-paper" style={{ background: template.paper === 'dark' ? '#171f2a' : template.paper === 'cream' ? '#f9f7f0' : '#fafcfb' }}><div className="template-center-paper-content" aria-hidden="true" dangerouslySetInnerHTML={{ __html: buildInlineHtml(sample(template), presentation.template, presentation.accent, presentation.overrides) }} /><button className="template-center-preview-button" onClick={() => { setPreview(template); setPreviewOwn(false); }} aria-label={`查看模板 ${template.name}`}>查看完整预览</button><button className="template-center-star" aria-label={`${favorites.includes(template.id) ? '取消收藏' : '收藏'} ${template.name}`} onClick={() => toggleFavorite(template.id)}>{favorites.includes(template.id) ? <StarFilledIcon /> : <StarIcon />}</button></div>
          <div className="template-center-card-meta"><span className="template-center-card-category">{template.category} · {TEMPLATE_LAYOUT_LABELS[template.layout]}</span><h3>{template.name}</h3><p>{template.desc}</p><div><span>{template.platforms?.length === 1 ? template.platforms[0] === 'toutiao' ? '头条号' : '微信公众号' : '公众号 / 头条'}</span><button onClick={() => onApply(template.id)}>使用模板<ArrowRightIcon /></button></div></div>
        </article>;
      })}</div>
      {!filtered.length && <div className="template-center-empty"><LayersIcon /><h3>暂时没有匹配的模板</h3><p>试试更简短的关键词，或清除平台和分类筛选。</p><Button onClick={() => { setQuery(''); setCategory('全部'); setPlatform('all'); setLayout('all'); }}>重置筛选</Button></div>}
      {filtered.length > 12 && <div className="template-center-pagination"><Button disabled={page === 0} onClick={() => setPage(value => value - 1)}>上一页</Button><span>{page + 1} / {Math.ceil(filtered.length / 12)}</span><Button disabled={(page + 1) * 12 >= filtered.length} onClick={() => setPage(value => value + 1)}>下一页</Button></div>}
      <Modal title={preview ? `排版预览 · ${preview.name}` : '排版预览'} open={!!preview} onCancel={() => setPreview(null)} width={760} footer={preview && <Button type="primary" onClick={() => { onApply(preview.id); setPreview(null); }}>使用此模板<CheckIcon /></Button>}>
        {preview && previewPresentation && <div className="template-center-preview"><aside><span>{preview.category}</span><h3>{preview.name}</h3><p>{preview.desc}</p><dl><dt>文章结构</dt><dd>{TEMPLATE_LAYOUT_LABELS[preview.layout]}</dd><dt>适用平台</dt><dd>{preview.platforms?.map(value => value === 'wechat' ? '微信公众号' : '头条号').join(' / ') || '微信公众号 / 头条号'}</dd></dl>{latest && <label><input type="checkbox" checked={previewOwn} onChange={event => setPreviewOwn(event.target.checked)} />使用最近作品试排</label>}{preview.source && <p className="template-source-note">设计参考：<a href={preview.source.url} target="_blank" rel="noreferrer">{preview.source.name}</a><br />{preview.source.note || '参考公开排版思路，本地实现。'}</p>}<p>平台可能简化样式，发布前请检查平台草稿箱。</p></aside><div className="template-center-preview-body" onClick={handleArticleLink} dangerouslySetInnerHTML={{ __html: buildInlineHtml(previewOwn && latest ? latest.blocks : sample(preview), previewPresentation.template, previewPresentation.accent, previewPresentation.overrides) }} /></div>}
      </Modal>
    </div>
  );
}
