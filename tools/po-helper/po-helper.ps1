# 叫貨小幫手（2026-12 叫貨系統搬進儀表板 P5；docs/plan-purchase-order.md）
#
# 儀表板是公開網站，金鑰與電腦裡的檔案不能放上去。這支只做「要金鑰／要讀這台電腦檔案」的事，結果交給儀表板叫貨頁：
#   1. 知蝦（ZHIXIA_API_KEY）：直接用舊叫貨系統的 tools\zhixia.ps1，額度、快取、追蹤的店都跟舊系統共用同一份 data\zhixia_*.json
#   2. 庫存警示（MALLBIC_API_KEY）：跑舊系統的 tools\更新主倉庫存.ps1，算警示清單
#   3. uSale 自動匯入：看下載資料夾最新的「各倉_商品列表」，把檔案交給儀表板匯入（匯入、存雲端都是儀表板做）
#   4. 麥頭圖：雲端沒有時，從下載資料夾拿「訂單號.png」
# 金鑰只從環境變數讀，不寫進任何檔案、不回傳給網頁。只聽 localhost，只回應儀表板網址（CORS）。
# 不會開機自己跑：要用時雙擊「啟動叫貨小幫手.cmd」，視窗關掉就停。
param(
  [int]$Port = 8081,
  [string]$OldRoot = 'D:\Windows\Desktop\AI採購系統\叫貨系統',
  [string[]]$AllowOrigin = @('https://playbox-tw.github.io'),
  [string]$DownloadsDir = ''   # 測試用：指定要看的下載資料夾（不填＝舊系統設定的 sourceDir 或 Windows 的下載資料夾）
)
$ErrorActionPreference = 'Stop'
$HelperVer = 2
# 搬家要讀的舊檔（＝js/purchase.js poBuildFromOld 用到的：母表、叫貨紀錄、商品列表、1688 訂單、倍率紀錄、PO_KV_FILES；叫貨單 sheets/*.json 另外列）
$OldDataFiles = @('map1688.json', 'master_edits.json', 'orderlog.json', 'items.json', 'orders1688.tsv', 'settings-history.log',
  'settings.json', 'overrides.json', 'seller_ww.json', 'offercheck.json', 'offer_skus_known.json', 'confirmed.json', 'orderinfo.json',
  'check_todo.json', 'bo_sync.json', 'newpicks.json', 'backoffice_master.json')
$Root = $OldRoot                         # zhixia.ps1、每日知蝦.ps1 用 $Root／$DataDir 找舊系統的檔案
$DataDir = Join-Path $OldRoot 'data'
$Utf8 = New-Object Text.UTF8Encoding($false)
if (-not (Test-Path -LiteralPath (Join-Path $OldRoot 'tools\zhixia.ps1'))) { Write-Host "找不到舊叫貨系統（$OldRoot），請用 -OldRoot 指定資料夾" -ForegroundColor Red; Read-Host '按 Enter 關閉'; exit 1 }

# ---- 舊 server.ps1 的小工具（zhixia.ps1 會用到，名稱與行為要一樣）----
function Read-Json([string]$path, $default) {
  if (Test-Path -LiteralPath $path) { return ([IO.File]::ReadAllText($path, [Text.Encoding]::UTF8) | ConvertFrom-Json) }
  return $default
}
function Write-Json([string]$path, $obj) {
  $tmp = "$path.tmp"
  [IO.File]::WriteAllText($tmp, ($obj | ConvertTo-Json -Depth 8 -Compress), $Utf8)
  Move-Item -LiteralPath $tmp -Destination $path -Force
}
function PV($o, [string]$k) { if ($null -eq $o) { return $null }; $q = $o.PSObject.Properties[$k]; if ($q) { return $q.Value }; return $null }
. (Join-Path $OldRoot 'tools\zhixia.ps1')

