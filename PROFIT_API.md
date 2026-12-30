# 蝦皮淨利表唯讀 API

提供四個蝦皮通路「已產生並同步到雲端」的淨利表。只能讀取，不能新增、修改或刪除。

> 2026-12-24 已部署，Worker 名稱 `yc-profit-readonly`。`API網址` 與金鑰請向 Kelly 索取。

## 呼叫方式

每次呼叫都要在標頭帶金鑰，不要放在網址裡：

```
X-API-Key: <金鑰>
```

### 1. 取得一份淨利表

```
GET API網址/profit?shop=好麻吉&month=2026-12&half=first
```

| 參數 | 可用的值 |
|---|---|
| `shop` | `好麻吉`、`玩樂`、`森之旅`、`維克`（也接受 `生活好麻吉`、`玩樂盒子`、`維克生活`） |
| `month` | `YYYY-MM`，例如 `2026-12` |
| `half` | `first` 上半月、`second` 下半月、`full` 整月 |

中文參數要做網址編碼，多數程式會自動處理。一次回傳一份報表的全部商品，不分頁、不限筆數。要多份就分次呼叫。

### 2. 查某個月有哪些報表

```
GET API網址/status?month=2026-12
```

回傳四個通路、三種期間共 12 項，`available: false` 表示那一期沒有淨利表。批次讀取前建議先查這個。

### 範例

```bash
curl -G -H "X-API-Key: $PROFIT_API_KEY" \
  --data-urlencode "shop=好麻吉" -d "month=2026-12" -d "half=first" \
  "API網址/profit"
```

## `/profit` 回傳內容

| 欄位 | 說明 |
|---|---|
| `query` | 這次查的通路、月份、期間 |
| `period` | 報表期間文字與天數 |
| `reportSavedAt` | 報表最後產生或修改的時間（UTC） |
| `cloudUpdatedAt` | 雲端那份最後更新的時間（UTC） |
| `platformFeeRate` | 產生報表時用的平台費率，`0.235` 是 23.5% |
| `count` | 商品筆數 |
| `totals` | 各商品加總：營收、毛利、廣告費、平台費、淨利 |
| `adsReport.status` | 產生時有沒有傳蝦皮廣告報表：`included` 有、`missing` 沒有、`unknown` 舊報表沒有記錄 |
| `adsReport.storeAdSpend` | 賣場廣告花費。不屬於單一商品，**沒有**算進各商品廣告費和淨利 |
| `missingReports` | 目前能確定缺少的報表 |
| `rawReports` | 這支 API 不提供原始報表，固定是 `available: false`。原始檔另由 `yc-raw-files` 提供，見 [RAW_FILES_API.md](RAW_FILES_API.md) |
| `rows` | 商品清單 |

### `rows` 每筆商品

金額是新台幣，保留原始小數。比率是小數，`0.115` 是 11.5%。`null` 是沒有資料或無法計算，**不是 0**。

| 欄位 | 說明 |
|---|---|
| `productIds` | 蝦皮商品 ID，可能有多個；空的表示沒有對應到 |
| `code`、`name` | 商品編號、商品名稱 |
| `quantity`、`revenue`、`grossProfit` | 銷量、營收、毛利 |
| `adSpend`、`platformFee` | 廣告費、平台費 |
| `netProfit`、`netProfitRate` | 淨利＝毛利−廣告費−平台費；淨利率 |
| `adSpendRate` | 廣告費 ÷ 營收 |
| `targetRoi`、`directRoi`、`roi`、`roiDiff` | 目標 ROI、直接投入產出比、投入產出比、直接投入產出比−目標 ROI |
| `clicks`、`dailyBudget` | 廣告點擊數、日預算（廣告費 ÷ 天數） |
| `stock` | 產生報表當時的可用庫存 |
| `prevRevenue`、`prevAdSpend`、`revenueGrowthRate` | 上期營收、上期廣告費、營收成長率 |
| `hasSalesRecord` | 是否出現在商品銷售排行；`false` 是只有廣告費的商品 |

