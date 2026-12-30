# 任務匯出設定

在 Codex 輸入 `$hub-export`，或在 Claude Code、OpenCode 輸入 `/hub-export`，就能將已完成的任務存到 Knowledge Hub。
每台機器透過一個 binding 連到你自己的 My Space，讓代理儲存任務結果、讀取使用中的文件與任務結果。
代理只能在「Agent Documents」來源建立與更新文件。每次操作都由你主動呼叫技能。

[English](task-export-setup.md) · [繁體中文](task-export-setup.zh-TW.md) · [文件](README.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md)

## 升級須知

自架站台請先備份資料庫並套用[遷移 041](operations/task-search-rollout.zh-TW.md)，再使用 Codex 匯出任務。遷移會讓任務搜尋接受 `codex`，原有任務與綁定都會保留。

已有綁定時，從升級後的 Hub 重新安裝 CLI。執行 `knowledge-hub install-agent --codex` 更新 Codex，或用 `knowledge-hub install-agent` 更新全部用戶端，再開啟新的工作階段。原有綁定與 token 可以繼續使用。舊版伺服器只會回傳一份文件，CLI 會捨棄這種不完整的批次回應。

### 先前版本的文件權限變更

要取得文件指令，請分兩步升級：先重新安裝 CLI（用 Agents 頁顯示的 tarball 網址執行 `npm install -g`），再執行一次 `knowledge-hub install-agent`，安裝 `/hub-push`、`/hub-feedback` 與 `/hub-revise`。tarball 沒有複製 Skill 的 hook，少了第二步，指令在終端機可用，但這些 Skill 不會出現。既有的 token 已經具備這項有限的寫入權限，不需任何動作。

批次讀取沿用原有權限。首次開放讀取時的升級說明仍然適用。

> 從這個版本起，匯出用的 token 也能讀取你的 My Space，包含其中所有使用中的文件與任務結果。先前發出的 token 不需任何動作就會取得這項能力。如果某把 token 可能已經外洩，請到 Agents 頁輪替它。若要完全停止某把 token 的讀取，請到 Agents 頁撤銷它；撤銷也會一併停止匯出。

## 1. 建立 binding

在 Knowledge Hub 開啟 My Space 側欄的 **Agents**，替 binding 取個標籤（例如所在的機器），
然後建立。頁面只會顯示一次這個 binding 專用的設定指令，指令裡包含它的密鑰。請立刻用 **Copy setup line** 按鈕複製，之後不會再顯示。
如果弄丟了，請在 Agents 頁使用 **Rotate token** 取得新的一行。

頁面上的密鑰會遮蔽顯示（`khx_••••••••` 加上最後四個字元），截圖或分享螢幕時不會帶出密鑰；複製按鈕仍會複製完整、可用的一行。
按 **Show token** 可看到完整密鑰，再按一次就重新遮蔽。
請勿手動複製遮蔽後的文字：`knowledge-hub configure` 會拒絕含有 `•` 的密鑰（結束碼 2），並提示改用 **Copy setup line** 或 **Show token**。

## 2. 每台機器執行一次設定指令

需要 Node.js 20.19 以上。執行頁面顯示的那一行：

```bash
npm install -g https://km.example.com/cli/knowledge-hub.tgz && knowledge-hub install-agent && knowledge-hub configure --hub-url https://km.example.com --binding-id <binding-id> --token <secret>
```