function Get-MallbicKey { foreach ($scope in 'Process', 'User', 'Machine') { $k = [Environment]::GetEnvironmentVariable('MALLBIC_API_KEY', $scope); if ($k) { return $true } }; return $false }
function Get-DownloadsDir {
  if ($DownloadsDir) { return $DownloadsDir }
  $s = Read-Json (Join-Path $DataDir 'settings.json') $null
  if ($s -and (PV $s 'sourceDir') -and (Test-Path -LiteralPath $s.sourceDir)) { return [string]$s.sourceDir }
  try { $d = [Environment]::ExpandEnvironmentVariables([string](Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders').'{374DE290-123F-4565-9164-39C4925E467B}'); if ($d -and (Test-Path -LiteralPath $d)) { return $d } } catch { }
  return (Join-Path $env:USERPROFILE 'Downloads')
}
function Test-Proc($procId) { try { return [bool](Get-Process -Id ([int]$procId) -ErrorAction SilentlyContinue) } catch { return $false } }

# ---- 庫存警示（照舊 server.ps1 GET /api/stockalert）----
function Get-StockAlert {
  $sf = Get-ChildItem -LiteralPath (Join-Path $OldRoot '莫筆克') -Filter '庫存_主倉_*.json' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $gf = Join-Path $OldRoot '莫筆克\分級對照.json'
  if (-not $sf -or -not (Test-Path -LiteralPath $gf)) { return [ordered]@{ ok = $true; file = ''; updated = ''; total = 0; count = 0; soldOut = 0; alerts = @(); reason = '還沒有主倉庫存或分級對照資料' } }
  $gm = Get-Content -LiteralPath $gf -Raw -Encoding UTF8 | ConvertFrom-Json
  $LEAD = 14; $W3 = 0.4; $W10 = 0.3; $W30 = 0.3
  $mk = Get-Content -LiteralPath $sf.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
  $al = New-Object System.Collections.ArrayList; $n = 0
  foreach ($g in @($mk.goods)) { if ([string]$g.good_name -match '【c】') { continue }; foreach ($s in @($g.spec_list)) { foreach ($w in @($s.stock_info)) {
    $n++
    $grade = [string](PV $gm ([string]$s.spec_sku))
    if ($grade -ne '爆品' -and $grade -ne 'A級') { continue }
    $s3 = [double](PV $w.sold_in_days '3'); $s10 = [double](PV $w.sold_in_days '10'); $s30 = [double](PV $w.sold_in_days '30')
    $daily = $W3 * ($s3 / 3) + $W10 * ($s10 / 10) + $W30 * ($s30 / 30)
    if ($daily -le 0) { continue }
    $stock = [double]$w.stock; $unrec = [double]$w.unreceived_count; $avail = $stock + $unrec
    $cover = if ($avail -gt 0) { [math]::Round($avail / $daily, 1) } else { 0 }
    $ss = [double]$w.safety_stock
    if ($avail -le 0 -or $cover -lt $LEAD -or $avail -lt $ss) { [void]$al.Add([ordered]@{ grade = $grade; good_name = [string]$g.good_name; style = [string]$s.style; size = [string]$s.size; stock = $stock; unreceived = $unrec; avail = $avail; daily = [math]::Round($daily, 2); days = $cover; safety = $ss; suggest = [double]$w.purchase_suggestion; soldOut = ($avail -le 0) }) }
  } } }
  $sorted = @($al | Sort-Object { [double]$_.days })
  return [ordered]@{ ok = $true; file = $sf.Name; updated = $sf.LastWriteTime.ToString('yyyy-MM-dd HH:mm'); lead = $LEAD; total = $n; count = $sorted.Count; soldOut = @($sorted | Where-Object { $_.soldOut }).Count; alerts = @($sorted | Select-Object -First 400) }
}

# ---- 每日知蝦：照舊 server.ps1 Start-ZxDaily（每天 9:00 後跑一次；跟舊系統看同一份 zhixia_daily.json，所以兩邊都開也只跑一次）----
$script:ZxDailyCheck = [DateTime]::MinValue; $script:LastZxDay = ''
function Start-ZxDaily([switch]$Now) {
  if (-not $Now) {
    if (([DateTime]::Now - $script:ZxDailyCheck).TotalSeconds -lt 60) { return }; $script:ZxDailyCheck = [DateTime]::Now
    $day = (Get-Date).ToString('yyyy-MM-dd'); if ($script:LastZxDay -eq $day -or (Get-Date).Hour -lt 9) { return }
    $s = Read-Json (Join-Path $DataDir 'zhixia_daily.json') $null
    if ($s -and [string]$s.day -eq $day) { $script:LastZxDay = $day; return }
    if (-not (Get-ZxKey)) { return }
    $script:LastZxDay = $day
  } else {
    $s = Read-Json (Join-Path $DataDir 'zhixia_daily.json') $null
    if ($s -and $s.state -eq 'running' -and (Test-Proc $s.pid)) { return $false }
  }
  # 每日知蝦.ps1 會回頭問「叫貨系統」的 /api/stockalert、/api/newpick：-Port 給小幫手，小幫手有相容的這幾支（新品還在舊系統，轉給 8080）
  $tool = Join-Path $OldRoot 'tools\每日知蝦.ps1'
  Start-Process -FilePath powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$tool`"", '-Port', $Port) -WindowStyle Hidden | Out-Null
  Write-Log '開始跑每日知蝦'
  return $true
}

# ---- 舊叫貨系統（8080）還開著時，新品相關的轉給它；沒開就回錯誤 ----
function Invoke-Old([string]$method, [string]$path, [string]$body) {
  try {
    $p = @{ Uri = "http://127.0.0.1:8080$path"; Method = $method; TimeoutSec = 600; UseBasicParsing = $true }
    if ($body) { $p.Body = $Utf8.GetBytes($body); $p.ContentType = 'application/json; charset=utf-8' }
    $r = Invoke-WebRequest @p; return $r.Content
  } catch { throw '新品選品還在舊的叫貨系統，請先打開舊的叫貨系統' }
}

function Write-Log([string]$m) { Write-Host ('{0}  {1}' -f (Get-Date).ToString('HH:mm:ss'), $m) }

# ---- 路由 ----
function Invoke-Route([string]$method, [string]$path, [string]$query, [string]$body) {
  $b = $null; if ($body -and $body.TrimStart().StartsWith('{')) { $b = $body | ConvertFrom-Json }
  if ($null -eq $b) { $b = [pscustomobject]@{} }
  switch -Regex ("$method $path") {
    '^GET /h/ping$' {
      return @{ json = [ordered]@{ ok = $true; ver = $HelperVer; zhixiaKey = [bool](Get-ZxKey); mallbicKey = (Get-MallbicKey); downloads = (Get-DownloadsDir) } }
    }
    # ---------- 知蝦（照舊 server.ps1:917～985，新品選品那支除外）----------
    '^GET /h/zhixia/status$' {
      $u = Get-ZxUsage; $tl = Read-Json (Join-Path $DataDir 'zhixia_tools.json') $null
      return @{ json = [ordered]@{ keySet = [bool](Get-ZxKey); used = [int]$u.count; limit = [int]$u.limit; month = $u.month; last = $u.last; toolsAt = $(if ($tl) { $tl.at } else { '' }); tools = @($(if ($tl) { @($tl.tools | ForEach-Object { [ordered]@{ name = $_.name; description = $_.description } }) })) } }
    }
    '^POST /h/zhixia/tools$' { $tl = Get-ZxTools; return @{ json = [ordered]@{ ok = $true; count = @($tl).Count; tools = @($tl) }; depth = 30 } }
    '^POST /h/zhixia/call$' {
      $tn = [string](PV $b 'tool'); if ($tn -notmatch '^[\w.-]{1,80}$') { throw '工具名稱不對' }
      $r = Invoke-ZxTool $tn (PV $b 'args'); $u = Get-ZxUsage
      return @{ json = [ordered]@{ ok = $true; used = [int]$u.count; limit = [int]$u.limit; result = $r }; depth = 30 }
    }
    '^POST /h/zhixia/(cats|rank|shop/search|shop/add|shop/remove|shop/items|stockmkt|stockkw)$' {
      $act = $Matches[1]; $res = $null
      switch ($act) {
        'cats' { $res = [ordered]@{ cats = @(Get-ZxCats ([long](PV $b 'parent'))) } }
        'rank' { $k = [string](PV $b 'kind'); if ($k -ne 'item') { $k = 'word' }
          $res = Get-ZxRank $k ([long](PV $b 'catId')) ([int](PV $b 'level')) ([int](PV $b 'sort')) ([int](PV $b 'period')) ([int](PV $b 'page')) }
        'shop/search' { $q = ([string](PV $b 'q')).Trim(); if (-not $q) { throw '請輸入店名、店鋪連結或店鋪 ID' }; $res = [ordered]@{ shops = @(Find-ZxShop $q) } }
        'shop/add' { $p = Join-Path $DataDir 'zhixia_shops.json'; $sh = Read-Json $p $null; if (-not $sh) { $sh = [pscustomobject]@{ shops = @() } }
          $sid = [long](PV $b 'shopId'); if ($sid -le 0) { throw '店鋪 ID 不對' }
          if (-not @($sh.shops | Where-Object { [long]$_.shopId -eq $sid }).Count) { $sh.shops = @(@($sh.shops) + [pscustomobject]@{ shopId = $sid; name = [string](PV $b 'name'); added = (Get-Date).ToString('yyyy-MM-dd') }) }
          Write-Json $p $sh; $res = [ordered]@{ shops = @($sh.shops | ForEach-Object { [ordered]@{ shopId = $_.shopId; name = $_.name; checked = (ZV $_ 'checked') } }) } }
        'shop/remove' { $p = Join-Path $DataDir 'zhixia_shops.json'; $sh = Read-Json $p $null; if (-not $sh) { $sh = [pscustomobject]@{ shops = @() } }
          $sid = [long](PV $b 'shopId'); $sh.shops = @($sh.shops | Where-Object { [long]$_.shopId -ne $sid }); Write-Json $p $sh
          $res = [ordered]@{ shops = @($sh.shops | ForEach-Object { [ordered]@{ shopId = $_.shopId; name = $_.name; checked = (ZV $_ 'checked') } }) } }
        'shop/items' { $srt = [int](PV $b 'sort'); if ($srt -notin 1, 3) { $srt = 3 }; $res = Get-ZxShopItems ([long](PV $b 'shopId')) $srt }
        'stockmkt' { $names = @(@(PV $b 'names') | ForEach-Object { [string]$_ } | Where-Object { $_ } | Select-Object -Unique | Select-Object -First 150)
          if (-not $names.Count) { throw '沒有要查的商品' }; $res = Update-ZxStockMarket $names }
        'stockkw' { $res = Set-ZxStockKeyword ([string](PV $b 'name')) ([string](PV $b 'kw')).Trim() }
      }
      $u = Get-ZxUsage
      return @{ json = [ordered]@{ ok = $true; used = [int]$u.count; limit = [int]$u.limit; data = $res }; depth = 12 }
    }
    '^GET /h/zhixia/daily$' {
      $s = Read-Json (Join-Path $DataDir 'zhixia_daily.json') $null
      if ($s -and $s.state -eq 'running' -and -not (Test-Proc $s.pid)) { $s.state = 'error' }
      return @{ json = [ordered]@{ ok = $true; status = $s; reco = (Read-Json (Join-Path $DataDir 'zhixia_reco.json') $null) }; depth = 12 }
    }
    '^POST /h/zhixia/daily/run$' { $ok = Start-ZxDaily -Now; return @{ json = [ordered]@{ ok = $true; started = [bool]$ok } } }
    '^GET /h/zhixia/(shops|stockmkt)$' {
      $act = $Matches[1]
      if ($act -eq 'shops') { $sh = Read-Json (Join-Path $DataDir 'zhixia_shops.json') $null; $res = [ordered]@{ shops = @($(if ($sh) { @($sh.shops | ForEach-Object { [ordered]@{ shopId = $_.shopId; name = $_.name; checked = (ZV $_ 'checked') } }) })) } }
      else { $res = Read-Json (Join-Path $DataDir 'zhixia_stockmkt.json') $null; if (-not $res) { $res = [ordered]@{ kw = @{}; data = @{} } } }
      return @{ json = [ordered]@{ ok = $true; data = $res }; depth = 12 }
    }
    # ---------- 庫存警示 ----------
    '^GET /(h|api)/stockalert$' { return @{ json = (Get-StockAlert) } }    # /api/ 那支給每日知蝦.ps1 用
    '^GET /h/stockalert/refresh$' {
      $rs = Read-Json (Join-Path $DataDir 'stock_refresh.json') $null
      if (-not $rs) { return @{ json = [ordered]@{ state = 'none' } } }
      if ($rs.state -eq 'running' -and -not (Test-Proc $rs.pid)) { $rs.state = 'error'; $rs.msg = '更新程式中途停掉了，請再按一次' }
      return @{ json = $rs }
    }
    '^POST /h/stockalert/refresh$' {
      $rp = Join-Path $DataDir 'stock_refresh.json'; $rs = Read-Json $rp $null
      if ($rs -and $rs.state -eq 'running' -and (Test-Proc $rs.pid)) { return @{ json = [ordered]@{ ok = $true; already = $true } } }
      $tool = Join-Path $OldRoot 'tools\更新主倉庫存.ps1'
      $pr = Start-Process -FilePath powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$tool`"") -WindowStyle Hidden -PassThru
      Write-Json $rp ([ordered]@{ state = 'running'; started = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'); at = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'); msg = '開始連莫筆克…'; pid = $pr.Id })
      Write-Log '開始更新莫筆克主倉庫存'
      return @{ json = [ordered]@{ ok = $true } }
    }
    # ---------- 每日知蝦.ps1 回頭問的新品兩支：新品還在舊系統，轉給 8080 ----------
    '^GET /api/newpick$' { return @{ raw = (Invoke-Old 'GET' '/api/newpick' '') } }
    '^POST /api/zhixia/newpick$' { return @{ raw = (Invoke-Old 'POST' '/api/zhixia/newpick' $body) } }
    # ---------- 下載資料夾：uSale 商品列表、麥頭圖 ----------
    '^GET /h/usale/latest$' {
      $d = Get-DownloadsDir
      $f = @(Get-ChildItem -LiteralPath $d -Filter '*各倉_商品列表*.xlsx' -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -notlike '~$*' } | Sort-Object LastWriteTime -Descending)[0]
      if (-not $f) { return @{ json = [ordered]@{ ok = $true; file = $null } } }
      return @{ json = [ordered]@{ ok = $true; file = [ordered]@{ name = $f.Name; size = $f.Length; mtime = [long]([DateTimeOffset]$f.LastWriteTime).ToUnixTimeMilliseconds(); ageSec = [int]([DateTime]::Now - $f.LastWriteTime).TotalSeconds } } }
    }
    '^GET /h/usale/file$' {
      $n = ''; if ($query -match '(?:^|&)name=([^&]*)') { $n = [Uri]::UnescapeDataString($Matches[1]) }
      if ($n -notmatch '各倉_商品列表' -or $n -notmatch '\.xlsx$' -or $n -match '[\\/:]|\.\.') { throw '檔名不對' }
      $p = Join-Path (Get-DownloadsDir) $n; if (-not (Test-Path -LiteralPath $p)) { throw "下載資料夾找不到 $n" }
      return @{ bytes = [IO.File]::ReadAllBytes($p); type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
    }
    # ---------- 搬家用：把舊叫貨系統 data 資料夾裡要搬的檔案交給儀表板（__poImportOld），只讀、只限這份清單 ----------
    '^GET /h/olddata/list$' {
      $dd = Join-Path $OldRoot 'data'
      $names = @($OldDataFiles | Where-Object { Test-Path -LiteralPath (Join-Path $dd $_) -PathType Leaf })
      $names += @(Get-ChildItem -LiteralPath (Join-Path $dd 'sheets') -Filter '*.json' -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^[0-9_]+\.json$' } | ForEach-Object { 'sheets/' + $_.Name })
      return @{ json = [ordered]@{ ok = $true; files = $names } }
    }
    '^GET /h/olddata/file$' {
      $n = ''; if ($query -match '(?:^|&)name=([^&]*)') { $n = [Uri]::UnescapeDataString($Matches[1]) }
      if (-not (($OldDataFiles -contains $n) -or ($n -match '^sheets/[0-9_]+\.json$'))) { throw '不是要搬的檔案' }
      $p = Join-Path (Join-Path $OldRoot 'data') $n; if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { return @{ json = [ordered]@{ error = "找不到 $n" }; code = 404 } }
      Write-Log "搬家讀檔：$n"
      return @{ bytes = [IO.File]::ReadAllBytes($p); type = 'text/plain; charset=utf-8' }
    }
    '^GET /h/marks/png/(\d{10,})$' {
      $order = $Matches[1]
      $f = Get-ChildItem -LiteralPath (Get-DownloadsDir) -Filter "$order*.png" -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "^$order( \(\d+\))?\.png$" } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
      if (-not $f) { return @{ json = [ordered]@{ error = "下載資料夾也找不到 $order.png" }; code = 404 } }
      return @{ bytes = [IO.File]::ReadAllBytes($f.FullName); type = 'image/png' }
    }
  }
  return @{ json = [ordered]@{ error = "小幫手沒有這個功能：$method $path" }; code = 404 }
}

