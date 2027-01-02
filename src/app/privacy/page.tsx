import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy and data | Knowledge Hub",
  description: "Where your notes live, who can see them and how to export or delete an account.",
  referrer: "no-referrer",
};

const contact = "https://github.com/mike840609/knowledge-hub/issues/new?" + new URLSearchParams({
  title: "Request for a private contact",
  body: "Please provide a private channel for a data question. No account details are included.",
});
const link = "kh-focus-ring rounded-sm text-kh-link underline underline-offset-4";

const english = [
  ["Trying the demo", "Use fictional notes. The demo saves edits in this tab’s session storage. Access expires after 24 hours. The demo clears expired data when it is running or when you next open it. Exit demo clears the copy after confirmation. Closing the tab normally ends the session, though a browser can restore tabs. Signing in opens a separate workspace. Guest edits do not transfer."],
  ["Signing in with Google", "Google provides an account identifier and basic profile information, including your name and email. The Hub stores a link to that identifier and a display name. If your name is missing, the part of your email before @ can become your display name. A session cookie keeps you signed in for up to seven days and can renew when you visit. Signing in does not grant access to Gmail or Google Drive."],
  ["Notes and sharing", "MariaDB stores notes, imported content, uploaded images, drafts saved to your account, version history, sharing settings, discussions, feedback and activity used for workspace features. Your browser also keeps local drafts and preferences. People you give access to can read shared content. Anyone with an active public link can open it. Shared pages and discussions can show your display name. Other signed-in users can find your name and Hub identifiers when choosing recipients or mentioning people. Connected agents can exchange data within the permissions you grant."],
  ["Export and deletion", "In Home, open ⋯ to download a Markdown ZIP of saved notes and their uploaded images. Export before deleting. Signing out leaves your data on the server. Archiving a note or removing an image link can leave earlier copies in history.",
    "To remove a Google-linked Hub account, open your name in the sidebar, select Delete account… and type DELETE. This permanently removes your personal workspace and profile from the live database. Your Google account and original local files are unaffected. Signing in again starts a new workspace. If you have multiple sign-in methods or are the last owner of a legacy Team, ask the operator for help."],
  ["What can remain", "Other people’s workspaces, shared history, quotations and downloaded files may remain. A deleted participant can appear as “Deleted account”. Clear site data on other devices if needed. Backups and service logs have separate retention periods set by the operator and providers. Ask the operator for current details before storing sensitive information."],
  ["Self-hosted installations", "The person or organization running your installation controls the database, logs and backups. Ask them about access, retention and deletion. The default single-user installation shares one identity across browsers. A different name at the password prompt does not create a private account."],
] as const;

const chinese = [
  ["免登入試用", "請使用虛構資料。訪客儲存的變更保留在目前分頁的工作階段儲存空間。試用期限為 24 小時。到期時若試用頁面未執行，會在下次開啟時清除過期資料。選 Exit demo 並確認就會清除這份副本。關閉分頁通常會結束工作階段，但瀏覽器有可能還原分頁。登入後會開啟獨立工作區，試用內容不會轉移。"],
  ["使用 Google 登入", "Google 提供帳號識別碼、姓名與電子郵件等基本資料。本站會保存識別碼與 Hub 帳號的對應關係和顯示名稱。若缺少姓名，可能用電子郵件中 @ 前的文字作為顯示名稱。登入 Cookie 有效期最長七天，造訪時可能續期。登入不會授權本站讀取 Gmail 或 Google 雲端硬碟。"],
  ["筆記與分享", "MariaDB 儲存筆記、匯入內容、上傳的圖片、帳號草稿、版本歷史、分享設定、討論、回饋與工作區功能需要的活動紀錄。瀏覽器也會保留本機草稿和偏好。獲授權的讀者可查看分享內容，持有效公開連結的人都能開啟該連結。分享頁面和討論可能顯示你的名稱。其他已登入使用者在選擇分享對象或提及他人時，可搜尋到你的名稱與 Hub 識別碼。連接的程式助理可依你授予的權限交換資料。"],
  ["匯出與刪除", "刪除前，先從 Home 右上角的 ⋯ 下載包含已儲存筆記及其上傳圖片的 Markdown ZIP。登出後資料仍會保留在伺服器。封存文章或移除圖片連結後，歷史版本仍可能保留舊內容。",
    "要刪除用 Google 登入的 Hub 帳號，請點側邊欄下方的名稱，選 Delete account…，輸入 DELETE 並確認。個人工作區和個人檔案會從線上資料庫永久移除。Google 帳號與本機原始檔不受影響。再次登入會建立新的工作區。若你有多種登入方式或是舊 Team 工作區的最後一位擁有者，請洽管理者協助。"],
  ["可能保留的資料", "其他人的工作區、共享歷史、引用文字與已下載的副本可能保留。已刪除的參與者可能顯示為「Deleted account」。必要時請清除其他裝置上的網站資料。備份和服務日誌另有保留期限，由營運者與服務供應商設定。儲存敏感資料前，請向營運者確認現行安排。"],
  ["自行架設的站台", "自架站台由管理者或所屬組織管理資料庫、日誌和備份。請向該站管理者詢問存取、保存期限與刪除方式。預設單人安裝在不同瀏覽器上共用一個身分。在密碼提示中輸入不同名稱，仍會進入同一個帳號。"],
] as const;

