# 設定

[English](configuration.md) · [繁體中文](configuration.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md) / [文件](README.zh-TW.md)

## 單人 Docker Compose

[自架腳本](../scripts/self-host.sh)會建立 `.env.self-hosted` 並產生三組隨機密碼。只有 [`compose.self-hosted.yaml`](../compose.self-hosted.yaml) 明確對應的設定會傳入容器。只在此檔案新增 `KM_*` 不會生效。Shell 匯出的環境變數可覆寫檔案中的值。

| `.env.self-hosted` 設定 | 用途與預設值 |
| --- | --- |
| `KH_SITE_PASSWORD` | 單人站台密碼。輸入任何名稱都會使用相同 Local 身分，開啟同一個 My Space。請限本人使用。 |
| `KH_ROOT_PASSWORD`／`KH_DB_PASSWORD` | 資料庫 root 與應用程式密碼。升級時請保留。單改檔案無法更新既有磁碟區內的資料庫密碼。 |
| `KH_LOCAL_ID`／`KH_LOCAL_EMP_ID` | Local 使用者的 UUID 與員工識別碼。Compose 的預設值固定。升級和還原同一個工作區時請保留兩者，停用舊身分改用新帳號時請一併更換。 |
| `KH_PORT` | 主機連接埠，預設在 `127.0.0.1` 使用 `3000`。MariaDB 在 Compose 內使用 `db:3306`，沒有對主機開放連接埠。 |
| `KH_PUBLIC_ORIGIN` | 預設為 `http://127.0.0.1:<KH_PORT>`。若瀏覽器使用不同的 origin，請填入實際值，包含通道的連接埠。 |
| `KH_REVIEW_WRITES_ENABLED` | 預設 `false`。設為 `true` 後可新增討論與回覆。 |
| `KH_COMPACT_URLS_ENABLED` | 預設 `true`。`shares` 只縮短分享連結，`false` 產生舊格式。兩種格式都能開啟。 |
| `KH_IMAGE` | 本機建置時請留空，或填入[已發布映像的完整名稱與標籤](deployment.zh-TW.md#預先建置的映像)。 |

若本機已有指定的應用程式與資料庫映像，請在同一個專案目錄、使用相同 Compose 專案名稱執行下列指令套用設定。更換版本請走[升級流程](operations/self-hosting.zh-TW.md#升級與回復舊版)。

```bash
bash scripts/self-host.sh up --no-build --pull never
bash scripts/self-host-ops.sh doctor
```

## 本機開發與直接執行的伺服器

本機開發請參閱 [`.env.example`](../.env.example)。正式環境請透過伺服器環境變數或代管平台的密鑰管理功能設定。變更後請重啟程序或重新部署。登入方式見[部署指南](deployment.zh-TW.md)，建置變數見 [Vercel 與 Layerbase](operations/vercel-layerbase.zh-TW.md)。

| 伺服器設定 | 用途與預設值 |
| --- | --- |
| `KM_DB_HOST`／`KM_DB_PORT`／`KM_DB_USER`／`KM_DB_PASSWORD`／`KM_DB_NAME` | MariaDB 位址、帳密與資料庫名稱。開發資料庫監聽 `127.0.0.1:3307`。 |
| `KM_DB_URL`／`KM_DB_SSL` | `mysql://` 或 `mariadb://` 網址優先於個別連線欄位。使用網址時 TLS 預設為 `verify`，使用個別欄位時預設為 `off`。遠端資料庫請使用 `verify`。 |
| `KM_DB_POOL_SIZE` | 每個應用程式連線池的上限。Vercel 預設為 2，其他環境為 10。擴充前請[核對總連線預算](operations/vercel-layerbase.zh-TW.md#連線池大小)。 |
| `KM_IDENTITY_PROVIDER` | 預設 `local`。逐一驗證身分時請選擇 `google`，或整合可信任的 session reader 後使用 `company-sso`。每人有獨立的 My Space。 |
| `KM_LOCAL_IDENTITY_ENABLED`／`KM_LOCAL_ID`／`KM_LOCAL_EMP_ID`／`KM_LOCAL_NAME`／`KM_LOCAL_ORG_CODE` | 開發範例啟用一組由伺服器指定的身分。正式環境預設拒絕 Local。只有測試及文件所述的私人單人部署才使用 `KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION=true`。 |
| `KM_SITE_PASSWORD` | 單人站台密碼驗證會忽略使用者名稱。使用 Google 登入時請移除此設定。 |
| `KM_PUBLIC_ORIGIN` | 瀏覽器實際使用的 origin，例如 `https://km.example.com`，不含路徑。經過代理時請設定，讓討論、上傳及儲存請求通過驗證。使用 Google 登入時須與 `AUTH_URL` 相符。 |
| `KM_REVIEW_WRITES_ENABLED` | 預設 `false`。設為 `true` 後可新增討論與回覆。關閉時仍可讀取既有討論及由擁有者管理留言。 |
| `KM_COMPACT_URLS_ENABLED` | 可設 `true`、`shares` 或 `false`，行為與 Compose 相同。 |
| `KM_TEST_DB_*`／`KM_E2E_DB_*` | 僅供隔離測試使用。E2E 可另行指定 `HOST`、`PORT`、`USER` 和 `PASSWORD`。測試帳號須能建立和刪除固定以 `hcm_km_test_` 和 `hcm_km_e2e_` 開頭的暫存資料庫。 |

## 資料夾匯入限制

`KM_IMPORT_*` 預設上限為 20,000 筆清單項目、每篇 Markdown 3.5 MiB、每次匯入 Markdown 共 256 MiB。每批上傳最多 20 個檔案或 10 MiB，先達到任一上限即分批。瀏覽器每批最多傳送 4 MiB 的檔案內容。資料庫封包大小和代管平台可能進一步降低上限。

每人同時最多可有 3 份 `BUILDING` 和 10 份 `READY` 快照。`BUILDING` 滿 2 小時、`READY` 滿 30 分鐘、`STALE` 與 `APPLIED` 滿 24 小時後才符合清理條件。匯入時每個程序最多每 10 分鐘啟動一次背景清理，無伺服器環境可能在清理完成前停止。若要立即清除過期暫存資料並保留正式文件歷史，請先確認目標資料庫，再於已安裝相依套件的原始碼目錄執行下列指令。

```bash
npx tsx scripts/db/cleanup-import-snapshots.ts
```

指令預設每次最多檢查 200 份快照，若仍有過期資料可重複執行，直到回報刪除 0 份。

---

[← 功能](features.zh-TW.md) · [文件](README.zh-TW.md) · [部署 →](deployment.zh-TW.md)
