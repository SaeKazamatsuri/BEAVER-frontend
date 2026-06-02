<script setup lang="ts">
import { Icon } from "@iconify/vue";
import type { CommentItem, ReactionType } from "../lib/types";

// メッセージカード（1件）コンポーネント
const props = defineProps<{
  message: CommentItem;
  reactionTypes: ReactionType[];
  resolveStampPath: (path: string | null) => string;
  reactionsDisabled?: boolean;
}>();

const emit = defineEmits<{
  (e: "toggle-reaction", reactionKey: string): void;
}>();

// 現在のユーザーがリアクション済みかどうかを判定するためのcomputed
function getReactionCount(key: string) {
  const r = props.message.reactions.find((r) => r.reactionKey === key);
  return r ? r.count : 0;
}

function isReactedByMe(key: string) {
  const r = props.message.reactions.find((r) => r.reactionKey === key);
  return r ? r.reactedByCurrentUser : false;
}
</script>

<template>
  <li class="message-card" :data-message-id="props.message.id">
    <div class="message-header">
      <strong class="message-name">{{ props.message.name }}</strong>
      <span class="message-time">{{ props.message.time }}</span>
    </div>

    <!-- スタンプ -->
    <div v-if="props.message.stampPath !== null" class="message-stamp">
      <img
        :src="resolveStampPath(props.message.stampPath)"
        :alt="props.message.stamp ?? 'stamp'"
        class="message-stamp-image"
      />
    </div>

    <!-- テキスト -->
    <p v-else class="message-text">{{ props.message.text }}</p>

    <!-- しおり（注目度を測る単一リアクション） -->
    <div class="message-reactions">
      <button
        v-for="rt in props.reactionTypes"
        :key="rt.key"
        type="button"
        class="reaction-button"
        :class="{ active: isReactedByMe(rt.key) }"
        :disabled="props.reactionsDisabled === true"
        @click="emit('toggle-reaction', rt.key)"
        :title="rt.label"
        :aria-pressed="isReactedByMe(rt.key)"
        :aria-label="rt.label"
      >
        <Icon
          class="reaction-icon"
          :icon="isReactedByMe(rt.key) ? 'mdi:bookmark' : 'mdi:bookmark-outline'"
        />
        <span v-if="getReactionCount(rt.key) > 0" class="reaction-count">
          {{ getReactionCount(rt.key) }}
        </span>
      </button>
    </div>
  </li>
</template>
