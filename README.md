# 諸天小神放置錄（Divine Idle）

跨神話題材的 5 人隊伍自動戰鬥放置 RPG，採**引擎優先（Engine-First）架構**：以 **Godot 4 原生 3D 引擎（Forward+ / Vulkan）** 作為唯一的玩家端。原先的 TypeScript + Vite 網頁版（HTML）已全數移除，`src/data/` 與 `src/core/` 只保留為無 UI 的「資料表單一真相來源＋規則參考實作」，透過 `SAVE_VERSION = 11` 存檔格式與跨引擎一致性測試與 Godot 原生核心對齊。

完整數值公式、神明名冊與美術規範見 [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md)；引擎優先技術架構、資源包熱更設計與 `v1.0.0` 初版已知缺口見 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

> **v1.0.0 架構轉型說明**：本版完成 Godot 4 原生 3D 引擎主體的**第一版可運行初版**（含單一真相來源同步、7 組差異資源包清單、跨引擎 RNG／公式／戰力／`SAVE_VERSION = 11` 存檔互通與 116 項 headless 原生測試）。目前主線、養成、祈願、輪迴與塔／副本／世界王／競技場已在 Godot 原生端實作；秘境、魔潮、殘局、周天試煉、謀略博弈、諸天盛典、36 神明專屬 3D 奇觀與跨平台 `.exe`/`.apk`/`.pck` 打包仍列於後續階段（詳見 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §5）。

## 內容規模

| 項目 | 內容 |
|---|---|
| 神明與技能 | 36 位神明（24 SSR、8 SR、4 R，橫跨九大神系），共 108 筆主動、被動與個人神威奧義技能 |
| 流派與心法 | 5 大流派定位，36 位神明皆可在正宗本源與兩套專精心法間免費切換（共 12 種觸發機制），1★ 與 3★ 開放覺醒 |
| 主線與敵人 | 8 大章節 × 30 關，第 241 關起進入「萬界回潮」無盡輪替；共 34 種敵人、15 種怪物特性與 25 種常規妖物專屬招式 |
| 策略構築 | 5 種陣法、三路站位與貫穿、陣營共鳴、24 組搭檔羈絆、5 種關卡詞條、8 大神域展開與 5 陣營團隊神通 |
| 養成實體 | 3 套差異化法器（4 部位、5 品階，支援重鑄）、6 隻神獸、4 匹坐騎、6 項天命樹節點與後期香火系統 |

## 核心系統

### 戰鬥與策略構築

隊伍依 0.1 秒固定步長自動推關，勝負取決於三路站位、技能相性與臨場介入。近戰單位依左中右三路交鋒，重兵器妖物會打穿同路後排，部分神明主動技也區分前排、貫穿、後排或全場範圍；敵方硬怪、術士與章節魔王蓄力時，隊上具備眩暈或沉默的神明會自動打斷。

除陣法、集火策略與 15 種怪物特性反制外，每位神明都能免費切換心法甲或心法乙，搭配 1★「神格初開」與 3★「真神覺醒」改變技能機制。個人怒氣集滿會升級施放神威奧義，其中 8 位頂尖 SSR 可展開神域光環；全隊共用的「神通」則可手動抓時機環放大倍率。每場戰鬥結束附輸出、承傷、治療與 MVP 戰報，卡關時會依實算戰力排出養成建議、檢查本關怪物對策，並提供「模擬找打法」與後備神明培養評估。

### 玩法模式

主線以外的挑戰、策略博弈與輪替活動會隨通關進度漸進解鎖：

| 類別 | 包含模式 |
|---|---|
| 日常與數值挑戰 | 試煉之塔（無盡逐層與一鍵連闖）、四大資源副本（各 80 層）、世界王（8 檔輸出競速與蓄力破綻窗口）、周天試煉（8 條每週輪替規則）、競技場（非同步 ELO 段位） |
| Roguelike 與殘局 | 秘境探索（分支地圖與 22 種祝福）、魔潮無盡（每 3 波選戰術印記，可隨時見好就收或深入搏翻倍）、神算殘局（8 關公平數值策略解謎） |
| 策略博弈 | 洞天福地（板凳派駐開採與 AI 鄰居攻防）、論道（公平數值 12 步 Ban/Pick）、三界爭鋒（13 格據點三隊攻城與 AI 宗門外交）、巔峰論劍（3v3 三戰兩勝排陣） |
| 活動與奇遇 | 諸天盛典（封神之路里程碑與核心 SSR 4 選 1、4 週輪替主題、天宮寶庫翻牌、天命星宿賓果、盛典兌換坊）、奇遇抉擇（16 則連鎖事件與神明彩蛋）、天降祥瑞（主線飛過點擊獎勵）、靈石坊與每日活躍／七日簽到 |

### 養成、輪迴與視聽管線

