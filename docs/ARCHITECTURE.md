# 引擎優先架構規格（Engine-First Architecture）

本文件說明《諸天小神放置錄（Divine Idle）》從「純網頁單機架構」升級為「**Godot 4 原生遊戲引擎為主體＋網頁預覽展示版為輔**」的整體技術架構、單一真相來源管線、跨引擎一致性驗證與開發邊界。

> **v1.1 更新**：網頁（HTML／Vite／Three.js）版本已整體移除，專案僅保留 Godot 4 原生客戶端。`src/data/` 與 `src/core/` 不再有任何 UI，只作為「資料表單一真相來源＋確定性規則參考實作＋跨引擎黃金向量產生器」，供 `npm run native:sync` 與 `npm run native:test` 使用。

---

## 1. 為什麼將地基從網頁轉向遊戲引擎

網頁（瀏覽器＋WebGL）非常適合快速預覽、分享與展示，但若將長期演進的 3D／多系統遊戲地基直接打在網頁上，會撞到三個與演算法無關、屬於「載體本質」的天花板：

| 結構性上限 | 網頁版瓶頸 | Godot 4 原生引擎解法（`godot/`） |
|---|---|---|
| **效能與硬體上限** | 瀏覽器記憶體上限、單執行緒限制、WebGL 被瀏覽器再包一層，場景／模型／粒子變多即掉幀 | 原生 **Forward+ / Vulkan 3D** 渲染、`GPUParticles3D`、`WorldEnvironment` 原生 ACES＋HDR Glow、多核心執行緒與原生記憶體管理（可由 `PerfMonitor` 即時檢視 FPS／Draw Calls／VRAM／RAM） |
| **資產串流成本** | 每次進入或快取被清除需重從 CDN 串流數百 MB～GB 資產，流量費隨玩家數線性暴增 | **一次安裝、本地載入、差異熱更（`local-pck-delta`）**：資產切分為 7 個邏輯資源包（`godot/data/asset_packs.json`），以 SHA-256 計算差異，只更新改動檔案（單檔異動節省 >95% 頻寬），並支援 `ProjectSettings.load_resource_pack()` |
| **引擎內建能力** | 存檔、多人連線、物理／空間碰撞、後處理特效、音效匯流排都必須在瀏覽器中繞路重造 | 全部使用引擎一級原生能力：本地檔案系統原子存檔（`user://saves/`＋`.bak`＋壞檔隔離）、原生 `Area3D` 點選／空間系統、原生 `GLTFDocument` 載入 `.glb` 神器模型、原生 4 匯流排 `AudioServer`、原生 `MultiplayerAPI` / `ENetMultiplayerPeer` 傳輸層 |

因此，專案確立明確的雙層定位：
- **主體產品（Primary Foundation）**：`godot/` —— Godot 4.8 原生跨平台遊戲專案（支援 Windows / macOS / Linux / Android / iOS 匯出）。所有長期營運、3D 場景擴充、原生特效、本地資源包與連線架構均以此為地基。
- **規則參考與資料來源（Headless Reference）**：`src/data/` + `src/core/` —— 無 DOM、無 UI 的 TypeScript 確定性核心，用於資料表同步、數值模擬與跨引擎對照測試（Vitest）。

---

## 2. 系統分層與單一真相來源（Single Source of Truth）

```mermaid
flowchart TD
    subgraph SSOT["單一真相來源 (Single Source of Truth)"]
        DATA["src/data/*.json\n36神明 / 108技能 / 34敵人 / 8章節 / 羈絆"]
        ASSETS["public/assets/**\n280 PNG 立繪與背景 + 5 件 .glb 3D 神器"]
        TS_CORE["src/core/*.ts\n確定性平衡規格 + 677 項 Vitest 驗證"]
    end

    SYNC["scripts/sync-godot-assets.mjs\n(npm run native:sync)"]
    PARITY["scripts/export-parity-fixtures.mjs\n黃金一致性向量 (RNG / 公式 / v11 存檔)"]

    DATA --> SYNC
    ASSETS --> SYNC
    TS_CORE --> SYNC
    TS_CORE --> PARITY

    subgraph NATIVE["★ 主體：Godot 4 原生引擎 (godot/)"]
        G_DATA["godot/data/*.json\n同步資料表 + balance/traits/formations/stances/divine + asset_packs.json"]
        G_CORE["godot/scripts/core/\nDeterministicRng / Formulas / BattleEngine / SaveManager(v11) / GameSession"]
        G_PLAT["godot/scripts/platform/\nAssetPackManager / AudioManager / NetworkTransport / PerfMonitor"]
        G_3D["godot/scripts/scene/ + shaders/\nForward+ Arena3D / live_unit.gdshader / ArtifactDescent3D(.glb) / GPUParticles3D / HUD"]
        G_TEST["godot/tests/run_tests.gd\nGodot --headless 116 項原生＋跨引擎一致性測試"]
    end

    SYNC --> G_DATA
    SYNC -. "零空間硬連結 (gitignore)" .-> G_3D
    G_DATA --> G_CORE
    G_DATA --> G_PLAT
    G_CORE --> G_3D
    G_PLAT --> G_3D
    PARITY --> G_TEST
    G_CORE --> G_TEST
    G_3D --> G_TEST
```

