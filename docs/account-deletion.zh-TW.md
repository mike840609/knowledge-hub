# 刪除 Knowledge Hub 帳號

[English](account-deletion.md) · **繁體中文**

## 使用 Google 登入時自行刪除帳號

**刪除後無法復原。** 請先另存想保留的內容。所有使用你分享連結的人都會失去存取權。Google 帳號和電腦上用來匯入的原始檔案都會保留。

1. 開啟 **My Space**。使用手機時，請先開啟選單。
2. 在側邊欄底部選取你的姓名，再選 **Delete account…**。核對姓名並閱讀警告。選 **Cancel** 或按 Esc 即可取消。
3. 輸入大寫的 `DELETE`，再選 **Delete account**。刪除完成後會回到登入頁。日後再次使用 Google 登入時，系統會建立全新的空白 Hub 帳號。

![登入後的帳號選單，Delete account 位於 Sign out 上方](images/2027-01-02-account/after-desktop-menu.png)

![確認視窗顯示帳號名稱、資料保留提醒及確認文字](images/2027-01-02-account/after-desktop-confirmation.png)

[手機版選單](images/2027-01-02-account/after-mobile-menu.png) · [手機版確認視窗](images/2027-01-02-account/after-mobile-confirmation.png)

如果在其他分頁切換了帳號，請重新整理頁面並確認目前的登入身分。如果刪除時連線中斷，伺服器可能已完成刪除。請先查看登入狀態，或請維運人員查驗原本的 Hub 使用者 ID，再決定是否重試。重新登入可能會建立新帳號。

## 會刪除哪些資料

Hub 以單一資料庫交易從線上資料庫移除下列資料。

- 個人資料、登入身分連結、成員資格、個人設定、問題回報、閱讀紀錄與已儲存的分享。
- My Space 內的封存項目、筆記、草稿、歷史版本、匯入檔案與預覽、圖片檔、索引、分享連結、授權、討論，以及其他人儲存的相關分享紀錄。
- 任務結果、歷史版本、搜尋資料、匯出連線及 API 憑證。請一併移除本機保存的憑證副本。
- 你在其他人分享內容中的留言文字、追蹤、提及、邀請提案及具名存取權。所有裝置上原有的登入工作階段都會失去存取權。

## 可能保留的資料

- 其他人的工作區、筆記、回覆及共同歷史紀錄仍會保留。已移除的留言會留下位置，以便閱讀回覆。必要的歷史作者欄位會改用共用的 **Deleted account** 標記。團隊內容及已存入保留版本的圖片會留在原工作區。
- 引文、匯出或下載的副本、電腦上的檔案和其他系統中的副本仍由持有人管理。
- 執行刪除的瀏覽器會嘗試清除該帳號的草稿、搜尋、範本、資料夾存取控制代碼和圖表快取，並通知使用相同帳號的其他分頁離開。伺服器無法清除離線裝置、瀏覽紀錄、受限的儲存空間或所有舊快取。未記錄帳號的舊版未送出留言會保留到分頁工作階段結束。登入後的編輯器不會讀取這些草稿。請關閉舊分頁，並視需要清除其他瀏覽器設定檔的網站資料。清除全部網站資料會影響共用該設定檔的所有人。
- 備份及維運日誌依服務維運方的政策保留。請向維運人員確認實際期限。刪除帳號時不會立即改寫既有備份。

## 自架服務與公司帳號的維運程序

Local 與公司單一登入（SSO）部署不提供網頁刪除功能。共用網站密碼可能代表多位使用者。這項程序應由具備資料庫存取權的受信任維運人員執行。無法再登入的 Google 帳號也適用。同時連結多個登入提供者的帳號也需要由維運人員核對身分並刪除。

