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

// 定型文一覧（即時送信）
const TEMPLATE_OPTIONS: string[] = [
  "こんにちは",
  "わかりました",
  "スライドを一つ戻してください",
  "作業時間を延長して欲しいです",
  "ゆっくりお願いします",
  "もう一度説明をお願いします",
  "ここをもう少し詳しく教えてください",
];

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

const msg = ref("");
const nameInput = ref("");
const realNameInput = ref("");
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

const listWrapper = ref<HTMLElement | null>(null);
const msgInput = ref<HTMLTextAreaElement | null>(null);

let cooldownIntervalId: number | null = null;
let reconnectTimeoutId: number | null = null;
let socket: WebSocket | null = null;
let destroyed = false;
let reconnectAttempts = 0;

const cooldownDuration = 5;

const hasBootstrapped = computed<boolean>(
  () => serverSessionId.value.length > 0,
);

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
    nameInput.value = storedName;
    realNameInput.value = storedRealName;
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
    messages.value = [...response.messages];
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
  if (messages.value.some((m) => m.id === message.id)) return;
  messages.value = [...messages.value, message];
  void scrollToBottom();
}

async function scrollToBottom(): Promise<void> {
  await nextTick();
  const el = listWrapper.value;
  if (el !== null) el.scrollTop = el.scrollHeight;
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

async function sendComment(): Promise<void> {
  const text = msg.value.trim();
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
    msg.value = "";
    await nextTick();
    msgInput.value?.focus();
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "コメント送信に失敗しました。",
    );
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

const overlayHeightPercent = computed<number>(() => {
  return Math.max(
    0,
    Math.min(100, (cooldownRemaining.value / cooldownDuration) * 100),
  );
});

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

// === 名前入力 ===

function saveName(): void {
  const displayName = nameInput.value.trim();
  const actualName = realNameInput.value.trim();
  if (displayName.length === 0 || actualName.length === 0) {
    window.alert("ニックネームと本名を入力してください。");
    return;
  }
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
  void loadBootstrap();
});

onBeforeUnmount(() => {
  destroyed = true;
  clearCooldownInterval();
  disconnectWebSocket();
});
</script>