- `npm install -g` 安裝 Hub 自己提供的 `knowledge-hub` 指令，版本一定和伺服器一致。
- `install-agent` 預設為三種工具安裝六個技能。只用 Codex 時，可以執行 `knowledge-hub install-agent --codex`。也可以指定 `--claude`、`--opencode` 或合併使用這些選項。更新時會保留你編輯過的檔案，確認要取代後才加 `--force`。
  - Codex 從 `~/.agents/skills/hub-export/SKILL.md` 等目錄載入技能。安裝器會寫入 `agents/openai.yaml`，設定為只在明確呼叫時使用。開啟新的工作階段，輸入 `$hub-search` 或 `$hub-read`。本指南的六個 `/hub-…` 指令在 Codex 都改以 `$` 開頭，終端機指令相同。
  - Claude Code 使用 `~/.claude/skills/hub-export/SKILL.md` 等檔案。OpenCode 的 `~/.config/opencode/commands/hub-export.md` 等指令會讀取這些檔案，所以只指定 `--opencode` 時仍會安裝共用的技能。
- `configure` 把 Hub URL、binding 與密鑰存在你的使用者設定目錄，只有你能讀取。它不會印出密鑰，也不會把密鑰寫進專案。不加 `--token` 時，會改在隱藏輸入提示詢問密鑰。

**請把這行指令當成密鑰。** 它帶著密鑰，所以會留在你的 shell history；執行期間，共用機器上的其他使用者也看得到它出現在行程清單。
只在你自己的機器上執行；如果這行指令曾顯示或貼到其他地方，請到 Agents 頁輪替密鑰，舊指令就會立刻失效。

若不想讓密鑰留在 shell history，請展開指令下方的 **Keep the token out of shell history**：它提供不含 `--token` 的同一行，以及單獨的 token。
`configure` 會改在隱藏輸入提示詢問 token，貼在那裡即可。

這樣就完成了：這台機器上的每個專案與 worktree 都能匯出，不必逐一設定專案。

- **另一台機器：** 在 Agents 頁替它另建一個 binding，並在那台機器執行它的設定指令。
  不要為此輪替這個 binding 的密鑰：輪替會讓仍使用舊密鑰的機器停止運作。兩台機器都會匯出到同一個 My Space。
- **同一台機器上的第二個 binding：** 在 `configure` 與每次 `export` 加上 `--profile <name>`。
- **輪替密鑰：** 在 Agents 頁輪替，頁面會顯示新的設定指令，執行它就會取代已存的密鑰。
  （也可以執行 `knowledge-hub configure --rotate <binding-id>`，在提示貼上該指令中 `--token` 後面的值。）

Agent 用路徑寫的 Wiki 引用，只要 My Space 裡恰好有一個已同步資料夾有該路徑，就會連到那一頁。

## 3. 匯出任務

完成任務後，在 Codex 輸入 `$hub-export`，在 Claude Code 或 OpenCode 輸入 `/hub-export`。Agent 會寫一段任務的簡短描述，pipe 給
`knowledge-hub export --new`，並回報 URL 與 Task ID。之後要更新這筆匯出，請 Agent
更新即可；它會執行 `knowledge-hub export --task <task-id>`。

Agent 寫出的內容長這樣，完成時間由指令補上：

<!-- example-content -->
```json
{
  "agent": "claude-code",
  "status": "completed",
  "title": "修正登入重新導向迴圈",
  "summary": "Session cookie 過期時，登入頁不再導向自己。",
  "verification": { "status": "passed", "checks": ["npm test -- auth: 12 passed"] },
  "references": [
    { "type": "WIKI", "path": "architecture/auth.md" },
    { "type": "CODE_FILE", "path": "src/auth/redirect.ts" }
  ]
}
```

## 4. 搜尋與讀取 My Space

同一把 token 也能讀取你的 My Space，包含其中所有使用中的文件與任務結果。當你要求時，
Agent 會用 `/hub-search` 與 `/hub-read`（Codex 用 `$hub-search` 與 `$hub-read`）。
這兩個指令只能讀取。寫入文件見下一節。

以下每個指令也可以不經過 Agent，由你自己在終端機執行。Agents 頁的 Skills 清單切到 **Terminal**
會列出每個 skill 對應的指令，`knowledge-hub --help` 則列出全部指令與旗標。

