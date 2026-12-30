# Offline test server for the purchase-order migration (P0).
# Serves the repo, but:
#   - js/firebase.js: the gstatic imports (app, firestore, optional auth) are rewritten to the local fake SDK (fake-firestore.js)
#   - index.html: guard.js is injected first in <head> (blocks any Firestore/Google API traffic)
# The repo files on disk are never modified. Production Firestore is never contacted.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/po-offline/serve.ps1 [-Port 8766]
#   - /__po_data/<file>: read-only access to the OLD order system's data folder (-DataDir), test use only,
#     so the import tool can be tried against real data without putting company data in the repo.
param([int]$Port = 8766, [string]$DataDir = '')
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$utf8 = New-Object System.Text.UTF8Encoding($false)

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "po-offline server: http://localhost:$Port/  root=$root"

$mime = @{ '.html'='text/html; charset=utf-8'; '.js'='application/javascript; charset=utf-8'; '.mjs'='application/javascript; charset=utf-8';
  '.css'='text/css; charset=utf-8'; '.json'='application/json; charset=utf-8'; '.png'='image/png'; '.jpg'='image/jpeg'; '.svg'='image/svg+xml';
  '.ico'='image/x-icon'; '.txt'='text/plain; charset=utf-8'; '.md'='text/plain; charset=utf-8'; '.webmanifest'='application/manifest+json' }

function Get-Body([string]$rel, [string]$full) {
  $norm = $rel.Replace('\', '/')
  if ($norm -eq 'js/firebase.js') {
    $t = [IO.File]::ReadAllText($full, $utf8)
    # firebase-auth (#381) is optional: older branches only import app + firestore
    $sdk = { param($name) ([regex]::Matches($t, "https://www\.gstatic\.com/firebasejs/[0-9.]+/firebase-$name\.js")).Count }
    $nApp = & $sdk 'app'; $nFs = & $sdk 'firestore'; $nAuth = & $sdk 'auth'
    if ($nApp -ne 1 -or $nFs -ne 1 -or $nAuth -gt 1) { throw "firebase.js: unexpected gstatic imports (app $nApp, firestore $nFs, auth $nAuth) - refusing to serve (would hit production)" }
    $t = [regex]::Replace($t, "https://www\.gstatic\.com/firebasejs/[0-9.]+/firebase-(app|firestore|auth)\.js", '/scripts/po-offline/fake-firestore.js')
    if ($t -match 'gstatic\.com/firebasejs') { throw 'firebase.js still references gstatic after rewrite' }
    return $utf8.GetBytes($t)
  }
  if ($norm -eq 'index.html') {
    $t = [IO.File]::ReadAllText($full, $utf8)
    $i = $t.IndexOf('<head>')
    if ($i -lt 0) { throw 'index.html: <head> not found' }
    $t = $t.Insert($i + 6, "`n<script src=`"/scripts/po-offline/guard.js`"></script>")
    return $utf8.GetBytes($t)
  }
  return [IO.File]::ReadAllBytes($full)
}

while ($listener.IsListening) {
  try { $ctx = $listener.GetContext() } catch { break }
  $req = $ctx.Request; $resp = $ctx.Response; $rel = ''
  try {
    $rel = [Uri]::UnescapeDataString($req.Url.AbsolutePath.TrimStart('/'))
    if ([string]::IsNullOrEmpty($rel)) { $rel = 'index.html' }
    if ($rel.StartsWith('__po_data/')) {
      $name = $rel.Substring(10)
      if ($DataDir -and $name -eq 'sheets.list') {
        $names = @(Get-ChildItem -LiteralPath (Join-Path $DataDir 'sheets') -Filter '*.json' -File -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
        $bytes = $utf8.GetBytes(($names -join "`n"))
        $resp.ContentType = 'text/plain; charset=utf-8'; $resp.Headers['Cache-Control'] = 'no-store'
        $resp.ContentLength64 = $bytes.LongLength; $resp.OutputStream.Write($bytes, 0, $bytes.Length); continue
      }
      if (-not $DataDir -or $name -notmatch '^(sheets/)?[A-Za-z0-9_.-]+$') { $resp.StatusCode = 404; continue }
      $f = Join-Path $DataDir $name
      if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { $resp.StatusCode = 404; continue }
      $bytes = [IO.File]::ReadAllBytes($f)
      $resp.ContentType = 'text/plain; charset=utf-8'; $resp.Headers['Cache-Control'] = 'no-store'
      $resp.ContentLength64 = $bytes.LongLength; $resp.OutputStream.Write($bytes, 0, $bytes.Length); continue
    }
    $full = [IO.Path]::GetFullPath((Join-Path $root $rel))
    if (-not $full.StartsWith($root)) { $resp.StatusCode = 403 }
    elseif (Test-Path -LiteralPath $full -PathType Leaf) {
      $bytes = Get-Body $rel $full
      $ext = [IO.Path]::GetExtension($full).ToLowerInvariant()
      $resp.ContentType = $(if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' })
      $resp.Headers['Cache-Control'] = 'no-store'
      $resp.ContentLength64 = $bytes.LongLength
      if ($bytes.Length) { $resp.OutputStream.Write($bytes, 0, $bytes.Length) }
    } else {
      $resp.StatusCode = 404
    }
  } catch {
    Write-Host "ERR $rel : $($_.Exception.Message)"
    try { $resp.StatusCode = 500 } catch {}
  } finally { try { $resp.OutputStream.Close() } catch {} }
}
