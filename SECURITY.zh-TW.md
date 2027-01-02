# Security

[English](SECURITY.md) | **繁體中文**

Knowledge Hub 目前持續開發，尚未承諾獨立的長期維護版本。安全性修正以 repository 的最新開發版本為優先；部署者應追蹤更新並檢查依賴的安全公告。

## 私下回報漏洞

請勿在公開的 Issue 或 PR 張貼漏洞細節、憑證或私人筆記。

1. 若此專案有提供 [GitHub 私下漏洞回報](https://github.com/mike840609/knowledge-hub/security/advisories/new)，請透過該表單回報。
2. 若表單無法使用，請[以公開 Issue 索取私下聯絡方式](https://github.com/mike840609/knowledge-hub/issues/new?title=Private%20security%20contact%20request&body=Please%20provide%20a%20private%20reporting%20channel.)，保留預填的標題與內容即可。取得私下管道後再提供細節。

回報請包含受影響版本／commit、重現步驟、預期與實際行為、影響範圍，以及可使用合成資料驗證的案例。專案尚未承諾固定回覆或修復期限。

## 部署注意事項

- **Local 僅供私人使用。** 除開發與測試外，正式環境的 Local 覆寫僅適用於[單人 Compose](docs/deployment.zh-TW.md#docker-compose) 及[限制存取的私人單人 Vercel 站台](docs/operations/vercel-layerbase.zh-TW.md)。站台密碼驗證會忽略使用者名稱。知道密碼的人都會取得相同身分與擁有者權限。Compose 請維持本機綁定，個人遠端存取可使用 SSH 通道。
- **多人服務須逐一驗證身分。** 請選用 Google 登入或可信任的公司 SSO session reader，移除 Local 覆寫與站台密碼。使用 HTTPS、獨立的資料庫憑證、加密備份及演練過的復原流程。請勿在正式環境使用範例憑證或測試設定。
- **保護 My Space。** 應用程式只支援個人空間，舊 Team 空間已無法存取。伺服器須逐次驗證存取及操作權限，不能憑組織屬性或文件 ID 授權。
- **確認每個分享連結的對象與範圍。** 任何持有有效公開連結的人都能讀取已存內容及引用的圖片。分享資料夾或來源會開放所選筆記以外的內容。限制讀者時請指定收件人，並撤銷不再使用的連結。分享路徑、健康檢查、範例檔案、CLI 下載和特定 Agent API 豁免站台密碼。分享及 Agent 憑證有[各自的驗證規則](docs/operations/vercel-layerbase.zh-TW.md)。
- 日誌、截圖與回報中的 token、身分資料及私人 Markdown 內容應先移除。
