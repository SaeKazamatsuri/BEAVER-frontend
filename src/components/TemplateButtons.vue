<script setup lang="ts">
import { ref, onMounted } from "vue";
import { Icon } from "@iconify/vue";

// 定型文ボタン群コンポーネント（ローカルストレージ管理）
defineProps<{
  disabled: boolean;
}>();

const emit = defineEmits<{
  (e: "send", text: string): void;
}>();

const STORAGE_KEY = "beaver.frontend.templates";

const templates = ref<string[]>([]);
const defaultTemplates = ["こんにちは", "ありがとうございました"];

const isModalOpen = ref(false);
const newTemplateText = ref("");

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
  if (newTemplateText.value.trim().length > 0) {
    templates.value.push(newTemplateText.value.trim());
    save();
    newTemplateText.value = "";
  }
}

function removeTemplate(index: number) {
  if (window.confirm(`「${templates.value[index]}」を削除しますか？`)) {
    templates.value.splice(index, 1);
    save();
  }
}

function openModal() {
  isModalOpen.value = true;
}

function closeModal() {
  isModalOpen.value = false;
  newTemplateText.value = "";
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
          :title="tmpl"
          @click="emit('send', tmpl)"
        >
          {{ tmpl }}
        </button>
      </div>
      <button type="button" class="beaver-template-manage" @click="openModal">
        <Icon icon="mdi:cog" style="vertical-align: -0.125em;" /> 定型文を管理
      </button>
    </div>

    <!-- 定型文管理モーダル -->
    <div v-if="isModalOpen" class="beaver-modal-overlay" @click.self="closeModal">
      <div class="beaver-modal-content">
        <h3 class="beaver-modal-title">定型文を管理</h3>
        
        <div class="beaver-modal-list">
          <div v-for="(tmpl, idx) in templates" :key="idx" class="beaver-modal-list-item">
            <span class="beaver-modal-list-text">{{ tmpl }}</span>
            <button class="beaver-modal-delete-btn" @click="removeTemplate(idx)" title="削除">&times;</button>
          </div>
        </div>

        <div class="beaver-modal-add-form">
          <input 
            v-model="newTemplateText" 
            type="text" 
            placeholder="新しい定型文を入力" 
            class="beaver-modal-input"
            @keydown.enter.prevent="addTemplate"
          />
          <button type="button" class="beaver-modal-add-btn" @click="addTemplate" :disabled="!newTemplateText.trim()">
            追加
          </button>
        </div>

        <button type="button" class="beaver-modal-close-btn" @click="closeModal">
          閉じる
        </button>
      </div>
    </div>
  </div>
</template>
