import { onBeforeUnmount, watch, type Ref } from "vue";
import type {
  CommentAttentionItem,
  UserActionLogEventPayload,
} from "../lib/types";

// 受動的注目シグナルの計測。
// しおり（能動的注目）に加え、コメント単位の「無意識的な注目」を検出するために
// viewport 滞在時間・ホバー滞在時間・クリック・テキスト選択・スクロール到達率・離脱を収集する。
// 高頻度イベントはクライアント側で集約し、定期 flush で 1 リクエストにまとめて送る。
// 送信はログイン済みのときだけ（未ログイン/readonly では一切起動しない）。

interface AttentionTrackingOptions {
  // ログイン済みか（true の間だけ計測・送信する）
  enabled: Ref<boolean>;
  // 通常送信（認証必須エンドポイント）
  emit: (event: UserActionLogEventPayload) => void;
  // ページ離脱など unload 中の最終送信（keepalive）
  emitFinal: (event: UserActionLogEventPayload) => void;
  flushIntervalMs?: number;
}

const DEFAULT_FLUSH_INTERVAL_MS = 8000;
const SCROLL_THROTTLE_MS = 250;
const SELECTION_DEBOUNCE_MS = 500;
const MAX_CONTINUOUS_HOVER_MS = 5000;
const MAX_ATTENTION_ITEMS = 100;
const MAX_SELECTION_TEXT = 200;
const INTERSECTION_THRESHOLDS = [0, 0.25, 0.5, 0.75, 1];

function now(): number {
  return performance.now();
}

function commentIdOf(element: Element | null, root: HTMLElement): number | null {
  let node: Element | null = element;
  while (node !== null && node !== root) {
    if (node instanceof HTMLElement && node.dataset.messageId !== undefined) {
      const id = Number(node.dataset.messageId);
      return Number.isInteger(id) && id > 0 ? id : null;
    }
    node = node.parentElement;
  }
  return null;
}

