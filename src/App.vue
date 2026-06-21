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
  buildClientWsUrl,
  buildWsUrl,
  disconnectPresence,
  extractTopics,
  fetchBootstrap,
  fetchClientBootstrap,
  fetchUserNote,
  generateQuestions,
  logUserQuestionInteraction,
  postClientUserActionLog,
  postComment,
  postPollAnswer,
  postUserActionLog,
  postUserActionLogKeepalive,
  rateQuestions,
  resolveApiUrl,
  saveUserNote,
  selectQuestion,
  toggleReaction,
} from "./lib/api";
import type {
  ActivePoll,
  BootstrapResponse,
  CommentItem,
  CreateCommentPayload,
  UserGeneratedQuestionItem,
  ParticipantItem,
  PollResults,
  QuestionItem,
  ReactionMode,
  ReactionType,
  StampAsset,
  UserActionLogPayload,
  UserActionLogEventPayload,
} from "./lib/types";
import { isWsEnvelope } from "./lib/types";
import { Icon } from "@iconify/vue";

// コンポーネントのインポート
import CommentInput from "./components/CommentInput.vue";
import AdminScreen from "./components/AdminScreen.vue";
import FeaturedComments from "./components/FeaturedComments.vue";
import type { FeaturedCommentItem } from "./components/FeaturedComments.vue";
import LoadingScreen from "./components/LoadingScreen.vue";
import MemberList from "./components/MemberList.vue";
import MessageList from "./components/MessageList.vue";
import MobileTopBar from "./components/MobileTopBar.vue";
import PollPopup from "./components/PollPopup.vue";
import PollResultsModal from "./components/PollResultsModal.vue";
import StampPanel from "./components/StampPanel.vue";
import { useAttentionTracking } from "./composables/useAttentionTracking";

// Template logic moved to TemplateButtons.vue directly

const STORAGE_KEYS = {
  username: "beaver.frontend.username",
  realName: "beaver.frontend.realName",
  serverSessionId: "beaver.frontend.serverSessionId",
} as const;

const isAdminRoute = window.location.pathname.replace(/\/+$/, "") === "/admin";

// === State ===
const messages = ref<CommentItem[]>([]);
const stamps = ref<StampAsset[]>([]);
const participants = ref<ParticipantItem[]>([]);
const latestQuestion = ref<QuestionItem | null>(null);
const reactionMode = ref<ReactionMode>("single_thumb");
const reactionTypes = ref<ReactionType[]>([
  { key: "like", label: "いいね", emoji: "👍" },
]);
const clientSessionId = createClientSessionId();

const username = ref("");
const realName = ref("");
const readonlyMode = ref(false);
const readonlyPasswordModalVisible = ref(false);
const readonlyPasswordDraft = ref("");
const readonlyAuthError = ref("");
const nicknameDraft = ref("");
const realNameDraft = ref("");
const authError = ref("");
const nicknameModalVisible = ref(false);
const nicknameEditDraft = ref("");
const nicknameChangePending = ref(false);
const nicknameChangeError = ref("");
const sessionName = ref(readSessionQuery() || "default");
const serverSessionId = ref("");
const ready = ref(false);
const bootstrapPending = ref(true);
const loadError = ref("");
const submitPending = ref(false);
const cooldownActive = ref(false);
const cooldownRemaining = ref(0);
const activeMainTab = ref<"chat" | "note">("chat");
const userNote = ref("");
const noteLoaded = ref(false);
const noteSaveStatus = ref<"idle" | "saving" | "saved" | "error">("idle");
const questionGenerationPending = ref(false);
const generatedQuestions = ref<UserGeneratedQuestionItem[]>([]);
const activeGenerationId = ref("");
const extractedTopics = ref<string[]>([]);
const questionModalMode = ref<"hidden" | "topic" | "select" | "edit" | "rate">(
  "hidden",
);
const selectedQuestionId = ref<number | null>(null);
const questionEditDraft = ref("");
const questionRatings = ref<Record<number, number>>({});

// コンポーネントref（スクロール操作に使用）
const messageListRef = ref<InstanceType<typeof MessageList> | null>(null);

let cooldownIntervalId: number | null = null;
let reconnectTimeoutId: number | null = null;
let socket: WebSocket | null = null;
let destroyed = false;
let reconnectAttempts = 0;
let pendingBootstrapRequests = 0;
let latestBootstrapRequestId = 0;
let bootstrapRequestSequence = 0;
let hasConfirmedPresence = false;
let hasLoggedSessionReady = false;
let hasLoggedStampVisibilityInitialization = false;
let activePresenceConnectionId: string | null = null;
let lastDisconnectConnectionId: string | null = null;
let heartbeatIntervalId: number | null = null;
let noteSaveTimeoutId: number | null = null;
let environmentSnapshotTimeoutId: number | null = null;
let lastLoggedVisibilityState: "visible" | "hidden" | null = null;
let readCheckpointScheduled = false;
let lastReadCheckpointCommentId = 0;

const presentedQuestionIds = new Set<number>();
const dismissedQuestionIds = new Set<number>();

const cooldownDuration = 3;
const stampAnimationDurationMs = 6000;

const showStampAnimations = ref(true);

// スクロール固定: ON の間は他人の新着コメントで自動スクロールしない。
// 固定中に未閲覧の新着があるかを hasNewComments で持ち、「新規コメント」表示を制御する。
const scrollLocked = ref(true);
const hasNewComments = ref(false);

const readonlyIdentity = {
  name: "admin",
  realName: "admin",
} as const;

function isReservedAdminIdentityValue(value: string): boolean {
  return value.trim().toLowerCase() === readonlyIdentity.name;
}

function hasReservedAdminIdentity(name: string, actualName: string): boolean {
  return (
    isReservedAdminIdentityValue(name) ||
    isReservedAdminIdentityValue(actualName)
  );
}

const hasBootstrapped = computed<boolean>(
  () => serverSessionId.value.length > 0,
);

const canMutate = computed<boolean>(
  () => ready.value && !readonlyMode.value,
);

const visibleParticipants = computed<ParticipantItem[]>(() =>
  participants.value.filter(
    (participant) =>
      participant.name !== readonlyIdentity.name ||
      participant.realName !== readonlyIdentity.realName,
  ),
);

function reactionTotalOf(message: CommentItem): number {
  return message.reactions.reduce((total, reaction) => total + reaction.count, 0);
}

