import { useMemo } from 'react';
import { Button, Card } from '@/components/shared/controls';
import { reviewArticle, type EditorialAction, type EditorialReviewInput } from '@/data/editorialWorkflow';

export interface EditorialReviewPanelProps extends EditorialReviewInput {
  onAction?: (action: EditorialAction) => void;
}

export function EditorialReviewPanel({ onAction, ...input }: EditorialReviewPanelProps) {
  const result = useMemo(() => reviewArticle(input), [input.blocks, input.profile, input.layout,
    input.platform, input.coverImageUrl, input.sourceUrls, input.accountConfigured, input.scheduledAt, input.now]);
  const counts = { error: 0, warning: 0, info: 0 };
  result.issues.forEach((issue) => counts[issue.severity]++);
  return (
    <Card title="发布前审稿" size="small">
      <div className="flex min-w-0 flex-col gap-3" data-editorial-review>
        <p className="m-0 text-xs leading-relaxed text-muted-foreground">
          本地检查 · 不调用 AI · 不产生接口费用。这里只检查稿件结构与配置，不验证事实，也不代表平台审核通过。
        </p>
        <div className="flex flex-wrap gap-2 text-xs" role="status">
          <span>标题 {result.metrics.titleCharacters} 字</span>
          <span>正文约 {result.metrics.bodyCharacters} 字</span>
          <span>{result.metrics.images} 张正文图片</span>
          <span>{counts.error} 项待完成 · {counts.warning} 项建议 · {counts.info} 项提醒</span>
        </div>
        {result.issues.length ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="审稿检查结果">
            {result.issues.map((issue) => (
              <li key={issue.id} data-review-issue={issue.id}
                className="min-w-0 rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-xs font-semibold">{issue.severity === 'error' ? '待完成' : issue.severity === 'warning' ? '建议' : '提醒'} · {issue.title}</strong>
                  {onAction && <Button size="small" type="text" onClick={() => onAction(issue.action)}>{issue.action.label}</Button>}
                </div>
                <p className="mt-1 mb-0 break-words text-xs leading-relaxed text-muted-foreground">{issue.detail}</p>
              </li>
            ))}
          </ul>
        ) : <p className="m-0 text-sm">未发现上述本地检查项；发布前仍需人工核对事实、版权与平台预览。</p>}
      </div>
    </Card>
  );
}
