<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import { Icon } from "@iconify/vue";

// 定型文ボタン群コンポーネント（ローカルストレージ管理）
const props = defineProps<{
  disabled: boolean;
  cooldownActive?: boolean;
  cooldownRemaining?: number;
  cooldownDuration?: number;
}>();

const emit = defineEmits<{
  (e: "send", text: string): void;
  (e: "modal-opened"): void;
  (e: "selected", text: string): void;
  (e: "snapshot", templates: string[]): void;
  (e: "registered", text: string): void;
  (e: "deleted", text: string): void;
}>();

const STORAGE_KEY = "beaver.frontend.templates";

const templates = ref<string[]>([]);
const defaultTemplates = ["こんにちは", "ありがとうございました"];

const isModalOpen = ref(false);
const newTemplateText = ref("");

const overlayHeightPercent = computed<number>(() => {
  if (!props.cooldownDuration) return 0;
  return Math.max(
    0,
    Math.min(100, ((props.cooldownRemaining || 0) / props.cooldownDuration) * 100),
  );
});

function normalizeTemplates(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const normalized: string[] = [];
  value.forEach((entry) => {
    if (typeof entry !== "string") {
      return;
    }
    const trimmed = entry.trim();
    if (trimmed.length === 0) {
      return;
    }
    normalized.push(trimmed);
  });

  return normalized.length === value.length ? normalized : null;
}

onMounted(() => {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored) {
    try {
      const parsed: unknown = JSON.parse(stored);
      const normalizedTemplates = normalizeTemplates(parsed);
      if (normalizedTemplates !== null && normalizedTemplates.length > 0) {
        templates.value = normalizedTemplates;
      } else {
        templates.value = [...defaultTemplates];
      }
    } catch {
      templates.value = [...defaultTemplates];
    }
  } else {
    templates.value = [...defaultTemplates];
  }

  emit("snapshot", [...templates.value]);
});

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(templates.value));
}

function addTemplate() {
  const trimmedText = newTemplateText.value.trim();
  if (trimmedText.length === 0) return;

  templates.value.push(trimmedText);
  save();
  emit("registered", trimmedText);
  newTemplateText.value = "";
}

function removeTemplate(index: number) {
  const targetTemplate = templates.value[index];
  if (targetTemplate === undefined) return;
  if (!window.confirm(`「${targetTemplate}」を削除しますか？`)) return;

  templates.value.splice(index, 1);
  save();
  emit("deleted", targetTemplate);
}

function openModal() {
  isModalOpen.value = true;
  emit("modal-opened");
}

function closeModal() {
  isModalOpen.value = false;
  newTemplateText.value = "";
}

function selectTemplate(text: string): void {
  emit("selected", text);
  emit("send", text);
}
</script>

<template>
  <div class="beaver-template-container" style="position: relative;">
    <div class="beaver-template-scroll">
      <slot name="prefix" />
      <div
        v-for="(tmpl, idx) in templates"
        :key="idx"
        class="beaver-template-item"
      >
        <button
          type="button"
          class="beaver-template-btn"
          :disabled="props.disabled || props.cooldownActive"
          :title="tmpl"
          @click="selectTemplate(tmpl)"
        >
          {{ tmpl }}
        </button>
      </div>
      <button type="button" class="beaver-template-manage" @click="openModal" :disabled="props.disabled || props.cooldownActive">
        <Icon icon="mdi:cog" style="vertical-align: -0.125em;" /> 定型文を管理
      </button>
    </div>

    <!-- クールダウンオーバーレイ -->
    <div v-show="props.cooldownActive" class="beaver-stamp-overlay">
      <div
        class="beaver-stamp-overlay-fill"
        :style="{ height: `${overlayHeightPercent}%` }"
      />
      <span>{{ Math.ceil(props.cooldownRemaining || 0) }}</span>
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
