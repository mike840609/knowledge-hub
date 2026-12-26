# 疑難排解

[English](troubleshooting.md) · [繁體中文](troubleshooting.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md) / [文件](README.zh-TW.md)

| 狀況 | 處理方式 |
| --- | --- |
| 資料庫連線失敗 | 確認 Docker 運行、`make db-logs` 與 `.env` 憑證。本機 DB 使用 3307，開發 Web 使用 3000，E2E 預設使用 3101。 |
| 找不到 Team 入口 | 個人模式預設隱藏工作空間切換器。設定 `KM_TEAM_WORKSPACES_ENABLED=true` 並重啟，即可啟用 Team 導覽。 |
| production 身分錯誤 | Local identity 不提供正式部署登入；需接入 SSO session reader，或使用文件中的 Google demo provider。 |
| 匯入無法 Apply | 先處理 Preview 的 blockers；409 版本衝突需重建 Preview，沒有 Force Apply。 |
| 連結或圖譜缺少資料 | 確認 migrations 已完成，再執行 `make db-reindex-links`；同步文件的 wikilink 問題請回來源修改。 |
| 無法新增留言 | 設定 `KM_REVIEW_WRITES_ENABLED=true` 並重啟。若在 Gateway 之後，還要設定 `KM_PUBLIC_ORIGIN`。 |
| 儲存時回應 `403 CROSS_SITE_REQUEST` | 若在 Gateway 或反向代理之後，將 `KM_PUBLIC_ORIGIN` 設為瀏覽器實際使用的 origin 並重啟。 |
| 需要重建本機示範資料 | `make db-reset` 會刪除開發資料庫 volume 及其中全部內容，執行前先備份。 |

---

[← 部署](deployment.zh-TW.md) · [文件](README.zh-TW.md) · [架構 →](architecture.zh-TW.md)
