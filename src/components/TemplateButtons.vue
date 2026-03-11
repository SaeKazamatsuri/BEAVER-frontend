<script setup lang="ts">
import { ref, onMounted } from "vue";

// 定型文ボタン群コンポーネント（ローカルストレージ管理）
defineProps<{
  disabled: boolean;
}>();

const emit = defineEmits<{
  (e: "send", text: string): void;
}>();

const STORAGE_KEY = "beaver.frontend.templates";

const templates = ref<string[]>([]);
const defaultTemplates = [
  "こんにちは",
  "わかりました",
  "スライドを一つ戻してください",
  "作業時間を延長して欲しいです",
  "ゆっくりお願いします",
  "もう一度説明をお願いします",
  "ここをもう少し詳しく教えてください",
];

onMounted(() => {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored) {
    try {
      const parsed: unknown = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        templates.value = parsed as string[];
      } else {
        templates.value = [...defaultTemplates];
      }
    } catch {
      templates.value = [...defaultTemplates];
    }
  } else {
    templates.value = [...defaultTemplates];
  }
});

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(templates.value));
}

function addTemplate() {
  const newText = window.prompt("新しい定型文を入力してください:");
  if (newText && newText.trim().length > 0) {
    templates.value.push(newText.trim());
    save();
  }
}

function removeTemplate(index: number) {
  if (window.confirm(`「${templates.value[index]}」を削除しますか？`)) {
    templates.value.splice(index, 1);
    save();
  }
}
</script>

<template>
  <div class="beaver-template-container">
    <div class="beaver-template-scroll">
      <div
        v-for="(tmpl, idx) in templates"
        :key="idx"
        class="beaver-template-item"
      >
        <button
          type="button"
          class="beaver-template-btn"
          :disabled="disabled"
          @title="tmpl"
          @click="emit('send', tmpl)"
        >
          {{ tmpl }}
        </button>
        <button
          type="button"
          class="beaver-template-delete"
          title="削除"
          @click="removeTemplate(idx)"
        >
          &times;
        </button>
      </div>
      <button type="button" class="beaver-template-add" @click="addTemplate">
        ＋定型文を追加
      </button>
    </div>
  </div>
</template>
