<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";

import logoUrl from "./assets/BEAVERlogo.png";
import {
  buildWsUrl,
  fetchBootstrap,
  postComment,
  resolveApiUrl,
  toggleReaction,
} from "./lib/api";
import type {
  BootstrapResponse,
  CommentItem,
  CreateCommentPayload,
  ParticipantItem,
  QuestionItem,
  ReactionType,
  StampAsset,
} from "./lib/types";
import { isWsEnvelope } from "./lib/types";
import { Icon } from "@iconify/vue";

// コンポーネントのインポート
import CommentInput from "./components/CommentInput.vue";
import IdentityScreen from "./components/IdentityScreen.vue";
import LoadingScreen from "./components/LoadingScreen.vue";
import MemberList from "./components/MemberList.vue";
import MessageList from "./components/MessageList.vue";
import MobileTopBar from "./components/MobileTopBar.vue";
import StampPanel from "./components/StampPanel.vue";

// Template logic moved to TemplateButtons.vue directly

const STORAGE_KEYS = {
  username: "beaver.frontend.username",
  realName: "beaver.frontend.realName",
  serverSessionId: "beaver.frontend.serverSessionId",
} as const;

// === State ===
const messages = ref<CommentItem[]>([]);
const stamps = ref<StampAsset[]>([]);
const participants = ref<ParticipantItem[]>([]);
const latestQuestion = ref<QuestionItem | null>(null);
const reactionTypes = ref<ReactionType[]>([]);

const username = ref("");
const realName = ref("");
const sessionName = ref("default");
const serverSessionId = ref("");
const ready = ref(false);
const bootstrapPending = ref(true);
const loadError = ref("");
const submitPending = ref(false);
const cooldownActive = ref(false);
const cooldownRemaining = ref(0);

// コンポーネントref（スクロール操作に使用）
const messageListRef = ref<InstanceType<typeof MessageList> | null>(null);

let cooldownIntervalId: number | null = null;
let reconnectTimeoutId: number | null = null;
let socket: WebSocket | null = null;
let destroyed = false;
let reconnectAttempts = 0;

const cooldownDuration = 3;
const stampAnimationDurationMs = 6000;

const showStampAnimations = ref(true);

const hasBootstrapped = computed<boolean>(
  () => serverSessionId.value.length > 0,
);

const APP_VIEWPORT_HEIGHT_CSS_VAR = "--app-viewport-height";

// 受信済みメッセージのIDを管理し、重複処理を防ぐ
const seenMessageIds = new Set<number>();

function readViewportHeight(): number {
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  return Math.max(0, Math.round(viewportHeight));
}

function syncAppViewportHeight(): void {
  document.documentElement.style.setProperty(
    APP_VIEWPORT_HEIGHT_CSS_VAR,
    `${readViewportHeight()}px`,
  );
}

// === セッション読み取り ===

function readSessionQuery(): string {
  const params = new URLSearchParams(window.location.search);
  return params.get("session")?.trim() ?? "";
}

// === LocalStorage ===

function clearStoredIdentity(): void {
  localStorage.removeItem(STORAGE_KEYS.username);
  localStorage.removeItem(STORAGE_KEYS.realName);
  localStorage.removeItem(STORAGE_KEYS.serverSessionId);
}

function syncStoredIdentity(currentServerSessionId: string): void {
  const storedName = localStorage.getItem(STORAGE_KEYS.username);
  const storedRealName = localStorage.getItem(STORAGE_KEYS.realName);
  const storedSessionId = localStorage.getItem(STORAGE_KEYS.serverSessionId);

  if (
    storedName !== null &&
    storedRealName !== null &&
    storedSessionId === currentServerSessionId
  ) {
    username.value = storedName;
    realName.value = storedRealName;
    ready.value = true;
    return;
  }

  clearStoredIdentity();
  username.value = "";
  realName.value = "";
  ready.value = false;
}

function persistIdentity(): void {
  localStorage.setItem(STORAGE_KEYS.username, username.value);
  localStorage.setItem(STORAGE_KEYS.realName, realName.value);
  localStorage.setItem(STORAGE_KEYS.serverSessionId, serverSessionId.value);
}

// === WebSocket ===

function clearReconnectTimer(): void {
  if (reconnectTimeoutId !== null) {
    window.clearTimeout(reconnectTimeoutId);
    reconnectTimeoutId = null;
  }
}

function disconnectWebSocket(): void {
  clearReconnectTimer();
  if (socket === null) return;
  socket.onclose = null;
  socket.onmessage = null;
  socket.onerror = null;
  if (
    socket.readyState === WebSocket.OPEN ||
    socket.readyState === WebSocket.CONNECTING
  ) {
    socket.close();
  }
  socket = null;
}

