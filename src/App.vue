<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type CSSProperties,
} from "vue";

import logoUrl from "./assets/BEAVERlogo.png";
import stampIconUrl from "./assets/stamp-icon.png";
import templateIconUrl from "./assets/template-icon.png";
import { buildWsUrl, fetchBootstrap, postComment, resolveApiUrl } from "./lib/api";
import type {
  BootstrapResponse,
  CommentItem,
  CreateCommentPayload,
  StampAsset,
} from "./lib/types";
import { isWsEnvelope } from "./lib/types";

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

const messages = ref<CommentItem[]>([]);
const stamps = ref<StampAsset[]>([]);
const msg = ref("");
const nameInput = ref("");
const realNameInput = ref("");
const username = ref("");
const realName = ref("");
const sessionName = ref("default");
const serverSessionId = ref("");
const ready = ref(false);
const templateValue = ref("");
const footerHeight = ref(260);
const footerDocked = ref(false);
const cooldownActive = ref(false);
const cooldownRemaining = ref(0);
const stampExpanded = ref(true);
const templateExpanded = ref(true);
const bootstrapPending = ref(true);
const loadError = ref("");
const submitPending = ref(false);
const listWrapper = ref<HTMLElement | null>(null);
const footer = ref<HTMLElement | null>(null);

let footerResizeObserver: ResizeObserver | null = null;
let cooldownIntervalId: number | null = null;
let reconnectTimeoutId: number | null = null;
let socket: WebSocket | null = null;
let destroyed = false;
let reconnectAttempts = 0;

const cooldownDuration = 5;

const appStyle = computed<CSSProperties>(() => {
  if (!footerDocked.value) {
    return {};
  }

  return {
    paddingBottom: `${footerHeight.value + 24}px`,
  };
});

const listWrapperStyle = computed<CSSProperties>(() => {
  if (!footerDocked.value) {
    return { height: "100%" };
  }

  return {
    height: `calc(100vh - ${footerHeight.value + 40}px)`,
  };
});

const overlayHeightPercent = computed<number>(() => {
  const value = (cooldownRemaining.value / cooldownDuration) * 100;
  return Math.max(0, Math.min(100, value));
});

const hasBootstrapped = computed<boolean>(() => serverSessionId.value.length > 0);

function readSessionQuery(): string {
  const params = new URLSearchParams(window.location.search);
  const value = params.get("session");
  return value?.trim() ?? "";
}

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

function clearReconnectTimer(): void {
  if (reconnectTimeoutId !== null) {
    window.clearTimeout(reconnectTimeoutId);
    reconnectTimeoutId = null;
  }
}

function disconnectWebSocket(): void {
  clearReconnectTimer();
  if (socket === null) {
    return;
  }

  socket.onclose = null;
  socket.onmessage = null;
  socket.onerror = null;
  if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
    socket.close();
  }
  socket = null;
}

function scheduleReconnect(): void {
  if (destroyed || reconnectTimeoutId !== null || bootstrapPending.value) {
    return;
  }

  reconnectAttempts += 1;
  const delayMs = Math.min(5000, reconnectAttempts * 1000);
  reconnectTimeoutId = window.setTimeout(() => {
    reconnectTimeoutId = null;
    void loadBootstrap();
  }, delayMs);
}

function resolveStampPath(path: string | null): string {
  return path === null ? "" : resolveApiUrl(path);
}

function appendMessage(message: CommentItem): void {
  if (messages.value.some((entry) => entry.id === message.id)) {
    return;
  }
  messages.value = [...messages.value, message];
  void scrollToBottom();
}

function connectWebSocket(): void {
  disconnectWebSocket();
  const websocket = new WebSocket(buildWsUrl(sessionName.value));

  websocket.onmessage = (event: MessageEvent<string>) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(event.data) as unknown;
    } catch {
      return;
    }

    if (!isWsEnvelope(parsed) || parsed.payload.session !== sessionName.value) {
      return;
    }

    appendMessage(parsed.payload);
  };

  websocket.onerror = () => {
    websocket.close();
  };

  websocket.onopen = () => {
    reconnectAttempts = 0;
  };

  websocket.onclose = () => {
    socket = null;
    scheduleReconnect();
  };

  socket = websocket;
}