// 注目されたコメント = リアクション合計 > 0 を件数降順（同数は新しい順）で並べる。
const featuredComments = computed<FeaturedCommentItem[]>(() =>
  messages.value
    .filter((message) => reactionTotalOf(message) > 0)
    .map((message) => ({
      id: message.id,
      name: message.name,
      text: message.stampPath !== null ? "（スタンプ）" : message.text,
      count: reactionTotalOf(message),
    }))
    .sort((a, b) => b.count - a.count || b.id - a.id),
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

// === LocalStorage（自己申告 identity）===

// Google ログイン廃止に伴い、ニックネーム＋本名を localStorage に保持する。
// 両方が揃っていればメイン画面、欠けていれば登録画面を表示する。
function restoreStoredIdentity(): void {
  if (readonlyMode.value) return;
  const storedName = localStorage.getItem(STORAGE_KEYS.username)?.trim() ?? "";
  const storedRealName =
    localStorage.getItem(STORAGE_KEYS.realName)?.trim() ?? "";
  if (storedName.length === 0 || storedRealName.length === 0) {
    username.value = "";
    realName.value = "";
    ready.value = false;
    return;
  }
  if (hasReservedAdminIdentity(storedName, storedRealName)) {
    localStorage.removeItem(STORAGE_KEYS.username);
    localStorage.removeItem(STORAGE_KEYS.realName);
    username.value = "";
    realName.value = "";
    nicknameDraft.value = "";
    realNameDraft.value = "";
    authError.value = "adminは管理用の名前のため使用できません。";
    ready.value = false;
    return;
  }
  username.value = storedName;
  realName.value = storedRealName;
  nicknameDraft.value = storedName;
  realNameDraft.value = storedRealName;
  ready.value = true;
}

function persistIdentity(): void {
  localStorage.setItem(STORAGE_KEYS.username, username.value);
  localStorage.setItem(STORAGE_KEYS.realName, realName.value);
}

function persistServerSessionId(): void {
  localStorage.setItem(STORAGE_KEYS.serverSessionId, serverSessionId.value);
}

// 登録フォーム（ニックネーム＋本名）の確定。両方必須。
function registerIdentity(): void {
  const nickname = nicknameDraft.value.trim();
  const actualName = realNameDraft.value.trim();
  if (nickname.length === 0 || actualName.length === 0) {
    authError.value = "ニックネームと本名を入力してください。";
    return;
  }
  if (hasReservedAdminIdentity(nickname, actualName)) {
    authError.value = "adminは管理用の名前のため使用できません。";
    return;
  }
  authError.value = "";
  username.value = nickname;
  realName.value = actualName;
  persistIdentity();
  ready.value = true;
  invalidateBootstrapResponses();
  connectWebSocket({ refreshBootstrapOnOpen: true });
  void loadBootstrap();
  void loadUserNote();
}

function openReadonlyPasswordModal(): void {
  readonlyPasswordDraft.value = "";
  readonlyAuthError.value = "";
  readonlyPasswordModalVisible.value = true;
}

function closeReadonlyPasswordModal(): void {
  readonlyPasswordModalVisible.value = false;
  readonlyAuthError.value = "";
}

function expectedReadonlyPassword(): string {
  return sessionName.value.trim() || "default";
}

function startReadonlyMode(): void {
  if (readonlyPasswordDraft.value.trim() !== expectedReadonlyPassword()) {
    readonlyAuthError.value = "パスワードが正しくありません。";
    return;
  }

  readonlyMode.value = true;
  readonlyPasswordModalVisible.value = false;
  readonlyAuthError.value = "";
  username.value = readonlyIdentity.name;
  realName.value = readonlyIdentity.realName;
  ready.value = true;
  activeMainTab.value = "chat";
  invalidateBootstrapResponses();
  connectWebSocket({ refreshBootstrapOnOpen: true });
  void loadBootstrap();
}

function openNicknameModal(): void {
  nicknameEditDraft.value = username.value;
  nicknameChangeError.value = "";
  nicknameModalVisible.value = true;
}

function closeNicknameModal(): void {
  if (nicknameChangePending.value) return;
  nicknameModalVisible.value = false;
  nicknameChangeError.value = "";
}

function saveNicknameChange(): void {
  const nickname = nicknameEditDraft.value.trim();
  if (nickname.length === 0) {
    nicknameChangeError.value = "ニックネームを入力してください。";
    return;
  }
  if (isReservedAdminIdentityValue(nickname)) {
    nicknameChangeError.value = "adminは管理用の名前のため使用できません。";
    return;
  }
  nicknameChangePending.value = true;
  nicknameChangeError.value = "";
  // 表示名（ニックネーム）のみローカルで更新。本名は登録時のまま保持する。
  username.value = nickname;
  nicknameDraft.value = nickname;
  persistIdentity();
  invalidateBootstrapResponses();
  connectWebSocket({ refreshBootstrapOnOpen: true });
  nicknameModalVisible.value = false;
  nicknameChangePending.value = false;
}

function invalidateBootstrapResponses(): void {
  bootstrapRequestSequence += 1;
  latestBootstrapRequestId = bootstrapRequestSequence;
}

function currentVisibilityState(): "visible" | "hidden" {
  return document.visibilityState === "visible" ? "visible" : "hidden";
}

function deviceTypeFromEnvironment(): "pc" | "tablet" | "mobile" {
  const ua = navigator.userAgent.toLowerCase();
  const hasTouch = navigator.maxTouchPoints > 0;
  if (/ipad|tablet/.test(ua) || (hasTouch && window.innerWidth >= 768)) {
    return "tablet";
  }
  if (/android|iphone|ipod|mobile/.test(ua) || window.innerWidth < 768) {
    return "mobile";
  }
  return "pc";
}

function buildClientEnvironmentMetadata(
  reason: "session_ready" | "resize" | "orientationchange" | "fullscreenchange",
): Record<string, unknown> {
  const viewportWidth = Math.max(0, Math.round(window.innerWidth));
  const viewportHeight = Math.max(0, Math.round(window.innerHeight));
  const visualViewportWidth = Math.max(
    0,
    Math.round(window.visualViewport?.width ?? window.innerWidth),
  );
  const visualViewportHeight = Math.max(
    0,
    Math.round(window.visualViewport?.height ?? window.innerHeight),
  );
  const screenWidth = Math.max(0, Math.round(window.screen.width));
  const screenHeight = Math.max(0, Math.round(window.screen.height));
  const availableScreenWidth = Math.max(0, Math.round(window.screen.availWidth));
  const availableScreenHeight = Math.max(0, Math.round(window.screen.availHeight));
  const areaDenominator = Math.max(1, availableScreenWidth * availableScreenHeight);

  return {
    reason,
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    language: navigator.language,
    deviceType: deviceTypeFromEnvironment(),
    maxTouchPoints: navigator.maxTouchPoints,
    viewportWidth,
    viewportHeight,
    visualViewportWidth,
    visualViewportHeight,
    screenWidth,
    screenHeight,
    availableScreenWidth,
    availableScreenHeight,
    devicePixelRatio: window.devicePixelRatio,
    orientationType: window.screen.orientation?.type ?? null,
    fullscreen: document.fullscreenElement !== null,
    viewportToScreenWidthRatio: screenWidth > 0 ? viewportWidth / screenWidth : null,
    viewportToScreenHeightRatio: screenHeight > 0 ? viewportHeight / screenHeight : null,
    viewportCoverageRatio: (viewportWidth * viewportHeight) / areaDenominator,
  };
}

function logClientEnvironmentSnapshot(
  reason: "session_ready" | "resize" | "orientationchange" | "fullscreenchange",
): void {
  trackUserAction({
    eventType: "client_environment_snapshot",
    metadata: buildClientEnvironmentMetadata(reason),
  });
}

function scheduleClientEnvironmentSnapshot(
  reason: "resize" | "orientationchange" | "fullscreenchange",
): void {
  if (environmentSnapshotTimeoutId !== null) {
    window.clearTimeout(environmentSnapshotTimeoutId);
  }
  environmentSnapshotTimeoutId = window.setTimeout(() => {
    environmentSnapshotTimeoutId = null;
    logClientEnvironmentSnapshot(reason);
  }, 500);
}

function handleViewportResize(): void {
  syncAppViewportHeight();
  scheduleClientEnvironmentSnapshot("resize");
}

function handleOrientationChange(): void {
  syncAppViewportHeight();
  scheduleClientEnvironmentSnapshot("orientationchange");
}

function handleFullscreenChange(): void {
  scheduleClientEnvironmentSnapshot("fullscreenchange");
}

function trackUserAction(payload: UserActionLogEventPayload): void {
  if (!ready.value) return;

  const name = readonlyMode.value
    ? readonlyIdentity.name
    : username.value.trim();
  const actualName = readonlyMode.value
    ? readonlyIdentity.realName
    : realName.value.trim();
  if (name.length === 0 || actualName.length === 0) return;

  const request: UserActionLogPayload = {
    session: sessionName.value,
    name,
    realName: actualName,
    clientSessionId,
    occurredAt: new Date().toISOString(),
    ...payload,
  };

  const submitLog = readonlyMode.value
    ? postClientUserActionLog
    : postUserActionLog;
  void submitLog(request).catch(() => undefined);
}

// 受動的注目シグナルの送信（ログイン済みのときだけ）。未ログイン/readonly では送らない。
function buildAttentionRequest(
  payload: UserActionLogEventPayload,
): UserActionLogPayload | null {
  if (!canMutate.value) return null;
  const name = username.value.trim();
  const actualName = realName.value.trim();
  if (name.length === 0 || actualName.length === 0) return null;
  return {
    session: sessionName.value,
    name,
    realName: actualName,
    clientSessionId,
    occurredAt: new Date().toISOString(),
    ...payload,
  };
}

function emitAttention(payload: UserActionLogEventPayload): void {
  const request = buildAttentionRequest(payload);
  if (request === null) return;
  void postUserActionLog(request).catch(() => undefined);
}

function emitAttentionFinal(payload: UserActionLogEventPayload): void {
  const request = buildAttentionRequest(payload);
  if (request === null) return;
  postUserActionLogKeepalive(request);
}

const attentionTracking = useAttentionTracking({
  enabled: canMutate,
  emit: emitAttention,
  emitFinal: emitAttentionFinal,
});

// === アンケート（poll）===
// 配信を受けると中央ポップアップを表示。表示・回答できるのはログイン済み（canMutate）のときのみ。
const activePoll = ref<ActivePoll | null>(null);
const visiblePollResults = ref<PollResults | null>(null);
const pollSubmitting = ref(false);

function submitPollAnswer(optionIndex: number): void {
  const poll = activePoll.value;
  // クリック直後に即送信し、ポップアップは閉じる（回答したら閉じる）。
  activePoll.value = null;
  if (poll === null || !canMutate.value) return;
  const name = username.value.trim();
  const actualName = realName.value.trim();
  if (name.length === 0 || actualName.length === 0) return;
  const elapsedMs = Math.max(0, Date.now() - poll.startedAtMs);
  pollSubmitting.value = true;
  void postPollAnswer({
    session: sessionName.value,
    pollId: poll.pollId,
    runId: poll.runId,
    optionIndex,
    clientElapsedMs: elapsedMs,
    name,
    realName: actualName,
  })
    .catch(() => undefined)
    .finally(() => {
      pollSubmitting.value = false;
    });
}

function onPollTimeout(): void {
  const poll = activePoll.value;
  activePoll.value = null;
  if (poll === null) return;
  // 未回答クローズを記録（見たが答えなかった、の検出用）。
  emitAttention({
    eventType: "poll_timeout",
    targetType: "poll",
    targetId: poll.pollId,
    metadata: { pollId: poll.pollId, runId: poll.runId },
  });
}

function onPollDisplayed(): void {
  const poll = activePoll.value;
  if (poll === null) return;
  // 実際にポップアップが表示された瞬間を記録（配信と実表示の差を測る）。
  emitAttention({
    eventType: "poll_displayed",
    targetType: "poll",
    targetId: poll.pollId,
    metadata: {
      pollId: poll.pollId,
      runId: poll.runId,
      optionCount: poll.options.length,
      visibilityState: currentVisibilityState(),
    },
  });
}

function shouldApplyFrontendPollResults(target: string): boolean {
  return target === "frontend" || target === "both";
}

function closePollResultsLocally(): void {
  const results = visiblePollResults.value;
  visiblePollResults.value = null;
  if (results === null) return;
  emitAttention({
    eventType: "poll_results_closed",
    targetType: "poll",
    targetId: results.pollId,
    metadata: { pollId: results.pollId, runId: results.runId },
  });
}

function logSessionReady(): void {
  if (hasLoggedSessionReady) return;

  hasLoggedSessionReady = true;
  trackUserAction({
    eventType: "session_ready",
  });
  logClientEnvironmentSnapshot("session_ready");
}

function stopSessionHeartbeat(): void {
  if (heartbeatIntervalId === null) return;
  window.clearInterval(heartbeatIntervalId);
  heartbeatIntervalId = null;
}

function ensureSessionHeartbeat(): void {
  if (!ready.value || currentVisibilityState() !== "visible") {
    stopSessionHeartbeat();
    return;
  }
  if (heartbeatIntervalId !== null) return;

  heartbeatIntervalId = window.setInterval(() => {
    trackUserAction({
      eventType: "session_heartbeat",
      visibilityState: currentVisibilityState(),
    });
  }, 60_000);
}

function logVisibilityState(force = false): void {
  const visibilityState = currentVisibilityState();
  if (!force && lastLoggedVisibilityState === visibilityState) return;

  lastLoggedVisibilityState = visibilityState;
  trackUserAction({
    eventType: "page_visibility_changed",
    visibilityState,
  });
  ensureSessionHeartbeat();
}

function handleVisibilityChange(): void {
  if (!ready.value) return;
  logVisibilityState();
}

function logStampVisibilityInitialization(): void {
  if (hasLoggedStampVisibilityInitialization) return;

  hasLoggedStampVisibilityInitialization = true;
  trackUserAction({
    eventType: "stamp_visibility_initialized",
    stampAnimationsEnabled: showStampAnimations.value,
  });
}

function logQuestionPresented(question: QuestionItem): void {
  if (!ready.value || presentedQuestionIds.has(question.id)) return;

  presentedQuestionIds.add(question.id);
  trackUserAction({
    eventType: "question_presented",
    questionId: question.id,
    targetType: "question",
    targetId: question.id,
  });
}

// === WebSocket ===

interface ConnectWebSocketOptions {
  refreshBootstrapOnOpen: boolean;
}

function clearReconnectTimer(): void {
  if (reconnectTimeoutId !== null) {
    window.clearTimeout(reconnectTimeoutId);
    reconnectTimeoutId = null;
  }
}

function createConnectionId(): string {
  if (typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  return `presence-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function createClientSessionId(): string {
  if (typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  return `client-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function buildDisconnectPresencePayload(): {
  session: string;
  connectionId: string;
  name: string;
  realName: string;
} | null {
  if (!ready.value || readonlyMode.value) return null;

  const connectionId = activePresenceConnectionId;
  if (connectionId === null) {
    return null;
  }

  return {
    session: sessionName.value,
    connectionId,
    name: username.value,
    realName: realName.value,
  };
}

function notifyPresenceDisconnect(): void {
  const payload = buildDisconnectPresencePayload();
  if (payload === null) return;
  if (lastDisconnectConnectionId === payload.connectionId) return;

  lastDisconnectConnectionId = payload.connectionId;
  disconnectPresence(payload);
}

function handlePageExit(): void {
  stopSessionHeartbeat();
  notifyPresenceDisconnect();
  disconnectWebSocket();
}

function disconnectWebSocket(): void {
  clearReconnectTimer();
  hasConfirmedPresence = false;
  activePresenceConnectionId = null;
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
  if (destroyed || !ready.value || reconnectTimeoutId !== null) return;
  reconnectAttempts += 1;
  const delayMs = Math.min(5000, reconnectAttempts * 1000);
  reconnectTimeoutId = window.setTimeout(() => {
    reconnectTimeoutId = null;
    connectWebSocket({ refreshBootstrapOnOpen: true });
  }, delayMs);
}

function connectWebSocket(
  options: ConnectWebSocketOptions = { refreshBootstrapOnOpen: false },
): void {
  if (destroyed || !ready.value) return;
  disconnectWebSocket();
  hasConfirmedPresence = false;
  const connectionId = createConnectionId();
  activePresenceConnectionId = connectionId;
  lastDisconnectConnectionId = null;
  const ws = new WebSocket(
    readonlyMode.value
      ? buildClientWsUrl(
          sessionName.value,
          readonlyIdentity.name,
          readonlyIdentity.realName,
          connectionId,
          clientSessionId,
        )
      : buildWsUrl(
          sessionName.value,
          username.value,
          realName.value,
          connectionId,
          clientSessionId,
        ),
  );

  ws.onopen = () => {
    if (socket !== ws) return;
    reconnectAttempts = 0;
    if (options.refreshBootstrapOnOpen) {
      void loadBootstrap();
    }
  };

  ws.onerror = () => {
    if (socket !== ws) return;
    ws.close();
  };

  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    hasConfirmedPresence = false;
    if (activePresenceConnectionId === connectionId) {
      activePresenceConnectionId = null;
    }
    scheduleReconnect();
  };

  ws.onmessage = (event: MessageEvent<string>) => {
    if (socket !== ws) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(event.data) as unknown;
    } catch {
      return;
    }

    if (!isWsEnvelope(parsed)) return;

    // comment.created
    if (parsed.type === "comment.created") {
      appendMessage(parsed.payload);
    }
    // question.created: 最新質問を上書き
    else if (parsed.type === "question.created") {
      updateLatestQuestion(parsed.payload);
    }
    // presence.updated: 参加者リスト更新
    else if (parsed.type === "presence.updated") {
      hasConfirmedPresence = true;
      participants.value = [...parsed.payload.participants];
    }
    // comment.reactions.updated: リアクション更新
    else if (parsed.type === "comment.reactions.updated") {
      updateCommentReactions(
        parsed.payload.commentId,
        parsed.payload.reactions,
      );
    }
    else if (parsed.type === "reaction.mode.updated") {
      applyReactionModeUpdate(parsed.payload);
    }
    else if (parsed.type === "behavior.event.created") {
      return;
    }
    // poll.started: アンケート配信（ログイン済みのみポップアップ表示）
    else if (parsed.type === "poll.started") {
      if (canMutate.value) {
        activePoll.value = { ...parsed.payload, startedAtMs: Date.now() };
      }
    }
    else if (parsed.type === "poll.results.displayed") {
      if (shouldApplyFrontendPollResults(parsed.payload.target)) {
        visiblePollResults.value = parsed.payload.results;
        emitAttention({
          eventType: "poll_results_displayed",
          targetType: "poll",
          targetId: parsed.payload.results.pollId,
          metadata: {
            pollId: parsed.payload.results.pollId,
            runId: parsed.payload.results.runId,
            answerCount: parsed.payload.results.answerCount,
          },
        });
      } else {
        visiblePollResults.value = null;
      }
    }
    else if (parsed.type === "poll.results.hidden") {
      if (
        parsed.payload.target === "none" ||
        shouldApplyFrontendPollResults(parsed.payload.target)
      ) {
        visiblePollResults.value = null;
      }
    }
  };

  socket = ws;
}

// === Bootstrap ===

function shouldApplyBootstrapParticipants(): boolean {
  return socket === null || !hasConfirmedPresence;
}

function compareMessages(left: CommentItem, right: CommentItem): number {
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  return left.createdAt.localeCompare(right.createdAt);
}

function mergeBootstrapMessages(incomingMessages: CommentItem[]): void {
  const mergedById = new Map<number, CommentItem>();

  messages.value.forEach((message) => {
    mergedById.set(message.id, message);
  });
  incomingMessages
    .filter((message) => message.stampPath === null)
    .forEach((message) => {
      mergedById.set(message.id, message);
    });

  const mergedMessages = Array.from(mergedById.values()).sort(compareMessages);
  mergedMessages.forEach((message) => seenMessageIds.add(message.id));
  messages.value = mergedMessages;
}

function updateCommentReactions(
  commentId: number,
  reactions: CommentItem["reactions"],
): void {
  const existingMessage = messages.value.find(
    (message) => message.id === commentId,
  );
  if (existingMessage === undefined) return;

  messages.value = messages.value.map((message) =>
    message.id === commentId
      ? { ...message, reactions: [...reactions] }
      : message,
  );
}

function isNewerQuestion(
  candidate: QuestionItem,
  current: QuestionItem,
): boolean {
  if (candidate.id !== current.id) {
    return candidate.id > current.id;
  }

  return candidate.createdAt.localeCompare(current.createdAt) > 0;
}

function findLatestQuestion(questions: QuestionItem[]): QuestionItem | null {
  let newestQuestion: QuestionItem | null = null;

  questions.forEach((question) => {
    if (newestQuestion === null || isNewerQuestion(question, newestQuestion)) {
      newestQuestion = question;
    }
  });

  return newestQuestion;
}

function updateLatestQuestion(question: QuestionItem): void {
  if (dismissedQuestionIds.has(question.id)) return;

  if (
    latestQuestion.value === null ||
    isNewerQuestion(question, latestQuestion.value)
  ) {
    latestQuestion.value = question;
    logQuestionPresented(question);
  }
}

function applyReactionModeUpdate(payload: {
  session: string;
  mode: ReactionMode;
  reactionTypes: ReactionType[];
}): void {
  if (payload.session !== sessionName.value) return;
  reactionMode.value = payload.mode;
  reactionTypes.value = [...payload.reactionTypes];
}

function reactionLabelForKey(reactionKey: string): string {
  return (
    reactionTypes.value.find((reactionType) => reactionType.key === reactionKey)
      ?.label ?? reactionKey
  );
}

function applyBootstrapResponse(response: BootstrapResponse): void {
  serverSessionId.value = response.serverSessionId;
  persistServerSessionId();
  sessionName.value = response.session;

  mergeBootstrapMessages(response.messages);
  stamps.value = [...response.stamps];
  reactionMode.value = response.reactionMode;
  reactionTypes.value = [...response.reactionTypes];

  if (shouldApplyBootstrapParticipants()) {
    participants.value = [...response.participants];
  }

  const bootstrapLatestQuestion = findLatestQuestion(
    response.questions.filter((q) => !dismissedQuestionIds.has(q.id)),
  );
  if (bootstrapLatestQuestion !== null) {
    updateLatestQuestion(bootstrapLatestQuestion);
  } else {
    latestQuestion.value = null;
  }

  void scrollToBottom();
}

async function loadBootstrap(): Promise<void> {
  bootstrapRequestSequence += 1;
  const requestId = bootstrapRequestSequence;
  latestBootstrapRequestId = requestId;
  pendingBootstrapRequests += 1;
  bootstrapPending.value = true;
  if (!hasBootstrapped.value) {
    loadError.value = "";
  }

  try {
    const response: BootstrapResponse = readonlyMode.value
      ? await fetchClientBootstrap(
          sessionName.value,
          readonlyIdentity.name,
          readonlyIdentity.realName,
          clientSessionId,
        )
      : await fetchBootstrap(
          sessionName.value,
          username.value,
          realName.value,
          clientSessionId,
        );
    if (requestId !== latestBootstrapRequestId) return;
    applyBootstrapResponse(response);
    loadError.value = "";
  } catch (error) {
    if (requestId === latestBootstrapRequestId) {
      loadError.value =
        error instanceof Error
          ? error.message
          : "初期データの取得に失敗しました。";
    }
  } finally {
    pendingBootstrapRequests = Math.max(0, pendingBootstrapRequests - 1);
    bootstrapPending.value = pendingBootstrapRequests > 0;
  }
}

async function loadUserNote(): Promise<void> {
  if (!canMutate.value) return;
  try {
    const response = await fetchUserNote(
      sessionName.value,
      username.value,
      realName.value,
    );
    userNote.value = response.text;
    noteLoaded.value = true;
    noteSaveStatus.value = "idle";
  } catch {
    noteSaveStatus.value = "error";
  }
}

function scheduleNoteSave(): void {
  if (!canMutate.value || !noteLoaded.value) return;
  if (noteSaveTimeoutId !== null) {
    window.clearTimeout(noteSaveTimeoutId);
  }
  noteSaveStatus.value = "saving";
  noteSaveTimeoutId = window.setTimeout(() => {
    noteSaveTimeoutId = null;
    void persistUserNote();
  }, 700);
}

async function persistUserNote(): Promise<void> {
  if (!canMutate.value) return;
  noteSaveStatus.value = "saving";
  try {
    await saveUserNote({
      session: sessionName.value,
      text: userNote.value,
      name: username.value,
      realName: realName.value,
    });
    noteSaveStatus.value = "saved";
  } catch {
    noteSaveStatus.value = "error";
  }
}

function questionStyleLabel(style: UserGeneratedQuestionItem["style"]): string {
  switch (style) {
    case "deep_dive":
      return "深掘り";
    case "summary":
      return "情報の整理";
    case "participation":
      return "議論を広げる";
  }
}

async function handleGenerateQuestions(): Promise<void> {
  if (!canMutate.value || questionGenerationPending.value) return;
  if (noteSaveTimeoutId !== null) {
    window.clearTimeout(noteSaveTimeoutId);
    noteSaveTimeoutId = null;
    await persistUserNote();
  }
  questionGenerationPending.value = true;
  try {
    // まずメモから話題（トピック）を抽出する。メモに複数トピックが混在していると
    // 質問の焦点が定まらないため、抽出結果が2件以上ならユーザーに対象を選ばせる。
    const topicsResponse = await extractTopics(
      sessionName.value,
      username.value,
      realName.value,
    );
    // 抽出と生成を同一 generationId で紐付けるため、抽出時に発行された ID を保持する。
    activeGenerationId.value = topicsResponse.generationId;
    if (topicsResponse.topics.length >= 2) {
      extractedTopics.value = [...topicsResponse.topics];
      questionModalMode.value = "topic";
      return;
    }
    // トピックが実質1つ以下なら選択を省略してそのまま生成する。
    await runQuestionGeneration(topicsResponse.topics[0]);
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "質問生成に失敗しました。",
    );
  } finally {
    questionGenerationPending.value = false;
  }
}