- **放置與減負**：內建離線收益結算、快速巡遊、一鍵日常與一鍵養成。祈願召請公開軟硬保底機率，十連採用互動翻牌儀式，並為帳號首次十連提供防非保底。新抽神明可用「傳功」低成本追平隊伍等級，不合手也能以「返本歸元」全額退還實際投入的靈石與仙露。
- **後期循環與輪迴**：法器分天罡、菩提、九幽三套專屬機制，靈階以上可用靈石重鑄套裝；第 120 關後開放仙露煉魂換碎片，第 240 關後開放無上限香火與功德承接多餘資源。輪迴重修結算道果強化天命樹，並依「前世之路」協助重爬已通關紀錄。
- **原生 3D 渲染**：由 **Godot 4 Forward+ 3D** 驅動，原生整合 ACES Filmic 色調映射與 HDR Glow、`GPUParticles3D`、`live_unit.gdshader` 2.5D 角色著色器、原生 `GLTFDocument` 載入 5 陣營 3D 神器 `.glb` 模型、`AudioServer` 四匯流排音效、本地 `.pck` 差異熱更清單與 `ENetMultiplayerPeer` 連線介面；戰場會依 HUD 干擾重新構圖，所有單位頭頂都有血條與狀態標記。每招都有起手、飛行、命中與數字的節拍，大招有立繪橫幅；畫面會即時提示現在該按什麼，並附五步新手引導。操作：1～5 施放、空白鍵 神通、A 自動／手動、S 加速、H 說明。
- **版本化存檔（跨端互通）**：現行 `SAVE_VERSION = 11`，支援 v1 到 v11 自動遷移與全欄位 `normalize` 驗證。原生版以原子寫入保存於 `user://saves/`（附 `.bak` 備份與壞檔隔離），並可與網頁版 `localStorage` JSON 雙向匯入匯出。

## 快速開始

環境需求為 Node.js 20.19+（或 22.12+）與 Godot 4（Windows 可執行 `winget install GodotEngine.GodotEngine` 安裝）：

```bash
npm install
npm run native:sync    # 同步單一真相來源資料表、資產硬連結與本地資源包清單
npm run native:run     # 啟動 Godot 4 原生 3D 客戶端
```

Windows 使用者也可直接雙擊 `start_native.bat` 啟動原生引擎版。本專案已不再提供網頁（HTML）版本。

## 常用指令與工具

```bash
npm run native:sync      # 同步 src/data + src/core 常數與 public/assets 至 godot/ 並產生 asset_packs.json
npm run native:run       # 啟動 Godot 4 原生桌面版
npm run native:test      # 匯出跨引擎黃金向量並執行 Godot 4 --headless 原生＋一致性測試
npm run native:playtest  # 自動試玩機器人：全神明／全技能／全心法／全魔王／各玩法模式＋數小時隨機操作＋HUD 按鈕壓力測試
npm run typecheck        # TypeScript 核心型別檢查
npm test                 # 執行 Vitest 核心邏輯、反制、活動模式、進度節奏與架構同步測試
npm run check:assets     # 驗證遊戲素材完整性、SHA-256 雜湊與命名規範
npm run test:all         # 素材檢查 + 型別檢查 + Vitest + Godot 4 原生與一致性測試
```

- **自動試玩**：`godot/tests/playtest_bot.gd` 逐一施放 108 個技能並驗證效果落地、跑完 12 種心法與所有章節魔王／妖物、模擬 8 小時自動推關並與 TypeScript 進度節奏對照；`godot/tests/playtest_ui.gd` 在戰鬥進行時隨機點擊所有 HUD 按鈕與神通時機環。試玩只寫入暫存存檔，不會動到玩家的真實存檔。`godot/tests/playtest_capture.gd` 可開啟視窗、模擬按鍵並輸出截圖或錄影供肉眼檢查；`godot/tests/skill_gallery.gd` 會把每一招放出來拍成對照圖，並檢查是否有可見特效。
- **數值平衡模擬**：`tests/balance_sim.ts`、`tests/modes_sim.ts` 等腳本可模擬自動推關曲線與各挑戰模式進度（以 esbuild 打包後以 node 執行）。
- **CI**：`.github/workflows/godot-ci.yml` 於每次推播／PR 驗證素材、型別、Vitest 核心與 Godot 4 headless 原生測試。

## 專案結構

```text
divine-idle/
├── .github/workflows/godot-ci.yml  # Godot 4 原生 headless 測試＋跨引擎一致性＋核心 CI
├── godot/                     # ★ 唯一玩家端：Godot 4 原生 3D 遊戲引擎專案
│   ├── project.godot          # Forward+ 3D 設定與原生 Autoload 服務
│   ├── data/                  # 由 npm run native:sync 同步的資料表、常數與 asset_packs.json
│   ├── scenes/                # main.tscn / arena_3d.tscn 原生 3D 戰場與介面場景
│   ├── shaders/               # live_unit / shockwave / arena_floor 原生著色器
│   ├── scripts/core/          # 原生 GDScript 確定性核心（mulberry32 / 公式 / 戰鬥 / v11 原子存檔 / 模式）
│   ├── scripts/platform/      # AssetPackManager / AudioManager / NetworkTransport / PerfMonitor
│   ├── scripts/scene/         # Arena3D / Unit3D / ArtifactDescent3D(.glb) / VfxManager3D / HudController
│   └── tests/                 # run_tests.gd（原生＋一致性）、playtest_bot.gd、playtest_ui.gd、playtest_capture.gd
├── start_native.bat           # Windows 原生 Godot 4 一鍵啟動腳本
├── public/assets/             # 單一真相來源美術素材、3D 神器 .glb 模型與 SHA-256 manifest.json
├── src/
│   ├── data/                  # 單一真相來源靜態遊戲資料（heroes / skills / synergy / world / poses）
│   └── core/                  # 無 DOM／無 UI 的確定性 TypeScript 規則參考實作與平衡模擬核心
├── scripts/                   # godot-cli / sync-godot-assets / export-parity-fixtures / run-godot-tests / run-godot-playtest / launch-godot / check-assets / blender
├── tests/                     # Vitest 單元／回歸／反制／架構同步測試與平衡模擬腳本
└── docs/
    ├── ARCHITECTURE.md        # 引擎優先（Godot 4 原生）技術架構規格
    └── GAME_DESIGN.md         # 完整遊戲設計、數值公式與神明名冊
```

## 授權與聲明

- 本專案為純本機單機版本，仙玉閣與儲值功能皆為本機模擬，不含金流或外部伺服器連線。
