<script setup lang="ts">
// ローディング・エラー画面コンポーネント
defineProps<{
  logoUrl: string;
  loadError: string;
}>();

const emit = defineEmits<{
  (e: "retry"): void;
}>();
</script>

<template>
  <div class="beaver-loading-screen">
    <div class="beaver-loading-card">
      <img :src="logoUrl" alt="BEAVER Logo" class="beaver-screen-logo" />
      <p v-if="loadError.length === 0">コメント画面を読み込んでいます...</p>
      <template v-else>
        <p class="beaver-error-text">{{ loadError }}</p>
        <button type="button" class="beaver-retry-btn" @click="emit('retry')">
          再読み込み
        </button>
      </template>
    </div>
  </div>
</template>