async function handleSelectTopic(topic: string): Promise<void> {
  if (!canMutate.value || questionGenerationPending.value) return;
  questionGenerationPending.value = true;
  try {
    await runQuestionGeneration(topic);
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "質問生成に失敗しました。",
    );
  } finally {
    questionGenerationPending.value = false;
  }
}

function closeTopicSelection(): void {
  extractedTopics.value = [];
  questionModalMode.value = "hidden";
}

// 選択トピック（未指定可）で質問を生成し、選択モーダルへ遷移する。
// activeGenerationId はトピック抽出時に発行された ID を引き継ぎ、抽出と生成を紐付ける。
async function runQuestionGeneration(topic?: string): Promise<void> {
  const response = await generateQuestions(
    sessionName.value,
    username.value,
    realName.value,
    topic,
    activeGenerationId.value || undefined,
  );
  activeGenerationId.value = response.generationId;
  generatedQuestions.value = [...response.questions];
  selectedQuestionId.value = null;
  questionEditDraft.value = "";
  questionRatings.value = {};
  questionModalMode.value = "select";
}

function handleSelectGeneratedQuestion(questionId: number): void {
  if (!canMutate.value || submitPending.value) return;
  const selectedQuestion = generatedQuestions.value.find(
    (question) => question.id === questionId,
  );
  if (selectedQuestion === undefined) return;

  selectedQuestionId.value = questionId;
  questionEditDraft.value = selectedQuestion.text;
  questionModalMode.value = "edit";
}