<template>
  <div class="beaver-root">
    <!-- ロード中 -->
    <div
      v-if="bootstrapPending && !hasBootstrapped"
      class="beaver-loading-screen"
    >
      <div class="beaver-loading-card">
        <img :src="logoUrl" alt="BEAVER Logo" class="beaver-screen-logo" />
        <p>コメント画面を読み込んでいます...</p>
      </div>
    </div>

    <!-- エラー画面 -->
    <div
      v-else-if="loadError.length > 0 && !hasBootstrapped"
      class="beaver-loading-screen"
    >
      <div class="beaver-loading-card">
        <img :src="logoUrl" alt="BEAVER Logo" class="beaver-screen-logo" />
        <p class="beaver-error-text">{{ loadError }}</p>
        <button type="button" class="beaver-retry-btn" @click="loadBootstrap">
          再読み込み
        </button>
      </div>
    </div>

    <!-- 名前入力画面 -->
    <div v-else-if="!ready" class="beaver-identity-screen">
      <div class="beaver-identity-card">
        <img :src="logoUrl" alt="BEAVER Logo" class="beaver-screen-logo" />
        <h2 class="beaver-screen-title">名前を入力してください</h2>
        <input
          v-model.trim="nameInput"
          type="text"
          placeholder="ニックネーム（表示用）"
          class="beaver-screen-input"
          @keyup.enter="saveName"
        />
        <input
          v-model.trim="realNameInput"
          type="text"
          placeholder="本名（記録用）"
          class="beaver-screen-input"
          @keyup.enter="saveName"
        />
        <button type="button" class="beaver-screen-submit" @click="saveName">
          OK
        </button>
      </div>
    </div>

    <!-- メイン画面（2カラム） -->
    <div v-else class="beaver-app">
      <!-- ── 左ペイン: メッセージ一覧 ── -->
      <main class="beaver-main">
        <!-- エラー表示 -->
        <div v-if="loadError.length > 0" class="beaver-inline-error">
          {{ loadError }}
        </div>

        <!-- メッセージ一覧 -->
        <div ref="listWrapper" class="comment-list-wrapper">
          <ul v-if="messages.length > 0" class="message-list">
            <li
              v-for="message in messages"
              :key="message.id"
              class="message-card"
            >
              <div class="message-header">
                <strong class="message-name">{{ message.name }}</strong>
                <span class="message-time">{{ message.time }}</span>
              </div>
              <!-- スタンプ -->
              <div v-if="message.stampPath !== null" class="message-stamp">
                <img
                  :src="resolveStampPath(message.stampPath)"
                  :alt="message.stamp ?? 'stamp'"
                  class="message-stamp-image"
                />
              </div>
              <!-- テキスト -->
              <p v-else class="message-text">{{ message.text }}</p>
            </li>
          </ul>
          <div v-else class="beaver-empty-state">
            まだコメントはありません。
          </div>
        </div>

        <!-- ── 送信エリア（左下固定） ── -->
        <div class="beaver-bottom-area">
          <!-- AI質問ショートカット（最新1件） -->
          <div v-if="latestQuestion !== null" class="beaver-question-bar">
            <span class="beaver-question-badge">💡 AI質問</span>
            <button
              type="button"
              class="beaver-question-btn"
              :disabled="submitPending"
              @click="sendQuestion"
            >
              {{ latestQuestion.text }}
            </button>
          </div>

          <!-- テキスト入力＋送信 -->
          <form class="beaver-input-row" @submit.prevent="sendComment">
            <textarea
              ref="msgInput"
              v-model.trim="msg"
              class="beaver-textarea"
              placeholder="コメントを入力... (Ctrl+Enter で送信)"
              rows="2"
              @keydown.ctrl.enter.prevent="sendComment"
            />
            <button
              type="submit"
              class="beaver-send-btn"
              :disabled="submitPending || msg.length === 0"
            >
              送信
            </button>
          </form>
        </div>
      </main>

      <!-- ── 右ペイン: サイドバー ── -->
      <aside class="beaver-sidebar">
        <!-- ロゴ -->
        <div class="beaver-sidebar-header">
          <img :src="logoUrl" alt="BEAVER" class="beaver-sidebar-logo" />
        </div>

        <!-- メンバー一覧 -->
        <section class="beaver-sidebar-section">
          <h3 class="beaver-sidebar-title">👥 メンバー</h3>
          <ul class="beaver-member-list">
            <li
              v-for="p in participants"
              :key="p.name"
              class="beaver-member-item"
            >
              <span class="beaver-member-avatar">{{
                p.name.charAt(0).toUpperCase()
              }}</span>
              <span class="beaver-member-name">{{ p.name }}</span>
              <span v-if="p.connectionCount > 1" class="beaver-member-count"
                >×{{ p.connectionCount }}</span
              >
            </li>
            <li v-if="participants.length === 0" class="beaver-member-empty">
              接続中のメンバーなし
            </li>
          </ul>
        </section>

        <!-- 定型文（即時送信ボタン群） -->
        <section class="beaver-sidebar-section">
          <h3 class="beaver-sidebar-title">📝 定型文</h3>
          <div class="beaver-template-grid">
            <button
              v-for="tmpl in TEMPLATE_OPTIONS"
              :key="tmpl"
              type="button"
              class="beaver-template-btn"
              :disabled="submitPending"
              @click="sendTemplate(tmpl)"
            >
              {{ tmpl }}
            </button>
          </div>
        </section>

        <!-- スタンプ（常時表示） -->
        <section class="beaver-sidebar-section">
          <h3 class="beaver-sidebar-title">🎨 スタンプ</h3>
          <div class="beaver-stamp-area">
            <button
              v-for="stamp in stamps"
              :key="stamp.name"
              type="button"
              class="beaver-stamp"
              :disabled="cooldownActive || submitPending"
              :title="stamp.name"
              @click="sendStamp(stamp.name)"
            >
              <img
                :src="resolveStampPath(stamp.path)"
                :alt="stamp.name"
                class="beaver-stamp-image"
              />
            </button>

            <!-- クールダウンオーバーレイ -->
            <div v-show="cooldownActive" class="beaver-stamp-overlay">
              <div
                class="beaver-stamp-overlay-fill"
                :style="{ height: `${overlayHeightPercent}%` }"
              />
              <span>{{ Math.ceil(cooldownRemaining) }}</span>
            </div>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>
