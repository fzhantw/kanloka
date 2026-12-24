# 鬥干樂 tàu-kan-lo̍k（kanloka）

把手機當干樂仔的繩子甩出去——一款以「甩動手機」操作的陀螺對戰網頁遊戲，支援單人對 AI 與即時多人對戰。

## 功能

- **甩動偵測**：以 DeviceMotion / DeviceOrientation 感測器判讀甩動手勢，甩得越俐落，干樂仔的轉速越高；無感測器時可改用觸控或滑鼠操作。
- **單人對戰**：與 AI 干樂仔對戰，包含難度調整與甩動教學。
- **即時多人**：建立房間、分享房號或連結邀請對手，雙方甩動後即時對戰。
- **確定性物理**：自研 2D 物理引擎（摩擦、碰撞、邊界、轉速衰減），固定時間步進，相同種子與輸入在任何裝置上得到相同結果，並以 checksum 驗證雙方模擬一致。
- **干樂仔圖鑑與選陀螺**：多款干樂仔可選，各有不同物理參數。
- **測試**：Vitest 單元測試涵蓋物理、感測判讀、AI、連線協定與房間邏輯。

## 技術棧

- 前端：TypeScript + Vite，Canvas 2D 渲染（`src/`）
- 共用邏輯：`shared/`（物理引擎、協定、感測判讀、AI），前後端共用同一份程式碼
- 後端：Cloudflare Workers + Durable Objects（`server/`），WebSocket 即時通訊
- 測試：Vitest

## 架構簡述

多人對戰採 deterministic lockstep：Durable Object 房間只負責撮合與交換「對戰種子 + 雙方甩動參數」，不跑物理模擬；雙方瀏覽器以相同種子與參數在本機跑同一套確定性物理，並交換 checksum 確認結果一致。這讓伺服器保持輕量，也避免逐幀同步狀態的延遲問題。單人模式則由本機 AI 產生對手參數，其餘流程相同。

## 本機開發

```bash
npm install
npm run dev        # 前端開發伺服器（Vite）
npm run dev:server # 本機房間伺服器（wrangler dev，port 8787）
npm test           # Vitest 測試
npm run build      # 型別檢查 + 打包
```

多人模式需同時啟動前端與 `dev:server`；前端以 `VITE_ROOM_WS_URL` 指定房間 WebSocket 位址（見 `.env.development`）。

## 專案狀態

本專案於 2026 年 6 月完成主要里程碑（M0–M6：感測、物理、AI、多人連線、視覺與部署）後未再持續更新，作為作品集公開。規格與里程碑紀錄見 `docs/`。

## 授權

保留所有權利（All rights reserved）。第三方字型（Noto Sans TC、Outfit、Inter、Gentium Plus 等）授權歸原作者所有。
