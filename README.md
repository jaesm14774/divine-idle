# 諸天小神放置錄 (Divine Idle)

跨神話題材的 5 人隊伍自動戰鬥放置 RPG。TypeScript + Vite + Three.js，純前端單機可玩，核心模擬層無 DOM 依賴、可確定性重放。

目前內容規模：36 位神明（24 SSR / 8 SR / 4 R，橫跨天庭、佛門、道門、地府、上古妖魔與希臘、北歐、高天原、埃及九大神系）、108 筆技能、8 大章節 × 30 關（之後無盡延伸）、34 種敵人、主線外 12 大玩法模式。

完整遊戲系統與架構說明請見 [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md)。

## 主要特色

- **確定性自動戰鬥 + 手動策略介入**：5 人神明隊伍自動推關，支援陣法佈陣、集火目標、留眩暈打斷、15 種怪物特性反制、陣營共鳴與 24 組搭檔羈絆、關卡詞條、個人怒氣神威奧義與 8 大神域展開，以及可手動抓時機的團隊「神通」大招。
- **多層次玩法模式**：主線章節與多階段章節魔王、試煉之塔、四大資源副本、競技場、世界王、周天試煉（每週輪替規則）、秘境探索（Roguelike 祝福跑圖）、洞天福地（資源經營與攻防）、論道（公平數值 Ban/Pick 對決）、三界爭鋒（三隊攻城與 AI 宗門外交）、巔峰論劍（3v3 三隊排陣）、奇遇抉擇。
- **放置養成與輪迴**：離線收益結算、快速巡遊、祈願召請（含公開機率與保底機制）、法器強化與合成、神獸與坐騎培養、圖鑑與成就、輪迴天命樹。
- **2D / 3D 雙層特效管線**：Canvas 2D 特效引擎疊加 Three.js WebGL HDR Bloom 3D 特效層；36 位神明皆有技能演出（36 位都有專屬 2D 配方，無 WebGL 的裝置也看得到；原始 16 位另有 3D 配方，20 位跨界神明有 3D 奇觀，其中觀音與地藏、閻羅與刑天兩組共用同一套），角色以 2.5D 動態骨骼形變呈現，並提供獨立特效預覽頁（`/?fxlab`，加 `&fx2d=1` 可預覽 2D 版）。
- **版本化存檔系統**：現行 `SAVE_VERSION = 11`，支援 v1 → v11 自動遷移、結構驗證（`normalize`）、備份還原與損毀防護。
- **美術現況**：36 位神明全部是統一的 Q 版全身去背立繪（可愛但莊嚴），風格規範與提示詞樣板見 `docs/GAME_DESIGN.md` §7.4。

## 快速開始

需要 Node.js 20.19 以上（或 22.12 以上）。可用 `node -v` 查版本。

```bash
npm install
npm run dev
```

啟動後瀏覽器開啟 `http://127.0.0.1:5174/`（支援桌機橫向與手機直式版面）。Windows 使用者亦可直接雙擊 `start_game.bat` 啟動，它會在 `package.json` 有變動時自動重跑 `npm install`。

每次 `git pull` 拿到新版後，請先再跑一次 `npm install`，新加的套件（例如建置用的 `sharp`）才會裝上。

## 常用指令

```bash
npm run dev            # 啟動本機開發伺服器 (127.0.0.1:5174)
npm run build          # TypeScript 型別檢查與 Vite 正式建置
npm test               # 執行 Vitest 測試（30 個檔、486 項）與進度節奏驗證
npm run check:assets   # 驗證 266 項遊戲素材完整性、SHA-256 與命名規範
```

### 進階模擬與工具

- **特效預覽頁**：執行 `npm run dev` 後開啟 `http://127.0.0.1:5174/?fxlab` 查看所有技能特效，或加上 `&sheet=1` 檢視接觸表。
- **數值平衡模擬**：`npx tsx tests/balance_sim.ts 12` 可模擬 12 小時自動推關進度；`npx tsx tests/modes_sim.ts` 模擬各模式進度。

## 專案結構

```text
divine-idle/
├── index.html                 # 遊戲入口頁
├── start_game.bat             # Windows 一鍵啟動腳本
├── public/
│   ├── manifest.webmanifest   # PWA 設定
│   └── assets/                # 執行期美術素材與 SHA-256 manifest.json
├── src/
│   ├── main.ts                # 啟動組裝層
│   ├── style.css              # 響應式樣式（橫向／直式）
│   ├── data/                  # 靜態遊戲資料（heroes / skills / synergy / world / poses）
│   ├── core/                  # 純 TypeScript 確定性遊戲核心（無 DOM 依賴）
│   │   ├── battle.ts          # 固定步長（0.1s）戰鬥引擎
│   │   ├── balance.ts         # 全域平衡常數
│   │   ├── formulas.ts        # 屬性、傷害與離線計算公式
│   │   ├── game.ts            # 玩家核心操作與經濟循環
│   │   ├── save.ts            # SaveStore 介面與版本化存檔驗證
│   │   ├── session.ts         # 遊戲狀態、RNG 與戰鬥協調層
│   │   └── modes/             # 各挑戰與策略模式模組
│   └── ui/                    # DOM 介面、Canvas 2D 與 Three.js 3D 特效、2.5D 角色層（src/ui/vfx/）
├── scripts/
│   ├── check-assets.mjs       # 素材與命名完整性檢查
│   ├── webp-plugin.mjs        # 建置時把素材 PNG 轉成 WebP
│   ├── sw-plugin.mjs          # 建置時產生離線快取 sw.js
│   └── *.py                   # 素材生成與處理腳本
├── tests/                     # Vitest 單元測試與平衡模擬腳本
└── docs/
    └── GAME_DESIGN.md         # 遊戲設計與系統架構文件
```

## 授權與聲明

- 本專案為純本機單機版本，商城／儲值功能皆為本機模擬，無任何金流或外部連線。
- 戰鬥特效引擎（`src/ui/vfx/engine.ts`）之分階段編排與疊加光層概念參考開源 MIT 專案 `patch-gg/pixelfx`，未直接使用其程式碼或美術素材。
