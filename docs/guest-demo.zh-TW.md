# 體驗訪客 Wiki

[English](guest-demo.md) · **繁體中文**

在登出狀態[開啟訪客示範](https://knowledge-hub-pied.vercel.app/demo)，或在 Google 登入頁選擇 **Explore demo**，就能直接探索虛構團隊 Coastline 的步道指南 Wiki。每個訪客都能編輯自己的副本，無須建立帳號。

![Coastline Wiki 首頁，包含三條步道、文件樹、知識圖譜及反向連結](images/2027-01-02-guest-demo/after-wiki-desktop.png)

[觀看訪客如何建立並連結頁面](images/2027-01-02-guest-demo/guest-wiki.mp4) · 18 秒無聲示範

## 從步道追到實地紀錄

1. 在首頁表格開啟 **Lighthouse loop**，再點選 **Field research**，看看團隊為什麼決定支援離線地圖。
2. 在 **Backlinks** 選擇 **Lighthouse loop** 回到原本的步道頁面。手機上的反向連結位於文件末端。
3. 搜尋 `breakwater` 找到缺少路標的位置。在手機上，點選左上角的選單即可搜尋或瀏覽資料夾。
4. 開啟 **Knowledge graph**，選擇 **Launch plan** 查看發布清單。

## 動手編輯

在 **Launch plan** 選擇 **Edit**，勾選一項任務。點選 **Markdown** 檢視原始碼，切回 **Blocks** 繼續編輯，完成後選擇 **Save**。

![在區塊編輯器中編輯發布計畫](images/2027-01-02-guest-demo/after-editor-desktop.png)

想試試自己建立連結，可以選擇 **New document** 並輸入標題。在內文的空白行輸入 `/h2`，選擇 **Heading 2** 後寫下小標題。按 Enter 換行並輸入 `[[Launch`，從建議清單選擇 **Launch plan**，然後儲存。點選新頁面裡的連結，就能在 **Backlinks** 看到剛才那篇文件，知識圖譜也會同步更新。

在手機上，輕觸內文即可叫出[格式工具列](images/2027-01-02-guest-demo/after-editor-phone.png)。點選斜線按鈕即可開啟[區塊選單](images/2027-01-02-guest-demo/after-blocks-desktop.png)。使用鍵盤時，按 Ctrl+/ 或 ⌘/ 切換模式，按 Ctrl+Enter 或 ⌘+Enter 儲存。若區塊編輯器無法載入，仍可繼續編輯 Markdown。

## 這個分頁會保留什麼

- 儲存的內容只會留在目前分頁的 `sessionStorage`，從首次開啟起最多保留 24 小時。重新整理不會延長期限。選擇 **Exit demo** 並確認後，系統會清除副本。休眠中的分頁會在喚醒時檢查期限。
- 重新整理前請先儲存。若瀏覽器儲存失敗，畫面會顯示警告。重新整理後只能還原上次成功儲存的版本。每個副本含範例在內最多 30 篇文件，每篇以 UTF-8 計算的 Markdown 上限為 32 KiB。
- 建議使用範例文字。訪客模式不提供檔案上傳、圖片載入、開啟貼上的網址、分享或存取私人工作區的功能。Wiki 連結建議只會列出這份副本裡的文件。
- 選擇 **Sign in** 會在另一個分頁開啟登入頁，讓你開始使用正式工作區。訪客編輯的內容會留在原本的分頁。若有想保留的文字，請在示範到期前複製 Markdown。

使用 [Google 身分提供者](operations/vercel-layerbase.zh-TW.md#google-demo-login)的部署才會提供訪客模式。已登入的訪客會回到自己的工作區。
