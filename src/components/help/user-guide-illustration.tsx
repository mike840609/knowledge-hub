import {ArrowDown, ArrowRight, Check, FileText, Folder, MessageSquareText, Star} from "lucide-react";
import type {ReactNode} from "react";
import type {GuideLocale} from "@/components/imports/import-guide-content";

const icon = "size-4 shrink-0 text-kh-text-muted";
const label = "text-body-sm font-medium text-kh-text";

function Flow({steps}:{steps:{title:string;detail:string}[]}) {
  return <ol className="flex flex-col gap-3 sm:flex-row sm:items-start">{steps.map((step,i)=><li key={step.title} className="flex min-w-0 flex-1 items-start gap-2">
    {i>0?<><ArrowRight aria-hidden="true" className={`${icon} mt-1 hidden sm:block`}/><ArrowDown aria-hidden="true" className={`${icon} mt-1 sm:hidden`}/></>:null}
    <div className="min-w-0"><p className={label}><span className="mr-1.5 text-kh-text-muted">{i+1}.</span>{step.title}</p><p className="mt-1 text-body-sm text-kh-text-secondary">{step.detail}</p></div>
  </li>)}</ol>;
}

// Flat and tinted, never framed or lifted: a framed window is how a real screen looks (user-guide-screenshot).
function Figure({id,title,note,children}:{id:string;title:string;note:string;children:ReactNode}) {
  return <figure aria-labelledby={`${id}-figure-caption`} className="my-4 space-y-4 rounded-md bg-kh-bg-subtle p-4">
    <figcaption id={`${id}-figure-caption`} className="text-body-sm font-medium text-kh-text">{title}</figcaption>
    {children}
    <p className="text-body-sm text-kh-text-secondary">{note}</p>
  </figure>;
}

