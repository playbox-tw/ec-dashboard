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

## 2. Firestore 資料結構（P1 已實作，js/purchase.js 開頭註解為準）

| collection / doc | 內容 |
|---|---|
| `po_master/s00…s15` | 商品母表，依條碼雜湊分 16 片：`{map, edits, loc, wh, names}`；有效值＝map 套 edits（同舊系統），改母表只寫 `['edits',條碼,欄位]` |
| `po_orderlog/{批次}` | 叫貨紀錄一批一份：`{batch, at, rows:{列id:{…, seq}}}`，改一列只寫 `['rows',id,欄位]` |
| `po_items/meta`、`po_items/s0…` | 目前匯入的商品列表（每次匯入整批換） |
| `po_misc/{key}`（太大自動切 `{key}~i`、單一大欄位另存 `{key}.{欄位}`） | 其他舊檔：settings、overrides、mapmeta、seller_ww、offercheck、offer_skus_known、confirmed、orderinfo、check_todo、bo_sync、newpicks、backoffice_master、orders1688（字串陣列） |

實測（2026-12-17，離線假資料庫）：舊資料 → 82 份文件、約 10 MB，最大一份 696 KB；寫入後逐份讀回、逐檔比對舊檔內容 100% 相同。
⚠ orderinfo（收貨倉的聯絡人、電話、地址）也會在雲端，Jessica 已接受資料公開。

### 畫面做法：沿用舊畫面＋「API 轉接層」
舊畫面所有資料存取都經過同一支 `api(path, body)`（約 55 個端點）。搬家做法＝把舊畫面搬進儀錶板（樣式加前綴避免互相影響），
`api()` 換成 `poApi()`：每個端點用 JS 在瀏覽器裡重寫舊 server.ps1 的邏輯，讀寫改走 `__cloudPurchase`。這樣畫面、操作、算法跟舊系統一樣，逐一端點驗證。
- 雲端物件只在 `js/firebase.js` 新增一個 `window.__cloudPurchase`（讀：`getDoc`、`subscribe`；寫：`writePaths`、`putDocs`），只准 `po_*` collection，頁面不直接碰 Firestore。
  → TEST_NOWRITE 物件數 +1、寫入方法 +2，keani 的 `nowrite.txt` 與 `firestore-backup-v3.cjs` 的 `COLS` 要補 `po_master`、`po_orderlog`、`po_items`、`po_misc`。
- 本機測試：`scripts/po-offline/serve.ps1`（假 Firestore＋擋所有 Google API 連線；`-DataDir` 指舊系統 data 夾，只供 `/__po_data/` 唯讀測試匯入）。
- 帳號沿用儀錶板登入；舊系統 users.json 不搬。改資料的 handler 要加進 `__RO_WRITE_RE`（唯讀帳號擋寫）。
- 開站不訂閱任何 `po_*`，進「叫貨」頁才訂閱（不拖慢開站，符合 `__bootDefer` 規則）。

## 3. 畫面

（P2 實作後改寫）側欄「採購 → 叫貨」＝路由 `office-d2-order`（`js/app.js` render 開頭、`js/pages/offices.js` 的 `viewPurchase`）。
畫面**不重寫**：舊叫貨系統的 index.html 原樣搬成 `purchase/app.html`，放在同網址的 iframe 裡（CSS／JS 跟儀表板完全隔開，舊畫面的 2000 多行程式不用改）。

- `purchase/bridge.js`（app.html 第一支 script）：把畫面裡的 `fetch('/api/…')`（含寫死的 `http://localhost:8080/api/…`）攔下來，
  交給上層的 `window.__poApi`；其他網址照常連線。直接開 app.html（不在儀表板裡）只顯示「請從儀表板開啟」。
