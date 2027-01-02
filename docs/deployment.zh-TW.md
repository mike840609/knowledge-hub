# 部署

[English](deployment.md) · [繁體中文](deployment.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md) / [文件](README.zh-TW.md)

Knowledge Hub 使用 Next.js 伺服器與 MariaDB。**在可信任電腦上單人使用**請選 [Docker Compose](#docker-compose)。**每人有獨立帳號**請選 [Google 或公司 SSO](#個別登入)。[本機開發](development/local-setup.zh-TW.md)時，`compose.yaml` 只會啟動資料庫。

> [!IMPORTANT]
> 應用程式僅開放個人 My Space。舊 Team、成員和群組紀錄仍保存在資料庫，已無法透過應用程式存取。升級前請先用舊版本取出仍需要的 Team 內容，完成備份並在隔離環境演練還原。個人分享仍會檢查原有連結與收件人。

## Docker Compose

請安裝 Docker、Compose v2.20 以上版本、Bash 與 Git。既有安裝請走[備份、復原與升級流程](operations/self-hosting.zh-TW.md)。**全新安裝**請先複製專案，再從下列兩種方式選一種。

```bash
git clone https://github.com/mike840609/knowledge-hub.git
cd knowledge-hub
```

### 預先建置的映像

選擇已發布 `sha-<完整 commit SHA>` 標籤的提交，必要時代入該雜湊值執行 `git switch --detach <完整 commit SHA>`。下列指令會拉取與目前原始碼版本相符的映像。子程序遇到錯誤就會停止，全新安裝時若拉取失敗便不會寫入 `KH_IMAGE`。

```bash
(
  set -e
  bash scripts/self-host.sh init
  image="ghcr.io/mike840609/knowledge-hub:sha-$(git rev-parse HEAD)"
  docker pull "$image"
  printf 'KH_IMAGE=%s\n' "$image" >> .env.self-hosted
  bash scripts/self-host.sh up --no-build
  bash scripts/self-host-ops.sh doctor
)
```

main 的 CI 通過後，容器工作流程會在 Linux amd64 和 arm64 原生主機上分別建置及測試。兩邊的備份、還原與升級檢查都通過後才會發布。Docker 會自動選擇合適的架構。舊標籤可能只支援 amd64，若有 Buildx 可執行 `docker buildx imagetools inspect ghcr.io/mike840609/knowledge-hub:sha-<完整 commit SHA>` 確認。若找不到標籤或沒有對應平台，請在本機建置。

### 本機建置

請勿設定 `KH_IMAGE`。使用遠端映像標籤時請勿加上 `--build`。

```bash
bash scripts/self-host.sh up --build
bash scripts/self-host-ops.sh doctor
```

### 登入與操作

開啟 **http://127.0.0.1:3000**。使用者名稱可任填，密碼為 `.env.self-hosted` 中的 `KH_SITE_PASSWORD`。腳本首次執行時會隨機產生站台與資料庫密碼。升級時請保留此私人檔案，切勿分享檔案內容或 `docker compose config` 的輸出。

- **限一人使用。** 站台會忽略使用者名稱，持有密碼的人共用相同的 Local 身分與擁有者權限。網站只綁定本機，請勿公開。個人遠端連線可使用 SSH 通道。公開分享與 Agent API 有[各自的存取驗證](operations/vercel-layerbase.zh-TW.md#單人存取)。
- MariaDB 10.11 使用獨立的具名磁碟區，不對主機開放資料庫連接埠。應用程式會在接收請求前完成資料庫遷移。全新安裝不會寫入範例文件。
- 可修改 [`.env.self-hosted` 設定](configuration.zh-TW.md#單人-docker-compose)，包括 `KH_PORT`、`KH_PUBLIC_ORIGIN`、`KH_REVIEW_WRITES_ENABLED` 與 `KH_COMPACT_URLS_ENABLED`。沿用相同映像時，請執行 `bash scripts/self-host.sh up --no-build --pull never` 套用變更。
- 用 `bash scripts/self-host.sh compose ps` 和 `curl -fsS http://127.0.0.1:3000/api/health` 檢查服務。執行 `bash scripts/self-host.sh compose down` 停止並保留磁碟區。正式環境請勿加上 `-v`。

## 不使用容器部署

啟動前請先完成[資料庫與瀏覽器網址設定](configuration.zh-TW.md#本機開發與直接執行的伺服器)，並選擇身分驗證方式。正式環境預設拒絕 Local。`KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION=true` 這項例外僅適用於隔離測試、上述私人單人 Compose 及[限制存取的單人 Vercel 部署](operations/vercel-layerbase.zh-TW.md#單人存取)。多人部署請勿啟用。

自行管理伺服器時，請先核對目標資料庫與遷移前置條件，再執行下列指令。[Vercel 與 Layerbase 指南](operations/vercel-layerbase.zh-TW.md)另有正式環境的建置流程。

```bash
npm ci
npm run db:migrate
npm run build
npm run start
```

## 個別登入

- **Google** — 依照 [Google 登入步驟](operations/vercel-layerbase.zh-TW.md#google-demo-login)設定。每個帳號都有獨立的 My Space。`/demo` 只開放給採用 Google 登入的站台上尚未登入的訪客。登入後會開啟另一個工作區。Local 部署會將 `/demo` 導回首頁。
- **公司 SSO** — 設定 `KM_IDENTITY_PROVIDER=company-sso`，實作可信任的 [`CompanySsoSessionReader`](../src/modules/identity/ports/company-sso-session-reader.ts)，並在建立應用程式服務前透過 [`configureCompanySsoSessionReader`](../src/server/composition.ts) 註冊。單獨設定提供者不會自動建立 OAuth／OIDC 登入頁或身分服務。

公司 reader 必須驗證登入工作階段，並回傳 subject、員工編號、公司帳號（`account`）、姓名、選填的英文顯示名稱（`name_en`）、組織代碼和適用的外部群組 ID。設定 `KM_PUBLIC_ORIGIN` 後，分享頁的登入連結會前往該網域。SSO 流程須保留經過網址編碼的 `returnTo`，包括指定文章（`d`）與討論（`thread`）。登入後，Hub 會驗證目的地並重新檢查存取權限。

既有資料庫切換至公司登入前，請先獨立核實公司身分識別值（subject），執行[身分連結初始化腳本](../scripts/db/bootstrap-phase3-identity-links.ts)。正式環境啟動檢查預設要求所有既有 Hub 帳號都已連結公司身分。分批上線時，可將 `KM_COMPANY_SSO_ROLLOUT_USER_IDS` 設為此次納入的 Hub 使用者 UUID，以逗號分隔。登入時無法只憑員工編號取得舊帳號。

## 上線檢查清單

- 使用獨立資料庫憑證、HTTPS、可信任的登入整合和驗證過的備份。開放註冊前請[檢查連線、儲存及復原能力](operations/vercel-layerbase.zh-TW.md#開放註冊前)。請勿公開開發憑證和測試設定。
- `npm run start` 綁定 `127.0.0.1`，可搭配同機反向代理。自行製作的容器需設定適合的綁定位址。
- **Try with a sample wiki** 會從 `/sample-wiki/*` 取得檔案。請讓代理放行該路徑。這些網址使用絕對路徑，應用程式須位於站台根目錄。
- 升級前請核對[版本紀錄](../CHANGELOG.md)。若資料庫尚未套用遷移 008 與 009，請查閱[舊版工作區遷移指南](operations/phase3-workspace-governance-cutover.zh-TW.md)中的前置條件。該文件的 Team 部署步驟僅適用於舊版。直接執行伺服器時，如需修復連結索引，請先核對資料庫，再參閱[索引維運指南](operations/document-link-index-rollout.zh-TW.md)。

### 短網址的分批上線方式

私人筆記使用 `/d/<代碼>`，分享內容使用 `/s/<代碼>`。代理須原樣轉送 UUID 和區分大小寫的 22 字元 Base64url 代碼，包括 `-` 與 `_`。請保留 `/d/*`、`/shares/*` 和 `/s/<代碼>/open` 的登入保護。存取紀錄、分析工具和問題回報都應遮蔽完整分享網址。

分批更新時，先在所有執行個體設定 `KM_COMPACT_URLS_ENABLED=false`。每台都能讀取兩種格式後，移除覆寫並重新啟動。如需恢復長網址輸出，重新設為 `false` 並重啟。兩種格式仍能開啟，資料庫結構不變。詳見[短網址設計](superpowers/specs/2026-12-26-compact-urls-design.zh-TW.md)。

### 文件評論部署

文件討論與 Markdown、Folder Sync 分開儲存。`KM_REVIEW_WRITES_ENABLED` 預設為 `false`，仍可讀取既有討論及由擁有者管理留言。經過代理時請將 `KM_PUBLIC_ORIGIN` 設為瀏覽器實際使用的 origin，例如 `https://km.example.com`，讓討論、上傳與儲存請求通過驗證。啟用新討論與回覆前，請在實際部署環境驗證閘道與登入回跳流程。隱藏留言仍會保留資料。

[Inline review design](superpowers/specs/2026-10-09-shared-personal-document-inline-review-design.md) · [Implementation plan](superpowers/plans/2026-10-09-shared-personal-document-inline-review.md) · [Verification](superpowers/verification/2026-10-09-shared-personal-document-inline-review.md)

---

[← 設定](configuration.zh-TW.md) · [文件](README.zh-TW.md) · [疑難排解 →](troubleshooting.zh-TW.md)