function scheduleReconnect(): void {
  if (destroyed || reconnectTimeoutId !== null || bootstrapPending.value)
    return;
  reconnectAttempts += 1;
  const delayMs = Math.min(5000, reconnectAttempts * 1000);
  reconnectTimeoutId = window.setTimeout(() => {
    reconnectTimeoutId = null;
    void loadBootstrap();
  }, delayMs);
}

function connectWebSocket(): void {
  disconnectWebSocket();
  const ws = new WebSocket(
    buildWsUrl(
      sessionName.value,
      username.value || undefined,
      realName.value || undefined,
    ),
  );

  ws.onopen = () => {
    reconnectAttempts = 0;
  };

  ws.onerror = () => {
    ws.close();
  };

  ws.onclose = () => {
    socket = null;
    scheduleReconnect();
  };

  ws.onmessage = (event: MessageEvent<string>) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(event.data) as unknown;
    } catch {
      return;
    }

    if (!isWsEnvelope(parsed)) return;

    // comment.created
    if (parsed.type === "comment.created") {
      if (parsed.payload.session !== sessionName.value) return;
      appendMessage(parsed.payload);
    }
    // question.created: 最新質問を上書き
    else if (parsed.type === "question.created") {
      if (parsed.payload.session !== sessionName.value) return;
      latestQuestion.value = parsed.payload;
    }
    // presence.updated: 参加者リスト更新
    else if (parsed.type === "presence.updated") {
      if (parsed.payload.session !== sessionName.value) return;
      participants.value = [...parsed.payload.participants];
    }
    // comment.reactions.updated: リアクション更新
    else if (parsed.type === "comment.reactions.updated") {
      if (parsed.payload.session !== sessionName.value) return;
      const idx = messages.value.findIndex(
        (m) => m.id === parsed.payload.commentId,
      );
      if (idx !== -1) {
        messages.value = messages.value.map((m) =>
          m.id === parsed.payload.commentId
            ? { ...m, reactions: parsed.payload.reactions }
            : m,
        );
      }
    }
  };

  socket = ws;
}

// === Bootstrap ===

async function loadBootstrap(): Promise<void> {
  bootstrapPending.value = true;
  loadError.value = "";
  disconnectWebSocket();

  try {
    const response: BootstrapResponse =
      await fetchBootstrap(readSessionQuery());
    serverSessionId.value = response.serverSessionId;
    sessionName.value = response.session;

    // スタンプは履歴に残さないためフィルタリング
    const filteredMessages = response.messages.filter(
      (m) => m.stampPath === null,
    );
    messages.value = [...filteredMessages];

    // 処理済みIDを記録
    seenMessageIds.clear();
    filteredMessages.forEach((m) => seenMessageIds.add(m.id));

    stamps.value = [...response.stamps];
    participants.value = [...response.participants];
    reactionTypes.value = [...response.reactionTypes];

    // 質問は最新1件のみ保持
    const qs = response.questions;
    latestQuestion.value = qs.length > 0 ? (qs[qs.length - 1] ?? null) : null;

    syncStoredIdentity(response.serverSessionId);
    reconnectAttempts = 0;
    await nextTick();
    void scrollToBottom();
    connectWebSocket();
  } catch (error) {
    loadError.value =
      error instanceof Error
        ? error.message
        : "初期データの取得に失敗しました。";
  } finally {
    bootstrapPending.value = false;
  }
}

// === メッセージ操作 ===

function resolveStampPath(path: string | null): string {
  return path === null ? "" : resolveApiUrl(path);
}

function appendMessage(message: CommentItem): void {
  if (seenMessageIds.has(message.id)) return;
  seenMessageIds.add(message.id);

  if (message.stampPath !== null) {
    // スタンプの場合は履歴には追加せずアニメーションとして表示する
    showStampAnimation(message);
    return;
  }

  messages.value = [...messages.value, message];
  void scrollToBottom();
}

type ActiveStamp = CommentItem & {
  key: string;
  leftPercent: number;
  bottomPercent: number;
};

const activeStamps = ref<ActiveStamp[]>([]);
const stampRemovalTimeoutIds = new Map<string, number>();
let stampAnimationSequence = 0;

function createStampPosition(): Pick<
  ActiveStamp,
  "leftPercent" | "bottomPercent"
> {
  return {
    leftPercent: Math.random() * 60 + 20,
    bottomPercent: Math.random() * 40 + 20,
  };
}

