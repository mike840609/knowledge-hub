# 設定

[English](configuration.md) · [繁體中文](configuration.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md) / [文件](README.zh-TW.md)

完整的本機開發與匯入限制設定見 [`.env.example`](../.env.example)。修改伺服器環境設定後請重新啟動應用。

| 設定 | 用途／預設 |
| --- | --- |
| `KM_DB_HOST`／`KM_DB_PORT` | MariaDB 位址；本機為 `127.0.0.1:3307` |
| `KM_DB_USER`／`KM_DB_PASSWORD`／`KM_DB_NAME` | 應用資料庫帳號、密碼與資料庫名稱 |
| `KM_DB_URL`／`KM_DB_SSL` | 部署環境的資料庫 URL 與 TLS 模式；優先於個別 `KM_DB_*` 設定 |
| `KM_LOCAL_IDENTITY_ENABLED` | 本機開發身分；範例為 `true` |
| `KM_LOCAL_ID`／`KM_LOCAL_EMP_ID`／`KM_LOCAL_NAME`／`KM_LOCAL_ORG_CODE` | 伺服器設定的本機身分，並非登入表單 |
| `KM_TEAM_WORKSPACES_ENABLED` | 預設 `false`；設為 `true` 開啟 Team 導覽與存取 |
| `KM_COMPACT_URLS_ENABLED` | 預設 `true`。設為 `false` 時產生原本的工作區與 UUID 連結。兩種網址均可讀取，Team 權限維持原設定。 自架版 Compose 會讀取 `.env.self-hosted` 的 `KH_COMPACT_URLS_ENABLED`。 |
| `KM_IDENTITY_PROVIDER` | 預設 `local`；正式環境使用 `company-sso` 並接入 session reader，或使用 `google` demo login |
| `KM_REVIEW_WRITES_ENABLED` | 預設 `false`；開啟後可建立新討論與回覆 |
| `KM_PUBLIC_ORIGIN` | Hub 位於 Gateway 或反向代理之後時，瀏覽器實際使用的 origin；討論請求需要此設定；代理未轉送原始 host 時，儲存也需要 |
| `KM_SITE_PASSWORD` | 單人操作 Vercel 部署的選用站台密碼 |
| `KM_IMPORT_*` | 匯入檔案數、大小、batch 與 snapshot quota |
| `KM_TEST_DB_*`／`KM_E2E_DB_PREFIX` | 隔離測試資料庫設定；測試帳號需可建立與刪除指定 prefix 的資料庫 |

匯入預設上限為 20,000 個 manifest entries、單篇 Markdown 3.5 MiB、Markdown 總量 256 MiB。Snapshot retention：`BUILDING` 2 小時、`READY` 30 分鐘、`STALE`／`APPLIED` 24 小時。有人開始匯入時，伺服器會在背景清除過期的 staging，每個程序最多每 10 分鐘一次。若要立即清除（例如沒有人在匯入的站台），可執行：

```bash
npx tsx scripts/db/cleanup-import-snapshots.ts
```

此清理只處理匯入 staging，不刪除正式文件歷史。

---

[← 功能](features.zh-TW.md) · [文件](README.zh-TW.md) · [部署 →](deployment.zh-TW.md)