### 關鍵設計原則

1. **資料與數值零手抄**：`src/data/*.json` 與 `src/core/{balance,traits,formation,talents,divine,lanes}.ts` 是唯一規範來源；執行 `npm run native:sync` 會自動匯出至 `godot/data/*.json`，並由 `tests/godot-architecture.test.ts` 防止兩邊不同步。
2. **資產零重複入庫**：41 MB 原始美術與 `.glb` 3D 模型只保存在 Git 的 `public/assets/`；`npm run native:sync` 以檔案系統硬連結（hardlink，跨磁碟時自動退回複製）同步至 `godot/assets/`（已列於 `.gitignore`），本機零額外磁碟佔用、Git 零重複歷史膨脹。
3. **跨引擎位元級一致（Cross-Engine Parity）**：
   - `godot/scripts/core/rng.gd` 實作無 64-bit 溢位風險的 32-bit `mulberry32`，與 `src/core/rng.ts` 在 3 組種子 × 90 次抽取下逐位元相等。
   - `godot/scripts/core/formulas.gd` 與 `src/core/formulas.ts` 在 `stageScale`、`levelCost`、`incenseCost`、`daoCurve`、`reduction`、`calcDamage`、`enemyStats`、`heroStats`、`teamPower` 上逐整數一致。
4. **雙向互通 `SAVE_VERSION = 11` 存檔**：
   - 原生版以原子寫入（`.tmp` → rename）保存於 `user://saves/divine_idle_save.json`，自動輪替 `.bak` 並隔離壞檔（`quarantine_<ts>.json`）。
   - 支援在典藏面板直接匯入／匯出 `SAVE_VERSION = 11` JSON（舊網頁版存檔仍可匯入）。

---

## 3. 原生資源包切分與差異更新模型

`godot/data/asset_packs.json` 將所有資產切分為 7 個邏輯包，每個檔案皆記錄位元組數與 SHA-256，每個資源包亦計算整體 `packHash`：

| 資源包 ID | 內容範圍 | 目的 |
|---|---|---|
| `core_ui_pack` | 貨幣、UI Logo | 啟動必載核心包 |
| `heroes_pack` | 36 位神明立繪與多姿勢貼圖 | 角色更新時獨立差異熱更 |
| `enemies_pack` | 34 種常規妖物與章節魔王 | 敵人擴充包 |
| `skills_pack` | 152 張技能／普攻／神獸圖示 | 技能圖示包 |
| `chapters_pack` | 8 章節背景與各玩法背景 | 未來新增章節可獨立掛載 `.pck` |
| `models_3d_pack` | 5 件陣營 3D 神器 `.glb` 模型 | 3D 模型獨立包（原生 `GLTFDocument` 載入） |
| `companions_pack` | 神獸、坐騎、法器圖示 | 養成實體包 |

`AssetPackManager.compute_delta(remote_manifest)` 僅回傳雜湊異動之檔案與受影響資源包，從根本解決網頁版每次重載串流數 GB 的 CDN 流量成本問題。

---

## 4. 開發與驗證指令

```bash
npm run native:sync    # 同步資料表、匯出平衡常數、硬連結資產並產生 asset_packs.json
npm run native:run     # 啟動 Godot 4 原生桌面版（Windows 亦可直接雙擊 start_native.bat）
npm run native:test    # 匯出黃金一致性向量，並以 Godot 4 --headless 執行 116 項原生＋一致性測試
npm run native:playtest # 以 Godot 4 --headless 自動試玩機器人長時間遊玩並檢查異常（CI 每次都跑）
npm run native:export  # 用 godot/export_presets.cfg 匯出 Windows / Linux 安裝包（加 `-- android --debug` 匯出 Android 測試 APK）
npm run typecheck      # TypeScript 核心型別檢查
npm run test:all       # 一次跑完 check:assets + typecheck + Vitest + Godot 4 原生測試
```

### AI 與團隊協作守則

1. **新 3D 演出、新場景、原生系統功能**：一律實作在 `godot/` 原生專案中，善用 Godot 4 的 `WorldEnvironment`、`GPUParticles3D`、`.gdshader`、`AudioServer` 與 `MultiplayerAPI`。
2. **調整數值、新增神明／技能／章節**：修改 `src/data/*.json` 或 `src/core/`，接著執行 `npm run native:sync` 與 `npm run test:all`，確保 TypeScript 平衡模擬與 Godot 4 原生核心同步通過驗證。
3. **無網頁版**：不再維護任何瀏覽器／HTML 介面；所有玩家端 UI 一律實作於 Godot。

---

## 5. `v1.0.0` 第一版初版現況：已交付範圍與已知缺口

`v1.0.0` 是架構轉向 Godot 4 原生引擎的**第一版可運行、可驗證初版（Initial Engine-First Milestone）**。為方便審閱與後續排程，以下如實區分「已實作並驗證」與「初版已知缺口」：

### 5.1 已交付並通過自動化驗證

