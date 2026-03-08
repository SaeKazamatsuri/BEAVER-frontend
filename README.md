# BEAVER-frontend

Vue 3 + Vite で構成した SPA です。

## セットアップ

```powershell
npm install
Copy-Item .env.example .env
```

必要に応じて `.env` の `VITE_API_BASE_URL` と `VITE_WS_BASE_URL` を調整してください。

## 開発

```powershell
npm run dev
```

## ビルド

```powershell
npm run build
```

## Cloudflare Workers

```powershell
npm run deploy
```
