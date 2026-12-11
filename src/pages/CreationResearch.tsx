import { useEffect, useMemo, useState } from 'react';
import { ArrowRightIcon, BookmarkIcon, LayersIcon, ReaderIcon, TrashIcon, CheckIcon } from '@radix-ui/react-icons';
import { Alert, Button, Input } from '@/components/shared/controls';
import { ARTICLE_BLUEPRINTS, RESEARCH_DRAFT_KEY, RESEARCH_PLATFORMS, SECTION_PLAN_LIMITS, blueprintSections, buildCreationHandoff, emptySectionPlan, inspectReference, loadResearchDraft, type CreationHandoff, type ReferenceCard, type ResearchSectionPlan } from '@/data/creationResearch';
import { buildReferenceStructureRequest, parseReferenceStructure } from '@/features/creation-research/structure';
import './creation-research.css';

export default function CreationResearch({ onStart, onTemplates }: { onStart: (task: CreationHandoff) => void; onTemplates?: () => void }) {
  const [draft, setDraft] = useState(loadResearchDraft);
  const [tab, setTab] = useState<'brief' | 'reference'>('brief');
  const [selectedId, setSelectedId] = useState(draft.references[0]?.id || '');
  const [error, setError] = useState(''); const [saved, setSaved] = useState(true);
  const [structureBusy, setStructureBusy] = useState(false);
  const [structureCandidate, setStructureCandidate] = useState<{ referenceId: string; sourceText: string; notes: string } | null>(null);
  const [expandedSection, setExpandedSection] = useState(() => blueprintSections(draft.blueprintId)[0].id);
  const blueprint = ARTICLE_BLUEPRINTS.find(item => item.id === draft.blueprintId)!;
  const sectionPlans = blueprintSections(blueprint.id).map(section => ({ ...section, plan: draft.sectionPlans?.[blueprint.id]?.[section.id] || emptySectionPlan() }));
  const materialCount = sectionPlans.filter(section => section.plan.material.trim()).length;
  const selected = draft.references.find(item => item.id === selectedId);
  const analysis = useMemo(() => inspectReference(selected?.text || ''), [selected?.text]);
  useEffect(() => { try { localStorage.setItem(RESEARCH_DRAFT_KEY, JSON.stringify(draft)); setSaved(true); } catch { setSaved(false); } }, [draft]);
  const patchReference = (patch: Partial<ReferenceCard>) => setDraft(old => ({ ...old, references: old.references.map(item => item.id === selectedId ? { ...item, ...patch } : item) }));
  const patchSection = (sectionId: string, patch: Partial<ResearchSectionPlan>) => setDraft(old => ({ ...old, sectionPlans: { ...old.sectionPlans, [old.blueprintId]: { ...old.sectionPlans?.[old.blueprintId], [sectionId]: { ...emptySectionPlan(), ...old.sectionPlans?.[old.blueprintId]?.[sectionId], ...patch } } } }));
  const addReference = () => {
    if (draft.references.length >= 12) { setError('一个任务最多保存12篇参考，请先整理现有参考。'); return; }
    const item: ReferenceCard = { id: crypto.randomUUID(), title: '', platform: '微信公众号', url: '', text: '', observation: '', functionNotes: '', capturedAt: new Date().toISOString() };
    setDraft(old => ({ ...old, references: [...old.references, item] })); setSelectedId(item.id);
  };
  const start = () => { try { const task = buildCreationHandoff(draft); setError(''); onStart(task); } catch (failure) { setError(failure instanceof Error ? failure.message : '任务尚未准备好'); } };
  const extractStructure = async () => {
    if (!selected || structureBusy) return;
    setError('');
    try {
      const request = buildReferenceStructureRequest(selected);
      if (!window.wangaohui?.llmChat) throw Error('请在桌面应用中配置文字模型后使用结构提炼。');
      setStructureBusy(true);
      const source = { referenceId: selected.id, sourceText: selected.text };
      const response = await window.wangaohui.llmChat(request);
      if (!response.ok) throw Error(response.error || '结构提炼失败，请核对模型响应后再试。');
      const notes = parseReferenceStructure(response.reply || '');
      setStructureCandidate({ ...source, notes });
    } catch (failure) { setError(failure instanceof Error ? failure.message : '结构提炼失败'); }
    finally { setStructureBusy(false); }
  };
  return <div className="research-center" data-creation-research>
    <section className="research-intro"><div><span className="research-eyebrow">从问题出发</span><h2>把参考变成方法，把资料写成自己的文章</h2><p>先确定内容类型与读者任务，再观察参考结构、组织事实和选择排版。</p></div><div className="research-save-state" role="status"><CheckIcon />{saved ? '自动保存在本机' : '尚未保存，请检查本机存储'}</div></section>
    {!saved && <Alert type="error" message="当前修改没有保存，刷新前请复制重要内容。" />}
    {error && <Alert type="error" message={error} closable onClose={() => setError('')} />}
    <div className="research-tabs" role="tablist" aria-label="选题与对标"><button role="tab" aria-selected={tab === 'brief'} onClick={() => setTab('brief')}><LayersIcon />创作任务</button><button role="tab" aria-selected={tab === 'reference'} onClick={() => setTab('reference')}><ReaderIcon />参考与拆解<span>{draft.references.length}</span></button></div>
    {tab === 'brief' ? <div className="research-main-grid">
      <div className="research-primary">
        <section className="research-panel"><div className="research-section-title"><span>01</span><div><h3>选择文章类型</h3><p>类型决定需要回答的问题，视觉模板可以随后更换。</p></div></div>
          <div className="research-blueprints">{ARTICLE_BLUEPRINTS.map(item => <button key={item.id} aria-pressed={draft.blueprintId === item.id} onClick={() => { setDraft(old => ({ ...old, blueprintId: item.id })); setExpandedSection(blueprintSections(item.id)[0].id); }}><strong>{item.name}</strong><span>{item.question}</span></button>)}</div>
        </section>
        <section className="research-panel"><div className="research-section-title"><span>02</span><div><h3>写清问题与事实资料</h3><p>给出可用正文、操作记录或数据，单独一个链接不会自动提取全文。</p></div></div>
          <label>本次要回答的问题<Input aria-label="研究创作主题" maxLength={300} value={draft.topic} placeholder="例如：首次使用者怎样完成一篇公众号教程？" onChange={event => setDraft(old => ({ ...old, topic: event.target.value }))} /></label>
          <div className="research-fields"><label>目标读者<Input aria-label="研究目标读者" value={draft.audience} maxLength={200} placeholder="例如：首次写公众号的运营人员" onChange={event => setDraft(old => ({ ...old, audience: event.target.value }))} /></label><label>内容领域<Input aria-label="研究内容领域" value={draft.domain} maxLength={100} placeholder="例如：内容工具、教育、科技" onChange={event => setDraft(old => ({ ...old, domain: event.target.value }))} /></label></div>
          <label>自己的事实素材<Input.TextArea aria-label="自己的事实素材" value={draft.ownMaterial} rows={8} maxLength={40000} placeholder="粘贴事实、记录与来源，也可按下方章节分别整理。标明时间、产品版本、数据口径；不确定的内容写清待核实。" onChange={event => setDraft(old => ({ ...old, ownMaterial: event.target.value }))} /></label>
          <label className="research-checkbox"><input type="checkbox" checked={draft.naturalExpression} onChange={event => setDraft(old => ({ ...old, naturalExpression: event.target.checked }))} /><span>采用自然表达修订规则<small>减少套话、机械转折与重复结论，保留事实；不承诺通过检测。</small></span></label>
        </section>
        <section className="research-panel research-chapter-plan"><div className="research-section-title"><span>03</span><div><h3>按章节整理资料与配图</h3><p>把每节要解决的问题、自己的资料和配图任务放在一起。切换类型会保留各自计划，不调用模型。</p></div></div>
          <div className="research-plan-progress" role="status"><strong>已整理资料 {materialCount}/{sectionPlans.length}</strong><span>填写不代表已核实；没有依据的章节可以留空。</span></div>
          <div className="research-section-cards">{sectionPlans.map((section, index) => {
            const expanded = expandedSection === section.id;
            return <div key={`${blueprint.id}:${section.id}`} className="research-section-card" data-blueprint-section={section.id}>
              <button className="research-section-toggle" aria-label={`${section.title}章节计划`} aria-expanded={expanded} aria-controls={`research-plan-${blueprint.id}-${section.id}`} onClick={() => setExpandedSection(expanded ? '' : section.id)}><span className="research-section-number">{String(index + 1).padStart(2, '0')}</span><strong>{section.title}</strong><span className={section.plan.material.trim() ? 'research-section-state has-material' : 'research-section-state'}>{section.plan.material.trim() ? '有资料' : '待补资料'}</span><span aria-hidden="true">{expanded ? '−' : '+'}</span></button>
              {expanded && <div id={`research-plan-${blueprint.id}-${section.id}`} className="research-section-fields">
                <label>本节要回答的读者问题<Input aria-label={`章节问题 ${section.title}`} value={section.plan.question} maxLength={SECTION_PLAN_LIMITS.question} placeholder="读者看完这一节，应理解或完成什么？" onChange={event => patchSection(section.id, { question: event.target.value })} /></label>
                <label>自己的资料与出处<Input.TextArea aria-label={`章节资料 ${section.title}`} value={section.plan.material} rows={4} maxLength={SECTION_PLAN_LIMITS.material} placeholder="填写可用事实、操作记录、原话或数据出处，标明时间与条件。不确定的部分写清待核实。" onChange={event => patchSection(section.id, { material: event.target.value })} /></label>
                <label>配图任务<Input.TextArea aria-label={`章节配图 ${section.title}`} value={section.plan.imageTask} rows={2} maxLength={SECTION_PLAN_LIMITS.imageTask} placeholder="例如：用自有截图说明第2步，标出入口；图注说明版本与观察结果。不会自动找图或生成图片。" onChange={event => patchSection(section.id, { imageTask: event.target.value })} /></label>
              </div>}
            </div>;
          })}</div>
        </section>
      </div>
      <aside className="research-aside"><section className="research-panel research-plan"><span className="research-eyebrow">{blueprint.name} · 内容计划</span><h3>本文需要提供</h3><ol>{sectionPlans.map(section => <li key={section.id}><span>{section.title}</span><small>{section.plan.material.trim() ? '已整理资料' : '尚未填写资料'}</small></li>)}</ol><h4>证据准备</h4><p>{blueprint.evidence}</p><h4>配图方向</h4><p>{blueprint.images}</p><Button onClick={onTemplates} icon={<LayersIcon />}>浏览排版模板</Button></section>
        <section className="research-panel"><h3>带入创作工坊</h3><p>使用当前类型的章节资料、写作档案、配图任务、已填写的结构笔记和推荐模板。其他类型的计划、参考正文与指标留在本页。</p><p className="research-small">将替换工坊的素材输入与写作配置；当前编辑正文保留到你主动生成。配图任务仅进入写作要求，不自动获取或插入图片。</p><Button type="primary" onClick={start}>带入创作工坊<ArrowRightIcon /></Button></section>
      </aside>
    </div> : <div className="research-reference-grid">
      <aside className="research-panel research-reference-list"><div className="research-list-header"><h3>参考文章</h3><Button size="small" onClick={addReference}>新增参考</Button></div>{!draft.references.length && <p>保存可阅读的参考文本，再记录结构功能和可借鉴的方法。</p>}{draft.references.map(item => <button key={item.id} aria-pressed={selectedId === item.id} onClick={() => setSelectedId(item.id)}><span>{item.platform}</span><strong>{item.title || '未命名参考'}</strong><small>{item.functionNotes ? '已有结构笔记' : '待拆解'}</small></button>)}<div className="research-reference-note"><BookmarkIcon /><p>对标读者、问题与信息组织。不同账号、发布时间和指标口径，不能直接比较表现。</p></div></aside>
      {selected ? <section className="research-panel research-reference-editor"><div className="research-list-header"><h3>记录结构，不搬用事实</h3><Button danger size="small" icon={<TrashIcon />} onClick={() => { setDraft(old => ({ ...old, references: old.references.filter(item => item.id !== selectedId) })); setSelectedId(draft.references.find(item => item.id !== selectedId)?.id || ''); }}>移除此参考</Button></div>
        <div className="research-fields"><label>平台<select aria-label="参考平台" value={selected.platform} onChange={event => patchReference({ platform: event.target.value })}>{RESEARCH_PLATFORMS.map(value => <option key={value}>{value}</option>)}</select></label><label>标题<Input aria-label="参考文章标题" value={selected.title} maxLength={300} onChange={event => patchReference({ title: event.target.value })} /></label></div>
        <label>原文链接<Input aria-label="参考原文链接" value={selected.url} maxLength={2000} placeholder="仅保存出处；不会自动获取或校验链接内容" onChange={event => patchReference({ url: event.target.value })} /></label>
        <label>可阅读正文<Input.TextArea aria-label="参考正文" rows={8} maxLength={30000} value={selected.text} onChange={event => patchReference({ text: event.target.value })} /></label>
        <div className="research-analysis-action"><Button loading={structureBusy} disabled={structureBusy || !selected.text.trim()} onClick={() => void extractStructure()}>AI 提炼结构</Button><span>只分析你提供的可读正文，调用一次已配置文字模型，结果需比较后采用。</span></div>
        <div className="research-reference-metrics"><span>{analysis.characters} 字符</span><span>{analysis.paragraphs} 段</span><span>{analysis.headings.length} 个可识别标题</span><span>{analysis.images} 个 Markdown 图片标记</span></div>
        {!!analysis.headings.length && <details><summary>观察到的标题层级</summary><ul>{analysis.headings.map((line, index) => <li key={index}>{line}</li>)}</ul></details>}
        <label>实际指标与观察条件<Input.TextArea aria-label="参考指标记录" rows={2} value={selected.observation} maxLength={1000} placeholder="例如：某日观察到的阅读数、数据来源、发布后观察窗口。未知就留空，不由模型推断。" onChange={event => patchReference({ observation: event.target.value })} /></label>
        <label>可复用的结构功能<Input.TextArea aria-label="可复用结构笔记" rows={6} value={selected.functionNotes} maxLength={3000} placeholder="按功能记录：开头怎样说明问题？章节如何推进？证据放在哪里？结尾给什么行动？去掉原作者的具体故事、数字和独特措辞。" onChange={event => patchReference({ functionNotes: event.target.value })} /></label>
        {structureCandidate?.referenceId === selected.id && <div className="research-structure-candidate"><h4>结构候选 · 尚未采用</h4><p>比较原文和上方笔记，核对模型是否准确描述信息功能，去掉不适合新任务的部分。</p><Input.TextArea aria-label="结构提炼候选" value={structureCandidate.notes} rows={9} readOnly />{structureCandidate.sourceText !== selected.text && <p role="status">参考正文已变更，此候选不能直接采用。可重新提炼。</p>}<div><Button disabled={structureCandidate.sourceText !== selected.text} onClick={() => { patchReference({ functionNotes: structureCandidate.notes }); setStructureCandidate(null); }}>采用结构笔记</Button><Button onClick={() => setStructureCandidate(null)}>舍弃候选</Button></div></div>}
        <div className="research-method-strip"><strong>对标检查</strong><span>标题承诺是否兑现</span><span>论据是否支持判断</span><span>图文是否解释信息</span><span>哪些结论只是传播假设</span></div>
      </section> : <section className="research-panel research-empty"><ReaderIcon /><h3>建立你的参考结构库</h3><p>新增参考后，可记录出处、正文观察和自己的结构笔记。此处拆解在本机完成，不自动调用模型或采集平台。</p><Button type="primary" onClick={addReference}>新增第一篇参考</Button></section>}
    </div>}
  </div>;
}
