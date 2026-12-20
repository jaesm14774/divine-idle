# divine-idle — Godot vertical slice（階段 0+1）

定案：**Godot 4.8-stable、型別化 GDScript、PC/Steam、買斷、純單機、維持 2D。**
網頁版只作預覽；長期地基在引擎。既有 HTML 版（`src/`、`index.html`）凍結：
只修存檔損毀、崩潰、數值漏洞，不加新模式／新神明／新特效。

這是 **vertical slice，不是完整移植**。戰鬥與 autoteam 是子集實作，
驗收五條的逐條狀態見 `docs/MIGRATION.md`；地基是否成立以那張表為準，
不要用「能跑」代替。

## 結構

```text
godot/
├── project.godot / export_presets.cfg   # Windows Desktop preset
├── core/          # 純模擬：rng / balance / economy / offline / save_model
│                  # battle_slice / autoteam_slice（子集，見檔內說明）
├── data/          # heroes/skills/world/synergy.json（自 src/data 複製）
│                  # balance.json + loader.gd
├── presentation/  # main.tscn + main.gd（程式組裝 UI，1280x720）
├── platform/      # save_store.gd（版本化 JSON＋校驗碼＋原子寫＋備份＋隔離）
├── assets/        # manifest.json；PNG 由 tools/sync_assets.mjs 自
│                  # public/assets 同步（單一來源，不在 repo 重複存二進位）
├── tests/         # run_tests.gd + vectors/golden.json（黃金向量）
├── tools/         # generate_vectors.mjs / sync_assets.mjs /
│                  # data_validator.gd / validate_data.gd / benchmark.gd
└── docs/MIGRATION.md
```

分層鐵則：`core/` 不 import 場景型別、不做檔案 IO、不讀系統時鐘；
`presentation/` 只讀 core 狀態、只發玩家意圖；`platform/` 管存檔 IO。

## 本機怎麼跑

需要 Godot **4.8-stable**（Standard 版，非 .NET）與 Node >= 22.12。

```bash
# 1. 同步 slice 資產（8 張：背景＋4 立繪＋3 敵人）
node godot/tools/sync_assets.mjs

# 2. 匯入（clean checkout 必做，export-release 不會自動 import）
godot --headless --path godot --import

# 3. 資料驗證 + 測試 + benchmark
godot --headless --path godot -s res://tools/validate_data.gd
godot --headless --path godot -s res://tests/run_tests.gd
godot --headless --path godot -s res://tools/benchmark.gd

# 4. 開編輯器看畫面
godot --path godot

# 5. Windows 匯出（需先裝 4.8.stable export templates）
mkdir -p godot/build/windows
godot --headless --path godot --export-release "Windows Desktop" build/windows/divine-idle.exe
```

## 黃金向量（階段 0）

`tests/vectors/golden.json` 由**實際執行 TypeScript core** 產生，
不是手寫期望值：

```bash
node --experimental-transform-types --no-warnings godot/tools/generate_vectors.mjs
```

無需 `npm install`、不改 `package.json`：Node 內建型別轉換＋產生器內的
resolve hook 處理無副檔名 import 與 JSON import。`src/core` 數值／戰鬥／
存檔行為一改，就重跑產生器並把 `golden.json` diff 當平衡改動審。
CI 也會重跑產生器並要求 diff 為空。

覆蓋：RNG 序列、公式取樣、升級經濟、離線結算（含裝備掉落與 RNG 消耗）、
存檔 normalize 子集、12 小時 bot 經濟曲線子集、完整 TS 戰鬥結果
（parity 目標記錄，slice 戰鬥尚未對齊）。

## 存檔

`user://save.json`：版本化 JSON 信封＋SHA-256 校驗碼、暫存檔＋rename
原子寫、上一份好存檔備份、損毀檔改名隔離不刪除。校驗碼只偵測損毀／
提高手改成本，**不是安全機制**（純單機買斷，不宣稱防作弊）。
舊網頁版存檔是否繼承未決，本 slice 不含匯入器。

## 已知缺口（不要假裝完成）

- 戰鬥子集：無被動／陣法／裝備／寵物／神通／特性／Boss 階段／DoT／護盾／
  暈眩／波次組成，結果與 TS 版不同（向量有記錄 TS 目標）。
- autoteam 子集：貪婪＋單換搜尋；sim 精修只做負載估計。
- 商城／儲值／VIP 模擬付費未搬；買斷制需改純遊戲內貨幣，另案設計。
- 特效、其餘 12+ 模式、全系統搬移、本地化、CJK 字型內嵌：未做。
  （預設字型無 CJK，桌面靠系統 fallback；上架前須自帶授權清楚的字型。）
- 資產只同步 8 張證明管線；43MB 全量、圖集與分包未做。
