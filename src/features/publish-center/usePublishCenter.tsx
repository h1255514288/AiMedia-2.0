import { Modal, message } from "@/components/shared/controls";
import type { ArticleHistoryItem, QueueItem } from "@/data/localStore";
import {
  addUsage,
  listAccounts,
  listDrafts,
  listQueue,
  loadArticleHistory,
  removeArticleHistory,
  removeQueueItem,
  resolveWechatAuth,
  saveAccount,
  saveDraft,
  saveQueueItem,
  uid,
  updateArticleHistoryStatus,
} from "@/data/localStore";
import { ARTICLE_TEMPLATES } from "@/data/articleTemplates";
import { loadCustomTemplates, loadThemeOverrides } from "@/data/themeOverrides";
import { wechatClaimConfig } from "@/utils/wechatClaim";
import { useEffect, useMemo, useState } from "react";
import { stripTitleDup } from "./model";
import { draftFromHistory, publicationHistoryVersion, resolvePublicationDraft } from "./history-draft";

export function usePublishCenter({
  active = true,
  onEditArticle,
}: {
  active?: boolean;
  onEditArticle?: (item: ArticleHistoryItem) => void;
}) {
  const [pubOpen, setPubOpen] = useState(false);
  const [pubItem, setPubItem] = useState<QueueItem | null>(null);
  const [pubHistoryId, setPubHistoryId] = useState<string | null>(null);
  const [pubPlatform, setPubPlatform] = useState("公众号");
  const [pubAccountId, setPubAccountId] = useState("");
  const [pubMode, setPubMode] = useState<"publish" | "draft">("publish");
  const [pubLoading, setPubLoading] = useState(false);
  const [pubWechatUsername, setPubWechatUsername] = useState("");
  const [detailItem, setDetailItem] = useState<QueueItem | null>(null);
  const [tick, setTick] = useState(0);
  const messageApi = message;

  // 页面常驻挂载（display:none），切回发布中心时重新读取最新账号/队列
  useEffect(() => {
    if (active) refresh();
  }, [active]);

  const refresh = () => setTick((x) => x + 1);
  const queue = useMemo(listQueue, [tick]);
  const accounts = useMemo(listAccounts, [tick]);
  const historyArticles = useMemo(loadArticleHistory, [tick]);
  // 尚未进入平台草稿箱或发布成功的内容都保留为可编辑待发布项。
  const pendingArticles = historyArticles.filter(
    (h) => h.status !== "已发布" && h.status !== "已存草稿",
  );
  const history = queue.filter(
    (q) =>
      q.status === "已发布" || q.status === "失败" || q.status === "已存草稿",
  );
  const editPending = (item: ArticleHistoryItem) => onEditArticle?.(item);
  const retry = (item: QueueItem) => {
    openPlatformPublish(item);
    setPubPlatform(item.platform);
    const account = accounts.find(
      (account) =>
        account.platform === item.platform &&
        account.name === item.account &&
        account.authed,
    );
    if (account) setPubAccountId(account.id);
  };
  const deletePending = (item: ArticleHistoryItem) =>
    Modal.confirm({
      title: "删除这篇待发布作品？",
      content: item.title,
      okText: "删除",
      cancelText: "取消",
      okType: "danger",
      onOk: () => {
        removeArticleHistory(item.id);
        listQueue()
          .filter(
            (queueItem) =>
              queueItem.status === "待发布" &&
              (queueItem.id === item.id ||
                (queueItem.title === item.title &&
                  historyArticles.filter((work) => work.title === item.title)
                    .length === 1)),
          )
          .forEach((queueItem) => removeQueueItem(queueItem.id));
        refresh();
        messageApi.success("已删除该生成记录");
      },
    });

  const draftOptions = () => ({
    newDraftId: uid("draft"),
    templates: [...ARTICLE_TEMPLATES, ...loadCustomTemplates()],
    overrides: loadThemeOverrides(),
  });

  // 正文以作品 ID 对应的最新生成记录为准，同标题旧草稿不能覆盖修订。
  const ensureDraftForHistory = (h: ArticleHistoryItem) => {
    const latest = loadArticleHistory().find(item => item.id === h.id);
    if (!latest) throw Error("这篇作品已被删除，请刷新后重新选择。");
    const draft = draftFromHistory(latest, listDrafts(), draftOptions());
    saveDraft(draft);
    return latest;
  };

  const publishFromHistory = (h: ArticleHistoryItem) => {
    let latest: ArticleHistoryItem;
    try {
      latest = ensureDraftForHistory(h);
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : "无法准备最新稿件，请检查本地存储。");
      return;
    }
    openPlatformPublish({
      id: latest.id,
      platform: "公众号",
      account: "",
      title: latest.title,
      status: "待发布",
      coverImageUrl: latest.coverImageUrl,
      createdAt: latest.time,
    }, latest.id);
  };

  const openPlatformPublish = (item: QueueItem, historyId?: string) => {
    setPubItem(item);
    setPubHistoryId(historyId || (loadArticleHistory().some(history => history.id === item.id) ? item.id : null));
    setPubPlatform("公众号");
    setPubAccountId("");
    setPubWechatUsername("");
    setPubMode("publish");
    setPubOpen(true);
  };

  const confirmPlatformPublish = async () => {
    if (!pubItem || pubLoading) return;
    const account = listAccounts().find((a) => a.id === pubAccountId);
    if (!account || account.platform !== pubPlatform) {
      messageApi.warning("请选择目标账号");
      return;
    }
    if (account.authed === false) {
      messageApi.error("该账号已停用，请先在账号中心启用");
      return;
    }
    const platformMap: Record<string, "wechat" | "toutiao" | "baijiahao"> = {
      公众号: "wechat",
      头条号: "toutiao",
      百家号: "baijiahao",
    };
    const platform = platformMap[account.platform];
    if (!platform) {
      messageApi.warning("该平台暂不支持直接发布");
      return;
    }
    let source: ReturnType<typeof resolvePublicationDraft>;
    try {
      source = resolvePublicationDraft(pubItem, loadArticleHistory(), listDrafts(), {
        ...draftOptions(), requiredHistoryId: pubHistoryId,
      });
      if (source.historyId && source.draft) saveDraft(source.draft);
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : "无法准备最新稿件，请检查本地存储。");
      return;
    }
    const publishItem = { ...pubItem, title: source.title, coverImageUrl: source.coverImageUrl };
    const updateResult = (
      title: string,
      status: NonNullable<ArticleHistoryItem["status"]>,
      error?: string,
    ) => {
      if (!source.historyId) return;
      const latest = loadArticleHistory().find(history => history.id === source.historyId);
      if (!latest) return;
      if (publicationHistoryVersion(latest) !== source.historyVersion) {
        messageApi.warning("发布期间作品已修改，本次结果对应提交时的版本，最新修订仍保留原状态。");
        return;
      }
      updateArticleHistoryStatus(title, status, error, source.historyId);
    };
    const html = stripTitleDup(source.html, source.title);
    const coverMatch = html.match(/<img[^>]+src="([^"]+)"/);
    const coverImageUrl = source.coverImageUrl || coverMatch?.[1];
    const plainLines = String(html)
      .replace(/<[^>]+>/g, "\n")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const sections0 = JSON.stringify(
      plainLines.map((t, i) => ({
        section_index: 1000000 + i,
        text_content: t,
        section_type: 9,
        ad_available: false,
      })),
    );
    const composeInfo = JSON.stringify({
      list: plainLines.map((t, i) => ({
        blockIdx: i + 1,
        imgList: [],
        text: t,
      })),
    });
    let pubAccountName = account.name;
    setPubLoading(true);
    try {
      let cookie = account.cookie;
      let token = account.token;
      let claimSourceType: number | undefined;
      let isUserNoClaim: number | undefined;
      let copyrightType: number | undefined;
      let wechatTarget = "";
      if (platform === "wechat") {
        wechatTarget =
          pubWechatUsername ||
          (account.wechatAccounts || []).find((w) => w.kind !== "wxa")
            ?.username ||
          "";
        const auth = resolveWechatAuth(account, wechatTarget);
        cookie = auth.cookie || account.cookie;
        token = auth.token || account.token;
        const sub = (account.wechatAccounts || []).find(
          (w) => w.username === wechatTarget,
        );
        pubAccountName = sub?.nickname || wechatTarget || account.name;
        if (sub && sub.enabled === false) {
          messageApi.error("该公众号已停用，请先在账号中心启用");
          return;
        }
        const claim = wechatClaimConfig(sub?.contentDeclaration);
        claimSourceType = claim.claimSourceType;
        isUserNoClaim = claim.isUserNoClaim;
        copyrightType = sub?.copyrightType ?? 0;
        const rr = await window.wangaohui?.wechatRefreshSession({
          token,
          cookie,
          username: wechatTarget || undefined,
          accounts: account.wechatAccounts,
          currentUsername: account.currentUsername,
          fingerprint: account.fingerprint,
        });
        if (rr?.ok && rr.cookies) {
          cookie = rr.cookies;
          token = rr.token || token;
          const nextWechatAccounts = (account.wechatAccounts || []).map((w) =>
            w.username === wechatTarget
              ? {
                  ...w,
                  appid: rr.appid || w.appid,
                  token: rr.token || token,
                  cookies: rr.cookies || cookie,
                }
              : w,
          );
          saveAccount({
            ...account,
            cookie,
            token,
            lastRefresh: rr.lastRefresh,
            currentUsername: rr.currentUsername || wechatTarget || undefined,
            wechatAccounts: nextWechatAccounts,
          });
        } else {
          saveQueueItem({
            ...publishItem,
            platform: account.platform,
            account: pubAccountName,
            status: "失败",
            error: rr?.error || "切换公众号登录态失败",
          });
          updateResult(
            publishItem.title,
            "发布失败",
            rr?.error || "切换公众号登录态失败",
          );
          setPubOpen(false);
          refresh();
          messageApi.error(rr?.error || "切换公众号登录态失败");
          return;
        }
      }
      const r = await window.wangaohui?.platformPublish({
        platform,
        cookie,
        token,
        fingerprint: account.fingerprint,
        title: publishItem.title,
        content: html,
        sections0: "",
        composeInfo: "",
        coverImageUrl: coverImageUrl || undefined,
        saveDraftOnly: pubMode === "draft",
        wechatUsername: wechatTarget || undefined,
        claimExclusive: account.claimExclusive,
        contentDeclaration: account.contentDeclaration,
        bjhTtv: account.bjhTtv,
        bjhAiTts: account.bjhAiTts,
        bjhAigc: account.bjhAigc,
        claimSourceType,
        isUserNoClaim,
        copyrightType,
      });
      if (r?.ok && (r?.cookies || r?.token)) {
        const nextWechatAccounts = (account.wechatAccounts || []).map((w) =>
          w.username === wechatTarget
            ? {
                ...w,
                token: r.token || w.token,
                cookies: r.cookies || w.cookies,
              }
            : w,
        );
        saveAccount({
          ...account,
          cookie: r.cookies || cookie,
          token: r.token || token,
          lastRefresh: r.lastRefresh || new Date().toISOString(),
          currentUsername: wechatTarget || account.currentUsername,
          wechatAccounts: nextWechatAccounts,
        });
      }
      if (r?.ok) {
        saveQueueItem({
          ...publishItem,
          platform: account.platform,
          account: pubAccountName,
          status: pubMode === "draft" ? "已存草稿" : "已发布",
          error: undefined,
        });
        updateResult(
          publishItem.title,
          pubMode === "draft" ? "已存草稿" : "已发布",
        );
        if (pubMode === "publish") {
          try {
            addUsage("发布");
          } catch {
            messageApi.warning("发布已成功，统计记录保存失败");
          }
        }
        messageApi.success(
          pubMode === "draft"
            ? "已保存到平台草稿箱"
            : `发布成功（${r.method || "publish"}）`,
        );
      } else {
        saveQueueItem({
          ...publishItem,
          platform: account.platform,
          account: pubAccountName,
          status: "失败",
          error: r?.error || "发布失败",
        });
        updateResult(publishItem.title, "发布失败", r?.error || "发布失败");
        messageApi.error(r?.error || "发布失败");
      }
      setPubOpen(false);
      refresh();
    } catch (error) {
      const reason = error instanceof Error ? error.message : "发布失败";
      saveQueueItem({
        ...publishItem,
        platform: account.platform,
        account: pubAccountName,
        status: "失败",
        error: reason,
      });
      updateResult(publishItem.title, "发布失败", reason);
      setPubOpen(false);
      refresh();
      messageApi.error(reason);
    } finally {
      setPubLoading(false);
    }
  };

  return {
    pendingArticles,
    history,
    queue,
    publishFromHistory,
    editPending,
    refresh,
    messageApi,
    retry,
    deletePending,
    detailItem,
    setDetailItem,
    pubOpen,
    setPubOpen,
    confirmPlatformPublish,
    pubMode,
    pubLoading,
    pubItem,
    pubPlatform,
    setPubPlatform,
    setPubAccountId,
    accounts,
    pubAccountId,
    pubWechatUsername,
    setPubWechatUsername,
    setPubMode,
  };
}
