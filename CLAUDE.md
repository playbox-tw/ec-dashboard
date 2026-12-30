# 元創數位 · 內部管理系統 — 開發規範

純前端、無建置流程的單頁應用 (SPA)，部署於 GitHub Pages，後端為 Firebase
Firestore。動工前請先讀完本檔與 [PROJECT_MAP.md](PROJECT_MAP.md)、
[UI_STYLE_GUIDE.md](UI_STYLE_GUIDE.md)。

## 目錄結構

- `index.html` — 應用骨架（HTML 版面 + 資源載入標籤），不放邏輯或樣式
- `css/main.css` — 全站主樣式（含問題追蹤 `iss-*`、庫存 `inv-*`）　`css/profit.css` — 淨利表樣式
- `js/version.js` — 版本檢查 + 清快取（head 早載，classic script）
- `js/app.js` — 主程式核心：Store、工具、設定、`App` 核心（boot/路由/render/登入）
- `js/pages/*.js` — 各頁面方法（dashboard / marketing / employees / daily /
  offices / users / modal / sheetsync / issues / inventory / health / lsmigrate），以 `Object.assign(App, …)` 合併回 App
- `js/pages/lsmigrate.js` — 本機資料搬家（換網址用）：只讀 localStorage 的必搬／選填白名單、首頁黃色橫幅（只在舊網址 `kelly83117.github.io`、localhost 用 `?lsmig=old`）、
  登入頁小連結、側欄「📦 資料搬家」入口（登出上面一列）、匯出 JSON（schema `ec-local-migrate`，值存原始字串）。不讀寫雲端、不改 firebase.js；本機旗標 `ec_lsmig_exported`／`ec_lsmig_laterDay`。
  handler 刻意不進 `__RO_WRITE_RE`（唯讀也要能匯出）。搬家日期常數 `LSMIG_MOVE_DATE`。node 測試 `scripts/lsmigrate.test.cjs`。
  第 2 塊匯入（同一個視窗下半部）：schema／v 不對擋下、白名單外忽略；先算計畫（`lsmigPlanImport`）預覽，按「匯入」先存「_匯入前備份」（存檔視窗被取消 ⇒ 改問「下載備份並繼續／取消匯入」），
  再 `lsmigApplyPlan`（只 setItem、逐把讀回、失敗回滾）。合併不刪東西：自訂列依 `__id`（衝突保留這台）、商開整筆相同＝重複、選填不蓋、讀不懂不寫。
  🔴 選檔的 input 不可以放進頁面（唯讀擋板一律擋頁面上的 input[type=file]）。新網址提示 `lsMigrateHintHtml`（offices.js 商開分頁／訂價表上方）。
