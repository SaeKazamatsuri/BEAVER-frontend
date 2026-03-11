<script setup lang="ts">
import { Icon } from "@iconify/vue";
import type { ParticipantItem } from "../lib/types";

// メンバー一覧コンポーネント
defineProps<{
  participants: ParticipantItem[];
}>();
</script>

<template>
  <section class="beaver-sidebar-section">
    <h3 class="beaver-sidebar-title">
      <Icon icon="mdi:account-group" class="mr-1" style="vertical-align: -0.125em;" /> メンバー
    </h3>
    <ul class="beaver-member-list">
      <li v-for="p in participants" :key="p.name" class="beaver-member-item">
        <span class="beaver-member-avatar">{{
          p.name.charAt(0).toUpperCase()
        }}</span>
        <span class="beaver-member-name">{{ p.name }}</span>
        <span v-if="p.connectionCount > 1" class="beaver-member-count"
          >×{{ p.connectionCount }}</span
        >
      </li>
      <li v-if="participants.length === 0" class="beaver-member-empty">
        接続中のメンバーなし
      </li>
    </ul>
  </section>
</template>
