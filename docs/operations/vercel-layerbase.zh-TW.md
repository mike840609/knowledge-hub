# Vercel + Layerbase 部署

[English](vercel-layerbase.md) | **繁體中文** · [部署](../deployment.zh-TW.md)

本指南說明如何在 Vercel 上搭配 [Layerbase](https://layerbase.com) MariaDB 架設**私人單人站台**或 **Google 登入站台**。首次部署前請先選擇一種身分驗證方式。私人 Docker Compose 請參閱[自架維運指南](self-hosting.zh-TW.md)。

## 準備專案

1. 建立 MariaDB 10.11 資料庫。在服務商後台確認實際區域、連線和儲存配額、目前用量、閒置行為、備份範圍與費用。取得**直連**網址，若有提供也請取得**連線池**網址。請將憑證保存在密鑰管理系統。
2. 在 Vercel 匯入專案，或於可信任的原始碼目錄執行 `vercel login` 和 `vercel link`。使用專案根目錄、Next.js、正式分支 `main` 和支援的 Node.js 版本，例如 22.x 或 24.x。
3. [`vercel.json`](../../vercel.json) 指定 `npm ci`、正式建置腳本和 `iad1` 區域。請依實際資料庫區域核對延遲與資料存放地點。Git 整合會依[忽略建置指令](../../scripts/vercel-ignore.mjs)略過非正式環境的建置。請勿將正式憑證放入預覽環境。
4. 設定期間請限制站台存取。確認實際方案的使用條款、請求與回應大小上限、函式執行時間及費用上限。

## 正式環境變數

在 Vercel 後台或透過 `vercel env add <NAME> production` 設定，範圍選 **Production**。修改後須重新部署。

| 設定 | 值 |
| --- | --- |
| `KM_DB_URL` | [連線檢查](#驗證資料庫連線)通過後才可使用連線池網址，否則請改用通過檢查的直連網址。 |
| `KM_DB_SSL` | `verify`。兩個端點都須使用有效憑證。 |
| `KM_DB_POOL_SIZE` | 在 Vercel 上每個應用程式連線池預設為 `2`。選值前請先[核對預算](#連線池大小)。 |
| `KM_DB_CONNECT_TIMEOUT_MS`／`KM_DB_ACQUIRE_TIMEOUT_MS` | 預設為 `30000` 和 `35000`。函式執行時間須足以完成連線與可能的冷啟動。 |
| `KM_DB_MIGRATE_URL` | 同一資料庫的直連網址。建置流程用於遷移及修復索引。 |
| `KM_MIGRATE_ON_BUILD`／`KM_REINDEX_ON_BUILD` | 正式環境預設都啟用。前者設為 `0` 會略過兩步，後者設為 `0` 只略過修復。 |
| `KM_REINDEX_TIMEOUT_MS` | 索引修復時限，預設 `900000`（15 分鐘）。 |
| `KM_IMPORT_MAX_UPLOAD_BATCH_BYTES`／`KM_IMPORT_MAX_MARKDOWN_FILE_BYTES` | 建議先用 `4194304` 和 `3670016`，確認包含中繼資料的完整請求符合代管平台上限。 |
| `KM_PUBLIC_ORIGIN` | 瀏覽器實際使用的 HTTPS origin，例如 `https://hub.example.com`，不含路徑。 |
| `KM_REVIEW_WRITES_ENABLED` | 預設為 `false`。驗證登入與 origin 檢查後，再開放新增討論與回覆。 |

### 單人存取

請限本人使用。設定 `KM_IDENTITY_PROVIDER=local`、`KM_LOCAL_IDENTITY_ENABLED=true` 及 `KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION=true`。在 `KM_LOCAL_ID` 填入固定 UUID，再設定 `KM_LOCAL_EMP_ID`、`KM_LOCAL_NAME` 和 `KM_LOCAL_ORG_CODE`。沿用既有 Local 工作區時，請保留原本的身分設定。

開放連線前，請為 `KM_SITE_PASSWORD` 設定夠長且不重複的密碼。HTTP Basic 驗證會忽略使用者名稱。**持有這組密碼的所有人都能以同一位擁有者的身分進入 My Space。** 請勿共用。每人需要獨立帳號時，請選用 [Google](#google-demo-login) 或[可信任的公司登入整合](../deployment.zh-TW.md#個別登入)。

下列路徑可通過[站台密碼檢查](../../src/lib/site-password.ts)。單人 Compose 也有相同的例外。

- `/s`、`/s/*`、`/api/share-review` 和 `/api/share-review/*` 有各自的分享、收件人與寫入檢查。公開連結可讓訪客匿名讀取分享範圍內已存的內容。
- `/api/health`、`/sample-wiki/*` 和 `/cli/knowledge-hub.tgz` 可免站台密碼取得。
- `/api/task-results/ingest` 與 `/api/agent/` 下的 `search`、`documents`、`tasks` 和 `agent-documents` 四個端點需要各自驗證 [Agent 憑證](../task-export-setup.zh-TW.md)。

## Google demo login

1. 在 Google Cloud 建立網頁應用程式 OAuth 用戶端，重新導向 URI 設為 `https://hub.example.com/api/auth/callback/google`，請代入自己的正式網域。授權範圍使用 `openid email profile`。先限核准的測試使用者登入。
2. 設定 `KM_IDENTITY_PROVIDER=google`、`AUTH_GOOGLE_ID`、`AUTH_GOOGLE_SECRET`，並私下執行 `openssl rand -base64 32` 產生隨機 `AUTH_SECRET`。將 `AUTH_URL` 設為與 `KM_PUBLIC_ORIGIN` 相同的值。移除 `KM_SITE_PASSWORD`、`KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION` 和 `KM_LOCAL_*` 設定。
3. [建置腳本](../../scripts/vercel-build.mjs)會檢查 Google 設定和 HTTPS origin 是否一致。尚未登入的訪客可以免帳號開啟 `/demo`，Local 安裝則會導回首頁。首次登入會建立獨立的 Hub 帳號和 My Space。訪客體驗資料不會轉入帳號。

## 驗證資料庫連線

在已安裝相依套件的可信任原始碼目錄，透過受保護的環境將候選執行期網址設為 `KM_DB_URL`，並設定 `KM_DB_SSL=verify`。執行前先核對目標。腳本會開啟兩條連線並短暫取得具名鎖定。

```bash
npm run db:probe
```

確認伺服器版本、`READ-COMMITTED`、UTC、交易檢查、鎖定的取得與持有者及釋放、新連線狀態、交易中並行讀取都顯示 `PASS`。連線池檢查失敗時，請改測直連網址，通過後才可在執行期使用。`KM_DB_MIGRATE_URL` 一律使用直連網址。遷移仰賴工作階段鎖定，若省略直連設定，建置腳本會改用執行期網址。

### 連線池大小

以**同時存在的應用程式連線池數 × `KM_DB_POOL_SIZE`** 估算，再加上新舊部署重疊、遷移、監控、備份與其他用戶端所需的連線。請計入仍保有連線的閒置執行個體，並預留餘裕。用戶端連線數要符合服務商連線池上限，資料庫連線數須符合帳號、方案與伺服器限制。非 Vercel 環境每個連線池預設為 10。提高單一連線池上限會減少其他執行個體可使用的連線。

套用遷移 042 後，請用已授權的 SQL 用戶端在目標資料庫執行下列唯讀查詢。最後一項可能掃描大量圖片，請安排在離峰時段執行。

```sql
SELECT DATABASE(), @@max_connections, @@max_user_connections, @@max_allowed_packet;
SHOW GLOBAL STATUS LIKE 'Threads_connected';
SHOW GLOBAL STATUS LIKE 'Max_used_connections';
SELECT COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS estimated_database_bytes
FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE();
SELECT COUNT(*) AS image_count, COALESCE(SUM(OCTET_LENGTH(data)), 0) AS image_bytes
FROM knowledge_asset_blobs;
```

`Threads_connected` 是伺服器目前的連線數，`Max_used_connections` 為計數器重設後的尖峰值，可能包含其他用戶端。帳號上限為零時，其他限制仍有效。請在具代表性的負載下與服務商指標比對。即使伺服器尖峰值低，仍可能碰到更小的連線池上限。

### 筆記圖片

遷移 042 將上傳圖片存入 MariaDB。完整備份須包含 `knowledge_assets`、`knowledge_asset_blobs` 和 `knowledge_revision_assets`。每個請求傳一張靜態 PNG、JPEG 或 WebP，最多 4 MiB、2,400 萬畫素。`max_allowed_packet` 須預留 SQL 編碼空間。可先用 16 MiB 的封包設定測試代表性的上傳和還原流程。

`image_bytes` 是實際儲存的圖片內容大小，已計入資料庫容量估計值。判斷費用和配額時請依服務商的儲存計量，並追蹤含修訂紀錄與暫存資料在內的增長量。移除圖片連結後，舊版本仍可能使用圖片資料。

## 部署與復原

- **全新資料庫。** 讓正式建置流程執行遷移。首次通過驗證的工作區請求會建立 My Space。正式環境請勿執行 `db:seed` 寫入開發範例。
- **既有資料。** 部署前先備份。使用具交易一致性且能保留二進位內容的 MariaDB 備份或代管快照，搭配相同版本的應用程式，在全新隔離資料庫演練還原。保留 `schema_migrations`，並驗證筆記、圖片、搜尋和身分。遷移舊工作區前請閱讀[升級注意事項](../deployment.zh-TW.md)。
- **部署。** 執行 `vercel --prod` 或使用設定的正式分支。紀錄應依序顯示建置、遷移、連結索引修復。遷移失敗會阻止新版上線，舊部署仍可能持續服務，而資料庫已部分變更。不相容的變更請安排維護時段。失敗時請暫停寫入並檢查遷移紀錄，必要時將可用的快照還原到新資料庫。切勿讓舊程式連上只完成部分遷移的資料庫。
- **修復。** 索引修復未完成時會留下警告，部署仍可繼續。下次建置可接續處理。手動修復時，在受保護的環境將 `KM_DB_URL` 設為目標直連網址，並依[索引維運指南](document-link-index-rollout.zh-TW.md)處理。

## 上線驗證

請使用虛構內容，透過實際的瀏覽器 origin，在全新的瀏覽器工作階段測試。

1. 確認 `/api/health` 回傳 `{"ok":true}`。此步驟檢查資料庫連線。閒置一段時間後再測一次並記錄回應時間。
2. **Local** 未提供站台密碼時，`/` 應回傳 HTTP 401。**Google** 應將尚未登入的訪客導向 `/login`。另行驗證 `/demo`，再用兩個獨立瀏覽器設定檔登入不同測試帳號，確認無法互看私人筆記。登出後確認私人頁面再次要求登入。
3. 儲存並重開一篇有上傳圖片的筆記。匯入小型資料夾。在無痕視窗開啟任何持有者可讀的分享連結，確認圖片載入且匿名使用者只能閱讀。若開放留言，請測試已授權的回覆。撤銷分享後，重新請求該分享圖片應回傳 404。
4. 採用 Google 登入時，請分別以指定收件人與無關帳號驗證具名連結。確認 `/s/<code>/open` 要求登入，並於回跳後檢查收件人。

## 開放註冊前

確認**實際部署環境**符合下列條件前，請維持存取限制。

- 公開站台營運者、資料代管服務商、保存內容、保存期限、匯出與刪除方式，以及可私下聯絡的有效管道。說明確認前請使用虛構資料試用。
- 記錄目前方案上限、觀測到的尖峰連線數、可用儲存空間、圖片增長量，以及預期註冊量下的費用。設定警示並指定可在容量耗盡前處理問題的維運人員。
- 核實每個帳號的有效儲存配額，以及註冊、上傳、匯入和寫入的請求速率限制。用核准的測試帳號驗證。單檔大小限制無法控制累計用量。防護或容量不足時請繼續限制註冊。
- 確認備份頻率、保留期限、加密及主機外的存取方式。記錄一次成功的隔離還原及耗時。復原資料庫對外服務前，請核對快照之後的變更，並補做帳號刪除、身分變更、分享連結撤銷與憑證更換。

## 疑難排解

| 狀況 | 檢查項目 |
| --- | --- |
| HTTP 503 或逾時 | 檢查 `/api/health`、資料庫狀態、跨區延遲、閒置喚醒行為及連線上限。若持續失敗請追查原因。 |
| `ER_CON_COUNT_ERROR` 或 `DATABASE_BUSY` | 比對現有連線池、服務商指標與連線預算。降低並行量、縮小每個執行個體的連線池或提高容量。連線遭拒後，空連線池可在十秒內直接回報失敗。 |
| `ER_SOCKET_UNEXPECTED_CLOSE` | 再次檢查連線。應用程式已關閉查詢管線化。若連線池中斷交易，請測試直連端點。 |
| TLS 錯誤 | 確認端點主機名稱和憑證鏈，保持憑證驗證開啟。 |
| 建置失敗後遷移紀錄顯示 `FAILED` 或 `RUNNING` | 暫停後續遷移並檢查資料庫。請保留遷移紀錄、校驗碼和備份以便復原。 |
| 413、415 或大型回應失敗 | 核對檔案類型、圖片尺寸、請求與回應上限及完整編碼大小。改用較小的檔案或資料夾重試。 |
| Preview 顯示「skipped」 | Git 整合會依設定的忽略建置指令略過非正式環境，屬預期行為。 |
