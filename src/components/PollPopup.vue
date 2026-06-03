<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import type { ActivePoll } from "../lib/types";

// 画面中央のアンケート回答ポップアップ。
// ×ボタンは持たず、回答するか制限時間切れで閉じる（閉じる操作は親が poll を null にする）。
const props = defineProps<{
  poll: ActivePoll | null;
  disabled: boolean;
}>();

const emit = defineEmits<{
  (e: "answer", optionIndex: number): void;
  (e: "timeout"): void;
  (e: "displayed"): void;
}>();

const remainingSec = ref(0);
let timerId: number | null = null;
// 回答済み/タイムアウト済みの二重発火を防ぐ。新しいアンケートが来るたびに false に戻す。
let settled = false;

function clearTimer(): void {
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
}

function computeRemaining(poll: ActivePoll): number {
  const endMs = poll.startedAtMs + poll.durationSec * 1000;
  return Math.max(0, Math.ceil((endMs - Date.now()) / 1000));
}

function tick(): void {
  const poll = props.poll;
  if (poll === null) {
    clearTimer();
    return;
  }
  remainingSec.value = computeRemaining(poll);
  if (remainingSec.value <= 0) {
    clearTimer();
    if (!settled) {
      settled = true;
      emit("timeout");
    }
  }
}

// 新しいアンケート（pollId:runId が変化）ごとに表示・カウントダウンを初期化する。
watch(
  () => (props.poll ? `${props.poll.pollId}:${props.poll.runId}` : null),
  (key) => {
    clearTimer();
    settled = false;
    if (props.poll === null || key === null) return;
    remainingSec.value = computeRemaining(props.poll);
    emit("displayed");
    if (remainingSec.value <= 0) {
      settled = true;
      emit("timeout");
      return;
    }
    timerId = window.setInterval(tick, 250);
  },
  { immediate: true },
);

onBeforeUnmount(clearTimer);

function selectOption(index: number): void {
  if (props.disabled || settled || props.poll === null) return;
  settled = true;
  clearTimer();
  emit("answer", index);
}
</script>

<template>
  <div v-if="poll" class="beaver-poll-overlay" role="dialog" aria-modal="true">
    <div class="beaver-poll-card">
      <div class="beaver-poll-timer" aria-live="polite">残り {{ remainingSec }} 秒</div>
      <p class="beaver-poll-question">{{ poll.question }}</p>
      <div class="beaver-poll-options">
        <button
          v-for="(option, index) in poll.options"
          :key="index"
          type="button"
          class="beaver-poll-option"
          :disabled="disabled"
          @click="selectOption(index)"
        >
          {{ option }}
        </button>
      </div>
    </div>
  </div>
</template>
