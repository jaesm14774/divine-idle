# 諸天小神放置錄 (Divine Idle)

東方神話題材的隊伍自動戰鬥放置 RPG（TypeScript + Vite，純前端單機可玩，核心模擬層無 DOM 依賴、可確定性重放）。

完整遊戲系統與架構說明請見 [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md)。

## 主要特色

- **確定性自動戰鬥 + 手動策略介入**：5 人神明隊伍自動推關，支援陣法佈陣、集火目標、怪物特性反制、陣營共鳴／搭檔羈絆、關卡詞條，以及可手動抓時機的團隊「神通」大招。
- **多層次玩法模式**：主線章節與多階段章節魔王、試煉之塔、四大資源副本、競技場、世界王、秘境探索（Roguelike 祝福跑圖）、洞天福地（資源經營與攻防）、論道（公平數值 Ban/Pick 對決）、三界爭鋒（三隊攻城與 AI 宗門外交）、巔峰論劍（3v3 三隊排陣）、奇遇抉擇。
- **放置養成與輪迴**：離線收益結算、快速巡遊、祈願召請（含公開機率與保底機制）、法器強化與合成、神獸與坐騎培養、圖鑑與成就、輪迴天命樹。
- **Canvas 2D 特效引擎**：16 位神明皆有獨立技能演出配方，傷害數字與血條變化同步於命中瞬間，並提供獨立特效預覽頁（`/?fxlab`）。
- **版本化存檔系統**：支援自動存檔遷移（migration）、結構驗證（`normalize`）、備份還原與損毀防護。

## 快速開始

需要 Node.js 18+。

```bash
npm install
npm run dev
```

啟動後瀏覽器開啟 `http://127.0.0.1:5174/`（支援桌機橫向與手機直式版面）。Windows 使用者亦可直接雙擊 `start_game.bat` 啟動。

## 常用指令

```bash
npm run dev            # 啟動本機開發伺服器 (127.0.0.1:5174)
npm run build          # TypeScript 型別檢查與 Vite 正式建置
npm test               # 執行 Vitest 單元測試與進度節奏驗證
npm run check:assets   # 驗證 133 項遊戲素材完整性、SHA-256 與命名規範
```

### 進階模擬與工具

- **特效預覽頁**：執行 `npm run dev` 後開啟 `http://127.0.0.1:5174/?fxlab` 查看所有技能特效，或加上 `&sheet=1` 檢視接觸表。
- **數值平衡模擬**：`npx tsx tests/balance_sim.ts 12` 可模擬 12 小時自動推關進度。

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
│   ├── data/                  # 靜態遊戲資料（heroes / skills / synergy / world）
│   ├── core/                  # 純 TypeScript 確定性遊戲核心（無 DOM 依賴）
│   │   ├── battle.ts          # 固定步長（0.1s）戰鬥引擎
│   │   ├── balance.ts         # 全域平衡常數
│   │   ├── formulas.ts        # 屬性、傷害與離線計算公式
│   │   ├── game.ts            # 玩家核心操作與經濟循環
│   │   ├── save.ts            # SaveStore 介面與版本化存檔驗證
│   │   ├── session.ts         # 遊戲狀態、RNG 與戰鬥協調層
│   │   └── modes/             # 各挑戰與策略模式模組
│   └── ui/                    # DOM 介面與 Canvas 2D 特效引擎（src/ui/vfx/）
├── scripts/
│   └── check-assets.mjs       # 素材與命名完整性檢查
├── tests/                     # Vitest 單元測試與平衡模擬腳本
└── docs/
    └── GAME_DESIGN.md         # 遊戲設計與系統架構文件
```

## 授權與聲明

- 本專案為純本機單機版本，商城／儲值功能皆為本機模擬，無任何金流或外部連線。
- 戰鬥特效引擎（`src/ui/vfx/engine.ts`）之分階段編排與疊加光層概念參考開源 MIT 專案 `patch-gg/pixelfx`，未直接使用其程式碼或美術素材。