function clearStampRemovalTimeout(key: string): void {
  const timeoutId = stampRemovalTimeoutIds.get(key);
  if (timeoutId === undefined) return;
  window.clearTimeout(timeoutId);
  stampRemovalTimeoutIds.delete(key);
}

function clearStampRemovalTimeouts(): void {
  stampRemovalTimeoutIds.forEach((timeoutId) => {
    window.clearTimeout(timeoutId);
  });
  stampRemovalTimeoutIds.clear();
}

function removeActiveStamp(key: string): void {
  clearStampRemovalTimeout(key);
  activeStamps.value = activeStamps.value.filter((stamp) => stamp.key !== key);
}

function showStampAnimation(message: CommentItem): void {
  stampAnimationSequence += 1;
  const key = `${message.id}-${stampAnimationSequence}`;
  activeStamps.value = [
    ...activeStamps.value,
    {
      ...message,
      key,
      ...createStampPosition(),
    },
  ];
  const timeoutId = window.setTimeout(() => {
    removeActiveStamp(key);
  }, stampAnimationDurationMs);
  stampRemovalTimeoutIds.set(key, timeoutId);
}

async function scrollToBottom(): Promise<void> {
  await nextTick();
  const el = messageListRef.value?.listWrapper;
  if (el !== null && el !== undefined) el.scrollTop = el.scrollHeight;
}

// === 送信処理 ===

async function submitComment(
  payload: CreateCommentPayload,
): Promise<CommentItem> {
  submitPending.value = true;
  try {
    return await postComment(payload);
  } finally {
    submitPending.value = false;
  }
}

async function sendComment(text: string): Promise<void> {
  if (!ready.value || text.length === 0 || submitPending.value) return;

  try {
    const created = await submitComment({
      session: sessionName.value,
      name: username.value,
      realName: realName.value,
      text,
      stamp: null,
    });
    appendMessage(created);
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "コメント送信に失敗しました。",
    );
  }
}

// リアクションをトグル
async function handleToggleReaction(
  commentId: number,
  reactionKey: string,
): Promise<void> {
  if (!ready.value) return;
  try {
    await toggleReaction({
      session: sessionName.value,
      commentId,
      reactionKey,
      name: username.value,
      realName: realName.value,
    });
  } catch (err) {
    console.error("Failed to toggle reaction:", err);
    window.alert("リアクションに失敗しました。");
  }
}

// 定型文を即時送信
async function sendTemplate(text: string): Promise<void> {
  if (!ready.value || submitPending.value) return;
  try {
    const created = await submitComment({
      session: sessionName.value,
      name: username.value,
      realName: realName.value,
      text,
      stamp: null,
    });
    appendMessage(created);
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "送信に失敗しました。",
    );
  }
}

// AI質問ショートカットを即時送信
async function sendQuestion(): Promise<void> {
  if (!ready.value || submitPending.value || latestQuestion.value === null)
    return;
  await sendTemplate(latestQuestion.value.text);
}

// スタンプクールダウン
function clearCooldownInterval(): void {
  if (cooldownIntervalId !== null) {
    window.clearInterval(cooldownIntervalId);
    cooldownIntervalId = null;
  }
}

function startCooldown(): void {
  clearCooldownInterval();
  cooldownActive.value = true;
  cooldownRemaining.value = cooldownDuration;
  const tickMs = 100;
  cooldownIntervalId = window.setInterval(() => {
    cooldownRemaining.value = Math.max(
      0,
      cooldownRemaining.value - tickMs / 1000,
    );
    if (cooldownRemaining.value <= 0) {
      clearCooldownInterval();
      cooldownActive.value = false;
    }
  }, tickMs);
}

async function sendStamp(stampName: string): Promise<void> {
  if (!ready.value || cooldownActive.value || submitPending.value) return;
  try {
    const created = await submitComment({
      session: sessionName.value,
      name: username.value,
      realName: realName.value,
      text: "",
      stamp: stampName,
    });
    appendMessage(created);
    startCooldown();
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "スタンプ送信に失敗しました。",
    );
  }
}

// === 名前入力（IdentityScreen から受け取る）===

function handleSaveName(displayName: string, actualName: string): void {
  username.value = displayName;
  realName.value = actualName;
  ready.value = true;
  persistIdentity();
}

// === ライフサイクル ===

watch(ready, async (value) => {
  if (!value) return;
  await nextTick();
  void scrollToBottom();
});

