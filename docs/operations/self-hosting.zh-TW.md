# 單人自架的備份、復原與升級

[English](self-hosting.md) · [繁體中文](self-hosting.zh-TW.md) · [Docker 安裝](../deployment.zh-TW.md#docker-compose)

請在[自架版 Compose](../../compose.self-hosted.yaml) 使用的專案根目錄操作，全程維持相同的 Compose 專案名稱和設定。指令只處理這套自架資料庫。沒有 Make 時，可直接執行 `bash scripts/self-host-ops.sh doctor`，或把最後一個參數換成 `backup`、`restore 目錄`、`reindex-links`、`upgrade`。

## 檢查服務

```bash
make doctor
bash scripts/self-host.sh compose ps
```

檢查包含資料庫遷移紀錄、資料庫健康狀態，以及應用容器內的密碼驗證與登入後的工作區存取。請另從主機開啟網站，確認連接埠與 SSH 通道正常。啟動失敗可在本機執行 `bash scripts/self-host.sh compose logs --tail 60 app`，分享紀錄前請移除個資與憑證。

此安裝只使用一組 Local 身分，輸入其他名稱仍是同一位擁有者。請維持本機綁定，切勿將站台密碼交給他人。沿用既有映像套用 [`.env.self-hosted` 設定](../configuration.zh-TW.md#單人-docker-compose)時，請執行 `bash scripts/self-host.sh up --no-build --pull never` 並再次檢查。

## 檢查容量

請分別確認本機備份和 MariaDB 磁碟區所在檔案系統的可用空間。套用遷移 042 後可在主機執行下列唯讀檢查，資料庫用戶端會在 Compose 容器內執行。最後一項查詢會掃描已存圖片，大型資料庫請安排在離峰時段執行。

```bash
df -h .
bash scripts/self-host.sh compose exec -T db df -h /var/lib/mysql
bash scripts/self-host.sh compose exec -T db sh -ec '
  export MYSQL_PWD="$MARIADB_PASSWORD"
  exec mariadb --batch --user="$MARIADB_USER" "$MARIADB_DATABASE"
' <<'SQL'
SELECT DATABASE(), @@max_connections, @@max_user_connections, @@max_allowed_packet;
SHOW GLOBAL STATUS LIKE 'Threads_connected';
SHOW GLOBAL STATUS LIKE 'Max_used_connections';
SELECT COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS estimated_database_bytes
FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE();
SELECT COUNT(*) AS image_count, COALESCE(SUM(OCTET_LENGTH(data)), 0) AS image_bytes
FROM knowledge_asset_blobs;
SQL
```

- **連線。** 預設應用程式每個程序的連線池上限為 10。請比對伺服器目前與尖峰連線數、伺服器及帳號上限，保留維護時另一個程序、監控和備份所需的連線。帳號上限為零時，其他限制仍有效。
- **儲存。** 資料庫容量估計值已包含圖片資料表。`image_bytes` 單獨計算實際儲存的圖片內容大小。請持續追蹤增長量，確認磁碟可用空間與 Docker 磁碟區或虛擬機配額。預留修訂紀錄、匯入暫存、多份備份與復原用第二個磁碟區所需的空間。移除圖片連結後，舊版本仍可能使用圖片資料。
- **復原。** 依可接受的資料損失量決定備份間隔與保存期限。備份逾期或剩餘空間不足時應發出警示。記錄最近一次在全新專案成功還原的日期與耗時。

## 備份

```bash
make backup
```

把指令輸出的整個目錄複製到主機以外的加密儲存空間。內容包括同一交易快照的 MariaDB 壓縮備份、SHA-256 校驗碼和已套用的最高遷移版本。請保留多個版本並定期演練復原。備份期間避免變更資料庫結構。缺少 schema 檔案代表備份未完成。

- 資料庫包含私人筆記、已儲存的版本、上傳的圖片、存取紀錄與討論。Markdown ZIP 缺少資料庫歷史，無法還原整個服務。
- 另行保存確切的應用程式 commit 或映像名稱、`.env.self-hosted`、同步資料夾原始檔和附件。瀏覽器內的本機草稿不在備份範圍。設定檔與資料庫備份請分開妥善保管。
- 校驗碼可以偵測意外損毀。有能力同時替換備份與校驗碼的人仍能修改 SQL，因此只可還原可信來源的備份。

## 還原與災難復原演練

請另外開啟終端機，準備與備份版本相同的乾淨專案目錄。還原私人設定並設定權限為 600，或先執行 `bash scripts/self-host.sh init` 為新資料庫建立新密碼。不同目錄預設仍使用相同的 Compose 專案名稱。請選用**全新的**專案名稱和未使用的本機連接埠。把備份目錄複製到 `backups/`，並替換下方的目錄名稱。

```bash
export COMPOSE_PROJECT_NAME=kh-recovery-01
export KH_PORT=3100
export KH_PUBLIC_ORIGIN=http://127.0.0.1:3100
make restore BACKUP=backups/REPLACE_WITH_DIRECTORY
```

後續操作須沿用相同的環境設定。還原程式會先核對校驗碼與 gzip 完整性，再啟動 MariaDB。若應用容器已存在或資料庫非空，程式會拒絕匯入。若匯入中斷，請勿啟動應用程式，保留該磁碟區供診斷，另開新專案重試。

首次啟動前請依最新維運紀錄核對 `KH_LOCAL_ID` 和 `KH_LOCAL_EMP_ID`。`init` 只會產生密碼。若曾更改 Local 身分，請在 `.env.self-hosted` 還原這兩個值，並檢查 shell 有沒有覆寫設定。誤用預設值可能開啟空白工作區，或再次建立已停用的身分。先在隔離環境補做備份後的帳號刪除與身分更換，再開放存取。

**還原成功後才能啟動應用程式。** 若使用預先建置的映像，請將 `.env.self-hosted` 的 `KH_IMAGE` 設為對應版本的完整映像名稱與標籤，拉取該映像後執行 `bash scripts/self-host.sh up --no-build`。本機建置請勿設定 `KH_IMAGE`，啟動時執行 `bash scripts/self-host.sh up --build`。啟動後請執行 `make doctor`。

抽查筆記、版本歷史、上傳的圖片、搜尋，以及有效與已撤銷的分享。在演練專案用虛構筆記測試儲存與重新開啟。確認復原前請保留原始磁碟區。切換服務前停止舊站寫入，核對備份後的變更，並再次撤銷備份後才停用的分享連結或權杖。後續啟動請沿用復原專案的名稱及設定。

## 修復連結索引

```bash
make reindex-links
```

連結擷取規則更新後，舊索引可能過期。此指令會在執行中的應用容器內執行 `node /app/reindex.mjs`，使用容器設定的私有資料庫，不會在主機公開資料庫連接埠。`make db-reindex-links` 僅供本機開發使用。修復中斷時會保留已完成的文件，可在應用程式提供服務時安全重跑。失敗時會以非零狀態結束並印出錯誤，未修復的索引會維持過期狀態，直到再次執行。

`make upgrade` 會在新版應用程式通過健康檢查後自動執行修復。若直接執行 `bash scripts/self-host.sh up --build` 或 `bash scripts/self-host.sh up --no-build --pull never` 升級，請等新版通過健康檢查，再手動執行 `make reindex-links`，完成後才視為升級結束。

## 升級與回復舊版

1. 記下目前的映像或 commit。執行 `make doctor` 和 `make backup`，並將備份另存到主機以外。演練還原並閱讀[版本紀錄](../../CHANGELOG.md)中的遷移要求。若需要舊 Team 內容，請先用舊版本取出。目前應用程式只開放個人空間。
2. 切換至目標版本。如使用遠端映像，將 `KH_IMAGE` 改為已發布的 commit 標籤。請保留原有資料庫憑證。
3. 執行 `make upgrade`。指令會檢查現行服務、建置或拉取映像、停止舊應用、再次備份、啟動新版並執行遷移、等待健康、修復過期的連結索引資料列，最後檢查服務。後半段需要安排停機時間。資料庫引擎維持原版本。
4. 若只有連結索引修復失敗，請讓新版本繼續執行。排除錯誤後重跑 `make reindex-links`。
5. 若啟動或遷移失敗，請檢查紀錄。保留遷移紀錄，切勿讓舊版程式連上已遷移的資料庫。若需回復舊版，請在新專案搭配舊版程式還原升級前的備份。驗證並核對後續變更後才切回。

復原時請勿執行 `make db-reset` 或 `docker compose down -v`。
