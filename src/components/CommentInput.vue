<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import type { QuestionItem, StampAsset } from "../lib/types";
import QuestionBar from "./QuestionBar.vue";
import StampPanel from "./StampPanel.vue";
import TemplateButtons from "./TemplateButtons.vue";

// コメント入力エリアコンポーネント
// 上部: AI質問一覧と定型文 → 下部: テキスト入力
const props = defineProps<{
  latestQuestion: QuestionItem | null;
  submitPending: boolean;
  stamps: StampAsset[];
  cooldownActive: boolean;
  cooldownRemaining: number;
  cooldownDuration: number;
  resolveStampPath: (path: string | null) => string;
  showStampAnimations: boolean;
}>();

const emit = defineEmits<{
  (e: "send-comment", payload: { text: string; draftDurationMs: number }): void;
  (e: "send-template", text: string): void;
  (e: "send-question"): void;
  (e: "send-stamp", stampName: string): void;
  (e: "toggle-stamp-animations"): void;
  (e: "draft-started"): void;
  (
    e: "draft-abandoned",
    payload: {
      draftDurationMs: number;
      abandonReason: "cleared" | "inactive" | "unmounted";
    },
  ): void;
  (e: "template-modal-opened"): void;
  (e: "template-selected", text: string): void;
  (e: "template-snapshot", templates: string[]): void;
  (e: "template-registered", text: string): void;
  (e: "template-deleted", text: string): void;
}>();

const APP_VIEWPORT_HEIGHT_CSS_VAR = "--app-viewport-height";
const DRAFT_INACTIVITY_MS = 30_000;

const msg = ref("");
const msgInput = ref<HTMLTextAreaElement | null>(null);
const inputRow = ref<HTMLFormElement | null>(null);

// スマホ判定
const isMobile = ref(false);
let draftStartedAtMs: number | null = null;
let draftInactivityTimeoutId: number | null = null;

function checkMobile(): void {
  isMobile.value = window.innerWidth <= 768;
}

function syncAppViewportHeight(): void {
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  document.documentElement.style.setProperty(
    APP_VIEWPORT_HEIGHT_CSS_VAR,
    `${Math.max(0, Math.round(viewportHeight))}px`,
  );
}

function handleInputFocus(): void {
  window.requestAnimationFrame(() => {
    syncAppViewportHeight();
    inputRow.value?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  });
}

onMounted(() => {
  checkMobile();
  window.addEventListener("resize", checkMobile);
});

onUnmounted(() => {
  if (draftStartedAtMs !== null && msg.value.trim().length > 0) {
    emitDraftAbandoned("unmounted");
  }
  clearDraftInactivityTimer();
  window.removeEventListener("resize", checkMobile);
});

// テキスト送信
function handleSubmit(): void {
  const text = msg.value.trim();
  if (text.length === 0 || props.submitPending) return;
  const draftDurationMs =
    draftStartedAtMs === null ? 0 : Math.max(0, Date.now() - draftStartedAtMs);
  resetDraftTracking();
  emit("send-comment", { text, draftDurationMs });
  msg.value = "";
  msgInput.value?.focus();
}

// 親から msgInput にフォーカスできるように公開
defineExpose({ msgInput });

watch(msg, (value, previousValue) => {
  const trimmed = value.trim();
  const previousTrimmed = previousValue.trim();

  if (trimmed.length > 0) {
    ensureDraftStarted();
    scheduleDraftInactivityTimeout();
    return;
  }

  clearDraftInactivityTimer();
  if (draftStartedAtMs !== null && previousTrimmed.length > 0) {
    emitDraftAbandoned("cleared");
  }
});

function ensureDraftStarted(): void {
  if (draftStartedAtMs !== null) return;

  draftStartedAtMs = Date.now();
  emit("draft-started");
}

function scheduleDraftInactivityTimeout(): void {
  clearDraftInactivityTimer();
  draftInactivityTimeoutId = window.setTimeout(() => {
    if (draftStartedAtMs === null || msg.value.trim().length === 0) return;
    emitDraftAbandoned("inactive");
  }, DRAFT_INACTIVITY_MS);
}

function clearDraftInactivityTimer(): void {
  if (draftInactivityTimeoutId === null) return;
  window.clearTimeout(draftInactivityTimeoutId);
  draftInactivityTimeoutId = null;
}

function emitDraftAbandoned(
  abandonReason: "cleared" | "inactive" | "unmounted",
): void {
  if (draftStartedAtMs === null) return;

  const draftDurationMs = Math.max(0, Date.now() - draftStartedAtMs);
  clearDraftInactivityTimer();
  draftStartedAtMs = null;
  emit("draft-abandoned", {
    draftDurationMs,
    abandonReason,
  });
}

function resetDraftTracking(): void {
  clearDraftInactivityTimer();
  draftStartedAtMs = null;
}
</script>

<template>
  <div class="beaver-bottom-area">
    <!-- スマホ専用：スタンプ横リスト -->
    <div class="mobile-stamp-row mobile-only">
      <StampPanel
        :stamps="stamps"
        :cooldown-active="cooldownActive"
        :cooldown-remaining="cooldownRemaining"
        :cooldown-duration="cooldownDuration"
        :disabled="submitPending"
        :resolve-stamp-path="resolveStampPath"
        :show-stamp-animations="showStampAnimations"
        @send="(stampName) => emit('send-stamp', stampName)"
        @toggle-animations="emit('toggle-stamp-animations')"
      />
    </div>

    <!-- 上段：AI質問 と 定型文（同一横スクロール列） -->
    <div class="beaver-input-top-row">
      <TemplateButtons
        :disabled="submitPending"
        :cooldown-active="cooldownActive"
        :cooldown-remaining="cooldownRemaining"
        :cooldown-duration="cooldownDuration"
        @send="(text) => emit('send-template', text)"
        @modal-opened="emit('template-modal-opened')"
        @selected="(text) => emit('template-selected', text)"
        @snapshot="(templates) => emit('template-snapshot', templates)"
        @registered="(text) => emit('template-registered', text)"
        @deleted="(text) => emit('template-deleted', text)"
      >
        <template #prefix>
          <QuestionBar
            v-if="latestQuestion !== null"
            :question="latestQuestion"
            :disabled="submitPending"
            @send="emit('send-question')"
          />
        </template>
      </TemplateButtons>
    </div>

    <!-- 下段：テキスト入力＋送信 -->
    <form
      ref="inputRow"
      class="beaver-input-row"
      @submit.prevent="handleSubmit"
    >
      <textarea
        ref="msgInput"
        v-model.trim="msg"
        class="beaver-textarea"
        :placeholder="isMobile ? 'コメントを入力' : 'コメントを入力 (Ctrl+Enterで送信)'"
        rows="1"
        @focus="handleInputFocus"
        @keydown.ctrl.enter.prevent="handleSubmit"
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
</template>
