# 文件連結索引 — 上線程序

[English](document-link-index-rollout.md) | **繁體中文**

適用於 migration `012-document-link-index` 及讀取此索引的功能（backlinks、link graph）。設計文件：[`personal-workspace-knowledge-graph-design`](../superpowers/specs/2026-09-29-personal-workspace-knowledge-graph-design.md) §7。

## 變更內容

Migration 012 新增 `knowledge_link_index` 與 `knowledge_document_links` 兩張表。它們是**衍生資料**，可隨時從 revisions 重建，不用來決定存取權。清空它們只改變顯示的關係，不改變可存取的文件。

新 revisions 會自行建立索引：四個 writers（Hub create／revise、folder-sync project document／revision）都在寫入 revision 的同一交易中取代文件 edges。**Migration 前已存在的文件沒有 index row**；migration 不能寫入資料，因此必須執行一次修復腳本。

## 順序

```text
1. npm run db:migrate                      # 新增空表；若有未建立索引的文件會顯示提示
2. npm run db:reindex-document-links       # 或 make db-reindex-links
3. 部署／啟用讀取索引的版本
```

在 Vercel 上，production build 會在 build 成功後依序自行執行步驟 1、2（`scripts/vercel-build.mjs`；`KM_REINDEX_ON_BUILD=0` 可關閉步驟 2）。步驟 2 失敗只會警告、不會阻擋發布，此時請手動執行（[deploy link reindex spec](../superpowers/specs/2026-12-09-deploy-link-reindex-design.md)）。

請在 production build log 確認出現 `vercel-build: repairing the link index.`，接著顯示 `Link index up to date: N document(s) indexed, 0 skipped.`。出現 `link index repair did not finish` 或 `failed and still stale` 不代表修復完成；排除錯誤後使用該發布版本在安全的環境中設定 `KM_DB_URL="<direct URL>"`，執行 `npm run db:reindex-document-links`，確認結束狀態為 0。

自架 Compose 請執行 `make upgrade`：新版應用健康後，會在應用容器內執行連結索引修復。若直接使用 `bash scripts/self-host.sh up` 升級，請在新版健康後手動執行 `make reindex-links`；不要對 Compose 安裝使用本機開發的 `make db-reindex-links`。請參閱[單人自架的備份、復原與升級](self-hosting.zh-TW.md#修復連結索引)。修復指令須以 0 結束、顯示 `Link index up to date: ...`，且無 `failed and still stale`，才算成功。

初次上線 migration 012 時，步驟 1、2 可在部署新版前執行，因為 migration 012 之前的版本不讀寫這些表；抽取規則版本更新時則有下方說明的版本過渡時段。

## 修復腳本

`npm run db:reindex-document-links [-- --target dev|test|e2e] [-- --batch-size N]`

- **冪等、可恢復。** 只索引缺少 index row、來自舊 revision 或舊規則版本（`LINK_EXTRACTOR_VERSION`）的文件。重跑會顯示 `0 document(s) indexed`。
- **可與流量並行。** 每份文件使用獨立交易：鎖住文件，在鎖內讀取 current revision 並取代 edges。執行中到達的 save 會等鎖後自行索引；腳本不會用舊 revision 的 links 覆寫新版。
- **單一文件失敗不會中斷其他文件。** 會記錄並計為 failed，繼續處理後續文件，最後以非零 exit 結束；該文件保持 stale，直到之後某次執行成功。
- **可選的時間上限。** 設定 `KM_REINDEX_TIMEOUT_MS` 時，腳本會在該毫秒數自行停止，保留已索引的部分，並以非零 exit 結束。production build 一律會設定（未設定時為 15 分鐘）。
- **包含全部文件與封存文件**，所以還原不需額外 index write。
- 每篇成本為一次 Markdown parse 與三個 statements；數千篇筆記約需數秒至一分鐘。

## 尚未執行時的使用者體驗

Backlinks 與 graph 只讀**有效** index rows。腳本執行前，缺少索引的文件計為 stale，UI 顯示 "Link index is updating (N documents)"，避免將空清單誤認為事實。Outgoing links 與目錄不依賴索引，可立即使用。

## 抽取規則變更

同一變更需增加 `src/modules/knowledge/domain/document-links.ts` 的 `LINK_EXTRACTOR_VERSION`。所有舊版本 rows 會被新版讀為 stale，再由同一腳本更新。請在部署的同一發布時段執行，不要留作事後清理；Vercel 由 production build 執行，自架 Compose 由 `make upgrade` 在新版健康後執行（直接以 `self-host.sh up` 升級則須手動執行 `make reindex-links`）。

Vercel 在 promotion 前重建的新版索引，可能暫時被仍提供流量的舊版讀為 stale；舊版在修復與 promotion 之間儲存的文件也可能再次寫入舊版索引。待新版啟用、舊版 writers 停止後，使用同一發布版本重跑修復並確認成功，必要時再重跑，直到沒有 stale rows。此過渡只影響衍生索引，不影響文件內容或存取權。

## 新增寫入 revision 的路徑

必須在同一交易呼叫 `repositories.links.replaceForDocument(...)`。`tests/unit/link-index-write-points.test.ts` 會在 source file 插入 revisions 卻未同步索引時失敗。遺漏不會默默顯示錯誤關係，文件會顯示 stale，但仍是缺陷。

## 回滾

不需刪表。Migration 012 之前的版本忽略這些表；已使用索引的舊版會排除不同規則版本的資料列，若回滾應用需對實際啟用的版本執行其修復腳本。資料庫 migration 回滾請遵守部署手冊，不要讓舊版應用直接連上不相容的 schema。若必須移除，所有資料皆可重建：依序執行 `DROP TABLE knowledge_document_links; DROP TABLE knowledge_link_index;`，並從 `schema_migrations` 移除 version 12。
