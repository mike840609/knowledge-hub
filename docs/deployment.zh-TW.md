# 部署

[English](deployment.md) · [繁體中文](deployment.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md) / [文件](README.zh-TW.md)

Knowledge Hub 採用 Next.js server 與 MariaDB；`compose.yaml` 只提供開發資料庫，不是完整的正式部署方案。

## Docker Compose

[備份、復原、升級與診斷](operations/self-hosting.zh-TW.md)

單人使用時，請在可信任的電腦安裝 Docker、Compose v2.20 以上版本、Bash 與 Git，再執行以下指令。

```bash
git clone https://github.com/mike840609/knowledge-hub.git
cd knowledge-hub
bash scripts/self-host.sh up --build
```

開啟 **http://127.0.0.1:3000**。使用者名稱可以任填，密碼為 `.env.self-hosted` 的 `KH_SITE_PASSWORD`。第一次啟動會建立此私人檔案，隨機產生網站與資料庫密碼。升級時請保留，切勿分享檔案內容或 `docker compose config` 的輸出。

- 網站只綁定本機。所有登入者共用同一個 Local 身分，請勿公開。個人遠端連線可使用 SSH 通道。多人部署須設定可信任的身分驗證。公開分享及使用權杖的 Agent API 遵循[既有存取規則](operations/vercel-layerbase.zh-TW.md)。
- MariaDB 10.11 使用獨立的具名磁碟區，不公開資料庫連接埠。應用程式在開始接收請求前檢查並執行資料庫遷移，不會寫入範例文件。
- 如需更改連接埠，在 `.env.self-hosted` 加入 `KH_PORT=3100` 後重新啟動。可設 `KH_REVIEW_WRITES_ENABLED=true` 開放留言。只有瀏覽器使用不同來源時才需設定 `KH_PUBLIC_ORIGIN`。
- 若要切回長網址輸出，在 `.env.self-hosted` 加入 `KH_COMPACT_URLS_ENABLED=false`，執行 `bash scripts/self-host.sh up --no-build --pull never`。兩種格式都能開啟。若要恢復短網址，移除設定後再執行一次相同指令。
- 用 `bash scripts/self-host.sh compose ps` 和 `curl -fsS http://127.0.0.1:3000/api/health` 檢查服務。執行 `bash scripts/self-host.sh compose down` 停止並保留資料，正式環境請勿加上 `-v`。

### 預先建置的映像

main 的 CI 通過後，容器工作流程會在 Linux amd64 和 arm64 原生主機上分別建置及測試。兩邊的備份、還原與升級檢查都通過後，才會在 `ghcr.io/mike840609/knowledge-hub` 發布多架構映像。Docker 會自動選擇合適的架構。較舊的標籤可能只支援 amd64，請代入完整提交版本後執行 `docker buildx imagetools inspect ghcr.io/mike840609/knowledge-hub:sha-<完整 commit SHA>` 確認。

先執行 `bash scripts/self-host.sh init`，拉取已發布的 `sha-<完整 commit SHA>` 標籤，再把完整映像名稱與標籤填入 `.env.self-hosted` 的 `KH_IMAGE`，執行 `bash scripts/self-host.sh up --no-build`。若無權讀取映像或平台不同，請移除 `KH_IMAGE` 後在本機建置。使用遠端映像標籤時請勿加上 `--build`。

## 不使用容器部署

```bash
npm ci
npm run db:migrate
npm run build
npm run start
```

> [!IMPORTANT]
> **在正式環境執行前，請先選擇身分驗證方式。** 正式環境預設不接受本機身分（Local provider），除非明確啟用 `KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION`。這項覆寫設定僅供測試或下方所述的單人 Vercel 部署使用；共用部署請勿啟用。

**部署方式**

