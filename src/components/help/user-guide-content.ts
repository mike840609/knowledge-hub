import type {GuideContent,GuideLocale,GuideSection} from "@/components/imports/import-guide-content";

export type UserGuideAction = {target:"sample"|"sources"|"identity"|"inbox"|"tasks"|"taskSetup";label:string};
type GuideDetail = {title:string;items:string[];links?:UserGuideAction[]};
type UserGuideSection = GuideSection & {details:GuideDetail[];links:UserGuideAction[]};
type UserGuideContent = Omit<GuideContent,"sections"> & {sections:UserGuideSection[]};

function section(id:string,title:string,items:string[],details:GuideDetail[]=[],links:UserGuideAction[]=[]):UserGuideSection {
  return {id,title,body:[{kind:"ul",items}],details,links};
}

export function userGuideContent(locale:GuideLocale,options:{taskSearch?:boolean}={}):UserGuideContent {
  const taskSearch=options.taskSearch===true;
  if(locale==="zh-TW")return {
    title:"使用者操作手冊",
    intro:"My Space 個人工作區的日常操作。先看示意圖與實際畫面，再依需要展開細節；按鈕名稱與英文介面一致。",
    sections:[
      section("quick-start","五分鐘開始使用",[
        "從側欄開啟 Knowledge → Sources，再選 Import folder，依上圖完成匯入。每次都選完整根目錄。",
        "預覽時展開更新項目查看差異；先解決阻擋問題，再 Apply。大量封存時先確認是否選錯目錄。",
        "成功後從結果頁開啟文章。沒有自己的資料夾？先試 Try with a sample wiki。",
      ],[{title:"預覽檢查與大量封存確認",items:[
        "掃描與上傳完成後，Import preview 會列出新增、更新、移動與封存。警告需檢查，阻擋問題必須先解決。",
        "大量封存可能要求輸入來源名稱。來源名稱只是顯示名稱，不能用來確認本機資料夾身分。範例 wiki 可在匯入頁選擇語言。",
        "只有 Apply 成功才會套用變更；取消預覽不會套用。結果頁也提供瀏覽來源的入口。",
        "選資料夾後，瀏覽器會讀取並上傳 Markdown 來產生預覽；預覽會過期，Apply 前不會成為文章。本機刪除的檔案在 Apply 後封存，不會永久刪除。",
      ]}],[{target:"sample",label:"試用範例 wiki"}]),
      section("sync","日常同步：檢查、預覽、套用",[
        "在本機修改同步文件，再到 Sources 點該來源最前面的同步圖示（Check for changes）。",
        "預覽差異與封存項目。大量文章消失時，先確認根目錄與排除規則。",
        "Apply 成功後查看結果；來源的同步歷史可回看批次變更。",
      ],[
        {title:"重新選資料夾、授權與取消同步",items:[
          "最前面是資料夾圖示（Update from folder）時，點它進入原有來源的更新頁並選 Choose folder，不必建立新來源。",
          "快速檢查依賴瀏覽器記住的資料夾與讀取授權。換裝置、換瀏覽器、清除網站資料或授權失效時，需重選完整根目錄；已套用文章仍保存在帳號。",
          "Cancel checking／Cancel import 可停止本次檢查或上傳，不會撤銷先前成功的同步。",
          "Folder Sync 文件以本機為準；網站建立的個人筆記則在網站編輯。",
        ]},
        {title:"排除路徑與檔案改名",links:[{target:"sources",label:"選擇來源以設定排除路徑"},{target:"identity",label:"查看 knowledge_id 設定與改名範例"}],items:[
          "Excluded paths 使用相對路徑，每行一個，最多 50 個，不支援萬用字元。隱藏檔案、隱藏資料夾與 node_modules 會被略過。",
          "規則在 Apply 成功後保存到來源，跨裝置沿用；已匯入文件被排除後會在套用時封存。",
          "同時改名與修改內容前，先讀匯入指南的 knowledge_id 說明。沒有穩定識別時，可能建立新文章並封存舊文章；收藏、歷史與分享仍留在舊文章。",
        ]},
      ],[{target:"sources",label:"開啟 Sources，選擇要更新的來源"}]),
      section("troubleshooting","遇到問題時",[
        "先依上圖處理授權、預覽或封存問題；其他情況可展開下方說明。",
        "無法確認 Apply 結果時，先查同步歷史；若提供重試，重試同一預覽。只有明確顯示 Nothing was changed 才能認定未套用。",
      ],[
        {title:"Apply 停用、檢查失敗或預覽過期",items:[
          "Apply 停用：依提示檢查 blockers、預覽過期、來源版本變更、工作區唯讀或大量封存確認未完成。",
          "檢查或上傳失敗：查看訊息，使用 Retry 或重新選資料夾。成功 Apply 前不會改變來源內容。",
          "預覽過期時選 Refresh preview；來源被其他同步更新時重新建立預覽。兩者都需重新檢查差異，不能沿用舊確認。",
          "瀏覽器對記住資料夾的支援不同；授權失效請在原有來源重選完整根目錄，不要重複匯入。",
        ]},
        {title:"文章找不到、連結或圖片無法開啟",items:[
          "先確認搜尋來源、原始路徑與封存項目。封存不會刪除本機檔案。",
          "同步文章：修正本機文件或排除規則，再檢查並 Apply。個人筆記：從封存檢視還原。",
          "Folder Sync 只保留本機圖片與附件的參照。若連結無法開啟，請查看來源頁面的 Source health、匯入警告與相對路徑。",
        ]},
        {title:"Insights 無法載入",items:[
          "選 Try again 或 Refresh。仍可從 Home、Knowledge 與 Sources 閱讀與操作；統計載入失敗不代表文章遺失。",
        ]},
      ]),
      section("reading","閱讀、搜尋與整理",[
        "用 Search 找文章；同名時對照來源與原始路徑。Graph 可探索文章連結。",
        "在文件列的 ⋯ 選單選 Add to favorites 收藏（Home 列表也可點星號）；回 Home 的 Drafts 繼續寫作、Recent 繼續閱讀。",
        "選 Create document 建立個人文件；在 Hub 資料夾的文件中從快速搜尋建立時，新文件會放在同一個資料夾。從文章選單使用封存、還原與歷史版本；封存的文件仍可用原本的網址開啟，標題上方有 Restore。",
      ],[{title:"接續工作與快捷操作",items:[
        "將圖片拖進內文，在指示線的位置放開即可插入。也可以貼上截圖，或從 ⋯（Document actions）選 Insert image。專注模式下，直接按工具列的圖片按鈕。",
        "支援靜態 PNG、JPEG、WebP 與 HEIC，太大的圖片會先自動縮小再上傳。在手機或平板上，選 Take photo 可以直接拍照。某張圖片上傳失敗時，其他圖片照常上傳，按卡片上的 Retry 再試一次即可。",
        "在 Markdown 模式修改 ![圖片說明] 的文字。分享頁會顯示目前版本的圖片。",
        "要並排圖片，從圖片的 ⋯（Image actions）選 Put beside previous image 或 Put beside next image，最多三張排成一列。Move left、Move right 調整順序，Take out of row 將圖片移出。欄位較窄或使用手機時，圖片會自動改為上下排列。",
        "閱讀時按一下圖片可放大，再用左右方向鍵或 Previous、Next 切換同一篇文章的圖片。在觸控螢幕上，可以雙指縮放、拖移、點兩下放大，左右滑動切換圖片。按 Esc 關閉。",
        "要再次使用先前上傳的圖片，從 ⋯（Document actions）選 Image library。可以選多張，圖片會依選取順序插入游標所在位置。",
        "從搜尋結果開啟文件會標示第一個可見的符合段落。快速搜尋可重用最近五次搜尋，按 × 可移除單筆紀錄。",
        "瀏覽器會記住閱讀與游標位置。在文章選單或快速搜尋選 Focus mode，或按 Ctrl/⌘ + Shift + F 切換專注模式。按 Esc 或左上角按鈕退出。",
        "在 Focus settings 開啟 Remember mode for this note，讓這篇筆記下次沿用離開前的模式。窄欄、寬鬆行距與工具列常駐設定會套用到此瀏覽器的所有專注模式筆記。",
        "編輯時，Paragraph spotlight 會淡化游標所在區塊以外的內容。Typewriter scrolling 會在輸入或以方向鍵移動時，讓目前這一行靠近畫面中央。兩者可在 Focus settings 分別開啟。",
        "已有 Markdown 檔案時，選 Create document，再於空白文件選 Import Markdown file。檔案會填入這篇文件，可以直接繼續編輯；已輸入的標題會保留，沒有標題時取自 frontmatter、第一個 H1 或檔名。",
        "在空白文件選 Start from a template，也能把自訂 Markdown 模板存到這個瀏覽器；還沒有標題的文件會以模板名稱命名。誤建的文件可在頁面上選 Archive empty document 封存，或從 Home 的 Empty documents 逐篇檢查。",
        "在表格儲存格貼上試算表範圍會自動擴充列與欄。窄螢幕手機點 ⋯（More formatting）可切換工具，也可用 Pin shortcut 將常用按鈕移到最前面。",
        "移動文件時可選 New folder… 建立目的地。最近用過的資料夾會排在前面。",
        "輸入 [[ 可連到其他文件。文件改名後，若有文件仍以舊標題連到它，文章上方會列出數量；選 Update links 會把那些連結改成新標題，選 Leave as they are 則保留。未回應就離開時，下一頁會再提示一次。已鎖定或由資料夾同步的文件不會更動；每篇更新過的文件都會留下名為 Links updated 的版本。",
        "文件名稱太長時，拖曳側欄右緣可加寬，連按兩下恢復原本的寬度；這個瀏覽器會記住寬度。",
      ]},{title:"未讀、裝置紀錄與草稿的差別",items:[
        "開啟目前版本會更新閱讀紀錄，不代表已讀完；文章再次同步更新後可能重新出現未讀。",
        "資料夾第一次匯入不算未讀。Updates 的 Mark all read 會一次清掉所有資料夾目前的未讀；這不算閱讀，Insights 的閱讀紀錄不變。",
        "收藏、草稿與編輯紀錄保存到帳號；Recent 裡的最近開啟保存在裝置，換瀏覽器可能不同。",
        "同一篇筆記在其他分頁有更新時，系統會嘗試合併不同段落的修改。儲存衝突時選 Compare changes，舊草稿則選 Preview draft，查看與已儲存版本的差異。",
        "Save a copy 會另存到 Notes，保留原筆記。若要用自己的內容取代已儲存的版本，選 Keep my version 或 Restore draft，再確認取代。",
        "未保存草稿不列入文章統計或匯出。",
      ]},{title:"搜尋篩選與 Copy for Agent",items:[
        "Search 可用 Path（例如 docs/runbooks）與 Updated（Updated from／Updated to）按鈕縮小範圍；排序與已封存文件在 Display。",
        "Copy for Agent 只在 My Space 提供：選 1–20 份文件整理成一份 Markdown，方便貼給代理。",
      ]}]),
      section("inbox","收件匣：討論、提及與分享",[
        "Inbox 彙整你文件上的討論、你追蹤的討論，以及有人提及你的留言。",
        "用 All／My documents／Following／Mentions 切換關係，再用 Status（Any status／Open／Resolved）與 Unread 縮小範圍。",
        "點一列在右側閱讀整串討論並回覆或 Resolve；Open document 開原文。視窗較窄時，Inbox 是純清單，點列直接開文件。",
        "Mark read 只處理那一則，Mark all read 清掉目前未讀，Refresh 重新載入索引。",
        "Proposals（具名分享的加入請求，擁有者可 Approve／Decline）與 Shared with you（別人具名分享給你的文件與資料夾）會出現在同一頁；後者也列在 Shares → Shared with me。",
      ],[
        {title:"已讀、解決與未讀",items:[
          "開啟討論會標為已讀，不代表你已回覆或解決。",
          "之後有人回覆會再次變成未讀；側欄 Inbox 的數字是未讀項目（留言、提及、分享與提案）。",
          "Resolve 是另一個動作，不會順便處理其他討論。",
        ]},
        {title:"失效連結與權限",items:[
          "連結被撤銷或到期後，該則會顯示無法使用，也打不開內容。",
          "回覆追蹤中的討論需要有效連結、已登入身分，且部署已啟用留言寫入。",
          "Inbox 不會給你原本就打不開的文件權限。",
        ]},
        {title:"Inbox 與 Shares 的分工",items:[
          "Inbox 是討論索引與通知；Shares 管理你自己建立的連結、期限與撤銷、已儲存分享，以及你追蹤的討論。",
          "儲存分享保存的是連結，不是副本；移除它不會撤銷對方的連結。",
          "在分享頁選 Open in Knowledge Hub，會在 Hub 裡開啟同一篇文件；你沒有權限的文件仍只能透過該連結閱讀。",
        ]},
      ],[{target:"inbox",label:"開啟 Inbox"}]),
      section("insights","Insights 的數字",[
        "從帳號選單開啟 Insights；點 Recent changes 下方 All sources 的數字可開啟對應的文件清單。",
        "用 Refresh 更新統計。Updated 是查詢時間；Last synced 才是成功同步時間。",
        "從 Images 開啟 Image storage，可查看上傳的圖片張數、使用空間，以及圖片占用最多空間的文件。按 Find unused images 找出一個月以上沒人使用，且文件、舊版本、草稿與留言都沒有提到的圖片，確認後再選擇要刪除哪些。刪除後無法復原。",
      ],[{title:"統計範圍與未讀數的計算",items:[
        "Insights 顯示目前知識組成、未讀更新、來源分布與同步狀態；來源分布也列出各資料夾已開啟過的文件數。",
        "Knowledge、Agent 和 Folder Sync 分別顯示文件數和曾開啟的比例。7 天或 30 天只影響閱讀活動、近期變更和 Agent 寫入統計。",
        "新增、更新與封存各自計算期間內不同文章，同篇可跨分類；活躍文章總數不含草稿與封存內容。",
        "未讀數只計入有永久變更紀錄的目前同步版本；舊匯入缺少紀錄時會提示，不補造歷史。",
      ]}]),
      section("tasks","Tasks：代理完成的任務",[
        "完成任務後，在 Codex 輸入 $hub-export，在 Claude Code 或 OpenCode 輸入 /hub-export。到側欄的 Agents 開啟 Task results 查看成果。Codex 的其他技能也以 $ 開頭。",
        "第一次使用：側欄的 Agents → 建立 binding → 複製一次性指令，在自己的機器執行。每台機器一個 binding；token 只顯示一次。",
        "同一把 token 也能在終端機直接使用，不經過代理：knowledge-hub search <words>、read <path-or-id>、feedback <documentId>、doc new|update --file <path>。用 read --batch 一次讀取多份文件。搜尋與讀取可加 --json 取得結構化結果。Agents 頁的 Skills 清單切到 Terminal 會列出每個 skill 的指令；knowledge-hub --help 列出全部。",
        "清單分 Active／Archived。每列顯示 Agent 與完成時間，超過一個版本時才顯示 revision；點開詳情會標明是哪個 binding 匯出的。",
        "詳情包含 Summary、Verification、Findings／Decisions／Changes、References 與 Revisions。Verification 是代理回報的結果，不是 Hub 的認證。",
        ...(taskSearch?["啟用搜尋時，每列還會顯示 verification 標記與命中的摘要片段。"]:[]),
      ],[
        {title:"References 與版本",items:[
          "Wiki 路徑或文件 id 會在你的 My Space 內解析成連結；找不到標 not found，多個來源同名標 ambiguous。",
          "檔案、commit 與 pull request 參照只是標籤；PR 只有在是 https 連結時才能開啟。",
          "同一個任務再次匯出會建立新 revision；舊版仍可從 Revisions 閱讀。",
          "封存後仍可閱讀，也能從同一頁還原。",
          "超過 64 KiB 的內容會被拒絕，不會截斷。",
          "只有完成的任務能匯出；代理不得編造測試、變更或參照。",
        ]},
        {title:"Token、binding 與撤銷",items:[
          "每台機器建立一個 binding。一次性指令含 token，只顯示一次，請當成密鑰。",
          "Rotate token 會讓舊 token 立即失效；Revoke 會停止該機器的匯出與讀取。",
          "撤銷 binding 不會刪除已保存的 Task Results。",
          "Task Results 只會出現在自己的 My Space。",
        ]},
        {title:"讓代理搜尋、讀取 My Space 並寫文件",items:[
          "同一把 token 也能讀你自己的 My Space：/hub-search 搜尋使用中的文件或 Task Result，/hub-read 一次讀取最多 20 份你指定的文件或一筆 Task Result。只在你要求時執行。",
          "它只能在 My Space 的 Agent Documents 中建立與更新文件（/hub-push），其他文件一律不能修改，也讀不到 分享連結或舊版本。",
          "文件的協作流程：/hub-push 上傳本機 Markdown，你在 Hub 建立指定對象的分享，審閱者留言討論，你再用 /hub-feedback 查看留言，或用 /hub-revise 依留言修訂本機檔案。確認差異後再用 /hub-push 更新。收件者討論，只有你能編輯。",
          "審閱者留言需要 Hub 開啟審閱寫入（KM_REVIEW_WRITES_ENABLED）；未開啟時，流程是唯讀的，上傳與更新仍可使用。",
          "升級後請重新安裝 CLI，再執行一次 knowledge-hub install-agent，才會裝上 /hub-push、/hub-feedback 與 /hub-revise；既有 token 不需任何動作。",
          "這個版本之前發出的 token 升級後也具備讀取能力；若某把 token 可能外洩，請 Rotate token。要完全停止讀取，請 Revoke（匯出也會一併停止）。",
        ]},
        ...(taskSearch?[{title:"搜尋與篩選",items:[
          "搜尋標題、摘要與 findings，命中的片段會標示出來。",
          "可依 Agent（Claude Code／OpenCode／Codex）、Verification（Passed／Failed／Not run／Not applicable）與 Completed date 縮小範圍。",
          "套用的條件會變成可個別移除的 chip；Clear all 一次清空。條件會留在網址，可分享或加書籤。",
          "日期依瀏覽器的 UTC 偏移送出，換時區可能差一天。",
        ]}]:[]),
      ],[{target:"tasks",label:"開啟 Tasks"},{target:"taskSetup",label:"設定 Task export"}]),
      section("sharing-export","分享、匯出與使用範圍",[
        "Copy private link 只複製私人網址，不會授權他人閱讀。要分享給別人，請開啟 Share link…，選好對象後按 Create share link，再按 Copy share link。",
        "資料夾或來源分享網址中的 ?d= 只指定先開啟哪篇文章，讀者仍能瀏覽整個分享範圍。若只想分享一篇，請在該篇文章建立分享連結。",
        "上方選擇新連結的對象。下方 Current access 列出所有有效的一般連結及指定名單。從名單移除的人仍可透過一般連結免登入閱讀。按 Revoke 撤銷單一連結。有兩條以上有效的一般連結時，可按 Revoke all public links 一次撤銷，保留指定名單、資料夾與來源分享。",
        "在文章的 Share link 管理期限與撤銷；到 Shares 查看 My shares、Shared with me（別人指名分享給你的，以及你儲存的連結），或在 Discussions 追蹤你參與的討論。",
        "登入後可留言、回覆或按 Save（需系統啟用相關功能）。儲存的是連結，不是文章副本。",
        "Home 更多操作 → Export Markdown ZIP：含已保存與封存筆記，以及上傳的圖片，不含草稿、歷史版本或同步資料夾的檔案，不能當作完整備份。",
        "文件中有上傳的圖片時，從 ⋯（Document actions）選 Download with images，可下載含文件與圖片的 ZIP，離線也能開啟。Download Markdown 只保留圖片連結，需有這個站台的存取權限。",
      ],[
        {title:"留言權限與已儲存分享",items:[
          "有效連結可免登入閱讀未隱藏的評論；新增與回覆需要可信登入身分及啟用寫入。公司登入未設定時仍可閱讀評論。",
          "擁有者可回覆、解決或隱藏留言；評論不修改 Markdown，也不影響 Folder Sync。",
          "儲存分享不會加入自己的最愛。到期或失效的紀錄仍可 Remove；移除不會撤銷對方連結。撤銷後，原連結無法再開啟文件。",
        ]},
      ]),
    ],
  };
  return {
    title:"User guide",
    intro:"Daily tasks in My Space. Start with each diagram and screen, then expand details as needed. Button names match the English interface.",
    sections:[
      section("quick-start","Get started in five minutes",[
        "In the sidebar, open Knowledge → Sources, then select Import folder and follow the diagram. Always choose the complete root folder.",
        "Expand updated items to inspect differences. Resolve blockers before Apply; check the root if many articles are marked archived.",
        "Open an article from the result page. No folder yet? Try with a sample wiki first.",
      ],[{title:"Preview checks and large-archive confirmation",items:[
        "After scanning and uploading, Import preview lists added, updated, moved and archived items. Review warnings and resolve blockers.",
        "A large archive may require entering the source name. This is a display name, not proof of folder identity. Sample wikis offer a language choice on the import page.",
        "Only a successful Apply changes your articles; canceling a preview does not apply it. The result page also links to the source.",
        "After you choose a folder, the browser reads it and uploads the Markdown to build the preview; a preview expires, and nothing becomes an article before Apply. Files deleted locally are archived after Apply, never deleted for good.",
      ]}],[{target:"sample",label:"Try the sample wiki"}]),
      section("sync","Daily sync: check, preview, apply",[
        "Edit synced files locally, then in Sources select the sync icon at the start of the source's row (Check for changes).",
        "Review differences and archives. If many articles disappear, check the root and exclusions first.",
        "After Apply succeeds, check the result. Source sync history retains batch changes.",
      ],[
        {title:"Folder permission, reselection and cancellation",items:[
          "If the row starts with a folder icon (Update from folder), select it to open the existing source's update page, then Choose folder. Do not create a new source.",
          "Quick checks depend on this browser's remembered folder and read permission. A new device, browser, cleared site data or expired permission requires selecting the complete root again. Applied articles remain in your account.",
          "Cancel checking / Cancel import stops this check or upload without undoing previous successful syncs.",
          "Local files remain authoritative for Folder Sync; personal notes created in the Hub are edited on the website.",
        ]},
        {title:"Excluded paths and renaming files",links:[{target:"sources",label:"Choose a source to configure excluded paths"},{target:"identity",label:"Read knowledge_id setup and renaming examples"}],items:[
          "Excluded paths are relative, one per line, up to 50, without wildcards. Hidden files, hidden folders and node_modules are skipped.",
          "Rules are saved to the source after successful Apply and used across devices. Excluding an imported document archives it when applied.",
          "Before renaming and editing together, read the import guide's knowledge_id instructions. Without stable identity, a new article may be created and the old one archived; favorites, history and shares stay with the old article.",
        ]},
      ],[{target:"sources",label:"Open Sources to choose a source to update"}]),
      section("troubleshooting","Troubleshooting",[
        "Use the diagram for folder permission, preview and archive issues. Expand the cases below for other problems.",
        "If the Apply outcome is uncertain, inspect sync history first. If offered, retry the same preview. Only an explicit Nothing was changed error confirms that this attempt was not applied.",
      ],[
        {title:"Disabled Apply, failed checks or expired previews",items:[
          "Disabled Apply: follow the message for blockers, expiry, a changed source version, read-only access or incomplete large-archive confirmation.",
          "Failed check or upload: inspect the message, use Retry or choose the folder again. Source content changes only after successful Apply.",
          "For expiry, select Refresh preview; for another sync's changes, build a fresh preview. Review differences again rather than reusing the old confirmation.",
          "Browser support for remembered folders varies. Renew permission by selecting the existing source's complete root, not by importing a duplicate source.",
        ]},
        {title:"Missing articles, unresolved links or images",items:[
          "Check the source, original path and archived items. Archiving does not delete local files.",
          "For synced articles, correct local files or exclusions and Apply a fresh preview. Restore personal notes through the archived view.",
          "Folder Sync keeps references to local images and attachments. For broken links, inspect Source health on the source page, import warnings and relative paths.",
        ]},
        {title:"Insights unavailable",items:[
          "Use Try again or Refresh. Home, Knowledge and Sources remain available for reading and operations; a failed statistics request does not mean articles were lost.",
        ]},
      ]),
      section("reading","Read, search and organize",[
        "Find articles with Search; use source and original path to distinguish identical titles. Explore links in Graph.",
        "Save a favorite with Add to favorites in a document row's ⋯ menu (on Home, the star does the same); Drafts holds unfinished writing and Recent picks up where you left off.",
        "Create a personal document with Create document. From Quick Search while reading a Hub document in a folder, the new one goes into that folder. Use article actions for archive, restore and revision history. An archived article still opens at its own address, with Restore above its title.",
      ],[{title:"Resume work and use shortcuts",items:[
        "Drag an image into the note and release it at the insertion line. You can also paste a screenshot or choose Insert image from ⋯ (Document actions). In focus mode, use the image button on the toolbar.",
        "Use still PNG, JPEG, WebP or HEIC images. Large ones are made smaller before they are uploaded. On a phone or tablet, Take photo opens the camera. If one image fails, the others carry on. Choose Retry on its card to try it again.",
        "Edit the text inside ![description] in Markdown mode. Share pages show images in the current revision.",
        "To put images side by side, open ⋯ (Image actions) on one and choose Put beside previous image or Put beside next image. Up to three share a row. Move left, Move right and Take out of row change it. In a narrow column or on a phone, the images stand below one another.",
        "While reading, click an image to enlarge it, then use the Left and Right keys or Previous and Next for the article's other images. On a touch screen, pinch to zoom, drag to move, double-tap to look closer and swipe for another image. Press Escape to close.",
        "To use images you uploaded earlier, choose Image library from ⋯ (Document actions). Pick one or more, and they go in at the cursor in the order you picked them.",
        "Open a search result to highlight the first visible match. Quick search remembers five searches. Use × to remove one.",
        "This browser remembers your reading and cursor positions. Toggle focus mode from Document actions or Quick Search, or press Ctrl/⌘ + Shift + F. Press Escape or use the top-left button to exit.",
        "In Focus settings, choose Remember mode for this note to reopen it in the mode you left it in. Narrow column, Relaxed spacing and Always show toolbar apply across notes in focus mode on this browser.",
        "When editing, Paragraph spotlight dims the blocks around your cursor. Typewriter scrolling keeps the current line near the middle as you type or use the arrow keys. Turn on either option in Focus settings.",
        "Already have a Markdown file? Choose Create document, then Import Markdown file in the empty document. The file fills it and you go on editing. A title you typed is kept; otherwise it comes from the frontmatter, the first H1 or the file name.",
        "Choose Start from a template in an empty document; one without a title takes the template’s name. Custom Markdown templates stay in this browser. Choose Archive empty document to take back one made by accident, or review them all under Empty documents on Home.",
        "Paste a spreadsheet range into a table cell to extend the table. On narrow phones, tap ⋯ (More formatting) to switch tools. Pin shortcut moves a favorite tool to the front.",
        "Choose New folder… while moving a document to create a destination. Recently used folders appear first.",
        "Type [[ to link to another document. After you rename a document, the page says above the text how many documents still link to it by the old title: choose Update links to write the new title there, or Leave as they are. Leave the page without answering and the next page asks once more. Locked documents and those synced from a folder are not changed, and each updated document gets a version named Links updated.",
        "Drag the sidebar's right edge to make room for long names, and double-click it for the usual width. This browser remembers the width.",
      ]},{title:"Unread updates, device history and drafts",items:[
        "Opening the current revision updates its read record, not whether you finished reading. A later synced revision may become unread again.",
        "A folder's first import does not count as unread. Mark all read on Updates clears every folder's unread updates at once; it is not reading, so the reading figures on Insights stay as they are.",
        "Favorites, drafts and edits follow your account. Recently opened articles in Recent are stored on this device and may differ in another browser.",
        "Edits to separate paragraphs can merge automatically. If saving stops, use Compare changes for a conflict or Preview draft for an older draft to see what changed.",
        "Save a copy creates a separate note in Notes. To replace the saved text, select Keep my version or Restore draft and confirm.",
        "Unsaved drafts are excluded from article counts and export.",
      ]},{title:"Search filters and Copy for Agent",items:[
        "On Search, the Path button (for example docs/runbooks) and the Updated button (Updated from / Updated to) narrow results; the sort and archived documents are in Display.",
        "Copy for Agent, in My Space only, builds one Markdown bundle from 1–20 documents you select, ready to paste into an agent.",
      ]}]),
      section("inbox","Inbox: discussions, mentions and shares",[
        "Inbox collects discussions on your documents, discussions you follow, and comments that mention you.",
        "Switch relationship with All / My documents / Following / Mentions; narrow with Status (Any status / Open / Resolved) and Unread.",
        "Select a row to read the thread beside the list and Reply or Resolve; Open document opens the article. Below the split width, a row opens the document.",
        "Mark read settles one item, Mark all read clears the current unread, and Refresh reloads the index.",
        "Proposals (named-share requests an owner can Approve or Decline) and Shared with you (documents and folders shared with you by name) appear on the same page; Shared with you also lives in Shares → Shared with me.",
      ],[
        {title:"Read, resolve and unread",items:[
          "Opening a discussion marks it read; it does not mean you replied or resolved it.",
          "A later reply makes the discussion unread again. The sidebar's Inbox badge counts unread items — comments, mentions, shares and proposals.",
          "Resolving is a separate action; it does not mark other discussions read.",
        ]},
        {title:"Dead links and permissions",items:[
          "A revoked or expired link reads as unavailable and opens nothing.",
          "Replying to a followed discussion needs a live link, a signed-in identity and enabled comment writes.",
          "An Inbox entry never grants access to a document you could not already open.",
        ]},
        {title:"Inbox and Shares",items:[
          "Inbox is the discussion index and notices; Shares manages your own links, expiry and revocation, saved shares and the discussions you follow.",
          "Saving a share keeps the link, not a copy. Removing it does not revoke the sender's link.",
          "On a shared page, Open in Knowledge Hub shows the same article inside the Hub. One you have no access to stays readable through that link alone.",
        ]},
      ],[{target:"inbox",label:"Open Inbox"}]),
      section("insights","Understand Insights",[
        "Open Insights from the account menu; under Recent changes, select an All sources total to open the matching document list.",
        "Use Refresh for current statistics. Updated is the query time; Last synced is the successful sync time.",
        "Under Images, open Image storage to see how many images you uploaded, the space they use and the documents that use the most. Find unused images lists those nobody has used for a month and no document, earlier version, draft or comment mentions. Look through them and choose which to delete. Deleting cannot be undone.",
      ],[{title:"Statistics scope and unread counts",items:[
        "Insights shows current knowledge composition, unread updates, source distribution and sync status. Distribution also shows how many documents you have opened in each folder.",
        "Knowledge, Agent and Folder Sync show document totals and lifetime reading coverage. The 7 or 30 day period applies to reading activity, recent changes and agent writes.",
        "Added, updated and archived each count distinct articles in the period; one may appear in several categories. Active totals exclude drafts and archived content.",
        "Unread counts require recorded changes on the current synced revision. Missing legacy history is explained rather than invented.",
      ]}]),
      section("tasks","Tasks: results from coding agents",[
        "After a task, run $hub-export in Codex or /hub-export in Claude Code or OpenCode. Open Agents in the sidebar and choose Task results. All Codex skills use the $ prefix.",
        "First use: Agents in the sidebar → create a binding → copy the one-time line and run it on your own machine. One binding per machine; the token is shown once.",
        "The same token works from a terminal without an agent: knowledge-hub search <words>, read <path-or-id>, feedback <documentId>, doc new|update --file <path>. Use read --batch for several documents. Add --json to search or read for structured output. On the Agents page, switch the Skills list to Terminal to see each skill's command; knowledge-hub --help lists every command.",
        "The list has Active / Archived. Each row shows the agent and completion time, plus the revision when a task has more than one; it opens the detail that names the binding.",
        "The detail shows Summary, Verification, Findings / Decisions / Changes, References and Revisions. Verification is what the agent reported, not a Hub certification.",
        ...(taskSearch?["With search enabled, each result also shows the verification badge and a matched excerpt."]:[]),
      ],[
        {title:"References and revisions",items:[
          "A Wiki path or document id resolves to a link inside your My Space; a path with no match reads not found, and one present in several sources reads ambiguous.",
          "File, commit and pull-request references are labels; a pull request opens only when it is an https link.",
          "Exporting the same task again creates a new revision; older revisions stay readable from Revisions.",
          "Archived results stay readable and can be restored from the same detail.",
          "Artifacts above 64 KiB are rejected, not truncated.",
          "Only completed tasks can be exported. The agent must not invent tests, changes or references.",
        ]},
        {title:"Token, binding and revocation",items:[
          "Create one binding per machine. The setup line carries the token and is shown only once; treat it as a secret.",
          "Rotate token makes the old token useless at once; Revoke stops exports and reads from that machine.",
          "Revoking a binding does not delete Task Results already saved.",
          "Task Results are visible only in your own My Space.",
        ]},
        {title:"Let the agent search, read and write documents in My Space",items:[
          "The same token also reads your own My Space: /hub-search searches active documents or Task Results, and /hub-read reads up to 20 documents you select or one Task Result. Each runs only when you ask.",
          "It can create and update documents in Agent Documents (/hub-push) and changes no other document, and it cannot reach a share link or an earlier revision.",
          "The document loop: /hub-push uploads a local Markdown file, you share it with named people in the Hub, they discuss passages, and you read their comments with /hub-feedback or apply them locally with /hub-revise. Review the diff before requesting /hub-push. Recipients discuss, owner edits.",
          "Reviewer comments need the Hub's review writes turned on (KM_REVIEW_WRITES_ENABLED); without them the loop is read-only, though uploads and updates still work.",
          "After upgrading, reinstall the CLI and run knowledge-hub install-agent again to get /hub-push, /hub-feedback and /hub-revise; existing tokens need no action.",
          "Tokens issued before this release gain reading too; if a token may have been exposed, use Rotate token. To stop reading altogether, Revoke it, which also ends export.",
        ]},
        ...(taskSearch?[{title:"Search and filters",items:[
          "Search title, summary and findings; matches are highlighted in the excerpt.",
          "Narrow by Agent (Claude Code, OpenCode or Codex), Verification (Passed / Failed / Not run / Not applicable) and Completed date.",
          "Applied filters appear as chips you can remove one at a time; Clear all resets them. The URL keeps the criteria, so a filtered list can be shared or bookmarked.",
          "Dates follow your browser's UTC offset, so another time zone can shift a result by a day.",
        ]}]:[]),
      ],[{target:"tasks",label:"Open Tasks"},{target:"taskSetup",label:"Set up export"}]),
      section("sharing-export","Share, export and workspace scope",[
        "Copy private link copies the page address without granting access. To share the note, open Share link…, choose the audience, select Create share link, then Copy share link.",
        "On a shared folder or source, ?d= selects the first article a reader sees. The whole shared collection remains accessible. To share just one article, create the link on that article.",
        "Current access shows all active links and named recipients. Anyone with a general link can still read after removal from a group. Use Revoke for one link. With two or more active public links, Revoke all public links removes them together. Named groups, folder links and source links stay active.",
        "Manage expiry and revocation in Share link. Open Shares for My shares, Shared with me (what others shared with you by name and the links you saved), or Discussions to follow the discussions you take part in.",
        "Sign in to comment, reply or choose Save where enabled. Saving retains a link, not an article copy.",
        "Home's more-actions menu → Export Markdown ZIP includes saved and archived notes with the images uploaded to them, excluding drafts, revision history and files of synced folders. It is not a full backup.",
        "For a ZIP of one document and its images that opens offline, choose Download with images from ⋯ (Document actions). Download Markdown keeps the image links, which need access to this Hub.",
      ],[
        {title:"Comment permissions and saved shares",items:[
          "A valid link allows anonymous reading of visible comments. Adding comments and replies requires trusted sign-in and enabled writes. Reading still works without configured company sign-in.",
          "Owners can reply, resolve and hide comments without changing Markdown or Folder Sync.",
          "Saving a share does not add a workspace favorite. Expired or unavailable entries remain removable; Remove does not revoke the sender's link. Revoked links can no longer open the article.",
        ]},
      ]),
    ],
  };
}