# ---- 伺服器 ----
$L = New-Object Net.HttpListener
$L.Prefixes.Add("http://localhost:$Port/"); $L.Prefixes.Add("http://127.0.0.1:$Port/")
try { $L.Start() } catch { Write-Host "小幫手開不起來（port $Port 可能已經有一個小幫手在跑）：$($_.Exception.Message)" -ForegroundColor Red; Read-Host '按 Enter 關閉'; exit 1 }
$Host.UI.RawUI.WindowTitle = "叫貨小幫手（開著就好，關掉這個視窗＝停止）"
Write-Host "叫貨小幫手 v$HelperVer 已啟動：http://localhost:$Port" -ForegroundColor Green
Write-Host "  舊叫貨系統資料夾：$OldRoot"
Write-Host ("  知蝦金鑰：{0}　莫筆克金鑰：{1}" -f $(if (Get-ZxKey) { '有' } else { '沒有' }), $(if (Get-MallbicKey) { '有' } else { '沒有' }))
Write-Host "  下載資料夾：$(Get-DownloadsDir)"
Write-Host '  這個視窗開著，儀表板叫貨頁的知蝦、庫存警示、uSale 自動匯入才能用。'

$ctxTask = $L.GetContextAsync()
while ($L.IsListening) {
  if (-not $ctxTask.Wait(5000)) { try { [void](Start-ZxDaily) } catch { }; continue }
  $ctx = $ctxTask.Result; $ctxTask = $L.GetContextAsync()
  $rq = $ctx.Request; $rs = $ctx.Response
  try {
    $origin = [string]$rq.Headers['Origin']
    $okOrigin = (-not $origin) -or ($AllowOrigin -contains $origin) -or ($origin -match '^http://(localhost|127\.0\.0\.1)(:\d+)?$')
    if (-not $okOrigin) { $rs.StatusCode = 403; $rs.Close(); Write-Log "擋掉不認識的網站：$origin"; continue }
    if ($origin) {
      $rs.AddHeader('Access-Control-Allow-Origin', $origin); $rs.AddHeader('Vary', 'Origin')
      $rs.AddHeader('Access-Control-Allow-Methods', 'GET, POST'); $rs.AddHeader('Access-Control-Allow-Headers', 'Content-Type')
      $rs.AddHeader('Access-Control-Allow-Private-Network', 'true')
    }
    if ($rq.HttpMethod -eq 'OPTIONS') { $rs.StatusCode = 204; $rs.Close(); continue }
    # 本機其他程式（沒有 Origin）只能叫 /api/ 那幾支（每日知蝦.ps1）與 /h/ping
    $path = $rq.Url.AbsolutePath; $query = $rq.Url.Query.TrimStart('?')
    if (-not $origin -and $path -notmatch '^/(api/|h/ping$)') { $rs.StatusCode = 403; $rs.Close(); continue }
    $body = ''; if ($rq.HasEntityBody) { $sr = New-Object IO.StreamReader($rq.InputStream, [Text.Encoding]::UTF8); $body = $sr.ReadToEnd(); $sr.Close() }
    $r = Invoke-Route $rq.HttpMethod $path $query $body
    $code = $(if ($r.code) { [int]$r.code } else { 200 })
    if ($r.ContainsKey('bytes')) { $bytes = [byte[]]$r.bytes; $rs.ContentType = $r.type }
    elseif ($r.ContainsKey('raw')) { $bytes = $Utf8.GetBytes([string]$r.raw); $rs.ContentType = 'application/json; charset=utf-8' }
    else { $d = $(if ($r.depth) { [int]$r.depth } else { 8 }); $bytes = $Utf8.GetBytes(($r.json | ConvertTo-Json -Depth $d -Compress)); $rs.ContentType = 'application/json; charset=utf-8' }
    $rs.StatusCode = $code; $rs.AddHeader('Cache-Control', 'no-store'); $rs.ContentLength64 = $bytes.Length; $rs.OutputStream.Write($bytes, 0, $bytes.Length); $rs.Close()
    if ($path -notmatch '^/h/(ping|zhixia/daily|stockalert/refresh|usale/latest)$') { Write-Log "$($rq.HttpMethod) $path → $code" }
  } catch {
    $em = $_.Exception.Message; Write-Log "錯誤：$($rq.HttpMethod) $($rq.Url.AbsolutePath)：$em"
    try { $bytes = $Utf8.GetBytes((([ordered]@{ error = $em }) | ConvertTo-Json -Compress)); $rs.StatusCode = 500; $rs.ContentType = 'application/json; charset=utf-8'; $rs.ContentLength64 = $bytes.Length; $rs.OutputStream.Write($bytes, 0, $bytes.Length); $rs.Close() } catch { }
  }
}
