<script setup lang="ts">
import { computed } from "vue";
import { Icon } from "@iconify/vue";
import type { StampAsset } from "../lib/types";

// スタンプパネルコンポーネント（クールダウンオーバーレイ含む）
const props = defineProps<{
  stamps: StampAsset[];
  cooldownActive: boolean;
  cooldownRemaining: number;
  cooldownDuration: number;
  disabled: boolean;
  resolveStampPath: (path: string | null) => string;
  showStampAnimations: boolean;
}>();

const emit = defineEmits<{
  (e: "send", stampName: string): void;
  (e: "toggle-animations"): void;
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
    <!-- スタンプ群のみをラップ（クールタイム被り防止用） -->
    <div class="beaver-stamp-group">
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

      <!-- クールダウンオーバーレイ（スタンプ群に対してのみ被せる） -->
      <div v-show="cooldownActive" class="beaver-stamp-overlay">
        <div
          class="beaver-stamp-overlay-fill"
          :style="{ height: `${overlayHeightPercent}%` }"
        />
        <span>{{ Math.ceil(cooldownRemaining) }}</span>
      </div>
    </div>

    <!-- 6番目のボタン：スタンプアニメーション トグル（クールダウン影響外） -->
    <button
      type="button"
      class="beaver-stamp beaver-stamp-toggle"
      :class="{ 'is-off': !showStampAnimations }"
      :title="showStampAnimations ? 'スタンプ表示をオフにする' : 'スタンプ表示をオンにする'"
      @click="emit('toggle-animations')"
    >
      <span class="beaver-stamp-toggle-icon">
        <Icon v-if="showStampAnimations" icon="mdi:eye" />
        <Icon v-else icon="mdi:eye-off" />
      </span>
    </button>
  </div>
</template>