- `knowledge-hub search <words>` 搜尋使用中的文件。加上 `--tasks` 則改為搜尋你的任務結果。
  每筆結果會印出 ID、路徑（沒有路徑時為 `-`）、標題，以及縮排的摘要；`No results.`
  是正常結果，結束碼仍是 0。文件和任務都會先依標題的相關性排序，再取前 20 筆。
  例如搜尋 `API` 時，`Public API` 會排在 `Capital budget` 前面。Tasks 頁仍依完成時間排序。
- `knowledge-hub read <path-or-id>` 以來源路徑或文件 ID 印出一篇文件目前的 Markdown。
  `knowledge-hub read --task <task-result-id>` 則以 JSON 印出一筆任務結果。
- `knowledge-hub read --batch <path-or-id> <path-or-id> ...` 只發送一次請求，
  按指定順序讀取 2 至 20 份不同的文件。可混用路徑和 ID，輸出的 Markdown 不含討論。
  只要有文件找不到、路徑有多個符合項目、重複指定同一份文件，或整批超過 256 KiB，
  就不會輸出任何內容。路徑過長時可改用 ID。路徑以連字號開頭時，在所有旗標後加上 `--`。
- `knowledge-hub status` 只檢查本機設定，過程中不會連線或印出密鑰。
  結束碼 0 表示 binding 與它的 token 都存在。

若要讓程式解析，可在 `search`、`read`、`feedback`、`doc list` 或 `status` 加上 `--json`。
結束碼為 0 時，標準輸出只有一個 JSON 物件。失敗時標準輸出為空，錯誤訊息會寫到 stderr。
請先確認結束碼再解析。

- 搜尋回傳 `kind`（`documents` 或 `tasks`）、`hits` 與 `hasMore`。
  每筆結果有 `id`、`path`（可為 null）、`title` 與 `snippet`。`hits` 是空陣列也算成功。
  若 `hasMore` 為 true，請縮小搜尋範圍。
- 讀取文件回傳 `markdown` 與 `documentId`，批次時則用依序排列的 `documentIds` 陣列。
  任務結果保留 `taskResultId`、`revisionNo`、`content` 與 `references`。
- 討論及文件清單即使沒有結果，仍會回傳 `threads` 與 `documents` 陣列。
  本機狀態回傳 `configured`、`bindingId` 與 `hubUrl`。

```bash
knowledge-hub search "login redirect" --json
knowledge-hub read architecture/auth.md
knowledge-hub read --batch architecture/auth.md 'guides/Sign in.md'
knowledge-hub status
```

要使用這台機器上的另一個 binding，請加上 `--profile <name>`。遇到無法辨識的旗標時，指令會以結束碼 2 停止。
若搜尋內容本身是旗標，請放在 `--` 後面，例如 `knowledge-hub search --json -- --retry`。

搜尋或讀取沒有成功時，結束碼的意義和匯出相同：

| 結束碼 | 意義 | 該做什麼 |
|---|---|---|
| 0 | 完成；搜尋沒有結果也會明說 | 不用做任何事 |
| 2 | 本機用法錯誤，或這台機器尚未設定 | 修正指令，或執行它印出的 `configure` 指令 |
| 3 | 沒有可信的回應（網路、逾時、轉址、伺服器錯誤、任務搜尋未啟用） | 稍後再要求同樣的搜尋或讀取 |
| 4 | 需要你的動作（token 被拒、路徑對到多篇文件、內容過大、找不到） | 照印出的下一步做 |

## 5. 文件

在 Codex 請使用 `$hub-push`、`$hub-feedback` 和 `$hub-revise`。以下範例使用 Claude Code、OpenCode 的斜線指令。

文件在這裡指你放在專案裡的一個 Markdown 檔，例如 RFC、提案、設計文件或 runbook。`/hub-push docs/rfc-login.md` 把它存成 My Space「Agent Documents」來源中的一篇文件（第一次使用時由 Hub 建立該來源），`/hub-feedback` 讀取審閱者對它的留言，再次 `/hub-push` 同一個檔案則儲存你的修改。兩者都只在你輸入時執行。token 只能在「Agent Documents」建立與更新文件，其他地方都不行；其他文件對它一律唯讀。

