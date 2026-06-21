<script setup lang="ts">
import { computed } from "vue";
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
  (e: "reaction-hovered", reactionKey: string, reactionLabel: string): void;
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

const reactionTotal = computed(() =>
  props.message.reactions.reduce((total, reaction) => total + reaction.count, 0),
);

const highlightClass = computed(() => {
  const total = reactionTotal.value;
  if (total >= 15) return "message-card-highlight-strong";
  if (total >= 5) return "message-card-highlight-medium";
  if (total >= 1) return "message-card-highlight-soft";
  return "";
});
</script>

<template>
  <li
    class="message-card"
    :class="highlightClass"
    :data-message-id="props.message.id"
  >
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

    <!-- 実験設定に応じたリアクション。合計件数はカード強調に使う。 -->
    <div class="message-reactions">
      <button
        v-for="rt in props.reactionTypes"
        :key="rt.key"
        type="button"
        class="reaction-button"
        :class="{ active: isReactedByMe(rt.key) }"
        :disabled="props.reactionsDisabled === true"
        @click="emit('toggle-reaction', rt.key)"
        @mouseenter="emit('reaction-hovered', rt.key, rt.label)"
        :title="rt.label"
        :aria-pressed="isReactedByMe(rt.key)"
        :aria-label="rt.label"
      >
        <span class="reaction-emoji" aria-hidden="true">{{ rt.emoji }}</span>
        <span class="reaction-label">{{ rt.label }}</span>
        <span v-if="getReactionCount(rt.key) > 0" class="reaction-count">
          {{ getReactionCount(rt.key) }}
        </span>
      </button>
    </div>
  </li>
</template>
