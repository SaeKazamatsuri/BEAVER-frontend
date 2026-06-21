<script setup lang="ts">
import { Icon } from "@iconify/vue";

// リアクション数が多い「注目されたコメント」を降順で表示する。
export interface FeaturedCommentItem {
  id: number;
  name: string;
  text: string;
  count: number;
}

defineProps<{
  items: FeaturedCommentItem[];
}>();

const emit = defineEmits<{
  (e: "select", commentId: number): void;
}>();
</script>

<template>
  <div class="beaver-featured">
    <ul v-if="items.length > 0" class="beaver-featured-list">
      <li v-for="item in items" :key="item.id" class="beaver-featured-item">
        <button
          type="button"
          class="beaver-featured-button"
          :title="item.text"
          @click="emit('select', item.id)"
        >
          <span class="beaver-featured-count">
            <Icon icon="mdi:thumb-up" class="beaver-featured-icon" />
            {{ item.count }}
          </span>
          <span class="beaver-featured-body">
            <span class="beaver-featured-name">{{ item.name }}</span>
            <span class="beaver-featured-text">{{ item.text }}</span>
          </span>
        </button>
      </li>
    </ul>
    <p v-else class="beaver-featured-empty">
      まだ注目されたコメントはありません。
    </p>
  </div>
</template>
