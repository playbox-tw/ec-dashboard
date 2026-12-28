# 蝦皮上傳原始檔 API（yc-raw-files）

同事在儀表板按「產生報表」成功後，這次用的原始檔會自動存到 Cloudflare KV，之後用 API 讀。
只讀寫這個 KV，不碰儀表板的資料庫，也不影響已上線的 `yc-profit-readonly`。

## 1. 部署（公司 Cloudflare 帳號，約 15 分鐘）

1. Storage & Databases → KV → 建立 namespace，名稱 `yc-raw-files`。
2. Workers & Pages → 建立 Worker，名稱必須是 `yc-raw-files`（儀表板程式寫死 `https://yc-raw-files.kelly-fc6.workers.dev`）。
3. 把 `raw-files-worker.js` 整份貼上、部署。
4. Settings → Bindings → 加 KV namespace：變數名稱 `RAW_KV`，選剛才那個。
5. Settings → Variables and Secrets → 加兩個 **Secret**：
   - `RAW_UPLOAD_KEY`（上傳碼，至少 16 字元）：給會上傳蝦皮報表的同事，每台電腦輸入一次。
   - `RAW_API_KEY`（讀取金鑰，至少 32 字元）：只給讀資料的程式。
   - 兩把不可以相同，也不要沿用淨利表 API 的金鑰。只用英文、數字和一般符號，不要有空白。
6. 開 `https://yc-raw-files.kelly-fc6.workers.dev/status?month=2026-12`，沒帶金鑰應該看到 `UNAUTHORIZED`；看到 `NOT_CONFIGURED` 表示第 4、5 步沒設好。

金鑰不要貼在聊天室、repo 或 Firestore。上傳碼外流：換掉 `RAW_UPLOAD_KEY`，同事再輸入一次新的。

## 2. 讀取

每個請求都帶標頭 `X-API-Key: <RAW_API_KEY>`，只有 GET。

| 路徑 | 用途 |
|---|---|
| `/status?month=2026-12` | 四個通路 × 上半月／下半月／整月，各有沒有、缺哪幾份 |
| `/raw?shop=好麻吉&month=2026-12&half=first` | 最新一批的檔案清單、缺少的報表、歷次版本 |
| `/raw?…&batch=<版本>` | 指定舊版本 |
| `/raw/table?batch=…&slot=…` | 解析後的全部列（JSON） |
| `/raw/file?batch=…&slot=…` | 原始檔，內容與上傳時相同 |

- `shop`：好麻吉、玩樂、森之旅、維克（也接受生活好麻吉、玩樂盒子、維克生活）。`half`：`first`、`second`、`full`。
- 後兩個路徑不用自己組，`/raw` 回傳的 `tableUrl`、`fileUrl` 直接接在網址後面。
- `slot`：`productList` 蝦皮商品清單、`salesRanking` 商品銷售排行、`adsReport` 蝦皮廣告報表、`selectionAds` 選品廣告（選填）、`groupAds-1`… 廣告群組（選填，可多份）。

`/raw/table` 的格式：
```json
{ "fileName": "檔名.xlsx", "sheets": [ { "name": "工作表", "headerRow": 0, "rowCount": 801, "rows": [["欄名1","欄名2"],["值","值"]] } ] }
```
`headerRow` 是欄名在第幾列（從 0 開始），認不出來是 `null`。CSV 的說明列、賣場廣告等沒有商品 ID 的列都保留；CSV 的值一律是文字。

## 3. 要知道的事

- 某期沒有保存過：`/raw` 回 404 `RAW_NOT_FOUND`；有保存但缺報表：列在 `missingReports`。不會補造。
- 功能上線前的檔案沒有存。要補存：在儀表板選好通路和期別、選檔，按「只保存原始檔，不產生報表」。🔴 不要重新產生報表，會蓋掉現有報表（含手動改過的廣告費）。
- 商品清單四個通路共用一份，所以各通路都會附同一份。
- 每次產生都存成新的一批，舊的不刪、不覆蓋。上傳到一半失敗的那批查不到。
- 剛上傳完最多可能要等約一分鐘才查得到最新的。
- 單一原始檔上限 10 MB。
- 免費額度：儲存 1 GB、每天寫入 1,000 次（一次產生約 7～15 次）。用量看 KV 的 Metrics。
- 目前靠上傳碼防止外人塞檔。#381 上鎖後改成登入憑證。

## 4. 錯誤

| 狀態 | code | 意思 |
|---|---|---|
| 400 | `BAD_SHOP`／`BAD_MONTH`／`BAD_HALF`／`BAD_BATCH`／`BAD_SLOT` | 參數不對 |
| 401 | `UNAUTHORIZED` | 讀取金鑰錯 |
| 404 | `RAW_NOT_FOUND`／`FILE_NOT_FOUND` | 沒有這份 |
| 500 | `NOT_CONFIGURED`／`INTERNAL` | 沒設定好／儲存失敗或額度滿 |
| 503 | `NOT_READY` | 剛上傳完，一分鐘後再試 |
