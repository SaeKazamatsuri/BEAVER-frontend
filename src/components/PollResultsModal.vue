<script setup lang="ts">
import type { PollResults } from "../lib/types";

const props = defineProps<{
  results: PollResults | null;
}>();

const emit = defineEmits<{
  (e: "close"): void;
}>();

function optionCount(index: number): number {
  return props.results?.optionCounts[index] ?? 0;
}

function optionPercentage(index: number): number {
  const results = props.results;
  if (results === null || results.answerCount <= 0) return 0;
  return (optionCount(index) / results.answerCount) * 100;
}

function optionBarWidth(index: number): string {
  const results = props.results;
  if (results === null) return "0%";
  const count = optionCount(index);
  if (count <= 0) return "0%";
  const maxCount = Math.max(...results.optionCounts, 0);
  if (maxCount <= 0) return "0%";
  return `${(count / maxCount) * 100}%`;
}
</script>

<template>
  <div
    v-if="results"
    class="beaver-poll-results-overlay"
    role="dialog"
    aria-modal="true"
  >
    <div class="beaver-poll-results-card">
      <div class="beaver-poll-results-header">
        <h2>投票結果</h2>
        <button
          class="beaver-poll-results-close"
          type="button"
          aria-label="投票結果を閉じる"
          @click="emit('close')"
        >
          ×
        </button>
      </div>
      <p class="beaver-poll-results-question">{{ results.question }}</p>
      <p class="beaver-poll-results-summary">
        {{ results.answerCount }} / {{ results.deliveredCount }} 人回答
        （{{ (results.answerRate * 100).toFixed(1) }}%）
      </p>
      <div class="beaver-poll-results-chart">
        <div
          v-for="(option, index) in results.options"
          :key="`${results.runId}:${index}`"
          class="beaver-poll-results-row"
        >
          <div class="beaver-poll-results-label">{{ option }}</div>
          <div class="beaver-poll-results-bar-area">
            <div
              v-if="optionCount(index) > 0"
              class="beaver-poll-results-bar"
              :style="{ width: optionBarWidth(index) }"
            ></div>
            <span class="beaver-poll-results-count">
              {{ optionCount(index) }}票 / {{ optionPercentage(index).toFixed(1) }}%
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
