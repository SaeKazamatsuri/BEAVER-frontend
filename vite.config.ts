import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  plugins: [vue()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    // 開発時のCORSを回避するプロキシ設定
    proxy: {
      "/api": {
        target: "https://api.beaver.works",
        changeOrigin: true,
        secure: true,
      },
      "/ws": {
        target: "wss://api.beaver.works",
        changeOrigin: true,
        secure: true,
        ws: true,
      },
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
  },
  build: {
    target: "es2022",
  },
});
