# Contributing to Knowledge Hub

[English](CONTRIBUTING.md) | **繁體中文**

歡迎提交 bug report、文件修正、測試與功能改善。參與討論時請尊重彼此，聚焦可重現的行為與具體建議。

## 第一次貢獻

1. 從[開放中的入門任務](https://github.com/mike840609/knowledge-hub/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)找可認領的工作。範例包括[示範搬移後仍能辨識同一篇範例筆記](https://github.com/mike840609/knowledge-hub/issues/618)與[測試截圖導覽的鍵盤操作](https://github.com/mike840609/knowledge-hub/issues/619)。確認 Issue 狀態、留言和相關 PR 後，再留言說明做法。清單若暫時空白，也歡迎提交小幅文件修正。
2. Fork 專案，將自己的 fork 複製到本機，從上游最新的 `main` 建立分支。如果需要執行應用程式，請參閱[入門指南](docs/getting-started.zh-TW.md)。
3. 一次處理一個小改動。修改文件時請預覽中英文兩版。修改程式碼時先執行 Issue 提到的測試，再依下方說明驗證。
4. 向 `mike840609/knowledge-hub:main` 開 PR，連結對應 Issue 並說明驗證結果。範例和截圖請使用虛構資料。

如有安裝問題或想分享使用流程，歡迎[提供回饋](https://github.com/mike840609/knowledge-hub/issues/new?template=feedback.yml)。

## 回報問題與建議

請在 [GitHub Issues](https://github.com/mike840609/knowledge-hub/issues) 說明：

- 問題或使用情境，以及預期與實際行為。
- 重現步驟、作業系統、瀏覽器版本、安裝方式（單人 Compose、本機開發或代管）與應用程式版本或 commit。直接執行時也請附上 Node.js 版本。
- 必要的錯誤訊息與截圖；移除密碼、token、個人資訊及非公開內容。

安全性漏洞請依 [SECURITY.md](SECURITY.md) 私下回報。較大的功能或資料模型變更，建議先開 issue 討論需求與相容性。

## 本機開發

依 [入門指南](docs/getting-started.zh-TW.md) 完成環境設定，從自己的 fork 建立功能分支。維持既有模組分層；HTTP 與 UI 應透過 application services 存取 domain，並遵守 Workspace policy 與 Source ownership 規則。

## 開發與測試

```bash
make verify            # 單元測試、TypeScript、lint 與 build
make test-integration  # 在隔離資料庫上執行 MariaDB 整合測試
make test-e2e          # 在隔離資料庫上建置 production 並執行 Playwright
# 正式版建置完成後，無需資料庫即可驗證 Google 登入頁的訪客體驗
npx playwright test -c tests/demo/playwright.config.ts
```

`make help` 列出所有指令。完整指令表、測試資料庫、E2E 模式與報告見[本機設定與驗證](docs/development/local-setup.zh-TW.md#make-指令)；工具鏈細節（[本機 pnpm](docs/development/maintainers.zh-TW.md#本機-pnpm)、[Next.js patch](docs/development/maintainers.zh-TW.md#nextjs-patch)、[Mermaid 版本](docs/development/maintainers.zh-TW.md#mermaid-版本)）見[維護者指南](docs/development/maintainers.zh-TW.md)。

## Pull Request

1. 保持變更聚焦，更新受影響的文件；行為變更補上有意義的測試。
2. 執行 `make verify`。涉及資料庫、授權、匯入或 migration 時執行 `make test-integration`；涉及使用者流程時執行對應 E2E。
3. 描述問題、變更後行為、測試結果與部署／migration 注意事項。未能完成的檢查請清楚註明。
4. 不提交 `.env`、憑證、資料庫 dumps、個人資料或測試產物。

資料庫升級需考慮既有資料與 readiness gates；公開 API 或資料匯出格式的變更需交代相容性。

提交貢獻即表示你有權提供該內容，並同意以本專案的 [MIT License](LICENSE) 授權。第三方程式碼或素材請保留必要的來源與授權聲明。

## 文件語言

專案文件以英文為主。每份 Markdown 指南都有同目錄的 `*.zh-TW.md` 中文版本，並在標題下方提供雙向語言連結。修改文件中的行為說明時，請同步更新兩版。翻譯時保留指令、識別字、測試輸入與歷史驗證結果。`tests/fixtures/` 內的 Markdown 是測試資料，不適用此慣例。

請遵守[社群行為準則](CODE_OF_CONDUCT.md)。

[瀏覽適合首次貢獻的議題](https://github.com/mike840609/knowledge-hub/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)。
