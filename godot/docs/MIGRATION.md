# 遷移狀態：階段 0+1 vertical slice

決策（2026-12-20 使用者核准）：Godot 4.8-stable、型別化 GDScript、
PC/Steam、買斷、純單機、維持 2D。舊存檔繼承未決，不做匯入器。
HTML 版凍結，只修存檔損毀／崩潰／數值漏洞。

## 驗收五條逐條狀態

| # | 驗收 | 狀態 | 證據 |
|---|---|---|---|
| 1 | 黃金向量全過（戰鬥結果與 TS 版逐項相等） | **部分過** | RNG／公式／經濟／離線（含裝備掉落與 RNG 消耗）／存檔 normalize 子集／bot 經濟曲線子集：234 項檢查全過。**戰鬥未 parity**：slice 是子集戰鬥（見 `core/battle_slice.gd` 檔頭），TS 目標已記錄在向量（stage 3、seed 99、win、24.9s、9 殺、230 事件、4781 傷害），slice 同 seed 的 5v5 stage 1 為 win、8.1s、5 殺、41 事件——不同隊伍／關卡／規則，不可直接比，更不可宣稱相等。 |
| 2 | autoteam 搜尋負載達預算（單 tick <1ms、autoteam <300ms） | **子集負載達標** | 本機（AMD EPYC 9D25、4 vCPU、Godot 4.8 headless）：autoteam 子集搜尋平均 3.13ms；slice 戰鬥平均每 tick 0.0067ms；20 候選×5 seed 共 100 場 trial 子集戰鬥 98ms。完整 autoteam（含 sim 精修與完整 Battle）未移植，此為負載形狀估計，非完整證明。 |
| 3 | 目標平台匯出包可安裝執行、冷啟動進戰鬥 | **匯出過、實機未驗** | 本機以官方 4.8-stable templates（SHA-512 驗證）匯出成功：`divine-idle.exe` 100MB（PE32+ x86-64）＋`divine-idle.pck` 3.2MB，CI `export-windows` job 亦會匯出並上傳 artifact。未在真實 Windows 執行，冷啟動進戰鬥未驗。 |
| 4 | bot 模擬曲線與 TS 版偏差在門檻內 | **子集零偏差** | 12 小時逐時離線結算＋升級曲線（cleared=30、seed 11）：每小時 gold/dew/gear/levels 與 TS 逐項相等（偏差 0），含裝備達 80 上限後的分解路徑。完整 bot（含戰鬥／召請／商店／模式）未移植。 |
| 5 | 改資料表數值→CI 驗證→遊戲內生效，不碰場景檔 | **過** | 四張表 JSON 載入＋schema／引用驗證器（CI 先跑，負向測試證明壞資料會被擋）；測試證明改 `heroes.json` 的 role 即改變單位數值；UI 程式組裝、無大型 .tscn。 |

**結論：地基尚未成立。** 第 1 條戰鬥 parity 與第 3 條 Windows 實機是
明確缺口；在這兩條補上之前，不往 slice 上堆內容系統。

## 戰鬥 parity 的真實成本（為什麼這次縮小）

`src/core/battle.ts` 1,293 行，依賴 strategy／boss／formation／lanes／
encounters／proto／traits／divine／enemy-moves／talents／formulas 等模組：
被動與羈絆、陣法站位、裝備套裝、寵物、神通與個人奧義、怪物特性與
招式蓄力／打斷、Boss 三階段、DoT／護盾／暈眩／沉默、波次組成與
campaign 強度曲線全在裡面。逐行翻譯會把 TS 形狀硬塞進 GDScript，
token 燒最多、bug 最難查。正確路徑是逐系統抽規格＋擴充黃金向量
（固定種子戰鬥的勝負／時長／事件雜湊），新實作對著向量過關；
這是階段 2 的第一批，不是 slice 的附帶品。

## 資產管線的取捨

slice 只同步 8 張圖（背景 c1、4 立繪、3 敵人），來源路徑在
`assets/manifest.json`，`tools/sync_assets.mjs` 自 `public/assets`
複製進 `godot/assets` 後由 Godot import。PNG 不在 repo 重複存：
`public/assets` 是單一來源，避免同一張圖兩個版本漂移；`.import`
設定檔入版控。43MB 全量、圖集（atlas）、PCK 分包是後續工作。

## 下一批（階段 2 順序）

1. 戰鬥規格萃取＋向量擴充（事件雜湊），逐系統移植到 parity。
2. 養成／經濟完整化（升星／進階／裝備／寵物／坐騎）＋面板。
3. 陣法／羈絆 → 模式（塔／副本／競技場…）→ 活動；每批向量＋曲線過關才進下一批。
4. 商城買斷改版（純遊戲內貨幣）、特效重做、CJK 字型內嵌、本地化。
5. Steam lane：Steam Cloud 存檔、成就、內容 PCK 更新與版本檢查。

每批停止條件：向量或曲線不過，先修地基不加內容；規格與 TS 行為不一致時
以玩家可感知行為裁決並回寫文件，不默默改數值。