async function submitEditedGeneratedQuestion(): Promise<void> {
  if (!canMutate.value || submitPending.value) return;
  if (selectedQuestionId.value === null) return;
  const text = questionEditDraft.value.trim();
  if (text.length === 0) {
    window.alert("質問を入力してください。");
    return;
  }
  try {
    const created = await selectQuestion({
      session: sessionName.value,
      questionId: selectedQuestionId.value,
      text,
      name: username.value,
      realName: realName.value,
    });
    appendMessage(created, { forceScroll: true });
    questionModalMode.value = "rate";
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "質問送信に失敗しました。",
    );
  }
}

async function handleNoSuitableQuestion(): Promise<void> {
  if (!canMutate.value) return;
  if (activeGenerationId.value.length === 0) return;
  try {
    await logUserQuestionInteraction({
      session: sessionName.value,
      generationId: activeGenerationId.value,
      questionId: null,
      action: "no_suitable_question",
      name: username.value,
      realName: realName.value,
    });
    questionModalMode.value = "hidden";
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "操作ログの保存に失敗しました。",
    );
  }
}

async function cancelGeneratedQuestion(): Promise<void> {
  if (!canMutate.value) return;
  if (activeGenerationId.value.length === 0) {
    questionModalMode.value = "hidden";
    selectedQuestionId.value = null;
    questionEditDraft.value = "";
    return;
  }
  try {
    await logUserQuestionInteraction({
      session: sessionName.value,
      generationId: activeGenerationId.value,
      questionId: selectedQuestionId.value,
      action: "question_cancelled",
      name: username.value,
      realName: realName.value,
    });
    questionModalMode.value = "hidden";
    selectedQuestionId.value = null;
    questionEditDraft.value = "";
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "操作ログの保存に失敗しました。",
    );
  }
}

