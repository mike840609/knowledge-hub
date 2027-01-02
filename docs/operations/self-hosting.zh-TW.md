# 單人自架的備份、復原與升級

[English](self-hosting.md) · [繁體中文](self-hosting.zh-TW.md) · [Docker 安裝](../deployment.zh-TW.md#docker-compose)

請在[自架版 Compose](../../compose.self-hosted.yaml) 使用的專案根目錄操作，全程維持相同的 Compose 專案名稱和設定。指令只處理這套自架資料庫。沒有 Make 時，可直接執行 `bash scripts/self-host-ops.sh doctor`，或把最後一個參數換成 `backup`、`restore 目錄`、`reindex-links`、`upgrade`。

## 檢查服務

```bash
make doctor
bash scripts/self-host.sh compose ps
```

檢查包含資料庫遷移紀錄、資料庫健康狀態，以及應用容器內的密碼驗證與登入後的工作區存取。請另從主機開啟網站，確認連接埠與 SSH 通道正常。啟動失敗可在本機執行 `bash scripts/self-host.sh compose logs --tail 60 app`，分享紀錄前請移除個資與憑證。

## 備份

```bash
make backup
```

把指令輸出的整個目錄複製到主機以外的加密儲存空間。內容包括同一交易快照的 MariaDB 壓縮備份、SHA-256 校驗碼和已套用的最高遷移版本。請保留多個版本並定期演練復原。備份期間避免變更資料庫結構。缺少 schema 檔案代表備份未完成。

- 資料庫包含私人筆記、已儲存的版本、存取紀錄與討論。Markdown ZIP 缺少資料庫歷史，無法還原整個服務。
- 另行保存確切的應用程式 commit 或映像名稱、`.env.self-hosted`、同步資料夾原始檔和附件。瀏覽器內的本機草稿不在備份範圍。設定檔與資料庫備份請分開妥善保管。
- 校驗碼可以偵測意外損毀。有能力同時替換備份與校驗碼的人仍能修改 SQL，因此只可還原可信來源的備份。

## 還原與災難復原演練

準備與備份版本相同的乾淨專案目錄，還原私人設定並設定權限為 600，或先執行 `bash scripts/self-host.sh init` 為新資料庫建立新密碼。匯入前請勿啟動應用程式。選用**全新的**專案名稱和未使用的本機連接埠。把備份目錄複製到 `backups/`，並替換下方的目錄名稱。

```bash
export COMPOSE_PROJECT_NAME=kh-recovery-01
export KH_PORT=3100
export KH_PUBLIC_ORIGIN=http://127.0.0.1:3100
make restore BACKUP=backups/REPLACE_WITH_DIRECTORY
bash scripts/self-host.sh up --build
make doctor
```

使用遠端映像時，先拉取對應標籤，再改用 `up --no-build`。後續操作須沿用相同的環境設定。還原程式會先核對校驗碼與 gzip 完整性，再啟動 MariaDB。若應用容器已存在或資料庫非空，程式會拒絕匯入。若匯入中斷，請保留該磁碟區供診斷，另開新專案重試。

抽查筆記、版本歷史與搜尋，確認復原前保留原始磁碟區。備份後才撤銷的分享連結或權杖需要再次撤銷。切換服務前停止舊站寫入，並確認如何處理備份後的變更。後續啟動請沿用復原專案的名稱及設定。

## 修復連結索引

```bash
make reindex-links
```

連結索引是衍生資料，抽取規則更新後舊資料列會過期。此指令會在執行中的應用容器內以 `node /app/reindex.mjs` 執行，並使用容器設定的私有資料庫；不會在主機公開資料庫連接埠。請勿對 Compose 安裝使用僅供本機開發的 `make db-reindex-links`。修復可重複執行，中斷時保留已完成的文件，也可在應用提供流量時安全重跑。失敗時會以非零狀態結束並印出錯誤，未修復的文件維持 stale 直到再次執行。

`make upgrade` 會在新版應用健康後自動執行此修復。若直接執行 `bash scripts/self-host.sh up --build` 或 `bash scripts/self-host.sh up --no-build --pull never` 升級，請先確認新版健康，再手動執行 `make reindex-links`，完成後才視為升級結束。若修復失敗，已升級的應用會繼續執行：排除錯誤後重跑 `make reindex-links`，切勿回滾應用或降級已遷移的資料庫。

## 為較早上傳的圖片產生小尺寸

```bash
make image-copies
```

上傳的圖片會附帶較小的尺寸，頁面只載入合適的那一種。套用 migration 043 之前上傳的圖片沒有小尺寸，會一直載入原圖，直到你執行一次這個指令。它會在執行中的應用容器內以 `node /app/image-copies.mjs` 逐張處理，應用照常提供服務，中斷後可以重跑。想先知道會處理多少圖片、增加多少空間，執行 `bash scripts/self-host-ops.sh image-copies --dry-run`。

依實測，照片的小尺寸約多占 45% 空間，螢幕截圖約 63%。小尺寸存在同一個資料庫，也包含在備份中。

## 升級與回復舊版

1. 記下目前的映像或 commit。執行 `make doctor` 和 `make backup`，並將備份另存到主機以外。閱讀[版本紀錄](../../CHANGELOG.md)中的遷移要求。
2. 切換至目標版本。如使用遠端映像，將 `KH_IMAGE` 改為已發布的 commit 標籤。請保留原有資料庫憑證。
3. 執行 `make upgrade`。指令會檢查現行服務、建置或拉取映像、停止舊應用、再次備份、啟動新版並執行遷移、等待健康、修復過期的連結索引資料列，最後檢查服務。後半段需要安排停機時間。資料庫引擎維持原版本。
4. 若啟動、遷移或連結索引修復失敗，請檢查紀錄。修復失敗時新版應用會繼續執行；排除原因後重跑 `make reindex-links`。不要清空遷移紀錄、回滾，或讓舊版應用直接連上部分遷移的資料庫。依照上方流程，以舊版應用和升級前備份在新專案復原，驗證後才切回。

復原時請勿執行 `make db-reset` 或 `docker compose down -v`。
