<script setup lang="ts">
import { ref } from "vue";
import { Icon } from "@iconify/vue";
import type { ParticipantItem } from "../lib/types";
import MemberList from "./MemberList.vue";

// スマホ専用：上部メンバートグルバーコンポーネント
defineProps<{
  participants: ParticipantItem[];
}>();

// トグル状態（スマホのみ使用）
const isOpen = ref(false);
</script>

<template>
  <div class="mobile-top-bar">
    <button type="button" class="mobile-toggle-btn" @click="isOpen = !isOpen">
      <span><Icon icon="mdi:account-group" class="mr-1" style="vertical-align: -0.125em;" /> メンバー ({{ participants.length }})</span>
      <span class="mobile-toggle-icon" :class="{ open: isOpen }">▾</span>
    </button>

    <!-- 展開時にメンバー一覧を表示 -->
    <div v-show="isOpen" class="mobile-member-panel">
      <MemberList :participants="participants" />
    </div>
  </div>
</template>