function setQuestionRating(questionId: number, rating: number): void {
  questionRatings.value = {
    ...questionRatings.value,
    [questionId]: rating,
  };
}

async function submitQuestionRatings(skipped: boolean): Promise<void> {
  if (!canMutate.value) return;
  if (activeGenerationId.value.length === 0) return;
  try {
    await rateQuestions({
      session: sessionName.value,
      generationId: activeGenerationId.value,
      skipped,
      ratings: skipped
        ? []
        : generatedQuestions.value
            .map((question) => ({
              questionId: question.id,
              rating: questionRatings.value[question.id] ?? 0,
            }))
            .filter((item) => item.rating >= 1 && item.rating <= 5),
      name: username.value,
      realName: realName.value,
    });
    questionModalMode.value = "hidden";
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "評価保存に失敗しました。",
    );
  }
}

// === メッセージ操作 ===

function resolveStampPath(path: string | null): string {
  return path === null ? "" : resolveApiUrl(path);
}

function appendMessage(
  message: CommentItem,
  options: { forceScroll?: boolean } = {},
): void {
  if (seenMessageIds.has(message.id)) return;
  seenMessageIds.add(message.id);

  if (message.stampPath !== null) {
    // スタンプの場合は履歴には追加せずアニメーションとして表示する
    showStampAnimation(message);
    return;
  }

  messages.value = [...messages.value, message];
  // 固定ON中の他人の新着はスクロールせず通知のみ。自分の送信(forceScroll)は最下部へ追従する。
  if (scrollLocked.value && options.forceScroll !== true) {
    hasNewComments.value = true;
  } else {
    void scrollToBottom();
  }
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
  // 最下部へ追従したら未閲覧の新着はなくなるので通知を解除する。
  hasNewComments.value = false;
  scheduleReadCheckpointEvaluation();
}

// 注目コメント欄から本文の該当カードへスクロールする。
async function scrollToComment(commentId: number): Promise<void> {
  if (activeMainTab.value !== "chat") activeMainTab.value = "chat";
  await nextTick();
  const listElement = messageListRef.value?.listWrapper;
  if (!(listElement instanceof HTMLElement)) return;
  const target = listElement.querySelector<HTMLElement>(
    `[data-message-id="${commentId}"]`,
  );
  if (target === null) return;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  scheduleReadCheckpointEvaluation();
}

function handleMessageListScroll(): void {
  // 固定中でも手で最下部まで読み進めたら「新規コメント」表示を消す。
  const el = messageListRef.value?.listWrapper;
  if (el instanceof HTMLElement) {
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 40) hasNewComments.value = false;
  }
  scheduleReadCheckpointEvaluation();
}