## 使用淨利時要注意

`platformFee` 和 `netProfit` 是用固定費率估算的，不是蝦皮實際扣款。例如 2026/12 上半月全部用 23.5% 計算，但蝦皮 12/11 才調整手續費，所以 12/1～12/10 多算約 3%，這一期的淨利略微低估。月結數字以儀表板的 KPI 為準。

## 這一版沒有的資料

- 成本、曝光、轉換。原始報表 2026-12-28 起另外保存，用 [RAW_FILES_API.md](RAW_FILES_API.md) 那支讀，金鑰不同。
- 分析標籤：儀表板會用最新規則重算，存下來的可能和畫面不同。
- 廣告調整、商品調整的文字紀錄。
- 同事已產生、但還沒按「同步雲端」的報表：API 讀不到。

## 錯誤

格式一律是 `{"error":{"code":"...","message":"..."}}`。

| HTTP | code | 意思 |
|---|---|---|
| 400 | `BAD_SHOP`、`BAD_MONTH`、`BAD_HALF` | 參數不對 |
| 401 | `UNAUTHORIZED` | 金鑰錯誤或沒帶 |
| 404 | `REPORT_NOT_FOUND` | 這一期還沒有淨利表 |
| 404 | `NOT_FOUND` | 路徑不對 |
| 405 | `METHOD_NOT_ALLOWED` | 只接受 GET |
| 500 | `NOT_CONFIGURED`、`INTERNAL` | 伺服器設定或程式問題 |
| 502 | `UPSTREAM`、`UPSTREAM_DENIED`、`BAD_REPORT`、`INCOMPLETE` | 資料庫讀取失敗或內容異常 |
| 503 | `QUOTA` | 資料庫當天用量已滿 |
| 504 | `UPSTREAM_TIMEOUT` | 資料庫沒有回應 |

只有 `REPORT_NOT_FOUND` 代表沒有資料。其他錯誤都**不可以**當成營收 0 或沒有報表。

用量：`/profit` 每次讀 1 份文件，`/status` 每次讀 12 份。報表不常變動，不需要每分鐘讀。

## 部署（Kelly）

1. Cloudflare → Workers & Pages → 建立**新的** Worker，名稱 `yc-profit-readonly`。不要改到 `yc-warroom-readonly`。
2. 貼上 `profit-readonly-worker.js` 全部內容並部署。
3. Settings → Variables and Secrets：
   - `FIREBASE_PROJECT_ID`（Text）：`yc-dashboard-9aa6c`
   - `PROFIT_API_KEY`（Secret）：自己產生至少 32 個字元的亂數，不要沿用戰情室的金鑰。
4. 用上面的範例測一份已產生的報表，跟儀表板畫面核對商品筆數、營收、毛利、廣告費、淨利，要相同（畫面會四捨五入）。
5. 連續查 5 次以上，再查一次 `/status?month=2026-12`。
6. 到 Worker 的 Metrics 或 Logs 看有沒有 CPU 超過上限（`exceededCpu`）。

金鑰外洩時，把 `PROFIT_API_KEY` 換成新的，舊的立即失效。

## 安全性

- 金鑰放 Cloudflare Secret，不可以寫進 repo、聊天室或 Firestore。
- 🔴 #381 上鎖時，這支要一起改成帶機器人帳號的憑證，否則會回 `UPSTREAM_DENIED`。
- 沒有開放瀏覽器跨網域呼叫（CORS），請從程式或伺服器端呼叫。

## 改程式的時候

- repo 這份是留底，**改了不會自動部署**，要由 Kelly 貼到 Cloudflare 再部署。在 Cloudflare 直接改過也要同步回來。
- 儀表板報表欄位（profit.js `buildShop` 回傳的列）或 `profits` 文件 id 有改，`profit-readonly-worker.js` 的 `ROW_FIELDS` 和這份文件要一起改。測試 `node scripts/profit-readonly-worker.test.cjs` 會抓到。