async function loadBootstrap(): Promise<void> {
  bootstrapPending.value = true;
  loadError.value = "";
  disconnectWebSocket();

  try {
    const response: BootstrapResponse = await fetchBootstrap(readSessionQuery());
    serverSessionId.value = response.serverSessionId;
    sessionName.value = response.session;
    messages.value = [...response.messages];
    stamps.value = [...response.stamps];
    syncStoredIdentity(response.serverSessionId);
    reconnectAttempts = 0;
    await nextTick();
    updateFooterDocked();
    updateFooterHeight();
    void scrollToBottom();
    connectWebSocket();
  } catch (error) {
    loadError.value =
      error instanceof Error ? error.message : "初期データの取得に失敗しました。";
  } finally {
    bootstrapPending.value = false;
  }
}

function updateFooterDocked(): void {
  const docked = window.innerWidth <= 1000;
  if (docked !== footerDocked.value) {
    footerDocked.value = docked;
    stampExpanded.value = !docked;
    templateExpanded.value = !docked;
    void scrollToBottom();
  }
}

function updateFooterHeight(): void {
  const element = footer.value;
  if (element === null) {
    return;
  }

  const height = Math.max(260, Math.round(element.getBoundingClientRect().height));
  if (height !== footerHeight.value) {
    footerHeight.value = height;
    void scrollToBottom();
  }
  updateFooterDocked();
}

function stopObservingFooter(): void {
  footerResizeObserver?.disconnect();
  footerResizeObserver = null;
}

function observeFooter(): void {
  stopObservingFooter();
  if (!ready.value || footer.value === null) {
    return;
  }

  footerResizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (entry === undefined) {
      return;
    }

    const height = Math.max(260, Math.round(entry.contentRect.height));
    if (height !== footerHeight.value) {
      footerHeight.value = height;
      void scrollToBottom();
    }
    updateFooterDocked();
  });
  footerResizeObserver.observe(footer.value);
  updateFooterHeight();
}

async function scrollToBottom(): Promise<void> {
  await nextTick();
  const element = listWrapper.value;
  if (element !== null) {
    element.scrollTop = element.scrollHeight;
  }
}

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
    cooldownRemaining.value = Math.max(0, cooldownRemaining.value - tickMs / 1000);
    if (cooldownRemaining.value <= 0) {
      clearCooldownInterval();
      cooldownActive.value = false;
    }
  }, tickMs);
}

async function submitComment(payload: CreateCommentPayload): Promise<CommentItem> {
  submitPending.value = true;
  try {
    return await postComment(payload);
  } finally {
    submitPending.value = false;
  }
}

async function sendComment(): Promise<void> {
  const text = msg.value.trim();
  if (!ready.value || text.length === 0 || submitPending.value) {
    return;
  }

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
  } catch (error) {
    window.alert(error instanceof Error ? error.message : "コメント送信に失敗しました。");
  }
}

async function sendStamp(stampName: string): Promise<void> {
  if (!ready.value || cooldownActive.value || submitPending.value) {
    return;
  }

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
    window.alert(error instanceof Error ? error.message : "スタンプ送信に失敗しました。");
  }
}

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

function applyTemplate(): void {
  if (templateValue.value.length > 0) {
    msg.value = templateValue.value;
  }
}

function toggleStampArea(): void {
  if (!footerDocked.value) {
    return;
  }
  stampExpanded.value = !stampExpanded.value;
}

function toggleTemplateArea(): void {
  if (!footerDocked.value) {
    return;
  }
  templateExpanded.value = !templateExpanded.value;
}

watch(ready, async (value) => {
  if (!value) {
    stopObservingFooter();
    return;
  }

  await nextTick();
  observeFooter();
  void scrollToBottom();
});

onMounted(() => {
  updateFooterDocked();
  window.addEventListener("resize", updateFooterHeight);
  void loadBootstrap();
});

onBeforeUnmount(() => {
  destroyed = true;
  stopObservingFooter();
  clearCooldownInterval();
  disconnectWebSocket();
  window.removeEventListener("resize", updateFooterHeight);
});
</script>