- `js/profit.js` — 淨利表功能（蝦皮多店 / 上傳 / 匯出 / 雲端 / 對帳）
- `js/firebase.js` — Firestore 雲端同步層（唯一含第三方 import）
- `js/main.js` — ES Module 進入點，依序載入 app → pages/* → profit → firebase
- `assets/` — logo 與電商平台 icon
- `apps-script.gs` — 舊版同步腳本（已停用，勿擴充）

## 開發紀律

1. **嚴守目錄職責** — 樣式進 `css/`、邏輯進 `js/`、圖檔進 `assets/`。
   **永遠不要**把 `<style>` / `<script>` 邏輯寫回 `index.html`。它就是骨架。
2. **無建置流程** — 檔案直接被瀏覽器載入。不要引入需要編譯 / 打包的東西
   （無 TypeScript、無 JSX、無 npm build）。寫瀏覽器原生跑得動的 JS。
3. **資料層單一來源** — 所有持久化走 `Store`（localStorage）與 Firestore
   同步層。新需求接既有 `Store` API / `window.__cloudStore`，不要在各頁
   自己 new Firestore 連線。
4. **寫完功能必須實測，不能只靠讀碼 / Edit 就宣稱完成** — 這是無建置的
   純前端 + 後端在雲端的專案，靜態檢查抓不到 runtime 問題：
   - 用本機靜態伺服器起站（見下方「本機開發 / 驗證」），實際在瀏覽器點過
   - 至少驗：**登入 → 首頁 render → 切到淨利表（賣場分頁出現）→ 切到洞察表
     → 帳號管理**，每條路徑都要正確 render
   - 改 JS 後做硬重整 (Ctrl+F5) 清快取再測；資料載入競態最常出現在這裡
   - 無法跑瀏覽器時，**主動說「未實測 browser」**，別讓使用者誤以為已驗過

### ⚠ 回報前 self-check（每次要送「完成」「修好了」「OK」前都跑一遍）

提交回報文字前，**自問三題**，並在回報結尾附**驗證狀態行**：

1. 我是否有**實際開瀏覽器 / 跑 server / 用 curl 驗過**？  → 寫 `🟢 已實測 (XX)`
2. 我只**讀程式碼 / 跑 grep / sed 處理**，沒有跑 runtime？ → 寫 `🟡 未實測 browser，只程式碼驗證 (XX)`
3. 我**只改了文字 / md / 規則，沒動 runtime 邏輯**？ → 寫 `⚪ 無需測試 (純文件 / 設定)`

範例（每次回報結尾都要有）：
```
🟡 未實測 browser — 已用 curl 確認 server 200 + 各檔大小、grep 確認無重複宣告。
   未實測：點任何按鈕的行為、Console 是否有 runtime error。
   驗證路徑：你打開 http://localhost:8765/ + F12。
```

漏寫驗證狀態 = 等同我宣稱「全部測過」，會誤導你。**永遠不要省略這行**。

## ⚠️ 本機測試前必須先確認 TEST_NOWRITE 防護生效

`js/app.js` 把 `Store.set` 換成「寫入 → 立刻推正式 Firestore」，因此**本機開起來
測試（不只是按同步）就會寫到公司正式資料**。本機測試前務必：

1. 先確認 **TEST_NOWRITE 防護碼**已經貼進 `js/firebase.js`（用 `ec-nowrite-on` 手動插入）。
   ⚠ 這段防護碼**刻意不存在於 repo 裡**。`firebase.js` 本來就有 5 處提到 TEST_NOWRITE 的註解，所以不能用 `grep TEST_NOWRITE` 判斷；
   判斷防護碼有沒有殘留要看 `grep -c "TEST_NOWRITE v2 結束" js/firebase.js` 是 0（貼上防護碼時才是 1）。
   不要因為 repo 裡沒有防護碼就以為它被移除了、或去補一套測試環境切換。
2. 在瀏覽器 F12 Console 看到紅字
   **「TEST_NOWRITE v2 已啟用：37 個物件 / 59 個寫入方法已停用」**，才能放心測。
   **判斷標準是「物件數對不對」：必須是 37**（2026-12-30 洞察表匯入調整在 `__cloudInsightByShop` 加 `updateNotesTx` → 物件數不變、方法 58 變 59——**防護碼實測**（MUST 補 `['__cloudInsightByShop','updateNotesTx']`；正本 `nowrite.txt` 改前備份在 `ec-tools\_backup_20261230_洞察匯入\`）。
   再之前：2026-12-17 叫貨系統 PR #423 加 `__cloudPurchase`（寫入 `writePaths`、`putDocs`）→ 36 變 37、方法 56 變 58——**防護碼實測**（floor 37、MUST 補 `['__cloudPurchase','writePaths']`、`['__cloudPurchase','putDocs']`；正本 `nowrite.txt` 改前備份 `nowrite.txt.bak-20261217`）。
   再之前：2026-12-03 酷澎買斷塊 1 加 `__cloudCoupangBuyout`（寫入只有 `writePaths`）→ 35 變 36、方法 55 變 56（floor 36、MUST 補 `['__cloudCoupangBuyout','writePaths']`；正本 `nowrite.txt` 改前備份 `nowrite.txt.bak-20261203`）。
   再之前：2026-11-18 酷澎商品主檔 C2 加 `__cloudCoupangProducts`（寫入只有 `setShop`）→ 34 變 35、方法 54 變 55——**防護碼實測**（floor 35、MUST 補 `['__cloudCoupangProducts','setShop']`；正本 `nowrite.txt` 改前備份 `nowrite.txt.bak-20261118`）。
   再之前：2026-11-06 #436 ④ ⑤ 合併：廣告調整封存加 `__cloudNotesArchive`（寫入 `createMonth`、`commitDelete`、`restoreMonth`）→ 33 變 34、方法 51 變 54——**防護碼實測**（floor 34、MUST 補這三支）。
   再之前：2026-11-06 #436 優化紀錄加 `__cloudOptlog`（寫入只有 `writePaths`）→ 32 變 33、方法 50 變 51——**防護碼實測**（floor 33、MUST 補 `['__cloudOptlog','writePaths']`）。
   再之前：2026-11-06 #436 商品調整加 `__cloudGrowth`（寫入只有 `writePaths`）→ 31 變 32、方法 49 變 50——**防護碼實測**（floor 32）。
   防護碼正本是 `C:\Users\keani\ec-tools\nowrite.txt`，`ec-tools.ps1` 檢查它必須剛好 **106 行**，加項目要接在既有行上。下面寫的 floor 31、MUST 清單是同日才真的補進檔案（之前檔案裡下限還是 5）。
   再之前：2026-11-04 KPI FriDay 主站加 `__cloudFridayRecon`（寫入只有 `writePaths`）→ 30 變 31、方法 48 變 49——**防護碼實測**（floor 31、MUST 補 `['__cloudFridayRecon','writePaths']`）。
   再之前：2026-11-04 塊 6-2 加 `__cloudShopeePerf`（寫入只有 `setMonth`），跟 KPI 博客來的 `__cloudBooksRecon` 合併後 → 29 變 30、方法 47 變 48（推算：47 是下面那組防護碼實測值，加 `setMonth` 1 支）；
   同日離線實數（假 SDK、READ_OK 規則）是 30 / 47，比推算少 1（差 1 從 2026-10-27 就有），方法數以防護碼實際輸出為準。
   再之前：2026-11-04 KPI 博客來加 `__cloudBooksRecon`（寫入只有 `writePaths`）→ 28 變 29、
   方法 46 變 47——**這組是防護碼實測**（floor 29、MUST 補 `['__cloudHealthRules','writePaths']`、`['__cloudBooksRecon','writePaths']`）。
   再之前：2026-11-04 通路健檢塊 3 加 `__cloudHealthRules`（寫入只有 `writePaths`）→ 27 變 28、方法 45 變 46（推算）；
   同日離線實數（node 裡用假 SDK 跑 firebase.js，套 `__installReadonlyCloudGuard` 的 READ_OK 規則）是 28 / 45，跟推算的 46 差 1（差 1 從 2026-10-27 就有），以防護碼實際輸出為準。
   再之前：2026-10-27 庫存第 1 塊加 `__cloudInventory`（寫入只有 `writePaths`）→ 26 變 27、方法 44 變 45（推算）；
   唯讀守衛規則離線實數是 26 / 43 → 27 / 44，一樣差 1，以防護碼實際輸出為準。
   再之前：問題追蹤第 4 塊加 `__cloudIssueNotes`（寫入 `create` + `update`）→ 25 變 26、方法 42 變 44（推算）；
   唯讀守衛規則離線實數是 25 / 41 → 26 / 43，一樣差 1，以防護碼實際輸出為準。
   再之前：問題追蹤第 3 塊加 `__cloudIssueImage`（寫入 `setImage` + `removeImage`）→ 24 變 25、方法 40 變 42（推算）；
   同時用唯讀守衛規則離線實數是 24 / 39 → 25 / 41，一樣差 1，以防護碼實際輸出為準。
   再之前：2026-10-27 問題追蹤第 1 塊加 `__cloudIssues`（寫入 `create` + `update`）→ 23 變 24、方法 38 變 40（推算）。
   ⚠ 同日離線用 `__installReadonlyCloudGuard` 的規則（讀取白名單 getDoc/subscribe/getDocForShop/subscribeShop/forKey）在 node 裡跑 firebase.js 實數：
   加之前 23 物件 / 37 支、加之後 24 / 39 支，跟推算的 38 / 40 差 1，原因不確定（防護碼的白名單可能跟唯讀守衛不完全一樣），以防護碼實際輸出為準。
   再之前：2026-10-02 離線重數：`56f8aa1`（2026-10-01）加了
   `__cloudPchomeProducts` / `__cloudPchomeRecon`（各 `setField` + `removeFields`）→ 21 變 23，當時這裡沒跟著改；
   #269 第 2 塊在 `__cloudInsightByShop` 第一層加了 `updateNoteTx`（物件數不變、寫入方法 +1）。
   再之前：2026-09-30 PChome #314 加 `__cloudPchomeOrders` / `__cloudPchomeOptlog` / `__cloudPchomeHistory` 後是 21 / 33，
   加之前是 18 物件 / 27 方法；2026-09-23 加 `__cloudKpi` 前是 17 / 25）。
   方法數 38 是**推算**（21 / 33 時的實測值 + PChome 兩物件 4 支 + `updateNoteTx` 1 支），還沒用防護碼實際跑過，
   **以實際防護碼輸出為準**；下方 table 的條數也**以工具實際印出的為準**。
   雲端物件全在 firebase.js，boot 就建好，跟 profit.js 何時載入無關。
   唯讀觀測點**不算**進物件數：`window.__profitArchivesReady()`、`window.__profitsCollectionReady()`（#315，profits collection
   收過伺服器快照就回 true、之後一直是 true）這類都是函式、**刻意不以 `__cloud` 開頭**，不被防護包、不影響 37 / 59 這個基準。
   #306 通路負責人存檔走既有的 `__cloudStore.setField`（寫 `ec.adjOwnerTimeline`），**沒有新增雲端物件**。
   開機時會攔到 1 筆既有寫入（`__cloudStore.setField` `['ec.seeded.v5', true]`），屬正常；開機不會有任何 `removeFields`。
   ⚠ 但 `__kpiMigrateToV2` / `__kpiSmokeTest` 這類 profit.js 的 console 函式，要**先進 KPI 或淨利表**
   （觸發 profit.js 動態載入）才會存在；還沒進就打會 `is not defined`。
   🔴 **起 server 前，要在同一條指令裡確認防護碼真的在檔案裡**（例：`grep -c "TEST_NOWRITE v2 結束" js/firebase.js`
   必須是 1，否則不起 server）。2026-09-23 實例：貼防護碼的指令因為前面一個 `cmp` 失敗（CRLF 差異）整串中斷，
   但起 server 是另一條指令照樣跑了 → 頁面在**沒有防護**的狀態下開了幾秒。事後查證正式資料沒被改到，
   但那是運氣，不是流程保護。
   ⚠ v2 防護碼的 MUST 清單要含 `['__cloudKpi', 'writePaths']`、`['__cloudKpi', 'smokeWritePaths']`，
   以及 `['__cloudPchomeOrders', 'setField']`、`['__cloudPchomeOrders', 'removeFields']`、
   `['__cloudPchomeOptlog', 'setField']`、`['__cloudPchomeOptlog', 'removeFields']`、
   `['__cloudPchomeHistory', 'setField']`、`['__cloudPchomeHistory', 'removeFields']`、
   `['__cloudPchomeProducts', 'setField']`、`['__cloudPchomeProducts', 'removeFields']`、
   `['__cloudPchomeRecon', 'setField']`、`['__cloudPchomeRecon', 'removeFields']`、
   `['__cloudInsightByShop', 'updateNoteTx']`、`['__cloudInsightByShop', 'updateNotesTx']`、`['__cloudIssues', 'create']`、`['__cloudIssues', 'update']`、
   `['__cloudIssueImage', 'setImage']`、`['__cloudIssueImage', 'removeImage']`、
   `['__cloudIssueNotes', 'create']`、`['__cloudIssueNotes', 'update']`、`['__cloudInventory', 'writePaths']`、`['__cloudHealthRules', 'writePaths']`、`['__cloudBooksRecon', 'writePaths']`、`['__cloudShopeePerf', 'setMonth']`、`['__cloudFridayRecon', 'writePaths']`，
   還有 `['__cloudGrowth', 'writePaths']`、`['__cloudOptlog', 'writePaths']`、`['__cloudNotesArchive', 'createMonth']`、`['__cloudNotesArchive', 'commitDelete']`、`['__cloudNotesArchive', 'restoreMonth']`、`['__cloudCoupangProducts', 'setShop']`、`['__cloudCoupangBuyout', 'writePaths']`、`['__cloudPurchase', 'writePaths']`、`['__cloudPurchase', 'putDocs']`，物件下限改 37，否則新物件沒有 fail-loud 保護。
   ⚠ **唯一的例外放行**：`__kpiSmokeTest()` 要驗真實 FieldPath 寫入，只寫 `app/kpi_smoke`
   （`smokeWritePaths` 在 firebase.js 寫死那份文件）。要跑它得在防護碼**之後**另貼一段「只把
   `smokeWritePaths` 換回真實寫入」的放行碼，console 會出現橘字 `KPI_SMOKE_ALLOW`。
   放行碼跟防護碼一樣**不進 repo**；沒貼放行碼時 `__kpiSmokeTest()` 會自己說「被攔下、沒有真的寫」。
3. 沒看到這行紅字、或**物件數不是 37** → **絕對不要繼續操作，立刻關閉分頁**。
   那代表有雲端物件沒被掃到，也就是有一條沒被保護的寫入路徑直通公司正式 Firestore。

⚠ **物件數會隨著新增雲端物件而變**（曾經是 4 物件 / 9 方法，早就過期）。不要當常數背，
每次改動 `js/firebase.js` 的雲端層都要當場重數並更新這裡：

```bash
grep -nE "^\s*(window\.)?__cloud[A-Za-z0-9_]*\s*=" js/firebase.js
```

**這不是理論上的可能性 —— 2026-08-12 的實例**：當天 17:39 這份文件才把物件數更正成 13
（commit `465a799`），**同一天** 23:31 同事的 `__cloudE001` 就 merge 進 main（PR #146，
commit `1b2cce4`），數字當場變成 14 —— **不到六小時就過期**。所以永遠當場重數，
不要相信文件上的數字（包括上面那個 37）。

🔴 **新增 Firestore collection 時，要同步補進 `C:\Users\keani\ec-tools\firestore-backup-v3.cjs` 的 `COLS`**（#494），不然 v3 備份不會備到它（v3 開跑會拿 repo 比對、印 🔴 提醒）。

🔴 字元集一定要用 `[A-Za-z0-9_]`，**不能**寫成 `[A-Za-z_]` —— 舊寫法吃不到數字，會漏掉
`__cloudS1103`，這正是「12 個物件」這個錯誤數字的來源。
**以工具實際印出的為準**：對不上先停手查是哪個物件沒被包到，不要直接改數字了事。


**測完拆除順序（勿顛倒）：** 先關分頁 → 再停 server → 最後才刪掉
`firebase.js` 裡的防護區塊。

## 模組與全域匯流排（本專案最重要的一條）

本專案原本是單一肥大 `index.html`，已拆成上述模組並改用 **ES Modules**。
ESM 有個致命陷阱必須牢記：

> **module 頂層的 `function` / `const` 是「私有」的，不是全域。**

但本專案有兩種寫法重度依賴全域：
- **約 80 個 inline handler**：`onclick="setShop('好麻吉')"`、
  `onclick="App.login()"` 等（多半寫在 render 出來的 HTML 字串裡）
- **跨檔裸呼叫**：`app.js` 進入淨利表時直接呼叫 `profit.js` 的
  `SHOPS` / `shopHTML` / `initShopUI` / `initProfitPeriodControls` /
  `setShop` / `renderSummary`

因此採「**真 ESM 檔案結構 + window 共享匯流排**」：

- 每個模組**結尾**用 `Object.assign(window, { … })`，把「會被 inline handler
  觸發」或「會被其他模組引用」的符號掛回 `window`。語義等同拆檔前的
  classic 全域，行為零差異。
- 跨檔讀取一律走 `window.`：`profit.js` 以 `const Store = window.Store` 取得
  資料層；`firebase.js` 用 `window.Store` / `window.App`；`app.js` 呼叫淨利表
  時用 `window.SHOPS` / `window.setShop` 等。

**新增 / 修改規則：**
- 在頁面 HTML 字串裡寫 `onclick="foo()"` 時，`foo` **必須**在其所在模組的
  `Object.assign(window, …)` 名單內，否則點擊時 `ReferenceError`、按鈕靜默失效。
- 在某模組呼叫另一模組定義的函式時，用 `window.foo(...)`，**不要**裸寫
  `foo(...)`（裸寫只在同檔有效）。
- 新增模組請在 `main.js` 明確排序 import，並維持 app → pages/* → profit →
  firebase 的依賴方向。
- **頁面模組 (`js/pages/*.js`)**：`App` 已拆成每頁一檔。每檔開頭
  `const App = window.App` + 從 window 解構所需工具，再
  `Object.assign(App, { …方法… })`。方法間一律用 `this.x()` 互相呼叫
  （不分檔，執行期都在同一個 App）。新增頁面 = 新增 `pages/xxx.js` 並在
  `main.js` 排序 import；若用到 app.js 的新工具，記得該工具也要在 app.js
  結尾掛上 window，否則解構會拿到 undefined。

## 啟動流程（順序敏感，勿亂動）

1. `<head>` 的 `version.js` 先跑：清 Service Worker / Cache，必要時重載。
2. `main.js`（deferred module）依序 import：
   - `app.js` 執行完，掛好 `window.App` / `window.Store` 等，最後註冊
     `cloudStoreReady` 監聽 + 5 秒 fallback（雲端沒就緒就先用 localStorage 開）。
   - `profit.js` 執行（此時 `window.Store` 已就緒）。
   - `firebase.js` 連 Firestore，設好 `window.__cloudStore` 後 dispatch
     `cloudStoreReady` → 觸發 `app.js` 的 `__setupCloud()` 啟動雲端。
3. 改動啟動相關程式時，務必保住「事件驅動 + fallback」這個結構，不要假設
   雲端一定先就緒，也不要假設 App 一定先 render 完。
4. **開站加速第一包（2026-11-26，`__setupCloud`）**：登入與首頁只等 app/main，洞察表改到背景載入。
   - **app/main 只下載一次**：訂閱先開、再 getDoc（共用監聽目標）。setup 完成前的快照只暫存最新一份，setup 完成後在
     `setTimeout(0)` 才交給處理函式 `__mainSnapHandler`（本體沒改），維持「第一批快照在 `__bootApp` 之後才處理」——
     seedData／ensureAdmin、權限重算、自動登入都靠這個順序，🔴 不要改成同步處理。
     🔴 **沒有 `ec.users` 的快照（文件不存在、離線從空快取來）一律略過、不取代 `Store._mem`**（暫存那層與 `__mainDeliver` 各擋一次；
     只有 `Store._mem` 本來就沒有帳號＝雲端真的空的新專案才照常交出）。首次遷移（雲端空就上傳本機）仍只看 getDoc 的結果。
     setup 失敗時先開的訂閱會關掉、暫存丟掉（＝改前「失敗就沒有訂閱」）。
   - **洞察表背景載入**：app/main 設好 `Store._mem` 之後，每家 `subscribeShop` 再 `getDocForShop`（共用監聽），到了逐家寫進**當下的** `Store._mem`。
     狀態（都是唯讀觀測點、不以 `__cloud` 開頭）：`window.__insightShopState`＝`null`（沒用雲端：fallback／setup 失敗，洞察表照舊讀本機）
     或 `{ 通路: 'loading'|'ready'|'failed' }`（只會 loading→ready、loading→failed、failed→ready）；`__insightShopReady(通路)`；
     `__insightWhenReady(通路)`（Promise，`'ready'|'failed'|'off'`）；事件 `insightShopReady`／`insightShopFailed`（`detail.shop`，每家第一次才發）。
     ready＝getDoc 成功（文件不存在也算）或訂閱給了含 `ec.insight_{通路}_` key 的資料；failed＝getDoc 丟錯（某一家讀取失敗不再只是 warn、那家變空的還能上傳）。
     **`__insightCloudReady` 改成 4 家都 ready 才是 true**（舊版待同步備份、一鍵釋出空間 (c) 都看它）。
   - **三道擋板**（洞察表還沒 ready ⇒ 一律不寫）：① 洞察表頁只畫「洞察表資料載入中…（{通路}）」／「{通路} 洞察表資料讀取失敗」（marketing.js `_insLoadingHtml`，沒有上傳卡）；
     ② 上傳入口 `_insReadyBlocked`（確認窗前）＋`_insReadyGate`（寫入前）：母表檢查 4 家，每週銷售、商品表現、✕ 清除、整月商品表現檢查目前通路；
     ③ app.js `Store.set` 包裝層閘門（`origSet` 之前，記憶體與雲端都不寫，Console 直接 `Store.set` 也擋）。
     🔴 新增會寫 `ec.insight_*_{master|weeks|perf}` 的入口要接 ② 兩支（`scripts/insight-ready-gate.test.cjs` 會數）；
     新增會讀洞察表的地方，要嘛容許晚到（下次重畫就對），要嘛先 `await __insightWhenReady(通路)`。
   - **晚到時**：工作日誌（`office-d1`）每家第一次到就重畫一次（300ms 收斂、正在打新增待辦就延後），還沒到時頁首灰字；
     蝦皮零動銷（`_usLoad`、`__shopeeUnsoldSnap`）先等母表；健檢 `__healthProductSnapshot` 蝦皮在那家 loading 時回 `pending`（不進 20 秒快取），事件到了 `_hlPendingFlush` 重排。
   - 本機測試：`__insightSlowMock(秒數|'fail'|false)`（只在 localhost，存 sessionStorage，**重新整理才生效**）。node 測試 `scripts/insight-ready-gate.test.cjs`（含 vm 模擬空快照）。
   - ⚠ 離線測試站的假 SDK 不會合併監聽目標，「只下載一次」只能在正式站用 DevTools Network（Listen channel）確認。
5. **開站加速第二包（2026-11-26，firebase.js）**：開站就訂閱的 23 份文件（app/profit、PChome×5、博客來、FriDay、growth×4、optlog×11，約 4.5 MB）
   原地用 `__bootDefer(名稱, () => …)` 包起來（訂閱內容一字不改），等三條觸發取先到的、只跑一次：app.js 第一批 app/main 快照發的 `mainFirstSnapshot`、
   `__setupCloud` 失敗發的 `cloudSetupFailed`、保險 20 秒。🔴 **新增開站訂閱要嘛放進 `__bootDefer`，要嘛確定它很小、登入就需要**（`scripts/boot-subs-defer.test.cjs` 會數 23 份）。
   - 唯讀觀測點（不以 `__cloud` 開頭，防護碼仍是 37／59）：`__bootSubsReady()`（`{started, reason, ranAt, done, pending}`）、`__bootSubsWhenReady(ms)`（不 reject）、
     `__profitDocReady()`（＝app/profit 收到真快照）。本機測試 `__bootSubsSlowMock(秒|false)`（只在 localhost，重新整理才生效）。
   - **`__ensureProfit` 多等一件事**：profit.js 照舊馬上 import，但 `__profitReady` 要等 23 份到齊（最多 `PROFIT_BOOT_SUBS_WAIT_MS`＝15 秒，逾時照常放行、Console 列出還沒到的）。
     所以淨利表、KPI、PChome、工作日誌、健檢在資料到之前維持既有的「…載入中」佔位，profit.js 看到的狀態跟改版前一樣。
   - **W1～W4 擋板**（profit.js `_profitDocBlocked`）：app/profit 還沒收到真快照時，整欄覆蓋、基底取自記憶體／本機的設定一律不存——`_cloudWrite`（分析／成長／測試規則）、
     `saveTagDefs`、評分表三支（`saveScore*All`）、`saveSplits`（回 `{profitNotReady:true}`）。⚠ 離線時這幾種設定改不了（刻意的）。
   - 🔴 firebase.js 只能有一行用 Event 建構子（cloudStoreReady），`ec-offline-on` 靠它找防護碼貼入點；新事件一律用 CustomEvent。

## 資料與後端

### 登入底層 `window.__ecAuth`（#381 塊 1，2026-12-30）
- 在 firebase.js 開頭，用 Firebase Authentication（第 4 行 import）。**現在的登入方式還沒換**，正式站沒有人有 Firebase 登入；這裡只是之後上鎖要用的底層。
- 四個方法：`ready()`（等 Firebase 確認這台有沒有登入過，回 `{uid,email}` 或 null）、`currentUser()`（同一個內容，不等）、
  `project()`（`{projectId, isTest}`）、`restFetch(url, init)`。
- 🔴 **名字不可以用 `__cloud` 開頭**：唯讀防護與 TEST_NOWRITE 會把它的方法換成空的。所以它不算進 37／59，也不受本機防寫保護。
- 🔴 **直接連 Firestore REST 一律走 `__ecAuth.restFetch`**，不要自己 `fetch`；專案名稱從 `project().projectId` 拿，不要寫死。
  有登入就帶登入憑證；沒登入就原封不動送出；有登入但拿不到憑證就丟錯、不送。只能連目前專案的 Firestore，其他網址丟錯。
- **測試專案**：只有 `localhost`／`127.0.0.1` 的 **port 8002** 連 `ec-login-test`，畫面上方有固定橫幅；其他一律正式專案，沒有網址參數或開關。用 `ec-serve-test` 起站。
  🔴 8002 **只換資料庫**：LINE 通知、原始檔保存仍是正式的，在 8002 不要按。
- node 測試 `scripts/ec-auth-base.test.cjs`。

### Firebase Firestore 結構
- `app/main` — 主資料文件（帳號、部門、員工、平台營收、洞察表…）。
  透過 `window.__cloudStore`（`getDoc` / `setField` / `removeField(s)` /
  `subscribe`）存取。`getDoc('server')` 強制讀伺服器現值（`getDocFromServer`，不吃本機快取），
  無參數仍是原本的 `getDoc`；「從試算表同步」比對 / 寫前 / 寫後驗證都用它。
- `app/profit` — 淨利表「當期」資料（避免單檔撞 Firestore 1MB 上限）。
- `app/profit_notes_2026`、`app/profit_notes_2026_2`（archive docs）— 舊月份的廣告調整（`ec_notes`），延後訂閱。
  `app/profit_2026_05` 是 2026/05 的舊報表封存，**已不載入，文件留著不刪**（那 4 份報表 `profits` 都有，畫面一直用 `profits` 那份；不要載回來，會把舊版填進記憶體）。
- `notes_archive` collection — 廣告調整的新封存（#436 第 ⑤ 塊），**每通路每月一份**，doc id `{通路}__{YYYY-MM}`（例 `好麻吉__2026-09`）。上面兩片舊封存不動、維持唯讀照常讀，之後不再往裡面放。
  形狀 `{ schema:1, shop, month:'YYYY-MM', state:'copied'|'done', notes:{ first|second|full: { 品號:{adjustments:[…]} } }, src:{ keys, sig, codes }, createdAt, createdBy, doneAt?, doneBy? }`，
  只放 app/profit 原本有的那幾把。通路清單寫死在 firebase.js `NOTES_ARCHIVE_SHOPS`（四家＋測試通路），**新增蝦皮通路要加**。
  - **讀取**：firebase.js 把每份展開回 `ec_notes|{通路}|{YYYY/MM}|{半月}` 併進 `_profitMem`（舊兩片 → 新封存 → app/profit），所以讀取端（淨利表、跨期次數、洞察表 `profitNoteHistoryFor`、工作日誌）都沒改。
    訂閱跟舊兩片同一組：`__loadArchiveSubs`（進蝦皮個別通路、工作日誌、健檢；#436 ⑤ 起洞察表打開商品調整彈窗也會觸發）。整個 collection 一個監聽、開 `includeMetadataChanges`。
    `__profitArchivesReady` 多一個條件：新封存最近一次快照來自伺服器、沒有訂閱錯誤、沒有不合法的文件（不合法的不併進畫面，寫入一律擋下）。
  - **唯讀判斷**（profit.js `_notesWriteBlockReason`）：app/profit 有這把 ⇒ 放行，**但**封存已就緒而且這把在 `done` 的新封存裡 ⇒ 已封存（舊分頁寫回的殘留）。
    `done` 的 key 又出現在 app/profit 時，畫面以封存為主、逐品號補上殘留多出來的紀錄（`naOverlay`，不刪任何東西），Console 警告一次。
  - **寫入**：只有淨利表頂端「🗄 封存廣告調整」（profit.js `openNotesArchiveTool`，管理員才看得到；app/profit 快滿提醒卡也有「開啟封存工具」）。透過 `window.__cloudNotesArchive`，三支都是交易：
    `createMonth`（文件不存在才建立，state `copied`；`done` 一律拒絕、`copied` 要帶 `replaceCopied`）、
    `commitDelete`（同一個交易讀 app/profit 與封存，逐品號相同才用 FieldPath 刪 app/profit 那幾把、同時改成 `done`）、
    `restoreMonth`（回搬：寫回 app/profit、刪封存；app/profit 已經有任何一把、或寫回後大小／索引 ≥ 90% 就不做）。
    成功回 `{ ok:true }`，條件不符回 `{ ok:false, why }`（什麼都沒寫），被唯讀／本機防護擋下回 `undefined` → 一律 `r && r.ok`。
    工具流程：0 檢查（只讀，「試跑」只做到這裡）→ 下載備份 JSON → 複製 → 讀回逐品號比對 → 刪舊欄位＋生效 → 最後讀回。任何一步不符就停、白話原因留在視窗。
    檢查會擋：月份還沒結束（測試通路例外）、這台有沒同步的這個月調整、key 也在舊兩片、目標已是 `done`、內容不是物件、新文件超過上限 60%。
    純函式（盤點、產生、比對、合併）在 firebase.js `NOTES_ARCHIVE_PURE_BEGIN/END`，對外是 `window.__notesArchivePure`；不用 app/profit 的 updateTime 當鎖（任何人改任何格都會變），改用交易內逐品號比對。
  - 🔴 **第一次正式封存前要請大家重新整理**：舊分頁不訂閱新封存，被搬走的月份在舊分頁會整個消失、而且被當成可以改（寫回 app/profit 變殘留）。工具要勾「已請大家重新整理」才會封存。
  - 🔴 **回滾**：先在工具裡對每個 `done` 月份按「回搬」，**全部回搬後才能還原程式**；順序反過來，舊程式看不到新封存，那些月份會從畫面消失、變成可以改。回搬會讓 app/profit 漲回來，超過 90% 會自動停。
  - 除錯（都是唯讀，不以 `__cloud` 開頭）：`__notesArchiveState()`、`__notesArchiveWhere(key)`、`__notesLocalDirtyKeys()`、`__profitDocStats({compute:true}).notesArchive`。
- `app/growth_{通路}`（好麻吉 / 玩樂 / 森之旅 / 維克）— 商品調整（#436 第 ③ 塊，從 app/profit 的 `ec_notes|{通路}_growth` 搬出，每通路一份，開站就訂閱）。透過 `window.__cloudGrowth`：讀 `getDoc(shop, 'server')` / `subscribe`；寫只有 `writePaths(shop, pairs)`（逐品號 FieldPath；🔴 文件不存在就失敗、**不會自動建立**，所以不走 `kpiWriteTo`）。
  形狀 `{ items:{ 品號:{adjustments:[…]} }, migratedAt:數字, migratedBy, legacySeen:{ 品號:指紋 } }`。`_profitMem` 的 key 名不變（`ec_notes|{通路}_growth`），讀取端（淨利表、洞察表、工作日誌、匯出）都不用改。
  - **切換判斷**（每個通路各自，`window.__growthRoute(通路)`）：文件有數字 `migratedAt` ⇒ 讀寫都走新文件（`new`）；伺服器確認沒有這份文件 ⇒ 完全走 app/profit 舊欄位（`old`）；沒有文件但快照來自快取 ⇒ 不算數（`loading`）。測試通路沒列管（`none`），一律舊路徑。新增蝦皮通路要改 firebase.js `GROWTH_SHOPS`。
  - **寫入**：`syncNotesMerge` 每次都重讀伺服器決定路徑，🔴 讀不到就算失敗、絕不退回寫舊欄位（代價：沒搬的通路離線時同步商品調整也會失敗）。已搬的通路走 `_syncGrowthDoc`：只寫 dirty 的品號，寫完讀回比對。
  - **舊欄位還在 / 又出現**（舊分頁寫的）靠 `legacySeen` 判斷：指紋相同＝看過，忽略；不同＝把新文件沒有的紀錄合併進顯示、Console 警告、下次同步補寫進新文件並更新指紋。不刪任何東西（舊分頁的刪除不會生效、改字會留兩筆）。🔴 **不能只看「新文件沒有」**：新文件刪掉的紀錄會一直復活。
  - **搬家**：Console 腳本在 `ec-backup\04_工具與文件\growth搬家\`（不進 repo），一次一個通路；步驟 4 刪舊欄位才省到空間。指紋共用 `window.__growthPure.sig`（純函式在 firebase.js `GROWTH_PURE_BEGIN`）。
  - 🔴 **回滾**：先對每個已搬的通路跑回搬（步驟 6），**全部回搬後才能還原程式**；順序反過來，舊程式看不到新文件，商品調整會從畫面消失。
  - 除錯（都是唯讀，不以 `__cloud` 開頭）：`__growthState()`、`__profitDocStats({compute:true}).growth`。本機測試 `__growthMock('維克')`、`__growthMock('維克',{residueCode:'品號'})`（只在 localhost、資料只在記憶體）。
- `app/optlog_{店}`（甲配 / 乙配 / MO+麻吉 / MO+森之旅 / MO+玩樂 / PChome / 博客來 / FriDay / 酷澎 / 麻吉 / 露營館）— MOMO 優化紀錄與墓碑（#436 第 ④ 塊，從 app/profit 的 `ec_momo_optlog|{店}`、`ec_momo_optlog_del|{店}` 搬出，每店一份，開站就訂閱）。透過 `window.__cloudOptlog`：讀 `getDoc(shop, 'server')` / `subscribe`；寫只有 `writePaths(shop, pairs)`（逐品號、逐墓碑 FieldPath；🔴 文件不存在就失敗、不會自動建立）。
  形狀 `{ items:{ 品號:[紀錄] }, tomb:{ 紀錄身分:{at,by} }, migratedAt:數字, migratedBy }`。`_profitMem` 的 key 名不變（`ec_momo_optlog|{店}`），讀取端都不用改。PChome 自己的優化紀錄在 `app/pchome_optlog`，跟這裡無關（`ec_momo_optlog|PChome` 只有補成本）。
  - **切換判斷**（每家各自，`window.__optlogRoute(店)`）：文件有數字 `migratedAt` ⇒ `new`；伺服器確認沒有這份文件 ⇒ `old`（走 app/profit）；沒有文件但快照來自快取 ⇒ `loading`；訂閱失敗 ⇒ `error`；沒列管 ⇒ `none`。🔴 **新增會寫優化紀錄的店要加進 firebase.js `OPTLOG_SHOPS`**；沒列的照舊寫 app/profit，資料不會掉，Console 會警告。
  - **寫入**：`momoSyncOptlog` 每次重讀伺服器決定路徑，🔴 讀不到就算失敗、絕不退回寫舊欄位（代價：沒搬的店離線時同步也會失敗）。已搬的店走 `_syncOptlogDoc`：只寫有變的品號與墓碑，寫完讀回比對。sweep 仍是「localStorage 有就撿」，但都由 `momoSyncOptlog` 決定路徑；沒有差異就不寫。
  - **本機未同步的紀錄**：同步讀 `_optlogLocalForPush`（記憶體 ∪ localStorage），開頁時 `_optlogHydrateOnce` 把 localStorage 比雲端多的補回記憶體並列入待推。🔴 不能只讀 `momoLoadOptlog`：它先回雲端版，沒同步就重新整理的紀錄會被合併結果蓋掉。
  - **工作日誌**：🔴 `momoUpdateDailyProgress` 在所有家都到位（`_optlogDpReady`，走 `__optlogReady`）之前不算、不寫、不推，到位後 `_optlogDpFlush` 補算。不擋的話算出來的次數會換掉當天的 `momo-summary`，再整份推上雲。
  - **舊分頁寫回舊欄位**：靠紀錄 id、`editedAt` 與墓碑判斷（`_optlogAbsorbOld`，底層是 `momoMergeOptlog`）：新文件沒有、也沒有墓碑的才算殘留，合併進顯示、Console 警告、下次同步補寫。**不用 legacySeen**，所以舊快照晚到不會誤報。舊欄位不自動刪，用腳本 7 清。
  - **搬家**：Console 腳本在 `ec-backup_工具與文件optlog搬家`（不進 repo），看裡面的讀我；一次一家，步驟 4 刪舊欄位才省到空間。沒資料的店用腳本 8 建空文件。
  - 🔴 **回滾**：先對每家已搬的店跑步驟 6 回搬，**全部回搬後才能還原程式**；順序反過來，舊程式看不到新文件，優化紀錄會從畫面消失。
  - **已知問題（沒修、照原樣搬）**：同步是逐品號聯集，改品號後舊品號的紀錄會被雲端併回來（甲配有 25 筆同 id 出現在新舊品號底下），刪除商品也一樣。
  - 除錯（都是唯讀，不以 `__cloud` 開頭）：`__optlogState()`、`__profitDocStats({compute:true}).optlog`。本機測試 `__optlogMock('乙配')`、`__optlogMock('乙配',{residueSku:'品號'})`（只在 localhost、資料只在記憶體）。
- **雲端文件容量提醒**（app.js `__profitCapCheck`，只有管理員）：app/profit ≥85% 黃卡、≥95% 紅卡；`app/growth_*`、`app/optlog_*` 任一份 ≥70% 黃卡、≥90% 紅卡（`__profitCapDocs`），卡片寫出是哪一份。索引比例也算。
  - 2026-11-19 加 `momo_products/*`（標籤「MOMO 商品主檔」）與 `app/insight_*`（「洞察表資料」），門檻同 70%／90%。要列哪些文件、名稱與標籤由 `__profitCapGroups(s)` 給，`__profitCapDocs(groups)` 只管門檻與排序。
  - 🔴 **不為了提醒多讀任何東西**：firebase.js `capDocSnaps` 只記既有訂閱收到的快照（洞察表開站就訂閱；MOMO 商品主檔要進過 MOMO 或酷澎頁），`__profitDocStats()` 的 `momoProducts`／`insight` 沒訂閱到就沒有那一項（不是 0）。
  - 推 `momo_products` 前的單檔上限防線（profit.js `_momoDocCapGuard`，三處 `__cloudMomo.setShop` 都先過）：用 `window.__momoDocMeasure`（Firestore 實際大小，唯讀、不以 `__cloud` 開頭）量這一包，超過 `MOMO_DOC_BLOCK_RATIO`（95%）就 throw「…已接近雲端單檔上限…」、不推、dirty 與 lastpushed 不動。新增直接呼叫 `setShop` 的地方要接這支（`scripts/cap-docs.test.cjs` 會數）。
  - `MOMO_DOC_WARN_KB`（700，存檔時用 JSON 長度量）的彈窗與 toast 只有管理員看得到，其他人只留 console；門檻與量法沒動。Console 只讀：`window.__momoLastDocCap`。
- `app/kpi` — KPI 月結表（`months.{YYYY-MM}.{路徑}` + `meta.{YYYY-MM}.{路徑}={by,at}`）。
  透過 `window.__cloudKpi.writePaths` **逐格 FieldPath 寫入**、多人同時填不互蓋；記憶體仍轉回
  `Store._profitMem._kpi_v1` 陣列供讀取端用。舊的 `app/profit._kpi_v1` 是搬移前的備份，**不要再寫它**。
  填寫模式的**異常警示**（格子下方「⚠」、標題「⚠ 有 N 格請再確認」、左側清單 ⚠、「ⓘ 警示規則」）是純前端即時算、
  **不寫雲端、不擋存檔**；門檻只改 profit.js `KPI_ANOMALY_RULES`（說明彈窗從它產生），Console 只讀查看 `__kpiAnomalyReport('YYYY-MM')`。
  - **蝦皮成本跟著撥款走**（2026-11-13，老闆決定；塊 1～3）：KPI 蝦皮的訂單數、商品成本、包裝費筆數改成「這個月有撥款的訂單」，跟營收（進帳報表）同一批。
    - 來源：淨利表 → 蝦皮 → 對帳 →「成本配對（進帳 Excel × 莫筆克）」區（profit.js `reconMatchHtml`／`reconMatchSave`），存在 `sources.{撥款月}.shopee.matched.{店}`，
      形狀 `{ schema:1, orders, matched, cost, ordersPlain, ordersNoPack, refund:{orders,cost,amt}, cancelled:{n,amt}, missing:{n,amt,noFile,byMonth}, needMonths, mobicFiles:{月:{file,fileModified}}, income:{file,fileModified,sheets,range,dupRows,dupCross}, ack:{n,amt}|null, by, at }`。
      🔴 **只存彙總**：訂單編號、買家帳號、賣家帳號、已取消／找不到的明細、取消原因一律不上雲（只在記憶體、只顯示在畫面）。
    - 進帳報表 Excel 讀所有 `Income`／`Income - N` 分頁，**照每筆「錢包入帳日期」分月**（一份可以是一個月或好幾個月，多月勾選後同一次 `writePaths` 寫入）。莫筆克可傳多份，一份一個下單月（「建立」分頁、整月）。
    - 配對規則（純函式在 profit.js `SHOPEE_COST_MATCH_PURE_BEGIN/END`，`RECON_MOBIC_PURE_BEGIN/END` 是 `_reconMobicCalc`）：撥款單配到莫筆克已出貨列 ⇒ 算成本；
      莫筆克只有已取消列（幾乎都是退貨：客辦退貨／未取退貨／退換貨取消，退回的貨補回莫筆克庫存）⇒ **不算成本**、列出來；找不到 ⇒ 不算成本、要勾確認才能存；退款單成本照算；訂單數＝撥款單數（含已取消、找不到）。
      缺莫筆克的下單月份（noFile）> 20 單或 > 撥款單 1% ⇒ 擋下（`RECON_MATCH_NOFILE_MAX`／`_PCT`）；同一個賣家帳號傳兩欄 ⇒ 擋下。
    - KPI「從對帳單帶入」（`_kpiShopeeCalc`）：有 matched 的店用它；**沒有的店照舊用 `sources.{月}.shopee.mobic`（下單月），數字與算式不變**，帶入視窗加黃字「舊口徑（下單月）」預設不勾。rev／fee／ads 不受影響。
    - 帶入前快照：塊 3 起寫 `snapshots.{月}.preAutofillShopeeV2`（V1＝`preAutofillShopee` 是 2026-10-16 回補時存的、只存一次）；`__kpiShopeeRestore(月)` 預設 V2，`{ver:1}` 用 V1。
    - 驗證工具（唯讀，不以 `__cloud` 開頭）：`__kpiShopeeAutoSnap()`（2026-01～10 的 sources／calc／帶入計畫／regression 快照，`copy(JSON.stringify(...))` 存 ec-backup，改程式前後各拍一次，用 `scripts/kpi-shopee-matched.regress.cjs` 比對）；
      `__kpiShopeeMatchedMock({...}|false)`（只在 localhost、只改記憶體裡 `_kpiV2.cloud` 的拷貝，模擬開著時不要按存檔／帶入）。node 測試：`scripts/shopee-cost-match.test.cjs`（`SHOPEE_SAMPLE_DIR` 指真樣本，樣本不進 repo）。
    - 沒有新增雲端物件或寫入方法（讀寫都走 `__cloudKpi.getDoc`／`writePaths`），本機防寫物件數不變。
    - 部署這版後要請大家重新整理：舊分頁按「從對帳單帶入」會用舊口徑覆蓋，而且不會留 V2 快照。
- `app/insight_{shop}`（玩樂 / 好麻吉 / 森之旅 / 維克）— 洞察表資料，每通路一份 doc，欄位名是**含點的字面 key**
  `ec.insight_{shop}_{master|weeks|notes|perf}`，透過 `window.__cloudInsightByShop` 存取。
  **洞察表正式資料只在這四份 doc。** 開站不等這四份（背景載入、還沒到時擋寫入），見「啟動流程」第 4 點。`app/main`、`app/insight` 裡若有 `ec.insight_*` 欄位，一律在讀取端忽略
  （app.js `_dropInsightKeys`：開站合併與 app/main 訂閱都先濾掉，訂閱再從 `Store._mem` 補回通路版），不會被讀進來、
  開站也不會去刪它們。只濾 `ec.insight_`（含底線）開頭；`ec.insightMigrated` 這類沒有底線的 key 照常讀。
  調整紀錄（`_notes`，形狀 `{ 品號: { text, adjustments:[{date,text,by?,editedBy?,editedAt?,opId?}] } }`）
  另有 `updateNoteTx(shop, code, applyFn)`：runTransaction 讀這個商品 → `applyFn` 算新內容 → **只寫回這一個商品**
  （`FieldPath(notesKey, code)` 兩段，notesKey 必須當單一段）。回傳 `{ ok, missing, changed, already, entry, error, unknown }`；
  被唯讀 / 本機防護擋下時回 `undefined`，呼叫端一律 `r && r.ok`。`applyFn` 用 marketing.js 的純函式
  `_insNoteApplyOps`（一次交易套多個 op，底層是 `_insNoteApplyOp`）。
  **洞察表調整彈窗（`openInsightNoteModal`）存一筆寫一筆**（#269）：新增 / 編輯 / 刪除 / 長期備註各自一個交易，
  沒有「本機待同步」、也沒有洞察表的「☁ 同步雲端」鈕了。新增帶 `opId`（沒確認的輸入重按沿用同一個，交易重跑不會重複）；
  長期備註只在失焦 / 關窗時寫，帶 `base` 做 compare-and-set（別人剛改過就不蓋、提示）。
  詳細的寫入期間畫面、提示文字、草稿（`ec.insightNoteDrafts`）見 marketing.js `openInsightNoteModal` 與 `_insNoteResultMsg`。
  - **匯入調整**（2026-12-30；工具列「📥 匯入調整」）：🔴 開放的通路只有 marketing.js `INS_NOTE_IMPORT_SHOPS` 一份清單（目前只有玩樂），按鈕、開窗、確認、`updateNotesTx` 都看它；開放其他通路只改這裡。
    - Excel 第一個分頁讀「編號」「調整內容」兩欄（編號照畫面文字讀，前面的 0 不掉）；先預覽，按確認才寫。今天已有調整、對不到母表、檔案內重複、空白的不匯入。沒有取代模式。
    - 寫入只有 `updateNotesTx(shop, plan, expect)`（firebase.js `INS-NOTES-TX-PURE`）：一批＝一個交易，讀雲端最新內容 → marketing.js `insImpTxPlan` 再判斷一次 → 只用 FieldPath 寫回這批商品（新增共用 `_insNoteApplyOp`）→ 從伺服器讀回，每個 `opId` 都在才算成功。
      🔴 不可以改成連續呼叫 `updateNoteTx`。整份文件匯入後超過 85% 就整批不寫（`error:'cap'`）；讀回有缺會隔一下再讀，總共最多約 10 秒；逾時也走同一支查證，`checked:true`＝雲端沒有、`unknown:true`＝連查證都讀不到。被防護擋下回 `undefined` → 一律 `r && r.ok`。
      🔴 讀回用「只讀的交易、讀完就中止」（`readServer`），不可以改回 `getDocFromServer`：文件有訂閱時 SDK 直接回訂閱手上的內容，交易剛寫完會讀到舊版。`updateDoc`／`writeBatch` 不會誤報（SDK 會先套用自己的寫入），但讀到的也不是獨立向伺服器查證。
    - `opId` 由通路＋日期（台灣時間）＋編號＋內容算出（`insImpOpId`），重按、關窗重匯同一份都不會重複新增。
    - 🔴 調整紀錄存在哪裡只由 firebase.js `insightNotesLoc(shop)` 決定（`updateNoteTx`、`updateNotesTx` 共用），之後拆檔（#623）改這裡；讀取端（`Store.get('ec.insight_*_notes')`）要另外接。
    - 本機測試 `__insNoteImportMock(true|'other'|'timeout'|'lost'|'stale'|false)`：只在 localhost，只改記憶體。node 測試 `scripts/insight-note-import.test.cjs`。
  - **四個欄位的形狀**（2026-11-19 盤點；上傳三種都是 `Store.set` 整個欄位覆蓋、當下直接寫雲端，沒有 dirty／待同步）：
    - `_master`＝`{ byCode:{ 品號:{ id, name, mocbicName } }, sheet, rawRows, headers, uploadedAt, uploadedBy }`。母表上傳是合併式：同品號覆蓋、新品號加入、**舊品號不會被拿掉**（一份檔一次寫四個通路）。
    - `_weeks`＝陣列（新→舊，最多 4 格，可能有 null 槽）：`{ products:[{ code, name, stock, demand, revenue, profit, qty }], period, periodKey, rawRows, uploadedAt, uploadedBy }`。上傳「上週」而且期間不同時往後推一格、截成 4 格；第 4 格是隱藏的（算「上上上週」分類）。每週另有選填的 `perfPack`（那一週的曝光、點擊率、轉換率，見下方「每週曝光」）。
    - `_perf`＝`{ byShopeeId:{ 商品ID:{ impressions, clicks, ctr, convRate } }, rawRows, uploadedAt, uploadedBy }`，每次上傳整份換掉；曝光與點擊都是 0 的商品不存。2026-12-23 起另記 `from`、`to`（含當天，'YYYY/MM/DD'）、`fileName`；舊版上傳的沒有。
    - `_notes` 見上；它是唯一會一直累積的欄位。
  - **瘦身（2026-11-19）**：`_perf` 每個商品不存 `name`、`_weeks` 每列不存 `cost`——全 repo 沒有讀取端（畫面品名來自 `_weeks` 與 `_master`，獲利另外存）。
    每週銷售上傳時會把既有幾週每列的 `cost` 一起拿掉（`_insWeeksStripCost`）。沒有搬正式資料：舊資料裡的 `name`／`cost` 照常讀得進來，各通路下一次上傳後自然消失；舊分頁上傳會把它們寫回來，不影響正確性。
    純函式在 marketing.js `INS-SLIM-PURE-BEGIN/END`，node 測試 `scripts/insight-slim.test.cjs`（`INSIGHT_BACKUP_JSON` 指到 v3 備份檔時用真實資料模擬大小）。🔴 之後要在畫面用到這兩樣，要先改回來存、再請大家重新上傳。
  - **上傳前單檔上限預檢（2026-11-19）**：母表／每週銷售／商品表現三個上傳入口在 `Store.set` 之前先過 marketing.js `_insDocCapGuard`／`_insDocCapGuardAll`，
    用 firebase.js `window.__insightDocMeasure(shop, key, value)`（既有訂閱的快照把這次要寫的欄位換進去算大小；唯讀、不多讀、不以 `__cloud` 開頭）量寫上去之後整份文件多大，
    超過 `INS_DOC_BLOCK_RATIO`（95%）就 throw「{通路}洞察表資料已接近雲端單檔上限（目前 xx.x%），這次沒有上傳，雲端資料沒有變。請通知 Keani 處理。」：不寫、不跳「已上傳」、不重畫、記憶體不變。
    同一個通路一次換兩個欄位（商品表現：`weeks`＋`perf`）用「兩個都換掉之後」的大小判斷（`insDocCapCheckAll` 自己合計），🔴 不可以分開各量一次。
    母表是四個通路先全部算好、全部檢查完才寫，有一個超過就全部不寫。量不到（快照還沒到）⇒ 放行並在 console 留一行。**調整紀錄（`_notes`）不擋**，留下的 5% 就是給它用的。
    🔴 新增會寫 `ec.insight_*_{master|weeks|perf}` 的入口要接這支（`scripts/insight-capguard.test.cjs` 會數）。Console 只讀：`window.__insLastDocCap`。上傳卡的 ✕ 清除（只會變小）沒有接。
  - **每週曝光（2026-12-23）**：`_perf` 只有最新一份、下週就蓋掉，所以每週另存一份在 `_weeks` 那一週的 `perfPack`：`{ v:1, from, to（含當天）, uploadedAt, uploadedBy, fileName, rows }`，
    `rows` 是一個字串「商品ID,曝光,點擊率,轉換率;…」（比率 6 位小數）。🔴 不要改成以商品 ID 為 key 的物件（索引與容量會多好幾倍）。讀寫只走 marketing.js `insWpPack`／`insWpUnpack`，壞掉當作沒有資料、console.warn。
    純函式在 `INS-WP-PURE-BEGIN/END`，node 測試 `scripts/insight-weekly-perf.test.cjs`。畫面、分類、舊的「匯出 Excel」仍只讀 `_perf`。
    - **上傳商品表現**（`insWpFilePeriod` → `insWpPerfPlan` → `insWpPerfApply`）：檔名有「8碼_8碼」就用檔名，沒有就推算成上傳日（台灣）之前最近一個已結束的週一～週日，並標「依上傳日推算」。
      最新那週＝存進那一週＋換 `_perf`；較舊的某週＝只存那一週；比最新週還新＝只換 `_perf`，等銷售上傳時自動放進去；比最舊還舊、中間缺那一週＝擋；不是 7 天＝標紅，確認後只換 `_perf`、不算任何一週；0 個商品＝擋。
      寫入前先過 `insWpShopCheck`：拿檔案的商品 ID 跟四家母表比，門檻 50%（2026-12-28 正式資料實測：對的檔 89～95%，傳錯 0～0.1%）；確定是別家就擋下，四家都對不起來只標紅。
    - **上傳銷售排行**（`insWpSalesPlan`，三個格都走）：同一週重傳保留原有的 `perfPack`；往後推時跟著那一週走；這一週沒有而 `_perf` 期間剛好相同就放進去。
    - 🔴 `_perf` 要被換掉、或週次要往後推之前，一律先過 `insWpKeepPerf`（把舊 `_perf` 補進它所屬、還沒有 `perfPack` 的那一週），不然舊分頁傳的、上線前傳的那一週會丟。新增會換 `_perf` 或 `_weeks` 的入口要照做。
    - **✕ 商品表現**：`_perf` 設 null，同一期間那一週的 `perfPack` 一起拿掉。**✕ 某一週銷售**：那一週連同 `perfPack` 一起清掉。
    - **匯出四週資料**：每週 7 欄（營收、淨利、銷量、可用庫存、曝光、點擊率、轉換率），由新到舊；每週用自己的 `perfPack`，只有最新週沒有時才用 `_perf`（有期間要完全相同，沒期間看上傳日晚於最後一天）。
      沒有就留空、不填 0，完成提示列出缺的週次。列仍是「四週內有銷售列的商品」：完全沒有銷售列、或母表對不到商品 ID 的，曝光不會出現在匯出檔。
    - **已知限制**：舊分頁重傳商品表現只換 `_perf`，已經有 `perfPack` 的那一週不會跟著更新；要用新版再傳一次。部署後要請大家重新整理。
    - **回滾**＝還原這個 commit（要 bump 版號），不用搬資料：舊程式忽略 `perfPack` 與 `_perf` 的 from／to／fileName，往後推週時 `perfPack` 會跟著留下。
      但舊程式**重傳同一週銷售會弄丟那一週的 `perfPack`**（整週物件重建），✕ 商品表現也不會清 `perfPack`；重新上線後要核對那幾週。
- `app/main` 欄位 `ec.adjOwnerTimeline` — 通路負責人的雲端設定（#306），
  形狀 `{ v:1, segs:[ { shop, from:'YYYY-MM-DD', owner:<username>, ownerName, by, at:<數字> } ] }`，一段只管一個通路。
  - **讀取**：daily.js 寫死的 `ADJ_OWNER_TIMELINE` 是 BASE，永遠參與；雲端段疊在上面，某通路某天＝生效日 ≤ 那天裡最新的一段。
    雲端只能存 `from > '2026-10-01'`，**不可能改到 9/30 以前**。雲端任一段不合法 ⇒ **整份不用、退回 BASE**（不部分採用）。
    `owner` 存 username，顯示時轉成目前姓名（對不到 → `ownerName` → `owner` 原字）。查詢一律走 `adjOwnerOf` / `adjShopsOf`。
  - **寫入**：只有 daily.js `openAdjOwnerConfigModal` 的存檔流程（工作日誌「通路進度（今天）」卡標題旁的 ⚙，admin 才看得到、才開得了）。
    **不經 `Store.set`**：讀伺服器現值（`getDoc('server')`）跟開窗時比對 → `_adjOwnerPlanCheck` → `__cloudStore.setField` → 再讀回比對，
    不一致就紅字、不關窗。畫面靠 app/main 訂閱更新重畫。
  - **規則**：只有管理員；已生效的段落鎖住，生效日當天可改可刪、隔天鎖住；生效日只能今天或以後（**台灣時間**，`_adjTaipeiToday`）；
    每通路同一天一段；負責人只能是未停用、未刪除、非 view、非共用帳號（`SHARED_ACCOUNTS`）的人；負責人後來被停用**不會自動換人**（只顯示「已停用」）。
  - 🔴 **不要做「可以改已生效段落」的功能**：沒有 by 的紀錄是用日期推算負責人，改舊段落會讓 9/30 以前靠推算的紀錄**整批換人**，
    畫面上不會有任何提示。要更正歷史請改程式（`ADJ_OWNER_TIMELINE`）並留紀錄。
  - **換通路負責人**＝管理員在工作日誌「通路進度（今天）」卡的 ⚙ 設定，不用改程式、不用開 PR。
    `ADJ_OWNER_TIMELINE` 只在要更正 2026-10-01 以前的歷史時才改。
  - `ADJ_ALL_SHOPS` 維持寫死（由 BASE 推導），**不要從雲端推導**。注意它不是唯一一份通路清單：marketing.js 另有多份寫死的
    `INSIGHT_SHOPS`、firebase.js 也有一份，新增通路時要一起改。
  - ⚠ 「只有管理員」只是**前端防呆**，Firestore 規則全開；`_adjOwnerPlanCheck` 是寫入前最後一道把關，畫面限制只是方便操作。
- `profits` collection — 每月每賣場一份獨立 doc（doc id 用 `__` 取代 `/`）。**近月窗口（#428）**：只即時訂閱近 3 個月，舊月份要用才讀。
  - **訂閱**：`firebase.js` `__subProfits` 每通路一條範圍查詢（今天的月份往前到 M-2，台灣時間；上限不封頂），通路清單 `PROFITS_SUB_SHOPS` 寫死，**新增蝦皮通路要加**。起點記在 `window.__profitsWindowFrom`。`ec|filemeta|*` 不載；`ectest|*` 進測試通路選了期間才讀。
    `__profitsCollectionReady` 語意＝所有通路的近月都收過伺服器快照。🔴 監聽要開 `includeMetadataChanges`，不然 ready 可能永遠 false。
  - 🔴 **月份狀態看 `_reportMonthState(通路, 'YYYY/MM')`（`loaded`／`loading`／`failed`／`idle`）**，不看記憶體或 localStorage 有沒有；`loaded` 才能相信「沒有這份」。讀不到不等於沒有。`lsLoad` 對窗口外還沒讀的月份回 null，不讀本機舊版。
  - **按需讀**：`_reportEnsure(通路, [月份…])`（同一批只發一次、相鄰月份併成一次查詢、結果過守衛寫進記憶體、發 `profitDataReady`；絕不 reject，回 `{ok,failed}`）。`_reportCloudIndex()`＝ts 目錄（`state` 不是 `ok` 時不能推論任何事）。
    舊月不是即時的：別人重產後要重新選月（已載入超過 1 分鐘會背景更新）或重新整理才看得到。
  - **新增讀舊月份報表的地方要先 ensure**。產生報表（`_doGenerate`）上期讀不到就擋下、不存不推；等待中期別變了也停下。`getPrevPeriodMap` 沒 `loaded` 就丟錯。
  - **同步保險**：遷移、沒存穩、一鍵整理在窗口外都看 ts 目錄（`_reportCloudOf`），目錄沒到就等，絕不當成雲端沒有。
  - **舊 `r.note`**：只存在 2026/03～05（`_LEGACY_NOTE_MONTHS`）、沒有寫入端了。不為它載整段歷史：抽出來存本機 `ec_report_legacy_notes_v1`，ts 沒變就不再讀；還沒讀完時計數顯示「N+」、彈窗顯示載入中。按需讀回時發現其他月份有 `r.note` 會 console.warn。
  - **工作日誌**：處理數靠 `ec_notes`，看窗口外的月份時補讀該月和前 1 月（`__dailyReportNeed`），看到 2026/06 以前再加 03～05；紀錄引用到更舊的期別或查不到品名時再往外讀。品名版本可能跟全載不同（2026/03 有 24 筆，使用者已接受）。
  - **健檢**：`__healthProductSnapshot` 沒讀到回 `pending`，`_hlRunQueue` 不快取，事件到了再排；讀取失敗回 error。**都不是沒資料**。
  - **回滾**：還原這個切換的 commit（`firebase.js` 與開關要一起），只改開關不算回滾。部署後舊分頁仍是全量訂閱，不影響資料，但要請大家重開。
  - 除錯（都是唯讀，不以 `__cloud` 開頭、不影響本機防寫物件數）：`__reportWindowState()`、`__profitsSubState()`。
- `app/inventory` — 庫存（取代 Google 試算表「元創數位公司庫存&MOMO庫存統計表」），**不放 app/main**。透過 `window.__cloudInventory`：
  讀 `subscribe(cb, onErr)` / `getDoc()`；寫只有 `writePaths(pairs)`（同 `__cloudKpi` 的 FieldPath 逐格寫入、共用 `kpiWriteTo`），
  成功回 `{ ok:true }`，被唯讀 / 本機防護擋下回 `undefined` → 呼叫端 `r && r.ok`，再讀回比對。
  形狀 `{ schema:1, months:{ 'YYYY-MM':{ companyWh, inTransit, momoWh, coupangWh, pchomeWh, booksWh, countNoteShopee, countNoteMomo,
  countNoteCoupang, countNotePchome, countNoteBooks, orderAmount, note, createdAt, createdBy, updatedAt, updatedBy } } }`（六個倉與叫貨金額是數字或 null；五個盤點欄、備註是字串；
  `coupangWh` / `pchomeWh` / `booksWh`（博客來）/ `countNoteCoupang` / `countNotePchome` / `countNoteBooks` 是 2026-11 加的，2026 以前的月份留空、不補 0）。
  另有自動填入的來源標記 `momoWhSrc` / `countNoteMomoSrc`（上傳 F1102 後寫入，`src:'F1102'`；手動改後變 `src:'manual'`）。
  每次只寫改到的那一格＋該月 `updatedAt` / `updatedBy`；清空數字＝寫 null（不刪欄位）；**不能刪除月份**。
  **總計、較上月不存**，一律即時算（js/pages/inventory.js `_invTotal` / `_invDiff`）：總計＝公司倉＋在途存貨＋MOMO倉＋PChome倉＋博客來倉，空白當 0（用「分」整數加總）；
  **填了多少就加總多少**：不等其他倉填完，隨時看得到最新數字；五格都空白 ⇒ 總計空白。
  2026-11-11 拿掉酷澎（`coupangWh` / `countNoteCoupang`）：畫面不顯示、不算總計、不再寫入（正式站沒有任何月份存過值）。單位說明改「含進口稅費、運費與 5% 營業稅」；F1102 自動填的 MOMO倉改成 寄倉數 × 乙配成本（未稅）× 1.05（profit.js `MOMO_INV_TAX`），`momoWhSrc.tax:'incl'` 標示含稅，之前的自動值與手填舊月份不回頭改（可能是未稅）。
  較上月＝本月總計 − 上一個日曆月總計，任一邊空白（或沒有那個月）⇒ 不算。
  上方卡片的「本月」與走勢圖終點：`_invLatestYm`＝最新一個總計有數字（五個倉任一格有數字）的月份。
  🔴 財務儀表板之後改讀這份文件時要用**同一條規則**，改規則兩邊一起改。財務儀表板（另一個 repo）讀的是 ec-dashboard 這個 Firestore（不是舊的 Google 試算表）；改這裡的資料形狀或規則要一起看它。
  頁面是獨立路由 `inventory`（**不是部門**，不碰 `ec.departments` / `canAccessOffice`）：所有登入者可看、非 view 可編輯。
  本機測試用 `__inventoryMock(true)`（空資料）或 `__inventoryMock('demo')`（假資料），只在 localhost 生效、資料只在記憶體。
- `app/friday_recon` — FriDay 對帳資料（2026-11-04；目前只做**主站**），**不放 app/main**。透過 `window.__cloudFridayRecon`：讀 `subscribe` / `getDoc`；寫只有 `writePaths(pairs)`（共用 `kpiWriteTo`）。入口與架構照 `app/books_recon`。
  形狀 `{ schema:1, months:{ 'YYYY-MM':{ 主站:{ orders:{ 訂單數, 件數, 出貨件數, 營收, 4%費用, 超商出貨數, 宅配數, 退貨列數, 最後訂單日, rows:[{交易編號,訂單編號,料號,商品名稱,數量,總貨款,是否退貨,同號}], file, at, by },
  promo:{ 交易編號:{ 負擔, 活動名稱, 出貨日期, file, at, by } } } } } }`。orders 整塊覆蓋（同月重傳覆蓋）；promo 逐交易編號 FieldPath（同交易編號覆蓋＝冪等、不累加；同一份檔內同交易編號先加總）。
  月份一律取交易編號前 8 碼（R 退貨列取 R 後 8 碼；SCM 訂單時間沒有年份）。解析 `fridayParseWorkbook`：SCM 訂單匯出（標題列含交易編號／總貨款／廠商商品料號／配送方式）、
  結帳單費用明細（工作表「詳細資料」，標題列含「促銷折扣負擔」才寫入；「活動贊助費」「銷售獎勵金」只核對 SCM × 2%、不寫；其他拒絕）。「同號⭡」沿用上一列訂單、不算新訂單；R 退貨列料號「-」用同訂單原始列補。
  超商出貨數＝有物流包裹號的超商（7-11／全家）訂單；宅配數＝宅配訂單筆數（含出貨前就退的）。不存物流包裹號。上傳時選站別（i站 disabled「尚未支援」）。
  KPI「從報表帶入」只寫 `FriDay-主站`：純函式 `fridayKpiFromRecon(月)`（平台費＝4%＋超商物流費×60＋系統費 500＋訂單數×1＋促銷負擔，`FRIDAY_*` 常數；耗材、物流運費手填，SCM 出貨件數只在上傳摘要顯示），
  快照 `snapshots.{月}.preAutofillFriday`、還原 `__kpiFridayRestore`、補成本 `kpiFridayOpenMissingCostPanel`（src 'FriDay'）。
- `app/books_recon` — 博客來對帳資料（2026-11-04；目前只做**寄倉**），**不放 app/main**。透過 `window.__cloudBooksRecon`：讀 `subscribe` / `getDoc`；寫只有 `writePaths(pairs)`（共用 `kpiWriteTo`）。
  形狀 `{ schema:1, months:{ '結算帳月 YYYY-MM':{ sales:{ rows:[{店內碼,商品貨號,商品名稱,結算類型,數量,成本小計}], n, qty, amt, recalc, nonConsignN, nonConsignAmt, file, at, by },
  rebate:{ total, pct, base, from, to, codes, file, at, by }, fee:{ items:[{name,amt}], total, shipQty, shipAmt, packAmt, file, at, by },
  orders:{ count, qty, from, to, nonConsignN, file, at, by } } } }`（orders＝訂單明細 queryorders「接單統計」：一列一筆訂單、只計供貨模式＝寄倉、依訂單日期年月拆月；不讀「成本明細」）；
  三塊各自 `['months',帳月,類型]` 整塊覆蓋（同月重傳覆蓋、絕不累加），寫完讀回比對。上傳入口暫放 KPI 填寫模式博客來群組（`kpiBooksUpload`），
  解析 `booksParseWorkbook`（以工作表名稱＋標題列欄名辨識三種報表）獨立，之後淨利表博客來直接沿用。
  ⚠ 舊版 .xls 對帳表的「成本小計」與費用報表 summary 的「總計」是**沒有計算結果的公式**（讀出來 0）：成本小計用同一公式 ROUND(單一成本×折扣×0.01×數量,2) 重算、
  費用總額用項目加總；表尾「數量總計／發票資訊」一律不讀。訂閱照 PChome：boot 先緩存 `window.__booksReconCloudLatest`，profit.js 載入後 drain（`__booksApplyCloudRecon`）。
  KPI 博客來拆兩店 `博客來-寄倉`／`博客來-轉單`（顯示寄倉／轉單）；轉單寄倉運費不適用、一格都沒填就不列入填寫進度（`shopOptional`）；通路健檢的博客來讀寄倉那一家。
  KPI「從報表帶入」（只寫寄倉）：純函式 `booksKpiFromRecon(帳月)`（訂單數＝訂單明細筆數、營收＝寄倉 Σ成本小計、商品成本＝成本表 × 淨數量（商品貨號＝原廠編號）、平台費＝折讓＋費用報表），
  快照 `snapshots.{月}.preAutofillBooks`、還原 `__kpiBooksRestore`。
  帶入預覽缺成本清單旁「補成本」（`kpiBooksOpenMissingCostPanel` / `kpiBooksMissCostSave`，照酷澎 cupOpenMissingCostPanel 複製）：寫共用成本表（manual、dirty，按「☁ 同步雲端」才上雲），
  同酷澎也會記一筆「補成本」優化紀錄（`ec_momo_optlog|博客來`）。2026-11-18 起計入工作日誌（之前沒算）：博客來、FriDay 合成一張「博客來／FriDay · 今日調整」卡（kind `bkfd-summary`，跟 momo／coupang-summary 同一次在 `momoUpdateDailyProgress` 算、等 `__optlogReady` 到位才算）；
  PChome 的補成本（`ec_momo_optlog|PChome`）併進既有「PChome · 今日調整」卡（chip `PChome·補成本`，`pchomeUpdateDailyProgress` 等 `__optlogReady('PChome')` 才算）。
- `app/health_rules` — 通路健檢的評分標準版本（「從某個月開始適用」，過去月份照舊標準），**不放 app/main**。透過 `window.__cloudHealthRules`：
  讀 `subscribe(cb, onErr)` / `getDoc()`；寫只有 `writePaths(pairs)`（共用 `kpiWriteTo`）。**寫入只有 health.js `_hlStdSave`**（評分標準設定視窗，只限管理員）。
  形狀 `{ schema:1, versions:{ 'YYYY-MM':{ from:'YYYY-MM', items:{ pureRate:{ w, lines, linesByChannel?, provisional? }, sellThrough:{…} }, note, by, byName, at } } }`；
  note／by／byName／at 不參與驗證。文件不存在＝沒有版本，全部用 BASE。任何一版不合法（含 key 跟 from 不同、schema 不是 1）⇒ 整份不用、退回 BASE、warn 一次。
  `subscribe` 跟 `__cloudInventory` 差兩點：開 `includeMetadataChanges`、cb 多傳 `{ fromCache }`（健檢頁要分辨伺服器快照；沒開 IndexedDB persistence，離線可能先送 fromCache 的空快照）。
  firebase.js 只建物件、不訂閱；進健檢頁才訂閱（health.js `_hlRulesEnsureSub`，只訂一次）。第一次收到伺服器快照之前不算分（顯示「評分標準載入中」）；
  訂閱出錯或 10 秒沒收到 ⇒ 退回 BASE 照常算分、頁首灰字「評分標準讀取失敗，暫用預設標準」、Console warn 一次；之後快照到了照樣換新標準並重畫。快取來的快照一律不採用。
- `shopee_perf_month` collection — 蝦皮整月商品表現（通路健檢算動銷率用，取代不了洞察表週報的 `ec.insight_{通路}_perf`），**不放 app/main、不經 Store**。一通路一月一份，doc id `{通路}__{YYYY-MM}`（例 `好麻吉__2026-10`）。透過 `window.__cloudShopeePerf`：讀 `getDoc(shop, month)`；寫 `setMonth(shop, month, data)`（整份覆蓋），成功回 `{ ok:true }`，被唯讀 / 本機防護擋下回 `undefined` → 呼叫端 `r && r.ok`。firebase.js 只建物件、不訂閱。
  形狀 `{ schema:1, shop, month:'YYYY-MM', from:'YYYY-MM-DD', to:'YYYY-MM-DD', fileName, items:{ 商品ID:[狀態碼, 數量] }, counts:{ products, normal, soldNormal, soldAll, byStatus:{ 狀態原文:n } }, uploadedAt, uploadedBy, uploadedByName, prev:{ uploadedAt, uploadedBy, uploadedByName, counts }|null }`。狀態碼：正常 N、未上架 U、已刪除 D、已違規 B，其他存原文；數量＝`數量(全部訂單)`，只算商品列（`商品規格ID` 是 -）。動銷率＝`soldNormal / normal`。
  **寫入只有 marketing.js `insPerfMonthSave`**（洞察表上傳視窗的「整月商品表現（健檢用）」卡片，通路＝目前看的通路 `currentShop`，非唯讀帳號可傳）：檢查檔名是整月（`insPerfMonthPeriodFromName`）與內容（`insPerfMonthFromRows`）→ 讀舊資料 → 確認窗（母表重疊率低於 50% 只警告、不擋）→ `setMonth` 一次寫入 → 讀回比對 counts、items 筆數、uploadedAt。失敗都留在卡片上。
  **「🎯 零動銷」彈窗**（塊 A，2026-11-10 從「在架沒賣」改名；只讀、不寫任何東西；標題「YYYY/MM 零動銷商品（在架但沒賣出）｜通路」）：零動銷＝items 狀態 `N` 而且數量不大於 0（同健檢口徑，counts.normal − counts.soldNormal）；商品 ID → 品號用洞察表母表 `byCode[品號].id` 反查（一個 ID 可能多個品號）；
  可用庫存＝四家蝦皮〔前一個月, 選定月〕所有報表的 `built[].stock`（莫筆克公司倉），同品號取最新一期（月份 → 上半＜下半＝整月 → ts），🔴 `fromMobic:false` 的列不算（stock 固定 0，不是真的 0）；不用 `momo_stock`（原廠編號）。
  分組：查得到的品號庫存加總 >0＝①有庫存；全部查得到且加總 0＝②沒庫存；其他（含對不到品號）＝③庫存不明。上月營收＝選定月份前一個月、這個通路的報表（整月優先，沒有就上半＋下半）。
  最近有賣往回看前 12 個月已上傳的整月商品表現。純函式 `_usBuild` / `_usStockMap`；Console 只讀：`__shopeeUnsoldSnap('YYYY-MM')`（驗收數字）、`__unsoldRegressionSnap()`（回歸快照）。
  ⚠ 狀態是**匯出當下**的狀態，不是月底的；檔案裡也沒有期間和店名，只能靠檔名與目前通路。
  **讀取只有三處，都只用 `getDoc`、各自快取（同一個「通路|月份」只讀一次，`fromCache` 當讀取失敗）**：通路健檢（health.js `_hlSpWant` → `snap.shopeePerf`，純函式 `_hlShopeeStApply` 只讀這份；「↻ 重新計算」清快取）、淨利表頂端的動銷率格（profit.js `_stRead` / `_stCellSync`，蝦皮四家，掛在 `setKpis`，只查快取；不進 built、lsSave、推送）、淨利表蝦皮四家工具列的「🎯 零動銷」彈窗（profit.js `openUnsoldModal`，自己的快取 `_usPerf` 連 items 一起留、不碰 `_stCache`；口徑見上方「零動銷」那一點）。上傳成功（只有讀回比對成功）`insPerfMonthSave` 發 `window` 事件 `shopee-perf-saved`（`detail:{ shop, month }`），三處都清掉那一格快取再重讀，所以同一個分頁不用重新整理；其他分頁、其他人不會收到。蝦皮動銷率不走商品層；商品標籤、拖累清單維持原本的商品層。
- **MOMO「🎯 零動銷」彈窗**（2026-11-10，甲配／乙配／MO+ 三家；profit.js `openZeroSalesModal` / `_mzBuild`，只讀、不寫任何東西、不另外讀雲端）：按鈕在 MOMO 總表工具列「📊 階層圖」和「☰ 欄位」中間；版面、樣式（`us-*`）照蝦皮版，月份自己的下拉（有資料的整月、到上個月為止，預設上個月）。
  - **定義＝MOMO 總覽動銷率同一套**：在架＝主檔 `discontinued!==true`（**目前**狀態，不是當月的）、有賣＝`momoSoldInPeriod`（grossQty>0 或營收不是 0）。清單筆數＝`momoPeriodTotals` 的 activeTotal − soldActive，也＝整月的「首次零動銷」＋「連續零動銷」標籤數。🔴 改「有賣」的判斷只改 `momoSoldInPeriod`（動銷率、清單、標籤共用）。
  - **庫存＝總表庫存欄同一個數字**：乙配有 F1102 ⇒ 寄倉可賣量（品號對），F1102 沒有的品號＝②沒庫存（未寄倉）；甲配、MO+（乙配沒傳 F1102 也是）⇒ `momo_stock` 用主原廠 `p.origin` 查、畫面 ×`MOMO_STOCK_RATIO` 無條件捨去。**分組看乘之前的原始數量**（>0＝①），乘完是 0 但原始 >0 顯示「0（公司倉 N）」；沒有原廠編號或莫筆克沒有＝③庫存不明（乙配有 F1102 時不顯示 ③）。庫存是最近一次上傳的快照，不是月底的。
  - 上月營收＝前一個月整月 `momoAggregatePeriods().revenue`；最近有賣往回找到 `MOMO_FIRST_PERIOD`（2026-01）。
  - ⓘ 說明蝦皮版、MOMO 版共用 `_zeroTip(kind)`（`shopee`／`mobic`／`f1102`），改句子改這一支；Excel 共用 `_zeroWriteXlsx`，檔名 `零動銷_{通路}_{YYYY-MM}`、工作表 `YYYY-MM 零動銷`。
  - Console 只讀：`__momoZeroSnap('YYYY-MM')`（五家：清單筆數、分母－分子、零動銷標籤、三組、對不到原廠編號）。2026-10 驗收：甲配 312、乙配 17、MO+麻吉 460、MO+森之旅 235、MO+玩樂 141，三個數字都相等。
- **MO+ 結算提醒（#523，2026-11-23）**：MO+ 三家總表的狀態晶片與 🕐 提醒**看對帳明細來源月有沒有傳，不看日期**（原本的「期別末 +12 天」`momoPeriodSettleDue` 留著、已沒人呼叫）。只改晶片與提醒文字，**不改任何數字**。
  - 為什麼：MO+ 對帳明細照「結算」歸月，M 月上半大多在 M 月檔（實測 80～100%），M 月下半大多在 M+1 月檔（77～100%）；M+1 月檔要 M+2 月初才拿得到。原本過了期別末 +12 天就顯示「✓ 已對帳」，但下半月其實只有零星幾件（例：好麻吉 2026/10 下半 130 件）。
  - 判斷是純函式 `momoMoPlusSettleCover(期別, 來源月清單, {firstPeriod})`（profit.js `MOPLUS-SETTLE-COVER-PURE-BEGIN/END`，不讀 Store、不看時間），文字是 `momoMoPlusSettleText`；來源月清單＝`Object.keys(momoListMoPlusOriginsDocs(shop))`（已訂閱的 `momo_moplus_origins`，**不多讀雲端**），包裝在 `momoMoPlusSettleCoverFor`。
    每個半月：complete／h1Mostly（上半月，下個月檔還沒傳，灰字「大致完整」，晶片仍 ✓）／waitNext（下半月，下個月檔還沒傳）／waitSelf（當月檔還沒傳、之後也沒傳，通常是 E001 估算）／missingSelf、gap（缺檔但之後的月份已傳＝漏傳，請補傳）。2026-01 以前與該店第一個來源月以前不提醒；整月取最差。
  - 畫面：`settledN===total` 但 waitNext／waitSelf／gap／missingSelf ⇒ 晶片「◐ 未補齊」（提示寫缺哪個月的對帳明細）；「◐ 部分對帳」「⚠ 未對帳」分支、🟡 KPI 黃字、資料不完整、雙寫不一致都沒動。MO+ 零動銷彈窗在同樣條件下多一行「先不要據此下架」。甲配、乙配完全不適用。
  - **健檢／總表也有**（#532，2026-11-24）：判斷一樣只用 `momoMoPlusSettleCoverFor`／`momoMoPlusSettleText`，**不改任何數字或分數**。甲配、乙配不適用（銷量依 C1105 下單日、營收依整月對帳單，沒有「等下個月檔」）。
    - 通路健檢：`__healthProductSnapshot` 的 MOMO 分支帶 `out.settle={incomplete,worst,tip}`（只有 MO+），health.js `_hlProdNormalize` 存成**不可列舉**的 `settle`、`_hlSettleOf` 讀它（純函式，不多讀）。
      卡片「比上月」那一行加「・暫定」（同酷澎暫定的位置，title＝`_hlSettleText`）、動銷率 chip 的 title、細項最上面一行 🕐 提醒、逐月表動銷率格子 title 與趨勢字加「・暫定」、說明文字一句。分數照算，`data-hl-fp`、`__healthBacktest` 逐字不變。
      評分標準視窗「近 6 月」的**動銷率**不算未補齊的月份（`_hlStdSellMonth` 回 `settle:true`），格子灰字「不含未補齊 N 個月」；純利率（KPI 月結＝結算月口徑）照算。只剩營收未滿的月份時照原規則顯示「僅供參考」。
    - MOMO 總表（`momoRenderSummary`）：任一家 MO+ 本期**或上期**未補齊 ⇒ 上方橫幅（`momoOvSettleBannerHtml`）、總營收／總淨利／總銷量的 ▲▼ 變灰「—」（加權淨利率照常）、MO+ 分析卡一行灰字、圖表標籤加「（未補齊）」、趨勢圖月份加「*」。數字、圖表資料都不變。沒有商品主檔的 MO+ 店不算（`momoOvSettleShops`）。
    - KPI「從對帳單帶入」：這個月 MO+ 未補齊時預覽多一行灰字（`km-au-basis`）說明 KPI 是對帳明細月份（結算）口徑、不受影響；帶入值不變。
    - 「還缺哪份檔」文字共用純函式 `momoMoPlusSettleNeedText`（在 MOPLUS-SETTLE-COVER-PURE 區段）。Console 只讀：`__momoOvSnap('YYYY-MM')`（總表卡片、▲▼、提醒列、分析卡、圖表標籤與數字）。node 測試 `scripts/moplus-settle-health.test.cjs`。
  - 🔴 **不可以為了這個提醒去改** `momoSettledPeriods`、`momoMoPlusSettledStat`、`_e001Est`、`momoAggregatePeriods`、`momoPeriodTotals`。改提醒前後用 `__momoE001RegressSnap()`（數字，`scripts/e001-origin.regress.cjs` 比對）與 `__momoSettleChipSnap()`（晶片＋提醒 innerHTML，可傳 `['甲配','乙配']`）各拍一次，只有「還沒補齊」與 E001 期別可以不同。node 測試 `scripts/moplus-settle-cover.test.cjs`（`MOPLUS_BACKUP_JSON` 指到 v3 備份時用實際來源月清單）。
- **MO+ 金流費調漲（2027/1/4 起 2%→2.5%）**：純函式在 profit.js `MOPLUS-PAYFEE-PURE-BEGIN/END`，node 測試 `scripts/moplus-payfee.test.cjs`。
  - **未結算估算（E001）**：2027-01 起的期別，費率＝原費率＋0.5% ×（來源月份裡早於 2027-01 的月數 ÷ 月數）；來源月份空的或讀不懂就加滿 0.5%。2026-12 以前的期別算式與結果逐位元不變。
    🔴 只在算錢那一處加（`momoAggregatePeriods` 呼叫 `moPayFeeAmount`）；不可以加在 `momoMoPlusEstFeeRate` 或存檔，雲端文件的 `e001FeeRate` 永遠是原費率，不然會重複加。已結算期別、甲配、乙配、KPI 不受影響。
  - **其他平台費用率**（新增商品、編輯商品、定價與成本）：系統預設 9.41%，台灣時間 1/4 起 9.91%。這台電腦手動調過的值（`ec_momo_moplus_otherfee`）不自動改；1/4 起在旁邊提醒：1/4 以前設的或沒有日期的＝黃底＋「改用系統預設」「保留」兩顆按鈕，1/4 以後設的＝灰字。
    設定日存本機 `ec_momo_moplus_otherfee_set`＝`{"d":"YYYY-MM-DD","v":值}`，`v` 跟現值不同就當沒有日期（舊分頁改過）。兩把都不上雲，資料搬家是選填。
  - 本機測試 `__moPayFeeMock({today:'2027-01-05', e001:true, manual:9.5, manualDay:'2027-01-03'})`、`(false)` 關閉：只在 localhost，資料只在記憶體。沒有新增雲端物件。
- `coupang_products` collection — 酷澎商品主檔（Wing「價格／庫存／銷售狀態」price_inventory 匯出檔，2026-11-18 C2），**不放 app/main、不經 Store**。每通路 4 片：doc id `{maji|luying}_{0..3}`（`COUPANG_SHOP_DOCID`），露營館也是 4 片。
  - **分片**：`BigInt(Product ID) % 4`（profit.js 純函式 `cupProductsShardOf`，同一商品頁的選項一定同一片；Product ID 空白或不是純數字歸第 0 片、log 計數 `badPid`）。
  - **形狀**：`{ schema:1, shop, shard:0..3, shards:4, items:[{ sku:選項ID, pid:Product ID, sid:供應商商品ID, code:供應商商品代碼, price, base, status, stock, firstSeen, lastSeen }], latestExport:'YYYY-MM-DD HH:mm:ss', updatedAt:serverTimestamp }`。
    `status` 存**韓文原文**（판매중／판매중지／其他原文，跟本機主檔同形狀，不轉 on/off）；**不存商品名稱**。時間是檔案 ZIP 項目時間（`coupangZipEntryTime`），不是檔名。
  - **本機**：`ec_coupang_products|<通路>`（LZ1，C1）、`ec_coupang_products_lastpushed|<通路>`（簽名表 `{選項ID: 整筆序列化}`，C3 起存 **LZ1**：好麻吉純 JSON 約 97 萬字元 → 約 7.4 萬；讀得懂舊的純 JSON，開頁時自動換成 LZ1，內容不變；純函式 `cupLpEncode`／`cupLpDecode`；寫不進去只印紅字、回 false，enforce 時 dirty 不清）、`ec_coupang_products_dirty`（JSON 陣列）。🔴 都不能用 `ec_momo_` 開頭（`_pendingKeyOwner` 會判給 MOMO）。主檔不放 `Store._mem`／`_profitMem`，推送與預覽都走 `cupPendingProducts`（每次重讀 localStorage）。
  - **讀**：`window.__cloudCoupangProducts.getDoc(shop[, 'server'])`（4 片串起來 → `{exists, items, latestExport, perShard}`）、`subscribe`（整個 collection、`includeMetadataChanges`，訂閱放 `__loadCoupangSubs`、走 `__cloudSubscribeCached` 樣板 → `window.__cupProductsCloudLatest` → profit.js `__cupApplyCloudProducts` 緩存進 `_cupProdCloud`、發 `coupangProductsCloudReady`）。
  - **雲端 → 本機**（C3，profit.js `_cupCloudToLocal`，結果記在 `window.__cupLastCloudApply`）：收到「到齊」的伺服器快照（4 片都到）而且雲端有主檔時，本機**沒有待推**、**不是 5 秒內剛存過**（照 MOMO `__momoShouldSkipCloudOverwrite`）、本機讀得懂，就把雲端主檔寫進本機（`cupSaveProductsLocal(…,{fromSync:true})`，不標 dirty、不進待同步，`file.fromCloud:true`）並把 lastpushed 設成雲端內容的簽名。
    🔴「待推」（`_cupProductsNeedsPush`，sweep／開頁撿回／雲端套用共用）＝dirty，**或**本機有主檔但 lastpushed 不存在或讀不懂（從沒推過，例如 C1 時期上傳的）——這兩種都不蓋，保住本機，等按同步時逐筆合併。
    例外：dirty 但本機簽名＝lastpushed（例如重傳同一份檔）⇒ 自動清掉 dirty、不算待推。套用上傳檔時合併結果＝lastpushed ⇒ 不標 dirty、不進待同步，toast「內容跟雲端一樣，不需要同步」。雲端 0 片＝雲端沒有，不動本機。內容已相同只補 lastpushed、不重寫。
    所以沒上傳過的電腦打開酷澎頁也會有主檔；動銷率卡讀本機主檔（現在會被雲端同步進來），本機沒有、雲端還沒到齊顯示「商品主檔載入中…」，雲端到齊仍沒有顯示「待商品同步」。
  - **寫**：只有 `window.__cloudCoupangProducts.setShop(shop, shards)`（shards 一定 4 片，`writeBatch` 一次寫 4 份；成功回 `{ ok:true }`，被唯讀／本機防護擋下回 `undefined`）。呼叫端只有 profit.js `cupSyncProductsMerge`。
  - **合併**（`cupProductsCloudMerge`，外包 `momoProductsPlanMerge` 的 last-pushed 模型）：逐選項比**資料自己的時間**——雲端 `lastSeen` 較新就保留雲端那筆（`keptCloud`）；`firstSeen` 取兩邊非空較早；`latestExport` 取較大；沒有 lastpushed＝bootstrap、不刪任何雲端選項。刪除防線照 MOMO（`_momoDelGuardLevel`，confirm 要在 syncToCloud 預檢先問完、abort 直接停）。任一片 > 700 KB 停、> 300 KB log 黃字。讀雲端一律 `'server'`，讀不到就停（不當成雲端空）。
  - **閘門** `window.__CUP_PRODUCTS_ENFORCE`（profit.js）：**true（2026-11-18 C3）**＝按酷澎「☁ 同步雲端」真的寫（setShop＋讀回確認）。切之前 2026-11-18 14:12～14:13 在正式站用 `__cupProductsMergeEnforce` 兩館各真寫一次（露營館 485、麻吉 3724，寫後 shadow 推 0 刪 0；寫前備份 ec-backup-20261118-1411.json）。改回 false＝只算不寫（印 `[cup products merge SHADOW]`、存 `window.__cupLastMergePlan`）。
    閘門 false 時：酷澎同步鈕的預覽列「酷澎商品主檔」＋灰字「試跑中」，確認後結尾列「試跑中，未寫入」；蝦皮鈕不推酷澎、不讀雲端；MOMO 預覽不列（MOMO 預覽任何時候都不列主檔）。
  - 🔴 **enforce 成功條件**（純函式 `cupProductsWriteConfirmed`）：`setShop` 回傳值**嚴格等於** `{ok:true}`，而且寫完再 `getDoc(shop,'server')` 讀回：4 片都存在、每片筆數跟寫的一樣、合計＝合併筆數、`latestExport` 一樣。全部成立才寫回本機（合併結果）→ lastpushed＝合併結果簽名 → 清 dirty；任一不符 ⇒ 本機、lastpushed、dirty 都不動，Console 紅字「寫入未確認」。
  - **上傳預覽**（商品同步分頁）比「本機與雲端 `latestExport` 較新的那個」：比雲端舊 ⇒ 紅框＋勾「我確定」才能套用（合併仍逐筆保留較新的，不會倒退）；雲端還沒到齊（沒快照、`fromCache`、1～3 片）⇒「雲端主檔載入中」、套用鈕停用，收到快照自動重畫；雲端確定 0 片＝雲端沒有，可套用。
  - **Console**：`__cupProductsMergeShadow(shop)`（只算）、`__cupProductsMergeEnforce(shop)`（單通路真寫、不看閘門，C3 驗收才用）、`__cupProductsState()`（含 cloud 欄位）、`__cupLastMergePlan`。本機測試 `__cupProductsMock({shop, newer, newerSkus, latestExport, fromCache, shardsSeen, from})`／`__cupProductsMock(null)`：只在 localhost／127.0.0.1 定義、只改記憶體；開著時 enforce 一律拒絕。node 測試 `scripts/coupang-products.test.cjs`。
  - **回滾**：先把閘門改回 false（只算不寫）並部署。要清雲端：刪掉 `coupang_products` 的 8 份 doc（或用 v3 備份還原），再清各電腦的 `ec_coupang_products_lastpushed|*`。程式回滾＝還原 C2／C3 的 commit（firebase.js 物件與 profit.js 要一起）。⚠ 雲端 → 本機只在本機沒有待推時才蓋，回滾不會丟掉還沒推的本機上傳。
  - 待辦：管理員容量提醒（app.js `__profitCapDocs`）還沒納入 `coupang_products/*`，目前只有 shadow log 與存檔時的每片大小。
- `app/coupang_buyout` — 酷澎買斷（供應商後台 supplier.tw.coupang.com，酷澎向我們進貨）淨利表資料，**不放 app/main**。2026-12-03 塊 1＝解析純函式與雲端物件；塊 2＝淨利表酷澎「買斷」分頁（上傳帳單、報表、SKU 對照、匯出），見下方「買斷分頁」；塊 3＝KPI「從買斷帳單帶入」＋酷澎總表買斷卡，見下方「KPI 帶入」。
  - 來源＝每月帳單「下載明細」Excel（欄位 Grouping No.＝帳單號碼／PO No.／Sku No.／Sku Name／Unit Price(With VAT)／Inbound Qty／Adjust Qty／Total Qty，全是文字；沒有日期、沒有原廠編號）。帳單計的是入庫批次，同一張 PO 可能拆在兩個月的帳單。
  - 解析：profit.js `cupBuyoutParseBill(rows)`（`CUP-BUYOUT-PURE-BEGIN/END`，node 測試 `scripts/coupang-buyout.test.cjs`）：前 10 列靠欄名找標題列、文字轉數字（去逗號／空白／NT$）、按 SKU 合併；有問題回 `ok:false` 與 `problems`（帶列號），有問題的列不算進合計。
    🔴 單價是**含稅**；未稅＝整張帳單含稅合計 ÷1.05 再四捨五入（不要逐列先除），金額用「分」整數加總。11 月帳單 119609：91 件、7 張 PO、5 個 SKU、含稅 13,184／未稅 12,556／稅 628。
  - 形狀 `{ schema:1, bills:{ 'YYYY-MM'(帳單編制日年月，上傳時手選):{ billNo, billDate, rows:[{po,sku,name,unit,inQty,adjQty,qty}], bySku:{ sku:{name,qty,taxed,units,pos} }, poCount, skuCount, qty, taxed, untaxed, tax, deduct:null, file, at, by } }, map:{ 酷澎 Sku No.:{ origin, name, by, at } } }`。
    同帳月重傳＝`['bills',月]` 整塊覆蓋；同一個 Grouping No. 出現在不同帳月要擋（塊 2 上傳流程）。`deduct`（應扣除）先留位置不做。
  - 寫入只有 `window.__cloudCoupangBuyout.writePaths(pairs)`（共用 `kpiWriteTo`）：跟其他對帳物件不同，**寫完在物件裡從伺服器讀回逐 pair 比對**（`cupBuyoutSame`），一致回 `{ok:true}`、不一致 `{ok:false,why:'readback',bad}`、讀回失敗 `{ok:false,why:'readback-error'}`；被唯讀／本機防護擋下回 `undefined` → 一律 `r && r.ok`。不在開站 23 份裡：進買斷分頁才訂閱（`cupBuyEnsureSub`，只訂一次）。
  - SKU → 原廠編號：酷澎 SKU（5222…，15 碼）跟 Wing（商城）是兩套編號，現有資料都對不到，只能靠 `map`。已確定的放在 `CUP_BUYOUT_MAP_SEED`（5 筆：6552＝A04-10、8361＝H360-01、8351＝H154-01、6168＝H381-06、6170＝H381-07，Inna 12/3 確認），**第一次存檔（帳單或對照）時把雲端 map 沒有的 SEED 一起寫進去，之後只認雲端**；SEED 不當讀取來源（只有雲端 map 還是空的時候，上傳預覽先顯示 SEED 的編號）。成本當下查共用成本表（`momoLoadCostByOrigin`，成本沒有歷史版本）。
  - **買斷分頁**（塊 2，profit.js `cupBuy*`，狀態 `_cupBuy`；`setCoupangShop('買斷')` 第一行轉給 `cupBuyEnter`）：兩個子分頁「報表／上傳帳單」＋「⬇ 匯出 Excel」。
    - **報表**：帳月下拉＝雲端有的帳月（新→舊）。六張卡：未稅營收、成本、淨利、淨利率、毛利率（買斷沒有平台費，＝淨利率）、件數／PO 張數；比上月＝上一個日曆月有帳單才比（成本卡不比）。
      逐 SKU 表（純函式 `cupBuyoutReport`）：未稅營收＝整張未稅按含稅金額比例分攤到 SKU（`cupBuyoutAllocUntaxed`，SKU 排序後最後一個吸收尾差，合計一定等於整張未稅）；成本＝成本表單位成本 × 件數；缺對照／缺成本的 SKU 不算進成本與淨利，上方黃字列出影響的未稅營收。
      🔴 比率顏色與「較上月」文字跟商城共用 `CUP-SHARED-PURE-BEGIN/END`（`cupCmpText`／`cupCmpPpText`／`cupRateTone`／`CUP_RATE_TONE_COLOR`），匯出共用 `cupXlsxWrite`（檔名 `酷澎_{名稱}_{月}_淨利.xlsx`、工作表「酷澎淨利」）；改這幾支商城畫面跟著變（`scripts/coupang-buyout.test.cjs` 第 9 段拿改版前的寫法逐字比對）。
    - **上傳帳單**：選檔（`readXlsx`）→ 填帳單編制日 → 帳月（預設編制日年月，可選 −2～+1 個月，`cupBuyoutMonthOptions`）→ 預覽 → 存檔。存檔前 `getDoc('server')` 重讀再檢查（`cupBuyoutCheckSave`）：同一張帳單已在別的帳月 ⇒ 擋；同帳月已有 ⇒ 要勾「我確定要覆蓋」；檔案有問題 ⇒ 擋。
      一次 `writePaths`：`schema`、`['bills',月]`（`cupBuyoutBillRecord`）＋雲端還沒有的 SEED 對照。結果訊息分四種：成功（已讀回確認）、讀回不一致、讀回失敗、被唯讀／本機防護擋下。
    - **SKU 對照**：報表表格原廠編號欄的 ✎（`cupBuyMapSave`）：自動轉大寫、去前後空白、中間不能有空白、≤40 字（`cupBuyoutMapCheck`）；成本表沒有這個編號要再按一次「存」確認。寫 `['map',sku]`（第一次也帶 SEED）。
    - 唯讀：`cupBuyConfirmSave`、`cupBuyMapSave` 第一行 `_roSyncBlocked`，也在 app.js `__RO_WRITE_RE`；其他（切分頁、選檔、填日期、匯出）是檢視。
    - 本機測試 `__cupBuyoutMock(true|'readback-fail'|'readback-error'|'blocked'|false)`：只在 localhost／127.0.0.1 定義，換成記憶體裡的假物件（畫面上方「模擬模式」橫幅），重新整理就清掉。沒有新增雲端物件或寫入方法（本機防寫仍是 37／59）。
  - **KPI 帶入**（塊 3，profit.js；純函式 `coupangBuyoutKpiFromBill(月, doc, costMap)` 在 CUP-BUYOUT-PURE）：KPI 填寫模式酷澎群組「從淨利表帶入」旁邊多一顆「從買斷帳單帶入」（`kpiCoupangBuyoutAutoFill`）。**不加進 `KPI_COUPANG_SHOPS`／`KPI_COUPANG_PROFIT_SHOP`**，用 `KPI_COUPANG_BUYOUT_SHOP`＋`KPI_COUPANG_BUYOUT_AUTO_FIELDS`（qty／rev／cost／fee）。
    - 只寫 ≥ 2026-07（`KPI_COUPANG_SINCE`）、帳月有帳單的月份；稅金不寫（公式）；fee 寫 0（填寫進度把空白當沒填，健檢 `_hlFillDone` 要四格齊）。任何 SKU 缺對照／缺成本 ⇒ 整組不帶入、預覽列出 SKU＋「到買斷分頁補」（`kpiCoupangBuyoutGoFix`），不部分帶入。成本表還沒到 ⇒ 等（最多 15 秒）。
    - 2026-10 沒有明細：`KPI_COUPANG_BUYOUT_NOBILL_NOTE` 預覽提示手填 8,217（未稅 7,826＋稅 391），不寫。
    - 快照 `snapshots.{月}.preAutofillCoupangBuyout`、還原 `__kpiCoupangBuyoutRestore(月)`（只動酷澎買斷格）；🔴 商城的 `__kpiCoupangRestore` 改成**略過酷澎買斷格**（它的快照是整組酷澎，原本會把買斷手填值刪掉）。兩支共用 `_kpiCupRestoreRun`。
    - meta `{src:'auto', from:'coupang-buyout:{月}:{帳單號}', val}`；帳單或對照變了 ⇒ 預覽「來源已更新」、按鈕旁黃字（共用 `_kpiAutoMark`，商城也走它，邏輯沒變）。買斷文件更新時 `cupBuyOnDoc` 會重畫 KPI 酷澎群組與酷澎總表。
    - 帶入沒有加進 `__RO_WRITE_RE`（跟商城 `kpiCoupangAutoFill` 一樣，靠函式自己檢查唯讀＋本機防護）。Console 只讀：`__kpiCoupangBuyoutAutoSnap(from,to)`、`__kpiCoupangAutoSnap(from,to)`（商城帶入計畫，改前改後比對用）。
  - **酷澎總表買斷卡**（`cupOvBuyCardHTML`）：總表選的月份＝買斷帳月，顯示未稅營收、淨利、淨利率（同買斷分頁 `cupBuyoutReport`）＋「查看 買斷」；沒有帳單「本月沒有買斷帳單」、有缺對照／成本加一行提醒。🔴 總表合計、圖表、分析規則**照舊不含買斷**。
  - 定案（Gini 2026-12-03）：KPI 酷澎買斷 rev＝帳單含稅、稅金不寫（公式）、qty＝PO 張數、cost＝Σ 成本×件數、fee＝應扣除（沒有就 0），2026-06 以前手填值不覆蓋；2026-10 沒有明細，KPI 手填 rev 8,217（帳單 116623 含稅）。不做優化紀錄、工作日誌；酷澎總表不併入買斷。
- **酷澎第二館＝playbox 玩樂盒子**（2026-11-23 確認；「MOUNTAINLIFE 露營館」已停、沒有營收）：
  - 淨利表／KPI／健檢的「露營館」＝playbox 玩樂盒子（**只改顯示名，資料 key 不動**）：顯示「玩樂」「商城-玩樂」（`CUP_SHOP_DISPLAY`、`KPI_SHOP_LABELS`、分頁按鈕、酷澎總表文字、health.js label）；
    店 key `'露營館'`、doc id `luying`、KPI 路徑 `coupang.商城-露營館`、本機 key、`app/optlog_露營館`、css 名稱都不動。匯出也顯示玩樂：KPI 月結表 Excel 的店名（`_kpiShopLabel`）、淨利表酷澎匯出檔名（`cupShopDisplay`，「酷澎_玩樂_…」）。
  - 首頁 `ec.platforms`：第二館資料名稱「酷澎玩樂」（2026-10-25 起有營收，要另外 append 到雲端陣列**最後面**）。「酷澎」這筆 name 不改，畫面一律顯示「酷澎好麻吉」（app.js `platformDisplayName`，只用在組 HTML 文字／title／Chart.js labels／確認視窗標題；比對、分群、存檔、同步、`data-*` 一律用原名）。
    區段標題「酷澎」、總覽卡「酷澎營收」、小計「酷澎總營收」、試算表同步預覽不換字。
  - 試算表同步：`酷澎玩樂|營收` 是選填欄；`SS_SPLIT`（from 2026-10-25）把「酷澎（不同）＋酷澎玩樂（新增）」同一天當成一組「酷澎拆分」：一個勾選框寫兩格、相加＝雲端原本的酷澎才預設勾選、precheck 擋只動一格。試算表沒有玩樂數字時跟改版前逐字相同（`scripts/sheetsync-wanle.test.cjs`）。
    sheet-sync.gs 第 5 版認得「酷澎玩樂／營收」與「酷澎（合併）／好麻吉、玩樂」，「露營館」不再認得；改了要手動貼到 Apps Script 並部署新版本。
- 酷澎淨利表畫面（2026-11-19，Vanessa；都只讀、不寫任何東西，沒有新增雲端物件，本機防寫物件數不變）：
  - **商品彈窗「定價與成本」試算**（profit.js `cupPC*`，狀態 `_cupPC`，純函式在 `CUP-PC-PURE-BEGIN/END`）：三格輸入（成本、售價含稅、賣家券，每件），預設值＝本月實際，所以沒改任何格時試算淨利率＝總表該列 `r.netRate`。
    每件平台費＝扣券後營收 ×（`COUPANG_FEE_RATES` 的 deal＋flow＋freeShip）＋每件固定額；固定額＝(r.fee − r.rev×費率)÷qty，🔴 **不封底、可以是負的**（封底會讓一成多的商品對不上總表）。
    純試算：輸入、還原都不存；「帶入優化紀錄」只預填共用的 `#momo-optlog-note`。Console 只讀 `__cupPCState()`；node 測試 `scripts/coupang-pricing-calc.test.cjs`。
  - **合併商品頁**（2026-11-19，Inna；搜尋框旁「合併商品頁｜全部規格」，兩館預設合併）：同一個酷澎編號（dispId）底下的原廠編號收成一列合計，點外層列展開。只影響表格怎麼排，
    上方五張卡、動銷率、階層分布、缺成本橫幅、匯出、商品彈窗仍以原廠編號為單位；「全部規格」＝改版前的畫面。偏好存本機 `ec_pagemode_coupang`（不經 Store、不同步），展開狀態只在記憶體（切月份／切通路重設）。
    純函式在 profit.js `CUP-PG-PURE-BEGIN/END`（`cupGroupByPage`／`cupPageAgg`／`cupGroupSort`／`cupGroupFilter`），node 測試 `scripts/coupang-page-merge.test.cjs`。
    規則：dispId 有多個（"A/B"）整筆歸到本月列數最多的那一頁、同數取前面的，成員列標「另掛 N 頁」；只有一個成員不成組；合計照 `cupKpi`（成本／毛利／淨利與兩個比率只算有成本的成員，外層標「含 N 個缺成本」）；排序用外層合計、搜尋任一成員符合就展開且只列符合的。
    🔴 外層列的調整欄（`onCupPageNoteChange`）只是對每個成員呼叫單筆的 `onCupNoteChange`，不可以另寫寫入路徑；成員內容不一致時顯示「各規格不同（N 筆）」、不能直接改。
  - **個別通路頁的動銷率卡**（`cupRenderSellThrough`）：大字「33.4% (466 / 1,396)」、第二行比上月（上月訂單報表 × **同一份目前清單**，▲綠▼紅）、卡片下方一行「動銷率來源」（`#cup-st-src-{通路}`）。
    算法仍是 `cupProductsListed`＋`cupSellThroughCalc`，通路健檢的 `__healthCoupangSt` 沒動；雲端主檔晚到只重畫這一格與來源行（`_cupStArgs`）。
  - **酷澎｜總表**（`cupRenderOverview`，照 `pchomeRenderOverview`；樣式用現成的 `mm-*`，通路顏色等少數在 `cup-ov-*`）：🔴 **淨利表口徑、不讀 KPI 月結表**——好麻吉＋露營館合計，不含買斷（買斷另放一張卡、不算進合計，見 `app/coupang_buyout`），也不含 KPI 另外扣的耗材與退貨運費；舊的 KPI 版卡片與「原始表格」已移除。
    數字來自 `cupOvShopData(通路, 月)`（＝個別通路頁五張卡同一套 `cupEnrichRows`→`cupKpi`＋動銷率）；分析卡 `cupShopAnalysis` 是規則 1～5（門檻共用 `MOMO_ANALYSIS_CFG`，純函式在 `CUP-OV-PURE-BEGIN/END`）：規則 3 的上月淨利率是用目前成本回算（成本沒有歷史版本），規則 4 斷貨只在該通路最新一個有報表的月份產出（庫存是清單當下的數字）。
    重畫：`coupangReportReady`／`momoCostByOriginReady`／`coupangProductsCloudReady` 與成本表接上雲端時（`cupOvRedrawIfActive`）；成本表或報表沒到齊顯示載入中，不把「缺成本」當結果。趨勢圖涵蓋的月份有舊格式報表（`_cupRowsOld`）時頁首黃字提醒。
    新增酷澎通路要改 `CUP_OVERLAP_SHOPS`、`CUP_OV_COLOR`／`CUP_OV_DOTCLS` 與 css 的 `--cup-*`。Console 只讀 `__cupOvSnap('YYYY-MM')`；node 測試 `scripts/coupang-overview.test.cjs`。
  - **零動銷彈窗「優化紀錄」欄**（2026-11-26，Inna；酷澎第 3 塊）：一列＝一個 Wing 商品（sid），點格子就地新增（Enter／✓），「共 N 筆」開清單可刪除（不能編輯，要改到淨利表商品彈窗）。
    一個 sid 只記一筆：掛在這個 sid **最小的原廠編號**（`cupZolAnchor`）、紀錄最後多一個 **`sid` 欄**（不叫 page；PChome 的 `page` 是商編，兩套無關）。主檔沒有 sid 的列（`'p:'+頁`）不給記。
    存檔只走 `cupZeroOptlogAdd` → `momoSaveOptlog`、刪除只走 `momoDeleteOptlog`（墓碑）；推送照舊只走酷澎分頁「☁ 同步雲端」，彈窗只有一行「還沒同步」提示。沒有新的儲存 key、雲端物件或寫入方法（本機防寫 35／55 不變）。
    這個 sid 的紀錄＝`sid` 相同的（掛在哪都算）＋這個 sid 各原廠編號底下沒有 sid 欄的（`cupZolUnitList`）。工作日誌一筆算 1 次；明細與淨利表商品彈窗標「Wing 商品 ID {sid}」，沒有 sid 欄的紀錄跟改版前逐字相同。
    🔴 會打斷輸入的三處都要顧：彈窗整個重畫（草稿在 `_czOl.edit`）、雲端優化紀錄更新（`_optlogApply` → `cupZeroOptlogCellsRefreshAll`，有焦點的格子不動）、關窗／切月份（`_czOlBlockLeave`＋capture 守衛 `_czOlOutsideClick`）。
    純函式在 profit.js `CUP-ZOL-PURE-BEGIN/END`（複製 PChome 那組，PChome 不動），node 測試 `scripts/coupang-zero-optlog.test.cjs`；匯出 Excel 不含這欄。Console 只讀 `__cupZeroOptlogSnap('YYYY-MM')`。
- PChome 淨利表表格的「優化紀錄」欄（2026-11-19，心雨；轉單／寄倉、帳務月／日曆月都有，`PCHOME_PROFIT_COLS` 的 `optlog`，`nosort`、不進匯出）：一行顯示最近一筆（`pchomeOptlogLatest`：date＋time 最大）＋「共 N 筆」，點格子就地輸入、Enter 新增一筆。
  🔴 存檔只走 `pchomeAddOptlog`（收尾同 `pchomeAddOptlogModal`），沒有新的儲存 key 或雲端物件；存完只重畫那一格（`pchomeOptlogCellRefresh`）。外觀沿用酷澎調整欄的 `.cup-pg-note-inp`，但這裡每按一次 Enter 是新增一筆，不是覆蓋文字。
  輸入狀態有 ✓（同一支 `pchomeOptlogCellSave`）／✕ 小鈕。沒存就離開：輸入框有字時點別格或格子外面 ⇒ 留在原格、警示色＋「尚未儲存…」提示、那一下點擊不生效（`_pchomeOlOutsideClick`，document capture），不丟也不自動存；空的就直接收起來。
  「共 N 筆」（`pchomeOptlogCellOpen`，檢視）不可以包在掛了 `pchomeOptlogCellEdit` 的元素裡（唯讀擋板往上找 6 層）。純函式在 profit.js `PCH-OLCELL-PURE-BEGIN/END`，node 測試 `scripts/pchome-optlog-cell.test.cjs`。
  **刪除墓碑（2026-11-19）**：`pchomeDeleteOptlog` 把那一筆的 id 記進墓碑，同步結果＝（本機 ∪ 雲端，依 id）再排除（本機墓碑 ∪ 雲端墓碑）⇒ 已上雲的紀錄刪掉後不會被併回來，別台的舊本機資料也加不回來。
  - 雲端＝`app/pchome_optlog` 同一份文件的欄位 `_tomb_{通路}`＝`{ 紀錄 id: { at, by } }`（走既有的 `__cloudPchomeOptlog.setField`，沒有新增雲端物件）；本機＝localStorage `pchome_optlog_tomb|{通路}`（不是 `ec_` 開頭、不進同步掃描，跟著 `ec_pchome_optlog|{通路}` 的待同步一起推）。🔴 `_tomb_` 開頭的欄位不是通路，讀這份文件時要跳過（`pchomeOptlogIsTombField`）。
  - 🔴 只有使用者親手按刪除的 id 會進墓碑；沒有 id 的紀錄不記墓碑（不用內容比對去刪）。刪除鈕帶 id 核對，位置對不上就用 id 找、找不到不刪。
  - 🔴 等價性：本機、雲端墓碑都空時，寫雲端、寫本機的內容跟沒有墓碑時完全一樣（只寫通路那一欄、不多讀）。有墓碑時先寫墓碑欄再寫通路欄，寫完讀回確認（刪掉的 id 不在雲端、墓碑在雲端）才算成功，不符就丟「寫入未確認」、待同步留著。
  - 墓碑保留 180 天（`PCHOME_OL_TOMB_KEEP_MS`，依刪除時間），過期只清墓碑；過期後仍留著那筆的電腦再同步會把它帶回來。雲端套用到本機時也會濾掉雲端墓碑裡的 id（舊分頁寫回來的不顯示）。
  - 純函式在 profit.js `PCH-OLTOMB-PURE-BEGIN/END`，node 測試 `scripts/pchome-optlog-tomb.test.cjs`（等價性拿修改前的 `0439fc7` 當基準，`PCHOME_BACKUP_JSON` 指到 v3 備份時用真實資料）。商品歷程（`ec_pchome_history`）沒有刪除功能、沒有墓碑。
- **PChome 淨利表「合併商品頁」**（2026-11-20；轉單／寄倉、帳務月／日曆月都有；搜尋框旁「合併商品頁｜全部規格」，預設合併）：同一個商品頁（商編＝商品編號去最後一段，共用 `pchomeBaseCode`）的規格（料號）收成一列合計，點外層列展開。結構照酷澎 `CUP-PG-PURE`。
  - **只影響表格怎麼排**：上方大數字、動銷率、合計列、未分攤列、匯出 Excel（`_pchomeRenderedRows` 照舊存逐料號的 `shown`）、商品彈窗、批次維護、階層圖仍以料號為單位。偏好存本機 `ec_pagemode_pchome`（不經 Store、不同步），展開狀態只在記憶體（切月份、切帳務月／日曆月就收合）。
  - 🔴 **「全部規格」＝改版前逐字相同**：`pchomeBillBodyHTML`／`pchomeCalBodyHTML` 只在合併模式多一行改用 `pchomeGroupedRowsHTML`，原本那一行不要動。改這兩支後用唯讀的 `__pchomeTblSnap({mode:'all'})`（各通路 × 各月份 × 排序／已下架／搜尋的表格雜湊）改前改後比對。
  - **分組**：寄倉要用 `pchomeShopView` 之後的商品編號（寄倉頁跟轉單頁不同）。一個料號掛兩頁 ⇒ 整筆歸到本期成員最多的那頁、同數取商品編號寫在前面的，規格列標「另掛 N 頁」（目前 14 個料號，例 D46-11～20 歸 `DIAX8O-A900KGOYI`）。只有一個成員不成組。
  - **外層列**：營收、銷量、費用相加；商品淨利、淨利只加成員畫面上有數字的，比率＝加總 ÷ 同一批成員營收；成本不同顯示「各規格不同」、售價／供貨價不同顯示範圍；標籤取成員聯集。
  - **搜尋／篩選照成員判斷**（Gini 定案）：任一規格符合就留下那一頁、只列符合的規格並自動展開（標「篩選中：顯示 x / N 規格」），外層合計仍是整頁。整頁都已下架、沒開顯示已下架 ⇒ 整組不顯示。
  - **整頁優化紀錄**：外層「優化紀錄」格顯示整頁所有規格紀錄的聯集（`pchomeOptlogPageList`）；點一下新增＝只記一筆，走 `pchomeAddOptlog`，掛在那一頁**規格碼最小**的料號底下（`pchomePageAnchor`，不跟排序變），紀錄多一個 `page`＝商編。規格列照舊單獨新增（不帶 page）。整頁紀錄在規格列格子、商品彈窗標「整頁」，工作日誌算 1 筆、明細標「（整頁）」。
    🔴 沒有 page 的紀錄：產生的物件、顯示、同步、墓碑、工作日誌都跟改版前一樣（`scripts/pchome-optlog-page.test.cjs` 拿 `49ce741` 比）。外層的 `pchomeOptlogPageCellEdit`／`pchomeOptlogPageCellSave` 在 app.js `__RO_WRITE_RE`；`pchomeSetPageMode`、`pchomeTogglePage` 是檢視，不可以加。
  - **讀回確認**：`pchomeSyncOptlog` 有新的整頁紀錄（雲端原本沒有的 page 紀錄 id，`pchomeOptlogPageNewIds`）時，寫完也讀回確認，不在雲端就丟「寫入未確認」、待同步留著。沒有 page 的資料走原路徑（只有刪除時才讀回）。
  - **批次維護刪除商品**：被刪料號底下的整頁紀錄搬到同頁剩下規格碼最小的料號（`pchomeOptlogPageMovePlan`）：🔴 **換新 id、舊 id 進墓碑**（同步是逐料號依 id 聯集、墓碑是整份濾 id，沿用舊 id 會被濾掉、不記墓碑雲端舊料號那筆會併回來）。整頁都刪光才跟著刪；沒有 page 的紀錄照舊跟著料號刪。只處理目前這個賣場。⚠ 沒重新整理的舊分頁刪掉第一個規格時，整頁紀錄會跟著刪、不會搬。
  - 純函式在 profit.js `PCH-PG-PURE-BEGIN/END`（分組、合計、排序、篩選）與 `PCH-OLPAGE-PURE-BEGIN/END`（整頁紀錄）；node 測試 `scripts/pchome-page-merge.test.cjs`、`scripts/pchome-optlog-page.test.cjs`（`PCHOME_BACKUP_JSON` 指到 v3 備份時用真實資料）。沒有新增雲端物件或寫入方法，本機防寫物件數不變。
- **PChome 商品主檔同步＝逐商品、逐欄合併**（#608；`app/pchome_products` 欄位 `list`，雲端形狀沒變，沒有新增雲端物件或寫入方法）：
  - 基準＝上次跟雲端一致的那份，本機 key `ec_pchome_products_base`（LZ1、不上雲，獨立複本，不跟記憶體共用物件）。只推這台跟基準不同的欄位，同事改的保留；同一格兩邊都改＝衝突，預設不推，勾選＝那幾格用這台的。
  - 兩邊都傳過上架清單 ⇒ 只由清單更新的欄位（`PCH_PROD_LIST_FIELDS`、寄倉內層 `PCH_PROD_SHIP_LIST_FIELDS`）整組用 `lastSeenExport` 較新那份，不算衝突。🔴 新增「只由清單更新」的欄位要加進這兩份清單。
  - 沒有基準而且內容不同 ⇒ 標紅、預設不推（勾選＝內容不同的用這台的，雲端獨有的保留，不刪雲端）。一次刪超過 20 個、料號空白或重複、另一個分頁有未同步修改 ⇒ 不推。
  - 推送：讀雲端 → 合併 → 寫前再讀 → `setField` → 讀回比對；全部成立才寫回本機、更新基準、清待推。🔴 存主檔要走 `pchomeSaveProducts`，不可以直接 `setField('list')`。
  - 純函式在 profit.js `PCH-PROD-MERGE-PURE-BEGIN/END`，node 測試 `scripts/pchome-products-merge.test.cjs`（`PCHOME_BACKUP_DIR` 指到備份資料夾時用真實資料）。對帳資料另有逐月合併，見下一點。
  - 回滾＝還原這個 commit；基準 key 留著無害。舊分頁仍是整份覆蓋，部署後要請大家重新整理。
- **PChome 對帳資料同步＝逐月合併**（#614；`app/pchome_recon` 欄位 `data`＝`{ 帳務月: {…} }`，雲端形狀沒變，沒有新增雲端物件或寫入方法，本機防寫仍是 37／59）：
  - 月份取聯集，**絕不刪月份**。每個月拆兩部分各自判斷：「對帳檔」（期間、segments、匯出時間、上傳時間、ts）與「對帳單」（手填的 A/B/C/D/F／備註）。
  - 對帳檔：內容相同用匯出時間較新的；不同就比匯出時間、再比上傳時間。對帳單：內容相同不處理；只有一邊有就用有的；不同比 `更新時間`。分不出新舊＝衝突。
  - 不認得的欄位算在對帳檔那一部分（跟著選中的那一邊走）；只有一邊有的一律保留、不算內容不同。🔴 新增手填的欄位要放在 `對帳單` 裡面，放在外層會被當成對帳檔的內容。
  - 衝突：預覽標紅、不勾，每一處都選「用這台的／用雲端的」才能勾，確認時再問一次。兩邊都改過、雲端較新 ⇒ 用雲端的，預覽寫出這台哪些數字不會用到。
  - 推送：讀雲端 → 合併 → 寫前再讀（變了重算一次，再變就停）→ `setField` → 讀回比對；全部成立才寫回本機、清待推。讀不到、只有快取、有沒選過的衝突、雲端突然變空 ⇒ 不推、待推留著。
    「突然變空」靠本機 key `ec_pchome_recon_seen`（這台看過雲端有資料）。推送途中又存過（`_pchReconPushedClean` 用內容核對）⇒ 待推留著。
  - 合併結果跟雲端一樣 ⇒ 不寫雲端、直接解除待推；但這台有內容不會用到時仍會列在預覽，讓人先看過。收到內容相同的雲端快照也會自動解除。
  - 待推時不套用雲端快照（`__pchomeApplyCloudRecon`）。存檔走 `pchomeSaveRecon`（讀回核對，寫不進本機會跳警告，這次開頁仍可推）。🔴 推雲端只走 `pchomeSyncRecon`，不可以直接 `setField('data')`。
  - 純函式在 profit.js `PCH-RECON-MERGE-PURE-BEGIN/END`，node 測試 `scripts/pchome-recon-merge.test.cjs`。
  - **已知限制**：兩個人在同一秒推送仍可能後面的蓋掉前面的（同 #615，不是交易）；比新舊靠各台電腦的時鐘；舊分頁仍是整包覆蓋，部署後要請大家重新整理。
  - 回滾＝還原這個 commit 再部署（要 bump 版號）；`ec_pchome_recon_seen` 留著無害。
- 通路健檢（路由 `health`，js/pages/health.js，方案 docs/plan-channel-health.md）——**只讀頁，不存任何資料**；評分標準版本讀 `app/health_rules`（`__cloudHealthRules`）。
  KPI 月結經 profit.js 的唯讀轉接 `window.__healthKpiSnapshot(months)`（口徑＝KPI 頁 `_kpiShopCalc` / `_kpiRealRev` / `_kpiCommonColTotals`）。
  商品層（塊 B：蝦皮廣告效率、蝦皮／MOMO／PChome 商品結構與拖累商品）經 profit.js 的 `__healthLoadProducts(平台)`＋`__healthProductSnapshot(平台, 通路, 月)`，
  🔴 **電腦寬度開頁就在背景「依序」載入**MOMO → PChome → 蝦皮（一次一個平台；v5 起蝦皮商品層只用在待處理商品、不影響分數，排最後）；**手機寬度（≤768px）不自動載**，改成卡片裡的「載入商品資料」按鈕（約 10MB，手機會爆）。
  商品層還沒載好的通路**不給總分、不排名**（分數不得因有沒有展開卡片而改變）。就緒＝雲端快照真的到了＋資料更新事件安靜 3 秒；
  **不放棄**：健檢頁一直等（60 秒起顯示「仍在載入（已等 N 秒）」，5 分鐘起加「請先進淨利表點一下再回來」），到了自動重算。
  🔴 **載入期間不重算**（更新事件只記「待重算」，平台到齊才各算一次），重算一次一份、用 requestIdleCallback 讓出主執行緒；Console 印 `[health] …重算 X ms`。
  ⚠ 不能用 `momoLoadProducts().length` 判斷 MOMO 到齊（它會退回讀 localStorage 舊資料），要看 `Store._profitMem`。之後的資料更新事件會自動重算。
  MOMO 逐商品利潤＝MOMO 總表「淨利貢獻」欄：`momoAggregatePeriods` 之後一定要再跑 `momoStage4Redistribute`（同總表 render），只用前者逐列會對不上。
  拖累清單跳淨利表走 `__profitOpenAt`：不寫持久狀態（蝦皮的 ec_lastMonth 先存後還原、搜尋不走 setSearch），只寫跟使用者點通路一樣的 ec_profitView／ec_curShop。
  評分標準設定視窗（頁首「⚙ 評分標準」，`_hlStdOpen`）：所有人看得到完整表格；非管理員、唯讀帳號輸入框全停用、沒有存檔鈕。只有管理員能存，存檔函式 `_hlStdSave` 自己再檢查一次管理員與 `App.isReadOnly()`（Firestore 規則全開，這只是前端防呆）。
  存檔流程：確認內容（同一個視窗內切換，不另開 modal，表單才留得住）→ `__cloudHealthRules.getDoc()` 讀伺服器現值跟開窗時比對（不同就不寫；讀到 fromCache 當讀取失敗）→ 🔴 **一次 `writePaths` 整份寫入** `schema` 與 `versions.<from>`（分多次訂閱端會收到半份版本、判不合法、全公司閃回預設；`at` 用 `Date.now()`）→ 讀回比對。任何一步失敗都留在視窗、內容保留、Console 印 payload。檢查規則不另寫：共用 `_hlLinesBad`／`_hlWeightBad`／`_hlWeightsSumBad`，存前再跑 `_hlBuildRuleChain`。
  有改過還沒存時，點背景、✕、取消、切月份都先在同一個視窗問「要放棄這些修改嗎？」。背景和 ✕ 是全站共用的 handler，靠 health.js `_hlStdCloseGuard`（document 捕獲階段）只攔這個視窗，沒有動 modal.js。
  設定視窗的「近 6 月」欄（#426，`healthStdHistoryAll`）只給人看、不存不寫：固定取已結束的最近 6 個月，不隨適用月份變動；平均＝Σ分子 ÷ Σ分母（純利 ÷ 營收、有賣出 ÷ 在架），個別通路列與類型列同一個公式。商品層會多排最前面 1 個月（長期虧損要看上個月，沒排會一直「載入中」），任何一家還在等資料就整格「載入中」、不先算部分平均；資料晚到只改這一欄（`_hlStdHistRefresh`），不重畫表單。營收未滿 `minRev` 的月份不計分：一列有計分月份就只用計分月份，一個都沒有才改用這些月份並標灰字「僅供參考」。動銷率不看 KPI 有沒有填完，但 KPI 填完且營收未滿 `minRev` 也算不計分。動銷率的分子分母存在不可列舉的 `stCount`（`_hlStCount`），不進 JSON、不影響分數。
  主看板分三區（蝦皮／MOMO／其他通路），區內順序寫死在 health.js `HL_BOARD_SECTIONS`、不依分數排，跟評分標準的分組（types）無關。**新增通路要加進去，不然主看板看不到**；官網已關站，不上主看板（所有月份都不上）。沒有總分的通路也有卡片，寫「未評分」＋原因（`_hlNoScoreWhy`），可點開細項；商品層還沒好、資料到了就會有分數的卡片不寫「未評分」，改寫灰字「載入中…」（`_HL_TILE_WAIT`，另有未載入、載入逾時）；`data-hl-fp` 格式不變（仍用 `_hlScoreHtml` 的文字）。
  商品清單的畫面文字是「表現好商品」「需注意商品」（內部仍是 `good` / `bad`）。
  評分標準依月份查版本：`healthRulesForMonth(month, versions)`；BASE＝寫死的 `HEALTH_RULES`（從 `firstMonth` 起適用）；通路可各自覆蓋（`linesByChannel`），查線順序＝通路自己的 → 類型的 → 標準未設定。每版要寫完整（兩項都要有 `w`、`lines`），不沿用前一版：沒寫到的類型／通路就是標準未設定（`provisional` 選填，沒寫沿用 BASE）。版本清單從 `app/health_rules` 來（掛在 `snap.healthRuleVersions`），文件不存在時所有月份都用 BASE。
  分數一律依規則當場重算；改 BASE 任何門檻要升 `version`（目前 `v8-2026-11`：蝦皮純利率線 25/20/18（11/10 老闆決定標準不變、KPI 維持含稅）；總分只看 `score` 的純利率、動銷率兩項；舊面向的門檻：獲利、成長是 v2 校準值，校準紀錄在方案 §2-7-1；
  廣告效率、商品結構是 v4 校準值（方案 §2-5、§2-7-2）；毛利率、低利商品營收占比只顯示、不計分；
  動銷率依類型，樣本少於 6 筆的類型標「樣本少」（`stFlag:'few'`），蝦皮等塊 C 資料標「待校準」（`stFlag:'uncal'`））。
  MOMO（甲配、乙配、MO+）動銷率（#416，v6）跟淨利表 MOMO 總覽同一套：`__healthProductSnapshot` 的 `out.st` 直接取 `momoPeriodTotals(通路, 月-FULL)` 的 `soldActive` / `activeTotal`，health.js `_hlMomoStApply` 讀 `raw.st`，**所有月份都用這個口徑**，跟 `minSold` 脫鉤（`minSold` 只擋 PChome 的動銷率與其他商品結構指標）。商品層沒好、上個月快照還在算時仍是「載入中」，當月沒有銷售資料寫「尚未上傳」，都不算 0 分。MOMO 的 `sellThroughPage` 固定「不適用」（定義留著給 PChome）；`deadDupPages` 保留；公司商品口徑只留在逐月表的對照小字（`_hlMomoPageNote`），不計分。
  MOMO 動銷率三條線（甲配 49/47/44、乙配 74/70/67、MO+ 34/21/14）用新口徑 2026-05～10 校準，MO+ 不含 2026-09（下半月幾乎沒有資料）。算法：100 分線＝P75 往上取整、80 分線＝P50 往下取整、60 分線＝P10 往下取整（整數 %；由舊線與 v4 百分位反推後確認沿用）。`types[*].sellThrough` 的零分線／滿分線另用 `healthCalibrate` 算，只給舊面向函式、不影響總分。
  🔴 改 BASE 只影響雲端最早一版之前的月份：目前雲端有 `2026-11` 版，所以 BASE 只管 2026-10 以前，2026-11 起要管理員在「⚙ 評分標準」另存。設定視窗的適用月份只能選當月起 12 個月（`_hlStdMonths`），過了那個月就改不到。
  沒資料的面向一律帶 status（不適用／資料不足／尚未上傳／營收過小／已關站／尚未載入／載入中），**不得算成 0 分**。
  頁首「📖 怎麼看這頁」第一層 5 行由 `_hlGuideIntro`、預設收合的「看算法說明」（上方「評分標準：X 起適用」＋5 點）由 `_hlGuideFullHtml` 產生，都讀選定月份適用的規則（`_hlSelectedRules`），權重、級距、營收門檻不寫死——改規則說明自動跟著變，不必另外改文字。說明彈窗**不列分數線**（只在評分標準視窗看），第 3 行的「看各通路分數線 →」關掉說明、呼叫 `_hlStdOpen`。評分標準視窗的「近 6 月 平均・範圍」格只放一行（平均粗體＋範圍小字，不是 6 個月才寫 n 個月），原本兩行完整文字放在滑鼠提示最上面。
  不是部門、所有登入者可看；不在 `CLOUD_RENDER_ROUTES`。Console：`__healthBacktest()`（唯讀回測）、`__healthMock('demo'|'empty'|false)`（只在 localhost）。
- `issues` collection — 問題追蹤，一筆問題一份 doc（doc id `iss-…`），**不放 app/main**。透過 `window.__cloudIssues`：
  讀 `subscribe(cb, onErr)`（整個 collection onSnapshot）/ `getDoc(id)`；寫 `create(id, data)`（setDoc，只用在新建）/
  `update(id, fields)`（updateDoc，**只送有變的欄位**，不整份覆蓋）。刪除＝軟刪除 `update({ deleted:true })`，沒有真刪。
  寫入成功回 `{ ok:true }`，被唯讀 / 本機防護擋下回 `undefined` → 呼叫端一律 `r && r.ok`。
  權限（前端防呆）：看＝所有登入者；新增＝非 view；編輯＝提出人或 admin；狀態切換、刪除＝admin。
  本機測試用 `__issuesMock(true)`（只在 localhost 生效、資料只在記憶體），見 js/pages/issues.js 檔尾。
  匯入舊需求表（第 5 塊）：管理員在 Console 打 `__issuesImportLegacy()` → 彈窗選從 Google 試算表下載的 CSV → 預覽 → 按「寫入 N 筆」。
  **資料不進 repo**：程式只有解析與對應規則，CSV 由使用者自己下載、在瀏覽器讀，不要把 CSV 放進 repo 或貼進程式 / 測試。
  表頭在前 10 列找「8 個欄位關鍵字都各自命中不同欄」的那一列；試算表列號＝CSV 記錄序號（欄位內換行不算新列）。
  每列一份 doc，id 固定 `iss-legacy-r{列號}`（可重跑）；已存在的 id（含軟刪除）一律略過、不覆蓋；逐筆寫入、逐筆顯示結果。
  匯入的 doc 多三個欄位：`source:'legacy-sheet'`（卡片顯示灰色小標「舊需求表匯入」）、`legacyRow`（試算表列號）、
  `legacyRequester` / `legacyHandler`（需求人員 / 處理人員原字，**只用來顯示**：帳號對不到時 `createdBy` / `assignee` / `resolvedBy` 是 null，
  畫面改顯示「原字（舊需求表）」，原字也空白才顯示「舊需求表未填」）。
  問題照片（第 3 塊）：問題文件另有 `images:[圖片 id…]`（順序＝顯示順序）與 `thumbs:{ 圖片 id: 小縮圖 dataURL }`（卡片只用縮圖）。
- `issue_images` collection — 問題與後續處理紀錄的照片，一張圖一份 doc（id `iim-…`），`{ issueId, data(base64), mime, bytes, createdAt, createdBy }`，
  另有選填 `noteId`（紀錄的照片才有）、`part:{ i, n }`（長圖分段的第 i 段 / 共 n 段，只有分段照片才有）。
  透過 `window.__cloudIssueImage`：讀 `getDoc(id)`；寫 `setImage(id, data)` / `removeImage(id)`，成功回 `{ ok:true }`。
  🔴 **不放 `task_images`**：老闆任務的 `__taskImageAudit` 把 task_images 裡不在 `ec.bossTasks[].images` 的圖都算孤兒，
  放進去會被 `__taskImageCleanup` 整批刪掉。按送出才上傳；先傳照片、成功才寫問題，寫入失敗就回收剛傳的照片；
  軟刪除問題保留照片。每張壓到 200KB 以下（daily.js `_tiCompress(file, 200KB)`，老闆任務不帶第二參數、仍是 500KB）。
  長圖（高 > 寬 × 2 或寬 > 高 × 2）：短邊縮到最多 1000px、JPEG 80 → 70 → 60、每張 ≤ 500KB；直式長圖整張壓不下時自動分段
  （寬 min(原寬,1000)，段高依序試 2000 → 1000 → 600，每段 JPEG 80 → 70 → 60 取第一個 ≤ 500KB；段數算進 6 張上限、不夠就一段都不加；
  超寬圖不分段）。一般圖仍是 200KB。實作在 js/pages/issues.js `_issCompressPhoto` / `_issSegmentLong`。
  用量 / 孤兒：Console 打 `__issueImageAudit()`（只報告；問題與紀錄的照片——兩者都含軟刪除的——都算使用中；
  兩邊的快照都收到才執行）、`__issueImageCleanup('確定刪除')`。
- `issue_notes` collection — 問題的後續處理紀錄（第 4 塊），一則一份 doc（id `ino-…`），**不放進問題文件的陣列**
  （陣列元素不能單獨軟刪除、會逼近 1MB、每加一則就重送整份問題文件）。
  `{ id, issueId, text, images:[圖片 id…], thumbs:{ id: 小縮圖 }, createdAt, createdBy, deleted, deletedAt?, deletedBy? }`。
  透過 `window.__cloudIssueNotes`：讀 `subscribe` / `getDoc`；寫 `create` / `update`，成功回 `{ ok:true }`。
  新增：先傳照片 → 寫紀錄 → 問題 `update({ updatedAt, updatedBy })`（這步失敗不回滾紀錄）。刪除＝軟刪除（作者本人或 admin），照片保留、
  不更新問題的 updatedAt。卡片上同時只展開一個紀錄輸入框（全頁最多一個 paste 監聽），草稿存在記憶體、整頁重畫不會掉。
- 含 `.` 的字面欄位用 Firestore **REST API + backtick escape** 刪除
  （SDK 的 `updateDoc` 搭 `FieldPath` 不一定刪得掉），見 `firebase.js`
  的 `restDeleteFields`。

### 同步的眉角（避免覆蓋使用者輸入）
- 唯讀帳號（`role==='view'`，判斷只有 app.js `__isReadOnly`／`App.isReadOnly` 一支）不能同步（#501）：profit.js `_roSyncBlocked(where)` 接在每個推送入口的第一行
  （`syncToCloud`、MOMO／酷澎／PChome 的預覽與確認、MO+ 兩支自動推、`momoAutoPushStock`、`syncAffRptToCloud`、MO+ 商品主檔直推、`momoMoPlusCleanDirty`、`__momoMergeEnforce`、`__cupProductsMergeEnforce`）。
  唯讀 ⇒ 跳「唯讀帳號不能同步」、不推、不清 dirty／待同步、不回寫本機、不動 lastpushed。🔴 新增推送入口要接這支（`scripts/ro-sync-gate.test.cjs` 會檢查）。
  即存即寫的（標籤、蝦皮總表、評分表、測試通路報表）與一次性搬家 Console 工具刻意不接；app.js `__installReadonlyCloudGuard`（把寫入換成 `Promise.resolve()`）仍是最後一道。
- 唯讀帳號的介面擋板是白名單（app.js `__RO_WRITE_RE`）：handler 名字不在裡面就不會被擋。🔴 新增會改資料的 inline handler 要加進去，純試算／檢視／匯出不可以加
  （`scripts/ro-ui-whitelist.test.cjs`）。結尾有 `\b`，名字要寫完整（`momoPCSave` 擋不到 `momoPCSaveConfirm`）。輸入框按 Enter 直接存的（`onkeydown`）也看這份白名單。
- 雲端快照回來時，若使用者正在輸入卡片（`.card-rev` / `.card-ads` 等）或有
  未儲存更動，**不重繪**，以免把打到一半的數字蓋掉。
- 首批快照 (`__firstCloudSnapshot`) 一律強制重繪，否則手機開頁會卡在空資料。
- 本機剛存過 (`_platformJustSaved` 等 2 秒內) 跳過雲端 bounce-back 重複重繪。
- `session` 是本機獨有、**不上雲**的 key（避免一人登入別人也跟著登入）。
- 洞察表（#269 起）：per-shop 訂閱把 `app/insight_{shop}` 合併進 `Store._mem` 後呼叫
  `window.__insightNotesCloudUpdated(shop)`，開著的調整彈窗跟著更新（編輯中那一格延後、新增輸入框不動、
  長期備註聚焦或有未存變動時只顯示「雲端已有更新」）；整頁重繪只限目前看的通路。訂閱不再跳過任何「待同步」key。
- 舊版洞察表待同步（`ec.insightPendingNotes` + 本機 `ec.insight_{shop}_notes` 副本）：新版開機、雲端就緒、登入後
  只備份到 `ec.insightLegacyBackup.v1`（不自動刪、不補回雲端）再清掉，console 打 `__insightLegacyBackupShow()` 只讀查看。
- ⚠ 部署 #269 這版時：`version.js` 只在開頁時比版號、不會輪詢，**已經開著的舊分頁仍跑舊程式**，按舊的「☁ 同步雲端」
  會整份蓋掉通路 notes（含新版剛寫進去的紀錄）。部署後要請所有人重新整理。
- 工作日誌（`ec.dailyProgress`）：人員卡上的淨利表、洞察表數字是 daily.js render 時依調整紀錄的 `by` **即時計算**，
  不寫進 `ec.dailyProgress`；洞察表調整彈窗關窗、淨利表「☁ 同步雲端」都不會寫或推它。
  `ec.dailyProgress` 仍是一把 key 裝**所有人 × 所有日期**，下列寫入都是**整份覆蓋**：
  - 手打待辦：只寫本機（`setLocalOnly`），由工作日誌頁的「☁ 同步雲端」鈕 `pushKeyToCloud` 上雲。
  - MOMO／PChome 同步預覽按確認：`syncToCloud` 成功後 `momoUpdateDailyProgress` / `pchomeUpdateDailyProgress`
    （`pushToCloud:true`）整份推送（profit.js）。
  - 老闆任務新增 / 刪除 / 勾選完成：daily.js 用 `Store.set` 整份寫入（雲端模式下即時上雲）。
  - `ec.dailyProgress` 裡可能還留著舊版寫的 `insight-summary` / `profit-summary` 快照物件：不顯示、也不清除。

### localStorage / `Store`
- `Store` 是 localStorage 包裝層（含 `_mem` / `_profitMem` 記憶體鏡像）。
- 淨利表報表快取（localStorage `ec|通路|YYYY/MM|半月`，B-3 #173）存成壓縮格式 `LZ1:<原始字元數>:<LZString.compressToUTF16(JSON)>`
  （lz-string 1.5.0 放在 `js/vendor/`，index.html 以 classic script 在 main.js 前載入，檔名帶版號、不加 `?v=`）。
  - 格式與「解不開」的判準只有一份：profit.js `_lz1Unwrap`（回 `{kind:'none'|'json'|'lz'|'bad', json}`）/ `_lz1Encode`，報表與 MOMO 商品主檔共用；
    `_reportCacheParse` / `_reportCacheEncode` 是薄包裝（形狀檢查、`_LS_COMPRESS_WRITE` 開關留在包裝層）。
  - 讀：一律走 profit.js `_reportCacheParse`（沒前綴＝舊 JSON；解不開、長度不符、形狀不對 ⇒ null＝當作沒有本機快取）。
    🔴 新增讀 `ec|` 報表值的地方不准直接 `JSON.parse(localStorage.getItem(...))`。
  - 寫：只有 `lsSave` → `_reportCacheWrite`（壓縮 → setItem → 讀回比對；不成就寫未壓縮 JSON，再不成照舊彈「本機空間已滿」）。
    編輯一格（`recalcRow` 傳 `{defer:true}`）延後 1.5 秒才寫；pagehide、分頁隱藏、`tryLoadSaved`（切期間）、`setShop`（切通路）、
    同步前（sweep）、backfill 前會 flush。`JSON.stringify` 永遠在 lsSave 當下同步做，`_profitMem` 永遠是物件，壓縮只發生在 localStorage 這層。
  - 開站就地壓縮：profit.js 載入 3 秒後逐把把未壓縮的報表快取覆寫成 LZ1（只碰 4 段報表 key，覆寫前重讀比對、寫完讀回、不一致寫回原值），
    console.info 印統計，結果在 `window.__reportCacheMigrateReport`（只讀觀測點，不以 `__cloud` 開頭）。
  - 回滾開關：profit.js 開頭 `_LS_COMPRESS_WRITE` / `_LS_COMPRESS_MIGRATE` 改 false 再部署（讀取端照樣讀得懂已寫下的 LZ1）。
- **蝦皮淨利表唯讀 API**（#621；`profit-readonly-worker.js`，Cloudflare Worker `yc-profit-readonly`，說明 [PROFIT_API.md](PROFIT_API.md)，node 測試 `scripts/profit-readonly-worker.test.cjs`）：只讀 `profits`，不重算金額。
  - 🔴 改 profit.js `buildShop` 回傳的欄位、`lsKey` 或 firebase.js `toDocId` 時，這支要一起改（測試會抓到）。repo 只是留底，改完要請 Kelly 貼到 Cloudflare 部署。
  - 🔴 repo 是公開的：金鑰、真實營收數字不可以寫進程式、文件或測試。#381 上鎖時這支要一起換成機器人帳號。
- **蝦皮上傳原始檔保存**（#622；profit.js `_rawUp*`，純函式 `RAW-UP-PURE-BEGIN/END`，node 測試 `scripts/raw-files.test.cjs`，API 說明 [RAW_FILES_API.md](RAW_FILES_API.md)）：
  - 蝦皮四家「產生報表」成功後自動把這次用的原始檔存到 Cloudflare KV（`raw-files-worker.js`，Worker 名稱 `yc-raw-files`），**不進 Firestore**、不影響報表。要補存用「只保存原始檔，不產生報表」。
  - 🔴 上傳碼只在各台電腦的 localStorage（`ec_raw_upload_code`），不可寫進程式或 Firestore（repo 公開）。
  - 🔴 改 `onFile`／`onMapFile` 時要保留 `_rawUpAttach`，不然那份檔不會被保存。
  - 期間檢查（檔案期間跟選的期別不同就先跳確認）只在「只保存原始檔」，不要加到產生報表。莫筆克的訖日是 0 點、不含當天（上半月要寫 ~12/16），所以只能是期末隔天；寫期末＝少一天，也會跳確認，視窗在那一筆下面說明要選到哪天。蝦皮廣告含當天，只能是期末（#626）。
  - 本機測試用 `__rawUpMock(true)`（只在 localhost，不連 Cloudflare）。
- 蝦皮「📥 匯入調整建議」（2026-12-17，Kelly；profit.js `openAdjImport`，蝦皮四家＋測試通路工具列）：讀 Excel「全部」分頁的「編號」「廣告調整」「商品調整」三欄，匯進畫面選的這一期。
  - 「（已處理）」、空白、這一期已打過的跳過（兩欄各自判斷；廣告含舊報表的 `r.note`）；對不到編號的列出來、不匯入；缺分頁／缺欄／編號重複／已封存／沒有報表 ⇒ 擋；檔名寫的通路或期別跟畫面不同 ⇒ 要勾「我確定要匯到『通路｜期別』」才能匯（檔名沒寫就不擋）；選「整月」只提醒。
  - 取代模式（2026-12-17；預覽裡勾選，每次開窗預設不勾＝上面的跳過規則；日期欄預設今天）：這一期裡「日期＝選的那天、`by`＝登入者」的紀錄剛好一筆且文字不同 ⇒ 只改 `text`（date／by／period 不動）；兩筆以上不動、列「需要手動處理」；一筆都沒有才走原本規則；新檔空白或（已處理）不動。紀錄沒有匯入標記，同一天自己手打的也會被換掉（預覽有提醒）。
  - 🔴 沒有新的寫入路徑：一筆紀錄的內容只由 `_adjNewEntry` 產生（手打 `submitProfitNote` 共用），存檔走 `saveNotes`（`code` 可以是一串品號，一欄只存一次），只存本機＋標待同步，不自動同步。
  - 🔴 `saveNotes` 本機寫失敗也會登記品號級 dirty，之後同步會把那些品號在雲端的舊紀錄當成刪除。所以整批存之前一定先 `_adjImpSpaceOk` 試寫（放不下 ⇒ 整批不寫、不登記），存完 `_adjImpVerify` 讀回、不對就 `_adjImpRestore` 還原。新增整批存調整的功能要照做。
  - 重新整理前打的、還沒同步的調整，畫面是雲端版 ⇒ 擋下、請先同步（不然會被蓋掉）。這時要停在蝦皮那一期按同步，從 MOMO 頁同步不會帶廣告調整（既有行為）。
  - 純函式 `ADJ-IMPORT-PURE-BEGIN/END`，node 測試 `scripts/adj-import.test.cjs`（手打路徑拿改版前 `38e4d26` 逐步比對 localStorage）。沒有新增雲端物件，本機防寫仍是 37／59。
- 蝦皮報表持久 dirty 登記（#428 方案 A；開關 profit.js 開頭 `_REPORT_DIRTY_GATE`）：
  - **同步只推登記過的報表**：localStorage 有 ≠ 待推。登記是 `ec_report_dirty`＝`{ 報表 key: 存檔當下的 ts }`（沒有 ts 的舊報表記 0）；key 名含 dirty，一鍵釋出空間會自動保護。
  - **寫入**：只有 `lsSave` 登記，而且先登記再寫報表（報表寫不進去時登記還在）。
  - **清除**：`syncToCloud` 推成功，而且推出去的 ts 等於記憶體與登記的 ts 才清；推送途中又改過就 dirty、pending 都留著。
    🔴 唯讀帳號不清：唯讀防護把寫入換成空函式、一樣回成功，分不出來，所以 `_reportPushedClean` 一律回 false。
    🔴 `outbound.ts` 仍必須等於 `payload.ts`（見上方一鍵釋出空間），不可改成推送當下的時間。
  - **讀取**：profit.js 載入時（檔尾 `_reportDirtyBoot`）把 dirty 報表補進 `_profitMem` 並撿回 pending。profit.js 是動態載入，雲端快照可能先到，所以不能只靠守衛。
    `__profitShouldSkipCloudOverwrite` 再擋掉雲端覆蓋。sweep 只撿登記過的（`_reportDirtyCollect`），`_momoSyncPendingCount` 用同一個判準，**改一邊就要改另一邊**。
  - **本機那份不能代表登記的版本**（`_reportDirtyHold`，放開守衛、不推）：
    `bad`＝解不開，不刪不改，同步列為「本機讀不到」，重新產生才會好。
    `lost`＝本機沒有或比登記舊（最後一次修改沒存穩），等雲端資料到了處理（`_reportLostSettle`）：本機比雲端新就重新登記再推；否則移除登記並紅字通知。
  - **遷移（部署前留下、沒有登記的本機報表）**：比對一次（旗標 `ec_report_dirty_migrated_v1`），全部判完才設。
    本機解不開＝不登記、寫進報告。窗口內快照被 5 秒守衛跳過＝這次不判。窗口外看 ts 目錄，目錄沒到＝這次不判。
    雲端沒有＝登記。兩邊都有 ts＝本機較新才登記。雲端沒 ts、本機有＝登記。本機沒 ts、雲端有＝不登記、寫進報告。兩邊都沒 ts＝內容相同不用推、不同寫進報告（判斷表是純函式 `_reportMigrateDecide`）。
    **遷移完成前，未登記的報表不推也不進 pending**：進了 pending 守衛就會擋快照，記憶體一直是本機版，比 ts 永遠相等，沒推的報表會被判成「已推過」。同步會提示「還在比對雲端資料」（`__lastSyncReport.reportMigrateWaiting`），本機資料不動。
    窗口內的雲端現值看 `_profitMem`。沒有本機報表的裝置開頁就設旗標，不多載資料。按同步或開預覽且有東西在等窗口內的報表時，才呼叫 `__loadShopeeSubs`。
    登記內容損毀＝清空並拿掉旗標，重新比對一次。
  - **回滾**：`_REPORT_DIRTY_GATE` 改 false 再部署（要 bump 版號）＝sweep、MOMO 鈕計數、雲端守衛回到舊行為（localStorage 有就推），也不跑遷移。`lsSave` 與推送後清除照舊，登記繼續維持。
  - **已知限制**：兩台同改同一期是後推者贏。`ec_split` 仍是 localStorage 有就推（酷澎報表、退貨自 #575、7 類 MOMO 上傳自 #609 起也要登記，見下面兩點）。`setShop` 的全域同步鈕只看有沒有資料就亮，不代表有待推（實際數字看 `__profitPendingCount()`）。
    部署時要請大家關掉舊分頁重開：舊分頁存的報表不會登記。
  - 除錯（都是唯讀，不以 `__cloud` 開頭、不影響本機防寫物件數）：`__reportDirtyState()`、`window.__reportDirtyMigrateReport`。
- 酷澎報表、退貨的持久 dirty 登記（#575，2026-12-18；跟上面蝦皮報表同一套想法，但登記、旗標、函式各自獨立）：
  - **範圍**：`ec_coupang|{店}|{YYYY-MM}`、`ec_coupang_msf|{店}|{YYYY-MM}`（3 段；4 段舊格式不碰）。備註 `ec_coupang_note|` 另有自己的兩層 dirty，這裡只在開頁撿回待推。
  - **同步只推登記過的**：localStorage 有 ≠ 待推。登記是 `ec_coupang_report_dirty`＝`{ key: 存檔當下的 ts }`，只有 `cupSaveReport`、`cupSaveReturns` 存檔時登記（一次性比對會補登記）。
    🔴 新增會存酷澎報表或退貨的地方要走這兩支，不然不會被推。sweep 用 `_cupRdCollect` 收；登記寫不進去（空間滿）時靠 `_cupRdLocalFail`＋待推撐到這次開頁結束。
  - **計算欄位不上雲**：`CUP_DERIVED_FIELDS`（cost、costStatus、gross、grossRate、tax、net、netRate、note）是重畫時直接寫在記憶體列上的，推送前用 `cupStripDerived` 拿掉（回拷貝），比對用 `cupRdComparable`。
    🔴 `cupEnrichRows` 或總表重畫新增寫在列上的欄位時要加進這份清單，不然內容一樣也會被當成不同。
  - **清除**：推成功，而且推出去的 ts 等於記憶體與登記的 ts 才清（`_cupRdPushedClean`）；推送途中又存過就留著。唯讀帳號一律不清。🔴 推送的 ts 必須是存檔當下的 ts，不可改成推送當下的時間。
  - **讀取**：開頁 `_cupRdBoot` 把登記的版本放進 `_profitMem` 並撿回待推，所以重新整理後酷澎鈕會亮；`__momoShouldSkipCloudOverwrite` 擋雲端覆蓋，畫面留本機那份。
    本機那份不能代表登記的版本時記在 `_cupRdHold`（不推、不擋雲端）：`bad`＝解不開，不刪不改，同步列「本機讀不到」，要重新上傳；`lost`＝沒有或比登記舊，比對雲端後處理（本機較新就重新登記，否則移除登記並跳提示）。
  - **預覽**：只有酷澎鈕的預覽列酷澎報表、退貨、備註，MOMO 預覽與 MOMO 鈕的計數（`_momoSyncPendingCount`）都不含，**改一邊就要改另一邊**。內容（商品列＋訂單清單）不同而且雲端 ts 較新 ⇒ 標紅、預設不勾；手動勾了就是整份覆蓋。
    蝦皮鈕不推酷澎（#575 第 2A 塊）。登記過但內容跟雲端相同時，預覽顯示「無變更」、鈕仍會亮，勾選推一次才清。
  - **一次性比對（部署前留下、沒登記的本機資料）**：旗標 `ec_coupang_report_dirty_migrated_v1`，全部判完才設；判斷表是純函式 `cupRdDecide`：雲端沒有或本機 ts 較新＝登記；雲端較新或相同＝不登記；本機解不開＝只報告；
    讀不到雲端或只有快取回應＝下次再比（🔴 不能當成雲端沒有）。**本機資料一律不刪**。唯讀帳號不比。登記內容損毀＝清空並拿掉旗標，重新比對。開酷澎預覽前會等比對最多 8 秒（`_cupRdSettle`）。
  - **回滾**：沒有開關，要還原 `2d37af4` 再部署；還原後 sweep 回到「本機有就推」，舊電腦按蝦皮鈕又會把舊退貨推上去。
  - **已知限制**：兩台同改同一份是後推者贏。部署時要請大家重新整理：舊分頁存的不會登記，比對完成後也不會再撿到，要重新上傳。
  - 除錯（唯讀，不以 `__cloud` 開頭、沒有新增雲端物件或寫入方法，本機防寫仍是 37／59）：`__cupDirtyState()`。純函式在 profit.js `CUP-DIRTY-PURE-BEGIN/END`，node 測試 `scripts/coupang-dirty.test.cjs`。
- 蝦皮鈕只推蝦皮（#575 第 2A 塊，2026-12-21；純函式 profit.js `SHOPEE-ONLY-PURE-BEGIN/END`，node 測試 `scripts/shopee-only-sync.test.cjs`）：
  - `syncToCloud` 沒傳 `allowKeys`＝蝦皮鈕：歸屬是 momo／coupang／pchome 的一律不推、登記不清，收尾提示各頁還有幾筆。掃描剛撿進來的立刻放回去，這次開頁存過的留在待推。有傳 `allowKeys` 的（各預覽、MO+ 自動推）照舊。
  - 🔴 新增通路或新的 key 要改 `_pendingKeyOwner`。歸屬不明（含分析／成長／測試規則）照推；過濾一律寫「排除其他三個通路」，不可以寫「只留 shopee」，會無聲漏推。
  - MOMO 鈕亮暗（`_momoSyncPendingCount`）與 MOMO 預覽共用 `momoPageSyncs`：只管 momo 自己的＋`ec_split`＋規則設定，不列蝦皮報表、調整、編輯值。蝦皮鈕被刪除守衛擋下的只會是後兩種，要到 MOMO 預覽勾選推；`ec_split` 預設不勾。
  - 7 類 MOMO 上傳（#609）只算登記過的，併進「MOMO N 筆」；「如果剛剛有上傳 MOMO 檔案…」那句只有這台還有舊版存的、沒跟雲端比過的資料才講，一次開頁一次。
- 7 類 MOMO 上傳的持久 dirty 登記（#609＝#575 第 2B 塊；純函式 profit.js `MOMO-UP-PURE-BEGIN/END`、機制 `MOMO-UP-CORE-BEGIN/END`，node 測試 `scripts/momo-upload-dirty.test.cjs`）：
  - **範圍**（`MOMO_UP_PREFIX`）：F1102、S1103、E001（3 段＋4 碼）、C1105 每日單數、倉租、MO+ 訂單數、MO+ 未建檔。`ec_split`、月對帳、運費、商品主檔、逐列成本、成本表都不在裡面。
  - 🔴 **新增 MOMO 上傳類別要接登記**：前綴加進 `MOMO_UP_PREFIX` 與 `_MOMO_UP_KIND`、`_pendingKeyOwner` 要判成 momo、雲端讀寫接 `_momoUpCloudRead`／`_momoUpPush`，存檔一律走 `_momoUpSave`（不可以自己 `localStorage.setItem`），不然不會被推。node 測試會數寫入點。
  - **登記** `ec_momo_up_dirty`＝`{ key: savedAt }`。`_momoUpSave` 給每份加 `savedAt`（毫秒，連存兩次也不會一樣）→ 登記 → 寫本機並讀回 → 記憶體 → 待推。localStorage 有 ≠ 待推。
    是否待推只問 `_momoUpPendingKeys`／`_momoUpIsPending`；要推的那份只從 `_momoUpPick` 拿（預覽、刪除守衛、推送同一支）。
  - **本機存不進去**：這次開頁用記憶體那份照樣待推，畫面上方固定紅色警告（推完或存進去才消失）。重整後本機那份比登記舊、沒有 `savedAt`、解不開或不存在 ⇒「沒有存穩」：不推、不放回記憶體、不擋雲端版，預覽列出「請重新上傳」。
  - **舊版（舊分頁）存的**：沒有登記也沒有 `savedAt` ⇒ 進 MOMO 頁或開 MOMO 預覽時跟雲端比一次（`_momoUpCompareRun`，🔴 不可以在開站或蝦皮頁跑）。不用推的把原字串指紋記在 `ec_momo_up_decided`，內容變了就重比；
    讀不到雲端或只有快取 ⇒ 不記、下次再比、鈕保持亮著。要推的補登記（`savedAt` 用佔位值 1，不當時間、推上雲時拿掉）。本機資料一律不刪。登記損毀 ⇒ 清空，有 `savedAt` 的也重比一輪（`decided['*']`）。
  - **新舊比較只有一支** `momoUpCompare`（預覽、舊資料比對、推送前檢查共用），回 `local`／`cloud`／`unknown`：F1102 先比 `exportedAt`；再比兩邊都有的 `savedAt`；再比兩邊都有的同一個原本時間欄。🔴 不可以拿一邊的 `savedAt` 比另一邊的 `uploadedAt`。
    內容不同而且不是本機較新 ⇒ 標紅、不勾、勾回要確認。比內容前兩邊拿掉 `savedAt`／`uploadedAt`／`exportedAt`／`uploads`，本機先套 `momoFsSanitizeDeep`；內容相同也要推的只有兩種（`momoUpDataTime`）：F1102 資料時間較新、C1105 `uploads` 最後一筆的 `at` 較新（🔴 KPI 帶入靠 `uploads` 有沒有下個月 1 號以後的上傳判斷整月傳完沒，不推會一直停在「月底後再傳一次整月」）；`uploads` 不算進 `willDelete`。
    ⚠ S1103、倉租的雲端舊資料沒有任何時間，修改既有期別的第一次一定是「分不出新舊」，要手動勾；推過一次之後雲端就有 `savedAt`。
  - **推送前從伺服器再讀一次**：跟預覽時的指紋不同 ⇒ 不推，「同事剛剛更新過」；MO+ 自動推（沒經過預覽）⇒ 雲端較新而且內容不同才不推，分不出照推；讀不到或只有快取 ⇒ 不推、登記留著。
    S1103、E001 的 `getDoc` 沒有強制讀伺服器的參數，靠 `fromCache` 判斷。推成功而且登記的 `savedAt` 等於推出去的才清；唯讀一律不比、不推、不清。
  - **「以雲端為準」**（`momoUpUseCloud`）：重讀伺服器 → 記憶體換雲端版 → 清登記與待推、記進已比對。不寫雲端、不刪本機。它不在 app.js `__RO_WRITE_RE`，靠第一行 `_roSyncBlocked` 擋唯讀。
  - 優化紀錄 `ec_momo_optlog|` 只有 MOMO 鈕的計數改成「跟雲端不同才算」（`_momoOptlogNeedsPush`，雲端還沒載到算待推），推送、合併不變。
  - **跟雲端相同就解除待推**（`_momoUpReleaseSame`，只有開 MOMO 預覽時）：從伺服器確認有這份、內容相同 ⇒ 清登記與待推、記憶體換雲端版、這一列不列出，預覽寫「N 份 MOMO 上傳跟雲端相同，不用再同步」。不寫雲端、不刪本機。
    讀不到或只有快取、比對期間又存過、沒有存穩、唯讀 ⇒ 不解除。MO+ 兩條自動推不走這支。
  - **已知限制**：重傳跟雲端一樣的檔，鈕會先亮，開一次預覽才暗。舊分頁讀得懂 `savedAt`，但它自己存的不登記，要等新版進 MOMO 頁比對。
  - **回滾**：還原 #609 的合併再部署（要 bump 版號）；登記與指紋留在本機無害，但之後重新上線前要考慮換 key 名（回滾期間存的檔不會更新登記）。
  - 除錯（唯讀，不以 `__cloud` 開頭、沒有新增雲端物件或寫入方法，本機防寫仍是 37／59）：`__momoUpState()`。
- MOMO 商品主檔本機壓縮（docs/plan-momo-compress.md §8 第 1 塊＝讀取端相容 LZ1、§9 第 2 塊＝寫入壓縮＋就地壓縮；firebase.js 的 hook 是可選的第 3 塊，還沒做）：
  - 範圍只有 `ec_momo_products|<通路>` 與 `ec_momo_products_lastpushed|<通路>`；`ec_momo_cost_by_origin`（含 `_meta`）不壓（#175，firebase.js 直接 `JSON.parse` 它）。
  - 讀：一律走 `_momoLsRead(k, 'array'|'sigmap')` / `_momoLsReadNote`（回 `{state:'absent'|'ok'|'bad'}`；舊 JSON 不檢查形狀＝跟改版前逐字相同）。
    讀點：`momoLoadProducts`、`momoPendingProducts`、sweep（`_sweepAllLocalReportsIntoPending`）、`_momoProductsLastPushedGet`。
    🔴 新增讀這兩類 key 的地方不准直接 `JSON.parse(localStorage.getItem(...))`（本機已經有 LZ1，直接 parse 會讀成 `[]`）。
    `_momoLsRead` 有解碼快取（`_momoLzUnwrapCached`，每把 key 一格 {raw, json}）：raw 沒變就不再解壓，但每次仍重新 `JSON.parse`（每次拿到新物件）。
  - 寫（第 2 塊）：只有三個地方會寫這兩類 key。
    - `momoSaveProducts`、`_momoProductsLastPushedSet` 走 `_momoLsWrite`：照舊先同步寫 JSON；寫不進去（空間滿）才當場改寫 LZ1、讀回逐字驗證，
      不一致就還原成改寫前的內容（原本沒有就移除）、還原也失敗就保留（之後讀成 bad，由讀壞防護接手）。
      商品主檔兩種都寫不進去 ⇒ 紅色彈窗「本機空間不足…請先按同步雲端」（同一把 key 一個分頁只跳一次），鏡像 / pending / dirty 照常更新。
    - `_momoProductsLastPushedSet` 內容跟本機現值一樣就**不寫**（firebase.js 的 `momo_products` 訂閱每個 snapshot 都會呼叫它）。
    - firebase.js:291 的訂閱照舊把不是 dirty 的通路整份寫回 JSON（每次開站第一次進 MOMO）；第 2 塊不動它，改成聽 `momoDataReady` 排延後壓縮。
  - 開關（profit.js 開頭，跟報表的 `_LS_COMPRESS_WRITE` / `_LS_COMPRESS_MIGRATE` 各自回滾）：
    `_LS_COMPRESS_MOMO_WRITE`（寫不進去改寫 LZ1、延後壓縮、lastpushed 不重寫同內容）、`_LS_COMPRESS_MOMO_MIGRATE`（就地壓縮；WRITE 關掉時它也不做）。
    兩個都改 false 再部署 ⇒ 每條寫入路徑都走第 1 塊原本的程式碼（node 驗過 setItem 紀錄逐字相同），讀取端照樣讀得懂已寫下的 LZ1。
  - 就地壓縮（`_momoLsCompressOne` 單把、`_momoLsMigrate` 一輪、`_momoLsCompressSoon` 延後一把＝同 key 去抖 3 秒再等閒置）：
    - 時機：開站（等報表那一輪的 `__reportCacheMigrateReport` 出現再開始，最多等 60 秒）；`momoDataReady` 之後（對 changedShops）；
      `syncToCloud` 推送成功清掉 products dirty 之後；「一鍵釋出空間」（`_lsTidyRun` 的 (a2)，結果在 `res.momoCompressed`）。
    - 一次一把、把與把之間讓出主執行緒（630K 字元單把約 0.5～1.2 秒，切不開）；同一時間只跑一輪。順序：lastpushed 全部先，再 products 由大到小。
    - 條件（任一不符就跳過）：讀壞的一律不碰（不刪、不覆寫、不修）；形狀對（products 陣列、lastpushed 值全是字串的物件）而且是標準格式 JSON；
      🔴 **dirty 通路的商品主檔不壓**（未推的修改留 JSON，舊分頁風險見下）；5 秒內剛存過不壓；壓了沒變小不壓；覆寫前重讀不一致（別的分頁剛寫）不壓。
      覆寫 → 讀回逐字比對 → 不一致寫回原值；覆寫丟錯 ⇒ 這一輪停止。不登記 pending、不動 `_profitMem` / `_mem`、不推雲端、不改 dirty。
    - 🔴 **不變式：products 是 LZ1 ⇒ 同通路 lastpushed 一定是 LZ1 或不存在**（「lastpushed 一定先壓」）。
      理由：v817 以前的舊分頁讀不懂 LZ1——讀到 LZ1 的 products 會當成 `[]`，但讀到 LZ1 的 lastpushed 會走 bootstrap（removed 一律空、**不刪雲端**）；
      如果 products 是 LZ1 而 lastpushed 還是 JSON，舊分頁「從空表新增一筆再同步」就會把雲端刪到只剩那一筆（node 用 a229a47 的程式模擬過）。
      維持方式：products 壓之前檢查同通路 lastpushed；`_momoLsCompressSoon` 對 products 會先壓 lastpushed；
      `momoSaveProducts` 寫不進去、要改寫 LZ1 之前先把 lastpushed 壓掉（`beforeLz`，`ignoreRecent`）。lastpushed 本身不受「dirty 不壓」限制。
      ⚠ 這些只保護雲端；舊分頁仍可能用小清單蓋掉本機那份，所以部署前要請大家把分頁全部關掉重開。
  - 🔴 「讀壞」（LZ1 解不開，或 JSON 壞掉）跟報表的「當作沒有快取」**意思相反**：商品主檔讀壞＝裡面可能有沒推的修改。
    - `momoSaveProducts`：`_profitMem` 與 `_mem` 都沒值、本機又讀壞 ⇒ **拒存**（回 false、紅色彈窗「…沒有存…請通知 Keani」、不標 pending / dirty），
      免得從 `[]` 長出一份小清單蓋掉本機。正常存檔回 true（現有呼叫端都不用回傳值）。
    - `syncToCloud` 分派：`_mem` 沒值且本機讀壞 ⇒ 不推，列為問題（label「本機讀不到」）；`momoSyncProductsMerge` 自己也再擋一次（Console 呼叫不經分派）。
    - lastpushed 讀壞 ⇒ 回 null＝bootstrap（removed 一律空、不刪雲端），同改版前 JSON 損毀。
    - 那把 key 一律不刪不改；不是 dirty 的通路，firebase.js 的 `momo_products` 訂閱會用雲端整份蓋回、自己就好。
  - **大量刪除兩段防線**（`momoSyncProductsMerge` 寫入前；常數在 profit.js `MOMO_DEL_GUARD_*`）：
    N＝這次 `deleteSkus` 裡**雲端現在還有**的筆數（雲端早沒有的刪了等於沒刪，不算）；M＝雲端有 sku 的筆數。
    - N ≤ 20 ⇒ 放行。
    - N > max(20, M × 50%) ⇒ **直接中止該通路**、不給確認，列為問題（label「已停止」）：「刪除數量異常（N 筆，雲端共 M 筆），已停止同步，請通知 Keani」。
    - N > max(20, M × 10%) ⇒ 跳確認視窗（`_momoDelGuardConfirm`，樣式 css/profit.css `.mm-delg-*`），**預設按鈕是「取消」**；
      Esc、點背景、✕、取消一律＝不推，列為問題（label「已取消」）。只有紅框「確定刪除並同步」才推。
    - 🔴 確認視窗**不能**在推送 task 裡跳：`syncToCloud` 推送迴圈每筆 30 秒逾時、逾時後剩下的不再嘗試。所以 `syncToCloud` 在迴圈前預檢
      （`_momoDelGuardPreflight`）、問完；task 裡（`momoSyncProductsMerge(shop,{approvedDeletes})`）寫入前再算一次，要刪的不在核准清單內就 throw、不推。
      Console 直接呼叫 `momoSyncProductsMerge` / `__momoMergeEnforce` 時由函式自己跳視窗；`shadow` 只算不擋。
    - 也不能改用原生 `confirm()`（預設是確定）或 `App.openModal`（點背景直接關窗、不呼叫 onCancel，Promise 永遠不 resolve）。
    - 畫面上沒有合法的批次刪除商品流程（下架是打旗標）。唯一一次刪很多的是 Console 工具 `momoMoPlusCleanDirty`，它自己直接 `setShop` 推雲端；
      推成功後雲端已沒有那些 SKU ⇒ 下一次同步 N＝0、不會被擋。
    - 收尾彈窗的 skippedProblem 依 `label` 顯示（沒有 label 時文案照舊「讀不到」）。
  - 除錯（都是唯讀，不以 `__cloud` 開頭、不影響本機防寫物件數）：
    `__momoLsState()`＝列出這兩類 key 的格式（LZ1 / JSON）、字元數、讀取狀態，不回傳內容；
    `__momoDelGuardDemo()`＝用假資料開刪除確認視窗、Console 印按了什麼，不讀不寫任何資料；
    `window.__momoLastDelGuard`＝最近一次 merge 的防線等級 / N / M（刻意不併進 `__momoLastMergePlan`，那個維持原形狀）；
    `window.__momoLsMigrateReport`＝最近一輪就地壓縮的結果 `{done, skip:{原因:把數}, beforeChars, afterChars, stopped}`，Console 也會印一行
    「[MOMO 本機] 就地壓縮：處理 N 把…」。
  - 🔴 第 1 塊的讀取碼永遠不回滾（舊碼讀到 LZ1 會得到 `[]`）。部署寫入 LZ1 的版本前，要請大家把所有分頁關掉重開（`version.js` 只在載入時比版號、
    不會提醒開著的分頁）。
- 本機空間快滿預警＋一鍵釋出空間（docs/plan-ls-space-tidy.md）：
  - app.js：`window.__lsUsage()`（唯讀，`{usedKB, limitKB, ratio, top}`，量法＝所有 key＋value 字元數，上限 `LS_LIMIT_KB=5120`）；
    開站 20 秒後、之後每 30 分鐘 `__lsSpaceCheck`，`ratio ≥ LS_WARN_RATIO(0.85)` 且已登入才在左下角顯示 `.ls-warn` 卡片；
    同一台電腦同一天一次（`ec.lsWarnDay`，台灣日期，直接寫 localStorage、不上雲），寫不進去就靠記憶體旗標做到同分頁同日一次。
    Console 驗收可用 `__lsSpaceCheck({ ratio:0, ignoreDay:true })` 強制顯示。
  - 按鈕 → `__ensureProfit()` → profit.js `window.__lsTidy(opts)`：(a) `_reportCacheMigrate` 壓縮；(b) 刪 3 個月以前（`LS_TIDY_KEEP_MONTHS`，台灣月份）
    且通過 `_lsTidyPlan` 全部關卡的報表快取（雲端記憶體有、雲端 ts ≥ 本機 ts、列數相同、不在 pending / 延後寫入 / 任何 dirty 登記、10 秒內沒存過、刪前重讀一致）；
    (c) 刪 `ec.insight_{通路}_{master|weeks|perf}` 本機副本（`__insightCloudReady===true` 且 `Store._mem` 有非空值；`*_notes` 不碰）。
    雲端報表 15 秒內沒載入 ⇒ (b) 一把不刪、提示先進淨利表。計畫出錯 ⇒ 一把不刪。`__lsTidy({dryRun:true})` 只回計畫。
  - 🔴 `_LS_TIDY_DENY_PREFIX` 是第二道防呆（ec_notes / ec_edits / ec_split / ec_momo / PChome / 酷澎 / filemeta / 帳號 / 訂價 / dailyProgress / 備份 / 含 dirty、pending、lastpushed）；
    新增會寫 localStorage 的資料種類時，若不准被清就加進來。
  - 🔴 (b) 的 ts 關卡依賴 `syncToCloud` 推的 `outbound.ts === payload.ts`（存檔當下的時間）。**不可改成推送當下的時間**，否則會誤刪沒推的本機修改。
- 版本號 `<meta app-version>` 每次部署都要更新，`version.js` 才會清舊快取。

### 版本號 bump 規則（🔴 分兩條：動 runtime 走本機原子合併、純文件用按鈕）

版號散在 **19 處**（下列）。**為什麼要有流程**：每支 feature PR 若各自 bump，就會在這
19 行互相衝突（天天在收的合併稅），還常手動漏改一兩處。**根治＝feature 分支一律不碰
版號，改由合併端統一 bump。** 但 bump 若晚於部署就出事，見下方空窗實測。

⚠️ **空窗風險（實測，不是理論）**：feature 合併進 `main` 後、bump 前，`main` 是
「**新 code + 舊版號**」。若 GitHub Pages 在這空窗部署，使用者拿到新 code + 舊版號 →
`version.js` 偵測不到新版 → 快取不刷新 → 拿到**舊 CSS/JS**（v226→227 血淚同類）。
**這個 repo 實測部署延遲 40 秒 ～ 5 分鐘、會抖**（2026-09-09 量 5 次部署，最快 40s）——
所以「按鈕合併後追著跑 bump」靠人手速**不可靠**：踩到 40s 部署就來不及。因此規則如下。

**A. 動到 runtime（`js/` 或 `css/`）的 PR → 本機原子合併（唯一正規流程，零空窗）：**
```bash
git checkout main && git pull origin main
git merge <feature 分支>          # 本機合，不要用 GitHub 按鈕
node bump-version.js <新版號>      # 同一個工作區；例 2026-09-09-658（比 main 現值 +1，--check 會告訴你現值）
git add index.html js/main.js && git commit -m "chore: bump version to <新版號>"
git push                          # merge + bump 同一次 push
```
→ merge 與 bump 在**同一次 push** 送上去，Pages 部署到的必定是「新 code + 新版號」，
**零空窗**，不管部署 40 秒還 5 分鐘都安全。`bump-version.js`（repo 根目錄）自動偵測
index.html 現版號 → 換全部 19 處（index.html 5＋js/main.js 14）→ **自動 grep 驗證**
（次數對＝5/13、舊版號零殘留），任一項不符就非零離開、不留半套；`--check` 可單獨複查。
版號**比 `main` 現值大**即可（不要憑記憶，`--check` 或搜 `app-version` 看現值）。

**B. 純文件 / 腳本 PR（不動 `js/`、`css/`）→ 用 GitHub 按鈕合併即可，不需 bump。**
沒動 runtime 就沒有快取失效問題，也就沒有空窗；這支 PR 本身就是 B 類。

**19 處是哪些**（`bump-version.js` 自動處理，人工不用逐一改）：`index.html` 的
app-version meta ×1、main.js `?v=` ×1、3 個 CSS `?v=` ×3；`js/main.js` 14 個 import `?v=` ×14。

⚠️ **CSS 的 `?v=` 一定要一起改（2026-07-29 血淚教訓 v226→227）**：CSS `<link>`
沒有 `?v=` 時，`version.js` 只清 Cache API（Service Worker）、碰不到瀏覽器
HTTP 磁碟快取，`location.reload()` 又是同一個 URL → 改了 CSS 卻餵回舊的，
使用者（尤其不清快取的同事）整批 `.mm-*` 樣式看不到、版面全跑掉。CSS 帶
`?v=` 後才跟 JS 一樣改版即刷新。這也是版號存在的唯一理由——每次部署每個資源
都要換 URL 炸 disk cache；`bump-version.js` 保證 19 處同步、不漏。

### 舊版 Apps Script
- `apps-script.gs` 的自動同步已停用，僅保留空函式避免殘留觸發報錯。新功能
  不要往這裡加；營收由行銷團隊直接在 dashboard 填寫。

## 本機開發 / 驗證

無建置流程，但 ES Module + `fetch` 不能用 `file://` 直接開（CORS / module
限制），請用靜態伺服器：

```bash
# 任一即可（在專案根目錄執行）
python -m http.server 8000
# 或
npx serve .
```

然後開 `http://localhost:8000`，硬重整 (Ctrl+F5) 後依「開發紀律」第 4 點
逐條路徑實測。Firestore 連線需要網路；離線時會走 5 秒 fallback 用
localStorage 啟動。

## 資料流程（產報表與同步是斷開的）

```
上傳檔案 → 記憶體 → 產生報表 → localStorage + 記憶體 → 按「☁ 同步雲端」才推上 Firestore
```

**「產生報表」和「同步」之間是斷的，靠人手動接。** 產完報表**一定要按
「☁ 同步雲端」**，否則資料只在本機 localStorage / 記憶體，不會上 Firestore。
（例外：洞察表的**調整紀錄 / 長期備註**自 #269 起存一筆寫一筆，按下就直接寫雲端，沒有同步鈕；
洞察表的上傳檔案（母表 / 銷售 / 商品表現）不在此列。）

## 工作流程

- 開工前先 `git pull`。
- 一次只做一塊，做完驗過再做下一塊。
- 改完**一定要在瀏覽器實際點過再 commit**（見「開發紀律」第 4 點與 self-check）。
- push 前先 `git fetch` 確認 `main` 沒有新的推送。
- 用 **merge**，不要 rebase。
