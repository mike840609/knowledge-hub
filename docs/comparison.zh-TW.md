# 如何選擇知識管理工具

[English](comparison.md) · [文件](README.zh-TW.md)

先想想，**下次要在哪裡編輯？** 習慣在本機寫作，可以繼續維護原始檔，定期把快照同步到 Knowledge Hub。需要瀏覽器編輯與版本紀錄，可以建立或逐篇上傳筆記。也可以讓 Agent 把提案送進 **Agent Documents** 供人審閱。

## 工作方式比較

表中的連結指向各專案的說明。不同版本、部署方式與匯出格式會影響結果，建議先拿幾篇實際文件測試。

| 工具 | 資料存放與部署 | Markdown 與其他來源 | Agent 與協作 |
| --- | --- | --- | --- |
| [Knowledge Hub](deployment.zh-TW.md) | 自架網頁服務，使用 MariaDB | 網頁筆記、Agent 文件與手動更新的 Markdown 資料夾。可下載 Markdown 或匯出 My Space ZIP。 | Codex、Claude Code、OpenCode 工作流，支援段落討論與回覆。[存取範圍與限制](task-export-setup.zh-TW.md) |
| [Notion](https://www.notion.com/help/export-your-content) | 雲端工作區 | 頁面與資料庫，可匯出 Markdown 和 CSV 快照。 | [Notion MCP](https://developers.notion.com/docs/mcp)、共同編輯與留言。 |
| [Obsidian](https://help.obsidian.md/) | 本機知識庫 | 直接編輯 Markdown 檔案，外掛可能使用專屬語法。 | 本機工具能讀寫檔案，分享方式取決於同步或發布設定。 |
| [Outline](https://github.com/outline/outline) | 雲端或[自架](https://docs.getoutline.com/s/hosting/)團隊 Wiki | 以集合管理文件，支援 Markdown 匯入與匯出。 | 團隊共編與留言，可查看 [API](https://www.getoutline.com/developers) 評估整合方式。 |
| [AppFlowy](https://github.com/AppFlowy-IO/AppFlowy) | 本機應用程式，可搭配雲端或自架協作服務 | 文件與資料庫，需分別測試文件和資料庫檢視的匯出結果。 | 內建 AI 功能與協作工作區。 |
| [AFFiNE](https://github.com/toeverything/AFFiNE) | 本機優先、雲端或自架 | 文件與白板，匯出文字時建議另存白板。 | AI 輔助，支援文件與畫布即時協作。 |

若日常工作仰賴即時共編、關聯式資料庫、離線編輯或白板，建議優先測試這些需求。Knowledge Hub 著重 Markdown、連結與審閱，採用關鍵字搜尋。Markdown 無法直接帶入本機附件內容、外掛功能與原系統權限。

## 選一種情境試用

- **個人知識庫** — 建立兩篇筆記，用 `[[標題]]` 連結，再查看反向連結或單篇關聯圖。
- **工程提案** — 在 Codex 使用 `$hub-push`，或在 Claude Code、OpenCode 使用 `/hub-push` [送出草稿](task-export-setup.zh-TW.md)。針對段落討論，再將意見帶回 Agent。
- **共享手冊** — 每人有自己的 My Space。在[逐一驗證身分的部署](deployment.zh-TW.md)上，擁有者可指定讀者，或允許任何持有連結的人閱讀。請選好分享範圍。可分享單篇筆記、資料夾或來源，資料夾分享連結即使指定某篇筆記，仍可讀取整個分享資料夾。舊 Team 工作區已無法存取。單人 Compose 輸入不同名稱仍共用同一身分，請只限本人使用。
- **專案決策紀錄** — 在網頁筆記寫下背景、選項與決策，連結相關提案。決策改變時可比較已儲存的版本。
- **本機 Markdown 文件** — 先用[範例知識庫](getting-started.zh-TW.md)體驗流程，再預覽自己的資料夾副本。在本機修改一個檔案後，重新預覽並套用。

## 搬移筆記

從 [Markdown 資料夾](migration/from-markdown.zh-TW.md)、[Obsidian](migration/from-obsidian.zh-TW.md)、[Notion](migration/from-notion.zh-TW.md) 或[其他 Wiki](migration/from-existing-wiki.zh-TW.md) 開始。保留原始備份，確認連結、圖片、權限與第二次同步結果。另見[功能與匯出限制](features.zh-TW.md)。
