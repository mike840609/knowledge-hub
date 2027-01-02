# 入門指南

[English](getting-started.md) · [繁體中文](getting-started.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md) / [文件](README.zh-TW.md)

## 快速開始

### 前置需求

| 需求 | 說明 |
| --- | --- |
| Node.js **≥ 20.19.0、< 25** | [`.node-version`](../.node-version) 指定 24.19.0 |
| pnpm 12 | 本機開發預設；npm 為備援（見[本機 pnpm](development/maintainers.zh-TW.md#本機-pnpm)） |
| Docker + Compose v2 | 需支援 `up --wait`；用來執行 MariaDB 10.11 |
| `make`、Git | 沒有 `make` 時使用下方步驟 |

```bash
git clone https://github.com/mike840609/knowledge-hub.git
cd knowledge-hub
make check-env
make bootstrap
make dev
```

開啟 **http://127.0.0.1:3000/**，進入 My Space。

`make bootstrap` 會在偵測到 pnpm 12 時使用 pnpm，否則退回 `npm ci`。它會安裝依賴、在 `.env` 不存在時複製 `.env.example`（既有 `.env` 會保留）、啟動資料庫、執行 migration 並載入開發 fixtures。範例資料庫憑證只供本機開發。

<details>
<summary><b>不使用 make</b></summary>

```bash
pnpm install
cp .env.example .env  # 首次設定；已有 .env 時請保留並檢查內容
docker compose up -d --wait mariadb
pnpm run db:migrate
pnpm run db:seed
pnpm run dev
```

若沒有 pnpm 12，請用 `npm ci` 安裝，後續套件指令依序使用 `npm run db:migrate`、`npm run db:seed` 和 `npm run dev`。

</details>

想先用範例試試看？請參考[第一次使用](#第一次使用)。

### Codespaces 與 Dev Containers

在 GitHub Codespaces 開啟專案，或在 VS Code 選擇 **Dev Containers: Reopen in Container**。容器會安裝指定版本的 Node、Docker 和 Compose，再執行 `make setup`。在容器終端機依序執行 `make check-env`、`make db-seed`、`make dev`，開啟轉送的 3000 連接埠。開發環境使用本機身分，請將連接埠保持為私人。MariaDB 在開發環境內執行，刪除或重建環境前請先匯出需要的資料。

### 提交變更前

安裝依賴後執行 `make check-project`。CI 會核對 Dev Container 的 Node 版本、兩份鎖定檔的直接依賴規格，以及根目錄與現行指南內的相對檔案連結。檢查略過外部網址、頁內錨點、網站路由和歷史設計紀錄。調整依賴時請查閱[維護者說明](development/maintainers.zh-TW.md#本機-pnpm)。

## 第一次使用

1. 在空白的 Home 選擇 **Create document**，撰寫可在 Hub 編輯的筆記。也可以選擇 **Import a folder** 匯入本機 Markdown 資料夾，或按 **Try a sample wiki** 試用英文或繁體中文的範例手冊。匯入的資料夾（含範例）在 Hub 中皆為唯讀。
2. 匯入時檢查 Preview 的新增、更新、封存與診斷，再套用變更。
3. 在可編輯的筆記中使用 `[[文件標題]]` 連結其他文件，再從展開側欄選擇 **Knowledge ▾ → Graph** 查看關係。
4. 儲存筆記後才能建立唯讀分享連結或下載 Markdown。
5. 本機來源有變動時，重新選取資料夾並走 Preview → Apply 流程。

有了文件後，Home 會在 Drafts 和 Recent 上方提示下一步。點選進度即可查看全部四個步驟。按 **Hide guidance** 隱藏指南後，系統會記住選擇。若要重新開啟，請選擇 **Home actions → Show getting started guide**。

### 使用者操作手冊

從側欄底部的帳號選單選擇 **Help & guides**（`/help`，所有人共用同一個網址；資料夾格式參考位於 `/help#format-reference`）。站內手冊提供英文與繁體中文，涵蓋首次匯入、日常同步、授權與錯誤恢復、閱讀、搜尋、Insights、分享、討論與匯出。匯入預覽與同步錯誤會連到對應章節；**Import folder → Read the guide** 仍涵蓋 Markdown 結構、`knowledge_id` 與匯入限制。

兩種語言都在 `src/components/help/user-guide-content.ts`；操作流程變更時請一併更新。

---

[文件](README.zh-TW.md) · [功能 →](features.zh-TW.md)
