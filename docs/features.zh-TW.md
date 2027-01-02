# 功能

[English](features.md) · [繁體中文](features.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md) / [文件](README.zh-TW.md)

| 知識來源 | 如何加入同一個研究專案 |
| --- | --- |
| [**Knowledge**](../public/sample-wiki/tour/editor.png) | 在 **Notes** 記錄訪談發現，用區塊編輯器或 Markdown 原始碼整理筆記。 |
| [**Agent**](../public/sample-wiki/tour/agent.png) | 在 Codex 輸入 `$hub-push`，或在 Claude Code 或 OpenCode 執行 `/hub-push`，將設計提案送到 **Agent Documents**。 |
| [**Sync Folder**](../public/sample-wiki/tour/folder.png) | 匯入現有 Markdown 資料夾，訪談指南會出現在 **Synced folders**。在原始檔修改後，重新選取資料夾、預覽並套用更新。 |

## 功能一覽

| 功能 | 說明 |
| --- | --- |
| **個人工作空間** | My Space、Home、Inbox、個人筆記、草稿、收藏與最近閱讀。閱讀紀錄保留在裝置上。電腦版視窗較矮時，首頁會將入門插圖移到說明旁。側欄或預覽讓首頁變窄時，則改用步驟清單。 |
| **Inbox** | 查看未讀動態，從書籤開啟時會沿用篩選條件。用 ↑、↓ 在討論之間移動。當列表旁有空間顯示內容時，移到討論就會開啟並標為已讀，可直接回覆、解決或隱藏 |
| **Markdown 編輯** | 渲染式編輯與 Markdown 原始碼模式、slash 插入、表格、toggle、callout、程式碼區塊、文件大綱與鍵盤快捷鍵 |
| **草稿與版本** | 帳號草稿自動保存、失敗時本機恢復副本、不可變版本歷史、版本比較與還原、過期編輯衝突檢查 |
| **匯入與同步** | Markdown folder 經 Preview → Apply 匯入；再次選取來源資料夾檢查後續變更；可排除路徑、查看來源健康與重新命名來源 |
| **文件整理** | 文件／資料夾樹、移動、更名、封存與還原；來源管理的內容在 Hub 內為唯讀 |
| **搜尋與檢索** | 依來源、路徑與日期篩選。依相關性排序時，完整標題最優先。搜尋 API 時，獨立的 API 會排在 Capital 這類部分符合的字詞之前。多詞搜尋的摘要會優先顯示完整詞組。按 `⌘K`／`Ctrl+K` 快速搜尋與查看最近文件。在電腦上，於搜尋結果或首頁的未封存文件按 `Alt+Enter`，可在列表旁閱讀，再按 `Esc` 返回。使用輸入法時，按 `Esc` 取消選字會保留預覽和側欄篩選。搜尋可連同篩選條件一起儲存、重新命名，或在刪除後按 **Undo** 復原 |
| **知識連結** | `[[wikilink]]`、相對 `.md` 連結、Backlinks、Workspace／Local graph；在同名頁面中選取時，連到你選的那一頁 |
| **討論** | 擁有者在段落旁討論、分享頁留言、回覆、解決與隱藏、未讀通知與追蹤中的討論 |
| **分享** | My Space 匿名唯讀文件連結，可設期限與撤銷；只限指定已登入人員開啟的永久連結；收件者可將分享存到 Shares；擁有者可管理與隱藏留言 |
| **匯出** | 可下載單篇 Markdown，或將 My Space 匯出為 ZIP，保留目錄與穩定的 ID 和路徑對照表。停用 JavaScript 時，文件頁提供最新版 Markdown 下載，即使開啟的是舊版本連結。 |
| **Agent context** | Copy for Agent 包含討論內容。在 **Find documents** 按 ↓ 進入列表，用空白鍵勾選文件、`Alt+Enter` 預覽。按 **View selected** 可跳到已選文件，即使篩選後看不到該文件也能查看。複製前可先檢查 Markdown。Workspace 範圍的讀取／context API 沿用應用程式的存取規則 |

開啟系統高對比模式後，勾號代表已選取的項目。實線框標示鍵盤焦點，虛線框標示正在側邊預覽的文件。

### 建立與閱讀文件

選 **Create document** 會直接建立文件。用手機繼續編輯尚未建立文件的草稿時，[儲存位置會出現在操作列上方](images/2027-01-02-document-navigation/compose-390-after.png)。長標題會自動換行，按 Enter 即可移到內文。[畫面較窄時](images/2027-01-02-document-navigation/compose-320-after.png)，建立按鈕會簡寫為 **Create**。

[文件樹](images/2027-01-02-document-navigation/reader-favorite-after.png)會標示目前位置，收藏清單則用粗體和星號指出目前的文件。要更新同步的文件，請先編輯原始檔案，再開啟 [**Read only**](images/2027-01-02-document-navigation/reader-update-after.png)。如果有 **update from folder** 連結，請點選該連結，再依畫面指示更新。

### 切換 Markdown 原始碼

在[編輯工具列](images/2027-01-02-markdown-switch/editor.png)點選 **Markdown source**，或按 `Ctrl+/`（Mac 上按 `⌘/`）。手機捲到看不見標題時，仍可從頂部的 **⋯ → Markdown source** 切換。

