<script setup lang="ts">
import { ref } from "vue";
import type { CommentItem, ReactionType } from "../lib/types";
import MessageCard from "./MessageCard.vue";

// メッセージ一覧コンポーネント（スクロール管理含む）
const props = defineProps<{
  messages: CommentItem[];
  loadError: string;
  reactionTypes: ReactionType[];
  resolveStampPath: (path: string | null) => string;
  reactionsDisabled?: boolean;
}>();

const emit = defineEmits<{
  (e: "toggle-reaction", commentId: number, reactionKey: string): void;
  (
    e: "reaction-hovered",
    commentId: number,
    reactionKey: string,
    reactionLabel: string,
  ): void;
}>();

// 親から scrollToBottom() を呼び出せるように公開
const listWrapper = ref<HTMLElement | null>(null);

defineExpose({ listWrapper });
</script>

<template>
  <div ref="listWrapper" class="comment-list-wrapper">
    <!-- エラー表示 -->
    <div v-if="props.loadError.length > 0" class="beaver-inline-error">
      {{ props.loadError }}
    </div>

    <ul v-if="props.messages.length > 0" class="message-list">
      <MessageCard
        v-for="message in props.messages"
        :key="message.id"
        :message="message"
        :reaction-types="props.reactionTypes"
        :resolve-stamp-path="resolveStampPath"
        :reactions-disabled="props.reactionsDisabled === true"
        @toggle-reaction="
          (key: string) => emit('toggle-reaction', message.id, key)
        "
        @reaction-hovered="
          (key: string, label: string) =>
            emit('reaction-hovered', message.id, key, label)
        "
      />
    </ul>
    <div v-else class="beaver-empty-state">まだコメントはありません。</div>
  </div>
</template>
