# 叫貨系統搬進儀錶板 — 設計書（草稿）

> 分支 `feat/purchase-order-system`。2026-12-17 起草。Jessica 決定「整套搬」，keani 已同意。
> 本檔只是計畫，還沒改任何 runtime 程式、沒寫任何雲端資料。

## 0. 現況（舊系統）

- 本機程式 `D:\Windows\Desktop\AI採購系統\叫貨系統`：`server.ps1`（PowerShell 本機伺服器，port 8080，約 75 支 API）＋ `index.html`（約 27 萬字）。
- 資料 `data\` 約 119 MB，主要檔案：

| 檔案 | 大小 | 內容 |
|---|---|---|
| map1688.json + master_edits.json | 2.0 MB + 0.17 MB | 商品母表（3,786 個條碼 → 1688 連結、規格、裝箱數、狀態） |
| orderlog.json | 1.3 MB | 叫貨紀錄（2,429 列、41 批） |
| items.json | 1.3 MB | 目前匯入的商品列表／庫存 |
| orders1688.tsv | 3.0 MB | 1688 一年訂單明細（書籤抓的） |
| backoffice_master.json | 1.5 MB | 倉儲後台商品主檔（唯讀同步） |
| offercheck.json / offer_skus_known.json | 0.4 + 0.3 MB | 1688 商品 SKU 庫存檢查 |
| seller_ww.json | 0.1 MB | 賣家旺旺 |
| autopick*.json / newpicks.json | 0.6 MB | 每日自動新品 |
| zhixia_*.json | 1.9 MB | 知蝦（蝦皮市場）快取與推薦 |
| users.json / settings.json | 小 | 帳號、倍率設定 |

- 功能：匯入商品列表 → 倍率設定 → 補貨計算 → 叫貨單 → 1688 批量下單檔 → 叫貨紀錄（回填單號、比對 1688 訂單）→ 傳到倉儲後台 → 傳麥頭；
  商品母表；書籤工具（1688／倉儲後台頁面上的書籤，呼叫 localhost:8080）；新品推薦／選品清單／每日自動新品／YouTube 新品；庫存警示；知蝦；帳號、操作紀錄。

## 1. 網頁做不到、要留在本機小幫手的事

| 功能 | 為什麼不能放網頁 | 新做法 |
|---|---|---|
| 知蝦 API | 金鑰（`ZHIXIA_API_KEY`）不能放進公開 repo | 本機小幫手呼叫，結果寫進 Firestore |
| 每日自動新品 runner、每日知蝦、更新主倉庫存 | 排程、要開 1688 頁面 | 本機小幫手，結果寫進 Firestore |
| 麥頭 PNG | 來自倉儲後台下載到「下載」資料夾 | 待查：倉儲後台有沒有直接取圖的網址；沒有就在書籤裡讓使用者選檔 |

本機小幫手 = 舊 `server.ps1` 瘦身版，只留上面幾件事，不再提供畫面。

## 2. Firestore 資料結構（全部新 collection，不放 `app/main`）

單一文件上限 1 MB，所以大檔一律拆。前綴 `po_` 代表採購叫貨。

| collection / doc | 拆法 | 說明 |
|---|---|---|
| `po_master/{字首}` | 依條碼第一個字母拆（A…J 等），每份 < 1 MB | 母表＝map1688 套上 edits 後的有效值；每筆帶 `updatedAt/updatedBy` |
| `po_orderlog/{批次}` | 一批一份 | 叫貨紀錄；書籤回填單號、倉儲後台、麥頭狀態都改這裡 |
| `po_items/current_{n}` | 依大小切片 | 目前匯入的商品列表 |
| `po_orders1688/{YYYY-MM}` | 一月一份 | 1688 訂單歷史（比對、母表檢查用） |
| `po_settings/main` | 一份 | 倍率、叫貨參數 |
| `po_backoffice/master_{n}` | 切片 | 倉儲後台主檔副本 |
| `po_offercheck/{offer}` 或切片 | 待定 | SKU 庫存檢查 |
| `po_newpick/*`、`po_zhixia/*` | 依日期 | 小幫手寫入、網頁唯讀顯示 |

- 雲端物件依規範只在 `js/firebase.js` 新增一個 `window.__cloudPurchase`（讀：訂閱／getDoc；寫：`writePaths`、`setDoc`），頁面不直接碰 Firestore。
  → TEST_NOWRITE 物件數會 +1，keani 的 `nowrite.txt` 與 `firestore-backup-v3.cjs` 的 `COLS` 要一起補。
- 帳號沿用儀錶板登入；舊系統 users.json 不搬。改資料的 handler 要加進 `__RO_WRITE_RE`（唯讀帳號擋寫）。
- 開站不訂閱任何 `po_*`，進「叫貨」頁才訂閱（不拖慢開站，符合 `__bootDefer` 規則）。

## 3. 畫面

「各辦公室 → 採購」底下新增路由 `purchase`（新檔 `js/pages/purchase.js`、`css/purchase.css`），子分頁：
叫貨單｜補貨計算｜商品母表｜叫貨紀錄｜倍率設定｜匯入商品列表｜新品｜庫存警示｜知蝦｜書籤工具。

## 4. 書籤

舊書籤都打 `localhost:8080`。新版改成直接讀寫 Firestore REST（不需本機程式）：
1688 回填單號／抓訂單、傳到倉儲後台、傳麥頭、SKU 檢查。書籤程式碼由「書籤工具」分頁產生。

## 5. 分段（一次做一段，每段驗完再下一段）

| 段 | 內容 | 完成標準 |
|---|---|---|
| P0 | 本機測試環境：假 Firestore（攔掉所有對正式資料庫的連線） | 開站、登入、點頁面，Network 裡 0 筆打到 firestore.googleapis.com |
| P1 | `__cloudPurchase` 資料層＋搬資料腳本（先只產生檔案、不上傳） | 搬家檔逐筆比對舊資料一致 |
| P2 | 商品母表、叫貨紀錄（看、搜尋、編輯） | 跟舊系統同一份資料畫面一致 |
| P3 | 匯入商品列表、倍率、補貨計算、叫貨單、1688 批量下單檔 | 同一份庫存檔，新舊算出的叫貨量、下單檔逐列一致 |
| P4 | 書籤改版（回填單號、1688 訂單、倉儲後台、麥頭） | 在 1688／倉儲後台實際跑一輪 |
| P5 | 新品、庫存警示、知蝦＋本機小幫手 | 小幫手寫入、網頁看得到 |
| P6 | 正式上傳資料、新舊並行一輪叫貨、停舊系統 | Jessica 確認 |

## 6. 待決定

1. 🔴 **資料公開**：Firestore 目前不用登入就能讀寫（2026-12-17 實測未登入可讀 `app/main`）。
   叫貨紀錄、1688 進價、賣家、母表上傳後，任何拿到公開設定的人都讀得到、改得到。要 keani 先加真正的權限規則，還是接受現況？
2. 測試防護：規範要求 TEST_NOWRITE 防護碼（只在 keani 電腦）。本分支改用 P0 的假 Firestore；合併前請 keani 用他的防護碼再驗一次。
3. 麥頭圖檔來源（見第 1 節）。
4. 舊系統的遠端連線（cloudflared）搬完後關掉。