function toggleScrollLock(): void {
  scrollLocked.value = !scrollLocked.value;
  // OFF にしたら最下部へ追従を再開する（hasNewComments も scrollToBottom 内で解除）。
  if (!scrollLocked.value) void scrollToBottom();
}

function jumpToLatest(): void {
  void scrollToBottom();
}

function scheduleReadCheckpointEvaluation(): void {
  if (readCheckpointScheduled) return;

  readCheckpointScheduled = true;
  window.requestAnimationFrame(() => {
    readCheckpointScheduled = false;
    evaluateReadCheckpoint();
  });
}

function evaluateReadCheckpoint(): void {
  if (!ready.value || currentVisibilityState() !== "visible") return;

  const listElement = messageListRef.value?.listWrapper;
  if (!(listElement instanceof HTMLElement)) return;

  const containerRect = listElement.getBoundingClientRect();
  const visibleIds = new Set<number>();
  listElement
    .querySelectorAll<HTMLElement>("[data-message-id]")
    .forEach((element) => {
      const rect = element.getBoundingClientRect();
      if (
        rect.bottom <= containerRect.top ||
        rect.top >= containerRect.bottom
      ) {
        return;
      }

      const rawMessageId = Number(element.dataset.messageId);
      if (!Number.isInteger(rawMessageId) || rawMessageId <= 0) return;
      visibleIds.add(rawMessageId);
    });

  if (visibleIds.size === 0) return;

  const lastVisibleCommentId = Math.max(...Array.from(visibleIds));
  if (lastVisibleCommentId <= lastReadCheckpointCommentId) return;

  lastReadCheckpointCommentId = lastVisibleCommentId;
  const unreadCount = messages.value.filter(
    (message) => message.id > lastVisibleCommentId,
  ).length;

  trackUserAction({
    eventType: "read_checkpoint",
    lastVisibleCommentId,
    visibleCount: visibleIds.size,
    unreadCount,
    targetType: "comment",
    targetId: lastVisibleCommentId,
  });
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

async function sendComment(payload: {
  text: string;
  draftDurationMs: number;
}): Promise<void> {
  const text = payload.text.trim();
  if (!canMutate.value || text.length === 0 || submitPending.value) return;

  try {
    const created = await submitComment({
      session: sessionName.value,
      name: username.value,
      realName: realName.value,
      text,
      stamp: null,
      source: "textbox",
    });
    trackUserAction({
      eventType: "comment_submit_context",
      commentId: created.id,
      source: "textbox",
      textLength: text.length,
      draftDurationMs: payload.draftDurationMs,
      targetType: "comment",
      targetId: created.id,
    });
    appendMessage(created, { forceScroll: true });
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
  if (!canMutate.value) return;
  trackUserAction({
    eventType: "reaction_button_clicked",
    targetType: "comment",
    targetId: commentId,
    metadata: {
      reactionKey,
      reactionLabel: reactionLabelForKey(reactionKey),
    },
  });
  try {
    await toggleReaction({
      session: sessionName.value,
      commentId,
      reactionKey,
      // POST 側も identity 必須。未送信だと require_identity が 400 を返す。
      name: username.value,
      realName: realName.value,
    });
  } catch (err) {
    console.error("Failed to toggle reaction:", err);
    window.alert("リアクションに失敗しました。");
  }
}

function handleReactionHovered(
  commentId: number,
  reactionKey: string,
  reactionLabel: string,
): void {
  if (!canMutate.value) return;
  trackUserAction({
    eventType: "reaction_button_hovered",
    targetType: "comment",
    targetId: commentId,
    metadata: { reactionKey, reactionLabel },
  });
}

// 定型文を即時送信
async function sendTemplate(text: string): Promise<void> {
  if (!canMutate.value || cooldownActive.value || submitPending.value) return;
  try {
    const created = await submitComment({
      session: sessionName.value,
      name: username.value,
      realName: realName.value,
      text,
      stamp: null,
      source: "template",
    });
    trackUserAction({
      eventType: "comment_submit_context",
      commentId: created.id,
      source: "template",
      textLength: text.length,
      draftDurationMs: 0,
      targetType: "comment",
      targetId: created.id,
    });
    appendMessage(created, { forceScroll: true });
    startCooldown();
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "送信に失敗しました。",
    );
  }
}

// AI質問ショートカットを即時送信
async function sendQuestion(): Promise<void> {
  if (!canMutate.value || submitPending.value || latestQuestion.value === null)
    return;
  const question = latestQuestion.value;
  try {
    const created = await submitComment({
      session: sessionName.value,
      name: username.value,
      realName: realName.value,
      text: question.text,
      stamp: null,
      source: "ai_question",
    });
    trackUserAction({
      eventType: "question_selected",
      questionId: question.id,
      targetType: "question",
      targetId: question.id,
    });
    trackUserAction({
      eventType: "comment_submit_context",
      commentId: created.id,
      source: "ai_question",
      textLength: question.text.length,
      draftDurationMs: 0,
      targetType: "comment",
      targetId: created.id,
    });
    appendMessage(created, { forceScroll: true });
    dismissedQuestionIds.add(question.id);
    if (latestQuestion.value?.id === question.id) {
      latestQuestion.value = null;
    }
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "送信に失敗しました。",
    );
  }
}

function handleTemplateSnapshot(templates: string[]): void {
  trackUserAction({
    eventType: "template_snapshot",
    templates: [...templates],
  });
}

function handleTemplateModalOpened(): void {
  trackUserAction({
    eventType: "template_modal_opened",
  });
}

function handleTemplateSelected(text: string): void {
  trackUserAction({
    eventType: "template_selected",
    templateText: text,
  });
}

function handleTemplateRegistered(text: string): void {
  trackUserAction({
    eventType: "template_registered",
    templateText: text,
  });
}

function handleTemplateDeleted(text: string): void {
  trackUserAction({
    eventType: "template_deleted",
    templateText: text,
  });
}

function toggleStampAnimations(): void {
  showStampAnimations.value = !showStampAnimations.value;
  trackUserAction({
    eventType: "stamp_visibility_toggled",
    stampAnimationsEnabled: showStampAnimations.value,
  });
}

function handleDraftStarted(): void {
  if (!canMutate.value) return;
  trackUserAction({
    eventType: "comment_draft_started",
  });
}

function handleDraftAbandoned(payload: {
  draftDurationMs: number;
  abandonReason: "cleared" | "inactive" | "unmounted";
}): void {
  if (!canMutate.value) return;
  trackUserAction({
    eventType: "comment_draft_abandoned",
    draftDurationMs: payload.draftDurationMs,
    abandonReason: payload.abandonReason,
  });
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
  if (!canMutate.value || cooldownActive.value || submitPending.value) return;
  try {
    const created = await submitComment({
      session: sessionName.value,
      name: username.value,
      realName: realName.value,
      text: "",
      stamp: stampName,
      source: "stamp",
    });
    trackUserAction({
      eventType: "comment_submit_context",
      commentId: created.id,
      source: "stamp",
      textLength: 0,
      draftDurationMs: 0,
      targetType: "comment",
      targetId: created.id,
    });
    appendMessage(created, { forceScroll: true });
    startCooldown();
  } catch (error) {
    window.alert(
      error instanceof Error ? error.message : "スタンプ送信に失敗しました。",
    );
  }
}

// === ライフサイクル ===

watch(ready, async (value) => {
  if (!value) {
    stopSessionHeartbeat();
    return;
  }
  logSessionReady();
  logVisibilityState(true);
  logStampVisibilityInitialization();
  if (latestQuestion.value !== null) {
    logQuestionPresented(latestQuestion.value);
  }
  if (canMutate.value) {
    void loadUserNote();
  }
  await nextTick();
  void scrollToBottom();
});