切換時，編輯器會讓游標留在畫面內。如果已捲到看不見游標的地方，切換後會保留畫面中央附近的段落。原始碼模式下仍會[顯示留言數](images/2027-01-02-markdown-switch/source-after.png)，切回一般編輯模式即可閱讀及回覆留言。

### 右鍵選單

在[搜尋結果](images/2027-01-01-contextual-actions/search-after.png)、**Insights** 的文章、反向連結或 **Graph** 中的文件上按右鍵，可以預覽文件、在新分頁開啟、複製私人連結或切換收藏狀態。已封存的搜尋結果只提供在新分頁開啟和複製連結。也可以點 **⋯**，或將鍵盤焦點移到該項目後按 `Shift+F10`。按 `Esc` 關閉選單。

- 在編輯器裡，對區塊把手、表格列把手或欄把手按右鍵。選取多個區塊後，在選取範圍內的把手開啟選單，操作會套用到所有選取的區塊。
- 在來源列、**My shares** 的分享連結狀態、留言或回覆的作者與時間上按右鍵。可用操作會依權限及項目目前的狀態調整。
- 正文、行內連結、圖片與輸入欄保留瀏覽器的右鍵選單。

### 在筆記插入圖片

把圖片拖進編輯器，指示線會標出插入位置。放開後，圖片會自動上傳並插入內文。也可以把游標移到段落，貼上截圖，或從 **⋯（Document actions）** 選 **Insert image**。專注模式下，直接按工具列的圖片按鈕。

將滑鼠移到圖片上，或在手機上輕點圖片，拖曳[左右任一側的把手](images/2027-01-01-image-layout/grips-zh.png)即可等比例縮放。放開後自動儲存，拖曳中按 Esc 可取消，完成後可用 Ctrl+Z（Mac 用 ⌘Z）復原。

從 [**⋯（Image actions）→ Size and alignment**](images/2027-01-01-image-layout/panel-zh.png) 開啟預覽，用滑桿或預設值將寬度調整為內文可用空間的 25% 到 100%。選擇靠左（Left）、置中（Center）或靠右（Right），再按 **Apply** 套用。**Auto** 會保留對齊方式，並在欄寬內恢復原圖寬度。使用鍵盤時，選取圖片後依序按 Tab、Enter 即可開啟選單。

同一個選單也能替換圖片、編輯替代文字或從筆記移除圖片。同一張圖片在文中出現多次時，只會改動這一處。縮放會保留原檔與網址。在 Markdown 模式下，請讓排版註解緊接在圖片後面，例如 `![示意圖](/api/assets/<id>)<!-- kh-image width=50% align=center -->`。

支援靜態 PNG、JPEG、WebP，每張上限 4 MiB、2,400 萬像素。伺服器會校正方向、移除中繼資料，長邊超過 2,560 像素時等比例縮小，再轉成 WebP 存入 MariaDB，無須另開物件儲存服務。

在 Markdown 模式下，可修改 `![示意圖](/api/assets/<id>)` 中括號內的圖片說明。尚未存入文件的圖片只有上傳者能讀取。分享頁只會顯示指定文件目前版本引用的圖片，每次讀取都會檢查分享對象、有效期限與撤銷狀態。

Markdown 與 ZIP 匯出會保留圖片連結，瀏覽圖片仍需存取原本站台的權限。備份資料庫時請包含圖片資料表。從內文移除連結或捨棄草稿後，系統不會自動回收圖片空間。

### 私人網址與分享網址

預設的個人模式用 `/` 開啟首頁、`/new` 建立筆記、`/d/<短碼>` 開啟文件。
**Copy private link** 適合自己收藏，開啟時仍會檢查文件權限。

要讓別人閱讀，請開啟 **Share link…**，選擇分享對象，按 **Create share link**，
再按 **Copy share link**。持有一般分享網址 `/s/<分享碼>` 的人都能閱讀，
直到連結過期或撤銷，請只傳給預定的讀者。指定收件人的網址以 `/open` 結尾，
開啟時會核對登入身分。資料夾或來源分享的 `?d=<短碼>` 只指定先開啟哪一篇，
讀者仍能瀏覽整個分享範圍。若只想分享一篇，請在該篇文章建立連結。

舊書籤和含 UUID 的舊分享網址仍可用。撤銷分享時，同一筆分享的新舊網址會一起失效，
其他獨立連結不受影響。私人網址會依登入者的 My Space 解析。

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

- Folder Sync 只保留本機圖片與附件的參照。若要上傳圖片，請在 Hub 管理的筆記中選 **Insert image**。
- ZIP 匯出包含封存文件的最新已存版本，不包含草稿、版本歷史或附件 bytes；上限 64 MiB／9,999 份文件。
- 文件以封存／還原管理生命週期，沒有一般使用者的永久刪除流程。
- 搜尋目前以關鍵字為主。MCP server、semantic／hybrid retrieval 與進階 Agent memory 是未來方向，並非現有功能。
- 每個帳號只有一個 My Space。分享連結只開放分享範圍內的內容。
- 討論寫入由 `KM_REVIEW_WRITES_ENABLED` 另外控制；關閉時仍可讀取既有討論及由擁有者管理留言。
- 隱藏討論不等同實際刪除已儲存的資料。

---

[← 入門指南](getting-started.zh-TW.md) · [文件](README.zh-TW.md) · [設定 →](configuration.zh-TW.md)