/** Live text diagrams: readable in both themes, with no inert button lookalikes. */
export function UserGuideIllustration({sectionId,locale}:{sectionId:string;locale:GuideLocale}) {
  const zh=locale==="zh-TW";
  const t=(en:string,tw:string)=>zh?tw:en;
  switch(sectionId) {
    case "quick-start": return <Figure id={sectionId} title={t("Diagram · From folder to readable articles","示意圖 · 從資料夾到可閱讀的文章")} note={t("Choose the complete wiki root again for future updates. Previewing does not change your articles.","之後更新仍選完整 wiki 根目錄。預覽不會改動已匯入的文章。") }>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3 border-b border-kh-border pb-4">
        <div className="font-mono text-body-sm"><p className="flex items-center gap-2 font-semibold"><Folder className={icon} aria-hidden="true"/>wiki/ <span className="font-sans text-kh-text-secondary">{t("← Choose this folder","← 選這個資料夾")}</span></p><p className="ml-6 mt-1">├ notes/</p><p className="ml-6">└ guide.md</p></div>
        <p className="max-w-panel text-body-sm text-kh-text-secondary">{t("Keep the root intact: choosing only notes/ can make other imported articles appear missing.","保留完整根目錄：只選 notes/，可能讓其他已匯入文章被判定為消失。")}</p>
      </div>
      <Flow steps={[{title:"Choose folder",detail:t("Select wiki/","選取 wiki/")},{title:"Import preview",detail:t("Review changes and blockers","檢查變更與阻擋問題")},{title:"Apply changes",detail:t("Apply, then open an article","成功套用後開啟文章")}]}/>
    </Figure>;
    case "sync": return <Figure id={sectionId} title={t("Diagram · Each update needs an Apply","示意圖 · 每次更新都需要 Apply")} note={t("Awaiting Apply = pending changes. Last synced = the last successful Apply.","Awaiting Apply＝變更待套用；Last synced＝上次成功套用時間。") }>
      <Flow steps={[{title:t("Edit locally","修改本機文件"),detail:t("Use the original root folder","使用原本的完整根目錄")},{title:"Check for changes",detail:t("Scan and inspect the preview","掃描並檢查差異預覽")},{title:"Apply changes",detail:t("Only success updates Linkwell","成功後才更新網站文章")}]}/>
      <p className="flex items-start gap-2 border-t border-kh-border pt-3 text-body-sm text-kh-text-secondary"><Check className={icon} aria-hidden="true"/>{t("Cancel before Apply: the previously applied articles stay as they were. There is no automatic background sync.","Apply 前取消：之前已套用的文章維持原樣。系統不會在背景自動同步。")}</p>
    </Figure>;
    case "troubleshooting": return <Figure id={sectionId} title={t("Diagram · Match the message to the next step","示意圖 · 從畫面訊息找到下一步")} note={t("If the Apply outcome is uncertain, inspect sync history first; do not create a duplicate source.","若無法確認 Apply 結果，先查同步歷史，不要再建立重複來源。") }>
      <dl className="divide-y divide-kh-border">{[
        [t("Folder permission expired","資料夾授權失效"),t("Existing source → Choose folder → same root","原有來源 → Choose folder → 同一個根目錄")],
        [t("Preview expired / source changed","預覽過期／來源已變更"),t("Fresh preview → review differences → Apply","重新建立預覽 → 檢查差異 → Apply")],
        [t("Many articles marked archived","大量文章被列為封存"),t("Check root and exclusions before Apply","先確認根目錄與排除規則，再決定 Apply")],
      ].map(([problem,action])=><div key={problem} className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-2 sm:gap-4"><dt className={label}>{problem}</dt><dd className="text-body-sm text-kh-text-secondary">{action}</dd></div>)}</dl>
    </Figure>;
    case "reading": return <Figure id={sectionId} title={t("Diagram · Where your reading progress is kept","示意圖 · 閱讀進度存在哪裡")} note={t("Opening the current revision updates the read record; it does not mean read in full. A later sync can make it unread again.","開啟目前版本會更新閱讀紀錄，不代表已讀完；文章再次同步更新後可能重新出現未讀。") }>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><p className={`${label} flex items-center gap-2`}><Star className={icon} aria-hidden="true"/>{t("Favorites → your account","收藏 → 存在帳號")}</p><p className="mt-1 text-body-sm text-kh-text-secondary">{t("The same on every device and browser.","換裝置、換瀏覽器都看得到。")}</p></div>
        <div className="border-t border-kh-border pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0"><p className={`${label} flex items-center gap-2`}><FileText className={icon} aria-hidden="true"/>{t("Recent → this device","最近開啟 → 存在這台裝置")}</p><p className="mt-1 text-body-sm text-kh-text-secondary">{t("Another browser may show a different list.","換瀏覽器，清單可能不同。")}</p></div>
      </div>
    </Figure>;
    case "insights": return <Figure id={sectionId} title={t("Diagram · What the time selector changes","示意圖 · 時間範圍影響哪些數字")} note={t("An article can be both added and updated in the selected period. Do not add those counts to get your article total.","同一篇文章可能在期間內新增又更新；分類數字相加不等於文章總數。") }>
      <div className="grid gap-4 sm:grid-cols-2"><div><p className={label}>{t("Current state","目前狀態")}</p><ul className="mt-2 space-y-1 text-body-sm text-kh-text-secondary"><li>{t("Active articles and source distribution","活躍文章與來源分布")}</li><li>{t("Unread updates and sync status","未讀更新與同步狀態")}</li></ul></div><div className="border-t border-kh-border pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0"><p className={label}>7 days / 30 days</p><ArrowDown className={`${icon} my-2`} aria-hidden="true"/><p className="text-body-sm text-kh-text-secondary">{t("Reading activity + recent changes","閱讀活動＋近期變更")}</p><p className="mt-1 text-body-sm text-kh-text-muted">{t("Only these use the selected period","只有這兩項使用所選期間")}</p></div></div>
    </Figure>;
    case "sharing-export": return <Figure id={sectionId} title={t("Diagram · Read, discuss and save a shared article","示意圖 · 閱讀、留言與儲存分享")} note={t("Saving a share retains the link, not an article copy. Expiry and revocation still apply; it grants no workspace access.","儲存分享只保存連結，不複製文章；仍受期限與撤銷限制，也不會取得對方的工作區權限。") }>
      <Flow steps={[{title:"Share link",detail:t("Owner sets expiry or revokes","擁有者設定期限或撤銷")},{title:t("Open link","開啟連結"),detail:t("Read article and visible comments","免登入讀文章與公開留言")},{title:t("Sign in","登入"),detail:t("Select a passage to comment; reply or choose Save","選取段落即可留言；也可回覆或按 Save")}]}/>
    </Figure>;
    case "inbox": return <Figure id={sectionId} title={t("Diagram · One index, three relationships","示意圖 · 一個索引，三種關係")} note={t("Opening a discussion marks it read; resolving is separate. A dead link opens nothing.","開啟討論會標為已讀；Resolve 是另一個動作。失效連結不會開啟內容。") }>
      <ul className="grid gap-4 border-b border-kh-border pb-4 sm:grid-cols-3">
        {[
          [t("My documents","你的文件"),t("Comments on documents you own","你擁有的文件上的留言")],
          [t("Following","追蹤中"),t("Discussions you follow","你追蹤的討論")],
          [t("Mentions","提及你"),t("Comments that name you","提到你的留言")],
        ].map(([title,detail])=><li key={title}><p className={`${label} flex items-center gap-2`}><MessageSquareText className={icon} aria-hidden="true"/>{title}</p><p className="mt-1 text-body-sm text-kh-text-secondary">{detail}</p></li>)}
      </ul>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><p className={label}>{t("Mark read","標為已讀")}</p><p className="mt-1 text-body-sm text-kh-text-secondary">{t("Settles the notice; the discussion stays open.","處理通知，討論仍可繼續。")}</p></div>
        <div className="border-t border-kh-border pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0"><p className={label}>{t("Resolve","解決")}</p><p className="mt-1 text-body-sm text-kh-text-secondary">{t("Closes the discussion without changing the article.","結束討論，不改文章。")}</p></div>
      </div>
    </Figure>;
    case "tasks": return <Figure id={sectionId} title={t("Diagram · From a finished task to My Space","示意圖 · 從完成的任務到 My Space")} note={t("Results stay in your My Space; Verification is agent-reported, not certified by Linkwell.","結果只留在你的 My Space；Verification 是代理回報，不是 Linkwell 認證。") }>
      <Flow steps={[
        {title:t("Finish in the agent","在代理完成任務"),detail:t("Claude Code or OpenCode","Claude Code 或 OpenCode")},
        {title:"/hub-export",detail:t("The agent writes the summary","代理整理結構化結果")},
        {title:t("CLI uploads","CLI 上傳"),detail:t("One configured binding","用已設定的 binding")},
        {title:"Tasks detail",detail:t("Read, switch revision, archive","閱讀、切換版本、封存")},
      ]}/>
      <p className="flex items-start gap-2 border-t border-kh-border pt-3 text-body-sm text-kh-text-secondary"><Check className={icon} aria-hidden="true"/>{t("Only completed tasks; the token is shown once at setup.","只有完成的任務；token 在設定時只顯示一次。")}</p>
    </Figure>;
    default:return null;
  }
}
