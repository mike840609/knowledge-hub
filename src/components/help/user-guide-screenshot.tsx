import Image,{type StaticImageData} from "next/image";
import type {GuideLocale} from "@/components/imports/import-guide-content";
import importDark from "./screens/import-dark.png";
import importLight from "./screens/import-light.png";
import insightsDark from "./screens/insights-dark.png";
import insightsLight from "./screens/insights-light.png";
import previewDark from "./screens/preview-dark.png";
import previewLight from "./screens/preview-light.png";
import readingDark from "./screens/reading-dark.png";
import readingLight from "./screens/reading-light.png";
import shareDark from "./screens/share-dark.png";
import shareLight from "./screens/share-light.png";
import sourcesDark from "./screens/sources-dark.png";
import sourcesLight from "./screens/sources-light.png";
import syncDark from "./screens/sync-dark.png";
import syncLight from "./screens/sync-light.png";
import inboxLight from "./screens/inbox-light.png";
import inboxDark from "./screens/inbox-dark.png";
import tasksListLight from "./screens/tasks-list-light.png";
import tasksListDark from "./screens/tasks-list-dark.png";
import tasksSearchLight from "./screens/tasks-search-light.png";
import tasksSearchDark from "./screens/tasks-search-dark.png";
import tasksDetailLight from "./screens/tasks-detail-light.png";
import tasksDetailDark from "./screens/tasks-detail-dark.png";
import tasksSetupLight from "./screens/tasks-setup-light.png";
import tasksSetupDark from "./screens/tasks-setup-dark.png";

type Shot={light:StaticImageData;dark:StaticImageData;path:[en:string,zh:string];en:string;zh:string;marks?:[en:string,zh:string][];only?:"taskSearch"|"noTaskSearch"};

// Regenerate with `make guide-screenshots` after the pictured screens change. Each ①② in a caption
// is the numbered mark the capture places, in the same order (tests/e2e/user-guide-screenshots.spec.ts).
const SHOTS:Record<string,Shot[]>={
  "quick-start":[
    {light:importLight,dark:importDark,path:["Sources › Import folder","Sources › Import folder"],en:"① Choose folder and pick the complete wiki root, or try a sample wiki below first.",zh:"① 按 Choose folder 選完整 wiki 根目錄；也可以先試下方的範例 wiki。"},
    {light:previewLight,dark:previewDark,path:["Sources › Import preview","Sources › Import preview"],en:"① Review warnings and blockers, ② then Apply changes.",zh:"① 先看警告與阻擋問題，② 確認後按 Apply changes。"},
  ],
  sync:[
    {light:sourcesLight,dark:sourcesDark,path:["My Space › Sources","My Space › Sources"],en:"The icon at the start of each row tells you how that source updates.",zh:"Sources 列表每一列最左邊的圖示，說明這個來源怎麼更新。",marks:[
      ["① Hub (Notes): notes written on this site. Edit them here; there is no folder to sync.","① Hub（Notes）：在網站上寫的筆記，直接在這裡編輯，沒有資料夾要同步。"],
      ["② Sync icon (Check for changes): this browser remembers the folder. One click scans it again, then Apply in the preview.","② 同步圖示（Check for changes）：這個瀏覽器記得資料夾，之後點一下就重新掃描，再到預覽按 Apply。"],
      ["③ Folder icon (Update from folder): this browser does not remember the folder (first time, another browser, or permission expired). Pick the complete root again; after a successful Apply it becomes ②. Needs a browser that can pick folders, such as Chrome or Edge.","③ 資料夾圖示（Update from folder）：這個瀏覽器沒記住資料夾（第一次、換瀏覽器或授權失效），要重新選完整根目錄；Apply 成功後就會變成 ②。需使用能選取資料夾的瀏覽器，例如 Chrome、Edge。"],
    ]},
    {light:syncLight,dark:syncDark,path:["Sources › your source","Sources › 你的來源"],en:"① Update from folder picks the folder again. If this browser remembers the folder, Check for changes appears beside it.",zh:"① 按 Update from folder 重新選資料夾；若這個瀏覽器記得該資料夾，旁邊會多一個 Check for changes。"}],
  reading:[{light:readingLight,dark:readingDark,path:["Knowledge › article","Knowledge › 文章"],en:"① Pick an article in the tree, ② read it on the right; synced articles are read only.",zh:"① 在左側文件樹選文章，② 右側閱讀；資料夾同步的文章為唯讀。"}],
  insights:[{light:insightsLight,dark:insightsDark,path:["Insights","Insights"],en:"① 7 days / 30 days changes only reading activity and recent changes.",zh:"① 切換 7 days／30 days，只影響閱讀活動與近期變更。"}],
  "sharing-export":[{light:shareLight,dark:shareDark,path:["Knowledge › article › Share link","Knowledge › 文章 › Share link"],en:"Choose Anyone with the link, set expiry and choose Create share link. Review active links under Current access. ① Copy share link copies the URL. ② Revoke disables this link after confirmation.",zh:"選 Anyone with the link，設定期限後按 Create share link。到下方 Current access 查看有效連結。① 按 Copy share link 複製網址。② 按 Revoke 並確認可撤銷這條連結。"}],
  inbox:[
    {light:inboxLight,dark:inboxDark,path:["My Space › Inbox","My Space › 收件匣"],
      en:"① Switch relationship with All / My documents / Following / Mentions; ② select a discussion to read it in the pane; ③ reply or Resolve, and Open document opens the article.",
      zh:"① 用 All／My documents／Following／Mentions 切換關係；② 點一則討論在右側閱讀討論串；③ 回覆或 Resolve，Open document 開原文。"},
  ],
  tasks:[
    {light:tasksListLight,dark:tasksListDark,path:["Agents › Task results","Agents › Task results"],only:"noTaskSearch",
      en:"① Open a row to read a task result. ② Set up export takes you to the Agents overview to connect another machine.",
      zh:"① 點選一列查看任務成果。② 按 Set up export 前往 Agents 總覽，連結另一台機器。"},
    {light:tasksSearchLight,dark:tasksSearchDark,path:["Agents › Task results","Agents › Task results"],only:"taskSearch",
      en:"① Search title, summary and findings; ② filter by Agent; ③ by completed date. Each applies by itself.",
      zh:"① 搜尋標題、摘要與 findings；② 依 Agent 篩選；③ 依完成日期篩選。選了就會套用。"},
    {light:tasksDetailLight,dark:tasksDetailDark,path:["Agents › Task results","Agents › Task results"],
      en:"① Verification is what the agent reported; ② References link back to Wiki pages and pull requests; ③ Revisions switch versions.",
      zh:"① Verification 是代理回報的結果；② References 連回 Wiki 文章與 PR；③ Revisions 切換版本。"},
    {light:tasksSetupLight,dark:tasksSetupDark,path:["Agents › Overview","Agents › Overview"],
      en:"① Manage each machine’s binding from its menu. ② Select Codex for $ commands, Claude Code / OpenCode for slash commands, or Terminal for the CLI.",
      zh:"① 在每台機器的選單管理 binding。② 選 Codex 查看 $ 開頭的技能，選 Claude Code / OpenCode 查看斜線指令，或選 Terminal 查看 CLI 指令。"},
  ],
};

