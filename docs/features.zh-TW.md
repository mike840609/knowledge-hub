# 功能

[English](features.md) · [繁體中文](features.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md) / [文件](README.zh-TW.md)

| 知識來源 | 如何加入同一個研究專案 |
| --- | --- |
| [**Knowledge**](../public/sample-wiki/tour/editor.png) | 在 **Notes** 記錄訪談發現，用區塊編輯器或 Markdown 原始碼整理筆記。 |
| [**Agent**](../public/sample-wiki/tour/agent.png) | 從 Claude Code 或 OpenCode 執行 `/hub-push`，將設計提案送到 **Agent Documents**。 |
| [**Sync Folder**](../public/sample-wiki/tour/folder.png) | 匯入現有 Markdown 資料夾，訪談指南會出現在 **Synced folders**。在原始檔修改後，重新選取資料夾、預覽並套用更新。 |

## 功能一覽

| 功能 | 說明 |
| --- | --- |
| **個人工作空間** | My Space、Home、Inbox、個人筆記、草稿、收藏與最近閱讀；最近閱讀保留於裝置 |
| **Inbox** | 未讀更新與活動；視窗夠寬時，選取的討論會顯示在列表旁，可直接回覆、解決與隱藏 |
| **Markdown 編輯** | 渲染式編輯與 Markdown 原始碼模式、slash 插入、表格、toggle、callout、程式碼區塊、文件大綱與鍵盤快捷鍵 |
| **草稿與版本** | 帳號草稿自動保存、失敗時本機恢復副本、不可變版本歷史、版本比較與還原、過期編輯衝突檢查 |
| **匯入與同步** | Markdown folder 經 Preview → Apply 匯入；再次選取來源資料夾檢查後續變更；可排除路徑、查看來源健康與重新命名來源 |
| **文件整理** | 文件／資料夾樹、移動、更名、封存與還原；來源管理的內容在 Hub 內為唯讀 |
| **搜尋與檢索** | Workspace 搜尋，支援來源、路徑與日期篩選；`⌘K`／`Ctrl+K` 快速搜尋與最近文件；可儲存搜尋 |
| **知識連結** | `[[wikilink]]`、相對 `.md` 連結、Backlinks、Workspace／Local graph；在同名頁面中選取時，連到你選的那一頁 |
| **討論** | 擁有者在段落旁討論、分享頁留言、回覆、解決與隱藏、未讀通知與追蹤中的討論 |
| **分享** | My Space 匿名唯讀文件連結，可設期限與撤銷；只限指定已登入人員開啟的永久連結；收件者可將分享存到 Shares；擁有者可管理與隱藏留言 |
| **匯出** | 單篇 Markdown 下載、My Space ZIP 匯出，保留目錄與穩定 ID/path manifest |
| **Agent context** | Copy for Agent 與 Workspace 範圍的讀取／context API，沿用應用存取規則並包含討論 |
| **Team workspace** *（需開啟）* | Workspace 管理、membership、角色與能力、外部群組映射及 audit |

### 私人網址與分享網址

預設的個人模式用 `/` 開啟首頁、`/new` 建立筆記、`/d/<短碼>` 開啟文件。
**Copy private link** 適合自己收藏，開啟時仍會檢查文件權限。

要讓別人閱讀，請開啟 **Share link…**，選擇分享對象，按 **Create share link**，
再按 **Copy share link**。持有一般分享網址 `/s/<分享碼>` 的人都能閱讀，
直到連結過期或撤銷，請只傳給預定的讀者。指定收件人的網址以 `/open` 結尾，
開啟時會核對登入身分。資料夾或來源分享的 `?d=<短碼>` 只指定先開啟哪一篇，
讀者仍能瀏覽整個分享範圍。若只想分享一篇，請在該篇文章建立連結。

舊書籤和含 UUID 的舊分享網址仍可用。撤銷分享時，同一筆分享的新舊網址會一起失效，
其他獨立連結不受影響。啟用 Team 的站台會保留私人網址中的工作區 ID。

### 頁面連結

從編輯器的 `[[` 或 `@` 清單選取頁面時，會寫入 `[[頁面標題]]`。若 Workspace 中有其他
頁面同名（包括你正在寫的這一頁），則改寫入 `[[kh:doc:<document-id>|頁面標題]]`。
這個連結會開啟你選的那一頁，改名或移動後也一樣。只有 Knowledge Hub 讀得懂這種寫法；
匯出檔與其他 Markdown 工具會顯示原始文字。手動輸入的連結仍照一般的標題規則解析。

### 內容由誰管理？

- **Folder Sync（`SOURCE_MANAGED`）**：原始資料夾是內容來源。請在原始 Markdown 檔案修改，再重新產生 Preview 並 Apply。Hub 不直接編輯同步內容，也不會在背景自動監控你的本機資料夾。
- **Web Create／單篇 Upload（`HUB_MANAGED`）**：匯入或建立後由 Hub 管理，可在瀏覽器編輯，儲存時建立新 revision。

Preview 是固定的 staged snapshot。阻擋性診斷必須先處理；若來源版本已變更，Apply 會回傳衝突，需重新產生 Preview。

### 目前限制與未來方向

- 資產目前只儲存 metadata／reference，尚無附件 binary 儲存服務；本機圖片與附件不保證能在線上開啟。
- ZIP 匯出包含封存文件的最新已存版本，不包含草稿、版本歷史或附件 bytes；上限 64 MiB／9,999 份文件。
- 文件以封存／還原管理生命週期，沒有一般使用者的永久刪除流程。
- 搜尋目前以關鍵字為主。MCP server、semantic／hybrid retrieval 與進階 Agent memory 是未來方向，並非現有功能。
- 預設直接進入 My Space。設定 `KM_TEAM_WORKSPACES_ENABLED=true` 後才會顯示 Team 工作空間及工作空間切換器；正式部署仍須另行設定身分驗證。
- 討論寫入由 `KM_REVIEW_WRITES_ENABLED` 另外控制；關閉時仍可讀取既有討論及由擁有者管理留言。
- 隱藏討論不等同實際刪除已儲存的資料。

---

[← 入門指南](getting-started.zh-TW.md) · [文件](README.zh-TW.md) · [設定 →](configuration.zh-TW.md)
