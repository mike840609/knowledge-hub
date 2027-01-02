<div align="center">

<h1>Knowledge Hub</h1>

**為你和 AI Agent 打造的 Markdown 工作空間，可自行部署。**

撰寫筆記、串連想法，與團隊一起審閱 AI 草稿，整理成可分享的知識。

[![CI](https://img.shields.io/github/actions/workflow/status/mike840609/knowledge-hub/phase2-dev-gate.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=CI)](https://github.com/mike840609/knowledge-hub/actions/workflows/phase2-dev-gate.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/mike840609/knowledge-hub?style=flat-square)](https://github.com/mike840609/knowledge-hub/releases/latest)
[![GitHub stars](https://img.shields.io/github/stars/mike840609/knowledge-hub?style=flat-square)](https://github.com/mike840609/knowledge-hub/stargazers)

[English](README.md) · **繁體中文**

[**產品導覽 ↗**](https://knowledge-hub-pied.vercel.app/sample-wiki/tour.html) · [**線上試用 ↗**](https://knowledge-hub-pied.vercel.app/) · [快速開始](#快速開始) · [文件](docs/README.zh-TW.md)

導覽免登入。線上試用時可選擇 **Explore demo** 體驗 24 小時，或登入 Google 帳號儲存筆記。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sources-dark.webp">
  <img src="docs/images/sources.webp" width="100%" alt="Knowledge 對應 Notes，Agent 對應 Agent Documents，Sync Folder 對應 Synced folders">
</picture>

</div>

## 快速開始

單人自架可以[用 Docker Compose 啟動完整應用程式](docs/deployment.zh-TW.md#docker-compose)。本機開發請依照下方步驟。

<a name="前置需求"></a>

準備 Node.js 24、Git、make 和 Docker Compose v2。安裝時優先使用 pnpm 12，未安裝時自動改用 npm。

```bash
git clone https://github.com/mike840609/knowledge-hub.git
cd knowledge-hub
make bootstrap
make dev
```

<a name="第一次使用"></a>

開啟 [My Space](http://127.0.0.1:3000/)，選擇 **Import folder → Try with a sample wiki**，預覽後按 **Apply** 即可探索筆記之間的連結。

**首次啟動檢查清單**（確認本機安裝已就緒）：

- [ ] **開啟 My Space**：`http://127.0.0.1:3000/` 正常載入，側邊欄顯示預設的 **Notes** 來源。
- [ ] **建立並儲存測試筆記**：新增一篇標題為 `Smoke test note` 的筆記，輸入示範文字（例如 `Local install verified.`），待儲存完成後重新整理頁面，確認內容仍保留。
- [ ] **下載 Markdown**：將該測試筆記匯出／下載為 Markdown，確認 `.md` 檔案包含剛才的示範文字。

若任一步驟失敗，請參考[疑難排解](docs/troubleshooting.zh-TW.md)。

[完整安裝步驟與不使用 make 的方式](docs/getting-started.zh-TW.md)

> [!IMPORTANT]
> 本機環境使用示範身分。對外開放前，請先[設定正式環境的登入方式](docs/deployment.zh-TW.md)。

## 特色

- **寫作與修改**　用 Notion 風格的斜線指令插入區塊、切換 Markdown 原始碼，或進入專注模式，選擇段落聚焦與打字機捲動。
- **插入圖片**　兩種編輯模式都能[貼上截圖、拖放檔案或選擇 Insert image](docs/features.zh-TW.md#在筆記插入圖片)。圖片儲存在 MariaDB。
- **連結筆記**　輸入 `[[` 連結文件，像在 Obsidian 一樣沿著反向連結或知識圖譜找回相關想法。
- **分享與討論**　建立可撤銷的唯讀連結。站台開啟留言後，讀者能針對個別段落討論。
- **保留 Markdown 原檔**　匯入資料夾時先預覽再套用，也能將筆記匯出成 Markdown。同步文件在站內唯讀。

## 介面預覽

<a href="docs/images/note-links.png">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/note-connections-dark.webp">
    <img src="docs/images/note-connections.webp" width="100%" alt="一篇筆記串起多個想法。右側 Links 面板顯示「Designing a better search」的局部圖譜與四個反向連結。">
  </picture>
</a>

<details>
<summary>觀看插入標題與連結筆記的操作（約 10 秒 GIF）</summary>

![輸入 /h2 新增標題，接著連結訪談指南](docs/images/blocks-and-links.gif)

</details>

[專注模式](public/sample-wiki/tour/focus.png) · [全域知識圖譜](public/sample-wiki/tour/graph.png) · [手機版編輯器](public/sample-wiki/tour/phone.png) · [截圖來源](docs/images/README.md)

## AI Agent 工作流程

**起草、審閱、修改，再送審。**

用 [Claude Code、OpenCode 或 Codex](docs/task-export-setup.zh-TW.md) 起草 Markdown 提案，邀請審閱者在 Knowledge Hub 留言，再請 Agent 根據回饋修改本機檔案。

<picture>
  <source media="(max-width: 640px)" srcset="docs/images/agent-review-cycle-mobile.webp">
  <img src="docs/images/agent-review-cycle.webp" width="100%" alt="用 /hub-push 推送草稿，手動分享給審閱者。用 /hub-feedback 讀取留言，再用 /hub-revise 修改本機檔案。檢查差異後再推送。">
</picture>

每次推送前，請先檢查本機的修改。也可以用 `/hub-search` 和 `/hub-read` 查找資料，或用 `/hub-export` 儲存任務成果。在 Codex 中，將各個技能開頭的斜線改為 `$`，例如 `$hub-export`。

綁定後可讀取 My Space 中所有使用中的文件與任務成果，文件寫入僅限 **Agent Documents**。新增留言需要啟用 `KM_REVIEW_WRITES_ENABLED=true`。

## 文件

<a name="內容由誰管理"></a><a name="目前限制與未來方向"></a>

Knowledge Hub 目前為 v0.1.1，仍在開發中。搜尋採用關鍵字，匯出內容不含同步資料夾的圖片與附件。[查看目前限制](docs/features.zh-TW.md#目前限制與未來方向)。

| 指南 | 內容 |
| --- | --- |
| <a name="使用者操作手冊"></a>[入門指南](docs/getting-started.zh-TW.md) | 安裝並匯入範例知識庫。 |
| <a name="功能"></a>[功能](docs/features.zh-TW.md) | 了解編輯、連結、分享和匯出的限制。 |
| <a name="設定"></a>[設定](docs/configuration.zh-TW.md) | 設定環境變數與匯入限制。 |
| <a name="部署"></a><a name="文件評論部署"></a>[部署](docs/deployment.zh-TW.md) | 選擇登入方式，準備正式環境。 |
| <a name="疑難排解"></a>[疑難排解](docs/troubleshooting.zh-TW.md) | 排查啟動、匯入和索引問題。 |
| <a name="架構"></a>[架構](docs/architecture.zh-TW.md) | 了解資料模型與模組分層。 |

[比較與遷移](docs/comparison.zh-TW.md) · [全部文件](docs/README.zh-TW.md) · [開發方向](ROADMAP.md) · [版本紀錄](CHANGELOG.md) · [參與貢獻](CONTRIBUTING.zh-TW.md)

## 參與貢獻

<a name="開發與測試"></a>

[開發與測試](CONTRIBUTING.zh-TW.md#開發與測試) · [回報問題](https://github.com/mike840609/knowledge-hub/issues/new/choose) · [私下回報安全漏洞](SECURITY.zh-TW.md)

## 授權

Knowledge Hub 以 [MIT License](LICENSE) 授權，可使用、修改與散布。再散布時請保留原始版權與授權聲明。第三方依賴保留各自的授權條款，詳見[第三方授權聲明](THIRD_PARTY_NOTICES.md)。
