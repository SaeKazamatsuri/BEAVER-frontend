<script setup lang="ts">
import { computed } from "vue";
import type { StampAsset } from "../lib/types";

// スタンプパネルコンポーネント（クールダウンオーバーレイ含む）
const props = defineProps<{
  stamps: StampAsset[];
  cooldownActive: boolean;
  cooldownRemaining: number;
  cooldownDuration: number;
  disabled: boolean;
  resolveStampPath: (path: string | null) => string;
}>();

const emit = defineEmits<{
  (e: "send", stampName: string): void;
}>();

// クールダウンのオーバーレイ高さ（%）を計算
const overlayHeightPercent = computed<number>(() => {
  return Math.max(
    0,
    Math.min(100, (props.cooldownRemaining / props.cooldownDuration) * 100),
  );
});
</script>

<template>
  <div class="beaver-stamp-area">
    <button
      v-for="stamp in stamps"
      :key="stamp.name"
      type="button"
      class="beaver-stamp"
      :disabled="cooldownActive || disabled"
      :title="stamp.name"
      @click="emit('send', stamp.name)"
    >
      <img
        :src="resolveStampPath(stamp.path)"
        :alt="stamp.name"
        class="beaver-stamp-image"
      />
    </button>

    <!-- クールダウンオーバーレイ -->
    <div v-show="cooldownActive" class="beaver-stamp-overlay">
      <div
        class="beaver-stamp-overlay-fill"
        :style="{ height: `${overlayHeightPercent}%` }"
      />
      <span>{{ Math.ceil(cooldownRemaining) }}</span>
    </div>
  </div>
</template>
