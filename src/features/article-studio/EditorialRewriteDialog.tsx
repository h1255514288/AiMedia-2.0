import { useState } from 'react';
import { Alert, Button, Input, Modal } from '@/components/shared/controls';
import type { useEditorialRewrite, EditorialRewriteGoal, EditorialRewriteStrength } from './useEditorialRewrite';
import { BLOCK_LABELS } from './model';
import './editorial-rewrite.css';

export function EditorialRewriteDialog({ flow, onOpenQiling }: {
  flow: ReturnType<typeof useEditorialRewrite>;
  onOpenQiling?: () => void;
}) {
  const [onlyChanges, setOnlyChanges] = useState(true);
  const changes = flow.candidate?.changes;
  const visibleBlocks = flow.diffBlocks.filter(block => !onlyChanges || block.changed);
  return <Modal title="自然表达修订 · 去 AI 味" open={flow.open} onCancel={flow.close} width={1040}
    className="editorial-rewrite-dialog" footer={<div className="editorial-rewrite-footer">
      <span>候选仅在采用后写入，采用时保留原稿备份。</span>
      <div className="editorial-rewrite-actions">
        <Button onClick={flow.close}>关闭</Button>
        {flow.busy ? <Button onClick={flow.cancel}>停止等待</Button> : <>
          {flow.candidate && <Button onClick={flow.discard}>放弃候选</Button>}
          <Button disabled={!flow.canStart} onClick={() => void flow.start()}>生成修订候选</Button>
          {flow.candidate && <Button type="primary" disabled={!flow.canAdopt} onClick={flow.adopt}>采用修订</Button>}
        </>}
      </div>
    </div>}>
    <div className="editorial-rewrite" data-editorial-rewrite aria-busy={flow.busy || flow.loadingConfig}>
      <div className="editorial-rewrite-service"><div><span>当前文字模型</span><strong>{flow.loadingConfig ? '正在读取配置…' : flow.model || '尚未配置'}</strong></div>
        <p>直接使用「AI 配置」中保存的文字接口，不需要器灵专用改写授权。每次点击提交一次，不自动重试。</p></div>
      <div className="editorial-rewrite-settings">
        <label>修订目标<select aria-label="表达修订目标" value={flow.goal} disabled={flow.busy}
          onChange={event => flow.setGoal(event.target.value as EditorialRewriteGoal)}>
          <option value="natural">自然表达 · 删套话，减少机械重复</option>
          <option value="concise">精简冗余 · 保留事实，缩短表达</option>
          <option value="clarify">理清表达 · 明确主语与句子关系</option>
        </select></label>
        <label>修订强度<select aria-label="表达修订强度" value={flow.strength} disabled={flow.busy}
          onChange={event => flow.setStrength(event.target.value as EditorialRewriteStrength)}>
          <option value="light">轻度 · 尽量保留原句</option>
          <option value="standard">标准 · 调整不自然的句式</option>
        </select></label>
      </div>
      <p className="editorial-rewrite-hint">保留标题、小标题、直接引用、数字与链接，按原模块生成候选。图片、图注、封面和模板不参与改写；本地检查不能核实语义与事实，采用前请比较，不保证 AI 检测分数。当前文字约 {flow.characters} 字。</p>
      {flow.error && <Alert type="error" message={flow.error} />}
      {flow.limitError && <Alert type="warning" message={flow.limitError} />}
      {!flow.hasEditableText && <Alert message="请先在正文中加入需要修订的文字，标题和图片不会单独触发修订。" />}
      {flow.status && <div className="editorial-rewrite-status" role="status" data-rewrite-state={flow.busy ? 'running' : flow.candidate ? flow.candidate.unchanged ? 'unchanged' : 'candidate' : 'idle'}>{flow.busy && <span className="editorial-rewrite-pulse" aria-hidden="true" />}{flow.status}</div>}
      {flow.candidate && <section className="editorial-rewrite-result" aria-labelledby="editorial-rewrite-result-heading">
        <div className="editorial-rewrite-result-heading"><div><h3 id="editorial-rewrite-result-heading">比较本次修订</h3>
          <div className="editorial-rewrite-metrics"><span>{changes?.changedBlocks ?? 0} 个模块有变化</span><span>{changes?.charactersBefore ?? 0} → {changes?.charactersAfter ?? 0} 字</span></div></div>
          <label className="editorial-rewrite-filter"><input type="checkbox" checked={onlyChanges} onChange={event => setOnlyChanges(event.target.checked)} />只看有变化的模块</label>
        </div>
        {flow.stale && <Alert type="warning" message="正文或图片在提交后发生变化，此候选已失效。请基于当前稿件重新生成，避免覆盖人工修改。" />}
        {flow.candidate.warnings.map((warning, index) => <Alert key={index} type="warning" message={warning} />)}
        {flow.candidate.unchanged && <p className="editorial-rewrite-empty">未发现可采用的文字变化。可以调整修订目标或强度，再主动生成一次；原稿保持原样。</p>}
        {!!visibleBlocks.length && <div className="editorial-rewrite-compare-list">{visibleBlocks.map((block, index) => <article key={block.id} data-rewrite-block={block.id} data-changed={block.changed} className="editorial-rewrite-compare">
          <header><strong>{BLOCK_LABELS[block.type] || '文字模块'}</strong><span>{block.changed ? '有改动' : '保持原文'}</span></header>
          <div className="editorial-rewrite-compare-columns"><label>提交时原文<Input.TextArea aria-label={`修订原文 ${index + 1}`} readOnly rows={4} value={block.source} /></label>
            <label>本次候选<Input.TextArea aria-label={`修订候选 ${index + 1}`} readOnly rows={4} value={block.candidate} /></label></div>
        </article>)}</div>}
      </section>}
      {onOpenQiling && <div className="editorial-rewrite-alternative"><span>已开通器灵专用改写时，也可以使用原服务。</span><Button type="text" size="small" disabled={flow.busy} onClick={() => { flow.close(); onOpenQiling(); }}>器灵专用改写</Button></div>}
    </div>
  </Modal>;
}