- `js/purchase.js` 的 `__poApi`：照 server.ps1 同名路由一支一支改寫成讀寫 Firestore（行號註在程式旁邊）。還沒搬的路由回 501「這個功能還在搬家中，暫時請用舊的叫貨系統」。
- 權限：叫貨系統不再自己管帳號，用儀表板登入者。管理員＝舊 admin；一般帳號＝order／master／log／send；唯讀帳號一律不能寫（`__poApi` 擋一次、唯讀守衛再擋一次）。
  改密碼、帳號管理都回「請到儀表板帳號管理」。
- 熱資料（`po_master`、`po_orderlog`、`po_items`）進頁時各開一個整個 collection 的訂閱當快取；寫成功後馬上把改動套進快取（`hotWrite`），緊接著的讀取才不會讀到舊值。
- uSale 匯出的 xlsx 是 ZIP64（本機標頭大小寫 FFFFFFFF），SheetJS 0.18.5 會配 4 GB 記憶體失敗；`poZip64Fix` 先照中央目錄把檔案重排成一般 zip（不解壓）。
- ⚠ iframe 每次 `App.render()` 都會重開，所以 `office-d2-order` 刻意不在 `CLOUD_RENDER_ROUTES`。
- ⚠ `purchase/app.html`、`bridge.js` 沒有 `?v=` 版號（app.html 是靜態檔）；iframe 網址帶 `?v=版號`，bridge.js 有改時要注意 GitHub Pages 10 分鐘快取。

## 4. 書籤

舊書籤都打 `localhost:8080`。新版改成直接讀寫 Firestore REST（不需本機程式）：
1688 回填單號／抓訂單、傳到倉儲後台、傳麥頭、SKU 檢查。書籤程式碼由「書籤工具」分頁產生。

## 5. 分段（一次做一段，每段驗完再下一段）

| 段 | 內容 | 完成標準 |
|---|---|---|
| P0 | 本機測試環境：假 Firestore（攔掉所有對正式資料庫的連線） | 開站、登入、點頁面，Network 裡 0 筆打到 firestore.googleapis.com |
| P1 | `__cloudPurchase` 資料層＋搬資料腳本（先只產生檔案、不上傳） | 搬家檔逐筆比對舊資料一致 |
| P2 | 商品母表、叫貨紀錄（看、搜尋、編輯） | 跟舊系統同一份資料畫面一致 ✅ 2026-12-17 離線實測：`/api/state` 跟舊伺服器逐欄相同；同一份 uSale 檔匯入 4080 筆逐欄相同；叫貨數、母表、叫貨紀錄（填單號／同訂單一起填／手動單／刪除）、倍率、叫貨單讀寫都讀回正確 |
| P3 | 匯入商品列表、倍率、補貨計算、叫貨單、1688 批量下單檔 | 同一份庫存檔，新舊算出的叫貨量、下單檔逐列一致 ✅ 2026-12-17 離線實測（見下方 P3 筆記） |
| P4 | 書籤改版（回填單號、1688 訂單、倉儲後台、麥頭） | 在 1688／倉儲後台實際跑一輪 ✅ 2026-12-17 離線實測連線（見下方 P4 筆記；真的在 1688／倉儲後台跑放到 P6） |
| P5 | 庫存警示、知蝦、uSale 自動匯入（本機小幫手）＋倉儲後台母表比對；新品選品、每日自動新品、AI-001 先留在舊系統（Jessica 12/17 決定） | 小幫手寫入、網頁看得到 ✅ 2026-12-17 離線實測（見下方 P5 筆記） |
| P6 | 正式上傳資料、新舊並行一輪叫貨、舊系統只留新品選品（每日自動新品、AI-001）用 | Jessica 確認 |

**P3 筆記（2026-12-17）**
- 1688 批量下單檔（`po1688Build` 純函式＋`po1688Xls` 用 SheetJS 照 `purchase/1688-template.xls` 寫 .xls）：拿舊系統最近 10 批的真實下單檔重跑，
  列數、每列內容（品名、數量、規格拆法、收件人、省市區拆法、商品 ID）、哪些列同一張單、拆 50 列一份的份數全部一樣。
  ⚠ 唯一差別：舊版用 Windows 的中文排序，同筆畫數的賣家（例：慈／路）、部分簡體字先後跟瀏覽器不同 → 少數賣家的列順序、訂單號尾碼 001／002 會對調。1688 不看順序，內容一樣。
  檔案直接下載到「下載」資料夾（網頁打不開資料夾）；雲端 `po_misc/orderfiles_data` 只留最新一批給「上傳下單檔」書籤用。90 秒防連按改看叫貨紀錄（別台電腦產生的也擋）。