輸入 `/hub-revise docs/rfc-login.md <documentId>`，讓 Agent 依未結案的留言修訂本機檔案。看過差異與待確認的討論後，再用 `/hub-push` 上傳。

**範例：在虛構提案（`docs/rfc-login.md`）執行一次 `/hub-revise`**

1. **審閱前的本機 Markdown 節錄：**

<!-- example-content -->
```markdown
## Session timeout
Sessions expire after 8 hours of inactivity and return the user to `/login`.
```

2. **審閱者在 Knowledge Hub 留下的未解決問題：**
   > 「如果草稿有尚未儲存的編輯時 session 過期，會發生什麼事？請說明表單內容是否會保留。」

3. **執行 `/hub-revise docs/rfc-login.md doc-example-001` 後的本機 diff：**

<!-- example-content -->
```diff
 ## Session timeout
-Sessions expire after 8 hours of inactivity and return the user to `/login`.
+Sessions expire after 8 hours of inactivity and return the user to `/login`, preserving unsaved form input in local storage until sign-in completes.
```

4. **推送前先檢視修改：** `/hub-revise` 只會修改本機檔案、回報每個討論串已套用或暫緩，並維持 Hub 上的討論串開啟。請先檢視前後差異（看 Agent 顯示的 diff 摘要或執行 `git diff docs/rfc-login.md`），確認無誤後再明確輸入 `/hub-push docs/rfc-login.md`，才會把新 revision 存回 Hub。

- `knowledge-hub doc new --file <path> [--title <title>] [--agent <name>]` 上傳新文件，並印出 URL、文件 ID 與 revision ID。Agent 會用自己的名稱（`claude-code`、`opencode`、`codex` 或其他）作為 `--agent`。
- `knowledge-hub doc update --file <path>` 為先前上傳過的文件儲存新 revision。指令會依檔案與 binding 記下文件與最後看到的 revision，並以它作為 base。若 Hub 之後已有更新，這次更新會被拒絕（`REVISION_CONFLICT`，結束碼 4），而不是覆寫：用 `knowledge-hub doc pull <id> --out <拉取副本>` 取得最新 revision，把它整合進你的檔案，再以該次 pull 印出的 revisionId 作為 `--base` 重新執行 `doc update`。
- **檔案沒有紀錄時**（換了新機器、紀錄遺失）：`doc update` 會說明並且不寫入任何東西。用 `knowledge-hub doc list` 依標題找到文件（超過 100 份時改從文件網址取得 ID），`doc pull` 成一份拉取副本，把 Hub 上的版本（包含標題與 frontmatter）整合進你的檔案，再執行 `knowledge-hub doc attach --doc <id> --base <revisionId> --file <你的檔案>`。拉取副本請放在 git 會忽略的暫存目錄（目錄裡放一個內容為 `*` 的 `.gitignore`），不要提交、上傳或 attach 它，用完就刪除。attach 不會寫入 Hub，只是記錄這個檔案。只有在檔案原本記到錯的文件時才加 `--replace`。base 絕不能取自 `doc list`、`feedback` 或 `read`。
- **標題重複：** `doc new` 會拒絕「Agent Documents」已有的標題（`DUPLICATE_TITLE`，結束碼 4）並列出候選。若其中一篇就是這份文件，照上面的方式 attach；若是另一份文件，加 `--new-document` 重新執行。這項檢查只比對標題，所以在 Hub 改過名的文件不會被找到。若 `doc new` 沒有得到回應（結束碼 3），它可能已經存進去了：不加 `--new-document` 再執行一次，已存進去的會以 `DUPLICATE_TITLE` 回應並指出它。
- `knowledge-hub feedback <documentId> [--all]` 印出文件上可見的討論：預設是未解決的討論串，加 `--all` 則包含已解決的。被隱藏與已撤回的留言不會出現。只有標題時，用 `doc list` 找出 ID。它只列出最近更新的 100 份；若顯示 `"hasMore": true`，舊文件可能同名，請改從文件網址取得 ID。
- 每個指令都能加 `--profile <name>`，和其他指令相同；名稱不是單純的 slug 時改用 `--profile-b64 <encoded>`。Skill 只有在你於要求中指定 profile 時才使用第二個 binding，否則使用預設的那一個。

