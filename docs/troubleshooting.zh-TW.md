# 疑難排解

[English](troubleshooting.md) · [繁體中文](troubleshooting.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md) / [文件](README.zh-TW.md)

## 先確認安裝方式

請在啟動服務的專案根目錄執行指令。[單人 Compose](operations/self-hosting.zh-TW.md) 使用 `compose.self-hosted.yaml` 與 `.env.self-hosted`。[本機開發](development/local-setup.zh-TW.md) 用 `compose.yaml` 啟動 MariaDB，應用程式讀取 `.env`。兩種安裝的網頁都可能使用 3000 連接埠。

| 情境 | 單人 Docker Compose | 本機開發或直接執行應用程式 |
| --- | --- | --- |
| 資料庫連線失敗 | 執行 `make doctor` 或 `bash scripts/self-host-ops.sh doctor`，再用 `bash scripts/self-host.sh compose ps` 查看狀態。資料庫沒有對主機開放連接埠。 | 本機開發請執行 `make db-logs` 並核對 `.env`。MariaDB 預設使用 3307，開發伺服器使用 3000，E2E 使用 3101。直接執行時請確認實際設定的資料庫和憑證。 |
| 連結或圖譜缺少資料 | 完成資料庫遷移後，執行 `make reindex-links` 或 `bash scripts/self-host-ops.sh reindex-links`。 | 完成遷移後，本機開發用 `make db-reindex-links`。直接執行時請先確認目標資料庫，再執行 `npm run db:reindex-document-links`。 |
| 啟用新增留言與回覆 | 在 `.env.self-hosted` 設定 `KH_REVIEW_WRITES_ENABLED=true`。 | 在伺服器環境設定 `KM_REVIEW_WRITES_ENABLED=true`。 |
| 儲存時收到 `403 CROSS_SITE_REQUEST`，或經過代理時討論、上傳圖片失敗 | 在 `.env.self-hosted` 將 `KH_PUBLIC_ORIGIN` 設為瀏覽器實際使用的 origin，包含自訂連接埠。 | 將 `KM_PUBLIC_ORIGIN` 設為瀏覽器實際使用的 origin。Google 登入也要讓 `AUTH_URL` 與其一致。 |
| 套用變更 | 已有所選映像時，用 `bash scripts/self-host.sh up --no-build --pull never` 重新建立有變更的容器。單純重啟容器會沿用舊設定。 | 重啟讀取設定的程序，或重新部署代管的應用程式。 |

請使用與網址列完全相符的 origin，例如 `https://km.example.com`。`localhost` 和 `127.0.0.1` 是不同的主機名稱。直接在專案執行 `docker compose` 預設會選到開發環境。環境變數未生效時請核對[設定指南](configuration.zh-TW.md)。

## 登入與存取

- **輸入不同名稱仍看到相同筆記。** 單人 Compose 只驗證站台密碼，請限本人使用。多人使用時，請設定 [Google 登入或可信任的公司 SSO reader](deployment.zh-TW.md)，讓每人有獨立的 My Space。正式環境的 Local 覆寫僅供測試和文件所述的私人單人部署使用。
- **`/demo` 導回首頁。** 訪客體驗只開放給 Google 登入站台上尚未登入的訪客。Local 安裝會在通過已啟用的站台密碼驗證後開啟一般工作區。
- **找不到舊 Team 空間。** 應用程式目前僅開放個人空間。如需查閱舊資料，請在隔離環境使用升級前的備份與對應版本的應用程式。切勿讓舊版程式連上已遷移的資料庫。

## 匯入與復原

- 套用資料夾匯入前請先排除 Preview 中的阻擋項目。遇到 `409` 版本衝突需重新預覽，沒有 Force Apply。
- 同步文件的 wikilink 有誤時，請在原始檔修正，再次預覽並套用。重建索引會依已儲存的文字擷取連結。
- `make db-reset` 會刪除開發資料庫磁碟區及其中全部內容，執行前請先備份。單人自架請使用[還原流程](operations/self-hosting.zh-TW.md#還原與災難復原演練)。

---

[← 部署](deployment.zh-TW.md) · [文件](README.zh-TW.md) · [架構 →](architecture.zh-TW.md)
