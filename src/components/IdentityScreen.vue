<script setup lang="ts">
import { ref } from "vue";

// 名前入力画面コンポーネント
const props = defineProps<{
  logoUrl: string;
}>();

const emit = defineEmits<{
  (e: "save", displayName: string, actualName: string): void;
}>();

const nameInput = ref("");
const realNameInput = ref("");

function saveName(): void {
  const displayName = nameInput.value.trim();
  const actualName = realNameInput.value.trim();
  if (displayName.length === 0 || actualName.length === 0) {
    window.alert("ニックネームと本名を入力してください。");
    return;
  }
  emit("save", displayName, actualName);
}
</script>

<template>
  <div class="beaver-identity-screen">
    <div class="beaver-identity-card">
      <img :src="props.logoUrl" alt="BEAVER Logo" class="beaver-screen-logo" />
      <h2 class="beaver-screen-title">名前を入力してください</h2>
      <input
        v-model.trim="nameInput"
        type="text"
        placeholder="ニックネーム（表示用）"
        class="beaver-screen-input"
        @keyup.enter="saveName"
      />
      <input
        v-model.trim="realNameInput"
        type="text"
        placeholder="本名（記録用）"
        class="beaver-screen-input"
        @keyup.enter="saveName"
      />
      <button type="button" class="beaver-screen-submit" @click="saveName">
        OK
      </button>
    </div>
  </div>
</template>