**Skill 的使用流程。** Agents 頁面也用同樣的方式分組：

```mermaid
flowchart LR
  subgraph lookup ["查找"]
    S["/hub-search"] ~~~ R["/hub-read"]
  end
  subgraph save ["儲存任務"]
    E["/hub-export"]
  end
  subgraph cycle ["文件循環"]
    P["/hub-push"] --> H["在 Hub 分享（你）"] --> F["/hub-feedback"] --> V["/hub-revise"] --> P
  end
```

**誰能編輯。** 分享連結的收件者討論，只有擁有者能編輯。分享文件仍是在 Hub 裡由你手動完成：你為想要的對象建立分享，他們針對段落留言，你再請 Agent 讀取回饋並更新檔案。token 不能分享、不能留言，也不能改變「Agent Documents」以外的任何文件。新的 revision 不會通知審閱者，請自行告知。

**審閱者留言需要 Hub 開啟審閱寫入：** 在伺服器設定 `KM_REVIEW_WRITES_ENABLED=true`。未開啟時，收件者可以讀取分享但不能留言，`/hub-feedback` 只會找到既有的討論。上傳與更新文件不受影響。

如果「Agent Documents」已被封存，寫入會被拒絕（結束碼 4）；請在 Knowledge Hub 還原該來源後再執行一次。

## 匯出沒有成功時

每次匯出在送出前都會先存在本機，指令也會印出下一步。結束碼代表下一步的種類：

| 結束碼 | 意義 | 該做什麼 |
|---|---|---|
| 0 | 已存進 Knowledge Hub | 不用做任何事 |
| 2 | 在本機被拒絕，沒有送出任何東西 | 修正內容，或先重試列出的匯出 |
| 3 | 沒有可信的回應（網路、逾時、伺服器錯誤） | 稍後執行 `knowledge-hub export --retry <task-id>` |
| 4 | 需要你的動作（密鑰已輪替、任務已封存、revision 被拒） | 照印出的下一步做 |

- 沒有得到回應的匯出**可能已經存進去了**。用 `knowledge-hub export --retry <task-id>`
  重試：Hub 能辨識完全相同的重送，所以重試不會產生第二份。
- 只要有較早的匯出尚未確認，`--new` 就會被拒並列出它。請先重試它。
- `knowledge-hub export --discard <task-id>` 只在本機放棄一筆未確認的匯出，不會從
  Knowledge Hub 刪除任何東西；如果它可能已經存進去，請優先用 `--retry`。

## Knowledge Hub 的回應

`POST /api/task-results/ingest` 只接受放在專用 header 的匯出密鑰；瀏覽器 session 或
`Authorization` header 在這裡一律不被接受。

| HTTP | 意義 | CLI 結束碼 |
|---|---|---|
| 201 / 200 | 新 revision 已儲存／完全相同的重送 | 0 |
| 401 | 密鑰不明、已輪替或已撤銷 | 4（`configure --rotate`，或 `--discard`） |
| 403 | binding 所屬的 My Space 已不接受寫入 | 4 |
| 409 | `TASK_ARCHIVED`（先還原再 `--retry`）、`REVISION_CONFLICT`、`REVISION_OUT_OF_ORDER` | 4 |
| 413 / 422 | 超過 64 KiB／不符內容契約 | 4 |
| 5xx、逾時 | 沒有可信的回應 | 3（`--retry`） |
