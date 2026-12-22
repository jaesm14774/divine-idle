# 引擎優先架構規格（Engine-First Architecture）

本文件說明《諸天小神放置錄（Divine Idle）》從「純網頁單機架構」升級為「**Godot 4 原生遊戲引擎為主體＋網頁預覽展示版為輔**」的整體技術架構、單一真相來源管線、跨引擎一致性驗證與開發邊界。

> **v1.1 更新**：網頁（HTML／Vite／Three.js）版本已整體移除，專案僅保留 Godot 4 原生客戶端。`src/data/` 與 `src/core/` 不再有任何 UI，只作為「資料表單一真相來源＋確定性規則參考實作＋跨引擎黃金向量產生器」，供 `npm run native:sync` 與 `npm run native:test` 使用。

> **v1.3 更新（單一核心）**：TypeScript 核心（`src/core`、`src/data`、Vitest 平衡模擬）已退役，封存在 `archive/ts-core-v1.2` 分支。遊戲規則只剩 `godot/scripts/core/` 一套 GDScript；資料表與素材直接放在 `godot/data/`、`godot/assets/`，不再同步。未來伺服器防作弊也用同一套 GDScript（Godot 無頭版）重跑驗證，見 [SERVER.md](SERVER.md)。

---

## 1. 為什麼將地基從網頁轉向遊戲引擎

網頁（瀏覽器＋WebGL）非常適合快速預覽、分享與展示，但若將長期演進的 3D／多系統遊戲地基直接打在網頁上，會撞到三個與演算法無關、屬於「載體本質」的天花板：

| 結構性上限 | 網頁版瓶頸 | Godot 4 原生引擎解法（`godot/`） |
|---|---|---|
| **效能與硬體上限** | 瀏覽器記憶體上限、單執行緒限制、WebGL 被瀏覽器再包一層，場景／模型／粒子變多即掉幀 | 原生 **Forward+ / Vulkan 3D** 渲染、`GPUParticles3D`、`WorldEnvironment` 原生 ACES＋HDR Glow、多核心執行緒與原生記憶體管理（可由 `PerfMonitor` 即時檢視 FPS／Draw Calls／VRAM／RAM） |
| **資產串流成本** | 每次進入或快取被清除需重從 CDN 串流數百 MB～GB 資產，流量費隨玩家數線性暴增 | **一次安裝、本地載入、差異熱更（`local-pck-delta`）**：資產切分為 7 個邏輯資源包（`godot/data/asset_packs.json`），以 SHA-256 計算差異，只更新改動檔案（單檔異動節省 >95% 頻寬），並支援 `ProjectSettings.load_resource_pack()` |
| **引擎內建能力** | 存檔、多人連線、物理／空間碰撞、後處理特效、音效匯流排都必須在瀏覽器中繞路重造 | 全部使用引擎一級原生能力：本地檔案系統原子存檔（`user://saves/`＋`.bak`＋壞檔隔離）、原生 `Area3D` 點選／空間系統、原生 `GLTFDocument` 載入 `.glb` 神器模型、原生 4 匯流排 `AudioServer`、原生 `MultiplayerAPI` / `ENetMultiplayerPeer` 傳輸層 |

因此，專案只有一個地基：
- **唯一產品與唯一規則核心**：`godot/` —— Godot 4.8 原生跨平台遊戲專案（支援 Windows / macOS / Linux / Android / iOS 匯出）。所有長期營運、3D 場景擴充、原生特效、本地資源包與連線架構均以此為地基。

---

## 2. 系統分層與單一真相來源（Single Source of Truth）

```mermaid
flowchart TD
    DATA["godot/data/*.json\n神明 / 技能 / 世界 / 平衡常數 / 心法 / 陣法 / 魔王招式"]
    ASSETS["godot/assets/**\n立繪、背景、圖示 + 5 件 .glb 3D 神器 + manifest.json"]
    PACKS["godot/data/asset_packs.json\n(npm run assets:packs)"]
    CORE["godot/scripts/core/\nDeterministicRng / Formulas / BattleEngine / SaveManager(v11) / GameSession"]
    PLAT["godot/scripts/platform/\nAssetPackManager / AudioManager / NetworkTransport / PerfMonitor"]
    SCENE["godot/scripts/scene/ + shaders/\nArena3D / HUD / VFX"]
    TEST["godot/tests/\nrun_tests.gd + 黃金回歸向量 + 自動試玩"]
    SERVER["未來伺服器驗證\n同一份 GDScript 以 Godot 無頭版重跑（§6）"]

    ASSETS --> PACKS
    DATA --> CORE
    PACKS --> PLAT
    CORE --> SCENE
    PLAT --> SCENE
    CORE --> TEST
    SCENE --> TEST
    CORE --> SERVER
```

### 關鍵設計原則

