# Divine Idle API（本機開發）

Cloudflare Worker + D1 的 API，只負責帳號、雲端存檔、排行對戰單、驗證佇列與排行榜，**不含任何遊戲規則**；排行戰的結果一律由 `godot/server/verify.gd`（Godot 無頭版，跑遊戲本身的 `BattleEngine`）重跑後決定。設計見 [docs/SERVER.md](../docs/SERVER.md)。

目前只在本機測試，不部署、不連 Cloudflare 帳號：

```bash
cd server
npm ci
GODOT_BIN=/path/to/Godot_v4.8 npm test   # Miniflare 本機跑 Worker + SQLite D1，加上本機 Godot 驗證器，全程離線
```

| 路徑 | 用途 |
|---|---|
| `POST /v1/account` | 建立匿名帳號，回傳存取權杖（伺服器只存雜湊） |
| `GET/PUT /v1/save` | 雲端存檔，`base_revision` 樂觀鎖，衝突回 409，保留最近 5 份 |
| `POST /v1/match` | 開一張排行對戰單（tower／world_boss／arena），伺服器給亂數種子 |
| `POST /v1/match/{id}/result` | 送重播紀錄；種子與隊伍（必須等於最新雲端存檔）不符直接拒絕，其餘排入驗證 |
| `GET /v1/match/{id}` | 查驗證結果與分數 |
| `GET /v1/leaderboard/{mode}` | 排行榜 |
| `GET /internal/jobs`、`POST /internal/results` | 驗證器專用，需驗證器金鑰 |