1. 私下驗證申請人及正確的 **Hub 使用者 UUID**，確認資料庫和環境。若使用共用的 Local 身分，刪除會清空整個共用 My Space。請先與所有受影響的人確認資料歸屬。若目標帳號是某個 Team 的最後一位擁有者，請先直接指派另一位擁有者。
2. 停用目標帳號的登入及自動建帳功能。透過身分提供者撤銷 SSO 工作階段。停止所有應用程式執行個體、背景工作及傳送資料的代理程式。Google 部署在維護期間應暫停接受請求。MariaDB 請保持運作。確認程式及資料庫至少已升級到遷移版本 `043`。此版本保留全零 UUID 作為共同歷史紀錄的標記。如有既有使用者 ID 或員工編號使用此值，請先處理衝突再升級。
3. 先執行預覽。核對資料庫、UUID、員工編號、顯示名稱及個人工作區 ID。預覽含有個人資料，請勿寫入共用日誌。從未開啟過 My Space 的帳號可能還沒有個人工作區。
4. 在受信任的互動式終端機加入 `--apply` 執行。再次核對目標，依畫面提示完整輸入 `DELETE <Hub UUID> FROM <資料庫名稱>`。工具拒絕管線輸入。輸入不符時不會變更資料。
5. 再次執行預覽。預期訊息為 **No account has that Hub ID**，結束碼為非零。資料庫連線失敗並不能證明刪除成功。請在重啟前查明非預期結果。請保持外鍵檢查啟用。若資料參照發生衝突，或刪除後團隊將失去最後一位擁有者，系統會回復整筆交易。

### 標準 Docker Compose 部署

請在安裝目錄使用原本的部署設定與已升級的應用程式映像檔。資料庫仍留在私人網路。下例使用 Local 的預設 UUID。若曾變更設定，請換成實際的值。

```bash
bash scripts/self-host.sh compose stop app
hub_id=0199f000-0000-7000-8000-000000000001
bash scripts/self-host.sh compose run --rm --no-deps app node /app/delete-account.mjs --database knowledge_hub --user-id "$hub_id"
bash scripts/self-host.sh compose run --rm --no-deps app node /app/delete-account.mjs --database knowledge_hub --user-id "$hub_id" --apply
bash scripts/self-host.sh compose run --rm --no-deps app node /app/delete-account.mjs --database knowledge_hub --user-id "$hub_id"
```

若服務將退役，請保持停機。若要建立新的 Local 帳號，請先更新受保護的 `.env.self-hosted` 中的 `KH_SITE_PASSWORD`，設定全新的 `KH_LOCAL_ID` UUID 和未使用過的 `KH_LOCAL_EMP_ID`。確認 shell 環境變數沒有覆寫這些值。沿用原設定會重新建立相同身分。接著以 `bash scripts/self-host.sh up --no-build --pull never` 重新啟動。詳見[自架服務指南](operations/self-hosting.zh-TW.md)。

### 從原始碼部署

請使用已安裝相依套件且與部署版本相同的程式碼，並指定正確的私人資料庫設定。工具會優先使用 `KM_DB_URL`，未設定時才使用一般的 `KM_DB_*` 設定。除了資料庫名稱，也請核對主機。若使用代管資料庫，請直接連線並驗證憑證。請勿在命令列中寫入密碼。

```bash
node_modules/.bin/tsx scripts/db/delete-account.ts --database "$database" --user-id "$hub_id"
node_modules/.bin/tsx scripts/db/delete-account.ts --database "$database" --user-id "$hub_id" --apply
```

請持續停用舊身分。重啟公司 SSO 前，請從明確設定的 `KM_COMPANY_SSO_ROLLOUT_USER_IDS` 名單中移除已刪除的 UUID。查無使用者會導致啟動檢查失敗。名單留空時會涵蓋現有的所有 Hub 使用者，移除最後一筆前請確認適用範圍。若要繼續使用 Local 登入，請先更換 `KM_SITE_PASSWORD`、`KM_LOCAL_ID` 及 `KM_LOCAL_EMP_ID`，再重新啟動。

### 備份與還原

限制備份的存取權，依公告時程淘汰備份。舊備份仍存在時，請妥善保護與保留履行刪除要求所需的最少紀錄。對於使用者自行刪除的帳號，請將 `users` 資料表中已提交的刪除事件記入備份集以外的受保護清單。只需保留 Hub 使用者 ID 和刪除時間，排除全零的歷史標記。應用程式不會保留個人的刪除日誌。如果仍可存取線上資料庫，請在離線環境比對其 Hub 使用者 ID 與待還原備份中的 ID，再依部署紀錄查證差異。若無法確認刪除歷程，請讓還原副本保持離線。

開放存取還原後的資料庫前，請先套用最新遷移，在離線狀態下依原始 Hub 使用者 ID 重新執行備份之後的刪除，驗證結果，並撤銷還原的舊憑證。最後一份相關備份到期後，請移除不再需要的紀錄。
