<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";

import logoUrl from "../assets/BEAVERlogo.png";
import {
  buildClientWsUrl,
  createPoll,
  fetchBehaviorEvents,
  fetchClientBootstrap,
  fetchPollResults,
  fetchPolls,
  fetchReactionMode,
  generateSakuraNames,
  postSakuraComment,
  setPollResultsDisplay,
  setReactionMode,
  startPoll,
} from "../lib/api";
import type {
  BehaviorEventItem,
  ParticipantItem,
  PollItem,
  PollResults,
  PollResultsDisplayTarget,
  ReactionMode,
  ReactionType,
} from "../lib/types";
import { isWsEnvelope } from "../lib/types";

type AdminPanel = "polls" | "reactions" | "sakura" | "tracking";
type ConnectionStatus = "未接続" | "接続中" | "接続済み" | "切断";

interface PanelItem {
  key: AdminPanel;
  label: string;
}

const panels: PanelItem[] = [
  { key: "polls", label: "アンケート" },
  { key: "reactions", label: "リアクション" },
  { key: "sakura", label: "サクラコメント" },
  { key: "tracking", label: "トラッキング" },
];

const displayTargets: Array<{
  key: PollResultsDisplayTarget;
  label: string;
}> = [
  { key: "frontend", label: "フロントのみ" },
  { key: "client", label: "クライアントのみ" },
  { key: "both", label: "両方" },
  { key: "none", label: "非表示" },
];

const adminIdentity = {
  name: "admin",
  realName: "admin",
} as const;

const activePanel = ref<AdminPanel>("polls");
const sessionName = ref(readSessionQuery() || "default");
const passwordDraft = ref("");
const authError = ref("");
const authenticated = ref(false);
const connectionStatus = ref<ConnectionStatus>("未接続");
const statusMessage = ref("");
const loadError = ref("");
const participants = ref<ParticipantItem[]>([]);
const reactionMode = ref<ReactionMode>("single_thumb");
const reactionTypes = ref<ReactionType[]>([{ key: "like", label: "いいね", emoji: "👍" }]);
const selectedReactionMode = ref<ReactionMode>("single_thumb");

const polls = ref<PollItem[]>([]);
const pollQuestion = ref("");
const pollOptions = ref(["", "", "", ""]);
const pollDurationSec = ref(20);
const selectedPollResults = ref<PollResults | null>(null);
const pollPending = ref(false);

const sakuraDisplayName = ref("");
const sakuraOperatorName = ref("admin");
const sakuraText = ref("");
const sakuraCandidates = ref<string[]>([]);
const sakuraPending = ref(false);

const behaviorEvents = ref<BehaviorEventItem[]>([]);
const behaviorEventType = ref("");
const behaviorActorRealName = ref("");
const behaviorPending = ref(false);

const clientSessionId = createClientSessionId();
let socket: WebSocket | null = null;
let reconnectTimeoutId: number | null = null;
let reconnectAttempts = 0;
let destroyed = false;

const expectedPassword = computed(() => sessionName.value.trim() || "default");

const visibleParticipants = computed<ParticipantItem[]>(() =>
  participants.value.filter(
    (participant) =>
      participant.name !== adminIdentity.name ||
      participant.realName !== adminIdentity.realName,
  ),
);

const participantNames = computed(() => {
  const names: string[] = [];
  const seen = new Set<string>();
  visibleParticipants.value.forEach((participant) => {
    const name = participant.name.trim();
    if (name.length === 0 || seen.has(name)) {
      return;
    }
    seen.add(name);
    names.push(name);
  });
  return names;
});
const selectedPanelLabel = computed(
  () => panels.find((panel) => panel.key === activePanel.value)?.label ?? "",
);
const reactionModeLabel = computed(() =>
  reactionMode.value === "single_thumb" ? "1ボタン方式" : "5ボタン方式",
);
const reactionTypeText = computed(() =>
  reactionTypes.value
    .map((reactionType) => `${reactionType.emoji}${reactionType.label}`)
    .join(" / "),
);