export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const zh = (await searchParams).lang === "zh-TW";
  const sections = zh ? chinese : english;
  return (
    <main lang={zh ? "zh-Hant" : "en"} className="mx-auto min-h-dvh w-full max-w-2xl px-5 py-8 text-kh-text sm:py-12">
      <nav className="mb-8 flex items-center justify-between gap-3 text-body">
        <Link href="/" prefetch={false} className={link}>Knowledge Hub</Link>
        <a href={zh ? "/privacy" : "/privacy?lang=zh-TW"} hrefLang={zh ? "en" : "zh-TW"} className={link}>{zh ? "English" : "繁體中文"}</a>
      </nav>
      <h1 className="text-display font-semibold">{zh ? "隱私與資料" : "Privacy and data"}</h1>
      <p className="mt-2 text-body text-kh-text-muted">{zh ? "更新於 2027 年 1 月 2 日" : "Updated January 2, 2027"}</p>
      <div className="mt-7 space-y-7 text-body leading-6">
        {sections.map(([title, ...paragraphs]) => (
          <section key={title} className="space-y-2">
            <h2 className="text-title font-semibold">{title}</h2>
            {paragraphs.map(text => <p key={text}>{text}</p>)}
          </section>
        ))}
        <section className="space-y-2 border-t border-kh-border pt-6">
          <h2 className="text-title font-semibold">{zh ? "公開站與聯絡方式" : "Public site and contact"}</h2>
          <p>{zh
            ? "專案維護者 mike840609 在 Vercel 代管 knowledge-hub-pied.vercel.app。Vercel 處理網頁請求，可能記錄 IP 位址、時間和請求路徑。Google 處理 Google 登入。站台管理者和代管服務可能因維運、備份與支援而存取資料。"
            : "Project maintainer mike840609 hosts knowledge-hub-pied.vercel.app on Vercel. Vercel handles page requests and may log IP addresses, times and request paths. Google handles Google sign-in. Site administrators and service providers may access data for operations, backups and support."}</p>
          <p>{zh ? "若無法登入刪除帳號，或想詢問公開站的資料處理方式，請" : "For a data question or help deleting an account you cannot access, "}
            <a className={link} href={contact} rel="noreferrer">{zh ? "在 GitHub 索取私人聯絡管道" : "request a private contact on GitHub"}</a>
            {zh ? "。這是公開議題，請保留預填文字，不要填寫個資、帳號、筆記或分享連結。" : ". The request is public. Leave the prefilled text unchanged. Keep account details, notes and share links out of the issue."}</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <a href="https://policies.google.com/privacy" rel="noreferrer" className={link}>{zh ? "Google 隱私權政策" : "Google privacy policy"}</a>
            <a href="https://vercel.com/legal/privacy-policy" rel="noreferrer" className={link}>{zh ? "Vercel 隱私權政策" : "Vercel privacy policy"}</a>
          </p>
        </section>
      </div>
    </main>
  );
}