- 傳 1688 訂單號（`/api/orderlog/match`）：規格比對要繁轉簡，`purchase/t2s.js` 是用舊系統同一支 Windows `StrConv(SimplifiedChinese, 2052)` 逐字匯出的 9,663 組對照（整串轉＝逐字轉，已驗）。
  12/14 那批清掉 657 筆自動配對的單號、用當天 10 份書籤 tsv 重配，654 筆一樣；另 3 筆是之後改過母表連結／規格的品。從畫面 Ctrl+V 貼上也實測過。
- 倉儲後台待傳／完成（含 `?since=`）、麥頭待傳／完成：待傳清單跟舊伺服器逐欄相同；#256 重傳後叫貨單跟原檔一樣（除了之後改成「微信下單」的 3 列陽台防護網）。
  麥頭圖（下載資料夾的 PNG）網頁讀不到，`png` 一律 false（P4 已改成倉儲後台書籤順便存上雲端，見 P4 筆記）。手動叫貨數清掉前備份在 `po_misc/overrides_backup`。
- 還沒搬：`/api/backoffice/master`（倉儲後台母表比對，靠 `tools/bo_compare.ps1`＋重讀對照檔），回 501（`/api/marks/png/*` 已在 P4 補上）。

**P4 筆記（2026-12-17）**
- 書籤不再連本機 `localhost:8080`。書籤一按就開一個小視窗 `儀表板網址?po-relay=1`（`purchase/app.html` 的 `RELAY`，網址從叫貨頁算，所以是從哪個網址拖的書籤就連哪個）。
  小視窗是完整的儀表板，登入跟主視窗共用（存在 localStorage）。書籤用 postMessage 把 `/api` 要求送過去，`js/purchase.js poRelayStart` 交給同一支 `poApi` 處理再回傳。
  只收 `*.1688.com`、倉儲後台、`ec.mallbic.com` 送來的訊息（本機測試多收 localhost）；回覆只送回原視窗。沒登入一律回「請先登入儀表板」。
  小視窗被瀏覽器擋住時，書籤會跳說明（請允許這個網站開彈出式視窗）。`js/app.js` 看到 `?po-relay=1` 才載入叫貨程式，沒有改 main.js。
- 改好的書籤：📥 傳 1688 訂單、📤 傳到倉儲後台、📤 上傳下單檔、💬 傳麥頭給廠商、🔍 檢查 1688。版本 `BMV` 每個 +1（跟 `PO_BMV` 一起改），
  **舊書籤要重新拖一次**（舊的連不到 8080 會失敗，📥 會退回「複製到剪貼簿」）。
  🔁 uSale 自動匯出、選品器還要本機小幫手，先停用（按了提示「還在搬家中」），P5 再做。
- 麥頭圖：倉儲後台書籤按「一鍵下載全部」／逐張下載時，攔 iframe 裡 `a[download="訂單號.png"]` 的 click，照樣下載，同時存一份上雲端
  `po_misc/mark_{訂單號}`（`{name, at, b64}`，≤450 KB）＋索引 `po_misc/marks_index`。`/api/marks/pending` 的 `png`＝雲端有沒有這張；
  💬 書籤從 `GET /api/marks/png/{訂單號}` 拿圖。`/api/marks/done` 傳完會清空那張圖、拿掉索引。