1. **資料表直接編輯**：數值、神明、技能、章節都改 `godot/data/*.json`；不再有任何同步或程式產生步驟。
2. **素材只存一份**：美術與 `.glb` 只放在 `godot/assets/`（連同 Godot 的 `.import` 檔一起入庫）；改了素材就跑 `npm run assets:packs` 更新資源包清單，`npm run check:assets` 會擋下過期的清單。
3. **黃金回歸向量**：`godot/tests/parity_fixtures.json` 是從退役 TS 核心最後一版凍結下來的 RNG 抽取、傷害公式、戰力與 `v11` 存檔數值。`run_tests.gd` 每次比對，任何一個數字變動都代表平衡被改了，必須是刻意的（改完要一併更新這個檔）。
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
npm run native:run      # 啟動 Godot 4 原生桌面版（Windows 亦可直接雙擊 start_native.bat）
npm run native:test     # Godot 4 --headless 原生測試（含黃金回歸向量）
npm run native:playtest # 自動試玩機器人＋HUD 壓力測試（CI 每次都跑）
npm run native:export   # 用 godot/export_presets.cfg 匯出 Windows / Linux 安裝包（加 `-- android --debug` 匯出 Android 測試 APK）
npm run check:assets    # 素材完整性、SHA-256、命名規範與 asset_packs.json 是否最新
npm run assets:packs    # 改過美術後重建資源包清單
npm run test:all        # 一次跑完 check:assets + native:test + native:playtest
```

平衡量測工具（手動跑，約 2 分鐘，不進 CI）：

```bash
godot --headless --path godot --script res://tests/strategy_probe.gd   # 隊伍／陣法／集火的選擇差多少勝率，最佳解會不會每關不同
godot --headless --path godot --script res://tests/hero_value.gd       # 每位神明放進固定隊伍能多贏多少，找出必選與廢卡
godot --headless --path godot --script res://tests/team_levels.gd      # 四種隊伍各要幾級才過關（不會卡在 100%，看得出領先多少）
```

最近一次量測（2026-12-22）：每位神明省下的等級約 26–53%。三位 SSR 坦克（索爾、赤燄、牛魔王）原本只有 24–27%，補強後約 32–35%（被動加上對全隊有用的效果、`statMult` 1.2）。「控制隊」（索爾、奧丁、老君、閻羅、阿努比斯）在一般關的勝率仍接近 100%，其他隊伍只有 26–52%。拆開測過眩暈、打斷、吸血、破防、速度和神域，關掉任何一項都還在 92% 以上，所以強勢來自整套技能疊在一起，不是單一規則。進一步拆解（在記憶體裡逐項拿掉技能效果）發現是三層互相補位：控場（眩暈、沉默）、嘲諷加護盾、不死庇護；單拿掉一層勝率仍有 90% 以上，同時拿掉控場和防禦才降到 57%。第一步（2026-12-22）：奧丁主動技的沉默從全場改為被貫穿的那一路，奧丁與老君 `statMult` 0.9。`team_levels` 顯示控制隊在後段（第 101、124 關）需要的等級從 92／143 變成 102／176，其他隊伍是 135–180／206–252，仍是最強但差距縮小；前中段（第 33、57 關）沒有變化。和其他配得好的隊伍比（`team_levels` 的 topvalue：地藏、悟空、雅典娜、媽祖、天照；mixed：雅典娜、悟空、老君、觀音、宙斯），控制隊已經在同一檔：五關所需等級 control [1, 22, 68, 102, 176]、topvalue [6, 32, 53, 106, 191]、mixed [3, 28, 51, 90, 172]。策略探針的 wall（沒輸出）與 burst（沒坦克）本來就是刻意偏科的隊伍，勝率低是預期。另外試過護盾疊加上限（最大生命 40–60%）：對控制隊幾乎沒影響，反而拖垮坦克隊，所以沒採用。神算殘局的測試會在平衡改動讓某關變簡單時失敗，改數值後記得重跑。

### AI 與團隊協作守則

1. **新 3D 演出、新場景、原生系統功能**：一律實作在 `godot/` 原生專案中，善用 Godot 4 的 `WorldEnvironment`、`GPUParticles3D`、`.gdshader`、`AudioServer` 與 `MultiplayerAPI`。
2. **調整數值、新增神明／技能／章節**：直接修改 `godot/data/*.json` 或 `godot/scripts/core/`，再跑 `npm run test:all`（素材檢查＋原生測試＋自動試玩）。
3. **無網頁版**：不再維護任何瀏覽器／HTML 介面；所有玩家端 UI 一律實作於 Godot。

---

## 5. `v1.0.0` 第一版初版現況：已交付範圍與已知缺口

`v1.0.0` 是架構轉向 Godot 4 原生引擎的**第一版可運行、可驗證初版（Initial Engine-First Milestone）**。為方便審閱與後續排程，以下如實區分「已實作並驗證」與「初版已知缺口」：

### 5.1 已交付並通過自動化驗證

- **Godot 4.8 原生 3D 專案骨幹（`godot/`）**：Forward+ 3D 戰場、`WorldEnvironment` ACES Filmic＋HDR Glow、`GPUParticles3D`、`live_unit.gdshader` / `shockwave.gdshader` / `arena_floor.gdshader`、原生 `GLTFDocument` 載入 5 件 `.glb` 陣營神器模型、4 匯流排 `AudioServer`（含內建 PCM 合成音效）、`PerfMonitor` 原生遙測與 `NetworkTransport`（`ENetMultiplayerPeer` 介面）。
- **單一真相來源與差異資源包管線**：資料表與素材直接放在 `godot/data/`、`godot/assets/`；`npm run assets:packs` 產生 7 組含 SHA-256 的邏輯資源包清單。
- **原生核心循環與跨引擎一致性驗證**：`DeterministicRng`（3 組種子 × 90 次逐位元一致）、`Formulas`（靜態白值、裝備／神獸／坐騎／天命／香火／圖鑑／每日祝福與戰力逐整數一致）、`BattleEngine`（5v5 固定步長戰鬥、14 效果原子、15 特性、12 心法、8 神域、5 陣營神通與時機環）、`SaveManager`（`user://saves/` 原子寫入＋`.bak` 還原＋壞檔隔離＋Web `SAVE_VERSION = 11` 雙向匯入匯出）、`GameSession`（主線、養成、返本歸元、十連保底、輪迴天命樹、香火、試煉之塔、四大資源本、世界王、競技場）與墨玉鎏金初版 HUD。
- **自動化 CI**：`.github/workflows/godot-ci.yml` 於 Linux CI 自動執行素材檢查、Godot 4 `--headless` 原生測試與自動試玩；`export.yml` 打包安裝檔。

### 5.2 初版已知缺口與後續階段工作

1. **進階玩法模式尚未全數移植至 Godot 原生介面**：
   - 原生版目前涵蓋主線、試煉之塔、四大資源本、世界王、競技場、神算殘局（`scripts/core/puzzles.gd`，`tests/puzzle_check.gd` 確保每關解法必贏、預設隊必輸）、魔潮無盡（`scripts/core/horde.gd`，`tests/horde_check.gd` 檢查難度曲線與中途離開的結算）、周天試煉（`scripts/core/weekly.gd`，`tests/weekly_check.gd`）與靈石坊（`tests/shop_check.gd`）；其餘進階系統（秘境探索 `rift`、洞天福地 `domain`、論道 `duel`、三界爭鋒 `war`、巔峰論劍 `peak`、奇遇抉擇 `adventure`、諸天盛典 `events`、天降祥瑞 `omen`、卡關診斷 `advisor`、模擬找打法 `autoteam`）目前仍僅在 TypeScript／網頁版完整運作。
   - 原生版 `SaveManager` 在匯入／匯出 `SAVE_VERSION = 11` 存檔時會原樣保留上述未移植欄位，不會覆蓋遺失。
2. **戰鬥結果的伺服器驗證尚未建置**：
   - TS 核心已退役，不再追求跨引擎逐事件對齊；伺服器將以同一份 GDScript（Godot 無頭版）以相同種子重跑戰鬥來驗證戰果，設計見 [SERVER.md](SERVER.md)；戰鬥重播已完成並由 `replay_check.gd` 驗證，伺服器部分先在本機模擬，不部署。
3. **視覺演出與介面仍待補齊**：
   - 已有：36 位神明分元素的技能特效、大招立繪橫幅、演出時間軸、新手引導與即時操作提示（見 `GAME_DESIGN.md` §7.2）。
   - 尚未移植：舊版神明專屬的 3D 奇觀（如悟空金箍棒、奧丁世界樹）、祈願十連互動翻牌儀式、裝備重鑄／神獸坐騎獨立管理介面、直式行動版佈局與外部 BGM／正式音效資源。
4. **跨平台匯出（v1.2.1 已建置）與 `.pck` 補丁打包（未建置）**：
   - 已有 `godot/export_presets.cfg`（Windows x86_64、Linux x86_64、Android arm64）與 `npm run native:export`；`.github/workflows/export.yml` 在版本標籤、手動觸發與改到匯出設定的 PR 時自動打包並上傳成品，Linux 版另以虛擬螢幕實際開啟做冒煙測試。
   - 內建中文字型 `godot/fonts/NotoSansTC-Subset.ttf`（Noto Sans TC Medium，SIL OFL 1.1，取 Big5 常用字＋遊戲內所有文字，約 2 MB；重新產生見 `scripts/subset-font-chars.py`），缺字時引擎仍會退回系統字型。
   - 尚缺：Android 正式上架用的 release keystore（需由專案擁有者保管為 repo secrets）、Windows 圖示與程式碼簽章、`.pck` 差異補丁檔。
5. **核心維護策略（v1.3 已定案）**：只保留 GDScript 一套核心；TS 平衡模擬腳本封存在 `archive/ts-core-v1.2` 分支，需要時可參考其中尚未移植模式的規則。
