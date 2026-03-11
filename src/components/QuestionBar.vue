<script setup lang="ts">
import type { QuestionItem } from "../lib/types";

// AI質問ショートカットバーコンポーネント
defineProps<{
  question: QuestionItem;
  disabled: boolean;
}>();

const emit = defineEmits<{
  (e: "send"): void;
}>();
</script>

<template>
  <div class="beaver-question-bar">
    <span class="beaver-question-badge">💡 AI質問</span>
    <button
      type="button"
      class="beaver-question-btn"
      :disabled="disabled"
      @click="emit('send')"
    >
      {{ question.text }}
    </button>
  </div>
</template>
