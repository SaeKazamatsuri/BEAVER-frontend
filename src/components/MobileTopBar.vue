<script setup lang="ts">
import { ref } from "vue";
import { Icon } from "@iconify/vue";
import type { ParticipantItem } from "../lib/types";
import MemberList from "./MemberList.vue";
import FeaturedComments from "./FeaturedComments.vue";
import type { FeaturedCommentItem } from "./FeaturedComments.vue";

// スマホ専用：上部のメンバー／注目コメント トグルバー
// PC ではサイドバーで常時表示するが、スマホは画面が狭いため折りたたみ導線で提供する。
defineProps<{
  participants: ParticipantItem[];
  featured: FeaturedCommentItem[];
}>();

const emit = defineEmits<{
  (e: "select", commentId: number): void;
}>();

// 開いているパネル（同時に 1 つだけ開く）
const openPanel = ref<"none" | "members" | "featured">("none");

function toggle(panel: "members" | "featured"): void {
  openPanel.value = openPanel.value === panel ? "none" : panel;
}

function handleSelect(commentId: number): void {
  openPanel.value = "none";
  emit("select", commentId);
}
</script>

<template>
  <div class="mobile-top-bar">
    <div class="mobile-top-bar-buttons">
      <button
        type="button"
        class="mobile-toggle-btn"
        @click="toggle('members')"
      >
        <span>
          <Icon icon="mdi:account-group" class="mr-1" style="vertical-align: -0.125em" />
          メンバー ({{ participants.length }})
        </span>
        <span class="mobile-toggle-icon" :class="{ open: openPanel === 'members' }">▾</span>
      </button>
      <button
        type="button"
        class="mobile-toggle-btn"
        @click="toggle('featured')"
      >
        <span>
          <Icon icon="mdi:bookmark" class="mr-1" style="vertical-align: -0.125em" />
          注目 ({{ featured.length }})
        </span>
        <span class="mobile-toggle-icon" :class="{ open: openPanel === 'featured' }">▾</span>
      </button>
    </div>

    <div v-show="openPanel === 'members'" class="mobile-member-panel">
      <MemberList :participants="participants" />
    </div>
    <div v-show="openPanel === 'featured'" class="mobile-member-panel">
      <FeaturedComments :items="featured" @select="handleSelect" />
    </div>
  </div>
</template>