<template>
  <div class="beaver-root">
    <div v-if="bootstrapPending && !hasBootstrapped" class="beaver-loading-screen">
      <div class="beaver-loading-card">
        <img :src="logoUrl" alt="BEAVER Logo" class="beaver-screen-logo" />
        <p>コメント画面を読み込んでいます...</p>
      </div>
    </div>

    <div v-else-if="loadError.length > 0 && !hasBootstrapped" class="beaver-loading-screen">
      <div class="beaver-loading-card">
        <img :src="logoUrl" alt="BEAVER Logo" class="beaver-screen-logo" />
        <p class="beaver-error-text">{{ loadError }}</p>
        <button type="button" class="beaver-retry-btn" @click="loadBootstrap">
          再読み込み
        </button>
      </div>
    </div>

    <div v-else-if="!ready" class="beaver-identity-screen">
      <div class="beaver-identity-card">
        <img :src="logoUrl" alt="BEAVER Logo" class="beaver-screen-logo" />
        <h2 class="beaver-screen-title">名前を入力してください</h2>
        <input
          v-model.trim="nameInput"
          type="text"
          placeholder="ニックネーム（表示用の名前）"
          class="beaver-screen-input"
        />
        <input
          v-model.trim="realNameInput"
          type="text"
          placeholder="本名（記録用）"
          class="beaver-screen-input"
        />
        <button type="button" class="beaver-screen-submit" @click="saveName">
          OK
        </button>
      </div>
    </div>

    <div v-else class="beaver-app" :style="appStyle">
      <main class="beaver-main">
        <div ref="listWrapper" class="comment-list-wrapper" :style="listWrapperStyle">
          <div v-if="loadError.length > 0" class="beaver-inline-error">
            {{ loadError }}
          </div>

          <ul v-if="messages.length > 0" class="message-list">
            <li v-for="message in messages" :key="message.id" class="message-card">
              <div class="message-header">
                <strong class="message-name">{{ message.name }}</strong>
                <span class="message-time">{{ message.time }}</span>
              </div>
              <div v-if="message.stampPath !== null" class="message-stamp">
                <img
                  :src="resolveStampPath(message.stampPath)"
                  :alt="message.stamp ?? 'stamp'"
                  class="message-stamp-image"
                />
              </div>
              <p v-else class="message-text">{{ message.text }}</p>
            </li>
          </ul>

          <div v-else class="beaver-empty-state">
            まだコメントはありません。
          </div>
        </div>
      </main>

      <aside ref="footer" class="beaver-comment-panel">
        <div class="beaver-comment-header">
          <div class="beaver-comment-title">comment</div>
        </div>

        <section class="beaver-section">
          <div v-show="!footerDocked || templateExpanded" class="beaver-section-body">
            <select
              id="templates"
              v-model="templateValue"
              class="beaver-select"
              @change="applyTemplate"
            >
              <option value="">-------- 定型文を選択 --------</option>
              <option v-for="option in TEMPLATE_OPTIONS" :key="option" :value="option">
                {{ option }}
              </option>
            </select>
          </div>
        </section>

        <form class="beaver-input-row" @submit.prevent="sendComment">
          <div v-if="footerDocked" class="beaver-mobile-toggle-group">
            <button
              type="button"
              class="stamp-btn"
              :class="{ 'is-active': stampExpanded }"
              :aria-pressed="stampExpanded"
              aria-label="スタンプの表示切り替え"
              @click="toggleStampArea"
            >
              <img :src="stampIconUrl" alt="スタンプ" />
            </button>
            <button
              type="button"
              class="beaver-icon-btn"
              :class="{ 'is-active': templateExpanded }"
              :aria-pressed="templateExpanded"
              aria-label="定型文の表示切り替え"
              @click="toggleTemplateArea"
            >
              <img :src="templateIconUrl" alt="定型文" />
            </button>
          </div>

          <textarea
            v-model.trim="msg"
            class="beaver-textarea"
            placeholder="コメントの内容を入力..."
          ></textarea>
          <button type="submit" class="beaver-send-btn" :disabled="submitPending">
            送信
          </button>
        </form>

        <section class="beaver-section">
          <div v-show="!footerDocked || stampExpanded" class="beaver-stamp-area">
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

            <div v-show="cooldownActive" class="beaver-stamp-overlay">
              <div
                class="beaver-stamp-overlay-fill"
                :style="{ height: `${overlayHeightPercent}%` }"
              ></div>
              <span>{{ Math.ceil(cooldownRemaining) }}</span>
            </div>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>
