param(
  [int]$Port = 8080
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$MimeTypes = @{
  ".html"        = "text/html; charset=utf-8"
  ".css"         = "text/css; charset=utf-8"
  ".js"          = "application/javascript; charset=utf-8"
  ".mjs"         = "application/javascript; charset=utf-8"
  ".svg"         = "image/svg+xml"
  ".webmanifest" = "application/manifest+json; charset=utf-8"
  ".json"        = "application/json; charset=utf-8"
  ".png"         = "image/png"
  ".ico"         = "image/x-icon"
}

$Listener = New-Object System.Net.HttpListener
while ($true) {
  $Prefix = "http://127.0.0.1:$Port/"
  $Listener.Prefixes.Clear()
  $Listener.Prefixes.Add($Prefix)
  try {
    $Listener.Start()
    break
  } catch {
    $Port++
  }
}

Write-Host "Cursus running locally at http://127.0.0.1:$Port/"
Write-Host "All project JSON files stay on your local disk. Press Ctrl+C to stop."
Start-Process "http://127.0.0.1:$Port/"

try {
  while ($Listener.IsListening) {
    $Context = $Listener.GetContext()
    $ReqPath = $Context.Request.Url.AbsolutePath.TrimStart("/")
    if ([string]::IsNullOrWhiteSpace($ReqPath)) { $ReqPath = "index.html" }

    $SafeRel = $ReqPath -replace "/", "\"
    $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $SafeRel))

    if (-not $FullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $FullPath -PathType Leaf)) {
      $Context.Response.StatusCode = 404
      $Context.Response.Close()
      continue
    }

    $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
    $Context.Response.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
    $Bytes = [System.IO.File]::ReadAllBytes($FullPath)
    $Context.Response.ContentLength64 = $Bytes.Length
    $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    $Context.Response.Close()
  }
} finally {
  $Listener.Stop()
}