function readSessionQuery(): string {
  const params = new URLSearchParams(window.location.search);
  return params.get("session")?.trim() ?? "";
}

function createClientSessionId(): string {
  if (typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `admin-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function createConnectionId(): string {
  if (typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `admin-presence-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function authenticate(): void {
  if (passwordDraft.value.trim() !== expectedPassword.value) {
    authError.value = "パスワードが正しくありません。";
    return;
  }
  authError.value = "";
  authenticated.value = true;
  void initializeAdmin();
}

async function initializeAdmin(): Promise<void> {
  try {
    await loadBootstrap();
    await Promise.all([loadPolls(), loadReactionMode()]);
    connectWebSocket();
  } catch (error) {
    loadError.value =
      error instanceof Error ? error.message : "管理画面の初期化に失敗しました。";
  }
}

async function loadBootstrap(): Promise<void> {
  const response = await fetchClientBootstrap(
    sessionName.value,
    adminIdentity.name,
    adminIdentity.realName,
    clientSessionId,
  );
  sessionName.value = response.session;
  participants.value = [...response.participants];
  reactionMode.value = response.reactionMode;
  selectedReactionMode.value = response.reactionMode;
  reactionTypes.value = [...response.reactionTypes];
}

async function loadReactionMode(): Promise<void> {
  const response = await fetchReactionMode(sessionName.value);
  reactionMode.value = response.mode;
  selectedReactionMode.value = response.mode;
  reactionTypes.value = [...response.reactionTypes];
}

async function loadPolls(): Promise<void> {
  pollPending.value = true;
  try {
    polls.value = await fetchPolls(sessionName.value);
  } finally {
    pollPending.value = false;
  }
}

function validPollOptions(): string[] {
  return pollOptions.value.map((option) => option.trim()).filter(Boolean);
}

async function submitPoll(): Promise<void> {
  const question = pollQuestion.value.trim();
  const options = validPollOptions();
  if (question.length === 0) {
    statusMessage.value = "質問文を入力してください。";
    return;
  }
  if (options.length < 2) {
    statusMessage.value = "選択肢を2個以上入力してください。";
    return;
  }

  pollPending.value = true;
  try {
    await createPoll({
      session: sessionName.value,
      question,
      options,
      durationSec: Math.max(1, Math.round(pollDurationSec.value)),
    });
    pollQuestion.value = "";
    pollOptions.value = ["", "", "", ""];
    statusMessage.value = "アンケートを登録しました。";
    await loadPolls();
  } catch (error) {
    statusMessage.value =
      error instanceof Error ? error.message : "アンケート登録に失敗しました。";
  } finally {
    pollPending.value = false;
  }
}

async function handleStartPoll(poll: PollItem): Promise<void> {
  pollPending.value = true;
  try {
    await startPoll(sessionName.value, poll.id);
    statusMessage.value = "アンケートを配信しました。";
  } catch (error) {
    statusMessage.value =
      error instanceof Error ? error.message : "アンケート配信に失敗しました。";
  } finally {
    pollPending.value = false;
  }
}

async function showPollResults(poll: PollItem): Promise<void> {
  pollPending.value = true;
  try {
    selectedPollResults.value = await fetchPollResults(sessionName.value, poll.id);
    statusMessage.value = "集計を更新しました。";
  } catch (error) {
    statusMessage.value =
      error instanceof Error ? error.message : "集計取得に失敗しました。";
  } finally {
    pollPending.value = false;
  }
}

async function displayPollResults(
  poll: PollItem,
  target: PollResultsDisplayTarget,
): Promise<void> {
  pollPending.value = true;
  try {
    const response = await setPollResultsDisplay({
      session: sessionName.value,
      pollId: poll.id,
      target,
    });
    selectedPollResults.value =
      response.state === "displayed" ? response.payload.results : null;
    statusMessage.value =
      target === "none" ? "結果を非表示にしました。" : "結果表示を更新しました。";
  } catch (error) {
    statusMessage.value =
      error instanceof Error ? error.message : "結果表示の更新に失敗しました。";
  } finally {
    pollPending.value = false;
  }
}

async function applyReactionMode(): Promise<void> {
  try {
    const response = await setReactionMode({
      session: sessionName.value,
      mode: selectedReactionMode.value,
      operatorName: "admin",
    });
    reactionMode.value = response.mode;
    reactionTypes.value = [...response.reactionTypes];
    statusMessage.value = "リアクション方式を更新しました。";
  } catch (error) {
    statusMessage.value =
      error instanceof Error ? error.message : "リアクション方式の更新に失敗しました。";
  }
}

function chooseSakuraName(name: string): void {
  sakuraDisplayName.value = name;
}

async function handleGenerateSakuraNames(): Promise<void> {
  sakuraPending.value = true;
  try {
    const response = await generateSakuraNames({
      session: sessionName.value,
      participantNames: participantNames.value,
    });
    sakuraCandidates.value = [...response.candidates];
    if (response.candidates[0] !== undefined) {
      sakuraDisplayName.value = response.candidates[0];
    }
    statusMessage.value = "投稿名義候補を生成しました。";
  } catch (error) {
    statusMessage.value =
      error instanceof Error ? error.message : "投稿名義候補の生成に失敗しました。";
  } finally {
    sakuraPending.value = false;
  }
}

async function submitSakuraComment(): Promise<void> {
  const displayName = sakuraDisplayName.value.trim();
  const text = sakuraText.value.trim();
  const operatorName = sakuraOperatorName.value.trim() || "admin";
  if (displayName.length === 0) {
    statusMessage.value = "投稿名義を入力してください。";
    return;
  }
  if (text.length === 0) {
    statusMessage.value = "本文を入力してください。";
    return;
  }

  sakuraPending.value = true;
  try {
    await postSakuraComment({
      session: sessionName.value,
      displayName,
      text,
      operatorName,
    });
    sakuraText.value = "";
    statusMessage.value = "サクラコメントを送信しました。";
  } catch (error) {
    statusMessage.value =
      error instanceof Error ? error.message : "サクラコメント送信に失敗しました。";
  } finally {
    sakuraPending.value = false;
  }
}

async function loadBehaviorEvents(): Promise<void> {
  behaviorPending.value = true;
  try {
    behaviorEvents.value = await fetchBehaviorEvents({
      session: sessionName.value,
      limit: 100,
      eventType: behaviorEventType.value,
      actorRealName: behaviorActorRealName.value,
    });
    statusMessage.value = `${behaviorEvents.value.length}件のログを表示中です。`;
  } catch (error) {
    statusMessage.value =
      error instanceof Error ? error.message : "トラッキングログ取得に失敗しました。";
  } finally {
    behaviorPending.value = false;
  }
}

function payloadSummary(payload: Record<string, unknown>): string {
  return Object.entries(payload)
    .slice(0, 4)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(", ");
}

function csvValue(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function downloadBehaviorCsv(): void {
  if (behaviorEvents.value.length === 0) {
    statusMessage.value = "出力するログがありません。";
    return;
  }

  const rows = [
    ["発生時刻", "表示名", "本名", "イベント", "対象", "ID", "payload"],
    ...behaviorEvents.value.map((event) => [
      event.occurredAt,
      event.actorName,
      event.actorRealName,
      event.eventType,
      event.targetType ?? "",
      event.targetId === null ? "" : String(event.targetId),
      JSON.stringify(event.payload),
    ]),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map(csvValue).join(",")).join("\r\n")}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${sessionName.value}_behavior.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function connectWebSocket(): void {
  disconnectWebSocket();
  connectionStatus.value = "接続中";
  const connectionId = createConnectionId();
  const ws = new WebSocket(
    buildClientWsUrl(
      sessionName.value,
      adminIdentity.name,
      adminIdentity.realName,
      connectionId,
      clientSessionId,
    ),
  );

  ws.onopen = () => {
    if (socket !== ws) return;
    reconnectAttempts = 0;
    connectionStatus.value = "接続済み";
  };

  ws.onerror = () => {
    if (socket !== ws) return;
    ws.close();
  };

  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    connectionStatus.value = "切断";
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

    if (parsed.type === "presence.updated" && parsed.payload.session === sessionName.value) {
      participants.value = [...parsed.payload.participants];
    } else if (
      parsed.type === "reaction.mode.updated" &&
      parsed.payload.session === sessionName.value
    ) {
      reactionMode.value = parsed.payload.mode;
      selectedReactionMode.value = parsed.payload.mode;
      reactionTypes.value = [...parsed.payload.reactionTypes];
    } else if (
      parsed.type === "behavior.event.created" &&
      parsed.payload.session === sessionName.value
    ) {
      void loadBehaviorEvents();
    } else if (
      parsed.type === "poll.results.displayed" &&
      parsed.payload.session === sessionName.value
    ) {
      const current = selectedPollResults.value;
      if (current === null || current.pollId === parsed.payload.results.pollId) {
        selectedPollResults.value = parsed.payload.results;
      }
    } else if (
      parsed.type === "poll.results.hidden" &&
      parsed.payload.session === sessionName.value
    ) {
      selectedPollResults.value = null;
    }
  };

  socket = ws;
}

function scheduleReconnect(): void {
  if (destroyed || !authenticated.value || reconnectTimeoutId !== null) return;
  reconnectAttempts += 1;
  const delayMs = Math.min(5000, reconnectAttempts * 1000);
  reconnectTimeoutId = window.setTimeout(() => {
    reconnectTimeoutId = null;
    connectWebSocket();
  }, delayMs);
}

function disconnectWebSocket(): void {
  if (reconnectTimeoutId !== null) {
    window.clearTimeout(reconnectTimeoutId);
    reconnectTimeoutId = null;
  }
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

watch(activePanel, (panel) => {
  if (!authenticated.value) return;
  if (panel === "tracking" && behaviorEvents.value.length === 0) {
    void loadBehaviorEvents();
  }
});

onBeforeUnmount(() => {
  destroyed = true;
  disconnectWebSocket();
});
</script>

<template>
  <section v-if="!authenticated" class="beaver-admin-auth">
    <img :src="logoUrl" alt="BEAVER" class="beaver-auth-logo" />
    <h1>実験者画面</h1>
    <p>セッション「{{ sessionName }}」の管理画面を開きます。</p>
    <form class="beaver-auth-form" @submit.prevent="authenticate">
      <input
        v-model.trim="passwordDraft"
        class="beaver-auth-input"
        type="password"
        autocomplete="current-password"
        placeholder="パスワード"
      />
      <button
        type="submit"
        class="beaver-send-btn"
        :disabled="passwordDraft.trim().length === 0"
      >
        開く
      </button>
    </form>
    <p v-if="authError.length > 0" class="beaver-auth-error">
      {{ authError }}
    </p>
  </section>

  <section v-else class="beaver-admin-shell">
    <aside class="beaver-admin-sidebar">
      <div class="beaver-admin-brand">
        <img :src="logoUrl" alt="BEAVER" />
        <div>
          <p>実験者画面</p>
          <span>{{ sessionName }}</span>
        </div>
      </div>
      <div class="beaver-admin-status">
        <span>{{ connectionStatus }}</span>
        <span>{{ visibleParticipants.length }}人接続中</span>
      </div>
      <nav class="beaver-admin-nav" aria-label="管理機能">
        <button
          v-for="panel in panels"
          :key="panel.key"
          type="button"
          :class="{ 'is-active': activePanel === panel.key }"
          @click="activePanel = panel.key"
        >
          {{ panel.label }}
        </button>
      </nav>
    </aside>

    <main class="beaver-admin-main">
      <header class="beaver-admin-main-header">
        <div>
          <h1>{{ selectedPanelLabel }}</h1>
          <p>対象セッション: {{ sessionName }}</p>
        </div>
        <p v-if="statusMessage.length > 0" class="beaver-admin-message">
          {{ statusMessage }}
        </p>
        <p v-if="loadError.length > 0" class="beaver-auth-error">
          {{ loadError }}
        </p>
      </header>

      <section
        v-if="activePanel === 'polls'"
        class="beaver-admin-grid beaver-admin-polls-grid"
      >
        <form class="beaver-admin-section" @submit.prevent="submitPoll">
          <h2>質問を登録</h2>
          <label>
            質問文
            <input v-model.trim="pollQuestion" class="beaver-auth-input" type="text" />
          </label>
          <label v-for="(_, index) in pollOptions" :key="index">
            選択肢{{ index + 1 }}
            <input
              v-model.trim="pollOptions[index]"
              class="beaver-auth-input"
              type="text"
            />
          </label>
          <label>
            制限時間（秒）
            <input
              v-model.number="pollDurationSec"
              class="beaver-auth-input"
              type="number"
              min="1"
              max="600"
            />
          </label>
          <button type="submit" class="beaver-send-btn" :disabled="pollPending">
            登録
          </button>
        </form>

        <section class="beaver-admin-section">
          <div class="beaver-admin-section-header">
            <h2>登録済みアンケート</h2>
            <button
              type="button"
              class="beaver-secondary-btn"
              :disabled="pollPending"
              @click="loadPolls"
            >
              更新
            </button>
          </div>
          <p v-if="polls.length === 0" class="beaver-admin-empty">
            まだアンケートは登録されていません。
          </p>
          <article v-for="poll in polls" :key="poll.id" class="beaver-admin-item">
            <h3>{{ poll.question }}</h3>
            <p>{{ poll.options.join(" / ") }} ／ {{ poll.durationSec }}秒</p>
            <div class="beaver-admin-actions">
              <button type="button" class="beaver-send-btn" @click="handleStartPoll(poll)">
                配信
              </button>
              <button
                type="button"
                class="beaver-secondary-btn"
                @click="showPollResults(poll)"
              >
                集計
              </button>
            </div>
            <div class="beaver-admin-display-targets">
              <button
                v-for="target in displayTargets"
                :key="target.key"
                type="button"
                class="beaver-secondary-btn"
                @click="displayPollResults(poll, target.key)"
              >
                {{ target.label }}
              </button>
            </div>
          </article>
        </section>

        <section class="beaver-admin-section beaver-admin-results">
          <h2>集計</h2>
          <p v-if="selectedPollResults === null" class="beaver-admin-empty">
            集計を表示するアンケートを選択してください。
          </p>
          <template v-else>
            <h3>{{ selectedPollResults.question }}</h3>
            <p>
              回答率:
              {{ (selectedPollResults.answerRate * 100).toFixed(1) }}%
              （{{ selectedPollResults.answerCount }} /
              {{ selectedPollResults.deliveredCount }}人）
            </p>
            <div
              v-for="(option, index) in selectedPollResults.options"
              :key="option"
              class="beaver-admin-result-row"
            >
              <span>{{ option }}</span>
              <strong>{{ selectedPollResults.optionCounts[index] ?? 0 }}票</strong>
            </div>
            <div class="beaver-admin-table-wrap">
              <table class="beaver-admin-table">
                <thead>
                  <tr>
                    <th>表示名</th>
                    <th>本名</th>
                    <th>回答</th>
                    <th>秒</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="answer in selectedPollResults.answers" :key="`${answer.realName}-${answer.createdAt}`">
                    <td>{{ answer.name }}</td>
                    <td>{{ answer.realName }}</td>
                    <td>{{ selectedPollResults.options[answer.optionIndex] ?? "-" }}</td>
                    <td>{{ (answer.responseMs / 1000).toFixed(1) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </section>
      </section>

      <section
        v-else-if="activePanel === 'reactions'"
        class="beaver-admin-section beaver-admin-reactions-panel"
      >
        <h2>リアクション方式</h2>
        <p>現在: {{ reactionModeLabel }}</p>
        <p>{{ reactionTypeText }}</p>
        <div class="beaver-admin-radio-group">
          <label>
            <input v-model="selectedReactionMode" type="radio" value="single_thumb" />
            1ボタン方式
          </label>
          <label>
            <input v-model="selectedReactionMode" type="radio" value="five_buttons" />
            5ボタン方式
          </label>
        </div>
        <button type="button" class="beaver-send-btn" @click="applyReactionMode">
          切り替え
        </button>
      </section>

      <section v-else-if="activePanel === 'sakura'" class="beaver-admin-grid">
        <section class="beaver-admin-section">
          <h2>参加者ニックネーム</h2>
          <p v-if="participantNames.length === 0" class="beaver-admin-empty">
            参加者がまだいません。
          </p>
          <div class="beaver-admin-chip-list">
            <button
              v-for="name in participantNames"
              :key="name"
              type="button"
              class="beaver-secondary-btn"
              @click="chooseSakuraName(name)"
            >
              {{ name }}
            </button>
          </div>
        </section>

        <form class="beaver-admin-section" @submit.prevent="submitSakuraComment">
          <h2>サクラコメント</h2>
          <label>
            投稿名義
            <input v-model.trim="sakuraDisplayName" class="beaver-auth-input" type="text" />
          </label>
          <button
            type="button"
            class="beaver-secondary-btn"
            :disabled="sakuraPending"
            @click="handleGenerateSakuraNames"
          >
            GPTで候補を生成
          </button>
          <div class="beaver-admin-chip-list">
            <button
              v-for="candidate in sakuraCandidates"
              :key="candidate"
              type="button"
              class="beaver-secondary-btn"
              @click="chooseSakuraName(candidate)"
            >
              {{ candidate }}
            </button>
          </div>
          <label>
            実操作者名
            <input v-model.trim="sakuraOperatorName" class="beaver-auth-input" type="text" />
          </label>
          <label>
            本文
            <textarea v-model.trim="sakuraText" class="beaver-admin-textarea" />
          </label>
          <button type="submit" class="beaver-send-btn" :disabled="sakuraPending">
            送信
          </button>
        </form>
      </section>

      <section v-else class="beaver-admin-section">
        <div class="beaver-admin-section-header">
          <h2>トラッキングログ</h2>
          <div class="beaver-admin-actions">
            <button
              type="button"
              class="beaver-send-btn"
              :disabled="behaviorPending"
              @click="loadBehaviorEvents"
            >
              更新
            </button>
            <button type="button" class="beaver-secondary-btn" @click="downloadBehaviorCsv">
              CSV出力
            </button>
          </div>
        </div>
        <div class="beaver-admin-filter-row">
          <label>
            イベント種別
            <input v-model.trim="behaviorEventType" class="beaver-auth-input" type="text" />
          </label>
          <label>
            本名
            <input
              v-model.trim="behaviorActorRealName"
              class="beaver-auth-input"
              type="text"
            />
          </label>
        </div>
        <div class="beaver-admin-table-wrap">
          <table class="beaver-admin-table">
            <thead>
              <tr>
                <th>発生時刻</th>
                <th>表示名</th>
                <th>本名</th>
                <th>イベント</th>
                <th>対象</th>
                <th>ID</th>
                <th>payload</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="event in behaviorEvents" :key="event.id">
                <td>{{ event.occurredAt }}</td>
                <td>{{ event.actorName }}</td>
                <td>{{ event.actorRealName }}</td>
                <td>{{ event.eventType }}</td>
                <td>{{ event.targetType ?? "" }}</td>
                <td>{{ event.targetId ?? "" }}</td>
                <td>{{ payloadSummary(event.payload) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </main>
  </section>
</template>
