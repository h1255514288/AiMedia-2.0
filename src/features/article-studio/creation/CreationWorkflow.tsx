import { Button, Drawer } from "@/components/shared/controls";
import { ClockIcon, CheckIcon, ImageIcon, LayersIcon, ReaderIcon, FileTextIcon, RocketIcon } from "@radix-ui/react-icons";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArticleEditor } from "../ArticleEditor";
import { GenerationPanel } from "../GenerationPanel";
import { TemplatePanel } from "../TemplatePanel";
import { useArticleWorkspace } from "../workspace-context";
import { CreationHistoryDialog } from "./CreationHistoryDialog";
import { GenerationFeedback } from "./GenerationFeedback";
import { CreationNavigation } from "./CreationNavigation";
import { CreationStepper, type CreationStep } from "./CreationStepper";
import { listAccounts, type ArticleHistoryItem } from "@/data/localStore";
import type { StudioImage } from "@/data/studioDraft";
import { buildEditorialWorkflow, type EditorialAction, type EditorialStepId } from "@/data/editorialWorkflow";
import { EditorialReviewPanel } from "../EditorialReviewPanel";
import "./creation.css";
export function CreationWorkflow({
  incomingArticle,
  incomingHistory,
  incomingImage, onOpenMedia, onOpenAccounts,
}: {
  incomingArticle?: {
    title: string;
    content: string;
    images?: string[];
  } | null;
  incomingHistory?: ArticleHistoryItem | null;
  incomingImage?: StudioImage | null;
  onOpenMedia?: () => void;
  onOpenAccounts?: () => void;
}) {
  const {
    topic,
    blocks,
    contentType,
    generating,
    renderingCover,
    saveEdit,
    editingId,
    cancelEdit,
    generate,
    generateSticker,
    writingProfile, layoutMode, setLayoutMode, templateId, coverOverride, setCoverOverride,
    draftSavedAt, draftSaveError, openPushModal,
  } = useArticleWorkspace();
  const [step, setStep] = useState<CreationStep>(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewedContent, setReviewedContent] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const editorHost = useRef<HTMLDivElement>(null);
  const priorStep = useRef(step);
  const canEdit = blocks.length > 0;
  const locked = generating || renderingCover;
  const fingerprint = JSON.stringify(blocks);
  const reviewInput = { blocks, sourceText: topic, profile: writingProfile,
    layout: { mode: layoutMode, templateId }, coverImageUrl: coverOverride || blocks.find(block => block.type === 'image')?.src,
    accountConfigured: listAccounts().some(account => account.authed), reviewed: reviewedContent === fingerprint };
  const workflow = buildEditorialWorkflow(reviewInput);
  const stageIcons = [<ReaderIcon />, <FileTextIcon />, <ImageIcon />, <LayersIcon />, <CheckIcon />, <RocketIcon />];
  const activateStage = (id: EditorialStepId) => {
    if (locked) return;
    if (editingId) saveEdit();
    if (id === 'source' || id === 'write' && !canEdit) { setStep(0); window.setTimeout(() => document.getElementById(id === 'source' ? 'creation-topic' : 'creation-writing-preset')?.focus(), 30); }
    else if (id === 'images') onOpenMedia?.();
    else if (id === 'layout' || id === 'write') { if (!canEdit) return; setStep(1); setLayoutMode('fixed'); }
    else if (id === 'review') setReviewOpen(true);
    else if (canEdit) openPushModal('draft');
  };
  const resolveAction = (action: EditorialAction) => {
    setReviewOpen(false);
    if (action.id === 'missing-account') onOpenAccounts?.();
    else if (action.step === 'review') { setReviewOpen(true); }
    else activateStage(action.step);
  };
  const move = (page: CreationStep) => {
    if (locked) return;
    if (editingId) saveEdit();
    setStep(page);
  };
  const generateContent = async () => {
    if (locked || !topic.trim()) return;
    const success = await (contentType === "sticker"
      ? generateSticker()
      : generate());
    if (success) setStep(1);
  };
  useEffect(() => {
    if (incomingArticle) setStep(0);
  }, [incomingArticle]);
  useEffect(() => {
    if (incomingHistory) setStep(1);
  }, [incomingHistory]);
  useEffect(() => { if (incomingImage && canEdit) setStep(1); }, [incomingImage]);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    let frame = 0;
    const measure = () => {
      if (!element.getClientRects().length) return;
      const height = `${Math.max(460, window.innerHeight - element.getBoundingClientRect().top - 20)}px`;
      if (element.style.getPropertyValue("--creation-height") !== height)
        element.style.setProperty("--creation-height", height);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    const observer = new ResizeObserver(schedule);
    if (element.parentElement) observer.observe(element.parentElement);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, []);
  useLayoutEffect(() => {
    if (editorHost.current) editorHost.current.inert = step !== 1;
    if (priorStep.current !== step) {
      root.current?.closest(".app-content")?.scrollTo({ top: 0 });
      root.current
        ?.querySelector<HTMLElement>('[aria-current="step"]')
        ?.focus({ preventScroll: true });
      priorStep.current = step;
    }
  }, [step]);
  return (
    <div className="creation-workflow" ref={root}>
      <header className="creation-workflow-top">
        <CreationStepper
          step={step}
          canEdit={canEdit}
          locked={locked}
          onChange={move}
        />
        <div className="creation-header-actions">
          <Button
            size="small"
            disabled={locked}
            icon={<ClockIcon />}
            onClick={() => setHistoryOpen(true)}
          >
            历史作品
          </Button>
          <CreationNavigation
            step={step}
            locked={locked}
            canGenerate={!!topic.trim()}
            canEdit={canEdit}
            onGenerate={() => void generateContent()}
            onChange={move}
          />
        </div>
      </header>
      {contentType === 'article' && <nav className="editorial-workflow-rail" aria-label="完整创作工作流">{workflow.steps.map((stage, index) => <button key={stage.id} type="button" data-workflow-step={stage.id} data-state={stage.status} disabled={locked || (stage.id === 'layout' || stage.id === 'publish') && !canEdit} onClick={() => activateStage(stage.id)}><span className="editorial-stage-icon">{stage.status === 'complete' ? <CheckIcon /> : stageIcons[index]}</span><span>{stage.label}<small>{stage.status === 'complete' ? '已准备' : stage.status === 'current' ? '下一步' : '待处理'}</small></span></button>)}</nav>}
      <div className="editorial-document-status"><span>{draftSaveError || (draftSavedAt ? `已自动保存到本机 · ${new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(draftSavedAt))}` : '编辑内容将在本机自动保存')}</span><span>{workflow.review.metrics.bodyCharacters} 字 · {workflow.review.metrics.images} 张图片</span>{canEdit && <button onClick={() => setReviewOpen(true)}>发布前审稿<CheckIcon /></button>}</div>
      <GenerationFeedback onRetry={() => void generateContent()} />
      <div className="creation-step-stage" data-step={step}>
        {step === 0 && <GenerationPanel />}
        <div
          className={
            step === 1 ? "creation-result-layout" : "creation-editor-offscreen"
          }
          ref={editorHost}
          aria-hidden={step !== 1}
        >
          {step === 1 && <TemplatePanel />}
          <div className="creation-editor-stage">
            <ArticleEditor />
          </div>
        </div>
      </div>
      <CreationHistoryDialog
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        onLoad={() => {
          setHistoryOpen(false);
          cancelEdit();
          setStep(1);
        }}
      />
      <Drawer title="发布前审稿" open={reviewOpen} onClose={() => setReviewOpen(false)} width={440}
        footer={<div className="editorial-review-footer"><p>本地规则只提供检查建议，事实、版权和平台效果仍需人工核对。</p><Button type="primary" disabled={!canEdit} onClick={() => { setReviewedContent(fingerprint); setReviewOpen(false); }}>我已人工核对当前稿件</Button></div>}>
        {coverOverride && <div className="editorial-cover-review"><img src={coverOverride} alt="当前文章封面" /><span>已指定封面<button onClick={() => setCoverOverride('')}>移除封面</button></span></div>}
        <EditorialReviewPanel {...reviewInput} onAction={resolveAction} />
      </Drawer>
    </div>
  );
}