- **單人操作的 Vercel 部署**：參考 [Vercel + Layerbase runbook](operations/vercel-layerbase.zh-TW.md)。這條路徑使用一組預先設定的本機身分（Local identity），於 production build 時執行 migration，同時關閉 preview deployment。若網址對外公開，強烈建議加上站台密碼。這不是多人登入方案。
- **線上示範**：若要在自己的站台使用同樣的示範登入方式，請依照 [Google 示範登入步驟](operations/vercel-layerbase.zh-TW.md#google-demo-login)設定，不要開啟 Local 覆寫。

  在 Google 登入頁選擇 **Explore demo** 即可開啟 `/demo`，不會建立帳號或授予登入權限。可在範例工作區編輯 Markdown、搜尋、查看文件連結、反向連結與知識圖譜。資料僅保存在目前分頁的 `sessionStorage`，上限為 30 篇，每篇 Markdown 32 KiB。24 小時到期或選擇 **Exit demo** 就會清除，休眠的分頁會在喚醒時檢查期限。若瀏覽器無法儲存，畫面會顯示警告，並保留上一次成功儲存的版本。重新整理會失去之後的變更。貼上的網址只會顯示為文字，圖片也不會載入。訪客模式不提供上傳、分享或正式工作區 API 權限，登入後也不會帶入體驗資料。

- **公司 SSO**：應用提供通用的 `company-sso` adapter contract。部署者須實作可信任的 [`CompanySsoSessionReader`](../src/modules/identity/ports/company-sso-session-reader.ts)，並在建立 application services 前以 [`configureCompanySsoSessionReader`](../src/server/composition.ts) 接入。單純設定 `KM_IDENTITY_PROVIDER=company-sso` 不會自動提供 OAuth／OIDC 登入頁面或身分服務。

<details>
<summary><b>公司 SSO 整合細節</b></summary>

reader 必須在回傳的 subject、員工編號、姓名、組織代碼與群組 ID 之外，一併回傳公司帳號名稱 `account` 與選填的英文顯示名稱 `name_en`。

設定 `KM_PUBLIC_ORIGIN` 後，分享頁的 **Open in Knowledge Hub**、**Get started** 與登入連結會透過完整瀏覽器導覽前往該網域。公司閘道須在 SSO 流程保留經過網址編碼的 `returnTo`，包括其中指定的文章（`d`）與討論（`thread`）。登入後，Hub 會驗證分享閱讀或開啟路徑並重新檢查存取權限。未設定公開網域時，整個流程在原站完成。

</details>

**短網址的分批上線方式**

預設個人模式用 `/d/<代碼>` 開啟私人文件，用 `/s/<代碼>` 開啟分享內容。代碼區分大小寫。反向代理須原樣轉送既有 UUID 和新的 22 字元 Base64url 代碼，包括 `-` 與 `_`。請保留 `/d/*`、`/shares/*` 與 `/s/<代碼>/open` 的登入保護。完整分享網址具有憑證效力，存取紀錄、分析工具和問題回報都應遮蔽分享碼。

本版本只開放個人空間。舊有團隊、成員和群組資料會保留，但已無法從應用程式存取。部署前請確認不再需要使用這些空間。已分享的個人內容仍依原有連結與收件人規則開放。

分批更新時，先在所有執行個體設定 `KM_COMPACT_URLS_ENABLED=false`。確認每台都能讀取兩種格式後，移除設定並重新啟動。如需切回長網址，重新設為 `false` 並重新啟動，保留新舊網址的讀取能力。這個開關不會改變資料庫結構。詳見[短網址設計](superpowers/specs/2026-12-26-compact-urls-design.zh-TW.md)。

**上線檢查清單**

- 配置獨立資料庫憑證、資料備份、HTTPS 與可信任的 session 整合。勿公開使用範例開發憑證或測試設定。
- `start` script 綁定 `127.0.0.1`，可搭配同機 reverse proxy；容器部署需自行調整啟動指令的 bind address。
- **Try with a sample wiki** 會從 `/sample-wiki/*` 取得靜態檔案（`manifest.json` 與各個 Markdown 檔），反向代理或 SSO 允許清單必須讓已登入的使用者存取這個路徑。這些網址是絕對路徑，因此不支援 Next.js `basePath`。
- 既有資料庫升級前請先閱讀 [Workspace governance cutover](operations/phase3-workspace-governance-cutover.zh-TW.md)，部分 migration 有資料 readiness gate。文件連結索引可依 [rollout 文件](operations/document-link-index-rollout.zh-TW.md) 使用 `npm run db:reindex-document-links` 回填或修復。

### 文件評論部署

文件評論與 Markdown 分開儲存，不影響 Folder Sync。`KM_REVIEW_WRITES_ENABLED` 預設關閉；關閉時仍可讀取既有討論及由擁有者管理留言。部署在 Gateway 或反向代理之後時，必須將 `KM_PUBLIC_ORIGIN` 設為瀏覽器實際使用的 origin（例如 `https://km.example.com`），否則所有討論請求都會被視為跨來源而拒絕；代理未轉送原始 host 時，儲存也可能被拒絕。公司 SSO／Gateway 與登入回跳尚待公司環境整合，不應只因本機測試通過就啟用正式環境寫入。隱藏留言不等同刪除資料。

[Inline review design](superpowers/specs/2026-10-09-shared-personal-document-inline-review-design.md) · [Implementation plan](superpowers/plans/2026-10-09-shared-personal-document-inline-review.md) · [Verification](superpowers/verification/2026-10-09-shared-personal-document-inline-review.md)

---

[← 設定](configuration.zh-TW.md) · [文件](README.zh-TW.md) · [疑難排解 →](troubleshooting.zh-TW.md)