export function useAttentionTracking(options: AttentionTrackingOptions): {
  bindList: (element: HTMLElement | null) => void;
} {
  const flushIntervalMs = options.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS;

  // コメント単位の累積
  const accumVisibleMs = new Map<number, number>();
  const accumHoverMs = new Map<number, number>();
  const maxRatio = new Map<number, number>();
  const visibleStart = new Map<number, number>();
  const currentRatio = new Map<number, number>();

  let hoverCommentId: number | null = null;
  let hoverStart = 0;
  let hoverContributionMs = 0;
  let lastPointerType = "mouse";

  // スクロール
  let scrollMaxReach = 0;
  let lastScrollHandledAt = 0;
  let lastFlushAt = now();

  let listEl: HTMLElement | null = null;
  let observer: IntersectionObserver | null = null;
  let mutationObserver: MutationObserver | null = null;
  const observedEls = new Set<Element>();

  let flushTimer: number | null = null;
  let selectionTimer: number | null = null;
  let running = false;

  function finalizeVisible(commentId: number): void {
    const start = visibleStart.get(commentId);
    if (start === undefined) return;
    accumVisibleMs.set(
      commentId,
      (accumVisibleMs.get(commentId) ?? 0) + (now() - start),
    );
    visibleStart.delete(commentId);
  }

  function finalizeHover(): void {
    if (hoverCommentId === null) return;
    const remainingMs = Math.max(0, MAX_CONTINUOUS_HOVER_MS - hoverContributionMs);
    const contributionMs = Math.min(now() - hoverStart, remainingMs);
    accumHoverMs.set(
      hoverCommentId,
      (accumHoverMs.get(hoverCommentId) ?? 0) + contributionMs,
    );
    hoverCommentId = null;
    hoverContributionMs = 0;
  }

  function lastVisibleCommentId(): number | null {
    let max: number | null = null;
    for (const id of visibleStart.keys()) {
      if (max === null || id > max) max = id;
    }
    return max;
  }

  function buildAttentionItems(): CommentAttentionItem[] {
    const ids = new Set<number>([
      ...accumVisibleMs.keys(),
      ...accumHoverMs.keys(),
    ]);
    const items: CommentAttentionItem[] = [];
    for (const commentId of ids) {
      const visibleMs = Math.round(accumVisibleMs.get(commentId) ?? 0);
      const hoverMs = Math.round(accumHoverMs.get(commentId) ?? 0);
      if (visibleMs <= 0 && hoverMs <= 0) continue;
      items.push({
        commentId,
        visibleMs,
        hoverMs,
        maxIntersectionRatio: Math.round((maxRatio.get(commentId) ?? 0) * 100) / 100,
      });
    }
    items.sort((a, b) => b.visibleMs - a.visibleMs);
    return items.slice(0, MAX_ATTENTION_ITEMS);
  }

  function collectAndReset(): {
    items: CommentAttentionItem[];
    scrollY: number;
    reachRatio: number;
    dwellMs: number;
  } {
    const at = now();
    // 継続中の可視・ホバーを締めて、引き続き計測できるよう開始時刻を更新する。
    for (const [commentId, start] of visibleStart) {
      accumVisibleMs.set(
        commentId,
        (accumVisibleMs.get(commentId) ?? 0) + (at - start),
      );
      visibleStart.set(commentId, at);
    }
    if (hoverCommentId !== null) {
      const remainingMs = Math.max(0, MAX_CONTINUOUS_HOVER_MS - hoverContributionMs);
      const contributionMs = Math.min(at - hoverStart, remainingMs);
      accumHoverMs.set(
        hoverCommentId,
        (accumHoverMs.get(hoverCommentId) ?? 0) + contributionMs,
      );
      hoverContributionMs += contributionMs;
      hoverStart = at;
    }

    const items = buildAttentionItems();
    const dwellMs = Math.round(at - lastFlushAt);
    const scrollY = listEl?.scrollTop ?? 0;
    const reachRatio = Math.round(scrollMaxReach * 100) / 100;

    accumVisibleMs.clear();
    accumHoverMs.clear();
    maxRatio.clear();
    lastFlushAt = at;
    scrollMaxReach = currentReachRatio();

    return { items, scrollY, reachRatio, dwellMs };
  }

  function flush(final: boolean): void {
    if (!options.enabled.value) return;
    const send = final ? options.emitFinal : options.emit;
    const { items, scrollY, reachRatio, dwellMs } = collectAndReset();

    if (items.length > 0) {
      send({ eventType: "comment_attention", metadata: { items } });
    }
    if (listEl !== null) {
      send({
        eventType: "scroll_depth",
        metadata: { scrollY: Math.round(scrollY), reachRatio, dwellMs },
      });
    }
  }

  function currentReachRatio(): number {
    if (listEl === null) return 0;
    const denom = listEl.scrollHeight;
    if (denom <= 0) return 0;
    const reach = (listEl.scrollTop + listEl.clientHeight) / denom;
    return Math.min(1, Math.max(0, reach));
  }

  // === リスナ ===
  function handleIntersections(entries: IntersectionObserverEntry[]): void {
    for (const entry of entries) {
      const target = entry.target;
      if (!(target instanceof HTMLElement)) continue;
      const id = Number(target.dataset.messageId);
      if (!Number.isInteger(id) || id <= 0) continue;
      const ratio = entry.intersectionRatio;
      currentRatio.set(id, ratio);
      if (entry.isIntersecting && ratio > 0) {
        if (!visibleStart.has(id)) visibleStart.set(id, now());
        maxRatio.set(id, Math.max(maxRatio.get(id) ?? 0, ratio));
      } else {
        finalizeVisible(id);
      }
    }
  }

  function observeElement(element: Element): void {
    if (observer === null || observedEls.has(element)) return;
    observer.observe(element);
    observedEls.add(element);
  }

  function observeAll(): void {
    if (listEl === null) return;
    listEl
      .querySelectorAll<HTMLElement>("[data-message-id]")
      .forEach(observeElement);
  }

  const handlePointerDown = (event: Event): void => {
    if (event instanceof PointerEvent) lastPointerType = event.pointerType || "mouse";
  };

  const handleMouseOver = (event: Event): void => {
    if (listEl === null || !(event.target instanceof Element)) return;
    const id = commentIdOf(event.target, listEl);
    if (id === hoverCommentId) return;
    finalizeHover();
    if (id !== null) {
      hoverCommentId = id;
      hoverStart = now();
      hoverContributionMs = 0;
      const mouse = event as MouseEvent;
      options.emit({
        eventType: "message_card_hovered",
        targetType: "comment",
        targetId: id,
        metadata: {
          x: Math.round(mouse.clientX),
          y: Math.round(mouse.clientY),
          pointerType: lastPointerType,
        },
      });
    }
  };

  const handleMouseLeave = (): void => {
    finalizeHover();
  };

  const handleClick = (event: Event): void => {
    if (listEl === null || !(event.target instanceof Element)) return;
    const id = commentIdOf(event.target, listEl);
    if (id === null) return;
    const mouse = event as MouseEvent;
    options.emit({
      eventType: "comment_clicked",
      targetType: "comment",
      targetId: id,
      metadata: {
        x: Math.round(mouse.clientX),
        y: Math.round(mouse.clientY),
        pointerType: lastPointerType,
      },
    });
  };

  const handleScroll = (): void => {
    const at = now();
    if (at - lastScrollHandledAt < SCROLL_THROTTLE_MS) return;
    lastScrollHandledAt = at;
    scrollMaxReach = Math.max(scrollMaxReach, currentReachRatio());
  };

  const handleSelectionChange = (): void => {
    if (selectionTimer !== null) window.clearTimeout(selectionTimer);
    selectionTimer = window.setTimeout(() => {
      selectionTimer = null;
      if (listEl === null) return;
      const selection = window.getSelection();
      if (selection === null || selection.isCollapsed) return;
      const text = selection.toString().trim();
      if (text.length === 0) return;
      const anchor = selection.anchorNode;
      const anchorEl =
        anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
      const id = commentIdOf(anchorEl, listEl);
      if (id === null) return;
      options.emit({
        eventType: "comment_text_selected",
        targetType: "comment",
        targetId: id,
        metadata: {
          selectionLength: text.length,
          text: text.slice(0, MAX_SELECTION_TEXT),
        },
      });
    }, SELECTION_DEBOUNCE_MS);
  };

  const handleVisibilityChange = (): void => {
    if (document.visibilityState === "hidden") {
      finalizeHover();
      for (const id of [...visibleStart.keys()]) finalizeVisible(id);
      flush(true);
      options.emitFinal({
        eventType: "page_exit",
        metadata: { reason: "hidden", lastVisibleCommentId: lastVisibleCommentId() },
      });
    } else {
      // 復帰時は計測を再開する。
      lastFlushAt = now();
      for (const [id, ratio] of currentRatio) {
        if (ratio > 0 && !visibleStart.has(id)) visibleStart.set(id, now());
      }
    }
  };

  const handleBeforeUnload = (): void => {
    finalizeHover();
    for (const id of [...visibleStart.keys()]) finalizeVisible(id);
    flush(true);
    options.emitFinal({
      eventType: "page_exit",
      metadata: {
        reason: "beforeunload",
        lastVisibleCommentId: lastVisibleCommentId(),
      },
    });
  };

  function attachListListeners(element: HTMLElement): void {
    observer = new IntersectionObserver(handleIntersections, {
      root: element,
      threshold: INTERSECTION_THRESHOLDS,
    });
    observeAll();
    mutationObserver = new MutationObserver(() => observeAll());
    mutationObserver.observe(element, { childList: true, subtree: true });

    element.addEventListener("pointerdown", handlePointerDown, { passive: true });
    element.addEventListener("mouseover", handleMouseOver, { passive: true });
    element.addEventListener("mouseleave", handleMouseLeave, { passive: true });
    element.addEventListener("click", handleClick);
    element.addEventListener("scroll", handleScroll, { passive: true });
  }

  function detachListListeners(element: HTMLElement): void {
    observer?.disconnect();
    observer = null;
    mutationObserver?.disconnect();
    mutationObserver = null;
    observedEls.clear();
    element.removeEventListener("pointerdown", handlePointerDown);
    element.removeEventListener("mouseover", handleMouseOver);
    element.removeEventListener("mouseleave", handleMouseLeave);
    element.removeEventListener("click", handleClick);
    element.removeEventListener("scroll", handleScroll);
  }

  function start(): void {
    if (running) return;
    running = true;
    lastFlushAt = now();
    document.addEventListener("selectionchange", handleSelectionChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handleBeforeUnload);
    // タブ非表示中は定期 flush を行わない（hidden 遷移時に最終 flush 済み）。
    flushTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") flush(false);
    }, flushIntervalMs);
    if (listEl !== null) attachListListeners(listEl);
  }

  function stop(finalFlush: boolean): void {
    if (!running) return;
    running = false;
    if (flushTimer !== null) {
      window.clearInterval(flushTimer);
      flushTimer = null;
    }
    if (selectionTimer !== null) {
      window.clearTimeout(selectionTimer);
      selectionTimer = null;
    }
    document.removeEventListener("selectionchange", handleSelectionChange);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    window.removeEventListener("beforeunload", handleBeforeUnload);
    window.removeEventListener("pagehide", handleBeforeUnload);
    if (listEl !== null) detachListListeners(listEl);
    finalizeHover();
    for (const id of [...visibleStart.keys()]) finalizeVisible(id);
    if (finalFlush) flush(false);
    // 状態をリセット
    accumVisibleMs.clear();
    accumHoverMs.clear();
    maxRatio.clear();
    visibleStart.clear();
    currentRatio.clear();
    scrollMaxReach = 0;
  }

  function bindList(element: HTMLElement | null): void {
    if (element === listEl) return;
    if (running && listEl !== null) detachListListeners(listEl);
    listEl = element;
    if (running && listEl !== null) attachListListeners(listEl);
  }

  watch(
    options.enabled,
    (enabled) => {
      if (enabled) start();
      else stop(true);
    },
    { immediate: true },
  );

  onBeforeUnmount(() => stop(true));

  return { bindList };
}