watch(messageListRef, (value, previousValue) => {
  const previousElement = previousValue?.listWrapper ?? null;
  if (previousElement instanceof HTMLElement) {
    previousElement.removeEventListener("scroll", handleMessageListScroll);
  }

  const nextElement = value?.listWrapper ?? null;
  if (nextElement instanceof HTMLElement) {
    nextElement.addEventListener("scroll", handleMessageListScroll, {
      passive: true,
    });
  }

  attentionTracking.bindList(nextElement);
  scheduleReadCheckpointEvaluation();
});

watch(messages, () => {
  scheduleReadCheckpointEvaluation();
});

watch(userNote, () => {
  scheduleNoteSave();
});

// 初回描画前に localStorage から identity を復元しておく（登録画面のちらつき防止）。
if (!isAdminRoute) {
  restoreStoredIdentity();
}

onMounted(() => {
  syncAppViewportHeight();
  if (isAdminRoute) return;
  window.addEventListener("resize", handleViewportResize);
  window.addEventListener("orientationchange", handleOrientationChange);
  window.visualViewport?.addEventListener("resize", handleViewportResize);
  document.addEventListener("fullscreenchange", handleFullscreenChange);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("pagehide", handlePageExit);
  window.addEventListener("beforeunload", handlePageExit);
  if (ready.value) {
    connectWebSocket();
    void loadBootstrap();
    if (canMutate.value) {
      void loadUserNote();
    }
  }
});

onBeforeUnmount(() => {
  destroyed = true;
  if (isAdminRoute) {
    document.documentElement.style.removeProperty(APP_VIEWPORT_HEIGHT_CSS_VAR);
    return;
  }
  window.removeEventListener("resize", handleViewportResize);
  window.removeEventListener("orientationchange", handleOrientationChange);
  window.visualViewport?.removeEventListener("resize", handleViewportResize);
  document.removeEventListener("fullscreenchange", handleFullscreenChange);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  window.removeEventListener("pagehide", handlePageExit);
  window.removeEventListener("beforeunload", handlePageExit);
  const listElement = messageListRef.value?.listWrapper ?? null;
  if (listElement instanceof HTMLElement) {
    listElement.removeEventListener("scroll", handleMessageListScroll);
  }
  document.documentElement.style.removeProperty(APP_VIEWPORT_HEIGHT_CSS_VAR);
  clearCooldownInterval();
  if (noteSaveTimeoutId !== null) {
    window.clearTimeout(noteSaveTimeoutId);
    noteSaveTimeoutId = null;
  }
  if (environmentSnapshotTimeoutId !== null) {
    window.clearTimeout(environmentSnapshotTimeoutId);
    environmentSnapshotTimeoutId = null;
  }
  stopSessionHeartbeat();
  clearStampRemovalTimeouts();
  activeStamps.value = [];
  handlePageExit();
});
</script>

