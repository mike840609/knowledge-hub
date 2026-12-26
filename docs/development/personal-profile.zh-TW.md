# 個人統計儀表板

[English](personal-profile.md) | **繁體中文**

預設個人模式的 `Insights` 位於 `/profile`，啟用 Team 工作區時位於 `/w/{workspaceId}/profile`。Home 是閱讀與檢索入口：列出草稿、最近文件、討論與收藏，Search 與 Create document 就在手邊，不重複顯示統計。詳細統計放在 Insights，以標題與期間選擇器開頭，不重複身分 header。Team 工作空間與其他使用者的 Personal 工作空間都無法存取這些統計及其明細頁。

## 計數定義

- Articles：active source 中已發布的文件；排除草稿與封存。
- Synced folders：active Folder Sync sources，包含空資料夾。
- Favorites：目前使用者在 active 已發布文章中的收藏。
- Unread updates：不重複的 active synced documents，其目前 revision 的永久 Added／Updated journal event 比使用者的已讀 revision 更新。單純移動與沒有 journal entry 的舊匯入不產生未讀事件。
- Knowledge 包含 Hub 筆記和上傳的 Markdown。Agent 涵蓋 `AGENT_DOCUMENTS` 來源。Folder Sync 涵蓋已套用的資料夾匯入。
- 閱讀覆蓋率以目前有效的文件為母數，曾開啟任一版本就算一次。從未開啟的 Agent 文件清單也採用相同的歷來閱讀紀錄。
- Archived：已發布且封存、或屬於封存 source 的文件，每份只計一次。
- Recent changes 依台北時間計算含今天在內的 7 或 30 個日曆日。每個動作各自統計不重複的文件，每日新增圖採用期間內首次新增日期。Knowledge 和 Agent 依建立時間、初版後的儲存版本和目前的文件封存時間統計。還原文件會清除封存時間。Folder Sync 依已套用同步的變更紀錄統計。
- Agent insights 依寫入時回報的 Agent 名稱分組，未提供名稱的紀錄歸入 Unspecified。多個 Agent 更新同一篇文件，更新總數只計一次。手動編輯 Agent 來源的文件只列入 Recent changes。任務成果另行管理。
- Sync outcomes：每個 active folder 最近一次已完成的 Applied／Failed attempt。Previewed runs 不取代完成結果。
- Awaiting Apply：目前使用者尚未過期、ready、沒有 blocker 的 previews。既有 source 必須仍為 active，且符合 preview 的 source version；也包含首次匯入 preview。

Knowledge sources 採用最大餘數法，讓有文件時的整數百分比合計為 100%，餘數相同時依圖例順序分配。閱讀覆蓋率則以各來源的文件數為分母。

滑鼠移到 Daily additions 的長條上或用鍵盤聚焦，即可查看三種來源的數量。方向鍵可以切換日期。Agent 貢獻條以各 Agent 中最大的新增與更新合計為基準。同一篇文件若在期間內先新增再更新，兩個區段都會計入。

Synced folders 顯示最大的三個資料夾，加上其他資料夾的合計與最後成功同步時間。明細頁使用 UUID keyset pagination，每頁 50 篇文章或來源，顯示目前已存文件。缺少永久 change records 的舊同步會明確標示。

每次 repository response 使用一個 SQL statement，讓合計、分布與分頁項目在並行同步時共用 InnoDB read view。查詢只讀 metadata 與 journal records，不讀整份 Markdown。無需 migration 或新增依賴。

## 驗證

`tests/integration/personal-profile.test.ts` 涵蓋 owner 隔離、Team 拒絕、計數定義、source 封存、未讀 revisions、私人與過期 previews、legacy journals、分頁與並行寫入。

`tests/e2e/personal-profile.spec.ts` 涵蓋真實匯入、收藏、閱讀更新並透過導覽返回、明細、期間選擇、重新整理、偏好、亮色／暗色／行動版及 Team 存取拒絕。設定 `KM_PROFILE_SCREENSHOTS` 可將桌面與行動版截圖寫入指定目錄。