- **Godot 4.8 原生 3D 專案骨幹（`godot/`）**：Forward+ 3D 戰場、`WorldEnvironment` ACES Filmic＋HDR Glow、`GPUParticles3D`、`live_unit.gdshader` / `shockwave.gdshader` / `arena_floor.gdshader`、原生 `GLTFDocument` 載入 5 件 `.glb` 陣營神器模型、4 匯流排 `AudioServer`（含內建 PCM 合成音效）、`PerfMonitor` 原生遙測與 `NetworkTransport`（`ENetMultiplayerPeer` 介面）。
- **單一真相來源與差異資源包管線**：`npm run native:sync` 同步 `src/data/*.json` 與 `src/core/` 常數至 `godot/data/`，硬連結同步 280 份美術與 `.glb` 資產，產出 7 組邏輯資源包與 SHA-256 `asset_packs.json`；`AssetPackManager` 支援本地校驗、`compute_delta()` 差異計算與 `load_resource_pack()`。
- **原生核心循環與跨引擎一致性驗證**：`DeterministicRng`（3 組種子 × 90 次逐位元一致）、`Formulas`（靜態白值、裝備／神獸／坐騎／天命／香火／圖鑑／每日祝福與戰力逐整數一致）、`BattleEngine`（5v5 固定步長戰鬥、14 效果原子、15 特性、12 心法、8 神域、5 陣營神通與時機環）、`SaveManager`（`user://saves/` 原子寫入＋`.bak` 還原＋壞檔隔離＋Web `SAVE_VERSION = 11` 雙向匯入匯出）、`GameSession`（主線、養成、返本歸元、十連保底、輪迴天命樹、香火、試煉之塔、四大資源本、世界王、競技場）與墨玉鎏金初版 HUD。
- **自動化 CI**：`.github/workflows/godot-ci.yml` 於 Linux CI 自動執行素材檢查、型別檢查、Vitest 核心測試與 Godot 4 `--headless` 原生測試。

### 5.2 初版已知缺口與後續階段工作

1. **進階玩法模式尚未全數移植至 Godot 原生介面**：
   - 原生版目前涵蓋主線、試煉之塔、四大資源本、世界王與競技場；其餘 10+ 項進階系統（秘境探索 `rift`、魔潮無盡 `horde`、神算殘局 `puzzle`、周天試煉 `weekly`、洞天福地 `domain`、論道 `duel`、三界爭鋒 `war`、巔峰論劍 `peak`、奇遇抉擇 `adventure`、諸天盛典 `events`、靈石坊 `shop`、天降祥瑞 `omen`、卡關診斷 `advisor`、模擬找打法 `autoteam`）目前仍僅在 TypeScript／網頁版完整運作。
   - 原生版 `SaveManager` 在匯入／匯出 `SAVE_VERSION = 11` 存檔時會原樣保留上述未移植欄位，不會覆蓋遺失。
2. **戰鬥引擎逐事件重放尚未完全對齊**：
   - 目前跨引擎測試驗證了 RNG、屬性／傷害公式、戰力與 `v11` 存檔；但 Godot `BattleEngine` 尚未匯入 `encounters.ts` 的手排謎題波次與 `enemy-moves.ts` 的 25 種常規妖物專屬招式，因此整場戰鬥尚未達到與 `src/core/battle.ts` 逐 tick 事件 100% 相同。
3. **視覺演出與介面仍待補齊**：
   - 已有：36 位神明分元素的技能特效、大招立繪橫幅、演出時間軸、新手引導與即時操作提示（見 `GAME_DESIGN.md` §7.2）。
   - 尚未移植：舊版神明專屬的 3D 奇觀（如悟空金箍棒、奧丁世界樹）、祈願十連互動翻牌儀式、裝備重鑄／神獸坐騎獨立管理介面、直式行動版佈局與外部 BGM／正式音效資源。
4. **跨平台匯出（v1.2.1 已建置）與 `.pck` 補丁打包（未建置）**：
   - 已有 `godot/export_presets.cfg`（Windows x86_64、Linux x86_64、Android arm64）與 `npm run native:export`；`.github/workflows/export.yml` 在版本標籤、手動觸發與改到匯出設定的 PR 時自動打包並上傳成品，Linux 版另以虛擬螢幕實際開啟做冒煙測試。
   - 內建中文字型 `godot/fonts/NotoSansTC-Subset.ttf`（Noto Sans TC Medium，SIL OFL 1.1，取 Big5 常用字＋遊戲內所有文字，約 2 MB；重新產生見 `scripts/subset-font-chars.py`），缺字時引擎仍會退回系統字型。
   - 尚缺：Android 正式上架用的 release keystore（需由專案擁有者保管為 repo secrets）、Windows 圖示與程式碼簽章、`.pck` 差異補丁檔。
5. **雙邊核心長期維護策略待定**：
   - 目前同時保留 `src/core/`（TypeScript 平衡與模擬實驗室）與 `godot/scripts/core/`（GDScript 原生執行期）；後續大改版可評估擴大逐事件重放測試，或整併至單一原生核心（如 Godot C#／GDExtension）以消除雙邊維護成本。
