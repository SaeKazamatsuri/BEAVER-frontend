<script setup lang="ts">
import { ref } from "vue";
import type { QuestionItem } from "../lib/types";
import QuestionBar from "./QuestionBar.vue";
import TemplateButtons from "./TemplateButtons.vue";

// コメント入力エリアコンポーネント
// 上部: AI質問一覧と定型文 → 下部: テキスト入力
const props = defineProps<{
  latestQuestion: QuestionItem | null;
  submitPending: boolean;
}>();

const emit = defineEmits<{
  (e: "send-comment", text: string): void;
  (e: "send-template", text: string): void;
  (e: "send-question"): void;
}>();

const msg = ref("");
const msgInput = ref<HTMLTextAreaElement | null>(null);

// テキスト送信
function handleSubmit(): void {
  const text = msg.value.trim();
  if (text.length === 0 || props.submitPending) return;
  emit("send-comment", text);
  msg.value = "";
  msgInput.value?.focus();
}

// 親から msgInput にフォーカスできるように公開
defineExpose({ msgInput });
</script>

<template>
  <div class="beaver-bottom-area">
    <!-- 上段：AI質問 と 定型文 -->
    <div class="beaver-input-top-row">
      <!-- AI質問ショートカット -->
      <QuestionBar
        v-if="latestQuestion !== null"
        :question="latestQuestion"
        :disabled="submitPending"
        @send="emit('send-question')"
      />

      <!-- 定型文（入力欄の上、横スワイプ） -->
      <TemplateButtons
        :disabled="submitPending"
        @send="(text) => emit('send-template', text)"
      />
    </div>

    <!-- 下段：テキスト入力＋送信 -->
    <form class="beaver-input-row" @submit.prevent="handleSubmit">
      <textarea
        ref="msgInput"
        v-model.trim="msg"
        class="beaver-textarea"
        placeholder="コメントを入力... (Ctrl+Enter で送信)"
        rows="2"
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