- 新增 `POST /api/check/result`（照 server.ps1:880）：存 `offercheck[offer]`（逐格寫），規格名去空白後比 `offer_skus_known`，多出來的記進 `offer_newspecs`；第一次看到的商品只記規格、不算新規格。
- 離線實測（假資料庫）：8767（當成 1688）→ 8766 小視窗跨網域連線；bmver、四個待辦清單、檢查結果（第一次 0、加一個規格 1、只差空白 0、缺 offer 擋下）、
  麥頭圖上傳／下載逐位元相同、找不到回 404、沒登入全部 401。攔麥頭下載用模擬頁測過（click 與 dispatchEvent 兩種、非 png 不上傳）。
  ⚠ 瀏覽器面板不開真的彈出視窗，彈出那一步、在 1688／倉儲後台實際跑要到 P6 並行時驗。
- 還沒搬：`/api/backoffice/master`（倉儲後台母表比對；書籤有 try/catch，失敗只是不顯示比對結果）→ P5 已搬。

**P5 筆記（2026-12-17）**
- 範圍（Jessica 12/17 決定）：要金鑰／讀電腦檔案的做成「叫貨小幫手」；新品選品器、每日自動新品、AI-001 先留在舊叫貨系統（`/api/zhixia/newpick` 回 501「請到舊系統」）。
- **叫貨小幫手** `tools/po-helper/po-helper.ps1`（雙擊同資料夾的 `啟動叫貨小幫手.cmd`；不會開機自己跑，視窗關掉就停）：
  - 只聽 `localhost:8081`，只回應 `https://playbox-tw.github.io`（本機測試多收 localhost）；回 `Access-Control-Allow-Private-Network`，Chrome 問「允許存取本機網路」時要按允許。
  - 金鑰只從環境變數讀（ZHIXIA_API_KEY、MALLBIC_API_KEY），不回傳給網頁、不寫檔。
  - **直接沿用舊系統資料夾**（`-OldRoot`，預設 `D:\Windows\Desktop\AI採購系統\叫貨系統`）：dot-source 舊 `tools\zhixia.ps1`、跑舊 `tools\更新主倉庫存.ps1`、`tools\每日知蝦.ps1`，讀寫同一份 `data\zhixia_*.json`、`stock_refresh.json`、`莫筆克\庫存_主倉_*.json`
    → 知蝦額度、快取、追蹤的店新舊共用一份，不會重複扣次數；每日知蝦看同一份 `zhixia_daily.json`，兩邊都開也一天只跑一次（9:00 後）。
    每日知蝦.ps1 會回頭問 `/api/stockalert`、`/api/newpick`：小幫手有相容的這幾支（新品那兩支轉給舊系統 8080，舊系統沒開那一步就失敗、其他步驟照跑）。
  - 小幫手功能：`/h/ping`、`/h/zhixia/*`（照 server.ps1:917～985）、`/h/stockalert`、`/h/stockalert/refresh`、`/h/usale/latest`＋`/h/usale/file`（下載資料夾最新「各倉_商品列表」）、`/h/marks/png/{訂單號}`。
- 儀表板端（`js/purchase.js`「叫貨小幫手」段）：知蝦、庫存警示轉給小幫手；每日推薦、追蹤的店、庫存行情、庫存警示讀到就存一份雲端（`po_misc/zhixia_*_cache`、`stockalert_cache`，內容有變才寫），
  小幫手沒開時顯示雲端那份＋黃字「叫貨小幫手沒開，顯示雲端備份（時間）」；要動作的（查排行、更新庫存…）回「請先打開叫貨小幫手」。
- **uSale 自動匯入**（照 server.ps1 Auto-Import）：叫貨頁每分鐘問 `/api/inv/stamp` 時順便問小幫手（30 秒最多一次）：下載資料夾最新的商品列表比目前的新、15 秒沒在變 → 拿檔案 → 跟「選擇檔案」同一支 `importInventory` 匯入，
  結果記 `po_misc/auto_import`（多 `by`）。同一個檔案失敗過，這一頁就不再試。🔁 uSale 自動匯出書籤改走轉接小視窗（心跳存 `po_misc/usale_beat`），BMV.us 3。