onMounted(() => {
  syncAppViewportHeight();
  window.addEventListener("resize", syncAppViewportHeight);
  window.addEventListener("orientationchange", syncAppViewportHeight);
  window.visualViewport?.addEventListener("resize", syncAppViewportHeight);
  void loadBootstrap();
});

onBeforeUnmount(() => {
  destroyed = true;
  window.removeEventListener("resize", syncAppViewportHeight);
  window.removeEventListener("orientationchange", syncAppViewportHeight);
  window.visualViewport?.removeEventListener("resize", syncAppViewportHeight);
  document.documentElement.style.removeProperty(APP_VIEWPORT_HEIGHT_CSS_VAR);
  clearCooldownInterval();
  clearStampRemovalTimeouts();
  activeStamps.value = [];
  disconnectWebSocket();
});
</script>

<template>
  <div class="beaver-root">
    <!-- ロード中 / エラー画面 -->
    <LoadingScreen
      v-if="bootstrapPending && !hasBootstrapped"
      :logo-url="logoUrl"
      :load-error="''"
      @retry="loadBootstrap"
    />
    <LoadingScreen
      v-else-if="loadError.length > 0 && !hasBootstrapped"
      :logo-url="logoUrl"
      :load-error="loadError"
      @retry="loadBootstrap"
    />

    <!-- 名前入力画面 -->
    <IdentityScreen
      v-else-if="!ready"
      :logo-url="logoUrl"
      @save="handleSaveName"
    />

    <!-- メイン画面 -->
    <div v-else class="beaver-app">
      <!--
        スマホ用: 上部メンバートグルバー
        PC では非表示（CSS で制御）
      -->
      <MobileTopBar class="mobile-only" :participants="participants" />

      <!-- 左ペイン: スタンプ -->
      <aside class="beaver-stamp-sidebar pc-only">
        <p class="beaver-stamp-title">
          <Icon icon="mdi:sticker-emoji" class="mr-1" style="vertical-align: -0.125em;" /> スタンプ
        </p>
        <StampPanel
          :stamps="stamps"
          :cooldown-active="cooldownActive"
          :cooldown-remaining="cooldownRemaining"
          :cooldown-duration="cooldownDuration"
          :disabled="submitPending"
          :resolve-stamp-path="resolveStampPath"
          :show-stamp-animations="showStampAnimations"
          @send="sendStamp"
          @toggle-animations="showStampAnimations = !showStampAnimations"
        />
      </aside>

      <!-- 中ペイン: メッセージ一覧 + 入力エリア -->
      <main class="beaver-main">
        <!-- メッセージ一覧 -->
        <MessageList
          ref="messageListRef"
          :messages="messages"
          :load-error="loadError"
          :reaction-types="reactionTypes"
          :resolve-stamp-path="resolveStampPath"
          @toggle-reaction="handleToggleReaction"
        />

        <!-- コメント入力エリア（定型文と質問が上、入力欄が下） -->
        <CommentInput
          :latest-question="latestQuestion"
          :submit-pending="submitPending"
          :stamps="stamps"
          :cooldown-active="cooldownActive"
          :cooldown-remaining="cooldownRemaining"
          :cooldown-duration="cooldownDuration"
          :resolve-stamp-path="resolveStampPath"
          :show-stamp-animations="showStampAnimations"
          @send-comment="sendComment"
          @send-template="sendTemplate"
          @send-question="sendQuestion"
          @send-stamp="sendStamp"
          @toggle-stamp-animations="showStampAnimations = !showStampAnimations"
        />
      </main>

      <!--
        右サイドバー: メンバーリスト
        PC のみ表示（CSS で制御）
      -->
      <aside class="beaver-sidebar pc-only">
        <div class="beaver-sidebar-header">
          <img :src="logoUrl" alt="BEAVER" class="beaver-sidebar-logo" />
        </div>
        <MemberList :participants="participants" />
      </aside>

      <!-- スタンプアニメーション用オーバーレイ -->
      <div class="stamp-animation-layer" :class="{ 'is-hidden': !showStampAnimations }">
        <transition-group name="stamp-pop">
          <div
            v-for="stamp in activeStamps"
            :key="stamp.key"
            class="animated-stamp"
            :style="{
              left: `${stamp.leftPercent}%`,
              bottom: `${stamp.bottomPercent}%`,
              '--stamp-animation-duration': `${stampAnimationDurationMs}ms`,
            }"
          >
            <img :src="resolveStampPath(stamp.stampPath)" alt="stamp" />
            <span class="animated-stamp-sender">{{ stamp.name }}</span>
          </div>
        </transition-group>
      </div>
    </div>
  </div>
</template>