<template>
  <div class="beaver-root">
    <AdminScreen v-if="isAdminRoute" />

    <!-- ロード中 / エラー画面 -->
    <LoadingScreen
      v-else-if="loadError.length > 0 && !hasBootstrapped && ready"
      :logo-url="logoUrl"
      :load-error="loadError"
      @retry="loadBootstrap"
    />

    <!-- 登録画面（ニックネーム＋本名）。Google ログインは廃止し自己申告に統一。 -->
    <section v-else-if="!ready" class="beaver-auth-screen">
      <img
        :src="logoUrl"
        alt="BEAVER"
        class="beaver-auth-logo"
        @dblclick="openReadonlyPasswordModal"
      />
      <h1>ニックネーム登録</h1>
      <p>
        コメントやメンバー一覧に表示するニックネームと、本名を登録してください。後から変更できます。
      </p>
      <form class="beaver-auth-form" @submit.prevent="registerIdentity">
        <input
          v-model.trim="nicknameDraft"
          class="beaver-auth-input"
          type="text"
          maxlength="32"
          placeholder="ニックネーム"
        />
        <input
          v-model.trim="realNameDraft"
          class="beaver-auth-input"
          type="text"
          placeholder="苗字 名前"
        />
        <button type="submit" class="beaver-send-btn">開始</button>
      </form>
      <p v-if="authError.length > 0" class="beaver-auth-error">
        {{ authError }}
      </p>

      <div v-if="readonlyPasswordModalVisible" class="beaver-modal-backdrop">
        <section class="beaver-question-modal">
          <h2>閲覧モード</h2>
          <form
            class="beaver-nickname-form"
            @submit.prevent="startReadonlyMode"
          >
            <input
              v-model.trim="readonlyPasswordDraft"
              class="beaver-auth-input"
              type="password"
              autocomplete="current-password"
              placeholder="パスワード"
            />
            <p v-if="readonlyAuthError.length > 0" class="beaver-auth-error">
              {{ readonlyAuthError }}
            </p>
            <div class="beaver-modal-actions">
              <button
                type="submit"
                class="beaver-send-btn"
                :disabled="readonlyPasswordDraft.trim().length === 0"
              >
                開く
              </button>
              <button
                type="button"
                class="beaver-secondary-btn"
                @click="closeReadonlyPasswordModal"
              >
                キャンセル
              </button>
            </div>
          </form>
        </section>
      </div>
    </section>

    <!-- メイン画面 -->
    <div v-else class="beaver-app">
      <!--
        スマホ用: 上部メンバートグルバー
        PC では非表示（CSS で制御）
      -->
      <MobileTopBar
        class="mobile-only"
        :participants="visibleParticipants"
        :featured="featuredComments"
        @select="scrollToComment"
      />

      <!-- 左ペイン: スタンプ -->
      <aside v-if="!readonlyMode" class="beaver-stamp-sidebar pc-only">
        <p class="beaver-stamp-title">
          <Icon
            icon="mdi:sticker-emoji"
            class="mr-1"
            style="vertical-align: -0.125em"
          />
          スタンプ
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
          @toggle-animations="toggleStampAnimations"
        />
      </aside>

      <!-- 中ペイン: メッセージ一覧 + 入力エリア -->
      <main class="beaver-main">
        <div class="beaver-main-tabs">
          <button
            type="button"
            class="beaver-main-tab"
            :class="{ 'is-active': activeMainTab === 'chat' }"
            aria-label="チャット"
            @click="activeMainTab = 'chat'"
          >
            <Icon icon="mdi:chat-outline" class="beaver-main-tab-icon" />
            <span class="beaver-main-tab-label">チャット</span>
          </button>
          <button
            v-if="!readonlyMode"
            type="button"
            class="beaver-main-tab"
            :class="{ 'is-active': activeMainTab === 'note' }"
            aria-label="メモ"
            @click="activeMainTab = 'note'"
          >
            <Icon icon="mdi:note-edit-outline" class="beaver-main-tab-icon" />
            <span class="beaver-main-tab-label">メモ</span>
          </button>
          <button
            v-if="!readonlyMode"
            type="button"
            class="beaver-main-tab"
            aria-label="名前の変更"
            @click="openNicknameModal"
          >
            <Icon icon="mdi:account-edit-outline" class="beaver-main-tab-icon" />
            <span class="beaver-main-tab-label">名前の変更</span>
          </button>
          <button
            type="button"
            class="beaver-main-tab"
            :class="{ 'is-active': scrollLocked }"
            :aria-pressed="scrollLocked"
            aria-label="スクロール固定"
            @click="toggleScrollLock"
          >
            <Icon
              :icon="scrollLocked ? 'mdi:lock-outline' : 'mdi:lock-open-outline'"
              class="beaver-main-tab-icon"
            />
            <span class="beaver-main-tab-label">スクロール固定</span>
          </button>
        </div>

        <div v-if="activeMainTab === 'chat'" class="beaver-chat-panel">
          <MessageList
            ref="messageListRef"
            :messages="messages"
            :load-error="loadError"
            :reaction-types="reactionTypes"
            :resolve-stamp-path="resolveStampPath"
            :reactions-disabled="readonlyMode"
            @toggle-reaction="handleToggleReaction"
            @reaction-hovered="handleReactionHovered"
          />

          <!-- 固定中に未閲覧の新着があるときだけ表示。クリックで最下部へ移動。 -->
          <button
            v-if="hasNewComments"
            type="button"
            class="beaver-new-comment-banner"
            @click="jumpToLatest"
          >
            新規コメント
          </button>
        </div>

        <section
          v-if="activeMainTab === 'note' && !readonlyMode"
          class="beaver-note-panel"
        >
          <div class="beaver-note-toolbar">
            <span class="beaver-note-status">
              {{
                noteSaveStatus === "saving"
                  ? "保存中"
                  : noteSaveStatus === "saved"
                    ? "保存済み"
                    : noteSaveStatus === "error"
                      ? "保存失敗"
                      : ""
              }}
            </span>
            <button
              type="button"
              class="beaver-send-btn"
              :disabled="
                questionGenerationPending || userNote.trim().length === 0
              "
              @click="handleGenerateQuestions"
            >
              {{ questionGenerationPending ? "生成中" : "質問生成" }}
            </button>
          </div>
          <textarea
            v-model="userNote"
            class="beaver-note-textarea"
            placeholder="議論で気になった点、聞きたいこと、整理したいことを自由にメモ"
          />
        </section>

        <!-- コメント入力エリア（定型文と質問が上、入力欄が下） -->
        <CommentInput
          v-if="!readonlyMode"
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
          @toggle-stamp-animations="toggleStampAnimations"
          @draft-started="handleDraftStarted"
          @draft-abandoned="handleDraftAbandoned"
          @template-modal-opened="handleTemplateModalOpened"
          @template-selected="handleTemplateSelected"
          @template-snapshot="handleTemplateSnapshot"
          @template-registered="handleTemplateRegistered"
          @template-deleted="handleTemplateDeleted"
        />
      </main>

      <!--
        右サイドバー: 上 50% メンバー / 下 50% 注目されたコメント
        PC のみ表示（CSS で制御）
      -->
      <aside class="beaver-sidebar pc-only">
        <section class="beaver-sidebar-pane">
          <h2 class="beaver-sidebar-title">メンバー</h2>
          <MemberList :participants="visibleParticipants" />
        </section>
        <section class="beaver-sidebar-pane beaver-sidebar-pane-featured">
          <h2 class="beaver-sidebar-title">注目されたコメント</h2>
          <FeaturedComments :items="featuredComments" @select="scrollToComment" />
        </section>
      </aside>

      <!-- スタンプアニメーション用オーバーレイ -->
      <div
        class="stamp-animation-layer"
        :class="{ 'is-hidden': !showStampAnimations }"
      >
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
          </div>
        </transition-group>
      </div>

      <div
        v-if="questionModalMode !== 'hidden' && !readonlyMode"
        class="beaver-modal-backdrop"
      >
        <section class="beaver-question-modal">
          <template v-if="questionModalMode === 'topic'">
            <h2>トピックを選択</h2>
            <p class="beaver-rating-help">
              メモから話題を抽出しました。質問を作りたい話題を選んでください。
            </p>
            <div class="beaver-generated-list">
              <button
                v-for="topic in extractedTopics"
                :key="topic"
                type="button"
                class="beaver-generated-question"
                :disabled="questionGenerationPending"
                @click="handleSelectTopic(topic)"
              >
                {{ topic }}
              </button>
            </div>
            <div class="beaver-modal-actions">
              <button
                type="button"
                class="beaver-secondary-btn"
                :disabled="questionGenerationPending"
                @click="closeTopicSelection"
              >
                やめる
              </button>
            </div>
          </template>
          <template v-else-if="questionModalMode === 'select'">
            <h2>質問を選択</h2>
            <div class="beaver-generated-list">
              <button
                v-for="question in generatedQuestions"
                :key="question.id"
                type="button"
                class="beaver-generated-question"
                @click="handleSelectGeneratedQuestion(question.id)"
              >
                <span>{{ questionStyleLabel(question.style) }}</span>
                {{ question.text }}
              </button>
            </div>
            <div class="beaver-modal-actions">
              <button
                type="button"
                class="beaver-secondary-btn"
                @click="handleNoSuitableQuestion"
              >
                ふさわしいものがない
              </button>
            </div>
          </template>
          <template v-else-if="questionModalMode === 'edit'">
            <h2>質問を編集</h2>
            <textarea
              v-model="questionEditDraft"
              class="beaver-question-edit-textarea"
              maxlength="500"
            />
            <div class="beaver-modal-actions">
              <button
                type="button"
                class="beaver-send-btn"
                :disabled="
                  submitPending || questionEditDraft.trim().length === 0
                "
                @click="submitEditedGeneratedQuestion"
              >
                送信
              </button>
              <button
                type="button"
                class="beaver-secondary-btn"
                @click="cancelGeneratedQuestion"
              >
                質問をやめる
              </button>
            </div>
          </template>
          <template v-else>
            <h2>質問を評価</h2>
            <p class="beaver-rating-help">
              評価すると、次回以降の質問があなたの好みに近づきます。
            </p>
            <div class="beaver-generated-list">
              <div
                v-for="question in generatedQuestions"
                :key="question.id"
                class="beaver-rating-row"
              >
                <p>
                  <span>{{ questionStyleLabel(question.style) }}</span>
                  {{ question.text }}
                </p>
                <div class="beaver-rating-buttons">
                  <button
                    v-for="rating in [1, 2, 3, 4, 5]"
                    :key="rating"
                    type="button"
                    :class="{
                      'is-active': questionRatings[question.id] === rating,
                    }"
                    @click="setQuestionRating(question.id, rating)"
                  >
                    {{ rating }}
                  </button>
                </div>
              </div>
            </div>
            <div class="beaver-modal-actions">
              <button
                type="button"
                class="beaver-send-btn"
                @click="submitQuestionRatings(false)"
              >
                評価を保存
              </button>
              <button
                type="button"
                class="beaver-secondary-btn"
                @click="submitQuestionRatings(true)"
              >
                スキップ
              </button>
            </div>
          </template>
        </section>
      </div>

      <div
        v-if="nicknameModalVisible && !readonlyMode"
        class="beaver-modal-backdrop"
      >
        <section class="beaver-question-modal">
          <h2>名前の変更</h2>
          <form
            class="beaver-nickname-form"
            @submit.prevent="saveNicknameChange"
          >
            <input
              v-model.trim="nicknameEditDraft"
              class="beaver-auth-input"
              type="text"
              maxlength="32"
              placeholder="ニックネーム"
            />
            <p v-if="nicknameChangeError.length > 0" class="beaver-auth-error">
              {{ nicknameChangeError }}
            </p>
            <div class="beaver-modal-actions">
              <button
                type="submit"
                class="beaver-send-btn"
                :disabled="
                  nicknameChangePending || nicknameEditDraft.trim().length === 0
                "
              >
                変更
              </button>
              <button
                type="button"
                class="beaver-secondary-btn"
                @click="closeNicknameModal"
              >
                キャンセル
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>

    <!-- アンケート回答ポップアップ（画面中央・ログイン済みのみ表示） -->
    <PollPopup
      :poll="activePoll"
      :disabled="pollSubmitting"
      @answer="submitPollAnswer"
      @timeout="onPollTimeout"
      @displayed="onPollDisplayed"
    />
    <PollResultsModal
      :results="visiblePollResults"
      @close="closePollResultsLocally"
    />

    <!-- GPT への問い合わせ（トピック抽出・質問生成）中は中央スピナーで待機を明示する。 -->
    <div v-if="questionGenerationPending" class="beaver-loading-overlay">
      <span
        class="beaver-dual-spinner"
        role="status"
        aria-label="生成中"
      ></span>
    </div>
  </div>
</template>