- **倉儲後台母表比對**改在網頁算（不用小幫手）：`poBoCompare`（照 tools/bo_compare.ps1 逐段翻；PowerShell 雜湊表不分大小寫，查表也不分）＋`poBoApply`（照 Import-Map 倉儲後台那幾段）。
  拿 12/17 11:14 那次的後台母表 7268 筆重跑：補連結 236、補儲位 181、連結不同 96 逐筆相同，統計每一項相同，訊息跟舊系統 master-history.log 一字不差；母表 0 筆變動（舊系統 11:14 已經套過）。
  跟舊版的差別：舊版還讀本機「1688對照_自動確定.csv」只為了不重複列，這裡改看母表裡已是「自動確定」的；「新轉確定」改數實際轉了幾筆（12/17 那次兩邊都是 0）。
  後台母表原檔存 `po_misc/backoffice_master`、比對結果 `bo_sync`、訊息 `master_history`。
- 麥頭圖：雲端沒有（倉儲後台書籤沒抓到）時，`GET /api/marks/png` 改向小幫手拿下載資料夾的。
- 離線實測：小幫手 6 支讀取（知蝦狀態、每日推薦、追蹤的店、庫存行情、庫存警示、更新狀態）跟舊系統逐字相同；不認識的網站 403；自動匯入（新檔匯入 4080 筆、同檔不重複、壞檔記錯誤且不動現有資料）用測試資料夾、沒碰下載資料夾；
  關掉小幫手後每個畫面的退路都看過。⚠ 「啟動叫貨小幫手.cmd」本身沒雙擊測過（測試是直接跑 .ps1）；在正式網址（https）連 localhost 的 Chrome 本機網路提示要到 P6 實際看。

**P6 筆記（2026-12-17）**
- PR #423 已由 keani 合併（985 版）；防護碼 37／58、備份 COLS 已補。搬資料前依 keani 要求先修三件（分支 `fix/purchase-p6-prep`）：
  1. `__cloudPurchase.putDocs` 照大小分批：一批 ≤ 400 份且估計 ≤ 4 MB（純函式 `window.__poPutDocsGroups`）。舊資料 94 份分 3 批（約 3.5～3.7 MB），離線整批匯入後逐份讀回 100% 相同。
  2. 書籤轉接小視窗只放行書籤會叫的 15 支路由（`PO_RELAY_ALLOW`／`poRelayAllowed`），其他回 403。🔴 書籤加新路由要一起加。
  3. 叫貨頁「登出」改叫儀表板 `App.logout()`（拿掉舊的改密碼連結）；每日新品清單（`/ai001`）不再連，顯示「還在舊系統」。
- 2026-12-17 已搬：Jessica（keani 暫開管理員）在正式站用叫貨小幫手 `/h/olddata/*` 讀舊檔上傳。4 MB 一批被 Firestore 拒絕（Transaction too big，欄位索引也算大小），
  改一份一份送：94 份全部寫入、逐份讀回 0 筆不同；之後 putDocs 上限改 1 MB（正式站同內容重寫實測 14 批全過）。
  目前雲端是 12/17 下午的快照；正式切換前要再完整重傳一次（舊系統之後的修改不會自動同步）。
- 下一步：新舊並行一輪（只從舊系統下單，新系統只算來比對）。

## 6. 待決定

1. 🔴 **資料公開**：Firestore 目前不用登入就能讀寫（2026-12-17 實測未登入可讀 `app/main`）。
   叫貨紀錄、1688 進價、賣家、母表上傳後，任何拿到公開設定的人都讀得到、改得到。要 keani 先加真正的權限規則，還是接受現況？
2. 測試防護：規範要求 TEST_NOWRITE 防護碼（只在 keani 電腦）。本分支改用 P0 的假 Firestore；合併前請 keani 用他的防護碼再驗一次。
3. 麥頭圖檔來源（見第 1 節）→ P4 改成倉儲後台書籤下載時順便存上雲端；如果倉儲後台改版抓不到，再用 P5 本機小幫手。
4. 舊系統的遠端連線（cloudflared）搬完後關掉。
