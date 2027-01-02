# Knowledge Hub 文件

[English](README.md) · [繁體中文](README.zh-TW.md) · [Knowledge Hub](../README.zh-TW.md)

## 選擇指南

- [入門指南](getting-started.zh-TW.md) — 安裝並匯入範例知識庫。
- [比較工具與遷移](comparison.zh-TW.md) — 選擇工作方式，從 Markdown、Obsidian、Notion 或其他 Wiki 搬移筆記。
- [功能](features.zh-TW.md) — 了解編輯、連結、分享和匯出的限制。
- [AI Agent 與 CLI](task-export-setup.zh-TW.md) — 連接 Codex、Claude Code 或 OpenCode，審閱提案。
- [設定](configuration.zh-TW.md) — 依安裝方式查找環境變數與匯入限制。
- [部署](deployment.zh-TW.md) — 選擇私人單人 Compose 或能逐一驗證使用者的登入方式。
- [Compose 維運](operations/self-hosting.zh-TW.md) — 檢查容量、備份、演練復原與升級。
- [Vercel 與 Layerbase](operations/vercel-layerbase.zh-TW.md) — 開放使用前確認資料庫方案與登入流程。
- [疑難排解](troubleshooting.zh-TW.md) — 排查啟動、匯入和索引問題。
- [架構](architecture.zh-TW.md) — 了解資料模型與模組分層。
- [開發與測試](../CONTRIBUTING.zh-TW.md) — 執行測試與提交修改。

安裝遇到問題時，請[提供回饋](https://github.com/mike840609/knowledge-hub/issues/new?template=feedback.yml)，附上安裝方式及失敗的步驟。安全性問題請[私下回報](../SECURITY.zh-TW.md)。

## 維運與設計紀錄

專案文件以英文為主。每份專案 Markdown 指南都有相鄰的 `*.zh-TW.md` 中文版本，並在標題下方提供雙向語言連結。部分原本以英文撰寫的歷史文件，在中文閱讀導引下保留完整英文技術原文，並明確註明。歷史紀錄保存當時的技術背景；目前行為請以 canonical 文件為準。

- [操作文件](operations/) — 資料庫升級、部署與索引維護。目前應用程式僅支援個人 My Space。過去的 Team 上線說明僅供查閱歷史。
- [設計規格](superpowers/specs/)與[實作計畫](superpowers/plans/)：詳細行為契約與決策背景
- [驗證紀錄](superpowers/verification/)：各功能的測試與檢查證據
- [階段路線圖](superpowers/roadmaps/2026-09-10-knowledge-hub-phase-roadmap.md)、[動作模型](superpowers/specs/2026-09-21-action-model-spec.md)、[快捷鍵](superpowers/specs/2026-09-24-keyboard-shortcuts-design.md)、[列鍵盤操作](superpowers/specs/2026-10-02-row-keyboard-actions-design.md)，以及持續原地更新、不附日期的[前端設計語言](superpowers/specs/frontend-design-language.md)
- [目前的 canonical 文件](development/maintainers.zh-TW.md#目前的-canonical-文件)：定義各領域目前行為的設計規格與實作計畫

歷史設計與 roadmap 保存開發背景，可能包含尚未實作或已調整的構想。可用功能以目前原始碼與測試為準；[功能一覽](features.zh-TW.md)提供使用者入口。