/** Real screens from the sample wiki, one image per theme; the numbered, outlined controls are the ones to use. */
export function UserGuideScreenshots({sectionId,locale,taskSearch=false}:{sectionId:string;locale:GuideLocale;taskSearch?:boolean}) {
  const zh=locale==="zh-TW";
  return (SHOTS[sectionId]??[])
    .filter(shot=>shot.only!=="taskSearch"||taskSearch)
    .filter(shot=>shot.only!=="noTaskSearch"||!taskSearch)
    .map(shot=>{
    const caption=zh?shot.zh:shot.en;
    // Framed as a window, so the pictured controls do not read as this page's own.
    return <figure key={shot.light.src} className="my-4">
      <a href={shot.light.src} target="_blank" rel="noreferrer" title={zh?"開啟完整尺寸":"Open full size"} className="kh-focus-ring block rounded-md">
        <div className="overflow-hidden rounded-md border border-kh-border bg-kh-bg">
          <div aria-hidden="true" className="relative flex h-8 items-center border-b border-kh-border bg-kh-bg-raised px-3">
            <span className="flex gap-2">{[0,1,2].map(i=><span key={i} className="size-3 rounded-full bg-kh-border"/>)}</span>
            <span className="absolute inset-x-16 truncate text-center text-body-sm text-kh-text-muted">{shot.path[zh?1:0]}</span>
          </div>
          <Image src={shot.light} alt={caption} sizes="(min-width: 768px) 720px, 100vw" className="h-auto w-full [[data-theme=dark]_&]:hidden"/>
          <Image src={shot.dark} alt={caption} sizes="(min-width: 768px) 720px, 100vw" className="hidden h-auto w-full [[data-theme=dark]_&]:block"/>
        </div>
      </a>
      <figcaption className="mt-2 text-body-sm text-kh-text-secondary"><span className="font-medium text-kh-text">{zh?"畫面":"Screen"}</span> · {caption}
        <a href={shot.light.src} target="_blank" rel="noreferrer" className="kh-focus-ring mt-1 inline-block rounded-md text-caption text-kh-link underline underline-offset-2">{zh?"開啟完整尺寸":"Open full size"}</a>
        {shot.marks?<ul className="mt-2 space-y-1">{shot.marks.map(mark=><li key={mark[0]}>{zh?mark[1]:mark[0]}</li>)}</ul>:null}
      </figcaption>
    </figure>;
  });
}
